// Module H, the land battle, checked against docs/rules/combat.md (Part 2): registration, the
// throw without files, the entry and the return; each strength factor (the unit's strength alone,
// then through the module: the battle terrain, the carried units, the side bonuses, the surround,
// the events, the level, gnome technology, the orb, the lances); the odds and the computer's
// fleets; the battle's losses (the posture table, the minimal losses, winter, the event scale,
// the defender destroyed); the spreading over the units (shares, citadels, fleets, armour,
// leaders and wizards, wipe-outs, dragons, the retreat reduction, fatigue, experience,
// elimination, carried units); who retreats; the retreat squares and their rules; the advance and
// attack again; each fix both ways; the losses screens and their waits; the screen's actions; what
// H leaves for I and F, byte by byte; headless against a screen; comparison mode; and a
// FAC-sensitive case for each formula with a division or a fraction.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FileSource, KeyWait, MapTablesApi, ScreenApi } from '../../engine/api';
import { fac } from '../../engine/applesoft/fac';
import { Module } from '../../engine/rules/context';
import { MAP, MG, NA, SL, StateBlock, TU, UD, UN } from '../../engine/state/block';
import { NEW_MODULES } from '../index';
import { mapRoutines } from '../map/routines';
import { runModule, testContext } from '../testing/context';
import {
  armourLoss, attackerBase, attackerRetreats, battleLosses, defenderBase, defenderRetreats, dragonLimit,
  dragonRisk, dragonShare, eventScaled, experienceValue, fleetN, landBattle, leaderLimit, minimalCount,
  oddsOf, otherLoss, postureScale, retreatLoss, retreatShare, sideStrength, unitShare, unitStrength,
} from './battle';
import type { LossInput, StrengthInput, Totals } from './battle';

type Call = unknown[];

// ---- H's file: the DATA in the compiled layout ----------------------------------------------

const NAMES = ['INF', 'CAV', 'FLEET', 'PEGASUS', 'GRIFFON', 'DRAGON', 'CITADEL', 'LEADER', 'DRAC', 'WIZARD'];

function hFile(): Uint8Array {
  const text = [...NAMES, ''].join(',');
  const f = new Uint8Array(0x40 + text.length + 1 + 16);
  const ptr = 0x4000 + 0x40;
  f[0x15] = ptr & 0xff;
  f[0x16] = ptr >> 8;
  for (let i = 0; i < text.length; i++) f[0x40 + i] = text.charCodeAt(i) | 0x80;
  return f;
}
const H_FILE = hFile();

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
// The diagonal's increments (docs/rules/map-routines.md: index 128 gives 181 and 181), all
// the search needs within one square.
TABLES.stepMajor[128] = 181;
TABLES.stepMinor[128] = 181;

// ---- Units ----------------------------------------------------------------------------------

const arr = (k: number, u: number) => MG + 255 * k + u;

interface UnitFields {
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
  /** Array 7 only (a carried unit's old slot), no square. */
  a7?: number;
  at?: [number, number];
  a8?: number;
  a9?: number;
}

function unit(st: StateBlock, u: number, f: UnitFields): void {
  const troops = f.troops ?? 0;
  st.poke(arr(0, u), troops % 256);
  st.poke(arr(1, u), (f.item ?? 0) + 15 * (f.quality ?? 0) + 128 * Math.floor(troops / 256));
  st.poke(arr(2, u), (f.op ?? 5) + 64 * (f.moved ?? 1) + 128 * (f.onPatrol ?? 0));
  st.poke(arr(3, u), (f.nation ?? 27) + 32 * (f.patrol ?? 0) + 128 * (f.carrying ?? 0));
  st.poke(arr(4, u), (f.race ?? 0) + 32 * (f.fort ?? 0));
  st.poke(arr(5, u), 10 * (f.fatigue ?? 0) + (f.ordinal ?? 0));
  st.poke(arr(6, u), 3 * (f.type ?? 0) + (f.owner ?? 0));
  st.poke(arr(7, u), f.a7 ?? f.slot ?? 255);
  st.poke(arr(8, u), f.a8 ?? 0);
  st.poke(arr(9, u), f.a9 ?? 0);
  if (f.slot !== undefined && f.slot !== 255) {
    const owner = f.owner ?? 0;
    st.poke(SL + f.slot + 180 * owner, u);
    const [x, y] = f.at ?? [10, 10];
    st.poke(UD + 4 * (f.slot + 180 * owner), x);
    st.poke(UD + 4 * (f.slot + 180 * owner) + 1, y);
    st.poke(MAP + 70 * y + x, st.peek(MAP + 70 * y + x) | 0x80);
  }
}

const word = (st: StateBlock, a: number) => 256 * st.peek(a) + st.peek(a + 1);
const defWord = (st: StateBlock, i = 0) => word(st, NA + 320 + 2 * i);
const attWord = (st: StateBlock, i = 0) => word(st, NA + 380 + 2 * i);
const troopsOf = (st: StateBlock, u: number) => st.peek(arr(0, u)) + 256 * Math.floor(st.peek(arr(1, u)) / 128);
const qualityOf = (st: StateBlock, u: number) => Math.floor((st.peek(arr(1, u)) % 128) / 15);
const fatigueOf = (st: StateBlock, u: number) => Math.floor(st.peek(arr(5, u)) / 10);
const posOf = (st: StateBlock, slot: number, side: number) =>
  [st.peek(UD + 4 * (slot + 180 * side)), st.peek(UD + 4 * (slot + 180 * side) + 1)];

/** Terrain t at (x, y): tile code 40 + t, whose terrain byte is t. */
function setTerrain(st: StateBlock, x: number, y: number, t: number): void {
  st.poke(MAP + 70 * y + x, (40 + t) | (st.peek(MAP + 70 * y + x) & 0x80));
  st.poke(TU + 94 + 40 + t, t);
}
function setTile(st: StateBlock, x: number, y: number, code: number, t: number): void {
  st.poke(MAP + 70 * y + x, code | (st.peek(MAP + 70 * y + x) & 0x80));
  st.poke(TU + 94 + code, t);
}

function lists(st: StateBlock, def: number[], att: number[]): void {
  def.forEach((u, i) => st.poke(TU + 252 + i, u));
  att.forEach((u, i) => st.poke(TU + 299 + i, u));
  st.poke(UN + 16, def.length);
  st.poke(UN + 17, att.length);
}

// ---- Setting up a start of H ----------------------------------------------------------------

interface Opts {
  attacker?: number;
  text?: number;
  turn?: number;
  screen?: boolean;
  rnd?: number[];
  noFiles?: boolean;
  fixes?: Record<string, boolean>;
  originalBugs?: boolean;
  computer?: [number, number];
  level?: number;
  event?: number;
  defPosture?: number;
  attPosture?: number;
  dragons?: [number, number];
  advance?: number;
  un29?: number;
  surround?: number;
  bonus?: [number, number];
  classicPolls?: boolean;
  keyed?: boolean;
}

function blankState(o: Opts): StateBlock {
  const st = new StateBlock();
  st.poke(TU, o.turn ?? 8);
  st.poke(TU + 1, o.attacker ?? 0);
  st.poke(TU + 2, o.advance ?? 0);
  st.poke(UN + 10, o.dragons?.[0] ?? 0);
  st.poke(UN + 11, o.dragons?.[1] ?? 0);
  st.poke(UN + 12, o.defPosture ?? 1);
  st.poke(UN + 13, o.attPosture ?? 2);
  st.poke(UN + 18, o.bonus?.[0] ?? 0);
  st.poke(UN + 19, o.bonus?.[1] ?? 0);
  st.poke(UN + 20, o.computer?.[0] ?? 0);
  st.poke(UN + 21, o.computer?.[1] ?? 0);
  st.poke(UN + 22, o.level ?? 3);
  st.poke(UN + 28, o.event ?? 0);
  st.poke(UN + 29, o.un29 ?? 0);
  st.poke(UN + 30, 3);
  st.poke(TU + 632, o.surround ?? 100);
  st.poke(TU + 633, o.text ?? 1);
  for (let i = 0; i < 340; i++) st.poke(SL + i, 255);
  for (let s = 0; s < 340; s++) {
    st.poke(UD + 4 * s, 255);
    st.poke(UD + 4 * s + 1, 255);
  }
  for (let u = 0; u <= 254; u++) {
    st.poke(arr(7, u), 255);
    st.poke(arr(3, u), 27);
  }
  const DX = [0, 1, 1, 1, 0, -1, -1, -1];
  const DY = [-1, -1, 0, 1, 1, 1, 0, -1];
  for (let d = 1; d <= 8; d++) {
    st.poke(TU + 687 + d, DX[d - 1]! + 1);
    st.poke(TU + 695 + d, DY[d - 1]! + 1);
  }
  for (let i = 0; i < 60; i++) st.poke(NA + 560 + i, 255);
  // No country anywhere: every column's run is a single "none" byte.
  st.poke(0xe23b, 31);
  return st;
}

/** The screen, every call logged. */
function logged<T extends object>(target: T, log: Call[], prefix = ''): T {
  return new Proxy(target, {
    get(t, prop) {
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
}

function setup(o: Opts = {}, prep?: (st: StateBlock) => void) {
  const state = blankState(o);
  prep?.(state);
  const log: Call[] = [];
  const ev: Call[] = [];
  const { ctx, draws } = testContext({
    state,
    screen: o.screen ?? false,
    seed: 5,
    fixes: o.fixes ?? { rules: false },
    ...(o.originalBugs ? { originalBugs: true } : {}),
  });
  ctx.tables = TABLES;
  let real: ScreenApi | undefined;
  if (ctx.screen) {
    real = ctx.screen;
    const map = logged(real.map, log, 'map.');
    const proxied = logged(real, log);
    ctx.screen = new Proxy(proxied, { get: (t, p) => (p === 'map' ? map : Reflect.get(t, p)) });
    real.onDelay = (cycles) => ev.push(['delay', cycles]);
  }
  if (!o.noFiles) {
    ctx.files = ((name: string) => {
      ev.push(['files', name]);
      if (name !== 'H') throw new Error(`no ${name}`);
      return H_FILE;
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
  const script = (o.rnd ?? []).map(A);
  const baseRnd = ctx.rnd;
  ctx.rnd = () => {
    baseRnd();
    const v = script.length ? script.shift()! : 0;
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

/** A scripted value made an Applesoft number (32 bits of mantissa). */
function A(v: number): number {
  return Number.isInteger(v * 2 ** 40) ? v : Math.floor(v * 2 ** 32) / 2 ** 32;
}

const SP = 32;
const KEYS = [SP, SP, SP, SP, SP, SP];
function run(su: Setup, keys: number[] = KEYS) {
  return runModule(landBattle, su.ctx, keys);
}
function go(o: Opts, prep: (st: StateBlock) => void, keys: number[] = KEYS) {
  const su = setup(o, prep);
  const r = run(su, keys);
  return { ...su, r };
}

/** Every address written. */
const written = (su: Setup) => new Set(su.writes.map(([a]) => a));
const wrote = (su: Setup, a: number) => su.writes.filter(([w]) => w === a).map(([, v]) => v);
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

/** An Applesoft RND value d whose "times 100, stored" is exactly t. */
function drawFor(t: number): number {
  for (let e = 32; e <= 40; e++) {
    const d = Math.round((t / 100) * 2 ** e) / 2 ** e;
    try {
      if (fac(d).mul(100).st() === t) return d;
    } catch {
      // not a 32-bit mantissa
    }
  }
  throw new Error(`no draw for ${t}`);
}

/**
 * The basic battle: Highlord's infantry unit 0 (100 troops, quality 5, slot 0) at (10, 10)
 * attacks Whitestone's infantry unit 1 (100 troops, quality 5, slot 0) at (11, 10).
 */
function basic(st: StateBlock, att: UnitFields = {}, def: UnitFields = {}): void {
  unit(st, 0, { troops: 100, quality: 5, type: 0, owner: 0, slot: 0, at: [10, 10], ...att });
  unit(st, 1, { troops: 100, quality: 5, type: 0, owner: 1, slot: 0, at: [11, 10], ...def });
  lists(st, [1], [0]);
}
/** Its draws: the roll, the two +10%, the defender's 3 × RND and experience, the attacker's, the two retreat rolls. */
const BASIC = [0.5, 0.5, 0.5, 0.5, 0, 0.5, 0, 0.1, 0.5];

/**
 * The odds probe: Highlord's infantry unit 0 (60 troops, quality 5) attacks Whitestone's
 * infantry unit 1 (60 troops, quality 3). With the draws below the attacker's loss is 15
 * and the defender's word is otherLoss(defenderBase(15, odds), 3, 1).
 */
function probe(st: StateBlock, att: UnitFields = {}, def: UnitFields = {}): void {
  unit(st, 0, { troops: 60, quality: 5, type: 0, owner: 0, slot: 0, at: [10, 10], ...att });
  unit(st, 1, { troops: 60, quality: 3, type: 0, owner: 1, slot: 0, at: [11, 10], ...def });
  lists(st, [1], [0]);
}
const PROBE = [0.5, 0, 0, 0, 0, 0, 0, 0, 0];
const probeWord = (odds: number) => defenderBase(15, odds) + 1;

afterEach(() => vi.restoreAllMocks());

// ---- Registration, files, entry and return ---------------------------------------------------

describe('H: registration, files, entry and return', () => {
  it('is NEW_MODULES[Module.Battle]', () => {
    expect(NEW_MODULES[Module.Battle]).toBe(landBattle);
    expect(Module.Battle).toBe(8);
  });

  it('throws without files at its first resumption, having written and drawn nothing', () => {
    const su = setup({ noFiles: true, screen: true }, (st) => basic(st));
    const before = Uint8Array.from(su.state.bytes);
    const ram = Uint8Array.from(su.real!.ram);
    const gen = landBattle(su.ctx, { fromMap: false, afterNews: false });
    expect(su.draws()).toBe(0);
    expect(() => gen.next(0)).toThrow();
    expect(su.state.bytes).toEqual(before);
    expect(su.real!.ram).toEqual(ram);
    expect(su.log).toEqual([]);
    expect(su.draws()).toBe(0);
  });

  it('reads H\'s file once, before any draw, write or screen action', () => {
    const su = setup({ screen: true, rnd: BASIC }, (st) => basic(st));
    const n = su.writes.length;
    run(su);
    expect(su.ev[0]).toEqual(['files', 'H']);
    expect(su.ev.filter((e) => e[0] === 'files')).toHaveLength(1);
    expect(n).toBe(0);
  });

  it('ignores entry', () => {
    const a = setup({ rnd: BASIC }, (st) => basic(st));
    const b = setup({ rnd: BASIC }, (st) => basic(st));
    const ra = runModule(landBattle, a.ctx, KEYS, { fromMap: true, afterNews: true });
    const rb = runModule(landBattle, b.ctx, KEYS);
    expect(ra.next).toBe(rb.next);
    expect(a.state.bytes).toEqual(b.state.bytes);
  });

  it('returns 6 (F) with the text results, after the two losses waits', () => {
    const su = go({ rnd: BASIC }, (st) => basic(st));
    expect(su.r.next).toBe(Module.Combat);
    expect(su.r.waits).toEqual([{ kind: 'space', screen: 'losses' }, { kind: 'space', screen: 'losses' }]);
    expect(su.r.keysLeft).toBe(KEYS.length - 2);
  });

  it('returns 9 (I) with the battle display, yielding no wait', () => {
    const su = go({ text: 0, rnd: BASIC }, (st) => basic(st));
    expect(su.r.next).toBe(Module.BattleDisplay);
    expect(su.r.waits).toEqual([]);
  });

  it('writes no module number into $09 and never main memory 880', () => {
    for (const text of [0, 1]) {
      const su = go({ text, screen: true, rnd: BASIC }, (st) => basic(st));
      const pokes = su.log.filter((c) => c[0] === 'poke');
      expect(pokes.filter((c) => c[1] === 880)).toEqual([]);
      // $09 is written only for squares (the cursor): the defender's or attacker's y.
      for (const c of pokes.filter((p) => p[1] === 9)) expect(c[2]).toBe(10);
    }
  });
});

// ---- The basic battle, whole -----------------------------------------------------------------

describe('H: the basic battle', () => {
  it('spreads the losses, ages the units and records the words', () => {
    const su = go({ rnd: BASIC }, (st) => basic(st));
    // attLoss 25 → +10% INT(26.25) = 26; defLoss INT(25 × 100/150) = 16 → INT(16.8) = 16.
    // Defender: INT(16 × 0.8 + 1) = 13; attacker INT(26 × 0.8 + 1) = 21.
    expect(defWord(su.state)).toBe(13);
    expect(attWord(su.state)).toBe(21);
    expect(troopsOf(su.state, 1)).toBe(87);
    expect(troopsOf(su.state, 0)).toBe(79);
    expect(fatigueOf(su.state, 0)).toBe(4);
    expect(fatigueOf(su.state, 1)).toBe(4);
    expect(su.drawn).toEqual(BASIC.map(A));
    expect(su.said).toEqual(['LOST 13', 'LOST 21']);
    expect(su.state.peek(UN + 18)).toBe(0);
    expect(su.state.peek(UN + 19)).toBe(0);
    expect(su.state.peek(UN + 5)).toBe(0);
    expect(su.state.peek(UN + 29)).toBe(0);
    const again = go({ rnd: BASIC, un29: 1 }, (st) => basic(st));
    expect(again.state.peek(UN + 29)).toBe(0);
  });

  it('writes only the bytes the doc names (text 1, headless)', () => {
    const su = go({ rnd: BASIC }, (st) => basic(st));
    const allowed = new Set([
      ...range(NA + 320, NA + 439),
      UN + 5, UN + 18, UN + 19, UN + 29, 0xfca7,
      arr(0, 0), arr(1, 0), arr(5, 0), arr(0, 1), arr(1, 1), arr(5, 1),
    ]);
    expect(written(su)).toEqual(allowed);
    expect(su.boxes).toEqual([39, 39, 39]);
  });

  it('writes only the bytes the doc names (text 0, headless)', () => {
    const su = go({ text: 0, rnd: BASIC }, (st) => basic(st));
    const allowed = new Set([
      ...range(NA + 320, NA + 439), ...range(UD + 1360, UD + 1599),
      UN, UN + 1, UN + 2, UN + 3, UN + 4, UN + 5, UN + 18, UN + 19, UN + 29,
      arr(0, 0), arr(1, 0), arr(5, 0), arr(0, 1), arr(1, 1), arr(5, 1),
    ]);
    expect(written(su)).toEqual(allowed);
    expect(su.said).toEqual([]);
    expect(su.boxes).toEqual([]);
  });

  it('clears the loss words NA+320 … NA+439 at the start, in order', () => {
    const su = setup({ rnd: BASIC }, (st) => {
      basic(st);
      for (let a = NA + 320; a <= NA + 440; a++) st.poke(a, 7);
    });
    su.writes.length = 0;
    run(su);
    expect(su.writes.slice(0, 120)).toEqual(range(NA + 320, NA + 439).map((a) => [a, 0]));
    expect(su.state.peek(NA + 440)).toBe(7);
    expect(defWord(su.state, 1)).toBe(0);
  });

  it('draws the same headless and with a screen, and leaves the same state', () => {
    for (const text of [0, 1]) {
      const a = go({ text, rnd: BASIC }, (st) => basic(st));
      const b = go({ text, screen: true, rnd: BASIC }, (st) => basic(st));
      expect(b.drawn).toEqual(a.drawn);
      expect(b.said).toEqual(a.said);
      expect(b.r.waits).toEqual(a.r.waits);
      const sa = Uint8Array.from(a.state.bytes);
      const sb = Uint8Array.from(b.state.bytes);
      sa[0xfca7 - 0xd000] = 0;
      sb[0xfca7 - 0xd000] = 0;
      expect(sb).toEqual(sa);
    }
  });

  it('polls once before each wait (classic), and again after an ignored key', () => {
    const su = go({ rnd: BASIC, classicPolls: true }, (st) => basic(st), [65, SP, SP]);
    expect(su.draws()).toBe(BASIC.length + 3);
    expect(su.r.waits).toHaveLength(3);
    expect(su.r.waits[0]).not.toBe(su.r.waits[1]);
    expect(su.r.next).toBe(6);
  });

  it('in comparison mode calls no rndKey and its polls draw nothing', () => {
    const su = go({ rnd: BASIC, keyed: true }, (st) => basic(st));
    expect(su.ev.filter((e) => e[0] === 'rndKey')).toEqual([]);
    expect(su.ev.filter((e) => e[0] === 'poll')).toHaveLength(2);
    expect(su.draws()).toBe(BASIC.length);
    // Each poll just before its wait: after the last draw.
    const kinds = su.ev.map((e) => e[0]);
    expect(kinds.lastIndexOf('rnd')).toBeLessThan(kinds.indexOf('poll'));
  });
});

// ---- The unit's strength (steps 5–18) --------------------------------------------------------

const BASE: StrengthInput = {
  role: 1, side: 0, type: 0, troops: 100, quality: 5, item: 0, fatigue: 0, op: 5, fort: 0, race: 0,
  terrain: 0, tileAtUnit: 0, defTerrain: 0, event: 0, defPosture: 1, level: 3, gnome: 0, surround: 100,
  enemyLances: 0, digIn: false,
};
const str = (p: Partial<StrengthInput>) => unitStrength({ ...BASE, ...p });

describe('H: one unit\'s strength', () => {
  it('troops × quality, halved for pegasi and griffons (with open terrain × 1.1)', () => {
    expect(str({})).toBeCloseTo(500, 6);
    expect(str({ type: 3 })).toBeCloseTo(275, 6);
    expect(str({ type: 4 })).toBeCloseTo(275, 6);
    expect(str({ type: 8 })).toBeCloseTo(500, 6);
  });

  it('dragons: 100 × dragons, doubled with no enemy lances', () => {
    expect(str({ type: 5, troops: 2 })).toBeCloseTo(440, 6);
    expect(str({ type: 5, troops: 2, enemyLances: 1 })).toBeCloseTo(220, 6);
    expect(str({ type: 5, troops: 2, role: 0, digIn: true })).toBeCloseTo(440, 6);
    expect(str({ type: 5, troops: 2, role: 0, digIn: true, enemyLances: 2 })).toBeCloseTo(220, 6);
  });

  it('fatigue: × (100 − 4 × fatigue) / 100', () => {
    expect(str({ fatigue: 5 })).toBeCloseTo(400, 6);
    expect(str({ fatigue: 25 })).toBeCloseTo(0, 6);
  });

  it('an attacker with 0 OP × 0.8; a defender with 0 OP not', () => {
    expect(str({ op: 0 })).toBeCloseTo(400, 6);
    expect(str({ op: 1 })).toBeCloseTo(500, 6);
    expect(str({ op: 0, role: 0, digIn: true })).toBeCloseTo(500, 6);
  });

  it('the event code: 9 / 10 × 1.2 and 11 / 12 × 0.8 for its side', () => {
    expect(str({ event: 9, side: 0 })).toBeCloseTo(600, 6);
    expect(str({ event: 9, side: 1 })).toBeCloseTo(500, 6);
    expect(str({ event: 10, side: 1 })).toBeCloseTo(600, 6);
    expect(str({ event: 10, side: 0 })).toBeCloseTo(500, 6);
    expect(str({ event: 11, side: 0 })).toBeCloseTo(400, 6);
    expect(str({ event: 11, side: 1 })).toBeCloseTo(500, 6);
    expect(str({ event: 12, side: 1 })).toBeCloseTo(400, 6);
    expect(str({ event: 12, side: 0 })).toBeCloseTo(500, 6);
    expect(str({ event: 8, side: 0 })).toBeCloseTo(500, 6);
    expect(str({ event: 13, side: 0 })).toBeCloseTo(400, 6);
    expect(str({ event: 13, side: 1 })).toBeCloseTo(400, 6);
  });

  it('the defender\'s terrain bonus, halved above 50% when it retreats or counterattacks', () => {
    const d = (defTerrain: number, defPosture = 1) => str({ role: 0, digIn: true, defTerrain, defPosture });
    expect(d(0)).toBeCloseTo(500, 6);
    expect(d(1)).toBeCloseTo(650, 6);
    expect(d(2)).toBeCloseTo(650, 6);
    expect(d(3)).toBeCloseTo(650, 6);
    expect(d(4)).toBeCloseTo(750, 6);
    expect(d(6)).toBeCloseTo(750, 6);
    for (const t of [9, 14, 18]) expect(d(t)).toBeCloseTo(1250, 6);
    // 5 and 15 are tunnels: no open-terrain factor for anyone, none for infantry anyway.
    expect(d(5)).toBeCloseTo(1250, 6);
    expect(d(16)).toBeCloseTo(1500, 6);
    expect(d(15)).toBeCloseTo(2000, 6);
    for (const t of [7, 8, 10, 11, 12, 13, 17, 19, 20]) expect(d(t)).toBeCloseTo(500, 6);
    expect(d(16, 0)).toBeCloseTo(1000, 6);
    expect(d(16, 2)).toBeCloseTo(1000, 6);
    expect(d(15, 0)).toBeCloseTo(1250, 6);
    expect(d(15, 3)).toBeCloseTo(2000, 6);
    // 50 is not above 50: not halved.
    expect(d(4, 0)).toBeCloseTo(750, 6);
    // An attacker gets none.
    expect(str({ defTerrain: 16 })).toBeCloseTo(500, 6);
  });

  it('open terrain × 1.1 for pegasi, griffons, dragons and cavalry, not in tunnels', () => {
    expect(str({ type: 1 })).toBeCloseTo(550, 6);
    expect(str({ type: 1, defTerrain: 5 })).toBeCloseTo(500, 6);
    expect(str({ type: 1, defTerrain: 15 })).toBeCloseTo(500, 6);
    expect(str({ type: 1, terrain: 5 })).toBeCloseTo(500, 6);
    expect(str({ type: 1, terrain: 15 })).toBeCloseTo(500, 6);
    expect(str({ type: 1, terrain: 6 })).toBeCloseTo(550, 6);
    expect(str({ type: 3, terrain: 15 })).toBeCloseTo(250, 6);
    expect(str({ type: 5, troops: 2, defTerrain: 5 })).toBeCloseTo(400, 6);
    expect(str({ type: 2, troops: 20, quality: 3 })).toBeCloseTo(60, 6);
  });

  it('a lance (items 8–10) × 2, but not for a fleet', () => {
    for (const item of [8, 9, 10]) expect(str({ item })).toBeCloseTo(1000, 6);
    for (const item of [7, 11]) expect(str({ item })).toBeCloseTo(500, 6);
    expect(str({ type: 2, item: 8 })).toBeCloseTo(500, 6);
  });

  it('the defender\'s fort: added (dig-in off), multiplied (on)', () => {
    expect(str({ role: 0, fort: 3 })).toBeCloseTo(501.9, 6);
    expect(str({ role: 0, fort: 0 })).toBeCloseTo(501, 6);
    expect(str({ role: 0, fort: 3, digIn: true })).toBeCloseTo(950, 6);
    expect(str({ role: 1, fort: 3 })).toBeCloseTo(500, 6);
  });

  it('gnome technology: × gnome ÷ 2 for Whitestone\'s infantry, cavalry and Draconians', () => {
    expect(str({ side: 1, gnome: 4 })).toBeCloseTo(1000, 6);
    expect(str({ side: 1, gnome: 2 })).toBeCloseTo(500, 6);
    expect(str({ side: 0, gnome: 4 })).toBeCloseTo(500, 6);
    expect(str({ side: 1, gnome: 4, type: 8 })).toBeCloseTo(1000, 6);
    expect(str({ side: 1, gnome: 4, type: 1 })).toBeCloseTo(1100, 6);
    expect(str({ side: 1, gnome: 4, type: 3 })).toBeCloseTo(275, 6);
  });

  it('the surround: × TU+632 ÷ 100 for the defender only', () => {
    expect(str({ role: 0, digIn: true, surround: 60 })).toBeCloseTo(300, 6);
    expect(str({ role: 1, surround: 60 })).toBeCloseTo(500, 6);
  });

  it('races on the battle terrain: ogres and dwarves in mountains, elves and kender in forest', () => {
    for (const race of [9, 12]) expect(str({ race, defTerrain: 3 })).toBeCloseTo(600, 6);
    for (const race of [13, 14]) expect(str({ race, defTerrain: 2 })).toBeCloseTo(650, 6);
    expect(str({ race: 9, defTerrain: 2 })).toBeCloseTo(500, 6);
    expect(str({ race: 13, defTerrain: 3 })).toBeCloseTo(500, 6);
    expect(str({ race: 10, defTerrain: 3 })).toBeCloseTo(500, 6);
    expect(str({ race: 9, terrain: 3 })).toBeCloseTo(500, 6);
  });

  it('the level of play: Highlord × (7 + L) ÷ 10, Whitestone × (13 − L) ÷ 10', () => {
    expect(str({ level: 1, side: 0 })).toBeCloseTo(400, 6);
    expect(str({ level: 1, side: 1 })).toBeCloseTo(600, 6);
    expect(str({ level: 5, side: 0 })).toBeCloseTo(600, 6);
    expect(str({ level: 5, side: 1 })).toBeCloseTo(400, 6);
  });

  it('the attacker\'s square: river × 0.5, stream × 0.7, tiles 19–22; a dragon into a city × 0.7', () => {
    expect(str({ terrain: 7 })).toBeCloseTo(250, 6);
    expect(str({ terrain: 8 })).toBeCloseTo(350, 6);
    for (const t of [19, 20]) expect(str({ tileAtUnit: t })).toBeCloseTo(250, 6);
    for (const t of [21, 22]) expect(str({ tileAtUnit: t })).toBeCloseTo(350, 6);
    for (const t of [18, 23]) expect(str({ tileAtUnit: t })).toBeCloseTo(500, 6);
    expect(str({ terrain: 7, tileAtUnit: 19 })).toBeCloseTo(125, 6);
    for (const t of [9, 14, 16, 18]) expect(str({ type: 5, troops: 2, defTerrain: t })).toBeCloseTo(308, 6);
    expect(str({ type: 5, troops: 2, defTerrain: 15 })).toBeCloseTo(280, 6);
    for (const t of [10, 13, 17]) expect(str({ type: 5, troops: 2, defTerrain: t })).toBeCloseTo(440, 6);
    // None of this for a defender.
    expect(str({ role: 0, digIn: true, terrain: 7, tileAtUnit: 19 })).toBeCloseTo(500, 6);
  });
});

// ---- Strengths through the module ------------------------------------------------------------

describe('H: the strengths in the battle', () => {
  it('the probe: odds 165, the defender\'s word 17', () => {
    const su = go({ rnd: PROBE }, (st) => probe(st));
    expect(oddsOf(sideStrength(300, 0), sideStrength(181, 0))).toBe(165);
    expect(defWord(su.state)).toBe(probeWord(165));
    expect(defWord(su.state)).toBe(17);
  });

  it('the attacker\'s own square (a river) halves its strength', () => {
    const su = go({ rnd: PROBE }, (st) => {
      probe(st);
      setTerrain(st, 10, 10, 7);
    });
    expect(defWord(su.state)).toBe(probeWord(oddsOf(150, 181)));
  });

  it('the attacker\'s tile 19 halves it', () => {
    const su = go({ rnd: PROBE }, (st) => {
      probe(st);
      setTile(st, 10, 10, 19, 0);
    });
    expect(defWord(su.state)).toBe(probeWord(oddsOf(150, 181)));
  });

  it('the defender\'s square gives its bonus, and is the attackers\' battle terrain (elves in forest)', () => {
    const a = go({ rnd: PROBE }, (st) => {
      probe(st);
      setTerrain(st, 11, 10, 2);
    });
    const def = fac(100).divInto(130).mul(180).st() + 1;
    expect(defWord(a.state)).toBe(probeWord(oddsOf(300, def)));
    const b = go({ rnd: PROBE }, (st) => {
      probe(st, { race: 13 });
      setTerrain(st, 11, 10, 2);
    });
    expect(defWord(b.state)).toBe(probeWord(oddsOf(fac(10).divInto(13).mul(300).st(), def)));
  });

  it('a carried defender (no square) gets terrain 0 for itself but keeps the last defender\'s battle terrain', () => {
    const su = go({ rnd: PROBE }, (st) => {
      probe(st);
      setTerrain(st, 11, 10, 2);
      // Unit 2: carried, its old slot 5 now empty.
      unit(st, 2, { troops: 9, quality: 3, type: 1, owner: 1, a7: 5 });
      lists(st, [1, 2], [0]);
    });
    const d1 = fac(100).divInto(130).mul(180).st() + 1;
    // Cavalry: 27 × 1.3, then × 1.1 (its own terrain 0 is no tunnel), + 1.
    const d2 = fac(10).divInto(11).mul(fac(100).divInto(130).mul(27).st()).st() + 1;
    const odds = oddsOf(300, sideStrength(fac(d2).add(d1).st(), 0));
    const size = fac(3).divInto(60 - 69).subFrom(60).st();
    const attLoss = attackerBase(size, 25);
    const b = defenderBase(attLoss, odds);
    expect(defWord(su.state, 0)).toBe(otherLoss(unitShare(b, 60, 69), 3, 1));
  });

  it('the side bonuses UN+18 and UN+19', () => {
    const a = go({ rnd: PROBE, bonus: [20, 0] }, (st) => probe(st));
    expect(defWord(a.state)).toBe(probeWord(oddsOf(300, sideStrength(181, 20))));
    const b = go({ rnd: PROBE, bonus: [0, 50] }, (st) => probe(st));
    expect(defWord(b.state)).toBe(probeWord(oddsOf(sideStrength(300, 50), 181)));
  });

  it('the surround TU+632', () => {
    const su = go({ rnd: PROBE, surround: 50 }, (st) => probe(st));
    expect(defWord(su.state)).toBe(probeWord(oddsOf(300, fac(100).divInto(50).mul(181).st())));
  });

  it('the event code by side', () => {
    const a = go({ rnd: PROBE, event: 9 }, (st) => probe(st));
    expect(defWord(a.state)).toBe(probeWord(oddsOf(fac(10).divInto(12).mul(300).st(), 181)));
    const b = go({ rnd: PROBE, event: 10 }, (st) => probe(st));
    expect(defWord(b.state)).toBe(probeWord(oddsOf(300, fac(10).divInto(12).mul(180).st() + 1)));
  });

  it('the level of play', () => {
    const su = go({ rnd: PROBE, level: 1 }, (st) => probe(st));
    const def = fac(10).divInto(12).mul(181).st();
    expect(defWord(su.state)).toBe(probeWord(oddsOf(fac(10).divInto(8).mul(300).st(), def)));
  });

  it('the fort level from array 4, with dig-in off and on', () => {
    const off = go({ rnd: PROBE }, (st) => probe(st, { quality: 7 }, { fort: 7 }));
    expect(defWord(off.state)).toBe(probeWord(oddsOf(420, fac(10).divInto(31).add(180).st())));
    expect(defWord(off.state)).toBe(23);
    const on = go({ rnd: PROBE, fixes: { rules: false, 'dig-in': true } }, (st) => probe(st, { quality: 7 }, { fort: 7 }));
    expect(defWord(on.state)).toBe(probeWord(oddsOf(420, fac(10).divInto(31).mul(180).st())));
    const bugs = go({ rnd: PROBE, fixes: { 'dig-in': true }, originalBugs: true }, (st) => probe(st, { quality: 7 }, { fort: 7 }));
    expect(defWord(bugs.state)).toBe(23);
  });

  it('Draconians are big units (the size of the attacker\'s loss)', () => {
    const su = go({ rnd: PROBE }, (st) => probe(st, {}, { type: 8 }));
    expect(defWord(su.state)).toBe(probeWord(165));
  });

  it('a carried attacker (no square) is not on the last attacker\'s river', () => {
    const su = go({ rnd: PROBE }, (st) => {
      probe(st);
      setTerrain(st, 10, 10, 7);
      unit(st, 2, { troops: 60, quality: 5, type: 0, owner: 0, a7: 5 });
      lists(st, [1], [0, 2]);
    });
    const odds = oddsOf(sideStrength(fac(300).add(150).st(), 0), 181);
    const attLoss = attackerBase(fac(3).divInto(60).subFrom(120).st(), 25);
    const l = defenderBase(attLoss, odds) + 1;
    // 60 − l is below 20: eliminated, its word the whole 60.
    expect(l).toBe(42);
    expect(defWord(su.state)).toBe(60);
  });

  it('the attackers\' cargo counts in the attackers\' troops', () => {
    const su = go({ rnd: PROBE }, (st) => {
      probe(st);
      unit(st, 2, { troops: 60, quality: 5, type: 0, owner: 0 });
      st.poke(NA + 590, 2);
    });
    expect(attWord(su.state)).toBe(otherLoss(unitShare(25, 60, 120), 5, 1));
  });

  it('the lances: an enemy lance halves a dragon, and the holder doubles', () => {
    const base = (st: StateBlock, item: number) => {
      unit(st, 0, { troops: 2, quality: 5, type: 5, owner: 0, slot: 0, at: [10, 10] });
      unit(st, 1, { troops: 60, quality: 3, type: 0, owner: 1, slot: 0, at: [11, 10], item });
      lists(st, [1], [0]);
    };
    const size = fac(3).divInto(2 - 60).subFrom(2).st();
    const baseLoss = fac(1).mul(60).add(size).st();
    const attLoss = attackerBase(baseLoss, 25);
    const a = go({ rnd: PROBE, dragons: [0, 1] }, (st) => base(st, 0));
    expect(defWord(a.state)).toBe(defenderBase(attLoss, oddsOf(fac(10).divInto(11).mul(400).st(), 181)) + 1);
    for (const item of [8, 9, 10]) {
      const b = go({ rnd: PROBE, dragons: [0, 1] }, (st) => base(st, item));
      const share = defenderBase(attLoss, oddsOf(fac(10).divInto(11).mul(200).st(), 361));
      expect(defWord(b.state)).toBe(item === 10 ? armourLoss(share + 1, 8) : share + 1);
    }
  });

  it('gnome technology: one draw first, × 2 for Whitestone when it works, with its message', () => {
    const ok = go({ rnd: [0.5, ...PROBE] }, (st) => probe(st, {}, { item: 1 }));
    expect(ok.said[0]).toBe('GNOME TECHNOLOGY SUCCESSFUL!!');
    expect(defWord(ok.state)).toBe(probeWord(oddsOf(300, 362)));
    const fail = go({ rnd: [drawFor(40), ...PROBE] }, (st) => probe(st, {}, { item: 1 }));
    expect(fail.said[0]).toBe('GNOME TECHNOLOGY FAILED!!');
    expect(defWord(fail.state)).toBe(probeWord(165));
    // Any unit's gnome counts, the attacker's too; the Highlord's units get nothing.
    const att = go({ rnd: [0.5, ...PROBE], attacker: 1 }, (st) => {
      unit(st, 0, { troops: 60, quality: 5, type: 0, owner: 1, slot: 0, at: [10, 10], item: 5 });
      unit(st, 1, { troops: 60, quality: 3, type: 0, owner: 0, slot: 0, at: [11, 10] });
      lists(st, [1], [0]);
    });
    expect(att.said[0]).toBe('GNOME TECHNOLOGY SUCCESSFUL!!');
    expect(defWord(att.state)).toBe(probeWord(oddsOf(600, 181)));
  });

  it('gnome counts carried units in the cargo lists, and a fleet\'s item is no gnome', () => {
    const cargo = go({ rnd: [0.5, ...PROBE] }, (st) => {
      probe(st);
      unit(st, 5, { troops: 0, type: 0, owner: 1, item: 11 });
      st.poke(NA + 560 + 29, 5);
    });
    expect(cargo.said[0]).toBe('GNOME TECHNOLOGY SUCCESSFUL!!');
    const attCargo = go({ rnd: [0.5, ...PROBE] }, (st) => {
      probe(st);
      unit(st, 5, { troops: 0, type: 0, owner: 0, item: 1 });
      st.poke(NA + 590 + 29, 5);
    });
    expect(attCargo.said[0]).toBe('GNOME TECHNOLOGY SUCCESSFUL!!');
    const fleet = go({ rnd: PROBE }, (st) => {
      probe(st);
      unit(st, 5, { troops: 0, type: 2, owner: 1, item: 1 });
      st.poke(NA + 560, 5);
    });
    expect(fleet.said).not.toContain('GNOME TECHNOLOGY SUCCESSFUL!!');
    expect(fleet.drawn).toEqual(PROBE.map(A));
  });

  it('the gnome message on the screen: inverse, row 22, column 10 − gnome, two pauses', () => {
    const su = go({ rnd: [0.5, ...PROBE], screen: true }, (st) => probe(st, {}, { item: 1 }));
    const i = su.log.findIndex((c) => c[0] === 'inverse');
    expect(su.log.slice(i, i + 15)).toEqual([
      ['inverse'], ['call', 3549], ['vtab', 22], ['htab', 6], ['print', 'GNOME TECHNOLOGY '], ['print', 'SUCCESSFUL!!'],
      ['cr'], ['mark', 0x8372], ['normal'], ['delay', 3500], ['mark', 0x8372], ['normal'], ['delay', 3500],
      ['call', 3549], ['poke', 8, 11],
    ]);
  });
});

// ---- The orb ------------------------------------------------------------------------------------

describe('H: the dragon orb', () => {
  const orbBattle = (st: StateBlock) => {
    unit(st, 0, { troops: 2, quality: 5, type: 5, owner: 0, slot: 0, at: [10, 10] });
    unit(st, 1, { troops: 60, quality: 3, type: 0, owner: 1, slot: 0, at: [11, 10], item: 2 });
    lists(st, [1], [0]);
  };
  let attLoss = 0;
  let full = 0;
  beforeEach(() => {
    const size = fac(3).divInto(2 - 60).subFrom(2).st();
    attLoss = attackerBase(fac(1).mul(60).add(size).st(), 25);
    full = fac(10).divInto(11).mul(400).st();
  });

  it('text 1: a dragon turned away has strength 1, with its message and two pauses', () => {
    const su = go({ rnd: [0.5, ...PROBE], dragons: [0, 1] }, orbBattle);
    expect(su.said[0]).toBe('TURNED AWAY BY DRAGON ORB!!');
    expect(defWord(su.state)).toBe(defenderBase(attLoss, oddsOf(1, 181)) + 1);
  });

  it('not turned away when 100 × RND is above 30 + 5 × quality (55 is not above)', () => {
    const a = go({ rnd: [drawFor(55), ...PROBE], dragons: [0, 1] }, orbBattle);
    expect(a.said[0]).toBe('TURNED AWAY BY DRAGON ORB!!');
    const b = go({ rnd: [0.75, ...PROBE], dragons: [0, 1] }, orbBattle);
    expect(b.said[0]).not.toBe('TURNED AWAY BY DRAGON ORB!!');
    expect(defWord(b.state)).toBe(defenderBase(attLoss, oddsOf(full, 181)) + 1);
  });

  it('no draw without an orb in the battle, and none for other units', () => {
    const su = go({ rnd: PROBE, dragons: [0, 1] }, (st) => {
      orbBattle(st);
      st.poke(arr(1, 1), 45);
    });
    expect(su.drawn.slice(0, 3)).toEqual([0.5, 0, 0]);
    expect(defWord(su.state)).toBe(defenderBase(attLoss, oddsOf(full, 180 + 1)) + 1);
  });

  it('text 0: marks the dragon\'s figures (NA+500+i, no 30 × role); orb fix on: strength 1', () => {
    const prep = (st: StateBlock) => {
      orbBattle(st);
      st.poke(UN + 15, 3);
      st.poke(NA + 290, 0);
      st.poke(NA + 291, 5);
      st.poke(NA + 292, 0);
      for (let i = 0; i < 60; i++) st.poke(NA + 500 + i, 255);
    };
    const on = go({ text: 0, rnd: [0.5, ...PROBE], dragons: [0, 1], fixes: { rules: false, orb: true } }, prep);
    expect(on.said).toEqual([]);
    expect(wrote(on, NA + 500)).toEqual([15]);
    expect(wrote(on, NA + 501)).toEqual([]);
    expect(wrote(on, NA + 502)).toEqual([15]);
    expect(wrote(on, NA + 530)).toEqual([]);
    expect(defWord(on.state)).toBe(defenderBase(attLoss, oddsOf(1, 181)) + 1);
    const off = go({ text: 0, rnd: [0.5, ...PROBE], dragons: [0, 1], fixes: { rules: false, orb: false } }, prep);
    expect(wrote(off, NA + 500)).toEqual([15]);
    expect(defWord(off.state)).toBe(defenderBase(attLoss, oddsOf(full, 181)) + 1);
    const bugs = go({ text: 0, rnd: [0.5, ...PROBE], dragons: [0, 1], fixes: { orb: true }, originalBugs: true }, prep);
    expect(defWord(bugs.state)).toBe(defWord(off.state));
    expect(on.drawn).toEqual(off.drawn);
  });

  it('text 0, a defending dragon: its marks read the defenders\' figures', () => {
    const su = go({ text: 0, rnd: [0.5, 0.5, 0, 0], attacker: 1 }, (st) => {
      unit(st, 0, { troops: 60, quality: 3, type: 0, owner: 1, slot: 0, at: [10, 10], item: 2 });
      unit(st, 1, { troops: 2, quality: 5, type: 5, owner: 0, slot: 0, at: [11, 10] });
      lists(st, [1], [0]);
      st.poke(UN + 14, 2);
      st.poke(NA + 260, 7);
      st.poke(NA + 261, 1);
      st.poke(NA + 291, 1);
    });
    expect(wrote(su, NA + 501)).toEqual([15]);
    expect(wrote(su, NA + 500)).toEqual([]);
  });

  it('the turned-away message on the screen', () => {
    const su = go({ rnd: [0.5, ...PROBE], dragons: [0, 1], screen: true }, orbBattle);
    const i = su.log.findIndex((c) => c[0] === 'print' && c[1] === 'TURNED AWAY BY DRAGON ORB!!');
    expect(su.log.slice(i - 16, i + 9)).toEqual([
      ['call', 3549], ['vtab', 21], ['htab', 1],
      ['poke', 0, 20], ['poke', 44, 83], ['poke', 45, 222], ['call', 3537],
      ['print', ' '], ['poke', 0, 30], ['poke', 44, 83], ['poke', 45, 222], ['call', 3537],
      ['print', ' '], ['print', 'DRAGON'],
      ['vtab', 22], ['htab', 1], ['print', 'TURNED AWAY BY DRAGON ORB!!'], ['cr'],
      ['mark', 0x8372], ['normal'], ['delay', 3500], ['mark', 0x8372], ['normal'], ['delay', 3500], ['call', 3549],
    ]);
  });
});

// ---- The odds and the computer's fleets ------------------------------------------------------

describe('H: the odds', () => {
  it('500 when the attacker\'s fifth is above the defender; else 100 × att ÷ def, at least 50', () => {
    expect(oddsOf(501, 100)).toBe(500);
    expect(oddsOf(300, 200)).toBe(150);
    expect(oddsOf(100, 300)).toBe(50);
    expect(oddsOf(1, 2)).toBe(50);
    expect(oddsOf(75, 100)).toBe(75);
    // A fifth exactly on the defender is not above it: the odds are worked out (499 here).
    expect(oddsOf(6, fac(5).divInto(6).st())).toBe(499);
  });

  it('the side strength: INT(sum × (100 + bonus) ÷ 100)', () => {
    expect(sideStrength(181, 20)).toBe(217);
    expect(sideStrength(300.5, 0)).toBe(300);
    expect(sideStrength(100, 200)).toBe(300);
  });

  const fleetBattle = (st: StateBlock, inf: number) => {
    unit(st, 0, { troops: 20, quality: 1, type: 0, owner: 0, slot: 0, at: [10, 10] });
    unit(st, 1, { troops: 20, quality: 3, type: 2, owner: 1, slot: 0, at: [11, 10] });
    if (inf > 0) unit(st, 2, { troops: inf, quality: 3, type: 0, owner: 1, slot: 1, at: [11, 10] });
    lists(st, inf > 0 ? [1, 2] : [1], [0]);
  };

  it('a computer defender of almost only fleets retreats (UN+12 = 0), within 5', () => {
    const su = go({ computer: [0, 1], rnd: PROBE }, (st) => fleetBattle(st, 4));
    expect(wrote(su, UN + 12)).toEqual([0]);
    const five = go({ computer: [0, 1], rnd: PROBE }, (st) => fleetBattle(st, 5));
    expect(wrote(five, UN + 12)).toEqual([]);
    const human = go({ rnd: PROBE }, (st) => fleetBattle(st, 0));
    expect(wrote(human, UN + 12)).toEqual([]);
    const other = go({ computer: [1, 0], rnd: PROBE }, (st) => fleetBattle(st, 0));
    expect(wrote(other, UN + 12)).toEqual([]);
  });

  it('the computer\'s fleets retreat when the attacker\'s fifth is exactly the defender\'s strength', () => {
    // Defender 20 ships of quality 1: 20 + 1 = 21; attacker 21 × 5 = 105, a fifth of 21.
    const su = go({ computer: [0, 1], rnd: PROBE }, (st) => {
      unit(st, 0, { troops: 21, quality: 5, type: 0, owner: 0, slot: 0, at: [10, 10] });
      unit(st, 1, { troops: 20, quality: 1, type: 2, owner: 1, slot: 0, at: [11, 10] });
      lists(st, [1], [0]);
    });
    expect(wrote(su, UN + 12)).toEqual([0]);
    const above = go({ computer: [0, 1], rnd: PROBE }, (st) => {
      unit(st, 0, { troops: 22, quality: 5, type: 0, owner: 0, slot: 0, at: [10, 10] });
      unit(st, 1, { troops: 20, quality: 1, type: 2, owner: 1, slot: 0, at: [11, 10] });
      lists(st, [1], [0]);
    });
    expect(wrote(above, UN + 12)).toEqual([]);
  });

  it('the computer\'s fleets stay when the odds are 500', () => {
    const su = go({ computer: [0, 1], rnd: PROBE }, (st) => {
      fleetBattle(st, 0);
      unit(st, 0, { troops: 200, quality: 7, type: 0, owner: 0, slot: 0, at: [10, 10] });
    });
    expect(wrote(su, UN + 12)).toEqual([]);
  });

  it('the attacker Whitestone: the Highlord\'s flag UN+20 for the defender', () => {
    const su = go({ attacker: 1, computer: [1, 0], rnd: PROBE }, (st) => {
      unit(st, 0, { troops: 20, quality: 1, type: 0, owner: 1, slot: 0, at: [10, 10] });
      unit(st, 1, { troops: 20, quality: 3, type: 2, owner: 0, slot: 0, at: [11, 10] });
      lists(st, [1], [0]);
    });
    expect(wrote(su, UN + 12)).toEqual([0]);
  });
});

// ---- The battle's losses ---------------------------------------------------------------------

const T = (p: Partial<Totals> = {}): Totals => ({ units: 1, troops: 100, big: 100, dragons: 0, lances: 0, fliers: 0, fleets: 0, orbs: 0, ...p });
const LOSS: LossInput = { def: T(), att: T(), un10: 0, un11: 0, un12: 1, un13: 2, odds: 100, winter: 0, eventScale: 10, attackerFix: false, dragonFix: false };
const losses = (p: Partial<LossInput>, draws = [0.5, 0, 0]) => {
  const d = draws.map(A);
  return battleLosses({ ...LOSS, ...p }, () => d.shift() ?? 0);
};

describe('H: the battle\'s losses', () => {
  it('the basic numbers: 26 and 16', () => {
    expect(losses({}, [0.5, 0.5, 0.5])).toEqual({ attLoss: 26, defLoss: 16 });
  });

  it('the roll is 20 + INT(10 × RND)', () => {
    expect(losses({}, [0, 0, 0]).attLoss).toBe(attackerBase(100, 20));
    expect(losses({}, [0.999, 0, 0]).attLoss).toBe(attackerBase(100, 29));
    expect(attackerBase(100, 29)).toBe(28);
  });

  it('the posture table', () => {
    const pct = (un12: number, un13: number) => losses({ un12, un13 }).attLoss;
    expect(pct(0, 0)).toBe(1);
    expect(pct(0, 1)).toBe(5);
    expect(pct(0, 2)).toBe(7);
    expect(pct(1, 0)).toBe(2);
    expect(pct(1, 1)).toBe(10);
    expect(pct(1, 2)).toBe(25);
    expect(pct(2, 0)).toBe(7);
    expect(pct(2, 1)).toBe(25);
    expect(pct(2, 2)).toBe(37);
  });

  it('winter halves; the event scale', () => {
    expect(losses({ winter: 1 }).attLoss).toBe(12);
    expect(losses({ eventScale: 12 }).attLoss).toBe(eventScaled(25, 12));
    expect(losses({ eventScale: 7 }).attLoss).toBe(eventScaled(25, 7));
  });

  it('the attacker\'s dragons add 30 + 15 × dragons to the size', () => {
    expect(losses({ att: T({ dragons: 2, troops: 100 }) }).attLoss).toBe(attackerBase(160, 25));
  });

  it('the size: the attacker\'s troops − (its troops − the defender\'s big) ÷ 3; attacker-losses both ways', () => {
    const p = { att: T({ troops: 100, big: 40 }), def: T({ big: 100, troops: 300 }) };
    expect(losses(p).attLoss).toBe(25);
    expect(losses({ ...p, attackerFix: true }).attLoss).toBe(attackerBase(80, 25));
    expect(losses({ ...p, attackerFix: true }).attLoss).toBe(20);
  });

  it('the defender\'s loss: INT(attLoss × odds ÷ 150) + 2 × its dragons; dragon-losses both ways', () => {
    expect(losses({ odds: 300 }).defLoss).toBe(50);
    const p = { att: T({ troops: 132, big: 132 }), def: T({ troops: 300, big: 132, dragons: 3 }), odds: 450 };
    expect(losses(p).attLoss).toBe(33);
    expect(losses(p).defLoss).toBe(105);
    expect(losses({ ...p, dragonFix: true }).defLoss).toBe(99);
    expect(losses({ ...p, odds: 446, dragonFix: true }).defLoss).toBe(104);
  });

  it('the defender destroyed at defTroops − 10 or more', () => {
    const p = { att: T({ troops: 100 }), def: T({ troops: 28, big: 20 }), odds: 150 };
    // size 100 − 80/3, attLoss 18, defLoss 18 ≥ 28 − 10: the attacker's 7 + 0.5 × 5.6.
    expect(losses(p, [0.5, 0.5])).toEqual({ attLoss: 9, defLoss: 28 });
    expect(losses({ ...p, def: T({ troops: 29, big: 20 }) }, [0.5, 0, 0])).toEqual({ attLoss: 18, defLoss: 18 });
    let n = 0;
    battleLosses({ ...LOSS, ...p }, () => (n++, 0.5));
    expect(n).toBe(2);
  });

  it('+ up to 10% each, the attacker\'s draw first', () => {
    expect(losses({ odds: 300 }, [0.5, 0.999, 0])).toEqual({ attLoss: 27, defLoss: 50 });
    expect(losses({ odds: 300 }, [0.5, 0, 0.999])).toEqual({ attLoss: 25, defLoss: 54 });
  });

  it('minimal losses (pct 1): each of the six tests', () => {
    const m = (p: Partial<LossInput>) => minimalCount({ ...LOSS, ...p });
    expect(m({})).toBe(0);
    // 1. the defender almost all dragons, with fear or retreating.
    expect(m({ def: T({ troops: 15, dragons: 6 }) })).toBe(1);
    expect(m({ def: T({ troops: 16, dragons: 6 }) })).toBe(0);
    expect(m({ def: T({ troops: 15, dragons: 6 }), un10: 1 })).toBe(0);
    expect(m({ def: T({ troops: 15, dragons: 6 }), un10: 1, un12: 0 })).toBe(1);
    expect(m({ def: T({ troops: 0, dragons: 0 }) })).toBe(0);
    // 2. the attacker likewise.
    expect(m({ att: T({ troops: 15, dragons: 6 }) })).toBe(1);
    expect(m({ att: T({ troops: 16, dragons: 6 }) })).toBe(0);
    expect(m({ att: T({ troops: 15, dragons: 6 }), un11: 1 })).toBe(0);
    expect(m({ att: T({ troops: 15, dragons: 6 }), un11: 1, un13: 0 })).toBe(1);
    // 3. the defender almost all fleets, no attacking fliers.
    expect(m({ def: T({ troops: 39, fleets: 20 }) })).toBe(1);
    expect(m({ def: T({ troops: 40, fleets: 20 }) })).toBe(0);
    expect(m({ def: T({ troops: 39, fleets: 20 }), att: T({ fliers: 1 }) })).toBe(0);
    // 4. the attacker likewise.
    expect(m({ att: T({ troops: 39, fleets: 20 }) })).toBe(1);
    expect(m({ att: T({ troops: 40, fleets: 20 }) })).toBe(0);
    expect(m({ att: T({ troops: 39, fleets: 20 }), def: T({ fliers: 1 }) })).toBe(0);
    // 5. the defender almost all fliers retreating from no fliers.
    expect(m({ def: T({ troops: 19, fliers: 10 }), un12: 0 })).toBe(1);
    expect(m({ def: T({ troops: 20, fliers: 10 }), un12: 0 })).toBe(0);
    expect(m({ def: T({ troops: 19, fliers: 10 }), un12: 1 })).toBe(0);
    expect(m({ def: T({ troops: 19, fliers: 10 }), un12: 0, att: T({ fliers: 1 }) })).toBe(0);
    // 6. the attacker likewise.
    expect(m({ att: T({ troops: 19, fliers: 10 }), un13: 0 })).toBe(1);
    expect(m({ att: T({ troops: 20, fliers: 10 }), un13: 0 })).toBe(0);
    expect(m({ att: T({ troops: 19, fliers: 10 }), un13: 1 })).toBe(0);
    expect(m({ att: T({ troops: 19, fliers: 10 }), un13: 0, def: T({ fliers: 1 }) })).toBe(0);
    // Counted: two at once.
    expect(m({ def: T({ troops: 15, dragons: 6, fliers: 6 }), un12: 0 })).toBe(2);
    expect(losses({ att: T({ troops: 15, big: 9, dragons: 6 }) })).toEqual({ attLoss: 0, defLoss: 0 });
  });

  it('through the module: winter (turn 10) and the event codes 7 and 8', () => {
    const w = go({ turn: 10, rnd: BASIC }, (st) => basic(st));
    const n = go({ turn: 11, rnd: BASIC }, (st) => basic(st));
    expect(attWord(w.state)).toBeLessThan(attWord(n.state));
    const e7 = go({ event: 7, rnd: [0.5, 0, 0, 0, 0, 0, 0, 0, 0] }, (st) => basic(st));
    const e8 = go({ event: 8, rnd: [0.5, 0, 0, 0, 0, 0, 0, 0, 0] }, (st) => basic(st));
    const e0 = go({ event: 0, rnd: [0.5, 0, 0, 0, 0, 0, 0, 0, 0] }, (st) => basic(st));
    const word0 = (al: number) => otherLoss(al, 5, 1);
    expect(attWord(e0.state)).toBe(word0(25));
    expect(attWord(e7.state)).toBe(word0(eventScaled(25, 12)));
    expect(attWord(e8.state)).toBe(word0(eventScaled(25, 7)));
    expect(attWord(w.state)).toBe(otherLoss(fac(10).divInto(12.5).mul(0.5).add(12).int().st(), 5, 1));
  });

  it('through the module: attacker-losses both ways', () => {
    const prep = (st: StateBlock) => {
      basic(st);
      unit(st, 2, { troops: 60, quality: 5, type: 3, owner: 0, slot: 1, at: [10, 10] });
      unit(st, 3, { troops: 50, quality: 5, type: 0, owner: 1, slot: 1, at: [11, 10] });
      lists(st, [1, 3], [0, 2]);
    };
    const r = [0.5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    const off = go({ rnd: r }, prep);
    const on = go({ rnd: r, fixes: { rules: false, 'attacker-losses': true } }, prep);
    // Off: 160 - (160 - 150) / 3; on: 160 - (160 - 100) / 3.
    expect(attWord(on.state)).toBeLessThan(attWord(off.state));
    const bugs = go({ rnd: r, fixes: { 'attacker-losses': true }, originalBugs: true }, prep);
    expect(attWord(bugs.state)).toBe(attWord(off.state));
  });

  it('through the module: dragon-losses both ways (the loss 99 or more)', () => {
    const prep = (st: StateBlock) => {
      unit(st, 0, { troops: 400, quality: 7, type: 0, owner: 0, slot: 0, at: [10, 10] });
      unit(st, 1, { troops: 300, quality: 3, type: 0, owner: 1, slot: 0, at: [11, 10] });
      unit(st, 2, { troops: 3, quality: 5, type: 5, owner: 1, slot: 1, at: [11, 10] });
      lists(st, [1, 2], [0]);
    };
    const r = [0.5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    const o = { rnd: r, defPosture: 2, attPosture: 2 };
    const odds = oddsOf(2800, sideStrength(fac(fac(10).divInto(11).mul(600).st() + 1).add(901).st(), 0));
    const b = defenderBase(eventScaled(postureScale(attackerBase(fac(3).divInto(100).subFrom(400).st(), 25), 0, 150), 10), odds);
    expect(b).toBeGreaterThanOrEqual(99);
    const off = go(o, prep);
    expect(defWord(off.state, 0)).toBe(otherLoss(unitShare(b + 6, 300, 303), 3, 1));
    const on = go({ ...o, fixes: { rules: false, 'dragon-losses': true } }, prep);
    expect(defWord(on.state, 0)).toBe(otherLoss(unitShare(b, 300, 303), 3, 1));
    const bugs = go({ ...o, fixes: { 'dragon-losses': true }, originalBugs: true }, prep);
    expect(defWord(bugs.state, 0)).toBe(defWord(off.state, 0));
  });
});

// ---- Spreading the losses ---------------------------------------------------------------------

describe('H: a unit\'s share', () => {
  /** Defender unit 2 (a troops of q3) and unit 3 (200 − a), attacker 200 q5: defLoss 55. */
  const pair = (st: StateBlock, a: number, f: UnitFields = {}) => {
    unit(st, 0, { troops: 200, quality: 5, type: 0, owner: 0, slot: 0, at: [10, 10] });
    unit(st, 2, { troops: a, quality: 3, type: 0, owner: 1, slot: 0, at: [11, 10], ...f });
    unit(st, 3, { troops: 200 - a, quality: 3, type: 0, owner: 1, slot: 1, at: [11, 10] });
    lists(st, [2, 3], [0]);
  };
  const Z = [0.5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

  it('INT(sideLoss × troops ÷ sideTroops), then the flat + 1 and the quality factor', () => {
    const su = go({ rnd: Z }, (st) => pair(st, 28));
    expect(defWord(su.state, 0)).toBe(8);
    expect(troopsOf(su.state, 2)).toBe(20);
    expect(defWord(su.state, 1)).toBe(INTs(55 * 172 / 200) + 1);
  });

  it('infantry is eliminated below 20 troops: the loss becomes its troops', () => {
    const su = go({ rnd: Z }, (st) => pair(st, 27));
    expect(defWord(su.state, 0)).toBe(27);
    expect(troopsOf(su.state, 2)).toBe(0);
    expect(su.state.peek(arr(7, 2))).toBe(255);
    expect(su.state.peek(SL + 0 + 180)).toBe(255);
    expect(posOf(su.state, 0, 1)).toEqual([255, 255]);
    expect(su.state.peek(arr(8, 2))).toBe(63);
    expect(su.state.peek(arr(1, 2))).toBe(45);
    expect(su.said).toContain('UNIT ELIMINATED!!');
  });

  it('3 × RND counts only against more than 100 enemy troops', () => {
    const a = go({ rnd: [0.5, 0, 0, 0.9, 0, 0, 0, 0, 0, 0, 0] }, (st) => pair(st, 100));
    // t = 1 + 2.7: INT(27 + 3.7) = 30.
    expect(defWord(a.state, 0)).toBe(30);
    const small = go({ rnd: [0.5, 0, 0, 0.9, 0, 0, 0, 0, 0, 0, 0] }, (st) => {
      pair(st, 100);
      st.poke(arr(0, 0), 100);
    });
    const al = attackerBase(fac(3).divInto(-100).subFrom(100).st(), 25);
    expect(defWord(small.state, 0)).toBe(otherLoss(unitShare(defenderBase(al, oddsOf(500, 602)), 100, 200), 3, 1));
  });

  it('armour (items 10–14): INT(1 + loss × f ÷ 10), f 8 for Whitestone, 7 for the Highlord (5 against dragons)', () => {
    const su = go({ rnd: Z }, (st) => pair(st, 100, { item: 14 }));
    const l = otherLoss(unitShare(55, 100, 200), 3, 1);
    expect(defWord(su.state, 0)).toBe(armourLoss(l, 8));
    expect(armourLoss(10, 8)).toBe(8);
    expect(armourLoss(10, 5)).toBe(6);
    const hl = go({ rnd: Z, attacker: 1 }, (st) => {
      unit(st, 0, { troops: 100, quality: 5, type: 0, owner: 1, slot: 0, at: [10, 10] });
      unit(st, 1, { troops: 100, quality: 5, type: 0, owner: 0, slot: 0, at: [11, 10], item: 13 });
      lists(st, [1], [0]);
    });
    expect(defWord(hl.state)).toBe(armourLoss(otherLoss(16, 5, 1), 7));
    const vsDragons = go({ rnd: Z, attacker: 1, dragons: [0, 1] }, (st) => {
      unit(st, 0, { troops: 100, quality: 5, type: 0, owner: 1, slot: 0, at: [10, 10] });
      unit(st, 4, { troops: 1, quality: 5, type: 5, owner: 1, slot: 1, at: [10, 10] });
      unit(st, 1, { troops: 300, quality: 5, type: 0, owner: 0, slot: 0, at: [11, 10], item: 13 });
      lists(st, [1], [0, 4]);
    });
    const p: LossInput = { ...LOSS, att: T({ troops: 101, big: 100, dragons: 1, fliers: 1 }), def: T({ troops: 300, big: 300 }), un11: 1, odds: oddsOf(fac(10).divInto(11).mul(200).st() + 500, 1501) };
    const { defLoss } = battleLosses(p, ((d) => () => d.shift() ?? 0)([0.5, 0, 0]));
    expect(defWord(vsDragons.state)).toBe(armourLoss(otherLoss(defLoss, 5, 1), 5));
    // Against dragons: Whitestone keeps 8, the Highlord 5 (the plain unit beside it shows the loss before armour).
    const wsDragons = go({ rnd: Z, dragons: [0, 1] }, (st) => {
      pair(st, 100, { item: 14 });
      unit(st, 4, { troops: 1, quality: 5, type: 5, owner: 0, slot: 1, at: [10, 10] });
      lists(st, [2, 3], [0, 4]);
    });
    expect(defWord(wsDragons.state, 0)).toBe(armourLoss(defWord(wsDragons.state, 1), 8));
    const nine = go({ rnd: Z }, (st) => pair(st, 100, { item: 9 }));
    // Item 9 is a lance, not armour: the holder doubles (601 + 301 against 1000), and no armour.
    expect(defWord(nine.state, 0)).toBe(otherLoss(unitShare(defenderBase(50, oddsOf(1000, 902)), 100, 200), 3, 1));
  });

  it('a side wiped out: every unit with a loss loses all its troops, with no retreat reduction', () => {
    const su = go({ rnd: [0.5, 0, 0, 0, 0, 0, 0, 0] }, (st) => {
      unit(st, 0, { troops: 500, quality: 7, type: 0, owner: 0, slot: 0, at: [10, 10] });
      unit(st, 1, { troops: 100, quality: 7, type: 0, owner: 1, slot: 0, at: [11, 10] });
      lists(st, [1], [0]);
    });
    expect(troopsOf(su.state, 1)).toBe(0);
    expect(defWord(su.state)).toBe(100);
    const r = go({ rnd: [0.5, 0, 0, 0, 0, 0, 0, 0], defPosture: 0 }, (st) => {
      unit(st, 0, { troops: 400, quality: 5, type: 0, owner: 0, slot: 0, at: [10, 10] });
      unit(st, 1, { troops: 20, quality: 3, type: 0, owner: 1, slot: 0, at: [11, 10] });
      lists(st, [1], [0]);
    });
    expect(fatigueOf(r.state, 1)).toBe(4);
  });

  it('a Draconian is eliminated below 20 troops', () => {
    const su = go({ rnd: Z }, (st) => pair(st, 27, { type: 8 }));
    expect(troopsOf(su.state, 2)).toBe(0);
  });

  it('a citadel takes no loss and no draw, and is not aged', () => {
    const su = go({ rnd: [0.5, 0, 0, 0, 0, 0, 0, 0.1, 0.5] }, (st) => {
      basic(st);
      unit(st, 2, { troops: 50, quality: 5, type: 6, owner: 1, slot: 1, at: [11, 10], fatigue: 3 });
      lists(st, [1, 2], [0]);
    });
    expect(defWord(su.state, 1)).toBe(0);
    expect(troopsOf(su.state, 2)).toBe(50);
    expect(fatigueOf(su.state, 2)).toBe(3);
    expect(wrote(su, arr(5, 2))).toEqual([]);
    expect(su.drawn).toHaveLength(9);
    expect(su.said).toEqual(['LOST ' + defWord(su.state, 0), 'LOST ' + attWord(su.state)]);
  });

  it('a unit with no troops: nothing at all', () => {
    const su = go({ rnd: BASIC }, (st) => {
      basic(st);
      unit(st, 2, { troops: 0, quality: 5, type: 0, owner: 1, slot: 1, at: [11, 10], fatigue: 3 });
      lists(st, [1, 2], [0]);
    });
    expect(su.drawn).toEqual(BASIC.map(A));
    expect(wrote(su, arr(5, 2))).toEqual([]);
    expect(wrote(su, arr(0, 2))).toEqual([]);
  });

  it('fatigue + 4, capped at 24; the retreat\'s + 2 (with its loss reduction) when the side retreats', () => {
    const su = go({ rnd: Z }, (st) => pair(st, 100, { fatigue: 22, ordinal: 3 }));
    expect(su.state.peek(arr(5, 2))).toBe(243);
    const r = go({ rnd: Z, defPosture: 0 }, (st) => pair(st, 100, { fatigue: 1 }));
    expect(fatigueOf(r.state, 2)).toBe(7);
    const { defLoss } = battleLosses({ ...LOSS, att: T({ troops: 200, big: 200 }), def: T({ troops: 200, big: 200, units: 2 }), un12: 0, odds: oddsOf(1000, 602) }, ((d) => () => d.shift() ?? 0)([0.5, 0, 0]));
    expect(defWord(r.state, 0)).toBe(retreatLoss(otherLoss(unitShare(defLoss, 100, 200), 3, 1), 3, 0));
    // Cavalry retreats better.
    const c = go({ rnd: Z, defPosture: 0 }, (st) => pair(st, 100, { type: 1 }));
    expect(fatigueOf(c.state, 2)).toBe(6);
    // The attacker retreating (UN+13 = 0).
    const a = go({ rnd: Z, attPosture: 0 }, (st) => pair(st, 100));
    expect(fatigueOf(a.state, 0)).toBe(6);
    expect(fatigueOf(a.state, 2)).toBe(4);
  });

  it('experience: RND × (98 + turn ÷ 6) above 94, quality below 7, infantry, cavalry, leaders, Draconians', () => {
    const up = (f: UnitFields, r = 0.99) => {
      const su = go({ rnd: [0.5, 0, 0, 0, r, 0, 0, 0, 0, 0, 0] }, (st) => pair(st, 100, f));
      return { q: qualityOf(su.state, 2), said: su.said };
    };
    expect(up({})).toEqual({ q: 4, said: expect.arrayContaining(["UNIT'S QUALITY INCREASED!!"]) as unknown });
    expect(up({ type: 1 }).q).toBe(4);
    expect(up({ type: 8 }).q).toBe(4);
    expect(up({ type: 3 }).q).toBe(3);
    expect(up({ type: 2 }).q).toBe(3);
    expect(up({ quality: 7 }).q).toBe(7);
    expect(up({ quality: 6 }).q).toBe(7);
    expect(up({}, 0.9).q).toBe(3);
    expect(up({}).said).not.toContain('UNIT ELIMINATED!!');
  });

  it('experience on a screen: the message is printed at row 22, column 1', () => {
    const su = go({ rnd: [0.5, 0, 0, 0, 0.99, 0, 0, 0, 0, 0, 0], screen: true }, (st) => pair(st, 100));
    const i = su.log.findIndex((c) => c[0] === 'print' && c[1] === "UNIT'S QUALITY INCREASED!!");
    expect(i).toBeGreaterThan(1);
    expect(su.log.slice(i - 2, i)).toEqual([['vtab', 22], ['htab', 1]]);
    expect(su.log[i + 1]).toEqual(['cr']);
  });

  it('experience: no message for a unit eliminated, though its quality is written back raised', () => {
    const su = go({ rnd: [0.5, 0, 0, 0, 0.99, 0, 0, 0, 0, 0, 0] }, (st) => pair(st, 27));
    expect(su.said).not.toContain("UNIT'S QUALITY INCREASED!!");
    expect(qualityOf(su.state, 2)).toBe(4);
  });
});

const INTs = (x: number) => Math.floor(x);

describe('H: dragons with an escort (never wiped out)', () => {
  /** k attacking dragon units (2 each) then infantry unit 0; the defender's infantry unit 1. */
  const escorted = (st: StateBlock, k: number, o: { inf?: number; def?: number; item?: number; defDragon?: number } = {}) => {
    unit(st, 0, { troops: o.inf ?? 200, quality: 5, type: 0, owner: 0, slot: 0, at: [10, 10] });
    const att: number[] = [];
    for (let i = 0; i < k; i++) {
      unit(st, 10 + i, { troops: 2, quality: 5, type: 5, owner: 0, slot: 1 + i, at: [10, 10] });
      att.push(10 + i);
    }
    unit(st, 1, { troops: o.def ?? 200, quality: 5, type: 0, owner: 1, slot: 0, at: [11, 10], item: o.item ?? 0 });
    const def = [1];
    if (o.defDragon) {
      unit(st, 2, { troops: o.defDragon, quality: 5, type: 5, owner: 1, slot: 1, at: [11, 10] });
      def.push(2);
    }
    lists(st, def, [...att, 0]);
  };
  /** The draws: roll, two +10%, the defender's two, then per dragon t, a, r (if any), experience. */
  const script = (rs: (number | null)[]) => [0.5, 0, 0, 0, 0, ...rs.flatMap((r) => (r === null ? [0, 0, 0] : [0, 0, r, 0]))];
  const dragons = (su: Setup, k: number) => range(0, k - 1).map((i) => troopsOf(su.state, 10 + i));

  it('the Attack order exposes them (UN+11 for the attacker): 100 × RND above 95 loses one', () => {
    const su = go({ rnd: script([0.99]), dragons: [0, 1] }, (st) => escorted(st, 1));
    expect(dragons(su, 1)).toEqual([1]);
    const fear = go({ rnd: script([0.99]), dragons: [1, 0] }, (st) => escorted(st, 1));
    expect(dragons(fear, 1)).toEqual([2]);
  });

  it('a wiped-out side\'s dragons are exposed, with Dragon Fear', () => {
    const su = go({ rnd: [0.5, 0, 0, 0, 0, 0, 0, 0.99, 0, 0, 0] }, (st) => {
      unit(st, 0, { troops: 20, quality: 5, type: 0, owner: 0, slot: 0, at: [10, 10] });
      unit(st, 10, { troops: 2, quality: 5, type: 5, owner: 0, slot: 1, at: [10, 10] });
      unit(st, 1, { troops: 300, quality: 7, type: 0, owner: 1, slot: 0, at: [11, 10] });
      lists(st, [1], [10, 0]);
    });
    expect(troopsOf(su.state, 10)).toBe(1);
  });

  it('the risk: 20 for enemy lances (lim 75), 15 more after more than 3 lost', () => {
    const at72 = go({ rnd: script([drawFor(72)]) }, (st) => escorted(st, 1, { item: 8 }));
    expect(dragons(at72, 1)).toEqual([2]);
    const at76 = go({ rnd: script([drawFor(76)]) }, (st) => escorted(st, 1, { item: 8 }));
    expect(dragons(at76, 1)).toEqual([1]);
    const three = go({ rnd: script([0.99, 0.99, 0.99, drawFor(70)]) }, (st) => escorted(st, 4, { item: 8 }));
    expect(dragons(three, 4)).toEqual([1, 1, 1, 2]);
    const four = go({ rnd: script([0.99, 0.99, 0.99, 0.99, drawFor(70)]) }, (st) => escorted(st, 5, { item: 8 }));
    expect(dragons(four, 5)).toEqual([1, 1, 1, 1, 1]);
  });

  it('the risk: 10 more for a side under 50 troops (50 is not under)', () => {
    const fifty = go({ rnd: script([drawFor(72)]) }, (st) => escorted(st, 1, { item: 8, inf: 48 }));
    expect(dragons(fifty, 1)).toEqual([2]);
    const under = go({ rnd: script([drawFor(72)]) }, (st) => escorted(st, 1, { item: 8, inf: 47 }));
    expect(dragons(under, 1)).toEqual([1]);
  });

  it('safe after a dragon is lost (no lances, no enemy dragons): no second roll', () => {
    const su = go({ rnd: script([0.99, null]), dragons: [0, 1] }, (st) => escorted(st, 2));
    expect(dragons(su, 2)).toEqual([1, 2]);
    expect(su.drawn).toHaveLength(5 + 4 + 3 + 2 + 2);
  });

  it('not safe with exactly 400 big attacking troops, nor against exactly 50 defenders', () => {
    const big = go({ rnd: script([0.99]), dragons: [0, 1] }, (st) => escorted(st, 1, { inf: 400, def: 300 }));
    expect(dragons(big, 1)).toEqual([1]);
    const over = go({ rnd: script([null]), dragons: [0, 1] }, (st) => escorted(st, 1, { inf: 401, def: 300 }));
    expect(over.drawn).toHaveLength(5 + 3 + 2 + 2);
    const fifty = go({ rnd: script([0.99]), dragons: [0, 1] }, (st) => escorted(st, 1, { inf: 30, def: 50 }));
    expect(dragons(fifty, 1)).toEqual([1]);
  });

  it('not safe against enemy dragons: the duel', () => {
    // The defender's dragon (2): t, a, r, experience after the infantry; then the attacker's a above 100 loses.
    const su = go({ rnd: [0.5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.99, 0, 0, 0, 0, 0, 0, 0], dragons: [0, 1] }, (st) => escorted(st, 1, { inf: 30, def: 40, defDragon: 2 }));
    expect(dragons(su, 1)).toEqual([1]);
  });

  it('after a dragon is lost and the defender destroyed: no second roll', () => {
    const su = go({ rnd: [0.5, 0, 0, 0, 0, 0, 0.99, 0, 0, 0, 0, 0, 0, 0, 0] }, (st) => escorted(st, 2, { def: 10, item: 8 }));
    expect(dragons(su, 2)).toEqual([1, 2]);
    // Roll, destroyed; the defender's two; dragon 1's four, dragon 2's three; the infantry's two; the retreat roll.
    expect(su.drawn).toHaveLength(2 + 2 + 4 + 3 + 2 + 1);
  });
});

describe('H: fleets', () => {
  it('griffons against fleets: the defender destroyed, n from the fliers, one draw', () => {
    const su = go({ rnd: [0.5, 0.5, 0.5, 0, 0, 0, 0], text: 1 }, (st) => {
      unit(st, 0, { troops: 240, quality: 5, type: 4, owner: 0, slot: 0, at: [10, 10] });
      unit(st, 1, { troops: 20, quality: 3, type: 2, owner: 1, slot: 0, at: [11, 10] });
      lists(st, [1], [0]);
    });
    // n = 240 ÷ 175, t3 = n, INT(2 × 0.5 + 1.37) = 2.
    expect(defWord(su.state)).toBe(2);
    expect(troopsOf(su.state, 1)).toBe(18);
    expect(su.drawn.slice(0, 5)).toEqual([0.5, 0.5, 0.5, 0, 0]);
    // The fleet retreats north-east, the first of the best squares.
    expect(posOf(su.state, 0, 1)).toEqual([12, 9]);
    expect(su.state.peek(UN + 18)).toBe(1);
  });

  it('dragons against fleets: n above 2 gets 3 + RND × (n − 2), capped by the orders', () => {
    const prep = (st: StateBlock) => {
      unit(st, 0, { troops: 9, quality: 5, type: 5, owner: 0, slot: 0, at: [10, 10] });
      unit(st, 1, { troops: 20, quality: 3, type: 2, owner: 1, slot: 0, at: [11, 10] });
      lists(st, [1], [0]);
    };
    const su = go({ rnd: [0.5, 0.5, 0.5, 0, 0, 0, 0, 0, 0], dragons: [0, 1] }, prep);
    const n = fac(2).subFrom(fleetN(9, 9)).mul(0.5).add(3).st();
    expect(defWord(su.state)).toBe(fac(0).mul(2).add(fac(20).divInto(20).mul(n).st()).int().st());
    expect(defWord(su.state)).toBe(3);
    // Destroyed: the roll, one draw; the fleet's two and experience; the dragon's t, a (safe), experience; the retreat roll.
    expect(su.drawn).toHaveLength(9);
    const n5 = fac(2).subFrom(fleetN(9, 9)).mul(0.5).add(3).st();
    // Cap 1 + 4 × 0 + 3 × 1 = 4: n stays 3.53.
    const light = go({ rnd: [0.5, 0.5, 0.5, 0.99], dragons: [0, 1], defPosture: 0, attPosture: 1 }, prep);
    expect(defWord(light.state)).toBe(fac(A(0.99)).mul(2).add(n5).int().st());
    expect(defWord(light.state)).toBe(5);
    // Cap with the attacker retreating: 1 + 4 × 1 = 5, halved 2.5 (not destroyed: two draws).
    const ret = go({ rnd: [0.5, 0.5, 0.5, 0.5, 0.99], dragons: [0, 1], defPosture: 1, attPosture: 0 }, prep);
    expect(defWord(ret.state)).toBe(fac(A(0.99)).mul(2).add(2.5).int().st());
    expect(defWord(ret.state)).toBe(4);
  });

  it('n exactly 2 draws nothing for it', () => {
    expect(fleetN(175, 3)).toBe(2);
    const su = go({ rnd: [0.5] }, (st) => {
      unit(st, 0, { troops: 172, quality: 5, type: 4, owner: 0, slot: 0, at: [10, 10] });
      unit(st, 2, { troops: 3, quality: 5, type: 5, owner: 0, slot: 1, at: [10, 10] });
      unit(st, 1, { troops: 20, quality: 3, type: 2, owner: 1, slot: 0, at: [11, 10] });
      lists(st, [1], [0, 2]);
    });
    // The roll, destroyed; the fleet's 2 × RND and experience; the griffons' two; the dragon's three (safe); the retreat roll.
    expect(su.drawn).toHaveLength(10);
  });

  // Step 4.1's "own + 1 if own is 0" is not tested: a fleet reaching it has troops above 0, and
  // those troops are in its own side's fleets total, which only grows; so own is never 0.
});

describe('H: leaders and wizards', () => {
  const lone = (st: StateBlock, f: UnitFields = {}) => {
    unit(st, 0, { troops: 100, quality: 5, type: 0, owner: 0, slot: 0, at: [10, 10] });
    unit(st, 1, { troops: 1, quality: 7, type: 7, owner: 1, slot: 0, at: [11, 10], ...f });
    lists(st, [1], [0]);
  };

  it('a lone leader: wiped out, lost when 100 × RND is not below its limit (87.5)', () => {
    const su = go({ rnd: [0.5, 0, 0, 0.875, 0, 0, 0, 0] }, (st) => {
      lone(st);
      st.poke(TU + 289 + 1, 23);
    });
    expect(troopsOf(su.state, 1)).toBe(0);
    expect(defWord(su.state)).toBe(1);
    expect(su.state.peek(TU + 289 + 1)).toBe(63);
    expect(su.said).toContain('UNIT ELIMINATED!!');
    expect(su.state.peek(arr(7, 1))).toBe(255);
    expect(leaderLimit(7, 1, 0, 7)).toBe(87.5);
  });

  it('a lone leader saved by its roll retreats (only leaders left)', () => {
    const su = go({ rnd: [0.5, 0, 0, 0.87, 0, 0, 0, 0] }, lone);
    expect(troopsOf(su.state, 1)).toBe(1);
    expect(defWord(su.state)).toBe(0);
    expect(su.state.peek(UN + 18)).toBe(1);
    expect(posOf(su.state, 0, 1)).toEqual([12, 9]);
  });

  it('after one leader of a side is lost the rest are spared (their roll still drawn)', () => {
    const su = go({ rnd: [0.5, 0, 0, 0.99, 0, 0, 0.99, 0, 0, 0, 0, 0] }, (st) => {
      lone(st);
      unit(st, 2, { troops: 1, quality: 7, type: 9, owner: 1, slot: 1, at: [11, 10] });
      lists(st, [1, 2], [0]);
    });
    expect(troopsOf(su.state, 1)).toBe(0);
    expect(troopsOf(su.state, 2)).toBe(1);
    expect(su.drawn).toHaveLength(11);
  });

  it('a leader with nowhere to go is destroyed in place, and then every leader is lost', () => {
    const su = go({ rnd: [0.5, 0, 0, 0.5, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, (st) => {
      unit(st, 0, { troops: 100, quality: 5, type: 0, owner: 0, slot: 0, at: [1, 0] });
      unit(st, 5, { troops: 100, quality: 5, type: 0, owner: 0, slot: 1, at: [1, 1] });
      unit(st, 6, { troops: 100, quality: 5, type: 0, owner: 0, slot: 2, at: [0, 1] });
      unit(st, 1, { troops: 1, quality: 7, type: 7, owner: 1, slot: 0, at: [0, 0] });
      lists(st, [1], [0]);
    });
    expect(troopsOf(su.state, 1)).toBe(0);
    // Its first loss 0 (saved), its second the whole unit.
    expect(defWord(su.state)).toBe(1);
    expect(su.drawn).toHaveLength(11);
    expect(su.state.peek(TU + 282)).toBe(0);
  });

  it('a leader saved does not count as lost: the next is not spared', () => {
    const su = go({ rnd: [0.5, 0, 0, 0.5, 0, 0, 0.99, 0, 0, 0, 0] }, (st) => {
      lone(st);
      unit(st, 2, { troops: 1, quality: 7, type: 9, owner: 1, slot: 1, at: [11, 10] });
      lists(st, [1, 2], [0]);
    });
    expect(troopsOf(su.state, 1)).toBe(1);
    expect(troopsOf(su.state, 2)).toBe(0);
  });

  it('a doomed leader is never spared, though one was lost before', () => {
    const su = go({ rnd: [0.5] }, (st) => {
      unit(st, 0, { troops: 100, quality: 5, type: 0, owner: 0, slot: 0, at: [1, 0] });
      unit(st, 5, { troops: 100, quality: 5, type: 0, owner: 0, slot: 1, at: [1, 1] });
      unit(st, 6, { troops: 100, quality: 5, type: 0, owner: 0, slot: 2, at: [0, 1] });
      unit(st, 1, { troops: 1, quality: 7, type: 7, owner: 1, slot: 0, at: [0, 0] });
      unit(st, 2, { troops: 1, quality: 7, type: 7, owner: 1, slot: 1, at: [0, 0] });
      lists(st, [1, 2], [0]);
    });
    // Both saved by their rolls, then both destroyed in place: the first lost (leadersLost 1), and the doomed second is not spared for it.
    expect(troopsOf(su.state, 1)).toBe(0);
    expect(troopsOf(su.state, 2)).toBe(0);
    expect(defWord(su.state, 1)).toBe(1);
  });

  it('the limit: 87 + type + quality ÷ 2 − 10 × wiped − 100 × doomed', () => {
    expect(leaderLimit(3, 0, 0, 9)).toBe(97.5);
    expect(leaderLimit(0, 0, 0, 7)).toBe(94);
    expect(leaderLimit(7, 1, 1, 7)).toBe(-12.5);
  });
});

describe('H: dragons\' losses', () => {
  const dragonBattle = (st: StateBlock, att: number, def: number, inf = 100) => {
    unit(st, 0, { troops: att, quality: 5, type: 5, owner: 0, slot: 0, at: [10, 10] });
    unit(st, 1, { troops: inf, quality: 5, type: 0, owner: 1, slot: 0, at: [11, 10] });
    if (def > 0) unit(st, 2, { troops: def, quality: 5, type: 5, owner: 1, slot: 1, at: [11, 10] });
    lists(st, def > 0 ? [1, 2] : [1], [0]);
  };

  it('attacking dragons are safe against a defender without dragons or lances under 50 troops: no second draw', () => {
    const su = go({ rnd: [0.5, 0, 0, 0, 0, 0.99, 0, 0, 0, 0], dragons: [0, 1] }, (st) => dragonBattle(st, 3, 0, 40));
    expect(troopsOf(su.state, 0)).toBe(3);
    // Defender: t, exp; attacker: t, a, exp; then the retreat rolls.
    expect(su.drawn.slice(0, 8)).toEqual([0.5, 0, 0, 0, 0, 0.99, 0, 0].map(A));
  });

  it('exposed (Attack order) and 100 × RND above 95 − risk: one dragon lost', () => {
    const su = go({ rnd: [0.5, 0, 0, 0, 0, 0, 0, 0.9, 0, 0, 0], dragons: [0, 1] }, (st) => dragonBattle(st, 3, 0));
    expect(troopsOf(su.state, 0)).toBe(2);
    expect(attWord(su.state)).toBe(1);
    const fear = go({ rnd: [0.5, 0, 0, 0, 0, 0, 0, 0.9, 0, 0, 0], dragons: [0, 0] }, (st) => dragonBattle(st, 3, 0));
    expect(troopsOf(fear.state, 0)).toBe(3);
    // 95 − 10 (side under 50 troops) = 85: 85 is not above.
    const edge = go({ rnd: [0.5, 0, 0, 0, 0, 0, 0, drawFor(85), 0, 0, 0], dragons: [0, 1] }, (st) => dragonBattle(st, 3, 0));
    expect(troopsOf(edge.state, 0)).toBe(3);
  });

  it('a computer side\'s risk × 2/3', () => {
    expect(dragonRisk(45, false)).toBe(45);
    expect(dragonRisk(45, true)).toBeCloseTo(30, 6);
    const su = go({ rnd: [0.5, 0, 0, 0, 0, 0, 0, drawFor(89), 0, 0, 0], dragons: [0, 1], computer: [1, 0] }, (st) => dragonBattle(st, 3, 0));
    // lim = 95 − 6.67 = 88.33: 89 is above.
    expect(troopsOf(su.state, 0)).toBe(2);
    const human = go({ rnd: [0.5, 0, 0, 0, 0, 0, 0, drawFor(89), 0, 0, 0], dragons: [0, 1] }, (st) => dragonBattle(st, 3, 0));
    expect(troopsOf(human.state, 0)).toBe(2);
    const h86 = go({ rnd: [0.5, 0, 0, 0, 0, 0, 0, drawFor(86), 0, 0, 0], dragons: [0, 1], computer: [1, 0] }, (st) => dragonBattle(st, 3, 0));
    expect(troopsOf(h86.state, 0)).toBe(3);
  });

  it('the duel: a dragon dies when 200 × RND is above 200 × own ÷ all', () => {
    expect(dragonShare(1, 1, 1)).toBe(100);
    const r = (a: number) => [0.5, 0, 0, 0, 0, 0, 0, a, 0, 0, 0, 0, 0, 0, 0, 0];
    // Defender's dragon (unit 2): t, a, r, exp after the infantry's t and exp.
    const even = go({ rnd: [0.5, 0, 0, 0, 0, 0, 0.5, 0, 0, 0, 0, 0, 0, 0], dragons: [0, 0] }, (st) => dragonBattle(st, 1, 1));
    expect(troopsOf(even.state, 2)).toBe(1);
    const lose = go({ rnd: [0.5, 0, 0, 0, 0, 0, 0.51, 0, 0, 0, 0, 0, 0, 0], dragons: [0, 0] }, (st) => dragonBattle(st, 1, 1));
    expect(troopsOf(lose.state, 2)).toBe(0);
    void r;
  });
});

// ---- Who retreats ------------------------------------------------------------------------------

describe('H: who retreats', () => {
  it('the defender\'s roll: defLoss above defTroops ÷ 9 and 100 × RND above 160 × defLoss ÷ defTroops; retreat fix reverses', () => {
    expect(defenderRetreats(16, 100, 26, false)).toBe(true);
    expect(defenderRetreats(16, 100, 25, false)).toBe(false);
    expect(defenderRetreats(16, 100, 25, true)).toBe(true);
    expect(defenderRetreats(16, 100, 26, true)).toBe(false);
    expect(defenderRetreats(2, 18, 99, false)).toBe(false);
    expect(defenderRetreats(3, 18, 99, false)).toBe(true);
    expect(defenderRetreats(2, 17, 99, false)).toBe(true);
    // r exactly on the share: neither above nor below.
    expect(defenderRetreats(16, 100, retreatShare(16, 100), true)).toBe(false);
    expect(defenderRetreats(16, 100, retreatShare(16, 100), false)).toBe(false);
  });

  it('the attacker\'s roll: above half its troops, or above a third with 100 × RND above 70', () => {
    expect(attackerRetreats(51, 100, 0)).toBe(true);
    expect(attackerRetreats(50, 100, 0)).toBe(false);
    expect(attackerRetreats(50, 100, 99)).toBe(true);
    expect(attackerRetreats(50, 101, 70)).toBe(false);
    expect(attackerRetreats(34, 100, 70.5)).toBe(true);
    expect(attackerRetreats(33, 99, 99)).toBe(false);
    expect(attackerRetreats(34, 100, 70)).toBe(false);
  });

  it('through the module, the retreat fix both ways', () => {
    // The basic battle: defLoss 16 of 100, share 25.6.
    const off = go({ rnd: [...BASIC.slice(0, 7), 0.3, 0.5] }, (st) => basic(st));
    expect(off.state.peek(UN + 18)).toBe(1);
    expect(off.drawn).toHaveLength(8);
    const on = go({ rnd: [...BASIC.slice(0, 7), 0.3, 0.5], fixes: { rules: false, retreat: true } }, (st) => basic(st));
    expect(on.state.peek(UN + 18)).toBe(0);
    expect(on.drawn).toHaveLength(9);
    const on2 = go({ rnd: [...BASIC.slice(0, 7), 0.2, 0.5], fixes: { rules: false, retreat: true } }, (st) => basic(st));
    expect(on2.state.peek(UN + 18)).toBe(1);
    const bugs = go({ rnd: [...BASIC.slice(0, 7), 0.2, 0.5], fixes: { retreat: true }, originalBugs: true }, (st) => basic(st));
    expect(bugs.state.peek(UN + 18)).toBe(0);
  });

  it('a fortified defender\'s square: no rolls unless destroyed', () => {
    const su = go({ rnd: BASIC }, (st) => {
      basic(st);
      setTerrain(st, 11, 10, 16);
    });
    expect(su.drawn).toHaveLength(7);
    expect(su.state.peek(UN + 18)).toBe(0);
    // 13 and 17 are not fortified.
    for (const t of [13, 17, 8, 19]) {
      const n = go({ rnd: BASIC }, (st) => {
        basic(st);
        setTerrain(st, 11, 10, t);
      });
      expect(n.drawn).toHaveLength(9);
    }
    for (const t of [9, 10, 11, 12, 14, 15, 18]) {
      const n = go({ rnd: BASIC }, (st) => {
        basic(st);
        setTerrain(st, 11, 10, t);
      });
      expect(n.drawn).toHaveLength(7);
    }
  });

  it('the defender\'s order RETREAT, and the attacker\'s', () => {
    const d = go({ rnd: BASIC, defPosture: 0 }, (st) => basic(st));
    expect(d.state.peek(UN + 18)).toBe(1);
    expect(d.drawn).toHaveLength(8);
    const a = go({ rnd: BASIC, attPosture: 0 }, (st) => basic(st));
    expect(a.state.peek(UN + 19)).toBe(1);
    expect(a.drawn).toHaveLength(7);
  });

  it('only leaders and wizards left (and the attacker not retreating): the defender retreats', () => {
    const su = go({ rnd: [0.5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, (st) => {
      basic(st);
      unit(st, 1, { troops: 1, quality: 5, type: 0, owner: 1, slot: 0, at: [11, 10] });
      unit(st, 2, { troops: 1, quality: 7, type: 9, owner: 1, slot: 1, at: [11, 10] });
      lists(st, [1, 2], [0]);
    });
    expect(su.state.peek(UN + 18)).toBe(1);
  });

  it('only leaders left counts with the attacker retreating? No: then only the attackers retreat', () => {
    const prep = (st: StateBlock, type: number) => {
      unit(st, 0, { troops: 30, quality: 5, type: 0, owner: 0, slot: 0, at: [10, 10] });
      unit(st, 1, { troops: 20, quality: 3, type: 0, owner: 1, slot: 0, at: [11, 10] });
      unit(st, 2, { troops: 1, quality: 3, type, owner: 1, slot: 1, at: [11, 10] });
      lists(st, [1, 2], [0]);
    };
    const su = go({ rnd: [0.5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], attPosture: 0 }, (st) => prep(st, 7));
    expect(troopsOf(su.state, 1)).toBe(0);
    expect(troopsOf(su.state, 2)).toBe(1);
    expect(su.state.peek(UN + 18)).toBe(0);
    expect(su.state.peek(UN + 19)).toBe(1);
    expect(posOf(su.state, 1, 1)).toEqual([11, 10]);
    // A wizard left alone retreats (not destroyed, its roll not reached).
    const w = go({ rnd: [0.5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, (st) => prep(st, 9));
    expect(troopsOf(w.state, 1)).toBe(0);
    expect(troopsOf(w.state, 2)).toBe(1);
    expect(w.state.peek(UN + 18)).toBe(1);
  });

  it('a fortified defender destroyed still rolls', () => {
    const su = go({ rnd: [0.5, 0, 0, 0, 0, 0, 0, 0] }, (st) => {
      unit(st, 0, { troops: 100, quality: 5, type: 0, owner: 0, slot: 0, at: [10, 10] });
      unit(st, 1, { troops: 1, quality: 7, type: 7, owner: 1, slot: 0, at: [11, 10] });
      lists(st, [1], [0]);
      setTerrain(st, 11, 10, 16);
    });
    // Roll, destroyed; the leader's three; the attacker's two; the defender's roll.
    expect(su.drawn).toHaveLength(8);
  });

  it('the attacker\'s losses through the module', () => {
    const su = go({ rnd: [0.5, 0, 0, 0, 0, 0, 0, 0, drawFor(71)], defPosture: 2 }, (st) => basic(st, { troops: 60 }));
    // attLoss INT(... 150%) above a third of 60.
    expect(su.state.peek(UN + 19)).toBe(1);
  });
});

// ---- The retreat squares ------------------------------------------------------------------------

describe('H: the retreat squares', () => {
  const retreat = (prep: (st: StateBlock) => void, f: UnitFields = {}, o: Opts = {}) =>
    go({ rnd: BASIC, defPosture: 0, ...o }, (st) => {
      basic(st, {}, f);
      prep(st);
    });

  it('the scores TU+282 … TU+289; the best (north-east) taken and struck off; the fort level cleared', () => {
    const su = retreat(() => {}, { fort: 3, race: 4 });
    expect(posOf(su.state, 0, 1)).toEqual([12, 9]);
    expect(range(TU + 282, TU + 289).map((a) => su.state.peek(a))).toEqual([101, 0, 102, 102, 101, 101, 0, 101]);
    expect(su.state.peek(arr(4, 1))).toBe(4);
    expect(wrote(su, TU + 283)).toEqual([102, 0]);
    expect(wrote(su, TU + 288)).toEqual([0]);
  });

  it('friends around a square raise its score', () => {
    const su = retreat((st) => unit(st, 7, { troops: 5, quality: 1, type: 0, owner: 1, slot: 3, at: [11, 12] }));
    // S (11, 11): 100 + 2 × 2 − 1 = 103; SE (12, 11): 100 + 2 × 2 = 104, the best.
    expect(su.state.peek(TU + 286)).toBe(103);
    expect(wrote(su, TU + 285)).toEqual([104, 0]);
    expect(posOf(su.state, 0, 1)).toEqual([12, 11]);
    const on = retreat((st) => unit(st, 7, { troops: 5, quality: 1, type: 0, owner: 1, slot: 3, at: [11, 11] }));
    // On S itself: + 5, and two friends.
    expect(wrote(on, TU + 286)).toEqual([108, 0]);
  });

  it('off the map scores 0', () => {
    const su = go({ rnd: BASIC, defPosture: 0 }, (st) => {
      unit(st, 0, { troops: 100, quality: 5, type: 0, owner: 0, slot: 0, at: [69, 1] });
      unit(st, 1, { troops: 100, quality: 5, type: 0, owner: 1, slot: 0, at: [69, 0] });
      lists(st, [1], [0]);
    });
    // SW and W score 101; SW, the first, is taken and struck off.
    expect(range(TU + 282, TU + 289).map((a) => su.state.peek(a))).toEqual([0, 0, 0, 0, 0, 0, 101, 0]);
    expect(wrote(su, TU + 287)).toEqual([101, 0]);
    expect(posOf(su.state, 0, 1)).toEqual([68, 1]);
  });

  const blocked = (t: number, f: UnitFields = {}) =>
    posOf(retreat((st) => setTerrain(st, 12, 9, t), f).state, 0, 1);
  const NE = [12, 9];
  const E = [12, 10];

  it('water: only fleets into 10–12, and fleets only into water', () => {
    for (const t of [10, 11, 12]) expect(blocked(t)).toEqual(E);
    expect(blocked(10, { type: 2 })).toEqual(NE);
    // A fleet needs a tile below 21 or terrain 7, 9–12 (tile 40 + t here).
    expect(blocked(0, { type: 2 })).toEqual(E);
    expect(blocked(9, { type: 2 })).toEqual(NE);
    expect(blocked(7, { type: 2 })).toEqual(NE);
    expect(blocked(13, { type: 2 })).toEqual(E);
    const tile = (code: number) => posOf(retreat((st) => setTile(st, 12, 9, code, 0), { type: 2 }).state, 0, 1);
    expect(tile(20)).toEqual(NE);
    expect(tile(21)).toEqual(E);
  });

  it('rivers for ground units unless a fleet is there; 19 and 20; marsh and desert', () => {
    expect(blocked(7)).toEqual(E);
    expect(blocked(7, { type: 3 })).toEqual(NE);
    const fleet = retreat((st) => {
      setTerrain(st, 12, 9, 7);
      unit(st, 8, { troops: 5, quality: 1, type: 2, owner: 1, slot: 4, at: [12, 9] });
    });
    expect(posOf(fleet.state, 0, 1)).toEqual(NE);
    expect(blocked(19)).toEqual(E);
    expect(blocked(19, { type: 3 })).toEqual(NE);
    expect(blocked(20, { type: 3 })).toEqual(E);
    expect(blocked(20, { type: 9 })).toEqual(NE);
    expect(blocked(18)).toEqual(NE);
  });

  it('mountains for ground units of mountain nations only', () => {
    expect(blocked(3)).toEqual(E);
    for (const nation of [0, 5, 6, 21, 24]) expect(blocked(3, { nation })).toEqual(NE);
    expect(blocked(3, { nation: 1 })).toEqual(E);
    expect(blocked(3, { type: 4 })).toEqual(NE);
  });

  it('tunnels and dwarven forts only from each other or a tunnel entrance; citadels never', () => {
    expect(blocked(15)).toEqual(E);
    expect(blocked(5)).toEqual(E);
    expect(blocked(6)).toEqual(NE);
    const from = (here: number, there: number, type = 0) =>
      posOf(retreat((st) => {
        setTerrain(st, 11, 10, here);
        setTerrain(st, 12, 9, there);
        for (const [x, y] of [[12, 10], [12, 11]]) setTerrain(st, x!, y!, there);
      }, { type }).state, 0, 1);
    expect(from(5, 15)).toEqual(NE);
    expect(from(15, 5)).toEqual(NE);
    expect(from(6, 15)).toEqual(NE);
    expect(from(5, 0)).not.toEqual(NE);
    expect(from(15, 0)).not.toEqual(NE);
    expect(from(15, 6)).toEqual(NE);
    expect(from(5, 6)).toEqual(NE);
    expect(blocked(6, { type: 6 })).toEqual(E);
  });

  it('stacking: more than 2 big units (3 in a port), more than 2 fliers, but not both; more than 9 units', () => {
    const stack = (types: number[], t = 0, f: UnitFields = {}) =>
      posOf(retreat((st) => {
        setTerrain(st, 12, 9, t);
        types.forEach((type, i) => unit(st, 20 + i, { troops: 5, quality: 1, type, owner: 1, slot: 10 + i, at: [12, 9] }));
      }, f).state, 0, 1);
    expect(stack([0])).toEqual(NE);
    expect(stack([0, 8])).toEqual(E);
    expect(stack([0, 1], 18)).toEqual(NE);
    expect(stack([0, 1], 9)).toEqual(NE);
    expect(stack([0, 1, 0], 9)).toEqual(E);
    expect(stack([3, 4], 0, { type: 5 })).toEqual(E);
    expect(stack([3, 4], 0)).toEqual(NE);
    expect(stack([0, 0, 3, 4], 0, { type: 3 })).toEqual(E);
    expect(stack([0, 0, 8, 3, 4], 0, { type: 3 })).toEqual(NE);
    expect(stack([7, 7, 7, 7, 7, 7, 7, 7, 7])).toEqual(NE);
    expect(stack([7, 7, 7, 7, 7, 7, 7, 7, 7, 7])).toEqual(E);
  });

  it('stacking skips u itself in the list of the destination (a constructed slot naming u)', () => {
    const su = retreat((st) => {
      unit(st, 20, { troops: 5, quality: 1, type: 0, owner: 1, slot: 10, at: [12, 9] });
      // Slot 11 of Whitestone at (12, 9) names unit 1, the retreating unit.
      st.poke(SL + 11 + 180, 1);
      st.poke(UD + 4 * (11 + 180), 12);
      st.poke(UD + 4 * (11 + 180) + 1, 9);
    });
    // Big units there: u and unit 20 (2, not above 2): it moves in.
    expect(posOf(su.state, 0, 1)).toEqual([12, 9]);
  });

  it('a neutral country (status 2) is closed but to a fleet on its coast (10)', () => {
    const neutral = (f: UnitFields = {}, t = 0, x = 11) =>
      retreat((st) => {
        st.poke(0xe42f + x + 1, 10);
        const base = 0xe23b + 10 + (x + 1 > 39 ? 255 : 0);
        st.poke(base, (7 << 5) | 0);
        st.poke(base + 1, (7 << 5) | 3);
        st.poke(TU + 607 + 3, 100);
        setTerrain(st, x + 1, 9, t);
      }, f);
    expect(posOf(neutral().state, 0, 1)).toEqual([11, 9]);
    expect(posOf(neutral({ type: 2 }, 10).state, 0, 1)).toEqual(NE);
    expect(posOf(neutral({ type: 2 }, 9).state, 0, 1)).toEqual([11, 9]);
  });

  it('a neutral country past column 39 reads 255 bytes further on', () => {
    const su = go({ rnd: BASIC, defPosture: 0 }, (st) => {
      unit(st, 0, { troops: 100, quality: 5, type: 0, owner: 0, slot: 0, at: [44, 10] });
      unit(st, 1, { troops: 100, quality: 5, type: 0, owner: 1, slot: 0, at: [45, 10] });
      lists(st, [1], [0]);
      st.poke(0xe42f + 46, 10);
      st.poke(0xe23b + 10 + 255, (7 << 5) | 0);
      st.poke(0xe23b + 10 + 256, (7 << 5) | 3);
      st.poke(0xe23b + 10, 31);
      st.poke(TU + 607 + 3, 149);
    });
    expect(posOf(su.state, 0, 1)).toEqual([45, 9]);
  });

  it('column 40 reads 255 bytes further on (39 is not past it)', () => {
    const su = go({ rnd: BASIC, defPosture: 0 }, (st) => {
      unit(st, 0, { troops: 100, quality: 5, type: 0, owner: 0, slot: 0, at: [38, 10] });
      unit(st, 1, { troops: 100, quality: 5, type: 0, owner: 1, slot: 0, at: [39, 10] });
      lists(st, [1], [0]);
      st.poke(0xe42f + 40, 10);
      st.poke(0xe23b + 10 + 255, (7 << 5) | 0);
      st.poke(0xe23b + 10 + 256, (7 << 5) | 3);
      st.poke(0xe23b + 10, 31);
      st.poke(TU + 607 + 3, 100);
    });
    expect(posOf(su.state, 0, 1)).toEqual([39, 9]);
  });

  it('the country runs: a row equal to the run\'s end is in the next run', () => {
    const su = go({ rnd: BASIC, defPosture: 0 }, (st) => {
      unit(st, 0, { troops: 100, quality: 5, type: 0, owner: 0, slot: 0, at: [10, 9] });
      unit(st, 1, { troops: 100, quality: 5, type: 0, owner: 1, slot: 0, at: [11, 9] });
      lists(st, [1], [0]);
      st.poke(0xe42f + 12, 10);
      st.poke(0xe23b + 10, (7 << 5) | 0);
      st.poke(0xe23b + 11, (7 << 5) | 3);
      st.poke(TU + 607 + 3, 100);
    });
    // (12, 8): 8 is not below the first run's 8, so country 3, closed; so is the rest of column 12.
    expect(posOf(su.state, 0, 1)).toEqual([11, 8]);
  });

  it('the country runs: lo 30 is 15 rows more (row 15 still inside it)', () => {
    const su = go({ rnd: BASIC, defPosture: 0 }, (st) => {
      unit(st, 0, { troops: 100, quality: 5, type: 0, owner: 0, slot: 0, at: [10, 16] });
      unit(st, 1, { troops: 100, quality: 5, type: 0, owner: 1, slot: 0, at: [11, 16] });
      lists(st, [1], [0]);
      st.poke(0xe42f + 12, 10);
      st.poke(0xe23b + 10, 30);
      st.poke(0xe23b + 11, (7 << 5) | 3);
      st.poke(TU + 607 + 3, 100);
    });
    expect(posOf(su.state, 0, 1)).toEqual([12, 15]);
  });

  it('the country runs: lo 30 adds 15 rows and is no country', () => {
    const su = retreat((st) => {
      st.poke(0xe42f + 12, 10);
      st.poke(0xe23b + 10, (0 << 5) | 30);
      st.poke(TU + 607 + 30, 100);
      st.poke(TU + 607 + 27, 100);
    });
    expect(posOf(su.state, 0, 1)).toEqual(NE);
  });

  it('nowhere to go: destroyed in place, a second loss of INT(troops ÷ 3) + 70 below 60 troops, added to its word', () => {
    const corner = (st: StateBlock, troops: number, open: boolean) => {
      unit(st, 0, { troops: 100, quality: 5, type: 0, owner: 0, slot: 0, at: [1, 0] });
      if (!open) unit(st, 5, { troops: 100, quality: 5, type: 0, owner: 0, slot: 1, at: [1, 1] });
      unit(st, 6, { troops: 100, quality: 5, type: 0, owner: 0, slot: 2, at: [0, 1] });
      unit(st, 1, { troops, quality: 5, type: 0, owner: 1, slot: 0, at: [0, 0] });
      lists(st, [1], [0]);
    };
    for (const troops of [100, 75, 62]) {
      // The same battle with a way out (south-east) gives the troops left after the first loss.
      const free = go({ rnd: [0.5], defPosture: 0 }, (st) => corner(st, troops, true));
      expect(posOf(free.state, 0, 1)).toEqual([1, 1]);
      const t1 = troopsOf(free.state, 1);
      const su = go({ rnd: [0.5], defPosture: 0 }, (st) => corner(st, troops, false));
      const second = Math.floor(t1 / 3) + 70 * (t1 < 60 ? 1 : 0);
      const wiped = second >= t1;
      let l = otherLoss(unitShare(second, t1, t1), 5, 1);
      if (wiped) l = t1;
      else l = retreatLoss(l, 5, 0);
      const left = t1 - l < 20 ? 0 : t1 - l;
      expect(troopsOf(su.state, 1)).toBe(left);
      expect(defWord(su.state)).toBe(troops - left);
      expect(range(TU + 282, TU + 289).map((a) => su.state.peek(a))).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    }
  });

  it('nowhere to go: 60 troops get no 70, 59 do', () => {
    // A lone leader with that many troops, saved by its roll, then surrounded.
    for (const [troops, left] of [[60, 60 - otherLoss(20, 7, 1)], [59, 0]] as const) {
      const su = go({ rnd: [0.5], defPosture: 0 }, (st) => {
        unit(st, 0, { troops: 100, quality: 5, type: 0, owner: 0, slot: 0, at: [1, 0] });
        unit(st, 5, { troops: 100, quality: 5, type: 0, owner: 0, slot: 1, at: [1, 1] });
        unit(st, 6, { troops: 100, quality: 5, type: 0, owner: 0, slot: 2, at: [0, 1] });
        unit(st, 1, { troops, quality: 7, type: 7, owner: 1, slot: 0, at: [0, 0] });
        lists(st, [1], [0]);
      });
      expect(troopsOf(su.state, 1)).toBe(left);
    }
  });

  it('an advancing unit with nowhere to go stays, unharmed', () => {
    const su = go({ rnd: [0.5, 0, 0, 0, 0, 0, 0, 0, 0, 0], defPosture: 0, advance: 1 }, (st) => {
      basic(st);
      setTerrain(st, 11, 10, 10);
    });
    expect(posOf(su.state, 0, 0)).toEqual([10, 10]);
    expect(troopsOf(su.state, 0)).toBe(100 - attWord(su.state));
    // Fortified (10): no retreat rolls; then the attack-again roll.
    expect(su.drawn).toHaveLength(8);
  });
});

// ---- The advance and attack again -------------------------------------------------------------

describe('H: the advance and attack again', () => {
  const adv = (o: Opts = {}, prep: (st: StateBlock) => void = () => {}, f: UnitFields = {}) =>
    go({ rnd: [0.5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], defPosture: 0, advance: 1, ...o }, (st) => {
      basic(st, f);
      prep(st);
    });

  it('the attackers move in, and attack again the square the defender went to', () => {
    const su = adv();
    expect(posOf(su.state, 0, 1)).toEqual([12, 9]);
    expect(posOf(su.state, 0, 0)).toEqual([11, 10]);
    expect(su.state.peek(arr(2, 0))).toBe(5);
    expect(su.state.peek(arr(8, 0))).toBe(12);
    expect(su.state.peek(arr(9, 0))).toBe(9);
    expect(su.state.peek(UN + 29)).toBe(1);
    expect(su.state.peek(UN + 5)).toBe(1);
    expect(su.said).toContain('ATTACKING FORCES MAY ATTACK AGAIN!!');
    expect(su.drawn).toHaveLength(9);
  });

  it('text 0: attack again without its message, UN+5 0', () => {
    const su = adv({ text: 0 });
    expect(su.state.peek(UN + 29)).toBe(1);
    expect(su.state.peek(UN + 5)).toBe(0);
    expect(su.said).toEqual([]);
  });

  it('no attack again when the roll is not below the chance (40)', () => {
    const su = adv({ rnd: [0.5, 0, 0, 0, 0, 0, 0, 0, drawFor(40)] });
    expect(posOf(su.state, 0, 0)).toEqual([11, 10]);
    expect(su.state.peek(arr(8, 0))).toBe(0);
    expect(su.state.peek(UN + 29)).toBe(0);
    expect(wrote(su, UN + 29)).toEqual([]);
    const yes = adv({ rnd: [0.5, 0, 0, 0, 0, 0, 0, 0, drawFor(39)] });
    expect(yes.state.peek(UN + 29)).toBe(1);
  });

  it('after an attack again (UN+29 above 0): no roll, UN+29 back to 0', () => {
    const su = adv({ un29: 1 });
    expect(posOf(su.state, 0, 0)).toEqual([11, 10]);
    expect(su.state.peek(UN + 29)).toBe(0);
    expect(su.drawn).toHaveLength(8);
  });

  it('no ADVANCE: UN+29 0, nobody moves in, no roll', () => {
    const su = adv({ advance: 0, un29: 1 });
    expect(posOf(su.state, 0, 0)).toEqual([10, 10]);
    expect(su.state.peek(UN + 29)).toBe(0);
    expect(su.drawn).toHaveLength(8);
  });

  it('no advance into mountains without ogres or dwarves, a river, marsh or desert: UN+29 left', () => {
    for (const t of [3, 7, 19, 20]) {
      const su = adv({ un29: 1 }, (st) => setTerrain(st, 11, 10, t));
      expect(posOf(su.state, 0, 0)).toEqual([10, 10]);
      expect(su.state.peek(UN + 29)).toBe(1);
      expect(wrote(su, UN + 29)).toEqual([]);
    }
    const ogres = adv({}, (st) => setTerrain(st, 11, 10, 3), { race: 9, nation: 0 });
    expect(posOf(ogres.state, 0, 0)).toEqual([11, 10]);
  });

  it('an attacker diagonally next to the target moves in diagonally', () => {
    const su = adv({}, () => {}, { at: [10, 11] });
    expect(posOf(su.state, 0, 0)).toEqual([11, 10]);
  });

  it('the chance: 20 × the attacker\'s order − 10 × the defender\'s (a defender that stood and was driven off: 30)', () => {
    const r = (d: number) => go({ rnd: [...BASIC.slice(0, 7), 0.3125, d / 100], advance: 1 }, (st) => basic(st));
    const yes = r(29.6875);
    expect(yes.state.peek(UN + 18)).toBe(1);
    expect(yes.state.peek(UN + 29)).toBe(1);
    expect(r(30.078125).state.peek(UN + 29)).toBe(0);
  });

  it('attack again takes the first enemy square, not a friendly one', () => {
    const su = adv({}, (st) => unit(st, 9, { troops: 50, quality: 5, type: 0, owner: 0, slot: 5, at: [11, 9] }));
    expect(posOf(su.state, 0, 1)).toEqual([12, 11]);
    expect(su.state.peek(arr(8, 0))).toBe(12);
    expect(su.state.peek(arr(9, 0))).toBe(11);
  });

  it('attack again looks from the attacking side TU+1, whatever the owner of the advancing unit', () => {
    // A constructed attacker whose owner is 1: it advances as slot 5 of Whitestone, also at (10, 10).
    const su = adv({}, (st) => {
      unit(st, 0, { troops: 100, quality: 5, type: 0, owner: 1, slot: 5, at: [10, 10] });
      st.poke(UD + 4 * 5, 10);
      st.poke(UD + 4 * 5 + 1, 10);
      st.poke(SL + 5, 0);
    });
    // The defender went north (Whitestone's slot 5 beside it as a friend): attack again targets (11, 9).
    expect(posOf(su.state, 0, 1)).toEqual([11, 9]);
    expect(su.state.peek(arr(8, 0))).toBe(11);
    expect(su.state.peek(arr(9, 0))).toBe(9);
  });

  it('an attacker in a fortified square stays; the roll is drawn all the same', () => {
    const su = adv({}, (st) => setTerrain(st, 10, 10, 16));
    expect(posOf(su.state, 0, 0)).toEqual([10, 10]);
    expect(su.drawn).toHaveLength(9);
    expect(su.state.peek(UN + 29)).toBe(0);
  });

  it('the chance: + 100 for a much bigger attacker, + 30 for the defender destroyed', () => {
    // The defender (9 troops) destroyed; another Whitestone stack next to its square.
    const prep = (st: StateBlock) => {
      unit(st, 1, { troops: 9, quality: 5, type: 0, owner: 1, slot: 0, at: [11, 10] });
      unit(st, 9, { troops: 50, quality: 5, type: 0, owner: 1, slot: 5, at: [12, 10] });
    };
    const big = adv({ rnd: [0.5, 0, 0, 0, 0, 0, 0, 0.99] }, prep);
    expect(big.drawn).toHaveLength(8);
    // Counterattack (2) against Light (1): 20 − 20 + 100 + 30 = 130; without the + 100 it would be 30.
    const counter = adv({ rnd: [0.5, 0, 0, 0, 0, 0, 0, 0.9], defPosture: 2, attPosture: 1 }, prep);
    expect(counter.state.peek(UN + 29)).toBe(1);
    expect(big.state.peek(UN + 29)).toBe(1);
    expect(big.state.peek(arr(8, 0))).toBe(12);
    expect(big.state.peek(arr(9, 0))).toBe(10);
    // 40 + 30 without the + 100 (the attacker not ten times bigger): 70 is not below.
    const small = adv({ rnd: [0.5, 0, 0, 0, 0, 0, 0, drawFor(70)] }, (st) => {
      prep(st);
      st.poke(arr(0, 0), 80);
    });
    expect(small.state.peek(UN + 29)).toBe(0);
    const small69 = adv({ rnd: [0.5, 0, 0, 0, 0, 0, 0, drawFor(69)] }, (st) => {
      prep(st);
      st.poke(arr(0, 0), 80);
    });
    expect(small69.state.peek(UN + 29)).toBe(1);
  });

  it('attack again on a screen: its message, drawn between two call 3549s (combat.md, Part 2, step 8)', () => {
    const su = adv({ screen: true });
    const i = su.log.findIndex((c) => c[0] === 'print' && c[1] === 'ATTACKING FORCES MAY ATTACK AGAIN!!');
    expect(i).toBeGreaterThan(2);
    expect(su.log[i - 4]).toEqual(['call', 3549]);
    expect(su.log[i - 3]).toEqual(['inverse']);
    expect(su.log.slice(i).find((c) => c[0] === 'call')).toEqual(['call', 3549]);
  });

  it('an attacker that is not next to the target, or has no square or slot, does not move in; one straight below does', () => {
    const second = (u: UnitFields) => (st: StateBlock) => {
      unit(st, 8, { troops: 50, quality: 5, type: 0, owner: 0, ...u });
      lists(st, [1], [0, 8]);
    };
    // Three squares away: m above 1.
    const far = adv({}, second({ slot: 3, at: [8, 10] }));
    expect(posOf(far.state, 3, 0)).toEqual([8, 10]);
    // No slot (array 7 is 255): skipped.
    const noSlot = adv({}, second({}));
    expect(noSlot.state.peek(arr(8, 8))).toBe(0);
    // A slot whose square is 255: skipped.
    const noSquare = adv({}, (st) => {
      second({ slot: 3, at: [10, 11] })(st);
      st.poke(UD + 4 * 3, 255);
    });
    expect(posOf(noSquare.state, 3, 0)[0]).toBe(255);
    // Straight below the target: moves north into its square (dx 0).
    const below = adv({}, second({ slot: 3, at: [11, 11] }));
    expect(posOf(below.state, 3, 0)).toEqual([11, 10]);
  });

  it('both sides retreat: the defender, then the attackers, and no attack again', () => {
    const su = go({ rnd: BASIC, defPosture: 0, attPosture: 0, advance: 1, un29: 1 }, (st) => basic(st));
    expect(posOf(su.state, 0, 1)).not.toEqual([11, 10]);
    expect(posOf(su.state, 0, 0)).not.toEqual([10, 10]);
    expect(su.state.peek(UN + 18)).toBe(1);
    expect(su.state.peek(UN + 19)).toBe(1);
    expect(su.state.peek(UN + 29)).toBe(0);
  });

  it('a destroyed defender with nobody near its square: the attackers move in, and there is no attack again', () => {
    const su = adv({ rnd: [0.5, 0, 0, 0, 0, 0, 0, 0, 0.5] }, (st) => unit(st, 1, { troops: 9, quality: 5, type: 0, owner: 1, slot: 0, at: [11, 10] }));
    expect(posOf(su.state, 0, 0)).toEqual([11, 10]);
    expect(su.state.peek(UN + 29)).toBe(0);
    expect(su.said).not.toContain('ATTACKING FORCES MAY ATTACK AGAIN!!');
  });

  it('a battle on the map\'s top edge: attack again skips the squares off the map', () => {
    const su = adv({ rnd: [0.5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, (st) => {
      unit(st, 0, { troops: 100, quality: 5, type: 0, owner: 0, slot: 0, at: [9, 0] });
      unit(st, 1, { troops: 100, quality: 5, type: 0, owner: 1, slot: 0, at: [10, 0] });
    });
    // The attackers move into the defenders' square and attack the retreated defender again.
    expect(posOf(su.state, 0, 0)).toEqual([10, 0]);
    expect(su.state.peek(UN + 29)).toBe(1);
    expect(su.state.peek(arr(9, 0))).toBe(posOf(su.state, 0, 1)[1]);
  });

  it('retreat and advance skip an attacker with no square, and eliminate one with no troops', () => {
    const second = (u: UnitFields, extra: (st: StateBlock) => void = () => {}) => (st: StateBlock) => {
      basic(st);
      unit(st, 8, { troops: 50, quality: 5, type: 0, owner: 0, slot: 3, at: [10, 11], ...u });
      extra(st);
      lists(st, [1], [0, 8]);
    };
    for (const o of [{ attPosture: 0 }, { advance: 1, defPosture: 0 }]) {
      const none = go({ rnd: BASIC, ...o }, second({}, (st) => st.poke(UD + 4 * 3, 255)));
      expect(posOf(none.state, 3, 0)[0]).toBe(255);
      const gone = go({ rnd: BASIC, ...o }, second({ troops: 0 }));
      expect(gone.state.peek(arr(7, 8))).toBe(255);
      expect(posOf(gone.state, 3, 0)[0]).toBe(255);
    }
  });

  it('a retreating attacker on fort terrain 14 to 18 retreats all the same', () => {
    const su = go({ rnd: BASIC, attPosture: 0 }, (st) => {
      basic(st);
      setTerrain(st, 10, 10, 16);
    });
    expect(posOf(su.state, 0, 0)).not.toEqual([10, 10]);
  });

  it('the attackers retreat: they move away and UN+29 is 0', () => {
    const su = go({ rnd: BASIC, attPosture: 0, un29: 1 }, (st) => basic(st));
    // SW, W and NW score 102, away from the defender: SW, the first.
    expect(posOf(su.state, 0, 0)).toEqual([9, 11]);
    expect(su.state.peek(UN + 29)).toBe(0);
  });
});

// ---- The losses screens -----------------------------------------------------------------------

describe('H: the losses screens', () => {
  it('the whole screen of the basic battle, call by call', () => {
    const su = go({ rnd: BASIC, screen: true }, (st) => basic(st));
    const name = (): Call[] => [
      ['poke', 0, 20], ['poke', 44, 83], ['poke', 45, 222], ['call', 3537],
      ['print', ' '], ['poke', 0, 30], ['poke', 44, 83], ['poke', 45, 222], ['call', 3537],
      ['print', ' '], ['print', 'INF'],
    ];
    const cursor = (x: number): Call[] => [['poke', 8, x], ['poke', 9, 10], ['call', 3492]];
    const pause: Call[] = [['mark', 0x8372], ['normal'], ['delay', 3500]];
    const lossLine = (n: number): Call[] => [['call', 3549], ['vtab', 21], ['htab', 1], ...name(), ['print', ' LOST '], ['num', n], ['cr']];
    const frame: Call[] = [['home'], ['call', 3528], ['boxAt', 0, 0, 39, 23]];
    const heading = (side: number): Call[] => [['vtab', 3], ['htab', 3], ['inverse'], ['poke', 0, side], ['poke', 44, 83], ['poke', 45, 222], ['call', 3537], ['print', ' COMBAT UNITS:'], ['cr'], ['normal']];
    const entry = (n: number): Call[] => [['vtab', 5], ['htab', 3], ...name(), ['print', ' '], ['print', 'LOST '], ['num', n], ['print', '  '], ['vtab', 22], ['htab', 3], ['print', 'PRESS <SPACE> TO CONTINUE'], ['cr']];
    const calls = su.log.filter((c) => c[0] !== 'map.cursor' && c[0] !== 'map.centre');
    expect(calls).toEqual([
      ['home'], ['call', 3528],
      ['home'], ['call', 3528], ['poke', 3225, 1], ['poke', 801, 0], ['poke', 798, 0], ['poke', 837, 255], ['poke', 843, 255],
      ['poke', 8, 11], ['poke', 9, 10], ['call', 3534], ...cursor(11), ...cursor(11),
      ...cursor(11), ...lossLine(13), ...pause,
      ...cursor(10), ...lossLine(21), ...pause,
      ...frame, ...heading(1), ...entry(13), ...frame, ...heading(0), ...entry(21), ...frame,
      ['mark', 0x8be2], ['home'], ['call', 3528],
    ]);
    expect(su.ev.filter((e) => e[0] === 'delay')).toHaveLength(2);
  });

  it('text 0: PLEASE WAIT A MOMENT, 792 and 793, no cursor, no pause, but the loss lines are not drawn', () => {
    const su = go({ rnd: BASIC, screen: true, text: 0 }, (st) => basic(st));
    expect(su.log.slice(0, 8)).toEqual([
      ['home'], ['call', 3528], ['vtab', 12], ['htab', 10], ['print', 'PLEASE WAIT A MOMENT'], ['cr'], ['poke', 792, 200], ['poke', 793, 200],
    ]);
    expect(su.log.slice(8)).toEqual([['mark', 0x8be2], ['home'], ['call', 3528]]);
  });

  it('a unit\'s name: nation, the champion\'s word for a leader, the ordinal and race words', () => {
    const su = go({ rnd: [0.5, 0, 0, 0.5, 0, 0, 0, 0], screen: true }, (st) => {
      basic(st, {}, { nation: 4, race: 11, ordinal: 2 });
      unit(st, 2, { troops: 1, quality: 7, type: 7, owner: 1, slot: 1, at: [11, 10], nation: 4, race: 25 });
      st.poke(TU + 165 + 2, 30);
      lists(st, [1, 2], [0]);
    });
    const i = su.log.findIndex((c) => c[0] === 'vtab' && c[1] === 5);
    expect(su.log.slice(i, i + 16)).toEqual([
      ['vtab', 5], ['htab', 3], ['poke', 0, 4], ['poke', 44, 0], ['poke', 45, 142], ['call', 3537], ['print', ' '],
      ['poke', 0, 22], ['poke', 44, 83], ['poke', 45, 222], ['call', 3537],
      ['print', ' '], ['poke', 0, 40], ['poke', 44, 83], ['poke', 45, 222], ['call', 3537],
    ]);
    const j = su.log.findIndex((c, k) => k > i && c[0] === 'vtab' && c[1] === 6);
    expect(su.log.slice(j, j + 14)).toEqual([
      ['vtab', 6], ['htab', 3], ['poke', 0, 4], ['poke', 44, 0], ['poke', 45, 142], ['call', 3537], ['print', ' '],
      ['poke', 0, 107], ['poke', 44, 83], ['poke', 45, 222], ['call', 3537], ['print', ' '], ['print', 'LEADER'], ['print', ' '],
    ]);
  });

  it('race 22 has no race word; a loss of 0 is NO LOSSES on the loss line', () => {
    const su = go({ rnd: [0.5, 0, 0, 0.5, 0, 0, 0, 0], screen: true }, (st) => {
      basic(st, {}, { race: 22 });
      unit(st, 2, { troops: 1, quality: 7, type: 7, owner: 1, slot: 1, at: [11, 10] });
      lists(st, [1, 2], [0]);
    });
    expect(su.log.some((c) => c[0] === 'poke' && c[1] === 0 && c[2] === 52)).toBe(false);
    expect(su.log.some((c) => c[0] === 'print' && c[1] === ' NO LOSSES')).toBe(true);
  });

  it('a carried unit with an empty slot (x 255) gets no cursor, in step 6 or step 1.7', () => {
    const prep = (st: StateBlock, order: number[]) => {
      basic(st);
      unit(st, 2, { troops: 40, quality: 3, type: 0, owner: 1, a7: 5 });
      lists(st, order, [0]);
    };
    const cursors = (su: Setup) => su.log.filter((c) => c[0] === 'call' && c[1] === 3492).length;
    const a = go({ rnd: [0.5], screen: true }, (st) => prep(st, [1, 2]));
    // Step 1.7's two, unit 1's, the attacker's: none for unit 2.
    expect(cursors(a)).toBe(4);
    expect(a.log.some((c) => c[0] === 'poke' && c[1] === 8 && c[2] === 255)).toBe(false);
    const b = go({ rnd: [0.5], screen: true }, (st) => prep(st, [2, 1]));
    expect(b.log.slice(2, 13)).toEqual([
      ['home'], ['call', 3528], ['poke', 3225, 1], ['poke', 801, 0], ['poke', 798, 0], ['poke', 837, 255], ['poke', 843, 255],
      ['poke', 8, 255], ['poke', 9, 255], ['call', 3534], ['call', 3549],
    ]);
    expect(cursors(b)).toBe(2);
  });

  it('a retreat on the screen: the scoring\'s work, then the move\'s pokes, movedUnit and work', () => {
    const su = go({ rnd: BASIC, defPosture: 0, screen: true }, (st) => basic(st));
    const i = su.log.findIndex((c) => c[0] === 'work');
    expect(su.log.slice(i, i + 9)).toEqual([
      ['work', 1800000], ['poke', 8, 11], ['poke', 9, 10], ['poke', 235, 0], ['poke', 804, 1], ['poke', 800, 1], ['poke', 799, 1],
      ['map.movedUnit', 11, 10], ['work', 310000],
    ]);
  });

  it('a leader\'s champion word: none at 101 or below, nor 104', () => {
    for (const [c, shown] of [[24, false], [25, true], [27, false]] as const) {
      const su = go({ rnd: [0.5, 0, 0, 0.5, 0, 0, 0, 0], screen: true }, (st) => {
        basic(st);
        unit(st, 2, { troops: 1, quality: 7, type: 7, owner: 1, slot: 1, at: [11, 10] });
        st.poke(TU + 165 + 2, c);
        lists(st, [1, 2], [0]);
      });
      expect(su.log.some((e) => e[0] === 'poke' && e[1] === 0 && e[2] === 77 + c)).toBe(shown);
    }
  });

  it('ELIM for an eliminated unit, NO LOSSES for none', () => {
    const su = go({ rnd: [0.5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], screen: true }, (st) => {
      unit(st, 0, { troops: 200, quality: 5, type: 0, owner: 0, slot: 0, at: [10, 10] });
      unit(st, 2, { troops: 27, quality: 3, type: 0, owner: 1, slot: 0, at: [11, 10] });
      unit(st, 3, { troops: 173, quality: 3, type: 0, owner: 1, slot: 1, at: [11, 10] });
      unit(st, 4, { troops: 5, quality: 3, type: 6, owner: 1, slot: 2, at: [11, 10] });
      lists(st, [2, 3, 4], [0]);
    });
    const i = su.log.findIndex((c) => c[0] === 'print' && c[1] === 'ELIM');
    expect(su.log.slice(i - 1, i + 2)).toEqual([['inverse'], ['print', 'ELIM'], ['normal']]);
    expect(su.log.some((c) => c[0] === 'print' && c[1] === 'NO LOSSES')).toBe(true);
    const e = su.log.findIndex((c) => c[0] === 'print' && c[1] === 'UNIT ELIMINATED!!');
    expect(su.log.slice(e - 3, e + 2)).toEqual([['vtab', 23], ['htab', 1], ['inverse'], ['print', 'UNIT ELIMINATED!!'], ['cr']]);
  });

  it('more than 16 units: two screens, the second from row 5 again, with the heading again', () => {
    const su = go({ rnd: [0.5], screen: true }, (st) => {
      unit(st, 0, { troops: 100, quality: 5, type: 0, owner: 0, slot: 0, at: [10, 10] });
      const def: number[] = [];
      for (let i = 0; i < 17; i++) {
        unit(st, 10 + i, { troops: 100, quality: 3, type: 0, owner: 1, slot: i, at: [11, 10] });
        def.push(10 + i);
      }
      lists(st, def, [0]);
    });
    expect(su.r.waits).toHaveLength(3);
    const rows = su.log.filter((c) => c[0] === 'vtab' && (c[1] as number) >= 5 && (c[1] as number) <= 20).map((c) => c[1]);
    expect(rows.slice(-18)).toEqual([...range(5, 20), 5, 5]);
    expect(su.log.filter((c) => c[0] === 'print' && c[1] === ' COMBAT UNITS:')).toHaveLength(3);
  });

  it('with a count of 0 the one pass shows entry 0 and waits for nothing', () => {
    const su = go({ rnd: BASIC }, (st) => {
      basic(st);
      st.poke(UN + 17, 0);
    });
    expect(su.r.waits).toHaveLength(1);
    expect(su.r.next).toBe(6);
  });
});

// ---- Eliminations and carried units -----------------------------------------------------------

describe('H: eliminations', () => {
  it('removes the unit from the map and draws its old square', () => {
    const su = go({ rnd: [0.5, 0, 0, 0.875, 0, 0, 0, 0], screen: true }, (st) => {
      unit(st, 0, { troops: 100, quality: 5, type: 0, owner: 0, slot: 0, at: [10, 10] });
      unit(st, 1, { troops: 1, quality: 7, type: 7, owner: 1, slot: 4, at: [11, 10] });
      lists(st, [1], [0]);
    });
    const i = su.log.findIndex((c) => c[0] === 'map.changedSquare');
    expect(su.log.slice(i - 4, i + 1)).toEqual([['poke', 235, 4], ['poke', 8, 11], ['poke', 9, 10], ['poke', 251, 1], ['map.changedSquare', 11, 10]]);
    expect(su.state.peek(MAP + 70 * 10 + 11) & 0x80).toBe(0);
  });

  it('a carried unit eliminated: its transport\'s carrying bit cleared, and the transport\'s nation in its array 3', () => {
    const su = go({ rnd: [0.5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, (st) => {
      unit(st, 0, { troops: 200, quality: 5, type: 0, owner: 0, slot: 0, at: [10, 10] });
      unit(st, 2, { troops: 180, quality: 3, type: 0, owner: 1, slot: 0, at: [11, 10] });
      unit(st, 3, { troops: 5, quality: 3, type: 2, owner: 1, slot: 1, at: [11, 10], carrying: 1, nation: 9, patrol: 2 });
      unit(st, 4, { troops: 15, quality: 3, type: 0, owner: 1, a7: 7, carrying: 1, nation: 3, a8: 3 });
      st.poke(NA + 560, 4);
      lists(st, [2, 3, 4], [0]);
    });
    expect(troopsOf(su.state, 4)).toBe(0);
    expect(su.state.peek(arr(3, 3))).toBe(9 + 64);
    expect(su.state.peek(arr(3, 4))).toBe(9 + 64);
    // Off the map: no removal, and its array 7 is left.
    expect(su.state.peek(arr(7, 4))).toBe(7);
    expect(su.state.peek(arr(8, 4))).toBe(63);
  });
});

// ---- Text 0: the battle display's bytes -------------------------------------------------------

describe('H: what H leaves for I', () => {
  const CODES = 'AABBCCDDEEFFGHAABBIJAAAAAAOOKLPQMNAAKLRRAA';

  it('UN+3, UN+4, UN+2, the battle terrain in UN and the map\'s number in UN+1, the positions cleared', () => {
    const su = go({ text: 0, rnd: [0.5, ...BASIC] }, (st) => basic(st, {}, { item: 1 }));
    expect(su.state.peek(UN + 3)).toBe(11);
    expect(su.state.peek(UN + 4)).toBe(10);
    expect(su.state.peek(UN + 2)).toBe(4);
    for (let a = UD + 1360; a <= UD + 1599; a++) expect(su.state.peek(a)).toBe(255);
    const order = su.writes.map(([a]) => a).filter((a) => a === UN + 3 || a === UN + 4 || a === UN + 2 || a === UN || a === UN + 1);
    expect(order.slice(-5)).toEqual([UN + 3, UN + 4, UN + 2, UN, UN + 1]);
  });

  it('the code table by terrain and side', () => {
    for (const side of [0, 1]) {
      for (let t = 0; t <= 20; t++) {
        const su = go({ text: 0, attacker: side, rnd: BASIC }, (st) => {
          unit(st, 0, { troops: 100, quality: 5, type: 0, owner: side, slot: 0, at: [10, 10] });
          unit(st, 1, { troops: 100, quality: 5, type: 0, owner: 1 - side, slot: 0, at: [11, 10] });
          lists(st, [1], [0]);
          setTerrain(st, 11, 10, t);
        });
        expect(su.state.peek(UN)).toBe(t);
        expect(su.state.peek(UN + 1)).toBe(CODES.charCodeAt(side + 2 * t) - 65);
      }
    }
  });

  it('a tunnel entrance attacked from a tunnel or dwarven fort is a tunnel', () => {
    for (const [from, t] of [[5, 5], [15, 5], [0, 6]]) {
      const su = go({ text: 0, rnd: BASIC }, (st) => {
        basic(st);
        setTerrain(st, 11, 10, 6);
        setTerrain(st, 10, 10, from!);
      });
      expect(su.state.peek(UN)).toBe(t);
    }
  });

  it('UN+18 and UN+19 hold who retreated', () => {
    const su = go({ rnd: BASIC, defPosture: 0 }, (st) => basic(st));
    expect(su.state.peek(UN + 18)).toBe(1);
    expect(su.state.peek(UN + 19)).toBe(0);
  });
});

// ---- FAC cases -------------------------------------------------------------------------------

describe('H: FAC cases', () => {
  it('the table of combat.md', () => {
    expect(sideStrength(5, 20)).toBe(5);
    expect(oddsOf(6, 5)).toBe(119);
    expect(str({ troops: 1, quality: 1, fatigue: 1 })).toBe(0.9599999999627471);
    expect(str({ role: 0, troops: 100, quality: 1, fort: 1 })).toBe(101.30000001192093);
    expect(attackerBase(10, 20)).toBe(1);
    expect(eventScaled(10, 7)).toBe(6);
    expect(defenderBase(3, 100)).toBe(1);
    expect(unitShare(3, 2, 6)).toBe(0);
    expect(fleetN(0, 1)).toBe(0.33333333337213844);
    expect(armourLoss(10, 7)).toBe(7);
    expect(retreatLoss(10, 0, 0)).toBe(11);
    expect(retreatLoss(17, 5, 1)).toBe(10);
    expect(retreatLoss(17, 5, 0)).toBe(18);
    expect(experienceValue(4112668175 / 2 ** 32, 1)).toBe(94);
    expect(dragonRisk(20, true)).toBe(13.33333333209157);
    expect(dragonLimit(13.33333333209157)).toBe(81.66666665673256);
    expect(fac(1374389535 / 2 ** 32).mul(100).st()).toBe(32);
    expect(retreatShare(2, 10)).toBe(32);
    expect(defenderRetreats(2, 10, 32, false)).toBe(false);
  });

  it('experience through the module at turn 1: v 94 is not above 94', () => {
    const su = go({ turn: 1, rnd: [0.5, 0, 0, 0, 4112668175 / 2 ** 32, 0, 0, 0, 0] }, (st) => basic(st));
    expect(qualityOf(su.state, 1)).toBe(5);
    const above = go({ turn: 1, rnd: [0.5, 0, 0, 0, 4112668176 / 2 ** 32, 0, 0, 0, 0] }, (st) => basic(st));
    expect(qualityOf(above.state, 1)).toBe(6);
  });

  it('the posture scale, the other loss and the dragons\' share', () => {
    expect(postureScale(25, 0, 30)).toBe(fac(0).mul(100).add(100).divInto(30).mul(25).st());
    expect(otherLoss(16, 5, 1)).toBe(13);
    expect(dragonShare(1, 1, 2)).toBe(fac(2).add(1).divInto(1).mul(200).st());
  });
});
