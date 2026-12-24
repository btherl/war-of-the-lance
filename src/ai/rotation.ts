// Rotating the forward base's defenders (docs/whitestone-strategy.md, priority 3): tired
// units at the front swap with fresh ones resting in the base's city or tower.
//
// Fatigue costs 4% of strength a point, and recovers from unused OP, twice as fast out of
// enemy zone of control and faster in a city or fort (the +20% that offsets being far from
// home; docs/rules/turn.md, "Recovery"). So a tired unit should rest standing still in the
// city, while a fresh one takes its place, but only when the fresh one is at least as
// strong, so the front never weakens, and only when both can make the move this turn.

import { type StateBlock, unitArray } from '../engine/state/block';
import { readUnit, type Side, UnitType } from '../engine/state/units';
import { SL } from '../engine/state/block';
import { moverOf, reach } from './reach';
import { isCommander } from './threat-map';
import type { MapTablesApi as MapTables } from '../engine/api';
import { placeUnit, removeUnit, unitsInSquare } from '../engine/foundations';

export interface Move {
  unit: number;
  from: [number, number];
  to: [number, number];
}

export interface RotationInput {
  s: StateBlock;
  t: MapTables;
  viewer: Side;
  /** The base's squares facing the enemy. */
  front: [number, number][];
  /** The squares where units rest (the city, the tower). */
  rest: [number, number][];
  /** Fatigue from which a unit counts as tired (8: 32% weaker). */
  tiredFatigue?: number;
}

/** A unit's fighting strength as fatigue leaves it: troops × quality × (100 − 4 × fatigue)%. */
export function effectiveStrength(s: StateBlock, unit: number): number {
  const u = readUnit(s, unit);
  const per = u.type === UnitType.Dragon ? 200 : Math.max(1, u.quality) / (u.type === UnitType.Pegasus || u.type === UnitType.Griffon ? 2 : 1);
  return u.troops * per * (100 - 4 * u.fatigue) / 100;
}

/** The viewer's military units in (x, y). */
function military(s: StateBlock, t: MapTables, viewer: Side, [x, y]: [number, number]): number[] {
  return unitsInSquare(s, t, x, y).filter((e) => e.side === viewer).map((e) => s.peek(SL + e.slot + viewer * 180))
    .filter((u) => !isCommander(readUnit(s, u).type) && readUnit(s, u).type !== UnitType.Fleet);
}

/** Moves `unit` in `s` if it can reach `to` this turn; returns whether it could. */
function tryMove(s: StateBlock, t: MapTables, viewer: Side, unit: number, from: [number, number], to: [number, number]): boolean {
  const r = reach(s, t, moverOf(s, unit), from[0], from[1], readUnit(s, unit).op);
  if (!r.canEnd(to[0], to[1])) return false;
  const slot = s.peek(unitArray(7) + unit);
  removeUnit(s, t, viewer, slot);
  placeUnit(s, t, viewer, slot, to[0], to[1]);
  return true;
}

/**
 * The swaps to make this turn: for each tired unit at the front (most tired first), the
 * strongest fresh unit at rest that is at least as strong, if both moves can be made. The
 * fresh unit goes first (so a full city has room), or else the tired one.
 */
export function planRotation(input: RotationInput): Move[] {
  const { t, viewer } = input;
  const tired = input.tiredFatigue ?? 8;
  let work = input.s.clone();
  const moves: Move[] = [];
  const used = new Set<number>();
  const fronts = input.front.flatMap((f) => military(work, t, viewer, f).map((u) => ({ u, at: f })))
    .filter(({ u }) => readUnit(work, u).fatigue >= tired)
    .sort((a, b) => readUnit(work, b.u).fatigue - readUnit(work, a.u).fatigue);
  for (const { u, at } of fronts) {
    const candidates = input.rest.flatMap((r) => military(work, t, viewer, r).map((c) => ({ c, from: r })))
      .filter(({ c }) => !used.has(c) && readUnit(work, c).fatigue < tired && effectiveStrength(work, c) >= effectiveStrength(work, u))
      .sort((a, b) => effectiveStrength(work, b.c) - effectiveStrength(work, a.c));
    for (const { c, from } of candidates) {
      const swap = (first: [number, [number, number], [number, number]], second: [number, [number, number], [number, number]]) => {
        const trial = work.clone();
        if (!tryMove(trial, t, viewer, ...first) || !tryMove(trial, t, viewer, ...second)) return undefined;
        return trial;
      };
      const freshFirst = swap([c, from, at], [u, at, from]);
      const tiredFirst = freshFirst ? undefined : swap([u, at, from], [c, from, at]);
      const done = freshFirst ?? tiredFirst;
      if (!done) continue;
      work = done;
      used.add(c);
      used.add(u);
      if (freshFirst) moves.push({ unit: c, from, to: at }, { unit: u, from: at, to: from });
      else moves.push({ unit: u, from: at, to: from }, { unit: c, from, to: at });
      break;
    }
  }
  return moves;
}
