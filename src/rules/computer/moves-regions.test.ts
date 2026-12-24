// Module C's Part 15, checked against docs/rules/computer-moves.md: a fleet's sea region. findRegionSquare (a
// region's square, region 2 by the fleet's column, any number from 8 on), measureLandingDistance (the landing's
// measure, with alwaysZero for the row), chooseRegion (the goal region from the landing and its country, at the
// edges of each box) and chooseNextSquare (the western detour, the goal region and its exception, an empty
// fleet keeping a near target, the region's square and the next region's, and U1 written with the
// low byte).

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  TGX, TGY, U, changes, cSetup, noCountries, placeOn, setColumn, setTerrain, setTile, valueChanges, type MoveUnitFields,
} from './moves-fixture';
import { regions } from './moves-regions';

afterEach(() => {
  vi.restoreAllMocks();
});

function mk() {
  const r = cSetup();
  noCountries(r.st);
  return r;
}

/**
 * The fleet unit 20 in the Highlord's slot 3 at (x, y), read by readUnit as the mover, with the
 * landing, goal, target and the other values given.
 */
function fleet(r: ReturnType<typeof mk>, x: number, y: number, f: MoveUnitFields, values: Record<string, number>) {
  placeOn(r.st, 0, 3, 20, x, y, { utype: 2, op: 9, ...f });
  const c = r.c;
  Object.assign(c, { side: 0, unit: 20, mover: 20, slot: 3 });
  c.readUnit();
  Object.assign(c, values);
  return c;
}

describe("findRegionSquare: a region's square", () => {
  it('each region, region 2 by the column, 8 and anything above it (27, 29); only tx and ty set', () => {
    const want: [number, number][] = [[49, 46], [65, 35], [63, 13], [51, 1], [37, 1], [24, 4], [17, 4], [20, 29]];
    for (let v = 0; v <= 14; v++) {
      const { c } = mk();
      Object.assign(c, { workA: v, x: 11, tx: 99, ty: 99 });
      const before = c.copyValues();
      regions.findRegionSquare(c);
      const [tx, ty] = want[v] ?? [27, 29];
      expect(valueChanges(before, c.copyValues())).toEqual({ tx, ty });
    }
    const { c } = mk();
    Object.assign(c, { workA: 2, x: 10 });
    regions.findRegionSquare(c);
    expect([c.tx, c.ty]).toEqual([63, 10]);
  });
});

describe('measureLandingDistance: the distance from the landing to the target, with alwaysZero for the row', () => {
  it('the larger of |landX − tx| and |landY − alwaysZero|', () => {
    const { c } = mk();
    Object.assign(c, { landX: 30, landY: 5, tx: 20 });
    regions.measureLandingDistance(c);
    expect([c.workB, c.workA, c.dist]).toEqual([10, 5, 10]);
    Object.assign(c, { landX: 12, landY: 15, tx: 20 });
    regions.measureLandingDistance(c);
    expect([c.workB, c.workA, c.dist]).toEqual([8, 15, 15]);
    Object.assign(c, { landX: 30, landY: 10, tx: 20, alwaysZero: 0 });
    regions.measureLandingDistance(c);
    expect(c.dist).toBe(10);
    // alwaysZero is read: it is always 0 in a run.
    Object.assign(c, { landX: 20, landY: 3, tx: 20, alwaysZero: 9 });
    regions.measureLandingDistance(c);
    expect([c.workA, c.dist]).toEqual([6, 6]);
  });
});

describe('chooseRegion: the region to head for', () => {
  const goalFor = (landX: number, landY: number, country?: number) => {
    const r = mk();
    if (country !== undefined) setColumn(r.st, landX, [[country, 48]]);
    const chooseNextSquare = vi.spyOn(regions, 'chooseNextSquare').mockImplementation(() => {});
    Object.assign(r.c, { landX, landY });
    regions.chooseRegion(r.c);
    expect(chooseNextSquare).toHaveBeenCalledWith(r.c);
    vi.restoreAllMocks();
    return r.c;
  };

  it("the landing's country into country, (qx, qy) the landing; then chooseNextSquare", () => {
    const c = goalFor(40, 10, 13);
    expect([c.qx, c.qy, c.country, c.goal]).toEqual([40, 10, 13, 3]);
  });

  it('within 2 of (25, 35): region 8', () => {
    for (const [x, y] of [[25, 35], [23, 33], [27, 37], [27, 33], [23, 37]]) expect(goalFor(x!, y!, 5).goal).toBe(8);
    for (const [x, y] of [[28, 35], [22, 35], [25, 38], [25, 32]]) expect(goalFor(x!, y!, 5).goal).toBe(0);
  });

  it('within 2 of (15, 21), or no country: region 6', () => {
    for (const [x, y] of [[15, 21], [13, 19], [17, 23]]) expect(goalFor(x!, y!, 13).goal).toBe(6);
    for (const [x, y] of [[18, 21], [12, 21], [15, 24], [15, 18]]) expect(goalFor(x!, y!, 13).goal).toBe(3);
    expect(goalFor(40, 10).goal).toBe(6);
  });

  it('otherwise by the country', () => {
    const want: Record<number, number> = { 1: 7, 2: 2, 8: 2, 11: 2, 13: 3, 15: 5, 3: 6, 4: 6, 14: 6 };
    for (let k = 0; k <= 26; k++) expect(goalFor(40, 10, k).goal).toBe(want[k] ?? 0);
  });
});

describe("chooseNextSquare: the fleet's next square", () => {
  it('step 3, the goal region: the landing when it is less than 2 farther than measureLandingDistance measures the region\'s square', () => {
    const r = mk();
    const c = fleet(r, 21, 29, { item: 7, quality: 2, troops: 40 }, { goal: 7, landX: 22, landY: 30, carrying: 1, tx: 1, ty: 1 });
    const snap = r.st.bytes.slice();
    regions.chooseNextSquare(c);
    expect([c.regionDist, c.tx, c.ty, c.item, c.loopCounter]).toEqual([30, 22, 30, 7, 7]);
    // U1 is written back unchanged (the item is still 7).
    expect(changes(r.st, snap)).toEqual([[TGX + 3, 22], [TGY + 3, 30]]);
    expect([c.ax, c.ay, c.qx, c.qy, c.dist, c.workA]).toEqual([22, 30, 21, 29, 1, 1]);
  });

  it("step 3: at exactly the measure plus 2 or more, the region's square", () => {
    // Region 3 is (51, 1); with the landing (60, 3), measureLandingDistance gives 9.
    const at = (x: number) => {
      const r = mk();
      const c = fleet(r, x, 3, { item: 3 }, { goal: 3, landX: 60, landY: 3, carrying: 1 });
      regions.chooseNextSquare(c);
      return [c.workD, c.regionDist, c.tx, c.ty];
    };
    expect(at(50)).toEqual([10, 9, 60, 3]);
    expect(at(49)).toEqual([11, 9, 51, 1]);
    expect(at(30)).toEqual([30, 9, 51, 1]);
  });

  it('step 3 is passed over by an empty fleet aiming at (15, 22) when the landing is in neither column 15 nor row 22', () => {
    const run = (values: Record<string, number>) => {
      const r = mk();
      const c = fleet(r, 16, 22, { item: 7 }, { goal: 7, landX: 30, landY: 30, carrying: 0, tx: 15, ty: 22, ...values });
      regions.chooseNextSquare(c);
      return [c.tx, c.ty];
    };
    // Passed over: step 4 keeps the target within 3.
    expect(run({})).toEqual([15, 22]);
    // Not passed over: step 3 heads for the landing.
    expect(run({ landX: 15 })).toEqual([15, 30]);
    expect(run({ landY: 22 })).toEqual([30, 22]);
    expect(run({ carrying: 1 })).toEqual([30, 30]);
    expect(run({ tx: 16 })).toEqual([30, 30]);
    expect(run({ ty: 23 })).toEqual([30, 30]);
  });

  it('step 4: an empty fleet within 3 of its target keeps it while regionSet is 0; the terrain is its square\'s', () => {
    const run = (tx: number, regionSet: number, carrying = 0) => {
      const r = mk();
      setTile(r.st, 40, 20, 33);
      setTerrain(r.st, 33, 11);
      const c = fleet(r, 40, 20, { item: 1 }, { goal: 5, landX: 10, landY: 10, carrying, tx, ty: 20, regionSet, terrain: 99, tile: 99 });
      regions.chooseNextSquare(c);
      return [c.tx, c.ty, c.regionSet, c.terrain, c.tile];
    };
    expect(run(43, 0)).toEqual([43, 20, 0, 11, 33]);
    // Region 1 is (65, 35).
    expect(run(44, 0)).toEqual([65, 35, 1, 11, 33]);
    expect(run(43, 1)).toEqual([65, 35, 1, 11, 33]);
    expect(run(43, 0, 1)).toEqual([65, 35, 1, 99, 99]);
  });

  it("step 5: the region's square; within 1 of it, the next region's, item moved one towards the goal", () => {
    const run = (x: number, y: number, item: number, goal: number) => {
      const r = mk();
      const c = fleet(r, x, y, { item }, { goal, landX: 10, landY: 10, carrying: 1 });
      const snap = r.st.bytes.slice();
      regions.chooseNextSquare(c);
      return { c, got: [c.item, c.tx, c.ty, c.regionSet], u1: changes(r.st, snap).find(([a]) => a === U(1) + 20) };
    };
    // Region 3 is (51, 1): at distance 2, kept; at 1 and 0, region 4 (37, 1) towards goal 5, region 2 towards 1.
    expect(run(51, 3, 3, 5).got).toEqual([3, 51, 1, 1]);
    expect(run(51, 2, 3, 5).got).toEqual([4, 37, 1, 1]);
    expect(run(51, 1, 3, 5).got).toEqual([4, 37, 1, 1]);
    expect(run(50, 0, 3, 1).got).toEqual([2, 63, 13, 1]);
    expect(run(51, 2, 3, 5).u1).toEqual([U(1) + 20, 4]);
  });

  it('step 5: in the goal region by the exception, the region\'s own square', () => {
    const r = mk();
    const c = fleet(r, 20, 22, { item: 7 }, { goal: 7, landX: 30, landY: 30, carrying: 0, tx: 15, ty: 22 });
    regions.chooseNextSquare(c);
    expect([c.item, c.tx, c.ty, c.regionSet]).toEqual([7, 20, 29, 1]);
  });

  it('step 6: U1 is item + 128 × the troops\' bit 8 + 15 × quality, its low byte: 256 stores 0', () => {
    const r = mk();
    const c = fleet(r, 20, 29, { item: 7, quality: 8, troops: 300 }, { goal: 8, landX: 10, landY: 10, carrying: 1 });
    const snap = r.st.bytes.slice();
    expect(() => regions.chooseNextSquare(c)).not.toThrow();
    expect([c.item, c.tx, c.ty]).toEqual([8, 27, 29]);
    expect(changes(r.st, snap)).toEqual([[U(1) + 20, 0], [TGX + 3, 27], [TGY + 3, 29]]);
    const r2 = mk();
    const c2 = fleet(r2, 20, 29, { item: 7, quality: 3, troops: 300 }, { goal: 7, landX: 60, landY: 3, carrying: 1 });
    regions.chooseNextSquare(c2);
    expect(r2.st.peek(U(1) + 20)).toBe(7 + 128 + 45);
  });

  it('step 1: workD the distance to the landing, kept outside the goal region', () => {
    const r = mk();
    const c = fleet(r, 40, 20, { item: 1 }, { goal: 5, landX: 47, landY: 22, carrying: 1 });
    regions.chooseNextSquare(c);
    expect(c.workD).toBe(7);
  });

  describe('step 2: the western detour to (5, 16)', () => {
    const run = (x: number, y: number, item: number, land: [number, number], tx = 6, ty = 15) => {
      const r = mk();
      const c = fleet(r, x, y, { item }, { goal: 7, landX: land[0], landY: land[1], carrying: 0, tx, ty });
      regions.chooseNextSquare(c);
      return [c.tx, c.ty];
    };

    it('in region 6, west of column 14, at least 5 from the landing: the target (5, 16), kept by step 4', () => {
      expect(run(7, 14, 6, [30, 30])).toEqual([5, 16]);
      expect(run(7, 14, 6, [12, 14])).toEqual([5, 16]);
    });

    it('not in region 6, within 4 of the landing, on (5, 16) itself, or at column 14: the target as it was', () => {
      expect(run(7, 14, 5, [30, 30])).toEqual([6, 15]);
      expect(run(7, 14, 6, [11, 14])).toEqual([6, 15]);
      expect(run(5, 16, 6, [30, 30], 7, 15)).toEqual([7, 15]);
      expect(run(14, 14, 6, [30, 30], 15, 15)).toEqual([15, 15]);
    });
  });
});

describe('chooseNextSquare at its edges: the detour near (17, 4) and the goal region\'s exception', () => {
  /** An empty fleet of region 6 at (x, y) aiming at (15, 22), its goal region 6. */
  const detour = (x: number, y: number, landX: number, landY: number, values: Record<string, number> = {}) => {
    const r = mk();
    const c = fleet(r, x, y, { item: 6 }, { goal: 6, landX, landY, carrying: 0, tx: 15, ty: 22, regionSet: 0, ...values });
    regions.chooseNextSquare(c);
    return [c.tx, c.ty];
  };

  it('within 2 of (17, 4) with the landing west of column 18: (5, 16), which leaves the exception, so the landing', () => {
    for (const [x, y] of [[17, 4], [15, 2], [19, 6], [15, 6], [19, 2]] as const) expect(detour(x, y, 10, 12)).toEqual([10, 12]);
    expect(detour(17, 4, 17, 12)).toEqual([17, 12]);
  });

  it('outside that box, or the landing in column 18 or east: the exception holds, so region 6\'s square', () => {
    for (const [x, y] of [[14, 4], [20, 4], [17, 1], [17, 7]] as const) expect(detour(x, y, 10, 12)).toEqual([17, 4]);
    expect(detour(17, 4, 18, 12)).toEqual([17, 4]);
  });

  it('west of column 14: (5, 16) too; column 14 is not', () => {
    expect(detour(13, 20, 13, 30)).toEqual([13, 30]);
    expect(detour(14, 20, 14, 30)).toEqual([15, 22]);
  });

  it('the detour needs the landing 5 or more away: within 4, an empty fleet near its target keeps it', () => {
    const r = mk();
    const c = fleet(r, 8, 16, { item: 6 }, { goal: 5, landX: 10, landY: 18, carrying: 0, tx: 9, ty: 17, regionSet: 0 });
    regions.chooseNextSquare(c);
    expect([c.tx, c.ty, c.item]).toEqual([9, 17, 6]);
  });

  it('the detour is left out only at (5, 16) itself: in row 16 or column 5 alone it is taken', () => {
    for (const [x, y] of [[8, 16], [5, 13]] as const) {
      const r = mk();
      const c = fleet(r, x, y, { item: 6 }, { goal: 5, landX: 20, landY: 30, carrying: 0, tx: x + 1, ty: y + 1, regionSet: 0 });
      regions.chooseNextSquare(c);
      expect([c.tx, c.ty]).toEqual([5, 16]);
    }
  });

  it('the exception in the goal region itself: the region kept (neither one less nor one more)', () => {
    const r = mk();
    const c = fleet(r, 17, 4, { item: 6 }, { goal: 6, landX: 30, landY: 10, carrying: 0, tx: 15, ty: 22, regionSet: 0 });
    regions.chooseNextSquare(c);
    expect([c.item, c.tx, c.ty, c.regionSet]).toEqual([6, 17, 4, 1]);
  });
});
