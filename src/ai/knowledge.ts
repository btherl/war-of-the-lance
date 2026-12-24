// What the computer player knows about enemy units: only what a human player sees
// (docs/whitestone-strategy.md, section 5). From the map: where enemy units are, a single
// unit's icon (its type, and for infantry sometimes its race), a stack only as "several".
// From RECON: an estimate of a square's troops, rolled once per square per turn. From
// watching the enemy move (an option): which units, by icon, went where. From these it
// makes the estimated enemy units the threat map works on.

import { SL, StateBlock, UD } from '../engine/state/block';
import { readUnit, type Side, SLOTS, UnitType } from '../engine/state/units';
import { type KnownEnemy, nextTurnOp } from './threat-map';
import type { MapTablesApi as MapTables } from '../engine/api';
import { unitsInSquare } from '../engine/foundations';

/** The map's icons (UD+2: 64 + icon + 17 × side), as the game's units use them. */
const ICONS: Record<number, { type: UnitType; race?: number }> = {
  0: { type: UnitType.Draconian },
  1: { type: UnitType.Dragon },
  2: { type: UnitType.Fleet },
  3: { type: UnitType.Leader },
  4: { type: UnitType.Wizard },
  5: { type: UnitType.Infantry },
  6: { type: UnitType.Cavalry },
  8: { type: UnitType.Griffon },
  10: { type: UnitType.Infantry, race: 9 }, // ogres
  12: { type: UnitType.Infantry, race: 13 }, // elves
  13: { type: UnitType.Infantry, race: 14 }, // kender
};

/**
 * The quality a unit seen by its icon is taken to fight at (from the
 * manual's order of battle): hobgoblins and kender weak, plain infantry and cavalry (the
 * mercenaries, and the Highlord's human allies) 3, ogres and draconians in the middle,
 * minotaurs and Soth's undead the strongest; pegasi and griffons 1. Other icons: 3.
 */
const ICON_QUALITY: Record<number, number> = {
  0: 4, // draconians (Baaz 3, Kapak 4)
  7: 1, // pegasi
  8: 1, // griffons
  9: 6, // minotaurs (6 and 7)
  10: 4, // ogres
  13: 2, // kender
  14: 2, // hobgoblins
  17: 7, // Soth's undead
};

/** The quality a unit seen by `icon` is taken to have (3 when nothing is known). */
export function iconQuality(icon: number | undefined): number {
  return icon === undefined ? 3 : ICON_QUALITY[icon] ?? 3;
}

/** What an icon shows: a unit type (and race), or nothing known for an icon not seen yet. */
export function iconMeaning(icon: number): { type?: UnitType; race?: number } {
  return ICONS[icon] ?? {};
}

/** A square with enemy units, as the map shows it. */
export interface EnemySquare {
  x: number;
  y: number;
  /** One unit (its icon shown) or several (the side's stack icon). */
  units: 'one' | 'stack';
  icon?: number;
  type?: UnitType;
  race?: number;
}

/** The squares where the map shows `viewer`'s enemies (hidden units left out), west to east by rows. */
export function observe(s: StateBlock, t: MapTables, viewer: Side): EnemySquare[] {
  const enemy = (1 - viewer) as Side;
  const squares = new Map<number, { x: number; y: number; icons: number[] }>();
  for (let slot = 0; slot < SLOTS[enemy]; slot++) {
    if (s.peek(SL + slot + enemy * 180) === 255) continue;
    const p = UD + (slot + enemy * 180) * 4;
    const x = s.peek(p), y = s.peek(p + 1);
    if (x > t.maxX || y > t.maxY) continue;
    if (s.peek(p + 3) & 0x80) continue; // hidden from the other side
    const key = y * (t.maxX + 1) + x;
    const sq = squares.get(key) ?? { x, y, icons: [] };
    sq.icons.push(s.peek(p + 2) - 64 - 17 * enemy);
    squares.set(key, sq);
  }
  return [...squares.entries()].sort((a, b) => a[0] - b[0]).map(([, sq]) => {
    if (sq.icons.length > 1) return { x: sq.x, y: sq.y, units: 'stack' as const };
    const icon = sq.icons[0]!;
    const m = iconMeaning(icon);
    return { x: sq.x, y: sq.y, units: 'one' as const, icon, ...(m.type !== undefined ? { type: m.type } : {}), ...(m.race !== undefined ? { race: m.race } : {}) };
  });
}

/**
 * RECON on (x, y) (movement.md, RECON): `INT((1 + troops) × (70 + 64 × roll) / 100)`, 70–134%
 * of the enemy's troops there, with one roll per square per turn (looking again the same
 * turn gives the same answer). Undefined where no enemy is seen.
 */
export function reconTroops(s: StateBlock, t: MapTables, viewer: Side, x: number, y: number, turn: number, seed: number): number | undefined {
  const enemy = 1 - viewer;
  let troops = 0, any = false;
  for (const e of unitsInSquare(s, t, x, y)) {
    if (e.side !== enemy) continue;
    const p = UD + (e.slot + enemy * 180) * 4;
    if (s.peek(p + 3) & 0x80) continue;
    troops += readUnit(s, s.peek(SL + e.slot + enemy * 180)).troops;
    any = true;
  }
  if (!any) return undefined;
  return Math.floor((1 + troops) * (70 + 64 * roll(seed, turn, x, y)) / 100);
}

/** A number in [0, 1) fixed by its inputs (a hash: the same square and turn, the same roll). */
function roll(seed: number, turn: number, x: number, y: number): number {
  let h = (seed ^ Math.imul(turn, 0x9e3779b1) ^ Math.imul(x + 1, 0x85ebca6b) ^ Math.imul(y + 1, 0xc2b2ae35)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32;
}

/** An enemy unit seen moving: its icon, where it ended, and when. */
export interface SeenUnit {
  icon: number;
  type?: UnitType;
  race?: number;
  x: number;
  y: number;
  turn: number;
}

/**
 * What watching the enemy's movement phase shows: each unit's icon and where it went. A
 * unit is known only by its icon, so one leaving a square takes away one seen unit with
 * that icon.
 */
export class MovementLog {
  private seen: SeenUnit[] = [];

  moved(icon: number, from: [number, number], to: [number, number], turn: number): void {
    const i = this.seen.findIndex((u) => u.icon === icon && u.x === from[0] && u.y === from[1]);
    if (i >= 0) this.seen.splice(i, 1);
    const m = iconMeaning(icon);
    this.seen.push({ icon, ...m, x: to[0], y: to[1], turn });
  }

  /** A unit seen to vanish from (x, y) (eliminated, or taken aboard a transport). */
  vanished(icon: number, at: [number, number]): void {
    const i = this.seen.findIndex((u) => u.icon === icon && u.x === at[0] && u.y === at[1]);
    if (i >= 0) this.seen.splice(i, 1);
  }

  /** The units seen going into (x, y) and not seen leaving it. */
  at(x: number, y: number): SeenUnit[] {
    return this.seen.filter((u) => u.x === x && u.y === y);
  }
}

/** Mountain nations by race, for an icon that shows one (ogres: Blode). */
const NATION_OF_RACE: Record<number, number> = { 9: 0 };
/** A plain nation for each side, for a unit whose nation isn't known (Neraka, Solanthus). */
const PLAIN_NATION = [12, 19];

/** Troops guessed for a unit seen without recon, by type. */
const TYPICAL_TROOPS: Partial<Record<UnitType, number>> = {
  [UnitType.Dragon]: 4, [UnitType.Fleet]: 20, [UnitType.Pegasus]: 60, [UnitType.Griffon]: 120,
};

/** Strength per trooper, as the combat rules give it at quality 3 (dragons: 200 each). */
function strengthPerTrooper(type: UnitType): number {
  if (type === UnitType.Dragon) return 200;
  if (type === UnitType.Pegasus || type === UnitType.Griffon) return 1.5;
  return 3;
}

export interface KnowledgeOptions {
  viewer: Side;
  /** A unit type's movement allowance (the manual's figures). */
  baseOp: (type: UnitType) => number;
  /** The recon estimate of a square's troops, if the AI has looked. */
  recon?: (x: number, y: number) => number | undefined;
  /** What it saw of the enemy's movement (the "watching movement" option). */
  log?: MovementLog;
  /** Assume the most the evidence allows: recon may show as little as 70% of the troops. */
  careful?: boolean;
  /**
   * Assume a stack may hide a dragon (the careful guess when the enemy has dragons and its
   * movement wasn't watched): dragons fly far, and a stack doesn't show what is in it.
   */
  stacksMayHideDragons?: boolean;
}

/**
 * The enemy units the AI believes in, for the threat map. A single unit is what its icon
 * shows. A stack is the units seen going into it, plus the rest unknown, taken as
 * infantry with all the recon estimate's troops (and, when told to, a possible dragon).
 * Unknown nations are plain ones, except a race that shows a mountain nation (ogres).
 */
export function knownEnemies(view: EnemySquare[], opts: KnowledgeOptions): KnownEnemy[] {
  const side = (1 - opts.viewer) as Side;
  const out: KnownEnemy[] = [];
  const troopsSeen = (sq: EnemySquare, type: UnitType) => {
    const r = opts.recon?.(sq.x, sq.y);
    if (r === undefined) return TYPICAL_TROOPS[type] ?? 150;
    return opts.careful ? Math.round(r / 0.7) : r;
  };
  const unit = (x: number, y: number, type: UnitType, race: number | undefined, troops: number, icon?: number): KnownEnemy => ({
    side, x, y, type, nation: race !== undefined && race in NATION_OF_RACE ? NATION_OF_RACE[race]! : PLAIN_NATION[side]!,
    op: nextTurnOp(opts.baseOp(type), {}), strength: troops * strengthPerTrooper(type), ...(icon !== undefined ? { icon } : {}),
  });
  for (const sq of view) {
    if (sq.units === 'one') {
      const type = sq.type ?? UnitType.Infantry;
      out.push(unit(sq.x, sq.y, type, sq.race, troopsSeen(sq, type), sq.icon));
      continue;
    }
    for (const u of opts.log?.at(sq.x, sq.y) ?? []) {
      // Seen going in. Its troops are in the recon total (given to the rest below), so
      // only dragons, whose strength isn't counted by troops, add their own.
      const type = u.type ?? UnitType.Infantry;
      if (type === UnitType.Dragon) out.push(unit(sq.x, sq.y, type, u.race, TYPICAL_TROOPS[type]!, u.icon));
      else out.push({ ...unit(sq.x, sq.y, type, u.race, 0, u.icon) });
    }
    out.push(unit(sq.x, sq.y, UnitType.Infantry, undefined, troopsSeen(sq, UnitType.Infantry)));
    const seenDragon = (opts.log?.at(sq.x, sq.y) ?? []).some((u) => u.type === UnitType.Dragon);
    if (opts.stacksMayHideDragons && !seenDragon) out.push(unit(sq.x, sq.y, UnitType.Dragon, undefined, TYPICAL_TROOPS[UnitType.Dragon]!));
  }
  return out;
}

/**
 * Each unit type's movement allowance, as the manual lists them: the most any unit of the
 * type has in module S's table of base OP (one entry per unit), the careful guess for a
 * unit known only by its type.
 */
export function baseOpByType(s: StateBlock, table: number[]): (type: UnitType) => number {
  const most = new Map<UnitType, number>();
  for (let u = 0; u < Math.min(255, table.length); u++) {
    const type = readUnit(s, u).type;
    most.set(type, Math.max(most.get(type) ?? 0, table[u]!));
  }
  return (type) => most.get(type) ?? 4;
}

/**
 * Watching the enemy move (the option): each time it looks, it compares where the enemy's
 * visible units are with where they were, and logs what a person watching would have
 * seen: units, by icon, moving from one square to another, appearing (reinforcements, new
 * allies) and vanishing. The path a unit took doesn't matter for knowing what is in a
 * stack, only where it went. At its first look it knows only what the map shows: the
 * units standing alone, not what is inside stacks.
 */
export class MovementWatcher {
  readonly log = new MovementLog();
  private last: Map<number, { x: number; y: number; icon: number }> | undefined;

  constructor(private readonly viewer: Side) {}

  update(s: StateBlock, t: MapTables, turn: number): void {
    const enemy = (1 - this.viewer) as Side;
    const now = new Map<number, { x: number; y: number; icon: number }>();
    for (let slot = 0; slot < SLOTS[enemy]; slot++) {
      const unit = s.peek(SL + slot + enemy * 180);
      if (unit === 255) continue;
      const p = UD + (slot + enemy * 180) * 4;
      const x = s.peek(p), y = s.peek(p + 1);
      if (x > t.maxX || y > t.maxY || s.peek(p + 3) & 0x80) continue;
      now.set(unit, { x, y, icon: s.peek(p + 2) - 64 - 17 * enemy });
    }
    if (!this.last) {
      // The first look: units standing alone show their icons; stacks don't.
      const count = new Map<string, number>();
      for (const u of now.values()) count.set(`${u.x},${u.y}`, (count.get(`${u.x},${u.y}`) ?? 0) + 1);
      for (const u of now.values()) if (count.get(`${u.x},${u.y}`) === 1) this.log.moved(u.icon, [-1, -1], [u.x, u.y], turn);
    } else {
      for (const [unit, was] of this.last) {
        const is = now.get(unit);
        if (!is) this.log.vanished(was.icon, [was.x, was.y]);
        else if (is.x !== was.x || is.y !== was.y) this.log.moved(is.icon, [was.x, was.y], [is.x, is.y], turn);
      }
      for (const [unit, is] of now) if (!this.last.has(unit)) this.log.moved(is.icon, [-1, -1], [is.x, is.y], turn);
    }
    this.last = now;
  }
}
