// Module W, the quests, written from docs/rules/quests.md: for the side whose turn it is, the
// quest screen; the troops on subversion patrol and the heroes' ratings, which make the quest's
// delay; the discovery roll; each hero's fate, with a menu (a human side) or a roll (a computer
// side) for each wounded or captured hero, and its outcome; the quest's two counters; and the
// champion status display. Then module A. W is an Applesoft program: its waits draw once with
// ctx.rnd before each yield, and its arithmetic follows the compiled rule (docs/rules/reading.md,
// "The Applesoft modules"). Without a screen every screen action and pause is skipped, and each
// box is a drawBox; the waits, the draws, the state block's writes and `say` are the same.

import type { AnimationApi, FileSource, ModuleStart, ScreenApi } from '../../engine/api';
import { fac } from '../../engine/applesoft/fac';
import { drawBox, Module } from '../../engine/rules/context';
import type { Keys, KeyWait } from '../../engine/rules/context';
import { MG, TU, UN } from '../../engine/state/block';
import { createPictures } from '../screen/pictures';

/** The cycles one pass of W's pause loop takes (quests.md, "What W uses of its context"). */
export const W_PASS_CYCLES = 1818;

const SPACE = 32;

/** W's DATA, V$(0) to V$(27) (quests.md, "W's DATA"). */
const V: readonly string[] = [
  'MAR/APR', 'MAY/JUN', 'JUL/AUG', 'SEP/OCT', 'WINTER', 'SPACE', 'BUTTON',
  'REST', 'SEEK AID', 'REJOIN', 'REST PARTY', 'WITHDRAW', 'SEEK AID', 'ESCAPE',
  'STAY', 'RESCUE', 'WOUNDED : NOT ON QUEST', 'CAPTURED: NOT ON QUEST', 'KILLED', 'WOUNDED : ON QUEST', 'OKAY    : ON QUEST',
  'EXTREMELY WELL', 'VERY WELL', 'AHEAD OF SCHEDULE', 'ON SCHEDULE', 'BEHIND SCHEDULE', 'POORLY', 'VERY POORLY',
];

/** The heroes who never take part (quests.md, Terms). */
const SKIPPED: readonly number[] = [0, 3, 8, 9, 11, 12, 13];

/** The unit arrays W reads (quests.md, Terms). */
const U1 = MG + 255;
const U2 = MG + 2 * 255;
const U6 = MG + 6 * 255;

/** The window as (left, width, top, bottom), into main memory 32-35. */
type Window = readonly [number, number, number, number];
const WHOLE: Window = [0, 40, 0, 24];
const PANEL: Window = [1, 24, 5, 11];
const LOWER: Window = [1, 39, 13, 23];

function setWindow(s: ScreenApi, w: Window): void {
  s.poke(32, w[0]);
  s.poke(33, w[1]);
  s.poke(34, w[2]);
  s.poke(35, w[3]);
}

/** A window set, then cleared (quests.md, "The screen's pieces"). */
function clearWindow(s: ScreenApi, w: Window): void {
  setWindow(s, w);
  s.home();
  s.call(3528);
}

/** Row first, then column. */
function at(s: ScreenApi, row: number, col: number): void {
  s.vtab(row);
  s.htab(col);
}

/** WL2's word w, printed by DRAW.F (quests.md, "A word w"). */
function printWord(s: ScreenApi, w: number): void {
  s.poke(0, w);
  s.poke(44, 83);
  s.poke(45, 222);
  s.call(3537);
}

/** RND times 100, stored. */
function roll(rnd: () => number): number {
  return fac(100).mul(rnd()).st();
}

export const questPhase: ModuleStart = function* questPhase(ctx): Keys {
  const st = ctx.state;
  const s = ctx.screen;
  const pictures: AnimationApi | undefined = s ? createPictures(s) : undefined;

  /** A file's bytes into main memory from `addr` on (quests.md, "A picture P"). */
  const load = (name: string, addr: number): void => {
    const bytes = (ctx.files as FileSource)(name);
    for (let i = 0; i < bytes.length; i++) s!.ram[addr + i] = bytes[i]!;
  };
  /** A picture drawn: its file at 18000, then init and one step. */
  const showPicture = (name: string): void => {
    load(name, 18000);
    pictures!.init(17009);
    pictures!.step();
  };
  const shortPause = (): void => {
    if (!s) return;
    s.normal();
    s.delay(2500 + 500 * st.peek(UN + 30), 'applesoft', W_PASS_CYCLES);
  };
  const longPause = (): void => {
    if (!s) return;
    s.normal();
    s.delay(6000 + 1000 * st.peek(UN + 30), 'applesoft', W_PASS_CYCLES);
  };

  // Part 1: the start.
  if (s) {
    load('AP', 17000);
    load('P2', 18000);
    clearWindow(s, WHOLE);
  }
  const turn = st.peek(TU);
  const side = st.peek(TU + 1);
  const computer = st.peek(UN + 20 + side) === 1;
  const heroes: number[] = [];
  for (let n = 15 - side * 15; n <= 25 - side * 11; n++) heroes.push(n);
  const heroAddr = (n: number): number => TU + 544 + n;
  const statusOf = (n: number): number => Math.floor(st.peek(heroAddr(n)) / 10);
  const ratingOf = (n: number): number => st.peek(heroAddr(n)) - 10 * statusOf(n);

  // Part 2: the quest screen.
  if (s) {
    at(s, 3, 7 - side);
    printWord(s, side);
    s.print(' QUEST');
    s.normal();
    s.boxAt(0, 0, 39, 23);
    s.boxAt(0, 12, 39, 12);
    s.boxAt(25, 0, 39, 12);
    s.boxAt(0, 4, 25, 12);
    pictures!.init(17009);
    pictures!.step();
  } else {
    drawBox(st, 39);
    drawBox(st, 39);
    drawBox(st, 39);
    drawBox(st, 25);
  }

  // Part 3: the troops on subversion patrol.
  let mine = 0;
  let others = 0;
  for (let u = 0; u <= 254; u++) {
    if (Math.floor(st.peek(U2 + u) / 128) === 0) continue;
    const t = st.peek(U6 + u);
    const type = Math.floor(t / 3);
    const owner = t - 3 * type;
    const troops = st.peek(MG + u) + 256 * Math.floor(st.peek(U1 + u) / 128);
    if (owner === side) {
      mine += troops * +(type !== 5) + troops * 70 * +(type === 5);
      if (mine > 400) mine = 400;
    } else {
      others += troops * +(type !== 5) + troops * 75 * +(type === 5);
      if (others > 1200) others = 1200;
    }
  }

  // Part 4: the heroes' ratings and the delay.
  let r = 0;
  for (const n of heroes) {
    const qs = statusOf(n);
    r = r + +(qs === 8) * ratingOf(n) - 3 * +(qs === 7);
  }
  const sum = fac(r).mul(ctx.rnd()).add(r).st();
  const rated = fac(15).divInto(sum).int().st();
  let delay = st.peek(TU + 570 + side) + 2 * side - rated - Math.floor(mine / 70) + Math.floor(others / 80);

  // Part 5: the party discovered.
  let discovered = 0;
  const x = roll(ctx.rnd);
  if (!(x < 100 - Math.floor(turn / 3) || turn < 6)) {
    ctx.say?.('PARTY DISCOVERED BY ENEMY!!');
    if (s) {
      at(s, 19, 7);
      s.inverse();
      s.print('PARTY DISCOVERED BY ENEMY!!');
      s.normal();
    }
    shortPause();
    discovered = 1;
    delay = fac(20).mul(ctx.rnd()).add(fac(20).add(delay).st()).st();
  }

  /** Hero n's status becomes `status`, its rating kept (quests.md, Terms). */
  const setStatus = (n: number, status: number): void => {
    st.poke(heroAddr(n), ratingOf(n) + 10 * status);
  };
  /** Hero n's panel (quests.md, "Hero n's panel"), with its status and rating as they are then. */
  const showPanel = (n: number, qs: number, ur: number): void => {
    if (!s) return;
    clearWindow(s, PANEL);
    clearWindow(s, LOWER);
    at(s, 6, 3);
    printWord(s, 116 + n);
    at(s, 8, 3);
    s.print('RATING: ');
    s.num(ur);
    at(s, 10, 3);
    printWord(s, 116 + n);
    if (qs === 5) {
      s.print(' CAPTURED!!');
      showPicture('P4');
    } else {
      s.print(' WOUNDED!!');
      showPicture('P5');
    }
  };
  /** A result for hero n (quests.md, "A result"). */
  const result = (n: number, text: string): void => {
    ctx.say?.(text);
    if (s) {
      at(s, 20, 3);
      printWord(s, 116 + n);
      s.print(` ${text}`);
    }
    shortPause();
  };
  /** DL + k + RND × k: DL + k stored, then the sum stored (quests.md, Part 8). */
  const addDelay = (k: number): void => {
    delay = fac(k).mul(ctx.rnd()).add(fac(k).add(delay).st()).st();
  };
  /** SEEK AID once healed: the second roll, and a discovery from 80 on (quests.md, Part 8). */
  const seekAidDiscovery = (n: number): void => {
    if (roll(ctx.rnd) < 80) return;
    discovered = 1;
    addDelay(5);
    result(n, 'DISCOVERED!!');
  };
  /** An escape's outcome by A and its three limits (quests.md, Part 8, ESCAPE and RESCUE). */
  const escape = (n: number, a: number, failed: number, free: number, wounded: number): void => {
    if (a > failed) {
      result(n, 'ESCAPE FAILED!!');
    } else if (a < free) {
      setStatus(n, 8);
      result(n, 'ESCAPED!!');
    } else if (a < wounded) {
      setStatus(n, 4);
      result(n, 'ESCAPED & WOUNDED!!');
    } else {
      setStatus(n, 6);
      if (s) showPicture('P6');
      result(n, 'KILLED!!');
    }
  };

  /** The menu's key loop for a human side, or the computer's choice (quests.md, Part 7). */
  function* choose(n: number, qs: number, ur: number, texts: readonly string[], cols: readonly number[], computerK: number): Generator<KeyWait, number, number> {
    showPanel(n, qs, ur);
    /** Item a (quests.md, "A menu's item a"); called only with a screen. */
    const drawItem = (a: number): void => {
      at(s!, 18, cols[a]!);
      s!.print(texts[a]!);
      s!.cr();
      s!.normal();
    };
    let k = 0;
    if (s) {
      for (let a = 0; a <= 2; a++) {
        if (a === k) s.inverse();
        drawItem(a);
      }
    }
    if (computer) return computerK;
    for (;;) {
      ctx.rnd();
      const wait: KeyWait = { kind: 'menu', title: 'HERO', options: [...texts], selected: k };
      const key: number = yield wait;
      if (key === SPACE) return k;
      let l: number;
      if (key === 8 || key === 74) l = k - 1;
      else if (key === 21 || key === 75) l = k + 1;
      else if (key === 10 || key === 77) l = k + 3;
      else if (key === 11 || key === 73) l = k - 3;
      else continue;
      if (l < 0) {
        l = l + 3;
        if (l > 2) l = l - 3;
      }
      if (l > 2) {
        l = l - 3;
        if (l < 0) l = l + 3;
      }
      const old = k;
      k = l;
      if (s) {
        drawItem(old);
        s.inverse();
        drawItem(k);
      }
    }
  }

  // Part 6: each hero's fate.
  for (const n of heroes) {
    if (SKIPPED.includes(n)) continue;
    let qs = statusOf(n);
    const ur = ratingOf(n);
    const wounded = qs === 4 || qs === 7;
    if (!(qs === 5 || qs === 6)) {
      if (roll(ctx.rnd) > 98 - 5 * discovered + 2 * +(turn < 5)) {
        setStatus(n, 5);
        qs = 5;
      } else if (!(roll(ctx.rnd) < 97 - 5 * discovered + 3 * +(turn === 1))) {
        if (!wounded) {
          setStatus(n, 7);
          qs = 7;
        } else {
          ctx.say?.('KILLED!!');
          if (s) {
            showPanel(n, qs, ur);
            at(s, 16, 3);
            s.inverse();
            printWord(s, 116 + n);
            s.print(' KILLED!!');
            showPicture('P6');
          }
          shortPause();
          setStatus(n, 6);
          qs = 6;
        }
      }
    }
    const rz = roll(ctx.rnd);

    // Parts 7 and 8: the menu by the status, and its outcome.
    if (qs === 4 || qs >= 9) {
      const k = yield* choose(n, qs, ur, ['REST', 'SEEK AID', 'REJOIN'], [3, 9, 19], +(rz > 20) + +(rz > 90));
      if (k === 0) {
        if (roll(ctx.rnd) > 40) {
          result(n, 'RECOVERING!!');
        } else {
          setStatus(n, 8);
          result(n, 'HEALED!!');
        }
      } else if (k === 1) {
        if (roll(ctx.rnd) > 60) {
          result(n, 'RECOVERING!!');
        } else {
          setStatus(n, 8);
          result(n, 'HEALED!!');
          seekAidDiscovery(n);
        }
      } else {
        delay = fac(2).add(delay).st();
        if (roll(ctx.rnd) > 20) {
          result(n, 'RECOVERING!!');
          setStatus(n, 7);
        } else {
          setStatus(n, 8);
          result(n, 'HEALED!!');
        }
      }
    } else if (qs === 5) {
      const k = yield* choose(n, qs, ur, ['ESCAPE', 'STAY', 'RESCUE'], [3, 11, 17], +(rz > 80) + +(rz > 90));
      if (k === 0) {
        const a = fac(ur * 2).subFrom(roll(ctx.rnd)).st();
        escape(n, a, 40, 15, 30);
      } else if (k === 2) {
        addDelay(5);
        escape(n, roll(ctx.rnd), 70, 35, 65);
      }
    } else if (qs === 7) {
      const k = yield* choose(n, qs, ur, ['REST PARTY', 'WITHDRAW', 'SEEK AID'], [3, 15, 25], +(rz > 5) + +(rz > 15));
      if (k === 0) {
        if (roll(ctx.rnd) > 20) {
          delay = fac(2).add(delay).st();
          result(n, 'RECOVERING!!');
        } else {
          setStatus(n, 8);
          result(n, 'HEALED!!');
        }
      } else if (k === 1) {
        if (roll(ctx.rnd) > 60) {
          result(n, 'RECOVERING FROM WOUNDS!!');
          setStatus(n, 4);
        } else {
          setStatus(n, 8);
          result(n, 'HEALED!!');
        }
      } else {
        if (roll(ctx.rnd) > 40) {
          result(n, 'RECOVERING!!');
          setStatus(n, 4);
        } else {
          setStatus(n, 8);
          result(n, 'HEALED!!');
          seekAidDiscovery(n);
        }
      }
    }
  }

  // Part 9: the quest's counters.
  let k = st.peek(TU + 572 + side);
  if (delay < 0) {
    delay = fac(delay).add(100).abs().st();
    k = k - 1;
  }
  if (delay > 200) {
    delay = fac(100).subFrom(delay).st();
    k = k + 1;
  }
  if (delay < 0 || delay > 200) delay = 100;
  st.poke(TU + 572 + side, k + 1);
  st.poke(TU + 570 + side, Math.floor(delay));

  // Part 10: the champion status display.
  if (s) {
    clearWindow(s, WHOLE);
    s.home();
    s.call(3528);
    s.boxAt(0, 0, 39, 23);
    setWindow(s, [1, 39, 1, 23]);
    at(s, 2, 3);
    printWord(s, side);
    s.print(' CHAMPION STATUS DISPLAY');
    s.cr();
    s.boxAt(0, 0, 39, 2);
    let row = 4;
    for (const n of heroes) {
      const qs = statusOf(n);
      at(s, row, 3);
      printWord(s, 116 + n);
      at(s, row, 13);
      s.print('(');
      s.num(ratingOf(n));
      s.print(')');
      at(s, row, 18);
      s.print(V[12 + qs] ?? '');
      s.cr();
      row = row + 1;
    }
    at(s, 20, 3);
    const d = st.peek(TU + 572 + side) - turn - 1;
    const text = V[21 + +(d > -3) + +(d > -2) + +(d > -1) + +(d > 0) + +(d > 1) + +(d > 2)]!;
    s.inverse();
    s.print('QUEST IS PROCEEDING ');
    s.print(text);
    s.cr();
  } else {
    drawBox(st, 39);
    drawBox(st, 39);
  }

  // Part 11: the end.
  if (computer) {
    longPause();
  } else {
    if (s) {
      at(s, 22, 3);
      s.print('PRESS <SPACE> TO CONTINUE');
    }
    for (;;) {
      ctx.rnd();
      const wait: KeyWait = { kind: 'space', screen: 'champions' };
      if ((yield wait) === SPACE) break;
    }
  }
  if (s) {
    clearWindow(s, WHOLE);
    s.poke(9, 1);
  }
  return Module.Reinforcements;
};
