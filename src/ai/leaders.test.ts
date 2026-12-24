// Our leaders: a leader adds its rating (0–9%, less when tired) to every
// battle its stack fights, so they go where the fighting is: at most two on each manned
// square of the line held (strong points first, the most threatened first, the best-rated
// there), with the counterattacks, never alone, and rotated when tired.

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame } from '../test-support/original-game';
import { SL, TU, unitArray } from '../engine/state/block';
import { UnitType } from '../engine/state/units';
import { emptyBoard, put, WHITESTONE } from './test-board';
import { hasRoom } from './harry';
import { leaderRating, planLeaders } from './leaders';
import type { Sq } from './front';

const have = !!loadOriginalDisks() && haveOriginalGame('whitestoneMoving');
const [SOLANTHUS, VINGAARD] = [19, 23];
const VINGAARD_CITY: Sq = [28, 16], SOLANTHUS_CITY: Sq = [27, 20];

const usedSlots = new Set<number>();
function board() {
  usedSlots.clear();
  // (Slots 40 and 41 hold the line's troops.)
  usedSlots.add(40).add(41);
  const { s, t } = emptyBoard();
  for (const n of [SOLANTHUS, VINGAARD]) s.poke(TU + 607 + n, 50 + (s.peek(TU + 607 + n) % 50));
  // The line's two cities manned.
  put(s, t, WHITESTONE, 40, ...VINGAARD_CITY, UnitType.Infantry, VINGAARD, { troops: 200 });
  put(s, t, WHITESTONE, 41, ...SOLANTHUS_CITY, UnitType.Infantry, SOLANTHUS, { troops: 200 });
  return { s, t };
}
/** Leaders (units 219 on) at `at`, with the ratings given (TU + 289 + unit, mod 10). */
function leaders(s: ReturnType<typeof board>['s'], t: ReturnType<typeof board>['t'], at: Sq, ratings: number[], fatigue = 0): number[] {
  // (Whitestone's slots that hold real leaders, units 219 on, not used yet.)
  const slots: number[] = [];
  // (Real leaders first, units 219 on; then any unit whose slot is its own.)
  for (const leadersOnly of [true, false]) for (let slot = 0; slot < 180 && slots.length < ratings.length; slot++) {
    const u = s.peek(SL + slot + 180);
    if (u === 255 || s.peek(unitArray(7) + u) !== slot || usedSlots.has(slot) || slots.includes(slot)) continue;
    if (!leadersOnly || (u >= 219 && u <= 250)) slots.push(slot);
  }
  return ratings.map((r, i) => {
    usedSlots.add(slots[i]!);
    const u = put(s, t, WHITESTONE, slots[i]!, at[0], at[1], UnitType.Leader, SOLANTHUS, { op: 14, fatigue });
    s.poke(TU + 289 + u, r);
    return u;
  });
}
const troops = (q: Sq) => [VINGAARD_CITY, SOLANTHUS_CITY].some((c) => c[0] === q[0] && c[1] === q[1]);
const plan = (s: ReturnType<typeof board>['s'], t: ReturnType<typeof board>['t'], units: number[], counters: { target: Sq; from: Sq[] }[] = []) =>
  planLeaders({ s, t, viewer: WHITESTONE, leaders: units, rest: 12, counters, troopsAt: troops,
    squares: [{ q: VINGAARD_CITY, threat: 900 }, { q: SOLANTHUS_CITY, threat: 400 }],
    room: (u, q, all) => hasRoom(s, t, WHITESTONE, UnitType.Leader, q, { all }, u) });
const endOf = (p: ReturnType<typeof plan>, u: number, from: Sq) => p.moves.find((m) => m.unit === u)?.to ?? from;

describe.skipIf(!have)('our leaders', () => {
  it('the best-rated to the most threatened manned square, one each first, then a second each: at most two a square', () => {
    const { s, t } = board();
    const from: Sq = [26, 18];
    const ls = leaders(s, t, from, [3, 9, 5, 7, 1]);
    expect(leaderRating(s, ls[1]!)).toBe(9);
    const p = plan(s, t, ls);
    const ends = ls.map((u) => `${endOf(p, u, from)}`);
    expect(ends[1]).toBe(`${VINGAARD_CITY}`); // 9: the most threatened
    expect(ends[3]).toBe(`${SOLANTHUS_CITY}`); // 7: the next
    expect(ends[2]).toBe(`${VINGAARD_CITY}`); // 5: Vingaard's second
    expect(ends[0]).toBe(`${SOLANTHUS_CITY}`); // 3: Solanthus's second
    expect([VINGAARD_CITY, SOLANTHUS_CITY].map(String)).not.toContain(ends[4]); // 1: no room left on the line
  });

  it('never alone: a square without our troops gets no leader', () => {
    const { s, t } = board();
    const ls = leaders(s, t, [26, 18], [9]);
    const p = planLeaders({ s, t, viewer: WHITESTONE, leaders: ls, rest: 12, counters: [], troopsAt: () => false,
      squares: [{ q: [27, 18], threat: 900 }], room: () => true });
    expect(p.moves).toEqual([]);
  });

  it('a tired leader (fatigue over 12) gives its place to a rested one', () => {
    const { s, t } = board();
    const [tired] = leaders(s, t, VINGAARD_CITY, [9], 16);
    // (Rested ones for all four places on the line.)
    const fresh = leaders(s, t, [26, 18], [4, 3, 2, 1]);
    const p = plan(s, t, [tired!, ...fresh]);
    expect(fresh.filter((f) => `${endOf(p, f, [26, 18])}` === `${VINGAARD_CITY}`)).toHaveLength(2);
    expect(p.purposes.get(tired!)).toMatch(/rest/);
  });

  it("anyLeader: a square the best-rated can't reach goes to the next who can, not to nobody", () => {
    const { s, t } = board();
    const [far] = leaders(s, t, [5, 5], [9]);
    const [near] = leaders(s, t, [26, 18], [2]);
    const line = (anyLeader: boolean) => planLeaders({ s, t, viewer: WHITESTONE, leaders: [far!, near!], rest: 12, counters: [], troopsAt: troops,
      squares: [{ q: SOLANTHUS_CITY, threat: 400 }], room: (u, q, all) => hasRoom(s, t, WHITESTONE, UnitType.Leader, q, { all }, u), anyLeader });
    expect(`${endOf(line(false), near!, [26, 18])}`).not.toBe(`${SOLANTHUS_CITY}`); // (the old way: the square left without one)
    expect(`${endOf(line(true), near!, [26, 18])}`).toBe(`${SOLANTHUS_CITY}`);
  });

  it('waitNearLine: a leader with no place waits with the troops nearest the line, not the nearest to it', () => {
    const { s, t } = board();
    const [l] = leaders(s, t, [26, 18], [5]);
    const back: Sq = [26, 19], forward: Sq = [27, 16]; // (1 and 2 from the leader; 3 and 1 from the line's (28, 16))
    const wait = (waitNearLine: boolean) => planLeaders({ s, t, viewer: WHITESTONE, leaders: [l!], rest: 12, counters: [],
      troopsAt: (q) => [back, forward].some((c) => c[0] === q[0] && c[1] === q[1]),
      squares: [{ q: VINGAARD_CITY, threat: 900 }], room: () => true, waitNearLine });
    expect(`${endOf(wait(false), l!, [26, 18])}`).toBe(`${back}`); // (the old way: the nearest)
    expect(wait(true).purposes.get(l!)).toBe('leader: waiting');
    expect(`${endOf(wait(true), l!, [26, 18])}`).toBe(`${forward}`);
  });

  it('waitInForts: it waits near the line only in a fort; with none, with the troops nearest it', () => {
    const { s, t } = board();
    const [l] = leaders(s, t, [26, 18], [5]);
    const back: Sq = [26, 19], forward: Sq = [27, 16]; // (stream and grass)
    const wait = (troops: Sq[]) => planLeaders({ s, t, viewer: WHITESTONE, leaders: [l!], rest: 12, counters: [],
      troopsAt: (q) => troops.some((c) => c[0] === q[0] && c[1] === q[1]),
      squares: [{ q: VINGAARD_CITY, threat: 900 }], room: () => true, waitNearLine: true, waitInForts: true });
    expect(`${endOf(wait([back, forward, SOLANTHUS_CITY]), l!, [26, 18])}`).toBe(`${SOLANTHUS_CITY}`); // (not the grass, nearer the line)
    expect(`${endOf(wait([back, forward]), l!, [26, 18])}`).toBe(`${back}`);
  });

  it('a leader joins a counterattack: to one of the attackers\' squares, attacking the same target', () => {
    const { s, t } = board();
    const [l] = leaders(s, t, [26, 18], [8]);
    const p = plan(s, t, [l!], [{ target: [28, 18], from: [[27, 17]] }]);
    expect(p.attacks).toEqual([{ unit: l, at: [27, 17], target: [28, 18] }]);
  });
});
