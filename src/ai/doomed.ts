// A doomed defence: a remote nation that can't be held, such as
// Silvanesti. Everything it has will be lost; what it is for is **delay** (time for
// diplomacy elsewhere, and the Highlord's army kept away from the west) and **damage** (the
// enemy taken down with it). Its own losses don't matter except as they cut the delay or
// the damage: a fleet whittled down in the moat is doing its job.
//
// What the rules make of it (docs/rules/turn.md, combat.md):
// - A nation falls when the enemy holds its capital and its other places (Silvanesti: the
//   fortress (43, 37) and the towers (47, 41) and (49, 41)); its units are then disbanded.
// - While the Highlord holds Silvanesti's capital and Silvanesti still stands, its units
//   lose half their troops each turn (the desertion).
// - A defender is surrounded, and fights at a third to two thirds of its strength, only when
//   no neighbouring square holds its own units: a fleet in the water by the capital (the
//   moat) or a unit outside it prevents that.
// - A stack under 10 troops (a few dragons) counts as destroyed by any attack, and each of
//   its dragons may then die: 100 victory points each.
//
// The approaches are settings, to be played against each other (judged by the turn the
// nation falls, then the enemy's losses there): the moat, a unit outside, and the hunt (the
// griffons attacking, judged in victory points, without harrying's safety checks, their own
// losses at half weight).

import type { StateBlock } from '../engine/state/block';
import { readUnit, type Side, UnitType } from '../engine/state/units';
import { moverOf, reach } from './reach';
import { bigLimit, DEFAULT_HARRY, flierRetreats, hasRoom, isBig, planHarry } from './harry';
import { CAPITALS } from './roles';
import { countryAt } from '../engine/state/map';
import { nationStatus, NationStatus } from '../engine/state/nations';
import { effectiveStrength, type Move } from './rotation';
import { positionOf } from './front';
import { planIntercept } from './intercept';
import { type KnownEnemy, threatMap } from './threat-map';
import type { MapTablesApi as MapTables } from '../engine/api';

/** Silvanesti's places: its capital first, then the other places its conquest needs. */
export const SILVANESTI_PLACES: [number, number][] = [[48, 38], [43, 37], [47, 41], [49, 41]];

export interface DoomedParams {
  /** A fleet in the water next to the capital. */
  moat: boolean;
  /** With the moat: a fleet next to each of the other places too (each that has water by it). */
  moatAll?: boolean;
  /** A land unit next to the capital (when no fleet is). */
  outside: boolean;
  /** The griffons and pegasi hunt. */
  hunt: boolean;
  /**
   * The hunt follows the flier rules (harry.ts `fliers`): never from a
   * capital; room to retreat; and only squares that recon shows under `maxLone` troops
   * (leaders, wizards, dragons or a few weak units, never a big stack),
   * or, unseen, of leaders, wizards and dragons alone.
   */
  fliers?: { maxLone: number };
  /**
   * The fliers with nothing to hunt wait outside, never in a capital or
   * one of the places: on a square a gap away from every known enemy (2 squares or more), out
   * of the enemy's reach where they can be, near what they may hunt next turn, near home.
   */
  station?: boolean;
  /**
   * The infantry's posts: so many at each, in place of the capital filled
   * to the stacking limit and one in each other place. Those at a post stay; the rest go to
   * the posts short of infantry, in this order.
   */
  posts?: { at: [number, number]; count: number }[];
  /** With posts: while enemy infantry or draconians could attack them or a post next turn, no infantry moves (they stand). */
  holdNear?: boolean;
  /** The hunt sends the fewest fliers that do the most damage each, and takes on several targets (harry's split). */
  split?: boolean;
  /** The hunt judges LIGHT and HEAVY orders, and attacks under the better. */
  bothOrders?: boolean;
  /**
   * The fleets not in the moat intercept enemy fleets (intercept.ts) when their strength is at
   * least this times the enemy's (believed); undefined: they stay. Doomed fleets are lost
   * anyway, so a battle at worse odds is still worth the ships it sinks and the troops aboard.
   */
  intercept?: number;
  /**
   * Its fleets never leave (their purpose is to delay the fall): those
   * with no other part stay within this many squares of the capital, or sail back towards it.
   */
  home?: number;
}

export interface DoomedInput {
  s: StateBlock;
  t: MapTables;
  viewer: Side;
  /** The capital, then the other places. */
  places: [number, number][];
  /** The nation's units on the map (fleets too). */
  units: number[];
  enemies: KnownEnemy[];
  /** RECON's estimate of a square's troops (knowledge.ts `reconTroops`), for the hunt's flier rules. */
  recon?: (x: number, y: number) => number | undefined;
  rnd: () => number;
  params: DoomedParams;
  /** Attacks only where the game fights them: tunnels and dwarven forts only from each other or a tunnel entrance (combat-setup.md, Terms: tunnels). */
  tunnelRule?: boolean;
}

export interface DoomedPlan {
  moves: Move[];
  attacks: { unit: number; at: [number, number]; target: [number, number]; order?: number }[];
  /** Every unit the plan has a part for (moving, attacking or staying put). */
  used: Set<number>;
}

const same = (a: [number, number], b: [number, number]) => a[0] === b[0] && a[1] === b[1];
const isFlier = (type: UnitType) => type === UnitType.Griffon || type === UnitType.Pegasus;
/** a before b, first number first. */
const less = (a: number[], b: number[]) => { const i = a.findIndex((v, j) => v !== b[j]); return i >= 0 && a[i]! < b[i]!; };

export function planDoomed(input: DoomedInput): DoomedPlan {
  const { s, t, viewer, params } = input;
  const [capital, ...others] = input.places;
  const at = new Map(input.units.map((u) => [u, positionOf(s, viewer, u)]));
  const moves: Move[] = [];
  const attacks: DoomedPlan['attacks'] = [];
  const used = new Set<number>();
  const reaches = new Map<number, ReturnType<typeof reach>>();
  const reachOf = (u: number) => reaches.get(u) ?? reaches.set(u, reach(s, t, moverOf(s, u), at.get(u)![0], at.get(u)![1], readUnit(s, u).op)).get(u)!;
  const go = (u: number, to: [number, number]) => { used.add(u); if (!same(at.get(u)!, to)) moves.push({ unit: u, from: at.get(u)!, to }); };
  const type = (u: number) => readUnit(s, u).type;
  const infantry = input.units.filter((u) => isBig(type(u))).sort((a, b) => effectiveStrength(s, b) - effectiveStrength(s, a));

  // 1. With posts: so many infantry at each post, those there staying, and none moving at all
  // while enemy infantry or draconians could attack one of them or a post next turn.
  if (params.posts) {
    const near = params.holdNear && (() => {
      const foot = input.enemies.filter((e) => [UnitType.Infantry, UnitType.Draconian].includes(e.type ?? readUnit(s, e.unit!).type));
      const tm = threatMap(s, t, foot, viewer);
      return [...infantry.map((u) => at.get(u)!), ...params.posts!.map((p) => p.at)].some((q) => tm.attackers(q[0], q[1]).length > 0);
    })();
    if (near) for (const u of infantry) go(u, at.get(u)!);
    const short = params.posts.map((p) => {
      const there = infantry.filter((u) => !used.has(u) && same(at.get(u)!, p.at)).slice(0, p.count);
      for (const u of there) go(u, p.at);
      return p.count - there.length;
    });
    params.posts.forEach((p, i) => {
      for (const u of infantry) {
        if (short[i]! <= 0) break;
        if (!used.has(u) && reachOf(u).canEnd(p.at[0], p.at[1])) { go(u, p.at); short[i]!--; }
      }
    });
  }

  // 1. Else the capital: its strongest infantry, up to the stacking limit; then one in each other place.
  if (!params.posts) {
    const room = bigLimit(s, capital![0], capital![1]);
    const inCapital = infantry.filter((u) => same(at.get(u)!, capital!));
    for (const u of inCapital.slice(0, room)) go(u, capital!);
    for (const u of infantry) {
      if (used.has(u) || inCapital.length >= room) continue;
      if (reachOf(u).canEnd(capital![0], capital![1])) { go(u, capital!); inCapital.push(u); }
    }
    for (const place of others) {
      const there = infantry.find((u) => !used.has(u) && same(at.get(u)!, place));
      const goes = there ?? infantry.find((u) => !used.has(u) && reachOf(u).canEnd(place[0], place[1]));
      if (goes !== undefined) go(goes, place);
    }
  }

  // 2. The moat: a fleet in the water next to the capital (one already there stays); with
  // moatAll, next to each of the other places too.
  let guarded = false;
  if (params.moat) {
    const fleets = input.units.filter((u) => type(u) === UnitType.Fleet);
    const guard = params.moatAll ? input.places : [capital!];
    guard.forEach((place, i) => {
      const next = (q: [number, number]) => Math.max(Math.abs(q[0] - place[0]), Math.abs(q[1] - place[1])) === 1;
      const already = fleets.find((u) => !used.has(u) && next(at.get(u)!));
      let ok = already !== undefined;
      if (already !== undefined) go(already, at.get(already)!);
      else for (const f of fleets) {
        if (used.has(f)) continue;
        const r = reachOf(f);
        let to: [number, number] | undefined;
        for (let dy = -1; dy <= 1 && !to; dy++) for (let dx = -1; dx <= 1; dx++) {
          if ((dx || dy) && r.canEnd(place[0] + dx, place[1] + dy)) { to = [place[0] + dx, place[1] + dy]; break; }
        }
        if (to) { go(f, to); ok = true; break; }
      }
      if (i === 0) guarded = ok;
    });
  }

  // 2b. The other fleets intercept enemy fleets.
  if (params.intercept !== undefined) {
    const fleets = input.units.filter((u) => !used.has(u) && type(u) === UnitType.Fleet);
    if (fleets.length) for (const m of planIntercept({ s, t, viewer, fleets, enemies: input.enemies, ratio: params.intercept })) go(m.unit, m.to);
  }

  // 2c. Its other fleets stay near home.
  if (params.home !== undefined) {
    const d = (q: [number, number]) => Math.max(Math.abs(q[0] - capital![0]), Math.abs(q[1] - capital![1]));
    for (const f of input.units.filter((u) => !used.has(u) && type(u) === UnitType.Fleet)) {
      let to = at.get(f)!;
      if (d(to) > params.home) {
        const r = reachOf(f);
        for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) if (d([x, y]) < d(to) && r.canEnd(x, y)) to = [x, y];
      }
      go(f, to);
    }
  }

  // 3. Outside: a land unit next to the capital, when no fleet guards it.
  if (params.outside && !guarded) {
    for (const u of infantry) {
      if (used.has(u)) continue;
      const r = reachOf(u);
      let to: [number, number] | undefined;
      for (let dy = -1; dy <= 1 && !to; dy++) for (let dx = -1; dx <= 1; dx++) {
        const q: [number, number] = [capital![0] + dx, capital![1] + dy];
        if ((dx || dy) && (same(at.get(u)!, q) || r.canEnd(q[0], q[1]))) { to = q; break; }
      }
      if (to) { go(u, to); break; }
    }
  }

  // 4. The hunt: the fliers attack, by victory points, whatever happens to them after.
  const near = input.enemies.filter((e) => Math.max(Math.abs(e.x - capital![0]), Math.abs(e.y - capital![1])) <= 10);
  let huntable: [number, number][] = [];
  if (params.hunt) {
    const fliers = input.units.filter((u) => !used.has(u) && isFlier(type(u)));
    let targets = [...new Map(near.map((e) => [`${e.x},${e.y}`, [e.x, e.y] as [number, number]])).values()];
    let enemies = input.enemies;
    if (params.fliers) {
      // What recon shows: a square under maxLone troops, its army units' strength scaled to it.
      const typeOf = (e: KnownEnemy) => e.type ?? (e.unit !== undefined ? readUnit(s, e.unit).type : undefined);
      const army = (e: KnownEnemy) => [UnitType.Infantry, UnitType.Cavalry, UnitType.Draconian].includes(typeOf(e) as UnitType);
      const few = (e: KnownEnemy) => [UnitType.Leader, UnitType.Wizard, UnitType.Dragon].includes(typeOf(e) as UnitType);
      const seen = new Map(targets.map((q) => [`${q}`, input.recon?.(q[0], q[1])]));
      targets = targets.filter((q) => {
        const troops = seen.get(`${q}`);
        const there = input.enemies.filter((e) => e.x === q[0] && e.y === q[1]);
        return troops !== undefined ? troops < params.fliers!.maxLone && there.every((e) => army(e) || few(e)) : there.length > 0 && there.every(few);
      });
      enemies = input.enemies.map((e) => {
        const troops = seen.get(`${e.x},${e.y}`);
        if (troops === undefined || !army(e)) return e;
        const armies = input.enemies.filter((o) => o.x === e.x && o.y === e.y && army(o));
        const total = armies.reduce((n, o) => n + o.strength, 0);
        return { ...e, strength: total > 0 ? troops * 3 * e.strength / total : troops * 3 / armies.length };
      });
    }
    huntable = targets;
    if (fliers.length && targets.length) {
      const plans = planHarry({ s, t, viewer, units: fliers, enemies, havens: input.places, targets, vetted: true, ownBaseOp: () => 6, rnd: input.rnd, tunnelRule: input.tunnelRule,
        params: { ...DEFAULT_HARRY, minOdds: 0, safe: false, byValue: true, ownWeight: 0.5, split: params.split, bothOrders: params.bothOrders, ...(params.fliers ? { fliers: params.fliers } : {}) } });
      for (const h of plans) {
        if (h.attackers.some((m) => used.has(m.unit))) continue;
        for (const m of h.attackers) { go(m.unit, m.to); attacks.push({ unit: m.unit, at: m.to, target: h.target, order: h.order }); }
      }
    }
  }

  // 5. On station: the fliers left wait outside, a gap away from every enemy: out of the
  // enemy's reach next turn if they can be (else where the least can reach them), then near
  // what the hunt may go for, then as near home as they can.
  if (params.station) {
    const map = threatMap(s, t, input.enemies, viewer);
    const d = (a: [number, number], b: [number, number]) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
    const gap = (q: [number, number]) => Math.min(Infinity, ...input.enemies.map((e) => d([e.x, e.y], q)));
    const prey = (q: [number, number]) => Math.min(Infinity, ...huntable.map((h) => d(h, q)));
    const barred = (q: [number, number]) => CAPITALS.some((c) => same(c, q)) || input.places.some((p) => same(p, q));
    const taken = new Map<string, number>();
    for (const u of input.units.filter((u) => !used.has(u) && isFlier(type(u)))) {
      const from = at.get(u)!;
      const r = reachOf(u);
      let best: { q: [number, number]; key: number[] } | undefined;
      for (let y = Math.max(0, capital![1] - 10); y <= Math.min(t.maxY, capital![1] + 10); y++) for (let x = Math.max(0, capital![0] - 10); x <= Math.min(t.maxX, capital![0] + 10); x++) {
        const q: [number, number] = [x, y];
        if (!same(q, from) && !r.canEnd(x, y)) continue;
        if (barred(q) || gap(q) < 2) continue;
        const c = countryAt(s, x, y);
        if (c < 25 && nationStatus(s, c) === NationStatus.Neutral) continue;
        if (!hasRoom(s, t, viewer, type(u), q, { fliers: taken.get(`${q}`) ?? 0, all: taken.get(`${q}`) ?? 0 }, u)) continue;
        const threat = map.strength(x, y);
        const key = [threat > 0 ? 1 : 0, prey(q), threat, d(q, capital!), -flierRetreats(s, t, viewer, q), same(q, from) ? 0 : 1];
        if (!best || less(key, best.key)) best = { q, key };
      }
      if (!best) { go(u, from); continue; }
      taken.set(`${best.q}`, (taken.get(`${best.q}`) ?? 0) + 1);
      go(u, best.q);
    }
  }
  return { moves, attacks, used };
}
