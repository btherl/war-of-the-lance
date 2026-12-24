// Module B, Part 14 (the invasion's target), checked against docs/rules/objectives.md: chooseInvasionTarget's walk
// of the target list (the statuses, the nations passed over, the knight countries and their
// search), launchInvasion's held capital and Silvanesti's other square, sumFreeStrength's free strength, both sides
// played for.

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { B } from './routines';
import { chooseInvasionTarget, launchInvasion, sumFreeStrength, invasionRoutines } from './invasion';
import { objective } from './objective';
import { RX, SL, TGX, TU, UD, fakeSearch, place, setStatus, setup, writeCapitals } from './fixture';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Part 14: the invasion\'s target (chooseInvasionTarget)', () => {
  const choose = (list: number[], statuses: Record<number, number>, prepare?: (r: ReturnType<typeof setup>) => void, mover = 0) => {
    const calls = fakeSearch();
    const r = setup();
    writeCapitals(r.st);
    for (let i = 0; i < 25; i++) r.st.poke(RX + 25 + i, list[i] ?? 255);
    for (const [n, s] of Object.entries(statuses)) setStatus(r.st, Number(n), s);
    prepare?.(r);
    Object.assign(r.b, { mover, enemy: 1 - mover, side: 9, invasion: 255, listPlace: 0 });
    chooseInvasionTarget(r.b);
    return { b: r.b, calls };
  };

  it('the first nation listed allied to Whitestone or neutral', () => {
    const { b } = choose([12, 7, 9, 13, 20], { 12: 0, 7: 4, 9: 3, 13: 2, 20: 1 });
    expect([b.invasion, b.listPlace, b.place, b.key, b.nation, b.ox, b.oy, b.side]).toEqual([13, 4, 26, 13, 13, 46, 6, 0]);
  });

  it('status 1 is chosen too', () => {
    expect(choose([20], { 20: 1 }).b.invasion).toBe(20);
  });

  it('passes over the Maelstrom, Kaolyn and the 255s', () => {
    const { b } = choose([5, 10, 255, 255, 16], { 5: 1, 10: 1, 16: 2 });
    expect([b.invasion, b.listPlace]).toEqual([16, 5]);
  });

  it('no nation: invasion stays, the loop ends past 24', () => {
    const { b } = choose([12], { 12: 0 });
    expect([b.invasion, b.place, b.listPlace]).toEqual([255, 25, 0]);
  });

  it('a nation of 25 or more is passed over', () => {
    const { b } = choose([25, 26, 16], { 25: 2, 26: 2, 16: 2 });
    expect(b.invasion).toBe(16);
  });

  it('a knight country only with a Whitestone unit within 2 of its capital', () => {
    for (const knight of [1, 3, 14, 19]) {
      const [x, y] = ([[21, 27], [4, 24], [13, 19], [27, 20]] as [number, number][])[[1, 3, 14, 19].indexOf(knight)]!;
      const far = choose([knight, 16], { [knight]: 1, 16: 2 }, (r) => place(r.st, 1, 0, 120, x + 3, y, {}));
      expect(far.b.invasion).toBe(16);
      const near = choose([knight, 16], { [knight]: 1, 16: 2 }, (r) => place(r.st, 1, 0, 120, x + 2, y, {}));
      expect(near.b.invasion).toBe(knight);
      expect(near.calls[0]).toMatchObject({ originSide: 0, targetSide: 1, x, y, range: 3 });
      expect([near.b.px, near.b.py, near.b.range, near.b.seer, near.b.sought]).toEqual([x, y, 2, 0, 1]);
    }
  });

  it('Zhakar (24) is the last nation that may be chosen', () => {
    expect(choose([24], { 24: 2 }).b.invasion).toBe(24);
  });

  it('the knight countries\' search sets the seer afresh', () => {
    const near = choose([1], { 1: 1 }, (r) => {
      place(r.st, 1, 0, 120, 23, 27, {});
      r.b.seer = 1;
    });
    expect(near.calls[0]).toMatchObject({ originSide: 0, targetSide: 1 });
  });

  it('other nations need no search', () => {
    const { calls } = choose([16], { 16: 1 });
    expect(calls).toEqual([]);
  });

  it('for Whitestone: the same list and statuses, side = mover', () => {
    const { b } = choose([12, 16], { 12: 0, 16: 1 }, undefined, 1);
    expect([b.invasion, b.side]).toEqual([16, 1]);
  });
});

describe('Part 14: the invasion (launchInvasion)', () => {
  const invade = (invasion: number, prepare?: (r: ReturnType<typeof setup>) => void) => {
    const r = setup();
    writeCapitals(r.st);
    r.st.poke(TU + 332, 10);
    prepare?.(r);
    Object.assign(r.b, { mover: 0, enemy: 1, side: 0, invasion, order: 3 });
    const log: number[][] = [];
    vi.spyOn(objective, 'setObjective').mockImplementation((b: B) => {
      log.push([b.key, b.nation, b.unitNation, b.ox, b.oy, b.px, b.py, b.freeStr, b.order]);
    });
    launchInvasion(r.b);
    return { log, b: r.b };
  };

  it('works out the free strength and the objective at the capital', () => {
    const { log } = invade(16, (r) => place(r.st, 0, 2, 22, 10, 10, { troops: 100, quality: 2, utype: 6 }));
    expect(log).toEqual([[16, 16, 16, 23, 34, 23, 34, 100, 3]]);
  });

  it("a Highlord unit holding the capital: nothing", () => {
    const { log, b } = invade(16, (r) => place(r.st, 0, 2, 22, 23, 34, { troops: 100, utype: 6 }));
    expect(log).toEqual([]);
    expect([b.qx, b.qy, b.unitsHere, b.foundCount]).toEqual([23, 34, 1, 0]);
    expect(b.freeStr).toBe(0);
  });

  it("Whitestone's unit on the capital, or none: the invasion goes on", () => {
    expect(invade(16, (r) => place(r.st, 1, 2, 122, 23, 34, {})).log).toHaveLength(1);
    expect(invade(16).log).toHaveLength(1);
  });

  it("Silvanesti: (47, 38) when Whitestone's unit is first there", () => {
    expect(invade(18, (r) => place(r.st, 1, 2, 122, 47, 38, {})).log[0]!.slice(3, 7)).toEqual([47, 38, 47, 38]);
    expect(invade(18, (r) => place(r.st, 0, 2, 22, 47, 38, {})).log[0]!.slice(3, 7)).toEqual([48, 38, 48, 38]);
    const empty = invade(18);
    expect(empty.log[0]!.slice(3, 7)).toEqual([48, 38, 48, 38]);
    expect([empty.b.qx, empty.b.qy]).toEqual([47, 38]);
  });

  it('only for Silvanesti', () => {
    const { b } = invade(16, (r) => place(r.st, 1, 2, 122, 47, 38, {}));
    expect([b.qx, b.qy]).toEqual([23, 34]);
  });

  it('calls sumFreeStrength through its table', () => {
    const spy = vi.spyOn(invasionRoutines, 'sumFreeStrength');
    invade(16);
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe('Part 14: the free strength (sumFreeStrength)', () => {
  const free = (side: number, prepare: (r: ReturnType<typeof setup>) => void) => {
    const r = setup();
    prepare(r);
    Object.assign(r.b, { side, freeStr: 99, opening: 0 });
    sumFreeStrength(r.b);
    return r.b;
  };

  it("sums the strength of the side's units on the map with no target, to the last slot", () => {
    const b = free(0, (r) => {
      r.st.poke(TU + 332, 3);
      place(r.st, 0, 0, 20, 10, 10, { troops: 100, quality: 2 });
      place(r.st, 0, 1, 21, 10, 10, { troops: 200, quality: 2 });
      r.st.poke(TGX + 1, 7);
      place(r.st, 0, 2, 22, 255, 10, { troops: 300, quality: 2 });
      place(r.st, 0, 3, 23, 10, 10, { troops: 4, quality: 2, utype: 5 });
      place(r.st, 0, 4, 24, 10, 10, { troops: 400, quality: 2 });
    });
    expect([b.freeStr, b.slot]).toEqual([25 + 150, 4]);
  });

  it("Whitestone's slots, to its last", () => {
    const b = free(1, (r) => {
      r.st.poke(TU + 332, 0);
      r.st.poke(TU + 333, 1);
      place(r.st, 1, 0, 120, 10, 10, { troops: 100, quality: 2 });
      place(r.st, 1, 1, 121, 10, 10, { troops: 40, quality: 2 });
      place(r.st, 0, 1, 21, 10, 10, { troops: 400, quality: 2 });
    });
    expect(b.freeStr).toBe(35);
  });

  it('starts at slot 0: nothing from the bytes a slot -1 would read', () => {
    const b = free(0, (r) => {
      r.st.poke(TU + 332, 0);
      r.st.poke(UD - 4, 10);
      r.st.poke(SL - 1, 40);
      r.st.poke(TGX - 1, 255);
      place(r.st, 0, 9, 40, 10, 10, { troops: 100, quality: 2 });
      r.st.poke(TGX + 9, 7);
    });
    expect(b.freeStr).toBe(0);
  });

  it('an empty slot list gives 0', () => {
    expect(free(0, () => {}).freeStr).toBe(0);
  });
});
