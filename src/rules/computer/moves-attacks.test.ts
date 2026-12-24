// Module C's Part 18, checked against docs/rules/computer-moves.md: the attacks. workOutAttackStrength (a unit's
// strength: the types' multipliers, quality and fatigue, the multiplier passedValue, the FAC's case), chooseAttacks
// (the orders cleared, the two passes over Whitestone's slots), judgeStack (a stack skipped, dealt with or
// out of every zone of control, the passes by the fortified flag, the defenders, the two searches and
// their cap of 25, the decision at each sum's edge with the FAC's products, the dragons-only rule, the
// stack at (26, 20), no attacker joining, and the marks), and considerAttacker (each refusal, the draw and its
// key, a unit already sent, the strengths summed by type and the river and stream factors).

import { afterEach, describe, expect, it, vi } from 'vitest';
import { fac } from '../../engine/applesoft/fac';
import { UN } from '../../engine/state/block';
import { searchGives } from './fixture';
import { attacks } from './moves-attacks';
import {
  SL, TU, U, ap, changes, cSetup, drawFor, drawsGive, noCountries, placeOn, putMover, setTerrain, setTile, type MoveUnitFields,
} from './moves-fixture';

afterEach(() => {
  vi.restoreAllMocks();
});

type Setup = ReturnType<typeof cSetup>;

function mk(): Setup {
  const r = cSetup();
  noCountries(r.st);
  return r;
}

/** workOutAttackStrength for a unit with these fields and multiplier passedValue. */
function strength(f: MoveUnitFields, passedValue = 0): number {
  const r = mk();
  putMover(r.st, 30, f);
  Object.assign(r.c, { unit: 30, passedValue: passedValue });
  attacks.workOutAttackStrength(r.c);
  return r.c.str;
}

describe("workOutAttackStrength: a unit's strength", () => {
  it('troops × (100 + 5 × quality − fatigue) / 100 × (1 + passedValue), INT of a tenth', () => {
    expect(strength({ troops: 100 })).toBe(10);
    expect(strength({ troops: 100 }, 1)).toBe(20);
    expect(strength({ troops: 80, quality: 8, fatigue: 15 })).toBe(10);
    expect(strength({ troops: 300 })).toBe(30);
    expect(strength({ troops: 7, quality: 1 })).toBe(0);
    expect(strength({ troops: 99 })).toBe(9);
    expect(strength({ troops: 120, fatigue: 25 })).toBe(9);
  });

  it('× 100 for a wizard (9) or a dragon (5), × 5 for a leader (7)', () => {
    expect(strength({ troops: 3, utype: 9 })).toBe(30);
    expect(strength({ troops: 2, utype: 5 })).toBe(20);
    expect(strength({ troops: 4, utype: 7 })).toBe(2);
    for (const t of [0, 1, 2, 3, 4, 6, 8]) expect(strength({ troops: 40, utype: t })).toBe(4);
  });

  it("the FAC's case: troops 375 of quality 6 and fatigue 2 give 47, not 48", () => {
    expect(strength({ troops: 375, quality: 6, fatigue: 2 })).toBe(47);
    expect(strength({ troops: 375, quality: 6, fatigue: 2 }, 1)).toBe(fac(10).divInto(fac(2).mul(fac(100).divInto(128).mul(375).st()).st()).int().st());
  });

  it('the values it sets: str, tempA the factor, and readTroops and readFatigue\'s', () => {
    const r = mk();
    putMover(r.st, 30, { troops: 50, quality: 3, fatigue: 12, ordinal: 4, utype: 7, item: 2 });
    Object.assign(r.c, { unit: 30, passedValue: 0 });
    attacks.workOutAttackStrength(r.c);
    expect([r.c.tempA, r.c.quality, r.c.fatigue, r.c.ordinal, r.c.utype, r.c.item]).toEqual([103, 3, 12, 4, 7, 2]);
    expect(r.c.str).toBe(fac(10).divInto(fac(100).divInto(103).mul(250).st()).int().st());
  });
});

describe('chooseAttacks: the orders cleared and the two passes', () => {
  it("every Highlord unit's U8 0 and U9 63, every Whitestone unit's U8 0, up to each last slot", () => {
    const r = mk();
    const st = r.st;
    putMover(st, 10, { u8: 5, u9: 6 });
    putMover(st, 11, { u8: 5, u9: 6 });
    putMover(st, 12, { u8: 5, u9: 6 });
    st.poke(SL + 0, 10);
    st.poke(SL + 2, 11);
    st.poke(SL + 3, 12);
    st.poke(TU + 332, 2);
    putMover(st, 100, { u8: 1, u9: 6 });
    putMover(st, 101, { u8: 1, u9: 6 });
    st.poke(SL + 181, 100);
    st.poke(SL + 182, 101);
    st.poke(TU + 333, 1);
    const seen: number[][] = [];
    vi.spyOn(attacks, 'judgeStack').mockImplementation((cc) => {
      seen.push([cc.loopCounter, cc.stackIndex]);
    });
    const snap = st.bytes.slice();
    attacks.chooseAttacks(r.c);
    expect(changes(st, snap)).toEqual([[U(8) + 10, 0], [U(8) + 11, 0], [U(8) + 100, 0], [U(9) + 10, 63], [U(9) + 11, 63]]);
    expect(seen).toEqual([[0, 0], [0, 1], [1, 0], [1, 1]]);
    expect([r.c.loopCounter, r.c.stackIndex]).toEqual([2, 2]);
  });

  it('with no units: each loop runs once, for slot 0', () => {
    const r = mk();
    const seen: number[][] = [];
    vi.spyOn(attacks, 'judgeStack').mockImplementation((cc) => {
      seen.push([cc.loopCounter, cc.stackIndex]);
    });
    const snap = r.st.bytes.slice();
    attacks.chooseAttacks(r.c);
    expect(changes(r.st, snap)).toEqual([]);
    expect(seen).toEqual([[0, 0], [1, 0]]);
  });
});

/** Whitestone's stack in slots 2 and 3 (units 100, 101) at (20, 20), on terrain t. */
function stack(r: Setup, t = 1, def: MoveUnitFields[] = [{ troops: 90 }, { troops: 0 }]) {
  setTile(r.st, 20, 20, 40);
  setTerrain(r.st, 40, t);
  def.forEach((f, i) => placeOn(r.st, 1, 2 + i, 100 + i, 20, 20, f));
}

/** Highlord units in slots 0 on at (21, 20), from unit 10, with these fields. */
function attackers(r: Setup, list: MoveUnitFields[], at: [number, number] = [21, 20]) {
  list.forEach((f, i) => placeOn(r.st, 0, i, 10 + i, at[0], at[1], f));
}

/** judgeStack for Whitestone's slot 2 in pass `pass` at `level`. */
function runJudgeStack(r: Setup, pass: number, level = 0) {
  Object.assign(r.c, { stackIndex: 2, loopCounter: pass, level, side: 0 });
  attacks.judgeStack(r.c);
  return r.c;
}

describe('judgeStack, steps 1 to 4: which stacks', () => {
  it('step 1: no unit in the slot, a stack already dealt with, or a slot off the map: nothing but side 1', () => {
    for (const prepare of [
      (r: Setup) => r.st.poke(SL + 182, 255),
      (r: Setup) => r.st.poke(U(8) + 100, 1),
      (r: Setup) => r.st.poke(0xe7b8 + 4 * 182, 255),
    ]) {
      const r = mk();
      stack(r);
      attackers(r, [{ troops: 300 }]);
      prepare(r);
      const log = drawsGive(r.ctx, 0.1);
      const snap = r.st.bytes.slice();
      const c = runJudgeStack(r, 1);
      expect(changes(r.st, snap)).toEqual([]);
      expect([c.side, c.slot]).toEqual([1, 2]);
      expect(log).toEqual([]);
    }
  });

  it('step 2, then 9 outside every zone of control: the stack listed into TU+222 on, each unit marked dealt with', () => {
    const r = mk();
    stack(r);
    attackers(r, [{ troops: 300 }], [30, 30]);
    const log = drawsGive(r.ctx, 0.1);
    const snap = r.st.bytes.slice();
    const c = runJudgeStack(r, 1);
    expect(changes(r.st, snap)).toEqual([[U(8) + 100, 1], [U(8) + 101, 1], [UN, 2], [UN + 1, 3], [TU + 222, 100], [TU + 223, 101]]);
    expect([c.lastDir, c.zocHere, c.slot, c.side, c.attackIndex]).toEqual([2, 0, 3, 1, 2]);
    expect(log).toEqual([]);
  });

  it('step 4: pass 0 takes the fortified stacks (port city, tower, dwarven fort, fortress, fortified city), pass 1 the others', () => {
    const fortified: number[] = [];
    for (let t = 0; t <= 22; t++) {
      const r = mk();
      stack(r, t);
      attackers(r, [{ troops: 300 }]);
      searchGives([]);
      const c = runJudgeStack(r, 1);
      if (r.st.peek(U(8) + 100) === 0) fortified.push(t);
      expect(c.fromTerrain).toBe(c.passedValue);
      expect([c.stackX, c.stackY]).toEqual([20, 20]);
      const r0 = mk();
      stack(r0, t);
      attackers(r0, [{ troops: 300 }]);
      searchGives([]);
      runJudgeStack(r0, 0);
      expect(r0.st.peek(U(8) + 100)).toBe(fortified.includes(t) ? 1 : 0);
    }
    expect(fortified).toEqual([9, 14, 15, 16, 18]);
  });
});

describe('judgeStack, steps 5 to 9: the defenders, the attackers and the decision', () => {
  it('step 5: defenceStrength is 1 + the defenders\' strengths, doubled on a fortified square', () => {
    const r = mk();
    stack(r, 1, [{ troops: 90 }, { troops: 3, utype: 9 }]);
    attackers(r, [{ troops: 300 }]);
    searchGives([]);
    expect(runJudgeStack(r, 1).defenceStrength).toBe(1 + 9 + 30);
    const r2 = mk();
    stack(r2, 9, [{ troops: 90 }, { troops: 3, utype: 9 }]);
    attackers(r2, [{ troops: 300 }]);
    searchGives([]);
    expect(runJudgeStack(r2, 0).defenceStrength).toBe(1 + 18 + 60);
  });

  it('step 6: the search for the Highlord\'s units from the last slot listed, twice; the second\'s hits are used', () => {
    const r = mk();
    stack(r);
    attackers(r, [{ troops: 300 }, { troops: 300 }]);
    const calls = searchGives([{ slot: 0, distance: 1 }], [{ slot: 0, distance: 1 }, { slot: 1, distance: 1 }]);
    const log = drawsGive(r.ctx, 0.1);
    const c = runJudgeStack(r, 1);
    expect(calls.map((p) => [p.originSlot, p.originSide, p.targetSide, p.x, p.y, p.budget, p.range])).toEqual([
      [3, 1, 0, 20, 20, 4, 2], [3, 1, 0, 20, 20, 4, 2],
    ]);
    expect(log.filter((e) => e[0] === 'key').map((e) => e[3])).toEqual([10, 11]);
    expect([c.attackersFound, c.attackersTaken, c.side, c.searchReach]).toEqual([2, 2, 0, 1]);
  });

  it('step 6: none found goes to step 9; more than 25 found, the first 25 looked at', () => {
    const r = mk();
    stack(r);
    attackers(r, [{ troops: 300 }]);
    searchGives([{ slot: 0, distance: 1 }], []);
    const log = drawsGive(r.ctx, 0.1);
    const c = runJudgeStack(r, 1);
    expect(log).toEqual([]);
    expect([c.attackersFound, r.st.peek(U(8) + 100), r.st.peek(U(8) + 10)]).toEqual([0, 1, 0]);

    const r2 = mk();
    stack(r2);
    attackers(r2, Array.from({ length: 30 }, () => ({ troops: 10 })));
    searchGives(Array.from({ length: 30 }, (_, i) => ({ slot: i, distance: 1 })));
    const log2 = drawsGive(r2.ctx, 0.1);
    runJudgeStack(r2, 1);
    expect(log2.filter((e) => e[0] === 'rnd').length).toBe(25);
  });

  /** The decision for a stack of defenders against attackers, both on open ground unless said. */
  const decide = (o: { t?: number; def: MoveUnitFields[]; att: MoveUnitFields[]; pass: number; level: number; at?: [number, number] }) => {
    const r = mk();
    if (o.at) {
      setTile(r.st, o.at[0], o.at[1], 40);
      setTerrain(r.st, 40, o.t ?? 1);
      o.def.forEach((f, i) => placeOn(r.st, 1, 2 + i, 100 + i, o.at![0], o.at![1], f));
    } else stack(r, o.t ?? 1, o.def);
    attackers(r, o.att, o.at ? [o.at[0] + 1, o.at[1]] : [21, 20]);
    searchGives(o.att.map((_, i) => ({ slot: i, distance: 1 })));
    drawsGive(r.ctx, 0.1);
    const c = runJudgeStack(r, o.pass, o.level);
    const sq = o.at ?? [20, 20];
    return { c, attacked: r.st.peek(U(8) + 10) === sq[0] && r.st.peek(U(9) + 10) === sq[1], r };
  };

  it('level 0 on open ground: attack unless the attackers are below 2 × the defenders (both counted from 1)', () => {
    // Defenders 9: defenceStrength 10, threshold 20. Attackers 19: attackStrength 20, attack; 18: 19, none.
    expect(decide({ def: [{ troops: 90 }], att: [{ troops: 190 }], pass: 1, level: 0 }).attacked).toBe(true);
    expect(decide({ def: [{ troops: 90 }], att: [{ troops: 180 }], pass: 1, level: 0 }).attacked).toBe(false);
  });

  it('level 2: × 0.6, stored as the FAC gives it (exactly 6 for defenders of 9)', () => {
    expect(fac(10).divInto(6).mul(10).st()).toBe(6);
    expect(decide({ def: [{ troops: 90 }], att: [{ troops: 50, utype: 3 }], pass: 1, level: 2 }).attacked).toBe(true);
    expect(decide({ def: [{ troops: 90 }], att: [{ troops: 40, utype: 3 }], pass: 1, level: 2 }).attacked).toBe(false);
  });

  it('level 1: × 1.3, as the FAC gives it', () => {
    const product = fac(10).divInto(13).mul(10).st();
    for (const troops of [110, 120, 130]) {
      const attackStrength = 1 + troops / 10;
      expect(decide({ def: [{ troops: 90 }], att: [{ troops }], pass: 1, level: 1 }).attacked).toBe(!(attackStrength < product));
    }
  });

  it('fortified: × 0.5, 0.4 or 0.3 of the doubled strength', () => {
    // Defenders 9, doubled 18: defenceStrength 19. Level 0: 9.5; level 1: 7.6; level 2: 5.7 (as stored).
    const cases = [[0, 90, true], [0, 80, false], [1, 70, true], [1, 60, false], [2, 50, true], [2, 40, false]] as const;
    // Griffons (type 3), so that a strength below 6 still joins.
    const got = cases.map(([level, att]) => {
      const d = decide({ t: 9, def: [{ troops: 90 }], att: [{ troops: att, utype: 3 }], pass: 0, level });
      return [level, att, d.attacked, d.c.defenceStrength, d.c.attackStrength, d.c.workA];
    });
    expect(got).toEqual(cases.map(([l, a, w]) => [l, a, w, 19, 1 + a / 10, 5 - l]));
  });

  it('pass 1: dragons with no foot units never attack; foot units with them may', () => {
    expect(decide({ def: [{ troops: 1 }], att: [{ troops: 9, utype: 5 }], pass: 1, level: 0 }).attacked).toBe(false);
    expect(decide({ def: [{ troops: 1 }], att: [{ troops: 9, utype: 5 }, { troops: 100 }], pass: 1, level: 0 }).attacked).toBe(true);
    expect(decide({ t: 9, def: [{ troops: 1 }], att: [{ troops: 9, utype: 5 }], pass: 0, level: 0 }).attacked).toBe(true);
  });

  it('pass 1, within 2 of (26, 20), with attackers above 50: always an attack', () => {
    const strong = [{ troops: 10, utype: 9 }];
    expect(decide({ def: strong, att: [{ troops: 500 }], pass: 1, level: 0, at: [26, 20] }).attacked).toBe(true);
    expect(decide({ def: strong, att: [{ troops: 490 }], pass: 1, level: 0, at: [26, 20] }).attacked).toBe(false);
    expect(decide({ def: strong, att: [{ troops: 500 }], pass: 1, level: 0, at: [28, 22] }).attacked).toBe(true);
    expect(decide({ def: strong, att: [{ troops: 500 }], pass: 1, level: 0, at: [24, 18] }).attacked).toBe(true);
    expect(decide({ def: strong, att: [{ troops: 500 }], pass: 1, level: 0, at: [29, 20] }).attacked).toBe(false);
    expect(decide({ def: strong, att: [{ troops: 500 }], pass: 1, level: 0, at: [26, 23] }).attacked).toBe(false);
    expect(decide({ def: strong, att: [{ troops: 500 }], pass: 1, level: 0, at: [23, 20] }).attacked).toBe(false);
  });

  it('the attack: each attacker taken gets the stack\'s square; then every defender is marked', () => {
    const { c, r } = decide({ def: [{ troops: 90 }, { troops: 10 }], att: [{ troops: 300 }, { troops: 300 }], pass: 1, level: 0 });
    expect([r.st.peek(U(8) + 11), r.st.peek(U(9) + 11), r.st.peek(TU + 6), r.st.peek(TU + 7)]).toEqual([20, 20, 10, 11]);
    expect([r.st.peek(U(8) + 100), r.st.peek(U(8) + 101), c.attackersFound, c.attackIndex]).toEqual([1, 1, 2, 2]);
  });

  it('no attacker joining: attackStrength 1; it still attacks when defenceStrength × the factor is 1 or less, with the unit in TU+6 as left', () => {
    const run = (troops: number, t: number, level: number) => {
      const r = mk();
      stack(r, t, [{ troops }]);
      attackers(r, [{ troops: 300, utype: 2 }]);
      putMover(r.st, 12, {});
      r.st.poke(TU + 6, 12);
      searchGives([{ slot: 0, distance: 1 }]);
      const log = drawsGive(r.ctx, 0.1);
      runJudgeStack(r, t === 9 ? 0 : 1, level);
      expect(log).toEqual([]);
      return [r.st.peek(U(8) + 12), r.st.peek(U(9) + 12)];
    };
    // Defenders of strength 0: defenceStrength 1; × 0.6 at level 2 on open ground.
    expect(run(5, 1, 2)).toEqual([20, 20]);
    expect(run(5, 1, 1)).toEqual([0, 0]);
    // Fortified, defenders 0: defenceStrength 1, × 0.5.
    expect(run(5, 9, 0)).toEqual([20, 20]);
  });
});

describe('considerAttacker: one Highlord unit near the stack', () => {
  /** The Highlord unit 10 in slot 0 at (21, 20), found first by the search. */
  const one = (f: MoveUnitFields, prepare?: (r: Setup) => void) => {
    const r = mk();
    placeOn(r.st, 0, 0, 10, 21, 20, f);
    prepare?.(r);
    r.c.pages.search([{ slot: 0, distance: 1 }]);
    Object.assign(r.c, { workE: 0, attackersTaken: 0, attackStrength: 1, cantStop: 0, stuck: 0, passedValue: 0, side: 0 });
    return r;
  };

  it('a slot of 255, no unit in the slot, a slot off the map or a fleet: nothing, no draw', () => {
    for (const prepare of [
      (r: Setup) => r.c.pages.search([{ slot: 255, distance: 1 }]),
      (r: Setup) => r.st.poke(SL, 255),
      (r: Setup) => r.st.poke(0xe7b8, 255),
    ]) {
      const r = one({ troops: 300 });
      prepare(r);
      const log = drawsGive(r.ctx, 0.1);
      const snap = r.st.bytes.slice();
      attacks.considerAttacker(r.c);
      expect(log).toEqual([]);
      expect(changes(r.st, snap)).toEqual([]);
      expect(r.c.attackersTaken).toBe(0);
    }
    const r = one({ troops: 300, utype: 2 });
    const log = drawsGive(r.ctx, 0.1);
    attacks.considerAttacker(r.c);
    expect(log).toEqual([]);
    expect(r.c.attackersTaken).toBe(0);
  });

  it('joins: the draw keyed by it, its strength summed by type, its place in TU+6 on', () => {
    const r = one({ troops: 300 });
    r.st.poke(TU, 31);
    const log = drawsGive(r.ctx, 0.9);
    const snap = r.st.bytes.slice();
    attacks.considerAttacker(r.c);
    expect(log).toEqual([['key', 'highlord', 31, 10], ['rnd', ap(0.9)]]);
    expect(changes(r.st, snap)).toEqual([[TU + 6, 10]]);
    expect([r.c.attackersTaken, r.c.attackStrength, r.c.cantStop, r.c.stuck, r.c.str, r.c.qx, r.c.qy]).toEqual([1, 31, 30, 0, 30, 21, 20]);
  });

  it('foot units (0, 1) and type 8 count in cantStop, dragons (5) in stuck, the others in neither', () => {
    const sums = (utype: number, troops: number) => {
      const r = one({ troops, utype });
      Object.assign(r.c, { cantStop: 4, stuck: 5, attackersTaken: 2, attackStrength: 7 });
      drawsGive(r.ctx, 0.1);
      attacks.considerAttacker(r.c);
      return [r.c.cantStop, r.c.stuck, r.c.attackersTaken, r.c.attackStrength, r.st.peek(TU + 8)];
    };
    expect(sums(0, 100)).toEqual([14, 5, 3, 17, 10]);
    expect(sums(1, 100)).toEqual([14, 5, 3, 17, 10]);
    expect(sums(8, 100)).toEqual([14, 5, 3, 17, 10]);
    expect(sums(5, 1)).toEqual([4, 15, 3, 17, 10]);
    expect(sums(3, 100)).toEqual([4, 5, 3, 17, 10]);
    expect(sums(7, 20)).toEqual([4, 5, 3, 17, 10]);
  });

  it('weak foot units (strength below 6) stay out; a weak dragon or another type joins', () => {
    const joins = (utype: number, troops: number) => {
      const r = one({ troops, utype });
      drawsGive(r.ctx, 0.1);
      attacks.considerAttacker(r.c);
      return r.c.attackersTaken;
    };
    expect([joins(0, 59), joins(1, 59), joins(8, 59)]).toEqual([0, 0, 0]);
    expect([joins(0, 60), joins(1, 60), joins(8, 60)]).toEqual([1, 1, 1]);
    expect([joins(3, 10), joins(4, 10), joins(6, 10), joins(9, 0)]).toEqual([1, 1, 1, 1]);
  });

  it('on a river × 0.7 and a stream × 0.8 in the FAC, then summed into attackStrength in the FAC', () => {
    const on = (t: number, troops: number, utype = 0) => {
      const r = one({ troops, utype }, (rr) => {
        setTile(rr.st, 21, 20, 40);
        setTerrain(rr.st, 40, t);
      });
      r.c.attackStrength = 1;
      drawsGive(r.ctx, 0.1);
      attacks.considerAttacker(r.c);
      return [r.c.str, r.c.attackStrength, r.c.tempB];
    };
    expect(on(7, 100)).toEqual([fac(10).divInto(7).mul(10).st(), fac(fac(10).divInto(7).mul(10).st()).add(1).st(), 7]);
    expect(on(7, 10, 3)[0]).toBe(0.6999999999534339);
    expect(on(8, 100)).toEqual([fac(10).divInto(8).mul(10).st(), fac(fac(10).divInto(8).mul(10).st()).add(1).st(), 8]);
    expect(on(1, 100)).toEqual([10, 11, 10]);
  });

  it('a unit already sent (U8 not 0) joins only from a square of terrain 9, 14, 15, 16 or 19, and only with 10 × RND of 5 or less', () => {
    const sent = (t: number, draw: number) => {
      const r = one({ troops: 300, u8: 30, u9: 31 }, (rr) => {
        setTile(rr.st, 30, 31, 41);
        setTerrain(rr.st, 41, t);
      });
      const log = drawsGive(r.ctx, draw);
      attacks.considerAttacker(r.c);
      expect(log.length).toBe(2);
      return r.c.attackersTaken;
    };
    const joined: number[] = [];
    for (let t = 0; t <= 22; t++) if (sent(t, 0.1) === 1) joined.push(t);
    expect(joined).toEqual([9, 14, 15, 16, 19]);
    expect(sent(14, drawFor(10, 5))).toBe(1);
    expect(sent(14, 0.51)).toBe(0);
    // U9 alone does not count as sent: qx is U8.
    const r = one({ troops: 300, u8: 0, u9: 31 });
    drawsGive(r.ctx, 0.9);
    attacks.considerAttacker(r.c);
    expect(r.c.attackersTaken).toBe(1);
  });

  it('the place in the search is workE', () => {
    const r = one({ troops: 300 });
    placeOn(r.st, 0, 5, 15, 22, 20, { troops: 300 });
    r.c.pages.search([{ slot: 0, distance: 1 }, { slot: 5, distance: 1 }]);
    r.c.workE = 1;
    const log = drawsGive(r.ctx, 0.1);
    attacks.considerAttacker(r.c);
    expect(log[0]).toEqual(['key', 'highlord', 0, 15]);
    expect(r.st.peek(TU + 6)).toBe(15);
  });
});

describe('Part 18 whole: two stacks, the fortified one first', () => {
  it('a unit sent to a tower in pass 0 joins the open stack in pass 1 too, half the time', () => {
    const run = (second: number) => {
      const r = mk();
      const st = r.st;
      setTile(st, 20, 20, 40);
      setTerrain(st, 40, 14);
      placeOn(st, 1, 0, 100, 20, 20, { troops: 10 });
      placeOn(st, 1, 1, 101, 22, 20, { troops: 10 });
      placeOn(st, 0, 0, 10, 21, 20, { troops: 300 });
      st.poke(TU + 332, 0);
      st.poke(TU + 333, 1);
      const log = drawsGive(r.ctx, 0.1, second);
      attacks.chooseAttacks(r.c);
      return { st, log, c: r.c };
    };
    const a = run(0.1);
    expect([a.st.peek(U(8) + 10), a.st.peek(U(9) + 10)]).toEqual([22, 20]);
    expect(a.log.filter((e) => e[0] === 'key').map((e) => e[3])).toEqual([10, 10]);
    expect([a.st.peek(U(8) + 100), a.st.peek(U(8) + 101)]).toEqual([1, 1]);
    expect(a.c.side).toBe(0);
    const b = run(0.9);
    expect([b.st.peek(U(8) + 10), b.st.peek(U(9) + 10)]).toEqual([20, 20]);
  });
});

describe('Part 18 at its edges: the bytes beside the lists, values left from before, and the marks', () => {
  it("chooseAttacks: unit 254 is a unit; slot 0 is Whitestone's first; a slot of 255 touches nothing; Whitestone's loop starts at 0", () => {
    const r = mk();
    const st = r.st;
    putMover(st, 254, { u8: 5, u9: 6 });
    st.poke(SL + 0, 254);
    st.poke(TU + 332, 0);
    putMover(st, 253, { u8: 5, u9: 6 });
    st.poke(SL + 180, 253);
    st.poke(SL + 181, 255);
    st.poke(TU + 333, 1);
    // Highlord slot 179, beyond TU+332, and U8 + 255 (U9's first byte, unit 0's).
    putMover(st, 50, { u8: 7, u9: 8 });
    st.poke(SL + 179, 50);
    st.poke(U(9) + 0, 9);
    vi.spyOn(attacks, 'judgeStack').mockImplementation(() => {});
    const snap = st.bytes.slice();
    attacks.chooseAttacks(r.c);
    expect(changes(st, snap)).toEqual([[U(8) + 253, 0], [U(8) + 254, 0], [U(9) + 254, 63]]);
  });

  it("chooseAttacks: Whitestone's unit 254 is a unit too", () => {
    const r = mk();
    putMover(r.st, 254, { u8: 5, u9: 6 });
    r.st.poke(SL + 180, 254);
    r.st.poke(TU + 333, 0);
    r.st.poke(TU + 332, 0);
    vi.spyOn(attacks, 'judgeStack').mockImplementation(() => {});
    const snap = r.st.bytes.slice();
    attacks.chooseAttacks(r.c);
    expect(changes(r.st, snap)).toEqual([[U(8) + 254, 0]]);
  });

  it('judgeStack lists the stack from TU+222 only (TU+221 and the byte after the list kept), and adds only those defenders', () => {
    const r = mk();
    stack(r);
    attackers(r, [{ troops: 300 }]);
    putMover(r.st, 70, { troops: 500 });
    r.st.poke(TU + 221, 70);
    r.st.poke(TU + 224, 70);
    searchGives([]);
    const c = runJudgeStack(r, 1);
    expect([r.st.peek(TU + 221), r.st.peek(TU + 224), c.defenceStrength]).toEqual([70, 70, 1 + 9 + 0]);
  });

  it('a stack outside every zone of control is not weighed, whatever a search would find', () => {
    const r = mk();
    stack(r);
    attackers(r, [{ troops: 300 }], [30, 30]);
    const calls = searchGives([{ slot: 0, distance: 1 }]);
    const log = drawsGive(r.ctx, 0.1);
    runJudgeStack(r, 1);
    expect([calls.length, log.length, r.st.peek(U(8) + 10)]).toEqual([0, 0, 0]);
  });

  it("considerAttacker: slot 255 found ends it, though Whitestone's slot 75 (the byte SL + 255) holds a unit", () => {
    const r = mk();
    placeOn(r.st, 1, 75, 60, 22, 20, { troops: 300 });
    r.c.pages.search([{ slot: 255, distance: 1 }]);
    Object.assign(r.c, { workE: 0, attackersTaken: 0, attackStrength: 1, cantStop: 0, stuck: 0, passedValue: 0, side: 0 });
    const log = drawsGive(r.ctx, 0.1);
    attacks.considerAttacker(r.c);
    expect([log.length, r.c.attackersTaken, r.st.peek(TU + 6)]).toEqual([0, 0, 0]);
  });

  it('none found: straight to the marks, the counters and side as they were; nothing sent, even when a weak stack would be', () => {
    const r = mk();
    stack(r, 1, [{ troops: 5 }]);
    attackers(r, [{ troops: 300 }]);
    putMover(r.st, 12, {});
    r.st.poke(TU + 6, 12);
    searchGives([]);
    Object.assign(r.c, { cantStop: 7, stuck: 8, attackersTaken: 9 });
    const log = drawsGive(r.ctx, 0.1);
    const c = runJudgeStack(r, 1, 2);
    expect([c.side, c.cantStop, c.stuck, c.attackersTaken, c.attackersFound, log.length]).toEqual([1, 7, 8, 9, 0, 0]);
    expect([r.st.peek(U(8) + 12), r.st.peek(U(9) + 12), r.st.peek(U(8) + 100)]).toEqual([0, 0, 1]);
  });

  it('26 found: the first 25 looked at', () => {
    const r = mk();
    stack(r);
    attackers(r, Array.from({ length: 26 }, () => ({ troops: 10 })));
    searchGives(Array.from({ length: 26 }, (_, i) => ({ slot: i, distance: 1 })));
    const log = drawsGive(r.ctx, 0.1);
    runJudgeStack(r, 1);
    expect(log.filter((e) => e[0] === 'rnd').length).toBe(25);
  });

  it('the counters start again at 0 for each stack: cantStop, stuck and attackersTaken as left are not used', () => {
    // Dragons alone in pass 1, with cantStop left at 5 from before: still no attack.
    const a = mk();
    stack(a, 1, [{ troops: 1 }]);
    attackers(a, [{ troops: 9, utype: 5 }]);
    searchGives([{ slot: 0, distance: 1 }]);
    drawsGive(a.ctx, 0.1);
    a.c.cantStop = 5;
    runJudgeStack(a, 1);
    expect(a.st.peek(U(8) + 10)).toBe(0);
    // Griffons alone, with stuck left at 9: they attack.
    const b = mk();
    stack(b, 1, [{ troops: 1 }]);
    attackers(b, [{ troops: 300, utype: 3 }]);
    searchGives([{ slot: 0, distance: 1 }]);
    drawsGive(b.ctx, 0.1);
    b.c.stuck = 9;
    runJudgeStack(b, 1);
    expect([b.st.peek(U(8) + 10), b.st.peek(U(9) + 10)]).toEqual([20, 20]);
    // attackersTaken left at 3: the attacker still goes in TU+6.
    const d = mk();
    stack(d, 1, [{ troops: 1 }]);
    attackers(d, [{ troops: 300 }]);
    searchGives([{ slot: 0, distance: 1 }]);
    drawsGive(d.ctx, 0.1);
    d.c.attackersTaken = 3;
    const c = runJudgeStack(d, 1);
    expect([d.st.peek(TU + 6), d.st.peek(TU + 9), c.attackersFound]).toEqual([10, 0, 1]);
  });

  it('only the attackers that joined go: attackersFound becomes their count, and TU+6 on past it is not read', () => {
    const r = mk();
    stack(r, 1, [{ troops: 1 }]);
    attackers(r, [{ troops: 300 }, { troops: 10 }]);
    putMover(r.st, 12, {});
    r.st.poke(TU + 7, 12);
    searchGives([{ slot: 0, distance: 1 }, { slot: 1, distance: 1 }]);
    drawsGive(r.ctx, 0.1);
    const c = runJudgeStack(r, 1);
    expect([c.attackersFound, r.st.peek(U(8) + 10), r.st.peek(U(8) + 12), r.st.peek(U(9) + 12)]).toEqual([1, 20, 0, 0]);
  });

  it('no attack still marks the stack dealt with: dragons alone, and too weak', () => {
    const a = mk();
    stack(a, 1, [{ troops: 1 }, { troops: 1 }]);
    attackers(a, [{ troops: 9, utype: 5 }]);
    searchGives([{ slot: 0, distance: 1 }]);
    drawsGive(a.ctx, 0.1);
    runJudgeStack(a, 1);
    expect([a.st.peek(U(8) + 10), a.st.peek(U(8) + 100), a.st.peek(U(8) + 101)]).toEqual([0, 1, 1]);
    const b = mk();
    stack(b, 1, [{ troops: 90 }, { troops: 1 }]);
    attackers(b, [{ troops: 60 }]);
    searchGives([{ slot: 0, distance: 1 }]);
    drawsGive(b.ctx, 0.1);
    runJudgeStack(b, 1);
    expect([b.st.peek(U(8) + 10), b.st.peek(U(8) + 100), b.st.peek(U(8) + 101)]).toEqual([0, 1, 1]);
  });
});
