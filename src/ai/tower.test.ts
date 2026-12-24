// Neraka's tower (40, 18), one of the two places Whitestone must hold to win
// (docs/whitestone-strategy.md, priority 4): taken whenever it is undefended, or defended
// lightly enough to take at good odds, and held if it can be held.

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame } from '../test-support/original-game';
import { Terrain, terrainAt } from '../engine/state/map';
import { readUnit, UnitType } from '../engine/state/units';
import type { StateBlock } from '../engine/state/block';
import { emptyBoard, find, HIGHLORD, NERAKA, put, WHITESTONE } from './test-board';
import type { KnownEnemy } from './threat-map';
import { reach } from './reach';
import { NERAKA_TOWER, planTower } from './tower';
import { rndFrom } from '../site/simulate';
import type { MapTablesApi as MapTables } from '../engine/api';

const have = !!loadOriginalDisks() && haveOriginalGame('whitestoneMoving');
const SOLANTHUS = 19;
const ownBaseOp = () => 5;
const BASE: [number, number] = [38, 12];

/** A square from which infantry can walk into the tower in 5 OP, but not next to it. */
function approach(s: StateBlock, t: MapTables): [number, number] {
  return find(t, (x, y) => {
    if (Math.max(Math.abs(x - NERAKA_TOWER[0]), Math.abs(y - NERAKA_TOWER[1])) < 2 || terrainAt(s, x, y) === Terrain.Mountain) return false;
    const r = reach(s, t, { side: WHITESTONE, unit: 255, type: UnitType.Infantry, nation: SOLANTHUS, carrying: false }, x, y, 5);
    return r.canEnd(NERAKA_TOWER[0], NERAKA_TOWER[1]) && r.canEnd(BASE[0], BASE[1]) === false && r.opLeft(x, y) === 5;
  });
}

function enemy(s: StateBlock, t: MapTables, slot: number, at: [number, number], type: UnitType, troops: number, op: number, quality = 3): KnownEnemy {
  const unit = put(s, t, HIGHLORD, slot, at[0], at[1], type, NERAKA, { troops, quality });
  return { unit, x: at[0], y: at[1], op, strength: type === UnitType.Dragon ? troops * 200 : troops * Math.max(1, readUnit(s, unit).quality) };
}

describe.skipIf(!have)("Neraka's tower", () => {
  it('is the tower square', () => {
    const { s } = emptyBoard();
    expect(terrainAt(s, ...NERAKA_TOWER)).toBe(Terrain.Tower);
  });

  it('empty and safe to hold: occupied', () => {
    const { s, t } = emptyBoard();
    const from = approach(s, t);
    const unit = put(s, t, WHITESTONE, 40, from[0], from[1], UnitType.Infantry, SOLANTHUS, { troops: 220, quality: 4, op: 5 });
    const plan = planTower({ s, t, viewer: WHITESTONE, units: [unit], enemies: [], havens: [BASE], ownBaseOp, rnd: rndFrom(1) });
    expect(plan).toEqual({ kind: 'occupy', moves: [{ unit, from, to: NERAKA_TOWER }] });
  });

  it('empty but not holdable against what could fall on it: left alone', () => {
    const { s, t } = emptyBoard();
    const from = approach(s, t);
    const unit = put(s, t, WHITESTONE, 40, from[0], from[1], UnitType.Infantry, SOLANTHUS, { troops: 120, quality: 3, op: 5 });
    // A big army in Neraka, south of the tower.
    const south = find(t, (x, y) => y > NERAKA_TOWER[1] + 1 && y < NERAKA_TOWER[1] + 5 && Math.abs(x - NERAKA_TOWER[0]) <= 3
      && terrainAt(s, x, y) !== Terrain.Mountain && reach(s, t, { side: HIGHLORD, unit: 255, type: UnitType.Infantry, nation: NERAKA, carrying: false }, x, y, 6).canEnd(NERAKA_TOWER[0], NERAKA_TOWER[1] + 1));
    const enemies = [enemy(s, t, 40, south, UnitType.Dragon, 6, 20), enemy(s, t, 41, south, UnitType.Infantry, 300, 6, 5)];
    expect(planTower({ s, t, viewer: WHITESTONE, units: [unit], enemies, havens: [BASE], ownBaseOp, rnd: rndFrom(2) })).toBeUndefined();
  });
});

describe.skipIf(!have)("Neraka's tower, held", () => {
  it('held by a weak unit: attacked, by the harrying rules', () => {
    const { s, t } = emptyBoard();
    const from = approach(s, t);
    const units = [40, 41].map((slot) => put(s, t, WHITESTONE, slot, from[0], from[1], UnitType.Infantry, SOLANTHUS, { troops: 220, quality: 4, op: 5 }));
    const enemies = [enemy(s, t, 40, NERAKA_TOWER, UnitType.Infantry, 60, 4, 2)];
    const plan = planTower({ s, t, viewer: WHITESTONE, units, enemies, havens: [from], ownBaseOp, rnd: rndFrom(3) });
    expect(plan?.kind).toBe('attack');
    if (plan?.kind === 'attack') expect(plan.plan.target).toEqual(NERAKA_TOWER);
  });
});
