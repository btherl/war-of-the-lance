// Qualinesti's airlift: with Qualinesti safe and Lemish taken sides, the
// pegasi carry the elves (all but the garrison) to Lemish's forest: by Lemish's capital when
// Lemish is ours, beside Kaolyn when it is the Highlord's. If Qualinesti comes under threat,
// they carry them home. A pegasus loads and unloads only on its own square, its own nation's
// units.

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame } from '../test-support/original-game';
import { TU } from '../engine/state/block';
import { Terrain, terrainAt } from '../engine/state/map';
import { UnitType } from '../engine/state/units';
import { emptyBoard, put, WHITESTONE } from './test-board';
import { directionOffset } from '../engine/state/map';
import { planAirlift } from './airlift';
import { AIRLIFT_QUALINESTI } from './strategy';

const have = !!loadOriginalDisks() && haveOriginalGame('whitestoneMoving');
const QUALINESTI = 16, LEMISH = 9;

function board(lemish: 'ours' | 'theirs') {
  const { s, t } = emptyBoard();
  for (const n of [QUALINESTI, 5, 19, 1]) s.poke(TU + 607 + n, 50 + (s.peek(TU + 607 + n) % 50));
  s.poke(TU + 607 + LEMISH, (lemish === 'ours' ? 50 : 0) + (s.peek(TU + 607 + LEMISH) % 50));
  return { s, t };
}
const endOf = (s: ReturnType<typeof board>['s'], at: [number, number], path: number[]) => {
  let [x, y] = at;
  for (const d of path) { const [dx, dy] = directionOffset(s, d); x += dx; y += dy; }
  return [x, y] as [number, number];
};

describe('recalling the elves', () => {
  const away = [{ unit: 1, strength: 300 }, { unit: 2, strength: 500 }];
  it('only once the capital has been short two turns running, the strongest first, until it holds', async () => {
    const { elvesToRecall } = await import('./airlift');
    expect(elvesToRecall({ away, defence: 200, threat: 900, shortLastTurn: false })).toEqual([]);
    expect(elvesToRecall({ away, defence: 200, threat: 900, shortLastTurn: true })).toEqual([2]);
    expect(elvesToRecall({ away, defence: 200, threat: 2000, shortLastTurn: true })).toEqual([2, 1]);
    expect(elvesToRecall({ away, defence: 500, threat: 900, shortLastTurn: true })).toEqual([]);
  });
});

describe.skipIf(!have)("Qualinesti's airlift", () => {
  it('the landing squares are forest', () => {
    const { s } = board('ours');
    for (const q of [...AIRLIFT_QUALINESTI.ours, ...AIRLIFT_QUALINESTI.theirs]) expect(terrainAt(s, q[0], q[1])).toBe(Terrain.Forest);
  });

  it("an empty pegasus flies to its elves' square", () => {
    const { s, t } = board('theirs');
    const elf = put(s, t, WHITESTONE, 40, 21, 33, UnitType.Infantry, QUALINESTI, { troops: 180, race: 13, op: 5 });
    const peg = put(s, t, WHITESTONE, 41, 23, 34, UnitType.Pegasus, QUALINESTI, { troops: 84, op: 18 });
    const plan = planAirlift({ s, t, viewer: WHITESTONE, params: AIRLIFT_QUALINESTI, pegasi: [peg], outward: [elf], homeward: [] });
    const i = plan.find((p) => p.unit === peg)!;
    expect(i.kind).toBe('move');
    expect(endOf(s, [23, 34], (i as { path: number[] }).path)).toEqual([21, 33]);
  });

  it('a pegasus on its elves loads them and sets them down on the first landing square with room (Lemish the Highlord\'s: beside Kaolyn)', () => {
    const { s, t } = board('theirs');
    // Two elf units already at (27, 25): full.
    put(s, t, WHITESTONE, 42, 27, 25, UnitType.Infantry, QUALINESTI, { troops: 180, race: 13, op: 0 });
    put(s, t, WHITESTONE, 43, 27, 25, UnitType.Infantry, QUALINESTI, { troops: 180, race: 13, op: 0 });
    // The third, with its pegasus, in Qualinesti's north, near enough to fly there this turn.
    const elf = put(s, t, WHITESTONE, 40, 22, 32, UnitType.Infantry, QUALINESTI, { troops: 180, race: 13, op: 5 });
    const peg = put(s, t, WHITESTONE, 41, 22, 32, UnitType.Pegasus, QUALINESTI, { troops: 84, op: 18 });
    const plan = planAirlift({ s, t, viewer: WHITESTONE, params: AIRLIFT_QUALINESTI, pegasi: [peg], outward: [elf], homeward: [] });
    const i = plan.find((p) => p.unit === peg)!;
    if (i.kind !== 'ship') throw new Error(`a ${i.kind}, not a ship`);
    expect(i.cargo).toEqual([elf]);
    // (27, 25) is full: the next, to its left.
    expect(endOf(s, [22, 32], i.path)).toEqual([26, 25]);
    expect(i.drop).toEqual([{ unit: elf, at: [26, 25] }]);
  });

  it('a pegasus already on the elves loads them, not one flying in from elsewhere', () => {
    const { s, t } = board('theirs');
    const elf = put(s, t, WHITESTONE, 40, 22, 32, UnitType.Infantry, QUALINESTI, { troops: 180, race: 13, op: 5 });
    const far = put(s, t, WHITESTONE, 41, 23, 34, UnitType.Pegasus, QUALINESTI, { troops: 84, op: 18 });
    const on = put(s, t, WHITESTONE, 42, 22, 32, UnitType.Pegasus, QUALINESTI, { troops: 84, op: 18 });
    const plan = planAirlift({ s, t, viewer: WHITESTONE, params: AIRLIFT_QUALINESTI, pegasi: [far, on], outward: [elf], homeward: [] });
    const i = plan.find((p) => p.unit === on)!;
    if (i?.kind !== 'ship') throw new Error(`a ${i?.kind}, not a ship`);
    expect(i.cargo).toEqual([elf]);
    expect(plan.some((p) => p.unit === far)).toBe(false);
  });

  it("Lemish ours: by Lemish's capital, at (29, 25)", () => {
    const { s, t } = board('ours');
    const elf = put(s, t, WHITESTONE, 40, 22, 32, UnitType.Infantry, QUALINESTI, { troops: 180, race: 13, op: 5 });
    const peg = put(s, t, WHITESTONE, 41, 22, 32, UnitType.Pegasus, QUALINESTI, { troops: 84, op: 18 });
    const plan = planAirlift({ s, t, viewer: WHITESTONE, params: AIRLIFT_QUALINESTI, pegasi: [peg], outward: [elf], homeward: [] });
    const i = plan.find((p) => p.unit === peg)!;
    if (i.kind !== 'ship') throw new Error(`a ${i.kind}, not a ship`);
    expect(i.drop[0]!.at).toEqual([29, 25]);
  });

  it('elves to bring home: a pegasus on them carries them home', () => {
    const { s, t } = board('theirs');
    const elf = put(s, t, WHITESTONE, 40, 27, 25, UnitType.Infantry, QUALINESTI, { troops: 180, race: 13, op: 5 });
    const peg = put(s, t, WHITESTONE, 41, 27, 25, UnitType.Pegasus, QUALINESTI, { troops: 84, op: 18 });
    const plan = planAirlift({ s, t, viewer: WHITESTONE, params: AIRLIFT_QUALINESTI, pegasi: [peg], outward: [], homeward: [elf] });
    const i = plan.find((p) => p.unit === peg)!;
    if (i.kind !== 'ship') throw new Error(`a ${i.kind}, not a ship`);
    expect(i.cargo).toEqual([elf]);
    // Nearer Qualinesti's capital than it was (all the way, or as far as it can this turn).
    const to = endOf(s, [27, 25], i.path);
    const d = (q: [number, number]) => Math.max(Math.abs(q[0] - 23), Math.abs(q[1] - 34));
    expect(d(to)).toBeLessThan(d([27, 25]));
  });

  it("the capital keeps enough elves to hold at least half the armies that could reach it within two turns (quality by the country they stand in); the rest go", async () => {
    const { s, t } = board('theirs');
    const { capitalThreat } = await import('./airlift');
    const { knownEnemies, observe } = await import('./knowledge');
    const { HIGHLORD } = await import('./test-board');
    s.poke(TU + 607 + 21, 0); // Thorbardin the Highlord's
    // Thorbardin's dwarves in their fort, 4 squares from Qualinesti's capital (3 OP a turn).
    put(s, t, HIGHLORD, 40, 24, 38, UnitType.Infantry, 21, { troops: 207, race: 12, op: 3 });
    put(s, t, HIGHLORD, 41, 24, 38, UnitType.Infantry, 21, { troops: 200, race: 12, op: 3 });
    // A dragon nearby: no threat by itself.
    put(s, t, HIGHLORD, 42, 22, 37, UnitType.Dragon, 12, { troops: 3 });
    const enemies = knownEnemies(observe(s, t, WHITESTONE), { viewer: WHITESTONE, baseOp: (type) => (type === UnitType.Dragon ? 30 : 3), stacksMayHideDragons: false });
    const threat = capitalThreat(s, t, WHITESTONE, [23, 34], enemies);
    // The dwarves, at Thorbardin's quality 3 (troops as seen: a typical stack's, without recon).
    expect(threat).toBeGreaterThan(0);
    const dwarvesOnly = capitalThreat(s, t, WHITESTONE, [23, 34], enemies.filter((e) => e.type !== UnitType.Dragon));
    expect(threat).toBe(dwarvesOnly);
  });

  it('an enemy next to the capital threatens it whatever it is: a dragon there counts at its strength', async () => {
    const { s, t } = board('theirs');
    const { capitalThreat } = await import('./airlift');
    const dragon = { x: 24, y: 35, op: 30, strength: 90, type: UnitType.Dragon };
    expect(capitalThreat(s, t, WHITESTONE, [23, 34], [dragon])).toBe(90);
    expect(capitalThreat(s, t, WHITESTONE, [23, 34], [{ ...dragon, x: 25, y: 36 }])).toBe(0);
  });
});
