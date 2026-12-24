// Module E's deployment, from docs/rules/diplomacy.md, Parts 16 to 18: the Maelstrom's square,
// the joining nation's units placed near its centre square (their troops scaled by the side's
// strength option and added to the side's totals), and DEPLOY, where a human side moves each new
// unit about within the nation's country. Here `side` is the side the nation joined, which in a
// war the Highlord declares is not always the mover.

import type { KeyWait, ModuleContext, ScreenApi } from '../../engine/api';
import { fac } from '../../engine/applesoft/fac';
import { SL, TU, UD, UN } from '../../engine/state/block';
import type { Side } from '../../engine/state/units';
import { mapRoutines } from '../map/routines';
import {
  U0, U1, U3, U4, U5, U6, U7, U9, blankRows, bottomLine, countryOf, cursorDrawn, cursorKeys, listSquare, menu, pause,
  printNation, printWord, stackingCount, stepX, stepY, typeOf, windowCentred,
} from './pieces';
import type { Cursor } from './pieces';

/** The Blood Sea's four squares, tried in order (Part 16). */
const MAELSTROM_SQUARES: [number, number][] = [[58, 12], [63, 19], [55, 22], [52, 17]];

/**
 * Part 16: the Maelstrom's square. Rounds of four tries, at most ten; each try lists its square
 * and draws one number. The last square tried.
 */
export function maelstromSquare(ctx: ModuleContext, turn: number, side: number): [number, number] {
  let last: [number, number] = MAELSTROM_SQUARES[0]!;
  for (let round = 0; round < 10; round++) {
    for (const sq of MAELSTROM_SQUARES) {
      last = sq;
      const { count } = listSquare(ctx, sq[0], sq[1]);
      ctx.rndKey?.('diplomacy', turn, side, 'maelstrom');
      const r = fac(ctx.rnd()).mul(99).st();
      if (count === 0 && r > 25) return last;
    }
  }
  return last;
}

/** The first unit number of nation `joined` (Part 17, step 1). */
function firstUnit(joined: number): number {
  const is = (...ns: number[]): number => (ns.includes(joined) ? 1 : 0);
  return 37 + 23 * is(1, 6, 10, 23) + 43 * is(5, 14, 19) + 60 * is(2, 16, 18) + 86 * is(13, 15, 24)
    + 112 * is(7, 17, 21, 22) + 136 * is(3, 4, 9, 20);
}

/**
 * Part 17: the nation's units placed, searching out from (cx, cy). Returns the number placed;
 * their slots are in TU + 6 on.
 */
export function placeUnits(ctx: ModuleContext, side: number, joined: number, cx: number, cy: number): number {
  const st = ctx.state;
  const s = ctx.screen;
  const t = ctx.tables;
  let tx = cx;
  let ty = cy;
  let bx = cx;
  let by = cy;
  let ring = 0;
  let placed = 0;

  for (let u = firstUnit(joined); u <= 244; u++) {
    if ((st.peek(U3 + u) % 128) % 32 !== joined) continue;
    let dir = 0;

    // The troops: scaled by the side's strength option, and added to the side's total.
    const type = typeOf(st, u);
    const tot = TU + 46 + (side * 2 + type * 4);
    const v1 = st.peek(U1 + u);
    let troops = st.peek(U0 + u) + 256 * Math.floor(v1 / 128);
    const rest = v1 - 128 * Math.floor(v1 / 128);
    const option = st.peek(TU + 330 + side);
    if (option < 6 && (type < 5 || type === 8)) {
      // diplomacy.md, "Comparisons and the FAC": the scaled troops.
      troops = fac(10).divInto(4 + option * 2).mul(troops).int().st();
      const hi = Math.floor(troops / 256);
      st.poke(U0 + u, troops - 256 * hi);
      st.poke(U1 + u, (rest % 15) + (hi * 128 + Math.floor(rest / 15) * 15));
    }
    const sum = troops + (256 * st.peek(tot) + st.peek(tot + 1));
    st.poke(tot, Math.floor(sum / 256));
    st.poke(tot + 1, sum - 256 * Math.floor(sum / 256));

    // The Maelstrom's leader: its owner set, never placed.
    if (u === 229) {
      st.poke(U6 + u, side + 3 * type);
      continue;
    }

    // The search for a square that passes.
    let found = false;
    for (;;) {
      const { count, firstSide } = listSquare(ctx, tx, ty);
      if (count <= 9) {
        if (joined === 10) found = true;
        else found = stackingCount(st, u, tx, ty, count, firstSide) === 0 && countryOf(st, tx, ty) === joined;
      }
      if (found) break;
      dir = dir + 1;
      if (dir < 9) {
        tx = bx + stepX(st, dir);
        ty = by + stepY(st, dir);
        continue;
      }
      // The ring.
      let next = false;
      for (;;) {
        ring = ring + 1;
        tx = bx + stepX(st, ring);
        ty = by + stepY(st, ring);
        if (countryOf(st, tx, ty) === joined) {
          bx = tx;
          by = ty;
          next = true;
          break;
        }
        if (joined === 0) {
          bx = 40;
          by = 32;
          next = true;
          break;
        }
        if (ring > 7) break;
      }
      if (!next) break;
    }
    if (!found) continue;

    // Place: the first free slot of the side.
    let free = 0;
    let pos = 0;
    for (let sl = 0; sl <= 179 - 20 * side; sl++) {
      pos = sl + 180 * side;
      if (st.peek(UD + 4 * pos) === 255) {
        free = sl;
        break;
      }
    }
    st.poke(UD + 4 * pos + 2, st.peek(U9 + u) + 64 + 17 * side);
    st.poke(U9 + u, 63);
    if (st.peek(TU + 332 + side) < free) st.poke(TU + 332 + side, free);
    st.poke(U6 + u, side + 3 * type);
    const e = UD + 4 * (free + 180 * side);
    const wasFree = st.peek(e) === 255 && st.peek(e + 1) === 255;
    mapRoutines.placeUnit(st, t, side as Side, free, tx, ty);
    if (s) {
      s.poke(8, tx);
      s.poke(9, ty);
      s.poke(251, side);
      s.poke(235, free);
      if (wasFree && tx <= t.maxX && ty <= t.maxY) s.map.changedSquare();
      s.call(3534);
    }
    tx = bx;
    ty = by;
    st.poke(TU + 6 + placed, free);
    placed = placed + 1;
    st.poke(U7 + u, free);
    st.poke(SL + free + 180 * side, u);
  }
  if (s) s.work(0, 'alliance');
  return placed;
}

/** A unit's name at row 22 (Part 18). */
function unitName(s: ScreenApi, ctx: ModuleContext, unit: number): void {
  const st = ctx.state;
  s.vtab(22);
  s.htab(1);
  s.normal();
  const nation = (st.peek(U3 + unit) % 128) % 32;
  const type = typeOf(st, unit);
  const ordinal = st.peek(U5 + unit) % 10;
  const race = st.peek(U4 + unit) % 32;
  if (nation !== 27) {
    printNation(s, nation);
    s.print(' ');
  }
  if (type === 7) {
    const w = 77 + st.peek(TU + 384 + unit - 219);
    if (w > 101 && w !== 104) {
      printWord(s, w);
      s.print(' ');
    }
  }
  if (type !== 7) {
    printWord(s, 20 + ordinal);
    s.print(' ');
    if (race < 22) {
      printWord(s, 30 + race);
      s.print(' ');
    }
  }
  printWord(s, 8 + type);
}

/** Part 18's refusals, by the check's answer. */
const REFUSALS = ['', 'ILLEGAL STACKING!!', 'ILLEGAL TERRAIN!!'];

/**
 * Part 18: DEPLOY, for a human side and any nation but the Maelstrom: each new unit in turn,
 * moved with the cursor and checked on space, until EXIT.
 */
export function* deployUnits(ctx: ModuleContext, side: number, joined: number, placed: number, labels: string[]): Generator<KeyWait, void, number> {
  const st = ctx.state;
  const s = ctx.screen;
  let k = 0;
  let choice = 0;
  if (st.peek(UN + 20 + side) === 1 || joined === 10) return;
  const item = (s: ScreenApi, i: number): void => {
    s.vtab(22);
    s.htab(1 + 11 * i);
    s.print(labels[12 + i]!);
    s.normal();
  };
  for (;;) {
    if (s) {
      s.call(3549);
      s.vtab(21);
      s.htab(1);
      printWord(s, side);
      s.print(' DEPLOY ');
      printNation(s, joined);
      s.print(' UNITS');
      s.normal();
    }
    choice = yield* menu(ctx, 'DEPLOY', choice, 1, 2, item, false, side);
    if (choice === 1) return;

    // The unit.
    const slot = st.peek(TU + 6 + k);
    const unit = st.peek(SL + slot + 180 * side);
    const e = UD + 4 * (slot + 180 * side);
    const c: Cursor = { x: st.peek(e), y: st.peek(e + 1) };
    if (s) {
      s.call(3549);
      unitName(s, ctx, unit);
      bottomLine(s, st, c.x, c.y);
      windowCentred(s, c.x, c.y);
      cursorDrawn(s, c.x, c.y);
    }
    // The move, then the check, until the square is accepted.
    for (;;) {
      yield* cursorKeys(ctx, c, { side, slot });
      const { count, firstSide } = listSquare(ctx, c.x, c.y);
      let message = 'UNIT MUST DEPLOY IN OWN COUNTRY!!';
      if (countryOf(st, c.x, c.y) === joined) message = REFUSALS[stackingCount(st, unit, c.x, c.y, count, firstSide)]!;
      if (message && s) {
        s.vtab(23);
        s.htab(1);
        s.inverse();
        s.print(message);
        s.normal();
        pause(s, st);
        blankRows(s, 23, 23, 1);
      }
      choice = 0;
      if (!message) break;
    }
    if (s) {
      s.poke(8, c.x);
      s.poke(9, c.y);
      s.call(3531);
    }
    k = k + 1;
    if (k >= placed) k = 0;
  }
}
