// Module E's shared pieces, from docs/rules/diplomacy.md: the unit arrays and the readings of a
// nation and a diplomat ("Terms and names"), the country of a square, a square's listing and the
// stacking count (Part 17), the screen's pieces ("The screen's pieces"), and the key readers of
// Part 2 (a menu's keys, a menu drawn then keys, the cursor's keys).

import type { KeyWait, ModuleContext, ScreenApi } from '../../engine/api';
import { pollRnd, tileCode } from '../../engine/rules/context';
import { COUNTRY_DATA, COUNTRY_INDEX, MG, SL, TU, UD, UN } from '../../engine/state/block';
import type { StateBlock } from '../../engine/state/block';
import type { Side } from '../../engine/state/units';
import { mapRoutines } from '../map/routines';

export const SPACE = 32;

/** The unit arrays: the byte Uk + u is unit u's field k. */
const U = (k: number): number => MG + 255 * k;
export const U0 = U(0);
export const U1 = U(1);
export const U3 = U(3);
export const U4 = U(4);
export const U5 = U(5);
export const U6 = U(6);
export const U7 = U(7);
export const U9 = U(9);

/** A unit's type: INT((the byte U6 + u) ÷ 3). */
export const typeOf = (st: StateBlock, u: number): number => Math.floor(st.peek(U6 + u) / 3);

/** Read status of n: the status (INT of the byte over 50) and its low part. */
export function readStatus(st: StateBlock, n: number): { status: number; low: number } {
  const b = st.peek(TU + 607 + n);
  const status = Math.floor(b / 50);
  return { status, low: b - 50 * status };
}

/** Read rating of diplomat i: its tens and its rating. */
export function readRating(st: StateBlock, i: number): { tens: number; rating: number } {
  const b = st.peek(TU + 458 + i);
  const tens = Math.floor(b / 10);
  return { tens, rating: b - 10 * tens };
}

/** A nation's allegiance, 0 (Whitestone) to 200 (the Highlord). */
export const allegiance = (st: StateBlock, n: number): number => st.peek(TU + 582 + n);

/** The x and y steps of direction d, from the direction table (any d). */
export const stepX = (st: StateBlock, d: number): number => st.peek(TU + 687 + d) - 1;
export const stepY = (st: StateBlock, d: number): number => st.peek(TU + 695 + d) - 1;

/** The country of (x, y), from the country map run-length coded by column; 27 for none. */
export function countryOf(st: StateBlock, x: number, y: number): number {
  let p = COUNTRY_DATA + st.peek(COUNTRY_INDEX + x) + 255 * (x > 39 ? 1 : 0);
  let covered = 0;
  for (;;) {
    const b = st.peek(p);
    p = p + 1;
    const run = Math.floor(b / 32);
    const code = b - 32 * run;
    covered = 1 + (covered + run) + 15 * (code === 30 ? 1 : 0);
    if (code === 31) return 27;
    if (y >= covered) continue;
    return code === 30 ? 27 : code;
  }
}

/** A square's listing: the byte UN + e = each unit's slot; the count and the first side (255 for none). */
export function listSquare(ctx: ModuleContext, x: number, y: number): { count: number; firstSide: number } {
  const units = mapRoutines.unitsInSquare(ctx.state, ctx.tables, x, y);
  units.forEach((e, i) => ctx.state.poke(UN + i, e.slot));
  return { count: units.length, firstSide: units.length ? units[0]!.side : 255 };
}

/**
 * The stacking count of unit u at (tx, ty), with the listing just made (Part 17): 0 room, 1 too
 * many units, 2 a terrain the unit may not stand on. An empty square makes no pass.
 */
export function stackingCount(st: StateBlock, u: number, tx: number, ty: number, count: number, firstSide: number): number {
  const t = typeOf(st, u);
  let big = t < 2 || t === 8 ? 1 : 0;
  let fliers = t > 2 && t < 6 ? 1 : 0;
  for (let e = 0; e < count; e++) {
    const v = st.peek(SL + st.peek(UN + e) + 180 * firstSide);
    if (v === u) continue;
    const vt = typeOf(st, v);
    if (vt < 2 || vt === 8) big = big + 1;
    if (vt === 3 || vt === 4 || vt === 5) fliers = fliers + 1;
  }
  const tile = tileCode(st, tx, ty);
  const terrain = st.peek(TU + 94 + tile);
  const city = terrain === 9 || terrain === 18 ? 1 : 0;
  const stack = (big > 2 + city ? 1 : 0) + (fliers > 2 ? 1 : 0);
  if (stack !== 0) return stack;
  if (t === 2) return terrain === 7 || (terrain > 8 && terrain < 13) || tile < 21 ? 0 : 2;
  const cls = (t > 2 && t < 7 ? 1 : 0) + 3 * (t === 9 ? 1 : 0);
  const own = (st.peek(U3 + u) % 128) % 32;
  const mountain = own === 0 || own === 5 || own === 6 || own === 21 || own === 24;
  if (terrain === 20 || (cls === 0 && terrain === 19) || terrain === 7 || terrain === 10 || terrain === 11) return 2;
  if (terrain === 3 && cls === 0 && !mountain) return 2;
  return 0;
}

// ---- The screen's pieces ----

/** WL2's word w. */
export function printWord(s: ScreenApi, w: number): void {
  s.poke(0, w);
  s.poke(44, 83);
  s.poke(45, 222);
  s.call(3537);
}

/** Nation n's name. */
export function printNation(s: ScreenApi, n: number): void {
  s.poke(0, n);
  s.poke(44, 47);
  s.poke(45, 229);
  s.call(3537);
}

/** Rows r1 to r2 blanked from column c. */
export function blankRows(s: ScreenApi, r1: number, r2: number, c = 2): void {
  for (let r = r1; r <= r2; r++) {
    s.vtab(r);
    s.htab(c);
    s.print(' '.repeat(37));
  }
}

/** The inner window. */
export function innerWindow(s: ScreenApi): void {
  s.poke(32, 1);
  s.poke(33, 39);
  s.poke(34, 1);
  s.poke(35, 23);
}

/** The whole window, cleared. */
export function wholeWindowCleared(s: ScreenApi): void {
  s.poke(32, 0);
  s.poke(33, 40);
  s.poke(34, 0);
  s.poke(35, 24);
  s.home();
  s.call(3528);
}

/** The map's settings. */
export function mapSettings(s: ScreenApi): void {
  s.home();
  s.call(3528);
  s.poke(3225, 0);
  s.poke(801, 0);
  s.poke(798, 0);
  s.poke(837, 255);
  s.poke(843, 255);
}

/** The window centred on (x, y). */
export function windowCentred(s: ScreenApi, x: number, y: number): void {
  s.poke(8, x);
  s.poke(9, y);
  s.call(3534);
}

/** The cursor drawn at (x, y). */
export function cursorDrawn(s: ScreenApi, x: number, y: number): void {
  s.poke(8, x);
  s.poke(9, y);
  s.call(3492);
}

/** The bottom line at (x, y): the terrain's word and the country's name. */
export function bottomLine(s: ScreenApi, st: StateBlock, x: number, y: number): void {
  s.vtab(24);
  s.htab(1);
  s.print(' '.repeat(37));
  s.vtab(24);
  s.htab(1);
  printWord(s, st.peek(TU + 94 + tileCode(st, x, y)) + 53);
  const nation = countryOf(st, x, y);
  s.print(' (');
  printNation(s, nation);
  s.print(')');
}

/** The prompt for the cursor. */
export function cursorPrompt(s: ScreenApi): void {
  blankRows(s, 21, 23, 1);
  s.inverse();
  s.vtab(22);
  s.htab(1);
  s.print('MOVE CURSOR OR PRESS <SPACE> TO EXIT');
  s.normal();
}

/** The pause: 5000 + 2000 × UN+30 passes. */
export function pause(s: ScreenApi, st: StateBlock): void {
  s.delay(5000 + 2000 * st.peek(UN + 30), 'compiled');
}

// ---- Part 2: the key reader ----

/** One key of a menu: undefined for space, else the new item (a refused move leaves it). */
export function* menuKey(ctx: ModuleContext, title: string, sel: number, max: number, step: number, side?: number): Generator<KeyWait, number | undefined, number> {
  for (;;) {
    pollRnd(ctx);
    const key = yield side === undefined
      ? { kind: 'menu', title, options: [], selected: sel }
      : { kind: 'menu', title, options: [], selected: sel, side: side as Side };
    if (key === SPACE) return undefined;
    const a = key === 8 || key === 74 ? 1 : key === 21 || key === 75 ? 2 : key === 10 || key === 77 ? 3 : key === 11 || key === 73 ? 4 : 0;
    if (a === 0) continue;
    let next = sel - (a === 1 ? 1 : 0) + (a === 2 ? 1 : 0) + (a === 3 ? step : 0) - (a === 4 ? step : 0);
    if (next < 0 || next > max) next = sel;
    return next;
  }
}

/** The items 0 to max drawn, `inverse` before the one chosen. */
function drawItems(s: ScreenApi, max: number, chosen: number, item: (s: ScreenApi, i: number) => void): void {
  for (let i = 0; i <= max; i++) {
    if (i === chosen) s.inverse();
    item(s, i);
  }
}

/**
 * A menu, drawn then keys: the items drawn, then the keys; after each arrow the two items
 * redrawn (or, with `all`, all of them); the item chosen on space.
 */
export function* menu(ctx: ModuleContext, title: string, sel: number, max: number, step: number,
  item: (s: ScreenApi, i: number) => void, all: boolean, side?: number): Generator<KeyWait, number, number> {
  const s = ctx.screen;
  if (s) drawItems(s, max, sel, item);
  for (;;) {
    const next = yield* menuKey(ctx, title, sel, max, step, side);
    if (next === undefined) return sel;
    if (s) {
      if (all) {
        drawItems(s, max, next, item);
      } else {
        item(s, sel);
        s.inverse();
        item(s, next);
      }
    }
    sel = next;
  }
}

/** The cursor's direction for each key: 1 N, 2 NE, … 8 NW. */
const DIRECTIONS = new Map<number, number>([
  [73, 1], [11, 1], [56, 1],
  [79, 2], [57, 2],
  [75, 3], [21, 3], [54, 3],
  [44, 4], [51, 4],
  [77, 5], [10, 5], [50, 5],
  [78, 6], [49, 6],
  [74, 7], [8, 7], [52, 7],
  [85, 8], [55, 8],
]);

/** The cursor's square, which the cursor's keys move. */
export interface Cursor {
  x: number;
  y: number;
}

/** One step of the cursor without a unit, by parts, each stopping at an edge. */
function stepCursor(c: Cursor, d: number, maxX: number, maxY: number): void {
  if (d === 2 || d === 3 || d === 4) {
    if (c.x >= maxX) return;
    c.x = c.x + 1;
  }
  if (d === 4 || d === 5 || d === 6) {
    if (c.y >= maxY) return;
    c.y = c.y + 1;
  }
  if (d === 6 || d === 7 || d === 8) {
    if (c.x === 0) return;
    c.x = c.x - 1;
  }
  if (d === 8 || d === 1 || d === 2) {
    if (c.y === 0) return;
    c.y = c.y - 1;
  }
}

/**
 * The cursor's keys, until space: without a unit (MAP) or with the unit in `unit.slot` of
 * `unit.side` (DEPLOY, whose waits carry that side).
 */
export function* cursorKeys(ctx: ModuleContext, c: Cursor, unit?: { side: number; slot: number }): Generator<KeyWait, void, number> {
  const st = ctx.state;
  const s = ctx.screen;
  const t = ctx.tables;
  for (;;) {
    pollRnd(ctx);
    const key = yield unit
      ? { kind: 'cursor', prompt: 'MOVE CURSOR', x: c.x, y: c.y, side: unit.side as Side }
      : { kind: 'cursor', prompt: 'MOVE CURSOR', x: c.x, y: c.y };
    if (key === SPACE) return;
    const d = DIRECTIONS.get(key) ?? 0;
    if (d === 0) continue;
    const nx = c.x + stepX(st, d);
    const ny = c.y + stepY(st, d);
    if (nx < 0 || nx > t.maxX || ny < 0 || ny > t.maxY) continue;
    if (s) {
      s.poke(8, c.x);
      s.poke(9, c.y);
      s.poke(235, unit ? unit.slot : 255);
      s.poke(804, 1);
      if (unit) s.poke(800, unit.side);
      s.poke(799, d - 1);
    }
    if (!unit) {
      stepCursor(c, d, t.maxX, t.maxY);
      if (s) s.map.moveCursor();
    } else {
      const e = UD + 4 * (unit.slot + 180 * unit.side);
      const ux = st.peek(e);
      const uy = st.peek(e + 1);
      const r = mapRoutines.moveOneSquare(st, t, unit.side as Side, unit.slot, d - 1);
      if (r) {
        c.x = r[0];
        c.y = r[1];
      }
      if (s) s.map.movedUnit(ux, uy);
    }
    if (s) bottomLine(s, st, c.x, c.y);
  }
}
