// DRAW.F's map routines, written from docs/rules/map-routines.md: the tables from WL.INIT (or
// TAC.INIT) and DRAW.F, a square's tile code and units, placing, removing and moving a unit,
// the zone of control and the search for units by distance, and the result pages $0800–$09FF
// that each module keeps as its own. The routines take only the state block, the tables and
// plain numbers: they draw no RND, touch no screen and write nothing in main memory. Only
// placing, removing and moving a unit write the state block, and only the bytes the doc lists.

import type { DrawFApi, DrawFPagesApi, MapTablesApi, SearchHit, SearchParams, SlotRef, ZocResult } from '../../engine/api';
import type { StateBlock } from '../../engine/state/block';
import type { Side } from '../../engine/state/units';

const OFF = 255;
const OCCUPIED = 0x80;
/** A square's units are listed up to this many. */
const SQUARE_LIMIT = 128;
/** The search adds no more than this many units. */
const SEARCH_LIMIT = 127;

// ---- The tables ----------------------------------------------------------------------------

const TABLE_LOAD = 0x0b00;
const DRAWF_LOAD = 0x0d80;

function loadMapTables(wlInit: Uint8Array, drawF: Uint8Array): MapTablesApi {
  const at = (a: number) => wlInit[a - TABLE_LOAD]!;
  const word = (a: number) => at(a) + 256 * at(a + 1);
  const table = (a: number, n: number) => Uint8Array.from(wlInit.subarray(a - TABLE_LOAD, a - TABLE_LOAD + n));
  const drawTable = (a: number, n: number) => Uint8Array.from(drawF.subarray(a - DRAWF_LOAD, a - DRAWF_LOAD + n));
  return {
    tileHeight: table(0x0b00, 128),
    tileElevation: table(0x0b80, 128),
    tileCost: table(0x0c00, 128),
    positionBase: word(0x0c82),
    mapBase: word(0x0c84),
    slotCounts: [at(0x0c86), at(0x0c87)],
    maxX: at(0x0c92),
    maxY: at(0x0c93),
    twoWay: at(0x0c99) !== 0,
    stepMajor: drawTable(0x179d, 129),
    stepMinor: drawTable(0x181d, 129),
    arcMasks: drawTable(0x16ca, 8),
  };
}

// ---- Positions and squares -----------------------------------------------------------------

/** The first byte of a slot's position entry; any side but 0 counts as side 1. */
function entryOf(t: MapTablesApi, side: number, slot: number): number {
  return t.positionBase + 4 * (side === 0 ? slot : slot + t.slotCounts[0]);
}

/** The address of a square's map byte, taken to 16 bits. */
function mapAddress(t: MapTablesApi, x: number, y: number): number {
  return (t.mapBase + y * (t.maxX + 1) + x) & 0xffff;
}

/** A square's map byte, read as the 6502 would (0 below $D000 without the stray hook). */
function mapByte(s: StateBlock, t: MapTablesApi, x: number, y: number): number {
  return s.memory(mapAddress(t, x, y));
}

function tile(s: StateBlock, t: MapTablesApi, x: number, y: number): number {
  return mapByte(s, t, x, y) & 0x7f;
}

/** Whether a slot of the side is at (x, y). */
function isAt(s: StateBlock, t: MapTablesApi, side: number, slot: number, x: number, y: number): boolean {
  const e = entryOf(t, side, slot);
  return s.peek(e) === x && s.peek(e + 1) === y;
}

/** Whether any slot of the side, below its count, is at (x, y). */
function sideHasUnitAt(s: StateBlock, t: MapTablesApi, side: number, x: number, y: number): boolean {
  for (let slot = 0; slot < t.slotCounts[side]!; slot++) if (isAt(s, t, side, slot, x, y)) return true;
  return false;
}

// ---- A square's units, placing and removing --------------------------------------------------

function unitsInSquare(s: StateBlock, t: MapTablesApi, x: number, y: number): SlotRef[] {
  const units: SlotRef[] = [];
  for (const side of [0, 1] as Side[]) {
    for (let slot = 0; slot < t.slotCounts[side]!; slot++) {
      if (units.length >= SQUARE_LIMIT) return units;
      if (isAt(s, t, side, slot, x, y)) units.push({ side, slot });
    }
  }
  return units;
}

function placeUnit(s: StateBlock, t: MapTablesApi, side: Side, slot: number, x: number, y: number): void {
  const e = entryOf(t, side, slot);
  if (s.peek(e) !== OFF || s.peek(e + 1) !== OFF) return;
  if (y > t.maxY) return;
  s.poke(e + 1, y);
  // A column past the map leaves the row written and the column not, as the original does.
  if (x > t.maxX) return;
  s.poke(e, x);
  const a = mapAddress(t, x, y);
  s.poke(a, s.peek(a) | OCCUPIED);
}

function removeUnit(s: StateBlock, t: MapTablesApi, side: Side, slot: number): void {
  const e = entryOf(t, side, slot);
  const x = s.peek(e);
  if (x > t.maxX) return;
  const y = s.peek(e + 1);
  if (y > t.maxY) return;
  s.poke(e, OFF);
  s.poke(e + 1, OFF);
  if (sideHasUnitAt(s, t, 0, x, y) || sideHasUnitAt(s, t, 1, x, y)) return;
  const a = mapAddress(t, x, y);
  s.poke(a, s.peek(a) & ~OCCUPIED & 0xff);
}

// ---- Directions ------------------------------------------------------------------------------

type Part = 'x+' | 'y+' | 'x-' | 'y-';

/** Each direction's parts, in the order tried (always x + 1, y + 1, x − 1, y − 1). */
const PARTS: Part[][] = [['y-'], ['x+', 'y-'], ['x+'], ['x+', 'y+'], ['y+'], ['y+', 'x-'], ['x-'], ['x-', 'y-']];

/**
 * (x, y) stepped in direction d: each part made in turn until one is impossible. `whole` is
 * false when a part was impossible (the square is then where the parts made left it).
 */
function step(t: MapTablesApi, x: number, y: number, d: number): { x: number; y: number; whole: boolean } {
  for (const part of PARTS[d] ?? []) {
    if (part === 'x+') {
      if (x >= t.maxX) return { x, y, whole: false };
      x++;
    } else if (part === 'y+') {
      if (y >= t.maxY) return { x, y, whole: false };
      y++;
    } else if (part === 'x-') {
      if (x === 0) return { x, y, whole: false };
      x--;
    } else {
      if (y === 0) return { x, y, whole: false };
      y--;
    }
  }
  return { x, y, whole: true };
}

function moveOneSquare(s: StateBlock, t: MapTablesApi, side: Side, slot: number, d: number): [number, number] | undefined {
  if (side >= 2 || slot > t.slotCounts[side]!) return undefined;
  const e = entryOf(t, side, slot);
  const to = step(t, s.peek(e), s.peek(e + 1), d);
  removeUnit(s, t, side, slot);
  placeUnit(s, t, side, slot, to.x, to.y);
  return [to.x, to.y];
}

// ---- The zone of control ---------------------------------------------------------------------

/** A square holds an enemy when its occupied flag is set and an enemy slot is there. */
function holdsEnemy(s: StateBlock, t: MapTablesApi, enemy: number, x: number, y: number): boolean {
  return (mapByte(s, t, x, y) & OCCUPIED) !== 0 && sideHasUnitAt(s, t, enemy, x, y);
}

function zoneOfControl(s: StateBlock, t: MapTablesApi, side: Side, x: number, y: number): ZocResult {
  const enemy = side === 0 ? 1 : 0;
  const z: ZocResult = { directions: [0, 0, 0, 0, 0, 0, 0, 0], orthogonal: 0, diagonal: 0, total: 0 };
  for (let d = 0; d < 8; d++) {
    const to = step(t, x, y, d);
    if (!to.whole) {
      z.directions[d] = 255;
      continue;
    }
    if (!holdsEnemy(s, t, enemy, to.x, to.y)) continue;
    z.directions[d] = 1;
    z.total++;
    if (d % 2 === 1) z.diagonal++;
    else z.orthogonal++;
  }
  if (holdsEnemy(s, t, enemy, x, y)) {
    z.orthogonal++;
    z.diagonal++;
    z.total++;
  }
  return z;
}

// ---- The line --------------------------------------------------------------------------------

/** DRAW.F's eight-step division of (high, low) by d: the quotient and remainder bytes. */
function divide8(high: number, low: number, d: number): { q: number; r: number } {
  let q = 0;
  let r = high & 0xff;
  let l = low & 0xff;
  for (let i = 0; i < 8; i++) {
    q = (q << 1) & 0xff;
    r = ((r << 1) | (l >> 7)) & 0xff;
    l = (l << 1) & 0xff;
    if (r >= d) {
      r -= d;
      q++;
    }
  }
  return { q, r };
}

interface Line {
  dx: number;
  dy: number;
  xFalls: boolean;
  yFalls: boolean;
  xInc: number;
  yInc: number;
}

/** The line from (x1, y1) to (x2, y2): its differences, its falls and its two increments. */
function line(t: MapTablesApi, x1: number, y1: number, x2: number, y2: number): Line {
  const dx = Math.abs(x2 - x1);
  const dy = Math.abs(y2 - y1);
  const base = { dx, dy, xFalls: x2 < x1, yFalls: y2 < y1 };
  if (dx === 0) return { ...base, xInc: 0, yInc: 255 };
  if (dy === 0) return { ...base, xInc: 255, yInc: 0 };
  const steep = dx < dy;
  const long = steep ? dy : dx;
  const short = steep ? dx : dy;
  const n = short * 128;
  const { q, r } = divide8(n >> 8, n & 0xff, long);
  const half = (long >> 1) + (long & 1);
  const index = q + (r !== 0 && r >= half ? 1 : 0);
  const a = t.stepMajor[index]!;
  const b = t.stepMinor[index]!;
  return steep ? { ...base, xInc: b, yInc: a } : { ...base, xInc: a, yInc: b };
}

/** One accumulator's turn: the new accumulator and whether its coordinate moves. */
function accumulate(acc: number, inc: number): { acc: number; moves: boolean } {
  const sum = acc + inc;
  return sum > 255 ? { acc: sum - 256, moves: true } : { acc: sum, moves: false };
}

/** The squares followed from the start along the line, y's accumulator first, at most `range`. */
function steps(l: Line, x1: number, y1: number, x2: number, y2: number, range: number): [number, number][] {
  const out: [number, number][] = [];
  let xAcc = 128;
  let yAcc = 128;
  let x = x1;
  let y = y1;
  for (;;) {
    if (x === x2 && y === y2) return out;
    const ya = accumulate(yAcc, l.yInc);
    yAcc = ya.acc;
    if (ya.moves) y = (y + (l.yFalls ? -1 : 1)) & 0xff;
    const xa = accumulate(xAcc, l.xInc);
    xAcc = xa.acc;
    if (xa.moves) x = (x + (l.xFalls ? -1 : 1)) & 0xff;
    out.push([x, y]);
    if (out.length >= range) return out;
  }
}

/** Whether a pass's step count puts the far square out of the search. */
function outOfRange(length: number, range: number): boolean {
  return length >= 128 || length >= range;
}

// ---- The arc test ----------------------------------------------------------------------------

/** The line's direction code: its axis (2, 0 or 1), then 8 or 4 for x, 32 or 16 for y. */
function directionCode(l: Line): number {
  let code = l.dx < l.dy ? 2 : l.dx === l.dy ? 0 : 1;
  if (l.dx !== 0) code += l.xFalls ? 8 : 4;
  if (l.dy !== 0) code += l.yFalls ? 32 : 16;
  return code;
}

type Arc = 'pass' | 'blocked' | 'passOff';

/** The arc test of one pass: strict (mode 0) or lenient (1–127). */
function arcTest(t: MapTablesApi, l: Line, facing: number, mode: number): Arc {
  const code = directionCode(l);
  const covers = (f: number) => (t.arcMasks[(f + 8) % 8]! & code) !== 0;
  if (mode === 0) return covers(facing) ? 'blocked' : 'pass';
  if (!covers(facing)) return 'pass';
  return covers(facing - 1) && covers(facing + 1) ? 'blocked' : 'passOff';
}

// ---- The walk along the line -----------------------------------------------------------------

interface Heights {
  falling: boolean;
  low: number;
  rise: number;
  start: number;
}

/** Whether the squares between the ends (every step but the last) use up the budget. */
function walkBlocks(s: StateBlock, t: MapTablesApi, path: [number, number][], h: Heights, budget: number): boolean {
  const length = path.length;
  let left = budget;
  for (let k = 1; k < length; k++) {
    const [x, y] = path[k - 1]!;
    const byte = mapByte(s, t, x, y);
    const code = byte & 0x7f;
    const height = (t.tileHeight[code]! + (byte & OCCUPIED ? 6 : 0)) & 0xff;
    if (height <= h.low) continue;
    const n = h.rise * k;
    const div = divide8(n >> 8, n & 0xff, length);
    const twice = (2 * div.r) & 0xff;
    const q = twice > length || (twice === length && h.falling) ? (div.q + 1) & 0xff : div.q;
    const lineHeight = (h.falling ? h.start - q : q + h.start) & 0xff;
    if (lineHeight >= height) continue;
    left -= t.tileCost[code]!;
    if (left < 0) return true;
  }
  return false;
}

// ---- The search ------------------------------------------------------------------------------

/** One end of a line of sight: its square and its height above the square. */
interface End {
  x: number;
  y: number;
  offset: number;
}

function originEnd(s: StateBlock, t: MapTablesApi, p: SearchParams): End {
  if (p.originSlot === 255) return { x: p.x, y: p.y, offset: p.defaultHeight };
  const e = entryOf(t, p.originSide, p.originSlot);
  return { x: s.peek(e), y: s.peek(e + 1), offset: s.peek(e + 3) & 0x7f };
}

function endHeight(s: StateBlock, t: MapTablesApi, end: End): number {
  return (t.tileElevation[tile(s, t, end.x, end.y)]! + end.offset) & 0xff;
}

/** The distance at which a target is found from the origin, or undefined when it is not. */
function lineOfSight(s: StateBlock, t: MapTablesApi, p: SearchParams, first: End, second: End): number | undefined {
  const e1 = endHeight(s, t, first);
  const e2 = endHeight(s, t, second);
  const low = Math.min(e1, e2);
  const high = Math.max(e1, e2);
  const rise = high - low;
  let falling = e1 >= e2;
  let start = e1;
  let facing = p.facing;
  let arcOn = p.arcTest < 128;
  let [x1, y1, x2, y2] = [first.x, first.y, second.x, second.y];
  const passes = t.twoWay ? 2 : 1;
  for (let pass = 1; ; pass++) {
    if (x1 === x2 && y1 === y2) return 0;
    const l = line(t, x1, y1, x2, y2);
    if (arcOn) {
      const arc = arcTest(t, l, facing, p.arcTest);
      if (arc === 'blocked') return undefined;
      if (arc === 'passOff') arcOn = false;
    }
    const path = steps(l, x1, y1, x2, y2, p.range);
    if (outOfRange(path.length, p.range)) return undefined;
    if (walkBlocks(s, t, path, { falling, low, rise, start }, p.budget)) return undefined;
    if (pass >= passes) return path.length;
    // The next pass looks back from the far end; the heights are not looked at again.
    [x1, y1, x2, y2] = [x2, y2, x1, y1];
    falling = !falling;
    start = falling ? high : low;
    facing = (facing + 4) % 8;
  }
}

/** DRAW.F's sort: nearest first, equal distances never swapped. */
function sortByDistance(hits: SearchHit[]): void {
  for (let n = hits.length; n >= 2; n--) {
    for (let i = 0; i < n - 1; i++) {
      if (hits[i + 1]!.distance < hits[i]!.distance) [hits[i], hits[i + 1]] = [hits[i + 1]!, hits[i]!];
    }
  }
}

function searchUnits(s: StateBlock, t: MapTablesApi, p: SearchParams): SearchHit[] {
  const hits: SearchHit[] = [];
  const first = originEnd(s, t, p);
  for (let slot = t.slotCounts[p.targetSide]! - 1; slot >= 0; slot--) {
    const e = entryOf(t, p.targetSide, slot);
    if (s.peek(e) === OFF) continue;
    const second: End = { x: s.peek(e), y: s.peek(e + 1), offset: s.peek(e + 3) & 0x7f };
    const distance = lineOfSight(s, t, p, first, second);
    if (distance === undefined) continue;
    if (hits.length >= SEARCH_LIMIT) break;
    hits.push({ slot, distance });
    if (p.stopAtFirst >= 128) break;
  }
  sortByDistance(hits);
  return hits;
}

function searchReaches(t: MapTablesApi, x0: number, y0: number, x1: number, y1: number, range: number): boolean {
  const passes = t.twoWay ? 2 : 1;
  let [ax, ay, bx, by] = [x0, y0, x1, y1];
  for (let pass = 1; pass <= passes; pass++) {
    if (ax === bx && ay === by) return true;
    const path = steps(line(t, ax, ay, bx, by), ax, ay, bx, by, range);
    if (outOfRange(path.length, range)) return false;
    [ax, ay, bx, by] = [bx, by, ax, ay];
  }
  return true;
}

// ---- The result pages ------------------------------------------------------------------------

const PAGES_START = 0x0800;
const PAGES_END = 0x0a00;

function pages(stale?: (addr: number) => number): DrawFPagesApi {
  const p08 = new Uint8Array(256);
  const p09 = new Uint8Array(256);
  // Which of the 512 bytes this module has written, by their offset from $0800.
  const written = new Uint8Array(512);
  const page = (addr: number) => (addr < 0x0900 ? p08 : p09);
  const set = (addr: number, v: number) => {
    page(addr)[addr & 0xff] = v;
    written[addr - PAGES_START] = 1;
  };
  return {
    p08,
    p09,
    poke: set,
    square(units: SlotRef[]) {
      p08.fill(255);
      written.fill(1, 0, 256);
      units.slice(0, SQUARE_LIMIT).forEach((u, i) => {
        p08[i] = u.side;
        p08[128 + i] = u.slot;
      });
    },
    search(hits: SearchHit[]) {
      p08.fill(255);
      p09.fill(255);
      written.fill(1);
      p09[0] = hits.length;
      hits.forEach((h, i) => {
        p09[1 + i] = h.slot;
        p09[129 + i] = h.distance;
      });
    },
    zoc(z: ZocResult) {
      z.directions.forEach((d, i) => set(PAGES_START + i, d));
      set(0x0808, z.orthogonal);
      set(0x0809, z.diagonal);
      set(0x080a, z.total);
    },
    read(addr: number) {
      if (addr < PAGES_START || addr >= PAGES_END) return undefined;
      if (written[addr - PAGES_START]) return page(addr)[addr & 0xff]!;
      return stale ? stale(addr) : 0;
    },
  };
}

/** DRAW.F's map routines, as the new foundation. */
export const mapRoutines: DrawFApi = {
  loadMapTables,
  unitsInSquare,
  placeUnit,
  removeUnit,
  moveOneSquare,
  zoneOfControl,
  searchUnits,
  searchReaches,
  tile,
  pages,
};
