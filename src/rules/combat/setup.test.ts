// Module F, the battle orders, checked against docs/rules/combat-setup.md: registration and the
// throw without files; the end of the phase (the targets cleared, TU+1 flipped, Q, B or D); the
// search for a battle, test by test (the slot range, the tunnels, the citadel and the fliers);
// the lists handed to H, with the cargo of both sides; the kender taunt; the surround; the
// strengths, the fuzz, the troop words and the odds (with their FAC cases); the human menus,
// their keys and MAP; the computer's orders, its retreat search with `computer-retreat` both
// ways, and its dragons with `dragon-fear` both ways; ADVANCE?; DISPLAY BATTLE? each way, the side
// bonuses and the battle display's figures; what F leaves, byte by byte; a side with every slot
// full; F started again after an attack again; the screen's actions; headless against a screen;
// and comparison mode's streams.

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FileSource, KeyWait, MapTablesApi, ScreenApi } from '../../engine/api';
import { fac } from '../../engine/applesoft/fac';
import { Module } from '../../engine/rules/context';
import { MAP, MG, NA, RX, SL, StateBlock, TU, UD, UN } from '../../engine/state/block';
import { NEW_MODULES } from '../index';
import { mapRoutines } from '../map/routines';
import { runModule, testContext } from '../testing/context';
import { addBonusValue, battleOrders, fuzzTroops, leaderBonus, oddsOf, strengthOf, sumInto, surroundStrength, scaleDef } from './setup';

type Call = unknown[];

// ---- F's file: the DATA in the compiled layout ----------------------------------------------

const LABELS = [
  'DRAGON FEAR', 'ATTACK', 'RETREAT', 'STAND', 'COUNTERATTACK', 'MAP',
  'RETREAT', 'LIGHT', 'HEAVY', 'ABORT', 'MAP', 'NO', 'YES',
];

function fFile(): Uint8Array {
  const text = [...LABELS, ''].join(',');
  const f = new Uint8Array(0x40 + text.length + 1 + 16);
  const ptr = 0x4000 + 0x40;
  f[0x15] = ptr & 0xff;
  f[0x16] = ptr >> 8;
  for (let i = 0; i < text.length; i++) f[0x40 + i] = text.charCodeAt(i) | 0x80;
  return f;
}
const F_FILE = fFile();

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
const DX = [0, 1, 1, 1, 0, -1, -1, -1];
const DY = [-1, -1, 0, 1, 1, 1, 0, -1];

interface UnitFields {
  troops?: number;
  quality?: number;
  item?: number;
  onPatrol?: number;
  moved?: number;
  op?: number;
  carrying?: number;
  race?: number;
  fatigue?: number;
  type?: number;
  owner?: number;
  slot?: number;
  at?: [number, number];
  target?: [number, number];
  /** Array 8 alone (a carried unit's transport). */
  a8?: number;
}

function unit(st: StateBlock, u: number, f: UnitFields): void {
  const troops = f.troops ?? 0;
  st.poke(arr(0, u), troops % 256);
  st.poke(arr(1, u), (f.item ?? 0) + 15 * (f.quality ?? 0) + 128 * Math.floor(troops / 256));
  st.poke(arr(2, u), (f.op ?? 0) + 64 * (f.moved ?? 0) + 128 * (f.onPatrol ?? 0));
  st.poke(arr(3, u), 27 + 128 * (f.carrying ?? 0));
  st.poke(arr(4, u), f.race ?? 0);
  st.poke(arr(5, u), 10 * (f.fatigue ?? 0));
  st.poke(arr(6, u), 3 * (f.type ?? 0) + (f.owner ?? 0));
  st.poke(arr(7, u), f.slot ?? 255);
  st.poke(arr(8, u), f.a8 ?? f.target?.[0] ?? 0);
  st.poke(arr(9, u), f.target?.[1] ?? 0);
  if (f.slot !== undefined && f.slot !== 255) {
    const owner = f.owner ?? 0;
    st.poke(SL + f.slot + 180 * owner, u);
    const [x, y] = f.at ?? [10, 10];
    st.poke(UD + 4 * (f.slot + 180 * owner), x);
    st.poke(UD + 4 * (f.slot + 180 * owner) + 1, y);
    // The map's occupied bit, which the zone of control reads.
    st.poke(MAP + 70 * y + x, st.peek(MAP + 70 * y + x) | 0x80);
  }
}

const word = (st: StateBlock, a: number) => 256 * st.peek(a) + st.peek(a + 1);
const troopWord = (st: StateBlock, side: number, type: number) => word(st, TU + 6 + 20 * side + 2 * type);
const setTile = (st: StateBlock, x: number, y: number, code: number) =>
  st.poke(MAP + 70 * y + x, code | (st.peek(MAP + 70 * y + x) & 0x80));

/** Terrain t at (x, y): a tile code of its own, 20 + t, whose terrain byte is t. */
function setTerrain(st: StateBlock, x: number, y: number, t: number): void {
  setTile(st, x, y, 20 + t);
  st.poke(TU + 94 + 20 + t, t);
}

// ---- Setting up a start of F ----------------------------------------------------------------

interface SetupOpts {
  attacker?: number;
  /** UN+20, UN+21: the computer flags. */
  computer?: [number, number];
  lastSide?: number;
  screen?: boolean;
  rnd?: number[];
  noFiles?: boolean;
  originalBugs?: boolean;
  retreatFix?: boolean;
  fearFix?: boolean;
  keyed?: boolean;
  /** Polls draw (the classic game); otherwise a test hook records them. */
  classicPolls?: boolean;
  strategy?: number;
  delay?: number;
}

function blankState(o: SetupOpts = {}): StateBlock {
  const st = new StateBlock();
  st.poke(TU, 8);
  st.poke(TU + 1, o.attacker ?? 0);
  st.poke(UN + 20, o.computer?.[0] ?? 0);
  st.poke(UN + 21, o.computer?.[1] ?? 0);
  st.poke(UN + 23, o.lastSide ?? 1);
  st.poke(UN + 30, o.delay ?? 3);
  st.poke(TU + 332, 5);
  st.poke(TU + 333, 5);
  st.poke(RX + 51, o.strategy ?? 0);
  for (let i = 0; i < 340; i++) st.poke(SL + i, 255);
  for (let s = 0; s < 340; s++) {
    st.poke(UD + 4 * s, 255);
    st.poke(UD + 4 * s + 1, 255);
  }
  for (let u = 0; u <= 254; u++) {
    st.poke(arr(7, u), 255);
    st.poke(arr(3, u), 27);
    st.poke(arr(9, u), 63);
  }
  for (let d = 1; d <= 8; d++) {
    st.poke(TU + 687 + d, DX[d - 1]! + 1);
    st.poke(TU + 695 + d, DY[d - 1]! + 1);
  }
  // DT's entry 0: the square to the south.
  st.poke(TU + 672, 1);
  st.poke(TU + 680, 2);
  for (let c = 0; c < 128; c++) st.poke(TU + 94 + c, 1);
  return st;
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
  const state = blankState(o);
  prep?.(state);
  const log: Call[] = [];
  const ev: Call[] = [];
  const fixes: Record<string, boolean> = {};
  if (o.retreatFix !== undefined) fixes['computer-retreat'] = o.retreatFix;
  if (o.fearFix !== undefined) fixes['dragon-fear'] = o.fearFix;
  const { ctx, draws } = testContext({
    state,
    screen: o.screen ?? false,
    seed: 5,
    ...(Object.keys(fixes).length ? { fixes } : {}),
    ...(o.originalBugs ? { originalBugs: true } : {}),
  });
  ctx.tables = TABLES;
  let real: ScreenApi | undefined;
  if (ctx.screen) {
    real = ctx.screen;
    ctx.screen = logged(real, log);
    real.onDelay = (cycles) => ev.push(['delay', cycles]);
  }
  if (!o.noFiles) {
    ctx.files = ((name: string) => {
      ev.push(['files', name]);
      if (name !== 'F') throw new Error(`no ${name}`);
      return F_FILE;
    }) as FileSource;
  }
  const said: string[] = [];
  ctx.say = (t) => {
    said.push(t);
    ev.push(['say', t]);
  };
  if (o.keyed) ctx.rndKey = (...k) => ev.push(['rndKey', ...k]);
  if (!o.classicPolls) ctx.rndPoll = () => ev.push(['poll']);
  const drawn: number[] = [];
  // Each scripted value made an Applesoft number (32 bits of mantissa).
  const script = (o.rnd ?? []).map((v) => (Number.isInteger(v * 2 ** 40) ? v : Math.floor(v * 2 ** 32) / 2 ** 32));
  const baseRnd = ctx.rnd;
  ctx.rnd = () => {
    const r = baseRnd();
    const v = script.length ? script.shift()! : r;
    drawn.push(v);
    ev.push(['rnd', v]);
    return v;
  };
  const boxes: number[] = [];
  const writes: [number, number][] = [];
  const poke = state.poke.bind(state);
  state.poke = (a: number, v: number) => {
    if (a === 0xfca7) boxes.push(v);
    writes.push([a, v]);
    poke(a, v);
  };
  return { ctx, state, real, log, ev, drawn, draws, said, boxes, writes };
}

type Setup = ReturnType<typeof setup>;

/** Every value written to address a, in order. */
const wrote = (su: Setup, a: number) => su.writes.filter(([w]) => w === a).map(([, v]) => v);
/** The first battle's order for role r (UN+12+r's second write: step 2.1 writes 0 first). */
const orderOf = (su: Setup, r: number) => wrote(su, UN + 12 + r)[1];

const SP = 32;
function run(su: Setup, keys: number[] = []) {
  return runModule(battleOrders, su.ctx, keys);
}

/**
 * The default battle: Highlord (side 0) attacks from (10, 10) with infantry unit 0 (6 troops,
 * slot 0) the square (11, 10), held by Whitestone's infantry unit 1 (9 troops, slot 0).
 */
function basic(st: StateBlock, att: UnitFields = {}, def: UnitFields = {}): void {
  unit(st, 0, { troops: 6, op: 5, type: 0, owner: 0, slot: 0, at: [10, 10], target: [11, 10], ...att });
  unit(st, 1, { troops: 9, type: 0, owner: 1, slot: 0, at: [11, 10], ...def });
}

/** The draws of the default battle: the kender roll, the defender's fuzz, the attacker's. */
const BASIC_DRAWS = [0.75, 0.5, 0.5];
const HUMAN_KEYS = [SP, SP, SP, SP]; // HEAVY, ADVANCE YES, STAND, DISPLAY NO

const menuWait = (title: string, options: string[], selected: number, side: number): KeyWait =>
  ({ kind: 'menu', title, options, selected, side } as KeyWait);
const ATT_OPTS = ['RETREAT', 'LIGHT', 'HEAVY', 'ABORT', 'MAP'];
const DEF_OPTS = ['RETREAT', 'STAND', 'COUNTERATTACK', 'MAP'];

afterEach(() => vi.restoreAllMocks());

// ---- Registration and files -----------------------------------------------------------------

describe('F: registration and files', () => {
  it('is NEW_MODULES[Module.Combat]', () => {
    expect(NEW_MODULES[Module.Combat]).toBe(battleOrders);
    expect(Module.Combat).toBe(6);
  });

  it('throws without files at its first resumption, having written and drawn nothing', () => {
    const su = setup({ noFiles: true, screen: true }, (st) => basic(st));
    const before = Uint8Array.from(su.state.bytes);
    const ram = Uint8Array.from(su.real!.ram);
    const gen = battleOrders(su.ctx, { fromMap: false, afterNews: false });
    expect(su.draws()).toBe(0);
    expect(() => gen.next(0)).toThrow();
    expect(su.state.bytes).toEqual(before);
    expect(su.real!.ram).toEqual(ram);
    expect(su.log).toEqual([]);
    expect(su.draws()).toBe(0);
  });

  it('reads F\'s file first, before any draw or screen action', () => {
    const su = setup({ screen: true }, (st) => basic(st));
    run(su);
    expect(su.ev[0]).toEqual(['files', 'F']);
    expect(su.ev.filter((e) => e[0] === 'files')).toHaveLength(1);
  });

  it('ignores entry', () => {
    const a = setup({ rnd: BASIC_DRAWS }, (st) => basic(st));
    const b = setup({ rnd: BASIC_DRAWS }, (st) => basic(st));
    const ra = runModule(battleOrders, a.ctx, HUMAN_KEYS, { fromMap: true, afterNews: true });
    const rb = runModule(battleOrders, b.ctx, HUMAN_KEYS);
    expect(ra.next).toBe(rb.next);
    expect(a.state.bytes).toEqual(b.state.bytes);
  });
});

// ---- 13. No battle left ---------------------------------------------------------------------

describe('F: no battle left (step 13)', () => {
  it('clears the targets of the attacking side\'s units with a position, flips TU+1, no draws', () => {
    const su = setup({ keyed: true, attacker: 0 }, (st) => {
      unit(st, 10, { type: 0, owner: 0, slot: 0, at: [5, 5], target: [6, 61], moved: 1 });
      unit(st, 11, { type: 0, owner: 0, slot: 1, at: [5, 6], target: [6, 62], moved: 1 });
      unit(st, 12, { type: 0, owner: 0, slot: 2, at: [5, 7], target: [6, 3], moved: 1 });
      // In slot 3's list but with no position: not cleared.
      unit(st, 13, { type: 0, owner: 0, target: [6, 3] });
      st.poke(SL + 3, 13);
      // Past the side's last slot: not cleared.
      unit(st, 14, { type: 0, owner: 0, slot: 6, at: [5, 9], target: [6, 3], moved: 1 });
      // The other side's: not cleared.
      unit(st, 15, { type: 0, owner: 1, slot: 0, at: [30, 30], target: [6, 3] });
    });
    const r = run(su);
    expect(r.waits).toEqual([]);
    expect(su.state.peek(arr(9, 10))).toBe(63);
    expect(su.state.peek(arr(9, 11))).toBe(62);
    expect(su.state.peek(arr(9, 12))).toBe(63);
    expect(su.state.peek(arr(9, 13))).toBe(3);
    expect(su.state.peek(arr(9, 14))).toBe(3);
    expect(su.state.peek(arr(9, 15))).toBe(3);
    expect(su.state.peek(TU + 1)).toBe(1);
    expect(su.draws()).toBe(0);
    expect(su.ev.filter((e) => e[0] !== 'files')).toEqual([['rndKey', 'combat end', 8, 0]]);
  });

  it('an empty slot with a position writes U9 + 255 (SL+0) when below 62', () => {
    const su = setup({}, (st) => {
      st.poke(UD + 4 * 2, 7);
      st.poke(UD + 4 * 2 + 1, 7);
      st.poke(SL + 0, 40); // U9 + 255 = SL + 0
    });
    run(su);
    expect(su.state.peek(SL + 0)).toBe(63);
  });

  it('returns Q when the new side is UN+23, else B for a computer side, else D', () => {
    const q = setup({ attacker: 0, lastSide: 1 });
    expect(run(q).next).toBe(Module.NextTurn);
    const b = setup({ attacker: 0, lastSide: 0, computer: [0, 1] });
    expect(run(b).next).toBe(Module.ComputerTurn);
    expect(b.state.peek(TU + 1)).toBe(1);
    const d = setup({ attacker: 1, lastSide: 1, computer: [0, 1] });
    expect(run(d).next).toBe(Module.Movement);
    expect(d.state.peek(TU + 1)).toBe(0);
  });

  it('sets UN+10…19 to 0 and NA+560…619 to 255 even with no battle', () => {
    const su = setup({}, (st) => {
      for (let i = 0; i < 10; i++) st.poke(UN + 10 + i, 9);
      for (let i = 0; i < 60; i++) st.poke(NA + 560 + i, 7);
      st.poke(NA + 559, 7);
      st.poke(NA + 620, 7);
    });
    run(su);
    for (let i = 0; i < 10; i++) expect(su.state.peek(UN + 10 + i)).toBe(0);
    for (let i = 0; i < 60; i++) expect(su.state.peek(NA + 560 + i)).toBe(255);
    expect(su.state.peek(NA + 559)).toBe(7);
    expect(su.state.peek(NA + 620)).toBe(7);
    expect(su.state.peek(UN + 9)).toBe(0); // never written (0 to begin with)
  });

  it('the screen at the start and end: home and clear only', () => {
    const su = setup({ screen: true });
    run(su);
    expect(su.log).toEqual([['home'], ['call', 3528]]);
  });
});

// ---- 2. Finding a battle --------------------------------------------------------------------

describe('F: finding a battle (step 2)', () => {
  const found = (prep: (st: StateBlock) => void, o: SetupOpts = {}) => {
    const su = setup({ rnd: BASIC_DRAWS, ...o }, prep);
    const r = run(su, HUMAN_KEYS);
    return { su, r, battle: r.waits.length > 0 };
  };

  it('the default battle is found', () => {
    const { r } = found((st) => basic(st));
    expect(r.next).toBe(Module.Battle);
  });

  it.each([
    ['target y 63', { target: [11, 63] as [number, number] }],
    ['moved', { moved: 1 }],
    ['a leader', { type: 7 }],
    ['a wizard', { type: 9 }],
    ['two squares away', { at: [9, 10] as [number, number] }],
    ['two rows away', { at: [11, 12] as [number, number] }],
  ])('skips a unit: %s', (_n, f) => {
    const { battle, r } = found((st) => basic(st, f));
    expect(battle).toBe(false);
    expect(r.next).not.toBe(Module.Battle);
  });

  it('skips a target in row 63 even from a square one row away (row 62, off the map)', () => {
    const { battle, r } = found((st) => basic(st, { at: [10, 62], target: [11, 63] }, { at: [11, 63] }));
    expect(battle).toBe(false);
    expect(r.next).toBe(Module.NextTurn);
  });

  it('skips an empty slot (255)', () => {
    const { battle } = found((st) => {
      basic(st);
      st.poke(SL + 0, 255);
    });
    expect(battle).toBe(false);
  });

  it('skips an empty target square, and one of the attacker\'s own', () => {
    expect(found((st) => basic(st, { target: [11, 11] })).battle).toBe(false);
    const own = found((st) => {
      basic(st, {}, { owner: 0, slot: 1 });
      st.poke(SL + 180, 255);
      st.poke(UD + 4 * 180, 255);
      st.poke(UD + 4 * 180 + 1, 255);
    });
    expect(own.battle).toBe(false);
  });

  it('a unit next to the target diagonally attacks', () => {
    expect(found((st) => basic(st, { at: [10, 11] })).battle).toBe(true);
  });

  it('runs the slots from 0 to TU+332+attacker, that slot included', () => {
    const mk = (last: number) => found((st) => {
      st.poke(TU + 332, last);
      basic(st, { slot: 5 });
    });
    expect(mk(5).battle).toBe(true);
    expect(mk(4).battle).toBe(false);
    // Whitestone attacking reads TU+333.
    const ws = found((st) => {
      st.poke(TU + 333, 2);
      st.poke(TU + 332, 0);
      unit(st, 0, { troops: 6, op: 5, owner: 1, slot: 2, at: [10, 10], target: [11, 10] });
      unit(st, 1, { troops: 9, owner: 0, slot: 0, at: [11, 10] });
    }, { attacker: 1 });
    expect(ws.battle).toBe(true);
  });

  it('a slot at 0 still runs once (FOR at least once)', () => {
    expect(found((st) => {
      st.poke(TU + 332, 0);
      basic(st);
    }).battle).toBe(true);
  });

  describe('tunnels', () => {
    it.each([
      [1, 15, false], [1, 5, false], [15, 1, false], [5, 1, false],
      [6, 15, true], [6, 5, true], [15, 6, true], [5, 6, true],
      [5, 15, true], [15, 5, true], [5, 5, false], [15, 15, false], [1, 1, true],
    ])('from terrain %i to %i: attacks %s', (from, to, attacks) => {
      const { battle } = found((st) => {
        basic(st);
        setTerrain(st, 10, 10, from);
        setTerrain(st, 11, 10, to);
      });
      expect(battle).toBe(attacks);
    });

    it('a unit next to the target that may not attack is not an attacker in step 4', () => {
      const { su } = found((st) => {
        basic(st);
        unit(st, 2, { troops: 4, owner: 0, slot: 1, at: [11, 11], target: [11, 10] });
        setTerrain(st, 11, 11, 15);
      });
      expect(su.state.peek(arr(2, 2)) & 64).toBe(0);
      expect(su.state.peek(TU + 299)).toBe(0);
      expect(su.state.peek(TU + 300)).toBe(0); // only one attacker (0 never written)
    });
  });

  describe('the citadel and the fliers', () => {
    const citadel = (attType: number, citadelLast: boolean) => found((st) => {
      basic(st, { type: attType });
      if (citadelLast) {
        unit(st, 1, { troops: 9, type: 6, owner: 1, slot: 1, at: [11, 10] });
        unit(st, 2, { troops: 9, type: 0, owner: 1, slot: 0, at: [11, 10] });
      } else {
        unit(st, 1, { troops: 9, type: 6, owner: 1, slot: 0, at: [11, 10] });
        unit(st, 2, { troops: 9, type: 0, owner: 1, slot: 1, at: [11, 10] });
      }
    }, { rnd: [0.75, 0.5, 0.5, 0.5] });

    it('a citadel listed last is not attacked by ground troops', () => {
      expect(citadel(0, true).battle).toBe(false);
      expect(citadel(1, true).battle).toBe(false);
    });
    it.each([3, 4, 5])('it is by a flier (type %i)', (t) => {
      expect(citadel(t, true).battle).toBe(true);
    });
    it('only the last listed counts: a citadel listed first is attacked', () => {
      expect(citadel(0, false).battle).toBe(true);
    });
    it('a skipped citadel candidate leaves defCount 0, and the next candidate fills TU+252 from 0', () => {
      const { su, battle } = found((st) => {
        st.poke(TU + 332, 1);
        unit(st, 1, { troops: 9, type: 6, owner: 1, slot: 0, at: [11, 10] });
        unit(st, 0, { troops: 6, op: 5, owner: 0, slot: 0, at: [10, 10], target: [11, 10] });
        unit(st, 3, { troops: 6, op: 5, owner: 0, slot: 1, at: [20, 20], target: [21, 20] });
        unit(st, 4, { troops: 9, owner: 1, slot: 1, at: [21, 20] });
      });
      expect(battle).toBe(true);
      expect(su.state.peek(TU + 252)).toBe(4);
      expect(su.state.peek(UN + 16)).toBe(1);
      expect(su.state.peek(TU + 299)).toBe(3);
    });
  });
});

// ---- The lists ------------------------------------------------------------------------------

describe('F: the lists handed to H', () => {
  it('defenders in listing order, attackers by direction, attackers marked moved, defenders not', () => {
    const su = setup({ rnd: [0.75, 0.5, 0.5, 0.5, 0.5, 0.5] }, (st) => {
      basic(st, { onPatrol: 1, op: 9 });
      unit(st, 5, { troops: 3, owner: 1, slot: 3, at: [11, 10] });
      // North of the target (d = 1): unit 6; west (d = 7): unit 0 (the candidate), and unit 7.
      unit(st, 6, { troops: 4, op: 2, owner: 0, slot: 1, at: [11, 9], target: [11, 10] });
      unit(st, 7, { troops: 4, op: 4, owner: 0, slot: 2, at: [10, 10], target: [11, 10] });
      // Same square, other target: not listed.
      unit(st, 8, { troops: 4, op: 4, owner: 0, slot: 3, at: [10, 10], target: [9, 9] });
      // Moved already: not listed.
      unit(st, 9, { troops: 4, op: 4, moved: 1, owner: 0, slot: 4, at: [12, 10], target: [11, 10] });
    });
    const r = run(su, HUMAN_KEYS);
    expect(r.next).toBe(Module.Battle);
    expect([su.state.peek(TU + 252), su.state.peek(TU + 253)]).toEqual([1, 5]);
    expect([su.state.peek(TU + 299), su.state.peek(TU + 300), su.state.peek(TU + 301)]).toEqual([6, 0, 7]);
    expect(su.state.peek(UN + 16)).toBe(2);
    expect(su.state.peek(UN + 17)).toBe(3);
    // Marked: OP and patrol kept, bit 6 set.
    expect(su.state.peek(arr(2, 0))).toBe(9 + 64 + 128);
    expect(su.state.peek(arr(2, 6))).toBe(2 + 64);
    expect(su.state.peek(arr(2, 7))).toBe(4 + 64);
    expect(su.state.peek(arr(2, 8))).toBe(4);
    expect(su.state.peek(arr(2, 1))).toBe(0);
    expect(su.state.peek(arr(2, 5))).toBe(0);
  });

  it('the last square listed leaves its slots in UN+0…', () => {
    // A lone defender: step 5 lists the neighbours last; (12, 11) holds two attacker slots.
    const su = setup({ rnd: BASIC_DRAWS }, (st) => {
      basic(st);
      unit(st, 20, { troops: 1, moved: 1, owner: 0, slot: 4, at: [10, 9], target: [0, 0] });
      unit(st, 21, { troops: 1, moved: 1, owner: 0, slot: 3, at: [10, 9], target: [0, 0] });
    });
    run(su, HUMAN_KEYS);
    // The last listing is step 5's d = 8, (10, 9): slots 3 and 4 of side 0.
    expect([su.state.peek(UN + 0), su.state.peek(UN + 1)]).toEqual([3, 4]);
  });

  it('a defending transport\'s cargo follows it, into NA+560 too, and the scan into TU+272', () => {
    const su = setup({ rnd: [0.75, 0.5, 0.5, 0.5, 0.5] }, (st) => {
      basic(st, {}, { type: 2, carrying: 1, troops: 3 });
      unit(st, 30, { troops: 5, type: 0, carrying: 1, a8: 1, owner: 1 });
      unit(st, 31, { troops: 5, type: 8, carrying: 1, a8: 1, owner: 1 });
      // Not cargo: not carried, another transport's, or a type 2–6.
      unit(st, 32, { troops: 5, type: 0, carrying: 0, a8: 1, owner: 1 });
      unit(st, 33, { troops: 5, type: 0, carrying: 1, a8: 2, owner: 1 });
      unit(st, 34, { troops: 5, type: 3, carrying: 1, a8: 1, owner: 1 });
      unit(st, 35, { troops: 5, type: 9, carrying: 1, a8: 1, owner: 1 });
      unit(st, 36, { troops: 5, type: 7, carrying: 1, a8: 1, owner: 1 });
    });
    run(su, HUMAN_KEYS);
    const list = [0, 1, 2, 3, 4].map((i) => su.state.peek(TU + 252 + i));
    // Type 7 is above 6: a leader is cargo too.
    expect(list).toEqual([1, 30, 31, 35, 36]);
    expect(su.state.peek(UN + 16)).toBe(5);
    expect([0, 1, 2, 3, 4].map((i) => su.state.peek(NA + 560 + i))).toEqual([30, 31, 35, 36, 255]);
    expect([0, 1, 2, 3, 4].map((i) => su.state.peek(TU + 272 + i))).toEqual([30, 31, 35, 36, 0]);
    // Defenders' cargo is not marked.
    expect(su.state.peek(arr(2, 30)) & 64).toBe(0);
  });

  it.each([2, 3, 4, 6])('a transport of type %i carries; type 0 with the bit does not', (t) => {
    const mk = (type: number) => {
      const su = setup({ rnd: [0.75, 0.5, 0.5, 0.5, 0.5] }, (st) => {
        // A citadel is attacked only by fliers: a pegasus attacks.
        basic(st, { type: type === 6 ? 3 : 0 }, { type, carrying: 1 });
        unit(st, 30, { troops: 5, type: 0, carrying: 1, a8: 1, owner: 1 });
      });
      run(su, HUMAN_KEYS);
      return su.state.peek(UN + 16);
    };
    expect(mk(t)).toBe(2);
    expect(mk(0)).toBe(1);
  });

  it('an attacking transport\'s cargo follows it, into NA+590, marked moved', () => {
    const su = setup({ rnd: [0.75, 0.5, 0.5, 0.5, 0.5] }, (st) => {
      basic(st, { type: 2, carrying: 1, troops: 3 });
      unit(st, 40, { troops: 5, op: 3, onPatrol: 1, type: 1, carrying: 1, a8: 0, owner: 0 });
    });
    run(su, HUMAN_KEYS);
    expect([su.state.peek(TU + 299), su.state.peek(TU + 300)]).toEqual([0, 40]);
    expect(su.state.peek(UN + 17)).toBe(2);
    expect(su.state.peek(NA + 590)).toBe(40);
    expect(su.state.peek(NA + 591)).toBe(255);
    expect(su.state.peek(NA + 560)).toBe(255);
    expect(su.state.peek(arr(2, 40))).toBe(3 + 64 + 128);
    expect(su.state.peek(TU + 272)).toBe(40);
  });
});

// ---- 3. The kender taunt --------------------------------------------------------------------

describe('F: the kender taunt (step 3)', () => {
  const kender = (r: number, race: number, screen = false) => {
    const su = setup({ screen, rnd: [r, 0.5, 0.5, 0.5], delay: 2 }, (st) => {
      basic(st, { at: [11, 9] }, { race }); // the candidate north of the target (d = 1)
      unit(st, 2, { troops: 4, owner: 0, slot: 1, at: [12, 10], target: [11, 10] }); // east, d = 3
    });
    const r0 = run(su, HUMAN_KEYS);
    return { su, r: r0 };
  };

  it('is drawn without kender too', () => {
    const { su } = kender(0.5, 0);
    expect(su.drawn[0]).toBe(0.5);
    expect(su.said).toEqual([]);
    expect(su.state.peek(UN + 17)).toBe(2);
  });

  it('r ≤ 50 with a kender: the message, and only the first direction with attackers', () => {
    const { su } = kender(0.5, 14);
    expect(su.said).toEqual(['KENDER TAUNT SUCCESSFUL!']);
    expect(su.state.peek(UN + 17)).toBe(1);
    expect(su.state.peek(TU + 299)).toBe(0);
    expect(su.state.peek(arr(2, 2)) & 64).toBe(0);
    expect(su.boxes.slice(0, 2)).toEqual([39, 32]);
  });

  it('r above 50: no message, every direction', () => {
    const { su } = kender(0.5000000002328306, 14);
    expect(su.said).toEqual([]);
    expect(su.state.peek(UN + 17)).toBe(2);
  });

  it('the message box with a screen, and its pause', () => {
    const { su } = kender(0.5, 14, true);
    const i = su.log.findIndex((c) => c[0] === 'boxAt' && c[1] === 5);
    expect(su.log.slice(i - 3, i + 10)).toEqual([
      ['home'], ['call', 3528], ['boxAt', 0, 0, 39, 23], ['boxAt', 5, 9, 32, 13],
      ['vtab', 12], ['htab', 8], ['print', 'KENDER TAUNT SUCCESSFUL!'], ['cr'], ['mark', 0x4ef7],
      ['delay', 5000], ['home'], ['call', 3528], ['home'],
    ]);
    expect(su.log[0]).toEqual(['home']);
    expect(su.log[1]).toEqual(['call', 3528]);
    expect(su.log[2]).toEqual(['home']);
    expect(su.ev.filter((e) => e[0] === 'delay')).toHaveLength(1);
    // say comes before the box.
    const said = su.ev.findIndex((e) => e[0] === 'say');
    const delay = su.ev.findIndex((e) => e[0] === 'delay');
    expect(said).toBeLessThan(delay);
  });
});

// ---- 5. The surround ------------------------------------------------------------------------

describe('F: surrounded? (step 5)', () => {
  /** A target at the corner (0, 0): five neighbours off the map, the rest under the attacker's ZOC. */
  const corner = (o: SetupOpts, extra?: (st: StateBlock) => void, keys = HUMAN_KEYS) => {
    const su = setup({ rnd: [0.75, 0.5, 0.5, 0.5, 0.5, 0.5], ...o }, (st) => {
      unit(st, 0, { troops: 60, op: 5, owner: 0, slot: 0, at: [1, 1], target: [0, 0] });
      unit(st, 1, { troops: 9, owner: 1, slot: 0, at: [0, 0] });
      extra?.(st);
    });
    const r = run(su, keys);
    return { su, r };
  };

  it('count 8: one draw, TU+632 = |INT(20 r) + 35 + 15 × fortClass − 2 × fast|', () => {
    const { su } = corner({ rnd: [0.75, 0.5, 0.5, 0.5] });
    // a = INT(20 × 0.5) + 35 = 45; fast: OP 5 is above 3 (infantry): 1.
    expect(su.drawn.slice(0, 2)).toEqual([0.75, 0.5]);
    expect(su.state.peek(TU + 632)).toBe(43);
  });

  it('a fort (terrain 14) adds 30; terrain 9 adds 15', () => {
    const f14 = corner({ rnd: [0.75, 0.5, 0.5, 0.5] }, (st) => setTerrain(st, 0, 0, 14));
    expect(f14.su.state.peek(TU + 632)).toBe(73);
    const f9 = corner({ rnd: [0.75, 0.5, 0.5, 0.5] }, (st) => setTerrain(st, 0, 0, 9));
    expect(f9.su.state.peek(TU + 632)).toBe(58);
  });

  it('|v|: a negative sum is made positive', () => {
    const { su } = corner({ rnd: [0.75, 0, 0.5, 0.5, 0.5] }, (st) => {
      // Twenty fast cavalry around the corner: fast 21, a = 35, v = 35 − 42 = −7.
      for (let i = 0; i < 20; i++) {
        unit(st, 50 + i, { troops: 1, op: 13, type: 1, owner: 0, slot: 1 + i, at: [1, 0], target: [0, 0] });
      }
      st.poke(TU + 332, 25);
    }, [SP, SP, SP, SP]);
    expect(su.state.peek(TU + 632)).toBe(7);
  });

  it('fast: OP above 3 for infantry, cavalry and Draconians; above 12 for the others', () => {
    const mk = (type: number, op: number) => corner({ rnd: [0.75, 0.5, 0.5, 0.5] }, (st) => {
      unit(st, 0, { troops: 60, op, type, owner: 0, slot: 0, at: [1, 1], target: [0, 0] });
    }).su.state.peek(TU + 632);
    expect(mk(0, 3)).toBe(45);
    expect(mk(0, 4)).toBe(43);
    expect(mk(8, 4)).toBe(43);
    expect(mk(1, 4)).toBe(43);
    expect(mk(3, 12)).toBe(45);
    expect(mk(3, 13)).toBe(43);
  });

  it('a square of the defender next to the target: no surround, no draw', () => {
    const { su } = corner({ rnd: [0.75, 0.5, 0.5] }, (st) => {
      unit(st, 2, { troops: 9, owner: 1, slot: 1, at: [0, 1] });
    });
    expect(su.state.peek(TU + 632)).toBe(100);
    expect(su.drawn.slice(0, 3)).toEqual([0.75, 0.5, 0.5]);
    expect(su.drawn).toHaveLength(3);
  });

  it('a neighbour without the attacker\'s ZOC: no surround', () => {
    const su = setup({ rnd: BASIC_DRAWS }, (st) => basic(st));
    run(su, HUMAN_KEYS);
    expect(su.state.peek(TU + 632)).toBe(100);
    expect(su.drawn).toHaveLength(3);
  });

  it('a human attacker: DEFENDER IS SURROUNDED!! before its battle screen', () => {
    const { su, r } = corner({ screen: true, rnd: [0.75, 0.5, 0.5, 0.5] });
    expect(su.said).toEqual(['DEFENDER IS SURROUNDED!!']);
    expect(r.waits[0]).toEqual(menuWait('HIGHLORD ORDERS:', ATT_OPTS, 2, 0));
    const msg = su.log.findIndex((c) => c[0] === 'print' && c[1] === 'DEFENDER IS SURROUNDED!!');
    const screen = su.log.findIndex((c) => c[0] === 'print' && c[1] === 'HIGHLORD UNITS');
    expect(msg).toBeGreaterThan(0);
    expect(screen).toBeGreaterThan(msg);
  });

  it('a computer attacker: the message after deciding (not when it aborts)', () => {
    // Strong attacker: odds 100, HEAVY, then the computer's draw, then the message.
    const { su } = corner({ computer: [1, 0], keyed: true, rnd: [0.75, 0.5, 0.5, 0.5, 0.3] }, undefined, [SP, SP, SP]);
    const said = su.ev.findIndex((e) => e[0] === 'say');
    const rnds = su.ev.map((e, i) => [e[0], i] as const).filter(([k]) => k === 'rnd').map(([, i]) => i);
    expect(rnds).toHaveLength(5);
    expect(said).toBeGreaterThan(rnds[4]!);
    expect(su.state.peek(UN + 13)).toBe(2);
    // A weak computer attacker aborts: no message.
    const weak = corner({ computer: [1, 0], rnd: [0.75, 0.5, 0.5, 0.5, 0.3] }, (st) => {
      unit(st, 0, { troops: 1, op: 5, owner: 0, slot: 0, at: [1, 1], target: [0, 0] });
      unit(st, 1, { troops: 200, owner: 1, slot: 0, at: [0, 0] });
    }, []);
    expect(weak.su.said).toEqual([]);
    expect(orderOf(weak.su, 1)).toBe(3);
  });

  it('a human attacker against a computer defender: the message; and none for the defender\'s turn', () => {
    const { su } = corner({ computer: [0, 1], rnd: [0.75, 0.5, 0.5, 0.5] }, undefined, [SP, SP, SP]);
    expect(su.said).toEqual(['DEFENDER IS SURROUNDED!!']);
  });
});

// ---- 6 and 7. Strengths, fuzz, troop words, odds ---------------------------------------------

describe('F: the strengths and the odds (steps 6 and 7)', () => {
  it('the FAC cases of the strength', () => {
    // s2, troops 1, fatigue 0, quality 1.
    expect(strengthOf(1, 1, 0, 0)).toBe(1.0499999998137355);
    expect(1 * 105 / 100).toBe(1.05);
    // def's sum: s2 of troops 1, fatigue 1, quality 0.
    const s2 = strengthOf(1, 0, 1, 0);
    expect(s2).toBe(0.9899999999906868);
    expect(sumInto(1, s2)).toBe(1.9900000002235174);
    expect(1 + s2).toBe(1.9899999999906868);
    // def × factor.
    expect(scaleDef(1, 47)).toBe(0.4699999999720603);
    expect(1 * 47 / 100).toBe(0.47);
    // The fuzz.
    const r = (2 ** 31 - 1) * 2 ** -32;
    expect(fuzzTroops(1, r)).toBe(2);
    expect(Math.floor(1 + 1 * (7 + 6 * r) / 10)).toBe(1);
  });

  it('a dragon or wizard counts 150 times its troops', () => {
    expect(strengthOf(2, 0, 0, 5)).toBe(300);
    expect(strengthOf(2, 0, 0, 9)).toBe(300);
    expect(strengthOf(2, 0, 0, 6)).toBe(2);
  });

  it('the odds\' FAC cases', () => {
    expect(oddsOf(7, 10)).toBe(6);
    expect(Math.floor(10 * (7 / 10))).toBe(7);
    expect(oddsOf(11, 10)).toBe(10);
    expect(oddsOf(101, 10)).toBe(100);
    expect(oddsOf(100, 10)).toBe(100);
    // att equal to t (10 × def, stored) is not above it: INT(10 × (att ÷ def)) in the FAC is 99.
    const def = fac(997).divInto(998).st();
    const t = fac(def).mul(10).st();
    expect(def).toBe(1.00100300880149);
    expect(t).toBe(10.010030087083578);
    expect(oddsOf(t, def)).toBe(99);
  });

  it('the surround\'s roll', () => {
    expect(surroundStrength(0.5)).toBe(45);
    expect(surroundStrength(0.75)).toBe(50);
    // INT: 20 × 0.53125 = 10.625.
    expect(surroundStrength(0.53125)).toBe(45);
  });

  it('the troop words: fuzzed counts by side and type; zeroed first', () => {
    const su = setup({ rnd: [0.75, 0, 0.5, 0.5, 0.5, 0.5] }, (st) => {
      for (let i = 6; i <= 45; i++) st.poke(TU + i, 77);
      basic(st, {}, { troops: 300 });
      unit(st, 2, { troops: 4, owner: 1, slot: 1, type: 7, at: [11, 10] }); // a leader: not fuzzed
      unit(st, 3, { troops: 4, owner: 0, slot: 1, type: 1, at: [10, 11], target: [11, 10] });
      unit(st, 4, { troops: 4, owner: 0, slot: 2, type: 3, at: [10, 11], target: [11, 10] });
    });
    run(su, HUMAN_KEYS);
    // Defender: INT(1 + 300 × (7 ÷ 10)) is 210 in the FAC (JavaScript 211); the leader 4.
    // Attackers: 6 → 7 (r 0.5), 4 → 5, 4 → 5.
    expect(troopWord(su.state, 1, 0)).toBe(210);
    expect(Math.floor(1 + 300 * (7 / 10))).toBe(211);
    expect(troopWord(su.state, 1, 7)).toBe(4);
    expect(troopWord(su.state, 0, 0)).toBe(7);
    expect(troopWord(su.state, 0, 1)).toBe(5);
    expect(troopWord(su.state, 0, 3)).toBe(5);
    expect(su.state.peek(TU + 6 + 20 + 0)).toBe(0);
    expect(su.state.peek(TU + 6 + 20 + 1)).toBe(210);
    for (const t of [2, 4, 5, 6, 8, 9]) expect(troopWord(su.state, 0, t)).toBe(0);
    // One draw for each fuzzed unit: the defender's, then the attackers' (directions S then W).
    expect(su.drawn).toHaveLength(5);
  });

  it('a troop word over 255 carries into its high byte', () => {
    const su = setup({ rnd: [0.75, 0.5, 0.5] }, (st) => basic(st, {}, { troops: 300 }));
    run(su, HUMAN_KEYS);
    expect(su.state.peek(TU + 26)).toBe(1);
    expect(su.state.peek(TU + 27)).toBe(301 - 256);
  });

  it('a computer attacker ABORTs at att 7 against def 10 (odds 6, JavaScript 7), and the battle is dropped', () => {
    const su = setup({ computer: [1, 0], rnd: [0.75, 0.5, 0.5, 0.25] }, (st) => basic(st));
    const r = run(su, []);
    expect(r.waits).toEqual([]);
    expect(orderOf(su, 1)).toBe(3);
    // Back to step 2, which sets UN+13 to 0 again.
    expect(su.state.peek(UN + 13)).toBe(0);
    // The attacker stays marked; the phase ends.
    expect(su.state.peek(arr(2, 0)) & 64).toBe(64);
    expect(r.next).toBe(Module.NextTurn);
    expect(su.state.peek(TU + 1)).toBe(1);
  });

  it('att 11 against def 10: odds 10, LIGHT (JavaScript\'s 11 would be HEAVY)', () => {
    const su = setup({ computer: [1, 0], rnd: [0.75, 0.5, 0.5, 0.25] }, (st) => basic(st, { troops: 10 }));
    run(su, [SP, SP]);
    expect(su.state.peek(UN + 13)).toBe(1);
  });

  it('only leaders and wizards attacking (a kender stop at a leader): dropped, then found again', () => {
    // The candidate (unit 0) is west of the target (d = 7); a leader north of it (d = 1) is the
    // first attacker, and the taunt stops there: the attackers are the leader alone.
    const su = setup({ rnd: [0.5, 0.5, 0.75, 0.5, 0.5] }, (st) => {
      basic(st, {}, { race: 14 });
      unit(st, 2, { troops: 3, type: 7, owner: 0, slot: 1, at: [11, 9], target: [11, 10] });
    });
    const r = run(su, HUMAN_KEYS);
    expect(r.next).toBe(Module.Battle);
    expect(su.said).toEqual(['KENDER TAUNT SUCCESSFUL!']);
    // The leader stays marked; the second search's battle has unit 0 alone.
    expect(su.state.peek(arr(2, 2)) & 64).toBe(64);
    expect(su.state.peek(TU + 299)).toBe(0);
    expect(su.state.peek(UN + 17)).toBe(1);
    // Draws: kender, the defender's fuzz (dropped); kender, both fuzzes.
    expect(su.drawn).toEqual([0.5, 0.5, 0.75, 0.5, 0.5]);
    // The second battle's troop words are set afresh: the leader's 3 are gone.
    expect(troopWord(su.state, 0, 7)).toBe(0);
  });

  it('a defending leader alone does not drop the battle (onlyLeaders is set again for the attackers)', () => {
    const su = setup({ rnd: [0.75, 0.5, 0.5] }, (st) => {
      basic(st, {}, { type: 7, troops: 2 });
    });
    const r = run(su, [SP, SP, SP, SP]);
    expect(r.next).toBe(Module.Battle);
  });
});

// ---- 8.2 The human menus --------------------------------------------------------------------

describe('F: a human side\'s orders (8.2)', () => {
  it('the waits of a battle between two humans, in order, each after a poll', () => {
    const su = setup({ rnd: BASIC_DRAWS }, (st) => basic(st));
    const r = run(su, HUMAN_KEYS);
    expect(r.waits).toEqual([
      menuWait('HIGHLORD ORDERS:', ATT_OPTS, 2, 0),
      menuWait('ADVANCE?', ['NO', 'YES'], 1, 0),
      menuWait('WHITESTONE ORDERS:', DEF_OPTS, 1, 1),
      menuWait('DISPLAY BATTLE?', ['NO', 'YES'], 0, 0),
    ]);
    expect(Object.keys(r.waits[0]!)).toEqual(['kind', 'title', 'options', 'selected', 'side']);
    expect(r.next).toBe(Module.Battle);
    expect(r.keysLeft).toBe(0);
    expect(su.state.peek(UN + 13)).toBe(2);
    expect(su.state.peek(UN + 12)).toBe(1);
    expect(su.state.peek(TU + 2)).toBe(1);
    expect(su.state.peek(TU + 633)).toBe(1);
    // Polls: one before each wait.
    const kinds = su.ev.filter((e) => e[0] === 'poll' || e[0] === 'rnd').map((e) => e[0]);
    expect(kinds).toEqual(['rnd', 'rnd', 'rnd', 'poll', 'poll', 'poll', 'poll']);
  });

  it('in the classic game, each poll is a draw', () => {
    const su = setup({ classicPolls: true }, (st) => basic(st));
    run(su, HUMAN_KEYS);
    expect(su.draws()).toBe(7);
  });

  it('the keys: ← → move round, ↑ ↓ (a step of the count) stay; others are ignored with a poll', () => {
    const su = setup({ rnd: BASIC_DRAWS }, (st) => basic(st));
    const r = run(su, [8, 74, 21, 75, 21, 21, 10, 77, 11, 73, 106, 65, SP]);
    const sel = r.waits.map((w) => (w as { selected: number }).selected);
    // 2 → 1 → 0 → 1 → 2 → 3 → 4 → (↓ ↓ ↑ ↑ stay) → j, A ignored.
    expect(sel.slice(0, 13)).toEqual([2, 1, 0, 1, 2, 3, 4, 4, 4, 4, 4, 4, 4]);
    // Space on 4 is MAP.
    expect(r.waits[13]).toEqual({ kind: 'space', screen: 'map' });
    // Each wait a new object.
    expect(new Set(r.waits).size).toBe(r.waits.length);
    expect(su.ev.filter((e) => e[0] === 'poll')).toHaveLength(14);
  });

  it('wraps: ← from 0 to the last, → from the last to 0', () => {
    const su = setup({ rnd: BASIC_DRAWS }, (st) => basic(st));
    const r = run(su, [8, 8, 8, 21, SP]);
    expect(r.waits.map((w) => (w as { selected: number }).selected)).toEqual([2, 1, 0, 4, 0, 1]);
  });

  it('a human attacker\'s RETREAT, LIGHT and ABORT', () => {
    const order = (keys: number[]) => {
      const su = setup({ rnd: BASIC_DRAWS }, (st) => basic(st));
      const r = run(su, keys);
      return { su, r };
    };
    expect(order([8, 8, SP, SP, SP, SP]).su.state.peek(UN + 13)).toBe(0);
    expect(order([8, SP, SP, SP, SP]).su.state.peek(UN + 13)).toBe(1);
    const abort = order([21, SP]);
    expect(orderOf(abort.su, 1)).toBe(3);
    expect(abort.r.next).toBe(Module.NextTurn);
    expect(abort.r.waits).toHaveLength(2);
  });

  it('a human defender\'s RETREAT and COUNTERATTACK', () => {
    const def = (keys: number[]) => {
      const su = setup({ rnd: BASIC_DRAWS }, (st) => basic(st));
      run(su, [SP, SP, ...keys, SP]);
      return su.state.peek(UN + 12);
    };
    expect(def([8, SP])).toBe(0);
    expect(def([21, SP])).toBe(2);
  });

  it('MAP: UN+12+role set to 4 (3), a space wait, then the orders again at the start', () => {
    const su = setup({ rnd: BASIC_DRAWS }, (st) => basic(st));
    const r = run(su, [21, 21, SP, 65, SP, SP, SP, 21, 21, SP, 65, SP, SP, SP]);
    expect(r.waits[2]).toEqual(menuWait('HIGHLORD ORDERS:', ATT_OPTS, 4, 0));
    expect(r.waits[3]).toEqual({ kind: 'space', screen: 'map' });
    expect(Object.keys(r.waits[3]!)).toEqual(['kind', 'screen']);
    expect(r.waits[4]).toEqual({ kind: 'space', screen: 'map' });
    expect(r.waits[4]).not.toBe(r.waits[3]);
    expect(r.waits[5]).toEqual(menuWait('HIGHLORD ORDERS:', ATT_OPTS, 2, 0));
    expect(r.waits[6]).toEqual(menuWait('ADVANCE?', ['NO', 'YES'], 1, 0));
    expect(r.waits[7]).toEqual(menuWait('WHITESTONE ORDERS:', DEF_OPTS, 1, 1));
    expect(r.waits[8]).toEqual(menuWait('WHITESTONE ORDERS:', DEF_OPTS, 2, 1));
    expect(r.waits[9]).toEqual(menuWait('WHITESTONE ORDERS:', DEF_OPTS, 3, 1));
    expect(r.waits[10]).toEqual({ kind: 'space', screen: 'map' });
    expect(r.waits[11]).toEqual({ kind: 'space', screen: 'map' });
    expect(r.waits[12]).toEqual(menuWait('WHITESTONE ORDERS:', DEF_OPTS, 1, 1));
    expect(r.waits[13]).toEqual(menuWait('DISPLAY BATTLE?', ['NO', 'YES'], 0, 0));
    expect(wrote(su, UN + 12)).toEqual([0, 3, 1]);
    expect(wrote(su, UN + 13)).toEqual([0, 4, 2]);
    expect(r.next).toBe(Module.Battle);
    expect(su.state.peek(UN + 13)).toBe(2);
    expect(su.state.peek(UN + 12)).toBe(1);
  });

  it('MAP\'s UN+12+role is seen while the space wait is up', () => {
    const su = setup({ rnd: BASIC_DRAWS }, (st) => basic(st));
    run(su, [21, 21, SP]);
    expect(su.state.peek(UN + 13)).toBe(4);
  });
});

// ---- 8.3 The computer's orders --------------------------------------------------------------

describe('F: the computer\'s orders (8.3)', () => {
  const strong = (st: StateBlock, def: UnitFields = {}) => basic(st, { troops: 200 }, def);

  it('a computer attacker: HEAVY at odds above 10; TU+2 1; one draw; no waits but DISPLAY BATTLE?', () => {
    const su = setup({ computer: [1, 0], rnd: [0.75, 0.5, 0.5, 0.1] }, (st) => strong(st));
    const r = run(su, [SP, SP]);
    expect(r.waits).toEqual([
      menuWait('WHITESTONE ORDERS:', DEF_OPTS, 1, 1),
      menuWait('DISPLAY BATTLE?', ['NO', 'YES'], 0, 1),
    ]);
    expect(su.state.peek(UN + 13)).toBe(2);
    expect(su.state.peek(TU + 2)).toBe(1);
    expect(su.drawn).toHaveLength(4);
  });

  it('big, under 50 troops with dragons, at (48, 38): ABORT', () => {
    const mk = (x: number, y: number, dragons: number, troops = 40) => {
      const su = setup({ computer: [1, 0], rnd: [0.75, 0.5, 0.5, 0.5, 0.5, 0.1] }, (st) => {
        unit(st, 0, { troops, op: 5, owner: 0, slot: 0, at: [x - 1, y], target: [x, y] });
        unit(st, 1, { troops: 1, owner: 1, slot: 0, at: [x, y] });
        unit(st, 2, { troops: 210, owner: 1, slot: 1, at: [x, y] });
        if (dragons) unit(st, 3, { troops: dragons, op: 0, type: 5, owner: 0, slot: 1, at: [x - 1, y], target: [x, y] });
      });
      run(su, [SP, SP, SP, SP, SP]);
      return orderOf(su, 1);
    };
    // att 1 + 40 + 150 = 191 against def 212: odds 9, LIGHT unless the rule aborts.
    expect(mk(48, 38, 1)).toBe(3);
    expect(mk(47, 38, 1)).toBe(1);
    expect(mk(48, 37, 1)).toBe(1);
    // attTroops: 48 fuzzed to 49 is below 50; 49 to 50 is not.
    expect(mk(48, 38, 1, 48)).toBe(3);
    expect(mk(48, 38, 1, 49)).toBe(1);
  });

  it('big: defTroops above 200, or def above 200 and defTroops above 100', () => {
    // Fortified (terrain 14), under 50 attacking troops, 1–17 dragons, big and r above 20: ABORT.
    const mk = (defTroops: number, defQuality: number, r: number) => {
      const su = setup({ computer: [1, 0], rnd: [0.75, 0.5, 0.5, 0.5, r] }, (st) => {
        unit(st, 0, { troops: 40, op: 0, owner: 0, slot: 0, at: [10, 10], target: [11, 10] });
        unit(st, 3, { troops: 1, type: 5, owner: 0, slot: 1, at: [10, 10], target: [11, 10] });
        unit(st, 1, { troops: defTroops, quality: defQuality, owner: 1, slot: 0, at: [11, 10] });
        setTerrain(st, 11, 10, 14);
      });
      run(su, [SP, SP, SP, SP, SP]);
      return orderOf(su, 1);
    };
    // r 0.5 → 50, above 20. defTroops 251: big (def 753).
    expect(mk(250, 0, 0.5)).toBe(3);
    // defTroops 151, def (1 + 150) × 3 = 453 above 200: big. defTroops 91 (def 273): not.
    expect(mk(150, 0, 0.5)).toBe(3);
    expect(mk(90, 0, 0.5)).toBe(1);
    // The FAC case: 0.20000000001164153 is stored as 20, not above 20.
    expect(mk(250, 0, 3435973837 * 2 ** -34)).not.toBe(3);
    expect(100 * (3435973837 * 2 ** -34)).toBeGreaterThan(20);
    expect(mk(250, 0, 0.21)).toBe(3);
  });

  it('a computer defender: COUNTERATTACK at odds below 5 with a strategy above 0', () => {
    const mk = (strategy: number, attTroops: number) => {
      const su = setup({ computer: [0, 1], strategy, rnd: [0.75, 0.5, 0.5] }, (st) => basic(st, { troops: attTroops }));
      run(su, [SP, SP, SP]);
      return su.state.peek(UN + 12);
    };
    // att 3 + 1 = 4 against def 10: odds 3; 4 + 1 = 5: odds 5.
    // Another FAC case: 10 × (4 ÷ 10) is just below 4 (JavaScript 4).
    expect(oddsOf(4, 10)).toBe(3);
    expect(Math.floor(10 * (4 / 10))).toBe(4);
    expect(oddsOf(5, 10)).toBe(5);
    expect(mk(1, 3)).toBe(2);
    expect(mk(0, 3)).not.toBe(2);
    expect(mk(1, 4)).not.toBe(2);
  });

  it('a computer defender: STAND when fortified, or odds below 25 − 5 × strategy', () => {
    const su = setup({ computer: [0, 1], strategy: 0, rnd: [0.75, 0.5, 0.5] }, (st) => basic(st, { troops: 20 }));
    run(su, [SP, SP, SP]);
    // att 21, def 10: odds 21 (or 20), below 25: STAND.
    expect(su.state.peek(UN + 12)).toBe(1);
    const fort = setup({ computer: [0, 1], strategy: 0, rnd: [0.75, 0.5, 0.5] }, (st) => {
      basic(st, { troops: 200 });
      setTerrain(st, 11, 10, 9);
    });
    run(fort, [SP, SP, SP]);
    expect(fort.state.peek(UN + 12)).toBe(1);
  });

  describe('the retreat search, with computer-retreat both ways', () => {
    // Odds 100 (att far above 10 × def), not fortified: the search runs.
    const search = (fix: boolean | 'original', prep: (st: StateBlock) => void) => {
      const su = setup({
        computer: [0, 1],
        rnd: [0.75, 0.5, 0.5],
        ...(fix === 'original' ? { originalBugs: true } : { retreatFix: fix }),
      }, (st) => {
        basic(st, { troops: 200 });
        prep(st);
      });
      run(su, [SP, SP, SP, SP]);
      return su;
    };
    const sea = (st: StateBlock, x: number, y: number) => setTerrain(st, x, y, 10);

    it('all open: RETREAT either way', () => {
      expect(search(false, () => {}).state.peek(UN + 12)).toBe(0);
      expect(search(true, () => {}).state.peek(UN + 12)).toBe(0);
    });

    it('fix off (and originalBugs): only the square to the south counts', () => {
      const southSea = (st: StateBlock) => sea(st, 11, 11);
      expect(search(false, southSea).state.peek(UN + 12)).toBe(1);
      expect(search('original', southSea).state.peek(UN + 12)).toBe(1);
      // All but the south sea: RETREAT.
      const allButSouth = (st: StateBlock) => {
        for (let d = 0; d < 8; d++) if (!(DX[d] === 0 && DY[d] === 1)) sea(st, 11 + DX[d]!, 10 + DY[d]!);
      };
      expect(search(false, allButSouth).state.peek(UN + 12)).toBe(0);
    });

    it('fix on: the eight neighbours, the first free one', () => {
      expect(search(true, (st) => sea(st, 11, 11)).state.peek(UN + 12)).toBe(0);
      // Each neighbour blocked another way: N terrain 3, NE 7, E 11, SE 12, S 19, SW sea (10),
      // W the attacker's own square, NW two defending units (n + defCount = 3, above 2).
      const blocked = (freeNorthWest: boolean) => (st: StateBlock) => {
        setTerrain(st, 11, 9, 3);
        setTerrain(st, 12, 9, 7);
        setTerrain(st, 12, 10, 11);
        setTerrain(st, 12, 11, 12);
        setTerrain(st, 11, 11, 19);
        setTerrain(st, 10, 11, 10);
        if (!freeNorthWest) {
          unit(st, 40, { troops: 1, owner: 1, slot: 5, at: [10, 9] });
          unit(st, 41, { troops: 1, owner: 1, slot: 6, at: [10, 9] });
        }
      };
      expect(search(true, blocked(false)).state.peek(UN + 12)).toBe(1);
      // The same with the north-west square free: RETREAT.
      expect(search(true, blocked(true)).state.peek(UN + 12)).toBe(0);
    });

    it.each([3, 7, 10, 11, 12, 19, 25])('terrain %i blocks', (t) => {
      expect(search(false, (st) => setTerrain(st, 11, 11, t)).state.peek(UN + 12)).toBe(1);
    });
    it.each([0, 2, 4, 9, 13, 18])('terrain %i does not', (t) => {
      expect(search(false, (st) => setTerrain(st, 11, 11, t)).state.peek(UN + 12)).toBe(0);
    });

    it('a square of the attacker blocks; one of the defender\'s blocks only when n + defCount is above 2', () => {
      const att = search(false, (st) => unit(st, 9, { troops: 1, moved: 1, owner: 0, slot: 3, at: [11, 11], target: [0, 0] }));
      expect(att.state.peek(UN + 12)).toBe(1);
      const def1 = search(false, (st) => unit(st, 9, { troops: 1, owner: 1, slot: 3, at: [11, 11] }));
      expect(def1.state.peek(UN + 12)).toBe(0);
      const def2 = search(false, (st) => {
        unit(st, 9, { troops: 1, owner: 1, slot: 3, at: [11, 11] });
        unit(st, 10, { troops: 1, owner: 1, slot: 4, at: [11, 11] });
      });
      expect(def2.state.peek(UN + 12)).toBe(1);
    });

    it('off the map: next try (fix off: every try off the map, STAND)', () => {
      const su = setup({ computer: [0, 1], rnd: [0.75, 0.5, 0.5], retreatFix: false }, (st) => {
        unit(st, 0, { troops: 200, op: 5, owner: 0, slot: 0, at: [11, 46], target: [11, 47] });
        unit(st, 1, { troops: 9, owner: 1, slot: 0, at: [11, 47] });
      });
      run(su, [SP, SP, SP]);
      expect(su.state.peek(UN + 12)).toBe(1);
    });

    it('the last terrain looked up is the battle display\'s', () => {
      // The target is a fort (14): fortTerrain for the display, unless the search looked up
      // another square after it. The search does not run when fortified; so take a plain target,
      // and a south square of terrain 9 (a fortTerrain): the figures use 7 − 1 for the defender.
      const su = setup({ computer: [0, 1], rnd: [0.75, 0.5, 0.5], retreatFix: false }, (st) => {
        basic(st, { troops: 200 });
        setTerrain(st, 11, 11, 9);
      });
      run(su, [SP, SP, 21, SP]);
      expect(su.state.peek(TU + 633)).toBe(0);
      expect(su.state.peek(UN + 14)).toBe(6);
      expect(su.state.peek(UN + 15)).toBe(7);
    });
  });
});

// ---- 8.4, 8.5 The dragons -------------------------------------------------------------------

describe('F: the dragons (8.4, 8.5)', () => {
  /** A defender with dragons (troops 2, type 5) beside its infantry. */
  const withDragons = (o: SetupOpts, keys: number[], defTroops = 9) => {
    const su = setup(o, (st) => {
      basic(st, { troops: 200 }, { troops: defTroops });
      unit(st, 2, { troops: 2, type: 5, owner: 1, slot: 1, at: [11, 10] });
    });
    const r = run(su, keys);
    return { su, r };
  };

  it('a computer defender, dragon-fear off: the draw itself, never above 75: DRAGON FEAR', () => {
    const { su } = withDragons({ computer: [0, 1], fearFix: false, rnd: [0.75, 0.5, 0.5, 0.5, 0.99] }, [SP, SP, SP]);
    expect(su.state.peek(UN + 10)).toBe(0);
    expect(su.drawn).toHaveLength(5);
    expect(su.state.peek(UN + 18)).toBe(0);
  });

  it('originalBugs: as fix off', () => {
    const { su } = withDragons({ computer: [0, 1], originalBugs: true, rnd: [0.75, 0.5, 0.5, 0.5, 0.99] }, [SP, SP, SP]);
    expect(su.state.peek(UN + 10)).toBe(0);
  });

  it('dragon-fear on: 100 × the draw, stored, above 75 (50 when defTroops is above 100) attacks', () => {
    const on = (r: number, defTroops = 9) =>
      withDragons({ computer: [0, 1], fearFix: true, rnd: [0.75, 0.5, 0.5, 0.5, r] }, [SP, SP, SP], defTroops).su;
    expect(on(0.99).state.peek(UN + 10)).toBe(1);
    expect(on(0.99).state.peek(UN + 18)).toBe(30);
    // The FAC case: 0.7500000002328306 is stored as 75, not above 75.
    const r = 3221225473 * 2 ** -32;
    expect(on(r).state.peek(UN + 10)).toBe(0);
    expect(100 * r).toBeGreaterThan(75);
    expect(on(0.6).state.peek(UN + 10)).toBe(0);
    // defTroops (fuzzed) above 100: 50.
    expect(on(0.6, 200).state.peek(UN + 10)).toBe(1);
  });

  it('a computer attacker\'s dragons: ATTACK when fortified, or attTroops above 150 and r above 70 + odds', () => {
    const att = (o: { r: number; troops: number; fort?: boolean; big?: boolean }) => {
      const defenders = o.big ? [500, 100] : [100];
      const rnd = [0.75, ...defenders.map(() => 0.5), 0.5, 0.5, 0.5, o.r];
      const su = setup({ computer: [1, 0], rnd }, (st) => {
        unit(st, 0, { troops: o.troops, op: 0, owner: 0, slot: 0, at: [10, 10], target: [11, 10] });
        unit(st, 3, { troops: 1, type: 5, owner: 0, slot: 1, at: [10, 10], target: [11, 10] });
        defenders.forEach((t, i) => unit(st, 1 + 10 * i, { troops: t, owner: 1, slot: i, at: [11, 10] }));
        if (o.fort) setTerrain(st, 11, 10, 14);
      });
      run(su, [SP, SP, SP, SP]);
      return su;
    };
    // att 1 + 300 + 150 = 451 against def 1 + 500 + 100 = 601: odds 7 (LIGHT); attTroops 301.
    expect(oddsOf(451, 601)).toBe(7);
    expect(att({ r: 0.78, troops: 300, big: true }).state.peek(UN + 11)).toBe(1);
    expect(att({ r: 0.78, troops: 300, big: true }).state.peek(UN + 19)).toBe(30);
    expect(att({ r: 0.77, troops: 300, big: true }).state.peek(UN + 11)).toBe(0);
    // attTroops 101, not above 150 (odds 24, r 99 above 94): DRAGON FEAR.
    expect(att({ r: 0.995, troops: 100 }).state.peek(UN + 11)).toBe(0);
    expect(att({ r: 0, troops: 100, fort: true }).state.peek(UN + 11)).toBe(1);
    // The draw is made either way (six draws).
    expect(att({ r: 0, troops: 100, fort: true }).drawn).toHaveLength(6);
  });

  it('no dragons word: no dragon order, no draw', () => {
    const su = setup({ computer: [0, 1], rnd: [0.75, 0.5, 0.5] }, (st) => basic(st, { troops: 200 }));
    run(su, [SP, SP, SP]);
    expect(su.drawn).toHaveLength(3);
  });

  it('only the dragon word\'s low byte is tested: 256 fuzzed dragon troops ask nothing', () => {
    const su = setup({ computer: [0, 1], rnd: [0.75, 0.5, 0.5, 0.5] }, (st) => {
      basic(st, { troops: 200 });
      unit(st, 2, { troops: 255, type: 5, owner: 1, slot: 1, at: [11, 10] }); // 255 → 256
    });
    run(su, [SP, SP, SP]);
    expect(su.state.peek(TU + 37)).toBe(0);
    expect(su.state.peek(TU + 36)).toBe(1);
    expect(su.drawn).toHaveLength(4);
  });

  it('a human side\'s dragons: the menu after its orders, side and title its own', () => {
    const { su, r } = withDragons({ rnd: [0.75, 0.5, 0.5, 0.5] }, [SP, SP, SP, 21, 8, 21, SP, SP]);
    expect(r.waits[3]).toEqual(menuWait('WHITESTONE ORDERS:', ['DRAGON FEAR', 'ATTACK'], 0, 1));
    expect(r.waits[4]).toEqual(menuWait('WHITESTONE ORDERS:', ['DRAGON FEAR', 'ATTACK'], 1, 1));
    expect(r.waits[5]).toEqual(menuWait('WHITESTONE ORDERS:', ['DRAGON FEAR', 'ATTACK'], 0, 1));
    expect(r.waits[7]).toEqual(menuWait('DISPLAY BATTLE?', ['NO', 'YES'], 0, 0));
    expect(su.state.peek(UN + 10)).toBe(1);
    expect(su.state.peek(UN + 18)).toBe(30);
  });

  it('a human attacker\'s dragons come before ADVANCE?', () => {
    const su = setup({ rnd: [0.75, 0.5, 0.5, 0.5] }, (st) => {
      basic(st);
      unit(st, 3, { troops: 1, type: 5, owner: 0, slot: 1, at: [10, 10], target: [11, 10] });
    });
    const r = run(su, [SP, SP, SP, SP, SP]);
    expect(r.waits.map((w) => (w as { title: string }).title)).toEqual([
      'HIGHLORD ORDERS:', 'HIGHLORD ORDERS:', 'ADVANCE?', 'WHITESTONE ORDERS:', 'DISPLAY BATTLE?',
    ]);
    expect(su.state.peek(UN + 11)).toBe(0);
  });

  it('RETREAT still asks the dragons', () => {
    const su = setup({ rnd: [0.75, 0.5, 0.5, 0.5] }, (st) => {
      basic(st);
      unit(st, 3, { troops: 1, type: 5, owner: 0, slot: 1, at: [10, 10], target: [11, 10] });
    });
    const r = run(su, [8, 8, SP, SP]);
    expect(r.waits[3]).toEqual(menuWait('HIGHLORD ORDERS:', ['DRAGON FEAR', 'ATTACK'], 0, 0));
  });
});

// ---- 8.6 ADVANCE? ---------------------------------------------------------------------------

describe('F: ADVANCE? (8.6)', () => {
  it('a human attacker\'s answer goes into TU+2', () => {
    const no = setup({ rnd: BASIC_DRAWS }, (st) => basic(st));
    run(no, [SP, 8, SP, SP, SP]);
    expect(no.state.peek(TU + 2)).toBe(0);
    const yes = setup({ rnd: BASIC_DRAWS }, (st) => {
      basic(st);
      st.poke(TU + 2, 0);
    });
    run(yes, HUMAN_KEYS);
    expect(yes.state.peek(TU + 2)).toBe(1);
  });

  it('not asked when the attacker aborts; a computer attacker sets TU+2 to 1', () => {
    const su = setup({ rnd: BASIC_DRAWS }, (st) => basic(st));
    run(su, [21, SP]);
    expect(su.state.peek(TU + 2)).toBe(0);
  });
});

// ---- 9. DISPLAY BATTLE? ---------------------------------------------------------------------

describe('F: DISPLAY BATTLE? (9)', () => {
  it('not asked when a fleet or citadel is in the battle: TU+633 1', () => {
    const su = setup({ rnd: [0.75, 0.5, 0.5] }, (st) => basic(st, {}, { type: 2 }));
    const r = run(su, [SP, SP, SP]);
    expect(r.waits.map((w) => (w as { title: string }).title)).toEqual(['HIGHLORD ORDERS:', 'ADVANCE?', 'WHITESTONE ORDERS:']);
    expect(su.state.peek(TU + 633)).toBe(1);
    expect(r.next).toBe(Module.Battle);
  });

  it('not asked when the defenders have no fuzzed unit, nor when the attackers have none', () => {
    const def = setup({ rnd: [0.75, 0.5] }, (st) => basic(st, {}, { type: 7 }));
    expect(run(def, [SP, SP, SP]).waits).toHaveLength(3);
    // An attacking citadel (type 6): no fuzzed attacker (and noFleet 0).
    const att = setup({ rnd: [0.75, 0.5] }, (st) => basic(st, { type: 6 }));
    expect(run(att, [SP, SP, SP]).waits).toHaveLength(3);
  });

  it('two computer sides with noDisplay 1: no wait at all', () => {
    const su = setup({ computer: [1, 1], rnd: [0.75, 0.5, 0.9] }, (st) => basic(st, { troops: 200 }, { type: 2 }));
    const r = run(su, []);
    expect(r.waits).toEqual([]);
    expect(r.next).toBe(Module.Battle);
  });

  it('two computer sides with noDisplay 0: asked all the same, side the defender', () => {
    const su = setup({ computer: [1, 1], rnd: [0.75, 0.5, 0.5, 0.9] }, (st) => basic(st, { troops: 200 }));
    const r = run(su, [SP]);
    expect(r.waits).toEqual([menuWait('DISPLAY BATTLE?', ['NO', 'YES'], 0, 1)]);
    expect(su.ev.filter((e) => e[0] === 'poll')).toHaveLength(1);
  });

  it('YES: TU+633 0, the figures, then NA+500…559 back to 255', () => {
    const su = setup({ rnd: BASIC_DRAWS }, (st) => basic(st));
    const r = run(su, [SP, SP, SP, 21, SP]);
    expect(r.waits[4]).toEqual(menuWait('DISPLAY BATTLE?', ['NO', 'YES'], 1, 0));
    expect(su.state.peek(TU + 633)).toBe(0);
    // r = 0: one defender (9 troops), total 7, share 7: seven figures of unit 1.
    expect(su.state.peek(UN + 14)).toBe(7);
    for (let i = 0; i < 7; i++) expect(su.state.peek(NA + 260 + i)).toBe(1);
    expect(su.state.peek(NA + 267)).toBe(255);
    // r = 1: one attacker of 6 troops (unfuzzed) under its share 7: total 6, six figures.
    expect(su.state.peek(UN + 15)).toBe(6);
    for (let i = 0; i < 6; i++) expect(su.state.peek(NA + 290 + i)).toBe(0);
    expect(su.state.peek(NA + 296)).toBe(255);
    for (let i = 0; i < 60; i++) expect(su.state.peek(NA + 500 + i)).toBe(255);
    expect(r.next).toBe(Module.Battle);
  });

  it('NO: no figures, UN+14 and UN+15 0, NA+500… untouched', () => {
    const su = setup({ rnd: BASIC_DRAWS }, (st) => {
      basic(st);
      st.poke(NA + 500, 9);
      st.poke(UN + 14, 5);
    });
    run(su, HUMAN_KEYS);
    expect(su.state.peek(TU + 633)).toBe(1);
    expect(su.state.peek(UN + 14)).toBe(0);
    expect(su.state.peek(NA + 500)).toBe(9);
    expect(su.state.peek(NA + 260)).toBe(255);
  });

  it('h is the attacker, or the defender when the attacker is the computer\'s', () => {
    const su = setup({ computer: [0, 1], attacker: 1, rnd: [0.75, 0.5, 0.5] }, (st) => {
      unit(st, 0, { troops: 200, op: 5, owner: 1, slot: 0, at: [10, 10], target: [11, 10] });
      unit(st, 1, { troops: 9, owner: 0, slot: 0, at: [11, 10] });
    });
    const r = run(su, [SP, SP]);
    expect(r.waits).toEqual([
      menuWait('HIGHLORD ORDERS:', DEF_OPTS, 1, 0),
      menuWait('DISPLAY BATTLE?', ['NO', 'YES'], 0, 0),
    ]);
  });
});

// ---- 10. The side bonuses -------------------------------------------------------------------

// ---- Further cases (each rule's boundary) ---------------------------------------------------

describe('F: further cases', () => {
  it('an empty slot with a position: u 255 is skipped (its arrays would be the next arrays\' unit 0)', () => {
    const su = setup({ rnd: BASIC_DRAWS }, (st) => {
      // "Unit 255" would read: target y = SL+0 (unit 10, slot 0's), target x = array 9 of unit 0.
      unit(st, 10, { troops: 1, moved: 1, owner: 0, slot: 0, at: [40, 40], target: [41, 40] });
      st.poke(arr(9, 0), 11);
      st.poke(UD + 4, 10); // slot 1: empty, with a position
      st.poke(UD + 5, 10);
      unit(st, 1, { troops: 9, owner: 1, slot: 0, at: [11, 10] });
    });
    const r = run(su, HUMAN_KEYS);
    expect(r.waits).toEqual([]);
    expect(r.next).toBe(Module.NextTurn);
  });

  it.each([7, 9])('a lone type %i next to the target is no candidate: no draws, not marked', (type) => {
    const su = setup({}, (st) => basic(st, { type }));
    const r = run(su, []);
    expect(r.waits).toEqual([]);
    expect(su.draws()).toBe(0);
    expect(su.state.peek(arr(2, 0)) & 64).toBe(0);
  });

  it('step 4: a unit with the target\'s column but another row is not an attacker', () => {
    const su = setup({ rnd: BASIC_DRAWS }, (st) => {
      basic(st);
      unit(st, 2, { troops: 4, owner: 0, slot: 1, at: [12, 11], target: [11, 11] });
    });
    run(su, HUMAN_KEYS);
    expect(su.state.peek(UN + 17)).toBe(1);
    expect(su.state.peek(arr(2, 2)) & 64).toBe(0);
  });

  it('fortClass 1 for terrain 18, 2 for terrain 16 (the surround\'s 15 × fortClass)', () => {
    const corner = (t: number) => {
      const su = setup({ rnd: [0.75, 0.5, 0.5, 0.5] }, (st) => {
        unit(st, 0, { troops: 60, op: 5, owner: 0, slot: 0, at: [1, 1], target: [0, 0] });
        unit(st, 1, { troops: 9, owner: 1, slot: 0, at: [0, 0] });
        setTerrain(st, 0, 0, t);
      });
      run(su, HUMAN_KEYS);
      return su.state.peek(TU + 632);
    };
    expect(corner(18)).toBe(58);
    expect(corner(16)).toBe(73);
  });

  it('factor (fortClass + 1) × TU+632: terrain 9 doubles def (odds 10, LIGHT)', () => {
    const su = setup({ computer: [1, 0], rnd: [0.75, 0.5, 0.5, 0.25] }, (st) => {
      basic(st, { troops: 20 });
      setTerrain(st, 11, 10, 9);
    });
    run(su, [SP, SP]);
    // att 21, def 10 × 2 = 20: INT(10 × 21 ÷ 20) = 10.
    expect(oddsOf(21, 20)).toBe(10);
    expect(orderOf(su, 1)).toBe(1);
  });

  it('the fuzz: Draconians fuzzed, fleets not; a fleet among fuzzed units: no DISPLAY BATTLE?', () => {
    const su = setup({ rnd: [0.75, 0.5, 0.5, 0.5] }, (st) => {
      basic(st);
      unit(st, 2, { troops: 5, type: 2, owner: 1, slot: 1, at: [11, 10] });
      unit(st, 3, { troops: 4, type: 8, owner: 0, slot: 1, at: [10, 10], target: [11, 10] });
    });
    const r = run(su, [SP, SP, SP]);
    expect(troopWord(su.state, 1, 2)).toBe(5);
    expect(troopWord(su.state, 0, 8)).toBe(5);
    expect(su.drawn).toHaveLength(4);
    expect(r.waits).toHaveLength(3);
    expect(r.next).toBe(Module.Battle);
    expect(su.state.peek(TU + 633)).toBe(1);
  });

  it('a citadel listed first among fuzzed defenders: no DISPLAY BATTLE? (noFleet)', () => {
    const su = setup({ rnd: [0.75, 0.5, 0.5] }, (st) => {
      basic(st, {}, { type: 6 });
      unit(st, 2, { troops: 9, owner: 1, slot: 1, at: [11, 10] });
    });
    const r = run(su, [SP, SP, SP]);
    expect(r.waits).toHaveLength(3);
    expect(su.state.peek(TU + 633)).toBe(1);
  });

  it('an attacker of type 10 (no fuzz, no fleet, no leader): no DISPLAY BATTLE? (noFuzzAtt)', () => {
    const su = setup({ rnd: [0.75, 0.5] }, (st) => basic(st, { type: 10 }));
    const r = run(su, [SP, SP, SP]);
    expect(r.waits).toHaveLength(3);
    expect(r.next).toBe(Module.Battle);
  });

  it('defTroops counts Draconians (dragon-fear on: 50 above 100 troops)', () => {
    const su = setup({ computer: [0, 1], fearFix: true, rnd: [0.75, 0.5, 0.5, 0.5, 0.6] }, (st) => {
      basic(st, { troops: 200 }, { troops: 200, type: 8 });
      unit(st, 2, { troops: 2, type: 5, owner: 1, slot: 1, at: [11, 10] });
    });
    run(su, [SP, SP, SP]);
    expect(su.state.peek(UN + 10)).toBe(1);
  });

  it('attTroops counts cavalry (a computer attacker\'s dragons)', () => {
    const su = setup({ computer: [1, 0], rnd: [0.75, 0.5, 0.5, 0.5, 0.5, 0.5, 0.78] }, (st) => {
      unit(st, 0, { troops: 300, type: 1, owner: 0, slot: 0, at: [10, 10], target: [11, 10] });
      unit(st, 3, { troops: 1, type: 5, owner: 0, slot: 1, at: [10, 10], target: [11, 10] });
      unit(st, 1, { troops: 500, owner: 1, slot: 0, at: [11, 10] });
      unit(st, 11, { troops: 100, owner: 1, slot: 1, at: [11, 10] });
    });
    run(su, [SP, SP, SP, SP]);
    expect(su.state.peek(UN + 11)).toBe(1);
  });

  it('a small k is not a move', () => {
    const su = setup({ rnd: BASIC_DRAWS }, (st) => basic(st));
    const r = run(su, [107, 109, 105, 106, SP]);
    expect(r.waits.slice(0, 5).map((w) => (w as { selected: number }).selected)).toEqual([2, 2, 2, 2, 2]);
    expect(r.waits[5]).toEqual(menuWait('ADVANCE?', ['NO', 'YES'], 1, 0));
  });

  it('MAP for Whitestone attacking: the attackers\' squares are Whitestone\'s slots', () => {
    const su = setup({ screen: true, attacker: 1, rnd: BASIC_DRAWS }, (st) => {
      unit(st, 0, { troops: 6, op: 5, owner: 1, slot: 0, at: [10, 10], target: [11, 10] });
      unit(st, 1, { troops: 9, owner: 0, slot: 0, at: [11, 10] });
    });
    run(su, [21, 21, SP, SP]);
    const i = su.log.findIndex((c) => c[0] === 'call' && c[1] === 3534);
    expect(su.log.slice(i + 1, i + 5)).toEqual([['call', 3492], ['poke', 8, 10], ['poke', 9, 10], ['call', 3492]]);
  });

  it('a computer attacker with 18 (fuzzed) dragon troops is not held back; 17 is', () => {
    const mk = (dragons: number) => {
      const su = setup({ computer: [1, 0], rnd: [0.75, 0.5, 0.5, 0.5, 0.5, 0.5] }, (st) => {
        unit(st, 0, { troops: 40, op: 0, owner: 0, slot: 0, at: [10, 10], target: [11, 10] });
        unit(st, 3, { troops: dragons, type: 5, owner: 0, slot: 1, at: [10, 10], target: [11, 10] });
        unit(st, 1, { troops: 250, owner: 1, slot: 0, at: [11, 10] });
        setTerrain(st, 11, 10, 14);
      });
      run(su, [SP, SP]);
      return orderOf(su, 1);
    };
    expect(mk(16)).toBe(3);
    expect(mk(17)).not.toBe(3);
  });

  it('a computer defender with strategy 1 at odds 20: not below 25 − 5, so the retreat search', () => {
    const su = setup({ computer: [0, 1], strategy: 1, rnd: [0.75, 0.5, 0.5] }, (st) => basic(st, { troops: 19 }));
    run(su, [SP, SP, SP]);
    expect(oddsOf(20, 10)).toBe(20);
    expect(su.state.peek(UN + 12)).toBe(0);
  });

  it('the figures on fortTerrain: 15 attackers give 7 + 8 + 9', () => {
    const su = setup({ rnd: [0.75, ...Array(16).fill(0.5)] }, (st) => {
      st.poke(TU + 332, 14);
      for (let i = 0; i < 15; i++) unit(st, 20 + i, { troops: 50, owner: 0, slot: i, at: [10, 10], target: [11, 10] });
      unit(st, 1, { troops: 9, owner: 1, slot: 0, at: [11, 10] });
      setTerrain(st, 11, 10, 14);
    });
    run(su, [SP, SP, SP, 21, SP]);
    expect(su.state.peek(TU + 633)).toBe(0);
    expect(su.state.peek(UN + 15)).toBe(24);
  });

  it('a neighbour in the map\'s last column is on the map', () => {
    const su = setup({ rnd: BASIC_DRAWS }, (st) => basic(st, { at: [69, 10], target: [68, 10] }, { at: [68, 10] }));
    run(su, HUMAN_KEYS);
    expect(su.state.peek(UN + 17)).toBe(1);
    expect(su.state.peek(arr(2, 0)) & 64).toBe(64);
  });
});

describe('F: the side bonuses (10)', () => {
  it('addBonusValue: the wizard, the dragon, the items, the leader, the cap', () => {
    expect(addBonusValue(0, 9, 0, 0, 0)).toBe(30);
    expect(addBonusValue(0, 5, 0, 0, 0)).toBe(30);
    expect(addBonusValue(0, 0, 3, 0, 0)).toBe(10);
    expect(addBonusValue(0, 0, 7, 0, 0)).toBe(20);
    expect(addBonusValue(10, 0, 4, 0, 0)).toBe(20);
    expect(addBonusValue(19, 0, 4, 0, 0)).toBe(29);
    expect(addBonusValue(20, 0, 4, 0, 0)).toBe(20);
    expect(addBonusValue(0, 9, 4, 0, 0)).toBe(30); // the wizard's 30 counts in "b before"
    expect(addBonusValue(195, 9, 0, 0, 0)).toBe(200);
    expect(addBonusValue(0, 7, 0, 5, 10)).toBe(3);
  });

  it('the leader\'s FAC case: rating 5, fatigue 10 gives 3 (JavaScript 4); fatigue 20 gives 2', () => {
    expect(leaderBonus(5, 10)).toBe(3);
    expect(Math.floor(5 * (80 / 100))).toBe(4);
    expect(leaderBonus(5, 20)).toBe(2);
    expect(Math.floor(5 * (60 / 100))).toBe(3);
    expect(leaderBonus(9, 0)).toBe(9);
  });

  it('in a battle: items (a fleet\'s not), a leader twice with an item, the rating from TU+289+u', () => {
    const su = setup({ rnd: [0.75, 0.5, 0.5, 0.5] }, (st) => {
      basic(st, { item: 3 }, { item: 7 });
      // A defending fleet with a medallion: no bonus; a leader with a banner (4), rating 6.
      unit(st, 2, { troops: 1, type: 2, item: 3, owner: 1, slot: 1, at: [11, 10] });
      unit(st, 3, { troops: 1, type: 7, item: 3, fatigue: 0, owner: 1, slot: 2, at: [11, 10] });
      st.poke(TU + 289 + 3, 16); // rating 6
    });
    run(su, [SP, SP, SP, SP]);
    // Defender: 7 → 20; the leader's item: 20 + 10 + 6 = 36; the leader again: 36 + 6 = 42.
    expect(su.state.peek(UN + 18)).toBe(42);
    expect(su.state.peek(UN + 19)).toBe(10);
  });

  it('items 3–8 and 13 count; 1, 2, 9–12 and 14 do not', () => {
    const b = (item: number) => {
      const su = setup({ rnd: BASIC_DRAWS }, (st) => basic(st, {}, { item }));
      run(su, HUMAN_KEYS);
      return su.state.peek(UN + 18);
    };
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14].map(b)).toEqual([0, 0, 10, 10, 10, 10, 20, 10, 0, 0, 0, 0, 10, 0]);
  });

  it('the display lists: leaders and wizards left out when the battle is displayed', () => {
    const mk = (keys: number[]) => {
      const su = setup({ rnd: [0.75, 0.5, 0.5] }, (st) => {
        basic(st);
        unit(st, 3, { troops: 1, type: 7, owner: 1, slot: 1, at: [11, 10] });
      });
      run(su, keys);
      return su;
    };
    const text = mk(HUMAN_KEYS);
    expect([0, 1, 2].map((i) => text.state.peek(NA + 200 + i))).toEqual([1, 3, 255]);
    expect(text.state.peek(NA + 230)).toBe(0);
    const shown = mk([SP, SP, SP, 21, SP]);
    expect([0, 1].map((i) => shown.state.peek(NA + 200 + i))).toEqual([1, 255]);
    // UN+16 and UN+17: the counts for H, over step 10's.
    expect(shown.state.peek(UN + 16)).toBe(2);
    expect(shown.state.peek(UN + 17)).toBe(1);
  });
});

// ---- 11. The figures ------------------------------------------------------------------------

describe('F: the battle display\'s figures (11)', () => {
  const figures = (n: number, troops: number, terrain = 1) => {
    const su = setup({ rnd: [0.75, ...Array(n + 1).fill(0.5)] }, (st) => {
      unit(st, 0, { troops: 6, op: 5, owner: 0, slot: 0, at: [10, 10], target: [11, 10] });
      for (let i = 0; i < n; i++) unit(st, 1 + i, { troops, owner: 1, slot: i, at: [11, 10] });
      if (terrain !== 1) setTerrain(st, 11, 10, terrain);
    });
    run(su, [SP, SP, SP, 21, SP]);
    return su;
  };

  it('total by the count: 7, 15, 18, 24, 30', () => {
    expect(figures(3, 50).state.peek(UN + 14)).toBe(7);
    expect(figures(4, 50).state.peek(UN + 14)).toBe(15);
    expect(figures(7, 50).state.peek(UN + 14)).toBe(18);
    expect(figures(10, 50).state.peek(UN + 14)).toBe(24);
    expect(figures(13, 50).state.peek(UN + 14)).toBe(30);
  });

  it('shares: total ÷ left, the remainder to the later units', () => {
    const su = figures(3, 50);
    // 7 over 3: 2, then 5 ÷ 2 = 2, then 3.
    const units = Array.from({ length: 8 }, (_, i) => su.state.peek(NA + 260 + i));
    expect(units).toEqual([1, 1, 2, 2, 3, 3, 3, 255]);
  });

  it('a unit with fewer troops than its share gives the rest on; at least one figure each', () => {
    const su = figures(2, 0);
    // Troops 0: share 3 → tr 0; total = 0 + (7 − 3) = 4; UN+14 = 0 + (7 − 3) = 4; one pass
    // (total 3). The second: share 3 → 0; total 0 + (3 − 3) = 0; UN+14 = 0 + (4 − 3) = 1.
    expect(su.state.peek(UN + 14)).toBe(1);
    expect([0, 1, 2].map((i) => su.state.peek(NA + 260 + i))).toEqual([1, 2, 255]);
  });

  it('fortTerrain: the defender 7 (6 on terrain 9); the attacker by its own steps', () => {
    expect(figures(13, 50, 14).state.peek(UN + 14)).toBe(7);
    expect(figures(13, 50, 9).state.peek(UN + 14)).toBe(6);
    // (Terrain 5 is a tunnel, which the attacker could not attack from terrain 1.)
    expect(figures(13, 50, 6).state.peek(UN + 14)).toBe(7);
    expect(figures(13, 50, 18).state.peek(UN + 14)).toBe(7);
    expect(figures(1, 50, 14).state.peek(UN + 15)).toBe(6); // 7, the attacker's 6 troops
  });
});

// ---- What F leaves --------------------------------------------------------------------------

describe('F: what F leaves for H', () => {
  it('the default battle changes only the bytes the doc names', () => {
    const su = setup({ screen: false, rnd: BASIC_DRAWS }, (st) => basic(st));
    const before = Uint8Array.from(su.state.bytes);
    run(su, HUMAN_KEYS);
    const changed: number[] = [];
    for (let i = 0; i < before.length; i++) if (before[i] !== su.state.bytes[i]) changed.push(0xd000 + i);
    const expected = new Map<number, number>([
      [UN + 16, 1], [UN + 17, 1], // the counts
      [TU + 2, 1], // ADVANCE? YES
      [UN + 12, 1], [UN + 13, 2], // STAND, HEAVY
      [TU + 6 + 1, 7], // the attacker's infantry, fuzzed (6 → 7)
      [TU + 26 + 1, 10], // the defender's (9 → 10)
      [TU + 252, 1], // the defender
      [arr(2, 0), 5 + 64], // the attacker marked
      [TU + 633, 1], // the results as text
      [NA + 200, 1], [NA + 230, 0], // the display lists
      [0xfca7, 39], // the battle screens' box
    ]);
    // NA+200…319 are set to 255; NA+560…619 too (their first value is 0 in a blank state).
    for (let i = 0; i < 120; i++) if (!expected.has(NA + 200 + i)) expected.set(NA + 200 + i, 255);
    for (let i = 0; i < 60; i++) expected.set(NA + 560 + i, 255);
    // UN+0: the slots listed (0 already, slot 0); TU+299: unit 0 (0 already); TU+632 100.
    expected.set(TU + 632, 100);
    // The bytes that change are those the doc names whose value was not already the one left.
    const mustChange = [...expected].filter(([a, v]) => before[a - 0xd000] !== v).map(([a]) => a);
    expect(changed.sort((a, b) => a - b)).toEqual(mustChange.sort((a, b) => a - b));
    for (const [a, v] of expected) expect(su.state.peek(a)).toBe(v);
  });
});

// ---- A side with every slot full ------------------------------------------------------------

describe('F: a side with every slot full', () => {
  it('runs every slot to 179; the last slot\'s unit is found', () => {
    const su = setup({ rnd: BASIC_DRAWS }, (st) => {
      st.poke(TU + 332, 179);
      for (let k = 0; k < 179; k++) {
        unit(st, k, { troops: 1, moved: 1, owner: 0, slot: k, at: [40, 40], target: [41, 40] });
      }
      unit(st, 179, { troops: 6, op: 5, owner: 0, slot: 179, at: [10, 10], target: [11, 10] });
      unit(st, 200, { troops: 9, owner: 1, slot: 159, at: [11, 10] });
    });
    const r = run(su, HUMAN_KEYS);
    expect(r.next).toBe(Module.Battle);
    expect(su.state.peek(TU + 299)).toBe(179);
    expect(su.state.peek(TU + 252)).toBe(200);
    // The last square with units listed: step 5's d = 7, (10, 10), slot 179.
    expect(su.state.peek(UN + 0)).toBe(179);
  });

  it('every slot full and no battle: step 13 clears every slot\'s target', () => {
    const su = setup({}, (st) => {
      st.poke(TU + 332, 179);
      for (let k = 0; k < 180; k++) unit(st, k, { troops: 1, moved: 1, owner: 0, slot: k, at: [40, 40], target: [41, 40] });
    });
    run(su);
    for (let k = 0; k < 180; k++) expect(su.state.peek(arr(9, k))).toBe(63);
  });
});

// ---- F started again ------------------------------------------------------------------------

describe('F: started again (after H, I or an attack again)', () => {
  it('the units fought are skipped; the next battle is the next unmoved unit in slot order', () => {
    const su = setup({ rnd: [...BASIC_DRAWS, ...BASIC_DRAWS] }, (st) => {
      basic(st);
      unit(st, 5, { troops: 6, op: 5, owner: 0, slot: 1, at: [20, 20], target: [21, 20] });
      unit(st, 6, { troops: 9, owner: 1, slot: 1, at: [21, 20] });
    });
    run(su, HUMAN_KEYS);
    expect(su.state.peek(TU + 299)).toBe(0);
    // Started again on the state as left.
    const again = runModule(battleOrders, su.ctx, HUMAN_KEYS);
    expect(again.next).toBe(Module.Battle);
    expect(su.state.peek(TU + 299)).toBe(5);
    expect(su.state.peek(TU + 252)).toBe(6);
    // A third start: no battle left.
    const end = runModule(battleOrders, su.ctx, []);
    expect(end.next).toBe(Module.NextTurn);
  });

  it('an attack again: H clears the moved flag and gives a new target; F finds that unit first in slot order', () => {
    const su = setup({ rnd: [...BASIC_DRAWS, ...BASIC_DRAWS] }, (st) => {
      basic(st);
      unit(st, 5, { troops: 6, op: 5, owner: 0, slot: 1, at: [20, 20], target: [21, 20] });
      unit(st, 6, { troops: 9, owner: 1, slot: 1, at: [21, 20] });
      unit(st, 7, { troops: 9, owner: 1, slot: 2, at: [11, 11] });
    });
    run(su, HUMAN_KEYS);
    // What H does for an attack again: unit 0 unmarked, its target (11, 11).
    su.state.poke(arr(2, 0), 5);
    su.state.poke(arr(8, 0), 11);
    su.state.poke(arr(9, 0), 11);
    // Old list entries past the new counts stay.
    su.state.poke(TU + 253, 99);
    const again = runModule(battleOrders, su.ctx, HUMAN_KEYS);
    expect(again.next).toBe(Module.Battle);
    expect(su.state.peek(TU + 252)).toBe(7);
    expect(su.state.peek(TU + 299)).toBe(0);
    expect(su.state.peek(TU + 253)).toBe(99);
  });
});

// ---- The screen -----------------------------------------------------------------------------

/** The battle screen's calls for a side, with these troop words [side 0, side 1] by type. */
function battleScreen(side: number, words: [number, number][]): Call[] {
  const out: Call[] = [
    ['home'], ['call', 3528], ['boxAt', 0, 0, 39, 23], ['boxAt', 0, 2, 39, 2], ['boxAt', 0, 16, 39, 16],
    ['vtab', 2], ['htab', 3], ['print', 'HIGHLORD UNITS'], ['cr'],
    ['vtab', 2], ['htab', 22], ['print', 'WHITESTONE UNITS'], ['cr'],
  ];
  for (const i of [0, 1]) {
    out.push(['vtab', 5], ['htab', 3 + 19 * i], ['print', 'UNIT TYPE:'], ['vtab', 5], ['htab', 14 + 19 * i], ['print', 'AMOUNT:'], ['cr']);
  }
  out.push(['normal'], ['vtab', 6], ['htab', 3], ['print', '-'.repeat(37)], ['cr']);
  for (let t = 0; t < 10; t++) {
    for (const k of [0, 1]) {
      out.push(['vtab', 7 + t], ['htab', 3 + 19 * k], ...printWord(8 + t), ['vtab', 7 + t], ['htab', 14 + 19 * k], ['num', words[t]![k]], ['cr']);
    }
  }
  out.push(...heading(side));
  return out;
}
const printWord = (n: number): Call[] => [['poke', 0, n], ['poke', 44, 83], ['poke', 45, 222], ['call', 3537]];
const heading = (side: number): Call[] => [
  ['vtab', 19], ['htab', 3], ['inverse'], ...printWord(side), ['print', ' ORDERS:'], ['normal'], ['print', '    '], ['cr'],
];
const item = (col: number, t: string): Call[] => [['vtab', 21], ['htab', col], ['print', t], ['cr'], ['normal']];
const blank21: Call[] = [['vtab', 21], ['htab', 3], ['spc', 37]];

describe('F: the screen', () => {
  const words = (att: number, def: number): [number, number][] =>
    Array.from({ length: 10 }, (_, t) => (t === 0 ? [att, def] : [0, 0]) as [number, number]);

  it('the attacker\'s battle screen, its menu and the redraws', () => {
    const su = setup({ screen: true, rnd: BASIC_DRAWS }, (st) => basic(st));
    run(su, [8, 10, SP]);
    const atts = [3, 12, 19, 26, 33];
    const first: Call[] = [];
    for (let i = 0; i < 5; i++) {
      if (i === 2) first.push(['inverse']);
      first.push(...item(atts[i]!, ATT_OPTS[i]!));
    }
    const expected: Call[] = [
      ['home'], ['call', 3528],
      ...battleScreen(0, words(7, 10)),
      ...first,
      // ← : item 2 drawn plain, inverse, item 1.
      ...item(19, 'HEAVY'), ['inverse'], ...item(12, 'LIGHT'),
      // ↓ (step 5): stays, still redrawn.
      ...item(12, 'LIGHT'), ['inverse'], ...item(12, 'LIGHT'),
    ];
    expect(su.log.slice(0, expected.length)).toEqual(expected);
  });

  it('ADVANCE?, the defender\'s screen, DISPLAY BATTLE?, the end', () => {
    const su = setup({ screen: true, rnd: BASIC_DRAWS }, (st) => basic(st));
    run(su, [SP, 8, SP, SP, 21, SP]);
    const start = su.log.findIndex((c) => c[0] === 'print' && c[1] === 'ADVANCE?');
    const adv: Call[] = [
      ...blank21, ['vtab', 21], ['htab', 3], ['print', 'ADVANCE?'],
      ...item(13, 'NO'), ['inverse'], ...item(16, 'YES'),
      // ← redraws all, no "before".
      ['inverse'], ...item(13, 'NO'), ...item(16, 'YES'),
    ];
    expect(su.log.slice(start - 5, start - 5 + adv.length)).toEqual(adv);
    const rest = su.log.slice(start - 5 + adv.length);
    const defItems: Call[] = [];
    const defCols = [3, 12, 19, 34];
    for (let i = 0; i < 4; i++) {
      if (i === 1) defItems.push(['inverse']);
      defItems.push(...item(defCols[i]!, DEF_OPTS[i]!));
    }
    const expected: Call[] = [
      ...battleScreen(1, words(7, 10)), ...defItems,
      ...heading(0), ...blank21, ['vtab', 21], ['htab', 3], ['print', 'DISPLAY BATTLE?'],
      ['inverse'], ...item(20, 'NO'), ...item(23, 'YES'),
      ...item(20, 'NO'), ['inverse'], ...item(23, 'YES'),
      ['home'], ['call', 3528],
    ];
    expect(rest).toEqual(expected);
  });

  it('the dragons\' menu: blanking line 21 before every drawing', () => {
    const su = setup({ screen: true, rnd: [0.75, 0.5, 0.5, 0.5] }, (st) => {
      basic(st);
      unit(st, 3, { troops: 1, type: 5, owner: 0, slot: 1, at: [10, 10], target: [11, 10] });
    });
    run(su, [SP, 21, SP]);
    const i = su.log.findIndex((c) => c[0] === 'print' && c[1] === 'DRAGON FEAR');
    expect(su.log.slice(i - 6, i - 6 + 24)).toEqual([
      ...blank21, ['inverse'], ...item(3, 'DRAGON FEAR'), ...item(16, 'ATTACK'),
      ...blank21, ...item(3, 'DRAGON FEAR'), ['inverse'], ...item(16, 'ATTACK'),
    ].slice(0, 24));
  });

  it('MAP: the cursor on the target and each attacker, PRESS <SPACE>, then cleared', () => {
    const su = setup({ screen: true, rnd: [0.75, 0.5, 0.5, 0.5] }, (st) => {
      basic(st);
      unit(st, 3, { troops: 1, owner: 0, slot: 1, at: [12, 11], target: [11, 10] });
    });
    run(su, [21, 21, SP, SP]);
    const i = su.log.findIndex((c) => c[0] === 'poke' && c[1] === 3225);
    expect(su.log.slice(i - 2, i + 22)).toEqual([
      ['home'], ['call', 3528],
      ['poke', 3225, 1], ['poke', 801, 0], ['poke', 798, 0], ['poke', 837, 255], ['poke', 843, 255],
      ['poke', 8, 11], ['poke', 9, 10], ['call', 3534], ['call', 3492],
      // The attackers in list order: unit 3 (d = 4, south-east), then unit 0 (west).
      ['poke', 8, 12], ['poke', 9, 11], ['call', 3492],
      ['poke', 8, 10], ['poke', 9, 10], ['call', 3492],
      ['vtab', 22], ['htab', 8], ['inverse'], ['print', 'PRESS <SPACE> TO CONTINUE'], ['normal'],
      ['home'], ['call', 3528],
    ]);
    // Then the battle screen again.
    expect(su.log[i + 22]).toEqual(['home']);
    expect(su.log[i + 24]).toEqual(['boxAt', 0, 0, 39, 23]);
  });

  it('INVFLG is normal at the end; $FCA7 39', () => {
    const su = setup({ screen: true, rnd: BASIC_DRAWS }, (st) => basic(st));
    run(su, HUMAN_KEYS);
    expect(su.log.filter((c) => c[0] === 'normal' || c[0] === 'inverse').at(-1)).toEqual(['normal']);
    expect(su.state.peek(0xfca7)).toBe(39);
  });
});

// ---- Headless against a screen --------------------------------------------------------------

describe('F: headless', () => {
  const both = (prep: (st: StateBlock) => void, keys: number[], o: SetupOpts = {}) => {
    const h = setup({ ...o, screen: false, classicPolls: true }, prep);
    const s = setup({ ...o, screen: true, classicPolls: true }, prep);
    const rh = run(h, keys);
    const rs = run(s, keys);
    return { h, s, rh, rs };
  };

  it('the same waits, draws, state and return; a box write per screen and message', () => {
    const prep = (st: StateBlock) => {
      basic(st, {}, { race: 14 });
      unit(st, 3, { troops: 1, type: 5, owner: 1, slot: 1, at: [11, 10] });
    };
    const { h, s, rh, rs } = both(prep, [21, 21, SP, SP, SP, SP, SP, SP, 21, SP]);
    expect(rh.waits).toEqual(rs.waits);
    expect(rh.next).toBe(rs.next);
    expect(h.draws()).toBe(s.draws());
    const sb = Uint8Array.from(s.state.bytes);
    expect(h.state.bytes).toEqual(sb);
    expect(h.said).toEqual(s.said);
    // Headless: boxes only through drawBox.
    expect(h.log).toEqual([]);
  });

  it('headless box writes: 39 a battle screen, 39 and 32 a message', () => {
    const su = setup({ rnd: [0.5, 0.5, 0.5] }, (st) => basic(st, {}, { race: 14 }));
    run(su, [21, 21, SP, SP, SP, SP, SP, SP]);
    // Kender message, attacker's screen, MAP, attacker's screen again, defender's screen.
    expect(su.boxes).toEqual([39, 32, 39, 39, 39]);
  });
});

// ---- Comparison mode ------------------------------------------------------------------------

describe('F: comparison mode', () => {
  it('rndKey(\'battle\', turn, attacker, x, y) before the first draw; polls draw nothing', () => {
    const su = setup({ keyed: true, rnd: BASIC_DRAWS }, (st) => basic(st));
    run(su, HUMAN_KEYS);
    const ev = su.ev.filter((e) => e[0] !== 'files');
    expect(ev).toEqual([
      ['rndKey', 'battle', 8, 0, 11, 10],
      ['rnd', 0.75], ['rnd', 0.5], ['rnd', 0.5],
      ['poll'], ['poll'], ['poll'], ['poll'],
    ]);
  });

  it('a dropped battle, then the end: the battle\'s key, its draws, then \'combat end\'', () => {
    const su = setup({ keyed: true, computer: [1, 0], rnd: [0.75, 0.5, 0.5, 0.25] }, (st) => basic(st));
    run(su, []);
    expect(su.ev.filter((e) => e[0] !== 'files')).toEqual([
      ['rndKey', 'battle', 8, 0, 11, 10],
      ['rnd', 0.75], ['rnd', 0.5], ['rnd', 0.5], ['rnd', 0.25],
      ['rndKey', 'combat end', 8, 0],
    ]);
  });
});

// ---- The calls to the map routines ----------------------------------------------------------

describe('F: the calls to the map routines', () => {
  it('step 2.3 lists the target; step 4 each neighbour on the map; step 5 each neighbour and its ZOC', () => {
    const calls: Call[] = [];
    const uis = mapRoutines.unitsInSquare;
    const zoc = mapRoutines.zoneOfControl;
    vi.spyOn(mapRoutines, 'unitsInSquare').mockImplementation((s, t, x, y) => {
      calls.push(['square', x, y]);
      return uis(s, t, x, y);
    });
    vi.spyOn(mapRoutines, 'zoneOfControl').mockImplementation((s, t, side, x, y) => {
      calls.push(['zoc', side, x, y]);
      return zoc(s, t, side, x, y);
    });
    const su = setup({ rnd: BASIC_DRAWS }, (st) => basic(st));
    run(su, HUMAN_KEYS);
    const n = (x: number, y: number) => DX.map((dx, i) => [x + dx, y + DY[i]!] as const);
    const expected: Call[] = [['square', 11, 10]];
    for (const [x, y] of n(11, 10)) expected.push(['square', x, y]);
    for (const [x, y] of n(11, 10)) expected.push(['square', x, y], ['zoc', 1, x, y]);
    expect(calls).toEqual(expected);
  });
});
