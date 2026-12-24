// Module C as a whole with its second half, checked against docs/rules/computer-moves.md: a dragon
// walking to an empty target (Part 9 changing nothing), an empty fleet loading the foot unit next to
// it and sailing on (Part 10's draws keyed by the fleet after Part 16), a loaded fleet in a zone of
// control unloading, a fleet that can't unload with `cargo-slot` on and off, a weak Whitestone stack
// attacked (Part 18's draw keyed by the attacker), no units at all, Whitestone's side; each run's
// write set within the doc's write table, the same state and draws with a screen and without, the
// marks and the pauses, the stray reads (only the window's corner), past turn 30, and C's exit.

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FixSettings } from '../../engine/fixes';
import { MAP, MG, STATE_BASE, type StateBlock, UD, UN } from '../../engine/state/block';
import { runModule } from '../testing/context';
import {
  NA, PREFERENCES, SL, TGX, TGY, TU, U, blankState, changes, cSetup, noCountries, placeOn, putMover, recordDraws, recordScreen,
  setTerrain, setTile,
} from './moves-fixture';
import { movesPhase } from './moves';

afterEach(() => {
  vi.restoreAllMocks();
});

/** The doc's write table, as address ranges (inclusive). */
const WRITE_TABLE: [number, number][] = [
  [NA, NA + 255], // the order list
  [NA + 546, NA + 617], // the preferences and the tried table
  [TGX, TGX + 255],
  [TGY, TGY + 255],
  [UN, UN + 10],
  [UN + 14, UN + 19],
  [U(1), U(1) + 254],
  [U(2), U(2) + 254],
  [U(3), U(3) + 254],
  [U(4), U(4) + 254],
  [U(7), U(9) + 254],
  [SL, SL + 359],
  [UD, UD + 4 * 360 - 1],
  [TU + 6, TU + 30],
  [TU + 222, TU + 232],
  [TU + 251, TU + 261],
  [MAP, MAP + 70 * 48 - 1],
];

const outsideWriteTable = (st: StateBlock, before: Uint8Array) =>
  changes(st, before).filter(([a]) => !WRITE_TABLE.some(([lo, hi]) => a >= lo && a <= hi));

/**
 * The Highlord's turn: a dragon (10) at (10, 10) bound for the empty (12, 10); a foot unit (21) at
 * (31, 20) with no OP; an empty fleet (20) on a coast square at (30, 20) with 2 OP, its target its
 * own square, region 1; the landing (60, 40); Whitestone's weak unit (100) at (50, 10) next to the
 * Highlord's strong foot unit (11, no OP). Tile 0 is terrain 1.
 */
function world(opts: { side?: number; turn?: number } = {}) {
  const st = blankState();
  noCountries(st);
  setTerrain(st, 0, 1);
  st.poke(TU, opts.turn ?? 12);
  st.poke(TU + 1, opts.side ?? 0);
  st.poke(UN, 60);
  st.poke(UN + 1, 40);
  placeOn(st, 0, 0, 10, 10, 10, { utype: 5, op: 10, troops: 2, u8: 12, u9: 10 }, [12, 10]);
  placeOn(st, 0, 1, 11, 51, 10, { utype: 0, op: 0, troops: 300, u8: 51, u9: 10 }, [51, 10]);
  setTile(st, 30, 20, 40);
  setTerrain(st, 40, 10);
  placeOn(st, 0, 3, 20, 30, 20, { utype: 2, op: 2, item: 1 }, [30, 20]);
  placeOn(st, 0, 4, 21, 31, 20, { utype: 0, op: 0, troops: 100, nation: 3, u8: 31, u9: 20 }, [31, 20]);
  st.poke(TU + 332, 4);
  placeOn(st, 1, 0, 100, 50, 10, { troops: 10 });
  st.poke(TU + 333, 0);
  return st;
}

describe('C whole: the second half in a run', () => {
  it('the dragon walks to its empty target, the fleet loads the foot unit and sails 2 squares, the weak stack is attacked', () => {
    const { ctx, st } = cSetup({ state: world() });
    const log = recordDraws(ctx);
    const before = st.bytes.slice();
    const r = runModule(movesPhase, ctx, []);
    expect(r.next).toBe(10);
    expect([st.peek(NA), st.peek(NA + 1), st.peek(NA + 2), st.peek(NA + 3), st.peek(NA + 4)]).toEqual([11, 21, 10, 20, 255]);
    // The dragon: Part 9 found the target empty; two steps, two draws.
    expect([st.peek(UD), st.peek(UD + 1), st.peek(U(2) + 10)]).toEqual([12, 10, 72]);
    // The foot unit is aboard the fleet.
    expect([st.peek(U(7) + 21), st.peek(U(8) + 21), st.peek(SL + 4), st.peek(TU + 252), st.peek(U(3) + 21)]).toEqual([255, 20, 255, 21, 128 + 3]);
    expect([st.peek(UD + 16), st.peek(UD + 17)]).toEqual([255, 255]);
    // The fleet: carrying, heading for region 1's square (65, 35), two steps east.
    expect([st.peek(UD + 12), st.peek(UD + 13), st.peek(U(2) + 20), st.peek(U(3) + 20) >> 7]).toEqual([32, 20, 64, 1]);
    expect([st.peek(TGX + 3), st.peek(TGY + 3)]).toEqual([65, 35]);
    // Part 18: unit 11 attacks (50, 10); the stack is marked; the others' orders cleared.
    expect([st.peek(U(8) + 11), st.peek(U(9) + 11), st.peek(U(8) + 100), st.peek(TU + 6)]).toEqual([50, 10, 1, 11]);
    expect([st.peek(U(8) + 10), st.peek(U(9) + 10), st.peek(U(8) + 20), st.peek(U(9) + 20)]).toEqual([0, 63, 0, 63]);
    // The draws: the dragon's two passes, the fleet's one pass after loading, and the attacker's.
    expect(log.filter((e) => e[0] === 'key')).toEqual([
      ['key', 'highlord', 12, 10], ['key', 'highlord', 12, 10], ['key', 'highlord', 12, 20], ['key', 'highlord', 12, 11],
    ]);
    expect(outsideWriteTable(st, before)).toEqual([]);
  });

  it('with a screen and without: the same state block and draws; the marks, and the pauses with the loaded unit\'s window', () => {
    const a = cSetup({ state: world(), screen: true });
    const b = cSetup({ state: world() });
    const calls = recordScreen(a.ctx.screen!);
    runModule(movesPhase, a.ctx, []);
    runModule(movesPhase, b.ctx, []);
    expect(a.st.bytes).toEqual(b.st.bytes);
    expect(a.draws()).toBe(b.draws());
    expect(calls.filter((k) => k[0] === 'mark')).toEqual([...Array(4).fill(['mark', 0x58c3]), ['mark', 0x81ec]]);
    const works = calls.filter((k) => k[0] === 'work').map((k) => k[1]);
    // The start; the dragon's window and two steps; the fleet's window, the loaded unit's window, two steps.
    expect(works).toEqual([530000, 330000, 530000, 330000, 380000, 380000, 530000, 330000, 530000, 330000, 380000, 380000]);
    expect(calls.every((k) => k[0] !== 'work' || k.length === 2)).toBe(true);
    expect(calls[calls.length - 1]).toEqual(['poke', 9, 10]);
  });

  it('with strayRead given: only the window\'s corner is read, though the searches\' pages are read throughout', () => {
    const reads: number[] = [];
    const a = cSetup({ state: world(), strayRead: (addr) => (reads.push(addr), 0) });
    const b = cSetup({ state: world() });
    runModule(movesPhase, a.ctx, []);
    runModule(movesPhase, b.ctx, []);
    expect(reads).toEqual([792, 793]);
    expect(a.st.bytes).toEqual(b.st.bytes);
  });

  it('past turn 30: every draw keyed with the turn as it is, Part 18\'s too', () => {
    const { ctx } = cSetup({ state: world({ turn: 150 }) });
    const log = recordDraws(ctx);
    runModule(movesPhase, ctx, []);
    expect(log.filter((e) => e[0] === 'key').map((e) => e[2])).toEqual([150, 150, 150, 150]);
  });

  it('for Whitestone (TU+1 = 1): it runs to J, writing only within the write table, and Part 18 leaves side 0 or 1', () => {
    const { ctx, st } = cSetup({ state: world({ side: 1 }) });
    const before = st.bytes.slice();
    expect(runModule(movesPhase, ctx, []).next).toBe(10);
    expect(outsideWriteTable(st, before)).toEqual([]);
  });
});

/**
 * A loaded fleet (20, 5 OP, region 6) on a coast square at (30, 20) with unit 30 aboard (4 OP), the
 * landing (32, 20), and Whitestone's unit 100 at (30, 21) next to it. Tile 0 is terrain `land`.
 */
function unloadWorld(land = 1) {
  const st = blankState();
  noCountries(st);
  setTerrain(st, 0, land);
  st.poke(TU, 20);
  st.poke(UN, 32);
  st.poke(UN + 1, 20);
  setTile(st, 30, 20, 40);
  setTerrain(st, 40, 10);
  placeOn(st, 0, 3, 20, 30, 20, { utype: 2, op: 5, item: 6, carrying: 1, nation: 4 }, [30, 20]);
  putMover(st, 30, { utype: 0, op: 4, troops: 100, nation: 7, carrying: 1, u8: 20, u9: 40 });
  st.poke(TU + 332, 3);
  placeOn(st, 1, 0, 100, 30, 21, { troops: 100 });
  st.poke(TU + 333, 0);
  return st;
}

describe('C whole: unloading', () => {
  it('a loaded fleet in a zone of control within 4 of the landing puts its cargo down north of it; no draw', () => {
    const { ctx, st } = cSetup({ state: unloadWorld(), screen: true });
    const log = recordDraws(ctx);
    const calls = recordScreen(ctx.screen!);
    const before = st.bytes.slice();
    expect(runModule(movesPhase, ctx, []).next).toBe(10);
    expect([st.peek(UD), st.peek(UD + 1), st.peek(SL), st.peek(U(7) + 30), st.peek(U(2) + 30), st.peek(U(3) + 30)]).toEqual([30, 19, 30, 0, 64, 7]);
    expect([st.peek(UD + 2), st.peek(U(8) + 30), st.peek(U(9) + 30)]).toEqual([104, 0, 63]);
    expect([st.peek(U(3) + 20) >> 7, st.peek(UD + 12), st.peek(UD + 13), st.peek(TU + 251)]).toEqual([0, 30, 20, 255]);
    expect(log).toEqual([]);
    expect(calls).toContainEqual(['changedSquare']);
    expect(outsideWriteTable(st, before)).toEqual([]);
  });

  it('a fleet that can\'t unload, not stuck: the same state with `cargo-slot` on and off; the cargo stays aboard', () => {
    const run = (fixes: FixSettings) => {
      const { ctx, st } = cSetup({ state: unloadWorld(11), fixes });
      runModule(movesPhase, ctx, []);
      return st;
    };
    const on = run({ 'cargo-slot': true });
    const off = run({ 'cargo-slot': false });
    expect(off.bytes).toEqual(on.bytes);
    expect([on.peek(U(7) + 30), on.peek(U(2) + 30), on.peek(U(3) + 30) >> 7, on.peek(SL)]).toEqual([255, 4, 1, 255]);
    expect([on.peek(UD + 12), on.peek(UD + 13), on.peek(TU + 252)]).toEqual([30, 20, 30]);
  });
});

describe('C whole: the limits', () => {
  it('no units at all: the order list 255, the class counts 0, the preferences; nothing else written; J', () => {
    const st = blankState();
    noCountries(st);
    const { ctx } = cSetup({ state: st });
    const log = recordDraws(ctx);
    const before = st.bytes.slice();
    expect(runModule(movesPhase, ctx, []).next).toBe(10);
    const all: [number, number][] = [
      [UN + 14, 0], [UN + 15, 0], [UN + 16, 0], [UN + 17, 0], [UN + 18, 0], [UN + 19, 0], [NA, 255],
      ...PREFERENCES.flat().map((v, i): [number, number] => [NA + 546 + i, v]),
    ];
    const want = all.filter(([a, v]) => before[a - STATE_BASE] !== v);
    expect(changes(st, before)).toEqual(want.sort((p, q) => p[0] - q[0]));
    expect(log).toEqual([]);
  });

  it('units that may not move (no OP, or on their targets): no draw; only Part 6\'s and Part 18\'s writes', () => {
    const st = blankState();
    noCountries(st);
    placeOn(st, 0, 0, 10, 10, 10, { utype: 0, op: 0, u8: 10, u9: 10 }, [10, 10]);
    placeOn(st, 0, 1, 11, 20, 10, { utype: 5, op: 6, u8: 20, u9: 10 }, [20, 10]);
    st.poke(TU + 332, 1);
    const { ctx } = cSetup({ state: st });
    const log = recordDraws(ctx);
    const before = st.bytes.slice();
    runModule(movesPhase, ctx, []);
    expect(log).toEqual([]);
    const got = changes(st, before).filter(([a]) => !(a >= NA + 546 && a <= NA + 609));
    const want: [number, number][] = [
      [U(2) + 10, 64], [U(2) + 11, 70], [U(8) + 10, 0], [U(8) + 11, 0], [U(9) + 10, 63], [U(9) + 11, 63],
      [UN + 14, 0], [UN + 15, 1], [UN + 16, 1], [UN + 17, 2], [UN + 18, 2], [UN + 19, 2], [NA, 10], [NA + 1, 11], [NA + 2, 255],
    ];
    expect(got).toEqual(want.filter(([a, v]) => before[a - STATE_BASE] !== v));
    expect(MG).toBe(STATE_BASE);
  });
});
