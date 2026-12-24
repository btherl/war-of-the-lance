// Module B, Parts 7 to 9 (an objective, a strong threat with the `neraka` fix, the invasion force),
// checked against docs/rules/objectives.md: tallyByBand's bands (wide and not), its cap of 10, its range
// and its nearest beyond range, and the low byte rule; tallyByClass's classes and its ends; setObjective's start,
// the bonus, its two searches, each branch of step 7 at its thresholds (with the FAC cases) and
// Part 8; meetStrongThreat's order-2 byte, the fix both ways (narrow write sets), the wanted strength, the
// dragons' loop; buildInvasionForce's wanted strength, the unrounded cap, Palanthus,
// Solanthus, the neutrals, Silvanesti's capital, Khur and the loop. Both sides played for, and a
// turn past 30.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { fac } from '../../engine/applesoft/fac';
import type { B } from './routines';
import { force } from './force';
import { tallyByBand, tallyByClass, setObjective, meetStrongThreat, buildInvasionForce, invasionCap, objective } from './objective';
import { NA, RX, SL, fakeSearch, place, putSlot, putUnit, searchGives, setStatus, setup, setWord, word } from './fixture';

afterEach(() => {
  vi.restoreAllMocks();
});

type Log = (string | number)[][];

/** The calls to the force's routines and to Parts 8 and 9, each with wanted at that moment. */
function watch(b: B, extra: Partial<Record<'addWizardOrDragon', (b: B) => void>> = {}): Log {
  const log: Log = [];
  for (const name of ['swapForStronger', 'gatherForce', 'keepUnitsOnObjective'] as const) {
    vi.spyOn(force, name).mockImplementation((x) => {
      log.push([name, x.wanted]);
    });
  }
  vi.spyOn(force, 'addWizardOrDragon').mockImplementation((x) => {
    log.push(['addWizardOrDragon', x.wanted, x.tries]);
    extra.addWizardOrDragon?.(x);
  });
  return log;
}

function watchParts(): Log {
  const log: Log = [];
  vi.spyOn(objective, 'meetStrongThreat').mockImplementation((x) => {
    log.push(['meetStrongThreat', x.bonus]);
  });
  vi.spyOn(objective, 'buildInvasionForce').mockImplementation((x) => {
    log.push(['buildInvasionForce', x.enemyStr]);
  });
  return log;
}

/** A B for one objective at (40, 20), the Highlord to move. */
function objectiveAt(order: number, opts: { turn?: number; wsDragons?: number; mover?: number } = {}) {
  const r = setup();
  const mover = opts.mover ?? 0;
  Object.assign(r.b, {
    mover, enemy: 1 - mover, side: mover, turn: opts.turn ?? 0, wsDragons: opts.wsDragons ?? 0,
    key: 9, nation: 9, order, ox: 40, oy: 20, px: 40, py: 20,
  });
  return r;
}

// ---- tallyByBand ----

describe('Part 7: the tally by distance band (tallyByBand)', () => {
  const tally = (wide: number, order = 0) => {
    fakeSearch();
    const r = setup();
    // Whitestone's citadels at distances 0, 2, 3, 5, 6, 7 and 8 from (40, 20).
    [0, 2, 3, 5, 6, 7, 8].forEach((d, i) => place(r.st, 1, i, 120 + i, 40 + d, 20, { troops: 10 * (i + 1), utype: 6 }));
    Object.assign(r.b, { ox: 40, oy: 20, px: 40, py: 20, seer: 0, sought: 1, side: 1, tallySide: 1, wide, workD: 2305, order });
    tallyByBand(r.b);
    return r;
  };

  it('with wide: bands 2 to d 2, 1 to d 4, 0 to d 6, and the count ends past 6', () => {
    const { b, st } = tally(1);
    expect(word(st, NA + 65)).toBe(30);
    expect(st.peek(NA + 67)).toBe(2);
    expect(word(st, NA + 62)).toBe(30);
    expect(st.peek(NA + 64)).toBe(1);
    expect(word(st, NA + 59)).toBe(90);
    expect(st.peek(NA + 61)).toBe(2);
    expect([b.talliedUnits, b.talliedStrength, b.nearestOrCount, b.range, b.foundCount]).toEqual([5, 150, 0, 9, 7]);
    expect(b.loopIndex).toBe(8);
  });

  it('without wide: band 2 at d 0, 1 at d 1, 0 to d 4', () => {
    const { b, st } = tally(0);
    expect(word(st, NA + 65)).toBe(10);
    expect(st.peek(NA + 67)).toBe(1);
    expect(word(st, NA + 62)).toBe(0);
    expect(word(st, NA + 59)).toBe(50);
    expect(st.peek(NA + 61)).toBe(2);
    expect([b.talliedUnits, b.talliedStrength, b.range]).toEqual([3, 60, 6]);
  });

  it('bands at their edges: with wide, d 1 is band 2, d 4 band 1; without, d 1 band 1, d 2 band 0', () => {
    fakeSearch();
    const r = setup();
    place(r.st, 1, 0, 120, 41, 20, { troops: 1, utype: 6 });
    place(r.st, 1, 1, 121, 44, 20, { troops: 100, utype: 6 });
    Object.assign(r.b, { ox: 40, oy: 20, px: 40, py: 20, seer: 0, sought: 1, side: 1, tallySide: 1, wide: 1, workD: 2305 });
    tallyByBand(r.b);
    expect([word(r.st, NA + 65), word(r.st, NA + 62), word(r.st, NA + 59)]).toEqual([1, 100, 0]);
    const s = setup();
    place(s.st, 1, 0, 120, 41, 20, { troops: 1, utype: 6 });
    place(s.st, 1, 1, 121, 42, 20, { troops: 100, utype: 6 });
    Object.assign(s.b, { ox: 40, oy: 20, px: 40, py: 20, seer: 0, sought: 1, side: 1, tallySide: 1, wide: 0, workD: 2305 });
    tallyByBand(s.b);
    expect([word(s.st, NA + 65), word(s.st, NA + 62), word(s.st, NA + 59)]).toEqual([0, 1, 100]);
  });

  it('searches sought within range from (px, py), and tallies into side tallySide', () => {
    const calls = fakeSearch();
    const r = setup();
    place(r.st, 0, 0, 20, 40, 20, { troops: 5, utype: 6 });
    Object.assign(r.b, { ox: 40, oy: 20, px: 40, py: 20, seer: 1, sought: 0, side: 0, tallySide: 0, wide: 0, workD: 2305 });
    tallyByBand(r.b);
    expect(calls[0]).toMatchObject({ originSide: 1, targetSide: 0, x: 40, y: 20, range: 7 });
    expect(word(r.st, NA + 56)).toBe(5);
    expect(word(r.st, NA + 65)).toBe(0);
  });

  it('nothing found: returns at once, nearestOrCount the range', () => {
    fakeSearch();
    const r = setup();
    Object.assign(r.b, { ox: 40, oy: 20, px: 40, py: 20, seer: 0, sought: 1, side: 1, tallySide: 1, wide: 1, loopIndex: 77 });
    tallyByBand(r.b);
    expect([r.b.talliedUnits, r.b.talliedStrength, r.b.nearestOrCount, r.b.foundCount, r.b.loopIndex, r.b.d]).toEqual([0, 0, 9, 0, 77, 0]);
  });

  it("the nearest beyond range (a slot read in the other side's list): returns", () => {
    searchGives([{ slot: 3, distance: 0 }]);
    const r = setup();
    putSlot(r.st, 0, 3, 20, 50, 20);
    place(r.st, 1, 3, 120, 40, 20, { troops: 9, utype: 6 });
    Object.assign(r.b, { ox: 40, oy: 20, px: 40, py: 20, seer: 0, sought: 1, side: 0, tallySide: 1, wide: 0, workD: 2305 });
    tallyByBand(r.b);
    expect([r.b.talliedUnits, r.b.nearestOrCount, r.b.d, r.b.loopIndex]).toEqual([0, 6, 10, 0]);
    const s = setup();
    putSlot(s.st, 0, 3, 20, 46, 20);
    Object.assign(s.b, { ox: 40, oy: 20, px: 40, py: 20, seer: 0, sought: 1, side: 0, tallySide: 1, wide: 0, workD: 2305 });
    tallyByBand(s.b);
    expect([s.b.nearestOrCount, s.b.talliedUnits, s.b.loopIndex]).toEqual([6, 0, 2]);
  });

  const many = (n: number, order: number) => {
    fakeSearch();
    const r = setup();
    for (let i = 0; i < n; i++) place(r.st, 1, i, 120 + i, 40, 20, { troops: 1, utype: 6 });
    Object.assign(r.b, { ox: 40, oy: 20, px: 40, py: 20, seer: 0, sought: 1, side: 1, tallySide: 1, wide: 0, workD: 2305, order });
    tallyByBand(r.b);
    return [r.b.talliedUnits, r.st.peek(NA + 67)];
  };

  it('counts at most 10 units for orders 0 to 2, all for an attack', () => {
    expect(many(10, 2)).toEqual([10, 10]);
    expect(many(11, 2)).toEqual([10, 10]);
    expect(many(12, 3)).toEqual([12, 12]);
  });

  it('reads the page from workD on', () => {
    searchGives([{ slot: 1, distance: 0 }, { slot: 2, distance: 0 }]);
    const r = setup();
    place(r.st, 1, 1, 121, 40, 20, { troops: 3, utype: 6 });
    place(r.st, 1, 2, 122, 40, 20, { troops: 50, utype: 6 });
    Object.assign(r.b, { ox: 40, oy: 20, px: 40, py: 20, seer: 0, sought: 1, side: 1, tallySide: 1, wide: 0, workD: 2306 });
    tallyByBand(r.b);
    // From the second hit: slot 2, then the 255 past it (Whitestone's unit of slot 255, none).
    expect(r.b.talliedStrength).toBe(50);
  });

  it('adds to the tally already there, and stores the low bytes past 255 and 65,535', () => {
    fakeSearch();
    const r = setup();
    setWord(r.st, NA + 65, 65500);
    r.st.poke(NA + 67, 250);
    for (let i = 0; i < 10; i++) place(r.st, 1, i, 120 + i, 40, 20, { troops: 10, utype: 6 });
    Object.assign(r.b, { ox: 40, oy: 20, px: 40, py: 20, seer: 0, sought: 1, side: 1, tallySide: 1, wide: 0, workD: 2305, order: 0 });
    tallyByBand(r.b);
    // 65,600 = 256 × 256 + 64: the high byte 256 stored as 0; the count 260 as 4.
    expect([r.st.peek(NA + 65), r.st.peek(NA + 66), r.st.peek(NA + 67)]).toEqual([0, 64, 4]);
    expect([r.b.workA, r.b.workC, r.b.workB]).toEqual([0, 64, 4]);
  });
});

// ---- tallyByClass ----

describe('Part 7: the troops by class (tallyByClass)', () => {
  it('clears the classes and returns when foundCount is 0', () => {
    const r = setup();
    for (let a = NA + 67; a <= NA + 80; a++) r.st.poke(a, 9);
    r.b.foundCount = 0;
    r.b.loopIndex = 5;
    tallyByClass(r.b);
    for (let a = NA + 68; a <= NA + 79; a++) expect(r.st.peek(a)).toBe(0);
    expect([r.st.peek(NA + 67), r.st.peek(NA + 80), r.b.workA, r.b.loopIndex]).toEqual([9, 9, 12, 5]);
  });

  it("adds each unit's troops to its class word", () => {
    const types = [2, 3, 4, 6, 5, 7, 9, 0, 1, 8];
    const troops = [1, 2, 4, 8, 16, 32, 64, 100, 200, 300];
    searchGives(types.map((_, i) => ({ slot: i, distance: 0 })));
    const r = setup();
    types.forEach((utype, i) => place(r.st, 0, i, 20 + i, 40, 20, { troops: troops[i], utype }));
    r.b.searchForUnits();
    Object.assign(r.b, { foundCount: 10, side: 0 });
    tallyByClass(r.b);
    expect([0, 1, 2, 3, 4, 5].map((c) => word(r.st, NA + 68 + 2 * c))).toEqual([600, 1, 14, 16, 32, 64]);
    expect(r.b.loopIndex).toBe(10);
  });

  it("reads units in side's list", () => {
    searchGives([{ slot: 4, distance: 0 }]);
    const r = setup();
    place(r.st, 1, 4, 130, 40, 20, { troops: 7, utype: 2 });
    place(r.st, 0, 4, 30, 40, 20, { troops: 9, utype: 2 });
    r.b.searchForUnits();
    Object.assign(r.b, { foundCount: 1, side: 1 });
    tallyByClass(r.b);
    expect(word(r.st, NA + 70)).toBe(7);
  });

  it('ends at a slot of 255 (past the hits) or an empty slot', () => {
    searchGives([{ slot: 0, distance: 0 }, { slot: 1, distance: 0 }, { slot: 2, distance: 0 }]);
    const r = setup();
    place(r.st, 0, 0, 20, 40, 20, { troops: 7, utype: 2 });
    place(r.st, 0, 2, 22, 40, 20, { troops: 9, utype: 2 });
    r.b.searchForUnits();
    Object.assign(r.b, { foundCount: 3, side: 0 });
    tallyByClass(r.b);
    expect(word(r.st, NA + 70)).toBe(7);
    expect(r.b.loopIndex).toBe(4);
    const s = setup();
    place(s.st, 0, 0, 20, 40, 20, { troops: 7, utype: 2 });
    searchGives([{ slot: 0, distance: 0 }]);
    s.b.searchForUnits();
    Object.assign(s.b, { foundCount: 3, side: 0 });
    tallyByClass(s.b);
    expect(word(s.st, NA + 70)).toBe(7);
    expect([s.b.loopIndex, s.b.slot]).toEqual([4, 255]);
    // The end is the slot's 255, whatever the list's byte past it holds.
    const t = setup();
    place(t.st, 0, 0, 20, 40, 20, { troops: 7, utype: 2 });
    putUnit(t.st, 21, { troops: 50, utype: 2 });
    t.st.poke(SL + 255, 21);
    t.b.searchForUnits();
    Object.assign(t.b, { foundCount: 3, side: 0 });
    tallyByClass(t.b);
    expect(word(t.st, NA + 70)).toBe(7);
  });

  it('the class words are cleared first: a full page of 511 troops (65,408) still fits', () => {
    searchGives(Array.from({ length: 128 }, (_, i) => ({ slot: i, distance: 0 })));
    const r = setup();
    for (let i = 0; i < 128; i++) place(r.st, 0, i, i, 40, 20, { troops: 511, utype: 2 });
    setWord(r.st, NA + 70, 65500);
    r.b.searchForUnits();
    Object.assign(r.b, { foundCount: 127, side: 0 });
    tallyByClass(r.b);
    expect(word(r.st, NA + 70)).toBe(127 * 511);
  });
});

// ---- setObjective ----

describe('Part 7: an objective (setObjective), its start and searches', () => {
  it('step 1: clears the counts and the tallies', () => {
    fakeSearch();
    const r = objectiveAt(1);
    watch(r.b);
    for (let a = NA + 49; a <= NA + 67; a++) r.st.poke(a, 9);
    Object.assign(r.b, { got: 5, dragonsAdded: 5, foot: 5, leaders: 5, wizardsAdded: 5 });
    setObjective(r.b);
    for (let a = NA + 50; a <= NA + 67; a++) expect(r.st.peek(a)).toBe(0);
    expect(r.st.peek(NA + 49)).toBe(9);
    expect([r.b.got, r.b.dragonsAdded, r.b.foot, r.b.leaders, r.b.wizardsAdded]).toEqual([0, 0, 0, 0, 0]);
  });

  it('steps 3 and 4: the enemy within 9 (wide), then the own within 6', () => {
    const calls = fakeSearch();
    const r = objectiveAt(1);
    watch(r.b);
    place(r.st, 1, 0, 120, 45, 20, { troops: 40, utype: 6 });
    place(r.st, 1, 1, 121, 47, 20, { troops: 60, utype: 6 });
    place(r.st, 0, 0, 20, 40, 20, { troops: 33, utype: 6 });
    place(r.st, 0, 1, 21, 41, 21, { troops: 20, utype: 6 });
    place(r.st, 0, 2, 22, 45, 20, { troops: 7, utype: 6 });
    setObjective(r.b);
    expect(calls[0]).toMatchObject({ originSide: 0, targetSide: 1, x: 40, y: 20, range: 10 });
    expect(calls[1]).toMatchObject({ originSide: 1, targetSide: 0, x: 40, y: 20, range: 7 });
    expect([r.b.enemies, r.b.enemyStr, r.b.near]).toEqual([1, 40, 5]);
    expect([r.b.owns, r.b.ownStr]).toEqual([2, 53]);
    expect([r.b.hereStr, r.b.side, r.b.wide]).toEqual([33, 0, 0]);
  });

  it('step 2: the bonus is set afresh, 0 for an own nation', () => {
    fakeSearch();
    const r = objectiveAt(1, { turn: 4 });
    const log = watch(r.b);
    r.b.bonus = 7;
    setObjective(r.b);
    expect(log).toEqual([['swapForStronger', 120], ['gatherForce', 120]]);
    expect(r.b.bonus).toBe(0);
  });

  it('steps 3 and 4 set the seer, and search again from the objective, wherever the enemy was', () => {
    const calls = fakeSearch();
    const r = objectiveAt(1);
    watch(r.b);
    r.b.seer = 1;
    place(r.st, 1, 0, 120, 45, 23, { troops: 40, utype: 6 });
    setObjective(r.b);
    expect(calls[0]).toMatchObject({ originSide: 0, targetSide: 1 });
    expect(calls[1]).toMatchObject({ x: 40, y: 20 });
  });

  it('step 5: the classes of the units on the square stay in the state block', () => {
    fakeSearch();
    const r = objectiveAt(1);
    watch(r.b);
    place(r.st, 0, 0, 20, 40, 20, { troops: 33, utype: 2 });
    place(r.st, 0, 1, 21, 41, 20, { troops: 20, utype: 2 });
    setObjective(r.b);
    expect(word(r.st, NA + 70)).toBe(33);
  });

  it('an attack: the enemy without wide, Part 9 and nothing else', () => {
    const calls = fakeSearch();
    const r = objectiveAt(3);
    const log = watch(r.b);
    const parts = watchParts();
    place(r.st, 1, 0, 120, 45, 20, { troops: 40, utype: 6 });
    place(r.st, 0, 0, 20, 40, 20, { troops: 33, utype: 6 });
    place(r.st, 0, 1, 21, 41, 20, { troops: 20, utype: 6 });
    setObjective(r.b);
    expect(calls[0]).toMatchObject({ range: 7 });
    expect(parts).toEqual([['buildInvasionForce', 0]]);
    expect(log).toEqual([]);
    expect([r.b.hereStr, r.b.foundCount, r.b.near]).toEqual([33, 1, 5]);
  });

  it("for Whitestone: the enemy's slots read in the Highlord's list, the own tally in Whitestone's", () => {
    fakeSearch();
    const r = objectiveAt(1, { mover: 1 });
    watch(r.b);
    const parts = watchParts();
    place(r.st, 1, 2, 122, 40, 20, { troops: 40, utype: 6 });
    putSlot(r.st, 0, 2, 22, 41, 20);
    putUnit(r.st, 22, { troops: 70, utype: 6 });
    setObjective(r.b);
    expect([r.b.enemies, r.b.enemyStr, r.b.near]).toEqual([1, 70, 1]);
    expect([r.b.side, r.b.owns]).toEqual([1, 1]);
    expect(parts).toEqual([['meetStrongThreat', 0]]);
  });
});

describe('Part 7, step 7.1: no enemy near', () => {
  const wanted = (order: number, turn: number, wsDragons = 0) => {
    fakeSearch();
    const r = objectiveAt(order, { turn, wsDragons });
    const log = watch(r.b);
    const parts = watchParts();
    setObjective(r.b);
    return [log, parts];
  };

  it('Neraka 150 + 10 × the turn, own nation 120, Whitestone\'s 90; the swap then the gathering', () => {
    expect(wanted(0, 4)).toEqual([[['swapForStronger', 190], ['gatherForce', 190]], []]);
    expect(wanted(1, 4)).toEqual([[['swapForStronger', 120], ['gatherForce', 120]], []]);
    expect(wanted(2, 4)).toEqual([[['swapForStronger', 90], ['gatherForce', 90]], []]);
  });

  it('the bonus: the turn, capped at 15 past turn 15 when Whitestone has no dragons', () => {
    expect(wanted(0, 15)[0]).toEqual([['swapForStronger', 300], ['gatherForce', 300]]);
    expect(wanted(0, 16)[0]).toEqual([['swapForStronger', 300], ['gatherForce', 300]]);
    expect(wanted(0, 150)[0]).toEqual([['swapForStronger', 300], ['gatherForce', 300]]);
  });

  it('Neraka with a Whitestone dragon: always Part 8, with the turn as bonus', () => {
    expect(wanted(0, 16, 3)).toEqual([[], [['meetStrongThreat', 16]]]);
    expect(wanted(0, 150, 1)).toEqual([[], [['meetStrongThreat', 150]]]);
  });

  it('an own nation with a Whitestone dragon is not Part 8', () => {
    expect(wanted(1, 16, 3)).toEqual([[['swapForStronger', 120], ['gatherForce', 120]], []]);
  });
});

describe('Part 7, step 7.2: the nearest enemy 5 or more away', () => {
  const at = (order: number, d: number, troops: number, turn = 2) => {
    fakeSearch();
    const r = objectiveAt(order, { turn });
    const log = watch(r.b);
    const parts = watchParts();
    place(r.st, 1, 0, 120, 40 + d, 20, { troops, utype: 6 });
    setObjective(r.b);
    return [log, parts];
  };

  it('Neraka 170 + 10 × bonus, or half the enemy\'s strength when more', () => {
    expect(at(0, 5, 380)[0]).toEqual([['swapForStronger', 190], ['gatherForce', 190]]);
    expect(at(0, 5, 382)[0]).toEqual([['swapForStronger', 191], ['gatherForce', 191]]);
    expect(at(0, 6, 400)[0]).toEqual([['swapForStronger', 200], ['gatherForce', 200]]);
  });

  it('Neraka with no Whitestone dragon: 170 + 10 × the turn', () => {
    expect(at(0, 5, 100, 7)[0]).toEqual([['swapForStronger', 240], ['gatherForce', 240]]);
  });

  it('own nation 100, Whitestone\'s 40, whatever the enemy\'s strength', () => {
    expect(at(1, 5, 400)[0]).toEqual([['swapForStronger', 100], ['gatherForce', 100]]);
    expect(at(2, 5, 400)[0]).toEqual([['swapForStronger', 40], ['gatherForce', 40]]);
  });

  it('at 4 it is step 7.3: Whitestone\'s 25', () => {
    expect(at(2, 4, 400)[0]).toEqual([['swapForStronger', 25], ['gatherForce', 25]]);
  });
});

describe('Part 7, step 7.3: the nearest enemy 3 or 4 away (2 to 4 for Neraka)', () => {
  const at = (order: number, units: [number, number][], turn = 0) => {
    fakeSearch();
    const r = objectiveAt(order, { turn });
    const log = watch(r.b);
    const parts = watchParts();
    units.forEach(([d, troops], i) => place(r.st, 1, i, 120 + i, 40 + d, 20, { troops, utype: 6 }));
    setObjective(r.b);
    return { log, parts, b: r.b };
  };

  it('the FAC: Neraka 200, or 0.7 × 290 = 202 (not 203)', () => {
    expect(at(0, [[2, 290]]).log).toEqual([['swapForStronger', 202], ['gatherForce', 202]]);
  });

  it('bands 1 and 2 only: a strong unit at 5 is left out', () => {
    expect(at(0, [[3, 100], [5, 500]]).log).toEqual([['swapForStronger', 200], ['gatherForce', 200]]);
    expect(at(0, [[3, 100], [4, 200]], 1).log).toEqual([['addWizardOrDragon', 210, 0], ['swapForStronger', 210], ['gatherForce', 210]]);
    expect(at(0, [[3, 200], [4, 200]], 1).log).toEqual([['addWizardOrDragon', 279, 0], ['swapForStronger', 279], ['gatherForce', 279]]);
  });

  it('own nation 100, Whitestone\'s 25, whatever the enemy\'s strength', () => {
    expect(at(1, [[3, 500]]).log).toEqual([['swapForStronger', 100], ['gatherForce', 100]]);
    expect(at(2, [[3, 500]], 5).log).toEqual([['swapForStronger', 25], ['gatherForce', 25]]);
  });

  it('the band-0 tally: foundCount and hereStr, then the classes', () => {
    const { b } = at(1, [[3, 100], [5, 500], [6, 7]]);
    expect([b.foundCount, b.hereStr]).toEqual([2, 507]);
  });

  it('the classes again: the first foundCount (Whitestone band 0) units of the own search', () => {
    fakeSearch();
    const r = objectiveAt(1);
    watch(r.b);
    watchParts();
    place(r.st, 0, 0, 20, 40, 20, { troops: 33, utype: 2 });
    place(r.st, 0, 1, 21, 41, 20, { troops: 20, utype: 2 });
    [[3, 100], [5, 7], [6, 7]].forEach(([d, troops], i) => place(r.st, 1, i, 120 + i, 40 + d!, 20, { troops, utype: 6 }));
    setObjective(r.b);
    expect(r.b.foundCount).toBe(2);
    expect(word(r.st, NA + 70)).toBe(53);
  });

  it('the tally counts strength, not troops: 100 infantry of quality 0 are 19', () => {
    fakeSearch();
    const r = objectiveAt(1);
    watch(r.b);
    place(r.st, 1, 0, 120, 45, 20, { troops: 100, utype: 0 });
    setObjective(r.b);
    expect(r.b.enemyStr).toBe(19);
  });

  it('Neraka at 3 with more than 250: dragons and wizards (addWizardOrDragon) before the swap', () => {
    expect(at(0, [[3, 251]]).log).toEqual([['addWizardOrDragon', 200, 0], ['swapForStronger', 200], ['gatherForce', 200]]);
    expect(at(0, [[3, 250]]).log).toEqual([['swapForStronger', 200], ['gatherForce', 200]]);
    expect(at(0, [[2, 251]]).log).toEqual([['swapForStronger', 200], ['gatherForce', 200]]);
    expect(at(0, [[4, 400]]).log).toEqual([['swapForStronger', 279], ['gatherForce', 279]]);
    expect(at(1, [[3, 400]]).log).toEqual([['swapForStronger', 100], ['gatherForce', 100]]);
  });

  it('nearer: Part 8 (2 for an own nation, 1 for Neraka)', () => {
    expect(at(1, [[2, 100]]).parts).toEqual([['meetStrongThreat', 0]]);
    expect(at(1, [[3, 100]]).parts).toEqual([]);
    expect(at(0, [[1, 100]], 4).parts).toEqual([['meetStrongThreat', 4]]);
    expect(at(0, [[2, 100]]).parts).toEqual([]);
  });
});

// ---- meetStrongThreat ----

describe('Part 8: a strong threat (meetStrongThreat)', () => {
  /** meetStrongThreat with the enemy's bands 1 and 2 given, the force's routines watched. */
  const threat = (
    order: number, band1: number, band2: number,
    v: Partial<B> = {}, opts: Parameters<typeof setup>[0] = {}, add?: (b: B) => void,
  ) => {
    const r = setup(opts);
    setWord(r.st, NA + 62, band1);
    setWord(r.st, NA + 65, band2);
    Object.assign(r.b, { order, key: 13, turn: 5, ownStr: 0, near: 0, wsDragons: 1, bonus: 0, level: 6 }, v);
    const log = watch(r.b, { addWizardOrDragon: add });
    meetStrongThreat(r.b);
    return { log, b: r.b, st: r.st };
  };

  it('step 1: enemyStr is bands 1 and 2', () => {
    expect(threat(1, 30, 40, { turn: 1 }).b.enemyStr).toBe(70);
  });

  it("step 2, order 2: RX+52+key is 0 when Whitestone's force outweighs the Highlord's twice, near 0 and over 90", () => {
    const zero = threat(2, 0, 91, { ownStr: 45, tries: 4 });
    expect([zero.st.peek(RX + 52 + 13), zero.b.tries, zero.b.workA]).toEqual([0, 0, 0]);
    expect(zero.log).toEqual([]);
    expect(threat(2, 0, 90, { ownStr: 0 }).st.peek(RX + 65)).toBe(2);
    expect(threat(2, 0, 92, { ownStr: 46 }).st.peek(RX + 65)).toBe(2);
    expect(threat(2, 0, 200, { ownStr: 10, near: 1 }).st.peek(RX + 65)).toBe(2);
  });

  it('step 2, order 2 with 2: wanted 50 + 8 × bonus, the swap and the gathering', () => {
    const t = threat(2, 0, 200, { ownStr: 100, bonus: 3, turn: 9 });
    expect(t.st.peek(RX + 65)).toBe(2);
    expect(t.log).toEqual([['swapForStronger', 74], ['gatherForce', 74]]);
  });

  it('no byte is written for another order', () => {
    expect(threat(1, 0, 200, { ownStr: 10 }).st.peek(RX + 65)).toBe(0);
    expect(threat(1, 0, 200, { ownStr: 10, tries: 4, turn: 1 }).b.tries).toBe(4);
  });

  it('step 4: Neraka 250 + 8 × bonus, or 0.7 × enemyStr (the FAC: 300 gives 209); own 100', () => {
    expect(threat(0, 0, 300, { bonus: 0, turn: 1 }).log).toEqual([['swapForStronger', 250], ['gatherForce', 250]]);
    expect(threat(0, 0, 400, { bonus: 0, turn: 1 }).log).toEqual([['swapForStronger', 279], ['gatherForce', 279]]);
    expect(threat(0, 0, 359, { bonus: 0, turn: 1 }).log).toEqual([['swapForStronger', 251], ['gatherForce', 251]]);
    expect(threat(0, 0, 300, { bonus: 5, turn: 1 }).log).toEqual([['swapForStronger', 290], ['gatherForce', 290]]);
    expect(threat(1, 0, 900, { bonus: 5, turn: 1 }).log).toEqual([['swapForStronger', 140], ['gatherForce', 140]]);
  });

  it('step 5: an early turn or under 200 goes straight to the swap', () => {
    expect(threat(1, 0, 300, { turn: 2 }).log).toEqual([['swapForStronger', 100], ['gatherForce', 100]]);
    expect(threat(1, 0, 199, { turn: 3 }).log).toEqual([['swapForStronger', 100], ['gatherForce', 100]]);
  });

  it('step 6: an own nation, from turn 3 with 200: addWizardOrDragon up to twice, from tries as last set', () => {
    expect(threat(1, 100, 100, { turn: 3, tries: 0 }).log).toEqual([
      ['addWizardOrDragon', 100, 0], ['addWizardOrDragon', 100, 1], ['swapForStronger', 100], ['gatherForce', 100],
    ]);
    expect(threat(1, 100, 100, { turn: 3, tries: 1 }).log).toEqual([['addWizardOrDragon', 100, 1], ['swapForStronger', 100], ['gatherForce', 100]]);
    expect(threat(1, 100, 100, { turn: 3, tries: 6 }).b.tries).toBe(7);
  });

  it('step 6: Neraka up to 5 calls, ending once 16 dragons are added', () => {
    const five = threat(0, 0, 300, { tries: 0, turn: 3 });
    expect(five.log.filter((l) => l[0] === 'addWizardOrDragon')).toHaveLength(5);
    expect(five.b.tries).toBe(5);
    const dragons = threat(0, 0, 300, { tries: 0, turn: 3 }, {}, (b) => { b.dragonsAdded += 8; });
    expect(dragons.log.filter((l) => l[0] === 'addWizardOrDragon')).toHaveLength(2);
    const fifteen = threat(0, 0, 300, { tries: 0, turn: 3 }, {}, (b) => { b.dragonsAdded += 5; });
    expect(fifteen.log.filter((l) => l[0] === 'addWizardOrDragon')).toHaveLength(4);
  });
});

describe('Part 8, step 3: the `neraka` fix', () => {
  const neraka = (opts: Parameters<typeof setup>[0], v: Partial<B> = {}, band2 = 501) => {
    const r = setup(opts);
    setWord(r.st, NA + 65, band2);
    Object.assign(r.b, { order: 0, key: 12, turn: 5, ownStr: 0, near: 0, wsDragons: 1, bonus: 5, level: 6, tries: 0 }, v);
    const log = watch(r.b, { addWizardOrDragon: (b) => { b.dragonsAdded += 1; } });
    const before = r.st.bytes.slice();
    meetStrongThreat(r.b);
    const changed: number[] = [];
    r.st.bytes.forEach((x, i) => { if (x !== before[i]) changed.push(0xd000 + i); });
    return { log, b: r.b, changed };
  };

  it('on: concentrate, level 3, wanted 1000, and up to 8 calls of addWizardOrDragon', () => {
    const on = neraka({});
    expect([on.b.concentrate, on.b.level, on.b.tries]).toEqual([1, 3, 8]);
    expect(on.log.filter((l) => l[0] === 'addWizardOrDragon')).toHaveLength(8);
    expect(on.log.slice(-2)).toEqual([['swapForStronger', 1000], ['gatherForce', 1000]]);
    expect(on.changed).toEqual([]);
  });

  it('on: the calls end once 30 dragons are added', () => {
    const r = setup();
    setWord(r.st, NA + 65, 600);
    Object.assign(r.b, { order: 0, key: 12, turn: 5, wsDragons: 1, tries: 0, level: 6 });
    const log = watch(r.b, { addWizardOrDragon: (b) => { b.dragonsAdded += 10; } });
    meetStrongThreat(r.b);
    expect(log.filter((l) => l[0] === 'addWizardOrDragon')).toHaveLength(3);
  });

  it('off (the fix off, or originalBugs): no concentrate, Neraka as Part 8 says', () => {
    for (const opts of [{ fixes: { neraka: false } }, { originalBugs: true }, { fixes: { rules: false } }]) {
      const off = neraka(opts);
      expect([off.b.concentrate, off.b.level]).toEqual([0, 6]);
      expect(off.log.filter((l) => l[0] === 'addWizardOrDragon')).toHaveLength(5);
      expect(off.log.slice(-1)).toEqual([['gatherForce', 350]]);
      expect(off.changed).toEqual([]);
    }
  });

  it('on: 29 dragons added is not yet enough', () => {
    const r = setup();
    setWord(r.st, NA + 65, 600);
    Object.assign(r.b, { order: 0, key: 12, turn: 5, wsDragons: 1, tries: 0, level: 6 });
    const log = watch(r.b, { addWizardOrDragon: (b) => { b.dragonsAdded += 29; } });
    meetStrongThreat(r.b);
    expect(log.filter((l) => l[0] === 'addWizardOrDragon')).toHaveLength(2);
  });

  it('not for 500, nor with no Whitestone dragon, nor for another order', () => {
    expect(neraka({}, {}, 500).b.concentrate).toBe(0);
    expect(neraka({}, { wsDragons: 0 }).b.concentrate).toBe(0);
    expect(neraka({}, { order: 1 }).b.concentrate).toBe(0);
  });
});

// ---- buildInvasionForce ----

describe('Part 9: the invasion force (buildInvasionForce)', () => {
  const invade = (key: number, v: Partial<B>, prepare?: (r: ReturnType<typeof setup>) => void, add?: (b: B) => void) => {
    const r = setup();
    setStatus(r.st, key, 1);
    Object.assign(r.b, { key, nation: key, order: 3, tries: 0, turn: 5, downFlag: 9 }, v);
    prepare?.(r);
    const log = watch(r.b, { addWizardOrDragon: add });
    buildInvasionForce(r.b);
    return { log, b: r.b };
  };

  it('step 1: three times the enemy, twice over 500', () => {
    expect(invade(9, { enemyStr: 500, freeStr: 9999 }).b.wanted).toBe(1500);
    expect(invade(9, { enemyStr: 501, freeStr: 9999 }).b.wanted).toBe(1002);
    expect(invade(9, { enemyStr: 0, freeStr: 0 }).b.downFlag).toBe(0);
  });

  it('step 2: cut to 0.7 × freeStr (the FAC) when above the stored value', () => {
    expect(invade(9, { enemyStr: 234, freeStr: 1001 }).b.wanted).toBe(700);
    expect(invade(9, { enemyStr: 233, freeStr: 1001 }).b.wanted).toBe(699);
    expect(invade(9, { enemyStr: 300, freeStr: 1000 }).b.wanted).toBe(699);
  });

  it('step 2 (31(d)): wanted exactly 0.7 × freeStr is cut by one (the unrounded FAC)', () => {
    // 3 × 70 = 210 = 0.7 × 300: the FAC is just under 210, so wanted is above it: 209.
    expect(invade(9, { enemyStr: 70, freeStr: 300 }).b.wanted).toBe(209);
    expect(invade(9, { enemyStr: 71, freeStr: 300 }).b.wanted).toBe(209);
    expect(invade(9, { enemyStr: 69, freeStr: 300 }).b.wanted).toBe(207);
    // Twice over 500: 2 × 525 = 1050 = 0.7 × 1500.
    expect(invade(9, { enemyStr: 525, freeStr: 1500 }).b.wanted).toBe(1049);
  });

  it('step 4: a neutral, Palanthus and Solanthus: 600, Palanthus 400', () => {
    const neutral = invade(9, { enemyStr: 1, freeStr: 1 }, (r) => setStatus(r.st, 9, 2));
    expect(neutral.b.wanted).toBe(600);
    expect(invade(15, { enemyStr: 1, freeStr: 1 }).b.wanted).toBe(400);
    expect(invade(19, { enemyStr: 1, freeStr: 1 }).b.wanted).toBe(600);
    const khur = invade(7, { enemyStr: 1, freeStr: 1 }, (r) => setStatus(r.st, 7, 2));
    expect(khur.b.wanted).toBe(0);
  });

  it("step 5: Silvanesti's capital empty, or the Highlord's first: 90, no dragons", () => {
    const empty = invade(18, { enemyStr: 100, freeStr: 9999 });
    expect(empty.b.wanted).toBe(90);
    expect(empty.log).toEqual([['keepUnitsOnObjective', 90], ['gatherForce', 90]]);
    const held = invade(18, { enemyStr: 100, freeStr: 9999 }, (r) => {
      place(r.st, 0, 3, 30, 48, 38, {});
      place(r.st, 1, 3, 130, 48, 38, {});
    });
    expect(held.b.wanted).toBe(90);
    expect([held.b.qx, held.b.qy, held.b.unitsHere]).toEqual([48, 38, 2]);
  });

  it("step 5: one Highlord unit alone at Silvanesti's capital: 90", () => {
    const one = invade(18, { enemyStr: 100, freeStr: 9999 }, (r) => place(r.st, 0, 3, 30, 48, 38, {}));
    expect([one.b.wanted, one.b.unitsHere, one.b.foundCount]).toEqual([90, 1, 0]);
  });

  it("step 5: Whitestone's unit first at Silvanesti's capital: the force as worked out", () => {
    const ws = invade(18, { enemyStr: 100, freeStr: 9999 }, (r) => place(r.st, 1, 3, 130, 48, 38, {}));
    expect(ws.b.wanted).toBe(300);
    expect(ws.log[0]![0]).toBe('addWizardOrDragon');
  });

  it("step 5 is Silvanesti's only, and not for a neutral Silvanesti", () => {
    const neutral = invade(18, { enemyStr: 100, freeStr: 9999 }, (r) => setStatus(r.st, 18, 2));
    expect(neutral.b.wanted).toBe(600);
  });

  it('step 7: addWizardOrDragon while the dragons and wizards are under 13 or got is under 0.65 × wanted, at most 8 tries', () => {
    const calls = (v: Partial<B>, add?: (b: B) => void) =>
      invade(9, { enemyStr: 0, freeStr: 0, ...v }, undefined, add).log.filter((l) => l[0] === 'addWizardOrDragon').length;
    expect(calls({})).toBe(8);
    expect(calls({ tries: 6 })).toBe(2);
    expect(calls({ tries: 9 })).toBe(1);
    expect(calls({}, (b) => { b.dragonsAdded += 5; })).toBe(3);
    expect(calls({}, (b) => { b.dragonsAdded += 4; })).toBe(4);
    expect(calls({}, (b) => { b.dragonsAdded += 3; b.wizardsAdded += 2; })).toBe(2);
    expect(calls({}, (b) => { b.wizardsAdded += 6; })).toBe(2);
  });

  it('step 7: got against 0.65 × wanted', () => {
    const calls = (enemyStr: number, got: number) =>
      invade(9, { enemyStr, freeStr: 9999 }, undefined, (b) => { b.dragonsAdded += 13; b.got += got; })
        .log.filter((l) => l[0] === 'addWizardOrDragon').length;
    // wanted 300: 195 needed.
    expect(calls(100, 195)).toBe(1);
    expect(calls(100, 194)).toBe(2);
    expect(calls(100, 65)).toBe(3);
  });

  it('step 8: the units on the objective, then the gathering', () => {
    const log = invade(9, { enemyStr: 0, freeStr: 0, dragonsAdded: 20 }).log;
    expect(log.slice(-2)).toEqual([['keepUnitsOnObjective', 0], ['gatherForce', 0]]);
  });
});

describe('the FAC cases (the doc\'s table)', () => {
  it('INT(x × (7 / 10)) is one less at multiples of 10', () => {
    expect(fac(10).divInto(7).mul(300).int().st()).toBe(209);
    expect(fac(10).divInto(7).mul(301).int().st()).toBe(210);
  });
});

describe('Part 9, step 2 (31(d)): the invasion cap (invasionCap)', () => {
  const strengths = [...Array.from({ length: 20 }, (_, i) => 10 * (i + 1)), 20000];

  it('a force wanted of exactly 0.7 × a free strength that is a multiple of 10 is cut by one', () => {
    for (const f of strengths) expect(invasionCap(Math.round(0.7 * f), f)).toBe(Math.round(0.7 * f) - 1);
  });

  it('one below 0.7 × it is unchanged, and one above is cut to the same value', () => {
    for (const f of strengths) {
      const w = Math.round(0.7 * f);
      expect(invasionCap(w - 1, f)).toBe(w - 1);
      expect(invasionCap(w + 1, f)).toBe(w - 1);
    }
  });

  it('every other free strength: 0.7 × it is not whole; the whole part is kept or cut to', () => {
    for (const f of [1, 3, 7, 9, 11, 99, 101, 333, 1001, 19999]) {
      const w = Math.floor(0.7 * f);
      expect(invasionCap(w, f)).toBe(w);
      expect(invasionCap(w + 1, f)).toBe(w);
    }
  });
});
