// The fleets: fight together or not at all.
//
// A naval battle (module J, docs/rules/naval.md) is fought square by square: the moving
// side's fleets on one square against the enemy fleets around it, so fleets attacking from
// two squares fight two battles. The hits turn mostly on ships, and fatigue counts for
// little. So our fleets gather and attack from one square next to the enemy, or keep out of
// the way:
//
// - Against the enemy fleets that could meet ours this turn or the next: above 1:1, attack
//   (all of them, from one square next to the enemy they can all reach; else gather on a
//   square they can all reach, on patrol; else into port). Below 1:2, keep out of the way: into
//   the nearest port capital within 20 OP, else stay. In between, `carriers` attacks fleets
//   carrying troops at better than 1:2, and `wait` keeps out of the way.
// - Enemy fleets are assumed to be on patrol, whatever the computer Highlord does (plan
//   for what the rules allow): a fleet that steps next to one stops, and those within 4
//   squares of a battle join it. So no path passes next to an enemy fleet before its end, and
//   a battle's odds count the enemy fleets within 4 squares.
// - With no enemy in reach, they wait in the first port capital of ours (Palanthus, Northern
//   Ergoth, Gunthar); more than a square holds wait in the next.
// - The Maelstrom's fleets join at (63, 19), east of Nordmaar: they sail round it to a quiet
//   bay off the shipping lanes ((38, 5) with their usual 35 OP; the others for less), fighting
//   only above 1:1 and ending nowhere an enemy patrol could reach. West of Nordmaar they are
//   fleets like the rest; with `firstVoyage`, for good once they have been west of it.
// - With `oneTurn`: only enemy fleets ours can come alongside this turn;
//   no gathering towards one further off: the fleets stay in the west, in port, as the enemy
//   fleets are no threat until they come west. Those that can reach a battle square attack,
//   if they alone are above 1:1 against the enemy fleets within 4 squares of it (so the
//   minotaurs' fleets apart, 6 against 4, but not together, 6 against 8).
// - With `westOf`: the fleets west of Nordmaar fight only on battle
//   squares west of x = 42, to keep the west safe; Goodlund and Nordmaar may be lost. (A
//   fleet's turn, 35-40 squares, reaches the minotaurs' ports from the west.)

import type { StateBlock } from '../engine/state/block';
import { readUnit, type Side, UnitType } from '../engine/state/units';
import { nationStatus, NationStatus } from '../engine/state/nations';
import { directionOffset, Terrain, terrainAt } from '../engine/state/map';
import type { Intent } from './movement-driver';
import { type Mover, moverOf, reach, stepRule } from './reach';
import { positionOf, type Sq } from './front';
import { CAPITALS } from './roles';
import { navalStrength } from './intercept';
import type { KnownEnemy } from './threat-map';
import type { MapTablesApi as MapTables } from '../engine/api';
import { unitsInSquare } from '../engine/foundations';

export interface FleetParams {
  /** Between 1:2 and 1:1: attack fleets carrying troops (`carriers`), or keep out of the way (`wait`). */
  middle: 'carriers' | 'wait';
  /** Into a port capital when it is within this many OP. */
  portOp: number;
  /**
   * The Maelstrom's fleets: east of x = `west` they make for the first of `stops` they can
   * reach safely; with `firstVoyage`, only until they have been west of it (`FleetInput.beenWest`).
   */
  maelstrom?: { nation: number; west: number; stops: Sq[]; firstVoyage?: boolean };
  /** Engage only what ours can reach this turn, else stay in port (no gathering towards it). */
  oneTurn?: boolean;
  /** The western fleets fight only on battle squares west of this x. */
  westOf?: number;
  /** The port capitals to wait in, in order (nations). */
  ports?: number[];
  /**
   * Only moves the game allows: a fleet that starts next to an enemy fleet
   * (on patrol, as it may be) is stopped as soon as it is selected (patrol state 2,
   * movement.md), so it fights from where it is or not at all; and a square's room counts our
   * units already planned onto it this turn (`FleetInput.planned`, and these fleets' own moves).
   */
  legal?: boolean;
}

export interface FleetInput {
  s: StateBlock;
  t: MapTables;
  viewer: Side;
  /** Our fleets free for this. */
  fleets: number[];
  enemies: KnownEnemy[];
  /** Where enemy fleets carrying troops are (fleet-watch.ts). */
  loaded: Sq[];
  params: FleetParams;
  /** The Maelstrom's fleets seen west of Nordmaar, kept from turn to turn (`firstVoyage`); planFleets adds to it. */
  beenWest?: Set<number>;
  /** With `legal`: our units already planned to end on a square this turn (the ferries'). */
  planned?: (q: Sq) => number;
}

/** The purposes of fleets with nothing to do: they may ferry instead (whitestone.ts). */
export const IDLE = /^fleet: (no enemy in reach|spare)/;

export interface FleetPlan {
  /** Whether they attack this turn (then they don't ferry). */
  engage: boolean;
  intents: Intent[];
  /** Why each fleet does what it does. */
  purposes: Map<number, string>;
}

const DIRS = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]] as const;
const dist = (a: Sq, b: Sq) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
const same = (a: Sq, b: Sq) => a[0] === b[0] && a[1] === b[1];
/** The quality assumed for an enemy fleet: the minotaurs' (5). */
const ENEMY_QUALITY = 5;
/** A square holds 10 units. */
const STACK = 10;
/** Palanthus, Northern Ergoth, Gunthar. */
const PORTS = [15, 14, 3];

/** Our naval power: ships × (55 + 15 × quality)%, fatigue left out (it counts for little). */
const power = (s: StateBlock, f: number) => { const u = readUnit(s, f); return navalStrength(u.troops, u.quality, 0); };

/** Where an enemy fleet could go next turn. */
function enemyReach(s: StateBlock, t: MapTables, viewer: Side, e: { at: Sq; op: number }) {
  const m: Mover = { side: (1 - viewer) as Side, unit: 255, type: UnitType.Fleet, nation: 8, carrying: false };
  return reach(s, t, m, e.at[0], e.at[1], e.op);
}

/**
 * The enemy's fleets by square: strength and how far they sail. Each fleet is judged by its
 * own ships: 20 (a fleet's usual), or what it is seen to have, at most 30; never the troops
 * beside it (a fleet's square may hold the army it landed). At quality 5 (careful).
 */
function enemyFleets(s: StateBlock, enemies: KnownEnemy[]): { at: Sq; strength: number; op: number }[] {
  const isFleet = (e: KnownEnemy) => e.type === UnitType.Fleet || (e.type === undefined && e.unit !== undefined && readUnit(s, e.unit).type === UnitType.Fleet);
  const bySquare = new Map<string, { at: Sq; strength: number; op: number }>();
  for (const e of enemies) {
    if (!isFleet(e)) continue;
    const k = `${e.x},${e.y}`;
    const cur = bySquare.get(k) ?? { at: [e.x, e.y] as Sq, strength: 0, op: 35 };
    cur.strength += navalStrength(Math.min(30, Math.max(20, Math.round(e.strength / 3))), ENEMY_QUALITY, 0);
    cur.op = Math.max(cur.op, e.op);
    bySquare.set(k, cur);
  }
  return [...bySquare.values()];
}

/**
 * Where our fleet `fleet` can end this turn, enemy fleets taken to be on patrol: it may not
 * pass next to one, but it may end there (stopped next to it: a battle).
 */
function fleetReach(s: StateBlock, t: MapTables, viewer: Side, fleet: number, enemyAt: Sq[], legal = false) {
  const at = positionOf(s, viewer, fleet);
  const m = moverOf(s, fleet);
  const beside = (x: number, y: number) => enemyAt.some((e) => dist(e, [x, y]) <= 1);
  // (`legal`: stopped where it starts, next to an enemy fleet.)
  const op = legal && beside(at[0], at[1]) ? 0 : readUnit(s, fleet).op;
  const r = reach(s, t, m, at[0], at[1], op, undefined, (x, y) => beside(x, y) || terrainAt(s, x, y) === Terrain.Maelstrom);
  const leftAt = (q: Sq) => (same(q, at) ? op : r.canEnd(q[0], q[1]) || r.opLeft(q[0], q[1]) >= 0 ? r.opLeft(q[0], q[1]) : -1);
  /** The path to `q`, or undefined if it can't end there this turn. */
  const path = (q: Sq): number[] | undefined => {
    if (same(q, at)) return [];
    if (!op) return undefined;
    if (!beside(q[0], q[1])) return r.canEnd(q[0], q[1]) ? r.path(q[0], q[1]) ?? undefined : undefined;
    // Next to an enemy: the last step from a square not next to one.
    for (let d = 1; d <= 8; d++) {
      const n: Sq = [q[0] - DIRS[d - 1]![0], q[1] - DIRS[d - 1]![1]];
      if (beside(n[0], n[1]) && !same(n, at)) continue;
      const left = leftAt(n);
      if (left <= 0) continue;
      const st = stepRule(s, t, m, n[0], n[1], d, left, !same(n, at));
      if (!st.legal || st.cantStop || st.cost > left) continue;
      const before = same(n, at) ? [] : r.path(n[0], n[1]);
      if (before) return [...before, d];
    }
    return undefined;
  };
  return { at, path, left: leftAt };
}

/** Where an order leaves its unit: at the end of its path, and of the way back (`after`) for a ship. */
export function intentEnd(s: StateBlock, i: Intent): Sq {
  let [x, y] = i.at;
  if (i.kind === 'attack' || i.kind === 'item') return [x, y];
  for (const d of [...(i.kind === 'ship' ? i.before ?? [] : []), ...i.path, ...(i.kind === 'ship' ? i.after ?? [] : [])]) { const [dx, dy] = directionOffset(s, d); x += dx; y += dy; }
  return [x, y];
}

/** The squares of the enemy's known fleets. */
export function enemyFleetSquares(s: StateBlock, enemies: KnownEnemy[]): Sq[] {
  return enemyFleets(s, enemies).map((e) => e.at);
}

/**
 * Whether a ferry is safe this turn: no enemy fleet stronger than ours where they end could
 * come alongside them there next turn.
 */
export function ferrySafe(input: { s: StateBlock; t: MapTables; viewer: Side; fleets: { unit: number; end: Sq }[]; enemies: KnownEnemy[] }): boolean {
  const { s, t, viewer } = input;
  const enemies = enemyFleets(s, input.enemies);
  const reaches = enemies.map((e) => ({ e, r: enemyReach(s, t, viewer, e) }));
  const ends = new Map<string, { at: Sq; power: number }>();
  for (const f of input.fleets) {
    const k = `${f.end}`;
    ends.set(k, { at: f.end, power: (ends.get(k)?.power ?? 0) + power(s, f.unit) });
  }
  for (const { at, power: ours } of ends.values()) {
    let theirs = 0;
    for (const { e, r } of reaches) {
      let comes = false;
      for (const [dx, dy] of DIRS) if (r.canEnd(at[0] + dx, at[1] + dy) || same(e.at, [at[0] + dx, at[1] + dy])) comes = true;
      if (comes) theirs += e.strength;
    }
    if (theirs > ours) return false;
  }
  return true;
}

export function planFleets(input: FleetInput): FleetPlan {
  const { s, t, viewer, params } = input;
  const intents: Intent[] = [];
  const purposes = new Map<number, string>();
  const enemies = enemyFleets(s, input.enemies);
  const enemyAt = enemies.map((e) => e.at);
  const reaches = new Map(input.fleets.map((f) => [f, fleetReach(s, t, viewer, f, enemyAt, params.legal)]));
  // (`legal`: the fleets this plan has sent to each square.)
  const coming = new Map<string, number>();
  const move = (f: number, path: number[], why: string, patrol = false) => {
    const i: Intent = { kind: 'move', unit: f, at: reaches.get(f)!.at, path, ...(patrol ? { patrol } : {}) };
    intents.push(i);
    purposes.set(f, why);
    if (path.length) { const k = `${intentEnd(s, i)}`; coming.set(k, (coming.get(k) ?? 0) + 1); }
  };
  /** The enemy that could join a battle on `b`: the fleets within 4 squares (on patrol, as they may be). */
  const enemyAround = (b: Sq) => enemies.filter((e) => dist(e.at, b) <= 4).reduce((a, e) => a + e.strength, 0);
  const water = (q: Sq) => q[0] >= 0 && q[1] >= 0 && q[0] <= t.maxX && q[1] <= t.maxY && [Terrain.Coast, Terrain.Sea].includes(terrainAt(s, q[0], q[1]));
  const room = (q: Sq) => STACK - unitsInSquare(s, t, q[0], q[1]).filter((e) => e.side === viewer).length
    - (params.legal ? (coming.get(`${q}`) ?? 0) + (input.planned?.(q) ?? 0) : 0);
  // Our port capitals, in order.
  const ours = (n: number) => nationStatus(s, n) === (viewer === 1 ? NationStatus.AlliedWhitestone : NationStatus.AlliedHighlord);
  const ports = (params.ports ?? PORTS).filter((n) => ours(n) && terrainAt(s, CAPITALS[n]![0], CAPITALS[n]![1]) === Terrain.PortCity).map((n) => CAPITALS[n]!);
  const portRoom = new Map(ports.map((p) => [`${p}`, STACK - unitsInSquare(s, t, p[0], p[1]).filter((e) => e.side === viewer).length
    - (params.legal ? input.planned?.(p) ?? 0 : 0)]));

  /** Into the nearest port capital it can reach within `portOp` (with room), else stay. */
  const keepAway = (f: number, why: string) => {
    const fr = reaches.get(f)!;
    const op = readUnit(s, f).op;
    const port = ports.filter((p) => (portRoom.get(`${p}`) ?? 0) > 0 || same(p, fr.at))
      .map((p) => ({ p, path: fr.path(p) }))
      .filter((c) => c.path && op - fr.left(c.p) <= params.portOp)
      .sort((a, b) => a.path!.length - b.path!.length)[0];
    if (port) {
      if (!same(port.p, fr.at)) portRoom.set(`${port.p}`, portRoom.get(`${port.p}`)! - 1);
      move(f, port.path!, `${why}: into port`);
    } else move(f, [], `${why}: holding`);
  };

  /**
   * An attack by `group`: a square next to one of `targets` they can all reach, with room for
   * them all, at better than `ratio` against the enemy that could join; the most enemy beside
   * it first.
   */
  const inWest = (b: Sq) => params.westOf === undefined || b[0] < params.westOf;
  const attackSquare = (group: number[], targets: Sq[], ratio: number, west = false): { b: Sq; paths: number[][] } | undefined => {
    const ourPower = group.reduce((a, f) => a + power(s, f), 0);
    let best: { b: Sq; paths: number[][]; beside: number } | undefined;
    const seen = new Set<string>();
    for (const e of targets) for (const [dx, dy] of DIRS) {
      const b: Sq = [e[0] + dx, e[1] + dy];
      if (seen.has(`${b}`) || !water(b) || enemyAt.some((q) => same(q, b)) || room(b) < group.length || (west && !inWest(b))) continue;
      seen.add(`${b}`);
      if (ourPower <= ratio * enemyAround(b)) continue;
      const paths = group.map((f) => reaches.get(f)!.path(b));
      if (paths.some((p) => !p)) continue;
      const beside = enemies.filter((q) => dist(q.at, b) <= 1).reduce((a, q) => a + q.strength, 0);
      if (!best || beside > best.beside) best = { b, paths: paths as number[][], beside };
    }
    return best;
  };

  /**
   * `oneTurn`: the battle square, next to an enemy fleet, where the most of ours that can
   * reach it this turn (at most a square's worth, the strongest) are above 1:1 against the
   * enemy fleets within 4 squares; the most enemy beside it, then the most of ours. They
   * attack; the rest wait in port.
   */
  const oneTurn = (fleets: number[]): FleetPlan => {
    let best: { b: Sq; group: number[]; paths: number[][]; beside: number; power: number } | undefined;
    const seen = new Set<string>();
    for (const e of enemyAt) for (const [dx, dy] of DIRS) {
      const b: Sq = [e[0] + dx, e[1] + dy];
      if (seen.has(`${b}`) || !water(b) || enemyAt.some((q) => same(q, b)) || !inWest(b)) continue;
      seen.add(`${b}`);
      const can = fleets.map((f) => ({ f, path: reaches.get(f)!.path(b) })).filter((c) => c.path).slice(0, room(b));
      const ourPower = can.reduce((a, c) => a + power(s, c.f), 0);
      if (!can.length || ourPower <= enemyAround(b)) continue;
      const beside = enemies.filter((q) => dist(q.at, b) <= 1).reduce((a, q) => a + q.strength, 0);
      if (!best || beside > best.beside || (beside === best.beside && ourPower > best.power)) {
        best = { b, group: can.map((c) => c.f), paths: can.map((c) => c.path!), beside, power: ourPower };
      }
    }
    if (best) best.group.forEach((f, i) => move(f, best!.paths[i]!, 'fleet: attacking'));
    for (const f of fleets) if (!best?.group.includes(f)) keepAway(f, enemies.length ? 'fleet: no enemy in reach this turn' : 'fleet: no enemy in reach');
    return { engage: engage || !!best, intents, purposes };
  };

  // The Maelstrom's fleets east of Nordmaar: round it to a quiet bay, fighting only above 1:1.
  const m = params.maelstrom;
  const isMaelstrom = (f: number) => !!m && readUnit(s, f).nation === m.nation;
  if (m?.firstVoyage && input.beenWest) for (const f of input.fleets) if (isMaelstrom(f) && reaches.get(f)!.at[0] < m.west) input.beenWest.add(f);
  const east = m ? input.fleets.filter((f) => isMaelstrom(f) && reaches.get(f)!.at[0] >= m.west && !(m.firstVoyage && input.beenWest?.has(f))) : [];
  let engage = false;
  if (m && east.length) {
    const hit = attackSquare(east, enemyAt, 1);
    if (hit) {
      engage = true;
      east.forEach((f, i) => move(f, hit.paths[i]!, 'fleet: attacking (Maelstrom)'));
    } else {
      const safe = (q: Sq) => enemies.every((e) => dist(e.at, q) > 4);
      const stopRoom = new Map<string, number>();
      for (const f of east) {
        const fr = reaches.get(f)!;
        const stop = m.stops.find((q) => safe(q) && room(q) - (params.legal ? 0 : stopRoom.get(`${q}`) ?? 0) > 0 && fr.path(q));
        if (!stop) { move(f, [], 'fleet: waiting to go west (Maelstrom)'); continue; }
        stopRoom.set(`${stop}`, (stopRoom.get(`${stop}`) ?? 0) + 1);
        move(f, fr.path(stop)!, 'fleet: west round Nordmaar (Maelstrom)');
      }
    }
  }

  // The western fleets: the strongest that fit on a square fight; the rest wait in port.
  const west = input.fleets.filter((f) => !east.includes(f)).sort((a, b) => power(s, b) - power(s, a));
  if (params.oneTurn) return oneTurn(west);
  const group = west.slice(0, STACK);
  for (const f of west.slice(STACK)) keepAway(f, 'fleet: spare');
  if (!group.length) return { engage, intents, purposes };
  // The enemy in reach: fleets ours could come alongside this turn, or that could come
  // alongside ours next turn.
  const inReach = enemies.filter((e) => {
    const er = enemyReach(s, t, viewer, e);
    return group.some((f) => {
      const at = reaches.get(f)!.at;
      if (DIRS.some(([dx, dy]) => reaches.get(f)!.path([e.at[0] + dx, e.at[1] + dy]))) return true;
      return DIRS.some(([dx, dy]) => er.canEnd(at[0] + dx, at[1] + dy)) || dist(e.at, at) <= 1;
    });
  });
  if (!inReach.length) {
    // Nothing in reach: wait in port.
    for (const f of group) keepAway(f, 'fleet: no enemy in reach');
    return { engage, intents, purposes };
  }
  const ourPower = group.reduce((a, f) => a + power(s, f), 0);
  const theirPower = inReach.reduce((a, e) => a + e.strength, 0);
  const ratio = ourPower / theirPower;
  if (ratio > 1) {
    const hit = attackSquare(group, inReach.map((e) => e.at), 1, true);
    if (hit) {
      group.forEach((f, i) => move(f, hit.paths[i]!, 'fleet: attacking'));
      return { engage: true, intents, purposes };
    }
    // None they can all reach: gather on a square they can all reach, as near the enemy as
    // can be (not next to it), on patrol; else into port, to strike next turn.
    let gather: { q: Sq; paths: number[][]; d: number } | undefined;
    for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) {
      const q: Sq = [x, y];
      if (!water(q) || enemyAt.some((e) => dist(e, q) <= 1) || room(q) < group.length || !inWest(q)) continue;
      const d = Math.min(...inReach.map((e) => dist(e.at, q)));
      if (gather && d >= gather.d) continue;
      const paths = group.map((f) => reaches.get(f)!.path(q));
      if (paths.some((p) => !p)) continue;
      gather = { q, paths: paths as number[][], d };
    }
    if (gather) group.forEach((f, i) => move(f, gather!.paths[i]!, 'fleet: gathering to attack', true));
    else for (const f of group) keepAway(f, 'fleet: too scattered to attack');
    return { engage, intents, purposes };
  }
  if (ratio > 0.5 && params.middle === 'carriers' && input.loaded.length) {
    const carriers = input.loaded.filter((q) => inReach.some((e) => same(e.at, q)));
    const hit = attackSquare(group, carriers, 0.5, true);
    if (hit) {
      group.forEach((f, i) => move(f, hit.paths[i]!, 'fleet: attacking carriers'));
      return { engage: true, intents, purposes };
    }
  }
  for (const f of group) keepAway(f, ratio > 0.5 ? 'fleet: waiting for more' : 'fleet: outpowered');
  return { engage, intents, purposes };
}
