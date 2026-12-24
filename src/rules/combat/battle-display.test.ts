// Module I, the battle display, checked against docs/rules/battle-display.md: registration, the
// throw without files, the entry and the return; the DATA (the doc's table, and the disk's file
// when the originals are there); the start and the battle map shown; the tile changes; the
// messages (the orb and gnome technology); the orders; the placing (the DATA skips, the mirrored
// columns, the layouts, a free square, the walk to the goal and its draw, the icons); the rounds
// (the first roll, the zone test, the steps and their retries, direction 9, straight back, rough
// ground, the near-edge search, the edge removal with its leftover owner, the round-3 retreat, four
// or six rounds, the end when no figure is left); the attacks (light and heavy hits, elimination,
// the rout); the losses screens and their waits; the end; headless against a screen; the stray
// reads both ways; what I writes, byte by byte; and a FAC-sensitive case for each formula.

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FileSource, KeyWait, MapTablesApi, ScreenApi } from '../../engine/api';
import { fac } from '../../engine/applesoft/fac';
import { Module } from '../../engine/rules/context';
import { MG, NA, StateBlock, TU, UN } from '../../engine/state/block';
import { compiledData } from '../../original/compiled';
import { loadOriginalDisks } from '../../test-support/originals';
import { NEW_MODULES } from '../index';
import { mapRoutines } from '../map/routines';
import { runModule, testContext } from '../testing/context';
import { battleDisplay, dataSkip, headingOf, hitLimit, hundred, iconOf, retryDir } from './battle-display';

type Call = unknown[];

/** The map routines as they are, before any spy. */
const ORIGINAL = { ...mapRoutines };

// ---- I's file: the DATA in the compiled layout, from the doc's table ------------------------

const LABELS = ['INF', 'CAV', 'FLEET', 'PEGASUS', 'GRIFFON', 'DRAGON', 'CITADEL', 'LEADER', 'DRAC', 'WIZARD'];
/** Items 10–573, a row of the doc's table a line (column then row, pair after pair). */
const DIGITS = [
  '71727475777824707172', '73747576777879666323', '24257071727374757677', '78796867666362232425',
  '70717273747576777879', '69686766656463626160', '54232425707172737475', '76777879696867666564',
  '63626160515253555657', '58232425716164747767', '24716153637375655767', '77796923242571615153',
  '63737565555767777969', '59232425716151414353', '63737565554547576777', '79695949232425267060',
  '50403042526272746454', '44455565757767574739', '49596979232425267364', '75776655257173625364',
  '55667577796857242526', '71605162736453556675', '77687959572425267160', '51404253627364554446',
  '57667577687959482324', '25267160616251404243', '44535455647374756677', '67687959494857462324',
  '2526',
].join('');
const ITEMS = [...LABELS, ...DIGITS.split(''), ''];

function iFile(items: string[] = ITEMS): Uint8Array {
  const text = items.join(',');
  const f = new Uint8Array(0x40 + text.length + 1 + 16);
  const ptr = 0x4000 + 0x40;
  f[0x15] = ptr & 0xff;
  f[0x16] = ptr >> 8;
  for (let i = 0; i < text.length; i++) f[0x40 + i] = text.charCodeAt(i) | 0x80;
  return f;
}
const I_FILE = iFile();
/** The pair (column, row) at DATA item k (k even). */
const pairAt = (k: number): [number, number] => [Number(ITEMS[k]), Number(ITEMS[k + 1])];

// ---- TAC.INIT's tables: from the disks when they are there --------------------------------------

const disks = loadOriginalDisks();
const gameFile = (name: string): Uint8Array =>
  disks!.gameFront.has(name) ? disks!.gameFront.file(name) : disks!.scenario.file(name);

function syntheticTables(): MapTablesApi {
  const t: MapTablesApi = {
    tileHeight: new Uint8Array(128),
    tileElevation: new Uint8Array(128),
    tileCost: new Uint8Array(128),
    positionBase: 0xed08,
    mapBase: 0xe485,
    slotCounts: [30, 30],
    maxX: 19,
    maxY: 9,
    twoWay: true,
    stepMajor: new Uint8Array(129),
    stepMinor: new Uint8Array(129),
    arcMasks: new Uint8Array(8),
  };
  t.stepMajor[128] = 181;
  t.stepMinor[128] = 181;
  return t;
}
const TABLES: MapTablesApi = disks ? mapRoutines.loadMapTables(gameFile('TAC.INIT'), gameFile('DRAW.F')) : syntheticTables();
/** The tests whose searches reach past one square need the real tables. */
const needsDisks = !disks;

// ---- Units and the state -------------------------------------------------------------------

const arr = (k: number, u: number) => MG + 255 * k + u;
const SLOT = 0xed08;
const entry = (s: number, i: number) => SLOT + 4 * (i + 30 * s);

interface UnitFields {
  troops?: number;
  item?: number;
  quality?: number;
  nation?: number;
  race?: number;
  ordinal?: number;
  type?: number;
  owner?: number;
}

function unit(st: StateBlock, u: number, f: UnitFields): void {
  const troops = f.troops ?? 100;
  st.poke(arr(0, u), troops % 256);
  st.poke(arr(1, u), (f.item ?? 0) + 15 * (f.quality ?? 5) + 128 * Math.floor(troops / 256));
  st.poke(arr(3, u), f.nation ?? 27);
  st.poke(arr(4, u), f.race ?? 0);
  st.poke(arr(5, u), f.ordinal ?? 0);
  st.poke(arr(6, u), 3 * (f.type ?? 0) + (f.owner ?? 0));
}

/** Terrain t at (x, y) of the battle map: tile code 40 + t, whose terrain byte is t. */
function setTerrain(st: StateBlock, x: number, y: number, t: number): void {
  st.poke(NA + 20 * y + x, 40 + t);
  st.poke(TU + 94 + 40 + t, t);
}
/** Every square impassable (terrain 7) but those given, which are tile 1 (terrain 0). */
function walls(st: StateBlock, open: [number, number][]): void {
  for (let y = 0; y < 10; y++) for (let x = 0; x < 20; x++) setTerrain(st, x, y, 7);
  for (const [x, y] of open) st.poke(NA + 20 * y + x, 1);
}

interface Opts {
  atk?: number;
  screen?: boolean;
  rnd?: number[];
  /** The value drawn once the script is used up. */
  rest?: number;
  noFiles?: boolean;
  terrain?: number;
  mapNo?: number;
  gnome?: number;
  again?: number;
  defOrder?: number;
  retreated?: [number, number];
  strayRead?: (a: number) => number;
}

function blankState(o: Opts): StateBlock {
  const st = new StateBlock();
  st.poke(TU, 8);
  st.poke(TU + 1, o.atk ?? 0);
  st.poke(UN, o.terrain ?? 0);
  st.poke(UN + 1, o.mapNo ?? 1);
  st.poke(UN + 2, o.gnome ?? 0);
  st.poke(UN + 5, o.again ?? 0);
  st.poke(UN + 12, o.defOrder ?? 1);
  st.poke(UN + 13, 2);
  st.poke(UN + 18, o.retreated?.[0] ?? 0);
  st.poke(UN + 19, o.retreated?.[1] ?? 0);
  st.poke(UN + 30, 3);
  const DX = [0, 1, 1, 1, 0, -1, -1, -1];
  const DY = [-1, -1, 0, 1, 1, 1, 0, -1];
  for (let d = 1; d <= 8; d++) {
    st.poke(TU + 687 + d, DX[d - 1]! + 1);
    st.poke(TU + 695 + d, DY[d - 1]! + 1);
  }
  st.poke(TU + 704, 4);
  for (let a = SLOT; a <= 0xedf7; a++) st.poke(a, 255);
  for (let i = 0; i < 60; i++) st.poke(NA + 500 + i, 255);
  for (let i = 0; i < 200; i++) st.poke(NA + i, 1);
  st.poke(TU + 94, 0);
  st.poke(TU + 95, 0);
  for (let u = 0; u <= 254; u++) st.poke(arr(3, u), 27);
  return st;
}

/** Figures: role 0's units and role 1's (the counts UN+14, UN+15), and the losses lists. */
function figures(st: StateBlock, def: number[], att: number[], lists?: [number[], number[]]): void {
  def.forEach((u, i) => st.poke(NA + 260 + i, u));
  att.forEach((u, i) => st.poke(NA + 290 + i, u));
  st.poke(UN + 14, def.length);
  st.poke(UN + 15, att.length);
  const [ld, la] = lists ?? [def, att];
  ld.forEach((u, i) => st.poke(TU + 252 + i, u));
  la.forEach((u, i) => st.poke(TU + 299 + i, u));
  st.poke(UN + 16, ld.length);
  st.poke(UN + 17, la.length);
}

const setWord = (st: StateBlock, a: number, v: number) => {
  st.poke(a, v >> 8);
  st.poke(a + 1, v & 255);
};

/**
 * The duel: the Highlord (side 0) attacks; Whitestone's infantry unit 10 defends (figure 0 of
 * role 0, side 1, placed at the DATA's (7, 1)), the Highlord's infantry unit 20 attacks (figure
 * 0 of role 1, side 0, at (19 − 7, 2)). Both 100 troops; the defender holds (UN+12 = 1).
 */
function duel(st: StateBlock, def: UnitFields = {}, att: UnitFields = {}): void {
  unit(st, 10, { type: 0, owner: 1, ...def });
  unit(st, 20, { type: 0, owner: 0, ...att });
  figures(st, [10], [20]);
}

/** The screen, every call logged. */
function logged<T extends object>(target: T, log: Call[], ev: Call[], prefix = ''): T {
  return new Proxy(target, {
    get(t, prop) {
      const v = Reflect.get(t, prop, t) as unknown;
      if (typeof v === 'function' && typeof prop === 'string') {
        return (...args: unknown[]) => {
          log.push([prefix + prop, ...args]);
          ev.push(['scr', prefix + prop, ...args]);
          return (v as (...a: unknown[]) => unknown).apply(t, args);
        };
      }
      return v;
    },
  });
}

function setup(o: Opts = {}, prep?: (st: StateBlock) => void) {
  const state = blankState(o);
  prep?.(state);
  const log: Call[] = [];
  const ev: Call[] = [];
  const { ctx, draws } = testContext({ state, screen: o.screen ?? false, seed: 3, ...(o.strayRead ? { strayRead: o.strayRead } : {}) });
  ctx.tables = TABLES;
  let real: ScreenApi | undefined;
  if (ctx.screen) {
    real = ctx.screen;
    const map = logged(real.map, log, ev, 'map.');
    const proxied = logged(real, log, ev);
    ctx.screen = new Proxy(proxied, { get: (t, p) => (p === 'map' ? map : Reflect.get(t, p)) });
    real.onDelay = (cycles) => ev.push(['delay', cycles]);
  }
  if (!o.noFiles) {
    ctx.files = ((name: string) => {
      ev.push(['files', name]);
      if (name !== 'I') throw new Error(`no ${name}`);
      return I_FILE;
    }) as FileSource;
  }
  const said: string[] = [];
  ctx.say = (t) => {
    said.push(t);
    ev.push(['say', t]);
  };
  const drawn: number[] = [];
  const script = (o.rnd ?? []).map(A);
  const baseRnd = ctx.rnd;
  ctx.rnd = () => {
    baseRnd();
    const v = script.length ? script.shift()! : A(o.rest ?? 0.5);
    drawn.push(v);
    ev.push(['rnd', v]);
    return v;
  };
  const writes: [number, number][] = [];
  const poke = state.poke.bind(state);
  state.poke = (a: number, v: number) => {
    writes.push([a, v]);
    ev.push(['write', a, v]);
    poke(a, v);
  };
  // The map routines, each call logged (one spy each, set afresh for each run).
  vi.restoreAllMocks();
  const R = mapRoutines;
  const spy = <K extends keyof typeof R>(k: K, tag: (a: unknown[], r: unknown) => Call) => {
    const orig = ORIGINAL[k] as unknown as (...a: unknown[]) => unknown;
    vi.spyOn(R, k).mockImplementation(((...a: unknown[]) => {
      const r = orig.apply(R, a);
      ev.push(tag(a, r));
      return r;
    }) as never);
  };
  spy('placeUnit', (a) => ['place', a[2], a[3], a[4], a[5]]);
  spy('removeUnit', (a) => ['remove', a[2], a[3]]);
  spy('moveOneSquare', (a, r) => ['move', a[2], a[3], a[4], r]);
  spy('searchUnits', (a) => {
    const p = a[2] as Record<string, number>;
    return ['search', p.originSlot, p.originSide, p.targetSide, p.x, p.y, p.budget, p.facing, p.arcTest, p.range, p.defaultHeight, p.stopAtFirst];
  });
  spy('zoneOfControl', (a) => ['zoc', a[2], a[3], a[4]]);
  spy('unitsInSquare', (a) => ['list', a[2], a[3]]);
  spy('tile', (a) => ['tile', a[2], a[3]]);
  const pagesArgs: unknown[][] = [];
  const origPages = ORIGINAL.pages;
  vi.spyOn(R, 'pages').mockImplementation((...a) => {
    pagesArgs.push(a);
    ev.push(['pages']);
    return origPages.apply(R, a);
  });
  return { ctx, state, real, log, ev, drawn, draws, said, writes, pagesArgs };
}

type Setup = ReturnType<typeof setup>;

const SP = 32;
const KEYS = [SP, SP, SP, SP, SP, SP];
function go(o: Opts, prep: (st: StateBlock) => void, keys: number[] = KEYS) {
  const su = setup(o, prep);
  const r = runModule(battleDisplay, su.ctx, keys);
  return { ...su, r };
}

const of = (su: Setup, tag: string) => su.ev.filter((e) => e[0] === tag);
const moves = (su: Setup) => of(su, 'move').map((e) => [e[1], e[2], e[3]]);
const places = (su: Setup) => of(su, 'place').map((e) => e.slice(1));
const wrote = (su: Setup, a: number) => su.writes.filter(([w]) => w === a).map(([, v]) => v);
const square = (st: StateBlock, s: number, i: number) => [st.peek(entry(s, i)), st.peek(entry(s, i) + 1)];
const scr = (su: Setup) => su.log;
/** The index in ev of the first event matching. */
const at = (su: Setup, f: (e: Call) => boolean) => su.ev.findIndex(f);

/** A scripted value made an Applesoft number (32 bits of mantissa). */
function A(v: number): number {
  if (v === 0) return 0;
  const e = Math.floor(Math.log2(v));
  const scale = 2 ** (31 - e);
  return Math.floor(v * scale) / scale;
}
const isApplesoft = (d: number): boolean => d === A(d);

/** An Applesoft RND value d whose "times 100, stored" is exactly t. */
function drawFor(t: number): number {
  for (let e = 32; e <= 40; e++) {
    const k0 = Math.round((t / 100) * 2 ** e);
    for (const dk of [0, 1, -1, 2, -2, 3, -3, 4, -4]) {
      const d = (k0 + dk) / 2 ** e;
      if (isApplesoft(d) && fac(d).mul(100).st() === t) return d;
    }
  }
  throw new Error(`no draw for ${t}`);
}
/**
 * For a t no draw stores exactly: the draws whose "times 100, stored" is the nearest below t and
 * the nearest above it.
 */
function around(t: number): { lo: number; hi: number } {
  let lo: [number, number] | undefined;
  let hi: [number, number] | undefined;
  for (let e = 32; e <= 40; e++) {
    const k0 = Math.round((t / 100) * 2 ** e);
    for (let dk = -8; dk <= 8; dk++) {
      const d = (k0 + dk) / 2 ** e;
      if (!isApplesoft(d)) continue;
      const v = fac(d).mul(100).st();
      if (v === t) throw new Error(`${t} is stored exactly`);
      if (v < t && (!lo || v > lo[1])) lo = [d, v];
      if (v > t && (!hi || v < hi[1])) hi = [d, v];
    }
  }
  return { lo: lo![0], hi: hi![0] };
}
/** An Applesoft draw whose "times 100, stored" is t, while JavaScript's 100 × d is above or below t. */
function edge(t: number, side: 'above' | 'below'): number | undefined {
  for (let e = 32; e <= 40; e++) {
    const k0 = Math.round((t / 100) * 2 ** e);
    for (let dk = -64; dk <= 64; dk++) {
      const d = (k0 + dk) / 2 ** e;
      if (!isApplesoft(d)) continue;
      if (fac(d).mul(100).st() === t && (side === 'above' ? 100 * d > t : 100 * d < t)) return d;
    }
  }
  return undefined;
}

afterEach(() => vi.restoreAllMocks());

// ---- Registration, files, entry and return ---------------------------------------------------

describe('I: registration, files, entry and return', () => {
  it('is NEW_MODULES[Module.BattleDisplay]', () => {
    expect(NEW_MODULES[Module.BattleDisplay]).toBe(battleDisplay);
    expect(Module.BattleDisplay).toBe(9);
  });

  it('does nothing until its first resumption, then reads I\'s file first', () => {
    const su = setup({}, (st) => duel(st));
    const gen = battleDisplay(su.ctx, { fromMap: false, afterNews: false });
    expect(su.ev).toEqual([]);
    gen.next(0);
    expect(su.ev[0]).toEqual(['files', 'I']);
    expect(su.ev[1]).toEqual(['pages']);
    expect(of(su, 'files')).toHaveLength(1);
  });

  it('throws without files at its first resumption, having written and drawn nothing', () => {
    for (const screen of [false, true]) {
      const su = setup({ noFiles: true, screen }, (st) => duel(st));
      su.writes.length = 0;
      expect(() => runModule(battleDisplay, su.ctx, KEYS)).toThrow();
      expect(su.writes).toEqual([]);
      expect(su.draws()).toBe(0);
      expect(su.log).toEqual([]);
    }
  });

  it('returns 6 (F) after the two losses waits; entry is ignored', () => {
    for (const entryArg of [{}, { fromMap: true }, { afterNews: true }]) {
      const su = setup({}, (st) => duel(st));
      const r = runModule(battleDisplay, su.ctx, KEYS, entryArg);
      expect(r.next).toBe(Module.Combat);
      expect(r.waits).toEqual([
        { kind: 'space', screen: 'defender losses' },
        { kind: 'space', screen: 'attacker losses' },
      ]);
      expect(r.keysLeft).toBe(KEYS.length - 2);
    }
  });
});

// ---- The DATA --------------------------------------------------------------------------------

describe('I: the DATA', () => {
  it('the doc\'s table: 575 items, labels, 564 digits, an empty last item', () => {
    expect(ITEMS).toHaveLength(575);
    expect(compiledData(I_FILE)).toEqual(ITEMS);
    expect(pairAt(10)).toEqual([7, 1]);
    expect(pairAt(572)).toEqual([2, 6]);
  });

  it.skipIf(!disks)('the disk\'s file I has the same DATA', () => {
    expect(compiledData(disks!.gameFront.file('I'))).toEqual(ITEMS);
  });
});

// ---- The start and the battle map shown ---------------------------------------------------

describe('I: the start and the battle map shown (steps 1 and 3)', () => {
  it('with a screen: CALL 3528, then home, CALL 3528 and the pokes before the centring', () => {
    const su = go({ screen: true }, (st) => duel(st));
    expect(su.log.slice(0, 13)).toEqual([
      ['call', 3528],
      ['home'],
      ['call', 3528],
      ['poke', 3225, 1],
      ['poke', 801, 0],
      ['poke', 798, 0],
      ['poke', 837, 255],
      ['poke', 843, 255],
      ['poke', 8, 0],
      ['poke', 9, 0],
      ['call', 3534],
      ['poke', 8, 7],
      ['poke', 9, 1],
    ]);
    expect(su.real!.ram[3225]).toBe(1);
    expect(su.real!.ram[843]).toBe(255);
    // The tables are not touched.
    expect(su.ctx.tables.twoWay).toBe(TABLES.twoWay);
  });

  it('makes its pages with ctx.strayRead, or with none', () => {
    const read = vi.fn(() => 0x77);
    const a = go({ strayRead: read }, (st) => duel(st));
    expect(a.pagesArgs).toEqual([[read]]);
    const b = go({}, (st) => duel(st));
    expect(b.pagesArgs).toEqual([[undefined]]);
  });
});

// ---- The tile changes ------------------------------------------------------------------------

describe('I: the tile changes (step 2)', () => {
  const prep = (st: StateBlock) => {
    duel(st);
    st.poke(NA + 3, 5);
    st.poke(NA + 150, 5);
    st.poke(NA + 199, 5);
  };

  it('a 92 or more changes the tile by the second draw: 1 to 60, 3 to 90, 34 above', () => {
    // No draw stores exactly 60: the nearest below and above it.
    expect(() => drawFor(60)).toThrow();
    const sixty = around(60);
    const cases: [number, number][] = [
      [sixty.lo, 1],
      [sixty.hi, 3],
      [drawFor(70), 3],
      [drawFor(90), 3],
      [drawFor(91), 34],
    ];
    for (const [r2, tile] of cases) {
      const su = go({ rnd: [drawFor(92), r2, drawFor(91), drawFor(99), drawFor(0)] }, prep);
      expect(su.state.peek(NA + 3)).toBe(tile);
      expect(su.state.peek(NA + 150)).toBe(5);
      expect(su.state.peek(NA + 199)).toBe(1);
      // Five draws in step 2, before the orders' two (both before the first placing).
      expect(at(su, (e) => e[0] === 'place')).toBeGreaterThan(0);
      expect(su.ev.slice(0, at(su, (e) => e[0] === 'place')).filter((e) => e[0] === 'rnd')).toHaveLength(7);
    }
  });

  it('only for the map byte 5, in the order of i, and not for the maps 5, 6, 7, 14, 15, 16', () => {
    const base = go({}, (st) => duel(st)).draws();
    for (const mapNo of [5, 6, 7, 14, 15, 16]) expect(go({ mapNo }, prep).draws()).toBe(base);
    for (const mapNo of [0, 4, 8, 13, 17]) {
      const su = go({ mapNo }, prep);
      expect(su.draws()).toBe(base + 3);
    }
    // A byte 5 with bit 7 set is not 5.
    expect(go({}, (st) => {
      duel(st);
      st.poke(NA + 3, 0x85);
    }).draws()).toBe(base);
  });

  it('FAC: a draw stored as 92 (JavaScript 91.99…) changes; one stored as 90 (JavaScript 90.00…) gives 3', () => {
    const r92 = 3951369912 / 2 ** 32;
    const r90 = 3865470567 / 2 ** 32;
    expect(100 * r92).toBeLessThan(92);
    expect(100 * r90).toBeGreaterThan(90);
    const su = go({ rnd: [r92, r90] }, (st) => {
      duel(st);
      st.poke(NA + 3, 5);
    });
    expect(su.state.peek(NA + 3)).toBe(3);
  });
});

// ---- The messages ---------------------------------------------------------------------------

describe('I: the messages (step 4)', () => {
  it('the orb: a figure whose order byte is not 255 and whose unit holds no item', () => {
    const su = go({ screen: true }, (st) => {
      duel(st, { ordinal: 3, race: 2, nation: 5 });
      st.poke(NA + 500, 15);
    });
    expect(su.said[0]).toBe('TURNED AWAY BY DRAGON ORB!!');
    const i = su.log.findIndex((c) => c[0] === 'call' && c[1] === 3549);
    const w = (k: number) => [['poke', 0, k], ['poke', 44, 83], ['poke', 45, 222], ['call', 3537]];
    expect(su.log.slice(i, i + 33)).toEqual([
      ['call', 3549],
      ['vtab', 21],
      ['htab', 1],
      ...w(5 + 77),
      ['print', ' '],
      ...w(3 + 20),
      ['print', ' '],
      ...w(2 + 30),
      ['print', ' '],
      ['print', 'INF'],
      ['poke', 8, 255],
      ['poke', 9, 255],
      ['call', 3492],
      ['delay', 200],
      ['poke', 8, 255],
      ['poke', 9, 255],
      ['call', 3492],
      ['vtab', 22],
      ['htab', 1],
      ['print', 'TURNED AWAY BY DRAGON ORB!!'],
      ['cr'],
      ['mark', 0x7896],
      ['delay', 3000 + 500 * 3],
      ['call', 3549],
    ]);
    // The flash on the slot of the reversed side: atk (0) for a defender, index 0: the icon
    // byte 255 written 0 and back.
    expect(su.writes.slice(0, 2)).toEqual([[entry(0, 0) + 2, 0], [entry(0, 0) + 2, 255]]);
    // The say comes before the screen's actions.
    expect(at(su, (e) => e[0] === 'say')).toBeLessThan(at(su, (e) => e[0] === 'scr' && e[1] === 'call' && e[2] === 3549));
  });

  it('the orb for an attacking figure reads the slot of side def; headless no flash and no screen', () => {
    const su = go({}, (st) => {
      duel(st);
      st.poke(NA + 530, 15);
    });
    expect(su.said[0]).toBe('TURNED AWAY BY DRAGON ORB!!');
    expect(wrote(su, entry(1, 0) + 2)).toEqual([30]);
    expect(su.log).toEqual([]);
    const sc = go({ screen: true }, (st) => {
      duel(st);
      st.poke(NA + 530, 15);
    });
    expect(sc.writes.slice(0, 2)).toEqual([[entry(1, 0) + 2, 0], [entry(1, 0) + 2, 255]]);
  });

  it('a leader\'s name: the word 77 + TU+165+u when above 101 and not 104; no ordinal, no race', () => {
    for (const [b, shown] of [[30, true], [24, false], [27, false], [25, true]] as const) {
      const su = go({ screen: true }, (st) => {
        duel(st, { type: 7, race: 3 });
        st.poke(TU + 165 + 10, b);
        st.poke(NA + 500, 15);
      });
      const end = su.log.findIndex((c) => c[0] === 'mark');
      const pokes0 = su.log.slice(0, end).filter((c) => c[0] === 'poke' && c[1] === 0).map((c) => c[2]);
      expect(pokes0).toEqual(shown ? [77 + b] : []);
      expect(su.log).toContainEqual(['print', 'LEADER']);
    }
  });

  it('race 22 or more prints no race; race 11 is named as 10', () => {
    const a = go({ screen: true }, (st) => {
      duel(st, { race: 22 });
      st.poke(NA + 500, 15);
    });
    const p = (su: Setup) => su.log.filter((c) => c[0] === 'poke' && c[1] === 0).map((c) => c[2]);
    expect(p(a).slice(0, 1)).toEqual([20]);
    expect(p(a)).not.toContain(52);
    const b = go({ screen: true }, (st) => {
      duel(st, { race: 11 });
      st.poke(NA + 500, 15);
    });
    expect(p(b).slice(0, 2)).toEqual([20, 40]);
    const c = go({ screen: true }, (st) => {
      duel(st, { race: 21 });
      st.poke(NA + 500, 15);
    });
    expect(p(c).slice(0, 2)).toEqual([20, 51]);
  });

  it('gnome technology: the first figure holding item 1, 5 or 11 when gnome is above 0, always FAILED at column 10', () => {
    for (const item of [1, 5, 11]) {
      const su = go({ screen: true, gnome: 4 }, (st) => duel(st, {}, { item }));
      expect(su.said).toContain('GNOME TECHNOLOGY');
      const i = su.log.findIndex((c) => c[0] === 'inverse');
      expect(su.log.slice(i, i + 10)).toEqual([
        ['inverse'],
        ['call', 3549],
        ['vtab', 22],
        ['htab', 10],
        ['print', 'GNOME TECHNOLOGY '],
        ['print', 'FAILED!!'],
        ['cr'],
        ['mark', 0x7896],
        ['delay', 4500],
        ['call', 3549],
      ]);
    }
    for (const item of [0, 2, 4, 6, 10, 12]) expect(go({ gnome: 4 }, (st) => duel(st, {}, { item })).said).not.toContain('GNOME TECHNOLOGY');
    expect(go({ gnome: 0 }, (st) => duel(st, {}, { item: 1 })).said).not.toContain('GNOME TECHNOLOGY');
    // Only the first: gnome is 0 after it.
    const two = go({ gnome: 2 }, (st) => {
      unit(st, 10, { type: 0, owner: 1, item: 5 });
      unit(st, 11, { type: 0, owner: 1, item: 5 });
      unit(st, 20, { type: 0, owner: 0 });
      figures(st, [10, 11], [20]);
    });
    expect(two.said.filter((t) => t === 'GNOME TECHNOLOGY')).toHaveLength(1);
  });

  it('a marked figure with an item gets the gnome message with the current gnome: SUCCESSFUL at column 6', () => {
    const su = go({ screen: true, gnome: 4 }, (st) => {
      duel(st, { item: 2 });
      st.poke(NA + 500, 15);
    });
    expect(su.said).toEqual(expect.arrayContaining(['GNOME TECHNOLOGY']));
    const i = su.log.findIndex((c) => c[0] === 'inverse');
    expect(su.log.slice(i, i + 6)).toEqual([['inverse'], ['call', 3549], ['vtab', 22], ['htab', 6], ['print', 'GNOME TECHNOLOGY '], ['print', 'SUCCESSFUL!!']]);
  });

  it('no normal() after the gnome message: a later orb message is printed in inverse', () => {
    const su = go({ screen: true, gnome: 4 }, (st) => {
      unit(st, 10, { type: 0, owner: 1, item: 1 });
      unit(st, 11, { type: 0, owner: 1 });
      unit(st, 20, { type: 0, owner: 0 });
      figures(st, [10, 11], [20]);
      st.poke(NA + 501, 15);
    });
    expect(su.said.slice(0, 2)).toEqual(['GNOME TECHNOLOGY', 'TURNED AWAY BY DRAGON ORB!!']);
    const g = su.log.findIndex((c) => c[0] === 'inverse');
    const o = su.log.findIndex((c) => c[0] === 'print' && c[1] === 'TURNED AWAY BY DRAGON ORB!!');
    expect(su.log.slice(g + 1, o).some((c) => c[0] === 'normal')).toBe(false);
  });

  it('the loop runs at least once: with no figure of a role, its figure 0 is still looked at', () => {
    const su = go({}, (st) => {
      unit(st, 20, { type: 0, owner: 0 });
      unit(st, 0, { type: 0, owner: 1 });
      figures(st, [], [20], [[20], [20]]);
      st.poke(NA + 500, 15);
    });
    expect(su.said[0]).toBe('TURNED AWAY BY DRAGON ORB!!');
  });
});

// ---- The orders ------------------------------------------------------------------------------

describe('I: the orders (step 5)', () => {
  it('a defender: ord + 3 × ord + 9 × INT(3 × RND); an attacker: 2 + 6 + 9 × INT(3 × RND); 15 kept', () => {
    for (const [ord, d, k] of [[0, 0, 0], [1, 0.4, 1], [2, 0.9, 2], [1, 0.3333, 0]] as const) {
      const su = go({ defOrder: ord, rnd: [d, 0.95] }, (st) => duel(st));
      expect(wrote(su, NA + 500)[0]).toBe(ord + 3 * ord + 9 * k);
      expect(wrote(su, NA + 530)[0]).toBe(8 + 18);
    }
    const kept = go({ rnd: [0.95] }, (st) => {
      duel(st);
      st.poke(NA + 500, 15);
    });
    expect(wrote(kept, NA + 500)).toEqual([]);
    expect(wrote(kept, NA + 530)[0]).toBe(8 + 18);
  });

  it('draws the defenders\' first, in order, each only for a byte 255', () => {
    const su = go({ rnd: [0.1, 0.9, 0.5] }, (st) => {
      for (const u of [10, 11, 12]) unit(st, u, { type: 0, owner: 1 });
      unit(st, 20, { type: 0, owner: 0 });
      figures(st, [10, 11, 12], [20]);
      st.poke(NA + 501, 13);
    });
    expect(wrote(su, NA + 500)[0]).toBe(4);
    expect(wrote(su, NA + 502)[0]).toBe(4 + 18);
    expect(wrote(su, NA + 530)[0]).toBe(8 + 9);
    expect(wrote(su, NA + 501)).toEqual([]);
  });
});

// ---- The placing -----------------------------------------------------------------------------

describe('I: the placing (step 6)', () => {
  it('no layout: the DATA pairs in order, side 0\'s columns mirrored; the pointer carries on', () => {
    const su = go({}, (st) => duel(st));
    expect(places(su)).toEqual([[1, 0, 7, 1], [0, 0, 12, 2]]);
    const b = go({ atk: 1 }, (st) => {
      unit(st, 10, { type: 0, owner: 0 });
      unit(st, 20, { type: 0, owner: 1 });
      figures(st, [10], [20]);
    });
    expect(places(b)).toEqual([[0, 0, 12, 1], [1, 0, 7, 2]]);
  });

  it('the skips: 14 above 7, 44 more above 15, 80 more above 18, 128 more above 24', () => {
    expect([0, 1, 7, 8, 15, 16, 18, 19, 24, 25, 30].map(dataSkip)).toEqual([0, 0, 0, 14, 14, 58, 58, 138, 138, 266, 266]);
    // Through the module, the attackers' first square on fort terrain 9 (the defenders read no
    // DATA there): item 10 + the skip.
    for (const [n, item] of [[7, 10], [8, 24], [15, 24], [16, 68], [18, 68], [19, 148], [24, 148], [25, 276]] as const) {
      const su = go({ terrain: 9 }, (st) => {
        unit(st, 10, { type: 0, owner: 1 });
        unit(st, 20, { type: 0, owner: 0 });
        figures(st, [10], Array(n).fill(20));
      });
      const [c, r] = pairAt(item);
      expect(places(su)[1]).toEqual([0, 0, 19 - c, r]);
    }
  });

  it('the defenders skip DATA on terrain 10–12 (no fort) but read no pairs', () => {
    const one = go({ terrain: 10 }, (st) => duel(st));
    const eight = go({ terrain: 10 }, (st) => {
      for (let i = 0; i < 8; i++) unit(st, 10 + i, { type: 0, owner: 1 });
      unit(st, 20, { type: 0, owner: 0 });
      figures(st, [10, 11, 12, 13, 14, 15, 16, 17], [20]);
    });
    expect(places(one)[0]).toEqual([1, 0, 4, 4]);
    expect(places(one)[1]).toEqual([0, 0, 19 - 7, 1]);
    expect(places(eight)[8]).toEqual([0, 0, 19 - 7, 0]);
    // On the fort terrains the defenders skip nothing.
    for (const terrain of [9, 14, 15, 16, 18]) {
      const su = go({ terrain }, (st) => {
        for (let i = 0; i < 8; i++) unit(st, 10 + i, { type: 0, owner: 1 });
        unit(st, 20, { type: 0, owner: 0 });
        figures(st, [10, 11, 12, 13, 14, 15, 16, 17], [20]);
      });
      if (terrain !== 15) expect(places(su)[8]).toEqual([0, 0, 19 - 7, 1]);
    }
  });

  it('the layouts by terrain and side; past a layout\'s end (15, 5)', () => {
    const L: Record<number, [number, number][]> = {
      1: [[11, 3], [11, 4], [12, 4], [12, 3], [13, 3], [14, 3]],
      2: [[7, 3], [7, 4], [6, 4], [5, 4], [5, 3], [6, 3]],
      3: [[14, 4], [16, 5], [16, 3], [14, 3], [14, 5], [15, 3], [15, 4], [15, 5], [16, 4], [17, 3], [17, 4], [17, 5]],
      4: [[4, 4], [3, 5], [2, 3], [1, 5], [4, 3], [4, 5], [3, 3], [2, 5], [3, 4], [2, 4], [1, 4], [1, 3]],
      5: [[15, 7], [12, 2], [15, 6], [13, 2], [14, 2], [13, 6], [14, 6]],
      6: [[4, 2], [8, 7], [6, 7], [3, 2], [7, 7], [2, 2], [5, 7]],
      9: [[12, 4], [14, 3], [14, 1], [14, 4], [15, 4], [15, 2], [13, 4], [14, 2], [15, 3], [15, 1]],
      10: [[3, 5], [5, 4], [3, 6], [4, 4], [2, 5], [2, 6], [3, 4], [2, 4]],
    };
    L[7] = L[3]!;
    L[8] = L[4]!;
    const cases: [number, number][] = [[9, 0], [10, 1], [11, 1], [12, 1], [14, 1], [15, 2], [16, 3], [18, 4]];
    for (const [t, g] of cases) {
      for (const atk of [0, 1]) {
        const def = 1 - atk;
        const n = def === 0 ? L[1 + 2 * g]!.length : L[2 + 2 * g]!.length;
        const su = go({ terrain: t, atk }, (st) => {
          const us = Array.from({ length: n + 1 }, (_, i) => 30 + i);
          for (const u of us) unit(st, u, { type: 0, owner: def });
          unit(st, 20, { type: 0, owner: atk });
          figures(st, us, [20]);
        });
        const lay = L[def + 1 + 2 * g]!;
        const got = places(su).slice(0, n + 1);
        expect(got.slice(0, n)).toEqual(lay.map(([x, y], i) => [def, i, x, y]));
        // The next figure tries (15, 5): free unless the layout holds it.
        const taken = lay.some(([x, y]) => x === 15 && y === 5);
        if (!taken) expect(got[n]).toEqual([def, n, 15, 5]);
        // The attackers use a layout only on 15.
        const atkPlace = places(su)[n + 1]!;
        if (t === 15) expect(atkPlace).toEqual(atk === 0 ? [0, 0, 15, 7] : [1, 0, 4, 2]);
        else expect(atkPlace.slice(2)).not.toEqual([15, 5]);
      }
    }
    // Terrains with no layout: DATA.
    for (const t of [0, 8, 13, 17, 19]) expect(places(go({ terrain: t }, (st) => duel(st)))[0]).toEqual([1, 0, 7, 1]);
  });

  it('a taken square: the listing writes UN+0, then the directions around the centre in order', () => {
    // Terrain 9: side 1's layout has six squares; figures 6 and 7 both try (15, 5).
    const su = go({ terrain: 9 }, (st) => {
      const us = [30, 31, 32, 33, 34, 35, 36, 37];
      for (const u of us) unit(st, u, { type: 0, owner: 1 });
      unit(st, 20, { type: 0, owner: 0 });
      figures(st, us, [20]);
    });
    expect(places(su)[6]).toEqual([1, 6, 15, 5]);
    expect(places(su)[7]).toEqual([1, 7, 15, 4]);
    // The listing of (15, 5) for figure 7 wrote its slot, 6, into UN+0.
    const i7 = at(su, (e) => e[0] === 'place' && e[2] === 7);
    const before = su.ev.slice(0, i7).filter((e) => e[0] === 'write' && e[1] === UN);
    expect(before.at(-1)).toEqual(['write', UN, 6]);
    // Only UN+0 is ever written of UN in the run, and only with slot numbers.
    expect(su.writes.filter(([a]) => a > UN && a < UN + 30)).toEqual([]);
  });

  it('impassable squares (7, 9, 14) are taken; off-map directions are skipped; others are free', () => {
    for (const t of [7, 9, 14]) {
      const su = go({}, (st) => {
        duel(st);
        setTerrain(st, 7, 1, t);
        setTerrain(st, 7, 0, t);
      });
      expect(places(su)[0]).toEqual([1, 0, 8, 0]);
    }
    for (const t of [6, 8, 13]) expect(places(go({}, (st) => {
      duel(st);
      setTerrain(st, 7, 1, t);
    }))[0]).toEqual([1, 0, 7, 1]);
    // Off the map: the centre (7, 0) (figure 0 of 8, skip 14) is impassable; N and NE are off the map.
    const su = go({}, (st) => {
      for (let i = 0; i < 8; i++) unit(st, 10 + i, { type: 0, owner: 1 });
      unit(st, 20, { type: 0, owner: 0 });
      figures(st, [10, 11, 12, 13, 14, 15, 16, 17], [20]);
      setTerrain(st, 7, 0, 7);
    });
    expect(places(su)[0]).toEqual([1, 0, 8, 0]);
    expect(of(su, 'list').slice(0, 2)).toEqual([['list', 7, 0], ['list', 8, 0]]);
  });

  it('none free around the centre: the centre steps towards (18 − 18 × s, 5), testing around each', () => {
    const su = go({}, (st) => {
      duel(st);
      for (const [x, y] of [[7, 1], [7, 0], [8, 0], [8, 1], [8, 2], [7, 2], [6, 2], [6, 1], [6, 0], [5, 1], [5, 2], [5, 3], [6, 3]]) setTerrain(st, x!, y!, 7);
    });
    // From (7, 1) towards (0, 5): SW, to (6, 2); around it N (6, 1), NE (7, 1), E (7, 2) taken, SE (7, 3) free.
    expect(places(su)[0]).toEqual([1, 0, 7, 3]);
  });

  it('at the goal: cx = 12 − 5 × s, cy = INT(2 + 6 × RND) (one draw), then tested', () => {
    // Side 0's defender walks from (12, 1) to (18, 5) through walls, then jumps to (12, cy).
    for (const [d, cy] of [[0.4, 4], [0.5, 5], [0.49, 4]] as const) {
      const su = go({ atk: 1, rnd: [0.5, 0.5, d] }, (st) => {
        unit(st, 10, { type: 0, owner: 0 });
        unit(st, 20, { type: 0, owner: 1 });
        figures(st, [10], [20]);
        walls(st, [[12, 4], [12, 5], [7, 2]]);
      });
      expect(places(su)[0]).toEqual([0, 0, 12, cy]);
      // Three draws before the first placing: the two orders and the jump's.
      const i = at(su, (e) => e[0] === 'place');
      expect(su.ev.slice(0, i).filter((e) => e[0] === 'rnd')).toHaveLength(3);
    }
  });

  it('the icon, then the height 5, before placeUnit; changedSquare() and CALL 3531 with a screen', () => {
    const su = go({ screen: true }, (st) => duel(st, { type: 3, race: 9 }, { type: 8, race: 15 }));
    const iPlace = at(su, (e) => e[0] === 'place');
    const ws = su.ev.slice(0, iPlace).filter((e) => e[0] === 'write' && (e[1] as number) >= SLOT && ((e[1] as number) - SLOT) % 4 >= 2);
    expect(ws.slice(-2)).toEqual([['write', entry(1, 0) + 2, 46 + 52 + 30], ['write', entry(1, 0) + 3, 5]]);
    const after = su.ev.slice(iPlace + 1, iPlace + 8).filter((e) => e[0] === 'scr').map((e) => e.slice(1));
    expect(after).toEqual([['poke', 8, 7], ['poke', 9, 1], ['poke', 251, 1], ['poke', 235, 0], ['map.changedSquare'], ['call', 3531]]);
    expect(su.state.peek(entry(0, 0) + 2)).toBe(92 + 62);
  });

  it('the icons', () => {
    const cases: [number, number, number, number][] = [
      [0, 0, 0, 0], [0, 0, 1, 30], [1, 0, 0, 44], [2, 0, 0, 36], [3, 0, 0, 46], [4, 0, 0, 48], [5, 0, 0, 94],
      [5, 0, 1, 64], [6, 0, 0, 0], [7, 0, 0, 38], [8, 0, 0, 92], [9, 0, 0, 40], [0, 2, 0, 42], [0, 10, 0, 42],
      [0, 11, 1, 72], [1, 2, 0, 44], [0, 8, 0, 50], [0, 9, 0, 52], [0, 12, 0, 54], [0, 13, 0, 56], [0, 14, 0, 58],
      [0, 15, 0, 62], [0, 16, 0, 60], [0, 17, 0, 0], [8, 15, 1, 184], [5, 16, 1, 124],
    ];
    for (const [ty, ra, s, icon] of cases) expect(iconOf(ty, ra, s)).toBe(icon);
  });

  it('a slot already on the map is not drawn by changedSquare (free is read before placeUnit)', () => {
    // Figure 1 of side 1 is put on the map before I by its entry: not free.
    const su = go({ screen: true }, (st) => {
      unit(st, 10, { type: 0, owner: 1 });
      unit(st, 11, { type: 0, owner: 1 });
      unit(st, 20, { type: 0, owner: 0 });
      figures(st, [10, 11], [20]);
      st.poke(entry(1, 1), 3);
      st.poke(entry(1, 1) + 1, 9);
    });
    const i = at(su, (e) => e[0] === 'place' && e[2] === 1);
    const next = su.ev.slice(i + 1, i + 8).filter((e) => e[0] === 'scr').map((e) => e[1]);
    expect(next).toEqual(['poke', 'poke', 'poke', 'poke', 'call']);
    // Only one coordinate off: still not free.
    const half = go({ screen: true }, (st) => {
      unit(st, 10, { type: 0, owner: 1 });
      unit(st, 11, { type: 0, owner: 1 });
      unit(st, 20, { type: 0, owner: 0 });
      figures(st, [10, 11], [20]);
      st.poke(entry(1, 1) + 1, 9);
    });
    const j = at(half, (e) => e[0] === 'place' && e[2] === 1);
    expect(half.ev.slice(j + 1, j + 8).filter((e) => e[0] === 'scr').map((e) => e[1])).not.toContain('map.changedSquare');
  });
});

// ---- The rounds ------------------------------------------------------------------------------

describe.skipIf(needsDisks)('I: the rounds (step 7)', () => {
  it('the duel: the attacker\'s three steps west, then one into the zone; 25 draws in order', () => {
    const su = go({}, (st) => duel(st));
    expect(moves(su)).toEqual([[0, 0, 6], [0, 0, 6], [0, 0, 6], [0, 0, 6]]);
    expect(square(su.state, 1, 0)).toEqual([7, 1]);
    expect(square(su.state, 0, 0)).toEqual([8, 2]);
    expect(su.draws()).toBe(25);
    // The searches: far none (no figure near the enemy's edge), near two a round.
    const s = of(su, 'search');
    expect(s).toHaveLength(8);
    expect(s[0]).toEqual(['search', 0, 1, 0, 7, 1, 4, 0, 128, 3, 5, 0]);
    expect(s[1]).toEqual(['search', 0, 0, 1, 9, 2, 4, 0, 128, 3, 5, 0]);
  });

  it('a defender on tile 0 never moves and draws no first roll', () => {
    const su = go({}, (st) => {
      duel(st);
      st.poke(NA + 20 + 7, 0);
    });
    expect(su.draws()).toBe(21);
  });

  it('the first roll: at most 10 retreats a holding figure one step, stops an advancing one (FAC: stored 10)', () => {
    // Draw 2 is the defender's first roll (holding: stance 1), draw 3 the attacker's (advancing).
    const back = go({ rnd: [0.5, 0.5, drawFor(10)] }, (st) => duel(st));
    expect(moves(back)[0]).toEqual([1, 0, 6]);
    // Speed 0: one step only, before the attacker's.
    expect(moves(back).slice(0, 2)).toEqual([[1, 0, 6], [0, 0, 6]]);
    const hold = go({ rnd: [0.5, 0.5, drawFor(11)] }, (st) => duel(st));
    expect(moves(hold)[0]).toEqual([0, 0, 6]);
    const fac10 = edge(10, 'above')!;
    expect(100 * fac10).toBeGreaterThan(10);
    expect(moves(go({ rnd: [0.5, 0.5, fac10] }, (st) => duel(st)))[0]).toEqual([1, 0, 6]);
    // The attacker (stance 2) at most 10: no move in round 0 (none before the first attack).
    const stop = go({ rnd: [0.5, 0.5, 0.5, drawFor(10)] }, (st) => duel(st));
    expect(at(stop, (e) => e[0] === 'move')).toBeGreaterThan(at(stop, (e) => e[0] === 'search'));
    const go11 = go({ rnd: [0.5, 0.5, 0.5, drawFor(11)] }, (st) => duel(st));
    expect(at(go11, (e) => e[0] === 'move')).toBeLessThan(at(go11, (e) => e[0] === 'search'));
    // A defender advancing (UN+12 = 2) whose roll is at most 10 stops: no zone draw.
    const adv = go({ defOrder: 2, rnd: [0.5, 0.5, drawFor(10)] }, (st) => duel(st));
    const dz = adv.ev.findIndex((e) => e[0] === 'zoc' && e[1] === 1);
    const firstAtt = adv.ev.findIndex((e) => e[0] === 'zoc' && e[1] === 0);
    expect(dz === -1 || dz > firstAtt).toBe(true);
  });

  it('the zone test: hold above 5 (15 for a dragon), one draw always (FAC: stored 5)', () => {
    // Draw 12 is the attacker's zone test at (8, 2) in round 1.
    const run = (d: number, type = 0) => {
      const rnd = Array(13).fill(0.5);
      rnd[12] = d;
      return moves(go({ rnd }, (st) => duel(st, {}, { type }))).length;
    };
    expect(run(drawFor(5))).toBe(5);
    expect(run(drawFor(6))).toBe(4);
    const e5 = edge(5, 'above')!;
    expect(100 * e5).toBeGreaterThan(5);
    expect(run(e5)).toBe(5);
    // No draw stores exactly 15: the nearest below and above it.
    const fifteen = around(15);
    expect(run(fifteen.lo, 5)).toBe(5);
    expect(run(fifteen.hi, 5)).toBe(4);
    expect(run(drawFor(16), 5)).toBe(4);
    expect(run(drawFor(6), 5)).toBe(5);
  });

  it('rough ground next to an enemy stops the step (2, 3, 5, 11, 16), unless a flier and the defender retreated', () => {
    for (const t of [2, 3, 5, 11, 16]) {
      const su = go({}, (st) => {
        duel(st);
        setTerrain(st, 8, 2, t);
      });
      expect(moves(su)).toEqual([[0, 0, 6], [0, 0, 6], [0, 0, 6]]);
    }
    for (const t of [1, 4, 6, 12]) expect(moves(go({}, (st) => {
      duel(st);
      setTerrain(st, 8, 2, t);
    }))).toHaveLength(4);
    for (const type of [3, 4, 5]) {
      const su = go({ retreated: [1, 0] }, (st) => {
        duel(st, {}, { type });
        setTerrain(st, 8, 2, 2);
      });
      expect(moves(su).slice(0, 4)).toEqual([[0, 0, 6], [0, 0, 6], [0, 0, 6], [0, 0, 6]]);
    }
    for (const [type, ret] of [[0, 1], [3, 0]] as const) {
      const su = go({ retreated: [ret, 0] }, (st) => {
        duel(st, {}, { type });
        setTerrain(st, 8, 2, 2);
      });
      expect(moves(su).slice(0, 4)).not.toEqual([[0, 0, 6], [0, 0, 6], [0, 0, 6], [0, 0, 6]]);
    }
  });

  it('an impassable square is retried: heading + 1 first', () => {
    for (const t of [7, 9, 14]) {
      const su = go({}, (st) => {
        duel(st);
        setTerrain(st, 8, 2, t);
      });
      expect(moves(su)[3]).toEqual([0, 0, 7]);
    }
  });

  it('the retries\' directions: heading +1, −1, +2, −2, wrapped, with −1 becoming 9', () => {
    expect([1, 2, 3, 4].map((t) => retryDir(5, t))).toEqual([6, 4, 7, 3]);
    expect([1, 2, 3, 4].map((t) => retryDir(8, t))).toEqual([1, 7, 2, 6]);
    expect([1, 2, 3, 4].map((t) => retryDir(7, t))).toEqual([8, 6, 1, 5]);
    expect([1, 2, 3, 4].map((t) => retryDir(1, t))).toEqual([2, 8, 3, 9]);
    expect([1, 2, 3, 4].map((t) => retryDir(2, t))).toEqual([3, 1, 4, 8]);
  });

  it('direction 9: moveOneSquare(…, 8) leaves the figure on its square; the display gets 799 = 8', () => {
    // Whitestone's defender walks from (7, 1) to (2, 5); retreating (row 0, goal (0, 1)) it steps
    // NW to (1, 4) in round 0, and in round 1 heads N with N, NE, NW and E walled: direction 9.
    const su = go({ screen: true, defOrder: 0, rnd: [0.1, 0.5] }, (st) => {
      duel(st);
      walls(st, [[2, 5], [1, 4], [0, 7], [12, 2]]);
    });
    expect(places(su)[0]).toEqual([1, 0, 2, 5]);
    const m = of(su, 'move').filter((e) => e[1] === 1);
    expect(m[0]).toEqual(['move', 1, 0, 7, [1, 4]]);
    expect(m[1]).toEqual(['move', 1, 0, 8, [1, 4]]);
    const i = su.ev.indexOf(m[1]!);
    const before = su.ev.slice(i + 1, i + 10).filter((e) => e[0] === 'scr').map((e) => e.slice(1));
    expect(before.slice(0, 7)).toEqual([['poke', 8, 1], ['poke', 9, 4], ['poke', 235, 0], ['poke', 804, 1], ['poke', 800, 1], ['poke', 799, 8], ['map.movedUnit', 1, 4]]);
  });

  it('straight back (lastDir ± 4) is retried; five tries give up', () => {
    // The defender at (1, 3), speed 1, row 2 (goal (0, 8)): S, SW, SE walled, W free; then S
    // again from (0, 3): E (3) is straight back from W (7), so it stays.
    const su = go({}, (st) => {
      duel(st);
      st.poke(NA + 500, 3 + 18);
      walls(st, [[1, 3], [0, 3], [12, 2]]);
    });
    expect(places(su)[0]).toEqual([1, 0, 1, 3]);
    const m = moves(su).filter((e) => e[0] === 1);
    expect(m[0]).toEqual([1, 0, 6]);
    expect(m[1]).not.toEqual([1, 0, 2]);
    // Nothing off the map is listed or looked up (the tries at x = −1 are skipped).
    expect(su.ev.filter((e) => (e[0] === 'list' || e[0] === 'tile') && ((e[1] as number) < 0 || (e[2] as number) < 0))).toEqual([]);
  });

  it('the edge removal: at its own edge a figure removes figure i of the side last read (owner)', () => {
    // Highlord's defender (side 0) walks to (19, 4); retreating it reaches its edge in round 0.
    // The last owner read is the attacker's (placed last), so Whitestone's figure 0 goes.
    for (const attOwner of [1, 0]) {
      const su = go({ atk: 1, defOrder: 0, screen: true }, (st) => {
        unit(st, 10, { type: 0, owner: 0 });
        unit(st, 20, { type: 0, owner: attOwner });
        figures(st, [10], [20]);
        walls(st, [[19, 4], [7, 2]]);
      });
      expect(places(su)).toEqual([[0, 0, 19, 4], [1, 0, 7, 2]]);
      expect(of(su, 'remove')[0]).toEqual(['remove', attOwner, 0]);
      expect(su.said.filter((t) => t.startsWith('UNIT'))).toEqual([]);
      const i = at(su, (e) => e[0] === 'remove');
      const sc = su.ev.slice(i + 1).filter((e) => e[0] === 'scr').map((e) => e.slice(1)).slice(0, 5);
      const [ox, oy] = attOwner === 1 ? [7, 2] : [19, 4];
      expect(sc).toEqual([['poke', 235, 0], ['poke', 8, 19], ['poke', 9, 4], ['poke', 251, attOwner], ['map.changedSquare', ox, oy]]);
      // onField 0 after the defenders: the attackers do not move, and the round ends: three draws.
      expect(su.draws()).toBe(3);
      if (attOwner === 1) expect(square(su.state, 0, 0)).toEqual([19, 4]);
      else expect(square(su.state, 0, 0)).toEqual([255, 255]);
    }
  });

  it('near the enemy\'s edge: the far search\'s nearest enemy is the goal, kept for the move', () => {
    const su = go({ atk: 1, rnd: [0.5, 0.9] }, (st) => {
      unit(st, 10, { type: 0, owner: 0 });
      unit(st, 20, { type: 0, owner: 1 });
      figures(st, [10], [20]);
    });
    expect(places(su)).toEqual([[0, 0, 12, 1], [1, 0, 7, 2]]);
    expect(moves(su)).toEqual([
      [1, 0, 3], [1, 0, 2], [1, 0, 3],
      [1, 0, 2], [1, 0, 3], [1, 0, 2],
      [1, 0, 3], [1, 0, 2], [1, 0, 3],
      [1, 0, 7], [1, 0, 7], [1, 0, 7],
    ]);
    const far = of(su, 'search').filter((e) => e[9] === 8);
    expect(far).toEqual([['search', 0, 1, 0, 16, 7, 99, 0, 128, 8, 5, 0]]);
  });

  it('the round-3 retreat: the order byte 3 + 9 × row for the retreated side, six rounds', () => {
    const plain = go({}, (st) => duel(st));
    const su = go({ retreated: [0, 1] }, (st) => duel(st));
    expect(wrote(su, NA + 530)).toEqual([17, 12]);
    expect(wrote(su, NA + 500)).toEqual([13]);
    expect(of(plain, 'search')).toHaveLength(8);
    expect(of(su, 'search')).toHaveLength(12);
    // Retreating in round 3 from (8, 2): east twice, not held by the zone.
    expect(moves(su).slice(4)).toEqual(Array(6).fill([0, 0, 2]));
    const d = go({ retreated: [1, 0] }, (st) => duel(st));
    expect(wrote(d, NA + 500)).toEqual([13, 12]);
  });

  it('the round-3 retreat is written for a figure off the map too', () => {
    const rnd = Array(19).fill(0.5);
    rnd[18] = 0;
    const su = go({ rnd, retreated: [0, 1], rest: 0.5 }, (st) => {
      duel(st);
      setWord(st, NA + 380, 100);
    });
    expect(square(su.state, 0, 0)).toEqual([255, 255]);
    expect(wrote(su, NA + 530)).toEqual([17, 12]);
  });
});

// ---- The attacks -----------------------------------------------------------------------------

describe.skipIf(needsDisks)('I: the attacks (step 8)', () => {
  it('light hits until round 2; a heavy hit when round is not below 2 + r × (2 + 2 × defRetreated)', () => {
    expect(hitLimit(0.5, 0)).toBe(3);
    expect(hitLimit(0.5, 1)).toBe(4);
    expect(hitLimit(0, 1)).toBe(2);
    // The duel with the attacker's loss word 100 (its troops): eliminated at round 3's first hit.
    const su = go({}, (st) => {
      duel(st);
      setWord(st, NA + 380, 100);
    });
    expect(su.said).toEqual(['UNIT ELIMINATED!!']);
    expect(of(su, 'remove')).toEqual([['remove', 0, 0]]);
    expect(su.draws()).toBe(24);
  });

  it('a draw of 0 in round 2 is a heavy hit; with no attacker left the round 3 attacks are skipped', () => {
    const rnd = Array(19).fill(0.5);
    rnd[18] = 0;
    const su = go({ rnd }, (st) => {
      duel(st);
      setWord(st, NA + 380, 100);
    });
    expect(su.said).toEqual(['UNIT ELIMINATED!!']);
    expect(su.draws()).toBe(20);
    // Two near searches in rounds 0 and 1, the defender's in round 2; the removed attacker
    // makes none.
    expect(of(su, 'search')).toHaveLength(5);
  });

  it('FAC: r = 2⁻³³ in round 2 stores the limit as 2: a heavy hit (JavaScript: light)', () => {
    const r = 2 ** -33;
    expect(2 + r * 2).toBeGreaterThan(2);
    expect(hitLimit(r, 0)).toBe(2);
    const rnd = Array(19).fill(0.5);
    rnd[18] = r;
    const su = go({ rnd }, (st) => {
      duel(st);
      setWord(st, NA + 380, 100);
    });
    expect(su.draws()).toBe(20);
    const light = Array(19).fill(0.5);
    light[18] = 2 ** -30;
    expect(go({ rnd: light }, (st) => {
      duel(st);
      setWord(st, NA + 380, 100);
    }).draws()).toBe(24);
  });

  it('troops at most the loss word (by figure index) eliminate; one more troop does not', () => {
    const a = go({}, (st) => {
      duel(st, {}, { troops: 300 });
      setWord(st, NA + 380, 300);
    });
    expect(a.said).toEqual(['UNIT ELIMINATED!!']);
    const b = go({}, (st) => {
      duel(st, {}, { troops: 301 });
      setWord(st, NA + 380, 300);
    });
    expect(b.said).toEqual([]);
  });

  it('the rout when the defender retreated: below 40, or 90 for a dragon attacker (FAC: stored 40); never a dragon', () => {
    // Draw 18 is the defender's hit in round 2 (made heavy by 0); draw 19 the rout.
    const run = (d: number, defType = 0, attType = 0) => {
      const rnd = Array(20).fill(0.5);
      rnd[18] = 0;
      rnd[19] = d;
      const su = go({ rnd, retreated: [1, 0] }, (st) => duel(st, { type: defType }, { type: attType }));
      // What follows the 20th draw: a removal (the rout) or not.
      const i20 = su.ev.reduce((acc: number[], e, k) => (e[0] === 'rnd' ? [...acc, k] : acc), [])[19]!;
      const routed = su.ev.slice(i20 + 1).find((e) => e[0] !== 'write')?.[0] === 'remove';
      return { said: routed ? ['UNIT ROUTED!!'] : [], first: su.said[0] };
    };
    expect(run(drawFor(39))).toEqual({ said: ['UNIT ROUTED!!'], first: 'UNIT ROUTED!!' });
    expect(run(drawFor(40)).said).toEqual([]);
    // No Applesoft draw stores 40 with JavaScript's 100 × RND below 40: the FAC case is above.
    expect(edge(40, 'below')).toBeUndefined();
    expect(run(drawFor(89), 5).said).toEqual(['UNIT ROUTED!!']);
    expect(run(drawFor(90), 5).said).toEqual([]);
    const dragon = run(drawFor(0), 0, 5);
    expect(dragon.said).toEqual([]);
  });

  it('eliminated and routed: removed twice, the message twice', () => {
    const rnd = Array(20).fill(0.5);
    rnd[18] = 0;
    rnd[19] = drawFor(10);
    const su = go({ rnd, retreated: [1, 0], screen: true }, (st) => {
      duel(st);
      setWord(st, NA + 380, 100);
    });
    expect(su.said).toEqual(['UNIT ELIMINATED!!', 'UNIT ELIMINATED!!']);
    expect(of(su, 'remove')).toEqual([['remove', 0, 0], ['remove', 0, 0]]);
    const cs = su.log.filter((c) => c[0] === 'map.changedSquare' && c.length > 1);
    expect(cs).toEqual([['map.changedSquare', 8, 2], ['map.changedSquare', 255, 255]]);
    const i = su.log.findIndex((c) => c[0] === 'print' && c[1] === 'UNIT ELIMINATED!!');
    expect(su.log.slice(i - 2, i + 1)).toEqual([['vtab', 24], ['htab', 1], ['print', 'UNIT ELIMINATED!!']]);
  });

  it('with a screen: the attacker\'s name and ATTACKS, the target\'s and HIT, the short pause, the two squares', () => {
    const su = go({ screen: true }, (st) => duel(st, { race: 22 }, { race: 22 }));
    const i = su.log.findIndex((c) => c[0] === 'print' && c[1] === ' ATTACKS ');
    const start = su.log.slice(0, i).map((c) => c[0] === 'call' && c[1] === 3549).lastIndexOf(true);
    const w = (k: number) => [['poke', 0, k], ['poke', 44, 83], ['poke', 45, 222], ['call', 3537]];
    const flash = (x: number, y: number) => [['poke', 8, x], ['poke', 9, y], ['call', 3492], ['delay', 200], ['poke', 8, x], ['poke', 9, y], ['call', 3492]];
    expect(su.log.slice(start, start + 44)).toEqual([
      ['call', 3549], ['vtab', 21], ['htab', 1], ...w(20), ['print', ' '], ['print', 'INF'], ...flash(7, 1), ['print', ' ATTACKS '], ['cr'],
      ['vtab', 23], ['htab', 1], ...w(20), ['print', ' '], ['print', 'INF'], ...flash(9, 2), ['print', ' HIT'], ['cr'],
      ['mark', 0x74dd], ['normal'], ['delay', 1000 + 1500],
      ['poke', 8, 7], ['poke', 9, 1], ['call', 3531], ['poke', 8, 9], ['poke', 9, 2], ['call', 3531],
    ]);
    // The flashes: the attacker's icon and the target's, each up one and back.
    expect(su.writes.filter(([a]) => a === entry(1, 0) + 2).map(([, v]) => v).slice(0, 3)).toEqual([30, 31, 30]);
  });
});

describe.skipIf(needsDisks)('I: more of the rounds', () => {
  it('straight back the other way (lastDir + 4): after SE, NW is not tried', () => {
    // Whitestone's defender walks to (2, 5); retreating to (0, 8) with speed 1 it heads SW with
    // SW, W, S and NW walled and steps SE (a retry) to (3, 6); heading SW again, NW (its old
    // square) is straight back.
    const su = go({}, (st) => {
      duel(st);
      st.poke(NA + 500, 3 + 18);
      walls(st, [[2, 5], [3, 6], [12, 2]]);
    });
    expect(places(su)[0]).toEqual([1, 0, 2, 5]);
    const m = moves(su).filter((e) => e[0] === 1);
    expect(m[0]).toEqual([1, 0, 3]);
    // In round 0 nothing more: the second move comes after round 0's attacks.
    const second = su.ev.filter((e) => e[0] === 'move' && e[1] === 1)[1]!;
    expect(su.ev.indexOf(second)).toBeGreaterThan(at(su, (e) => e[0] === 'search'));
  });

  it('a step to the goal itself, then distance 0: the square is redrawn; nothing past column 19 is tried', () => {
    // The Highlord's defender walks to (18, 4); retreating with speed 1 to (19, 4) (row 1).
    const one = go({ atk: 1, screen: true }, (st) => {
      unit(st, 10, { type: 0, owner: 0 });
      unit(st, 20, { type: 0, owner: 1 });
      figures(st, [10], [20]);
      st.poke(NA + 500, 3 + 9);
      walls(st, [[18, 4], [19, 4], [7, 2]]);
    });
    expect(places(one)[0]).toEqual([0, 0, 18, 4]);
    expect(moves(one)[0]).toEqual([0, 0, 2]);
    const triple = (su: Setup, x: number, y: number) =>
      su.log.filter((c, k) => c[0] === 'call' && c[1] === 3531 && su.log[k - 1]?.[2] === y && su.log[k - 2]?.[2] === x && su.log[k - 2]?.[1] === 8).length;
    expect(triple(one, 19, 4)).toBe(1);
    // Row 0, goal (19, 1): from (19, 4) N is walled, and NE and E are past column 19.
    const zero = go({ atk: 1 }, (st) => {
      unit(st, 10, { type: 0, owner: 0 });
      unit(st, 20, { type: 0, owner: 1 });
      figures(st, [10], [20]);
      st.poke(NA + 500, 3);
      walls(st, [[18, 4], [19, 4], [7, 2]]);
    });
    expect(moves(zero)[0]).toEqual([0, 0, 2]);
    expect(zero.ev.filter((e) => (e[0] === 'list' || e[0] === 'tile') && ((e[1] as number) > 19 || (e[2] as number) > 9))).toEqual([]);
  });

  it('nothing below row 9 is listed when placing', () => {
    // 17 defenders (skip 58): figure 2 tries (7, 9), walled; (7, 8) holds figure 1, (8, 8) and
    // (8, 9) are walled, so SE (8, 10) is past the map and skipped.
    const us = Array.from({ length: 17 }, (_, i) => 30 + i);
    const su = go({}, (st) => {
      for (const u of us) unit(st, u, { type: 0, owner: 1 });
      unit(st, 20, { type: 0, owner: 0 });
      figures(st, us, [20]);
      setTerrain(st, 7, 9, 7);
      setTerrain(st, 8, 8, 7);
      setTerrain(st, 8, 9, 7);
    });
    expect(places(su).slice(0, 2)).toEqual([[1, 0, 7, 7], [1, 1, 7, 8]]);
    expect(places(su)[2]).toEqual([1, 2, 6, 9]);
    expect(su.ev.filter((e) => (e[0] === 'list' || e[0] === 'tile') && ((e[2] as number) > 9 || (e[1] as number) > 19))).toEqual([]);
  });

  it('a retreat in round 3 heads for the side\'s own edge: west for Whitestone', () => {
    const su = go({ atk: 1, retreated: [0, 1] }, (st) => {
      unit(st, 10, { type: 0, owner: 0 });
      unit(st, 20, { type: 0, owner: 1 });
      figures(st, [10], [20]);
    });
    const w = at(su, (e) => e[0] === 'write' && e[1] === NA + 530 && e[2] === 12);
    expect(w).toBeGreaterThan(0);
    const after = su.ev.slice(w).filter((e) => e[0] === 'move' && e[1] === 1).map((e) => e[3]);
    expect(after.length).toBeGreaterThan(0);
    for (const d of after) expect([5, 6, 7]).toContain(d);
  });

  it('the Highlord\'s figure at column 3 is near the enemy\'s edge: its goal is the nearest enemy', () => {
    // The attacker (row 2, goal (0, 8)) walks SW and W from (12, 2), past the holding defender
    // at (7, 1), to (3, 7) by round 3; there it searches and heads NE for (7, 1).
    const su = go({ rnd: [0.5, 0.9] }, (st) => duel(st));
    expect(moves(su)).toEqual([
      [0, 0, 5], [0, 0, 6], [0, 0, 5],
      [0, 0, 6], [0, 0, 5], [0, 0, 6],
      [0, 0, 5], [0, 0, 6], [0, 0, 5],
      [0, 0, 1], [0, 0, 1], [0, 0, 1],
    ]);
    expect(of(su, 'search').filter((e) => e[9] === 8)).toEqual([['search', 0, 0, 1, 3, 7, 99, 0, 128, 8, 5, 0]]);
  });

  it('with a screen: the move\'s pokes give the old square; each hold and attack redraws its squares', () => {
    const su = go({ screen: true }, (st) => duel(st));
    const i = su.log.findIndex((c) => c[0] === 'map.movedUnit');
    expect(su.log.slice(i - 6, i + 1)).toEqual([['poke', 8, 12], ['poke', 9, 2], ['poke', 235, 0], ['poke', 804, 1], ['poke', 800, 0], ['poke', 799, 6], ['map.movedUnit', 12, 2]]);
    const triple = (x: number, y: number) =>
      su.log.filter((c, k) => c[0] === 'call' && c[1] === 3531 && su.log[k - 1]?.[2] === y && su.log[k - 2]?.[2] === x && su.log[k - 2]?.[1] === 8).length;
    // (8, 2): the hold in rounds 1–3 and both attacks of each of those rounds.
    expect(triple(8, 2)).toBe(9);
    expect(triple(9, 2)).toBe(3);
    expect(su.log.filter((c) => c[0] === 'call' && c[1] === 3531)).toHaveLength(22);
  });
});

describe.skipIf(needsDisks)('I: more of the placing and the names', () => {
  it('a square listing two units is not taken (only n = 1 is)', () => {
    const su = go({}, (st) => {
      duel(st);
      for (const k of [5, 6]) {
        st.poke(entry(1, k), 7);
        st.poke(entry(1, k) + 1, 1);
      }
    });
    expect(places(su)[0]).toEqual([1, 0, 7, 1]);
  });

  it('Whitestone\'s walk ends at (0, 5) and jumps to (7, INT(2 + 6 × RND))', () => {
    const su = go({ rnd: [0.5, 0.5, 0.4] }, (st) => {
      duel(st);
      walls(st, [[7, 4], [12, 2]]);
    });
    expect(places(su)[0]).toEqual([1, 0, 7, 4]);
    const rnds = su.ev.reduce((acc: number[], e, k) => (e[0] === 'rnd' ? [...acc, k] : acc), []);
    expect(su.ev.slice(rnds[2]! + 1).find((e) => e[0] === 'list')).toEqual(['list', 7, 4]);
  });

  it('gnome 2 with a marked figure holding an item: FAILED at column 8', () => {
    const su = go({ screen: true, gnome: 2 }, (st) => {
      duel(st, { item: 2 });
      st.poke(NA + 500, 15);
    });
    const i = su.log.findIndex((c) => c[0] === 'inverse');
    expect(su.log.slice(i, i + 6)).toEqual([['inverse'], ['call', 3549], ['vtab', 22], ['htab', 8], ['print', 'GNOME TECHNOLOGY '], ['print', 'FAILED!!']]);
  });

  it('the name\'s fields: nation (a3 mod 128) mod 32, race a4 mod 32, ordinal a5 mod 10, label empty above 9', () => {
    const su = go({ screen: true }, (st) => {
      duel(st, { nation: 128 + 32 + 5, race: 32 + 2, ordinal: 30 + 4, type: 10 });
      st.poke(NA + 500, 15);
    });
    const start = su.log.findIndex((c) => c[0] === 'htab' && c[1] === 1);
    const end = su.log.findIndex((c, k) => k > start && c[0] === 'poke' && c[1] === 8);
    const w = (k: number) => [['poke', 0, k], ['poke', 44, 83], ['poke', 45, 222], ['call', 3537]];
    expect(su.log.slice(start + 1, end)).toEqual([...w(82), ['print', ' '], ...w(24), ['print', ' '], ...w(32), ['print', ' '], ['print', '']]);
  });
});

describe.skipIf(needsDisks)('I: carried values and comparison mode', () => {
  it('the names in the battle carry the ordinal of the last message\'s unit', () => {
    const su = go({ screen: true }, (st) => {
      // Figure 1 of the defenders (unit 11, ordinal 3) is marked; units 10 and 20 fight.
      unit(st, 10, { type: 0, owner: 1, race: 22 });
      unit(st, 11, { type: 0, owner: 1, race: 22, ordinal: 3 });
      unit(st, 20, { type: 0, owner: 0, race: 22, ordinal: 6 });
      figures(st, [10, 11], [20]);
      st.poke(NA + 501, 15);
    });
    const i = su.log.findIndex((c) => c[0] === 'print' && c[1] === ' ATTACKS ');
    expect(i).toBeGreaterThan(0);
    const words = su.log.slice(0, i).filter((c) => c[0] === 'poke' && c[1] === 0).map((c) => c[2]);
    // The orb's name (ordinal 3), then the first attacker's (still 3, not its own 6).
    expect(words.slice(-1)).toEqual([23]);
    expect(words).not.toContain(26);
  });

  it('calls no rndKey and no rndPoll, and draws the same', () => {
    const a = go({}, (st) => duel(st));
    const su = setup({}, (st) => duel(st));
    const keyed = vi.fn();
    const polled = vi.fn();
    su.ctx.rndKey = keyed;
    su.ctx.rndPoll = polled;
    const r = runModule(battleDisplay, su.ctx, [65, ...KEYS]);
    expect(keyed).not.toHaveBeenCalled();
    expect(polled).not.toHaveBeenCalled();
    expect(su.draws()).toBe(a.draws());
    expect(r.next).toBe(6);
  });
});

// ---- The losses and the end -----------------------------------------------------------------

describe('I: the losses screens (step 10) and the end (step 11)', () => {
  it('the screens: the frame, the heading, each entry, the prompt, the wait; then home and CALL 3528', () => {
    const su = go({ screen: true }, (st) => {
      duel(st, {}, {});
      unit(st, 40, { type: 1, owner: 1, troops: 50, race: 22 });
      unit(st, 41, { type: 0, owner: 0, troops: 0, race: 22 });
      unit(st, 42, { type: 0, owner: 0, troops: 7, race: 22 });
      figures(st, [10], [20], [[40], [41, 42]]);
      setWord(st, NA + 320, 0);
      setWord(st, NA + 380, 0x0102);
      setWord(st, NA + 382, 300);
    });
    const i = su.log.findIndex((c) => c[0] === 'boxAt');
    const w = (k: number) => [['poke', 0, k], ['poke', 44, 83], ['poke', 45, 222], ['call', 3537]];
    expect(su.log.slice(i - 2)).toEqual([
      ['home'], ['call', 3528], ['boxAt', 0, 0, 39, 23],
      ['vtab', 3], ['htab', 3], ['inverse'], ...w(1), ['print', ' COMBAT UNITS:'], ['cr'], ['normal'],
      ['vtab', 5], ['htab', 3], ...w(20), ['print', ' '], ['print', 'CAV'], ['print', ' '], ['print', 'NO LOSSES'],
      ['vtab', 22], ['htab', 3], ['print', 'PRESS <SPACE> TO CONTINUE'], ['cr'],
      ['home'], ['call', 3528], ['boxAt', 0, 0, 39, 23],
      ['vtab', 3], ['htab', 3], ['inverse'], ...w(0), ['print', ' COMBAT UNITS:'], ['cr'], ['normal'],
      ['vtab', 5], ['htab', 3], ...w(20), ['print', ' '], ['print', 'INF'], ['print', ' '], ['inverse'], ['print', 'ELIM'], ['normal'],
      ['vtab', 6], ['htab', 3], ...w(20), ['print', ' '], ['print', 'INF'], ['print', ' '], ['print', 'LOST '], ['num', 300], ['print', '  '],
      ['vtab', 22], ['htab', 3], ['print', 'PRESS <SPACE> TO CONTINUE'], ['cr'],
      ['home'], ['call', 3528], ['boxAt', 0, 0, 39, 23],
      ['poke', 9, 6], ['home'], ['call', 3528],
    ]);
    expect(su.r.next).toBe(6);
    expect(su.real!.ram[9]).toBe(6);
  });

  it('any other key: the same wait again, nothing drawn or written', () => {
    const su = setup({}, (st) => duel(st));
    const r = runModule(battleDisplay, su.ctx, [65, 13, 97]);
    expect(r.waits).toHaveLength(4);
    expect(r.waits.every((w) => JSON.stringify(w) === JSON.stringify({ kind: 'space', screen: 'defender losses' }))).toBe(true);
    expect(new Set(r.waits).size).toBe(4);
    const n = su.draws();
    const w = su.writes.length;
    const again = setup({}, (st) => duel(st));
    runModule(battleDisplay, again.ctx, []);
    expect(again.draws()).toBe(n);
    expect(again.writes.length).toBe(w);
  });

  it('17 defenders: two screens, the heading again after entry 15, entry 16 on row 5', () => {
    const list = Array.from({ length: 17 }, (_, k) => 40 + k);
    const su = go({ screen: true }, (st) => {
      duel(st);
      for (const u of list) unit(st, u, { type: 0, owner: 1 });
      figures(st, [10], [20], [list, [20]]);
    });
    expect(su.r.waits.map((w) => (w as KeyWait & { screen: string }).screen)).toEqual(['defender losses', 'defender losses', 'attacker losses']);
    const vt = su.log.filter((c) => c[0] === 'vtab').map((c) => c[1]);
    const from = vt.indexOf(3);
    expect(vt.slice(from, from + 21)).toEqual([3, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 22, 3, 5, 22]);
    // Exactly 16: one screen.
    const s16 = go({ screen: true }, (st) => {
      duel(st);
      figures(st, [10], [20], [list.slice(0, 16), [20]]);
    });
    expect(s16.r.waits).toHaveLength(2);
    // The heading once for each side: none again after entry 15 with exactly 16.
    expect(s16.log.filter((c) => c[0] === 'vtab' && c[1] === 3)).toHaveLength(2);
  });

  it('headless: each clear frame is $FCA7 = 39 (step 10\'s, after each wait)', () => {
    const su = go({}, (st) => duel(st));
    expect(wrote(su, 0xfca7)).toEqual([39, 39, 39]);
    expect(su.r.next).toBe(6);
  });

  it('ATTACK AGAIN when UN+5 is not 0: the frame, the say, the text, the short pause', () => {
    const su = go({ screen: true, again: 1 }, (st) => duel(st));
    expect(su.said.at(-1)).toBe('ATTACKING FORCES MAY ATTACK AGAIN!!');
    const i = su.log.findIndex((c) => c[0] === 'poke' && c[1] === 9 && c[2] === 6);
    expect(su.log.slice(i)).toEqual([
      ['poke', 9, 6], ['home'], ['call', 3528], ['boxAt', 0, 0, 39, 23],
      ['vtab', 12], ['htab', 3], ['inverse'], ['print', 'ATTACKING FORCES MAY ATTACK AGAIN!!'], ['cr'],
      ['mark', 0x74dd], ['normal'], ['delay', 2500],
      ['home'], ['call', 3528],
    ]);
    expect(wrote(go({ again: 1 }, (st) => duel(st)), 0xfca7)).toEqual([39, 39, 39, 39]);
  });
});

// ---- The distance and the heading ------------------------------------------------------------

describe('I: the distance and the heading', () => {
  it('the plain rule', () => {
    expect(headingOf(5, 5, 5, 0, false)).toEqual({ dist: 5, heading: 1 });
    expect(headingOf(5, 5, 5, 9, false)).toEqual({ dist: 4, heading: 5 });
    expect(headingOf(5, 5, 9, 6, false)).toEqual({ dist: 4, heading: 3 });
    expect(headingOf(5, 5, 1, 6, false)).toEqual({ dist: 4, heading: 7 });
    expect(headingOf(5, 5, 7, 4, false)).toEqual({ dist: 2, heading: 2 });
    expect(headingOf(5, 5, 7, 6, false)).toEqual({ dist: 2, heading: 4 });
    expect(headingOf(5, 5, 3, 4, false)).toEqual({ dist: 2, heading: 8 });
    expect(headingOf(5, 5, 3, 6, false)).toEqual({ dist: 2, heading: 6 });
    expect(headingOf(5, 5, 5, 5, false)).toEqual({ dist: 0, heading: 8 });
    // Boundaries: ady = 2 × adx is a diagonal, adx = 2 × ady too.
    expect(headingOf(5, 5, 6, 7, false).heading).toBe(4);
    expect(headingOf(5, 5, 6, 8, false).heading).toBe(5);
    expect(headingOf(5, 5, 9, 7, false).heading).toBe(4);
    expect(headingOf(5, 5, 10, 7, false).heading).toBe(3);
    expect(headingOf(5, 5, 4, 3, false).heading).toBe(8);
    // dist: the larger, adx when equal.
    expect(headingOf(0, 0, 3, 7, false).dist).toBe(7);
  });

  it('the step rule at distance 1: straight N/S or E/W by adx or ady 0', () => {
    expect(headingOf(5, 5, 5, 4, true)).toEqual({ dist: 1, heading: 1 });
    expect(headingOf(5, 5, 5, 6, true)).toEqual({ dist: 1, heading: 5 });
    expect(headingOf(5, 5, 6, 5, true)).toEqual({ dist: 1, heading: 3 });
    expect(headingOf(5, 5, 4, 5, true)).toEqual({ dist: 1, heading: 7 });
    expect(headingOf(5, 5, 6, 6, true)).toEqual({ dist: 1, heading: 4 });
    expect(headingOf(5, 5, 4, 4, true)).toEqual({ dist: 1, heading: 8 });
    expect(headingOf(5, 5, 5, 3, true)).toEqual({ dist: 2, heading: 1 });
  });
});

// ---- Headless against a screen, the stray reads, the write set -------------------------------

describe.skipIf(needsDisks)('I: headless against a screen, the stray reads, what I writes', () => {
  const battle = (st: StateBlock) => {
    for (let i = 0; i < 6; i++) unit(st, 30 + i, { type: i % 3, owner: 1, race: i, troops: 50 + i });
    for (let i = 0; i < 5; i++) unit(st, 50 + i, { type: (i * 2) % 6, owner: 0, race: 8 + i, troops: 40 + i });
    figures(st, [30, 31, 32, 33, 34, 35], [50, 51, 52, 53, 54]);
    for (let i = 0; i < 6; i++) setWord(st, NA + 320 + 2 * i, 45);
    for (let i = 0; i < 5; i++) setWord(st, NA + 380 + 2 * i, 52);
    st.poke(NA + 45, 5);
    setTerrain(st, 9, 4, 2);
    setTerrain(st, 10, 6, 7);
  };

  it('the same draws, waits, says and state with and without a screen (but the flashes and $FCA7)', () => {
    for (const retreated of [[0, 0], [1, 0], [1, 1]] as [number, number][]) {
      const a = go({ retreated, rest: 0.37 }, battle);
      const b = go({ retreated, rest: 0.37, screen: true }, battle);
      expect(b.drawn).toEqual(a.drawn);
      expect(b.r.waits).toEqual(a.r.waits);
      expect(b.said).toEqual(a.said);
      expect(b.r.next).toBe(a.r.next);
      const strip = (su: Setup) => su.ev.filter((e) => e[0] !== 'scr' && e[0] !== 'delay' && e[0] !== 'write');
      expect(strip(b)).toEqual(strip(a));
      // The writes: the same, but the flashes' pairs (with a screen) and the boxes' $FCA7.
      const flashFree = (su: Setup) => {
        const out: [number, number][] = [];
        const ws = su.writes.filter(([x]) => x !== 0xfca7);
        for (let k = 0; k < ws.length; k++) {
          const [x, v] = ws[k]!;
          if (su.ctx.screen && x >= SLOT && x <= 0xedf7 && (x - SLOT) % 4 === 2 && ws[k + 1]?.[0] === x && ws[k + 1]?.[1] === (v + 255) % 256) {
            k++;
            continue;
          }
          out.push([x, v]);
        }
        return out;
      };
      expect(flashFree(b)).toEqual(flashFree(a));
      for (let addr = 0xd000; addr <= 0xffff; addr++) if (addr !== 0xfca7) expect(b.state.peek(addr)).toBe(a.state.peek(addr));
    }
  });

  it('the stray reads: the same run with strayRead, which is never called', () => {
    const read = vi.fn(() => 0x5a);
    const a = go({ rest: 0.37 }, battle);
    const b = go({ rest: 0.37, strayRead: read }, battle);
    expect(read).not.toHaveBeenCalled();
    expect(b.drawn).toEqual(a.drawn);
    expect(b.writes).toEqual(a.writes);
    expect(b.said).toEqual(a.said);
  });

  it('writes only the battle map, the slot entries, the order bytes, UN+0 and $FCA7', () => {
    for (const screen of [false, true]) {
      const su = go({ rest: 0.37, screen, retreated: [1, 1] }, battle);
      const bad = su.writes.filter(
        ([a]) =>
          !(a >= NA && a < NA + 200) &&
          !(a >= SLOT && a <= 0xedf7) &&
          !(a >= NA + 500 && a < NA + 560) &&
          a !== UN &&
          a !== 0xfca7,
      );
      expect(bad).toEqual([]);
      // The order bytes written are only the figures': NA+500 … +505 and NA+530 … +534.
      const orders = new Set(su.writes.filter(([a]) => a >= NA + 500 && a < NA + 560).map(([a]) => a - NA - 500));
      for (const k of orders) expect(k < 6 || (k >= 30 && k < 35)).toBe(true);
    }
  });

  it('headless: no main memory, and every clear frame is a write of 39', () => {
    const su = go({ rest: 0.37 }, battle);
    expect(su.ctx.screen).toBeUndefined();
    expect(wrote(su, 0xfca7).every((v) => v === 39)).toBe(true);
  });
});

// ---- The FAC formulas --------------------------------------------------------------------------

describe('I: the FAC formulas', () => {
  it('100 × RND, stored', () => {
    expect(hundred(3951369912 / 2 ** 32)).toBe(92);
    expect(hundred(3865470567 / 2 ** 32)).toBe(90);
  });
  it('the hit\'s limit: 2 + r × (2 + 2 × defRetreated), stored', () => {
    expect(hitLimit(2 ** -33, 0)).toBe(2);
    expect(hitLimit(2 ** -34, 1)).toBe(2);
    expect(hitLimit(0.25, 1)).toBe(3);
  });
});
