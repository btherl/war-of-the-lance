// Module B, Parts 17 and 18, checked against docs/rules/objectives.md: the free units sorted
// (sortFreeUnits) and each free unit's goal (sendFreeUnit); the reserves (sendReserves) and whether a place is safe
// (checkPlaceSafe).

import { afterEach, describe, expect, it, vi } from 'vitest';
import { reserves } from './reserves';
import type { B } from './routines';
import { NA, OBJ, SL, TGX, TGY, TU, U, UD, fakeSearch, place, putSlot, putUnit, setStatus, setup, writeCapitals } from './fixture';

afterEach(() => {
  vi.restoreAllMocks();
});

function scene(mover = 0) {
  const calls = fakeSearch();
  const r = setup();
  writeCapitals(r.st);
  for (let n = 0; n < 27; n++) setStatus(r.st, n, 2);
  Object.assign(r.b, { mover, enemy: 1 - mover, side: mover, invasion: 255, next: 255, fallback: 255 });
  return { ...r, calls };
}

const target = (b: B, slot: number) => [b.st.peek(TGX + slot), b.st.peek(TGY + slot), b.st.peek(OBJ + slot)];

describe('Part 17: the free units sorted (sortFreeUnits)', () => {
  /** One unit in slot 3 (of last slot 3), sortFreeUnits run with sendFreeUnit watched; its target and objective. */
  const one = (x: number, y: number, f: Parameters<typeof place>[6], old = 7 + 32) => {
    const s = scene();
    s.st.poke(TU + 332, 3);
    place(s.st, 0, 3, 23, x, y, f);
    s.st.poke(OBJ + 3, old);
    const seen: number[] = [];
    vi.spyOn(reserves, 'sendFreeUnit').mockImplementation((b) => {
      seen.push(b.slot);
    });
    Object.assign(s.b, { next: 5, order: 1 });
    reserves.sortFreeUnits(s.b);
    return { b: s.b, st: s.st, seen, t: target(s.b, 3) };
  };

  it('sets tallyBand, tries, the count and ownOnSquare first; skips empty slots, slots off the map and slots with a target', () => {
    const s = scene();
    s.st.poke(TU + 332, 3);
    putSlot(s.st, 0, 1, 21);
    place(s.st, 0, 2, 22, 30, 30, { troops: 100 });
    s.st.poke(TGX + 2, 254);
    // An empty slot with a square on the map.
    s.st.poke(UD + 12, 30);
    s.st.poke(UD + 13, 30);
    Object.assign(s.b, { tallyBand: 9, tries: 9, tallySide: 9, ownOnSquare: 9, order: 1 });
    const spy = vi.spyOn(reserves, 'sendFreeUnit');
    reserves.sortFreeUnits(s.b);
    expect([s.b.tallyBand, s.b.tries, s.b.tallySide, s.b.ownOnSquare, s.b.loopIndex]).toEqual([0, 0, 0, 255, 4]);
    expect(target(s.b, 1)).toEqual([255, 255, 0]);
    expect(target(s.b, 2)).toEqual([254, 255, 0]);
    expect(target(s.b, 3)).toEqual([255, 255, 0]);
    expect(s.st.peek(TU + 6)).toBe(0);
    expect(spy).not.toHaveBeenCalled();
  });

  it('foot units in the far west (column below 20) are free where they are', () => {
    for (const t of [0, 1, 8]) expect(one(19, 12, { troops: 10, utype: t }).t).toEqual([19, 12, 27 + 160]);
    expect(one(19, 12, { troops: 10, utype: 3 }).t).toEqual([255, 255, 27 + 128]);
    const at20 = one(20, 12, { troops: 100 });
    expect(at20.t).toEqual([255, 255, 7 + 160]);
    expect(at20.seen).toEqual([3]);
    expect(at20.b.st.peek(TU + 6)).toBe(3);
  });

  it('units of Kaolyn, Lemish and Throtyl go home, with the order as last set', () => {
    for (const n of [5, 9, 22]) {
      const r = one(30, 30, { troops: 100, nation: n });
      const [x, y] = [r.st.peek(NA + 2 * n), r.st.peek(NA + 2 * n + 1)];
      expect(r.t).toEqual([x, y, n + 32]);
      expect(r.seen).toEqual([]);
    }
    expect(one(30, 30, { troops: 100, nation: 4 }).t).toEqual([255, 255, 7 + 160]);
  });

  it('the reserves (order 4): fleets, weak units, foot east of column 62; the rest free (order 5)', () => {
    const order = (x: number, f: Parameters<typeof place>[6]) => one(x, 30, f).t[2]! >> 5;
    expect(order(30, { troops: 100, utype: 2 })).toBe(4);
    expect(order(63, { troops: 100, utype: 0 })).toBe(4);
    expect(order(63, { troops: 100, utype: 8 })).toBe(4);
    expect(order(63, { troops: 100, utype: 1 })).toBe(4);
    expect(order(62, { troops: 100, utype: 0 })).toBe(5);
    expect(order(63, { troops: 100, utype: 3 })).toBe(5);
    expect(order(30, { troops: 49, utype: 0 })).toBe(4);
    expect(order(30, { troops: 50, utype: 0 })).toBe(5);
    expect(order(30, { troops: 49, utype: 4 })).toBe(4);
    for (const t of [5, 6, 7, 9]) expect(order(30, { troops: 1, utype: t })).toBe(5);
    // A reserve's objective is 155 (nation 27); a free unit keeps its old objective's nation.
    expect(one(30, 30, { troops: 1 }).t).toEqual([255, 255, 155]);
    expect(one(30, 30, { troops: 60 }, 200).t).toEqual([255, 255, 8 + 160]);
  });

  it('40 free units at most: the 41st is a reserve', () => {
    const s = scene();
    s.st.poke(TU + 332, 41);
    for (let i = 0; i <= 41; i++) place(s.st, 0, i, i, 30, 30, { troops: 100 });
    const seen: number[] = [];
    vi.spyOn(reserves, 'sendFreeUnit').mockImplementation((b) => {
      seen.push(b.slot);
    });
    s.b.next = 2;
    reserves.sortFreeUnits(s.b);
    expect(seen).toEqual([...Array(40).keys()]);
    for (let i = 0; i < 40; i++) expect(s.st.peek(TU + 6 + i)).toBe(i);
    expect(s.st.peek(OBJ + 40)).toBe(155);
    expect(s.st.peek(OBJ + 41)).toBe(155);
    expect(s.st.peek(TU + 46)).toBe(0);
    expect(s.b.loopIndex).toBe(40);
  });

  it("each free unit's goal (sendFreeUnit) in turn, with order 5, unless no invasion and no next target", () => {
    const run = (invasion: number, next: number, mover = 0) => {
      const s = scene(mover);
      s.st.poke(TU + 332 + mover, 4);
      place(s.st, mover, 1, 21, 30, 30, { troops: 100, owner: mover });
      place(s.st, mover, 4, 24, 31, 30, { troops: 100, owner: mover });
      // A reserve last: sortFreeUnits's loop leaves order 4, and the free units' loop sets 5.
      s.st.poke(TU + 332 + mover, 5);
      place(s.st, mover, 5, 25, 32, 30, { troops: 10, owner: mover });
      const seen: number[][] = [];
      vi.spyOn(reserves, 'sendFreeUnit').mockImplementation((b) => {
        seen.push([b.slot, b.order, b.loopIndex]);
      });
      Object.assign(s.b, { invasion, next });
      reserves.sortFreeUnits(s.b);
      return seen;
    };
    expect(run(255, 255)).toEqual([]);
    expect(run(255, 3)).toEqual([[1, 5, 0], [4, 5, 1]]);
    expect(run(4, 255)).toEqual([[1, 5, 0], [4, 5, 1]]);
    expect(run(4, 255, 1)).toEqual([[1, 5, 0], [4, 5, 1]]);
  });
});

/** A side-0 slot 3 holding unit u at (30, 30), its objective about to be given by sendFreeUnit. */
function free(u: number, f: Parameters<typeof place>[6], values: Partial<B> = {}) {
  const s = scene();
  place(s.st, 0, 3, u, 30, 30, { troops: 100, ...f });
  Object.assign(s.b, { slot: 3, order: 5, nation: 4, nextX: 33, nextY: 34 }, values);
  reserves.sendFreeUnit(s.b);
  return { ...s, t: target(s.b, 3) };
}

describe("Part 17: a free unit's goal (sendFreeUnit)", () => {
  it('reads the unit in side\'s list', () => {
    const s = scene(1);
    place(s.st, 1, 3, 123, 30, 30, { utype: 9, owner: 1 });
    Object.assign(s.b, { slot: 3, order: 5, invasion: 16 });
    reserves.sendFreeUnit(s.b);
    expect([s.b.unit, s.b.utype]).toEqual([123, 9]);
    expect(target(s.b, 3)).toEqual([23, 34, 16 + 160]);
  });

  it('no invasion: wizards, dragons and Draconians are not sent to it', () => {
    expect(free(213, { utype: 9, nation: 1 }, { next: 3 }).t).toEqual([33, 34, 3 + 160]);
  });

  it('concentrating: every free unit to Neraka', () => {
    expect(free(20, {}, { concentrate: 1, invasion: 16, next: 3 }).t).toEqual([41, 21, 12 + 160]);
  });

  it("Silvanesti invaded: every free unit to (47, 41) or, an even unit, (49, 41), with nation as last set", () => {
    expect(free(25, {}, { invasion: 18 }).t).toEqual([47, 41, 4 + 160]);
    expect(free(26, {}, { invasion: 18 }).t).toEqual([49, 41, 4 + 160]);
    expect(free(21, {}, { invasion: 18 }).t).toEqual([47, 41, 4 + 160]);
    expect(free(29, { utype: 5 }, { invasion: 18 }).t).toEqual([47, 41, 4 + 160]);
  });

  it("Silvanesti's arm with alwaysZero 2 or more (never in B) leaves the dragons out", () => {
    expect(free(29, { utype: 5, nation: 1 }, { invasion: 18, alwaysZero: 2, next: 255 }).t).toEqual([48, 38, 18 + 160]);
    expect(free(29, { utype: 5, nation: 1 }, { invasion: 18, alwaysZero: 1, next: 255 }).t).toEqual([47, 41, 4 + 160]);
    expect(free(25, { utype: 0, nation: 1 }, { invasion: 18, alwaysZero: 2, next: 255 }).t).toEqual([47, 41, 4 + 160]);
  });

  it("another invasion: wizards, dragons and Draconians (units above 3) to the invaded capital", () => {
    expect(free(213, { utype: 9 }, { invasion: 16, next: 3 }).t).toEqual([23, 34, 16 + 160]);
    expect(free(30, { utype: 5 }, { invasion: 16, next: 3 }).t).toEqual([23, 34, 16 + 160]);
    expect(free(4, { utype: 8 }, { invasion: 16, next: 3 }).t).toEqual([23, 34, 16 + 160]);
    expect(free(3, { utype: 8, nation: 1 }, { invasion: 16, next: 3 }).t).toEqual([33, 34, 3 + 160]);
    expect(free(40, { utype: 0, nation: 1 }, { invasion: 16, next: 3 }).t).toEqual([33, 34, 3 + 160]);
    expect(free(40, { utype: 7, nation: 1 }, { invasion: 16, next: 255 }).t).toEqual([255, 255, 0]);
  });

  it('Palanthus invaded with a next target: no Draconians to it', () => {
    expect(free(4, { utype: 8, nation: 1 }, { invasion: 15, next: 3 }).t).toEqual([33, 34, 3 + 160]);
    expect(free(4, { utype: 8, nation: 1 }, { invasion: 15, next: 255 }).t).toEqual([25, 12, 15 + 160]);
    expect(free(213, { utype: 9 }, { invasion: 15, next: 3 }).t).toEqual([25, 12, 15 + 160]);
    expect(free(4, { utype: 8 }, { invasion: 14, next: 3 }).t).toEqual([13, 19, 14 + 160]);
  });

  it("Blode's units: to (41, 27), or by strategy below 2 to (43, 37) or (47, 41); (39, 30) when the place is neutral", () => {
    const blode = (u: number, strategy: number, neutral: number) => {
      const s = scene();
      for (const n of [18, 24]) setStatus(s.st, n, 1);
      setStatus(s.st, neutral, 2);
      place(s.st, 0, 3, u, 30, 30, { troops: 100, nation: 0 });
      Object.assign(s.b, { slot: 3, order: 5, nation: 4, next: 3, nextX: 33, nextY: 34, strategy });
      reserves.sendFreeUnit(s.b);
      return [...target(s.b, 3), s.b.unitNation];
    };
    expect(blode(57, 2, 0)).toEqual([41, 27, 27 + 160, 24]);
    expect(blode(57, 2, 24)).toEqual([39, 30, 27 + 160, 24]);
    expect(blode(57, 1, 0)).toEqual([43, 37, 27 + 160, 18]);
    expect(blode(58, 1, 0)).toEqual([47, 41, 27 + 160, 18]);
    expect(blode(58, 0, 18)).toEqual([39, 30, 27 + 160, 18]);
    expect(blode(58, 3, 18)).toEqual([41, 27, 27 + 160, 24]);
  });

  it('Lemish and Throtyl go home; others to the next target, or nowhere', () => {
    expect(free(40, { nation: 9 }, { next: 3 }).t).toEqual([30, 24, 9 + 160]);
    expect(free(40, { nation: 22 }, { next: 3 }).t).toEqual([34, 17, 22 + 160]);
    expect(free(40, { nation: 1 }, { next: 3 }).t).toEqual([33, 34, 3 + 160]);
    expect(free(40, { nation: 1 }, { next: 255 }).t).toEqual([255, 255, 0]);
  });
});

describe('Part 18: whether a place is safe (checkPlaceSafe)', () => {
  const safe = (units: [number, number, number][], x = 30, mover = 0) => {
    const s = scene(mover);
    units.forEach(([side, ux, uy], i) => place(s.st, side, 10 + i, 20 + 100 * side + i, ux, uy, { owner: side }));
    Object.assign(s.b, { px: x, py: 30, ox: x, oy: 30, tx: 1, ty: 2, tries: 7 });
    reserves.checkPlaceSafe(s.b);
    return { b: s.b, calls: s.calls, t: [s.b.tries, s.b.tx, s.b.ty] };
  };

  it('no one near: safe, and the target is the place; searches 4 around it both ways', () => {
    const r = safe([]);
    expect(r.t).toEqual([1, 30, 30]);
    expect(r.calls.map((c) => [c.originSide, c.targetSide, c.range, c.x, c.y])).toEqual([[0, 1, 5, 30, 30], [1, 0, 5, 30, 30]]);
    expect(safe([], 30, 1).calls.map((c) => [c.originSide, c.targetSide])).toEqual([[1, 0], [0, 1]]);
  });

  it("an enemy unit nearer than any of the mover's: not safe", () => {
    expect(safe([[1, 32, 30], [0, 33, 30]]).t).toEqual([0, 1, 2]);
    expect(safe([[1, 32, 30], [0, 32, 31]]).t).toEqual([1, 30, 30]);
    expect(safe([[1, 34, 30]]).t).toEqual([0, 1, 2]);
    expect(safe([[1, 35, 30]]).t).toEqual([1, 30, 30]);
    expect(safe([[1, 34, 30]]).b.bandStrength).toBe(4);
  });

  it("three or more units on the place, the mover's first: not safe (west of column 63)", () => {
    expect(safe([[0, 30, 30], [0, 30, 30], [0, 30, 30]]).t).toEqual([0, 1, 2]);
    expect(safe([[0, 30, 30], [0, 30, 30]]).t).toEqual([1, 30, 30]);
    expect(safe([[0, 30, 30], [0, 30, 30], [1, 30, 30]], 30, 1).t).toEqual([1, 30, 30]);
    expect(safe([[1, 30, 30], [1, 30, 30], [1, 30, 30]], 30, 1).t).toEqual([0, 1, 2]);
    expect(safe([[0, 62, 30], [0, 62, 30], [0, 62, 30]], 62).t).toEqual([0, 1, 2]);
    const east = safe([[0, 63, 30], [0, 63, 30], [0, 63, 30]], 63);
    expect(east.t).toEqual([1, 63, 30]);
    expect(east.b.unitsHere).toBe(0);
  });
});

describe('Part 18: the reserves (sendReserves)', () => {
  /** A reserve (order 4) in slot 3 of side mover's list at (x, y); the reserves given their places. */
  const reserve = (x: number, y: number, prepare?: (s: ReturnType<typeof scene>) => void, f = {}) => {
    const s = scene();
    s.st.poke(TU + 332, 3);
    place(s.st, 0, 3, 23, x, y, { troops: 100, nation: 11, ...f });
    s.st.poke(OBJ + 3, 4 * 32 + 6);
    prepare?.(s);
    reserves.sendReserves(s.b);
    return { ...s, t: target(s.b, 3) };
  };

  it('with no ally, the nearest gathering point', () => {
    const r = reserve(30, 30);
    expect(r.t).toEqual([24, 35, 155]);
    expect([r.b.loopSide, r.b.key, r.b.best]).toEqual([2, 27, 6]);
  });

  it('a capital of status 0 or 4 is a place; a gathering point at the same distance found later replaces it', () => {
    expect(reserve(30, 30, (s) => setStatus(s.st, 9, 0)).t).toEqual([24, 35, 155]);
    expect(reserve(30, 30, (s) => setStatus(s.st, 9, 4)).t).toEqual([24, 35, 155]);
    expect(reserve(30, 29, (s) => setStatus(s.st, 9, 0)).t).toEqual([30, 24, 155]);
  });

  it('a safe place nearer than 4 ends the search; at 4 it goes on', () => {
    const r = reserve(39, 26, (s) => setStatus(s.st, 17, 0));
    expect(r.t).toEqual([39, 24, 155]);
    expect([r.b.key, r.b.loopSide, r.b.best, r.b.qx, r.b.qy]).toEqual([256, 2, 2, 39, 24]);
    expect(reserve(39, 28, (s) => setStatus(s.st, 17, 0)).t).toEqual([41, 24, 155]);
    expect(reserve(39, 27, (s) => setStatus(s.st, 17, 0)).t).toEqual([39, 24, 155]);
  });

  it('statuses 1, 2 and 3 are not places, nor Kothas, the Maelstrom or Mithas', () => {
    expect(reserve(47, 20, (s) => setStatus(s.st, 6, 0)).t).toEqual([47, 18, 155]);
    expect(reserve(47, 20, (s) => setStatus(s.st, 6, 4)).t).toEqual([47, 18, 155]);
    for (const st of [1, 2, 3]) expect(reserve(47, 20, (s) => setStatus(s.st, 6, st)).t).toEqual([43, 23, 155]);
    const sea = reserve(60, 15, (s) => {
      for (const n of [8, 10, 11]) setStatus(s.st, n, 0);
    });
    expect(sea.t).toEqual([53, 26, 155]);
  });

  it('an unsafe place is passed over', () => {
    const enemy = reserve(47, 20, (s) => {
      setStatus(s.st, 6, 0);
      place(s.st, 1, 0, 120, 47, 17, { owner: 1 });
    });
    expect(enemy.t).toEqual([43, 23, 155]);
    const crowded = reserve(47, 20, (s) => {
      setStatus(s.st, 6, 0);
      for (let i = 0; i < 3; i++) place(s.st, 0, i, 20 + i, 47, 18, {});
    });
    expect(crowded.t).toEqual([43, 23, 155]);
  });

  it('no safe place: the reserve stays where it is', () => {
    const r = reserve(47, 20, (s) => {
      vi.spyOn(reserves, 'checkPlaceSafe').mockImplementation((b) => {
        b.tries = 0;
      });
      void s;
    });
    expect(r.t).toEqual([47, 20, 155]);
    expect([r.b.best, r.b.px, r.b.py]).toEqual([255, 47, 20]);
  });

  it("checkPlaceSafe is asked about each place from the place, and the slot's square read again after", () => {
    const seen: number[][] = [];
    reserve(30, 30, () => {
      vi.spyOn(reserves, 'checkPlaceSafe').mockImplementation((b) => {
        seen.push([b.px, b.py, b.ox, b.oy]);
        b.tries = 0;
      });
    });
    expect(seen[0]).toEqual([40, 18, 40, 18]);
    expect(seen).toHaveLength(27);
  });

  it('east of column 62: its own nation\'s capital', () => {
    expect(reserve(63, 10).t).toEqual([66, 10, 155]);
    expect(reserve(62, 10).t[0]).not.toBe(66);
  });

  it('other orders and fleets are passed over; empty slots are not', () => {
    expect(reserve(30, 30, undefined, { utype: 2 }).t).toEqual([255, 255, 4 * 32 + 6]);
    const other = reserve(30, 30, (s) => s.st.poke(OBJ + 3, 5 * 32 + 6));
    expect(other.t).toEqual([255, 255, 5 * 32 + 6]);
    expect(other.b.order).toBe(5);
    const empty = scene();
    empty.st.poke(TU + 332, 1);
    empty.st.poke(OBJ + 0, 4 * 32);
    empty.st.poke(OBJ + 1, 4 * 32);
    empty.st.poke(U(4), 13);
    reserves.sendReserves(empty.b);
    expect(target(empty.b, 0)).toEqual([46, 6, 155]);
    expect(target(empty.b, 1)).toEqual([46, 6, 155]);
    expect(empty.b.loopIndex).toBe(2);
  });

  it("an empty slot whose unit 255 reads as a fleet is passed over", () => {
    const s = scene();
    s.st.poke(TU + 332, 0);
    s.st.poke(OBJ, 4 * 32);
    s.st.poke(U(7), 6);
    reserves.sendReserves(s.b);
    expect(target(s.b, 0)).toEqual([255, 255, 128]);
  });

  it("the slots run from 0: the slot before slot 0 is never read, in either loop", () => {
    const s = scene();
    s.st.poke(TU + 332, 0);
    s.st.poke(SL - 1, 30);
    s.st.poke(UD - 4, 30);
    s.st.poke(UD - 3, 30);
    s.st.poke(TGX - 1, 255);
    s.st.poke(OBJ - 1, 128);
    putUnit(s.st, 30, { troops: 100 });
    s.b.next = 3;
    vi.spyOn(reserves, 'sendFreeUnit').mockImplementation(() => {});
    const before = s.st.bytes.slice();
    reserves.sortFreeUnits(s.b);
    reserves.sendReserves(s.b);
    expect(s.st.bytes).toEqual(before);
  });

  it("Whitestone's fleets are passed over, and a Whitestone unit east of 62 goes to its own capital", () => {
    const s = scene(1);
    s.st.poke(TU + 333, 4);
    place(s.st, 1, 3, 123, 30, 30, { troops: 100, owner: 1, utype: 2 });
    s.st.poke(OBJ + 3, 4 * 32);
    place(s.st, 1, 4, 124, 63, 30, { troops: 100, owner: 1, nation: 13 });
    s.st.poke(OBJ + 4, 4 * 32);
    reserves.sendReserves(s.b);
    expect(target(s.b, 3)).toEqual([255, 255, 128]);
    expect(target(s.b, 4)).toEqual([46, 6, 155]);
  });

  it("Whitestone's reserves, in Whitestone's list", () => {
    const s = scene(1);
    s.st.poke(TU + 333, 3);
    place(s.st, 1, 3, 123, 30, 30, { troops: 100, owner: 1 });
    s.st.poke(OBJ + 3, 4 * 32);
    reserves.sendReserves(s.b);
    expect(target(s.b, 3)).toEqual([24, 35, 155]);
  });
});
