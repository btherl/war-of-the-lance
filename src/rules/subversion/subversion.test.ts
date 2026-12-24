// Module K, subversion, checked against docs/rules/subversion.md: registration, the start and
// the end; K's DATA; a round's frame and its list of units on patrol (the statuses, the 10);
// nothing to do; the computer Highlord's choices, their chance (with its FAC case) and the
// patrols they send; the main menu and its keys; the map cursor and the bottom line (the
// terrain, the country map); the cursor menu, GET and a square's units; ADD (the unit got, the
// unit's menu, UNIT INELIGIBLE!!, the 10th unit sent and the refused 11th); going on patrol (the
// leader's byte, the icon); REMOVE and the recall (the terrain, the country, an enemy square,
// the stacking count and the fix stack-limits at a count of 2, a recall with nowhere to go); the
// stacking count's stray read in its four settings, as narrow write sets; the placing (the free
// slot, none free); MAP; each wait's fields (none has a side); the end's pause, a computer side's
// only; headless runs; comparison mode; and a turn past 30.

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FileSource, KeyWait, MapTablesApi, ScreenApi } from '../../engine/api';
import { fac } from '../../engine/applesoft/fac';
import type { FixSettings } from '../../engine/fixes';
import { Module } from '../../engine/rules/context';
import { COUNTRY_DATA, COUNTRY_INDEX, MAP, MG, NA, SL, StateBlock, TU, UD, UN, WL2_WORDS } from '../../engine/state/block';
import { compiledData } from '../../original/compiled';
import { loadOriginalDisks } from '../../test-support/originals';
import { NEW_MODULES } from '../index';
import { mapRoutines } from '../map/routines';
import { runModule, testContext } from '../testing/context';
import { subversionPhase } from './subversion';

type Call = unknown[];

const ORIGINAL = { ...mapRoutines };

afterEach(() => {
  vi.restoreAllMocks();
});

const SP = 32;
const LEFT = 8;
const RIGHT = 21;
const DOWN = 10;
const UP = 11;
const KEY_I = 73;
const KEY_J = 74;
const KEY_K = 75;
const KEY_M = 77;
const KEY_A = 65;
const SMALL_K = 107;

// ---- K's file: its DATA in the compiled layout ---------------------------------------------------

/** The doc's table: the seasons, the main menu, the cursor menu, a unit got, the recall menu. */
const REAL_ITEMS = [
  'MAR/APR', 'MAY/JUN', 'JUL/AUG', 'SEP/OCT', 'WINTER',
  'ADD', 'REMOVE', 'MAP', 'EXIT',
  'CURSOR', 'GET', 'EXIT',
  'ADD', 'EXIT',
  'CURSOR', 'REMOVE', 'EXIT',
  '',
];
/** Labels told apart, so each menu's item numbers show. */
const L = Array.from({ length: 17 }, (_, i) => `T${i}`);
const TEST_ITEMS = [...L, ''];

function kFile(items: string[]): Uint8Array {
  const text = items.join(',');
  const f = new Uint8Array(0x40 + text.length + 1 + 16);
  const ptr = 0x4000 + 0x40;
  f[0x15] = ptr & 0xff;
  f[0x16] = ptr >> 8;
  for (let i = 0; i < text.length; i++) f[0x40 + i] = text.charCodeAt(i) | 0x80;
  return f;
}

const disks = loadOriginalDisks();

// ---- The tables ---------------------------------------------------------------------------------

function tables(): MapTablesApi {
  return {
    tileHeight: new Uint8Array(128),
    tileElevation: new Uint8Array(128),
    tileCost: new Uint8Array(128),
    positionBase: UD,
    mapBase: MAP,
    slotCounts: [180, 160],
    maxX: 69,
    maxY: 47,
    twoWay: false,
    stepMajor: new Uint8Array(129),
    stepMinor: new Uint8Array(129),
    arcMasks: new Uint8Array(8),
  };
}

// ---- Units and the state ------------------------------------------------------------------------

const arr = (k: number, u: number) => MG + 255 * k + u;
const entryOf = (side: number, slot: number) => UD + 4 * (slot + 180 * side);
const setStatus = (st: StateBlock, n: number, status: number) => st.poke(TU + 607 + n, 50 * status + 7);
/** The terrain under (x, y): tile code c there (the occupied flag kept), and TU+94+c = terrain. */
function terrainAt(st: StateBlock, x: number, y: number, terrain: number, code = 20 + (terrain % 60)): void {
  st.poke(MAP + 70 * y + x, (st.peek(MAP + 70 * y + x) & 0x80) | code);
  st.poke(TU + 94 + code, terrain);
}

/** The run-length country data of column x: [code, rows] runs, ended by code 31. */
let countryNext = 0;
function countryColumn(st: StateBlock, x: number, runs: [number, number][]): void {
  const offset = countryNext;
  st.poke(COUNTRY_INDEX + x, offset);
  let p = COUNTRY_DATA + offset + (x > 39 ? 255 : 0);
  for (const [code, n] of runs) {
    let left = n;
    while (left > 0) {
      const extra = code === 30 ? 15 : 0;
      const run = Math.max(0, Math.min(7, left - 1 - extra));
      st.poke(p++, 32 * run + code);
      left -= run + 1 + extra;
    }
  }
  st.poke(p++, 31);
  countryNext += 20;
}

interface UnitFields {
  troops?: number;
  item?: number;
  quality?: number;
  patrol?: boolean;
  op?: number;
  moved?: boolean;
  nation?: number;
  carrying?: number;
  race?: number;
  ordinal?: number;
  fatigue?: number;
  type?: number;
  owner?: number;
  slot?: number;
  icon?: number;
  at?: [number, number];
}

function unit(st: StateBlock, u: number, f: UnitFields): void {
  const troops = f.troops ?? 50;
  st.poke(arr(0, u), troops % 256);
  st.poke(arr(1, u), (f.item ?? 0) + 15 * (f.quality ?? 0) + 128 * Math.floor(troops / 256));
  st.poke(arr(2, u), (f.patrol ? 128 : 0) + (f.moved ? 64 : 0) + (f.op ?? 0));
  st.poke(arr(3, u), (f.nation ?? 27) + 128 * (f.carrying ?? 0));
  st.poke(arr(4, u), f.race ?? 30);
  st.poke(arr(5, u), (f.ordinal ?? 0) + 10 * (f.fatigue ?? 0));
  const owner = f.owner ?? 0;
  st.poke(arr(6, u), 3 * (f.type ?? 0) + owner);
  st.poke(arr(7, u), f.slot ?? 255);
  st.poke(arr(9, u), f.icon ?? (f.slot !== undefined && f.slot !== 255 ? 63 : 5));
  if (f.slot !== undefined && f.slot !== 255) {
    st.poke(SL + 180 * owner + f.slot, u);
    const [x, y] = f.at ?? [10, 10];
    const e = entryOf(owner, f.slot);
    st.poke(e, x);
    st.poke(e + 1, y);
    st.poke(e + 2, (f.icon ?? 5) + 64 + 17 * owner);
    st.poke(MAP + 70 * y + x, st.peek(MAP + 70 * y + x) | 0x80);
  }
}

function writeWords(st: StateBlock): void {
  let a = WL2_WORDS;
  for (let w = 0; w < 170; w++) {
    const t = w === 0 ? 'HIGHLORD' : w === 1 ? 'WHITESTONE' : `W${w}`;
    for (const c of t) st.poke(a++, c.charCodeAt(0) | 0x80);
    st.poke(a++, 255);
  }
  a = 0xe52f;
  for (let n = 0; n < 32; n++) {
    for (const c of `N${n}`) st.poke(a++, c.charCodeAt(0) | 0x80);
    st.poke(a++, 255);
  }
}

const DX = [0, 1, 1, 1, 0, -1, -1, -1];
const DY = [-1, -1, 0, 1, 1, 1, 0, -1];

interface StateOpts {
  turn?: number;
  side?: number;
  computer?: boolean;
  delay?: number;
}

function baseState(o: StateOpts): StateBlock {
  countryNext = 0;
  const st = new StateBlock();
  st.poke(TU, o.turn ?? 8);
  st.poke(TU + 1, o.side ?? 0);
  if (o.computer) st.poke(UN + 20 + (o.side ?? 0), 1);
  st.poke(UN + 30, o.delay ?? 2);
  for (let n = 0; n < 25; n++) setStatus(st, n, 2);
  for (let i = 0; i < 360; i++) st.poke(SL + i, 255);
  for (let s = 0; s < 360; s++) {
    st.poke(UD + 4 * s, 255);
    st.poke(UD + 4 * s + 1, 255);
  }
  for (let u = 0; u <= 254; u++) {
    st.poke(arr(7, u), 255);
    st.poke(arr(6, u), 2);
    st.poke(arr(3, u), 27);
  }
  for (let d = 0; d < 8; d++) {
    st.poke(TU + 688 + d, DX[d]! + 1);
    st.poke(TU + 696 + d, DY[d]! + 1);
  }
  st.poke(TU + 332, 5);
  st.poke(TU + 333, 5);
  writeWords(st);
  return st;
}

// ---- RND values ---------------------------------------------------------------------------------

function rep(x: number): number {
  if (x === 0) return 0;
  const ulp = 2 ** (Math.floor(Math.log2(x)) - 31);
  return Math.round(x / ulp) * ulp;
}

// ---- Setting up a start of K --------------------------------------------------------------------

interface SetupOpts extends StateOpts {
  screen?: boolean;
  rnd?: number[];
  fill?: number;
  /** Polls drawn as in the classic game (else recorded, as comparison mode's rndPoll). */
  pollsDraw?: boolean;
  items?: string[];
  noFiles?: boolean;
  strayRead?: (a: number) => number;
  usrRead?: (a: number) => number;
}

function logged(screen: ScreenApi, log: Call[]): ScreenApi {
  const wrap = <T extends object>(target: T, prefix: string): T =>
    new Proxy(target, {
      get(t, prop) {
        if (prefix === '' && prop === 'map') return wrap(screen.map, 'map.');
        const v = Reflect.get(t, prop, t) as unknown;
        if (typeof v === 'function' && typeof prop === 'string') {
          return (...args: unknown[]) => {
            log.push([prefix + prop, ...args]);
            return (v as (...a: unknown[]) => unknown).apply(t, args);
          };
        }
        return v;
      },
    });
  return wrap(screen, '');
}

function setup(o: SetupOpts = {}, prep?: (st: StateBlock) => void) {
  const state = baseState(o);
  prep?.(state);
  const log: Call[] = [];
  const ev: Call[] = [];
  const { ctx, draws } = testContext({
    state,
    screen: o.screen ?? false,
    seed: 3,
    ...(o.strayRead ? { strayRead: o.strayRead } : {}),
    ...(o.usrRead ? { usrRead: o.usrRead } : {}),
  });
  ctx.tables = tables();
  let real: ScreenApi | undefined;
  if (ctx.screen) {
    real = ctx.screen;
    ctx.screen = logged(real, log);
  }
  const file = kFile(o.items ?? TEST_ITEMS);
  if (!o.noFiles) {
    ctx.files = ((name: string) => {
      ev.push(['files', name]);
      if (name !== 'K') throw new Error(`no ${name}`);
      return file;
    }) as FileSource;
  }
  if (!o.pollsDraw) ctx.rndPoll = () => ev.push(['poll']);
  const script = [...(o.rnd ?? [])];
  const baseRnd = ctx.rnd;
  ctx.rnd = () => {
    baseRnd();
    const v = rep(script.length ? script.shift()! : (o.fill ?? 0.99));
    ev.push(['rnd', v]);
    return v;
  };
  vi.spyOn(mapRoutines, 'unitsInSquare').mockImplementation((s, t, x, y) => {
    ev.push(['list', x, y]);
    return ORIGINAL.unitsInSquare(s, t, x, y);
  });
  vi.spyOn(mapRoutines, 'placeUnit').mockImplementation((s, t, side, slot, x, y) => {
    ev.push(['place', side, slot, x, y]);
    log.push(['placeUnit', side, slot, x, y]);
    ORIGINAL.placeUnit(s, t, side, slot, x, y);
  });
  vi.spyOn(mapRoutines, 'removeUnit').mockImplementation((s, t, side, slot) => {
    ev.push(['remove', side, slot]);
    log.push(['removeUnit', side, slot]);
    ORIGINAL.removeUnit(s, t, side, slot);
  });
  return { ctx, st: state, log, ev, draws, real };
}
type Setup = ReturnType<typeof setup>;

function run(su: Setup, keys: number[] = []) {
  return runModule(subversionPhase, su.ctx, keys);
}
const of = (su: Setup, k: string) => su.ev.filter((e) => e[0] === k);
const json = (w: KeyWait[]) => JSON.parse(JSON.stringify(w)) as unknown[];
const screenOnly = (log: Call[]) => log.filter((c) => c[0] !== 'placeUnit' && c[0] !== 'removeUnit');

/** Whether `seq` is in `log`, call after call. */
function has(log: Call[], seq: Call[]): boolean {
  const a = JSON.stringify(log);
  const b = JSON.stringify(seq);
  return a.includes(b.slice(1, -1));
}
function after(log: Call[], seq: Call[]): Call[] {
  const n = seq.length;
  for (let i = 0; i + n <= log.length; i++) {
    if (JSON.stringify(log.slice(i, i + n)) === JSON.stringify(seq)) return log.slice(i + n);
  }
  throw new Error(`not found: ${JSON.stringify(seq)}`);
}

// ---- The screen's pieces, as calls --------------------------------------------------------------

const word = (w: number): Call[] => [['poke', 0, w], ['poke', 44, 83], ['poke', 45, 222], ['call', 3537]];
const nationName = (n: number): Call[] => [['poke', 0, n], ['poke', 44, 47], ['poke', 45, 229], ['call', 3537]];
const blank = (r1: number, r2: number): Call[] => {
  const c: Call[] = [];
  for (let r = r1; r <= r2; r++) c.push(['vtab', r], ['htab', 2], ['print', ' '.repeat(38)]);
  return c;
};
const phaseLine = (side: number): Call[] => [['call', 3549], ['vtab', 22], ['htab', 1], ...word(side), ['print', ' SUBVERSION PHASE'], ['cr']];
const cursorDrawn = (x: number, y: number): Call[] => [['poke', 8, x], ['poke', 9, y], ['call', 3492]];
const bottomLine = (x: number, y: number, terrain = 0, country = 0): Call[] => [
  ['vtab', 24], ['htab', 1], ['spc', 38], ['vtab', 24], ['htab', 1],
  ...word(terrain + 53), ['print', '('], ...nationName(country), ['print', ')'], ...cursorDrawn(x, y),
];
const prompt = (side: number, bottom: Call[] = []): Call[] => [...phaseLine(side), ['print', 'MOVE CURSOR OR PRESS <SPACE> TO EXIT'], ['cr'], ...bottom];
const mapScreen = (x: number, y: number): Call[] => [
  ['home'], ['call', 3528], ['poke', 3225, 0], ['poke', 801, 0], ['poke', 798, 0], ['poke', 837, 255], ['poke', 843, 255],
  ['poke', 8, x], ['poke', 9, y], ['call', 3534], ...cursorDrawn(x, y),
];
const frame = (): Call[] => [['home'], ['call', 3528], ['boxAt', 0, 0, 39, 23], ['boxAt', 0, 4, 39, 4]];
const humanFrame = (side: number): Call[] => [...frame(), ['boxAt', 0, 19, 39, 19], ['vtab', 3], ['htab', 7], ...word(side), ['print', ' SUBVERSION PHASE'], ['cr']];
const computerFrame = (side: number): Call[] => [
  ['home'], ['call', 3528], ['boxAt', 0, 0, 39, 23], ['boxAt', 5, 8, 33, 12], ['vtab', 11], ['htab', 8], ...word(side), ['print', ' SUBVERSION PHASE'], ['cr'],
];
const noUnits = (d = 2): Call[] => [['inverse'], ['print', 'NO UNITS AVAILABLE!!'], ['normal'], ['delay', 3000 + 500 * d, 'compiled']];
const max10 = (d = 2): Call[] => [['vtab', 23], ['htab', 3], ['inverse'], ['print', 'MAX 10 UNITS ON SUBVERSION!!'], ['normal'], ['delay', 3000 + 500 * d, 'compiled']];
const startCalls = (side: number): Call[] => [['poke', 792, 32 - 14 * side], ['poke', 793, 17]];
const endCalls = (computer: boolean, d = 2): Call[] => [...(computer ? [['delay', 3000 + 500 * d, 'compiled']] : []), ['home'], ['call', 3528], ['poke', 9, 5]];

const mainItem = (i: number): Call[] => [['vtab', 22], ['htab', [3, 8, 16, 21][i]], ['print', L[5 + i]], ['normal']];
const unitItem = (i: number): Call[] => [['vtab', 23], ['htab', 1 + 5 * i], ['print', L[12 + i]], ['normal']];
const recallItem = (i: number): Call[] => [['vtab', 22], ['htab', [1, 9, 17][i]], ['print', L[14 + i]], ['normal']];
const items = (n: number, chosen: number, item: (i: number) => Call[]): Call[] => {
  const c: Call[] = [];
  for (let i = 0; i < n; i++) {
    if (i === chosen) c.push(['inverse']);
    c.push(...item(i));
  }
  return c;
};
const redraw = (item: (i: number) => Call[], old: number, nw: number): Call[] => [...item(old), ['inverse'], ...item(nw)];
const mainMenu = (choice: number): Call[] => [...blank(22, 23), ...items(4, choice, mainItem)];
const cursorItems = (option: number): Call[] => {
  const c: Call[] = [['vtab', 23], ['htab', 1]];
  for (let i = 0; i < 3; i++) {
    if (i === option) c.push(['inverse']);
    c.push(['print', L[9 + i]], ['normal'], ['print', '  ']);
  }
  return c;
};

interface Name {
  nation?: number;
  type?: number;
  ordinal?: number;
  race?: number;
  leader?: number;
}
const unitName = (n: Name): Call[] => {
  const c: Call[] = [];
  const nation = n.nation ?? 27;
  const type = n.type ?? 0;
  if (nation !== 27) c.push(...nationName(nation), ['print', ' ']);
  if (type === 7) {
    const w = 77 + (n.leader ?? 0);
    if (w > 101 && w !== 104) c.push(...word(w));
  }
  if (type !== 7) {
    c.push(...word(20 + (n.ordinal ?? 0)));
    if ((n.race ?? 30) < 22) c.push(['print', ' '], ...word(30 + n.race!));
  }
  c.push(['print', ' '], ...word(8 + type));
  return c;
};
interface Figures {
  type?: number;
  troops?: number;
  quality?: number;
  item?: number;
  fatigue?: number;
}
const figures = (f: Figures): Call[] => {
  const type = f.type ?? 0;
  const c: Call[] = [];
  if (type < 6 || type === 8) c.push(['vtab', 21], ['htab', 30], ['print', '#:'], ['num', f.troops ?? 50], ['cr']);
  c.push(['vtab', 22], ['htab', 1]);
  if (type < 3 || type === 7 || type === 8) c.push(['print', 'QUALITY:'], ['num', f.quality ?? 0], ['print', '  ']);
  if (type < 2 || type > 6) c.push(['print', 'ITEM:'], ...word(142 + (f.item ?? 0)), ['print', '  ']);
  if (type !== 6 && type !== 9) c.push(['print', 'FATIGUE:'], ['num', f.fatigue ?? 0], ['print', '  ']);
  return c;
};
const unitGot = (n: Name, f: Figures): Call[] => [...blank(21, 23), ['vtab', 21], ['htab', 1], ...unitName(n), ...figures({ type: n.type, ...f })];

const MENU = (selected: number): KeyWait => ({ kind: 'menu', title: 'SUBVERSION', options: [], selected });
const CURSOR = (x: number, y: number): KeyWait => ({ kind: 'cursor', prompt: 'MOVE CURSOR', x, y });
const IN_SQUARE = (selected: number): KeyWait => ({ kind: 'menu', title: 'UNITS IN SQUARE', options: [], selected });
const ON_PATROL = (selected: number): KeyWait => ({ kind: 'menu', title: 'UNITS ON SUBVERSION', options: [], selected });
const UNIT_SHOWN: KeyWait = { kind: 'space', screen: 'unit' };

/** Keys: the main menu from ADD to EXIT, and out. */
const EXIT_KEYS = [RIGHT, RIGHT, RIGHT, SP];

// =================================================================================================

describe('module K: registration, the start and the end', () => {
  it('is NEW_MODULES[Module.Subversion], 11', () => {
    expect(Module.Subversion).toBe(11);
    expect(NEW_MODULES[Module.Subversion]).toBe(subversionPhase);
  });

  it('does nothing until it is first resumed', () => {
    const su = setup({ screen: true });
    const before = su.st.bytes.slice();
    const ram = su.real!.ram.slice();
    subversionPhase(su.ctx, { fromMap: false, afterNews: false });
    expect(su.log).toEqual([]);
    expect(su.ev).toEqual([]);
    expect(su.draws()).toBe(0);
    expect(su.st.bytes).toEqual(before);
    expect(su.real!.ram).toEqual(ram);
  });

  it('a human Whitestone with nothing on patrol, EXIT at once: call by call, four waits, four polls', () => {
    const su = setup({ screen: true, side: 1 });
    const r = run(su, EXIT_KEYS);
    expect(r.next).toBe(Module.Diplomacy);
    expect(r.keysLeft).toBe(0);
    expect(json(r.waits)).toEqual([MENU(0), MENU(1), MENU(2), MENU(3)]);
    expect(su.log).toEqual([
      ...startCalls(1),
      ...humanFrame(1),
      ...mainMenu(0),
      ...redraw(mainItem, 0, 1),
      ...redraw(mainItem, 1, 2),
      ...redraw(mainItem, 2, 3),
      ...endCalls(false),
    ]);
    expect(of(su, 'poll')).toHaveLength(4);
    expect(of(su, 'files')).toEqual([['files', 'K']]);
    expect(su.st.peek(0xfca7)).toBe(39);
  });

  it('a human Highlord: the same, with the Highlord\'s word and 792 = 32', () => {
    const su = setup({ screen: true, side: 0 });
    const r = run(su, EXIT_KEYS);
    expect(r.next).toBe(Module.Diplomacy);
    expect(su.log).toEqual([
      ...startCalls(0),
      ...humanFrame(0),
      ...mainMenu(0),
      ...redraw(mainItem, 0, 1),
      ...redraw(mainItem, 1, 2),
      ...redraw(mainItem, 2, 3),
      ...endCalls(false),
    ]);
  });

  it('the end\'s pause is a computer side\'s: 3000 + 500 × UN+30, compiled, no label; a human side makes none', () => {
    const comp = setup({ screen: true, side: 0, computer: true, turn: 25, delay: 7 });
    run(comp);
    expect(comp.log.slice(-4)).toEqual([['delay', 6500, 'compiled'], ['home'], ['call', 3528], ['poke', 9, 5]]);
    expect(comp.log.filter((c) => c[0] === 'delay')).toEqual([['delay', 6500, 'compiled']]);
    for (const side of [0, 1]) {
      const human = setup({ screen: true, side, delay: 7 });
      run(human, EXIT_KEYS);
      expect(human.log.slice(-3)).toEqual([['home'], ['call', 3528], ['poke', 9, 5]]);
      expect(human.log.filter((c) => c[0] === 'delay')).toEqual([]);
    }
    // The flag read once at K's start: a byte of 2 is a human side, with no pause.
    const two = setup({ screen: true, side: 0, delay: 7 }, (st) => st.poke(UN + 20, 2));
    run(two, EXIT_KEYS);
    expect(two.log.filter((c) => c[0] === 'delay')).toEqual([]);
  });

  it('headless, a computer side makes no pause at the end (no screen action at all)', () => {
    const su = setup({ side: 0, computer: true, turn: 25, delay: 7 });
    const r = run(su);
    expect(r.next).toBe(Module.Diplomacy);
    expect(su.ctx.screen).toBeUndefined();
    expect(su.log).toEqual([]);
  });

  it('a computer Highlord: its frame, no wait, the pause at the end', () => {
    const su = setup({ screen: true, side: 0, computer: true, turn: 25 });
    const r = run(su);
    expect(r.next).toBe(Module.Diplomacy);
    expect(r.waits).toEqual([]);
    expect(su.log).toEqual([...startCalls(0), ...computerFrame(0), ...endCalls(true)]);
    expect(su.draws()).toBe(0);
  });

  it('the computer flag is UN+20+side = 1 only: 2 is a human; the other side\'s flag is not read', () => {
    const two = setup({ side: 0 }, (st) => st.poke(UN + 20, 2));
    expect(run(two).waits).toHaveLength(1);
    const other = setup({ side: 1 }, (st) => st.poke(UN + 20, 1));
    expect(run(other).waits).toHaveLength(1);
    const ws = setup({ side: 1, turn: 30 }, (st) => st.poke(UN + 21, 1));
    const r = run(ws);
    expect(r.waits).toEqual([]);
    expect(r.next).toBe(5);
  });

  it('headless: the same waits, $FCA7 by drawBox, no main memory; a computer round 39 then 33', () => {
    const scr = setup({ screen: true, side: 1 });
    const hl = setup({ side: 1 });
    const a = run(scr, EXIT_KEYS);
    const b = run(hl, EXIT_KEYS);
    expect(json(b.waits)).toEqual(json(a.waits));
    expect(b.next).toBe(5);
    expect(hl.st.peek(0xfca7)).toBe(39);
    expect(hl.ctx.screen).toBeUndefined();
    const comp = setup({ side: 0, computer: true, turn: 25 });
    const spy = vi.spyOn(comp.st, 'poke');
    run(comp);
    expect(spy.mock.calls.filter((c) => c[0] === 0xfca7).map((c) => c[1])).toEqual([39, 33]);
    const hum = setup({ side: 0 });
    const spy2 = vi.spyOn(hum.st, 'poke');
    run(hum, EXIT_KEYS);
    expect(spy2.mock.calls.filter((c) => c[0] === 0xfca7).map((c) => c[1])).toEqual([39, 39, 39]);
  });

  it('throws without files, having written nothing', () => {
    const su = setup({ noFiles: true, screen: true });
    const before = su.st.bytes.slice();
    expect(() => run(su)).toThrow();
    expect(su.st.bytes).toEqual(before);
    expect(su.log).toEqual([]);
  });

  it('returns 5 whatever the entry', () => {
    const su = setup({ side: 1 });
    const r = runModule(subversionPhase, su.ctx, EXIT_KEYS, { fromMap: true, afterNews: true });
    expect(r.next).toBe(5);
  });
});

describe('K\'s DATA', () => {
  it('the doc\'s table: 17 items and an empty last one', () => {
    expect(REAL_ITEMS).toHaveLength(18);
  });
  it.skipIf(!disks)('the disk\'s file K has the same DATA', () => {
    expect(compiledData(disks!.gameFront.file('K'))).toEqual(REAL_ITEMS);
  });
  it('the real labels print as the doc says', () => {
    const su = setup({ screen: true, side: 1, items: REAL_ITEMS });
    run(su, EXIT_KEYS);
    expect(su.log.filter((c) => c[0] === 'print' && /^[A-Z]+$/.test(c[1] as string)).map((c) => c[1]))
      .toEqual(['ADD', 'REMOVE', 'MAP', 'EXIT', 'ADD', 'REMOVE', 'REMOVE', 'MAP', 'MAP', 'EXIT']);
  });
});

// =================================================================================================

describe('Part 2: the list of units on patrol', () => {
  /** Whitestone: listed are statuses 1 and 4; the Highlord: 0 and 3. */
  function patrols(st: StateBlock): void {
    for (let n = 0; n < 6; n++) setStatus(st, n, n === 5 ? 2 : n);
    unit(st, 3, { patrol: true, nation: 0, ordinal: 1, race: 2, type: 1 });
    unit(st, 4, { patrol: true, nation: 1, ordinal: 2, race: 3 });
    unit(st, 5, { patrol: true, nation: 2 });
    unit(st, 6, { patrol: true, nation: 3, ordinal: 4 });
    unit(st, 7, { patrol: true, nation: 4, ordinal: 5 });
    unit(st, 8, { patrol: true, nation: 5 });
    unit(st, 9, { patrol: true, nation: 25 });
    unit(st, 10, { nation: 1 });
    unit(st, 11, { patrol: true, nation: 1 + 32, carrying: 1, ordinal: 7 }); // nation 33 mod 32 is 1
  }

  it('Whitestone lists statuses 1 and 4 into NA + 4 on, names in rows 6 on, the first inverse', () => {
    const su = setup({ screen: true, side: 1 }, patrols);
    run(su, EXIT_KEYS);
    expect([0, 1, 2].map((i) => su.st.peek(NA + 4 + i))).toEqual([4, 7, 11]);
    expect(su.st.peek(NA + 7)).toBe(0);
    const want: Call[] = [
      ['inverse'], ['vtab', 6], ['htab', 3], ...unitName({ nation: 1, ordinal: 2, race: 3 }), ['normal'],
      ['vtab', 7], ['htab', 3], ...unitName({ nation: 4, ordinal: 5 }), ['normal'],
      ['vtab', 8], ['htab', 3], ...unitName({ nation: 1, ordinal: 7 }), ['normal'],
      ...mainMenu(0),
    ];
    expect(after(su.log, humanFrame(1)).slice(0, want.length)).toEqual(want);
  });

  it('the Highlord lists statuses 0 and 3', () => {
    const su = setup({ side: 0 }, patrols);
    run(su, EXIT_KEYS);
    expect([0, 1, 2].map((i) => su.st.peek(NA + 4 + i))).toEqual([3, 6, 0]);
  });

  it('the status is INT(TU + 607 + nation over 50); a unit not on patrol (U2 below 128) is passed', () => {
    const su = setup({ side: 1 }, (st) => {
      st.poke(TU + 607 + 3, 99);
      st.poke(TU + 607 + 4, 100);
      unit(st, 20, { patrol: true, nation: 3 });
      unit(st, 21, { patrol: true, nation: 4 });
      unit(st, 22, { nation: 3, op: 63, moved: true });
    });
    run(su, EXIT_KEYS);
    expect(su.st.peek(NA + 4)).toBe(20);
    expect(su.st.peek(NA + 5)).toBe(0);
  });

  it('the list stops at 10: an 11th is not listed; units 0 and 254 are looked at', () => {
    const su = setup({ side: 1 }, (st) => {
      setStatus(st, 2, 1);
      for (const u of [0, 30, 31, 32, 33, 34, 35, 36, 37, 38, 254]) unit(st, u, { patrol: true, nation: 2 });
    });
    run(su, EXIT_KEYS);
    expect(Array.from({ length: 11 }, (_, i) => su.st.peek(NA + 4 + i))).toEqual([0, 30, 31, 32, 33, 34, 35, 36, 37, 38, 0]);
    const last = setup({ side: 1 }, (st) => {
      setStatus(st, 2, 1);
      unit(st, 254, { patrol: true, nation: 2 });
    });
    run(last, EXIT_KEYS);
    expect(last.st.peek(NA + 4)).toBe(254);
  });

  it('a computer side: the rows and video are made, no names', () => {
    const su = setup({ screen: true, side: 0, computer: true, turn: 25 }, patrols);
    run(su);
    expect(su.log).toEqual([
      ...startCalls(0), ...computerFrame(0),
      ['inverse'], ['vtab', 6], ['htab', 3], ['normal'],
      ['vtab', 7], ['htab', 3], ['normal'],
      ...endCalls(true),
    ]);
  });

  it('headless: the list written the same', () => {
    const su = setup({ side: 1 }, patrols);
    run(su, EXIT_KEYS);
    expect([0, 1, 2].map((i) => su.st.peek(NA + 4 + i))).toEqual([4, 7, 11]);
  });
});

describe('Part 2: nothing to do', () => {
  it('no unit listed and the side\'s last used slot 0: NO UNITS AVAILABLE!! at 8, 10, then the end; a human', () => {
    const su = setup({ screen: true, side: 1, delay: 3 }, (st) => st.poke(TU + 333, 0));
    const r = run(su);
    expect(r.waits).toEqual([]);
    expect(r.next).toBe(5);
    expect(su.log).toEqual([...startCalls(1), ...humanFrame(1), ['vtab', 8], ['htab', 10], ...noUnits(3), ...endCalls(false, 3)]);
  });

  it('a computer side too, which then makes no choices', () => {
    const su = setup({ screen: true, side: 0, computer: true, turn: 1 }, (st) => {
      st.poke(TU + 332, 0);
      unit(st, 26, { slot: 4, at: [30, 10] });
    });
    const r = run(su);
    expect(r.next).toBe(5);
    expect(su.draws()).toBe(0);
    expect(su.log).toEqual([...startCalls(0), ...computerFrame(0), ['vtab', 8], ['htab', 10], ...noUnits(), ...endCalls(true)]);
  });

  it('the byte is TU + 332 + side: the other side\'s 0 does not count; with a unit listed the menu comes', () => {
    const su = setup({ side: 1 }, (st) => st.poke(TU + 332, 0));
    expect(run(su).waits).toHaveLength(1);
    const listed = setup({ side: 1 }, (st) => {
      st.poke(TU + 333, 0);
      setStatus(st, 2, 1);
      unit(st, 40, { patrol: true, nation: 2 });
    });
    expect(run(listed).waits).toHaveLength(1);
  });
});

// =================================================================================================

describe('Part 3: the computer Highlord\'s choices', () => {
  /** Unit 26 eligible at slot 4, (30, 10); the others each failing one test. */
  function candidates(st: StateBlock): void {
    unit(st, 26, { slot: 4, at: [30, 10], icon: 9, op: 5, moved: true });
    unit(st, 3, { slot: 5, at: [31, 10], owner: 1 });
    unit(st, 9, { slot: 6, at: [32, 10], troops: 0 });
    unit(st, 58, { slot: 7, at: [33, 10], carrying: 1 });
    unit(st, 59, { patrol: true });
    unit(st, 170, {});
    unit(st, 171, { slot: 8, at: [34, 10], icon: 11 });
  }

  it('the seven in order, the tests, one draw each eligible; the chance RND × (10 × turn + 25 × patrols)', () => {
    const su = setup({ screen: true, side: 0, computer: true, turn: 3 }, candidates);
    const r = run(su);
    expect(r.next).toBe(5);
    expect(r.waits).toEqual([]);
    expect(of(su, 'rnd')).toHaveLength(2);
  });

  it('who goes, by the chance, and what going does (call by call)', () => {
    const su = setup({ screen: true, side: 0, computer: true, turn: 3, rnd: [0.5, 0.5] }, candidates);
    run(su);
    expect(su.ev.filter((e) => e[0] !== 'files')).toEqual([['rnd', 0.5], ['remove', 0, 4], ['rnd', 0.5]]);
    expect(su.st.peek(arr(2, 26))).toBe(128 + 5);
    expect(su.st.peek(arr(7, 26))).toBe(255);
    expect(su.st.peek(arr(9, 26))).toBe(9);
    expect(su.st.peek(SL + 4)).toBe(255);
    expect(su.st.peek(entryOf(0, 4))).toBe(255);
    expect(su.st.peek(MAP + 70 * 10 + 30) & 0x80).toBe(0);
    expect(su.st.peek(arr(2, 171))).toBe(0);
    expect(su.log).toEqual([
      ...startCalls(0), ...computerFrame(0),
      ['poke', 792, 200], ['poke', 793, 200],
      ['removeUnit', 0, 4],
      ['poke', 235, 4], ['poke', 8, 30], ['poke', 9, 10], ['poke', 251, 0], ['map.changedSquare', 30, 10],
      ...endCalls(true),
    ]);
  });

  it('each one sent raises the divisor by 25 for the next', () => {
    // 26 goes (0.6 × 30 = 18); 171: 0.4 × 55 = 22 stays; with 26 not sent, 0.4 × 30 = 12 goes.
    const a = setup({ side: 0, computer: true, turn: 3, rnd: [0.6, 0.4] }, candidates);
    run(a);
    expect(a.st.peek(arr(2, 171))).toBe(0);
    const b = setup({ side: 0, computer: true, turn: 3, rnd: [0.8, 0.4] }, candidates);
    run(b);
    expect(b.st.peek(arr(2, 26))).toBe(64 + 5);
    expect(b.st.peek(arr(2, 171))).toBe(128);
    expect(b.st.peek(arr(9, 171))).toBe(11);
  });

  it('a divisor of 20 or less: certain, whatever RND gives (turn 2, none on patrol)', () => {
    const su = setup({ side: 0, computer: true, turn: 2, rnd: [rep(0.999999)] }, (st) => unit(st, 26, { slot: 0, at: [5, 5] }));
    run(su);
    expect(su.st.peek(arr(2, 26))).toBe(128);
  });

  it('FAC: r is the stored product, compared with 20: a product just above 20 stored as 20 goes', () => {
    // 30 × v with v just above 2/3: exact above 20, stored exactly 20.
    let v = 0;
    const m0 = Math.floor((2 / 3) * 2 ** 32);
    for (let m = m0; m < m0 + 64; m++) {
      const c = m / 2 ** 32;
      if (30 * c > 20 && fac(30).mul(c).st() === 20) {
        v = c;
        break;
      }
    }
    expect(v).toBeGreaterThan(0);
    const su = setup({ side: 0, computer: true, turn: 3, rnd: [v] }, (st) => unit(st, 26, { slot: 0, at: [5, 5] }));
    run(su);
    expect(su.st.peek(arr(2, 26))).toBe(128);
    // The next number up stores above 20, and stays.
    let w = 0;
    for (let m = Math.round(v * 2 ** 32) + 1; ; m++) {
      if (fac(30).mul(m / 2 ** 32).st() > 20) {
        w = m / 2 ** 32;
        break;
      }
    }
    const no = setup({ side: 0, computer: true, turn: 3, rnd: [w] }, (st) => unit(st, 26, { slot: 0, at: [5, 5] }));
    run(no);
    expect(no.st.peek(arr(2, 26))).toBe(0);
  });

  it('FAC: the divisor with patrols in it (turn 1, 2 listed: 60), r = 20 stored goes', () => {
    let v = 0;
    const m0 = Math.floor((1 / 3) * 2 ** 33); // v in [0.25, 0.5): 2^-33 steps
    for (let m = m0; m < m0 + 64; m++) {
      const c = m / 2 ** 33;
      if (60 * c > 20 && fac(60).mul(c).st() === 20) {
        v = c;
        break;
      }
    }
    expect(v).toBeGreaterThan(0);
    const su = setup({ side: 0, computer: true, turn: 1, rnd: [v] }, (st) => {
      setStatus(st, 2, 0);
      unit(st, 40, { patrol: true, nation: 2 });
      unit(st, 41, { patrol: true, nation: 2 });
      unit(st, 26, { slot: 0, at: [5, 5] });
    });
    run(su);
    expect(su.st.peek(arr(2, 26))).toBe(128);
  });

  it('turn 23 or later: no draw and none sent; turn 22 draws', () => {
    for (const [turn, n] of [[22, 1], [23, 0], [31, 0], [200, 0]] as const) {
      const su = setup({ side: 0, computer: true, turn, rnd: [0] }, (st) => unit(st, 26, { slot: 0, at: [5, 5] }));
      run(su);
      expect(of(su, 'rnd')).toHaveLength(n);
      expect(su.st.peek(arr(2, 26))).toBe(n ? 128 : 0);
    }
  });

  it('more than 5 listed at the round\'s start: none; 5 listed: they may go', () => {
    for (const [listed, n] of [[6, 0], [5, 1]] as const) {
      const su = setup({ side: 0, computer: true, turn: 1, rnd: [0] }, (st) => {
        setStatus(st, 2, 0);
        for (let i = 0; i < listed; i++) unit(st, 100 + i, { patrol: true, nation: 2 });
        unit(st, 26, { slot: 0, at: [5, 5] });
      });
      run(su);
      expect(of(su, 'rnd')).toHaveLength(n);
    }
  });

  it('each test alone: on patrol, no troops, x 255, carrying, owner 1 or 2 are passed with no draw', () => {
    const cases: ((st: StateBlock) => void)[] = [
      (st) => unit(st, 26, { slot: 0, at: [5, 5], troops: 0 }),
      (st) => unit(st, 26, { slot: 0, at: [5, 5], carrying: 1 }),
      (st) => {
        unit(st, 26, { slot: 0, at: [5, 5] });
        st.poke(arr(6, 26), 1);
      },
      (st) => {
        unit(st, 26, { slot: 0, at: [5, 5] });
        st.poke(arr(6, 26), 2);
      },
      (st) => {
        unit(st, 26, { slot: 0, at: [5, 5] });
        st.poke(arr(6, 26), 3 * 1 + 1);
      },
      (st) => {
        unit(st, 26, { slot: 0, at: [5, 5] });
        st.poke(arr(2, 26), 128);
        st.poke(arr(3, 26), 27);
      },
      (st) => {
        unit(st, 26, {});
        st.poke(arr(7, 26), 0);
      },
    ];
    for (const c of cases) {
      const su = setup({ side: 0, computer: true, turn: 1 }, c);
      run(su);
      expect(of(su, 'rnd')).toHaveLength(0);
    }
    // Troops of 256 (U0 0, bit 8) count as troops.
    const big = setup({ side: 0, computer: true, turn: 1 }, (st) => unit(st, 26, { slot: 0, at: [5, 5], troops: 256 }));
    run(big);
    expect(of(big, 'rnd')).toHaveLength(1);
  });

  it('every candidate, each alone, is tried: 26, 3, 9, 58, 59, 170, 171', () => {
    for (const u of [26, 3, 9, 58, 59, 170, 171]) {
      const su = setup({ side: 0, computer: true, turn: 1, rnd: [0] }, (st) => unit(st, u, { slot: 2, at: [6, 6] }));
      run(su);
      expect(su.st.peek(arr(2, u))).toBe(128);
    }
    const none = setup({ side: 0, computer: true, turn: 1, rnd: [0] }, (st) => unit(st, 27, { slot: 2, at: [6, 6] }));
    run(none);
    expect(of(none, 'rnd')).toHaveLength(0);
  });

  it('a candidate off the map reads entry 255 (Whitestone\'s slot 75): with x not 255 it goes from there', () => {
    const su = setup({ side: 0, computer: true, turn: 1, rnd: [0] }, (st) => {
      unit(st, 26, {});
      unit(st, 90, { owner: 1, slot: 75, at: [12, 13], icon: 4 });
    });
    run(su);
    expect(su.st.peek(arr(2, 26))).toBe(128);
    expect(of(su, 'remove')).toEqual([['remove', 0, 255]]);
    expect(su.st.peek(SL + 255)).toBe(255);
    expect(su.st.peek(arr(9, 26))).toBe(4 + 17);
  });

  it('a leader going on patrol: its status byte TU + 508 + u − 219, tens 3 to 7, any other to 8', () => {
    for (const [v, w] of [[35, 75], [49, 89], [7, 87], [30, 70]] as const) {
      const su = setup({ side: 0, computer: true, turn: 1, rnd: [0] }, (st) => {
        unit(st, 26, { slot: 0, at: [5, 5], type: 7 });
        st.poke(TU + 508 + 26 - 219, v);
      });
      run(su);
      expect(su.st.peek(TU + 508 + 26 - 219)).toBe(w);
    }
    const notLeader = setup({ side: 0, computer: true, turn: 1, rnd: [0] }, (st) => {
      unit(st, 26, { slot: 0, at: [5, 5], type: 8 });
      st.poke(TU + 508 + 26 - 219, 35);
    });
    run(notLeader);
    expect(notLeader.st.peek(TU + 508 + 26 - 219)).toBe(35);
  });

  it('comparison mode: the chances draw from the current stream, no rndKey', () => {
    const su = setup({ side: 0, computer: true, turn: 3, rnd: [0.5, 0.5] }, candidates);
    const keys: unknown[] = [];
    su.ctx.rndKey = (...k) => keys.push(k);
    run(su);
    expect(keys).toEqual([]);
    expect(of(su, 'rnd')).toHaveLength(2);
  });
});

// =================================================================================================

describe('Part 4 and 5: the main menu', () => {
  it('← and J back, → and K on, ↓ M ↑ I redraw the item unchanged, past the ends nothing moves', () => {
    const su = setup({ screen: true, side: 1 });
    const keys = [LEFT, KEY_K, KEY_K, RIGHT, RIGHT, DOWN, KEY_M, UP, KEY_I, KEY_J, RIGHT, SP];
    const r = run(su, keys);
    expect(r.next).toBe(5);
    expect(json(r.waits).map((w) => (w as { selected: number }).selected)).toEqual([0, 0, 1, 2, 3, 3, 3, 3, 3, 3, 2, 3]);
    const rest = after(su.log, mainMenu(0));
    expect(rest).toEqual([
      ...redraw(mainItem, 0, 0),
      ...redraw(mainItem, 0, 1), ...redraw(mainItem, 1, 2), ...redraw(mainItem, 2, 3), ...redraw(mainItem, 3, 3),
      ...redraw(mainItem, 3, 3), ...redraw(mainItem, 3, 3), ...redraw(mainItem, 3, 3), ...redraw(mainItem, 3, 3),
      ...redraw(mainItem, 3, 2), ...redraw(mainItem, 2, 3),
      ...endCalls(false),
    ]);
  });

  it('any other key brings the same wait again, a new object, with its poll and nothing drawn', () => {
    const su = setup({ screen: true, side: 1 });
    const r = run(su, [KEY_A, SMALL_K, 13, 0, ...EXIT_KEYS]);
    expect(json(r.waits.slice(0, 5))).toEqual([MENU(0), MENU(0), MENU(0), MENU(0), MENU(0)]);
    expect(new Set(r.waits).size).toBe(r.waits.length);
    expect(of(su, 'poll')).toHaveLength(8);
    expect(after(su.log, mainMenu(0)).slice(0, 9)).toEqual(redraw(mainItem, 0, 1));
  });

  it('the waits have no side; each poll is before its yield; in the classic game each poll draws', () => {
    const su = setup({ side: 1, pollsDraw: true });
    const gen = subversionPhase(su.ctx, { fromMap: false, afterNews: false });
    const w = gen.next(0).value as KeyWait;
    expect(su.draws()).toBe(1);
    expect('side' in w).toBe(false);
    gen.next(KEY_A);
    expect(su.draws()).toBe(2);
  });

  it('ADD with 10 listed: MAX 10, then the menu drawn again with REMOVE inverse', () => {
    const su = setup({ screen: true, side: 1, delay: 4 }, (st) => {
      setStatus(st, 2, 1);
      for (let i = 0; i < 10; i++) unit(st, 100 + i, { patrol: true, nation: 2 });
    });
    const r = run(su, [SP]);
    expect(json(r.waits)).toEqual([MENU(0), MENU(1)]);
    expect(after(su.log, mainMenu(0))).toEqual([...max10(4), ...mainMenu(1)]);
  });

  it('ADD with 9 listed goes to the map', () => {
    const su = setup({ side: 1 }, (st) => {
      setStatus(st, 2, 1);
      for (let i = 0; i < 9; i++) unit(st, 100 + i, { patrol: true, nation: 2 });
    });
    const r = run(su, [SP]);
    expect(json(r.waits)).toEqual([MENU(0), CURSOR(27, 20)]);
  });

  it('REMOVE with none listed: NO UNITS AVAILABLE!! at 23, 3, row 23 blanked, the keys again without the items', () => {
    const su = setup({ screen: true, side: 0, delay: 1 });
    const r = run(su, [RIGHT, SP, RIGHT, RIGHT, SP]);
    expect(r.next).toBe(5);
    expect(json(r.waits)).toEqual([MENU(0), MENU(1), MENU(1), MENU(2), MENU(3)]);
    expect(after(su.log, [...mainMenu(0), ...redraw(mainItem, 0, 1)])).toEqual([
      ['vtab', 23], ['htab', 3], ...noUnits(1), ...blank(23, 23),
      ...redraw(mainItem, 1, 2), ...redraw(mainItem, 2, 3),
      ...endCalls(false, 1),
    ]);
  });
});

// =================================================================================================

describe('Part 6: the map cursor', () => {
  /** MAP for Whitestone: the cursor at (27, 21). */
  const toMap = [RIGHT, RIGHT, SP];

  it('each of the 20 keys moves the cursor its way; the wait follows the cursor', () => {
    const keys: [number, number, number][] = [
      [73, 0, -1], [11, 0, -1], [56, 0, -1], [79, 1, -1], [57, 1, -1], [75, 1, 0], [21, 1, 0], [54, 1, 0],
      [44, 1, 1], [51, 1, 1], [77, 0, 1], [10, 0, 1], [50, 0, 1], [78, -1, 1], [49, -1, 1],
      [74, -1, 0], [8, -1, 0], [52, -1, 0], [85, -1, -1], [55, -1, -1],
    ];
    for (const [k, dx, dy] of keys) {
      const su = setup({ side: 1 });
      const r = run(su, [...toMap, k]);
      expect(json(r.waits.slice(-1))).toEqual([CURSOR(27 + dx, 21 + dy)]);
    }
  });

  it('a step: 8, 9 the old square, 235 = 255, 804 = 1, 799 = d − 1, moveCursor, the bottom line at the new', () => {
    const su = setup({ screen: true, side: 1 });
    run(su, [...toMap, 79]);
    expect(after(su.log, prompt(1, bottomLine(27, 21)))).toEqual([
      ['poke', 8, 27], ['poke', 9, 21], ['poke', 235, 255], ['poke', 804, 1], ['poke', 799, 1],
      ['map.moveCursor'], ...bottomLine(28, 20),
    ]);
  });

  it('other keys: the same wait, nothing drawn, a poll each', () => {
    const su = setup({ screen: true, side: 1 });
    const r = run(su, [...toMap, KEY_A, 48, 13]);
    expect(json(r.waits.slice(-4))).toEqual([CURSOR(27, 21), CURSOR(27, 21), CURSOR(27, 21), CURSOR(27, 21)]);
    expect(after(su.log, prompt(1, bottomLine(27, 21)))).toEqual([]);
    expect(of(su, 'poll')).toHaveLength(7);
  });

  it('off the map, by the direction bytes and maxX, maxY: nothing done', () => {
    const su = setup({ screen: true, side: 1 });
    su.ctx.tables.maxX = 27;
    su.ctx.tables.maxY = 21;
    const r = run(su, [...toMap, RIGHT, DOWN, 44, 79, 78]);
    expect(json(r.waits.slice(-6))).toEqual(Array(6).fill(CURSOR(27, 21)));
    expect(after(su.log, prompt(1, bottomLine(27, 21)))).toEqual([]);
  });

  it('the top and left edges: x and y may reach 0 and no further', () => {
    const su = setup({ side: 1 });
    const r = run(su, [...toMap, ...Array(27).fill(LEFT), LEFT, 85, 78, ...Array(21).fill(UP), UP, 79]);
    const last = json(r.waits).slice(-5);
    expect(last).toEqual([CURSOR(0, 2), CURSOR(0, 1), CURSOR(0, 0), CURSOR(0, 0), CURSOR(0, 0)]);
    expect(json(r.waits)[3 + 27]).toEqual(CURSOR(0, 21));
    expect(json(r.waits)[3 + 28]).toEqual(CURSOR(0, 21));
  });

  it('the step is made by parts (x + 1, y + 1, x − 1, y − 1), each stopping at an edge, whatever the bytes said', () => {
    const su = setup({ side: 1 }, (st) => {
      for (let d = 0; d < 16; d++) st.poke(TU + 688 + d, 1);
    });
    su.ctx.tables.maxX = 28;
    su.ctx.tables.maxY = 21;
    // SE: x + 1 to 28, y + 1 stops (21 is maxY): (28, 21). E: stops. S: stops. SW: y + 1 stops, x stays.
    // NE: x + 1 stops at once, y stays. W: (27, 21). NW: (26, 20). N: (26, 19).
    const r = run(su, [RIGHT, RIGHT, SP, 51, RIGHT, DOWN, 49, 79, LEFT, 55, UP]);
    expect(json(r.waits).slice(3)).toEqual([
      CURSOR(27, 21), CURSOR(28, 21), CURSOR(28, 21), CURSOR(28, 21), CURSOR(28, 21), CURSOR(28, 21),
      CURSOR(27, 21), CURSOR(26, 20), CURSOR(26, 19),
    ]);
  });

  it('the step at the low edges by parts too: x − 1 at 0 stops the step, y − 1 at 0 too', () => {
    const su = setup({ side: 1 }, (st) => {
      for (let d = 0; d < 16; d++) st.poke(TU + 688 + d, 1);
    });
    // To (0, 21); SW: y + 1 to 22, x − 1 stops; NW: x − 1 stops, y stays; up to 0; NE: x + 1, y − 1 stops.
    const r = run(su, [RIGHT, RIGHT, SP, ...Array(27).fill(LEFT), 49, 85, ...Array(22).fill(UP), 79]);
    const w = json(r.waits);
    expect(w[3 + 27]).toEqual(CURSOR(0, 21));
    expect(w[3 + 28]).toEqual(CURSOR(0, 22));
    expect(w[3 + 29]).toEqual(CURSOR(0, 22));
    expect(w[3 + 29 + 22]).toEqual(CURSOR(0, 0));
    expect(w.at(-1)).toEqual(CURSOR(1, 0));
  });
});

describe('the bottom line: the terrain and the country', () => {
  const toMap = [RIGHT, RIGHT, SP];

  it('the terrain word 53 + TU + 94 + the tile code (bit 7 cleared); the country\'s name', () => {
    const su = setup({ screen: true, side: 1 }, (st) => {
      terrainAt(st, 27, 21, 16, 9);
      st.poke(MAP + 70 * 21 + 27, st.peek(MAP + 70 * 21 + 27) | 0x80);
      countryColumn(st, 27, [[4, 21], [12, 3]]);
    });
    run(su, toMap);
    expect(has(su.log, prompt(1, bottomLine(27, 21, 16, 12)))).toBe(true);
  });

  it('the country map by column: runs of up to 8, code 30 a gap of 16 or more (no country), 31 the end', () => {
    const cases: [number, number, [number, number][], number][] = [
      [27, 0, [[5, 3], [30, 17], [7, 1]], 5],
      [27, 2, [[5, 3], [30, 17], [7, 1]], 5],
      [27, 3, [[5, 3], [30, 17], [7, 1]], 27],
      [27, 19, [[5, 3], [30, 17], [7, 1]], 27],
      [27, 20, [[5, 3], [30, 17], [7, 1]], 7],
      [27, 21, [[5, 3], [30, 17], [7, 1]], 27],
      [27, 21, [[5, 8], [6, 8], [8, 6]], 8],
      [27, 20, [[5, 8], [6, 8], [8, 4], [9, 2]], 9],
      [45, 21, [[3, 22]], 3],
    ];
    for (const [x, y, runs, want] of cases) {
      const su = setup({ screen: true, side: 1 }, (st) => {
        countryColumn(st, x, runs);
        st.poke(COUNTRY_DATA + (x > 39 ? 0 : 255) + 100, 0);
      });
      // The cursor walked to (x, y): from (27, 21).
      const keys = [...toMap];
      for (let i = 27; i < x; i++) keys.push(RIGHT);
      for (let j = 21; j > y; j--) keys.push(UP);
      run(su, keys);
      expect(has(su.log, bottomLine(x, y, 0, want))).toBe(true);
    }
  });

  it('a column past 39 reads from 255 further on: the index byte alone is not enough', () => {
    const su = setup({ screen: true, side: 1 }, (st) => {
      st.poke(COUNTRY_INDEX + 40, 0);
      st.poke(COUNTRY_DATA, 32 * 7 + 11);
      st.poke(COUNTRY_DATA + 1, 32 * 7 + 11);
      st.poke(COUNTRY_DATA + 2, 32 * 7 + 11);
      st.poke(COUNTRY_DATA + 255, 32 * 7 + 13);
      st.poke(COUNTRY_DATA + 256, 32 * 7 + 13);
      st.poke(COUNTRY_DATA + 257, 32 * 7 + 13);
      st.poke(COUNTRY_DATA + 254, 31);
    });
    const keys = [...toMap, ...Array(13).fill(RIGHT)];
    run(su, keys);
    expect(has(su.log, bottomLine(40, 21, 0, 13))).toBe(true);
  });
});

// =================================================================================================

describe('Part 7: the cursor menu and GET', () => {
  /** ADD for Whitestone: the map at (27, 20), the cursor menu. */
  const toAdd = [SP];

  it('ADD\'s start, call by call: the map at (27, 20), the prompt with the bottom line, the cursor', () => {
    const su = setup({ screen: true, side: 1 });
    const r = run(su, [...toAdd]);
    expect(json(r.waits)).toEqual([MENU(0), CURSOR(27, 20)]);
    expect(after(su.log, mainMenu(0))).toEqual([...mapScreen(27, 20), ...prompt(1, bottomLine(27, 20))]);
  });

  it('the Highlord\'s ADD starts at (41, 21)', () => {
    const su = setup({ side: 0 });
    expect(json(run(su, [SP]).waits).at(-1)).toEqual(CURSOR(41, 21));
  });

  it('space at the cursor: row 23 blanked, the items with GET inverse; arrows redraw all three', () => {
    const su = setup({ screen: true, side: 1 });
    const r = run(su, [SP, SP, LEFT, LEFT, RIGHT, RIGHT, RIGHT, DOWN, KEY_A]);
    expect(json(r.waits).slice(2)).toEqual([MENU(1), MENU(0), MENU(0), MENU(1), MENU(2), MENU(2), MENU(2), MENU(2)]);
    expect(after(su.log, prompt(1, bottomLine(27, 20)))).toEqual([
      ...blank(23, 23), ...cursorItems(1), ...cursorItems(0), ...cursorItems(0), ...cursorItems(1), ...cursorItems(2),
      ...cursorItems(2), ...cursorItems(2),
    ]);
  });

  it('CURSOR: the cursor again, the prompt drawn again; EXIT: home, the window cleared, a new round', () => {
    const su = setup({ screen: true, side: 1 });
    const r = run(su, [SP, SP, LEFT, SP, SP, RIGHT, SP]);
    expect(json(r.waits).slice(2)).toEqual([MENU(1), MENU(0), CURSOR(27, 20), MENU(1), MENU(2), MENU(0)]);
    expect(after(su.log, [...cursorItems(1), ...cursorItems(0)])).toEqual([
      ...prompt(1, bottomLine(27, 20)), ...blank(23, 23), ...cursorItems(1), ...cursorItems(2),
      ['home'], ['call', 3528], ...humanFrame(1), ...mainMenu(0),
    ]);
  });

  it('GET on an empty square or the enemy\'s: the items again, CURSOR inverse, nothing said', () => {
    for (const prep of [() => undefined, (st: StateBlock) => unit(st, 70, { slot: 3, at: [27, 20], owner: 0 })]) {
      const su = setup({ screen: true, side: 1 }, prep);
      const r = run(su, [SP, SP, SP]);
      expect(json(r.waits).at(-1)).toEqual(MENU(0));
      expect(after(su.log, [...blank(23, 23), ...cursorItems(1)])).toEqual(cursorItems(0));
      expect(of(su, 'list')).toEqual([['list', 27, 20]]);
    }
  });

  it('GET lists the square at the cursor as it was moved', () => {
    const su = setup({ side: 1 });
    run(su, [SP, RIGHT, DOWN, SP, SP]);
    expect(of(su, 'list')).toEqual([['list', 28, 21]]);
  });

  it('GET on one unit of the side\'s: got at once; UN = its slot', () => {
    const su = setup({ side: 1 }, (st) => unit(st, 60, { slot: 9, at: [27, 20], owner: 1, nation: 2 }));
    const r = run(su, [SP, SP, SP]);
    expect(json(r.waits).at(-1)).toEqual(MENU(0));
    expect(su.st.peek(UN)).toBe(9);
  });

  it('several units: UNITS IN SQUARE, its lines and EXIT; ↓ ↑ wrap over count + 1; the pick\'s slot into UN', () => {
    const su = setup({ screen: true, side: 1 }, (st) => {
      unit(st, 60, { slot: 2, at: [27, 20], owner: 1, nation: 2, ordinal: 1 });
      unit(st, 61, { slot: 5, at: [27, 20], owner: 1, nation: 3, ordinal: 2 });
      unit(st, 62, { slot: 7, at: [27, 20], owner: 1, nation: 4, ordinal: 3 });
    });
    const r = run(su, [SP, SP, SP, DOWN, KEY_M, KEY_M, DOWN, UP, KEY_I, KEY_A, KEY_J, DOWN, DOWN, SP]);
    expect(json(r.waits).slice(3)).toEqual([
      IN_SQUARE(0), IN_SQUARE(1), IN_SQUARE(2), IN_SQUARE(3), IN_SQUARE(0), IN_SQUARE(3), IN_SQUARE(2), IN_SQUARE(2),
      IN_SQUARE(2), IN_SQUARE(3), IN_SQUARE(0), MENU(0),
    ]);
    // pick: 0 → 1 → 2 → 3 → 0 → 3 → 2, two ignored keys, then 3 (EXIT) and 0: the first unit's slot.
    expect(su.st.peek(UN)).toBe(2);
    const line = (i: number, n?: Name): Call[] => [
      ['vtab', 7 + i], ['htab', 3], ['num', i + 1], ['print', ')'], ['normal'], ['vtab', 7 + i], ['htab', 7],
      ...(n ? unitName(n) : [['print', 'EXIT'], ['cr']]),
    ];
    const names = [{ nation: 2, ordinal: 1 }, { nation: 3, ordinal: 2 }, { nation: 4, ordinal: 3 }];
    const ln = (i: number) => line(i, names[i]);
    expect(has(su.log, [
      ...frame(), ['vtab', 3], ['htab', 3], ['print', 'UNITS IN SQUARE:'], ['cr'],
      ['inverse'], ...ln(0), ...ln(1), ...ln(2), ...line(3),
      ...ln(0), ['inverse'], ...ln(1),
      ...ln(1), ['inverse'], ...ln(2),
      ...ln(2), ['inverse'], ...line(3),
      ...line(3), ['inverse'], ...ln(0),
      ...ln(0), ['inverse'], ...line(3),
      ...line(3), ['inverse'], ...ln(2),
      ...ln(2), ['inverse'], ...line(3),
      ...line(3), ['inverse'], ...ln(0),
      ...mapScreen(27, 20),
    ])).toBe(true);
    expect(su.st.peek(UN + 1)).toBe(5);
    expect(su.st.peek(UN + 2)).toBe(7);
  });

  it('a pick past the first: UN = the byte UN + pick', () => {
    const su = setup({ side: 1 }, (st) => {
      unit(st, 60, { slot: 2, at: [27, 20], owner: 1, nation: 2 });
      unit(st, 61, { slot: 5, at: [27, 20], owner: 1, nation: 3 });
    });
    run(su, [SP, SP, SP, DOWN, SP]);
    expect(su.st.peek(UN)).toBe(5);
  });

  it('EXIT from the square\'s units: the map at the cursor, then the cursor again', () => {
    const su = setup({ screen: true, side: 1 }, (st) => {
      unit(st, 60, { slot: 2, at: [28, 20], owner: 1, nation: 2 });
      unit(st, 61, { slot: 5, at: [28, 20], owner: 1, nation: 3 });
    });
    const r = run(su, [SP, RIGHT, SP, SP, UP, SP]);
    expect(json(r.waits).at(-1)).toEqual(CURSOR(28, 20));
    expect(su.log.slice(-(mapScreen(28, 20).length + prompt(1, bottomLine(28, 20)).length))).toEqual([
      ...mapScreen(28, 20), ...prompt(1, bottomLine(28, 20)),
    ]);
  });

  it('headless: the square\'s units\' frame is two drawBox of 39', () => {
    const su = setup({ side: 1 }, (st) => {
      unit(st, 60, { slot: 2, at: [27, 20], owner: 1, nation: 2 });
      unit(st, 61, { slot: 5, at: [27, 20], owner: 1, nation: 3 });
    });
    const spy = vi.spyOn(su.st, 'poke');
    run(su, [SP, SP, SP]);
    expect(spy.mock.calls.filter((c) => c[0] === 0xfca7).map((c) => c[1])).toEqual([39, 39, 39, 39, 39]);
  });
});

// =================================================================================================

describe('Part 8: ADD', () => {
  it('a unit sent, call by call: the unit got, its menu, going on patrol, the cursor menu, EXIT, a new round', () => {
    const su = setup({ screen: true, side: 1 }, (st) => {
      setStatus(st, 2, 1);
      unit(st, 60, { slot: 3, at: [27, 20], owner: 1, nation: 2, ordinal: 4, race: 5, troops: 300, quality: 3, item: 2, fatigue: 6, op: 9, icon: 7 });
    });
    const r = run(su, [SP, SP, SP, SP, SP, RIGHT, SP, ...EXIT_KEYS]);
    expect(r.next).toBe(5);
    expect(json(r.waits)).toEqual([
      MENU(0), CURSOR(27, 20), MENU(1), MENU(0), CURSOR(27, 20), MENU(1), MENU(2),
      MENU(0), MENU(1), MENU(2), MENU(3),
    ]);
    const name = { nation: 2, ordinal: 4, race: 5 };
    expect(after(su.log, [...cursorItems(1)])).toEqual([
      ...mapScreen(27, 20),
      ...unitGot(name, { troops: 300, quality: 3, item: 2, fatigue: 6 }),
      ...items(2, 0, unitItem), ...bottomLine(27, 20),
      ['removeUnit', 1, 3],
      ['poke', 235, 3], ['poke', 8, 27], ['poke', 9, 20], ['poke', 251, 1], ['map.changedSquare', 27, 20],
      ...prompt(1, bottomLine(27, 20)), ...blank(23, 23), ...cursorItems(1), ...cursorItems(2),
      ['home'], ['call', 3528], ...humanFrame(1),
      ['inverse'], ['vtab', 6], ['htab', 3], ...unitName(name), ['normal'],
      ...mainMenu(0), ...redraw(mainItem, 0, 1), ...redraw(mainItem, 1, 2), ...redraw(mainItem, 2, 3),
      ...endCalls(false),
    ]);
    expect(su.st.peek(arr(2, 60))).toBe(128 + 9);
    expect(su.st.peek(arr(9, 60))).toBe(7);
    expect(su.st.peek(arr(7, 60))).toBe(255);
    expect(su.st.peek(SL + 180 + 3)).toBe(255);
    expect(su.st.peek(entryOf(1, 3))).toBe(255);
    expect(su.st.peek(NA + 4)).toBe(60);
  });

  it('the unit\'s menu: → to EXIT and back redraws its items; EXIT goes back to the cursor, the map not drawn again', () => {
    const su = setup({ screen: true, side: 1 }, (st) => unit(st, 60, { slot: 3, at: [27, 20], owner: 1, nation: 2 }));
    const r = run(su, [SP, SP, SP, RIGHT, LEFT, KEY_K, KEY_A, SP]);
    expect(json(r.waits).slice(3)).toEqual([MENU(0), MENU(1), MENU(0), MENU(1), MENU(1), CURSOR(27, 20)]);
    expect(after(su.log, [...items(2, 0, unitItem), ...bottomLine(27, 20)])).toEqual([
      ...redraw(unitItem, 0, 1), ...redraw(unitItem, 1, 0), ...redraw(unitItem, 0, 1),
      ...prompt(1, bottomLine(27, 20)),
    ]);
    expect(su.st.peek(arr(2, 60))).toBe(0);
  });

  it('UNIT INELIGIBLE!!: a fleet, a unit carrying or carried, a nation above 24; the menu again', () => {
    const cases: UnitFields[] = [{ type: 2 }, { carrying: 1 }, { nation: 25 }, { nation: 26 }];
    for (const f of cases) {
      const su = setup({ screen: true, side: 1 }, (st) => unit(st, 60, { slot: 3, at: [27, 20], owner: 1, nation: 2, ...f }));
      const r = run(su, [SP, SP, SP, SP]);
      expect(json(r.waits).at(-1)).toEqual(MENU(0));
      expect(after(su.log, [...items(2, 0, unitItem), ...bottomLine(27, 20)])).toEqual([
        ...blank(23, 23), ['inverse'], ['vtab', 23], ['htab', 1], ['print', 'UNIT INELIGIBLE!!'], ['delay', 3000, 'compiled'], ['normal'],
        ...blank(23, 23), ...items(2, 0, unitItem), ...bottomLine(27, 20),
      ]);
      expect(su.st.peek(arr(2, 60)) & 0x80).toBe(0);
    }
  });

  it('every other type may go: infantry to wizards but the fleet, with a nation of 0 to 24, on any OP and moved', () => {
    for (const type of [0, 1, 3, 4, 5, 6, 7, 8, 9]) {
      const su = setup({ side: 1 }, (st) => unit(st, 60, { slot: 3, at: [27, 20], owner: 1, nation: 24, type, moved: true, op: 63 }));
      run(su, [SP, SP, SP, SP]);
      expect(su.st.peek(arr(2, 60))).toBe(128 + 63);
    }
    const zero = setup({ side: 1 }, (st) => unit(st, 60, { slot: 3, at: [27, 20], owner: 1, nation: 0 }));
    run(zero, [SP, SP, SP, SP]);
    expect(zero.st.peek(arr(2, 60))).toBe(128);
  });

  it('the 10th unit sent; the 11th refused with MAX 10, the cursor menu again', () => {
    const su = setup({ screen: true, side: 1 }, (st) => {
      setStatus(st, 2, 1);
      for (let i = 0; i < 9; i++) unit(st, 100 + i, { patrol: true, nation: 2 });
      unit(st, 60, { slot: 0, at: [27, 20], owner: 1, nation: 2 });
      unit(st, 61, { slot: 1, at: [27, 20], owner: 1, nation: 2 });
    });
    const r = run(su, [SP, SP, SP, SP, SP, SP, SP, SP]);
    expect(json(r.waits)).toEqual([
      MENU(0), CURSOR(27, 20), MENU(1), IN_SQUARE(0), MENU(0),
      CURSOR(27, 20), MENU(1), MENU(0), CURSOR(27, 20),
    ]);
    expect(su.st.peek(arr(2, 60))).toBe(128);
    expect(su.st.peek(arr(2, 61))).toBe(0);
    expect(of(su, 'remove')).toEqual([['remove', 1, 0]]);
    const tail = su.log.slice(-(1 + max10().length + prompt(1, bottomLine(27, 20)).length));
    expect(tail).toEqual([['call', 3549], ...max10(), ...prompt(1, bottomLine(27, 20))]);
  });

  it('then EXIT: a new round with the 10 listed, ADD refused there', () => {
    const su = setup({ side: 1 }, (st) => {
      setStatus(st, 2, 1);
      for (let i = 0; i < 9; i++) unit(st, 100 + i, { patrol: true, nation: 2 });
      unit(st, 60, { slot: 0, at: [27, 20], owner: 1, nation: 2 });
    });
    const r = run(su, [SP, SP, SP, SP, SP, RIGHT, SP, SP]);
    expect(json(r.waits).slice(-2)).toEqual([MENU(0), MENU(1)]);
    expect(su.st.peek(NA + 4 + 9)).toBe(108);
    expect(su.st.peek(NA + 4 + 0)).toBe(60);
  });

  it('a leader got and sent: its name, its figures and its status byte', () => {
    const su = setup({ screen: true, side: 1 }, (st) => {
      unit(st, 230, { slot: 3, at: [27, 20], owner: 1, nation: 2, type: 7, quality: 5, item: 3, fatigue: 2 });
      st.poke(TU + 384 + 230 - 219, 30);
      st.poke(TU + 508 + 230 - 219, 31);
    });
    run(su, [SP, SP, SP, SP]);
    expect(su.st.peek(TU + 508 + 11)).toBe(71);
    expect(has(su.log, unitGot({ nation: 2, type: 7, leader: 30 }, { quality: 5, item: 3, fatigue: 2 }))).toBe(true);
  });
});

describe('the unit\'s name and figures', () => {
  function shown(f: UnitFields & { leader?: number }) {
    const su = setup({ screen: true, side: 1 }, (st) => {
      unit(st, 230, { slot: 3, at: [27, 20], owner: 1, ...f });
      st.poke(TU + 384 + 230 - 219, f.leader ?? 0);
    });
    run(su, [SP, SP, SP]);
    return after(su.log, mapScreen(27, 20).concat()).length ? after(after(su.log, cursorItems(1)), mapScreen(27, 20)) : [];
  }

  it('each type\'s figures: troops for types below 6 and 8; quality for below 3, 7, 8; item below 2 and above 6; fatigue but 6 and 9', () => {
    for (let type = 0; type <= 9; type++) {
      const f = { type, troops: 260, quality: 4, item: 5, fatigue: 3, ordinal: 2, race: 21, nation: 1 };
      const got = shown(f);
      const want = [...unitGot({ type, nation: 1, ordinal: 2, race: 21 }, f), ['inverse'], ['vtab', 23]];
      expect(got.slice(0, want.length)).toEqual(want);
    }
  });

  it('nation 27 no name; race 22 or more none; a leader\'s name only above 101 and not 104', () => {
    expect(shown({ nation: 27, race: 22 }).slice(0, unitGot({}, {}).length)).toEqual(unitGot({ nation: 27, race: 22 }, {}));
    const notLeader = shown({ nation: 3, leader: 30 });
    expect(notLeader.slice(0, unitGot({ nation: 3 }, {}).length)).toEqual(unitGot({ nation: 3 }, {}));
    for (const leader of [24, 25, 27, 30]) {
      const got = shown({ type: 7, nation: 3, leader });
      expect(got.slice(0, unitGot({ type: 7, nation: 3, leader }, {}).length)).toEqual(unitGot({ type: 7, nation: 3, leader }, {}));
    }
  });

  it('the fields: troops with bit 8, the quality and item from U1, fatigue and ordinal from U5, race U4 mod 32', () => {
    const got = shown({ troops: 511, quality: 8, item: 7, fatigue: 24, ordinal: 9, race: 32 + 3, nation: 4 });
    expect(got.slice(0, unitGot({ nation: 4, ordinal: 9, race: 3 }, {}).length))
      .toEqual(unitGot({ nation: 4, ordinal: 9, race: 3 }, { troops: 511, quality: 8, item: 7, fatigue: 24 }));
  });
});

// =================================================================================================

describe('Part 14: MAP', () => {
  it('Whitestone\'s MAP at (27, 21), call by call: a unit got, the space wait, the cursor menu again', () => {
    const su = setup({ screen: true, side: 1 }, (st) => unit(st, 60, { slot: 3, at: [27, 21], owner: 1, nation: 2, ordinal: 1 }));
    const r = run(su, [RIGHT, RIGHT, SP, SP, SP, KEY_A, SP, SP, RIGHT, SP]);
    expect(json(r.waits).slice(3)).toEqual([
      CURSOR(27, 21), MENU(1), UNIT_SHOWN, UNIT_SHOWN, CURSOR(27, 21), MENU(1), MENU(2), MENU(0),
    ]);
    expect(after(su.log, [...mainMenu(0), ...redraw(mainItem, 0, 1), ...redraw(mainItem, 1, 2)])).toEqual([
      ['home'], ['call', 3528], ...mapScreen(27, 21),
      ...prompt(1, bottomLine(27, 21)), ...blank(23, 23), ...cursorItems(1),
      ['call', 3549], ...blank(21, 23), ...unitGot({ nation: 2, ordinal: 1 }, {}),
      ['vtab', 23], ['htab', 1], ['print', 'PRESS <SPACE> TO EXIT'], ...bottomLine(27, 21),
      ...prompt(1, bottomLine(27, 21)), ...blank(23, 23), ...cursorItems(1), ...cursorItems(2),
      ['home'], ['call', 3528], ...humanFrame(1), ...mainMenu(0),
    ]);
    expect(su.st.peek(arr(2, 60))).toBe(0);
  });

  it('the Highlord\'s MAP starts at (41, 21)', () => {
    const su = setup({ side: 0 });
    expect(json(run(su, [RIGHT, RIGHT, SP]).waits).at(-1)).toEqual(CURSOR(41, 21));
  });

  it('a unit picked from several: the map drawn again before it', () => {
    const su = setup({ screen: true, side: 1 }, (st) => {
      unit(st, 60, { slot: 3, at: [27, 21], owner: 1, nation: 2 });
      unit(st, 61, { slot: 4, at: [27, 21], owner: 1, nation: 3 });
    });
    const r = run(su, [RIGHT, RIGHT, SP, SP, SP, DOWN, SP]);
    expect(json(r.waits).at(-1)).toEqual(UNIT_SHOWN);
    expect(su.st.peek(UN)).toBe(4);
    expect(su.log.slice(-(1 + mapScreen(27, 21).length + blank(21, 23).length + unitGot({ nation: 3 }, {}).length + 3 + bottomLine(27, 21).length)))
      .toEqual([['call', 3549], ...mapScreen(27, 21), ...blank(21, 23), ...unitGot({ nation: 3 }, {}),
        ['vtab', 23], ['htab', 1], ['print', 'PRESS <SPACE> TO EXIT'], ...bottomLine(27, 21)]);
  });

  it('changes nothing in the state block but the listing\'s bytes, UN and $FCA7', () => {
    const su = setup({ side: 1 }, (st) => {
      unit(st, 60, { slot: 3, at: [27, 21], owner: 1, nation: 2 });
      unit(st, 61, { slot: 4, at: [27, 21], owner: 1, nation: 3 });
    });
    const before = su.st.bytes.slice();
    run(su, [RIGHT, RIGHT, SP, SP, SP, DOWN, SP, SP, RIGHT, SP]);
    const changed: number[] = [];
    for (let i = 0; i < before.length; i++) if (before[i] !== su.st.bytes[i]) changed.push(0xd000 + i);
    expect(changed).toEqual([UN, UN + 1, 0xfca7].sort((a, b) => a - b));
  });
});

// =================================================================================================

/** Whitestone's unit 50 on patrol, nation 5 (allied), its square to be (27, 20). */
function recallSetup(o: SetupOpts, terrain: number, country: number, more?: (st: StateBlock) => void) {
  return setup({ side: 1, ...o }, (st) => {
    setStatus(st, 5, 1);
    unit(st, 50, { patrol: true, nation: 5, op: 12, icon: 6, ordinal: 3 });
    terrainAt(st, 27, 20, terrain);
    countryColumn(st, 27, [[country, 30]]);
    more?.(st);
  });
}
/** REMOVE (one unit: the recall at once), the cursor, REMOVE in the recall menu. */
const RECALL = [RIGHT, SP, SP, SP];

describe('Part 10 and 11: REMOVE and the recall', () => {
  it('a recall placed, call by call: the map, the prompt, the menu, the placing, a new round', () => {
    const su = recallSetup({ screen: true }, 18, 5);
    const r = run(su, [...RECALL, ...EXIT_KEYS]);
    expect(r.next).toBe(5);
    expect(json(r.waits)).toEqual([MENU(0), MENU(1), CURSOR(27, 20), MENU(1), MENU(0), MENU(1), MENU(2), MENU(3)]);
    const name = { nation: 5, ordinal: 3 };
    expect(after(su.log, redraw(mainItem, 0, 1))).toEqual([
      ['home'], ['call', 3528], ...mapScreen(27, 20),
      ...prompt(1, bottomLine(27, 20, 18, 5)), ['vtab', 21], ['htab', 1], ...unitName(name),
      ['call', 3549], ...items(3, 1, recallItem),
      ['placeUnit', 1, 0, 27, 20],
      ['poke', 8, 27], ['poke', 9, 20], ['poke', 251, 1], ['poke', 235, 0], ['map.changedSquare'], ['call', 3531],
      ['home'], ['call', 3528], ...humanFrame(1), ...mainMenu(0),
      ...redraw(mainItem, 0, 1), ...redraw(mainItem, 1, 2), ...redraw(mainItem, 2, 3),
      ...endCalls(false),
    ]);
    expect(su.st.peek(arr(2, 50))).toBe(0);
    expect(su.st.peek(arr(7, 50))).toBe(0);
    expect(su.st.peek(arr(9, 50))).toBe(63);
    expect(su.st.peek(SL + 180)).toBe(50);
    expect([0, 1, 2].map((i) => su.st.peek(entryOf(1, 0) + i))).toEqual([27, 20, 6 + 64 + 17]);
    expect(su.st.peek(MAP + 70 * 20 + 27) & 0x80).toBe(0x80);
  });

  it('the Highlord\'s recall starts at (41, 21), its icon + 64', () => {
    const su = setup({ side: 0 }, (st) => {
      setStatus(st, 5, 0);
      unit(st, 50, { patrol: true, nation: 5, icon: 6 });
      terrainAt(st, 41, 21, 16);
      countryColumn(st, 41, [[5, 30]]);
    });
    const r = run(su, RECALL);
    expect(json(r.waits)[2]).toEqual(CURSOR(41, 21));
    expect(su.st.peek(arr(2, 50))).toBe(0);
    expect(su.st.peek(entryOf(0, 0) + 2)).toBe(6 + 64);
  });

  it('the recall menu: arrows redraw; CURSOR the cursor again with the prompt; EXIT a new round, the unit still out', () => {
    const su = recallSetup({ screen: true }, 18, 5);
    const r = run(su, [RIGHT, SP, SP, LEFT, SP, SP, RIGHT, KEY_A, SP]);
    expect(json(r.waits).slice(2)).toEqual([CURSOR(27, 20), MENU(1), MENU(0), CURSOR(27, 20), MENU(1), MENU(2), MENU(2), MENU(0)]);
    expect(after(su.log, [['call', 3549], ...items(3, 1, recallItem)])).toEqual([
      ...redraw(recallItem, 1, 0),
      ...prompt(1, bottomLine(27, 20, 18, 5)), ['vtab', 21], ['htab', 1], ...unitName({ nation: 5, ordinal: 3 }),
      ['call', 3549], ...items(3, 1, recallItem), ...redraw(recallItem, 1, 2),
      ['home'], ['call', 3528], ...humanFrame(1),
      ['inverse'], ['vtab', 6], ['htab', 3], ...unitName({ nation: 5, ordinal: 3 }), ['normal'],
      ...mainMenu(0),
    ]);
    expect(su.st.peek(arr(2, 50))).toBe(128 + 12);
  });

  it('the terrain: a port city (9), a tower, a dwarven fort, a fortress (14 to 16), a fortified city (18)', () => {
    for (let terrain = 0; terrain <= 25; terrain++) {
      const su = recallSetup({}, terrain, 5);
      run(su, RECALL);
      const ok = [9, 14, 15, 16, 18].includes(terrain);
      expect(su.st.peek(arr(2, 50)), `terrain ${terrain}`).toBe(ok ? 0 : 128 + 12);
    }
  });

  it('the terrain is TU + 94 + the tile code, bit 7 cleared', () => {
    const su = recallSetup({}, 3, 5, (st) => {
      st.poke(MAP + 70 * 20 + 27, 0x80 | 40);
      st.poke(TU + 94 + 40, 15);
      st.poke(TU + 94 + 40 + 128 - 128, 15);
    });
    run(su, RECALL);
    expect(su.st.peek(arr(2, 50))).toBe(0);
  });

  it('the country must be the unit\'s nation; country 27 (none) is never one', () => {
    const wrong = recallSetup({ screen: true, delay: 3 }, 18, 6);
    const r = run(wrong, RECALL);
    expect(wrong.st.peek(arr(2, 50))).toBe(128 + 12);
    expect(json(r.waits).at(-1)).toEqual(MENU(0));
    expect(after(wrong.log, items(3, 1, recallItem))).toEqual([
      ['vtab', 23], ['htab', 1], ['inverse'], ['print', 'CANNOT PUT UNIT IN SQUARE'], ['delay', 3000, 'compiled'], ['normal'],
      ['call', 3549], ...items(3, 0, recallItem),
    ]);
    const none = recallSetup({}, 18, 30);
    run(none, RECALL);
    expect(none.st.peek(arr(2, 50))).toBe(128 + 12);
  });

  it('the refusal\'s pause is 1000 × UN+30; a refused terrain the same', () => {
    const su = recallSetup({ screen: true, delay: 9 }, 17, 5);
    run(su, RECALL);
    expect(has(su.log, [['print', 'CANNOT PUT UNIT IN SQUARE'], ['delay', 9000, 'compiled']])).toBe(true);
  });

  it('an enemy square: the menu again with CURSOR inverse, nothing said, no call 3549', () => {
    const su = recallSetup({ screen: true }, 18, 5, (st) => unit(st, 70, { slot: 0, at: [27, 20], owner: 0 }));
    const r = run(su, RECALL);
    expect(json(r.waits).at(-1)).toEqual(MENU(0));
    expect(after(su.log, items(3, 1, recallItem))).toEqual(items(3, 0, recallItem));
    expect(su.st.peek(arr(2, 50))).toBe(128 + 12);
  });

  it('after a refusal the menu goes on: CURSOR moves the cursor, REMOVE tries the new square', () => {
    const su = recallSetup({}, 18, 5, (st) => {
      terrainAt(st, 27, 20, 3);
      terrainAt(st, 28, 20, 9);
      countryColumn(st, 28, [[5, 30]]);
    });
    const r = run(su, [...RECALL, SP, RIGHT, SP, SP]);
    expect(json(r.waits).slice(4)).toEqual([MENU(0), CURSOR(27, 20), CURSOR(28, 20), MENU(1), MENU(0)]);
    expect(su.st.peek(arr(2, 50))).toBe(0);
    expect(su.st.peek(entryOf(1, 0))).toBe(28);
  });

  it('a recall with nowhere to go: every square refused, EXIT leaves the unit on patrol, a new round lists it', () => {
    const su = recallSetup({}, 0, 5, (st) => {
      terrainAt(st, 28, 20, 18);
      countryColumn(st, 28, [[6, 30]]);
    });
    const r = run(su, [...RECALL, SP, RIGHT, SP, SP, RIGHT, RIGHT, SP]);
    expect(json(r.waits).slice(-3)).toEqual([MENU(1), MENU(2), MENU(0)]);
    expect(su.st.peek(arr(2, 50))).toBe(128 + 12);
    expect(su.st.peek(NA + 4)).toBe(50);
  });

  it('several on patrol: UNITS ON SUBVERSION, ↓ ↑ wrapping over count, the lines redrawn; the unit chosen is recalled', () => {
    const su = setup({ screen: true, side: 1 }, (st) => {
      setStatus(st, 5, 1);
      unit(st, 50, { patrol: true, nation: 5, ordinal: 1 });
      unit(st, 51, { patrol: true, nation: 5, ordinal: 2 });
      unit(st, 52, { patrol: true, nation: 5, ordinal: 3 });
      terrainAt(st, 27, 20, 18);
      countryColumn(st, 27, [[5, 30]]);
    });
    const r = run(su, [RIGHT, SP, DOWN, KEY_M, KEY_M, UP, KEY_I, RIGHT, KEY_A, SP, SP, SP]);
    expect(json(r.waits).slice(2, 10)).toEqual([
      ON_PATROL(0), ON_PATROL(1), ON_PATROL(2), ON_PATROL(0), ON_PATROL(2), ON_PATROL(1), ON_PATROL(1), ON_PATROL(1),
    ]);
    expect(su.st.peek(arr(2, 51))).toBe(0);
    expect(su.st.peek(arr(2, 50))).toBe(128);
    const line = (i: number): Call[] => [['vtab', 6 + i], ['htab', 3], ...unitName({ nation: 5, ordinal: i + 1 })];
    expect(after(su.log, redraw(mainItem, 0, 1)).slice(0, 200)).toEqual(expect.anything());
    expect(has(su.log, [
      ...redraw(mainItem, 0, 1), ...prompt(1),
      ...line(0), ['inverse'], ...line(1), ['normal'],
      ...line(1), ['inverse'], ...line(2), ['normal'],
      ...line(2), ['inverse'], ...line(0), ['normal'],
      ...line(0), ['inverse'], ...line(2), ['normal'],
      ...line(2), ['inverse'], ...line(1), ['normal'],
      ['home'], ['call', 3528], ...mapScreen(27, 20),
    ])).toBe(true);
  });

  it('the recalled unit is the one in NA + 4 + selected', () => {
    const su = setup({ side: 1 }, (st) => {
      setStatus(st, 5, 1);
      unit(st, 50, { patrol: true, nation: 5 });
      unit(st, 51, { patrol: true, nation: 5 });
      terrainAt(st, 27, 20, 18);
      countryColumn(st, 27, [[5, 30]]);
    });
    run(su, [RIGHT, SP, UP, SP, SP, SP]);
    expect(su.st.peek(arr(2, 51))).toBe(0);
    expect(su.st.peek(arr(2, 50))).toBe(128);
  });
});

// =================================================================================================

describe('Part 12: the stacking count', () => {
  /** A recall of unit 50 (type `type`) to (27, 20), of `terrain`, holding Whitestone's units of `types`. */
  function stack(type: number, terrain: number, types: number[]) {
    const su = recallSetup({}, terrain, 5, (st) => {
      st.poke(arr(6, 50), 3 * type);
      types.forEach((t, i) => unit(st, 60 + i, { slot: 10 + i, at: [27, 20], owner: 1, type: t }));
    });
    run(su, RECALL);
    return su.st.peek(arr(2, 50)) === 0;
  }

  it('big units (infantry, cavalry, Draconians): at most 2 with the unit, 3 in a city (9 or 18)', () => {
    expect(stack(0, 16, [1])).toBe(true);
    expect(stack(0, 16, [1, 8])).toBe(false);
    expect(stack(8, 16, [5, 7, 9, 6, 2])).toBe(true);
    expect(stack(1, 18, [0, 8])).toBe(true);
    expect(stack(1, 18, [0, 8, 0])).toBe(false);
    expect(stack(1, 9, [0, 8])).toBe(true);
    expect(stack(1, 9, [0, 8, 1])).toBe(false);
    expect(stack(1, 14, [0, 8])).toBe(false);
    expect(stack(7, 16, [0, 0])).toBe(true);
    expect(stack(7, 16, [0, 0, 0])).toBe(false);
  });

  it('fliers (pegasi, griffons, dragons): at most 2 with the unit, cities or not', () => {
    expect(stack(3, 16, [4])).toBe(true);
    expect(stack(3, 16, [4, 5])).toBe(false);
    expect(stack(5, 18, [3, 4])).toBe(false);
    expect(stack(0, 18, [3, 4, 5])).toBe(false);
    expect(stack(2, 16, [3, 4])).toBe(true);
    expect(stack(6, 16, [3, 4])).toBe(true);
  });

  /**
   * A recall of unit 50 (type `type`) to (27, 20), a fortress, holding Whitestone's units of `types`,
   * with the fix settings given; whether it was placed, and the fix ids `fixed` looked up.
   */
  function stackFixed(type: number, types: number[], fx: { fixes?: FixSettings; originalBugs?: boolean }) {
    const su = recallSetup({ screen: true }, 16, 5, (st) => {
      st.poke(arr(6, 50), 3 * type);
      types.forEach((t, i) => unit(st, 60 + i, { slot: 10 + i, at: [27, 20], owner: 1, type: t }));
    });
    const asked: string[] = [];
    const settings: FixSettings = fx.fixes ?? {};
    su.ctx.fixes = new Proxy(settings, {
      get(t, prop) {
        if (typeof prop === 'string') asked.push(prop);
        return Reflect.get(t, prop, t) as unknown;
      },
    });
    if (fx.originalBugs) su.ctx.originalBugs = true;
    run(su, RECALL);
    const placed = su.st.peek(arr(2, 50)) === 0;
    const refusedSaid = has(su.log, [['print', 'CANNOT PUT UNIT IN SQUARE']]);
    expect(refusedSaid).toBe(!placed);
    return { placed, asked };
  }
  // Count 2: a wizard (neither kind) with three infantry and three fliers: both limits broken.
  const BOTH = [0, 0, 0, 3, 4, 5];
  // Count 1: big units alone over their limit, and fliers alone over theirs.
  const BIG_ONLY = [0, 0, 0];
  const FLIERS_ONLY = [3, 4, 5];

  it('a count of 2 (both limits) asks stack-limits: refused with it on (the default), placed with it off', () => {
    const def = stackFixed(7, BOTH, {});
    expect(def.placed).toBe(false);
    expect(def.asked).toEqual(['stack-limits', 'rules']);
    expect(stackFixed(7, BOTH, { fixes: { 'stack-limits': true } }).placed).toBe(false);
    expect(stackFixed(7, BOTH, { fixes: { 'stack-limits': false } }).placed).toBe(true);
    expect(stackFixed(7, BOTH, { fixes: { rules: false } }).placed).toBe(true);
    expect(stackFixed(7, BOTH, { fixes: { rules: false, 'stack-limits': true } }).placed).toBe(false);
    expect(stackFixed(7, BOTH, { fixes: { core: false } }).placed).toBe(false);
    expect(stackFixed(7, BOTH, { originalBugs: true }).placed).toBe(true);
  });

  it('a count of 1 is refused with stack-limits on or off, and the fix is not asked', () => {
    for (const types of [BIG_ONLY, FLIERS_ONLY]) {
      for (const fixes of [{}, { 'stack-limits': true }, { 'stack-limits': false }, { rules: false }] as FixSettings[]) {
        const r = stackFixed(7, types, { fixes });
        expect(r.placed).toBe(false);
        expect(r.asked).toEqual([]);
      }
      expect(stackFixed(7, types, { originalBugs: true }).placed).toBe(false);
    }
  });

  it('a count of 0 is placed with stack-limits on or off, and the fix is not asked', () => {
    for (const fixes of [{}, { 'stack-limits': false }] as FixSettings[]) {
      const r = stackFixed(7, [0, 0, 3, 4], { fixes });
      expect(r.placed).toBe(true);
      expect(r.asked).toEqual([]);
    }
  });

  it('the fix is asked only after the terrain and the country pass', () => {
    for (const [terrain, country] of [[17, 5], [16, 6]] as const) {
      const su = recallSetup({}, terrain, country, (st) => {
        st.poke(arr(6, 50), 3 * 7);
        BOTH.forEach((t, i) => unit(st, 60 + i, { slot: 10 + i, at: [27, 20], owner: 1, type: t }));
      });
      const asked: string[] = [];
      su.ctx.fixes = new Proxy<FixSettings>({ 'stack-limits': false }, {
        get(t, prop) {
          if (typeof prop === 'string') asked.push(prop);
          return Reflect.get(t, prop, t) as unknown;
        },
      });
      run(su, RECALL);
      expect(su.st.peek(arr(2, 50))).not.toBe(0);
      expect(asked).toEqual([]);
    }
  });

  it('the square\'s units are SL + 180 × side + UN + i: each counted once', () => {
    const su = recallSetup({}, 16, 5, (st) => {
      unit(st, 60, { slot: 10, at: [27, 20], owner: 1, type: 0 });
      unit(st, 61, { slot: 11, at: [27, 20], owner: 1, type: 3 });
      // The Highlord's own slots 10 and 11 hold big units: not counted.
      st.poke(SL + 10, 62);
      st.poke(SL + 11, 63);
      st.poke(arr(6, 62), 0);
      st.poke(arr(6, 63), 0);
    });
    run(su, RECALL);
    expect(su.st.peek(arr(2, 50))).toBe(0);
  });
});

describe('Part 12: the stray read of an empty square, in its four settings', () => {
  const PHANTOM = 0x8d42;

  function phantom(o: { strayRead?: boolean; usrRead?: boolean }, given: number, type = 0) {
    const reads: Call[] = [];
    const impacts: Call[] = [];
    const su = recallSetup(
      {
        ...(o.strayRead ? { strayRead: (a: number) => (reads.push(['stray', a]), given) } : {}),
        ...(o.usrRead ? { usrRead: (a: number) => (reads.push(['usr', a]), given) } : {}),
      },
      16,
      5,
      (st) => {
        st.poke(UN, 7);
        st.poke(arr(6, given), 3 * type + 1);
        st.poke(arr(6, 50), 0);
        st.poke(0xfca7, 39);
      },
    );
    su.ctx.strayImpact = (site, differs) => impacts.push([site, differs]);
    const before = su.st.bytes.slice();
    run(su, RECALL);
    const changed: number[] = [];
    for (let i = 0; i < before.length; i++) if (before[i] !== su.st.bytes[i]) changed.push(0xd000 + i);
    return { reads, impacts, changed, su };
  }

  /** The bytes a recall to (27, 20) changes: U2, U7, U9, the side list, the slot's entry and the map's flag, NA + 4. */
  const WRITES = [arr(2, 50), arr(7, 50), arr(9, 50), SL + 180, entryOf(1, 0), entryOf(1, 0) + 1, entryOf(1, 0) + 2, MAP + 70 * 20 + 27, NA + 4]
    .sort((a, b) => a - b);

  it('strayRead given, usrRead absent: one pass, strayRead($8D42 + slot); strayImpact false', () => {
    const r = phantom({ strayRead: true }, 40);
    expect(r.reads).toEqual([['stray', PHANTOM + 7]]);
    expect(r.impacts).toEqual([['K stacking', false]]);
    expect(r.changed).toEqual(WRITES);
  });

  it('both given: usrRead reads, strayRead is not called', () => {
    const r = phantom({ strayRead: true, usrRead: true }, 40);
    expect(r.reads).toEqual([['usr', PHANTOM + 7]]);
    expect(r.impacts).toEqual([['K stacking', false]]);
    expect(r.changed).toEqual(WRITES);
  });

  it('usrRead alone: no pass, no read, no strayImpact', () => {
    const r = phantom({ usrRead: true }, 40);
    expect(r.reads).toEqual([]);
    expect(r.impacts).toEqual([]);
    expect(r.changed).toEqual(WRITES);
  });

  it('neither: no pass, no read, no strayImpact', () => {
    const r = phantom({}, 40);
    expect(r.reads).toEqual([]);
    expect(r.impacts).toEqual([]);
    expect(r.changed).toEqual(WRITES);
  });

  it('the phantom\'s type counts (a big one, a flier, unit 255), and never changes the answer', () => {
    for (const [given, type] of [[40, 0], [41, 1], [42, 8], [43, 3], [44, 5], [255, 0], [0, 2]] as const) {
      const r = phantom({ strayRead: true }, given, type);
      expect(r.impacts).toEqual([['K stacking', false]]);
      expect(r.su.st.peek(arr(2, 50))).toBe(0);
    }
  });

  it('the slot is UN as an earlier listing left it; the unit\'s type is read back after the pass', () => {
    const r = phantom({ strayRead: true }, 40);
    expect(r.reads[0]).toEqual(['stray', PHANTOM + 7]);
    const su = recallSetup({ strayRead: () => 0 }, 16, 5, (st) => st.poke(UN, 200));
    const seen: number[] = [];
    su.ctx.strayRead = (a) => (seen.push(a), 0);
    run(su, RECALL);
    expect(seen).toEqual([PHANTOM + 200]);
  });

  it('with units listed no stray read, no strayImpact; a refused terrain or country makes no count', () => {
    const reads: number[] = [];
    const impacts: unknown[] = [];
    for (const [terrain, country, more] of [
      [16, 5, (st: StateBlock) => unit(st, 60, { slot: 10, at: [27, 20], owner: 1 })],
      [17, 5, undefined],
      [16, 6, undefined],
    ] as const) {
      const su = recallSetup({ strayRead: (a) => (reads.push(a), 0) }, terrain, country, more);
      su.ctx.strayImpact = (...a) => impacts.push(a);
      run(su, RECALL);
    }
    expect(reads).toEqual([]);
    expect(impacts).toEqual([]);
  });
});

// =================================================================================================

describe('Part 13: placing the unit', () => {
  it('the free slot is the first of the side\'s whose x is 255; y is not looked at', () => {
    const su = recallSetup({}, 18, 5, (st) => {
      for (let s = 0; s < 4; s++) st.poke(entryOf(1, s), 3);
      st.poke(entryOf(1, 4) + 1, 9);
    });
    run(su, RECALL);
    expect(su.st.peek(arr(7, 50))).toBe(4);
    expect(su.st.peek(SL + 180 + 4)).toBe(50);
    expect(of(su, 'place')).toEqual([['place', 1, 4, 27, 20]]);
  });

  it('Whitestone\'s slots run to 159, the Highlord\'s to 179', () => {
    const ws = recallSetup({}, 18, 5, (st) => {
      for (let s = 0; s < 159; s++) st.poke(entryOf(1, s), 3);
    });
    run(ws, RECALL);
    expect(ws.st.peek(arr(7, 50))).toBe(159);
    const hl = setup({ side: 0 }, (st) => {
      setStatus(st, 5, 0);
      unit(st, 50, { patrol: true, nation: 5, icon: 6 });
      terrainAt(st, 41, 21, 16);
      countryColumn(st, 41, [[5, 30]]);
      for (let s = 0; s < 179; s++) st.poke(entryOf(0, s), 3);
    });
    run(hl, RECALL);
    expect(hl.st.peek(arr(7, 50))).toBe(179);
  });

  it('no free slot: slot 0; the icon into the last slot\'s entry; placeUnit does nothing; SL and U7 for slot 0', () => {
    const su = recallSetup({ screen: true }, 18, 5, (st) => {
      for (let s = 0; s < 160; s++) {
        st.poke(entryOf(1, s), 3);
        st.poke(entryOf(1, s) + 1, 4);
      }
      st.poke(SL + 180, 77);
    });
    run(su, RECALL);
    expect(of(su, 'place')).toEqual([['place', 1, 0, 27, 20]]);
    expect(su.st.peek(entryOf(1, 159) + 2)).toBe(6 + 64 + 17);
    expect(su.st.peek(entryOf(1, 0))).toBe(3);
    expect(su.st.peek(SL + 180)).toBe(50);
    expect(su.st.peek(arr(7, 50))).toBe(0);
    expect(su.st.peek(arr(9, 50))).toBe(63);
    expect(has(su.log, [['poke', 8, 27], ['poke', 9, 20], ['poke', 251, 1], ['poke', 235, 0], ['map.changedSquare']])).toBe(true);
  });

  it('a square past maxX or maxY: no changedSquare', () => {
    for (const [maxX, maxY] of [[26, 47], [69, 19]] as const) {
      const su = recallSetup({ screen: true }, 18, 5);
      su.ctx.tables.maxX = maxX;
      su.ctx.tables.maxY = maxY;
      run(su, RECALL);
      expect(su.log.some((c) => c[0] === 'map.changedSquare')).toBe(false);
      expect(has(su.log, [['poke', 8, 27], ['poke', 9, 20], ['poke', 251, 1], ['poke', 235, 0]])).toBe(true);
    }
    const edge = recallSetup({ screen: true }, 18, 5);
    edge.ctx.tables.maxX = 27;
    edge.ctx.tables.maxY = 20;
    run(edge, RECALL);
    expect(edge.log.some((c) => c[0] === 'map.changedSquare')).toBe(true);
  });

  it('headless: the same state, no main memory', () => {
    const a = recallSetup({ screen: true }, 18, 5);
    const b = recallSetup({}, 18, 5);
    const ra = run(a, [...RECALL, ...EXIT_KEYS]);
    const rb = run(b, [...RECALL, ...EXIT_KEYS]);
    expect(json(rb.waits)).toEqual(json(ra.waits));
    expect(b.st.bytes).toEqual(a.st.bytes);
  });
});

// =================================================================================================

describe('the waits, the draws, headless and comparison mode', () => {
  const FLOW = [SP, SP, SP, DOWN, SP, SP, SP, RIGHT, SP, RIGHT, RIGHT, SP, SP, SP, SP, SP, RIGHT, SP, RIGHT, SP, SP, SP, ...EXIT_KEYS];
  function flowSetup(o: SetupOpts) {
    return setup({ side: 1, ...o }, (st) => {
      setStatus(st, 2, 1);
      unit(st, 60, { slot: 2, at: [27, 20], owner: 1, nation: 2 });
      unit(st, 61, { slot: 5, at: [27, 20], owner: 1, nation: 2 });
      unit(st, 62, { slot: 6, at: [27, 21], owner: 1, nation: 2 });
      terrainAt(st, 27, 20, 18);
      countryColumn(st, 27, [[2, 30]]);
    });
  }

  it('no wait has a side; one poll before each yield; headless the same waits and state', () => {
    const a = flowSetup({ screen: true });
    const b = flowSetup({});
    const ra = run(a, FLOW);
    const rb = run(b, FLOW);
    expect(ra.next).toBe(5);
    expect(json(rb.waits)).toEqual(json(ra.waits));
    for (const w of ra.waits) expect('side' in w).toBe(false);
    expect(of(a, 'poll')).toHaveLength(ra.waits.length);
    expect(of(b, 'poll')).toHaveLength(rb.waits.length);
    expect(a.draws()).toBe(0);
    expect(b.st.bytes).toEqual(a.st.bytes);
    expect(new Set(ra.waits.map((w) => w.kind))).toEqual(new Set(['menu', 'cursor', 'space']));
  });

  it('in the classic game each poll is one draw, nothing else draws for a human', () => {
    const su = flowSetup({ pollsDraw: true });
    const r = run(su, FLOW);
    expect(su.draws()).toBe(r.waits.length);
  });

  it('headless writes no main memory and makes no screen action', () => {
    const su = flowSetup({});
    run(su, FLOW);
    expect(su.log.filter((c) => c[0] !== 'placeUnit' && c[0] !== 'removeUnit')).toEqual([]);
  });

  it('with a screen, main memory changes only through the screen\'s calls', () => {
    const su = flowSetup({ screen: true });
    const real = su.real!;
    const before = real.ram.slice();
    run(su, FLOW);
    expect(screenOnly(su.log).length).toBeGreaterThan(0);
    expect(real.ram).not.toEqual(before);
  });

  it('a turn past 30: a human\'s K is the same as on turn 8', () => {
    const a = flowSetup({ screen: true, turn: 8 });
    const ra = run(a, FLOW);
    const b = flowSetup({ screen: true, turn: 31 });
    const rb = run(b, FLOW);
    expect(json(rb.waits)).toEqual(json(ra.waits));
    expect(b.log).toEqual(a.log);
    const sa = a.st.bytes.slice();
    sa[TU - 0xd000] = 31;
    expect(b.st.bytes).toEqual(sa);
  });

  it('a turn past 30: the computer Highlord draws nothing and sends nothing', () => {
    const su = setup({ side: 0, computer: true, turn: 31, screen: true }, (st) => unit(st, 26, { slot: 0, at: [5, 5] }));
    const r = run(su);
    expect(r.next).toBe(5);
    expect(su.draws()).toBe(0);
    expect(su.st.peek(arr(2, 26))).toBe(0);
  });
});

// =================================================================================================

describe('more cases the doc pins', () => {
  it('quality is INT((U1 − 128 × H) ÷ 15) with H the troops\' bit 8', () => {
    for (const [quality, item] of [[2, 0], [1, 14]] as const) {
      const su = setup({ screen: true, side: 1 }, (st) => unit(st, 60, { slot: 3, at: [27, 20], owner: 1, troops: 300, quality, item }));
      run(su, [SP, SP, SP]);
      expect(has(su.log, figures({ troops: 300, quality, item }))).toBe(true);
    }
  });

  it('read patrol: the OP is the byte less bit 7, mod 64 (a unit with bit 7 on the map goes with its OP)', () => {
    const su = setup({ side: 1 }, (st) => {
      unit(st, 60, { slot: 3, at: [27, 20], owner: 1, nation: 2, op: 5, moved: true });
      st.poke(arr(2, 60), 128 + 64 + 5);
    });
    run(su, [SP, SP, SP, SP]);
    expect(su.st.peek(arr(2, 60))).toBe(128 + 5);
  });

  it('read nation: carrying is bit 7 (nation 0 carrying is ineligible; nation 31 not carrying is not carrying)', () => {
    const su = setup({ side: 1 }, (st) => unit(st, 60, { slot: 3, at: [27, 20], owner: 1, nation: 0, carrying: 1 }));
    run(su, [SP, SP, SP, SP]);
    expect(su.st.peek(arr(2, 60))).toBe(0);
    const c = setup({ side: 0, computer: true, turn: 1, rnd: [0] }, (st) => unit(st, 26, { slot: 0, at: [5, 5], nation: 31 }));
    run(c);
    expect(c.st.peek(arr(2, 26))).toBe(128);    // U3 = 127: bits 5 and 6 set, nation 31, bit 7 clear: not carrying.
    const d = setup({ side: 0, computer: true, turn: 1, rnd: [0] }, (st) => {
      unit(st, 26, { slot: 0, at: [5, 5] });
      st.poke(arr(3, 26), 127);
    });
    run(d);
    expect(d.st.peek(arr(2, 26))).toBe(128);
  });

  it('the list takes nation 24 and stops at unit 254 (not 255, whose U2 is unit 0\'s U3)', () => {
    const su = setup({ side: 1 }, (st) => {
      setStatus(st, 24, 1);
      setStatus(st, 2, 1);
      unit(st, 40, { patrol: true, nation: 24 });
      st.poke(arr(3, 0), 128 + 2);
      st.poke(arr(4, 0), 2);
    });
    run(su, EXIT_KEYS);
    expect(su.st.peek(NA + 4)).toBe(40);
    expect(su.st.peek(NA + 5)).toBe(0);
  });

  it('the country: a column of 39 has no 255 added, 38 neither', () => {
    for (const x of [38, 39]) {
      const su = setup({ screen: true, side: 1 }, (st) => {
        countryColumn(st, x, [[9, 30]]);
        st.poke(COUNTRY_DATA + 255 + st.peek(COUNTRY_INDEX + x), 31);
      });
      run(su, [RIGHT, RIGHT, SP, ...Array(x - 27).fill(RIGHT)]);
      expect(has(su.log, bottomLine(x, 21, 0, 9))).toBe(true);
    }
  });

  it('the cursor\'s test reads TU + 687 + d for x and TU + 695 + d for y', () => {
    const a = setup({ side: 1 });
    a.ctx.tables.maxX = 27;
    expect(json(run(a, [RIGHT, RIGHT, SP, UP]).waits).at(-1)).toEqual(CURSOR(27, 20));
    const b = setup({ side: 1 }, (st) => {
      for (let d = 1; d < 8; d++) st.poke(TU + 696 + d, 1);
    });
    const r = run(b, [RIGHT, RIGHT, SP, ...Array(21).fill(UP), 79]);
    expect(json(r.waits).at(-1)).toEqual(CURSOR(28, 0));
    const c = setup({ side: 1 });
    c.ctx.tables.maxY = 21;
    expect(json(run(c, [RIGHT, RIGHT, SP, LEFT]).waits).at(-1)).toEqual(CURSOR(26, 21));
  });

  it('↓ and ↑ never move a menu\'s item: the main menu, the cursor menu, the unit\'s menu, the recall menu', () => {
    const main = setup({ side: 1 });
    expect(json(run(main, [DOWN, KEY_M]).waits).map((w) => (w as { selected: number }).selected)).toEqual([0, 0, 0]);
    const cur = setup({ side: 1 });
    expect(json(run(cur, [SP, SP, LEFT, DOWN]).waits).at(-1)).toEqual(MENU(0));
    const um = setup({ side: 1 }, (st) => unit(st, 60, { slot: 3, at: [27, 20], owner: 1, nation: 2 }));
    expect(json(run(um, [SP, SP, SP, DOWN]).waits).at(-1)).toEqual(MENU(0));
    const rc = recallSetup({}, 18, 5);
    expect(json(run(rc, [RIGHT, SP, SP, LEFT, DOWN]).waits).at(-1)).toEqual(MENU(0));
  });

  it('the unit\'s menu ends at EXIT (1), the recall menu at EXIT (2)', () => {
    const um = setup({ side: 1 }, (st) => unit(st, 60, { slot: 3, at: [27, 20], owner: 1, nation: 2 }));
    const r = run(um, [SP, SP, SP, RIGHT, RIGHT, SP]);
    expect(json(r.waits).slice(-3)).toEqual([MENU(1), MENU(1), CURSOR(27, 20)]);
    expect(um.st.peek(arr(2, 60))).toBe(0);
    const rc = recallSetup({}, 18, 5);
    const r2 = run(rc, [RIGHT, SP, SP, RIGHT, RIGHT, SP]);
    expect(json(r2.waits).slice(-3)).toEqual([MENU(2), MENU(2), MENU(0)]);
    expect(rc.st.peek(arr(2, 50))).toBe(128 + 12);
  });

  it('CURSOR chosen with a unit of the side\'s in the square: the cursor again, no GET', () => {
    const su = setup({ side: 1 }, (st) => unit(st, 60, { slot: 3, at: [27, 20], owner: 1, nation: 2 }));
    const r = run(su, [SP, SP, LEFT, SP]);
    expect(json(r.waits).at(-1)).toEqual(CURSOR(27, 20));
    expect(of(su, 'list')).toEqual([]);
  });

  it('a GET of one unit takes pick 0, whatever an earlier pick was', () => {
    const su = setup({ side: 1 }, (st) => {
      unit(st, 60, { slot: 3, at: [27, 21], owner: 1, nation: 2 });
      unit(st, 61, { slot: 4, at: [27, 21], owner: 1, nation: 3 });
      unit(st, 62, { slot: 8, at: [28, 21], owner: 1, nation: 4 });
    });
    run(su, [RIGHT, RIGHT, SP, SP, SP, DOWN, SP, SP, RIGHT, SP, SP]);
    expect(su.st.peek(UN)).toBe(8);
  });

  it('↑ to the first line stays there (the square\'s units, the units on patrol)', () => {
    const sq = setup({ side: 1 }, (st) => {
      unit(st, 60, { slot: 2, at: [27, 20], owner: 1, nation: 2 });
      unit(st, 61, { slot: 5, at: [27, 20], owner: 1, nation: 3 });
    });
    expect(json(run(sq, [SP, SP, SP, DOWN, UP]).waits).at(-1)).toEqual(IN_SQUARE(0));
    const pa = setup({ side: 1 }, (st) => {
      setStatus(st, 5, 1);
      for (const u of [50, 51, 52]) unit(st, u, { patrol: true, nation: 5 });
    });
    const r = run(pa, [RIGHT, SP, DOWN, UP]);
    expect(json(r.waits).at(-1)).toEqual(ON_PATROL(0));
    expect(of(pa, 'poll')).toHaveLength(r.waits.length);
  });

  it('the recall reads the unit chosen afresh: its name and its nation, not the last listed', () => {
    const su = setup({ screen: true, side: 1 }, (st) => {
      setStatus(st, 5, 1);
      setStatus(st, 6, 1);
      unit(st, 50, { patrol: true, nation: 5, ordinal: 1 });
      unit(st, 51, { patrol: true, nation: 6, ordinal: 2 });
      terrainAt(st, 27, 20, 18);
      countryColumn(st, 27, [[5, 30]]);
    });
    run(su, [RIGHT, SP, SP, SP, SP]);
    expect(has(su.log, [['vtab', 21], ['htab', 1], ...unitName({ nation: 5, ordinal: 1 }), ['call', 3549]])).toBe(true);
    expect(su.st.peek(arr(2, 50))).toBe(0);
  });

  it('a new round starts with selected 0', () => {
    const su = setup({ side: 1 }, (st) => {
      setStatus(st, 5, 1);
      unit(st, 50, { patrol: true, nation: 5 });
      unit(st, 51, { patrol: true, nation: 5 });
    });
    const r = run(su, [RIGHT, SP, DOWN, SP, SP, RIGHT, SP, RIGHT, SP]);
    expect(json(r.waits).at(-1)).toEqual(ON_PATROL(0));
  });

  it('two sent from 8 listed: the 9th and the 10th both go (patrols + 1 each)', () => {
    const su = setup({ side: 1 }, (st) => {
      setStatus(st, 2, 1);
      for (let i = 0; i < 8; i++) unit(st, 100 + i, { patrol: true, nation: 2 });
      unit(st, 60, { slot: 0, at: [27, 20], owner: 1, nation: 2 });
      unit(st, 61, { slot: 1, at: [27, 20], owner: 1, nation: 2 });
    });
    run(su, [SP, SP, SP, SP, SP, SP, SP, SP, SP]);
    expect(su.st.peek(arr(2, 60))).toBe(128);
    expect(su.st.peek(arr(2, 61))).toBe(128);
  });

  it('the chance\'s divisor adds 25 per patrol: 0.37 × 55 stays, where 0.37 × 54 would go', () => {
    const su = setup({ side: 0, computer: true, turn: 3, rnd: [0, 0.37] }, (st) => {
      unit(st, 26, { slot: 0, at: [5, 5] });
      unit(st, 171, { slot: 1, at: [6, 5] });
    });
    run(su);
    expect(su.st.peek(arr(2, 171))).toBe(0);
    const b = setup({ side: 0, computer: true, turn: 3, rnd: [0, 0.3] }, (st) => {
      unit(st, 26, { slot: 0, at: [5, 5] });
      unit(st, 171, { slot: 1, at: [6, 5] });
    });
    run(b);
    expect(b.st.peek(arr(2, 171))).toBe(128);
  });

  it('the stacking count\'s types: fleets, citadels, leaders and wizards count as neither; Draconians big', () => {
    function stack(type: number, types: number[]) {
      const su = recallSetup({}, 16, 5, (st) => {
        st.poke(arr(6, 50), 3 * type);
        types.forEach((t, i) => unit(st, 60 + i, { slot: 10 + i, at: [27, 20], owner: 1, type: t }));
      });
      run(su, RECALL);
      return su.st.peek(arr(2, 50)) === 0;
    }
    expect(stack(2, [0, 0])).toBe(true);
    expect(stack(9, [0, 0])).toBe(true);
    expect(stack(8, [0, 0])).toBe(false);
    expect(stack(0, [2, 1])).toBe(true);
    expect(stack(3, [6, 4])).toBe(true);
    expect(stack(3, [2, 4])).toBe(true);
    expect(stack(3, [1, 4])).toBe(true);
    expect(stack(3, [7, 4])).toBe(true);
  });

  it('a human Highlord: ADD among several units, MAP, REMOVE, all by the Highlord\'s side list', () => {
    const su = setup({ screen: true, side: 0 }, (st) => {
      setStatus(st, 2, 0);
      unit(st, 60, { slot: 3, at: [41, 21], nation: 2, ordinal: 1 });
      unit(st, 61, { slot: 4, at: [41, 21], nation: 2, ordinal: 2 });
      st.poke(SL + 180 + 3, 90);
      st.poke(SL + 180 + 4, 91);
    });
    const r = run(su, [SP, SP, SP, DOWN, SP, SP, SP, RIGHT, SP, RIGHT, RIGHT, SP, SP, SP]);
    expect(su.st.peek(arr(2, 61))).toBe(128);
    expect(su.st.peek(arr(2, 60))).toBe(0);
    expect(su.st.peek(SL + 4)).toBe(255);
    expect(json(r.waits).at(-1)).toEqual(UNIT_SHOWN);
    expect(has(su.log, unitGot({ nation: 2, ordinal: 1 }, {}))).toBe(true);
  });

  it('headless: each path that has screen actions only runs the same, with the same waits', () => {
    const flows: [(st: StateBlock) => void, number[], StateOpts][] = [
      [(st) => {
        unit(st, 60, { slot: 2, at: [27, 20], owner: 1, nation: 2 });
        unit(st, 61, { slot: 5, at: [27, 20], owner: 1, nation: 3 });
      }, [SP, SP, SP, UP, SP, SP], { side: 1 }],
      [(st) => {
        setStatus(st, 2, 1);
        for (let i = 0; i < 10; i++) unit(st, 100 + i, { patrol: true, nation: 2 });
        unit(st, 60, { slot: 0, at: [27, 20], owner: 1, nation: 2 });
      }, [RIGHT, RIGHT, SP, SP, SP], { side: 1 }],
      [(st) => {
        setStatus(st, 2, 1);
        for (let i = 0; i < 9; i++) unit(st, 100 + i, { patrol: true, nation: 2 });
        unit(st, 60, { slot: 0, at: [27, 20], owner: 1, nation: 2 });
        unit(st, 61, { slot: 1, at: [27, 20], owner: 1, nation: 2 });
      }, [SP, SP, SP, SP, SP, SP, SP, SP, SP, SP, SP, SP], { side: 1 }],
      [(st) => unit(st, 60, { slot: 3, at: [27, 20], owner: 1, type: 2 }), [SP, SP, SP, SP, SP], { side: 1 }],
      [() => undefined, [RIGHT, SP, RIGHT, SP], { side: 1 }],
      [(st) => st.poke(TU + 333, 0), [], { side: 1 }],
    ];
    for (const [prep, keys, o] of flows) {
      const a = setup({ ...o, screen: true }, prep);
      const ra = run(a, keys);
      const b = setup(o, prep);
      const rb = run(b, keys);
      expect(json(rb.waits)).toEqual(json(ra.waits));
      expect(rb.next).toEqual(ra.next);
    }
  });
});
