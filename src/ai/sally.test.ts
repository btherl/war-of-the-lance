// Sallies (docs/whitestone-strategy.md, tactics): a strong point's units attack an enemy
// next to it from where they stand. An attacker never moves, retreating or not, and one in
// a fortified square never advances, so the sally stays in the fort: it costs only the
// battle's losses and its fatigue. Worth it at good odds and a good trade, so long as the
// fort still holds afterwards.

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame } from '../test-support/original-game';
import { TU } from '../engine/state/block';
import { UnitType } from '../engine/state/units';
import { rndFrom } from '../site/simulate';
import { emptyBoard, HIGHLORD, NERAKA, put, WHITESTONE } from './test-board';
import type { KnownEnemy } from './threat-map';
import { threatMap } from './threat-map';
import { DEFAULT_SALLY, planSally } from './sally';

const have = !!loadOriginalDisks() && haveOriginalGame('whitestoneMoving');
const VINGAARD = 23;
const CITY: [number, number] = [28, 16];

function setup(enemies: { at: [number, number]; type: UnitType; troops: number; quality?: number }[], garrison = 220) {
  const { s, t } = emptyBoard();
  s.poke(TU, 12);
  s.poke(TU + 607 + VINGAARD, 50 + (s.peek(TU + 607 + VINGAARD) % 50));
  for (const slot of [40, 41, 42]) put(s, t, WHITESTONE, slot, CITY[0], CITY[1], UnitType.Infantry, VINGAARD, { troops: garrison, quality: 4, op: 6 });
  const known: KnownEnemy[] = enemies.map((e, i) => {
    const unit = put(s, t, HIGHLORD, 40 + i, e.at[0], e.at[1], e.type, NERAKA, { troops: e.troops, quality: e.quality ?? 3 });
    return { unit, x: e.at[0], y: e.at[1], op: 6, strength: e.type === UnitType.Dragon ? e.troops * 200 : e.troops * (e.quality ?? 3) };
  });
  return { s, t, known, map: threatMap(s, t, known, WHITESTONE) };
}

describe.skipIf(!have)('sallies', () => {
  it('a lone cavalry next to the city in the open: the garrison attacks it from the city', () => {
    const { s, t, known, map } = setup([{ at: [29, 16], type: UnitType.Cavalry, troops: 130 }]);
    const plans = planSally({ s, t, viewer: WHITESTONE, points: [CITY], enemies: known, map, rnd: rndFrom(1) });
    expect(plans).toHaveLength(1);
    expect(plans[0]!.target).toEqual([29, 16]);
    expect(plans[0]!.attackers.length).toBe(3);
    for (const m of plans[0]!.attackers) expect(m.to).toEqual(CITY);
    expect([1, 2]).toContain(plans[0]!.order);
    expect(plans[0]!.enemyLoss).toBeGreaterThan(plans[0]!.ownLoss);
  });

  it('not against a much stronger stack (poor odds, a bad trade)', () => {
    const { s, t, known, map } = setup([
      { at: [29, 16], type: UnitType.Infantry, troops: 480, quality: 6 },
      { at: [29, 16], type: UnitType.Infantry, troops: 480, quality: 6 },
    ]);
    expect(planSally({ s, t, viewer: WHITESTONE, points: [CITY], enemies: known, map, rnd: rndFrom(2) })).toEqual([]);
  });

  it('against a lone dragon stack, yes: under 10 troops, any attack counts it destroyed, and each dragon risks death', () => {
    const { s, t, known, map } = setup([{ at: [29, 16], type: UnitType.Dragon, troops: 6 }]);
    const plans = planSally({ s, t, viewer: WHITESTONE, points: [CITY], enemies: known, map, rnd: rndFrom(2) });
    expect(plans).toHaveLength(1);
    expect(plans[0]!.enemyLoss).toBeGreaterThan(plans[0]!.ownLoss);
  });

  it('not when the losses would leave a fort that holds unable to hold', () => {
    // A garrison that just holds (3 × 90 troops × quality 4 × 2.5 for the city = 2,700,
    // against 120 + 2,400: 480 troops at quality 5); the sally's losses and fatigue would
    // cost it that.
    const { s, t, known, map } = setup([
      { at: [29, 16], type: UnitType.Infantry, troops: 60, quality: 2 },
      { at: [30, 17], type: UnitType.Infantry, troops: 480, quality: 5 },
    ], 90);
    const plans = planSally({ s, t, viewer: WHITESTONE, points: [CITY], enemies: known, map, rnd: rndFrom(3), params: { ...DEFAULT_SALLY, minOdds: 0, minTrade: 0, minGain: 0 } });
    expect(plans).toEqual([]);
  });

  it("tunnelRule: never out of a dwarven fort but into a tunnel or tunnel entrance (Kaolyn's fort at (26, 23): module F skips it)", () => {
    const { s, t } = emptyBoard();
    s.poke(TU, 12);
    const FORT: [number, number] = [26, 23];
    for (const slot of [40, 41]) put(s, t, WHITESTONE, slot, FORT[0], FORT[1], UnitType.Infantry, 5, { troops: 220, quality: 4, op: 6 });
    const unit = put(s, t, HIGHLORD, 40, 27, 23, UnitType.Cavalry, NERAKA, { troops: 130, quality: 3 });
    const known: KnownEnemy[] = [{ unit, x: 27, y: 23, op: 6, strength: 390 }];
    const input = { s, t, viewer: WHITESTONE, points: [FORT], enemies: known, map: threatMap(s, t, known, WHITESTONE), rnd: rndFrom(1) };
    expect(planSally(input)).toHaveLength(1);
    expect(planSally({ ...input, tunnelRule: true })).toEqual([]);
  });
});
