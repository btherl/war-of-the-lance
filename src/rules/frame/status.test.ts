// Module S, the end of a turn, checked against docs/rules/status.md: registration and the throw
// without files; the waits and their keys; the returns; the boxes' $FCA7 headless and every
// screen action with a screen (the country status, CALCULATING SCORE, the score screen, the
// initiative and its pause, RECOVERY PHASE, the end); the tallies and the score on made-up
// states, its store and `say`; the shown score, the levels and the result; the modifier (better
// quality, less fatigue) with the `fortune` fix both ways; the last slots; the initiative both
// ways and its draws; recovery, the forts and the OP, with the `initiative` fix both ways; and
// GAME OVER with and without play-on.

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FileSource, KeyWait, MapTablesApi, ScreenApi, ZocResult } from '../../engine/api';
import { fac } from '../../engine/applesoft/fac';
import { Module } from '../../engine/rules/context';
import { MAP, MG, NA, SL, StateBlock, TU, UD, UN } from '../../engine/state/block';
import { NEW_MODULES } from '../index';
import { mapRoutines } from '../map/routines';
import { runModule, testContext } from '../testing/context';
import { points, resultText, shownScore, statusPhase, victoryLevel } from './status';

type Call = unknown[];

// ---- S's file: the DATA in the compiled layout ----------------------------------------------

const WORDS = [
  'MAR/APR', 'MAY/JUN', 'JUL/AUG', 'SEP/OCT', 'WINTER',
  'DECISIVE WHITESTONE', 'MARGINAL WHITESTONE', 'DRAW', 'MARGINAL HIGHLORD', 'DECISIVE HIGHLORD',
  'WHITESTONE', 'HIGHLORD', 'CONQUERED', 'NEUTRAL', 'SPACE', 'BUTTON',
  'INFANTRY', 'CAVALRY', 'FLEET', 'PEGASUS', 'GRIFFON', 'DRAGON', 'CITADEL', 'LEADER', 'DRACONIAN',
  'WIZARD', 'CHAMPION',
];
const BASE = [
  6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6,
  6, 6, 6, 6, 4, 4, 4, 4, 4, 4, 4, 4, 8, 8, 16,
  16, 16, 16, 16, 16, 16, 16, 5, 5, 5, 5, 35, 35, 35, 35,
  5, 5, 5, 5, 35, 35, 35, 35, 4, 4, 4, 4, 4, 4, 4,
  4, 4, 4, 4, 4, 4, 4, 4, 8, 45, 45, 45, 45, 45, 45,
  5, 5, 5, 8, 8, 5, 5, 5, 8, 8, 5, 5, 5, 8, 8,
  40, 40, 3, 3, 3, 3, 3, 5, 5, 5, 5, 5, 5, 50, 50,
  50, 50, 18, 18, 18, 18, 5, 5, 5, 5, 18, 18, 18, 18, 3,
  3, 3, 3, 3, 3, 3, 3, 3, 18, 18, 18, 18, 4, 4, 4,
  4, 4, 40, 40, 40, 40, 4, 4, 4, 4, 8, 8, 8, 8, 4,
  4, 4, 40, 40, 40, 40, 3, 3, 3, 3, 3, 3, 3, 3, 3,
  3, 3, 4, 4, 4, 4, 4, 8, 4, 4, 4, 4, 8, 8, 4,
  4, 4, 8, 8, 8, 3, 3, 3, 3, 3, 3, 5, 5, 5, 5,
  5, 8, 8, 40, 40, 5, 5, 5, 16, 16, 16, 16, 16, 16, 16,
  4, 4, 4, 60, 60, 60, 60, 60, 60, 10, 10, 8, 10, 8, 8,
  10, 10, 10, 10, 10, 10, 10, 10, 10, 12, 10, 12, 10, 10, 8,
  8, 10, 10, 12, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10,
];

function sFile(): Uint8Array {
  const text = [...WORDS, ...BASE.map(String), ''].join(',');
  const f = new Uint8Array(0x40 + text.length + 1 + 16);
  const ptr = 0x4000 + 0x40;
  f[0x15] = ptr & 0xff;
  f[0x16] = ptr >> 8;
  for (let i = 0; i < text.length; i++) f[0x40 + i] = text.charCodeAt(i) | 0x80;
  return f;
}
const S_FILE = sFile();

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

// ---- Units ----------------------------------------------------------------------------------

const arr = (k: number, u: number) => MG + 255 * k + u;

interface UnitFields {
  troops?: number;
  quality?: number;
  item?: number;
  onPatrol?: number;
  moved?: number;
  op?: number;
  nation?: number;
  carrying?: number;
  fort?: number;
  race?: number;
  fatigue?: number;
  ordinal?: number;
  type?: number;
  owner?: number;
  slot?: number;
  at?: [number, number];
}

function unit(st: StateBlock, u: number, f: UnitFields): void {
  const troops = f.troops ?? 0;
  st.poke(arr(0, u), troops % 256);
  st.poke(arr(1, u), (f.item ?? 0) + 15 * (f.quality ?? 0) + 128 * Math.floor(troops / 256));
  st.poke(arr(2, u), (f.op ?? 0) + 64 * (f.moved ?? 0) + 128 * (f.onPatrol ?? 0));
  st.poke(arr(3, u), (f.nation ?? 27) + 128 * (f.carrying ?? 0));
  st.poke(arr(4, u), (f.race ?? 0) + 32 * (f.fort ?? 0));
  st.poke(arr(5, u), (f.ordinal ?? 0) + 10 * (f.fatigue ?? 0));
  st.poke(arr(6, u), 3 * (f.type ?? 0) + (f.owner ?? 0));
  st.poke(arr(7, u), f.slot ?? 255);
  if (f.slot !== undefined && f.slot !== 255) {
    const owner = f.owner ?? 0;
    st.poke(SL + f.slot + 180 * owner, u);
    const [x, y] = f.at ?? [10, 10];
    st.poke(UD + 4 * (f.slot + 180 * owner), x);
    st.poke(UD + 4 * (f.slot + 180 * owner) + 1, y);
  }
}

const setStatus = (st: StateBlock, n: number, status: number) => st.poke(TU + 607 + n, 50 * status);
const word = (st: StateBlock, a: number) => 256 * st.peek(a) + st.peek(a + 1);
const setWord = (st: StateBlock, a: number, v: number) => {
  st.poke(a, Math.floor(v / 256));
  st.poke(a + 1, v % 256);
};
/** The terrain under (x, y): tile code c there, and TU+94+c = terrain. */
function terrainAt(st: StateBlock, x: number, y: number, terrain: number, code = 5): void {
  st.poke(MAP + 70 * y + x, code);
  st.poke(TU + 94 + code, terrain);
}

// ---- RND values -------------------------------------------------------------------------------

/** x as an Applesoft number (a 32-bit mantissa). */
function rep(x: number): number {
  if (x === 0) return 0;
  const ulp = 2 ** (Math.floor(Math.log2(x)) - 31);
  return Math.round(x / ulp) * ulp;
}
/** An RND value whose stored 100 × RND is exactly p. */
function exact(p: number): number {
  const v0 = rep(p / 100);
  const ulp = 2 ** (Math.floor(Math.log2(v0)) - 31);
  for (let k = 0; k <= 64; k++) {
    for (const v of [v0 + k * ulp, v0 - k * ulp]) if (fac(v).mul(100).st() === p) return v;
  }
  throw new Error(`no exact ${p}`);
}
/** An RND value whose 100 × RND is about p (+0.25, clear of whole numbers). */
const R = (p: number) => rep((p + 0.25) / 100);

// ---- Setting up a start of S ----------------------------------------------------------------

interface SetupOpts {
  turn?: number;
  limit?: number;
  screen?: boolean;
  rnd?: number[];
  m?: number;
  noFiles?: boolean;
  playOnOffered?: boolean;
  originalBugs?: boolean;
  fortune?: boolean;
  initiative?: boolean;
  keyed?: boolean;
  zoc?: [number, number, number][];
}

/** The screen, every call logged. */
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

function setup(o: SetupOpts = {}, prep?: (st: StateBlock) => void) {
  const state = new StateBlock();
  state.poke(TU, o.turn ?? 8);
  state.poke(TU + 3, o.limit ?? 30);
  for (let n = 0; n < 25; n++) setStatus(state, n, 2);
  for (let c = 0; c < 26; c++) state.poke(TU + 544 + c, 50); // every champion dead
  for (let i = 0; i < 340; i++) state.poke(SL + i, 255);
  for (let s = 0; s < 340; s++) {
    state.poke(UD + 4 * s, 255);
    state.poke(UD + 4 * s + 1, 255);
  }
  for (let u = 0; u <= 254; u++) {
    state.poke(arr(7, u), 255);
    state.poke(arr(3, u), 27);
  }
  state.poke(UN + 28, o.m ?? 0);
  prep?.(state);

  const log: Call[] = [];
  const ev: Call[] = [];
  const fixes: Record<string, boolean> = {};
  if (o.fortune !== undefined) fixes.fortune = o.fortune;
  if (o.initiative !== undefined) fixes.initiative = o.initiative;
  const { ctx } = testContext({
    state,
    screen: o.screen ?? false,
    seed: 3,
    ...(Object.keys(fixes).length ? { fixes } : {}),
    ...(o.originalBugs ? { originalBugs: true } : {}),
    ...(o.playOnOffered !== undefined ? { playOnOffered: o.playOnOffered } : {}),
  });
  ctx.tables = TABLES;
  let real: ScreenApi | undefined;
  if (ctx.screen) {
    real = ctx.screen;
    ctx.screen = logged(real, log);
  }
  if (!o.noFiles) {
    ctx.files = ((name: string) => {
      ev.push(['files', name]);
      if (name !== 'S') throw new Error(`no ${name}`);
      return S_FILE;
    }) as FileSource;
  }
  const said: string[] = [];
  ctx.say = (t) => said.push(t);
  if (o.keyed) ctx.rndKey = (...k) => ev.push(['rndKey', ...k]);
  const drawn: number[] = [];
  const script = (o.rnd ?? []).map(rep);
  const baseRnd = ctx.rnd;
  ctx.rnd = () => {
    const r = baseRnd();
    const v = script.length ? script.shift()! : r;
    drawn.push(v);
    ev.push(['rnd', v]);
    return v;
  };
  const zocSquares = o.zoc ?? [];
  const zocSpy = vi.spyOn(mapRoutines, 'zoneOfControl').mockImplementation((_s, _t, side, x, y): ZocResult => {
    ev.push(['zoc', side, x, y]);
    const hit = zocSquares.some(([sd, zx, zy]) => sd === side && zx === x && zy === y);
    return { directions: [0, 0, 0, 0, 0, 0, 0, 0], orthogonal: 0, diagonal: 0, total: hit ? 1 : 0 };
  });
  const boxes: number[] = [];
  const poke = state.poke.bind(state);
  state.poke = (a: number, v: number) => {
    if (a === 0xfca7) boxes.push(v);
    poke(a, v);
  };
  return { ctx, state, real, log, ev, drawn, said, zocSpy, boxes };
}

type Setup = ReturnType<typeof setup>;

const SP = 32;
function run(su: Setup, keys: number[] = [SP, SP]) {
  return runModule(statusPhase, su.ctx, keys);
}

afterEach(() => vi.restoreAllMocks());

// ---- The tests -----------------------------------------------------------------------------

describe('module S: registration and the start', () => {
  it('is NEW_MODULES[Module.Status], 19', () => {
    expect(Module.Status).toBe(19);
    expect(NEW_MODULES[Module.Status]).toBe(statusPhase);
  });

  for (const screen of [false, true]) {
    it(`throws without files (${screen ? 'a screen' : 'headless'}), having written and drawn nothing`, () => {
      const su = setup({ noFiles: true, screen, m: 3 }, (st) => unit(st, 0, { slot: 0, troops: 5 }));
      const before = Uint8Array.from(su.state.bytes);
      expect(() => run(su)).toThrow();
      expect(su.state.bytes).toEqual(before);
      expect(su.drawn).toEqual([]);
      expect(su.log).toEqual([]);
    });
  }

  it('reads its own file, S, once, before anything else', () => {
    const su = setup({ keyed: true, m: 3 }, (st) => unit(st, 0, { slot: 0 }));
    run(su);
    expect(su.ev[0]).toEqual(['files', 'S']);
    expect(su.ev.filter((e) => e[0] === 'files')).toHaveLength(1);
  });
});

describe('module S: the waits and the return', () => {
  it('the turn equal to the limit: the game goes on', () => {
    const r = run(setup({ turn: 30, limit: 30 }));
    expect(r.waits).toEqual([{ kind: 'space', screen: 'countries' }, { kind: 'space', screen: 'score' }]);
    expect(r.next).toBe(Module.Movement);
  });

  it('two waits, countries then score, each repeated on other keys; returns 4', () => {
    const su = setup();
    const r = run(su, [65, SP, 13, 0, SP]);
    expect(r.waits).toEqual([
      { kind: 'space', screen: 'countries' },
      { kind: 'space', screen: 'countries' },
      { kind: 'space', screen: 'score' },
      { kind: 'space', screen: 'score' },
      { kind: 'space', screen: 'score' },
    ]);
    expect(Object.keys(r.waits[0]!)).toEqual(['kind', 'screen']);
    expect(r.waits[0]).not.toBe(r.waits[1]);
    expect(r.next).toBe(Module.Movement);
    expect(r.keysLeft).toBe(0);
  });

  it('returns 2 when UN+20+UN+23 is 1 (the side with the initiative a computer)', () => {
    const su = setup({ turn: 2 }, (st) => st.poke(UN + 20, 1));
    expect(run(su).next).toBe(Module.ComputerTurn);
    expect(su.state.peek(UN + 23)).toBe(0);
    const su2 = setup({ turn: 7 }, (st) => {
      st.poke(UN + 20, 1);
      st.poke(UN + 21, 1);
    });
    expect(run(su2).next).toBe(Module.ComputerTurn);
    expect(su2.state.peek(UN + 23)).toBe(1);
  });

  it('returns 4 when the byte is 0 or anything but 1', () => {
    expect(run(setup({ turn: 7 }, (st) => st.poke(UN + 20, 1))).next).toBe(Module.Movement);
    expect(run(setup({ turn: 2 }, (st) => st.poke(UN + 20, 2))).next).toBe(Module.Movement);
  });

  it('the waits draw nothing (no poll)', () => {
    const su = setup({ turn: 2 });
    run(su, [1, 2, 3, SP, 4, 5, SP]);
    expect(su.drawn).toEqual([]);
  });

  it('writes none of UN, UN+1 or $09; never calls say past the score when the game goes on', () => {
    const su = setup({ screen: true }, (st) => {
      st.poke(UN, 7);
      st.poke(UN + 1, 9);
    });
    run(su);
    expect(su.state.peek(UN)).toBe(7);
    expect(su.state.peek(UN + 1)).toBe(9);
    expect(su.log.some((c) => c[0] === 'poke' && c[1] === 9)).toBe(false);
    expect(su.said).toEqual(['SCORE: 0']);
  });
});

describe('module S: headless', () => {
  for (const turn of [2, 7]) {
    it(`each box is a write of its right column to $FCA7 (turn ${turn})`, () => {
      const su = setup({ turn });
      run(su);
      const side = turn === 7 ? 1 : 0;
      expect(su.boxes).toEqual([39, 39, 39, 29, 39, 39, 39, 32 + side, 39, 27]);
      expect(su.state.peek(0xfca7)).toBe(27);
    });
  }

  it('at the GAME OVER, $FCA7 is 39 and the boxes stop after the score screen', () => {
    const su = setup({ turn: 31, limit: 30 });
    run(su, [SP, SP, SP]);
    expect(su.boxes).toEqual([39, 39, 39, 29, 39, 39]);
    expect(su.state.peek(0xfca7)).toBe(39);
  });
});

/** The country status's expected screen calls, after the frame and title bar. */
function countriesCalls(status: number[]): Call[] {
  const out: Call[] = [['print', 'WAR OF THE LANCE COUNTRY STATUS'], ['cr']];
  let row = 3;
  for (let h = 0; h <= 3; h++) {
    let col = 3;
    let any = false;
    out.push(['inverse'], ['cr'], ['htab', 3], ['print', WORDS[h + 10]], ['print', ' COUNTRIES'], ['cr'], ['normal']);
    row += 2;
    for (let n = 0; n <= 24; n++) {
      const st = status[n]!;
      const hd = st === 1 ? 0 : st === 0 ? 1 : st > 2 ? 2 : 3;
      if (hd !== h) continue;
      any = true;
      out.push(['vtab', row], ['htab', col], ['poke', 0, n], ['poke', 44, 47], ['poke', 45, 229], ['call', 3537]);
      col += 13;
      if (col > 30) {
        row++;
        col = 3;
      }
    }
    if (!any) {
      out.push(['htab', 3], ['print', 'NO COUNTRIES']);
      col = 4;
    }
    if (col > 3) row++;
    out.push(['cr']);
  }
  return out;
}
const FRAME: Call[] = [['home'], ['call', 3528], ['boxAt', 0, 0, 39, 23]];
const TITLE: Call[] = [['boxAt', 0, 2, 39, 2], ['vtab', 2], ['htab', 3]];
const PRESS: Call[] = [['vtab', 23], ['htab', 3], ['inverse'], ['print', 'PRESS <SPACE> TO CONTINUE'], ['normal']];

describe('module S: the country status screen', () => {
  it('a hand-made row by row listing, exactly as the doc', () => {
    // Nation statuses: Whitestone allies 1, 5, 7; Highlord 0; conquered 3 and 4; neutral the rest.
    const status = Array.from({ length: 25 }, () => 2);
    status[1] = 1;
    status[5] = 1;
    status[7] = 1;
    status[0] = 0;
    status[9] = 3;
    status[12] = 4;
    const su = setup({ screen: true }, (st) => status.forEach((v, n) => setStatus(st, n, v)));
    const r = runModule(statusPhase, su.ctx, []);
    expect(r.waits).toEqual([{ kind: 'space', screen: 'countries' }]);
    expect(su.log).toEqual([...FRAME, ...TITLE, ...countriesCalls(status), ...PRESS]);
    // Spot checks against the doc's arithmetic: WHITESTONE's three on row 5 at 3, 16, 29.
    const vt = su.log.filter((c) => c[0] === 'vtab' || c[0] === 'htab');
    expect(vt.slice(3, 9)).toEqual([['vtab', 5], ['htab', 3], ['vtab', 5], ['htab', 16], ['vtab', 5], ['htab', 29]]);
  });

  it('no countries under a heading: NO COUNTRIES, col 4, the row moved on', () => {
    // Every nation neutral: three headings empty.
    const status = Array.from({ length: 25 }, () => 2);
    const su = setup({ screen: true });
    runModule(statusPhase, su.ctx, []);
    expect(su.log).toEqual([...FRAME, ...TITLE, ...countriesCalls(status), ...PRESS]);
    expect(su.log.filter((c) => c[1] === 'NO COUNTRIES')).toHaveLength(3);
    // The neutral nations start on row 3 + 2 × 4 + 3 = 14 (three empty headings each move it on).
    const firstNation = su.log.findIndex((c) => c[0] === 'poke' && c[1] === 0);
    expect(su.log[firstNation - 2]).toEqual(['vtab', 14]);
  });

  it('every status reaches its heading (0, 1, 2, 3, 4)', () => {
    const status = [0, 1, 2, 3, 4, ...Array.from({ length: 20 }, () => 2)];
    const su = setup({ screen: true }, (st) => status.forEach((v, n) => setStatus(st, n, v)));
    runModule(statusPhase, su.ctx, []);
    expect(su.log).toEqual([...FRAME, ...TITLE, ...countriesCalls(status), ...PRESS]);
  });
});

describe('module S: the tallies and the score', () => {
  it('tallies troops by owner and type into NA, as words, with the skips', () => {
    const su = setup({ turn: 2 }, (st) => {
      for (let i = 0; i < 48; i++) st.poke(NA + i, 99); // cleared first
      unit(st, 0, { troops: 300, type: 0, owner: 0, slot: 0, nation: 27 }); // counted, hi bit
      unit(st, 1, { troops: 20, type: 0, owner: 0, slot: 1, nation: 27 }); // counted
      unit(st, 2, { troops: 7, type: 2, owner: 1, slot: 2, nation: 27 }); // counted
      unit(st, 3, { troops: 0, type: 0, owner: 0, slot: 3 }); // no troops
      unit(st, 4, { troops: 50, type: 1, owner: 0, slot: 4, nation: 6 }); // neutral nation
      unit(st, 5, { troops: 40, type: 1, owner: 0 }); // no slot, not on patrol or carried
      unit(st, 6, { troops: 11, type: 1, owner: 0, onPatrol: 1 }); // no slot, on patrol
      unit(st, 7, { troops: 13, type: 1, owner: 0, carrying: 1 }); // no slot, carried
      unit(st, 8, { troops: 3, type: 1, owner: 0, slot: 5, nation: 7 }); // nation 7 allied: counted
      unit(st, 9, { troops: 5, type: 3, owner: 2, onPatrol: 1, nation: 27 }); // owner 2: NA+4t+4
      unit(st, 10, { troops: 50, type: 1, owner: 0, slot: 6, nation: 24 }); // nation 24 neutral: skipped
      st.poke(TU + 544 + 14, 0); // champion 14 alive (Whitestone)
      setStatus(st, 7, 0);
      st.poke(TU + 544 + 0, 10); // champion 0 alive (Whitestone)
      st.poke(TU + 544 + 3, 60); // captured
      st.poke(TU + 544 + 15, 0); // alive (Highlord)
      st.poke(TU + 544 + 25, 49); // alive
    });
    run(su);
    const st = su.state;
    expect(word(st, NA + 0)).toBe(320);
    expect(word(st, NA + 2)).toBe(0);
    expect(word(st, NA + 4)).toBe(11 + 13 + 3);
    expect(word(st, NA + 8 + 2)).toBe(7);
    expect(word(st, NA + 4 * 3 + 4)).toBe(5);
    expect(word(st, NA + 44)).toBe(2);
    expect(word(st, NA + 46)).toBe(2);
    for (const a of [6, 12, 14, 18, 20, 22]) expect(word(st, NA + a)).toBe(0);
    for (let a = 24; a < 44; a++) expect(st.peek(NA + a)).toBe(0);
  });

  it('a nation of 25 or more is never tested for neutrality', () => {
    const su = setup({ turn: 2 }, (st) => {
      unit(st, 0, { troops: 9, type: 0, owner: 1, slot: 0, nation: 25 });
    });
    run(su);
    expect(word(su.state, NA + 2)).toBe(9);
  });

  it('the score: points × (start − now) × (1 − 2o), and ±200 a nation', () => {
    const su = setup({ turn: 9 }, (st) => {
      setWord(st, TU + 46 + 0, 1000); // Highlord infantry started 1000
      unit(st, 0, { troops: 400, type: 0, owner: 0, slot: 0 });
      setWord(st, TU + 46 + 4 * 2 + 2, 30); // Whitestone fleets started 30
      unit(st, 1, { troops: 10, type: 2, owner: 1, slot: 0 });
      setWord(st, TU + 46 + 4 * 6, 3); // Highlord citadels 3, none now
      setWord(st, TU + 46 + 4 * 10, 500); // type 10: 0 points
      setWord(st, TU + 46 + 4 * 11 + 2, 15); // Whitestone champions 15, 1 alive
      st.poke(TU + 544 + 0, 0);
      setStatus(st, 0, 0);
      setStatus(st, 1, 1);
      setStatus(st, 2, 3);
      setStatus(st, 3, 4);
    });
    run(su);
    const score = 1 * 600 - 5 * 20 + 200 * 3 + 0 - 100 * 14 + (-200 + 200 + 200 - 200);
    expect(score).toBe(-300);
    expect(su.said).toEqual(['SCORE: -300']);
    expect(word(su.state, TU + 4)).toBe(29700);
  });

  it('turn 1: no losses counted, the nations still', () => {
    const su = setup({ turn: 1 }, (st) => {
      setWord(st, TU + 46, 1000);
      setStatus(st, 4, 1);
    });
    run(su);
    expect(su.said).toEqual(['SCORE: 200']);
  });

  it('stored as score + 30000, at most 60000; below 0 modulo 65536', () => {
    const big = setup({ turn: 2 }, (st) => setWord(st, TU + 46 + 4 * 6, 200)); // 200 × 200 = 40000
    run(big);
    expect(big.said).toEqual(['SCORE: 40000']);
    expect(word(big.state, TU + 4)).toBe(60000);
    const low = setup({ turn: 2 }, (st) => setWord(st, TU + 46 + 4 * 6 + 2, 160)); // −32000
    run(low);
    expect(low.said).toEqual(['SCORE: -32000']);
    expect(word(low.state, TU + 4)).toBe(-2000 + 65536);
  });

  it('a tally of 65,536 throws (the poke)', () => {
    const su = setup({ turn: 2 }, (st) => {
      for (let u = 0; u < 129; u++) unit(st, u, { troops: 511, type: 0, owner: 0, slot: u });
    });
    expect(() => run(su)).toThrow();
  });

  it('points by type', () => {
    expect(Array.from({ length: 13 }, (_, t) => points(t))).toEqual([1, 2, 5, 2, 2, 100, 200, 100, 1, 200, 0, 100, 0]);
  });
});

describe('module S: the shown score, the level and the result', () => {
  it('the levels at their edges, and the limits 0 and 1', () => {
    const cases: [number, number][] = [
      [5000, 0], [4999, 1], [2000, 1], [1999, 2], [-2000, 2], [-2001, 3], [-5000, 3], [-5001, 4],
    ];
    for (const [s, l] of cases) expect(victoryLevel(s, 30)).toBe(l);
    expect(victoryLevel(99999, 0)).toBe(4);
    expect(victoryLevel(-99999, 1)).toBe(0);
    expect(victoryLevel(0, 2)).toBe(2);
    expect(shownScore(100, 0)).toBe(-9900);
    expect(shownScore(100, 1)).toBe(10100);
    expect(shownScore(100, 2)).toBe(100);
    expect(shownScore(100, 200)).toBe(100);
  });

  it('the result text', () => {
    expect(resultText(2000)).toBe('WHITESTONE VICTORIOUS!!');
    expect(resultText(1999)).toBe('STALEMATE!!');
    expect(resultText(-2000)).toBe('STALEMATE!!');
    expect(resultText(-2001)).toBe('HIGHLORD VICTORIOUS!!');
  });

  it('the score screen, call by call', () => {
    const su = setup({ screen: true, turn: 13 }, (st) => {
      setWord(st, TU + 46 + 4 * 1, 300); // Highlord cavalry 300
      unit(st, 0, { troops: 200, type: 1, owner: 0, slot: 0 });
      setWord(st, TU + 46 + 4 * 9 + 2, 1); // Whitestone wizards 1, now 0
      setWord(st, TU + 46 + 4 * 11, 2); // Highlord champions 2
      st.poke(TU + 544 + 20, 0); // one alive
      st.poke(TU + 544 + 21, 0);
      st.poke(TU + 544 + 22, 0); // three alive: −1 lost
    });
    runModule(statusPhase, su.ctx, [SP]);
    // score = 2 × 100 − 200 × 1 + 100 × (2 − 3) = −100.
    expect(su.said).toEqual(['SCORE: -100']);
    const start = su.log.findIndex((c, i) => i > 0 && c[0] === 'print' && c[1] === 'CALCULATING SCORE');
    const calc: Call[] = [...FRAME, ['boxAt', 9, 9, 29, 13], ['vtab', 12], ['htab', 12], ['print', 'CALCULATING SCORE']];
    expect(su.log.slice(start - 6, start + 1)).toEqual(calc);
    const now = (t: number, o: number) => (t === 1 && o === 0 ? 200 : t === 11 && o === 0 ? 3 : 0);
    const startOf = (t: number, o: number) => (t === 1 && o === 0 ? 300 : t === 9 && o === 1 ? 1 : t === 11 && o === 0 ? 2 : 0);
    const rows: Call[] = [];
    for (let k = 0; k <= 10; k++) {
      const t = k === 10 ? 11 : k;
      rows.push(['vtab', 11 + k], ['htab', 3], ['print', WORDS[16 + k]], ['htab', 13], ['num', points(t)]);
      for (let o = 0; o <= 1; o++) {
        const col = 18 + 11 * o;
        rows.push(['vtab', 11 + k], ['htab', col], ['num', startOf(t, o) - now(t, o)], ['cr']);
        rows.push(['vtab', 11 + k], ['htab', col + 5], ['num', now(t, o)], ['cr']);
      }
    }
    const screen: Call[] = [
      ...FRAME, ...TITLE,
      ['vtab', 2], ['htab', 3], ['print', 'DATE:'], ['print', 'JUL/AUG'], ['print', ' '], ['num', 350],
      ['print', '        SCORE:'], ['num', -100], ['cr'],
      ['vtab', 4], ['htab', 3], ['print', 'VICTORY LEVEL: '], ['print', 'DRAW'], ['cr'],
      ['vtab', 5], ['htab', 3], ['print', 'DRAW'], ['print', ': '], ['print', '(-2000 TO 1999)'], ['cr'],
      ['inverse'],
      ['vtab', 7], ['htab', 18], ['poke', 0, 0], ['poke', 44, 83], ['poke', 45, 222], ['call', 3537],
      ['vtab', 7], ['htab', 29], ['poke', 0, 1], ['poke', 44, 83], ['poke', 45, 222], ['call', 3537],
      ['vtab', 9], ['htab', 3], ['print', 'UNIT TYPE (VP) LOST LEFT  LOST LEFT'], ['cr'], ['normal'],
      ['vtab', 10], ['htab', 3], ['print', '--------- ---- ---- ----- ---- -----'], ['cr'],
      ...rows,
      ...PRESS,
    ];
    expect(su.log.slice(start + 1)).toEqual(screen);
  });

  it('the date: each season and year', () => {
    const seasons: [number, string, number][] = [[1, 'MAR/APR', 348], [5, 'WINTER', 348], [6, 'MAR/APR', 349], [30, 'WINTER', 353], [31, 'MAR/APR', 354]];
    for (const [turn, season, year] of seasons) {
      const su = setup({ screen: true, turn, limit: 200 });
      runModule(statusPhase, su.ctx, [SP]);
      const i = su.log.findIndex((c) => c[1] === 'DATE:');
      expect(su.log.slice(i + 1, i + 4)).toEqual([['print', season], ['print', ' '], ['num', year]]);
    }
  });

  for (const [limit, shown, level] of [[0, -10000, 4], [1, 10000, 0]] as const) {
    it(`limit ${limit}: shown ${shown}, level ${level}`, () => {
      const su = setup({ screen: true, turn: 12, limit });
      runModule(statusPhase, su.ctx, [SP]);
      const i = su.log.findIndex((c) => c[1] === '        SCORE:');
      expect(su.log[i + 1]).toEqual(['num', shown]);
      const j = su.log.findIndex((c) => c[1] === 'VICTORY LEVEL: ');
      expect(su.log[j + 1]).toEqual(['print', WORDS[5 + level]]);
      expect(su.said).toEqual(['SCORE: 0', `${resultText(shown)}  GAME OVER.`]);
    });
  }
});

describe('module S: the turn\'s modifier', () => {
  /** Slots 0–5 of side d hold units 10 + d * 20 + k; unit quality 3, fatigue 50. */
  function slots(st: StateBlock, d: number, n = 6) {
    for (let k = 0; k < n; k++) unit(st, 10 + 20 * d + k, { slot: k, owner: d, troops: 300, quality: 3, item: 4, fatigue: 20, ordinal: 7, type: 5, at: [255, 255] });
  }

  it('m = 3: the Highlord\'s units in slots 0 to TU+332, one draw each; r > 70 and quality < 7', () => {
    const su = setup({ m: 3, keyed: true, turn: 2, rnd: [R(71), R(69), R(99), R(10)] }, (st) => {
      slots(st, 0);
      st.poke(TU + 332, 3);
      st.poke(SL + 2, 255); // slot 2 empty: no key, no draw
      unit(st, 13, { slot: 3, owner: 0, troops: 5, quality: 7, item: 2, at: [255, 255] }); // quality 7: drawn, no change
    });
    run(su);
    const ev = su.ev.filter((e) => e[0] === 'rndKey' || e[0] === 'rnd');
    expect(ev.slice(0, 6)).toEqual([
      ['rndKey', 'event quality', 2, 10], ['rnd', R(71)],
      ['rndKey', 'event quality', 2, 11], ['rnd', R(69)],
      ['rndKey', 'event quality', 2, 13], ['rnd', R(99)],
    ]);
    const st = su.state;
    expect(st.peek(arr(1, 10))).toBe(4 + 128 + 15 * 4);
    expect(st.peek(arr(1, 11))).toBe(4 + 128 + 15 * 3);
    expect(st.peek(arr(1, 13))).toBe(2 + 15 * 7);
    expect(st.peek(arr(1, 14))).toBe(4 + 128 + 15 * 3); // slot 4, past the end
  });

  it('m = 4, fortune fixed: Whitestone\'s own last slot TU+333', () => {
    const su = setup({ m: 4, turn: 2, rnd: [R(80), R(80), R(80), R(80), R(80), R(80)] }, (st) => {
      slots(st, 1);
      st.poke(TU + 332, 1);
      st.poke(TU + 333, 4);
    });
    run(su);
    for (let k = 0; k < 6; k++) expect(su.state.peek(arr(1, 30 + k))).toBe(4 + 128 + 15 * (k <= 4 ? 4 : 3));
    expect(su.drawn.slice(0, 5)).toHaveLength(5);
  });

  for (const how of ['fix off', 'originalBugs'] as const) {
    it(`m = 4, ${how}: Whitestone's loop ends at TU+332`, () => {
      const su = setup({ m: 4, turn: 2, rnd: [R(80), R(80)], ...(how === 'fix off' ? { fortune: false } : { originalBugs: true }) }, (st) => {
        slots(st, 1);
        st.poke(TU + 332, 1);
        st.poke(TU + 333, 4);
      });
      run(su);
      for (let k = 0; k < 6; k++) expect(su.state.peek(arr(1, 30 + k))).toBe(4 + 128 + 15 * (k <= 1 ? 4 : 3));
      expect(su.drawn).toHaveLength(2);
    });
  }

  it('fix off, TU+332 of 160 or more: Whitestone\'s slots 160 up read UN+0 …', () => {
    const su = setup({ m: 4, turn: 2, fortune: false, keyed: true }, (st) => {
      st.poke(TU + 332, 161);
      st.poke(UN + 0, 200);
      st.poke(UN + 1, 201);
    });
    run(su);
    const keys = su.ev.filter((e) => e[0] === 'rndKey');
    expect(keys).toEqual([['rndKey', 'event quality', 2, 200], ['rndKey', 'event quality', 2, 201]]);
  });

  it('the loop runs at least slot 0, read once', () => {
    const su = setup({ m: 3, turn: 2, keyed: true }, (st) => {
      unit(st, 5, { slot: 0, owner: 0 });
      st.poke(TU + 332, 0);
    });
    run(su);
    expect(su.ev.filter((e) => e[0] === 'rndKey' && e[1] === 'event quality')).toEqual([['rndKey', 'event quality', 2, 5]]);
  });

  it('m = 5 and 6: less fatigue, t = 3 + 4 × RND, f = INT(fatigue × t ÷ 10)', () => {
    for (const m of [5, 6]) {
      const d = m - 5;
      const rnds = [0.5, 0.99, 0].map(rep);
      const su = setup({ m, turn: 2, keyed: true, rnd: rnds }, (st) => {
        slots(st, d, 3);
        st.poke(TU + 332 + d, 2);
        st.poke(TU + 332, 2);
      });
      run(su);
      expect(su.ev.filter((e) => e[0] === 'rndKey').slice(0, 3)).toEqual([0, 1, 2].map((k) => ['rndKey', 'event fatigue', 2, 10 + 20 * d + k]));
      for (let k = 0; k < 3; k++) {
        const t = fac(rnds[k]!).mul(4).add(3).st();
        const f = fac(10).divInto(t).mul(20).int().st();
        expect(su.state.peek(arr(5, 10 + 20 * d + k))).toBe(7 + 10 * f);
      }
      // t = 5, 6.96, 3: 20 × 0.5 = 10; 20 × 0.696 = 13.92; 20 × 0.3 (unrounded) = 5.99… → 5.
      expect([0, 1, 2].map((k) => su.state.peek(arr(5, 10 + 20 * d + k)))).toEqual([107, 137, 57]);
    }
  });

  it('m = 6, fortune off: the Highlord\'s last slot ends Whitestone\'s loop', () => {
    const su = setup({ m: 6, turn: 2, fortune: false }, (st) => {
      slots(st, 1, 3);
      st.poke(TU + 332, 0);
      st.poke(TU + 333, 2);
    });
    run(su);
    expect(su.drawn).toHaveLength(1);
  });

  it('r of exactly 70 is not above 70', () => {
    const su = setup({ m: 3, turn: 2, rnd: [exact(70)] }, (st) => {
      slots(st, 0, 1);
      st.poke(TU + 332, 0);
    });
    run(su);
    expect(su.state.peek(arr(1, 10))).toBe(4 + 128 + 15 * 3);
  });

  for (const m of [0, 1, 2, 7, 8, 9]) {
    it(`m = ${m}: no modifier draws, the fix not asked`, () => {
      const su = setup({ m, turn: 2 }, (st) => {
        slots(st, 0);
        slots(st, 1);
        st.poke(TU + 332, 5);
        st.poke(TU + 333, 5);
      });
      run(su);
      expect(su.drawn).toEqual([]);
    });
  }
});

describe('module S: the last used slots', () => {
  it('TU+332 and TU+333: the last slot below 255, 179 and 159 the ends', () => {
    const su = setup({ turn: 2 }, (st) => {
      st.poke(SL + 5, 3);
      st.poke(SL + 179, 4);
      st.poke(SL + 180 + 7, 8);
      st.poke(SL + 180 + 159, 9);
      st.poke(SL + 180 + 160, 9); // past Whitestone's 160: UN+0
    });
    run(su);
    expect(su.state.peek(TU + 332)).toBe(179);
    expect(su.state.peek(TU + 333)).toBe(159);
    const su2 = setup({ turn: 2 }, (st) => {
      st.poke(SL + 5, 3);
      st.poke(SL + 180 + 7, 8);
      st.poke(UN, 4);
      st.poke(TU + 332, 99);
    });
    run(su2);
    expect(su2.state.peek(TU + 332)).toBe(5);
    expect(su2.state.peek(TU + 333)).toBe(7);
    const su4 = setup({ turn: 2 }, (st) => st.poke(SL + 9, 254));
    run(su4);
    expect(su4.state.peek(TU + 332)).toBe(9);
    const su3 = setup({ turn: 2 }, (st) => st.poke(TU + 333, 50));
    run(su3);
    expect(su3.state.peek(TU + 333)).toBe(0);
  });
});

describe('module S: the initiative', () => {
  it('turns 1–3: the Highlord, no key, no draw', () => {
    for (const turn of [1, 2, 3]) {
      const su = setup({ turn, keyed: true });
      run(su);
      expect(su.drawn).toEqual([]);
      expect(su.ev.filter((e) => e[0] === 'rndKey')).toEqual([]);
      expect(su.state.peek(TU + 1)).toBe(0);
      expect(su.state.peek(UN + 23)).toBe(0);
    }
  });

  it('turn 7: Whitestone, with both draws', () => {
    const su = setup({ turn: 7, keyed: true, rnd: [0.99, 0] });
    run(su);
    expect(su.ev.filter((e) => e[0] === 'rndKey' || e[0] === 'rnd')).toEqual([['rndKey', 'initiative', 7], ['rnd', rep(0.99)], ['rnd', 0]]);
    expect(su.state.peek(TU + 1)).toBe(1);
  });

  it('c < p: Whitestone, else the Highlord (score 0, turn 5: a = 60, c = 57.5 + 10 × RND)', () => {
    const cases: [number, number, number][] = [
      [0, 0.58, 1], [0, 0.575, 0], [0, 0.57, 0], [0.5, 0.63, 1], [0.5, 0.62, 0],
    ];
    for (const [b, p, side] of cases) {
      const su = setup({ turn: 5, rnd: [b, p] });
      run(su);
      expect([b, p, su.state.peek(TU + 1)]).toEqual([b, p, side]);
      expect(su.state.peek(UN + 23)).toBe(side);
    }
  });

  it('the score as stored moves a: Whitestone 4000 ahead, a = 40', () => {
    // a = 60 − 4000/200 = 40; c = 40 + (0 − 2.5) = 37.5.
    const prep = (st: StateBlock) => setWord(st, TU + 46 + 4 * 6, 20);
    const yes = setup({ turn: 5, rnd: [0, 0.38] }, prep);
    run(yes);
    expect(yes.said).toEqual(['SCORE: 4000']);
    expect(yes.state.peek(TU + 1)).toBe(1);
    const no = setup({ turn: 5, rnd: [0, 0.37] }, prep);
    run(no);
    expect(no.state.peek(TU + 1)).toBe(0);
  });

  it('a later turn lowers c: turn 20, c = 60 − 10 + 10 × RND', () => {
    const yes = setup({ turn: 21, rnd: [0, 0.51] });
    run(yes);
    expect(yes.state.peek(TU + 1)).toBe(1);
    const no = setup({ turn: 21, rnd: [0, 0.495] });
    run(no);
    expect(no.state.peek(TU + 1)).toBe(0);
  });

  it('a stored score below −30000 reads back as score + 65536 (never clamped)', () => {
    // score −32000: v = 33536; a = 60 − 167.68 = −107.68: c far below any p.
    // Read as −32000 it would be a = 220, c = 217.5: never below p.
    const su = setup({ turn: 5, rnd: [0, 0] }, (st) => setWord(st, TU + 46 + 4 * 6 + 2, 160));
    run(su);
    expect(su.said).toEqual(['SCORE: -32000']);
    expect(su.state.peek(TU + 1)).toBe(1); // c = −110.18 < p = 0
  });

  for (const side of [0, 1]) {
    it(`the screen: frame, panel, the side, the pause, RECOVERY PHASE (side ${side})`, () => {
      const su = setup({ screen: true, turn: side ? 7 : 3 }, (st) => st.poke(UN + 30, 2));
      run(su);
      const i = su.log.findIndex((c) => c[1] === ' HAS INITIATIVE');
      expect(su.log.slice(i - 10)).toEqual([
        ...FRAME, ['boxAt', 6 - side, 9, 32 + side, 13], ['vtab', 12], ['htab', 9 - side],
        ['poke', 0, side], ['poke', 44, 83], ['poke', 45, 222], ['call', 3537], ['print', ' HAS INITIATIVE'],
        ['delay', 9000],
        ...FRAME, ['boxAt', 10, 9, 27, 13], ['vtab', 12], ['htab', 13], ['print', 'RECOVERY PHASE'],
        ['poke', 32, 0], ['poke', 33, 40], ['poke', 34, 0], ['poke', 35, 24], ['home'], ['call', 3528],
      ]);
      expect(su.log[i - 11]).toEqual(['normal']); // the score screen's PRESS SPACE before it
      expect(su.log.filter((c) => c[0] === 'delay')).toEqual([['delay', 9000]]);
    });
  }

  it('TU+1 is written before the screen, UN+23 before the pause', () => {
    const su = setup({ screen: true, turn: 7 });
    const seen: number[][] = [];
    const real = su.real!;
    const d = real.delay.bind(real);
    real.delay = (n, ...rest) => {
      seen.push([su.state.peek(TU + 1), su.state.peek(UN + 23)]);
      d(n, ...rest);
    };
    const b = real.boxAt.bind(real);
    real.boxAt = (l, t, r, bt) => {
      if (l === 5) seen.push([su.state.peek(TU + 1), su.state.peek(UN + 23)]);
      b(l, t, r, bt);
    };
    run(su);
    expect(seen).toEqual([[1, 0], [1, 1]]);
  });
});

/** A unit at (x, y) with a slot, for recovery and OP. */
interface Placed extends UnitFields {
  u: number;
}
function units(st: StateBlock, list: Placed[]): void {
  for (const p of list) unit(st, p.u, { troops: 10, ...p });
}

describe('module S: recovery', () => {
  /** Recovery's new fatigue for one unit, alone on the map; turn 8 unless given. */
  function recover(f: UnitFields, o: { turn?: number; zoc?: boolean; terrain?: number; home?: [number, number] } = {}) {
    const at = f.at ?? [20, 20];
    const su = setup({ turn: o.turn ?? 8, limit: 200, zoc: o.zoc ? [[f.owner ?? 0, at[0], at[1]]] : [] }, (st) => {
      unit(st, 0, { troops: 10, slot: 0, ordinal: 3, ...f, at });
      if (o.terrain !== undefined) terrainAt(st, at[0], at[1], o.terrain);
      if (o.home) {
        st.poke(NA + 84 + (f.nation ?? 27), o.home[0]);
        st.poke(NA + 85 + (f.nation ?? 27), o.home[1]);
      }
    });
    run(su);
    const a5 = su.state.peek(arr(5, 0));
    return { fatigue: Math.floor(a5 / 10), ordinal: a5 % 10, su };
  }

  it('no nation: pct 100, divisor 1: f = fatigue − 1 − 2 × op', () => {
    expect(recover({ fatigue: 20, op: 6, owner: 1, type: 2 })).toMatchObject({ fatigue: 7, ordinal: 3 });
    expect(recover({ fatigue: 20, op: 6, owner: 0 }).fatigue).toBe(7);
  });

  it('in an enemy zone of control: op × 1, not × 2', () => {
    expect(recover({ fatigue: 20, op: 6, owner: 1 }, { zoc: true }).fatigue).toBe(13);
    expect(recover({ fatigue: 20, op: 6, owner: 1, moved: 1, onPatrol: 1 }).fatigue).toBe(7); // bits 6 and 7 not OP
  });

  it('never below 0', () => {
    expect(recover({ fatigue: 3, op: 9, owner: 1 }).fatigue).toBe(0);
    expect(recover({ fatigue: 0, op: 0, owner: 1 }).fatigue).toBe(0);
  });

  it('a nation: distance home, far nations halved, rough +20, the Highlord\'s (30 − turn), clamped 33–100', () => {
    // Whitestone, nation 0, 10 squares from home: pct 80; op 10 × 2 = 20; share 16; f = 24 − 16.
    expect(recover({ fatigue: 25, op: 10, owner: 1, nation: 0, at: [20, 20] }, { home: [30, 25] }).fatigue).toBe(8);
    // dist from |y|: (21, 32): 12 → pct 76; share 15.2 → 15; f = 24 − 15.
    expect(recover({ fatigue: 25, op: 10, owner: 1, nation: 0, at: [20, 20] }, { home: [21, 32] }).fatigue).toBe(9);
    // far (nation 3): dist 5 → pct 90; share 18.
    expect(recover({ fatigue: 25, op: 10, owner: 1, nation: 3, at: [20, 20] }, { home: [30, 25] }).fatigue).toBe(6);
    // far, odd: dist 11 → INT(5.5) = 5.
    expect(recover({ fatigue: 25, op: 10, owner: 1, nation: 8, at: [20, 20] }, { home: [31, 25] }).fatigue).toBe(6);
    // rough (terrain 14): pct 100.
    expect(recover({ fatigue: 25, op: 10, owner: 1, nation: 0, at: [20, 20] }, { home: [30, 25], terrain: 14 }).fatigue).toBe(4);
    // terrain 17 is not rough.
    expect(recover({ fatigue: 25, op: 10, owner: 1, nation: 0, at: [20, 20] }, { home: [30, 25], terrain: 17 }).fatigue).toBe(8);
    // Highlord, turn 8: 100 − 20 − 22 = 58; share 11.6 → 11.
    expect(recover({ fatigue: 25, op: 10, owner: 0, nation: 0, at: [20, 20] }, { home: [30, 25] }).fatigue).toBe(13);
    // Highlord, turn 33: −(−3) adds: 100 − 0 + 3 = 103 → 100.
    expect(recover({ fatigue: 25, op: 10, owner: 0, nation: 0, at: [20, 20] }, { home: [20, 20], turn: 33 }).fatigue).toBe(4);
    // Clamped to 33: 40 squares: 100 − 80 = 20 → 33; share 6.6 → 6.
    expect(recover({ fatigue: 25, op: 10, owner: 1, nation: 0, at: [60, 20] }, { home: [20, 20] }).fatigue).toBe(18);
    // pct 34 is kept: 33 squares: 100 − 66 = 34; share 6.8 → 6.
    expect(recover({ fatigue: 25, op: 10, owner: 1, nation: 0, at: [53, 20] }, { home: [20, 20] }).fatigue).toBe(18);
    // pct 120 (at home, rough) capped at 100: share 20, not 24.
    expect(recover({ fatigue: 25, op: 10, owner: 1, nation: 0, at: [20, 20] }, { home: [20, 20], terrain: 14 }).fatigue).toBe(4);
    // pct 33 exactly kept: Highlord, turn 29, 33 squares: 100 − 66 − 1 = 33; op 15: share 9.9 → 9.
    expect(recover({ fatigue: 25, op: 15, owner: 0, nation: 0, at: [53, 20] }, { home: [20, 20], turn: 29 }).fatigue).toBe(15);
    // nation 24 is a nation; 25 is not (pct 100).
    expect(recover({ fatigue: 25, op: 10, owner: 1, nation: 24, at: [60, 20] }, { home: [20, 20] }).fatigue).toBe(18);
    expect(recover({ fatigue: 25, op: 10, owner: 1, nation: 25, at: [60, 20] }, { home: [20, 20] }).fatigue).toBe(4);
  });

  it('the divisor by type', () => {
    const f = (type: number) => recover({ fatigue: 25, op: 10, owner: 1, nation: 0, type, at: [20, 20] }, { home: [20, 20] }).fatigue;
    // share 20; divisor 1 → 4; 2 → 14; 10 → 22; 4 → 19.
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(f)).toEqual([4, 14, 22, 19, 19, 19, 4, 14, 4, 4, 4, 4]);
    // A fleet's divisor is 10, not 9: share 18 → 1.
    expect(recover({ fatigue: 25, op: 9, owner: 1, nation: 0, type: 2, at: [20, 20] }, { home: [20, 20] }).fatigue).toBe(23);
    // With no nation, divisor 1 whatever the type.
    expect(recover({ fatigue: 25, op: 10, owner: 1, nation: 27, type: 2 }).fatigue).toBe(4);
  });

  it('every rough terrain: 9, 14, 15, 16, 18', () => {
    for (const t of [9, 14, 15, 16, 18, 13, 17, 19]) {
      const rough = [9, 14, 15, 16, 18].includes(t);
      // 100 + rough − 2 × 10 = 80 or 100.
      expect(recover({ fatigue: 25, op: 10, owner: 1, nation: 0, at: [20, 20] }, { home: [30, 20], terrain: t }).fatigue).toBe(rough ? 4 : 8);
    }
  });

  it('every far nation: 3, 8, 10, 11, 14, 15, 17, 18', () => {
    for (let n = 0; n <= 24; n++) {
      const far = [3, 8, 10, 11, 14, 15, 17, 18].includes(n);
      // dist 20 → 20 or 10: pct 60 or 80; share 12 or 16.
      expect(recover({ fatigue: 25, op: 10, owner: 1, nation: n, at: [20, 20] }, { home: [40, 20] }).fatigue).toBe(far ? 8 : 12);
    }
  });

  it('skipped on turn 1 and in winter; x above 69 skipped', () => {
    expect(recover({ fatigue: 20, op: 6, owner: 1 }, { turn: 1 }).fatigue).toBe(20);
    expect(recover({ fatigue: 20, op: 6, owner: 1 }, { turn: 10 }).fatigue).toBe(20);
    expect(recover({ fatigue: 20, op: 6, owner: 1 }, { turn: 11 }).fatigue).toBe(7);
    expect(recover({ fatigue: 20, op: 6, owner: 1, at: [70, 5] }).fatigue).toBe(20);
    expect(recover({ fatigue: 20, op: 6, owner: 1, at: [69, 5] }).fatigue).toBe(7);
  });

  it('the zone of control asked for each unit with a slot and x ≤ 69, in order, with its owner', () => {
    const su = setup({ turn: 8 }, (st) =>
      units(st, [
        { u: 3, slot: 0, owner: 1, at: [5, 6], type: 2 },
        { u: 7, slot: 1, owner: 0, at: [70, 6], type: 2 },
        { u: 9, slot: 1, owner: 1, at: [8, 9], type: 2 },
        { u: 12, owner: 0, type: 2 },
      ]),
    );
    run(su);
    expect(su.ev.filter((e) => e[0] === 'zoc')).toEqual([['zoc', 1, 5, 6], ['zoc', 1, 8, 9]]);
  });
});

describe('module S: forts and OP', () => {
  /** One unit's fort, its draws and its new OP field. */
  function fortOf(f: UnitFields, o: { rnd?: number[]; terrain?: number; zoc?: boolean; turn?: number; keyed?: boolean } = {}) {
    const at = f.at ?? [20, 20];
    const su = setup({ turn: o.turn ?? 2, rnd: o.rnd ?? [], keyed: o.keyed ?? false, zoc: o.zoc ? [[f.owner ?? 0, at[0], at[1]]] : [] }, (st) => {
      unit(st, 0, { troops: 10, slot: 0, race: 9, ...f, at });
      if (o.terrain !== undefined) terrainAt(st, at[0], at[1], o.terrain);
    });
    run(su);
    const a4 = su.state.peek(arr(4, 0));
    return { fort: Math.floor(a4 / 32), race: a4 % 32, draws: su.drawn.length, a2: su.state.peek(arr(2, 0)), su };
  }

  it('a still unit (OP left ≥ base 6): r ≤ 90 builds; q > 60 builds two', () => {
    expect(fortOf({ op: 6, fort: 1 }, { rnd: [R(89), R(60)] })).toMatchObject({ fort: 3, race: 9, draws: 2 });
    expect(fortOf({ op: 6, fort: 1 }, { rnd: [R(89), R(59)] })).toMatchObject({ fort: 2, draws: 2 });
    expect(fortOf({ op: 6, fort: 1 }, { rnd: [R(91)] })).toMatchObject({ fort: 1, draws: 1 });
  });

  it('a unit that moved, OP left > 2: r ≤ 30; never two', () => {
    expect(fortOf({ op: 5, fort: 0 }, { rnd: [R(29), R(99)] })).toMatchObject({ fort: 1, draws: 2 });
    expect(fortOf({ op: 5, fort: 0 }, { rnd: [R(30)] })).toMatchObject({ fort: 0, draws: 1 });
    expect(fortOf({ op: 3, fort: 0 }, { rnd: [R(29), 0] })).toMatchObject({ fort: 1 });
  });

  it('OP left ≤ 2 and moved: only an r of 0 builds', () => {
    expect(fortOf({ op: 2, fort: 0 }, { rnd: [0, 0] })).toMatchObject({ fort: 1, draws: 2 });
    expect(fortOf({ op: 2, fort: 0 }, { rnd: [R(0)] })).toMatchObject({ fort: 0, draws: 1 });
  });

  it('capped at 7', () => {
    expect(fortOf({ op: 6, fort: 6 }, { rnd: [0, 0.99] }).fort).toBe(7);
    expect(fortOf({ op: 6, fort: 7 }, { rnd: [0, 0] }).fort).toBe(7);
  });

  it('only types 0, 1 and 8 dig in', () => {
    for (let t = 0; t <= 11; t++) {
      const r = fortOf({ op: 6, type: t }, { rnd: [0, 0] });
      expect([t, r.draws, r.fort]).toEqual([t, [0, 1, 8].includes(t) ? 2 : 0, [0, 1, 8].includes(t) ? 1 : 0]);
    }
  });

  it('no fort in an enemy zone of control, nor on terrain 9, 14, 15, 16 or 18', () => {
    expect(fortOf({ op: 6 }, { zoc: true }).draws).toBe(0);
    for (const t of [9, 13, 14, 15, 16, 17, 18, 19]) {
      const r = fortOf({ op: 6 }, { terrain: t, rnd: [0, 0] });
      expect([t, r.draws]).toEqual([t, [9, 14, 15, 16, 18].includes(t) ? 0 : 2]);
    }
  });

  it('the key and the draws, in order, unit by unit', () => {
    const su = setup({ turn: 10, keyed: true, rnd: [0.99, 0, 0, 0, 0.99] }, (st) =>
      units(st, [
        { u: 4, slot: 0, owner: 0, op: 6, type: 0, at: [5, 5] },
        { u: 6, slot: 1, owner: 1, op: 4, type: 8, at: [7, 7] },
        { u: 8, slot: 2, owner: 1, op: 4, type: 2, at: [9, 9] },
      ]),
    );
    run(su);
    // Unit 4 still (6 >= base 6) builds and draws q; unit 6 moved (4 < 6): 99 > 30, no fort; unit 8 a fleet.
    expect(su.ev.filter((e) => e[0] !== 'files')).toEqual([
      ['rndKey', 'initiative', 10], ['rnd', rep(0.99)], ['rnd', 0],
      ['zoc', 0, 5, 5], ['rndKey', 'dig in', 10, 4], ['rnd', 0], ['rnd', 0],
      ['zoc', 1, 7, 7], ['rndKey', 'dig in', 10, 6], ['rnd', rep(0.99)],
    ]);
    expect(su.state.peek(arr(4, 4))).toBe(32);
    expect(su.state.peek(arr(4, 6))).toBe(0);
  });

  it('the zone of control for the forts, in order: types 0, 1, 8 with x not 255 (70 up included)', () => {
    const su = setup({ turn: 10 }, (st) =>
      units(st, [
        { u: 1, slot: 0, owner: 0, op: 6, type: 0, at: [71, 5] },
        { u: 2, slot: 1, owner: 0, op: 6, type: 1, at: [255, 5] },
        { u: 3, slot: 2, owner: 1, op: 6, type: 3, at: [3, 4] },
        { u: 4, slot: 3, owner: 1, op: 6, type: 8, at: [6, 7] },
      ]),
    );
    run(su);
    // Winter: no recovery. Unit 1 at (71, 5), unit 4 at (6, 7).
    expect(su.ev.filter((e) => e[0] === 'zoc')).toEqual([['zoc', 0, 71, 5], ['zoc', 1, 6, 7]]);
  });

  it('OP: base × (5 ÷ 4 for the favoured side) × scale ÷ 10, clamped 3–60; the quest bit kept, moved cleared', () => {
    // Turn 10 (winter): side stays the initiative's (0 on these draws), so the Highlord is favoured either way.
    const op = (u: number, f: UnitFields, m = 0) => {
      const su = setup({ turn: 10, m, rnd: [0.99, 0] }, (st) => unit(st, u, { troops: 10, slot: 0, type: 2, op: 1, moved: 1, ...f }));
      run(su);
      return su.state.peek(arr(2, u));
    };
    expect(op(0, { owner: 0 })).toBe(7); // 6 × 1.25 = 7.5 → 7
    expect(op(0, { owner: 1 })).toBe(6);
    expect(op(0, { owner: 1, onPatrol: 1 })).toBe(128 + 6);
    expect(op(0, { owner: 1 }, 7)).toBe(7); // 6 × 1.2 = 7.2
    expect(op(0, { owner: 1 }, 8)).toBe(4); // 6 × 0.8 = 4.8
    expect(op(0, { owner: 0 }, 7)).toBe(8); // 7 × 1.2 = 8.4
    expect(op(92, { owner: 1 }, 8)).toBe(3); // 3 × 0.8 = 2.4 → 3
    expect(op(213, { owner: 0 })).toBe(60); // 60 × 1.25 = 75 → 60
    expect(op(213, { owner: 1 }, 7)).toBe(60); // 72 → 60
    expect(op(29, { owner: 0 }, 8)).toBe(15); // 16 × 1.25 = 20; × 0.8 unrounded = 15.99… → 15
  });

  it('no OP for units without a slot or with x 255', () => {
    const su = setup({ turn: 10 }, (st) => {
      unit(st, 0, { troops: 10, op: 1, moved: 1 });
      unit(st, 1, { troops: 10, slot: 0, op: 1, moved: 1, type: 2, at: [255, 3] });
      unit(st, 2, { troops: 10, slot: 1, op: 1, moved: 1, type: 2, at: [254, 3] });
    });
    run(su);
    expect(su.state.peek(arr(2, 0))).toBe(65);
    expect(su.state.peek(arr(2, 1))).toBe(65);
    expect(su.state.peek(arr(2, 2))).toBe(7);
  });

  it('every unit\'s base OP from the DATA', () => {
    const su = setup({ turn: 10, rnd: [0.99, 0] }, (st) => {
      for (let u = 0; u <= 254; u++) unit(st, u, { troops: 1, slot: u % 150, owner: u < 150 ? 1 : 0, type: 2, at: [255, 255] });
      // Give each a square that is not 255.
      for (let u = 0; u <= 254; u++) st.poke(UD + 4 * ((u % 150) + 180 * (u < 150 ? 1 : 0)), 200);
    });
    run(su);
    for (let u = 0; u <= 254; u++) {
      const fav = u < 150 ? 0 : 1; // Highlord favoured (side 0)
      let op = Math.floor(BASE[u]! * (fav ? 1.25 : 1));
      op = Math.max(3, Math.min(60, op));
      expect([u, su.state.peek(arr(2, u))]).toEqual([u, op]);
    }
  });
});

describe('module S: the initiative fix (the favoured side)', () => {
  /** Turn 7 (Whitestone has the initiative); the last unit with a slot is the Highlord's. */
  function favoured(o: { initiative?: boolean; originalBugs?: boolean; turn?: number }) {
    const su = setup({ turn: o.turn ?? 7, ...o }, (st) => {
      unit(st, 0, { troops: 10, slot: 0, owner: 1, type: 2, at: [5, 5] });
      unit(st, 1, { troops: 10, slot: 0, owner: 0, type: 2, at: [80, 5] }); // x > 69: still sets side
    });
    run(su);
    return [su.state.peek(arr(2, 0)), su.state.peek(arr(2, 1))];
  }

  it('fixed (the default): the side with the initiative, TU+1', () => {
    expect(favoured({})).toEqual([7, 6]);
    expect(favoured({ initiative: true })).toEqual([7, 6]);
  });

  it('unfixed: the owner of the last unit with a slot', () => {
    expect(favoured({ initiative: false })).toEqual([6, 7]);
    expect(favoured({ originalBugs: true })).toEqual([6, 7]);
  });

  it('unfixed, recovery skipped (winter): the initiative side as step 7 left it', () => {
    // Turn 10 with draws giving the Highlord (side 0): favoured 0 either way.
    const su = setup({ turn: 10, initiative: false, rnd: [0.99, 0] }, (st) => {
      unit(st, 0, { troops: 10, slot: 0, owner: 1, type: 2, at: [5, 5] });
      unit(st, 1, { troops: 10, slot: 0, owner: 0, type: 2, at: [5, 6] });
    });
    run(su);
    expect([su.state.peek(arr(2, 0)), su.state.peek(arr(2, 1))]).toEqual([6, 7]);
    const su2 = setup({ turn: 10, initiative: false, rnd: [0, 0.99] }, (st) => {
      unit(st, 0, { troops: 10, slot: 0, owner: 1, type: 2, at: [5, 5] });
      unit(st, 1, { troops: 10, slot: 0, owner: 0, type: 2, at: [5, 6] });
    });
    run(su2);
    expect(su2.state.peek(TU + 1)).toBe(1);
    expect([su2.state.peek(arr(2, 0)), su2.state.peek(arr(2, 1))]).toEqual([7, 6]);
  });
});

describe('module S: GAME OVER', () => {
  it('without play-on: the score screen\'s result line, the same wait for ever, no return', () => {
    const su = setup({ screen: true, turn: 31, limit: 30, playOnOffered: true });
    const r = run(su, [SP, SP, 67, 99, 13]);
    expect(r.waits).toEqual([
      { kind: 'space', screen: 'countries' },
      { kind: 'space', screen: 'game over' },
      { kind: 'space', screen: 'game over' },
      { kind: 'space', screen: 'game over' },
      { kind: 'space', screen: 'game over' },
      { kind: 'space', screen: 'game over' },
    ]);
    expect(Object.keys(r.waits[1]!)).toEqual(['kind', 'screen']);
    expect(r.next).toBeUndefined();
    expect(su.said).toEqual(['SCORE: 0', 'STALEMATE!!  GAME OVER.']);
    const i = su.log.findIndex((c) => c[1] === '--------- ---- ---- ----- ---- -----');
    const tail = su.log.slice(i);
    expect(tail.slice(-5)).toEqual([['vtab', 23], ['htab', 3], ['inverse'], ['print', 'STALEMATE!!'], ['print', '  GAME OVER.']]);
    expect(su.log.some((c) => c[1] === 'PRESS <SPACE> TO CONTINUE' && su.log.indexOf(c) > i)).toBe(false);
  });

  for (const [limit, offered] of [[0, true], [1, true], [2, false], [200, true]] as const) {
    it(`limit ${limit}${offered ? ', play-on offered' : ', not offered'}: no offer`, () => {
      const su = setup({ turn: limit + 1 > 31 ? 201 : limit === 2 ? 31 : 12, limit, playOnOffered: offered });
      const r = run(su, [SP, 67, 99]);
      expect(r.waits.slice(1)).toEqual([0, 1, 2].map(() => ({ kind: 'space', screen: 'game over' })));
      expect(r.next).toBeUndefined();
    });
  }

  it('the result by the shown score', () => {
    const w = setup({ turn: 12, limit: 1 });
    run(w, [SP]);
    expect(w.said[1]).toBe('WHITESTONE VICTORIOUS!!  GAME OVER.');
    const h = setup({ turn: 12, limit: 0 });
    run(h, [SP]);
    expect(h.said[1]).toBe('HIGHLORD VICTORIOUS!!  GAME OVER.');
  });

  it('with play-on (limit 2, offered): C or c restores the snapshot, TU+3 = 200, playOn, returns 16', () => {
    for (const c of [67, 99]) {
      const su = setup({ turn: 31, limit: 2, playOnOffered: true, m: 3, rnd: [0.99] }, (st) => {
        unit(st, 0, { troops: 300, slot: 0, quality: 2, at: [5, 5] });
        st.poke(TU + 332, 0);
        st.poke(0xfca7, 11);
        for (let i = 0; i < 48; i++) st.poke(NA + i, 77);
      });
      const before = Uint8Array.from(su.state.bytes);
      const block = su.state;
      let played = 0;
      su.ctx.playOn = () => {
        played++;
        expect(su.state.peek(TU + 3)).toBe(200);
      };
      const r = run(su, [SP, 32, 65, c, SP]);
      expect(r.waits.slice(1)).toEqual([
        { kind: 'space', screen: 'game over', playOn: true },
        { kind: 'space', screen: 'game over', playOn: true },
        { kind: 'space', screen: 'game over', playOn: true },
      ]);
      expect(Object.keys(r.waits[1]!)).toEqual(['kind', 'screen', 'playOn']);
      expect(r.next).toBe(Module.Messages);
      expect(r.keysLeft).toBe(1);
      expect(played).toBe(1);
      expect(su.ctx.state).toBe(block);
      const expected = Uint8Array.from(before);
      expected[TU + 3 - 0xd000] = 200;
      expect(su.state.bytes).toEqual(expected);
      expect(su.drawn).toEqual([rep(0.99)]); // the modifier's draw only
    }
  });

  it('with play-on and no playOn handler: still returns 16', () => {
    const su = setup({ turn: 31, limit: 2, playOnOffered: true, screen: true });
    const r = run(su, [SP, 67]);
    expect(r.next).toBe(Module.Messages);
    // No screen action after the key.
    const n = su.log.length;
    expect(su.log[n - 1]).toEqual(['print', '  GAME OVER.']);
  });

  it('the GAME OVER state without the offer: the modifier, tallies, score and $FCA7 39 kept; nothing after', () => {
    const su = setup({ turn: 31, limit: 30, m: 3, rnd: [0.99] }, (st) => {
      unit(st, 0, { troops: 300, slot: 0, quality: 2, at: [5, 5], op: 1 });
      st.poke(TU + 332, 0);
      st.poke(TU + 333, 9);
      st.poke(SL, 0);
    });
    run(su, [SP, SP]);
    expect(su.state.peek(arr(1, 0))).toBe(128 + 45);
    expect(word(su.state, NA)).toBe(300);
    expect(word(su.state, TU + 4)).toBe(29700);
    expect(su.state.peek(0xfca7)).toBe(39);
    expect(su.state.peek(TU + 333)).toBe(9); // step 6 not reached
    expect(su.state.peek(arr(2, 0))).toBe(1); // nor step 9
  });

  it('the snapshot is taken only with the offer', () => {
    const spy = vi.spyOn(Uint8Array, 'from');
    run(setup({ turn: 31, limit: 30, playOnOffered: true }), [SP, SP]);
    const without = spy.mock.calls.length;
    spy.mockClear();
    run(setup({ turn: 31, limit: 2, playOnOffered: true }), [SP, 67]);
    expect(spy.mock.calls.length).toBeGreaterThan(without);
  });
});

describe('module S: with and without a screen, the same', () => {
  it('the state, the draws, the waits and the return match', () => {
    const prep = (st: StateBlock) => {
      units(st, [
        { u: 0, slot: 0, owner: 0, op: 6, type: 0, at: [5, 5], fatigue: 25, nation: 2 },
        { u: 1, slot: 0, owner: 1, op: 2, type: 1, at: [9, 9], fatigue: 20, nation: 4 },
        { u: 2, slot: 1, owner: 1, op: 9, type: 8, at: [12, 9], fatigue: 9, nation: 27 },
      ]);
      setStatus(st, 2, 0);
      setStatus(st, 4, 1);
      st.poke(TU + 333, 1);
    };
    const a = setup({ turn: 9, m: 4 }, prep);
    const ra = run(a);
    const b = setup({ turn: 9, m: 4, screen: true }, prep);
    const rb = run(b);
    expect(ra).toEqual(rb);
    expect(a.drawn).toEqual(b.drawn);
    expect(a.ev).toEqual(b.ev);
    expect(a.state.bytes).toEqual(b.state.bytes);
  });
});
