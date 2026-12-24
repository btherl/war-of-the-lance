// Deploying a new ally's units: anywhere in its own country, for
// nothing, under module E's stacking and terrain rules; the garrison holds the capital.

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame } from '../test-support/original-game';
import { countryAt, Terrain, terrainAt } from '../engine/state/map';
import { UnitType } from '../engine/state/units';
import { SL } from '../engine/state/block';
import { emptyBoard, find, HIGHLORD, NERAKA, put, WHITESTONE } from './test-board';
import { moverOf, reach } from './reach';
import { CAPITALS, isFort } from './roles';
import { enemyNearLand, planDeployment } from './deploy';
import type { KnownEnemy } from './threat-map';

const have = !!loadOriginalDisks() && haveOriginalGame('whitestoneMoving');
const GUNTHAR = 3, ZHAKAR = 24, PALANTHUS = 15, CAERGOTH = 1;
const BASE: [number, number] = [38, 12];
const none = () => 0;

describe.skipIf(!have)('deploying a new ally', () => {
  it("Gunthar: its fleets to (6, 24), its units to be shipped beside them at (5, 24) as stacking allows; the garrison holds the capital", () => {
    const { s, t } = emptyBoard();
    const cap: [number, number] = [3, 24];
    const fleets = [40, 41].map((slot) => put(s, t, WHITESTONE, slot, 3, 24, UnitType.Fleet, GUNTHAR, { troops: 20 }));
    const foot = [42, 43, 44].map((slot) => put(s, t, WHITESTONE, slot, 3, 24, UnitType.Infantry, GUNTHAR, { troops: 180 }));
    const leader = put(s, t, WHITESTONE, 45, 4, 24, UnitType.Leader, GUNTHAR);
    const units = [...fleets, ...foot, leader];
    const plan = planDeployment({ s, t, viewer: WHITESTONE, nation: GUNTHAR, units, role: 'march', threatened: false, threat: none,
      garrison: foot[0], capital: cap, base: BASE, spec: { fleets: [[6, 24]], ferried: [[5, 24]] } });
    for (const f of fleets) expect(plan.get(f)).toEqual([6, 24]);
    expect(plan.get(foot[0]!)).toEqual(cap);
    // (5, 24) is forest: room for two big units, and the leader.
    expect(plan.get(foot[1]!)).toEqual([5, 24]);
    expect(plan.get(foot[2]!)).toEqual([5, 24]);
    expect(plan.get(leader)).toEqual([5, 24]);
  });

  it('Zhakar: two dwarves to its north tunnel entrance, the griffons to the mountains; the garrison stays', () => {
    const { s, t } = emptyBoard();
    const cap = [CAPITALS.flat()[ZHAKAR * 2]!, CAPITALS.flat()[ZHAKAR * 2 + 1]!] as [number, number];
    expect(countryAt(s, cap[0], cap[1])).toBe(ZHAKAR);
    const dwarves = [40, 41, 42].map((slot) => put(s, t, WHITESTONE, slot, cap[0], cap[1], UnitType.Infantry, ZHAKAR, { troops: 150, race: 12 }));
    const griffons = [43, 44].map((slot) => put(s, t, WHITESTONE, slot, cap[0], cap[1], UnitType.Griffon, ZHAKAR, { troops: 120 }));
    const plan = planDeployment({ s, t, viewer: WHITESTONE, nation: ZHAKAR, units: [...dwarves, ...griffons], role: 'zhakar', threatened: false,
      threat: none, garrison: dwarves[0], capital: cap, base: BASE,
      spec: { groups: [{ types: [UnitType.Infantry], count: 2, at: [[41, 25]] }, { types: [UnitType.Griffon], at: [[40, 25], [40, 26]] }] } });
    expect(plan.get(dwarves[0]!)).toEqual(cap);
    expect(plan.get(dwarves[1]!)).toEqual([41, 25]);
    expect(plan.get(dwarves[2]!)).toEqual([41, 25]);
    for (const g of griffons) expect([[40, 25], [40, 26]]).toContainEqual(plan.get(g));
  });

  it("a marching unit goes to the square of its country nearest the base (by its own way there, or as the crow flies)", () => {
    const { s, t } = emptyBoard();
    const cap = [CAPITALS.flat()[PALANTHUS * 2]!, CAPITALS.flat()[PALANTHUS * 2 + 1]!] as [number, number];
    const u = put(s, t, WHITESTONE, 40, cap[0], cap[1], UnitType.Infantry, PALANTHUS, { troops: 180 });
    const plan = planDeployment({ s, t, viewer: WHITESTONE, nation: PALANTHUS, units: [u], role: 'march', threatened: false, threat: none,
      capital: cap, base: BASE });
    const to = plan.get(u)!;
    expect(countryAt(s, to[0], to[1])).toBe(PALANTHUS);
    // (On turn 8 the nations between are neutral, closed: nearest as the crow flies, then.)
    const field = reach(s, t, moverOf(s, u), BASE[0], BASE[1], 300);
    expect(field.opLeft(cap[0], cap[1])).toBe(-1);
    const d = (q: [number, number]) => Math.max(Math.abs(q[0] - BASE[0]), Math.abs(q[1] - BASE[1]));
    expect(d(to)).toBeLessThan(d(cap));
  });

  it('threatened, the military units go to the forts, the most threatened first', () => {
    const { s, t } = emptyBoard();
    const cap = [CAPITALS.flat()[PALANTHUS * 2]!, CAPITALS.flat()[PALANTHUS * 2 + 1]!] as [number, number];
    // Off the capital, on open ground in Palanthus.
    let open: [number, number] | undefined;
    for (let y = 0; y <= t.maxY && !open; y++) for (let x = 0; x <= t.maxX && !open; x++) {
      if (countryAt(s, x, y) === PALANTHUS && terrainAt(s, x, y) === Terrain.Grassland) open = [x, y];
    }
    const u = put(s, t, WHITESTONE, 40, open![0], open![1], UnitType.Infantry, PALANTHUS, { troops: 180 });
    const plan = planDeployment({ s, t, viewer: WHITESTONE, nation: PALANTHUS, units: [u], role: 'march', threatened: true, threat: none,
      capital: cap, base: BASE });
    const to = plan.get(u)!;
    expect(isFort(terrainAt(s, to[0], to[1]))).toBe(true);
    expect(countryAt(s, to[0], to[1])).toBe(PALANTHUS);
  });

  it("a front nation's units go to the front's squares in their country (strong points first), never towards the base", () => {
    const { s, t } = emptyBoard();
    const cap = CAPITALS[PALANTHUS]!;
    // A front through Palanthus: two of its squares (not the capital).
    const mine: [number, number][] = [];
    for (let y = 0; y <= t.maxY && mine.length < 2; y++) for (let x = 0; x <= t.maxX && mine.length < 2; x++) {
      if (countryAt(s, x, y) === PALANTHUS && terrainAt(s, x, y) === Terrain.Grassland && (x !== cap[0] || y !== cap[1])) mine.push([x, y]);
    }
    const u = put(s, t, WHITESTONE, 40, cap[0], cap[1], UnitType.Infantry, PALANTHUS, { troops: 180 });
    const v = put(s, t, WHITESTONE, 41, cap[0], cap[1], UnitType.Infantry, PALANTHUS, { troops: 180 });
    const plan = planDeployment({ s, t, viewer: WHITESTONE, nation: PALANTHUS, units: [u, v], role: 'march', threatened: false, threat: none,
      capital: cap, base: BASE, front: [[60, 40], ...mine] });
    expect(mine).toContainEqual(plan.get(u));
    expect(mine).toContainEqual(plan.get(v));
  });

  it("a front nation whose country holds none of the line (Caergoth): as near the line as its country allows, the garrison staying", () => {
    const { s, t } = emptyBoard();
    const cap = CAPITALS[CAERGOTH]!;
    const line: [number, number] = [27, 20]; // (Kaolyn's)
    expect(countryAt(s, ...line)).not.toBe(CAERGOTH);
    const ws = Array.from({ length: 180 }, (_, i) => i).filter((i) => s.peek(SL + i + WHITESTONE * 180) !== 255);
    const foot = ws.slice(0, 3).map((slot) => put(s, t, WHITESTONE, slot, cap[0], cap[1], UnitType.Infantry, CAERGOTH, { troops: 150 }));
    const horse = ws.slice(3, 5).map((slot) => put(s, t, WHITESTONE, slot, cap[0] + 1, cap[1], UnitType.Cavalry, CAERGOTH, { troops: 100 }));
    const leader = put(s, t, WHITESTONE, ws[5]!, cap[0], cap[1], UnitType.Leader, CAERGOTH);
    const plan = planDeployment({ s, t, viewer: WHITESTONE, nation: CAERGOTH, units: [...foot, ...horse, leader], role: 'march', threatened: false,
      threat: none, garrison: foot[0], capital: cap, base: BASE, front: [line], nearLine: [line] });
    expect(plan.get(foot[0]!)).toEqual(cap);
    const d = (q: [number, number]) => Math.max(Math.abs(q[0] - line[0]), Math.abs(q[1] - line[1]));
    // (Caergoth's nearest square to (27, 20) is 3 from it, (24, 23); the capital is 7.)
    for (const u of [...foot.slice(1), ...horse, leader]) {
      const to = plan.get(u)!;
      expect(countryAt(s, to[0], to[1])).toBe(CAERGOTH);
      expect(d(to)).toBeLessThanOrEqual(4);
    }
    // (No line held yet: `front` empty, the set's lines given: as near the nearest of them.)
    const lines: [number, number][] = [[34, 17], line, [26, 23]];
    const first = planDeployment({ s, t, viewer: WHITESTONE, nation: CAERGOTH, units: [...foot, ...horse, leader], role: 'march', threatened: false,
      threat: none, garrison: foot[0], capital: cap, base: BASE, front: [], nearLine: lines });
    const dLines = (q: [number, number]) => Math.min(...lines.map((l) => Math.max(Math.abs(q[0] - l[0]), Math.abs(q[1] - l[1]))));
    expect(first.get(foot[0]!)).toEqual(cap);
    for (const u of [...foot.slice(1), ...horse, leader]) expect(dLines(first.get(u)!)).toBeLessThanOrEqual(3);
    // Joined by war (role 'defend'), or the enemy near (enemyNearLand): the forts, as before.
    const war = planDeployment({ s, t, viewer: WHITESTONE, nation: CAERGOTH, units: [...foot, ...horse, leader], role: 'defend', threatened: false,
      threat: none, garrison: foot[0], capital: cap, base: BASE, front: [line], nearLine: [line] });
    expect(war.get(foot[1]!)).toEqual(cap);
    const enemy = planDeployment({ s, t, viewer: WHITESTONE, nation: CAERGOTH, units: [...foot, ...horse, leader], role: 'march', threatened: false,
      threat: none, garrison: foot[0], capital: cap, base: BASE, front: [line], nearLine: [line], enemyNear: true });
    expect(enemy.get(foot[1]!)).toEqual(cap);
    // (Without the strategy's option, the forts, as before: the infantry stay in the capital.)
    const old = planDeployment({ s, t, viewer: WHITESTONE, nation: CAERGOTH, units: [...foot, ...horse, leader], role: 'march', threatened: false,
      threat: none, garrison: foot[0], capital: cap, base: BASE, front: [line] });
    expect(old.get(foot[1]!)).toEqual(cap);
  });

  it("the enemy near a nation's land: a ground unit that could attack it next turn, or a dragon beside it now (not one that could fly there)", () => {
    const { s, t } = emptyBoard();
    const hl = Array.from({ length: 180 }, (_, i) => i).filter((i) => s.peek(SL + i) !== 255);
    let n = 0;
    const enemy = (x: number, y: number, type: UnitType): KnownEnemy =>
      ({ unit: put(s, t, HIGHLORD, hl[n++]!, x, y, type, NERAKA, { troops: 200, op: type === UnitType.Dragon ? 24 : 12 }), x, y, op: type === UnitType.Dragon ? 24 : 12, strength: 400, type });
    const near = (...es: KnownEnemy[]) => enemyNearLand(s, t, CAERGOTH, es, WHITESTONE);
    // (Off Caergoth's land: (25, 23) beside its (24, 23), (28, 21) four squares from it, (60, 10) far off.)
    const beside: [number, number] = [25, 23], off: [number, number] = [28, 21];
    expect(countryAt(s, ...beside)).not.toBe(CAERGOTH);
    expect(countryAt(s, 24, 23)).toBe(CAERGOTH);
    expect(countryAt(s, ...off)).not.toBe(CAERGOTH);
    expect(near()).toBe(false);
    expect(near(enemy(...off, UnitType.Dragon))).toBe(false);
    expect(near(enemy(...beside, UnitType.Dragon))).toBe(true);
    expect(near(enemy(60, 10, UnitType.Infantry))).toBe(false);
    expect(near(enemy(...off, UnitType.Infantry))).toBe(true);
  });

  it("a nation on a front with loading squares (Gunthar) lines up to be shipped, not into its forts", () => {
    const { s, t } = emptyBoard();
    const cap: [number, number] = [3, 24];
    const foot = [42, 43, 44].map((slot) => put(s, t, WHITESTONE, slot, 3, 24, UnitType.Infantry, GUNTHAR, { troops: 180 }));
    const plan = planDeployment({ s, t, viewer: WHITESTONE, nation: GUNTHAR, units: foot, role: 'march', threatened: false, threat: none,
      garrison: foot[0], capital: cap, base: BASE, spec: { fleets: [[6, 24]], ferried: [[5, 24]] }, front: [[27, 20]] });
    expect(plan.get(foot[1]!)).toEqual([5, 24]);
    expect(plan.get(foot[2]!)).toEqual([5, 24]);
  });

  it("Palanthus (no front nation, attacked by sea): towards Vingaard, by the High Clerist's Tower, the garrison left behind", () => {
    const { s, t } = emptyBoard();
    const cap = CAPITALS[PALANTHUS]!;
    const [g, ...rest] = [40, 41, 42, 43, 44].map((slot) => put(s, t, WHITESTONE, slot, cap[0], cap[1], UnitType.Infantry, PALANTHUS, { troops: 180 }));
    const plan = planDeployment({ s, t, viewer: WHITESTONE, nation: PALANTHUS, units: [g!, ...rest], role: 'march', threatened: false, threat: none,
      garrison: g, capital: cap, base: BASE, spec: { fleets: [[25, 9]], toward: [28, 16] }, front: [[27, 20]] });
    expect(plan.get(g!)).toEqual(cap);
    // All but the garrison on Palanthus's southern edge, beside the way to the tower at (25, 15).
    for (const u of rest) {
      const to = plan.get(u)!;
      expect(countryAt(s, to[0], to[1])).toBe(PALANTHUS);
      expect(Math.max(Math.abs(to[0] - 25), Math.abs(to[1] - 15))).toBeLessThanOrEqual(2);
    }
  });

  it("leadersWithTroops: a new ally's leader deploys onto a square of its troops, never alone", () => {
    const { s, t } = emptyBoard();
    const cap = CAPITALS[PALANTHUS]!;
    const ws = Array.from({ length: 180 }, (_, i) => i).filter((i) => s.peek(SL + i + WHITESTONE * 180) !== 255);
    // (A defending nation: its troops stay in the capital; module E set its leader down beside it, alone.)
    const beside = find(t, (x, y) => countryAt(s, x, y) === PALANTHUS && Math.max(Math.abs(x - cap[0]), Math.abs(y - cap[1])) === 1
      && terrainAt(s, x, y) === Terrain.Grassland);
    const foot = ws.slice(0, 3).map((slot) => put(s, t, WHITESTONE, slot, cap[0], cap[1], UnitType.Infantry, PALANTHUS, { troops: 180 }));
    const leader = put(s, t, WHITESTONE, ws[3]!, beside[0], beside[1], UnitType.Leader, PALANTHUS);
    const deploy = (leadersWithTroops: boolean) => planDeployment({ s, t, viewer: WHITESTONE, nation: PALANTHUS, units: [...foot, leader], role: 'defend',
      threatened: false, threat: none, garrison: foot[0], capital: cap, base: BASE, leadersWithTroops });
    expect(deploy(false).get(leader)).toBeUndefined(); // (left alone where it was)
    expect(deploy(true).get(leader)).toEqual(cap);
  });
});
