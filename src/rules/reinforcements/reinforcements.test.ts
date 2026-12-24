// Module A, the reinforcements, checked against docs/rules/reinforcements.md: registration, the
// start (the DATA into NA, the screen) and the end; the DATA (the doc's table, and the disk's file
// when the originals are there); an arrival (the free slot, the icon, the owner, the placing, the
// troops scaled by the option with its FAC case, the side's total, the slot lists) and the unit's
// display with its wait or pause; the two searches (by the capitals, by Neraka); each arrival's
// part (the wizard, Soth, the citadel, the good dragons, the Draconian, the knights); the
// replacements, with their rolls, their FAC case and their rndKey calls; the items of the news
// events; headless runs; a turn past 30; the limits; and what A writes, byte by byte.

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FileSource, KeyWait, MapTablesApi, ScreenApi, SearchHit, SearchParams, ZocResult } from '../../engine/api';
import { fac } from '../../engine/applesoft/fac';
import { Module } from '../../engine/rules/context';
import type { ModuleContext } from '../../engine/rules/context';
import { MAP, MG, NA, SL, StateBlock, TU, UD, UN, WL2_WORDS } from '../../engine/state/block';
import { compiledData } from '../../original/compiled';
import { loadOriginalDisks } from '../../test-support/originals';
import { NEW_MODULES } from '../index';
import { mapRoutines } from '../map/routines';
import { runModule, testContext } from '../testing/context';
import { reinforcementPhase } from './reinforcements';

type Call = unknown[];

/** The map routines as they are, before any spy. */
const ORIGINAL = { ...mapRoutines };

afterEach(() => {
  vi.restoreAllMocks();
});

const SP = 32;
const KEY_A = 65;
const SMALL_A = 97;
const RETURN = 13;

// ---- A's file: the DATA in the compiled layout, from the doc's table ----------------------------

const CAPITALS: [number, number][] = [
  [39, 30], [21, 27], [56, 26], [3, 24], [18, 17], [26, 23], [47, 18], [44, 26], [65, 15], [30, 24],
  [58, 17], [66, 10], [41, 21], [46, 6], [13, 19], [25, 12], [23, 34], [39, 24], [48, 38], [27, 20],
  [25, 43], [24, 38], [34, 17], [28, 16], [41, 27],
];
const HL_ORDER = [12, 6, 7, 17, 0, 9, 22, 8, 11, 13, 24, 20, 21, 2, 15, 5, 18, 16, 23, 19, 14, 4, 1, 3];
const WS_ORDER = [14, 3, 1, 4, 19, 15, 23, 5, 16, 18, 21, 20, 2, 13, 24, 9, 8, 11, 0, 6, 7, 17, 22, 12];
const NUMBERS = [...CAPITALS.flat(), ...HL_ORDER, ...WS_ORDER];
const ITEMS = [...NUMBERS.map(String), 'MAR/APR', 'MAY/JUN', 'JUL/AUG', 'SEP/OCT', 'WINTER', 'SPACE', 'BUTTON', ''];

function aFile(items: string[] = ITEMS): Uint8Array {
  const text = items.join(',');
  const f = new Uint8Array(0x40 + text.length + 1 + 16);
  const ptr = 0x4000 + 0x40;
  f[0x15] = ptr & 0xff;
  f[0x16] = ptr >> 8;
  for (let i = 0; i < text.length; i++) f[0x40 + i] = text.charCodeAt(i) | 0x80;
  return f;
}
const A_FILE = aFile();

const disks = loadOriginalDisks();

// ---- The tables: the main map's, made up (the search and the zone are spied where they count) ---

function tables(): MapTablesApi {
  const t: MapTablesApi = {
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
  t.stepMajor[128] = 181;
  t.stepMinor[128] = 181;
  return t;
}

// ---- Units and the state ------------------------------------------------------------------------

const arr = (k: number, u: number) => MG + 255 * k + u;
const entryOf = (side: number, slot: number) => UD + 4 * (slot + 180 * side);
const setStatus = (st: StateBlock, n: number, status: number) => st.poke(TU + 607 + n, 50 * status);
const word = (st: StateBlock, a: number) => 256 * st.peek(a) + st.peek(a + 1);
const setWord = (st: StateBlock, a: number, v: number) => {
  st.poke(a, Math.floor(v / 256));
  st.poke(a + 1, v % 256);
};
/** The side's troop total of a type (Part 3, step 8). */
const totalAddr = (side: number, type: number) => TU + 46 + 2 * side + 4 * type;
/** The terrain under (x, y): tile code c there, and TU+94+c = terrain. */
function terrainAt(st: StateBlock, x: number, y: number, terrain: number, code = 40 + terrain): void {
  st.poke(MAP + 70 * y + x, (st.peek(MAP + 70 * y + x) & 0x80) | code);
  st.poke(TU + 94 + code, terrain);
}

interface UnitFields {
  troops?: number;
  item?: number;
  quality?: number;
  nation?: number;
  carrying?: number;
  race?: number;
  ordinal?: number;
  type?: number;
  owner?: number;
  slot?: number;
  icon?: number;
  at?: [number, number];
}

function unit(st: StateBlock, u: number, f: UnitFields): void {
  const troops = f.troops ?? 0;
  st.poke(arr(0, u), troops % 256);
  st.poke(arr(1, u), (f.item ?? 0) + 15 * (f.quality ?? 0) + 128 * Math.floor(troops / 256));
  st.poke(arr(3, u), (f.nation ?? 27) + 128 * (f.carrying ?? 0));
  st.poke(arr(4, u), f.race ?? 0);
  st.poke(arr(5, u), f.ordinal ?? 0);
  st.poke(arr(6, u), 3 * (f.type ?? 0) + (f.owner ?? 2));
  st.poke(arr(7, u), f.slot ?? 255);
  st.poke(arr(9, u), f.icon ?? 0);
  if (f.slot !== undefined && f.slot !== 255) {
    const owner = f.owner ?? 0;
    st.poke(SL + 180 * owner + f.slot, u);
    const [x, y] = f.at ?? [10, 10];
    st.poke(entryOf(owner, f.slot), x);
    st.poke(entryOf(owner, f.slot) + 1, y);
  }
}

/** A side's slot taken by a unit at (x, y) (only the position entry and the list). */
function occupy(st: StateBlock, side: number, slot: number, x: number, y: number, u = 254): void {
  st.poke(entryOf(side, slot), x);
  st.poke(entryOf(side, slot) + 1, y);
  st.poke(SL + 180 * side + slot, u);
}

/** WL2's words and the nation names in the state block (made up, 255-ended, high ASCII). */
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

/** The steps for directions 1-8 (N … NW), each plus 1, at TU+688 and TU+696. */
const DX = [0, 1, 1, 1, 0, -1, -1, -1];
const DY = [-1, -1, 0, 1, 1, 1, 0, -1];

function baseState(o: { turn?: number; side?: number; hl?: number; ws?: number; computer?: boolean }): StateBlock {
  const st = new StateBlock();
  st.poke(TU, o.turn ?? 8);
  st.poke(TU + 1, o.side ?? 0);
  st.poke(UN + 10, o.hl ?? 255);
  st.poke(UN + 11, o.ws ?? 255);
  if (o.computer) st.poke(UN + 20 + (o.side ?? 0), 1);
  for (let n = 0; n < 25; n++) setStatus(st, n, 2);
  for (let i = 0; i < 340; i++) st.poke(SL + i, 255);
  for (let s = 0; s < 360; s++) {
    st.poke(UD + 4 * s, 255);
    st.poke(UD + 4 * s + 1, 255);
  }
  for (let u = 0; u <= 254; u++) {
    st.poke(arr(7, u), 255);
    st.poke(arr(6, u), 2);
    st.poke(arr(3, u), 27);
  }
  // The knights' unit 200 arrived already (owner 0), unless a test brings them (knights()).
  st.poke(arr(6, 200), 0);
  for (let d = 0; d < 8; d++) {
    st.poke(TU + 688 + d, DX[d]! + 1);
    st.poke(TU + 696 + d, DY[d]! + 1);
  }
  st.poke(TU + 330, 3);
  st.poke(TU + 331, 3);
  st.poke(UN + 25, 2);
  st.poke(UN + 26, 2);
  writeWords(st);
  return st;
}

// ---- RND values ---------------------------------------------------------------------------------

/** x as an Applesoft number (a 32-bit mantissa), as every RND value is. */
function rep(x: number): number {
  if (x === 0) return 0;
  const ulp = 2 ** (Math.floor(Math.log2(x)) - 31);
  return Math.round(x / ulp) * ulp;
}
/** An RND value whose 100 × RND is about p (+0.25, clear of whole numbers). */
const R = (p: number) => rep((p + 0.25) / 100);
/** An RND value whose stored 100 × RND is exactly p. */
function exact(p: number): number {
  const v0 = rep(p / 100);
  const ulp = 2 ** (Math.floor(Math.log2(v0)) - 31);
  for (let k = 0; k <= 64; k++) {
    for (const v of [v0 + k * ulp, v0 - k * ulp]) if (fac(v).mul(100).st() === p) return v;
  }
  throw new Error(`no exact ${p}`);
}
/** An RND value giving INT(3 × RND) = k. */
const third = (k: number) => rep((k + 0.5) / 3);
/** No wizard: 100 × RND well above 20. */
const NO_WIZARD = R(90);

// ---- Setting up a start of A --------------------------------------------------------------------

interface SetupOpts {
  turn?: number;
  side?: number;
  hl?: number;
  ws?: number;
  computer?: boolean;
  screen?: boolean;
  /** Scripted RND values, in order; after them, `fill`. */
  rnd?: number[];
  fill?: number;
  /** Polls drawn as in the classic game (else recorded, as comparison mode's rndPoll). */
  pollsDraw?: boolean;
  keyed?: boolean;
  noFiles?: boolean;
  /** Check that main memory changes only inside the screen's calls. */
  watchRam?: boolean;
  /** The zone of control and the units found that the spies give (the map routines are always spied on). */
  zoc?: (side: number, x: number, y: number) => number;
  search?: (p: SearchParams) => SearchHit[];
}

/** The screen, every call logged (the map display's as 'map.<name>'). */
function logged(screen: ScreenApi, log: Call[], watch?: { ram: Uint8Array; direct: number[] }): ScreenApi {
  const check = () => {
    if (!watch) return;
    for (let i = 0; i < screen.ram.length; i++) if (screen.ram[i] !== watch.ram[i]) watch.direct.push(i);
  };
  const snap = () => {
    if (watch) watch.ram = screen.ram.slice();
  };
  const wrap = <T extends object>(target: T, prefix: string): T =>
    new Proxy(target, {
      get(t, prop) {
        if (prefix === '' && prop === 'map') return wrap(screen.map, 'map.');
        const v = Reflect.get(t, prop, t) as unknown;
        if (typeof v === 'function' && typeof prop === 'string') {
          return (...args: unknown[]) => {
            check();
            log.push([prefix + prop, ...args]);
            const r = (v as (...a: unknown[]) => unknown).apply(t, args);
            snap();
            return r;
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
  const { ctx, draws } = testContext({ state, screen: o.screen ?? false, seed: 5 });
  ctx.tables = tables();
  const watch = o.watchRam && ctx.screen ? { ram: ctx.screen.ram.slice(), direct: [] as number[] } : undefined;
  let real: ScreenApi | undefined;
  if (ctx.screen) {
    real = ctx.screen;
    ctx.screen = logged(real, log, watch);
  }
  if (!o.noFiles) {
    ctx.files = ((name: string) => {
      ev.push(['files', name]);
      if (name !== 'A') throw new Error(`no ${name}`);
      return A_FILE;
    }) as FileSource;
  }
  if (o.keyed) ctx.rndKey = (...k) => ev.push(['rndKey', ...k]);
  if (!o.pollsDraw) ctx.rndPoll = () => ev.push(['poll']);
  const script = [...(o.rnd ?? [])];
  const baseRnd = ctx.rnd;
  ctx.rnd = () => {
    baseRnd();
    const v = script.length ? script.shift()! : (o.fill ?? NO_WIZARD);
    ev.push(['rnd', v]);
    return v;
  };
  const zocCalls: Call[] = [];
  const searchCalls: SearchParams[] = [];
  vi.spyOn(mapRoutines, 'zoneOfControl').mockImplementation((s, t, side, x, y) => {
    zocCalls.push([side, x, y]);
    ev.push(['zoc', side, x, y]);
    const total = o.zoc ? o.zoc(side, x, y) : 0;
    return { directions: [0, 0, 0, 0, 0, 0, 0, 0], orthogonal: 0, diagonal: 0, total } as ZocResult;
  });
  vi.spyOn(mapRoutines, 'searchUnits').mockImplementation((s, t, p) => {
    searchCalls.push({ ...p });
    ev.push(['search', p.originSlot]);
    return o.search ? o.search(p) : [];
  });
  vi.spyOn(mapRoutines, 'unitsInSquare').mockImplementation((s, t, x, y) => {
    ev.push(['list', x, y]);
    return ORIGINAL.unitsInSquare(s, t, x, y);
  });
  vi.spyOn(mapRoutines, 'placeUnit').mockImplementation((s, t, side, slot, x, y) => {
    ev.push(['place', side, slot, x, y]);
    log.push(['placeUnit', side, slot, x, y]);
    ORIGINAL.placeUnit(s, t, side, slot, x, y);
  });
  return { ctx, st: state, log, ev, draws, real, watch, zocCalls, searchCalls };
}
type Setup = ReturnType<typeof setup>;

function run(su: Setup, keys: number[] = []) {
  return runModule(reinforcementPhase, su.ctx, keys);
}
const spaces = (n: number) => Array(n).fill(SP) as number[];
const of = (su: Setup, k: string) => su.ev.filter((e) => e[0] === k);
const draws = (su: Setup) => of(su, 'rnd').length;
const json = (w: KeyWait[]) => JSON.parse(JSON.stringify(w)) as unknown[];

const ARRIVAL: KeyWait = { kind: 'space', screen: 'arrival' };
const REPLACEMENTS: KeyWait = { kind: 'space', screen: 'replacements' };

// ---- The screen's pieces, as calls --------------------------------------------------------------

const wordCalls = (w: number): Call[] => [['poke', 0, w], ['poke', 44, 83], ['poke', 45, 222], ['call', 3537]];
const nationCalls = (n: number): Call[] => [['poke', 0, n], ['poke', 44, 47], ['poke', 45, 229], ['call', 3537]];
const pressLine = (row: number, key = 'SPACE'): Call[] => [['vtab', row], ['htab', 1], ['print', 'PRESS <'], ['print', key], ['print', '> TO EXIT']];
const blanked = (): Call[] => [22, 23, 24].flatMap((r) => [['vtab', r], ['htab', 1], ['print', ' '.repeat(39)]]);
const START: Call[] = [
  ['poke', 32, 0], ['poke', 33, 40], ['poke', 34, 0], ['poke', 35, 24],
  ['home'], ['call', 3528], ['home'], ['call', 3528],
  ['poke', 3225, 0], ['poke', 801, 0], ['poke', 798, 0], ['poke', 837, 255], ['poke', 843, 255],
];
const startCalls = (side: number): Call[] => [
  ...START,
  ['poke', 8, 41 - 17 * side], ['poke', 9, 21 - side], ['call', 3534],
  ['inverse'], ['vtab', 21], ['htab', 1], ['print', 'REINFORCEMENT PHASE'], ['cr'], ['normal'],
];
const END: Call[] = [['home'], ['call', 3528], ['poke', 9, 11]];

/** An arrival's own screen calls (Part 3, step 6), before its display. */
const arrivalCalls = (side: number, slot: number, x: number, y: number, onMap = true): Call[] => [
  ['placeUnit', side, slot, x, y],
  ['poke', 8, x], ['poke', 9, y], ['poke', 251, side], ['poke', 235, slot],
  ...(onMap ? [['map.changedSquare']] : []),
];
/** A unit's display up to its line (Part 3, "A unit's display", step 2). */
const displayHead = (x: number, y: number): Call[] => [
  ...blanked(), ['vtab', 22], ['htab', 1], ['poke', 8, x], ['poke', 9, y], ['call', 3534], ['call', 3492],
];
/** The unit's line for a plain unit: nation, ordinal, race, type. */
const plainLine = (nation: number, ordinal: number, race: number, type: number): Call[] => [
  ...(nation !== 27 ? [...nationCalls(nation), ['print', ' ']] : []),
  ...wordCalls(20 + ordinal),
  ...(race < 22 ? [['print', ' '], ...wordCalls(30 + race)] : []),
  ['print', ' '], ...wordCalls(8 + type),
];
const computerEnd: Call[] = [['mark', 0x5d21], ['delay', 1500, 'compiled']];

/** The screen calls that are not the map routines' (placeUnit is logged beside them). */
const screenOnly = (log: Call[]) => log.filter((c) => c[0] !== 'placeUnit');

// ---- Part 9's knights: arrivals with no search and no draw --------------------------------------

/** Whitestone's three knights, a Knight country not neutral, slots 0 and 1 taken. */
function knights(st: StateBlock): void {
  setStatus(st, 3, 1);
  occupy(st, 1, 0, 5, 5);
  occupy(st, 1, 1, 6, 5);
  unit(st, 200, { troops: 100, nation: 25, race: 4, ordinal: 0, icon: 5 });
  unit(st, 201, { troops: 90, nation: 25, race: 4, ordinal: 1, icon: 5 });
  unit(st, 202, { troops: 300, nation: 25, race: 4, ordinal: 2, icon: 6, type: 1 });
}

describe('module A: registration, the start and the end', () => {
  it('is NEW_MODULES[Module.Reinforcements], 1', () => {
    expect(Module.Reinforcements).toBe(1);
    expect(NEW_MODULES[Module.Reinforcements]).toBe(reinforcementPhase);
  });

  it('does nothing until it is first resumed', () => {
    const su = setup({ screen: true });
    const before = su.st.bytes.slice();
    reinforcementPhase(su.ctx, { fromMap: false, afterNews: false });
    expect(su.log).toEqual([]);
    expect(su.ev).toEqual([]);
    expect(su.draws()).toBe(0);
    expect(su.st.bytes).toEqual(before);
  });

  it('Part 1: the DATA\'s 98 numbers into NA + 0 to 97, from the file A, with a screen and without', () => {
    for (const screen of [false, true]) {
      const su = setup({ screen, turn: 1 });
      for (let i = 0; i < 98; i++) su.st.poke(NA + i, 0xee);
      const r = run(su);
      expect(r.next).toBe(Module.Subversion);
      for (let i = 0; i < 98; i++) expect(su.st.peek(NA + i)).toBe(NUMBERS[i]);
      expect(su.st.peek(NA + 98)).toBe(0);
      expect(of(su, 'files')).toEqual([['files', 'A']]);
    }
  });

  it('throws without files at its first resumption, having written and drawn nothing', () => {
    for (const screen of [false, true]) {
      const su = setup({ screen, noFiles: true });
      const before = su.st.bytes.slice();
      expect(() => run(su)).toThrow();
      expect(su.st.bytes).toEqual(before);
      expect(su.draws()).toBe(0);
      expect(su.log).toEqual([]);
    }
  });

  for (const side of [0, 1]) {
    it(`the whole run with nothing to bring, turn 1, ${side ? 'Whitestone' : 'the Highlord'}: call by call`, () => {
      const su = setup({ screen: true, side, turn: 1 });
      const r = run(su);
      expect(r.next).toBe(11);
      expect(r.waits).toEqual([]);
      expect(su.log).toEqual([
        ...startCalls(side),
        ['delay', 3000, 'compiled'],
        ['mark', 0x67f3], ['call', 3549],
        ...END,
      ]);
      // Part 4's draw only.
      expect(su.ev.filter((e) => e[0] === 'rnd')).toEqual([['rnd', NO_WIZARD]]);
    });
  }

  it('returns 11 whatever the entry; headless it writes no main memory and makes no screen action', () => {
    for (const entryArg of [{}, { fromMap: true }, { afterNews: true }]) {
      const su = setup({ turn: 1 });
      expect(runModule(reinforcementPhase, su.ctx, [], entryArg).next).toBe(Module.Subversion);
      expect(su.ctx.screen).toBeUndefined();
      expect(su.log).toEqual([]);
    }
  });

  it('with a screen its last action is main memory 9 = 11', () => {
    const su = setup({ screen: true, side: 1, turn: 5 });
    run(su, [SP]);
    expect(su.log.slice(-1)).toEqual([['poke', 9, 11]]);
    expect(su.real!.ram[9]).toBe(11);
  });
});

describe('A\'s DATA', () => {
  it('the doc\'s table: 98 numbers, then the seven texts and an empty last item', () => {
    expect(ITEMS).toHaveLength(106);
    expect(compiledData(A_FILE)).toEqual(ITEMS);
  });

  it.skipIf(!disks)('the disk\'s file A has the same DATA', () => {
    expect(compiledData(disks!.gameFront.file('A'))).toEqual(ITEMS);
  });
});

describe('Part 3: an arrival, through Part 9\'s knights', () => {
  it('a human Whitestone: three arrivals, each placed, shown and waited for; call by call', () => {
    const su = setup({ screen: true, side: 1, turn: 1 }, knights);
    const r = run(su, spaces(3));
    expect(r.next).toBe(11);
    expect(json(r.waits)).toEqual([ARRIVAL, ARRIVAL, ARRIVAL]);
    const one = (u: number, slot: number, y: number, ordinal: number, type: number): Call[] => [
      ...arrivalCalls(1, slot, 25, y),
      ...displayHead(25, y),
      ...plainLine(25, ordinal, 4, type),
      ...pressLine(23),
    ];
    expect(su.log).toEqual([
      ...startCalls(1),
      ...one(200, 2, 15, 0, 0),
      ...one(201, 3, 15, 1, 0),
      ...one(202, 4, 16, 2, 1),
      ['delay', 3000, 'compiled'],
      ['mark', 0x67f3], ['call', 3549],
      ...END,
    ]);
    // Each wait has its poll just before it.
    expect(su.ev.filter((e) => e[0] === 'poll')).toHaveLength(3);
  });

  it('each arrival\'s state: the icon, U9 = 63, the owner, the position, U7 and the slot list', () => {
    const su = setup({ side: 1, turn: 1 }, knights);
    run(su, spaces(3));
    for (const [u, slot, y, icon, type] of [[200, 2, 15, 5, 0], [201, 3, 15, 5, 0], [202, 4, 16, 6, 1]] as const) {
      expect(su.st.peek(entryOf(1, slot))).toBe(25);
      expect(su.st.peek(entryOf(1, slot) + 1)).toBe(y);
      expect(su.st.peek(entryOf(1, slot) + 2)).toBe(icon + 64 + 17);
      expect(su.st.peek(arr(9, u))).toBe(63);
      expect(su.st.peek(arr(6, u))).toBe(1 + 3 * type);
      expect(su.st.peek(arr(7, u))).toBe(slot);
      expect(su.st.peek(SL + 180 + slot)).toBe(u);
    }
    // The map's occupied flag, by placeUnit.
    expect(su.st.peek(MAP + 70 * 15 + 25) & 0x80).toBe(0x80);
    expect(su.st.peek(MAP + 70 * 16 + 25) & 0x80).toBe(0x80);
    expect(of(su, 'place')).toEqual([['place', 1, 2, 25, 15], ['place', 1, 3, 25, 15], ['place', 1, 4, 25, 16]]);
  });

  it('the side\'s total, a 16-bit number high byte first, by type, with the carry', () => {
    const su = setup({ side: 1, turn: 1 }, (st) => {
      knights(st);
      setWord(st, totalAddr(1, 0), 250 * 256 + 200);
      setWord(st, totalAddr(1, 1), 7);
    });
    run(su, spaces(3));
    expect(word(su.st, totalAddr(1, 0))).toBe(250 * 256 + 200 + 190);
    expect(word(su.st, totalAddr(1, 1))).toBe(307);
  });

  it('the slot is the first of the side\'s whose x is 255; y is not looked at; Whitestone\'s run to 159', () => {
    const su = setup({ side: 1, turn: 1 }, (st) => {
      knights(st);
      st.poke(entryOf(1, 2), 255);
      st.poke(entryOf(1, 2) + 1, 7); // x free, y not: free all the same
    });
    run(su, spaces(3));
    expect(su.st.peek(arr(7, 200))).toBe(2);
    expect(su.st.peek(entryOf(1, 2) + 1)).toBe(7); // placeUnit refuses a slot whose y is not 255
  });

  it('a slot past 159 is never Whitestone\'s: with 0 to 159 taken there is no free slot', () => {
    const su = setup({ side: 1, turn: 1 }, (st) => {
      knights(st);
      for (let s = 2; s <= 159; s++) occupy(st, 1, s, 60, 40);
    });
    run(su, spaces(3));
    // Slot 160 on are free (x 255) but never looked at: no free slot, so slot H (0 each time).
    expect(su.st.peek(entryOf(1, 160))).toBe(255);
    for (const u of [200, 201, 202]) expect(su.st.peek(arr(7, u))).toBe(0);
    expect(su.st.peek(entryOf(1, 159) + 2)).toBe(6 + 64 + 17);
  });

  it('no free slot: the icon into the last slot\'s entry, U7 and SL by H; placeUnit does nothing', () => {
    const su = setup({ side: 1, turn: 1, screen: true }, (st) => {
      knights(st);
      for (let s = 2; s <= 159; s++) occupy(st, 1, s, 60, 40);
      unit(st, 202, { troops: 300, nation: 25, race: 4, ordinal: 2, icon: 6, type: 1 });
    });
    const r = run(su, spaces(3));
    expect(r.next).toBe(11);
    // 200: H from the last troops read before Part 9 (none: 0). 201: H of 200 (100 troops: 0).
    // 202: H of 201 (90 troops: 0) - each arrival's step 7 reads its own troops after the slot.
    expect(su.st.peek(arr(7, 200))).toBe(0);
    expect(su.st.peek(arr(7, 201))).toBe(0);
    expect(su.st.peek(arr(7, 202))).toBe(0);
    expect(su.st.peek(SL + 180 + 0)).toBe(202);
    // The icons went into slot 159's entry, the last one tried.
    expect(su.st.peek(entryOf(1, 159) + 2)).toBe(6 + 64 + 17);
    // Slot 0 stays at (5, 5): placeUnit did nothing.
    expect(su.st.peek(entryOf(1, 0))).toBe(5);
    expect(of(su, 'place')).toEqual([['place', 1, 0, 25, 15], ['place', 1, 0, 25, 15], ['place', 1, 0, 25, 16]]);
    // The pokes and the redraw all the same.
    const i = su.log.findIndex((c) => c[0] === 'placeUnit');
    expect(su.log.slice(i, i + 6)).toEqual(arrivalCalls(1, 0, 25, 15));
  });

  it('no free slot, H = 1: the slot is 1 when the troops last read are 256 or more', () => {
    const su = setup({ side: 1, turn: 1 }, (st) => {
      knights(st);
      for (let s = 2; s <= 159; s++) occupy(st, 1, s, 60, 40);
      unit(st, 200, { troops: 300, nation: 25, race: 4, icon: 5 });
      unit(st, 201, { troops: 90, nation: 25, race: 4, icon: 5 });
    });
    run(su, spaces(3));
    expect(su.st.peek(arr(7, 200))).toBe(0); // H before Part 9: 0
    expect(su.st.peek(arr(7, 201))).toBe(1); // H of 200 (300 troops)
    expect(su.st.peek(arr(7, 202))).toBe(0); // H of 201
  });

  it('a square off the map: placed and poked, but no changedSquare (x > maxX or y > maxY)', () => {
    // The knights' squares are (25, 15) twice and (25, 16): each on the map up to maxX and maxY.
    for (const [mx, my, n] of [[24, 47, 0], [69, 14, 0], [25, 15, 2], [25, 16, 3]] as const) {
      const su = setup({ side: 1, turn: 1, screen: true }, knights);
      su.ctx.tables.maxX = mx;
      su.ctx.tables.maxY = my;
      run(su, spaces(3));
      expect(su.log.filter((c) => c[0] === 'map.changedSquare')).toHaveLength(n);
    }
  });
});

describe('Part 3: the troops scaled by the starting strength option', () => {
  /** Unit 200's troops after its arrival with the option and type given. */
  function scaled(troops: number, option: number, type = 0): number {
    const su = setup({ side: 1, turn: 1 }, (st) => {
      knights(st);
      st.poke(TU + 331, option);
      unit(st, 200, { troops, nation: 25, type, quality: 3, item: 4 });
    });
    run(su, spaces(3));
    const v1 = su.st.peek(arr(1, 200));
    // Quality and item kept.
    expect(v1 % 128).toBe(4 + 15 * 3);
    return su.st.peek(arr(0, 200)) + 256 * Math.floor(v1 / 128);
  }

  it('FAC: multiples of 5 come out one less than exact with options 1, 2, 4 and 5', () => {
    expect(scaled(120, 1)).toBe(71);
    expect(scaled(5, 1)).toBe(2);
    expect(scaled(140, 4)).toBe(167);
    expect(scaled(100, 2)).toBe(79);
    expect(scaled(100, 5)).toBe(139);
    expect(scaled(50, 5)).toBe(69);
    expect(scaled(300, 1)).toBe(179);
  });

  it('troops not a multiple of 5 come out as INT of the exact product; 0 stays 0', () => {
    expect(scaled(121, 1)).toBe(72);
    expect(scaled(7, 4)).toBe(8);
    expect(scaled(0, 1)).toBe(0);
  });

  it('a U1 of 127 (item 7, quality 8) is bit 8 clear: the troops are U0 alone', () => {
    const su = setup({ side: 1, turn: 1 }, (st) => {
      knights(st);
      st.poke(TU + 331, 1);
      unit(st, 200, { troops: 100, nation: 25, item: 7, quality: 8 });
    });
    run(su, spaces(3));
    expect(su.st.peek(arr(1, 200))).toBe(127);
    expect(su.st.peek(arr(0, 200))).toBe(59);
  });

  it('option 3 leaves the troops; option 6 or more is not applied; option 0 as 1, 2, 4, 5', () => {
    expect(scaled(120, 3)).toBe(120);
    expect(scaled(120, 6)).toBe(120);
    expect(scaled(120, 0)).toBe(47);
  });

  it('only infantry, cavalry, fleets, pegasi, griffons (types below 5) and Draconians (8) are scaled', () => {
    expect(scaled(100, 1, 4)).toBe(59);
    expect(scaled(100, 1, 8)).toBe(59);
    for (const type of [5, 6, 7, 9]) expect(scaled(100, 1, type)).toBe(100);
  });

  it('the option is the arriving side\'s byte, TU+330+side', () => {
    const su = setup({ side: 1, turn: 1 }, (st) => {
      knights(st);
      st.poke(TU + 330, 1);
      st.poke(TU + 331, 5);
    });
    run(su, spaces(3));
    expect(su.st.peek(arr(0, 200))).toBe(139);
  });

  it('the total takes the scaled troops', () => {
    const su = setup({ side: 1, turn: 1 }, (st) => {
      knights(st);
      st.poke(TU + 331, 1);
    });
    run(su, spaces(3));
    expect(word(su.st, totalAddr(1, 0))).toBe(59 + 53);
    expect(word(su.st, totalAddr(1, 1))).toBe(179);
  });
});

describe('Part 3: the unit\'s display', () => {
  /** One knight shown, the others' arrival not reached (the keys run out at the first wait). */
  function shown(f: UnitFields, o: { computer?: boolean; label?: number } = {}) {
    const su = setup({ screen: true, side: 1, turn: 1, computer: o.computer }, (st) => {
      knights(st);
      unit(st, 200, { nation: 25, troops: 100, ...f });
      if (o.label !== undefined) st.poke(TU + 298, o.label);
    });
    const r = run(su, []);
    const start = su.log.findIndex((c) => c[0] === 'call' && c[1] === 3492) + 1;
    return { su, r, line: su.log.slice(start) };
  }

  it('a Draconian, a wizard, a dragon, a citadel: the side word first for types 5, 6 and 9 only', () => {
    for (const type of [0, 1, 2, 3, 4, 5, 6, 8, 9]) {
      const { line } = shown({ type, ordinal: 3, race: 7 });
      const sideWord = [5, 6, 9].includes(type) ? [...wordCalls(1), ['print', ' ']] : [];
      expect(line).toEqual([...sideWord, ...plainLine(25, 3, 7, type), ...pressLine(23)]);
    }
  });

  it('nation 27 (none) prints no name; race 22 or more prints no race; the ordinal is U5 mod 10', () => {
    const { line } = shown({ nation: 27, race: 22, ordinal: 13 });
    expect(line).toEqual([...wordCalls(23), ['print', ' '], ...wordCalls(8), ...pressLine(23)]);
    const two = shown({ nation: 0, race: 21, ordinal: 9 }).line;
    expect(two).toEqual([...plainLine(0, 9, 21, 0), ...pressLine(23)]);
  });

  it('the nation printed is the unit\'s, (U3 mod 32) with the carrying bit taken off; race is U4 mod 32', () => {
    const su = setup({ screen: true, side: 1, turn: 1 }, (st) => {
      knights(st);
      st.poke(arr(3, 200), 128 + 32 + 5);
      st.poke(arr(4, 200), 64 + 3);
    });
    run(su, []);
    const start = su.log.findIndex((c) => c[0] === 'call' && c[1] === 3492) + 1;
    expect(su.log.slice(start)).toEqual([...plainLine(5, 0, 3, 0), ...pressLine(23)]);
  });

  it('a leader: its name word 77 + the byte TU + 384 + u - 219 when above 101 and not 104; no ordinal, no race', () => {
    for (const [b, printed] of [[30, true], [25, true], [24, false], [27, false], [26, true], [0, false]] as const) {
      const su = setup({ screen: true, side: 1, turn: 1 }, (st) => {
        knights(st);
        unit(st, 200, { nation: 25, troops: 100, type: 7, race: 3 });
        st.poke(TU + 384 + 200 - 219, b);
      });
      // u = 200 is below 219: the byte is TU + 365.
      expect(TU + 384 + 200 - 219).toBe(TU + 365);
      run(su, []);
      const start = su.log.findIndex((c) => c[0] === 'call' && c[1] === 3492) + 1;
      expect(su.log.slice(start)).toEqual([
        ...nationCalls(25), ['print', ' '],
        ...(printed ? wordCalls(77 + b) : []),
        ['print', ' '], ...wordCalls(15),
        ...pressLine(23),
      ]);
    }
  });

  it('a unit not a leader never prints a name, whatever its byte TU + 384 + u - 219', () => {
    const su = setup({ screen: true, side: 1, turn: 1 }, (st) => {
      knights(st);
      st.poke(TU + 384 + 200 - 219, 30);
    });
    run(su, []);
    const start = su.log.findIndex((c) => c[0] === 'call' && c[1] === 3492) + 1;
    expect(su.log.slice(start)).toEqual([...plainLine(25, 0, 4, 0), ...pressLine(23)]);
  });

  it('the PRESS line\'s key is item 103 + the label, TU+298: SPACE, BUTTON, the empty item, nothing', () => {
    expect(shown({}, { label: 1 }).line.slice(-5)).toEqual(pressLine(23, 'BUTTON'));
    expect(shown({}, { label: 2 }).line.slice(-5)).toEqual(pressLine(23, ''));
    expect(shown({}, { label: 7 }).line.slice(-5)).toEqual(pressLine(23, ''));
  });

  it('the wait: space goes on; any other key (a small letter, RETURN) brings it again with its poll, nothing drawn', () => {
    const su = setup({ screen: true, side: 1, turn: 1 }, knights);
    const r = run(su, [KEY_A, SMALL_A, RETURN, SP]);
    expect(json(r.waits)).toEqual([ARRIVAL, ARRIVAL, ARRIVAL, ARRIVAL, ARRIVAL]);
    expect(r.waits[0]).not.toBe(r.waits[1]);
    expect(of(su, 'poll')).toHaveLength(5);
    // Nothing between the first wait and the second knight's arrival.
    const i = su.log.findIndex((c) => c[0] === 'print' && c[1] === '> TO EXIT');
    expect(su.log[i + 1]).toEqual(['placeUnit', 1, 3, 25, 15]);
  });

  it('each wait is yielded after its poll; the waits have no side', () => {
    const su = setup({ side: 1, turn: 1 }, knights);
    const gen = reinforcementPhase(su.ctx, { fromMap: false, afterNews: false });
    const w = gen.next(0);
    expect(w.done).toBe(false);
    expect(su.ev.at(-1)).toEqual(['poll']);
    expect('side' in (w.value as object)).toBe(false);
    expect(w.value).toEqual(ARRIVAL);
  });

  it('a computer side: the line, then mark 0x5D21 and a pause of 1500; no PRESS line, no wait, no poll', () => {
    const su = setup({ screen: true, side: 1, turn: 1, computer: true }, knights);
    const r = run(su, []);
    expect(r.next).toBe(11);
    expect(r.waits).toEqual([]);
    expect(of(su, 'poll')).toEqual([]);
    const a = su.log.findIndex((c) => c[0] === 'call' && c[1] === 3492) + 1;
    expect(su.log.slice(a, a + plainLine(25, 0, 4, 0).length + 2)).toEqual([...plainLine(25, 0, 4, 0), ...computerEnd]);
    expect(su.log.filter((c) => c[0] === 'delay' && c[1] === 1500)).toHaveLength(3);
  });

  it('the computer flag is UN+20+side = 1 only (2 is a human), read at each display', () => {
    const su = setup({ side: 1, turn: 1 }, (st) => {
      knights(st);
      st.poke(UN + 21, 2);
    });
    expect(json(run(su, spaces(3)).waits)).toEqual([ARRIVAL, ARRIVAL, ARRIVAL]);
    // Set to 1 after the first wait: the later displays have no wait.
    const su2 = setup({ side: 1, turn: 1 }, knights);
    const gen = reinforcementPhase(su2.ctx, { fromMap: false, afterNews: false });
    expect(gen.next(0).done).toBe(false);
    su2.st.poke(UN + 21, 1);
    const end = gen.next(SP);
    expect(end).toEqual({ done: true, value: 11 });
  });

  it('the Highlord\'s flag is UN+20: a computer Highlord\'s phase shows its units without waits', () => {
    const su = setup({ side: 1, turn: 1 }, (st) => {
      knights(st);
      st.poke(UN + 20, 1);
    });
    expect(run(su, spaces(3)).waits).toHaveLength(3);
  });
});

describe('Part 9: the Clerist Tower knights', () => {
  it('each of nations 1, 3, 14 and 19 not neutral is enough; none, and nothing arrives', () => {
    for (const n of [1, 3, 14, 19]) {
      for (const status of [0, 1, 3, 4]) {
        const su = setup({ side: 1, turn: 1 }, (st) => {
          knights(st);
          setStatus(st, 3, 2);
          setStatus(st, n, status);
        });
        expect(run(su, spaces(3)).waits).toHaveLength(3);
      }
    }
    const none = setup({ side: 1, turn: 1 }, (st) => {
      knights(st);
      setStatus(st, 3, 2);
      for (const n of [0, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 15, 16, 17, 18, 20, 21, 22, 23, 24]) setStatus(st, n, 1);
    });
    expect(run(none, []).waits).toEqual([]);
    expect(none.st.peek(arr(7, 200))).toBe(255);
  });

  it('only unit 200\'s owner is tested: 200 arrived, none come; 201 arrived, all three come', () => {
    const su = setup({ side: 1, turn: 1 }, (st) => {
      knights(st);
      st.poke(arr(6, 200), 1);
    });
    expect(run(su, []).waits).toEqual([]);
    const su2 = setup({ side: 1, turn: 1 }, (st) => {
      knights(st);
      st.poke(arr(6, 201), 1);
      st.poke(arr(6, 200), 0);
    });
    expect(run(su2, []).waits).toEqual([]);
    const su3 = setup({ side: 1, turn: 1 }, (st) => {
      knights(st);
      st.poke(arr(6, 201), 1);
    });
    expect(run(su3, spaces(3)).waits).toHaveLength(3);
    expect(su3.st.peek(arr(7, 201))).toBe(3);
  });

  it('the square is not looked at: no listing, whatever (25, 15) holds', () => {
    const su = setup({ side: 1, turn: 1 }, (st) => {
      knights(st);
      for (let s = 10; s < 20; s++) occupy(st, 0, s, 25, 15);
    });
    run(su, spaces(3));
    expect(of(su, 'list')).toEqual([]);
    expect(su.st.peek(arr(7, 202))).toBe(4);
  });

  it('never in the Highlord\'s phase', () => {
    const su = setup({ side: 0, turn: 1 }, knights);
    expect(run(su, []).waits).toEqual([]);
    expect(su.st.peek(arr(7, 200))).toBe(255);
  });
});

// ---- Part 2: the search by the capitals, through Part 7's good dragons --------------------------

/** Good dragon 203 ready to arrive for Whitestone with event 35. */
function dragon(st: StateBlock, u = 203): void {
  unit(st, u, { troops: 50, type: 5, nation: 27, race: 30, icon: 9 });
}
/** A setup of Whitestone with one good dragon and event 35, and the nations' statuses. */
function dragonSetup(prep: (st: StateBlock) => void, o: SetupOpts = {}) {
  return setup({ side: 1, turn: 1, ws: 35, ...o }, (st) => {
    dragon(st);
    prep(st);
  });
}
/** Where unit u arrived (its slot's square), or undefined. */
function arrivedAt(st: StateBlock, u: number): [number, number] | undefined {
  const slot = st.peek(arr(7, u));
  if (slot === 255) return undefined;
  const side = st.peek(arr(6, u)) % 3;
  return [st.peek(entryOf(side, slot)), st.peek(entryOf(side, slot) + 1)];
}
/** A custom A file with a capital moved. */
function fileWithCapital(n: number, xy: [number, number]): Uint8Array {
  const items = [...ITEMS];
  items[2 * n] = String(xy[0]);
  items[2 * n + 1] = String(xy[1]);
  return aFile(items);
}
function useFile(su: Setup, f: Uint8Array): void {
  su.ctx.files = ((name: string) => {
    if (name !== 'A') throw new Error(name);
    return f;
  }) as FileSource;
}

describe('Part 2: the search by the capitals', () => {
  it('the side\'s nations in the DATA\'s order: the first allied to the side, its capital empty', () => {
    const su = dragonSetup((st) => {
      setStatus(st, 3, 1);
      setStatus(st, 1, 1);
    });
    expect(run(su, spaces(5)).waits).toHaveLength(1);
    expect(arrivedAt(su.st, 203)).toEqual(CAPITALS[3]);
    expect(of(su, 'list')).toEqual([['list', ...CAPITALS[3]!]]);
  });

  it('only status = side counts: neutral, conquered and the enemy\'s allies are passed', () => {
    for (const status of [0, 2, 3, 4]) {
      const su = dragonSetup((st) => {
        setStatus(st, 14, status);
        setStatus(st, 4, 1);
      });
      run(su, spaces(5));
      expect(arrivedAt(su.st, 203)).toEqual(CAPITALS[4]);
    }
    // The Highlord's: status 0, in the Highlord's order (12 first).
    const hl = setup({ side: 0, turn: 1, hl: 20 }, (st) => {
      setStatus(st, 6, 0);
      setStatus(st, 12, 1);
      unit(st, 213, { troops: 10, type: 9 });
    });
    hl.ctx.rnd = (() => {
      const vals = [exact(20), third(0)];
      return () => vals.shift() ?? NO_WIZARD;
    })();
    run(hl, spaces(5));
    expect(arrivedAt(hl.st, 213)).toEqual(CAPITALS[6]);
  });

  it('nation 10 is passed even when it is in the list and allied (a made-up DATA)', () => {
    const items = [...ITEMS];
    items[74] = '10';
    items[75] = '14';
    const su = dragonSetup((st) => {
      setStatus(st, 10, 1);
      setStatus(st, 14, 1);
    });
    useFile(su, aFile(items));
    run(su, spaces(5));
    expect(arrivedAt(su.st, 203)).toEqual(CAPITALS[14]);
    expect(of(su, 'list')).toEqual([['list', ...CAPITALS[14]!]]);
  });

  it('a capital holding the enemy is passed; one holding the side\'s own unit takes another', () => {
    const [cx, cy] = CAPITALS[14]!;
    const su = dragonSetup((st) => {
      setStatus(st, 14, 1);
      setStatus(st, 3, 1);
      occupy(st, 0, 7, cx, cy);
    });
    run(su, spaces(5));
    expect(arrivedAt(su.st, 203)).toEqual(CAPITALS[3]);
    expect(of(su, 'list')).toEqual([['list', cx, cy], ['list', ...CAPITALS[3]!]]);
    const own = dragonSetup((st) => {
      setStatus(st, 14, 1);
      occupy(st, 1, 7, cx, cy);
    });
    run(own, spaces(5));
    expect(arrivedAt(own.st, 203)).toEqual([cx, cy]);
  });

  it('each listing writes UN + i, the slots of the square\'s units in order', () => {
    const [cx, cy] = CAPITALS[14]!;
    const su = dragonSetup((st) => {
      setStatus(st, 14, 1);
      occupy(st, 1, 7, cx, cy);
      occupy(st, 1, 3, cx, cy);
      occupy(st, 1, 40, cx, cy);
      for (let i = 0; i < 6; i++) st.poke(UN + i, 0xaa);
    });
    run(su, spaces(5));
    expect([0, 1, 2, 3].map((i) => su.st.peek(UN + i))).toEqual([3, 7, 40, 0xaa]);
  });

  it('room at the capital: fewer than 2 units, or 2 in a port city (9) or a fortified city (18)', () => {
    const [cx, cy] = CAPITALS[14]!;
    for (const [terrain, here] of [[9, true], [18, true], [0, false], [16, false], [8, false], [10, false]] as const) {
      const su = dragonSetup((st) => {
        setStatus(st, 14, 1);
        occupy(st, 1, 7, cx, cy);
        occupy(st, 1, 8, cx, cy);
        terrainAt(st, cx, cy, terrain);
      });
      run(su, spaces(5));
      expect(arrivedAt(su.st, 203)).toEqual(here ? [cx, cy] : [cx, cy - 1]);
    }
    // Three in a port city: no room.
    const three = dragonSetup((st) => {
      setStatus(st, 14, 1);
      for (const sl of [7, 8, 9]) occupy(st, 1, sl, cx, cy);
      terrainAt(st, cx, cy, 9);
    });
    run(three, spaces(5));
    expect(arrivedAt(three.st, 203)).toEqual([cx, cy - 1]);
  });

  it('the neighbours in the order N, NE, E, SE, S, SW, W, NW, from the direction bytes read each time', () => {
    const [cx, cy] = CAPITALS[14]!;
    const full = (st: StateBlock) => {
      setStatus(st, 14, 1);
      occupy(st, 1, 7, cx, cy);
      occupy(st, 1, 8, cx, cy);
    };
    for (let blocked = 0; blocked < 8; blocked++) {
      const su = dragonSetup((st) => {
        full(st);
        for (let d = 0; d < blocked; d++) terrainAt(st, cx + DX[d]!, cy + DY[d]!, 3);
      });
      run(su, spaces(5));
      expect(arrivedAt(su.st, 203)).toEqual([cx + DX[blocked]!, cy + DY[blocked]!]);
      // Only the squares that pass the terrain test are listed, after the capital.
      expect(of(su, 'list')).toEqual([['list', cx, cy], ['list', cx + DX[blocked]!, cy + DY[blocked]!]]);
    }
    // Made-up direction bytes: direction 1 is (+2, +3).
    const su = dragonSetup((st) => {
      full(st);
      st.poke(TU + 688, 3);
      st.poke(TU + 696, 4);
    });
    run(su, spaces(5));
    expect(arrivedAt(su.st, 203)).toEqual([cx + 2, cy + 3]);
  });

  it('mountain, river, coast and sea are passed; every other terrain is not', () => {
    const [cx, cy] = CAPITALS[14]!;
    for (let terrain = 0; terrain < 20; terrain++) {
      const su = dragonSetup((st) => {
        setStatus(st, 14, 1);
        occupy(st, 1, 7, cx, cy);
        occupy(st, 1, 8, cx, cy);
        terrainAt(st, cx, cy - 1, terrain);
      });
      run(su, spaces(5));
      const passed = [3, 7, 10, 11].includes(terrain);
      expect(arrivedAt(su.st, 203)).toEqual(passed ? [cx + 1, cy - 1] : [cx, cy - 1]);
    }
  });

  it('the terrain is TU + 94 + the tile code, bit 7 of the map byte cleared', () => {
    const [cx, cy] = CAPITALS[14]!;
    const su = dragonSetup((st) => {
      setStatus(st, 14, 1);
      occupy(st, 1, 7, cx, cy);
      occupy(st, 1, 8, cx, cy);
      st.poke(MAP + 70 * (cy - 1) + cx, 0x80 | 33);
      st.poke(TU + 94 + 33, 11);
    });
    run(su, spaces(5));
    expect(arrivedAt(su.st, 203)).toEqual([cx + 1, cy - 1]);
  });

  it('a neighbour holding the enemy is passed; one with the side\'s units must pass the room test', () => {
    const [cx, cy] = CAPITALS[14]!;
    const su = dragonSetup((st) => {
      setStatus(st, 14, 1);
      occupy(st, 1, 7, cx, cy);
      occupy(st, 1, 8, cx, cy);
      occupy(st, 0, 3, cx, cy - 1); // N: the enemy
      occupy(st, 1, 9, cx + 1, cy - 1); // NE: one own unit, room
    });
    run(su, spaces(5));
    expect(arrivedAt(su.st, 203)).toEqual([cx + 1, cy - 1]);
    const two = dragonSetup((st) => {
      setStatus(st, 14, 1);
      occupy(st, 1, 7, cx, cy);
      occupy(st, 1, 8, cx, cy);
      occupy(st, 1, 9, cx, cy - 1); // N: two own units, plain: no room
      occupy(st, 1, 10, cx, cy - 1);
      occupy(st, 1, 11, cx + 1, cy - 1); // NE: two own units in a fortified city: room
      occupy(st, 1, 12, cx + 1, cy - 1);
      terrainAt(st, cx + 1, cy - 1, 18);
    });
    run(two, spaces(5));
    expect(arrivedAt(two.st, 203)).toEqual([cx + 1, cy - 1]);
  });

  it('no room around a capital: the next nation; none at all: found 2', () => {
    const [cx, cy] = CAPITALS[14]!;
    const ring = (st: StateBlock) => {
      for (let d = 0; d < 8; d++) terrainAt(st, cx + DX[d]!, cy + DY[d]!, 11);
    };
    const su = dragonSetup((st) => {
      setStatus(st, 14, 1);
      setStatus(st, 1, 1);
      occupy(st, 1, 7, cx, cy);
      occupy(st, 1, 8, cx, cy);
      ring(st);
    });
    run(su, spaces(5));
    expect(arrivedAt(su.st, 203)).toEqual(CAPITALS[1]);
    const none = dragonSetup((st) => {
      setStatus(st, 14, 1);
      occupy(st, 1, 7, cx, cy);
      occupy(st, 1, 8, cx, cy);
      ring(st);
    });
    expect(run(none, spaces(5)).waits).toEqual([]);
    expect(arrivedAt(none.st, 203)).toBeUndefined();
  });

  it('the map\'s edges: a neighbour with x or y below 0 or above maxX or maxY is passed', () => {
    const [cx, cy] = CAPITALS[14]!; // (13, 19)
    const full = (st: StateBlock) => {
      setStatus(st, 14, 1);
      occupy(st, 1, 7, cx, cy);
      occupy(st, 1, 8, cx, cy);
      terrainAt(st, cx, cy - 1, 3);
    };
    // x up to maxX: (14, 18) taken with maxX 14, passed with maxX 13 (then (13, 20)).
    for (const [mx, at] of [[14, [14, 18]], [13, [13, 20]]] as const) {
      const su = dragonSetup(full);
      su.ctx.tables.maxX = mx;
      run(su, spaces(5));
      expect(arrivedAt(su.st, 203)).toEqual(at);
    }
    // y up to maxY: N, NE, E blocked; SE (14, 20) taken with maxY 20, passed with 19 (then W).
    for (const [my, at] of [[20, [14, 20]], [19, [12, 19]]] as const) {
      const su = dragonSetup((st) => {
        full(st);
        terrainAt(st, cx + 1, cy - 1, 3);
        terrainAt(st, cx + 1, cy, 3);
      });
      su.ctx.tables.maxY = my;
      run(su, spaces(5));
      expect(arrivedAt(su.st, 203)).toEqual(at);
    }
    // y below 0: a capital at (0, 0); N and NE are off the map, E (1, 0) is taken.
    const top = dragonSetup((st) => {
      setStatus(st, 14, 1);
      occupy(st, 1, 7, 0, 0);
      occupy(st, 1, 8, 0, 0);
    });
    useFile(top, fileWithCapital(14, [0, 0]));
    run(top, spaces(5));
    expect(arrivedAt(top.st, 203)).toEqual([1, 0]);
    // x below 0: a capital at (0, 5); N to S blocked; SW, W, NW off the map: the next nation.
    const left = dragonSetup((st) => {
      setStatus(st, 14, 1);
      setStatus(st, 3, 1);
      occupy(st, 1, 7, 0, 5);
      occupy(st, 1, 8, 0, 5);
      for (let d = 0; d < 5; d++) terrainAt(st, DX[d]!, 5 + DY[d]!, 7);
    });
    useFile(left, fileWithCapital(14, [0, 5]));
    run(left, spaces(5));
    expect(arrivedAt(left.st, 203)).toEqual(CAPITALS[3]);
  });

  it('a wizard\'s room: up to 9 units, at the capital or a neighbour', () => {
    const [cx, cy] = CAPITALS[14]!;
    for (const [n, here] of [[9, true], [10, false]] as const) {
      const su = setup({ side: 1, turn: 1, rnd: [exact(20), third(1)] }, (st) => {
        setStatus(st, 14, 1);
        for (let i = 0; i < n; i++) occupy(st, 1, 20 + i, cx, cy);
        unit(st, 217, { troops: 5, type: 9 });
      });
      run(su, spaces(5));
      expect(arrivedAt(su.st, 217)).toEqual(here ? [cx, cy] : [cx, cy - 1]);
    }
  });
});

// ---- Part 2: the search by Neraka, through Part 8's Draconian -----------------------------------

function draconian(st: StateBlock, u = 0): void {
  unit(st, u, { troops: 80, type: 8, nation: 12, race: 2, icon: 3 });
}

describe('Part 2: the search by Neraka', () => {
  const hlSetup = (prep: (st: StateBlock) => void, o: SetupOpts = {}) =>
    setup({ side: 0, turn: 1, ...o }, (st) => {
      draconian(st);
      prep(st);
    });

  it('(41, 21) with up to 2 of the Highlord\'s units, or empty', () => {
    for (const n of [0, 1, 2]) {
      const su = hlSetup((st) => {
        for (let i = 0; i < n; i++) occupy(st, 0, 10 + i, 41, 21);
      });
      run(su, spaces(5));
      expect(arrivedAt(su.st, 0)).toEqual([41, 21]);
      expect(of(su, 'list')).toEqual([['list', 41, 21]]);
    }
  });

  it('3 there: (41, 22) with fewer than 2 of the Highlord\'s or none; then (42, 20); then the capitals', () => {
    const three = (st: StateBlock) => [10, 11, 12].forEach((sl) => occupy(st, 0, sl, 41, 21));
    const a = hlSetup((st) => {
      three(st);
      occupy(st, 0, 13, 41, 22);
    });
    run(a, spaces(5));
    expect(arrivedAt(a.st, 0)).toEqual([41, 22]);
    const b = hlSetup((st) => {
      three(st);
      occupy(st, 0, 13, 41, 22);
      occupy(st, 0, 14, 41, 22);
      occupy(st, 0, 15, 42, 20);
    });
    run(b, spaces(5));
    expect(arrivedAt(b.st, 0)).toEqual([42, 20]);
    expect(of(b, 'list')).toEqual([['list', 41, 21], ['list', 41, 22], ['list', 42, 20]]);
    const c = hlSetup((st) => {
      three(st);
      occupy(st, 1, 13, 41, 22);
      occupy(st, 1, 14, 42, 20);
      setStatus(st, 7, 0);
    });
    run(c, spaces(5));
    expect(arrivedAt(c.st, 0)).toEqual(CAPITALS[7]);
    expect(of(c, 'list')).toEqual([['list', 41, 21], ['list', 41, 22], ['list', 42, 20], ['list', ...CAPITALS[7]!]]);
    const d = hlSetup((st) => {
      three(st);
      occupy(st, 0, 13, 41, 22);
      occupy(st, 0, 14, 41, 22);
      occupy(st, 0, 15, 42, 20);
      occupy(st, 0, 16, 42, 20);
      setStatus(st, 7, 0);
    });
    run(d, spaces(5));
    expect(arrivedAt(d.st, 0)).toEqual(CAPITALS[7]);
  });

  it('Whitestone\'s units at (41, 21): straight to the capitals', () => {
    const su = hlSetup((st) => {
      occupy(st, 1, 10, 41, 21);
      setStatus(st, 7, 0);
    });
    run(su, spaces(5));
    expect(arrivedAt(su.st, 0)).toEqual(CAPITALS[7]);
    expect(of(su, 'list')).toEqual([['list', 41, 21], ['list', ...CAPITALS[7]!]]);
  });

  it('the first side decides: Whitestone\'s first at (41, 22) or (42, 20) is not the Highlord\'s', () => {
    const su = hlSetup((st) => {
      [10, 11, 12].forEach((sl) => occupy(st, 0, sl, 41, 21));
      occupy(st, 1, 13, 41, 22);
      setStatus(st, 7, 0);
    });
    run(su, spaces(5));
    expect(arrivedAt(su.st, 0)).toEqual([42, 20]);
  });

  it('no square anywhere: the Draconian does not arrive, and no other is tried', () => {
    const su = hlSetup((st) => {
      occupy(st, 1, 10, 41, 21);
      draconian(st, 1);
    });
    expect(run(su, spaces(5)).waits).toEqual([]);
    expect(arrivedAt(su.st, 0)).toBeUndefined();
    expect(arrivedAt(su.st, 1)).toBeUndefined();
  });
});

describe('Part 8: a Draconian unit', () => {
  it('the first unit 0-18 not arrived, with troops, off the map and not carrying; one a turn', () => {
    const su = setup({ side: 0, turn: 1 }, (st) => {
      unit(st, 0, { troops: 80, type: 8, owner: 0 });
      unit(st, 1, { troops: 0, type: 8 });
      unit(st, 2, { troops: 80, type: 8, carrying: 1 });
      unit(st, 3, { troops: 80, type: 8 });
      st.poke(arr(7, 3), 254); // on the map (U7 < 255) though not arrived
      unit(st, 4, { troops: 80, type: 8, owner: 1 });
      draconian(st, 5);
      draconian(st, 6);
    });
    expect(run(su, spaces(5)).waits).toHaveLength(1);
    expect(arrivedAt(su.st, 5)).toEqual([41, 21]);
    expect(su.st.peek(arr(7, 6))).toBe(255);
  });

  it('unit 18 is the last tried; 19 never', () => {
    const su = setup({ side: 0, turn: 1 }, (st) => {
      for (let u = 0; u < 18; u++) unit(st, u, { troops: 0 });
      draconian(st, 18);
    });
    run(su, spaces(5));
    expect(arrivedAt(su.st, 18)).toEqual([41, 21]);
    const su2 = setup({ side: 0, turn: 1 }, (st) => {
      for (let u = 0; u <= 18; u++) unit(st, u, { troops: 0 });
      draconian(st, 19);
    });
    expect(run(su2, spaces(5)).waits).toEqual([]);
  });

  it('never in Whitestone\'s phase', () => {
    const su = setup({ side: 1, turn: 1 }, (st) => draconian(st));
    expect(run(su, spaces(5)).waits).toEqual([]);
    expect(of(su, 'list')).toEqual([]);
  });

  it('a human Highlord: the arrival with its display and wait, NERAKA 1ST BAAZ DRACONIAN', () => {
    const su = setup({ side: 0, turn: 1, screen: true }, (st) => draconian(st));
    const r = run(su, [SP]);
    expect(json(r.waits)).toEqual([ARRIVAL]);
    const i = su.log.findIndex((c) => c[0] === 'placeUnit');
    expect(su.log.slice(i)).toEqual([
      ...arrivalCalls(0, 0, 41, 21),
      ...displayHead(41, 21),
      ...plainLine(12, 0, 2, 8),
      ...pressLine(23),
      ['delay', 3000, 'compiled'],
      ['mark', 0x67f3], ['call', 3549],
      ...END,
    ]);
    expect(su.st.peek(entryOf(0, 0) + 2)).toBe(3 + 64);
  });

  it('a computer Highlord: the display with its pause and no wait', () => {
    const su = setup({ side: 0, turn: 1, screen: true, computer: true }, (st) => draconian(st));
    const r = run(su, []);
    expect(r.waits).toEqual([]);
    const i = su.log.findIndex((c) => c[0] === 'call' && c[1] === 3492) + 1;
    expect(su.log.slice(i)).toEqual([
      ...plainLine(12, 0, 2, 8), ...computerEnd,
      ['delay', 3000, 'compiled'],
      ['mark', 0x67f3], ['call', 3549],
      ...END,
    ]);
  });
});

// ---- Part 4: a wizard ---------------------------------------------------------------------------

describe('Part 4: a wizard', () => {
  const wiz = (side: number, rnd: number[], prep: (st: StateBlock) => void = () => {}) =>
    setup({ side, turn: 1, rnd }, (st) => {
      setStatus(st, side ? 14 : 12, side);
      for (let u = 213; u <= 218; u++) unit(st, u, { troops: 5, type: 9 });
      prep(st);
    });

  it('a stored 100 × RND of 20 or less brings one; above 20, none and no other draw', () => {
    const yes = wiz(0, [exact(20), third(1)]);
    run(yes, spaces(5));
    expect(arrivedAt(yes.st, 214)).toEqual(CAPITALS[12]);
    expect(draws(yes)).toBe(2);
    const no = wiz(0, [R(20)]);
    expect(run(no, spaces(5)).waits).toEqual([]);
    expect(draws(no)).toBe(1);
  });

  it('FAC: r is RND times 100, stored (just above 0.2 gives 20 stored: a wizard)', () => {
    // The smallest value above 0.2 whose stored product is 20.
    const v = exact(20);
    expect(100 * v).toBeGreaterThan(20);
    const su = wiz(1, [v, third(2)]);
    run(su, spaces(5));
    expect(arrivedAt(su.st, 218)).toEqual(CAPITALS[14]);
  });

  it('the wizard is 213 + INT(3 × RND) + 3 × side', () => {
    for (const side of [0, 1]) {
      for (const k of [0, 1, 2]) {
        const su = wiz(side, [R(0), third(k)]);
        run(su, spaces(5));
        expect(arrivedAt(su.st, 213 + k + 3 * side)).toBeDefined();
      }
    }
    // INT(3 × RND) of the largest RND is 2.
    const top = wiz(0, [R(0), 1 - 2 ** -32]);
    run(top, spaces(5));
    expect(arrivedAt(top.st, 215)).toBeDefined();
  });

  it('a wizard on the map, with no troops, or arrived is drawn again, up to 21 draws', () => {
    const spoils: ((st: StateBlock) => void)[] = [
      (st) => st.poke(arr(7, 213), 254),
      (st) => st.poke(arr(0, 213), 0),
      (st) => st.poke(arr(6, 213), 27 + 1),
      (st) => st.poke(arr(6, 213), 27 + 0),
    ];
    for (const spoil of spoils) {
      const su = wiz(0, [R(5), third(0), third(1)], spoil);
      run(su, spaces(5));
      expect(draws(su)).toBe(3);
      expect(arrivedAt(su.st, 214)).toEqual(CAPITALS[12]);
      expect(su.st.peek(arr(9, 213))).toBe(0);
    }
    const su2 = wiz(0, [R(5), third(0), third(2), third(1)], (st) => {
      st.poke(arr(7, 213), 4);
      st.poke(arr(6, 215), 27 + 1);
    });
    run(su2, spaces(5));
    expect(draws(su2)).toBe(4);
    expect(arrivedAt(su2.st, 214)).toEqual(CAPITALS[12]);
    const none = wiz(0, Array(30).fill(third(0)).map((v, i) => (i ? v : R(5))) as number[], (st) => {
      st.poke(arr(6, 213), 27);
    });
    expect(run(none, spaces(5)).waits).toEqual([]);
    expect(draws(none)).toBe(22);
  });

  it('no square: the wizard does not arrive', () => {
    const su = wiz(1, [R(5), third(0)], (st) => setStatus(st, 14, 2));
    expect(run(su, spaces(5)).waits).toEqual([]);
    expect(arrivedAt(su.st, 216)).toBeUndefined();
    expect(draws(su)).toBe(2);
  });
});

// ---- Part 5: Soth and two undead units ----------------------------------------------------------

describe('Part 5: news event 55, Soth and two undead units', () => {
  const soth = (o: SetupOpts, prep: (st: StateBlock) => void = () => {}) =>
    setup({ side: 0, turn: 1, ...o }, (st) => {
      unit(st, 147, { troops: 60, nation: 26, type: 0 });
      unit(st, 148, { troops: 0, nation: 26, type: 0 });
      unit(st, 243, { troops: 1, nation: 26, type: 7 });
      prep(st);
    });

  it('the Highlord, hl or ws 55: 147, 148 and 243, each by the search by Neraka; troops not tested', () => {
    for (const o of [{ hl: 55 }, { ws: 55 }]) {
      const su = soth(o);
      expect(run(su, spaces(5)).waits).toHaveLength(3);
      expect(arrivedAt(su.st, 147)).toEqual([41, 21]);
      expect(arrivedAt(su.st, 148)).toEqual([41, 21]);
      expect(arrivedAt(su.st, 243)).toEqual([41, 21]);
    }
  });

  it('one arrived already is passed; the others come', () => {
    const su = soth({ hl: 55 }, (st) => st.poke(arr(6, 148), 1));
    expect(run(su, spaces(5)).waits).toHaveLength(2);
    expect(arrivedAt(su.st, 243)).toEqual([41, 21]);
  });

  it('no square for one: the next is tried all the same', () => {
    const su = soth({ hl: 55 }, (st) => occupy(st, 1, 10, 41, 21));
    expect(run(su, spaces(5)).waits).toEqual([]);
    // Three searches, each listing Neraka.
    expect(of(su, 'list').filter((c) => c[1] === 41 && c[2] === 21)).toHaveLength(3);
  });

  it('not in Whitestone\'s phase; not without event 55', () => {
    expect(run(soth({ side: 1, hl: 55 }), spaces(5)).waits).toEqual([]);
    expect(run(soth({ hl: 54, ws: 57 }), spaces(5)).waits).toHaveLength(0);
  });
});

// ---- Part 6: a flying citadel -------------------------------------------------------------------

describe('Part 6: news events 56 and 59, a flying citadel', () => {
  const cit = (o: SetupOpts, prep: (st: StateBlock) => void = () => {}) =>
    setup({ side: 0, turn: 1, ...o }, (st) => {
      for (const u of [210, 211, 212]) unit(st, u, { troops: 0, type: 6, icon: 12 });
      prep(st);
    });

  it('the Highlord, an event 56 or 59 either way: the square first, then 210 + INT(3 × RND)', () => {
    for (const o of [{ hl: 56 }, { hl: 59 }, { ws: 56 }, { ws: 59 }]) {
      const su = cit({ ...o, rnd: [NO_WIZARD, third(2)] });
      expect(run(su, spaces(5)).waits).toHaveLength(1);
      expect(arrivedAt(su.st, 212)).toEqual([41, 21]);
      expect(su.ev.findIndex((e) => e[0] === 'list')).toBeLessThan(su.ev.findIndex((e, i) => e[0] === 'rnd' && i > 1));
    }
  });

  it('on the map or arrived: drawn again, up to 21 draws; troops not tested', () => {
    const su = cit({ hl: 56, rnd: [NO_WIZARD, third(0), third(1), third(2)] }, (st) => {
      st.poke(arr(7, 210), 254);
      st.poke(arr(6, 211), 18 + 1);
    });
    run(su, spaces(5));
    expect(arrivedAt(su.st, 212)).toEqual([41, 21]);
    expect(draws(su)).toBe(4);
    const none = cit({ hl: 56, rnd: [NO_WIZARD], fill: third(0) }, (st) => st.poke(arr(6, 210), 18));
    expect(run(none, spaces(5)).waits).toEqual([]);
    expect(draws(none)).toBe(22);
  });

  it('no square: no draw', () => {
    const su = cit({ hl: 59 }, (st) => occupy(st, 1, 3, 41, 21));
    expect(run(su, spaces(5)).waits).toEqual([]);
    expect(draws(su)).toBe(1);
  });

  it('not in Whitestone\'s phase; not for 57 or 58', () => {
    expect(draws((() => { const s = cit({ side: 1, hl: 56 }); run(s, spaces(5)); return s; })())).toBe(1);
    const su = cit({ hl: 57, ws: 58 });
    run(su, spaces(5));
    expect(draws(su)).toBe(1);
    expect(of(su, 'list')).toEqual([]);
  });

  it('the search uses the type of u as Parts 4 and 5 left it: a wizard\'s room for up to 9', () => {
    // Neraka holds Whitestone: the capitals. Nation 6's capital holds 5 of the Highlord's units.
    const crowded = (st: StateBlock) => {
      occupy(st, 1, 3, 41, 21);
      setStatus(st, 6, 0);
      for (let i = 0; i < 5; i++) occupy(st, 0, 20 + i, ...CAPITALS[6]!);
      for (let d = 0; d < 8; d++) terrainAt(st, CAPITALS[6]![0] + DX[d]!, CAPITALS[6]![1] + DY[d]!, 11);
    };
    // Part 4 reached its draw of a wizard (all arrived: 21 tries), so u is a wizard.
    const withWizard = cit({ hl: 56, rnd: [R(5), ...Array(21).fill(third(0)), third(1)] }, (st) => {
      crowded(st);
      for (let u = 213; u <= 215; u++) unit(st, u, { type: 9, owner: 0, troops: 3 });
    });
    run(withWizard, spaces(5));
    expect(arrivedAt(withWizard.st, 211)).toEqual(CAPITALS[6]);
    // Without: u is 0 (type 0 here), no room, no citadel.
    const without = cit({ hl: 56 }, crowded);
    run(without, spaces(5));
    expect(arrivedAt(without.st, 211)).toBeUndefined();
    expect(draws(without)).toBe(1);
  });
});

// ---- Part 7: the good dragons -------------------------------------------------------------------

describe('Part 7: news event 35, the good dragons', () => {
  it('Whitestone, hl or ws 35: each of 203-209 with troops, off the map and not arrived', () => {
    for (const o of [{ hl: 35 }, { ws: 35 }]) {
      const su = setup({ side: 1, turn: 1, ...o }, (st) => {
        setStatus(st, 14, 1);
        for (let u = 203; u <= 209; u++) dragon(st, u);
        st.poke(arr(0, 204), 0);
        st.poke(arr(7, 205), 254);
        dragon(st, 202);
        dragon(st, 210);
        st.poke(arr(6, 206), 16);
      });
      expect(run(su, spaces(9)).waits).toHaveLength(4);
      for (const u of [203, 207, 208, 209]) expect(arrivedAt(su.st, u)).toBeDefined();
      for (const u of [202, 210]) expect(su.st.peek(arr(7, u))).toBe(255);
    }
  });

  it('no square for one: the later dragons are not tried', () => {
    const su = setup({ side: 1, turn: 1, ws: 35 }, (st) => {
      dragon(st, 203);
      dragon(st, 204);
    });
    expect(run(su, spaces(5)).waits).toEqual([]);
    // Whitestone's 24 nations looked at once: no listing at all (none allied).
    expect(of(su, 'list')).toEqual([]);
    expect(su.st.peek(arr(7, 204))).toBe(255);
  });

  it('not in the Highlord\'s phase; not without event 35', () => {
    expect(run(setup({ side: 0, turn: 1, ws: 35 }, (st) => { setStatus(st, 12, 0); dragon(st); }), spaces(5)).waits).toEqual([]);
    expect(run(setup({ side: 1, turn: 1, ws: 36 }, (st) => { setStatus(st, 14, 1); dragon(st); }), spaces(5)).waits).toEqual([]);
  });

  it('the display: WHITESTONE first, the nation (none: no name), the ordinal, the race, DRAGON', () => {
    const su = dragonSetup((st) => setStatus(st, 14, 1), { screen: true });
    run(su, [SP]);
    const i = su.log.findIndex((c) => c[0] === 'call' && c[1] === 3492) + 1;
    expect(su.log.slice(i, i + 4 + 1 + 4 + 1 + 4)).toEqual([
      ...wordCalls(1), ['print', ' '], ...wordCalls(20), ['print', ' '], ...wordCalls(13),
    ]);
  });
});

// ---- Part 10: the replacements ------------------------------------------------------------------

/** The largest RND value: 1 less one unit of its last place. */
const TOP = 1 - 2 ** -32;

/** A unit of the side on the map at slot sl, square (x, y). */
function onMap(st: StateBlock, u: number, side: number, sl: number, f: UnitFields & { at?: [number, number] } = {}): void {
  unit(st, u, { troops: 100, nation: side ? 14 : 12, type: 0, owner: side, slot: sl, at: [10, 10], ...f });
}
const troopsOf = (st: StateBlock, u: number) => st.peek(arr(0, u)) + 256 * Math.floor(st.peek(arr(1, u)) / 128);

describe('Part 10: the replacements', () => {
  const repl = (o: SetupOpts, prep: (st: StateBlock) => void = () => {}) =>
    setup({ side: 0, turn: 8, ...o }, (st) => {
      setStatus(st, 12, 0);
      setStatus(st, 14, 1);
      prep(st);
    });

  it('a human side: the heading, the running total for every unit 0-202, the PRESS line and its wait', () => {
    const su = repl({ screen: true, rnd: [NO_WIZARD, R(10), R(50), R(90)] }, (st) => onMap(st, 5, 0, 3));
    const r = run(su, [SP]);
    expect(r.next).toBe(11);
    expect(json(r.waits)).toEqual([REPLACEMENTS]);
    const i = su.log.findIndex((c) => c[0] === 'delay' && c[1] === 3000);
    const lines: Call[] = [];
    for (let u = 0; u <= 202; u++) {
      lines.push(['vtab', 22], ['htab', 1], ['print', 'REPLACEMENTS RECEIVED: '], ['num', u < 5 ? 0 : 2], ['cr'], ['work', 31000]);
    }
    expect(su.log.slice(i)).toEqual([
      ['delay', 3000, 'compiled'],
      ['call', 3549], ['inverse'], ['vtab', 21], ['htab', 1], ...wordCalls(0), ['print', ' REPLACEMENT PHASE'], ['cr'], ['normal'],
      ...lines,
      ...pressLine(23),
      ['mark', 0x67f3], ['call', 3549],
      ...END,
    ]);
    expect(troopsOf(su.st, 5)).toBe(102);
    expect(su.ev.filter((e) => e[0] === 'poll')).toHaveLength(1);
    expect(su.ev.findIndex((e) => e[0] === 'poll')).toBe(su.ev.length - 1);
  });

  it('the wait: space goes on; other keys bring it again with a poll each; no side field', () => {
    const su = repl({ side: 1, screen: true });
    const r = run(su, [KEY_A, SMALL_A, SP]);
    expect(json(r.waits)).toEqual([REPLACEMENTS, REPLACEMENTS, REPLACEMENTS]);
    expect(r.waits.every((w) => !('side' in w))).toBe(true);
    expect(of(su, 'poll')).toHaveLength(3);
    expect(su.log.filter((c) => c[1] === '> TO EXIT')).toHaveLength(1);
    // Whitestone's heading.
    expect(su.log).toContainEqual(['print', ' REPLACEMENT PHASE']);
    const h = su.log.findIndex((c) => c[0] === 'print' && c[1] === ' REPLACEMENT PHASE');
    expect(su.log.slice(h - 4, h)).toEqual(wordCalls(1));
  });

  it('a computer side: the heading alone, no running total, no PRESS line, no wait, no poll; level 1', () => {
    const su = repl({ screen: true, computer: true, rnd: [NO_WIZARD, R(10), R(50), R(90)] }, (st) => onMap(st, 5, 0, 3));
    const r = run(su, []);
    expect(r.waits).toEqual([]);
    expect(of(su, 'poll')).toEqual([]);
    const i = su.log.findIndex((c) => c[0] === 'delay' && c[1] === 3000);
    expect(su.log.slice(i)).toEqual([
      ['delay', 3000, 'compiled'],
      ['call', 3549], ['inverse'], ['vtab', 21], ['htab', 1], ...wordCalls(0), ['print', ' REPLACEMENT PHASE'], ['cr'], ['normal'],
      ['mark', 0x67f3], ['call', 3549],
      ...END,
    ]);
    // rate = 1 × 2 + 2 = 4: 1 + 4 × 0.5025 = 3.01.
    expect(troopsOf(su.st, 5)).toBe(103);
  });

  it('turn 1: no replacements, no heading, no draw, no wait (the pause of 3000 all the same)', () => {
    const su = repl({ turn: 1, screen: true }, (st) => onMap(st, 5, 0, 3));
    expect(run(su, []).waits).toEqual([]);
    expect(draws(su)).toBe(1);
    expect(su.log).toContainEqual(['delay', 3000, 'compiled']);
    expect(su.log.filter((c) => c[0] === 'call' && c[1] === 3549)).toHaveLength(1);
    expect(troopsOf(su.st, 5)).toBe(100);
  });

  it('comparison mode: rndKey(replacements, TU, side, u) for every u 0-202, each before its unit\'s draws', () => {
    const su = repl({ side: 1, keyed: true, rnd: [NO_WIZARD, R(10), R(50), R(90), R(20), R(30)] }, (st) => {
      onMap(st, 4, 1, 0);
      onMap(st, 9, 1, 1, { type: 2 });
    });
    run(su, [SP]);
    const seq = su.ev.filter((e) => e[0] === 'rndKey' || e[0] === 'rnd' || e[0] === 'poll');
    const want: Call[] = [['rnd', NO_WIZARD]];
    for (let u = 0; u <= 202; u++) {
      want.push(['rndKey', 'replacements', 8, 1, u]);
      if (u === 4) want.push(['rnd', R(10)], ['rnd', R(50)], ['rnd', R(90)]);
      if (u === 9) want.push(['rnd', R(20)], ['rnd', R(30)]);
    }
    want.push(['poll']);
    expect(seq).toEqual(want);
  });

  it('the turn in the key is the byte TU as it is: a turn past 30 (200)', () => {
    const su = repl({ turn: 200, keyed: true });
    const r = run(su, [SP]);
    expect(r.next).toBe(11);
    expect(of(su, 'rndKey')).toHaveLength(203);
    expect(of(su, 'rndKey')[0]).toEqual(['rndKey', 'replacements', 200, 0, 0]);
    expect(json(r.waits)).toEqual([REPLACEMENTS]);
  });

  it('who receives: on the map or carried, the side\'s, infantry, cavalry, fleets, Draconians and wizards; not 147, 148', () => {
    const su = repl({ keyed: true }, (st) => {
      for (let type = 0; type <= 9; type++) onMap(st, 20 + type, 0, type, { type });
      onMap(st, 40, 1, 0); // Whitestone's
      unit(st, 41, { troops: 100, nation: 12, owner: 0 }); // off the map, not carried
      unit(st, 42, { troops: 100, nation: 12, owner: 0, carrying: 1 }); // carried
      onMap(st, 147, 0, 20);
      onMap(st, 148, 0, 21);
      onMap(st, 146, 0, 22);
      onMap(st, 202, 0, 23);
      onMap(st, 203, 0, 24); // past 202: never
    });
    run(su, [SP]);
    // The units with draws after their key.
    const got: number[] = [];
    let cur = -1;
    for (const e of su.ev) {
      if (e[0] === 'rndKey') cur = e[4] as number;
      else if (e[0] === 'rnd' && cur >= 0 && !got.includes(cur)) got.push(cur);
    }
    expect(got).toEqual([20, 21, 22, 28, 29, 42, 146, 202]);
    expect(troopsOf(su.st, 203)).toBe(100);
  });

  it('a unit skipped writes nothing; one that receives nothing still writes its troops and total (same values)', () => {
    const su = repl({ rnd: [NO_WIZARD, R(10), R(0), R(90)] }, (st) => {
      onMap(st, 5, 0, 3);
      st.poke(UN + 25, 0);
      setWord(st, totalAddr(0, 0), 1000);
    });
    const writes: number[] = [];
    const poke = su.st.poke.bind(su.st);
    su.st.poke = (a: number, v: number) => {
      writes.push(a);
      poke(a, v);
    };
    run(su, [SP]);
    // foot 1 + 0 × RND: gain 1. Then: rate 0, no foot (cavalry), no gain.
    expect(troopsOf(su.st, 5)).toBe(101);
    expect(word(su.st, totalAddr(0, 0))).toBe(1001);
    const su2 = repl({ rnd: [NO_WIZARD, R(10), R(0), R(90)] }, (st) => {
      onMap(st, 5, 0, 3, { type: 1 });
      st.poke(UN + 25, 0);
      setWord(st, totalAddr(0, 1), 1000);
    });
    const w2: number[] = [];
    const p2 = su2.st.poke.bind(su2.st);
    su2.st.poke = (a: number, v: number) => {
      w2.push(a);
      p2(a, v);
    };
    run(su2, [SP]);
    expect(troopsOf(su2.st, 5)).toBe(100);
    expect(w2).toEqual(expect.arrayContaining([arr(0, 5), arr(1, 5), totalAddr(0, 1), totalAddr(0, 1) + 1]));
    expect(w2.filter((a) => a >= MG && a < MG + 255 * 10 && (a - MG) % 255 !== 5)).toEqual([]);
  });

  it('the rate: 2 × level + UN + 25 + the unit\'s nation\'s status', () => {
    // Statuses 0 to 5 read UN+25 to UN+30.
    for (let status = 0; status <= 5; status++) {
      const su = repl({ rnd: [NO_WIZARD, R(10), TOP, R(90)] }, (st) => {
        onMap(st, 5, 0, 3, { nation: 20 });
        st.poke(TU + 607 + 20, 50 * status + (status < 5 ? 49 : 5));
        for (let k = 0; k <= 5; k++) st.poke(UN + 25 + k, 0);
        st.poke(UN + 25 + status, 3);
      });
      run(su, [SP]);
      // 1 + 3 × TOP, stored, is 4 less a unit: INT 3.
      expect(troopsOf(su.st, 5)).toBe(103);
    }
    // Nation 25 reads TU + 632 (status 2 here: UN+27).
    const su = repl({ rnd: [NO_WIZARD, R(10), R(50), R(90)] }, (st) => {
      onMap(st, 5, 0, 3, { nation: 25 });
      st.poke(TU + 632, 100);
      st.poke(UN + 25, 0);
      st.poke(UN + 27, 4);
    });
    run(su, [SP]);
    expect(troopsOf(su.st, 5)).toBe(103);
  });

  it('FAC: g = base + (foot + rate × RND) is stored before INT (1 + 1 × TOP stores as 2)', () => {
    const su = repl({ rnd: [NO_WIZARD, R(10), TOP, R(90)] }, (st) => {
      onMap(st, 5, 0, 3);
      st.poke(UN + 25, 1);
    });
    run(su, [SP]);
    expect(Math.floor(1 + 1 * TOP)).toBe(1);
    expect(troopsOf(su.st, 5)).toBe(102);
    // And 1 + 2 × TOP stores as 3.
    const su2 = repl({ rnd: [NO_WIZARD, R(10), TOP, R(90)] }, (st) => onMap(st, 5, 0, 3));
    run(su2, [SP]);
    expect(troopsOf(su2.st, 5)).toBe(103);
  });

  it('FAC: gain = g + the comparison is stored before INT (g = 4 less a unit, plus 1, stores as 5)', () => {
    const su = repl({ rnd: [NO_WIZARD, R(10), TOP, R(0)] }, (st) => {
      onMap(st, 5, 0, 3);
      st.poke(UN + 25, 3);
      setStatus(st, 2, 4);
    });
    run(su, [SP]);
    expect(Math.floor(1 + 3 * TOP + 1)).toBe(4);
    expect(troopsOf(su.st, 5)).toBe(105);
  });

  it('foot: 1 for infantry and Draconians, 0 for cavalry, fleets and wizards', () => {
    for (const [type, foot] of [[0, 1], [8, 1], [1, 0], [9, 0]] as const) {
      const su = repl({ rnd: [NO_WIZARD, R(10), R(0), R(90)] }, (st) => {
        onMap(st, 5, 0, 3, { type });
        st.poke(UN + 25, 0);
      });
      run(su, [SP]);
      expect(troopsOf(su.st, 5)).toBe(100 + foot);
    }
  });

  it('the conquered bonus: 1 more when 100 × RND (stored) is below 10 × the nations the side has conquered', () => {
    for (const [side, mine, theirs] of [[0, 4, 3], [1, 3, 4]] as const) {
      for (const [p, n, more] of [[19, 2, 1], [20, 2, 0], [39, 4, 1], [40, 4, 0]] as const) {
        const su = repl({ side, rnd: [NO_WIZARD, R(10), R(0), exact(p)] }, (st) => {
          onMap(st, 5, side, 3);
          st.poke(UN + 25 + side, 0);
          for (let k = 0; k < n; k++) setStatus(st, k, mine);
          setStatus(st, 5, theirs);
          setStatus(st, 6, theirs);
          setStatus(st, 24, theirs);
        });
        run(su, [SP]);
        expect(troopsOf(su.st, 5)).toBe(101 + more);
      }
    }
    // Nation 24 counts; 25 is not a nation.
    for (const [p, more] of [[9, 1], [19, 0]] as const) {
      const su = repl({ rnd: [NO_WIZARD, R(10), R(0), exact(p)] }, (st) => {
        onMap(st, 5, 0, 3);
        st.poke(UN + 25, 0);
        setStatus(st, 24, 4);
        st.poke(TU + 632, 200);
      });
      run(su, [SP]);
      expect(troopsOf(su.st, 5)).toBe(101 + more);
    }
  });

  it('a fortified square (9, 14, 15, 16, 18): INT(RND × 4) more, × 2 for a fleet; the roll is drawn everywhere', () => {
    for (let terrain = 0; terrain < 20; terrain++) {
      const su = repl({ rnd: [NO_WIZARD, TOP, R(0), R(90)] }, (st) => {
        onMap(st, 5, 0, 3, { at: [30, 30] });
        st.poke(UN + 25, 0);
        terrainAt(st, 30, 30, terrain);
      });
      run(su, [SP]);
      const fort = [9, 14, 15, 16, 18].includes(terrain);
      expect(troopsOf(su.st, 5)).toBe(101 + (fort ? 3 : 0));
      expect(draws(su)).toBe(4);
    }
    const fleet = repl({ rnd: [NO_WIZARD, TOP, R(99)] }, (st) => {
      onMap(st, 5, 0, 3, { at: [30, 30], type: 2 });
      st.poke(UN + 25, 0);
      terrainAt(st, 30, 30, 9);
    });
    run(fleet, [SP]);
    expect(troopsOf(fleet.st, 5)).toBe(101);
    expect(draws(fleet)).toBe(3);
  });

  it('a fleet: 1 more when 100 × RND (stored) is below rate × 12 + conquered × 2; no foot, no rate × RND', () => {
    // rate 2: 24; two conquered (status 4): 4; status 3 is not the Highlord's conquest.
    for (const [p, more] of [[27, 1], [28, 0]] as const) {
      const su = repl({ rnd: [NO_WIZARD, R(10), exact(p)] }, (st) => {
        onMap(st, 5, 0, 3, { type: 2 });
        st.poke(UN + 25, 2);
        setStatus(st, 0, 4);
        setStatus(st, 1, 4);
        setStatus(st, 2, 3);
      });
      run(su, [SP]);
      expect(troopsOf(su.st, 5)).toBe(100 + more);
      expect(draws(su)).toBe(3);
    }
  });

  it('the troops are cut to 511; the running total counts the gain before the cut; the total by troops - before', () => {
    const su = repl({ screen: true, rnd: [NO_WIZARD, R(10), R(50), R(90)] }, (st) => {
      onMap(st, 5, 0, 3, { troops: 510, item: 2, quality: 5 });
      setWord(st, totalAddr(0, 0), 600);
    });
    run(su, [SP]);
    expect(troopsOf(su.st, 5)).toBe(511);
    expect(su.st.peek(arr(1, 5)) % 128).toBe(2 + 15 * 5);
    expect(word(su.st, totalAddr(0, 0))).toBe(601);
    expect(su.log.filter((c) => c[0] === 'num').at(-1)).toEqual(['num', 2]);
  });

  it('the running total adds up over the units', () => {
    const su = repl({ screen: true, rnd: [NO_WIZARD, R(10), R(50), R(90), R(10), R(50), R(90)] }, (st) => {
      onMap(st, 5, 0, 3);
      onMap(st, 7, 0, 4);
    });
    run(su, [SP]);
    const nums = su.log.filter((c) => c[0] === 'num').map((c) => c[1]);
    expect(nums.slice(4, 9)).toEqual([0, 2, 2, 4, 4]);
  });

  it('a carried unit: slot 255, its square read from entry 255 + 180 × side', () => {
    // The Highlord's: Whitestone's slot 75's entry, here in a fortress.
    const hl = repl({ rnd: [NO_WIZARD, TOP, R(0), R(90)] }, (st) => {
      unit(st, 5, { troops: 100, nation: 12, owner: 0, carrying: 1 });
      st.poke(UN + 25, 0);
      occupy(st, 1, 75, 33, 7);
      terrainAt(st, 33, 7, 16);
    });
    run(hl, [SP]);
    expect(troopsOf(hl.st, 5)).toBe(104);
    // With that entry at (255, 255): the address wraps below $D000 and reads the stray hook.
    const off = repl({ rnd: [NO_WIZARD, TOP, R(0), R(90)] }, (st) => {
      unit(st, 5, { troops: 100, nation: 12, owner: 0, carrying: 1 });
      st.poke(UN + 25, 0);
      st.poke(TU + 94 + 9, 16);
      st.stray = () => 9;
    });
    run(off, [SP]);
    expect(troopsOf(off.st, 5)).toBe(104);
    // Whitestone's: the entry at $EE84, two map bytes: (x, y) = (3, 4), in a tower.
    const ws = repl({ side: 1, rnd: [NO_WIZARD, TOP, R(0), R(90)] }, (st) => {
      unit(st, 5, { troops: 100, nation: 14, owner: 1, carrying: 1 });
      st.poke(UN + 26, 0);
      st.poke(0xee84, 3);
      st.poke(0xee85, 4);
      terrainAt(st, 3, 4, 14);
    });
    expect(UD + 4 * (255 + 180)).toBe(0xee84);
    run(ws, [SP]);
    expect(troopsOf(ws.st, 5)).toBe(104);
  });

  it('the total\'s address uses the unit\'s type: TU + 46 + 2 × side + 4 × type', () => {
    const su = repl({ side: 1, rnd: [NO_WIZARD, R(10), R(50), R(90)] }, (st) => {
      onMap(st, 5, 1, 3, { type: 8 });
      setWord(st, totalAddr(1, 8), 65530);
    });
    run(su, [SP]);
    expect(word(su.st, totalAddr(1, 8))).toBe(65532);
  });
});

// ---- Part 11: the items -------------------------------------------------------------------------

const itemOf = (st: StateBlock, u: number) => (st.peek(arr(1, u)) % 128) % 15;

describe('Part 11: the awards by event', () => {
  /** Turn 1 (no replacements); units given as [u, fields]. */
  const award = (o: SetupOpts, units: [number, UnitFields][], prep: (st: StateBlock) => void = () => {}) =>
    setup({ turn: 1, side: 0, ...o }, (st) => {
      for (const [u, f] of units) unit(st, u, f);
      prep(st);
    });

  it('the events that award nothing: none of 18-19, 24, 28-34, 48-49, 58; 255; and Part 11 only marks', () => {
    for (const e of [0, 17, 20, 23, 25, 27, 35, 47, 50, 57, 254, 255]) {
      for (const side of [0, 1]) {
        const su = award({ side, hl: e, ws: e, screen: true }, [[37, { owner: side, slot: 0, at: [5, 5] }], [75, { owner: side, slot: 1, at: [5, 6] }], [3, { owner: side, slot: 2, at: [5, 7] }]]);
        expect(run(su, []).waits).toEqual([]);
        expect(itemOf(su.st, 37)).toBe(0);
        const i = su.log.findIndex((c) => c[0] === 'mark' && c[1] === 0x67f3);
        expect(su.log.slice(i)).toEqual([['mark', 0x67f3], ['call', 3549], ...END]);
      }
    }
  });

  it('31, the banners: to the side whose turn it is, either event; 0-3 and 9 take one, the rest are passed', () => {
    const list = [37, 38, 39, 40, 45, 46, 47, 48, 227, 230];
    for (const side of [0, 1]) {
      for (const o of [{ hl: 31 }, { ws: 31 }]) {
        const items = [0, 1, 2, 3, 9, 4, 8, 14, 5, 0];
        const su = award({ side, ...o }, list.map((u, i) => [u, { owner: side, item: items[i], quality: 2, troops: 300 }] as [number, UnitFields]), (st) => {
          unit(st, 49, { owner: side });
          st.poke(arr(6, 230), 3 * 7 + (1 - side));
        });
        expect(run(su, []).waits).toEqual([]); // none on the map: no display
        expect(list.map((u) => itemOf(su.st, u))).toEqual([4, 5, 6, 7, 8, 4, 8, 14, 5, 0]);
        expect(itemOf(su.st, 49)).toBe(0);
        // Quality and bit 8 kept.
        expect(su.st.peek(arr(1, 37))).toBe(128 + 30 + 4);
      }
    }
  });

  it('29, the knights\' armour: Whitestone\'s phase only, whatever the owner, to the doc\'s list', () => {
    const list = [...Array.from({ length: 15 }, (_, i) => 75 + i), 191, 192, 193, 194, 195, 196, 197, 200, 201, 202, 220, 222, 232, 237, 244];
    const not = [74, 90, 150, 190, 198, 199, 203, 221, 245];
    const su = award({ side: 1, ws: 29 }, [...list, ...not].map((u, i) => [u, { owner: i % 3 }] as [number, UnitFields]));
    run(su, []);
    for (const u of list) expect(itemOf(su.st, u)).toBe(14);
    for (const u of not) expect(itemOf(su.st, u)).toBe(0);
    const hl = award({ side: 0, ws: 29 }, [[75, { owner: 0 }]]);
    run(hl, []);
    expect(itemOf(hl.st, 75)).toBe(0);
  });

  it('29: 0 → 14, 1 → 11, 2 → 12, 3 → 13, 9 → 10; others passed', () => {
    const from = [0, 1, 2, 3, 9, 4, 5, 8, 10, 14];
    const to = [14, 11, 12, 13, 10, 4, 5, 8, 10, 14];
    const su = award({ side: 1, hl: 29 }, from.map((item, i) => [75 + i, { item, owner: 1, quality: 1 }] as [number, UnitFields]));
    run(su, []);
    expect(from.map((_, i) => itemOf(su.st, 75 + i))).toEqual(to);
  });

  it('30, the dragon armour: the Highlord\'s phase only, whatever the owner, units 0-28 and 245-254', () => {
    const list = [0, 1, 14, 28, 245, 250, 254];
    const not = [29, 30, 244];
    const su = award({ side: 0, hl: 30 }, [...list, ...not].map((u) => [u, { owner: 1 }] as [number, UnitFields]));
    run(su, []);
    for (const u of list) expect(itemOf(su.st, u)).toBe(14);
    for (const u of not) expect(itemOf(su.st, u)).toBe(0);
    const ws = award({ side: 1, hl: 30 }, [[0, { owner: 0 }]]);
    run(ws, []);
    expect(itemOf(ws.st, 0)).toBe(0);
    // 2 → 12; 0, 1, 3 → 14; above 3 (9 included) passed.
    const from = [0, 1, 2, 3, 4, 9, 13];
    const su2 = award({ side: 0, ws: 30 }, from.map((item, i) => [i, { item }] as [number, UnitFields]));
    run(su2, []);
    expect(from.map((_, i) => itemOf(su2.st, i))).toEqual([14, 14, 12, 14, 4, 9, 13]);
  });

  it('a unit on the map shows its award: HAS RECEIVED and the item\'s word, the PRESS line on row 24, its wait', () => {
    const su = award({ side: 1, ws: 31, screen: true }, [[37, { owner: 1, slot: 4, at: [20, 9], nation: 11, race: 5, ordinal: 1, item: 1 }]]);
    const r = run(su, [SP]);
    expect(json(r.waits)).toEqual([ARRIVAL]);
    const i = su.log.findIndex((c) => c[0] === 'mark' && c[1] === 0x67f3);
    expect(su.log.slice(i)).toEqual([
      ['mark', 0x67f3], ['call', 3549],
      ...displayHead(20, 9),
      ...plainLine(11, 1, 5, 0),
      ['vtab', 23], ['htab', 1], ['print', 'HAS RECEIVED '], ...wordCalls(142 + 5), ['print', '!!'],
      ...pressLine(24),
      ...END,
    ]);
  });

  it('the position is the unit\'s slot\'s (U7), on the side whose turn it is; x 255 or slot 255: no display', () => {
    // The slot's entry on the moving side, whatever the owner: Whitestone's slot 4 for a Highlord unit.
    const su = award({ side: 1, ws: 29, screen: true }, [[75, { owner: 0, slot: 4, at: [20, 9] }]], (st) => occupy(st, 1, 4, 31, 12));
    run(su, [SP]);
    expect(su.log).toContainEqual(['poke', 8, 31]);
    const off = award({ side: 1, ws: 29, screen: true }, [[75, { owner: 1 }]], (st) => st.poke(arr(7, 75), 6));
    expect(run(off, []).waits).toEqual([]);
    expect(itemOf(off.st, 75)).toBe(14);
  });

  it('a computer side: the award shown with mark 0x5D21 and the pause, no wait', () => {
    const su = award({ side: 0, hl: 30, screen: true, computer: true }, [[3, { owner: 0, slot: 2, at: [7, 7], type: 8 }]]);
    expect(run(su, []).waits).toEqual([]);
    const i = su.log.findIndex((c) => c[0] === 'print' && c[1] === '!!');
    expect(su.log.slice(i + 1)).toEqual([...computerEnd, ...END]);
  });

  it('the two events in order, hl then ws', () => {
    const su = award({ side: 1, hl: 29, ws: 31 }, [[37, { owner: 1, item: 0 }], [80, { owner: 1, item: 0 }]], (st) => {
      st.poke(arr(6, 37), 1);
    });
    run(su, []);
    // 37 is not on the armour list; the banner after: 4. 80: armour 14, then not on the banners' list.
    expect(itemOf(su.st, 37)).toBe(4);
    expect(itemOf(su.st, 80)).toBe(14);
    // Unit 230 (both lists? no): a unit on both - none. The order shows on the screen.
    const both = award({ side: 1, hl: 31, ws: 29, screen: true }, [[37, { owner: 1, slot: 0, at: [5, 5] }], [75, { owner: 1, slot: 1, at: [6, 6] }]]);
    run(both, [SP, SP]);
    const words = both.log.filter((c) => c[0] === 'poke' && c[1] === 0 && (c[2] as number) >= 142).map((c) => c[2]);
    expect(words).toEqual([146, 156]);
  });
});

describe('Part 11: the front line (the gnome, the orbs, the medallion, the lance)', () => {
  /** A side's units in its slot list, each [slot, u, fields]; the last used slot. */
  const front = (o: SetupOpts, units: [number, number, UnitFields][], last: number, prep: (st: StateBlock) => void = () => {}) =>
    setup({ turn: 1, side: 1, ...o }, (st) => {
      const side = o.side ?? 1;
      for (const [sl, u, f] of units) unit(st, u, { troops: 150, owner: side, slot: sl, at: [10 + sl, 20], ...f });
      st.poke(TU + 332 + side, last);
      prep(st);
    });
  const near = (d: number) => (): SearchHit[] => [{ slot: 9, distance: d }, { slot: 3, distance: 1 }];

  it('34, the gnome: to the first unit with an enemy 2 or 3 squares away and none next to it; one unit', () => {
    const su = front({ ws: 34, search: (p) => (p.originSlot === 1 ? near(2)() : near(1)()) }, [[0, 60, {}], [1, 61, {}], [2, 62, {}]], 2);
    run(su, spaces(5));
    expect([60, 61, 62].map((u) => itemOf(su.st, u))).toEqual([0, 1, 0]);
    expect(su.searchCalls.map((p) => p.originSlot)).toEqual([0, 1]);
    expect(su.zocCalls).toEqual([[1, 10, 20], [1, 11, 20]]);
    expect(draws(su)).toBe(2);
  });

  it('the search\'s eleven fields', () => {
    const su = front({ ws: 34 }, [[5, 60, { at: [33, 17] }]], 5);
    run(su, spaces(5));
    expect(su.searchCalls).toEqual([{
      originSlot: 5, originSide: 1, targetSide: 0, x: 33, y: 17, budget: 99, facing: 0, arcTest: 128, range: 4, defaultHeight: 5, stopAtFirst: 0,
    }]);
    const hl = front({ side: 0, hl: 18 }, [[2, 60, { at: [3, 4] }]], 2);
    run(hl, spaces(5));
    expect(hl.searchCalls[0]).toMatchObject({ originSlot: 2, originSide: 0, targetSide: 1, x: 3, y: 4 });
    expect(hl.zocCalls).toEqual([[0, 3, 4]]);
  });

  it('the orbs: 24, 32, 33 Whitestone\'s, 18, 48, 49 the Highlord\'s; each only in its side\'s phase', () => {
    for (const [e, side] of [[24, 1], [32, 1], [33, 1], [18, 0], [48, 0], [49, 0]] as const) {
      for (const phase of [0, 1]) {
        const su = front({ side: phase, ws: e, search: near(3) }, [[0, 60, {}]], 0);
        run(su, spaces(5));
        expect(itemOf(su.st, 60)).toBe(phase === side ? 2 : 0);
      }
    }
    // 34 (gnome), 19 (medallion), 28 and 58 (lance) are Whitestone's.
    for (const [e, item] of [[34, 1], [19, 3], [28, 9], [58, 9]] as const) {
      const ws = front({ side: 1, hl: e, search: (p) => (e === 28 || e === 58 ? [] : near(2)()) }, [[0, 60, {}]], 0);
      run(ws, spaces(5));
      expect(itemOf(ws.st, 60)).toBe(item);
      const hl = front({ side: 0, hl: e, search: near(2) }, [[0, 60, {}]], 0);
      run(hl, spaces(5));
      expect(itemOf(hl.st, 60)).toBe(0);
    }
  });

  it('who may receive: an item of none, banner or armour; infantry, cavalry, leaders, Draconians', () => {
    for (let item = 0; item <= 14; item++) {
      const su = front({ ws: 34, search: near(2) }, [[0, 60, { item }]], 0);
      run(su, spaces(5));
      const ok = [0, 4, 14].includes(item);
      expect(itemOf(su.st, 60)).toBe(ok ? item + 1 + (item === 4 ? 0 : 0) - (item === 14 ? 4 : 0) : item);
    }
    for (let type = 0; type <= 9; type++) {
      const su = front({ ws: 34, search: near(2) }, [[0, 60, { type }]], 0);
      run(su, spaces(5));
      expect(itemOf(su.st, 60)).toBe([0, 1, 7, 8].includes(type) ? 1 : 0);
      expect(su.zocCalls.length).toBe([0, 1, 7, 8].includes(type) ? 1 : 0);
    }
  });

  it('a gnome to a banner makes 5, to armour 11; an orb to them 6 and 12; a medallion 7 and 13', () => {
    for (const [e, from, to] of [[34, 4, 5], [34, 14, 11], [24, 4, 6], [24, 14, 12], [19, 4, 7], [19, 14, 13]] as const) {
      const su = front({ ws: e, search: near(2), rnd: [NO_WIZARD, 0] }, [[0, 60, { item: from }]], 0);
      run(su, spaces(5));
      expect(itemOf(su.st, 60)).toBe(to);
    }
  });

  it('an enemy next to the unit (the zone\'s total) or fewer than 99 troops: not searched', () => {
    const su = front({ ws: 34, search: near(2), zoc: (s, x) => (x === 10 ? 1 : 0) }, [[0, 60, {}], [1, 61, { troops: 98 }], [2, 62, { troops: 99 }]], 2);
    run(su, spaces(5));
    expect(su.searchCalls.map((p) => p.originSlot)).toEqual([2]);
    expect(itemOf(su.st, 62)).toBe(1);
    expect(su.zocCalls).toHaveLength(3);
  });

  it('the fallback: no taker in the loop, the item goes to the last unit searched', () => {
    const su = front({ ws: 34, search: near(1) }, [[0, 60, {}], [1, 61, {}], [2, 62, { troops: 50 }]], 2);
    run(su, spaces(5));
    expect([60, 61, 62].map((u) => itemOf(su.st, u))).toEqual([0, 1, 0]);
    // With no enemy at all, the same.
    const none = front({ ws: 34 }, [[0, 60, {}], [1, 61, {}]], 1);
    run(none, spaces(5));
    expect([60, 61].map((u) => itemOf(none.st, u))).toEqual([0, 1]);
    // Its draw is made (its result unused).
    expect(draws(none)).toBe(2);
  });

  it('the fallback with none searched: the first unit that passed the type test', () => {
    const su = front({ ws: 34, zoc: () => 1 }, [[0, 60, { item: 5 }], [1, 61, { type: 2 }], [2, 62, {}], [3, 63, {}]], 3);
    run(su, spaces(5));
    expect([60, 61, 62, 63].map((u) => itemOf(su.st, u))).toEqual([5, 0, 1, 0]);
    // No unit at all: nothing, no draw.
    const empty = front({ ws: 34 }, [], 3);
    run(empty, spaces(5));
    expect(draws(empty)).toBe(1);
  });

  it('the loop: slots 0 to TU + 332 + side, the empty ones passed; at least slot 0', () => {
    const su = front({ ws: 34, search: near(1) }, [[1, 61, {}], [4, 64, {}], [5, 65, {}]], 4);
    run(su, spaces(5));
    expect(su.searchCalls.map((p) => p.originSlot)).toEqual([1, 4]);
    expect(itemOf(su.st, 64)).toBe(1);
    const zero = front({ ws: 34, search: near(2) }, [[0, 60, {}], [1, 61, {}]], 0);
    run(zero, spaces(5));
    expect(zero.searchCalls.map((p) => p.originSlot)).toEqual([0]);
    // The Highlord's byte is TU + 332.
    const hl = front({ side: 0, hl: 18, search: near(1) }, [[0, 60, {}], [1, 61, {}], [2, 62, {}]], 0, (st) => st.poke(TU + 333, 2));
    run(hl, spaces(5));
    expect(hl.searchCalls.map((p) => p.originSlot)).toEqual([0]);
  });

  it('the lance (28, 58): to the first unit with no enemy within 3; else the fallback', () => {
    const su = front({ ws: 28, search: (p) => (p.originSlot === 1 ? [] : near(2)()) }, [[0, 60, {}], [1, 61, { item: 4 }], [2, 62, { item: 14 }]], 2);
    run(su, spaces(5));
    expect([60, 61, 62].map((u) => itemOf(su.st, u))).toEqual([0, 8, 14]);
    expect(draws(su)).toBe(1);
    const fb = front({ hl: 58, search: near(3) }, [[0, 60, {}], [1, 61, { item: 14 }]], 1);
    run(fb, spaces(5));
    expect([60, 61].map((u) => itemOf(fb.st, u))).toEqual([0, 10]);
    expect(draws(fb)).toBe(1);
  });

  it('the medallion (19): on to more units while given ≤ 4 × RND; the gnome and orbs stop at one', () => {
    const units: [number, number, UnitFields][] = [[0, 60, {}], [1, 61, {}], [2, 62, {}], [3, 63, {}]];
    // given 1 > 4 × 0.25 is false: on; given 2 > 4 × (0.5 less a unit) stops.
    const su = front({ ws: 19, search: near(2), rnd: [NO_WIZARD, 0.25, 0.5 - 2 ** -33] }, units, 3);
    run(su, spaces(9));
    expect(units.map(([, u]) => itemOf(su.st, u))).toEqual([3, 3, 0, 0]);
    expect(draws(su)).toBe(3);
    // 0.25 less a unit: stops at the first.
    const one = front({ ws: 19, search: near(2), rnd: [NO_WIZARD, 0.25 - 2 ** -34] }, units, 3);
    run(one, spaces(9));
    expect(units.map(([, u]) => itemOf(one.st, u))).toEqual([3, 0, 0, 0]);
    // The orb with RND 0.99: one unit all the same.
    const orb = front({ ws: 24, search: near(2), rnd: [NO_WIZARD, 0.99] }, units, 3);
    run(orb, spaces(9));
    expect(units.map(([, u]) => itemOf(orb.st, u))).toEqual([2, 0, 0, 0]);
  });

  it('the medallion\'s fallback: to the last unit searched, even one that got it (a banner lost)', () => {
    const units: [number, number, UnitFields][] = [[0, 60, { item: 4 }], [1, 61, { item: 14 }]];
    const su = front({ ws: 19, search: near(2), rnd: [NO_WIZARD, 0.99, 0.99, 0.99] }, units, 1);
    run(su, spaces(9));
    // 60: 4 → 7. 61: 14 → 13, then the fallback: 13 → 3.
    expect(units.map(([, u]) => itemOf(su.st, u))).toEqual([7, 3]);
    expect(draws(su)).toBe(4);
  });

  it('each item given shows its unit: the wait and the poll before it, the draw after it', () => {
    const su = front({ ws: 34, search: near(2), screen: true }, [[0, 60, {}]], 0);
    const r = run(su, [SP]);
    expect(json(r.waits)).toEqual([ARRIVAL]);
    const seq = su.ev.filter((e) => ['poll', 'rnd', 'search'].includes(e[0] as string)).map((e) => e[0]);
    expect(seq).toEqual(['rnd', 'search', 'poll', 'rnd']);
    expect(su.log).toContainEqual(['print', 'HAS RECEIVED ']);
  });

  it('comparison mode: Part 11\'s draws come after unit 202\'s rndKey (turn 2 on), with no key of their own', () => {
    const su = front({ ws: 34, turn: 5, keyed: true, search: near(2) }, [[0, 60, {}]], 0);
    run(su, spaces(5));
    const tail = su.ev.filter((e) => e[0] === 'rndKey' || e[0] === 'rnd').slice(-2);
    expect(tail).toEqual([['rndKey', 'replacements', 5, 1, 202], ['rnd', NO_WIZARD]]);
    const t1 = front({ ws: 34, keyed: true, search: near(2) }, [[0, 60, {}]], 0);
    run(t1, spaces(5));
    expect(of(t1, 'rndKey')).toEqual([]);
  });
});

// ---- A whole phase: headless, the computer Highlord, the classic polls, what A writes -----------

/**
 * The Highlord's phase on turn 8 with an orb (event 18): Draconian 0 arrives at Neraka, where unit
 * 6 stands (slot 1); units 5 and 6 and the new arrival receive replacements; the orb goes to unit
 * 5 (slot 0), which has an enemy 2 squares away. Option 1 scales the arrival's troops.
 */
function wholePhase(st: StateBlock): void {
  setStatus(st, 12, 0);
  setStatus(st, 3, 4);
  st.poke(TU + 330, 1);
  for (let i = 0; i < 98; i++) st.poke(NA + i, 0xee);
  draconian(st, 0);
  onMap(st, 5, 0, 0, { at: [30, 30], troops: 200 });
  onMap(st, 6, 0, 1, { at: [41, 21], troops: 120, type: 1 });
  terrainAt(st, 30, 30, 16);
  st.poke(TU + 332, 2);
  setWord(st, totalAddr(0, 0), 5000);
  setWord(st, totalAddr(0, 1), 4000);
  setWord(st, totalAddr(0, 8), 3000);
  for (let i = 0; i < 4; i++) st.poke(UN + i, 0xcc);
}
const WHOLE_RND = [NO_WIZARD, R(50), R(40), R(5), R(60), R(30), R(20), R(70), R(80), R(10), R(99), 0.1];
const wholeOpts = (o: SetupOpts = {}): SetupOpts => ({ side: 0, turn: 8, hl: 18, rnd: WHOLE_RND, search: (p) => (p.originSlot === 0 ? [{ slot: 4, distance: 2 }] : []), ...o });

describe('a whole phase', () => {
  it('the human Highlord: arrival, replacements and the orb, with their waits', () => {
    const su = setup({ ...wholeOpts(), screen: true }, wholePhase);
    const r = run(su, spaces(3));
    expect(r.next).toBe(11);
    expect(json(r.waits)).toEqual([ARRIVAL, REPLACEMENTS, ARRIVAL]);
    expect(r.keysLeft).toBe(0);
    expect(arrivedAt(su.st, 0)).toEqual([41, 21]);
    expect(itemOf(su.st, 5)).toBe(2);
    expect(draws(su)).toBe(11); // Part 4; three for each of units 0, 5 and 6; the orb's
  });

  it('headless: the same waits, draws, calls to the map routines and state block as with a screen', () => {
    // One at a time: each setup spies on the map routines afresh.
    const a = setup({ ...wholeOpts(), screen: true }, wholePhase);
    const ra = run(a, spaces(3));
    const b = setup(wholeOpts(), wholePhase);
    const rb = run(b, spaces(3));
    expect(json(rb.waits)).toEqual(json(ra.waits));
    expect(rb.next).toBe(ra.next);
    expect(b.ev).toEqual(a.ev);
    expect(b.st.bytes).toEqual(a.st.bytes);
    expect(b.log.filter((c) => c[0] !== 'placeUnit')).toEqual([]);
  });

  it('the computer Highlord: no wait and no poll; the same state but for the level\'s two', () => {
    const su = setup({ ...wholeOpts(), computer: true, screen: true }, wholePhase);
    const r = run(su, []);
    expect(r.waits).toEqual([]);
    expect(r.next).toBe(11);
    expect(of(su, 'poll')).toEqual([]);
    expect(su.log.filter((c) => c[0] === 'mark' && c[1] === 0x5d21)).toHaveLength(2);
    expect(su.log.filter((c) => c[0] === 'work')).toEqual([]);
    expect(su.log.filter((c) => c[0] === 'num')).toEqual([]);
  });

  it('the classic game: each wait\'s poll is a draw of ctx.rnd, just before the wait', () => {
    const su = setup({ side: 1, turn: 1, pollsDraw: true, rnd: [NO_WIZARD, 0.1, 0.2, 0.3, 0.4] }, knights);
    const gen = reinforcementPhase(su.ctx, { fromMap: false, afterNews: false });
    gen.next(0);
    expect(su.draws()).toBe(2);
    gen.next(KEY_A);
    expect(su.draws()).toBe(3);
    gen.next(SP);
    gen.next(SP);
    expect(gen.next(SP)).toEqual({ done: true, value: 11 });
    expect(su.draws()).toBe(5);
  });

  it('the state block: only the bytes the doc\'s write table lists are written', () => {
    const su = setup(wholeOpts(), wholePhase);
    const before = su.st.bytes.slice();
    const written = new Set<number>();
    const poke = su.st.poke.bind(su.st);
    su.st.poke = (a: number, v: number) => {
      written.add(a);
      poke(a, v);
    };
    run(su, spaces(3));
    const allowed = new Set<number>();
    for (let i = 0; i <= 97; i++) allowed.add(NA + i);
    allowed.add(UN + 0); // the listing of (41, 21): unit 6's slot
    // The arrival of 0 in slot 2.
    for (const a of [entryOf(0, 2), entryOf(0, 2) + 1, entryOf(0, 2) + 2, arr(9, 0), arr(6, 0), arr(7, 0), SL + 2, MAP + 70 * 21 + 41]) allowed.add(a);
    // The troops of 0, 5 and 6 (the arrival's and the replacements'), the orb to 5.
    for (const u of [0, 5, 6]) {
      allowed.add(arr(0, u));
      allowed.add(arr(1, u));
    }
    for (const type of [0, 1, 8]) {
      allowed.add(totalAddr(0, type));
      allowed.add(totalAddr(0, type) + 1);
    }
    expect([...written].filter((a) => !allowed.has(a)).map((a) => a.toString(16))).toEqual([]);
    const changed: number[] = [];
    for (let i = 0; i < before.length; i++) if (before[i] !== su.st.bytes[i]) changed.push(0xd000 + i);
    expect(changed.filter((a) => !allowed.has(a))).toEqual([]);
    expect(su.st.peek(UN + 0)).toBe(1);
    expect(su.st.peek(UN + 1)).toBe(0xcc);
    expect(su.st.peek(0xfca7)).toBe(before[0xfca7 - 0xd000]);
  });

  it('the state block, whatever the side, turn and draws: every byte written lies in a region of the doc\'s write table', () => {
    const regions: [number, number][] = [
      [NA, NA + 97], [UN, UN + 1], [UD, UD + 4 * 360 - 1], [SL, SL + 359], [MAP, MAP + 70 * 48 - 1], [TU + 46, TU + 46 + 4 * 9 + 3],
      ...[0, 1, 6, 7, 9].map((k) => [arr(k, 0), arr(k, 254)] as [number, number]),
    ];
    let seen = 0;
    for (const side of [0, 1]) {
      for (const turn of [3, 8, 20]) {
        for (const fill of [0, 0.5, 0.99]) {
          const su = setup(wholeOpts({ side, turn, fill }), wholePhase);
          const written = new Set<number>();
          const poke = su.st.poke.bind(su.st);
          su.st.poke = (a: number, v: number) => {
            written.add(a);
            poke(a, v);
          };
          run(su, spaces(3));
          seen += written.size;
          const outside = [...written].filter((a) => a !== 0xfca7 && !regions.some(([lo, hi]) => a >= lo && a <= hi));
          expect(outside.map((a) => a.toString(16)), `side ${side}, turn ${turn}, fill ${fill}`).toEqual([]);
        }
      }
    }
    expect(seen).toBeGreaterThan(0);
  });

  it('main memory: written only by the screen\'s calls, the pokes only the doc\'s; not RNDSEED, not 880', () => {
    const su = setup({ ...wholeOpts(), screen: true, watchRam: true }, wholePhase);
    const ram = su.real!.ram;
    for (const a of [0xc9, 0xca, 0xcb, 0xcc, 0xcd, 880]) ram[a] = 0x5a;
    su.watch!.ram = ram.slice();
    run(su, spaces(3));
    expect(su.watch!.direct).toEqual([]);
    const pokes = new Set(su.log.filter((c) => c[0] === 'poke').map((c) => c[1] as number));
    const allowed = [32, 33, 34, 35, 3225, 801, 798, 837, 843, 8, 9, 251, 235, 0, 44, 45];
    expect([...pokes].filter((a) => !allowed.includes(a))).toEqual([]);
    for (const a of [0xc9, 0xca, 0xcb, 0xcc, 0xcd, 880]) expect(ram[a]).toBe(0x5a);
    expect(ram[9]).toBe(11);
  });

  it('two starts on one context do the same: nothing kept between them', () => {
    const a = setup({ side: 1, turn: 1 }, knights);
    const first = run(a, spaces(3));
    const b = setup({ side: 1, turn: 1 }, knights);
    run(b, spaces(3));
    const second = runModule(reinforcementPhase, b.ctx, spaces(3));
    expect(json(first.waits)).toHaveLength(3);
    // The knights arrived already: nothing comes the second time.
    expect(second.waits).toEqual([]);
    expect(second.next).toBe(11);
  });
});

describe('playing on past turn 30', () => {
  it('turn 200: the replacements and the awards as on any turn', () => {
    const su = setup({ ...wholeOpts({ turn: 200, keyed: true }), screen: true }, wholePhase);
    const r = run(su, spaces(3));
    expect(json(r.waits)).toEqual([ARRIVAL, REPLACEMENTS, ARRIVAL]);
    expect(of(su, 'rndKey')[202]).toEqual(['rndKey', 'replacements', 200, 0, 202]);
    expect(itemOf(su.st, 5)).toBe(2);
    expect(troopsOf(su.st, 5)).toBeGreaterThan(200);
  });
});

// ---- More cases: the searches' edges, the values carried between parts, the items' lists --------

describe('more of Part 2 and the values carried between parts', () => {
  it('the search\'s room test uses the type of unit 0 when Parts 4 and 5 left u at 0 (read in the search)', () => {
    // Neraka holds Whitestone; nation 6's capital holds 5 of the Highlord's units and no neighbour.
    const crowded = (st: StateBlock) => {
      occupy(st, 1, 3, 41, 21);
      setStatus(st, 6, 0);
      for (let i = 0; i < 5; i++) occupy(st, 0, 20 + i, ...CAPITALS[6]!);
      for (let d = 0; d < 8; d++) terrainAt(st, CAPITALS[6]![0] + DX[d]!, CAPITALS[6]![1] + DY[d]!, 11);
      for (const u of [210, 211, 212]) unit(st, u, { type: 6 });
    };
    // Unit 0 a wizard by its type (and unit 1 not): room for up to 9.
    const su = setup({ side: 0, turn: 1, hl: 56, rnd: [NO_WIZARD, third(1)] }, (st) => {
      crowded(st);
      unit(st, 0, { type: 9, owner: 0 });
      unit(st, 1, { type: 0, owner: 0 });
    });
    run(su, spaces(5));
    expect(arrivedAt(su.st, 211)).toEqual(CAPITALS[6]);
  });

  it('a capital holding the enemy, and no other nation: no square (found 2)', () => {
    const [cx, cy] = CAPITALS[14]!;
    const su = dragonSetup((st) => {
      setStatus(st, 14, 1);
      occupy(st, 0, 7, cx, cy);
    });
    expect(run(su, spaces(5)).waits).toEqual([]);
    expect(arrivedAt(su.st, 203)).toBeUndefined();
  });

  it('the last nation of the list is tried (Whitestone\'s 12); nothing past it', () => {
    const su = dragonSetup((st) => setStatus(st, 12, 1));
    run(su, spaces(5));
    expect(arrivedAt(su.st, 203)).toEqual(CAPITALS[12]);
    // NA + 98 (past Whitestone's list) is never read as a nation: 25 there, with status 1 and its
    // "capital" at NA + 50 and 51, brings nothing.
    const past = dragonSetup((st) => {
      st.poke(NA + 98, 25);
      st.poke(TU + 632, 50);
    });
    expect(run(past, spaces(5)).waits).toEqual([]);
    expect(of(past, 'list')).toEqual([]);
  });

  it('no ninth direction: after NW the next nation, even when TU + 696 and TU + 704 would give a square', () => {
    const [cx, cy] = CAPITALS[14]!;
    const su = dragonSetup((st) => {
      setStatus(st, 14, 1);
      occupy(st, 1, 7, cx, cy);
      occupy(st, 1, 8, cx, cy);
      for (let d = 0; d < 8; d++) terrainAt(st, cx + DX[d]!, cy + DY[d]!, 11);
      st.poke(TU + 704, 3); // with TU + 696 (1): a "ninth" step of (0, +2)
    });
    expect(run(su, spaces(5)).waits).toEqual([]);
    expect(of(su, 'list')).toEqual([['list', cx, cy]]);
  });

  it('all eight passed, the last an enemy square of one unit: still no square', () => {
    const [cx, cy] = CAPITALS[14]!;
    const su = dragonSetup((st) => {
      setStatus(st, 14, 1);
      occupy(st, 1, 7, cx, cy);
      occupy(st, 1, 8, cx, cy);
      for (let d = 0; d < 7; d++) terrainAt(st, cx + DX[d]!, cy + DY[d]!, 11);
      occupy(st, 0, 4, cx - 1, cy - 1);
    });
    expect(run(su, spaces(5)).waits).toEqual([]);
    expect(arrivedAt(su.st, 203)).toBeUndefined();
  });

  it('x = 0 is on the map: a capital at (1, 5) with N to S passed takes SW, (0, 6)', () => {
    const su = dragonSetup((st) => {
      setStatus(st, 14, 1);
      occupy(st, 1, 7, 1, 5);
      occupy(st, 1, 8, 1, 5);
      for (let d = 0; d < 5; d++) terrainAt(st, 1 + DX[d]!, 5 + DY[d]!, 7);
    });
    useFile(su, fileWithCapital(14, [1, 5]));
    run(su, spaces(5));
    expect(arrivedAt(su.st, 203)).toEqual([0, 6]);
  });

  it('Part 4: 100 × RND, not 99 × RND: just above 0.2 is no wizard', () => {
    const v = rep(0.201);
    const su = setup({ side: 0, turn: 1, rnd: [v, third(0)] }, (st) => {
      setStatus(st, 12, 0);
      unit(st, 213, { troops: 5, type: 9 });
    });
    run(su, spaces(5));
    expect(draws(su)).toBe(1);
  });

  it('Part 6\'s tries start again at 0 after Part 4\'s 21', () => {
    const su = setup({ side: 0, turn: 1, hl: 56, rnd: [R(5), ...Array(21).fill(third(0)), third(0), third(1)] }, (st) => {
      for (let u = 213; u <= 215; u++) unit(st, u, { type: 9, owner: 0, troops: 3 });
      unit(st, 210, { type: 6, owner: 0 });
      unit(st, 211, { type: 6 });
    });
    run(su, spaces(5));
    expect(arrivedAt(su.st, 211)).toEqual([41, 21]);
  });

  it('no free slot: Soth\'s units and a citadel take slot H of their own troops (300: slot 1)', () => {
    const full = (st: StateBlock) => {
      for (let s = 0; s <= 179; s++) occupy(st, 0, s, 60, 40, 250);
    };
    const soth = setup({ side: 0, turn: 1, hl: 55 }, (st) => {
      full(st);
      unit(st, 147, { troops: 300 });
      unit(st, 148, { owner: 0 });
      unit(st, 243, { owner: 0 });
    });
    run(soth, spaces(5));
    expect(soth.st.peek(arr(7, 147))).toBe(1);
    const cit = setup({ side: 0, turn: 1, hl: 56, rnd: [NO_WIZARD, third(1)] }, (st) => {
      full(st);
      unit(st, 211, { troops: 300, type: 6 });
    });
    run(cit, spaces(5));
    expect(cit.st.peek(arr(7, 211))).toBe(1);
  });

  it('Part 8: U3 of 127 is nation 31, not carrying (arrives); 128 is carrying (passed)', () => {
    const su = setup({ side: 0, turn: 1 }, (st) => {
      unit(st, 0, { troops: 80, type: 8 });
      st.poke(arr(3, 0), 128);
      unit(st, 1, { troops: 80, type: 8 });
      st.poke(arr(3, 1), 127);
    });
    run(su, spaces(5));
    expect(arrivedAt(su.st, 0)).toBeUndefined();
    expect(arrivedAt(su.st, 1)).toEqual([41, 21]);
  });

  it('a crowded square (35 units) writes TU+1 through UN + 34, and Part 11 reads the side again', () => {
    const [cx, cy] = CAPITALS[14]!;
    const su = setup({ side: 1, turn: 1, hl: 31, rnd: [R(5), third(0)] }, (st) => {
      setStatus(st, 14, 1);
      for (let i = 0; i < 35; i++) occupy(st, 1, i, cx, cy);
      unit(st, 216, { troops: 5, type: 9 });
      unit(st, 37, { owner: 1 });
    });
    run(su, spaces(5));
    expect(su.st.peek(TU + 1)).toBe(34);
    expect(su.st.peek(TU)).toBe(33);
    expect(arrivedAt(su.st, 216)).toEqual([cx, cy - 1]);
    // The banners go to the units of side 34: none.
    expect(itemOf(su.st, 37)).toBe(0);
  });
});

describe('more of Part 10', () => {
  const repl = (o: SetupOpts, prep: (st: StateBlock) => void = () => {}) =>
    setup({ side: 0, turn: 8, ...o }, (st) => {
      setStatus(st, 12, 0);
      setStatus(st, 14, 1);
      prep(st);
    });

  it('a computer Whitestone (UN+21): no running total and no wait; level 1 adds 2 to the rate, not 3', () => {
    const su = repl({ side: 1, computer: true, screen: true, rnd: [NO_WIZARD, R(10), R(45), R(90)] }, (st) => onMap(st, 5, 1, 3));
    expect(run(su, []).waits).toEqual([]);
    expect(su.log.filter((c) => c[0] === 'work')).toEqual([]);
    // rate 4: 1 + 4 × 0.4525 = 2.81.
    expect(troopsOf(su.st, 5)).toBe(102);
    // UN+19 is not Whitestone's flag.
    const not = repl({ side: 1 }, (st) => st.poke(UN + 19, 1));
    expect(json(run(not, [SP]).waits)).toEqual([REPLACEMENTS]);
  });

  it('off the map: U3 of 128 (carried, nation 0) receives; 127 (nation 31, not carried) does not', () => {
    const su = repl({ keyed: true }, (st) => {
      unit(st, 5, { troops: 100, owner: 0 });
      st.poke(arr(3, 5), 128);
      setStatus(st, 0, 0);
      unit(st, 6, { troops: 100, owner: 0 });
      st.poke(arr(3, 6), 127);
    });
    run(su, [SP]);
    expect(troopsOf(su.st, 5)).toBeGreaterThan(100);
    expect(troopsOf(su.st, 6)).toBe(100);
  });

  it('the rolls are 100 × RND, not 101 × RND: 27.9 is below a fleet\'s 28, 19.9 below 20', () => {
    const fleet = repl({ rnd: [NO_WIZARD, R(10), rep(0.279)] }, (st) => {
      onMap(st, 5, 0, 3, { type: 2 });
      setStatus(st, 0, 4);
      setStatus(st, 1, 4);
    });
    run(fleet, [SP]);
    expect(troopsOf(fleet.st, 5)).toBe(101);
    const foot = repl({ rnd: [NO_WIZARD, R(10), R(0), rep(0.199)] }, (st) => {
      onMap(st, 5, 0, 3);
      st.poke(UN + 25, 0);
      setStatus(st, 0, 4);
      setStatus(st, 1, 4);
    });
    run(foot, [SP]);
    expect(troopsOf(foot.st, 5)).toBe(102);
  });

  it('troops reaching 256 set bit 8 of U1 (the high byte by 256)', () => {
    const su = repl({ rnd: [NO_WIZARD, R(10), R(0), R(90)] }, (st) => {
      onMap(st, 5, 0, 3, { troops: 255, item: 3, quality: 1 });
      st.poke(UN + 25, 0);
    });
    run(su, [SP]);
    expect(su.st.peek(arr(0, 5))).toBe(0);
    expect(su.st.peek(arr(1, 5))).toBe(128 + 15 + 3);
  });
});

describe('more of Part 11', () => {
  const award = (o: SetupOpts, units: [number, UnitFields][], prep: (st: StateBlock) => void = () => {}) =>
    setup({ turn: 1, side: 0, ...o }, (st) => {
      for (const [u, f] of units) unit(st, u, f);
      prep(st);
    });
  const front = (o: SetupOpts, units: [number, number, UnitFields][], last: number) =>
    setup({ turn: 1, side: 1, ...o }, (st) => {
      const side = o.side ?? 1;
      for (const [sl, u, f] of units) unit(st, u, { troops: 150, owner: side, slot: sl, at: [10 + sl, 20], ...f });
      st.poke(TU + 332 + side, last);
    });

  it('the banners\' list exactly: 37-40, 45-48, 227, 230, and none of their neighbours', () => {
    const list = [37, 38, 39, 40, 45, 46, 47, 48, 227, 230];
    const others = [36, 41, 44, 49, 226, 228, 229, 231];
    const su = award({ side: 1, ws: 31 }, [...list, ...others].map((u) => [u, { owner: 1 }] as [number, UnitFields]));
    run(su, []);
    expect(list.map((u) => itemOf(su.st, u))).toEqual(list.map(() => 4));
    expect(others.map((u) => itemOf(su.st, u))).toEqual(others.map(() => 0));
  });

  it('the banners and the dragon armour end their award: no front line after them', () => {
    for (const e of [31, 30]) {
      const su = front({ side: 0, hl: e, search: () => [{ slot: 9, distance: 2 }] }, [[0, 60, {}]], 0);
      run(su, spaces(5));
      expect(itemOf(su.st, 60)).toBe(0);
      expect(su.searchCalls).toEqual([]);
    }
  });

  it('the dragon armour stops at unit 254: unit 0\'s field 2 (U1 + 255) is not touched', () => {
    const su = award({ side: 0, hl: 30 }, [[254, {}]]);
    run(su, []);
    expect(itemOf(su.st, 254)).toBe(14);
    expect(su.st.peek(arr(2, 0))).toBe(0);
  });

  it('the display reads the unit\'s type itself: unit 220, a leader, after a unit of another type', () => {
    const su = award({ side: 1, ws: 29, screen: true }, [[202, { owner: 1, slot: 0, at: [5, 5] }], [220, { owner: 1, slot: 1, at: [6, 6], type: 7 }]]);
    run(su, [SP, SP]);
    const i = su.log.findIndex((c) => c[0] === 'poke' && c[1] === 8 && c[2] === 6);
    const line = su.log.slice(i);
    // A leader: no ordinal word (20 + ordinal); the type word is LEADER (8 + 7).
    expect(line).toContainEqual(['poke', 0, 15]);
    expect(line.filter((c) => c[0] === 'poke' && c[1] === 0 && c[2] === 20)).toEqual([]);
  });

  it('the fallback reads its unit afresh: a banner keeps its banner with the gnome (5), armour its armour with the lance (10)', () => {
    const su = front({ ws: 34, search: () => [{ slot: 9, distance: 1 }] }, [[0, 60, { item: 4, quality: 2 }], [1, 61, { troops: 50 }]], 1);
    run(su, spaces(5));
    expect(itemOf(su.st, 60)).toBe(5);
    expect(su.st.peek(arr(1, 60))).toBe(5 + 30);
    const lance = front({ ws: 28, search: () => [{ slot: 9, distance: 2 }] }, [[0, 60, { item: 14, troops: 300 }], [1, 61, { troops: 50 }]], 1);
    run(lance, spaces(5));
    expect(itemOf(lance.st, 60)).toBe(10);
    expect(lance.st.peek(arr(1, 60))).toBe(128 + 10);
  });

  it('the lance is shown: its wait', () => {
    const su = front({ ws: 28 }, [[0, 60, {}]], 0);
    expect(json(run(su, spaces(5)).waits)).toEqual([ARRIVAL]);
  });

  it('given starts at 0 for each award: a gnome then a medallion', () => {
    const units: [number, number, UnitFields][] = [[0, 60, {}], [1, 61, {}], [2, 62, {}]];
    // The gnome to 60 (draw 0.9); the medallion: 61 given 1 > 4 × 0.3 is false, on; 62: 2 > 1.2, stop.
    const su = front({ hl: 34, ws: 19, search: () => [{ slot: 9, distance: 2 }], rnd: [NO_WIZARD, 0.9, 0.3, 0.3] }, units, 2);
    run(su, spaces(9));
    expect(units.map(([, u]) => itemOf(su.st, u))).toEqual([1, 3, 3]);
  });

  it('unit 254 can be the fallback\'s taker', () => {
    const su = front({ ws: 34, search: () => [{ slot: 9, distance: 1 }] }, [[0, 254, {}]], 0);
    run(su, spaces(5));
    expect(itemOf(su.st, 254)).toBe(1);
  });
});
