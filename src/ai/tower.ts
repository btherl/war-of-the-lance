// Neraka's tower (docs/whitestone-strategy.md, priority 4): with Neraka's capital, one of
// the two places Whitestone must hold at the same conquest check to win (docs/rules/
// turn.md). It is taken whenever it is undefended, or defended lightly enough to take at
// good odds (the harrying rules), and occupied only if it can be held: the units moving in
// would not lose more next turn than the base's limits allow (the tower's +150% helps).

import { type StateBlock, unitArray } from '../engine/state/block';
import { readUnit, type Side, UnitType } from '../engine/state/units';
import { moverOf, reach } from './reach';
import { threatMap } from './threat-map';
import { exposure } from './base-defence';
import { DEFAULT_HARRY, type HarryInput, type HarryPlan, planHarry } from './harry';
import { effectiveStrength, type Move } from './rotation';
import type { MapTablesApi as MapTables } from '../engine/api';
import { placeUnit, removeUnit } from '../engine/foundations';

/** The tower north-west of Neraka's capital (41, 21). */
export const NERAKA_TOWER: [number, number] = [40, 18];

export type TowerPlan = { kind: 'occupy'; moves: Move[] } | { kind: 'attack'; plan: HarryPlan };

const position = (s: StateBlock, viewer: Side, unit: number): [number, number] => {
  const p = 0xe7b8 + (s.peek(unitArray(7) + unit) + viewer * 180) * 4;
  return [s.peek(p), s.peek(p + 1)];
};

export function planTower(input: Omit<HarryInput, 'targets'>): TowerPlan | undefined {
  const { s, t, viewer, enemies, rnd } = input;
  const params = input.params ?? DEFAULT_HARRY;
  const [tx, ty] = NERAKA_TOWER;
  const held = enemies.some((e) => e.x === tx && e.y === ty);
  if (held) {
    const plan = planHarry({ ...input, targets: [NERAKA_TOWER] })[0];
    return plan ? { kind: 'attack', plan } : undefined;
  }
  // Empty: up to two big units (the tower's stacking limit), the strongest that can get there.
  const able = input.units
    .filter((u) => {
      const at = position(s, viewer, u);
      return reach(s, t, moverOf(s, u), at[0], at[1], readUnit(s, u).op).canEnd(tx, ty);
    })
    .sort((a, b) => effectiveStrength(s, b) - effectiveStrength(s, a))
    .slice(0, 2);
  if (!able.length) return undefined;
  const after = s.clone();
  const moves: Move[] = [];
  for (const u of able) {
    const from = position(s, viewer, u);
    const slot = after.peek(unitArray(7) + u);
    removeUnit(after, t, viewer, slot);
    placeUnit(after, t, viewer, slot, tx, ty);
    moves.push({ unit: u, from, to: NERAKA_TOWER });
  }
  const e = exposure(after, viewer, able, NERAKA_TOWER, threatMap(s, t, enemies, viewer), params, rnd);
  if (e.expectedLossShare > params.maxLossShare || e.destroyedChance > params.maxDestroyed) return undefined;
  void UnitType;
  return { kind: 'occupy', moves };
}
