// Qualinesti's airlift. Once Qualinesti is safe and Lemish has taken a
// side, the pegasi carry the elves (all but the capital's garrison) to Lemish's forest:
// beside Lemish's capital when Lemish is ours, beside Kaolyn (part of the front) when it is
// the Highlord's. If an enemy can reach Qualinesti, they carry them home again.
//
// A pegasus loads and unloads only on its own square, and only its own nation's units
// (docs/rules/movement.md); carrying costs it 1 more OP a square, and the unit it sets down
// gets 0 OP that turn. So a trip is: the pegasus flies to its elves; next turn it loads them,
// flies, and sets them down on the first landing square with room (or as near as it gets,
// landing next turn).

import { type StateBlock, unitArray } from '../engine/state/block';
import { countryAt } from '../engine/state/map';
import { nationStatus, NationStatus } from '../engine/state/nations';
import { readUnit, type Side, UnitType } from '../engine/state/units';
import type { KnownEnemy } from './threat-map';
import { SL } from '../engine/state/block';
import { moverOf, reach } from './reach';
import { bigLimit, hasRoom, isBig } from './harry';
import { canStand, positionOf, type Sq } from './front';
import type { Intent } from './movement-driver';
import type { MapTablesApi as MapTables } from '../engine/api';
import { unitsInSquare } from '../engine/foundations';

export interface AirliftParams {
  /** The nation flown (Qualinesti), its capital, and the nation whose side decides where (Lemish). */
  nation: number;
  home: Sq;
  pivot: number;
  /** Where to land them, in order: when the pivot is ours, and when it is the Highlord's. */
  ours: Sq[];
  theirs: Sq[];
}

export interface AirliftInput {
  s: StateBlock;
  t: MapTables;
  viewer: Side;
  params: AirliftParams;
  /** The nation's pegasi. */
  pegasi: number[];
  /** Its units to fly out to the landing squares, and those to bring home. */
  outward: number[];
  homeward: number[];
}

/**
 * Each nation's armies' quality, from the original country list (the turn-8 position: the
 * usual level of its infantry and cavalry); 3 for a nation not listed.
 */
export const NATION_QUALITY: Partial<Record<number, number>> = {
  0: 4, 1: 5, 3: 5, 4: 2, 5: 3, 6: 4, 7: 2, 8: 7, 9: 2, 11: 6, 12: 3, 14: 5, 15: 3, 16: 3, 18: 3, 19: 5, 20: 2, 21: 3,
  22: 2, 23: 2, 24: 3, 25: 4,
};

/**
 * The threat to a capital: the armies (infantry, cavalry, Draconians;
 * dragons, wizards, leaders and fliers threaten nothing alone) that could reach a square next
 * to it within two turns, by the rules of movement (our units blocking, our zones of control,
 * terrain), each counted as its believed troops at its nation's original quality: the nation
 * of the Highlord's country it stands in, else 3. Any enemy already next to it counts, dragons
 * too, at its strength.
 */
export function capitalThreat(s: StateBlock, t: MapTables, viewer: Side, capital: Sq, enemies: KnownEnemy[]): number {
  const enemy = (1 - viewer) as Side;
  const enemyCountry = (x: number, y: number) => {
    const c = countryAt(s, x, y);
    return c < 25 && nationStatus(s, c) === (enemy as number) ? c : undefined;
  };
  let threat = 0;
  const army = (type: UnitType) => type === UnitType.Infantry || type === UnitType.Cavalry || type === UnitType.Draconian;
  const worth = (e: KnownEnemy, nation: number) => (army(e.type ?? UnitType.Infantry) ? (e.strength / 3) * (NATION_QUALITY[nation] ?? 3) : e.strength);
  for (const e of enemies) {
    const type = e.type ?? UnitType.Infantry;
    const nation = enemyCountry(e.x, e.y) ?? e.nation ?? 12;
    // (Next to the capital already, anything threatens it, dragons too.)
    if (Math.max(Math.abs(e.x - capital[0]), Math.abs(e.y - capital[1])) === 1) { threat += worth(e, nation); continue; }
    if (!army(type)) continue;
    const m = { side: enemy, unit: e.unit ?? 255, type, nation, carrying: false };
    const r = reach(s, t, m, e.x, e.y, 2 * e.op);
    let reaches = false;
    for (let dy = -1; dy <= 1 && !reaches; dy++) for (let dx = -1; dx <= 1; dx++) {
      if ((dx || dy) && r.canEnd(capital[0] + dx, capital[1] + dy)) { reaches = true; break; }
    }
    if (!reaches) continue;
    threat += worth(e, nation);
  }
  return threat;
}

/**
 * The elves to fly home: none until the capital has been short (its defence under half the
 * threat) two turns running (a threat lasting a turn sends no one back), then the
 * strongest of those away until it holds.
 */
export function elvesToRecall(p: { away: { unit: number; strength: number }[]; defence: number; threat: number; shortLastTurn: boolean }): number[] {
  if (!p.shortLastTurn) return [];
  let defence = p.defence;
  const out: number[] = [];
  for (const e of [...p.away].sort((a, b) => b.strength - a.strength)) {
    if (defence * 2 >= p.threat) break;
    out.push(e.unit); defence += e.strength;
  }
  return out;
}

const dist = (a: Sq, b: Sq) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));

/** Where the airlift is flying them now: the landing squares in order, or undefined (not now). */
export function airliftTargets(s: StateBlock, t: MapTables, p: AirliftParams, threatened: boolean): { squares: Sq[]; home: boolean } | undefined {
  if (threatened) {
    const land: Sq[] = [];
    for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) if (countryAt(s, x, y) === p.nation) land.push([x, y]);
    return { squares: land.sort((a, b) => dist(a, p.home) - dist(b, p.home)), home: true };
  }
  const st = nationStatus(s, p.pivot);
  if (st === NationStatus.AlliedWhitestone || st === NationStatus.ConqueredByWhitestone) return { squares: p.ours, home: false };
  if (st === NationStatus.AlliedHighlord || st === NationStatus.ConqueredByHighlord) return { squares: p.theirs, home: false };
  return undefined;
}

/** The units aboard `transport` (off the map, U8 naming it). */
function aboard(s: StateBlock, transport: number): number[] {
  const out: number[] = [];
  for (let u = 0; u <= 254; u++) if (u !== transport && s.peek(unitArray(7) + u) === 255 && s.peek(unitArray(8) + u) === transport && readUnit(s, u).troops > 0) out.push(u);
  return out;
}

export function planAirlift(input: AirliftInput): Intent[] {
  const { s, t, viewer, params: p } = input;
  const out = airliftTargets(s, t, p, false);
  const home = airliftTargets(s, t, p, true)!;
  const intents: Intent[] = [];
  const homeward = new Set(input.homeward);
  // Who goes where: the outward ones (only once the pivot has taken a side), and those
  // coming home.
  const movers = [...(out ? input.outward : []), ...input.homeward];
  const goalOf = (cargo: number[]) => (cargo.some((u) => homeward.has(u)) || !out ? home : out);
  // Room on a landing square (big units: the stacking limit), counting this turn's landings.
  const landed = new Map<string, number>();
  const room = (q: Sq) => unitsInSquare(s, t, q[0], q[1]).filter((e) => e.side === viewer && isBig(readUnit(s, s.peek(SL + e.slot + viewer * 180)).type)).length
    + (landed.get(`${q}`) ?? 0) < bigLimit(s, q[0], q[1]);
  const enemyOn = (q: Sq) => unitsInSquare(s, t, q[0], q[1]).some((e) => e.side !== viewer);
  const pegasiIn = new Map<string, number>();
  const taken = new Set<number>();
  /** The flight for `peg` carrying `cargo`: to the first landing square it can set them down on this turn, else as near the first as it gets. */
  const fly = (peg: number, at: Sq, cargo: number[]) => {
    const goal = goalOf(cargo);
    const m = { ...moverOf(s, peg), carrying: true };
    const r = reach(s, t, m, at[0], at[1], readUnit(s, peg).op);
    const land = moverOf(s, cargo[0]!);
    const here = (q: Sq) => q[0] === at[0] && q[1] === at[1];
    // (The pegasus ends there too: room for a flier, module D's 2 a square.)
    const flierRoom = (q: Sq) => here(q) || hasRoom(s, t, viewer, UnitType.Pegasus, q, { fliers: pegasiIn.get(`${q}`) ?? 0 }, peg);
    const to = goal.squares.find((q) => (here(q) || r.canEnd(q[0], q[1])) && room(q) && flierRoom(q) && !enemyOn(q) && canStand(s, t, land, q[0], q[1]));
    if (to) {
      landed.set(`${to}`, (landed.get(`${to}`) ?? 0) + 1);
      if (!here(to)) pegasiIn.set(`${to}`, (pegasiIn.get(`${to}`) ?? 0) + 1);
      intents.push({ kind: 'ship', unit: peg, at, cargo, path: here(to) ? [] : r.path(to[0], to[1])!, drop: cargo.map((u) => ({ unit: u, at: to })) });
      return;
    }
    const first = goal.squares[0]!;
    const back = reach(s, t, m, first[0], first[1], 300);
    let best: { q: Sq; left: number } | undefined;
    for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) {
      const left = back.opLeft(x, y);
      if (r.canEnd(x, y) && left >= 0 && (!best || left > best.left)) best = { q: [x, y], left };
    }
    if (best && best.left > back.opLeft(at[0], at[1])) intents.push({ kind: 'ship', unit: peg, at, cargo, path: r.path(best.q[0], best.q[1])!, drop: [] });
  };
  // First the pegasi carrying elves, and those on elves (they load them and fly); then the
  // rest go to the nearest elves still waiting for a pegasus.
  const free: number[] = [];
  for (const peg of input.pegasi) {
    const at = positionOf(s, viewer, peg);
    const cargo = aboard(s, peg);
    if (cargo.length) { fly(peg, at, cargo); continue; }
    const here = movers.find((u) => !taken.has(u) && dist(positionOf(s, viewer, u), at) === 0);
    if (here !== undefined) { taken.add(here); fly(peg, at, [here]); continue; }
    free.push(peg);
  }
  for (const peg of free) {
    const at = positionOf(s, viewer, peg);
    const next = movers.filter((u) => !taken.has(u)).sort((a, b) => dist(positionOf(s, viewer, a), at) - dist(positionOf(s, viewer, b), at))[0];
    if (next === undefined) continue;
    taken.add(next);
    const to = positionOf(s, viewer, next);
    const r = reach(s, t, moverOf(s, peg), at[0], at[1], readUnit(s, peg).op);
    if (r.canEnd(to[0], to[1])) { intents.push({ kind: 'move', unit: peg, at, path: r.path(to[0], to[1])! }); continue; }
    const back = reach(s, t, moverOf(s, peg), to[0], to[1], 300);
    let best: { q: Sq; left: number } | undefined;
    for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) {
      const left = back.opLeft(x, y);
      if (r.canEnd(x, y) && left >= 0 && (!best || left > best.left)) best = { q: [x, y], left };
    }
    if (best && best.left > back.opLeft(at[0], at[1])) intents.push({ kind: 'move', unit: peg, at, path: r.path(best.q[0], best.q[1])! });
  }
  return intents;
}
