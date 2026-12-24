// Module C's small routines and its value store, checked against docs/rules/computer-moves.md:
// C's values (all 0, the copy and the put-back), C's DATA, the pages object, the draws and their
// keys, the low byte rule and the loop; Part 2 (a unit's fields, a slot's square, a nation's
// status, U3 written back, unit 255), Part 3 (the distances, the slot's target, the target
// written, the waypoint taken, a neighbour at each edge, the heading), Part 4 (a square's units
// with its 11 and its twelfth read, the terrain, the zone of control, the searches' parameters,
// remove, place, redraw, the window and the cursor, each with and without a screen) and Part 5
// (stacking, the country walk, a mountain nation, an enemy fleet on patrol).

import { afterEach, describe, expect, it, vi } from 'vitest';
import { compiledData } from '../../original/compiled';
import { UD, UN } from '../../engine/state/block';
import { loadOriginalDisks } from '../../test-support/originals';
import { mapRoutines } from '../map/routines';
import { DT, searchGives, setStatus } from './fixture';
import {
  C_ITEMS, NA, SL, TGX, TGY, TU, U, cSetup, drawsGive, nationStatus, noCountries, placeOn, putMover, recordDraws, recordScreen,
  setColumn, setTerrain, setTile,
} from './moves-fixture';
import { C } from './moves-routines';
import { CValues } from './moves-values';

afterEach(() => {
  vi.restoreAllMocks();
});

const disks = loadOriginalDisks();

describe("C's values", () => {
  it('every value starts at 0', () => {
    const v = new CValues();
    for (const x of Object.values(v.copyValues())) expect(x).toBe(0);
    expect(Object.keys(v.copyValues())).toContain('workA');
    expect(Object.keys(v.copyValues())).toContain('mover');
  });

  it('a copy takes every value at once, and putting it back restores them all', () => {
    const { c } = cSetup();
    c.unit = 7;
    c.slot = 3;
    c.x = 40;
    c.stuck = 1;
    c.passedValue = 12;
    const copy = c.copyValues();
    c.unit = 200;
    c.slot = 255;
    c.x = 1;
    c.stuck = 0;
    c.passedValue = 99;
    c.backX = 5;
    expect(copy.unit).toBe(7);
    c.putBack(copy);
    expect([c.unit, c.slot, c.x, c.stuck, c.passedValue, c.backX]).toEqual([7, 3, 40, 1, 12, 0]);
  });

  it('the copy holds numbers only, never the context or the pages', () => {
    const { c } = cSetup();
    for (const x of Object.values(c.copyValues())) expect(typeof x).toBe('number');
    expect(Object.keys(c.copyValues())).not.toContain('ctx');
    expect(Object.keys(c.copyValues())).not.toContain('pages');
  });
});

describe("C's DATA", () => {
  it('has 65 texts, the last empty', () => {
    expect(C_ITEMS).toHaveLength(65);
    expect(C_ITEMS[64]).toBe('');
  });

  it.skipIf(!disks)("the disk's file C has the doc's DATA", () => {
    expect(compiledData(disks!.gameBack.file('C'))).toEqual(C_ITEMS);
  });

  it('is read in order, as numbers', () => {
    const { c } = cSetup();
    expect([c.readData(), c.readData(), c.readData()]).toEqual([1, 8, 2]);
  });

  it("needs C's file", () => {
    const { ctx } = cSetup();
    ctx.files = undefined;
    expect(() => new C(ctx)).toThrow();
  });
});

describe('the pages object', () => {
  it('is made with ctx.strayRead as its stale reader', () => {
    const stray = vi.fn(() => 77);
    const { c } = cSetup({ strayRead: stray });
    expect(c.page(2304)).toBe(77);
    expect(stray).toHaveBeenCalledWith(2304);
  });

  it('reads 0 before a fill without a stray reader', () => {
    const { c } = cSetup();
    expect(c.page(2433)).toBe(0);
  });
});

describe('The draws', () => {
  it("each draw is ctx.rnd, after rndKey('highlord', the byte TU, unit) when given", () => {
    const { c, ctx, st } = cSetup();
    const log = drawsGive(ctx, 0.25, 0.5);
    st.poke(TU, 150);
    c.unit = 42;
    expect(c.draw()).toBe(0.25);
    st.poke(TU, 151);
    c.unit = 255;
    expect(c.draw()).toBe(0.5);
    expect(log).toEqual([['key', 'highlord', 150, 42], ['rnd', 0.25], ['key', 'highlord', 151, 255], ['rnd', 0.5]]);
  });

  it('without rndKey, a plain draw of the stream', () => {
    const { c, draws } = cSetup();
    c.draw();
    c.draw();
    expect(draws()).toBe(2);
  });

  it('a recorded context shows each key before its draw', () => {
    const { c, ctx } = cSetup();
    const log = recordDraws(ctx);
    c.unit = 3;
    c.draw();
    expect(log[0]).toEqual(['key', 'highlord', 0, 3]);
    expect(log[1]![0]).toBe('rnd');
  });
});

describe('The low byte rule and the loop', () => {
  it('pokeLow stores 256 as 0 and −1 as 255', () => {
    const { c, st } = cSetup();
    c.pokeLow(NA + 700, 256);
    c.pokeLow(NA + 701, -1);
    c.pokeLow(NA + 702, 77);
    expect([st.peek(NA + 700), st.peek(NA + 701), st.peek(NA + 702)]).toEqual([0, 255, 77]);
  });

  it('forLoop runs its body at least once and leaves its variable past the limit', () => {
    const { c } = cSetup();
    const seen: number[] = [];
    c.forLoop('workE', 0, -1, () => {
      seen.push(c.workE);
    });
    expect([seen, c.workE]).toEqual([[0], 1]);
  });
});

describe('Part 2: reading a unit', () => {
  it('readTroops: troops, quality and item', () => {
    const { c, st } = cSetup();
    putMover(st, 40, { troops: 300, quality: 3, item: 7 });
    c.unit = 40;
    c.readTroops();
    expect([c.str, c.workB, c.workA, c.workC, c.quality, c.item]).toEqual([300, 180, 1, 52, 3, 7]);
  });

  it('readOps: op and the moved bit, bit 7 dropped', () => {
    const { c, st } = cSetup();
    st.poke(U(2) + 5, 128 + 64 + 37);
    c.unit = 5;
    c.readOps();
    expect([c.workB, c.workA, c.moved, c.op]).toEqual([229, 101, 1, 37]);
  });

  it('readNation: carrying, patrol and nation, then readRace: the race', () => {
    const { c, st } = cSetup();
    st.poke(U(3) + 41, 128 + 64 + 13);
    st.poke(U(4) + 41, 229);
    c.unit = 41;
    c.readNation();
    expect([c.carrying, c.workA, c.patrol, c.nation, c.workB, c.race]).toEqual([1, 77, 2, 13, 229, 5]);
  });

  it('readFatigue: fatigue and ordinal, then readType: type and owner', () => {
    const { c, st } = cSetup();
    st.poke(U(5) + 3, 47);
    st.poke(U(6) + 3, 16);
    c.unit = 3;
    c.readFatigue();
    expect([c.fatigue, c.ordinal, c.workB, c.utype, c.owner]).toEqual([4, 7, 16, 5, 1]);
  });

  it("readOrders: the unit's U7, U8 and U9", () => {
    const { c, st } = cSetup();
    st.poke(U(7) + 9, 12);
    st.poke(U(8) + 9, 33);
    st.poke(U(9) + 9, 44);
    c.unit = 9;
    c.readOrders();
    expect([c.uslot, c.ax, c.ay]).toEqual([12, 33, 44]);
  });

  it("readSlotSquare: a slot's square in side's list", () => {
    const { c, st } = cSetup();
    st.poke(UD + 4 * 187, 12);
    st.poke(UD + 4 * 187 + 1, 34);
    c.slot = 7;
    c.side = 1;
    c.readSlotSquare();
    expect([c.entry, c.x, c.y]).toEqual([187, 12, 34]);
  });

  it("readSlotSquare: slot 255 of side 0 is entry 255, Whitestone's slot 75", () => {
    const { c, st } = cSetup();
    st.poke(UD + 4 * 255, 3);
    st.poke(UD + 4 * 255 + 1, 4);
    c.slot = 255;
    c.readSlotSquare();
    expect([c.entry, c.x, c.y]).toEqual([255, 3, 4]);
  });

  it('readUnit: every field, in order (readType last sets workB; readNation workA)', () => {
    const { c, st } = cSetup();
    placeOn(st, 0, 4, 20, 30, 31, { troops: 300, quality: 3, item: 7, op: 12, moved: 1, nation: 13, patrol: 1, carrying: 1, fatigue: 2, ordinal: 5, utype: 8, race: 3, u8: 50, u9: 51 });
    c.unit = 20;
    c.slot = 4;
    c.readUnit();
    expect([c.str, c.quality, c.item, c.op, c.moved, c.carrying, c.patrol, c.nation, c.race, c.fatigue, c.ordinal, c.utype, c.owner])
      .toEqual([300, 3, 7, 12, 1, 1, 1, 13, 3, 2, 5, 8, 0]);
    expect([c.uslot, c.ax, c.ay, c.entry, c.x, c.y]).toEqual([4, 50, 51, 4, 30, 31]);
    expect([c.workB, c.workA, c.workC]).toEqual([24, 13 + 32, 52]);
  });

  it("readNationStatus: a nation's status and its low part", () => {
    const { c, st } = cSetup();
    setStatus(st, 9, 1, 7);
    c.nation = 9;
    c.readNationStatus();
    expect([c.workB, c.status, c.low]).toEqual([57, 1, 7]);
  });

  it('writeNation: U3 written back from nation, carrying and patrol', () => {
    const { c, st } = cSetup();
    c.unit = 6;
    c.nation = 13;
    c.carrying = 1;
    c.patrol = 2;
    c.writeNation();
    expect(st.peek(U(3) + 6)).toBe(205);
  });

  it('the fields at the edges of their bytes', () => {
    const { c, st } = cSetup();
    c.unit = 8;
    st.poke(U(1) + 8, 254);
    c.readTroops();
    expect([c.workA, c.workC, c.quality, c.item]).toEqual([1, 126, 8, 6]);
    st.poke(U(1) + 8, 128);
    c.readTroops();
    expect([c.workA, c.str]).toEqual([1, 256]);
    st.poke(U(2) + 8, 128);
    c.readOps();
    expect([c.workA, c.moved, c.op]).toEqual([0, 0, 0]);
    st.poke(U(2) + 8, 254);
    c.readOps();
    expect([c.workA, c.moved, c.op]).toEqual([126, 1, 62]);
    st.poke(U(2) + 8, 63);
    c.readOps();
    expect([c.moved, c.op]).toEqual([0, 63]);
    st.poke(U(3) + 8, 127);
    st.poke(U(4) + 8, 31);
    c.readNation();
    expect([c.carrying, c.workA, c.patrol, c.nation, c.race]).toEqual([0, 127, 3, 31, 31]);
    st.poke(U(5) + 8, 10);
    c.readFatigue();
    expect([c.fatigue, c.ordinal]).toEqual([1, 0]);
    st.poke(TU + 607 + 3, 49);
    c.nation = 3;
    c.readNationStatus();
    expect([c.status, c.low]).toEqual([0, 49]);
  });

  it("unit 255 reads the next array's first byte", () => {
    const { c, st } = cSetup();
    st.poke(U(3) + 0, 9);
    c.unit = 255;
    c.readOps();
    expect(c.op).toBe(9);
  });
});

describe('Part 3: squares, distances and directions', () => {
  it('measureDistance: the distance, the larger difference', () => {
    const { c } = cSetup();
    Object.assign(c, { x: 10, y: 20, ax: 13, ay: 15 });
    c.measureDistance();
    expect([c.workB, c.workA, c.dist]).toEqual([3, 5, 5]);
    Object.assign(c, { ax: 16 });
    c.measureDistance();
    expect([c.workB, c.workA, c.dist]).toEqual([6, 5, 6]);
    Object.assign(c, { ax: 5, ay: 25 });
    c.measureDistance();
    expect(c.dist).toBe(5);
  });

  it('measureProgress: the distance to (fourX, fourY)', () => {
    const { c } = cSetup();
    Object.assign(c, { x: 10, y: 20, fourX: 12, fourY: 23, ax: 0, ay: 0 });
    c.measureProgress();
    expect([c.workB, c.workA, c.dist]).toEqual([2, 3, 3]);
    Object.assign(c, { fourX: 6, fourY: 21 });
    c.measureProgress();
    expect([c.workB, c.workA, c.dist]).toEqual([4, 1, 4]);
  });

  it("readTargetDistance: the slot's target and the distance to it", () => {
    const { c, st } = cSetup();
    st.poke(TGX + 9, 14);
    st.poke(TGY + 9, 22);
    Object.assign(c, { slot: 9, x: 10, y: 20 });
    c.readTargetDistance();
    expect([c.ax, c.ay, c.dist]).toEqual([14, 22, 4]);
  });

  it("writeTarget: a slot's target written, with the low byte", () => {
    const { c, st } = cSetup();
    Object.assign(c, { slot: 9, tx: 256, ty: -1 });
    c.writeTarget();
    expect([st.peek(TGX + 9), st.peek(TGY + 9)]).toEqual([0, 255]);
    Object.assign(c, { slot: 255, tx: 70, ty: 48 });
    c.writeTarget();
    expect([st.peek(TGX + 255), st.peek(TGY + 255)]).toEqual([70, 48]);
  });

  it('makeWaypointTarget: the waypoint becomes the target', () => {
    const { c, st } = cSetup();
    st.poke(U(8) + 7, 30);
    st.poke(U(9) + 7, 25);
    Object.assign(c, { unit: 7, slot: 2, x: 28, y: 20 });
    c.makeWaypointTarget();
    expect([c.tx, c.ty, c.ax, c.ay, c.dist, c.arrived]).toEqual([30, 25, 30, 25, 5, 1]);
    expect([st.peek(TGX + 2), st.peek(TGY + 2)]).toEqual([30, 25]);
  });

  it('findNeighbour: each direction from (x, y), workC left 1', () => {
    const { c } = cSetup();
    const to: number[][] = [];
    for (let d = 1; d <= 8; d++) {
      Object.assign(c, { x: 5, y: 5, workA: 15 + d });
      c.findNeighbour();
      to.push([c.qx, c.qy, c.workB]);
      expect(c.workC).toBe(1);
    }
    expect(to).toEqual([[5, 4, 0], [6, 4, 0], [6, 5, 0], [6, 6, 0], [5, 6, 0], [4, 6, 0], [4, 5, 0], [4, 4, 0]]);
  });

  it('findNeighbour: off the map at each edge, and on it at the corners', () => {
    const { c } = cSetup();
    const off = (x: number, y: number, d: number) => {
      Object.assign(c, { x, y, workA: 15 + d });
      c.findNeighbour();
      return c.workB;
    };
    expect([off(0, 5, 7), off(69, 5, 3), off(5, 0, 1), off(5, 47, 5)]).toEqual([1, 1, 1, 1]);
    expect([off(1, 5, 7), off(68, 5, 3), off(5, 1, 1), off(5, 46, 5)]).toEqual([0, 0, 0, 0]);
    expect([off(69, 47, 8), off(0, 0, 4)]).toEqual([0, 0]);
  });

  describe('findHeading: the heading', () => {
    const heading = (x: number, y: number, ax: number, ay: number) => {
      const { c } = cSetup();
      Object.assign(c, { x, y, ax, ay });
      c.measureDistance();
      c.findHeading();
      return c.heading;
    };

    it('next to the target: straight when straight, else diagonal', () => {
      expect([heading(10, 10, 10, 9), heading(10, 10, 11, 9), heading(10, 10, 11, 10), heading(10, 10, 11, 11)]).toEqual([1, 2, 3, 4]);
      expect([heading(10, 10, 10, 11), heading(10, 10, 9, 11), heading(10, 10, 9, 10), heading(10, 10, 9, 9)]).toEqual([5, 6, 7, 8]);
    });

    it('farther: straight when more than twice as far one way as the other', () => {
      expect([heading(10, 10, 11, 13), heading(10, 10, 11, 7), heading(10, 10, 13, 11), heading(10, 10, 7, 11)]).toEqual([5, 1, 3, 7]);
      expect([heading(10, 10, 10, 3), heading(10, 10, 20, 10), heading(10, 10, 0, 10)]).toEqual([1, 3, 7]);
    });

    it('farther: diagonal at exactly twice', () => {
      expect([heading(10, 10, 11, 12), heading(10, 10, 12, 11), heading(10, 10, 8, 9), heading(10, 10, 9, 8)]).toEqual([4, 4, 8, 8]);
      expect([heading(10, 10, 12, 8), heading(10, 10, 8, 12)]).toEqual([2, 6]);
    });

    it('on the target: NW', () => {
      expect(heading(10, 10, 10, 10)).toBe(8);
    });

    it('sets workC to whether the target is south', () => {
      const { c } = cSetup();
      Object.assign(c, { x: 10, y: 10, ax: 12, ay: 15 });
      c.measureDistance();
      c.findHeading();
      expect([c.heading, c.workC]).toEqual([5, 1]);
    });
  });
});

describe('Part 4: the map routines and the screen', () => {
  it("listUnitsInSquare: a square's units into UN, n, sqSide, workB the last byte read", () => {
    const { c, st } = cSetup();
    placeOn(st, 1, 3, 100, 20, 21);
    placeOn(st, 1, 9, 101, 20, 21);
    for (let i = 0; i < 12; i++) st.poke(UN + i, 77);
    Object.assign(c, { qx: 20, qy: 21 });
    c.listUnitsInSquare();
    expect([c.n, c.sqSide, c.workB]).toEqual([2, 1, 255]);
    expect([st.peek(UN), st.peek(UN + 1), st.peek(UN + 2)]).toEqual([3, 9, 77]);
  });

  it('listUnitsInSquare: an empty square gives n 0 and sqSide 255', () => {
    const { c } = cSetup();
    Object.assign(c, { qx: 2, qy: 2, n: 5 });
    c.listUnitsInSquare();
    expect([c.n, c.sqSide, c.workB]).toEqual([0, 255, 255]);
  });

  it('listUnitsInSquare: at most 11 listed, workB the twelfth slot', () => {
    const { c, st } = cSetup();
    for (let s = 0; s < 13; s++) placeOn(st, 0, s, s, 5, 5);
    st.poke(UN + 11, 0);
    Object.assign(c, { qx: 5, qy: 5 });
    c.listUnitsInSquare();
    expect([c.n, c.sqSide, c.workB]).toEqual([11, 0, 11]);
    expect(st.peek(UN + 10)).toBe(10);
    expect(st.peek(UN + 11)).toBe(0);
  });

  it('listUnitsInSquare: the listing reads p08 directly, never the stale reader', () => {
    const stray = vi.fn(() => 9);
    const { c } = cSetup({ strayRead: stray });
    Object.assign(c, { qx: 1, qy: 1 });
    c.listUnitsInSquare();
    expect(stray).not.toHaveBeenCalled();
  });

  it("readTerrain: a square's tile and terrain", () => {
    const { c, st } = cSetup();
    setTile(st, 7, 8, 40);
    setTerrain(st, 40, 9);
    Object.assign(c, { qx: 7, qy: 8 });
    c.readTerrain();
    expect([c.tile, c.terrain]).toEqual([40, 9]);
  });

  it('checkZoneOfControl: workA 1 with an enemy of 1 − side next to (qx, qy), the zoc page filled', () => {
    const { c, st } = cSetup();
    placeOn(st, 1, 0, 100, 11, 11);
    Object.assign(c, { side: 0, qx: 10, qy: 10 });
    c.checkZoneOfControl();
    expect([c.workA, c.page(0x080a)]).toEqual([1, 1]);
    Object.assign(c, { side: 1 });
    c.checkZoneOfControl();
    expect(c.workA).toBe(0);
    Object.assign(c, { side: 0, qx: 13, qy: 13 });
    c.checkZoneOfControl();
    expect(c.workA).toBe(0);
  });

  it("findEnemyBeside: searchReach 1 and findEnemyNear's search from the slot, workD whether any was found", () => {
    const calls = searchGives([{ slot: 4, distance: 1 }], []);
    const { c } = cSetup();
    Object.assign(c, { slot: 12, side: 1, x: 30, y: 31, searchReach: 7 });
    c.findEnemyBeside();
    expect(c.searchReach).toBe(1);
    expect(c.workD).toBe(1);
    expect(calls[0]).toEqual({
      originSlot: 12, originSide: 1, targetSide: 0, x: 30, y: 31, budget: 4, facing: 0, arcTest: 128, range: 2,
      defaultHeight: 5, stopAtFirst: 0,
    });
    expect([c.page(2304), c.page(2305)]).toEqual([1, 4]);
    Object.assign(c, { side: 0, searchReach: 3 });
    c.findEnemyNear();
    expect(c.workD).toBe(0);
    expect(calls[1]).toMatchObject({ originSide: 0, targetSide: 1, range: 4 });
  });

  it('searchFromSquare: a search from (x, y) with budget 99, setting no value', () => {
    const calls = searchGives([{ slot: 2, distance: 3 }]);
    const { c } = cSetup();
    Object.assign(c, { x: 40, y: 41, searchFromSide: 1, searchForSide: 0, searchReach: 11 });
    const before = c.copyValues();
    c.searchFromSquare();
    expect(c.copyValues()).toEqual(before);
    expect(calls[0]).toEqual({
      originSlot: 255, originSide: 1, targetSide: 0, x: 40, y: 41, budget: 99, facing: 0, arcTest: 128, range: 12,
      defaultHeight: 5, stopAtFirst: 0,
    });
    expect(c.page(2305)).toBe(2);
  });

  it('removeUnitFromSquare: the slot removed, then with a screen the pokes and changedSquare of its old square', () => {
    const { c, ctx, st } = cSetup({ screen: true });
    placeOn(st, 1, 6, 100, 20, 21);
    const calls = recordScreen(ctx.screen!);
    Object.assign(c, { side: 1, slot: 6, x: 3, y: 4 });
    c.removeUnitFromSquare();
    expect([st.peek(UD + 4 * 186), st.peek(UD + 4 * 186 + 1)]).toEqual([255, 255]);
    expect(calls).toEqual([['poke', 8, 3], ['poke', 9, 4], ['poke', 251, 1], ['poke', 235, 6], ['changedSquare', 20, 21]]);
  });

  it('removeUnitFromSquare headless: the slot removed, no screen action', () => {
    const { c, st } = cSetup();
    placeOn(st, 0, 6, 100, 20, 21);
    Object.assign(c, { side: 0, slot: 6 });
    c.removeUnitFromSquare();
    expect(st.peek(UD + 4 * 6)).toBe(255);
  });

  it('placeUnitOnSquare: the slot placed at (x, y), changedSquare() when it was free and on the map', () => {
    const { c, ctx, st } = cSetup({ screen: true });
    const calls = recordScreen(ctx.screen!);
    Object.assign(c, { side: 1, slot: 6, x: 3, y: 4 });
    c.placeUnitOnSquare();
    expect([st.peek(UD + 4 * 186), st.peek(UD + 4 * 186 + 1)]).toEqual([3, 4]);
    expect(calls).toEqual([['poke', 8, 3], ['poke', 9, 4], ['poke', 251, 1], ['poke', 235, 6], ['changedSquare']]);
  });

  it('placeUnitOnSquare: no changedSquare when the slot was not free', () => {
    const { c, ctx, st } = cSetup({ screen: true });
    placeOn(st, 0, 6, 100, 20, 21);
    const calls = recordScreen(ctx.screen!);
    Object.assign(c, { side: 0, slot: 6, x: 3, y: 4 });
    c.placeUnitOnSquare();
    expect(st.peek(UD + 4 * 6)).toBe(20);
    expect(calls).toEqual([['poke', 8, 3], ['poke', 9, 4], ['poke', 251, 0], ['poke', 235, 6]]);
  });

  it('placeUnitOnSquare: a free slot only half free (its row on the map) is not free', () => {
    const { c, ctx, st } = cSetup({ screen: true });
    st.poke(UD + 4 * 6 + 1, 3);
    const calls = recordScreen(ctx.screen!);
    Object.assign(c, { side: 0, slot: 6, x: 3, y: 4 });
    c.placeUnitOnSquare();
    expect(calls.map((k) => k[0])).toEqual(['poke', 'poke', 'poke', 'poke']);
  });

  it("placeUnitOnSquare: whether the slot was free is read from its own entry in side's list", () => {
    const { c, ctx, st } = cSetup({ screen: true });
    placeOn(st, 1, 5, 105, 1, 1);
    placeOn(st, 1, 7, 107, 2, 2);
    placeOn(st, 0, 6, 106, 3, 3);
    const calls = recordScreen(ctx.screen!);
    Object.assign(c, { side: 1, slot: 6, x: 3, y: 4 });
    c.placeUnitOnSquare();
    expect(calls[4]).toEqual(['changedSquare']);
  });

  it('placeUnitOnSquare: no changedSquare for a square past the map', () => {
    for (const [x, y] of [[70, 4], [3, 48], [69, 47]]) {
      const { c, ctx } = cSetup({ screen: true });
      const calls = recordScreen(ctx.screen!);
      Object.assign(c, { side: 0, slot: 6, x, y });
      c.placeUnitOnSquare();
      expect(calls.length).toBe(x === 69 ? 5 : 4);
    }
  });

  it('placeUnitOnSquare with a square given: placed there, its pokes of 8 and 9 that square', () => {
    const { c, ctx, st } = cSetup({ screen: true });
    const calls = recordScreen(ctx.screen!);
    Object.assign(c, { side: 0, slot: 6, x: 255, y: 255 });
    c.placeUnitOnSquare(12, 13);
    expect([st.peek(UD + 4 * 6), st.peek(UD + 4 * 6 + 1)]).toEqual([12, 13]);
    expect(calls).toEqual([['poke', 8, 12], ['poke', 9, 13], ['poke', 251, 0], ['poke', 235, 6], ['changedSquare']]);
  });

  it('placeUnitOnSquare headless: the slot placed', () => {
    const { c, st } = cSetup();
    Object.assign(c, { side: 0, slot: 6, x: 3, y: 4 });
    c.placeUnitOnSquare();
    expect(st.peek(UD + 4 * 6)).toBe(3);
  });

  it('redrawSquare, showWindow, showCursor: with a screen their pokes, calls and pauses', () => {
    const { c, ctx } = cSetup({ screen: true });
    const calls = recordScreen(ctx.screen!);
    Object.assign(c, { x: 3, y: 4 });
    c.redrawSquare();
    c.showWindow();
    c.showCursor();
    expect(calls).toEqual([
      ['poke', 8, 3], ['poke', 9, 4], ['call', 3531],
      ['poke', 8, 3], ['poke', 9, 4], ['call', 3534], ['work', 530000], ['poke', 8, 3], ['poke', 9, 4], ['call', 3492], ['work', 330000],
      ['poke', 8, 3], ['poke', 9, 4], ['call', 3492],
    ]);
  });

  it('redrawSquare, showWindow, showCursor headless: nothing', () => {
    const { c, st } = cSetup();
    const before = st.bytes.slice();
    c.redrawSquare();
    c.showWindow();
    c.showCursor();
    expect(st.bytes).toEqual(before);
  });
});

describe('Part 5: stacking, the country, and two checks', () => {
  /** (qx, qy) listed with mover and unit set, then checkStacking. */
  const stack = (prepare: (st: ReturnType<typeof cSetup>['st']) => void, mover: number, caller = mover) => {
    const r = cSetup();
    prepare(r.st);
    Object.assign(r.c, { qx: 10, qy: 10, mover, unit: caller, slot: 99 });
    r.c.listUnitsInSquare();
    r.c.checkStacking();
    return r.c;
  };

  it('checkStacking, steps 1–3 and 5–6 with n 0: the caller counted, unit and slot kept, water by the terrain', () => {
    const c = stack((st) => {
      putMover(st, 50, { utype: 1 });
      setTile(st, 10, 10, 30);
      setTerrain(st, 30, 7);
    }, 50);
    expect([c.big, c.fliers, c.fleets, c.over, c.water, c.unit, c.slot, c.terrain]).toEqual([1, 0, 0, 0, 1, 50, 99, 7]);
  });

  it('checkStacking, step 4: the listed units counted (mover skipped), unit and slot back to the mover', () => {
    const c = stack((st) => {
      placeOn(st, 0, 0, 10, 10, 10, { utype: 0 });
      placeOn(st, 0, 1, 11, 10, 10, { utype: 8 });
      placeOn(st, 0, 2, 12, 10, 10, { utype: 2 });
      placeOn(st, 0, 3, 13, 10, 10, { utype: 3 });
      placeOn(st, 0, 4, 14, 10, 10, { utype: 1 });
      setTile(st, 10, 10, 30);
      setTerrain(st, 30, 1);
    }, 14);
    // The caller (14, type 1) counted once by step 2; 10 and 11 by the list.
    expect([c.big, c.fliers, c.fleets, c.over, c.unit, c.slot, c.utype]).toEqual([3, 1, 1, 1, 14, 4, 1]);
    expect(c.water).toBe(0);
  });

  it('checkStacking: three big units are allowed in a port city (9) or a fortified city (18), not elsewhere', () => {
    for (const [terrain, over] of [[9, 0], [18, 0], [16, 1]]) {
      const c = stack((st) => {
        placeOn(st, 0, 0, 10, 10, 10, { utype: 0 });
        placeOn(st, 0, 1, 11, 10, 10, { utype: 0 });
        putMover(st, 12, { utype: 0 });
        st.poke(U(7) + 12, 7);
        setTile(st, 10, 10, 30);
        setTerrain(st, 30, terrain!);
      }, 12);
      expect([c.big, c.over]).toEqual([3, over]);
    }
    const c4 = stack((st) => {
      for (let s = 0; s < 3; s++) placeOn(st, 0, s, 10 + s, 10, 10, { utype: 1 });
      putMover(st, 20, { utype: 0 });
      setTile(st, 10, 10, 30);
      setTerrain(st, 30, 9);
    }, 20);
    expect([c4.big, c4.over]).toEqual([4, 1]);
  });

  it('checkStacking: more than 2 fliers (types 3–5) break the other limit; both make over 2', () => {
    const c = stack((st) => {
      placeOn(st, 0, 0, 10, 10, 10, { utype: 3 });
      placeOn(st, 0, 1, 11, 10, 10, { utype: 5 });
      putMover(st, 12, { utype: 4 });
    }, 12);
    expect([c.fliers, c.over]).toEqual([3, 1]);
    const c2 = stack((st) => {
      placeOn(st, 0, 0, 10, 10, 10, { utype: 3 });
      placeOn(st, 0, 1, 11, 10, 10, { utype: 5 });
      placeOn(st, 0, 2, 12, 10, 10, { utype: 0 });
      placeOn(st, 0, 3, 13, 10, 10, { utype: 0 });
      putMover(st, 14, { utype: 4 });
    }, 14);
    expect([c2.fliers, c2.big, c2.over]).toEqual([3, 2, 1]);
    const c3 = stack((st) => {
      placeOn(st, 0, 0, 10, 10, 10, { utype: 3 });
      placeOn(st, 0, 1, 11, 10, 10, { utype: 5 });
      for (let s = 2; s < 5; s++) placeOn(st, 0, s, 10 + s, 10, 10, { utype: 8 });
      putMover(st, 20, { utype: 4 });
    }, 20);
    expect([c3.fliers, c3.big, c3.over]).toEqual([3, 3, 2]);
    // Types 2 and 6 are neither big nor fliers.
    const c5 = stack((st) => {
      placeOn(st, 0, 0, 10, 10, 10, { utype: 6 });
      placeOn(st, 0, 1, 11, 10, 10, { utype: 6 });
      putMover(st, 20, { utype: 6 });
    }, 20);
    expect([c5.fliers, c5.big, c5.fleets]).toEqual([0, 0, 0]);
  });

  it('checkStacking, step 6: more than 9 listed makes over 1, from 0 or 2', () => {
    const c = stack((st) => {
      for (let s = 0; s < 10; s++) placeOn(st, 0, s, 10 + s, 10, 10, { utype: 2 });
      putMover(st, 30, { utype: 2 });
    }, 30);
    expect([c.n, c.over]).toEqual([10, 1]);
    const c9 = stack((st) => {
      for (let s = 0; s < 9; s++) placeOn(st, 0, s, 10 + s, 10, 10, { utype: 2 });
      putMover(st, 30, { utype: 2 });
    }, 30);
    expect([c9.n, c9.over]).toEqual([9, 0]);
    const c2 = stack((st) => {
      for (let s = 0; s < 5; s++) placeOn(st, 0, s, 10 + s, 10, 10, { utype: 0 });
      for (let s = 5; s < 10; s++) placeOn(st, 0, s, 10 + s, 10, 10, { utype: 3 });
      putMover(st, 30, { utype: 2 });
    }, 30);
    expect([c2.n, c2.over]).toEqual([10, 1]);
  });

  it("checkStacking reads each listed slot in sqSide's list", () => {
    const c = stack((st) => {
      placeOn(st, 1, 0, 100, 10, 10, { utype: 2 });
      placeOn(st, 1, 1, 101, 10, 10, { utype: 2 });
      st.poke(SL + 0, 200);
      st.poke(SL + 1, 201);
      putMover(st, 200, { utype: 2 });
      putMover(st, 201, { utype: 2 });
      putMover(st, 30, { utype: 0 });
      putMover(st, 0, { utype: 0 });
    }, 30);
    expect([c.big, c.fleets]).toEqual([1, 2]);
  });

  it("checkStacking, step 2: the caller's type counted: types 0, 1 and 8 big, 3 to 5 fliers", () => {
    const counts = (caller: number) => {
      const c = stack((st) => putMover(st, 30, { utype: caller }), 30);
      return [c.big, c.fliers];
    };
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(counts)).toEqual([
      [1, 0], [1, 0], [0, 0], [0, 1], [0, 1], [0, 1], [0, 0], [0, 0], [1, 0], [0, 0],
    ]);
  });

  it('checkStacking: exactly 2 big units, or 2 fliers, break no limit', () => {
    const c = stack((st) => {
      placeOn(st, 0, 0, 10, 10, 10, { utype: 0 });
      placeOn(st, 0, 1, 11, 10, 10, { utype: 3 });
      putMover(st, 30, { utype: 4 });
      st.poke(U(7) + 30, 9);
    }, 30, 10);
    expect([c.big, c.fliers, c.over]).toEqual([2, 1, 0]);
    const c2 = stack((st) => {
      placeOn(st, 0, 0, 10, 10, 10, { utype: 0 });
      placeOn(st, 0, 1, 11, 10, 10, { utype: 3 });
      putMover(st, 30, { utype: 4 });
      st.poke(U(7) + 30, 9);
    }, 30, 11);
    expect([c2.big, c2.fliers, c2.over]).toEqual([1, 2, 0]);
  });

  it('checkStacking: fleets and over start at 0; with units listed the type is the mover\'s at the end', () => {
    const r = cSetup();
    placeOn(r.st, 0, 0, 10, 10, 10, { utype: 6 });
    putMover(r.st, 30, { utype: 4 });
    Object.assign(r.c, { qx: 10, qy: 10, mover: 30, unit: 30, fleets: 5, over: 2 });
    r.c.listUnitsInSquare();
    r.c.checkStacking();
    expect([r.c.fleets, r.c.over, r.c.utype]).toEqual([0, 0, 4]);
    const r2 = cSetup();
    Object.assign(r2.c, { qx: 10, qy: 10, mover: 30, unit: 30, fleets: 5, over: 2 });
    r2.c.listUnitsInSquare();
    r2.c.checkStacking();
    expect([r2.c.fleets, r2.c.over]).toEqual([0, 0]);
  });

  it('checkStacking: the caller\'s unit is counted by step 2 even when it is not the mover (Part 9)', () => {
    const c = stack((st) => {
      placeOn(st, 0, 0, 10, 10, 10, { utype: 0 });
      placeOn(st, 0, 1, 11, 10, 10, { utype: 0 });
      putMover(st, 30, { utype: 0 });
    }, 30, 10);
    expect([c.big, c.over, c.unit]).toEqual([3, 1, 30]);
  });

  it('checkStacking, step 5: water a fleet may enter', () => {
    const water = (tile: number, terrain: number) => stack((st) => {
      setTile(st, 10, 10, tile);
      setTerrain(st, tile, terrain);
    }, 30).water;
    expect([water(30, 7), water(30, 9), water(30, 10), water(30, 11), water(30, 8), water(30, 12), water(30, 6)]).toEqual([1, 1, 1, 1, 0, 0, 0]);
    expect([water(20, 1), water(21, 1)]).toEqual([1, 0]);
  });

  describe('findCountry: the country of (qx, qy)', () => {
    const walk = (prepare: (st: ReturnType<typeof cSetup>['st']) => void, qx: number, qy: number) => {
      const r = cSetup();
      noCountries(r.st);
      prepare(r.st);
      Object.assign(r.c, { qx, qy });
      r.c.findCountry();
      return r.c;
    };

    it('the run holding qy gives its country; the values as last set', () => {
      const c = walk((st) => setColumn(st, 5, [[3, 4], [7, 2], [9, 8]]), 5, 4);
      expect([c.country, c.loopCounter, c.workD, c.passedValue, c.workC]).toEqual([7, 7, 1, 6, 39]);
      expect(c.workA).toBe(57915 + 30 + 2);
      expect(walk((st) => setColumn(st, 5, [[3, 4], [7, 2]]), 5, 3).country).toBe(3);
      expect(walk((st) => setColumn(st, 5, [[3, 4], [7, 2]]), 5, 0).country).toBe(3);
      expect(walk((st) => setColumn(st, 5, [[3, 4], [7, 2], [9, 8]]), 5, 6).country).toBe(9);
      expect(walk((st) => setColumn(st, 5, [[3, 4], [7, 2], [9, 8]]), 5, 13).country).toBe(9);
    });

    it('31 ends the walk with country 27, loopCounter left 31', () => {
      const c = walk((st) => setColumn(st, 5, [[3, 4]]), 5, 4);
      expect([c.country, c.loopCounter, c.passedValue]).toEqual([27, 31, 5]);
    });

    it('30 is country 27 for 16 more rows', () => {
      const r = cSetup();
      r.st.poke(0xe42f + 6, 0);
      r.st.poke(57915, 32 * 1 + 30);
      r.st.poke(57916, 5);
      Object.assign(r.c, { qx: 6, qy: 16 });
      r.c.findCountry();
      expect([r.c.country, r.c.loopCounter, r.c.passedValue]).toEqual([27, 27, 17]);
      Object.assign(r.c, { qx: 6, qy: 17 });
      r.c.findCountry();
      expect([r.c.country, r.c.passedValue]).toEqual([5, 18]);
    });

    it('a column past 39 starts 255 further on', () => {
      const r = cSetup();
      r.st.poke(0xe42f + 41, 2);
      r.st.poke(0xe42f + 40, 2);
      r.st.poke(57915 + 255 + 2, 32 * 7 + 11);
      r.st.poke(57915 + 254 + 2, 32 * 7 + 12);
      r.st.poke(57915 + 256 + 2, 32 * 7 + 13);
      r.st.poke(57915 + 2, 32 * 7 + 4);
      Object.assign(r.c, { qx: 40, qy: 3 });
      r.c.findCountry();
      expect(r.c.country).toBe(11);
      Object.assign(r.c, { qx: 41, qy: 3 });
      r.c.findCountry();
      expect(r.c.country).toBe(11);
      r.st.poke(0xe42f + 39, 2);
      Object.assign(r.c, { qx: 39, qy: 3 });
      r.c.findCountry();
      expect(r.c.country).toBe(4);
    });
  });

  it('checkMountainNation: the mountain nations', () => {
    const { c } = cSetup();
    const m: number[] = [];
    for (let n = 0; n < 27; n++) {
      c.nation = n;
      c.checkMountainNation();
      if (c.workA === 1) m.push(n);
    }
    expect(m).toEqual([0, 5, 6, 21, 24]);
  });

  describe('findEnemyFleetBeside: an enemy fleet on patrol next to the moving fleet', () => {
    it('none within 1: workD 0, returns at step 2', () => {
      const calls = searchGives([]);
      const { c } = cSetup();
      Object.assign(c, { side: 0, slot: 3, unit: 40, mover: 40, nation: 77 });
      c.findEnemyFleetBeside();
      expect([c.workD, c.searchReach, c.nation, calls.length]).toEqual([0, 1, 77, 1]);
    });

    it("finds a fleet (type 2) with patrol 1 in 1 − side's list; then the mover's fields again", () => {
      searchGives([{ slot: 4, distance: 0 }, { slot: 5, distance: 1 }, { slot: 6, distance: 1 }]);
      const { c, st } = cSetup();
      placeOn(st, 1, 4, 100, 10, 10, { utype: 0, patrol: 1 });
      placeOn(st, 1, 5, 101, 10, 11, { utype: 2, patrol: 1 });
      placeOn(st, 1, 6, 102, 10, 11, { utype: 2, patrol: 0 });
      placeOn(st, 0, 3, 40, 10, 9, { utype: 2, nation: 12, patrol: 0 });
      Object.assign(c, { side: 0, slot: 3, unit: 40, mover: 40 });
      c.findEnemyFleetBeside();
      expect([c.workD, c.otherSide, c.workC, c.n]).toEqual([1, 1, 3, 3]);
      expect([c.unit, c.slot, c.nation, c.patrol, c.utype]).toEqual([40, 3, 12, 0, 2]);
    });

    it('a fleet without patrol 1, or a unit on patrol not a fleet, is not one', () => {
      searchGives([{ slot: 4, distance: 0 }, { slot: 6, distance: 1 }]);
      const { c, st } = cSetup();
      placeOn(st, 1, 4, 100, 10, 10, { utype: 0, patrol: 1 });
      placeOn(st, 1, 6, 102, 10, 11, { utype: 2, patrol: 2 });
      placeOn(st, 0, 3, 40, 10, 9, { utype: 2 });
      Object.assign(c, { side: 0, slot: 3, unit: 40, mover: 40 });
      c.findEnemyFleetBeside();
      expect(c.workD).toBe(0);
    });

    it('the found units are read from the page byte 2305 on, the last read setting the type for the mover\'s again', () => {
      searchGives([{ slot: 4, distance: 1 }]);
      const { c, st } = cSetup();
      // Slot 1 (the count, at 2304) holds a fleet on patrol: it is not one of the found.
      placeOn(st, 1, 1, 101, 20, 20, { utype: 2, patrol: 1 });
      placeOn(st, 1, 4, 100, 10, 10, { utype: 0, patrol: 1 });
      placeOn(st, 0, 3, 40, 10, 9, { utype: 2 });
      Object.assign(c, { side: 0, slot: 3, unit: 40, mover: 40 });
      c.findEnemyFleetBeside();
      expect([c.workD, c.utype]).toEqual([0, 2]);
    });

    it("for Whitestone, the Highlord's list", () => {
      searchGives([{ slot: 4, distance: 1 }]);
      const { c, st } = cSetup();
      placeOn(st, 0, 4, 100, 10, 10, { utype: 2, patrol: 1 });
      placeOn(st, 1, 3, 40, 10, 9, { utype: 2 });
      Object.assign(c, { side: 1, slot: 3, unit: 40, mover: 40 });
      c.findEnemyFleetBeside();
      expect([c.workD, c.otherSide]).toEqual([1, 0]);
    });
  });
});

describe('nationStatus and the others are the fixture\'s', () => {
  it('nationStatus writes 50 × status + low', () => {
    const { st } = cSetup();
    nationStatus(st, 3, 2, 4);
    expect(st.peek(TU + 610)).toBe(104);
    expect(DT).toBe(TU + 672);
    expect(mapRoutines).toBeDefined();
  });
});
