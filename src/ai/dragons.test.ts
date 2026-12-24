// Our dragons: stationed where they'll be needed, two by two, and rotated
// when tired. Two in Throtyl (else Vingaard), two in Lemish (else Solanthus), two in the
// fortress behind the front, one in Caergoth; long flights end in cities on the way.

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame } from '../test-support/original-game';
import { TU } from '../engine/state/block';
import { UnitType } from '../engine/state/units';
import { directionOffset } from '../engine/state/map';
import { emptyBoard, put, WHITESTONE } from './test-board';
import { hasRoom } from './harry';
import { planDragons } from './dragons';
import { DRAGONS } from './strategy';
import type { Move } from './rotation';

const have = !!loadOriginalDisks() && haveOriginalGame('whitestoneMoving');
const [CAERGOTH, LEMISH, SOLANTHUS, THROTYL, VINGAARD] = [1, 9, 19, 22, 23];

function board(ours: number[]) {
  const { s, t } = emptyBoard();
  for (const n of ours) s.poke(TU + 607 + n, 50 + (s.peek(TU + 607 + n) % 50));
  return { s, t };
}
const plan = (s: ReturnType<typeof board>['s'], t: ReturnType<typeof board>['t'], dragons: number[]) =>
  planDragons({ s, t, viewer: WHITESTONE, dragons, params: DRAGONS, room: (u, q, fliers) => hasRoom(s, t, WHITESTONE, UnitType.Dragon, q, { fliers }, u) });
const to = (moves: Move[], u: number) => moves.find((m) => m.unit === u)?.to;
void directionOffset;

describe.skipIf(!have)('our dragons', () => {
  it('two to Throtyl when it is ours, else to Vingaard; two to Lemish, else Solanthus; then the fortress behind the front, then Caergoth', () => {
    const { s, t } = board([CAERGOTH, SOLANTHUS, VINGAARD, THROTYL]);
    // Seven dragons in Caergoth's region, rested, with a long flight's OP.
    const dragons = [10, 11, 12, 13, 14, 15, 16].map((slot, i) => put(s, t, WHITESTONE, slot, 24, 20 + (i % 3), UnitType.Dragon, 25, { troops: 3, op: 30 }));
    const { moves } = plan(s, t, dragons);
    const ends = dragons.map((u) => to(moves, u) ?? [24, 20 + (dragons.indexOf(u) % 3)]);
    const count = (q: [number, number]) => ends.filter((e) => e[0] === q[0] && e[1] === q[1]).length;
    expect(count([34, 17])).toBe(2); // Throtyl ours
    expect(count([27, 20])).toBe(2); // Lemish not ours: Solanthus
    expect(count([25, 21])).toBe(2);
    expect(count([21, 27])).toBe(1);
  });

  it('without Throtyl, Vingaard; with Lemish, Lemish', () => {
    const { s, t } = board([CAERGOTH, SOLANTHUS, VINGAARD, LEMISH]);
    const dragons = [10, 11, 12, 13].map((slot) => put(s, t, WHITESTONE, slot, 26, 20, UnitType.Dragon, 25, { troops: 3, op: 30 }));
    const { moves } = plan(s, t, dragons);
    const ends = moves.map((m) => `${m.to}`);
    expect(ends.filter((e) => e === '28,16').length).toBe(2);
    expect(ends.filter((e) => e === '30,24').length).toBe(2);
  });

  it('a tired dragon (fatigue over 12) gives its station to a rested one, and goes to rest in a city', () => {
    const { s, t } = board([CAERGOTH, SOLANTHUS, VINGAARD]);
    // (Vingaard's station takes two: two rested dragons to take over.)
    const tired = put(s, t, WHITESTONE, 10, 28, 16, UnitType.Dragon, 25, { troops: 3, op: 30, fatigue: 16 });
    const fresh = [11, 12].map((slot) => put(s, t, WHITESTONE, slot, 21, 27, UnitType.Dragon, 25, { troops: 3, op: 30, fatigue: 0 }));
    const { moves, purposes } = plan(s, t, [tired, ...fresh]);
    for (const f of fresh) expect(to(moves, f)).toEqual([28, 16]);
    expect(purposes.get(tired)).toMatch(/rest/);
    // (With no rested one to take over, a tired dragon keeps its station.)
    const lone = plan(s, t, [tired]);
    expect(lone.purposes.get(tired)).toMatch(/stationed/);
  });

  it('a long flight ends in a city on the way (from Gunthar: Northern Ergoth, Hylo, Caergoth or the island city), never Gunthar\'s island city', () => {
    const { s, t } = board([CAERGOTH, SOLANTHUS, VINGAARD, 14, 4, 3]);
    const d = put(s, t, WHITESTONE, 10, 3, 24, UnitType.Dragon, 25, { troops: 3, op: 12 });
    const { moves } = plan(s, t, [d]);
    const end = to(moves, d)!;
    expect([[13, 19], [18, 17], [21, 27], [15, 29]]).toContainEqual(end);
  });

  it("a station full of other units (a city holds 10) is passed over, not waited beside", () => {
    const { s, t } = board([CAERGOTH, SOLANTHUS, VINGAARD]);
    // Vingaard's city with ten of ours already in it (a garrison and nine leaders).
    put(s, t, WHITESTONE, 40, 28, 16, UnitType.Infantry, VINGAARD, { troops: 100 });
    for (let i = 0; i < 9; i++) put(s, t, WHITESTONE, 41 + i, 28, 16, UnitType.Leader, VINGAARD);
    const d = put(s, t, WHITESTONE, 10, 26, 18, UnitType.Dragon, 25, { troops: 3, op: 30 });
    const { moves } = plan(s, t, [d]);
    expect(to(moves, d)).not.toEqual([28, 16]);
    expect(to(moves, d)).toEqual([27, 20]);
  });
});
