// Module P, the news at the start of each turn, written from docs/rules/messages.md: the frame,
// the title, the picture and the date; the nations that fell, Silvanesti's desertion and the
// turn's two news events, each with a space wait while the picture animates; then, if the game
// goes on, where the Highlord armies are, maybe a report of an advance and maybe the turn's
// modifier (UN+28). P reads its DATA (the event table and the seasons) from its own file. Its
// waits draw nothing. Without a screen every screen action and pause is skipped, and each box
// is a write of 39 to $FCA7; the waits, the draws, the state block's writes and `say` are the same.

import type { AnimationApi, FileSource, ModuleStart, ScreenApi } from '../../engine/api';
import { fac } from '../../engine/applesoft/fac';
import { basicFor, drawBox, Module } from '../../engine/rules/context';
import type { Keys, KeyWait } from '../../engine/rules/context';
import { COUNTRY_DATA, COUNTRY_INDEX, TU, UD, UN } from '../../engine/state/block';
import type { StateBlock } from '../../engine/state/block';
import { compiledData } from '../../original/compiled';
import { createPictures } from '../screen/pictures';

const SPACE = 32;

/** The string lists P prints from, as (lo, hi) for main memory 44 and 45. */
type List = readonly [number, number];
const NATIONS: List = [133, 228];
const WORDS: List = [83, 222];
const FIRST_EVENTS: List = [0, 100];
const LATER_EVENTS: List = [75, 125];

/** The window as (left, width, top, bottom), into main memory 32-35. */
type Window = readonly [number, number, number, number];
const WHOLE: Window = [0, 40, 0, 24];
const FRAME: Window = [1, 39, 1, 23];
const BOTTOM: Window = [1, 39, 13, 23];

/** The modifiers' lines after the side's word (kind 4: by side, no word). */
const MODIFIER_LINES: Record<number, readonly string[]> = {
  1: [' DIPLOMATS ARE EXTREMELY', 'EFFECTIVE. THEY RECEIVE A BONUS IN', 'ALL OF THEIR DIPLOMATIC EFFORTS!'],
  2: [' ARMIES ARE BEING BETTER', 'TRAINED. THE QUALITY OF THEIR UNITS', 'MAY BE INCREASED!'],
  3: [' ARMIES GET A CHANCE TO', 'REST MORE. THEY RECOVER SOME OF', 'THEIR FATIGUE!'],
  5: [' LEADERS HAVE INSPIRED', 'THEIR ARMIES GIVING THEM A BONUS', 'IN COMBAT!'],
  6: [' FORCES HAVE THEIR COMBAT', 'EFFECTIVENESS REDUCED. THEIR LEADERS', 'ARE NOT MOTIVATING THEIR TROOPS!'],
};
const WEATHER: readonly (readonly string[])[] = [
  ['THE WEATHER IS EXTREMELY MILD AND', 'DRY ALLOWING GREATER MOVEMENT!'],
  ['THE WEATHER IS VERY POOR. RAINS HAVE', 'TURNED THE GROUND TO MUD. HIGH WINDS', 'HAVE HINDERED AIR AND SEA MOVEMENT!'],
];

function setWindow(s: ScreenApi, w: Window): void {
  s.poke(32, w[0]);
  s.poke(33, w[1]);
  s.poke(34, w[2]);
  s.poke(35, w[3]);
}

function clear(s: ScreenApi): void {
  s.home();
  s.call(3528);
}

/** Row first, then column. */
function at(s: ScreenApi, row: number, col: number): void {
  s.vtab(row);
  s.htab(col);
}

/** Print list L string i: DRAW.F's CALL 3537. */
function printList(s: ScreenApi, list: List, i: number): void {
  s.poke(0, i);
  s.poke(44, list[0]);
  s.poke(45, list[1]);
  s.call(3537);
}

/** Print a text and end the line. */
function line(s: ScreenApi, text: string): void {
  s.print(text);
  s.cr();
}

/** "100 times RND, stored". */
function hundredRnd(rnd: () => number): number {
  return fac(rnd()).mul(100).st();
}

/** The country of the square (x, y), from the run-length coded country map (messages.md, The country of a square). */
export function countryAt(state: StateBlock, x: number, y: number): number {
  let p = COUNTRY_DATA + state.peek(COUNTRY_INDEX + x) + (x > 39 ? 255 : 0);
  let covered = 0;
  for (;;) {
    const b = state.peek(p);
    p++;
    const run = Math.floor(b / 32);
    const code = b - run * 32;
    covered = 1 + (covered + run) + (code === 30 ? 15 : 0);
    if (code === 31) return 27;
    if (y >= covered) continue;
    return code === 30 ? 27 : code;
  }
}

export const turnMessages: ModuleStart = function* turnMessages(ctx, entry): Keys {
  // P's DATA, before anything else (ctx.files is called unchecked).
  const data = compiledData((ctx.files as FileSource)('P'), 19100);
  const first = (e: number): number => Number(data[e]);
  const season = (k: number): string => data[63 + k]!;

  const st = ctx.state;
  const s = ctx.screen;
  const pictures: AnimationApi | undefined = s ? createPictures(s) : undefined;
  const turn = st.peek(TU);

  /** The space wait with screen `screen`: only space goes on; one step of the picture a key. */
  function* spaceWait(screen: string): Generator<KeyWait, void, number> {
    let animate: (() => void) | undefined;
    if (s) {
      s.inverse();
      at(s, 11, 3);
      s.print('PRESS <SPACE> TO EXIT');
      animate = () => {
        pictures!.step();
        s.delay(500);
      };
    }
    for (;;) {
      const key: number = yield animate ? { kind: 'space', screen, animate } : { kind: 'space', screen };
      animate?.();
      if (key === SPACE) break;
    }
    if (s) {
      s.normal();
      at(s, 11, 3);
      s.spc(21);
      setWindow(s, BOTTOM);
      clear(s);
      s.normal();
    }
  }

  // 1. The screen cleared, the window inside the frame.
  if (s) {
    clear(s);
    setWindow(s, FRAME);
    clear(s);
  }

  // 2. The frame, the title, the picture and the date.
  if (s) {
    s.boxAt(0, 0, 39, 23);
    s.boxAt(0, 0, 39, 12);
    s.boxAt(25, 0, 39, 12);
    at(s, 3, 5);
    line(s, 'WAR OF THE LANCE');
    pictures!.init(17009);
    pictures!.step();
    const d = turn - 1;
    const q = Math.floor(d / 5);
    at(s, 5, 7);
    s.print(season(d - 5 * q));
    s.print(' ');
    s.num(348 + q);
    s.cr();
  } else {
    drawBox(st, 39);
    drawBox(st, 39);
    drawBox(st, 39);
  }

  // 3. Steps 4-6 only when P did not start after S's play-on.
  if (!entry.afterNews) {
    // 4. The fallen nations.
    let k = 0;
    for (let i = 0; i <= 19; i++) {
      const n = st.peek(TU + 6 + i);
      if (n === 255) break;
      if (s) {
        at(s, 15 + k, 3);
        printList(s, NATIONS, n);
        line(s, ' HAS FALLEN!!');
      }
      ctx.say?.(`nation ${n} HAS FALLEN!!`);
      k++;
    }
    if (k >= 1) yield* spaceWait('fallen');

    // 5. The desertion.
    if (st.peek(UN + 1) !== 0) {
      ctx.say?.('THE SILVANESTI CAPITAL HAS BEEN TAKEN. SOME OF THE SILVANESTI FORCES HAVE DESERTED!');
      if (s) {
        at(s, 15, 3);
        line(s, 'THE SILVANESTI CAPITAL HAS BEEN');
        at(s, 16, 3);
        line(s, 'TAKEN. SOME OF THE SILVANESTI FORCES');
        at(s, 17, 3);
        line(s, 'HAVE DESERTED!');
      }
      yield* spaceWait('desertion');
    }

    // 6. The two news events: the Highlord's, then Whitestone's.
    for (const e of [st.peek(UN + 10), st.peek(UN + 11)]) {
      if (e === 255) continue;
      if (s) {
        const from = first(e);
        basicFor(from, first(e + 1) - 1, (j) => {
          at(s, 14 + (j - from), 3);
          if (e < 30) printList(s, FIRST_EVENTS, j);
          else printList(s, LATER_EVENTS, j - 175);
          s.cr();
        });
      }
      yield* spaceWait(`event ${e}`);
    }
  }

  // 7. TU+1, the end test, the advance and the modifier.
  st.poke(TU + 1, 0);
  if (st.peek(TU + 3) >= 3) {
    // Where the Highlord armies are.
    for (let c = 0; c < 30; c++) st.poke(TU + 252 + c, 0);
    basicFor(0, st.peek(TU + 332), (slot) => {
      const x = st.peek(UD + slot * 4);
      const y = st.peek(UD + 1 + slot * 4);
      if (x === 255) return;
      const c = countryAt(st, x, y);
      if (c >= 25) return;
      if (Math.floor(st.peek(TU + 607 + c) / 50) !== 1) return;
      st.poke(TU + 252 + c, st.peek(TU + 252 + c) + 1);
    });

    // The report.
    if (!(hundredRnd(ctx.rnd) > 60 - turn * 3)) {
      let nation = -1;
      for (let n = 0; n <= 24; n++) {
        const r = hundredRnd(ctx.rnd);
        const count = st.peek(TU + 252 + n);
        const d = fac(count * 3).subFrom(r).st();
        if (count > 4 && d < 50) {
          nation = n;
          break;
        }
      }
      if (nation >= 0) {
        if (s) at(s, 15, 3);
        const r = hundredRnd(ctx.rnd);
        if (s) {
          const name = (): void => printList(s, NATIONS, nation);
          if (!(r < 75)) {
            line(s, 'THE HIGHLORD DRAGONARMIES HAVE');
            at(s, 16, 3);
            s.print('ADVANCED INTO ');
            name();
            s.print('.');
          } else if (!(r < 50)) {
            line(s, 'THE DRAGONARMIES HAVE MOVED INTO');
            at(s, 16, 3);
            name();
            s.print('.');
            line(s, ' THEY ARE CONTINUING');
            at(s, 17, 3);
            line(s, 'THEIR ASSAULT ON THE BRAVE');
            at(s, 18, 3);
            line(s, 'WHITESTONE FORCES.');
          } else if (!(r < 25)) {
            line(s, 'THE HIGHLORD ARMIES ARE ON THE');
            at(s, 16, 3);
            line(s, 'OFFENSIVE. THEY ARE NOW IN THE');
            at(s, 17, 3);
            s.print('NATION OF ');
            name();
            line(s, '.');
          } else {
            s.print('THE WHITESTONE FORCES IN ');
            name();
            at(s, 16, 3);
            line(s, 'ARE TRYING TO HURRIEDLY BUILD THEIR');
            at(s, 17, 3);
            line(s, 'DEFENSIVE POSITIONS.');
          }
        }
        yield* spaceWait('advance');
      }
    }

    // The turn's modifier.
    st.poke(UN + 28, 0);
    if (!(hundredRnd(ctx.rnd) > 80)) {
      const k = hundredRnd(ctx.rnd);
      const kind = 1 + +(k > 15) + +(k > 25) + +(k > 45) + +(k > 65) + +(k > 85);
      const side = hundredRnd(ctx.rnd) > 50 ? 1 : 0;
      if (!((turn < 3 && kind !== 4) || (turn < 5 && kind !== 4 && side === 1))) {
        if (s) at(s, 15, 3);
        st.poke(UN + 28, side + (kind * 2 - 1));
        if (s) {
          if (kind !== 4) printList(s, WORDS, side);
          const lines = kind === 4 ? WEATHER[side]! : MODIFIER_LINES[kind]!;
          lines.forEach((text, i) => {
            if (i > 0) at(s, 15 + i, 3);
            line(s, text);
          });
        }
        yield* spaceWait('modifier');
      }
    }

    // 8. The end.
    if (s) {
      setWindow(s, WHOLE);
      clear(s);
    }
    return Module.Quests;
  }

  // 8. The end.
  if (s) {
    setWindow(s, WHOLE);
    clear(s);
  }
  return Module.Status;
};
