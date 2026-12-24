// The combat model, checked against docs/rules/combat.md (Part 3): isFortified, terrainBonus and
// postureLossPercent on every terrain and posture; the side bonus (the dragons' +30 first, items,
// fleets, leaders and wizards, the item 4 rule, the cap after each step); each strength step and
// its label, alone and in order, with strengthSteps' defaults; resolve's draws (counted with a
// recording rnd that refuses any draw past the expected ones, and probed position by position);
// a worked battle; the gnome, the orb, the fleets' rule, the losses, the spreading over the units
// (shares, citadels, fleets, armour, leaders and wizards, dragons, the retreat reduction, fatigue,
// experience, elimination), who retreats with the fix `retreat` both ways, the chance of attacking
// again; each default; empty lists and the throws; and a FAC-sensitive case for each formula that
// has one.

import { describe, expect, it } from 'vitest';
import { fac } from '../../engine/applesoft/fac';
import {
  isFortified, Item, postureLossPercent, Race, resolve, sideBonus, strengthSteps, terrainBonus, Terrain, UnitType,
} from './model';
import type { Battle, BattleResult, CombatUnit, StrengthBattle, StrengthStep, UnitResult } from './model';

// ---- Helpers ------------------------------------------------------------------------------------

const unit = (type: UnitType, troops: number, quality: number, more: Partial<CombatUnit> = {}): CombatUnit =>
  ({ type, troops, quality, ...more });
const inf = (troops: number, quality: number, more: Partial<CombatUnit> = {}) => unit(UnitType.Infantry, troops, quality, more);

const battle = (defenders: CombatUnit[], attackers: CombatUnit[], more: Partial<Battle> = {}): Battle =>
  ({ attacker: 0, attackers, defenders, terrain: Terrain.Grassland, defOrder: 1, attOrder: 1, ...more });

/** A recording rnd: gives the values in order and throws on any draw past them. */
function scripted(values: number[]) {
  let i = 0;
  const f = (): number => {
    if (i >= values.length) throw new Error(`draw ${i + 1}: only ${values.length} expected`);
    return values[i++]!;
  };
  return Object.assign(f, { count: () => i });
}

/** Resolves b with exactly these draws (a draw past them throws), checking all of them were made. */
function run(b: Battle, values: number[]): BattleResult {
  const rnd = scripted(values);
  const r = resolve(b, rnd);
  expect(rnd.count()).toBe(values.length);
  return r;
}

const same = (v: number, n: number): number[] => Array<number>(n).fill(v);

/** How many draws resolve makes for b with every draw v (up to 100). */
function drawsOf(b: Battle, v = 0.5): number {
  const rnd = scripted(same(v, 100));
  resolve(b, rnd);
  return rnd.count();
}

const SB = (more: Partial<StrengthBattle> = {}): StrengthBattle =>
  ({ attacker: 0, terrain: Terrain.Grassland, defOrder: 1, attOrder: 1, role: 1, ...more });
const labels = (steps: StrengthStep[]) => steps.map((s) => s.label);
const stepOf = (steps: StrengthStep[], prefix: string) => steps.find((s) => s.label.startsWith(prefix));
const last = (steps: StrengthStep[]) => steps[steps.length - 1]!.value;

const T = 'Troops × quality';
const T2 = 'Troops × quality ÷ 2 (pegasi and griffons)';
const OPEN = 'Open terrain (cavalry, pegasi, griffons, dragons): × 1.1';
const DUG0 = 'Dug in (fort level 0): + 1';

const D32 = (k: number) => k / 2 ** 32;

// Draws must be Applesoft numbers (whole multiples of 2^-32): these stand for 0.99, 0.9 and so on.
const P99 = 127 / 128;
const P97 = 31 / 32;
const P95 = 61 / 64;
const P947 = 485 / 512;
const P90 = 29 / 32;
const P76 = 49 / 64;
const P74 = 47 / 64;
const P70 = 45 / 64;
const P66 = 85 / 128;
const P60 = 19 / 32;
const P40 = 13 / 32;
const P10 = 3 / 32;

// ---- isFortified, terrainBonus, postureLossPercent ----------------------------------------------

describe('isFortified', () => {
  it('is true for 9, 10, 11, 12, 14, 15, 16 and 18 of the terrains 0 to 20', () => {
    const yes = [];
    for (let t = 0; t <= 20; t++) if (isFortified(t)) yes.push(t);
    expect(yes).toEqual([9, 10, 11, 12, 14, 15, 16, 18]);
  });
  it('is a range: whole or not, above 8 and below 19, never 13 or 17', () => {
    expect(isFortified(9.5)).toBe(true);
    expect(isFortified(8.5)).toBe(true);
    expect(isFortified(18.5)).toBe(true);
    expect(isFortified(8)).toBe(false);
    expect(isFortified(19)).toBe(false);
    expect(isFortified(13)).toBe(false);
    expect(isFortified(17)).toBe(false);
    expect(isFortified(-1)).toBe(false);
    expect(isFortified(100)).toBe(false);
  });
});

describe('terrainBonus', () => {
  it('follows the table for the terrains 0 to 20', () => {
    const want = [0, 30, 30, 30, 50, 150, 50, 0, 0, 150, 0, 0, 0, 0, 150, 300, 200, 0, 150, 0, 0];
    for (let t = 0; t <= 20; t++) expect(terrainBonus(t), `terrain ${t}`).toBe(want[t]);
  });
  it('is 0 for any other number', () => {
    for (const t of [-1, 21, 2.5, 15.5, 100]) expect(terrainBonus(t)).toBe(0);
  });
});

describe('postureLossPercent', () => {
  it('follows the table for the postures 0 to 8', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8].map(postureLossPercent)).toEqual([5, 20, 30, 10, 40, 100, 30, 100, 150]);
  });
  it('is 100 for any other number', () => {
    for (const p of [-1, 9, 2.5, 12]) expect(postureLossPercent(p)).toBe(100);
  });
});

// ---- sideBonus -----------------------------------------------------------------------------------

describe('sideBonus', () => {
  const leader = (rating: number, more: Partial<CombatUnit> = {}) => unit(UnitType.Leader, 1, 5, { rating, ...more });
  const wizard = (more: Partial<CombatUnit> = {}) => unit(UnitType.Wizard, 1, 5, more);
  const dragon = (troops: number, more: Partial<CombatUnit> = {}) => unit(UnitType.Dragon, troops, 3, more);

  it('is 0 for an empty list and for plain units', () => {
    expect(sideBonus([], false)).toBe(0);
    expect(sideBonus([], true)).toBe(0);
    expect(sideBonus([inf(100, 3), unit(UnitType.Cavalry, 50, 2)], false)).toBe(0);
  });
  it("adds 30 when the dragons attack and the list holds a dragon, whatever its troops", () => {
    expect(sideBonus([dragon(2)], true)).toBe(30);
    expect(sideBonus([dragon(0)], true)).toBe(30);
    expect(sideBonus([dragon(2), dragon(3)], true)).toBe(30);
    expect(sideBonus([dragon(2)], false)).toBe(0);
    expect(sideBonus([inf(10, 3)], true)).toBe(0);
  });
  it('adds the bonus items: 3, 5, 6, 8 and 13 +10, 7 +20, 4 +10 (at 19 or below)', () => {
    const bonus = (item: number) => sideBonus([inf(10, 3, { item })], false);
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14].map(bonus)).toEqual([0, 0, 0, 10, 10, 10, 10, 20, 10, 0, 0, 0, 0, 10, 0]);
  });
  it("ignores a fleet's item", () => {
    expect(sideBonus([unit(UnitType.Fleet, 10, 3, { item: Item.MedallionBanner })], false)).toBe(0);
    expect(sideBonus([unit(UnitType.Fleet, 10, 3, { item: Item.Medallion })], false)).toBe(0);
  });
  it('gives a banner (item 4) nothing when the bonus is above 19 before it', () => {
    // Leaders rated 9, 9 and 1 make 19; rated 9, 9 and 2 make 20.
    const at19 = [leader(9), leader(9), leader(1)];
    const at20 = [leader(9), leader(9), leader(2)];
    expect(sideBonus(at19, false)).toBe(19);
    expect(sideBonus([...at19, inf(10, 3, { item: Item.Banner })], false)).toBe(29);
    expect(sideBonus([...at20, inf(10, 3, { item: Item.Banner })], false)).toBe(20);
  });
  it("adds the dragons' +30 before any unit (so a banner after it adds nothing)", () => {
    expect(sideBonus([inf(10, 3, { item: Item.Banner }), dragon(1)], true)).toBe(30);
    expect(sideBonus([inf(10, 3, { item: Item.Banner }), dragon(1)], false)).toBe(10);
  });
  it('adds 30 for a wizard, and twice when it holds a bonus item, with the item', () => {
    expect(sideBonus([wizard()], false)).toBe(30);
    expect(sideBonus([wizard({ item: Item.Medallion })], false)).toBe(70);
    expect(sideBonus([wizard({ item: Item.MedallionBanner })], false)).toBe(80);
  });
  it("adds a leader's rating × (100 − 2 × fatigue) ÷ 100, made whole, and twice when it holds a bonus item", () => {
    expect(sideBonus([leader(5)], false)).toBe(5);
    expect(sideBonus([leader(4, { item: Item.MedallionBanner })], false)).toBe(28);
    expect(sideBonus([leader(4, { item: Item.Lance })], false)).toBe(4);
    expect(sideBonus([leader(9, { fatigue: 2 })], false)).toBe(8);
  });
  it("takes the leader's rating as given (not modulo 10)", () => {
    expect(sideBonus([leader(12)], false)).toBe(12);
  });
  it('gives a dragon holding a bonus item 30 with the item, besides the +30 of attacking', () => {
    expect(sideBonus([dragon(1, { item: Item.MedallionBanner })], false)).toBe(50);
    expect(sideBonus([dragon(1, { item: Item.MedallionBanner })], true)).toBe(80);
  });
  it('caps the bonus at 200 after each step', () => {
    expect(sideBonus(same(0, 6).map(() => wizard()), false)).toBe(180);
    expect(sideBonus(same(0, 7).map(() => wizard()), false)).toBe(200);
    // A leader with fatigue 100 subtracts 5: from the capped 200, not from 210.
    expect(sideBonus([...same(0, 7).map(() => wizard()), leader(5, { fatigue: 100 })], false)).toBe(195);
  });
  it("FAC: rating 5, fatigue 10 gives 3 (JavaScript 4); fatigue 20 gives 2 (JavaScript 3)", () => {
    expect(sideBonus([leader(5, { fatigue: 10 })], false)).toBe(3);
    expect(sideBonus([leader(5, { fatigue: 20 })], false)).toBe(2);
  });
});

// ---- strengthSteps -------------------------------------------------------------------------------

describe('strengthSteps: the base', () => {
  it('troops × quality for most units', () => {
    expect(strengthSteps(inf(10, 3), SB())).toEqual([{ label: T, value: 30 }]);
    expect(strengthSteps(unit(UnitType.Draconian, 7, 4), SB())).toEqual([{ label: T, value: 28 }]);
    expect(strengthSteps(unit(UnitType.Fleet, 7, 4), SB())).toEqual([{ label: T, value: 28 }]);
  });
  it('troops × quality ÷ 2 for pegasi and griffons', () => {
    for (const type of [UnitType.Pegasus, UnitType.Griffon]) {
      const s = strengthSteps(unit(type, 10, 3), SB());
      expect(s[0]).toEqual({ label: T2, value: 15 });
    }
  });
  it('100 per dragon, and another 100 when the enemy has no lances', () => {
    const none = strengthSteps(unit(UnitType.Dragon, 2, 5), SB());
    expect(none.slice(0, 2)).toEqual([
      { label: '100 per dragon', value: 200 },
      { label: 'Another 100 per dragon: the enemy has no lances', value: 400 },
    ]);
    const lances = strengthSteps(unit(UnitType.Dragon, 2, 5), SB({ enemyLances: 1 }));
    expect(lances[0]).toEqual({ label: '100 per dragon', value: 200 });
    expect(lances[1]!.label).toBe(OPEN);
  });
  it('citadels, leaders and wizards fight at strength 1, one step', () => {
    expect(strengthSteps(unit(UnitType.Citadel, 50, 5), SB())).toEqual([{ label: 'Citadels fight at strength 1', value: 1 }]);
    const lw = 'Leaders and wizards fight at strength 1 (they help through the side bonus)';
    expect(strengthSteps(unit(UnitType.Leader, 1, 5, { fatigue: 3 }), SB({ role: 0 }))).toEqual([{ label: lw, value: 1 }]);
    expect(strengthSteps(unit(UnitType.Wizard, 0, 5), SB())).toEqual([{ label: lw, value: 1 }]);
  });
  it('a defender is dug in even at fort 0', () => {
    expect(strengthSteps(inf(10, 3), SB({ role: 0 }))).toEqual([{ label: T, value: 30 }, { label: DUG0, value: 31 }]);
  });
  it('never a dragon turned away (no orb in strengthSteps)', () => {
    expect(labels(strengthSteps(unit(UnitType.Dragon, 1, 0, { item: Item.Orb }), SB()))).not.toContain('Turned away by a dragon orb');
  });
});

describe('strengthSteps: each factor', () => {
  it('fatigue: × (100 − 4 × fatigue)%, recorded only when the strength changes', () => {
    expect(strengthSteps(inf(1, 1, { fatigue: 1 }), SB())).toEqual([{ label: T, value: 1 }, { label: 'Fatigue 1: × 96%', value: 0.9599999999627471 }]);
    expect(stepOf(strengthSteps(inf(10, 3, { fatigue: 5 }), SB()), 'Fatigue')).toEqual({ label: 'Fatigue 5: × 80%', value: 24 });
    expect(strengthSteps(inf(0, 3, { fatigue: 5 }), SB())).toEqual([{ label: T, value: 0 }]);
    expect(labels(strengthSteps(inf(10, 3, { fatigue: 0 }), SB()))).toEqual([T]);
  });
  it('no operation points: × 0.8 for an attacker with op 0 only', () => {
    expect(strengthSteps(inf(1, 1, { op: 0 }), SB())).toEqual([{ label: T, value: 1 }, { label: 'No operation points left: × 0.8', value: 0.8000000000465661 }]);
    expect(labels(strengthSteps(inf(1, 1, { op: 0 }), SB({ role: 0 })))).toEqual([T, DUG0]);
    expect(labels(strengthSteps(inf(1, 1, { op: 2 }), SB()))).toEqual([T]);
  });
  it('the event: × 1.2 or × 0.8 by the event and the unit side', () => {
    // [event, side, label or none]
    const cases: [number, 0 | 1, string | null][] = [
      [0, 0, null], [8, 0, null], [8, 1, null],
      [9, 0, 'Event: × 1.2'], [9, 1, null],
      [10, 0, null], [10, 1, 'Event: × 1.2'],
      [11, 0, 'Event: × 0.8'], [11, 1, null],
      [12, 0, null], [12, 1, 'Event: × 0.8'],
      [13, 0, 'Event: × 0.8'], [13, 1, 'Event: × 0.8'],
    ];
    for (const [event, side, label] of cases) {
      // An attacker: its side is the attacking side.
      const got = stepOf(strengthSteps(inf(10, 1), SB({ attacker: side, event })), 'Event');
      expect(got?.label ?? null, `event ${event}, side ${side}`).toBe(label);
      // A defender of the same side: the attacking side is the other.
      const def = stepOf(strengthSteps(inf(10, 1), SB({ attacker: (1 - side) as 0 | 1, role: 0, event })), 'Event');
      expect(def?.label ?? null, `defender: event ${event}, side ${side}`).toBe(label);
    }
    expect(stepOf(strengthSteps(inf(1, 1), SB({ event: 9 })), 'Event')?.value).toBe(1.2000000001862645);
    expect(stepOf(strengthSteps(inf(10, 1), SB({ event: 11 })), 'Event')?.value).toBe(fac(10).divInto(8).mul(10).st());
  });
  it("the terrain: a defender's bonus, halved above 50 when its order is 0 or 2", () => {
    const terr = (terrain: Terrain, defOrder: number) =>
      stepOf(strengthSteps(inf(1, 1), SB({ role: 0, terrain, defOrder })), 'Terrain')?.label ?? null;
    expect(terr(Terrain.Steppe, 0)).toBe('Terrain: + 30%');
    expect(terr(Terrain.Tunnel, 1)).toBe('Terrain: + 150%');
    expect(terr(Terrain.Tunnel, 0)).toBe('Terrain: + 75%');
    expect(terr(Terrain.Tunnel, 2)).toBe('Terrain: + 75%');
    expect(terr(Terrain.MountainPass, 0)).toBe('Terrain: + 50%');
    expect(terr(Terrain.DwarvenFort, 0)).toBe('Terrain: + 150%');
    expect(terr(Terrain.Fortress, 2)).toBe('Terrain: + 100%');
    expect(terr(Terrain.Grassland, 1)).toBe(null);
    expect(stepOf(strengthSteps(inf(1, 1), SB({ role: 0, terrain: Terrain.Steppe })), 'Terrain')?.value).toBe(1.2999999998137355);
    expect(stepOf(strengthSteps(inf(1, 1), SB({ role: 0, terrain: Terrain.Tunnel })), 'Terrain')?.value).toBe(2.5);
    expect(stepOf(strengthSteps(inf(1, 1), SB({ role: 0, terrain: Terrain.Tunnel, defOrder: 0 })), 'Terrain')?.value).toBe(1.75);
    expect(stepOf(strengthSteps(inf(1, 1), SB({ role: 1, terrain: Terrain.Tunnel })), 'Terrain')).toBeUndefined();
  });
  it('open terrain: × 1.1 for cavalry, pegasi, griffons and dragons out of the tunnels', () => {
    const open = (u: CombatUnit, more: Partial<StrengthBattle> = {}) => labels(strengthSteps(u, SB(more))).includes(OPEN);
    expect(open(unit(UnitType.Cavalry, 10, 1))).toBe(true);
    expect(open(unit(UnitType.Pegasus, 10, 1))).toBe(true);
    expect(open(unit(UnitType.Griffon, 10, 1))).toBe(true);
    expect(open(unit(UnitType.Dragon, 1, 1))).toBe(true);
    expect(open(inf(10, 1))).toBe(false);
    expect(open(unit(UnitType.Draconian, 10, 1))).toBe(false);
    expect(open(unit(UnitType.Fleet, 10, 1))).toBe(false);
    expect(open(unit(UnitType.Cavalry, 10, 1), { terrain: Terrain.Tunnel })).toBe(false);
    expect(open(unit(UnitType.Cavalry, 10, 1), { terrain: Terrain.Fortress, role: 0 })).toBe(true);
    expect(open(unit(UnitType.Cavalry, 10, 1), { terrain: Terrain.DwarvenFort })).toBe(false);
    expect(open(unit(UnitType.Cavalry, 10, 1, { terrain: Terrain.Tunnel }))).toBe(false);
    expect(open(unit(UnitType.Cavalry, 10, 1, { terrain: Terrain.DwarvenFort }))).toBe(false);
    // A defender's own terrain is never read: the battle terrain stands for it.
    expect(open(unit(UnitType.Cavalry, 10, 1, { terrain: Terrain.Tunnel }), { role: 0 })).toBe(true);
    expect(stepOf(strengthSteps(unit(UnitType.Cavalry, 1, 1), SB()), 'Open')?.value).toBe(1.1000000000931323);
  });
  it('a lance: × 2 for items 8, 9 and 10, never for a fleet', () => {
    const lance = (u: CombatUnit) => stepOf(strengthSteps(u, SB()), 'Dragonlance');
    for (const item of [8, 9, 10]) expect(lance(inf(10, 3, { item }))).toEqual({ label: 'Dragonlance: × 2', value: 60 });
    for (const item of [0, 4, 7, 11, 14]) expect(lance(inf(10, 3, { item }))).toBeUndefined();
    expect(lance(unit(UnitType.Fleet, 10, 3, { item: 9 }))).toBeUndefined();
  });
  it('dug in: + (10 + 3 × fort) ÷ 10 for a defender, its X as JavaScript writes it', () => {
    const xs = ['1', '1.3', '1.6', '1.9', '2.2', '2.5', '2.8', '3.1'];
    for (let fort = 0; fort <= 7; fort++) {
      const got = stepOf(strengthSteps(inf(10, 3, { fort }), SB({ role: 0 })), 'Dug in');
      expect(got?.label).toBe(`Dug in (fort level ${fort}): + ${xs[fort]}`);
    }
    expect(stepOf(strengthSteps(inf(100, 1, { fort: 1 }), SB({ role: 0 })), 'Dug in')?.value).toBe(101.30000001192093);
    expect(stepOf(strengthSteps(inf(10, 3, { fort: 3 }), SB({ role: 1 })), 'Dug in')).toBeUndefined();
  });
  it("gnome technology: × gnome ÷ 1 for Whitestone's infantry, cavalry and Draconians", () => {
    const g = (u: CombatUnit, more: Partial<StrengthBattle>) => stepOf(strengthSteps(u, SB(more)), 'Gnome');
    expect(g(inf(10, 1), { attacker: 1, gnome: 2 })).toEqual({ label: 'Gnome technology worked: × 2', value: 20 });
    expect(g(inf(10, 1), { attacker: 1, gnome: 1 })).toEqual({ label: 'Gnome technology failed: × 1', value: 10 });
    expect(g(inf(10, 1), { attacker: 1, gnome: 0 })).toBeUndefined();
    expect(g(inf(10, 1), { attacker: 1 })).toBeUndefined();
    expect(g(inf(10, 1), { attacker: 0, gnome: 2 })).toBeUndefined();
    expect(g(inf(10, 1), { attacker: 0, role: 0, gnome: 2 })?.label).toBe('Gnome technology worked: × 2');
    expect(g(unit(UnitType.Cavalry, 10, 1), { attacker: 1, gnome: 2 })).toBeDefined();
    expect(g(unit(UnitType.Draconian, 10, 1), { attacker: 1, gnome: 2 })).toBeDefined();
    for (const type of [UnitType.Fleet, UnitType.Pegasus, UnitType.Griffon, UnitType.Dragon]) {
      expect(g(unit(type, 10, 1), { attacker: 1, gnome: 2 })).toBeUndefined();
    }
  });
  it('surrounded: × surround% for a defender, only when the surround is not 100', () => {
    expect(stepOf(strengthSteps(inf(10, 3), SB({ role: 0, surround: 50 })), 'Surrounded')).toEqual({ label: 'Surrounded: × 50%', value: 15.5 });
    expect(stepOf(strengthSteps(inf(10, 3), SB({ role: 0, surround: 100 })), 'Surrounded')).toBeUndefined();
    expect(stepOf(strengthSteps(inf(10, 3), SB({ role: 1, surround: 50 })), 'Surrounded')).toBeUndefined();
    // s 1 before the step: troops 0, then dug in + 1.
    expect(stepOf(strengthSteps(inf(0, 1), SB({ role: 0, surround: 1 })), 'Surrounded')?.value).toBe(0.00999999999839929);
  });
  it('races: ogres and dwarves in the mountains, elves and kender in the forest, on the battle terrain', () => {
    const r = (race: number, terrain: Terrain, role: 0 | 1 = 1) => stepOf(strengthSteps(inf(1, 1, { race }), SB({ terrain, role })), 'Ogres') ??
      stepOf(strengthSteps(inf(1, 1, { race }), SB({ terrain, role })), 'Elves');
    const ogres = 'Ogres and dwarves in the mountains: × 1.2';
    const elves = 'Elves and kender in the forest: × 1.3';
    expect(r(Race.Ogre, Terrain.Mountain)?.label).toBe(ogres);
    expect(r(Race.Dwarf, Terrain.Mountain)?.label).toBe(ogres);
    expect(r(Race.Dwarf, Terrain.Mountain, 0)?.label).toBe(ogres);
    expect(r(Race.Elf, Terrain.Forest)?.label).toBe(elves);
    expect(r(Race.Kender, Terrain.Forest, 0)?.label).toBe(elves);
    expect(r(Race.Elf, Terrain.Forest)?.value).toBe(1.2999999998137355);
    expect(r(Race.Ogre, Terrain.Mountain)?.value).toBe(fac(10).divInto(12).mul(1).st());
    expect(r(Race.Ogre, Terrain.Forest)).toBeUndefined();
    expect(r(Race.Elf, Terrain.Mountain)).toBeUndefined();
    expect(r(Race.Human, Terrain.Mountain)).toBeUndefined();
    expect(r(Race.None, Terrain.Forest)).toBeUndefined();
    expect(stepOf(strengthSteps(inf(1, 1, { race: Race.Ogre, terrain: Terrain.Mountain }), SB()), 'Ogres')).toBeUndefined();
  });
  it('the level: × (7 + L) ÷ 10 for the Highlord, × (13 − L) ÷ 10 for Whitestone, recorded when not × 1', () => {
    const lv = (level: number, side: 0 | 1) => stepOf(strengthSteps(inf(1, 1), SB({ attacker: side, level })), 'Level');
    expect([1, 2, 4, 5].map((l) => lv(l, 0)?.label)).toEqual([
      'Level of play 1: Highlord × 0.8', 'Level of play 2: Highlord × 0.9', 'Level of play 4: Highlord × 1.1', 'Level of play 5: Highlord × 1.2']);
    expect([1, 2, 4, 5].map((l) => lv(l, 1)?.label)).toEqual([
      'Level of play 1: Whitestone × 1.2', 'Level of play 2: Whitestone × 1.1', 'Level of play 4: Whitestone × 0.9', 'Level of play 5: Whitestone × 0.8']);
    expect(lv(3, 0)).toBeUndefined();
    expect(lv(3, 1)).toBeUndefined();
    expect(lv(2, 0)?.value).toBe(0.8999999999068677);
    // A defender's side is the other one.
    expect(stepOf(strengthSteps(inf(1, 1), SB({ attacker: 1, role: 0, level: 2 })), 'Level')?.label).toBe('Level of play 2: Highlord × 0.9');
    // Level 3 still multiplies (by 10 ÷ 10).
    expect(last(strengthSteps(inf(1, 1, { fatigue: 1 }), SB()))).toBe(fac(10).divInto(10).mul(0.9599999999627471).st());
  });
  it("the attacker's square: a river, a stream, a bridge, a dragon on a city", () => {
    const sq = (u: CombatUnit, more: Partial<StrengthBattle> = {}) => strengthSteps(u, SB(more)).slice(1);
    expect(sq(inf(1, 1, { terrain: Terrain.River }))).toEqual([{ label: 'Attacking from a river: × 0.5', value: 0.5 }]);
    expect(sq(inf(1, 1, { terrain: Terrain.Stream }))).toEqual([{ label: 'Attacking from a stream: × 0.7', value: 0.6999999999534339 }]);
    expect(sq(inf(1, 1, { tile: 19 }))).toEqual([{ label: 'Attacking from a bridge: × 0.5', value: 0.5 }]);
    expect(sq(inf(1, 1, { tile: 20 }))[0]!.label).toBe('Attacking from a bridge: × 0.5');
    expect(sq(inf(1, 1, { tile: 21 }))).toEqual([{ label: 'Attacking from a bridge: × 0.7', value: 0.6999999999534339 }]);
    expect(sq(inf(1, 1, { tile: 22 }))[0]!.label).toBe('Attacking from a bridge: × 0.7');
    expect(sq(inf(1, 1, { tile: 18 }))).toEqual([]);
    expect(sq(inf(1, 1, { tile: 23 }))).toEqual([]);
    const city = 'A dragon attacking a city, tower or fort: × 0.7';
    for (const terrain of [9, 14, 15, 16, 18]) {
      expect(labels(strengthSteps(unit(UnitType.Dragon, 1, 1), SB({ terrain }))), `terrain ${terrain}`).toContain(city);
    }
    for (const terrain of [0, 10, 12, 13, 17, 19]) {
      expect(labels(strengthSteps(unit(UnitType.Dragon, 1, 1), SB({ terrain })))).not.toContain(city);
    }
    expect(labels(strengthSteps(unit(UnitType.Dragon, 1, 1), SB({ terrain: 16, role: 0 })))).not.toContain(city);
    // A defender's terrain and tile are never read.
    expect(labels(strengthSteps(inf(1, 1, { terrain: Terrain.River, tile: 19 }), SB({ role: 0 })))).toEqual([T, DUG0]);
  });
  it('the dragon base before the "100 per dragon" makes no step', () => {
    expect(labels(strengthSteps(unit(UnitType.Dragon, 3, 4), SB({ enemyLances: 2, terrain: Terrain.Tunnel })))).toEqual(['100 per dragon']);
  });
});

describe('strengthSteps: in order, chained', () => {
  it("an attacker with every attacker's factor", () => {
    const u = unit(UnitType.Cavalry, 10, 2, { item: Item.Lance, fatigue: 1, op: 0, race: Race.Ogre, terrain: Terrain.Stream, tile: 21 });
    const steps = strengthSteps(u, SB({ attacker: 0, role: 1, event: 9, terrain: Terrain.Mountain, level: 1, surround: 50, gnome: 2 }));
    expect(labels(steps)).toEqual([
      T, 'Fatigue 1: × 96%', 'No operation points left: × 0.8', 'Event: × 1.2', OPEN, 'Dragonlance: × 2',
      'Ogres and dwarves in the mountains: × 1.2', 'Level of play 1: Highlord × 0.8', 'Attacking from a stream: × 0.7',
      'Attacking from a bridge: × 0.7',
    ]);
    let s = fac(1).divInto(2).mul(10).st();
    const chain = [s];
    s = fac(100).divInto(96).mul(s).st(); chain.push(s);
    s = fac(5).divInto(4).mul(s).st(); chain.push(s);
    s = fac(10).divInto(12).mul(s).st(); chain.push(s);
    s = fac(10).divInto(11).mul(s).st(); chain.push(s);
    s = fac(2).mul(s).st(); chain.push(s);
    s = fac(10).divInto(12).mul(s).st(); chain.push(s);
    s = fac(10).divInto(8).mul(s).st(); chain.push(s);
    s = fac(10).divInto(7).mul(s).st(); chain.push(s);
    s = fac(10).divInto(7).mul(s).st(); chain.push(s);
    expect(steps.map((x) => x.value)).toEqual(chain);
  });
  it("a defender with every defender's factor", () => {
    const u = unit(UnitType.Cavalry, 10, 2, { item: Item.LanceArmour, fatigue: 2, fort: 2, race: Race.Elf, op: 0 });
    const steps = strengthSteps(u, SB({ attacker: 0, role: 0, event: 10, terrain: Terrain.Forest, defOrder: 0, gnome: 2, surround: 50, level: 4 }));
    expect(labels(steps)).toEqual([
      T, 'Fatigue 2: × 92%', 'Event: × 1.2', 'Terrain: + 30%', OPEN, 'Dragonlance: × 2', 'Dug in (fort level 2): + 1.6',
      'Gnome technology worked: × 2', 'Surrounded: × 50%', 'Elves and kender in the forest: × 1.3', 'Level of play 4: Whitestone × 0.9',
    ]);
    let s = fac(1).divInto(2).mul(10).st();
    const chain = [s];
    s = fac(100).divInto(92).mul(s).st(); chain.push(s);
    s = fac(10).divInto(12).mul(s).st(); chain.push(s);
    const x = fac(30).add(100).st();
    s = fac(100).divInto(x).mul(s).st(); chain.push(s);
    s = fac(10).divInto(11).mul(s).st(); chain.push(s);
    s = fac(2).mul(s).st(); chain.push(s);
    s = fac(10).divInto(16).add(s).st(); chain.push(s);
    s = fac(2).divInto(4).mul(s).st(); chain.push(s);
    s = fac(100).divInto(50).mul(s).st(); chain.push(s);
    s = fac(10).divInto(13).mul(s).st(); chain.push(s);
    s = fac(10).divInto(9).mul(s).st(); chain.push(s);
    expect(steps.map((x2) => x2.value)).toEqual(chain);
  });
  it('a dragon attacking a fort from a river', () => {
    const steps = strengthSteps(unit(UnitType.Dragon, 2, 5, { terrain: Terrain.River }), SB({ terrain: Terrain.Fortress, enemyLances: 0 }));
    expect(labels(steps)).toEqual(['100 per dragon', 'Another 100 per dragon: the enemy has no lances', OPEN,
      'Attacking from a river: × 0.5', 'A dragon attacking a city, tower or fort: × 0.7']);
    const open = fac(10).divInto(11).mul(400).st();
    const river = fac(2).divInto(open).st();
    expect(steps.map((x) => x.value)).toEqual([200, 400, open, river, fac(10).divInto(7).mul(river).st()]);
  });
  it("strengthSteps' defaults: event 0, level 3, surround 100, gnome none, enemy lances 0", () => {
    const u = unit(UnitType.Dragon, 1, 3);
    expect(strengthSteps(u, SB())).toEqual(strengthSteps(u, SB({ event: 0, level: 3, surround: 100, gnome: 0, enemyLances: 0 })));
    const d = inf(10, 3);
    expect(strengthSteps(d, SB({ role: 0 }))).toEqual(strengthSteps(d, SB({ role: 0, event: 0, level: 3, surround: 100, gnome: 0 })));
  });
  it("a unit's defaults: item none, fatigue 0, race none, fort 0, op 1, terrain 0, tile 0", () => {
    const att = SB({ terrain: Terrain.Mountain });
    const u = unit(UnitType.Cavalry, 10, 3);
    expect(strengthSteps(u, att)).toEqual(strengthSteps({ ...u, item: 0, fatigue: 0, race: 22, fort: 0, op: 1, terrain: 0, tile: 0 }, att));
    expect(strengthSteps(u, SB({ role: 0, terrain: Terrain.Mountain }))).toEqual(
      strengthSteps({ ...u, item: 0, fatigue: 0, race: 22, fort: 0, op: 1 }, SB({ role: 0, terrain: Terrain.Mountain })));
    expect(labels(strengthSteps(u, att))).toEqual([T, OPEN]);
  });
  it('the fields are used as given: a fatigue of 30, an op of 64', () => {
    expect(stepOf(strengthSteps(inf(10, 3, { fatigue: 30 }), SB()), 'Fatigue')?.label).toBe('Fatigue 30: × -20%');
    expect(labels(strengthSteps(inf(10, 3, { op: 64 }), SB()))).toEqual([T]);
  });
});

// ---- resolve: a worked battle and its draws --------------------------------------------------------

const A = () => battle([inf(100, 3)], [inf(100, 3)]);

const plain = (strength: number, loss: number, troops: number, more: Partial<UnitResult> = {}): UnitResult => ({
  strength, loss, troopsAfter: troops - loss, eliminated: false, fatigueAfter: 4, qualityUp: false, turnedAway: false, ...more,
});

describe('resolve: a worked battle', () => {
  it('one infantry against one, every draw 0.5', () => {
    expect(run(A(), same(0.5, 9))).toEqual({
      defBonus: 0, attBonus: 0, defStrength: 301, attStrength: 300, odds: 99, defLoss: 6, attLoss: 10, destroyed: false, gnome: 0,
      defenders: [plain(301, 7, 100)], attackers: [plain(300, 11, 100)],
      defRetreats: false, attRetreats: false, attackAgain: 0,
    });
  });
  it('the roll is the first draw', () => {
    const r = run(A(), [0, ...same(0.5, 8)]);
    // Roll 20: 20 ÷ 100 × 100 is just below 20 in the FAC, so 19, then 7.6 and 4.62.
    expect([r.attLoss, r.defLoss]).toEqual([7, 4]);
  });
  it("the defender's experience draw is the fifth and the attacker's the seventh", () => {
    const at = (k: number) => { const v = same(0.5, 9); v[k - 1] = P99; return run(A(), v); };
    expect([at(5).defenders[0]!.qualityUp, at(5).attackers[0]!.qualityUp]).toEqual([true, false]);
    expect([at(7).defenders[0]!.qualityUp, at(7).attackers[0]!.qualityUp]).toEqual([false, true]);
    expect([at(4).defenders[0]!.qualityUp, at(6).attackers[0]!.qualityUp]).toEqual([false, false]);
  });
  it('the 3 × RND is drawn before the experience (seen with an enemy above 100 troops)', () => {
    const b = battle([inf(100, 3)], [inf(101, 3)]);
    const base = run(b, same(0.5, 9)).defenders[0]!.loss;
    const v = same(0.5, 9);
    v[3] = P99;
    expect(run(b, v).defenders[0]!.loss).toBe(base + 1);
  });
  it("the defender's two losses draws come after the roll, attacker's first", () => {
    // attLoss stage 20, defLoss stage 20 (odds 150): + 2 × r each.
    const b = battle([inf(100, 1)], [inf(76, 2)], { attOrder: 2 });
    const r1 = run(b, [0.4375, 0.75, 0.25, ...same(0.5, 5)]);
    expect([r1.attLoss, r1.defLoss]).toEqual([21, 20]);
    const r2 = run(b, [0.4375, 0.25, 0.75, ...same(0.5, 5)]);
    expect([r2.attLoss, r2.defLoss]).toEqual([20, 21]);
  });
});

describe("resolve's draws", () => {
  const def5 = [inf(5, 3)];
  it('counts: the roll, one or two for the losses, two a plain unit, and the retreat rolls', () => {
    expect(drawsOf(A())).toBe(9);
    expect(drawsOf({ ...A(), attOrder: 0 })).toBe(7);
    // The defender destroyed: one losses draw, no attacker's retreat roll.
    expect(drawsOf(battle(def5, [inf(100, 3)], { attOrder: 0 }))).toBe(6);
    expect(drawsOf(battle(def5, [inf(100, 3)]))).toBe(7);
  });
  it('gnome technology: one draw when either side holds a gnome device', () => {
    expect(drawsOf(battle(def5, [inf(100, 3, { item: Item.Gnome })], { attOrder: 0 }))).toBe(7);
    expect(drawsOf(battle([inf(5, 3, { item: Item.GnomeBanner })], [inf(100, 3)], { attOrder: 0 }))).toBe(7);
    expect(drawsOf(battle(def5, [inf(100, 3, { item: Item.GnomeArmour }), inf(10, 3, { item: Item.Gnome })], { attOrder: 0 }))).toBe(9);
    expect(drawsOf(battle(def5, [unit(UnitType.Fleet, 100, 3, { item: Item.Gnome })], { attOrder: 0 }))).toBe(6);
  });
  it('the orb: one draw for each dragon, only when an orb is in the battle', () => {
    const drag = unit(UnitType.Dragon, 1, 7);
    // Defender dragon, wiped: 3 × RND, a, the exposure draw, experience.
    expect(drawsOf(battle([drag], [inf(100, 3)], { attOrder: 0 }), P90)).toBe(8);
    expect(drawsOf(battle([drag], [inf(100, 3, { item: Item.Orb })], { attOrder: 0 }), P90)).toBe(9);
    expect(drawsOf(battle([drag, unit(UnitType.Dragon, 0, 7)], [inf(100, 3, { item: Item.OrbBanner })], { attOrder: 0 }), P90)).toBe(10);
    expect(drawsOf(battle([drag], [inf(100, 3, { item: Item.OrbArmour })], { attOrder: 0 }), P90)).toBe(9);
    expect(drawsOf(battle([drag], [unit(UnitType.Fleet, 100, 3, { item: Item.Orb })], { attOrder: 0 }), P90)).toBe(8);
  });
  it('no draw for a unit of troops 0 or a citadel', () => {
    expect(drawsOf(battle([...def5, inf(0, 3), unit(UnitType.Leader, 0, 3)], [inf(100, 3)], { attOrder: 0 }))).toBe(6);
    expect(drawsOf(battle([...def5, unit(UnitType.Citadel, 3, 3)], [inf(100, 3)], { attOrder: 0 }))).toBe(6);
  });
  it('a leader or wizard: one more draw', () => {
    expect(drawsOf(battle([...def5, unit(UnitType.Leader, 1, 3)], [inf(100, 3)], { attOrder: 0 }))).toBe(9);
    expect(drawsOf(battle([...def5, unit(UnitType.Wizard, 1, 3)], [inf(100, 3)], { attOrder: 0 }))).toBe(9);
  });
  it("a fleet: its n's draw only when n is above 2", () => {
    const fleet = unit(UnitType.Fleet, 5, 3);
    expect(drawsOf(battle([fleet], [inf(100, 3)], { attOrder: 0 }))).toBe(6);
    // 7 attacking dragons: n = 7 ÷ 3 + 7 ÷ 175 (dragons are fliers too). The dragons are safe:
    // 3 × RND, a, experience.
    expect(drawsOf(battle([fleet], [unit(UnitType.Dragon, 7, 3)], { attOrder: 0 }))).toBe(8);
    // 5 dragons: n below 2, no draw; 6: n just above 2, a draw.
    expect(drawsOf(battle([fleet], [unit(UnitType.Dragon, 5, 3)], { attOrder: 0 }))).toBe(7);
    expect(drawsOf(battle([fleet], [unit(UnitType.Dragon, 6, 3)], { attOrder: 0 }))).toBe(8);
  });
  it('a dragon: its a, then one more unless safe or stopped at step 6', () => {
    // Safe: an attacker, no enemy lances, no enemy dragons, the defenders below 50 troops.
    expect(drawsOf(battle(def5, [unit(UnitType.Dragon, 2, 3)], { attOrder: 0 }))).toBe(7);
    // Not safe: the defenders hold a lance.
    expect(drawsOf(battle([inf(5, 3, { item: Item.Lance })], [unit(UnitType.Dragon, 2, 3)], { attOrder: 0 }))).toBe(8);
    // The defenders' dragons make it unsafe too.
    expect(drawsOf(battle([unit(UnitType.Dragon, 1, 3)], [unit(UnitType.Dragon, 2, 3)], { attOrder: 0 }), P90)).toBe(10);
    // Two attacking dragons against a lance, every draw 0.9: the first is lost (90 above 65), so the
    // second stops at step 6 (the defender destroyed).
    expect(drawsOf(battle([inf(5, 3, { item: Item.Lance })], [unit(UnitType.Dragon, 2, 3), unit(UnitType.Dragon, 2, 3)], { attOrder: 0 }), P90)).toBe(11);
    // A defending dragon is never safe.
    expect(drawsOf(battle([unit(UnitType.Dragon, 2, 3)], [inf(10, 3)], { attOrder: 0 }), P90)).toBe(8);
  });
  it("the safe dragon: big attackers above 400, or a dragon already lost", () => {
    // Defenders of 60 troops (not below 50), attackers' big troops 401: safe.
    const b = (big: number) => battle([inf(60, 3)], [inf(big, 3), unit(UnitType.Dragon, 2, 3)], { attOrder: 0 });
    expect(drawsOf(b(401))).toBe(drawsOf(b(400)) - 1);
  });
  it('who retreats: no roll when the attacker retreats by order', () => {
    expect(drawsOf({ ...A(), attOrder: 0 })).toBe(7);
  });
  it("who retreats: no defender's roll on a fortified square the defender holds", () => {
    expect(drawsOf({ ...A(), terrain: Terrain.Fortress })).toBe(7);
    expect(drawsOf({ ...A(), terrain: Terrain.Tower })).toBe(7);
    expect(drawsOf({ ...A(), terrain: Terrain.Glacier })).toBe(9);
  });
  it("who retreats: the defender's roll on a fortified square when the defender is destroyed, no attacker's", () => {
    expect(drawsOf(battle(def5, [inf(100, 3)], { terrain: Terrain.Fortress }))).toBe(7);
  });
  it("who retreats: the defender's roll even when it already retreats; then no attacker's", () => {
    expect(drawsOf({ ...A(), defOrder: 0 })).toBe(8);
  });
  it("who retreats: the attacker's roll only when the defender's roll did not decide", () => {
    const b = battle([inf(50, 3)], [inf(100, 3)]);
    expect(drawsOf(b)).toBe(8);
    expect(drawsOf({ ...b, fixRetreat: true })).toBe(9);
  });
});

// ---- resolve: the parts -------------------------------------------------------------------------

describe('resolve: the bonuses', () => {
  it("each side's bonus, with the dragons' +30 when the side holds a dragon of troops above 0 ordered to attack", () => {
    const d = (troops: number) => unit(UnitType.Dragon, troops, 3);
    const r = (defs: CombatUnit[], atts: CombatUnit[], more: Partial<Battle>) => resolve(battle(defs, atts, { attOrder: 0, ...more }), () => 0.5);
    expect(r([d(1), inf(50, 3)], [inf(50, 3)], { defDragons: 1 }).defBonus).toBe(30);
    expect(r([d(0), inf(50, 3)], [inf(50, 3)], { defDragons: 1 }).defBonus).toBe(0);
    expect(r([d(1), inf(50, 3)], [inf(50, 3)], { defDragons: 0 }).defBonus).toBe(0);
    expect(r([d(1), inf(50, 3)], [inf(50, 3)], { attDragons: 1 }).defBonus).toBe(0);
    expect(r([inf(50, 3)], [d(1), inf(50, 3)], { attDragons: 1 }).attBonus).toBe(30);
    expect(r([inf(50, 3)], [d(0), inf(50, 3)], { attDragons: 1 }).attBonus).toBe(0);
    expect(r([inf(50, 3)], [d(1), inf(50, 3)], { defDragons: 1 }).attBonus).toBe(0);
    const w = r([inf(50, 3), unit(UnitType.Wizard, 1, 3)], [inf(50, 3, { item: Item.Banner }), unit(UnitType.Leader, 1, 3, { rating: 6 })], {});
    expect([w.defBonus, w.attBonus]).toEqual([30, 16]);
  });
  it("the side strengths: the sum of the units' strengths × (100 + bonus)%, made whole", () => {
    const r = resolve(battle([inf(100, 3), unit(UnitType.Wizard, 1, 3)], [inf(100, 3), inf(50, 2, { item: Item.MedallionBanner })], { attOrder: 0 }), () => 0.5);
    expect(r.defStrength).toBe(Math.floor((301 + 1) * 1.3));
    // 400 × 1.2 is just below 480 in the FAC.
    expect(r.attStrength).toBe(479);
    expect(r.defenders.map((u) => u.strength)).toEqual([301, 1]);
    expect(r.attackers.map((u) => u.strength)).toEqual([300, 100]);
  });
});

describe('resolve: gnome technology and the orb', () => {
  it('the gnome roll: above 40 works (doubled), else fails', () => {
    const b = battle([inf(100, 3)], [inf(10, 1, { item: Item.Gnome })], { attacker: 1, attOrder: 0 });
    const worked = resolve(b, scripted([0.5, ...same(0.5, 20)]));
    expect(worked.gnome).toBe(2);
    expect(worked.attackers[0]!.strength).toBe(20);
    const failed = resolve(b, scripted([0.25, ...same(0.5, 20)]));
    expect(failed.gnome).toBe(1);
    expect(failed.attackers[0]!.strength).toBe(10);
    expect(resolve(battle([inf(100, 3)], [inf(10, 1)], { attacker: 1, attOrder: 0 }), () => 0.5).gnome).toBe(0);
  });
  it("gnome technology helps Whitestone's units only", () => {
    const b = battle([inf(100, 3)], [inf(10, 1, { item: Item.Gnome })], { attacker: 0, attOrder: 0 });
    const r = resolve(b, () => 0.5);
    expect(r.gnome).toBe(2);
    expect(r.attackers[0]!.strength).toBe(10);
    expect(r.defenders[0]!.strength).toBe(fac(2).divInto(4).mul(301).st());
  });
  it('the gnome draw comes before the orb draws', () => {
    const b = battle([unit(UnitType.Dragon, 1, 0)], [inf(100, 3, { item: Item.Gnome }), inf(100, 3, { item: Item.Orb })], { attOrder: 0 });
    const r = resolve(b, scripted([0.5, P10, ...same(0.5, 20)]));
    expect(r.gnome).toBe(2);
    expect(r.defenders[0]!.turnedAway).toBe(true);
    expect(r.defenders[0]!.strength).toBe(1);
  });
  it('the orb: turned away when the roll is not above 30 + 5 × quality', () => {
    const b = (quality: number) => battle([inf(100, 3)], [unit(UnitType.Dragon, 1, quality), inf(10, 3, { item: Item.Orb })], { attOrder: 0 });
    const q4 = resolve(b(4), scripted([0.5, ...same(0.5, 20)]));
    expect(q4.attackers[0]!.turnedAway).toBe(true);
    expect(q4.attackers[0]!.strength).toBe(1);
    const q3 = resolve(b(3), scripted([0.5, ...same(0.5, 20)]));
    expect(q3.attackers[0]!.turnedAway).toBe(false);
    expect(q3.attackers[0]!.strength).toBeGreaterThan(1);
    expect(q3.attackers[1]!.turnedAway).toBe(false);
  });
  it("the orb draws: the defenders' dragons first, in list order, troops 0 too", () => {
    const b = battle([unit(UnitType.Dragon, 0, 0), unit(UnitType.Dragon, 1, 0)], [unit(UnitType.Dragon, 1, 0), inf(100, 3, { item: Item.Orb })], { attOrder: 0 });
    const r = resolve(b, scripted([P10, P90, P90, ...same(0.5, 30)]));
    expect(r.defenders.map((u) => u.turnedAway)).toEqual([true, false]);
    expect(r.attackers.map((u) => u.turnedAway)).toEqual([false, false]);
    const r2 = resolve(b, scripted([P90, P90, P10, ...same(0.5, 30)]));
    expect(r2.defenders.map((u) => u.turnedAway)).toEqual([false, false]);
    expect(r2.attackers.map((u) => u.turnedAway)).toEqual([true, false]);
  });
  it('a turned-away dragon of troops 0 keeps its result of troops 0', () => {
    const b = battle([unit(UnitType.Dragon, 0, 0, { fatigue: 3 }), inf(100, 3)], [inf(100, 3, { item: Item.Orb })], { attOrder: 0 });
    const r = resolve(b, scripted([P10, ...same(0.5, 30)]));
    expect(r.defenders[0]!).toEqual({ strength: 1, loss: 0, troopsAfter: 0, eliminated: false, fatigueAfter: 3, qualityUp: false, turnedAway: true });
  });
});

describe('resolve: the odds and the fleets rule', () => {
  it('odds 500 when the attackers fifth is above the defenders strength; at least 50', () => {
    expect(resolve(battle([inf(10, 1)], [inf(100, 3)], { attOrder: 0 }), () => 0.5).odds).toBe(500);
    // fifth 60 against 61: not above.
    expect(resolve(battle([inf(60, 1)], [inf(100, 3)], { attOrder: 0 }), () => 0.5).odds).toBe(491);
    expect(resolve(battle([inf(100, 3)], [inf(10, 1)], { attOrder: 0 }), () => 0.5).odds).toBe(50);
  });
  const fleets = (defenders: CombatUnit[], computer: [boolean, boolean], attacker: 0 | 1 = 0) =>
    resolve(battle(defenders, [inf(100, 3)], { computer, attacker }), () => 0.5);
  it("the computer's defending fleets retreat when they are nearly all its troops", () => {
    expect(fleets([unit(UnitType.Fleet, 100, 3)], [false, true]).defRetreats).toBe(true);
    expect(fleets([unit(UnitType.Fleet, 100, 3)], [true, false]).defRetreats).toBe(false);
    expect(fleets([unit(UnitType.Fleet, 100, 3)], [true, false], 1).defRetreats).toBe(true);
    expect(fleets([unit(UnitType.Fleet, 100, 3)], [false, false]).defRetreats).toBe(false);
    expect(fleets([unit(UnitType.Fleet, 100, 3), inf(4, 3)], [false, true]).defRetreats).toBe(true);
    expect(fleets([unit(UnitType.Fleet, 100, 3), inf(5, 3)], [false, true]).defRetreats).toBe(false);
  });
  it("the fleets' rule is skipped when the odds are 500", () => {
    // Destroyed and retreating either way: the order shows in the chance of attacking again.
    const b = (defenders: CombatUnit[]) => resolve(battle(defenders, [inf(10, 7)], { computer: [false, true] }), () => 0.5);
    expect(b([unit(UnitType.Fleet, 1, 1)]).odds).toBe(500);
    expect(b([unit(UnitType.Fleet, 1, 1)]).attackAgain).toBe(40);
    expect(b([unit(UnitType.Fleet, 10, 7)]).odds).toBeLessThan(500);
    expect(b([unit(UnitType.Fleet, 10, 7)]).attackAgain).toBe(50);
  });
  it("the defender's terrain bonus reads the order as given, before the fleets' rule", () => {
    const b = battle([unit(UnitType.Fleet, 100, 3)], [inf(100, 3)], { computer: [false, true], terrain: Terrain.Tunnel });
    const r = resolve(b, () => 0.5);
    expect(r.defRetreats).toBe(true);
    expect(r.defenders[0]!.strength).toBe(last(strengthSteps(unit(UnitType.Fleet, 100, 3), SB({ role: 0, terrain: Terrain.Tunnel, defOrder: 1 }))));
  });
  it("the fleets' rule changes the posture: with the computer's fleets losses are as for retreat", () => {
    // Fleet and a cavalry of 4: minimal losses do not hold (|fleets − troops| < 20 does... so use pegasi).
    const b = (computer: [boolean, boolean]) => resolve(battle([unit(UnitType.Fleet, 100, 3), unit(UnitType.Pegasus, 3, 3)], [inf(100, 3), unit(UnitType.Pegasus, 50, 3)], { computer, attOrder: 0 }), () => 0.5);
    // Attacking fliers: no minimal rule 3; posture 3 (10%) against 0 (5%).
    const human = b([false, false]);
    const comp = b([false, true]);
    expect(comp.attLoss).toBeLessThan(human.attLoss);
  });
});

describe('resolve: the losses', () => {
  it('the posture: 3 × the defender order + the attacker order', () => {
    // Worked battle A with other orders: attLoss stage 25 × pct ÷ 100.
    const at = (defOrder: number, attOrder: number) => resolve({ ...A(), defOrder, attOrder }, () => 0.5).attLoss;
    expect(at(1, 1)).toBe(10);
    expect(at(1, 2)).toBe(Math.floor(25 * 1 / 10 * 0.5 + 25));
    expect(at(2, 2)).toBe(Math.floor(37.5 / 10 * 0.5 + 37));
    expect(at(0, 0)).toBe(1);
    expect(at(1, 0)).toBe(2);
  });
  it('minimal losses: pct 1', () => {
    // Nearly all dragons, ordered to Dragon Fear: minimal.
    const r = resolve(battle([inf(100, 3)], [unit(UnitType.Dragon, 5, 3)], { attOrder: 2 }), () => 0.5);
    expect(r.attLoss).toBe(0);
    // With Attack and the attacker's order not 0: not minimal.
    const r2 = resolve(battle([inf(100, 3)], [unit(UnitType.Dragon, 5, 3)], { attOrder: 2, attDragons: 1 }), () => 0.5);
    expect(r2.attLoss).toBeGreaterThan(0);
  });
  it('winter (every fifth turn) halves the attacker loss', () => {
    expect(resolve({ ...A(), turn: 10 }, () => 0.5).attLoss).toBe(5);
    expect(resolve({ ...A(), turn: 15 }, () => 0.5).attLoss).toBe(5);
    expect(resolve({ ...A(), turn: 9 }, () => 0.5).attLoss).toBe(10);
  });
  it('the event scale: × 1.2 for event 7, × 0.7 for event 8 (FAC: 10 gives 11 and 6)', () => {
    // 1.2 × 10 is just below 12 in the FAC.
    expect(resolve({ ...A(), event: 7 }, () => 0.5).attLoss).toBe(11);
    expect(resolve({ ...A(), event: 8 }, () => 0.5).attLoss).toBe(6);
    expect(resolve({ ...A(), event: 6 }, () => 0.5).attLoss).toBe(10);
  });
  it("the defender's loss: × odds ÷ 150, + 2 × the defenders' dragons", () => {
    const r = resolve(battle([inf(100, 3), unit(UnitType.Dragon, 3, 3)], [inf(100, 3, { item: Item.Lance })], { attOrder: 1 }), () => 0.5);
    const b0 = Math.floor(r.odds / 150 * 10);
    expect(r.defLoss).toBe(Math.floor((b0 + 6) / 10 * 0.5 + b0 + 6));
  });
  it('destroyed: the defender loses all, the attacker D ÷ 5 × r + D ÷ 4', () => {
    const r = resolve(battle([inf(10, 1)], [inf(1000, 5)], { attOrder: 2 }), () => 0.5);
    expect([r.destroyed, r.defLoss, r.attLoss]).toEqual([true, 10, 3]);
    // Above 10 troops, the defender is destroyed when its loss reaches its troops less 10.
    const r2 = resolve(battle([inf(20, 1)], [inf(1000, 5)], { attOrder: 2 }), () => 0.5);
    expect([r2.destroyed, r2.defLoss]).toEqual([true, 20]);
    expect(resolve(A(), () => 0.5).destroyed).toBe(false);
  });
});

describe('resolve: spreading the losses', () => {
  it('troops 0: no loss, no change', () => {
    const r = resolve(battle([inf(100, 3), inf(0, 3, { fatigue: 7 })], [inf(100, 3)]), () => 0.5);
    expect(r.defenders[1]!).toEqual({ strength: 1, loss: 0, troopsAfter: 0, eliminated: false, fatigueAfter: 7, qualityUp: false, turnedAway: false });
  });
  it('a citadel: no loss, no fatigue', () => {
    const r = resolve(battle([inf(100, 3), unit(UnitType.Citadel, 30, 3, { fatigue: 3 })], [inf(100, 3)]), () => P99);
    expect(r.defenders[1]!).toEqual({ strength: 1, loss: 0, troopsAfter: 30, eliminated: false, fatigueAfter: 3, qualityUp: false, turnedAway: false });
    const w = resolve(battle([inf(5, 3), unit(UnitType.Citadel, 3, 3)], [inf(100, 3)]), () => P99);
    expect(w.defenders[1]!).toMatchObject({ loss: 0, troopsAfter: 3, eliminated: false, fatigueAfter: 0 });
  });
  it('a share: troops ÷ side troops × side loss, then × (130 − 10 × quality)% + the flat extra', () => {
    // Worked battle A: defLoss 6: 6 × 1 + 1 = 7; enemy above 100: the extra 1 + 3 × r.
    const r = run(battle([inf(100, 3)], [inf(101, 3)]), same(0.5, 9));
    expect(r.defenders[0]!.loss).toBe(Math.floor(r.defLoss + 1 + 1.5));
    expect(resolve({ ...A(), defenders: [inf(100, 5)] }, () => 0.5).defenders[0]!.loss).toBe(Math.floor(0.8 * resolve({ ...A(), defenders: [inf(100, 5)] }, () => 0.5).defLoss + 1));
  });
  it('armour: × f ÷ 10 + 1, f 7 + side, less 2 for the Highlord against dragons', () => {
    const lossOf = (u: CombatUnit, attacker: 0 | 1, atts: CombatUnit[] = [inf(100, 3)]) =>
      resolve(battle([u, inf(100, 3)], atts, { attacker }), () => 0.5).defenders[0]!.loss;
    for (const [attacker, f, atts] of [[0, 8, undefined], [1, 7, undefined], [1, 5, [inf(100, 3), unit(UnitType.Dragon, 1, 3)]], [0, 8, [inf(100, 3), unit(UnitType.Dragon, 1, 3)]]] as const) {
      const plainLoss = lossOf(inf(50, 3), attacker, atts as CombatUnit[] | undefined);
      expect(lossOf(inf(50, 3, { item: Item.Armour }), attacker, atts as CombatUnit[] | undefined), `attacker ${attacker}, f ${f}`)
        .toBe(fac(10).divInto(f).mul(plainLoss).add(1).int().st());
    }
    // Item 10 is a lance with armour: against item 9, a lance alone, only the armour differs.
    expect(lossOf(inf(50, 3, { item: Item.LanceArmour }), 0)).toBe(fac(10).divInto(8).mul(lossOf(inf(50, 3, { item: Item.Lance }), 0)).add(1).int().st());
  });
  it('a leader: lost when the roll is not below 87 + type + quality ÷ 2 (− 10 when wiped)', () => {
    const lead = (q: number) => unit(UnitType.Leader, 1, q);
    // Not wiped, r 87.5 below 94: saved.
    expect(resolve(battle([inf(100, 3), lead(0)], [inf(100, 3)]), () => 0.875).defenders[1]!.loss).toBe(0);
    // Wiped (the defender destroyed): the limit 84, r 87.5: lost, and eliminated.
    expect(resolve(battle([inf(5, 3), lead(0)], [inf(100, 3)]), () => 0.875).defenders[1]!).toMatchObject({ loss: 1, troopsAfter: 0, eliminated: true });
    // r 99 above 94: lost.
    expect(resolve(battle([inf(100, 3), lead(0)], [inf(100, 3)]), () => P99).defenders[1]!.loss).toBe(1);
    // A wizard's limit is 2 higher, and quality adds half: r 95 against 94 + 2 ÷ 2 = 95: lost; quality 3: saved.
    expect(resolve(battle([inf(100, 3), lead(2)], [inf(100, 3)]), () => P95).defenders[1]!.loss).toBe(1);
    expect(resolve(battle([inf(100, 3), lead(3)], [inf(100, 3)]), () => P95).defenders[1]!.loss).toBe(0);
    expect(resolve(battle([inf(100, 3), unit(UnitType.Wizard, 1, 0)], [inf(100, 3)]), () => P95).defenders[1]!.loss).toBe(0);
    expect(resolve(battle([inf(100, 3), unit(UnitType.Wizard, 1, 0)], [inf(100, 3)]), () => P97).defenders[1]!.loss).toBe(1);
  });
  it("a leader: saved when one of its side's leaders or wizards was lost before it", () => {
    const r = resolve(battle([inf(100, 3), unit(UnitType.Wizard, 1, 0), unit(UnitType.Leader, 1, 0)], [inf(100, 3), unit(UnitType.Leader, 1, 0)]), () => P99);
    expect(r.defenders.map((u) => u.loss)).toEqual([r.defenders[0]!.loss, 1, 0]);
    // The attackers count afresh.
    expect(r.attackers[1]!.loss).toBe(1);
    expect(r.defenders[2]!).toMatchObject({ troopsAfter: 1, eliminated: false });
  });
  it('wiped out: every other unit loses all its troops', () => {
    const r = resolve(battle([inf(6, 3), unit(UnitType.Cavalry, 4, 3), unit(UnitType.Citadel, 2, 3)], [inf(100, 3)]), () => 0.5);
    expect(r.defenders.map((u) => [u.loss, u.troopsAfter, u.eliminated])).toEqual([[6, 0, true], [4, 0, true], [0, 2, false]]);
  });
  it('the elimination thresholds: below 20 troops for infantry, cavalry, pegasi, griffons and Draconians, below 1 for the rest', () => {
    const b = (u: CombatUnit) => resolve(battle([inf(100, 3), u], [inf(100, 3)]), () => 0.5).defenders[1]!;
    for (const type of [UnitType.Infantry, UnitType.Cavalry, UnitType.Pegasus, UnitType.Griffon, UnitType.Draconian]) {
      expect(b(unit(type, 20, 3)), `type ${type}`).toMatchObject({ eliminated: true, troopsAfter: 0, loss: 20 });
    }
    expect(b(unit(UnitType.Fleet, 20, 3))).toMatchObject({ eliminated: false });
    expect(b(unit(UnitType.Fleet, 1, 3))).toMatchObject({ eliminated: true, troopsAfter: 0, loss: 1 });
    const inf40 = b(inf(40, 3));
    expect(inf40.eliminated).toBe(false);
    expect(inf40.troopsAfter).toBe(40 - inf40.loss);
  });
  it('the retreat reduction: × (120 − 2 × quality − 50 for cavalry)%, fatigue + 2, for the side ordered to retreat', () => {
    const defs = [inf(44, 0), inf(56, 0)];
    const r = resolve(battle(defs, [inf(55, 3)], { defOrder: 0, attOrder: 2 }), () => 0.5);
    expect(r.defenders[0]!).toMatchObject({ loss: 11, fatigueAfter: 6 });
    // Cavalry: × 70%; the order for the attackers is their own.
    const c = resolve(battle([unit(UnitType.Cavalry, 44, 0), inf(56, 0)], [inf(55, 3)], { defOrder: 0, attOrder: 2 }), () => 0.5);
    expect(c.defenders[0]!.fatigueAfter).toBe(6);
    const att = resolve({ ...A(), attOrder: 0 }, () => 0.5);
    expect(att.attackers[0]!.fatigueAfter).toBe(6);
    expect(att.defenders[0]!.fatigueAfter).toBe(4);
    // Not when wiped, nor for leaders, wizards and dragons; fleets too.
    expect(resolve(battle([inf(5, 3, { fatigue: 1 })], [inf(100, 3)], { defOrder: 0 }), () => 0.5).defenders[0]!.fatigueAfter).toBe(5);
    const mixed = resolve(battle([inf(100, 3), unit(UnitType.Leader, 1, 3), unit(UnitType.Fleet, 10, 3), unit(UnitType.Dragon, 1, 3)], [inf(100, 3, { item: Item.Lance })], { defOrder: 0 }), () => 0.5);
    expect(mixed.defenders.map((u) => u.fatigueAfter)).toEqual([6, 4, 6, 4]);
  });
  it('the retreat reduction uses the cavalry rate', () => {
    // The same share for infantry and cavalry: the cavalry's loss × 70% against × 120%.
    const r = (type: UnitType) => resolve(battle([unit(type, 50, 0), inf(50, 0)], [inf(100, 3)], { defOrder: 0, attOrder: 2 }), () => 0.5);
    const i = r(UnitType.Infantry);
    const c = r(UnitType.Cavalry);
    expect(c.defLoss).toBeGreaterThan(0);
    const pre = Math.floor(1.3 * Math.floor(0.5 * c.defLoss) + 1);
    expect(c.defenders[0]!.loss).toBe(fac(100).divInto(70).mul(pre).int().st());
    expect(i.defenders[0]!.loss).toBe(fac(100).divInto(120).mul(pre).int().st());
  });
  it('fatigue: + 4, at most 24', () => {
    const r = resolve(battle([inf(100, 3, { fatigue: 22 })], [inf(100, 3, { fatigue: 19 })]), () => 0.5);
    expect([r.defenders[0]!.fatigueAfter, r.attackers[0]!.fatigueAfter]).toEqual([24, 23]);
    expect(resolve(battle([inf(100, 3, { fatigue: 30 })], [inf(100, 3)]), () => 0.5).defenders[0]!.fatigueAfter).toBe(24);
  });
  it('experience: quality up for infantry, cavalry, leaders and Draconians below 7, not when eliminated', () => {
    const up = (u: CombatUnit) => resolve(battle([inf(100, 3), u], [inf(100, 3)]), () => P99).defenders[1]!.qualityUp;
    expect(up(inf(50, 3))).toBe(true);
    expect(up(unit(UnitType.Cavalry, 50, 6))).toBe(true);
    expect(up(unit(UnitType.Draconian, 50, 3))).toBe(true);
    expect(up(unit(UnitType.Leader, 2, 3))).toBe(true);
    expect(up(inf(50, 7))).toBe(false);
    for (const type of [UnitType.Fleet, UnitType.Pegasus, UnitType.Griffon, UnitType.Wizard, UnitType.Dragon]) expect(up(unit(type, 50, 3)), `type ${type}`).toBe(false);
    expect(up(inf(20, 3))).toBe(false);
    expect(up(unit(UnitType.Leader, 1, 3))).toBe(false);
    expect(resolve(A(), () => P90).defenders[0]!.qualityUp).toBe(false);
  });
  it('experience: v = r × (98 + turn ÷ 6), above 94 (FAC: turn 1 with this draw gives 94, not above)', () => {
    const e = D32(4112668175);
    expect(resolve({ ...A(), turn: 1 }, () => e).defenders[0]!.qualityUp).toBe(false);
    expect(resolve({ ...A(), turn: 8 }, () => e).defenders[0]!.qualityUp).toBe(true);
  });
});

describe('resolve: fleets in the spreading', () => {
  const N = D32(858993459);
  it('n: 3 + (n − 2) × r when above 2; the loss r × 2 + own share × n', () => {
    // 21 dragons, so 21 fliers: n = 7.12, then 3 + 5.12 × 0.2 = 4.02; the loss INT(0 + 4.02).
    const b = battle([unit(UnitType.Fleet, 10, 3)], [unit(UnitType.Dragon, 21, 3)]);
    const r = run(b, [0.5, 0.5, N, 0, 0.5, 0.5, 0.5, 0.5, 0.5]);
    expect(r.defenders[0]!).toMatchObject({ loss: 4, troopsAfter: 6, eliminated: false, fatigueAfter: 4 });
  });
  it('FAC: 23 dragons and 75 fliers, r 42 ÷ 64: n just below 7, the loss 6 (JavaScript 7)', () => {
    // The doc's own case (21 dragons, no fliers) cannot be given to resolve: dragons are fliers.
    const b = battle([unit(UnitType.Fleet, 10, 3)], [unit(UnitType.Dragon, 23, 3), unit(UnitType.Pegasus, 52, 3)]);
    const r = run(b, [0.5, 0.5, 42 / 64, 0, ...same(0.5, 7)]);
    expect(r.defenders[0]!).toMatchObject({ loss: 6, troopsAfter: 4 });
  });
  it('the cap: 1 + 4 × the defender order + 3 × the attacker order, halved with the attacker order 0', () => {
    const b = battle([unit(UnitType.Fleet, 10, 3)], [unit(UnitType.Dragon, 21, 3)], { attOrder: 0 });
    expect(run(b, [0.5, 0.5, N, 0, 0.5, 0.5, 0.5, 0.5]).defenders[0]!.loss).toBe(2);
    const b2 = battle([unit(UnitType.Fleet, 10, 3)], [unit(UnitType.Dragon, 21, 3)], { attOrder: 0, defOrder: 2 });
    expect(run(b2, [0.5, 0.5, N, 0, 0.5, 0.5, 0.5, 0.5]).defenders[0]!.loss).toBe(4);
    const b3 = battle([unit(UnitType.Fleet, 10, 3)], [unit(UnitType.Dragon, 21, 3)], { defOrder: 0 });
    expect(run(b3, [0.5, 0.5, N, 0, 0.5, 0.5, 0.5, 0.5, 0.5]).defenders[0]!.loss).toBe(4);
    const b4 = battle([unit(UnitType.Fleet, 10, 3)], [unit(UnitType.Dragon, 21, 3)], { defOrder: 0, attOrder: 2 });
    expect(run(b4, [0.5, 0.5, P99, 0, 0.5, 0.5, 0.5, 0.5, 0.5]).defenders[0]!.loss).toBe(7);
  });
  it("an attacking fleet's cap reads the same orders: the defender's, then the attacker's", () => {
    // Defending dragons 21 (n 7); the attackers: a fleet of 10 and enough infantry.
    const b = (defOrder: number, attOrder: number) => battle([unit(UnitType.Dragon, 21, 3), inf(100, 3)], [unit(UnitType.Fleet, 10, 3), inf(200, 3)], { defOrder, attOrder });
    const loss = (defOrder: number, attOrder: number) => resolve(b(defOrder, attOrder), () => 0.75).attackers[0]!.loss;
    // n = 3 + 5 × 0.75 = 6.75; the loss INT(1.5 + n or the cap).
    expect(loss(1, 1)).toBe(Math.floor(1.5 + 6.75));
    expect(loss(0, 1)).toBe(Math.floor(1.5 + 4));
    expect(loss(1, 0)).toBe(Math.floor(1.5 + 2.5));
    expect(loss(0, 2)).toBe(Math.floor(1.5 + 6.75));
  });
  it("a fleet's share of its side's fleets: own troops ÷ the side's fleet troops", () => {
    const r = resolve(battle([unit(UnitType.Fleet, 10, 3), unit(UnitType.Fleet, 30, 3), inf(100, 3)], [unit(UnitType.Dragon, 21, 3), inf(100, 3)]), () => 0.75);
    expect(r.defenders[0]!.loss).toBe(Math.floor(1.5 + 0.25 * 6.75));
    expect(r.defenders[1]!.loss).toBe(Math.floor(1.5 + 0.75 * 6.75));
  });
  it('n from the enemy fliers: ÷ 175', () => {
    const r = resolve(battle([unit(UnitType.Fleet, 10, 3), inf(100, 3)], [unit(UnitType.Pegasus, 350, 3), inf(100, 3)]), () => 0);
    // n 2: no draw; loss INT(0 + 2).
    expect(r.defenders[0]!.loss).toBe(2);
    // 178 fliers (the dragon counts) and 3 dragons: n just above 2, so 3 + (n − 2) × 0.
    const r2 = resolve(battle([unit(UnitType.Fleet, 10, 3), inf(100, 3)], [unit(UnitType.Pegasus, 175, 3), unit(UnitType.Dragon, 3, 3), inf(100, 3)]), () => 0);
    expect(r2.defenders[0]!.loss).toBe(3);
  });
});

describe('resolve: dragons in the spreading', () => {
  const dragon = (troops: number) => unit(UnitType.Dragon, troops, 3);
  it("exposed by the enemy's lances: lost when r is above 95 − risk", () => {
    // Risk 20 (lances) + 10 (side troops below 50) = 30: limit 65.
    const b = (computer?: [boolean, boolean]) => battle([dragon(2)], [inf(100, 3, { item: Item.Lance })], { computer });
    expect(resolve(b(), () => P70).defenders[0]!).toMatchObject({ loss: 1, troopsAfter: 1 });
    // The computer's dragons: risk × 2 ÷ 3 = 20, limit 75.
    expect(resolve(b([false, true]), () => P70).defenders[0]!).toMatchObject({ loss: 0, troopsAfter: 2 });
    expect(resolve(b([true, false]), () => P70).defenders[0]!).toMatchObject({ loss: 1, troopsAfter: 1 });
    expect(resolve(b(), () => P60).defenders[0]!).toMatchObject({ loss: 0 });
  });
  it('exposed by its own order to attack; else not lost by the exposure roll', () => {
    const b = (defDragons: number) => battle([dragon(2), inf(100, 3)], [inf(100, 3)], { defDragons });
    expect(resolve(b(1), () => P99).defenders[0]!.loss).toBe(1);
    expect(resolve(b(0), () => P99).defenders[0]!.loss).toBe(0);
    // The attackers' order is their own.
    const a = (attDragons: number) => battle([inf(400, 3)], [dragon(2), inf(100, 3)], { attDragons });
    expect(resolve(a(1), () => P99).attackers[0]!.loss).toBe(1);
    expect(resolve(a(0), () => P99).attackers[0]!.loss).toBe(0);
  });
  it('the risk: + 15 when more than 3 of the side dragons are lost already', () => {
    // Five dragons of 1 exposed to lances, all draws 0.66: limit 65 (lost) until four are lost, then 50.
    const many = same(0, 5).map(() => dragon(1));
    const r = resolve(battle(many, [inf(100, 3, { item: Item.Lance })]), () => P66);
    expect(r.defenders.map((u) => u.loss)).toEqual([1, 1, 1, 1, 1]);
    const r2 = resolve(battle([...many, inf(100, 3)], [inf(100, 3, { item: Item.Lance })]), () => 0.65625);
    // Side troops 105: risk 20, limit 75: none lost at 65.6; with the + 10 too it is 65.
    expect(r2.defenders.slice(0, 5).map((u) => u.loss)).toEqual([0, 0, 0, 0, 0]);
  });
  it('the duel: with dragons on both sides, lost when a is above own ÷ all × 200', () => {
    const b = battle([dragon(1), inf(200, 3)], [dragon(1), inf(200, 3)]);
    // a = 180 above 100: lost; not exposed, so the exposure roll changes nothing.
    expect(resolve(b, () => P90).defenders[0]!.loss).toBe(1);
    expect(resolve(b, () => P40).defenders[0]!.loss).toBe(0);
    const b2 = battle([dragon(3), inf(200, 3)], [dragon(1), inf(200, 3)]);
    // Own 3 of 4: share 150.
    expect(resolve(b2, () => P74).defenders[0]!.loss).toBe(0);
    expect(resolve(b2, () => P76).defenders[0]!.loss).toBe(1);
  });
  it('a safe attacking dragon is not lost, and a wiped dragon keeps its troops unless the roll takes one', () => {
    const r = resolve(battle([inf(5, 3)], [dragon(2)]), () => P99);
    expect(r.attackers[0]!).toMatchObject({ loss: 0, troopsAfter: 2, eliminated: false, fatigueAfter: 4 });
    const w = resolve(battle([dragon(2)], [inf(100, 3)]), () => 0.5);
    expect(w.defenders[0]!).toMatchObject({ loss: 0, troopsAfter: 2 });
  });
  it('a dragon of 1 lost is eliminated', () => {
    const r = resolve(battle([dragon(1)], [inf(100, 3, { item: Item.Lance })]), () => P99);
    expect(r.defenders[0]!).toMatchObject({ loss: 1, troopsAfter: 0, eliminated: true });
  });
});

describe('resolve: who retreats', () => {
  it('the defender retreats by order, or when it loses all its troops', () => {
    expect(resolve({ ...A(), defOrder: 0 }, () => 0.5).defRetreats).toBe(true);
    expect(resolve(battle([inf(5, 3)], [inf(100, 3)], { attOrder: 0 }), () => 0.5).defRetreats).toBe(true);
    expect(resolve(A(), () => 0.5).defRetreats).toBe(false);
  });
  it('the defender retreats when only leaders and wizards are left, if the attacker presses', () => {
    // On a fortress the defender's and the attacker's rolls are not made: step 7.1 alone decides.
    const atts = [inf(30, 1)];
    const r = resolve(battle([inf(30, 3), unit(UnitType.Leader, 1, 3), unit(UnitType.Wizard, 1, 3)], atts, { defOrder: 2, terrain: Terrain.Fortress }), () => 0.5);
    // A count of 2 leaders and wizards against 3 units left: no.
    expect(r.defRetreats).toBe(false);
    const gone = (attOrder: number) => resolve(battle([inf(20, 3), unit(UnitType.Leader, 1, 3)], atts, { attOrder, defOrder: 2, terrain: Terrain.Fortress }), () => 0.5);
    expect(gone(1).destroyed).toBe(false);
    expect(gone(1).defenders[0]!.eliminated).toBe(true);
    expect(gone(1).defenders[1]!.troopsAfter).toBe(1);
    expect(gone(1).defRetreats).toBe(true);
    expect(gone(0).defenders[0]!.eliminated).toBe(true);
    expect(gone(0).defRetreats).toBe(false);
  });
  it('the attacker retreats by order', () => {
    const r = resolve({ ...A(), attOrder: 0 }, () => 0.5);
    expect([r.defRetreats, r.attRetreats]).toEqual([false, true]);
  });
  it("the defender's roll: its loss above troops ÷ 9 and the roll above loss ÷ troops × 160", () => {
    const b = battle([inf(50, 3)], [inf(100, 3)]);
    const r = run(b, same(0.5, 8));
    expect([r.defLoss, r.defRetreats, r.attRetreats]).toEqual([10, true, false]);
    const r2 = run(b, [...same(0.5, 7), 0.25, 0.5]);
    expect([r2.defRetreats, r2.attRetreats]).toEqual([false, false]);
  });
  it('the fix `retreat`: the roll below the share instead', () => {
    const b = battle([inf(50, 3)], [inf(100, 3)], { fixRetreat: true });
    expect(run(b, [...same(0.5, 7), 0.25]).defRetreats).toBe(true);
    expect(run(b, same(0.5, 9)).defRetreats).toBe(false);
  });
  it('the defender holds a fortified square unless it loses everything', () => {
    const r = resolve({ ...A(), terrain: Terrain.Fortress }, () => P99);
    expect([r.defRetreats, r.attRetreats]).toEqual([false, false]);
  });
  it("the attacker's roll: its loss above half its troops, or above a third with the roll above 70", () => {
    // Attackers of 30: attLoss 13, above 10 (a third), not above 15 (half); the defender's roll
    // does not decide (its loss 4 is not above 100 ÷ 9).
    const b = battle([inf(100, 3)], [inf(30, 3)], { attOrder: 2 });
    const lo = run(b, same(0.5, 9));
    expect([lo.attLoss, lo.defLoss, lo.defRetreats, lo.attRetreats]).toEqual([13, 4, false, false]);
    const v = same(0.5, 9);
    v[8] = 0.75;
    expect(run(b, v).attRetreats).toBe(true);
    v[8] = P70;
    expect(run(b, v).attRetreats).toBe(true);
    v[8] = 0.6875;
    expect(run(b, v).attRetreats).toBe(false);
    // Above half: retreats whatever the roll.
    const big = battle([inf(100, 3)], [inf(12, 3)], { attOrder: 2, defOrder: 2 });
    const r = resolve(big, () => 0.25);
    expect(r.attLoss).toBeGreaterThan(6);
    expect(r.attRetreats).toBe(true);
    // Not above a third: no retreat whatever the roll.
    const small = resolve(A(), () => P99);
    expect(small.attLoss).toBeLessThanOrEqual(100 / 3);
    expect([small.defRetreats, small.attRetreats]).toEqual([false, false]);
  });
});

describe('resolve: the chance of attacking again', () => {
  const d5 = [inf(5, 3)];
  it('20 × the attacker order − 10 × the defender order + 100 if strong + 30 if destroyed', () => {
    expect(resolve(battle(d5, [inf(40, 3)]), () => 0.5).attackAgain).toBe(40);
    expect(resolve(battle(d5, [inf(40, 3)], { attOrder: 2 }), () => 0.5).attackAgain).toBe(60);
    expect(resolve(battle(d5, [inf(40, 3)], { defOrder: 0 }), () => 0.5).attackAgain).toBe(50);
    expect(resolve(battle(d5, [inf(50, 3)]), () => 0.5).attackAgain).toBe(40);
    expect(resolve(battle(d5, [inf(51, 3)]), () => 0.5).attackAgain).toBe(100);
    expect(resolve(battle(d5, [inf(40, 3), unit(UnitType.Dragon, 2, 3)]), () => 0.5).attackAgain).toBe(100);
    expect(resolve(battle(d5, [inf(36, 3), unit(UnitType.Dragon, 2, 3)]), () => 0.5).attackAgain).toBe(40);
    // Not destroyed: no + 30.
    expect(resolve({ ...A(), defOrder: 0 }, () => 0.5).attackAgain).toBe(20);
  });
  it('limited to 0 to 100', () => {
    expect(resolve(battle(d5, [inf(40, 3)], { defOrder: 9 }), () => 0.5).attackAgain).toBe(0);
    expect(resolve(battle(d5, [inf(40, 3)], { defOrder: 5 }), () => 0.5).attackAgain).toBe(0);
    expect(resolve(battle(d5, [inf(100, 3)], { attOrder: 2 }), () => 0.5).attackAgain).toBe(100);
  });
  it('0 unless the defender retreats and the attacker does not, and would advance', () => {
    expect(resolve(A(), () => 0.5).attackAgain).toBe(0);
    expect(resolve(battle(d5, [inf(40, 3)], { advance: false }), () => 0.5).attackAgain).toBe(0);
    expect(resolve(battle(d5, [inf(40, 3)], { advance: true }), () => 0.5).attackAgain).toBe(40);
    expect(resolve(battle(d5, [inf(40, 3)], { attOrder: 0 }), () => 0.5).attackAgain).toBe(0);
  });
  it('0 on a river, beyond terrain 18, and in the mountains without ogres or dwarves among the attackers', () => {
    const t = (terrain: number, atts: CombatUnit[] = [inf(40, 3)]) => resolve(battle(d5, atts, { terrain }), () => 0.5).attackAgain;
    expect(t(Terrain.River)).toBe(0);
    expect(t(Terrain.Marsh)).toBe(0);
    expect(t(Terrain.Desert)).toBe(0);
    expect(t(Terrain.FortifiedCity)).toBe(40);
    expect(t(Terrain.Stream)).toBe(40);
    expect(t(Terrain.Forest)).toBe(40);
    expect(t(Terrain.Mountain)).toBe(0);
    expect(t(Terrain.Mountain, [inf(40, 3, { race: Race.Ogre })])).toBe(40);
    expect(t(Terrain.Mountain, [inf(30, 3), inf(10, 3, { race: Race.Dwarf })])).toBe(40);
    expect(t(Terrain.Mountain, [inf(40, 3, { race: Race.Elf })])).toBe(0);
    expect(resolve(battle([inf(5, 3, { race: Race.Ogre })], [inf(40, 3)], { terrain: Terrain.Mountain }), () => 0.5).attackAgain).toBe(0);
  });
});

describe('resolve: the defaults', () => {
  const rich = (more: Partial<Battle> = {}): Battle => battle(
    [inf(100, 3), unit(UnitType.Dragon, 2, 3), unit(UnitType.Leader, 1, 3, { rating: 4 })],
    [unit(UnitType.Cavalry, 120, 3, { item: Item.Lance }), unit(UnitType.Dragon, 2, 3), inf(60, 4, { item: Item.Gnome })],
    { terrain: Terrain.Mountain, ...more });
  const explicit: Partial<Battle> = { defDragons: 0, attDragons: 0, level: 3, turn: 8, event: 0, surround: 100, computer: [false, false], advance: true, fixRetreat: false };
  it("a battle's missing fields take their defaults", () => {
    for (const v of [P10, 0.5, P90, P97]) {
      expect(resolve(rich(), () => v)).toEqual(resolve(rich(explicit), () => v));
      expect(resolve({ ...A(), defOrder: 0 }, () => v)).toEqual(resolve({ ...A(), defOrder: 0, ...explicit }, () => v));
      expect(resolve(battle([inf(5, 3)], [inf(40, 3)]), () => v)).toEqual(resolve(battle([inf(5, 3)], [inf(40, 3)], explicit), () => v));
    }
  });
  it('each default matters: another value gives another result', () => {
    const base = resolve(rich(), () => 0.5);
    for (const [k, other] of [['defDragons', 1], ['attDragons', 1], ['level', 2], ['turn', 10], ['event', 9], ['surround', 50], ['fixRetreat', true]] as const) {
      expect(resolve(rich({ [k]: other }), () => 0.5), k).not.toEqual(base);
    }
    expect(resolve(battle([inf(5, 3)], [inf(40, 3)], { advance: false }), () => 0.5)).not.toEqual(resolve(battle([inf(5, 3)], [inf(40, 3)]), () => 0.5));
    expect(resolve({ ...A(), turn: 7 }, () => P947)).not.toEqual(resolve(A(), () => P947));
    const fleet = battle([unit(UnitType.Fleet, 100, 3)], [inf(100, 3)]);
    expect(resolve(fleet, () => 0.5)).toEqual(resolve({ ...fleet, computer: [false, false] }, () => 0.5));
    expect(resolve(fleet, () => 0.5)).not.toEqual(resolve({ ...fleet, computer: [false, true] }, () => 0.5));
  });
  it("a unit's missing fields take their defaults", () => {
    const full = (u: CombatUnit): CombatUnit => ({ item: 0, fatigue: 0, race: 22, fort: 0, op: 1, rating: 0, terrain: 0, tile: 0, ...u });
    const b = rich();
    const bf = { ...b, defenders: b.defenders.map(full), attackers: b.attackers.map(full) };
    for (const v of [P10, 0.5, P90]) expect(resolve(b, () => v)).toEqual(resolve(bf, () => v));
  });
  it("a race other than 9, 12, 13 and 14 counts as none", () => {
    const b = (race?: number) => battle([inf(100, 3, { race })], [inf(100, 3, { race })], { terrain: Terrain.Mountain });
    for (const race of [0, 10, 11, 22, 30]) expect(resolve(b(race), () => 0.5)).toEqual(resolve(b(), () => 0.5));
    expect(resolve(b(9), () => 0.5)).not.toEqual(resolve(b(), () => 0.5));
  });
});

describe('resolve: empty lists and throws', () => {
  it('no defenders: no pass over them; with the attacker order 0 nothing throws', () => {
    const r = run(battle([], [inf(100, 3)], { attOrder: 0 }), same(0.5, 4));
    expect(r.defenders).toEqual([]);
    expect([r.defStrength, r.odds, r.defLoss, r.destroyed, r.defRetreats, r.attRetreats]).toEqual([0, 500, 0, true, true, true]);
  });
  it("no defenders with the attacker pressing: throws at the retreat's share, after its draw", () => {
    const rnd = scripted(same(0.5, 5));
    expect(() => resolve(battle([], [inf(100, 3)]), rnd)).toThrow();
    expect(rnd.count()).toBe(5);
  });
  it('defenders all of troops 0 throw the same way', () => {
    const rnd = scripted(same(0.5, 5));
    expect(() => resolve(battle([inf(0, 3)], [inf(100, 3)]), rnd)).toThrow();
    expect(rnd.count()).toBe(5);
  });
  it('no units at all: throws at the odds (both strengths 0)', () => {
    const rnd = scripted(same(0.5, 5));
    expect(() => resolve(battle([], []), rnd)).toThrow();
    expect(rnd.count()).toBe(0);
  });
  it('no attackers: no pass over them', () => {
    const r = resolve(battle([inf(100, 3)], [], { attOrder: 0 }), () => 0.5);
    expect(r.attackers).toEqual([]);
    expect(r.attStrength).toBe(0);
    expect(r.odds).toBe(50);
  });
  it('keeps no state between calls', () => {
    const one = resolve(rich2(), () => 0.5);
    resolve(A(), () => P90);
    expect(resolve(rich2(), () => 0.5)).toEqual(one);
  });
  it('does not change its arguments', () => {
    const b = rich2();
    const copy = JSON.parse(JSON.stringify(b));
    resolve(b, () => 0.5);
    expect(b).toEqual(copy);
  });
});

function rich2(): Battle {
  return battle([inf(100, 3, { fatigue: 3 }), unit(UnitType.Leader, 1, 3)], [inf(150, 3, { fatigue: 2 })], { defOrder: 0 });
}

// ---- FAC cases (docs/rules/combat.md, Part 3, "FAC cases") ------------------------------------------

describe('FAC cases through resolve', () => {
  it("a side's sum: 0.96 + 23.04 stored as 24 (JavaScript 23)", () => {
    const r = resolve(battle([inf(100, 3)], [inf(1, 1, { fatigue: 1 }), inf(24, 1, { fatigue: 1 })], { attOrder: 0 }), () => 0.5);
    expect(r.attStrength).toBe(24);
  });
  it("a side's strength: 5 with a bonus of 20 is 5 (JavaScript 6)", () => {
    const r = resolve(battle([inf(4, 1, { item: Item.MedallionBanner })], [inf(100, 3)], { attOrder: 0 }), () => 0.5);
    expect([r.defBonus, r.defenders[0]!.strength, r.defStrength]).toEqual([20, 5, 5]);
  });
  it('the odds: 6 against 5 is 119 (JavaScript 120)', () => {
    const r = resolve(battle([inf(4, 1)], [inf(6, 1)], { attOrder: 0 }), () => 0.5);
    expect([r.defStrength, r.attStrength, r.odds]).toEqual([5, 6, 119]);
  });
  it("the attacker's loss: base 10, roll 20 gives 1 (JavaScript 2, then 3)", () => {
    const b = battle([inf(10, 3), unit(UnitType.Pegasus, 50, 3)], [inf(10, 3)], { defOrder: 2, attOrder: 2 });
    const r = resolve(b, scripted([0, ...same(0.5, 20)]));
    expect(r.attLoss).toBe(1);
  });
  it("the defender's loss: attLoss 3 at odds 100 gives 1 (JavaScript 2)", () => {
    const r = resolve(battle([inf(13, 1)], [inf(14, 1)], { attOrder: 2 }), () => 0.25);
    expect([r.odds, r.attLoss, r.defLoss]).toEqual([100, 3, 1]);
  });
  it("a unit's share: 2 ÷ 6 × 3 is 0 (JavaScript 1)", () => {
    const r = resolve(battle([inf(8, 1)], [unit(UnitType.Leader, 2, 0), inf(4, 3)]), () => P99);
    expect(r.attLoss).toBe(3);
    expect(r.attackers[0]!).toMatchObject({ loss: 1, troopsAfter: 1, eliminated: false, qualityUp: true });
  });
  it("a unit's loss: share 10, quality 0, extra 1 gives 13 (JavaScript 14)", () => {
    const r = run(battle([inf(100, 3)], [inf(100, 0)]), same(0.5, 9));
    expect(r.attLoss).toBe(10);
    expect(r.attackers[0]!.loss).toBe(13);
  });
  it('the extra and the loss: share 7, quality 3, the enemy above 100, this draw: 9 (JavaScript 8)', () => {
    const X = D32(1431655765);
    const r = run(battle([inf(101, 3)], [inf(100, 3)], { defOrder: 0, attOrder: 2 }), [...same(0.5, 5), X, 0.5, 0.5]);
    expect(r.attLoss).toBe(7);
    expect(r.attackers[0]!.loss).toBe(9);
  });
  it('armour: loss 10, f 7 gives 7 (JavaScript 8)', () => {
    // Size 96 (94 attackers against 100 big), roll 25: 24, × 40%: 9; the share 9, + 1: 10.
    const r = run(battle([inf(100, 3)], [inf(94, 3, { item: Item.Armour })]), same(0.5, 9));
    expect(r.attLoss).toBe(9);
    expect(r.attackers[0]!.loss).toBe(7);
  });
  it('a retreating unit: loss 10, quality 0 gives 11 (JavaScript 12)', () => {
    const r = resolve(battle([inf(44, 0), inf(56, 0)], [inf(55, 3)], { defOrder: 0, attOrder: 2 }), () => 0.5);
    expect([r.odds, r.defLoss]).toEqual([500, 16]);
    expect(r.defenders[0]!.loss).toBe(11);
  });
  it("the defender's retreat: r 32 is not above the share 32 (JavaScript: above)", () => {
    expect(fac(100).divInto(20).mul(160).st()).toBe(32);
    expect(fac(D32(1374389535)).mul(100).st()).toBe(32);
    const R = D32(1374389535);
    const b = battle([inf(100, 1)], [inf(76, 2)], { attOrder: 2 });
    const r = run(b, [0.4375, 0.25, 0.25, 0.5, 0.5, 0.5, 0.5, R, 0.5]);
    expect([r.odds, r.defLoss, r.defRetreats, r.attRetreats]).toEqual([150, 20, false, false]);
    expect(run({ ...b, fixRetreat: true }, [0.4375, 0.25, 0.25, 0.5, 0.5, 0.5, 0.5, R, 0.5]).defRetreats).toBe(false);
  });
});

// ---- Boundaries the first tests missed (found by breaking each rule in turn) --------------------

describe('resolve: more boundaries', () => {
  const dragon = (troops: number, quality = 3) => unit(UnitType.Dragon, troops, quality);
  it("a leader's missing rating is 0", () => {
    expect(sideBonus([unit(UnitType.Leader, 1, 5)], false)).toBe(0);
  });
  it("Draconians count among the defenders' big troops (the size of the losses)", () => {
    expect(resolve(battle([unit(UnitType.Draconian, 100, 3)], [inf(100, 3)]), () => 0.5).attLoss).toBe(10);
  });
  it('a gnome device with armour (item 11) alone is a gnome device', () => {
    expect(drawsOf(battle([inf(5, 3)], [inf(100, 3, { item: Item.GnomeArmour })], { attOrder: 0 }))).toBe(7);
  });
  it("a lance with armour (item 10) is a lance against the enemy's dragons", () => {
    const r = resolve(battle([inf(100, 3, { item: Item.LanceArmour })], [dragon(2), inf(100, 3)]), () => 0.5);
    expect(r.attackers[0]!.strength).toBe(last(strengthSteps(dragon(2), SB({ enemyLances: 1 }))));
  });
  it("each side's dragons see the other side's lances", () => {
    const r = resolve(battle([dragon(2), inf(100, 3)], [inf(100, 3, { item: Item.Lance })]), () => 0.5);
    expect(r.defenders[0]!.strength).toBe(last(strengthSteps(dragon(2), SB({ role: 0, enemyLances: 1 }))));
    const r2 = resolve(battle([inf(100, 3, { item: Item.Lance })], [dragon(2), inf(100, 3)]), () => 0.5);
    expect(r2.attackers[0]!.strength).toBe(last(strengthSteps(dragon(2), SB({ enemyLances: 1 }))));
    const r3 = resolve(battle([inf(100, 3)], [dragon(2), inf(100, 3, { item: Item.Lance })]), () => 0.5);
    expect(r3.attackers[0]!.strength).toBe(last(strengthSteps(dragon(2), SB({ enemyLances: 0 }))));
  });
  it("the fleets' rule needs fleets: none, and the computer's defenders keep their order", () => {
    // 3 troops, no fleets: |0 − 3| is below 5. Odds 50, not 500.
    const r = resolve(battle([inf(3, 7)], [inf(10, 1)], { computer: [false, true] }), () => 0.5);
    expect(r.odds).toBe(50);
    expect(r.attackAgain).toBe(40);
  });
  it('minimal losses: the attackers nearly all dragons means a difference below 10', () => {
    // 12 troops besides 2 dragons: not minimal.
    expect(resolve(battle([inf(100, 3)], [dragon(2), inf(12, 3)]), () => 0.5).attLoss).toBeGreaterThan(0);
    expect(resolve(battle([inf(100, 3)], [dragon(2), inf(9, 3)]), () => 0.5).attLoss).toBe(0);
  });
  it("minimal losses: the defenders' fleets within 20 of their troops, the attackers without fliers", () => {
    expect(resolve(battle([unit(UnitType.Fleet, 100, 3), inf(15, 3)], [inf(100, 3)]), () => 0.5).attLoss).toBe(0);
    expect(resolve(battle([unit(UnitType.Fleet, 100, 3), inf(20, 3)], [inf(100, 3)]), () => 0.5).attLoss).toBeGreaterThan(0);
    expect(resolve(battle([unit(UnitType.Fleet, 100, 3), inf(15, 3)], [inf(100, 3), unit(UnitType.Pegasus, 1, 3)]), () => 0.5).attLoss).toBeGreaterThan(0);
  });
  it("minimal losses: the attackers' fleets, only against defenders without fliers", () => {
    expect(resolve(battle([inf(100, 3)], [unit(UnitType.Fleet, 100, 3)]), () => 0.5).attLoss).toBe(0);
    expect(resolve(battle([inf(100, 3), unit(UnitType.Pegasus, 10, 3)], [unit(UnitType.Fleet, 100, 3)]), () => 0.5).attLoss).toBeGreaterThan(0);
  });
  it('minimal losses: defending fliers only when ordered to retreat', () => {
    expect(resolve(battle([unit(UnitType.Pegasus, 100, 3)], [inf(100, 3)], { defOrder: 1 }), () => 0.5).attLoss).toBeGreaterThan(0);
    expect(resolve(battle([unit(UnitType.Pegasus, 100, 3)], [inf(100, 3)], { defOrder: 0 }), () => 0.5).attLoss).toBe(0);
  });
  it("the base of the losses: 30 + 15 per attacking dragon", () => {
    // Size 134.67, base 194.67; roll 25: 48; × 40%: 19.
    expect(resolve(battle([inf(200, 3)], [inf(100, 3), dragon(2)]), () => 0.5).attLoss).toBe(19);
  });
  it("destroyed: the attacker's loss D ÷ 5 × r + D ÷ 4", () => {
    expect(resolve(battle([inf(20, 1)], [inf(1000, 5)], { attOrder: 2 }), () => P99).attLoss).toBe(8);
  });
  it("a fleet's share when its side's fleet troops add up to 0 (fields as given): counted as 1", () => {
    expect(() => resolve(battle([unit(UnitType.Fleet, 5, 3), unit(UnitType.Fleet, -5, 3), inf(100, 3)], [inf(100, 3)]), () => 0.5)).not.toThrow();
  });
  it('the cap holds n from just above it: n 3 against the cap 2.5', () => {
    const b = battle([unit(UnitType.Fleet, 10, 3)], [unit(UnitType.Dragon, 21, 3)], { attOrder: 0 });
    expect(run(b, [0.5, 0.5, 0, 0, 0.5, 0.5, 0.5, 0.5]).defenders[0]!.loss).toBe(2);
  });
  it('armour on a big loss: item 10 against item 9', () => {
    const lossOf = (item: number) => resolve(battle([inf(200, 3, { item }), inf(100, 3)], [inf(400, 3)]), () => 0.5).defenders[0]!.loss;
    expect(lossOf(Item.Lance)).toBeGreaterThan(5);
    expect(lossOf(Item.LanceArmour)).toBe(fac(10).divInto(8).mul(lossOf(Item.Lance)).add(1).int().st());
  });
  it("a leader is lost when the roll equals its limit (87.5 for quality 7, wiped)", () => {
    expect(resolve(battle([inf(5, 3), unit(UnitType.Leader, 1, 7)], [inf(100, 3)]), () => 0.875).defenders[1]!.loss).toBe(1);
  });
  it('a wiped leader saved by its roll loses nothing', () => {
    expect(resolve(battle([inf(5, 3), unit(UnitType.Leader, 1, 0)], [inf(100, 3)]), () => 0.5).defenders[1]!).toMatchObject({ loss: 0, troopsAfter: 1 });
  });
  it("the dragons' risk: + 15 once more than 3 of them are lost", () => {
    // Five dragons of 1, destroyed so exposed; risk 10 (side troops below 50): limit 85, or 70 with + 15.
    const per = (x: number) => [0.5, 0.5, x, 0.5];
    const tail = [0.5, 0.5, 0.5];
    const b = battle(same(0, 5).map(() => dragon(1)), [inf(100, 3)]);
    const r = run(b, [0.5, 0.5, ...per(P90), ...per(P90), ...per(P90), ...per(0.75), ...per(0.75), ...tail]);
    expect(r.defenders.map((u) => u.loss)).toEqual([1, 1, 1, 0, 0]);
    const r2 = run(b, [0.5, 0.5, ...per(P90), ...per(P90), ...per(P90), ...per(P90), ...per(0.75), ...tail]);
    expect(r2.defenders.map((u) => u.loss)).toEqual([1, 1, 1, 1, 1]);
  });
  it("the dragons' risk: + 10 when the side has below 50 troops", () => {
    const b = (others: number) => battle([dragon(1), inf(others, 3)], [inf(100, 3)], { defDragons: 1 });
    expect(resolve(b(44), () => P90).defenders[0]!.loss).toBe(1);
    expect(resolve(b(49), () => P90).defenders[0]!.loss).toBe(0);
  });
  it("the computer's dragons' risk: × 2 ÷ 3", () => {
    const b = battle([dragon(2)], [inf(100, 3, { item: Item.Lance })], { computer: [false, true] });
    expect(resolve(b, () => 0.78125).defenders[0]!.loss).toBe(1);
  });
  it('an attacking dragon is safe only against defenders of 50 or more troops when big attackers or a lost dragon', () => {
    expect(drawsOf(battle([inf(55, 3)], [dragon(2)], { attOrder: 0 }))).toBe(drawsOf(battle([inf(45, 3)], [dragon(2)], { attOrder: 0 })) + 1);
  });
  it('an attacking dragon is safe once one of its side was lost', () => {
    // The first, ordered to attack, is lost (90.6 above 85); the second is then safe.
    const b = battle([inf(60, 3)], [dragon(2), dragon(2)], { attDragons: 1 });
    const r = resolve(b, () => P90);
    expect(r.attackers.map((u) => u.loss)).toEqual([1, 0]);
    expect(drawsOf(b, P90)).toBe(13);
  });
  it("an attacking dragon after one lost goes on to the exposure roll when the defender is not destroyed", () => {
    const b = battle([inf(60, 3, { item: Item.Lance })], [dragon(2), dragon(2)]);
    const r = resolve(b, () => P90);
    expect(r.destroyed).toBe(false);
    expect(r.attackers.map((u) => u.loss)).toEqual([1, 1]);
    expect(drawsOf(b, P90)).toBe(15);
  });
  it('the duel: a just above the share loses the dragon', () => {
    const b2 = battle([dragon(3), inf(200, 3)], [dragon(1), inf(200, 3)]);
    expect(resolve(b2, () => 193 / 256).defenders[0]!.loss).toBe(1);
  });
  it('a wiped dragon is exposed', () => {
    expect(resolve(battle([dragon(2)], [inf(100, 3)]), () => P90).defenders[0]!).toMatchObject({ loss: 1, troopsAfter: 1 });
  });
  it("the retreat reduction by quality: × (120 − 2 × quality)%", () => {
    const r = resolve(battle([inf(500, 5), inf(500, 0)], [inf(1000, 3)], { defOrder: 0, attOrder: 2 }), () => 0.5);
    // The quality 5 unit loses 110% of its share, the quality 0 unit 120% (× 105% would give 27).
    expect(r.defenders.map((u) => u.loss)).toEqual([28, 49]);
  });
  it('a wizard left alone counts as a leader for the retreat', () => {
    const r = resolve(battle([inf(20, 3), unit(UnitType.Wizard, 1, 3)], [inf(30, 1)], { defOrder: 2, terrain: Terrain.Fortress }), () => 0.5);
    expect(r.defenders[1]!.troopsAfter).toBe(1);
    expect(r.defRetreats).toBe(true);
  });
  it("the defender's roll needs its loss above its troops ÷ 9: 11 of 100 is not", () => {
    const r = run(battle([inf(100, 3)], [inf(52, 4)], { defOrder: 2, attOrder: 2 }), same(0.5, 9));
    expect([r.defLoss, r.destroyed, r.defRetreats, r.attRetreats]).toEqual([11, false, false, false]);
  });
  it("the attacker's roll needs its loss above a third: 4 of 12 is not", () => {
    const r = resolve(battle([inf(100, 3)], [inf(12, 1)]), () => 0.75);
    expect([r.attLoss, r.defRetreats, r.attRetreats]).toEqual([4, false, false]);
  });
  it('strong: the attackers troops + 6 per dragon above 10 × the defenders', () => {
    expect(resolve(battle([inf(5, 3)], [inf(37, 3), dragon(2)]), () => 0.5).attackAgain).toBe(100);
  });
  it('attack again: + 30 when the defender lost all its troops, destroyed or not', () => {
    const r = resolve(battle([inf(137, 1)], [inf(600, 5)], { defOrder: 0, attOrder: 2 }), () => P99);
    expect([r.destroyed, r.defLoss, r.attackAgain]).toEqual([false, 138, 70]);
  });
});

// ---- The review's boundaries ---------------------------------------------------------------------

describe("resolve: the fleets' rule read by the later steps", () => {
  // The computer defends with a fleet of 100 at quality 7 against 7 dragons: |100 − 100| is below 5,
  // so defOrder becomes 0. Every draw 29/32.
  const b = battle([unit(UnitType.Fleet, 100, 7)], [unit(UnitType.Dragon, 7, 3)], { computer: [false, true], defOrder: 1, attOrder: 0 });
  it("the fleet's cap reads the changed defOrder: 1 + 0 + 0, halved, 0.5", () => {
    // n = 7 ÷ 3 + 7 ÷ 175 is above 2, so n = (n − 2) × r + 3, capped at 0.5 (2.5 with defOrder 1);
    // t3 = 100 ÷ 100 × 0.5; the loss INT(2 × 29/32 + 0.5) = 2 (INT(1.8125 + 2.5) = 4 with the cap 2.5).
    expect(resolve(b, () => P90).defenders[0]!.loss).toBe(2);
  });
  it('the retreat reduction reads the changed defOrder: fatigue + 2, then + 4', () => {
    expect(resolve(b, () => P90).defenders[0]!.fatigueAfter).toBe(6);
  });
});

describe('resolve: equality at each comparison', () => {
  const dragon = (troops: number, quality = 3) => unit(UnitType.Dragon, troops, quality);
  it("the dragon's exposure: r 75 against the limit 75 is not above it", () => {
    // Risk 20 (the enemy's lance; side troops 50 or more): limit 95 − 20.
    const b = battle([dragon(2), inf(100, 3)], [inf(100, 3, { item: Item.Lance })]);
    expect(resolve(b, () => 0.75).defenders[0]!.loss).toBe(0);
  });
  it('the duel: a 100 against the share 100 (one dragon each side) is not above it', () => {
    const b = battle([dragon(1), inf(200, 3)], [dragon(1), inf(200, 3)]);
    const r = resolve(b, () => 0.5);
    expect([r.defenders[0]!.loss, r.attackers[0]!.loss]).toEqual([0, 0]);
  });
  it('the safe attacking dragon: defenders of exactly 50 troops are not below 50', () => {
    const draws = (d: number) => drawsOf(battle([inf(d, 3)], [dragon(2)], { attOrder: 0 }));
    expect(draws(50)).toBe(draws(49) + 1);
  });
  it('minimal losses, rule 2: a difference of exactly 10 is not below 10', () => {
    expect(resolve(battle([inf(100, 3)], [dragon(2), inf(10, 3)]), () => 0.5).attLoss).toBeGreaterThan(0);
  });
  it('minimal losses, rule 4: a difference of exactly 20 is not below 20', () => {
    expect(resolve(battle([inf(100, 3)], [unit(UnitType.Fleet, 100, 3), inf(20, 3)]), () => 0.5).attLoss).toBeGreaterThan(0);
    expect(resolve(battle([inf(100, 3)], [unit(UnitType.Fleet, 100, 3), inf(19, 3)]), () => 0.5).attLoss).toBe(0);
  });
  it('minimal losses, rule 5: a difference of exactly 10 is not below 10', () => {
    const b = (others: number) => battle([unit(UnitType.Pegasus, 100, 3), inf(others, 3)], [inf(100, 3)], { defOrder: 0 });
    expect(resolve(b(10), () => 0.5).attLoss).toBeGreaterThan(0);
    expect(resolve(b(9), () => 0.5).attLoss).toBe(0);
  });
  it('minimal losses, rule 6: a difference of exactly 10 is not below 10', () => {
    const b = (others: number) => battle([inf(100, 3)], [unit(UnitType.Pegasus, 100, 3), inf(others, 3)], { attOrder: 0 });
    expect(resolve(b(10), () => 0.5).attLoss).toBeGreaterThan(0);
    expect(resolve(b(9), () => 0.5).attLoss).toBe(0);
  });
  it("the defender's roll: a loss of exactly troops ÷ 9 (3 of 27) is not above it", () => {
    // r 50 is above the share 160 × 3 ÷ 27, so a loss above 3 would retreat.
    const r = resolve(battle([inf(27, 3)], [inf(20, 3)], { defOrder: 2, attOrder: 2 }), () => 0.5);
    expect([r.defLoss, r.destroyed, r.defRetreats]).toEqual([3, false, false]);
  });
  it("the attacker's roll: a draw that stores exactly 70 is not above 70", () => {
    // 3006477107 ÷ 2^32 × 100 stores as 70 exactly (the only such draw near 0.7).
    expect(fac(D32(3006477107)).mul(100).st()).toBe(70);
    // A loss of 2 of 5: above a third, not above half.
    const r = resolve(battle([inf(50, 3)], [inf(5, 1)]), () => D32(3006477107));
    expect([r.attLoss, r.defRetreats, r.attRetreats]).toEqual([2, false, false]);
  });
});

describe('resolve: fields out of range, used as given', () => {
  it('a quality above 13 makes a loss below 0, which a wiped side does not replace by the troops', () => {
    // 130 − 10 × 20 is negative: the second unit's loss stays below 0 and its troops grow.
    const r = resolve(battle([inf(5, 3), inf(50, 20)], [inf(1000, 5)]), () => 0.5);
    expect(r.defenders[1]!).toMatchObject({ loss: -172, troopsAfter: 222 });
  });
  it("the safe test is the attackers' alone: a defending dragon with its side's dragons adding up to 0", () => {
    // A dragon of 2 and one of −2: D.dragons 0, D.troops below 50, A.big above 400. A defending
    // dragon is never safe, so it makes its exposure draw.
    const b = (second: number) => battle([unit(UnitType.Dragon, 2, 3), unit(UnitType.Dragon, second, 3), inf(40, 3)], [inf(500, 3)]);
    expect(drawsOf(b(-2))).toBe(drawsOf(b(-1)));
  });
});
