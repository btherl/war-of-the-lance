// Our leaders. A leader fights at strength 1, but adds its rating (0–9%,
// times (100 − 2 × fatigue)%) to every battle its stack fights, attacking or defending
// (combat.md, side bonus); alone it is a sure kill (combat.md, lone leaders), and it takes
// one of a square's 10 places. So they go where the fighting is:
// - all of them to the front: the manned squares of the line held, strong points first and
//   the most threatened first, the best-rated there; one a square, then a second (at most
//   two: the rest of a city's places are for dragons and supporters);
// - with the counterattacks: a leader goes with each, attacking with it;
// - never alone: a leader ends only where our troops are;
// - above fatigue 12 one gives its place to a rested one (they recover twice as fast as
//   infantry) and rests with troops behind.
// With `anyLeader`, a square the best-rated can't reach or get nearer
// goes to the next who can; with `waitNearLine`, a rested leader with no place waits with
// the troops nearest the line (not those nearest itself: the capital's garrison, behind);
// with `waitInForts` too, only in a fort (a city, tower or fortress), else with
// the troops nearest itself (in seeds 26 and 43, leaders waiting on the open squares died).

import { type StateBlock, TU } from '../engine/state/block';
import { readUnit, type Side } from '../engine/state/units';
import { terrainAt } from '../engine/state/map';
import { isFort } from './roles';
import { moverOf, reach } from './reach';
import { positionOf, type Sq } from './front';
import type { Move } from './rotation';
import type { MapTablesApi as MapTables } from '../engine/api';

/** A leader's rating, the side bonus it gives (combat.md: TU + 458 + 50 + u − 219, mod 10). */
export const leaderRating = (s: StateBlock, unit: number) => s.peek(TU + 289 + unit) % 10;

export interface LeaderInput {
  s: StateBlock;
  t: MapTables;
  viewer: Side;
  /** Our leaders free for this. */
  leaders: number[];
  /** The line's squares, in order (strong points first, the most threatened first). */
  squares: { q: Sq; threat: number }[];
  /** This turn's counterattacks: the target, and the squares the attackers attack from. */
  counters: { target: Sq; from: Sq[] }[];
  /** Whether our troops (big units) end this turn on `q`. */
  troopsAt: (q: Sq) => boolean;
  /** Room for `unit` on `q` (module D's stacking), with `all` more of ours planned there by this plan. */
  room: (unit: number, q: Sq, all: number) => boolean;
  /** Above this fatigue a leader rests. */
  rest: number;
  /** A line square the best-rated can't reach or get nearer goes to the next who can. */
  anyLeader?: boolean;
  /** A rested leader with no place waits with the troops nearest the line. */
  waitNearLine?: boolean;
  /** With waitNearLine, it waits near the line only in a fort; with none, with the troops nearest it. */
  waitInForts?: boolean;
}

const dist = (a: Sq, b: Sq) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
const same = (a: Sq, b: Sq) => a[0] === b[0] && a[1] === b[1];

export function planLeaders(input: LeaderInput): { moves: Move[]; attacks: { unit: number; at: Sq; target: Sq }[]; purposes: Map<number, string> } {
  const { s, t, viewer } = input;
  const moves: Move[] = [];
  const attacks: { unit: number; at: Sq; target: Sq }[] = [];
  const purposes = new Map<number, string>();
  const at = new Map(input.leaders.map((u) => [u, positionOf(s, viewer, u)]));
  const tired = (u: number) => readUnit(s, u).fatigue > input.rest;
  const rating = (u: number) => leaderRating(s, u);
  const reaches = new Map<number, ReturnType<typeof reach>>();
  const reachOf = (u: number) => {
    if (!reaches.has(u)) { const a = at.get(u)!; reaches.set(u, reach(s, t, moverOf(s, u), a[0], a[1], readUnit(s, u).op)); }
    return reaches.get(u)!;
  };
  // Leaders this plan puts on each square, and those leaving one.
  const coming = new Map<string, number>();
  const room = (u: number, q: Sq) => same(at.get(u)!, q) || input.room(u, q, coming.get(`${q}`) ?? 0);
  const canGo = (u: number, q: Sq) => same(at.get(u)!, q) || (reachOf(u).canEnd(q[0], q[1]) && room(u, q));
  const free = new Set(input.leaders);
  const go = (u: number, q: Sq, why: string) => {
    free.delete(u);
    purposes.set(u, why);
    if (same(q, at.get(u)!)) return;
    coming.set(`${q}`, (coming.get(`${q}`) ?? 0) + 1);
    moves.push({ unit: u, from: at.get(u)!, to: q });
  };
  /** Towards `q` when it can't get there this turn: the square with our troops nearest it, nearer than now. */
  const towards = (u: number, q: Sq): Sq | undefined => {
    const r = reachOf(u);
    let best: Sq | undefined;
    for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) {
      const c: Sq = [x, y];
      if (!r.canEnd(x, y) || !input.troopsAt(c) || !room(u, c)) continue;
      if (dist(c, q) < dist(at.get(u)!, q) && (!best || dist(c, q) < dist(best, q))) best = c;
    }
    return best;
  };
  const byRating = (a: number, b: number) => rating(b) - rating(a);

  // 1. The counterattacks: the best-rated rested leader that can join each.
  for (const c of input.counters) {
    for (const u of [...free].filter((v) => !tired(v)).sort(byRating)) {
      const f = c.from.find((q) => canGo(u, q));
      if (!f) continue;
      go(u, f, 'leader: counterattack');
      attacks.push({ unit: u, at: f, target: c.target });
      break;
    }
  }
  // 2. The line: the manned squares, one leader each, then a second. A leader already there
  // keeps its place unless it is tired and a rested one can take over.
  const held = new Map<string, number>();
  const manned = input.squares.filter((sq) => input.troopsAt(sq.q));
  for (const pass of [1, 2]) {
    for (const { q } of manned) {
      if ((held.get(`${q}`) ?? 0) >= pass) continue;
      const here = [...free].filter((u) => same(at.get(u)!, q) && !tired(u)).sort(byRating)[0];
      const rested = [...free].filter((u) => !tired(u)).sort(byRating);
      const tiredHere = [...free].filter((u) => same(at.get(u)!, q)).sort(byRating)[0];
      // (anyLeader: the rested in turn, until one can reach the square or get nearer it.)
      const picks = here !== undefined ? [here] : input.anyLeader ? [...rested, ...(tiredHere !== undefined ? [tiredHere] : [])]
        : [rested[0] ?? tiredHere].filter((u) => u !== undefined);
      let pick: number | undefined, to: Sq | undefined;
      for (const u of picks) {
        pick = u;
        to = canGo(u, q) ? q : towards(u, q);
        if (to || same(at.get(u)!, q)) break;
      }
      if (pick === undefined) continue;
      if (!to) { if (same(at.get(pick)!, q)) go(pick, q, 'leader: on the line'); continue; }
      held.set(`${q}`, (held.get(`${q}`) ?? 0) + 1);
      go(pick, to, same(to, q) ? 'leader: on the line' : 'leader: to the line');
    }
  }
  // 3. The rest (tired, or no place for them): with troops, the nearest square of ours.
  for (const u of [...free]) {
    const a = at.get(u)!;
    const why = tired(u) ? 'leader: resting' : 'leader: waiting';
    const taken = (q: Sq) => manned.some((m) => same(m.q, q) && (held.get(`${q}`) ?? 0) >= 2);
    // (waitNearLine, rested: the troops nearest the line, then nearest the leader; here included.
    // With waitInForts, only forts; with none, as without waitNearLine.)
    const toLine = (c: Sq) => Math.min(...input.squares.map(({ q }) => dist(c, q)));
    const fits = (forts: boolean) => (c: Sq) => input.troopsAt(c) && !taken(c) && (!forts || isFort(terrainAt(s, c[0], c[1])));
    const search = (forward: boolean, forts: boolean) => {
      const ok = fits(forts);
      if (!forward && ok(a)) return a;
      const r = reachOf(u);
      let best: Sq | undefined = forward && ok(a) ? a : undefined;
      for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) {
        const c: Sq = [x, y];
        if (!r.canEnd(x, y) || !ok(c) || !room(u, c)) continue;
        const better = !best || (forward
          ? toLine(c) < toLine(best) || (toLine(c) === toLine(best) && dist(c, a) < dist(best, a))
          : dist(c, a) < dist(best, a));
        if (better) best = c;
      }
      return best;
    };
    const forward = !!input.waitNearLine && !tired(u) && input.squares.length > 0;
    const best = forward && input.waitInForts ? search(true, true) ?? search(false, false) : search(forward, false);
    go(u, best ?? a, why);
  }
  return { moves, attacks, purposes };
}
