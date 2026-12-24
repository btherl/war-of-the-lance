// Building and holding a front, anywhere (docs/whitestone-strategy.md, "Defending a
// country"). A front is a line across the enemy's way: **strong points**
// (forts, where losses never force a retreat) and **screens** between them, units in the
// open whose zones of control slow the enemy and stop the strong points being surrounded.
// A screen needs room to retreat to the friendly side: when attacked it falls back, and
// the reserve counterattacks the attackers out in the open.
//
// Units in a zone of control are not stopped, only slowed (3 OP more for each step from one
// controlled square to another); rivers, mountains (but for the mountain nations) and
// neutral countries are what stop an army. So a line is measured by what it costs the enemy
// to get behind it: the OP its army needs, coming from where it comes from.

import { SL, StateBlock, TU, UD, unitArray } from '../engine/state/block';
import { directionOffset } from '../engine/state/map';
import { readUnit, type Side, SLOTS, UnitType } from '../engine/state/units';
import { type Mover, moverOf, reach, stepRule } from './reach';
import { bigLimit, isBig, isFlier } from './harry';
import { effectiveStrength, type Move } from './rotation';
import { CAPITALS, isFort } from './roles';
import { movePrice, priceInStrength } from './fatigue';
import { Terrain, terrainAt } from '../engine/state/map';
import { terrainBonus } from '../rules/combat/model';
import type { MapTablesApi as MapTables } from '../engine/api';
import { removeUnit, unitsInSquare, zoneOfControl } from '../engine/foundations';

export type Sq = [number, number];

/** A line: its strong points and its screens. */
/**
 * A line: strong points (forts, cities), screens (one unit each) and, for a solid line
 *, open squares held by 2-stacks between the strong points (`hold`, in
 * the order to fill them), which may fall back when pressed.
 */
export interface Line { strong: Sq[]; screens: Sq[]; hold?: Sq[] }

/** Where the enemy comes from: an army of `nation` (as infantry) of `side`, from these squares. */
export interface Approach { side: Side; nation: number; from: Sq[] }

/** The OP budget for the enemy's way (many turns' worth). */
const BUDGET = 120;

const squaresOf = (l: Line) => [...l.strong, ...l.screens, ...(l.hold ?? [])];
const near = (a: Sq, x: number, y: number) => Math.max(Math.abs(a[0] - x), Math.abs(a[1] - y)) <= 1;

/**
 * The OP the enemy needs to reach each square (Infinity where it can't), with `line`
 * manned: its squares held (blocked) and their neighbours in zone of control.
 */
export function enemyCost(s: StateBlock, t: MapTables, a: Approach, line?: Line): (x: number, y: number) => number {
  const held = line ? squaresOf(line) : [];
  const blocked = (x: number, y: number) => held.some(([hx, hy]) => hx === x && hy === y);
  const zoc = (x: number, y: number) => held.some((h) => near(h, x, y));
  const m: Mover = { side: a.side, unit: 255, type: UnitType.Infantry, nation: a.nation, carrying: false };
  const ways = a.from.map(([x, y]) => reach(s, t, m, x, y, BUDGET, held.length ? zoc : undefined, held.length ? blocked : undefined));
  return (x, y) => {
    let best = Infinity;
    for (const r of ways) { const l = r.opLeft(x, y); if (l >= 0) best = Math.min(best, BUDGET - l); }
    return best;
  };
}

/**
 * What it costs the enemy to get behind `line`: the fewest OP to any square `behind` (Infinity if
 * it can't).
 */
export function frontCost(s: StateBlock, t: MapTables, a: Approach, line: Line, behind: (x: number, y: number) => boolean): number {
  const cost = enemyCost(s, t, a, line);
  let best = Infinity;
  for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) if (behind(x, y)) best = Math.min(best, cost(x, y));
  return best;
}

/**
 * How good a line is, to compare lines: what it costs the enemy to get behind it, then
 * the mean of its costs to every square behind (unreached squares counting as the whole
 * budget), so a screen that slows the enemy counts even where another way is still as cheap.
 */
export function frontScore(s: StateBlock, t: MapTables, a: Approach, line: Line, behind: (x: number, y: number) => boolean): [number, number] {
  const cost = enemyCost(s, t, a, line);
  let best = Infinity, sum = 0, n = 0;
  for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) {
    if (!behind(x, y)) continue;
    const c = cost(x, y);
    best = Math.min(best, c);
    sum += Math.min(c, BUDGET);
    n++;
  }
  return [best, n ? sum / n : 0];
}

const better = (a: [number, number], b: [number, number]) => a[0] > b[0] || (a[0] === b[0] && a[1] > b[1] + 1e-9);

/**
 * Whether unit `m`'s side may stand on (x, y): its own units are there already, or a legal
 * step into it from some neighbour (terrain, country, stacking).
 */
export function canStand(s: StateBlock, t: MapTables, m: Mover, x: number, y: number): boolean {
  if (unitsInSquare(s, t, x, y).some((e) => e.side === m.side)) return true;
  for (let d = 1; d <= 8; d++) {
    const [dx, dy] = directionOffset(s, d);
    const fx = x - dx, fy = y - dy;
    if (fx < 0 || fy < 0 || fx > t.maxX || fy > t.maxY) continue;
    const st = stepRule(s, t, m, fx, fy, d, 9, false);
    if (st.legal && !st.cantStop) return true;
  }
  return false;
}

/**
 * Where a unit on `sq` could fall back to: the neighbours it may stand on that are no
 * nearer for the enemy (`cost`, without the line), so a retreat never goes towards it.
 */
export function retreatRoom(s: StateBlock, t: MapTables, friend: Mover, sq: Sq, cost: (x: number, y: number) => number): Sq[] {
  const out: Sq[] = [];
  const here = cost(...sq);
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const x = sq[0] + dx, y = sq[1] + dy;
    if ((!dx && !dy) || x < 0 || y < 0 || x > t.maxX || y > t.maxY) continue;
    if (cost(x, y) >= here && canStand(s, t, friend, x, y)) out.push([x, y]);
  }
  return out;
}

export interface BuildInput {
  s: StateBlock;
  t: MapTables;
  approach: Approach;
  /** The kind of unit that will man it (for where it may stand and retreat). */
  friend: Mover;
  strong: Sq[];
  /** The squares screens may go on. */
  candidates: Sq[];
  /** What the line protects. */
  behind: (x: number, y: number) => boolean;
  maxScreens: number;
}

/**
 * A front from its strong points: screens added one at a time, each the candidate (with
 * room to retreat) that most improves the line (frontScore), while one still does. A line as
 * solid as the units allow.
 */
export function buildFront(input: BuildInput): Line {
  const { s, t, approach, friend, behind } = input;
  const open = enemyCost(s, t, approach);
  const line: Line = { strong: input.strong, screens: [] };
  const taken = (c: Sq) => squaresOf(line).some(([x, y]) => x === c[0] && y === c[1]);
  const usable = input.candidates.filter((c) => !taken(c) && retreatRoom(s, t, friend, c, open).length > 0);
  let now = frontScore(s, t, approach, line, behind);
  while (line.screens.length < input.maxScreens) {
    let best: { c: Sq; v: [number, number] } | undefined;
    for (const c of usable) {
      if (taken(c)) continue;
      const v = frontScore(s, t, approach, { strong: line.strong, screens: [...line.screens, c] }, behind);
      if (!best || better(v, best.v)) best = { c, v };
    }
    if (!best || !better(best.v, now)) break;
    line.screens.push(best.c);
    now = best.v;
  }
  return line;
}

export interface BetweenInput extends Omit<BuildInput, 'strong' | 'candidates'> {
  ahead: Line;
  rear: Line;
  /** How far back, from 0 (the line ahead) to 1 (the rear line), for the enemy. */
  depth: number;
}

/**
 * A line between two fronts, for a fighting retreat: on the squares that are `depth` of the
 * way from the line ahead to the rear line by the enemy's cost, built like any front (the
 * forts it takes are its strong points).
 */
export function lineBetween(input: BetweenInput): Line {
  const { s, t, approach, friend } = input;
  const cost = enemyCost(s, t, approach);
  const mean = (l: Line) => {
    const c = squaresOf(l).map(([x, y]) => cost(x, y)).filter(Number.isFinite);
    return c.reduce((a, b) => a + b, 0) / Math.max(1, c.length);
  };
  const d = mean(input.ahead) + input.depth * (mean(input.rear) - mean(input.ahead));
  const all = [...squaresOf(input.ahead), ...squaresOf(input.rear)];
  const x0 = Math.min(...all.map((q) => q[0])) - 3, x1 = Math.max(...all.map((q) => q[0])) + 3;
  const y0 = Math.min(...all.map((q) => q[1])) - 3, y1 = Math.max(...all.map((q) => q[1])) + 3;
  const band: Sq[] = [];
  for (let y = Math.max(0, y0); y <= Math.min(t.maxY, y1); y++) for (let x = Math.max(0, x0); x <= Math.min(t.maxX, x1); x++) {
    if (Math.abs(cost(x, y) - d) <= 1.5 && canStand(s, t, friend, x, y)) band.push([x, y]);
  }
  // Forts are chosen like screens (only where they help the line), then become its strong points.
  const picked = buildFront({ ...input, strong: [], candidates: band });
  const fort = ([x, y]: Sq) => isFort(terrainAt(s, x, y));
  return { strong: picked.screens.filter(fort), screens: picked.screens.filter((q) => !fort(q)) };
}

/** A unit's square. */
export function positionOf(s: StateBlock, side: Side, unit: number): Sq {
  const p = UD + (s.peek(unitArray(7) + unit) + side * 180) * 4;
  return [s.peek(p), s.peek(p + 1)];
}

export interface ManInput {
  s: StateBlock;
  t: MapTables;
  viewer: Side;
  line: Line;
  /** The units that man it. */
  units: number[];
  /**
   * Whether enemies could reach (x, y) next turn: there fatigue costs most, and tired units rotate.
   */
  near?: (x: number, y: number) => boolean;
  /**
   * With enemies near, a free unit at least this many times as strong (on arriving) as the
   * weakest in a full strong point takes its place; undefined: only tired units give way.
   */
  upgrade?: number;
  /**
   * The squares behind the line: there a unit giving way or resting may
   * step into an enemy zone of control (enemy dragons and wizards behind the line would
   * otherwise leave it nowhere to go), squares out of one first. Undefined: never.
   */
  behind?: (x: number, y: number) => boolean;
  /**
   * Reserves and rest (without, the old rules: the rest of the units stay
   * near the line as its reserve): as many reserves as hold the line, on the squares next to
   * it that close its gaps best (`gap`: the enemy's cost to get behind it with them added),
   * else a step behind on the best ground; the rest are surplus. Tired units rest in a
   * recovery structure within 3 squares (and reachable this turn) further from the enemy (taking the place of a fresh
   * `relief` unit there, not in danger, from outside the pool: garrisons too), else a step
   * behind the line, further from the enemy, out of its zones of control; a reserve takes
   * their place. A reserve already on a reserve square keeps it.
   */
  reserve?: { gap: (extra: Sq[]) => number; threat: (x: number, y: number) => number; relief?: number[];
    /**
     * How far a square is from the nearest known enemy ("further from the enemy"); without, the
     * threat decides.
     */
    away?: (x: number, y: number) => number;
    /**
     * Units to a square for the reserves and those waiting behind the line (1, one deep); default
     * 2.
     */
    perSquare?: number;
    /**
     * With `behind`: reserves only behind the line (those in front were
     * attacked there), a square behind first, then two behind when those are full.
     */
    behindOnly?: boolean };
}

/**
 * Fatigue from which a unit in a strong point is rotated out when enemies are near (8: 32% weaker).
 */
const TIRED = 8;

export interface ManPlan {
  moves: Move[];
  /** Units that stay where they are. */
  stay: number[];
  /**
   * Units not on the line (they stay or move up behind a strong point): the counterattack force.
   */
  reserve: number[];
  /** With `reserve`: the units beyond the reserve the line needs (left to other duties). */
  surplus: number[];
  /** With `reserve`: moves of units outside the pool, giving up a rest structure to a tired one. */
  relieve: Move[];
  /** With `reserve`: the tired units going to rest. */
  resting: number[];
  /** With `reserve`: the reserves beyond the front's, waiting behind the line. */
  rear: number[];
}

const isCommanderType = (type: UnitType) => type === UnitType.Leader || type === UnitType.Wizard;

/**
 * Manning a line. A unit already in a strong point stays (one fort is not stripped for
 * another); empty strong points get the strongest units that can get there this turn
 * (infantry before cavalry); then each screen gets one unit, cavalry first (it loses least
 * retreating); then the strong points are filled up. "Strongest" counts the fatigue the
 * move would cost (fatigue.ts). With enemies near, a tired unit in a strong point swaps
 * with a fresh one from the reserve, stepping out (first) to rest out of their zones of
 * control. Units that can't reach a place this turn move towards one; the rest are the
 * reserve, staying where they are when within 3 squares of a strong point.
 */
export function manLine(input: ManInput): ManPlan {
  const { s, t, viewer, line } = input;
  const near = input.near ?? (() => true);
  const info = input.units.map((unit) => {
    const u = readUnit(s, unit);
    return { unit, at: positionOf(s, viewer, unit), type: u.type, strength: effectiveStrength(s, unit), fatigue: u.fatigue, op: u.op,
      big: isBig(u.type), r: undefined as ReturnType<typeof reach> | undefined };
  });
  const reachOf = (i: (typeof info)[number]) => (i.r ??= reach(s, t, moverOf(s, i.unit), i.at[0], i.at[1], readUnit(s, i.unit).op));
  /** Its strength on arriving at `sq`, less the fatigue the move costs. */
  const after = (i: (typeof info)[number], sq: Sq) => {
    if (i.at[0] === sq[0] && i.at[1] === sq[1]) return i.strength;
    const r = reachOf(i);
    const steps = r.path(sq[0], sq[1])?.length ?? 0;
    const price = movePrice(s, t, i.unit, i.at, sq, steps, i.op - Math.max(0, r.opLeft(sq[0], sq[1])), near(...sq) || near(...i.at));
    return i.strength - priceInStrength(i.strength, price);
  };
  const pool = new Set(input.units);
  // Big units on each square that stay there whatever (not in the pool), then as planned.
  const fixed = (x: number, y: number) => unitsInSquare(s, t, x, y).filter((e) => e.side === viewer).map((e) => s.peek(SL + e.slot + viewer * 180))
    .filter((u) => !pool.has(u) && isBig(readUnit(s, u).type)).length;
  const planned = new Map<string, number>();
  // (Fliers too: 2 to a square, module D.)
  const fixedFliers = (x: number, y: number) => unitsInSquare(s, t, x, y).filter((e) => e.side === viewer).map((e) => s.peek(SL + e.slot + viewer * 180))
    .filter((u) => !pool.has(u) && isFlier(readUnit(s, u).type)).length;
  const plannedFliers = new Map<string, number>();
  const room = (i: (typeof info)[number], [x, y]: Sq) => (!i.big || fixed(x, y) + (planned.get(`${x},${y}`) ?? 0) < bigLimit(s, x, y))
    && (!isFlier(i.type) || fixedFliers(x, y) + (plannedFliers.get(`${x},${y}`) ?? 0) < 2);
  const place = new Map<number, Sq>();
  const assign = (i: (typeof info)[number], sq: Sq) => {
    place.set(i.unit, sq);
    if (i.big) planned.set(`${sq}`, (planned.get(`${sq}`) ?? 0) + 1);
    if (isFlier(i.type)) plannedFliers.set(`${sq}`, (plannedFliers.get(`${sq}`) ?? 0) + 1);
  };
  const free = () => info.filter((i) => !place.has(i.unit) && !isCommanderType(i.type));
  const same = (a: Sq, b: Sq) => a[0] === b[0] && a[1] === b[1];
  const canGet = (i: (typeof info)[number], sq: Sq) => same(i.at, sq) || reachOf(i).canEnd(sq[0], sq[1]);

  // 1. Units already in a strong point stay; so do those on an open square, two at most.
  for (const sq of line.strong) for (const i of free()) if (same(i.at, sq) && room(i, sq)) assign(i, sq);
  const onSquare = (sq: Sq) => [...place.values()].filter((p) => same(p, sq)).length;
  for (const sq of line.hold ?? []) for (const i of free()) if (same(i.at, sq) && onSquare(sq) < 2 && room(i, sq)) assign(i, sq);
  // 2. Each empty strong point: the strongest that can get there (infantry before cavalry).
  const forStrong = (sq: Sq) => (a: (typeof info)[number], b: (typeof info)[number]) =>
    (a.type === UnitType.Cavalry ? 1 : 0) - (b.type === UnitType.Cavalry ? 1 : 0) || after(b, sq) - after(a, sq);
  for (const sq of line.strong) {
    if ([...place.values()].some((p) => same(p, sq))) continue;
    const i = free().filter((c) => room(c, sq) && canGet(c, sq)).sort(forStrong(sq))[0];
    if (i) assign(i, sq);
  }
  // 3. Each screen: one unit, cavalry first, then the strongest on arrival.
  for (const sq of line.screens) {
    const i = free().filter((c) => room(c, sq) && canGet(c, sq))
      .sort((a, b) => (b.type === UnitType.Cavalry ? 1 : 0) - (a.type === UnitType.Cavalry ? 1 : 0) || after(b, sq) - after(a, sq))[0];
    if (i) assign(i, sq);
  }
  // 4. The strong points filled up.
  for (const sq of line.strong) {
    for (;;) {
      const i = free().filter((c) => room(c, sq) && canGet(c, sq)).sort(forStrong(sq))[0];
      if (!i) break;
      assign(i, sq);
    }
  }
  // 4c. The open squares of a solid line: two units each, in order.
  for (const sq of line.hold ?? []) {
    while (onSquare(sq) < 2) {
      const i = free().filter((c) => room(c, sq) && canGet(c, sq)).sort(forStrong(sq))[0];
      if (!i) break;
      assign(i, sq);
    }
  }
  // 4d. The order holds: an open square still short takes units from a later one (Kaolyn's
  // dwarves up from (27, 22) to the mountain at (27, 21), which only they can hold).
  const hold = line.hold ?? [];
  hold.forEach((sq, k) => {
    for (const later of hold.slice(k + 1)) {
      for (const i of info.filter((c) => { const p = place.get(c.unit); return p && same(p, later); })) {
        if (onSquare(sq) >= 2) return;
        if (!canGet(i, sq)) continue;
        if (i.big) planned.set(`${later}`, (planned.get(`${later}`) ?? 1) - 1);
        place.delete(i.unit);
        if (!room(i, sq)) { assign(i, later); continue; }
        assign(i, sq);
      }
    }
  });
  // 4b. With enemies near, tired units in the strong points give way to fresh ones; with
  // `upgrade`, the weakest (by strength, fatigue counted: an exhausted unit is weak) give way
  // to free units that much stronger, in the strong points and the open squares of a solid
  // line, infantry before cavalry when both would do.
  const outFirst = new Set<number>();
  for (const sq of [...line.strong, ...(input.upgrade ? line.hold ?? [] : [])]) {
    if (!near(...sq)) continue;
    const here = info.filter((i) => same(place.get(i.unit) ?? [-1, -1], sq) && same(i.at, sq));
    const tired = input.upgrade
      ? [...here].sort((a, b) => a.strength - b.strength)
      : input.reserve ? [] : here.filter((i) => i.fatigue >= TIRED).sort((a, b) => b.fatigue - a.fatigue);
    for (const old of tired) {
      // (Reaching it is enough: the square is full only until the old one steps out.)
      const better = (c: (typeof info)[number]) => input.upgrade
        ? after(c, sq) >= input.upgrade * old.strength
        : c.fatigue < TIRED && after(c, sq) >= old.strength;
      const fresh = free().filter((c) => better(c) && reachOf(c).opLeft(sq[0], sq[1]) >= 0)
        .sort((a, b) => (a.type === UnitType.Cavalry ? 1 : 0) - (b.type === UnitType.Cavalry ? 1 : 0) || after(b, sq) - after(a, sq))[0];
      if (!fresh) break;
      if (room(fresh, sq)) { assign(fresh, sq); continue; }
      // No room: the tired one steps out to rest next to it, out of enemy zones of control
      // (behind the line, into one if there's nowhere else).
      let rest: Sq | undefined;
      for (const intoZoc of input.behind ? [false, true] : [false]) for (let dy = -1; dy <= 1 && !rest; dy++) for (let dx = -1; dx <= 1; dx++) {
        const q: Sq = [sq[0] + dx, sq[1] + dy];
        if ((!dx && !dy) || !reachOf(old).canEnd(q[0], q[1]) || !room(old, q)) continue;
        if (zoneOfControl(s, t, viewer, q[0], q[1]).total !== 0 && !(intoZoc && input.behind!(...q))) continue;
        rest = q;
        break;
      }
      if (!rest) break;
      place.delete(old.unit);
      if (old.big) planned.set(`${sq}`, (planned.get(`${sq}`) ?? 1) - 1);
      assign(old, rest);
      outFirst.add(old.unit);
      assign(fresh, sq);
    }
  }
  // 5. Places nobody could reach this turn: the nearest units start towards them.
  const empty = [...line.strong, ...line.screens, ...(line.hold ?? [])].filter((sq) => ![...place.values()].some((p) => same(p, sq)));
  const towards = new Map<number, Sq>();
  for (const sq of empty) {
    const back = new Map<number, number>();
    for (const i of free()) if (!towards.has(i.unit)) back.set(i.unit, Math.max(Math.abs(i.at[0] - sq[0]), Math.abs(i.at[1] - sq[1])));
    const nearest = [...back].sort((a, b) => a[1] - b[1])[0];
    if (nearest) towards.set(nearest[0], sq);
  }
  // Commanders and the rest: the reserve, at or next to the strong points.
  const moves: Move[] = [];
  const stay: number[] = [];
  const reserve: number[] = [];
  const surplus: number[] = [];
  const relieve: Move[] = [];
  const restingAll = new Set<number>();
  const rear: number[] = [];
  if (input.reserve) {
    const r = input.reserve;
    const lineSquares = [...line.strong, ...line.screens, ...(line.hold ?? [])];
    const onLine = (q: Sq) => lineSquares.some((l) => same(l, q));
    const bigRoom = (big: boolean, q: Sq) => !big || fixed(q[0], q[1]) + (planned.get(`${q}`) ?? 0) < bigLimit(s, q[0], q[1]);
    const leave = (i: (typeof info)[number], q: Sq) => {
      place.delete(i.unit);
      if (i.big) planned.set(`${q}`, (planned.get(`${q}`) ?? 1) - 1);
      if (isFlier(i.type)) plannedFliers.set(`${q}`, (plannedFliers.get(`${q}`) ?? 1) - 1);
    };
    // Further from the enemy: by distance from the nearest known enemy, else by the threat.
    const farness = (q: Sq) => (r.away ? r.away(q[0], q[1]) : -r.threat(q[0], q[1]));
    const further = (q: Sq, from: Sq) => farness(q) > farness(from);
    // Rest: the most tired first.
    const resting = new Set<number>();
    const tiredOnLine = info.filter((i) => { const p = place.get(i.unit); return p && same(p, i.at) && onLine(p) && i.fatigue >= TIRED; })
      .sort((a, b) => b.fatigue - a.fatigue);
    const reliefInfo = (r.relief ?? []).map((unit) => { const u = readUnit(s, unit); return { unit, at: positionOf(s, viewer, unit), fatigue: u.fatigue, big: isBig(u.type) }; });
    const relieved = new Set<number>();
    for (const i of tiredOnLine) {
      const L = i.at;
      const spent = (q: Sq) => i.op - reachOf(i).opLeft(q[0], q[1]);
      // Who takes its place: a free unit that can get to it.
      // (Reaching it is enough: it is full only until the tired one steps out.)
      const replacement = () => free().filter((c) => !resting.has(c.unit) && reachOf(c).opLeft(L[0], L[1]) >= 0).sort(forStrong(L))[0];
      const forts: Sq[] = [];
      for (let y = Math.max(0, L[1] - 3); y <= Math.min(t.maxY, L[1] + 3); y++) for (let x = Math.max(0, L[0] - 3); x <= Math.min(t.maxX, L[0] + 3); x++) {
        const q: Sq = [x, y];
        if (onLine(q) || !REST.includes(terrainAt(s, x, y)) || !further(q, L)) continue;
        // (Within 3 squares, and reachable this turn: the enemy's zones of control may make
        // it dearer, 5 OP from Solanthus's city to its west fort with the enemy beside it.
        // Reaching it is enough: a full one may have a unit to give it up.)
        if (reachOf(i).opLeft(x, y) < 0) continue;
        forts.push(q);
      }
      forts.sort((a, b) => farness(b) - farness(a) || spent(a) - spent(b));
      let done = false;
      for (const q of forts) {
        if (room(i, q)) {
          leave(i, L);
          assign(i, q);
          resting.add(i.unit);
          outFirst.add(i.unit);
          const c = replacement();
          if (c) assign(c, L);
          done = true;
          break;
        }
        // Full: a fresh unit there, not in danger, gives it up (it leaves first: for the line
        // square if it has room now, else next to it).
        const o = reliefInfo.find((x) => same(x.at, q) && !relieved.has(x.unit) && x.fatigue < TIRED && r.threat(q[0], q[1]) === 0);
        if (!o) continue;
        const oReach = reach(s, t, moverOf(s, o.unit), q[0], q[1], readUnit(s, o.unit).op);
        let oTo: Sq | undefined = bigRoom(o.big, L) && oReach.canEnd(L[0], L[1]) ? L : undefined;
        for (let dy = -1; dy <= 1 && !oTo; dy++) for (let dx = -1; dx <= 1 && !oTo; dx++) {
          const n: Sq = [L[0] + dx, L[1] + dy];
          if ((!dx && !dy) || same(n, q) || !oReach.canEnd(n[0], n[1]) || !bigRoom(o.big, n)) continue;
          oTo = n;
        }
        if (!oTo) continue;
        relieved.add(o.unit);
        relieve.push({ unit: o.unit, from: q, to: oTo });
        if (o.big) planned.set(`${oTo}`, (planned.get(`${oTo}`) ?? 0) + 1);
        // (The fort's square: one out, one in.)
        if (o.big) planned.set(`${q}`, (planned.get(`${q}`) ?? 0) - 1);
        leave(i, L);
        assign(i, q);
        resting.add(i.unit);
        if (!same(oTo, L)) { const c = replacement(); if (c) assign(c, L); }
        done = true;
        break;
      }
      if (done) continue;
      // No structure: a step behind, where the threat is less, out of enemy zones of control,
      // on the best ground; only if someone takes its place. (With `behind`: any square behind
      // the line will do, in a zone of control or not, those out of one first.)
      const c = replacement();
      if (!c) continue;
      let best: { q: Sq; free: number; ground: number; far: number } | undefined;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const q: Sq = [L[0] + dx, L[1] + dy];
        if ((!dx && !dy) || onLine(q) || !reachOf(i).canEnd(q[0], q[1]) || !room(i, q)) continue;
        const free = zoneOfControl(s, t, viewer, q[0], q[1]).total === 0 ? 1 : 0;
        if (!(input.behind?.(...q) ?? false) && (!further(q, L) || !free)) continue;
        const ground = terrainBonus(terrainAt(s, q[0], q[1])), far = farness(q);
        if (!best || free > best.free || (free === best.free && (ground > best.ground || (ground === best.ground && far > best.far)))) best = { q, free, ground, far };
      }
      if (!best) continue;
      leave(i, L);
      assign(i, best.q);
      resting.add(i.unit);
      outFirst.add(i.unit);
      assign(c, L);
    }
    for (const u of resting) restingAll.add(u);
    // The reserve on the front: as many as hold the line (the big units on its squares), in
    // 2-stacks (or `perSquare` to a square), on the squares next to the line that close its gaps best, then the
    // best ground, then the least threat. Every open square keeps a free square to retreat to
    // (next to it, off the line, further from the enemy): no reserve takes the last.
    const holders = lineSquares.reduce((a, q) => a + fixed(q[0], q[1]) + (planned.get(`${q}`) ?? 0), 0);
    const inMap = (q: Sq) => q[0] >= 0 && q[1] >= 0 && q[0] <= t.maxX && q[1] <= t.maxY;
    const enemyOn = (q: Sq) => unitsInSquare(s, t, q[0], q[1]).some((e) => e.side !== viewer);
    const around = (c: Sq) => {
      const out: Sq[] = [];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy) out.push([c[0] + dx, c[1] + dy]);
      return out.filter(inMap);
    };
    const retreatOf = (h: Sq) => around(h).filter((q) => !onLine(q) && !enemyOn(q) && farness(q) > farness(h));
    const empty = (q: Sq) => fixed(q[0], q[1]) + (planned.get(`${q}`) ?? 0) === 0;
    const keepsRetreat = (q: Sq) => (line.hold ?? []).every((h) => {
      const rs = retreatOf(h);
      return !rs.some((r) => same(r, q)) || rs.some((r) => !same(r, q) && empty(r));
    });
    const behindOnly = r.behindOnly && input.behind ? input.behind : undefined;
    const cand: Sq[] = [];
    for (const l of lineSquares) for (const q of around(l)) {
      if (onLine(q) || enemyOn(q) || cand.some((c) => same(c, q)) || (behindOnly && !behindOnly(...q))) continue;
      cand.push(q);
    }
    // (Behind only: then the squares two behind, after those next to the line.)
    const second: Sq[] = [];
    if (behindOnly) for (const c of cand) for (const q of around(c)) {
      if (!inMap(q) || onLine(q) || enemyOn(q) || cand.some((x) => same(x, q)) || second.some((x) => same(x, q)) || !behindOnly(...q)) continue;
      second.push(q);
    }
    const rank = new Map([...cand, ...second].map((q) => [`${q}`, [-r.gap([...line.screens, ...(line.hold ?? []), q]), -terrainBonus(terrainAt(s, q[0], q[1])), r.threat(q[0], q[1])]]));
    const byRank = (a: Sq, b: Sq) => { const x = rank.get(`${a}`)!, y = rank.get(`${b}`)!; return x[0]! - y[0]! || x[1]! - y[1]! || x[2]! - y[2]!; };
    cand.sort(byRank);
    second.sort(byRank);
    cand.push(...second);
    const perSquare = r.perSquare ?? 2;
    const count = new Map<string, number>();
    const add = (q: Sq) => count.set(`${q}`, (count.get(`${q}`) ?? 0) + 1);
    const pick = () => free().filter((i) => !resting.has(i.unit) && !towards.has(i.unit) && !place.has(i.unit))
      .sort((a, b) => nearestDist(lineSquares, a.at) - nearestDist(lineSquares, b.at));
    let kept = 0;
    // (A reserve already on a reserve square keeps it.)
    for (const i of pick()) {
      if (kept >= holders) break;
      if (!cand.some((q) => same(q, i.at)) || (count.get(`${i.at}`) ?? 0) >= perSquare || !room(i, i.at)) continue;
      add(i.at); assign(i, i.at); reserve.push(i.unit); kept++;
    }
    // Then square by square, two to a square.
    for (const q of cand) {
      while (kept < holders && (count.get(`${q}`) ?? 0) < perSquare) {
        const i = pick().find((c) => room(c, q) && canGet(c, q) && ((count.get(`${q}`) ?? 0) > 0 || keepsRetreat(q)));
        if (!i) break;
        add(q); assign(i, q); reserve.push(i.unit); kept++;
      }
    }
    // The rest wait behind the line: within 2 squares of it, further from the enemy than the
    // line square nearest them, on the best ground, stacked as the limit allows (with
    // `perSquare`, that many of our big units to a square); those that can't get there this
    // turn head that way.
    const rearRoom = (i: (typeof info)[number], q: Sq) => room(i, q)
      && (r.perSquare === undefined || !i.big || fixed(q[0], q[1]) + (planned.get(`${q}`) ?? 0) < r.perSquare);
    const behindSq: Sq[] = [];
    for (const l of lineSquares) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const q: Sq = [l[0] + dx, l[1] + dy];
      if (!inMap(q) || onLine(q) || enemyOn(q) || behindSq.some((c) => same(c, q))) continue;
      const nearestLine = [...lineSquares].sort((a, b) => Math.max(Math.abs(a[0] - q[0]), Math.abs(a[1] - q[1])) - Math.max(Math.abs(b[0] - q[0]), Math.abs(b[1] - q[1])))[0]!;
      if (farness(q) <= farness(nearestLine) || (behindOnly && !behindOnly(...q))) continue;
      behindSq.push(q);
    }
    behindSq.sort((a, b) => terrainBonus(terrainAt(s, b[0], b[1])) - terrainBonus(terrainAt(s, a[0], a[1])) || farness(a) - farness(b));
    for (const i of pick()) {
      const sq = (behindSq.some((q) => same(q, i.at)) && rearRoom(i, i.at) ? i.at : undefined)
        ?? behindSq.find((q) => rearRoom(i, q) && canGet(i, q) && keepsRetreat(q));
      if (sq) { assign(i, sq); rear.push(i.unit); reserve.push(i.unit); continue; }
      const goal = behindSq.find((q) => rearRoom(i, q));
      const step = goal ? approach(s, t, i.unit, i.at, goal, reachOf(i), (q) => rearRoom(i, q)) : undefined;
      if (goal && step && !same(step, i.at)) { assign(i, step); rear.push(i.unit); reserve.push(i.unit); }
    }
  }
  for (const i of info) {
    const to = place.get(i.unit);
    if (to) { if (same(to, i.at)) stay.push(i.unit); else moves.push({ unit: i.unit, from: i.at, to }); continue; }
    if (input.reserve && !isCommanderType(i.type) && !towards.has(i.unit)) { surplus.push(i.unit); continue; }
    reserve.push(i.unit);
    const goal = towards.get(i.unit) ?? nearestOf(line.strong, i.at);
    const far = !!goal && Math.max(Math.abs(goal[0] - i.at[0]), Math.abs(goal[1] - i.at[1])) > 3;
    const step = goal && (far || towards.has(i.unit)) ? approach(s, t, i.unit, i.at, goal, reachOf(i), (sq) => room(i, sq)) : undefined;
    if (step && !same(step, i.at)) { moves.push({ unit: i.unit, from: i.at, to: step }); if (i.big) planned.set(`${step}`, (planned.get(`${step}`) ?? 0) + 1); }
    else stay.push(i.unit);
  }
  // Units stepping out of a strong point move before the fresh ones step in.
  moves.sort((a, b) => (outFirst.has(b.unit) ? 1 : 0) - (outFirst.has(a.unit) ? 1 : 0));
  return { moves, stay, reserve: [...new Set(reserve)], surplus, relieve, resting: [...restingAll], rear };
}

/** The terrain where recovery is faster (module S: +20 on these; fatigue.ts). */
const REST = [Terrain.PortCity, Terrain.Tower, Terrain.DwarvenFort, Terrain.Fortress, Terrain.FortifiedCity];
const nearestDist = (squares: Sq[], at: Sq) => Math.min(...squares.map((q) => Math.max(Math.abs(q[0] - at[0]), Math.abs(q[1] - at[1]))));

const nearestOf = (squares: Sq[], at: Sq): Sq | undefined =>
  [...squares].sort((a, b) => Math.max(Math.abs(a[0] - at[0]), Math.abs(a[1] - at[1])) - Math.max(Math.abs(b[0] - at[0]), Math.abs(b[1] - at[1])))[0];

/**
 * The square this turn that gets `unit` nearest `goal` by the way it would go (a long reach back
 * from the goal).
 */
function approach(s: StateBlock, t: MapTables, unit: number, at: Sq, goal: Sq, now: ReturnType<typeof reach>, room: (sq: Sq) => boolean): Sq | undefined {
  const back = reach(s, t, moverOf(s, unit), goal[0], goal[1], 60);
  let best: { sq: Sq; left: number } | undefined;
  for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) {
    if (!(now.canEnd(x, y) || (x === at[0] && y === at[1])) || !room([x, y])) continue;
    const left = back.opLeft(x, y);
    if (left >= 0 && (!best || left > best.left)) best = { sq: [x, y], left };
  }
  return best?.sq;
}

/** A defence in depth (strategy settings): its lines from front to rear, and who mans them. */
export interface FrontSet {
  name: string;
  /** The nations whose units man it. */
  nations: number[];
  /** Where the enemy comes from (the Highlord's army, as infantry of this nation). */
  approach: { nation: number; from: Sq[] };
  /** The lines, from the front to the rear. */
  lines: Line[];
  /** How many lines to build between each pair, for a fighting retreat. */
  between: number;
  /** What the rear line protects: x0, x1, y0, y1. */
  behind: [number, number, number, number];
  /**
   * A line is held while the units manning it are at least this times the enemy that could reach
   * it.
   */
  holdRatio: number;
}

/**
 * The lines of a front set as they can be held now (a line on a neutral nation's land
 * can't be: no unit may enter it), and which one to hold. The lines between are built
 * once for each state of the nations (it takes a second or two).
 */
export class Fronts {
  private cache = new Map<string, (Line | undefined)[]>();

  constructor(readonly set: FrontSet) {}

  /**
   * How well `line` with `extra` squares added keeps the enemy from getting behind it (higher:
   * better; frontScore's two parts in one).
   */
  gap(s: StateBlock, t: MapTables, line: Line, extra: Sq[]): number {
    const [best, sum] = frontScore(s, t, this.approach, { strong: line.strong, screens: [...line.screens, ...extra] }, this.behind());
    return Math.min(best, 1e6) * 1e6 + sum;
  }

  /**
   * The squares behind `line`: further along the enemy's way than the line square nearest
   * them (as `choose` judges an enemy behind a line), by the lie of the land alone: the
   * enemy's way measured with every unit off the map (our units' zones of control and the
   * squares they hold would distort it), wherever the enemy is now.
   */
  behindLine(s: StateBlock, t: MapTables, line: Line): (x: number, y: number) => boolean {
    const bare = s.clone();
    for (const side of [0, 1] as Side[]) for (let slot = 0; slot < SLOTS[side]; slot++) {
      if (bare.peek(UD + (slot + side * 180) * 4) <= t.maxX) removeUnit(bare, t, side, slot);
    }
    const cost = enemyCost(bare, t, this.approach);
    const squares = squaresOf(line);
    const memo = new Map<number, boolean>();
    return (x, y) => {
      const k = y * (t.maxX + 1) + x;
      let v = memo.get(k);
      if (v === undefined) {
        const d = (q: Sq) => Math.max(Math.abs(q[0] - x), Math.abs(q[1] - y));
        const q = [...squares].sort((a, b) => d(a) - d(b))[0];
        v = !!q && !squares.some((l) => l[0] === x && l[1] === y) && cost(x, y) > cost(...q);
        memo.set(k, v);
      }
      return v;
    };
  }

  private get approach(): Approach { return { side: 0 as Side, nation: this.set.approach.nation, from: this.set.approach.from }; }
  private friend(): Mover { return { side: 1 as Side, unit: 255, type: UnitType.Infantry, nation: this.set.nations[0]!, carrying: false }; }
  private behind(): (x: number, y: number) => boolean {
    const [x0, x1, y0, y1] = this.set.behind;
    return (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
  }

  /**
   * Every line from front to rear (the given ones and those between), undefined where it
   * can't be held; the lines between have no strong points unless they take forts.
   */
  lines(s: StateBlock, t: MapTables): (Line | undefined)[] {
    const key = Array.from({ length: 25 }, (_, n) => Math.floor(s.peek(TU + 607 + n) / 50)).join('');
    const hit = this.cache.get(key);
    if (hit) return hit;
    const friend = this.friend();
    // Squares on a neutral nation's land (or otherwise not to be stood on) drop out: that
    // land is a wall to the enemy too. A line needs a strong point left.
    const usable = (l: Line): Line | undefined => {
      const strong = l.strong.filter(([x, y]) => canStand(s, t, friend, x, y));
      const screens = l.screens.filter(([x, y]) => canStand(s, t, friend, x, y));
      // (An open square counts if any of the front's nations can stand there: the mountains at
      // (27, 21) and (27, 22) are for Kaolyn's dwarves.)
      const hold = l.hold?.filter(([x, y]) => this.set.nations.some((nation) => canStand(s, t, { ...friend, nation }, x, y)));
      return strong.length ? { strong, screens, ...(hold ? { hold } : {}) } : undefined;
    };
    const out: (Line | undefined)[] = [];
    this.set.lines.forEach((l, i) => {
      out.push(usable(l));
      const rear = this.set.lines[i + 1];
      if (!rear) return;
      for (let k = 1; k <= this.set.between; k++) {
        out.push(lineBetween({ s, t, approach: this.approach, friend, ahead: l, rear, depth: k / (this.set.between + 1),
          behind: this.behind(), maxScreens: Math.max(3, l.strong.length + l.screens.length) }));
      }
    });
    this.cache.set(key, out);
    return out;
  }

  /** The line held last turn (its index), if any. */
  private held: number | undefined;

  /**
   * The line to hold this turn, with `strength` (of the units manning it; for each line, it
   * may count what getting there costs) against the believed
   * enemy: a line is lost once an enemy is behind it (farther along its way than the line
   * square nearest to it), and holds while `strength` is at least `holdRatio` times the
   * enemy within 6 squares of it.
   * - At first: the farthest forward line with strong points that holds.
   * - Holding a line: forward to a line with strong points only when twice as strong as
   *   that line needs; else stay while it holds.
   * - Falling back: one line a turn (the fighting retreat: the lines between are held for a
   *   turn whatever the threat, unless the enemy is already behind them). A line without
   *   strong points is never stayed on: the retreat goes on the next turn.
   */
  choose(s: StateBlock, t: MapTables, enemies: { x: number; y: number; strength: number }[], strength: number | ((line: Line) => number)): { line: Line; index: number } {
    const all = this.lines(s, t);
    const strengthAt = typeof strength === 'number' ? () => strength : strength;
    const cost = enemyCost(s, t, this.approach);
    const dist = (e: { x: number; y: number }, [x, y]: Sq) => Math.max(Math.abs(x - e.x), Math.abs(y - e.y));
    const info = all.map((line) => {
      if (!line) return undefined;
      const squares = squaresOf(line);
      const near6 = (e: { x: number; y: number }) => squares.some((q) => dist(e, q) <= 6);
      const behind = (e: { x: number; y: number }) => {
        const q = [...squares].sort((a, b) => dist(e, a) - dist(e, b))[0]!;
        return cost(e.x, e.y) > cost(...q);
      };
      const lost = enemies.some((e) => near6(e) && behind(e));
      const threat = enemies.filter(near6).reduce((a, e) => a + e.strength, 0);
      return { line, lost, threat, strong: line.strong.length > 0 };
    });
    const holds = (i: number, margin: number) => {
      const f = info[i];
      return !!f && !f.lost && strengthAt(f.line) >= margin * this.set.holdRatio * f.threat;
    };
    const pick = (i: number) => { this.held = i; return { line: info[i]!.line, index: i }; };
    const held = this.held !== undefined && info[this.held] ? this.held : undefined;
    if (held === undefined) {
      for (let i = 0; i < info.length; i++) if (info[i]?.strong && holds(i, 1)) return pick(i);
    } else {
      for (let i = 0; i < held; i++) if (info[i]?.strong && holds(i, 2)) return pick(i);
      if (info[held]!.strong && holds(held, 1)) return pick(held);
      for (let i = held + 1; i < info.length; i++) if (info[i] && !info[i]!.lost) return pick(i);
    }
    // Nothing holds: the rearmost line with strong points still standing, else the rearmost
    // with strong points; with none at all, no line (index −1).
    for (let i = info.length - 1; i >= 0; i--) if (info[i]?.strong && !info[i]!.lost) return pick(i);
    for (let i = info.length - 1; i >= 0; i--) if (info[i]?.strong) return pick(i);
    this.held = undefined;
    return { line: { strong: [], screens: [] }, index: -1 };
  }
}

/**
 * Wizards to the front: each wizard (they move for nothing, over water too) goes to a
 * threatened strong point, those facing dragons first (a wizard adds 30% to its side's
 * strength), then the most threatened; one to a point while there are points enough.
 */
export function placeWizards(input: { s: StateBlock; t: MapTables; viewer: Side; wizards: number[]; points: Sq[]; map: import('./threat-map').ThreatMap }): Move[] {
  const { s, t, viewer, map } = input;
  const dragons = ([x, y]: Sq) => map.attackers(x, y).filter((e) => e.type === UnitType.Dragon).reduce((a, e) => a + e.strength, 0);
  const ranked = input.points.filter(([x, y]) => map.strength(x, y) > 0)
    .sort((a, b) => dragons(b) - dragons(a) || map.strength(b[0], b[1]) - map.strength(a[0], a[1]));
  const moves: Move[] = [];
  const taken = new Map<string, number>();
  for (const w of input.wizards) {
    const at = positionOf(s, viewer, w);
    const r = reach(s, t, moverOf(s, w), at[0], at[1], readUnit(s, w).op);
    const least = Math.min(...ranked.map((p) => taken.get(`${p}`) ?? 0));
    const to = ranked.find((p) => (taken.get(`${p}`) ?? 0) === least && ((p[0] === at[0] && p[1] === at[1]) || r.canEnd(p[0], p[1])));
    if (!to) continue;
    taken.set(`${to}`, (taken.get(`${to}`) ?? 0) + 1);
    if (to[0] !== at[0] || to[1] !== at[1]) moves.push({ unit: w, from: at, to });
  }
  return moves;
}

/**
 * The units that man a front set: its nations'. With `recall`, a nation whose home is
 * threatened, and whose capital is not one of the front's strong points, keeps its units
 * that are at home there (the front can't cover it).
 */
export function frontPool(set: FrontSet, units: { unit: number; nation: number; atHome: boolean }[],
  opts: { recall?: boolean; homeThreatened?: (nation: number) => boolean }): number[] {
  const onLines = (n: number) => set.lines.some((l) => l.strong.some(([x, y]) => x === CAPITALS[n]?.[0] && y === CAPITALS[n]?.[1]));
  return units.filter((u) => set.nations.includes(u.nation)
    && !(opts.recall && u.atHome && !onLines(u.nation) && (opts.homeThreatened?.(u.nation) ?? false))).map((u) => u.unit);
}
