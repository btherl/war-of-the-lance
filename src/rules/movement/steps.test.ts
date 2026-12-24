// D's step rules, checked against docs/rules/movement-steps.md: the movement classes and the
// nation lists; each of the rule's tests in the doc's order, each with an input that only that
// test refuses (the map's edge, the enemy's square, a fleet's water, the sea and the river for
// ground units, the country map's runs and its two kinds of country, the mountains, the citadels,
// the tunnels, what the unit can afford); both stacking limits and the stop value's three values;
// the cost per class and terrain and the loaded carrier's extra point; what the rule reads of
// `look` and of the state, in order and no further than the step gets; the result's exact shape;
// and, on many random states, that the rule writes nothing.
//
// The states are built here: a grassland map, the usual direction table, a country map with no
// country anywhere, and tile codes 40 + t for terrain t (so a tile code is never below 21 unless a
// test asks for one).

import { describe, expect, it } from 'vitest';
import type { MapTablesApi, Mover, SlotRef, SquareLook, Step, StepRules } from '../../engine/api';
import { StateBlock } from '../../engine/state/block';
import { Side, UnitType } from '../../engine/state/units';
import { FOREST_NATIONS, MOUNTAIN_NATIONS, movementClass, stepRule } from './steps';

// The doc's addresses, written out here rather than taken from the code under test.
const MAP = 0xedf8;
const TU = 0xdb6b;
const TERRAIN = TU + 94;
const DX = TU + 687;
const DY = TU + 695;
const SL = 0xd9f6;
const U6 = 0xd5fa;
const COUNTRY_INDEX = 0xe42f;
const COUNTRY_DATA = 0xe23b;
const STATUS = TU + 607;

const DIRS: [number, number][] = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]];
const N = 1, E = 3, S = 5, W = 7;

/** The tile code used for terrain t. */
const code = (t: number) => 40 + t;

// The `StepRules` interface's signatures, pinned.
const rules: StepRules = { movementClass, MOUNTAIN_NATIONS, FOREST_NATIONS, stepRule };

// ---- Helpers ------------------------------------------------------------------------------------

function tables(over: Partial<MapTablesApi> = {}): MapTablesApi {
  return {
    tileHeight: new Uint8Array(128), tileElevation: new Uint8Array(128), tileCost: new Uint8Array(128),
    positionBase: 0xe7b8, mapBase: MAP, slotCounts: [180, 160], maxX: 69, maxY: 47, twoWay: false,
    stepMajor: new Uint8Array(129), stepMinor: new Uint8Array(129), arcMasks: new Uint8Array(8), ...over,
  };
}

/** A grassland map with the usual directions, no country anywhere, and no units. */
function world(): StateBlock {
  const s = new StateBlock();
  for (let t = 0; t <= 30; t++) s.poke(TERRAIN + code(t), t);
  for (let i = 0; i < 70 * 48; i++) s.poke(MAP + i, code(0));
  DIRS.forEach(([dx, dy], i) => { s.poke(DX + i + 1, dx + 1); s.poke(DY + i + 1, dy + 1); });
  // Every column at offset 0, whose run (lo 31) is no country; and the same 255 bytes on.
  s.poke(COUNTRY_DATA, 31);
  s.poke(COUNTRY_DATA + 255, 31);
  return s;
}

const setTile = (s: StateBlock, x: number, y: number, tile: number) => s.poke(MAP + 70 * y + x, tile);
const setTerrain = (s: StateBlock, x: number, y: number, t: number) => setTile(s, x, y, code(t));

/** A column's country runs at offset o (with the 255 the doc adds past column 39). */
function setColumn(s: StateBlock, x: number, o: number, bytes: number[]) {
  s.poke(COUNTRY_INDEX + x, o);
  const base = COUNTRY_DATA + o + (x > 39 ? 255 : 0);
  bytes.forEach((b, i) => s.poke(base + i, b));
}
/** A run byte: hi (0–7) and lo (0–31). */
const run = (hi: number, lo: number) => hi * 32 + lo;
/** A whole column in one country (rows 0–47), then no country. */
const wholeColumn = (s: StateBlock, x: number, country: number, o = 20) =>
  setColumn(s, x, o, [run(7, country), run(7, country), run(7, country), run(7, country), run(7, country), run(7, country), 31]);

/** Slot `slot` of side `side` holds unit `unit` of type `type` (owner `owner`). */
function putUnit(s: StateBlock, side: number, slot: number, unit: number, type: number, owner = side) {
  s.poke(SL + slot + 180 * side, unit);
  s.poke(U6 + unit, type * 3 + owner);
}

const mover = (type: number, more: Partial<Mover> = {}): Mover =>
  ({ side: Side.Highlord, unit: 7, type: type as UnitType, nation: 1, carrying: false, ...more });

interface Look extends SquareLook { calls: string[] }

/** A `look` from a table of squares' lists and a set of squares in the zone of control. */
function look(units: Record<string, readonly SlotRef[]> = {}, zoc: string[] = [], calls: string[] = []): Look {
  return {
    calls,
    units(x, y) { calls.push(`units ${x},${y}`); return units[`${x},${y}`] ?? []; },
    zoc(x, y) { calls.push(`zoc ${x},${y}`); return zoc.includes(`${x},${y}`); },
  };
}

/** One step from (20, 20) east, by default with 6 OP after moving. */
function step(s: StateBlock, m: Mover, l: SquareLook = look(), more: { x?: number; y?: number; dir?: number; op?: number; moved?: boolean; t?: MapTablesApi } = {}): Step {
  return stepRule(s, more.t ?? tables(), m, more.x ?? 20, more.y ?? 20, more.dir ?? E, more.op ?? 6, more.moved ?? true, l);
}

const legal = (x: number, y: number, cost: number, cantStop: boolean): Step => ({ legal: true, x, y, cost, cantStop });
const REFUSED: Step = { legal: false };

/** Units in the target (21, 20) for side `side`: slots 10, 11, … holding units 100, 101, … of the types given. */
function stack(s: StateBlock, types: number[], side = 0): Look {
  const list: SlotRef[] = types.map((ty, i) => {
    putUnit(s, side, 10 + i, 100 + i, ty);
    return { side: side as Side, slot: 10 + i };
  });
  return look({ '21,20': list });
}

// ---- The movement class and the nation lists ------------------------------------------------

describe('the movement class and the nations', () => {
  it('gives each type its class, and 0 to any other number', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((t) => movementClass(t as UnitType))).toEqual([0, 0, 2, 1, 1, 1, 1, 0, 0, 3]);
    for (const t of [-1, 10, 11, 31, 255]) expect(rules.movementClass(t as UnitType)).toBe(0);
  });

  it('lists the mountain and the forest nations in the doc\'s order', () => {
    expect([...MOUNTAIN_NATIONS]).toEqual([0, 5, 6, 21, 24]);
    expect([...FOREST_NATIONS]).toEqual([2, 4, 16, 18]);
  });
});

// ---- The target and the map's edge ----------------------------------------------------------

describe('the target', () => {
  it('steps in each direction by the direction table', () => {
    const s = world();
    DIRS.forEach(([dx, dy], i) => expect(step(s, mover(0), look(), { dir: i + 1 })).toEqual(legal(20 + dx, 20 + dy, 1, false)));
  });

  it('reads the table\'s bytes, less 1, rather than assuming them', () => {
    const s = world();
    s.poke(DX + 4, 3); s.poke(DY + 4, 0); // dir 4 made (+2, −1)
    expect(step(s, mover(0), look(), { dir: 4 })).toEqual(legal(22, 19, 1, false));
    s.poke(DX + 8, 1); s.poke(DY + 8, 1); // dir 8 made (0, 0): the start square itself
    expect(step(s, mover(0), look(), { dir: 8 })).toEqual(legal(20, 20, 1, false));
  });

  it('refuses a target off the map, on each edge, and allows the edge squares', () => {
    const s = world();
    expect(step(s, mover(0), look(), { x: 0, y: 5, dir: W })).toEqual(REFUSED);
    expect(step(s, mover(0), look(), { x: 69, y: 5, dir: E })).toEqual(REFUSED);
    expect(step(s, mover(0), look(), { x: 5, y: 0, dir: N })).toEqual(REFUSED);
    expect(step(s, mover(0), look(), { x: 5, y: 47, dir: S })).toEqual(REFUSED);
    expect(step(s, mover(0), look(), { x: 1, y: 5, dir: W })).toEqual(legal(0, 5, 1, false));
    expect(step(s, mover(0), look(), { x: 68, y: 5, dir: E })).toEqual(legal(69, 5, 1, false));
    expect(step(s, mover(0), look(), { x: 5, y: 1, dir: N })).toEqual(legal(5, 0, 1, false));
    expect(step(s, mover(0), look(), { x: 5, y: 46, dir: S })).toEqual(legal(5, 47, 1, false));
  });

  it('takes the edge from the tables', () => {
    const s = world();
    const t = tables({ maxX: 20, maxY: 21 });
    expect(step(s, mover(0), look(), { t, dir: E })).toEqual(REFUSED);
    expect(step(s, mover(0), look(), { t, dir: S })).toEqual(legal(20, 21, 1, false));
    expect(step(s, mover(0), look(), { t, x: 20, y: 21, dir: S })).toEqual(REFUSED);
  });
});

// ---- The target's units ---------------------------------------------------------------------

describe('the target\'s units', () => {
  it('refuses a square whose first unit is the enemy\'s', () => {
    const s = world();
    putUnit(s, 1, 3, 50, 7);
    const l = look({ '21,20': [{ side: Side.Whitestone, slot: 3 }] });
    expect(step(s, mover(0), l)).toEqual(REFUSED);
    expect(step(s, mover(0, { side: Side.Whitestone }), l)).toEqual(legal(21, 20, 1, false));
  });

  it('looks only at the first entry\'s side', () => {
    const s = world();
    putUnit(s, 0, 3, 50, 7);
    putUnit(s, 1, 4, 51, 7);
    const l = look({ '21,20': [{ side: Side.Highlord, slot: 3 }, { side: Side.Whitestone, slot: 4 }] });
    expect(step(s, mover(0), l)).toEqual(legal(21, 20, 1, false));
    expect(step(s, mover(0, { side: Side.Whitestone }), l)).toEqual(REFUSED);
  });

  it('looks up every entry\'s unit as a slot of the first entry\'s side', () => {
    const s = world();
    // Slot 4 of the Highlord holds an infantry, slot 4 of Whitestone a leader.
    putUnit(s, 0, 3, 50, 0);
    putUnit(s, 0, 4, 51, 0);
    putUnit(s, 1, 4, 52, 7, 1);
    const l = look({ '21,20': [{ side: Side.Highlord, slot: 3 }, { side: Side.Whitestone, slot: 4 }] });
    // Read as the Highlord's: three big units with the mover, so it can't stop.
    expect(step(s, mover(0), l)).toEqual(legal(21, 20, 1, true));
  });
});

// ---- Stacking and the stop value ------------------------------------------------------------

describe('stacking', () => {
  it('counts infantry, cavalry and Draconians as big units: at most 2', () => {
    for (const [a, b] of [[0, 1], [1, 8], [8, 0]]) {
      const s = world();
      expect(step(s, mover(0), stack(s, [a!, b!]))).toEqual(legal(21, 20, 1, true));
    }
    for (const m of [0, 1, 8]) {
      const s = world();
      expect(step(s, mover(m), stack(s, [0, 7]))).toEqual(legal(21, 20, 1, false));
    }
  });

  it('allows 3 big units in a port city or a fortified city, not 4', () => {
    for (const t of [9, 18]) {
      const s = world();
      setTerrain(s, 21, 20, t);
      expect(step(s, mover(0), stack(s, [0, 1]))).toEqual(legal(21, 20, 1, false));
      const s2 = world();
      setTerrain(s2, 21, 20, t);
      expect(step(s2, mover(0), stack(s2, [0, 1, 8]))).toEqual(legal(21, 20, 1, true));
    }
    for (const t of [8, 10, 17, 19]) {
      const s = world();
      setTerrain(s, 21, 20, t);
      // A pegasus counts as no big unit, so 3 listed infantry break the limit of 2 here.
      expect(step(s, mover(3), stack(s, [0, 0, 0]))).toEqual(legal(21, 20, 1, true));
    }
  });

  it('counts pegasi, griffons and dragons as fliers: at most 2', () => {
    for (const m of [3, 4, 5]) {
      const s = world();
      expect(step(s, mover(m), stack(s, [3, 5]))).toEqual(legal(21, 20, 1, true));
      const s2 = world();
      expect(step(s2, mover(m), stack(s2, [4, 7]))).toEqual(legal(21, 20, 1, false));
    }
  });

  it('counts leaders, wizards, citadels and fleets against neither limit', () => {
    for (const m of [2, 6, 7, 9]) {
      const s = world();
      // Grassland under tile code 5, water for the fleet. Two big units and two fliers listed:
      // full but not over.
      s.poke(TERRAIN + 5, 0);
      setTile(s, 21, 20, 5);
      expect(step(s, mover(m), stack(s, [0, 0, 3, 3, 2, 6, 7, 9]))).toEqual(legal(21, 20, 1, false));
    }
    const s = world();
    expect(step(s, mover(0), stack(s, [0, 6, 6, 6, 2, 2, 7, 9, 9]))).toEqual(legal(21, 20, 1, false));
  });

  it('counts a listed unit\'s type from its byte ÷ 3, any owner', () => {
    const s = world();
    // Types from bytes 2 (0, owner 2), 5 (1, owner 2) and 26 (8, owner 2).
    const l = look({ '21,20': [{ side: Side.Highlord, slot: 1 }, { side: Side.Highlord, slot: 2 }] });
    s.poke(SL + 1, 60); s.poke(U6 + 60, 2);
    s.poke(SL + 2, 61); s.poke(U6 + 61, 26);
    expect(step(s, mover(3), l)).toEqual(legal(21, 20, 1, false));
    expect(step(s, mover(0), l)).toEqual(legal(21, 20, 1, true));
    s.poke(U6 + 61, 6); // type 2, a fleet: not big
    expect(step(s, mover(0), l)).toEqual(legal(21, 20, 1, false));
    s.poke(U6 + 61, 9); // type 3, a pegasus: not big
    expect(step(s, mover(0), l)).toEqual(legal(21, 20, 1, false));
    s.poke(U6 + 61, 24); // type 8 again
    expect(step(s, mover(0), l)).toEqual(legal(21, 20, 1, true));
    s.poke(U6 + 61, 27); // type 9
    expect(step(s, mover(0), l)).toEqual(legal(21, 20, 1, false));
  });

  it('finds Whitestone\'s slots 180 on from the Highlord\'s', () => {
    const s = world();
    // Two leaders in Whitestone's slots 10 and 11; unit 0 (byte 0) is an infantry.
    const l = stack(s, [7, 7], 1);
    expect(step(s, mover(0, { side: Side.Whitestone }), l)).toEqual(legal(21, 20, 1, false));
    putUnit(s, 1, 11, 101, 0);
    putUnit(s, 1, 10, 100, 1);
    expect(step(s, mover(0, { side: Side.Whitestone }), l)).toEqual(legal(21, 20, 1, true));
  });

  it('does not count the mover twice', () => {
    const s = world();
    const l = stack(s, [0, 0]);
    // The mover is unit 101, listed second.
    expect(step(s, mover(0, { unit: 101 }), l)).toEqual(legal(21, 20, 1, false));
    expect(step(s, mover(0, { unit: 100 }), l)).toEqual(legal(21, 20, 1, false));
    expect(step(s, mover(0, { unit: 102 }), l)).toEqual(legal(21, 20, 1, true));
  });

  // The rules fix `stack-limits` is not asked during the step (the rule has no context): with it
  // on or off, a 2 passes here; the fix acts where the phase checks a square's stacking.
  it('gives a stop value of 2 when both limits break, which passes the last-OP test', () => {
    const s = world();
    const l = stack(s, [0, 0, 3, 3, 3]);
    expect(step(s, mover(0), l)).toEqual(legal(21, 20, 1, true));
    // Cost equal to OP: a 2 is not exactly 1, so the step is allowed.
    expect(step(s, mover(0), l, { op: 1 })).toEqual(legal(21, 20, 1, true));
    // One limit only: a 1, refused on the last OP.
    const s2 = world();
    const l2 = stack(s2, [0, 0]);
    expect(step(s2, mover(0), l2, { op: 1 })).toEqual(REFUSED);
    expect(step(s2, mover(0), l2, { op: 2 })).toEqual(legal(21, 20, 1, true));
  });

  it('makes the stop value 1 with 10 or more units listed, and lists 11 at most', () => {
    const s = world();
    // 9 leaders: no limit broken.
    expect(step(s, mover(0), stack(s, [7, 7, 7, 7, 7, 7, 7, 7, 7]), { op: 1 })).toEqual(legal(21, 20, 1, false));
    const s2 = world();
    expect(step(s2, mover(0), stack(s2, [7, 7, 7, 7, 7, 7, 7, 7, 7, 7]))).toEqual(legal(21, 20, 1, true));
    expect(step(s2, mover(0), stack(s2, [7, 7, 7, 7, 7, 7, 7, 7, 7, 7]), { op: 1 })).toEqual(REFUSED);
    // Both limits broken with 10 listed: the 2 becomes 1, refused on the last OP.
    const s3 = world();
    expect(step(s3, mover(0), stack(s3, [0, 0, 3, 3, 3, 7, 7, 7, 7, 7]), { op: 1 })).toEqual(REFUSED);
    // A fleet listed twelfth is not seen: the river stays closed to a ground unit.
    const s4 = world();
    setTerrain(s4, 21, 20, 7);
    expect(step(s4, mover(0), stack(s4, [7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 2]))).toEqual(REFUSED);
    const s5 = world();
    setTerrain(s5, 21, 20, 7);
    expect(step(s5, mover(0), stack(s5, [7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 2, 7]))).toEqual(legal(21, 20, 1, true));
  });
});

// ---- Terrain: water, the sea, the river ---------------------------------------------------------

describe('a fleet\'s water', () => {
  it('lets a fleet into river, port city, coast, sea and the Maelstrom only', () => {
    for (let t = 0; t <= 21; t++) {
      const s = world();
      setTerrain(s, 21, 20, t);
      const ok = t === 7 || (t >= 9 && t <= 12);
      expect(step(s, mover(2), look()), `terrain ${t}`).toEqual(ok ? legal(21, 20, 1, false) : REFUSED);
    }
  });

  it('lets a fleet into any square whose tile code is below 21', () => {
    const s = world();
    s.poke(TERRAIN + 20, 0); s.poke(TERRAIN + 21, 0); s.poke(TERRAIN + 0, 19);
    setTile(s, 21, 20, 20);
    expect(step(s, mover(2), look())).toEqual(legal(21, 20, 1, false));
    setTile(s, 21, 20, 0);
    expect(step(s, mover(2), look())).toEqual(legal(21, 20, 1, false));
    setTile(s, 21, 20, 21);
    expect(step(s, mover(2), look())).toEqual(REFUSED);
    // Bit 7 (the occupied flag) is not part of the tile code.
    setTile(s, 21, 20, 20 + 128);
    expect(step(s, mover(2), look())).toEqual(legal(21, 20, 1, false));
  });

  it('tests the fleet\'s water for type 2 only', () => {
    for (const ty of [1, 3]) {
      const s = world();
      setTerrain(s, 21, 20, 8);
      expect(step(s, mover(ty), look())).toEqual(legal(21, 20, 1, false));
    }
  });
});

describe('the sea and ground units', () => {
  it('keeps ground units off coast, sea and the Maelstrom, and lets them into a port city and a glacier', () => {
    for (const ty of [0, 1, 7, 8]) {
      for (const t of [10, 11, 12]) {
        const s = world();
        setTerrain(s, 21, 20, t);
        expect(step(s, mover(ty), look())).toEqual(REFUSED);
      }
      for (const t of [9, 13]) {
        const s = world();
        setTerrain(s, 21, 20, t);
        expect(step(s, mover(ty), look())).toEqual(legal(21, 20, 1, false));
      }
    }
  });

  it('keeps ground units off marsh, desert and any higher number, not a fortified city', () => {
    for (const t of [19, 20, 21, 30]) {
      const s = world();
      setTerrain(s, 21, 20, t);
      expect(step(s, mover(0), look())).toEqual(REFUSED);
      expect(step(s, mover(5), look())).toEqual(legal(21, 20, 1, false));
      expect(step(s, mover(9), look())).toEqual(legal(21, 20, 1, false));
    }
    const s = world();
    setTerrain(s, 21, 20, 18);
    expect(step(s, mover(0), look())).toEqual(legal(21, 20, 1, false));
  });

  it('lets a ground unit cross a river only where a fleet of its side is listed', () => {
    const s = world();
    setTerrain(s, 21, 20, 7);
    expect(step(s, mover(0), look())).toEqual(REFUSED);
    expect(step(s, mover(0), stack(s, [7]))).toEqual(REFUSED);
    expect(step(s, mover(0), stack(s, [2]))).toEqual(legal(21, 20, 1, false));
    // The mover itself is never counted, even a fleet's number.
    expect(step(s, mover(0, { unit: 100 }), stack(s, [2]))).toEqual(REFUSED);
    expect(step(s, mover(4), look())).toEqual(legal(21, 20, 1, false));
    expect(step(s, mover(9), look())).toEqual(legal(21, 20, 1, false));
  });

  it('lets air units and wizards over the sea but not stop there; a fleet may stop', () => {
    for (const t of [10, 11, 12]) {
      for (const ty of [3, 4, 5, 6, 9]) {
        const s = world();
        setTerrain(s, 21, 20, t);
        expect(step(s, mover(ty), look())).toEqual(legal(21, 20, 1, true));
        expect(step(s, mover(ty), look(), { op: 1 })).toEqual(REFUSED);
        expect(step(s, mover(ty), look(), { op: 0, moved: false })).toEqual(legal(21, 20, 0, true));
      }
      const s = world();
      setTerrain(s, 21, 20, t);
      expect(step(s, mover(2), look(), { op: 1 })).toEqual(legal(21, 20, 1, false));
    }
    for (const t of [9, 13]) {
      const s = world();
      setTerrain(s, 21, 20, t);
      expect(step(s, mover(3), look(), { op: 1 })).toEqual(legal(21, 20, 1, false));
    }
  });
});

// ---- The country ----------------------------------------------------------------------------

describe('the country', () => {
  it('reads a column\'s runs: each hi + 1 rows, 15 more for lo 30, lo 31 the rest', () => {
    const s = world();
    // Column 21: rows 0–1 country 3, rows 2–17 none (lo 30), rows 18–25 country 4, the rest none.
    setColumn(s, 21, 40, [run(1, 3), run(0, 30), run(7, 4), 31]);
    s.poke(STATUS + 3, 100); s.poke(STATUS + 4, 149); s.poke(STATUS + 30, 100); s.poke(STATUS + 27, 100);
    const at = (y: number) => step(s, mover(0), look(), { y, dir: E });
    expect(at(0)).toEqual(REFUSED);
    expect(at(1)).toEqual(REFUSED);
    expect(at(2)).toEqual(legal(21, 2, 1, false));
    expect(at(17)).toEqual(legal(21, 17, 1, false));
    expect(at(18)).toEqual(REFUSED);
    expect(at(25)).toEqual(REFUSED);
    expect(at(26)).toEqual(legal(21, 26, 1, false));
    expect(at(47)).toEqual(legal(21, 47, 1, false));
  });

  it('ends at lo 31 with no country, whatever its hi', () => {
    const s = world();
    setColumn(s, 21, 40, [run(0, 3), run(3, 31), run(7, 4)]);
    s.poke(STATUS + 3, 100); s.poke(STATUS + 4, 100); s.poke(STATUS + 31, 100);
    expect(step(s, mover(0), look(), { y: 0 })).toEqual(REFUSED);
    expect(step(s, mover(0), look(), { y: 1 })).toEqual(legal(21, 1, 1, false));
    expect(step(s, mover(0), look(), { y: 40 })).toEqual(legal(21, 40, 1, false));
  });

  it('adds 255 to the address past column 39', () => {
    const s = world();
    s.poke(STATUS + 3, 100);
    // Column 40's offset 10 reads at $E23B + 265; a trap of country 3 at $E23B + 10 and + 9.
    setColumn(s, 40, 10, [31]);
    s.poke(COUNTRY_DATA + 10, run(7, 3)); s.poke(COUNTRY_DATA + 9, run(7, 3));
    expect(step(s, mover(0), look(), { x: 39, y: 5 })).toEqual(legal(40, 5, 1, false));
    // Column 39 reads at the offset itself.
    s.poke(COUNTRY_INDEX + 39, 10);
    expect(step(s, mover(0), look(), { x: 38, y: 5 })).toEqual(REFUSED);
    s.poke(COUNTRY_DATA + 10, 31);
    expect(step(s, mover(0), look(), { x: 38, y: 5 })).toEqual(legal(39, 5, 1, false));
    // Column 40 with country 3 at its own place.
    s.poke(COUNTRY_DATA + 265, run(7, 3));
    expect(step(s, mover(0), look(), { x: 39, y: 5 })).toEqual(REFUSED);
  });

  it('refuses a neutral country (status byte 100–149) to all but a fleet on its coast', () => {
    for (const [byte, open] of [[0, true], [99, true], [100, false], [149, false], [150, true], [255, true]] as const) {
      const s = world();
      wholeColumn(s, 21, 6);
      s.poke(STATUS + 6, byte);
      expect(step(s, mover(0), look()), `byte ${byte}`).toEqual(open ? legal(21, 20, 1, false) : REFUSED);
      expect(step(s, mover(5), look())).toEqual(open ? legal(21, 20, 1, false) : REFUSED);
    }
    const s = world();
    wholeColumn(s, 21, 6);
    s.poke(STATUS + 6, 120);
    for (const t of [7, 9, 11, 12]) {
      setTerrain(s, 21, 20, t);
      expect(step(s, mover(2), look()), `fleet on ${t}`).toEqual(REFUSED);
    }
    setTerrain(s, 21, 20, 10);
    expect(step(s, mover(2), look())).toEqual(legal(21, 20, 1, false));
    expect(step(s, mover(3), look())).toEqual(REFUSED);
    expect(step(s, mover(9), look())).toEqual(REFUSED);
  });

  it('reads the status of countries 0, 26, 28 and 29 like any other', () => {
    for (const c of [0, 26, 28, 29]) {
      const s = world();
      wholeColumn(s, 21, c);
      s.poke(STATUS + c, 100);
      expect(step(s, mover(0), look()), `country ${c}`).toEqual(REFUSED);
    }
  });

  it('opens the Clerist Tower (country 25) once unit 200 belongs to a side, whatever its status', () => {
    for (const [byte, open] of [[0, true], [1, true], [2, false], [3, false], [5, false], [255, false]] as const) {
      const s = world();
      wholeColumn(s, 21, 25);
      s.poke(STATUS + 25, byte === 0 ? 100 : 0);
      s.poke(U6 + 200, byte);
      expect(step(s, mover(0), look()), `byte ${byte}`).toEqual(open ? legal(21, 20, 1, false) : REFUSED);
    }
    const s = world();
    wholeColumn(s, 21, 25);
    s.poke(U6 + 200, 2);
    setTerrain(s, 21, 20, 10);
    expect(step(s, mover(2), look())).toEqual(REFUSED); // no coast exception at the tower
  });

  it('tests no country at 27 nor at lo 30', () => {
    const s = world();
    s.poke(STATUS + 27, 100); s.poke(STATUS + 30, 100);
    wholeColumn(s, 21, 27);
    expect(step(s, mover(0), look())).toEqual(legal(21, 20, 1, false));
    setColumn(s, 21, 30, [run(7, 30), run(7, 30)]);
    expect(step(s, mover(0), look())).toEqual(legal(21, 20, 1, false));
  });
});

// ---- Mountains, citadels, tunnels -------------------------------------------------------------

describe('mountains, citadels and tunnels', () => {
  it('lets only the mountain nations\' ground units into mountains', () => {
    for (let nation = 0; nation < 32; nation++) {
      const s = world();
      setTerrain(s, 21, 20, 3);
      const ok = [0, 5, 6, 21, 24].includes(nation);
      for (const ty of [0, 1, 7, 8]) {
        expect(step(s, mover(ty, { nation }), look()), `nation ${nation}`).toEqual(ok ? legal(21, 20, 1, false) : REFUSED);
      }
      for (const ty of [3, 5, 6, 9]) expect(step(s, mover(ty, { nation }), look())).toEqual(legal(21, 20, 1, false));
    }
    const s = world();
    setTerrain(s, 21, 20, 4);
    expect(step(s, mover(0), look())).toEqual(legal(21, 20, 1, false));
    // A fleet into a mountain square whose tile code is below 21.
    s.poke(TERRAIN + 3, 3);
    setTile(s, 21, 20, 3);
    expect(step(s, mover(2), look())).toEqual(legal(21, 20, 1, false));
  });

  it('keeps a citadel out of tunnels, tunnel entrances and dwarven forts', () => {
    for (const [from, t] of [[6, 5], [0, 6], [6, 15]]) {
      const s = world();
      setTerrain(s, 20, 20, from!);
      setTerrain(s, 21, 20, t!);
      expect(step(s, mover(6), look())).toEqual(REFUSED);
      expect(step(s, mover(5), look())).toEqual(legal(21, 20, 1, false));
      expect(step(s, mover(7), look())).toEqual(legal(21, 20, 1, false));
    }
    for (const t of [4, 14, 16]) {
      const s = world();
      setTerrain(s, 21, 20, t);
      expect(step(s, mover(6), look())).toEqual(legal(21, 20, 1, false));
    }
  });

  it('joins dwarven forts and tunnels only to each other and to tunnel entrances', () => {
    const open = new Set(['15,5', '15,6', '5,15', '5,6', '6,0', '6,5', '6,6', '6,15', '0,0', '0,6']);
    for (const from of [0, 5, 6, 15]) {
      for (const t of [0, 5, 6, 15]) {
        for (const ty of [0, 5, 9]) {
          const s = world();
          setTerrain(s, 20, 20, from);
          setTerrain(s, 21, 20, t);
          expect(step(s, mover(ty), look()), `${from} to ${t}`).toEqual(open.has(`${from},${t}`) ? legal(21, 20, 1, false) : REFUSED);
        }
      }
    }
    // Leaving a dwarven fort or a tunnel for any other terrain.
    for (const t of [1, 2, 4, 14, 16]) {
      for (const from of [5, 15]) {
        const s = world();
        setTerrain(s, 20, 20, from);
        setTerrain(s, 21, 20, t);
        expect(step(s, mover(5), look())).toEqual(REFUSED);
      }
    }
    // Into a dwarven fort or a tunnel from any other terrain.
    for (const from of [1, 2, 4, 14, 16]) {
      for (const t of [5, 15]) {
        const s = world();
        setTerrain(s, 20, 20, from);
        setTerrain(s, 21, 20, t);
        expect(step(s, mover(5), look())).toEqual(REFUSED);
      }
    }
  });
});

// ---- The cost and what the unit can afford ----------------------------------------------------

describe('the cost', () => {
  it('costs a ground unit 1 more into forest unless its nation is a forest nation', () => {
    for (let nation = 0; nation < 32; nation++) {
      const s = world();
      setTerrain(s, 21, 20, 2);
      const extra = [2, 4, 16, 18].includes(nation) ? 0 : 1;
      for (const ty of [0, 1, 7, 8]) expect(step(s, mover(ty, { nation }), look())).toEqual(legal(21, 20, 1 + extra, false));
      for (const ty of [3, 6, 9]) expect(step(s, mover(ty, { nation }), look())).toEqual(legal(21, 20, 1, false));
    }
    for (const t of [1, 3, 4]) {
      const s = world();
      setTerrain(s, 21, 20, t);
      expect(step(s, mover(0, { nation: 0 }), look())).toEqual(legal(21, 20, 1, false));
    }
  });

  it('costs 3 more from a square in the zone of control into another', () => {
    const s = world();
    expect(step(s, mover(0), look({}, ['20,20', '21,20']))).toEqual(legal(21, 20, 4, false));
    expect(step(s, mover(0), look({}, ['20,20']))).toEqual(legal(21, 20, 1, false));
    expect(step(s, mover(0), look({}, ['21,20']))).toEqual(legal(21, 20, 1, false));
    setTerrain(s, 21, 20, 2);
    expect(step(s, mover(0), look({}, ['20,20', '21,20']))).toEqual(legal(21, 20, 5, false));
    expect(step(s, mover(9), look({}, ['20,20', '21,20']))).toEqual(legal(21, 20, 4, false));
  });

  it('costs a loaded pegasus or griffon 1 more, and no other carrier', () => {
    const s = world();
    expect(step(s, mover(3, { carrying: true }), look())).toEqual(legal(21, 20, 2, false));
    expect(step(s, mover(4, { carrying: true }), look())).toEqual(legal(21, 20, 2, false));
    expect(step(s, mover(3), look())).toEqual(legal(21, 20, 1, false));
    for (const ty of [0, 5, 6, 7, 9]) expect(step(s, mover(ty, { carrying: true }), look())).toEqual(legal(21, 20, 1, false));
    setTerrain(s, 21, 20, 11);
    expect(step(s, mover(2, { carrying: true }), look())).toEqual(legal(21, 20, 1, false));
    // Every extra at once: a griffon over forest is class 1, so only the zone and the cargo.
    setTerrain(s, 21, 20, 2);
    expect(step(s, mover(4, { carrying: true }), look({}, ['20,20', '21,20']))).toEqual(legal(21, 20, 5, false));
  });
});

describe('what the unit can afford', () => {
  it('refuses a cost above the OP after moving', () => {
    const s = world();
    const zoc = look({}, ['20,20', '21,20']);
    expect(step(s, mover(0), zoc, { op: 3 })).toEqual(REFUSED);
    expect(step(s, mover(0), zoc, { op: 4 })).toEqual(legal(21, 20, 4, false));
    expect(step(s, mover(0), zoc, { op: 5 })).toEqual(legal(21, 20, 4, false));
  });

  it('allows a first step whatever it costs, for the OP there is', () => {
    const s = world();
    const zoc = look({}, ['20,20', '21,20']);
    expect(step(s, mover(0), zoc, { op: 3, moved: false })).toEqual(legal(21, 20, 3, false));
    expect(step(s, mover(0), zoc, { op: 0, moved: false })).toEqual(legal(21, 20, 0, false));
    expect(step(s, mover(0), look(), { op: 0, moved: false })).toEqual(legal(21, 20, 0, false));
    expect(step(s, mover(0), look(), { op: -2, moved: false })).toEqual(legal(21, 20, -2, false));
    expect(step(s, mover(0), look(), { op: 0, moved: true })).toEqual(REFUSED);
  });

  it('refuses a step onto a square it can\'t stop on with its last OP, moved or not', () => {
    for (const moved of [true, false]) {
      const s = world();
      const l = stack(s, [0, 0]);
      expect(step(s, mover(0), l, { op: 1, moved })).toEqual(REFUSED);
      expect(step(s, mover(0), l, { op: 2, moved })).toEqual(legal(21, 20, 1, true));
    }
    // A first step that costs more than the OP left is cut to the OP, and allowed.
    const s = world();
    const l = stack(s, [0, 0]);
    expect(step(s, mover(0), l, { op: 0, moved: false })).toEqual(legal(21, 20, 0, true));
  });
});

// ---- What the rule reads, and the result's shape ----------------------------------------------

/** A state block that logs its reads, into the same log as a `look`. */
class LoggedState extends StateBlock {
  log: string[] = [];
  override peek(addr: number): number {
    this.log.push(`peek ${addr.toString(16)}`);
    return super.peek(addr);
  }
  override poke(addr: number, value: number): void {
    this.log.push(`poke ${addr.toString(16)}`);
    super.poke(addr, value);
  }
}

function logged(s: StateBlock): LoggedState {
  const l = new LoggedState(s.bytes);
  l.log = [];
  return l;
}

/** A list whose entries log every field read. */
function watchedList(entries: SlotRef[], log: string[]): SlotRef[] {
  return entries.map((e, i) => new Proxy(e, {
    get(target, key) { log.push(`entry ${i}.${String(key)}`); return Reflect.get(target, key); },
  }));
}

const hex = (a: number) => `peek ${a.toString(16)}`;

describe('what the rule reads', () => {
  it('reads in the doc\'s order on a full step', () => {
    const base = world();
    wholeColumn(base, 21, 6);
    s0Units(base);
    const s = logged(base);
    const entries = watchedList([{ side: Side.Highlord, slot: 10 }, { side: Side.Whitestone, slot: 11 }], s.log);
    const l = look({ '21,20': entries }, [], s.log);
    expect(step(s, mover(0), l)).toEqual(legal(21, 20, 1, false));
    expect(s.log).toEqual([
      hex(MAP + 70 * 20 + 20), hex(TERRAIN + code(0)),
      'zoc 20,20',
      hex(DX + E), hex(DY + E),
      'units 21,20', 'entry 0.side',
      hex(MAP + 70 * 20 + 21), hex(TERRAIN + code(0)),
      'entry 0.slot', hex(SL + 10), hex(U6 + 100), 'entry 1.slot', hex(SL + 11), hex(U6 + 101),
      hex(COUNTRY_INDEX + 21), hex(COUNTRY_DATA + 20), hex(COUNTRY_DATA + 21), hex(COUNTRY_DATA + 22),
      hex(STATUS + 6),
      'zoc 21,20',
    ]);
  });

  it('reads nothing of the list but the first entry\'s side when the enemy is there', () => {
    const s = logged(world());
    const entries = watchedList([{ side: Side.Whitestone, slot: 10 }, { side: Side.Highlord, slot: 11 }], s.log);
    expect(step(s, mover(0), look({ '21,20': entries }, [], s.log))).toEqual(REFUSED);
    expect(s.log).toEqual([hex(MAP + 1420), hex(TERRAIN + code(0)), 'zoc 20,20', hex(DX + E), hex(DY + E), 'units 21,20', 'entry 0.side']);
  });

  it('asks nothing more off the map', () => {
    const s = logged(world());
    expect(step(s, mover(0), look({}, [], s.log), { x: 69, y: 3 })).toEqual(REFUSED);
    expect(s.log).toEqual([hex(MAP + 210 + 69), hex(TERRAIN + code(0)), 'zoc 69,3', hex(DX + E), hex(DY + E)]);
  });

  it('reads no slot for an empty target, and the Clerist Tower\'s unit instead of a status', () => {
    const base = world();
    wholeColumn(base, 21, 25);
    const s = logged(base);
    expect(step(s, mover(0), look({}, [], s.log))).toEqual(legal(21, 20, 1, false));
    expect(s.log).toEqual([
      hex(MAP + 1420), hex(TERRAIN + code(0)), 'zoc 20,20', hex(DX + E), hex(DY + E), 'units 21,20',
      hex(MAP + 1421), hex(TERRAIN + code(0)),
      hex(COUNTRY_INDEX + 21), hex(COUNTRY_DATA + 20), hex(COUNTRY_DATA + 21), hex(COUNTRY_DATA + 22),
      hex(U6 + 200), 'zoc 21,20',
    ]);
  });

  it('reads no further than the test that refuses', () => {
    // A fleet on grassland: refused at its water, before the country map.
    const s = logged(world());
    expect(step(s, mover(2), look({}, [], s.log))).toEqual(REFUSED);
    expect(s.log).toEqual([
      hex(MAP + 1420), hex(TERRAIN + code(0)), 'zoc 20,20', hex(DX + E), hex(DY + E), 'units 21,20',
      hex(MAP + 1421), hex(TERRAIN + code(0)),
    ]);
    // A ground unit into a neutral country: refused at its status, before the target's zone.
    const base = world();
    wholeColumn(base, 21, 6);
    base.poke(STATUS + 6, 100);
    const s2 = logged(base);
    expect(step(s2, mover(0), look({}, [], s2.log))).toEqual(REFUSED);
    expect(s2.log.slice(-5)).toEqual([
      hex(COUNTRY_INDEX + 21), hex(COUNTRY_DATA + 20), hex(COUNTRY_DATA + 21), hex(COUNTRY_DATA + 22), hex(STATUS + 6),
    ]);
  });

  it('asks the target\'s zone of control only once past the country', () => {
    for (const [t, ty] of [[11, 0], [8, 2], [7, 0]] as const) {
      const s = world();
      setTerrain(s, 21, 20, t);
      const l = look();
      expect(step(s, mover(ty), l)).toEqual(REFUSED);
      expect(l.calls).toEqual(['zoc 20,20', 'units 21,20']);
    }
    const s = world();
    wholeColumn(s, 21, 6);
    s.poke(STATUS + 6, 100);
    const l = look();
    expect(step(s, mover(0), l)).toEqual(REFUSED);
    expect(l.calls).toEqual(['zoc 20,20', 'units 21,20']);
    // Refused after the country (a mountain): both zones asked.
    const s2 = world();
    setTerrain(s2, 21, 20, 3);
    const l2 = look();
    expect(step(s2, mover(0), l2)).toEqual(REFUSED);
    expect(l2.calls).toEqual(['zoc 20,20', 'units 21,20', 'zoc 21,20']);
  });

  it('gives exactly the result\'s fields, in order', () => {
    const s = world();
    expect(JSON.stringify(step(s, mover(0), look()))).toBe('{"legal":true,"x":21,"y":20,"cost":1,"cantStop":false}');
    expect(JSON.stringify(step(s, mover(0), look(), { x: 69 }))).toBe('{"legal":false}');
  });

  it('fails as a plain read does for a start square whose byte is outside the state block', () => {
    expect(() => step(world(), mover(0), look(), { x: 0, y: -1000 })).toThrow(RangeError);
    // Just off the map, the read is the row's neighbour's byte.
    const s = world();
    setTerrain(s, 0, 21, 15); // read as (70, 20)'s byte: a dwarven fort, which leads only into tunnels
    expect(step(s, mover(0), look(), { x: 70, y: 20, dir: W })).toEqual(REFUSED);
  });
});

function s0Units(s: StateBlock) {
  putUnit(s, 0, 10, 100, 7);
  putUnit(s, 0, 11, 101, 9);
}

// ---- It writes nothing ----------------------------------------------------------------------------

/** mulberry32. */
function prng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('it writes nothing', () => {
  it('leaves the state, the mover and the lists as they were, on random states', () => {
    const r = prng(5);
    const int = (n: number) => Math.floor(r() * n);
    let legalCount = 0;
    for (let i = 0; i < 1500; i++) {
      const s = new StateBlock();
      for (let a = 0; a < s.bytes.length; a++) s.bytes[a] = int(256);
      // Half the time a sensible direction table and a country map that ends, so more steps get far.
      if (i % 2 === 0) {
        DIRS.forEach(([dx, dy], k) => { s.bytes[DX + k + 1 - 0xd000] = dx + 1; s.bytes[DY + k + 1 - 0xd000] = dy + 1; });
        for (let a = TERRAIN; a < TERRAIN + 128; a++) s.bytes[a - 0xd000] = int(22);
      }
      const before = Uint8Array.from(s.bytes);
      const list = Object.freeze(Array.from({ length: int(14) }, () => Object.freeze({ side: int(2) as Side, slot: int(256) })));
      const m = Object.freeze(mover(int(12), { side: int(2) as Side, unit: int(256), nation: int(32), carrying: int(2) === 1 }));
      const zocs = [int(2) === 1, int(2) === 1];
      const l: SquareLook = Object.freeze({
        units: () => list,
        zoc: (x: number, y: number) => (x === 0 && y === 0 ? false : zocs[(x + y) & 1]!),
      });
      const t = Object.freeze(tables());
      const out = stepRule(s, t, m, int(70), int(48), 1 + int(8), int(12) - 1, int(2) === 1, l);
      if (out.legal) legalCount++;
      expect(s.bytes.every((v, k) => v === before[k]), `case ${i}`).toBe(true);
    }
    expect(legalCount).toBeGreaterThan(50);
  });

  it('writes nothing through poke on the steps above', () => {
    const base = world();
    setTerrain(base, 21, 20, 7);
    const l = stack(base, [2, 0, 3]);
    const s = logged(base);
    expect(step(s, mover(0), l)).toEqual(legal(21, 20, 1, false));
    expect(s.log.length).toBeGreaterThan(10);
    expect(s.log.filter((e) => e.startsWith('poke'))).toEqual([]);
  });
});
