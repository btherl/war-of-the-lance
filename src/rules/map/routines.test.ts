// DRAW.F's map routines, checked against docs/rules/map-routines.md on small states built
// here: the tables, a square's tile and units, placing, removing and moving a unit, the zone
// of control at the map's edge and off it, the search's order and distances on a hand-made
// board, and the result pages after each call. The tables are made in the test, with step
// tables worked out from the line's slope; when the original disks are there, the tables are
// also read from them and checked against the doc's values and its table of distances.

import { describe, expect, it } from 'vitest';
import type { MapTablesApi, SearchParams } from '../../engine/api';
import { StateBlock } from '../../engine/state/block';
import { Side } from '../../engine/state/units';
import { loadOriginalDisks } from '../../test-support/originals';
import { NEW_FOUNDATIONS } from '../index';
import { mapRoutines as R } from './routines';

const POS = 0xe7b8;
const MAP = 0xedf8;

/** Step tables in the shape the doc describes: 256 along the slope's two axes, at most 255. */
function slopeTables(): { major: Uint8Array; minor: Uint8Array } {
  const major = new Uint8Array(129);
  const minor = new Uint8Array(129);
  for (let i = 0; i <= 128; i++) {
    const h = Math.hypot(128, i);
    major[i] = Math.min(255, Math.round((256 * 128) / h));
    minor[i] = Math.min(255, Math.round((256 * i) / h));
  }
  return { major, minor };
}

function tables(over: Partial<MapTablesApi> = {}): MapTablesApi {
  const { major, minor } = slopeTables();
  return {
    tileHeight: new Uint8Array(128),
    tileElevation: new Uint8Array(128),
    tileCost: new Uint8Array(128),
    positionBase: POS,
    mapBase: MAP,
    slotCounts: [180, 160],
    maxX: 69,
    maxY: 47,
    twoWay: true,
    stepMajor: major,
    stepMinor: minor,
    arcMasks: Uint8Array.from([0x21, 0x28, 0x0a, 0x18, 0x11, 0x14, 0x06, 0x24]),
    ...over,
  };
}

/** A state with every slot of both sides off the map. */
function emptyState(t: MapTablesApi): StateBlock {
  const s = new StateBlock();
  const n = t.slotCounts[0] + t.slotCounts[1];
  for (let i = 0; i < n * 4; i++) if (i % 4 < 2) s.poke(t.positionBase + i, 255);
  return s;
}

function entry(t: MapTablesApi, side: number, slot: number): number {
  return t.positionBase + 4 * (slot + (side === 0 ? 0 : t.slotCounts[0]));
}

function setPos(s: StateBlock, t: MapTablesApi, side: number, slot: number, x: number, y: number, h = 0): void {
  const e = entry(t, side, slot);
  s.poke(e, x);
  s.poke(e + 1, y);
  s.poke(e + 3, h);
}

function mapAddr(t: MapTablesApi, x: number, y: number): number {
  return (t.mapBase + y * (t.maxX + 1) + x) & 0xffff;
}

/** A unit put on the map the way placeUnit does: its position and the occupied flag. */
function put(s: StateBlock, t: MapTablesApi, side: number, slot: number, x: number, y: number): void {
  setPos(s, t, side, slot, x, y);
  const a = mapAddr(t, x, y);
  s.poke(a, s.peek(a) | 0x80);
}

function search(over: Partial<SearchParams>): SearchParams {
  return {
    originSlot: 255, originSide: Side.Whitestone, targetSide: Side.Highlord, x: 0, y: 0,
    budget: 99, facing: 0, arcTest: 128, range: 4, defaultHeight: 5, stopAtFirst: 0, ...over,
  };
}

// The doc's table of distances, dy by dx.
const DISTANCES = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8],
  [1, 1, 2, 3, 4, 5, 6, 7, 8],
  [2, 2, 3, 4, 4, 5, 6, 7, 8],
  [3, 3, 4, 4, 5, 6, 7, 8, 8],
  [4, 4, 4, 5, 5, 6, 7, 8, 9],
  [5, 5, 5, 6, 6, 7, 8, 8, 9],
  [6, 6, 6, 7, 7, 8, 8, 9, 10],
];

/** Every distance of the doc's table, both ways and every sign, from (30, 20). */
function checkDistances(t: MapTablesApi): void {
  for (let dy = 0; dy < DISTANCES.length; dy++) {
    for (let dx = 0; dx < DISTANCES[0]!.length; dx++) {
      for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
        const s = emptyState(t);
        put(s, t, 0, 7, 30 + sx * dx, 20 + sy * dy);
        const hits = R.searchUnits(s, t, search({ x: 30, y: 20, range: 20 }));
        expect(hits, `dx ${dx * sx} dy ${dy * sy}`).toEqual([{ slot: 7, distance: DISTANCES[dy]![dx] }]);
        expect(R.searchReaches(t, 30, 20, 30 + sx * dx, 20 + sy * dy, DISTANCES[dy]![dx]! + 1)).toBe(true);
        expect(R.searchReaches(t, 30, 20, 30 + sx * dx, 20 + sy * dy, DISTANCES[dy]![dx]!)).toBe(dx === 0 && dy === 0);
      }
    }
  }
}

describe('registration', () => {
  it('is the new drawf foundation', () => {
    expect(NEW_FOUNDATIONS.drawf).toBe(R);
  });
});

describe('loadMapTables', () => {
  function files(): { init: Uint8Array; draw: Uint8Array } {
    const init = new Uint8Array(640);
    for (let i = 0; i < 384; i++) init[i] = (i * 7 + 3) & 0xff;
    init[0x182] = 0xb8; init[0x183] = 0xe7;
    init[0x184] = 0xf8; init[0x185] = 0xed;
    init[0x186] = 180; init[0x187] = 160;
    init[0x192] = 69; init[0x193] = 47;
    init[0x199] = 2;
    const draw = new Uint8Array(4735);
    for (let i = 0; i < draw.length; i++) draw[i] = (i * 13 + 1) & 0xff;
    return { init, draw };
  }

  it('reads each field from its address, in the doc order', () => {
    const { init, draw } = files();
    const t = R.loadMapTables(init, draw);
    expect(Object.keys(t)).toEqual(['tileHeight', 'tileElevation', 'tileCost', 'positionBase', 'mapBase',
      'slotCounts', 'maxX', 'maxY', 'twoWay', 'stepMajor', 'stepMinor', 'arcMasks']);
    expect([...t.tileHeight]).toEqual([...init.slice(0, 128)]);
    expect([...t.tileElevation]).toEqual([...init.slice(128, 256)]);
    expect([...t.tileCost]).toEqual([...init.slice(256, 384)]);
    expect(t.positionBase).toBe(0xe7b8);
    expect(t.mapBase).toBe(0xedf8);
    expect(t.slotCounts).toEqual([180, 160]);
    expect([t.maxX, t.maxY, t.twoWay]).toEqual([69, 47, true]);
    expect([...t.stepMajor]).toEqual([...draw.slice(0x179d - 0xd80, 0x179d - 0xd80 + 129)]);
    expect([...t.stepMinor]).toEqual([...draw.slice(0x181d - 0xd80, 0x181d - 0xd80 + 129)]);
    expect([...t.arcMasks]).toEqual([...draw.slice(0x16ca - 0xd80, 0x16ca - 0xd80 + 8)]);
    init[0x199] = 0;
    expect(R.loadMapTables(init, draw).twoWay).toBe(false);
  });

  it('copies the tables', () => {
    const { init, draw } = files();
    const t = R.loadMapTables(init, draw);
    for (const a of [t.tileHeight, t.tileElevation, t.tileCost, t.stepMajor, t.stepMinor, t.arcMasks]) {
      expect(a).toBeInstanceOf(Uint8Array);
      expect(a.buffer).not.toBe(init.buffer);
      expect(a.buffer).not.toBe(draw.buffer);
    }
    init[0] = init[0]! ^ 0xff;
    draw[0x179d - 0xd80] = draw[0x179d - 0xd80]! ^ 0xff;
    expect(t.tileHeight[0]).toBe(3);
    expect(t.stepMajor[0]).toBe(((0x179d - 0xd80) * 13 + 1) & 0xff);
  });

  const disks = loadOriginalDisks();
  const find = (name: string, prefer: 'scenario' | 'gameFront') => {
    if (!disks) return undefined;
    for (const k of [prefer, 'scenario', 'gameFront', 'gameBack'] as const) if (disks[k].has(name)) return disks[k].file(name);
    return undefined;
  };

  it.skipIf(!disks)('gives the doc values from the original files, and the doc distances', () => {
    const draw = find('DRAW.F', 'scenario')!;
    const wl = R.loadMapTables(find('WL.INIT', 'scenario')!, draw);
    expect([wl.positionBase, wl.mapBase, wl.slotCounts, wl.maxX, wl.maxY, wl.twoWay]).toEqual([0xe7b8, 0xedf8, [180, 160], 69, 47, true]);
    expect([...wl.tileCost].every((c) => c === 0)).toBe(true);
    expect([...wl.arcMasks]).toEqual([0x21, 0x28, 0x0a, 0x18, 0x11, 0x14, 0x06, 0x24]);
    expect([wl.stepMajor[1], wl.stepMinor[1]]).toEqual([255, 2]);
    expect([wl.stepMajor[43], wl.stepMinor[43]]).toEqual([243, 82]);
    expect([wl.stepMajor[96], wl.stepMinor[96]]).toEqual([205, 154]);
    expect([wl.stepMajor[128], wl.stepMinor[128]]).toEqual([181, 181]);
    checkDistances(wl);
    const tac = R.loadMapTables(find('TAC.INIT', 'gameFront')!, draw);
    expect([tac.positionBase, tac.mapBase, tac.slotCounts, tac.maxX, tac.maxY, tac.twoWay]).toEqual([0xed08, 0xe485, [30, 30], 19, 9, true]);
  });
});

describe('tile', () => {
  it('gives the map byte less its occupied flag', () => {
    const t = tables();
    const s = emptyState(t);
    s.poke(MAP + 70 * 3 + 5, 0x80 | 17);
    s.poke(MAP + 70 * 3 + 6, 9);
    expect(R.tile(s, t, 5, 3)).toBe(17);
    expect(R.tile(s, t, 6, 3)).toBe(9);
  });

  it('reads any byte for a square off the map', () => {
    const t = tables();
    const s = emptyState(t);
    // Row 48 lies inside the state block, past the map.
    s.poke(MAP + 70 * 48 + 2, 0xc5);
    expect(R.tile(s, t, 2, 48)).toBe(0x45);
    // (255, 255) wraps round to $34B1, below the block: 0, or the stray hook's byte.
    expect(R.tile(s, t, 255, 255)).toBe(0);
    const asked: number[] = [];
    s.stray = (a) => { asked.push(a); return 0xff; };
    expect(R.tile(s, t, 255, 255)).toBe(0x7f);
    expect(asked).toContain(0x34b1);
  });

  it('wraps a map address past $FFFF round to the start of memory', () => {
    const t = tables({ mapBase: 0xfff0, maxX: 255 });
    const s = new StateBlock();
    s.poke(0xfef0, 0x23);
    expect(R.tile(s, t, 0, 255)).toBe(0x23);
  });
});

describe('unitsInSquare', () => {
  it('lists side 0 first, each side in slot order, by position alone', () => {
    const t = tables();
    const s = emptyState(t);
    setPos(s, t, 1, 4, 10, 10);
    setPos(s, t, 0, 9, 10, 10);
    setPos(s, t, 1, 0, 10, 10);
    setPos(s, t, 0, 2, 10, 10);
    setPos(s, t, 0, 3, 10, 11);
    // Past side 1's count: not listed.
    s.poke(t.positionBase + 4 * 340, 10);
    s.poke(t.positionBase + 4 * 340 + 1, 10);
    const units = R.unitsInSquare(s, t, 10, 10);
    expect(units).toEqual([{ side: 0, slot: 2 }, { side: 0, slot: 9 }, { side: 1, slot: 0 }, { side: 1, slot: 4 }]);
    expect(Object.keys(units[0]!)).toEqual(['side', 'slot']);
    expect(R.unitsInSquare(s, t, 11, 10)).toEqual([]);
  });

  it('stops at 128 units, and lists the units off the map for (255, 255)', () => {
    const t = tables();
    const s = emptyState(t);
    setPos(s, t, 0, 5, 1, 1);
    const off = R.unitsInSquare(s, t, 255, 255);
    expect(off.length).toBe(128);
    expect(off[0]).toEqual({ side: 0, slot: 0 });
    expect(off[4]).toEqual({ side: 0, slot: 4 });
    expect(off[5]).toEqual({ side: 0, slot: 6 });
    expect(off[127]).toEqual({ side: 0, slot: 128 });
  });

  it('works out side 1 from the table, as in a battle', () => {
    const t = tables({ positionBase: 0xed08, mapBase: 0xe485, slotCounts: [30, 30], maxX: 19, maxY: 9 });
    const s = emptyState(t);
    setPos(s, t, 1, 0, 3, 4);
    expect(s.peek(0xed08 + 120)).toBe(3);
    expect(R.unitsInSquare(s, t, 3, 4)).toEqual([{ side: 1, slot: 0 }]);
  });
});

describe('placeUnit', () => {
  it('sets the position and the occupied flag, keeping the tile', () => {
    const t = tables();
    const s = emptyState(t);
    const e = entry(t, 1, 3);
    s.poke(e + 2, 44);
    s.poke(e + 3, 0x85);
    s.poke(mapAddr(t, 12, 7), 21);
    const before = s.clone();
    R.placeUnit(s, t, Side.Whitestone, 3, 12, 7);
    expect([s.peek(e), s.peek(e + 1), s.peek(e + 2), s.peek(e + 3)]).toEqual([12, 7, 44, 0x85]);
    expect(s.peek(mapAddr(t, 12, 7))).toBe(0x80 | 21);
    expect(changed(before, s)).toEqual([e, e + 1, mapAddr(t, 12, 7)]);
  });

  it('does nothing for a unit on the map, or a row past the map', () => {
    const t = tables();
    const s = emptyState(t);
    setPos(s, t, 0, 1, 255, 3);
    setPos(s, t, 0, 2, 4, 255);
    const before = s.clone();
    R.placeUnit(s, t, Side.Highlord, 1, 5, 5);
    R.placeUnit(s, t, Side.Highlord, 2, 5, 5);
    R.placeUnit(s, t, Side.Highlord, 0, 5, 48);
    expect(changed(before, s)).toEqual([]);
  });

  it('writes the row only for a column past the map', () => {
    const t = tables();
    const s = emptyState(t);
    const before = s.clone();
    R.placeUnit(s, t, Side.Highlord, 0, 70, 47);
    expect(changed(before, s)).toEqual([entry(t, 0, 0) + 1]);
    expect(s.peek(entry(t, 0, 0))).toBe(255);
    expect(s.peek(entry(t, 0, 0) + 1)).toBe(47);
  });

  it('places at the far corner', () => {
    const t = tables();
    const s = emptyState(t);
    R.placeUnit(s, t, Side.Highlord, 0, 69, 47);
    expect(s.peek(mapAddr(t, 69, 47))).toBe(0x80);
  });
});

describe('removeUnit', () => {
  it('clears the flag only when the square empties', () => {
    const t = tables();
    const s = emptyState(t);
    s.poke(mapAddr(t, 8, 8), 33);
    put(s, t, 0, 4, 8, 8);
    put(s, t, 1, 6, 8, 8);
    R.removeUnit(s, t, Side.Highlord, 4);
    expect([s.peek(entry(t, 0, 4)), s.peek(entry(t, 0, 4) + 1)]).toEqual([255, 255]);
    expect(s.peek(mapAddr(t, 8, 8))).toBe(0x80 | 33);
    R.removeUnit(s, t, Side.Whitestone, 6);
    expect(s.peek(mapAddr(t, 8, 8))).toBe(33);
  });

  it('keeps +2 and +3, and ignores units past the counts', () => {
    const t = tables();
    const s = emptyState(t);
    put(s, t, 1, 2, 3, 3);
    const e = entry(t, 1, 2);
    s.poke(e + 2, 7);
    s.poke(e + 3, 0x81);
    s.poke(t.positionBase + 4 * 340, 3);
    s.poke(t.positionBase + 4 * 340 + 1, 3);
    const before = s.clone();
    R.removeUnit(s, t, Side.Whitestone, 2);
    expect(changed(before, s)).toEqual([e, e + 1, mapAddr(t, 3, 3)]);
    expect([s.peek(e + 2), s.peek(e + 3)]).toEqual([7, 0x81]);
  });

  it('does nothing for a unit off the map or past its edge', () => {
    const t = tables();
    const s = emptyState(t);
    setPos(s, t, 0, 1, 70, 3);
    setPos(s, t, 0, 2, 3, 48);
    const before = s.clone();
    R.removeUnit(s, t, Side.Highlord, 0);
    R.removeUnit(s, t, Side.Highlord, 1);
    R.removeUnit(s, t, Side.Highlord, 2);
    expect(changed(before, s)).toEqual([]);
  });

  it('reaches Whitestone slot 75 through Highlord slot 255', () => {
    const t = tables();
    const s = emptyState(t);
    put(s, t, 1, 75, 6, 6);
    R.removeUnit(s, t, Side.Highlord, 255);
    expect(s.peek(entry(t, 1, 75))).toBe(255);
    expect(s.peek(mapAddr(t, 6, 6))).toBe(0);
  });
});

describe('moveOneSquare', () => {
  const STEPS: [number, number][] = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]];

  it('moves one square in each direction', () => {
    const t = tables();
    for (let d = 0; d < 8; d++) {
      const s = emptyState(t);
      put(s, t, 0, 5, 20, 20);
      const to = R.moveOneSquare(s, t, Side.Highlord, 5, d);
      expect(to).toEqual([20 + STEPS[d]![0], 20 + STEPS[d]![1]]);
      expect([s.peek(entry(t, 0, 5)), s.peek(entry(t, 0, 5) + 1)]).toEqual(to);
      expect(s.peek(mapAddr(t, 20, 20))).toBe(0);
      expect(s.peek(mapAddr(t, to![0], to![1]))).toBe(0x80);
    }
  });

  it('keeps the parts made at the edge', () => {
    const t = tables();
    const s = emptyState(t);
    put(s, t, 0, 0, 10, 0);
    expect(R.moveOneSquare(s, t, Side.Highlord, 0, 1)).toEqual([11, 0]);
    put(s, t, 0, 1, 69, 30);
    expect(R.moveOneSquare(s, t, Side.Highlord, 1, 3)).toEqual([69, 30]);
    put(s, t, 0, 2, 68, 47);
    expect(R.moveOneSquare(s, t, Side.Highlord, 2, 3)).toEqual([69, 47]);
    put(s, t, 0, 3, 0, 47);
    // SW tries y + 1 first, which is impossible on the last row, so x − 1 is not tried.
    expect(R.moveOneSquare(s, t, Side.Highlord, 3, 5)).toEqual([0, 47]);
    put(s, t, 0, 4, 0, 5);
    expect(R.moveOneSquare(s, t, Side.Highlord, 4, 5)).toEqual([0, 6]);
  });

  it('stays put for a direction outside 0–7', () => {
    const t = tables();
    const s = emptyState(t);
    put(s, t, 1, 0, 4, 4);
    const before = s.clone();
    expect(R.moveOneSquare(s, t, Side.Whitestone, 0, 8)).toEqual([4, 4]);
    expect(changed(before, s)).toEqual([]);
  });

  it('leaves the old square flagged when another unit is still there', () => {
    const t = tables();
    const s = emptyState(t);
    put(s, t, 0, 0, 4, 4);
    put(s, t, 1, 0, 4, 4);
    R.moveOneSquare(s, t, Side.Highlord, 0, 2);
    expect(s.peek(mapAddr(t, 4, 4))).toBe(0x80);
    expect(s.peek(mapAddr(t, 5, 4))).toBe(0x80);
  });

  it('refuses side 2 and a slot past the count, but takes the count itself', () => {
    const t = tables({ slotCounts: [4, 3] });
    const s = emptyState(t);
    const before = s.clone();
    expect(R.moveOneSquare(s, t, 2 as Side, 0, 2)).toBeUndefined();
    expect(R.moveOneSquare(s, t, Side.Highlord, 5, 2)).toBeUndefined();
    expect(R.moveOneSquare(s, t, Side.Whitestone, 4, 2)).toBeUndefined();
    expect(changed(before, s)).toEqual([]);
    // Side 0's slot 4 is the entry of side 1's slot 0.
    put(s, t, 1, 0, 9, 9);
    expect(R.moveOneSquare(s, t, Side.Highlord, 4, 4)).toEqual([9, 10]);
    expect(s.peek(entry(t, 1, 0) + 1)).toBe(10);
  });

  it('steps a unit not on the map without writing anything', () => {
    const t = tables();
    const s = emptyState(t);
    setPos(s, t, 0, 1, 255, 3);
    const before = s.clone();
    expect(R.moveOneSquare(s, t, Side.Highlord, 0, 6)).toEqual([254, 255]);
    expect(R.moveOneSquare(s, t, Side.Highlord, 0, 2)).toEqual([255, 255]);
    expect(R.moveOneSquare(s, t, Side.Highlord, 1, 4)).toEqual([255, 4]);
    expect(changed(before, s)).toEqual([]);
  });
});

describe('zoneOfControl', () => {
  it('counts enemy squares around and under a square', () => {
    const t = tables();
    const s = emptyState(t);
    put(s, t, 1, 0, 10, 9); // N
    put(s, t, 1, 1, 11, 9); // NE
    put(s, t, 1, 2, 11, 9);
    put(s, t, 1, 3, 9, 11); // SW
    put(s, t, 0, 0, 9, 10); // W, own
    put(s, t, 1, 4, 10, 10); // centre
    const before = s.clone();
    const z = R.zoneOfControl(s, t, Side.Highlord, 10, 10);
    expect(z).toEqual({ directions: [1, 1, 0, 0, 0, 1, 0, 0], orthogonal: 2, diagonal: 3, total: 4 });
    expect(Object.keys(z)).toEqual(['directions', 'orthogonal', 'diagonal', 'total']);
    expect(changed(before, s)).toEqual([]);
    expect(R.zoneOfControl(s, t, Side.Whitestone, 10, 10)).toEqual(
      { directions: [0, 0, 0, 0, 0, 0, 1, 0], orthogonal: 1, diagonal: 0, total: 1 });
  });

  it('needs the occupied flag and an enemy slot below the count', () => {
    const t = tables();
    const s = emptyState(t);
    setPos(s, t, 1, 0, 10, 9); // no flag
    s.poke(mapAddr(t, 11, 10), 0x80); // flag, nobody there
    s.poke(t.positionBase + 4 * 340, 9); // past the count
    s.poke(t.positionBase + 4 * 340 + 1, 10);
    s.poke(mapAddr(t, 9, 10), 0x80);
    expect(R.zoneOfControl(s, t, Side.Highlord, 10, 10)).toEqual(
      { directions: [0, 0, 0, 0, 0, 0, 0, 0], orthogonal: 0, diagonal: 0, total: 0 });
  });

  it('gives 255 for directions off the edge', () => {
    const t = tables();
    const s = emptyState(t);
    put(s, t, 0, 0, 1, 0);
    expect(R.zoneOfControl(s, t, Side.Whitestone, 0, 0)).toEqual(
      { directions: [255, 255, 1, 0, 0, 255, 255, 255], orthogonal: 1, diagonal: 0, total: 1 });
    expect(R.zoneOfControl(s, t, Side.Whitestone, 69, 47).directions).toEqual([0, 255, 255, 255, 255, 255, 0, 0]);
    expect(R.zoneOfControl(s, t, Side.Whitestone, 68, 46).directions).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
  });

  it('steps a square off the map like any other', () => {
    const t = tables();
    const s = emptyState(t);
    // (254, 254) lies at $EDF8 + 70 × 254 + 254 = $346A after wrapping: the stray hook's.
    s.stray = (a) => (a === ((MAP + 70 * 254 + 254) & 0xffff) ? 0x80 : 0);
    setPos(s, t, 1, 7, 254, 254);
    const z = R.zoneOfControl(s, t, Side.Highlord, 255, 255);
    expect(z).toEqual({ directions: [0, 255, 255, 255, 255, 255, 0, 1], orthogonal: 0, diagonal: 1, total: 1 });
    // Row 48, inside the block past the map.
    const s2 = emptyState(t);
    put(s2, t, 0, 3, 5, 48);
    expect(R.zoneOfControl(s2, t, Side.Whitestone, 5, 47).directions).toEqual([0, 0, 0, 255, 255, 255, 0, 0]);
    expect(R.zoneOfControl(s2, t, Side.Whitestone, 5, 49).total).toBe(1);
  });
});

describe('searchUnits', () => {
  it('gives the doc distances with step tables from the slope', () => {
    checkDistances(tables());
  });

  it('sorts nearest first, keeping the higher slot first at equal distances', () => {
    const t = tables();
    const s = emptyState(t);
    put(s, t, 0, 1, 12, 10); // 2
    put(s, t, 0, 4, 11, 11); // 1
    put(s, t, 0, 6, 10, 10); // 0
    put(s, t, 0, 9, 9, 10); // 1
    put(s, t, 0, 12, 13, 10); // 3
    put(s, t, 0, 14, 14, 10); // 4: out of range 4
    put(s, t, 1, 0, 10, 11); // the other side
    const before = s.clone();
    const hits = R.searchUnits(s, t, search({ x: 10, y: 10 }));
    expect(hits).toEqual([{ slot: 6, distance: 0 }, { slot: 9, distance: 1 }, { slot: 4, distance: 1 },
      { slot: 1, distance: 2 }, { slot: 12, distance: 3 }]);
    expect(Object.keys(hits[0]!)).toEqual(['slot', 'distance']);
    expect(changed(before, s)).toEqual([]);
  });

  it('searches from a unit, of either side, for either side', () => {
    const t = tables();
    const s = emptyState(t);
    put(s, t, 1, 3, 20, 20);
    put(s, t, 1, 8, 21, 21);
    put(s, t, 0, 2, 22, 20);
    expect(R.searchUnits(s, t, search({ originSlot: 3, originSide: Side.Whitestone, targetSide: Side.Whitestone })))
      .toEqual([{ slot: 3, distance: 0 }, { slot: 8, distance: 1 }]);
    expect(R.searchUnits(s, t, search({ originSlot: 3, originSide: Side.Whitestone, targetSide: Side.Highlord })))
      .toEqual([{ slot: 2, distance: 2 }]);
  });

  it('skips a slot whose column is 255 only', () => {
    const t = tables({ slotCounts: [6, 6] });
    const s = emptyState(t);
    setPos(s, t, 0, 0, 255, 3);
    setPos(s, t, 0, 1, 3, 255); // tried: far away, out of range
    setPos(s, t, 0, 2, 3, 3);
    expect(R.searchUnits(s, t, search({ x: 3, y: 3 }))).toEqual([{ slot: 2, distance: 0 }]);
    expect(R.searchUnits(s, t, search({ x: 3, y: 254, range: 2 }))).toEqual([{ slot: 1, distance: 1 }]);
  });

  it('stops at the first unit found, or at 127', () => {
    const t = tables();
    const s = emptyState(t);
    put(s, t, 0, 3, 5, 5);
    put(s, t, 0, 7, 6, 5);
    expect(R.searchUnits(s, t, search({ x: 5, y: 5, stopAtFirst: 128 }))).toEqual([{ slot: 7, distance: 1 }]);
    expect(R.searchUnits(s, t, search({ x: 5, y: 5, stopAtFirst: 127 })).length).toBe(2);
    for (let i = 0; i < 180; i++) setPos(s, t, 0, i, 5, 5);
    const hits = R.searchUnits(s, t, search({ x: 5, y: 5 }));
    expect(hits.length).toBe(127);
    expect(hits[0]).toEqual({ slot: 179, distance: 0 });
    expect(hits[126]).toEqual({ slot: 53, distance: 0 });
  });

  it('keeps distances below the range', () => {
    const t = tables();
    const s = emptyState(t);
    put(s, t, 0, 0, 7, 5);
    expect(R.searchUnits(s, t, search({ x: 5, y: 5, range: 2 }))).toEqual([]);
    expect(R.searchUnits(s, t, search({ x: 5, y: 5, range: 3 }))).toEqual([{ slot: 0, distance: 2 }]);
  });

  it('applies the arc test when it is on', () => {
    const t = tables();
    const s = emptyState(t);
    put(s, t, 0, 0, 10, 5); // north of (10, 10): code 2 + 32 = 34
    put(s, t, 0, 1, 12, 10); // east: code 1 + 4 = 5
    // Strict, facing N ($21): the first pass (to the north unit) is covered: blocked. To the
    // east unit, $21 & 5 = 1: covered too, blocked.
    expect(R.searchUnits(s, t, search({ x: 10, y: 10, range: 9, arcTest: 0 }))).toEqual([]);
    // Strict, facing E ($0A): north 34 & $0A = 2, covered; east 5 & $0A = 0, passes on the
    // first pass; the second pass faces W ($06), from east back: code 1 + 8 = 9, 9 & 6 = 0.
    expect(R.searchUnits(s, t, search({ x: 10, y: 10, range: 9, arcTest: 0, facing: 2 }))).toEqual([{ slot: 1, distance: 2 }]);
    // Lenient, facing N: north is covered by N and by NW ($24 & 34 = 32) and NE ($28 & 34 =
    // 32): blocked. East is covered by N and NW ($24 & 5 = 4) but not NE ($28 & 5 = 0): it
    // passes, and the test is off for the second pass.
    expect(R.searchUnits(s, t, search({ x: 10, y: 10, range: 9, arcTest: 1 }))).toEqual([{ slot: 1, distance: 2 }]);
  });

  it('uses only the first pass when twoWay is off', () => {
    // With the game's masks the second pass always agrees with the first, so a mask that
    // covers every line for facing 4 only (the second pass's facing) tells them apart.
    const arcMasks = Uint8Array.from([0, 0, 0, 0, 0xff, 0, 0, 0]);
    const s = emptyState(tables());
    put(s, tables(), 0, 0, 13, 11);
    const p = search({ x: 10, y: 10, range: 9, arcTest: 0 });
    expect(R.searchUnits(s, tables({ arcMasks }), p)).toEqual([]);
    expect(R.searchUnits(s, tables({ arcMasks, twoWay: false }), p)).toEqual([{ slot: 0, distance: 3 }]);
    // Lenient: the first pass's facing 0 does not cover the line, so the test stays on and
    // the second pass's facing 4 is tested, with 3 and 5 not covering: it passes.
    expect(R.searchUnits(s, tables({ arcMasks }), { ...p, arcTest: 1 })).toEqual([{ slot: 0, distance: 3 }]);
  });

  it('blocks a line on a square above it whose tile costs more than the budget', () => {
    const tileHeight = new Uint8Array(128);
    tileHeight[3] = 10;
    const tileCost = new Uint8Array(128);
    tileCost[3] = 5;
    const t = tables({ tileHeight, tileCost });
    const s = emptyState(t);
    put(s, t, 0, 0, 13, 10);
    s.poke(mapAddr(t, 11, 10), 3);
    // The origin at height 5, the unit at 0: the line runs below 10 over (11, 10).
    expect(R.searchUnits(s, t, search({ x: 10, y: 10, range: 9, budget: 4 }))).toEqual([]);
    expect(R.searchUnits(s, t, search({ x: 10, y: 10, range: 9, budget: 5 }))).toEqual([{ slot: 0, distance: 3 }]);
    // An occupied square counts 6 higher: tile 0 with a unit on it is at height 6.
    tileCost[0] = 1;
    s.poke(mapAddr(t, 11, 10), 0x80);
    expect(R.searchUnits(s, t, search({ x: 10, y: 10, range: 9, budget: 0 }))).toEqual([]);
    expect(R.searchUnits(s, t, search({ x: 10, y: 10, range: 9, budget: 1 }))).toEqual([{ slot: 0, distance: 3 }]);
    // An origin at 99 looks over it both ways: the line is at 66 there, from 99 down on the
    // first pass and from 0 up on the second.
    expect(R.searchUnits(s, t, search({ x: 10, y: 10, range: 9, budget: 0, defaultHeight: 99 })))
      .toEqual([{ slot: 0, distance: 3 }]);
  });
});

describe('searchReaches', () => {
  it('reaches the same square, and stops at the range', () => {
    const t = tables();
    expect(R.searchReaches(t, 5, 5, 5, 5, 0)).toBe(true);
    expect(R.searchReaches(t, 5, 5, 7, 7, 4)).toBe(true);
    expect(R.searchReaches(t, 5, 5, 7, 7, 3)).toBe(false);
    expect(R.searchReaches(t, 5, 5, 6, 5, 0)).toBe(false);
  });
});

describe('the result pages', () => {
  it('start at 0, unwritten, read through stale', () => {
    const asked: number[] = [];
    const p = R.pages((a) => { asked.push(a); return a & 0xff; });
    expect(p.p08.length).toBe(256);
    expect(p.p09.length).toBe(256);
    expect([...p.p08, ...p.p09].every((b) => b === 0)).toBe(true);
    expect(p.read(0x0805)).toBe(5);
    expect(p.read(0x09fe)).toBe(0xfe);
    expect(asked).toEqual([0x0805, 0x09fe]);
    expect(p.read(0x07ff)).toBeUndefined();
    expect(p.read(0x0a00)).toBeUndefined();
    expect(R.pages().read(0x0800)).toBe(0);
  });

  it('list a square\'s units', () => {
    const p = R.pages(() => 77);
    p.square([{ side: 0, slot: 4 }, { side: 1, slot: 9 }]);
    expect([p.p08[0], p.p08[1], p.p08[2], p.p08[128], p.p08[129], p.p08[130], p.p08[255]]).toEqual([0, 1, 255, 4, 9, 255, 255]);
    expect(p.read(0x0802)).toBe(255);
    expect(p.read(0x08ff)).toBe(255);
    expect(p.read(0x0900)).toBe(77);
    const many = Array.from({ length: 130 }, (_, i) => ({ side: (i & 1) as Side, slot: i }));
    p.square(many);
    expect(p.p08[127]).toBe(1);
    expect(p.p08[128]).toBe(0);
    expect(p.p08[255]).toBe(127);
  });

  it('list a search\'s hits, wiping both pages', () => {
    const p = R.pages(() => 77);
    p.square([{ side: 0, slot: 4 }]);
    p.search([{ slot: 12, distance: 0 }, { slot: 3, distance: 2 }]);
    expect(p.p08.every((b) => b === 255)).toBe(true);
    expect([p.p09[0], p.p09[1], p.p09[2], p.p09[3], p.p09[128], p.p09[129], p.p09[130], p.p09[131]])
      .toEqual([2, 12, 3, 255, 255, 0, 2, 255]);
    p.search([]);
    expect(p.p09[0]).toBe(0);
    expect(p.p09[1]).toBe(255);
    expect(p.read(0x0980)).toBe(255);
  });

  it('keep a zone of control in its 11 bytes', () => {
    const p = R.pages(() => 77);
    p.zoc({ directions: [1, 0, 255, 0, 1, 0, 0, 255], orthogonal: 2, diagonal: 0, total: 2 });
    expect([...p.p08.slice(0, 12)]).toEqual([1, 0, 255, 0, 1, 0, 0, 255, 2, 0, 2, 0]);
    expect(p.read(0x080a)).toBe(2);
    expect(p.read(0x080b)).toBe(77);
  });

  it('take a module\'s pokes', () => {
    const p = R.pages(() => 77);
    p.poke(0x0880, 9);
    p.poke(0x0901, 0);
    expect(p.p08[128]).toBe(9);
    expect(p.p09[1]).toBe(0);
    expect(p.read(0x0880)).toBe(9);
    expect(p.read(0x0901)).toBe(0);
    expect(p.read(0x0902)).toBe(77);
  });

  it('are each module\'s own', () => {
    const a = R.pages();
    const b = R.pages();
    a.poke(0x0800, 5);
    expect(b.p08[0]).toBe(0);
  });
});

/** The state block's addresses whose bytes differ, in order. */
function changed(a: StateBlock, b: StateBlock): number[] {
  const out: number[] = [];
  for (let i = 0; i < a.bytes.length; i++) if (a.bytes[i] !== b.bytes[i]) out.push(0xd000 + i);
  return out;
}
