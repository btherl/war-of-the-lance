// Module U, the opening menus, checked against docs/rules/opening.md: every wait as a literal;
// the screen calls in order (the start, NEW OR SAVED GAME, the options with nine lines and with
// ten, a line changed, the highlight moved with its pauses, the new game, the disk prompt, the
// saved-game menu, EXIT, CATALOG DISK, the file name, the Whitestone question, DISK ERROR); the
// files asked for and the foundations' work in their place; every option's byte; a new game for
// the scenario and the campaign; a recall from a made-up save disk; each error path and where
// ONERR sends it; and the same waits, draws and state headless.

import { describe, expect, it } from 'vitest';
import type { FileSource, KeyWait, ScreenApi } from '../../engine/api';
import type { ModuleContext } from '../../engine/rules/context';
import { Module } from '../../engine/rules/context';
import { RdosSaveDisk, type CatalogEntry, type SaveDisk } from '../../engine/save/save-disk';
import { StateBlock } from '../../engine/state/block';
import { NEW_MODULES } from '../index';
import { applyOptions, chooseStrategy, loadGameData } from '../start/new-game';
import { runModule, testContext } from '../testing/context';
import { openingMenu } from './opening';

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
  'WL.SHP': 4096,
  'SCEN.DAT': 12288,
  'WL.MAP': 3360,
  'WL.DAT': 3667,
  'WL.UNT': 1600,
  'WL2.DAT': 2405,
};

const plainFiles: FileSource = (name) => {
  if (!(name in LENGTHS)) throw new Error(`no ${name} on the disks`);
  return fileBytes(name, LENGTHS[name]!);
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
  systemboot?: number;
  catalog?: CatalogEntry[] | number;
  files?: Record<string, Uint8Array>;
}

/** A made-up save disk, logging each read, catalog and load. */
function fakeDisk(log: Call[], opts: DiskOpts = {}): SaveDisk {
  const fail = () => {
    throw new Error('not U');
  };
  return {
    read(name) {
      log.push(['read', name]);
      return name === 'SYSTEMBOOT' ? (opts.systemboot ?? 6) : 6;
    },
    catalog() {
      throw new Error('& C AT reads every slot, not catalog()');
    },
    catalogSlots() {
      log.push(['catalog']);
      return opts.catalog ?? [];
    },
    load(name) {
      log.push(['load', name]);
      return opts.files?.[name] ?? 6;
    },
    define: fail,
    store: fail,
    remove: fail,
    format: fail,
  };
}

interface SetupOpts {
  screen?: boolean;
  offered?: boolean;
  setWs?: boolean;
  disk?: DiskOpts | 'none';
  files?: boolean;
  seed?: number;
}

/** A context after the boot, with everything U touches logged into one list. */
function setup(opts: SetupOpts = {}) {
  const log: Call[] = [];
  const { ctx, draws } = testContext({ files: plainFiles, screen: opts.screen ?? true, seed: opts.seed ?? 5 });
  const bootState = ctx.state.clone();
  const bootRam = ctx.screen ? ctx.screen.ram.slice() : undefined;
  if (opts.files === false) delete ctx.files;
  else
    ctx.files = (name) => {
      log.push(['file', name]);
      return plainFiles(name);
    };
  const rnd = ctx.rnd;
  ctx.rnd = () => {
    log.push(['rnd']);
    return rnd();
  };
  ctx.rndPoll = () => {
    throw new Error('U polls nothing');
  };
  if (ctx.screen) ctx.screen = logged(ctx.screen, log);
  if (opts.offered !== undefined) ctx.whitestoneOffered = opts.offered;
  const ws: boolean[] = [];
  if (opts.setWs)
    ctx.setWhitestoneComputer = (on) => {
      log.push(['ws', on]);
      ws.push(on);
    };
  if (opts.disk !== 'none') ctx.saveDisk = fakeDisk(log, opts.disk ?? {});
  return { ctx, log, draws, bootState, bootRam, ws };
}

/** Runs U with the keys (the shared runner). */
function run(ctx: ModuleContext, keys: number[]) {
  return runModule(openingMenu, ctx, keys);
}

/** Runs U with the keys, cutting the log at each yield: parts[i] is what came before waits[i], and the last part what came after the last key. */
function runMarked(ctx: ModuleContext, log: Call[], keys: number[]) {
  const gen = openingMenu(ctx, { fromMap: false, afterNews: false });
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
const INNER = win(1, 38, 5, 23);
const title: Call[] = [['boxAt', 0, 0, 9, 4], ['boxAt', 28, 0, 39, 4], ...at(3, 12), ['print', 'WAR OF THE LANCE']];
const frame: Call[] = [...clear, ['boxAt', 0, 0, 39, 23], ['boxAt', 0, 4, 39, 4], ...title];
const secondFrame: Call[] = [...clear, ['boxAt', 0, 0, 39, 4], ['boxAt', 0, 0, 39, 23], ...title, ...WHOLE];
const PRESS = 'PRESS <SPACE> TO CONTINUE';
const CURSOR_KEYS = 'PRESS <SPACE> OR CURSOR KEYS';

const startCalls: Call[] = [
  ['file', 'WL.SHP'],
  ...clear,
  ['poke', 823, 1],
  ['poke', 853, 5],
  ...INNER,
  ['poke', 3225, 1],
  ['poke', 801, 0],
  ['poke', 798, 0],
  ['poke', 837, 255],
  ['poke', 843, 255],
  ...frame,
];

const ngLine = (ng: number): Call[] =>
  ng === 0
    ? [...at(7, 10), ['inverse'], ['print', 'NEW GAME'], ['normal'], ['print', '  SAVED GAME'], ['cr']]
    : [...at(7, 10), ['print', 'NEW GAME  '], ['inverse'], ['print', 'SAVED GAME'], ['cr'], ['normal']];
const ngPrompt: Call[] = [...at(9, 7), ['print', PRESS]];

const ngWait = (ng: number): KeyWait => ({ kind: 'menu', title: 'NEW OR SAVED GAME', options: ['NEW GAME', 'SAVED GAME'], selected: ng });

const NINE = ['HIGHLORD', 'GAME SELECTION', 'LEVEL OF PLAY', 'STRENGTH-HL', 'STRENGTH-WS', 'REPLACEMENTS-HL', 'REPLACEMENTS-WS', 'ALLIANCE LEVEL', 'PLAY GAME'];
const TEN = ['HIGHLORD', 'WHITESTONE', ...NINE.slice(1)];
const optWait = (si: number, offered = false): KeyWait => ({ kind: 'menu', title: 'OPTIONS', options: offered ? TEN : NINE, selected: si });

interface Opts {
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
const START: Opts = { HC: 1, WC: 0, SC: 0, LP: 3, HL: 3, WL: 3, HR: 3, WR: 3, AC: 3 };

const pair = (v: number): Call[] => [
  ...(v === 0 ? [['inverse']] : []),
  ['print', 'HUMAN'],
  ['normal'],
  ['print', '  '],
  ...(v === 1 ? [['inverse']] : []),
  ['print', 'COMPUTER'],
  ['normal'],
];
const BEFORE = ['', '1 ', '1 2 ', '1 2 3 ', '1 2 3 4 '];
const AFTER = [' 2 3 4 5', ' 3 4 5', ' 4 5', ' 5', ''];
const scale = (v: number): Call[] => [['print', BEFORE[v - 1]], ['inverse'], ['print', String(v)], ['normal'], ['print', AFTER[v - 1]]];
const numbered = (label: string, v: number): Call[] => [['print', ')'], ['print', label], ...scale(v)];

/** The kinds of line, in order, as the doc's table has them. */
const kinds = (offered: boolean) => (offered ? ['HC', 'WC', 'SC', 'LP', 'HL', 'WL', 'HR', 'WR', 'AC', 'PLAY'] : ['HC', 'SC', 'LP', 'HL', 'WL', 'HR', 'WR', 'AC', 'PLAY']);

function optLine(n: number, o: Opts, offered = false): Call[] {
  const head: Call[] = [...at(7 + n, 3), ['print', 'ABCDEFGHIJ'[n]], ['normal']];
  const k = kinds(offered)[n]!;
  switch (k) {
    case 'HC':
      return [...head, ['print', ') HIGHLORD        '], ...pair(o.HC)];
    case 'WC':
      return [...head, ['print', ') WHITESTONE      '], ...pair(o.WC)];
    case 'SC':
      return [
        ...head,
        ['print', ') GAME SELECTION  '],
        ...(o.SC === 0 ? [['inverse']] : []),
        ['print', 'SCENARIO'],
        ['normal'],
        ['print', ' '],
        ...(o.SC === 1 ? [['inverse']] : []),
        ['print', 'CAMPAIGN'],
        ['normal'],
      ];
    case 'LP':
      return [...head, ...numbered(' LEVEL OF PLAY   ', o.LP)];
    case 'HL':
      return [...head, ...numbered(' STRENGTH-HL     ', o.HL)];
    case 'WL':
      return [...head, ...numbered(' STRENGTH-WS     ', o.WL)];
    case 'HR':
      return [...head, ...numbered(' REPLACEMENTS-HL ', o.HR)];
    case 'WR':
      return [...head, ...numbered(' REPLACEMENTS-WS ', o.WR)];
    case 'AC':
      return [...head, ...numbered(' ALLIANCE LEVEL  ', o.AC)];
    default:
      return [...head, ['print', ')'], ['print', ' '], ['print', 'PLAY GAME'], ['cr'], ['normal']];
  }
}

function optionsScreen(o: Opts, offered = false): Call[] {
  const lines: Call[] = [];
  for (let n = 0; n <= (offered ? 9 : 8); n++) lines.push(...optLine(n, o, offered));
  return [...clear, ...lines, ['inverse'], ...at(7, 3), ['print', 'A'], ['cr'], ['normal'], ...at(18, 3), ['print', CURSOR_KEYS], ['cr']];
}

const PAUSE: Call = ['delay', 20, 'applesoft', 2050];
const moved = (from: number, to: number): Call[] => [
  ['normal'],
  PAUSE,
  ...at(from + 7, 3),
  ['print', 'ABCDEFGHIJ'[from]],
  ['cr'],
  ['normal'],
  ['inverse'],
  PAUSE,
  ...at(to + 7, 3),
  ['print', 'ABCDEFGHIJ'[to]],
  ['cr'],
  ['normal'],
  ['normal'],
];

const diskPrompt: Call[] = [...secondFrame, ...at(9, 5), ['print', 'INSERT SSI SAVED GAME DISKETTE'], ['cr'], ...at(11, 7), ['print', PRESS]];
const insertWait: KeyWait = { kind: 'key', screen: 'insert saved game disk' };
const ITEMS = ['CATALOG DISK', 'RECALL SAVE GAME', 'EXIT'];
const item = (a: number): Call[] => [...at(7 + 2 * a, 3), ['print', ITEMS[a]], ['cr'], ['normal']];
const savedMenu: Call[] = [...secondFrame, ['inverse'], ...item(0), ...item(1), ...item(2)];
const savedWait = (k: number): KeyWait => ({ kind: 'menu', title: 'SAVED GAME', options: ITEMS, selected: k });
const diskErrorScreen: Call[] = [
  ...clear,
  ...at(7, 3),
  ['inverse'],
  ['print', 'DISK ERROR'],
  ['cr'],
  ...at(9, 3),
  ['print', 'IS THE SSI SAVED GAME DISK'],
  ['cr'],
  ...at(11, 3),
  ['print', 'IN THE DRIVE?'],
  ['cr'],
  ['normal'],
  ...at(13, 3),
  ['print', PRESS],
];
const diskErrorWait: KeyWait = { kind: 'key', screen: 'disk error' };
const filenamePrompt: Call[] = [...clear, ...at(7, 3), ['print', 'SAVED GAME FILENAME ']];
const textWait = (typed: string): KeyWait => ({ kind: 'text', prompt: 'SAVED GAME FILENAME', typed });
const wsLine = (w: number): Call[] => [
  ...at(9, 5),
  ['print', 'WHITESTONE  '],
  ...(w === 0 ? [['inverse']] : []),
  ['print', 'HUMAN'],
  ['normal'],
  ['print', '  '],
  ...(w === 1 ? [['inverse']] : []),
  ['print', 'COMPUTER'],
  ['cr'],
  ['normal'],
  ...at(11, 7),
  ['print', CURSOR_KEYS],
];
const wsWait = (w: number): KeyWait => ({ kind: 'menu', title: 'WHITESTONE', options: ['HUMAN', 'COMPUTER'], selected: w });

/** Only the screen's calls (those not of U's own bookkeeping in the log). */
const OWN = new Set(['file', 'rnd', 'ws', 'read', 'catalog', 'load']);
const nonScreen = (log: Call[]) => log.filter((c) => OWN.has(c[0] as string));

// The keys from the start to the options, and from the start to the saved-game menu.
const TO_OPTIONS = [SP];
const TO_SAVED = [RIGHT, SP, SP];
/** From the options' A to PLAY GAME, then space. */
const playFrom = (si: number, offered = false) => [...Array<number>((offered ? 9 : 8) - si).fill(DOWN), SP];

// State bytes applyOptions writes (start.md), by option.
const BYTE = { LP: 56160, HL: 56501, WL: 56502, HR: 56163, WR: 56164, AC: 56165, HC: 56158 };

describe('module U: registration and the start', () => {
  it('is NEW_MODULES[Module.Opening], 21', () => {
    expect(Module.Opening).toBe(21);
    expect(NEW_MODULES[Module.Opening]).toBe(openingMenu);
  });

  it('does nothing until it is first resumed', () => {
    const { ctx, log } = setup();
    openingMenu(ctx, { fromMap: false, afterNews: false });
    expect(log).toEqual([]);
  });

  it('with a screen: WL.SHP, the clear, the pokes, the inner window, the frame, then NEW OR SAVED GAME', () => {
    const { ctx, log, bootRam } = setup();
    const { waits, parts } = runMarked(ctx, log, []);
    expect(waits).toEqual([ngWait(0)]);
    expect(JSON.stringify(waits[0])).toBe('{"kind":"menu","title":"NEW OR SAVED GAME","options":["NEW GAME","SAVED GAME"],"selected":0}');
    expect(parts[0]).toEqual([...startCalls, ...clear, ...ngLine(0), ...ngPrompt]);
    const ram = ctx.screen!.ram;
    expect(ram.slice(38656, 38656 + 4096)).toEqual(fileBytes('WL.SHP', 4096));
    expect(bootRam!.slice(38656, 38656 + 4096)).not.toEqual(fileBytes('WL.SHP', 4096));
    expect([ram[823], ram[853], ram[3225], ram[801], ram[798], ram[837], ram[843]]).toEqual([1, 5, 1, 0, 0, 255, 255]);
    expect([ram[32], ram[33], ram[34], ram[35]]).toEqual([1, 38, 5, 23]);
    expect(ctx.state.peek(0xfca7)).toBe(39);
  });

  it('headless: nothing asked for or written before the same wait', () => {
    const { ctx, log, bootState } = setup({ screen: false });
    const { waits } = run(ctx, []);
    expect(waits).toEqual([ngWait(0)]);
    expect(log).toEqual([]);
    expect(ctx.state.bytes).toEqual(bootState.bytes);
  });

  it('ignores its entry', () => {
    const a = setup();
    const b = setup();
    const ra = runModule(openingMenu, a.ctx, [SP, SP], { fromMap: true, afterNews: true });
    const rb = runModule(openingMenu, b.ctx, [SP, SP]);
    expect(ra.waits).toEqual(rb.waits);
    expect(a.log).toEqual(b.log);
  });
});

describe('module U: NEW OR SAVED GAME', () => {
  for (const key of [LEFT, KEY_J, RIGHT, KEY_K]) {
    it(`key ${key} flips NG and redraws the line and the prompt`, () => {
      const { ctx, log } = setup();
      const { waits, parts } = runMarked(ctx, log, [key, key]);
      expect(waits).toEqual([ngWait(0), ngWait(1), ngWait(0)]);
      expect(parts[1]).toEqual([...ngLine(1), ...ngPrompt]);
      expect(parts[2]).toEqual([...ngLine(0), ...ngPrompt]);
    });
  }

  for (const key of [65, 106, 107, 13, UP, DOWN, KEY_I, KEY_M]) {
    it(`any other key (${key}) reprints only the prompt, NG unchanged`, () => {
      const { ctx, log } = setup();
      const { waits, parts } = runMarked(ctx, log, [RIGHT, key]);
      expect(waits).toEqual([ngWait(0), ngWait(1), ngWait(1)]);
      expect(parts[2]).toEqual(ngPrompt);
    });
  }

  it('each wait is a new object', () => {
    const { ctx } = setup();
    const { waits } = run(ctx, [65, 65]);
    expect(waits[0]).not.toBe(waits[1]);
    expect(waits[1]).not.toBe(waits[2]);
  });
});

describe('module U: the options', () => {
  it('nine lines when B) WHITESTONE is not offered', () => {
    const { ctx, log } = setup();
    const { waits, parts } = runMarked(ctx, log, TO_OPTIONS);
    expect(waits[1]).toEqual(optWait(0));
    expect(JSON.stringify(waits[1])).toBe(
      '{"kind":"menu","title":"OPTIONS","options":["HIGHLORD","GAME SELECTION","LEVEL OF PLAY","STRENGTH-HL","STRENGTH-WS","REPLACEMENTS-HL","REPLACEMENTS-WS","ALLIANCE LEVEL","PLAY GAME"],"selected":0}',
    );
    expect(parts[1]).toEqual(optionsScreen(START));
  });

  it('nine lines with whitestoneOffered false', () => {
    const { ctx, log } = setup({ offered: false, setWs: true });
    const { waits, parts } = runMarked(ctx, log, TO_OPTIONS);
    expect(waits[1]).toEqual(optWait(0));
    expect(parts[1]).toEqual(optionsScreen(START));
  });

  it('ten lines when it is offered', () => {
    const { ctx, log } = setup({ offered: true });
    const { waits, parts } = runMarked(ctx, log, TO_OPTIONS);
    expect(waits[1]).toEqual(optWait(0, true));
    expect((waits[1] as { options: readonly string[] }).options).toHaveLength(10);
    expect(parts[1]).toEqual(optionsScreen(START, true));
  });

  it('the highlight: down, down, up, with its pauses; any other key draws nothing', () => {
    const { ctx, log } = setup();
    const { waits, parts } = runMarked(ctx, log, [SP, DOWN, KEY_M, KEY_I, 65, 109, 105]);
    expect(waits.slice(1).map((w) => (w as { selected: number }).selected)).toEqual([0, 1, 2, 1, 1, 1, 1]);
    expect(parts[2]).toEqual(moved(0, 1));
    expect(parts[3]).toEqual(moved(1, 2));
    expect(parts[4]).toEqual(moved(2, 1));
    expect(parts[5]).toEqual([]);
    expect(parts[6]).toEqual([]);
    expect(parts[7]).toEqual([]);
  });

  it('the wrap: up from A to PLAY GAME, down from PLAY GAME to A (nine lines)', () => {
    const { ctx, log } = setup();
    const { waits, parts } = runMarked(ctx, log, [SP, UP, DOWN]);
    expect(waits[2]).toEqual(optWait(8));
    expect(parts[2]).toEqual(moved(0, 8));
    expect(waits[3]).toEqual(optWait(0));
    expect(parts[3]).toEqual(moved(8, 0));
  });

  it('the wrap with ten lines: to J and back', () => {
    const { ctx, log } = setup({ offered: true });
    const { waits, parts } = runMarked(ctx, log, [SP, KEY_I, KEY_M]);
    expect(waits[2]).toEqual(optWait(9, true));
    expect(parts[2]).toEqual(moved(0, 9));
    expect(parts[3]).toEqual(moved(9, 0));
  });

  it('space on a line changes it and redraws it in inverse; the scale wraps 5 to 1', () => {
    const { ctx, log } = setup();
    const { waits, parts } = runMarked(ctx, log, [SP, SP, SP, DOWN, SP, DOWN, SP, SP, SP]);
    expect(parts[2]).toEqual([['inverse'], ...optLine(0, { ...START, HC: 0 })]);
    expect(parts[3]).toEqual([['inverse'], ...optLine(0, START)]);
    expect(parts[5]).toEqual([['inverse'], ...optLine(1, { ...START, SC: 1 })]);
    expect(parts[7]).toEqual([['inverse'], ...optLine(2, { ...START, SC: 1, LP: 4 })]);
    expect(parts[8]).toEqual([['inverse'], ...optLine(2, { ...START, SC: 1, LP: 5 })]);
    expect(parts[9]).toEqual([['inverse'], ...optLine(2, { ...START, SC: 1, LP: 1 })]);
    expect(waits[9]).toEqual(optWait(2));
  });

  it('every line drawn by each of its values', () => {
    // Each numbered line through 1..5 (one space each from 3: 4, 5, 1, 2, 3).
    const { ctx, log } = setup();
    const keys = [SP];
    for (let n = 2; n <= 7; n++) keys.push(...(n === 2 ? [DOWN, DOWN] : [DOWN]), SP, SP, SP, SP, SP);
    const { parts } = runMarked(ctx, log, keys);
    const o = { ...START };
    let p = 2;
    const fields = ['LP', 'HL', 'WL', 'HR', 'WR', 'AC'] as const;
    for (let n = 2; n <= 7; n++) {
      p += n === 2 ? 2 : 1;
      for (let s = 0; s < 5; s++) {
        const f = fields[n - 2]!;
        o[f] = o[f] === 5 ? 1 : o[f] + 1;
        expect(parts[p]).toEqual([['inverse'], ...optLine(n, o)]);
        p++;
      }
    }
  });
});

describe('module U: the new game', () => {
  function expectedState(boot: StateBlock, screen: boolean, o: Opts, seed: number): StateBlock {
    const s = boot.clone();
    if (screen) s.poke(0xfca7, 39);
    const { ctx } = testContext({ seed });
    loadGameData(s, plainFiles, o.SC === 0);
    chooseStrategy(s, o.SC === 0, ctx.rnd);
    applyOptions(s, {
      highlordComputer: o.HC === 1,
      scenario: o.SC === 0,
      level: o.LP,
      strengthHighlord: o.HL,
      strengthWhitestone: o.WL,
      replacementsHighlord: o.HR,
      replacementsWhitestone: o.WR,
      allianceLevel: o.AC,
    });
    return s;
  }

  it('the scenario with the starting options: the calls in order, one draw, then 17', () => {
    const { ctx, log, bootState, draws } = setup({ seed: 9 });
    const { waits, parts, next } = runMarked(ctx, log, [SP, ...playFrom(0)]);
    expect(next).toBe(17);
    expect(waits).toHaveLength(10);
    const last = parts[parts.length - 1]!;
    expect(last).toEqual([
      ...clear,
      ['file', 'SCEN.DAT'],
      ['file', 'scenario/WL.INIT'],
      ['rnd'],
      ...at(12, 10),
      ['inverse'],
      ['normal'],
      ['poke', 9, 17],
      ...clear,
      ...clear,
    ]);
    expect(draws()).toBe(1);
    // The table file in main memory, $09.
    const ram = ctx.screen!.ram;
    expect(ram.slice(2816, 2816 + 640)).toEqual(fileBytes('scenario/WL.INIT', 640));
    expect(ram[9]).toBe(17);
    expect(ctx.state.bytes).toEqual(expectedState(bootState, true, START, 9).bytes);
    for (const f of ['LP', 'HL', 'WL', 'HR', 'WR', 'AC'] as const) expect(ctx.state.peek(BYTE[f])).toBe(3);
    expect(ctx.state.peek(BYTE.HC)).toBe(1);
    expect(ctx.state.peek(56170)).toBe(1);
  });

  it('the campaign, with every option changed: its files and every option byte', () => {
    const { ctx, log, bootState } = setup({ seed: 3 });
    // A: HUMAN; B: CAMPAIGN; C..H: 4, 5, 1, 2, 3, 4 (one more space each line down).
    const keys = [SP, SP, DOWN, SP];
    for (let n = 2; n <= 7; n++) keys.push(DOWN, ...Array<number>(n - 1).fill(SP));
    keys.push(DOWN, SP);
    const { next } = runMarked(ctx, log, keys);
    expect(next).toBe(17);
    const o: Opts = { ...START, HC: 0, SC: 1, LP: 4, HL: 5, WL: 1, HR: 2, WR: 3, AC: 4 };
    expect(nonScreen(log)).toEqual([['file', 'WL.SHP'], ['file', 'WL.MAP'], ['file', 'WL.DAT'], ['file', 'WL.UNT'], ['file', 'WL2.DAT'], ['file', 'scenario/WL.INIT'], ['rnd']]);
    expect(ctx.state.bytes).toEqual(expectedState(bootState, true, o, 3).bytes);
    expect([BYTE.HC, BYTE.LP, BYTE.HL, BYTE.WL, BYTE.HR, BYTE.WR, BYTE.AC].map((a) => ctx.state.peek(a))).toEqual([0, 4, 5, 1, 2, 3, 4]);
    expect(ctx.state.peek(0xfca7)).toBe(39);
  });

  it('headless: the same waits, draw and state but $FCA7; no WL.SHP or WL.INIT', () => {
    const keys = [SP, SP, DOWN, SP, DOWN, SP, ...playFrom(2)];
    const a = setup({ seed: 4 });
    const b = setup({ seed: 4, screen: false });
    const ra = run(a.ctx, keys);
    const rb = run(b.ctx, keys);
    expect(rb.next).toBe(17);
    expect(rb.waits).toEqual(ra.waits);
    expect(nonScreen(b.log)).toEqual([['file', 'WL.MAP'], ['file', 'WL.DAT'], ['file', 'WL.UNT'], ['file', 'WL2.DAT'], ['rnd']]);
    expect(b.log).toEqual(nonScreen(b.log));
    const o: Opts = { ...START, HC: 0, SC: 1, LP: 4 };
    expect(b.ctx.state.bytes).toEqual(expectedState(b.bootState, false, o, 4).bytes);
  });

  it('ten lines: B) WHITESTONE toggles WC and setWhitestoneComputer gets it', () => {
    for (const presses of [0, 1, 2]) {
      const { ctx, log, ws, bootState } = setup({ offered: true, setWs: true, seed: 2 });
      const keys = [SP, DOWN, ...Array<number>(presses).fill(SP), ...playFrom(1, true)];
      const { next, parts } = runMarked(ctx, log, keys);
      expect(next).toBe(17);
      expect(ws).toEqual([presses % 2 === 1]);
      const last = parts[parts.length - 1]!;
      expect(last.slice(0, 6)).toEqual([...clear, ['file', 'SCEN.DAT'], ['file', 'scenario/WL.INIT'], ['rnd'], ['ws', presses % 2 === 1]]);
      // Nothing in the state block says who plays Whitestone.
      expect(ctx.state.bytes).toEqual(expectedState(bootState, true, START, 2).bytes);
      if (presses === 1) expect(parts[3]).toEqual([['inverse'], ...optLine(1, { ...START, WC: 1 }, true)]);
    }
  });

  it('ten lines, each option on its line: C) is the game selection', () => {
    const { ctx, log } = setup({ offered: true, setWs: true });
    const { next } = runMarked(ctx, log, [SP, DOWN, DOWN, SP, ...playFrom(2, true)]);
    expect(next).toBe(17);
    expect(nonScreen(log).slice(1, 3)).toEqual([['file', 'WL.MAP'], ['file', 'WL.DAT']]);
  });

  it('offered without the callback: the same screens, nothing called', () => {
    const { ctx } = setup({ offered: true });
    const r = run(ctx, [SP, DOWN, SP, ...playFrom(1, true)]);
    expect(r.next).toBe(17);
  });

  it('not offered, with the callback: never called', () => {
    const { ctx, ws } = setup({ setWs: true });
    const r = run(ctx, [SP, ...playFrom(0)]);
    expect(r.next).toBe(17);
    expect(ws).toEqual([]);
  });

  it('without files the new game throws (headless, at the game data)', () => {
    const { ctx } = setup({ screen: false, files: false });
    expect(() => run(ctx, [SP, ...playFrom(0)])).toThrow();
  });
});

describe('module U: the saved game', () => {
  const D = (p: number, len = 4096) => fileBytes(`OLDGAME.D${p}`, len);
  const threeFiles = () => ({ 'OLDGAME.D1': D(1), 'OLDGAME.D2': D(2), 'OLDGAME.D3': D(3) });

  it('SAVED GAME: the clear, the disk prompt, then the saved-game menu', () => {
    const { ctx, log } = setup();
    const { waits, parts } = runMarked(ctx, log, TO_SAVED);
    expect(waits[2]).toEqual(insertWait);
    expect(JSON.stringify(waits[2])).toBe('{"kind":"key","screen":"insert saved game disk"}');
    expect(parts[2]).toEqual([...clear, ...diskPrompt]);
    expect(waits[3]).toEqual(savedWait(0));
    expect(parts[3]).toEqual(savedMenu);
    expect(ctx.screen!.ram.slice(32, 36)).toEqual(Uint8Array.from([0, 40, 0, 24]));
  });

  it('the disk prompt takes any key', () => {
    const { ctx } = setup();
    const { waits } = run(ctx, [RIGHT, SP, 106]);
    expect(waits[3]).toEqual(savedWait(0));
  });

  it('the saved-game menu: moves, the wrap, I and M, any other key draws nothing', () => {
    const { ctx, log } = setup();
    const { waits, parts } = runMarked(ctx, log, [...TO_SAVED, DOWN, KEY_M, KEY_M, UP, KEY_I, KEY_I, 65]);
    expect(waits.slice(3).map((w) => (w as { selected: number }).selected)).toEqual([0, 1, 2, 0, 2, 1, 0, 0]);
    expect(parts[4]).toEqual([...item(0), ['inverse'], ...item(1)]);
    expect(parts[6]).toEqual([...item(2), ['inverse'], ...item(0)]);
    expect(parts[7]).toEqual([...item(0), ['inverse'], ...item(2)]);
    expect(parts[10]).toEqual([]);
  });

  it('EXIT: NG 0, the whole screen, the frame, the inner window, the options', () => {
    const { ctx, log } = setup({ offered: true });
    const { waits, parts } = runMarked(ctx, log, [...TO_SAVED, UP, SP]);
    expect(parts[5]).toEqual([...WHOLE, ...frame, ...INNER, ...optionsScreen(START, true)]);
    expect(waits[5]).toEqual(optWait(0, true));
  });

  it('EXIT, then a new game', () => {
    const { ctx } = setup();
    const r = run(ctx, [...TO_SAVED, UP, SP, ...playFrom(0)]);
    expect(r.next).toBe(17);
  });

  it('a recall from a made-up save disk: the file name, the three files, 56469 and 56499, then 4', () => {
    const { ctx, log, draws } = setup({ disk: { files: threeFiles() } });
    const { waits, parts, next } = runMarked(ctx, log, [...TO_SAVED, DOWN, SP, ...keysOf('OLDGAME'), RET]);
    expect(next).toBe(4);
    expect(waits.slice(5)).toEqual(['', 'O', 'OL', 'OLD', 'OLDG', 'OLDGA', 'OLDGAM', 'OLDGAME'].map(textWait));
    expect(parts[5]!.slice(0, filenamePrompt.length)).toEqual(filenamePrompt);
    expect(parts[5]!.slice(filenamePrompt.length, filenamePrompt.length + 2)).toEqual([['outdo', 63], ['cout', 128]]);
    const last = parts[parts.length - 1]!;
    expect(last.slice(-12)).toEqual([['load', 'OLDGAME.D1'], ['load', 'OLDGAME.D2'], ['load', 'OLDGAME.D3'], ['poke', 9, 4], ...WHOLE, ...clear, ...clear]);
    const want = new Uint8Array(12288);
    want.set(D(1), 0);
    want.set(D(2), 4096);
    want.set(D(3), 8192);
    want[56469 - 0xd000] = 0;
    want[56499 - 0xd000] = 0;
    expect(ctx.state.bytes).toEqual(want);
    expect(D(1)[56469 - 0xd000]).not.toBe(0);
    expect(D(1)[56499 - 0xd000]).not.toBe(0);
    expect(draws()).toBe(0);
    expect(ctx.screen!.ram[9]).toBe(4);
  });

  it('the name exactly as typed (small letters and spaces kept), with .D1 to .D3', () => {
    const { ctx, log } = setup({ disk: { files: { 'a b.D1': D(1), 'a b.D2': D(2), 'a b.D3': D(3) } } });
    const { next } = runMarked(ctx, log, [...TO_SAVED, DOWN, SP, ...keysOf('a b'), RET]);
    expect(next).toBe(4);
    expect(nonScreen(log).slice(-3)).toEqual([['load', 'a b.D1'], ['load', 'a b.D2'], ['load', 'a b.D3']]);
  });

  it('a trailing space kept in the name', () => {
    const { ctx, log } = setup({ disk: { files: { 'AB .D1': D(1), 'AB .D2': D(2), 'AB .D3': D(3) } } });
    const { next } = runMarked(ctx, log, [...TO_SAVED, DOWN, SP, ...keysOf('AB '), RET]);
    expect(next).toBe(4);
    expect(nonScreen(log).slice(-3)).toEqual([['load', 'AB .D1'], ['load', 'AB .D2'], ['load', 'AB .D3']]);
  });

  it('a D1 longer than a page runs into the next, which D2 then overwrites', () => {
    const long = fileBytes('long', 4200);
    const { ctx } = setup({ disk: { files: { 'X.D1': long, 'X.D2': D(2, 50), 'X.D3': D(3, 10) } } });
    const r = run(ctx, [...TO_SAVED, DOWN, SP, ...keysOf('X'), RET]);
    expect(r.next).toBe(4);
    const page = long.slice(0, 4096);
    page[56469 - 0xd000] = 0;
    page[56499 - 0xd000] = 0;
    expect(ctx.state.bytes.slice(0, 4096)).toEqual(page);
    expect(ctx.state.bytes.slice(4096, 4146)).toEqual(D(2, 50));
    expect(ctx.state.bytes.slice(4146, 4200)).toEqual(long.slice(4146, 4200));
  });

  it('a D3 that would run past $FFFF throws, uncaught, with D1 and D2 in place', () => {
    const { ctx } = setup({ disk: { files: { 'X.D1': D(1), 'X.D2': D(2), 'X.D3': D(3, 4097) } } });
    expect(() => run(ctx, [...TO_SAVED, DOWN, SP, ...keysOf('X'), RET])).toThrow(RangeError);
    expect(ctx.state.bytes.slice(0, 8192)).toEqual(Uint8Array.from([...D(1), ...D(2)]));
  });

  it('headless: the same waits and state, and the same calls to the save disk', () => {
    const keys = [...TO_SAVED, DOWN, SP, ...keysOf('OLDGAME'), RET];
    const a = setup({ disk: { files: threeFiles() } });
    const b = setup({ screen: false, disk: { files: threeFiles() } });
    const ra = run(a.ctx, keys);
    const rb = run(b.ctx, keys);
    expect(rb.next).toBe(4);
    expect(rb.waits).toEqual(ra.waits);
    expect(b.log).toEqual(nonScreen(a.log).filter((c) => c[0] !== 'file'));
    expect(b.ctx.state.bytes).toEqual(a.ctx.state.bytes);
  });

  it('offered: the Whitestone question after the files, before $09', () => {
    for (const setWs of [true, false]) {
      const { ctx, log, ws } = setup({ offered: true, setWs, disk: { files: threeFiles() } });
      const keys = [...TO_SAVED, DOWN, SP, ...keysOf('OLDGAME'), RET, RIGHT, 65, KEY_J, KEY_K, LEFT, SP];
      const { waits, parts, next } = runMarked(ctx, log, keys);
      expect(next).toBe(4);
      const q = waits.length - 6;
      expect(waits.slice(q)).toEqual([wsWait(0), wsWait(1), wsWait(1), wsWait(0), wsWait(1), wsWait(0)]);
      expect(parts[q]!.slice(-secondFrame.length - wsLine(0).length - 3)).toEqual([
        ['load', 'OLDGAME.D1'],
        ['load', 'OLDGAME.D2'],
        ['load', 'OLDGAME.D3'],
        ...secondFrame,
        ...wsLine(0),
      ]);
      expect(parts[q + 1]).toEqual(wsLine(1));
      expect(parts[q + 2]).toEqual(wsLine(1));
      expect(parts[q + 3]).toEqual(wsLine(0));
      expect(parts[q + 4]).toEqual(wsLine(1));
      expect(parts[q + 5]).toEqual(wsLine(0));
      const tail: Call[] = [...(setWs ? [['ws', false]] : []), ['poke', 9, 4], ...WHOLE, ...clear, ...clear];
      expect(parts[q + 6]).toEqual(tail);
      expect(ws).toEqual(setWs ? [false] : []);
      expect(ctx.state.peek(0xfca7)).toBe(39);
    }
  });

  it('offered: COMPUTER chosen', () => {
    const { ctx, ws } = setup({ offered: true, setWs: true, disk: { files: threeFiles() } });
    const r = run(ctx, [...TO_SAVED, DOWN, SP, ...keysOf('OLDGAME'), RET, RIGHT, SP]);
    expect(r.next).toBe(4);
    expect(ws).toEqual([true]);
  });

  it('offered, headless: the question\'s waits all the same', () => {
    const { ctx, ws } = setup({ screen: false, offered: true, setWs: true, disk: { files: threeFiles() } });
    const r = run(ctx, [...TO_SAVED, DOWN, SP, ...keysOf('OLDGAME'), RET, RIGHT, SP]);
    expect(r.waits.slice(-2)).toEqual([wsWait(0), wsWait(1)]);
    expect(ws).toEqual([true]);
    expect(r.next).toBe(4);
  });
});

describe('module U: the errors', () => {
  const D = (p: number) => fileBytes(`G.D${p}`, 4096);

  it('a missing D2: DISK ERROR, D3 not asked for, D1 left in place; then the disk prompt and the menu', () => {
    const { ctx, log, bootState } = setup({ disk: { files: { 'G.D1': D(1), 'G.D3': D(3) } } });
    const { waits, parts, next } = runMarked(ctx, log, [...TO_SAVED, DOWN, SP, ...keysOf('G'), RET, 65, SP]);
    expect(next).toBeUndefined();
    const e = waits.length - 3;
    expect(waits[e]).toEqual(diskErrorWait);
    expect(JSON.stringify(waits[e])).toBe('{"kind":"key","screen":"disk error"}');
    expect(parts[e]!.slice(-diskErrorScreen.length - 2)).toEqual([['load', 'G.D1'], ['load', 'G.D2'], ...diskErrorScreen]);
    expect(waits[e + 1]).toEqual(insertWait);
    expect(parts[e + 1]).toEqual([...clear, ...diskPrompt]);
    expect(waits[e + 2]).toEqual(savedWait(0));
    expect(parts[e + 2]).toEqual(savedMenu);
    const want = bootState.bytes.slice();
    want.set(D(1), 0);
    want[0xfca7 - 0xd000] = 39;
    expect(ctx.state.bytes).toEqual(want);
    expect(nonScreen(log).filter((c) => c[0] === 'load')).toEqual([['load', 'G.D1'], ['load', 'G.D2']]);
  });

  it('a missing D1: DISK ERROR at once', () => {
    const { ctx, log } = setup({ disk: {} });
    const { waits } = runMarked(ctx, log, [...TO_SAVED, DOWN, SP, ...keysOf('G'), RET]);
    expect(waits[waits.length - 1]).toEqual(diskErrorWait);
    expect(nonScreen(log).filter((c) => c[0] === 'load')).toEqual([['load', 'G.D1']]);
  });

  it('no save disk: NO_DISK, so the files give an error and DISK ERROR follows', () => {
    const { ctx } = setup({ disk: 'none' });
    const { waits } = run(ctx, [...TO_SAVED, DOWN, SP, ...keysOf('G'), RET]);
    expect(waits[waits.length - 1]).toEqual(diskErrorWait);
  });

  it('no save disk: CATALOG DISK goes to its step 4, whose catalog error goes back to the menu', () => {
    const { ctx, log } = setup({ disk: 'none' });
    const { waits, parts } = runMarked(ctx, log, [...TO_SAVED, SP]);
    expect(parts[4]).toEqual([...WHOLE, ...clear, ...clear, ...savedMenu]);
    expect(waits[4]).toEqual(savedWait(0));
  });

  it('a first RECALL with no catalog before it: a bad quoted name is ?REENTER, not an error', () => {
    const { ctx, log } = setup({ disk: { files: { 'AB.D1': D(1), 'AB.D2': D(2), 'AB.D3': D(3) } } });
    const keys = [...TO_SAVED, DOWN, SP, ...keysOf('"AB"X'), RET];
    const { waits, parts } = runMarked(ctx, log, keys);
    const lastPart = parts[parts.length - 1]!;
    expect(lastPart.slice(-5)).toEqual([['print', '?REENTER'], ['cr'], ['outdo', 63], ['cout', 128], ['showCursor']]);
    expect(waits[waits.length - 1]).toEqual(textWait(''));
    const r2 = run(setup({ disk: { files: { 'AB.D1': D(1), 'AB.D2': D(2), 'AB.D3': D(3) } } }).ctx, [...keys, ...keysOf('AB'), RET]);
    expect(r2.next).toBe(4);
  });

  it('after a disk error, a bad quoted name goes to DISK ERROR (ONERR the disk error)', () => {
    const { ctx, log } = setup({ disk: {} });
    const keys = [...TO_SAVED, DOWN, SP, ...keysOf('G'), RET, SP, SP, DOWN, SP, ...keysOf('"A"X'), RET];
    const { waits, parts } = runMarked(ctx, log, keys);
    expect(waits[waits.length - 1]).toEqual(diskErrorWait);
    expect(parts[parts.length - 1]!.slice(-diskErrorScreen.length)).toEqual(diskErrorScreen);
    // Only the first name's file was asked for.
    expect(nonScreen(log).filter((c) => c[0] === 'load')).toEqual([['load', 'G.D1']]);
  });

  it('after CATALOG DISK on a game disk (SYSTEMBOOT there), a bad name goes to the catalog\'s step 4', () => {
    const { ctx, log } = setup({ disk: { systemboot: 0, catalog: 8 } });
    const keys = [...TO_SAVED, SP, DOWN, SP, ...keysOf('"A"X'), RET];
    const { waits, parts } = runMarked(ctx, log, keys);
    // CATALOG DISK: the whole screen, a clear, SYSTEMBOOT read, back to the menu.
    expect(parts[4]).toEqual([...WHOLE, ...clear, ['read', 'SYSTEMBOOT'], ...savedMenu]);
    // The bad name: step 4's clear, the catalog's error, the menu.
    expect(parts[parts.length - 1]!.slice(-(2 + 1 + savedMenu.length))).toEqual([...clear, ['catalog'], ...savedMenu]);
    expect(waits[waits.length - 1]).toEqual(savedWait(0));
  });

  it('after CATALOG DISK on a save disk, a bad name goes to the saved-game menu', () => {
    const { ctx, log } = setup({ disk: { systemboot: 6, catalog: [] } });
    const keys = [...TO_SAVED, SP, SP, DOWN, SP, ...keysOf('"A"X'), RET];
    const { waits, parts } = runMarked(ctx, log, keys);
    const lastPart = parts[parts.length - 1]!;
    expect(lastPart.slice(-savedMenu.length)).toEqual(savedMenu);
    expect(nonScreen(lastPart)).toEqual([]);
    expect(waits[waits.length - 1]).toEqual(savedWait(0));
  });

  it('the catalog: an error number from catalog() goes back to the menu', () => {
    const { ctx, log } = setup({ disk: { catalog: 6 } });
    const { parts, waits } = runMarked(ctx, log, [...TO_SAVED, SP]);
    expect(parts[4]).toEqual([...WHOLE, ...clear, ['read', 'SYSTEMBOOT'], ...clear, ['catalog'], ...savedMenu]);
    expect(waits[4]).toEqual(savedWait(0));
  });
});

describe('module U: CATALOG DISK', () => {
  const entry = (i: number): CatalogEntry => ({ type: 194, sectors: i, name: new Uint8Array(24).fill(160 + (i % 10)), length: 4096, start: 100 + i });

  it('a listing of 19 entries: its pause, the carriage return, press space at the cursor, the clear, the menu', () => {
    const entries = Array.from({ length: 19 }, (_, i) => entry(i));
    const { ctx, log } = setup({ disk: { catalog: entries } });
    const { waits, parts } = runMarked(ctx, log, [...TO_SAVED, SP, 65, 66]);
    expect(waits[4]).toEqual({ kind: 'key', screen: 'catalog' });
    expect(waits[5]).toEqual({ kind: 'key', screen: 'catalog' });
    expect(JSON.stringify(waits[5])).toBe('{"kind":"key","screen":"catalog"}');
    expect(waits[6]).toEqual(savedWait(0));
    const p4 = parts[4]!;
    expect(p4.slice(0, 9)).toEqual([...WHOLE, ...clear, ['read', 'SYSTEMBOOT'], ...clear]);
    expect(p4[9]).toEqual(['catalog']);
    expect(p4[10]).toEqual(['print', '  LEN         -<NAME>-       LENGTH BLK']);
    expect(p4[p4.length - 1]).toEqual(['showCursor']);
    // After the 19th line: a carriage return and the prompt, no vtab or htab.
    const p5 = parts[5]!;
    expect(p5.slice(-3)).toEqual([['cout', 141], ['cr'], ['print', PRESS]]);
    expect(parts[6]).toEqual([...clear, ...savedMenu]);
  });

  it('an empty listing: the header, the carriage return, the prompt', () => {
    const { ctx, log } = setup({ disk: { catalog: [] } });
    const { waits, parts } = runMarked(ctx, log, [...TO_SAVED, SP]);
    expect(waits[4]).toEqual({ kind: 'key', screen: 'catalog' });
    expect(parts[4]).toEqual([
      ...WHOLE,
      ...clear,
      ['read', 'SYSTEMBOOT'],
      ...clear,
      ['catalog'],
      ['print', '  LEN         -<NAME>-       LENGTH BLK'],
      ['cr'],
      ['cr'],
      ['print', PRESS],
    ]);
  });

  it('headless: the same waits', () => {
    const entries = Array.from({ length: 37 }, (_, i) => entry(i));
    const keys = [...TO_SAVED, SP, 1, 2, 3, DOWN];
    const a = setup({ disk: { catalog: entries } });
    const b = setup({ screen: false, disk: { catalog: entries } });
    const ra = run(a.ctx, keys);
    const rb = run(b.ctx, keys);
    expect(rb.waits).toEqual(ra.waits);
    expect(rb.waits.slice(4, 7)).toEqual([{ kind: 'key', screen: 'catalog' }, { kind: 'key', screen: 'catalog' }, { kind: 'key', screen: 'catalog' }]);
    expect(b.log).toEqual([['read', 'SYSTEMBOOT'], ['catalog']]);
  });
});

describe('module U: no RND but the strategy\'s', () => {
  it('draws nothing at any wait, through every menu', () => {
    const { ctx, draws } = setup({ offered: true, disk: { catalog: [] } });
    run(ctx, [65, RIGHT, 65, LEFT, RIGHT, SP, 65, SP, 65, DOWN, UP, SP, 65, 1, UP, SP, DOWN, 65, SP]);
    expect(draws()).toBe(0);
  });
});

describe('module U: CATALOG DISK and RECALL after a delete', () => {
  const slot = (name: string, gone = false): CatalogEntry => {
    const bytes = new Uint8Array(24).fill(160);
    [...name].forEach((c, i) => (bytes[i] = c.charCodeAt(0) | 128));
    if (gone) bytes[0] = 128;
    return { type: 0xc2, sectors: 1, name: bytes, length: 5, start: 40 };
  };
  const empty: CatalogEntry = { type: 0, sectors: 0, name: new Uint8Array(24).fill(160), length: 0, start: 0 };
  const notInUse = (log: Call[]) => {
    const couts = log.filter((c) => c[0] === 'cout').map((c) => c[1] as number);
    let n = 0;
    for (let i = 0; i + 3 < couts.length; i++) if (couts[i] === 188 && couts[i + 1] === 206 && couts[i + 2] === 207 && couts[i + 3] === 212) n++;
    return n;
  };
  const lines = (log: Call[]) => log.filter((c) => c[0] === 'cout' && c[1] === 141).length;

  it('a deleted slot among used ones is listed, and the walk stops at an empty slot', () => {
    const slots = [slot('A'), slot('B', true), slot('C'), empty, slot('LATER'), slot('X', true)];
    const { ctx, log } = setup({ disk: { catalog: slots } });
    runMarked(ctx, log, [...TO_SAVED, SP, 65]);
    expect(notInUse(log)).toBe(1);
    expect(lines(log)).toBe(3);
  });

  it('18 lines with a deleted one: no pause but the prompt; 19: one before the 19th', () => {
    const mk = (n: number) => Array.from({ length: n }, (_, i) => slot(`F${i}`, i === 4));
    const a = setup({ disk: { catalog: [...mk(18), empty, slot('Z')] } });
    const ra = runMarked(a.ctx, a.log, [...TO_SAVED, SP, 65]);
    expect(ra.waits.filter((w) => w.kind === 'key' && w.screen === 'catalog')).toHaveLength(1);
    const b = setup({ disk: { catalog: mk(19) } });
    const rb = runMarked(b.ctx, b.log, [...TO_SAVED, SP, 65, 66]);
    expect(rb.waits.filter((w) => w.kind === 'key' && w.screen === 'catalog')).toHaveLength(2);
    expect(lines(b.log)).toBe(19);
  });

  it('over a real disk: after a delete the listing shows <NOT IN USE>, and RECALL of that name finds nothing', () => {
    const disk = new RdosSaveDisk(new Uint8Array(143360));
    const data = new Uint8Array(100);
    for (const n of ['OLD.D1', 'OLD.D2', 'OLD.D3', 'KEEP.D1']) expect(disk.store(n, data, 8192)).toBe(0);
    for (const n of ['OLD.D1', 'OLD.D2', 'OLD.D3']) expect(disk.remove(n)).toBe(0);
    const { ctx, log } = setup();
    ctx.saveDisk = disk;
    const { waits } = runMarked(ctx, log, [...TO_SAVED, SP, 65, DOWN, SP, ...keysOf('OLD'), RET]);
    expect(notInUse(log)).toBe(3);
    // The four listed lines, and the carriage return that ends the typed name.
    expect(lines(log)).toBe(5);
    expect(waits[waits.length - 1]).toEqual(diskErrorWait);
    expect(nonScreen(log).filter((c) => c[0] === 'load')).toEqual([]);
  });
});
