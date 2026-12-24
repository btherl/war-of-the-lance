// Module J, the sea battles, checked against docs/rules/naval.md: registration, the DATA and the
// throw without files; the start; the Maelstrom (the roll's three outcomes, the cargo with
// `maelstrom-cargo` both ways, the drift, ENTER MAELSTROM? and who is asked); interception
// (adjacent fleets, patrols sailing up, `patrol-hemmed` both ways, one battle a square, the stray
// read both ways); a battle's rounds (the strengths, the odds with `sea-odds` both ways, the hits
// with `sea-hits` both ways, the losses, cargo and leaders aboard); withdrawal, pursuit and fog;
// the fleets sent back and the retreat; the losses lists with 16, 17 and 33 units; the menus'
// arrow quirk; each wait's side; the FAC cases; headless against a screen; what J leaves; and
// comparison mode's streams.

import { describe, expect, it } from 'vitest';
import type { FileSource, KeyWait, MapTablesApi, ScreenApi } from '../../engine/api';
import { fac } from '../../engine/applesoft/fac';
import { Module } from '../../engine/rules/context';
import { COUNTRY_DATA, MAP, MG, NA, SL, StateBlock, TU, UD, UN } from '../../engine/state/block';
import { NEW_MODULES } from '../index';
import { runModule, testContext } from '../testing/context';
import {
  addStrength, cargoLoss, exceedsSixFifths, hitPercent, keptShips, oddsRatio, scaledHits, seaBattles, sixFifths,
  strengthBaseOf, strengthOf, timesRnd, twoThirds, withdrawLimit,
} from './naval';

type Call = unknown[];

// ---- J's file: the DATA in the compiled layout ----------------------------------------------

const LABELS = ['CONTINUE BATTLE', 'WITHDRAW', 'PURSUE ENEMY', 'END BATTLE', 'COMBAT', 'MOVE'];

function jFile(labels = LABELS): Uint8Array {
  const text = [...labels, ''].join(',');
  const f = new Uint8Array(0x40 + text.length + 1 + 16);
  const ptr = 0x4000 + 0x40;
  f[0x15] = ptr & 0xff;
  f[0x16] = ptr >> 8;
  for (let i = 0; i < text.length; i++) f[0x40 + i] = text.charCodeAt(i) | 0x80;
  return f;
}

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
  // Lines' steps by slope (cos and sin of the slope, in 256ths: dx 3, dy 1 gives 243 and 82, as
  // the game's), so the search reaches squares off the straight lines.
  stepMajor: Uint8Array.from({ length: 129 }, (_, i) => Math.min(255, Math.round(256 * Math.cos(Math.atan(i / 128))))),
  stepMinor: Uint8Array.from({ length: 129 }, (_, i) => Math.min(255, Math.round(256 * Math.sin(Math.atan(i / 128))))),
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
  patrol?: number;
  nation?: number;
  race?: number;
  fatigue?: number;
  ordinal?: number;
  type?: number;
  owner?: number;
  slot?: number;
  at?: [number, number];
  /** U8 and U9 (for a unit aboard, U8 is its fleet). */
  a8?: number;
  a9?: number;
}

function unit(st: StateBlock, u: number, f: UnitFields): void {
  const troops = f.troops ?? 0;
  st.poke(arr(0, u), troops % 256);
  st.poke(arr(1, u), (f.item ?? 0) + 15 * (f.quality ?? 0) + 128 * Math.floor(troops / 256));
  st.poke(arr(2, u), (f.op ?? 0) + 64 * (f.moved ?? 0) + 128 * (f.onPatrol ?? 0));
  st.poke(arr(3, u), (f.nation ?? 5) + 32 * (f.patrol ?? 0) + 128 * (f.carrying ?? 0));
  st.poke(arr(4, u), f.race ?? 0);
  st.poke(arr(5, u), 10 * (f.fatigue ?? 0) + (f.ordinal ?? 0));
  st.poke(arr(6, u), 3 * (f.type ?? 0) + (f.owner ?? 0));
  st.poke(arr(7, u), f.slot ?? 255);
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

/** A fleet of side `side` in slot `slot` at `at`. */
const fleet = (st: StateBlock, u: number, side: number, slot: number, at: [number, number], ships: number, f: UnitFields = {}) =>
  unit(st, u, { troops: ships, quality: 2, op: 30, type: 2, owner: side, slot, at, ...f });

/** A unit aboard fleet `w`. */
const aboard = (st: StateBlock, u: number, side: number, w: number, troops: number, f: UnitFields = {}) => {
  unit(st, u, { troops, type: 0, owner: side, carrying: 1, a8: w, ...f });
  st.poke(arr(3, w), st.peek(arr(3, w)) | 128);
};

const setTile = (st: StateBlock, x: number, y: number, code: number) =>
  st.poke(MAP + 70 * y + x, code | (st.peek(MAP + 70 * y + x) & 0x80));

/** Terrain t at (x, y): a tile code of its own, 21 + t, whose terrain byte is t (not water by tile). */
function setTerrain(st: StateBlock, x: number, y: number, t: number): void {
  setTile(st, x, y, 21 + t);
  st.poke(TU + 94 + 21 + t, t);
}
const MAELSTROM = (st: StateBlock, x: number, y: number) => setTerrain(st, x, y, 12);
const LAND = (st: StateBlock, x: number, y: number) => setTerrain(st, x, y, 1);
const slotSquare = (st: StateBlock, side: number, slot: number) =>
  [st.peek(UD + 4 * (slot + 180 * side)), st.peek(UD + 4 * (slot + 180 * side) + 1)];
const ships = (st: StateBlock, u: number) => st.peek(arr(0, u)) + 256 * Math.floor(st.peek(arr(1, u)) / 128);
const entry = (st: StateBlock, li: number, e: number) => {
  const a = NA + 230 + 120 * li + 3 * e;
  return [st.peek(a), 256 * st.peek(a + 1) + st.peek(a + 2)];
};

// ---- Setting up a start of J ----------------------------------------------------------------

interface Opts {
  m?: number;
  computer?: [number, number];
  screen?: boolean;
  rnd?: number[];
  noFiles?: boolean;
  originalBugs?: boolean;
  fixes?: Record<string, boolean>;
  keyed?: boolean;
  strayRead?: (a: number) => number;
  usrRead?: (a: number) => number;
  delay?: number;
}

function blankState(o: Opts = {}): StateBlock {
  const st = new StateBlock();
  st.poke(TU, 8);
  st.poke(TU + 1, o.m ?? 0);
  st.poke(UN + 20, o.computer?.[0] ?? 0);
  st.poke(UN + 21, o.computer?.[1] ?? 0);
  st.poke(UN + 30, o.delay ?? 3);
  st.poke(UN + 29, 7);
  st.poke(TU + 332, 5);
  st.poke(TU + 333, 5);
  for (let i = 0; i < 340; i++) st.poke(SL + i, 255);
  for (let s = 0; s < 340; s++) {
    st.poke(UD + 4 * s, 255);
    st.poke(UD + 4 * s + 1, 255);
  }
  for (let u = 0; u <= 254; u++) {
    st.poke(arr(7, u), 255);
    st.poke(arr(6, u), 3); // type 1, not a fleet
  }
  for (let d = 1; d <= 8; d++) {
    st.poke(TU + 687 + d, DX[d - 1]! + 1);
    st.poke(TU + 695 + d, DY[d - 1]! + 1);
  }
  // Directions 9, 10 and 11: (−1, 3), (−1, 2), (0, 1) (their x bytes are directions 1–3's y bytes).
  st.poke(TU + 704, 4);
  st.poke(TU + 705, 3);
  st.poke(TU + 706, 2);
  // Direction −14: (1, 1).
  st.poke(TU + 673, 2);
  st.poke(TU + 681, 2);
  for (let c = 0; c < 128; c++) st.poke(TU + 94 + c, 1);
  // The country lookup: every column's first run is a code of 31 (country 27, base 31, k 1).
  st.poke(COUNTRY_DATA, 31);
  st.poke(COUNTRY_DATA + 255, 31);
  return st;
}

/** The screen, every call logged. */
function logged(screen: ScreenApi, log: Call[]): ScreenApi {
  const map = new Proxy(screen.map, {
    get(target, prop) {
      const v = Reflect.get(target, prop, target) as unknown;
      if (typeof v === 'function' && typeof prop === 'string') {
        return (...args: unknown[]) => {
          log.push(['map.' + prop, ...args]);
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

/** Never-ending loops fail instead of passing: draws and reads are limited. */
const MAX_DRAWS = 20000;
const MAX_PEEKS = 3_000_000;

function setup(o: Opts = {}, prep?: (st: StateBlock) => void) {
  const state = blankState(o);
  prep?.(state);
  const log: Call[] = [];
  const ev: Call[] = [];
  const { ctx, draws } = testContext({
    state,
    screen: o.screen ?? false,
    seed: 7,
    // The rules fixes off unless a test asks (the hand-worked battles follow the original).
    fixes: { rules: false, ...o.fixes },
    ...(o.originalBugs ? { originalBugs: true } : {}),
    ...(o.strayRead ? { strayRead: o.strayRead } : {}),
    ...(o.usrRead ? { usrRead: o.usrRead } : {}),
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
      if (name !== 'J') throw new Error(`no ${name}`);
      return jFile();
    }) as FileSource;
  }
  const said: string[] = [];
  ctx.say = (t) => {
    said.push(t);
    ev.push(['say', t]);
  };
  if (o.keyed) ctx.rndKey = (...k) => ev.push(['rndKey', ...k]);
  const script = (o.rnd ?? []).map((v) => (Number.isInteger(v * 2 ** 40) ? v : Math.floor(v * 2 ** 32) / 2 ** 32));
  const baseRnd = ctx.rnd;
  ctx.rnd = () => {
    if (draws() > MAX_DRAWS) throw new Error('too many draws: a loop that never ends');
    const r = baseRnd();
    const v = script.length ? script.shift()! : r;
    ev.push(['rnd', v]);
    return v;
  };
  const writes: [number, number][] = [];
  const poke = state.poke.bind(state);
  state.poke = (a: number, v: number) => {
    writes.push([a, v]);
    poke(a, v);
  };
  let peeks = 0;
  const peek = state.peek.bind(state);
  state.peek = (a: number) => {
    if (++peeks > MAX_PEEKS) throw new Error('too many reads: a loop that never ends');
    return peek(a);
  };
  return { ctx, state, real, log, ev, draws, said, writes };
}

type Setup = ReturnType<typeof setup>;
const SP = 32;
const RIGHT = 21;
const run = (su: Setup, keys: number[] = []) => runModule(seaBattles, su.ctx, keys);
const wrote = (su: Setup, a: number) => su.writes.filter(([w]) => w === a).map(([, v]) => v);
const rnds = (su: Setup) => su.ev.filter((e) => e[0] === 'rnd').length;

const menu = (title: string, options: string[], selected: number, extra: { at?: [number, number]; side: number }): KeyWait =>
  ({ kind: 'menu', title, options, selected, ...(extra.at ? { at: extra.at } : {}), side: extra.side } as KeyWait);
const LOSSES: KeyWait = { kind: 'space', screen: 'naval losses' };
const OVER = (sel: number, side: number) => menu('NAVAL COMBAT OVER', ['COMBAT', 'MOVE'], sel, { side });
const CHOICE = (p: number, sel: number, at: [number, number]) =>
  menu(p === 0 ? 'HIGHLORD PLAYER' : 'WHITESTONE PLAYER', ['CONTINUE BATTLE', 'WITHDRAW'], sel, { at, side: p });
const PURSUE = (p: number, sel: number, at: [number, number]) =>
  menu(p === 0 ? 'HIGHLORD PLAYER' : 'WHITESTONE PLAYER', ['PURSUE ENEMY', 'END BATTLE'], sel, { at, side: p });
const ENTER = (sel: number, side: number) => menu('ENTER MAELSTROM?', ['NO', 'YES'], sel, { side });

/**
 * The default battle: the Highlord (side 0, moving) with fleet 10 (20 ships, slot 0) at (20, 20);
 * Whitestone's fleet 100 (15 ships, slot 0) beside it at (21, 20). Both quality 2, OP 30.
 */
function basic(st: StateBlock, mf: UnitFields = {}, of: UnitFields = {}): void {
  fleet(st, 10, 0, 0, [20, 20], 20, mf);
  fleet(st, 100, 1, 0, [21, 20], 15, of);
}
/** Two rounds, no third, no fog. */
const BASIC_RND = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0.9, 0.5];
/** Both withdraw (side 0 → WITHDRAW, side 1 keeps it), the two losses screens, COMBAT. */
const BASIC_KEYS = [RIGHT, SP, SP, SP, SP, SP];

// ---- Registration, files, the start ---------------------------------------------------------

describe('J: registration, files and the start', () => {
  it('is NEW_MODULES[Module.Naval]', () => {
    expect(Module.Naval).toBe(10);
    expect(NEW_MODULES[Module.Naval]).toBe(seaBattles);
  });

  it('throws without files at its first resumption, having written, drawn and drawn on nothing', () => {
    const su = setup({ noFiles: true, screen: true }, (st) => basic(st));
    const before = Uint8Array.from(su.state.bytes);
    const ram = Uint8Array.from(su.real!.ram);
    const gen = seaBattles(su.ctx, { fromMap: false, afterNews: false });
    expect(() => gen.next(0)).toThrow();
    expect(su.state.bytes).toEqual(before);
    expect(su.real!.ram).toEqual(ram);
    expect(su.log).toEqual([]);
    expect(su.draws()).toBe(0);
  });

  it('reads J\'s file once, first', () => {
    const su = setup({ screen: true, rnd: BASIC_RND }, (st) => basic(st));
    run(su, BASIC_KEYS);
    expect(su.ev[0]).toEqual(['files', 'J']);
    expect(su.ev.filter((e) => e[0] === 'files')).toHaveLength(1);
  });

  it('takes the menus\' options from the DATA', () => {
    const su = setup({ rnd: BASIC_RND }, (st) => basic(st));
    su.ctx.files = (() => jFile(['A1', 'B2', 'C3', 'D4', 'E5', 'F6'])) as FileSource;
    const r = run(su, BASIC_KEYS);
    expect((r.waits[0] as unknown as { options: string[] }).options).toEqual(['A1', 'B2']);
    expect((r.waits[5] as unknown as { options: string[] }).options).toEqual(['E5', 'F6']);
  });

  it('ignores entry', () => {
    const a = setup({ rnd: BASIC_RND }, (st) => basic(st));
    const b = setup({ rnd: BASIC_RND }, (st) => basic(st));
    const ra = runModule(seaBattles, a.ctx, BASIC_KEYS, { fromMap: true, afterNews: true });
    const rb = runModule(seaBattles, b.ctx, BASIC_KEYS);
    expect(ra.next).toBe(rb.next);
    expect(a.state.bytes).toEqual(b.state.bytes);
  });

  it('the start: UN+29 = 0, then the map screen afresh centred at (35, 24); no fleets: 6', () => {
    const su = setup({ screen: true });
    const r = run(su);
    expect(r.next).toBe(Module.Combat);
    expect(r.waits).toEqual([]);
    expect(su.state.peek(UN + 29)).toBe(0);
    expect(su.log).toEqual([
      ['home'], ['call', 3528], ['poke', 3225, 1], ['poke', 801, 0], ['poke', 798, 0], ['poke', 837, 255], ['poke', 843, 255],
      ['poke', 8, 35], ['poke', 9, 24], ['call', 3534], ['poke', 8, 35], ['poke', 9, 24], ['call', 3492],
      ['poke', 9, 6], ['home'], ['call', 3528],
    ]);
    expect(su.draws()).toBe(0);
  });

  it('no battle: the moved marks of units on the map cleared, others kept', () => {
    const su = setup({}, (st) => {
      unit(st, 3, { type: 0, owner: 0, slot: 4, at: [5, 5], moved: 1, onPatrol: 1, op: 9 });
      unit(st, 4, { type: 0, owner: 0, moved: 1, op: 9 }); // aboard or off the map
    });
    expect(run(su).next).toBe(6);
    expect(su.state.peek(arr(2, 3))).toBe(128 + 9);
    expect(su.state.peek(arr(2, 4))).toBe(64 + 9);
  });
});

// ---- 2. The Maelstrom -----------------------------------------------------------------------

describe('J: the Maelstrom (step 2)', () => {
  /** Fleet 40 of side 1 in slot 2, in the Maelstrom at (30, 30), 10 ships; side 1 moving. */
  const inIt = (st: StateBlock, f: UnitFields = {}) => {
    MAELSTROM(st, 30, 30);
    fleet(st, 40, 1, 2, [30, 30], 10, f);
  };

  it('below 40: nothing; one draw keyed by the fleet', () => {
    // Side 0 moving (with no fleet): the fleet of side 1 in the Maelstrom suffers it all the same.
    const su = setup({ m: 0, rnd: [0.39], keyed: true }, (st) => inIt(st));
    const before = Uint8Array.from(su.state.bytes);
    run(su);
    expect(su.ev.filter((e) => e[0] === 'rndKey' || e[0] === 'rnd')).toEqual([['rndKey', 'maelstrom', 8, 0, 40], ['rnd', su.ev.find((e) => e[0] === 'rnd')![1]]]);
    expect(ships(su.state, 40)).toBe(10);
    // Only the start's and the end's bytes changed.
    const changed = [...su.state.bytes].map((v, i) => (v !== before[i] ? i + 0xd000 : -1)).filter((a) => a >= 0);
    expect(changed).toEqual([UN + 29]);
  });

  it('40 to 59: the fleet keeps INT(t × (keep ÷ 10)) (10 ships, keep 7: 6, not 7); its item kept', () => {
    const su = setup({ m: 1, rnd: [0.5, 0.5] }, (st) => inIt(st, { item: 3 }));
    run(su);
    expect(su.draws()).toBe(2);
    expect(ships(su.state, 40)).toBe(6);
    expect(su.state.peek(arr(1, 40)) % 15).toBe(3);
  });

  it('a fleet in the Maelstrom of the moving side suffers it too, and of a computer side', () => {
    const su = setup({ m: 1, computer: [0, 1], rnd: [0.5, 0.5] }, (st) => inIt(st));
    run(su);
    expect(ships(su.state, 40)).toBe(6);
  });

  it('a fleet stopped by a patrol (patrol 2) has its patrol cleared, carrying kept', () => {
    const su = setup({ m: 1, rnd: [0.1] }, (st) => {
      fleet(st, 41, 1, 3, [5, 5], 10, { patrol: 2, carrying: 1, nation: 9 });
      inIt(st);
    });
    run(su);
    expect(su.state.peek(arr(3, 41))).toBe(9 + 128);
  });

  describe('the cargo, with `maelstrom-cargo`', () => {
    const cargo = (st: StateBlock) => {
      inIt(st);
      aboard(st, 50, 1, 40, 12);
      aboard(st, 51, 1, 40, 9);
      aboard(st, 52, 1, 40, 20, { type: 7 }); // a leader: in the list (not 2–6)
      aboard(st, 53, 1, 40, 20, { type: 3 }); // a flier: not in the list
      // What the TU+252 list held before J.
      st.poke(TU + 252, 60);
      st.poke(TU + 253, 61);
      st.poke(TU + 254, 62);
      st.poke(TU + 255, 63);
      for (const u of [60, 61, 62, 63]) unit(st, u, { troops: 20, type: 0 });
    };
    it('on: the fleet\'s own list, cargoCount entries, those with 10 or more troops', () => {
      const su = setup({ m: 1, rnd: [0.5, 0.5], fixes: { 'maelstrom-cargo': true } }, cargo);
      run(su);
      expect([50, 51, 52, 53].map((u) => ships(su.state, u))).toEqual([keptShips(12, 7), 9, keptShips(20, 7), 20]);
      expect([60, 61, 62, 63].map((u) => ships(su.state, u))).toEqual([20, 20, 20, 20]);
      expect([TU + 262, TU + 263, TU + 264].map((a) => su.state.peek(a))).toEqual([50, 51, 52]);
    });
    it('off (the original): TU+252 … TU+252+cargoCount, cargoCount + 1 entries', () => {
      const su = setup({ m: 1, rnd: [0.5, 0.5], fixes: { 'maelstrom-cargo': false } }, cargo);
      run(su);
      expect([50, 51, 52, 53].map((u) => ships(su.state, u))).toEqual([12, 9, 20, 20]);
      expect([60, 61, 62, 63].map((u) => ships(su.state, u))).toEqual([keptShips(20, 7), keptShips(20, 7), keptShips(20, 7), keptShips(20, 7)]);
    });
    it('off, with no cargo: one entry; 255 reaches unit 0\'s U1 and U2', () => {
      const su = setup({ m: 1, rnd: [0.5, 0.5], originalBugs: true }, (st) => {
        inIt(st);
        st.poke(TU + 252, 255);
        st.poke(arr(1, 0), 50); // "U0 + 255"
        st.poke(arr(2, 0), 3 + 15 * 2); // "U1 + 255": quality 2, item 3
      });
      run(su);
      expect(su.state.peek(arr(1, 0))).toBe(keptShips(50, 7));
      expect(su.state.peek(arr(2, 0))).toBe(3 + 30);
    });
    it('on, with no cargo: nothing', () => {
      const su = setup({ m: 1, rnd: [0.5, 0.5] }, (st) => {
        inIt(st);
        st.poke(TU + 252, 60);
        unit(st, 60, { troops: 20 });
      });
      run(su);
      expect(ships(su.state, 60)).toBe(20);
    });
    it('the cargo scan\'s work, with a screen', () => {
      const su = setup({ m: 1, rnd: [0.5, 0.5], screen: true }, (st) => inIt(st));
      run(su);
      expect(su.log.filter((c) => c[0] === 'work')).toEqual([['work', 3500000]]);
    });
  });

  it('60 or more: thrown out, drifting from (59, 17) to the first square not Maelstrom', () => {
    const su = setup({ m: 1, rnd: [0.75, 0.25, 0.5, 0.5], screen: true, keyed: true }, (st) => {
      inIt(st);
      MAELSTROM(st, 60, 17);
    });
    run(su);
    expect(su.draws()).toBe(4); // the roll, the heading (3, east), two steps
    expect(slotSquare(su.state, 1, 2)).toEqual([61, 17]);
    expect(su.state.peek(MAP + 70 * 30 + 30) & 0x80).toBe(0);
    expect(su.state.peek(MAP + 70 * 17 + 61) & 0x80).toBe(0x80);
    expect(su.ev.filter((e) => e[0] === 'rndKey')).toHaveLength(4);
    // Remove with 3531, then place (changedSquare: the slot was off the map) with 3531.
    const i = su.log.findIndex((c) => c[0] === 'map.changedSquare');
    expect(su.log.slice(i - 4, i + 8)).toEqual([
      ['poke', 8, 30], ['poke', 9, 30], ['poke', 251, 1], ['poke', 235, 2], ['map.changedSquare', 30, 30], ['call', 3531],
      ['poke', 8, 61], ['poke', 9, 17], ['poke', 251, 1], ['poke', 235, 2], ['map.changedSquare'], ['call', 3531],
    ]);
  });

  it('the drift\'s d wraps 0 to 8 and 9 to 1', () => {
    // Heading 1 (north) with −1: 8 (north-west); heading 8 with +1: 1 (north).
    const a = setup({ m: 1, rnd: [0.75, 0, 0] }, (st) => inIt(st));
    run(a);
    expect(slotSquare(a.state, 1, 2)).toEqual([58, 16]);
    const b = setup({ m: 1, rnd: [0.75, 0.9, 0.9] }, (st) => inIt(st));
    run(b);
    expect(slotSquare(b.state, 1, 2)).toEqual([59, 16]);
  });

  describe('ENTER MAELSTROM?', () => {
    /** Fleet 45 of side 1 at (31, 30), next to the Maelstrom at (30, 30); side 0 moving. */
    const beside = (st: StateBlock) => {
      MAELSTROM(st, 30, 30);
      fleet(st, 45, 1, 1, [31, 30], 10);
    };
    it('a human side not moving is asked (side 1); NO: nothing', () => {
      const su = setup({ m: 0 }, beside);
      const r = run(su, [SP]);
      expect(r.waits).toEqual([ENTER(0, 1)]);
      expect(r.next).toBe(6);
      expect(su.draws()).toBe(0);
    });
    it('YES: the fleet suffers it where it is', () => {
      const su = setup({ m: 0, rnd: [0.5, 0.5] }, beside);
      const r = run(su, [RIGHT, SP]);
      expect(r.waits).toEqual([ENTER(0, 1), ENTER(1, 1)]);
      expect(ships(su.state, 45)).toBe(6);
      expect(slotSquare(su.state, 1, 1)).toEqual([31, 30]);
    });
    it('a computer side is not asked; nor the moving side', () => {
      const c = setup({ m: 0, computer: [0, 1] }, beside);
      expect(run(c).waits).toEqual([]);
      const mv = setup({ m: 1 }, beside);
      expect(run(mv).waits).toEqual([]);
    });
    it('the side 0 fleet is asked with side 0', () => {
      const su = setup({ m: 1 }, (st) => {
        MAELSTROM(st, 30, 30);
        fleet(st, 45, 0, 1, [29, 29], 10);
      });
      expect(run(su).waits).toEqual([ENTER(0, 0)]);
    });
    it('the prompt\'s screen', () => {
      const su = setup({ m: 0, screen: true }, beside);
      run(su, [SP]);
      const i = su.log.findIndex((c) => c[0] === 'call' && c[1] === 3549);
      const seq = su.log.slice(i);
      expect(seq.slice(0, 8)).toEqual([
        ['call', 3549], ['poke', 8, 31], ['poke', 9, 30], ['call', 3534], ['poke', 8, 31], ['poke', 9, 30], ['call', 3492], ['vtab', 21],
      ]);
      const p = seq.findIndex((c) => c[0] === 'print' && c[1] === 'ENTER MAELSTROM? ');
      expect(seq.slice(p - 2, p + 12)).toEqual([
        ['vtab', 23], ['htab', 1], ['print', 'ENTER MAELSTROM? '],
        ['inverse'], ['vtab', 23], ['htab', 18], ['poke', 0, 6], ['poke', 44, 83], ['poke', 45, 222], ['call', 3537], ['normal'],
        ['vtab', 23], ['htab', 22], ['poke', 0, 7],
      ]);
    });
  });
});

// ---- 3. Interception ------------------------------------------------------------------------

describe('J: interception (step 3)', () => {
  it('an adjacent enemy joins: its square into U8, U9; one battle', () => {
    const su = setup({ rnd: BASIC_RND }, (st) => basic(st, {}, { a8: 1, a9: 2 }));
    const r = run(su, BASIC_KEYS);
    expect(wrote(su, arr(8, 100))[0]).toBe(21);
    expect(wrote(su, arr(9, 100))[0]).toBe(20);
    expect(r.waits.filter((w) => w.kind === 'space')).toHaveLength(2);
    expect(su.state.peek(TU + 252)).toBe(255);
  });

  it('an enemy two squares away not on patrol does not join', () => {
    const su = setup({}, (st) => {
      fleet(st, 10, 0, 0, [20, 20], 20);
      fleet(st, 100, 1, 0, [22, 20], 15);
    });
    expect(run(su).next).toBe(6);
    expect(su.draws()).toBe(0);
  });

  it('an enemy five squares away on patrol does not join', () => {
    const su = setup({}, (st) => {
      fleet(st, 10, 0, 0, [20, 20], 20);
      fleet(st, 100, 1, 0, [25, 20], 15, { patrol: 1 });
    });
    expect(run(su).next).toBe(6);
  });

  it('a patrol three squares away sails up to the sea square beside the battle, towards itself', () => {
    const su = setup({ rnd: BASIC_RND, screen: true }, (st) => {
      fleet(st, 10, 0, 0, [20, 20], 20);
      fleet(st, 100, 1, 0, [23, 20], 15, { patrol: 1 });
    });
    const r = run(su, BASIC_KEYS);
    expect(wrote(su, arr(8, 100))[0]).toBe(23);
    expect(wrote(su, arr(9, 100))[0]).toBe(20);
    expect(r.waits[0]).toEqual(CHOICE(0, 0, [20, 20]));
    // It sailed to (21, 20), then went back to (23, 20) after the battle.
    expect(slotSquare(su.state, 1, 0)).toEqual([23, 20]);
    const places = su.log.filter((c) => c[0] === 'poke' && c[1] === 235).length;
    expect(places).toBe(4); // sail: remove, place; back: remove, place
  });

  it('the patrol takes the next square round when the first is land, full or the enemy\'s', () => {
    const go = (prep: (st: StateBlock) => void) => {
      const su = setup({ rnd: BASIC_RND }, (st) => {
        fleet(st, 10, 0, 0, [20, 20], 20);
        fleet(st, 100, 1, 0, [23, 20], 15, { patrol: 1 });
        prep(st);
      });
      run(su, BASIC_KEYS);
      // The first place's x (the removal writes 255 first).
      return su.writes.filter(([a, v]) => a === UD + 4 * 180 && v !== 255)[0]![1];
    };
    expect(go(() => {})).toBe(21);
    // East blocked: east +1 is south-east (21, 21): the x is 21 either way, so test the y.
    const y = (prep: (st: StateBlock) => void) => {
      const su = setup({ rnd: BASIC_RND }, (st) => {
        fleet(st, 10, 0, 0, [20, 20], 20);
        fleet(st, 100, 1, 0, [23, 20], 15, { patrol: 1 });
        prep(st);
      });
      run(su, BASIC_KEYS);
      return su.writes.filter(([a, v]) => a === UD + 4 * 180 + 1 && v !== 255)[0]![1];
    };
    expect(y((st) => LAND(st, 21, 20))).toBe(21);
    expect(y((st) => { LAND(st, 21, 20); LAND(st, 21, 21); })).toBe(19);
    expect(y((st) => fleet(st, 11, 0, 9, [21, 20], 3))).toBe(21); // the enemy's (side 0) square
    expect(y((st) => MAELSTROM(st, 21, 20))).toBe(21);
  });

  describe('hemmed in, with `patrol-hemmed`', () => {
    // A side-0 fleet (slot 10, past TU+332, so not itself moving) beside the patrol.
    const hem = (at: [number, number]) => (st: StateBlock) => {
      fleet(st, 10, 0, 0, [20, 20], 20);
      fleet(st, 100, 1, 0, [23, 20], 15, { patrol: 1 });
      fleet(st, 11, 0, 10, at, 5);
    };
    it('on: a moving fleet in any square around it holds the patrol', () => {
      const su = setup({ fixes: { 'patrol-hemmed': true } }, hem([24, 20]));
      expect(run(su).next).toBe(6);
      expect(slotSquare(su.state, 1, 0)).toEqual([23, 20]);
    });
    it('off: only the square in direction −14 (south-east here) is looked at', () => {
      const a = setup({ fixes: { 'patrol-hemmed': false }, rnd: BASIC_RND }, hem([24, 20]));
      expect(run(a, BASIC_KEYS).waits.length).toBeGreaterThan(0);
      const b = setup({ fixes: { 'patrol-hemmed': false } }, hem([24, 21]));
      expect(run(b).next).toBe(6);
      expect(b.draws()).toBe(0);
    });
    it('a non-fleet beside it does not hold it', () => {
      const su = setup({ fixes: { 'patrol-hemmed': true }, rnd: BASIC_RND }, (st) => {
        hem([24, 20])(st);
        st.poke(arr(6, 11), 0); // type 0
      });
      expect(run(su, BASIC_KEYS).waits.length).toBeGreaterThan(0);
    });
    it('not in the zone of control: not hemmed even with a fleet two squares off', () => {
      const su = setup({ fixes: { 'patrol-hemmed': true }, rnd: BASIC_RND }, hem([25, 20]));
      expect(run(su, BASIC_KEYS).waits.length).toBeGreaterThan(0);
    });
  });

  it('one battle a square: two moving fleets in one square, one entry in TU+252', () => {
    const su = setup({ rnd: BASIC_RND }, (st) => {
      basic(st);
      fleet(st, 11, 0, 1, [20, 20], 4);
    });
    run(su, BASIC_KEYS);
    expect(wrote(su, TU + 252)).toEqual([10, 255]);
    expect(wrote(su, TU + 253)).toEqual([]);
    expect(wrote(su, TU + 6).slice(0, 1)).toEqual([20]);
    expect(wrote(su, TU + 7).slice(0, 1)).toEqual([20]);
  });

  it('a moving fleet with no enemy is still listed (TU+252) and its square remembered', () => {
    const su = setup({ rnd: BASIC_RND }, (st) => {
      fleet(st, 12, 0, 0, [5, 40], 4);
      fleet(st, 10, 0, 1, [20, 20], 20);
      fleet(st, 100, 1, 0, [21, 20], 15);
    });
    run(su, BASIC_KEYS);
    expect(wrote(su, TU + 252)[0]).toBe(12);
    expect(wrote(su, TU + 253)[0]).toBe(10);
    expect(wrote(su, TU + 6)[0]).toBe(5);
    expect(wrote(su, TU + 8)[0]).toBe(20);
  });

  describe('the stray read (`interception`)', () => {
    // Slot 0's patrol sails up (a water test: base 31, k 1), so slot 2's unit is read at 31 + 2.
    const stray = (st: StateBlock) => {
      fleet(st, 10, 0, 0, [20, 20], 20);
      fleet(st, 100, 1, 0, [23, 20], 15, { patrol: 1 });
      fleet(st, 12, 0, 2, [40, 10], 20);
      fleet(st, 102, 1, 2, [41, 10], 15);
    };
    /** The moving fleets listed for battle (TU+252 on), in the order written. */
    const battles = (su: Setup) => su.writes.filter(([a, v]) => a >= TU + 252 && a < TU + 262 && v !== 255).map(([, v]) => v);
    it('without strayRead: the intended unit (slot 2\'s fleet joins its battle)', () => {
      const su = setup({}, stray);
      run(su);
      expect(battles(su)).toEqual([10, 12]);
    });
    it('with strayRead: the byte at 31 + 2 (here 0: not a fleet) and strayImpact', () => {
      const reads: number[] = [];
      const impacts: [string, boolean][] = [];
      const su = setup({ strayRead: (a) => { reads.push(a); return 0; } }, stray);
      su.ctx.strayImpact = (t, d) => impacts.push([t, d]);
      run(su);
      expect(battles(su)).toEqual([10]);
      expect(reads).toContain(33);
      expect(impacts).toEqual([['J intercept (intended fleet, original no fleet)', true]]);
    });
    it('with strayRead and usrRead: usrRead reads', () => {
      const su = setup({ strayRead: () => 0, usrRead: (a) => (a === 33 ? 12 : 0) }, stray);
      const impacts: [string, boolean][] = [];
      su.ctx.strayImpact = (t, d) => impacts.push([t, d]);
      run(su);
      expect(battles(su)).toEqual([10, 12]);
      expect(impacts).toEqual([['J intercept (intended fleet, original fleet)', false]]);
    });
    it('with usrRead alone: the intended unit, no report', () => {
      const su = setup({ usrRead: () => 0 }, stray);
      const impacts: unknown[] = [];
      su.ctx.strayImpact = (t, d) => impacts.push([t, d]);
      run(su);
      expect(battles(su)).toEqual([10, 12]);
      expect(impacts).toEqual([]);
    });
    it('the counter goes on from the lookup\'s rows covered: slot 1 is skipped', () => {
      const su = setup({}, (st) => {
        stray(st);
        fleet(st, 11, 0, 1, [40, 30], 20);
        fleet(st, 101, 1, 1, [41, 30], 15);
      });
      run(su);
      expect(battles(su)).toEqual([10, 12]);
    });
    it('a lookup that covers more rows than the counter\'s limit ends the loop', () => {
      const su = setup({}, (st) => {
        stray(st);
        st.poke(COUNTRY_DATA, 7 * 32 + 31); // run 7: covered 8
      });
      run(su);
      expect(battles(su)).toEqual([10]);
    });
  });
});

// ---- 4–7. A battle's rounds -----------------------------------------------------------------

describe('J: a battle\'s rounds', () => {
  it('the default battle: two rounds, ships, fatigue, OP, losses lists, the enemy pulled back', () => {
    const su = setup({ rnd: BASIC_RND }, (st) => basic(st));
    const r = run(su, BASIC_KEYS);
    expect(r.waits).toEqual([CHOICE(0, 0, [20, 20]), CHOICE(0, 1, [20, 20]), CHOICE(1, 1, [20, 20]), LOSSES, LOSSES, OVER(0, 0)]);
    expect(r.next).toBe(6);
    expect(su.said).toEqual(['COMBAT ROUND: 1', 'COMBAT ROUND: 2']);
    expect(ships(su.state, 10)).toBe(13);
    expect(ships(su.state, 100)).toBe(6);
    expect(su.state.peek(arr(5, 10))).toBe(80);
    expect(su.state.peek(arr(5, 100))).toBe(40);
    expect(su.state.peek(arr(2, 10)) % 64).toBe(20);
    expect(su.state.peek(arr(2, 100)) % 64).toBe(17); // INT(26 × (2 ÷ 3)): Whitestone withdrew
    expect(entry(su.state, 0, 0)).toEqual([100, 9]);
    expect(entry(su.state, 1, 0)).toEqual([10, 7]);
    expect(entry(su.state, 0, 1)).toEqual([255, 0]);
    expect(su.state.peek(UN + 10)).toBe(1);
    expect(su.state.peek(UN + 11)).toBe(1);
    // Pulled back two squares east, away from the battle.
    expect(slotSquare(su.state, 1, 0)).toEqual([23, 20]);
    expect(su.draws()).toBe(11);
  });

  it('a third round when the second\'s roll is below 5; then fog when below 10', () => {
    const su = setup({ rnd: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0.4, 0, 0, 0, 0, 0.9, 0.05] }, (st) => basic(st));
    const r = run(su, [SP, SP, SP]);
    expect(su.said).toEqual(['COMBAT ROUND: 1', 'COMBAT ROUND: 2', 'COMBAT ROUND: 3', 'FOG ROLLS IN. BATTLE OVER.']);
    expect(r.waits).toEqual([LOSSES, LOSSES, OVER(0, 0)]);
    expect(su.draws()).toBe(16);
  });

  it('fog: the other side\'s patrols cleared; no OP lost (withdrew 0); it goes back', () => {
    const su = setup({ rnd: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0.9, 0.05] }, (st) => basic(st, {}, { patrol: 1, carrying: 1, nation: 7 }));
    run(su, [SP, SP, SP]);
    expect(su.state.peek(arr(3, 100))).toBe(7 + 128);
    expect(su.state.peek(arr(2, 100)) % 64).toBe(26);
    expect(su.state.peek(arr(2, 10)) % 64).toBe(20);
  });

  it('a draw for the next round even in the third round', () => {
    const su = setup({ rnd: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0.4, 0, 0, 0, 0, 0.1, 0.05] }, (st) => basic(st));
    run(su, [SP, SP, SP]);
    expect(su.said.filter((t) => t.startsWith('COMBAT'))).toHaveLength(3);
  });

  it('the round\'s screen', () => {
    const su = setup({ rnd: BASIC_RND, screen: true }, (st) => basic(st));
    run(su, BASIC_KEYS);
    const i = su.log.findIndex((c) => c[0] === 'print' && c[1] === 'COMBAT ROUND: ');
    expect(su.log.slice(i - 3, i + 20)).toEqual([
      ['call', 3549], ['vtab', 21], ['htab', 1], ['print', 'COMBAT ROUND: '], ['num', 1], ['cr'],
      ['vtab', 22], ['htab', 1], ['print', 'FLEETS: '], ['poke', 0, 0], ['poke', 44, 83], ['poke', 45, 222], ['call', 3537],
      ['print', ':'], ['num', 20], ['print', '  '], ['poke', 0, 1], ['poke', 44, 83], ['poke', 45, 222], ['call', 3537],
      ['print', ':'], ['num', 15], ['cr'],
    ]);
    // Before it: the battle centred, then each strength's cursor.
    const c = su.log.findIndex((x) => x[0] === 'call' && x[1] === 3534 && su.log[su.log.indexOf(x) - 2]![2] === 20);
    expect(su.log.slice(c - 2, c + 1)).toEqual([['poke', 8, 20], ['poke', 9, 20], ['call', 3534]]);
  });

  it('strength: wizards (50) and leaders (10 × quality) aboard add to it; fliers do not', () => {
    // 10 ships each, quality 0: Sm = So = 6.5, class 4, the enemy's first loss 3. A wizard (50) or
    // a leader of quality 8 (80) makes it above 4:1, class 7: 6.
    const go = (extra: (st: StateBlock) => void) => {
      const su = setup({}, (st) => {
        fleet(st, 10, 0, 0, [20, 20], 10, { quality: 0 });
        fleet(st, 100, 1, 0, [21, 20], 10, { quality: 0 });
        extra(st);
      });
      su.ctx.rnd = () => 0;
      run(su, BASIC_KEYS);
      return 10 - wrote(su, arr(0, 100))[0]!;
    };
    expect(go(() => {})).toBe(3);
    expect(go((st) => aboard(st, 213, 0, 10, 1, { type: 9 }))).toBe(6);
    expect(go((st) => aboard(st, 218, 0, 10, 1, { type: 9 }))).toBe(6);
    expect(go((st) => aboard(st, 227, 0, 10, 1, { type: 7, quality: 8 }))).toBe(6);
    expect(go((st) => aboard(st, 230, 0, 10, 1, { type: 7, quality: 8 }))).toBe(6);
    // 219–226 and 228 skipped; aboard another fleet; not carrying.
    expect(go((st) => aboard(st, 222, 0, 10, 1, { type: 7, quality: 8 }))).toBe(3);
    expect(go((st) => aboard(st, 228, 0, 10, 1, { type: 7, quality: 8 }))).toBe(3);
    expect(go((st) => aboard(st, 213, 0, 11, 1, { type: 9 }))).toBe(3);
    expect(go((st) => unit(st, 213, { troops: 1, type: 9, a8: 10 }))).toBe(3);
    // A leader of quality 1 adds 10: Sm 16.5 against 6.5, 2:1 (class 6): 3 + 2.
    expect(go((st) => aboard(st, 227, 0, 10, 1, { type: 7, quality: 1 }))).toBe(5);
  });

  it('terrain 14 doubles a fleet\'s strength', () => {
    // 10 ships against 5: 6.5 against 3.75, class 4: the enemy loses 4; doubled, 12: class 7, it sinks.
    const go = (t14: boolean) => {
      const su = setup({}, (st) => {
        fleet(st, 10, 0, 0, [20, 20], 10, { quality: 0 });
        fleet(st, 100, 1, 0, [21, 20], 5, { quality: 0 });
        if (t14) setTerrain(st, 20, 20, 14);
      });
      su.ctx.rnd = () => 0;
      run(su, [SP, SP, SP]);
      return wrote(su, arr(0, 100))[0];
    };
    expect(go(false)).toBe(1);
    expect(go(true)).toBe(0);
  });

  it('OP: 5 a round for the moving side, 2 for the other, not below 0', () => {
    const su = setup({ rnd: BASIC_RND }, (st) => basic(st, { op: 7 }, { op: 3 }));
    run(su, BASIC_KEYS);
    expect(wrote(su, arr(2, 10)).map((v) => v % 64).slice(0, 2)).toEqual([2, 0]);
    expect(wrote(su, arr(2, 100)).map((v) => v % 64).slice(0, 2)).toEqual([1, 0]);
  });

  it('fatigue capped at 24', () => {
    const su = setup({ rnd: BASIC_RND }, (st) => basic(st, { fatigue: 22, ordinal: 3 }, { fatigue: 23 }));
    run(su, BASIC_KEYS);
    expect(wrote(su, arr(5, 10))).toEqual([243, 243]);
    expect(wrote(su, arr(5, 100))).toEqual([240, 240]);
  });

  describe('the odds, with `sea-odds`', () => {
    // Sm 1 + 20 × 0.55 = 12, So 1 + 7 × 0.55 = 4.85: ratio 2.47 (class 6 off; on, 247: class 6).
    // Sm 12, So 1 + 8 × 0.55 = 5.4: 2.22 → 200 off (class 6), 222 on (class 6). Use 1.5: Sm 12, So 8.
    it('off: 100 × INT(ratio): 1.5 counts as 1:1 (class 4); on: 150 (class 5) adds a hit', () => {
      const go = (fix: boolean) => {
        const su = setup({ rnd: BASIC_RND, fixes: { 'sea-odds': fix } }, (st) => {
          fleet(st, 10, 0, 0, [20, 20], 20, { quality: 0 }); // 12
          fleet(st, 100, 1, 0, [21, 20], 13, { quality: 0 }); // 1 + 7.15 = 8.15
        });
        run(su, BASIC_KEYS);
        return wrote(su, arr(0, 100))[0];
      };
      // hitBase 3, more 1 (20 > 15.6), class < 6: +1; class 5: +1 more with the fix.
      expect(go(false)).toBe(13 - 5);
      expect(go(true)).toBe(13 - 6);
    });
    it('above 4:1: class 7', () => {
      const su = setup({ rnd: BASIC_RND, fixes: { 'sea-odds': false } }, (st) => {
        fleet(st, 10, 0, 0, [20, 20], 100, { quality: 0 });
        fleet(st, 100, 1, 0, [21, 20], 20, { quality: 0 });
      });
      run(su, BASIC_KEYS);
      // hitBase 11, more 1 but class 7, +3: 14, +1.
      expect(wrote(su, arr(0, 100))[0]).toBe(20 - 15);
    });
  });

  describe('the hits, with `sea-hits`', () => {
    const go = (fix: boolean) => {
      const su = setup({ rnd: BASIC_RND, fixes: { 'sea-hits': fix } }, (st) => {
        fleet(st, 10, 0, 0, [20, 20], 20, { quality: 0 });
        fleet(st, 100, 1, 0, [21, 20], 50, { quality: 0 });
      });
      run(su, BASIC_KEYS);
      return 20 - wrote(su, arr(0, 10))[0]!;
    };
    it('off: the moving side\'s hits from its own ships; on: from the other side\'s', () => {
      // class 1 (12 ÷ 28.5): hitsM = base + [50 > 24 and class > 1] 0 + 3 + 0, +1.
      expect(go(false)).toBe(3 + 3 + 1);
      expect(go(true)).toBe(6 + 3 + 1);
    });
  });

  it('hits capped by the ships: the other side\'s at its ships, the moving side\'s then half', () => {
    const su = setup({ rnd: [0.9, 0.9, 0, 0, 0, 0, 0, 0, 0, 0.9, 0.5] }, (st) => {
      fleet(st, 10, 0, 0, [20, 20], 30);
      fleet(st, 100, 1, 0, [21, 20], 2);
    });
    const r = run(su, [SP, SP, SP]);
    // hitsO 2 (capped) → hitsM INT(2 ÷ 2) = 1; +1 each. The enemy sinks (dealt 2 < hitsO 3):
    // hitsM = 1 + INT(2 × (2 ÷ 3)) = 2.
    expect(ships(su.state, 100)).toBe(0);
    expect(ships(su.state, 10)).toBe(28);
    expect(su.said).toEqual(['COMBAT ROUND: 1']);
    expect(r.waits).toEqual([LOSSES, LOSSES, OVER(0, 0)]);
  });

  it('a fleet sunk: ELIM, removed without 3531, its slot and U7 255, U8 63, carrying cleared', () => {
    const su = setup({ rnd: [0, 0, 0, 0, 0, 0.9, 0.5], screen: true }, (st) => {
      fleet(st, 10, 0, 0, [20, 20], 30);
      fleet(st, 100, 1, 0, [21, 20], 1, { carrying: 1, patrol: 1, nation: 4 });
    });
    run(su, [SP, SP, SP]);
    expect(su.state.peek(SL + 180)).toBe(255);
    expect(su.state.peek(arr(7, 100))).toBe(255);
    expect(su.state.peek(arr(8, 100))).toBe(63);
    expect(su.state.peek(arr(3, 100))).toBe(4 + 32);
    expect(su.state.peek(MAP + 70 * 20 + 21) & 0x80).toBe(0);
    const i = su.log.findIndex((c) => c[0] === 'print' && c[1] === 'ELIM');
    expect(su.log.slice(i - 2, i + 8)).toEqual([
      ['print', ' '], ['inverse'], ['print', 'ELIM'], ['normal'],
      ['poke', 8, 21], ['poke', 9, 20], ['poke', 251, 1], ['poke', 235, 0], ['map.changedSquare', 21, 20], ['work', 3500000],
    ]);
    expect(entry(su.state, 0, 0)).toEqual([100, 1]);
  });

  describe('cargo aboard a hit fleet', () => {
    it('troops lose INT(t × (pct ÷ 300)); a leader dies when 100 × RND ≥ 94 + quality ÷ 2', () => {
      // Round 1, then round 2 and fog.
      const su = setup({ rnd: [0, 0, 0, 0.97, 0, 0, 0, 0, 0, 0, 0.9, 0.05], screen: true }, (st) => {
        basic(st);
        aboard(st, 120, 1, 100, 30);
        aboard(st, 227, 1, 100, 1, { type: 7, quality: 4 });
        st.poke(TU + 508 + 8, 25);
      });
      run(su, [SP, SP, SP]);
      // Round 1: hitsO 5 of 15: pct INT(100 × (5 ÷ 15)) = 33; the troops lose INT(30 × (33 ÷ 300)).
      expect(cargoLoss(30, 33)).toBe(3);
      expect(wrote(su, arr(0, 120))[0]).toBe(27);
      expect(ships(su.state, 227)).toBe(0);
      expect(su.state.peek(arr(8, 227))).toBe(63);
      expect(su.state.peek(arr(3, 227)) & 128).toBe(0);
      expect(su.state.peek(TU + 508 + 8)).toBe(65);
      expect(entry(su.state, 0, 1)[0]).toBe(120);
      expect(entry(su.state, 0, 2)).toEqual([227, 1]);
      expect(su.log.some((c) => c[0] === 'print' && c[1] === ' KILLED')).toBe(true);
      // The pauses: round 1, the leader killed, between the two units, after the cargo; round 2,
      // after the cargo; the fog's.
      expect(su.log.filter((c) => c[0] === 'delay')).toEqual([['delay', 2500], ['delay', 2500], ['delay', 2500], ['delay', 2500], ['delay', 2500]]);
      // The cargo scans: two for a hit fleet with cargo, one without, each round.
      expect(su.log.filter((c) => c[0] === 'work')).toHaveLength(6);
    });
    it('the leader survives at 95 (quality 4: below 96), and its draw is made', () => {
      const su = setup({ rnd: [0, 0, 0, 0.95, 0, 0, 0, 0, 0, 0.95, 0, 0.9, 0.05] }, (st) => {
        basic(st);
        aboard(st, 227, 1, 100, 1, { type: 7, quality: 4 });
      });
      run(su, [SP, SP, SP]);
      expect(su.draws()).toBe(13);
      expect(ships(su.state, 227)).toBe(1);
      expect(su.state.peek(arr(8, 227))).toBe(100);
    });
    it('a sunk fleet\'s cargo all lost; the leader\'s draw still made', () => {
      const su = setup({ rnd: [0, 0, 0, 0.0, 0] }, (st) => {
        fleet(st, 10, 0, 0, [20, 20], 30);
        fleet(st, 100, 1, 0, [21, 20], 1);
        aboard(st, 120, 1, 100, 30);
        aboard(st, 227, 1, 100, 1, { type: 7, quality: 4 });
      });
      run(su, [SP, SP, SP]);
      expect(ships(su.state, 120)).toBe(0);
      expect(ships(su.state, 227)).toBe(0);
      // hitsO, hitsM, the pick, the leader's (made though sunk), the moving side's pick: the
      // enemy's ships are all gone, so no more.
      expect(su.draws()).toBe(5);
      expect(entry(su.state, 0, 1)).toEqual([120, 30]);
    });
    it('the fleet\'s carrying bit cleared when nothing is left aboard', () => {
      const su = setup({ rnd: [0, 0, 0, 0.99, 0, 0, 0, 0, 0, 0, 0.9, 0.05] }, (st) => {
        basic(st, {}, { nation: 6, patrol: 1 });
        aboard(st, 227, 1, 100, 1, { type: 7, quality: 0 });
      });
      run(su, [SP, SP, SP]);
      expect(wrote(su, arr(3, 100))[0]).toBe(6 + 32);
    });
  });

  it('the moving side\'s pick is from TU+299 and its losses go to list 1', () => {
    const su = setup({ rnd: BASIC_RND }, (st) => {
      basic(st);
      fleet(st, 11, 0, 1, [20, 20], 20);
    });
    run(su, BASIC_KEYS);
    expect(wrote(su, TU + 299)[0]).toBe(10);
    expect(wrote(su, TU + 300)[0]).toBe(11);
    expect(entry(su.state, 1, 0)[0]).toBe(10);
  });

  it('a pick of 255 tries again; ten tries with no fleet: no losses for that side', () => {
    // fo = 1 but TU+6 is read each try: the pick lands on entries 0 … size − 1 only, so 255 cannot
    // come in play; a fleet with no ships is tried again (its draw made).
    const su = setup({ rnd: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0.9, 0.5] }, (st) => basic(st));
    run(su, BASIC_KEYS);
    expect(su.draws()).toBe(11);
  });
});

// ---- 8. Withdrawal and pursuit --------------------------------------------------------------

describe('J: withdrawal and pursuit (step 8)', () => {
  const at: [number, number] = [20, 20];

  it('both continue: another round', () => {
    const su = setup({ rnd: [...BASIC_RND, 0, 0, 0, 0, 0.9, 0.5] }, (st) => basic(st));
    const r = run(su, [SP, SP, RIGHT, SP, SP, SP, SP, SP]);
    expect(su.said.filter((t) => t.startsWith('COMBAT'))).toHaveLength(3);
    expect(r.waits.slice(0, 5)).toEqual([CHOICE(0, 0, at), CHOICE(1, 0, at), CHOICE(0, 0, at), CHOICE(0, 1, at), CHOICE(1, 1, at)]);
  });

  it('one withdraws: the other human chooses; PURSUE caught (60 or less): a round', () => {
    const su = setup({ rnd: [...BASIC_RND, 0.6, 0, 0, 0, 0, 0.9, 0.05] }, (st) => basic(st));
    const r = run(su, [RIGHT, SP, RIGHT, SP, SP, SP, SP, SP]);
    expect(r.waits.slice(0, 5)).toEqual([CHOICE(0, 0, at), CHOICE(0, 1, at), CHOICE(1, 1, at), CHOICE(1, 0, at), PURSUE(1, 0, at)]);
    expect(su.said).toContain('ENEMY SHIPS WITHDRAWING FROM BATTLE');
    expect(su.said.filter((t) => t.startsWith('COMBAT'))).toHaveLength(3);
  });

  it('pursuit escapes above 60; END BATTLE ends it, its draw still made', () => {
    const a = setup({ rnd: [...BASIC_RND, 0.61] }, (st) => basic(st));
    const ra = run(a, [RIGHT, SP, RIGHT, SP, SP, SP, SP, SP]);
    expect(a.draws()).toBe(12);
    expect(ra.waits.filter((w) => w.kind === 'space')).toHaveLength(2);
    const b = setup({ rnd: [...BASIC_RND, 0] }, (st) => basic(st));
    run(b, [RIGHT, SP, RIGHT, SP, RIGHT, SP, SP, SP, SP]);
    expect(b.draws()).toBe(12);
    expect(b.said.filter((t) => t.startsWith('COMBAT'))).toHaveLength(2);
  });

  it('the moving side withdrew, the other stayed: the moving side\'s OP × 2 ÷ 3 (3 → 1, not 2)', () => {
    const su = setup({ rnd: [...BASIC_RND, 0.9] }, (st) => basic(st, { op: 13 }));
    run(su, [RIGHT, SP, RIGHT, SP, RIGHT, SP, SP, SP, SP]);
    expect(su.state.peek(arr(2, 10)) % 64).toBe(1);
    expect(su.state.peek(arr(2, 100)) % 64).toBe(26);
  });

  it('a computer side decides with INT(7 + 6 × RND) tenths of So; a computer staying pursues, no menu', () => {
    // Highlord computer, moving: withdraws when Sm < So × tenths ÷ 10.
    const su = setup({ computer: [1, 0], rnd: [...BASIC_RND.slice(0, 10), 0.5, 0.99, 0.3] }, (st) => basic(st, {}, { troops: 30 }));
    const r = run(su, [SP, SP, SP]);
    // So is big: Highlord withdraws; Whitestone (human) continues; no menu for the computer.
    expect(r.waits[0]).toEqual(CHOICE(1, 1, at));
    expect(su.state.peek(UN + 10)).toBe(1);
    expect(su.state.peek(UN + 11)).toBe(1);
  });

  it('a computer not moving withdraws when Sm > its limit; the human staying is asked', () => {
    // Whitestone (computer): tenths 7, limit So × 0.7, below Sm: it withdraws. The Highlord stays.
    const su = setup({ computer: [0, 1], rnd: [...BASIC_RND, 0, 0.9] }, (st) => basic(st));
    const r = run(su, [SP, SP, SP, SP, SP]);
    expect(r.waits).toEqual([CHOICE(0, 0, at), PURSUE(0, 0, at), LOSSES, LOSSES, OVER(0, 0)]);
    expect(su.state.peek(UN + 11)).toBe(1);
    expect(su.said).toContain('ENEMY SHIPS WITHDRAWING FROM BATTLE');
    expect(su.draws()).toBe(13);
  });

  it('a computer not moving stays when Sm is not above its limit, and pursues with no menu', () => {
    // Whitestone's 40 ships: So well above Sm. tenths INT(7 + 6 × 0.99) = 12.
    const su = setup({ computer: [0, 1], rnd: [...BASIC_RND, 0.99, 0.5, 0, 0, 0, 0, 0.9, 0.05] }, (st) => basic(st, {}, { troops: 40 }));
    const r = run(su, [RIGHT, SP, SP, SP, SP]);
    expect(r.waits).toEqual([CHOICE(0, 0, at), CHOICE(0, 1, at), LOSSES, LOSSES, OVER(0, 0)]);
    expect(su.state.peek(UN + 10)).toBe(1);
    expect(su.state.peek(UN + 11)).toBe(0);
    expect(su.said).not.toContain('ENEMY SHIPS WITHDRAWING FROM BATTLE');
    // The pursuit's roll 50: caught, a third round, then fog.
    expect(su.said.filter((t) => t.startsWith('COMBAT'))).toHaveLength(3);
  });

  it('a computer\'s limit: INT(7 + 6 × RND) tenths (0: 7, so Sm 11.79 is above 0.7 × So 16.12)', () => {
    const su = setup({ computer: [0, 1], rnd: [...BASIC_RND, 0, 0.9] }, (st) => basic(st, {}, { troops: 22 }));
    run(su, Array(8).fill(SP));
    expect(su.state.peek(UN + 11)).toBe(1);
  });

  it('a computer moving side (the Highlord) withdraws when Sm is below its limit', () => {
    const go = (r: number) => {
      const su = setup({ computer: [1, 0], rnd: [...BASIC_RND, r, 0.9] }, (st) => basic(st));
      // Whitestone withdraws: the computer staying pursues (its roll 90: away).
      run(su, [RIGHT, SP, SP, SP]);
      return su.state.peek(UN + 10);
    };
    // Sm 14.28, So 9.4 in round 2: tenths 12 gives 11.28, not above Sm: it stays.
    expect(go(0.99)).toBe(0);
    // Make the enemy strong: So above Sm even at 0.7.
    const su = setup({ computer: [1, 0], rnd: [...BASIC_RND, 0, 0.9] }, (st) => basic(st, {}, { troops: 40 }));
    run(su, [SP, SP, SP, SP]);
    expect(su.state.peek(UN + 10)).toBe(1);
  });

  it('Whitestone moving: the Highlord still chooses first; list 0 is the Highlord\'s; the end is side 1\'s', () => {
    const su = setup({ m: 1, rnd: BASIC_RND, screen: true }, (st) => {
      fleet(st, 10, 0, 0, [21, 20], 15);
      fleet(st, 100, 1, 0, [20, 20], 20);
    });
    const r = run(su, BASIC_KEYS);
    expect(r.waits).toEqual([CHOICE(0, 0, at), CHOICE(0, 1, at), CHOICE(1, 1, at), LOSSES, LOSSES, OVER(0, 1)]);
    expect(entry(su.state, 0, 0)[0]).toBe(10);
    expect(entry(su.state, 1, 0)[0]).toBe(100);
    // The headings: the Highlord's word (0), then Whitestone's (1).
    const heads = su.log.flatMap((c, i) => (c[0] === 'print' && c[1] === ' COMBAT UNITS:' ? [su.log[i - 4]![2]] : []));
    expect(heads).toEqual([0, 1]);
    // UN+10 = 1 with TU+1 = 1: withdrew; the Highlord's fleet loses a third of its OP (26 → 17).
    expect(su.state.peek(arr(2, 10)) % 64).toBe(twoThirds(26));
  });

  it('the side\'s choice screen and the pursuit\'s', () => {
    const su = setup({ rnd: [...BASIC_RND, 0.9], screen: true }, (st) => basic(st));
    run(su, [RIGHT, SP, RIGHT, SP, RIGHT, SP, SP, SP, SP]);
    const i = su.log.findIndex((c) => c[0] === 'print' && c[1] === ' PLAYER:');
    expect(su.log.slice(i - 7, i + 12)).toEqual([
      ['inverse'], ['vtab', 21], ['htab', 1], ['poke', 0, 0], ['poke', 44, 83], ['poke', 45, 222], ['call', 3537],
      ['print', ' PLAYER:'], ['cr'], ['normal'],
      ['inverse'], ['vtab', 23], ['htab', 1], ['print', 'CONTINUE BATTLE'], ['cr'], ['normal'],
      ['vtab', 23], ['htab', 18], ['print', 'WITHDRAW'],
    ]);
    const e = su.log.findIndex((c) => c[0] === 'print' && c[1] === 'ENEMY SHIPS WITHDRAWING FROM BATTLE');
    expect(su.log.slice(e - 4, e + 18)).toEqual([
      ['call', 3549], ['vtab', 21], ['htab', 1], ['inverse'], ['print', 'ENEMY SHIPS WITHDRAWING FROM BATTLE'], ['cr'],
      ['vtab', 22], ['htab', 1], ['poke', 0, 1], ['poke', 44, 83], ['poke', 45, 222], ['call', 3537], ['print', ' PLAYER:'], ['normal'],
      ['inverse'], ['vtab', 24], ['htab', 1], ['print', 'PURSUE ENEMY'], ['normal'], ['vtab', 24], ['htab', 15], ['print', 'END BATTLE'],
    ]);
  });

  it('fog\'s screen', () => {
    const su = setup({ rnd: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0.9, 0.05], screen: true }, (st) => basic(st));
    run(su, [SP, SP, SP]);
    const i = su.log.findIndex((c) => c[0] === 'print' && c[1] === 'FOG ROLLS IN. BATTLE OVER.');
    expect(su.log.slice(i - 4, i + 5)).toEqual([
      ['call', 3549], ['vtab', 21], ['htab', 1], ['inverse'], ['print', 'FOG ROLLS IN. BATTLE OVER.'], ['cr'], ['normal'], ['delay', 2500], ['call', 3549],
    ]);
  });
});

// ---- 9. After a battle ----------------------------------------------------------------------

describe('J: after a battle (step 9)', () => {
  it('a patrol goes back to the square it came from', () => {
    const su = setup({ rnd: BASIC_RND }, (st) => {
      fleet(st, 10, 0, 0, [20, 20], 20);
      fleet(st, 100, 1, 0, [20, 23], 15, { patrol: 1 });
    });
    run(su, BASIC_KEYS);
    expect(slotSquare(su.state, 1, 0)).toEqual([20, 23]);
  });

  it('the retreat: two squares away when it can, else round from the first direction', () => {
    const go = (prep: (st: StateBlock) => void) => {
      const su = setup({ rnd: BASIC_RND }, (st) => {
        basic(st);
        prep(st);
      });
      run(su, BASIC_KEYS);
      return slotSquare(su.state, 1, 0);
    };
    expect(go(() => {})).toEqual([23, 20]);
    // (23, 20) land: from (22, 20), d + 1 (south-east) (23, 21).
    expect(go((st) => LAND(st, 23, 20))).toEqual([23, 21]);
    // (22, 20) land: the first square from d + 1, (22, 21); then (23, 22).
    expect(go((st) => LAND(st, 22, 20))).toEqual([23, 22]);
    // From the first square back, its own square counts as a second (its own side's, water).
    expect(go((st) => {
      for (let x = 19; x <= 25; x++) for (let y = 17; y <= 23; y++) if (!(y === 20 && x >= 20 && x <= 22)) LAND(st, x, y);
    })).toEqual([21, 20]);
  });

  it('no first square back (rt 8): it stays, neither removed nor placed', () => {
    const su = setup({ rnd: BASIC_RND }, (st) => {
      basic(st);
      for (let x = 20; x <= 22; x++) for (let y = 19; y <= 21; y++) if (!(y === 20 && x <= 21)) LAND(st, x, y);
    });
    run(su, BASIC_KEYS);
    expect(slotSquare(su.state, 1, 0)).toEqual([21, 20]);
    expect(wrote(su, UD + 4 * 180)).toEqual([]);
  });

  it('a fleet withdrawn loses a third of its OP and its patrol; the moving side\'s keep theirs', () => {
    const su = setup({ rnd: BASIC_RND }, (st) => basic(st, {}, { patrol: 1, nation: 3 }));
    run(su, BASIC_KEYS);
    expect(su.state.peek(arr(3, 100))).toBe(3);
    expect(su.state.peek(arr(2, 10)) % 64).toBe(20);
  });

  it('withdrew is kept from the last battle when fog ends the next', () => {
    // Two battles: the first both withdraw (withdrew 1), the second fog: its fleets lose OP.
    const su = setup({ rnd: [...BASIC_RND, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.9, 0.05] }, (st) => {
      basic(st);
      fleet(st, 11, 0, 1, [40, 10], 20);
      fleet(st, 101, 1, 1, [41, 10], 15);
    });
    run(su, [RIGHT, SP, SP, SP, SP, SP, SP, SP]);
    expect(su.state.peek(arr(2, 101)) % 64).toBe(17);
  });

  it('the losses screens: the frame, the heading, each line, PRESS SPACE', () => {
    const su = setup({ rnd: BASIC_RND, screen: true }, (st) => basic(st));
    run(su, BASIC_KEYS);
    const i = su.log.findIndex((c) => c[0] === 'boxAt');
    expect(su.log.slice(i - 2, i + 32)).toEqual([
      ['home'], ['call', 3528], ['boxAt', 0, 0, 39, 23],
      ['vtab', 3], ['htab', 3], ['inverse'], ['poke', 0, 1], ['poke', 44, 83], ['poke', 45, 222], ['call', 3537],
      ['print', ' COMBAT UNITS:'], ['cr'], ['normal'],
      ['vtab', 5], ['htab', 3],
      ['poke', 0, 5], ['poke', 44, 133], ['poke', 45, 228], ['call', 3537], ['print', ' '],
      ['poke', 0, 20], ['poke', 44, 83], ['poke', 45, 222], ['call', 3537],
      ['print', ' '], ['poke', 0, 30], ['poke', 44, 83], ['poke', 45, 222], ['call', 3537],
      ['print', ' '], ['poke', 0, 10], ['poke', 44, 83], ['poke', 45, 222], ['call', 3537],
    ]);
    const j = su.log.findIndex((c) => c[0] === 'print' && c[1] === 'LOST ');
    expect(su.log.slice(j - 1, j + 7)).toEqual([
      ['print', ' '], ['print', 'LOST '], ['num', 9], ['print', '  '], ['vtab', 22], ['htab', 3], ['print', 'PRESS <SPACE> TO CONTINUE'], ['cr'],
    ]);
  });

  it('a leader\'s name is its champion\'s word; race 11 printed as 10; no race word from 22', () => {
    const su = setup({ rnd: [0, 0, 0, 0.99, 0, 0, 0.9, 0.5], screen: true }, (st) => {
      basic(st, { race: 11 }, { race: 22 });
      aboard(st, 227, 1, 100, 1, { type: 7, quality: 0 });
      st.poke(TU + 384 + 8, 4);
    });
    run(su, [SP, SP, SP]);
    const words = su.log.filter((c) => c[0] === 'poke' && c[1] === 0).map((c) => c[2]);
    expect(words).toContain(81);
    expect(words).toContain(40); // race 10's word
    expect(words).not.toContain(52); // race 22's
  });

  describe('the losses lists with 16, 17 and 33 units', () => {
    /** The enemy's 1-ship fleet sinks with n − 1 units aboard: n entries in list 0. */
    const sink = (n: number, screen = true) => {
      const su = setup({ rnd: [0, 0, 0, 0, 0, 0.9, 0.5], screen }, (st) => {
        fleet(st, 10, 0, 0, [20, 20], 30);
        fleet(st, 100, 1, 0, [21, 20], 1);
        for (let i = 1; i < n; i++) aboard(st, 100 + i, 1, 100, 10);
      });
      const r = run(su, [SP, SP, SP, SP]);
      return { su, r };
    };
    const rows = (su: Setup) => {
      const out: number[] = [];
      su.log.forEach((c, i) => {
        if (c[0] === 'vtab' && su.log[i + 1]?.[0] === 'htab' && su.log[i + 1]![1] === 3 && (c[1] as number) >= 5 && (c[1] as number) <= 21) out.push(c[1] as number);
      });
      return out;
    };
    it('16: one screen', () => {
      const { su, r } = sink(16);
      expect(r.waits).toEqual([LOSSES, LOSSES, OVER(0, 0)]);
      expect(rows(su)).toEqual([...Array.from({ length: 16 }, (_, i) => 5 + i), 5]);
      expect(entry(su.state, 0, 15)).toEqual([115, 10]);
    });
    it('17: two screens', () => {
      const { su, r } = sink(17);
      expect(r.waits).toEqual([LOSSES, LOSSES, LOSSES, OVER(0, 0)]);
      expect(rows(su)).toEqual([...Array.from({ length: 16 }, (_, i) => 5 + i), 5, 5]);
      expect(su.log.filter((c) => c[0] === 'boxAt')).toHaveLength(3);
    });
    it('33: entry 32 goes on at row 21 with no wait of its own', () => {
      const { su, r } = sink(33);
      expect(r.waits).toEqual([LOSSES, LOSSES, LOSSES, OVER(0, 0)]);
      expect(rows(su)).toEqual([...Array.from({ length: 16 }, (_, i) => 5 + i), ...Array.from({ length: 17 }, (_, i) => 5 + i), 5]);
    });
    it('headless: the same waits; a frame is $FCA7 = 39', () => {
      const { su, r } = sink(17, false);
      expect(r.waits).toEqual([LOSSES, LOSSES, LOSSES, OVER(0, 0)]);
      expect(wrote(su, 0xfca7)).toEqual([39, 39, 39]);
    });
    it('the losses\' wait takes space only', () => {
      const su = setup({ rnd: [0, 0, 0, 0, 0, 0.9, 0.5] }, (st) => {
        fleet(st, 10, 0, 0, [20, 20], 30);
        fleet(st, 100, 1, 0, [21, 20], 1);
      });
      const r = run(su, [RIGHT, 13, 65, SP]);
      expect(r.waits.slice(0, 5)).toEqual([LOSSES, LOSSES, LOSSES, LOSSES, LOSSES]);
    });
  });
});

// ---- 10. The end ----------------------------------------------------------------------------

describe('J: the end (step 10)', () => {
  it('MOVE: 4, no moved marks cleared, $09 = 4', () => {
    const su = setup({ rnd: BASIC_RND, screen: true }, (st) => basic(st, { moved: 1 }));
    const r = run(su, [RIGHT, SP, SP, SP, SP, RIGHT, SP]);
    expect(r.next).toBe(Module.Movement);
    expect(su.state.peek(arr(2, 10)) & 64).toBe(64);
    expect(su.log.slice(-7)).toEqual([['vtab', 21], ['htab', 9], ['print', 'MOVE'], ['normal'], ['poke', 9, 4], ['home'], ['call', 3528]]);
  });

  it('COMBAT: 6, the moved marks cleared, $09 = 6', () => {
    const su = setup({ rnd: BASIC_RND, screen: true }, (st) => basic(st, { moved: 1 }));
    const r = run(su, BASIC_KEYS);
    expect(r.next).toBe(Module.Combat);
    expect(su.state.peek(arr(2, 10)) & 64).toBe(0);
    expect(su.log.slice(-3)).toEqual([['poke', 9, 6], ['home'], ['call', 3528]]);
  });

  it('a computer moving side: no menu, 6', () => {
    const su = setup({ computer: [1, 1], rnd: [...BASIC_RND.slice(0, 10), 0.5, 0.5, 0.5, 0.9] }, (st) => basic(st));
    const r = run(su, [SP, SP]);
    expect(r.waits).toEqual([LOSSES, LOSSES]);
    expect(r.next).toBe(6);
  });
});

// ---- The menus ------------------------------------------------------------------------------

describe('J: the two-item menus (the arrow quirk)', () => {
  it('every move key switches the option; anything else leaves it', () => {
    const su = setup({ m: 0 }, (st) => {
      MAELSTROM(st, 30, 30);
      fleet(st, 45, 1, 1, [31, 30], 10);
    });
    const r = run(su, [RIGHT, RIGHT, 8, 10, 11, 74, 75, 77, 73, 106, 13, 65]);
    expect(r.waits.map((w) => (w as { selected: number }).selected)).toEqual([0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 1, 1, 1]);
    r.waits.forEach((w, i) => i > 0 && expect(w).not.toBe(r.waits[i - 1]));
  });

  it('a switch redraws the old option, then inverse and the new', () => {
    const su = setup({ m: 0, screen: true }, (st) => {
      MAELSTROM(st, 30, 30);
      fleet(st, 45, 1, 1, [31, 30], 10);
    });
    run(su, [RIGHT, 65]);
    expect(su.log.slice(-15)).toEqual([
      ['vtab', 23], ['htab', 18], ['poke', 0, 6], ['poke', 44, 83], ['poke', 45, 222], ['call', 3537], ['normal'],
      ['inverse'], ['vtab', 23], ['htab', 22], ['poke', 0, 7], ['poke', 44, 83], ['poke', 45, 222], ['call', 3537], ['normal'],
    ]);
  });
});

// ---- Headless, what J leaves, comparison mode -----------------------------------------------

describe('J: headless against a screen', () => {
  it('the same waits, draws, says and state block', () => {
    const prep = (st: StateBlock) => {
      basic(st);
      aboard(st, 120, 1, 100, 30);
      aboard(st, 227, 1, 100, 1, { type: 7, quality: 4 });
      MAELSTROM(st, 30, 30);
      fleet(st, 45, 1, 1, [31, 30], 10);
    };
    const keys = [RIGHT, SP, RIGHT, SP, SP, SP, SP, SP, SP, SP, SP];
    const a = setup({ screen: true }, prep);
    const b = setup({}, prep);
    const ra = run(a, keys);
    const rb = run(b, keys);
    expect(ra.waits).toEqual(rb.waits);
    expect(ra.next).toBe(rb.next);
    expect(a.draws()).toBe(b.draws());
    expect(a.said).toEqual(b.said);
    expect(a.state.bytes).toEqual(b.state.bytes);
    expect(b.writes.some(([x]) => x < 0xd000)).toBe(false);
  });
});

describe('J: what J leaves (the default battle)', () => {
  it('writes only the bytes the doc names', () => {
    const su = setup({ rnd: BASIC_RND }, (st) => basic(st));
    run(su, BASIC_KEYS);
    const allowed = new Set<number>([
      UN + 0, UN + 10, UN + 11, UN + 29, TU + 6, TU + 7, TU + 252, TU + 299,
      arr(0, 10), arr(1, 10), arr(2, 10), arr(5, 10),
      arr(0, 100), arr(1, 100), arr(2, 100), arr(3, 100), arr(5, 100), arr(8, 100), arr(9, 100),
      UD + 4 * 180, UD + 4 * 180 + 1, MAP + 70 * 20 + 21, MAP + 70 * 20 + 23, 0xfca7,
    ]);
    for (let a = NA + 230; a <= NA + 469; a++) allowed.add(a);
    const bad = [...new Set(su.writes.map(([a]) => a))].filter((a) => !allowed.has(a));
    expect(bad.map((a) => a.toString(16))).toEqual([]);
  });
});

describe('J: comparison mode', () => {
  it('rndKey(\'naval\', turn, side, bx, by) before every battle draw; no draw at a wait', () => {
    const su = setup({ keyed: true, rnd: BASIC_RND }, (st) => basic(st));
    run(su, BASIC_KEYS);
    const seq = su.ev.filter((e) => e[0] === 'rndKey' || e[0] === 'rnd');
    expect(seq).toHaveLength(22);
    for (let i = 0; i < 22; i += 2) {
      expect(seq[i]).toEqual(['rndKey', 'naval', 8, 0, 20, 20]);
      expect(seq[i + 1]![0]).toBe('rnd');
    }
  });

  it('no rndKey in the classic game; the waits draw nothing', () => {
    const su = setup({ rnd: BASIC_RND }, (st) => basic(st));
    expect(su.ctx.rndKey).toBeUndefined();
    const r = run(su, [RIGHT, RIGHT, 65, 13, ...BASIC_KEYS]);
    expect(r.next).toBe(6);
    expect(su.draws()).toBe(11);
  });
});

// ---- The FAC cases --------------------------------------------------------------------------

describe('J: the formulas (FAC cases)', () => {
  it('No × (6 ÷ 5) stored: 5 → 6 (so Nm 6 is not above it)', () => {
    expect(sixFifths(5)).toBe(6);
    expect(sixFifths(10)).toBe(12);
  });
  it('INT(100 × (H ÷ t)): 1 of 5 is 19, 2 of 10 is 19 (JavaScript 20)', () => {
    expect(hitPercent(1, 5)).toBe(19);
    expect(hitPercent(2, 10)).toBe(19);
    expect(Math.floor(100 * (1 / 5))).toBe(20);
  });
  it('INT(t × (pct ÷ 300)): pct 50, t 12 is 1 (JavaScript 2)', () => {
    expect(cargoLoss(12, 50)).toBe(1);
  });
  it('INT(t × (keep ÷ 10)): 10 at 7 is 6, 5 at 6 is 2', () => {
    expect(keptShips(10, 7)).toBe(6);
    expect(keptShips(5, 6)).toBe(2);
  });
  it('INT(OP × (2 ÷ 3)): 3 is 1, 6 is 3', () => {
    expect(twoThirds(3)).toBe(1);
    expect(twoThirds(6)).toBe(3);
    expect(twoThirds(26)).toBe(17);
  });
  it('1 + INT(hitsM × (dealt ÷ hitsO)): 3, 1, 3 is 1 (JavaScript 2)', () => {
    expect(scaledHits(3, 1, 3)).toBe(1);
  });
  it('the strength: two stores', () => {
    expect(strengthOf(1, strengthBaseOf(0, 0))).toBe(0.5500000000465661);
    expect(strengthOf(1, strengthBaseOf(0, 1))).toBe(0.5449999999254942);
    expect(strengthBaseOf(2, 3)).toBe(83.5);
  });
  it('the sums rounded at each addition', () => {
    const s = addStrength(1, 0.5500000000465661);
    expect(s).toBe(fac(0.5500000000465661).add(1).st());
    expect(addStrength(s, 0.5500000000465661)).toBe(fac(0.5500000000465661).add(s).st());
  });
  it('100 × (Sm ÷ So) with the fix: 2 of 13; without, 100 × INT', () => {
    expect(oddsRatio(2, 13, true)).toBe(15.384615384042263);
    expect(oddsRatio(27, 13, false)).toBe(200);
    expect(oddsRatio(12, 13, false)).toBe(0);
  });
  it('So × (tenths ÷ 10): 3 at 9 is 2.7000000001862645', () => {
    expect(withdrawLimit(3, 9)).toBe(2.7000000001862645);
  });
  it('k × RND stored', () => {
    expect(timesRnd(0.5, 100)).toBe(50);
    expect(timesRnd(0.25, 10)).toBe(2.5);
  });
  it('in J: Nm 6 against No 5 takes the extra hit (the FAC unrounded, 25(c))', () => {
    const su = setup({ rnd: BASIC_RND }, (st) => {
      fleet(st, 10, 0, 0, [20, 20], 6);
      fleet(st, 100, 1, 0, [21, 20], 5);
    });
    run(su, [SP, SP, SP]);
    // hitBase 1, more 1 (6 is above the FAC 5 × (6 ÷ 5)), class 4: hitsO 1 + 1, +1: 3 of 5.
    expect(wrote(su, arr(0, 100))[0]).toBe(2);
  });
  it('in J: troops aboard a fleet hit 1 of 5 lose INT(t × (19 ÷ 300))', () => {
    const su = setup({ rnd: [0, 0, 0, 0, 0] }, (st) => {
      fleet(st, 10, 0, 0, [20, 20], 6, { quality: 0 });
      fleet(st, 100, 1, 0, [21, 20], 10, { quality: 0 });
      aboard(st, 120, 1, 100, 200);
    });
    run(su, [SP, SP, SP, SP, SP, SP]);
    // hitBase 1, class 1 (4.3 ÷ 6.5): hitsO 1, +1 = 2 of 10: pct 19 (JavaScript 20); the troops
    // lose INT(200 × (19 ÷ 300)) = 12 (JavaScript, with pct 20: 13).
    expect(hitPercent(2, 10)).toBe(19);
    expect(cargoLoss(200, 19)).toBe(12);
    expect(wrote(su, arr(0, 120))[0]).toBe(188);
  });
});



// ---- Tests added for the mutation run's survivors -------------------------------------------

describe('J: more cases (from the mutation run)', () => {
  const patrolTo = (patrolAt: [number, number], prep: (st: StateBlock) => void = () => {}) => {
    const su = setup({ rnd: BASIC_RND }, (st) => {
      fleet(st, 10, 0, 0, [20, 20], 20);
      fleet(st, 100, 1, 0, patrolAt, 15, { patrol: 1 });
      prep(st);
    });
    run(su, BASIC_KEYS);
    const xs = su.writes.filter(([a, v]) => a === UD + 4 * 180 && v !== 255).map(([, v]) => v);
    const ys = su.writes.filter(([a, v]) => a === UD + 4 * 180 + 1 && v !== 255).map(([, v]) => v);
    return [xs[0], ys[0]];
  };

  it('the patrol\'s direction: diagonal (south-west) and nearly vertical (dy = 2 dx: diagonal)', () => {
    expect(patrolTo([17, 23])).toEqual([19, 21]);
    expect(patrolTo([21, 22])).toEqual([21, 21]);
    expect(patrolTo([22, 20])).toEqual([21, 20]);
  });

  it('directions past 8: −1 is direction 9, (−1, 3)', () => {
    // From the north (direction 1): 1, 2, 8 and 3 land; the fifth try is 1 − 2 = −1, direction 9.
    expect(patrolTo([20, 17], (st) => {
      LAND(st, 20, 19);
      LAND(st, 21, 19);
      LAND(st, 19, 19);
      LAND(st, 21, 20);
    })).toEqual([19, 23]);
  });

  it('a square with 10 units of the patrol\'s side is not free; 9 is', () => {
    const many = (count: number) => (st: StateBlock) => {
      for (let i = 0; i < count; i++) unit(st, 150 + i, { type: 0, owner: 1, slot: 20 + i, at: [21, 20] });
    };
    expect(patrolTo([23, 20], many(10))).toEqual([21, 21]);
    expect(patrolTo([23, 20], many(9))).toEqual([21, 20]);
  });

  it('a patrol\'s own side beside it does not hem it in; nor a moving unit that is not a fleet', () => {
    const su = setup({ fixes: { 'patrol-hemmed': true }, rnd: BASIC_RND }, (st) => {
      fleet(st, 10, 0, 0, [20, 20], 20);
      fleet(st, 100, 1, 0, [23, 20], 15, { patrol: 1 });
      unit(st, 31, { type: 0, owner: 0, slot: 10, at: [24, 21] }); // the zone of control, no fleet
      fleet(st, 101, 1, 5, [24, 20], 5); // its own side's fleet: not counted
    });
    expect(run(su, BASIC_KEYS).waits.length).toBe(6);
    expect(wrote(su, arr(8, 100))[0]).toBe(23);
  });

  it('tile codes below 21 are water; 21 is not by its tile', () => {
    expect(patrolTo([23, 20], (st) => setTile(st, 21, 20, 20))).toEqual([21, 20]);
    expect(patrolTo([23, 20], (st) => setTile(st, 21, 20, 21))).toEqual([21, 21]);
  });

  it('terrain 7 in country 27 is not water; in another country it is (columns past 39: +255)', () => {
    const sea7 = (country: number) => (st: StateBlock) => {
      setTerrain(st, 46, 20, 7);
      st.poke(COUNTRY_DATA + 255, country);
    };
    const go = (prep: (st: StateBlock) => void) => {
      const su = setup({ rnd: BASIC_RND }, (st) => {
        fleet(st, 10, 0, 0, [45, 20], 20);
        fleet(st, 100, 1, 0, [48, 20], 15, { patrol: 1 });
        prep(st);
      });
      run(su, BASIC_KEYS);
      return su.writes.filter(([a, v]) => a === UD + 4 * 180 + 1 && v !== 255).map(([, v]) => v)[0];
    };
    expect(go(sea7(31))).toBe(21);
    expect(go(sea7(7 * 32 + 5))).toBe(20); // country 5
    expect(go(sea7(7 * 32 + 30))).toBe(21); // a code of 30: country 27
  });

  it('a lookup ending at a code of 30 leaves base 27 (the stray read at 27 + j)', () => {
    const reads: number[] = [];
    const su2 = setup({ strayRead: (a) => { reads.push(a); return 0; } }, (st) => {
      fleet(st, 10, 0, 0, [20, 1], 20);
      fleet(st, 100, 1, 0, [23, 1], 15, { patrol: 1 });
      fleet(st, 12, 0, 17, [40, 10], 20);
      st.poke(TU + 332, 20);
      st.poke(COUNTRY_DATA, 30); // y 1 < 16: stops at the 30: country 27, base 27, k 16
    });
    run(su2);
    expect(reads).toContain(27 + 17);
  });

  it('a slot with a fleet with no ships is picked again', () => {
    const su = setup({ rnd: [0, 0, 0, 0.5, 0, 0, 0, 0, 0, 0, 0.9, 0.05] }, (st) => {
      fleet(st, 10, 0, 0, [20, 20], 20);
      fleet(st, 11, 0, 1, [20, 20], 0);
      fleet(st, 100, 1, 0, [21, 20], 15);
    });
    run(su, [SP, SP, SP]);
    // The moving side's pick: 0.5 of 2 is fleet 11 (no ships), so again: 0, fleet 10.
    expect(wrote(su, arr(0, 11))).toEqual([]);
    expect(wrote(su, arr(0, 10))[0]).toBe(16);
  });

  it('the last slot TU+332 is looked at', () => {
    const su = setup({ rnd: BASIC_RND }, (st) => {
      fleet(st, 10, 0, 5, [20, 20], 20);
      fleet(st, 100, 1, 0, [21, 20], 15);
    });
    expect(run(su, BASIC_KEYS).waits.length).toBe(6);
  });

  it('a square listed with 12 units: only 11 into UN+0 … UN+10', () => {
    const su = setup({ rnd: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0.9, 0.05] }, (st) => {
      basic(st);
      for (let i = 0; i < 11; i++) unit(st, 30 + i, { type: 0, owner: 0, slot: 1 + i, at: [20, 20] });
    });
    run(su, [SP, SP, SP]);
    expect(wrote(su, UN + 11)).toEqual([]);
    expect(wrote(su, UN + 10).length).toBeGreaterThan(0);
  });

  it('two squares remembered: a third fleet in the second square is no new battle', () => {
    const su = setup({}, (st) => {
      fleet(st, 10, 0, 0, [20, 20], 20);
      fleet(st, 11, 0, 1, [30, 30], 20);
      fleet(st, 12, 0, 2, [30, 30], 20);
    });
    run(su);
    expect(su.writes.filter(([a, v]) => a >= TU + 252 && a < TU + 262 && v !== 255).map(([, v]) => v)).toEqual([10, 11]);
  });

  it('Whitestone moving reads its units from its own slot list (side 0\'s slot empty)', () => {
    const su = setup({ m: 1, rnd: BASIC_RND }, (st) => {
      fleet(st, 10, 0, 0, [21, 20], 15);
      fleet(st, 100, 1, 3, [20, 20], 20);
    });
    expect(run(su, BASIC_KEYS).waits.length).toBe(6);
  });

  it('comparison mode: the battle\'s square in the key, x then y', () => {
    const su = setup({ keyed: true, rnd: BASIC_RND }, (st) => {
      fleet(st, 10, 0, 0, [20, 25], 20);
      fleet(st, 100, 1, 0, [21, 25], 15);
    });
    run(su, BASIC_KEYS);
    expect(su.ev.find((e) => e[0] === 'rndKey')).toEqual(['rndKey', 'naval', 8, 0, 20, 25]);
  });

  it('the waits\' fields, in their order', () => {
    const su = setup({ rnd: BASIC_RND }, (st) => basic(st));
    const r = run(su, BASIC_KEYS);
    expect(JSON.stringify(r.waits[0])).toBe('{"kind":"menu","title":"HIGHLORD PLAYER","options":["CONTINUE BATTLE","WITHDRAW"],"selected":0,"at":[20,20],"side":0}');
    expect(JSON.stringify(r.waits[3])).toBe('{"kind":"space","screen":"naval losses"}');
    expect(JSON.stringify(r.waits[5])).toBe('{"kind":"menu","title":"NAVAL COMBAT OVER","options":["COMBAT","MOVE"],"selected":0,"side":0}');
  });

  it('a fleet at the map\'s east edge: the square past it is off the map, not the next row', () => {
    const su = setup({ m: 0 }, (st) => {
      MAELSTROM(st, 0, 31); // what x 70 of row 30 would read
      fleet(st, 45, 1, 1, [69, 30], 10);
    });
    expect(run(su).waits).toEqual([]);
  });

  it('a Maelstrom cargo of exactly 10 troops is damaged; the fixed list stops at cargoCount', () => {
    const su = setup({ m: 1, rnd: [0.5, 0.5], fixes: { 'maelstrom-cargo': true } }, (st) => {
      MAELSTROM(st, 30, 30);
      fleet(st, 40, 1, 2, [30, 30], 10);
      aboard(st, 50, 1, 40, 10);
      st.poke(TU + 263, 64); // past the list: not damaged
      unit(st, 64, { troops: 20 });
    });
    run(su);
    expect(ships(su.state, 50)).toBe(keptShips(10, 7));
    expect(ships(su.state, 64)).toBe(20);
  });

  it('a sunk fleet loses its item; troops above 255 keep their high bit', () => {
    const su = setup({ rnd: [0, 0, 0, 0, 0] }, (st) => {
      fleet(st, 10, 0, 0, [20, 20], 6, { quality: 0 });
      fleet(st, 100, 1, 0, [21, 20], 10, { quality: 0 });
      aboard(st, 120, 1, 100, 300);
    });
    run(su, [SP, SP, SP, SP, SP, SP]);
    // INT(300 × (19 ÷ 300)) = 18 (JavaScript 19).
    expect(cargoLoss(300, 19)).toBe(18);
    expect(wrote(su, arr(0, 120))[0]).toBe(282 - 256);
    expect(wrote(su, arr(1, 120))[0]).toBe(128);
    const s2 = setup({ rnd: [0, 0, 0, 0, 0] }, (st) => {
      fleet(st, 10, 0, 0, [20, 20], 30);
      fleet(st, 100, 1, 0, [21, 20], 1, { item: 3, quality: 2 });
    });
    run(s2, [SP, SP, SP]);
    expect(s2.state.peek(arr(1, 100))).toBe(30);
  });

  it('race is the low five bits of U4', () => {
    const su = setup({ rnd: BASIC_RND, screen: true }, (st) => basic(st, {}, { race: 32 + 3 }));
    run(su, BASIC_KEYS);
    const words = su.log.filter((c) => c[0] === 'poke' && c[1] === 0).map((c) => c[2]);
    expect(words).toContain(33);
    expect(words).not.toContain(65);
  });

  it('the moving side\'s loss line blanks row 24, then row 23', () => {
    const su = setup({ rnd: BASIC_RND, screen: true }, (st) => basic(st));
    run(su, BASIC_KEYS);
    const i = su.log.findIndex((c) => c[0] === 'spc' && su.log[su.log.indexOf(c) - 2]?.[1] === 24);
    expect(su.log.slice(i - 2, i + 8)).toEqual([
      ['vtab', 24], ['htab', 1], ['spc', 37], ['vtab', 24], ['htab', 1],
      ['vtab', 23], ['htab', 1], ['spc', 37], ['vtab', 23], ['htab', 1],
    ]);
  });
});

describe('J: more rounds and screens (from the mutation run)', () => {
  it('round 2 always follows round 1, whatever its roll; a third at 4.9 not 5.5; fog at 7', () => {
    const a = setup({ rnd: [0, 0, 0, 0, 0.9, 0, 0, 0, 0, 0.55, 0.07] }, (st) => basic(st));
    run(a, [SP, SP, SP]);
    expect(a.said).toEqual(['COMBAT ROUND: 1', 'COMBAT ROUND: 2', 'FOG ROLLS IN. BATTLE OVER.']);
  });

  it('a Draconian (type 8) aboard loses troops (no draw); a unit losing none shows NO LOSSES', () => {
    const su = setup({ rnd: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0.9, 0.05], screen: true }, (st) => {
      basic(st);
      aboard(st, 121, 1, 100, 30, { type: 8 });
      aboard(st, 122, 1, 100, 2);
    });
    run(su, [SP, SP, SP]);
    expect(wrote(su, arr(0, 121))[0]).toBe(27);
    expect(su.draws()).toBe(11);
    expect(su.log.some((c) => c[0] === 'print' && c[1] === 'NO LOSSES')).toBe(true);
    const lost = su.log.findIndex((c) => c[0] === 'print' && c[1] === ' LOST ');
    expect(su.log[lost + 1]).toEqual(['num', 5]);
  });

  it('a non-fleet in the battle square is not one of its fleets; a moving fleet beside it is not an enemy', () => {
    const su = setup({ rnd: BASIC_RND }, (st) => {
      basic(st);
      unit(st, 31, { type: 3, owner: 0, slot: 1, at: [20, 20] });
      fleet(st, 11, 0, 2, [19, 20], 5);
      fleet(st, 101, 1, 2, [40, 40], 5);
    });
    run(su, BASIC_KEYS);
    expect(wrote(su, TU + 300)).toEqual([]);
    expect(wrote(su, TU + 7)).not.toContain(101);
  });

  it('class 6 with more ships: no extra hit for the numbers', () => {
    const su = setup({}, (st) => {
      fleet(st, 10, 0, 0, [20, 20], 30);
      fleet(st, 100, 1, 0, [21, 20], 15, { quality: 0 });
    });
    su.ctx.rnd = () => 0;
    run(su, BASIC_KEYS);
    // 26.5 against 9.25: class 6; hitsO 4 + 2, +1.
    expect(wrote(su, arr(0, 100))[0]).toBe(8);
  });

  it('the other side\'s hits capped at its ships: the moving side\'s half, then scaled by what sank', () => {
    const su = setup({ rnd: [0.9, 0.9, 0, 0] }, (st) => {
      fleet(st, 10, 0, 0, [20, 20], 30);
      fleet(st, 100, 1, 0, [21, 20], 4);
      fleet(st, 101, 1, 1, [21, 21], 4);
    });
    run(su, Array(12).fill(SP));
    // Class 7, hitsO 4 + 3 + 1 = 8 = No: hitsM INT(8 ÷ 2) = 4; +1: 9 and 5. Fleet 100 sinks (4):
    // hitsM = 1 + INT(5 × (4 ÷ 9)) = 3.
    expect(wrote(su, arr(0, 10))[0]).toBe(27);
  });

  it('the moving side\'s hits capped at its ships: the other side\'s half', () => {
    const su = setup({}, (st) => {
      fleet(st, 10, 0, 0, [20, 20], 4, { quality: 0 });
      fleet(st, 100, 1, 0, [21, 20], 30);
    });
    su.ctx.rnd = () => 0;
    run(su, Array(12).fill(SP));
    // Class 1: hitsM 1 + 3 = 4 = Nm: hitsO INT(4 ÷ 2) = 2; +1: 3.
    expect(wrote(su, arr(0, 100))[0]).toBe(27);
  });

  it('withdrew is not worked out after fog (UN+11 left 1 by F): the other side keeps its OP', () => {
    const su = setup({ rnd: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0.9, 0.05] }, (st) => {
      basic(st);
      st.poke(UN + 11, 1);
    });
    run(su, [SP, SP, SP]);
    expect(su.state.peek(arr(2, 100)) % 64).toBe(26);
  });

  it('a fleet whose square is in the same column as where it came from still goes back', () => {
    const su = setup({ rnd: BASIC_RND }, (st) => {
      fleet(st, 10, 0, 0, [20, 20], 20);
      fleet(st, 100, 1, 0, [20, 24], 15, { patrol: 1 });
    });
    run(su, BASIC_KEYS);
    expect(slotSquare(su.state, 1, 0)).toEqual([20, 24]);
  });

  it('16 entries: one frame for the list, none more', () => {
    const su = setup({ rnd: [0, 0, 0, 0, 0], screen: true }, (st) => {
      fleet(st, 10, 0, 0, [20, 20], 30);
      fleet(st, 100, 1, 0, [21, 20], 1);
      for (let i = 1; i < 16; i++) aboard(st, 100 + i, 1, 100, 10);
    });
    run(su, [SP, SP, SP]);
    expect(su.log.filter((c) => c[0] === 'boxAt')).toHaveLength(2);
  });

  it('unit 254 on the map has its moved mark cleared', () => {
    // In slot 254 (U7 254: on the map).
    const su = setup({}, (st) => unit(st, 254, { type: 0, owner: 0, slot: 254, at: [5, 5], moved: 1, op: 9 }));
    run(su);
    expect(su.state.peek(arr(2, 254))).toBe(9);
  });

  it('a computer moving side: the moved marks cleared at the end', () => {
    const su = setup({ computer: [1, 1], rnd: [...BASIC_RND.slice(0, 10), 0.5, 0.5, 0.5, 0.9] }, (st) => basic(st, { moved: 1 }));
    run(su, [SP, SP]);
    expect(su.state.peek(arr(2, 10)) & 64).toBe(0);
  });

  it('the screen around a battle: each strength\'s cursor; the map afresh at the last fleet hit', () => {
    const su = setup({ rnd: BASIC_RND, screen: true }, (st) => basic(st));
    run(su, BASIC_KEYS);
    const c = su.log.findIndex((x, i) => x[0] === 'call' && x[1] === 3534 && su.log[i - 2]![2] === 20 && su.log[i - 1]![2] === 20 && i > 20);
    expect(su.log.slice(c, c + 7)).toEqual([['call', 3534], ['poke', 8, 20], ['poke', 9, 20], ['call', 3492], ['poke', 8, 21], ['poke', 9, 20], ['call', 3492]]);
    const afresh = su.log.flatMap((x, i) => (x[0] === 'poke' && x[1] === 3225 ? [i] : []));
    expect(afresh).toHaveLength(2);
    expect(su.log.slice(afresh[1]! + 5, afresh[1]! + 8)).toEqual([['poke', 8, 21], ['poke', 9, 20], ['call', 3534]]);
    // Before the choices: 8.3's clear and inverse, then 8.5's clear.
    const p = su.log.findIndex((x) => x[0] === 'print' && x[1] === ' PLAYER:');
    expect(su.log.slice(p - 12, p - 6)).toEqual([['call', 3549], ['vtab', 21], ['htab', 1], ['inverse'], ['call', 3549], ['inverse']]);
  });

  it('the end menu after a clear', () => {
    const su = setup({ rnd: BASIC_RND, screen: true }, (st) => basic(st));
    run(su, BASIC_KEYS);
    const i = su.log.findIndex((x) => x[0] === 'print' && x[1] === 'COMBAT');
    expect(su.log[i - 4]).toEqual(['call', 3549]);
  });

  it('the Maelstrom: centred before the roll, cleared after it', () => {
    const su = setup({ m: 1, rnd: [0.75, 0.25, 0.5], screen: true }, (st) => {
      MAELSTROM(st, 30, 30);
      fleet(st, 40, 1, 2, [30, 30], 10);
    });
    run(su);
    const w = su.log.findIndex((x) => x[0] === 'call' && x[1] === 3534 && su.log.indexOf(x) > 13);
    expect(su.log.slice(w - 2, w + 4)).toEqual([['poke', 8, 30], ['poke', 9, 30], ['call', 3534], ['poke', 8, 30], ['poke', 9, 30], ['call', 3492]]);
    const placed = su.log.findIndex((x) => x[0] === 'map.changedSquare' && x.length === 1);
    expect(su.log.slice(placed + 1, placed + 3)).toEqual([['call', 3531], ['call', 3549]]);
  });

  it('a computer staying: the clear before its pursuit roll is made all the same', () => {
    const su = setup({ computer: [0, 1], screen: true, rnd: [...BASIC_RND, 0.99, 0.5, 0, 0, 0, 0, 0.9, 0.05] }, (st) => basic(st, {}, { troops: 40 }));
    run(su, [RIGHT, SP, SP, SP, SP]);
    const i = su.log.findIndex((x) => x[0] === 'print' && x[1] === 'WITHDRAW' && su.log.indexOf(x) > 0 && su.log.slice(0, su.log.indexOf(x)).some((y) => y[0] === 'print' && y[1] === 'WITHDRAW'));
    expect(su.log.slice(i + 1, i + 4)).toEqual([['cr'], ['normal'], ['call', 3549]]);
  });
});

describe('J: review fixes', () => {
  it('in J: the moving side\'s hits rescaled, 1 + INT(3 × (1 ÷ 3)) = 1 (JavaScript 2)', () => {
    // 10 ships (quality 2) against 1 + 8: class 4 (9.5 against 8.65), hitBase 2, neither side
    // more by 6 to 5: hitsO 2 and hitsM 2, +1: 3 and 3. The 1-ship fleet (the first listed)
    // sinks: dealt 1 < 3, so hitsM = 1 + INT(3 × (1 ÷ 3)) = 1.
    expect(scaledHits(3, 1, 3)).toBe(1);
    const su = setup({ rnd: [0, 0, 0, 0] }, (st) => {
      fleet(st, 10, 0, 0, [20, 20], 10);
      fleet(st, 100, 1, 0, [21, 20], 1);
      fleet(st, 101, 1, 1, [21, 21], 8);
    });
    run(su, Array(12).fill(SP));
    expect(wrote(su, arr(0, 100))[0]).toBe(0);
    expect(wrote(su, arr(0, 10))[0]).toBe(9);
  });

  it('adding a loss with no entry free or matching: e keeps the last entry found (39)', () => {
    // Two 1-ship fleets with 20 units aboard each sink in rounds 1 and 2: 42 additions to list 0.
    const su = setup({ rnd: [0, 0, 0, 0, 0, 0, 0, 0, 0] }, (st) => {
      fleet(st, 10, 0, 0, [20, 20], 30);
      fleet(st, 100, 1, 0, [21, 20], 1);
      fleet(st, 150, 1, 1, [21, 21], 1);
      for (let i = 1; i <= 20; i++) aboard(st, 100 + i, 1, 100, 10);
      for (let i = 1; i <= 20; i++) aboard(st, 150 + i, 1, 150, 10);
    });
    const r = run(su, [SP, SP, SP, SP]);
    expect(r.next).toBe(6);
    expect(entry(su.state, 0, 21)).toEqual([150, 1]);
    expect(entry(su.state, 0, 38)).toEqual([167, 10]);
    // 168 fills entry 39; 169 and 170 find nothing: e stays 39, and the losses add up there.
    expect(entry(su.state, 0, 39)).toEqual([170, 30]);
  });

  it('a drift past x 69: placed at x 70 (left at (255, 17)) with no changedSquare', () => {
    const su = setup({ m: 1, screen: true, rnd: [0.75, 0.25, ...Array(11).fill(0.5)] }, (st) => {
      MAELSTROM(st, 30, 30);
      fleet(st, 40, 1, 2, [30, 30], 10);
      for (let x = 60; x <= 69; x++) MAELSTROM(st, x, 17);
    });
    run(su);
    expect(su.draws()).toBe(13);
    // placeUnit writes the row and stops at a column past maxX: (255, 17).
    expect(slotSquare(su.state, 1, 2)).toEqual([255, 17]);
    const i = su.log.findIndex((c, k) => c[0] === 'poke' && c[1] === 8 && c[2] === 70 && su.log[k + 3]?.[1] === 235);
    expect(su.log.slice(i, i + 6)).toEqual([['poke', 8, 70], ['poke', 9, 17], ['poke', 251, 1], ['poke', 235, 2], ['call', 3531], ['call', 3549]]);
  });
});

describe('J: the interception\'s measuring point (from)', () => {
  /** naval.md's example: the battle at (48, 39); Highlord fleets 52, 51 at (48, 42), 50, 49 at (49, 42). */
  const example = (st: StateBlock) => {
    fleet(st, 150, 1, 0, [48, 39], 20);
    // The search tries the higher slot first (equal distances keep that order): 52, 51, 50, 49.
    fleet(st, 52, 0, 3, [48, 42], 5, { patrol: 1 });
    fleet(st, 51, 0, 2, [48, 42], 5); // not on patrol
    fleet(st, 50, 0, 1, [49, 42], 5, { patrol: 1 });
    fleet(st, 49, 0, 0, [49, 42], 5, { patrol: 1 });
  };
  const places = (su: Setup, slot: number) =>
    su.writes.filter(([a, v]) => (a === UD + 4 * slot || a === UD + 4 * slot + 1) && v !== 255).map(([, v]) => v);

  it('the example: 52 sails up, then 51 (dist 0 from 52\'s square); 50 and 49 are adjacent to it and stay', () => {
    const su = setup({ m: 1 }, example);
    const r = run(su);
    expect(r.waits.length).toBe(1);
    // The search's order: 52, 51, 50, 49 (each joining fleet's U8 written in turn; the battle's
    // losses come after).
    expect(su.writes.filter(([a]) => a >= arr(8, 49) && a <= arr(8, 52)).map(([a]) => a - arr(8, 0)).slice(0, 4)).toEqual([52, 51, 50, 49]);
    expect(wrote(su, arr(8, 51))[0]).toBe(48);
    expect(places(su, 3).slice(0, 2).sort()).toEqual([40, 48]);
    expect(places(su, 2).slice(0, 2).sort()).toEqual([40, 48]);
    expect(places(su, 1)).toEqual([]);
    expect(places(su, 0)).toEqual([]);
    expect(wrote(su, arr(8, 50))).toEqual([49]);
    expect(wrote(su, arr(9, 50))).toEqual([42]);
    expect(wrote(su, arr(8, 49))).toEqual([49]);
    expect(wrote(su, arr(9, 51))).toEqual([42]);
    // The battle has the two fleets that sailed up.
    expect([...wrote(su, TU + 6).slice(-1), ...wrote(su, TU + 7).slice(-1)].sort()).toEqual([51, 52]);
    expect(wrote(su, TU + 8)).toEqual([]);
  });

  it('a fleet whose patrol finds no water still moves the point to its square', () => {
    // 52's way to the battle is land all round (its water search fails); 51 then measures from
    // (48, 42): dist 0, and its own search fails too; 50 and 49, dist 1, join where they stand.
    const su = setup({ m: 1 }, (st) => {
      example(st);
      for (let x = 47; x <= 49; x++) for (let y = 38; y <= 40; y++) if (!(x === 48 && y === 39)) LAND(st, x, y);
    });
    run(su);
    expect(places(su, 3)).toEqual([]);
    expect(places(su, 2)).toEqual([]);
    expect(wrote(su, arr(8, 52))).toEqual([]);
    expect(wrote(su, arr(8, 50))).toEqual([49]);
  });

  it('the retreat\'s direction is from the battle towards the fleet\'s own square (diagonal: south-east, two squares)', () => {
    const su = setup({ rnd: BASIC_RND }, (st) => {
      fleet(st, 10, 0, 0, [20, 20], 20);
      fleet(st, 100, 1, 0, [21, 21], 15);
    });
    run(su, BASIC_KEYS);
    expect(slotSquare(su.state, 1, 0)).toEqual([23, 23]);
  });
});


// ---- 25(c): the hit comparisons against the unrounded FAC (docs/rules/naval.md, 6.4) -------------

describe('J: the 6 to 5 comparisons (FCOMP against the unrounded FAC)', () => {
  it('exceedsSixFifths: 30 against 25 is above, 29 is not, 31 is', () => {
    expect(exceedsSixFifths(30, 25)).toBe(true);
    expect(exceedsSixFifths(29, 25)).toBe(false);
    expect(exceedsSixFifths(31, 25)).toBe(true);
  });
  it('exceedsSixFifths: 24 against 20 is the edge; 23 is not above, 26 is', () => {
    expect(exceedsSixFifths(24, 20)).toBe(true);
    expect(exceedsSixFifths(23, 20)).toBe(false);
    expect(exceedsSixFifths(26, 20)).toBe(true);
  });
  it('exceedsSixFifths: every multiple of 5 up to 100, the 6 to 5 count and one either side', () => {
    for (let no = 5; no <= 100; no += 5) {
      const edge = (no * 6) / 5;
      expect(exceedsSixFifths(edge, no), `${edge} v ${no}`).toBe(true);
      expect(exceedsSixFifths(edge - 1, no), `${edge - 1} v ${no}`).toBe(false);
      expect(exceedsSixFifths(edge + 1, no), `${edge + 1} v ${no}`).toBe(true);
    }
  });
  it('exceedsSixFifths: where No is not a multiple of 5 it is the stored comparison', () => {
    for (let no = 1; no <= 120; no++) {
      if (no % 5 === 0) continue;
      for (let nm = 1; nm <= 160; nm++) expect(exceedsSixFifths(nm, no), `${nm} v ${no}`).toBe(nm > sixFifths(no));
    }
  });

  it('exceedsSixFifths: No 1 to 300, Nm 1 to 400: it differs from the stored product in the 60 exact pairs only', () => {
    let differ = 0;
    for (let no = 1; no <= 300; no++) {
      for (let nm = 1; nm <= 400; nm++) {
        if (exceedsSixFifths(nm, no) === nm > sixFifths(no)) continue;
        differ++;
        expect(no % 5 === 0 && nm === (no * 6) / 5, `${nm} v ${no}`).toBe(true);
      }
    }
    expect(differ).toBe(60);
  });

  // One round, every random number 0; both fixes on so the moving side with 5/6 of the ships is
  // still in the odds class 4 (equal quality: the ratio 83 is above 60). Returns the ships the
  // other side and the moving side lose in round 1.
  const round = (nm: number, no: number, qm = 2, qo = 2): [number, number] => {
    const su = setup({ fixes: { 'sea-odds': true, 'sea-hits': true } }, (st) => {
      fleet(st, 10, 0, 0, [20, 20], nm, { quality: qm });
      fleet(st, 100, 1, 0, [21, 20], no, { quality: qo });
    });
    su.ctx.rnd = () => 0;
    run(su, BASIC_KEYS);
    return [no - wrote(su, arr(0, 100))[0]!, nm - wrote(su, arr(0, 10))[0]!];
  };
  const base = (n: number) => Math.floor(1 + n / 10);

  it('the moving side with N × 6 ÷ 5 ships against N, N from 5 to 100: the other side takes the extra hit', () => {
    for (let n = 5; n <= 100; n += 5) {
      const nm = (n * 6) / 5;
      // class 4: hitsO = base(Nm) + more, +1; hitsM = base(No) + more', +1.
      expect(round(nm, n), `${nm} v ${n}`).toEqual([base(nm) + 1 + 1, base(n) + 0 + 1]);
    }
  });
  it('the moving side with N ships against N × 6 ÷ 5: it takes the extra hit', () => {
    for (let n = 5; n <= 100; n += 5) {
      const no = (n * 6) / 5;
      expect(round(n, no), `${n} v ${no}`).toEqual([base(n) + 0 + 1, base(no) + 1 + 1]);
    }
  });
  it('one ship either side of the 6 to 5 count: 29 and 31 against 25; 24 and 26 against 20', () => {
    expect(round(29, 25)).toEqual([base(29) + 0 + 1, base(25) + 0 + 1]);
    expect(round(31, 25)).toEqual([base(31) + 1 + 1, base(25) + 0 + 1]);
    expect(round(23, 20)).toEqual([base(23) + 0 + 1, base(20) + 0 + 1]);
    expect(round(24, 20)).toEqual([base(24) + 1 + 1, base(20) + 0 + 1]);
    expect(round(26, 20)).toEqual([base(26) + 1 + 1, base(20) + 0 + 1]);
    expect(round(25, 29)).toEqual([base(25) + 0 + 1, base(29) + 0 + 1]);
    expect(round(25, 31)).toEqual([base(25) + 0 + 1, base(31) + 1 + 1]);
  });
  it('the hit roll is INT(2 × RND): 0.375 adds none, 0.5 one (with the 6 to 5 hit too)', () => {
    const go = (r: number) => {
      const su = setup({ fixes: { 'sea-odds': true, 'sea-hits': true } }, (st) => {
        fleet(st, 10, 0, 0, [20, 20], 30);
        fleet(st, 100, 1, 0, [21, 20], 25);
      });
      su.ctx.rnd = () => r;
      run(su, BASIC_KEYS);
      return 25 - wrote(su, arr(0, 100))[0]!;
    };
    expect(go(0.375)).toBe(base(30) + 1 + 1);
    expect(go(0.5)).toBe(base(30) + 1 + 1 + 1);
  });
  it('class 6 (far stronger): the other side\'s extra hit does not count (the class < 6 test)', () => {
    // Quality 4 against 0: 30 ships' strength is more than twice 25's, below four times: class 6.
    expect(round(30, 25, 4, 0)).toEqual([base(30) + 2 + 1, base(25) + 0 + 1]);
  });
  it('class 3 (weaker): the moving side\'s extra hit counts (the class > 1 test)', () => {
    // 25 ships of quality 0 against 30 of quality 4: class 3, hitsM = 4 + 1 + (4 - 3) + 1.
    expect(round(25, 30, 0, 4)).toEqual([base(25) + 0 + 1, base(30) + 1 + 1 + 1]);
  });
  // Classes 1 and 7 were not reached with exactly 6 to 5 in ships and the qualities available here
  // (the strengths of such fleets stay within a factor of about 3 of each other); the doc's
  // `class > 1` and `class < 6` tests are covered by the class 3 and class 6 cases above.
});
