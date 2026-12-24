// The price of moving, in fatigue. Each fatigue point costs a unit 4%
// of its strength. A unit gains fatigue as it moves (each step, 80% of the time for ground
// units, 50% for fliers, 20% for fleets; never wizards or citadels), and at the end of the
// turn recovers 1 + its unused OP (twice over out of enemy zones of control, scaled for
// distance from home, per a divisor for its type), but not in winter or on turn 1
// (docs/rules/turn.md, "Recovery"). So moving costs the steps, and the recovery given up.
//
// The price is high when enemies are near (the steps' fatigue counts now, as they may
// attack before the turn ends, and next turn's difference too), and low in the clear (a
// quarter of next turn's difference).

import { fac } from '../engine/applesoft/fac';
import { type StateBlock, TU, unitArray } from '../engine/state/block';
import { terrainAt } from '../engine/state/map';
import { readUnit, type Side, UnitType } from '../engine/state/units';
import { movementClass } from '../rules/movement/steps';
import { CAPITALS } from './roles';
import type { MapTablesApi as MapTables } from '../engine/api';
import { zoneOfControl } from '../engine/foundations';

/** The fatigue a step adds, on average (movement-steps.md, step 19: +1 unless 100 × RND < 20 + 30 × class). */
export function stepFatigue(type: UnitType): number {
  if (type === UnitType.Wizard || type === UnitType.Citadel) return 0;
  return 1 - (20 + 30 * movementClass(type)) / 100;
}

/**
 * The home square of a unit of nation n as recovery reads it: bytes n and n + 1 of the
 * capitals table (overlapping from one nation to the next, as the original reads them;
 * S calls the nation its race: it reads unit array 3).
 */
const HOME = CAPITALS.flat();

/**
 * The fatigue `unit` (of `fatigue` now) can expect after the end-of-turn recovery, standing
 * on `at` with `opLeft` OP unused (status.md, step 8).
 */
export function expectedFatigue(s: StateBlock, t: MapTables, unit: number, at: [number, number], opLeft: number, fatigue: number): number {
  const turn = s.peek(TU);
  if (turn === 1 || turn % 5 === 0) return fatigue;
  const u = readUnit(s, unit);
  const owner = (s.peek(unitArray(6) + unit) % 3) as Side;
  const zoc = zoneOfControl(s, t, owner, at[0], at[1]).total !== 0 ? 1 : 0;
  let pct = 100, divisor = 1;
  const home = u.nation; // (unit array 3, mod 32: the nation)
  if (home <= 24) {
    const type = u.type;
    divisor = 1 + (type === UnitType.Cavalry || type === UnitType.Leader ? 1 : 0) + 9 * (type === UnitType.Fleet ? 1 : 0)
      + 3 * (type > UnitType.Fleet && type < UnitType.Citadel ? 1 : 0);
    let dist = Math.max(Math.abs(at[0] - HOME[home]!), Math.abs(at[1] - HOME[home + 1]!));
    const far = [3, 8, 10, 11, 14, 15, 17, 18].includes(home) ? 1 : 0;
    dist = fac(2).divInto(2 - far).mul(dist).int().st();
    const rough = [9, 14, 15, 16, 18].includes(terrainAt(s, at[0], at[1])) ? 20 : 0;
    pct = Math.max(33, Math.min(100, 100 + rough - 2 * dist - (owner === 0 ? 30 - turn : 0)));
  }
  const share = fac(100).divInto(pct).mul(Math.min(63, opLeft) * (2 - zoc)).st();
  return Math.max(0, fatigue - 1 - Math.floor(share / divisor));
}

/**
 * The price, in fatigue points, of `unit` moving from `from` to `to` in `steps` steps for
 * `cost` OP (0 for staying). `near`: whether enemies could reach it (where it is or goes).
 */
export function movePrice(s: StateBlock, t: MapTables, unit: number, from: [number, number], to: [number, number],
  steps: number, cost: number, near: boolean): number {
  if (steps === 0) return 0;
  const u = readUnit(s, unit);
  const added = steps * stepFatigue(u.type);
  const stay = expectedFatigue(s, t, unit, from, u.op, u.fatigue);
  const moved = expectedFatigue(s, t, unit, to, Math.max(0, u.op - cost), Math.min(24, u.fatigue + added));
  const later = moved - stay;
  return near ? added + later : later / 4;
}

/** A price in fatigue points as strength: 4% of `strength` a point. */
export const priceInStrength = (strength: number, price: number) => strength * 0.04 * price;
