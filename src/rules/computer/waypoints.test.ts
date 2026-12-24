// Module B, Part 21, checked against docs/rules/objectives.md: the route table read from B's DATA
// (items 104 to 243), the route strings, each Highlord unit's target and next square (setWaypoints), and
// the route by regions (lookUpRoute).

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { B } from './routines';
import { ROUTE_STRINGS, waypoints } from './waypoints';
import { NA, ROUTES, SL, TGX, TGY, TU, U, UD, place, putSlot, setup } from './fixture';

afterEach(() => {
  vi.restoreAllMocks();
});

/** The doc's route strings, by target region 0 to 11 (7 and 8 share one). */
const STRINGS: Record<number, string> = {
  0: '0407091012131305051206040404',
  1: '1104091112131305051206040404',
  2: '0404042222130404040423240404',
  3: '1010290404040404042929100404',
  4: '3232290404040404042929320404',
  5: '0000010203040405050606010404',
  6: '0000010404040425250404260404',
  7: '0000012727282704040404260404',
  8: '0000012727282704040404260404',
  9: '0000012904130425040404260404',
  10: '0000011516171819202104010404',
  11: '0430303132131305333334040404',
};

/** A square in each region 0 to 13 (Part 4's findRegion). */
const IN_REGION: [number, number][] = [
  [40, 40], [55, 40], [40, 30], [45, 30], [45, 24], [55, 25], [50, 15], [50, 5], [40, 5], [40, 15],
  [25, 20], [20, 35], [10, 10], [65, 30],
];

/** A B whose DATA is at item 104, as Part 1 leaves it. */
function at104() {
  const r = setup();
  for (let i = 0; i < 104; i++) r.b.readData();
  return r;
}

/** Unit 22 of type `utype` in the Highlord's slot 2 at (x, y), its target (tx, ty); setWaypoints run. */
function way(x: number, y: number, tx: number, ty: number, utype = 0, values: Partial<B> = {}) {
  const r = at104();
  r.st.poke(TU + 332, 2);
  place(r.st, 0, 2, 22, x, y, { troops: 100, utype });
  r.st.poke(TGX + 2, tx);
  r.st.poke(TGY + 2, ty);
  Object.assign(r.b, values);
  waypoints.setWaypoints(r.b);
  const st = r.st;
  return { b: r.b, st, t: [st.peek(TGX + 2), st.peek(TGY + 2), st.peek(U(8) + 22), st.peek(U(9) + 22)] };
}

describe('Part 21: the route strings', () => {
  it("are the doc's, by target region", () => {
    expect(ROUTE_STRINGS).toEqual(Object.values(STRINGS));
  });
});

describe('Part 21: the route table (setWaypoints, step 1)', () => {
  it('DATA items 104 to 243 into NA+0 to NA+139, nothing past', () => {
    const { b, st } = at104();
    st.poke(TU + 332, 0);
    for (let a = NA; a < NA + 141; a++) st.poke(a, 7);
    waypoints.setWaypoints(b);
    ROUTES.forEach((e, r) => expect([0, 1, 2, 3].map((i) => st.peek(NA + 4 * r + i))).toEqual(e));
    expect(st.peek(NA + 140)).toBe(7);
  });
});

describe('Part 21: the waypoints (setWaypoints)', () => {
  it('a foot unit 2 or more from its target: the route entry; a 0 means the real target', () => {
    const r = way(40, 30, 44, 36);
    expect(r.t).toEqual([42, 35, 44, 36]);
    expect([r.b.route, r.b.unitRegion, r.b.workC, r.b.workD, r.b.nextX, r.b.nextY]).toEqual([STRINGS[0], 2, 0, 9, 44, 36]);
    expect(way(55, 40, 40, 40).t).toEqual([46, 36, 50, 36]);
    expect(way(49, 36, 47, 36).t).toEqual([46, 36, 50, 36]);
  });

  it('infantry, cavalry, leaders and Draconians are routed; other types not', () => {
    for (const t of [0, 1, 7, 8]) expect(way(55, 40, 40, 40, t).t).toEqual([46, 36, 50, 36]);
    for (const t of [2, 3, 4, 5, 6, 9]) expect(way(55, 40, 40, 40, t).t).toEqual([40, 40, 40, 40]);
  });

  it('a unit 1 from its target is not routed', () => {
    const r = way(49, 36, 48, 36);
    expect(r.t).toEqual([48, 36, 48, 36]);
    expect([r.b.d, r.b.route]).toEqual([1, '']);
  });

  it('targets in regions 12 and 13 take entry 4: the target itself; a unit with no target keeps it', () => {
    const a = way(15, 15, 10, 10);
    expect(a.t).toEqual([10, 10, 10, 10]);
    expect([a.b.workC, a.b.workD, a.b.route]).toEqual([12, 4, '']);
    const c = way(60, 15, 65, 15);
    expect(c.t).toEqual([65, 15, 65, 15]);
    expect([c.b.workC, c.b.workD]).toEqual([13, 4]);
    expect(way(30, 30, 255, 255).t).toEqual([255, 255, 255, 255]);
  });

  it("Silvanesti's capital (48, 38) becomes (47, 38) for any unit but a dragon more than 1 away", () => {
    expect(way(45, 38, 48, 38, 3).t).toEqual([47, 38, 48, 38]);
    expect(way(46, 38, 48, 38, 3).t).toEqual([47, 38, 48, 38]);
    expect(way(47, 38, 48, 38, 3).t).toEqual([48, 38, 48, 38]);
    expect(way(45, 38, 48, 38, 5).t).toEqual([48, 38, 48, 38]);
    expect(way(44, 38, 48, 38, 0).t).toEqual([47, 38, 48, 38]);
    expect(way(45, 38, 48, 37, 3).t).toEqual([48, 37, 48, 37]);
    expect(way(45, 38, 47, 38, 3).t).toEqual([47, 38, 47, 38]);
  });

  it("the Highlord's slots, whoever moves: side 0, slots 0 to the byte TU+332", () => {
    const r = at104();
    r.st.poke(TU + 332, 2);
    r.st.poke(TU + 333, 9);
    place(r.st, 0, 0, 20, 40, 30, { troops: 100 });
    place(r.st, 0, 2, 22, 41, 30, { troops: 100 });
    place(r.st, 0, 3, 23, 42, 30, { troops: 100 });
    place(r.st, 1, 1, 121, 43, 30, { troops: 100, owner: 1 });
    for (const s of [0, 1, 2, 3]) {
      r.st.poke(TGX + s, 44);
      r.st.poke(TGY + s, 36);
    }
    Object.assign(r.b, { side: 1, mover: 1 });
    waypoints.setWaypoints(r.b);
    expect([0, 1, 2, 3].map((s) => r.st.peek(TGX + s))).toEqual([42, 44, 42, 44]);
    expect([r.st.peek(U(8) + 20), r.st.peek(U(8) + 22), r.st.peek(U(8) + 23), r.st.peek(U(8) + 121)]).toEqual([44, 44, 0, 0]);
    expect([r.b.side, r.b.slot]).toEqual([0, 3]);
  });

  it('empty slots and slots off the map are passed over', () => {
    const r = at104();
    r.st.poke(TU + 332, 1);
    r.st.poke(SL, 255);
    r.st.poke(UD, 40);
    r.st.poke(UD + 1, 30);
    putSlot(r.st, 0, 1, 21);
    for (const s of [0, 1]) {
      r.st.poke(TGX + s, 44);
      r.st.poke(TGY + s, 36);
    }
    waypoints.setWaypoints(r.b);
    expect([r.st.peek(TGX), r.st.peek(TGX + 1), r.st.peek(U(8) + 21), r.st.peek(U(8) + 255)]).toEqual([44, 44, 0, 0]);
  });
});

describe('Part 21: the route (lookUpRoute)', () => {
  it('every pair of regions: the entry of the target region\'s string at the unit\'s region', () => {
    const { b } = at104();
    waypoints.setWaypoints(b);
    for (let u = 0; u < 14; u++) {
      for (let g = 0; g < 14; g++) {
        const [px, py] = IN_REGION[u]!;
        const [ox, oy] = IN_REGION[g]!;
        Object.assign(b, { px, py, ox, oy, nextX: 1, nextY: 2, route: '' });
        waypoints.lookUpRoute(b);
        const e = g >= 12 ? 4 : Number(STRINGS[g]!.slice(2 * u, 2 * u + 2));
        expect([b.unitRegion, b.workC, b.workD, b.route]).toEqual([u, g, e, g >= 12 ? '' : STRINGS[g]]);
        const [a, c, w, z] = ROUTES[e]!;
        expect([b.ox, b.oy, b.qx, b.qy]).toEqual([...(a && c ? [a, c] : [1, 2]), ...(w && z ? [w, z] : [1, 2])]);
        expect([b.px, b.py]).toEqual([ox, oy]);
      }
    }
  });

  it('either coordinate 0 means none', () => {
    const run = (e: number[]) => {
      const { b, st } = at104();
      e.forEach((v, i) => st.poke(NA + 36 + i, v));
      Object.assign(b, { px: 40, py: 30, ox: 44, oy: 36, nextX: 1, nextY: 2 });
      waypoints.lookUpRoute(b);
      return [b.ox, b.oy, b.qx, b.qy];
    };
    expect(run([5, 6, 7, 8])).toEqual([5, 6, 7, 8]);
    expect(run([5, 0, 0, 8])).toEqual([1, 2, 1, 2]);
    expect(run([0, 6, 7, 0])).toEqual([1, 2, 1, 2]);
  });

  it('d is not changed', () => {
    const { b } = at104();
    Object.assign(b, { px: 40, py: 30, ox: 44, oy: 36, d: 77 });
    waypoints.lookUpRoute(b);
    expect(b.d).toBe(77);
  });
});
