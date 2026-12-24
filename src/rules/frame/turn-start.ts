// Module Q, the start of each turn, written from docs/rules/turn-start.md: Q's DATA (the
// capitals and the nations' units) into NA; the turn moved on; on turn 1 the starting strengths
// and the sides' totals; on later turns the "moved" flags cleared, the nations that fall (their
// units taken off the map), the cargo flags tidied and Silvanesti's desertion; then the history,
// an instant victory or the end of the war, the western Highlord armies (with the stray read),
// the year's tree of news events, and the events and the picture stored for P. Q waits
// for no key. Without a screen every screen action is skipped, and the two boxes are writes of
// $FCA7 (39, then 30); the draws, the map routines and the state block's writes are the same.

import type { FileSource, ModuleStart, ScreenApi } from '../../engine/api';
import { fac } from '../../engine/applesoft/fac';
import { basicFor, drawBox, Module } from '../../engine/rules/context';
import type { Keys } from '../../engine/rules/context';
import { COUNTRY_DATA, COUNTRY_INDEX, MG, NA, TU, UD, UN } from '../../engine/state/block';
import type { StateBlock } from '../../engine/state/block';
import type { Side } from '../../engine/state/units';
import { compiledData } from '../../original/compiled';
import { mapRoutines } from '../map/routines';

/** The address of array k of unit u (a u of 255 is array k + 1's unit 0). */
const arr = (k: number, u: number): number => MG + 255 * k + u;

/** The countries that make west 1 (turn-start.md, step 5: the western Highlord armies). */
const WEST_COUNTRIES = new Set([1, 3, 4, 5, 14, 15, 16, 19, 23, 25]);

/** The ranges whose carrying bits are cleared (turn-start.md, step 3: the cargo flags). */
const CARGO_RANGES: readonly (readonly [number, number])[] = [
  [41, 44], [49, 52], [69, 74], [90, 91], [103, 106], [137, 140], [152, 155], [198, 199],
];

/** The kind of picture for an event number e (turn-start.md, step 6). */
export function pictureKind(e: number): number {
  if (e > 250) return 2;
  if ([1, 5, 8, 10, 14, 20, 38, 42, 56].includes(e)) return 0;
  if ([2, 6, 11, 12, 13, 15, 17, 28, 37, 40, 41, 55].includes(e)) return 1;
  if ([3, 9, 21, 26, 27, 43, 44, 47, 48, 54].includes(e)) return 3;
  if ([19, 33, 34, 49, 50].includes(e)) return 7;
  if (e === 30 || e === 31) return 8;
  if (e === 32) return 9;
  if ([24, 25, 29, 53, 59].includes(e)) return 10;
  if (e === 35) return 11;
  if ([36, 46, 58].includes(e)) return 12;
  return 2;
}

/** The country at (x, y) from a run-length table read through `get` (turn-start.md, step 5: the western Highlord armies). */
export function countryThrough(get: (a: number) => number, base: number, index: number, x: number, y: number): number {
  let p = base + get(index + x) + (x > 39 ? 255 : 0);
  let covered = 0;
  for (;;) {
    const b = get(p);
    p++;
    const run = Math.floor(b / 32);
    const code = b - 32 * run;
    covered = 1 + (covered + run) + (code === 30 ? 15 : 0);
    if (code === 31) return 27;
    if (y < covered) return code === 30 ? 27 : code;
  }
}

/** Whether some Highlord slot from 0 to TU+332 at a column of 30 or less is in a western country. */
function westFrom(st: StateBlock, country: (x: number, y: number) => number): number {
  let west = 0;
  const limit = st.peek(TU + 332);
  for (let s = 0; ; ) {
    const x = st.peek(UD + 4 * s);
    const y = st.peek(UD + 4 * s + 1);
    if (x <= 30) {
      const c = country(x, y);
      if (c !== 27 && WEST_COUNTRIES.has(c)) {
        west = 1;
        s += 200;
      }
    }
    s++;
    if (s > limit) break;
  }
  return west;
}

export const startTurn: ModuleStart = function* startTurn(ctx): Keys {
  // Q's DATA, before anything else (ctx.files is called unchecked).
  const data = compiledData((ctx.files as FileSource)('Q'));
  const st = ctx.state;
  const s: ScreenApi | undefined = ctx.screen;
  const peek = (a: number): number => st.peek(a);
  const poke = (a: number, v: number): void => st.poke(a, v);

  // ---- 1. The start ----
  for (let i = 0; i <= 99; i++) poke(NA + i, Number(data[i]));
  if (s) {
    s.poke(32, 0);
    s.poke(33, 40);
    s.poke(34, 0);
    s.poke(35, 24);
    s.call(3528);
  }

  // ---- The units' fields ----
  const troopsOf = (u: number) => {
    const a1 = peek(arr(1, u));
    const troops = peek(arr(0, u)) + 256 * Math.floor(a1 / 128);
    const low = a1 - 128 * Math.floor(a1 / 128);
    const quality = Math.floor(low / 15);
    return { troops, quality, item: low - 15 * quality };
  };
  const nationOf = (u: number) => {
    const a3 = peek(arr(3, u));
    const carrying = Math.floor(a3 / 128);
    const rest = a3 - 128 * carrying;
    const patrol = Math.floor(rest / 32);
    return { carrying, patrol, nation: rest - 32 * patrol };
  };
  const typeOf = (u: number) => {
    const a6 = peek(arr(6, u));
    const type = Math.floor(a6 / 3);
    return { type, owner: a6 - 3 * type };
  };
  const statusOf = (n: number) => {
    const v = peek(TU + 607 + n);
    const status = Math.floor(v / 50);
    return { status, low: v - 50 * status };
  };

  /** Lists a square: the slots into UN + i, the count and the first side. */
  const listSquare = (x: number, y: number) => {
    const units = mapRoutines.unitsInSquare(st, ctx.tables, x, y);
    units.forEach((e, i) => poke(UN + i, e.slot));
    return { count: units.length, first: units.length > 0 ? units[0]!.side : -1 };
  };
  /** Checks a square for a nation of status `status`: safe or not. */
  const safe = (x: number, y: number, status: number): boolean => {
    const { count, first } = listSquare(x, y);
    return count === 0 || first === status;
  };

  /** The PLEASE WAIT screen (headless, the two boxes' $FCA7). */
  const pleaseWait = () => {
    if (s) {
      s.home();
      s.call(3528);
      s.boxAt(0, 0, 39, 23);
      s.boxAt(7, 8, 30, 12);
      s.vtab(11);
      s.htab(10);
      s.print('PLEASE WAIT A MOMENT');
      s.cr();
    } else {
      drawBox(st, 39);
      drawBox(st, 30);
    }
  };

  // ---- 2. The turn ----
  let deserted = 0;
  const turn = peek(TU) + 1;
  poke(TU, turn);
  for (let i = 6; i <= 25; i++) poke(TU + i, 255);

  if (turn === 1) {
    // ---- 4. The starting strengths ----
    pleaseWait();
    for (let u = 0; u <= 254; u++) {
      if (peek(arr(7, u)) === 255) continue;
      const read = troopsOf(u);
      const { quality, item } = read;
      let troops = read.troops;
      nationOf(u);
      const { type, owner } = typeOf(u);
      const k = 2 * owner + 4 * type;
      const option = peek(TU + 330 + owner);
      if (!(option === 3 || owner > 1)) {
        if (type < 5 || type === 8) {
          troops = fac(10).divInto(4 + option * 2).mul(troops).int().st();
        }
        const h = Math.floor(troops / 256);
        poke(arr(0, u), troops - 256 * h);
        poke(arr(1, u), item + (128 * h + 15 * quality));
      }
      const a = TU + 46 + k;
      const total = troops + (256 * peek(a) + peek(a + 1));
      const h = Math.floor(total / 256);
      poke(a, h);
      poke(a + 1, total - 256 * h);
    }
    poke(TU + 91, 11);
    poke(TU + 93, 15);
  } else {
    // ---- 3. Turns after the first ----
    let conquered = 0;
    pleaseWait();

    // The "moved" flags.
    for (let u = 0; u <= 254; u++) {
      const a2 = peek(arr(2, u));
      const onPatrol = Math.floor(a2 / 128);
      const op = (a2 - 128 * onPatrol) % 64;
      poke(arr(2, u), op + 128 * onPatrol);
    }

    /** Taking a unit off the map (CALL 3474), for side S, the owner's side for the display. */
    const takeOff = (slot: number, S: number, owner: number) => {
      const x0 = peek(UD + 4 * (slot + 180 * S));
      const y0 = peek(UD + 4 * (slot + 180 * S) + 1);
      mapRoutines.removeUnit(st, ctx.tables, S as Side, slot);
      if (s) {
        s.poke(8, peek(UD + 4 * (slot + 180 * owner)));
        s.poke(9, peek(UD + 4 * (slot + 180 * owner) + 1));
        s.poke(251, S);
        s.poke(235, slot);
        s.map.changedSquare(x0, y0);
      }
    };

    /** A conquered nation's unit (turn-start.md, step 3), the nation's status S. */
    const conqueredUnit = (u: number, S: number) => {
      if (typeOf(u).type === 2) return;
      const { troops } = troopsOf(u);
      poke(arr(0, u), 0);
      poke(arr(1, u), 0);
      poke(arr(2, u), 0);
      const slot = peek(arr(7, u));
      if (slot === 255 || troops === 0) return;
      const { owner } = typeOf(u);
      if (owner > 1) return;
      if (peek(UD + 4 * (slot + 180 * owner)) === 255) return;
      takeOff(slot, S, owner);
      poke(arr(7, u), 255);
    };

    /** A rating byte marked gone: its last digit plus 10. */
    const markRating = (a: number) => poke(a, (peek(a) % 10) + 10);

    // The conquest checks.
    for (let n = 0; n <= 24; n++) {
      if (n === 10) continue;
      const { status, low } = statusOf(n);
      if (status > 1) continue;
      const firstUnit = peek(NA + 50 + 2 * n);
      const lastUnit = peek(NA + 51 + 2 * n);
      if (safe(peek(NA + 2 * n), peek(NA + 2 * n + 1), status)) continue;
      if (n === 12) {
        if (safe(40, 18, status)) continue;
      } else if (n === 18) {
        if (safe(43, 37, status)) continue;
        if (safe(47, 41, status)) continue;
        if (safe(49, 41, status)) continue;
      } else if (n === 1 || n === 3 || n === 14 || n === 19) {
        const squares: [number, number][] = [
          [25, 21], [25, 15],
          ...[1, 3, 14, 19].map((m): [number, number] => [peek(NA + 2 * m), peek(NA + 2 * m + 1)]),
        ];
        let taken = 0;
        for (const [x, y] of squares) if (!safe(x, y, status)) taken++;
        if (!(taken > 5)) continue;
      }

      // Conquered.
      poke(TU + 6 + conquered, n);
      conquered++;
      poke(TU + 607 + n, low + 50 * (status + 3));
      for (let i = 0; i <= 1; i++) markRating(TU + 458 + 2 * n + i);
      basicFor(firstUnit, lastUnit, (u) => conqueredUnit(u, status));
      if (n === 19) for (const u of [200, 201, 202]) conqueredUnit(u, status);
      for (let u = 219; u <= 254; u++) {
        if (nationOf(u).nation !== n) continue;
        conqueredUnit(u, status);
        markRating(TU + 458 + 50 + (u - 219));
      }
    }

    // The cargo flags.
    if (conquered > 0) {
      for (const [from, to] of CARGO_RANGES) {
        for (let u = from; u <= to; u++) {
          const { nation, patrol } = nationOf(u);
          poke(arr(3, u), nation + 32 * patrol);
        }
      }
      for (let u = 0; u <= 254; u++) {
        const { carrying, nation } = nationOf(u);
        if (!carrying) continue;
        const { type, owner } = typeOf(u);
        if (owner === 2) continue;
        if (type >= 2 && type <= 6) continue;
        const { troops } = troopsOf(u);
        const t = peek(arr(8, u));
        if (troops === 0) {
          poke(arr(8, u), 255);
          poke(arr(3, u), nation);
          continue;
        }
        const tType = typeOf(t).type;
        const tTroops = troopsOf(t).troops;
        if (tType === 2 && tTroops > 0) {
          const tn = nationOf(t);
          poke(arr(3, t), tn.nation + (128 + 32 * tn.patrol));
        }
      }
    }

    // Silvanesti's desertion.
    if (statusOf(18).status === 1) {
      const { count, first } = listSquare(48, 38);
      if (!(count === 0 || first === 1)) {
        deserted = 1;
        for (let u = 97; u <= 110; u++) {
          const { troops, quality, item } = troopsOf(u);
          const { type } = typeOf(u);
          if (type === 2 || troops < 10) continue;
          poke(arr(0, u), Math.floor(troops / 2));
          poke(arr(1, u), item + 15 * quality);
        }
      }
    }
  }

  // ---- 5. The news ----
  const { hl, ws } = chooseEvents();

  // ---- 6. Storing the events ----
  poke(TU + 642, hl);
  poke(TU + 643, ws);
  const h = hl < 255 ? hl - 1 : 255;
  const w = ws < 255 ? ws - 1 : 255;
  poke(UN + 10, h);
  poke(UN + 11, w);
  let kind = pictureKind(h + 1);
  const wKind = pictureKind(w + 1);
  if (wKind > 6) kind = wKind;
  poke(UN, kind);
  poke(UN + 1, deserted);
  if (s) {
    s.mark(0x7c6a);
    s.home();
    s.call(3528);
    s.poke(9, 16);
  }
  return Module.Messages;

  function chooseEvents(): { hl: number; ws: number } {
    let hl = 255;
    let ws = 255;
    const year = Math.floor((turn - 1) / 5);
    const winter = turn - 5 * Math.floor((turn - 1) / 5) === 5 ? 1 : 0;
    let west = 0;

    if (turn === 1) {
      for (let i = 0; i < 30; i++) poke(TU + 642 + i, 0);
    } else {
      for (let i = 27; i >= 0; i--) poke(TU + 644 + i, peek(TU + 642 + i));

      // Instant victory.
      if ([1, 3, 14, 19].some((n) => statusOf(n).status === 4)) {
        poke(TU + 3, 0);
        return { hl: 22, ws: 255 };
      }
      if (statusOf(12).status === 3) {
        poke(TU + 3, 1);
        return { hl: 23, ws: 255 };
      }

      // The western Highlord armies.
      if (turn <= 15) {
        const intended = (x: number, y: number) => countryThrough(peek, COUNTRY_DATA, COUNTRY_INDEX, x, y);
        const read = ctx.usrRead ?? ctx.strayRead;
        if (read) {
          const get = (a: number) => (a < 0xd000 ? read(a) : peek(a));
          west = westFrom(st, (x, y) => countryThrough(get, 0, 0, x, y));
          if (ctx.strayImpact) ctx.strayImpact('Q west', westFrom(st, intended) !== west);
        } else {
          west = westFrom(st, intended);
        }
      }
    }

    // What has happened so far.
    const hist: number[] = [];
    for (let i = 0; i < 30; i++) hist.push(peek(TU + 642 + i));
    const count = (...es: number[]) => hist.filter((b) => es.includes(b)).length;
    const inHistory = (e: number) => hist.includes(e);
    const c31 = (troopsOf(250).troops === 0 ? 1 : 0) + count(31);
    const c30 = count(30);
    const c29 = count(29, 59);
    const c19 = count(19, 49, 50);
    const c25 = count(25, 33, 34);
    const c56 = count(56);
    const c57 = count(57, 60);
    const c35 = count(35);
    const c36 = count(36);
    const c45 = count(45);
    const c32 = count(32);
    const c20 = count(20);
    let best = 0;
    for (const b of hist) if (b >= 24 && b <= 29 && b > best) best = b;
    if (best > 0) best -= 23;

    const qW = 3 * (peek(TU + 573) - turn);
    const qH = 3 * (peek(TU + 572) - turn);

    // The end of the war.
    if (turn >= 31 && peek(TU + 3) < 31) {
      const score = 256 * peek(TU + 4) + (peek(TU + 5) - 30000);
      poke(TU + 3, 2);
      return { hl: 55 + (score < -2000 ? 6 : 0) + (score > 2000 ? 7 : 0), ws: 255 };
    }

    const others = [8, 11].filter((n) => statusOf(n).status !== 2).length;
    const knights = [1, 3, 14, 19].filter((n) => statusOf(n).status !== 2).length;

    // The draws.
    const R = (): number => fac(ctx.rnd()).mul(100).st();
    const D = (n: number): number => fac(ctx.rnd()).mul(n).int().st();
    const winterPick = (): number => (fac(ctx.rnd()).mul(10).st() > 5 ? 44 : 43);

    /** The 24-29 chain; true when it ends the year. */
    const chain = (t1: number, t2: number, t3: number): boolean => {
      if (R() > t1) hl = best + 24;
      const r2 = R();
      if (hl < 29 && r2 > t2) {
        ws = hl + 1;
        return true;
      }
      const r3 = R();
      if (hl === 255 && r3 > t3) hl = 47 + D(2);
      return false;
    };
    const highlordFiller = (lo: number, n: number) => {
      for (let tries = 1; tries <= 20; tries++) {
        hl = lo + D(n);
        if (!inHistory(hl)) return;
      }
    };
    /** A pick of ws (33/34 or 19/49/50); the tries it took (21 when it ran out). */
    const pick = (next: () => number): number => {
      let tries = 0;
      for (;;) {
        tries++;
        if (tries > 20) return tries;
        ws = next();
        if (!inHistory(ws)) return tries;
      }
    };
    const pick33 = () => pick(() => (R() > 50 ? 34 : 33));
    const pick19 = () =>
      pick(() => {
        const r = R();
        return 19 + (r > 33 ? 30 : 0) + (r > 66 ? 1 : 0);
      });
    /** "tries = 0; a new draw; unless c > 2 or r < t: the pick; if tries < 21, done." */
    const pickStep = (c: number, t: number, picker: () => number): boolean => {
      const r = R();
      if (c > 2 || r < t) return false;
      return picker() < 21;
    };
    const whitestoneFiller = (a: number, na: number, b: number, nb: number, turn16: boolean) => {
      const r = R();
      if (winter === 1 && r > 60) {
        ws = winterPick();
        return;
      }
      if (turn16 && turn === 16) {
        ws = 16;
        return;
      }
      for (let tries = 1; tries <= 20; tries++) {
        ws = a + D(na);
        if (R() > 30) ws = b + D(nb);
        if (!inHistory(ws)) return;
      }
    };
    const lateFiller = () => {
      for (let tries = 1; tries <= 20; tries++) {
        if (c36 === 0) {
          const r = R();
          ws = 42 + (r > 33 ? 10 : 0) + (r > 66 ? 2 : 0);
        } else {
          ws = 51 + D(4);
          if (R() > 80) ws = 58;
        }
        if (ws === 53 && c29 === 0) continue;
        if (!inHistory(ws)) return;
      }
    };
    /** The Highlord's event 59 step of years 4-6 (the year goes on). */
    const fiftyNine = (t: number) => {
      const r = R();
      if (best > 5 && c29 < 5 && r > t) hl = 59;
    };

    const years: (() => void)[] = [
      // Year 1 (348).
      () => {
        if (turn === 1) {
          hl = 1;
          return;
        }
        let r = R();
        if (c31 === 0 && r > 90 + qH) return void (hl = 31);
        r = R();
        if (c45 === 0 && r > 90) return void (hl = 45);
        r = R();
        if (winter === 1 && r > 20) return void (hl = winterPick());
        r = R();
        if (others > 0 && c32 === 0 && r > 90) return void (hl = 32);
        r = R();
        if (knights > 0 && c30 === 0 && r > 90 + qW) return void (hl = 30);
        highlordFiller(2, 4);
      },
      // Year 2 (349).
      () => {
        let r = R();
        if (c31 === 0 && r > qH + (90 - turn * 10)) return void (hl = 31);
        r = R();
        if (c45 === 0 && r > 90) return void (hl = 45);
        r = R();
        if (others > 0 && c32 === 0 && r > 90 - turn * 2) return void (hl = 32);
        r = R();
        if (knights > 0 && c30 === 0 && r > qW + (90 - turn * 2)) return void (hl = 30);
        r = R();
        if (winter === 1 && r > 60) return void (hl = winterPick());
        highlordFiller(6, 5);
      },
      // Year 3 (350).
      () => {
        if (!(west === 0 || best > 2 || turn === 11)) {
          if (chain(40 + (qW - west * 15), 87 + (qW - west * 10), 50)) return;
        }
        let r = R();
        if (others > 0 && c32 === 0 && r > 75 - turn * 15) return void (ws = 32);
        r = R();
        if (knights > 0 && c30 === 0 && r > qW + (75 - turn * 15)) return void (ws = 30);
        r = R();
        if (c35 === 0 && r > 86 + (qW - west * 20)) return void (ws = 35);
        r = R();
        if (c45 === 0 && r > 85) return void (ws = 45);
        if (pickStep(c25, 90 + (qW - west * 20), pick33)) return;
        whitestoneFiller(37, 5, 11, 5, false);
      },
      // Year 4 (351).
      () => {
        if (!(best > 5)) {
          if (chain(qW + (30 - west * 20), 80 + (qW - west * 10), 30)) return;
        }
        fiftyNine(10);
        let r = R();
        if (c36 === 0 && turn > 17 && r > qW + (133 - turn * 3 - west * 20)) return void (ws = 36);
        if (pickStep(c25, qW + (130 - turn * 4 - west * 20), pick33)) return;
        if (pickStep(c19, qH + (125 - turn * 4), pick19)) return;
        r = R();
        if (others > 0 && c32 === 0 && r > 10) return void (ws = 32);
        r = R();
        if (knights > 0 && c30 === 0 && r > 10 + qW) return void (ws = 30);
        r = R();
        if (c35 === 0 && r > qW + (138 - turn * 3)) return void (ws = 35);
        r = R();
        if (c45 === 0 && r > 85) return void (ws = 45);
        whitestoneFiller(37, 6, 17, 5, true);
      },
      // Year 5 (352).
      () => {
        if (!(best > 5)) {
          if (chain(qW + (20 - west * 15), 50 + qW, 30)) return;
        }
        fiftyNine(10);
        let r = R();
        if (c36 === 0 && r > qW + (134 - turn * 5 - west * 30)) return void (ws = 36);
        if (pickStep(c25, qW + (130 - turn * 3 - west * 20), pick33)) return;
        if (pickStep(c19, qH + (130 - turn * 3), pick19)) return;
        r = R();
        if (c35 === 0 && r > 40 + qW) return void (ws = 35);
        r = R();
        if (c56 === 0 && r > 60 + qH) return void (ws = 56);
        r = R();
        if (c57 === 0 && r > 80 + qH) return void (ws = 57);
        r = R();
        if (c57 > 0 && c57 < 3 && r > 60 + qH) return void (ws = 60);
        r = R();
        if (c20 === 0 && r > 50) return void (ws = 20);
        lateFiller();
      },
      // Year 6 (353), and every later year.
      () => {
        if (!(best > 5)) {
          hl = best + 24;
          if (hl < 29) return void (ws = hl + 1);
        }
        fiftyNine(10 + qW);
        if (c36 === 0) return void (ws = 36);
        if (pickStep(c25, qW + (144 - turn * 4 - west * 30), pick33)) return;
        R(); // its value unused: no pick 19 in this year
        let r = R();
        if (c56 === 0 && r > 15) return void (ws = 56);
        r = R();
        if (c57 === 0 && r > 20 + qH) return void (ws = 57);
        r = R();
        if (c57 > 0 && c57 < 3 && r > 50) return void (ws = 60);
        r = R();
        if (c20 === 0 && r > 20 + qH) return void (ws = 20);
        lateFiller();
      },
    ];
    years[Math.min(year, 5)]!();
    return { hl, ws };
  }
};
