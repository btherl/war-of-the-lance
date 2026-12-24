// Module G, the save-game menu, written from docs/rules/save.md: SAVE GAME (the state block's
// three pages as NAME.D1-D3 and the marker NAME.T), DELETE FILE, CATALOG DISK, INIT DISK and
// EXIT back to the movement phase. It draws no RND and polls nothing. Without a screen every
// screen action, the pause and every write into main memory is skipped, and N, WL.INIT and
// (but at INIT DISK) SSI.INIT are not asked for; the waits, the save disk's calls and the
// season test are the same.

import type { ModuleStart, ScreenApi } from '../../engine/api';
import { fixed } from '../../engine/fixes';
import { Module } from '../../engine/rules/context';
import type { Keys, KeyWait } from '../../engine/rules/context';
import { DISK_FULL, NO_DISK } from '../../engine/save/save-disk';
import { TU } from '../../engine/state/block';
import { catalogListing } from './catalog';
import { inputString } from './input';
import { loader } from './loader';

const SPACE = 32;
const UP = 11;
const DOWN = 10;
const KEY_I = 73;
const KEY_M = 77;

const ITEMS = ['SAVE GAME', 'DELETE FILE', 'CATALOG DISK', 'INIT DISK', 'EXIT'];
const SEASONS = ['MAR/APR', 'MAY/JUN', 'JUL/AUG', 'SEP/OCT', 'WINTER'];

/** The window as (left, width, top, bottom), into main memory 32-35. */
type Window = readonly [number, number, number, number];
const WHOLE: Window = [0, 40, 0, 24];
const INNER: Window = [1, 39, 7, 23];

/** Main memory 880, the map display's mode. */
const MAP_MODE = 880;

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

function fullScreen(s: ScreenApi): void {
  setWindow(s, WHOLE);
  clear(s);
}

/** A file name G accepts: 1-8 capitals and digits, a capital first. */
const goodName = (f: string): boolean => /^[A-Z][A-Z0-9]{0,7}$/.test(f);

export const savePhase: ModuleStart = function* savePhase(ctx): Keys {
  const s = ctx.screen;
  const disk = ctx.saveDisk ?? NO_DISK;
  /** The season of the frame drawn last. */
  let season = 0;

  /** The frame: the boxes, the title, the date and the side; the inner window. */
  const frame = (): void => {
    if (s) {
      clear(s);
      s.boxAt(0, 0, 39, 23);
      s.boxAt(0, 6, 39, 6);
      at(s, 3, 12);
      s.print('WAR OF THE LANCE');
      s.cr();
    }
    const d = ctx.state.peek(TU) - 1;
    const q = Math.floor(d / 5);
    season = d - 5 * q;
    const year = 348 + q;
    if (!s) return;
    at(s, 5, 3);
    s.print('DATE: ');
    s.print(SEASONS[season]!);
    s.print(' ');
    s.num(year);
    s.print('  ');
    s.poke(0, ctx.state.peek(TU + 1));
    s.poke(44, 83);
    s.poke(45, 222);
    s.call(3537);
    s.print(' PHASE');
    s.cr();
    s.cr();
    setWindow(s, INNER);
  };

  /** Press space, with its label: space only. */
  function* pressSpace(label: string): Generator<KeyWait, void, number> {
    if (s) {
      s.cr();
      s.htab(3);
      s.print('PRESS <SPACE> TO CONTINUE');
    }
    while ((yield { kind: 'space', screen: label }) !== SPACE);
  }

  /** The file name check: true for a good name; a bad one's screen and space, then false. */
  function* checkName(f: string): Generator<KeyWait, boolean, number> {
    if (goodName(f)) return true;
    if (s) {
      s.cr();
      s.inverse();
      s.htab(3);
      s.print('BAD FILENAME ENTERED');
      s.cr();
      s.normal();
    }
    yield* pressSpace('bad filename');
    return false;
  }

  /** The disk error, at the cursor wherever it is. */
  function* diskError(): Generator<KeyWait, void, number> {
    if (s) {
      s.print('** DISK ERROR **');
      s.cr();
      at(s, 9, 3);
      s.print('IS THE SSI DATA DISKETTE INSERTED');
      s.cr();
      s.htab(3);
      s.print('PROPERLY?');
    }
    yield* pressSpace('disk error');
  }

  /** The item A, in whatever video is set, then normal. */
  const drawItem = (sc: ScreenApi, a: number): void => {
    at(sc, 11 + 2 * a, 3);
    sc.print(ITEMS[a]!);
    sc.normal();
  };

  /** 3. SAVE GAME. */
  function* saveGame(): Generator<KeyWait, void, number> {
    if (s) {
      clear(s);
      at(s, 9, 3);
      s.print('SAVE FILENAME ');
    }
    const r = yield* inputString(s, 'SAVE FILENAME');
    if ('error' in r) return;
    const f = r.value;
    if (!(yield* checkName(f))) return;
    if (disk.read('SYSTEMBOOT') === 0) {
      yield* diskError();
      return;
    }
    if (disk.read(`${f}.T`) === 0) {
      if (s) {
        clear(s);
        s.inverse();
        at(s, 9, 3);
        s.print('FILE ALREADY ON DISK!');
        s.cr();
      }
      yield* pressSpace('file already on disk');
      s?.normal();
      return;
    }
    if (s) {
      fullScreen(s);
      clear(s);
      s.text();
      s.home();
    }
    let err = disk.define(`${f}.T`, 1);
    for (let p = 0; err === 0 && p <= 2; p++) {
      if (s) {
        s.poke(251, p);
        s.call(3546);
      }
      const bytes = ctx.state.bytes.slice(4096 * p, 4096 * p + 4096);
      err = disk.store(`${f}.D${p + 1}`, bytes, 8192);
    }
    if (err === 0) {
      if (s) {
        s.delay(500, 'applesoft');
        s.call(3519);
      }
      frame();
      return;
    }
    s?.call(3519);
    frame();
    if (s) at(s, 9, 3);
    const tested = fixed(ctx, 'disk-full') ? err : season;
    if (tested === DISK_FULL) {
      s?.print('** DISK FULL **');
      yield* pressSpace('disk full');
    } else {
      yield* diskError();
    }
  }

  /** 4. DELETE FILE. */
  function* deleteFile(): Generator<KeyWait, void, number> {
    if (s) {
      clear(s);
      at(s, 9, 3);
      s.print('DELETE FILE NAME ');
    }
    const r = yield* inputString(s, 'DELETE FILE NAME');
    if ('error' in r) return;
    const f = r.value;
    if (!(yield* checkName(f))) return;
    for (const ext of ['D1', 'D2', 'D3', 'T']) {
      if (disk.remove(`${f}.${ext}`) !== 0) return;
    }
  }

  /** 5. CATALOG DISK. */
  function* catalogDisk(): Generator<KeyWait, void, number> {
    if (s) clear(s);
    if (disk.read('SYSTEMBOOT') === 0) return;
    if (s) {
      fullScreen(s);
      clear(s);
    }
    const entries = disk.catalogSlots();
    if (typeof entries === 'number') return;
    yield* catalogListing(s, entries);
    yield* pressSpace('catalog');
    frame();
  }

  /** 6. INIT DISK. */
  function* initDisk(): Generator<KeyWait, void, number> {
    if (s) {
      clear(s);
      at(s, 9, 3);
      s.print('INSERT BLANK DISK IN DRIVE #1');
      s.cr();
      at(s, 11, 3);
      s.print("TYPE 'INIT' AND <RETURN>");
      s.cr();
      at(s, 13, 3);
      s.print('TO FORMAT DISK');
      s.cr();
      s.cr();
      s.htab(3);
    }
    const r = yield* inputString(s, "TYPE 'INIT'");
    if ('error' in r || r.value !== 'INIT') return;
    const bytes = s ? s.ram.slice(2048, 3328) : ctx.files!('SSI.INIT');
    const result = disk.format(bytes);
    s?.poke(0, result !== 0 ? 1 : 0);
    if (result === 0) return;
    if (s) {
      clear(s);
      at(s, 9, 3);
      s.print('INITIALIZATION UNSUCCESSFUL');
      s.cr();
    }
    yield* pressSpace('initialization unsuccessful');
  }

  // 1. The start.
  if (s && s.peek(MAP_MODE) === 1) {
    s.poke(MAP_MODE, 0);
    loader.recall(ctx.state, ctx.files!('N'), 38656, s);
  }
  if (s) clear(s);
  if (s) loader.recall(ctx.state, ctx.files!('SSI.INIT'), 2048, s);
  frame();
  if (s) {
    clear(s);
    at(s, 9, 3);
    s.print('PLACE SAVE-GAME DISK IN DRIVE #1');
    s.cr();
  }
  yield* pressSpace('place save-game disk');

  // 2. The menu, and each routine back to it.
  for (;;) {
    let k = 0;
    if (s) {
      clear(s);
      s.inverse();
      at(s, 9, 3);
      s.print('SAVE GAME ROUTINES');
      s.cr();
      s.normal();
      s.htab(3);
      s.print('------------------');
      s.cr();
      for (let a = 0; a <= 4; a++) {
        if (a === k) s.inverse();
        drawItem(s, a);
      }
      at(s, 22, 3);
      s.print('USE CURSOR OR <SPACE> TO EXIT');
      s.cr();
    }
    for (;;) {
      const key: number = yield { kind: 'menu', title: 'SAVE GAME ROUTINES', options: [...ITEMS], selected: k };
      if (key === SPACE) break;
      const step = key === DOWN || key === KEY_M ? 1 : key === UP || key === KEY_I ? -1 : 0;
      if (step === 0) continue;
      const kk = k;
      k += step;
      if (k < 0) k = 4;
      else if (k > 4) k = 0;
      if (s) {
        drawItem(s, kk);
        s.inverse();
        drawItem(s, k);
      }
    }

    if (k === 0) yield* saveGame();
    else if (k === 1) yield* deleteFile();
    else if (k === 2) yield* catalogDisk();
    else if (k === 3) yield* initDisk();
    else {
      // 7. EXIT.
      if (s) {
        s.normal();
        s.poke(9, 4);
        clear(s);
        s.poke(790, 8);
        s.poke(786, 4);
        s.poke(791, 2);
        s.poke(787, 1);
        loader.recall(ctx.state, ctx.files!('WL.INIT'), 2816, s);
        fullScreen(s);
      }
      return Module.Movement;
    }
  }
};
