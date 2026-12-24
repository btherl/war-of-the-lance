// Warnings for the AI study: the usual signs of a broken plan, flagged
// as a game is played, so a short check run catches them before a long study. Each is a
// line in the study's output ("WARN …").
// - A ferry stalled: units waiting for it (not in a fort, where the garrisons stay) and all
//   its fleets standing still for `stall` turns or more (a fleet with nowhere it can get
//   alongside the units sits idle: Hylo's muster with no water beside it).
// - A deployment square refused: module E asked for the cursor again where it was set down
//   (the AI's plan broke its own-country, stacking or terrain rules).
// - Units without a purpose: no step of the movement plan claimed them (or the march found
//   nowhere to go) for `stall` movement phases in a row (every unit garrisons,
//   defends or attacks).
// - After each movement phase: a move that ended short of its planned square (a fleet
//   stopped by an enemy patrol is one; overstacking another), and an attack the game won't
//   fight (tunnels and dwarven forts only from each other or a tunnel entrance;
//   combat-setup.md, Terms).

import { SL, type StateBlock, TU, UD, unitArray } from '../engine/state/block';
import { countryAt, terrainAt } from '../engine/state/map';
import { readUnit, type Side, SLOTS, UnitType } from '../engine/state/units';
import type { KeyWait } from '../engine/rules/context';
import { Module } from '../engine/rules/context';
import { isFort } from '../ai/roles';
import type { Intent } from '../ai/movement-driver';
import { intentEnd } from '../ai/fleets';
import { canAttackInto } from '../ai/threat-map';
import type { Ferry, Strategy } from '../ai/strategy';
import type { MapTablesApi as MapTables } from '../engine/api';

const WHITESTONE = 1 as Side;

export class StudyWarnings {
  readonly lines: string[] = [];
  /** Where each unit was last seen, and since which turn. */
  private still = new Map<number, { at: string; since: number }>();
  /** Ferries now warned about (once a stall, until it clears). */
  private stalled = new Set<number>();
  private lastCursor: { x: number; y: number; space: boolean } | undefined;
  /** How many movement phases in a row each unit has been idle, and those warned about. */
  private idle = new Map<number, number>();
  private idleWarned = new Set<number>();

  constructor(private readonly strategy: Strategy, private readonly stall = 3) {}

  /** At the start of each of Whitestone's movement phases. */
  look(s: StateBlock, t: MapTables): void {
    const turn = s.peek(TU);
    const ferries: Ferry[] = [...(this.strategy.ferry ? [this.strategy.ferry] : []), ...(this.strategy.ferries ?? [])];
    const units: { unit: number; at: [number, number] }[] = [];
    for (let slot = 0; slot < SLOTS[WHITESTONE]; slot++) {
      const unit = s.peek(SL + slot + WHITESTONE * 180);
      if (unit === 255) continue;
      const p = UD + (slot + WHITESTONE * 180) * 4;
      const x = s.peek(p), y = s.peek(p + 1);
      if (x > t.maxX || y > t.maxY) continue;
      units.push({ unit, at: [x, y] });
      const k = `${x},${y}`;
      const was = this.still.get(unit);
      if (!was || was.at !== k) this.still.set(unit, { at: k, since: turn });
    }
    const idleFor = (unit: number) => turn - (this.still.get(unit)?.since ?? turn);
    ferries.forEach((f, i) => {
      const onMuster = (q: [number, number]) => !!f.muster?.some((m) => m[0] === q[0] && m[1] === q[1]);
      const waiting = units.filter(({ unit, at }) => {
        const u = readUnit(s, unit);
        if (u.type === UnitType.Wizard || u.type === UnitType.Fleet || !f.nations.includes(u.nation)) return false;
        if (!((f.from ?? f.nations).includes(countryAt(s, at[0], at[1])) || onMuster(at))) return false;
        return !isFort(terrainAt(s, at[0], at[1]));
      });
      const fleets = units.filter(({ unit }) => { const u = readUnit(s, unit); return u.type === UnitType.Fleet && (f.fleets ?? f.nations).includes(u.nation); });
      const stuck = waiting.filter(({ unit }) => idleFor(unit) >= this.stall);
      const fleetsIdle = fleets.length > 0 && fleets.every(({ unit }) => idleFor(unit) >= this.stall);
      if (stuck.length && fleetsIdle) {
        if (!this.stalled.has(i)) {
          this.stalled.add(i);
          this.lines.push(`WARN t${turn}: ferry ${i} (nations ${f.nations.join(',')}) stalled: ${stuck.length} units waiting at ${[...new Set(stuck.map((w) => `${w.at}`))].join(' ')}`
            + ` for ${this.stall}+ turns, its fleets idle at ${[...new Set(fleets.map((w) => `${w.at}`))].join(' ')}`);
        }
      } else this.stalled.delete(i);
    });
  }

  /** At every key: a deployment square refused (the cursor asked again where SPACE set the unit down). */
  key(s: StateBlock, module: number, wait: KeyWait, key: string): void {
    if (module !== Module.Diplomacy || wait.kind !== 'cursor') { if (wait.kind !== 'cursor') this.lastCursor = undefined; return; }
    const last = this.lastCursor;
    if (last?.space && last.x === wait.x && last.y === wait.y) this.lines.push(`WARN t${s.peek(TU)}: deployment refused at ${wait.x},${wait.y}`);
    this.lastCursor = { x: wait.x, y: wait.y, space: key === ' ' };
  }

  /**
   * After each movement plan: the units the plan left idle (`purposes`, WhitestoneAi's), and
   * a warning for those idle `stall` phases in a row (once each, until they get a purpose).
   */
  plan(s: StateBlock, t: MapTables, purposes: Map<number, string>): void {
    const turn = s.peek(TU);
    const where = (unit: number) => {
      const p = UD + (s.peek(unitArray(7) + unit) + WHITESTONE * 180) * 4;
      return `${s.peek(p)},${s.peek(p + 1)}`;
    };
    const late: string[] = [];
    for (const [unit, why] of purposes) {
      if (!why.startsWith('idle')) { this.idle.delete(unit); this.idleWarned.delete(unit); continue; }
      const n = (this.idle.get(unit) ?? 0) + 1;
      this.idle.set(unit, n);
      if (n >= this.stall && !this.idleWarned.has(unit)) {
        this.idleWarned.add(unit);
        const u = readUnit(s, unit);
        late.push(`${NATION_NAMES[u.nation] ?? u.nation} ${UnitType[u.type]} #${unit} at ${where(unit)} (${why})`);
      }
    }
    void t;
    if (late.length) this.lines.push(`WARN t${turn}: idle ${this.stall}+ turns: ${late.join('; ')}`);
  }

  /** After each of Whitestone's movement phases: the moves that ended short, and the attacks the game won't fight. */
  moved(s: StateBlock, t: MapTables, intents: Intent[], purposes: Map<number, string>): void {
    const turn = s.peek(TU);
    const name = (unit: number) => { const u = readUnit(s, unit); return `${NATION_NAMES[u.nation] ?? u.nation} ${UnitType[u.type]} #${unit}`; };
    // (A unit's last move: a wizard's item round has several legs.)
    const last = new Map(intents.filter((i) => i.kind === 'move').map((i) => [i.unit, i]));
    for (const i of intents) {
      if (i.kind === 'move' && i.path.length && last.get(i.unit) === i) {
        const slot = s.peek(unitArray(7) + i.unit);
        if (slot === 255) continue;
        const p = UD + (slot + WHITESTONE * 180) * 4;
        const at: [number, number] = [s.peek(p), s.peek(p + 1)];
        if (at[0] > t.maxX) continue;
        const end = intentEnd(s, i);
        if (at[0] !== end[0] || at[1] !== end[1]) {
          this.lines.push(`WARN t${turn}: ${name(i.unit)} ended at ${at}, not ${end} (from ${i.at}; ${purposes.get(i.unit) ?? 'no purpose'})`);
        }
      }
      if (i.kind === 'attack' && !canAttackInto(terrainAt(s, i.at[0], i.at[1]), terrainAt(s, i.target[0], i.target[1]))) {
        this.lines.push(`WARN t${turn}: ${name(i.unit)} attacks ${i.target} from ${i.at}, which the tunnel rule refuses (${purposes.get(i.unit) ?? 'no purpose'})`);
      }
    }
  }
}

const NATION_NAMES = ['Blode', 'Caergoth', 'Goodlund', 'Gunthar', 'Hylo', 'Kaolyn', 'Kern', 'Khur', 'Kothas', 'Lemish', 'Maelstrom',
  'Mithas', 'Neraka', 'Nordmaar', 'N. Ergoth', 'Palanthus', 'Qualinesti', 'Sanction', 'Silvanesti', 'Solanthus', 'Tarsis',
  'Thorbardin', 'Throtyl', 'Vingaard', 'Zhakar', 'Clerist Tower'];
