// The forward base's defence (docs/whitestone-strategy.md, priority 3): hold when strong
// enough, fall back to stronger, safer ground before being weakened and surrounded.
// Scenarios at the base's fortified city (38, 12) on the corridor north of Throtyl.

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame } from '../test-support/original-game';
import { Terrain, terrainAt, countryAt, NO_COUNTRY } from '../engine/state/map';
import { readUnit, UnitType } from '../engine/state/units';
import type { StateBlock } from '../engine/state/block';
import { emptyBoard, HIGHLORD, NERAKA, put, WHITESTONE } from './test-board';
import { type KnownEnemy, threatMap } from './threat-map';
import { assessBase } from './base-defence';
import { rndFrom } from '../site/simulate';
import type { MapTablesApi as MapTables } from '../engine/api';

const have = !!loadOriginalDisks() && haveOriginalGame('whitestoneMoving');
const CITY: [number, number] = [38, 12];
const SOLANTHUS = 19;
const ownBaseOp = () => 4;

/** Open, unowned land squares at a given distance from the city, east of it. */
function landNear(s: StateBlock, t: MapTables, d: number): [number, number][] {
  const out: [number, number][] = [];
  for (let y = CITY[1] - d; y <= CITY[1] + d; y++) for (let x = CITY[0]; x <= CITY[0] + d; x++) {
    if (Math.max(Math.abs(x - CITY[0]), Math.abs(y - CITY[1])) !== d || x > t.maxX || y < 0 || y > t.maxY) continue;
    const ter = terrainAt(s, x, y);
    if ((ter === Terrain.Grassland || ter === Terrain.Steppe) && countryAt(s, x, y) === NO_COUNTRY) out.push([x, y]);
  }
  return out;
}

/** A Highlord unit placed and described as the AI would believe it (true strength). */
function enemy(s: StateBlock, t: MapTables, slot: number, at: [number, number], type: UnitType, troops: number, op: number): KnownEnemy {
  const unit = put(s, t, HIGHLORD, slot, at[0], at[1], type, NERAKA, { troops });
  const q = readUnit(s, unit).quality;
  return { unit, x: at[0], y: at[1], op, strength: type === UnitType.Dragon ? troops * 200 : troops * Math.max(1, q) };
}

describe.skipIf(!have)('the base defence', () => {
  it('holds a strong garrison against a weak threat', () => {
    const { s, t } = emptyBoard();
    for (const slot of [40, 41, 42]) put(s, t, WHITESTONE, slot, CITY[0], CITY[1], UnitType.Infantry, SOLANTHUS, { troops: 220, quality: 4 });
    const near = landNear(s, t, 3)[0]!;
    const enemies = [enemy(s, t, 40, near, UnitType.Infantry, 120, 5)];
    const r = assessBase({ s, t, viewer: WHITESTONE, squares: [CITY], enemies, ownBaseOp, rnd: rndFrom(1) });
    expect(r.squares[0]!.attackers).toBe(1);
    expect(r.hold).toBe(true);
    expect(r.squares[0]!.escape).toBe(true);
    expect(r.fallBackTo).toBeUndefined();
  });

  it('falls back from a weak garrison facing dragons and big stacks, to the least threatened ground', () => {
    const { s, t } = emptyBoard();
    put(s, t, WHITESTONE, 40, CITY[0], CITY[1], UnitType.Infantry, SOLANTHUS, { troops: 120 });
    const near = [...landNear(s, t, 3), ...landNear(s, t, 4)];
    expect(near.length).toBeGreaterThan(2);
    const enemies = [
      enemy(s, t, 40, near[0]!, UnitType.Dragon, 4, 20),
      enemy(s, t, 41, near[1]!, UnitType.Infantry, 250, 5),
      enemy(s, t, 42, near[1]!, UnitType.Infantry, 250, 5),
      enemy(s, t, 43, near[2]!, UnitType.Infantry, 250, 5),
    ];
    const r = assessBase({ s, t, viewer: WHITESTONE, squares: [CITY], enemies, ownBaseOp, rnd: rndFrom(2) });
    expect(r.hold).toBe(false);
    expect(r.squares[0]!.expectedLossShare).toBeGreaterThan(0.3);
    const to = r.fallBackTo!;
    expect(to).toBeDefined();
    // The dragon can reach anywhere the garrison can get to this turn; the infantry can't.
    const map = threatMap(s, t, enemies, WHITESTONE);
    expect(map.strength(to[0], to[1])).toBeLessThan(map.strength(...CITY) / 2);
    expect(map.attackers(to[0], to[1]).every((e) => readUnit(s, e.unit!).type === UnitType.Dragon)).toBe(true);
  });
});

describe.skipIf(!have)('the base defence, when it would be cut off', () => {
  it('a garrison strong enough to win still falls back if it would be surrounded', () => {
    const { s, t } = emptyBoard();
    for (const slot of [40, 41, 42]) put(s, t, WHITESTONE, slot, CITY[0], CITY[1], UnitType.Infantry, SOLANTHUS, { troops: 220, quality: 4 });
    // Small, fast cavalry units all round, two or three squares out.
    const ring: [number, number][] = [];
    for (let y = CITY[1] - 3; y <= CITY[1] + 3; y++) for (let x = CITY[0] - 3; x <= CITY[0] + 3; x++) {
      const d = Math.max(Math.abs(x - CITY[0]), Math.abs(y - CITY[1]));
      if (d < 2) continue;
      const ter = terrainAt(s, x, y);
      if ((ter === Terrain.Grassland || ter === Terrain.Steppe) && countryAt(s, x, y) === NO_COUNTRY) ring.push([x, y]);
    }
    expect(ring.length).toBeGreaterThan(5);
    const enemies = ring.slice(0, 8).map((at, i) => enemy(s, t, 40 + i, at, UnitType.Cavalry, 25, 12));
    const r = assessBase({ s, t, viewer: WHITESTONE, squares: [CITY], enemies, ownBaseOp, rnd: rndFrom(3) });
    expect(r.squares[0]!.expectedLossShare).toBeLessThan(0.3); // it would win the fight
    expect(r.squares[0]!.escape).toBe(false); // but no way out to safe ground
    expect(r.hold).toBe(false);
  });
});
