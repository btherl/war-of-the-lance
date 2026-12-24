// The navy: fleets carry our troops and catch the enemy's. In a naval
// battle, Whitestone fights on while its fleets there are at least as strong as the
// enemy's (the odds classes turn at 1:1: the weaker side takes the extra hits), and
// withdraws otherwise; it pursues a withdrawing enemy it outmatches.

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame } from '../test-support/original-game';
import { originalFile } from '../test-support/lockstep';
import { compiledData } from '../original/compiled';
import { UnitType } from '../engine/state/units';
import { countryAt, Terrain, terrainAt } from '../engine/state/map';
import { NAVY } from './strategy';
import type { KeyWait } from '../engine/rules/context';
import { emptyBoard, HIGHLORD, put, WHITESTONE } from './test-board';
import { unitArray } from '../engine/state/block';
import { navalChoice, planNavy, type NavyParams } from './navy';
import { FleetWatch } from './fleet-watch';
import { knownEnemies, observe } from './knowledge';
import { TU } from '../engine/state/block';
import { NationStatus } from '../engine/state/nations';
import { moverOf, reach } from './reach';
import { removeUnit } from '../engine/foundations';

const have = !!loadOriginalDisks() && haveOriginalGame('whitestoneMoving');
const KOTHAS = 8, MAELSTROM = 10;

describe.skipIf(!have)('naval battles', () => {
  const labels = () => compiledData(originalFile('J')).slice(0, 4).map(String);
  const menu = (options: string[], at: [number, number]): Extract<KeyWait, { kind: 'menu' }> =>
    ({ kind: 'menu', title: 'WHITESTONE PLAYER', options, selected: 0, at });

  it('fights on when as strong, withdraws when weaker; pursues only when stronger', () => {
    const [cont, withdraw, pursue, end] = labels() as [string, string, string, string];
    expect(cont).toMatch(/CONTINUE/);
    expect(pursue).toMatch(/PURSUE/);
    const { s, t } = emptyBoard();
    // Two enemy fleets at (58, 6); Whitestone's beside them.
    put(s, t, HIGHLORD, 40, 58, 6, UnitType.Fleet, KOTHAS, { troops: 20, quality: 5 });
    put(s, t, HIGHLORD, 41, 58, 6, UnitType.Fleet, KOTHAS, { troops: 20, quality: 5 });
    put(s, t, WHITESTONE, 40, 57, 6, UnitType.Fleet, MAELSTROM, { troops: 20, quality: 4, fatigue: 0 });
    // One of ours (23 strength) against two (52): withdraw.
    expect(navalChoice(s, t, WHITESTONE, menu([cont, withdraw], [58, 6]))).toBe(1);
    expect(navalChoice(s, t, WHITESTONE, menu([pursue, end], [58, 6]))).toBe(1);
    // Three of ours (69 against 52): fight on, and pursue.
    put(s, t, WHITESTONE, 41, 57, 6, UnitType.Fleet, MAELSTROM, { troops: 20, quality: 4, fatigue: 0 });
    put(s, t, WHITESTONE, 42, 57, 7, UnitType.Fleet, MAELSTROM, { troops: 20, quality: 4, fatigue: 0 });
    expect(navalChoice(s, t, WHITESTONE, menu([cont, withdraw], [58, 6]))).toBe(0);
    expect(navalChoice(s, t, WHITESTONE, menu([pursue, end], [58, 6]))).toBe(0);
  });

  const GATES: NavyParams = {
    gates: [
      { name: 'north', at: [[44, 0]], nations: [MAELSTROM] },
      { name: 'Sanction', at: [[31, 28]], nations: [14], when: 17 },
    ],
  };
  const plan = (s: ReturnType<typeof emptyBoard>['s'], t: ReturnType<typeof emptyBoard>['t'], fleets: number[], watch = new FleetWatch(WHITESTONE), params = GATES) => {
    watch.update(s, t, 9);
    return planNavy({ s, t, viewer: WHITESTONE, fleets, watch, enemies: knownEnemies(observe(s, t, WHITESTONE), { viewer: WHITESTONE, baseOp: () => 4, stacksMayHideDragons: true }), params });
  };
  const seaDist = (s: ReturnType<typeof emptyBoard>['s'], t: ReturnType<typeof emptyBoard>['t'], unit: number, from: [number, number], to: [number, number]) =>
    reach(s, t, moverOf(s, unit), to[0], to[1], 300).opLeft(from[0], from[1]);

  it("a gate's fleets sail for it, nearer by sea each turn, and patrol; one there stays, on patrol", () => {
    const { s, t } = emptyBoard();
    const far = put(s, t, WHITESTONE, 40, 58, 6, UnitType.Fleet, MAELSTROM, { troops: 20, op: 40 });
    const there = put(s, t, WHITESTONE, 41, 44, 0, UnitType.Fleet, MAELSTROM, { troops: 20, op: 40 });
    const intents = plan(s, t, [far, there]);
    const a = intents.find((i) => i.unit === far)!;
    expect(a.kind).toBe('move');
    expect(a.kind !== 'attack' && a.kind !== 'item' && a.patrol).toBe(true);
    // Where its path ends is nearer the gate by sea than where it starts.
    const r = reach(s, t, moverOf(s, far), 58, 6, 40);
    let end: [number, number] | undefined;
    for (let y = 0; y <= t.maxY && !end; y++) for (let x = 0; x <= t.maxX && !end; x++) {
      const p = r.canEnd(x, y) ? r.path(x, y) : undefined;
      if (p && a.kind === 'move' && p.join() === a.path.join()) end = [x, y];
    }
    expect(seaDist(s, t, far, end!, [44, 0])).toBeGreaterThan(seaDist(s, t, far, [58, 6], [44, 0]));
    const b = intents.find((i) => i.unit === there)!;
    expect(b.kind === 'move' && b.path).toEqual([]);
    expect(b.kind !== 'attack' && b.kind !== 'item' && b.patrol).toBe(true);
  });

  it("Sanction's gate is held only while Sanction is the Highlord's", () => {
    const { s, t } = emptyBoard();
    const f = put(s, t, WHITESTONE, 40, 22, 29, UnitType.Fleet, 14, { troops: 20, op: 40 });
    s.poke(TU + 607 + 17, NationStatus.Neutral * 50);
    expect(plan(s, t, [f])).toEqual([]);
    s.poke(TU + 607 + 17, NationStatus.AlliedHighlord * 50);
    const i = plan(s, t, [f]);
    expect(i).toHaveLength(1);
    expect(i[0]!.kind !== 'attack' && i[0]!.kind !== 'item' && i[0]!.patrol).toBe(true);
  });

  it('free fleets strong enough catch a loaded enemy transport within reach (before going to their gate)', () => {
    const { s, t } = emptyBoard();
    // An enemy fleet on the coast at (58, 8), seen taking a unit aboard from the land beside it.
    expect(terrainAt(s, 58, 8)).toBe(Terrain.Coast);
    expect(terrainAt(s, 59, 8)).toBe(Terrain.Grassland);
    put(s, t, HIGHLORD, 40, 58, 8, UnitType.Fleet, KOTHAS, { troops: 20 });
    const foot = put(s, t, HIGHLORD, 41, 59, 8, UnitType.Infantry, 12, { troops: 150 });
    const watch = new FleetWatch(WHITESTONE);
    watch.update(s, t, 8);
    removeUnit(s, t, HIGHLORD, s.peek(unitArray(7) + foot));
    expect((() => { watch.update(s, t, 9); return watch.fleets()[0]!.loaded; })()).toBe(true);
    const ours = [40, 41, 42].map((slot) => put(s, t, WHITESTONE, slot, 50, 4, UnitType.Fleet, MAELSTROM, { troops: 20, op: 40 }));
    const intents = planNavy({ s, t, viewer: WHITESTONE, fleets: ours, watch, enemies: knownEnemies(observe(s, t, WHITESTONE), { viewer: WHITESTONE, baseOp: () => 4, stacksMayHideDragons: true }), params: { ...GATES, intercept: 1.2 } });
    expect(intents).toHaveLength(3);
    for (const i of intents) {
      expect(i.kind).toBe('move');
      // Each ends next to the enemy fleet.
      const r = reach(s, t, moverOf(s, i.unit), 50, 4, 40);
      let end: [number, number] | undefined;
      for (let y = 0; y <= t.maxY && !end; y++) for (let x = 0; x <= t.maxX && !end; x++) {
        const p = r.canEnd(x, y) ? r.path(x, y) : undefined;
        if (p && i.kind === 'move' && p.join() === i.path.join()) end = [x, y];
      }
      expect(Math.max(Math.abs(end![0] - 58), Math.abs(end![1] - 8))).toBe(1);
    }
  });

  it('the gates cut the sea as their notes say (fleets stop on stepping next to a patrol)', () => {
    const { s, t } = emptyBoard();
    const water = (x: number, y: number) => x >= 0 && y >= 0 && x <= t.maxX && y <= t.maxY
      && [Terrain.Coast, Terrain.Sea, Terrain.Maelstrom, Terrain.River, Terrain.PortCity].includes(terrainAt(s, x, y));
    const reaches = (from: [number, number], to: [number, number], patrols: [number, number][]) => {
      const stop = (x: number, y: number) => patrols.some(([px, py]) => Math.max(Math.abs(px - x), Math.abs(py - y)) <= 1);
      const seen = new Set([`${from}`]);
      const q = [from];
      while (q.length) {
        const [a, b] = q.pop()!;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const n: [number, number] = [a + dx, b + dy];
          if (water(n[0], n[1]) && !seen.has(`${n}`) && !stop(n[0], n[1])) { seen.add(`${n}`); q.push(n); }
        }
      }
      return seen.has(`${to}`);
    };
    const gate = (name: string) => NAVY.gates.find((g) => g.name === name)!.at;
    const EAST: [number, number] = [60, 30], SANCTION: [number, number] = [39, 24], PALANTHUS: [number, number] = [25, 12], BAY: [number, number] = [21, 20], NERGOTH: [number, number] = [13, 19];
    // Open, everything reaches everything.
    for (const to of [PALANTHUS, BAY, NERGOTH, SANCTION]) expect(reaches(EAST, to, [])).toBe(true);
    // The north gate shuts the east out of the west, Sanction included.
    for (const to of [PALANTHUS, BAY, NERGOTH, SANCTION]) expect(reaches(EAST, to, gate('north'))).toBe(false);
    // So does Palanthus's line.
    for (const to of [PALANTHUS, BAY, NERGOTH]) expect(reaches(EAST, to, gate('Palanthus'))).toBe(false);
    // Sanction's gate shuts Sanction in.
    for (const to of [PALANTHUS, BAY, NERGOTH, EAST]) expect(reaches(SANCTION, to, gate('Sanction'))).toBe(false);
    // The gates' squares are open sea or coast, in no country (open to fleets whoever is neutral).
    for (const g of NAVY.gates) for (const [x, y] of g.at) {
      expect([Terrain.Sea, Terrain.Coast]).toContain(terrainAt(s, x, y));
      expect(countryAt(s, x, y)).toBeGreaterThanOrEqual(25);
    }
  });

  it("on its way to a gate a fleet never passes or ends next to an enemy fleet (no battle it didn't plan)", () => {
    const { s, t } = emptyBoard();
    const f = put(s, t, WHITESTONE, 40, 38, 2, UnitType.Fleet, MAELSTROM, { troops: 20, op: 40 });
    // An enemy fleet right by the gate, at (45, 1): the gate square itself is next to it.
    put(s, t, HIGHLORD, 40, 45, 1, UnitType.Fleet, KOTHAS, { troops: 20 });
    const [i] = plan(s, t, [f], new FleetWatch(WHITESTONE), { gates: [GATES.gates[0]!] });
    expect(i!.kind).toBe('move');
    let x = 38, y = 2;
    for (const d of (i as { path: number[] }).path) {
      const [dx, dy] = [[0, 0], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]][d]!;
      x += dx!; y += dy!;
      expect(Math.max(Math.abs(x - 45), Math.abs(y - 1))).toBeGreaterThan(1);
    }
    // But it gets as near as it safely can.
    expect(Math.max(Math.abs(x - 44), Math.abs(y - 0))).toBeLessThanOrEqual(3);
  });

  it("a gate's fleets fall back to the next gate when the enemy's fleets near it are stronger", () => {
    const { s, t } = emptyBoard();
    const params: NavyParams = { gates: [
      { name: 'north', at: [[44, 0]], nations: [MAELSTROM], fallback: 'Palanthus', watch: 25 },
      { name: 'Palanthus', at: [[32, 1], [32, 4]], nations: [15] },
    ] };
    const f = put(s, t, WHITESTONE, 40, 40, 1, UnitType.Fleet, MAELSTROM, { troops: 20, op: 40, quality: 4 });
    const g = put(s, t, WHITESTONE, 41, 40, 1, UnitType.Fleet, MAELSTROM, { troops: 20, op: 40, quality: 4 });
    // One enemy fleet near the gate (believed 20 ships at quality 5: 26), against our two (46): hold it.
    put(s, t, HIGHLORD, 40, 56, 4, UnitType.Fleet, KOTHAS, { troops: 20 });
    const hold = plan(s, t, [f, g], new FleetWatch(WHITESTONE), params)[0]!;
    expect(hold.kind === 'move' && hold.path.length).toBeGreaterThan(0);
    const end = (i: typeof hold) => { let x = 40, y = 1; for (const d of (i as { path: number[] }).path) { const o = [[0, 0], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]][d]!; x += o[0]!; y += o[1]!; } return [x, y]; };
    expect(end(hold)).toEqual([44, 0]);
    // Four fleets of twenty: fall back west, to Palanthus's line.
    for (const slot of [41, 42, 43]) put(s, t, HIGHLORD, slot, 56, 4, UnitType.Fleet, KOTHAS, { troops: 20 });
    const back = plan(s, t, [f, g], new FleetWatch(WHITESTONE), params)[0]!;
    expect([[32, 1], [32, 4]]).toContainEqual(end(back));
  });
});
