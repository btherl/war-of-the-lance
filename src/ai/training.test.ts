// Training: low-quality infantry and cavalry next to the enemy attack
// under LIGHT orders, a stack that can't gain quality first, then the weakest.

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame } from '../test-support/original-game';
import { SL, type StateBlock } from '../engine/state/block';
import { readUnit, type Side, UnitType, writeUnit } from '../engine/state/units';
import { emptyBoard, HIGHLORD, NERAKA, put, WHITESTONE } from './test-board';
import type { KnownEnemy } from './threat-map';
import { planTraining, type TrainingInput } from './training';
import type { Sq } from './front';
import { Terrain, terrainAt } from '../engine/state/map';

const have = !!loadOriginalDisks() && haveOriginalGame('whitestoneMoving');
const NATION = 13;
const PARAMS = { maxQuality: 3, maxFatigue: 4 };
const slots = (s: StateBlock, side: Side) => Array.from({ length: 180 }, (_, i) => i).filter((i) => s.peek(SL + i + side * 180) !== 255);

describe.skipIf(!have)('training', () => {
  /** Our unit at (30, 15); enemies seen west (29, 15) and east (31, 15). */
  function board(ours: { type?: UnitType; quality?: number; fatigue?: number } = {}) {
    const { s, t } = emptyBoard();
    const ws = slots(s, WHITESTONE), hl = slots(s, HIGHLORD);
    const unit = put(s, t, WHITESTONE, ws[0]!, 30, 15, ours.type ?? UnitType.Infantry, NATION,
      { troops: 150, quality: ours.quality ?? 3, fatigue: ours.fatigue ?? 0 });
    let n = 0;
    const enemy = (x: number, y: number, type: UnitType, troops: number, icon?: number): KnownEnemy => ({
      unit: put(s, t, HIGHLORD, hl[n++]!, x, y, type, NERAKA, { troops }), x, y, op: 6,
      strength: type === UnitType.Dragon ? troops * 200 : troops * 3, type, ...(icon !== undefined ? { icon } : {}) });
    const input = (enemies: KnownEnemy[], more: Partial<TrainingInput> = {}): TrainingInput => ({
      s, finals: [{ unit, at: [30, 15] }], enemies, excluded: () => false, attacked: new Set(), params: PARAMS, ...more });
    return { s, unit, enemy, input };
  }
  const west: Sq = [29, 15], east: Sq = [31, 15];

  it('attacks a stack that cannot gain quality before a weaker one that can', () => {
    const { enemy, input, unit } = board();
    const enemies = [enemy(29, 15, UnitType.Infantry, 50, 14), enemy(31, 15, UnitType.Dragon, 3, 1)];
    expect(planTraining(input(enemies))).toEqual([{ unit, at: [30, 15], target: east }]);
  });

  it("Soth's undead (quality 7) cannot gain either", () => {
    const { enemy, input } = board();
    const enemies = [enemy(29, 15, UnitType.Infantry, 50, 5), enemy(31, 15, UnitType.Infantry, 120, 17)];
    expect(planTraining(input(enemies))[0]!.target).toEqual(east);
  });

  it('among stacks that can gain, the weakest', () => {
    const { enemy, input } = board();
    const enemies = [enemy(29, 15, UnitType.Infantry, 200, 5), enemy(31, 15, UnitType.Infantry, 120, 5)];
    expect(planTraining(input(enemies))[0]!.target).toEqual(east);
  });

  it('cavalry trains too; not quality 4, fatigue 5, a leader, or a unit excluded (a doomed defence, already attacking)', () => {
    const one = (b: ReturnType<typeof board>, more: Partial<TrainingInput> = {}) => planTraining(b.input([b.enemy(29, 15, UnitType.Infantry, 100, 5)], more));
    expect(one(board({ type: UnitType.Cavalry, quality: 2 }))).toHaveLength(1);
    expect(one(board({ quality: 4 }))).toEqual([]);
    expect(one(board({ fatigue: 5 }))).toEqual([]);
    expect(one(board({ fatigue: 4 }))).toHaveLength(1);
    expect(one(board({ type: UnitType.Leader }))).toEqual([]);
    expect(one(board(), { excluded: () => true })).toEqual([]);
  });

  it('with onlyNoGain: only stacks that cannot gain, a leader with them allowed; with minTroops, no small trainees', () => {
    const pure = { ...PARAMS, onlyNoGain: true, minTroops: 100 };
    const b = board();
    const weak = [b.enemy(29, 15, UnitType.Infantry, 20, 5)];
    expect(planTraining(b.input(weak, { params: pure }))).toEqual([]);
    const l = board();
    const leader = [l.enemy(31, 15, UnitType.Dragon, 3, 1), l.enemy(31, 15, UnitType.Leader, 1, 3)];
    expect(planTraining(l.input(leader, { params: pure }))[0]!.target).toEqual(east);
    const small = board();
    const s = small.s, x = readUnit(s, small.unit); x.troops = 99; writeUnit(s, small.unit, x);
    expect(planTraining(small.input([small.enemy(31, 15, UnitType.Dragon, 3, 1)], { params: pure }))).toEqual([]);
  });

  it('leaves a square already attacked alone, and attacks nothing two squares away', () => {
    const b = board();
    const enemies = [b.enemy(29, 15, UnitType.Dragon, 3, 1), b.enemy(31, 15, UnitType.Infantry, 100, 5)];
    expect(planTraining(b.input(enemies, { attacked: new Set([`${west}`]) }))[0]!.target).toEqual(east);
    const far = board();
    expect(planTraining(far.input([far.enemy(32, 15, UnitType.Infantry, 50, 5)]))).toEqual([]);
  });

  it("tunnelRule: never out of a dwarven fort but into a tunnel or tunnel entrance (Kaolyn's fort at (26, 23): module F skips it)", () => {
    const { s, t } = emptyBoard();
    expect(terrainAt(s, 26, 23)).toBe(Terrain.DwarvenFort);
    const unit = put(s, t, WHITESTONE, slots(s, WHITESTONE)[0]!, 26, 23, UnitType.Infantry, 5, { troops: 150, quality: 3 });
    const e = put(s, t, HIGHLORD, slots(s, HIGHLORD)[0]!, 27, 23, UnitType.Infantry, NERAKA, { troops: 100 });
    const input: TrainingInput = { s, finals: [{ unit, at: [26, 23] }], enemies: [{ unit: e, x: 27, y: 23, op: 6, strength: 300, type: UnitType.Infantry, icon: 5 }],
      excluded: () => false, attacked: new Set(), params: PARAMS };
    expect(planTraining(input)).toHaveLength(1);
    expect(planTraining({ ...input, tunnelRule: true })).toEqual([]);
  });
});
