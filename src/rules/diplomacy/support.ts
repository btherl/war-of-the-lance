// The shared set-up of module E's tests (docs/rules/diplomacy.md): its file's DATA, the state
// builders, the logged screen, the scenes' setup and run, and the screens' expected calls. The
// tests are in diplomacy.test.ts (Parts 1 to 14, the headless runs and the write sets) and
// deploy.test.ts (Parts 15 to 18: a nation joins, and DEPLOY).

import { afterEach, vi } from 'vitest';
import type { FileSource, KeyWait, MapTablesApi, ScreenApi, SearchHit, SearchParams } from '../../engine/api';
import { fac } from '../../engine/applesoft/fac';
import {
  COUNTRY_DATA, COUNTRY_INDEX, MAP, MG, RX, SL, StateBlock, TU, UD, UN, WL2_WORDS,
} from '../../engine/state/block';
import { mapRoutines } from '../map/routines';
import { runModule, testContext } from '../testing/context';
import { diplomacyPhase } from './diplomacy';

export type Call = unknown[];

export const ORIGINAL = { ...mapRoutines };

afterEach(() => {
  vi.restoreAllMocks();
});

export const SP = 32;
export const LEFT = 8;
export const RIGHT = 21;
export const DOWN = 10;
export const UP = 11;
export const KEY_I = 73;
export const KEY_J = 74;
export const KEY_K = 75;
export const KEY_M = 77;
export const KEY_A = 65;

// ---- E's file: its DATA in the compiled layout ---------------------------------------------------

/** The capitals, items 0–49 (the doc's table). */
export const CAPITALS = [
  39, 30, 21, 27, 56, 26, 3, 24, 18, 17, 26, 23, 47, 18, 44, 26, 65, 15, 30, 24, 58, 17, 66, 10, 41, 21, 46, 6,
  13, 19, 25, 12, 23, 34, 39, 24, 48, 38, 27, 20, 25, 43, 24, 38, 34, 17, 28, 16, 41, 27,
];
/** The labels told apart, so each menu's item numbers show. */
export const L = Array.from({ length: 14 }, (_, i) => `T${i}`);
export const E_ITEMS = [...CAPITALS.map(String), ...L, 'L', 'M', 'H', ''];

export function eFile(items: string[]): Uint8Array {
  const text = items.join(',');
  const f = new Uint8Array(0x40 + text.length + 1 + 16);
  const ptr = 0x4000 + 0x40;
  f[0x15] = ptr & 0xff;
  f[0x16] = ptr >> 8;
  for (let i = 0; i < text.length; i++) f[0x40 + i] = text.charCodeAt(i) | 0x80;
  return f;
}
export const E_FILE = eFile(E_ITEMS);

export const capital = (n: number): [number, number] => [CAPITALS[2 * n]!, CAPITALS[2 * n + 1]!];

// ---- The tables ---------------------------------------------------------------------------------

export function tables(): MapTablesApi {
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

// ---- The state ----------------------------------------------------------------------------------

export const arr = (k: number, u: number) => MG + 255 * k + u;
export const entryOf = (side: number, slot: number) => UD + 4 * (slot + 180 * side);
export const setStatus = (st: StateBlock, n: number, status: number, low = 7) => st.poke(TU + 607 + n, 50 * status + low);
export const statusOf = (st: StateBlock, n: number) => Math.floor(st.peek(TU + 607 + n) / 50);
export const setAllegiance = (st: StateBlock, n: number, a: number) => st.poke(TU + 582 + n, a);
export const allegianceOf = (st: StateBlock, n: number) => st.peek(TU + 582 + n);
/** A neutral nation, its low part and allegiance. */
export function neutral(st: StateBlock, n: number, a = 100, low = 40): void {
  setStatus(st, n, 2, low);
  setAllegiance(st, n, a);
}
/** Diplomat i: its rating, its tens (2 or 3 active) and its mission. */
export function diplomatAt(st: StateBlock, i: number, rating: number, mission: number, tens = 2): void {
  st.poke(TU + 458 + i, 10 * tens + rating);
  st.poke(TU + 334 + i, mission);
}
/** The terrain under (x, y): tile code c there (the occupied flag kept), and TU+94+c = terrain. */
export function terrainAt(st: StateBlock, x: number, y: number, terrain: number, code = 30 + (terrain % 60)): void {
  st.poke(MAP + 70 * y + x, (st.peek(MAP + 70 * y + x) & 0x80) | code);
  st.poke(TU + 94 + code, terrain);
}

/** The run-length country data of column x: [code, rows] runs, ended by code 31. */
let countryNext = 10;
export function countryColumn(st: StateBlock, x: number, runs: [number, number][]): void {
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
  countryNext += 10;
}
/** Nation n's country over columns x0..x1, rows y0..y1 (none elsewhere in those columns). */
export function country(st: StateBlock, n: number, x0: number, x1: number, y0: number, y1: number): void {
  for (let x = x0; x <= x1; x++) countryColumn(st, x, [[27, y0], [n, y1 - y0 + 1]]);
}

export interface UnitFields {
  troops?: number;
  item?: number;
  quality?: number;
  nation?: number;
  race?: number;
  ordinal?: number;
  type?: number;
  owner?: number;
  slot?: number;
  icon?: number;
  at?: [number, number];
}

export function unit(st: StateBlock, u: number, f: UnitFields): void {
  const troops = f.troops ?? 50;
  st.poke(arr(0, u), troops % 256);
  st.poke(arr(1, u), (f.item ?? 0) + 15 * (f.quality ?? 0) + 128 * Math.floor(troops / 256));
  st.poke(arr(3, u), f.nation ?? 27);
  st.poke(arr(4, u), f.race ?? 30);
  st.poke(arr(5, u), f.ordinal ?? 0);
  const owner = f.owner ?? 2;
  st.poke(arr(6, u), 3 * (f.type ?? 0) + owner);
  st.poke(arr(7, u), f.slot ?? 255);
  st.poke(arr(9, u), f.icon ?? 5);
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

export function writeWords(st: StateBlock): void {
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

export const DX = [0, 1, 1, 1, 0, -1, -1, -1];
export const DY = [-1, -1, 0, 1, 1, 1, 0, -1];

export interface StateOpts {
  turn?: number;
  side?: number;
  /** The mover's computer flag. */
  computer?: boolean;
  /** UN+20 and UN+21 set apart. */
  hl?: number;
  ws?: number;
  delay?: number;
  level?: number;
  modifier?: number;
  initiative?: number;
}

export function baseState(o: StateOpts): StateBlock {
  countryNext = 10;
  const st = new StateBlock();
  const side = o.side ?? 0;
  st.poke(TU, o.turn ?? 8);
  st.poke(TU + 1, side);
  if (o.computer) st.poke(UN + 20 + side, 1);
  if (o.hl !== undefined) st.poke(UN + 20, o.hl);
  if (o.ws !== undefined) st.poke(UN + 21, o.ws);
  st.poke(UN + 23, o.initiative ?? 0);
  st.poke(UN + 27, o.level ?? 3);
  st.poke(UN + 28, o.modifier ?? 0);
  st.poke(UN + 30, o.delay ?? 2);
  // Every nation conquered by the Highlord: no ally, no neutral, no diplomat of the Highlord.
  for (let n = 0; n < 25; n++) {
    setStatus(st, n, 4);
    setAllegiance(st, n, 100);
  }
  for (let i = 0; i < 50; i++) st.poke(TU + 334 + i, 30);
  for (let i = 0; i < 50; i++) st.poke(RX + i, 255);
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
  // Every square of no country (column offset 0: code 31 at once).
  st.poke(COUNTRY_DATA, 31);
  st.poke(COUNTRY_DATA + 255, 31);
  st.poke(TU + 330, 3);
  st.poke(TU + 331, 3);
  st.poke(TU + 332, 5);
  st.poke(TU + 333, 5);
  writeWords(st);
  return st;
}

// ---- RND values ---------------------------------------------------------------------------------

export function rep(x: number): number {
  if (x === 0) return 0;
  const ulp = 2 ** (Math.floor(Math.log2(x)) - 31);
  return Math.round(x / ulp) * ulp;
}
/** An RND value whose 100 × RND is about p (+0.25, clear of whole numbers). */
export const R = (p: number) => rep((p + 0.25) / 100);
/** An RND value whose stored m × RND is exactly p. */
export function exact(p: number, m = 100): number {
  const v0 = rep(p / m);
  const ulp = 2 ** (Math.floor(Math.log2(v0)) - 31);
  for (let k = 0; k <= 64; k++) {
    for (const v of [v0 + k * ulp, v0 - k * ulp]) if (fac(v).mul(m).st() === p) return v;
  }
  throw new Error(`no exact ${p}`);
}

// ---- Setting up a start of E --------------------------------------------------------------------

export interface SetupOpts extends StateOpts {
  screen?: boolean;
  rnd?: number[];
  fill?: number;
  /** Polls drawn as in the classic game (else recorded, as comparison mode's rndPoll). */
  pollsDraw?: boolean;
  keyed?: boolean;
  /** The search's hits, by its parameters. */
  search?: (p: SearchParams) => SearchHit[];
  fixes?: Record<string, boolean>;
  originalBugs?: boolean;
  /** Draws by the kind of the last rndKey call (comparison mode), before `rnd` and `fill`. */
  byKey?: Record<string, number[]>;
}

export function logged(screen: ScreenApi, log: Call[]): ScreenApi {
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

export function setup(o: SetupOpts = {}, prep?: (st: StateBlock) => void) {
  const state = baseState(o);
  prep?.(state);
  const log: Call[] = [];
  const ev: Call[] = [];
  const { ctx, draws } = testContext({
    state,
    screen: o.screen ?? false,
    seed: 4,
    ...(o.fixes ? { fixes: o.fixes } : {}),
    ...(o.originalBugs ? { originalBugs: true } : {}),
  });
  ctx.tables = tables();
  let real: ScreenApi | undefined;
  if (ctx.screen) {
    real = ctx.screen;
    ctx.screen = logged(real, log);
  }
  ctx.files = ((name: string) => {
    ev.push(['files', name]);
    if (name !== 'E') throw new Error(`no ${name}`);
    return E_FILE;
  }) as FileSource;
  let kind = '';
  const queues = Object.fromEntries(Object.entries(o.byKey ?? {}).map(([k, v]) => [k, [...v]]));
  if (o.keyed || o.byKey) {
    ctx.rndKey = (...k) => {
      ev.push(['rndKey', ...k]);
      kind = String(k[3]);
    };
  }
  if (!o.pollsDraw) ctx.rndPoll = () => ev.push(['poll']);
  const script = [...(o.rnd ?? [])];
  const baseRnd = ctx.rnd;
  ctx.rnd = () => {
    baseRnd();
    const q = queues[kind];
    const v = q?.length ? q.shift()! : script.length ? script.shift()! : rep(o.fill ?? 0.995);
    ev.push(['rnd', v]);
    return v;
  };
  const searches: SearchParams[] = [];
  vi.spyOn(mapRoutines, 'searchUnits').mockImplementation((s, t, p) => {
    searches.push({ ...p });
    ev.push(['search', p.x, p.y, p.range]);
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
  vi.spyOn(mapRoutines, 'moveOneSquare').mockImplementation((s, t, side, slot, d) => {
    ev.push(['move', side, slot, d]);
    log.push(['moveOneSquare', side, slot, d]);
    return ORIGINAL.moveOneSquare(s, t, side, slot, d);
  });
  return { ctx, st: state, log, ev, draws, real, searches };
}
export type Setup = ReturnType<typeof setup>;

export function run(su: Setup, keys: number[] = []) {
  return runModule(diplomacyPhase, su.ctx, keys);
}
export const of = (su: Setup, k: string) => su.ev.filter((e) => e[0] === k);
export const json = (w: KeyWait[]) => JSON.parse(JSON.stringify(w)) as unknown[];
export const last = (w: KeyWait[]) => w[w.length - 1]!;
export const rnds = (su: Setup) => of(su, 'rnd').map((e) => e[1]);
export const keyed = (su: Setup) => su.ev.filter((e) => e[0] === 'rndKey' || e[0] === 'rnd' || e[0] === 'poll');
export const screenOnly = (log: Call[]) => log.filter((c) => c[0] !== 'placeUnit' && c[0] !== 'moveOneSquare');

/** Whether `seq` is in `log`, call after call. */
export function has(log: Call[], seq: Call[]): boolean {
  const a = JSON.stringify(log);
  const b = JSON.stringify(seq);
  return a.includes(b.slice(1, -1));
}
export function count(log: Call[], seq: Call[]): number {
  const a = JSON.stringify(log);
  const b = JSON.stringify(seq).slice(1, -1);
  return a.split(b).length - 1;
}

/** The state block's bytes changed by `f`, as addresses. */
export function changedBy(st: StateBlock, f: () => void): number[] {
  const before = st.bytes.slice();
  f();
  const changed: number[] = [];
  for (let i = 0; i < before.length; i++) if (before[i] !== st.bytes[i]) changed.push(0xd000 + i);
  return changed;
}
export const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

// ---- The screen's pieces, as calls --------------------------------------------------------------

export const word = (w: number): Call[] => [['poke', 0, w], ['poke', 44, 83], ['poke', 45, 222], ['call', 3537]];
export const nationName = (n: number): Call[] => [['poke', 0, n], ['poke', 44, 47], ['poke', 45, 229], ['call', 3537]];
export const blank = (r1: number, r2: number, c = 2): Call[] => {
  const out: Call[] = [];
  for (let r = r1; r <= r2; r++) out.push(['vtab', r], ['htab', c], ['print', ' '.repeat(37)]);
  return out;
};
export const inner: Call[] = [['poke', 32, 1], ['poke', 33, 39], ['poke', 34, 1], ['poke', 35, 23]];
export const whole: Call[] = [['poke', 32, 0], ['poke', 33, 40], ['poke', 34, 0], ['poke', 35, 24], ['home'], ['call', 3528]];
export const settings: Call[] = [['home'], ['call', 3528], ['poke', 3225, 0], ['poke', 801, 0], ['poke', 798, 0], ['poke', 837, 255], ['poke', 843, 255]];
export const centred = (x: number, y: number): Call[] => [['poke', 8, x], ['poke', 9, y], ['call', 3534]];
export const cursorAt = (x: number, y: number): Call[] => [['poke', 8, x], ['poke', 9, y], ['call', 3492]];
export const bottom = (terrain = 0, nation = 27): Call[] => [
  ['vtab', 24], ['htab', 1], ['print', ' '.repeat(37)], ['vtab', 24], ['htab', 1], ...word(terrain + 53), ['print', ' ('], ...nationName(nation), ['print', ')'],
];
export const cursorPrompt: Call[] = [...blank(21, 23, 1), ['inverse'], ['vtab', 22], ['htab', 1], ['print', 'MOVE CURSOR OR PRESS <SPACE> TO EXIT'], ['normal']];
export const listPrompt = (r: number): Call[] => [...blank(21, 23), ['inverse'], ['vtab', r], ['htab', 2], ['print', 'MOVE CURSOR OR PRESS <SPACE> TO EXIT'], ['normal']];
export const pauseOf = (d = 2): Call => ['delay', 5000 + 2000 * d, 'compiled'];
export const pleaseWait: Call[] = [
  ['home'], ['call', 3528], ['boxAt', 0, 0, 39, 23], ['boxAt', 7, 9, 30, 13], ['vtab', 12], ['htab', 10], ['print', 'PLEASE WAIT A MOMENT'], ['cr'],
  ...inner, ['poke', 792, 16], ['poke', 793, 15],
];
export const ending: Call[] = [['home'], ['call', 3528], ...whole, ['home'], ['call', 3528]];
export const statusHead: Call[] = [
  ['vtab', 2], ['htab', 2], ['print', 'COUNTRY   AG AL DR COUNTRY   AG AL DR'], ['cr'],
  ['boxAt', 0, 0, 39, 23], ['boxAt', 0, 2, 39, 15], ['boxAt', 19, 2, 39, 15], ...inner,
];
export const neutralLine = (j: number, n: number, ag: number, al: string, dr: number): Call[] => {
  const row = 4 + Math.floor(j / 2);
  const c = j % 2;
  return [['vtab', row], ['htab', 2 + 19 * c], ...nationName(n), ['vtab', row], ['htab', 13 + 19 * c], ['num', ag], ['print', '  '], ['print', al], ['print', ' '], ['num', dr], ['cr'], ['normal']];
};
export const playerItem = (i: number): Call[] => [['vtab', 20], ['htab', [2, 11, 17, 22][i]], ['print', L[i]], ['normal']];
export const diplomatItem = (i: number): Call[] => [['vtab', 22], ['htab', [2, 10, 19, 28, 32, 37][i]], ['print', L[4 + i]], ['normal']];
export const deployItem = (i: number): Call[] => [['vtab', 22], ['htab', 1 + 11 * i], ['print', L[12 + i]], ['normal']];
export const yesNo = (row: number, col: number, gap: number) => (i: number): Call[] => [['vtab', row], ['htab', col + gap * i], ...word(6 + i), ['normal']];
export const items = (n: number, chosen: number, item: (i: number) => Call[]): Call[] => {
  const c: Call[] = [];
  for (let i = 0; i < n; i++) {
    if (i === chosen) c.push(['inverse']);
    c.push(...item(i));
  }
  return c;
};
export const redraw = (item: (i: number) => Call[], old: number, nw: number): Call[] => [...item(old), ['inverse'], ...item(nw)];
export const panel = (side: number): Call[] => [...blank(18, 23), ['vtab', 18], ['htab', 2], ['inverse'], ...word(side), ['print', ' PLAYER'], ['cr'], ['normal']];

// ---- Waits ---------------------------------------------------------------------------------------

export const menuW = (title: string, selected: number) => ({ kind: 'menu', title, options: [], selected });
export const deployW = (selected: number, side: number) => ({ kind: 'menu', title: 'DEPLOY', options: [], selected, side });
export const cursorW = (x: number, y: number) => ({ kind: 'cursor', prompt: 'MOVE CURSOR', x, y });
export const unitCursorW = (x: number, y: number, side: number) => ({ kind: 'cursor', prompt: 'MOVE CURSOR', x, y, side });

/** PLAYER: EXIT from COUNTRY. */
export const PLAYER_EXIT = [RIGHT, RIGHT, RIGHT, SP];
/** DIPLOMATS: EXIT from COUNTRY. */
export const DIPLOMATS_EXIT = [RIGHT, RIGHT, RIGHT, RIGHT, SP];
/** PLAYER: ALLY, then YES. */
export const ALLY_YES = [RIGHT, SP, RIGHT, SP];
/** DEPLOY: EXIT. */
export const DEPLOY_EXIT = [RIGHT, SP];
