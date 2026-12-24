// Supporting threatened capitals: a nation falls when its capital is
// taken, so the strategically important ones get reinforced when the enemy that could
// attack them outweighs their garrison; but only when that makes them holdable.

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame } from '../test-support/original-game';
import { TU } from '../engine/state/block';
import { UnitType } from '../engine/state/units';
import { emptyBoard, HIGHLORD, NERAKA, put, WHITESTONE } from './test-board';
import { threatMap } from './threat-map';
import { capitalThreatened, supportCapitals } from './support';

const have = !!loadOriginalDisks() && haveOriginalGame('whitestoneMoving');
const [VINGAARD, SOLANTHUS, ZHAKAR] = [23, 19, 24];

function setup(enemyStrength: number) {
  const { s, t } = emptyBoard();
  s.poke(TU + 607 + VINGAARD, 50 + (s.peek(TU + 607 + VINGAARD) % 50));
  put(s, t, WHITESTONE, 40, 28, 16, UnitType.Infantry, VINGAARD, { troops: 60, quality: 2, op: 6 });
  const helper = put(s, t, WHITESTONE, 41, 27, 15, UnitType.Infantry, SOLANTHUS, { troops: 200, quality: 3, op: 6 });
  const enemy = put(s, t, HIGHLORD, 40, 30, 16, UnitType.Infantry, NERAKA, { troops: 150 });
  const map = threatMap(s, t, [{ unit: enemy, x: 30, y: 16, op: 5, strength: enemyStrength }], WHITESTONE);
  return { s, t, helper, map, free: [{ unit: helper, at: [27, 15] as [number, number] }] };
}

describe.skipIf(!have)('supporting capitals', () => {
  it("a threatened capital on the list gets the units that can reach it, until it's held", () => {
    const { s, t, helper, map, free } = setup(500);
    expect(supportCapitals({ s, t, viewer: WHITESTONE, nations: [VINGAARD], units: free, map, ratio: 0.75 }))
      .toEqual([{ unit: helper, from: [27, 15], to: [28, 16], response: 'land' }]);
  });

  it('not a capital off the list (Zhakar), nor one that is not threatened', () => {
    const { s, t, map, free } = setup(500);
    expect(supportCapitals({ s, t, viewer: WHITESTONE, nations: [ZHAKAR], units: free, map, ratio: 0.75 })).toEqual([]);
    const calm = setup(100);
    expect(supportCapitals({ s: calm.s, t: calm.t, viewer: WHITESTONE, nations: [VINGAARD], units: calm.free, map: calm.map, ratio: 0.75 })).toEqual([]);
  });

  it("not one that can't be held even with them (no feeding a lost cause)", () => {
    const { s, t, map, free } = setup(50_000);
    expect(supportCapitals({ s, t, viewer: WHITESTONE, nations: [VINGAARD], units: free, map, ratio: 0.75 })).toEqual([]);
  });
});

describe.skipIf(!have)('who supports', () => {
  it('never griffons or pegasi (weak troops: transport and harrying only)', () => {
    const { s, t, map } = setup(500);
    const griffon = put(s, t, WHITESTONE, 42, 27, 17, UnitType.Griffon, 24, { troops: 80, op: 18 });
    const pegasus = put(s, t, WHITESTONE, 43, 29, 17, UnitType.Pegasus, 16, { troops: 80, op: 18 });
    const units = [{ unit: griffon, at: [27, 17] as [number, number] }, { unit: pegasus, at: [29, 17] as [number, number] }];
    const can = supportCapitals({ s, t, viewer: WHITESTONE, nations: [VINGAARD], units, map, ratio: 0 });
    expect(can).toEqual([]);
  });
});

// Highly mobile threats: dragons can threaten many capitals at once, so
// one in reach puts a capital on alert (filled with ground units, no more), and one next to it
// means an attack (our strongest response: two dragons and a wizard too). Fleets are left to
// the navy.
describe.skipIf(!have)('dragons: alert and attack', () => {
  function dragons(dragonAt: [number, number]) {
    const { s, t } = emptyBoard();
    s.poke(TU + 607 + VINGAARD, 50 + (s.peek(TU + 607 + VINGAARD) % 50));
    put(s, t, WHITESTONE, 40, 28, 16, UnitType.Infantry, VINGAARD, { troops: 60, quality: 2, op: 6 });
    const a = put(s, t, WHITESTONE, 41, 27, 15, UnitType.Infantry, SOLANTHUS, { troops: 200, quality: 3, op: 6 });
    const b = put(s, t, WHITESTONE, 42, 27, 17, UnitType.Infantry, SOLANTHUS, { troops: 200, quality: 3, op: 6 });
    const c = put(s, t, WHITESTONE, 43, 29, 15, UnitType.Cavalry, SOLANTHUS, { troops: 150, quality: 3, op: 8 });
    const d1 = put(s, t, WHITESTONE, 10, 26, 16, UnitType.Dragon, 25, { troops: 3, op: 30 });
    const d2 = put(s, t, WHITESTONE, 11, 26, 15, UnitType.Dragon, 25, { troops: 3, op: 30 });
    const d3 = put(s, t, WHITESTONE, 12, 26, 17, UnitType.Dragon, 25, { troops: 3, op: 30 });
    const w = put(s, t, WHITESTONE, 13, 27, 16, UnitType.Wizard, 25, { troops: 1, op: 6 });
    const dragon = put(s, t, HIGHLORD, 40, dragonAt[0], dragonAt[1], UnitType.Dragon, NERAKA, { troops: 3 });
    const enemies = [{ unit: dragon, x: dragonAt[0], y: dragonAt[1], op: 30, strength: 800, type: UnitType.Dragon }];
    const map = threatMap(s, t, enemies, WHITESTONE);
    const at = (u: number): [number, number] => [[27, 15], [27, 17], [29, 15], [26, 16], [26, 15], [26, 17], [27, 16]][[a, b, c, d1, d2, d3, w].indexOf(u)] as [number, number];
    const units = [a, b, c, d1, d2, d3, w].map((unit) => ({ unit, at: at(unit) }));
    return { s, t, map, enemies, units, ground: [a, b, c], ourDragons: [d1, d2, d3], wizard: w };
  }

  it('a dragon in reach, not next to it: alert, the capital filled to three with ground units, no dragons or wizard', () => {
    const { s, t, map, enemies, units, ground } = dragons([36, 16]);
    const moves = supportCapitals({ s, t, viewer: WHITESTONE, nations: [VINGAARD], units, map, ratio: 0.75, mobile: { enemies } });
    expect(moves.every((m) => m.response === 'alert')).toBe(true);
    expect(moves.length).toBe(2); // (the garrison and two more: three)
    expect(moves.every((m) => ground.includes(m.unit))).toBe(true);
  });

  it('those sent stay while the threat that brought them lasts: against an attack while a dragon is next to it, on alert while one is in reach', () => {
    const near = dragons([29, 17]);
    expect(capitalThreatened(near.map, near.enemies, [28, 16], 'attack')).toBe(true);
    const far = dragons([36, 16]);
    expect(capitalThreatened(far.map, far.enemies, [28, 16], 'attack')).toBe(false);
    expect(capitalThreatened(far.map, far.enemies, [28, 16], 'alert')).toBe(true);
    expect(capitalThreatened(far.map, far.enemies, [28, 16], 'land')).toBe(false);
  });

  it('no more fliers than a square holds: with two of ours in the capital already, no dragon is sent', () => {
    const { s, t, map, enemies, units, ourDragons } = dragons([29, 17]);
    for (const slot of [14, 15]) put(s, t, WHITESTONE, slot, 28, 16, UnitType.Griffon, 23, { troops: 100, op: 12 });
    const moves = supportCapitals({ s, t, viewer: WHITESTONE, nations: [VINGAARD], units, map, ratio: 0.75, mobile: { enemies } });
    expect(moves.filter((m) => ourDragons.includes(m.unit))).toEqual([]);
  });

  it('a dragon next to it: attack, two of our dragons and a wizard, and ground units', () => {
    const { s, t, map, enemies, units, ourDragons, wizard } = dragons([29, 17]);
    const moves = supportCapitals({ s, t, viewer: WHITESTONE, nations: [VINGAARD], units, map, ratio: 0.75, mobile: { enemies } });
    expect(moves.every((m) => m.response === 'attack')).toBe(true);
    expect(moves.filter((m) => ourDragons.includes(m.unit)).length).toBe(2);
    expect(moves.some((m) => m.unit === wizard)).toBe(true);
  });
});
