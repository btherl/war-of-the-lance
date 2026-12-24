// Module W, the quests, checked against docs/rules/quests.md: the registration and W_PASS_CYCLES;
// the start (AP and P2 into main memory, the window cleared) and the quest screen; the troops on
// subversion patrol (Part 3); the heroes' ratings and the delay, with its FAC case (Part 4); the
// discovery roll at its boundaries and what a discovery does (Part 5); each hero's fate (Part 6);
// the menus, their keys and the computer's thresholds (Part 7); every outcome (Part 8); the
// counters (Part 9); the champion status display and every progress line (Part 10); the end
// (Part 11); the pauses' lengths; a turn past 30; the limits; comparison mode; headless runs; and
// the narrow write sets of the state block and main memory.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FileSource, KeyWait, ModuleStart, ScreenApi } from '../../engine/api';
import { fac } from '../../engine/applesoft/fac';
import { Module } from '../../engine/rules/context';
import type { ModuleContext } from '../../engine/rules/context';
import { MG, StateBlock, TU, UN, WL2_WORDS } from '../../engine/state/block';
import { NEW_MODULES } from '../index';
import { runModule, testContext } from '../testing/context';
import { questPhase, W_PASS_CYCLES } from './quests';

type Call = unknown[];

/** Where the pictures' calls are logged; their own screen calls are not. */
const hook = vi.hoisted(() => ({ log: undefined as unknown[][] | undefined, quiet: 0, real: true }));

vi.mock('../screen/pictures', async (importOriginal) => {
  const real = await importOriginal<typeof import('../screen/pictures')>();
  return {
    ...real,
    createPictures: (screen: ScreenApi) => {
      hook.log?.push(['createPictures']);
      const p = real.createPictures(screen);
      const quietly = (f: () => void) => {
        if (!hook.real) return;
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
const LEFT = 8;
const RIGHT = 21;
const DOWN = 10;
const UP = 11;
const KEY_J = 74;
const KEY_K = 75;
const KEY_M = 77;
const KEY_I = 73;
const KEY_A = 65;
const SMALL_K = 107;

const U1 = MG + 255;
const U2 = MG + 2 * 255;
const U6 = MG + 6 * 255;

/** W's DATA (the doc's table). */
const V = [
  'MAR/APR', 'MAY/JUN', 'JUL/AUG', 'SEP/OCT', 'WINTER', 'SPACE', 'BUTTON',
  'REST', 'SEEK AID', 'REJOIN', 'REST PARTY', 'WITHDRAW', 'SEEK AID', 'ESCAPE',
  'STAY', 'RESCUE', 'WOUNDED : NOT ON QUEST', 'CAPTURED: NOT ON QUEST', 'KILLED', 'WOUNDED : ON QUEST', 'OKAY    : ON QUEST',
  'EXTREMELY WELL', 'VERY WELL', 'AHEAD OF SCHEDULE', 'ON SCHEDULE', 'BEHIND SCHEDULE', 'POORLY', 'VERY POORLY',
];

const SKIPPED = [0, 3, 8, 9, 11, 12, 13];
const range = (side: number): number[] => (side === 0 ? [15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25] : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
const taking = (side: number): number[] => range(side).filter((n) => !SKIPPED.includes(n));

// ---- The files: made-up bytes of the doc's sizes ------------------------------------------------

const SIZES: Record<string, number> = { AP: 928, P2: 1024, P4: 768, P5: 1024, P6: 1024 };
function fileOf(name: string, patterned: boolean): Uint8Array {
  const f = new Uint8Array(SIZES[name]!);
  if (patterned) {
    const seed = name.charCodeAt(0) * 7 + name.charCodeAt(1);
    for (let i = 0; i < f.length; i++) f[i] = (i * 13 + seed) & 0xff;
  }
  return f;
}

// ---- WL2's words in the state block (made up, 255-ended, in high ASCII) -------------------------

function writeWords(state: StateBlock): void {
  let a = WL2_WORDS;
  for (let w = 0; w < 142; w++) {
    const t = w === 0 ? 'HIGHLORD' : w === 1 ? 'WHITESTONE' : w >= 116 ? `HERO${w - 116}` : `W${w}`;
    for (const c of t) state.poke(a++, c.charCodeAt(0) | 0x80);
    state.poke(a++, 255);
  }
}

// ---- RND values ----------------------------------------------------------------------------------

/** 100 times RND, stored. */
const R = (v: number) => fac(100).mul(v).st();
/** x as an Applesoft number (a 32-bit mantissa), as every RND value is. */
function rep(x: number): number {
  if (x === 0) return 0;
  const ulp = 2 ** (Math.floor(Math.log2(x)) - 31);
  return Math.round(x / ulp) * ulp;
}
/**
 * An RND value whose stored R is p while 100 times it, exactly, is on the side `dir` of p. Not
 * every p has one on each side (none at all for 15, 29-31, 58-60): the tests use those that do.
 */
function rndFor(p: number, dir: -1 | 1): number {
  const v0 = rep(p / 100);
  const ulp = 2 ** (Math.floor(Math.log2(v0)) - 31);
  for (let k = -8; k <= 8; k++) {
    const v = v0 + k * ulp;
    if (R(v) === p && Math.sign(100 * v - p) === dir) return v;
  }
  throw new Error(`no RND value for ${p}, ${dir}`);
}
/** RND values whose R is clearly p (for when the boundary does not matter). */
const about = (p: number) => rep((p + 0.25) / 100);
const LOW = about(0);
const HIGH = about(99);
/** The largest RND value: 1 less one unit of its last place. */
const TOP = 1 - 2 ** -32;
/** A hero who comes through Part 6 untouched: not captured, not hurt, then RZ. */
const SAFE = [LOW, LOW, LOW];

// ---- Setting up a start of W ---------------------------------------------------------------------

interface UnitSpec {
  u: number;
  troops: number;
  type?: number;
  side: number;
  patrol?: boolean;
}

interface SetupOpts {
  side?: 0 | 1;
  turn?: number;
  /** The side's level, TU+570+side (100 when not given). */
  level?: number;
  /** The side's counter, TU+572+side (the turn when not given). */
  counter?: number;
  /** Heroes' [status, rating]; the side's others are killed (status 6, rating 0). */
  heroes?: Record<number, [number, number]>;
  computer?: boolean;
  un30?: number;
  screen?: boolean;
  /** The values the module's RND gives, in order (the real RND after them). */
  rnd?: number[];
  say?: boolean;
  units?: UnitSpec[];
  realPictures?: boolean;
  patterned?: boolean;
  seed?: number;
}

function setup(o: SetupOpts = {}) {
  const side = o.side ?? 0;
  const turn = o.turn ?? 5;
  const state = new StateBlock();
  state.poke(TU, turn);
  state.poke(TU + 1, side);
  state.poke(UN + 20 + side, o.computer ? 1 : 0);
  state.poke(UN + 30, o.un30 ?? 3);
  state.poke(TU + 570 + side, o.level ?? 100);
  state.poke(TU + 572 + side, o.counter ?? turn);
  // The other side's bytes, which W never touches.
  state.poke(TU + 570 + (1 - side), 77);
  state.poke(TU + 572 + (1 - side), 66);
  for (let n = 0; n < 26; n++) state.poke(TU + 544 + n, 60 + (n % 10));
  for (const n of range(side)) state.poke(TU + 544 + n, 60);
  for (const [n, [s, r]] of Object.entries(o.heroes ?? {})) state.poke(TU + 544 + Number(n), s * 10 + r);
  for (const u of o.units ?? []) {
    state.poke(MG + u.u, u.troops % 256);
    state.poke(U1 + u.u, 128 * Math.floor(u.troops / 256));
    state.poke(U2 + u.u, (u.patrol ?? true) ? 128 : 0);
    state.poke(U6 + u.u, 3 * (u.type ?? 0) + u.side);
  }
  writeWords(state);
  const log: Call[] = [];
  hook.log = log;
  hook.real = o.realPictures ?? true;
  const { ctx, draws } = testContext({ state, screen: o.screen ?? true, seed: o.seed ?? 3 });
  let real: ScreenApi | undefined;
  const pauses: { args: unknown[]; heroes: number[] }[] = [];
  const heroBytes = () => Array.from({ length: 26 }, (_, n) => state.peek(TU + 544 + n));
  if (ctx.screen) {
    real = ctx.screen;
    real.ram[0x32] = 255; // normal video
    const target = real;
    ctx.screen = new Proxy(target, {
      get(t, prop) {
        const v = Reflect.get(t, prop, t) as unknown;
        if (typeof v === 'function' && typeof prop === 'string') {
          return (...args: unknown[]) => {
            if (hook.quiet === 0) {
              log.push([prop, ...args]);
              if (prop === 'delay') pauses.push({ args, heroes: heroBytes() });
            }
            return (v as (...a: unknown[]) => unknown).apply(t, args);
          };
        }
        return v;
      },
    });
  }
  ctx.files = ((name: string) => {
    log.push(['files', name]);
    if (!(name in SIZES)) throw new Error(`no ${name}`);
    return fileOf(name, o.patterned ?? false);
  }) as FileSource;
  const says: { text: string; heroes: number[] }[] = [];
  if (o.say ?? true) {
    ctx.say = (t: string) => {
      log.push(['say', t]);
      says.push({ text: t, heroes: heroBytes() });
    };
  }
  const script = [...(o.rnd ?? [])];
  const base = ctx.rnd;
  ctx.rnd = () => {
    const r = base();
    const v = script.length ? script.shift()! : r;
    log.push(['rnd']);
    return v;
  };
  return { ctx, state, real, log, draws, pauses, says, left: () => script.length };
}

type Setup = ReturnType<typeof setup>;

/** The module, each wait it yields logged as ['wait', kind]. */
function loggedModule(log: Call[]): ModuleStart {
  return function* logged(ctx, entry) {
    const g = questPhase(ctx, entry);
    let k = 0;
    for (;;) {
      const r = g.next(k);
      if (r.done) return r.value;
      log.push(['wait', r.value.kind]);
      k = yield r.value;
    }
  };
}

function run(su: Setup, keys: number[] = []) {
  hook.log = su.log;
  return runModule(loggedModule(su.log), su.ctx, keys);
}

/** The log less the files, the pictures' making, `say`, the draws and the waits. */
const screenLog = (log: Call[]) => log.filter((c) => !['files', 'createPictures', 'say', 'rnd', 'wait'].includes(c[0] as string));
/** The log less the pictures' making. */
const fullLog = (log: Call[]) => log.filter((c) => c[0] !== 'createPictures');
const count = (log: Call[], what: string) => log.filter((c) => c[0] === what).length;

/** The waits, as JSON. */
const json = (ws: KeyWait[]) => JSON.parse(JSON.stringify(ws)) as unknown[];

// ---- Expected screen calls ----------------------------------------------------------------------

const win = (l: number, w: number, t: number, b: number): Call[] => [['poke', 32, l], ['poke', 33, w], ['poke', 34, t], ['poke', 35, b]];
const at = (r: number, c: number): Call[] => [['vtab', r], ['htab', c]];
const word = (w: number): Call[] => [['poke', 0, w], ['poke', 44, 83], ['poke', 45, 222], ['call', 3537]];
const WHOLE: Call[] = [...win(0, 40, 0, 24), ['home'], ['call', 3528]];
const PANEL_WIN: Call[] = [...win(1, 24, 5, 11), ['home'], ['call', 3528]];
const LOWER_WIN: Call[] = [...win(1, 39, 13, 23), ['home'], ['call', 3528]];
const shortPause = (u = 3): Call[] => [['normal'], ['delay', 2500 + 500 * u, 'applesoft', 1818]];
const longPause = (u = 3): Call[] => [['normal'], ['delay', 6000 + 1000 * u, 'applesoft', 1818]];
const picture = (name: string): Call[] => [['files', name], ['init', 17009], ['step']];

/** Parts 1 and 2. */
const startLog = (side: number): Call[] => [
  ['files', 'AP'], ['files', 'P2'], ...WHOLE,
  ...at(3, 7 - side), ...word(side), ['print', ' QUEST'], ['normal'],
  ['boxAt', 0, 0, 39, 23], ['boxAt', 0, 12, 39, 12], ['boxAt', 25, 0, 39, 12], ['boxAt', 0, 4, 25, 12],
  ['init', 17009], ['step'],
];
const DISCOVERED: Call[] = [['say', 'PARTY DISCOVERED BY ENEMY!!'], ...at(19, 7), ['inverse'], ['print', 'PARTY DISCOVERED BY ENEMY!!'], ['normal']];

const PROGRESS = ['EXTREMELY WELL', 'VERY WELL', 'AHEAD OF SCHEDULE', 'ON SCHEDULE', 'BEHIND SCHEDULE', 'POORLY', 'VERY POORLY'];
/** Part 10, for the side and each hero's byte. */
function displayLog(side: number, bytes: (n: number) => number, progress: string): Call[] {
  const rows: Call[] = [];
  range(side).forEach((n, i) => {
    const b = bytes(n);
    const qs = Math.floor(b / 10);
    rows.push(...at(4 + i, 3), ...word(116 + n), ...at(4 + i, 13), ['print', '('], ['num', b - 10 * qs], ['print', ')'], ...at(4 + i, 18), ['print', V[12 + qs] ?? ''], ['cr']);
  });
  return [
    ...WHOLE, ['home'], ['call', 3528], ['boxAt', 0, 0, 39, 23], ...win(1, 39, 1, 23),
    ...at(2, 3), ...word(side), ['print', ' CHAMPION STATUS DISPLAY'], ['cr'], ['boxAt', 0, 0, 39, 2],
    ...rows,
    ...at(20, 3), ['inverse'], ['print', 'QUEST IS PROCEEDING '], ['print', progress], ['cr'],
  ];
}
const HUMAN_END: Call[] = [...at(22, 3), ['print', 'PRESS <SPACE> TO CONTINUE'], ...WHOLE, ['poke', 9, 1]];
const computerEnd = (u = 3): Call[] => [...longPause(u), ...WHOLE, ['poke', 9, 1]];

/** The menus' texts and columns. */
const MENUS = {
  off: { texts: ['REST', 'SEEK AID', 'REJOIN'], cols: [3, 9, 19] },
  captured: { texts: ['ESCAPE', 'STAY', 'RESCUE'], cols: [3, 11, 17] },
  on: { texts: ['REST PARTY', 'WITHDRAW', 'SEEK AID'], cols: [3, 15, 25] },
} as const;
type MenuName = keyof typeof MENUS;
const item = (m: MenuName, a: number): Call[] => [...at(18, MENUS[m].cols[a]!), ['print', MENUS[m].texts[a]], ['cr'], ['normal']];
const items = (m: MenuName): Call[] => [['inverse'], ...item(m, 0), ...item(m, 1), ...item(m, 2)];
const moved = (m: MenuName, from: number, to: number): Call[] => [...item(m, from), ['inverse'], ...item(m, to)];
const menuWait = (m: MenuName, selected: number) => ({ kind: 'menu', title: 'HERO', options: [...MENUS[m].texts], selected });
/** Hero n's panel. */
const panel = (n: number, ur: number, captured: boolean): Call[] => [
  ...PANEL_WIN, ...LOWER_WIN,
  ...at(6, 3), ...word(116 + n),
  ...at(8, 3), ['print', 'RATING: '], ['num', ur],
  ...at(10, 3), ...word(116 + n),
  ['print', captured ? ' CAPTURED!!' : ' WOUNDED!!'], ...picture(captured ? 'P4' : 'P5'),
];
const result = (n: number, text: string, u = 3): Call[] => [['say', text], ...at(20, 3), ...word(116 + n), ['print', ` ${text}`], ...shortPause(u)];

const level = (su: Setup, side = 0) => su.state.peek(TU + 570 + side);
const counter = (su: Setup, side = 0) => su.state.peek(TU + 572 + side);
const hero = (su: Setup, n: number) => su.state.peek(TU + 544 + n);
/** RZ draws for every hero who takes part, all of them killed. */
const rzs = (side: number) => taking(side).map(() => LOW);

beforeEach(() => {
  hook.log = undefined;
  hook.quiet = 0;
  hook.real = true;
});

// ---- Registration, the start and the end --------------------------------------------------------

describe('module W: registration, the start and the end', () => {
  it('is NEW_MODULES[Module.Quests], 23; W_PASS_CYCLES is 1818', () => {
    expect(Module.Quests).toBe(23);
    expect(NEW_MODULES[Module.Quests]).toBe(questPhase);
    expect(W_PASS_CYCLES).toBe(1818);
  });

  it('does nothing until it is first resumed', () => {
    const su = setup();
    questPhase(su.ctx, { fromMap: false, afterNews: false });
    expect(su.log).toEqual([]);
    expect(su.draws()).toBe(0);
  });

  for (const side of [0, 1] as const) {
    it(`a human ${side ? 'Whitestone' : 'Highlord'} with every hero killed: the whole run, call by call`, () => {
      const su = setup({ side, turn: 5, rnd: [LOW, HIGH, ...rzs(side), LOW] });
      const r = run(su, [SP]);
      expect(r.next).toBe(1);
      expect(r.keysLeft).toBe(0);
      expect(json(r.waits)).toEqual([{ kind: 'space', screen: 'champions' }]);
      expect(Object.keys(r.waits[0]!)).toEqual(['kind', 'screen']);
      expect(fullLog(su.log)).toEqual([
        ...startLog(side),
        ['rnd'], ['rnd'],
        ...taking(side).map((): Call => ['rnd']),
        ...displayLog(side, () => 60, 'ON SCHEDULE'),
        ...at(22, 3), ['print', 'PRESS <SPACE> TO CONTINUE'], ['rnd'], ['wait', 'space'],
        ...WHOLE, ['poke', 9, 1],
      ]);
      expect(su.left()).toBe(0);
      expect(su.draws()).toBe(3 + taking(side).length);
    });
  }

  it('one pictures object, made with a screen only', () => {
    const su = setup({ rnd: [LOW, HIGH, ...rzs(0)] });
    run(su, [SP]);
    expect(count(su.log, 'createPictures')).toBe(1);
    const hl = setup({ screen: false, rnd: [LOW, HIGH, ...rzs(0)] });
    run(hl, [SP]);
    expect(count(hl.log, 'createPictures')).toBe(0);
  });

  it('AP at 17000 and P2 at 18000, byte by byte; 9 = 1 at the end', () => {
    const su = setup({ patterned: true, realPictures: false, rnd: [LOW, HIGH, ...rzs(0)] });
    const before = Uint8Array.from(su.real!.ram);
    run(su, [SP]);
    const ram = su.real!.ram;
    expect(Array.from(ram.subarray(17000, 17928))).toEqual(Array.from(fileOf('AP', true)));
    expect(Array.from(ram.subarray(18000, 19024))).toEqual(Array.from(fileOf('P2', true)));
    expect(ram[9]).toBe(1);
    // Nothing of W's own program or variables: main memory from 19024 to $BFFF is untouched.
    expect(Array.from(ram.subarray(19024, 0xc000)).every((b, i) => b === before[19024 + i])).toBe(true);
    // Nor the result pages and DRAW.F's tables.
    expect(Array.from(ram.subarray(0x800, 0xd80)).every((b, i) => b === before[0x800 + i])).toBe(true);
  });

  it('headless: no file, no main memory, the same waits, draws and state; boxes as drawBox', () => {
    const keys = [KEY_A, SP];
    const opts: SetupOpts = { side: 1, turn: 9, rnd: [LOW, LOW, ...rzs(1)] };
    const a = setup(opts);
    const ra = run(a, keys);
    const b = setup({ ...opts, screen: false });
    const rb = run(b, keys);
    expect(json(rb.waits)).toEqual(json(ra.waits));
    expect(rb.next).toBe(1);
    expect(b.draws()).toBe(a.draws());
    expect(Array.from(b.state.bytes)).toEqual(Array.from(a.state.bytes));
    expect(b.log.filter((c) => c[0] !== 'rnd' && c[0] !== 'wait')).toEqual([]);
    expect(b.state.peek(0xfca7)).toBe(39);
  });

  it('$FCA7 is 25 after the quest screen and 39 at the status display, with a screen and without', () => {
    for (const screen of [true, false]) {
      const su = setup({ screen, computer: true, heroes: { 15: [4, 2] }, rnd: [LOW, LOW, LOW, LOW, about(10), LOW, ...rzs(0).slice(1)] });
      const seen: number[] = [];
      su.ctx.say = () => void seen.push(su.state.peek(0xfca7));
      run(su);
      expect(seen).toEqual([25]);
      expect(su.state.peek(0xfca7)).toBe(39);
    }
  });

  it('a computer side: no wait, the long pause, then the window and 9 = 1', () => {
    const su = setup({ computer: true, un30: 7, rnd: [LOW, HIGH, ...rzs(0)] });
    const r = run(su, []);
    expect(r.waits).toEqual([]);
    expect(r.next).toBe(1);
    expect(screenLog(su.log).slice(-computerEnd(7).length)).toEqual(computerEnd(7));
    expect(su.draws()).toBe(2 + 11);
  });

  it('a computer side is UN+20+side = 1 only; 2 is a human side', () => {
    const su = setup({ rnd: [LOW, HIGH, ...rzs(0), LOW] });
    su.state.poke(UN + 20, 2);
    expect(run(su, [SP]).waits).toHaveLength(1);
    // Whitestone's own flag, not the Highlord's.
    const w = setup({ side: 1, rnd: [LOW, HIGH, ...rzs(1), LOW] });
    w.state.poke(UN + 20, 1);
    expect(run(w, [SP]).waits).toHaveLength(1);
  });

  it('the status wait: other keys bring it again, each with its draw, nothing drawn', () => {
    const su = setup({ rnd: [LOW, HIGH, ...rzs(0)] });
    const r = run(su, [KEY_A, SMALL_K, 13, SP]);
    expect(r.waits).toHaveLength(4);
    expect(new Set(r.waits).size).toBe(4);
    expect(json(r.waits)).toEqual(Array(4).fill({ kind: 'space', screen: 'champions' }));
    const tail = fullLog(su.log).slice(-(4 * 2 + WHOLE.length + 1));
    expect(tail).toEqual([['rnd'], ['wait', 'space'], ['rnd'], ['wait', 'space'], ['rnd'], ['wait', 'space'], ['rnd'], ['wait', 'space'], ...WHOLE, ['poke', 9, 1]]);
    expect(su.draws()).toBe(2 + 11 + 4);
  });

  it('the human prompt is in inverse (the progress line\'s), and W ends in inverse', () => {
    const su = setup({ rnd: [LOW, HIGH, ...rzs(0)] });
    run(su, [SP]);
    expect(su.real!.ram[0x32]).toBe(0x3f);
    expect(screenLog(su.log).slice(-HUMAN_END.length)).toEqual(HUMAN_END);
  });
});

// ---- Part 3: the troops on subversion patrol ----------------------------------------------------

describe('Part 3: the troops on subversion patrol', () => {
  /** The level W leaves with these units, for a Highlord (level 100, R = 0, turn 5). */
  function levelWith(units: UnitSpec[], side: 0 | 1 = 0): number {
    const su = setup({ side, units, rnd: [LOW, HIGH, ...rzs(side)], screen: false });
    if (side === 1) for (const n of SKIPPED) su.state.poke(TU + 544 + n, 60);
    run(su, [SP]);
    return level(su, side);
  }

  it('no unit on patrol: the delay is the level (+2 for Whitestone)', () => {
    expect(levelWith([])).toBe(100);
    expect(levelWith([], 1)).toBe(102);
  });

  it('the moving side\'s troops take INT(T / 70) off; the enemy\'s add INT(S / 80)', () => {
    expect(levelWith([{ u: 3, troops: 139, side: 0 }])).toBe(99);
    expect(levelWith([{ u: 3, troops: 140, side: 0 }])).toBe(98);
    expect(levelWith([{ u: 3, troops: 159, side: 1 }])).toBe(101);
    expect(levelWith([{ u: 3, troops: 160, side: 1 }])).toBe(102);
    // Side 2 counts as the other side; so does the Highlord for Whitestone.
    expect(levelWith([{ u: 3, troops: 160, side: 2 }])).toBe(102);
    expect(levelWith([{ u: 3, troops: 160, side: 0 }], 1)).toBe(104);
    expect(levelWith([{ u: 3, troops: 140, side: 1 }], 1)).toBe(100);
  });

  it('only bit 7 of U2 puts a unit on patrol; troops take bit 7 of U1 as 256', () => {
    const su = setup({ rnd: [LOW, HIGH, ...rzs(0)], screen: false });
    su.state.poke(MG + 5, 100);
    su.state.poke(U2 + 5, 127);
    su.state.poke(U6 + 5, 1);
    run(su, [SP]);
    expect(level(su)).toBe(100);
    // 44 + 256 = 300 troops of the enemy's: +3; U1's other bits are not troops.
    const b = setup({ rnd: [LOW, HIGH, ...rzs(0)], screen: false });
    b.state.poke(MG + 5, 44);
    b.state.poke(U1 + 5, 128 + 127);
    b.state.poke(U2 + 5, 128 + 64);
    b.state.poke(U6 + 5, 1);
    run(b, [SP]);
    expect(level(b)).toBe(103);
  });

  it('a dragon counts its troops 70 times for its side and 75 times for the enemy', () => {
    expect(levelWith([{ u: 0, troops: 1, type: 5, side: 0 }])).toBe(99);
    expect(levelWith([{ u: 0, troops: 2, type: 5, side: 0 }])).toBe(98);
    expect(levelWith([{ u: 0, troops: 1, type: 5, side: 1 }])).toBe(100);
    expect(levelWith([{ u: 0, troops: 2, type: 5, side: 1 }])).toBe(101);
    expect(levelWith([{ u: 0, troops: 4, type: 5, side: 1 }])).toBe(103);
    // Types 4 and 6 count once.
    expect(levelWith([{ u: 0, troops: 140, type: 4, side: 0 }, { u: 1, troops: 160, type: 6, side: 1 }])).toBe(100);
  });

  it('the sums are capped at 400 and 1,200; every unit from 0 to 254 counts', () => {
    expect(levelWith([{ u: 0, troops: 300, side: 0 }, { u: 254, troops: 300, side: 0 }])).toBe(95);
    expect(levelWith([{ u: 0, troops: 511, side: 1 }, { u: 100, troops: 511, side: 1 }, { u: 254, troops: 511, side: 2 }])).toBe(115);
    expect(levelWith([{ u: 0, troops: 400, side: 0 }])).toBe(95);
    expect(levelWith([{ u: 0, troops: 401, side: 0 }])).toBe(95);
    expect(levelWith([{ u: 0, troops: 479, side: 1 }, { u: 1, troops: 479, side: 1 }, { u: 2, troops: 241, side: 1 }])).toBe(114);
    expect(levelWith([{ u: 0, troops: 479, side: 1 }, { u: 1, troops: 479, side: 1 }, { u: 2, troops: 242, side: 1 }])).toBe(115);
    expect(levelWith([{ u: 0, troops: 479, side: 1 }, { u: 1, troops: 479, side: 1 }, { u: 2, troops: 243, side: 1 }])).toBe(115);
  });
});

// ---- Part 4: the heroes' ratings and the delay --------------------------------------------------

describe('Part 4: the ratings and the delay', () => {
  it('R adds each OK hero\'s rating; (R + RND × R) ÷ 15, INT, comes off the delay', () => {
    // Heroes 15 (OK, 9) and 16 (OK, 6): R = 15. RND 0.5: INT(22.5 / 15) = 1.
    const su = setup({ heroes: { 15: [8, 9], 16: [8, 6] }, rnd: [0.5, LOW, ...SAFE, ...SAFE, ...rzs(0).slice(2)], screen: false });
    run(su, [SP]);
    expect(level(su)).toBe(99);
    expect(su.left()).toBe(0);
  });

  it('FAC: R + RND × R is stored before the division (15 + 15 × TOP is 30)', () => {
    const su = setup({ heroes: { 15: [8, 9], 16: [8, 6] }, rnd: [TOP, LOW, ...SAFE, ...SAFE, ...rzs(0).slice(2)], screen: false });
    run(su, [SP]);
    // Unrounded, (30 - 15 × 2^-32) / 15 is below 2, and INT would give 1.
    expect(Math.floor((15 + TOP * 15) / 15)).toBe(1);
    expect(level(su)).toBe(98);
  });

  it('R takes 3 for each hero wounded on the quest; other statuses add nothing; INT of a negative', () => {
    // Hero 15 wounded on the quest (7, 9): R = -3; RND 0.5: INT(-4.5 / 15) = -1, so the delay grows.
    // Hero 16 wounded off (4), 17 captured (5): nothing. The computer withdraws hero 15 (RZ 10), healed.
    const su = setup({
      computer: true,
      heroes: { 15: [7, 9], 16: [4, 9], 17: [5, 9] },
      rnd: [0.5, LOW, LOW, LOW, about(10), LOW, LOW, LOW, about(10), LOW, about(85), ...rzs(0).slice(3)],
      screen: false,
    });
    run(su, []);
    expect(level(su)).toBe(101);
    expect(su.left()).toBe(0);
  });

  it('R = 0 takes nothing off, whatever RND; the level is the side\'s own byte', () => {
    const su = setup({ side: 1, level: 50, rnd: [TOP, LOW, ...rzs(1)], screen: false });
    for (const n of SKIPPED) su.state.poke(TU + 544 + n, 60);
    run(su, [SP]);
    expect(level(su, 1)).toBe(52);
    expect(su.state.peek(TU + 570)).toBe(77);
  });

  it('Whitestone\'s heroes who never take part count in R', () => {
    // The seven at status 8 with ratings 9, 4, 7, 9, 8, 9, 7: R = 53. RND 0.5: INT(79.5 / 15) = 5.
    const su = setup({ side: 1, level: 50, rnd: [0.5, LOW, ...rzs(1)], screen: false });
    [9, 4, 7, 9, 8, 9, 7].forEach((r, i) => su.state.poke(TU + 544 + SKIPPED[i]!, 80 + r));
    run(su, [SP]);
    expect(level(su, 1)).toBe(47);
  });
});

// ---- Part 5: the party discovered ---------------------------------------------------------------

describe('Part 5: the party discovered', () => {
  it('before turn 6 the roll is drawn and never discovers', () => {
    const su = setup({ turn: 5, rnd: [LOW, about(99), ...rzs(0)] });
    run(su, [SP]);
    expect(count(su.log, 'say')).toBe(0);
    expect(level(su)).toBe(100);
    expect(su.draws()).toBe(2 + 11 + 1);
  });

  it('from turn 6: discovered when the stored roll is 100 - INT(J / 3) or more', () => {
    for (const [turn, p] of [[6, 98], [8, 98], [9, 97], [31, 90], [200, 34]] as const) {
      const yes = setup({ turn, rnd: [LOW, rndFor(p, -1), 0.5, ...rzs(0)], screen: false });
      run(yes, [SP]);
      expect(yes.says.map((s) => s.text), `turn ${turn}`).toEqual(['PARTY DISCOVERED BY ENEMY!!']);
      const no = setup({ turn, rnd: [LOW, rep((p - 0.01) / 100), ...rzs(0)], screen: false });
      run(no, [SP]);
      expect(no.says, `turn ${turn}`).toEqual([]);
    }
  });

  it('discovered: said, printed in inverse, paused, then one draw: DL + 20 + RND × 20', () => {
    const su = setup({ turn: 12, un30: 5, rnd: [LOW, HIGH, 0.5, ...rzs(0)] });
    run(su, [SP]);
    const log = fullLog(su.log);
    const i = log.findIndex((c) => c[0] === 'say');
    expect(log.slice(i - 2, i + DISCOVERED.length + shortPause(5).length + 2)).toEqual([
      ['rnd'], ['rnd'], ...DISCOVERED, ...shortPause(5), ['rnd'], ['rnd'],
    ]);
    expect(level(su)).toBe(130);
    expect(su.draws()).toBe(3 + 11 + 1);
  });

  it('FAC: DL + 20 + RND × 20 is stored (20 + 20 × TOP is 40)', () => {
    const su = setup({ turn: 12, level: 0, rnd: [LOW, HIGH, TOP, ...rzs(0)], screen: false });
    run(su, [SP]);
    expect(Math.floor(20 + 20 * TOP)).toBe(39);
    expect(level(su)).toBe(40);
  });

  it('a discovery raises the capture chance of every hero: 98 - 5 × HS', () => {
    // Turn 12: captured when the stored roll is above 98, or above 93 once discovered.
    // Not captured: the hurt roll (none), then RZ. Captured: RZ at once (85: the computer stays).
    const rolls = (disc: boolean) => [LOW, disc ? HIGH : LOW, ...(disc ? [0.5, about(94)] : [about(94), LOW]), about(85), ...rzs(0).slice(1)];
    const a = setup({ turn: 12, computer: true, heroes: { 15: [8, 4] }, rnd: rolls(false), screen: false });
    run(a, []);
    expect(hero(a, 15)).toBe(84);
    const b = setup({ turn: 12, computer: true, heroes: { 15: [8, 4] }, rnd: rolls(true), screen: false });
    run(b, []);
    expect(hero(b, 15)).toBe(54);
  });
});

// ---- Part 9: the counters -----------------------------------------------------------------------

describe('Part 9: the quest\'s counters', () => {
  /** A Highlord at level `lvl`, R = 0, with `units`; the counter and the level W leaves. */
  function after(lvl: number, o: Partial<SetupOpts> = {}) {
    const su = setup({ level: lvl, counter: 20, turn: 5, rnd: [LOW, HIGH, ...rzs(0)], screen: false, ...o });
    run(su, [SP]);
    return [counter(su), level(su)];
  }

  it('0 to 200: the counter up by 1, the level the delay', () => {
    expect(after(0)).toEqual([21, 0]);
    expect(after(200)).toEqual([21, 200]);
  });

  it('above 200 up to 300: the counter up by 2, the level DL - 100', () => {
    expect(after(201)).toEqual([22, 101]);
    expect(after(255)).toEqual([22, 155]);
    // 255 + 15 from the enemy's patrols + 2 for Whitestone: 272.
    const w = setup({ side: 1, level: 255, counter: 20, units: [{ u: 0, troops: 511, side: 0 }, { u: 1, troops: 511, side: 0 }, { u: 2, troops: 511, side: 0 }], rnd: [LOW, HIGH, ...rzs(1)], screen: false });
    for (const n of SKIPPED) w.state.poke(TU + 544 + n, 60);
    run(w, [SP]);
    expect([counter(w, 1), level(w, 1)]).toEqual([22, 172]);
  });

  it('above 300: the counter up by 2, the level 100', () => {
    // 272, then a discovery: 272 + 20 + 20 × 0.5 = 302.
    const units = [{ u: 0, troops: 511, side: 0 }, { u: 1, troops: 511, side: 0 }, { u: 2, troops: 511, side: 0 }];
    const w = setup({ side: 1, turn: 12, level: 255, counter: 20, units, rnd: [LOW, HIGH, 0.5, ...rzs(1)], screen: false });
    for (const n of SKIPPED) w.state.poke(TU + 544 + n, 60);
    run(w, [SP]);
    expect([counter(w, 1), level(w, 1)]).toEqual([22, 100]);
    // Exactly 300 (272 + 20 + 20 × 0.4 is 300 stored): DL - 100.
    const x = setup({ side: 1, turn: 12, level: 255, counter: 20, units, rnd: [LOW, HIGH, rep(0.4), ...rzs(1)], screen: false });
    for (const n of SKIPPED) x.state.poke(TU + 544 + n, 60);
    run(x, [SP]);
    expect(fac(20).mul(rep(0.4)).add(292).st()).toBe(300);
    expect([counter(x, 1), level(x, 1)]).toEqual([22, 200]);
  });

  it('below 0: the counter unchanged, the level ABS(100 + DL)', () => {
    // Patrols of 400 friendly troops: -5.
    const units = [{ u: 0, troops: 400, side: 0 }];
    expect(after(4, { units })).toEqual([20, 99]);
    expect(after(5, { units })).toEqual([21, 0]);
    // A counter of 0 stays 0.
    const su = setup({ level: 0, counter: 0, units, rnd: [LOW, HIGH, ...rzs(0)], screen: false });
    run(su, [SP]);
    expect([counter(su), level(su)]).toEqual([0, 95]);
  });

  it('a counter of 255 with the delay in range stops the run (the state block refuses 256)', () => {
    const su = setup({ counter: 255, rnd: [LOW, HIGH, ...rzs(0)], screen: false });
    expect(() => run(su, [SP])).toThrow();
  });

  it('a counter of 254 with the delay above 200 also stops the run (K + 1 is 256 by both routes)', () => {
    const su = setup({ level: 201, counter: 254, rnd: [LOW, HIGH, ...rzs(0)], screen: false });
    expect(() => run(su, [SP])).toThrow();
    // A counter of 253 gets there: 253 + 2.
    expect(after(201, { counter: 253 })).toEqual([255, 101]);
  });

  it('the counter is written before the level', () => {
    const su = setup({ level: 30, counter: 20, rnd: [LOW, HIGH, ...rzs(0)], screen: false });
    const order: number[] = [];
    const poke = su.state.poke.bind(su.state);
    su.state.poke = (a: number, v: number) => {
      if (a === TU + 570 || a === TU + 572) order.push(a);
      poke(a, v);
    };
    run(su, [SP]);
    expect(order).toEqual([TU + 572, TU + 570]);
  });
});

// ---- Part 10: the champion status display -------------------------------------------------------

describe('Part 10: the champion status display', () => {
  it('every progress line, by the counter less the turn less 1', () => {
    PROGRESS.forEach((text, i) => {
      const d = i - 3;
      for (const dd of i === 0 ? [d, d - 5] : i === 6 ? [d, d + 7] : [d]) {
        const su = setup({ turn: 20, counter: 20 + dd, rnd: [LOW, LOW, ...rzs(0)] });
        run(su, [SP]);
        const log = screenLog(su.log);
        const j = log.findIndex((c) => c[0] === 'print' && c[1] === 'QUEST IS PROCEEDING ');
        expect(log[j + 1], `d = ${dd}`).toEqual(['print', text]);
      }
    });
  });

  it('the progress reads the counter as Part 9 wrote it (two up past 200)', () => {
    const su = setup({ turn: 20, counter: 20, level: 230, rnd: [LOW, LOW, ...rzs(0)] });
    run(su, [SP]);
    const log = screenLog(su.log);
    const j = log.findIndex((c) => c[0] === 'print' && c[1] === 'QUEST IS PROCEEDING ');
    expect(log[j + 1]).toEqual(['print', 'BEHIND SCHEDULE']);
  });

  /** A Whitestone with these bytes for the seven skipped heroes and the eight who take part. */
  function displayed(skipped: number[], takingBytes: number[]) {
    const bytes = new Map<number, number>();
    SKIPPED.forEach((n, i) => bytes.set(n, skipped[i]!));
    taking(1).forEach((n, i) => bytes.set(n, takingBytes[i]!));
    // A hero who takes part with status 0-3 or 8 comes through untouched; 5 or 6 draws RZ only.
    const rnd = [LOW, LOW, ...takingBytes.flatMap((b) => ([5, 6].includes(Math.floor(b / 10)) ? [LOW] : SAFE))];
    const su = setup({ side: 1, turn: 5, rnd });
    for (const [n, b] of bytes) su.state.poke(TU + 544 + n, b);
    run(su, [SP]);
    expect(su.left()).toBe(0);
    const expected = displayLog(1, (n) => bytes.get(n)!, 'ON SCHEDULE');
    const log = screenLog(su.log);
    const j = log.findIndex((c) => c[0] === 'boxAt' && c[3] === 39 && c[4] === 23 && log.indexOf(c) > 20);
    expect(log.slice(j - WHOLE.length - 2, j - WHOLE.length - 2 + expected.length)).toEqual(expected);
    return log;
  }

  it('each status\'s text, V$(12 + QS), the unmade statuses too', () => {
    displayed([41, 52, 63, 74, 99, 104, 117], [8, 15, 26, 37, 85, 0, 9, 80]);
    displayed([123, 135, 147, 159, 1, 2, 3], [60, 4, 60, 15, 60, 29, 60, 33]);
  });

  it('a status of 16 or more prints an empty text, then ends the line', () => {
    const log = displayed([160, 255, 199, 81, 82, 83, 84], [60, 60, 60, 60, 60, 60, 60, 60]);
    expect(log.filter((c) => c[0] === 'print' && c[1] === '')).toHaveLength(3);
  });

  it('a turn past 30: turn 200, the counter 200, ON SCHEDULE', () => {
    const su = setup({ turn: 200, counter: 200, rnd: [LOW, LOW, ...rzs(0)] });
    run(su, [SP]);
    expect(counter(su)).toBe(201);
    expect(screenLog(su.log)).toContainEqual(['print', 'ON SCHEDULE']);
  });
});

// ---- The pauses ---------------------------------------------------------------------------------

describe('the pauses', () => {
  it('short: 2500 + 500 × UN+30, read at the time; long: 6000 + 1000 × UN+30; applesoft, 1818', () => {
    for (const u of [1, 9]) {
      const su = setup({ turn: 12, un30: u, computer: true, rnd: [LOW, HIGH, 0.5, ...rzs(0)] });
      run(su, []);
      expect(su.pauses.map((p) => p.args)).toEqual([
        [2500 + 500 * u, 'applesoft', 1818],
        [6000 + 1000 * u, 'applesoft', 1818],
      ]);
    }
  });

  it('UN+30 is read at each pause', () => {
    const su = setup({ turn: 12, un30: 1, computer: true, rnd: [LOW, HIGH, 0.5, ...rzs(0)] });
    su.ctx.say = () => su.state.poke(UN + 30, 4);
    run(su, []);
    expect(su.pauses.map((p) => p.args[0])).toEqual([4500, 10000]);
  });
});

// ---- Comparison mode ----------------------------------------------------------------------------

describe('comparison mode', () => {
  it('W names no stream and polls nothing: every draw, the waits\' too, is ctx.rnd\'s', () => {
    const su = setup({ rnd: [LOW, HIGH, ...rzs(0)] });
    const keys: unknown[][] = [];
    su.ctx.rndKey = (...k) => void keys.push(k);
    let polls = 0;
    su.ctx.rndPoll = () => void polls++;
    run(su, [KEY_A, SP]);
    expect(keys).toEqual([]);
    expect(polls).toBe(0);
    expect(su.draws()).toBe(2 + 11 + 2);
  });
});


// ---- Part 6: each hero's fate -------------------------------------------------------------------

/** A scan for an RND value near `near` for which `pred` holds. */
function findRnd(near: number, pred: (v: number) => boolean): number {
  const v0 = rep(near);
  const ulp = 2 ** (Math.floor(Math.log2(v0)) - 31);
  for (let k = 0; k <= 400; k++) {
    for (const v of [v0 + k * ulp, v0 - k * ulp]) if (pred(v)) return v;
  }
  throw new Error(`no RND value near ${near}`);
}

/** The computer's RZ for each choice of each menu. */
const RZ_FOR = { off: [about(10), about(50), about(95)], captured: [about(10), about(85), about(95)], on: [LOW, about(10), about(50)] };

describe('Part 6: each hero\'s fate', () => {
  it('Whitestone: the seven who never take part get no roll, no menu and no write', () => {
    const su = setup({ side: 1, turn: 5, rnd: [LOW, LOW, ...rzs(1), LOW] });
    for (const n of SKIPPED) su.state.poke(TU + 544 + n, 74);
    run(su, [SP]);
    expect(su.draws()).toBe(2 + 8 + 1);
    for (const n of SKIPPED) expect(hero(su, n)).toBe(74);
    expect(su.left()).toBe(0);
  });

  it('a captured or killed hero gets RZ only: no capture or hurt roll', () => {
    const su = setup({ computer: true, heroes: { 15: [5, 3], 16: [6, 3] }, rnd: [LOW, LOW, about(85), HIGH, ...rzs(0).slice(2)], screen: false });
    run(su);
    expect(su.draws()).toBe(2 + 11);
    expect([hero(su, 15), hero(su, 16)]).toEqual([53, 63]);
  });

  it('statuses 0-3 and 8: the two rolls and RZ, no menu', () => {
    for (const st of [0, 1, 2, 3, 8]) {
      const su = setup({ heroes: { 15: [st, 4] }, rnd: [LOW, LOW, ...SAFE, ...rzs(0).slice(1), LOW] });
      const r = run(su, [SP]);
      expect(r.waits.map((w) => w.kind)).toEqual(['space']);
      expect(hero(su, 15)).toBe(st * 10 + 4);
      expect(su.left()).toBe(0);
    }
  });

  it('the capture roll: above 98 - 5 × HS + 2 × (J < 5), stored; captured gets its menu at once, no hurt roll', () => {
    const go = (turn: number, x: number) => {
      const su = setup({ turn, computer: true, heroes: { 15: [8, 4] }, rnd: [LOW, LOW, x, about(85), LOW, ...rzs(0).slice(1)], screen: false });
      run(su);
      return hero(su, 15);
    };
    expect(go(4, HIGH)).toBe(84);
    expect(go(5, HIGH)).toBe(54);
    // 98 stored is not above 98 (no RND value stores 98 from above, so no FAC case here).
    expect(go(5, rndFor(98, -1))).toBe(84);
    expect(go(5, about(98))).toBe(54);
    // Past turn 30, J < 5 is false.
    expect(go(31, HIGH)).toBe(54);
  });

  it('the hurt roll: below 97 - 5 × HS + 3 × (J = 1), stored, nothing happens', () => {
    // A hero OK on the quest hurt becomes wounded on the quest; the computer rests the party
    // (RZ 0.25), fails (x 50) and stays wounded: 74, and the delay + 2.
    const go = (turn: number, x: number, disc = false) => {
      const su = setup({ turn, computer: true, heroes: { 15: [8, 4] }, rnd: [LOW, disc ? HIGH : LOW, ...(disc ? [0] : []), LOW, x, LOW, about(50), ...rzs(0).slice(1)], screen: false });
      run(su);
      return [hero(su, 15), level(su) - (disc ? 20 : 0)];
    };
    expect(go(1, HIGH)).toEqual([84, 100]);
    expect(go(2, about(97))).toEqual([74, 102]);
    expect(go(2, rndFor(97, -1))).toEqual([74, 102]);
    expect(go(2, rep(96.99 / 100))).toEqual([84, 100]);
    expect(go(12, about(92), true)).toEqual([74, 102]);
    expect(go(12, about(91), true)).toEqual([84, 100]);
    expect(go(31, about(97))).toEqual([74, 102]);
  });

  for (const was of [4, 7]) {
    it(`a hero wounded already (status ${was}) and hurt is killed: said, its panel, KILLED!!, P6, the pause, then RZ`, () => {
      const su = setup({ un30: 2, computer: true, heroes: { 15: [was, 2] }, rnd: [LOW, LOW, LOW, HIGH, LOW, ...rzs(0).slice(1)] });
      run(su);
      const log = fullLog(su.log);
      const i = log.findIndex((c) => c[0] === 'say');
      expect(log.slice(i - 2, i + 1 + panel(15, 2, false).length + 8 + 3 + 2 + 1)).toEqual([
        ['rnd'], ['rnd'],
        ['say', 'KILLED!!'], ...panel(15, 2, false),
        ...at(16, 3), ['inverse'], ...word(131), ['print', ' KILLED!!'], ...picture('P6'), ...shortPause(2),
        ['rnd'],
      ]);
      expect(su.says[0]!.heroes[15]).toBe(was * 10 + 2);
      expect(su.pauses[0]!.heroes[15]).toBe(was * 10 + 2);
      expect(hero(su, 15)).toBe(62);
      expect(count(log, 'rnd')).toBe(2 + 2 + 11);
    });
  }

  it('a status of 9 or more gets the menu "wounded, off the quest"', () => {
    const su = setup({ heroes: { 15: [9, 5] }, rnd: [LOW, LOW, LOW, LOW, LOW, LOW, LOW, ...rzs(0).slice(1), LOW] });
    const r = run(su, [SP]);
    expect(json(r.waits)[0]).toEqual(menuWait('off', 0));
    // REST, healed: the status becomes 8.
    expect(hero(su, 15)).toBe(85);
  });
});

// ---- Part 7: the menus --------------------------------------------------------------------------

describe('Part 7: the menus and the computer\'s choice', () => {
  it('the worked example: Whitestone, turn 12, BEREM hurt, K then space: WITHDRAW, healed', () => {
    const su = setup({ side: 1, turn: 12, un30: 5, heroes: { 1: [8, 3] }, rnd: [LOW, LOW, about(41), about(97), LOW, LOW, LOW, about(12), ...rzs(1).slice(1), LOW] });
    const r = run(su, [KEY_K, SP, SP]);
    expect(r.next).toBe(1);
    expect(json(r.waits)).toEqual([menuWait('on', 0), menuWait('on', 1), { kind: 'space', screen: 'champions' }]);
    expect(Object.keys(r.waits[0]!)).toEqual(['kind', 'title', 'options', 'selected']);
    expect(hero(su, 1)).toBe(83);
    expect(fullLog(su.log)).toEqual([
      ...startLog(1),
      ['rnd'], ['rnd'], ['rnd'], ['rnd'], ['rnd'],
      ...panel(1, 3, false), ...items('on'), ['rnd'], ['wait', 'menu'],
      ...moved('on', 0, 1), ['rnd'], ['wait', 'menu'],
      ['rnd'], ...result(1, 'HEALED!!', 5),
      ...taking(1).slice(1).map((): Call => ['rnd']),
      ...displayLog(1, (n) => (n === 1 ? 83 : 60), 'ON SCHEDULE'),
      ...at(22, 3), ['print', 'PRESS <SPACE> TO CONTINUE'], ['rnd'], ['wait', 'space'],
      ...WHOLE, ['poke', 9, 1],
    ]);
    expect(su.left()).toBe(0);
  });

  it('the keys: left and right (J, K) move with wrapping, up and down (I, M) stay, others do nothing', () => {
    const su = setup({ heroes: { 15: [4, 1] }, rnd: [LOW, LOW, LOW, LOW, LOW] });
    const keys = [RIGHT, KEY_K, RIGHT, LEFT, KEY_J, DOWN, KEY_M, UP, KEY_I, KEY_A, SMALL_K, 106, 13, SP];
    // After SEEK AID, its roll (x 70: not healed).
    const r = run(su, [...keys, SP]);
    const menus = r.waits.filter((w) => w.kind === 'menu') as { selected: number }[];
    expect(menus.map((w) => w.selected)).toEqual([0, 1, 2, 0, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
    expect(new Set(r.waits).size).toBe(r.waits.length);
    const log = fullLog(su.log);
    const first = log.findIndex((c) => c[0] === 'wait');
    const between: Call[][] = [];
    let cur: Call[] = [];
    for (const c of log.slice(first + 1)) {
      if (c[0] === 'wait') {
        between.push(cur);
        cur = [];
      } else cur.push(c);
    }
    const moves: [number, number][] = [[0, 1], [1, 2], [2, 0], [0, 2], [2, 1], [1, 1], [1, 1], [1, 1], [1, 1]];
    moves.forEach(([a, b], i) => expect(between[i], `key ${i}`).toEqual([...moved('off', a, b), ['rnd']]));
    for (let i = 9; i < 13; i++) expect(between[i], `key ${i}`).toEqual([['rnd']]);
    expect(su.says.map((x) => x.text)).toEqual(['RECOVERING!!']);
    expect(hero(su, 15)).toBe(41);
  });

  it('each menu\'s options, columns and panel; the captured panel shows P4', () => {
    const cases: [MenuName, number][] = [['off', 4], ['captured', 5], ['on', 7]];
    for (const [m, st] of cases) {
      const su = setup({ heroes: { 15: [st, 6] }, rnd: [LOW, LOW, ...(st === 5 ? [] : [LOW, LOW]), LOW, LOW] });
      const r = run(su, []);
      expect(json(r.waits)).toEqual([menuWait(m, 0)]);
      expect('side' in r.waits[0]!).toBe(false);
      const log = fullLog(su.log).filter((c) => c[0] !== 'say');
      const tail = [...panel(15, 6, st === 5), ...items(m), ['rnd'], ['wait', 'menu']];
      expect(log.slice(-tail.length)).toEqual(tail);
      expect(su.log.slice(-2)).toEqual([['rnd'], ['wait', 'menu']]);
    }
  });

  it('a computer side: the panel and the items, then the outcome, with no wait and no draw between', () => {
    const su = setup({ computer: true, heroes: { 15: [7, 6] }, rnd: [LOW, LOW, LOW, LOW, about(10), about(70), ...rzs(0).slice(1)] });
    const r = run(su);
    expect(r.waits).toEqual([]);
    const log = fullLog(su.log);
    const i = log.findIndex((c) => c[0] === 'say');
    const before = [...panel(15, 6, false), ...items('on'), ['rnd']];
    expect(log.slice(i - before.length, i)).toEqual(before);
    expect(su.says.map((x) => x.text)).toEqual(['RECOVERING FROM WOUNDS!!']);
  });

  /** The choice the computer makes with this RZ, from its outcome. */
  function choice(m: MenuName, rz: number): number {
    const st = m === 'off' ? 4 : m === 'captured' ? 5 : 7;
    const su = setup({ computer: true, heroes: { 15: [st, 0] }, rnd: [LOW, LOW, ...(st === 5 ? [] : [LOW, LOW]), rz, about(50), about(50)], screen: false });
    run(su);
    const status = Math.floor(hero(su, 15) / 10);
    // A hero wounded on the quest makes R = -3, and INT(-3.0... / 15) = -1 adds 1 to the delay.
    const lvl = level(su) - (st === 7 ? 1 : 0);
    if (m === 'off') return status === 4 && lvl === 100 ? 0 : status === 8 ? 1 : status === 7 && lvl === 102 ? 2 : -1;
    if (m === 'captured') return su.says.length === 1 && status === 5 ? 0 : su.says.length === 0 ? 1 : status === 4 && lvl === 107 ? 2 : -1;
    return status === 7 && lvl === 102 ? 0 : status === 8 ? 1 : status === 4 ? 2 : -1;
  }

  it('the thresholds: off (20, 90), captured (80, 90), on (5, 15); RZ stored', () => {
    const t: Record<MenuName, [number, number]> = { off: [20, 90], captured: [80, 90], on: [5, 15] };
    for (const m of ['off', 'captured', 'on'] as MenuName[]) {
      const [a, b] = t[m];
      expect(choice(m, LOW), m).toBe(0);
      if (a !== 15) expect(choice(m, rndFor(a, 1)), `${m} ${a} stored`).toBe(0);
      expect(choice(m, rep((a - 0.001) / 100)), m).toBe(0);
      expect(choice(m, about(a)), m).toBe(1);
      if (b !== 15) expect(choice(m, rndFor(b, 1)), `${m} ${b} stored`).toBe(1);
      expect(choice(m, rep((b - 0.001) / 100)), m).toBe(1);
      expect(choice(m, about(b)), m).toBe(2);
      expect(choice(m, HIGH), m).toBe(2);
    }
  });
});

// ---- Part 8: the outcomes -----------------------------------------------------------------------

describe('Part 8: the outcomes', () => {
  /** A computer Highlord's hero 15 (status st, rating ur) choosing k, then `rolls`; the rest killed. */
  function outcome(st: number, ur: number, k: number, rolls: number[], o: Partial<SetupOpts> = {}) {
    const menu: MenuName = st === 5 ? 'captured' : st === 7 ? 'on' : 'off';
    const pre = st === 5 ? [] : [LOW, LOW];
    const su = setup({ computer: true, heroes: { 15: [st, ur] }, rnd: [LOW, LOW, ...pre, RZ_FOR[menu][k]!, ...rolls, ...rzs(0).slice(1)], screen: false, ...o });
    run(su);
    // The level less the 1 that a hero wounded on the quest adds in Part 4 (R = -3).
    return { su, says: su.says.map((x) => x.text), at: su.says.map((x) => x.heroes[15]), byte: hero(su, 15), level: level(su) - (st === 7 ? 1 : 0), draws: su.draws() };
  }

  describe('wounded, off the quest', () => {
    it('REST: above 40 RECOVERING!!, the status kept; else healed, then HEALED!!', () => {
      expect(outcome(4, 3, 0, [about(40)])).toMatchObject({ says: ['RECOVERING!!'], at: [43], byte: 43, level: 100, draws: 2 + 2 + 1 + 1 + 10 });
      expect(outcome(4, 3, 0, [rndFor(40, 1)])).toMatchObject({ says: ['HEALED!!'], at: [83], byte: 83 });
    });

    it('SEEK AID: above 60 RECOVERING!!; else healed, HEALED!!, and from 80 on the second roll a discovery', () => {
      expect(outcome(4, 3, 1, [about(60)])).toMatchObject({ says: ['RECOVERING!!'], byte: 43, draws: 16 });
      expect(outcome(4, 3, 1, [rep(59.999 / 100), about(79)])).toMatchObject({ says: ['HEALED!!'], byte: 83, level: 100, draws: 17 });
      const d = outcome(4, 3, 1, [LOW, rndFor(80, 1), 0.5]);
      expect(d).toMatchObject({ says: ['HEALED!!', 'DISCOVERED!!'], at: [83, 83], byte: 83, level: 107, draws: 18 });
    });

    it('SEEK AID\'s discovery: the draw before DISCOVERED!!, and HS = 1 for the heroes after', () => {
      const su = setup({ computer: true, heroes: { 15: [4, 3], 16: [8, 2] }, rnd: [LOW, LOW, LOW, LOW, about(50), LOW, HIGH, 0.5, about(94), about(85), ...rzs(0).slice(2)] });
      run(su);
      const log = fullLog(su.log);
      const i = log.findIndex((c) => c[0] === 'say' && c[1] === 'DISCOVERED!!');
      // HEALED!!'s pause, the second roll, the delay's draw, then DISCOVERED!!.
      expect(log.slice(i - 5, i)).toEqual([['print', ' HEALED!!'], ...shortPause(), ['rnd'], ['rnd']]);
      // Hero 16's capture roll of 94 is above 93: captured.
      expect(hero(su, 16)).toBe(52);
    });

    it('REJOIN: DL + 2, then above 20 RECOVERING!! and the status 7 after; else healed, HEALED!!', () => {
      expect(outcome(4, 3, 2, [about(20)])).toMatchObject({ says: ['RECOVERING!!'], at: [43], byte: 73, level: 102 });
      expect(outcome(4, 3, 2, [rndFor(20, 1)])).toMatchObject({ says: ['HEALED!!'], at: [83], byte: 83, level: 102 });
    });
  });

  describe('captured', () => {
    it('ESCAPE: A = RND × 100 - UR × 2: above 40 failed, below 15 escaped, below 30 wounded, else killed', () => {
      expect(outcome(5, 5, 0, [about(50)])).toMatchObject({ says: ['ESCAPE FAILED!!'], byte: 55, draws: 2 + 1 + 1 + 10 });
      expect(outcome(5, 5, 0, [about(20)])).toMatchObject({ says: ['ESCAPED!!'], at: [85], byte: 85 });
      expect(outcome(5, 5, 0, [about(30)])).toMatchObject({ says: ['ESCAPED & WOUNDED!!'], at: [45], byte: 45 });
      expect(outcome(5, 5, 0, [about(45)])).toMatchObject({ says: ['KILLED!!'], at: [65], byte: 65 });
      // A exactly 40 is not above 40: killed.
      expect(outcome(5, 5, 0, [0.5])).toMatchObject({ says: ['KILLED!!'], byte: 65 });
    });

    it('FAC: ESCAPE\'s RND × 100 is stored before UR × 2 comes off', () => {
      // Rating 1, stored 17, exactly a little below: A = 15, not below 15.
      const v = rndFor(17, -1);
      expect(100 * v - 2).toBeLessThan(15);
      expect(outcome(5, 1, 0, [v])).toMatchObject({ says: ['ESCAPED & WOUNDED!!'], byte: 41 });
      // Rating 2, stored 34 from below: A = 30, not below 30: killed.
      const w = rndFor(34, -1);
      expect(100 * w - 4).toBeLessThan(30);
      expect(outcome(5, 2, 0, [w])).toMatchObject({ says: ['KILLED!!'], byte: 62 });
      // Rating 0, stored 40 from above: A = 40, not above 40: killed.
      const x = rndFor(40, 1);
      expect(100 * x).toBeGreaterThan(40);
      expect(outcome(5, 0, 0, [x])).toMatchObject({ says: ['KILLED!!'], byte: 60 });
    });

    it('ESCAPE killed: the status 6, then P6, then the result', () => {
      const su = setup({ computer: true, heroes: { 15: [5, 0] }, rnd: [LOW, LOW, about(10), about(35), ...rzs(0).slice(1)] });
      run(su);
      const log = fullLog(su.log);
      const i = log.findIndex((c) => c[0] === 'say');
      expect(log.slice(i - 1 - picture('P6').length, i + result(15, 'KILLED!!').length)).toEqual([['rnd'], ...picture('P6'), ...result(15, 'KILLED!!')]);
      expect(su.says[0]!.heroes[15]).toBe(60);
    });

    it('STAY: nothing', () => {
      expect(outcome(5, 5, 1, [])).toMatchObject({ says: [], byte: 55, level: 100, draws: 2 + 1 + 10 });
    });

    it('RESCUE: DL + 5 + RND × 5, then A: above 70 failed, below 35 escaped, below 65 wounded, else killed', () => {
      expect(outcome(5, 5, 2, [0.5, about(70)])).toMatchObject({ says: ['ESCAPE FAILED!!'], byte: 55, level: 107, draws: 2 + 1 + 2 + 10 });
      expect(outcome(5, 5, 2, [0.5, rndFor(70, -1)])).toMatchObject({ says: ['KILLED!!'], at: [65], byte: 65 });
      expect(outcome(5, 5, 2, [0.5, about(34)])).toMatchObject({ says: ['ESCAPED!!'], at: [85], byte: 85 });
      expect(outcome(5, 5, 2, [0.5, rndFor(35, -1)])).toMatchObject({ says: ['ESCAPED & WOUNDED!!'], at: [45], byte: 45 });
      expect(outcome(5, 5, 2, [0.5, about(64)])).toMatchObject({ says: ['ESCAPED & WOUNDED!!'], byte: 45 });
      expect(outcome(5, 5, 2, [0.5, rndFor(65, -1)])).toMatchObject({ says: ['KILLED!!'], byte: 65 });
    });

    it('FAC: DL + 5 + RND × 5 is stored (5 + 5 × TOP is 10)', () => {
      expect(Math.floor(5 + 5 * TOP)).toBe(9);
      expect(outcome(5, 5, 2, [TOP, HIGH], { level: 0 })).toMatchObject({ level: 10 });
    });
  });

  describe('wounded, on the quest', () => {
    it('REST PARTY: above 20 DL + 2 and RECOVERING!!; else healed, HEALED!!', () => {
      expect(outcome(7, 3, 0, [about(20)])).toMatchObject({ says: ['RECOVERING!!'], at: [73], byte: 73, level: 102 });
      expect(outcome(7, 3, 0, [rndFor(20, 1)])).toMatchObject({ says: ['HEALED!!'], at: [83], byte: 83, level: 100 });
    });

    it('WITHDRAW: above 60 RECOVERING FROM WOUNDS!! and the status 4 after; else healed, HEALED!!', () => {
      expect(outcome(7, 3, 1, [about(60)])).toMatchObject({ says: ['RECOVERING FROM WOUNDS!!'], at: [73], byte: 43 });
      expect(outcome(7, 3, 1, [rep(59.999 / 100)])).toMatchObject({ says: ['HEALED!!'], at: [83], byte: 83 });
    });

    it('SEEK AID: above 40 RECOVERING!! and the status 4 after; else healed, HEALED!!, maybe discovered', () => {
      expect(outcome(7, 3, 2, [about(40)])).toMatchObject({ says: ['RECOVERING!!'], at: [73], byte: 43, draws: 16 });
      expect(outcome(7, 3, 2, [rndFor(40, 1), rep(79.99 / 100)])).toMatchObject({ says: ['HEALED!!'], byte: 83, draws: 17 });
      expect(outcome(7, 3, 2, [LOW, about(80), 0.5])).toMatchObject({ says: ['HEALED!!', 'DISCOVERED!!'], byte: 83, level: 107, draws: 18 });
    });

    it('FAC: SEEK AID\'s DL + 5 + RND × 5 from a delay of 0 (1 on the quest) is 10 (11), not 9 (10)', () => {
      expect(Math.floor(6 + 5 * TOP)).toBe(10);
      expect(outcome(7, 3, 2, [LOW, HIGH, TOP], { level: 0 })).toMatchObject({ level: 10 });
      expect(outcome(4, 3, 1, [LOW, HIGH, TOP], { level: 0 })).toMatchObject({ level: 10 });
    });
  });

  it('a result: said, then row 20 column 3, the name and the text, then the short pause', () => {
    const su = setup({ un30: 9, computer: true, heroes: { 15: [4, 3] }, rnd: [LOW, LOW, LOW, LOW, about(10), about(70), ...rzs(0).slice(1)] });
    run(su);
    const log = fullLog(su.log);
    const i = log.findIndex((c) => c[0] === 'say');
    expect(log.slice(i, i + result(15, 'RECOVERING!!', 9).length)).toEqual(result(15, 'RECOVERING!!', 9));
  });

  it('a human side\'s RESCUE, chosen with the left arrow', () => {
    const su = setup({ heroes: { 15: [5, 7] }, rnd: [LOW, LOW, LOW, LOW, LOW, 0.5, about(10), ...rzs(0).slice(1), LOW] });
    const r = run(su, [LEFT, SP, SP]);
    expect(json(r.waits)).toEqual([menuWait('captured', 0), menuWait('captured', 2), { kind: 'space', screen: 'champions' }]);
    expect(hero(su, 15)).toBe(87);
    expect(level(su)).toBe(107);
    expect(su.left()).toBe(0);
  });
});

// ---- The delay's FAC cases through the outcomes and Part 9 ---------------------------------------

describe('the delay\'s FAC cases', () => {
  it('DL + 2 is stored: 64 - 2^-26 plus 2 is 66', () => {
    const target = 64 - 2 ** -26;
    const v = findRnd(1 - 2 ** -29, (x) => x < 1 && fac(20).mul(x).add(44).st() === target);
    // Turn 12, level 24, discovered: DL = 24 + 20 + RND × 20 = 64 - 2^-26; REJOIN (RZ 95), healed.
    const su = setup({ turn: 12, level: 24, computer: true, heroes: { 15: [4, 0] }, rnd: [LOW, HIGH, v, LOW, LOW, about(95), LOW, ...rzs(0).slice(1)], screen: false });
    run(su);
    expect(Math.floor(target + 2)).toBe(65);
    expect(level(su)).toBe(66);
    expect(counter(su)).toBe(13);
  });

  it('ABS(100 + DL) is stored: a delay of -9 - 2^-28 gives 91', () => {
    const target = -9 - 2 ** -28;
    const v = findRnd(0.6, (x) => fac(5).mul(x).add(-12).st() === target);
    // Heroes 16-25 OK, rating 9: R = 90; RND TOP: INT(180 / 15) = 12. Friendly patrols of 400: -5.
    // So DL = -17; hero 15's SEEK AID (RZ 50) heals and discovers: -17 + 5 + RND × 5.
    const heroes: Record<number, [number, number]> = { 15: [4, 0] };
    for (let n = 16; n <= 25; n++) heroes[n] = [8, 9];
    const rnd = [TOP, LOW, LOW, LOW, about(50), LOW, HIGH, v, ...Array.from({ length: 10 }, () => SAFE).flat()];
    const su = setup({ computer: true, level: 0, counter: 9, heroes, units: [{ u: 0, troops: 400, side: 0 }], rnd, screen: false });
    run(su);
    expect(su.left()).toBe(0);
    expect(Math.floor(Math.abs(100 + target))).toBe(90);
    expect(level(su)).toBe(91);
    expect(counter(su)).toBe(9);
  });
});

// ---- The limits ---------------------------------------------------------------------------------

describe('the limits', () => {
  it('every hero captured: a menu each, the computer stays, nothing changes', () => {
    const heroes: Record<number, [number, number]> = {};
    for (let n = 15; n <= 25; n++) heroes[n] = [5, n % 10];
    const su = setup({ computer: true, heroes, rnd: [LOW, LOW, ...Array(11).fill(about(85))] });
    run(su);
    for (let n = 15; n <= 25; n++) expect(hero(su, n)).toBe(50 + (n % 10));
    expect(count(su.log, 'init')).toBe(1 + 11);
    expect(su.draws()).toBe(13);
    expect(level(su)).toBe(100);
  });

  it('every hero who takes part wounded on the quest: R is -3 each (Whitestone: plus the seven)', () => {
    // Whitestone, the seven at 89 (R 63) and the eight at 71: R = 63 - 24 = 39. RND 0.5: INT(58.5 / 15) = 3.
    const su = setup({ side: 1, level: 50, computer: true, rnd: [0.5, LOW, ...Array.from({ length: 8 }, () => [LOW, LOW, about(10), LOW]).flat()], screen: false });
    for (const n of SKIPPED) su.state.poke(TU + 544 + n, 89);
    for (const n of taking(1)) su.state.poke(TU + 544 + n, 71);
    run(su);
    expect(su.left()).toBe(0);
    expect(level(su, 1)).toBe(49);
    for (const n of taking(1)) expect(hero(su, n)).toBe(81);
  });
});

// ---- Random runs: the write sets, headless, main memory ------------------------------------------

describe('random runs', () => {
  /** A seeded generator for the setups (not the module's RND). */
  function gen(seed: number): () => number {
    let a = seed * 2654435761;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const STATUSES = [4, 4, 5, 5, 6, 7, 7, 8, 8, 8, 8, 0, 9, 12];

  function randomSetup(seed: number, screen: boolean) {
    const g = gen(seed);
    const pick = <T>(a: readonly T[]) => a[Math.floor(g() * a.length)]!;
    const side = (seed % 2) as 0 | 1;
    const turn = 1 + Math.floor(g() * 60);
    const heroes: Record<number, [number, number]> = {};
    for (const n of range(side)) heroes[n] = [pick(STATUSES), Math.floor(g() * 10)];
    const units: UnitSpec[] = [];
    for (let i = 0; i < 12; i++) units.push({ u: Math.floor(g() * 255), troops: Math.floor(g() * 512), type: pick([0, 1, 5]), side: pick([0, 1, 2]), patrol: g() < 0.7 });
    const su = setup({ side, turn, level: Math.floor(g() * 256), counter: Math.floor(g() * 240), heroes, units, computer: g() < 0.4, un30: 1 + Math.floor(g() * 9), screen, seed, realPictures: false });
    const keys = Array.from({ length: 120 }, () => pick([LEFT, RIGHT, UP, DOWN, SP, SP, SP, KEY_A, KEY_J, KEY_K]));
    return { su, side, keys };
  }

  it('W writes only the side\'s heroes who take part, its level and counter, and $FCA7', () => {
    for (let seed = 1; seed <= 60; seed++) {
      for (const screen of [true, false]) {
        const { su, side, keys } = randomSetup(seed, screen);
        const before = Uint8Array.from(su.state.bytes);
        const r = run(su, keys);
        expect(r.next, `seed ${seed}`).toBe(1);
        const allowed = new Set([...taking(side).map((n) => TU + 544 + n), TU + 570 + side, TU + 572 + side, 0xfca7]);
        su.state.bytes.forEach((b, i) => {
          if (b !== before[i]) expect(allowed.has(0xd000 + i), `seed ${seed}: $${(0xd000 + i).toString(16)}`).toBe(true);
        });
      }
    }
  });

  it('headless and with a screen: the same waits, draws, says and state', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const a = randomSetup(seed, true);
      const ra = run(a.su, a.keys);
      const b = randomSetup(seed, false);
      const rb = run(b.su, b.keys);
      expect(json(rb.waits), `seed ${seed}`).toEqual(json(ra.waits));
      expect(rb.keysLeft).toBe(ra.keysLeft);
      expect(b.su.draws()).toBe(a.su.draws());
      expect(b.su.says.map((x) => x.text)).toEqual(a.su.says.map((x) => x.text));
      expect(Array.from(b.su.state.bytes)).toEqual(Array.from(a.su.state.bytes));
      expect(b.su.log.filter((c) => !['rnd', 'wait', 'say'].includes(c[0] as string))).toEqual([]);
    }
  });

  it('main memory: nothing written outside the screen\'s, the pictures\' and the doc\'s bytes', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const { su, keys } = randomSetup(seed, true);
      const before = Uint8Array.from(su.real!.ram);
      run(su, keys);
      const ram = su.real!.ram;
      for (const [lo, hi] of [[0x800, 0xd80], [16384, 17000], [19024, 0xc000]] as const) {
        for (let a = lo; a < hi; a++) if (ram[a] !== before[a]) throw new Error(`seed ${seed}: ${a} written`);
      }
      expect(ram[9]).toBe(1);
      // $0D80 to $1FFF, between the text page and the hi-res page, is not written at all (the zero
      // page is the screen's own working space, and the hi-res page its drawing).
      for (let a = 0xd80; a < 0x2000; a++) if (ram[a] !== before[a]) throw new Error(`seed ${seed}: ${a} written`);
    }
  });
});


// ---- Cases the mutation run asked for -----------------------------------------------------------

describe('more boundaries', () => {
  /** The level W leaves for a Highlord (level 100, R = 0, turn 5) with these units. */
  function levelWith(units: UnitSpec[]): number {
    const su = setup({ units, rnd: [LOW, HIGH, ...rzs(0)], screen: false });
    run(su, [SP]);
    return level(su);
  }

  it('a dragon\'s troops beside other units: 70 and 75 times exactly', () => {
    // 70 + 69 = 139: 1 off; 70 + 70 = 140: 2 off.
    expect(levelWith([{ u: 0, troops: 1, type: 5, side: 0 }, { u: 1, troops: 69, side: 0 }])).toBe(99);
    expect(levelWith([{ u: 0, troops: 1, type: 5, side: 0 }, { u: 1, troops: 70, side: 0 }])).toBe(98);
    // 75 + 4 = 79: nothing; 75 + 5 = 80: 1 more.
    expect(levelWith([{ u: 0, troops: 1, type: 5, side: 1 }, { u: 1, troops: 4, side: 1 }])).toBe(100);
    expect(levelWith([{ u: 0, troops: 1, type: 5, side: 1 }, { u: 1, troops: 5, side: 1 }])).toBe(101);
    // An enemy of type 4 counts once.
    expect(levelWith([{ u: 0, troops: 160, type: 4, side: 1 }])).toBe(102);
  });

  it('there is no unit 255: the bytes after unit 254 count for nothing', () => {
    // Unit 0's U3, U1 and U7 are where a unit 255's U2, troops and U6 would be.
    const su = setup({ rnd: [LOW, HIGH, ...rzs(0)], screen: false });
    su.state.poke(MG + 3 * 255, 128);
    su.state.poke(MG + 255, 100);
    su.state.poke(MG + 7 * 255, 1);
    run(su, [SP]);
    expect(level(su)).toBe(100);
  });

  it('five heroes wounded on the quest: R = -15, and RND 0 adds exactly 1', () => {
    const heroes: Record<number, [number, number]> = {};
    for (let n = 15; n <= 19; n++) heroes[n] = [7, 4];
    // Each: no capture, no hurt, RZ 10 (WITHDRAW), healed.
    const su = setup({ computer: true, heroes, rnd: [0, LOW, ...Array.from({ length: 5 }, () => [LOW, LOW, about(10), LOW]).flat(), ...rzs(0).slice(5)], screen: false });
    run(su);
    expect(su.left()).toBe(0);
    expect(level(su)).toBe(101);
  });

  it('the capture threshold once discovered is 93 exactly', () => {
    const go = (x: number) => {
      const su = setup({ turn: 12, computer: true, heroes: { 15: [8, 4] }, rnd: [LOW, HIGH, 0.5, x, about(85), LOW, ...rzs(0).slice(1)], screen: false });
      run(su);
      return hero(su, 15);
    };
    expect(go(about(93))).toBe(54);
    expect(go(about(92))).toBe(84);
  });

  it('a hero captured this turn gets the captured menu (a human side waits at it)', () => {
    const su = setup({ heroes: { 15: [8, 4] }, rnd: [LOW, LOW, HIGH, LOW, LOW] });
    const r = run(su, []);
    expect(json(r.waits)).toEqual([menuWait('captured', 0)]);
    expect(screenLog(su.log)).toContainEqual(['print', ' CAPTURED!!']);
  });

  it('SEEK AID\'s discovery sets HS to 1, not more: the next hero\'s threshold is 93', () => {
    // Not captured: the hurt roll 85 (nothing), RZ. Captured (HS above 1): RZ 85, the computer stays.
    const su = setup({ computer: true, heroes: { 15: [4, 3], 16: [8, 2] }, rnd: [LOW, LOW, LOW, LOW, about(50), LOW, HIGH, 0.5, about(90), about(85), LOW, ...rzs(0).slice(2)], screen: false });
    run(su);
    expect(hero(su, 16)).toBe(82);
  });

  it('ESCAPE\'s limits are 15 and 30 exactly', () => {
    const go = (p: number) => {
      const su = setup({ computer: true, heroes: { 15: [5, 5] }, rnd: [LOW, LOW, about(10), about(p), ...rzs(0).slice(1)], screen: false });
      run(su);
      return su.says.map((x) => x.text);
    };
    expect(go(24)).toEqual(['ESCAPED!!']);
    expect(go(39)).toEqual(['ESCAPED & WOUNDED!!']);
  });

  it('a delay just above 300 (301) is 201 after DL - 100, so it becomes 100', () => {
    const units = [{ u: 0, troops: 511, side: 0 }, { u: 1, troops: 511, side: 0 }, { u: 2, troops: 511, side: 0 }];
    const v = rep(0.45);
    expect(Math.floor(fac(20).mul(v).add(292).st())).toBe(301);
    const w = setup({ side: 1, turn: 12, level: 255, counter: 20, units, rnd: [LOW, HIGH, v, ...rzs(1)], screen: false });
    run(w, [SP]);
    expect([counter(w, 1), level(w, 1)]).toEqual([22, 100]);
  });

  it('each picture at 18000, all its bytes; P4\'s 768 leave the tail before it; nothing past a file', () => {
    // Hero 15 wounded, hurt again: P5 then P6. Hero 16 captured: P4.
    const su = setup({ patterned: true, realPictures: false, computer: true, heroes: { 15: [4, 0], 16: [5, 0] }, rnd: [LOW, LOW, LOW, HIGH, LOW, about(85), ...rzs(0).slice(2)] });
    const ram = su.real!.ram;
    ram.fill(0xaa, 16900, 19200);
    const shots: number[][] = [];
    const real = su.real!;
    const delay = real.delay.bind(real);
    real.delay = (...a: Parameters<ScreenApi['delay']>) => {
      shots.push(Array.from(ram.subarray(17999, 19025)));
      delay(...a);
    };
    run(su);
    const p6 = Array.from(fileOf('P6', true));
    const p4 = Array.from(fileOf('P4', true));
    // The killing's pause: P6 in place; the bytes either side untouched.
    expect(shots[0]!.slice(1, 1025)).toEqual(p6);
    expect([shots[0]![0], shots[0]![1025]]).toEqual([0xaa, 0xaa]);
    // At the end: P4 over P6's first 768 bytes, P6's tail after it.
    expect(Array.from(ram.subarray(18000, 18768))).toEqual(p4);
    expect(Array.from(ram.subarray(18768, 19024))).toEqual(p6.slice(768));
    expect([ram[17999], ram[19024], ram[17928]]).toEqual([0xaa, 0xaa, 0xaa]);
  });
});

export type { ModuleContext };
