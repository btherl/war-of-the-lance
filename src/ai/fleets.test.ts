// The fleets: our fleets fight together or not at all. Above 1:1 against
// the enemy fleets in reach they attack, all from one square next to the enemy (a battle is
// fought square by square: fleets attacking from two squares fight two battles); below 1:2
// they keep out of the way, in a port capital within 20 OP; in between, one strategy attacks
// fleets carrying troops and the other waits. Enemy fleets are assumed to be on patrol (they
// stop ours passing next to them, and join battles from 4 squares). The Maelstrom's fleets
// first sail west round Nordmaar to a quiet bay.

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame } from '../test-support/original-game';
import { SL, TU } from '../engine/state/block';
import { UnitType } from '../engine/state/units';
import { emptyBoard, HIGHLORD, put, WHITESTONE } from './test-board';
import type { KnownEnemy } from './threat-map';
import { ferrySafe, planFleets, type FleetParams } from './fleets';
import type { Intent } from './movement-driver';

const have = !!loadOriginalDisks() && haveOriginalGame('whitestoneMoving');
const [PALANTHUS, KOTHAS, MAELSTROM] = [15, 8, 10];
const DIRS = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]] as const;
const PARAMS: FleetParams = { middle: 'wait', portOp: 20, maelstrom: { nation: MAELSTROM, west: 42, stops: [[38, 5], [39, 5], [40, 5], [39, 6], [41, 6]] } };

/** The squares a move passes through, and where it ends. */
function walk(at: [number, number], path: number[]): [number, number][] {
  const out: [number, number][] = [];
  let [x, y] = at;
  for (const d of path) { x += DIRS[d - 1]![0]; y += DIRS[d - 1]![1]; out.push([x, y]); }
  return out;
}
const endOf = (i: Intent): [number, number] => (i.kind === 'attack' || i.kind === 'item' ? i.at : walk(i.at, i.path).at(-1) ?? i.at);
const near = (a: [number, number], b: [number, number]) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));

function board() {
  const { s, t } = emptyBoard();
  s.poke(TU + 607 + PALANTHUS, 50 + (s.peek(TU + 607 + PALANTHUS) % 50));
  return { s, t };
}
function enemyFleets(s: ReturnType<typeof board>['s'], t: ReturnType<typeof board>['t'], at: [number, number], n: number): KnownEnemy[] {
  return Array.from({ length: n }, (_, i) => {
    const unit = put(s, t, HIGHLORD, 40 + i, at[0], at[1], UnitType.Fleet, KOTHAS, { troops: 20, quality: 5, op: 35 });
    return { unit, x: at[0], y: at[1], op: 35, strength: 60, type: UnitType.Fleet };
  });
}

describe.skipIf(!have)('the fleets', () => {
  it('outpowered (below 1:2): into the nearest port capital within 20 OP (Palanthus)', () => {
    const { s, t } = board();
    const ours = put(s, t, WHITESTONE, 40, 29, 7, UnitType.Fleet, PALANTHUS, { troops: 20, quality: 4, op: 40 });
    const enemies = enemyFleets(s, t, [34, 3], 4);
    const plan = planFleets({ s, t, viewer: WHITESTONE, fleets: [ours], enemies, loaded: [], params: PARAMS });
    expect(plan.engage).toBe(false);
    expect(endOf(plan.intents.find((i) => i.unit === ours)!)).toEqual([25, 12]);
  });

  it('above 1:1: all of them to one square next to the enemy, never passing next to an enemy fleet on the way (it may be on patrol)', () => {
    const { s, t } = board();
    const ours = [
      put(s, t, WHITESTONE, 40, 28, 8, UnitType.Fleet, PALANTHUS, { troops: 20, quality: 4, op: 40 }),
      put(s, t, WHITESTONE, 41, 28, 8, UnitType.Fleet, PALANTHUS, { troops: 20, quality: 4, op: 40 }),
      put(s, t, WHITESTONE, 42, 29, 7, UnitType.Fleet, PALANTHUS, { troops: 20, quality: 4, op: 40 }),
      put(s, t, WHITESTONE, 43, 29, 7, UnitType.Fleet, PALANTHUS, { troops: 20, quality: 4, op: 40 }),
    ];
    const enemies = enemyFleets(s, t, [34, 3], 1);
    const plan = planFleets({ s, t, viewer: WHITESTONE, fleets: ours, enemies, loaded: [], params: PARAMS });
    expect(plan.engage).toBe(true);
    const ends = ours.map((f) => endOf(plan.intents.find((i) => i.unit === f)!));
    expect(new Set(ends.map(String)).size).toBe(1);
    expect(near(ends[0]!, [34, 3])).toBe(1);
    for (const i of plan.intents) {
      if (i.kind === 'attack' || i.kind === 'item') continue;
      const squares = walk(i.at, i.path);
      for (const q of squares.slice(0, -1)) expect(near(q, [34, 3])).toBeGreaterThan(1);
    }
  });

  it("an enemy fleet is judged by its own ships, not the troops it landed beside it (a square's armies are no fleet)", () => {
    const { s, t } = board();
    const ours = [0, 1].map((i) => put(s, t, WHITESTONE, 40 + i, 28, 8, UnitType.Fleet, PALANTHUS, { troops: 20, quality: 4, op: 40 }));
    const enemies = enemyFleets(s, t, [33, 4], 1);
    // The fleet's square seen with a big army's strength in it.
    enemies[0] = { ...enemies[0]!, strength: 3000 };
    const plan = planFleets({ s, t, viewer: WHITESTONE, fleets: ours, enemies, loaded: [], params: PARAMS });
    expect(plan.engage).toBe(true);
  });

  it('between 1:2 and 1:1: one strategy attacks fleets carrying troops, the other keeps to port', () => {
    const { s, t } = board();
    const ours = [0, 1, 2].map((i) => put(s, t, WHITESTONE, 40 + i, 28, 8, UnitType.Fleet, PALANTHUS, { troops: 20, quality: 4, op: 40 }));
    const enemies = enemyFleets(s, t, [33, 4], 4);
    const loaded: [number, number][] = [[33, 4]];
    const carriers = planFleets({ s, t, viewer: WHITESTONE, fleets: ours, enemies, loaded, params: { ...PARAMS, middle: 'carriers' } });
    expect(carriers.engage).toBe(true);
    expect(near(endOf(carriers.intents[0]!), [33, 4])).toBe(1);
    const wait = planFleets({ s, t, viewer: WHITESTONE, fleets: ours, enemies, loaded, params: PARAMS });
    expect(wait.engage).toBe(false);
    for (const f of ours) expect(endOf(wait.intents.find((i) => i.unit === f)!)).toEqual([25, 12]);
  });

  it("the Maelstrom's fleets, where they join at (63, 19): round Nordmaar to the bay at (38, 5) with their 35 OP", () => {
    const { s, t } = board();
    const f = put(s, t, WHITESTONE, 40, 63, 19, UnitType.Fleet, MAELSTROM, { troops: 20, quality: 4, op: 35 });
    const plan = planFleets({ s, t, viewer: WHITESTONE, fleets: [f], enemies: [], loaded: [], params: PARAMS });
    expect(endOf(plan.intents.find((i) => i.unit === f)!)).toEqual([38, 5]);
  });

  it('a ferry is safe unless a stronger enemy fleet could come alongside where its fleets end, next turn', () => {
    const { s, t } = board();
    const f = put(s, t, WHITESTONE, 40, 28, 8, UnitType.Fleet, PALANTHUS, { troops: 20, quality: 4, op: 40 });
    expect(ferrySafe({ s, t, viewer: WHITESTONE, fleets: [{ unit: f, end: [28, 8] }], enemies: [] })).toBe(true);
    const enemies = enemyFleets(s, t, [34, 3], 2);
    expect(ferrySafe({ s, t, viewer: WHITESTONE, fleets: [{ unit: f, end: [28, 8] }], enemies })).toBe(false);
  });
});

describe.skipIf(!have)('the fleets in the west (v19)', () => {
  const V19 = { ...PARAMS, maelstrom: { ...PARAMS.maelstrom!, firstVoyage: true }, oneTurn: true };
  /** `n` enemy fleets at `at`, in the Highlord's slots from `slot` that hold a unit. */
  const fleetsAt = (s: ReturnType<typeof board>['s'], t: ReturnType<typeof board>['t'], at: [number, number], n: number, slot: number): KnownEnemy[] => {
    const out: KnownEnemy[] = [];
    for (let sl = slot; out.length < n; sl++) {
      if (s.peek(SL + sl) === 255) continue;
      const unit = put(s, t, HIGHLORD, sl, at[0], at[1], UnitType.Fleet, KOTHAS, { troops: 20, quality: 5, op: 35 });
      out.push({ unit, x: at[0], y: at[1], op: 35, strength: 60, type: UnitType.Fleet });
    }
    return out;
  };
  const six = (s: ReturnType<typeof board>['s'], t: ReturnType<typeof board>['t']) =>
    [0, 1, 2, 3, 4, 5].map((i) => put(s, t, WHITESTONE, 40 + i, 28, 8, UnitType.Fleet, PALANTHUS, { troops: 20, quality: 4, op: 40 }));

  it("the Maelstrom's fleets go round Nordmaar on their first voyage only: once west of it, they are fleets like the rest", () => {
    const { s, t } = board();
    const f = put(s, t, WHITESTONE, 40, 63, 19, UnitType.Fleet, MAELSTROM, { troops: 20, quality: 4, op: 35 });
    const beenWest = new Set<number>();
    expect(endOf(planFleets({ s, t, viewer: WHITESTONE, fleets: [f], enemies: [], loaded: [], params: V19, beenWest }).intents[0]!)).toEqual([38, 5]);
    // Seen in the bay (west of x = 42): remembered; back east, no longer sent round.
    const g = put(s, t, WHITESTONE, 41, 38, 5, UnitType.Fleet, MAELSTROM, { troops: 20, quality: 4, op: 35 });
    planFleets({ s, t, viewer: WHITESTONE, fleets: [g], enemies: [], loaded: [], params: V19, beenWest });
    expect(beenWest.has(g)).toBe(true);
    beenWest.add(f);
    const plan = planFleets({ s, t, viewer: WHITESTONE, fleets: [f], enemies: [], loaded: [], params: V19, beenWest });
    expect(plan.purposes.get(f)).not.toMatch(/Maelstrom/);
  });

  it('within one turn: the minotaur fleets apart, 6 against 4, they attack; together, 6 against 8, they keep to port', () => {
    {
      const { s, t } = board();
      const ours = six(s, t);
      // Four at (34, 3), and four more 6 squares off: not within 4 squares of the battle.
      const enemies = [...fleetsAt(s, t, [34, 3], 4, 40), ...fleetsAt(s, t, [40, 5], 4, 100)];
      const plan = planFleets({ s, t, viewer: WHITESTONE, fleets: ours, enemies, loaded: [], params: V19 });
      expect(plan.engage).toBe(true);
      for (const f of ours) expect(near(endOf(plan.intents.find((i) => i.unit === f)!), [34, 3])).toBe(1);
    }
    {
      const { s, t } = board();
      const ours = six(s, t);
      const enemies = fleetsAt(s, t, [34, 3], 8, 40);
      const plan = planFleets({ s, t, viewer: WHITESTONE, fleets: ours, enemies, loaded: [], params: V19 });
      expect(plan.engage).toBe(false);
      for (const f of ours) expect(endOf(plan.intents.find((i) => i.unit === f)!)).toEqual([25, 12]);
    }
  });

  it("beyond one turn's sail they don't go after them: they wait in port in the west", () => {
    const { s, t } = board();
    const ours = six(s, t);
    const enemies = fleetsAt(s, t, [49, 42], 2, 40); // (in the far south, where the minotaurs' fleets gather)
    const plan = planFleets({ s, t, viewer: WHITESTONE, fleets: ours, enemies, loaded: [], params: V19 });
    expect(plan.engage).toBe(false);
    for (const f of ours) {
      expect(endOf(plan.intents.find((i) => i.unit === f)!)).toEqual([25, 12]);
      expect(plan.purposes.get(f)).not.toMatch(/gathering/);
    }
  });
});

describe.skipIf(!have)('fleets v20: battles only west of x = 42, to keep the west safe', () => {
  const V19: FleetParams = { ...PARAMS, maelstrom: { ...PARAMS.maelstrom!, firstVoyage: true }, oneTurn: true };
  const V20: FleetParams = { ...V19, westOf: 42 };
  const six = (s: ReturnType<typeof board>['s'], t: ReturnType<typeof board>['t']) =>
    [0, 1, 2, 3, 4, 5].map((i) => put(s, t, WHITESTONE, 40 + i, 28, 8, UnitType.Fleet, PALANTHUS, { troops: 20, quality: 4, op: 40 }));

  it('two enemy fleets at the north gate (44, 0): v19 sails out to them, v20 keeps to port (the battle square would be east of x = 42)', () => {
    for (const [params, engage] of [[V19, true], [V20, false]] as const) {
      const { s, t } = board();
      const ours = six(s, t);
      const enemies = enemyFleets(s, t, [44, 0], 2);
      const plan = planFleets({ s, t, viewer: WHITESTONE, fleets: ours, enemies, loaded: [], params });
      expect(plan.engage).toBe(engage);
      if (!engage) for (const f of ours) expect(endOf(plan.intents.find((i) => i.unit === f)!)).toEqual([25, 12]);
      else for (const f of ours) expect(endOf(plan.intents.find((i) => i.unit === f)!)[0]).toBeGreaterThanOrEqual(42);
    }
  });

  it("without v19's one-turn rule (v20 as played): no battle, and no gathering, east of x = 42", () => {
    const { s, t } = board();
    const ours = six(s, t);
    const enemies = enemyFleets(s, t, [44, 0], 2);
    const plan = planFleets({ s, t, viewer: WHITESTONE, fleets: ours, enemies, loaded: [], params: { ...PARAMS, maelstrom: { ...PARAMS.maelstrom!, firstVoyage: true }, westOf: 42 } });
    expect(plan.engage).toBe(false);
    for (const f of ours) expect(endOf(plan.intents.find((i) => i.unit === f)!)[0]).toBeLessThan(42);
  });

  it('the same two at (34, 3), west of it: v20 attacks', () => {
    const { s, t } = board();
    const ours = six(s, t);
    const enemies = enemyFleets(s, t, [34, 3], 2);
    const plan = planFleets({ s, t, viewer: WHITESTONE, fleets: ours, enemies, loaded: [], params: V20 });
    expect(plan.engage).toBe(true);
    for (const f of ours) expect(near(endOf(plan.intents.find((i) => i.unit === f)!), [34, 3])).toBe(1);
  });

  // `legal`: only moves the game allows.
  it('legal: a fleet next to an enemy fleet is stopped when selected, so it is never sent anywhere (it fights where it is)', () => {
    const { s, t } = board();
    const ours = [0, 1, 2].map((i) => put(s, t, WHITESTONE, 40 + i, 33, 4, UnitType.Fleet, PALANTHUS, { troops: 20, quality: 4, op: 40 }));
    const enemies = enemyFleets(s, t, [34, 3], 1);
    for (const params of [PARAMS, { ...PARAMS, legal: true }]) {
      const plan = planFleets({ s, t, viewer: WHITESTONE, fleets: ours, enemies, loaded: [], params });
      const moved = plan.intents.filter((i) => i.kind === 'move' && i.path.length);
      if (params.legal) expect(moved).toEqual([]);
      else expect(moved.length).toBeGreaterThan(0); // (before: sent to a better square it can't reach)
    }
  });

  it("legal: a square's room counts the fleets already sent there (the Maelstrom's attack, the ferries')", () => {
    const { s, t } = board();
    const ours = Array.from({ length: 8 }, (_, i) => put(s, t, WHITESTONE, 40 + i, 28, 8, UnitType.Fleet, PALANTHUS, { troops: 20, quality: 4, op: 40 }));
    const enemies = enemyFleets(s, t, [34, 3], 1);
    const plain = planFleets({ s, t, viewer: WHITESTONE, fleets: ours, enemies, loaded: [], params: PARAMS });
    const b = endOf(plain.intents.find((i) => i.unit === ours[0])!);
    expect(plain.intents.filter((i) => `${endOf(i)}` === `${b}`).length).toBe(8);
    // Three ferries planned onto that square: 8 more won't fit there.
    const planned = (q: [number, number]) => (q[0] === b[0] && q[1] === b[1] ? 3 : 0);
    const plan = planFleets({ s, t, viewer: WHITESTONE, fleets: ours, enemies, loaded: [], params: { ...PARAMS, legal: true }, planned });
    const ends = new Map<string, number>();
    for (const i of plan.intents) { const k = `${endOf(i)}`; ends.set(k, (ends.get(k) ?? 0) + 1); }
    expect(ends.get(`${b}`) ?? 0).toBeLessThanOrEqual(7);
    for (const [k, n] of ends) expect(n + (k === `${b}` ? 3 : 0)).toBeLessThanOrEqual(10);
  });

  it("legal: the Maelstrom's fleets and the western fleets attacking the same enemy never overfill a square (a recorded game: 3 groups, the last turned back)", () => {
    const { s, t } = board();
    const east = [0, 1, 2, 3].map((i) => put(s, t, WHITESTONE, 40 + i, 44, 0, UnitType.Fleet, MAELSTROM, { troops: 20, quality: 4, op: 40 }));
    const west = Array.from({ length: 7 }, (_, i) => put(s, t, WHITESTONE, 44 + i, 32, 0, UnitType.Fleet, PALANTHUS, { troops: 20, quality: 4, op: 40 }));
    const enemies = enemyFleets(s, t, [38, 2], 1);
    const most = (params: FleetParams) => {
      const plan = planFleets({ s, t, viewer: WHITESTONE, fleets: [...east, ...west], enemies, loaded: [], params });
      const ends = new Map<string, number>();
      for (const i of plan.intents) { const k = `${endOf(i)}`; ends.set(k, (ends.get(k) ?? 0) + 1); }
      return Math.max(...ends.values());
    };
    expect(most(PARAMS)).toBe(11); // (before: all 11 onto one square, the last turned back)
    expect(most({ ...PARAMS, legal: true })).toBeLessThanOrEqual(10);
  });
});
