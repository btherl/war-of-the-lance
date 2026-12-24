// Module C's Parts 16 and 17, checked against docs/rules/computer-moves.md: loading (startLoading: the cargo
// list cleared, listCargo's listing of the units aboard by their types, the searches, the units taken by
// findLoaders, waiting east of column 63 or at (39, 24), takeAboard's load with the icon's low byte, and finishLoading's
// way back to measureAgain or endWithRedraw with unit the fleet) and unloading (checkLandingSquare, findFreeSlot, the squares tried in
// order with each refusal, the unit put down, TU + 251 + workD cleared as last set, a failure with
// the `cargo-slot` fix on and off and what Part 13 then moves, and no free slot with a nation number
// and with the country walk's address), each as a narrow write set, with a screen and without.

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FixSettings } from '../../engine/fixes';
import { MAP, SL, TU, UD } from '../../engine/state/block';
import { searchGives } from './fixture';
import { cargo } from './moves-cargo';
import {
  U, changes, cSetup, nationStatus, noCountries, placeOn, putMover, recordDraws, recordScreen, setColumn, setTerrain, setTile,
  valueChanges, type MoveUnitFields,
} from './moves-fixture';
import { regions } from './moves-regions';
import { moveSteps } from './moves-steps';

afterEach(() => {
  vi.restoreAllMocks();
});

type Setup = ReturnType<typeof cSetup>;

function mk(opts: { screen?: boolean; fixes?: FixSettings; originalBugs?: boolean } = {}): Setup {
  const r = cSetup(opts);
  noCountries(r.st);
  return r;
}

/** The fleet unit 20 (nation 4) in the Highlord's slot 3 at (x, y), read by readUnit as the mover. */
function fleet(r: Setup, x: number, y: number, f: MoveUnitFields = {}, values: Record<string, number> = {}) {
  placeOn(r.st, 0, 3, 20, x, y, { utype: 2, op: 9, moved: 1, nation: 4, ...f });
  const c = r.c;
  Object.assign(c, { side: 0, unit: 20, mover: 20, slot: 3 });
  c.readUnit();
  Object.assign(c, { landX: 50, landY: 40, ...values });
  return c;
}

/** Unit u aboard fleet 20: the carrying bit, U8 the fleet, no slot. */
function aboard(r: Setup, u: number, f: MoveUnitFields = {}, fleetUnit = 20) {
  putMover(r.st, u, { carrying: 1, u8: fleetUnit, ...f });
  r.st.poke(U(7) + u, 255);
}

const sortChanges = (list: [number, number][]) => [...list].sort((a, b) => a[0] - b[0]);

describe('Part 16, steps 1 to 3: the cargo list', () => {
  it('step 1: TU+252 to TU+261 set to 255, workB left 10; flierCarrier, fleetMoved and fleet', () => {
    const r = mk();
    const c = fleet(r, 30, 20, { moved: 1 }, { job: 2 });
    for (let i = 251; i <= 262; i++) r.st.poke(TU + i, 7);
    let seen: number[] = [];
    vi.spyOn(cargo, 'unloadCargo').mockImplementation((cc) => {
      seen = [cc.workB, cc.flierCarrier, cc.fleetMoved, cc.fleet];
      return 'endOfMove';
    });
    expect(cargo.startLoading(c)).toBe('endOfMove');
    expect(seen).toEqual([10, 0, 1, 20]);
    expect(Array.from({ length: 12 }, (_, i) => r.st.peek(TU + 251 + i))).toEqual([7, ...Array(10).fill(255), 7]);
    for (const t of [3, 4]) {
      const r2 = mk();
      const c2 = fleet(r2, 30, 20, { moved: 0 }, { job: 2 });
      c2.utype = t;
      vi.spyOn(cargo, 'unloadCargo').mockImplementation((cc) => {
        seen = [cc.flierCarrier, cc.fleetMoved];
        return 'endOfMove';
      });
      cargo.startLoading(c2);
      expect(seen).toEqual([1, 0]);
    }
  });

  it('step 3: unloading goes to Part 17 and on where it says, with no search', () => {
    const r = mk();
    const c = fleet(r, 30, 20, {}, { job: 2 });
    const calls = searchGives([]);
    vi.spyOn(cargo, 'unloadCargo').mockReturnValue('endWithRedraw');
    expect(cargo.startLoading(c)).toBe('endWithRedraw');
    expect(calls).toEqual([]);
  });

  it('listCargo: the units aboard of types 0, 1, 7, 8 and 9 whose U8 is the fleet, in unit order; cargoBig the foot units', () => {
    const r = mk();
    const c = fleet(r, 30, 20, { carrying: 1 });
    aboard(r, 0, { utype: 1 });
    aboard(r, 30, { utype: 0 });
    aboard(r, 31, { utype: 8 });
    aboard(r, 32, { utype: 3 });
    aboard(r, 33, { utype: 0 }, 21);
    aboard(r, 34, { utype: 9 });
    putMover(r.st, 35, { utype: 1, u8: 20 });
    aboard(r, 36, { utype: 6 });
    aboard(r, 37, { utype: 7 });
    aboard(r, 38, { utype: 2 });
    aboard(r, 254, { utype: 0 });
    Object.assign(c, { cargoN: 9, cargoBig: 9 });
    cargo.listCargo(c);
    expect(Array.from({ length: 7 }, (_, i) => r.st.peek(TU + 252 + i))).toEqual([0, 30, 31, 34, 37, 254, 0]);
    expect([c.cargoN, c.cargoBig]).toEqual([6, 4]);
    expect([c.unit, c.carrying, c.utype, c.nation]).toEqual([20, 1, 2, 4]);
  });

  it('listCargo with the fleet not carrying: cargoN and cargoBig 0, nothing else', () => {
    const r = mk();
    const c = fleet(r, 30, 20);
    aboard(r, 30, { utype: 0 });
    Object.assign(c, { cargoN: 9, cargoBig: 9 });
    const before = c.copyValues();
    const snap = r.st.bytes.slice();
    cargo.listCargo(c);
    expect(valueChanges(before, c.copyValues())).toEqual({ cargoN: 0, cargoBig: 0 });
    expect(changes(r.st, snap)).toEqual([]);
  });

  it('listCargo: more than 10 units listed write past TU+261', () => {
    const r = mk();
    const c = fleet(r, 30, 20, { carrying: 1 });
    for (let u = 40; u < 52; u++) aboard(r, u, { utype: 0 });
    cargo.listCargo(c);
    expect(c.cargoN).toBe(12);
    expect([r.st.peek(TU + 262), r.st.peek(TU + 263)]).toEqual([50, 51]);
  });
});

describe('Part 16, steps 4 to 6: loading', () => {
  /** An empty fleet at (x, y); Part 15 stubbed. */
  const loader = (x: number, y: number, opts: { screen?: boolean } = {}) => {
    const r = mk(opts);
    const c = fleet(r, x, y, {}, { job: 1 });
    for (let i = 252; i <= 261; i++) r.st.poke(TU + i, 255);
    const chooseRegion = vi.spyOn(regions, 'chooseRegion').mockImplementation(() => {});
    return { r, c, chooseRegion };
  };

  it('step 4: the searches from the fleet\'s square, within 4 then 1; far the last hit\'s distance', () => {
    const { r, c } = loader(30, 20);
    const calls = searchGives([{ slot: 3, distance: 0 }, { slot: 9, distance: 1 }, { slot: 8, distance: 4 }], [{ slot: 3, distance: 0 }]);
    const snap = r.st.bytes.slice();
    expect(cargo.startLoading(c)).toBe('endWithRedraw');
    expect(calls.map((p) => [p.originSlot, p.originSide, p.targetSide, p.x, p.y, p.budget, p.range])).toEqual([
      [255, 1, 0, 30, 20, 99, 5], [255, 1, 0, 30, 20, 99, 2],
    ]);
    expect([c.far, c.loopCounter, c.searchReach, c.searchFromSide, c.searchForSide]).toEqual([4, 0, 1, 1, 0]);
    expect(changes(r.st, snap)).toEqual([]);
    expect([c.unit, c.slot, c.x, c.y]).toEqual([20, 3, 30, 20]);
  });

  it('step 6: far 1 or less, the landing as the target and chooseRegion, then measureAgain', () => {
    for (const hits of [[{ slot: 3, distance: 0 }, { slot: 9, distance: 1 }], []]) {
      const { c, chooseRegion } = loader(30, 20);
      searchGives(hits, hits.slice(0, 1));
      Object.assign(c, { tx: 1, ty: 2 });
      expect(cargo.startLoading(c)).toBe('measureAgain');
      expect(chooseRegion).toHaveBeenCalledWith(c);
      expect([c.tx, c.ty, c.far, c.unit, c.slot]).toEqual([50, 40, hits.length ? 1 : 0, 20, 3]);
    }
  });

  it('step 5: the first foot unit taken is loaded, with its icon kept; the fleet carrying; then measureAgain', () => {
    const { r, c, chooseRegion } = loader(30, 20);
    placeOn(r.st, 0, 4, 21, 31, 20, { utype: 0, nation: 7, patrol: 1, op: 5 });
    r.st.poke(UD + 4 * 4 + 2, 100);
    searchGives([{ slot: 3, distance: 0 }, { slot: 4, distance: 1 }]);
    const snap = r.st.bytes.slice();
    expect(cargo.startLoading(c)).toBe('measureAgain');
    expect(chooseRegion).toHaveBeenCalled();
    expect(changes(r.st, snap)).toEqual(sortChanges([
      [U(3) + 20, 4 + 128], [U(3) + 21, 7 + 128 + 32], [U(7) + 21, 255], [U(8) + 21, 20], [U(9) + 21, 36], [SL + 4, 255],
      [TU + 252, 21], [UD + 16, 255], [UD + 17, 255], [MAP + 70 * 20 + 31, 0],
    ]));
    expect([c.unit, c.slot, c.x, c.y, c.carrying, c.far, c.loopCounter, c.workD, c.tx, c.ty]).toEqual([20, 3, 30, 20, 1, 0, 1, 1, 50, 40]);
    expect(c.page(2305)).toBe(21);
  });

  it('step 5 with a screen: the fleet redrawn, the window on the unit with its pauses, the unit removed, CALL 3531', () => {
    const run = (screen: boolean) => {
      const { r, c } = loader(30, 20, { screen });
      placeOn(r.st, 0, 4, 21, 31, 20, { utype: 0 });
      r.st.poke(UD + 4 * 4 + 2, 100);
      searchGives([{ slot: 3, distance: 0 }, { slot: 4, distance: 1 }]);
      const calls = screen ? recordScreen(r.ctx.screen!) : [];
      cargo.startLoading(c);
      return { calls, bytes: r.st.bytes };
    };
    const a = run(true);
    expect(a.calls).toEqual([
      ['poke', 8, 30], ['poke', 9, 20], ['call', 3531],
      ['poke', 8, 31], ['poke', 9, 20], ['call', 3534], ['work', 530000], ['poke', 8, 31], ['poke', 9, 20], ['call', 3492], ['work', 330000],
      ['poke', 8, 31], ['poke', 9, 20], ['poke', 251, 0], ['poke', 235, 4], ['changedSquare', 31, 20],
      ['call', 3531],
    ]);
    expect(run(false).bytes).toEqual(a.bytes);
  });

  it('findLoaders takes types 0, 1 and 8 only, in the search\'s order, into the page bytes from 2305; the first is loaded', () => {
    const { r, c } = loader(30, 20);
    const types = [3, 0, 1, 8, 7, 9];
    types.forEach((t, i) => placeOn(r.st, 0, 4 + i, 21 + i, 31, 20, { utype: t }));
    searchGives([{ slot: 3, distance: 0 }, ...types.map((_, i) => ({ slot: 4 + i, distance: 1 }))]);
    cargo.startLoading(c);
    expect(c.loopCounter).toBe(3);
    expect([2305, 2306, 2307, 2308, 2309, 2310, 2311].map((a) => c.page(a))).toEqual([22, 23, 24, 6, 7, 8, 9]);
    expect([r.st.peek(TU + 252), r.st.peek(U(7) + 22), r.st.peek(U(7) + 23)]).toEqual([22, 255, 6]);
  });

  it('fewer than 3 taken east of column 63 or at (39, 24): the fleet waits (far 2, endWithRedraw), nothing loaded', () => {
    const at = (x: number, y: number, taken: number) => {
      const { r, c } = loader(x, y);
      for (let i = 0; i < taken; i++) placeOn(r.st, 0, 4 + i, 21 + i, x, y + 1, { utype: 0 });
      searchGives([{ slot: 3, distance: 0 }, ...Array.from({ length: taken }, (_, i) => ({ slot: 4 + i, distance: 1 }))]);
      const place = cargo.startLoading(c);
      return [place, c.far, r.st.peek(TU + 252)];
    };
    expect(at(64, 20, 2)).toEqual(['endWithRedraw', 2, 255]);
    expect(at(39, 24, 1)).toEqual(['endWithRedraw', 2, 255]);
    expect(at(64, 20, 3)).toEqual(['measureAgain', 0, 21]);
    expect(at(63, 20, 1)).toEqual(['measureAgain', 0, 21]);
    expect(at(39, 23, 1)).toEqual(['measureAgain', 0, 21]);
    expect(at(38, 24, 1)).toEqual(['measureAgain', 0, 21]);
  });

  it('none taken: step 6 with far as step 4 left it', () => {
    const { c } = loader(30, 20);
    searchGives([{ slot: 3, distance: 0 }, { slot: 9, distance: 2 }], [{ slot: 3, distance: 0 }]);
    expect(cargo.startLoading(c)).toBe('endWithRedraw');
    expect(c.far).toBe(2);
  });

  it("the icon's low byte: below 64 gives 256 less", () => {
    const { r, c } = loader(30, 20);
    placeOn(r.st, 0, 4, 21, 31, 20, { utype: 0 });
    r.st.poke(UD + 4 * 4 + 2, 10);
    searchGives([{ slot: 4, distance: 1 }]);
    expect(() => cargo.startLoading(c)).not.toThrow();
    expect(r.st.peek(U(9) + 21)).toBe(256 + 10 - 64);
  });

  it("finishLoading: the fleet's fields again; moved from its U2", () => {
    const { r, c } = loader(30, 20);
    r.st.poke(U(2) + 20, 7);
    searchGives([]);
    Object.assign(c, { unit: 5, slot: 9, moved: 1 });
    cargo.startLoading(c);
    expect([c.unit, c.uslot, c.slot, c.moved, c.op, c.x, c.y]).toEqual([20, 3, 3, 0, 7, 30, 20]);
  });

  it("for Whitestone: the found slots read in Whitestone's list, its unit removed and its icon less 17", () => {
    const r = mk();
    const st = r.st;
    putMover(st, 20, { utype: 2, op: 9, moved: 1, nation: 4 });
    st.poke(SL + 3, 20);
    st.poke(U(7) + 20, 3);
    placeOn(st, 1, 3, 120, 30, 20, { utype: 0 });
    placeOn(st, 1, 4, 121, 31, 20, { utype: 0, nation: 9 });
    st.poke(UD + 4 * 184 + 2, 100);
    const c = r.c;
    Object.assign(c, { side: 1, unit: 20, mover: 20, slot: 3, landX: 50, landY: 40, job: 1 });
    c.readUnit();
    vi.spyOn(regions, 'chooseRegion').mockImplementation(() => {});
    searchGives([{ slot: 4, distance: 1 }]);
    expect(cargo.startLoading(c)).toBe('measureAgain');
    expect([st.peek(SL + 184), st.peek(U(7) + 121), st.peek(U(8) + 121), st.peek(U(9) + 121), st.peek(U(3) + 121)])
      .toEqual([255, 255, 20, 100 - 64 - 17, 9 + 128]);
    expect([st.peek(UD + 4 * 184), st.peek(UD + 4 * 184 + 1)]).toEqual([255, 255]);
    expect(st.peek(TU + 252)).toBe(121);
  });
});

describe('Part 17: checkLandingSquare and findFreeSlot', () => {
  it('checkLandingSquare: the terrains a unit may not be put down on; mountains for the mountain nations', () => {
    const got: number[] = [];
    for (let t = 0; t <= 22; t++) {
      const r = mk();
      setTile(r.st, 10, 10, 40);
      setTerrain(r.st, 40, t);
      Object.assign(r.c, { qx: 10, qy: 10, nation: 1 });
      cargo.checkLandingSquare(r.c);
      got.push(r.c.workB);
    }
    expect(got).toEqual([0, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 1, 1, 0, 0, 1, 0, 0, 0, 1, 1, 1, 1]);
    for (const [nation, want] of [[0, 0], [5, 0], [6, 0], [21, 0], [24, 0], [7, 1]]) {
      const r = mk();
      setTile(r.st, 10, 10, 40);
      setTerrain(r.st, 40, 3);
      Object.assign(r.c, { qx: 10, qy: 10, nation });
      cargo.checkLandingSquare(r.c);
      expect([r.c.workB, r.c.terrain]).toEqual([want, 3]);
    }
  });

  it('findFreeSlot: the first free slot of side, x, y and entry left as its own', () => {
    const r = mk();
    for (let i = 0; i < 3; i++) r.st.poke(UD + 4 * i, 5);
    Object.assign(r.c, { side: 0, workA: 77 });
    cargo.findFreeSlot(r.c);
    expect([r.c.slot, r.c.workA, r.c.x, r.c.y, r.c.entry]).toEqual([3, 3, 255, 255, 3]);
  });

  it("findFreeSlot: slots 0 to 179 for the Highlord, 0 to 159 for Whitestone; with none free, workA as last set and the last slot's square", () => {
    const fill = (side: number, upTo: number, freeAt?: number) => {
      const r = mk();
      for (let i = 0; i <= upTo; i++) {
        if (i === freeAt) continue;
        r.st.poke(UD + 4 * (i + 180 * side), 5);
        r.st.poke(UD + 4 * (i + 180 * side) + 1, i % 48);
      }
      Object.assign(r.c, { side, workA: 77 });
      cargo.findFreeSlot(r.c);
      return [r.c.slot, r.c.x, r.c.y, r.c.entry];
    };
    expect(fill(0, 179, 179)).toEqual([179, 255, 255, 179]);
    expect(fill(0, 179)).toEqual([77, 5, 179 % 48, 179]);
    expect(fill(1, 159, 159)).toEqual([159, 255, 255, 339]);
    expect(fill(1, 159)).toEqual([77, 5, 159 % 48, 339]);
  });
});

describe('Part 17: unloading (unloadCargo)', () => {
  /**
   * Fleet 20 at (fx, fy) on a coast tile carrying unit 30 (foot, nation 7, patrol 1, 5 OP, U9 40),
   * listed at TU+252; every other tile land of terrain 1. The fleet's move had made a step.
   */
  const unloader = (
    opts: { screen?: boolean; fixes?: FixSettings; originalBugs?: boolean; x?: number; y?: number; cargo?: MoveUnitFields } = {},
  ) => {
    const r = mk(opts);
    const fx = opts.x ?? 30;
    const fy = opts.y ?? 20;
    setTerrain(r.st, 0, 1);
    setTile(r.st, fx, fy, 40);
    setTerrain(r.st, 40, 10);
    const c = fleet(r, fx, fy, { carrying: 1 });
    aboard(r, 30, { utype: 0, nation: 7, patrol: 1, op: 5, u9: 40, ...opts.cargo });
    r.st.poke(TU + 252, 30);
    Object.assign(c, { fleet: 20, fleetMoved: 1, flierCarrier: 0, cargoN: 1, job: 2 });
    return { r, c, fx, fy };
  };

  it('the cargo put down on the first square it may stand on (N here), in the first free slot', () => {
    const { r, c } = unloader();
    const snap = r.st.bytes.slice();
    expect(cargo.unloadCargo(c)).toBe('endOfMove');
    expect(changes(r.st, snap)).toEqual(sortChanges([
      [U(2) + 30, 64], [U(3) + 20, 4], [U(3) + 30, 7 + 32], [U(7) + 30, 0], [U(8) + 30, 0], [U(9) + 30, 63], [SL + 0, 30],
      [TU + 251, 255], [UD + 0, 30], [UD + 1, 19], [UD + 2, 40 + 64], [MAP + 70 * 19 + 30, 128],
    ]));
    expect([c.unit, c.slot, c.mover, c.x, c.y, c.carrying, c.nb, c.fx, c.fy, c.qx, c.qy]).toEqual([20, 3, 20, 30, 20, 0, 1, 30, 20, 30, 19]);
  });

  it('with a screen: the fleet redrawn, again at each square tried after its own, the place and CALL 3531', () => {
    const { r, c } = unloader({ screen: true });
    const calls = recordScreen(r.ctx.screen!);
    cargo.unloadCargo(c);
    expect(calls).toEqual([
      ['poke', 8, 30], ['poke', 9, 20], ['call', 3531],
      ['poke', 8, 30], ['poke', 9, 20], ['call', 3531],
      ['poke', 8, 30], ['poke', 9, 19], ['poke', 251, 0], ['poke', 235, 0], ['changedSquare'],
      ['call', 3531],
    ]);
    const b = unloader();
    cargo.unloadCargo(b.c);
    expect(b.r.st.bytes).toEqual(r.st.bytes);
  });

  it("the fleet's own square first: land there takes the cargo", () => {
    const { r, c } = unloader();
    setTerrain(r.st, 40, 9);
    cargo.unloadCargo(c);
    expect([r.st.peek(UD), r.st.peek(UD + 1), c.nb]).toEqual([30, 20, 0]);
  });

  it('U2: no OP and the moved bit, but its own for a wizard or when the fleet had not moved', () => {
    const u2 = (cargoFields: MoveUnitFields, fleetMoved: number) => {
      const { r, c } = unloader({ cargo: cargoFields });
      c.fleetMoved = fleetMoved;
      cargo.unloadCargo(c);
      return r.st.peek(U(2) + 30);
    };
    expect(u2({}, 1)).toBe(64);
    expect(u2({ utype: 9 }, 1)).toBe(5);
    expect(u2({ utype: 8 }, 1)).toBe(64);
    expect(u2({ op: 3, moved: 1 }, 0)).toBe(67);
    expect(u2({}, 0)).toBe(5);
  });

  it('TU + 251 + workD is cleared, workD as the country walk left it', () => {
    const { r, c } = unloader();
    setColumn(r.st, 30, [[5, 20]]);
    nationStatus(r.st, 5, 0);
    cargo.unloadCargo(c);
    expect(c.workD).toBe(3);
    expect([r.st.peek(TU + 251), r.st.peek(TU + 252), r.st.peek(TU + 254)]).toEqual([0, 30, 255]);
    expect(c.nation).toBe(4);
  });

  it('the squares in order N, NE, E, ...; each refusal passes to the next', () => {
    const where = (prepare: (r: Setup) => void, opts: { cargo?: MoveUnitFields } = {}) => {
      const u = unloader(opts);
      prepare(u.r);
      cargo.unloadCargo(u.c);
      return [u.r.st.peek(UD), u.r.st.peek(UD + 1), u.c.nb];
    };
    const tileAt = (r: Setup, x: number, y: number, terrain: number) => {
      setTile(r.st, x, y, 41);
      setTerrain(r.st, 41, terrain);
    };
    // Mountains for a nation not of the mountains.
    expect(where((r) => tileAt(r, 30, 19, 3))).toEqual([31, 19, 2]);
    expect(where((r) => tileAt(r, 30, 19, 3), { cargo: { nation: 5 } })).toEqual([30, 19, 1]);
    // Tunnels and dwarven forts are allowed.
    expect(where((r) => tileAt(r, 30, 19, 5))).toEqual([30, 19, 1]);
    expect(where((r) => tileAt(r, 30, 19, 15))).toEqual([30, 19, 1]);
    // The enemy.
    expect(where((r) => placeOn(r.st, 1, 0, 100, 30, 19))).toEqual([31, 19, 2]);
    // Ten units, or exactly one limit broken; both limits (over 2) pass.
    expect(where((r) => { for (let i = 0; i < 10; i++) placeOn(r.st, 0, 10 + i, 40 + i, 30, 19, { utype: 2 }); })).toEqual([31, 19, 2]);
    expect(where((r) => { for (let i = 0; i < 9; i++) placeOn(r.st, 0, 10 + i, 40 + i, 30, 19, { utype: 2 }); })).toEqual([30, 19, 1]);
    expect(where((r) => { for (let i = 0; i < 2; i++) placeOn(r.st, 0, 10 + i, 40 + i, 30, 19, { utype: 0 }); })).toEqual([31, 19, 2]);
    expect(where((r) => { for (let i = 0; i < 3; i++) placeOn(r.st, 0, 10 + i, 40 + i, 30, 19, { utype: 4 }); })).toEqual([31, 19, 2]);
    expect(where((r) => {
      for (let i = 0; i < 2; i++) placeOn(r.st, 0, 10 + i, 40 + i, 30, 19, { utype: 0 });
      for (let i = 0; i < 3; i++) placeOn(r.st, 0, 12 + i, 42 + i, 30, 19, { utype: 4 });
    })).toEqual([30, 19, 1]);
    // A neutral country (status 2); status 1 is not.
    expect(where((r) => { setColumn(r.st, 30, [[6, 48]]); nationStatus(r.st, 6, 2); })).toEqual([31, 19, 2]);
    expect(where((r) => { setColumn(r.st, 30, [[6, 48]]); nationStatus(r.st, 6, 1); })).toEqual([30, 19, 1]);
  });

  it('squares off the map are passed over (a fleet in the corner: S is the fifth)', () => {
    const { r, c } = unloader({ x: 0, y: 0, screen: true });
    setTile(r.st, 1, 0, 42);
    setTile(r.st, 1, 1, 42);
    setTerrain(r.st, 42, 11);
    const calls = recordScreen(r.ctx.screen!);
    cargo.unloadCargo(c);
    expect([r.st.peek(UD), r.st.peek(UD + 1), c.nb]).toEqual([0, 1, 5]);
    expect(calls.filter((k) => k[0] === 'call' && k[1] === 3531).length).toBe(1 + 5 + 1);
  });

  /** Every square sea: the unloading fails after the eighth neighbour. */
  const failing = (opts: { screen?: boolean; fixes?: FixSettings } = {}) => {
    const u = unloader(opts);
    setTerrain(u.r.st, 0, 11);
    return u;
  };

  it('a failure with the fix on: every value put back as it was when the unloading began; the redraws stay', () => {
    const { r, c } = failing({ screen: true });
    Object.assign(c, { stuck: 1, backX: 3, backY: 20, workD: 6, passedValue: 8 });
    const before = c.copyValues();
    const snap = r.st.bytes.slice();
    const calls = recordScreen(r.ctx.screen!);
    expect(cargo.unloadCargo(c)).toBe('endOfMove');
    expect(valueChanges(before, c.copyValues())).toEqual({});
    expect(changes(r.st, snap)).toEqual([]);
    expect(calls.filter((k) => k[0] === 'call').length).toBe(10);
    expect(calls.every((k) => k[0] !== 'poke' || k[1] === 8 || k[1] === 9)).toBe(true);
  });

  it('a failure with the fix off: the values kept, unit the cargo and slot 255, x, y the fleet\'s square', () => {
    for (const fixes of [{ 'cargo-slot': false }, { core: false }] as FixSettings[]) {
      const { c } = failing({ fixes });
      cargo.unloadCargo(c);
      expect([c.unit, c.slot, c.x, c.y, c.nb, c.mover]).toEqual([30, 255, 30, 20, 9, 20]);
    }
    const u = unloader({ originalBugs: true });
    setTerrain(u.r.st, 0, 11);
    cargo.unloadCargo(u.c);
    expect([u.c.unit, u.c.slot]).toEqual([30, 255]);
  });

  it("then Part 13: with the fix off a stuck fleet's failure moves Whitestone's slot 75; with it on, the fleet goes back", () => {
    const run = (fixOn: boolean) => {
      const { r, c } = failing({ fixes: { 'cargo-slot': fixOn } });
      placeOn(r.st, 1, 75, 203, 13, 18);
      Object.assign(c, { stuck: 1, backX: 3, backY: 20 });
      const place = cargo.unloadCargo(c);
      moveSteps.goOn(c, place);
      return r.st;
    };
    const off = run(false);
    expect([off.peek(UD + 4 * 255), off.peek(UD + 4 * 255 + 1)]).toEqual([3, 20]);
    expect([off.peek(UD + 12), off.peek(UD + 13)]).toEqual([30, 20]);
    expect(off.peek(U(2) + 30)).toBe(5 + 27);
    const on = run(true);
    expect([on.peek(UD + 4 * 255), on.peek(UD + 4 * 255 + 1)]).toEqual([13, 18]);
    expect([on.peek(UD + 12), on.peek(UD + 13)]).toEqual([3, 20]);
    expect(on.peek(U(2) + 20)).toBe(9 + 27 + 64);
  });

  /** Every Highlord slot in use: slot 3 the fleet's, the others at (5, 5). */
  const fullSide = (r: Setup) => {
    for (let i = 0; i < 180; i++) {
      if (i === 3) continue;
      r.st.poke(UD + 4 * i, 5);
      r.st.poke(UD + 4 * i + 1, 5);
    }
  };

  it("no free slot, in a country: slot is the cargo's nation, the icon goes to the last slot's entry, the place does nothing", () => {
    const { r, c } = unloader({ screen: true });
    fullSide(r);
    setColumn(r.st, 30, [[6, 48]]);
    nationStatus(r.st, 6, 0);
    const calls = recordScreen(r.ctx.screen!);
    const snap = r.st.bytes.slice();
    expect(cargo.unloadCargo(c)).toBe('endOfMove');
    expect(changes(r.st, snap)).toEqual(sortChanges([
      [U(2) + 30, 64], [U(3) + 20, 4], [U(3) + 30, 7 + 32], [U(7) + 30, 7], [U(8) + 30, 0], [U(9) + 30, 63], [SL + 7, 30],
      [TU + 251 + c.workD, 255], [UD + 4 * 179 + 2, 40 + 64],
    ]));
    expect(calls.filter((k) => k[0] === 'changedSquare')).toEqual([]);
    expect(calls).toContainEqual(['poke', 235, 7]);
  });

  it("no free slot outside any country: slot the walk's address, so the unloading fails before any poke, whichever way the fix is asked", () => {
    for (const fixes of [{ 'cargo-slot': true }, { 'cargo-slot': false }]) {
      const { r, c } = unloader({ screen: true, fixes });
      fullSide(r);
      const before = c.copyValues();
      const snap = r.st.bytes.slice();
      const calls = recordScreen(r.ctx.screen!);
      expect(() => cargo.unloadCargo(c)).not.toThrow();
      expect(valueChanges(before, c.copyValues())).toEqual({});
      expect(changes(r.st, snap)).toEqual([]);
      expect(calls).toEqual([['poke', 8, 30], ['poke', 9, 20], ['call', 3531], ['poke', 8, 30], ['poke', 9, 20], ['call', 3531]]);
    }
  });

  it('no cargo listed (TU+252 is 255): unit 255 is put down, its fields the next arrays\' first bytes, never a throw', () => {
    const { r, c } = unloader();
    r.st.poke(TU + 252, 255);
    expect(() => cargo.unloadCargo(c)).not.toThrow();
    expect(r.st.peek(SL + 0)).toBe(255);
    expect(r.st.peek(U(8))).toBe(0);
    // Its icon (U9 + 255, the byte SL + 0, 255) + 64 stored as its low byte.
    expect(r.st.peek(UD + 2)).toBe(63);
  });

  it('Part 16 with job 2 lists the cargo and unloads it; unit the fleet after', () => {
    const { r, c } = unloader();
    r.st.poke(TU + 252, 0);
    const log = recordDraws(r.ctx);
    expect(cargo.startLoading(c)).toBe('endOfMove');
    expect([r.st.peek(SL), r.st.peek(TU + 252), c.unit, c.carrying]).toEqual([30, 30, 20, 0]);
    expect(log).toEqual([]);
  });
});

describe('Parts 16 and 17 at their edges', () => {
  const load = (x: number, y: number) => {
    const r = mk();
    const c = fleet(r, x, y, {}, { job: 1 });
    for (let i = 252; i <= 261; i++) r.st.poke(TU + i, 255);
    vi.spyOn(regions, 'chooseRegion').mockImplementation(() => {});
    return { r, c };
  };
  const unload = (opts: { side?: 0 | 1; fleetFields?: MoveUnitFields } = {}) => {
    const r = mk();
    const s = opts.side ?? 0;
    setTerrain(r.st, 0, 1);
    setTile(r.st, 30, 20, 40);
    setTerrain(r.st, 40, 10);
    placeOn(r.st, s, 3, 20, 30, 20, { utype: 2, op: 9, moved: 1, nation: 4, carrying: 1, ...opts.fleetFields });
    const c = r.c;
    Object.assign(c, { side: s, unit: 20, mover: 20, slot: 3 });
    c.readUnit();
    Object.assign(c, { landX: 50, landY: 40 });
    aboard(r, 30, { utype: 0, nation: 7, patrol: 1, op: 5, u9: 40 });
    r.st.poke(TU + 252, 30);
    Object.assign(c, { fleet: 20, fleetMoved: 1, flierCarrier: 0, cargoN: 1, job: 2 });
    return { r, c };
  };

  it("the searches look for side 0's units, whatever searchForSide was; far starts at 0; one hit 3 away makes far 3", () => {
    const a = load(30, 20);
    const calls = searchGives([]);
    Object.assign(a.c, { searchForSide: 1, far: 7 });
    expect(cargo.startLoading(a.c)).toBe('measureAgain');
    expect([calls[0]!.targetSide, a.c.far, a.c.searchForSide]).toEqual([0, 0, 0]);
    const b = load(30, 20);
    searchGives([{ slot: 9, distance: 3 }], []);
    expect(cargo.startLoading(b.c)).toBe('endWithRedraw');
    expect(b.c.far).toBe(3);
  });

  it('none within 1: findLoaders is not run, its values as they were', () => {
    const { c } = load(30, 20);
    searchGives([{ slot: 9, distance: 2 }], []);
    Object.assign(c, { passedValue: 99, workE: 99, n: 99, loopCounter: 99 });
    cargo.startLoading(c);
    expect([c.passedValue, c.workE, c.n, c.loopCounter]).toEqual([99, 99, 99, 99]);
  });

  it("finishLoading takes the fleet's slot from its own U7, whatever uslot was", () => {
    const { c } = load(30, 20);
    searchGives([]);
    c.uslot = 9;
    cargo.startLoading(c);
    expect([c.slot, c.uslot, c.x, c.y]).toEqual([3, 3, 30, 20]);
  });

  it('findLoaders: passedValue the fleet\'s nation and workE its type; the first foot unit\'s slot emptied (not the last hit\'s)', () => {
    const { r, c } = load(30, 20);
    placeOn(r.st, 0, 4, 21, 31, 20, { utype: 3 });
    placeOn(r.st, 0, 5, 22, 31, 20, { utype: 1 });
    placeOn(r.st, 0, 6, 23, 31, 20, { utype: 0 });
    placeOn(r.st, 0, 7, 24, 31, 20, { utype: 9 });
    searchGives([{ slot: 3, distance: 0 }, ...[4, 5, 6, 7].map((s) => ({ slot: s, distance: 1 }))]);
    Object.assign(c, { passedValue: 99, workE: 99 });
    cargo.startLoading(c);
    expect([c.passedValue, c.workE]).toEqual([4, 2]);
    expect([r.st.peek(SL + 5), r.st.peek(SL + 6), r.st.peek(SL + 7), r.st.peek(TU + 252)]).toEqual([255, 23, 24, 22]);
  });

  it("findLoaders reads only the hits found: Whitestone's slot 75 (the byte SL + 255) is not taken", () => {
    const { r, c } = load(64, 20);
    placeOn(r.st, 1, 75, 60, 10, 10, { utype: 0 });
    placeOn(r.st, 0, 4, 21, 64, 21, { utype: 0 });
    placeOn(r.st, 0, 5, 22, 64, 21, { utype: 0 });
    searchGives([{ slot: 3, distance: 0 }, { slot: 4, distance: 1 }, { slot: 5, distance: 1 }]);
    expect(cargo.startLoading(c)).toBe('endWithRedraw');
    expect([c.far, c.loopCounter, r.st.peek(TU + 252)]).toEqual([2, 2, 255]);
  });

  it('a fleet on patrol 1 keeps its patrol in U3 when it loads and when it unloads', () => {
    const { r, c } = load(30, 20);
    r.st.poke(U(3) + 20, 4 + 32);
    c.readUnit();
    placeOn(r.st, 0, 4, 21, 31, 20, { utype: 0 });
    searchGives([{ slot: 3, distance: 0 }, { slot: 4, distance: 1 }]);
    cargo.startLoading(c);
    expect(r.st.peek(U(3) + 20)).toBe(4 + 128 + 32);
    const u = unload({ fleetFields: { patrol: 1 } });
    cargo.unloadCargo(u.c);
    expect(u.r.st.peek(U(3) + 20)).toBe(4 + 32);
  });

  it('listCargo lists units 0 to 254 only: the bytes before and after the arrays are not units', () => {
    const r = mk();
    const c = fleet(r, 30, 20, { carrying: 1 });
    // What unit -1 would read: U2 + 254 (carrying), U7 + 254 (U8), U5 + 254 (type 0).
    r.st.poke(U(2) + 254, 128);
    r.st.poke(U(7) + 254, 20);
    r.st.poke(U(5) + 254, 0);
    // What unit 255 would read: U4 + 0 (carrying), U9 + 0 (U8), U7 + 0 (type 0).
    r.st.poke(U(4) + 0, 128);
    r.st.poke(U(9) + 0, 20);
    r.st.poke(U(7) + 0, 0);
    cargo.listCargo(c);
    expect([c.cargoN, r.st.peek(TU + 252)]).toEqual([0, 0]);
  });

  it('cargoBig counts types 0, 1 and 8, not 7 or 9', () => {
    const big = (t: number) => {
      const r = mk();
      const c = fleet(r, 30, 20, { carrying: 1 });
      aboard(r, 30, { utype: t });
      cargo.listCargo(c);
      return [c.cargoN, c.cargoBig];
    };
    expect([big(8), big(7), big(9), big(1), big(0)]).toEqual([[1, 1], [1, 0], [1, 0], [1, 1], [1, 1]]);
  });

  it('the squares are tried from N whatever nb was', () => {
    const { r, c } = unload();
    setTile(r.st, 30, 19, 41);
    setTerrain(r.st, 41, 1);
    c.nb = 5;
    cargo.unloadCargo(c);
    expect([r.st.peek(UD), r.st.peek(UD + 1), c.nb]).toEqual([30, 19, 1]);
  });

  it('a flier carrier tries the fleet\'s own square only', () => {
    const { r, c } = unload();
    c.flierCarrier = 1;
    expect(cargo.unloadCargo(c)).toBe('endOfMove');
    expect([r.st.peek(SL + 0), r.st.peek(U(7) + 30), c.nb]).toEqual([255, 255, 0]);
  });

  it("onto a square holding the side's own unit: the cargo is put down (unit the cargo after the stacking check)", () => {
    const { r, c } = unload();
    placeOn(r.st, 0, 0, 50, 30, 19, { utype: 0 });
    cargo.unloadCargo(c);
    expect([r.st.peek(SL + 1), r.st.peek(U(7) + 30), r.st.peek(UD + 4), r.st.peek(UD + 5), r.st.peek(U(7) + 20)]).toEqual([30, 1, 30, 19, 3]);
  });

  it("for Whitestone: the cargo in Whitestone's list and its icon 17 more", () => {
    const { r, c } = unload({ side: 1 });
    cargo.unloadCargo(c);
    expect([r.st.peek(SL + 180), r.st.peek(UD + 4 * 180), r.st.peek(UD + 4 * 180 + 1), r.st.peek(UD + 4 * 180 + 2)]).toEqual([30, 30, 19, 40 + 64 + 17]);
    expect(r.st.peek(SL + 0)).toBe(255);
  });
});
