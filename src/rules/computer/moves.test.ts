// Module C's frame, checked against docs/rules/computer-moves.md: registration and the start;
// Part 1 (the values, the DATA, the screen's start, headless); Part 6 (the moved bits cleared, the
// order list by class, the class counts, a unit listed once, no units, Whitestone's slots with the
// Highlord's units); Part 7 (the window's corner with and without the stray reader, each class's
// units moved in order, then Part 18); Part 19; and whole runs for both sides, past turn 30, with
// a screen and without (the same state block), the draws keyed in order.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { Module } from '../../engine/rules/context';
import { UD, UN } from '../../engine/state/block';
import { NEW_MODULES } from '../index';
import { runModule } from '../testing/context';
import { secondHalf } from './moves-hooks';
import {
  NA, PREFERENCES, SL, TU, U, blankState, cSetup, noCountries, placeOn, putMover, recordDraws, recordScreen,
} from './moves-fixture';
import { moveSteps } from './moves-steps';
import { buildOrderList, finishMoves, classes, movesPhase, part1 } from './moves';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('C: registration and the start', () => {
  it('is module 3 in NEW_MODULES', () => {
    expect(NEW_MODULES[Module.ComputerMoves]).toBe(movesPhase);
  });

  it('does nothing until resumed', () => {
    const { ctx, st } = cSetup();
    const before = st.bytes.slice();
    movesPhase(ctx, { fromMap: false, afterNews: false });
    expect(st.bytes).toEqual(before);
  });

  it('runs to its end without a key and returns 10 (J)', () => {
    const { ctx, st } = cSetup();
    const r = runModule(movesPhase, ctx, []);
    expect([r.next, r.waits]).toEqual([10, []]);
    expect(st.peek(NA + 546)).toBe(1);
  });
});

describe('Part 1: the start', () => {
  it('step 1: side, landX, landY; step 4: level', () => {
    const { c, st } = cSetup();
    st.poke(TU, 12);
    st.poke(TU + 1, 1);
    st.poke(UN, 33);
    st.poke(UN + 1, 44);
    st.poke(64280 + 51, 2);
    st.poke(64280 + 50, 3);
    part1(c);
    expect([c.side, c.landX, c.landY, c.level]).toEqual([1, 33, 44, 2]);
  });

  it('step 2: DATA items 0–63 into NA+546 to NA+609, in order, and nothing else', () => {
    const { c, st } = cSetup();
    st.poke(NA + 545, 77);
    st.poke(NA + 610, 77);
    const before = c.copyValues();
    part1(c);
    expect(Array.from({ length: 64 }, (_, i) => st.peek(NA + 546 + i))).toEqual(PREFERENCES.flat());
    expect([st.peek(NA + 545), st.peek(NA + 610)]).toEqual([77, 77]);
    // The next item is the last, empty one.
    expect(c.readData()).toBe(0);
    expect({ ...c.copyValues(), side: 0, landX: 0, landY: 0, level: 0 }).toEqual(before);
  });

  it('step 3: with a screen, the window at the map\'s corner and HIGHLORD MOVING at column 12, row 22', () => {
    for (const side of [0, 1]) {
      const { c, ctx, st } = cSetup({ screen: true });
      st.poke(TU + 1, side);
      const calls = recordScreen(ctx.screen!);
      part1(c);
      expect(calls).toEqual([
        ['home'], ['call', 3528], ['poke', 3225, 1], ['poke', 801, 0], ['poke', 798, 0], ['poke', 837, 255], ['poke', 843, 255],
        ['poke', 8, 0], ['poke', 9, 0], ['call', 3534], ['work', 530000], ['poke', 8, 0], ['poke', 9, 0], ['call', 3492], ['work', 330000],
        ['poke', 8, 0], ['poke', 9, 0], ['call', 3492],
        ['vtab', 22], ['htab', 12], ['print', 'HIGHLORD MOVING'], ['cr'],
      ]);
    }
  });

  it('headless: no screen action, the same DATA', () => {
    const { c, st } = cSetup();
    part1(c);
    expect(st.peek(NA + 609)).toBe(4);
  });
});

describe('Part 6: the order of moving (buildOrderList)', () => {
  it('step 1: every unit with a square loses its moved bit and bit 7; units off the map keep theirs', () => {
    const { c, st } = cSetup();
    placeOn(st, 0, 0, 10, 5, 5, { op: 7, moved: 1, utype: 0 });
    st.poke(U(2) + 10, 128 + 64 + 7);
    putMover(st, 11, { op: 3, moved: 1 });
    st.poke(SL + 1, 11);
    st.poke(U(7) + 11, 1);
    st.poke(TU + 332, 1);
    // Unit 12 on the map in slot 2, past the last slot; unit 0, in no slot.
    placeOn(st, 0, 2, 12, 9, 9, { op: 5, moved: 1 });
    putMover(st, 0, { op: 5, moved: 1 });
    st.poke(U(7) + 0, 255);
    st.poke(UD - 4, 0);
    c.side = 0;
    buildOrderList(c);
    // Unit 10 listed (64 set again by step 3); units 11, 12 and 0 unchanged.
    expect([st.peek(U(2) + 10), st.peek(U(2) + 11), st.peek(U(2) + 12), st.peek(U(2) + 0)]).toEqual([64 + 7, 64 + 3, 69, 69]);
  });

  it('n starts at 0; a unit with 63 OP is listed; a unit with 0 OP already listed is not listed again', () => {
    const { c, st } = cSetup();
    placeOn(st, 0, 0, 20, 5, 5, { op: 63, utype: 0 });
    placeOn(st, 0, 1, 21, 6, 5, { op: 0, utype: 0 });
    placeOn(st, 0, 2, 21, 7, 5, { op: 0, utype: 0 });
    st.poke(TU + 332, 2);
    c.n = 5;
    buildOrderList(c);
    expect([st.peek(NA), st.peek(NA + 1), st.peek(NA + 2), st.peek(UN + 15)]).toEqual([20, 21, 255, 2]);
    expect([st.peek(U(2) + 20), st.peek(U(2) + 21)]).toEqual([127, 64]);
  });

  it('steps 2–4: the order list by class, each in slot order; the class counts; 255 after the last', () => {
    const { c, st } = cSetup();
    const types = [2, 9, 5, 3, 0, 7, 6, 4, 1, 8];
    types.forEach((t, s) => placeOn(st, 0, s, 20 + s, 5 + s, 5, { op: 4, utype: t }));
    st.poke(TU + 332, 9);
    for (let i = 0; i < 12; i++) st.poke(NA + i, 99);
    st.poke(UN + 14, 9);
    c.side = 0;
    buildOrderList(c);
    expect(Array.from({ length: 11 }, (_, i) => st.peek(NA + i))).toEqual([24, 28, 29, 23, 27, 22, 26, 21, 25, 20, 255]);
    expect(Array.from({ length: 6 }, (_, i) => st.peek(UN + 14 + i))).toEqual([0, 3, 5, 7, 9, 10]);
    for (let s = 0; s < 10; s++) expect(st.peek(U(2) + 20 + s)).toBe(68);
    expect([c.n, c.loopCounter, c.slot]).toEqual([10, 5, 10]);
  });

  it('a unit already listed (U2 above 63) is not listed again', () => {
    const { c, st } = cSetup();
    placeOn(st, 0, 0, 20, 5, 5, { op: 4, utype: 0 });
    placeOn(st, 0, 1, 20, 6, 5, { op: 4, utype: 0 });
    st.poke(TU + 332, 1);
    buildOrderList(c);
    expect([st.peek(NA), st.peek(NA + 1), st.peek(UN + 15)]).toEqual([20, 255, 1]);
  });

  it('a unit off the map is not listed', () => {
    const { c, st } = cSetup();
    putMover(st, 20, { op: 4 });
    st.poke(SL, 20);
    buildOrderList(c);
    expect(st.peek(NA)).toBe(255);
  });

  it('no units: the loops run slot 0 and skip it; the list is just 255, the counts 0', () => {
    const { c, st } = cSetup();
    for (let i = 0; i < 6; i++) st.poke(UN + 14 + i, 9);
    buildOrderList(c);
    expect(st.peek(NA)).toBe(255);
    expect(Array.from({ length: 6 }, (_, i) => st.peek(UN + 14 + i))).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it("for Whitestone: Whitestone's last slot and squares, the Highlord's unit in each slot number", () => {
    const { c, st } = cSetup();
    // Whitestone's slots 0 and 2 have squares; the Highlord's list holds units 30, 31, 32 in slots 0 to 2.
    placeOn(st, 1, 0, 100, 5, 5, { op: 2 });
    placeOn(st, 1, 2, 102, 7, 5, { op: 2 });
    putMover(st, 30, { op: 6, moved: 1, utype: 5 });
    putMover(st, 31, { op: 6, moved: 1, utype: 0 });
    putMover(st, 32, { op: 6, moved: 1, utype: 0 });
    st.poke(U(2) + 30, 128 + 64 + 6);
    st.poke(SL + 0, 30);
    st.poke(SL + 1, 31);
    st.poke(SL + 2, 32);
    st.poke(TU + 332, 0);
    st.poke(TU + 333, 2);
    c.side = 1;
    buildOrderList(c);
    expect([st.peek(NA), st.peek(NA + 1), st.peek(NA + 2)]).toEqual([32, 30, 255]);
    expect([st.peek(U(2) + 30), st.peek(U(2) + 31), st.peek(U(2) + 32)]).toEqual([70, 70, 70]);
    expect(Array.from({ length: 6 }, (_, i) => st.peek(UN + 14 + i))).toEqual([0, 1, 1, 2, 2, 2]);
  });

  it('for Whitestone, a slot holding 255 in the Highlord\'s list changes the byte U2 + 255 (U3 + 0)', () => {
    const { c, st } = cSetup();
    placeOn(st, 1, 0, 100, 5, 5, { op: 2 });
    st.poke(SL + 0, 255);
    st.poke(U(3) + 0, 128 + 64 + 9);
    c.side = 1;
    buildOrderList(c);
    expect(st.peek(U(3) + 0)).toBe(9);
  });
});

describe('Part 7: the classes', () => {
  it('step 2: the window\'s corner read through strayRead (792, then 793), x and y from it', () => {
    const reads: number[] = [];
    const { c } = cSetup({ strayRead: (a) => (reads.push(a), a === 792 ? 3 : 4) });
    let seen: number[] = [];
    vi.spyOn(secondHalf, 'chooseAttacks').mockImplementation((cc) => {
      seen = [cc.x, cc.y];
    });
    c.st.poke(NA, 255);
    classes(c);
    expect(reads).toEqual([792, 793]);
    expect(seen).toEqual([13, 9]);
  });

  it('step 2: without strayRead, x 10 and y 5', () => {
    const { c } = cSetup();
    let seen: number[] = [];
    vi.spyOn(secondHalf, 'chooseAttacks').mockImplementation((cc) => {
      seen = [cc.x, cc.y];
    });
    c.st.poke(NA, 255);
    classes(c);
    expect(seen).toEqual([10, 5]);
  });

  it('steps 3–5: each class\'s units moved in turn, then Part 18', () => {
    const { c, st } = cSetup();
    [7, 8, 9, 12, 13].forEach((u, i) => st.poke(NA + i, u));
    st.poke(NA + 5, 255);
    // Classes 0: 7, 8; 1: none; 2: 9; 3: 12, 13; 4: none.
    [0, 2, 2, 3, 5, 5].forEach((v, i) => st.poke(UN + 14 + i, v));
    const order: unknown[] = [];
    vi.spyOn(moveSteps, 'moveUnit').mockImplementation((cc) => {
      order.push([cc.unit, cc.classNumber, cc.orderPlace, cc.classLast]);
    });
    vi.spyOn(secondHalf, 'chooseAttacks').mockImplementation(() => {
      order.push('chooseAttacks');
    });
    classes(c);
    expect(order).toEqual([[7, 0, 0, 1], [8, 0, 1, 1], [9, 2, 2, 2], [12, 3, 3, 4], [13, 3, 4, 4], 'chooseAttacks']);
    expect([c.classNumber, c.orderPlace, c.classLast, c.unit]).toEqual([5, 5, 4, 255]);
  });

  it('step 1: classNumber starts at 0, whatever it held', () => {
    const { c, st } = cSetup();
    [7, 8].forEach((u, i) => st.poke(NA + i, u));
    st.poke(NA + 2, 255);
    [0, 1, 1, 1, 2, 2].forEach((v, i) => st.poke(UN + 14 + i, v));
    c.classNumber = 3;
    const moved: number[] = [];
    vi.spyOn(moveSteps, 'moveUnit').mockImplementation((cc) => {
      moved.push(cc.unit);
    });
    classes(c);
    expect(moved).toEqual([7, 8]);
  });

  it('step 3: a class ends at 255 in the list, or past its last place (unit left as read)', () => {
    const { c, st } = cSetup();
    [7, 255, 9].forEach((u, i) => st.poke(NA + i, u));
    // Class 0 claims 3 units, but the list ends after one.
    [0, 3, 3, 3, 3, 3].forEach((v, i) => st.poke(UN + 14 + i, v));
    const moved: number[] = [];
    vi.spyOn(moveSteps, 'moveUnit').mockImplementation((cc) => {
      moved.push(cc.unit);
    });
    classes(c);
    expect(moved).toEqual([7]);
    const r = cSetup();
    [7, 8, 9].forEach((u, i) => r.st.poke(NA + i, u));
    [0, 1, 1, 1, 1, 1].forEach((v, i) => r.st.poke(UN + 14 + i, v));
    const moved2: number[] = [];
    vi.spyOn(moveSteps, 'moveUnit').mockImplementation((cc) => {
      moved2.push(cc.unit);
    });
    let unitAtEnd = -1;
    vi.spyOn(secondHalf, 'chooseAttacks').mockImplementation((cc) => {
      unitAtEnd = cc.unit;
    });
    classes(r.c);
    expect(moved2).toEqual([7]);
    expect(unitAtEnd).toBe(8);
  });
});

describe('Part 19: the end (finishMoves)', () => {
  it('with a screen: the mark, home, the window cleared, POKE 9, 10; returns 10', () => {
    const { c, ctx } = cSetup({ screen: true });
    const calls = recordScreen(ctx.screen!);
    expect(finishMoves(c)).toBe(10);
    expect(calls).toEqual([['mark', 0x81ec], ['home'], ['call', 3528], ['poke', 9, 10]]);
  });

  it('headless: returns 10, nothing else', () => {
    const { c, st } = cSetup();
    const before = st.bytes.slice();
    expect(finishMoves(c)).toBe(Module.Naval);
    expect(st.bytes).toEqual(before);
  });
});

describe('whole runs', () => {
  /** A Highlord with three units walking towards targets, on a map with no countries. */
  const world = (side = 0, turn = 8) => {
    const st = blankState();
    noCountries(st);
    st.poke(TU, turn);
    st.poke(TU + 1, side);
    placeOn(st, 0, 0, 10, 10, 10, { op: 6, moved: 1, utype: 0, u8: 14, u9: 12 }, [14, 12]);
    placeOn(st, 0, 1, 11, 20, 20, { op: 8, moved: 1, utype: 3, u8: 20, u9: 14 }, [20, 14]);
    placeOn(st, 0, 2, 12, 30, 30, { op: 0, moved: 1, utype: 0 }, [33, 30]);
    st.poke(TU + 332, 2);
    placeOn(st, 1, 0, 100, 40, 40, { op: 5, utype: 0 });
    st.poke(TU + 333, 0);
    return st;
  };

  it('the Highlord: each unit moves, the order list and its units\' squares as the doc gives them', () => {
    const { ctx, st } = cSetup({ state: world() });
    const log = recordDraws(ctx);
    const r = runModule(movesPhase, ctx, []);
    expect(r.next).toBe(10);
    expect([st.peek(UD), st.peek(UD + 1)]).toEqual([14, 12]);
    expect([st.peek(UD + 4), st.peek(UD + 5)]).toEqual([20, 14]);
    expect([st.peek(UD + 8), st.peek(UD + 9)]).toEqual([30, 30]);
    expect([st.peek(NA), st.peek(NA + 1), st.peek(NA + 2), st.peek(NA + 3)]).toEqual([10, 12, 11, 255]);
    // Unit 10: four steps (four passes of checkZone); unit 11: six steps, six passes; unit 12: no OP.
    const keys = log.filter((e) => e[0] === 'key').map((e) => e[3]);
    expect(keys).toEqual([10, 10, 10, 10, 11, 11, 11, 11, 11, 11]);
    expect(log.filter((e) => e[0] === 'rnd').length).toBe(10);
    expect([st.peek(U(2) + 10), st.peek(U(2) + 11), st.peek(U(2) + 12)]).toEqual([66, 66, 64]);
  });

  it('with a screen and without, the same state block and the same draws', () => {
    const a = cSetup({ state: world(), screen: true });
    const b = cSetup({ state: world() });
    runModule(movesPhase, a.ctx, []);
    runModule(movesPhase, b.ctx, []);
    expect(a.st.bytes).toEqual(b.st.bytes);
    expect(a.draws()).toBe(b.draws());
  });

  it('with a screen: the marks, one a unit and the last at the end, and only the doc\'s pauses', () => {
    const { ctx } = cSetup({ state: world(), screen: true });
    const calls = recordScreen(ctx.screen!);
    runModule(movesPhase, ctx, []);
    expect(calls.filter((k) => k[0] === 'mark')).toEqual([['mark', 0x58c3], ['mark', 0x58c3], ['mark', 0x58c3], ['mark', 0x81ec]]);
    const works = calls.filter((k) => k[0] === 'work').map((k) => k[1]);
    // The start's window; unit 10's window and four steps; unit 12 stops at no OP; unit 11's window and six steps.
    expect(works).toEqual([530000, 330000, 530000, 330000, 380000, 380000, 380000, 380000, 530000, 330000, 380000, 380000, 380000, 380000, 380000, 380000]);
    expect(calls[calls.length - 1]).toEqual(['poke', 9, 10]);
  });

  it('past turn 30: the draws keyed with the turn as it is', () => {
    const { ctx } = cSetup({ state: world(0, 150) });
    const log = recordDraws(ctx);
    runModule(movesPhase, ctx, []);
    expect(log[0]).toEqual(['key', 'highlord', 150, 10]);
  });

  it("for Whitestone: Whitestone's slots, with the Highlord's units' fields", () => {
    const st = blankState();
    noCountries(st);
    st.poke(TU + 1, 1);
    // The Highlord's slot 0 holds unit 10 (its fields used); Whitestone's slot 0 is at (10, 10).
    putMover(st, 10, { op: 3, moved: 1, utype: 0, u8: 13, u9: 10 });
    st.poke(SL, 10);
    st.poke(U(7) + 10, 0);
    placeOn(st, 1, 0, 100, 10, 10, { op: 9 });
    st.poke(58501 + 186, 13);
    st.poke(58501 + 366, 10);
    const { ctx } = cSetup({ state: st });
    runModule(movesPhase, ctx, []);
    expect([st.peek(UD + 4 * 180), st.peek(UD + 4 * 180 + 1)]).toEqual([13, 10]);
    expect(st.peek(U(2) + 10)).toBe(64);
  });
});
