// Module S, the end of each turn, written from docs/rules/status.md: the turn's modifier (better
// quality or less fatigue for one side), the country status, the score worked out, stored and
// shown, and GAME OVER when the last turn is past (with C to play on when offered); otherwise the
// last used slots, the initiative, recovery from fatigue, the forts and every unit's OP for the
// next turn, then the movement of the side with the initiative (B for a computer side, else D).
// S reads its DATA (the words and the base OPs) from its own file. Its waits draw nothing.
// Without a screen every screen action and the pause are skipped, and each box is a write of its
// right column to $FCA7; the draws, the map routines, the state writes, `say` and the waits are
// the same.

import type { FileSource, ModuleStart, ScreenApi } from '../../engine/api';
import { fac } from '../../engine/applesoft/fac';
import { fixed } from '../../engine/fixes';
import { basicFor, drawBox, Module, tileCode } from '../../engine/rules/context';
import type { Keys, KeyWait } from '../../engine/rules/context';
import { MG, NA, SL, TU, UD, UN } from '../../engine/state/block';
import type { Side } from '../../engine/state/units';
import { compiledData } from '../../original/compiled';
import { mapRoutines } from '../map/routines';

const SPACE = 32;

/** The string lists S prints from, as (lo, hi) for main memory 44 and 45. */
type List = readonly [number, number];
/** WL2.DAT's words: 0 HIGHLORD, 1 WHITESTONE. */
const WORDS: List = [83, 222];
/** NAT.DAT's names, string n nation n's. */
const NATIONS: List = [47, 229];

/** The range text of each victory level. */
const RANGES = ['(5000 TO 99999)', '(2000 TO 4999)', '(-2000 TO 1999)', '(-2001 TO -5000)', '(-5001 TO -99999)'];

/** The address of array k of unit u. */
const arr = (k: number, u: number): number => MG + 255 * k + u;

/** A unit type's points (status.md, Terms). */
export function points(t: number): number {
  if (t === 0 || t === 8) return 1;
  if (t === 1 || t === 3 || t === 4) return 2;
  if (t === 2) return 5;
  if (t === 5 || t === 7 || t === 11) return 100;
  if (t === 6 || t === 9) return 200;
  return 0;
}

/** The victory level of a score (0 decisive Whitestone … 4 decisive Highlord), by the limit. */
export function victoryLevel(score: number, limit: number): number {
  if (limit === 0) return 4;
  if (limit === 1) return 0;
  return (score < 5000 ? 1 : 0) + (score < 2000 ? 1 : 0) + (score < -2000 ? 1 : 0) + (score < -5000 ? 1 : 0);
}

/** The score as shown, by the limit. */
export function shownScore(score: number, limit: number): number {
  if (limit === 0) return score - 10000;
  if (limit === 1) return score + 10000;
  return score;
}

/** GAME OVER's result text for a shown score. */
export function resultText(shown: number): string {
  if (shown > 1999) return 'WHITESTONE VICTORIOUS!!';
  if (shown < -2000) return 'HIGHLORD VICTORIOUS!!';
  return 'STALEMATE!!';
}

/** Row first, then column. */
function at(s: ScreenApi, row: number, col: number): void {
  s.vtab(row);
  s.htab(col);
}

/** Print list L string n: DRAW.F's CALL 3537. */
function printList(s: ScreenApi, list: List, n: number): void {
  s.poke(0, n);
  s.poke(44, list[0]);
  s.poke(45, list[1]);
  s.call(3537);
}

export const statusPhase: ModuleStart = function* statusPhase(ctx): Keys {
  const st = ctx.state;
  const s: ScreenApi | undefined = ctx.screen;
  const peek = (a: number): number => st.peek(a);
  const poke = (a: number, v: number): void => st.poke(a, v);
  const word16 = (a: number): number => 256 * peek(a) + peek(a + 1);
  const key = (...k: (string | number)[]): void => ctx.rndKey?.(...k);

  // ---- 1. The start ----
  const turn = peek(TU);
  const limit = peek(TU + 3);
  const over = turn > limit;
  const offered = over && limit === 2 && ctx.playOnOffered === true;
  const snapshot = offered ? Uint8Array.from(st.bytes) : undefined;
  // S's DATA (ctx.files is called unchecked: no files, a throw before any write).
  const data = compiledData((ctx.files as FileSource)('S'));
  const word = (i: number): string => data[i]!;
  const base = (u: number): number => Number(data[27 + u]);

  // ---- The screens S reuses ----
  const frame = () => {
    if (s) {
      s.home();
      s.call(3528);
      s.boxAt(0, 0, 39, 23);
    } else drawBox(st, 39);
  };
  const titleBar = () => {
    if (s) {
      s.boxAt(0, 2, 39, 2);
      at(s, 2, 3);
    } else drawBox(st, 39);
  };
  const panel = (a: number, b: number) => {
    if (s) {
      s.boxAt(a, 9, b, 13);
      at(s, 12, a + 3);
    } else drawBox(st, b);
  };
  function* spaceWait(screen: string): Generator<KeyWait, void, number> {
    if (s) {
      at(s, 23, 3);
      s.inverse();
      s.print('PRESS <SPACE> TO CONTINUE');
      s.normal();
    }
    for (;;) {
      const k = yield { kind: 'space', screen };
      if (k === SPACE) return;
    }
  }

  // ---- The units' fields ----
  const slotOf = (u: number) => peek(arr(7, u));
  const typeOwner = (u: number) => {
    const a6 = peek(arr(6, u));
    const type = Math.floor(a6 / 3);
    return { type, owner: a6 - 3 * type };
  };
  const square = (slot: number, owner: number) => {
    const a = UD + 4 * (slot + 180 * owner);
    return { x: peek(a), y: peek(a + 1) };
  };
  const status = (n: number) => Math.floor(peek(TU + 607 + n) / 50);
  const terrain = (x: number, y: number) => peek(TU + 94 + tileCode(st, x, y));
  const zoc = (owner: number, x: number, y: number) =>
    mapRoutines.zoneOfControl(st, ctx.tables, owner as Side, x, y).total !== 0 ? 1 : 0;
  const slotUnit = (d: number, k: number) => peek(SL + k + 180 * d);

  // ---- 2. The turn's modifier ----
  const m = peek(UN + 28);
  if (m >= 3 && m <= 6) {
    const d = m === 3 || m === 5 ? 0 : 1;
    const e = peek(TU + 332 + (fixed(ctx, 'fortune') ? d : 0));
    if (m <= 4) {
      basicFor(0, e, (k) => {
        const u = slotUnit(d, k);
        if (u === 255) return;
        const a1 = peek(arr(1, u));
        const hi = Math.floor(a1 / 128);
        const low = a1 - 128 * hi;
        const quality = Math.floor(low / 15);
        const item = low - 15 * quality;
        key('event quality', turn, u);
        const r = fac(ctx.rnd()).mul(100).st();
        if (quality < 7 && r > 70) poke(arr(1, u), item + (hi * 128 + 15 * (quality + 1)));
      });
    } else {
      basicFor(0, e, (k) => {
        const u = slotUnit(d, k);
        if (u === 255) return;
        const a5 = peek(arr(5, u));
        const fatigue = Math.floor(a5 / 10);
        const ordinal = a5 - 10 * fatigue;
        key('event fatigue', turn, u);
        const t = fac(ctx.rnd()).mul(4).add(3).st();
        const f = fac(10).divInto(t).mul(fatigue).int().st();
        poke(arr(5, u), ordinal + 10 * f);
      });
    }
  }

  // ---- 3. The country status ----
  frame();
  titleBar();
  if (s) {
    s.print('WAR OF THE LANCE COUNTRY STATUS');
    s.cr();
    let row = 3;
    for (let h = 0; h <= 3; h++) {
      let col = 3;
      let any = false;
      s.inverse();
      s.cr();
      s.htab(3);
      s.print(word(h + 10));
      s.print(' COUNTRIES');
      s.cr();
      row += 2;
      s.normal();
      for (let n = 0; n <= 24; n++) {
        const sn = status(n);
        const heading = sn === 1 ? 0 : sn === 0 ? 1 : sn > 2 ? 2 : 3;
        if (heading !== h) continue;
        any = true;
        at(s, row, col);
        printList(s, NATIONS, n);
        col += 13;
        if (col > 30) {
          row++;
          col = 3;
        }
      }
      if (!any) {
        s.htab(3);
        s.print('NO COUNTRIES');
        col = 4;
      }
      if (col > 3) row++;
      s.cr();
    }
  }
  yield* spaceWait('countries');

  // ---- 4. The score ----
  frame();
  panel(9, 29);
  if (s) s.print('CALCULATING SCORE');

  // 4.2 The tallies.
  for (let i = 0; i <= 47; i++) poke(NA + i, 0);
  const addTo = (a: number, n: number) => {
    const w = word16(a) + n;
    poke(a, Math.floor(w / 256));
    poke(a + 1, w - 256 * Math.floor(w / 256));
  };
  for (let u = 0; u <= 254; u++) {
    const a1 = peek(arr(1, u));
    const troops = peek(arr(0, u)) + 256 * Math.floor(a1 / 128);
    if (troops === 0) continue;
    const a3 = peek(arr(3, u));
    const carrying = Math.floor(a3 / 128);
    const rest3 = a3 - 128 * carrying;
    const nation = rest3 - 32 * Math.floor(rest3 / 32);
    if (nation < 25 && status(nation) === 2) continue;
    const onPatrol = Math.floor(peek(arr(2, u)) / 128);
    if (slotOf(u) === 255 && onPatrol === 0 && carrying === 0) continue;
    const { type, owner } = typeOwner(u);
    addTo(NA + 2 * owner + 4 * type, troops);
  }
  for (let c = 0; c <= 25; c++) {
    const v = Math.floor(peek(TU + 544 + c) / 10);
    if (v === 5 || v === 6) continue;
    addTo(NA + 44 + 2 * (c < 15 ? 1 : 0), 1);
  }

  // 4.3 The score.
  let score = 0;
  if (turn !== 1) {
    for (let t = 0; t <= 11; t++) {
      for (let o = 0; o <= 1; o++) {
        score += points(t) * (word16(TU + 46 + 4 * t + 2 * o) - word16(NA + 4 * t + 2 * o)) * (1 - 2 * o);
      }
    }
  }
  for (let n = 0; n <= 24; n++) {
    const sn = status(n);
    if (sn === 2) continue;
    score += 200 * (-1 + 2 * (sn === 1 || sn === 3 ? 1 : 0));
  }

  // 4.4 Storing it.
  let v = score + 30000;
  if (v > 60000) v = 60000;
  const mod256 = (x: number) => ((x % 256) + 256) % 256;
  poke(TU + 4, mod256(Math.floor(v / 256)));
  poke(TU + 5, mod256(v - 256 * Math.floor(v / 256)));
  ctx.say?.(`SCORE: ${score}`);

  // 4.5 The score screen.
  const shown = shownScore(score, limit);
  const level = victoryLevel(score, limit);
  frame();
  titleBar();
  if (s) {
    at(s, 2, 3);
    s.print('DATE:');
    s.print(word((turn - 1) % 5));
    s.print(' ');
    s.num(348 + Math.floor((turn - 1) / 5));
    s.print('        SCORE:');
    s.num(shown);
    s.cr();
    at(s, 4, 3);
    s.print('VICTORY LEVEL: ');
    s.print(word(5 + level));
    s.cr();
    at(s, 5, 3);
    s.print(word(5 + level));
    s.print(': ');
    s.print(RANGES[level]!);
    s.cr();
    s.inverse();
    for (let o = 0; o <= 1; o++) {
      at(s, 7, 18 + 11 * o);
      printList(s, WORDS, o);
    }
    at(s, 9, 3);
    s.print('UNIT TYPE (VP) LOST LEFT  LOST LEFT');
    s.cr();
    s.normal();
    at(s, 10, 3);
    s.print('--------- ---- ---- ----- ---- -----');
    s.cr();
    for (let k = 0; k <= 10; k++) {
      const t = k === 10 ? 11 : k;
      const r = 11 + k;
      at(s, r, 3);
      s.print(word(16 + k));
      s.htab(13);
      s.num(points(t));
      for (let o = 0; o <= 1; o++) {
        const col = 18 + 11 * o;
        const now = word16(NA + 4 * t + 2 * o);
        const start = word16(TU + 46 + 4 * t + 2 * o);
        at(s, r, col);
        s.num(start - now);
        s.cr();
        at(s, r, col + 5);
        s.num(now);
        s.cr();
      }
    }
  }

  // ---- 5. GAME OVER ----
  if (over) {
    const result = resultText(shown);
    ctx.say?.(`${result}  GAME OVER.`);
    if (s) {
      at(s, 23, 3);
      s.inverse();
      s.print(result);
      s.print('  GAME OVER.');
    }
    if (!snapshot) {
      for (;;) yield { kind: 'space', screen: 'game over' };
    }
    for (;;) {
      const k = yield { kind: 'space', screen: 'game over', playOn: true };
      if (k === 67 || k === 99) break;
    }
    st.bytes.set(snapshot, 0);
    poke(TU + 3, 200);
    ctx.playOn?.();
    return Module.Messages;
  }
  yield* spaceWait('score');

  // ---- 6. The last used slots ----
  for (let d = 0; d <= 1; d++) {
    let last = 0;
    for (let k = 0; k <= 179 - 20 * d; k++) if (slotUnit(d, k) < 255) last = k;
    poke(TU + 332 + d, last);
  }

  // ---- 7. The initiative ----
  const sv = 256 * peek(TU + 4) + (peek(TU + 5) - 30000);
  let side = 0;
  if (turn >= 4) {
    const a = fac(200).divInto(sv).subFrom(60).st();
    key('initiative', turn);
    const b = fac(ctx.rnd()).mul(10).st();
    const c = fac(2).divInto(turn).subFrom(b).add(a).st();
    const p = fac(ctx.rnd()).mul(100).st();
    side = turn === 7 || c < p ? 1 : 0;
  }
  poke(TU + 1, side);
  frame();
  panel(6 - side, 32 + side);
  if (s) {
    printList(s, WORDS, side);
    s.print(' HAS INITIATIVE');
  }
  poke(UN + 23, side);
  if (s) s.delay(5000 + 2000 * peek(UN + 30));
  frame();
  panel(10, 27);
  if (s) s.print('RECOVERY PHASE');

  // ---- 8. Recovery ----
  if (!(turn === 1 || turn % 5 === 0)) {
    for (let u = 0; u <= 254; u++) {
      const slot = slotOf(u);
      if (slot === 255) continue;
      const rest2 = peek(arr(2, u)) % 128;
      const opLeft = rest2 % 64;
      const rest3 = peek(arr(3, u)) % 128;
      const nation = rest3 % 32;
      const a5 = peek(arr(5, u));
      const fatigue = Math.floor(a5 / 10);
      const ordinal = a5 - 10 * fatigue;
      const { type, owner } = typeOwner(u);
      side = owner;
      const { x, y } = square(slot, owner);
      if (x > 69) continue;
      const ter = terrain(x, y);
      const z = zoc(owner, x, y);
      let pct = 100;
      let divisor = 1;
      if (nation <= 24) {
        const hx = peek(NA + 84 + nation);
        const hy = peek(NA + 85 + nation);
        let dist = Math.abs(x - hx);
        if (dist < Math.abs(y - hy)) dist = Math.abs(y - hy);
        divisor =
          1 + (type === 1 || type === 7 ? 1 : 0) + 9 * (type === 2 ? 1 : 0) + 3 * (type >= 3 && type <= 5 ? 1 : 0);
        const far = [3, 8, 10, 11, 14, 15, 17, 18].includes(nation) ? 1 : 0;
        dist = fac(2).divInto(2 - far).mul(dist).int().st();
        const rough = [9, 14, 15, 16, 18].includes(ter) ? 20 : 0;
        pct = 100 + (rough - 2 * dist - (owner === 0 ? 1 : 0) * (30 - turn));
        if (pct < 33) pct = 33;
        if (pct > 100) pct = 100;
      }
      const share = fac(100).divInto(pct).mul(opLeft * (2 - z)).st();
      let f = fac(divisor).divInto(share).int().subFrom(fatigue - 1).st();
      if (f < 0) f = 0;
      poke(arr(5, u), ordinal + 10 * f);
    }
  }

  // ---- 9. Forts and OP ----
  const scale = 10 + (2 * (m === 7 ? 1 : 0) - 2 * (m === 8 ? 1 : 0));
  const favoured = fixed(ctx, 'initiative') ? peek(TU + 1) : side;
  for (let u = 0; u <= 254; u++) {
    const b = base(u);
    const slot = slotOf(u);
    if (slot === 255) continue;
    const { type, owner } = typeOwner(u);
    const { x, y } = square(slot, owner);
    if (x === 255) continue;
    const a2 = peek(arr(2, u));
    const onPatrol = Math.floor(a2 / 128);
    const opLeft = (a2 - 128 * onPatrol) % 64;
    if (type === 0 || type === 1 || type === 8) {
      const ter = terrain(x, y);
      const z = zoc(owner, x, y);
      if (!(z === 1 || ter === 9 || (ter > 13 && ter < 19 && ter !== 17))) {
        key('dig in', turn, u);
        const r = fac(ctx.rnd()).mul(100).st();
        const still = opLeft >= b ? 1 : 0;
        if (!(r > 30 * (opLeft > 2 ? 1 : 0) + 60 * still)) {
          const a4 = peek(arr(4, u));
          let fort = Math.floor(a4 / 32);
          const low = a4 - 32 * fort;
          const q = fac(ctx.rnd()).mul(100).st();
          fort = fort + 1 + (still === 1 && q > 60 ? 1 : 0);
          if (fort > 7) fort = 7;
          poke(arr(4, u), low + 32 * fort);
        }
      }
    }
    const k = 4 + (favoured === owner ? 1 : 0);
    let op = fac(4).divInto(k).mul(b).int().st();
    op = fac(10).divInto(scale).mul(op).int().st();
    if (op < 3) op = 3;
    if (op > 60) op = 60;
    poke(arr(2, u), op + 128 * onPatrol);
  }

  // ---- 10. The end ----
  if (s) {
    s.poke(32, 0);
    s.poke(33, 40);
    s.poke(34, 0);
    s.poke(35, 24);
    s.home();
    s.call(3528);
  }
  const i = peek(UN + 23);
  return peek(UN + 20 + i) === 1 ? Module.ComputerTurn : Module.Movement;
};
