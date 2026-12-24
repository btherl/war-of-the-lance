// Shipping the island armies east. Gunthar, Northern Ergoth and Hylo
// are on the island of Ergoth, with no way east by land, and their quality troops can help
// Vingaard and the front. A fleet carries one big unit (and leaders and wizards), loading
// from within a square of it; units unloaded from a fleet that has moved get 0 OP, so a trip
// is: load, sail, unload on the far coast, march on next turn (docs/rules/movement.md).
//
// Each free fleet: with a unit aboard, it lands it on the land nearest the goal (by land)
// that it can put it on this turn, then sails back towards the next units waiting with the
// movement points left (a full trip a turn), or sails as near as it can and lands it next turn; empty,
// it loads the strongest waiting unit within a square of it (and the leaders there) and
// does the same; with none
// there, it sails back towards the nearest waiting unit (by sea). Hylo, with no fleets,
// relies on the others'. Units waiting inland (Thorbardin's dwarves) first march to a muster
// square on the shore.

import { SL, type StateBlock, unitArray } from '../engine/state/block';
import { countryAt, Terrain, terrainAt } from '../engine/state/map';
import { readUnit, type Side, UnitType } from '../engine/state/units';
import { moverOf, reach } from './reach';
import { bigLimit, isBig } from './harry';
import { effectiveStrength } from './rotation';
import { canStand, positionOf, type Sq } from './front';
import type { Intent } from './movement-driver';
import type { MapTablesApi as MapTables } from '../engine/api';
import { unitsInSquare } from '../engine/foundations';

export interface FerryInput {
  s: StateBlock;
  t: MapTables;
  viewer: Side;
  /** The fleets free to ferry. */
  fleets: number[];
  /** The units waiting to be shipped (on the island). */
  waiting: number[];
  /** The island's nations (their land is where the waiting units are, not where to land). */
  island: number[];
  /** Where the units are going (by land, once landed). */
  goal: Sq;
  /**
   * Where to land them, in order of preference (the top right of the bay west
   * of Solanthus, behind the front); without, the land nearest the goal.
   */
  landing?: Sq[];
  /**
   * Where waiting units gather for the fleets, when they wait away from the shore
   * (Thorbardin's dwarves, inland in their fort): squares beside water fleets can reach.
   * Units elsewhere march there; the fleets sail for them.
   */
  muster?: Sq[];
  /** Squares `fleet` must not stop on (too near enemy fleets): it lands from others, and on its way back stops short of them. */
  unsafe?: (fleet: number, q: Sq) => boolean;
  /** A fleet loads only units it can land this turn (it never ends a turn carrying them). */
  landNow?: boolean;
  /** An empty fleet that can get beside waiting units this turn loads them there and sails on (a pickup on the way). */
  pickUp?: boolean;
}

/** What a fleet carries besides its one big unit (wizards could too, but they cross the sea on their own). */
const SMALL = [UnitType.Leader];

const dist = (a: Sq, b: Sq) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));

/** The units aboard `fleet`: off the map, their U8 naming it, when the fleet is carrying. */
function aboard(s: StateBlock, fleet: number): number[] {
  const out: number[] = [];
  // (Only a fleet marked as carrying carries: a leader marked aboard one that isn't is its
  // admiral, as the Maelstrom's joins, not cargo.)
  if (!readUnit(s, fleet).carrying) return out;
  for (let u = 0; u <= 254; u++) if (u !== fleet && s.peek(unitArray(7) + u) === 255 && s.peek(unitArray(8) + u) === fleet && readUnit(s, u).troops > 0) out.push(u);
  return out;
}

/**
 * Which fleets each of several ferries may use this turn, in order: a fleet a ferry has
 * started on (`kept`: fleet → ferry) stays with it while that ferry is `busy` (units still
 * waiting, or aboard); the rest are free for any ferry, the first ferry first (it uses what
 * it needs, and the next gets what is left). A ferry that is no longer busy lets its fleets
 * go (they leave `kept`).
 */
export function assignFerryFleets(input: { fleets: number[]; ferries: { busy: boolean }[]; kept: Map<number, number> }): number[][] {
  const { fleets, ferries, kept } = input;
  for (const [f, i] of [...kept]) if (!ferries[i]?.busy || !fleets.includes(f)) kept.delete(f);
  return ferries.map((_, i) => fleets.filter((f) => !kept.has(f) || kept.get(f) === i));
}

/** Lets go the fleets kept by ferry `ferry` that it gave nothing to do this turn (`planned`: the fleets it did). */
export function releaseIdle(kept: Map<number, number>, ferry: number, planned: Set<number>): void {
  for (const [f, i] of [...kept]) if (i === ferry && !planned.has(f)) kept.delete(f);
}

/**
 * Which route's trips to make (by the strait, else round the north): of
 * the plans that are `safe`, the one landing the most units this turn, the first on a tie.
 */
export function chooseRoute(plans: Intent[][], safe: (plan: Intent[]) => boolean): Intent[] | undefined {
  const landed = (p: Intent[]) => p.reduce((a, i) => a + (i.kind === 'ship' ? i.drop.length : 0), 0);
  let best: Intent[] | undefined;
  for (const p of plans) if (safe(p) && (!best || landed(p) > landed(best))) best = p;
  return best;
}

export function planFerry(input: FerryInput): Intent[] {
  const { s, t, viewer, goal } = input;
  const intents: Intent[] = [];
  const taken = new Set<number>();
  const onIsland = (q: Sq) => input.island.includes(countryAt(s, q[0], q[1]));
  // Room for one more big unit (the stacking limit), counting this turn's landings.
  const landed = new Map<string, number>();
  const room = (q: Sq) => unitsInSquare(s, t, q[0], q[1]).filter((e) => e.side === viewer && isBig(readUnit(s, s.peek(SL + e.slot + viewer * 180)).type)).length
    + (landed.get(`${q}`) ?? 0) < bigLimit(s, q[0], q[1]);
  // (Room counts only for a big unit: leaders take none.)
  const ok = (land: ReturnType<typeof moverOf>, q: Sq) => canStand(s, t, land, q[0], q[1]) && (!isBig(land.type) || room(q))
    && !unitsInSquare(s, t, q[0], q[1]).some((e) => e.side !== viewer);
  // Where a waiting unit will be picked up: where it is, or the muster square nearest it.
  const gathering = (u: number): Sq => {
    const at = positionOf(s, viewer, u);
    if (!input.muster?.length) return at;
    return [...input.muster].sort((a, b) => dist(a, at) - dist(b, at))[0]!;
  };
  /**
   * Where `fleet`, at `from` with the moves `r`, should sail for the units still waiting, by
   * sea, as far as it can this turn (to a square next to them, if it can get there): those it
   * can get alongside this turn first, then the nearest by sea. (Waiting units with no water
   * beside them are no goal.)
   */
  const towardsWaiting = (fleet: number, from: Sq, r: ReturnType<typeof reach>): Sq | undefined => {
    const wait = input.waiting.filter((u) => !taken.has(u)).map((u) => gathering(u));
    let best: { to: Sq; score: number } | undefined;
    for (const home of [...new Map(wait.map((q) => [`${q}`, q])).values()]) {
      const bySea = reach(s, t, moverOf(s, fleet), home[0], home[1], 300);
      for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) {
        if (!(r.canEnd(x, y) || (x === from[0] && y === from[1])) || terrainAt(s, x, y) === Terrain.Maelstrom || input.unsafe?.(fleet, [x, y])) continue;
        const left = bySea.opLeft(x, y);
        if (left < 0) continue;
        const score = (dist([x, y], home) <= 1 ? 1000 : 0) + left - bySea.opLeft(from[0], from[1]);
        if (score > 0 && (!best || score > best.score)) best = { to: [x, y], score };
      }
    }
    return best?.to;
  };
  for (const fleet of input.fleets) {
    const at = positionOf(s, viewer, fleet);
    let r = reach(s, t, moverOf(s, fleet), at[0], at[1], readUnit(s, fleet).op);
    // Where the trip starts, with what OP: here, or where it picks its cargo up (`before`).
    let from = at, op = readUnit(s, fleet).op, before: number[] = [];
    // Load the strongest big unit waiting within a square of `q`, and the leaders waiting
    // there with it (a fleet carries one big unit, and any leaders).
    const besideOf = (q: Sq) => {
      const beside = input.waiting.filter((u) => !taken.has(u) && dist(positionOf(s, viewer, u), q) <= 1);
      const big = beside.filter((u) => isBig(readUnit(s, u).type)).sort((a, b) => effectiveStrength(s, b) - effectiveStrength(s, a));
      const small = beside.filter((u) => SMALL.includes(readUnit(s, u).type));
      return [...big.slice(0, 1), ...small];
    };
    let cargo = aboard(s, fleet);
    if (!cargo.length) cargo = besideOf(at);
    if (!cargo.length) {
      // None here: sail towards the waiting units by sea; with `pickUp`, when it gets beside
      // them, it loads them there and goes on.
      const to = towardsWaiting(fleet, at, r);
      const moved = to && (to[0] !== at[0] || to[1] !== at[1]);
      const there = moved && input.pickUp ? besideOf(to) : [];
      if (!there.length) {
        if (moved) intents.push({ kind: 'move', unit: fleet, at, path: r.path(to[0], to[1])! });
        continue;
      }
      before = r.path(to![0], to![1])!;
      from = to!;
      op = r.opLeft(from[0], from[1]);
      r = reach(s, t, moverOf(s, fleet), from[0], from[1], op);
      cargo = there;
    }
    /** Just the pickup, when the trip can't be made (it waits beside them). */
    const pickupOnly = () => { if (before.length) intents.push({ kind: 'move', unit: fleet, at, path: before }); };
    const pre = before.length ? { before } : {};
    const loading = !aboard(s, fleet).length;
    // Where to land: the land next to a square the fleet can reach, nearest the goal by land.
    const land = moverOf(s, cargo[0]!);
    const back = reach(s, t, land, goal[0], goal[1], 120);
    let landing: { to: Sq; drop: Sq; left: number } | undefined;
    if (!input.landing?.length) {
      for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) {
        if (!(r.canEnd(x, y) || (x === from[0] && y === from[1])) || input.unsafe?.(fleet, [x, y])) continue;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const q: Sq = [x + dx, y + dy];
          if (q[0] < 0 || q[1] < 0 || q[0] > t.maxX || q[1] > t.maxY || onIsland(q)) continue;
          const left = back.opLeft(q[0], q[1]);
          if (left < 0 || !ok(land, q)) continue;
          if (!landing || left > landing.left) landing = { to: [x, y], drop: q, left };
        }
      }
    }
    const path = (to: Sq) => (to[0] === from[0] && to[1] === from[1] ? [] : r.path(to[0], to[1])!);
    if (input.landing?.length) {
      // The first landing square it can put them on this turn; else towards the first.
      for (const q of input.landing) {
        if (landing || !ok(land, q)) continue;
        for (let dy = -1; dy <= 1 && !landing; dy++) for (let dx = -1; dx <= 1; dx++) {
          const w: Sq = [q[0] + dx, q[1] + dy];
          if ((dx || dy) && (r.canEnd(w[0], w[1]) || (w[0] === from[0] && w[1] === from[1])) && !input.unsafe?.(fleet, w)) { landing = { to: w, drop: q, left: 0 }; break; }
        }
      }
      if (!landing && input.landNow && loading) { pickupOnly(); continue; }
      for (const u of cargo) taken.add(u);
      if (!landing) {
        const first = input.landing[0]!;
        const bySea = reach(s, t, moverOf(s, fleet), first[0], first[1], 300);
        let best: { to: Sq; left: number } | undefined;
        for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) {
          const left = bySea.opLeft(x, y);
          if (r.canEnd(x, y) && left >= 0 && terrainAt(s, x, y) !== Terrain.Maelstrom && (!best || left > best.left)) best = { to: [x, y], left };
        }
        if (best) intents.push({ kind: 'ship', unit: fleet, at, cargo, ...pre, path: path(best.to), drop: [] });
        continue;
      }
    }
    // (Never loading what it can't land this turn, with `landNow`.)
    if (!landing && input.landNow && loading) { pickupOnly(); continue; }
    for (const u of cargo) taken.add(u);
    if (landing) {
      if (isBig(land.type)) landed.set(`${landing.drop}`, (landed.get(`${landing.drop}`) ?? 0) + 1);
      // A full trip: once they are ashore, back towards the next ones
      // waiting with the movement points left.
      const left = landing.to[0] === from[0] && landing.to[1] === from[1] ? op : r.opLeft(landing.to[0], landing.to[1]);
      const rb = left > 0 ? reach(s, t, moverOf(s, fleet), landing.to[0], landing.to[1], left) : undefined;
      const home = rb && towardsWaiting(fleet, landing.to, rb);
      const after = home && (home[0] !== landing.to[0] || home[1] !== landing.to[1]) ? rb!.path(home[0], home[1])! : undefined;
      intents.push({ kind: 'ship', unit: fleet, at, cargo, ...pre, path: path(landing.to), drop: cargo.map((u) => ({ unit: u, at: landing!.drop })), ...(after ? { after } : {}) });
      continue;
    }
    // No landing in reach this turn: as near the goal as it can sail, landing next turn.
    let nearest: Sq | undefined;
    for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) {
      if (r.canEnd(x, y) && terrainAt(s, x, y) !== Terrain.Maelstrom && (!nearest || dist([x, y], goal) < dist(nearest, goal))) nearest = [x, y];
    }
    if (nearest) intents.push({ kind: 'ship', unit: fleet, at, cargo, ...pre, path: path(nearest), drop: [] });
  }
  // The units still waiting away from the muster squares march to the nearest one they can
  // get to (with room), or as near as they can.
  if (input.muster?.length) {
    const room = new Map<string, number>();
    for (const u of input.waiting) {
      if (taken.has(u)) continue;
      const at = positionOf(s, viewer, u);
      if (input.muster.some((q) => q[0] === at[0] && q[1] === at[1])) continue;
      const m = moverOf(s, u);
      const r = reach(s, t, m, at[0], at[1], readUnit(s, u).op);
      const free = (q: Sq) => unitsInSquare(s, t, q[0], q[1]).filter((e) => e.side === viewer && isBig(readUnit(s, s.peek(SL + e.slot + viewer * 180)).type)).length
        + (room.get(`${q}`) ?? 0) < bigLimit(s, q[0], q[1]);
      const to = input.muster.filter((q) => r.canEnd(q[0], q[1]) && free(q)).sort((a, b) => dist(a, at) - dist(b, at))[0];
      if (to) {
        room.set(`${to}`, (room.get(`${to}`) ?? 0) + 1);
        intents.push({ kind: 'move', unit: u, at, path: r.path(to[0], to[1])! });
        continue;
      }
      const goal = gathering(u);
      const back = reach(s, t, m, goal[0], goal[1], 120);
      let best: { to: Sq; left: number } | undefined;
      for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) {
        const left = back.opLeft(x, y);
        if (r.canEnd(x, y) && left >= 0 && (!best || left > best.left)) best = { to: [x, y], left };
      }
      if (best && best.left > back.opLeft(at[0], at[1])) intents.push({ kind: 'move', unit: u, at, path: r.path(best.to[0], best.to[1])! });
    }
  }
  return intents;
}
