// Fleets intercepting enemy fleets (docs/rules/naval.md). A naval
// battle starts in module J when a fleet of the moving side ends its move next to enemy
// fleets; each round sinks ships on both sides, more the better the odds (strength ratio
// classes 1:1, 2:1, 3:1), and troops aboard a fleet that is hit die with its ships. So the
// free fleets sail together, to one square next to a known enemy fleet, when their strength
// is at least `ratio` times what the enemy's could be.
//
// The AI knows an enemy fleet as its icon shows it (a typical 20 ships, or what recon
// says: knowledge.ts), and assumes the minotaurs' quality 5, the careful guess. A stack at
// sea is fleets (nothing else can be there); the default Highlord AI keeps them in fours.

import type { StateBlock } from '../engine/state/block';
import { readUnit, type Side, UnitType } from '../engine/state/units';
import { Terrain, terrainAt } from '../engine/state/map';
import { moverOf, reach } from './reach';
import type { Move } from './rotation';
import { positionOf } from './front';
import type { KnownEnemy } from './threat-map';
import type { MapTablesApi as MapTables } from '../engine/api';

/** A fleet's naval strength (naval.md, a fleet's strength): ships × (55 + 15 × quality − fatigue / 2)%. */
export const navalStrength = (ships: number, quality: number, fatigue: number) => ships * (55 + 15 * quality - fatigue / 2) / 100;

/** The quality assumed for an enemy fleet: the minotaurs' (5). */
const ENEMY_QUALITY = 5;

/**
 * The enemy's fleets, by square, with their believed strength: anything on water is fleets
 * (and what they carry). A square's ships: what its strength says (3 a ship), or 20 for each
 * fleet seen going in (a stack's units are known by type only, their troops in the stack's
 * total), whichever is more; at quality 5.
 */
export function enemyFleetSquares(s: StateBlock, enemies: KnownEnemy[]): { at: [number, number]; strength: number }[] {
  const water = (x: number, y: number) => [Terrain.Coast, Terrain.Sea, Terrain.Maelstrom].includes(terrainAt(s, x, y));
  const isFleet = (e: KnownEnemy) => e.type === UnitType.Fleet || (e.unit !== undefined && readUnit(s, e.unit).type === UnitType.Fleet);
  const bySquare = new Map<string, { at: [number, number]; strength: number; fleets: number }>();
  for (const e of enemies) {
    if (!isFleet(e) && !water(e.x, e.y)) continue;
    const k = `${e.x},${e.y}`;
    const cur = bySquare.get(k) ?? { at: [e.x, e.y] as [number, number], strength: 0, fleets: 0 };
    cur.strength += e.strength;
    if (isFleet(e)) cur.fleets++;
    bySquare.set(k, cur);
  }
  return [...bySquare.values()].map((v) => ({ at: v.at, strength: navalStrength(Math.max(Math.round(v.strength / 3), 20 * Math.max(1, v.fleets)), ENEMY_QUALITY, 0) }));
}

export interface InterceptInput {
  s: StateBlock;
  t: MapTables;
  viewer: Side;
  /** The fleets free to sail. */
  fleets: number[];
  enemies: KnownEnemy[];
  /** Attack only at this ratio of strength or better. */
  ratio: number;
  /** Only the enemy fleets on these squares (the others still count for the strength around them). */
  targets?: [number, number][];
}

/**
 * The fleets' moves for one interception this turn: the enemy fleet square, and the square
 * next to it, where the most strength can gather (those fleets that can get there), if that
 * is at least `ratio` times the enemy's there (believed ships at quality 5).
 */
export function planIntercept(input: InterceptInput): Move[] {
  const { s, t, viewer } = input;
  const own = input.fleets.map((f) => {
    const u = readUnit(s, f);
    const at = positionOf(s, viewer, f);
    return { f, at, strength: navalStrength(u.troops, u.quality, u.fatigue), r: reach(s, t, moverOf(s, f), at[0], at[1], u.op) };
  });
  const fleetSquares = new Map(enemyFleetSquares(s, input.enemies).map((f) => [`${f.at}`, f]));
  let best: { to: [number, number]; who: typeof own; margin: number } | undefined;
  for (const target of fleetSquares.values()) {
    if (input.targets && !input.targets.some(([x, y]) => x === target.at[0] && y === target.at[1])) continue;
    // (Enemy fleets in the squares around the battle square join it too.)
    const around = (sq: [number, number]) => [...fleetSquares.values()].filter((o) => Math.max(Math.abs(o.at[0] - sq[0]), Math.abs(o.at[1] - sq[1])) <= 1)
      .reduce((a, o) => a + o.strength, 0);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const sq: [number, number] = [target.at[0] + dx, target.at[1] + dy];
      if (sq[0] < 0 || sq[1] < 0 || sq[0] > t.maxX || sq[1] > t.maxY || terrainAt(s, sq[0], sq[1]) === Terrain.Maelstrom) continue; // (stuck there, and battered)
      const who = own.filter((o) => (o.at[0] === sq[0] && o.at[1] === sq[1]) || o.r.canEnd(sq[0], sq[1]));
      const ours = who.reduce((a, o) => a + o.strength, 0);
      const theirs = around(sq);
      if (!who.length || ours < input.ratio * theirs) continue;
      const margin = ours / theirs;
      if (!best || margin > best.margin) best = { to: sq, who, margin };
    }
  }
  if (!best) return [];
  return best.who.filter((o) => o.at[0] !== best!.to[0] || o.at[1] !== best!.to[1]).map((o) => ({ unit: o.f, from: o.at, to: best!.to }))
    .concat(best.who.filter((o) => o.at[0] === best!.to[0] && o.at[1] === best!.to[1]).map((o) => ({ unit: o.f, from: o.at, to: o.at })));
}
