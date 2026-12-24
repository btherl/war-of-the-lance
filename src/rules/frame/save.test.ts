// Module G, saving and recalling games' menu, checked against docs/rules/save.md: every wait as a
// literal; the screen calls in order (the start, the frame and its date, the menu and its
// highlight, SAVE GAME, DELETE FILE, CATALOG DISK, INIT DISK, EXIT, the bad name, the file
// already on disk, the disk error, the disk full); the files asked for and recall's bytes; every
// call to a made-up save disk with its arguments; no disk; a full disk with `disk-full` on and
// off; the pages' PEEK(251); and the same waits, disk calls and state headless.

import { describe, expect, it } from 'vitest';
import type { FileSource, KeyWait, ScreenApi } from '../../engine/api';
import type { ModuleContext } from '../../engine/rules/context';
import { Module } from '../../engine/rules/context';
import type { CatalogEntry, SaveDisk } from '../../engine/save/save-disk';
import { DISK_FULL, NO_DISK, RdosSaveDisk } from '../../engine/save/save-disk';
import { TU } from '../../engine/state/block';
import { NEW_MODULES } from '../index';
import { runModule, testContext } from '../testing/context';
import { savePhase } from './save';

type Call = unknown[];

// Keys.
const SP = 32;
const RET = 13;
const LEFT = 8;
const RIGHT = 21;
const UP = 11;
const DOWN = 10;
const KEY_I = 73;
const KEY_J = 74;
const KEY_K = 75;
const KEY_M = 77;

const keysOf = (text: string): number[] => [...text].map((c) => c.charCodeAt(0));

/** A file's made-up bytes: different from file to file and from byte to byte, never 0. */
function fileBytes(name: string, length: number): Uint8Array {
  let seed = 0;
  for (const c of name) seed = (seed * 31 + c.charCodeAt(0)) & 0xff;
  return Uint8Array.from({ length }, (_, i) => ((i * 7 + seed + (i >> 8) * 13) % 255) + 1);
}

const LENGTHS: Record<string, number> = {
  'ROPE.CHR': 768,
  'BORDER.O': 230,
  'DRAW.F': 4735,
  L: 2304,
  'scenario/WL.INIT': 640,
  N: 4096,
  'SSI.INIT': 1280,
  'WL.INIT': 640,
};

const fileCache = new Map<string, Uint8Array>();
const plainFiles: FileSource = (name) => {
  if (!(name in LENGTHS)) throw new Error(`no ${name} on the disks`);
  let f = fileCache.get(name);
  if (!f) fileCache.set(name, (f = fileBytes(name, LENGTHS[name]!)));
  return f;
};

/** The screen, every method call logged (with its arguments) before it is made. */
function logged(screen: ScreenApi, log: Call[]): ScreenApi {
  return new Proxy(screen, {
    get(target, prop) {
      const v = Reflect.get(target, prop, target) as unknown;
      if (typeof v === 'function' && typeof prop === 'string') {
        return (...args: unknown[]) => {
          log.push([prop, ...args]);
          return (v as (...a: unknown[]) => unknown).apply(target, args);
        };
      }
      return v;
    },
  });
}

interface DiskOpts {
  /** read's result by name (6 when not given). */
  read?: Record<string, number>;
  catalog?: CatalogEntry[] | number;
  define?: number;
  /** store's result by name (0 when not given). */
  store?: Record<string, number>;
  /** remove's result by name (0 when not given). */
  remove?: Record<string, number>;
  format?: number;
}

/** A made-up save disk, logging each call; stores are kept with their bytes (copied). */
function fakeDisk(log: Call[], stored: Record<string, Uint8Array>, formatted: Uint8Array[], opts: DiskOpts = {}): SaveDisk {
  return {
    read(name) {
      log.push(['read', name]);
      return opts.read?.[name] ?? 6;
    },
    catalog() {
      throw new Error('& C AT reads every slot, not catalog()');
    },
    catalogSlots() {
      log.push(['catalog']);
      return opts.catalog ?? [];
    },
    load() {
      throw new Error('G loads nothing');
    },
    define(name, sectors) {
      log.push(['define', name, sectors]);
      return opts.define ?? 0;
    },
    store(name, data, addr) {
      log.push(['store', name, data.length, addr]);
      stored[name] = data.slice();
      return opts.store?.[name] ?? 0;
    },
    remove(name) {
      log.push(['remove', name]);
      return opts.remove?.[name] ?? 0;
    },
    format(bytes) {
      log.push(['format', bytes.length]);
      formatted.push(bytes);
      return opts.format ?? 0;
    },
  };
}

interface SetupOpts {
  screen?: boolean;
  disk?: DiskOpts | 'none';
  files?: boolean;
  turn?: number;
  side?: number;
  mode?: number;
  fixes?: { 'disk-full'?: boolean; core?: boolean };
  originalBugs?: boolean;
}

/** A context after the boot, with everything G touches logged into one list. */
function setup(opts: SetupOpts = {}) {
  const log: Call[] = [];
  const stored: Record<string, Uint8Array> = {};
  const formatted: Uint8Array[] = [];
  const { ctx, draws } = testContext({ files: plainFiles, screen: opts.screen ?? true, seed: 3 });
  ctx.state.poke(TU, opts.turn ?? 2);
  ctx.state.poke(TU + 1, opts.side ?? 1);
  // Bytes in every page, so the stores' bytes can be told apart.
  for (let i = 0; i < 12288; i += 97) ctx.state.bytes[i] = (i >> 5) & 0xff;
  ctx.state.bytes[0xfca7 - 0xd000] = 77;
  if (ctx.screen) ctx.screen.ram[880] = opts.mode ?? 1;
  const bootState = ctx.state.clone();
  const bootRam = ctx.screen ? ctx.screen.ram.slice() : undefined;
  if (opts.files === false) delete ctx.files;
  else
    ctx.files = (name) => {
      log.push(['file', name]);
      return plainFiles(name);
    };
  ctx.rnd = () => {
    throw new Error('G draws nothing');
  };
  ctx.rndPoll = () => {
    throw new Error('G polls nothing');
  };
  if (opts.fixes) ctx.fixes = opts.fixes;
  if (opts.originalBugs) ctx.originalBugs = true;
  if (ctx.screen) ctx.screen = logged(ctx.screen, log);
  if (opts.disk !== 'none') ctx.saveDisk = fakeDisk(log, stored, formatted, opts.disk ?? {});
  return { ctx, log, draws, bootState, bootRam, stored, formatted };
}

/** Runs G with the keys, cutting the log at each yield: parts[i] is what came before waits[i], and the last part what came after the last key. */
function runMarked(ctx: ModuleContext, log: Call[], keys: number[]) {
  const gen = savePhase(ctx, { fromMap: false, afterNews: false });
  const waits: KeyWait[] = [];
  const parts: Call[][] = [];
  let start = 0;
  let r = gen.next(0);
  let i = 0;
  for (;;) {
    parts.push(log.slice(start));
    start = log.length;
    if (r.done) return { waits, parts, next: r.value as number | undefined };
    waits.push(r.value);
    if (i >= keys.length) return { waits, parts, next: undefined };
    r = gen.next(keys[i++]!);
  }
}

// The doc's pieces of screen.
const clear: Call[] = [['home'], ['call', 3528]];
const at = (row: number, col: number): Call[] => [['vtab', row], ['htab', col]];
const win = (l: number, w: number, t: number, b: number): Call[] => [
  ['poke', 32, l],
  ['poke', 33, w],
  ['poke', 34, t],
  ['poke', 35, b],
];
const WHOLE = win(0, 40, 0, 24);
const INNER = win(1, 39, 7, 23);
const fullScreen: Call[] = [...WHOLE, ...clear];
const SEASONS = ['MAR/APR', 'MAY/JUN', 'JUL/AUG', 'SEP/OCT', 'WINTER'];
const frame = (season: string, year: number, side: number): Call[] => [
  ...clear,
  ['boxAt', 0, 0, 39, 23],
  ['boxAt', 0, 6, 39, 6],
  ...at(3, 12),
  ['print', 'WAR OF THE LANCE'],
  ['cr'],
  ...at(5, 3),
  ['print', 'DATE: '],
  ['print', season],
  ['print', ' '],
  ['num', year],
  ['print', '  '],
  ['poke', 0, side],
  ['poke', 44, 83],
  ['poke', 45, 222],
  ['call', 3537],
  ['print', ' PHASE'],
  ['cr'],
  ['cr'],
  ...INNER,
];
/** The frame for setup's default turn 2, Whitestone. */
const FRAME = frame('MAY/JUN', 348, 1);
const PRESS = 'PRESS <SPACE> TO CONTINUE';
const pressSpace: Call[] = [['cr'], ['htab', 3], ['print', PRESS]];
const space = (screen: string): KeyWait => ({ kind: 'space', screen });

const ITEMS = ['SAVE GAME', 'DELETE FILE', 'CATALOG DISK', 'INIT DISK', 'EXIT'];
const menuWait = (k: number): KeyWait => ({ kind: 'menu', title: 'SAVE GAME ROUTINES', options: ITEMS, selected: k });
const item = (a: number): Call[] => [...at(11 + 2 * a, 3), ['print', ITEMS[a]], ['normal']];
const menuScreen: Call[] = [
  ...clear,
  ['inverse'],
  ...at(9, 3),
  ['print', 'SAVE GAME ROUTINES'],
  ['cr'],
  ['normal'],
  ['htab', 3],
  ['print', '------------------'],
  ['cr'],
  ['inverse'],
  ...item(0),
  ...item(1),
  ...item(2),
  ...item(3),
  ...item(4),
  ...at(22, 3),
  ['print', 'USE CURSOR OR <SPACE> TO EXIT'],
  ['cr'],
];
const startScreen: Call[] = [
  ['peek', 880],
  ['poke', 880, 0],
  ['file', 'N'],
  ...clear,
  ['file', 'SSI.INIT'],
  ...FRAME,
  ...clear,
  ...at(9, 3),
  ['print', 'PLACE SAVE-GAME DISK IN DRIVE #1'],
  ['cr'],
  ...pressSpace,
];
const diskError: Call[] = [
  ['print', '** DISK ERROR **'],
  ['cr'],
  ...at(9, 3),
  ['print', 'IS THE SSI DATA DISKETTE INSERTED'],
  ['cr'],
  ['htab', 3],
  ['print', 'PROPERLY?'],
  ...pressSpace,
];
const badName: Call[] = [['cr'], ['inverse'], ['htab', 3], ['print', 'BAD FILENAME ENTERED'], ['cr'], ['normal'], ...pressSpace];

/** The keys of a typed line: its characters, then RETURN. */
const line = (text: string) => [...keysOf(text), RET];
const textWaits = (prompt: string, text: string): KeyWait[] =>
  [...Array(text.length + 1).keys()].map((n) => ({ kind: 'text', prompt, typed: text.slice(0, n) }));

// To the menu, and to each item from there.
const TO_MENU = [SP];
const SAVE = [SP];
const DELETE = [DOWN, SP];
const CATALOG = [DOWN, DOWN, SP];
const INIT = [UP, UP, SP];
const EXIT = [UP, SP];

/** Only the calls that are not the screen's. */
const OWN = new Set(['file', 'read', 'catalog', 'define', 'store', 'remove', 'format']);
const nonScreen = (log: Call[]) => log.filter((c) => OWN.has(c[0] as string));
const diskCalls = (log: Call[]) => nonScreen(log).filter((c) => c[0] !== 'file');

/** The three pages of the state block as they are. */
const page = (ctx: ModuleContext, p: number) => ctx.state.bytes.slice(4096 * p, 4096 * p + 4096);

describe('module G: registration and the start', () => {
  it('is NEW_MODULES[Module.Save], 7', () => {
    expect(Module.Save).toBe(7);
    expect(NEW_MODULES[Module.Save]).toBe(savePhase);
  });

  it('does nothing until it is first resumed', () => {
    const { ctx, log } = setup();
    savePhase(ctx, { fromMap: false, afterNews: false });
    expect(log).toEqual([]);
  });

  it('with a screen and 880 at 1: 880 to 0, the tiles, the clear, SSI.INIT, the frame, the disk prompt', () => {
    const { ctx, log, bootRam } = setup();
    const { waits, parts } = runMarked(ctx, log, []);
    expect(waits).toEqual([space('place save-game disk')]);
    expect(JSON.stringify(waits[0])).toBe('{"kind":"space","screen":"place save-game disk"}');
    expect(parts[0]).toEqual(startScreen);
    const ram = ctx.screen!.ram;
    expect(ram[880]).toBe(0);
    expect(ram.slice(38656, 38656 + 4096)).toEqual(plainFiles('N'));
    expect(bootRam!.slice(38656, 38656 + 4096)).not.toEqual(plainFiles('N'));
    expect(ram.slice(2048, 2048 + 1280)).toEqual(plainFiles('SSI.INIT'));
    expect([ram[32], ram[33], ram[34], ram[35]]).toEqual([1, 39, 7, 23]);
    expect(ram[0]).toBe(1);
    expect(ctx.state.peek(0xfca7)).toBe(39);
  });

  for (const mode of [0, 2, 255]) {
    it(`880 at ${mode}: no tiles, 880 left`, () => {
      const { ctx, log, bootRam } = setup({ mode });
      const { parts } = runMarked(ctx, log, []);
      expect(parts[0]).toEqual([['peek', 880], ...startScreen.slice(3)]);
      expect(ctx.screen!.ram[880]).toBe(mode);
      expect(ctx.screen!.ram.slice(38656, 38656 + 4096)).toEqual(bootRam!.slice(38656, 38656 + 4096));
    });
  }

  it('headless: nothing asked for or written before the same wait', () => {
    const { ctx, log, bootState } = setup({ screen: false });
    const { waits } = runMarked(ctx, log, []);
    expect(waits).toEqual([space('place save-game disk')]);
    expect(log).toEqual([]);
    expect(ctx.state.bytes).toEqual(bootState.bytes);
  });

  it('with a screen and no files: throws at the first file', () => {
    const { ctx } = setup({ files: false });
    expect(() => runModule(savePhase, ctx, [])).toThrow();
  });

  it('the disk prompt takes only space, a new wait object each time', () => {
    const { ctx, log } = setup();
    const { waits, parts } = runMarked(ctx, log, [65, RET, 97, SP]);
    expect(waits.slice(0, 4)).toEqual([0, 1, 2, 3].map(() => space('place save-game disk')));
    expect(new Set(waits).size).toBe(waits.length);
    expect(parts[1]).toEqual([]);
    expect(parts[3]).toEqual([]);
    expect(waits[4]).toEqual(menuWait(0));
    expect(JSON.stringify(waits[4])).toBe(
      '{"kind":"menu","title":"SAVE GAME ROUTINES","options":["SAVE GAME","DELETE FILE","CATALOG DISK","INIT DISK","EXIT"],"selected":0}',
    );
    expect(parts[4]).toEqual(menuScreen);
  });

  it('ignores its entry', () => {
    const a = setup();
    const b = setup();
    const ra = runModule(savePhase, a.ctx, [SP, DOWN], { fromMap: true, afterNews: true });
    const rb = runModule(savePhase, b.ctx, [SP, DOWN]);
    expect(ra.waits).toEqual(rb.waits);
    expect(a.log).toEqual(b.log);
  });
});

describe('module G: the frame\'s date and side', () => {
  const cases: [number, number, number][] = [
    [0, 4, 347],
    [1, 0, 348],
    [2, 1, 348],
    [5, 4, 348],
    [6, 0, 349],
    [9, 3, 349],
    [30, 4, 353],
    [31, 0, 354],
  ];
  for (const [t, s, y] of cases) {
    it(`turn ${t}: ${SEASONS[s]} ${y}`, () => {
      const { ctx, log } = setup({ turn: t, side: 0 });
      const { parts } = runMarked(ctx, log, []);
      expect(parts[0]!.slice(6, 6 + frame('', 0, 0).length)).toEqual(frame(SEASONS[s]!, y, 0));
    });
  }
});

describe('module G: the menu', () => {
  it('the moves: ↓ M ↑ I, the wrap at both ends; each item redrawn, then the new one in inverse', () => {
    const { ctx, log } = setup();
    const { waits, parts } = runMarked(ctx, log, [...TO_MENU, DOWN, KEY_M, UP, KEY_I, KEY_I, DOWN]);
    expect(waits.slice(1)).toEqual([0, 1, 2, 1, 0, 4, 0].map(menuWait));
    const moved = (kk: number, k: number): Call[] => [...item(kk), ['inverse'], ...item(k)];
    expect(parts.slice(2)).toEqual([moved(0, 1), moved(1, 2), moved(2, 1), moved(1, 0), moved(0, 4), moved(4, 0)]);
  });

  it('any other key (← → J K, small m and i, RETURN, A) draws nothing and keeps K', () => {
    const { ctx, log } = setup();
    const keys = [LEFT, RIGHT, KEY_J, KEY_K, 109, 105, RET, 65];
    const { waits, parts } = runMarked(ctx, log, [...TO_MENU, DOWN, ...keys]);
    expect(waits.slice(2)).toEqual(keys.map(() => menuWait(1)).concat([menuWait(1)]));
    expect(new Set(waits).size).toBe(waits.length);
    for (const p of parts.slice(3)) expect(p).toEqual([]);
  });

  it('back to the menu: K is 0 again', () => {
    const { ctx, log } = setup();
    const { waits, parts } = runMarked(ctx, log, [...TO_MENU, ...DELETE, ...line('X')]);
    expect(waits[waits.length - 1]).toEqual(menuWait(0));
    expect(parts[parts.length - 1]!.slice(-menuScreen.length)).toEqual(menuScreen);
  });
});

describe('module G: SAVE GAME', () => {
  it('a save: the name, the checks, the screens, the four files, the pause, the frame, the menu', () => {
    const { ctx, log, stored, bootState } = setup({ disk: { read: { 'SYSTEMBOOT': 6, 'TURN7.T': 6 } } });
    const { waits, parts } = runMarked(ctx, log, [...TO_MENU, ...SAVE, ...line('TURN7')]);
    expect(waits.slice(2)).toEqual(textWaits('SAVE FILENAME', 'TURN7').concat([menuWait(0)]));
    expect(parts[2]!.slice(0, 7)).toEqual([...clear, ...at(9, 3), ['print', 'SAVE FILENAME '], ['outdo', 63], ['cout', 128]]);
    const last = parts[parts.length - 1]!;
    const i = last.findIndex((c) => c[0] === 'read');
    expect(last.slice(i)).toEqual([
      ['read', 'SYSTEMBOOT'],
      ['read', 'TURN7.T'],
      ...fullScreen,
      ...clear,
      ['text'],
      ['home'],
      ['define', 'TURN7.T', 1],
      ['poke', 251, 0],
      ['call', 3546],
      ['store', 'TURN7.D1', 4096, 8192],
      ['poke', 251, 1],
      ['call', 3546],
      ['store', 'TURN7.D2', 4096, 8192],
      ['poke', 251, 2],
      ['call', 3546],
      ['store', 'TURN7.D3', 4096, 8192],
      ['delay', 500, 'applesoft'],
      ['call', 3519],
      ...FRAME,
      ...menuScreen,
    ]);
    expect(stored['TURN7.D1']).toEqual(page(ctx, 0));
    expect(stored['TURN7.D2']).toEqual(page(ctx, 1));
    expect(stored['TURN7.D3']).toEqual(page(ctx, 2));
    expect(stored['TURN7.D3']![0x0ca7]).toBe(39);
    // PEEK(251) as the last page left it.
    expect(ctx.screen!.ram[251]).toBe(2);
    // The state block as found but $FCA7.
    const want = bootState.bytes.slice();
    want[0xfca7 - 0xd000] = 39;
    expect(ctx.state.bytes).toEqual(want);
  });

  it('each page\'s bytes are the state block\'s as they are at the store (a new array each)', () => {
    const { ctx, log } = setup();
    const seen: Uint8Array[] = [];
    const hires: Uint8Array[] = [];
    const pokes: number[] = [];
    const disk = ctx.saveDisk!;
    ctx.saveDisk = {
      ...disk,
      store: (n, d, a) => {
        seen.push(d);
        hires.push(ctx.screen!.ram.slice(0x2000, 0x3000));
        pokes.push(ctx.screen!.ram[251]!);
        return disk.store(n, d, a);
      },
    };
    runMarked(ctx, log, [...TO_MENU, ...SAVE, ...line('A')]);
    expect(seen.length).toBe(3);
    expect(pokes).toEqual([0, 1, 2]);
    for (let p = 0; p < 3; p++) {
      expect(seen[p]!.buffer).not.toBe(ctx.state.bytes.buffer);
      expect(seen[p]).toEqual(page(ctx, p));
      // CALL 3546 made with PEEK(251) = p: $2000 holds the same page at its store.
      expect(hires[p]).toEqual(page(ctx, p));
    }
  });

  it('headless: the same waits and disk calls; F.D3\'s $0CA7 as found; nothing else written', () => {
    const keys = [...TO_MENU, ...SAVE, ...line('TURN7')];
    const a = setup();
    const b = setup({ screen: false });
    const ra = runMarked(a.ctx, a.log, keys);
    const rb = runMarked(b.ctx, b.log, keys);
    expect(rb.waits).toEqual(ra.waits);
    expect(b.log).toEqual(diskCalls(a.log));
    expect(b.stored['TURN7.D1']).toEqual(a.stored['TURN7.D1']);
    expect(b.stored['TURN7.D2']).toEqual(a.stored['TURN7.D2']);
    expect(b.stored['TURN7.D3']![0x0ca7]).toBe(77);
    expect(b.ctx.state.bytes).toEqual(b.bootState.bytes);
  });

  it('an input error (a bad quoted line): back to the menu, nothing drawn, no disk call', () => {
    const { ctx, log } = setup();
    const { waits, parts } = runMarked(ctx, log, [...TO_MENU, ...SAVE, ...line('"A"B')]);
    expect(waits[waits.length - 1]).toEqual(menuWait(0));
    const last = parts[parts.length - 1]!;
    expect(last.slice(-menuScreen.length)).toEqual(menuScreen);
    expect(diskCalls(log)).toEqual([]);
    // The line ended, then the menu: nothing of G's between.
    expect(last.slice(0, -menuScreen.length).every((c) => ['hideCursor', 'clearToEnd', 'cout'].includes(c[0] as string))).toBe(true);
  });

  for (const name of ['', '1A', 'ABCDEFGHI', 'a', 'Ab', 'A-B', 'A B', 'A.B', '[', '@A', 'A*']) {
    it(`a bad name ${JSON.stringify(name)}: BAD FILENAME ENTERED, space, the menu; no disk call`, () => {
      const { ctx, log } = setup();
      const { waits, parts } = runMarked(ctx, log, [...TO_MENU, ...SAVE, ...line(name), 65, SP]);
      const n = waits.length;
      expect(waits.slice(n - 3)).toEqual([space('bad filename'), space('bad filename'), menuWait(0)]);
      expect(parts[n - 3]!.slice(-badName.length)).toEqual(badName);
      expect(parts[n - 2]).toEqual([]);
      expect(parts[n - 1]).toEqual(menuScreen);
      expect(diskCalls(log)).toEqual([]);
    });
  }

  for (const name of ['A', 'Z', 'ABCDEFGH', 'A0123456', 'Z9', 'Q1W2']) {
    it(`a good name ${name}: the disk is asked`, () => {
      const { ctx, log } = setup();
      runMarked(ctx, log, [...TO_MENU, ...SAVE, ...line(name)]);
      expect(diskCalls(log).slice(0, 3)).toEqual([['read', 'SYSTEMBOOT'], ['read', `${name}.T`], ['define', `${name}.T`, 1]]);
    });
  }

  it('a game disk (SYSTEMBOOT read 0): the disk error at the cursor, then the menu', () => {
    const { ctx, log } = setup({ disk: { read: { SYSTEMBOOT: 0 } } });
    const { waits, parts } = runMarked(ctx, log, [...TO_MENU, ...SAVE, ...line('X'), SP]);
    const n = waits.length;
    expect(waits.slice(n - 2)).toEqual([space('disk error'), menuWait(0)]);
    const p = parts[n - 2]!;
    expect(p.slice(-diskError.length - 1)).toEqual([['read', 'SYSTEMBOOT'], ...diskError]);
    expect(diskCalls(log)).toEqual([['read', 'SYSTEMBOOT']]);
    expect(parts[n - 1]).toEqual(menuScreen);
  });

  it('the disk error\'s space takes only space', () => {
    const { ctx, log } = setup({ disk: { read: { SYSTEMBOOT: 0 } } });
    const { waits, parts } = runMarked(ctx, log, [...TO_MENU, ...SAVE, ...line('X'), RET, SP]);
    const n = waits.length;
    expect(waits.slice(n - 3)).toEqual([space('disk error'), space('disk error'), menuWait(0)]);
    expect(parts[n - 2]).toEqual([]);
  });

  it('the marker there: FILE ALREADY ON DISK! in inverse, space, normal, the menu', () => {
    const { ctx, log } = setup({ disk: { read: { 'OLD.T': 0 } } });
    const { waits, parts } = runMarked(ctx, log, [...TO_MENU, ...SAVE, ...line('OLD'), 65, SP]);
    const n = waits.length;
    expect(waits.slice(n - 3)).toEqual([space('file already on disk'), space('file already on disk'), menuWait(0)]);
    expect(parts[n - 3]!.slice(-12)).toEqual([
      ['read', 'SYSTEMBOOT'],
      ['read', 'OLD.T'],
      ...clear,
      ['inverse'],
      ...at(9, 3),
      ['print', 'FILE ALREADY ON DISK!'],
      ['cr'],
      ...pressSpace,
    ]);
    expect(parts[n - 2]).toEqual([]);
    expect(parts[n - 1]).toEqual([['normal'], ...menuScreen]);
    expect(diskCalls(log)).toEqual([['read', 'SYSTEMBOOT'], ['read', 'OLD.T']]);
  });

  it('a read of the marker other than 0 (any number) goes on', () => {
    for (const r of [1, 4, 6, 8, 13, 255]) {
      const { ctx, log } = setup({ disk: { read: { 'X.T': r, SYSTEMBOOT: r } } });
      runMarked(ctx, log, [...TO_MENU, ...SAVE, ...line('X')]);
      expect(diskCalls(log).map((c) => c[0])).toEqual(['read', 'read', 'define', 'store', 'store', 'store']);
    }
  });

  /** A save that fails at `where`, with the error `err`, in turn `turn`; the fix as given. */
  function failed(where: 'define' | 'D1' | 'D2' | 'D3', err: number, turn: number, fix: SetupOpts) {
    const disk: DiskOpts = where === 'define' ? { define: err } : { store: { [`F.${where}`]: err } };
    const s = setup({ ...fix, turn, disk });
    const r = runMarked(s.ctx, s.log, [...TO_MENU, ...SAVE, ...line('F')]);
    return { ...s, ...r };
  }

  const turnOf = (season: number) => 11 + season; // turns 11-15: seasons 0-4 of 350
  const fullMessage: Call[] = [['print', '** DISK FULL **'], ...pressSpace];

  it('define fails: no page written; the hi-res back, the frame, row 9, then by the fix', () => {
    const { log, waits, parts } = failed('define', DISK_FULL, turnOf(1), {});
    expect(waits[waits.length - 1]).toEqual(space('disk full'));
    const last = parts[parts.length - 1]!;
    const i = last.findIndex((c) => c[0] === 'define');
    expect(last.slice(i)).toEqual([['define', 'F.T', 1], ['call', 3519], ...frame('MAY/JUN', 350, 1), ...at(9, 3), ...fullMessage]);
    expect(diskCalls(log).map((c) => c[0])).toEqual(['read', 'read', 'define']);
    expect(log.some((c) => c[0] === 'poke' && c[1] === 251)).toBe(false);
  });

  for (const [where, stores] of [['D1', 1], ['D2', 2], ['D3', 3]] as const) {
    it(`store ${where} fails: the later pages not written, nor their poke and call`, () => {
      const { log, ctx, parts } = failed(where, 8, turnOf(0), {});
      expect(diskCalls(log).filter((c) => c[0] === 'store').length).toBe(stores);
      expect(log.filter((c) => c[0] === 'poke' && c[1] === 251).map((c) => c[2])).toEqual([0, 1, 2].slice(0, stores));
      expect(log.filter((c) => c[0] === 'call' && c[1] === 3546).length).toBe(stores);
      expect(ctx.screen!.ram[251]).toBe(stores - 1);
      const last = parts[parts.length - 1]!;
      const i = last.findIndex((c) => c[0] === 'store' && c[1] === `F.${where}`);
      expect(last.slice(i + 1)).toEqual([['call', 3519], ...frame('MAR/APR', 350, 1), ...at(9, 3), ...diskError]);
      expect(log.some((c) => c[0] === 'delay')).toBe(false);
    });
  }

  // The disk-full site: [fix setting, error, season] -> disk full or not.
  const cases: [string, SetupOpts, number, number, boolean][] = [
    ['fix on (default), error 4, spring', {}, DISK_FULL, 0, true],
    ['fix on (default), error 4, winter', {}, DISK_FULL, 4, true],
    ['fix on (default), error 8, winter', {}, 8, 4, false],
    ['fix on (default), error 255, summer', {}, 255, 2, false],
    ['fix on by id, error 4', { fixes: { 'disk-full': true, core: false } }, DISK_FULL, 3, true],
    ['fix off by id, error 4, autumn', { fixes: { 'disk-full': false } }, DISK_FULL, 3, false],
    ['fix off by id, error 8, winter', { fixes: { 'disk-full': false } }, 8, 4, true],
    ['core off, error 4, spring', { fixes: { core: false } }, DISK_FULL, 0, false],
    ['core off, error 6, winter', { fixes: { core: false } }, 6, 4, true],
    ['originalBugs, error 4, summer', { originalBugs: true }, DISK_FULL, 2, false],
    ['originalBugs, error 13, winter', { originalBugs: true }, 13, 4, true],
  ];
  for (const [what, fix, err, season, full] of cases) {
    it(`disk-full: ${what}: ${full ? '** DISK FULL **' : 'the disk error'}`, () => {
      for (const where of ['define', 'D2'] as const) {
        const { waits, parts, log } = failed(where, err, turnOf(season), fix);
        expect(waits[waits.length - 1]).toEqual(space(full ? 'disk full' : 'disk error'));
        const tail = full ? fullMessage : diskError;
        expect(parts[parts.length - 1]!.slice(-tail.length - 2)).toEqual([...at(9, 3), ...tail]);
        expect(log.some((c) => c[0] === 'delay')).toBe(false);
      }
    });
  }

  it('the disk full screen takes only space, then the menu', () => {
    const { ctx, log } = setup({ turn: 15, disk: { define: DISK_FULL } });
    const { waits, parts } = runMarked(ctx, log, [...TO_MENU, ...SAVE, ...line('F'), 65, SP]);
    const n = waits.length;
    expect(waits.slice(n - 3)).toEqual([space('disk full'), space('disk full'), menuWait(0)]);
    expect(parts[n - 2]).toEqual([]);
    expect(parts[n - 1]).toEqual(menuScreen);
  });

  it('the season tested with the fix off is the frame\'s, headless too', () => {
    for (const screen of [true, false]) {
      const w = setup({ screen, turn: 5, fixes: { 'disk-full': false }, disk: { define: 8 } });
      expect(runMarked(w.ctx, w.log, [...TO_MENU, ...SAVE, ...line('F')]).waits.pop()).toEqual(space('disk full'));
      const s = setup({ screen, turn: 4, fixes: { 'disk-full': false }, disk: { define: DISK_FULL } });
      expect(runMarked(s.ctx, s.log, [...TO_MENU, ...SAVE, ...line('F')]).waits.pop()).toEqual(space('disk error'));
    }
  });

  it('headless errors: the same waits and disk calls', () => {
    for (const disk of [{ define: 4 }, { store: { 'F.D2': 4 } }, { read: { SYSTEMBOOT: 0 } }, { read: { 'F.T': 0 } }] as DiskOpts[]) {
      const keys = [...TO_MENU, ...SAVE, ...line('F'), SP];
      const a = setup({ disk });
      const b = setup({ disk, screen: false });
      const ra = runMarked(a.ctx, a.log, keys);
      const rb = runMarked(b.ctx, b.log, keys);
      expect(rb.waits).toEqual(ra.waits);
      expect(b.log).toEqual(diskCalls(a.log));
    }
  });

  it('no save disk (NO_DISK, every result 8): the save goes on to define, then the disk error (spring)', () => {
    expect(NO_DISK.read('SYSTEMBOOT')).toBe(8);
    const { ctx, log } = setup({ disk: 'none', turn: 11 });
    const { waits, parts } = runMarked(ctx, log, [...TO_MENU, ...SAVE, ...line('F')]);
    expect(waits[waits.length - 1]).toEqual(space('disk error'));
    const last = parts[parts.length - 1]!;
    expect(last.slice(-(2 + FRAME.length + 2 + diskError.length))).toEqual([['home'], ['call', 3519], ...frame('MAR/APR', 350, 1), ...at(9, 3), ...diskError].slice(-(2 + FRAME.length + 2 + diskError.length)));
    expect(last.some((c) => c[0] === 'poke' && c[1] === 251)).toBe(false);
  });

  it('no save disk in winter with the fix off: ** DISK FULL **', () => {
    const { ctx, log } = setup({ disk: 'none', turn: 15, fixes: { 'disk-full': false } });
    const { waits } = runMarked(ctx, log, [...TO_MENU, ...SAVE, ...line('F')]);
    expect(waits[waits.length - 1]).toEqual(space('disk full'));
  });

  it('a throw from the save disk goes out of the module', () => {
    const { ctx, log } = setup();
    ctx.saveDisk = { ...ctx.saveDisk!, define: () => { throw new Error('broken'); } };
    expect(() => runMarked(ctx, log, [...TO_MENU, ...SAVE, ...line('F')])).toThrow('broken');
  });
});

describe('module G: DELETE FILE', () => {
  it('the prompt, the name, the four removes, the menu with nothing drawn', () => {
    const { ctx, log } = setup();
    const { waits, parts } = runMarked(ctx, log, [...TO_MENU, ...DELETE, ...line('OLD')]);
    expect(waits.slice(3)).toEqual(textWaits('DELETE FILE NAME', 'OLD').concat([menuWait(0)]));
    expect(parts[3]!.slice(0, 7)).toEqual([...clear, ...at(9, 3), ['print', 'DELETE FILE NAME '], ['outdo', 63], ['cout', 128]]);
    const last = parts[parts.length - 1]!;
    const i = last.findIndex((c) => c[0] === 'remove');
    expect(last.slice(i)).toEqual([['remove', 'OLD.D1'], ['remove', 'OLD.D2'], ['remove', 'OLD.D3'], ['remove', 'OLD.T'], ...menuScreen]);
  });

  for (const [fail, made] of [['D1', 1], ['D2', 2], ['D3', 3], ['T', 4]] as const) {
    it(`a remove of .${fail} fails: those after not made, the menu`, () => {
      const { ctx, log } = setup({ disk: { remove: { [`X.${fail}`]: 6 } } });
      const { waits, parts } = runMarked(ctx, log, [...TO_MENU, ...DELETE, ...line('X')]);
      expect(diskCalls(log).length).toBe(made);
      expect(waits[waits.length - 1]).toEqual(menuWait(0));
      const last = parts[parts.length - 1]!;
      expect(last.slice(-menuScreen.length - 1)).toEqual([['remove', `X.${fail}`], ...menuScreen]);
    });
  }

  it('a bad name: its screen, no remove', () => {
    const { ctx, log } = setup();
    const { waits } = runMarked(ctx, log, [...TO_MENU, ...DELETE, ...line('9'), SP]);
    expect(waits.slice(-2)).toEqual([space('bad filename'), menuWait(0)]);
    expect(diskCalls(log)).toEqual([]);
  });

  it('an input error: the menu, no remove', () => {
    const { ctx, log } = setup();
    const { waits } = runMarked(ctx, log, [...TO_MENU, ...DELETE, ...line('"X" Y')]);
    expect(waits[waits.length - 1]).toEqual(menuWait(0));
    expect(diskCalls(log)).toEqual([]);
  });

  it('no save disk: one remove, the menu', () => {
    const { ctx, log } = setup({ disk: 'none' });
    const { waits } = runMarked(ctx, log, [...TO_MENU, ...DELETE, ...line('X')]);
    expect(waits[waits.length - 1]).toEqual(menuWait(0));
  });

  it('headless: the same waits and removes', () => {
    const keys = [...TO_MENU, ...DELETE, ...line('X')];
    const a = setup({ disk: { remove: { 'X.D3': 6 } } });
    const b = setup({ screen: false, disk: { remove: { 'X.D3': 6 } } });
    const ra = runMarked(a.ctx, a.log, keys);
    const rb = runMarked(b.ctx, b.log, keys);
    expect(rb.waits).toEqual(ra.waits);
    expect(b.log).toEqual(diskCalls(a.log));
  });
});

/** A made-up catalog entry. */
function entry(n: number): CatalogEntry {
  const name = new Uint8Array(24).fill(0xa0);
  const text = `FILE${n}`;
  for (let i = 0; i < text.length; i++) name[i] = text.charCodeAt(i) | 0x80;
  return { type: 0xc2, sectors: 16, name, length: 4096, start: 32 + 16 * n };
}

describe('module G: CATALOG DISK', () => {
  it('a listing of 19 entries: the clear, SYSTEMBOOT, the full screen and clear, the catalog, its pause, press space, the frame, the menu', () => {
    const entries = Array.from({ length: 19 }, (_, n) => entry(n));
    const { ctx, log } = setup({ disk: { catalog: entries } });
    const { waits, parts } = runMarked(ctx, log, [...TO_MENU, ...CATALOG, 65, 66, SP]);
    expect(waits.slice(4)).toEqual([{ kind: 'key', screen: 'catalog' }, space('catalog'), space('catalog'), menuWait(0)]);
    const p = parts[4]!;
    expect(p.slice(0, 2 + 1 + fullScreen.length + 2 + 1)).toEqual([...clear, ['read', 'SYSTEMBOOT'], ...fullScreen, ...clear, ['catalog']]);
    expect(parts[5]!.slice(-pressSpace.length)).toEqual(pressSpace);
    expect(parts[5]![parts[5]!.length - pressSpace.length - 1]).toEqual(['cout', 141]);
    expect(parts[6]).toEqual([]);
    expect(parts[7]).toEqual([...FRAME, ...menuScreen]);
  });

  it('an empty listing: the header, press space at once', () => {
    const { ctx, log } = setup({ disk: { catalog: [] } });
    const { waits, parts } = runMarked(ctx, log, [...TO_MENU, ...CATALOG, SP]);
    expect(waits.slice(4)).toEqual([space('catalog'), menuWait(0)]);
    expect(parts[4]!.slice(-(2 + pressSpace.length))).toEqual([['print', '  LEN         -<NAME>-       LENGTH BLK'], ['cr'], ...pressSpace]);
  });

  it('a game disk (SYSTEMBOOT 0): the menu, no catalog', () => {
    const { ctx, log } = setup({ disk: { read: { SYSTEMBOOT: 0 } } });
    const { waits, parts } = runMarked(ctx, log, [...TO_MENU, ...CATALOG]);
    expect(waits[waits.length - 1]).toEqual(menuWait(0));
    expect(parts[parts.length - 1]).toEqual([...clear, ['read', 'SYSTEMBOOT'], ...menuScreen]);
  });

  for (const err of [0, 6, 8]) {
    it(`catalog gives ${err}: the menu, nothing drawn`, () => {
      const { ctx, log } = setup({ disk: { catalog: err } });
      const { waits, parts } = runMarked(ctx, log, [...TO_MENU, ...CATALOG]);
      expect(waits[waits.length - 1]).toEqual(menuWait(0));
      expect(parts[parts.length - 1]).toEqual([...clear, ['read', 'SYSTEMBOOT'], ...fullScreen, ...clear, ['catalog'], ...menuScreen]);
    });
  }

  it('no save disk: SYSTEMBOOT 8 goes on, the catalog\'s 8 back to the menu', () => {
    const { ctx, log } = setup({ disk: 'none' });
    const { waits, parts } = runMarked(ctx, log, [...TO_MENU, ...CATALOG]);
    expect(waits[waits.length - 1]).toEqual(menuWait(0));
    expect(parts[parts.length - 1]).toEqual([...clear, ...fullScreen, ...clear, ...menuScreen]);
  });

  it('the press space after it takes only space', () => {
    const { ctx, log } = setup();
    const { waits } = runMarked(ctx, log, [...TO_MENU, ...CATALOG, RET, SP]);
    expect(waits.slice(4)).toEqual([space('catalog'), space('catalog'), menuWait(0)]);
  });

  it('headless: the same waits and calls', () => {
    const entries = Array.from({ length: 40 }, (_, n) => entry(n));
    const keys = [...TO_MENU, ...CATALOG, SP, SP, SP];
    const a = setup({ disk: { catalog: entries } });
    const b = setup({ screen: false, disk: { catalog: entries } });
    const ra = runMarked(a.ctx, a.log, keys);
    const rb = runMarked(b.ctx, b.log, keys);
    expect(rb.waits).toEqual(ra.waits);
    expect(rb.waits[rb.waits.length - 1]).toEqual(menuWait(0));
    expect(b.log).toEqual(diskCalls(a.log));
  });
});

describe('module G: INIT DISK', () => {
  const initScreen: Call[] = [
    ...clear,
    ...at(9, 3),
    ['print', 'INSERT BLANK DISK IN DRIVE #1'],
    ['cr'],
    ...at(11, 3),
    ['print', "TYPE 'INIT' AND <RETURN>"],
    ['cr'],
    ...at(13, 3),
    ['print', 'TO FORMAT DISK'],
    ['cr'],
    ['cr'],
    ['htab', 3],
    ['outdo', 63],
  ];

  it('INIT: the screen, the word, the format with main memory 2048-3327, POKE 0,0, the menu', () => {
    const { ctx, log, formatted } = setup();
    const { waits, parts } = runMarked(ctx, log, [...TO_MENU, ...INIT, ...line('INIT')]);
    expect(waits.slice(4)).toEqual(textWaits("TYPE 'INIT'", 'INIT').concat([menuWait(0)]));
    expect(parts[4]!.slice(-initScreen.length - 2)).toEqual([...initScreen, ['cout', 128], ['showCursor']]);
    const last = parts[parts.length - 1]!;
    const i = last.findIndex((c) => c[0] === 'format');
    expect(last.slice(i)).toEqual([['format', 1280], ['poke', 0, 0], ...menuScreen]);
    expect(formatted.length).toBe(1);
    expect(formatted[0]!.buffer).not.toBe(ctx.screen!.ram.buffer);
    expect(formatted[0]).toEqual(plainFiles('SSI.INIT'));
    expect(ctx.screen!.ram[0]).toBe(0);
  });

  it('the formatter\'s bytes are main memory as it is at the format', () => {
    const { ctx, log, formatted } = setup();
    const keys = [...TO_MENU, ...INIT, ...line('INIT')];
    const gen = savePhase(ctx, { fromMap: false, afterNews: false });
    gen.next(0);
    for (const k of keys.slice(0, -1)) gen.next(k);
    ctx.screen!.ram[2100] = 201;
    ctx.screen!.ram[3327] = 202;
    ctx.screen!.ram[3328] = 203;
    gen.next(RET);
    expect(log.filter((c) => c[0] === 'format')).toEqual([['format', 1280]]);
    const want = plainFiles('SSI.INIT').slice();
    want[52] = 201;
    want[1279] = 202;
    expect(formatted[0]).toEqual(want);
  });

  it('a failed format: POKE 0,1, INITIALIZATION UNSUCCESSFUL, space, the menu', () => {
    const { ctx, log } = setup({ disk: { format: 8 } });
    const { waits, parts } = runMarked(ctx, log, [...TO_MENU, ...INIT, ...line('INIT'), 65, SP]);
    const n = waits.length;
    expect(waits.slice(n - 3)).toEqual([space('initialization unsuccessful'), space('initialization unsuccessful'), menuWait(0)]);
    const p = parts[n - 3]!;
    const i = p.findIndex((c) => c[0] === 'format');
    expect(p.slice(i)).toEqual([['format', 1280], ['poke', 0, 1], ...clear, ...at(9, 3), ['print', 'INITIALIZATION UNSUCCESSFUL'], ['cr'], ...pressSpace]);
    expect(parts[n - 2]).toEqual([]);
    expect(parts[n - 1]).toEqual(menuScreen);
    expect(ctx.screen!.ram[0]).toBe(1);
  });

  for (const word of ['init', 'INI', 'INITS', ' INIT', 'IN IT', '"INIT', 'INIT,X', '']) {
    it(`${JSON.stringify(word)}: the menu, no format`, () => {
      const { ctx, log } = setup();
      const { waits, parts } = runMarked(ctx, log, [...TO_MENU, ...INIT, ...line(word)]);
      // ' INIT' is read as INIT (INPUT skips leading spaces); "INIT and INIT,X too.
      const read = word === ' INIT' || word === '"INIT' || word === 'INIT,X';
      expect(diskCalls(log).length).toBe(read ? 1 : 0);
      if (!read) {
        expect(waits[waits.length - 1]).toEqual(menuWait(0));
        expect(parts[parts.length - 1]!.slice(-menuScreen.length)).toEqual(menuScreen);
      }
    });
  }

  it('an input error: the menu, no format', () => {
    const { ctx, log } = setup();
    const { waits } = runMarked(ctx, log, [...TO_MENU, ...INIT, ...line('"I"X')]);
    expect(waits[waits.length - 1]).toEqual(menuWait(0));
    expect(diskCalls(log)).toEqual([]);
  });

  it('headless: the file SSI.INIT itself is formatted with; no poke', () => {
    const { ctx, log, formatted } = setup({ screen: false, disk: { format: 8 } });
    const { waits } = runMarked(ctx, log, [...TO_MENU, ...INIT, ...line('INIT'), SP]);
    expect(formatted[0]).toBe(plainFiles('SSI.INIT'));
    expect(log).toEqual([['file', 'SSI.INIT'], ['format', 1280]]);
    expect(waits.slice(-2)).toEqual([space('initialization unsuccessful'), menuWait(0)]);
  });

  it('headless without files: INIT throws', () => {
    const { ctx, log } = setup({ screen: false, files: false });
    expect(() => runMarked(ctx, log, [...TO_MENU, ...INIT, ...line('INIT')])).toThrow();
  });

  it('no save disk: the format fails', () => {
    const { ctx, log } = setup({ disk: 'none' });
    const { waits } = runMarked(ctx, log, [...TO_MENU, ...INIT, ...line('INIT')]);
    expect(waits[waits.length - 1]).toEqual(space('initialization unsuccessful'));
    expect(ctx.screen!.ram[0]).toBe(1);
  });
});

describe('module G: EXIT', () => {
  it('normal, $09, the clear, the four pokes, WL.INIT at 2816, the full screen, then 4', () => {
    const { ctx, log } = setup();
    const { parts, next } = runMarked(ctx, log, [...TO_MENU, ...EXIT]);
    expect(next).toBe(Module.Movement);
    expect(next).toBe(4);
    expect(parts[parts.length - 1]).toEqual([
      ['normal'],
      ['poke', 9, 4],
      ...clear,
      ['poke', 790, 8],
      ['poke', 786, 4],
      ['poke', 791, 2],
      ['poke', 787, 1],
      ['file', 'WL.INIT'],
      ...fullScreen,
    ]);
    const ram = ctx.screen!.ram;
    expect([ram[9], ram[790], ram[786], ram[791], ram[787]]).toEqual([4, 8, 4, 2, 1]);
    expect(ram.slice(2816, 2816 + 640)).toEqual(plainFiles('WL.INIT'));
    expect(ram.slice(2048, 2816)).toEqual(plainFiles('SSI.INIT').slice(0, 768));
    expect([ram[32], ram[33], ram[34], ram[35]]).toEqual([0, 40, 0, 24]);
  });

  it('headless: 4, nothing asked for or written', () => {
    const { ctx, log, bootState } = setup({ screen: false });
    const { next } = runMarked(ctx, log, [...TO_MENU, ...EXIT]);
    expect(next).toBe(4);
    expect(log).toEqual([]);
    expect(ctx.state.bytes).toEqual(bootState.bytes);
  });

  it('EXIT after every routine: still 4, state but $FCA7 as found', () => {
    const { ctx, log, bootState } = setup({ disk: { catalog: [entry(1)] } });
    const keys = [
      ...TO_MENU,
      ...SAVE, ...line('A'),
      ...DELETE, ...line('A'),
      ...CATALOG, SP,
      ...INIT, ...line('NO'),
      ...EXIT,
    ];
    const { next } = runMarked(ctx, log, keys);
    expect(next).toBe(4);
    const want = bootState.bytes.slice();
    want[0xfca7 - 0xd000] = 39;
    expect(ctx.state.bytes).toEqual(want);
  });
});

describe('module G: the listing after a delete, over a real save disk', () => {
  /** How many <NOT IN USE> lines the calls drew (its first characters, `<NOT`, in a row). */
  const notInUse = (log: Call[]) => {
    const couts = log.filter((c) => c[0] === 'cout').map((c) => c[1] as number);
    let n = 0;
    for (let i = 0; i + 3 < couts.length; i++) if (couts[i] === 188 && couts[i + 1] === 206 && couts[i + 2] === 207 && couts[i + 3] === 212) n++;
    return n;
  };

  function game(keys: number[]) {
    const { ctx, log } = setup();
    const disk = RdosSaveDisk.blank(plainFiles('SSI.INIT'));
    ctx.saveDisk = disk;
    const r = runMarked(ctx, log, [...TO_MENU, ...keys]);
    return { ...r, log, disk };
  }

  it('a deleted save is listed as <NOT IN USE> among the others, after DELETE FILE', () => {
    const { log, waits } = game([...SAVE, ...line('AA'), ...SAVE, ...line('BB'), ...DELETE, ...line('AA'), ...CATALOG, SP, ...EXIT]);
    expect(notInUse(log)).toBe(4);
    expect(waits.filter((w) => w.kind === 'space' && w.screen === 'catalog')).toEqual([space('catalog')]);
  });

  it('with nothing deleted, no line is <NOT IN USE>', () => {
    const { log } = game([...SAVE, ...line('AA'), ...CATALOG, SP, ...EXIT]);
    expect(notInUse(log)).toBe(0);
  });

  it('a save after the delete takes the deleted slot: the listing has no <NOT IN USE> again', () => {
    const { log, disk } = game([
      ...SAVE, ...line('AA'), ...DELETE, ...line('AA'), ...SAVE, ...line('BB'), ...CATALOG, SP, ...EXIT,
    ]);
    const slots = disk.catalogSlots();
    expect(Array.isArray(slots)).toBe(true);
    expect(notInUse(log)).toBe(0);
  });
});
