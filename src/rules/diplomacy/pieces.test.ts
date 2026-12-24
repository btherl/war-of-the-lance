// Module E's shared pieces tested alone, from docs/rules/diplomacy.md: the country of a square
// ("Terms and names"), a square's listing and the stacking count (Part 17), the menu's and the
// cursor's keys (Part 2), each against the doc's rules term by term.

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { KeyWait, MapTablesApi } from '../../engine/api';
import { COUNTRY_DATA, COUNTRY_INDEX, MAP, MG, SL, StateBlock, TU, UD, UN } from '../../engine/state/block';
import { mapRoutines } from '../map/routines';
import { testContext } from '../testing/context';
import { fac } from '../../engine/applesoft/fac';
import { maelstromSquare } from './deploy';
import { countryOf, cursorKeys, listSquare, menuKey, stackingCount, stepX, stepY } from './pieces';
import type { Cursor } from './pieces';

afterEach(() => vi.restoreAllMocks());

const U3 = MG + 255 * 3;
const U6 = MG + 255 * 6;

function tables(maxX = 69, maxY = 47): MapTablesApi {
  return {
    tileHeight: new Uint8Array(128),
    tileElevation: new Uint8Array(128),
    tileCost: new Uint8Array(128),
    positionBase: UD,
    mapBase: MAP,
    slotCounts: [180, 160],
    maxX,
    maxY,
    twoWay: false,
    stepMajor: new Uint8Array(129),
    stepMinor: new Uint8Array(129),
    arcMasks: new Uint8Array(8),
  };
}

/** The standard direction table: N, NE, E, SE, S, SW, W, NW. */
function directions(st: StateBlock): void {
  const dx = [0, 1, 1, 1, 0, -1, -1, -1];
  const dy = [-1, -1, 0, 1, 1, 1, 0, -1];
  for (let d = 1; d <= 8; d++) {
    st.poke(TU + 687 + d, dx[d - 1]! + 1);
    st.poke(TU + 695 + d, dy[d - 1]! + 1);
  }
}

const unit = (st: StateBlock, u: number, type: number, side = 0, nation = 1) => {
  st.poke(U6 + u, 3 * type + side);
  st.poke(U3 + u, nation);
};
const terrainAt = (st: StateBlock, x: number, y: number, terrain: number, code: number) => {
  st.poke(MAP + 70 * y + x, code);
  st.poke(TU + 94 + code, terrain);
};

describe('the direction table', () => {
  it('x from TU + 687 + d, y from TU + 695 + d, each less 1, for any d', () => {
    const st = new StateBlock();
    for (let k = 0; k < 30; k++) st.poke(TU + 680 + k, k);
    for (const d of [1, 3, 8, 9, 12]) {
      expect(stepX(st, d)).toBe(687 + d - 680 - 1);
      expect(stepY(st, d)).toBe(695 + d - 680 - 1);
    }
  });
});

describe('the country of (x, y)', () => {
  /** Column x's bytes at offset 20 of the country data (past 255 for x > 39). */
  const column = (st: StateBlock, x: number, bytes: number[]) => {
    st.poke(COUNTRY_INDEX + x, 20);
    bytes.forEach((b, k) => st.poke(COUNTRY_DATA + 20 + (x > 39 ? 255 : 0) + k, b));
  };
  // Nation 4 for 3 rows (run 2), code 30 (none) with run 0: 16 rows, nation 6 for 1 row, the end.
  const BYTES = [2 * 32 + 4, 30, 6, 31];

  it('runs of 1 + run rows, code 30 15 rows more and none, code 31 none to the end', () => {
    for (const x of [5, 39, 40, 60]) {
      const st = new StateBlock();
      column(st, x, BYTES);
      const got = Array.from({ length: 24 }, (_, y) => countryOf(st, x, y));
      expect(got).toEqual([4, 4, 4, ...Array(16).fill(27), 6, 27, 27, 27, 27]);
    }
  });

  it('x above 39 reads 255 bytes further on; x of 39 does not', () => {
    const st = new StateBlock();
    st.poke(COUNTRY_INDEX + 39, 20);
    st.poke(COUNTRY_INDEX + 40, 20);
    st.poke(COUNTRY_DATA + 20, 3 * 32 + 8);
    st.poke(COUNTRY_DATA + 275, 3 * 32 + 9);
    expect(countryOf(st, 39, 0)).toBe(8);
    expect(countryOf(st, 40, 0)).toBe(9);
  });

  it('code 29 is a nation like any other', () => {
    const st = new StateBlock();
    column(st, 3, [29, 31]);
    expect(countryOf(st, 3, 0)).toBe(29);
    expect(countryOf(st, 3, 1)).toBe(27);
  });
});

describe('listing a square', () => {
  it('UN + e the slots, the count, the first side (255 when empty, the bytes past kept)', () => {
    const { ctx } = testContext({ state: new StateBlock(), screen: false, seed: 1 });
    ctx.tables = tables();
    ctx.state.poke(UN + 2, 77);
    vi.spyOn(mapRoutines, 'unitsInSquare').mockReturnValueOnce([{ side: 1, slot: 9 }, { side: 0, slot: 4 }] as never);
    expect(listSquare(ctx, 3, 4)).toEqual({ count: 2, firstSide: 1 });
    expect([ctx.state.peek(UN), ctx.state.peek(UN + 1), ctx.state.peek(UN + 2)]).toEqual([9, 4, 77]);
    vi.spyOn(mapRoutines, 'unitsInSquare').mockReturnValueOnce([] as never);
    expect(listSquare(ctx, 3, 4)).toEqual({ count: 0, firstSide: 255 });
    expect(ctx.state.peek(UN)).toBe(9);
  });
});

describe('the stacking count', () => {
  /** The doc's rule, written out term by term. */
  function rule(t: number, others: number[], terrain: number, tile: number, nation: number): number {
    let big = t < 2 || t === 8 ? 1 : 0;
    let fliers = t > 2 && t < 6 ? 1 : 0;
    for (const v of others) {
      if (v < 2 || v === 8) big++;
      if (v === 3 || v === 4 || v === 5) fliers++;
    }
    const city = terrain === 9 || terrain === 18 ? 1 : 0;
    const stack = (big > 2 + city ? 1 : 0) + (fliers > 2 ? 1 : 0);
    if (stack) return stack;
    if (t === 2) return terrain === 7 || (terrain > 8 && terrain < 13) || tile < 21 ? 0 : 2;
    const cls = (t > 2 && t < 7 ? 1 : 0) + 3 * (t === 9 ? 1 : 0);
    const mountain = [0, 5, 6, 21, 24].includes(nation);
    if (terrain === 20 || (cls === 0 && terrain === 19) || terrain === 7 || terrain === 10 || terrain === 11) return 2;
    if (terrain === 3 && cls === 0 && !mountain) return 2;
    return 0;
  }

  const count = (t: number, others: number[], terrain: number, tile: number, nation: number, side = 0) => {
    const st = new StateBlock();
    const u = 100;
    unit(st, u, t, side, nation + 128 + 32);
    others.forEach((v, e) => {
      unit(st, 10 + e, v);
      st.poke(UN + e, e);
      st.poke(SL + e + 180 * side, 10 + e);
    });
    terrainAt(st, 5, 6, terrain, tile);
    return stackingCount(st, u, 5, 6, others.length, side);
  };

  it('every type with every other type, alone and in pairs, on each kind of terrain', () => {
    const terrains = [0, 3, 7, 8, 9, 10, 11, 12, 13, 18, 19, 20];
    for (let t = 0; t <= 9; t++) {
      for (const terrain of terrains) {
        for (const tile of [20, 21, 40]) {
          for (const nation of [0, 1, 5, 6, 21, 24]) {
            expect(count(t, [], terrain, tile, nation)).toBe(rule(t, [], terrain, tile, nation));
          }
        }
        for (let v = 0; v <= 9; v++) {
          for (const others of [[v, v], [v, v, v]]) {
            for (const side of [0, 1]) {
              expect(count(t, others, terrain, 40, 1, side), `t ${t} others ${others} terrain ${terrain}`)
                .toBe(rule(t, others, terrain, 40, 1));
            }
          }
        }
      }
    }
  });

  it('the unit itself in the listing is passed over', () => {
    const st = new StateBlock();
    unit(st, 100, 0, 0);
    unit(st, 101, 0, 0);
    unit(st, 102, 0, 0);
    [100, 101, 102].forEach((v, e) => {
      st.poke(UN + e, e);
      st.poke(SL + e, v);
    });
    terrainAt(st, 5, 6, 0, 40);
    expect(stackingCount(st, 100, 5, 6, 3, 0)).toBe(1);
    st.poke(SL + 1, 100);
    expect(stackingCount(st, 100, 5, 6, 3, 0)).toBe(0);
  });

  it('entries read at SL + slot + 180 × first side', () => {
    const st = new StateBlock();
    unit(st, 100, 0, 1);
    for (let e = 0; e < 2; e++) {
      unit(st, 10 + e, 0, 1);
      st.poke(UN + e, e);
      st.poke(SL + 180 + e, 10 + e);
    }
    for (let e = 0; e < 2; e++) {
      unit(st, 20 + e, 6, 0);
      st.poke(SL + e, 20 + e);
    }
    terrainAt(st, 5, 6, 0, 40);
    expect(stackingCount(st, 100, 5, 6, 2, 1)).toBe(1);
    expect(stackingCount(st, 100, 5, 6, 2, 0)).toBe(0);
  });
});

describe('a menu\'s keys', () => {
  const press = (key: number, sel: number, max = 5, step = 2) => {
    const { ctx } = testContext({ state: new StateBlock(), screen: false, seed: 1 });
    const g = menuKey(ctx, 'T', sel, max, step);
    g.next();
    const r = g.next(key);
    return r.done ? r.value : 'waiting';
  };

  it('each arrow and letter; other keys wait again; the ends refuse', () => {
    expect([8, 74, 21, 75, 10, 77, 11, 73].map((k) => press(k, 2))).toEqual([1, 1, 3, 3, 4, 4, 0, 0]);
    expect([72, 76, 78, 9, 12, 20, 22].map((k) => press(k, 2))).toEqual(Array(7).fill('waiting'));
    expect(press(32, 2)).toBe(undefined);
    expect(press(8, 0)).toBe(0);
    expect(press(21, 5)).toBe(5);
    expect(press(10, 4)).toBe(4);
    expect(press(11, 1)).toBe(1);
    expect(press(10, 3)).toBe(5);
  });
});

describe('the cursor\'s keys', () => {
  const run = (c: Cursor, keys: number[], maxX = 69, maxY = 47, screen = false) => {
    const st = new StateBlock();
    directions(st);
    const { ctx } = testContext({ state: st, screen, seed: 1 });
    ctx.tables = tables(maxX, maxY);
    const waits: KeyWait[] = [];
    const g = cursorKeys(ctx, c);
    let r = g.next();
    for (const k of keys) {
      if (r.done) break;
      waits.push(r.value);
      r = g.next(k);
    }
    return { waits, done: r.done };
  };

  it('every key\'s direction; the cursor steps; space ends', () => {
    const keys: [number, number, number][] = [
      [73, 0, -1], [11, 0, -1], [56, 0, -1], [79, 1, -1], [57, 1, -1], [75, 1, 0], [21, 1, 0], [54, 1, 0],
      [44, 1, 1], [51, 1, 1], [77, 0, 1], [10, 0, 1], [50, 0, 1], [78, -1, 1], [49, -1, 1],
      [74, -1, 0], [8, -1, 0], [52, -1, 0], [85, -1, -1], [55, -1, -1],
    ];
    for (const [k, dx, dy] of keys) {
      for (const screen of [false, true]) {
        const c = { x: 10, y: 10 };
        const r = run(c, [k, 32], 69, 47, screen);
        expect(c, `key ${k}`).toEqual({ x: 10 + dx, y: 10 + dy });
        expect(r.done).toBe(true);
      }
    }
    const c = { x: 10, y: 10 };
    run(c, [65, 32]);
    expect(c).toEqual({ x: 10, y: 10 });
  });

  it('a move off the map is refused at each edge; the edges themselves are reached', () => {
    const cases: [Cursor, number, Cursor][] = [
      [{ x: 0, y: 5 }, 74, { x: 0, y: 5 }], [{ x: 1, y: 5 }, 74, { x: 0, y: 5 }],
      [{ x: 5, y: 0 }, 73, { x: 5, y: 0 }], [{ x: 5, y: 1 }, 73, { x: 5, y: 0 }],
      [{ x: 20, y: 5 }, 75, { x: 20, y: 5 }], [{ x: 19, y: 5 }, 75, { x: 20, y: 5 }],
      [{ x: 5, y: 12 }, 77, { x: 5, y: 12 }], [{ x: 5, y: 11 }, 77, { x: 5, y: 12 }],
      [{ x: 20, y: 12 }, 44, { x: 20, y: 12 }], [{ x: 0, y: 0 }, 85, { x: 0, y: 0 }],
      [{ x: 20, y: 0 }, 79, { x: 20, y: 0 }], [{ x: 0, y: 12 }, 78, { x: 0, y: 12 }],
      [{ x: 19, y: 0 }, 79, { x: 19, y: 0 }], [{ x: 20, y: 11 }, 44, { x: 20, y: 11 }],
    ];
    for (const [from, key, to] of cases) {
      const c = { ...from };
      run(c, [key, 32], 20, 12);
      expect(c, `${JSON.stringify(from)} key ${key}`).toEqual(to);
    }
  });

  it('a stray direction table: the check uses the table, the step its own parts (stopping at an edge)', () => {
    // N's table entry says (+1, +1): allowed at (20, 5) with maxX 25; the step itself goes N.
    const st = new StateBlock();
    directions(st);
    st.poke(TU + 688, 2);
    st.poke(TU + 696, 2);
    const { ctx } = testContext({ state: st, screen: false, seed: 1 });
    ctx.tables = tables(25, 12);
    let c = { x: 25, y: 5 };
    let g = cursorKeys(ctx, c);
    g.next();
    g.next(73);
    expect(c).toEqual({ x: 25, y: 5 }); // (26, 6) is off the map
    c = { x: 20, y: 5 };
    g = cursorKeys(ctx, c);
    g.next();
    g.next(73);
    expect(c).toEqual({ x: 20, y: 4 });
    // E's entry says (0, 0) at x = maxX: allowed, and the step stops at the edge.
    st.poke(TU + 690, 1);
    c = { x: 25, y: 5 };
    g = cursorKeys(ctx, c);
    g.next();
    g.next(75);
    expect(c).toEqual({ x: 25, y: 5 });
    // SE's entry (0, 0) at x = maxX, y < maxY: x stops, so y is not stepped either.
    st.poke(TU + 691, 1);
    st.poke(TU + 699, 1);
    c = { x: 25, y: 5 };
    g = cursorKeys(ctx, c);
    g.next();
    g.next(44);
    expect(c).toEqual({ x: 25, y: 5 });
    // S's entry (0, 0) at y = maxY; W's at x = 0; N's at y = 0; SW's at (0, y): each stops.
    st.poke(TU + 700, 1);
    st.poke(TU + 694, 1);
    st.poke(TU + 688, 1);
    st.poke(TU + 696, 1);
    st.poke(TU + 692, 1);
    st.poke(TU + 700, 1);
    for (const [from, key, to] of [
      [{ x: 3, y: 12 }, 77, { x: 3, y: 12 }], [{ x: 0, y: 3 }, 74, { x: 0, y: 3 }],
      [{ x: 3, y: 0 }, 73, { x: 3, y: 0 }], [{ x: 3, y: 12 }, 78, { x: 3, y: 12 }],
    ] as [Cursor, number, Cursor][]) {
      c = { ...from };
      g = cursorKeys(ctx, c);
      g.next();
      g.next(key);
      expect(c, `key ${key}`).toEqual(to);
    }
  });

  it('with a unit: moveOneSquare from the unit\'s entry (UD + 4 × (slot + 180 × side)); none given leaves the cursor', () => {
    const st = new StateBlock();
    directions(st);
    st.poke(UD + 4 * (3 + 180), 12);
    st.poke(UD + 4 * (3 + 180) + 1, 13);
    const { ctx } = testContext({ state: st, screen: true, seed: 1 });
    ctx.tables = tables();
    const moved: number[][] = [];
    const calls: unknown[][] = [];
    vi.spyOn(mapRoutines, 'moveOneSquare').mockImplementation((_s, _t, side, slot, d) => {
      calls.push([side, slot, d]);
      return calls.length === 1 ? [12, 14] : undefined as never;
    });
    vi.spyOn(ctx.screen!.map, 'movedUnit').mockImplementation((x, y) => { moved.push([x, y]); });
    const c = { x: 12, y: 13 };
    const g = cursorKeys(ctx, c, { side: 1, slot: 3 });
    expect(g.next().value).toEqual({ kind: 'cursor', prompt: 'MOVE CURSOR', x: 12, y: 13, side: 1 });
    expect(g.next(77).value).toEqual({ kind: 'cursor', prompt: 'MOVE CURSOR', x: 12, y: 14, side: 1 });
    g.next(77);
    expect(c).toEqual({ x: 12, y: 14 });
    expect(calls).toEqual([[1, 3, 4], [1, 3, 4]]);
    expect(moved).toEqual([[12, 13], [12, 13]]);
    // Any other key does nothing, with a unit too.
    g.next(65);
    expect(calls).toHaveLength(2);
  });
});

describe('the Maelstrom\'s square (Part 16)', () => {
  /** One try at (58, 12), empty, with RND v: whether it was taken (else the next square is tried). */
  const first = (v: number) => {
    const { ctx } = testContext({ state: new StateBlock(), screen: false, seed: 1 });
    ctx.tables = tables();
    vi.spyOn(mapRoutines, 'unitsInSquare').mockReturnValue([] as never);
    const draws = [v];
    ctx.rnd = () => draws.shift() ?? 0.5;
    return maelstromSquare(ctx, 8, 0)[0] === 58;
  };
  const rep = (x: number) => {
    const ulp = 2 ** (Math.floor(Math.log2(x)) - 31);
    return Math.round(x / ulp) * ulp;
  };
  /** An RND whose stored 99 × RND is exactly p. */
  const exact99 = (p: number) => {
    const v0 = rep(p / 99);
    const ulp = 2 ** (Math.floor(Math.log2(v0)) - 31);
    for (let k = 0; k <= 64; k++) for (const v of [v0 + k * ulp, v0 - k * ulp]) if (fac(v).mul(99).st() === p) return v;
    throw new Error('none');
  };

  it('taken when 99 × RND (stored) is above 25', () => {
    expect(first(exact99(25))).toBe(false);
    expect(first(rep(25.5 / 99))).toBe(true);
    expect(first(rep(24.6 / 99))).toBe(false);
    expect(first(rep(25.1 / 100))).toBe(false); // 99 × RND 24.85; 100 × RND would pass
    expect(first(rep(25.2 / 99))).toBe(true); // 98 × RND would not pass
  });
});
