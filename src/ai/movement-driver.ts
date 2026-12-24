// The movement driver: the computer player's plans for the movement phase, pressed as the
// keys a human would press (module D's menus, docs/rules/movement.md), so the classic rules
// run untouched. It reads each wait (its kind, menu title, highlight and cursor) rather
// than replaying a fixed list, so it follows the game wherever its menus lead:
//   - select a unit: CURSOR, the cursor to its square, SPACE; GET; from a stack, its line
//     in the UNITS list;
//   - move it: MOVE, a direction key per step, SPACE; then EXIT on the post-move menu;
//   - give it an attack: ATTACK, the cursor to the target, SPACE; TARGET UNIT;
//   - ship units on a fleet: (UN)LOAD, LOAD, YES for each unit to carry as it's offered
//     (NO for the rest), EXIT; MOVE along the fleet's path; (UN)LOAD, UNLOAD, NEXT SQUARE
//     until the cursor is on the unit's square, UNLOAD UNIT; EXIT;
//   - a fleet to patrol: PATROL on its menu once its move is done (it toggles the order);
//   - hand over an item: ITEM, then NO to each unit offered until the one to have it, YES;
//   - when every plan is done: MENU, COMBAT, YES.

import type { StateBlock } from '../engine/state/block';
import { SL, UD, unitArray } from '../engine/state/block';
import { readUnit, type Side } from '../engine/state/units';
import { directionOffset } from '../engine/state/map';
import type { KeyWait } from '../engine/rules/context';
import type { MapTablesApi as MapTables } from '../engine/api';
import { unitsInSquare } from '../engine/foundations';

export type Intent =
  /** Select `unit` at `at` and move it along `path` (directions 1–8); a fleet then on patrol, if `patrol`. */
  | { kind: 'move'; unit: number; at: [number, number]; path: number[]; patrol?: boolean }
  /** Select `unit` at `at` and order it to attack the square `target` (next to it). */
  | { kind: 'attack'; unit: number; at: [number, number]; target: [number, number] }
  /** Select `unit` at `at` and hand its item to the unit `to` (within 4 squares: module D's ITEM). */
  | { kind: 'item'; unit: number; at: [number, number]; to: number }
  /**
   * Ship units: select the fleet `unit` at `at`, load `cargo` (units within a square of it),
   * sail along `path`, and unload each unit on its square in `drop` (next to the fleet); then
   * sail on along `after` with the movement points left (a ferry's way back). With `before`,
   * the fleet first sails that way to its cargo, then loads it (a pickup on the way).
   */
  | { kind: 'ship'; unit: number; at: [number, number]; cargo: number[]; path: number[]; drop: { unit: number; at: [number, number] }[]; after?: number[]; before?: number[]; patrol?: boolean };

/** The number keys for the directions 1–8 (N, NE, E, SE, S, SW, W, NW). */
const DIGIT = ['', '8', '9', '6', '3', '2', '1', '4', '7'];

/** The direction (1–8) from (x, y) one step towards (tx, ty). */
function towards(x: number, y: number, tx: number, ty: number): number {
  const dx = Math.sign(tx - x), dy = Math.sign(ty - y);
  const table: Record<string, number> = { '0,-1': 1, '1,-1': 2, '1,0': 3, '1,1': 4, '0,1': 5, '-1,1': 6, '-1,0': 7, '-1,-1': 8 };
  return table[`${dx},${dy}`]!;
}

/** The key that moves a menu's highlight from `selected` towards `want` (K right, J left). */
function menuKey(selected: number, want: number): string {
  return selected === want ? ' ' : selected < want ? 'K' : 'J';
}

type Stage = 'select' | 'get' | 'chosen' | 'moving' | 'moved' | 'target' | 'item' | 'done';

export class MovementDriver {
  private i = 0;
  private stage: Stage = 'select';
  private step = 0;
  /** A ship intent's part: loading, sailing, unloading, done. */
  private ship: 'approach' | 'load' | 'sail' | 'unload' | 'back' | 'done' = 'load';
  /** NOs in a row while loading; NEXT SQUAREs for the unit being unloaded. */
  private refused = 0;
  private tries = 0;
  private unloading = -1;
  /** UNLOADs pressed for this intent (a refusal leaves the cargo aboard: give up after two). */
  private unloads = 0;
  /** The units offered for loading and refused, for this intent; whether LOAD was pressed. */
  private declined = new Set<number>();
  private loadTried = false;
  /** GET pressed for this intent (back on the main menu after it: refused). */
  private getPressed = false;

  constructor(private readonly intents: Intent[], private readonly s: () => StateBlock, private readonly t: MapTables,
    private readonly side: Side) {
    const it = intents[0];
    if (it?.kind === 'ship' && it.before?.length) this.ship = 'approach';
  }

  private get intent(): Intent | undefined {
    return this.intents[this.i];
  }

  private next(): void {
    this.i++;
    this.stage = 'select';
    this.step = 0;
    const it = this.intent;
    this.ship = it?.kind === 'ship' && it.before?.length ? 'approach' : 'load';
    this.refused = 0;
    this.tries = 0;
    this.unloading = -1;
    this.unloads = 0;
    this.declined = new Set();
    this.loadTried = false;
    this.getPressed = false;
  }

  /** Whether `unit` is aboard `fleet` (off the map, its U8 naming the fleet). */
  private aboard(unit: number, fleet: number): boolean {
    const s = this.s();
    return s.peek(unitArray(7) + unit) === 255 && s.peek(unitArray(8) + unit) === fleet;
  }

  /** Whether intent `it`'s unit is still on the square it starts from (else it could never be selected). */
  private inPlace(it: Intent): boolean {
    const s = this.s();
    const p = UD + (s.peek(unitArray(7) + it.unit) + this.side * 180) * 4;
    return s.peek(p) === it.at[0] && s.peek(p + 1) === it.at[1];
  }

  /** Whether intent `it`'s unit is where `path` from `at` ends. */
  private atEnd(at: [number, number], path: number[]): boolean {
    const s = this.s();
    let [x, y] = at;
    for (const d of path) { const [dx, dy] = directionOffset(s, d); x += dx; y += dy; }
    const it = this.intent!;
    const p = UD + (s.peek(unitArray(7) + it.unit) + this.side * 180) * 4;
    return s.peek(p) === x && s.peek(p + 1) === y;
  }

  /** Whether intent `it` wants its fleet on patrol and it is not yet (PATROL toggles it). */
  private wantsPatrol(it: Intent): boolean {
    return (it.kind === 'move' || it.kind === 'ship') && !!it.patrol && readUnit(this.s(), it.unit).patrol !== 1;
  }

  /** The next key for this wait. */
  key(wait: KeyWait): string {
    while (this.stage === 'select' && this.intent && !this.inPlace(this.intent)) this.next();
    const it = this.intent;
    switch (wait.kind) {
      case 'menu': return this.menu(wait, it);
      case 'cursor': {
        if (wait.prompt === 'SELECT TARGET' && it?.kind === 'attack' && this.stage === 'target') {
          return this.cursorTo(wait, it.target);
        }
        if (it && this.stage === 'select') {
          if (wait.x === it.at[0] && wait.y === it.at[1]) { this.stage = 'get'; return ' '; }
          return DIGIT[towards(wait.x, wait.y, it.at[0], it.at[1])]!;
        }
        return ' ';
      }
      case 'direction': {
        const path = it?.kind === 'ship' && this.ship === 'back' ? it.after ?? [] : it?.kind === 'ship' && this.ship === 'approach' ? it.before ?? []
          : it?.kind === 'move' || it?.kind === 'ship' ? it.path : [];
        if (this.stage === 'moving' && this.step < path.length) return DIGIT[path[this.step++]!]!;
        this.stage = 'moved';
        return ' ';
      }
      default: return ' ';
    }
  }

  private cursorTo(wait: Extract<KeyWait, { kind: 'cursor' }>, to: [number, number]): string {
    if (wait.x === to[0] && wait.y === to[1]) return ' ';
    return DIGIT[towards(wait.x, wait.y, to[0], to[1])]!;
  }

  private menu(wait: Extract<KeyWait, { kind: 'menu' }>, it: Intent | undefined): string {
    const pick = (label: string) => menuKey(wait.selected, Math.max(0, wait.options.indexOf(label)));
    switch (wait.title) {
      case 'MOVEMENT':
        if (!it) return menuKey(wait.selected, 6); // MENU
        if (this.stage === 'get') {
          // Back on this menu after GET: the game refused it (the square's stack is the
          // enemy's: module C can put our unit in an enemy fleet's square). Give it up.
          if (!this.getPressed) {
            if (wait.selected === 1) this.getPressed = true;
            return menuKey(wait.selected, 1); // GET
          }
          this.next();
          return this.key(wait);
        }
        this.stage = 'select';
        this.getPressed = false;
        return menuKey(wait.selected, 0); // CURSOR
      case 'UNITS': {
        if (!it) return menuKey(wait.selected, wait.options.length - 1);
        const s = this.s();
        const index = unitsInSquare(s, this.t, it.at[0], it.at[1]).findIndex((e) => s.peek(SL + e.slot + this.side * 180) === it.unit);
        const want = index < 0 ? wait.options.length - 1 : index;
        if (wait.selected === want) { this.stage = 'chosen'; return ' '; }
        return wait.selected < want ? 'M' : 'I';
      }
      case 'UNIT': {
        if (it && this.stage === 'get') this.stage = 'chosen';
        // Back on the unit's menu without a direction asked: the game refused the move (a
        // fleet in the Maelstrom can't move). Its move is over.
        if (this.stage === 'moving') this.stage = 'moved';
        // Back from ITEM (handed over, or no one to take it): this unit is done.
        if (this.stage === 'item') this.stage = 'done';
        if (it?.kind === 'ship' && (this.stage === 'chosen' || this.stage === 'moved')) {
          const load = wait.options.findIndex((o) => /LOAD/.test(o));
          // A pickup on the way: sail to the cargo first, then load it and go on.
          // (Unless the game ended the move short of the pickup: an enemy fleet on patrol next
          // to it (movement-steps.md, patrolNearby), which reach doesn't model. Then there is nothing beside it to load.)
          if (this.ship === 'approach' && this.stage === 'moved') {
            this.ship = this.atEnd(it.at, it.before ?? []) ? 'load' : 'done';
            this.step = 0;
            this.stage = 'chosen';
          }
          if (this.ship === 'approach') {
            if (wait.selected === wait.options.indexOf('MOVE')) { this.stage = 'moving'; return ' '; }
            return pick('MOVE');
          }
          // (Nothing to load, or all of it aboard: the game ends the loading itself once the
          // fleet is full.)
          if (this.ship === 'load' && (!it.cargo.length || (this.stage === 'chosen' && this.loadTried && it.cargo.every((u) => this.aboard(u, it.unit))))) this.ship = 'sail';
          // Back here after LOAD, still loading: the game refused it (CANNOT LOAD!!). Sail
          // with what is aboard, if anything.
          if (this.ship === 'load' && this.loadTried) this.ship = it.cargo.some((u) => this.aboard(u, it.unit)) ? 'sail' : 'done';
          if (this.ship === 'sail' && (!it.path.length || this.stage === 'moved')) this.ship = 'unload';
          if (this.ship === 'unload' && !it.drop.length) this.ship = 'done'; // (landing next turn)
          // Unloaded: back the way it came, when it has the movement points (`after`).
          if (this.ship === 'unload' && (!it.cargo.some((u) => this.aboard(u, it.unit)) || this.unloads >= 2)) {
            this.ship = it.after?.length && !it.cargo.some((u) => this.aboard(u, it.unit)) ? 'back' : 'done';
            this.step = 0;
            this.stage = 'chosen';
          }
          if (this.ship === 'back' && this.stage === 'moved') this.ship = 'done';
          if (this.ship === 'back') {
            if (wait.selected === wait.options.indexOf('MOVE')) { this.stage = 'moving'; return ' '; }
            return pick('MOVE');
          }
          if (this.ship === 'load' || this.ship === 'unload') return menuKey(wait.selected, load);
          if (this.ship === 'sail') {
            if (wait.selected === wait.options.indexOf('MOVE')) { this.stage = 'moving'; return ' '; }
            return pick('MOVE');
          }
          if (this.wantsPatrol(it) && wait.options.includes('PATROL')) return pick('PATROL');
          if (wait.selected === wait.options.indexOf('EXIT')) { this.next(); return ' '; }
          return pick('EXIT');
        }
        if (it && this.stage === 'chosen') {
          if (it.kind === 'move') {
            if (wait.selected === wait.options.indexOf('MOVE')) { this.stage = 'moving'; return ' '; }
            return pick('MOVE');
          }
          if (it.kind === 'item') {
            if (!wait.options.includes('ITEM')) { this.stage = 'done'; return pick('EXIT'); }
            if (wait.selected === wait.options.indexOf('ITEM')) { this.stage = 'item'; return ' '; }
            return pick('ITEM');
          }
          if (wait.selected === wait.options.indexOf('ATTACK')) { this.stage = 'target'; return ' '; }
          return pick('ATTACK');
        }
        // This unit is done: back to the main menu.
        if (it && (this.stage === 'moved' || this.stage === 'done')) {
          if (this.wantsPatrol(it) && wait.options.includes('PATROL')) return pick('PATROL');
          if (wait.selected === wait.options.indexOf('EXIT')) { this.next(); return ' '; }
          return pick('EXIT');
        }
        return pick('EXIT');
      }
      case 'MOVE': // EXIT ABORT ABORT 1 SQ AUTO MOVE: keep the move.
        if (wait.selected === 0) this.stage = 'moved';
        return menuKey(wait.selected, 0);
      case 'ATTACK': // TARGET UNIT, TARGET ALL, NO ATTACK, EXIT
        if (wait.selected === 0) { this.next(); return ' '; }
        return menuKey(wait.selected, 0);
      case 'TRANSPORT': { // DISPLAY UNITS, LOAD, UNLOAD, EXIT
        if (it?.kind !== 'ship') return pick('EXIT');
        if (this.ship === 'load') {
          if (it.cargo.every((u) => this.aboard(u, it.unit)) || this.refused > 12) { this.ship = 'sail'; return pick('EXIT'); }
          const k = pick('LOAD');
          if (k === ' ') this.loadTried = true;
          return k;
        }
        if (this.ship === 'unload') {
          // (Nowhere to unload: the game refuses, and the cargo stays aboard for next turn.)
          if (!it.cargo.some((u) => this.aboard(u, it.unit)) || this.unloads >= 2) { this.ship = 'done'; return pick('EXIT'); }
          const k = pick('UNLOAD');
          if (k === ' ') this.unloads++;
          return k;
        }
        return pick('EXIT');
      }
      case 'LOAD UNIT?': { // NO, YES, EXIT
        // The game offers the units it could load, in turn, round and round: once one it
        // was refused comes round again (or the cargo is all aboard), there is nothing more
        // to load. Then on to sailing.
        const done = it?.kind !== 'ship' || it.cargo.every((u) => this.aboard(u, it.unit))
          || (wait.unit !== undefined && this.declined.has(wait.unit)) || this.refused > 12;
        if (done) {
          const k = pick('EXIT');
          if (k === ' ' && it?.kind === 'ship') this.ship = 'sail';
          return k;
        }
        const wanted = wait.unit !== undefined && it.cargo.includes(wait.unit) && !this.aboard(wait.unit, it.unit);
        const k = pick(wanted ? 'YES' : 'NO');
        if (k === ' ') {
          this.refused = wanted ? 0 : this.refused + 1;
          if (!wanted && wait.unit !== undefined) this.declined.add(wait.unit);
        }
        return k;
      }
      case 'UNLOAD': { // UNLOAD UNIT, EXIT, NEXT SQUARE
        if (it?.kind !== 'ship') return pick('EXIT');
        if (wait.unit !== this.unloading) { this.unloading = wait.unit ?? -1; this.tries = 0; }
        const want = it.drop.find((d) => d.unit === wait.unit)?.at;
        const here = !want || !wait.at || (wait.at[0] === want[0] && wait.at[1] === want[1]) || this.tries > 9;
        const k = pick(here ? 'UNLOAD UNIT' : 'NEXT SQUARE');
        if (k === ' ' && !here) this.tries++;
        return k;
      }
      case 'TRANSFER TO UNIT?': // NO, YES, EXIT: the units within 4 squares that could take it, in turn.
        return pick(it?.kind === 'item' && wait.unit === it.to ? 'YES' : 'NO');
      case 'MENU': // COMBAT SAVE MENU DELAY
        return menuKey(wait.selected, 0);
      case 'COMMENCE COMBAT?':
        return menuKey(wait.selected, 1); // YES
      default: {
        const exit = wait.options.indexOf('EXIT');
        return exit >= 0 ? menuKey(wait.selected, exit) : ' ';
      }
    }
  }
}
