// Module C's Part 9, checked against docs/rules/computer-moves.md: a dragon's, leader's or wizard's
// own target (chooseOwnTarget): Silvanesti's capital, a leader only at its waypoint, an empty target, the
// dragon bound for (48, 38), next to the target with passedValue as last set, the nearest Highlord unit
// (its distance, its full square, the unit the draws are keyed by and whose waypoint is written),
// the neighbours counted with the last listing at the map's edges and corner, the 12 tries with
// the last kept off the map (low bytes), and Whitestone's square of (255, 255) giving 256.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { UN } from '../../engine/state/block';
import { mapRoutines } from '../map/routines';
import { DT, searchGives } from './fixture';
import {
  SL, TGX, TGY, TU, U, ap, changes, cSetup, drawFor, drawsGive, noCountries, placeOn, putMover, recordScreen, valueChanges,
  type MoveUnitFields,
} from './moves-fixture';
import { chooseOwnTarget } from './moves-target';

afterEach(() => {
  vi.restoreAllMocks();
});

/** The draw that gives INT(1 + 8 × RND) = d. */
const dirDraw = (d: number): number => (d - 0.5) / 8;

function mk(opts: { screen?: boolean } = {}) {
  const r = cSetup(opts);
  noCountries(r.st);
  return r;
}

/** Unit 10 of type t in the Highlord's slot 0 at (x, y), its target (tx, ty), as Part 8 leaves it. */
function mover(r: ReturnType<typeof mk>, x: number, y: number, t: number, target: [number, number], f: MoveUnitFields = {}) {
  placeOn(r.st, 0, 0, 10, x, y, { op: 10, utype: t, ...f }, target);
  const c = r.c;
  Object.assign(c, { side: 0, unit: 10, mover: 10, slot: 0 });
  c.readUnit();
  c.readTargetDistance();
  c.tx = c.ax;
  c.ty = c.ay;
  return c;
}

const U8 = U(8);
const U9 = U(9);

describe("Part 9, steps 1 and 2: who looks for a target", () => {
  it("step 1: bound for Silvanesti's capital (48, 38), only a dragon goes on; nothing changes but workD", () => {
    for (const t of [7, 9]) {
      const r = mk();
      const c = mover(r, 40, 30, t, [48, 38], { u8: 48, u9: 38 });
      const before = c.copyValues();
      const snap = r.st.bytes.slice();
      chooseOwnTarget(c);
      expect(valueChanges(before, c.copyValues())).toEqual({ workD: 1 });
      expect(changes(r.st, snap)).toEqual([]);
    }
    const r = mk();
    const c = mover(r, 40, 30, 5, [48, 38]);
    chooseOwnTarget(c);
    expect([c.workD, c.searchFromSide]).toEqual([1, 1]);
  });

  it('step 1: (48, 37) or (47, 38) is not the capital', () => {
    for (const target of [[48, 37], [47, 38]] as [number, number][]) {
      const r = mk();
      const c = mover(r, 40, 30, 9, target);
      chooseOwnTarget(c);
      expect([c.workD, c.searchFromSide]).toEqual([0, 1]);
    }
  });

  it('step 2: a leader looks only when its target is its waypoint; loopCounter 0 first', () => {
    for (const [u8, u9] of [[20, 11], [21, 10]]) {
      const r = mk();
      const c = mover(r, 10, 10, 7, [20, 10], { u8, u9 });
      Object.assign(c, { workD: 5, loopCounter: 9 });
      const before = c.copyValues();
      chooseOwnTarget(c);
      expect(valueChanges(before, c.copyValues())).toEqual({ workD: 0, loopCounter: 0 });
    }
    const r = mk();
    const c = mover(r, 10, 10, 7, [20, 10], { u8: 20, u9: 10 });
    chooseOwnTarget(c);
    expect(c.searchFromSide).toBe(1);
    // A dragon or a wizard looks whatever its waypoint.
    for (const t of [5, 9]) {
      const r2 = mk();
      const c2 = mover(r2, 10, 10, t, [20, 10], { u8: 3, u9: 4 });
      chooseOwnTarget(c2);
      expect(c2.searchFromSide).toBe(1);
    }
  });
});

describe('Part 9, steps 3 and 4: an empty target (restoreMover)', () => {
  it('lists the target and ends at restoreMover: unit, slot and the square the mover\'s; nothing written, no draw', () => {
    const r = mk({ screen: true });
    const c = mover(r, 10, 10, 5, [20, 10]);
    const log = drawsGive(r.ctx, 0.5);
    const search = vi.spyOn(mapRoutines, 'searchUnits');
    Object.assign(c, { workD: 99, loopCounter: 99, searchFromSide: 99, searchForSide: 99, passedValue: 99, n: 99, sqSide: 99, qx: 99, qy: 99, workB: 99 });
    const before = c.copyValues();
    const snap = r.st.bytes.slice();
    const calls = recordScreen(r.ctx.screen!);
    chooseOwnTarget(c);
    expect(valueChanges(before, c.copyValues())).toEqual({
      workD: 0, loopCounter: 0, searchFromSide: 1, searchForSide: 0, qx: 20, qy: 10, n: 0, sqSide: 255, workB: 255,
    });
    expect(changes(r.st, snap)).toEqual([]);
    expect(log).toEqual([]);
    expect(search).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });

  it('restoreMover takes the mover\'s slot from its U7, and its square from it', () => {
    const r = mk();
    const c = mover(r, 10, 10, 5, [20, 10]);
    Object.assign(c, { unit: 10, slot: 7, x: 1, y: 2 });
    chooseOwnTarget(c);
    expect([c.unit, c.slot, c.x, c.y, c.entry]).toEqual([10, 0, 10, 10, 0]);
  });
});

describe('Part 9, step 5: a dragon bound for (48, 38) holding units (tryRandomNeighbours)', () => {
  it('a random neighbour of the target, the first empty one, becomes the target and the mover\'s waypoint', () => {
    const r = mk();
    const c = mover(r, 40, 30, 5, [48, 38]);
    placeOn(r.st, 1, 5, 100, 48, 38);
    r.st.poke(TU, 9);
    const log = drawsGive(r.ctx, dirDraw(1));
    const search = vi.spyOn(mapRoutines, 'searchUnits');
    const snap = r.st.bytes.slice();
    chooseOwnTarget(c);
    expect(changes(r.st, snap)).toEqual([[U8 + 10, 48], [U9 + 10, 37], [UN, 5], [TGY, 37]]);
    expect(log).toEqual([['key', 'highlord', 9, 10], ['rnd', dirDraw(1)]]);
    expect(search).not.toHaveBeenCalled();
    expect([c.tx, c.ty, c.x, c.y, c.unit, c.slot, c.loopCounter]).toEqual([48, 37, 40, 30, 10, 0, 0]);
  });

  it('an occupied neighbour is passed over, and loopCounter counts the tries', () => {
    const r = mk();
    const c = mover(r, 40, 30, 5, [48, 38]);
    placeOn(r.st, 1, 5, 100, 48, 38);
    placeOn(r.st, 1, 6, 101, 48, 37);
    const log = drawsGive(r.ctx, dirDraw(1), dirDraw(2));
    chooseOwnTarget(c);
    expect([r.st.peek(TGX), r.st.peek(TGY), r.st.peek(U8 + 10), r.st.peek(U9 + 10)]).toEqual([49, 37, 49, 37]);
    expect(log.filter((e) => e[0] === 'rnd').length).toBe(2);
    expect(c.loopCounter).toBe(1);
  });
});

describe('Part 9, step 6: next to the target (passedValue as last set)', () => {
  /** The mover at (10, 10) next to (11, 10), which holds the Highlord's unit 11. */
  const nextTo = (passedValue: number, enemy = false) => {
    const r = mk();
    const c = mover(r, 10, 10, 5, [11, 10]);
    if (enemy) placeOn(r.st, 1, 1, 100, 11, 10);
    else placeOn(r.st, 0, 1, 11, 11, 10);
    c.passedValue = passedValue;
    return { r, c };
  };

  it('passedValue 0: the page byte 2433 poked with 1, then the target kept and written as the waypoint; no draw', () => {
    const { r, c } = nextTo(0);
    const log = drawsGive(r.ctx, 0.5);
    const search = vi.spyOn(mapRoutines, 'searchUnits');
    const snap = r.st.bytes.slice();
    chooseOwnTarget(c);
    expect(c.page(2433)).toBe(1);
    expect(changes(r.st, snap)).toEqual([[U8 + 10, 11], [U9 + 10, 10], [UN, 1]]);
    expect(log).toEqual([]);
    expect(search).not.toHaveBeenCalled();
    expect([c.x, c.y, c.passedValue]).toEqual([10, 10, 0]);
  });

  it('passedValue 1 or more: own units at the target and 8 neighbours on the map, 10 × RND above 3: its own square', () => {
    for (const v of [1, 2, 30]) {
      const { r, c } = nextTo(v);
      const log = drawsGive(r.ctx, drawFor(10, 4));
      const snap = r.st.bytes.slice();
      chooseOwnTarget(c);
      expect(changes(r.st, snap)).toEqual([[U8 + 10, 10], [U9 + 10, 10], [UN, 1], [TGX, 10]]);
      expect(log).toEqual([['key', 'highlord', 0, 10], ['rnd', drawFor(10, 4)]]);
      expect([c.workE, c.tempB, c.workB, c.tempA, c.dir]).toEqual([8, 1, 1, 1, 9]);
    }
  });

  it('10 × RND of 3 or less goes on to tryRandomNeighbours', () => {
    const { r, c } = nextTo(1);
    const log = drawsGive(r.ctx, 0.25, dirDraw(1));
    chooseOwnTarget(c);
    expect([r.st.peek(TGX), r.st.peek(TGY), r.st.peek(U8 + 10), r.st.peek(U9 + 10)]).toEqual([11, 9, 11, 9]);
    expect(log.filter((e) => e[0] === 'rnd').length).toBe(2);
  });

  it("the enemy's units at the target count no neighbour: tryRandomNeighbours, after the draw", () => {
    const { r, c } = nextTo(1, true);
    const log = drawsGive(r.ctx, 0.9, dirDraw(5));
    chooseOwnTarget(c);
    expect(c.workE).toBe(0);
    expect([r.st.peek(TGX), r.st.peek(TGY), r.st.peek(U8 + 10), r.st.peek(U9 + 10)]).toEqual([11, 11, 11, 11]);
    expect(log.filter((e) => e[0] === 'rnd').length).toBe(2);
  });

  it('at the corner, 3 neighbours on the map are not more than 4; at an edge, 5 are', () => {
    const r = mk();
    const c = mover(r, 1, 1, 5, [0, 0]);
    placeOn(r.st, 0, 1, 11, 0, 0);
    c.passedValue = 1;
    const log = drawsGive(r.ctx, 0.9, dirDraw(3));
    chooseOwnTarget(c);
    expect(c.workE).toBe(3);
    expect([r.st.peek(TGX), r.st.peek(TGY)]).toEqual([1, 0]);
    expect(log.filter((e) => e[0] === 'rnd').length).toBe(2);

    const r2 = mk();
    const c2 = mover(r2, 1, 10, 5, [0, 10]);
    placeOn(r2.st, 0, 1, 11, 0, 10);
    c2.passedValue = 1;
    drawsGive(r2.ctx, 0.9);
    chooseOwnTarget(c2);
    expect(c2.workE).toBe(5);
    expect([r2.st.peek(TGX), r2.st.peek(TGY)]).toEqual([1, 10]);
  });
});

describe('Part 9, step 7: the nearest Highlord unit to the target', () => {
  /** The mover at (10, 10), its target (20, 10) holding Whitestone's unit 100 (slot 5). */
  const far = () => {
    const r = mk();
    const c = mover(r, 10, 10, 5, [20, 10]);
    placeOn(r.st, 1, 5, 100, 20, 10);
    return { r, c };
  };

  it('nothing found: restoreMover, no draw; the search from the target, side 0 seen by side 1, within 11', () => {
    const { r, c } = far();
    const calls = searchGives([]);
    const log = drawsGive(r.ctx, 0.5);
    const snap = r.st.bytes.slice();
    chooseOwnTarget(c);
    expect(calls).toEqual([{
      originSlot: 255, originSide: 1, targetSide: 0, x: 20, y: 10, budget: 99, facing: 0, arcTest: 128, range: 12,
      defaultHeight: 5, stopAtFirst: 0,
    }]);
    expect([c.searchReach, c.searchFromSide, c.searchForSide]).toEqual([11, 1, 0]);
    expect(changes(r.st, snap)).toEqual([[UN, 5]]);
    expect(log).toEqual([]);
    expect([c.x, c.y, c.unit]).toEqual([10, 10, 10]);
  });

  it('a first hit of slot 255 goes to restoreMover', () => {
    const { r, c } = far();
    searchGives([{ slot: 255, distance: 5 }]);
    const snap = r.st.bytes.slice();
    chooseOwnTarget(c);
    expect(changes(r.st, snap)).toEqual([[UN, 5]]);
  });

  it('more than 3 away, its square not full: its square becomes the target and the mover\'s waypoint', () => {
    const { r, c } = far();
    placeOn(r.st, 0, 1, 11, 30, 30);
    searchGives([{ slot: 1, distance: 4 }, { slot: 0, distance: 2 }]);
    const log = drawsGive(r.ctx, 0.5);
    const snap = r.st.bytes.slice();
    chooseOwnTarget(c);
    expect(changes(r.st, snap)).toEqual([[U8 + 10, 30], [U9 + 10, 30], [UN, 1], [TGX, 30], [TGY, 30]]);
    expect(log).toEqual([]);
    expect([c.passedValue, c.over, c.unit, c.x, c.y]).toEqual([4, 0, 10, 10, 10]);
  });

  it('more than 3 away, its square full (over 1 or 2): weighNeighbours from its square, then restoreMover or tryRandomNeighbours; keyed by the mover', () => {
    const full = (fliers: boolean) => {
      const { r, c } = far();
      placeOn(r.st, 0, 1, 11, 30, 30);
      placeOn(r.st, 0, 2, 12, 30, 30);
      placeOn(r.st, 0, 3, 13, 30, 30);
      if (fliers) [14, 15, 16].forEach((u, i) => placeOn(r.st, 0, 4 + i, u, 30, 30, { utype: 3 }));
      searchGives([{ slot: 1, distance: 5 }]);
      return { r, c };
    };
    for (const fliers of [false, true]) {
      const { r, c } = full(fliers);
      const log = drawsGive(r.ctx, 0.9);
      const snap = r.st.bytes.slice();
      chooseOwnTarget(c);
      expect(c.over).toBe(fliers ? 2 : 1);
      expect(changes(r.st, snap).filter(([a]) => a < UN || a > UN + 10)).toEqual([]);
      expect(log).toEqual([['key', 'highlord', 0, 10], ['rnd', ap(0.9)]]);
      expect([c.workE, c.workB, c.unit, c.x, c.y]).toEqual([8, 1, 10, 10, 10]);
    }
    const { r, c } = full(false);
    const log = drawsGive(r.ctx, 0.1, dirDraw(1));
    chooseOwnTarget(c);
    expect([r.st.peek(TGX), r.st.peek(TGY), r.st.peek(U8 + 10), r.st.peek(U9 + 10)]).toEqual([30, 29, 30, 29]);
    expect(log.filter((e) => e[0] === 'key').map((e) => e[3])).toEqual([10, 10]);
  });

  it('3 or 2 away: weighNeighbours from its square with the target\'s listing; the found unit keys the draws and gets the waypoint', () => {
    for (const d of [2, 3]) {
      const { r, c } = far();
      placeOn(r.st, 0, 1, 11, 30, 30);
      searchGives([{ slot: 1, distance: d }]);
      const log = drawsGive(r.ctx, 0.9, dirDraw(1));
      const snap = r.st.bytes.slice();
      chooseOwnTarget(c);
      expect(changes(r.st, snap)).toEqual([[U8 + 11, 30], [U9 + 11, 29], [UN, 5], [TGX, 30], [TGY, 29]]);
      expect(log.filter((e) => e[0] === 'key').map((e) => e[3])).toEqual([11, 11]);
      expect([c.workE, c.passedValue, c.unit, c.slot, c.x, c.y]).toEqual([0, d, 10, 0, 10, 10]);
    }
  });

  it('1 away: weighNeighbours from the target', () => {
    const { r, c } = far();
    placeOn(r.st, 0, 1, 11, 30, 30);
    searchGives([{ slot: 1, distance: 1 }]);
    drawsGive(r.ctx, 0.9, dirDraw(1));
    const snap = r.st.bytes.slice();
    chooseOwnTarget(c);
    expect(changes(r.st, snap)).toEqual([[U8 + 11, 20], [U9 + 11, 9], [UN, 5], [TGY, 9]]);
  });

  it('0 away: the target kept, written as the found unit\'s waypoint; no draw', () => {
    const { r, c } = far();
    placeOn(r.st, 0, 1, 11, 30, 30);
    searchGives([{ slot: 1, distance: 0 }]);
    const log = drawsGive(r.ctx, 0.9);
    const snap = r.st.bytes.slice();
    chooseOwnTarget(c);
    expect(changes(r.st, snap)).toEqual([[U8 + 11, 20], [U9 + 11, 10], [UN, 5]]);
    expect(log).toEqual([]);
  });
});

describe("Part 9, step 10: tryRandomNeighbours's 12 tries", () => {
  it('all off the map: the last tried kept, stored as its low bytes', () => {
    const r = mk();
    const c = mover(r, 1, 1, 5, [0, 0]);
    placeOn(r.st, 1, 1, 100, 0, 0);
    c.passedValue = 1;
    const log = drawsGive(r.ctx, 0.9, dirDraw(8));
    const snap = r.st.bytes.slice();
    chooseOwnTarget(c);
    expect(log.filter((e) => e[0] === 'rnd').length).toBe(13);
    expect(changes(r.st, snap)).toEqual([[U8 + 10, 255], [U9 + 10, 255], [UN, 1], [TGX, 255], [TGY, 255]]);
    expect([c.loopCounter, c.tx, c.ty]).toEqual([12, -1, -1]);
  });

  it('all occupied: the last tried kept', () => {
    const r = mk();
    const c = mover(r, 19, 10, 5, [20, 10]);
    placeOn(r.st, 1, 1, 100, 20, 10);
    placeOn(r.st, 1, 2, 101, 20, 9);
    c.passedValue = 1;
    const log = drawsGive(r.ctx, 0.9, dirDraw(1));
    chooseOwnTarget(c);
    expect(log.filter((e) => e[0] === 'rnd').length).toBe(13);
    expect([r.st.peek(TGX), r.st.peek(TGY), r.st.peek(U8 + 10), r.st.peek(U9 + 10)]).toEqual([20, 9, 20, 9]);
  });

  it("for Whitestone: the nearest unit's square read as (255, 255) gives 256, stored as 0, never a throw", () => {
    const cases: [number, number, number][] = [[3, 0, 255], [5, 255, 0], [4, 0, 0], [8, 254, 254], [1, 255, 254]];
    for (const [d, gx, gy] of cases) {
      const r = mk();
      const st = r.st;
      putMover(st, 10, { op: 10, utype: 5 });
      st.poke(SL, 10);
      st.poke(U(7) + 10, 0);
      placeOn(st, 1, 0, 100, 10, 10);
      st.poke(TGX, 20);
      st.poke(TGY, 10);
      placeOn(st, 0, 2, 12, 20, 10);
      putMover(st, 13, { utype: 0 });
      st.poke(SL + 3, 13);
      const c = r.c;
      Object.assign(c, { side: 1, unit: 10, mover: 10, slot: 0 });
      c.readUnit();
      c.readTargetDistance();
      Object.assign(c, { tx: c.ax, ty: c.ay });
      searchGives([{ slot: 3, distance: 2 }]);
      const log = drawsGive(r.ctx, 0.9, dirDraw(d));
      const snap = st.bytes.slice();
      expect(() => chooseOwnTarget(c)).not.toThrow();
      expect(log.filter((e) => e[0] === 'key').map((e) => e[3])).toEqual(Array(13).fill(13));
      const got = changes(st, snap);
      expect(got.filter(([a]) => a === TGX || a === TGY || a === U8 + 13 || a === U9 + 13))
        .toEqual([[U8 + 13, gx], [U9 + 13, gy], [TGX, gx], [TGY, gy]].filter(([a, v]) => snap[a! - 0xd000] !== v));
      expect([st.peek(TGX), st.peek(TGY), st.peek(U8 + 13), st.peek(U9 + 13)]).toEqual([gx, gy, gx, gy]);
      expect([c.unit, c.x, c.y]).toEqual([10, 10, 10]);
    }
  });
});

describe('Part 9 at its edges', () => {
  it("the mover in slot 5: writeOwnTarget writes slot 5's target, and restoreMover takes slot 5 from U7", () => {
    const r = mk();
    placeOn(r.st, 0, 5, 10, 10, 10, { op: 10, utype: 5 }, [11, 10]);
    const c = r.c;
    Object.assign(c, { side: 0, unit: 10, mover: 10, slot: 5 });
    c.readUnit();
    c.readTargetDistance();
    c.tx = c.ax;
    c.ty = c.ay;
    placeOn(r.st, 0, 1, 11, 11, 10);
    c.passedValue = 0;
    r.st.poke(TGX + 5, 0);
    chooseOwnTarget(c);
    expect([r.st.peek(TGX + 5), r.st.peek(TGY + 5), c.slot, c.x, c.y]).toEqual([11, 10, 5, 10, 10]);
  });

  it('the nearest unit found in slot 0 is a unit found', () => {
    const r = mk();
    placeOn(r.st, 0, 5, 10, 10, 10, { op: 10, utype: 5 }, [20, 10]);
    const c = r.c;
    Object.assign(c, { side: 0, unit: 10, mover: 10, slot: 5 });
    c.readUnit();
    c.readTargetDistance();
    c.tx = c.ax;
    c.ty = c.ay;
    placeOn(r.st, 1, 5, 100, 20, 10);
    placeOn(r.st, 0, 0, 11, 30, 30);
    searchGives([{ slot: 0, distance: 4 }]);
    chooseOwnTarget(c);
    expect([r.st.peek(TGX + 5), r.st.peek(TGY + 5), r.st.peek(U8 + 10), r.st.peek(U9 + 10)]).toEqual([30, 30, 30, 30]);
  });

  it('10 × RND above 3 decides, as the FAC gives it: 0.31 keeps its own square, 0.29 goes on to tryRandomNeighbours', () => {
    const at = (draw: number) => {
      const r = mk();
      const c = mover(r, 10, 10, 5, [11, 10]);
      placeOn(r.st, 0, 1, 11, 11, 10);
      c.passedValue = 1;
      drawsGive(r.ctx, draw, dirDraw(1));
      chooseOwnTarget(c);
      return [r.st.peek(U8 + 10), r.st.peek(U9 + 10)];
    };
    expect(at(0.31)).toEqual([10, 10]);
    expect(at(0.29)).toEqual([11, 9]);
  });

  it('the directions are the table\'s 16 to 23 (dx) and 24 to 31 (dy): at the east edge 5 neighbours, whatever DT+15 holds', () => {
    const r = mk();
    const c = mover(r, 68, 10, 5, [69, 10]);
    placeOn(r.st, 0, 1, 11, 69, 10);
    r.st.poke(DT + 15, 2);
    c.passedValue = 1;
    drawsGive(r.ctx, 0.9);
    chooseOwnTarget(c);
    expect(c.workE).toBe(5);
    expect([r.st.peek(U8 + 10), r.st.peek(U9 + 10)]).toEqual([68, 10]);
  });
});
