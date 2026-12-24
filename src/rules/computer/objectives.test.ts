// Module B, the first half's frame, checked against docs/rules/objectives.md: registration and
// the start; Part 1 (the strategy, the DATA into NA, the screen's text, headless); Part 6, steps 1
// to 4 (Neraka, the own nations, Whitestone's nations with a Highlord unit on the capital and
// their tally, the invasion at level 4 and above); whole first halves for both sides, past
// turn 30, with the `neraka` fix both ways.

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ScreenApi } from '../../engine/api';
import { Module } from '../../engine/rules/context';
import { NEW_MODULES } from '../index';
import { runModule } from '../testing/context';
import { invasionRoutines } from './invasion';
import { objective } from './objective';
import { fleets } from './fleets';
import { finishObjectives, firstHalf, objectivesPhase, part1, secondHalf } from './objectives';
import { reserves } from './reserves';
import { targets } from './targets';
import { waypoints } from './waypoints';
import type { B } from './routines';
import { CAPITALS, NA, OBJ, POINTS, RX, TGX, TGY, TU, U, UN, fakeSearch, place, setStatus, setup, word } from './fixture';

afterEach(() => {
  vi.restoreAllMocks();
});

/** The screen's calls, recorded (the outer ones only: not those the screen makes itself). */
function record(s: ScreenApi): unknown[][] {
  const calls: unknown[][] = [];
  let depth = 0;
  for (const name of ['vtab', 'htab', 'print', 'cr', 'home', 'work', 'poke', 'num', 'call', 'delay'] as const) {
    const f = s[name].bind(s) as (...a: unknown[]) => void;
    vi.spyOn(s, name).mockImplementation((...a: unknown[]) => {
      if (depth === 0) calls.push([name, ...a]);
      depth += 1;
      f(...a);
      depth -= 1;
    });
  }
  return calls;
}

describe('B: registration and the start', () => {
  it('is module 2 in NEW_MODULES', () => {
    expect(NEW_MODULES[Module.ComputerTurn]).toBe(objectivesPhase);
  });

  it('does nothing until resumed', () => {
    const { ctx, st } = setup();
    const before = st.bytes.slice();
    objectivesPhase(ctx, { fromMap: false, afterNews: false });
    expect(st.bytes).toEqual(before);
  });

  it('runs to its end without a key and returns 3 (C)', () => {
    fakeSearch();
    const { ctx } = setup();
    // The target list ends with 255, as every game's does.
    for (let i = 0; i < 25; i++) ctx.state.poke(RX + 25 + i, 255);
    const r = runModule(objectivesPhase, ctx, []);
    expect([r.next, r.waits]).toEqual([3, []]);
    // Part 1's DATA, then Part 21's: the route table in NA at the end.
    expect(ctx.state.peek(NA + 24)).toBe(43);
  });
});

describe('Part 1: the start', () => {
  it('the strategy, and the DATA: the capitals into NA+0 on, the gathering points into NA+80 on', () => {
    const { b, st } = setup();
    st.poke(RX + 50, 3);
    for (let a = NA; a < NA + 140; a++) st.poke(a, 7);
    part1(b);
    expect(b.strategy).toBe(3);
    CAPITALS.forEach(([x, y], n) => expect([st.peek(NA + 2 * n), st.peek(NA + 2 * n + 1)]).toEqual([x, y]));
    POINTS.forEach(([x, y], k) => expect([st.peek(NA + 80 + 2 * k), st.peek(NA + 81 + 2 * k)]).toEqual([x, y]));
    for (let a = NA + 50; a < NA + 80; a++) expect(st.peek(a)).toBe(7);
    for (let a = NA + 134; a < NA + 140; a++) expect(st.peek(a)).toBe(7);
    // Items 0 to 103 read: the next is item 104.
    expect(b.readData()).toBe(44);
  });

  it('sets no named value but the strategy', () => {
    const { b } = setup();
    const before = { ...b };
    part1(b);
    const after = { ...b } as Record<string, unknown>;
    for (const [k, v] of Object.entries(before)) if (k !== 'strategy' && typeof v !== 'object') expect(after[k]).toEqual(v);
  });

  it('with a screen: HIGHLORD SETTING OBJECTIVES at column 6, row 10, the line ended', () => {
    const { b, ctx } = setup({ screen: true });
    const calls = record(ctx.screen!);
    part1(b);
    expect(calls).toEqual([['vtab', 10], ['htab', 6], ['print', 'HIGHLORD SETTING OBJECTIVES'], ['cr']]);
  });

  it('the same text for Whitestone', () => {
    const { b, ctx, st } = setup({ screen: true });
    st.poke(TU + 1, 1);
    const calls = record(ctx.screen!);
    part1(b);
    expect(calls[2]).toEqual(['print', 'HIGHLORD SETTING OBJECTIVES']);
  });

  it('headless: no screen action, the same DATA', () => {
    const { b, st } = setup();
    part1(b);
    expect(st.peek(NA + 24)).toBe(41);
  });
});

describe('Part 6, steps 1 to 4: the order of the work', () => {
  /** firstHalf with setObjective, chooseInvasionTarget and launchInvasion watched. */
  const half = (prepare: (r: ReturnType<typeof setup>) => void, chooseInvasionTarget?: (b: B) => void) => {
    fakeSearch();
    const r = setup();
    for (let n = 0; n < 27; n++) setStatus(r.st, n, 2);
    for (let i = 0; i < 25; i++) r.st.poke(RX + 25 + i, 255);
    r.st.poke(TU, 5);
    prepare(r);
    const log: unknown[][] = [];
    vi.spyOn(objective, 'setObjective').mockImplementation((b) => {
      log.push(['setObjective', b.key, b.nation, b.order, b.ox, b.oy, b.px, b.py]);
    });
    vi.spyOn(invasionRoutines, 'chooseInvasionTarget').mockImplementation((b) => {
      log.push(['chooseInvasionTarget', b.order]);
      chooseInvasionTarget?.(b);
    });
    vi.spyOn(invasionRoutines, 'launchInvasion').mockImplementation((b) => {
      log.push(['launchInvasion', b.invasion, b.order]);
    });
    const b = firstHalf(r.ctx);
    return { log, b, st: r.st };
  };

  it('Neraka first (order 0), then the own nations by number (order 1), not Neraka or the Maelstrom', () => {
    const { log } = half((r) => {
      for (const n of [3, 10, 12, 20]) setStatus(r.st, n, 0);
    });
    expect(log).toEqual([
      ['setObjective', 12, 12, 0, 41, 21, 41, 21],
      ['setObjective', 3, 3, 1, 4, 24, 4, 24],
      ['setObjective', 20, 20, 1, 25, 43, 25, 43],
      ['chooseInvasionTarget', 3],
    ]);
  });

  it("Whitestone's nations: an objective (order 2) only with a Highlord unit on the capital", () => {
    const { log, st, b } = half((r) => {
      for (const n of [16, 20, 10, 9]) setStatus(r.st, n, 1);
      place(r.st, 0, 1, 21, 23, 34, { troops: 100, quality: 2, utype: 6 });
      place(r.st, 0, 2, 22, 26, 43, { troops: 30, quality: 2, utype: 6 });
      place(r.st, 0, 3, 23, 58, 17, { troops: 1, utype: 6 });
    });
    expect(log.filter((l) => l[0] === 'setObjective').slice(1)).toEqual([['setObjective', 16, 16, 2, 23, 34, 23, 34]]);
    // The tally of side 0 is not cleared between: 100 (band 2) and 30 (band 1) both there.
    expect(word(st, NA + 56)).toBe(100);
    expect(word(st, NA + 53)).toBe(30);
    expect([b.key, b.tallySide, b.wide, b.seer, b.sought]).toEqual([25, 0, 0, 1, 0]);
  });

  it('the invasion at level 4 and above: chooseInvasionTarget, then launchInvasion when a nation was chosen', () => {
    expect(half(() => {}).log).toEqual([['setObjective', 12, 12, 0, 41, 21, 41, 21], ['chooseInvasionTarget', 3]]);
    expect(half(() => {}, (b) => { b.invasion = 16; }).log.slice(1)).toEqual([['chooseInvasionTarget', 3], ['launchInvasion', 16, 3]]);
  });

  it('below level 4: no invasion, order 3 all the same', () => {
    const { log, b } = half((r) => place(r.st, 0, 0, 30, 10, 10, { troops: 1, utype: 5, owner: 1, fatigue: 25 }));
    expect(b.level).toBe(0);
    expect(log).toEqual([['setObjective', 12, 12, 0, 41, 21, 41, 21]]);
    expect(b.order).toBe(3);
  });

  it('level 3: no invasion', () => {
    const { log, b } = half((r) => {
      place(r.st, 0, 0, 30, 10, 10, { troops: 1, utype: 5, owner: 1, fatigue: 25 });
      place(r.st, 0, 1, 31, 10, 10, { troops: 33, utype: 6 });
    });
    expect(b.level).toBe(3);
    expect(log.filter((l) => l[0] === 'chooseInvasionTarget')).toEqual([]);
  });

  it('the nations 0 to 24, both loops: 0 and 24 taken, 25 and the byte before 0 not', () => {
    const own = half((r) => {
      for (const n of [0, 24, 25]) setStatus(r.st, n, 0);
      r.st.poke(TU + 606, 0);
    }).log.filter((l) => l[0] === 'setObjective').map((l) => l[1]);
    expect(own).toEqual([12, 0, 24]);
    const ws = half((r) => {
      for (const n of [0, 24, 25]) setStatus(r.st, n, 1);
      r.st.poke(TU + 606, 50);
      r.st.poke(NA - 2, 30);
      r.st.poke(NA - 1, 30);
      place(r.st, 0, 3, 23, 30, 30, { troops: 10, utype: 6 });
      const [x0, y0] = CAPITALS[0]!;
      const [x24, y24] = CAPITALS[24]!;
      place(r.st, 0, 1, 21, x0, y0, { troops: 10, utype: 6 });
      place(r.st, 0, 2, 22, x24, y24, { troops: 10, utype: 6 });
    }).log.filter((l) => l[0] === 'setObjective').map((l) => l[1]);
    expect(ws).toEqual([12, 0, 24]);
  });

  it("step 3's tally is set up afresh after each objective", () => {
    fakeSearch();
    const r = setup();
    for (let n = 0; n < 27; n++) setStatus(r.st, n, 2);
    for (let i = 0; i < 25; i++) r.st.poke(RX + 25 + i, 255);
    setStatus(r.st, 16, 1);
    const keys: number[] = [];
    vi.spyOn(objective, 'setObjective').mockImplementation((b) => {
      keys.push(b.key);
      Object.assign(b, { sought: 1, side: 1, tallySide: 1, wide: 1, px: 0, py: 0, workD: 0 });
    });
    const seen: unknown[][] = [];
    const real = objective.tallyByBand;
    vi.spyOn(objective, 'tallyByBand').mockImplementation((b) => {
      seen.push([b.seer, b.sought, b.side, b.tallySide, b.wide, b.workD, b.px, b.py]);
      real(b);
    });
    firstHalf(r.ctx);
    const [x, y] = CAPITALS[16]!;
    expect(seen).toEqual([[1, 0, 0, 0, 0, 2305, x, y]]);
    // Step 2 compares with the mover's side, not the side Neraka's objective left (16 is not taken).
    expect(keys).toEqual([12]);
  });

  it("step 3: the objective from the capital, wherever the tally's last unit was; side set for each nation", () => {
    fakeSearch();
    const r = setup();
    for (let n = 0; n < 27; n++) setStatus(r.st, n, 2);
    for (let i = 0; i < 25; i++) r.st.poke(RX + 25 + i, 255);
    for (const n of [16, 20]) setStatus(r.st, n, 1);
    const [x, y] = CAPITALS[16]!;
    place(r.st, 0, 1, 21, x, y, { troops: 10, utype: 6 });
    place(r.st, 0, 2, 22, x + 1, y + 1, { troops: 10, utype: 6 });
    const log: number[][] = [];
    vi.spyOn(objective, 'setObjective').mockImplementation((b) => {
      log.push([b.key, b.px, b.py]);
      b.side = 1;
    });
    const sides: number[] = [];
    const real = objective.tallyByBand;
    vi.spyOn(objective, 'tallyByBand').mockImplementation((b) => {
      sides.push(b.side);
      real(b);
    });
    firstHalf(r.ctx);
    expect(log).toEqual([[12, 41, 21], [16, x, y]]);
    expect(sides).toEqual([0, 0]);
  });

  it('level 4 exactly: the invasion', () => {
    const { log, b } = half((r) => {
      place(r.st, 0, 0, 30, 10, 10, { troops: 1, utype: 5, owner: 1, fatigue: 25 });
      place(r.st, 0, 1, 31, 10, 10, { troops: 41, utype: 6 });
    });
    expect(b.level).toBe(4);
    expect(log.at(-1)).toEqual(['chooseInvasionTarget', 3]);
  });

  it("for Whitestone: the own nations are Whitestone's allies; the Whitestone-nation loop the same", () => {
    const { log } = half((r) => {
      r.st.poke(TU + 1, 1);
      setStatus(r.st, 16, 1);
      setStatus(r.st, 3, 0);
      place(r.st, 0, 1, 21, 23, 34, { troops: 100, utype: 6 });
      place(r.st, 1, 1, 121, 23, 34, { troops: 100, utype: 6 });
    });
    expect(log.filter((l) => l[0] === 'setObjective')).toEqual([
      ['setObjective', 12, 12, 0, 41, 21, 41, 21],
      ['setObjective', 16, 16, 1, 23, 34, 23, 34],
      ['setObjective', 16, 16, 2, 23, 34, 23, 34],
    ]);
  });
});

describe('the first half, whole', () => {
  const whole = (mover: number, turn: number, opts: Parameters<typeof setup>[0] = {}) => {
    fakeSearch();
    const r = setup(opts);
    for (let n = 0; n < 27; n++) setStatus(r.st, n, 2);
    setStatus(r.st, 12, 0);
    for (let i = 0; i < 25; i++) r.st.poke(RX + 25 + i, 255);
    r.st.poke(TU, turn);
    r.st.poke(TU + 1, mover);
    r.st.poke(TU + 332, 5);
    r.st.poke(TU + 333, 5);
    place(r.st, 0, 1, 21, 41, 22, { troops: 100, quality: 2 });
    place(r.st, 1, 1, 121, 41, 23, { troops: 100, quality: 2, owner: 1 });
    const b = firstHalf(r.ctx);
    return { b, st: r.st };
  };

  it("the Highlord past turn 30: a unit near Neraka gathers there", () => {
    const { b, st } = whole(0, 31);
    expect([st.peek(TGX + 1), st.peek(TGY + 1), st.peek(OBJ + 1)]).toEqual([41, 21, 12]);
    expect([b.bonus, b.level, b.turn]).toEqual([15, 8, 31]);
    expect(st.peek(RX + 51)).toBe(2);
  });

  it("Whitestone: its own unit is gathered for Neraka (B plays for the mover)", () => {
    const { st } = whole(1, 150);
    expect([st.peek(TGX + 1), st.peek(TGY + 1), st.peek(OBJ + 1)]).toEqual([41, 21, 12]);
  });

  it('the same with the fix on or off when nothing threatens Neraka', () => {
    const on = whole(0, 8).st.bytes;
    const off = whole(0, 8, { originalBugs: true }).st.bytes;
    expect(off).toEqual(on);
  });
});

describe('Part 6, steps 5 to 7, and Part 22: the second half', () => {
  const order = (level: number) => {
    const { b } = setup();
    Object.assign(b, { level, order: 0, shorten: 9 });
    const log: unknown[][] = [];
    vi.spyOn(targets, 'strikeWeakCapital').mockImplementation((x) => {
      log.push(['strikeWeakCapital', x.shorten, x.order]);
      x.order = 1;
    });
    vi.spyOn(targets, 'chooseNextTarget').mockImplementation((x) => {
      log.push(['chooseNextTarget', x.shorten, x.order]);
    });
    vi.spyOn(targets, 'holdKeySquares').mockImplementation(() => log.push(['holdKeySquares']));
    vi.spyOn(reserves, 'sortFreeUnits').mockImplementation(() => log.push(['sortFreeUnits']));
    vi.spyOn(reserves, 'sendReserves').mockImplementation(() => log.push(['sendReserves']));
    vi.spyOn(fleets, 'directFleets').mockImplementation(() => log.push(['directFleets']));
    vi.spyOn(fleets, 'sendCitadels').mockImplementation(() => log.push(['sendCitadels']));
    vi.spyOn(waypoints, 'setWaypoints').mockImplementation(() => log.push(['setWaypoints']));
    secondHalf(b);
    return log;
  };

  it('strikeWeakCapital with shorten 55; then order 3, shorten 0; chooseNextTarget; holdKeySquares at level 4 and above; sendReserves\'s parts in order', () => {
    expect(order(4)).toEqual([
      ['strikeWeakCapital', 55, 0], ['chooseNextTarget', 0, 3], ['holdKeySquares'], ['sortFreeUnits'], ['sendReserves'], ['directFleets'], ['sendCitadels'], ['setWaypoints'],
    ]);
    expect(order(3)).toEqual([['strikeWeakCapital', 55, 0], ['chooseNextTarget', 0, 3], ['sortFreeUnits'], ['sendReserves'], ['directFleets'], ['sendCitadels'], ['setWaypoints']]);
  });

  it('Part 22 with a screen: the landing square into UN, the long pause, HOME, POKE 9 with 3; returns 3', () => {
    const { b, ctx, st } = setup({ screen: true });
    const calls = record(ctx.screen!);
    Object.assign(b, { landX: 12, landY: 34 });
    expect(finishObjectives(b)).toBe(3);
    expect([st.peek(UN), st.peek(UN + 1)]).toEqual([12, 34]);
    expect(calls).toEqual([['work', 39000000, 'highlordObjectives'], ['home'], ['poke', 9, 3]]);
  });

  it('Part 22 headless: the landing square, and 3', () => {
    const { b, st } = setup();
    Object.assign(b, { landX: 0, landY: 7 });
    st.poke(UN, 9);
    expect(finishObjectives(b)).toBe(3);
    expect([st.peek(UN), st.peek(UN + 1)]).toEqual([0, 7]);
  });
});

describe('B, whole', () => {
  /** A game with both sides on the map; B run for `mover` at `turn`. */
  const world = (mover: number, turn: number, opts: Parameters<typeof setup>[0] = {}) => {
    fakeSearch();
    const r = setup(opts);
    const st = r.st;
    for (let n = 0; n < 27; n++) setStatus(st, n, 2);
    for (const n of [7, 12, 17, 24]) setStatus(st, n, 0);
    for (const n of [15, 16, 18, 19, 23]) setStatus(st, n, 1);
    const list = [16, 15, 18, 19, 23];
    for (let i = 0; i < 25; i++) st.poke(RX + 25 + i, list[i] ?? 255);
    st.poke(RX + 50, 1);
    st.poke(RX + 52 + 19, 2);
    st.poke(TU, turn);
    st.poke(TU + 1, mover);
    st.poke(TU + 332, 12);
    st.poke(TU + 333, 8);
    st.poke(UN + 23, 1);
    const hl: [number, number, number, number, number, number][] = [
      // slot, unit, x, y, type, troops
      [0, 1, 41, 22, 0, 200], [1, 2, 40, 24, 0, 150], [2, 29, 41, 20, 5, 5], [3, 213, 40, 21, 9, 1],
      [4, 210, 42, 18, 6, 100], [5, 50, 30, 40, 2, 10], [6, 3, 35, 30, 8, 120], [7, 60, 39, 30, 0, 100],
      [8, 4, 45, 24, 0, 30], [9, 5, 60, 20, 1, 150], [10, 6, 15, 30, 0, 80], [12, 7, 44, 26, 0, 90],
    ];
    for (const [slot, u, x, y, utype, troops] of hl) {
      place(st, 0, slot, u, x, y, { utype, troops, quality: 3, nation: u === 60 ? 0 : 17 });
      st.poke(U(8) + u, 200);
      st.poke(U(9) + u, 200);
    }
    const ws: [number, number, number, number, number, number][] = [
      [0, 120, 25, 12, 0, 100], [1, 121, 27, 20, 0, 100], [2, 122, 48, 38, 0, 100], [3, 123, 23, 34, 0, 40],
      [4, 200, 25, 15, 1, 100], [5, 124, 28, 16, 5, 1], [8, 125, 43, 22, 0, 60],
    ];
    for (const [slot, u, x, y, utype, troops] of ws) place(st, 1, slot, u, x, y, { utype, troops, quality: 2, owner: 1, nation: 15 });
    const before = st.bytes.slice();
    const out = runModule(objectivesPhase, r.ctx, []);
    return { ...r, before, out, hlUnits: hl.map((h) => h[1]) };
  };

  /** The addresses the write table allows. */
  const allowed = (hlUnits: number[]): Set<number> => {
    const a = new Set<number>();
    const range = (from: number, to: number) => {
      for (let i = from; i <= to; i++) a.add(i);
    };
    range(NA, NA + 139);
    range(TU + 6, TU + 45);
    range(TU + 222, TU + 261);
    range(RX + 51, RX + 76);
    range(OBJ, OBJ + 179);
    a.add(OBJ + 255);
    range(TGX, TGX + 179);
    range(TGY, TGY + 179);
    a.add(TGX + 255);
    a.add(TGY + 255);
    range(UN, UN + 10);
    a.add(U(3) + 50);
    for (const u of hlUnits) {
      a.add(U(8) + u);
      a.add(U(9) + u);
    }
    return a;
  };

  for (const [mover, turn] of [[0, 8], [0, 31], [1, 8], [1, 150]] as const) {
    it(`for side ${mover} at turn ${turn}: returns 3, and writes only what the write table lists`, () => {
      const { st, before, out, hlUnits } = world(mover, turn);
      expect([out.next, out.waits]).toEqual([3, []]);
      const ok = allowed(hlUnits);
      const stray: number[] = [];
      for (let i = 0; i < before.length; i++) if (st.bytes[i] !== before[i] && !ok.has(0xd000 + i)) stray.push(0xd000 + i);
      expect(stray).toEqual([]);
      // The Highlord's units on the map all have their next square; the citadel its target; the
      // fleet its patrol bits; the route table is in NA.
      for (const u of hlUnits) expect([st.peek(U(8) + u), st.peek(U(9) + u)]).not.toEqual([200, 200]);
      if (mover === 0) expect([st.peek(TGX + 4), st.peek(TGY + 4), st.peek(OBJ + 4)]).toEqual([40, 20, 44]);
      expect(st.peek(U(3) + 50) & 0x60).toBe(0x20);
      expect(st.peek(NA + 139)).toBe(26);
    });
  }

  it('the same bytes with a screen or without, with the stray reader or without (never called)', () => {
    const headless = world(0, 8).st.bytes;
    const stray = vi.fn(() => 0);
    const shown = world(0, 8, { screen: true, strayRead: stray });
    expect(shown.st.bytes).toEqual(headless);
    expect(stray).not.toHaveBeenCalled();
    expect(shown.out.next).toBe(3);
  });

  it('with a screen: the text, then at the end the pause, HOME and POKE 9, 3, and nothing else', () => {
    fakeSearch();
    const r = setup({ screen: true });
    for (let i = 0; i < 25; i++) r.st.poke(RX + 25 + i, 255);
    const calls = record(r.ctx.screen!);
    runModule(objectivesPhase, r.ctx, []);
    expect(calls).toEqual([
      ['vtab', 10], ['htab', 6], ['print', 'HIGHLORD SETTING OBJECTIVES'], ['cr'],
      ['work', 39000000, 'highlordObjectives'], ['home'], ['poke', 9, 3],
    ]);
  });

  it('the landing square left in UN, UN+1', () => {
    const { st } = world(0, 8);
    // Qualinesti is invaded (the first on the list): its coast square is (25, 35); the first water
    // square around it, N, is (25, 34).
    expect([st.peek(UN), st.peek(UN + 1)]).toEqual([25, 34]);
  });
});
