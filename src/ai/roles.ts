// Each nation's role (docs/whitestone-strategy.md, priority 1): the
// western nations that are hard to attack march east, each leaving one garrison unit; the
// rest defend where they are, digging in; any nation that joined because the Highlord
// declared war on it is in the Highlord's path, so it defends too.

import type { StateBlock } from '../engine/state/block';
import { SL, UD } from '../engine/state/block';
import { countryAt, terrainAt } from '../engine/state/map';
import { readUnit, type Side, SLOTS, UnitType } from '../engine/state/units';
import { terrainBonus } from '../rules/combat/model';
import { moverOf, reach } from './reach';
import { type KnownEnemy, threatMap, type ThreatMap } from './threat-map';
import { effectiveStrength } from './rotation';
import type { MapTablesApi as MapTables } from '../engine/api';

export type Role = 'march' | 'defend' | 'delay' | 'zhakar';

/**
 * The marching nations: Gunthar, Northern Ergoth, Hylo, Qualinesti, Thorbardin, Caergoth,
 * Palanthus, Solanthus, Tarsis, Lemish and Throtyl (the last three only if they didn't
 * join because of a declaration of war).
 */
const MARCH = new Set([3, 14, 4, 16, 21, 1, 15, 19, 20, 9, 22]);
const SILVANESTI = 18, ZHAKAR = 24;

/** A nation's role; `joinedByWar` holds the nations that joined because the Highlord declared war on them. */
export function roleOf(nation: number, joinedByWar: Set<number>): Role {
  if (nation === SILVANESTI) return 'delay';
  if (nation === ZHAKAR) return 'zhakar';
  if (joinedByWar.has(nation)) return 'defend';
  return MARCH.has(nation) ? 'march' : 'defend';
}

/** A fort: ground worth +150% or more to its defenders (a city, tower, tunnel, fortress or dwarven fort). */
export const isFort = (terrain: number) => terrainBonus(terrain) >= 150;

/**
 * Where a defending unit should dig in: a unit in a fort stays there (leaving a city for a
 * stronger fortress leaves the city to be taken); one elsewhere goes to a fort it can reach
 * this turn in its own country, the least threatened, then the nearest, then the
 * strongest; with no fort in reach, the strongest ground. Undefined if it stays. `room` says whether
 * a square still has room for it (for the other moves planned this turn).
 */
export function defensivePosition(s: StateBlock, t: MapTables, unit: number, at: [number, number], map: ThreatMap,
  room: (x: number, y: number) => boolean = () => true): [number, number] | undefined {
  if (isFort(terrainAt(s, at[0], at[1]))) return undefined;
  const u = readUnit(s, unit);
  const r = reach(s, t, moverOf(s, unit), at[0], at[1], u.op);
  const ownCountry = (x: number, y: number) => countryAt(s, x, y) === u.nation;
  const anyOwn = ownCountry(...at) || (() => {
    for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) if (r.canEnd(x, y) && ownCountry(x, y)) return true;
    return false;
  })();
  const key = (x: number, y: number) => {
    const bonus = terrainBonus(terrainAt(s, x, y));
    return [bonus >= 150 ? 0 : 1, bonus >= 150 ? map.strength(x, y) : -bonus, bonus >= 150 ? Math.max(Math.abs(x - at[0]), Math.abs(y - at[1])) : map.strength(x, y), -bonus];
  };
  let best: { to: [number, number]; key: number[] } = { to: at, key: key(...at) };
  for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) {
    if (!r.canEnd(x, y) || (anyOwn && !ownCountry(x, y)) || !room(x, y)) continue;
    const k = key(x, y);
    if (before(k, best.key)) best = { to: [x, y], key: k };
  }
  if (best.to[0] === at[0] && best.to[1] === at[1]) return undefined;
  // Not worth a move for the same ground and threat (only nearer, which it isn't).
  const here = key(...at);
  if (best.key[0] === here[0] && best.key[1] === here[1]) return undefined;
  return best.to;
}

function before(a: number[], b: number[]): boolean {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! < b[i]!;
  return false;
}

const isFlierType = (type: UnitType) => type === UnitType.Pegasus || type === UnitType.Griffon || type === UnitType.Dragon;
const typeOfEnemy = (s: StateBlock, e: KnownEnemy) => e.type ?? readUnit(s, e.unit!).type;

/** The enemy fliers in `nation`'s country or beside it, now. */
export function fliersBeside(s: StateBlock, t: MapTables, nation: number, enemies: KnownEnemy[]): KnownEnemy[] {
  const ours = (x: number, y: number) => x >= 0 && y >= 0 && x <= t.maxX && y <= t.maxY && countryAt(s, x, y) === nation;
  return enemies.filter((e) => isFlierType(typeOfEnemy(s, e))
    && [-1, 0, 1].some((dy) => [-1, 0, 1].some((dx) => ours(e.x + dx, e.y + dy))));
}

/**
 * The threat on `nation`'s home (strategy `dragonsNear`): the enemy that
 * could attack next turn, but the fliers only those in or beside its country now (dragons
 * reach most of Ansalon in a turn: counting them all, every home would be threatened).
 * `ground`, the ground units' map, if already made.
 */
export function nearThreatMap(s: StateBlock, t: MapTables, nation: number, enemies: KnownEnemy[], viewer: Side,
  ground = threatMap(s, t, enemies.filter((e) => !isFlierType(typeOfEnemy(s, e))), viewer)): ThreatMap {
  const fliers = fliersBeside(s, t, nation, enemies);
  if (!fliers.length) return ground;
  const air = threatMap(s, t, fliers, viewer);
  return {
    attackers: (x, y) => [...ground.attackers(x, y), ...air.attackers(x, y)],
    strength: (x, y) => ground.strength(x, y) + air.strength(x, y),
    zoc: (x, y) => ground.zoc(x, y) || air.zoc(x, y),
  };
}

/**
 * Whether `nation`'s home is under a threat its garrison can't hold: the believed enemy that
 * could attack a place the garrison holds (a square of the country with the viewer's units)
 * next turn outweighs the units standing there, terrain counted. With no garrison at all,
 * its forts (cities, towers, fortresses) count, empty.
 */
export function homeUnderThreat(s: StateBlock, t: MapTables, nation: number, map: ThreatMap, viewer: Side): boolean {
  const defence = new Map<string, number>();
  for (let slot = 0; slot < SLOTS[viewer]; slot++) {
    const unit = s.peek(SL + slot + viewer * 180);
    if (unit === 255) continue;
    const p = UD + (slot + viewer * 180) * 4;
    const x = s.peek(p), y = s.peek(p + 1);
    if (x > t.maxX) continue;
    defence.set(`${x},${y}`, (defence.get(`${x},${y}`) ?? 0) + effectiveStrength(s, unit));
  }
  const places: [number, number][] = [];
  for (const k of defence.keys()) {
    const [x, y] = k.split(',').map(Number) as [number, number];
    if (countryAt(s, x, y) === nation) places.push([x, y]);
  }
  if (!places.length) {
    for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) {
      if (countryAt(s, x, y) === nation && terrainBonus(terrainAt(s, x, y)) >= 150) places.push([x, y]);
    }
  }
  for (const [x, y] of places) {
    const held = (defence.get(`${x},${y}`) ?? 0) * (100 + terrainBonus(terrainAt(s, x, y))) / 100;
    if (map.strength(x, y) > held) return true;
  }
  return false;
}

/**
 * Each nation's capital (modules E and Q's DATA): a nation falls when the enemy holds it
 * (and, for some nations, other places too: docs/rules/turn.md), and its units are then
 * disbanded. So a capital is never left empty.
 */
export const CAPITALS: [number, number][] = [
  [39, 30], [21, 27], [56, 26], [3, 24], [18, 17], [26, 23], [47, 18], [44, 26], [65, 15], [30, 24], [58, 17], [66, 10], [41, 21],
  [46, 6], [13, 19], [25, 12], [23, 34], [39, 24], [48, 38], [27, 20], [25, 43], [24, 38], [34, 17], [28, 16], [41, 27],
];

/**
 * Whether an enemy stands next to the nation's capital: whatever it is,
 * dragons too, the capital is threatened; its intent is clear, and one unit could not hold.
 */
export function capitalBesieged(nation: number, enemies: { x: number; y: number }[]): boolean {
  const c = CAPITALS[nation];
  return !!c && enemies.some((e) => Math.max(Math.abs(e.x - c[0]), Math.abs(e.y - c[1])) === 1);
}

/**
 * The garrison of `nation`'s capital, from `units` (its units on the map): last turn's
 * garrison (`previous`) while it is still there (no shuffling); else the strongest military
 * unit already there; else the strongest that can get there this turn goes. Undefined if none
 * can.
 */
export function capitalGarrison(s: StateBlock, t: MapTables, nation: number, units: { unit: number; at: [number, number] }[], previous?: number)
  : { unit: number; from: [number, number]; to: [number, number] } | undefined {
  const cap = CAPITALS[nation]!;
  const military = units.filter(({ unit }) => { const ty = readUnit(s, unit).type; return ty !== UnitType.Leader && ty !== UnitType.Wizard && ty !== UnitType.Fleet; })
    .sort((a, b) => effectiveStrength(s, b.unit) - effectiveStrength(s, a.unit));
  const inCapital = military.filter(({ at }) => at[0] === cap[0] && at[1] === cap[1]);
  const there = inCapital.find(({ unit }) => unit === previous) ?? inCapital[0];
  if (there) return { unit: there.unit, from: there.at, to: cap };
  const goes = military.find(({ unit, at }) => reach(s, t, moverOf(s, unit), at[0], at[1], readUnit(s, unit).op).canEnd(cap[0], cap[1]));
  return goes && { unit: goes.unit, from: goes.at, to: cap };
}
