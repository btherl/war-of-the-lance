// Module B, Parts 10 to 13 (adding a wizard or a dragon, the units already on the objective, the
// swap, the gathering, the cavalry offered to Nordmaar, a unit joining and how many are enough),
// checked against docs/rules/objectives.md, each step at its thresholds: addWizardOrDragon's reach, ties, the
// initiative and shorten, key 27; keepUnitsOnObjective with owns 0; swapForStronger's weakest and strongest and the swap;
// gatherForce's passes, Zhakar, its stops, keys 8, 11 and 13, slot 255; offerUnitsInRange's loop end;
// joinObjective's every return; workOutForceSize's sizes with the FAC case.

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { B } from './routines';
import { workOutForceSize, swapForStronger, gatherForce, addWizardOrDragon, offerCavalryToNordmaar, offerUnitsInRange, joinObjective, keepUnitsOnObjective, force } from './force';
import {
  MAP, NA, OBJ, SL, TGX, TGY, TU, UD, UN, U, place, putSlot, putUnit, searchGives, setStatus, setup, setWord,
} from './fixture';

afterEach(() => {
  vi.restoreAllMocks();
});

const obj = (st: ReturnType<typeof setup>['st'], slot: number) => [st.peek(TGX + slot), st.peek(TGY + slot), st.peek(OBJ + slot)];

// ---- addWizardOrDragon ----

describe('Part 10: adding a wizard or a dragon (addWizardOrDragon)', () => {
  const army = (v: Partial<B> = {}) => {
    const r = setup();
    // Wizards: 213 at d 5, 214 at d 2, 215 slotless. Dragons: 29 at d 5, 30 at d 1 (with a
    // target), 31 at d 3.
    place(r.st, 0, 10, 213, 45, 20, { troops: 1, quality: 2, utype: 9 });
    place(r.st, 0, 11, 214, 42, 20, { troops: 1, quality: 2, utype: 9 });
    putUnit(r.st, 215, { troops: 1, utype: 9 });
    place(r.st, 0, 12, 29, 40, 25, { troops: 3, quality: 2, utype: 5 });
    place(r.st, 0, 13, 30, 41, 21, { troops: 2, quality: 2, utype: 5 });
    r.st.poke(TGX + 13, 5);
    place(r.st, 0, 14, 31, 43, 20, { troops: 4, quality: 2, utype: 5 });
    Object.assign(r.b, { side: 0, key: 9, nation: 9, order: 0, ox: 40, oy: 20, shorten: 0 }, v);
    return r;
  };

  it('each call adds the nearest free wizard and the nearest free dragon', () => {
    const { b, st } = army();
    addWizardOrDragon(b);
    expect([b.tx, b.ty, b.wizardsAdded, b.dragonsAdded, b.got]).toEqual([40, 20, 1, 4, 87 + 150]);
    expect(obj(st, 11)).toEqual([40, 20, 9]);
    expect(obj(st, 14)).toEqual([40, 20, 9]);
    expect(obj(st, 10)).toEqual([255, 255, 0]);
    expect([b.unit, b.slot, b.talliedUnits, b.range, b.savedValue]).toEqual([31, 14, 2, 3, 31]);
    addWizardOrDragon(b);
    expect([b.wizardsAdded, b.dragonsAdded, b.got]).toEqual([2, 7, 87 + 150 + 87 + 112]);
    expect(obj(st, 10)).toEqual([40, 20, 9]);
    expect(obj(st, 12)).toEqual([40, 20, 9]);
  });

  it('after two wizards, only dragons; with none left, nothing', () => {
    const { b, st } = army({ wizardsAdded: 2 });
    addWizardOrDragon(b);
    expect([b.wizardsAdded, b.dragonsAdded]).toEqual([2, 4]);
    expect(obj(st, 11)).toEqual([255, 255, 0]);
    addWizardOrDragon(b);
    addWizardOrDragon(b);
    const before = st.bytes.slice();
    const got = b.got;
    addWizardOrDragon(b);
    expect(st.bytes).toEqual(before);
    expect([b.got, b.range]).toEqual([got, 80]);
  });

  it('wizardsAdded 1 still tries a wizard', () => {
    const { b } = army({ wizardsAdded: 1 });
    addWizardOrDragon(b);
    expect(b.wizardsAdded).toBe(2);
  });

  it('none for an own nation\'s Khur or Sanction', () => {
    for (const key of [7, 17]) {
      const { b, st } = army({ order: 1, key, tx: 3 });
      const before = st.bytes.slice();
      addWizardOrDragon(b);
      expect(st.bytes).toEqual(before);
      expect(b.tx).toBe(3);
    }
    expect((() => { const { b } = army({ order: 0, key: 7 }); addWizardOrDragon(b); return b.wizardsAdded; })()).toBe(1);
    expect((() => { const { b } = army({ order: 1, key: 8 }); addWizardOrDragon(b); return b.wizardsAdded; })()).toBe(1);
  });

  it('ties go to the lower unit; within 79, not 80', () => {
    const r = setup();
    place(r.st, 0, 12, 33, 119, 20, { troops: 1, utype: 5 });
    place(r.st, 0, 13, 32, 119, 21, { troops: 2, utype: 5 });
    Object.assign(r.b, { side: 0, key: 9, ox: 40, oy: 20, wizardsAdded: 2 });
    addWizardOrDragon(r.b);
    expect(r.b.dragonsAdded).toBe(2);
    const s = setup();
    place(s.st, 0, 12, 33, 120, 20, { troops: 1, utype: 5 });
    Object.assign(s.b, { side: 0, key: 9, ox: 40, oy: 20, wizardsAdded: 2 });
    addWizardOrDragon(s.b);
    expect(s.b.dragonsAdded).toBe(0);
  });

  it("the units' slots are read in side's list", () => {
    const r = setup();
    putUnit(r.st, 30, { troops: 2, utype: 5 });
    r.st.poke(U(7) + 30, 4);
    putSlot(r.st, 1, 4, 140, 41, 20);
    Object.assign(r.b, { side: 1, key: 9, ox: 40, oy: 20, wizardsAdded: 2 });
    addWizardOrDragon(r.b);
    expect([r.b.dragonsAdded, r.st.peek(TGX + 4)]).toEqual([2, 40]);
    Object.assign(r.b, { side: 0, dragonsAdded: 0 });
    r.st.poke(TGX + 4, 255);
    addWizardOrDragon(r.b);
    expect(r.b.dragonsAdded).toBe(0);
  });

  it('a unit with a target is taken for key 25 or more (27, 30), not 24', () => {
    for (const [key, added] of [[24, 0], [25, 2], [27, 2], [30, 2]]) {
      const r = setup();
      place(r.st, 0, 13, 30, 41, 21, { troops: 2, utype: 5 });
      r.st.poke(TGX + 13, 5);
      Object.assign(r.b, { side: 0, key, ox: 40, oy: 20, wizardsAdded: 2 });
      addWizardOrDragon(r.b);
      expect(r.b.dragonsAdded).toBe(added);
    }
  });

  it("a unit's owner is not checked", () => {
    const r = setup();
    place(r.st, 0, 13, 30, 41, 21, { troops: 2, utype: 5, owner: 1 });
    Object.assign(r.b, { side: 0, key: 9, ox: 40, oy: 20, wizardsAdded: 2 });
    addWizardOrDragon(r.b);
    expect(r.b.dragonsAdded).toBe(2);
  });

  it('shorten 55: within 24; no wizard while the Highlord has the initiative or bandStrength is above 0', () => {
    const near = (d: number) => {
      const r = setup();
      place(r.st, 0, 12, 33, 40 + d, 20, { troops: 1, utype: 5 });
      Object.assign(r.b, { side: 0, key: 9, ox: 40, oy: 20, wizardsAdded: 2, shorten: 55 });
      addWizardOrDragon(r.b);
      return r.b.dragonsAdded;
    };
    expect(near(24)).toBe(1);
    expect(near(25)).toBe(0);
    const wizard = (initiative: number, bandStrength: number, shorten = 55) => {
      const r = setup();
      r.st.poke(UN + 23, initiative);
      place(r.st, 0, 11, 214, 42, 20, { troops: 1, utype: 9 });
      Object.assign(r.b, { side: 0, key: 9, ox: 40, oy: 20, shorten, bandStrength });
      addWizardOrDragon(r.b);
      return r.b.wizardsAdded;
    };
    expect(wizard(0, 0)).toBe(0);
    expect(wizard(1, 0)).toBe(1);
    expect(wizard(1, 1)).toBe(0);
    expect(wizard(0, 1, 0)).toBe(1);
  });

  it('shorten keeps the dragons, whatever the initiative', () => {
    const r = setup();
    place(r.st, 0, 12, 33, 42, 20, { troops: 1, utype: 5 });
    Object.assign(r.b, { side: 0, key: 9, ox: 40, oy: 20, shorten: 55, bandStrength: 1 });
    addWizardOrDragon(r.b);
    expect(r.b.dragonsAdded).toBe(1);
  });

  it('a unit with no slot (carried) is passed over, whatever the bytes slot 255 would read', () => {
    const r = setup();
    putUnit(r.st, 214, { troops: 1, utype: 9 });
    r.st.poke(U(7) + 214, 255);
    r.st.poke(UD + 4 * 255, 41);
    r.st.poke(UD + 4 * 255 + 1, 20);
    Object.assign(r.b, { side: 0, key: 9, ox: 40, oy: 20 });
    addWizardOrDragon(r.b);
    expect(r.b.wizardsAdded).toBe(0);
  });

  it('a target of 254 is a target', () => {
    const r = setup();
    place(r.st, 0, 11, 214, 42, 20, { troops: 1, utype: 9 });
    r.st.poke(TGX + 11, 254);
    Object.assign(r.b, { side: 0, key: 9, ox: 40, oy: 20 });
    addWizardOrDragon(r.b);
    expect(r.b.wizardsAdded).toBe(0);
  });

  it('the dragons are units 29 to 36, the wizards 213 to 215', () => {
    const found = (unit: number, utype: number) => {
      const r = setup();
      place(r.st, 0, 12, unit, 41, 20, { troops: 1, utype });
      Object.assign(r.b, { side: 0, key: 9, ox: 40, oy: 20 });
      addWizardOrDragon(r.b);
      return r.st.peek(TGX + 12);
    };
    expect([found(28, 5), found(29, 5), found(36, 5), found(37, 5)]).toEqual([255, 40, 40, 255]);
    expect([found(212, 9), found(213, 9), found(215, 9), found(216, 9)]).toEqual([255, 40, 40, 255]);
    // The type decides the count, not the unit's number.
    const r = setup();
    place(r.st, 0, 12, 214, 41, 20, { troops: 3, utype: 5 });
    Object.assign(r.b, { side: 0, key: 9, ox: 40, oy: 20 });
    addWizardOrDragon(r.b);
    expect([r.b.dragonsAdded, r.b.wizardsAdded]).toEqual([3, 0]);
  });
});

// ---- keepUnitsOnObjective ----

describe('Part 11: units already on the objective (keepUnitsOnObjective)', () => {
  const back = (owns: number, v: Partial<B> = {}, prepare?: (r: ReturnType<typeof setup>) => void, addGot = 0) => {
    const r = setup();
    prepare?.(r);
    r.b.searchForUnits();
    Object.assign(r.b, { side: 0, turn: 5, owns, nation: 9, key: 9, order: 1, ox: 40, oy: 20, got: 0, wanted: 100 }, v);
    const log: number[][] = [];
    vi.spyOn(force, 'joinObjective').mockImplementation((b) => {
      log.push([b.slot, b.unit, b.tx, b.ty]);
      b.got += addGot;
    });
    keepUnitsOnObjective(r.b);
    return { log, b: r.b };
  };
  const units = (r: ReturnType<typeof setup>) => {
    place(r.st, 0, 1, 21, 40, 20, { utype: 0 });
    r.st.poke(OBJ + 1, 9 + 32);
    place(r.st, 0, 2, 22, 40, 20, { utype: 0 });
    r.st.poke(OBJ + 2, 8 + 32);
    place(r.st, 0, 3, 23, 40, 20, { utype: 5 });
    r.st.poke(OBJ + 3, 9);
    place(r.st, 0, 4, 24, 40, 20, { utype: 9 });
    r.st.poke(OBJ + 4, 9);
    place(r.st, 0, 5, 25, 41, 20, { utype: 1 });
    r.st.poke(OBJ + 5, 9 + 64);
  };
  const hits = () => searchGives([1, 2, 3, 4, 5, 6].map((slot) => ({ slot, distance: 0 })));

  it('gives the units with this nation back their objective; the type tested is the unit last set\'s', () => {
    // Step 3 runs readUnitType before step 4 sets unit: slot 1 is tested by unit 0 (infantry), slot 3
    // (a dragon) by unit 21, slots 4 and 5 by unit 23 (the dragon): skipped below order 3.
    hits();
    const { log, b } = back(6, {}, units);
    expect(log).toEqual([[1, 21, 40, 20], [3, 23, 40, 20]]);
    expect(b.loopIndex).toBe(7);
  });

  it('a wizard last set is skipped for orders 0 to 2, a Draconian is not', () => {
    const wizard = (order: number) => {
      hits();
      return back(6, { order }, (r) => { units(r); putUnit(r.st, 0, { utype: 9 }); }).log.map((l) => l[0]);
    };
    expect(wizard(2)).toEqual([]);
    expect(wizard(3)).toEqual([1, 3, 4, 5]);
    hits();
    expect(back(6, {}, (r) => { units(r); putUnit(r.st, 0, { utype: 8 }); }).log.map((l) => l[0])).toEqual([1, 3]);
  });

  it('dragons and wizards too for an attack', () => {
    hits();
    const { log } = back(6, { order: 3 }, units);
    expect(log.map((l) => l[0])).toEqual([1, 3, 4, 5]);
  });

  it('stops once got reaches wanted', () => {
    hits();
    const { log, b } = back(6, {}, units, 100);
    expect(log.map((l) => l[0])).toEqual([1]);
    expect(b.loopIndex).toBe(256);
    hits();
    expect(back(6, {}, units, 99).log.map((l) => l[0])).toEqual([1, 3]);
  });

  it('runs only to owns', () => {
    hits();
    expect(back(4, {}, units).log.map((l) => l[0])).toEqual([1, 3]);
    hits();
    expect(back(2, {}, units).log.map((l) => l[0])).toEqual([1]);
  });

  it('nothing on turn 1', () => {
    hits();
    const { log, b } = back(6, { turn: 1, tx: 3 }, units);
    expect([log, b.tx]).toEqual([[], 3]);
  });

  it("owns 0 still runs once: the phantom slot 255 goes on if its square isn't 255", () => {
    searchGives([]);
    expect(back(0, {}, units).log).toEqual([]);
    searchGives([]);
    const { log } = back(0, { nation: 27 }, (r) => {
      r.st.poke(UD + 4 * 255, 30);
      r.st.poke(OBJ + 255, 27 + 32);
      r.st.poke(U(6) + 255, 0);
    });
    expect(log.map((l) => l[0])).toEqual([255]);
  });

  it("reads the slots in side's list", () => {
    hits();
    const { log } = back(6, { side: 1 }, (r) => {
      units(r);
      place(r.st, 1, 1, 121, 40, 20, { utype: 0 });
    });
    expect(log).toEqual([[1, 121, 40, 20]]);
  });
});

// ---- swapForStronger ----

describe('Part 11: the swap (swapForStronger)', () => {
  /** Positions 1–2 on the square (counted in band 2), 3–4 next to it (band 1). */
  const swap = (
    v: Partial<B> = {}, f: { weak?: number; strong?: number; weakType?: number; strongType?: number } = {},
    counts: [number, number] = [2, 2], slots = [3, 4, 5, 6],
  ) => {
    const r = setup();
    place(r.st, 0, 3, 23, 40, 20, { troops: f.weak ?? 100, quality: 2, utype: f.weakType ?? 0 });
    place(r.st, 0, 4, 24, 40, 20, { troops: 200, quality: 2, utype: 0 });
    place(r.st, 0, 5, 25, 41, 20, { troops: f.strong ?? 300, quality: 2, utype: f.strongType ?? 1 });
    place(r.st, 0, 6, 26, 41, 20, { troops: 400, quality: 2, utype: 2 });
    searchGives(slots.map((slot) => ({ slot, distance: 0 })));
    r.b.searchForUnits();
    r.st.poke(NA + 58, counts[0]);
    r.st.poke(NA + 55, counts[1]);
    Object.assign(r.b, { side: 0, turn: 5, near: 0, got: 0, wanted: 100, order: 1, nation: 9, key: 9, owns: 0 }, v);
    const log: string[] = [];
    vi.spyOn(force, 'keepUnitsOnObjective').mockImplementation(() => { log.push('keepUnitsOnObjective'); });
    swapForStronger(r.b);
    return { b: r.b, st: r.st, log };
  };

  it('the strongest next to the square takes the weakest\'s place; the weak unit is freed', () => {
    const { b, st, log } = swap();
    expect(log).toEqual(['keepUnitsOnObjective']);
    expect(obj(st, 5)).toEqual([40, 20, 9 + 32]);
    expect(obj(st, 3)).toEqual([41, 20, 27 + 160]);
    expect([b.got, b.order, b.nation, b.tallyBand, b.foundCount, b.tallySide, b.savedValue]).toEqual([75, 1, 9, 9, 75, 23, 25]);
    expect([b.nearestOrCount, b.ownOnSquare, b.unitsHere, b.tx, b.ty]).toEqual([0, 2, 1, 41, 20]);
  });

  it('no swap when the strongest is no stronger (equal), or there is none', () => {
    expect(obj(swap({}, { strong: 100 }).st, 5)).toEqual([255, 255, 0]);
    expect(obj(swap({}, { strong: 101, weak: 100 }).st, 5)).toEqual([255, 255, 0]);
    expect(obj(swap({}, { strong: 104 }).st, 5)).toEqual([40, 20, 41]);
    expect(obj(swap({}, { strongType: 6 }).st, 5)).toEqual([255, 255, 0]);
    expect(obj(swap({}, { strongType: 2 }).st, 5)).toEqual([255, 255, 0]);
  });

  it('the weakest is a foot unit, pegasus or griffon: a dragon, fleet, leader or wizard is not', () => {
    for (const t of [3, 4, 8]) expect(obj(swap({}, { weakType: t }).st, 3)).toEqual([41, 20, 187]);
    for (const t of [2, 5, 6, 7, 9]) {
      const r = swap({}, { weakType: t, weak: 20 });
      expect(obj(r.st, 3)).toEqual([255, 255, 0]);
      expect(obj(r.st, 4)).toEqual([41, 20, 187]);
    }
  });

  it('only after keepUnitsOnObjective, when near is 2 or less, got below wanted, and from turn 3', () => {
    expect(swap({ near: 3 }).log).toEqual(['keepUnitsOnObjective']);
    expect(obj(swap({ near: 3 }).st, 5)).toEqual([255, 255, 0]);
    expect(obj(swap({ near: 2 }).st, 5)).toEqual([40, 20, 41]);
    expect(obj(swap({ got: 100 }).st, 5)).toEqual([255, 255, 0]);
    expect(obj(swap({ got: 99 }).st, 5)).toEqual([40, 20, 41]);
    expect(obj(swap({ turn: 2 }).st, 5)).toEqual([255, 255, 0]);
    expect(obj(swap({ turn: 3 }).st, 5)).toEqual([40, 20, 41]);
  });

  it('none with fewer than 2 units, or none next to the square', () => {
    expect(obj(swap({}, {}, [2, 0]).st, 5)).toEqual([255, 255, 0]);
    expect(obj(swap({}, {}, [1, 0]).st, 5)).toEqual([255, 255, 0]);
    expect(obj(swap({}, {}, [0, 1]).st, 5)).toEqual([255, 255, 0]);
    expect(obj(swap({}, {}, [1, 1], [3, 5, 6]).st, 5)).toEqual([40, 20, 41]);
  });

  it('with none on the square the loop still runs once: the first found may be the weakest', () => {
    const { st } = swap({}, {}, [0, 2], [3, 5, 6]);
    expect(obj(st, 3)).toEqual([41, 20, 187]);
    expect(obj(st, 5)).toEqual([40, 20, 41]);
  });

  it('skips the page\'s 255s', () => {
    const { st } = swap({}, {}, [2, 2], [3]);
    expect(obj(st, 3)).toEqual([255, 255, 0]);
    const t = swap({}, {}, [2, 2], [3, 4, 5]);
    expect(obj(t.st, 5)).toEqual([40, 20, 41]);
  });

  it('the weakest is the lowest strength, the strongest the highest, the first found on a tie', () => {
    const r = swap({}, { weak: 300 });
    expect(obj(r.st, 4)).toEqual([41, 20, 187]);
    const s = swap({}, { weak: 200 });
    expect(obj(s.st, 3)).toEqual([41, 20, 187]);
    expect(obj(s.st, 4)).toEqual([255, 255, 0]);
  });
});

describe('Part 11: the swap (swapForStronger), its values', () => {
  const swap = (
    v: Partial<B> = {}, f: { weak?: number; strong?: number; weakType?: number; strongType?: number } = {},
    counts: [number, number] = [2, 2], slots = [3, 4, 5, 6], prepare?: (st: ReturnType<typeof setup>['st']) => void,
  ) => {
    const r = setup();
    place(r.st, 0, 3, 23, 40, 20, { troops: f.weak ?? 100, quality: 2, utype: f.weakType ?? 0 });
    place(r.st, 0, 4, 24, 40, 20, { troops: 200, quality: 2, utype: 0 });
    place(r.st, 0, 5, 25, 41, 20, { troops: f.strong ?? 300, quality: 2, utype: f.strongType ?? 1 });
    place(r.st, 0, 6, 26, 41, 20, { troops: 400, quality: 2, utype: 2 });
    searchGives(slots.map((slot) => ({ slot, distance: 0 })));
    r.b.searchForUnits();
    r.st.poke(NA + 58, counts[0]);
    r.st.poke(NA + 55, counts[1]);
    prepare?.(r.st);
    Object.assign(r.b, { side: 0, turn: 5, near: 0, got: 0, wanted: 100, order: 1, nation: 9, key: 9, owns: 0 }, v);
    vi.spyOn(force, 'keepUnitsOnObjective').mockImplementation(() => {});
    swapForStronger(r.b);
    return { b: r.b, st: r.st };
  };

  it('step 2: nearestOrCount 0, the Highlord tally (tallySide 0), workD and ownNextStrength the bands\' words', () => {
    const { b, st } = swap({ nearestOrCount: 9, tallySide: 1 }, {}, [2, 2], [3, 4, 5, 6], (s) => {
      setWord(s, NA + 56, 333);
      setWord(s, NA + 53, 222);
    });
    expect([b.nearestOrCount, b.workD, b.ownNextStrength]).toEqual([0, 333, 222]);
    expect(obj(st, 5)).toEqual([40, 20, 41]);
  });

  it('step 3: one unit next to the square and none on it returns there', () => {
    const { b } = swap({}, {}, [0, 1]);
    expect([b.ownOnSquare, b.unitsHere, b.tallyBand]).toEqual([0, 1, 1]);
  });

  it('step 5: no weakest, no swap, however strong the unit next to it', () => {
    // A leader on the square; a dragon of 60 next to it: strength 2,250.
    const { st, b } = swap({}, { weakType: 7, strongType: 5, strong: 60 }, [1, 1], [3, 5, 6]);
    expect(b.tallyBand).toBe(2048);
    expect(obj(st, 5)).toEqual([255, 255, 0]);
  });

  it("steps 4 and 6 skip the page's 255s, whatever the list's byte past it holds", () => {
    const { st, b } = swap({}, {}, [2, 2], [3], (s) => {
      putUnit(s, 27, { troops: 10, utype: 1 });
      s.poke(SL + 255, 27);
    });
    expect([b.tallyBand, b.tallySide, b.foundCount]).toEqual([25, 23, 0]);
    expect(obj(st, 3)).toEqual([255, 255, 0]);
  });

  it("for Whitestone: the units in Whitestone's list", () => {
    const { st } = swap({ side: 1 }, {}, [2, 2], [3, 4, 5, 6], (s) => {
      place(s, 1, 3, 123, 40, 20, { troops: 100, quality: 2 });
      place(s, 1, 4, 124, 40, 20, { troops: 200, quality: 2 });
      place(s, 1, 5, 125, 41, 20, { troops: 300, quality: 2, utype: 2 });
      place(s, 1, 6, 126, 41, 20, { troops: 300, quality: 2, utype: 1 });
      // Either side of the slots found: a weaker unit, a stronger one, never looked at.
      place(s, 1, 2, 122, 40, 20, { troops: 10, quality: 2 });
      place(s, 1, 7, 127, 41, 20, { troops: 500, quality: 2, utype: 1 });
    });
    expect(obj(st, 6)).toEqual([40, 20, 41]);
    expect(obj(st, 5)).toEqual([255, 255, 0]);
    expect(obj(st, 3)).toEqual([41, 20, 187]);
    for (const slot of [2, 4, 7]) expect(obj(st, slot)).toEqual([255, 255, 0]);
  });

  it('step 6: the first found on a tie; foundCount starts at 0', () => {
    const tie = swap({}, {}, [2, 2], [3, 4, 5, 6], (s) => place(s, 0, 6, 26, 41, 20, { troops: 300, quality: 2, utype: 1 }));
    expect(obj(tie.st, 5)).toEqual([40, 20, 41]);
    expect(obj(tie.st, 6)).toEqual([255, 255, 0]);
    expect(obj(swap({ foundCount: 9999 }).st, 5)).toEqual([40, 20, 41]);
  });

  it('step 7: a strongest of 1 beats a weakest of 0', () => {
    const { st, b } = swap({}, { weak: 0, strong: 5 });
    expect([b.tallyBand, b.foundCount]).toEqual([9, 1]);
    expect(obj(st, 5)).toEqual([40, 20, 41]);
  });

  it("step 8: the strong unit's own type and square; the weak unit's objective read back", () => {
    // The last unit looked at next to the square is a leader; the strong unit is at (41, 22).
    const { st, b } = swap({}, {}, [2, 2], [3, 4, 5, 6], (s) => {
      place(s, 0, 5, 25, 41, 22, { troops: 300, quality: 2, utype: 1 });
      place(s, 0, 6, 26, 41, 20, { troops: 1, quality: 2, utype: 7 });
    });
    expect(b.got).toBe(75);
    expect(obj(st, 3)).toEqual([41, 22, 187]);
    expect([b.slotOrder, b.slotNation]).toEqual([5, 27]);
  });
});

// ---- gatherForce ----

describe('Part 12: gathering the force (gatherForce)', () => {
  /** gatherForce with the search's hits given per pass and joinObjective watched. */
  const gather = (
    v: Partial<B>, passes: number[][], join: (b: B) => void = () => {}, prepare?: (r: ReturnType<typeof setup>) => void,
  ) => {
    const r = setup();
    prepare?.(r);
    const calls = searchGives(...passes.map((p) => p.map((slot) => ({ slot, distance: 0 }))));
    Object.assign(r.b, {
      mover: 0, enemy: 1, side: 0, key: 9, nation: 9, order: 1, ox: 40, oy: 20, near: 0, got: 0, wanted: 100,
      foot: 0, leaders: 0, cut: 0, hold: 0,
    }, v);
    const log: number[] = [];
    vi.spyOn(force, 'joinObjective').mockImplementation((b) => {
      log.push(b.slot);
      join(b);
    });
    const nordmaar = vi.spyOn(force, 'offerCavalryToNordmaar').mockImplementation(() => { log.push(-1); });
    gatherForce(r.b);
    return { log, b: r.b, calls, nordmaar };
  };

  it('a pass: the mover\'s units around the objective, from the enemy\'s side, each offered', () => {
    const { log, b, calls } = gather({}, [[1, 2, 3], [1, 2, 3, 4]]);
    expect(calls[0]).toMatchObject({ originSide: 1, targetSide: 0, x: 40, y: 20, range: 9 });
    expect(calls[1]).toMatchObject({ range: 21 });
    expect(calls).toHaveLength(2);
    expect(log).toEqual([1, 2, 3, 4]);
    expect([b.qx, b.qy, b.tx, b.ty, b.px, b.py, b.range, b.passCounter, b.nearestOrCount]).toEqual([40, 20, 40, 20, 40, 20, 32, 4, 4]);
  });

  it('for Whitestone: seer the Highlord, sought Whitestone', () => {
    const { calls } = gather({ mover: 1, enemy: 0, side: 1 }, [[]]);
    expect(calls[0]).toMatchObject({ originSide: 0, targetSide: 1 });
  });

  it('a second pass with no more units still offers once: slot 255', () => {
    const { log } = gather({}, [[1, 2], [1, 2]]);
    expect(log).toEqual([1, 2, 255]);
  });

  it('stops after the first pass once got reaches wanted', () => {
    const { log, calls } = gather({}, [[1, 2, 3]], (b) => { b.got += 50; });
    expect(log).toEqual([1, 2, 3]);
    expect(calls).toHaveLength(1);
  });

  it('cut: range 4, then 16, and it stops after a pass that finds any', () => {
    const one = gather({ cut: 4 }, [[1], [1, 2]]);
    expect(one.calls).toHaveLength(1);
    expect(one.calls[0]).toMatchObject({ range: 5 });
    const two = gather({ cut: 4 }, [[], [1, 2]]);
    expect(two.calls.map((c) => c.range)).toEqual([5, 17]);
    expect(two.log).toEqual([1, 2]);
  });

  it('no units at all: two passes, nothing offered', () => {
    const { log, calls, b } = gather({}, [[]]);
    expect([log, calls.length, b.range]).toEqual([[], 2, 32]);
  });

  it('Kothas and Mithas: one pass only', () => {
    for (const key of [8, 11]) expect(gather({ key }, [[1]]).calls).toHaveLength(1);
    expect(gather({ key: 10 }, [[1]]).calls).toHaveLength(2);
  });

  it('Neraka wants 75 more when Zhakar is allied to Whitestone', () => {
    const zhakar = (status: number, order: number) =>
      gather({ order, wanted: 100 }, [[]], () => {}, (r) => setStatus(r.st, 24, status)).b.wanted;
    expect(zhakar(1, 0)).toBe(175);
    expect(zhakar(2, 0)).toBe(100);
    expect(zhakar(1, 1)).toBe(100);
  });

  it('Nordmaar: the cavalry offered first, unless an own nation\'s', () => {
    expect(gather({ key: 13, order: 3 }, [[1]]).log).toEqual([-1, 1, -1, 255]);
    expect(gather({ key: 13, order: 1 }, [[1]]).log).toEqual([1, 255]);
    expect(gather({ key: 12, order: 3 }, [[1]]).log).toEqual([1, 255]);
    expect(gather({ key: 13, order: 3 }, [[]]).log).toEqual([]);
  });

  it('enough foot units: once got reaches wanted, more than workA + workB − (got > wanted when near > 2)', () => {
    // Order 1, near 0: workA 2, workB 0: the third foot unit ends it, and got becomes wanted.
    const foot = gather({}, [[1, 2, 3, 4, 5]], (b) => { b.got += 100; b.foot += 1; });
    expect(foot.log).toEqual([1, 2, 3]);
    expect([foot.b.got, foot.b.loopIndex]).toEqual([100, 256]);
    // Near 3: workA 1, and got above wanted counts: the second foot unit ends it.
    expect(gather({ near: 3 }, [[1, 2, 3, 4, 5]], (b) => { b.got += 101; b.foot += 1; }).log).toEqual([1]);
    // Near 3 with got equal: the second still (workA 1).
    expect(gather({ near: 3 }, [[1, 2, 3, 4, 5]], (b) => { b.got = 100; b.foot += 1; }).log).toEqual([1, 2]);
    // Near 2: got above wanted does not count.
    expect(gather({ near: 2 }, [[1, 2, 3, 4, 5]], (b) => { b.got += 101; b.foot += 1; }).log).toEqual([1, 2, 3]);
    // Below wanted, no end.
    expect(gather({}, [[1, 2, 3, 4]], (b) => { b.foot += 1; }).log).toEqual([1, 2, 3, 4, 255]);
  });

  it('an attack also needs leaders: more than workB + 1 + workD', () => {
    // Order 3, near 0, wanted 100: workA = 1 + 1 + 2 = 4, workD = 2: the fifth foot unit with
    // four leaders.
    const attack = (leaders: number) =>
      gather({ order: 3 }, [[1, 2, 3, 4, 5, 6, 7]], (b) => { b.got += 100; b.foot += 1; b.leaders = leaders; }).log;
    expect(attack(4)).toEqual([1, 2, 3, 4, 5]);
    expect(attack(3)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it('two foot units end it for Kothas, Mithas, Sanction or a held key square', () => {
    for (const v of [{ key: 8 }, { key: 11 }, { key: 17 }, { hold: 1 }]) {
      const g = gather(v, [[1, 2, 3, 4]], (b) => { b.foot += 1; });
      expect(g.log).toEqual([1, 2]);
      expect(g.b.got).toBe(100);
    }
    expect(gather({ key: 12 }, [[1, 2, 3, 4]], (b) => { b.foot += 1; }).log).toEqual([1, 2, 3, 4, 255]);
    expect(gather({ key: 17, foot: 1 }, [[1, 2, 3, 4]], (b) => { b.foot += 2; }).log).toEqual([1, 2, 3, 4, 255]);
  });

  it('sets passCounter and side afresh', () => {
    expect(gather({ passCounter: 3 }, [[1, 2], [1, 2, 3]]).log).toEqual([1, 2, 3]);
    const r = gather({ side: 1 }, [[1]], (b) => { b.got += 100; b.foot += 9; }, (s) => {
      place(s.st, 0, 1, 21, 40, 20, {});
      place(s.st, 1, 1, 121, 40, 20, {});
    });
    expect(r.b.unit).toBe(21);
  });

  it("for Whitestone, the units in Whitestone's list", () => {
    const r = gather({ mover: 1, enemy: 0, side: 1 }, [[1]], (b) => { b.got += 100; b.foot += 9; }, (s) => {
      place(s.st, 0, 1, 21, 40, 20, {});
      place(s.st, 1, 1, 121, 40, 20, {});
    });
    expect(r.b.unit).toBe(121);
  });

  it('two foot units leave loopIndex at 256', () => {
    expect(gather({ key: 8 }, [[1, 2, 3, 4]], (b) => { b.foot += 1; }).b.loopIndex).toBe(256);
  });

  it("offers the units in side's list", () => {
    const r = gather({}, [[1]], (b) => { b.got += 100; b.foot += 9; }, (s) => {
      place(s.st, 0, 1, 21, 40, 20, {});
      place(s.st, 1, 1, 121, 40, 20, {});
    });
    expect(r.b.unit).toBe(21);
  });
});

// ---- offerCavalryToNordmaar and offerUnitsInRange ----

describe("Part 12: the Highlord's cavalry offered to Nordmaar (offerCavalryToNordmaar, offerUnitsInRange)", () => {
  it('runs offerUnitsInRange for the pairs (27, 28), (177, 178) and (182, 184)', () => {
    const r = setup();
    const pairs: number[][] = [];
    vi.spyOn(force, 'offerUnitsInRange').mockImplementation((b) => { pairs.push([b.workA, b.workB]); });
    offerCavalryToNordmaar(r.b);
    expect(pairs).toEqual([[27, 28], [177, 178], [182, 184]]);
  });

  const offered = (setWorkB: number | undefined, f: Parameters<typeof putUnit>[2] = { troops: 10 }) => {
    const r = setup();
    for (let u = 27; u <= 40; u++) place(r.st, 0, u - 20, u, 10, 10, f);
    const log: number[] = [];
    vi.spyOn(force, 'joinObjective').mockImplementation((b) => {
      log.push(b.unit);
      if (setWorkB !== undefined) b.workB = setWorkB;
    });
    Object.assign(r.b, { workA: 27, workB: 28 });
    offerUnitsInRange(r.b);
    return { log, b: r.b };
  };

  it('31(c): each pair runs to its FOR limit whatever the pass writes to workB', () => {
    for (const w of [undefined, 0, 1, 30, 255]) {
      const { log, b } = offered(w);
      expect(log).toEqual([27, 28]);
      expect([b.unit, b.slot]).toEqual([29, 8]);
    }
  });

  it('the loop starts at workA, whatever unit was left before', () => {
    const r = setup();
    for (let u = 27; u <= 28; u++) putUnit(r.st, u, { troops: 10 });
    const log: number[] = [];
    vi.spyOn(force, 'joinObjective').mockImplementation((b) => { log.push(b.unit); });
    Object.assign(r.b, { workA: 27, workB: 28, unit: 100 });
    offerUnitsInRange(r.b);
    expect(log).toEqual([27, 28]);
  });

  it('31(c): the pairs run seven passes in all (27-28, 177-178, 182-184), workB overwritten each time', () => {
    const r = setup();
    for (const u of [27, 28, 177, 178, 182, 183, 184]) putUnit(r.st, u, { troops: 10 });
    const log: number[] = [];
    vi.spyOn(force, 'joinObjective').mockImplementation((b) => { log.push(b.unit); b.workB = 1; });
    offerCavalryToNordmaar(r.b);
    expect(log).toEqual([27, 28, 177, 178, 182, 183, 184]);
    expect(r.b.unit).toBe(185);
  });

  it('a unit of 256 troops or more leaves workB at 1: the pair still runs to its end', () => {
    expect(offered(undefined, { troops: 300 }).log).toEqual([27, 28]);
  });

  it("only the Highlord's units with troops", () => {
    expect(offered(30, { troops: 10, owner: 1 }).log).toEqual([]);
    expect(offered(30, { troops: 0 }).log).toEqual([]);
    expect(offered(30, { troops: 1 }).log).toEqual([27, 28]);
  });

  it('a carried unit is offered with slot 255', () => {
    const r = setup();
    putUnit(r.st, 27, { troops: 10, carrying: 1 });
    const log: number[] = [];
    vi.spyOn(force, 'joinObjective').mockImplementation((b) => { log.push(b.slot); });
    Object.assign(r.b, { workA: 27, workB: 28 });
    offerUnitsInRange(r.b);
    expect(log).toEqual([255]);
  });
});

// ---- joinObjective ----

describe('Part 13: a unit joins (joinObjective)', () => {
  /** Unit 25 (infantry, 100 troops, quality 2, of nation 12) in slot 5 at (41, 20). */
  const join = (
    v: Partial<B> = {}, f: Parameters<typeof putUnit>[2] = {}, at: [number, number] = [41, 20],
    prepare?: (r: ReturnType<typeof setup>) => void,
  ) => {
    const r = setup();
    place(r.st, 0, 5, 25, at[0], at[1], { troops: 100, quality: 2, nation: 12, ...f });
    prepare?.(r);
    Object.assign(r.b, {
      side: 0, slot: 5, unit: 25, key: 9, nation: 9, order: 1, ox: 40, oy: 20, tx: 40, ty: 20, near: 0, got: 0,
      wanted: 100, foot: 0, leaders: 0, cut: 0,
    }, v);
    joinObjective(r.b);
    return { b: r.b, st: r.st, joined: r.st.peek(TGX + 5) !== 255 };
  };

  it('a free foot unit joins: the objective, foot + 1, got + its strength', () => {
    const { b, st } = join();
    expect(obj(st, 5)).toEqual([40, 20, 9 + 32]);
    expect([b.foot, b.leaders, b.got, b.tx, b.unitsHere]).toEqual([1, 0, 25, 40, 40]);
  });

  it('step 1: not a unit with a target', () => {
    expect(join({}, {}, [41, 20], (r) => r.st.poke(TGX + 5, 254)).b.foot).toBe(0);
  });

  it('step 2: not a dragon, citadel, wizard or fleet', () => {
    for (const utype of [2, 5, 6, 9]) expect(join({}, { utype }).joined).toBe(false);
    for (const utype of [0, 1, 3, 4, 7, 8]) expect(join({}, { utype }).joined).toBe(true);
  });

  it('step 3: not Kaolyn, Lemish or Throtyl going east of 34', () => {
    for (const nation of [5, 9, 22]) {
      expect(join({ tx: 35 }, { nation }).joined).toBe(false);
      expect(join({ tx: 34, ox: 34 }, { nation }, [35, 20]).joined).toBe(true);
    }
    expect(join({ tx: 35 }, { nation: 6 }).joined).toBe(true);
  });

  it('step 4: once got reaches wanted, no more foot units than workA + workB − (got > wanted)', () => {
    expect(join({ got: 100, foot: 2 }).joined).toBe(true);
    expect(join({ got: 100, foot: 3 }).joined).toBe(false);
    expect(join({ got: 101, foot: 1 }).joined).toBe(true);
    expect(join({ got: 101, foot: 2 }).joined).toBe(false);
    expect(join({ got: 99, foot: 9 }).joined).toBe(true);
    expect(join({ got: 100, foot: 3, order: 0 }).joined).toBe(true);
    expect(join({ got: 100, foot: 4, order: 0 }).joined).toBe(false);
    expect(join({ got: 100, foot: 3 }, { utype: 7 }).joined).toBe(true);
    expect(join({ got: 100, foot: 3 }, { utype: 3 }).joined).toBe(true);
  });

  it('step 4: and no more leaders than workB + 1 + workD', () => {
    // Order 1, near 0: workB 0, workA 2, workD 1.
    expect(join({ got: 100, leaders: 2 }, { utype: 7 }).joined).toBe(true);
    expect(join({ got: 100, leaders: 3 }, { utype: 7 }).joined).toBe(false);
    expect(join({ got: 100, leaders: 3 }, { utype: 0 }).joined).toBe(true);
    expect(join({ got: 99, leaders: 9 }, { utype: 7 }).joined).toBe(true);
  });

  it('step 6: not a weak unit: below 50, 50 + (50 − 4 × quality) for an attack, never during the gathering', () => {
    expect(join({}, { troops: 49 }).joined).toBe(false);
    expect(join({}, { troops: 50 }).joined).toBe(true);
    expect(join({ order: 3 }, { troops: 91 }).joined).toBe(false);
    expect(join({ order: 3 }, { troops: 92 }).joined).toBe(true);
    expect(join({ cut: 4 }, { troops: 0 }).joined).toBe(true);
    expect(join({ cut: 1 }, { troops: 29 }).joined).toBe(false);
    expect(join({ cut: 1 }, { troops: 30 }).joined).toBe(true);
    for (const utype of [1, 3, 4, 8]) expect(join({}, { troops: 49, utype }).joined).toBe(false);
    expect(join({}, { troops: 0, utype: 7 }).joined).toBe(true);
  });

  it('step 8: not from the far east more than 2 away, nor from the north-west more than 4 away', () => {
    expect(join({ ox: 60, tx: 60 }, {}, [63, 20]).joined).toBe(false);
    expect(join({ ox: 61, tx: 61 }, {}, [63, 20]).joined).toBe(true);
    expect(join({ ox: 59, tx: 59 }, {}, [62, 20]).joined).toBe(true);
    expect(join({ ox: 14, oy: 20, tx: 14 }, {}, [19, 20]).joined).toBe(false);
    expect(join({ ox: 15, oy: 20, tx: 15 }, {}, [19, 20]).joined).toBe(true);
    expect(join({ ox: 15, oy: 20, tx: 15 }, {}, [20, 20]).joined).toBe(true);
    expect(join({ ox: 14, oy: 28, tx: 14 }, {}, [19, 28]).joined).toBe(true);
    expect(join({ ox: 14, oy: 27, tx: 14 }, {}, [19, 27]).joined).toBe(false);
  });

  it('a unit turned away at step 8 has had its fatigue, ordinal and objective read', () => {
    const r = join({ ox: 60, tx: 60 }, { fatigue: 3, ordinal: 4 }, [63, 20], (s) => s.st.poke(OBJ + 5, 219));
    expect(r.joined).toBe(false);
    expect([r.b.fatigue, r.b.ordinal, r.b.slotOrder, r.b.slotNation]).toEqual([3, 4, 6, 27]);
  });

  it("step 9: not from south of row 39 to Silvanesti's capital", () => {
    expect(join({ ox: 48, oy: 38, tx: 48, ty: 38 }, {}, [48, 40]).joined).toBe(false);
    expect(join({ ox: 48, oy: 38, tx: 48, ty: 38 }, {}, [48, 39]).joined).toBe(true);
    expect(join({ ox: 49, oy: 38, tx: 49, ty: 38 }, {}, [49, 40]).joined).toBe(true);
    expect(join({ ox: 48, oy: 37, tx: 48, ty: 37 }, {}, [48, 40]).joined).toBe(true);
  });

  it('step 10: more than 2 away, not from a port city, dwarven fort or fortified city', () => {
    const fromTerrain = (terrain: number, d: number) => join({}, {}, [40 + d, 20], (r) => {
      r.st.poke(MAP + 20 * 70 + 40 + d, 5);
      r.st.poke(TU + 94 + 5, terrain);
    });
    for (const t of [9, 15, 18]) {
      expect(fromTerrain(t, 3).joined).toBe(false);
      expect(fromTerrain(t, 2).joined).toBe(true);
    }
    const ok = fromTerrain(10, 3);
    expect([ok.joined, ok.b.qx, ok.b.qy, ok.b.terrain]).toEqual([true, 43, 20, 10]);
  });

  it('step 11: no Blode unit for an attack but on Zhakar or Silvanesti', () => {
    expect(join({ order: 3 }, { nation: 0, troops: 200 }).joined).toBe(false);
    expect(join({ order: 3, key: 24 }, { nation: 0, troops: 200 }).joined).toBe(true);
    expect(join({ order: 3, key: 18 }, { nation: 0, troops: 200 }).joined).toBe(true);
    expect(join({ order: 1 }, { nation: 0 }).joined).toBe(true);
    // Step 11 reads the unit's nation again: workB is its byte without bit 7.
    const blode = join({ order: 3 }, { nation: 32, troops: 200 });
    expect([blode.joined, blode.b.workB, blode.b.unitNation]).toEqual([false, 32, 0]);
  });

  it('step 12: (38, 48) becomes (37, 48) for foot units and the rest of type below 2 or above 6', () => {
    const at = (utype: number) => join({ ox: 38, oy: 48, tx: 38, ty: 48 }, { utype }, [38, 47]).st.peek(TGX + 5);
    expect([at(0), at(1), at(3), at(4), at(7), at(8)]).toEqual([37, 37, 38, 38, 37, 37]);
    const r = join({ ox: 38, oy: 48, tx: 38, ty: 48 }, {}, [38, 47]);
    expect([r.b.tx, r.b.unitsHere]).toEqual([38, 38]);
    expect(join({ ox: 38, oy: 47, tx: 38, ty: 47 }, {}, [38, 46]).st.peek(TGX + 5)).toBe(38);
    expect(join({ ox: 39, oy: 48, tx: 39, ty: 48 }, {}, [39, 47]).st.peek(TGX + 5)).toBe(39);
  });

  it('step 13: foot and leaders counted', () => {
    expect([join({}, { utype: 8 }).b.foot, join({}, { utype: 7 }).b.leaders, join({}, { utype: 3 }).b.foot]).toEqual([1, 1, 0]);
    expect(join({ foot: 4 }, { utype: 1 }).b.foot).toBe(5);
  });

  it('a phantom slot 255: joins if the byte TGX + 255 is 255', () => {
    const r = setup();
    putUnit(r.st, 0, { troops: 100, quality: 2 });
    r.st.poke(UD + 4 * 255, 40);
    r.st.poke(UD + 4 * 255 + 1, 20);
    Object.assign(r.b, {
      side: 0, slot: 255, unit: 0, key: 9, nation: 9, order: 1, ox: 40, oy: 20, tx: 40, ty: 20, got: 0, wanted: 100,
    });
    joinObjective(r.b);
    expect([r.st.peek(TGX + 255), r.st.peek(TGY + 255), r.st.peek(OBJ + 255)]).toEqual([40, 20, 41]);
  });
});

// ---- workOutForceSize ----

describe('Part 13: how many units are enough (workOutForceSize)', () => {
  const size = (v: Partial<B>) => {
    const { b } = setup();
    Object.assign(b, { order: 1, near: 0, wanted: 100, key: 9 }, v);
    workOutForceSize(b);
    return [b.workB, b.workA, b.workD];
  };

  it('defend: 1 + (near < 3); Neraka one leader more', () => {
    expect(size({})).toEqual([0, 2, 1]);
    expect(size({ near: 2 })).toEqual([0, 2, 1]);
    expect(size({ near: 3 })).toEqual([0, 1, 0]);
    expect(size({ order: 0 })).toEqual([1, 2, 1]);
  });

  it('an attack: + 2 + INT(wanted / 140)', () => {
    expect(size({ order: 3, wanted: 139 })).toEqual([0, 4, 2]);
    expect(size({ order: 3, wanted: 140 })).toEqual([0, 5, 3]);
    expect(size({ order: 3, wanted: 1120, near: 3 })).toEqual([0, 11, 7]);
  });

  it('the FAC: workA 10 gives workD 6', () => {
    expect(size({ order: 3, wanted: 840 })).toEqual([0, 10, 6]);
  });

  it('Silvanesti: workA 4, after workD', () => {
    expect(size({ key: 18, order: 3, wanted: 840 })).toEqual([0, 4, 6]);
    expect(size({ key: 18 })).toEqual([0, 4, 1]);
  });
});
