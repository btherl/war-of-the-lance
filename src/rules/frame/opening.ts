// Module U, the opening menus, written from docs/rules/opening.md: NEW GAME or SAVED GAME,
// then either the options A)-I) (A)-J) with the remake's B) WHITESTONE) and the new game's
// set-up, or the saved-game menu (the catalog, a saved game recalled, EXIT). It draws RND only
// in the new game's strategy, never while it waits. Without a screen every screen action,
// pause and write into main memory is skipped, and neither WL.SHP nor WL.INIT is asked for;
// the waits, the draw, the save disk's calls and the state block's writes are the same.

import type { ModuleStart, NewGameOptions, ScreenApi } from '../../engine/api';
import { Module } from '../../engine/rules/context';
import type { Keys, KeyWait } from '../../engine/rules/context';
import { NO_DISK } from '../../engine/save/save-disk';
import { applyOptions, chooseStrategy, loadGameData } from '../start/new-game';
import { catalogListing } from './catalog';
import { inputString } from './input';
import { loader } from './loader';

const SPACE = 32;
const LEFT = 8;
const RIGHT = 21;
const UP = 11;
const DOWN = 10;
const KEY_I = 73;
const KEY_J = 74;
const KEY_K = 75;
const KEY_M = 77;

const PRESS_SPACE = 'PRESS <SPACE> TO CONTINUE';
const PRESS_CURSOR = 'PRESS <SPACE> OR CURSOR KEYS';
const LETTERS = 'ABCDEFGHIJ';

/** The window as (left, width, top, bottom), into main memory 32-35. */
type Window = readonly [number, number, number, number];
const WHOLE: Window = [0, 40, 0, 24];
const INNER: Window = [1, 38, 5, 23];

/** Where an error goes (the original's ONERR GOTO line), or none. */
type Onerr = 'none' | 'disk error' | 'saved-game menu' | 'catalog step 4';

/** Where U goes next, between its screens. */
type Place = 'options' | 'disk prompt' | 'saved-game menu' | 'catalog step 4' | 'disk error';

/** The options, as U's variables (1 computer / 0 human; SC 0 the scenario, 1 the campaign). */
interface Options {
  HC: number;
  WC: number;
  SC: number;
  LP: number;
  HL: number;
  WL: number;
  HR: number;
  WR: number;
  AC: number;
}

type Line = 'HC' | 'WC' | 'SC' | 'LP' | 'HL' | 'WL' | 'HR' | 'WR' | 'AC' | 'PLAY';

/** Each numbered line's label after its ')', 17 characters with the leading space. */
const LABELS: Record<'LP' | 'HL' | 'WL' | 'HR' | 'WR' | 'AC', string> = {
  LP: ' LEVEL OF PLAY   ',
  HL: ' STRENGTH-HL     ',
  WL: ' STRENGTH-WS     ',
  HR: ' REPLACEMENTS-HL ',
  WR: ' REPLACEMENTS-WS ',
  AC: ' ALLIANCE LEVEL  ',
};

/** The options menu's item texts, by line. */
const ITEM_TEXT: Record<Line, string> = {
  HC: 'HIGHLORD',
  WC: 'WHITESTONE',
  SC: 'GAME SELECTION',
  LP: 'LEVEL OF PLAY',
  HL: 'STRENGTH-HL',
  WL: 'STRENGTH-WS',
  HR: 'REPLACEMENTS-HL',
  WR: 'REPLACEMENTS-WS',
  AC: 'ALLIANCE LEVEL',
  PLAY: 'PLAY GAME',
};

const SAVED_ITEMS = ['CATALOG DISK', 'RECALL SAVE GAME', 'EXIT'];

/** The save files' pages in the state block, for NAME.D1, .D2 and .D3. */
const PAGES = [0xd000, 0xe000, 0xf000];

/** Home, then the window cleared. */
function clear(s: ScreenApi): void {
  s.home();
  s.call(3528);
}

function setWindow(s: ScreenApi, w: Window): void {
  s.poke(32, w[0]);
  s.poke(33, w[1]);
  s.poke(34, w[2]);
  s.poke(35, w[3]);
}

/** Row first, then column. */
function at(s: ScreenApi, row: number, col: number): void {
  s.vtab(row);
  s.htab(col);
}

function title(s: ScreenApi): void {
  s.boxAt(0, 0, 9, 4);
  s.boxAt(28, 0, 39, 4);
  at(s, 3, 12);
  s.print('WAR OF THE LANCE');
}

function frame(s: ScreenApi): void {
  clear(s);
  s.boxAt(0, 0, 39, 23);
  s.boxAt(0, 4, 39, 4);
  title(s);
}

function secondFrame(s: ScreenApi): void {
  clear(s);
  s.boxAt(0, 0, 39, 4);
  s.boxAt(0, 0, 39, 23);
  title(s);
  setWindow(s, WHOLE);
}

/** HUMAN / COMPUTER with the value's word in inverse; the line not ended. */
function pair(s: ScreenApi, v: number): void {
  if (v === 0) s.inverse();
  s.print('HUMAN');
  s.normal();
  s.print('  ');
  if (v === 1) s.inverse();
  s.print('COMPUTER');
  s.normal();
}

/** `1 2 3 4 5` with the digit v in inverse (the empty parts printed too); the line not ended. */
function scale(s: ScreenApi, v: number): void {
  const text = '1 2 3 4 5';
  const i = (v - 1) * 2;
  s.print(text.slice(0, i));
  s.inverse();
  s.print(String(v));
  s.normal();
  s.print(text.slice(i + 1));
}

/** An option's next value: 1 to 5, then 1 again. */
const nextValue = (v: number): number => (v === 5 ? 1 : v + 1);

export const openingMenu: ModuleStart = function* openingMenu(ctx): Keys {
  const s = ctx.screen;
  const offered = ctx.whitestoneOffered === true;
  const disk = ctx.saveDisk ?? NO_DISK;
  const lines: readonly Line[] = offered
    ? ['HC', 'WC', 'SC', 'LP', 'HL', 'WL', 'HR', 'WR', 'AC', 'PLAY']
    : ['HC', 'SC', 'LP', 'HL', 'WL', 'HR', 'WR', 'AC', 'PLAY'];
  const last = lines.length - 1;

  const o: Options = { HC: 1, WC: 0, SC: 0, LP: 3, HL: 3, WL: 3, HR: 3, WR: 3, AC: 3 };
  let ng = 0;
  let si = 0;
  let d = 0;
  let onerr: Onerr = 'none';

  /** Option line n: its letter in whatever video is set, then normal and its text. */
  const drawLine = (sc: ScreenApi, n: number): void => {
    at(sc, 7 + n, 3);
    sc.print(LETTERS[n]!);
    sc.normal();
    const line = lines[n]!;
    switch (line) {
      case 'HC':
        sc.print(') HIGHLORD        ');
        pair(sc, o.HC);
        return;
      case 'WC':
        sc.print(') WHITESTONE      ');
        pair(sc, o.WC);
        return;
      case 'SC':
        sc.print(') GAME SELECTION  ');
        if (o.SC === 0) sc.inverse();
        sc.print('SCENARIO');
        sc.normal();
        sc.print(' ');
        if (o.SC === 1) sc.inverse();
        sc.print('CAMPAIGN');
        sc.normal();
        return;
      case 'PLAY':
        sc.print(')');
        sc.print(' ');
        sc.print('PLAY GAME');
        sc.cr();
        sc.normal();
        return;
      default:
        sc.print(')');
        sc.print(LABELS[line]);
        scale(sc, o[line]);
    }
  };

  /** A line's letter alone, its line ended, then normal (the highlight's moves). */
  const drawLetter = (sc: ScreenApi, n: number): void => {
    at(sc, n + 7, 3);
    sc.print(LETTERS[n]!);
    sc.cr();
    sc.normal();
  };

  /** A saved-game menu item, its line ended, then normal. */
  const drawItem = (sc: ScreenApi, a: number): void => {
    at(sc, 7 + 2 * a, 3);
    sc.print(SAVED_ITEMS[a]!);
    sc.cr();
    sc.normal();
  };

  /** 4. The new game, from PLAY GAME. */
  const newGame = (): number => {
    if (s) clear(s);
    onerr = 'disk error';
    const scenario = o.SC === 0;
    loadGameData(ctx.state, ctx.files!, scenario);
    if (s) loader.recall(ctx.state, ctx.files!('scenario/WL.INIT'), 2816, s);
    chooseStrategy(ctx.state, scenario, ctx.rnd);
    const options: NewGameOptions = {
      highlordComputer: o.HC === 1,
      scenario,
      level: o.LP,
      strengthHighlord: o.HL,
      strengthWhitestone: o.WL,
      replacementsHighlord: o.HR,
      replacementsWhitestone: o.WR,
      allianceLevel: o.AC,
    };
    applyOptions(ctx.state, options);
    if (offered && ctx.setWhitestoneComputer) ctx.setWhitestoneComputer(o.WC === 1);
    if (s) {
      at(s, 12, 10);
      s.inverse();
      s.normal();
      s.poke(9, 17);
      clear(s);
      clear(s);
    }
    return Module.NextTurn;
  };

  /** The remake's question after a recall, offered only. */
  function* whitestoneQuestion(): Generator<KeyWait, void, number> {
    if (s) secondFrame(s);
    let w = 0;
    for (;;) {
      if (s) {
        at(s, 9, 5);
        s.print('WHITESTONE  ');
        if (w === 0) s.inverse();
        s.print('HUMAN');
        s.normal();
        s.print('  ');
        if (w === 1) s.inverse();
        s.print('COMPUTER');
        s.cr();
        s.normal();
        at(s, 11, 7);
        s.print(PRESS_CURSOR);
      }
      const key = yield { kind: 'menu', title: 'WHITESTONE', options: ['HUMAN', 'COMPUTER'], selected: w };
      if (key === SPACE) break;
      if (key === LEFT || key === RIGHT || key === KEY_J || key === KEY_K) w = 1 - w;
    }
    ctx.setWhitestoneComputer?.(w === 1);
  }

  /**
   * RECALL SAVE GAME: the file name and the three files. Gives where U goes on after an
   * error, or undefined when the game is recalled (and U returns 4).
   */
  function* recall(): Generator<KeyWait, Place | undefined, number> {
    if (s) {
      clear(s);
      at(s, 7, 3);
      s.print('SAVED GAME FILENAME ');
    }
    const r = yield* inputString(s, 'SAVED GAME FILENAME', onerr !== 'none');
    if ('error' in r) {
      // ONERR is never none here: inputString gives an error only when it was set.
      if (onerr === 'disk error') return 'disk error';
      if (onerr === 'catalog step 4') return 'catalog step 4';
      return 'saved-game menu';
    }
    const name = r.value;
    onerr = 'disk error';
    for (let p = 1; p <= 3; p++) {
      const data = disk.load(`${name}.D${p}`);
      if (typeof data === 'number') return 'disk error';
      ctx.state.load(data, PAGES[p - 1]!);
    }
    ctx.state.poke(56469, 0);
    ctx.state.poke(56499, 0);
    if (offered) yield* whitestoneQuestion();
    if (s) {
      s.poke(9, 4);
      setWindow(s, WHOLE);
      clear(s);
      clear(s);
    }
    return undefined;
  }

  // 1. The start.
  if (s) {
    loader.recall(ctx.state, ctx.files!('WL.SHP'), 38656, s);
    clear(s);
    s.poke(823, 1);
    s.poke(853, 5);
    setWindow(s, INNER);
    s.poke(3225, 1);
    s.poke(801, 0);
    s.poke(798, 0);
    s.poke(837, 255);
    s.poke(843, 255);
    frame(s);
  }

  // 2. NEW OR SAVED GAME.
  ng = 0;
  if (s) clear(s);
  choose: for (;;) {
    if (s) {
      at(s, 7, 10);
      if (ng === 0) {
        s.inverse();
        s.print('NEW GAME');
        s.normal();
        s.print('  SAVED GAME');
        s.cr();
      } else {
        s.print('NEW GAME  ');
        s.inverse();
        s.print('SAVED GAME');
        s.cr();
        s.normal();
      }
    }
    for (;;) {
      if (s) {
        at(s, 9, 7);
        s.print(PRESS_SPACE);
      }
      const key = yield { kind: 'menu', title: 'NEW OR SAVED GAME', options: ['NEW GAME', 'SAVED GAME'], selected: ng };
      if (key === LEFT || key === KEY_J || key === RIGHT || key === KEY_K) {
        ng = 1 - ng;
        continue choose;
      }
      if (key === SPACE) break choose;
    }
  }

  let place: Place;
  if (ng === 0) place = 'options';
  else {
    if (s) clear(s);
    place = 'disk prompt';
  }

  for (;;) {
    switch (place) {
      case 'options': {
        // 3. The options (reached once a run, so SI and D are still 0).
        if (s) {
          clear(s);
          for (let n = 0; n <= last; n++) drawLine(s, n);
          s.inverse();
          at(s, 7, 3);
          s.print('A');
          s.cr();
          s.normal();
          at(s, 18, 3);
          s.print(PRESS_CURSOR);
          s.cr();
        }
        for (;;) {
          const key: number = yield { kind: 'menu', title: 'OPTIONS', options: lines.map((l) => ITEM_TEXT[l]), selected: si };
          if (key === SPACE) {
            if (si === last) return newGame();
            // Line D changed (D is always SI here), then drawn again with its letter in inverse.
            const line = lines[d]!;
            if (line === 'HC' || line === 'WC' || line === 'SC') o[line] = 1 - o[line];
            else if (line !== 'PLAY') o[line] = nextValue(o[line]);
            if (s) {
              s.inverse();
              drawLine(s, d);
            }
          } else if (key === UP || key === KEY_I || key === DOWN || key === KEY_M) {
            // The highlight moved, with the wrap at both ends.
            const sg = si;
            si += key === DOWN || key === KEY_M ? 1 : -1;
            if (si < 0) si = last;
            else if (si > last) si = 0;
            d = sg;
            if (s) {
              s.normal();
              s.delay(20, 'applesoft', 2050);
              drawLetter(s, sg);
            }
            d = si;
            if (s) {
              s.inverse();
              s.delay(20, 'applesoft', 2050);
              drawLetter(s, si);
              s.normal();
            }
          }
        }
      }

      case 'disk prompt': {
        // 5. The disk prompt (the clear before it is made by whoever comes here).
        if (s) {
          secondFrame(s);
          at(s, 9, 5);
          s.print('INSERT SSI SAVED GAME DISKETTE');
          s.cr();
          at(s, 11, 7);
          s.print(PRESS_SPACE);
        }
        yield { kind: 'key', screen: 'insert saved game disk' };
        place = 'saved-game menu';
        break;
      }

      case 'saved-game menu': {
        let k = 0;
        if (s) {
          secondFrame(s);
          for (let a = 0; a <= 2; a++) {
            if (a === k) s.inverse();
            drawItem(s, a);
          }
        }
        for (;;) {
          const key: number = yield { kind: 'menu', title: 'SAVED GAME', options: [...SAVED_ITEMS], selected: k };
          if (key === SPACE) break;
          if (key === UP || key === KEY_I || key === DOWN || key === KEY_M) {
            const kk = k;
            k += key === DOWN || key === KEY_M ? 1 : -1;
            if (k < 0) k = 2;
            else if (k > 2) k = 0;
            if (s) {
              drawItem(s, kk);
              s.inverse();
              drawItem(s, k);
            }
          }
        }

        if (k === 2) {
          // EXIT.
          ng = 0;
          if (s) {
            setWindow(s, WHOLE);
            frame(s);
            setWindow(s, INNER);
          }
          place = 'options';
        } else if (k === 0) {
          // CATALOG DISK, steps 1-3: a game disk in the drive goes straight back to the menu.
          onerr = 'catalog step 4';
          if (s) {
            setWindow(s, WHOLE);
            clear(s);
          }
          place = disk.read('SYSTEMBOOT') === 0 ? 'saved-game menu' : 'catalog step 4';
        } else {
          const after = yield* recall();
          if (after === undefined) return Module.Movement;
          place = after;
        }
        break;
      }

      case 'catalog step 4': {
        onerr = 'saved-game menu';
        if (s) clear(s);
        const entries = disk.catalogSlots();
        if (typeof entries === 'number') {
          place = 'saved-game menu';
          break;
        }
        yield* catalogListing(s, entries);
        if (s) {
          // The prompt at the cursor, on the line below the listing.
          s.cr();
          s.print(PRESS_SPACE);
        }
        yield { kind: 'key', screen: 'catalog' };
        if (s) clear(s);
        place = 'saved-game menu';
        break;
      }

      case 'disk error': {
        if (s) {
          clear(s);
          at(s, 7, 3);
          s.inverse();
          s.print('DISK ERROR');
          s.cr();
          at(s, 9, 3);
          s.print('IS THE SSI SAVED GAME DISK');
          s.cr();
          at(s, 11, 3);
          s.print('IN THE DRIVE?');
          s.cr();
          s.normal();
          at(s, 13, 3);
          s.print(PRESS_SPACE);
        }
        yield { kind: 'key', screen: 'disk error' };
        if (s) clear(s);
        place = 'disk prompt';
        break;
      }
    }
  }
};
