// A test fixture for module C (docs/rules/computer-moves.md): C's file with the doc's DATA (the
// preferences), B's blank state block (every slot empty and off the map) and tables, units placed
// with the map routines (so their squares are marked occupied), tiles and terrains, country
// columns written in the country map's code, and a context from the shared test context. For C's
// tests only.

import { vi } from 'vitest';
import type { ModuleContext, ScreenApi } from '../../engine/api';
import { fac } from '../../engine/applesoft/fac';
import type { FixSettings } from '../../engine/fixes';
import { COUNTRY_DATA, COUNTRY_INDEX, MAP, NA, SL, STATE_BASE, type StateBlock, TU } from '../../engine/state/block';
import { mapRoutines } from '../map/routines';
import { testContext } from '../testing/context';
import { U, bFile, blankState, putUnit, tables } from './fixture';
import { C } from './moves-routines';
import type { CValueCopy } from './moves-values';

/** The preferences, heading 1 to 8, index 0 to 7 (the doc's table). */
export const PREFERENCES: number[][] = [
  [1, 8, 2, 7, 3, 6, 4, 5],
  [2, 1, 3, 8, 4, 7, 5, 6],
  [3, 2, 4, 1, 5, 8, 6, 7],
  [4, 3, 5, 2, 6, 1, 7, 8],
  [5, 4, 6, 3, 7, 2, 8, 1],
  [6, 5, 7, 4, 8, 3, 1, 2],
  [7, 6, 8, 5, 1, 4, 2, 3],
  [8, 7, 1, 6, 2, 5, 3, 4],
];

/** C's 65 DATA texts (the last empty). */
export const C_ITEMS: string[] = PREFERENCES.flat().map(String).concat(['']);

export interface MoveUnitFields {
  troops?: number;
  quality?: number;
  item?: number;
  nation?: number;
  carrying?: number;
  patrol?: number;
  fatigue?: number;
  ordinal?: number;
  utype?: number;
  owner?: number;
  op?: number;
  moved?: number;
  race?: number;
  u8?: number;
  u9?: number;
}

/** Unit u's fields written, U2, U3's patrol, U4, U8 and U9 among them (each 0 when not given). */
export function putMover(st: StateBlock, u: number, f: MoveUnitFields): void {
  putUnit(st, u, f);
  st.poke(U(2) + u, (f.op ?? 0) + 64 * (f.moved ?? 0));
  st.poke(U(3) + u, 128 * (f.carrying ?? 0) + 32 * (f.patrol ?? 0) + (f.nation ?? 0));
  st.poke(U(4) + u, f.race ?? 0);
  st.poke(U(8) + u, f.u8 ?? 0);
  st.poke(U(9) + u, f.u9 ?? 0);
}

/**
 * Unit u of side s in slot `slot`, with its fields, put on (x, y) by the map routines' placeUnit
 * (its square marked occupied), its slot's target (tx, ty) when given.
 */
export function placeOn(
  st: StateBlock, s: 0 | 1, slot: number, u: number, x: number, y: number, f: MoveUnitFields = {}, target?: [number, number],
): void {
  putMover(st, u, { owner: s, ...f });
  st.poke(SL + slot + 180 * s, u);
  st.poke(U(7) + u, slot);
  mapRoutines.placeUnit(st, tables(), s, slot, x, y);
  if (target) {
    st.poke(TGX + slot, target[0]);
    st.poke(TGY + slot, target[1]);
  }
}

export const TGX = NA + 186;
export const TGY = NA + 366;

/** The tile code of (x, y) set, its occupied flag kept. */
export function setTile(st: StateBlock, x: number, y: number, tile: number): void {
  const a = MAP + 70 * y + x;
  st.poke(a, (st.peek(a) & 128) | tile);
}

/** Tile code `tile` given terrain `terrain`. */
export function setTerrain(st: StateBlock, tile: number, terrain: number): void {
  st.poke(TU + 94 + tile, terrain);
}

/** Where the fixture writes column x's runs (six bytes a column). */
const columnAt = (x: number): number => COUNTRY_DATA + 6 * (x % 40) + 255 * (x > 39 ? 1 : 0);

/**
 * Column x of the country map: each run a country and its rows, top down, in the map's code
 * (a byte 32 × (rows − 1) + country, at most 8 rows a byte), then 31 (country 27 to the end).
 */
export function setColumn(st: StateBlock, x: number, runs: [number, number][]): void {
  st.poke(COUNTRY_INDEX + x, 6 * (x % 40));
  let a = columnAt(x);
  for (const [country, rows] of runs) {
    let left = rows;
    while (left > 0) {
      const r = Math.min(left, 8);
      st.poke(a, 32 * (r - 1) + country);
      a += 1;
      left -= r;
    }
  }
  st.poke(a, 31);
}

/** Every column with no country (27). */
export function noCountries(st: StateBlock): void {
  for (let x = 0; x < 70; x++) setColumn(st, x, []);
}

/** A nation's status byte. */
export function nationStatus(st: StateBlock, n: number, status: number, low = 0): void {
  st.poke(TU + 607 + n, 50 * status + low);
}

export interface CSetupOptions {
  state?: StateBlock;
  screen?: boolean;
  fixes?: FixSettings;
  originalBugs?: boolean;
  strayRead?: (addr: number) => number;
  seed?: number;
  items?: string[];
}

/** A context with C's file and the fixture's tables, and a C on it. */
export function cSetup(opts: CSetupOptions = {}): { c: C; ctx: ModuleContext; st: StateBlock; draws: () => number } {
  const st = opts.state ?? blankState();
  const { ctx, draws } = testContext({
    state: st,
    screen: opts.screen,
    fixes: opts.fixes,
    originalBugs: opts.originalBugs,
    strayRead: opts.strayRead,
    seed: opts.seed,
  });
  const file = bFile(opts.items ?? C_ITEMS);
  ctx.files = (name: string) => {
    if (name === 'C') return file;
    throw new Error(`no file ${name}`);
  };
  ctx.tables = tables();
  return { c: new C(ctx), ctx, st, draws };
}

/** Draws recorded with their keys: each rndKey call and each draw, in order. */
export function recordDraws(ctx: ModuleContext): unknown[][] {
  const log: unknown[][] = [];
  const rnd = ctx.rnd;
  ctx.rndKey = (...key) => log.push(['key', ...key]);
  ctx.rnd = () => {
    const v = rnd();
    log.push(['rnd', v]);
    return v;
  };
  return log;
}

/** x (0 < x < 1) rounded to an Applesoft number, as RND's values are. */
export function ap(x: number): number {
  if (x === 0) return 0;
  const scale = 2 ** (32 - (Math.floor(Math.log2(x)) + 1));
  return Math.round(x * scale) / scale;
}

/** A draw r (an Applesoft number) for which k × RND, stored, is exactly v. */
export function drawFor(k: number, v: number): number {
  const r0 = ap(v / k);
  const ulp = 2 ** (Math.floor(Math.log2(r0)) + 1 - 32);
  for (let i = 0; i < 64; i++) {
    for (const r of [r0 - i * ulp, r0 + i * ulp]) if (fac(r).mul(k).st() === v) return r;
  }
  throw new Error(`no draw gives ${v}`);
}

/** The draws given in turn (each a number in 0–1, rounded by `ap`), recorded with their keys. */
export function drawsGive(ctx: ModuleContext, ...values: number[]): unknown[][] {
  const log: unknown[][] = [];
  let i = 0;
  ctx.rndKey = (...key) => log.push(['key', ...key]);
  ctx.rnd = () => {
    const v = ap(values[Math.min(i, values.length - 1)] ?? 0);
    i += 1;
    log.push(['rnd', v]);
    return v;
  };
  return log;
}

/**
 * The screen's calls recorded (the outer ones only: not those the screen makes itself), with the
 * map display's movedUnit and changedSquare among them.
 */
export function recordScreen(s: ScreenApi): unknown[][] {
  const calls: unknown[][] = [];
  let depth = 0;
  const wrap = <T extends object>(o: T, name: keyof T, label: string) => {
    const f = (o[name] as (...a: unknown[]) => void).bind(o);
    vi.spyOn(o, name as never).mockImplementation(((...a: unknown[]) => {
      if (depth === 0) calls.push([label, ...a]);
      depth += 1;
      f(...a);
      depth -= 1;
    }) as never);
  };
  for (const name of ['vtab', 'htab', 'print', 'cr', 'home', 'work', 'poke', 'num', 'call', 'delay', 'mark'] as const) wrap(s, name, name);
  wrap(s.map, 'movedUnit', 'movedUnit');
  wrap(s.map, 'changedSquare', 'changedSquare');
  return calls;
}

/** The bytes of the state block that differ from `before`, as [address, value] in address order. */
export function changes(st: StateBlock, before: Uint8Array): [number, number][] {
  const out: [number, number][] = [];
  st.bytes.forEach((v, i) => {
    if (v !== before[i]) out.push([STATE_BASE + i, v]);
  });
  return out;
}

/** The values of C that differ between two copies, by name, with their new values. */
export function valueChanges(before: CValueCopy, after: CValueCopy): Record<string, number> {
  const out: Record<string, number> = {};
  for (const k of Object.keys(after) as (keyof CValueCopy)[]) if (after[k] !== before[k]) out[k] = after[k];
  return out;
}

export { blankState, NA, SL, TU, U };
