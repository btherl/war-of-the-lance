// Shipping the island armies east: Gunthar, Northern Ergoth and Hylo are
// on the island of Ergoth, with no way east by land. A fleet carries one big unit (and
// leaders and wizards) and loads from within a square of it; units unloaded from a fleet
// that has moved get 0 OP, so a trip is: load, sail, unload on the far coast, march on next
// turn (docs/rules/movement.md).

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame } from '../test-support/original-game';
import { TU, unitArray } from '../engine/state/block';
import { countryAt } from '../engine/state/map';
import { readUnit, UnitType, writeUnit } from '../engine/state/units';
import { emptyBoard, HIGHLORD, NERAKA, put, WHITESTONE } from './test-board';
import { moverOf, reach } from './reach';
import { assignFerryFleets, chooseRoute, planFerry, releaseIdle } from './ferry';
import type { Intent } from './movement-driver';
import { intentEnd } from './fleets';
import { LATEST, STRATEGIES } from './strategy';
import { placeUnit, removeUnit } from '../engine/foundations';

const have = !!loadOriginalDisks() && haveOriginalGame('whitestoneMoving');
const [GUNTHAR, CAERGOTH, SOLANTHUS, VINGAARD, PALANTHUS] = [3, 1, 19, 23, 15];
const VINGAARD_CITY: [number, number] = [28, 16];

function board() {
  const { s, t } = emptyBoard();
  s.poke(TU, 12);
  for (const n of [GUNTHAR, CAERGOTH, SOLANTHUS, VINGAARD, PALANTHUS]) s.poke(TU + 607 + n, 50 + (s.peek(TU + 607 + n) % 50));
  const fleet = put(s, t, WHITESTONE, 40, 3, 24, UnitType.Fleet, GUNTHAR, { troops: 23, quality: 4, op: 39 });
  const foot = put(s, t, WHITESTONE, 41, 3, 24, UnitType.Infantry, GUNTHAR, { troops: 160, quality: 5, op: 4 });
  return { s, t, fleet, foot };
}

describe.skipIf(!have)('ferrying', () => {
  it('a fleet loads a waiting unit and lands it on the mainland, nearer the goal than it could get by land (it could not)', () => {
    const { s, t, fleet, foot } = board();
    const plans = planFerry({ s, t, viewer: WHITESTONE, fleets: [fleet], waiting: [foot], island: [GUNTHAR, 14, 4], goal: VINGAARD_CITY });
    expect(plans).toHaveLength(1);
    const p = plans[0]!;
    if (p.kind !== 'ship') throw new Error(`a ${p.kind}, not a ship`);
    expect(p.cargo).toEqual([foot]);
    const drop = p.drop[0]!.at;
    expect([GUNTHAR, 14, 4]).not.toContain(countryAt(s, drop[0], drop[1]));
    // On the mainland: by land it can get from there to Vingaard.
    const back = reach(s, t, moverOf(s, foot), VINGAARD_CITY[0], VINGAARD_CITY[1], 120);
    expect(back.opLeft(drop[0], drop[1])).toBeGreaterThanOrEqual(0);
  });

  it("a full trip: it lands its unit in Caergoth's bay by the strait, then sails back alongside the next one waiting, the same turn", () => {
    const { s, t, fleet, foot } = board();
    // Gunthar's fleet at its deployment square, two units lined up beside it.
    removeUnit(s, t, WHITESTONE, s.peek(unitArray(7) + fleet));
    placeUnit(s, t, WHITESTONE, s.peek(unitArray(7) + fleet), 6, 24);
    removeUnit(s, t, WHITESTONE, s.peek(unitArray(7) + foot));
    placeUnit(s, t, WHITESTONE, s.peek(unitArray(7) + foot), 5, 24);
    const next = put(s, t, WHITESTONE, 42, 5, 24, UnitType.Infantry, GUNTHAR, { troops: 150, quality: 5, op: 4 });
    const landing: [number, number][] = [[24, 23], [23, 23], [24, 24], [24, 25], [23, 25], [23, 20], [23, 19], [23, 21], [22, 19], [22, 21]];
    const plans = planFerry({ s, t, viewer: WHITESTONE, fleets: [fleet], waiting: [foot, next], island: [GUNTHAR, 14, 4], goal: [28, 16], landing,
      muster: [[5, 24], [13, 20], [18, 18], [18, 17]] });
    const p = plans.find((q) => q.unit === fleet)!;
    if (p.kind !== 'ship') throw new Error(`a ${p.kind}, not a ship`);
    expect(landing.some((q) => q[0] === p.drop[0]!.at[0] && q[1] === p.drop[0]!.at[1])).toBe(true);
    expect(p.after?.length).toBeGreaterThan(0);
    let [x, y] = [6, 24];
    for (const d of [...p.path, ...p.after!]) { const o = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]][d - 1]!; x += o[0]!; y += o[1]!; }
    expect(Math.max(Math.abs(x - 5), Math.abs(y - 24))).toBeLessThanOrEqual(1);
  });

  it('an empty fleet far from the waiting units sails back towards them, as far as it can this turn', () => {
    const { s, t, fleet, foot } = board();
    // The fleet off Vingaard, on the river; the unit still waiting in Gunthar.
    const far = put(s, t, WHITESTONE, 42, 29, 15, UnitType.Fleet, GUNTHAR, { troops: 23, quality: 4, op: 39 });
    void fleet;
    const plans = planFerry({ s, t, viewer: WHITESTONE, fleets: [far], waiting: [foot], island: [GUNTHAR, 14, 4], goal: VINGAARD_CITY });
    expect(plans).toHaveLength(1);
    const p = plans[0]!;
    if (p.kind !== 'move') throw new Error(`a ${p.kind}, not a move`);
    let [x, y] = [29, 15];
    for (const d of p.path) { const o = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]][d - 1]!; x += o[0]!; y += o[1]!; }
    const before = Math.max(Math.abs(29 - 3), Math.abs(15 - 24)), after = Math.max(Math.abs(x - 3), Math.abs(y - 24));
    expect(after).toBeLessThan(before);
  });

  it("with landing squares given, it lands on the first it can: the top right of the bay west of Solanthus", () => {
    const { s, t, fleet, foot } = board();
    const plans = planFerry({ s, t, viewer: WHITESTONE, fleets: [fleet], waiting: [foot], island: [GUNTHAR, 14, 4], goal: VINGAARD_CITY,
      landing: [[22, 19], [22, 21], [22, 22]] });
    expect(plans).toHaveLength(1);
    const p = plans[0]!;
    if (p.kind !== 'ship') throw new Error(`a ${p.kind}, not a ship`);
    expect(p.drop).toEqual([{ unit: foot, at: [22, 19] }]);
  });

  it('not onto a full square: the next landing square instead', () => {
    const { s, t, fleet, foot } = board();
    put(s, t, WHITESTONE, 43, 22, 19, UnitType.Infantry, SOLANTHUS, { troops: 100 });
    put(s, t, WHITESTONE, 44, 22, 19, UnitType.Infantry, SOLANTHUS, { troops: 100 });
    const plans = planFerry({ s, t, viewer: WHITESTONE, fleets: [fleet], waiting: [foot], island: [GUNTHAR, 14, 4], goal: VINGAARD_CITY,
      landing: [[22, 19], [22, 21], [22, 22]] });
    const p = plans[0]!;
    if (p.kind !== 'ship') throw new Error(`a ${p.kind}, not a ship`);
    expect(p.drop[0]!.at).not.toEqual([22, 19]);
  });

  it('no waiting units: nothing to carry, the fleet stays', () => {
    const { s, t, fleet } = board();
    expect(planFerry({ s, t, viewer: WHITESTONE, fleets: [fleet], waiting: [], island: [GUNTHAR, 14, 4], goal: VINGAARD_CITY })).toEqual([]);
  });

  // Thorbardin's dwarves: their fort at (24, 38) is inland, but the inland
  // sea's south shore, (26, 36), is two squares away. They gather on the shore, at (25, 36)
  // and (25, 37), where the fleets pick them up.
  const THORBARDIN = 21, FORT: [number, number] = [24, 38], MUSTER: [number, number][] = [[25, 36], [25, 37]];
  const dwarves = () => {
    const { s, t } = emptyBoard();
    s.poke(TU, 18);
    for (const n of [THORBARDIN, 24, 3, 14]) s.poke(TU + 607 + n, 50 + (s.peek(TU + 607 + n) % 50));
    const d = put(s, t, WHITESTONE, 41, FORT[0], FORT[1], UnitType.Infantry, THORBARDIN, { troops: 180, quality: 3, race: 12, op: 3 });
    return { s, t, d };
  };

  it('waiting units away from the shore march to a muster square (no fleet can reach them where they are)', () => {
    const { s, t, d } = dwarves();
    const fleet = put(s, t, WHITESTONE, 40, 31, 28, UnitType.Fleet, 14, { troops: 20, quality: 4, op: 40 });
    const plans = planFerry({ s, t, viewer: WHITESTONE, fleets: [fleet], waiting: [d], island: [THORBARDIN], goal: [38, 12], muster: MUSTER });
    const march = plans.find((p) => p.unit === d);
    expect(march?.kind).toBe('move');
    let [x, y] = FORT;
    for (const dir of (march as { path: number[] }).path) { const o = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]][dir - 1]!; x += o[0]!; y += o[1]!; }
    expect(MUSTER).toContainEqual([x, y]);
    // And the fleet sails for the shore beside them.
    const sail = plans.find((p) => p.unit === fleet);
    expect(sail?.kind).toBe('move');
  });

  it('a fleet beside the muster square loads a dwarf there and lands it at the first landing it can reach', () => {
    const { s, t, d } = dwarves();
    // The dwarf on the shore; the fleet on the coast square beside it.
    removeUnit(s, t, WHITESTONE, s.peek(unitArray(7) + d));
    placeUnit(s, t, WHITESTONE, s.peek(unitArray(7) + d), MUSTER[0]![0], MUSTER[0]![1]);
    const fleet = put(s, t, WHITESTONE, 40, 26, 36, UnitType.Fleet, 14, { troops: 20, quality: 4, op: 40 });
    const ZHAKAR_SHORE: [number, number][] = [[40, 26], [40, 27]];
    const plans = planFerry({ s, t, viewer: WHITESTONE, fleets: [fleet], waiting: [d], island: [THORBARDIN], goal: [41, 21], landing: ZHAKAR_SHORE, muster: MUSTER });
    const p = plans.find((q) => q.unit === fleet)!;
    if (p.kind !== 'ship') throw new Error(`a ${p.kind}, not a ship`);
    expect(p.cargo).toEqual([d]);
    expect(ZHAKAR_SHORE).toContainEqual(p.drop[0]!.at);
  });

  it('a fleet stays with the ferry it has started on while that ferry has units to carry; then it is free for the others', () => {
    // Two ferries, both with units waiting; fleet 7 started on the second last turn.
    const kept = new Map([[7, 1]]);
    const plan = assignFerryFleets({ fleets: [6, 7, 8], ferries: [{ busy: true }, { busy: true }], kept });
    expect(plan[0]).toEqual([6, 8]);
    expect(plan[1]).toEqual([6, 7, 8]); // (its own, and those the first leaves free)
    // The second has nothing left to carry (and nothing aboard): fleet 7 goes back to the first.
    const plan2 = assignFerryFleets({ fleets: [6, 7, 8], ferries: [{ busy: true }, { busy: false }], kept });
    expect(plan2[0]).toEqual([6, 7, 8]);
    expect(kept.has(7)).toBe(false);
  });

  it("a fleet its ferry gives nothing to do this turn is let go (another ferry can use it the same turn)", () => {
    const kept = new Map([[7, 0]]);
    const ferries = [{ busy: true }, { busy: true }];
    // The first ferry plans nothing for fleet 7 ...
    releaseIdle(kept, 0, new Set());
    // ... so the second may use it.
    expect(assignFerryFleets({ fleets: [7], ferries, kept })[1]).toEqual([7]);
  });

  it('a fleet takes the leaders waiting beside it along with its big unit, and lands them together', () => {
    const { s, t, fleet, foot } = board();
    const leader = put(s, t, WHITESTONE, 42, 3, 24, UnitType.Leader, GUNTHAR, { op: 4 });
    const plans = planFerry({ s, t, viewer: WHITESTONE, fleets: [fleet], waiting: [leader, foot], island: [GUNTHAR, 14, 4], goal: VINGAARD_CITY });
    const p = plans.find((q) => q.unit === fleet)!;
    if (p.kind !== 'ship') throw new Error(`a ${p.kind}, not a ship`);
    expect(p.cargo).toEqual([foot, leader]);
    expect(p.drop.map((d) => d.unit)).toEqual([foot, leader]);
    expect(p.drop[1]!.at).toEqual(p.drop[0]!.at);
  });

  it('with only a leader left waiting, a fleet still takes it (it is not left behind on the shore)', () => {
    const { s, t, fleet, foot } = board();
    removeUnit(s, t, WHITESTONE, s.peek(unitArray(7) + foot));
    const leader = put(s, t, WHITESTONE, 42, 3, 24, UnitType.Leader, GUNTHAR, { op: 4 });
    const plans = planFerry({ s, t, viewer: WHITESTONE, fleets: [fleet], waiting: [leader], island: [GUNTHAR, 14, 4], goal: VINGAARD_CITY });
    const p = plans.find((q) => q.unit === fleet)!;
    if (p.kind !== 'ship') throw new Error(`a ${p.kind}, not a ship`);
    expect(p.cargo).toEqual([leader]);
  });

  it('a leader aboard lands on a landing square full of big units (leaders take no room)', () => {
    const { s, t, fleet, foot } = board();
    removeUnit(s, t, WHITESTONE, s.peek(unitArray(7) + foot));
    const landing: [number, number][] = [[24, 23], [23, 23]];
    // Both landing squares full; the fleet beside them with a leader aboard.
    for (const [i, q] of landing.entries()) for (const j of [0, 1]) put(s, t, WHITESTONE, 43 + i * 2 + j, q[0], q[1], UnitType.Infantry, CAERGOTH, { troops: 100 });
    removeUnit(s, t, WHITESTONE, s.peek(unitArray(7) + fleet));
    placeUnit(s, t, WHITESTONE, s.peek(unitArray(7) + fleet), 23, 24);
    const leader = put(s, t, WHITESTONE, 42, 3, 24, UnitType.Leader, GUNTHAR, { op: 4 });
    removeUnit(s, t, WHITESTONE, s.peek(unitArray(7) + leader));
    s.poke(unitArray(7) + leader, 255);
    s.poke(unitArray(8) + leader, fleet);
    const f = readUnit(s, fleet);
    writeUnit(s, fleet, { ...f, carrying: true });
    const plans = planFerry({ s, t, viewer: WHITESTONE, fleets: [fleet], waiting: [], island: [GUNTHAR, 14, 4], goal: [28, 16], landing });
    const p = plans.find((q) => q.unit === fleet)!;
    if (p.kind !== 'ship') throw new Error(`a ${p.kind}, not a ship`);
    expect(p.drop).toEqual([{ unit: leader, at: [24, 23] }]);
  });

  it("a leader marked aboard a fleet that isn't carrying is its admiral, not cargo (the Maelstrom's joins so): nothing to land", () => {
    const { s, t, fleet, foot } = board();
    removeUnit(s, t, WHITESTONE, s.peek(unitArray(7) + foot));
    const leader = put(s, t, WHITESTONE, 42, 3, 24, UnitType.Leader, GUNTHAR, { op: 4 });
    removeUnit(s, t, WHITESTONE, s.peek(unitArray(7) + leader));
    s.poke(unitArray(7) + leader, 255);
    s.poke(unitArray(8) + leader, fleet);
    expect(readUnit(s, fleet).carrying).toBe(false);
    const plans = planFerry({ s, t, viewer: WHITESTONE, fleets: [fleet], waiting: [], island: [GUNTHAR, 14, 4], goal: [28, 16] });
    expect(plans.filter((q) => q.unit === fleet && q.kind === 'ship')).toEqual([]);
  });

  it('a wizard beside the fleet stays off it (wizards cross the sea on their own)', () => {
    const { s, t, fleet, foot } = board();
    const wizard = put(s, t, WHITESTONE, 42, 3, 24, UnitType.Wizard, GUNTHAR, { op: 4 });
    const plans = planFerry({ s, t, viewer: WHITESTONE, fleets: [fleet], waiting: [wizard, foot], island: [GUNTHAR, 14, 4], goal: VINGAARD_CITY });
    const p = plans.find((q) => q.unit === fleet)!;
    if (p.kind !== 'ship') throw new Error(`a ${p.kind}, not a ship`);
    expect(p.cargo).toEqual([foot]);
  });

  it('an empty fleet sails for waiting units it can reach by sea, past nearer ones it cannot get alongside', () => {
    const { s, t, fleet, foot } = board();
    // A unit inland on Hylo at (17, 18): nearer the fleet off Solanthus, but no water beside it.
    s.poke(TU + 607 + 4, 50 + (s.peek(TU + 607 + 4) % 50));
    const inland = put(s, t, WHITESTONE, 42, 17, 18, UnitType.Infantry, 4, { troops: 150, op: 4 });
    removeUnit(s, t, WHITESTONE, s.peek(unitArray(7) + fleet));
    placeUnit(s, t, WHITESTONE, s.peek(unitArray(7) + fleet), 23, 24);
    const plans = planFerry({ s, t, viewer: WHITESTONE, fleets: [fleet], waiting: [inland, foot], island: [GUNTHAR, 14, 4], goal: VINGAARD_CITY });
    const p = plans.find((q) => q.unit === fleet);
    expect(p?.kind).toBe('move');
    // It heads west, for Gunthar's unit at (3, 24).
    let [x, y] = [23, 24];
    for (const d of (p as { path: number[] }).path) { const o = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]][d - 1]!; x += o[0]!; y += o[1]!; }
    expect(Math.max(Math.abs(x - 3), Math.abs(y - 24))).toBeLessThan(Math.max(Math.abs(23 - 3), Math.abs(24 - 24)));
  });
});

// Round the north: when enemy fleets hold the strait south of Northern
// Ergoth, the island armies sail round the north to (21, 17), with no country around it
// (unloading is always allowed there), a turn's march short of Solanthus. (21, 17) is coast, where the
// fleet stops: the units land beside it, on (22, 17), (21, 16) or (22, 16). Gunthar's wait at (3, 22), its
// fleet loading them from (4, 21): exactly 20 OP each way.
describe.skipIf(!have)('ferrying round the north', () => {
  const BAY: [number, number][] = [[24, 23], [23, 23], [24, 24], [24, 25], [23, 25], [23, 20], [23, 19], [23, 21], [22, 19], [22, 21]];
  const NORTH: [number, number][] = [[22, 17], [21, 16], [22, 16]];
  const north = () => {
    const { s, t } = board();
    for (const slot of [40, 41]) removeUnit(s, t, WHITESTONE, slot);
    const fleet = put(s, t, WHITESTONE, 40, 4, 21, UnitType.Fleet, GUNTHAR, { troops: 23, quality: 4, op: 40 });
    const foot = put(s, t, WHITESTONE, 41, 3, 22, UnitType.Infantry, GUNTHAR, { troops: 160, quality: 5, op: 5 });
    const next = put(s, t, WHITESTONE, 42, 3, 22, UnitType.Infantry, GUNTHAR, { troops: 150, quality: 5, op: 5 });
    return { s, t, fleet, foot, next };
  };
  const end = (from: [number, number], path: number[]) => {
    let [x, y] = from;
    for (const d of path) { const o = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]][d - 1]!; x += o[0]!; y += o[1]!; }
    return [x, y] as [number, number];
  };

  it('from (4, 21) it lands its unit beside (21, 17) and sails back beside the next one at (3, 22), the same turn (40 OP)', () => {
    const { s, t, fleet, foot, next } = north();
    const plans = planFerry({ s, t, viewer: WHITESTONE, fleets: [fleet], waiting: [foot, next], island: [GUNTHAR, 14, 4], goal: [28, 16], landing: NORTH, muster: [[3, 22]] });
    const p = plans.find((q) => q.unit === fleet)!;
    if (p.kind !== 'ship') throw new Error(`a ${p.kind}, not a ship`);
    expect(p.drop[0]!.at).toEqual([22, 17]);
    const back = end(end([4, 21], p.path), p.after ?? []);
    expect(Math.max(Math.abs(back[0] - 3), Math.abs(back[1] - 22))).toBeLessThanOrEqual(1);
  });

  // Back to (6, 24): both routes pass the same strait, and from (6, 24) a
  // full trip (as planFerry plans it, landing on the first square of its list) is 34 OP by
  // either route, against 44 by the bay and 40 round to (21, 17) from (4, 21). A fleet has
  // 40 (32 to 60 with the events and the favoured side).
  it('from (6, 24) the fallback lands its unit beside (21, 17) and sails back beside the next one at (5, 24), the same turn on 34 OP', () => {
    const { s, t, fleet, foot, next } = north();
    for (const [u, x, y] of [[fleet, 6, 24], [foot, 5, 24], [next, 5, 24]] as const) {
      removeUnit(s, t, WHITESTONE, s.peek(unitArray(7) + u));
      placeUnit(s, t, WHITESTONE, s.peek(unitArray(7) + u), x, y);
    }
    const a = readUnit(s, fleet);
    writeUnit(s, fleet, { ...a, op: 34 });
    const plans = planFerry({ s, t, viewer: WHITESTONE, fleets: [fleet], waiting: [foot, next], island: [GUNTHAR, 14, 4], goal: [28, 16], landing: NORTH, muster: [[5, 24]] });
    const p = plans.find((q) => q.unit === fleet)!;
    if (p.kind !== 'ship') throw new Error(`a ${p.kind}, not a ship`);
    expect(NORTH.some((q) => q[0] === p.drop[0]!.at[0] && q[1] === p.drop[0]!.at[1])).toBe(true);
    const back = end(end([6, 24], p.path), p.after ?? []);
    expect(Math.max(Math.abs(back[0] - 5), Math.abs(back[1] - 24))).toBeLessThanOrEqual(1);
  });

  it("v21 deploys Gunthar's fleets at (6, 24), its units at (5, 24), where its ferry gathers them", () => {
    const v21 = STRATEGIES.v21!;
    expect(v21.deploy?.[GUNTHAR]).toEqual({ fleets: [[6, 24]], ferried: [[5, 24]] });
    expect(v21.ferry?.muster).toContainEqual([5, 24]);
    expect(v21.ferry?.muster).not.toContainEqual([3, 22]);
    expect(v21.ferry?.routes).toEqual(STRATEGIES.v20!.ferry?.routes);
    expect(STRATEGIES[LATEST]!.deploy?.[GUNTHAR]).toEqual(v21.deploy?.[GUNTHAR]);
  });

  it('with enemy fleets in the strait and the mouth of the bay (seed 5), it still lands, stopping only 5 squares or more from them', () => {
    const { s, t, fleet, foot } = north();
    const enemies: [number, number][] = [[15, 22], [20, 23]];
    for (const [i, at] of enemies.entries()) put(s, t, HIGHLORD, 40 + i, at[0], at[1], UnitType.Fleet, NERAKA, { troops: 20, quality: 5, op: 35 });
    const unsafe = (_f: number, q: [number, number]) => enemies.some((e) => Math.max(Math.abs(e[0] - q[0]), Math.abs(e[1] - q[1])) <= 4);
    const input = { s, t, viewer: WHITESTONE, fleets: [fleet], waiting: [foot], island: [GUNTHAR, 14, 4], goal: [28, 16] as [number, number], muster: [[3, 22]] as [number, number][], unsafe, landNow: true };
    // (The bay's landings by Solanthus, round the north; or beside (21, 17).)
    for (const landing of [BAY, NORTH]) {
      const p = planFerry({ ...input, landing }).find((q) => q.unit === fleet)!;
      if (p.kind !== 'ship') throw new Error(`a ${p.kind}, not a ship`);
      expect(landing).toContainEqual(p.drop[0]!.at);
      expect(unsafe(fleet, intentEnd(s, { ...p, after: [] }))).toBe(false);
      expect(unsafe(fleet, intentEnd(s, p))).toBe(false);
    }
  });

  it('keeping its distance, it loads only what it can land this turn (it never ends a turn carrying them)', () => {
    const { s, t, foot } = north();
    removeUnit(s, t, WHITESTONE, 40);
    const fleet = put(s, t, WHITESTONE, 40, 4, 21, UnitType.Fleet, GUNTHAR, { troops: 23, quality: 4, op: 12 });
    const input = { s, t, viewer: WHITESTONE, fleets: [fleet], waiting: [foot], island: [GUNTHAR, 14, 4], goal: [28, 16] as [number, number], muster: [[3, 22]] as [number, number][], landing: NORTH };
    expect(planFerry(input).find((q) => q.unit === fleet)?.kind).toBe('ship');
    expect(planFerry({ ...input, unsafe: () => false, landNow: true }).filter((p) => p.kind === 'ship')).toEqual([]);
  });

  it('on its way back it stops short of squares a stronger enemy could come alongside', () => {
    const { s, t, fleet, foot, next } = north();
    // Pretend every square within 3 of (4, 21) is dangerous: it stops further out.
    const unsafe = (_f: number, q: [number, number]) => Math.max(Math.abs(q[0] - 4), Math.abs(q[1] - 21)) <= 3;
    const plans = planFerry({ s, t, viewer: WHITESTONE, fleets: [fleet], waiting: [foot, next], island: [GUNTHAR, 14, 4], goal: [28, 16], landing: NORTH, muster: [[3, 22]], unsafe });
    const p = plans.find((q) => q.unit === fleet)!;
    if (p.kind !== 'ship') throw new Error(`a ${p.kind}, not a ship`);
    const back = end(end([4, 21], p.path), p.after ?? []);
    expect(unsafe(fleet, back)).toBe(false);
    expect(Math.max(Math.abs(back[0] - 4), Math.abs(back[1] - 21))).toBeLessThanOrEqual(5);
  });

  it('a pickup on the way (`pickUp`): an empty fleet that can get beside its units this turn loads them there and sails on to land them', () => {
    const { s, t, foot } = north();
    removeUnit(s, t, WHITESTONE, 40);
    const fleet = put(s, t, WHITESTONE, 40, 9, 17, UnitType.Fleet, GUNTHAR, { troops: 23, quality: 4, op: 40 });
    const input = { s, t, viewer: WHITESTONE, fleets: [fleet], waiting: [foot], island: [GUNTHAR, 14, 4], goal: [28, 16] as [number, number], muster: [[3, 22]] as [number, number][], landing: NORTH };
    // Without, it only sails back beside them.
    expect(planFerry(input).find((q) => q.unit === fleet)?.kind).toBe('move');
    const p = planFerry({ ...input, pickUp: true }).find((q) => q.unit === fleet)!;
    if (p.kind !== 'ship') throw new Error(`a ${p.kind}, not a ship`);
    const pickup = end([9, 17], p.before ?? []);
    expect(Math.max(Math.abs(pickup[0] - 3), Math.abs(pickup[1] - 22))).toBeLessThanOrEqual(1);
    expect(p.at).toEqual([9, 17]);
    expect(p.cargo).toEqual([foot]);
    expect(NORTH).toContainEqual(p.drop[0]!.at);
  });

  it('the route: of the safe ones, the one landing the most this turn, the first on a tie', () => {
    const ship = (unit: number, landed: boolean) => ({ kind: 'ship', unit, at: [0, 0], cargo: [1], path: [], drop: landed ? [{ unit: 1, at: [0, 0] }] : [] }) as Intent;
    const none = [ship(1, false)], lands = [ship(2, true)], other = [ship(3, true)];
    expect(chooseRoute([none, lands], () => true)).toBe(lands);
    expect(chooseRoute([lands, other], () => true)).toBe(lands);
    expect(chooseRoute([none, lands], (p) => p !== lands)).toBe(none);
    expect(chooseRoute([none, lands], () => false)).toBeUndefined();
  });
});
