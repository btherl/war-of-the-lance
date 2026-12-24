// Module P, the news, checked against docs/rules/messages.md: P's DATA read once before
// anything else (and the throw without files); every screen call in order (the frame, the title,
// the picture, the date, each panel's text, the space wait); the waits as literals (fields and
// their order, `animate` with a screen only); the fallen nations and `say`, with the eleventh's
// throw; the desertion; the two events and the lists their lines come from; TU+1, the end test,
// the counts by country (the country map's decoding), the advance's and the modifier's draws in
// order with their stored values at the boundaries, UN+28; `afterNews`; the pictures' init and
// steps; the state block and main memory P leaves; and the same waits, draws and writes headless.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FileSource, KeyWait, ScreenApi } from '../../engine/api';
import { fac } from '../../engine/applesoft/fac';
import type { ModuleContext } from '../../engine/rules/context';
import { Module } from '../../engine/rules/context';
import { COUNTRY_DATA, COUNTRY_INDEX, NA, StateBlock, TU, UD, UN, WL2_WORDS } from '../../engine/state/block';
import { NEW_MODULES } from '../index';
import { runModule, testContext } from '../testing/context';
import { countryAt, turnMessages } from './messages';

type Call = unknown[];

/** Where the pictures' calls are logged; their own screen calls are not (but delay is). */
const hook = vi.hoisted(() => ({ log: undefined as unknown[][] | undefined, quiet: 0 }));

vi.mock('../screen/pictures', async (importOriginal) => {
  const real = await importOriginal<typeof import('../screen/pictures')>();
  return {
    ...real,
    createPictures: (screen: ScreenApi) => {
      hook.log?.push(['createPictures']);
      const p = real.createPictures(screen);
      const quietly = (f: () => void) => {
        hook.quiet++;
        try {
          f();
        } finally {
          hook.quiet--;
        }
      };
      return {
        init(e: number) {
          hook.log?.push(['init', e]);
          quietly(() => p.init(e));
        },
        step() {
          hook.log?.push(['step']);
          quietly(() => p.step());
        },
      };
    },
  };
});

const SP = 32;
const KEY_A = 65;
const SEASONS = ['MAR/APR', 'MAY/JUN', 'JUL/AUG', 'SEP/OCT', 'WINTER'];

// ---- P's file: made-up DATA in the compiled layout -----------------------------------------

/** Each event's number of lines: events 0-29 make 175 lines, 30-61 make 169. */
const EVENT_LINES: number[] = (() => {
  const a = [1, 8];
  for (let i = 0; i < 28; i++) a.push(i < 26 ? 6 : 5);
  a.push(8, 1);
  for (let i = 0; i < 30; i++) a.push(i < 10 ? 6 : 5);
  return a;
})();
const FIRST: number[] = EVENT_LINES.reduce<number[]>((acc, n) => (acc.push(acc[acc.length - 1]! + n), acc), [0]);

const P_BASE = 19100;
function pFile(): Uint8Array {
  const items = [...FIRST.map(String), ...SEASONS, ''];
  const text = items.join(',');
  const f = new Uint8Array(0x40 + text.length + 1 + 16);
  const ptr = P_BASE + 0x40;
  f[0x15] = ptr & 0xff;
  f[0x16] = ptr >> 8;
  for (let i = 0; i < text.length; i++) f[0x40 + i] = text.charCodeAt(i) | 0x80;
  f[0x40 + text.length] = 0;
  return f;
}
const P_FILE = pFile();

// ---- The string lists in memory (made up, 255-ended, in high ASCII) -------------------------

const high = (t: string): number[] => [...t].map((c) => c.charCodeAt(0) | 0x80);
const nationName = (n: number) => `NAT${n}`;
/** Event line j: 36 characters for lines 0-174, so that line 175 starts at 32075. */
const eventLine = (j: number) => (j < 175 ? `LINE ${String(j).padStart(3, '0')}`.padEnd(36, '.') : `LATER ${j}`);

function writeList(put: (a: number, v: number) => void, at: number, texts: string[]): void {
  let a = at;
  for (const t of texts) {
    for (const b of high(t)) put(a++, b);
    put(a++, 255);
  }
}

function writeLists(state: StateBlock, ram?: Uint8Array): void {
  writeList((a, v) => state.poke(a, v), NA, Array.from({ length: 30 }, (_, n) => nationName(n)));
  writeList((a, v) => state.poke(a, v), WL2_WORDS, ['HIGHLORD', 'WHITESTONE']);
  if (ram) writeList((a, v) => (ram[a] = v), 25600, Array.from({ length: 344 }, (_, j) => eventLine(j)));
}

// ---- Setting up a start of P ---------------------------------------------------------------

/** The screen, every method call logged (with its arguments) before it is made. */
function logged(screen: ScreenApi, log: Call[]): ScreenApi {
  return new Proxy(screen, {
    get(target, prop) {
      const v = Reflect.get(target, prop, target) as unknown;
      if (typeof v === 'function' && typeof prop === 'string') {
        return (...args: unknown[]) => {
          if (hook.quiet === 0 || prop === 'delay') log.push([prop, ...args]);
          return (v as (...a: unknown[]) => unknown).apply(target, args);
        };
      }
      return v;
    },
  });
}

interface SetupOpts {
  screen?: boolean;
  turn?: number;
  /** TU+3 (3 when not given: the game goes on). */
  tu3?: number;
  fallen?: number[];
  desert?: number;
  events?: [number, number];
  /** The values the module's RND gives, in order (the real RND after them). */
  rnd?: number[];
  seed?: number;
  say?: boolean;
  noFiles?: boolean;
}

function setup(o: SetupOpts = {}) {
  const state = new StateBlock();
  state.poke(TU, o.turn ?? 7);
  state.poke(TU + 1, 1);
  state.poke(TU + 3, o.tu3 ?? 3);
  for (let i = 0; i < 20; i++) state.poke(TU + 6 + i, 255);
  (o.fallen ?? []).forEach((n, i) => state.poke(TU + 6 + i, n));
  state.poke(UN + 1, o.desert ?? 0);
  state.poke(UN + 10, o.events?.[0] ?? 255);
  state.poke(UN + 11, o.events?.[1] ?? 255);
  // Every Highlord slot off the map unless a test says otherwise.
  state.poke(TU + 332, 179);
  for (let s = 0; s <= 179; s++) state.poke(UD + s * 4, 255);
  const log: Call[] = [];
  hook.log = log;
  const { ctx, draws } = testContext({ state, screen: o.screen ?? true, seed: o.seed ?? 5 });
  let real: ScreenApi | undefined;
  writeLists(state);
  if (ctx.screen) {
    real = ctx.screen;
    writeLists(state, real.ram);
    real.ram[0x32] = 255; // normal video
    ctx.screen = logged(real, log);
  }
  if (!o.noFiles) {
    ctx.files = ((name: string) => {
      log.push(['files', name]);
      if (name !== 'P') throw new Error(`no ${name}`);
      return P_FILE;
    }) as FileSource;
  }
  if (o.say ?? true) ctx.say = (t: string) => void log.push(['say', t]);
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

function run(su: Setup, keys: number[], entry: { fromMap?: boolean; afterNews?: boolean } = {}) {
  hook.log = su.log;
  return runModule(turnMessages, su.ctx, keys, entry);
}

/** The log less the files, the pictures' making and `say`. */
const screenLog = (log: Call[]) => log.filter((c) => !['files', 'createPictures', 'say'].includes(c[0] as string));

// ---- Expected screen calls ------------------------------------------------------------------

const win = (l: number, w: number, t: number, b: number): Call[] => [['poke', 32, l], ['poke', 33, w], ['poke', 34, t], ['poke', 35, b]];
const at = (r: number, c: number): Call[] => [['vtab', r], ['htab', c]];
const ln = (t: string): Call[] => [['print', t], ['cr']];
const list = (lo: number, hi: number, i: number): Call[] => [['poke', 0, i], ['poke', 44, lo], ['poke', 45, hi], ['call', 3537]];
const nation = (n: number) => list(133, 228, n);

function frameLog(turn: number): Call[] {
  const d = turn - 1;
  return [
    ['home'], ['call', 3528], ...win(1, 39, 1, 23), ['home'], ['call', 3528],
    ['boxAt', 0, 0, 39, 23], ['boxAt', 0, 0, 39, 12], ['boxAt', 25, 0, 39, 12],
    ...at(3, 5), ...ln('WAR OF THE LANCE'),
    ['init', 17009], ['step'],
    ...at(5, 7), ['print', SEASONS[((d % 5) + 5) % 5]], ['print', ' '], ['num', 348 + Math.floor(d / 5)], ['cr'],
  ];
}
const END: Call[] = [...win(0, 40, 0, 24), ['home'], ['call', 3528]];
const WAIT_OPEN: Call[] = [['inverse'], ...at(11, 3), ['print', 'PRESS <SPACE> TO EXIT']];
const KEY: Call[] = [['step'], ['delay', 500]];
const WAIT_CLOSE: Call[] = [['normal'], ...at(11, 3), ['spc', 21], ...win(1, 39, 13, 23), ['home'], ['call', 3528], ['normal']];
/** A space wait answered by `keys` (the last one space). */
const waitLog = (keys = 1): Call[] => [...WAIT_OPEN, ...Array.from({ length: keys }, () => KEY).flat(), ...WAIT_CLOSE];

const space = (screen: string) => ({ kind: 'space', screen });
/** The waits, as JSON (so without `animate`). */
const json = (ws: KeyWait[]) => JSON.parse(JSON.stringify(ws)) as unknown[];

/** 100 times RND, stored. */
const R = (v: number) => fac(v).mul(100).st();

/**
 * An RND value whose stored R is p while 100 times it, exactly, is on the side `dir` of p
 * (0: p / 100 itself, which must be an Applesoft number).
 */
function rndFor(p: number, dir: -1 | 0 | 1 = 0): number {
  const target = p / 100;
  if (dir === 0) {
    if (R(target) !== p || 100 * target !== p) throw new Error(`${p} / 100 is not exact`);
    return target;
  }
  const ulp = 2 ** (Math.floor(Math.log2(target)) - 31);
  const v0 = Math.round(target / ulp) * ulp;
  for (let k = -4; k <= 4; k++) {
    const v = v0 + k * ulp;
    if (R(v) === p && Math.sign(100 * v - p) === dir) return v;
  }
  throw new Error(`no RND value for ${p}, ${dir}`);
}
/** x as an Applesoft number (a 32-bit mantissa), as every RND value is. */
function rep(x: number): number {
  if (x === 0) return 0;
  const ulp = 2 ** (Math.floor(Math.log2(x)) - 31);
  return Math.round(x / ulp) * ulp;
}
/** RND values whose R is clearly p (for when the boundary does not matter). */
const about = (p: number) => rep((p + 0.25) / 100);

/** RND values for no report and no modifier. */
const QUIET = [about(99), about(99)];

beforeEach(() => {
  hook.log = undefined;
  hook.quiet = 0;
});

// ---- The tests -----------------------------------------------------------------------------

describe('module P: registration, the start and P\'s DATA', () => {
  it('is NEW_MODULES[Module.Messages], 16', () => {
    expect(Module.Messages).toBe(16);
    expect(NEW_MODULES[Module.Messages]).toBe(turnMessages);
  });

  it('does nothing until it is first resumed', () => {
    const su = setup();
    turnMessages(su.ctx, { fromMap: false, afterNews: false });
    expect(su.log).toEqual([]);
    expect(su.draws()).toBe(0);
  });

  it('reads P once, at the first resumption, before anything else; one pictures object', () => {
    const su = setup({ fallen: [3], events: [4, 40], rnd: [about(0), about(0), about(99), about(10), about(10), about(10)] });
    su.state.poke(TU + 252 + 0, 0);
    run(su, [SP, KEY_A, SP, SP, SP]);
    expect(su.log[0]).toEqual(['files', 'P']);
    expect(su.log[1]).toEqual(['createPictures']);
    expect(su.log.filter((c) => c[0] === 'files')).toHaveLength(1);
    expect(su.log.filter((c) => c[0] === 'createPictures')).toHaveLength(1);
  });

  it('headless: P read, no pictures made', () => {
    const su = setup({ screen: false, fallen: [3], rnd: QUIET });
    run(su, [SP]);
    expect(su.log.filter((c) => c[0] !== 'say')).toEqual([['files', 'P']]);
  });

  for (const screen of [true, false]) {
    it(`no files (${screen ? 'a screen' : 'headless'}): throws having done nothing`, () => {
      const su = setup({ screen, noFiles: true, fallen: [1] });
      const before = su.state.bytes.slice();
      const ram = su.real?.ram.slice();
      expect(() => run(su, [])).toThrow();
      expect(su.log).toEqual([]);
      expect(su.draws()).toBe(0);
      expect(su.state.bytes).toEqual(before);
      if (ram) expect(su.real!.ram).toEqual(ram);
    });
  }
});

describe('module P: the frame, the title, the picture and the date', () => {
  it('game over, no news: the frame, the date, the end; 19; no draws', () => {
    const su = setup({ tu3: 2 });
    const r = run(su, []);
    expect(r.next).toBe(Module.Status);
    expect(r.waits).toEqual([]);
    expect(screenLog(su.log)).toEqual([...frameLog(7), ...END]);
    expect(su.draws()).toBe(0);
  });

  for (const t of [1, 2, 4, 5, 6, 7, 10, 11, 30, 31]) {
    const d = t - 1;
    it(`turn ${t}: ${SEASONS[d % 5]} ${348 + Math.floor(d / 5)}`, () => {
      const su = setup({ turn: t, tu3: 2 });
      run(su, []);
      expect(screenLog(su.log)).toEqual([...frameLog(t), ...END]);
    });
  }

  it('the frame in the video P finds: inverse stays inverse with no wait', () => {
    const su = setup({ tu3: 2 });
    su.real!.ram[0x32] = 63;
    run(su, []);
    expect(su.real!.ram[0x32]).toBe(63);
    expect(su.log.some((c) => c[0] === 'normal' || c[0] === 'inverse')).toBe(false);
  });

  it('headless: $FCA7 39, no screen calls', () => {
    const su = setup({ screen: false, tu3: 2 });
    su.state.poke(0xfca7, 7);
    expect(run(su, []).next).toBe(Module.Status);
    expect(su.state.peek(0xfca7)).toBe(39);
  });

  it('with a screen: $FCA7 39 from the boxes; the window 0, 40, 0, 24 at the end; $09 not written', () => {
    const su = setup({ fallen: [2], rnd: QUIET });
    su.state.poke(0xfca7, 7);
    su.real!.ram[9] = 77;
    run(su, [SP]);
    expect(su.state.peek(0xfca7)).toBe(39);
    expect([...su.real!.ram.subarray(32, 36)]).toEqual([0, 40, 0, 24]);
    expect(su.real!.ram[9]).toBe(77);
  });

  it('ignores fromMap', () => {
    const a = setup({ fallen: [1, 2], desert: 1, events: [3, 33], rnd: QUIET });
    const b = setup({ fallen: [1, 2], desert: 1, events: [3, 33], rnd: QUIET });
    const ra = run(a, [SP, SP, SP, SP]);
    const rb = run(b, [SP, SP, SP, SP], { fromMap: true });
    expect(json(rb.waits)).toEqual(json(ra.waits));
    expect(b.log).toEqual(a.log);
    expect(rb.next).toBe(ra.next);
  });
});

describe('module P: the space wait', () => {
  it('fields in order, animate with a screen; any key steps once; only space goes on; a new object each time', () => {
    const su = setup({ fallen: [4], tu3: 2 });
    const r = run(su, [KEY_A, 13, SP]);
    expect(r.next).toBe(Module.Status);
    expect(r.waits).toHaveLength(3);
    for (const w of r.waits) {
      expect(Object.keys(w)).toEqual(['kind', 'screen', 'animate']);
      expect(w.kind).toBe('space');
      expect((w as { screen: string }).screen).toBe('fallen');
      expect(typeof (w as { animate?: unknown }).animate).toBe('function');
    }
    expect(r.waits[1]).not.toBe(r.waits[0]);
    expect(r.waits[2]).not.toBe(r.waits[1]);
    expect(screenLog(su.log)).toEqual([...frameLog(7), ...at(15, 3), ...nation(4), ...ln(' HAS FALLEN!!'), ...waitLog(3), ...END]);
  });

  it('animate: the picture\'s step, then delay(500); the module never calls it unasked', () => {
    const su = setup({ fallen: [4], tu3: 2 });
    const r = run(su, []);
    const before = su.log.length;
    (r.waits[0] as { animate: () => void }).animate();
    expect(su.log.slice(before)).toEqual(KEY);
  });

  it('headless: no animate field', () => {
    const su = setup({ screen: false, fallen: [4], tu3: 2 });
    const r = run(su, [KEY_A, SP]);
    expect(r.waits).toHaveLength(2);
    for (const w of r.waits) {
      expect(Object.keys(w)).toEqual(['kind', 'screen']);
      expect('animate' in w).toBe(false);
    }
    expect(r.next).toBe(Module.Status);
  });

  it('animationSteps: 1 for the start, 1 for each key at any wait', () => {
    const su = setup({ fallen: [4], desert: 1, rnd: QUIET });
    const s0 = su.real!.animationSteps;
    run(su, [KEY_A, KEY_A, SP, SP]);
    expect(su.real!.animationSteps - s0).toBe(5);
  });

  it('INVFLG normal after a wait (from inverse)', () => {
    const su = setup({ fallen: [4], tu3: 2 });
    su.real!.ram[0x32] = 63;
    run(su, [SP]);
    expect(su.real!.ram[0x32]).toBe(255);
  });
});

describe('module P: the fallen nations', () => {
  it('each at row 15 + k, its name from the nations list, its say; one wait', () => {
    const su = setup({ fallen: [3, 0, 24], tu3: 2 });
    const r = run(su, [SP]);
    expect(json(r.waits)).toEqual([space('fallen')]);
    const body: Call[] = [];
    [3, 0, 24].forEach((n, k) => body.push(...at(15 + k, 3), ...nation(n), ...ln(' HAS FALLEN!!'), ['say', `nation ${n} HAS FALLEN!!`]));
    expect(su.log.filter((c) => c[0] !== 'files' && c[0] !== 'createPictures')).toEqual([...frameLog(7), ...body, ...waitLog(), ...END]);
  });

  it('stops at the first 255: nothing after it read', () => {
    const su = setup({ fallen: [5, 255, 6, 7], tu3: 2 });
    const r = run(su, [SP]);
    expect(json(r.waits)).toEqual([space('fallen')]);
    expect(su.log.filter((c) => c[0] === 'say')).toEqual([['say', 'nation 5 HAS FALLEN!!']]);
  });

  it('none: no wait, no say', () => {
    const su = setup({ tu3: 2 });
    const r = run(su, []);
    expect(r.waits).toEqual([]);
    expect(su.log.filter((c) => c[0] === 'say')).toEqual([]);
  });

  it('without say: the same screen and waits', () => {
    const a = setup({ fallen: [1, 2], desert: 1, tu3: 2 });
    const b = setup({ fallen: [1, 2], desert: 1, tu3: 2, say: false });
    const ra = run(a, [SP, SP]);
    const rb = run(b, [SP, SP]);
    expect(b.log).toEqual(a.log.filter((c) => c[0] !== 'say'));
    expect(json(rb.waits)).toEqual(json(ra.waits));
  });

  it('ten: rows 15-24, then the wait', () => {
    const ns = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    const su = setup({ fallen: ns, tu3: 2 });
    const r = run(su, [SP]);
    expect(json(r.waits)).toEqual([space('fallen')]);
    expect(su.log.filter((c) => c[0] === 'vtab').map((c) => c[1])).toEqual([3, 5, ...ns.map((k) => 15 + k), 11, 11]);
  });

  it('eleven with a screen: ten printed and said, then vtab(25) throws; no wait', () => {
    const ns = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const su = setup({ fallen: ns });
    const gen = turnMessages(su.ctx, { fromMap: false, afterNews: false });
    expect(() => gen.next(0)).toThrow();
    expect(su.log.filter((c) => c[0] === 'say')).toHaveLength(10);
    const last = su.log[su.log.length - 1];
    expect(last).toEqual(['vtab', 25]);
    expect(su.log.filter((c) => c[0] === 'inverse')).toEqual([]);
  });

  it('headless: all twenty said, then the wait', () => {
    const ns = Array.from({ length: 20 }, (_, i) => i);
    const su = setup({ screen: false, fallen: ns, tu3: 2 });
    const r = run(su, [SP]);
    expect(su.log.filter((c) => c[0] === 'say').map((c) => c[1])).toEqual(ns.map((n) => `nation ${n} HAS FALLEN!!`));
    expect(json(r.waits)).toEqual([space('fallen')]);
    expect(r.next).toBe(Module.Status);
  });
});

describe('module P: the desertion', () => {
  const SAY = 'THE SILVANESTI CAPITAL HAS BEEN TAKEN. SOME OF THE SILVANESTI FORCES HAVE DESERTED!';
  const TEXT: Call[] = [
    ...at(15, 3), ...ln('THE SILVANESTI CAPITAL HAS BEEN'),
    ...at(16, 3), ...ln('TAKEN. SOME OF THE SILVANESTI FORCES'),
    ...at(17, 3), ...ln('HAVE DESERTED!'),
  ];

  for (const v of [1, 255]) {
    it(`UN+1 ${v}: say, the three lines, the wait`, () => {
      const su = setup({ desert: v, tu3: 2 });
      const r = run(su, [SP]);
      expect(json(r.waits)).toEqual([space('desertion')]);
      expect(su.log.filter((c) => c[0] !== 'files' && c[0] !== 'createPictures')).toEqual([...frameLog(7), ['say', SAY], ...TEXT, ...waitLog(), ...END]);
    });
  }

  it('after the fallen nations', () => {
    const su = setup({ fallen: [9], desert: 1, tu3: 2 });
    const r = run(su, [SP, SP]);
    expect(json(r.waits)).toEqual([space('fallen'), space('desertion')]);
    expect(screenLog(su.log)).toEqual([...frameLog(7), ...at(15, 3), ...nation(9), ...ln(' HAS FALLEN!!'), ...waitLog(), ...TEXT, ...waitLog(), ...END]);
  });

  it('headless: say and the wait', () => {
    const su = setup({ screen: false, desert: 1, tu3: 2 });
    const r = run(su, [SP]);
    expect(json(r.waits)).toEqual([space('desertion')]);
    expect(su.log).toEqual([['files', 'P'], ['say', SAY]]);
  });
});

describe('module P: the news events', () => {
  const eventLog = (e: number): Call[] => {
    const out: Call[] = [];
    for (let j = FIRST[e]!; j < FIRST[e + 1]!; j++) {
      out.push(...at(14 + j - FIRST[e]!, 3), ...(e < 30 ? list(0, 100, j) : list(75, 125, j - 175)), ['cr']);
    }
    return out;
  };

  for (const [h, w] of [[0, 1], [1, 30], [29, 61], [30, 31], [12, 45], [61, 0]] as const) {
    it(`events ${h} then ${w}: their lines and lists, each with its wait`, () => {
      const su = setup({ events: [h, w], tu3: 2 });
      const r = run(su, [SP, SP]);
      expect(json(r.waits)).toEqual([space(`event ${h}`), space(`event ${w}`)]);
      expect(screenLog(su.log)).toEqual([...frameLog(7), ...eventLog(h), ...waitLog(), ...eventLog(w), ...waitLog(), ...END]);
    });
  }

  it('event 1\'s eight lines are rows 14-21; event 0 has one line', () => {
    const su = setup({ events: [1, 0], tu3: 2 });
    run(su, [SP, SP]);
    const rows = su.log.filter((c) => c[0] === 'vtab').map((c) => c[1]);
    expect(rows).toEqual([3, 5, 14, 15, 16, 17, 18, 19, 20, 21, 11, 11, 14, 11, 11]);
  });

  it('255: no event, no wait', () => {
    for (const ev of [[255, 7], [7, 255]] as [number, number][]) {
      const su = setup({ events: ev, tu3: 2 });
      const r = run(su, [SP]);
      expect(json(r.waits)).toEqual([space('event 7')]);
      expect(r.next).toBe(Module.Status);
    }
  });

  it('the lines on the text page: line 175 is event 30\'s first, from the later list', () => {
    const su = setup({ events: [30, 1], tu3: 2 });
    const r = run(su, []);
    expect(json(r.waits)).toEqual([space('event 30')]);
    const row = (cv: number) => {
      const base = 0x400 + 128 * (cv % 8) + 40 * Math.floor(cv / 8);
      return String.fromCharCode(...Array.from(su.real!.ram.subarray(base, base + 40), (b) => b & 0x7f));
    };
    expect(row(13).slice(3)).toMatch(/^LATER 175 /);
    expect(row(20).slice(3)).toMatch(/^LATER 182 /);
  });

  it('after the fallen nations and the desertion', () => {
    const su = setup({ fallen: [1], desert: 1, events: [2, 3], tu3: 2 });
    const r = run(su, [SP, SP, SP, SP]);
    expect(json(r.waits)).toEqual([space('fallen'), space('desertion'), space('event 2'), space('event 3')]);
    expect(r.next).toBe(Module.Status);
  });

  it('headless: the same waits', () => {
    const su = setup({ screen: false, events: [5, 50], tu3: 2 });
    const r = run(su, [KEY_A, SP, SP]);
    expect(json(r.waits)).toEqual([space('event 5'), space('event 5'), space('event 50')]);
  });
});

describe('module P: afterNews', () => {
  it('the frame and the date, then straight to step 7: no fallen, desertion or events, no say', () => {
    const su = setup({ fallen: [1, 2], desert: 1, events: [3, 40], rnd: QUIET });
    const r = run(su, [], { afterNews: true });
    expect(r.waits).toEqual([]);
    expect(r.next).toBe(Module.Quests);
    expect(su.log.filter((c) => c[0] === 'say')).toEqual([]);
    expect(screenLog(su.log)).toEqual([...frameLog(7), ...END]);
    expect(su.drawn).toEqual(QUIET);
    expect(su.state.peek(TU + 1)).toBe(0);
  });

  it('the advance and the modifier still come', () => {
    const su = setup({ fallen: [1], turn: 7, rnd: [about(0), about(0), about(80), about(10), about(30), about(60)] });
    su.state.poke(TU + 252, 0);
    // Five Highlord slots in nation 0 (status 50).
    putCountry(su.state, 0, [{ run: 7, code: 0 }]);
    su.state.poke(TU + 607, 50);
    for (let s = 0; s < 5; s++) slot(su.state, s, 0, s);
    const r = run(su, [SP, SP], { afterNews: true });
    expect(json(r.waits)).toEqual([space('advance'), space('modifier')]);
  });

  it('headless, game over: no waits, no draws', () => {
    const su = setup({ screen: false, fallen: [1], desert: 1, events: [3, 4], tu3: 0 });
    const r = run(su, [], { afterNews: true });
    expect(r.waits).toEqual([]);
    expect(r.next).toBe(Module.Status);
    expect(su.draws()).toBe(0);
  });
});

// ---- Step 7 --------------------------------------------------------------------------------

/** Column x's runs in the country map: the index byte, then the runs from COUNTRY_DATA + it. */
function putCountry(state: StateBlock, x: number, runs: { run: number; code: number }[], offset = 0): void {
  state.poke(COUNTRY_INDEX + x, offset);
  const base = COUNTRY_DATA + offset + (x > 39 ? 255 : 0);
  runs.forEach((r, i) => state.poke(base + i, r.run * 32 + r.code));
}

function slot(state: StateBlock, s: number, x: number, y: number): void {
  state.poke(UD + s * 4, x);
  state.poke(UD + 1 + s * 4, y);
}

describe('module P: TU+1 and the end test', () => {
  for (const tu3 of [0, 1, 2]) {
    it(`TU+3 ${tu3}: TU+1 0, return 19, no draws; UN+28 and TU+252... left`, () => {
      const su = setup({ tu3 });
      su.state.poke(UN + 28, 5);
      for (let c = 0; c < 30; c++) su.state.poke(TU + 252 + c, 9);
      const r = run(su, []);
      expect(r.next).toBe(Module.Status);
      expect(su.state.peek(TU + 1)).toBe(0);
      expect(su.state.peek(UN + 28)).toBe(5);
      for (let c = 0; c < 30; c++) expect(su.state.peek(TU + 252 + c)).toBe(9);
      expect(su.draws()).toBe(0);
    });
  }

  for (const tu3 of [3, 4, 255]) {
    it(`TU+3 ${tu3}: return 23, TU+1 0, UN+28 0, the counts cleared`, () => {
      const su = setup({ tu3, rnd: QUIET });
      su.state.poke(UN + 28, 5);
      for (let c = 0; c < 30; c++) su.state.poke(TU + 252 + c, 9);
      const r = run(su, []);
      expect(r.next).toBe(Module.Quests);
      expect(su.state.peek(TU + 1)).toBe(0);
      expect(su.state.peek(UN + 28)).toBe(0);
      for (let c = 0; c < 30; c++) expect(su.state.peek(TU + 252 + c)).toBe(0);
      expect(su.drawn).toEqual(QUIET);
    });
  }

  it('TU+1 is written after the news (it is 1 at the waits)', () => {
    const su = setup({ fallen: [1], tu3: 2 });
    run(su, []);
    expect(su.state.peek(TU + 1)).toBe(1);
  });

  it('what P leaves in the state block: only TU+1, $FCA7, TU+252-281 and UN+28', () => {
    const su = setup({ fallen: [1, 2], desert: 1, events: [3, 4], rnd: [about(0), ...Array(7).fill(about(10)), about(80), about(10), about(30), about(60)] });
    putCountry(su.state, 2, [{ run: 7, code: 6 }]);
    su.state.poke(TU + 607 + 6, 60);
    for (let s = 0; s < 6; s++) slot(su.state, s, 2, s);
    const before = su.state.bytes.slice();
    run(su, [SP, SP, SP, SP, SP, SP]);
    const changed: number[] = [];
    for (let a = 0; a < before.length; a++) if (before[a] !== su.state.bytes[a]) changed.push(0xd000 + a);
    const allowed = new Set([TU + 1, 0xfca7, UN + 28, ...Array.from({ length: 30 }, (_, c) => TU + 252 + c)]);
    expect(changed.filter((a) => !allowed.has(a))).toEqual([]);
    expect(su.state.peek(TU + 252 + 6)).toBe(6);
  });
});

describe('module P: the counts by country', () => {
  const counts = (st: StateBlock) => Array.from({ length: 30 }, (_, c) => st.peek(TU + 252 + c));

  it('slots 0 to TU+332: x 255 skipped, country 25+ skipped, status not 1 skipped', () => {
    const su = setup({ rnd: QUIET });
    const st = su.state;
    st.poke(TU + 332, 9);
    // Column 3: rows 0-4 country 2, rows 5-9 country 25, then 27 (code 31).
    putCountry(st, 3, [{ run: 4, code: 2 }, { run: 4, code: 25 }, { run: 0, code: 31 }]);
    // Column 4: rows 0-9 country 7.
    putCountry(st, 4, [{ run: 7, code: 7 }, { run: 1, code: 7 }], 10);
    // Column 5: rows 0-9 country 8.
    putCountry(st, 5, [{ run: 7, code: 8 }, { run: 1, code: 8 }], 20);
    st.poke(TU + 607 + 2, 50);
    st.poke(TU + 607 + 7, 99);
    st.poke(TU + 607 + 8, 100);
    st.poke(TU + 607 + 25, 50);
    slot(st, 0, 3, 0); // 2
    slot(st, 1, 3, 4); // 2
    slot(st, 2, 3, 5); // 25: skipped
    slot(st, 3, 4, 9); // 7
    slot(st, 4, 5, 1); // 8, status 2: skipped
    slot(st, 5, 255, 0); // off the map
    slot(st, 6, 3, 12); // 27: skipped
    slot(st, 7, 4, 2); // 7
    slot(st, 8, 3, 2); // 2
    slot(st, 9, 3, 3); // 2: the last slot, counted
    slot(st, 10, 3, 1); // past TU+332: not counted
    run(su, []);
    const want = new Array<number>(30).fill(0);
    want[2] = 4;
    want[7] = 2;
    expect(counts(st)).toEqual(want);
  });

  it('status 49 not counted, 50 counted', () => {
    const su = setup({ rnd: QUIET });
    const st = su.state;
    st.poke(TU + 332, 1);
    putCountry(st, 0, [{ run: 1, code: 1 }, { run: 0, code: 2 }]);
    st.poke(TU + 607 + 1, 49);
    st.poke(TU + 607 + 2, 50);
    slot(st, 0, 0, 0);
    slot(st, 1, 0, 2);
    run(su, []);
    expect(counts(st).slice(0, 3)).toEqual([0, 0, 1]);
  });

  it('TU+332 0: one pass (slot 0)', () => {
    const su = setup({ rnd: QUIET });
    const st = su.state;
    st.poke(TU + 332, 0);
    putCountry(st, 0, [{ run: 7, code: 4 }]);
    st.poke(TU + 607 + 4, 75);
    slot(st, 0, 0, 0);
    slot(st, 1, 0, 0);
    run(su, []);
    expect(st.peek(TU + 252 + 4)).toBe(1);
  });

  it('a 256th count throws (TU+332 255, every slot in one country)', () => {
    const su = setup({ screen: false });
    const st = su.state;
    st.poke(TU + 332, 255);
    putCountry(st, 0, [{ run: 7, code: 4 }]);
    st.poke(TU + 607 + 4, 75);
    for (let s = 0; s <= 255; s++) slot(st, s, 0, 0);
    expect(() => run(su, [])).toThrow();
  });
});

describe('module P: the country of a square', () => {
  it('runs: covered = 1 + covered + run each pass', () => {
    const st = new StateBlock();
    putCountry(st, 10, [{ run: 2, code: 5 }, { run: 0, code: 6 }, { run: 3, code: 7 }, { run: 0, code: 31 }]);
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8, 200].map((y) => countryAt(st, 10, y))).toEqual([5, 5, 5, 6, 7, 7, 7, 7, 27, 27]);
  });

  it('code 30: 15 more rows covered, country 27', () => {
    const st = new StateBlock();
    putCountry(st, 1, [{ run: 0, code: 30 }, { run: 1, code: 9 }]);
    // covered: 16 after the first, then 18; then a 0 byte (country 0).
    expect([0, 15, 16, 17, 18].map((y) => countryAt(st, 1, y))).toEqual([27, 27, 9, 9, 0]);
  });

  it('code 31 at once: 27', () => {
    const st = new StateBlock();
    putCountry(st, 2, [{ run: 7, code: 31 }]);
    expect(countryAt(st, 2, 0)).toBe(27);
  });

  it('x 40 and above: 255 more (not 256); x 39 not', () => {
    const st = new StateBlock();
    st.poke(COUNTRY_INDEX + 39, 5);
    st.poke(COUNTRY_DATA + 5, 11);
    st.poke(COUNTRY_INDEX + 40, 5);
    st.poke(COUNTRY_DATA + 5 + 255, 12);
    st.poke(COUNTRY_DATA + 5 + 256, 13);
    expect(countryAt(st, 39, 0)).toBe(11);
    expect(countryAt(st, 40, 0)).toBe(12);
  });

  it('a long column of zeros: country 0 until y', () => {
    const st = new StateBlock();
    expect(countryAt(st, 0, 255)).toBe(0);
  });
});

describe('module P: the advance', () => {
  /** n slots of the Highlord in nation c (status 50), from slot `from`. */
  function army(st: StateBlock, c: number, n: number, from = 0): void {
    putCountry(st, c, [{ run: 7, code: c }], c * 2);
    st.poke(TU + 607 + c, 50);
    for (let s = 0; s < n; s++) slot(st, from + s, c, 0);
  }

  it('the chance: R > 60 - turn × 3 (stored) means no search', () => {
    // Turn 7: 39. An R stored 39 whose exact value is above 39: the search comes.
    const v = rndFor(39, 1);
    const su = setup({ turn: 7, rnd: [v, ...Array(25).fill(about(99)), about(99)] });
    run(su, []);
    expect(su.drawn).toHaveLength(1 + 25 + 1);
    const su2 = setup({ turn: 7, rnd: [about(39), about(99)] });
    run(su2, []);
    expect(su2.drawn).toHaveLength(2);
  });

  for (const t of [1, 10, 19, 20, 21, 30]) {
    it(`turn ${t}: the limit ${60 - t * 3}`, () => {
      const lim = 60 - t * 3;
      if (lim >= 0) {
        const yes = setup({ turn: t, rnd: [lim > 0 ? rep((lim - 0.2) / 100) : 0, ...Array(26).fill(about(99))] });
        run(yes, []);
        expect(yes.drawn).toHaveLength(27);
      }
      const no = setup({ turn: t, rnd: [about(Math.max(lim, 0)), about(99)] });
      run(no, []);
      expect(no.drawn).toHaveLength(2);
    });
  }

  it('the search: one R a nation whatever the count, to the first hit; then the text\'s R', () => {
    const su = setup({ rnd: [about(0), about(99), about(99), about(10), about(10), about(10), about(99)] });
    army(su.state, 3, 5);
    army(su.state, 4, 9, 20);
    const r = run(su, [SP]);
    // chance, nations 0-3 (3 the hit: 10 - 15 < 50), the text, the modifier's chance.
    expect(su.drawn).toHaveLength(1 + 4 + 1 + 1);
    expect(json(r.waits)).toEqual([space('advance')]);
    expect(su.log.filter((c) => c[0] === 'poke' && c[1] === 0)).toEqual([['poke', 0, 3]]);
  });

  it('count 4 never hits; count 5 hits when R - 15 < 50', () => {
    const su = setup({ rnd: [about(0), ...Array(25).fill(about(0)), about(99)] });
    army(su.state, 0, 4);
    run(su, []);
    expect(su.drawn).toHaveLength(27);
    const su2 = setup({ rnd: [about(0), rndFor(65, -1), about(64), about(99), about(99)] });
    army(su2.state, 0, 5);
    army(su2.state, 1, 5, 10);
    run(su2, [SP]);
    // R stored 65 for nation 0 (exactly below 65): d = 50, no hit; nation 1 hits.
    expect(su2.drawn).toHaveLength(1 + 2 + 1 + 1);
    expect(su2.log.filter((c) => c[0] === 'poke' && c[1] === 0)).toEqual([['poke', 0, 1]]);
  });

  it('d < 50 with a larger count: 10 slots, R 79 hits (79 - 30)', () => {
    const su = setup({ rnd: [about(0), about(79), about(99), about(99)] });
    army(su.state, 0, 10);
    const r = run(su, [SP]);
    expect(json(r.waits)).toEqual([space('advance')]);
    const su2 = setup({ rnd: [about(0), about(80), ...Array(24).fill(about(99)), about(99)] });
    army(su2.state, 0, 10);
    const r2 = run(su2, []);
    expect(r2.waits).toEqual([]);
  });

  it('no hit: no report, the modifier still drawn', () => {
    const su = setup({ rnd: [about(0), ...Array(25).fill(about(99)), about(99)] });
    army(su.state, 2, 7);
    const r = run(su, []);
    expect(r.waits).toEqual([]);
    expect(su.drawn).toHaveLength(27);
    expect(r.next).toBe(Module.Quests);
  });

  const TEXTS: [string, number, (n: number) => Call[]][] = [
    ['R 75: advanced into', rndFor(75), (n) => [...ln('THE HIGHLORD DRAGONARMIES HAVE'), ...at(16, 3), ['print', 'ADVANCED INTO '], ...nation(n), ['print', '.']]],
    ['R 99: advanced into', about(99), (n) => [...ln('THE HIGHLORD DRAGONARMIES HAVE'), ...at(16, 3), ['print', 'ADVANCED INTO '], ...nation(n), ['print', '.']]],
    ['R just below 75: moved into', 0.75 - 2 ** -32, (n) => [
      ...ln('THE DRAGONARMIES HAVE MOVED INTO'), ...at(16, 3), ...nation(n), ['print', '.'], ...ln(' THEY ARE CONTINUING'),
      ...at(17, 3), ...ln('THEIR ASSAULT ON THE BRAVE'), ...at(18, 3), ...ln('WHITESTONE FORCES.')]],
    ['R 50: moved into', rndFor(50), (n) => [
      ...ln('THE DRAGONARMIES HAVE MOVED INTO'), ...at(16, 3), ...nation(n), ['print', '.'], ...ln(' THEY ARE CONTINUING'),
      ...at(17, 3), ...ln('THEIR ASSAULT ON THE BRAVE'), ...at(18, 3), ...ln('WHITESTONE FORCES.')]],
    ['R just below 50: the offensive', 0.5 - 2 ** -33, (n) => [
      ...ln('THE HIGHLORD ARMIES ARE ON THE'), ...at(16, 3), ...ln('OFFENSIVE. THEY ARE NOW IN THE'), ...at(17, 3),
      ['print', 'NATION OF '], ...nation(n), ...ln('.')]],
    ['R 25: the offensive', rndFor(25), (n) => [
      ...ln('THE HIGHLORD ARMIES ARE ON THE'), ...at(16, 3), ...ln('OFFENSIVE. THEY ARE NOW IN THE'), ...at(17, 3),
      ['print', 'NATION OF '], ...nation(n), ...ln('.')]],
    ['R just below 25: hurriedly', 0.25 - 2 ** -34, (n) => [
      ['print', 'THE WHITESTONE FORCES IN '], ...nation(n), ...at(16, 3), ...ln('ARE TRYING TO HURRIEDLY BUILD THEIR'),
      ...at(17, 3), ...ln('DEFENSIVE POSITIONS.')]],
    ['R 0: hurriedly', about(0), (n) => [
      ['print', 'THE WHITESTONE FORCES IN '], ...nation(n), ...at(16, 3), ...ln('ARE TRYING TO HURRIEDLY BUILD THEIR'),
      ...at(17, 3), ...ln('DEFENSIVE POSITIONS.')]],
  ];
  for (const [name, v, text] of TEXTS) {
    it(`the text, ${name}`, () => {
      const su = setup({ rnd: [about(0), about(99), about(10), v, about(99)] });
      army(su.state, 1, 6);
      const r = run(su, [SP]);
      expect(json(r.waits)).toEqual([space('advance')]);
      expect(screenLog(su.log)).toEqual([...frameLog(7), ...at(15, 3), ...text(1), ...waitLog(), ...END]);
    });
  }

  it('headless: the same draws and wait', () => {
    const mk = (screen: boolean) => {
      const su = setup({ screen, seed: 9, rnd: [about(0), about(99), about(10), about(40)] });
      army(su.state, 1, 6);
      return { su, r: run(su, [SP, SP]) };
    };
    const a = mk(true);
    const b = mk(false);
    expect(b.su.drawn).toEqual(a.su.drawn);
    expect(json(b.r.waits)).toEqual(json(a.r.waits));
    expect(b.su.state.bytes.slice(0, 0x2ca7)).toEqual(a.su.state.bytes.slice(0, 0x2ca7));
  });
});

describe('module P: the modifier', () => {
  /** rnd for: no report, the modifier's chance, k, the side. */
  const mod = (k: number, side: number, chance = about(10)) => [about(99), chance, k, side];

  it('R > 80 (stored): no modifier, one draw; R stored 80 from above: a modifier', () => {
    const su = setup({ rnd: [about(99), rndFor(80, 1), about(10), about(10)] });
    su.state.poke(UN + 28, 9);
    const r = run(su, [SP]);
    expect(su.drawn).toHaveLength(4);
    expect(json(r.waits)).toEqual([space('modifier')]);
    expect(su.state.peek(UN + 28)).toBe(1);
    const su2 = setup({ rnd: [about(99), about(80)] });
    su2.state.poke(UN + 28, 9);
    const r2 = run(su2, []);
    expect(su2.drawn).toHaveLength(2);
    expect(r2.waits).toEqual([]);
    expect(su2.state.peek(UN + 28)).toBe(0);
  });

  const KINDS: [number, number][] = [
    [rep(14.99 / 100), 1], [about(15), 2], [rndFor(25), 2], [about(25), 3], [rndFor(45, 1), 3], [about(45), 4],
    [rndFor(65, 1), 4], [about(65), 5], [rndFor(85, 1), 5], [about(85), 6], [about(0), 1], [about(99), 6],
  ];
  for (const [k, kind] of KINDS) {
    it(`k ${R(k)}: kind ${kind}`, () => {
      const su = setup({ turn: 9, rnd: mod(k, about(10)) });
      run(su, [SP]);
      expect(su.state.peek(UN + 28)).toBe(kind * 2 - 1);
    });
  }

  for (const [v, side] of [[rndFor(50), 0], [0.5 + 2 ** -32, 1], [about(0), 0], [about(99), 1]] as const) {
    it(`the side's R ${R(v)}: side ${side}`, () => {
      const su = setup({ turn: 9, rnd: mod(about(20), v) });
      run(su, [SP]);
      expect(su.state.peek(UN + 28)).toBe(side + 3);
    });
  }

  const LINES: Record<string, string[]> = {
    '1': [' DIPLOMATS ARE EXTREMELY', 'EFFECTIVE. THEY RECEIVE A BONUS IN', 'ALL OF THEIR DIPLOMATIC EFFORTS!'],
    '2': [' ARMIES ARE BEING BETTER', 'TRAINED. THE QUALITY OF THEIR UNITS', 'MAY BE INCREASED!'],
    '3': [' ARMIES GET A CHANCE TO', 'REST MORE. THEY RECOVER SOME OF', 'THEIR FATIGUE!'],
    '4,0': ['THE WEATHER IS EXTREMELY MILD AND', 'DRY ALLOWING GREATER MOVEMENT!'],
    '4,1': ['THE WEATHER IS VERY POOR. RAINS HAVE', 'TURNED THE GROUND TO MUD. HIGH WINDS', 'HAVE HINDERED AIR AND SEA MOVEMENT!'],
    '5': [' LEADERS HAVE INSPIRED', 'THEIR ARMIES GIVING THEM A BONUS', 'IN COMBAT!'],
    '6': [' FORCES HAVE THEIR COMBAT', 'EFFECTIVENESS REDUCED. THEIR LEADERS', 'ARE NOT MOTIVATING THEIR TROOPS!'],
  };
  const K_OF = [0, about(10), about(20), about(30), about(50), about(70), about(90)];
  for (const kind of [1, 2, 3, 4, 5, 6]) {
    for (const side of [0, 1]) {
      it(`kind ${kind}, side ${side}: UN+28 ${side + kind * 2 - 1} and its text`, () => {
        const su = setup({ turn: 9, rnd: mod(K_OF[kind]!, side ? about(70) : about(30)) });
        const r = run(su, [SP]);
        expect(json(r.waits)).toEqual([space('modifier')]);
        expect(su.state.peek(UN + 28)).toBe(side + kind * 2 - 1);
        const lines = LINES[kind === 4 ? `4,${side}` : String(kind)]!;
        const text: Call[] = [...at(15, 3), ...(kind === 4 ? [] : list(83, 222, side))];
        lines.forEach((t, i) => text.push(...(i > 0 ? at(15 + i, 3) : []), ...ln(t)));
        expect(screenLog(su.log)).toEqual([...frameLog(9), ...text, ...waitLog(), ...END]);
      });
    }
  }

  const ALLOWED: [number, number, number, boolean][] = [];
  for (const turn of [1, 2, 3, 4, 5, 6]) {
    for (const kind of [1, 2, 3, 4, 5, 6]) {
      for (const side of [0, 1]) {
        const ok = !((turn < 3 && kind !== 4) || (turn < 5 && kind !== 4 && side === 1));
        ALLOWED.push([turn, kind, side, ok]);
      }
    }
  }
  it('the turns: 1-2 weather only, 3-4 the Highlord\'s and the weather, 5 on everything', () => {
    for (const [turn, kind, side, ok] of ALLOWED) {
      const su = setup({ turn, screen: false, rnd: [about(99), about(10), K_OF[kind]!, side ? about(70) : about(30)] });
      const r = run(su, [SP]);
      expect(su.state.peek(UN + 28), `${turn} ${kind} ${side}`).toBe(ok ? side + kind * 2 - 1 : 0);
      expect(json(r.waits), `${turn} ${kind} ${side}`).toEqual(ok ? [space('modifier')] : []);
      expect(su.drawn).toHaveLength(4);
    }
  });

  it('UN+28 is written before the text (it is set at the wait)', () => {
    const su = setup({ turn: 9, rnd: mod(about(10), about(10)) });
    run(su, []);
    expect(su.state.peek(UN + 28)).toBe(1);
  });

  it('after the advance; all draws in order: 1 + 25 + 1 + 3 at most', () => {
    const su = setup({ rnd: [about(0), ...Array(24).fill(about(99)), about(10), about(80), about(10), about(10), about(10)] });
    putCountry(su.state, 24, [{ run: 7, code: 24 }]);
    su.state.poke(TU + 607 + 24, 50);
    for (let s = 0; s < 5; s++) slot(su.state, s, 24, s);
    const r = run(su, [SP, SP]);
    expect(json(r.waits)).toEqual([space('advance'), space('modifier')]);
    expect(su.drawn).toHaveLength(30);
  });
});

describe('module P: draws and comparison mode', () => {
  it('no rndKey and no rndPoll, at any wait', () => {
    const su = setup({ fallen: [1], desert: 1, events: [2, 40], rnd: [about(0), about(0), about(80), about(10), about(10), about(10)] });
    const keyed: unknown[] = [];
    su.ctx.rndKey = (...parts: unknown[]) => void keyed.push(parts);
    su.ctx.rndPoll = () => {
      keyed.push('poll');
      return 0;
    };
    putCountry(su.state, 0, [{ run: 7, code: 0 }]);
    su.state.poke(TU + 607, 50);
    for (let s = 0; s < 5; s++) slot(su.state, s, 0, s);
    run(su, [KEY_A, SP, KEY_A, SP, SP, SP, SP, SP]);
    expect(keyed).toEqual([]);
  });

  it('no draws in steps 1-6, whatever the keys', () => {
    const su = setup({ fallen: [1], desert: 1, events: [2, 40] });
    run(su, [KEY_A, KEY_A, SP, KEY_A, SP, SP, KEY_A]);
    expect(su.draws()).toBe(0);
  });

  it('with the real RND: a screen and headless draw the same and leave the same state', () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const mk = (screen: boolean) => {
        const su = setup({ screen, seed, turn: 3, fallen: [2], events: [10, 40] });
        putCountry(su.state, 0, [{ run: 7, code: 0 }]);
        su.state.poke(TU + 607, 50);
        for (let s = 0; s < 8; s++) slot(su.state, s, 0, s);
        return { su, r: run(su, Array(10).fill(SP)) };
      };
      const a = mk(true);
      const b = mk(false);
      expect(b.su.drawn).toEqual(a.su.drawn);
      expect(json(b.r.waits)).toEqual(json(a.r.waits));
      expect(b.r.next).toBe(a.r.next);
      expect(b.su.state.bytes).toEqual(a.su.state.bytes);
    }
  });
});

describe('module P: the picture', () => {
  /** AP's line tables and a one-frame picture at 18000 in main memory. */
  function picture(ram: Uint8Array): void {
    for (let y = 0; y < 192; y++) {
      const a = 0x2000 + 1024 * (y % 8) + 128 * (Math.floor(y / 8) % 8) + 40 * Math.floor(y / 64);
      ram[0x4485 + y] = a & 0xff;
      ram[0x4545 + y] = a >> 8;
    }
    ram[0x4444] = 0;
    const header = [1, 11, 88, 1, 0];
    header.forEach((b, i) => (ram[18000 + i] = b));
    for (let i = header.length; i < 35; i++) ram[18000 + i] = 1;
    [0x83, 0x2a, 0].forEach((b, i) => (ram[18035 + i] = b));
  }

  it('init(17009) and a step after the title: drawn, with its pause; each key one more step', () => {
    const su = setup({ fallen: [1], tu3: 2 });
    picture(su.real!.ram);
    const r = run(su, [KEY_A, KEY_A]);
    const lineAddr = 0x2000 + 1024 * 0 + 128 * 1 + 27; // line 8, column 27
    expect([...su.real!.ram.subarray(lineAddr, lineAddr + 3)]).toEqual([0x2a, 0x2a, 0x2a]);
    const shown = screenLog(su.log);
    const i = shown.findIndex((c) => c[0] === 'init');
    expect(shown.slice(i, i + 4)).toEqual([['init', 17009], ['step'], ['delay', 3360, 'machine'], ['vtab', 5]]);
    // Key 1: the restart (no pause); key 2: drawn again (its pause), then delay(500).
    expect(shown.slice(-6)).toEqual([['print', 'PRESS <SPACE> TO EXIT'], ['step'], ['delay', 500], ['step'], ['delay', 3360, 'machine'], ['delay', 500]]);
    expect(shown.filter((c) => c[0] === 'step')).toHaveLength(3);
    expect(r.waits).toHaveLength(3);
  });
});
