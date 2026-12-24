// The presenter, checked against docs/rules/computer-whitestone.md on screens built here (a
// made-up map, tile graphics, font and word list, with WL.INIT's table values in main memory):
// making it; the stretch begun (Part 1); B's screen (Part 2); C's screen (Part 3); a key of the
// movement phase (Part 4: a step, a unit's move begun with its centring, the marker taken off
// when a move ends, the slot order, going aboard and ashore, the map's edges, the tables
// asked at each change); K's end pause, K with no units and a hero's result (Part 5); E's, K's, W's and A's screens and the waits that draw nothing (Part 5);
// F's and J's prompts noted and painted over (Parts 5 and 6); the pauses (each with its cycles,
// its label and its frame); what it writes into the state block and the real screen; D's menus
// and cursor; the limits (no Whitestone units, a mid-game switch, a turn past 30).
//
// Each screen action the doc lists is checked as the exact call on the presenter's screen, in
// order; the same calls are then made on a reference screen started from the same memory, and
// the presenter's main memory and pause frames must equal the reference's byte for byte (so
// nothing else is written, directly or otherwise).

import { describe, expect, it } from 'vitest';
import type { KeyWait, MapTablesApi, PauseLabel, ScreenApi } from '../../engine/api';
import { Module } from '../../engine/rules/context';
import { MG, SL, StateBlock, TU, UD, UN } from '../../engine/state/block';
import { createMapDisplay } from '../screen/map-display';
import { createScreen } from '../screen/screen';
import { Presenter } from './presenter';

type Call = unknown[];
type Delay = [number, PauseLabel | undefined, Uint8Array];

const MAP = 0xedf8;
const GFX = 0x9700;
const FONT = 0xfd00;
const WORDS = 0xde53;
const MAIN = 0xc000;

/** Whitestone's slot entry k's address. */
const ws = (k: number) => UD + 4 * (180 + k);

// ---- The made-up game ----------------------------------------------------------------------

/** A state with a made-up map, every slot off the map, a font and HIGHLORD and WHITESTONE. */
function makeState(): StateBlock {
  const state = new StateBlock();
  for (let y = 0; y < 48; y++) for (let x = 0; x < 70; x++) state.poke(MAP + 70 * y + x, (x * 7 + y * 3) % 60);
  for (let k = 0; k < 340; k++) {
    state.poke(UD + 4 * k, 254);
    state.poke(UD + 4 * k + 1, 254);
  }
  for (let i = 0; i < 0x300; i++) state.poke(FONT + i, (i * 29 + (i >> 3) * 5 + 3) & 0x7f);
  let a = WORDS;
  for (const w of ['HIGHLORD', 'WHITESTONE']) {
    for (const c of w) state.poke(a++, c.charCodeAt(0) | 128);
    state.poke(a++, 255);
  }
  state.poke(TU + 1, 1);
  state.poke(UN + 30, 1);
  return state;
}

/** Main memory as the game's would be: DRAW.F's tables, the window, a hi-res pattern. */
function fillMain(ram: Uint8Array, seed: number): void {
  for (let i = 0x2000; i < 0x4000; i++) ram[i] = (i * 7 + seed) & 0xff;
  for (let i = 0x0400; i < 0x0800; i++) ram[i] = 160;
  for (let j = 0; j < 4096; j++) ram[GFX + j] = ((j >> 5) * 37 + (j & 31) * 11 + seed) & 0xff;
  const word = (a: number, v: number) => {
    ram[a] = v & 0xff;
    ram[a + 1] = v >> 8;
  };
  word(0x0c80, GFX);
  word(0x0c82, UD);
  word(0x0c84, MAP);
  ram[0x0c86] = 180;
  ram[0x0c87] = 160;
  ram[0x0c8a] = 2;
  ram[0x0c8b] = 0;
  ram[0x0c8c] = 80;
  ram[0x0c8d] = 96;
  ram[0x0c90] = 50;
  ram[0x0c91] = 38;
  ram[0x0c92] = 69;
  ram[0x0c93] = 47;
  word(0x0c9e, GFX);
  for (let c = 0; c < 128; c++) ram[0x0d00 + c] = c < 64 ? c : 200 + (c & 31);
  ram[0x0345] = 255;
  ram[0x0370] = 0;
  ram[0x0318] = 10;
  ram[0x0319] = 12;
  ram[0x20] = 0;
  ram[0x21] = 40;
  ram[0x22] = 2;
  ram[0x23] = 20;
  ram[0x24] = 5;
  ram[0x25] = 22;
  ram[0x32] = 255;
  ram[0x28] = 0x50;
  ram[0x29] = 0x07;
}

/** A screen that records every call made on it (and on its map), with its pauses' frames. */
function recorder(target: ScreenApi): { screen: ScreenApi; calls: Call[]; delays: Delay[] } {
  const calls: Call[] = [];
  const delays: Delay[] = [];
  const trim = (a: unknown[]): unknown[] => {
    const b = [...a];
    while (b.length > 0 && b[b.length - 1] === undefined) b.pop();
    return b;
  };
  const wrap = <T extends object>(t: T, prefix: string): T =>
    new Proxy(t, {
      get(o, p) {
        if (prefix === '' && p === 'map') return map;
        const v = Reflect.get(o, p) as unknown;
        if (typeof v !== 'function') return v;
        return (...a: unknown[]) => {
          calls.push([prefix + String(p), ...trim(a)]);
          return (v as (...x: unknown[]) => unknown).apply(o, a);
        };
      },
      set(o, p, v) {
        if (p !== 'onDelay') calls.push(['set', prefix + String(p), v]);
        return Reflect.set(o, p, v);
      },
    });
  const map = wrap(target.map, 'map.');
  const screen = wrap(target, '');
  target.onDelay = (c, l) => delays.push([c, l, Uint8Array.from(target.hires())]);
  return { screen, calls, delays };
}

interface Fixture {
  state: StateBlock;
  real: ScreenApi;
  p: Presenter;
  target: ScreenApi;
  calls: Call[];
  delays: Delay[];
  tablesAsked: number;
  maxX: number;
  maxY: number;
}

function tablesOf(maxX: number, maxY: number): MapTablesApi {
  return {
    tileHeight: new Uint8Array(128),
    tileElevation: new Uint8Array(128),
    tileCost: new Uint8Array(128),
    positionBase: UD,
    mapBase: MAP,
    slotCounts: [180, 160],
    maxX,
    maxY,
    twoWay: false,
    stepMajor: new Uint8Array(129),
    stepMinor: new Uint8Array(129),
    arcMasks: new Uint8Array(8),
  };
}

function fixture(): Fixture {
  const state = makeState();
  const real = createScreen(state, undefined, createMapDisplay);
  fillMain(real.ram, 1);
  const target = createScreen(state, undefined, createMapDisplay);
  const rec = recorder(target);
  const f = { state, real, target, calls: rec.calls, delays: rec.delays, tablesAsked: 0, maxX: 69, maxY: 47 } as Fixture;
  f.p = new Presenter(state, () => {
    f.tablesAsked += 1;
    return tablesOf(f.maxX, f.maxY);
  }, rec.screen);
  return f;
}

/** A fixture with the stretch begun on the real screen's frame and memory. */
function begun(): Fixture {
  const f = fixture();
  f.p.begin(f.real.hires(), f.real.ram);
  return f;
}

/** The calls made on `screen`, as the recorder writes them. */
function run(screen: ScreenApi, calls: Call[]): void {
  for (const [name, ...args] of calls) {
    const n = name as string;
    if (n.startsWith('map.')) {
      (screen.map as unknown as Record<string, (...a: unknown[]) => void>)[n.slice(4)]!(...args);
    } else {
      (screen as unknown as Record<string, (...a: unknown[]) => void>)[n]!(...args);
    }
  }
}

/** The first address where two memories differ, or -1. */
function firstDiff(a: Uint8Array, b: Uint8Array): number {
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return i;
  return -1;
}

/**
 * `act` on the presenter: its calls must be `expected`; the same calls on a reference screen
 * started from `start` (the presenter's memory before, unless given) must leave the same memory
 * and make the same pauses with the same frames. Returns what `act` returned.
 */
function check<T>(f: Fixture, act: () => T, expected: Call[], start?: Uint8Array): T {
  const before = Uint8Array.from(start ?? f.target.ram);
  f.calls.length = 0;
  f.delays.length = 0;
  const result = act();
  expect(f.calls).toEqual(expected);
  const ref = createScreen(f.state, before, createMapDisplay);
  const refDelays: Delay[] = [];
  ref.onDelay = (c, l) => refDelays.push([c, l, Uint8Array.from(ref.hires())]);
  run(ref, expected);
  expect(firstDiff(f.target.ram, ref.ram)).toBe(-1);
  expect(f.delays.length).toBe(refDelays.length);
  f.delays.forEach((d, i) => {
    expect(d[0]).toBe(refDelays[i]![0]);
    expect(d[1]).toBeUndefined();
    expect(firstDiff(d[2], refDelays[i]![2])).toBe(-1);
  });
  return result;
}

const pauses = (f: Fixture) => f.delays.map((d) => [d[0], d[1]]);

const windowOn = (x: number, y: number): Call[] => [
  ['poke', 8, x], ['poke', 9, y], ['call', 3534], ['work', 530000],
  ['poke', 8, x], ['poke', 9, y], ['call', 3492], ['work', 330000],
];
const word = (w: number): Call[] => [['poke', 0, w], ['poke', 44, 83], ['poke', 45, 222], ['call', 3537]];
const wholeWindow: Call[] = [['poke', 32, 0], ['poke', 33, 40], ['poke', 34, 0], ['poke', 35, 24]];
const stepCalls = (ox: number, oy: number, nx: number, ny: number): Call[] => [
  ['map.changedSquare', ox, oy], ['poke', 8, nx], ['poke', 9, ny], ['map.follow'], ['map.changedSquare'],
  ['map.cursor'], ['work', 380000],
];

const MOVING: Call[] = [
  ['poke', 880, 0], ['home'], ['call', 3528],
  ['poke', 3225, 1], ['poke', 801, 0], ['poke', 798, 0], ['poke', 837, 255], ['poke', 843, 255],
  ...windowOn(0, 0),
  ['poke', 8, 0], ['poke', 9, 0], ['call', 3492],
  ['vtab', 22], ['htab', 11], ['print', 'WHITESTONE MOVING'], ['cr'],
];
const E_SCREEN: Call[] = [
  ...wholeWindow, ['home'], ['call', 3528], ['boxAt', 0, 0, 39, 23], ['boxAt', 7, 9, 30, 13],
  ['vtab', 12], ['htab', 10], ['print', 'PLEASE WAIT A MOMENT'], ['cr'],
];
const kScreen = (w: number): Call[] => [
  ...wholeWindow, ['home'], ['call', 3528], ['boxAt', 0, 0, 39, 23], ['boxAt', 5, 8, 33, 12],
  ['vtab', 11], ['htab', 8], ...word(w), ['print', ' SUBVERSION PHASE'], ['cr'],
];

/** Puts Whitestone's slot k at (x, y) in the state. */
function place(f: Fixture, k: number, x: number, y: number): void {
  f.state.poke(ws(k), x);
  f.state.poke(ws(k) + 1, y);
}

/** The state block's bytes now, as `afterKey`'s `before`. */
const snap = (f: Fixture) => Uint8Array.from(f.state.bytes);

/** A stretch begun with C's screen drawn and slot k at (x, y). */
function moving(k = 3, x = 2, y = 3): Fixture {
  const f = begun();
  place(f, k, x, y);
  f.p.moving();
  return f;
}

const U2 = MG + 255 * 2;
const DIRECTION: KeyWait = { kind: 'direction', x: 0, y: 0 };
const HERO = (options: string[], selected = 1): KeyWait => ({ kind: 'menu', title: 'HERO', options, selected });
const K_END_1 = (3000 + 500) * 677;
const SPACE = (screen: string): KeyWait => ({ kind: 'space', screen });

// ---- Making it -----------------------------------------------------------------------------

describe('the constructor', () => {
  it('draws, writes and asks nothing, and keeps the screen it is given', () => {
    const f = fixture();
    const state = Uint8Array.from(f.state.bytes);
    expect(f.calls).toEqual([]);
    expect(f.tablesAsked).toBe(0);
    expect(firstDiff(f.target.ram, new Uint8Array(MAIN))).toBe(-1);
    expect(firstDiff(f.state.bytes, state)).toBe(-1);
    expect(f.p.screen.ram).toBe(f.target.ram);
    const p2 = new Presenter(f.state, () => tablesOf(69, 47), f.target);
    expect(p2.screen).toBe(f.target);
  });
});

// ---- Part 1 --------------------------------------------------------------------------------

describe('begin (Part 1)', () => {
  it('takes main memory from ram and the hi-res page from the frame shown, with no call', () => {
    const f = fixture();
    const shown = new Uint8Array(8192 + 100).map((_, i) => (i * 13 + 5) & 0xff);
    const ram = new Uint8Array(0x10000).map((_, i) => (i * 3 + 1) & 0xff);
    const state = Uint8Array.from(f.state.bytes);
    f.p.begin(shown, ram);
    expect(f.calls).toEqual([]);
    expect(f.delays).toEqual([]);
    const want = Uint8Array.from(ram.subarray(0, MAIN));
    want.set(shown.subarray(0, 8192), 0x2000);
    expect(firstDiff(f.target.ram, want)).toBe(-1);
    expect(f.target.ram.length).toBe(MAIN);
    expect(firstDiff(f.state.bytes, state)).toBe(-1);
    expect(f.target.textMode).toBe(false);
    expect(f.target.clears).toBe(0);
  });

  it('works with exactly 8,192 and 49,152 bytes', () => {
    const f = fixture();
    const shown = new Uint8Array(8192).fill(77);
    const ram = new Uint8Array(MAIN).fill(9);
    f.p.begin(shown, ram);
    expect(f.target.ram[0x1fff]).toBe(9);
    expect(f.target.ram[0x2000]).toBe(77);
    expect(f.target.ram[0x3fff]).toBe(77);
    expect(f.target.ram[0x4000]).toBe(9);
    expect(f.target.ram[0xbfff]).toBe(9);
  });

  it('leaves the screen\'s textMode and clears alone', () => {
    const f = fixture();
    f.target.textMode = true;
    f.target.clears = 7;
    f.p.begin(f.real.hires(), f.real.ram);
    expect(f.target.textMode).toBe(true);
    expect(f.target.clears).toBe(7);
  });

  it('forgets the module last drawn, so E\'s screen is drawn again', () => {
    const f = begun();
    f.p.module(Module.Diplomacy, SPACE('x'), f.real);
    check(f, () => f.p.module(Module.Diplomacy, SPACE('x'), f.real), []);
    f.p.begin(f.real.hires(), f.real.ram);
    check(f, () => f.p.module(Module.Diplomacy, SPACE('x'), f.real), E_SCREEN);
  });
});

// ---- Part 2 --------------------------------------------------------------------------------

describe('objectives (Part 2)', () => {
  it('draws B\'s screen with WHITESTONE at column 5, with no pause and no window set', () => {
    const f = begun();
    const state = Uint8Array.from(f.state.bytes);
    check(f, () => f.p.objectives(), [
      ['home'], ['call', 3528], ['vtab', 10], ['htab', 5], ['print', 'WHITESTONE SETTING OBJECTIVES'], ['cr'],
    ]);
    expect(f.delays).toEqual([]);
    expect(firstDiff(f.state.bytes, state)).toBe(-1);
  });

  it('works in the window begin left (a narrow one)', () => {
    const f = fixture();
    f.real.ram[0x20] = 4;
    f.real.ram[0x21] = 30;
    f.real.ram[0x22] = 6;
    f.real.ram[0x23] = 14;
    f.p.begin(f.real.hires(), f.real.ram);
    check(f, () => f.p.objectives(), [
      ['home'], ['call', 3528], ['vtab', 10], ['htab', 5], ['print', 'WHITESTONE SETTING OBJECTIVES'], ['cr'],
    ]);
  });
});

// ---- Part 3 --------------------------------------------------------------------------------

describe('moving (Part 3)', () => {
  it('draws C\'s screen: the corner, its two pauses, the marker and WHITESTONE MOVING', () => {
    const f = begun();
    place(f, 0, 0, 0);
    place(f, 5, 2, 1);
    const state = Uint8Array.from(f.state.bytes);
    check(f, () => f.p.moving(), MOVING);
    expect(pauses(f)).toEqual([[530000, undefined], [330000, undefined]]);
    expect(f.target.ram[0x0318]).toBe(0);
    expect(f.target.ram[0x0319]).toBe(0);
    expect(f.tablesAsked).toBe(0);
    expect(firstDiff(f.state.bytes, state)).toBe(-1);
  });

  it('leaves the module last drawn as it was', () => {
    const f = begun();
    f.p.module(Module.Subversion, SPACE('x'), f.real);
    f.p.moving();
    check(f, () => f.p.module(Module.Subversion, SPACE('x'), f.real), []);
  });
});

// ---- Part 4 --------------------------------------------------------------------------------

describe('afterKey (Part 4)', () => {
  it('draws nothing and asks no tables when no Whitestone entry changed', () => {
    const f = moving();
    const before = snap(f);
    // Highlord entries and Whitestone's entries 160 to 179 are not looked at.
    f.state.poke(UD + 4 * 7, 5);
    f.state.poke(UD + 4 * 7 + 1, 5);
    f.state.poke(UD + 4 * 179, 6);
    f.state.poke(UD + 4 * 179 + 1, 6);
    f.state.poke(ws(160), 5);
    f.state.poke(ws(179) + 1, 5);
    // Nor the entry's other bytes.
    f.state.poke(ws(3) + 2, 9);
    f.state.poke(ws(3) + 3, 9);
    check(f, () => f.p.afterKey(before, DIRECTION, 74), []);
    expect(f.tablesAsked).toBe(0);
  });

  it('a step: the old square, the follow, the new square with the marker, then 380,000 (no centring)', () => {
    const f = moving(3, 2, 3);
    const before = snap(f);
    place(f, 3, 3, 4);
    check(f, () => f.p.afterKey(before, DIRECTION, 74), stepCalls(2, 3, 3, 4));
    expect(pauses(f)).toEqual([[380000, undefined]]);
    expect(f.tablesAsked).toBe(1);
  });

  it('a step of another unit is not centred either', () => {
    const f = moving(3, 2, 3);
    place(f, 4, 6, 6);
    let before = snap(f);
    place(f, 3, 3, 3);
    f.p.afterKey(before, DIRECTION, 74);
    before = snap(f);
    place(f, 4, 7, 6);
    check(f, () => f.p.afterKey(before, DIRECTION, 74), stepCalls(6, 6, 7, 6));
  });

  it('several slots on one key: slot order, each with its pause, none centred', () => {
    const f = moving(23, 5, 5);
    place(f, 43, 9, 9);
    const before = snap(f);
    place(f, 43, 9, 10);
    place(f, 23, 5, 6);
    check(f, () => f.p.afterKey(before, DIRECTION, 74), [...stepCalls(5, 5, 5, 6), ...stepCalls(9, 9, 9, 10)]);
    expect(pauses(f).map((p) => p[0])).toEqual([380000, 380000]);
    expect(f.tablesAsked).toBe(2);
  });

  it('slot 0 and slot 159 are looked at', () => {
    const f = moving(0, 1, 1);
    place(f, 159, 4, 4);
    const before = snap(f);
    place(f, 0, 1, 2);
    place(f, 159, 4, 5);
    check(f, () => f.p.afterKey(before, DIRECTION, 74), [...stepCalls(1, 1, 1, 2), ...stepCalls(4, 4, 4, 5)]);
  });

  it('a change of only the column, or only the row, is a change', () => {
    const f = moving(3, 2, 3);
    let before = snap(f);
    f.state.poke(ws(3), 3);
    check(f, () => f.p.afterKey(before, DIRECTION, 74), stepCalls(2, 3, 3, 3));
    before = snap(f);
    f.state.poke(ws(3) + 1, 4);
    check(f, () => f.p.afterKey(before, DIRECTION, 74), stepCalls(3, 3, 3, 4));
  });

  it('a change of more than one square is drawn as one step to where the unit is now', () => {
    const f = moving(3, 2, 3);
    const before = snap(f);
    place(f, 3, 30, 20);
    check(f, () => f.p.afterKey(before, DIRECTION, 74), stepCalls(2, 3, 30, 20));
  });

  it('a unit going aboard: its old square redrawn, nothing else', () => {
    const f = moving(3, 2, 3);
    place(f, 4, 6, 6);
    const before = snap(f);
    place(f, 4, 255, 255);
    check(f, () => f.p.afterKey(before, DIRECTION, 74), [['map.changedSquare', 6, 6]]);
    expect(f.delays).toEqual([]);
    expect(f.tablesAsked).toBe(1);
  });

  it('a unit put ashore: its new square redrawn, nothing else', () => {
    const f = moving(3, 255, 255);
    const before = snap(f);
    place(f, 3, 2, 4);
    check(f, () => f.p.afterKey(before, DIRECTION, 74), [['map.changedSquare', 2, 4]]);
    expect(f.delays).toEqual([]);
  });

  it('both ends off the map: nothing at all', () => {
    const f = moving(3, 2, 3);
    place(f, 4, 255, 255);
    const before = snap(f);
    place(f, 4, 254, 254);
    check(f, () => f.p.afterKey(before, DIRECTION, 74), []);
    expect(f.tablesAsked).toBe(1);
  });

  it('the map\'s edges: maxX and maxY on the map, one more off it', () => {
    const f = moving(3, 69, 47);
    let before = snap(f);
    place(f, 3, 70, 47);
    check(f, () => f.p.afterKey(before, DIRECTION, 74), [['map.changedSquare', 69, 47]]);
    before = snap(f);
    place(f, 3, 69, 46);
    check(f, () => f.p.afterKey(before, DIRECTION, 74), [['map.changedSquare', 69, 46]]);
    before = snap(f);
    place(f, 3, 69, 48);
    check(f, () => f.p.afterKey(before, DIRECTION, 74), [['map.changedSquare', 69, 46]]);
    before = snap(f);
    place(f, 3, 69, 47);
    check(f, () => f.p.afterKey(before, DIRECTION, 74), [['map.changedSquare', 69, 47]]);
    before = snap(f);
    place(f, 3, 68, 47);
    check(f, () => f.p.afterKey(before, DIRECTION, 74), stepCalls(69, 47, 68, 47));
  });

  it('the tables as the game has them at each change, asked once each change and never kept', () => {
    const f = moving(3, 20, 20);
    f.maxX = 30;
    f.maxY = 30;
    let before = snap(f);
    place(f, 3, 30, 30);
    check(f, () => f.p.afterKey(before, DIRECTION, 74), stepCalls(20, 20, 30, 30));
    // The game's tables swapped: the same square is now off the map.
    f.maxX = 29;
    before = snap(f);
    place(f, 3, 30, 29);
    check(f, () => f.p.afterKey(before, DIRECTION, 74), []);
    f.maxX = 69;
    f.maxY = 29;
    before = snap(f);
    place(f, 3, 31, 30);
    check(f, () => f.p.afterKey(before, DIRECTION, 74), [['map.changedSquare', 30, 29]]);
    expect(f.tablesAsked).toBe(3);
  });

  it('a step outside the window after follow is not drawn', () => {
    const f = moving(3, 2, 3);
    const before = snap(f);
    place(f, 3, 60, 40);
    check(f, () => f.p.afterKey(before, DIRECTION, 74), stepCalls(2, 3, 60, 40));
  });

  it('writes nothing to the state block and nothing to the real screen', () => {
    const f = moving(3, 2, 3);
    const before = snap(f);
    place(f, 3, 3, 3);
    const state = Uint8Array.from(f.state.bytes);
    const real = Uint8Array.from(f.real.ram);
    f.p.afterKey(before, DIRECTION, 74);
    expect(firstDiff(f.state.bytes, state)).toBe(-1);
    expect(firstDiff(f.real.ram, real)).toBe(-1);
  });
});

/** A unit chosen for MOVE: Whitestone's slot k at (x, y), its unit u with op points left. */
function unitAt(f: Fixture, k: number, x: number, y: number, u: number, op: number): void {
  place(f, k, x, y);
  f.state.poke(UN, k);
  f.state.poke(SL + k + 180, u);
  f.state.poke(U2 + u, op);
}

const UNIT_MENU = (selected: number): KeyWait => ({ kind: 'menu', title: 'UNIT', options: ['GET', 'MOVE', 'ATTACK', 'EXIT'], selected });
const MOVE_MENU = (selected: number): KeyWait => ({ kind: 'menu', title: 'MOVE', options: ['EXIT', 'ABORT', 'ABORT 1 SQ', 'AUTO MOVE'], selected });
const takeOff = (x: number, y: number): Call[] => [['poke', 8, x], ['poke', 9, y], ['call', 3531]];

describe('a unit\'s move begins (Part 4, step 2; 33(b))', () => {
  it('MOVE chosen on a unit with OP left: the window on its square, with no step at all', () => {
    const f = moving(3, 2, 3);
    unitAt(f, 3, 7, 8, 40, 5);
    const before = snap(f);
    check(f, () => f.p.afterKey(before, UNIT_MENU(1), 32), windowOn(7, 8));
    expect(pauses(f)).toEqual([[530000, undefined], [330000, undefined]]);
    expect(f.tablesAsked).toBe(0);
  });

  it('OP is the byte AND 63: 64 is none, 65 is one', () => {
    const f = moving(3, 2, 3);
    unitAt(f, 3, 7, 8, 40, 64);
    let before = snap(f);
    check(f, () => f.p.afterKey(before, UNIT_MENU(1), 32), []);
    expect(f.delays).toEqual([]);
    f.state.poke(U2 + 40, 0);
    before = snap(f);
    check(f, () => f.p.afterKey(before, UNIT_MENU(1), 32), []);
    f.state.poke(U2 + 40, 65);
    before = snap(f);
    check(f, () => f.p.afterKey(before, UNIT_MENU(1), 32), windowOn(7, 8));
  });

  it('the slot, the unit and the square are read from before, not from now', () => {
    const f = moving(3, 2, 3);
    unitAt(f, 3, 7, 8, 40, 5);
    f.state.poke(SL + 5 + 180, 41);
    f.state.poke(U2 + 41, 0);
    const before = snap(f);
    unitAt(f, 5, 9, 9, 41, 0);
    place(f, 3, 20, 20);
    // Now it would be slot 5, unit 41 (no OP) at (9, 9); before, slot 3, unit 40 at (7, 8).
    // The change of slot 3 (7, 8) to (20, 20) is drawn after the centring.
    check(f, () => f.p.afterKey(before, UNIT_MENU(1), 32), [...windowOn(7, 8), ...stepCalls(7, 8, 20, 20), ['map.changedSquare', 9, 9]]);
  });

  it('not on another key, another item or another menu', () => {
    const f = moving(3, 2, 3);
    unitAt(f, 3, 7, 8, 40, 5);
    const before = snap(f);
    check(f, () => f.p.afterKey(before, UNIT_MENU(1), 74), []);
    check(f, () => f.p.afterKey(before, UNIT_MENU(2), 32), []);
    check(f, () => f.p.afterKey(before, { kind: 'menu', title: 'UNITS', options: ['GET', 'MOVE'], selected: 1 }, 32), []);
    check(f, () => f.p.afterKey(before, { kind: 'menu', title: 'MOVE', options: ['GET', 'MOVE'], selected: 1 }, 32), []);
  });

  it('a later step of the same unit is not centred again', () => {
    const f = moving(3, 2, 3);
    unitAt(f, 3, 7, 8, 40, 5);
    let before = snap(f);
    f.p.afterKey(before, UNIT_MENU(1), 32);
    before = snap(f);
    place(f, 3, 7, 9);
    check(f, () => f.p.afterKey(before, DIRECTION, 74), stepCalls(7, 8, 7, 9));
  });

  it('takes the previous marker off first, when the unit menu is the wait', () => {
    const f = moving(3, 2, 3);
    unitAt(f, 3, 7, 8, 40, 5);
    let before = snap(f);
    place(f, 3, 7, 9);
    f.p.afterKey(before, DIRECTION, 74);
    unitAt(f, 4, 11, 12, 41, 2);
    before = snap(f);
    check(f, () => f.p.afterKey(before, UNIT_MENU(1), 32), [...takeOff(7, 9), ...windowOn(11, 12)]);
  });

  it('the marker is on the centred square until the move ends', () => {
    const f = moving(3, 2, 3);
    unitAt(f, 3, 7, 8, 40, 5);
    let before = snap(f);
    f.p.afterKey(before, UNIT_MENU(1), 32);
    before = snap(f);
    check(f, () => f.p.afterKey(before, MOVE_MENU(0), 32), takeOff(7, 8));
  });
});

describe('a move ends: the marker taken off (Part 4, steps 1 and 4; 33(a))', () => {
  it('at a wait that is neither a direction wait nor the MOVE menu', () => {
    const f = moving(3, 2, 3);
    let before = snap(f);
    place(f, 3, 3, 3);
    f.p.afterKey(before, DIRECTION, 74);
    before = snap(f);
    check(f, () => f.p.afterKey(before, SPACE('x'), 32), takeOff(3, 3));
    expect(f.delays).toEqual([]);
    // The marker's square is none now.
    check(f, () => f.p.afterKey(before, SPACE('x'), 32), []);
  });

  it('with none, it does nothing', () => {
    const f = moving(3, 2, 3);
    const before = snap(f);
    check(f, () => f.p.afterKey(before, SPACE('x'), 32), []);
    check(f, () => f.p.afterKey(before, MOVE_MENU(0), 32), []);
  });

  it('not at a direction wait, nor at the MOVE menu with another key or item', () => {
    const f = moving(3, 2, 3);
    let before = snap(f);
    place(f, 3, 3, 3);
    f.p.afterKey(before, DIRECTION, 74);
    before = snap(f);
    check(f, () => f.p.afterKey(before, DIRECTION, 32), []);
    check(f, () => f.p.afterKey(before, MOVE_MENU(0), 74), []);
    check(f, () => f.p.afterKey(before, MOVE_MENU(1), 32), []);
    check(f, () => f.p.afterKey(before, MOVE_MENU(3), 32), []);
    check(f, () => f.p.afterKey(before, MOVE_MENU(2), 32), []);
    check(f, () => f.p.afterKey(before, MOVE_MENU(0), 32), takeOff(3, 3));
  });

  it('EXIT: after the changes, at the square the unit was last drawn on', () => {
    const f = moving(3, 2, 3);
    let before = snap(f);
    place(f, 3, 3, 3);
    f.p.afterKey(before, DIRECTION, 74);
    before = snap(f);
    place(f, 3, 3, 2);
    check(f, () => f.p.afterKey(before, MOVE_MENU(0), 32), [...stepCalls(3, 3, 3, 2), ...takeOff(3, 2)]);
  });

  it('a unit going aboard or ashore keeps the marker\'s square as it was', () => {
    const f = moving(3, 2, 3);
    place(f, 4, 6, 6);
    let before = snap(f);
    place(f, 3, 3, 3);
    f.p.afterKey(before, DIRECTION, 74);
    before = snap(f);
    place(f, 4, 255, 255);
    check(f, () => f.p.afterKey(before, DIRECTION, 74), [['map.changedSquare', 6, 6]]);
    check(f, () => f.p.afterKey(snap(f), SPACE('x'), 32), takeOff(3, 3));
  });

  it('begin keeps the marker\'s square, moving forgets it', () => {
    const f = moving(3, 2, 3);
    const before = snap(f);
    place(f, 3, 3, 3);
    f.p.afterKey(before, DIRECTION, 74);
    f.p.begin(f.real.hires(), f.real.ram);
    check(f, () => f.p.afterKey(snap(f), SPACE('x'), 32), takeOff(3, 3));
    place(f, 3, 3, 4);
    f.p.afterKey(before, DIRECTION, 74);
    f.p.moving();
    check(f, () => f.p.afterKey(snap(f), SPACE('x'), 32), []);
  });

  it('a step sets the marker\'s square to the new square', () => {
    const f = moving(3, 2, 3);
    let before = snap(f);
    place(f, 3, 3, 3);
    f.p.afterKey(before, DIRECTION, 74);
    before = snap(f);
    place(f, 3, 4, 3);
    f.p.afterKey(before, DIRECTION, 74);
    check(f, () => f.p.afterKey(snap(f), SPACE('x'), 32), takeOff(4, 3));
  });
});

// ---- Part 5 --------------------------------------------------------------------------------

describe('hold (Part 5)', () => {
  it('draws, writes and asks nothing', () => {
    const f = begun();
    check(f, () => f.p.hold(), []);
    expect(f.delays).toEqual([]);
  });
});

describe('E\'s screen (Part 5)', () => {
  it('is drawn at E\'s first wait and held for its others, with no pause', () => {
    const f = begun();
    const state = Uint8Array.from(f.state.bytes);
    expect(check(f, () => f.p.module(Module.Diplomacy, HERO(['A', 'B', 'C']), f.real), E_SCREEN)).toBe(0);
    expect(f.delays).toEqual([]);
    // Only $FCA7 changes in the state block, to 30, the last box's right column.
    const diff: number[] = [];
    for (let i = 0; i < state.length; i++) if (state[i] !== f.state.bytes[i]) diff.push(i + 0xd000);
    expect(diff).toEqual([0xfca7]);
    expect(f.state.peek(0xfca7)).toBe(30);
    expect(check(f, () => f.p.module(Module.Diplomacy, { kind: 'cursor', prompt: '', x: 1, y: 1, side: 1 }, f.real), [])).toBe(0);
  });

  it('is drawn again after another module\'s wait', () => {
    const f = begun();
    f.p.module(Module.Diplomacy, SPACE('x'), f.real);
    f.p.module(Module.Save, SPACE('x'), f.real);
    check(f, () => f.p.module(Module.Diplomacy, SPACE('x'), f.real), E_SCREEN);
  });

  it('writes nothing to the real screen', () => {
    const f = begun();
    const real = Uint8Array.from(f.real.ram);
    f.p.module(Module.Diplomacy, SPACE('x'), f.real);
    expect(firstDiff(f.real.ram, real)).toBe(-1);
  });
});

describe('K\'s screen (Part 5)', () => {
  it('is drawn once with the word of TU+1, returning K\'s end pause, then held', () => {
    const f = begun();
    const state = Uint8Array.from(f.state.bytes);
    expect(check(f, () => f.p.module(Module.Subversion, SPACE('x'), f.real), kScreen(1))).toBe(K_END_1);
    const diff: number[] = [];
    for (let i = 0; i < state.length; i++) if (state[i] !== f.state.bytes[i]) diff.push(i + 0xd000);
    expect(diff).toEqual([0xfca7]);
    expect(f.state.peek(0xfca7)).toBe(33);
    expect(check(f, () => f.p.module(Module.Subversion, SPACE('x'), f.real), [])).toBe(0);
  });

  it('draws K\'s screen alone whatever the wait (a W or A wait\'s kind and screen)', () => {
    for (const w of [SPACE('champions'), SPACE('arrival'), SPACE('replacements'), HERO(['REST', 'SEEK AID', 'REJOIN'])]) {
      const f = begun();
      fillMain(f.real.ram, 30);
      expect(check(f, () => f.p.module(Module.Subversion, w, f.real), kScreen(1))).toBe(K_END_1);
      expect(check(f, () => f.p.module(Module.Diplomacy, w, f.real), E_SCREEN)).toBe(0);
    }
  });

  it('reads TU+1 when it draws', () => {
    const f = begun();
    f.state.poke(TU + 1, 0);
    check(f, () => f.p.module(Module.Subversion, SPACE('x'), f.real), kScreen(0));
  });

  it('returns (3000 + 500 x UN+30) x 677 cycles, read when it draws (33(c))', () => {
    expect(K_END_1).toBe(2369500);
    for (const un30 of [0, 1, 5, 9]) {
      const f = begun();
      f.state.poke(UN + 30, un30);
      expect(f.p.module(Module.Subversion, SPACE('x'), f.real)).toBe((3000 + 500 * un30) * 677);
      expect(f.p.module(Module.Subversion, SPACE('x'), f.real)).toBe(0);
      expect(f.delays).toEqual([]);
    }
    const f = begun();
    f.state.poke(UN + 30, 9);
    expect(f.p.module(Module.Subversion, SPACE('x'), f.real)).toBe(5077500);
  });

  it('returns it again in a new stretch, and after another module', () => {
    const f = begun();
    f.p.module(Module.Subversion, SPACE('x'), f.real);
    f.p.begin(f.real.hires(), f.real.ram);
    expect(f.p.module(Module.Subversion, SPACE('x'), f.real)).toBe(K_END_1);
    f.p.module(Module.Diplomacy, SPACE('x'), f.real);
    expect(f.p.module(Module.Subversion, SPACE('x'), f.real)).toBe(K_END_1);
  });

  it('after E, and E after K, each drawn', () => {
    const f = begun();
    f.p.module(Module.Diplomacy, SPACE('x'), f.real);
    expect(check(f, () => f.p.module(Module.Subversion, SPACE('x'), f.real), kScreen(1))).toBe(K_END_1);
    check(f, () => f.p.module(Module.Diplomacy, SPACE('x'), f.real), E_SCREEN);
  });
});

describe('W\'s screens (Part 5)', () => {
  const menuCalls = (opts: string[], cols: number[]): Call[] => [
    ['inverse'], ['vtab', 18], ['htab', cols[0]], ['print', opts[0]], ['cr'], ['normal'],
    ['vtab', 18], ['htab', cols[1]], ['print', opts[1]], ['cr'], ['normal'],
    ['vtab', 18], ['htab', cols[2]], ['print', opts[2]], ['cr'], ['normal'],
  ];

  for (const [opts, cols] of [
    [['REST', 'SEEK AID', 'REJOIN'], [3, 9, 19]],
    [['REST PARTY', 'WITHDRAW', 'SEEK AID'], [3, 15, 25]],
    [['ESCAPE', 'STAY', 'RESCUE'], [3, 11, 17]],
  ] as [string[], number[]][]) {
    it(`a hero's choice (${opts[0]}): the real screen copied, item 0 inverse, the others normal`, () => {
      const f = begun();
      fillMain(f.real.ram, 2);
      const r = check(f, () => f.p.module(Module.Quests, HERO(opts, 2), f.real), menuCalls(opts, cols), f.real.ram);
      expect(r).toBe(0);
      expect(f.delays).toEqual([]);
    });
  }

  it('a hero\'s choice is copied and drawn again at each yield', () => {
    const f = begun();
    const opts = ['ESCAPE', 'STAY', 'RESCUE'];
    f.p.module(Module.Quests, HERO(opts, 0), f.real);
    fillMain(f.real.ram, 3);
    check(f, () => f.p.module(Module.Quests, HERO(opts, 1), f.real), menuCalls(opts, [3, 11, 17]), f.real.ram);
  });

  it('a hero\'s menu with another first item: copied, nothing drawn, 0', () => {
    const f = begun();
    fillMain(f.real.ram, 4);
    expect(check(f, () => f.p.module(Module.Quests, HERO(['STAY', 'X', 'Y']), f.real), [], f.real.ram)).toBe(0);
  });

  for (const un30 of [1, 5, 0]) {
    it(`the champions (UN+30 = ${un30}): copied, the PRESS line blanked, W's long pause returned`, () => {
      const f = begun();
      fillMain(f.real.ram, 5);
      f.state.poke(UN + 30, un30);
      const r = check(f, () => f.p.module(Module.Quests, SPACE('champions'), f.real),
        [['normal'], ['vtab', 22], ['htab', 3], ['spc', 25]], f.real.ram);
      expect(r).toBe((6000 + 1000 * un30) * 1818);
      expect(f.delays).toEqual([]);
    });
  }

  it('the champions\' pause for UN+30 = 1 and 5 is 12,726,000 and 19,998,000', () => {
    const f = begun();
    expect(f.p.module(Module.Quests, SPACE('champions'), f.real)).toBe(12726000);
    f.state.poke(UN + 30, 5);
    expect(f.p.module(Module.Quests, SPACE('champions'), f.real)).toBe(19998000);
  });

  for (const w of [
    { kind: 'menu', title: 'OTHER', options: ['REST', 'A', 'B'], selected: 0 },
    { kind: 'space', screen: 'quest' },
    { kind: 'key', screen: 'champions' },
  ] as KeyWait[]) {
    it(`any other wait in W draws and copies nothing (${JSON.stringify(w)})`, () => {
      const f = begun();
      fillMain(f.real.ram, 6);
      expect(check(f, () => f.p.module(Module.Quests, w, f.real), [])).toBe(0);
    });
  }

  it('writes nothing to the real screen or the state block', () => {
    const f = begun();
    const real = Uint8Array.from(f.real.ram);
    const state = Uint8Array.from(f.state.bytes);
    f.p.module(Module.Quests, HERO(['REST', 'SEEK AID', 'REJOIN']), f.real);
    f.p.module(Module.Quests, SPACE('champions'), f.real);
    expect(firstDiff(f.real.ram, real)).toBe(-1);
    expect(firstDiff(f.state.bytes, state)).toBe(-1);
  });
});

describe('noUnits (Part 5; 33(f))', () => {
  const noUnitsCalls = (w: number): Call[] => [
    ...kScreen(w), ['vtab', 8], ['htab', 10], ['inverse'], ['print', 'NO UNITS AVAILABLE!!'], ['normal'], ['work', K_END_1], ['work', K_END_1],
  ];

  it('K\'s screen, the line in inverse, and two pauses of the same cycles, with no label', () => {
    const f = begun();
    check(f, () => f.p.noUnits(), noUnitsCalls(1));
    expect(pauses(f)).toEqual([[K_END_1, undefined], [K_END_1, undefined]]);
    // The first pause's frame has the line; both frames are the box's.
    expect(firstDiff(f.delays[0]![2], f.delays[1]![2])).toBe(-1);
    expect(f.state.peek(0xfca7)).toBe(33);
  });

  it('reads UN+30 and TU+1 now', () => {
    const f = begun();
    f.state.poke(UN + 30, 5);
    f.state.poke(TU + 1, 0);
    const c = (3000 + 500 * 5) * 677;
    check(f, () => f.p.noUnits(), [
      ...kScreen(0), ['vtab', 8], ['htab', 10], ['inverse'], ['print', 'NO UNITS AVAILABLE!!'], ['normal'], ['work', c], ['work', c],
    ]);
  });

  it('draws K\'s screen whatever module was drawn last, and makes K the module last drawn', () => {
    const f = begun();
    f.p.module(Module.Diplomacy, SPACE('x'), f.real);
    check(f, () => f.p.noUnits(), noUnitsCalls(1));
    expect(check(f, () => f.p.module(Module.Subversion, SPACE('x'), f.real), [])).toBe(0);
    f.p.module(Module.Subversion, SPACE('x'), f.real);
    check(f, () => f.p.noUnits(), noUnitsCalls(1));
    // K is the module last drawn: its next wait draws nothing and returns 0.
    expect(check(f, () => f.p.module(Module.Subversion, SPACE('x'), f.real), [])).toBe(0);
    f.p.module(Module.Diplomacy, SPACE('x'), f.real);
    check(f, () => f.p.noUnits(), noUnitsCalls(1));
  });

  it('leaves the marker\'s square and the prompts noted alone', () => {
    const f = moving(3, 2, 3);
    const before = snap(f);
    place(f, 3, 3, 3);
    f.p.afterKey(before, DIRECTION, 74);
    paintReal(f, 3);
    f.p.module(Module.Combat, ORDERS, f.real);
    f.p.noUnits();
    check(f, () => f.p.afterKey(snap(f), SPACE('x'), 32), takeOff(3, 3));
    const real = Uint8Array.from(f.real.ram);
    f.p.repaint(f.real);
    expect(firstDiff(f.real.ram, real)).not.toBe(-1);
  });
});

describe('result (Part 5; 33(d))', () => {
  const opts = ['REST', 'SEEK AID', 'REJOIN'];
  const menuCalls = (o: string[], cols: number[]): Call[] => [
    ['inverse'], ['vtab', 18], ['htab', cols[0]], ['print', o[0]], ['cr'], ['normal'],
    ['vtab', 18], ['htab', cols[1]], ['print', o[1]], ['cr'], ['normal'],
    ['vtab', 18], ['htab', cols[2]], ['print', o[2]], ['cr'], ['normal'],
  ];

  it('copies the real screen and draws the menu noted, item 0 inverse, with no pause', () => {
    const f = begun();
    f.p.module(Module.Quests, HERO(opts, 2), f.real);
    fillMain(f.real.ram, 11);
    check(f, () => f.p.result(f.real), menuCalls(opts, [3, 9, 19]), f.real.ram);
    expect(f.delays).toEqual([]);
  });

  it('draws the three menus\' own texts and columns', () => {
    for (const [o, cols] of [
      [['REST PARTY', 'WITHDRAW', 'SEEK AID'], [3, 15, 25]],
      [['ESCAPE', 'STAY', 'RESCUE'], [3, 11, 17]],
    ] as [string[], number[]][]) {
      const f = begun();
      f.p.module(Module.Quests, HERO(o, 1), f.real);
      fillMain(f.real.ram, 12);
      check(f, () => f.p.result(f.real), menuCalls(o, cols), f.real.ram);
    }
  });

  it('a second result for the same hero draws the same way, over the first', () => {
    const f = begun();
    f.p.module(Module.Quests, HERO(opts, 0), f.real);
    fillMain(f.real.ram, 13);
    f.p.result(f.real);
    fillMain(f.real.ram, 14);
    check(f, () => f.p.result(f.real), menuCalls(opts, [3, 9, 19]), f.real.ram);
  });

  it('the latest menu noted is the one drawn', () => {
    const f = begun();
    f.p.module(Module.Quests, HERO(opts, 0), f.real);
    f.p.module(Module.Quests, HERO(['ESCAPE', 'STAY', 'RESCUE'], 0), f.real);
    fillMain(f.real.ram, 15);
    check(f, () => f.p.result(f.real), menuCalls(['ESCAPE', 'STAY', 'RESCUE'], [3, 11, 17]), f.real.ram);
  });

  it('with no menu noted (a new stretch) it only copies', () => {
    const f = begun();
    f.p.module(Module.Quests, HERO(opts, 0), f.real);
    f.p.begin(f.real.hires(), f.real.ram);
    fillMain(f.real.ram, 16);
    check(f, () => f.p.result(f.real), [], f.real.ram);
    const g = begun();
    fillMain(g.real.ram, 17);
    check(g, () => g.p.result(g.real), [], g.real.ram);
  });

  it('a first item that is not a menu\'s leaves no menu noted', () => {
    const f = begun();
    f.p.module(Module.Quests, HERO(opts, 0), f.real);
    f.p.module(Module.Quests, HERO(['STAY', 'X', 'Y']), f.real);
    fillMain(f.real.ram, 18);
    check(f, () => f.p.result(f.real), [], f.real.ram);
  });

  it('writes nothing to the real screen or the state block', () => {
    const f = begun();
    f.p.module(Module.Quests, HERO(opts, 0), f.real);
    const real = Uint8Array.from(f.real.ram);
    const state = Uint8Array.from(f.state.bytes);
    f.p.result(f.real);
    expect(firstDiff(f.real.ram, real)).toBe(-1);
    expect(firstDiff(f.state.bytes, state)).toBe(-1);
  });
});

describe('A\'s screens (Part 5)', () => {
  for (const cv of [22, 23]) {
    it(`an arrival or item (CV ${cv}): copied, the PRESS line blanked, 1,015,500 returned`, () => {
      const f = begun();
      fillMain(f.real.ram, 7);
      f.real.ram[0x25] = cv;
      const r = check(f, () => f.p.module(Module.Reinforcements, SPACE('arrival'), f.real),
        [['normal'], ['vtab', cv + 1], ['htab', 1], ['print', ' '.repeat(39)]], f.real.ram);
      expect(r).toBe(1015500);
      expect(f.delays).toEqual([]);
    });
  }

  it('the replacements: copied, the bottom cleared, SIDE REPLACEMENT PHASE, 0', () => {
    const f = begun();
    fillMain(f.real.ram, 8);
    const r = check(f, () => f.p.module(Module.Reinforcements, SPACE('replacements'), f.real),
      [['call', 3549], ['inverse'], ['vtab', 21], ['htab', 1], ...word(1), ['print', ' REPLACEMENT PHASE'], ['cr'], ['normal']],
      f.real.ram);
    expect(r).toBe(0);
    expect(f.delays).toEqual([]);
  });

  it('the replacements read TU+1 when drawn', () => {
    const f = begun();
    f.state.poke(TU + 1, 0);
    check(f, () => f.p.module(Module.Reinforcements, SPACE('replacements'), f.real),
      [['call', 3549], ['inverse'], ['vtab', 21], ['htab', 1], ...word(0), ['print', ' REPLACEMENT PHASE'], ['cr'], ['normal']],
      f.real.ram);
  });

  for (const w of [
    { kind: 'menu', title: 'arrival', options: ['A'], selected: 0 },
    { kind: 'key', screen: 'arrival' },
    { kind: 'space', screen: 'other' },
  ] as KeyWait[]) {
    it(`any other wait in A draws and copies nothing (${JSON.stringify(w)})`, () => {
      const f = begun();
      fillMain(f.real.ram, 9);
      expect(check(f, () => f.p.module(Module.Reinforcements, w, f.real), [])).toBe(0);
    });
  }

  it('A is drawn at every wait, never held', () => {
    const f = begun();
    f.p.module(Module.Reinforcements, SPACE('replacements'), f.real);
    fillMain(f.real.ram, 10);
    check(f, () => f.p.module(Module.Reinforcements, SPACE('replacements'), f.real),
      [['call', 3549], ['inverse'], ['vtab', 21], ['htab', 1], ...word(1), ['print', ' REPLACEMENT PHASE'], ['cr'], ['normal']],
      f.real.ram);
  });
});

describe('other modules (Part 5)', () => {
  for (const m of [Module.Movement, Module.Save, Module.ComputerTurn, Module.Status, Module.Battle]) {
    it(`module ${m}: nothing drawn, 0`, () => {
      const f = begun();
      expect(check(f, () => f.p.module(m, SPACE('x'), f.real), [])).toBe(0);
    });
  }
});

// ---- F's and J's prompts, and repaint (Parts 5 and 6) ---------------------------------------

/** The hi-res addresses of a text cell (left, top, right, bottom). */
function cellAddresses(cell: number[]): number[] {
  const [l, t, r, b] = cell as [number, number, number, number];
  const out: number[] = [];
  for (let row = t; row <= b; row++) {
    for (let line = 0; line < 8; line++) {
      for (let c = l; c <= r; c++) out.push(8192 + 128 * (row % 8) + 40 * Math.floor(row / 8) + 1024 * line + c);
    }
  }
  return out;
}

/** Part 6 worked from the doc: each note's cells, each row's span painted if still its frame's. */
function refPaint(real: Uint8Array, mine: Uint8Array, notes: { cells: number[][]; frame: Uint8Array }[]): void {
  for (const n of notes) {
    for (const [l, t, r, b] of n.cells as [number, number, number, number][]) {
      for (let row = t; row <= b; row++) {
        const span = cellAddresses([l, row, r, row]);
        if (span.every((a) => real[a] === n.frame[a - 8192])) for (const a of span) real[a] = mine[a]!;
      }
    }
  }
}

const F_CELLS = [[0, 0, 39, 17], [0, 18, 0, 18], [39, 18, 39, 18], [0, 19, 39, 19], [0, 20, 0, 20], [39, 20, 39, 20], [0, 21, 39, 23]];
const ALL = [[0, 0, 39, 23]];
const BOTTOM = [[0, 20, 39, 23]];

const ORDERS: KeyWait = { kind: 'menu', title: 'WHITESTONE ORDERS:', options: ['ATTACK', 'HOLD'], selected: 0, side: 1 };
const MAELSTROM: KeyWait = { kind: 'menu', title: 'ENTER MAELSTROM?', options: ['NO', 'YES'], selected: 0, side: 1 };
const PLAYER: KeyWait = { kind: 'menu', title: 'WHITESTONE PLAYER', options: ['CONTINUE BATTLE', 'WITHDRAW'], selected: 0, side: 1 };

/** The real screen's hi-res page, all the presenter's own pattern differs from. */
function paintReal(f: Fixture, seed: number): void {
  for (let i = 0x2000; i < 0x4000; i++) f.real.ram[i] = (i * 5 + seed * 17 + 1) & 0xff;
}

/** Every hi-res address of the screen in `cells` gets the presenter's byte, the rest stay. */
function expectPainted(f: Fixture, was: Uint8Array, cells: number[][]): void {
  const want = Uint8Array.from(was);
  for (const c of cells) for (const a of cellAddresses(c)) want[a] = f.target.ram[a]!;
  expect(firstDiff(f.real.ram, want)).toBe(-1);
}

describe('F\'s and J\'s prompts (Part 5)', () => {
  it('are noted, not drawn, and return 0', () => {
    const f = begun();
    paintReal(f, 1);
    const real = Uint8Array.from(f.real.ram);
    expect(check(f, () => f.p.module(Module.Combat, ORDERS, f.real), [])).toBe(0);
    expect(check(f, () => f.p.module(Module.Naval, PLAYER, f.real), [])).toBe(0);
    expect(firstDiff(f.real.ram, real)).toBe(-1);
  });
});

describe('repaint (Part 6)', () => {
  it('with nothing noted, changes nothing', () => {
    const f = begun();
    paintReal(f, 2);
    const real = Uint8Array.from(f.real.ram);
    const mine = Uint8Array.from(f.target.ram);
    check(f, () => f.p.repaint(f.real), []);
    expect(firstDiff(f.real.ram, real)).toBe(-1);
    expect(firstDiff(f.target.ram, mine)).toBe(-1);
  });

  it('F: the battle screen painted over but the menu lines\' inside', () => {
    const f = begun();
    paintReal(f, 3);
    f.p.module(Module.Combat, ORDERS, f.real);
    const real = Uint8Array.from(f.real.ram);
    const clears = f.real.clears;
    const mine = Uint8Array.from(f.target.ram);
    check(f, () => f.p.repaint(f.real), []);
    expectPainted(f, real, F_CELLS);
    // Rows 18 and 20 inside the frame's sides are the real screen's still.
    expect(f.real.ram[8192 + 128 * 2 + 40 * 2 + 5]).toBe(real[8192 + 128 * 2 + 40 * 2 + 5]);
    expect(f.real.ram[8192 + 128 * 4 + 40 * 2 + 38]).toBe(real[8192 + 128 * 4 + 40 * 2 + 38]);
    // Only the hi-res page changes.
    expect(firstDiff(f.real.ram.subarray(0, 0x2000), real.subarray(0, 0x2000))).toBe(-1);
    expect(firstDiff(f.real.ram.subarray(0x4000), real.subarray(0x4000))).toBe(-1);
    expect(f.real.clears).toBe(clears);
    expect(firstDiff(f.target.ram, mine)).toBe(-1);
  });

  it('any wait in F, whatever its kind or side, is noted', () => {
    for (const w of [SPACE('x'), { kind: 'menu', title: 'ADVANCE?', options: ['NO', 'YES'], selected: 0 }] as KeyWait[]) {
      const f = begun();
      paintReal(f, 4);
      f.p.module(Module.Combat, w, f.real);
      const real = Uint8Array.from(f.real.ram);
      f.p.repaint(f.real);
      expectPainted(f, real, F_CELLS);
    }
  });

  it('J\'s ENTER MAELSTROM?: the whole screen', () => {
    const f = begun();
    paintReal(f, 5);
    f.p.module(Module.Naval, MAELSTROM, f.real);
    const real = Uint8Array.from(f.real.ram);
    f.p.repaint(f.real);
    expectPainted(f, real, ALL);
  });

  it('J\'s other prompts: the lines below the map', () => {
    for (const w of [PLAYER, SPACE('naval over'), { kind: 'key', screen: 'ENTER MAELSTROM?' }] as KeyWait[]) {
      const f = begun();
      paintReal(f, 6);
      f.p.module(Module.Naval, w, f.real);
      const real = Uint8Array.from(f.real.ram);
      f.p.repaint(f.real);
      expectPainted(f, real, BOTTOM);
    }
  });

  it('a prompt whose screen was cleared since is left alone', () => {
    const f = begun();
    paintReal(f, 7);
    f.p.module(Module.Naval, MAELSTROM, f.real);
    f.real.clears += 1;
    const real = Uint8Array.from(f.real.ram);
    f.p.repaint(f.real);
    expect(firstDiff(f.real.ram, real)).toBe(-1);
  });

  it('a span drawn on since is left; the others painted', () => {
    const f = begun();
    paintReal(f, 8);
    f.p.module(Module.Naval, PLAYER, f.real);
    // One byte of row 21's span (line 3, column 7) and one of row 23's (line 7, column 39) drawn on.
    const a21 = 8192 + 128 * 5 + 40 * 2 + 1024 * 3 + 7;
    const a23 = 8192 + 128 * 7 + 40 * 2 + 1024 * 7 + 39;
    f.real.ram[a21] = f.real.ram[a21]! ^ 1;
    f.real.ram[a23] = f.real.ram[a23]! ^ 0x80;
    const real = Uint8Array.from(f.real.ram);
    f.p.repaint(f.real);
    expectPainted(f, real, [[0, 20, 39, 20], [0, 22, 39, 22]]);
  });

  it('the first byte and the last of a span count', () => {
    const f = begun();
    paintReal(f, 9);
    f.p.module(Module.Naval, PLAYER, f.real);
    const a20 = 8192 + 128 * 4 + 40 * 2; // row 20, line 0, column 0
    const a22 = 8192 + 128 * 6 + 40 * 2 + 1024 * 7 + 39; // row 22, line 7, column 39
    f.real.ram[a20] = f.real.ram[a20]! ^ 4;
    f.real.ram[a22] = f.real.ram[a22]! ^ 4;
    const real = Uint8Array.from(f.real.ram);
    f.p.repaint(f.real);
    expectPainted(f, real, [[0, 21, 39, 21], [0, 23, 39, 23]]);
  });

  it('the frame is the real screen\'s at the wait, not at repaint', () => {
    const f = begun();
    paintReal(f, 10);
    f.p.module(Module.Combat, ORDERS, f.real);
    // F draws again over the whole screen with no clear: every span differs from the note.
    paintReal(f, 11);
    const real = Uint8Array.from(f.real.ram);
    f.p.repaint(f.real);
    expect(firstDiff(f.real.ram, real)).toBe(-1);
  });

  it('the list is emptied by repaint, and kept by begin and moving', () => {
    const f = begun();
    paintReal(f, 12);
    f.p.module(Module.Naval, PLAYER, f.real);
    f.p.begin(f.real.hires(), f.real.ram);
    f.p.moving();
    let real = Uint8Array.from(f.real.ram);
    f.p.repaint(f.real);
    expectPainted(f, real, BOTTOM);
    // Painted back to its note, the screen would be painted again only if still noted.
    paintReal(f, 12);
    real = Uint8Array.from(f.real.ram);
    f.p.repaint(f.real);
    expect(firstDiff(f.real.ram, real)).toBe(-1);
  });

  it('the second of two prompts is tested against the screen the first left', () => {
    const f = begun();
    paintReal(f, 14);
    f.p.module(Module.Naval, PLAYER, f.real); // noted with frame 14
    paintReal(f, 15);
    f.p.module(Module.Naval, MAELSTROM, f.real); // noted with frame 15
    // The real screen is frame 15: the first prompt's spans all differ from frame 14, so it
    // paints nothing; the second paints the whole screen.
    const real = Uint8Array.from(f.real.ram);
    f.p.repaint(f.real);
    expectPainted(f, real, ALL);
  });

  it('a first prompt painted, a second whose frame agrees with the presenter\'s there', () => {
    const f = begun();
    // Real frame A, presenter frame P. Prompt 1 (J bottom) noted on A, prompt 2 (whole) noted
    // on a frame with P's bytes in rows 20 to 23 and A's elsewhere.
    paintReal(f, 16);
    f.p.module(Module.Naval, PLAYER, f.real);
    const real = Uint8Array.from(f.real.ram);
    for (const a of cellAddresses([0, 20, 39, 23])) f.real.ram[a] = f.target.ram[a]!;
    f.p.module(Module.Naval, MAELSTROM, f.real);
    f.real.ram.set(real.subarray(0x2000, 0x4000), 0x2000);
    f.p.repaint(f.real);
    expectPainted(f, real, ALL);
  });

  it('a human\'s battle screen after a clear is left as drawn; the next prompt painted', () => {
    const f = begun();
    paintReal(f, 17);
    f.p.module(Module.Combat, ORDERS, f.real);
    f.real.clears += 1;
    f.p.module(Module.Naval, PLAYER, f.real);
    const real = Uint8Array.from(f.real.ram);
    f.p.repaint(f.real);
    expectPainted(f, real, BOTTOM);
  });

  it("prompts in the order noted: F then J leaves J's row 20 inside, which F's sides changed", () => {
    const f = begun();
    paintReal(f, 18);
    f.p.module(Module.Combat, ORDERS, f.real);
    f.p.module(Module.Naval, PLAYER, f.real);
    const real = Uint8Array.from(f.real.ram);
    f.p.repaint(f.real);
    // F paints its cells, row 20's columns 0 and 39 among them, so J's row 20 span no longer
    // matches J's note and is left; J's rows 21 to 23, painted by F, are left too.
    expectPainted(f, real, F_CELLS);
  });

  it("prompts in the order noted: J then F paints J's rows 20 to 23 whole", () => {
    const f = begun();
    paintReal(f, 18);
    f.p.module(Module.Naval, PLAYER, f.real);
    f.p.module(Module.Combat, ORDERS, f.real);
    const real = Uint8Array.from(f.real.ram);
    f.p.repaint(f.real);
    expectPainted(f, real, [...BOTTOM, ...F_CELLS]);
  });

  it('a note is the module it was made in: F with a J title still F\'s cells', () => {
    const f = begun();
    paintReal(f, 21);
    f.p.module(Module.Combat, MAELSTROM, f.real);
    const real = Uint8Array.from(f.real.ram);
    f.p.repaint(f.real);
    expectPainted(f, real, F_CELLS);
  });

  it('F: each cell\'s spans tested apart (rows drawn on, the frame\'s sides as the presenter\'s)', () => {
    const f = begun();
    paintReal(f, 22);
    // The modules have changed the real screen's memory around the hi-res page since begin.
    for (let i = 0x1c00; i < 0x2000; i++) f.real.ram[i] = (i * 3 + 0xaa) & 0xff;
    for (let i = 0x4000; i < 0x4400; i++) f.real.ram[i] = (i * 3 + 0x55) & 0xff;
    // Rows 18 and 20's columns 0 and 39 already as the presenter's frame has them.
    for (const row of [18, 20]) {
      for (const c of [0, 39]) for (const a of cellAddresses([c, row, c, row])) f.real.ram[a] = f.target.ram[a]!;
    }
    f.p.module(Module.Combat, ORDERS, f.real);
    const frame = Uint8Array.from(f.real.hires());
    // Drawn on since: row 1 at column 35, rows 17 and 19 at column 5.
    for (const [c, row] of [[35, 1], [5, 17], [5, 19]] as [number, number][]) {
      const a = cellAddresses([c, row, c, row])[3]!;
      f.real.ram[a] = f.real.ram[a]! ^ 0x55;
    }
    const want = Uint8Array.from(f.real.ram);
    refPaint(want, f.target.ram, [{ cells: F_CELLS, frame }]);
    f.p.repaint(f.real);
    expect(firstDiff(f.real.ram, want)).toBe(-1);
    // Rows 18 and 20 inside the sides, and rows 1, 17 and 19, are the real screen's still.
    for (const [c, row] of [[5, 18], [38, 20], [0, 1], [0, 17], [39, 17], [0, 19], [39, 19]] as [number, number][]) {
      const a = cellAddresses([c, row, c, row])[0]!;
      expect(f.real.ram[a]).toBe(frame[a - 8192]);
      expect(f.real.ram[a]).not.toBe(f.target.ram[a]);
    }
  });

  it('J\'s ENTER MAELSTROM?: each row\'s span tested apart, nothing past row 23', () => {
    const f = begun();
    paintReal(f, 23);
    f.p.module(Module.Naval, MAELSTROM, f.real);
    const frame = Uint8Array.from(f.real.hires());
    const a = cellAddresses([35, 1, 35, 1])[5]!;
    f.real.ram[a] = f.real.ram[a]! ^ 0x55;
    const want = Uint8Array.from(f.real.ram);
    refPaint(want, f.target.ram, [{ cells: ALL, frame }]);
    f.p.repaint(f.real);
    expect(firstDiff(f.real.ram, want)).toBe(-1);
    // The screen holes after row 23's columns (and row 1, left) are as they were.
    expect(f.real.ram[0x2078]).toBe(frame[0x78]);
    expect(f.real.ram[0x2080]).toBe(frame[0x80]);
  });

  it('A\'s, W\'s, E\'s and K\'s waits are not noted', () => {
    const f = begun();
    paintReal(f, 24);
    f.p.module(Module.Reinforcements, SPACE('replacements'), f.real);
    f.p.module(Module.Reinforcements, SPACE('arrival'), f.real);
    f.p.module(Module.Quests, SPACE('champions'), f.real);
    f.p.module(Module.Diplomacy, SPACE('x'), f.real);
    f.p.module(Module.Subversion, SPACE('x'), f.real);
    f.p.module(Module.Movement, SPACE('x'), f.real);
    const real = Uint8Array.from(f.real.ram);
    f.p.repaint(f.real);
    expect(firstDiff(f.real.ram, real)).toBe(-1);
  });

  it('writes nothing to the state block', () => {
    const f = begun();
    paintReal(f, 19);
    f.p.module(Module.Combat, ORDERS, f.real);
    const state = Uint8Array.from(f.state.bytes);
    f.p.repaint(f.real);
    expect(firstDiff(f.state.bytes, state)).toBe(-1);
  });
});

// ---- The limits and D --------------------------------------------------------------------

describe('the limits', () => {
  it('no Whitestone units: B\'s and C\'s screens as always, afterKey draws nothing', () => {
    const f = begun();
    check(f, () => f.p.objectives(), [
      ['home'], ['call', 3528], ['vtab', 10], ['htab', 5], ['print', 'WHITESTONE SETTING OBJECTIVES'], ['cr'],
    ]);
    check(f, () => f.p.moving(), MOVING);
    const before = snap(f);
    check(f, () => f.p.afterKey(before, DIRECTION, 74), []);
  });

  it('D\'s menus and cursor on the real screen never reach the presenter\'s', () => {
    const f = moving(3, 2, 3);
    const mine = Uint8Array.from(f.target.ram);
    const before = snap(f);
    // D draws its menu and moves its cursor on the real screen.
    f.real.vtab(20);
    f.real.htab(2);
    f.real.print('MOVE GET NEXT');
    f.real.ram[8] = 5;
    f.real.ram[9] = 5;
    f.real.map.cursor();
    check(f, () => f.p.afterKey(before, DIRECTION, 74), []);
    expect(firstDiff(f.target.ram, mine)).toBe(-1);
  });

  it('a mid-game switch: a new presenter carries nothing over', () => {
    const f = moving(3, 2, 3);
    const before = snap(f);
    place(f, 3, 3, 3);
    f.p.afterKey(before, DIRECTION, 74);
    paintReal(f, 20);
    f.p.module(Module.Naval, PLAYER, f.real);
    f.p.module(Module.Diplomacy, SPACE('x'), f.real);
    // The new one, on a new screen.
    const target = createScreen(f.state, undefined, createMapDisplay);
    const rec = recorder(target);
    const p2 = new Presenter(f.state, () => tablesOf(69, 47), rec.screen);
    p2.begin(f.real.hires(), f.real.ram);
    const real = Uint8Array.from(f.real.ram);
    p2.repaint(f.real);
    expect(firstDiff(f.real.ram, real)).toBe(-1);
    rec.calls.length = 0;
    p2.module(Module.Diplomacy, SPACE('x'), f.real);
    expect(rec.calls).toEqual(E_SCREEN);
    // The old one's marker is not the new one's: nothing to take off.
    rec.calls.length = 0;
    p2.afterKey(snap(f), SPACE('x'), 32);
    expect(rec.calls).toEqual([]);
  });

  it('no turn changes anything: the turns around the 30th and the last give the same screens', () => {
    for (const turn of [1, 29, 30, 31, 120, 200]) {
      const f = begun();
      f.state.poke(TU, turn);
      check(f, () => f.p.moving(), MOVING);
      check(f, () => f.p.module(Module.Subversion, SPACE('x'), f.real), kScreen(1));
    }
  });
});
