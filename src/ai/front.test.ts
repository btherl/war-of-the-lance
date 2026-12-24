// Building and holding a front (docs/whitestone-strategy.md, "Defending a country"): the
// enemy's cost to get behind a line, choosing screens that keep a line solid with room to
// retreat, lines between two fronts for a fighting retreat, and manning a line.

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame } from '../test-support/original-game';
import { SL, TU } from '../engine/state/block';
import { UnitType } from '../engine/state/units';
import { emptyBoard, HIGHLORD, NERAKA, put, WHITESTONE } from './test-board';
import { type Approach, buildFront, canStand, enemyCost, frontCost, frontPool, frontScore, type FrontSet, Fronts, type Line, lineBetween, manLine, placeWizards, positionOf, retreatRoom } from './front';
import { threatMap } from './threat-map';
import { isFort } from './roles';
import { terrainAt } from '../engine/state/map';
import { zoneOfControl } from '../engine/foundations';

const have = !!loadOriginalDisks() && haveOriginalGame('whitestoneMoving');
const [SOLANTHUS, THROTYL, VINGAARD, KAOLYN, LEMISH] = [19, 22, 23, 5, 9];

/** The empty board with the nations of the fronts allied to Whitestone (so either side may enter them). */
function board() {
  const b = emptyBoard();
  for (const n of [THROTYL, VINGAARD, KAOLYN, LEMISH]) b.s.poke(TU + 607 + n, 50 + (b.s.peek(TU + 607 + n) % 50));
  return b;
}
const FROM_NERAKA: Approach = { side: HIGHLORD, nation: NERAKA, from: [[38, 19]] };
const FRIEND = { side: WHITESTONE, unit: 255, type: UnitType.Infantry, nation: SOLANTHUS, carrying: false };
const EARLY: Line = { strong: [[34, 17]], screens: [[34, 19], [34, 21], [33, 13]] };
const FINAL: Line = { strong: [[28, 16], [27, 20], [26, 23]], screens: [[28, 19], [26, 17], [28, 22]] };
const westOf = (x0: number) => (x: number, y: number) => x <= x0 && y >= 13 && y <= 25;

describe.skipIf(!have)("the enemy's cost to get behind a line", () => {
  it("Throtyl's early front: its capital alone the Highlord just goes around; with its screens it costs more", () => {
    const { s, t } = board();
    const none = frontCost(s, t, FROM_NERAKA, { strong: [], screens: [] }, westOf(30));
    const strong = frontCost(s, t, FROM_NERAKA, { strong: EARLY.strong, screens: [] }, westOf(30));
    const full = frontCost(s, t, FROM_NERAKA, EARLY, westOf(30));
    expect(strong).toBe(none);
    expect(full).toBeGreaterThan(strong);
  });
});

describe.skipIf(!have)('room to retreat', () => {
  it('a screen has squares to fall back to, none of them towards the enemy', () => {
    const { s, t } = board();
    const cost = enemyCost(s, t, FROM_NERAKA);
    const room = retreatRoom(s, t, FRIEND, [34, 19], cost);
    expect(room.length).toBeGreaterThan(0);
    for (const [x, y] of room) expect(cost(x, y)).toBeGreaterThanOrEqual(cost(34, 19));
  });
});

describe.skipIf(!have)('building a front anywhere', () => {
  it('from a strong point, the screens it adds keep the enemy out longer, and every one has room to retreat', () => {
    const { s, t } = board();
    const candidates: [number, number][] = [];
    for (let y = 10; y <= 23; y++) for (let x = 30; x <= 36; x++) if (canStand(s, t, FRIEND, x, y)) candidates.push([x, y]);
    const line = buildFront({ s, t, approach: FROM_NERAKA, friend: FRIEND, strong: [[34, 17]], candidates, behind: westOf(30), maxScreens: 3 });
    expect(line.screens.length).toBeGreaterThan(0);
    expect(line.screens.length).toBeLessThanOrEqual(3);
    const strongOnly = frontCost(s, t, FROM_NERAKA, { strong: [[34, 17]], screens: [] }, westOf(30));
    expect(frontCost(s, t, FROM_NERAKA, line, westOf(30))).toBeGreaterThan(strongOnly);
    const cost = enemyCost(s, t, FROM_NERAKA);
    for (const sq of line.screens) expect(retreatRoom(s, t, FRIEND, sq, cost).length).toBeGreaterThan(0);
  });

  it('a line between two fronts (a fighting retreat) lies between them for the enemy, and holds it up', () => {
    const { s, t } = board();
    const cost = enemyCost(s, t, FROM_NERAKA);
    const mean = (l: Line) => { const all = [...l.strong, ...l.screens]; return all.reduce((a, [x, y]) => a + cost(x, y), 0) / all.length; };
    const mid = lineBetween({ s, t, approach: FROM_NERAKA, friend: FRIEND, ahead: EARLY, rear: FINAL, depth: 0.5, behind: westOf(25), maxScreens: 4 });
    expect(mid.strong.length + mid.screens.length).toBeGreaterThan(0);
    expect(mean(mid)).toBeGreaterThan(mean(EARLY));
    expect(mean(mid)).toBeLessThan(mean(FINAL));
    for (const sq of mid.strong) expect(isFort(terrainAt(s, ...sq))).toBe(true);
    const open = frontScore(s, t, FROM_NERAKA, { strong: [], screens: [] }, westOf(25));
    const held = frontScore(s, t, FROM_NERAKA, mid, westOf(25));
    expect(held[0] > open[0] || held[1] > open[1]).toBe(true);
  });
});

describe.skipIf(!have)('manning a line', () => {
  it('the strongest units hold the strong points, cavalry the screens, and the rest stay in reserve', () => {
    const { s, t } = board();
    // Solanthus's army around its capital, the final front to man.
    const army = [
      put(s, t, WHITESTONE, 40, 27, 20, UnitType.Infantry, SOLANTHUS, { troops: 250, quality: 4, op: 6 }),
      put(s, t, WHITESTONE, 41, 27, 20, UnitType.Infantry, SOLANTHUS, { troops: 200, quality: 4, op: 6 }),
      put(s, t, WHITESTONE, 42, 26, 20, UnitType.Cavalry, SOLANTHUS, { troops: 120, quality: 3, op: 8 }),
      put(s, t, WHITESTONE, 43, 26, 21, UnitType.Infantry, SOLANTHUS, { troops: 60, quality: 2, op: 6 }),
      put(s, t, WHITESTONE, 44, 28, 16, UnitType.Infantry, VINGAARD, { troops: 180, quality: 3, op: 6 }),
    ];
    const plan = manLine({ s, t, viewer: WHITESTONE, line: FINAL, units: army });
    const end = (u: number) => plan.moves.find((m) => m.unit === u)?.to;
    const at = (u: number): [number, number] => end(u) ?? (plan.stay.includes(u) ? positionOf(u) : [-1, -1]);
    const positionOf = (u: number): [number, number] => {
      const i = army.indexOf(u);
      return [[27, 20], [27, 20], [26, 20], [26, 21], [28, 16]][i] as [number, number];
    };
    // The two strongest stay in Solanthus's city; Vingaard's unit holds Vingaard; the cavalry takes a screen.
    expect(at(army[0]!)).toEqual([27, 20]);
    expect(at(army[1]!)).toEqual([27, 20]);
    expect(at(army[4]!)).toEqual([28, 16]);
    expect(FINAL.screens.map(String)).toContain(String(at(army[2]!)));
    // Every unit is accounted for, once.
    const all = [...plan.moves.map((m) => m.unit), ...plan.stay];
    expect([...all].sort()).toEqual([...army].sort());
  });
});

describe.skipIf(!have)('which line to hold', () => {
  const SET: FrontSet = { name: 'Solamnia', nations: [SOLANTHUS, VINGAARD, KAOLYN, THROTYL, LEMISH], approach: { nation: NERAKA, from: [[38, 19]] },
    lines: [EARLY, FINAL], between: 1, behind: [0, 25, 13, 25], holdRatio: 1 };
  const enemy = (x: number, y: number, strength: number) => ({ x, y, op: 5, strength });

  it('the line ahead when nothing threatens it; one farther back as the threat grows; never one the enemy is already behind', () => {
    const { s, t } = board();
    const fronts = new Fronts(SET);
    const all = fronts.lines(s, t);
    expect(all.length).toBe(3); // early, one between, final
    expect(fronts.choose(s, t, [], 1000).index).toBe(0);
    // A big army by Throtyl: too much for the early front.
    expect(fronts.choose(s, t, [enemy(36, 18, 5000)], 1000).index).toBeGreaterThan(0);
    // An enemy already past Throtyl, west of the early front: that line is lost.
    expect(fronts.choose(s, t, [enemy(31, 18, 100)], 1000).index).toBeGreaterThan(0);
  });

  it('a line without strong points (open ground) is only a step in a retreat: not where to wait at the start', () => {
    const { s, t } = board();
    s.poke(TU + 607 + THROTYL, 100 + (s.peek(TU + 607 + THROTYL) % 50)); // Throtyl neutral: no early front
    const fronts = new Fronts(SET);
    expect(fronts.lines(s, t)[1]!.strong).toEqual([]);
    expect(fronts.choose(s, t, [], 1000).index).toBe(2);
  });

  it('falling back from the early front, the line between is the next step; once back, not forward again unless twice as strong', () => {
    const { s, t } = board();
    const fronts = new Fronts(SET);
    expect(fronts.choose(s, t, [], 1000).index).toBe(0);
    expect(fronts.choose(s, t, [enemy(36, 18, 5000)], 1000).index).toBe(1);
    expect(fronts.choose(s, t, [enemy(36, 18, 5000)], 1000).index).toBe(2);
    // The army before the early front is down to 800: holdable (1000 against 800), but not twice over.
    expect(fronts.choose(s, t, [enemy(36, 18, 800)], 1000).index).toBe(2);
    expect(fronts.choose(s, t, [enemy(36, 18, 400)], 1000).index).toBe(0);
  });

  it("a line on a neutral nation's land can't be held: with Throtyl neutral, the early front is out", () => {
    const { s, t } = board();
    s.poke(TU + 607 + THROTYL, 100 + (s.peek(TU + 607 + THROTYL) % 50));
    const fronts = new Fronts(SET);
    expect(fronts.choose(s, t, [], 1000).index).toBeGreaterThan(0);
  });

  it("strong points on a neutral nation's land drop out (that land is a wall), and the line stands on the rest", () => {
    const { s, t } = board();
    for (const n of [THROTYL, VINGAARD, KAOLYN]) s.poke(TU + 607 + n, 100 + (s.peek(TU + 607 + n) % 50));
    const fronts = new Fronts(SET);
    const got = fronts.choose(s, t, [], 1000);
    expect(got.index).toBe(2);
    expect(got.line.strong).toEqual([[27, 20]]);
  });

  it('a strong point full of our own units is still held (a full square is no reason to drop it)', () => {
    const { s, t } = board();
    for (const n of [THROTYL, VINGAARD, KAOLYN]) s.poke(TU + 607 + n, 100 + (s.peek(TU + 607 + n) % 50));
    for (const slot of [40, 41, 42]) put(s, t, WHITESTONE, slot, 27, 20, UnitType.Infantry, SOLANTHUS, { troops: 150 });
    const got = new Fronts(SET).choose(s, t, [], 1000);
    expect(got.index).toBe(2);
    expect(got.line.strong).toEqual([[27, 20]]);
  });

  it('with no line that has a strong point, none is held', () => {
    const { s, t } = board();
    for (const n of [THROTYL, VINGAARD, KAOLYN, SOLANTHUS]) s.poke(TU + 607 + n, 100 + (s.peek(TU + 607 + n) % 50));
    expect(new Fronts(SET).choose(s, t, [], 1000).index).toBe(-1);
  });

  it("the hand-drawn fronts' screens all have room to retreat", () => {
    const { s, t } = board();
    const cost = enemyCost(s, t, FROM_NERAKA);
    for (const sq of [...EARLY.screens, ...FINAL.screens]) expect(retreatRoom(s, t, FRIEND, sq, cost).length, `${sq}`).toBeGreaterThan(0);
  });
});

describe.skipIf(!have)('manning a line: fatigue', () => {
  const CAPITAL: Line = { strong: [[27, 20]], screens: [] };

  it('with enemies near, a tired unit in a full strong point swaps with a fresh one from the reserve (the tired one moving out first)', () => {
    const { s, t } = board();
    const tired = put(s, t, WHITESTONE, 40, 27, 20, UnitType.Infantry, SOLANTHUS, { troops: 200, quality: 4, op: 6, fatigue: 15 });
    put(s, t, WHITESTONE, 41, 27, 20, UnitType.Infantry, SOLANTHUS, { troops: 200, quality: 4, op: 6 });
    put(s, t, WHITESTONE, 42, 27, 20, UnitType.Infantry, SOLANTHUS, { troops: 200, quality: 4, op: 6 });
    const fresh = put(s, t, WHITESTONE, 43, 26, 20, UnitType.Infantry, SOLANTHUS, { troops: 220, quality: 4, op: 6 });
    const army = [tired, fresh, ...[41, 42].map((slot) => s.peek(SL + slot + 180))];
    const plan = manLine({ s, t, viewer: WHITESTONE, line: CAPITAL, units: army, near: () => true });
    const out = plan.moves.findIndex((m) => m.unit === tired);
    const into = plan.moves.findIndex((m) => m.unit === fresh);
    expect(into).toBeGreaterThanOrEqual(0);
    expect(plan.moves[into]!.to).toEqual([27, 20]);
    expect(out).toBeGreaterThanOrEqual(0);
    expect(out).toBeLessThan(into);
    expect(plan.moves[out]!.to).not.toEqual([27, 20]);
  });

  it('in the clear, nothing is swapped (the tired unit rests where it is)', () => {
    const { s, t } = board();
    const tired = put(s, t, WHITESTONE, 40, 27, 20, UnitType.Infantry, SOLANTHUS, { troops: 200, quality: 4, op: 6, fatigue: 15 });
    const fresh = put(s, t, WHITESTONE, 43, 26, 20, UnitType.Infantry, SOLANTHUS, { troops: 220, quality: 4, op: 6 });
    const plan = manLine({ s, t, viewer: WHITESTONE, line: CAPITAL, units: [tired, fresh], near: () => false });
    expect(plan.moves.find((m) => m.unit === tired)).toBeUndefined();
  });

  it('a reserve unit already near the line stays where it is', () => {
    const { s, t } = board();
    put(s, t, WHITESTONE, 40, 27, 20, UnitType.Infantry, SOLANTHUS, { troops: 200, quality: 4, op: 6 });
    put(s, t, WHITESTONE, 41, 27, 20, UnitType.Infantry, SOLANTHUS, { troops: 200, quality: 4, op: 6 });
    put(s, t, WHITESTONE, 42, 27, 20, UnitType.Infantry, SOLANTHUS, { troops: 200, quality: 4, op: 6 });
    const spare = put(s, t, WHITESTONE, 43, 25, 20, UnitType.Infantry, SOLANTHUS, { troops: 100, quality: 3, op: 6 });
    const army = [40, 41, 42].map((slot) => s.peek(SL + slot + 180));
    const plan = manLine({ s, t, viewer: WHITESTONE, line: CAPITAL, units: [...army, spare], near: () => true });
    expect(plan.stay).toContain(spare);
  });
});

describe.skipIf(!have)('manning a line: strength', () => {
  it('with enemies near, a much stronger free unit takes the place of the weakest in a full strong point (upgrade)', () => {
    const { s, t } = board();
    const weak = [40, 41, 42].map((slot) => put(s, t, WHITESTONE, slot, 28, 16, UnitType.Infantry, VINGAARD, { troops: 130, quality: 2, op: 6 }));
    const strong = put(s, t, WHITESTONE, 43, 27, 15, UnitType.Infantry, SOLANTHUS, { troops: 200, quality: 5, op: 6 });
    const line: Line = { strong: [[28, 16]], screens: [] };
    const without = manLine({ s, t, viewer: WHITESTONE, line, units: [...weak, strong], near: () => true });
    expect(without.moves.find((m) => m.unit === strong && m.to[0] === 28 && m.to[1] === 16)).toBeUndefined();
    const plan = manLine({ s, t, viewer: WHITESTONE, line, units: [...weak, strong], near: () => true, upgrade: 1.5 });
    const into = plan.moves.findIndex((m) => m.unit === strong);
    expect(plan.moves[into]!.to).toEqual([28, 16]);
    const out = plan.moves.findIndex((m) => weak.includes(m.unit));
    expect(out).toBeGreaterThanOrEqual(0);
    expect(out).toBeLessThan(into);
  });
});

describe.skipIf(!have)('manning a line: upgrading the strong points and open squares', () => {
  // Solanthus's city on turn 29 of v11-support seed 24 (lost at the end): an exhausted unit and
  // two small fresh ones, with three strong fresh units right behind it.
  it('Solanthus: the three strong units take the place of the weak and the exhausted, infantry first', () => {
    const { s, t } = board();
    const city: [number, number] = [27, 20];
    const weak = [
      put(s, t, WHITESTONE, 40, ...city, UnitType.Infantry, SOLANTHUS, { troops: 76, quality: 5, op: 6, fatigue: 19 }),
      put(s, t, WHITESTONE, 41, ...city, UnitType.Infantry, 3, { troops: 52, quality: 4, op: 6, fatigue: 4 }),
      put(s, t, WHITESTONE, 42, ...city, UnitType.Infantry, 3, { troops: 66, quality: 4, op: 6, fatigue: 4 }),
    ];
    const foot = put(s, t, WHITESTONE, 43, 26, 20, UnitType.Infantry, SOLANTHUS, { troops: 177, quality: 5, op: 6 });
    const horse = [put(s, t, WHITESTONE, 10, 26, 19, UnitType.Cavalry, SOLANTHUS, { troops: 156, quality: 5, op: 8 }),
      put(s, t, WHITESTONE, 11, 26, 21, UnitType.Cavalry, SOLANTHUS, { troops: 143, quality: 5, op: 8 })];
    const line: Line = { strong: [city], screens: [] };
    const plan = manLine({ s, t, viewer: WHITESTONE, line, units: [...weak, foot, ...horse], near: () => true, upgrade: 1.5 });
    const end = (u: number) => plan.moves.find((m) => m.unit === u)?.to ?? positionOf(s, WHITESTONE, u);
    for (const u of [foot, ...horse]) expect(end(u), `${u}`).toEqual(city);
    for (const u of weak) expect(end(u)).not.toEqual(city);
    // Infantry first: the infantry is the first in.
    const ins = plan.moves.filter((m) => m.to[0] === city[0] && m.to[1] === city[1]).map((m) => m.unit);
    expect(ins[0]).toBe(foot);
  });

  it("the solid line's open squares too: a much stronger free unit takes the weakest one's place", () => {
    const { s, t } = board();
    const sq: [number, number] = [27, 19];
    const weak = [40, 41].map((slot) => put(s, t, WHITESTONE, slot, ...sq, UnitType.Infantry, SOLANTHUS, { troops: 50, quality: 3, op: 6 }));
    const strong = put(s, t, WHITESTONE, 42, 26, 19, UnitType.Infantry, SOLANTHUS, { troops: 200, quality: 5, op: 6 });
    const line: Line = { strong: [], screens: [], hold: [sq] };
    const plan = manLine({ s, t, viewer: WHITESTONE, line, units: [...weak, strong], near: () => true, upgrade: 1.5 });
    expect(plan.moves.find((m) => m.unit === strong)?.to).toEqual(sq);
  });
});

// Behind our lines: enemy dragons and wizards behind the line put the
// squares there in their zones of control, and a unit giving way could step nowhere. Behind
// the line, a step into an enemy zone of control is allowed (squares out of it first).
describe.skipIf(!have)('manning a line: stepping into enemy zones of control behind the line', () => {
  const zoc = (s: ReturnType<typeof board>['s'], t: ReturnType<typeof board>['t'], x: number, y: number) => zoneOfControl(s, t, WHITESTONE, x, y).total !== 0;
  const westOfX = (x0: number) => (x: number) => x <= x0;

  it("'behind the line' is along the enemy's way, wherever the enemy is: west of Solamnia's line, not east of it nor on it", () => {
    const { s, t } = board();
    const set: FrontSet = { name: 'Solamnia', nations: [SOLANTHUS, VINGAARD], approach: { nation: NERAKA, from: [[38, 19]] },
      lines: [FINAL], between: 0, behind: [0, 25, 13, 25], holdRatio: 1 };
    // (The line manned, as in a game: the enemy can't enter its squares.)
    const slots = Array.from({ length: 180 }, (_, i) => i).filter((slot) => s.peek(SL + slot + 180) !== 255);
    FINAL.strong.concat(FINAL.screens).forEach(([x, y], k) => put(s, t, WHITESTONE, slots[k]!, x, y, UnitType.Infantry, SOLANTHUS, { troops: 200 }));
    const behind = new Fronts(set).behindLine(s, t, FINAL);
    // (Vingaard's and Solanthus's west neighbours, where a unit giving way steps out.)
    for (const q of [[27, 15], [27, 16], [27, 17], [26, 19], [26, 21], [25, 20]] as [number, number][]) expect(behind(...q), `${q}`).toBe(true);
    // (East of the line; level with a screen, beside it; on it.)
    for (const q of [[29, 16], [28, 20], [31, 19], [26, 16], [27, 20]] as [number, number][]) expect(behind(...q), `${q}`).toBe(false);
  });

  it("'behind' is the lie of the land: our units on and in front of the solid line don't turn the squares east of it into 'behind'", () => {
    const { s, t } = board();
    const solid: Line = { strong: [[28, 16], [27, 20], [26, 23]], screens: [], hold: [[27, 19], [27, 21], [27, 18], [27, 22], [27, 17]] };
    const set: FrontSet = { name: 'Solamnia', nations: [SOLANTHUS, VINGAARD, KAOLYN], approach: { nation: NERAKA, from: [[38, 19]] },
      lines: [solid], between: 0, behind: [0, 25, 13, 25], holdRatio: 1 };
    const ours: [number, number][] = [[28, 16], [27, 20], [27, 19], [27, 18], [27, 17], [28, 19], [28, 21], [26, 21]];
    const slots = Array.from({ length: 180 }, (_, i) => i).filter((slot) => s.peek(SL + slot + 180) !== 255);
    ours.forEach(([x, y], k) => put(s, t, WHITESTONE, slots[k]!, x, y, UnitType.Infantry, SOLANTHUS, { troops: 200 }));
    const behind = new Fronts(set).behindLine(s, t, solid);
    for (const q of [[28, 19], [28, 20], [28, 21], [29, 20]] as [number, number][]) expect(behind(...q), `${q}`).toBe(false);
    for (const q of [[26, 19], [26, 20], [26, 21], [27, 15]] as [number, number][]) expect(behind(...q), `${q}`).toBe(true);
  });

  it('upgrading Vingaard with every square around it in enemy zones of control: the weak one steps out behind the line', () => {
    const { s, t } = board();
    const weak = [40, 41, 42].map((slot) => put(s, t, WHITESTONE, slot, 28, 16, UnitType.Infantry, VINGAARD, { troops: 130, quality: 2, op: 6 }));
    const strong = put(s, t, WHITESTONE, 43, 27, 15, UnitType.Infantry, SOLANTHUS, { troops: 200, quality: 5, op: 6 });
    // Enemy dragons all round: behind the line (west) and in front of it.
    [[27, 17], [26, 14], [29, 14], [30, 16]].forEach(([x, y], k) => put(s, t, HIGHLORD, 40 + k, x!, y!, UnitType.Dragon, NERAKA, { troops: 6 }));
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy) expect(zoc(s, t, 28 + dx, 16 + dy), `${28 + dx},${16 + dy}`).toBe(true);
    const line: Line = { strong: [[28, 16]], screens: [] };
    const units = [...weak, strong];
    const without = manLine({ s, t, viewer: WHITESTONE, line, units, near: () => true, upgrade: 1.5 });
    expect(without.moves.find((m) => m.unit === strong)).toBeUndefined();
    const plan = manLine({ s, t, viewer: WHITESTONE, line, units, near: () => true, upgrade: 1.5, behind: westOfX(28) });
    expect(plan.moves.find((m) => m.unit === strong)?.to).toEqual([28, 16]);
    const out = plan.moves.find((m) => weak.includes(m.unit));
    expect(out).toBeDefined();
    expect(out!.to[0]).toBeLessThanOrEqual(28);
  });

  it('a tired unit rests a step behind the line though an enemy behind it puts every such square in its zone of control', () => {
    const { s, t } = board();
    // (An open square of a solid line: its units stay on it.)
    const line: Line = { strong: [], screens: [], hold: [[28, 22]] };
    const tired = put(s, t, WHITESTONE, 40, 28, 22, UnitType.Infantry, SOLANTHUS, { troops: 200, quality: 4, op: 6, fatigue: 12 });
    const other = put(s, t, WHITESTONE, 41, 28, 22, UnitType.Infantry, SOLANTHUS, { troops: 200, quality: 4, op: 6 });
    const reserve = put(s, t, WHITESTONE, 43, 29, 22, UnitType.Infantry, SOLANTHUS, { troops: 200, quality: 4, op: 6 });
    put(s, t, HIGHLORD, 40, 26, 22, UnitType.Dragon, NERAKA, { troops: 6 });
    const threat = (x: number, y: number) => (x >= 28 || x <= 26 ? 400 : 0) + (y < 22 ? 1000 : 0);
    const input = { s, t, viewer: WHITESTONE, line, units: [tired, other, reserve], near: () => true, reserve: { gap: () => 0, threat } };
    expect(manLine(input).moves.find((m) => m.unit === tired)).toBeUndefined();
    const to = manLine({ ...input, behind: westOfX(27) }).moves.find((m) => m.unit === tired)?.to;
    expect(to).toBeDefined();
    expect(to![0]).toBe(27);
  });
});

describe.skipIf(!have)('wizards', () => {
  it('a wizard goes to the strong point facing dragons, rather than one facing infantry', () => {
    const { s, t } = board();
    const wizard = put(s, t, WHITESTONE, 40, 20, 22, UnitType.Wizard, SOLANTHUS, { troops: 1, op: 60 });
    const dragon = put(s, t, HIGHLORD, 40, 30, 16, UnitType.Dragon, NERAKA, { troops: 6 });
    const foot = put(s, t, HIGHLORD, 41, 29, 21, UnitType.Infantry, NERAKA, { troops: 300 });
    const map = threatMap(s, t, [
      { unit: dragon, x: 30, y: 16, op: 2, strength: 1200, type: UnitType.Dragon }, // (it can reach Vingaard only)
      { unit: foot, x: 29, y: 21, op: 6, strength: 1500, type: UnitType.Infantry },
    ], WHITESTONE);
    const moves = placeWizards({ s, t, viewer: WHITESTONE, wizards: [wizard], points: [[27, 20], [28, 16]], map });
    expect(moves).toEqual([{ unit: wizard, from: [20, 22], to: [28, 16] }]);
  });
});

describe('who mans a front', () => {
  const SET: FrontSet = { name: 'Solamnia', nations: [19, 23, 16], approach: { nation: 12, from: [[38, 19]] },
    lines: [{ strong: [[27, 20], [28, 16]], screens: [] }], between: 0, behind: [0, 25, 13, 25], holdRatio: 1 };
  const units = [
    { unit: 1, nation: 19, atHome: true }, // Solanthus: its capital is on the line
    { unit: 2, nation: 16, atHome: true }, // Qualinesti, at home
    { unit: 3, nation: 16, atHome: false }, // Qualinesti, away
    { unit: 4, nation: 3, atHome: true }, // Gunthar: not one of the front's nations
  ];
  it("the front's nations' units", () => {
    expect(frontPool(SET, units, {})).toEqual([1, 2, 3]);
  });
  it("with recall, a nation whose home is threatened (its capital not on the line) keeps its units at home", () => {
    const threatened = (n: number) => n === 16 || n === 19;
    expect(frontPool(SET, units, { recall: true, homeThreatened: threatened })).toEqual([1, 3]);
  });
});

// Reserves: as many as hold the line, on the line itself (closing its
// gaps) or a step behind it on the best ground; tired units rest in a recovery structure
// within 3 OP, further from the enemy (taking the place of a fresh unit there, garrisons
// too), or a step behind the line; a reserve takes their place.
describe.skipIf(!have)('manning a line: reserves', () => {
  const CAPITAL: Line = { strong: [[27, 20]], screens: [] };
  const reserveOf = (s: ReturnType<typeof board>['s'], t: ReturnType<typeof board>['t'], threat: (x: number, y: number) => number = () => 0) => ({
    gap: (extra: [number, number][]) => frontScore(s, t, FROM_NERAKA, { strong: CAPITAL.strong, screens: extra }, westOf(26))[1],
    threat,
  });
  const solanthus = (s: ReturnType<typeof board>['s'], t: ReturnType<typeof board>['t'], slot: number, x: number, y: number, fatigue = 0) =>
    put(s, t, WHITESTONE, slot, x, y, UnitType.Infantry, SOLANTHUS, { troops: 200, quality: 4, op: 6, fatigue });

  it('as many reserves on the front as hold the line, next to it in 2-stacks; the rest wait behind the line', () => {
    const { s, t } = board();
    // (Slots that hold a unit in the original state.)
    const slots = Array.from({ length: 180 }, (_, i) => i).filter((slot) => s.peek(SL + slot + 180) !== 255);
    const holders = slots.slice(0, 3).map((slot) => solanthus(s, t, slot, 27, 20));
    const others = slots.slice(3, 8).map((slot) => solanthus(s, t, slot, 26, 21));
    const away = (x: number, y: number) => Math.max(Math.abs(x - 33), Math.abs(y - 20)); // (the enemy east, at (33, 20))
    const plan = manLine({ s, t, viewer: WHITESTONE, line: CAPITAL, units: [...holders, ...others], near: () => false, reserve: { ...reserveOf(s, t), away } });
    for (const h of holders) expect(plan.stay).toContain(h);
    // Three on the front (as many as hold the city), in 2-stacks: one square of two and one
    // of one; the other two wait behind the line (none is surplus).
    const end = (u: number) => plan.moves.find((m) => m.unit === u)?.to ?? [26, 21];
    const front = others.filter((u) => plan.reserve.includes(u) && !plan.rear.includes(u));
    expect(front).toHaveLength(3);
    const squares = front.map(end);
    for (const q of squares) expect(Math.max(Math.abs(q[0] - 27), Math.abs(q[1] - 20))).toBeLessThanOrEqual(1);
    expect(new Set(squares.map(String)).size).toBe(2);
    expect(plan.rear).toHaveLength(2);
    expect(plan.surplus).toEqual([]);
  });

  it('one deep: the reserves and the units behind the line one to a square', () => {
    const { s, t } = board();
    const slots = Array.from({ length: 180 }, (_, i) => i).filter((slot) => s.peek(SL + slot + 180) !== 255);
    const holders = slots.slice(0, 3).map((slot) => solanthus(s, t, slot, 27, 20));
    const others = slots.slice(3, 8).map((slot) => solanthus(s, t, slot, 24, 20));
    const away = (x: number, y: number) => Math.max(Math.abs(x - 33), Math.abs(y - 20));
    const plan = manLine({ s, t, viewer: WHITESTONE, line: CAPITAL, units: [...holders, ...others], near: () => false,
      reserve: { ...reserveOf(s, t), away, perSquare: 1 } });
    const ends = others.map((u) => plan.moves.find((m) => m.unit === u)?.to ?? (plan.stay.includes(u) ? [24, 20] : undefined));
    for (const q of ends) expect(q).toBeDefined();
    expect(new Set(ends.map(String)).size).toBe(others.length);
    expect(others.filter((u) => plan.reserve.includes(u) && !plan.rear.includes(u))).toHaveLength(3);
  });

  it('a tired unit on the line rests in a recovery structure within 3 OP, further from the enemy (Solanthus to its west fort), and a reserve takes its place', () => {
    const { s, t } = board();
    const tired = solanthus(s, t, 40, 27, 20, 12);
    [41, 42].forEach((slot) => solanthus(s, t, slot, 27, 20));
    const reserve = solanthus(s, t, 43, 26, 20);
    const army = [tired, reserve, ...[41, 42].map((slot) => s.peek(SL + slot + 180))];
    const threat = (x: number) => Math.max(0, x - 24) * 100; // (the enemy in the east)
    const plan = manLine({ s, t, viewer: WHITESTONE, line: CAPITAL, units: army, near: () => true, reserve: reserveOf(s, t, threat) });
    expect(plan.moves.find((m) => m.unit === tired)?.to).toEqual([25, 21]);
    expect(plan.moves.find((m) => m.unit === reserve)?.to).toEqual([27, 20]);
    // The tired one leaves first, making room.
    expect(plan.moves.findIndex((m) => m.unit === tired)).toBeLessThan(plan.moves.findIndex((m) => m.unit === reserve));
  });

  it("a fresh unit in that fort, not in danger, garrison or not, gives it up: it goes to the line in the tired unit's stead", () => {
    const { s, t } = board();
    const tired = solanthus(s, t, 40, 27, 20, 12);
    [41, 42].forEach((slot) => solanthus(s, t, slot, 27, 20));
    const fortA = solanthus(s, t, 43, 25, 21);
    const fortB = solanthus(s, t, 44, 25, 21);
    const army = [tired, ...[41, 42].map((slot) => s.peek(SL + slot + 180))];
    // (No known enemy can reach the fort next turn: it is not in danger.)
    const threat = (x: number) => Math.max(0, x - 25) * 100;
    const plan = manLine({ s, t, viewer: WHITESTONE, line: CAPITAL, units: army, near: () => true, reserve: { ...reserveOf(s, t, threat), relief: [fortA, fortB] } });
    expect(plan.moves.find((m) => m.unit === tired)?.to).toEqual([25, 21]);
    // (Both squares full, it leaves the fort first, for the line square if there's room, else
    // next to it, on the line as a reserve.)
    const relief = plan.relieve.find((m) => m.unit === fortA || m.unit === fortB);
    expect(relief).toBeDefined();
    expect(Math.max(Math.abs(relief!.to[0] - 27), Math.abs(relief!.to[1] - 20))).toBeLessThanOrEqual(1);
  });

  it('with no recovery structure in reach, a tired unit rests a step behind the line, out of enemy zones of control, on the best ground', () => {
    const { s, t } = board();
    // A screen on open ground; the enemy in the east and the north, so no fort within 3 OP
    // is safer, but the square a step west, (27, 22), is.
    const line: Line = { strong: [], screens: [[28, 22]] };
    const tired = solanthus(s, t, 40, 28, 22, 12);
    const reserve = solanthus(s, t, 43, 29, 22);
    const threat = (x: number, y: number) => (x >= 28 || x <= 26 ? 400 : 0) + (y < 22 ? 1000 : 0);
    const plan = manLine({ s, t, viewer: WHITESTONE, line, units: [tired, reserve], near: () => true, reserve: { gap: () => 0, threat } });
    const to = plan.moves.find((m) => m.unit === tired)?.to;
    expect(to).toBeDefined();
    expect(Math.max(Math.abs(to![0] - 28), Math.abs(to![1] - 22))).toBeLessThanOrEqual(1);
    expect(threat(to![0], to![1])).toBeLessThan(threat(28, 22));
    expect(plan.moves.find((m) => m.unit === reserve)?.to).toEqual([28, 22]);
  });

  it('a reserve already on a reserve square keeps it (no shuffling from turn to turn)', () => {
    const { s, t } = board();
    const slots = Array.from({ length: 180 }, (_, i) => i).filter((slot) => s.peek(SL + slot + 180) !== 255);
    [0, 1, 2].forEach((k) => solanthus(s, t, slots[k]!, 27, 20));
    const holders = [0, 1, 2].map((k) => s.peek(SL + slots[k]! + 180));
    // Three reserves, each already on a different square next to the city.
    const spots: [number, number][] = [[26, 21], [28, 21], [26, 20]];
    const reserves = spots.map((q, k) => solanthus(s, t, slots[3 + k]!, q[0], q[1]));
    const plan = manLine({ s, t, viewer: WHITESTONE, line: CAPITAL, units: [...holders, ...reserves], near: () => false, reserve: reserveOf(s, t) });
    for (const u of reserves) expect(plan.stay).toContain(u);
  });

  it("'further from the enemy' is by distance to the nearest known enemy: a tired unit rests in a fort the enemy is further from, though it could reach both", () => {
    const { s, t } = board();
    const tired = solanthus(s, t, 40, 27, 20, 12);
    [41, 42].forEach((slot) => solanthus(s, t, slot, 27, 20));
    const reserve = solanthus(s, t, 43, 26, 20);
    const army = [tired, reserve, ...[41, 42].map((slot) => s.peek(SL + slot + 180))];
    // The same threat everywhere (the enemy can reach the fort and the city alike); the enemy at (33, 20).
    const away = (x: number, y: number) => Math.max(Math.abs(x - 33), Math.abs(y - 20));
    const plan = manLine({ s, t, viewer: WHITESTONE, line: CAPITAL, units: army, near: () => true, reserve: { gap: () => 0, threat: () => 500, away } });
    expect(plan.moves.find((m) => m.unit === tired)?.to).toEqual([25, 21]);
  });
});

// The solid line: strong points first, then the open squares between
// them with 2 units each, in order; reserves stand in 2-stacks; every open square keeps a
// free square to retreat to; units beyond the front's reserves wait behind the line.
describe.skipIf(!have)('manning a solid line', () => {
  const SOLID: Line = { strong: [[27, 20]], screens: [], hold: [[27, 19], [27, 21]] };
  const slotsOf = (s: ReturnType<typeof board>['s']) => Array.from({ length: 180 }, (_, i) => i).filter((slot) => s.peek(SL + slot + 180) !== 255);
  const inf = (s: ReturnType<typeof board>['s'], t: ReturnType<typeof board>['t'], slot: number, x: number, y: number) =>
    put(s, t, WHITESTONE, slot, x, y, UnitType.Infantry, SOLANTHUS, { troops: 200, quality: 4, op: 6, fatigue: 0 });
  const endOf = (plan: ReturnType<typeof manLine>, u: number, from: [number, number]) => plan.moves.find((m) => m.unit === u)?.to ?? (plan.stay.includes(u) ? from : undefined);

  it('the strong point is filled first, then each open square gets two, in order', () => {
    const { s, t } = board();
    const slots = slotsOf(s);
    const city = [0, 1, 2].map((k) => inf(s, t, slots[k]!, 27, 20));
    // (27, 21) is a mountain: Kaolyn's dwarves can stand there, Solanthus's men can't.
    const men = [3, 4].map((k) => inf(s, t, slots[k]!, 26, 20));
    const dwarf = put(s, t, WHITESTONE, slots[5]!, 26, 21, UnitType.Infantry, KAOLYN, { troops: 180, quality: 4, op: 6, fatigue: 0, race: 12 });
    const plan = manLine({ s, t, viewer: WHITESTONE, line: SOLID, units: [...city, ...men, dwarf], near: () => false });
    for (const u of city) expect(plan.stay).toContain(u);
    // Two on (27, 19), the first in order; the dwarves on (27, 21).
    for (const u of men) expect(endOf(plan, u, [26, 20])).toEqual([27, 19]);
    expect(endOf(plan, dwarf, [26, 21])).toEqual([27, 21]);
  });

  it('units already on an open square stay there, when no square before it in the order is short', () => {
    const { s, t } = board();
    const slots = slotsOf(s);
    const on = [0, 1].map((k) => inf(s, t, slots[k]!, 27, 19));
    const plan = manLine({ s, t, viewer: WHITESTONE, line: SOLID, units: on, near: () => false });
    for (const u of on) expect(plan.stay).toContain(u);
  });

  it('with reserves, those beyond the line stand in 2-stacks, never filling the last square an open square could retreat to; the rest wait behind the line', () => {
    const { s, t } = board();
    const slots = slotsOf(s);
    const line = [0, 1, 2].map((k) => inf(s, t, slots[k]!, 27, 20)).concat([3, 4].map((k) => inf(s, t, slots[k]!, 27, 19)), [5, 6].map((k) => inf(s, t, slots[k]!, 27, 21)));
    const extra = [7, 8, 9, 10, 11, 12, 13, 14, 15, 16].map((k) => inf(s, t, slots[k]!, 24, 20));
    const away = (x: number, y: number) => Math.max(Math.abs(x - 33), Math.abs(y - 20)); // (the enemy east, at (33, 20))
    const plan = manLine({ s, t, viewer: WHITESTONE, line: SOLID, units: [...line, ...extra], near: () => false,
      reserve: { gap: () => 0, threat: () => 0, away } });
    expect(plan.surplus).toEqual([]);
    const ends = extra.map((u) => endOf(plan, u, [24, 20])!);
    const count = new Map<string, number>();
    for (const q of ends) if (q) count.set(`${q}`, (count.get(`${q}`) ?? 0) + 1);
    // No reserve square holds just one when another reserve could join it (2-stacks).
    const onFront = [...count].filter(([k]) => { const [x, y] = k.split(',').map(Number); return Math.max(Math.abs(x! - 27), Math.abs(y! - 20)) <= 1; });
    // (With an odd number of them, one square has one.)
    expect(onFront.filter(([, n]) => n < 2).length).toBeLessThanOrEqual(1);
    // Each open square keeps a free square behind it (west, further from the enemy).
    for (const h of SOLID.hold!) {
      const behind: [number, number][] = [[h[0] - 1, h[1] - 1], [h[0] - 1, h[1]], [h[0] - 1, h[1] + 1]];
      expect(behind.some((q) => !count.has(`${q}`))).toBe(true);
    }
    // All of them have a place: none is left to other duties.
    for (const q of ends) expect(q).toBeDefined();
  });

  // Reserves behind the line only: reserves in front of the solid line
  // were attacked there. A square behind first, then two behind when those are full.
  for (const perSquare of [2, 1]) it(`reserves behind the line only, a square behind first, then two behind (${perSquare} to a square)`, () => {
    const { s, t } = board();
    const slots = slotsOf(s);
    const line = [0, 1, 2].map((k) => inf(s, t, slots[k]!, 27, 20)).concat([3, 4].map((k) => inf(s, t, slots[k]!, 27, 19)), [5, 6].map((k) => inf(s, t, slots[k]!, 27, 21)));
    const extra = [7, 8, 9, 10, 11, 12, 13].map((k) => inf(s, t, slots[k]!, 24, 20));
    const away = (x: number, y: number) => Math.max(Math.abs(x - 33), Math.abs(y - 20));
    const input = { s, t, viewer: WHITESTONE, line: SOLID, units: [...line, ...extra], near: () => false, behind: (x: number) => x <= 26,
      reserve: { gap: (q: [number, number][]) => q.filter(([x]) => x >= 28).length, threat: () => 0, away, perSquare } };
    // (Without, the gap rule puts reserves in front of the line, at x = 28.)
    const before = manLine(input);
    expect(extra.some((u) => before.reserve.includes(u) && !before.rear.includes(u) && (endOf(before, u, [24, 20])?.[0] ?? 0) >= 28)).toBe(true);
    const plan = manLine({ ...input, reserve: { ...input.reserve, behindOnly: true } });
    const front = extra.filter((u) => plan.reserve.includes(u) && !plan.rear.includes(u));
    expect(front).toHaveLength(7);
    const xs = front.map((u) => endOf(plan, u, [24, 20])![0]);
    for (const x of xs) expect([25, 26]).toContain(x);
    // Two behind only once a square behind is full: with 2 to a square, x = 26 has room for all.
    if (perSquare === 2) expect(xs.every((x) => x === 26)).toBe(true);
    else expect(xs).toContain(25);
  });

  it('an empty open square earlier in the order takes the units from a later one (dwarves up from (27, 22) to the mountain at (27, 21))', () => {
    const { s, t } = board();
    const slots = slotsOf(s);
    const line: Line = { strong: [], screens: [], hold: [[27, 21], [27, 22]] };
    const dwarves = [0, 1].map((k) => put(s, t, WHITESTONE, slots[k]!, 27, 22, UnitType.Infantry, KAOLYN, { troops: 180, quality: 4, op: 6, fatigue: 0, race: 12 }));
    const plan = manLine({ s, t, viewer: WHITESTONE, line, units: dwarves, near: () => false });
    for (const u of dwarves) expect(endOf(plan, u, [27, 22])).toEqual([27, 21]);
  });

  it("the front keeps an open square any of its nations can stand on (the mountain at (27, 21), for Kaolyn's dwarves)", async () => {
    const { s, t } = board();
    const { SOLAMNIA_SOLID } = await import('./strategy');
    const lines = new Fronts(SOLAMNIA_SOLID).lines(s, t);
    const solid = lines.find((l) => l?.hold?.length);
    expect(solid?.hold).toContainEqual([27, 21]);
  });
});
