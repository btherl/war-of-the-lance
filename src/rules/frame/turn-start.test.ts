// Module Q, the start of a turn, checked against docs/rules/turn-start.md: Q's DATA into NA (and
// the throw without files); the turn and the conquest list; the screen actions in order (the
// window, the PLEASE WAIT box, each removal's pokes and redraw, the end) and the boxes' $FCA7
// headless; turn 1's starting strengths and the sides' totals; the "moved" flags; the conquest
// checks (the capital, Neraka's, Silvanesti's and the Knight countries' extra squares), what a
// conquest writes and which units it takes off; the cargo flags; the desertion; the history, the
// instant victories and the end of the war; the western armies with and without the stray read,
// and strayImpact; every year's tree, branch by branch, with its draws counted; the fillers and
// the picks; and the events and the picture stored for P.

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FileSource, MapTablesApi, ScreenApi } from '../../engine/api';
import { fac } from '../../engine/applesoft/fac';
import { Module } from '../../engine/rules/context';
import { COUNTRY_DATA, COUNTRY_INDEX, MAP, MG, NA, StateBlock, TU, UD, UN } from '../../engine/state/block';
import { NEW_MODULES } from '../index';
import { mapRoutines } from '../map/routines';
import { runModule, testContext } from '../testing/context';
import { countryThrough, pictureKind, startTurn } from './turn-start';

type Call = unknown[];

// ---- Q's file: the DATA in the compiled layout -----------------------------------------------

/** Nation n: capital column and row, first and last unit (the doc's table). */
const NATIONS: [number, number, number, number][] = [
  [39, 30, 53, 59], [21, 27, 75, 79], [56, 26, 119, 122], [3, 24, 191, 197], [18, 17, 185, 190],
  [26, 23, 92, 96], [47, 18, 60, 64], [44, 26, 167, 172], [65, 15, 45, 48], [30, 24, 173, 178],
  [58, 17, 69, 74], [66, 10, 37, 40], [41, 21, 0, 28], [46, 6, 141, 146], [13, 19, 85, 89],
  [25, 12, 132, 136], [23, 34, 111, 118], [39, 24, 149, 151], [48, 38, 97, 110], [27, 20, 80, 84],
  [25, 43, 179, 184], [24, 38, 156, 159], [34, 17, 160, 166], [28, 16, 65, 68], [41, 27, 123, 131],
];
const ITEMS: number[] = [...NATIONS.flatMap((n) => [n[0], n[1]]), ...NATIONS.flatMap((n) => [n[2], n[3]])];

function qFile(): Uint8Array {
  const text = [...ITEMS.map(String), ''].join(',');
  const f = new Uint8Array(0x40 + text.length + 1 + 16);
  const ptr = 0x4000 + 0x40;
  f[0x15] = ptr & 0xff;
  f[0x16] = ptr >> 8;
  for (let i = 0; i < text.length; i++) f[0x40 + i] = text.charCodeAt(i) | 0x80;
  return f;
}
const Q_FILE = qFile();

const TABLES: MapTablesApi = {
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

// ---- Units, slots and nations -------------------------------------------------------------

const arr = (k: number, u: number) => MG + 255 * k + u;

interface UnitFields {
  troops?: number;
  quality?: number;
  item?: number;
  a2?: number;
  nation?: number;
  patrol?: number;
  carrying?: number;
  type?: number;
  owner?: number;
  slot?: number;
  transport?: number;
}

function unit(st: StateBlock, u: number, f: UnitFields): void {
  const troops = f.troops ?? 0;
  st.poke(arr(0, u), troops % 256);
  st.poke(arr(1, u), (f.item ?? 0) + 15 * (f.quality ?? 0) + 128 * Math.floor(troops / 256));
  st.poke(arr(2, u), f.a2 ?? 0);
  st.poke(arr(3, u), (f.nation ?? 0) + 32 * (f.patrol ?? 0) + 128 * (f.carrying ?? 0));
  st.poke(arr(6, u), 3 * (f.type ?? 0) + (f.owner ?? 0));
  st.poke(arr(7, u), f.slot ?? 255);
  if (f.transport !== undefined) st.poke(arr(8, u), f.transport);
}

const entry = (side: number, slot: number) => UD + 4 * (slot + 180 * side);

function place(st: StateBlock, side: 0 | 1, slot: number, x: number, y: number): void {
  mapRoutines.placeUnit(st, TABLES, side, slot, x, y);
}

const setStatus = (st: StateBlock, n: number, status: number, low = 0) => st.poke(TU + 607 + n, 50 * status + low);

// ---- RND values -------------------------------------------------------------------------------

const R = (v: number) => fac(v).mul(100).st();
function rep(x: number): number {
  if (x === 0) return 0;
  const ulp = 2 ** (Math.floor(Math.log2(x)) - 31);
  return Math.round(x / ulp) * ulp;
}
/**
 * The RND value nearest p / 100 whose stored R is p, or on side `dir` of p when none is p
 * exactly (most p: 100 times RND is rarely whole).
 */
function near(p: number, dir: 1 | -1): number {
  const v0 = rep(p / 100);
  const ulp = 2 ** (Math.floor(Math.log2(v0)) - 31);
  for (let k = 0; k <= 8; k++) {
    for (const v of [v0 + k * ulp, v0 - k * ulp]) if (R(v) === p) return v;
  }
  for (let k = 0; k <= 8; k++) {
    const v = v0 + dir * k * ulp;
    if (Math.sign(R(v) - p) === dir && Math.abs(R(v) - p) < 1e-6) return v;
  }
  throw new Error(`no R near ${p}`);
}
/** An R of p, or just below it: "r > p" fails. */
const upTo = (p: number) => near(p, -1);
/** An R of p, or just above it: "r < p" fails. */
const from = (p: number) => near(p, 1);
const about = (p: number) => rep((p + 0.25) / 100);
/** Low and high: R 0.25 and 99.25. */
const L = about(0);
const H = about(99);
/** An RND value giving D(n) = k. */
const d = (k: number, n: number) => rep((k + 0.5) / n);

// ---- Setting up a start of Q ----------------------------------------------------------------

interface SetupOpts {
  turn?: number;
  screen?: boolean;
  rnd?: number[];
  history?: number[];
  seed?: number;
  noFiles?: boolean;
}

/** The screen, every call logged (and its map's). */
function logged(screen: ScreenApi, log: Call[]): ScreenApi {
  const map = new Proxy(screen.map, {
    get(target, prop) {
      const v = Reflect.get(target, prop, target) as unknown;
      if (typeof v === 'function' && typeof prop === 'string') {
        return (...args: unknown[]) => {
          log.push([`map.${prop}`, ...args]);
          return (v as (...a: unknown[]) => unknown).apply(target, args);
        };
      }
      return v;
    },
  });
  return new Proxy(screen, {
    get(target, prop) {
      if (prop === 'map') return map;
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

function setup(o: SetupOpts = {}) {
  const turn = o.turn ?? 2;
  const state = new StateBlock();
  state.poke(TU, turn - 1);
  for (let n = 0; n < 25; n++) setStatus(state, n, 2);
  for (let s = 0; s < 340; s++) {
    state.poke(UD + 4 * s, 255);
    state.poke(UD + 4 * s + 1, 255);
  }
  for (let u = 0; u <= 254; u++) {
    state.poke(arr(7, u), 255);
    state.poke(arr(8, u), 255);
  }
  state.poke(arr(0, 250), 1); // unit 250 alive: c31 counts only the history
  state.poke(TU + 572, turn);
  state.poke(TU + 573, turn);
  state.poke(TU + 332, 0);
  state.poke(TU + 3, 3);
  (o.history ?? []).forEach((e, i) => state.poke(TU + 642 + i, e));
  const log: Call[] = [];
  const { ctx, draws } = testContext({ state, screen: o.screen ?? false, seed: o.seed ?? 3 });
  ctx.tables = TABLES;
  let real: ScreenApi | undefined;
  if (ctx.screen) {
    real = ctx.screen;
    ctx.screen = logged(real, log);
  }
  if (!o.noFiles) {
    ctx.files = ((name: string) => {
      log.push(['files', name]);
      if (name !== 'Q') throw new Error(`no ${name}`);
      return Q_FILE;
    }) as FileSource;
  }
  const drawn: number[] = [];
  const script = [...(o.rnd ?? [])];
  const base = ctx.rnd;
  ctx.rnd = () => {
    const r = base();
    const v = script.length ? script.shift()! : r;
    drawn.push(v);
    return v;
  };
  return { ctx, state, real, log, draws, drawn };
}

type Setup = ReturnType<typeof setup>;

function run(su: Setup) {
  return runModule(startTurn, su.ctx, []);
}

/** Runs Q; the events chosen and the draws made. */
function news(o: SetupOpts, prep?: (st: StateBlock) => void) {
  const su = setup(o);
  prep?.(su.state);
  const r = run(su);
  return { hl: su.state.peek(TU + 642), ws: su.state.peek(TU + 643), draws: su.drawn.length, su, r };
}

afterEach(() => vi.restoreAllMocks());

// ---- The tests -----------------------------------------------------------------------------

describe('module Q: registration, the start and the DATA', () => {
  it('is NEW_MODULES[Module.NextTurn], 17; returns 16 with no waits', () => {
    expect(Module.NextTurn).toBe(17);
    expect(NEW_MODULES[Module.NextTurn]).toBe(startTurn);
    const su = setup({ rnd: [H] });
    const r = run(su);
    expect(r.waits).toEqual([]);
    expect(r.next).toBe(Module.Messages);
  });

  it('does nothing until first resumed; then reads Q once, first', () => {
    const su = setup({ screen: true, rnd: [H] });
    const gen = startTurn(su.ctx, { fromMap: false, afterNews: false });
    expect(su.log).toEqual([]);
    const r = gen.next(0);
    expect(r).toEqual({ done: true, value: 16 });
    expect(su.log[0]).toEqual(['files', 'Q']);
    expect(su.log.filter((c) => c[0] === 'files')).toHaveLength(1);
  });

  for (const screen of [true, false]) {
    it(`no files (${screen ? 'a screen' : 'headless'}): throws having done nothing`, () => {
      const su = setup({ screen, noFiles: true });
      const before = su.state.bytes.slice();
      const ram = su.real?.ram.slice();
      expect(() => run(su)).toThrow();
      expect(su.log).toEqual([]);
      expect(su.draws()).toBe(0);
      expect(su.state.bytes).toEqual(before);
      if (ram) expect(su.real!.ram).toEqual(ram);
    });
  }

  it('writes items 0-99 to NA + 0 ... NA + 99, and nothing at NA + 100', () => {
    const su = setup({ rnd: [H] });
    su.state.poke(NA + 100, 77);
    run(su);
    expect([...su.state.bytes.subarray(NA - 0xd000, NA - 0xd000 + 100)]).toEqual(ITEMS);
    expect(su.state.peek(NA + 100)).toBe(77);
  });

  it('ignores entry', () => {
    const a = setup({ rnd: [H] });
    const b = setup({ rnd: [H] });
    runModule(startTurn, a.ctx, [], { fromMap: true, afterNews: true });
    run(b);
    expect(a.state.bytes).toEqual(b.state.bytes);
  });
});

describe('module Q: the turn and the screen', () => {
  it('TU moved on; TU+6...25 255; TU+26 kept', () => {
    const su = setup({ turn: 9, rnd: [H] });
    for (let i = 6; i <= 26; i++) su.state.poke(TU + i, 3);
    run(su);
    expect(su.state.peek(TU)).toBe(9);
    for (let i = 6; i <= 25; i++) expect(su.state.peek(TU + i)).toBe(255);
    expect(su.state.peek(TU + 26)).toBe(3);
  });

  it('TU 255 throws (turn 256)', () => {
    const su = setup();
    su.state.poke(TU, 255);
    expect(() => run(su)).toThrow();
  });

  const START: Call[] = [['poke', 32, 0], ['poke', 33, 40], ['poke', 34, 0], ['poke', 35, 24], ['call', 3528]];
  const PLEASE: Call[] = [
    ['home'], ['call', 3528], ['boxAt', 0, 0, 39, 23], ['boxAt', 7, 8, 30, 12],
    ['vtab', 11], ['htab', 10], ['print', 'PLEASE WAIT A MOMENT'], ['cr'],
  ];
  const END: Call[] = [['mark', 0x7c6a], ['home'], ['call', 3528], ['poke', 9, 16]];

  for (const turn of [1, 2, 20]) {
    it(`turn ${turn}: the window, the PLEASE WAIT box, the end; nothing else`, () => {
      const su = setup({ turn, screen: true, rnd: Array(30).fill(H) });
      su.real!.ram[0x32] = 63;
      run(su);
      expect(su.log.filter((c) => c[0] !== 'files')).toEqual([...START, ...PLEASE, ...END]);
      expect(su.state.peek(0xfca7)).toBe(30);
      expect([...su.real!.ram.subarray(32, 36)]).toEqual([0, 40, 0, 24]);
      expect(su.real!.ram[9]).toBe(16);
      expect(su.real!.ram[0x32]).toBe(63);
    });
  }

  it('headless: $FCA7 39 then 30, after the turn is written and before the "moved" flags', () => {
    const su = setup({ rnd: [H] });
    const writes: [number, number][] = [];
    const poke = su.state.poke.bind(su.state);
    su.state.poke = (a: number, v: number) => {
      if (a === 0xfca7 || a === TU || a === arr(2, 0)) writes.push([a, v]);
      poke(a, v);
    };
    run(su);
    expect(writes).toEqual([[TU, 2], [0xfca7, 39], [0xfca7, 30], [arr(2, 0), 0]]);
  });

  it('with a screen and headless: the same state and draws', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const mk = (screen: boolean) => {
        const su = setup({ turn: 14, screen, seed });
        conquestScene(su.state);
        run(su);
        return su;
      };
      const a = mk(true);
      const b = mk(false);
      expect(b.drawn).toEqual(a.drawn);
      expect(b.state.bytes).toEqual(a.state.bytes);
    }
  });
});

describe('module Q: the starting strengths (turn 1)', () => {
  const total = (st: StateBlock, k: number) => 256 * st.peek(TU + 46 + k) + st.peek(TU + 47 + k);
  /** INT(troops × ((4 + option × 2) ÷ 10)) in the FAC. */
  const scaled = (t: number, option: number) => fac(10).divInto(4 + option * 2).mul(t).int().st();

  // The FAC's quotient is a little below 0.6, 0.8, 1.2 and 1.4: 100 troops give 59, 79, 119, 139.
  for (const [option, pct] of [[1, 59], [2, 79], [3, 100], [4, 119], [5, 139]] as const) {
    it(`option ${option}: 100 troops give ${pct}`, () => {
      const su = setup({ turn: 1 });
      su.state.poke(TU + 330, option);
      unit(su.state, 0, { troops: 100, quality: 3, item: 7, type: 0, owner: 0, slot: 0 });
      run(su);
      expect(su.state.peek(arr(0, 0))).toBe(pct);
      expect(su.state.peek(arr(1, 0))).toBe(7 + 45);
      expect(total(su.state, 0)).toBe(pct);
    });
  }

  it('INT of troops times the FAC quotient, unrounded (not the exact product)', () => {
    for (const option of [1, 2, 4, 5]) {
      for (let t = 0; t <= 300; t++) {
        const su = setup({ turn: 1 });
        su.state.poke(TU + 330, option);
        unit(su.state, 0, { troops: t, type: 0, owner: 0, slot: 0 });
        run(su);
        const want = scaled(t, option);
        expect(su.state.peek(arr(0, 0)) + 256 * (su.state.peek(arr(1, 0)) >> 7)).toBe(want);
      }
    }
  });

  it('a case where the FAC differs from exact arithmetic', () => {
    // 5 × 0.6 in the FAC.
    const found: number[] = [];
    for (let t = 1; t <= 300; t++) if (fac(10).divInto(6).mul(t).int().st() !== Math.floor((t * 6) / 10)) found.push(t);
    expect(found.length).toBeGreaterThan(0);
  });

  it('types: 0-4 and 8 scaled; 5, 6, 7, 9, 10, 11 not; the bytes written back either way', () => {
    const su = setup({ turn: 1 });
    su.state.poke(TU + 330, 5);
    for (let type = 0; type <= 11; type++) unit(su.state, type, { troops: 50, quality: 2, item: 1, type, owner: 0, slot: type });
    run(su);
    for (let type = 0; type <= 11; type++) {
      const want = type < 5 || type === 8 ? scaled(50, 5) : 50;
      expect(su.state.peek(arr(0, type)), `type ${type}`).toBe(want);
      expect(su.state.peek(arr(1, type))).toBe(31);
      // Type 11's low byte (TU+91) is then set to 11.
      expect(total(su.state, 4 * type), `total ${type}`).toBe(type === 11 ? 11 : want);
    }
  });

  it('Whitestone\'s option TU+331; option 3 and owner 2 not scaled; owner 2 adds to k = 4 + 4 × type', () => {
    const su = setup({ turn: 1 });
    su.state.poke(TU + 330, 1);
    su.state.poke(TU + 331, 4);
    su.state.poke(TU + 332, 5); // owner 2's "option", unused
    unit(su.state, 0, { troops: 100, type: 1, owner: 1, slot: 0 });
    unit(su.state, 1, { troops: 30, type: 1, owner: 2, slot: 1 });
    unit(su.state, 2, { troops: 10, type: 1, owner: 0, slot: 2 });
    run(su);
    expect(su.state.peek(arr(0, 0))).toBe(scaled(100, 4));
    expect(su.state.peek(arr(0, 1))).toBe(30);
    expect(su.state.peek(arr(0, 2))).toBe(scaled(10, 1));
    expect(total(su.state, 4 + 2)).toBe(scaled(100, 4)); // owner 1, type 1
    expect(total(su.state, 4)).toBe(scaled(10, 1)); // owner 0, type 1
    expect(total(su.state, 8)).toBe(30); // owner 2, type 1: the Highlord's type 2
  });

  it('owner 2 with option 3 bytes: not written back (a quality over 7 would show it)', () => {
    const su = setup({ turn: 1 });
    su.state.poke(TU + 330, 3);
    unit(su.state, 0, { troops: 100, type: 0, owner: 0, slot: 0 });
    su.state.poke(arr(1, 0), 127); // low part 127: quality 8, item 7
    unit(su.state, 1, { troops: 100, type: 0, owner: 2, slot: 1 });
    su.state.poke(arr(1, 1), 127);
    const writes: number[] = [];
    const poke = su.state.poke.bind(su.state);
    su.state.poke = (a: number, v: number) => {
      if (a === arr(1, 0) || a === arr(1, 1) || a === arr(0, 0) || a === arr(0, 1)) writes.push(a);
      poke(a, v);
    };
    run(su);
    expect(writes).toEqual([]);
  });

  it('a unit below option 3 is written back even unscaled (type 5): bit 7 and the low part rebuilt', () => {
    const su = setup({ turn: 1 });
    su.state.poke(TU + 330, 2);
    unit(su.state, 0, { troops: 300, quality: 1, item: 2, type: 5, owner: 0, slot: 0 });
    const writes: number[] = [];
    const poke = su.state.poke.bind(su.state);
    su.state.poke = (a: number, v: number) => {
      if (a === arr(0, 0) || a === arr(1, 0)) writes.push(v);
      poke(a, v);
    };
    run(su);
    expect(writes).toEqual([44, 128 + 17]);
  });

  it('troops of 256 or more: the high bit; 512 or more throws', () => {
    const su = setup({ turn: 1 });
    su.state.poke(TU + 330, 5);
    unit(su.state, 0, { troops: 300, quality: 4, item: 3, type: 0, owner: 0, slot: 0 });
    run(su);
    const t = scaled(300, 5);
    expect(t).toBeGreaterThan(400);
    expect(su.state.peek(arr(0, 0))).toBe(t - 256);
    expect(su.state.peek(arr(1, 0))).toBe(128 + 63);
    expect(total(su.state, 0)).toBe(t);
    const su2 = setup({ turn: 1 });
    su2.state.poke(TU + 330, 5);
    unit(su2.state, 0, { troops: 400, type: 0, owner: 0, slot: 0 });
    expect(() => run(su2)).toThrow();
  });

  it('the totals add to what is there, high byte first; slot 255 skipped; 65,536 throws', () => {
    const su = setup({ turn: 1 });
    su.state.poke(TU + 330, 3);
    su.state.poke(TU + 46, 1);
    su.state.poke(TU + 47, 250);
    unit(su.state, 0, { troops: 10, type: 0, owner: 0, slot: 0 });
    unit(su.state, 1, { troops: 99, type: 0, owner: 0 });
    run(su);
    expect([su.state.peek(TU + 46), su.state.peek(TU + 47)]).toEqual([2, 4]);
    const su2 = setup({ turn: 1 });
    su2.state.poke(TU + 330, 3);
    su2.state.poke(TU + 46, 255);
    su2.state.poke(TU + 47, 250);
    unit(su2.state, 0, { troops: 10, type: 0, owner: 0, slot: 0 });
    expect(() => run(su2)).toThrow();
  });

  it('TU+91 11, TU+93 15, TU+90 and TU+92 kept; no draws; hl 1; history zeros', () => {
    const r = news({ turn: 1, history: Array(30).fill(9) }, (st) => {
      st.poke(TU + 90, 4);
      st.poke(TU + 92, 5);
    });
    expect([r.su.state.peek(TU + 90), r.su.state.peek(TU + 91), r.su.state.peek(TU + 92), r.su.state.peek(TU + 93)]).toEqual([4, 11, 5, 15]);
    expect(r.draws).toBe(0);
    expect(r.hl).toBe(1);
    expect(r.ws).toBe(255);
    for (let i = 2; i < 30; i++) expect(r.su.state.peek(TU + 642 + i)).toBe(0);
  });

  it('turn 1: no "moved" flags, conquests, cargo or desertion', () => {
    const su = setup({ turn: 1 });
    su.state.poke(TU + 330, 3);
    su.state.poke(TU + 331, 3);
    unit(su.state, 0, { troops: 5, a2: 0xff, carrying: 1, type: 0, owner: 0, slot: 0 });
    conquestScene(su.state);
    setStatus(su.state, 18, 1);
    place(su.state, 0, 20, 48, 38);
    run(su);
    expect(su.state.peek(arr(2, 0))).toBe(0xff);
    expect(su.state.peek(TU + 6)).toBe(255);
    expect(su.state.peek(arr(3, 0))).toBe(128);
    expect(su.state.peek(UN + 1)).toBe(0);
  });
});

describe('module Q: the "moved" flags', () => {
  it('bit 6 cleared for every unit 0-254, bits 7 and 0-5 kept', () => {
    const su = setup({ rnd: [H] });
    const vals = [0xff, 0x40, 0x7f, 0xc0, 0x80, 0x3f, 0x55, 0];
    for (let u = 0; u <= 254; u++) su.state.poke(arr(2, u), vals[u % vals.length]!);
    run(su);
    for (let u = 0; u <= 254; u++) expect(su.state.peek(arr(2, u))).toBe(vals[u % vals.length]! & 0xbf);
  });
});

/** Nation 0 (status 0) taken at its capital, with units of every kind. */
function conquestScene(st: StateBlock): void {
  setStatus(st, 0, 0, 7);
  place(st, 1, 5, 39, 30);
  st.poke(TU + 458, 37);
  st.poke(TU + 459, 5);
  st.poke(TU + 460, 41);
  st.poke(TU + 508, 99);
  st.poke(TU + 509, 2);
  st.poke(TU + 510, 33);
  unit(st, 53, { troops: 50, type: 0, owner: 0, slot: 3, nation: 0, a2: 9 });
  place(st, 0, 3, 10, 10);
  unit(st, 54, { troops: 50, type: 2, owner: 0, slot: 4 });
  place(st, 0, 4, 10, 11);
  unit(st, 55, { troops: 0, type: 0, owner: 0, slot: 6 });
  place(st, 0, 6, 10, 12);
  unit(st, 56, { troops: 20, type: 0, owner: 2, slot: 7 });
  place(st, 0, 7, 10, 13);
  unit(st, 57, { troops: 20, type: 0, owner: 0 });
  unit(st, 58, { troops: 20, type: 0, owner: 0, slot: 8 }); // its slot off the map
  unit(st, 59, { troops: 300, type: 1, owner: 0, slot: 9 });
  place(st, 0, 9, 11, 11);
  unit(st, 219, { troops: 1, type: 9, owner: 0, slot: 10, nation: 0 });
  place(st, 0, 10, 12, 12);
  unit(st, 220, { troops: 1, type: 2, owner: 0, slot: 11, nation: 0 });
  unit(st, 221, { troops: 1, type: 9, owner: 0, slot: 12, nation: 1 });
  place(st, 0, 12, 12, 14);
}

const occupied = (st: StateBlock, x: number, y: number) => st.peek(MAP + 70 * y + x) >> 7;

describe('module Q: a conquest', () => {
  it('the list, the status, the ratings and the removals', () => {
    const su = setup({ rnd: [H] });
    conquestScene(su.state);
    run(su);
    const st = su.state;
    expect(st.peek(TU + 6)).toBe(0);
    expect(st.peek(TU + 7)).toBe(255);
    expect(st.peek(TU + 607)).toBe(157);
    expect([st.peek(TU + 458), st.peek(TU + 459), st.peek(TU + 460)]).toEqual([17, 15, 41]);
    expect([st.peek(TU + 508), st.peek(TU + 509), st.peek(TU + 510)]).toEqual([19, 12, 33]);
    // 53: removed.
    expect([0, 1, 2, 7].map((k) => st.peek(arr(k, 53)))).toEqual([0, 0, 0, 255]);
    expect([st.peek(entry(0, 3)), st.peek(entry(0, 3) + 1)]).toEqual([255, 255]);
    expect(occupied(st, 10, 10)).toBe(0);
    // 54: a fleet, kept.
    expect([0, 7].map((k) => st.peek(arr(k, 54)))).toEqual([50, 4]);
    expect(occupied(st, 10, 11)).toBe(1);
    // 55: no troops; 56: owner 2; 57: no slot; 58: off the map: zeroed, slots kept.
    for (const [u, slot] of [[55, 6], [56, 7], [57, 255], [58, 8]]) {
      expect([0, 1, 2, 7].map((k) => st.peek(arr(k, u!))), `unit ${u}`).toEqual([0, 0, 0, slot]);
    }
    expect(occupied(st, 10, 12)).toBe(1);
    expect(occupied(st, 10, 13)).toBe(1);
    // 59 (troops 300): removed; 219 the leader: removed; 220 a fleet leader: kept; 221 another nation's.
    expect(st.peek(arr(7, 59))).toBe(255);
    expect(st.peek(arr(7, 219))).toBe(255);
    expect(st.peek(entry(0, 10))).toBe(255);
    expect([st.peek(arr(0, 220)), st.peek(arr(7, 220))]).toEqual([1, 11]);
    expect([st.peek(arr(0, 221)), st.peek(arr(7, 221)), st.peek(entry(0, 12))]).toEqual([1, 12, 12]);
    // Arrays 3 and 6 kept.
    expect(st.peek(arr(6, 53))).toBe(0);
    expect(st.peek(arr(3, 219))).toBe(0);
  });

  it('with a screen: each removal\'s pokes and redraw, in order', () => {
    const su = setup({ screen: true, rnd: [H] });
    conquestScene(su.state);
    run(su);
    const removal = (slot: number, x: number, y: number): Call[] => [
      ['poke', 8, 255], ['poke', 9, 255], ['poke', 251, 0], ['poke', 235, slot], ['map.changedSquare', x, y],
    ];
    const i = su.log.findIndex((c) => c[0] === 'poke' && c[1] === 8);
    expect(su.log.slice(i, i + 15)).toEqual([...removal(3, 10, 10), ...removal(9, 11, 11), ...removal(10, 12, 12)]);
    expect(su.log[i + 15]).toEqual(['mark', 0x7c6a]);
    expect(su.log[i - 1]).toEqual(['cr']);
  });

  it('removal: the square and the remove from side S; the display\'s pokes from the owner\'s side', () => {
    const su = setup({ screen: true, rnd: [H] });
    const st = su.state;
    setStatus(st, 0, 0);
    place(st, 1, 5, 39, 30);
    unit(st, 53, { troops: 9, type: 0, owner: 1, slot: 10 });
    place(st, 1, 10, 13, 13);
    place(st, 0, 10, 14, 14);
    run(su);
    expect([st.peek(entry(0, 10)), st.peek(entry(1, 10))]).toEqual([255, 13]);
    const i = su.log.findIndex((c) => c[0] === 'poke' && c[1] === 8);
    expect(su.log.slice(i, i + 5)).toEqual([['poke', 8, 13], ['poke', 9, 13], ['poke', 251, 0], ['poke', 235, 10], ['map.changedSquare', 14, 14]]);
    expect(st.peek(arr(7, 53))).toBe(255);
  });

  it('removal: owner 1\'s column off the map: not removed', () => {
    const su = setup({ rnd: [H] });
    const st = su.state;
    setStatus(st, 0, 0);
    place(st, 1, 5, 39, 30);
    unit(st, 53, { troops: 9, type: 0, owner: 1, slot: 10 });
    place(st, 0, 10, 14, 14);
    run(su);
    expect([st.peek(entry(0, 10)), st.peek(arr(7, 53))]).toEqual([14, 10]);
  });

  it('status 1, conquered by the Highlord: 4, removals from side 1', () => {
    const su = setup({ rnd: [H] });
    const st = su.state;
    setStatus(st, 2, 1, 3);
    place(st, 0, 0, 56, 26);
    unit(st, 119, { troops: 9, type: 0, owner: 1, slot: 2 });
    place(st, 1, 2, 50, 20);
    run(su);
    expect(st.peek(TU + 607 + 2)).toBe(203);
    expect(st.peek(entry(1, 2))).toBe(255);
    expect(st.peek(TU + 6)).toBe(2);
  });

  it('the FOR loop runs once for first > last', () => {
    const su = setup({ rnd: [H] });
    const st = su.state;
    setStatus(st, 0, 0);
    place(st, 1, 5, 39, 30);
    const data = Q_FILE.slice();
    // Item 50 (nation 0's first unit) 53 -> 60: the DATA text changes length, so rebuild.
    const items = [...ITEMS];
    items[50] = 60;
    const text = [...items.map(String), ''].join(',');
    const f = new Uint8Array(0x40 + text.length + 1);
    f[0x15] = data[0x15]!;
    f[0x16] = data[0x16]!;
    for (let i = 0; i < text.length; i++) f[0x40 + i] = text.charCodeAt(i) | 0x80;
    su.ctx.files = (() => f) as FileSource;
    unit(st, 60, { troops: 9, type: 0, owner: 0, slot: 1 });
    place(st, 0, 1, 2, 2);
    unit(st, 61, { troops: 9, type: 0, owner: 0, slot: 2 });
    place(st, 0, 2, 2, 3);
    run(su);
    expect(st.peek(arr(7, 60))).toBe(255);
    expect(st.peek(arr(7, 61))).toBe(2);
  });

  it('safe: an empty capital; a capital whose first side is the status; not checked: status 2+, nation 10', () => {
    const su = setup({ rnd: [H] });
    const st = su.state;
    setStatus(st, 0, 0);
    place(st, 0, 1, 39, 30);
    place(st, 1, 1, 39, 30); // Highlord first: safe for status 0
    setStatus(st, 2, 0); // empty capital
    setStatus(st, 10, 0);
    place(st, 1, 2, 58, 17);
    setStatus(st, 4, 3);
    place(st, 0, 3, 18, 17);
    setStatus(st, 5, 4);
    place(st, 1, 4, 26, 23);
    run(su);
    expect(st.peek(TU + 6)).toBe(255);
  });

  it('several nations conquered in order of n; the list in TU+6 on', () => {
    const su = setup({ rnd: [H] });
    const st = su.state;
    for (const n of [24, 2, 7]) {
      setStatus(st, n, 0);
      place(st, 1, n, NATIONS[n]![0], NATIONS[n]![1]);
    }
    run(su);
    expect([st.peek(TU + 6), st.peek(TU + 7), st.peek(TU + 8), st.peek(TU + 9)]).toEqual([2, 7, 24, 255]);
  });

  it('twenty-one nations in a turn run past TU+25 into TU+26', () => {
    const su = setup({ rnd: [H] });
    const st = su.state;
    let k = 0;
    for (let n = 0; n <= 24; n++) {
      if ([1, 3, 10, 12, 14, 18, 19].includes(n)) continue;
      setStatus(st, n, 0);
      place(st, 1, n, NATIONS[n]![0], NATIONS[n]![1]);
      k++;
    }
    expect(k).toBe(18);
    // Neraka and Silvanesti too, with their extra squares taken; and nation 1 with its six.
    setStatus(st, 12, 0);
    for (const [s, x, y] of [[30, 41, 21], [31, 40, 18]]) place(st, 1, s!, x!, y!);
    setStatus(st, 18, 0);
    for (const [s, x, y] of [[32, 48, 38], [33, 43, 37], [34, 47, 41], [35, 49, 41]]) place(st, 1, s!, x!, y!);
    setStatus(st, 1, 0);
    for (const [s, x, y] of [[36, 25, 21], [37, 25, 15], [38, 21, 27], [39, 3, 24], [40, 13, 19], [41, 27, 20]]) place(st, 1, s!, x!, y!);
    st.poke(TU + 26, 255);
    run(su);
    expect(st.peek(TU + 26)).toBe(24);
    expect(st.peek(TU + 6)).toBe(0);
    expect(st.peek(TU + 7)).toBe(1);
  });

  it('the squares listed, in order; the last square\'s slots left in UN + i', () => {
    const su = setup({ rnd: [H] });
    const st = su.state;
    const listed: [number, number][] = [];
    const real = mapRoutines.unitsInSquare;
    vi.spyOn(mapRoutines, 'unitsInSquare').mockImplementation((s, t, x, y) => {
      listed.push([x, y]);
      return real(s, t, x, y);
    });
    setStatus(st, 12, 1);
    place(st, 0, 7, 41, 21);
    place(st, 0, 9, 41, 21);
    setStatus(st, 18, 1);
    place(st, 0, 1, 48, 38);
    place(st, 0, 2, 43, 37);
    place(st, 1, 3, 47, 41); // safe for status 1: stops there
    setStatus(st, 1, 0);
    place(st, 1, 4, 21, 27);
    setStatus(st, 3, 0);
    st.poke(UN + 2, 88);
    run(su);
    expect(listed).toEqual([
      [21, 27], [25, 21], [25, 15], [21, 27], [3, 24], [13, 19], [27, 20], // nation 1: all six
      [3, 24], // nation 3: its capital empty
      [41, 21], [40, 18], // Neraka: (40, 18) empty, safe
      [48, 38], [43, 37], [47, 41], // Silvanesti: safe at (47, 41)
      [48, 38], // the desertion
    ]);
    expect(st.peek(TU + 6)).toBe(255);
    // The last listing (48, 38): slot 1 at UN; UN+1 the desertion flag; UN+2 kept.
    expect(st.peek(UN + 2)).toBe(88);
  });

  it('UN + i: every slot of the square, no 255 after', () => {
    const su = setup({ rnd: [H] });
    const st = su.state;
    setStatus(st, 18, 1);
    for (const s of [4, 8, 15, 16]) place(st, 0, s, 48, 38);
    place(st, 1, 1, 43, 37);
    st.poke(UN + 4, 99);
    run(su);
    expect([st.peek(UN + 2), st.peek(UN + 3), st.peek(UN + 4)]).toEqual([15, 16, 99]);
  });

  it('Neraka: (40, 18) taken too: conquered; (40, 18) safe: not', () => {
    for (const [side, conquered] of [[1, true], [0, false]] as const) {
      const su = setup({ rnd: [H] });
      setStatus(su.state, 12, 0);
      place(su.state, 1, 1, 41, 21);
      place(su.state, side, 2, 40, 18);
      run(su);
      expect(su.state.peek(TU + 6)).toBe(conquered ? 12 : 255);
    }
  });

  it('Silvanesti: conquered only with all three extra squares taken', () => {
    const extras: [number, number][] = [[43, 37], [47, 41], [49, 41]];
    for (let safeAt = -1; safeAt < 3; safeAt++) {
      const su = setup({ rnd: [H] });
      setStatus(su.state, 18, 1);
      place(su.state, 0, 1, 48, 38);
      extras.forEach(([x, y], i) => place(su.state, i === safeAt ? 1 : 0, 2 + i, x, y));
      run(su);
      expect(su.state.peek(TU + 6), `safe at ${safeAt}`).toBe(safeAt < 0 ? 18 : 255);
    }
  });

  const KNIGHT_SQUARES: [number, number][] = [[25, 21], [25, 15], [21, 27], [3, 24], [13, 19], [27, 20]];

  for (const n of [1, 3, 14, 19]) {
    it(`Knight country ${n}: all six taken (with ${n}'s status, not the others'), conquered; five, not`, () => {
      for (let safeAt = -1; safeAt < 6; safeAt++) {
        const su = setup({ rnd: [H] });
        const st = su.state;
        setStatus(st, n, 1);
        // The other Knight countries allied to the Highlord, their capitals Highlord-held:
        // safe for them, taken for n.
        for (const m of [1, 3, 14, 19]) if (m !== n) setStatus(st, m, 0);
        KNIGHT_SQUARES.forEach(([x, y], i) => place(st, i === safeAt ? 1 : 0, 10 + i, x, y));
        run(su);
        const list = [6, 7].map((i) => st.peek(TU + i));
        expect(list, `nation ${n}, safe at ${safeAt}`).toEqual(safeAt < 0 ? [n, 255] : [255, 255]);
      }
    });
  }

  it('Knight country: the capital safe ends the check', () => {
    const su = setup({ rnd: [H] });
    setStatus(su.state, 1, 1);
    KNIGHT_SQUARES.forEach(([x, y], i) => place(su.state, i === 2 ? 1 : 0, 10 + i, x, y));
    run(su);
    expect(su.state.peek(TU + 6)).toBe(255);
  });

  it('Solanthus: units 200-202 too', () => {
    const su = setup({ rnd: [H] });
    const st = su.state;
    setStatus(st, 19, 1);
    KNIGHT_SQUARES.forEach(([x, y], i) => place(st, 0, 10 + i, x, y));
    for (const u of [80, 200, 201, 202, 203]) {
      unit(st, u, { troops: 5, type: 0, owner: 1, slot: u - 70 });
      place(st, 1, u - 70, 5, u % 40);
    }
    run(su);
    for (const u of [80, 200, 201, 202]) expect(st.peek(arr(7, u)), `unit ${u}`).toBe(255);
    expect(st.peek(arr(7, 203))).toBe(133);
  });

  it('another nation: the capital alone; nation 1 conquered can leave a square safe for nation 3', () => {
    // Nation 1's unit stands on nation 3's capital; once 1 falls, 3's capital is empty: safe.
    const su = setup({ rnd: [H] });
    const st = su.state;
    setStatus(st, 1, 0);
    setStatus(st, 3, 0);
    KNIGHT_SQUARES.forEach(([x, y], i) => {
      if (i !== 3) place(st, 1, 10 + i, x, y);
    });
    unit(st, 75, { troops: 5, type: 0, owner: 1, slot: 30 });
    place(st, 1, 30, 3, 24);
    // Nation 1 checked with status 0: the six squares all Whitestone: taken. Its unit 75 is
    // owner 1, removed from side 0's slot 30 (empty) while side 1's slot 30 stays: so give it
    // side 0's entry too, to see the square emptied.
    place(st, 0, 30, 60, 40);
    run(su);
    expect(st.peek(TU + 6)).toBe(1);
    expect(st.peek(TU + 7)).toBe(3);
  });
});

describe('module Q: the cargo flags', () => {
  it('only after a conquest: the ranges\' carrying bits cleared', () => {
    const ranges = [[41, 44], [49, 52], [69, 74], [90, 91], [103, 106], [137, 140], [152, 155], [198, 199]];
    for (const conquest of [false, true]) {
      const su = setup({ rnd: [H] });
      const st = su.state;
      if (conquest) conquestScene(st);
      for (let u = 0; u <= 218; u++) {
        if (u >= 53 && u <= 59) continue;
        st.poke(arr(3, u), 128 + 32 * 2 + 5);
        st.poke(arr(6, u), 3 * 3); // type 3: never touched by the second pass
      }
      run(su);
      for (let u = 0; u <= 218; u++) {
        if (u >= 53 && u <= 59) continue;
        const inRange = ranges.some(([a, b]) => u >= a! && u <= b!);
        expect(st.peek(arr(3, u)), `unit ${u}`).toBe(conquest && inRange ? 69 : 128 + 69);
      }
    }
  });

  it('a carrying unit with no troops: unloaded (array 8 255, array 3 its nation alone)', () => {
    const su = setup({ rnd: [H] });
    const st = su.state;
    conquestScene(st);
    unit(st, 100, { troops: 0, nation: 7, patrol: 1, carrying: 1, type: 0, owner: 1, transport: 30 });
    unit(st, 30, { troops: 40, nation: 3, patrol: 2, type: 2, owner: 1 });
    run(su);
    expect([st.peek(arr(8, 100)), st.peek(arr(3, 100))]).toEqual([255, 7]);
    expect(st.peek(arr(3, 30))).toBe(3 + 64);
  });

  it('a carrying unit with troops: its fleet with troops gets the carrying bit', () => {
    const su = setup({ rnd: [H] });
    const st = su.state;
    conquestScene(st);
    unit(st, 101, { troops: 5, nation: 7, carrying: 1, type: 7, owner: 1, transport: 30 });
    unit(st, 30, { troops: 40, nation: 3, patrol: 2, type: 2, owner: 1 });
    unit(st, 102, { troops: 5, nation: 7, carrying: 1, type: 1, owner: 0, transport: 31 });
    unit(st, 31, { troops: 0, nation: 3, type: 2, owner: 0 }); // no troops
    unit(st, 107, { troops: 5, nation: 7, carrying: 1, type: 0, owner: 0, transport: 32 });
    unit(st, 32, { troops: 9, nation: 3, type: 3, owner: 0 }); // not a fleet
    run(su);
    expect(st.peek(arr(3, 30))).toBe(128 + 64 + 3);
    expect(st.peek(arr(3, 31))).toBe(3);
    expect(st.peek(arr(3, 32))).toBe(3);
    expect(st.peek(arr(3, 101))).toBe(128 + 7);
    expect(st.peek(arr(8, 101))).toBe(30);
  });

  it('skipped: owner 2, types 2-6, not carrying', () => {
    const su = setup({ rnd: [H] });
    const st = su.state;
    conquestScene(st);
    unit(st, 30, { troops: 40, type: 2, owner: 1 });
    unit(st, 110, { troops: 0, carrying: 1, type: 0, owner: 2, transport: 30 });
    for (let type = 2; type <= 6; type++) unit(st, 110 + type, { troops: 0, carrying: 1, type, owner: 1, transport: 30 });
    unit(st, 117, { troops: 0, type: 0, owner: 1, transport: 30 });
    unit(st, 118, { troops: 0, carrying: 1, type: 7, owner: 1, transport: 30 });
    unit(st, 119, { troops: 0, carrying: 1, type: 8, owner: 1, transport: 30 });
    run(su);
    for (const u of [110, 112, 113, 114, 115, 116, 117]) expect(st.peek(arr(8, u)), `unit ${u}`).toBe(30);
    for (const u of [118, 119]) expect(st.peek(arr(8, u)), `unit ${u}`).toBe(255);
  });

  it('array 8 of 255 with the carrying bit: t reads unit 0 of the next array', () => {
    const su = setup({ rnd: [H] });
    const st = su.state;
    conquestScene(st);
    unit(st, 120, { troops: 5, carrying: 1, type: 0, owner: 1 });
    // t = 255: its type from array 7 of unit 0 (6, so type 2), its troops from arrays 1 and 2
    // of unit 0, the write to array 4 of unit 0.
    st.poke(arr(7, 0), 6);
    st.poke(arr(1, 0), 9);
    st.poke(arr(4, 0), 2 + 32);
    run(su);
    expect(st.peek(arr(4, 0))).toBe(128 + 32 + 2);
  });
});

describe('module Q: Silvanesti\'s desertion', () => {
  function scene(st: StateBlock) {
    setStatus(st, 18, 1);
    place(st, 0, 1, 48, 38);
    place(st, 1, 2, 43, 37); // (43, 37) safe: no conquest
    unit(st, 97, { troops: 21, quality: 3, item: 4, type: 0, owner: 1 });
    unit(st, 98, { troops: 300, quality: 1, item: 2, type: 1, owner: 1 });
    unit(st, 99, { troops: 9, type: 0, owner: 1 });
    unit(st, 100, { troops: 10, type: 0, owner: 1 });
    unit(st, 101, { troops: 50, type: 2, owner: 1 });
    unit(st, 110, { troops: 11, type: 7, owner: 1 });
    unit(st, 96, { troops: 50, type: 0, owner: 1 });
    unit(st, 111, { troops: 50, type: 0, owner: 1 });
  }

  it('the capital held by the Highlord: units 97-110 halved (not fleets, not below 10); UN+1 1', () => {
    const su = setup({ rnd: [H] });
    scene(su.state);
    run(su);
    const st = su.state;
    expect(st.peek(TU + 6)).toBe(255);
    expect(st.peek(UN + 1)).toBe(1);
    expect([st.peek(arr(0, 97)), st.peek(arr(1, 97))]).toEqual([10, 49]);
    expect([st.peek(arr(0, 98)), st.peek(arr(1, 98))]).toEqual([150, 17]);
    expect(st.peek(arr(0, 99))).toBe(9);
    expect(st.peek(arr(0, 100))).toBe(5);
    expect(st.peek(arr(0, 101))).toBe(50);
    expect(st.peek(arr(0, 110))).toBe(5);
    expect(st.peek(arr(0, 96))).toBe(50);
    expect(st.peek(arr(0, 111))).toBe(50);
  });

  it('not: status other than 1; the capital empty; first side 1', () => {
    const cases: ((st: StateBlock) => void)[] = [
      (st) => setStatus(st, 18, 0),
      (st) => setStatus(st, 18, 2),
      (st) => mapRoutines.removeUnit(st, TABLES, 0, 1),
      (st) => {
        mapRoutines.removeUnit(st, TABLES, 0, 1);
        place(st, 1, 9, 48, 38);
      },
    ];
    cases.forEach((f, i) => {
      const su = setup({ rnd: [H] });
      scene(su.state);
      f(su.state);
      run(su);
      expect(su.state.peek(UN + 1), `case ${i}`).toBe(0);
      expect(su.state.peek(arr(0, 97))).toBe(21);
    });
  });
});

describe('module Q: the history, the instant victories and the end of the war', () => {
  it('the history moves on by one turn; this turn\'s two events at TU+642', () => {
    const hist = Array.from({ length: 30 }, (_, i) => 100 + i);
    const r = news({ turn: 3, history: hist, rnd: [H] });
    const st = r.su.state;
    expect(st.peek(TU + 642)).toBe(31);
    expect(st.peek(TU + 643)).toBe(255);
    for (let i = 0; i < 28; i++) expect(st.peek(TU + 644 + i)).toBe(100 + i);
  });

  for (const n of [1, 3, 14, 19]) {
    it(`nation ${n} status 4: hl 22, TU+3 0, no draws`, () => {
      const r = news({ turn: 12, rnd: [] }, (st) => setStatus(st, n, 4));
      expect([r.hl, r.ws, r.draws, r.su.state.peek(TU + 3)]).toEqual([22, 255, 0, 0]);
      expect([r.su.state.peek(UN + 10), r.su.state.peek(UN + 11)]).toEqual([21, 255]);
    });
  }

  it('nation 12 status 3: hl 23, TU+3 1; the Highlord\'s win first', () => {
    const r = news({ turn: 12 }, (st) => setStatus(st, 12, 3));
    expect([r.hl, r.ws, r.draws, r.su.state.peek(TU + 3)]).toEqual([23, 255, 0, 1]);
    const r2 = news({ turn: 12 }, (st) => {
      setStatus(st, 12, 3);
      setStatus(st, 3, 4);
    });
    expect([r2.hl, r2.su.state.peek(TU + 3)]).toEqual([22, 0]);
  });

  it('a nation conquered this turn counts: status 4 from the conquest', () => {
    const r = news({ turn: 12 }, (st) => {
      setStatus(st, 3, 1);
      KNIGHT_SQUARES_ALL(st);
    });
    expect(r.su.state.peek(TU + 6)).toBe(3);
    expect(r.hl).toBe(22);
  });

  it('turn 1: no instant victory', () => {
    const r = news({ turn: 1 }, (st) => setStatus(st, 1, 4));
    expect(r.hl).toBe(1);
  });

  for (const [hi, lo, ev] of [[117, 48, 55], [109, 96, 55], [109, 95, 61], [125, 0, 55], [125, 1, 62], [0, 0, 61], [255, 255, 62]] as const) {
    const score = 256 * hi + (lo - 30000);
    it(`turn 31, score ${score}: hl ${ev}, TU+3 2, no draws`, () => {
      const r = news({ turn: 31 }, (st) => {
        st.poke(TU + 4, hi);
        st.poke(TU + 5, lo);
      });
      expect([r.hl, r.ws, r.draws, r.su.state.peek(TU + 3)]).toEqual([ev, 255, 0, 2]);
    });
  }

  it('TU+3 31 or more: the war goes on (year 6\'s tree); turn 30 not the end', () => {
    const r = news({ turn: 40 }, (st) => st.poke(TU + 3, 200));
    expect([r.hl, r.ws, r.su.state.peek(TU + 3)]).toEqual([24, 25, 200]);
    const r2 = news({ turn: 31 }, (st) => st.poke(TU + 3, 31));
    expect([r2.hl, r2.ws]).toEqual([24, 25]);
    const r3 = news({ turn: 31 }, (st) => st.poke(TU + 3, 30));
    expect(r3.hl).toBe(61);
    const r4 = news({ turn: 30 });
    expect([r4.hl, r4.ws]).toEqual([24, 25]);
  });
});

function KNIGHT_SQUARES_ALL(st: StateBlock): void {
  [[25, 21], [25, 15], [21, 27], [3, 24], [13, 19], [27, 20]].forEach(([x, y], i) => place(st, 0, 10 + i, x!, y!));
}

// ---- The western armies -------------------------------------------------------------------------

/** Column x's runs in the country map. */
function putCountry(st: StateBlock, x: number, runs: { run: number; code: number }[], offset = 0): void {
  st.poke(COUNTRY_INDEX + x, offset);
  runs.forEach((r, i) => st.poke(COUNTRY_DATA + offset + (x > 39 ? 255 : 0) + i, r.run * 32 + r.code));
}

/** Year 3 at turn 12, everything low: with west 1 the chain's three draws come first. */
const Y3_LOW = Array(12).fill(L);

describe('module Q: the western Highlord armies', () => {
  for (const c of [0, 1, 2, 3, 4, 5, 6, 13, 14, 15, 16, 17, 18, 19, 20, 22, 23, 24, 25, 26]) {
    const want = [1, 3, 4, 5, 14, 15, 16, 19, 23, 25].includes(c) ? 1 : 0;
    it(`country ${c}: west ${want}`, () => {
      const r = news({ turn: 12, rnd: [...Y3_LOW] }, (st) => {
        putCountry(st, 5, [{ run: 7, code: c }]);
        st.poke(UD + 0, 5);
        st.poke(UD + 1, 3);
      });
      // west 1: the chain (three draws) before year 3's five steps; the filler's three after.
      expect(r.draws).toBe(want ? 3 + 5 + 3 : 5 + 3);
    });
  }

  it('code 30 and 31 give 27: no west', () => {
    for (const code of [30, 31]) {
      const r = news({ turn: 12, rnd: [...Y3_LOW] }, (st) => {
        putCountry(st, 5, [{ run: 7, code }]);
        st.poke(UD + 0, 5);
        st.poke(UD + 1, 3);
      });
      expect(r.draws).toBe(8);
    }
  });

  it('x above 30 skipped, 30 counted; slots 0 to TU+332 (stored), at least one', () => {
    const at = (x: number, slot: number, limit: number) =>
      news({ turn: 12, rnd: [...Y3_LOW] }, (st) => {
        putCountry(st, x, [{ run: 7, code: 3 }]);
        st.poke(TU + 332, limit);
        st.poke(UD + 4 * slot, x);
        st.poke(UD + 4 * slot + 1, 0);
      }).draws;
    expect(at(30, 0, 0)).toBe(11);
    expect(at(31, 0, 0)).toBe(8);
    expect(at(30, 5, 5)).toBe(11);
    expect(at(30, 6, 5)).toBe(8);
    expect(at(30, 0, 255)).toBe(11);
  });

  it('turn 15: still looked for', () => {
    const r = news({ turn: 15, rnd: [...Y3_LOW] }, (st) => {
      putCountry(st, 5, [{ run: 7, code: 3 }]);
      st.poke(UD, 5);
      st.poke(UD + 1, 2);
    });
    expect(r.draws).toBe(11);
  });

  it('turn 16 on: not looked for', () => {
    const read = vi.fn(() => 0);
    const su = setup({ turn: 16, rnd: Array(20).fill(L) });
    su.ctx.strayRead = read;
    su.ctx.strayImpact = vi.fn();
    su.state.poke(UD, 5);
    run(su);
    expect(read).not.toHaveBeenCalled();
    expect(su.ctx.strayImpact).not.toHaveBeenCalled();
  });

  it('the country lookup: runs, code 30\'s 15 rows, x 40 and above 255 on', () => {
    const st = new StateBlock();
    const get = (a: number) => st.peek(a);
    putCountry(st, 10, [{ run: 2, code: 5 }, { run: 0, code: 30 }, { run: 1, code: 7 }, { run: 0, code: 31 }]);
    expect([0, 2, 3, 18, 19, 20, 21, 99].map((y) => countryThrough(get, COUNTRY_DATA, COUNTRY_INDEX, 10, y))).toEqual([5, 5, 27, 27, 7, 7, 27, 27]);
    st.poke(COUNTRY_INDEX + 40, 3);
    st.poke(COUNTRY_DATA + 3 + 255, 9);
    expect(countryThrough(get, COUNTRY_DATA, COUNTRY_INDEX, 40, 0)).toBe(9);
  });

  it('strayRead: base 0, index 0; every byte read through it, in order; the state block unused for the map', () => {
    const su = setup({ turn: 12, rnd: [...Y3_LOW] });
    const st = su.state;
    putCountry(st, 5, [{ run: 7, code: 3 }]); // the intended map: west 1
    st.poke(UD, 5);
    st.poke(UD + 1, 4);
    st.poke(UD + 4, 6);
    st.poke(UD + 5, 0);
    st.poke(TU + 332, 1);
    const zp = new Uint8Array(256);
    zp[5] = 20; // column 5's runs from 20
    zp[20] = 2 * 32 + 9; // rows 0-2: 9
    zp[21] = 3 * 32 + 8; // rows 3-6: 8
    zp[6] = 30;
    zp[30] = 7 * 32 + 1; // column 6: country 1 → west
    const reads: number[] = [];
    su.ctx.strayRead = (a) => (reads.push(a), zp[a]!);
    const impact: [string, boolean][] = [];
    su.ctx.strayImpact = (site, dd) => void impact.push([site, dd]);
    run(su);
    expect(reads).toEqual([5, 20, 21, 6, 30]);
    expect(su.drawn).toHaveLength(11);
    expect(impact).toEqual([['Q west', false]]);
  });

  it('strayRead differing: west from the reader, strayImpact true', () => {
    const su = setup({ turn: 12, rnd: [...Y3_LOW] });
    putCountry(su.state, 5, [{ run: 7, code: 3 }]);
    su.state.poke(UD, 5);
    su.state.poke(UD + 1, 2);
    su.ctx.strayRead = () => 0; // zero page of zeros: country 0
    const impact: [string, boolean][] = [];
    su.ctx.strayImpact = (site, dd) => void impact.push([site, dd]);
    run(su);
    expect(su.drawn).toHaveLength(8);
    expect(impact).toEqual([['Q west', true]]);
  });

  it('usrRead first, then strayRead; no strayImpact without a reader', () => {
    const su = setup({ turn: 12, rnd: [...Y3_LOW] });
    su.state.poke(UD, 5);
    const usr = vi.fn(() => 3);
    const stray = vi.fn(() => 0);
    su.ctx.usrRead = usr;
    su.ctx.strayRead = stray;
    run(su);
    expect(usr).toHaveBeenCalled();
    expect(stray).not.toHaveBeenCalled();
    expect(su.drawn).toHaveLength(11);
    const su2 = setup({ turn: 12, rnd: [...Y3_LOW] });
    su2.ctx.strayImpact = vi.fn();
    run(su2);
    expect(su2.ctx.strayImpact).not.toHaveBeenCalled();
  });

  it('west 0 with a Highlord unit in the west on turn 11 still: the chain skipped at turn 11', () => {
    const r = news({ turn: 11, rnd: [...Y3_LOW] }, (st) => {
      putCountry(st, 5, [{ run: 7, code: 3 }]);
      st.poke(UD, 5);
    });
    expect(r.draws).toBe(8);
  });
});

// ---- The years' trees -------------------------------------------------------------------------

describe('module Q: year 1 (turns 1-5)', () => {
  it('31: r > 90 + qH; c31 counts unit 250 dead and the history', () => {
    expect(news({ turn: 2, rnd: [about(90)] })).toMatchObject({ hl: 31, ws: 255, draws: 1 });
    expect(news({ turn: 2, rnd: [upTo(90), H] })).toMatchObject({ hl: 45, draws: 2 });
    expect(news({ turn: 2, rnd: [about(92), H] }, (st) => st.poke(TU + 572, 3))).toMatchObject({ hl: 45 });
    expect(news({ turn: 2, rnd: [about(93)] }, (st) => st.poke(TU + 572, 3))).toMatchObject({ hl: 31 });
    expect(news({ turn: 2, rnd: [H, H] }, (st) => st.poke(arr(0, 250), 0))).toMatchObject({ hl: 45 });
    expect(news({ turn: 2, rnd: [H, H], history: [0, 0, 0, 31] })).toMatchObject({ hl: 45 });
  });

  it('45, the winter pick, 32, 30', () => {
    expect(news({ turn: 2, rnd: [L, about(90)] })).toMatchObject({ hl: 45, draws: 2 });
    expect(news({ turn: 2, rnd: [L, H], history: [45] })).toMatchObject({ draws: 6 });
    expect(news({ turn: 5, rnd: [L, L, about(20), about(60)] })).toMatchObject({ hl: 44, draws: 4 });
    expect(news({ turn: 5, rnd: [L, L, H, rep(0.5)] })).toMatchObject({ hl: 43, draws: 4 });
    expect(news({ turn: 5, rnd: [L, L, upTo(20), L, L, d(0, 4)] })).toMatchObject({ hl: 2, draws: 6 });
    expect(news({ turn: 4, rnd: [L, L, H, L, L, d(1, 4)] })).toMatchObject({ hl: 3, draws: 6 });
    expect(news({ turn: 2, rnd: [L, L, L, H] }, (st) => setStatus(st, 8, 0))).toMatchObject({ hl: 32, draws: 4 });
    expect(news({ turn: 2, rnd: [L, L, L, about(90)] }, (st) => setStatus(st, 8, 0))).toMatchObject({ hl: 32, draws: 4 });
    expect(news({ turn: 2, rnd: [L, L, L, upTo(90), L, d(0, 4)] }, (st) => setStatus(st, 8, 0))).toMatchObject({ hl: 2, draws: 6 });
    expect(news({ turn: 2, rnd: [L, L, L, H] }, (st) => setStatus(st, 11, 3))).toMatchObject({ hl: 32 });
    expect(news({ turn: 2, rnd: [L, L, L, H, L, d(2, 4)], history: [32] }, (st) => setStatus(st, 8, 0))).toMatchObject({ hl: 4 });
    expect(news({ turn: 2, rnd: [L, L, L, H, L, d(2, 4)] })).toMatchObject({ hl: 4 });
    expect(news({ turn: 2, rnd: [L, L, L, L, about(90)] }, (st) => setStatus(st, 19, 1))).toMatchObject({ hl: 30, draws: 5 });
    expect(news({ turn: 2, rnd: [L, L, L, L, about(92), d(0, 4)] }, (st) => {
      setStatus(st, 19, 1);
      st.poke(TU + 573, 3);
    })).toMatchObject({ hl: 2 });
    expect(news({ turn: 2, rnd: [L, L, L, L, H, d(0, 4)], history: [30] }, (st) => setStatus(st, 1, 0))).toMatchObject({ hl: 2 });
  });

  it('the filler: 2 + D(4), again while in the history, 20 tries at most', () => {
    expect(news({ turn: 3, rnd: [L, L, L, L, L, d(3, 4)] })).toMatchObject({ hl: 5, ws: 255, draws: 6 });
    expect(news({ turn: 3, rnd: [L, L, L, L, L, d(3, 4), d(2, 4), d(1, 4)], history: [5, 0, 4] })).toMatchObject({ hl: 3, draws: 8 });
    const r = news({ turn: 3, rnd: [L, L, L, L, L, ...Array(19).fill(d(0, 4)), d(1, 4), d(2, 4)], history: [2, 3, 4, 5] });
    expect(r).toMatchObject({ hl: 3, draws: 25 });
  });
});

describe('module Q: year 2 (turns 6-10)', () => {
  it('31: r > qH + (90 - turn × 10)', () => {
    expect(news({ turn: 7, rnd: [about(20)] })).toMatchObject({ hl: 31, draws: 1 });
    expect(news({ turn: 7, rnd: [upTo(20), L, L, L, L, d(0, 5)] })).toMatchObject({ hl: 6, draws: 6 });
    expect(news({ turn: 10, rnd: [L] })).toMatchObject({ hl: 31 }); // -10
  });

  it('45, 32 (90 - turn × 2), 30, the winter pick (r > 60)', () => {
    expect(news({ turn: 6, rnd: [L, about(90)] }, (st) => st.poke(TU + 572, 0))).toMatchObject({ hl: 45, draws: 2 });
    const h31 = [0, 0, 31]; // c31 1: no 31
    expect(news({ turn: 7, rnd: [L, L, about(76)], history: h31 }, (st) => setStatus(st, 8, 1))).toMatchObject({ hl: 32, draws: 3 });
    expect(news({ turn: 7, rnd: [L, L, upTo(76), L, L, d(4, 5)], history: h31 }, (st) => setStatus(st, 8, 1))).toMatchObject({ hl: 10, draws: 6 });
    expect(news({ turn: 7, rnd: [L, L, L, about(76)], history: h31 }, (st) => setStatus(st, 14, 4))).toMatchObject({ hl: 22, draws: 0 });
    expect(news({ turn: 7, rnd: [L, L, L, about(76)], history: h31 }, (st) => setStatus(st, 14, 3))).toMatchObject({ hl: 30, draws: 4 });
    expect(news({ turn: 7, rnd: [L, L, L, upTo(76), L, d(0, 5)], history: h31 }, (st) => setStatus(st, 14, 3))).toMatchObject({ hl: 6, draws: 6 });
    expect(news({ turn: 7, rnd: [L, L, L, upTo(79), L, d(0, 5)], history: h31 }, (st) => (setStatus(st, 14, 3), st.poke(TU + 573, 8)))).toMatchObject({ hl: 6 });
    expect(news({ turn: 7, rnd: [L, L, L, about(79)], history: h31 }, (st) => (setStatus(st, 14, 3), st.poke(TU + 573, 8)))).toMatchObject({ hl: 30 });
    // Winter at turn 10: with 31's threshold below 0 a 31 needs c31 > 0.
    expect(news({ turn: 10, rnd: [L, L, L, L, about(60), about(60)], history: [31] })).toMatchObject({ hl: 44, draws: 6 });
    expect(news({ turn: 10, rnd: [L, L, L, L, upTo(60), d(1, 5)], history: [31] })).toMatchObject({ hl: 7, draws: 6 });
    expect(news({ turn: 9, rnd: [L, L, L, L, H, d(1, 5)], history: [31] })).toMatchObject({ hl: 7, draws: 6 });
  });
});

/** A Highlord slot in the west (country 3 at column 5). */
const westward = (st: StateBlock) => {
  putCountry(st, 5, [{ run: 7, code: 3 }]);
  st.poke(UD, 5);
  st.poke(UD + 1, 2);
};

describe('module Q: year 3 (turns 11-15)', () => {
  it('32 whenever its counts allow; 30; their draws made', () => {
    expect(news({ turn: 12, rnd: [L] }, (st) => setStatus(st, 11, 0))).toMatchObject({ hl: 255, ws: 32, draws: 1 });
    expect(news({ turn: 12, rnd: [L, L] }, (st) => setStatus(st, 3, 1))).toMatchObject({ ws: 30, draws: 2 });
    expect(news({ turn: 12, rnd: [L, about(-90 + 90)] }, (st) => {
      setStatus(st, 3, 1);
      st.poke(TU + 573, 12 + 30); // qW 90: the threshold 90 - 180 = -90... still below
    })).toMatchObject({ ws: 30 });
  });

  it('35 (86 + qW - west × 20), 45 (85)', () => {
    expect(news({ turn: 12, rnd: [L, L, about(86)] })).toMatchObject({ ws: 35, draws: 3 });
    expect(news({ turn: 12, rnd: [L, L, upTo(86), about(85)] })).toMatchObject({ ws: 45, draws: 4 });
    expect(news({ turn: 12, rnd: [L, L, H, about(85)], history: [35] })).toMatchObject({ ws: 45 });
    expect(news({ turn: 12, rnd: [L, L, L, upTo(85), L, L, d(0, 5), L] })).toMatchObject({ ws: 37, draws: 8 });
    expect(news({ turn: 12, rnd: [L, L, L, H, L, L, d(0, 5), L], history: [45] })).toMatchObject({ ws: 37 });
  });

  it('with west 1: 35 at 66 (and 45 unchanged)', () => {
    expect(news({ turn: 12, rnd: [L, L, L, L, L, about(66)] }, westward)).toMatchObject({ ws: 35, draws: 6 });
    expect(news({ turn: 12, rnd: [L, L, L, L, L, upTo(66), L, L, L, d(0, 5), L] }, westward)).toMatchObject({ ws: 37, draws: 11 });
  });

  it('pick 33: unless c25 > 2 or r < 90 + qW - west × 20', () => {
    expect(news({ turn: 12, rnd: [L, L, L, L, from(90), about(50)] })).toMatchObject({ ws: 34, draws: 6 });
    expect(news({ turn: 12, rnd: [L, L, L, L, from(90), upTo(50)] })).toMatchObject({ ws: 33, draws: 6 });
    expect(news({ turn: 12, rnd: [L, L, L, L, about(89), L, d(1, 5), L] })).toMatchObject({ ws: 38, draws: 8 });
    expect(news({ turn: 12, rnd: [L, L, L, L, H, L, d(1, 5), L], history: [25, 33, 34] })).toMatchObject({ ws: 38, draws: 8 });
    expect(news({ turn: 12, rnd: [L, L, L, L, H, H, L], history: [0, 0, 25, 34] })).toMatchObject({ ws: 33, draws: 7 });
    // The last turn's two bytes count twice: 25 and 34 there make c25 4, no pick.
    expect(news({ turn: 12, rnd: [L, L, L, L, H, L, d(1, 5), L], history: [25, 34] })).toMatchObject({ ws: 38, draws: 8 });
    // West 1: the threshold 70 (and the chain's three draws first).
    expect(news({ turn: 12, rnd: [L, L, L, L, L, L, L, from(70), H] }, westward)).toMatchObject({ ws: 34, draws: 9 });
  });

  it('pick 33 out of tries: ws its last, the year goes on to the filler', () => {
    const r = news({ turn: 12, rnd: [L, L, L, L, H, ...Array(20).fill(L), L, d(2, 5), L], history: [33] });
    expect(r).toMatchObject({ ws: 39, draws: 5 + 20 + 3 });
  });

  it('the filler: winter at 60; 37 + D(5), or 11 + D(5) after an r over 30; again while in the history', () => {
    expect(news({ turn: 15, rnd: [L, L, L, L, L, about(60), about(60)] })).toMatchObject({ ws: 44, draws: 7 });
    expect(news({ turn: 15, rnd: [L, L, L, L, L, upTo(60), d(4, 5), upTo(30)] })).toMatchObject({ ws: 41, draws: 8 });
    expect(news({ turn: 13, rnd: [L, L, L, L, L, H, d(4, 5), about(30), d(3, 5)] })).toMatchObject({ ws: 14, draws: 9 });
    expect(news({ turn: 13, rnd: [L, L, L, L, L, L, d(4, 5), L, d(3, 5), H, d(0, 5)], history: [41] })).toMatchObject({ ws: 11, draws: 11 });
    const many = news({ turn: 13, rnd: [L, L, L, L, L, L, ...Array(20).fill([d(0, 5), L]).flat()], history: [37] });
    expect(many).toMatchObject({ ws: 37, draws: 6 + 40 });
  });

  it('the chain: only with west 1, best ≤ 2 and not turn 11', () => {
    expect(news({ turn: 12, rnd: [about(25), about(77)] }, westward)).toMatchObject({ hl: 24, ws: 25, draws: 2 });
    expect(news({ turn: 12, rnd: [upTo(25), H, L, L, L, L, L, L, L, d(0, 5), L] }, westward)).toMatchObject({ hl: 255, ws: 37, draws: 11 });
    expect(news({ turn: 12, rnd: [H, upTo(77), L, L, L, L, L, L, L, d(0, 5), L] }, westward)).toMatchObject({ hl: 24, ws: 37, draws: 11 });
    expect(news({ turn: 12, rnd: [L, L, about(50), d(1, 2), L, L, L, L, L, L, d(0, 5), L] }, westward)).toMatchObject({ hl: 48, ws: 37, draws: 12 });
    expect(news({ turn: 12, rnd: [L, L, upTo(50), L, L, L, L, L, L, d(0, 5), L] }, westward)).toMatchObject({ hl: 255, draws: 11 });
    expect(news({ turn: 12, rnd: [H, H], history: [24] }, westward)).toMatchObject({ hl: 25, ws: 26 });
    expect(news({ turn: 12, rnd: [H, H], history: [25] }, westward)).toMatchObject({ hl: 26, ws: 27 });
    expect(news({ turn: 12, rnd: [L, L, L, L, L, L, d(0, 5), L], history: [26] }, westward)).toMatchObject({ hl: 255, ws: 37, draws: 8 });
    expect(news({ turn: 12, rnd: [L, L, L, L, L, L, d(0, 5), L], history: [27] }, westward)).toMatchObject({ hl: 255, ws: 37, draws: 8 });
    expect(news({ turn: 11, rnd: [L, L, L, L, L, L, d(0, 5), L] }, westward)).toMatchObject({ hl: 255, draws: 8 });
  });

  it('the chain with qW: t1 = 40 + (qW - 15)', () => {
    expect(news({ turn: 12, rnd: [about(28), L, L, L, L, L, L, L, d(0, 5), L] }, (st) => (westward(st), st.poke(TU + 573, 13)))).toMatchObject({ hl: 24 });
    expect(news({ turn: 12, rnd: [upTo(28), L, H, d(0, 2)] }, (st) => (westward(st), st.poke(TU + 573, 13)))).toMatchObject({ hl: 47 });
  });
});

describe('module Q: year 4 (turns 16-20)', () => {
  /** Everything low from the step after the chain on: 59, 36, the two picks' tests, 32, 30, 35, 45, the filler's r. */
  const REST = Array(9).fill(L);

  it('the chain (t1 30 + qW, t2 80 + qW, t3 30), unless best > 5', () => {
    expect(news({ turn: 17, rnd: [about(30), about(80)] })).toMatchObject({ hl: 24, ws: 25, draws: 2 });
    expect(news({ turn: 17, rnd: [upTo(30), L, about(30), d(0, 2), ...REST, d(0, 6), L] })).toMatchObject({ hl: 47 });
    expect(news({ turn: 17, rnd: [H, H, H, ...REST, d(0, 6), L], history: [28] })).toMatchObject({ hl: 29, ws: 37, draws: 14 });
    expect(news({ turn: 17, rnd: [about(10), L, L, L, L, L, L, L, L, d(0, 6), L], history: [29] })).toMatchObject({ hl: 59, ws: 37, draws: 11 });
  });

  it('59: best > 5 and c29 < 5 and r > 10; the year goes on', () => {
    expect(news({ turn: 17, rnd: [upTo(10), L, L, L, L, L, L, L, L, d(0, 6), L], history: [29] })).toMatchObject({ hl: 255, ws: 37, draws: 11 });
    expect(news({ turn: 17, rnd: [H, L, L, L, L, L, L, L, L, d(0, 6), L], history: [29, 29, 29, 29, 29] })).toMatchObject({ hl: 255 });
    expect(news({ turn: 17, rnd: [H, L, L, L, L, L, L, L, L, d(0, 6), L], history: [0, 0, 29, 59, 59, 59] })).toMatchObject({ hl: 59 });
    expect(news({ turn: 17, rnd: [H, L, L, L, L, L, L, L, L, d(0, 6), L], history: [29, 59, 59] })).toMatchObject({ hl: 255 });
  });

  it('36: turn above 17, r > qW + 133 - turn × 3', () => {
    expect(news({ turn: 18, rnd: [L, L, L, L, about(79)] })).toMatchObject({ ws: 36, draws: 5 });
    expect(news({ turn: 18, rnd: [L, L, L, L, upTo(79), L, L, L, L, L, L, L, d(0, 6), L] })).toMatchObject({ ws: 37 });
    expect(news({ turn: 17, rnd: [L, L, L, L, H, L, L, L, L, L, L, L, d(0, 6), L] })).toMatchObject({ ws: 37 });
    expect(news({ turn: 18, rnd: [L, L, L, L, H, L, L, L, L, L, L, L, d(0, 6), L], history: [36] })).toMatchObject({ ws: 37 });
  });

  it('pick 33 at qW + 130 - turn × 4; pick 19 at qH + 125 - turn × 4', () => {
    // Turn 17: 62 and 57.
    expect(news({ turn: 17, rnd: [L, L, L, L, L, from(62), H] })).toMatchObject({ ws: 34, draws: 7 });
    expect(news({ turn: 17, rnd: [L, L, L, L, L, about(61), from(57), upTo(33)] })).toMatchObject({ ws: 19, draws: 8 });
    expect(news({ turn: 17, rnd: [L, L, L, L, L, about(61), H, about(33)] })).toMatchObject({ ws: 49 });
    expect(news({ turn: 17, rnd: [L, L, L, L, L, about(61), H, about(66)] })).toMatchObject({ ws: 50 });
    expect(news({ turn: 17, rnd: [L, L, L, L, L, about(61), H, upTo(66)] })).toMatchObject({ ws: 49 });
    expect(news({ turn: 17, rnd: [L, L, L, L, L, about(61), H, H, L], history: [50] })).toMatchObject({ ws: 19, draws: 9 });
    expect(news({ turn: 17, rnd: [L, L, L, L, L, L, H, L, L, L, L, L, d(0, 6), L], history: [0, 0, 19, 49, 50] })).toMatchObject({ ws: 37, draws: 14 });
  });

  it('pick 19 out of tries: the year goes on', () => {
    const r = news({ turn: 17, rnd: [L, L, L, L, L, L, H, ...Array(20).fill(L), L, L, L, L, L, d(1, 6), L], history: [19] });
    expect(r).toMatchObject({ ws: 38, draws: 7 + 20 + 7 });
  });

  it('32 (10), 30 (10 + qW), 35 (qW + 138 - turn × 3), 45 (85)', () => {
    const base = [L, L, L, L, L, L, L];
    expect(news({ turn: 17, rnd: [...base, about(10)] }, (st) => setStatus(st, 8, 0))).toMatchObject({ ws: 32, draws: 8 });
    expect(news({ turn: 17, rnd: [...base, upTo(10), about(10)] }, (st) => (setStatus(st, 8, 0), setStatus(st, 1, 0)))).toMatchObject({ ws: 30, draws: 9 });
    expect(news({ turn: 17, rnd: [...base, L, L, about(87)] })).toMatchObject({ ws: 35, draws: 10 });
    expect(news({ turn: 17, rnd: [...base, L, L, upTo(87), about(85)] })).toMatchObject({ ws: 45, draws: 11 });
  });

  it('the filler: turn 16 gives 16; 37 + D(6) or 17 + D(5)', () => {
    expect(news({ turn: 16, rnd: [L, L, L, L, L, L, L, L, L, L, L, L] })).toMatchObject({ ws: 16, draws: 12 });
    expect(news({ turn: 17, rnd: [L, L, L, L, L, L, L, L, L, L, L, L, d(5, 6), L] })).toMatchObject({ ws: 42, draws: 14 });
    expect(news({ turn: 17, rnd: [L, L, L, L, L, L, L, L, L, L, L, L, d(5, 6), H, d(4, 5)] })).toMatchObject({ ws: 21, draws: 15 });
    expect(news({ turn: 20, rnd: [L, L, L, L, L, L, L, L, L, L, L, about(60), H] })).toMatchObject({ ws: 44, draws: 13 });
  });
});

describe('module Q: year 5 (turns 21-25)', () => {
  it('the chain (t1 qW + 20, t2 50 + qW, t3 30)', () => {
    expect(news({ turn: 22, rnd: [about(20), about(50)] })).toMatchObject({ hl: 24, ws: 25, draws: 2 });
    expect(news({ turn: 22, rnd: [upTo(20), upTo(50), H, d(1, 2), L, H] })).toMatchObject({ hl: 48, ws: 36, draws: 6 });
    expect(news({ turn: 22, rnd: [upTo(20), upTo(50), about(30), d(1, 2), L, H] })).toMatchObject({ hl: 48, ws: 36, draws: 6 });
    expect(news({ turn: 22, rnd: [upTo(20), upTo(50), upTo(30), L, H] })).toMatchObject({ hl: 255, ws: 36, draws: 5 });
  });

  it('36 at qW + 134 - turn × 5', () => {
    // Turn 22: 24.
    expect(news({ turn: 22, rnd: [L, L, L, L, about(24)] })).toMatchObject({ ws: 36, draws: 5 });
    expect(news({ turn: 22, rnd: [L, L, L, L, upTo(24), L, L, L, L, L, L, L, L, L, L, L] })).toMatchObject({ ws: 42 });
  });

  it('pick 33 at qW + 130 - turn × 3, pick 19 at qH + 130 - turn × 3', () => {
    // Turn 22: 64 both.
    expect(news({ turn: 22, rnd: [L, L, L, L, L, from(64), L] })).toMatchObject({ ws: 33, draws: 7 });
    expect(news({ turn: 22, rnd: [L, L, L, L, L, about(63), from(64), L] })).toMatchObject({ ws: 19, draws: 8 });
  });

  it('35 (40 + qW), 56 (60 + qH), 57 (80 + qH), 60 (c57 1 or 2, 60 + qH), 20 (50)', () => {
    const base = [L, L, L, L, L, L, L];
    expect(news({ turn: 22, rnd: [...base, about(40)] })).toMatchObject({ ws: 35, draws: 8 });
    expect(news({ turn: 22, rnd: [...base, upTo(40), about(60)] })).toMatchObject({ ws: 56, draws: 9 });
    expect(news({ turn: 22, rnd: [...base, L, upTo(60), about(80)] })).toMatchObject({ ws: 57, draws: 10 });
    expect(news({ turn: 22, rnd: [...base, L, L, H, about(60)], history: [60] })).toMatchObject({ ws: 60, draws: 11 });
    expect(news({ turn: 22, rnd: [...base, L, L, H, about(60), L, L], history: [0, 0, 57, 57] })).toMatchObject({ ws: 60 });
    expect(news({ turn: 22, rnd: [...base, L, L, L, H, about(50)], history: [57, 60, 57] })).toMatchObject({ ws: 20, draws: 12 });
    expect(news({ turn: 22, rnd: [...base, L, L, L, upTo(60), about(50)], history: [57] })).toMatchObject({ ws: 20 });
  });

  it('the late filler with c36 0: 42, 52 or 54', () => {
    const base = Array(12).fill(L);
    expect(news({ turn: 22, rnd: [...base, upTo(33)] })).toMatchObject({ ws: 42, draws: 13 });
    expect(news({ turn: 22, rnd: [...base, about(33)] })).toMatchObject({ ws: 52 });
    expect(news({ turn: 22, rnd: [...base, upTo(66)] })).toMatchObject({ ws: 52 });
    expect(news({ turn: 22, rnd: [...base, about(66)] })).toMatchObject({ ws: 54 });
    expect(news({ turn: 22, rnd: [...base, H, L], history: [54] })).toMatchObject({ ws: 42, draws: 14 });
  });

  it('the late filler with c36 > 0: 51 + D(4), 58 after an r over 80; 53 again while c29 is 0', () => {
    const base = Array(12).fill(L); // 36's step drawn, then no 36 (c36 > 0)
    const h = [36];
    expect(news({ turn: 22, rnd: [...base, d(0, 4), upTo(80)], history: h })).toMatchObject({ ws: 51, draws: 14 });
    expect(news({ turn: 22, rnd: [...base, d(0, 4), about(80)], history: h })).toMatchObject({ ws: 58 });
    expect(news({ turn: 22, rnd: [...base, d(2, 4), L, d(3, 4), L], history: h })).toMatchObject({ ws: 54, draws: 16 });
    expect(news({ turn: 22, rnd: [...base, d(2, 4), L], history: [36, 59] })).toMatchObject({ ws: 53, draws: 14 });
    const r = news({ turn: 22, rnd: [...base, ...Array(20).fill([d(2, 4), L]).flat()], history: h });
    expect(r).toMatchObject({ ws: 53, draws: 12 + 40 });
  });
});

describe('module Q: year 6 (turns 26 on)', () => {
  it('unless best > 5: hl best + 24, ws hl + 1, no draws', () => {
    expect(news({ turn: 26, rnd: [] })).toMatchObject({ hl: 24, ws: 25, draws: 0 });
    expect(news({ turn: 27, rnd: [], history: [0, 0, 27] })).toMatchObject({ hl: 28, ws: 29, draws: 0 });
  });

  it('best 5: hl 29 and the year goes on; 36 with no draw past the 59 step', () => {
    expect(news({ turn: 27, rnd: [H], history: [28] })).toMatchObject({ hl: 29, ws: 36, draws: 1 });
  });

  it('59 at 10 + qW', () => {
    expect(news({ turn: 27, rnd: [about(10)], history: [29] })).toMatchObject({ hl: 59, ws: 36, draws: 1 });
    expect(news({ turn: 27, rnd: [upTo(10)], history: [29] })).toMatchObject({ hl: 255, ws: 36 });
    expect(news({ turn: 27, rnd: [upTo(13)], history: [29] }, (st) => st.poke(TU + 573, 28))).toMatchObject({ hl: 255 });
  });

  it('pick 33 at qW + 144 - turn × 4; the unused draw; 56 (15), 57 (20 + qH), 60 (50), 20 (20 + qH)', () => {
    const h = [29, 36];
    // Turn 27: 36.
    expect(news({ turn: 27, rnd: [L, from(36), H], history: h })).toMatchObject({ hl: 255, ws: 34, draws: 3 });
    expect(news({ turn: 27, rnd: [L, about(35), H, about(15)], history: h })).toMatchObject({ ws: 56, draws: 4 });
    expect(news({ turn: 27, rnd: [L, L, L, upTo(15), about(20)], history: h })).toMatchObject({ ws: 57, draws: 5 });
    expect(news({ turn: 27, rnd: [L, L, L, L, H, about(50)], history: [...h, 57] })).toMatchObject({ ws: 60, draws: 6 });
    expect(news({ turn: 27, rnd: [L, L, L, L, L, upTo(50), about(20)], history: [...h, 57] })).toMatchObject({ ws: 20, draws: 7 });
    expect(news({ turn: 27, rnd: [L, L, L, L, L, L, upTo(20), d(1, 4), L], history: [...h, 57] })).toMatchObject({ ws: 52, draws: 9 });
  });
});

describe('module Q: storing the events and the picture', () => {
  const KINDS: Record<number, number[]> = {
    0: [1, 5, 8, 10, 14, 20, 38, 42, 56],
    1: [2, 6, 11, 12, 13, 15, 17, 28, 37, 40, 41, 55],
    3: [3, 9, 21, 26, 27, 43, 44, 47, 48, 54],
    7: [19, 33, 34, 49, 50],
    8: [30, 31],
    9: [32],
    10: [24, 25, 29, 53, 59],
    11: [35],
    12: [36, 46, 58],
  };

  it('the kind of every number', () => {
    for (let e = 0; e <= 256; e++) {
      const listed = Object.entries(KINDS).find(([, es]) => es.includes(e));
      expect(pictureKind(e), `event ${e}`).toBe(e > 250 ? 2 : listed ? Number(listed[0]) : 2);
    }
  });

  it('UN: hl\'s kind, or ws\'s when above 6; UN+10, UN+11 the events less one; UN+1 the desertion flag', () => {
    const r = news({ turn: 22, rnd: [about(20), about(50)] });
    expect([r.su.state.peek(UN), r.su.state.peek(UN + 1), r.su.state.peek(UN + 10), r.su.state.peek(UN + 11)]).toEqual([10, 0, 23, 24]);
    const r2 = news({ turn: 12, rnd: [L, L, L, L, H, H] }); // ws 34 (kind 7), hl none (kind 2)
    expect([r2.su.state.peek(UN), r2.su.state.peek(UN + 10), r2.su.state.peek(UN + 11)]).toEqual([7, 255, 33]);
    const r3 = news({ turn: 12, rnd: [L, L, about(86)] }); // ws 35: 11
    expect(r3.su.state.peek(UN)).toBe(11);
    const r4 = news({ turn: 1 }); // hl 1, ws none
    expect([r4.su.state.peek(UN), r4.su.state.peek(UN + 10), r4.su.state.peek(UN + 11)]).toEqual([0, 0, 255]);
    const r5 = news({ turn: 17, rnd: [L, L, L, L, L, L, L, L, L, L, L, L, d(5, 6), L] }); // ws 42 (kind 0), hl none
    expect(r5.su.state.peek(UN)).toBe(2);
    const r6 = news({ turn: 12, rnd: [L, L, L, L, L, L, d(0, 5), L] }, (st) => {
      westward(st);
    }); // west, chain low: hl 255; ws 37: kind 1, not above 6
    expect(r6.su.state.peek(UN)).toBe(2);
    const r7 = news({ turn: 2, rnd: [L, L, L, L, L, d(0, 4)] }); // hl 2 (kind 1)
    expect(r7.su.state.peek(UN)).toBe(1);
  });

  it('what Q leaves: no writes outside the doc\'s list (a later turn with a conquest)', () => {
    const su = setup({ turn: 14 });
    conquestScene(su.state);
    const before = su.state.bytes.slice();
    run(su);
    const allowed = (a: number) =>
      (a >= NA && a < NA + 100) || a === TU || (a >= TU + 6 && a <= TU + 25) || (a >= MG && a < MG + 255 * 9) ||
      (a >= TU + 607 && a < TU + 632) || (a >= TU + 458 && a < TU + 607) || (a >= UD && a < UD + 4 * 340) ||
      (a >= MAP && a < MAP + 70 * 48) || (a >= UN && a < UN + 33) || (a >= TU + 642 && a < TU + 672) || a === TU + 3 || a === 0xfca7;
    const changed: number[] = [];
    for (let i = 0; i < before.length; i++) if (before[i] !== su.state.bytes[i] && !allowed(0xd000 + i)) changed.push(0xd000 + i);
    expect(changed).toEqual([]);
  });
});

describe('module Q: draws and comparison mode', () => {
  it('no rndKey, no rndPoll', () => {
    const su = setup({ turn: 17 });
    const keyed: unknown[] = [];
    su.ctx.rndKey = (...parts: unknown[]) => void keyed.push(parts);
    su.ctx.rndPoll = () => void keyed.push('poll');
    run(su);
    expect(keyed).toEqual([]);
    expect(su.drawn.length).toBeGreaterThan(0);
  });

  it('turn 1, an instant victory, the end of the war: no draws', () => {
    expect(news({ turn: 1 }).draws).toBe(0);
    expect(news({ turn: 9 }, (st) => setStatus(st, 1, 4)).draws).toBe(0);
    expect(news({ turn: 33 }).draws).toBe(0);
  });
});
