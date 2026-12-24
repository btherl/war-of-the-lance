// Module E's nation joining and DEPLOY, checked against docs/rules/diplomacy.md, Parts 15 to 18:
// the lists again, the diplomats made active, the units placed (troops scaled with its FAC case,
// the totals, the search of squares and the ring, the stacking and terrain rules, the free slot,
// a full side, the Maelstrom's square and its ten rounds, the `alliance` pause label); and
// DEPLOY (its waits' `side`, the moves, the three refusals). The shared set-up is support.ts.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { NA, RX, SL, StateBlock, TU, UN } from '../../engine/state/block';
import { mapRoutines } from '../map/routines';
import {
  ORIGINAL, SP, RIGHT, DOWN, KEY_I, KEY_J, KEY_K, KEY_M, capital, tables, arr, entryOf, setStatus,
  statusOf, neutral, diplomatAt, terrainAt, countryColumn, country, unit, rep, R, exact, setup, run, of,
  json, last, keyed, has, count, range, word, nationName, blank, whole, settings, centred, cursorAt,
  bottom, pauseOf, deployItem, items, menuW, deployW, unitCursorW, PLAYER_EXIT, ALLY_YES, DEPLOY_EXIT,
} from './support';
import type { Call, UnitFields, SetupOpts } from './support';

afterEach(() => {
  vi.restoreAllMocks();
});

// =================================================================================================

describe('Parts 15 to 17: a nation joins, its units placed', () => {
  /** A computer side whose alliance with nation n (allegiance a) is made. */
  /**
   * Nation n joins `side`: the computer Highlord's alliance (side 0), or the computer Highlord's
   * war, the nation siding with a computer Whitestone (side 1; diplomat 22 of nation 11 makes
   * the war reachable).
   */
  const join = (side: number, n: number, o: SetupOpts = {}, prep?: (st: StateBlock) => void) =>
    side === 0
      ? setup({ side: 0, computer: true, keyed: true, ...o, byKey: { choose: [R(0)], alliance: [R(0)], ...o.byKey } }, (st) => {
        neutral(st, n, 200, 40);
        st.poke(RX, n);
        prep?.(st);
      })
      : setup({ side: 0, computer: true, ws: 1, keyed: true, ...o, byKey: { war: [exact(99)], ...o.byKey } }, (st) => {
        neutral(st, n, 100, 40);
        setStatus(st, 11, 0);
        diplomatAt(st, 22, 4, 30);
        st.poke(RX + 25, n);
        prep?.(st);
      });
  const C4 = capital(4); // (18, 17)

  it('the neutral list again keeps each entry\'s chance with it (NA + 60), past the end kept', () => {
    const su = join(0, 4, {}, (st) => {
      neutral(st, 2, 200, 10);
      neutral(st, 7, 200, 20);
    });
    run(su);
    // Chances: 2: 10 − 3 = 7; 4: 40 − 3 = 37; 7: 20 − 3 = 17.
    expect([0, 1, 2].map((j) => su.st.peek(NA + 36 + j))).toEqual([2, 7, 7]);
    expect([0, 1, 2].map((j) => su.st.peek(NA + 60 + j))).toEqual([7, 17, 17]);
  });

  it('the diplomat list again: diplomats 0 to 49 of the mover, in order', () => {
    const su = join(0, 4, {}, (st) => {
      setStatus(st, 0, 0);
      setStatus(st, 24, 3);
      diplomatAt(st, 0, 1, 30);
      diplomatAt(st, 49, 1, 30);
      st.poke(TU + 458 + 50, 25); // a 'diplomat 50', of the side if read
      st.poke(TU + 607 + 25, 0);
    });
    run(su);
    expect([0, 1, 2, 3, 4].map((j) => su.st.peek(NA + j))).toEqual([0, 8, 9, 49, 0]);
  });

  /**
   * noMission counted again after the join: diplomat d (of the Highlord) on mission 4, which joins;
   * nation 4's diplomats 8 and 9 on nation 6 (neutral, allegiance a6). Part 14 then tries nation
   * 6 only if a6 ≤ 170 + 5 × noMission (few neutrals): its reassign roll tells.
   */
  const recount = (d: number, a6: number, prep?: (st: StateBlock) => void) => {
    const su = join(0, 4, {}, (st) => {
      setStatus(st, Math.floor(d / 2), 0);
      diplomatAt(st, d, 1, 4);
      diplomatAt(st, 8, 1, 6, 0);
      diplomatAt(st, 9, 1, 6, 0);
      neutral(st, 6, a6, 40);
      st.poke(RX + 1, 6);
      prep?.(st);
    });
    run(su);
    return su.ev.some((e) => e[0] === 'rndKey' && e[4] === 'reassign' && e[5] === 6);
  };

  it('noMission again: the mover\'s diplomats whose mission is not neutral, from 0 to 49', () => {
    for (const d of [0, 18, 49]) {
      expect(recount(d, 175), `diplomat ${d}`).toBe(true);
      expect(recount(d, 176), `diplomat ${d}`).toBe(false);
    }
    // An inactive diplomat on a conquered nation's mission is not counted.
    expect(recount(18, 175, (st) => diplomatAt(st, 20, 1, 4, 1))).toBe(true);
    expect(recount(18, 176, (st) => { setStatus(st, 10, 0); diplomatAt(st, 20, 1, 4, 1); })).toBe(false);
    // Another of the side on a neutral mission is not counted; one on a nation of the side is.
    expect(recount(18, 176, (st) => { setStatus(st, 10, 0); diplomatAt(st, 20, 1, 6); })).toBe(false);
    expect(recount(18, 180, (st) => { setStatus(st, 10, 0); diplomatAt(st, 20, 1, 10); })).toBe(true);
    expect(recount(18, 181, (st) => { setStatus(st, 10, 0); diplomatAt(st, 20, 1, 10); })).toBe(false);
    // A 'diplomat 50' would count.
    expect(recount(18, 176, (st) => { st.poke(TU + 458 + 50, 25); st.poke(TU + 607 + 25, 0); st.poke(TU + 384, 30); })).toBe(false);
  });

  it('a join sets selected back to 0', () => {
    const su = setup({ side: 0, byKey: { alliance: [R(0)] } }, (st) => {
      for (const n of [2, 4, 6]) neutral(st, n, 150, 40);
    });
    const r = run(su, [SP, RIGHT, SP, ...ALLY_YES.slice(1), ...DEPLOY_EXIT, SP]);
    expect(statusOf(su.st, 4)).toBe(0);
    expect(json(r.waits).slice(-1)).toEqual([menuW('COUNTRY', 0)]);
  });

  it('the lists again: the nation leaves the neutral list (entries past its end kept), the mover\'s diplomats', () => {
    const su = join(0, 4, {}, (st) => {
      neutral(st, 2, 100, 10);
      neutral(st, 7, 100, 20);
      setStatus(st, 9, 0);
      diplomatAt(st, 18, 3, 7);
      diplomatAt(st, 8, 2, 7);
      st.poke(TU + 458 + 9, 11);
    });
    run(su);
    expect([0, 1, 2].map((j) => su.st.peek(NA + 36 + j))).toEqual([2, 7, 7]);
    expect(su.st.peek(TU + 458 + 8)).toBe(22);
    expect(su.st.peek(TU + 458 + 9)).toBe(21);
    // The diplomat list: 8 (nation 4, now the Highlord's) and 18.
    expect([0, 1, 2].map((j) => su.st.peek(NA + j))).toEqual([8, 9, 18]);
    expect(su.st.peek(TU + 87)).toBe(2);
  });

  it('TU + 87 + 2 × side gains 2', () => {
    const su = join(1, 4, {}, (st) => st.poke(TU + 89, 5));
    run(su);
    expect(su.st.peek(TU + 89)).toBe(7);
  });

  it('the units: from the nation\'s first unit to 244; placed at the capital, by the stacking count', () => {
    const su = join(0, 4, {}, (st) => {
      country(st, 4, 14, 22, 12, 22);
      for (let k = 0; k < 4; k++) unit(st, 173 + k, { nation: 4, type: 0, troops: 40, icon: 3 + k });
      unit(st, 172, { nation: 4 });
      unit(st, 245, { nation: 4 });
    });
    run(su);
    expect(of(su, 'place')).toEqual([['place', 0, 0, 18, 17], ['place', 0, 1, 18, 17], ['place', 0, 2, 18, 16], ['place', 0, 3, 18, 16]]);
    expect(range(0, 3).map((k) => su.st.peek(TU + 6 + k))).toEqual([0, 1, 2, 3]);
    expect(range(0, 3).map((k) => su.st.peek(SL + k))).toEqual([173, 174, 175, 176]);
    expect(range(0, 3).map((k) => su.st.peek(arr(7, 173 + k)))).toEqual([0, 1, 2, 3]);
    expect(range(0, 3).map((k) => su.st.peek(arr(6, 173 + k)))).toEqual([0, 0, 0, 0]);
    expect(range(0, 3).map((k) => su.st.peek(arr(9, 173 + k)))).toEqual([63, 63, 63, 63]);
    expect(range(0, 3).map((k) => su.st.peek(entryOf(0, k) + 2))).toEqual([67, 68, 69, 70]);
    expect(su.st.peek(arr(7, 172))).toBe(255);
    expect(su.st.peek(arr(7, 245))).toBe(255);
    expect(su.st.peek(TU + 332)).toBe(5);
  });

  it('each nation\'s first unit', () => {
    const firsts: [number, number][] = [
      [0, 37], [1, 60], [6, 60], [10, 60], [23, 60], [5, 80], [14, 80], [19, 80], [2, 97], [16, 97], [18, 97],
      [13, 123], [15, 123], [24, 123], [7, 149], [17, 149], [21, 149], [22, 149], [3, 173], [4, 173], [9, 173], [20, 173], [8, 37],
    ];
    for (const [n, first] of firsts) {
      const su = join(0, n, {}, (st) => {
        unit(st, first - 1, { nation: n, type: 5 });
        unit(st, first, { nation: n, type: 5 });
      });
      const totals = () => 256 * su.st.peek(TU + 46 + 20) + su.st.peek(TU + 47 + 20);
      run(su);
      expect([n, totals()]).toEqual([n, 50]);
    }
  });

  it('the troops: scaled by (4 + 2 × option) ÷ 10 for types below 5 and Draconians, added to the side\'s totals', () => {
    const su = join(1, 4, {}, (st) => {
      st.poke(TU + 331, 5);
      unit(st, 173, { nation: 4, type: 0, troops: 100, quality: 3, item: 2 });
      unit(st, 174, { nation: 4, type: 1, troops: 240, quality: 5, item: 14 });
      unit(st, 175, { nation: 4, type: 8, troops: 10 });
      unit(st, 176, { nation: 4, type: 5, troops: 10 });
      unit(st, 177, { nation: 4, type: 2, troops: 7 });
      unit(st, 178, { nation: 4, type: 4, troops: 20 });
      st.poke(TU + 46 + 2, 1);
      st.poke(TU + 46 + 3, 250);
    });
    run(su);
    const troops = (u: number) => su.st.peek(arr(0, u)) + 256 * Math.floor(su.st.peek(arr(1, u)) / 128);
    // 1.4 is not exact in the FAC: 100 × 1.4 is 139 (and fleets, type 2, are scaled too).
    expect([173, 174, 175, 176, 177, 178].map(troops)).toEqual([139, 335, 13, 10, 9, 27]);
    // Quality and item kept.
    expect(su.st.peek(arr(1, 173)) % 128).toBe(2 + 15 * 3);
    expect(su.st.peek(arr(1, 174))).toBe(128 + 14 + 15 * 5);
    const total = (t: number) => 256 * su.st.peek(TU + 46 + 2 + 4 * t) + su.st.peek(TU + 47 + 2 + 4 * t);
    expect([0, 1, 2, 4, 5, 8].map(total)).toEqual([506 + 139, 335, 9, 27, 10, 13]);
  });

  it('the troops, FAC case: 100 at option 1 (60%) is 59', () => {
    const su = join(0, 4, {}, (st) => {
      st.poke(TU + 330, 1);
      unit(st, 173, { nation: 4, type: 0, troops: 100 });
      unit(st, 174, { nation: 4, type: 0, troops: 5 });
    });
    run(su);
    expect(su.st.peek(arr(0, 173))).toBe(59);
    expect(su.st.peek(arr(0, 174))).toBe(2);
    expect(su.st.peek(TU + 47)).toBe(61);
  });

  it('option 6 or more: no scaling', () => {
    const su = join(0, 4, {}, (st) => {
      st.poke(TU + 330, 6);
      unit(st, 173, { nation: 4, type: 0, troops: 100 });
    });
    run(su);
    expect(su.st.peek(arr(0, 173))).toBe(100);
    const su5 = join(0, 4, {}, (st) => {
      st.poke(TU + 330, 5);
      unit(st, 173, { nation: 4, type: 0, troops: 100 });
    });
    run(su5);
    expect(su5.st.peek(arr(0, 173))).toBe(139);
    const su3 = join(0, 4, {}, (st) => {
      st.poke(TU + 330, 3);
      unit(st, 173, { nation: 4, type: 0, troops: 100 });
    });
    run(su3);
    expect(su3.st.peek(arr(0, 173))).toBe(100);
  });

  it("the nation's units only (bit 7 of U3 ignored, mod 32)", () => {
    const su = join(0, 4, {}, (st) => {
      country(st, 4, 14, 22, 12, 22);
      unit(st, 173, { nation: 4 + 128 });
      unit(st, 174, { nation: 4 + 32 });
      unit(st, 175, { nation: 5 });
    });
    run(su);
    expect(of(su, 'place')).toHaveLength(2);
  });

  it('unit 229: its owner set, not placed', () => {
    const su = join(1, 10, {}, (st) => {
      unit(st, 229, { nation: 10, type: 7 });
      unit(st, 230, { nation: 10, type: 2 });
    });
    run(su);
    expect(su.st.peek(arr(6, 229))).toBe(1 + 21);
    expect(su.st.peek(arr(7, 229))).toBe(255);
    expect(of(su, 'place')).toHaveLength(1);
  });

  it('the square: at most 9 units; the country; the stacking count (big units, fliers, a city)', () => {
    const su = join(0, 4, {}, (st) => {
      country(st, 4, 14, 22, 12, 22);
      unit(st, 100, { owner: 1, slot: 0, type: 1, at: C4 });
      unit(st, 101, { owner: 1, slot: 1, type: 8, at: C4 });
      unit(st, 102, { owner: 1, slot: 2, type: 1, at: [18, 16] });
      unit(st, 173, { nation: 4, type: 0 });
      unit(st, 174, { nation: 4, type: 3 });
    });
    run(su);
    // 173: (18, 17) has 2 big + itself = 3: no; N (18, 16) 1 + 1: yes. 174 (a flier): (18, 17).
    expect(of(su, 'place')).toEqual([['place', 0, 0, 18, 16], ['place', 0, 1, 18, 17]]);
  });

  it('a city takes 3 big units; 3 fliers are too many', () => {
    const su = join(0, 4, {}, (st) => {
      country(st, 4, 14, 22, 12, 22);
      terrainAt(st, 18, 17, 18);
      unit(st, 100, { owner: 0, slot: 10, type: 0, at: C4 });
      unit(st, 101, { owner: 0, slot: 11, type: 0, at: C4 });
      unit(st, 102, { owner: 0, slot: 12, type: 4, at: C4 });
      unit(st, 103, { owner: 0, slot: 13, type: 5, at: C4 });
      unit(st, 173, { nation: 4, type: 0 });
      unit(st, 174, { nation: 4, type: 3 });
    });
    run(su);
    expect(of(su, 'place')).toEqual([['place', 0, 0, 18, 17], ['place', 0, 1, 18, 16]]);
  });

  it('the stacking count reads every entry in the first side\'s list (SL + slot + 180 × first side)', () => {
    // Two of Whitestone's fliers at the centre, then the Highlord's 173 placed there: the first
    // side is now 0, so Whitestone's slots 0 and 1 are read as the Highlord's slots 0 and 1.
    const su = join(0, 4, {}, (st) => {
      country(st, 4, 14, 22, 12, 22);
      unit(st, 100, { owner: 1, slot: 0, type: 3, at: C4 });
      unit(st, 101, { owner: 1, slot: 1, type: 3, at: C4 });
      unit(st, 173, { nation: 4, type: 0 });
      unit(st, 174, { nation: 4, type: 3 });
    });
    run(su);
    // Read as Whitestone's, 174 would make 3 fliers and be refused; read as the Highlord's
    // (173 and slot 1's 255), it passes.
    expect(of(su, 'place')).toEqual([['place', 0, 0, 18, 17], ['place', 0, 1, 18, 17]]);
  });

  it('ten units on a square refuse it; the Maelstrom needs only room (9 or fewer)', () => {
    const fill = (st: StateBlock, n: number, at: [number, number]) => {
      for (let k = 0; k < n; k++) unit(st, 100 + k, { owner: 1, slot: k, type: 6, at });
    };
    let su = join(0, 4, {}, (st) => {
      country(st, 4, 14, 22, 12, 22);
      fill(st, 10, C4);
      unit(st, 173, { nation: 4, type: 6 });
    });
    run(su);
    expect(of(su, 'place')).toEqual([['place', 0, 0, 18, 16]]);
    su = join(0, 4, {}, (st) => {
      country(st, 4, 14, 22, 12, 22);
      fill(st, 9, C4);
      unit(st, 173, { nation: 4, type: 6 });
    });
    run(su);
    expect(of(su, 'place')).toEqual([['place', 0, 0, 18, 17]]);
  });

  it('the terrain rule: fleets, class 0 in marsh, mountains but for mountain nations, desert, rivers, coasts, sea', () => {
    const at = (type: number, terrain: number, nation = 4, tile?: number) => {
      const su = join(0, nation, {}, (st) => {
        const [x, y] = capital(nation);
        country(st, nation, x - 4, x + 4, y - 5, y + 5);
        terrainAt(st, x, y, terrain, tile);
        unit(st, nation === 4 ? 173 : nation === 5 ? 80 : 37, { nation, type, troops: 10 });
      });
      run(su);
      const p = of(su, 'place')[0]!;
      return p[3] === capital(nation)[0] && p[4] === capital(nation)[1];
    };
    // Fleets: river, 9–12 or a low tile code allowed.
    expect([7, 9, 10, 11, 12].map((t) => at(2, t))).toEqual([true, true, true, true, true]);
    expect([8, 13, 0].map((t) => at(2, t))).toEqual([false, false, false]);
    expect(at(2, 0, 4, 20)).toBe(true);
    expect(at(2, 0, 4, 21)).toBe(false);
    // Any other unit: desert, river, coast, sea refused.
    for (const type of [0, 3, 9]) expect([20, 7, 10, 11].map((t) => at(type, t))).toEqual([false, false, false, false]);
    // Marsh: class 0 refused (infantry, cavalry, leader, Draconian), fliers and wizards allowed.
    expect([0, 1, 7, 8, 3, 4, 5, 6, 9].map((t) => at(t, 19))).toEqual([false, false, false, false, true, true, true, true, true]);
    // Mountains: class 0 refused unless a mountain nation's.
    expect([0, 3, 9].map((t) => at(t, 3))).toEqual([false, true, true]);
    expect(at(0, 3, 5)).toBe(true);
    expect(at(0, 3, 0)).toBe(true);
    // Other terrain allowed.
    expect([0, 1, 4, 5, 6, 8, 9, 12, 13, 14, 18, 21].map((t) => at(0, t))).toEqual(Array(12).fill(true));
  });

  it('the mountain nations: 0, 5, 6, 21 and 24 (the unit\'s own nation)', () => {
    for (const n of [0, 5, 6, 21, 24, 1, 2, 4, 22]) {
      const su = join(0, n, {}, (st) => {
        const [x, y] = capital(n);
        country(st, n, x - 4, x + 4, y - 5, y + 5);
        terrainAt(st, x, y, 3);
        const first = [37, 60, 97, 173, 173, 80, 60, 149, 37, 173, 60, 123, 123, 123, 80, 123, 97, 149, 97, 80, 173, 149, 149, 60, 123][n]!;
        unit(st, first, { nation: n, type: 0 });
      });
      run(su);
      const p = of(su, 'place')[0]!;
      expect([n, p[3] === capital(n)[0] && p[4] === capital(n)[1]]).toEqual([n, [0, 5, 6, 21, 24].includes(n)]);
    }
  });

  it('the neighbours N, NE, E, SE, S, SW, W, NW, then the ring', () => {
    const su = join(0, 4, {}, (st) => {
      country(st, 4, 14, 22, 12, 22);
      for (let k = 0; k < 10; k++) unit(st, 173 + k, { nation: 4, type: 6 });
      for (let k = 0; k < 3; k++) unit(st, 90 + k, { owner: 1, slot: k, type: 3, at: C4 });
    });
    // Fliers: 3 at the centre: every flier refused there, so each takes the next square.
    for (let k = 0; k < 10; k++) su.st.poke(arr(6, 173 + k), 3 * 3 + 2);
    run(su);
    const squares = of(su, 'place').map((p) => [p[3], p[4]]);
    expect(squares.slice(0, 3)).toEqual([[18, 16], [18, 16], [18, 15]].slice(0, 1).concat([[18, 16], [19, 16]].slice(0, 2)));
  });

  it('the ring: each neighbour refused, the centre moves along the ring to a square of the country', () => {
    // Nation 4's country is the single column 18, rows 10–24; the centre (18, 17) is full of fliers.
    const su = join(0, 4, {}, (st) => {
      country(st, 4, 18, 18, 10, 24);
      for (let k = 0; k < 3; k++) unit(st, 90 + k, { owner: 1, slot: k, type: 3, at: C4 });
      for (let k = 0; k < 3; k++) unit(st, 93 + k, { owner: 1, slot: 3 + k, type: 3, at: [18, 16] });
      for (let k = 0; k < 3; k++) unit(st, 96 + k, { owner: 1, slot: 6 + k, type: 3, at: [18, 18] });
      unit(st, 173, { nation: 4, type: 3 });
      unit(st, 174, { nation: 4, type: 3 });
    });
    run(su);
    // Neighbours: N (18, 16) full, NE..SE not the country, S (18, 18) full, SW..NW not.
    // Ring 1: N of the centre (18, 16), the country: the centre; full; dir 10 → ring 2: NE of
    // (18, 16) = (19, 15), not the country; ring 3 E (19, 16) not; ring 4 SE (19, 17) not; ring 5
    // S (18, 17), the country: the centre; full; ring 6 SW (17, 18) not; ring 7 W (17, 17) not;
    // ring 8 NW (17, 16) not, and ring > 7: not placed.
    expect(of(su, 'place')).toEqual([]);
    expect(su.st.peek(arr(6, 173))).toBe(9 + 2);
    expect(su.st.peek(arr(7, 173))).toBe(255);
    // Its troops are still counted.
    expect(256 * su.st.peek(TU + 46 + 12) + su.st.peek(TU + 47 + 12)).toBe(100);
  });

  it('the ring moves the centre to a passing square; later units start from it, with its neighbours', () => {
    // The country: column 18 (rows 10–24) and (19, 15). The centre (18, 17) and its N and S full
    // of fliers. Ring 1 makes (18, 16) the centre (refused); ring 2, NE of it, (19, 15): placed.
    const su = join(0, 4, {}, (st) => {
      country(st, 4, 18, 18, 10, 24);
      countryColumn(st, 19, [[27, 15], [4, 1]]);
      for (let k = 0; k < 3; k++) unit(st, 90 + k, { owner: 1, slot: k, type: 3, at: C4 });
      for (let k = 0; k < 3; k++) unit(st, 93 + k, { owner: 1, slot: 3 + k, type: 3, at: [18, 16] });
      for (let k = 0; k < 3; k++) unit(st, 96 + k, { owner: 1, slot: 6 + k, type: 3, at: [18, 18] });
      unit(st, 173, { nation: 4, type: 3 });
      unit(st, 174, { nation: 4, type: 3 });
      unit(st, 175, { nation: 4, type: 3 });
    });
    const tried: [number, number][] = [];
    vi.spyOn(mapRoutines, 'unitsInSquare').mockImplementation((s, t, x, y) => {
      tried.push([x, y]);
      return ORIGINAL.unitsInSquare(s, t, x, y);
    });
    run(su);
    expect(of(su, 'place').map((p) => [p[3], p[4]])).toEqual([[19, 15], [19, 15], [18, 15]]);
    expect(tried.slice(0, 11)).toEqual([[18, 17], [18, 16], [19, 16], [19, 17], [19, 18], [18, 18], [17, 18], [17, 17], [17, 16], [18, 16], [19, 15]]);
    expect(tried.slice(11)).toEqual([[19, 15], [19, 15], [19, 14], [20, 14], [20, 15], [20, 16], [19, 16], [18, 16], [18, 15]]);
  });

  it('a ring square of the country becomes the centre, tried alone', () => {
    const su = join(0, 4, {}, (st) => {
      country(st, 4, 18, 18, 10, 24);
      for (let k = 0; k < 3; k++) unit(st, 90 + k, { owner: 1, slot: k, type: 3, at: C4 });
      for (let k = 0; k < 3; k++) unit(st, 93 + k, { owner: 1, slot: 3 + k, type: 3, at: [18, 16] });
      for (let k = 0; k < 3; k++) unit(st, 96 + k, { owner: 1, slot: 6 + k, type: 3, at: [18, 18] });
      unit(st, 173, { nation: 4, type: 3 });
    });
    const tried: [number, number][] = [];
    vi.spyOn(mapRoutines, 'unitsInSquare').mockImplementation((s, t, x, y) => {
      tried.push([x, y]);
      return ORIGINAL.unitsInSquare(s, t, x, y);
    });
    run(su);
    expect(tried).toEqual([[18, 17], [18, 16], [19, 16], [19, 17], [19, 18], [18, 18], [17, 18], [17, 17], [17, 16], [18, 16], [18, 17]]);
  });

  it("Blode (0): a ring miss sends the centre to (40, 32), the ring square tried again", () => {
    const su = join(0, 0, {}, (st) => {
      // Blode's country: only (40, 32) and (40, 31).
      country(st, 0, 40, 40, 31, 32);
      for (let k = 0; k < 3; k++) unit(st, 90 + k, { owner: 1, slot: k, type: 3, at: capital(0) });
      unit(st, 37, { nation: 0, type: 3 });
    });
    const tried: [number, number][] = [];
    vi.spyOn(mapRoutines, 'unitsInSquare').mockImplementation((s, t, x, y) => {
      tried.push([x, y]);
      return ORIGINAL.unitsInSquare(s, t, x, y);
    });
    run(su);
    // Capital (39, 30) and its 8 neighbours are not Blode's (but (40, 31): SE... (40, 31) is!).
    expect(tried.slice(0, 5)).toEqual([[39, 30], [39, 29], [40, 29], [40, 30], [40, 31]]);
    expect(of(su, 'place')).toEqual([['place', 0, 0, 40, 31]]);
  });

  it('Blode: the ring never gives up, the centre at (40, 32)', () => {
    const su = join(0, 0, {}, (st) => {
      country(st, 0, 40, 40, 31, 31);
      for (let k = 0; k < 3; k++) unit(st, 90 + k, { owner: 1, slot: k, type: 3, at: capital(0) });
      unit(st, 37, { nation: 0, type: 3 });
      // Ring steps 9 to 12 (the bytes past the table): (0, −1) for d 9–12.
      for (let d = 9; d <= 14; d++) {
        st.poke(TU + 687 + d, 1);
        st.poke(TU + 695 + d, 0);
      }
    });
    // Neighbours of (39, 30) include (40, 31) (SE): that passes, so block it with fliers.
    for (let k = 0; k < 3; k++) unit(su.st, 93 + k, { owner: 1, slot: 3 + k, type: 3, at: [40, 31] });
    const tried: [number, number][] = [];
    vi.spyOn(mapRoutines, 'unitsInSquare').mockImplementation((s, t, x, y) => {
      tried.push([x, y]);
      return ORIGINAL.unitsInSquare(s, t, x, y);
    });
    // Unblock (40, 31) once the ring has gone past 7 (by the 30th square tried).
    const orig = mapRoutines.unitsInSquare;
    let n = 0;
    vi.spyOn(mapRoutines, 'unitsInSquare').mockImplementation((s, t, x, y) => {
      n++;
      tried.push([x, y]);
      if (n === 30) for (let k = 0; k < 3; k++) {
        s.poke(entryOf(1, 3 + k), 255);
        s.poke(entryOf(1, 3 + k) + 1, 255);
      }
      return ORIGINAL.unitsInSquare(s, t, x, y);
    });
    void orig;
    run(su);
    expect(of(su, 'place')).toHaveLength(1);
    expect(tried.length).toBeGreaterThan(30);
  });

  it('a nation other than Blode gives up after the ring passes 7; the ring is never reset', () => {
    // The country: (18, 17) and (17, 18), which holds three big units. The ring's step 9 is read
    // from the bytes past the table: x from TU + 696 (−1), y from TU + 704, set to +1: (17, 18).
    const su = join(0, 4, {}, (st) => {
      country(st, 4, 18, 18, 17, 17);
      countryColumn(st, 17, [[27, 18], [4, 1]]);
      for (let k = 0; k < 3; k++) unit(st, 90 + k, { owner: 0, slot: 10 + k, type: 0, at: [17, 18] });
      st.poke(TU + 704, 2);
      for (let k = 0; k < 4; k++) unit(st, 173 + k, { nation: 4, type: 0 });
    });
    const tried: [number, number][] = [];
    vi.spyOn(mapRoutines, 'unitsInSquare').mockImplementation((s, t, x, y) => {
      tried.push([x, y]);
      return ORIGINAL.unitsInSquare(s, t, x, y);
    });
    run(su);
    expect(of(su, 'place').map((p) => [p[3], p[4]])).toEqual([[18, 17], [18, 17]]);
    const around: [number, number][] = [[18, 17], [18, 16], [19, 16], [19, 17], [19, 18], [18, 18], [17, 18], [17, 17], [17, 16]];
    // 175: the centre and its neighbours, then ring 1–8 (no square of the country): not placed.
    // 175: the centre and its neighbours, then ring 9, (17, 18), of the country: the new centre,
    // tried alone (dir stays past 8), refused; ring 10, (16, 17), not of the country: not placed.
    expect(tried.slice(2, 12)).toEqual([...around, [17, 18]]);
    // 176: the search goes on from (tx, ty) as 175 left it, (16, 17), then (17, 18)'s neighbours;
    // ring 11 is not of the country: not placed.
    expect(tried.slice(12)).toEqual([[16, 17], [17, 17], [18, 17], [18, 18], [18, 19], [17, 19], [16, 19], [16, 18], [16, 17]]);
    expect(su.st.peek(arr(7, 175))).toBe(255);
    expect(su.st.peek(arr(7, 176))).toBe(255);
  });

  it('the free slot: the first with x 255; TU + 332 + side raised to it; Whitestone\'s 160 slots', () => {
    const su = join(1, 4, {}, (st) => {
      country(st, 4, 14, 22, 12, 22);
      for (let k = 0; k < 7; k++) unit(st, 100 + k, { owner: 1, slot: k, type: 6, at: [1, 1 + k] });
      unit(st, 173, { nation: 4, type: 6, icon: 9 });
      unit(st, 174, { nation: 4, type: 6, icon: 9 });
    });
    run(su);
    expect(of(su, 'place')).toEqual([['place', 1, 7, 18, 17], ['place', 1, 8, 18, 17]]);
    expect(su.st.peek(TU + 333)).toBe(8);
    expect(su.st.peek(entryOf(1, 7) + 2)).toBe(9 + 64 + 17);
    expect(su.st.peek(SL + 180 + 8)).toBe(174);
    expect(su.st.peek(arr(6, 174))).toBe(19);
  });

  it('TU + 332 + side read for the side placing (not another\'s); with a screen, a slot both 255 marks the square changed', () => {
    const su = join(1, 4, { screen: true }, (st) => {
      country(st, 4, 14, 22, 12, 22);
      for (let k = 0; k < 7; k++) unit(st, 100 + k, { owner: 1, slot: k, type: 6, at: [1, 1 + k] });
      st.poke(TU + 331, 9);
      st.poke(TU + 332, 9);
      st.poke(entryOf(1, 8), 3); // the next slot's entry: not the one read
      unit(st, 173, { nation: 4, type: 6 });
    });
    run(su);
    expect(of(su, 'place')).toEqual([['place', 1, 7, 18, 17]]);
    expect(su.st.peek(TU + 333)).toBe(7);
    expect(su.st.peek(TU + 332)).toBe(9);
    expect(count(su.log, [['map.changedSquare']])).toBe(1);
  });

  it('after each unit placed the search starts again at the centre', () => {
    const su = join(0, 4, {}, (st) => {
      country(st, 4, 14, 22, 12, 22);
      // N of the centre full: two big units there.
      unit(st, 100, { owner: 0, slot: 10, type: 0, at: [18, 16] });
      unit(st, 101, { owner: 0, slot: 11, type: 0, at: [18, 16] });
      unit(st, 173, { nation: 4, type: 0 });
      unit(st, 174, { nation: 4, type: 0 });
      unit(st, 175, { nation: 4, type: 0 });
      unit(st, 176, { nation: 4, type: 6 });
    });
    run(su);
    expect(of(su, 'place').map((p) => [p[3], p[4]])).toEqual([[18, 17], [18, 17], [19, 16], [18, 17]]);
  });

  it('unit 244 is the last unit tried', () => {
    const su = join(0, 4, {}, (st) => {
      country(st, 4, 14, 22, 12, 22);
      unit(st, 244, { nation: 4, type: 6 });
    });
    run(su);
    expect(of(su, 'place')).toEqual([['place', 0, 0, 18, 17]]);
    expect(su.st.peek(SL)).toBe(244);
  });

  it('troops of 256 or more (U1\'s top bit): read, written back and added to the totals byte by byte', () => {
    const su = join(0, 4, {}, (st) => {
      country(st, 4, 14, 22, 12, 22);
      st.poke(TU + 330, 3); // 100%
      unit(st, 173, { nation: 4, type: 6, troops: 255, item: 7, quality: 2 });
      unit(st, 174, { nation: 4, type: 0, troops: 255, item: 7, quality: 2 });
      unit(st, 175, { nation: 4, type: 1, troops: 256, item: 7, quality: 2 });
      unit(st, 176, { nation: 4, type: 6, troops: 300, item: 7, quality: 2 });
      unit(st, 177, { nation: 4, type: 0, troops: 256 }); // U1 128: the top bit alone
      unit(st, 178, { nation: 4, type: 0, troops: 10, item: 7, quality: 8 }); // U1 127: no top bit
    });
    run(su);
    expect([su.st.peek(arr(0, 177)), su.st.peek(arr(1, 177))]).toEqual([0, 128]);
    expect([su.st.peek(arr(0, 178)), su.st.peek(arr(1, 178))]).toEqual([10, 127]);
    // 174 (type 0) and 175 (type 1): scaled at 100%, written back; 173 and 176 (type 6): not scaled.
    expect([su.st.peek(arr(0, 174)), su.st.peek(arr(1, 174))]).toEqual([255, 7 + 30]);
    expect([su.st.peek(arr(0, 175)), su.st.peek(arr(1, 175))]).toEqual([0, 7 + 128 + 30]);
    // The totals: TU + 46 + 2 × side + 4 × type, high byte first.
    expect([su.st.peek(TU + 46), su.st.peek(TU + 47)]).toEqual([2, 9]); // 255 + 256 + 10
    expect([su.st.peek(TU + 50), su.st.peek(TU + 51)]).toEqual([1, 0]);
    expect([su.st.peek(TU + 70), su.st.peek(TU + 71)]).toEqual([2, 299 + 255 - 512 + 1]);
  });

  it('Blode: a ring square not of its country sends the centre to (40, 32), the same square tried again', () => {
    const su = join(0, 0, {}, (st) => {
      countryColumn(st, 41, [[27, 31], [0, 1]]);
      unit(st, 37, { nation: 0, type: 6 });
    });
    const tried: [number, number][] = [];
    vi.spyOn(mapRoutines, 'unitsInSquare').mockImplementation((s, t, x, y) => {
      tried.push([x, y]);
      return ORIGINAL.unitsInSquare(s, t, x, y);
    });
    run(su);
    const [cx, cy] = capital(0);
    // The centre and its neighbours; ring 1 (N of the centre) not Blode's: the centre to (40, 32)
    // and ring 1's square listed; ring 2, NE of (40, 32), Blode's: listed, and taken.
    expect(tried.slice(9)).toEqual([[cx, cy - 1], [41, 31]]);
    expect(of(su, 'place')).toEqual([['place', 0, 0, 41, 31]]);
  });

  it('a slot with x 255 but y set is taken; placeUnit does nothing there, so the next unit takes it too', () => {
    const su = join(1, 4, { screen: true }, (st) => {
      country(st, 4, 14, 22, 12, 22);
      for (let k = 0; k < 7; k++) unit(st, 100 + k, { owner: 1, slot: k, type: 6, at: [1, 1 + k] });
      st.poke(entryOf(1, 3), 255);
      unit(st, 173, { nation: 4, type: 6 });
      unit(st, 174, { nation: 4, type: 6 });
    });
    run(su);
    expect(of(su, 'place')).toEqual([['place', 1, 3, 18, 17], ['place', 1, 3, 18, 17]]);
    expect(su.st.peek(TU + 333)).toBe(5);
    expect(su.st.peek(SL + 180 + 3)).toBe(174);
    expect(range(0, 1).map((k) => su.st.peek(TU + 6 + k))).toEqual([3, 3]);
    expect(su.log.some((c) => c[0] === 'map.changedSquare')).toBe(false);
  });

  it('a full side: slot 0; the icon into the last slot\'s entry; TU+332 unchanged; placeUnit does nothing', () => {
    const su = join(1, 4, { screen: true }, (st) => {
      country(st, 4, 14, 22, 12, 22);
      for (let k = 0; k < 160; k++) {
        st.poke(entryOf(1, k), 1);
        st.poke(entryOf(1, k) + 1, 1);
      }
      st.poke(SL + 180, 99);
      unit(st, 173, { nation: 4, type: 6, icon: 9 });
    });
    run(su);
    expect(of(su, 'place')).toEqual([['place', 1, 0, 18, 17]]);
    expect(su.st.peek(entryOf(1, 159) + 2)).toBe(9 + 64 + 17);
    expect(su.st.peek(TU + 333)).toBe(5);
    expect(su.st.peek(entryOf(1, 0))).toBe(1);
    expect(su.st.peek(SL + 180)).toBe(173);
    expect(su.st.peek(arr(7, 173))).toBe(0);
    expect(su.st.peek(arr(6, 173))).toBe(19);
    expect(has(su.log, [['poke', 8, 18], ['poke', 9, 17], ['poke', 251, 1], ['poke', 235, 0], ['call', 3534]])).toBe(true);
    expect(su.log.some((c) => c[0] === 'map.changedSquare')).toBe(false);
  });

  it('with a screen: the window cleared, the map\'s settings, centred; each unit placed drawn; the alliance pause', () => {
    const su = join(0, 4, { screen: true }, (st) => {
      country(st, 4, 14, 22, 12, 22);
      unit(st, 173, { nation: 4, type: 0 });
      unit(st, 174, { nation: 4, type: 0 });
    });
    run(su);
    expect(has(su.log, [
      ...whole, ...settings, ...centred(18, 17),
      ['placeUnit', 0, 0, 18, 17], ['poke', 8, 18], ['poke', 9, 17], ['poke', 251, 0], ['poke', 235, 0], ['map.changedSquare'], ['call', 3534],
      ['placeUnit', 0, 1, 18, 17], ['poke', 8, 18], ['poke', 9, 17], ['poke', 251, 0], ['poke', 235, 1], ['map.changedSquare'], ['call', 3534],
      ['work', 0, 'alliance'],
    ])).toBe(true);
  });

  it('the alliance pause with no unit placed, and for a war\'s ally too; none headless', () => {
    const su = join(0, 4, { screen: true });
    run(su);
    expect(count(su.log, [['work', 0, 'alliance']])).toBe(1);
  });

  it('a square past maxX: no changedSquare; a slot not free (y set): none', () => {
    const su = join(0, 4, { screen: true }, (st) => {
      country(st, 4, 14, 22, 12, 22);
      st.poke(entryOf(0, 0) + 1, 3);
      unit(st, 173, { nation: 4, type: 0 });
    });
    run(su);
    expect(su.log.some((c) => c[0] === 'map.changedSquare')).toBe(false);
    const su2 = join(0, 4, { screen: true }, (st) => {
      country(st, 4, 14, 22, 12, 22);
      unit(st, 173, { nation: 4, type: 0 });
    });
    su2.ctx.tables.maxX = 17;
    run(su2);
    expect(su2.log.some((c) => c[0] === 'map.changedSquare')).toBe(false);
    const su3 = join(0, 4, { screen: true }, (st) => {
      country(st, 4, 14, 22, 12, 22);
      unit(st, 173, { nation: 4, type: 0 });
    });
    su3.ctx.tables.maxY = 16;
    run(su3);
    expect(su3.log.some((c) => c[0] === 'map.changedSquare')).toBe(false);
    const su4 = join(0, 4, { screen: true }, (st) => {
      country(st, 4, 14, 22, 12, 22);
      unit(st, 173, { nation: 4, type: 0 });
    });
    su4.ctx.tables.maxX = 18;
    su4.ctx.tables.maxY = 17;
    run(su4);
    expect(su4.log.some((c) => c[0] === 'map.changedSquare')).toBe(true);
  });

  it('Silvanesti (18): the centre one column west of the capital', () => {
    const su = join(0, 18, {}, (st) => {
      const [x, y] = capital(18);
      country(st, 18, x - 3, x + 3, y - 3, y + 3);
      unit(st, 97, { nation: 18, type: 0 });
    });
    run(su);
    expect(of(su, 'place')).toEqual([['place', 0, 0, 47, 38]]);
  });

  describe('Part 16: the Maelstrom (10)', () => {
    it('the four squares, each listed then one draw (99 × RND > 25 and empty)', () => {
      const su = join(1, 10, { byKey: { maelstrom: [R(0), exact(25, 99), R(50)] } }, (st) => {
        unit(st, 100, { owner: 0, slot: 0, at: [63, 19] });
        unit(st, 230, { nation: 10, type: 2 });
      });
      run(su);
      expect(su.ev.filter((e) => ['list', 'rndKey', 'rnd'].includes(e[0] as string))).toEqual([
        ['rndKey', 'diplomacy', 8, 0, 'war', 10], ['rnd', exact(99)],
        ['list', 58, 12], ['rndKey', 'diplomacy', 8, 1, 'maelstrom'], ['rnd', R(0)],
        ['list', 63, 19], ['rndKey', 'diplomacy', 8, 1, 'maelstrom'], ['rnd', exact(25, 99)],
        ['list', 55, 22], ['rndKey', 'diplomacy', 8, 1, 'maelstrom'], ['rnd', R(50)],
        ['list', 55, 22],
      ]);
      expect(of(su, 'place')).toEqual([['place', 1, 0, 55, 22]]);
    });

    it('an empty square passes at 99 × RND just above 25; a held square never', () => {
      const su = join(1, 10, { byKey: { maelstrom: [R(99), rep(26 / 99)] } }, (st) => {
        unit(st, 100, { owner: 0, slot: 0, at: [58, 12] });
        unit(st, 230, { nation: 10, type: 2 });
      });
      run(su);
      expect(of(su, 'place')).toEqual([['place', 1, 0, 63, 19]]);
    });

    it('found at once: (58, 12); its units need only room (no country, no terrain)', () => {
      const su = join(0, 10, { byKey: { maelstrom: [R(30)] } }, (st) => {
        terrainAt(st, 58, 12, 20);
        unit(st, 230, { nation: 10, type: 2 });
        unit(st, 231, { nation: 10, type: 0 });
      });
      run(su);
      expect(of(su, 'place').map((p) => [p[3], p[4]])).toEqual([[58, 12], [58, 12]]);
    });

    it('ten rounds failed: (52, 17)', () => {
      const su = join(1, 10, { byKey: { maelstrom: Array(40).fill(R(5)) } }, (st) => unit(st, 230, { nation: 10, type: 2 }));
      run(su);
      expect(of(su, 'list').slice(0, 41)).toEqual([
        ...Array.from({ length: 10 }, () => [['list', 58, 12], ['list', 63, 19], ['list', 55, 22], ['list', 52, 17]]).flat(),
        ['list', 52, 17],
      ]);
      expect(su.ev.filter((e) => e[0] === 'rndKey' && e[4] === 'maelstrom')).toHaveLength(40);
      expect(of(su, 'place')).toEqual([['place', 1, 0, 52, 17]]);
    });

    it('a round stops at the first success', () => {
      const su = join(1, 10, { byKey: { maelstrom: [R(5), R(5), R(5), R(5), R(5), R(90)] } }, (st) => unit(st, 230, { nation: 10, type: 2 }));
      run(su);
      expect(su.ev.filter((e) => e[0] === 'rndKey' && e[4] === 'maelstrom')).toHaveLength(6);
      expect(of(su, 'place')).toEqual([['place', 1, 0, 63, 19]]);
    });

    it('no DEPLOY for the Maelstrom, even for a human side', () => {
      const su = setup({ side: 0, computer: true, keyed: true, byKey: { war: [exact(99)], maelstrom: [R(50)] } }, (st) => {
        setStatus(st, 11, 0);
        diplomatAt(st, 22, 4, 30);
        neutral(st, 10, 100, 10);
        st.poke(RX + 25, 10);
        unit(st, 230, { nation: 10, type: 2 });
      });
      const r = run(su);
      expect(r.waits).toEqual([]);
      expect(of(su, 'place')).toHaveLength(1);
    });
  });
});

// =================================================================================================

describe('Part 18: DEPLOY', () => {
  /** A human Whitestone whose alliance with nation 4 is made, with units. */
  const human = (o: SetupOpts = {}, prep?: (st: StateBlock) => void) =>
    setup({ side: 1, rnd: [R(0)], ...o }, (st) => {
      neutral(st, 4, 50, 40);
      country(st, 4, 14, 22, 12, 22);
      unit(st, 173, { nation: 4, type: 0, ordinal: 3, race: 5 });
      unit(st, 174, { nation: 4, type: 0, race: 30 });
      prep?.(st);
    });

  it('its waits carry the side; MOVE UNIT, the cursor with the unit, space checks; then the next unit', () => {
    const su = human();
    const r = run(su, [...ALLY_YES, SP, KEY_M, SP, SP, SP, RIGHT, SP]);
    expect(json(r.waits).slice(4)).toEqual([
      deployW(0, 1), unitCursorW(18, 17, 1), unitCursorW(18, 18, 1), deployW(0, 1), unitCursorW(18, 17, 1), deployW(0, 1), deployW(1, 1),
    ]);
    expect(r.next).toBe(19); // no neutral nation left
    expect(of(su, 'move')).toEqual([['move', 1, 0, 4]]);
    expect(su.st.peek(entryOf(1, 0) + 1)).toBe(18);
  });

  it('k wraps to the first unit after the last; each unit read from SL + slot + 180 × side', () => {
    const su = human({ screen: true }, (st) => {
      // Past the two units placed, TU + 8 holds slot 7 (a unit at (5, 5)): never reached.
      unit(st, 100, { owner: 1, slot: 7, type: 6, at: [5, 5] });
      st.poke(TU + 8, 7);
    });
    const r = run(su, [...ALLY_YES, SP, SP, SP, SP, SP, SP]);
    const cursors = json(r.waits).filter((w) => (w as { kind: string }).kind === 'cursor');
    expect(cursors).toEqual([unitCursorW(18, 17, 1), unitCursorW(18, 17, 1), unitCursorW(18, 17, 1)]);
    expect(of(su, 'list').slice(-3)).toEqual([['list', 18, 17], ['list', 18, 17], ['list', 18, 17]]);
    // The second unit's name: 174's (ordinal 0, race 30: no race word, type 0).
    expect(has(su.log, [['call', 3549], ['vtab', 22], ['htab', 1], ['normal'], ...nationName(4), ['print', ' '], ...word(20), ['print', ' '], ...word(8)])).toBe(true);
  });

  it('up and down in DEPLOY\'s menu leave the item (the step, 2, is past the last item)', () => {
    const su = human();
    const r = run(su, [...ALLY_YES, DOWN, DOWN]);
    expect(json(r.waits).slice(-3)).toEqual([deployW(0, 1), deployW(0, 1), deployW(0, 1)]);
  });

  it('the check: own country, then the stacking count; each refusal\'s message, the pause, the row from column 1', () => {
    const su = human({ screen: true, delay: 3 }, (st) => {
      terrainAt(st, 17, 18, 20);
      unit(st, 100, { owner: 1, slot: 10, type: 1, at: [19, 17] });
      unit(st, 101, { owner: 1, slot: 11, type: 1, at: [19, 17] });
    });
    // Unit 173 at (18, 17): SW to (17, 18), desert: ILLEGAL TERRAIN; then E twice to (19, 18), then
    // N to (19, 17) with two cavalry: ILLEGAL STACKING; far W out of the country.
    const keys = [...ALLY_YES, SP, 78, SP, KEY_K, KEY_K, KEY_I, SP, KEY_J, KEY_J, KEY_J, KEY_J, KEY_J, KEY_J, SP, 54, 54, 54, 54, 54, SP];
    const r = run(su, keys);
    expect(json(r.waits).slice(-1)).toEqual([deployW(0, 1)]);
    const msg = (text: string): Call[] => [['vtab', 23], ['htab', 1], ['inverse'], ['print', text], ['normal'], pauseOf(3), ...blank(23, 23, 1)];
    expect(has(su.log, msg('ILLEGAL TERRAIN!!'))).toBe(true);
    expect(has(su.log, msg('ILLEGAL STACKING!!'))).toBe(true);
    expect(has(su.log, msg('UNIT MUST DEPLOY IN OWN COUNTRY!!'))).toBe(true);
    expect(has(su.log, [['poke', 8, 18], ['poke', 9, 17], ['call', 3531]])).toBe(true);
    // Only row 23 is blanked: the next call is never row 24's.
    const m = msg('ILLEGAL TERRAIN!!');
    const at = su.log.findIndex((_, k) => JSON.stringify(su.log.slice(k, k + m.length)) === JSON.stringify(m));
    expect(su.log[at + m.length]).not.toEqual(['vtab', 24]);
  });

  it('the menu and the unit with a screen', () => {
    const su = human({ screen: true });
    run(su, [...ALLY_YES, SP]);
    expect(has(su.log, [
      ['call', 3549], ['vtab', 21], ['htab', 1], ...word(1), ['print', ' DEPLOY '], ...nationName(4), ['print', ' UNITS'], ['normal'], ...items(2, 0, deployItem),
      ['call', 3549], ['vtab', 22], ['htab', 1], ['normal'], ...nationName(4), ['print', ' '], ...word(23), ['print', ' '], ...word(35), ['print', ' '], ...word(8),
      ...bottom(0, 4), ...centred(18, 17), ...cursorAt(18, 17),
    ])).toBe(true);
  });

  it('the unit\'s name: no nation for 27, a leader\'s name above 101 but 104, no race from 22', () => {
    const name = (f: UnitFields, leader?: number) => {
      const su = human({ screen: true }, (st) => {
        unit(st, 174, { troops: 0 });
        unit(st, 173, { nation: 4, ...f });
        if (leader !== undefined) st.poke(TU + 384 + 173 - 219, leader);
      });
      run(su, [...ALLY_YES, SP]);
      let i = su.log.length - 1;
      while (i >= 0 && !(su.log[i]![0] === 'call' && su.log[i]![1] === 3549)) i--;
      const end = su.log.findIndex((c, k) => k > i && c[0] === 'vtab' && c[1] === 24);
      return su.log.slice(i + 1, end);
    };
    expect(name({ type: 7 }, 25)).toEqual([['vtab', 22], ['htab', 1], ['normal'], ...nationName(4), ['print', ' '], ...word(102), ['print', ' '], ...word(15)]);
    expect(name({ type: 7 }, 24)).toEqual([['vtab', 22], ['htab', 1], ['normal'], ...nationName(4), ['print', ' '], ...word(15)]);
    expect(name({ type: 7 }, 27)).toEqual([['vtab', 22], ['htab', 1], ['normal'], ...nationName(4), ['print', ' '], ...word(15)]);
    expect(name({ type: 1, ordinal: 12, race: 21 })).toEqual([['vtab', 22], ['htab', 1], ['normal'], ...nationName(4), ['print', ' '], ...word(22), ['print', ' '], ...word(51), ['print', ' '], ...word(9)]);
    // The nation and race read mod 128 mod 32, and mod 32 (a unit of the nation, so never 27).
    expect(name({ type: 1, nation: 4 + 128 + 32, race: 5 + 32 })).toEqual([['vtab', 22], ['htab', 1], ['normal'], ...nationName(4), ['print', ' '], ...word(20), ['print', ' '], ...word(35), ['print', ' '], ...word(9)]);
    expect(name({ type: 1, race: 22 + 32 })).toEqual([['vtab', 22], ['htab', 1], ['normal'], ...nationName(4), ['print', ' '], ...word(20), ['print', ' '], ...word(9)]);
  });

  it('a computer side, or the Maelstrom: no DEPLOY', () => {
    const su = human({ ws: 1 });
    const r = run(su);
    expect(r.waits).toEqual([]);
    const su2 = setup({ side: 1, rnd: [R(0), R(50)] }, (st) => {
      neutral(st, 10, 50, 40);
      unit(st, 230, { nation: 10, type: 2 });
    });
    const r2 = run(su2, ALLY_YES);
    expect(r2.waits.some((w) => w.kind === 'menu' && w.title === 'DEPLOY')).toBe(false);
    expect(r2.next).toBe(19);
  });

  it('DEPLOY reads the joined side\'s flag afresh (UN + 20 + side)', () => {
    // The Highlord (human) declares war; the nation sides with Whitestone, a computer: no DEPLOY.
    const su = setup({ side: 0, ws: 1, byKey: { war: [exact(99)] } }, (st) => {
      neutral(st, 4, 100, 30);
      setStatus(st, 9, 0);
      diplomatAt(st, 18, 4, 30);
    });
    const r = run(su, [...PLAYER_EXIT, RIGHT, RIGHT, RIGHT, RIGHT, RIGHT, SP, RIGHT, SP]);
    expect(su.st.peek(TU + 607 + 4)).toBe(50 + 30);
    expect(r.waits.some((w) => w.kind === 'menu' && w.title === 'DEPLOY')).toBe(false);
    // No neutral nation left: Part 10 ends E.
    expect(json(r.waits).slice(-1)).toEqual([menuW('DECLARE WAR', 1)]);
    expect(r.next).toBe(23);
  });

  it('no unit placed: MOVE UNIT takes the slot in TU + 6 and its unit, k back to 0', () => {
    const su = setup({ side: 1, rnd: [R(0)] }, (st) => {
      neutral(st, 4, 50, 40);
      country(st, 4, 14, 22, 12, 22);
      st.poke(TU + 6, 2);
      unit(st, 50, { owner: 1, slot: 2, type: 0, nation: 4, at: [20, 20] });
    });
    const r = run(su, [...ALLY_YES, SP, SP, SP]);
    expect(json(r.waits).slice(-3)).toEqual([unitCursorW(20, 20, 1), deployW(0, 1), unitCursorW(20, 20, 1)]);
  });

  it('the mountain rule tests the unit\'s own nation', () => {
    const su = setup({ side: 1, rnd: [R(0)] }, (st) => {
      neutral(st, 4, 50, 40);
      country(st, 4, 14, 22, 12, 22);
      terrainAt(st, 20, 20, 3);
      st.poke(TU + 6, 2);
      unit(st, 50, { owner: 1, slot: 2, type: 0, nation: 5, at: [20, 20] });
    });
    const r = run(su, [...ALLY_YES, SP, SP]);
    expect(json(r.waits).slice(-1)).toEqual([deployW(0, 1)]);
  });

  it('an empty slot (x 255): every key refused, space refused', () => {
    const su = setup({ side: 1, rnd: [R(0)] }, (st) => {
      neutral(st, 4, 50, 40);
      st.poke(TU + 6, 7);
    });
    const r = run(su, [...ALLY_YES, SP, KEY_I, KEY_K, SP]);
    expect(json(r.waits).slice(-4)).toEqual([unitCursorW(255, 255, 1), unitCursorW(255, 255, 1), unitCursorW(255, 255, 1), unitCursorW(255, 255, 1)]);
    expect(of(su, 'move')).toEqual([]);
  });

  it('with a screen, a step: the pokes (800 the side, 235 the slot), moveOneSquare, then movedUnit from the old square', () => {
    const su = human({ screen: true });
    run(su, [...ALLY_YES, SP, KEY_K]);
    expect(has(su.log, [
      ['poke', 8, 18], ['poke', 9, 17], ['poke', 235, 0], ['poke', 804, 1], ['poke', 800, 1], ['poke', 799, 2],
      ['moveOneSquare', 1, 0, 2], ['map.movedUnit', 18, 17], ...bottom(0, 4),
    ])).toBe(true);
  });
});
