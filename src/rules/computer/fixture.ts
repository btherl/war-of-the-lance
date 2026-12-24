// A test fixture for module B (docs/rules/objectives.md): B's file with the doc's DATA, a state
// block with every slot empty and off the map, units placed where a test asks, the direction
// table, a fake search (the units of a side within a range by the plain distance, nearest first,
// as the search orders them) that records its parameters, and a context from the shared test
// context. For B's tests only.

import { vi } from 'vitest';
import type { MapTablesApi, ModuleContext, SearchHit, SearchParams } from '../../engine/api';
import type { FixSettings } from '../../engine/fixes';
import { MAP, MG, NA, SL, StateBlock, TU, UD, UN } from '../../engine/state/block';
import { mapRoutines } from '../map/routines';
import { testContext } from '../testing/context';
import { B } from './routines';

export const RX = 64280;
export const OBJ = 0xe704;
export const TGX = NA + 186;
export const TGY = NA + 366;
export const DT = TU + 672;
export const U = (k: number): number => MG + 255 * k;

/** The capitals (items 0–49), the doc's table. */
export const CAPITALS: [number, number][] = [
  [39, 30], [21, 27], [56, 26], [4, 24], [18, 17], [26, 23], [47, 18], [44, 26], [65, 15], [30, 24],
  [58, 17], [66, 10], [41, 21], [46, 6], [13, 19], [25, 12], [23, 34], [39, 24], [48, 38], [27, 20],
  [25, 43], [24, 38], [34, 17], [28, 16], [41, 27],
];
/** The gathering points (items 50–103). */
export const POINTS: [number, number][] = [
  [40, 18], [53, 26], [38, 12], [35, 12], [49, 41], [47, 41], [43, 37], [25, 21], [25, 15],
  [24, 35], [20, 37], [15, 29], [7, 21], [41, 22], [42, 20], [36, 18], [33, 13], [31, 18],
  [40, 21], [43, 26], [36, 20], [41, 24], [43, 23], [37, 17], [32, 15], [42, 23], [39, 15],
];
/** The route table (items 104–243): target and waypoint of each entry. */
export const ROUTES: [number, number, number, number][] = [
  [44, 32, 44, 26], [44, 34, 44, 26], [44, 26, 0, 0], [49, 25, 0, 0], [0, 0, 0, 0], [43, 9, 45, 16],
  [43, 24, 56, 26], [46, 36, 50, 36], [50, 36, 46, 36], [42, 35, 0, 0], [46, 36, 0, 0], [50, 36, 0, 0],
  [44, 26, 44, 32], [49, 25, 44, 26], [43, 24, 44, 26], [43, 24, 38, 18], [41, 23, 36, 20], [49, 25, 41, 23],
  [44, 13, 39, 15], [40, 8, 35, 12], [38, 12, 34, 12], [33, 19, 0, 0], [44, 34, 0, 0], [41, 23, 0, 0],
  [35, 40, 0, 0], [43, 9, 0, 0], [35, 40, 44, 34], [45, 16, 43, 9], [49, 25, 45, 16], [43, 24, 0, 0],
  [49, 36, 40, 36], [44, 34, 35, 40], [44, 26, 44, 34], [41, 21, 44, 26], [44, 23, 44, 26],
];

/** B's 245 DATA texts, from the doc's tables (the last empty). */
export const ITEMS: string[] = [
  ...CAPITALS.flat(), ...POINTS.flat(), ...ROUTES.flat(),
].map(String).concat(['']);

/** A module file with `items` as its DATA, in the compiled layout. */
export function bFile(items: string[] = ITEMS): Uint8Array {
  const text = items.join(',');
  const f = new Uint8Array(0x40 + text.length + 1 + 16);
  const ptr = 0x4000 + 0x40;
  f[0x15] = ptr & 0xff;
  f[0x16] = ptr >> 8;
  for (let i = 0; i < text.length; i += 1) f[0x40 + i] = text.charCodeAt(i) | 0x80;
  return f;
}

export function tables(): MapTablesApi {
  return {
    tileHeight: new Uint8Array(128),
    tileElevation: new Uint8Array(128),
    tileCost: new Uint8Array(128),
    positionBase: UD,
    mapBase: MAP,
    slotCounts: [180, 160],
    maxX: 69,
    maxY: 47,
    twoWay: false,
    stepMajor: new Uint8Array(129),
    stepMinor: new Uint8Array(129),
    arcMasks: new Uint8Array(8),
  };
}

const DX = [0, 1, 1, 1, 0, -1, -1, -1];
const DY = [-1, -1, 0, 1, 1, 1, 0, -1];

/**
 * A state block with no unit in any slot (SL 255), every slot off the map (UD 255), every unit
 * slotless (U7 255), every target 255 and the direction table.
 */
export function blankState(): StateBlock {
  const st = new StateBlock();
  for (let i = 0; i < 400; i += 1) {
    st.poke(UD + 4 * i, 255);
    st.poke(UD + 4 * i + 1, 255);
  }
  for (let i = 0; i < 360; i += 1) st.poke(SL + i, 255);
  for (let u = 0; u < 255; u += 1) st.poke(U(7) + u, 255);
  for (let s = 0; s < 256; s += 1) {
    st.poke(TGX + s, 255);
    st.poke(TGY + s, 255);
  }
  for (let d = 1; d <= 8; d += 1) {
    st.poke(DT + 15 + d, DX[d - 1]! + 1);
    st.poke(DT + 23 + d, DY[d - 1]! + 1);
  }
  return st;
}

export interface UnitFields {
  troops?: number;
  quality?: number;
  item?: number;
  nation?: number;
  carrying?: number;
  fatigue?: number;
  ordinal?: number;
  utype?: number;
  owner?: number;
}

/** Unit u's fields written (each 0 when not given). */
export function putUnit(st: StateBlock, u: number, f: UnitFields): void {
  const troops = f.troops ?? 0;
  st.poke(U(0) + u, troops & 255);
  st.poke(U(1) + u, 128 * (troops >> 8) + 15 * (f.quality ?? 0) + (f.item ?? 0));
  st.poke(U(3) + u, 128 * (f.carrying ?? 0) + (f.nation ?? 0));
  st.poke(U(5) + u, 10 * (f.fatigue ?? 0) + (f.ordinal ?? 0));
  st.poke(U(6) + u, 3 * (f.utype ?? 0) + (f.owner ?? 0));
}

/** Unit u put in slot `slot` of side s's list, at (x, y) (or off the map). */
export function putSlot(st: StateBlock, s: number, slot: number, u: number, x = 255, y = 255): void {
  st.poke(SL + slot + 180 * s, u);
  st.poke(U(7) + u, slot);
  st.poke(UD + 4 * (slot + 180 * s), x);
  st.poke(UD + 4 * (slot + 180 * s) + 1, y);
}

/** Both: unit u of side s in slot `slot` at (x, y), with its fields. */
export function place(st: StateBlock, s: number, slot: number, u: number, x: number, y: number, f: UnitFields): void {
  putUnit(st, u, { owner: s, ...f });
  putSlot(st, s, slot, u, x, y);
}

/** A nation's status byte. */
export function setStatus(st: StateBlock, n: number, status: number, low = 0): void {
  st.poke(TU + 607 + n, 50 * status + low);
}

export const word = (st: StateBlock, a: number): number => 256 * st.peek(a) + st.peek(a + 1);
export function setWord(st: StateBlock, a: number, v: number): void {
  st.poke(a, v >> 8);
  st.poke(a + 1, v & 255);
}

/**
 * The fake search: the target side's slots on the map within range − 1 of (x, y) by the plain
 * distance, scanned from the last slot down and sorted nearest first without swapping equals, as
 * the search does. Its calls' parameters are recorded.
 */
export function fakeSearch(): SearchParams[] {
  const calls: SearchParams[] = [];
  vi.spyOn(mapRoutines, 'searchUnits').mockImplementation((s, t, p) => {
    calls.push({ ...p });
    const hits: SearchHit[] = [];
    for (let slot = t.slotCounts[p.targetSide]! - 1; slot >= 0; slot -= 1) {
      const e = UD + 4 * (slot + 180 * p.targetSide);
      const x = s.peek(e);
      if (x === 255) continue;
      const dist = Math.max(Math.abs(x - p.x), Math.abs(s.peek(e + 1) - p.y));
      if (dist <= p.range - 1) hits.push({ slot, distance: dist });
    }
    const sorted = hits.map((h, i) => ({ h, i })).sort((a, b) => a.h.distance - b.h.distance || a.i - b.i).map((e) => e.h);
    return sorted;
  });
  return calls;
}

/** The search's hits given, whatever is asked. */
export function searchGives(...lists: SearchHit[][]): SearchParams[] {
  const calls: SearchParams[] = [];
  let i = 0;
  vi.spyOn(mapRoutines, 'searchUnits').mockImplementation((_s, _t, p) => {
    calls.push({ ...p });
    const hits = lists[Math.min(i, lists.length - 1)] ?? [];
    i += 1;
    return hits;
  });
  return calls;
}

export interface SetupOptions {
  state?: StateBlock;
  screen?: boolean;
  fixes?: FixSettings;
  originalBugs?: boolean;
  strayRead?: (addr: number) => number;
  items?: string[];
}

/** A context with B's file and the fixture's tables, and a B on it. */
export function setup(opts: SetupOptions = {}): { b: B; ctx: ModuleContext; st: StateBlock } {
  const st = opts.state ?? blankState();
  const { ctx } = testContext({
    state: st,
    screen: opts.screen,
    fixes: opts.fixes,
    originalBugs: opts.originalBugs,
    strayRead: opts.strayRead,
  });
  const file = bFile(opts.items);
  ctx.files = (name: string) => {
    if (name === 'B') return file;
    throw new Error(`no file ${name}`);
  };
  ctx.tables = tables();
  return { b: new B(ctx), ctx, st };
}

/** The capitals and gathering points written into NA as Part 1 does. */
export function writeCapitals(st: StateBlock): void {
  CAPITALS.forEach(([x, y], n) => {
    st.poke(NA + 2 * n, x);
    st.poke(NA + 2 * n + 1, y);
  });
  POINTS.forEach(([x, y], k) => {
    st.poke(NA + 80 + 2 * k, x);
    st.poke(NA + 81 + 2 * k, y);
  });
}

export { MAP, MG, NA, SL, TU, UD, UN };
