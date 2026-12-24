// Each nation's role (docs/whitestone-strategy.md, priority 1), and where defending units
// dig in.

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame } from '../test-support/original-game';
import { countryAt, terrainAt } from '../engine/state/map';
import { UnitType } from '../engine/state/units';
import { TU } from '../engine/state/block';
import { terrainBonus } from '../rules/combat/model';
import { emptyBoard, find, HIGHLORD, NERAKA, put, WHITESTONE } from './test-board';
import { CAPITALS, capitalBesieged, capitalGarrison, defensivePosition, homeUnderThreat, nearThreatMap, roleOf } from './roles';
import { type KnownEnemy, threatMap } from './threat-map';

const have = !!loadOriginalDisks() && haveOriginalGame('whitestoneMoving');
const [GUNTHAR, KAOLYN, VINGAARD, SOLANTHUS, THROTYL, LEMISH, SILVANESTI, ZHAKAR, PALANTHUS] = [3, 5, 23, 19, 22, 9, 18, 24, 15];

describe('nation roles', () => {
  it('the western nations march; Kaolyn and those joined by a declaration of war defend', () => {
    const none = new Set<number>();
    expect(roleOf(GUNTHAR, none)).toBe('march');
    expect(roleOf(SOLANTHUS, none)).toBe('march');
    expect(roleOf(PALANTHUS, none)).toBe('march');
    expect(roleOf(KAOLYN, none)).toBe('defend');
    expect(roleOf(VINGAARD, none)).toBe('defend');
    expect(roleOf(SILVANESTI, none)).toBe('delay');
    expect(roleOf(ZHAKAR, none)).toBe('zhakar');
    // Throtyl and Lemish march, unless they joined because the Highlord declared war.
    expect(roleOf(THROTYL, none)).toBe('march');
    expect(roleOf(LEMISH, none)).toBe('march');
    expect(roleOf(THROTYL, new Set([THROTYL]))).toBe('defend');
    expect(roleOf(LEMISH, new Set([LEMISH]))).toBe('defend');
    expect(roleOf(GUNTHAR, new Set([GUNTHAR]))).toBe('defend');
  });
});

describe.skipIf(!have)('digging in', () => {
  it("a defending unit goes to the strongest ground of its own country it can reach, and stays there", () => {
    const { s, t } = emptyBoard();
    s.poke(TU + 607 + VINGAARD, 50 + (s.peek(TU + 607 + VINGAARD) % 50)); // Vingaard allied to Whitestone
    // A Vingaard unit on open ground in Vingaard, with its fortified city near.
    const open = find(t, (x, y) => countryAt(s, x, y) === VINGAARD && terrainBonus(terrainAt(s, x, y)) === 0);
    const unit = put(s, t, WHITESTONE, 40, open[0], open[1], UnitType.Infantry, VINGAARD, { troops: 150, op: 6 });
    const map = threatMap(s, t, [], WHITESTONE);
    const to = defensivePosition(s, t, unit, open, map)!;
    expect(countryAt(s, to[0], to[1])).toBe(VINGAARD);
    expect(terrainBonus(terrainAt(s, to[0], to[1]))).toBeGreaterThan(0);
    // Once there, it stays.
    const there = put(s, t, WHITESTONE, 41, to[0], to[1], UnitType.Infantry, VINGAARD, { troops: 150, op: 6 });
    expect(defensivePosition(s, t, there, to, map)).toBeUndefined();
    // With no room left there (other moves planned into it), it goes elsewhere.
    const other = defensivePosition(s, t, unit, open, map, (x, y) => x !== to[0] || y !== to[1]);
    expect(other).not.toEqual(to);
  });

  it('a unit already in a fort stays there: Solanthus in its city does not leave for the Clerist Tower', () => {
    const { s, t } = emptyBoard();
    const city: [number, number] = [27, 20];
    expect(terrainAt(s, ...city)).toBe(18);
    expect(terrainAt(s, 25, 21)).toBe(16);
    const unit = put(s, t, WHITESTONE, 40, city[0], city[1], UnitType.Infantry, SOLANTHUS, { troops: 150, op: 6 });
    expect(defensivePosition(s, t, unit, city, threatMap(s, t, [], WHITESTONE))).toBeUndefined();
  });

  it("a nation's home is under threat when the enemy that could attack its strong places outweighs its garrison", () => {
    const { s, t } = emptyBoard();
    const fort = find(t, (x, y) => countryAt(s, x, y) === SOLANTHUS && terrainBonus(terrainAt(s, x, y)) >= 150);
    put(s, t, WHITESTONE, 40, fort[0], fort[1], UnitType.Infantry, SOLANTHUS, { troops: 150, quality: 3 });
    const near = find(t, (x, y) => Math.max(Math.abs(x - fort[0]), Math.abs(y - fort[1])) === 2 && terrainAt(s, x, y) === 0);
    const weak = put(s, t, HIGHLORD, 40, near[0], near[1], UnitType.Infantry, NERAKA, { troops: 60 });
    expect(homeUnderThreat(s, t, SOLANTHUS, threatMap(s, t, [{ unit: weak, x: near[0], y: near[1], op: 5, strength: 180 }], WHITESTONE), WHITESTONE)).toBe(false);
    const big = put(s, t, HIGHLORD, 41, near[0], near[1], UnitType.Infantry, NERAKA, { troops: 300 });
    const map = threatMap(s, t, [{ unit: weak, x: near[0], y: near[1], op: 5, strength: 180 }, { unit: big, x: near[0], y: near[1], op: 5, strength: 1500 }], WHITESTONE);
    expect(homeUnderThreat(s, t, SOLANTHUS, map, WHITESTONE)).toBe(true);
  });

  it("dragons count against a home only in or beside its country (they reach most of Ansalon in a turn)", () => {
    const { s, t } = emptyBoard();
    const fort = find(t, (x, y) => countryAt(s, x, y) === SOLANTHUS && terrainBonus(terrainAt(s, x, y)) >= 150);
    put(s, t, WHITESTONE, 40, fort[0], fort[1], UnitType.Infantry, SOLANTHUS, { troops: 150, quality: 3 });
    const besideLand = (x: number, y: number) => [-1, 0, 1].some((dy) => [-1, 0, 1].some((dx) => countryAt(s, x + dx, y + dy) === SOLANTHUS));
    const dist = (x: number, y: number) => Math.max(Math.abs(x - fort[0]), Math.abs(y - fort[1]));
    const far = find(t, (x, y) => dist(x, y) <= 6 && !besideLand(x, y));
    const beside = find(t, (x, y) => besideLand(x, y) && countryAt(s, x, y) !== SOLANTHUS && dist(x, y) <= 6);
    const dragon = (at: [number, number], slot: number): KnownEnemy =>
      ({ unit: put(s, t, HIGHLORD, slot, at[0], at[1], UnitType.Dragon, NERAKA, { troops: 1, op: 30 }), x: at[0], y: at[1], op: 30, strength: 1500 });
    const away = [dragon(far, 40)];
    expect(homeUnderThreat(s, t, SOLANTHUS, threatMap(s, t, away, WHITESTONE), WHITESTONE)).toBe(true);
    expect(homeUnderThreat(s, t, SOLANTHUS, nearThreatMap(s, t, SOLANTHUS, away, WHITESTONE), WHITESTONE)).toBe(false);
    expect(homeUnderThreat(s, t, SOLANTHUS, nearThreatMap(s, t, SOLANTHUS, [dragon(beside, 41)], WHITESTONE), WHITESTONE)).toBe(true);
  });
});

describe.skipIf(!have)('capitals', () => {
  it("each nation's capital, as the game's conquest check has it", () => {
    expect(CAPITALS[SOLANTHUS]).toEqual([27, 20]);
    expect(CAPITALS[VINGAARD]).toEqual([28, 16]);
    expect(CAPITALS[KAOLYN]).toEqual([26, 23]);
  });

  it('the garrison: the strongest unit already in the capital stays; else the strongest that can get there goes', () => {
    const { s, t } = emptyBoard();
    s.poke(TU + 607 + VINGAARD, 50 + (s.peek(TU + 607 + VINGAARD) % 50));
    const weak = put(s, t, WHITESTONE, 40, 28, 16, UnitType.Infantry, VINGAARD, { troops: 60, op: 6 });
    const strong = put(s, t, WHITESTONE, 41, 28, 16, UnitType.Infantry, VINGAARD, { troops: 200, op: 6 });
    const out = put(s, t, WHITESTONE, 42, 27, 15, UnitType.Infantry, VINGAARD, { troops: 300, op: 6 });
    expect(capitalGarrison(s, t, VINGAARD, [{ unit: weak, at: [28, 16] }, { unit: strong, at: [28, 16] }, { unit: out, at: [27, 15] }]))
      .toEqual({ unit: strong, from: [28, 16], to: [28, 16] });
    expect(capitalGarrison(s, t, VINGAARD, [{ unit: out, at: [27, 15] }])).toEqual({ unit: out, from: [27, 15], to: [28, 16] });
  });

  it("last turn's garrison stays while it is still in the capital, though a stronger unit is there (no shuffling)", () => {
    const { s, t } = emptyBoard();
    s.poke(TU + 607 + VINGAARD, 50 + (s.peek(TU + 607 + VINGAARD) % 50));
    const weak = put(s, t, WHITESTONE, 40, 28, 16, UnitType.Infantry, VINGAARD, { troops: 60, op: 6 });
    const strong = put(s, t, WHITESTONE, 41, 28, 16, UnitType.Infantry, VINGAARD, { troops: 200, op: 6 });
    const units = [{ unit: weak, at: [28, 16] as [number, number] }, { unit: strong, at: [28, 16] as [number, number] }];
    expect(capitalGarrison(s, t, VINGAARD, units, weak)).toEqual({ unit: weak, from: [28, 16], to: [28, 16] });
    // (Gone from the capital: the strongest there instead.)
    expect(capitalGarrison(s, t, VINGAARD, units.slice(1), weak)).toEqual({ unit: strong, from: [28, 16], to: [28, 16] });
  });
});

describe('a besieged capital', () => {
  it('any enemy next to the capital besieges it, dragons too (their intent is clear); one two squares off does not', () => {
    const near = [{ x: CAPITALS[LEMISH]![0] + 1, y: CAPITALS[LEMISH]![1], op: 30, strength: 90, type: UnitType.Dragon }];
    const far = [{ x: CAPITALS[LEMISH]![0] + 2, y: CAPITALS[LEMISH]![1], op: 30, strength: 90, type: UnitType.Dragon }];
    expect(capitalBesieged(LEMISH, near)).toBe(true);
    expect(capitalBesieged(LEMISH, far)).toBe(false);
  });
});
