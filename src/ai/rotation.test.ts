// Rotating the forward base's defenders (docs/whitestone-strategy.md, priority 3): tired
// units at the front swap with fresh ones resting in the city, when the swap keeps the
// front at least as strong and both moves can be made this turn.

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame } from '../test-support/original-game';
import { countryAt, NO_COUNTRY, Terrain, terrainAt } from '../engine/state/map';
import { UnitType } from '../engine/state/units';
import { emptyBoard, find, put, WHITESTONE } from './test-board';
import { planRotation } from './rotation';
import { reach } from './reach';
import type { StateBlock } from '../engine/state/block';
import type { MapTablesApi as MapTables } from '../engine/api';

const have = !!loadOriginalDisks() && haveOriginalGame('whitestoneMoving');
const CITY: [number, number] = [38, 12];
const SOLANTHUS = 19;

/** An open, unowned square two squares from the city that infantry can walk to in two steps: the outpost. */
function outpost(s: StateBlock, t: MapTables): [number, number] {
  const walk = reach(s, t, { side: WHITESTONE, unit: 255, type: UnitType.Infantry, nation: SOLANTHUS, carrying: false }, CITY[0], CITY[1], 2);
  return find(t, (x, y) => Math.max(Math.abs(x - CITY[0]), Math.abs(y - CITY[1])) === 2 && walk.canEnd(x, y)
    && [Terrain.Grassland, Terrain.Steppe].includes(terrainAt(s, x, y)) && countryAt(s, x, y) === NO_COUNTRY);
}

describe.skipIf(!have)('rotating the defenders', () => {
  it('a tired unit at the front swaps with a fresh one from the city', () => {
    const { s, t } = emptyBoard();
    const O = outpost(s, t);
    const tired = put(s, t, WHITESTONE, 40, O[0], O[1], UnitType.Infantry, SOLANTHUS, { troops: 200, quality: 3, fatigue: 12, op: 4 });
    const fresh = put(s, t, WHITESTONE, 41, CITY[0], CITY[1], UnitType.Infantry, SOLANTHUS, { troops: 200, quality: 3, fatigue: 0, op: 4 });
    const moves = planRotation({ s, t, viewer: WHITESTONE, front: [O], rest: [CITY] });
    expect(moves).toEqual([
      { unit: fresh, from: CITY, to: O },
      { unit: tired, from: O, to: CITY },
    ]);
  });

  it('no swap without a fresh unit, or with a weaker one', () => {
    const { s, t } = emptyBoard();
    const O = outpost(s, t);
    put(s, t, WHITESTONE, 40, O[0], O[1], UnitType.Infantry, SOLANTHUS, { troops: 200, quality: 3, fatigue: 12, op: 4 });
    put(s, t, WHITESTONE, 41, CITY[0], CITY[1], UnitType.Infantry, SOLANTHUS, { troops: 200, quality: 3, fatigue: 10, op: 4 });
    expect(planRotation({ s, t, viewer: WHITESTONE, front: [O], rest: [CITY] })).toEqual([]);
    // A fresh but small unit would leave the front weaker (200 × 3 at 52% against 40 × 3).
    put(s, t, WHITESTONE, 42, CITY[0], CITY[1], UnitType.Infantry, SOLANTHUS, { troops: 40, quality: 3, fatigue: 0, op: 4 });
    expect(planRotation({ s, t, viewer: WHITESTONE, front: [O], rest: [CITY] })).toEqual([]);
  });

  it('a full city still takes the tired unit in, as the fresh one leaves first', () => {
    const { s, t } = emptyBoard();
    const O = outpost(s, t);
    const tired = put(s, t, WHITESTONE, 40, O[0], O[1], UnitType.Infantry, SOLANTHUS, { troops: 200, quality: 3, fatigue: 12, op: 4 });
    const fresh = put(s, t, WHITESTONE, 41, CITY[0], CITY[1], UnitType.Infantry, SOLANTHUS, { troops: 200, quality: 3, fatigue: 0, op: 4 });
    put(s, t, WHITESTONE, 42, CITY[0], CITY[1], UnitType.Infantry, SOLANTHUS, { troops: 150, quality: 3, fatigue: 2, op: 4 });
    put(s, t, WHITESTONE, 43, CITY[0], CITY[1], UnitType.Infantry, SOLANTHUS, { troops: 150, quality: 3, fatigue: 2, op: 4 });
    const moves = planRotation({ s, t, viewer: WHITESTONE, front: [O], rest: [CITY] });
    expect(moves).toEqual([
      { unit: fresh, from: CITY, to: O },
      { unit: tired, from: O, to: CITY },
    ]);
  });

  it('no swap the units cannot make this turn', () => {
    const { s, t } = emptyBoard();
    const O = outpost(s, t);
    put(s, t, WHITESTONE, 40, O[0], O[1], UnitType.Infantry, SOLANTHUS, { troops: 200, quality: 3, fatigue: 12, op: 0 });
    put(s, t, WHITESTONE, 41, CITY[0], CITY[1], UnitType.Infantry, SOLANTHUS, { troops: 200, quality: 3, fatigue: 0, op: 4 });
    expect(planRotation({ s, t, viewer: WHITESTONE, front: [O], rest: [CITY] })).toEqual([]);
  });
});
