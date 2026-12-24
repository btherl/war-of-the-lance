// A test fixture for module D (docs/rules/movement.md): a state block with the game's MENU.DAT,
// word lists of its own, the direction table, a plain map with no countries, units placed where a
// test asks, and a context from the shared test context with its screen's calls logged (the map
// display's too), `say`, the draws and comparison mode's keys recorded. For the movement tests
// only.

import type { MapTablesApi, ModuleContext, ScreenApi } from '../../engine/api';
import type { FixSettings } from '../../engine/fixes';
import type { KeyWait } from '../../engine/rules/context';
import { MAP, MG, SL, StateBlock, TU, UD, UN } from '../../engine/state/block';
import { runModule, testContext } from '../testing/context';
import { movementPhase } from './phase';

export type Call = unknown[];

export const SP = 32;
export const LEFT = 8;
export const RIGHT = 21;
export const DOWN = 10;
export const UP = 11;
/** Direction keys: I N, O NE, K E, ',' SE, M S, N SW, J W, U NW. */
export const KEY = { N: 73, NE: 79, E: 75, SE: 44, S: 77, SW: 78, W: 74, NW: 85 } as const;

/** MENU.DAT's 43 texts, as the game's file has them. */
export const MENU_TEXTS = [
  'CURSOR', 'GET', 'RECON', 'LAST', 'QUAD', 'MAP', 'MENU', 'COMBAT', 'SAVE', 'MENU', 'DELAY', 'X', 'MOVE', 'EXIT',
  'ATTACK', 'NEXT', 'ITEM', '(UN)LOAD', 'PATROL', 'NO', 'YES', 'TARGET', 'TARGET ALL', 'NO ATTACK', 'EXIT',
  'NEXT UNIT', 'TRANSFER', 'EXIT', 'ABORT', 'ABORT 1 SQ', 'AUTO MOVE', 'DISPLAY UNITS', 'LOAD', 'UNLOAD', 'EXIT',
  'UNLOAD UNIT', 'EXIT', 'NEXT SQUARE', 'MAR/APR', 'MAY/JUN', 'JUL/AUG', 'SEP/OCT', 'WINTER',
];

export const arr = (k: number, u: number): number => MG + 255 * k + u;
export const DT = TU + 672;
const DX = [0, 1, 1, 1, 0, -1, -1, -1];
const DY = [-1, -1, 0, 1, 1, 1, 0, -1];
export const COUNTRY_DATA = 0xe23b;
export const COUNTRY_INDEX = 0xe42f;

export const TABLES: MapTablesApi = {
  tileHeight: new Uint8Array(128),
  tileElevation: new Uint8Array(128),
  tileCost: new Uint8Array(128),
  positionBase: UD,
  mapBase: MAP,
  slotCounts: [180, 160],
  maxX: 69,
  maxY: 47,
  twoWay: false,
  stepMajor: Uint8Array.from({ length: 129 }, (_, i) => Math.min(255, Math.round(256 * Math.cos(Math.atan(i / 128))))),
  stepMinor: Uint8Array.from({ length: 129 }, (_, i) => Math.min(255, Math.round(256 * Math.sin(Math.atan(i / 128))))),
  arcMasks: new Uint8Array(8),
};

/** A list of texts written at `a`, each ended by 255, bit 7 of each character set. */
function writeTexts(st: StateBlock, a: number, texts: string[]): void {
  for (const t of texts) {
    for (const ch of t) st.poke(a++, ch.charCodeAt(0) | 0x80);
    st.poke(a++, 255);
  }
}

export const MENU_DAT = 0xe566;
export const writeMenu = (st: StateBlock, texts = MENU_TEXTS): void => writeTexts(st, MENU_DAT, texts);

export interface UnitFields {
  troops?: number;
  quality?: number;
  item?: number;
  onPatrol?: number;
  moved?: number;
  op?: number;
  carrying?: number;
  patrol?: number;
  nation?: number;
  fort?: number;
  race?: number;
  fatigue?: number;
  ordinal?: number;
  type?: number;
  owner?: number;
  slot?: number;
  at?: [number, number];
  a8?: number;
  a9?: number;
}

/** Unit u with the given fields, put in its slot and square when it has a slot. */
export function unit(st: StateBlock, u: number, f: UnitFields): void {
  const troops = f.troops ?? 100;
  st.poke(arr(0, u), troops % 256);
  st.poke(arr(1, u), (f.item ?? 0) + 15 * (f.quality ?? 3) + 128 * Math.floor(troops / 256));
  st.poke(arr(2, u), (f.op ?? 20) + 64 * (f.moved ?? 0) + 128 * (f.onPatrol ?? 0));
  st.poke(arr(3, u), (f.nation ?? 7) + 32 * (f.patrol ?? 0) + 128 * (f.carrying ?? 0));
  st.poke(arr(4, u), (f.race ?? 1) + 32 * (f.fort ?? 0));
  st.poke(arr(5, u), 10 * (f.fatigue ?? 0) + (f.ordinal ?? 1));
  st.poke(arr(6, u), 3 * (f.type ?? 0) + (f.owner ?? 0));
  st.poke(arr(7, u), f.slot ?? 255);
  st.poke(arr(8, u), f.a8 ?? 0);
  st.poke(arr(9, u), f.a9 ?? 63);
  if (f.slot !== undefined && f.slot !== 255) {
    const owner = f.owner ?? 0;
    st.poke(SL + f.slot + 180 * owner, u);
    const [x, y] = f.at ?? [20, 20];
    const g = f.slot + 180 * owner;
    st.poke(UD + 4 * g, x);
    st.poke(UD + 4 * g + 1, y);
    st.poke(UD + 4 * g + 2, 64 + 17 * owner + 5);
    st.poke(MAP + 70 * y + x, st.peek(MAP + 70 * y + x) | 0x80);
  }
}

/** Terrain t at (x, y): a tile code of its own, 21 + t, whose terrain byte is t. */
export function setTerrain(st: StateBlock, x: number, y: number, t: number): void {
  st.poke(MAP + 70 * y + x, (21 + t) | (st.peek(MAP + 70 * y + x) & 0x80));
  st.poke(TU + 94 + 21 + t, t);
}

/** Column x all of country c (six runs of 8 rows). */
export function setCountryColumn(st: StateBlock, x: number, c: number, offset: number): void {
  st.poke(COUNTRY_INDEX + x, offset);
  const base = COUNTRY_DATA + offset + (x > 39 ? 255 : 0);
  for (let i = 0; i < 6; i++) st.poke(base + i, (7 << 5) | c);
}

/** A nation's status (0 to 2) into TU + 607 + n. */
export const setStatus = (st: StateBlock, n: number, status: number, low = 0): void => st.poke(TU + 607 + n, 50 * status + low);

/** x as an Applesoft number (a 32-bit mantissa), as RND gives. */
export function rep(x: number): number {
  if (x === 0) return 0;
  const ulp = 2 ** (Math.floor(Math.log2(x)) - 31);
  return Math.round(x / ulp) * ulp;
}

/** The state a test starts from: turn, side, the last turn, the delay, MENU.DAT, the tables of D. */
export function baseState(o: { turn?: number; side?: number; last?: number; delay?: number } = {}): StateBlock {
  const st = new StateBlock();
  st.poke(TU, o.turn ?? 8);
  st.poke(TU + 1, o.side ?? 0);
  st.poke(TU + 3, o.last ?? 30);
  st.poke(UN + 30, o.delay ?? 1);
  writeMenu(st);
  writeTexts(st, 0xde53, Array.from({ length: 170 }, (_, i) => `W${i}`));
  writeTexts(st, 0xe485, Array.from({ length: 30 }, (_, i) => `N${i}`));
  for (let dir = 1; dir <= 8; dir++) {
    st.poke(DT + 15 + dir, DX[dir - 1]! + 1);
    st.poke(DT + 23 + dir, DY[dir - 1]! + 1);
  }
  // A plain map of grassland (tile code 21), no country anywhere.
  for (let i = 0; i < 70 * 48; i++) st.poke(MAP + i, 21);
  st.poke(TU + 94 + 21, 0);
  for (let x = 0; x < 70; x++) st.poke(COUNTRY_INDEX + x, 0);
  st.poke(COUNTRY_DATA, 31);
  st.poke(COUNTRY_DATA + 255, 31);
  for (let i = 0; i < 340; i++) st.poke(SL + i, 255);
  for (let g = 0; g < 340; g++) {
    st.poke(UD + 4 * g, 255);
    st.poke(UD + 4 * g + 1, 255);
  }
  for (let u = 0; u <= 254; u++) {
    st.poke(arr(7, u), 255);
    st.poke(arr(3, u), 27);
  }
  return st;
}

/** The screen, every call logged, its map display's as 'map.' calls. */
export function logged(screen: ScreenApi, log: Call[]): ScreenApi {
  const wrap = <T extends object>(obj: T, prefix: string): T => new Proxy(obj, {
    get(target, prop) {
      const v = Reflect.get(target, prop, target) as unknown;
      if (prop === 'map' && prefix === '') return wrap(v as object, 'map.');
      if (typeof v === 'function' && typeof prop === 'string') {
        return (...args: unknown[]) => {
          log.push([prefix + prop, ...args]);
          return (v as (...a: unknown[]) => unknown).apply(target, args);
        };
      }
      return v;
    },
  });
  return wrap(screen, '');
}

export interface SetupOpts {
  turn?: number;
  side?: number;
  last?: number;
  delay?: number;
  screen?: boolean;
  fixes?: FixSettings;
  originalBugs?: boolean;
  strayRead?: (a: number) => number;
  usrRead?: (a: number) => number;
  /** RND values to give, in order, in place of the context's own (each still counted). */
  rnd?: number[];
  keyed?: boolean;
  impact?: boolean;
}

export interface Fx {
  ctx: ModuleContext;
  st: StateBlock;
  real?: ScreenApi;
  log: Call[];
  said: string[];
  ev: Call[];
  drawn: number[];
  draws(): number;
  /** Every write to the state block, in order: [address, value]. */
  writes: [number, number][];
}

/** A context for one start of D on a state that `prep` fills. */
export function setup(o: SetupOpts = {}, prep?: (st: StateBlock) => void): Fx {
  const st = baseState(o);
  prep?.(st);
  const log: Call[] = [];
  const ev: Call[] = [];
  const { ctx, draws } = testContext({
    state: st,
    screen: o.screen ?? false,
    seed: 5,
    ...(o.fixes ? { fixes: o.fixes } : {}),
    ...(o.originalBugs ? { originalBugs: true } : {}),
    ...(o.strayRead ? { strayRead: o.strayRead } : {}),
    ...(o.usrRead ? { usrRead: o.usrRead } : {}),
  });
  ctx.tables = TABLES;
  let real: ScreenApi | undefined;
  if (ctx.screen) {
    real = ctx.screen;
    ctx.screen = logged(real, log);
  }
  const said: string[] = [];
  ctx.say = (t) => {
    said.push(t);
    ev.push(['say', t]);
  };
  if (o.keyed) ctx.rndKey = (...k) => ev.push(['rndKey', ...k]);
  if (o.impact) ctx.strayImpact = (site, differs) => ev.push(['impact', site, differs]);
  const drawn: number[] = [];
  const script = (o.rnd ?? []).map(rep);
  const base = ctx.rnd;
  ctx.rnd = () => {
    const r = base();
    const v = script.length ? script.shift()! : r;
    drawn.push(v);
    ev.push(['rnd', v]);
    return v;
  };
  const writes: [number, number][] = [];
  const poke = st.poke.bind(st);
  st.poke = (a: number, v: number) => {
    writes.push([a, v]);
    poke(a, v);
  };
  const fx: Fx = { ctx, st, log, said, ev, drawn, draws, writes };
  if (real) fx.real = real;
  return fx;
}

/** D run with `keys`. */
export function run(fx: Fx, keys: number[], entry: { fromMap?: boolean } = {}): { waits: KeyWait[]; next: number | undefined; keysLeft: number } {
  return runModule(movementPhase, fx.ctx, keys, entry);
}

/** The last wait. */
export const last = (waits: KeyWait[]): KeyWait => waits[waits.length - 1]!;

// ---- Expected screen calls -------------------------------------------------------------------

export const menuText = (n: number): Call[] => [['poke', 0, n], ['poke', 44, 102], ['poke', 45, 229], ['call', 3537]];
export const word = (n: number): Call[] => [['poke', 0, n], ['poke', 44, 83], ['poke', 45, 222], ['call', 3537]];
export const name = (n: number): Call[] => [['poke', 0, n], ['poke', 44, 133], ['poke', 45, 228], ['call', 3537]];
export const at = (r: number, c: number): Call[] => [['vtab', r], ['htab', c]];
export const cursor = (x: number, y: number): Call[] => [['poke', 8, x], ['poke', 9, y], ['map.cursor']];
export const centred = (x: number, y: number): Call[] => [['poke', 8, x], ['poke', 9, y], ['map.centre'], ...cursor(x, y)];
export const plain = (x: number, y: number): Call[] => [['poke', 8, x], ['poke', 9, y], ['map.square']];
export const clearLine = (): Call[] => [...at(24, 1), ['spc', 38], ...at(24, 1)];
export const afresh = (x: number, y: number): Call[] => [
  ['home'], ['call', 3528], ['poke', 3225, 1], ['poke', 801, 0], ['poke', 798, 0], ['poke', 837, 255], ['poke', 843, 255],
  ...centred(x, y),
];
/** The heading for turn `turn` and side `side`. */
export function headingCalls(turn: number, side: number): Call[] {
  const v = turn - 1;
  const year = 348 + Math.floor(v / 5);
  const season = v - 5 * Math.floor(v / 5);
  return [['call', 3549], ...at(21, 1), ...word(side), ['print', ' MOVEMENT    '], ...menuText(season + 38), ['print', ' '], ['num', year], ['cr']];
}
/** The bottom line at (x, y), terrain t, country c. */
export const bottomCalls = (x: number, y: number, t = 0, c = 27): Call[] => [
  ...clearLine(), ...word(t + 53), ['print', '('], ...name(c), ['print', ')'], ...cursor(x, y),
];
export const message = (m: string, delay = 1): Call[] => [
  ...clearLine(), ['inverse'], ['print', m], ['normal'], ['delay', 2000 * delay], ...clearLine(),
];
