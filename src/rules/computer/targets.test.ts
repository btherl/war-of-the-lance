// Module B, Parts 15 and 16, checked against docs/rules/objectives.md: a weakly held Whitestone
// capital (strikeWeakCapital), the next target (chooseNextTarget), a key square's holder (findKeySquareHolder), holding or attacking it
// (holdOrAttackKeySquare), and Silvanesti, Solanthus and the Clerist Tower (holdKeySquares).

import { afterEach, describe, expect, it, vi } from 'vitest';
import { force } from './force';
import type { B } from './routines';
import { targets } from './targets';
import { CAPITALS, RX, TU, UN, fakeSearch, place, putUnit, setStatus, setup, writeCapitals } from './fixture';

afterEach(() => {
  vi.restoreAllMocks();
});

/** A B with the capitals written, every nation neutral, the fake search, and no invasion. */
function scene(mover = 0) {
  const calls = fakeSearch();
  const r = setup();
  writeCapitals(r.st);
  for (let n = 0; n < 27; n++) setStatus(r.st, n, 2);
  r.st.poke(UN + 23, 1);
  Object.assign(r.b, { mover, enemy: 1 - mover, invasion: 255, fallback: 255, order: 3, shorten: 55 });
  return { ...r, calls };
}

/** addWizardOrDragon and gatherForce replaced by recorders of the values they read. */
function watchForce() {
  const log: Record<string, number | string>[] = [];
  vi.spyOn(force, 'addWizardOrDragon').mockImplementation((x) => {
    log.push({
      r: 'addWizardOrDragon', key: x.key, nation: x.nation, order: x.order, ox: x.ox, oy: x.oy, wizardsAdded: x.wizardsAdded,
      bandStrength: x.bandStrength, shorten: x.shorten, got: x.got,
    });
    x.wizardsAdded += 1;
  });
  vi.spyOn(force, 'gatherForce').mockImplementation((x) => {
    log.push({
      r: 'gatherForce', key: x.key, nation: x.nation, order: x.order, ox: x.ox, oy: x.oy, near: x.near, foot: x.foot,
      leaders: x.leaders, cut: x.cut, wanted: x.wanted, got: x.got, hold: x.hold, bandStrength: x.bandStrength,
    });
  });
  return log;
}

describe('Part 15: a weakly held Whitestone capital (strikeWeakCapital)', () => {
  it('returns at once when concentrating', () => {
    const { b, st, calls } = scene();
    setStatus(st, 20, 1);
    const log = watchForce();
    Object.assign(b, { concentrate: 1, side: 1, key: 7 });
    targets.strikeWeakCapital(b);
    expect([b.side, b.key]).toEqual([1, 7]);
    expect(calls).toEqual([]);
    expect(log).toEqual([]);
  });

  it('side = mover; with no Whitestone ally, every key is passed over and the loop ends at 25', () => {
    const { b, calls } = scene(1);
    const log = watchForce();
    b.side = 0;
    targets.strikeWeakCapital(b);
    expect([b.side, b.key]).toEqual([1, 25]);
    expect(calls).toEqual([]);
    expect(log).toEqual([]);
  });

  it('passes over the invasion, the Maelstrom, Silvanesti and Solanthus; searches 4 and 3 around a capital', () => {
    const { b, st, calls } = scene();
    for (const n of [10, 16, 18, 19, 20]) setStatus(st, n, 1);
    b.invasion = 16;
    b.sought = 1;
    const log = watchForce();
    targets.strikeWeakCapital(b);
    const [x, y] = CAPITALS[20]!;
    expect(calls.map((c) => [c.originSide, c.targetSide, c.range, c.x, c.y])).toEqual([
      [1, 0, 5, x, y],
      [0, 1, 4, x, y],
    ]);
    // No Whitestone unit within 3 of Tarsis: step 14 at once, with key 30; the loop then ends.
    expect(log.map((l) => [l.r, l.key, l.nation, l.ox, l.oy])).toEqual([['addWizardOrDragon', 30, 20, x, y]]);
    expect(b.key).toBe(31);
    expect([b.px, b.py, b.nation]).toEqual([x, y, 20]);
  });

  it('the keys run from 0: the byte before nation 0 is never read', () => {
    const { b, st, calls } = scene();
    st.poke(TU + 606, 50);
    const log = watchForce();
    targets.strikeWeakCapital(b);
    expect(calls).toEqual([]);
    expect(log).toEqual([]);
  });

  it('step 14: wizardsAdded 0, order as last set, bandStrength as last set; addWizardOrDragon again when the Highlord has the initiative', () => {
    const { b, st } = scene();
    setStatus(st, 20, 1);
    Object.assign(b, { wizardsAdded: 5, bandStrength: 7, order: 3, got: 44 });
    const log = watchForce();
    targets.strikeWeakCapital(b);
    expect(log).toEqual([
      { r: 'addWizardOrDragon', key: 30, nation: 20, order: 3, ox: 25, oy: 43, wizardsAdded: 0, bandStrength: 7, shorten: 55, got: 44 },
    ]);
    const s2 = scene();
    setStatus(s2.st, 20, 1);
    s2.st.poke(UN + 23, 0);
    Object.assign(s2.b, { wizardsAdded: 5 });
    const log2 = watchForce();
    targets.strikeWeakCapital(s2.b);
    expect(log2.map((l) => [l.r, l.key, l.wizardsAdded])).toEqual([['addWizardOrDragon', 30, 0], ['addWizardOrDragon', 30, 1]]);
  });

  it('Caergoth, Gunthar and Northern Ergoth with no Whitestone unit within 3 are passed over', () => {
    const { b, st, calls } = scene();
    for (const n of [1, 3, 14]) setStatus(st, n, 1);
    const log = watchForce();
    targets.strikeWeakCapital(b);
    expect(calls).toHaveLength(6);
    expect(log).toEqual([]);
    expect(b.key).toBe(25);
    expect(b.fallback).toBe(255);
    // And the next nation is still looked at.
    const s2 = scene();
    for (const n of [1, 20]) setStatus(s2.st, n, 1);
    const log2 = watchForce();
    targets.strikeWeakCapital(s2.b);
    expect(s2.calls).toHaveLength(4);
    expect(log2.map((l) => l.nation)).toEqual([20]);
    expect(s2.b.workA).toBe(0);
  });

  it("step 8: the strength of Whitestone's units within 3, read in Whitestone's list; over 90, the next nation", () => {
    const sum = (troops: number[], mover = 0) => {
      const s = scene(mover);
      const [x, y] = CAPITALS[16]!;
      setStatus(s.st, 16, 1);
      setStatus(s.st, 20, 1);
      troops.forEach((t, i) => {
        // Infantry of quality 2: a strength of a quarter of the troops.
        place(s.st, 1, 2 + i, 120 + i, x, y + i, { troops: 4 * t, quality: 2, owner: 1 });
        // A decoy in the Highlord's list at the same slot, far away.
        place(s.st, 0, 2 + i, 20 + i, 5, 5 + i, { troops: 200, utype: 6 });
      });
      // bandStrength is set afresh before the sum.
      s.b.bandStrength = 50;
      const log = watchForce();
      targets.strikeWeakCapital(s.b);
      return { log, b: s.b };
    };
    // 90: weak enough. No Highlord unit within 4: the loop ends, nothing sent.
    const a = sum([50, 40]);
    expect(a.log).toEqual([]);
    expect([a.b.bandStrength, a.b.key, a.b.fallback, a.b.nearestOrCount]).toEqual([90, 31, 16, 2]);
    expect([a.b.slot, a.b.unit]).toEqual([3, 121]);
    // 91: strong enough; on to Tarsis, with no Whitestone unit near: step 14 for Tarsis.
    const c = sum([50, 41]);
    expect(c.log.map((l) => [l.r, l.nation, l.bandStrength])).toEqual([['addWizardOrDragon', 20, 91]]);
    expect(c.b.fallback).toBe(255);
    // The same for Whitestone moving.
    expect(sum([50, 40], 1).b.bandStrength).toBe(90);
    expect(sum([30], 1).b.nearestOrCount).toBe(1);
  });

  it('the fallback: keys 1–4, 8, 11–17 and 20, not 0, 5, 6, 7, 9 or 21–24', () => {
    const got: number[] = [];
    for (let key = 0; key <= 24; key++) {
      if (key === 10 || key === 18 || key === 19) continue;
      const s = scene();
      setStatus(s.st, key, 1);
      const [x, y] = CAPITALS[key]!;
      place(s.st, 1, 0, 120, x, y, { troops: 10, utype: 6, owner: 1 });
      watchForce();
      targets.strikeWeakCapital(s.b);
      expect(s.b.key).toBe(31);
      if (s.b.fallback !== 255) got.push(s.b.fallback);
    }
    expect(got).toEqual([1, 2, 3, 4, 8, 11, 12, 13, 14, 15, 16, 17, 20]);
  });

  it('a Highlord unit within 4: the gathering (gatherForce) with cut 4, then addWizardOrDragon with order 1', () => {
    const { b, st, calls } = scene();
    setStatus(st, 16, 1);
    const [x, y] = CAPITALS[16]!;
    place(st, 1, 0, 120, x + 3, y, { troops: 60, utype: 6, owner: 1 });
    place(st, 0, 4, 20, x - 4, y, { troops: 10, utype: 6 });
    Object.assign(b, { got: 123, hold: 1, near: 9, foot: 3, leaders: 2, cut: 0, wanted: 5, order: 3 });
    const log = watchForce();
    targets.strikeWeakCapital(b);
    expect(calls).toHaveLength(2);
    expect(log).toEqual([
      { r: 'gatherForce', key: 16, nation: 16, order: 1, ox: x, oy: y, near: 0, foot: 0, leaders: 6, cut: 4, wanted: 300,
        got: 123, hold: 1, bandStrength: 60 },
      { r: 'addWizardOrDragon', key: 30, nation: 16, order: 1, ox: x, oy: y, wizardsAdded: 0, bandStrength: 60, shorten: 55, got: 123 },
    ]);
    expect([b.cut, b.key, b.unitsHere, b.fallback]).toEqual([0, 31, 1, 16]);
  });

  it('a Highlord unit 5 away is not within 4 (the search asked for 4)', () => {
    const { b, st, calls } = scene();
    setStatus(st, 16, 1);
    const [x, y] = CAPITALS[16]!;
    place(st, 1, 0, 120, x, y, { troops: 60, utype: 6, owner: 1 });
    place(st, 0, 4, 20, x - 5, y, { troops: 10, utype: 6 });
    const log = watchForce();
    targets.strikeWeakCapital(b);
    expect(calls[0]!.range).toBe(5);
    expect(log).toEqual([]);
    expect(b.unitsHere).toBe(0);
  });
});

describe('Part 16: the next target (chooseNextTarget)', () => {
  const list = (b: B, nations: number[]) => {
    for (let i = 0; i < 25; i++) b.st.poke(RX + 25 + i, nations[i] ?? 255);
  };

  it('none left: next and nextX 255, nextY and nation untouched', () => {
    const { b } = scene();
    list(b, []);
    Object.assign(b, { nextY: 99, nation: 4, next: 3, nextX: 3, listPlace: 0 });
    targets.chooseNextTarget(b);
    expect([b.next, b.nextX, b.nextY, b.nation, b.listPlace, b.unitNation]).toEqual([255, 255, 99, 4, 0, 255]);
  });

  it('walks past the allies and the conquered (statuses 0, 3, 4) from listPlace; a neutral is next', () => {
    const { b, st } = scene();
    list(b, [9, 3, 4, 6, 7, 2]);
    setStatus(st, 3, 0);
    setStatus(st, 4, 3);
    setStatus(st, 6, 4);
    setStatus(st, 7, 2);
    b.listPlace = 1;
    targets.chooseNextTarget(b);
    expect([b.next, b.nation, b.nextX, b.nextY, b.listPlace]).toEqual([7, 7, 44, 26, 4]);
  });

  it("a Whitestone ally is next too", () => {
    const { b, st } = scene();
    list(b, [3]);
    setStatus(st, 3, 1);
    targets.chooseNextTarget(b);
    expect([b.next, b.nextX, b.nextY, b.listPlace]).toEqual([3, 4, 24, 0]);
  });

  it('every nation after listPlace taken: next stays 255, at the list end', () => {
    const { b, st } = scene();
    list(b, [3, 4]);
    setStatus(st, 3, 0);
    setStatus(st, 4, 4);
    targets.chooseNextTarget(b);
    expect([b.next, b.nextX, b.listPlace]).toEqual([255, 255, 2]);
  });

  it('a nation of 25 or more is not taken', () => {
    const { b, st } = scene();
    list(b, [25]);
    setStatus(st, 25, 2);
    b.nation = 4;
    targets.chooseNextTarget(b);
    expect([b.next, b.nextX, b.nation, b.listPlace]).toEqual([255, 255, 4, 0]);
    list(b, [24]);
    setStatus(st, 24, 2);
    targets.chooseNextTarget(b);
    expect([b.next, b.nation]).toEqual([24, 24]);
  });
});

describe("Part 16: a key square's holder (findKeySquareHolder)", () => {
  it('empty: 0; the side first: 1; the enemy first: 2', () => {
    const { b, st } = scene();
    Object.assign(b, { side: 0, qx: 30, qy: 30, got: 50, workB: 9 });
    targets.findKeySquareHolder(b);
    expect([b.got, b.ox, b.oy, b.workB, b.unitsHere]).toEqual([0, 30, 30, 0, 0]);
    place(st, 1, 3, 120, 30, 30, { owner: 1 });
    targets.findKeySquareHolder(b);
    expect([b.workB, b.unitsHere]).toEqual([2, 1]);
    b.side = 1;
    targets.findKeySquareHolder(b);
    expect(b.workB).toBe(1);
    place(st, 0, 3, 20, 30, 30, {});
    targets.findKeySquareHolder(b);
    expect([b.workB, b.unitsHere]).toEqual([2, 2]);
    b.side = 0;
    targets.findKeySquareHolder(b);
    expect(b.workB).toBe(1);
  });
});

describe('Part 16: hold or attack a key square (holdOrAttackKeySquare)', () => {
  it('held (workB below 2): hold 1, wanted 90, order 1, no addWizardOrDragon; then key 27, near 6, gatherForce', () => {
    for (const v of [0, 1]) {
      const { b } = scene();
      Object.assign(b, { workB: v, tries: 5, key: 18, near: 0, hold: 0, unitsHere: 3 });
      const log = watchForce();
      targets.holdOrAttackKeySquare(b);
      expect(log.map((l) => [l.r, l.key, l.order, l.wanted, l.hold, l.near])).toEqual([['gatherForce', 27, 1, 90, 1, 6]]);
      expect(b.tries).toBe(0);
    }
  });

  it('attacked: hold 0, wanted 500 + 75 per unit, order 3; addWizardOrDragon seven times (keyHeld below 2) or twice', () => {
    const run = (keyHeld: number) => {
      const { b } = scene();
      Object.assign(b, { workB: 2, unitsHere: 3, keyHeld, key: 18, hold: 1, tries: 9 });
      const log = watchForce();
      targets.holdOrAttackKeySquare(b);
      return { log, b };
    };
    const a = run(1);
    expect(a.log.filter((l) => l.r === 'addWizardOrDragon').map((l) => [l.key, l.order])).toEqual(Array(7).fill([18, 3]));
    expect(a.log.at(-1)).toMatchObject({ r: 'gatherForce', key: 27, order: 3, wanted: 725, hold: 0, near: 6 });
    expect(a.b.tries).toBe(8);
    const c = run(2);
    expect(c.log.filter((l) => l.r === 'addWizardOrDragon')).toHaveLength(2);
    expect(c.b.tries).toBe(3);
  });
});

describe('Part 16: Silvanesti, Solanthus and the Clerist Tower (holdKeySquares)', () => {
  /** holdOrAttackKeySquare replaced by a recorder; it sets key to 27 as the real one does. */
  const watch = () => {
    const log: number[][] = [];
    vi.spyOn(targets, 'holdOrAttackKeySquare').mockImplementation((x) => {
      log.push([x.ox, x.oy, x.workB, x.keyHeld, x.key, x.nation]);
      x.key = 27;
    });
    return log;
  };

  it("Silvanesti, allied to Whitestone and invaded: its capital's holder, then three squares", () => {
    const { b, st } = scene();
    setStatus(st, 18, 1);
    b.invasion = 18;
    place(st, 1, 1, 121, 48, 38, { owner: 1 });
    place(st, 1, 2, 122, 49, 41, { owner: 1 });
    place(st, 1, 3, 123, 43, 37, { owner: 1 });
    place(st, 0, 4, 24, 47, 41, {});
    const log = watch();
    targets.holdKeySquares(b);
    expect(log).toEqual([
      [49, 41, 2, 2, 18, 18],
      [43, 37, 0, 2, 27, 18],
      [47, 41, 1, 2, 27, 18],
    ]);
  });

  it('Silvanesti with its capital held by the Highlord: the enemy squares are attacked', () => {
    const { b, st } = scene();
    setStatus(st, 18, 1);
    b.invasion = 18;
    place(st, 0, 1, 21, 48, 38, {});
    place(st, 1, 3, 123, 43, 37, { owner: 1 });
    const log = watch();
    targets.holdKeySquares(b);
    expect(log.map((l) => [l[0], l[2], l[3]])).toEqual([[49, 0, 1], [43, 2, 1], [47, 0, 1]]);
  });

  it('Silvanesti not invaded, or not allied to Whitestone: nothing there', () => {
    for (const [status, invasion] of [[1, 16], [2, 18]] as const) {
      const { b, st } = scene();
      setStatus(st, 18, status);
      b.invasion = invasion;
      const log = watch();
      targets.holdKeySquares(b);
      expect(log).toEqual([]);
      expect(b.key).toBe(19);
    }
  });

  it('Solanthus: only when RX+52+19 is not 0; (25, 21) unless Whitestone holds it and the capital', () => {
    const run = (flagByte: number, capital: number, square: number) => {
      const { b, st } = scene();
      st.poke(RX + 52 + 19, flagByte);
      if (capital) place(st, capital - 1, 1, 21 + 100 * (capital - 1), 27, 20, { owner: capital - 1 });
      if (square) place(st, square - 1, 2, 22 + 100 * (square - 1), 25, 21, { owner: square - 1 });
      Object.assign(b, { hold: 1, nation: 4 });
      const log = watch();
      targets.holdKeySquares(b);
      return { log, b };
    };
    const none = run(0, 2, 0);
    expect(none.log).toEqual([]);
    expect([none.b.hold, none.b.key, none.b.unitNation, none.b.workA, none.b.nation]).toEqual([0, 19, 19, 0, 4]);
    expect(run(2, 2, 0).log).toEqual([[25, 21, 0, 2, 19, 19]]);
    expect(run(2, 2, 2).log).toEqual([]);
    expect(run(2, 1, 2).log).toEqual([[25, 21, 2, 1, 19, 19]]);
    expect(run(2, 0, 1).log).toEqual([[25, 21, 1, 0, 19, 19]]);
    expect(run(2, 2, 1).log).toEqual([[25, 21, 1, 2, 19, 19]]);
  });

  it('the Clerist Tower: a Highlord unit within 5 and unit 200 Whitestone\'s', () => {
    const run = (x: number, owner: number) => {
      const { b, st, calls } = scene();
      place(st, 0, 1, 21, x, 15, {});
      putUnit(st, 200, { owner });
      Object.assign(b, { nation: 4, keyHeld: 9, sought: 1 });
      const log = watch();
      targets.holdKeySquares(b);
      return { log, b, calls };
    };
    const a = run(30, 1);
    expect(a.calls.map((c) => [c.originSide, c.targetSide, c.range, c.x, c.y])).toEqual([[1, 0, 6, 25, 15]]);
    expect(a.log).toEqual([[25, 15, 0, 0, 19, 4]]);
    expect(a.b.unit).toBe(200);
    const b2 = run(31, 1);
    expect(b2.log).toEqual([]);
    expect(b2.b.keyHeld).toBe(9);
    const c = run(30, 0);
    expect(c.log).toEqual([]);
    expect(c.b.keyHeld).toBe(9);
    expect(c.b.unit).toBe(200);
  });

  it("the Tower's nation: 19 after Solanthus's branch, 18 after Silvanesti's alone", () => {
    const { b, st } = scene();
    setStatus(st, 18, 1);
    b.invasion = 18;
    st.poke(RX + 52 + 19, 2);
    place(st, 0, 1, 21, 28, 15, {});
    putUnit(st, 200, { owner: 1 });
    const log = watch();
    targets.holdKeySquares(b);
    expect(log.map((l) => [l[0], l[1], l[5]])).toEqual([[49, 41, 18], [43, 37, 18], [47, 41, 18], [25, 21, 19], [25, 15, 19]]);
    const s = scene();
    setStatus(s.st, 18, 1);
    s.b.invasion = 18;
    place(s.st, 0, 1, 21, 28, 15, {});
    putUnit(s.st, 200, { owner: 1 });
    const log2 = watch();
    targets.holdKeySquares(s.b);
    expect(log2.at(-1)).toEqual([25, 15, 0, 0, 19, 18]);
  });
});
