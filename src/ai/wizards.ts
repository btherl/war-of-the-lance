// Our wizards. Whitestone has up to three at a time, sometimes early in
// the game. A wizard adds 30% to its side in a battle (combat.md) and moves for nothing,
// anywhere it can pass (reach.ts: its OP is never spent; it can't enter enemy squares); alone,
// it is beaten outright and, with nowhere to retreat, lost (combat.md, lone leaders and wizards).
// - Never in a doomed defence: whitestone.ts keeps them out of doomed.ts.
// - Every turn ends with each wizard in a defendable capital (an ally's, not a doomed
//   nation's), never alone: where our troops end the turn too. One the enemy could attack
//   next turn gets one, the most threatened first.
// - Items (module D's ITEM, movement.md): a unit hands its item to one of ours within 4
//   squares. Further than that, a wizard ferries it: it goes to within 4 squares of the
//   holder and is given the item, goes to within 4 of the unit to have it and hands it over,
//   then goes back where it was (its station for the turn is decided as above). The whole
//   trip is checked before it starts, so an item is never picked up that can't be delivered.

import type { StateBlock } from '../engine/state/block';
import { readUnit, type Side, UnitType } from '../engine/state/units';
import { moverOf, reach, type Reach } from './reach';
import { positionOf, type Sq } from './front';
import type { Intent } from './movement-driver';
import type { Move } from './rotation';
import type { MapTablesApi as MapTables } from '../engine/api';
import { searchReaches } from '../engine/foundations';

/** Whether an item code (0–14, movement.md) holds a transferable item. */
export const transferable = (item: number) => item !== 0 && item !== 4 && item !== 14;
/** The types whose menu has ITEM (movement.md): infantry, cavalry, leaders, Draconians, wizards. */
const mayGive = (type: UnitType) => [UnitType.Infantry, UnitType.Cavalry, UnitType.Leader, UnitType.Draconian, UnitType.Wizard].includes(type);
/**
 * The types that can be given one (not fleets, pegasi, griffons, dragons or citadels: movement.md,
 * ITEM).
 */
const mayTake = (type: UnitType) => !(type >= UnitType.Fleet && type <= UnitType.Citadel);
/**
 * ITEM's reach: DRAW.F's search within 4 (POKE 846, 5), by the line's length in steps (a diagonal
 * of 3 is 4).
 */
const ITEM_RANGE = 4;
/**
 * Whether a unit giving from `from` is offered the unit on `to` (module D's ITEM: the search from
 * the giver's square).
 */
const offered = (t: MapTables, from: Sq, to: Sq) => searchReaches(t, from[0], from[1], to[0], to[1], ITEM_RANGE + 1);
const dist = (a: Sq, b: Sq) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
const same = (a: Sq, b: Sq) => a[0] === b[0] && a[1] === b[1];

export interface ItemRequest {
  /** The unit holding the item. */
  from: number;
  /** The unit to have it. */
  to: number;
}

export interface ItemInput {
  s: StateBlock;
  t: MapTables;
  viewer: Side;
  request: ItemRequest;
  /** Our wizards free to carry it, where they stand. */
  wizards: { unit: number; at: Sq }[];
}

export type ItemPlan = { intents: Intent[]; wizard?: number } | { problem: string };

/** The steps from `r`'s origin to `q`, or undefined (none needed: [] when q is the origin). */
const pathTo = (r: Reach, from: Sq, q: Sq) => (same(from, q) ? [] : r.path(q[0], q[1]));

/**
 * The square nearest `target` that `r`'s unit can end on, where it can take an item from a
 * unit on `near` (`gives` false) or give one to it (true); undefined if none.
 */
function stop(t: MapTables, r: Reach, near: Sq, target: Sq, gives: boolean): Sq | undefined {
  let best: Sq | undefined;
  for (let y = Math.max(0, near[1] - ITEM_RANGE); y <= Math.min(t.maxY, near[1] + ITEM_RANGE); y++) {
    for (let x = Math.max(0, near[0] - ITEM_RANGE); x <= Math.min(t.maxX, near[0] + ITEM_RANGE); x++) {
      if (!r.canEnd(x, y) || !(gives ? offered(t, [x, y], near) : offered(t, near, [x, y]))) continue;
      if (!best || dist([x, y], target) < dist(best, target)) best = [x, y];
    }
  }
  return best;
}

/**
 * The keys' intents that move `request.from`'s item to `request.to`: handed over directly
 * within 4 squares, else ferried by the nearest wizard that can make the whole trip (to
 * within 4 of the holder, to within 4 of the unit to have it, and back); or why not.
 */
export function planItemMove(input: ItemInput): ItemPlan {
  const { s, t, viewer, request } = input;
  const giver = readUnit(s, request.from), taker = readUnit(s, request.to);
  if (!transferable(giver.item)) return { problem: 'no item to give' };
  if (!mayGive(giver.type)) return { problem: 'its holder has no ITEM' };
  if (!mayTake(taker.type)) return { problem: 'the unit to have it cannot take one' };
  if (transferable(taker.item)) return { problem: 'the unit to have it holds one already' };
  const a = positionOf(s, viewer, request.from), b = positionOf(s, viewer, request.to);
  if (a[0] > t.maxX || b[0] > t.maxX) return { problem: 'off the map' };
  if (offered(t, a, b)) return { intents: [{ kind: 'item', unit: request.from, at: a, to: request.to }] };

  const free = input.wizards.filter((w) => w.unit !== request.from && w.unit !== request.to && !transferable(readUnit(s, w.unit).item))
    .sort((p, q) => dist(p.at, a) - dist(q.at, a));
  if (!free.length) return { problem: 'no wizard free' };
  for (const w of free) {
    const m = moverOf(s, w.unit), op = readUnit(s, w.unit).op;
    const home = reach(s, t, m, w.at[0], w.at[1], op);
    const p1 = stop(t, home, a, b, false);
    if (!p1) continue;
    const r1 = reach(s, t, m, p1[0], p1[1], op);
    const p2 = offered(t, p1, b) ? p1 : stop(t, r1, b, b, true);
    if (!p2) continue;
    const r2 = reach(s, t, m, p2[0], p2[1], op);
    const there = pathTo(home, w.at, p1), on = pathTo(r1, p1, p2), back = pathTo(r2, p2, w.at);
    if (!there || !on || !back || (!same(p2, w.at) && !r2.canEnd(w.at[0], w.at[1]))) continue;
    const intents: Intent[] = [];
    if (there.length) intents.push({ kind: 'move', unit: w.unit, at: w.at, path: there });
    intents.push({ kind: 'item', unit: request.from, at: a, to: w.unit });
    if (on.length) intents.push({ kind: 'move', unit: w.unit, at: p1, path: on });
    intents.push({ kind: 'item', unit: w.unit, at: p2, to: request.to });
    if (back.length) intents.push({ kind: 'move', unit: w.unit, at: p2, path: back });
    return { intents, wizard: w.unit };
  }
  return { problem: 'no wizard can reach both ends' };
}

export interface RoundInput {
  s: StateBlock;
  t: MapTables;
  viewer: Side;
  /**
   * The one wizard doing the turn's item moves: where it stands, and its station for the turn.
   * None: direct handovers only.
   */
  wizard?: { unit: number; at: Sq; station: Sq };
  /** The transfers in order, from and to where their units end the turn. */
  transfers: { from: number; fromAt: Sq; to: number; toAt: Sq }[];
}

/**
 * The turn's item moves, after the units have moved: each transfer handed over directly when
 * in ITEM's reach, else by the one wizard, which goes to the holder, takes the item, takes it
 * to within reach of its new holder and hands it over, then on to the next; and at the end to
 * its station. A transfer it can't make (no square in reach of either end, or no way to its
 * station after) is left out, and so is one into a holder that still has its item then.
 */
export function planItemRound(input: RoundInput): { intents: Intent[]; done: number[] } {
  const { s, t, wizard } = input;
  const intents: Intent[] = [];
  const done: number[] = [];
  const stillHolding = new Set<number>();
  const w = wizard ?? { unit: 255, at: [0, 0] as Sq, station: [0, 0] as Sq };
  const m = wizard && moverOf(s, w.unit), op = wizard ? readUnit(s, w.unit).op : 0;
  const reachFrom = (q: Sq) => reach(s, t, m!, q[0], q[1], op);
  let pos = w.at;
  const carrier = !!wizard && !transferable(readUnit(s, w.unit).item);
  for (const tr of input.transfers) {
    if (stillHolding.has(tr.to)) { stillHolding.add(tr.from); continue; }
    if (offered(t, tr.fromAt, tr.toAt)) {
      intents.push({ kind: 'item', unit: tr.from, at: tr.fromAt, to: tr.to });
      done.push(tr.from);
      continue;
    }
    if (!carrier) { stillHolding.add(tr.from); continue; }
    const r = reachFrom(pos);
    const p1 = stop(t, r, tr.fromAt, tr.toAt, false);
    const r1 = p1 && reachFrom(p1);
    const p2 = p1 && r1 && (offered(t, p1, tr.toAt) ? p1 : stop(t, r1, tr.toAt, tr.toAt, true));
    const there = p1 && pathTo(r, pos, p1), on = p1 && p2 && r1 && pathTo(r1, p1, p2);
    const home = p2 && reachFrom(p2);
    if (!p1 || !p2 || !there || !on || !home || !(same(p2, w.station) || home.canEnd(w.station[0], w.station[1]))) {
      stillHolding.add(tr.from);
      continue;
    }
    if (there.length) intents.push({ kind: 'move', unit: w.unit, at: pos, path: there });
    intents.push({ kind: 'item', unit: tr.from, at: tr.fromAt, to: w.unit });
    if (on.length) intents.push({ kind: 'move', unit: w.unit, at: p1, path: on });
    intents.push({ kind: 'item', unit: w.unit, at: p2, to: tr.to });
    done.push(tr.from);
    pos = p2;
  }
  if (wizard) {
    const back = pathTo(reachFrom(pos), pos, w.station);
    if (back?.length) intents.push({ kind: 'move', unit: w.unit, at: pos, path: back });
  }
  return { intents, done };
}

export interface StationInput {
  s: StateBlock;
  t: MapTables;
  viewer: Side;
  /** Our wizards, where they stand. */
  wizards: { unit: number; at: Sq }[];
  /** Our defendable capitals: our allies', not a doomed nation's. */
  capitals: Sq[];
  /** The known enemy's strength that could attack `q` next turn (the threat map). */
  threat: (q: Sq) => number;
  /** Whether our troops (big units) end this turn on `q`. */
  troopsAt: (q: Sq) => boolean;
  /** Every square where our troops end this turn (for a wizard with no capital to go to). */
  troops: Sq[];
  /** Room for `unit` on `q` (module D's stacking, with this plan's moves). */
  room: (unit: number, q: Sq) => boolean;
}

/**
 * Each wizard's station at the end of the turn: one in each defendable capital the enemy
 * could attack next turn (the most threatened first, the nearest wizard); the rest stay in
 * their capital, or go to the nearest one; always where our troops end the turn too. With no
 * capital to go to, the nearest of our troops. Returns the moves, and each wizard's purpose.
 */
export function planWizardStations(input: StationInput): { moves: Move[]; purposes: Map<number, string> } {
  const { s, t, wizards } = input;
  const moves: Move[] = [];
  const purposes = new Map<number, string>();
  const reaches = new Map(wizards.map((w) => [w.unit, reach(s, t, moverOf(s, w.unit), w.at[0], w.at[1], readUnit(s, w.unit).op)]));
  const can = (w: { unit: number; at: Sq }, q: Sq) => same(w.at, q) || (reaches.get(w.unit)!.canEnd(q[0], q[1]) && input.room(w.unit, q));
  const stations = input.capitals.filter((q) => input.troopsAt(q));
  const left = new Set(wizards.map((w) => w.unit));
  const send = (w: { unit: number; at: Sq }, q: Sq, why: string) => {
    left.delete(w.unit);
    purposes.set(w.unit, why);
    if (!same(w.at, q)) moves.push({ unit: w.unit, from: w.at, to: q });
  };

  // The threatened defendable capitals, the most threatened first: one wizard each.
  const threatened = stations.filter((q) => input.threat(q) > 0).sort((p, q) => input.threat(q) - input.threat(p));
  for (const c of threatened) {
    const w = wizards.filter((x) => left.has(x.unit) && can(x, c)).sort((p, q) => dist(p.at, c) - dist(q.at, c))[0];
    if (w) send(w, c, 'wizard: a threatened capital');
  }
  for (const w of wizards) {
    if (!left.has(w.unit)) continue;
    if (stations.some((q) => same(q, w.at))) { send(w, w.at, 'wizard: in a capital'); continue; }
    const to = stations.filter((q) => can(w, q)).sort((p, q) => dist(p, w.at) - dist(q, w.at))[0];
    if (to) { send(w, to, 'wizard: to a capital'); continue; }
    const troops = input.troops.filter((q) => can(w, q)).sort((p, q) => dist(p, w.at) - dist(q, w.at))[0];
    send(w, troops ?? w.at, troops ? 'wizard: with our troops (no capital to go to)' : 'wizard: nowhere to go');
  }
  return { moves, purposes };
}
