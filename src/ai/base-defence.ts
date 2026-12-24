// The forward base's defence (docs/whitestone-strategy.md, priority 3): if the base is
// strong enough, hold; if it would be weakened and surrounded, fall back to stronger,
// safer ground first. For each square of the base it weighs:
//   - the threat: the believed enemy units that could attack it next turn (threat map);
//   - the exposure: those attackers fought against its defenders on its terrain, many
//     times, with the combat model: the expected share of troops lost, and the chance of
//     being destroyed;
//   - the escape: whether its slowest unit could still reach a square no enemy can
//     attack, if the enemy puts zones of control wherever it could be.
// It holds if every square's exposure is within the limits and none is cut off.

import { TU, UN, type StateBlock } from '../engine/state/block';
import { terrainAt } from '../engine/state/map';
import { readUnit, type Side, UnitType } from '../engine/state/units';
import { SL } from '../engine/state/block';
import { type Battle, type CombatUnit, isFortified, resolve } from '../rules/combat/model';
import { moverOf, reach } from './reach';
import { type KnownEnemy, nextTurnOp, type ThreatMap, threatMap } from './threat-map';
import type { MapTablesApi as MapTables } from '../engine/api';
import { unitsInSquare } from '../engine/foundations';

export interface DefenceParams {
  /** The most of its troops a square may expect to lose and still hold (0–1). */
  maxLossShare: number;
  /** The highest chance of a square being destroyed that the base accepts. */
  maxDestroyed: number;
  /** Battles fought to estimate each square's exposure. */
  battles: number;
}

/** First guesses, to be tuned in play (docs/whitestone-strategy.md, section 8). */
export const DEFAULT_DEFENCE: DefenceParams = { maxLossShare: 0.3, maxDestroyed: 0.1, battles: 300 };

export interface SquareAssessment {
  x: number;
  y: number;
  /** How many believed enemy units could attack it, and their estimated strength. */
  attackers: number;
  threat: number;
  /** The expected share of its troops lost if they all attack (0–1). */
  expectedLossShare: number;
  /** The chance it is destroyed outright. */
  destroyedChance: number;
  /** Whether its slowest unit could still get to a square no enemy can attack. */
  escape: boolean;
}

export interface BaseAssessment {
  squares: SquareAssessment[];
  hold: boolean;
  /** Where to fall back to, when not holding: the best square the garrison can reach now. */
  fallBackTo?: [number, number];
}

export interface BaseInput {
  s: StateBlock;
  t: MapTables;
  viewer: Side;
  /** The base's squares (each holding some of the viewer's units). */
  squares: [number, number][];
  /** The enemy units the AI believes in (knowledge.ts). */
  enemies: KnownEnemy[];
  /** One of its own units' movement allowance (its own units it knows exactly). */
  ownBaseOp: (unit: number) => number;
  params?: DefenceParams;
  rnd: () => number;
}

/** One of the viewer's units as the combat model takes it. */
export function ownCombatUnit(s: StateBlock, unit: number): CombatUnit {
  const u = readUnit(s, unit);
  return { type: u.type, troops: u.troops, quality: u.quality, item: u.item, fatigue: u.fatigue, race: u.race, fort: u.fort };
}

/** A believed enemy as an attacker for the combat model: troops from its strength at quality 3. */
export function believedAttacker(s: StateBlock, e: KnownEnemy): CombatUnit {
  const type = e.type ?? readUnit(s, e.unit!).type;
  if (type === UnitType.Dragon) return { type, troops: Math.max(1, Math.round(e.strength / 200)), quality: 1 };
  if (type === UnitType.Pegasus || type === UnitType.Griffon) return { type, troops: Math.max(1, Math.round(e.strength / 1.5)), quality: 3 };
  return { type, troops: Math.max(1, Math.round(e.strength / 3)), quality: 3 };
}

/** The viewer's units in (x, y). */
function ownUnits(s: StateBlock, t: MapTables, viewer: Side, x: number, y: number): number[] {
  return unitsInSquare(s, t, x, y).filter((e) => e.side === viewer).map((e) => s.peek(SL + e.slot + viewer * 180));
}

/** The unit with the smallest movement allowance (leaders and wizards aside, unless alone). */
function slowest(s: StateBlock, units: number[], baseOp: (unit: number) => number): number {
  const military = units.filter((u) => ![UnitType.Leader, UnitType.Wizard].includes(readUnit(s, u).type));
  const pool = military.length ? military : units;
  return pool.reduce((a, b) => (baseOp(b) < baseOp(a) ? b : a));
}

/**
 * How exposed `units` would be at `at` next turn: every believed enemy that could attack
 * the square does, and the combat model fights it `params.battles` times on the square's
 * terrain, the units standing. The expected share of their troops lost, and the chance
 * they are destroyed.
 */
export function exposure(s: StateBlock, viewer: Side, units: number[], at: [number, number], map: ThreatMap,
  params: DefenceParams, rnd: () => number): { expectedLossShare: number; destroyedChance: number } {
  const attackers = map.attackers(at[0], at[1]);
  if (!attackers.length || !units.length) return { expectedLossShare: 0, destroyedChance: 0 };
  const defenders = units.map((u) => ownCombatUnit(s, u));
  const battle: Battle = {
    attacker: (1 - viewer) as Side, attackers: attackers.map((e) => believedAttacker(s, e)), defenders,
    terrain: terrainAt(s, at[0], at[1]), defOrder: 1, attOrder: 2, level: s.peek(UN + 22) || 3, turn: s.peek(TU) || 8,
  };
  const troops = defenders.reduce((a, d) => a + d.troops, 0);
  let lost = 0, destroyed = 0;
  for (let i = 0; i < params.battles; i++) {
    const r = resolve(battle, rnd);
    lost += r.defenders.reduce((a, d) => a + d.loss, 0);
    destroyed += r.destroyed || r.defenders.every((d) => d.troopsAfter === 0) ? 1 : 0;
  }
  return { expectedLossShare: lost / params.battles / Math.max(1, troops), destroyedChance: destroyed / params.battles };
}

/**
 * Whether the slowest of `units` at `at` could get to a square no believed enemy can
 * attack next turn, with its full allowance, if the enemy put zones of control wherever
 * it could be.
 */
export function canEscape(s: StateBlock, t: MapTables, map: ThreatMap, units: number[], at: [number, number],
  ownBaseOp: (unit: number) => number): boolean {
  const u = slowest(s, units, ownBaseOp);
  const r = reach(s, t, moverOf(s, u), at[0], at[1], nextTurnOp(ownBaseOp(u), { favoured: false }), map.zoc);
  for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) {
    if (r.canEnd(x, y) && map.attackers(x, y).length === 0) return true;
  }
  return false;
}

/** Whether key `a` comes before key `b`, comparing in order (the first difference decides). */
function before(a: number[], b: number[]): boolean {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! < b[i]!;
  return false;
}

export function assessBase(input: BaseInput): BaseAssessment {
  const { s, t, viewer, enemies, ownBaseOp, rnd } = input;
  const params = input.params ?? DEFAULT_DEFENCE;
  const map = threatMap(s, t, enemies, viewer);
  const squares: SquareAssessment[] = input.squares.map(([x, y]) => {
    const units = ownUnits(s, t, viewer, x, y);
    const { expectedLossShare, destroyedChance } = exposure(s, viewer, units, [x, y], map, params, rnd);
    const escape = units.length === 0 || canEscape(s, t, map, units, [x, y], ownBaseOp);
    return { x, y, attackers: map.attackers(x, y).length, threat: map.strength(x, y), expectedLossShare, destroyedChance, escape };
  });
  const hold = squares.every((q) => q.escape && q.expectedLossShare <= params.maxLossShare && q.destroyedChance <= params.maxDestroyed);
  if (hold) return { squares, hold };

  // Fall back: from the most exposed square, the best square its slowest unit can reach
  // now: no enemy able to attack it first, then the least threatened; fortified ground
  // before open; then the nearest.
  const worst = squares.reduce((a, b) => (b.expectedLossShare > a.expectedLossShare ? b : a));
  const units = ownUnits(s, t, viewer, worst.x, worst.y);
  if (!units.length) return { squares, hold };
  const u = slowest(s, units, ownBaseOp);
  const r = reach(s, t, moverOf(s, u), worst.x, worst.y, readUnit(s, u).op);
  let best: { x: number; y: number; key: number[] } | undefined;
  for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) {
    if (!r.canEnd(x, y)) continue;
    const key = [map.strength(x, y), isFortified(terrainAt(s, x, y)) ? 0 : 1, Math.max(Math.abs(x - worst.x), Math.abs(y - worst.y))];
    if (!best || before(key, best.key)) best = { x, y, key };
  }
  return { squares, hold, ...(best ? { fallBackTo: [best.x, best.y] as [number, number] } : {}) };
}
