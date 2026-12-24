// Module B's small routines, checked against docs/rules/objectives.md: B's DATA (and the disk's),
// the pages object and its stale reader, the loop rule, Part 2 (the unit's fields, a slot's square,
// a nation's status, a slot's objective, a capital, a gathering point, assign with slot 255),
// Part 3 (workOutStrength with its FAC cases, the tallies, the classes), Part 4 (the search's parameters
// and pages, a square's units with its 11 and its twelfth read, the terrain, the distance, the
// direction, the step with each edge, the regions at each boundary) and the low byte rule.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { compiledData } from '../../original/compiled';
import { loadOriginalDisks } from '../../test-support/originals';
import { mapRoutines } from '../map/routines';
import { B } from './routines';
import { BValues } from './values';
import {
  DT, ITEMS, MAP, NA, OBJ, TGX, TGY, TU, U, UD, UN, fakeSearch, place, putSlot, putUnit, searchGives, setStatus, setup,
  setWord,
} from './fixture';

afterEach(() => {
  vi.restoreAllMocks();
});

const disks = loadOriginalDisks();

describe("B's DATA", () => {
  it('has 245 texts, the last empty', () => {
    expect(ITEMS).toHaveLength(245);
    expect(ITEMS[244]).toBe('');
  });

  it.skipIf(!disks)("the disk's file B has the doc's DATA", () => {
    expect(compiledData(disks!.gameBack.file('B'))).toEqual(ITEMS);
  });

  it('is read in order, as numbers', () => {
    const { b } = setup();
    expect(b.readData()).toBe(39);
    expect(b.readData()).toBe(30);
    expect(b.readData()).toBe(21);
  });

  it('needs B\'s file', () => {
    const { ctx } = setup();
    ctx.files = undefined;
    expect(() => new B(ctx)).toThrow();
  });
});

describe('the pages object', () => {
  it('is made with ctx.strayRead as its stale reader', () => {
    const stray = vi.fn(() => 77);
    const { b } = setup({ strayRead: stray });
    expect(b.page(2304)).toBe(77);
    expect(stray).toHaveBeenCalledWith(2304);
  });

  it('reads 0 before a fill without a stray reader', () => {
    const { b } = setup();
    expect(b.page(2304)).toBe(0);
  });
});

describe('How the parts are written: a loop', () => {
  it('runs its body at least once, and leaves its variable past the limit', () => {
    const { b } = setup();
    const seen: number[] = [];
    b.forLoop('loopIndex', 3, 1, () => {
      seen.push(b.loopIndex);
    });
    expect(seen).toEqual([3]);
    expect(b.loopIndex).toBe(4);
  });

  it('works out its limit once, and a body setting its variable ends it at the check', () => {
    const { b } = setup();
    const seen: number[] = [];
    let limit = 5;
    b.forLoop('loopIndex', 0, limit, () => {
      seen.push(b.loopIndex);
      limit = 1;
      if (b.loopIndex === 2) b.loopIndex = 9;
    });
    expect(seen).toEqual([0, 1, 2]);
    expect(b.loopIndex).toBe(10);
  });

  it('a loop inside a loop runs fully on each pass of the outer one', () => {
    const { b } = setup();
    const seen: number[][] = [];
    b.forLoop('unit', 0, 1, () => {
      b.forLoop('loopIndex', 5, 6, () => {
        seen.push([b.unit, b.loopIndex]);
      });
    });
    expect(seen).toEqual([[0, 5], [0, 6], [1, 5], [1, 6]]);
    expect(b.unit).toBe(2);
    expect(b.loopIndex).toBe(7);
  });
});

describe('Part 2: reading units, slots and nations', () => {
  it('readTroops: the troops, the quality and the item', () => {
    const { b, st } = setup();
    putUnit(st, 40, { troops: 300, quality: 3, item: 7 });
    b.unit = 40;
    b.readTroops();
    expect([b.workA, b.workB, b.str, b.workC, b.quality, b.item]).toEqual([180, 1, 300, 52, 3, 7]);
  });

  it('readTroops: a unit number of 255 reads the next array\'s first byte', () => {
    const { b, st } = setup();
    st.poke(U(0) + 255, 9);
    st.poke(U(1) + 255, 30);
    b.unit = 255;
    b.readTroops();
    expect([b.str, b.quality]).toEqual([9, 2]);
  });

  it('readUnitNation: carrying and the nation', () => {
    const { b, st } = setup();
    st.poke(U(3) + 41, 128 + 64 + 13);
    b.unit = 41;
    b.readUnitNation();
    expect([b.workA, b.carrying, b.workB, b.unitNation]).toEqual([205, 1, 77, 13]);
  });

  it('readFatigue: fatigue and ordinal', () => {
    const { b, st } = setup();
    st.poke(U(5) + 3, 47);
    b.unit = 3;
    b.readFatigue();
    expect([b.workA, b.fatigue, b.ordinal]).toEqual([47, 4, 7]);
  });

  it('readUnitType: type and owner', () => {
    const { b, st } = setup();
    st.poke(U(6) + 3, 16);
    b.unit = 3;
    b.readUnitType();
    expect([b.workA, b.utype, b.owner]).toEqual([16, 5, 1]);
  });

  it("readSlotSquare: a slot's square in side's list", () => {
    const { b, st } = setup();
    st.poke(UD + 4 * 187, 12);
    st.poke(UD + 4 * 187 + 1, 34);
    b.slot = 7;
    b.side = 1;
    b.readSlotSquare();
    expect([b.slotEntry, b.px, b.py]).toEqual([187, 12, 34]);
  });

  it("readNationStatus: a nation's status and its low part", () => {
    const { b, st } = setup();
    setStatus(st, 9, 1, 7);
    b.unitNation = 9;
    b.readNationStatus();
    expect([b.workA, b.status, b.low]).toEqual([57, 1, 7]);
  });

  it("readSlotObjective: a slot's objective, split", () => {
    const { b, st } = setup();
    st.poke(OBJ + 6, 3 * 32 + 12);
    b.slot = 6;
    b.readSlotObjective();
    expect([b.workA, b.slotOrder, b.slotNation]).toEqual([108, 3, 12]);
  });

  it('readCapital and readGatheringPoint: a capital and a gathering point', () => {
    const { b, st } = setup();
    st.poke(NA + 24, 41);
    st.poke(NA + 25, 21);
    st.poke(NA + 80 + 10, 47);
    st.poke(NA + 81 + 10, 41);
    b.nation = 12;
    b.readCapital();
    expect([b.ox, b.oy]).toEqual([41, 21]);
    b.key = 5;
    b.readGatheringPoint();
    expect([b.ox, b.oy]).toEqual([47, 41]);
  });

  it('assign: the target and the objective', () => {
    const { b, st } = setup();
    Object.assign(b, { slot: 4, tx: 10, ty: 11, nation: 13, order: 3 });
    b.assign();
    expect([st.peek(TGX + 4), st.peek(TGY + 4), st.peek(OBJ + 4)]).toEqual([10, 11, 13 + 96]);
  });

  it('assign: slot 255 writes the phantom bytes', () => {
    const { b, st } = setup();
    Object.assign(b, { slot: 255, tx: 1, ty: 2, nation: 27, order: 5 });
    b.assign();
    expect([st.peek(TGX + 255), st.peek(TGY + 255), st.peek(OBJ + 255)]).toEqual([1, 2, 187]);
  });
});

describe("Part 3: a unit's strength (workOutStrength)", () => {
  const strength = (f: Parameters<typeof putUnit>[2], opening = 0) => {
    const { b, st } = setup();
    putUnit(st, 5, f);
    b.unit = 5;
    b.opening = opening;
    b.readTroops();
    b.readUnitType();
    b.workOutStrength();
    return b;
  };

  it('a citadel keeps its troops, and nothing else is set', () => {
    const b = strength({ troops: 123, utype: 6, fatigue: 9 });
    expect(b.str).toBe(123);
    expect(b.fatigue).toBe(0);
  });

  it('the FAC: 200 troops of quality 3, fatigue 0, give 54, not 55', () => {
    expect(strength({ troops: 200, quality: 3 }).str).toBe(54);
  });

  it('the FAC: 100 troops of quality 0, fatigue 0, give 19', () => {
    expect(strength({ troops: 100 }).str).toBe(19);
  });

  it('fatigue takes away: quality 2, fatigue 20, 100 troops give 19; fatigue 0, 25', () => {
    expect(strength({ troops: 100, quality: 2, fatigue: 20 }).str).toBe(19);
    const b = strength({ troops: 100, quality: 2 });
    expect([b.str, b.fatigue, b.workB]).toEqual([25, 0, 1]);
  });

  it('a dragon counts 300 times while opening, 150 after', () => {
    const a = strength({ troops: 4, quality: 2, utype: 5 }, 1);
    expect([a.str, a.workB]).toEqual([300, 300]);
    const c = strength({ troops: 4, quality: 2, utype: 5 }, 0);
    expect([c.str, c.workB]).toEqual([150, 150]);
  });

  it('a wizard is 700 while opening, 350 after; a leader 50', () => {
    expect(strength({ troops: 3, quality: 2, utype: 9 }, 1).str).toBe(175);
    expect(strength({ troops: 3, quality: 2, utype: 9 }, 0).str).toBe(87);
    expect(strength({ troops: 3, quality: 2, utype: 7 }, 1).str).toBe(12);
    expect(strength({ troops: 3, quality: 2, utype: 7 }, 0).str).toBe(12);
  });

  it('other types count their troops: cavalry, griffon and Draconian, and a fleet, while opening', () => {
    expect(strength({ troops: 8, quality: 2, utype: 1 }, 1).str).toBe(2);
    expect(strength({ troops: 8, quality: 2, utype: 4 }, 1).str).toBe(2);
    expect(strength({ troops: 8, quality: 2, utype: 8 }, 1).str).toBe(2);
    expect(strength({ troops: 8, quality: 2, utype: 2 }, 1).str).toBe(2);
  });
});

describe('Part 3: the tallies and the classes', () => {
  it('readTally reads tally side tallySide, band tallyBand', () => {
    const { b, st } = setup();
    setWord(st, NA + 50 + 9 + 6, 700);
    st.poke(NA + 67, 5);
    b.tallySide = 1;
    b.tallyBand = 2;
    b.readTally();
    expect([b.savedValue, b.bandStrength, b.workB]).toEqual([NA + 65, 700, 5]);
  });

  it("readClassTotal reads class workA's word", () => {
    const { b, st } = setup();
    setWord(st, NA + 74, 513);
    b.workA = 3;
    b.readClassTotal();
    expect(b.workB).toBe(513);
  });
});

describe('Part 4: the search (searchForUnits)', () => {
  it('passes the eleven parameters and fills the pages', () => {
    const calls = searchGives([{ slot: 7, distance: 0 }, { slot: 3, distance: 2 }]);
    const { b } = setup();
    Object.assign(b, { seer: 1, sought: 0, px: 20, py: 21, range: 4 });
    b.searchForUnits();
    expect(calls).toEqual([{
      originSlot: 255, originSide: 1, targetSide: 0, x: 20, y: 21, budget: 255, facing: 0, arcTest: 128, range: 5,
      defaultHeight: 5, stopAtFirst: 0,
    }]);
    expect([b.page(2304), b.page(2305), b.page(2306), b.page(2307)]).toEqual([2, 7, 3, 255]);
    expect([b.page(2433), b.page(2434), b.page(2435)]).toEqual([0, 2, 255]);
  });

  it('sets no B value', () => {
    searchGives([]);
    const { b } = setup();
    const before = { ...b };
    b.searchForUnits();
    expect({ ...b }).toEqual(before);
  });

  it('uses the state block and the tables of the context', () => {
    const spy = vi.spyOn(mapRoutines, 'searchUnits').mockReturnValue([]);
    const { b, ctx } = setup();
    b.searchForUnits();
    expect(spy.mock.calls[0]![0]).toBe(ctx.state);
    expect(spy.mock.calls[0]![1]).toBe(ctx.tables);
  });

  it('the fake search finds by distance (the fixture)', () => {
    fakeSearch();
    const { b, st } = setup();
    place(st, 0, 3, 50, 10, 10, {});
    place(st, 0, 4, 51, 12, 10, {});
    place(st, 0, 5, 52, 15, 10, {});
    Object.assign(b, { seer: 1, sought: 0, px: 10, py: 10, range: 2 });
    b.searchForUnits();
    expect([b.page(2304), b.page(2305), b.page(2306)]).toEqual([2, 3, 4]);
  });
});

describe("Part 4: a square's units (listUnitsInSquare)", () => {
  it('pokes UN on with the slots, counts them, and gives the first side', () => {
    const { b, st } = setup();
    place(st, 1, 9, 120, 30, 30, {});
    place(st, 0, 4, 50, 30, 30, {});
    place(st, 0, 6, 51, 30, 30, {});
    st.poke(UN + 3, 99);
    Object.assign(b, { qx: 30, qy: 30 });
    b.listUnitsInSquare();
    expect([st.peek(UN), st.peek(UN + 1), st.peek(UN + 2), st.peek(UN + 3)]).toEqual([4, 6, 9, 99]);
    expect([b.unitsHere, b.workA, b.foundCount]).toEqual([3, 255, 0]);
  });

  it("gives 255 for an empty square, and side 1 when Whitestone's unit is alone", () => {
    const { b, st } = setup();
    Object.assign(b, { qx: 30, qy: 30 });
    b.listUnitsInSquare();
    expect([b.unitsHere, b.foundCount]).toEqual([0, 255]);
    place(st, 1, 2, 120, 30, 30, {});
    b.listUnitsInSquare();
    expect([b.unitsHere, b.foundCount, st.peek(UN)]).toEqual([1, 1, 2]);
  });

  it('lists at most 11 and leaves workA as the twelfth slot', () => {
    const { b, st } = setup();
    for (let i = 0; i < 12; i++) place(st, 0, 10 + i, 60 + i, 5, 5, {});
    st.poke(UN + 11, 99);
    Object.assign(b, { qx: 5, qy: 5 });
    b.listUnitsInSquare();
    expect(b.unitsHere).toBe(11);
    expect(b.workA).toBe(21);
    expect(st.peek(UN + 10)).toBe(20);
    expect(st.peek(UN + 11)).toBe(99);
  });

  it("reads the first page directly, never through the stale reader", () => {
    const stray = vi.fn(() => 5);
    const { b } = setup({ strayRead: stray });
    Object.assign(b, { qx: 30, qy: 30 });
    b.listUnitsInSquare();
    expect(stray).not.toHaveBeenCalled();
    expect(b.foundCount).toBe(255);
  });

  it('uses the state block and the tables of the context', () => {
    const spy = vi.spyOn(mapRoutines, 'unitsInSquare');
    const { b, ctx } = setup();
    Object.assign(b, { qx: 3, qy: 4 });
    b.listUnitsInSquare();
    expect(spy).toHaveBeenCalledWith(ctx.state, ctx.tables, 3, 4);
  });
});

describe("Part 4: a square's terrain (readTerrain)", () => {
  it('reads the tile code (bit 7 off) and its terrain', () => {
    const { b, st } = setup();
    st.poke(MAP + 7 * 70 + 9, 128 + 23);
    st.poke(TU + 94 + 23, 11);
    Object.assign(b, { qx: 9, qy: 7 });
    b.readTerrain();
    expect([b.tile, b.workB, b.terrain]).toEqual([23, 23, 11]);
  });
});

describe('Part 4: the distance (measureDistance) and a direction (findDirection)', () => {
  it('measureDistance: the larger of the two', () => {
    const { b } = setup();
    Object.assign(b, { px: 10, py: 5, ox: 13, oy: 1 });
    b.measureDistance();
    expect([b.workA, b.workB, b.d]).toEqual([3, 4, 4]);
    Object.assign(b, { px: 20, py: 5, ox: 13, oy: 6 });
    b.measureDistance();
    expect([b.workA, b.workB, b.d]).toEqual([7, 1, 7]);
  });

  const direction = (ox: number, oy: number) => {
    const { b } = setup();
    Object.assign(b, { px: 10, py: 10, ox, oy });
    b.findDirection();
    return [b.dir, b.downFlag];
  };

  it('findDirection: each of the eight directions', () => {
    expect(direction(10, 5)).toEqual([1, 0]);
    expect(direction(10, 15)).toEqual([5, 1]);
    expect(direction(15, 10)).toEqual([3, 0]);
    expect(direction(5, 10)).toEqual([7, 0]);
    expect(direction(12, 8)).toEqual([2, 0]);
    expect(direction(12, 13)).toEqual([4, 1]);
    expect(direction(8, 8)).toEqual([8, 0]);
    expect(direction(8, 13)).toEqual([6, 1]);
  });

  it('findDirection on the square itself: N', () => {
    const { b } = setup();
    Object.assign(b, { px: 10, py: 10, ox: 10, oy: 10 });
    b.findDirection();
    expect([b.dir, b.d]).toEqual([1, 0]);
  });
});

describe('Part 4: a step (stepToNeighbour)', () => {
  const step = (px: number, py: number, d: number) => {
    const { b } = setup();
    Object.assign(b, { px, py, workB: 15 + d, bandStrength: 1 });
    b.stepToNeighbour();
    return [b.qx, b.qy, b.workA, b.downFlag];
  };

  it('one step to the neighbour in each direction', () => {
    expect(step(10, 10, 1)).toEqual([10, 9, 0, 1]);
    expect(step(10, 10, 2)).toEqual([11, 9, 0, 1]);
    expect(step(10, 10, 4)).toEqual([11, 11, 0, 1]);
    expect(step(10, 10, 6)).toEqual([9, 11, 0, 1]);
    expect(step(10, 10, 7)).toEqual([9, 10, 0, 1]);
  });

  it('reads the direction table from the state block', () => {
    const { b, st } = setup();
    st.poke(DT + 15 + 3, 4);
    st.poke(DT + 23 + 3, 0);
    Object.assign(b, { px: 10, py: 10, workB: 18, bandStrength: 2 });
    b.stepToNeighbour();
    expect([b.qx, b.qy]).toEqual([16, 8]);
  });

  it('off the map past each edge, and on it at each edge', () => {
    expect(step(0, 10, 7)[2]).toBe(1);
    expect(step(69, 10, 3)[2]).toBe(1);
    expect(step(10, 0, 1)[2]).toBe(1);
    expect(step(10, 47, 5)[2]).toBe(1);
    expect(step(1, 1, 8)[2]).toBe(0);
    expect(step(68, 46, 4)[2]).toBe(0);
  });

  it('takes maxX and maxY from the tables', () => {
    const { b, ctx } = setup();
    ctx.tables.maxX = 20;
    ctx.tables.maxY = 30;
    Object.assign(b, { px: 20, py: 10, workB: 18, bandStrength: 1 });
    b.stepToNeighbour();
    expect(b.workA).toBe(1);
    Object.assign(b, { px: 19, py: 10, workB: 18, bandStrength: 1 });
    b.stepToNeighbour();
    expect(b.workA).toBe(0);
    Object.assign(b, { px: 10, py: 30, workB: 20, bandStrength: 1 });
    b.stepToNeighbour();
    expect(b.workA).toBe(1);
    Object.assign(b, { px: 10, py: 29, workB: 20, bandStrength: 1 });
    b.stepToNeighbour();
    expect(b.workA).toBe(0);
  });
});

describe("Part 4: a square's region (findRegion)", () => {
  const region = (px: number, py: number) => {
    const { b } = setup();
    Object.assign(b, { px, py });
    b.findRegion();
    return b.workA;
  };

  it('13 past column 63', () => {
    expect(region(64, 30)).toBe(13);
    expect(region(63, 30)).toBe(5);
  });

  it('10: 20 < x < 34, y < 29', () => {
    expect(region(21, 28)).toBe(10);
    expect(region(33, 0)).toBe(10);
    expect(region(20, 10)).toBe(12);
    expect(region(34, 10)).toBe(9);
    expect(region(25, 29)).toBe(11);
  });

  it('0: 33 < x < 49, y > 33; 1: x > 48, y > 33', () => {
    expect(region(34, 34)).toBe(0);
    expect(region(48, 40)).toBe(0);
    expect(region(33, 34)).toBe(11);
    expect(region(49, 34)).toBe(1);
    expect(region(40, 33)).toBe(2);
    expect(region(49, 33)).toBe(5);
  });

  it('2: 33 < x < 43, 26 < y < 34; 3: 42 < x < 49', () => {
    expect(region(34, 27)).toBe(2);
    expect(region(42, 33)).toBe(2);
    expect(region(33, 30)).toBe(11);
    expect(region(43, 27)).toBe(3);
    expect(region(48, 33)).toBe(3);
    expect(region(40, 26)).toBe(9);
  });

  it('4: 42 < x < 49, 20 < y < 27', () => {
    expect(region(43, 21)).toBe(4);
    expect(region(48, 26)).toBe(4);
    expect(region(42, 21)).toBe(9);
    expect(region(49, 21)).toBe(5);
    expect(region(45, 20)).toBe(9);
  });

  it('8: 38 < x < 43, y < 12; 7: x > 42, y < 12', () => {
    expect(region(39, 11)).toBe(8);
    expect(region(42, 0)).toBe(8);
    expect(region(38, 11)).toBe(9);
    expect(region(43, 11)).toBe(7);
    expect(region(60, 0)).toBe(7);
    expect(region(40, 12)).toBe(9);
    expect(region(45, 12)).toBe(9);
  });

  it('6: x > 46, 11 < y < 21; 5: x > 48, 20 < y < 34', () => {
    expect(region(47, 12)).toBe(6);
    expect(region(60, 20)).toBe(6);
    expect(region(46, 15)).toBe(9);
    expect(region(50, 21)).toBe(5);
    expect(region(49, 33)).toBe(5);
  });

  it('9: 33 < x < 47, y < 27; 11: x < 34, y > 28; else 12', () => {
    expect(region(34, 26)).toBe(9);
    expect(region(46, 12)).toBe(9);
    expect(region(47, 21)).toBe(4);
    expect(region(33, 29)).toBe(11);
    expect(region(10, 29)).toBe(11);
    expect(region(10, 28)).toBe(12);
    expect(region(34, 27)).toBe(2);
  });
});

describe('the low byte rule', () => {
  it('pokeLow stores the low byte of a number above 255', () => {
    const { b, st } = setup();
    b.pokeLow(NA + 50, 300);
    expect(st.peek(NA + 50)).toBe(44);
    b.pokeLow(NA + 50, 255);
    expect(st.peek(NA + 50)).toBe(255);
    b.pokeLow(NA + 50, 512);
    expect(st.peek(NA + 50)).toBe(0);
  });

  it('word reads high byte first', () => {
    const { b, st } = setup();
    setWord(st, NA + 50, 0x1234);
    expect(b.word(NA + 50)).toBe(0x1234);
  });
});

// The slot positions of side 1 are read with 180 × side (fixture check).
describe('the fixture', () => {
  it("puts a unit in a slot and its square", () => {
    const { st } = setup();
    putSlot(st, 1, 3, 130, 4, 5);
    expect([st.peek(UD + 4 * 183), st.peek(UD + 4 * 183 + 1), st.peek(U(7) + 130)]).toEqual([4, 5, 3]);
  });
});

describe('Part 2 and 3: the divisions at their edges', () => {
  it('readTroops: 127 is quality 8, item 7, no high bit; 255 the same with it; 14 is item 14', () => {
    const { b, st } = setup();
    st.poke(U(0) + 1, 10);
    st.poke(U(1) + 1, 127);
    b.unit = 1;
    b.readTroops();
    expect([b.workB, b.str, b.workC, b.quality, b.item]).toEqual([0, 10, 127, 8, 7]);
    st.poke(U(1) + 1, 255);
    b.readTroops();
    expect([b.workB, b.str, b.workC, b.quality, b.item]).toEqual([1, 266, 127, 8, 7]);
    st.poke(U(1) + 1, 14);
    b.readTroops();
    expect([b.workB, b.str, b.quality, b.item]).toEqual([0, 10, 0, 14]);
  });

  it('readUnitNation: 127 carries nothing, nation 31; 168 carries, nation 8', () => {
    const { b, st } = setup();
    st.poke(U(3) + 2, 127);
    b.unit = 2;
    b.readUnitNation();
    expect([b.carrying, b.workB, b.unitNation]).toEqual([0, 127, 31]);
    st.poke(U(3) + 2, 168);
    b.readUnitNation();
    expect([b.carrying, b.workB, b.unitNation]).toEqual([1, 40, 8]);
  });

  it('readNationStatus: 49 is status 0, low 49', () => {
    const { b, st } = setup();
    st.poke(TU + 607 + 4, 49);
    b.unitNation = 4;
    b.readNationStatus();
    expect([b.status, b.low]).toEqual([0, 49]);
  });

  it("readSlotObjective: turn 1's 219 is order 6, nation 27; 31 is order 0; 32 order 1, nation 0", () => {
    const { b, st } = setup();
    st.poke(OBJ + 2, 219);
    b.slot = 2;
    b.readSlotObjective();
    expect([b.slotOrder, b.slotNation]).toEqual([6, 27]);
    st.poke(OBJ + 2, 31);
    b.readSlotObjective();
    expect([b.slotOrder, b.slotNation]).toEqual([0, 31]);
    st.poke(OBJ + 2, 32);
    b.readSlotObjective();
    expect([b.slotOrder, b.slotNation]).toEqual([1, 0]);
  });

  const strength = (f: Parameters<typeof putUnit>[2], opening: number) => {
    const { b, st } = setup();
    putUnit(st, 5, f);
    b.unit = 5;
    b.opening = opening;
    b.readTroops();
    b.readUnitType();
    b.workOutStrength();
    return b.str;
  };

  it("workOutStrength, the FAC near a whole number: a leader's 50 at sum 79 gives 9 (51 would give 10)", () => {
    expect(strength({ troops: 3, utype: 7, fatigue: 1 }, 0)).toBe(9);
  });

  it("workOutStrength: a wizard's 350 at sum 57 gives 49; 700 at sum 101 gives 176", () => {
    expect(strength({ troops: 3, utype: 9, fatigue: 23 }, 0)).toBe(49);
    expect(strength({ troops: 3, utype: 9, quality: 3, fatigue: 9 }, 1)).toBe(176);
  });
});

describe('Part 4: values set afresh', () => {
  it('listUnitsInSquare counts from 0 each time', () => {
    const { b, st } = setup();
    place(st, 0, 4, 50, 30, 30, {});
    place(st, 0, 6, 51, 30, 30, {});
    Object.assign(b, { qx: 30, qy: 30 });
    b.listUnitsInSquare();
    expect(b.unitsHere).toBe(2);
    Object.assign(b, { qx: 31, qy: 30 });
    b.listUnitsInSquare();
    expect([b.unitsHere, b.foundCount]).toEqual([0, 255]);
  });

  it('stepToNeighbour reads the x step with downFlag set to 0, whatever it was', () => {
    const { b } = setup();
    Object.assign(b, { px: 10, py: 10, workB: 17, bandStrength: 1, downFlag: 1 });
    b.stepToNeighbour();
    expect([b.qx, b.qy, b.downFlag]).toEqual([11, 9, 1]);
  });
});

describe('the values', () => {
  it('every value starts at 0, the route empty: on a new B as on the store', () => {
    const { b } = setup();
    for (const v of [new BValues(), b]) {
      const entries = Object.entries(v).filter(([, x]) => typeof x !== 'object');
      expect(entries.length).toBe(100);
      for (const [k, x] of entries) expect([k, x]).toEqual([k, k === 'route' ? '' : 0]);
    }
  });
});
