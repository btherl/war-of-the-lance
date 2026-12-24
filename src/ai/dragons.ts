// Our dragons: near where they'll be needed. Two in Throtyl's capital
// when Throtyl is ours (else Vingaard), two in Lemish's (else Solanthus), two in the
// fortress close behind the front (Solanthus's west fort, else the High Clerist's Tower),
// and one in Caergoth, ready to go anywhere.
//
// A dragon is strong only rested: fatigue cuts its strength by 4% a point (combat.md), a
// long flight adds about one point every two squares, and dragons recover slowly. So:
// - stations are filled in order, each by the dragons already there, else the nearest rested
//   ones (support.ts sends them to fights by their strength on arriving, fatigue counted);
// - a dragon above fatigue 12 gives its station to a rested one and rests in a city;
// - a flight too long for one turn ends in a city on the way (from Gunthar: Northern Ergoth,
//   Hylo, Caergoth or the island city west of Caergoth; not Gunthar's island city, too far
//   from the front);
// - never more than 2 fliers to a square (module D).

import { SL, type StateBlock } from '../engine/state/block';
import { readUnit, type Side } from '../engine/state/units';
import { nationStatus, NationStatus } from '../engine/state/nations';
import { countryAt } from '../engine/state/map';
import { moverOf, reach } from './reach';
import { positionOf, type Sq } from './front';
import type { Move } from './rotation';
import { isFlier } from './harry';
import type { MapTablesApi as MapTables } from '../engine/api';
import { unitsInSquare } from '../engine/foundations';

export interface DragonParams {
  /**
   * The stations, in order: `count` dragons at the first of `at` that is usable (its nation,
   * when given, ours; no enemy there).
   */
  stations: { count: number; at: { square: Sq; nation?: number }[] }[];
  /** Above this fatigue a dragon rests (gives up its station to a rested one). */
  rest: number;
  /** Cities a long flight may end in on the way. */
  stopovers: Sq[];
}

export interface DragonInput {
  s: StateBlock;
  t: MapTables;
  viewer: Side;
  /** Our dragons free for this. */
  dragons: number[];
  params: DragonParams;
  /** Room for `unit` on `q` (module D's stacking), with `fliers` more of ours planned there by this plan. */
  room: (unit: number, q: Sq, fliers: number) => boolean;
  /** Nations whose stations are given up this turn (a frontier capital that can't be held, support.ts). */
  lost?: Set<number>;
}

const dist = (a: Sq, b: Sq) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
const same = (a: Sq, b: Sq) => a[0] === b[0] && a[1] === b[1];

export function planDragons(input: DragonInput): { moves: Move[]; purposes: Map<number, string> } {
  const { s, t, viewer, params } = input;
  const moves: Move[] = [];
  const purposes = new Map<number, string>();
  const ours = viewer === 1 ? NationStatus.AlliedWhitestone : NationStatus.AlliedHighlord;
  const enemyOn = (q: Sq) => unitsInSquare(s, t, q[0], q[1]).some((e) => e.side !== viewer);
  const at = new Map(input.dragons.map((u) => [u, positionOf(s, viewer, u)]));
  const tired = (u: number) => readUnit(s, u).fatigue > params.rest;
  // Fliers this plan sends to each square.
  const coming = new Map<string, number>();
  // (Those leaving a square this turn go first, so their places count as free.)
  const leaving = new Map<string, number>();
  const room = (u: number, q: Sq) => same(at.get(u)!, q) || input.room(u, q, (coming.get(`${q}`) ?? 0) - (leaving.get(`${q}`) ?? 0));

  // The stations, in order, and who takes them: one already there first (rested before
  // tired), else the nearest rested dragon (the least tired among the nearest); a tired one
  // keeps it only with no rested one to take over.
  const free = new Set(input.dragons);
  const goal = new Map<number, Sq>();
  // How many of our dragons a square can take besides what else of ours is there (module D:
  // 10 units, 2 fliers; a city full of leaders and the like takes none).
  const dragonSet = new Set(input.dragons);
  const capacity = (q: Sq) => {
    const others = unitsInSquare(s, t, q[0], q[1]).filter((e) => e.side === viewer).map((e) => s.peek(SL + e.slot + viewer * 180)).filter((u) => !dragonSet.has(u));
    return Math.min(10 - others.length, 2 - others.filter((u) => isFlier(readUnit(s, u).type)).length);
  };
  // (A station keeps the square its dragons hold while it is usable: no switching between
  // its options from turn to turn.)
  const usable = (o: { square: Sq; nation?: number }) => (o.nation === undefined || (nationStatus(s, o.nation) === ours && !input.lost?.has(o.nation)))
    && !enemyOn(o.square) && capacity(o.square) > 0;
  const stationSquares: Sq[] = [];
  for (const st of params.stations) {
    const held = st.at.find((o) => usable(o) && [...free].some((u) => same(at.get(u)!, o.square)));
    const sq = (held ?? st.at.find(usable))?.square;
    if (!sq) continue;
    stationSquares.push(sq);
    for (let n = 0; n < Math.min(st.count, capacity(sq)); n++) {
      const score = (u: number) => (tired(u) ? 1000 : 0) + (same(at.get(u)!, sq) ? 0 : 10 + 2 * dist(at.get(u)!, sq) + readUnit(s, u).fatigue / 2);
      const pick = [...free].filter((u) => !tired(u) || same(at.get(u)!, sq)).sort((a, b) => score(a) - score(b))[0];
      if (pick === undefined) break;
      free.delete(pick);
      goal.set(pick, sq);
    }
  }

  /** The cities to stop or rest in: the stopovers, and this turn's stations; in our land or no one's, with no enemy. */
  const safeCities = () => [...params.stopovers, ...stationSquares].filter((q) => {
    const c = countryAt(s, q[0], q[1]);
    return (c >= 25 || nationStatus(s, c) === ours) && !enemyOn(q);
  });
  /** Where `u` should end this turn on its way to `to`: there, else the city on the way nearest it, else as near as it gets. */
  const flight = (u: number, to: Sq): Sq | undefined => {
    const from = at.get(u)!;
    if (same(from, to)) return from;
    const r = reach(s, t, moverOf(s, u), from[0], from[1], readUnit(s, u).op);
    if (r.canEnd(to[0], to[1]) && room(u, to)) return to;
    const cities = safeCities()
      .filter((q) => r.canEnd(q[0], q[1]) && room(u, q) && dist(q, to) < dist(from, to))
      .sort((a, b) => dist(a, to) - dist(b, to));
    if (cities.length) return cities[0];
    let best: Sq | undefined;
    for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) {
      if (!r.canEnd(x, y) || !room(u, [x, y])) continue;
      if (!best || dist([x, y], to) < dist(best, to)) best = [x, y];
    }
    return best && dist(best, to) < dist(from, to) ? best : undefined;
  };
  const go = (u: number, q: Sq | undefined, why: string) => {
    purposes.set(u, why);
    if (!q || same(q, at.get(u)!)) return;
    coming.set(`${q}`, (coming.get(`${q}`) ?? 0) + 1);
    leaving.set(`${at.get(u)}`, (leaving.get(`${at.get(u)}`) ?? 0) + 1);
    moves.push({ unit: u, from: at.get(u)!, to: q });
  };
  // The rest first (tired, or no station for them), freeing their places: to the nearest
  // city they can reach that isn't a station taken this turn, or where they are if they're
  // in a city that isn't wanted.
  const taken = (q: Sq) => [...goal.values()].some((g) => same(g, q));
  const cities = safeCities();
  for (const u of free) {
    const here = at.get(u)!;
    if (cities.some((q) => same(q, here)) && !taken(here)) { go(u, undefined, 'dragon: resting'); continue; }
    const r = reach(s, t, moverOf(s, u), here[0], here[1], readUnit(s, u).op);
    const q = cities.filter((c) => !taken(c) && r.canEnd(c[0], c[1]) && room(u, c)).sort((a, b) => dist(a, here) - dist(b, here))[0];
    go(u, q, 'dragon: resting');
  }
  for (const [u, sq] of goal) go(u, flight(u, sq), same(at.get(u)!, sq) ? 'dragon: stationed' : 'dragon: to its station');
  return { moves, purposes };
}
