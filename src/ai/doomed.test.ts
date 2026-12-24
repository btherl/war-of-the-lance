// A doomed defence: a remote nation that can't be held (Silvanesti)
// delays and does what damage it can. A conquered nation's units are disbanded but for its
// fleets, so its land units count for little; a defender is surrounded (and fights at a
// third to two thirds) only when no neighbouring square holds its own units, so a fleet in
// the water by the capital (the moat), or a unit outside it, prevents that.

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame } from '../test-support/original-game';
import { SL, TU } from '../engine/state/block';
import { Terrain, terrainAt } from '../engine/state/map';
import { UnitType } from '../engine/state/units';
import { rndFrom } from '../site/simulate';
import { emptyBoard, HIGHLORD, NERAKA, put, WHITESTONE } from './test-board';
import type { KnownEnemy } from './threat-map';
import { threatMap } from './threat-map';
import { planDoomed, SILVANESTI_PLACES } from './doomed';
import { CAPITALS } from './roles';
import { moverOf, reach } from './reach';

const have = !!loadOriginalDisks() && haveOriginalGame('whitestoneMoving');
const SILVANESTI = 18;
const CAPITAL = SILVANESTI_PLACES[0]!;

function board() {
  const { s, t } = emptyBoard();
  s.poke(TU, 10);
  s.poke(TU + 607 + SILVANESTI, 50 + (s.peek(TU + 607 + SILVANESTI) % 50));
  const garrison = [40, 41, 42].map((slot) => put(s, t, WHITESTONE, slot, CAPITAL[0], CAPITAL[1], UnitType.Infantry, SILVANESTI, { troops: 200, quality: 3, op: 6 }));
  const fleet = put(s, t, WHITESTONE, 43, 48, 41, UnitType.Fleet, SILVANESTI, { troops: 23, quality: 3, op: 39 });
  const griffon = put(s, t, WHITESTONE, 44, 49, 41, UnitType.Griffon, SILVANESTI, { troops: 240, quality: 1, op: 8 });
  return { s, t, garrison, fleet, griffon };
}
const water = (s: Parameters<typeof terrainAt>[0], x: number, y: number) => [Terrain.River, Terrain.Coast, Terrain.Sea].includes(terrainAt(s, x, y));

describe.skipIf(!have)('a doomed defence', () => {
  it('the moat: a fleet goes into the water next to the capital', () => {
    const { s, t, garrison, fleet, griffon } = board();
    const plan = planDoomed({ s, t, viewer: WHITESTONE, places: SILVANESTI_PLACES, units: [...garrison, fleet, griffon], enemies: [], rnd: rndFrom(1),
      params: { moat: true, outside: false, hunt: false } });
    const m = plan.moves.find((x) => x.unit === fleet)!;
    expect(m).toBeDefined();
    expect(Math.max(Math.abs(m.to[0] - CAPITAL[0]), Math.abs(m.to[1] - CAPITAL[1]))).toBe(1);
    expect(water(s, ...m.to)).toBe(true);
    // The garrison stays in the capital.
    for (const g of garrison) expect(plan.moves.find((x) => x.unit === g)).toBeUndefined();
  });

  it('the hunt: the griffons go for a lone dragon stack within reach', () => {
    const { s, t, garrison, fleet, griffon } = board();
    const r = reach(s, t, moverOf(s, griffon), 49, 41, 8);
    // An open square 2–4 from the griffons that they can get next to.
    let at: [number, number] | undefined;
    for (let y = 30; y <= 46 && !at; y++) for (let x = 38; x <= 56; x++) {
      const d = Math.max(Math.abs(x - 49), Math.abs(y - 41));
      if (d < 2 || d > 4 || terrainAt(s, x, y) !== Terrain.Grassland) continue;
      let next = false;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && r.canEnd(x + dx, y + dy)) next = true;
      if (next) { at = [x, y]; break; }
    }
    expect(at).toBeDefined();
    const dragon = put(s, t, HIGHLORD, 40, at![0], at![1], UnitType.Dragon, NERAKA, { troops: 3 });
    const enemies: KnownEnemy[] = [{ unit: dragon, x: at![0], y: at![1], op: 12, strength: 600 }];
    const plan = planDoomed({ s, t, viewer: WHITESTONE, places: SILVANESTI_PLACES, units: [...garrison, fleet, griffon], enemies, rnd: rndFrom(2),
      params: { moat: false, outside: false, hunt: true } });
    expect(plan.attacks.map((a) => a.unit)).toContain(griffon);
    expect(plan.attacks.find((a) => a.unit === griffon)!.target).toEqual(at);
    void threatMap;
  });

  /** An open square 2–4 from (49, 41) that the board's griffons can get next to. */
  function huntSquare(s: Parameters<typeof terrainAt>[0], t: ReturnType<typeof board>['t'], griffon: number): [number, number] {
    const r = reach(s, t, moverOf(s, griffon), 49, 41, 8);
    for (let y = 30; y <= 46; y++) for (let x = 38; x <= 56; x++) {
      const d = Math.max(Math.abs(x - 49), Math.abs(y - 41));
      if (d < 2 || d > 4 || terrainAt(s, x, y) !== Terrain.Grassland) continue;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && r.canEnd(x + dx, y + dy)) return [x, y];
    }
    throw new Error('no square to hunt');
  }
  const FLIERS = { moat: false, outside: false, hunt: true, fliers: { maxLone: 40 }, station: true };

  it('the hunt by recon: the griffons leave alone a stack that recon shows to be big', () => {
    const { s, t, garrison, fleet, griffon } = board();
    const at = huntSquare(s, t, griffon);
    const inf = put(s, t, HIGHLORD, 40, at[0], at[1], UnitType.Infantry, NERAKA, { troops: 200 });
    const dragon = put(s, t, HIGHLORD, 41, at[0], at[1], UnitType.Dragon, NERAKA, { troops: 3 });
    const enemies: KnownEnemy[] = [{ unit: inf, x: at[0], y: at[1], op: 6, strength: 600, type: UnitType.Infantry }, { unit: dragon, x: at[0], y: at[1], op: 12, strength: 600, type: UnitType.Dragon }];
    const plan = planDoomed({ s, t, viewer: WHITESTONE, places: SILVANESTI_PLACES, units: [...garrison, fleet, griffon], enemies, rnd: rndFrom(2),
      recon: (x, y) => (x === at[0] && y === at[1] ? 210 : undefined), params: FLIERS });
    expect(plan.attacks).toEqual([]);
  });

  it('the hunt by recon: the griffons go for a lone unit that recon shows to be weak, though a typical one would not be', () => {
    const { s, t, garrison, fleet, griffon } = board();
    const at = huntSquare(s, t, griffon);
    const inf = put(s, t, HIGHLORD, 40, at[0], at[1], UnitType.Infantry, NERAKA, { troops: 20 });
    const enemies: KnownEnemy[] = [{ unit: inf, x: at[0], y: at[1], op: 6, strength: 450, type: UnitType.Infantry }];
    const plan = planDoomed({ s, t, viewer: WHITESTONE, places: SILVANESTI_PLACES, units: [...garrison, fleet, griffon], enemies, rnd: rndFrom(2),
      recon: (x, y) => (x === at[0] && y === at[1] ? 24 : undefined), params: FLIERS });
    expect(plan.attacks.find((a) => a.unit === griffon)?.target).toEqual(at);
  });

  it('on station: a griffon with nothing to hunt leaves the capital for a square outside, a square clear of every enemy', () => {
    const { s, t, garrison, fleet } = board();
    const griffon = put(s, t, WHITESTONE, 44, CAPITAL[0], CAPITAL[1], UnitType.Griffon, SILVANESTI, { troops: 240, quality: 1, op: 8 });
    const at = huntSquare(s, t, griffon);
    const inf = put(s, t, HIGHLORD, 40, at[0], at[1], UnitType.Infantry, NERAKA, { troops: 200 });
    const enemies: KnownEnemy[] = [{ unit: inf, x: at[0], y: at[1], op: 6, strength: 600, type: UnitType.Infantry }];
    const plan = planDoomed({ s, t, viewer: WHITESTONE, places: SILVANESTI_PLACES, units: [...garrison, fleet, griffon], enemies, rnd: rndFrom(2),
      recon: (x, y) => (x === at[0] && y === at[1] ? 210 : undefined), params: FLIERS });
    expect(plan.attacks).toEqual([]);
    expect(plan.used.has(griffon)).toBe(true);
    const to = plan.moves.find((m) => m.unit === griffon)!.to;
    expect(SILVANESTI_PLACES.some((q) => q[0] === to[0] && q[1] === to[1])).toBe(false);
    expect(CAPITALS.some((q) => q[0] === to[0] && q[1] === to[1])).toBe(false);
    expect(Math.max(Math.abs(to[0] - at[0]), Math.abs(to[1] - at[1]))).toBeGreaterThanOrEqual(2);
    expect(reach(s, t, moverOf(s, griffon), CAPITAL[0], CAPITAL[1], 8).canEnd(to[0], to[1])).toBe(true);
  });

  it('interception: a fleet not in the moat sails next to an enemy fleet it can take on', () => {
    const { s, t, garrison, fleet, griffon } = board();
    const r = reach(s, t, moverOf(s, fleet), 48, 41, 39);
    let at: [number, number] | undefined;
    for (let y = 30; y <= 47 && !at; y++) for (let x = 44; x <= 62; x++) {
      const d = Math.max(Math.abs(x - 48), Math.abs(y - 41));
      if (d < 3 || d > 6 || terrainAt(s, x, y) !== Terrain.Sea) continue;
      let next = false;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && r.canEnd(x + dx, y + dy)) next = true;
      if (next) { at = [x, y]; break; }
    }
    const enemy = put(s, t, HIGHLORD, 40, at![0], at![1], UnitType.Fleet, 8, { troops: 12, quality: 5 });
    const enemies: KnownEnemy[] = [{ unit: enemy, x: at![0], y: at![1], op: 30, strength: 36, type: UnitType.Fleet }];
    const plan = planDoomed({ s, t, viewer: WHITESTONE, places: SILVANESTI_PLACES, units: [...garrison, fleet, griffon], enemies, rnd: rndFrom(4),
      params: { moat: false, outside: false, hunt: false, intercept: 0.5 } });
    const m = plan.moves.find((x) => x.unit === fleet)!;
    expect(m).toBeDefined();
    expect(Math.max(Math.abs(m.to[0] - at![0]), Math.abs(m.to[1] - at![1]))).toBe(1);
  });

  it('a moat for every place: one fleet next to the capital, another next to another place', () => {
    const { s, t, garrison, fleet, griffon } = board();
    // The second fleet out at sea, 3 or more from every place.
    let out: [number, number] | undefined;
    for (let y = 34; y <= 46 && !out; y++) for (let x = 50; x <= 60; x++) {
      if (terrainAt(s, x, y) !== Terrain.Sea) continue;
      if (SILVANESTI_PLACES.every((p) => Math.max(Math.abs(p[0] - x), Math.abs(p[1] - y)) >= 3)) { out = [x, y]; break; }
    }
    const second = put(s, t, WHITESTONE, 45, out![0], out![1], UnitType.Fleet, SILVANESTI, { troops: 23, quality: 3, op: 39 });
    const plan = planDoomed({ s, t, viewer: WHITESTONE, places: SILVANESTI_PLACES, units: [...garrison, fleet, second, griffon], enemies: [], rnd: rndFrom(5),
      params: { moat: true, moatAll: true, outside: false, hunt: false } });
    const start = new Map<number, [number, number]>([[fleet, [48, 41]], [second, out!]]);
    const where = (u: number): [number, number] => plan.moves.find((m) => m.unit === u)?.to ?? start.get(u)!;
    const guards = (sq: [number, number]) => SILVANESTI_PLACES.findIndex((p) => Math.max(Math.abs(p[0] - sq[0]), Math.abs(p[1] - sq[1])) === 1);
    const a = guards(where(fleet)), b = guards(where(second));
    expect([a, b]).toContain(0);
    expect(a).toBeGreaterThanOrEqual(0);
    expect(b).toBeGreaterThanOrEqual(0);
    expect(a).not.toBe(b);
  });

  it('standing: no moat, no hunt; the fleet and griffons are left alone', () => {
    const { s, t, garrison, fleet, griffon } = board();
    const plan = planDoomed({ s, t, viewer: WHITESTONE, places: SILVANESTI_PLACES, units: [...garrison, fleet, griffon], enemies: [], rnd: rndFrom(3),
      params: { moat: false, outside: false, hunt: false } });
    expect(plan.moves.find((x) => x.unit === fleet || x.unit === griffon)).toBeUndefined();
    expect(plan.attacks).toEqual([]);
  });

  /** The board's three infantry in the capital, two more in the fortress (43, 37) and one strayed to the tower (47, 41). */
  function posted() {
    const b = board();
    // Three slots holding units (some slots are empty: 255), not the board's.
    const [s1, s2, s3] = Array.from({ length: 180 }, (_, i) => i).filter((sl) => (sl < 40 || sl > 44) && b.s.peek(SL + sl + 180) !== 255);
    const fort = [s1!, s2!].map((slot) => put(b.s, b.t, WHITESTONE, slot, 43, 37, UnitType.Infantry, SILVANESTI, { troops: 190, quality: 3, op: 6 }));
    const stray = put(b.s, b.t, WHITESTONE, s3!, 47, 41, UnitType.Infantry, SILVANESTI, { troops: 190, quality: 3, op: 6 });
    return { ...b, infantry: [...b.garrison, ...fort, stray], stray };
  }
  const POSTS = { moat: false, outside: false, hunt: false, holdNear: true,
    posts: [{ at: CAPITAL, count: 3 }, { at: [43, 37] as [number, number], count: 2 }, { at: [49, 41] as [number, number], count: 1 }] };

  it('posts: 3 infantry in the capital, 2 in the northwest fortress, 1 in the southeast tower', () => {
    const { s, t, infantry, stray } = posted();
    const plan = planDoomed({ s, t, viewer: WHITESTONE, places: SILVANESTI_PLACES, units: infantry, enemies: [], rnd: rndFrom(4), params: POSTS });
    expect(plan.moves).toEqual([{ unit: stray, from: [47, 41], to: [49, 41] }]);
    for (const u of infantry) expect(plan.used.has(u)).toBe(true);
  });

  it('posts: with enemy infantry within a turn, no infantry moves; they stand', () => {
    const { s, t, infantry } = posted();
    let at: [number, number] | undefined;
    for (let y = 38; y <= 46 && !at; y++) for (let x = 42; x <= 54; x++) {
      const d = Math.max(Math.abs(x - 47), Math.abs(y - 41));
      if (d >= 3 && d <= 4 && terrainAt(s, x, y) === Terrain.Grassland) { at = [x, y]; break; }
    }
    const enemy = put(s, t, HIGHLORD, 40, at![0], at![1], UnitType.Infantry, NERAKA, { troops: 200 });
    const enemies: KnownEnemy[] = [{ unit: enemy, x: at![0], y: at![1], op: 12, strength: 450 }];
    expect(threatMap(s, t, enemies, WHITESTONE).attackers(47, 41).length).toBeGreaterThan(0);
    const plan = planDoomed({ s, t, viewer: WHITESTONE, places: SILVANESTI_PLACES, units: infantry, enemies, rnd: rndFrom(4), params: POSTS });
    expect(plan.moves).toEqual([]);
    for (const u of infantry) expect(plan.used.has(u)).toBe(true);
  });

  it("its fleets never leave (they delay Silvanesti's fall): one with no part stays near home, one far off sails back", () => {
    const { s, t, garrison, fleet, griffon } = board();
    const dist = (a: [number, number], b: [number, number]) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
    let near: [number, number] | undefined;
    for (let y = 34; y <= 46 && !near; y++) for (let x = 44; x <= 54; x++) {
      if (water(s, x, y) && dist([x, y], CAPITAL) >= 3 && dist([x, y], CAPITAL) <= 6) { near = [x, y]; break; }
    }
    // Two slots holding units (some slots are empty: 255), not the board's.
    const [a, b] = Array.from({ length: 180 }, (_, i) => i).filter((sl) => (sl < 40 || sl > 44) && s.peek(SL + sl + 180) !== 255);
    const spare = put(s, t, WHITESTONE, a!, near![0], near![1], UnitType.Fleet, SILVANESTI, { troops: 23, quality: 3, op: 39 });
    const far = put(s, t, WHITESTONE, b!, 38, 5, UnitType.Fleet, SILVANESTI, { troops: 23, quality: 3, op: 39 });
    const plan = planDoomed({ s, t, viewer: WHITESTONE, places: SILVANESTI_PLACES, units: [...garrison, fleet, spare, far, griffon], enemies: [], rnd: rndFrom(2),
      params: { moat: true, outside: false, hunt: false, home: 6 } });
    expect(plan.used.has(spare)).toBe(true);
    expect(plan.moves.find((m) => m.unit === spare)).toBeUndefined();
    expect(plan.used.has(far)).toBe(true);
    const to = plan.moves.find((m) => m.unit === far)!.to;
    expect(dist(to, CAPITAL)).toBeLessThan(dist([38, 5], CAPITAL));
  });
});
