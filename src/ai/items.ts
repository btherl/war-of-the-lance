// Items for defence (docs/items.md). An item held by an eliminated unit is
// lost, so items go only to eligible holders, decided where every unit ends the turn (after
// the turn's movement and rotation):
// - a big unit (infantry, cavalry, Draconians), the biggest of its stack, 100 troops or more;
// - on a fortified square (a city, tower, fortress or dwarven fort: no retreat on STAND);
// - not to be surrounded (module F: every neighbouring square in the attackers' zones of
//   control, none of ours): one of our units next door, or a neighbour the enemy can't reach;
// - its stack not destroyed outright, nor the holder eliminated, in the battle the enemy
//   could bring next turn (the combat model at the top roll; the attackers' troops as recon
//   shows them, at the quality their icons show; no event);
// - not of a doomed nation, nor of one whose capital could fall next turn (conquest needs the
//   capital held, and disbands every unit of the nation, item and all: its capital's stack
//   must come through the worst battle too), and not shipped this turn.
// Who should have them: a lance where the most dragons could attack; an orb where dragons
// could attack and the stack has no dragons of its own (an orb may turn ours too), the most
// first; the gnome and the medallion where the biggest attack could come. One item a holder
// (a unit holds one), so items flow on to the next most threatened place.

import type { StateBlock } from '../engine/state/block';
import { readUnit, type Side, UnitType } from '../engine/state/units';
import { terrainAt } from '../engine/state/map';
import { type CombatUnit, resolve, Terrain } from '../rules/combat/model';
import { believedAttacker, ownCombatUnit } from './base-defence';
import { iconQuality } from './knowledge';
import { type KnownEnemy, threatMap } from './threat-map';
import type { Sq } from './front';
import type { MapTablesApi as MapTables } from '../engine/api';

export type ItemKind = 'lance' | 'orb' | 'gnome' | 'medallion';

/** The transferable item in an item code (movement.md), if any. */
export function itemKind(code: number): ItemKind | undefined {
  if (code === 1 || code === 5 || code === 11) return 'gnome';
  if (code === 2 || code === 6 || code === 12) return 'orb';
  if (code === 3 || code === 7 || code === 13) return 'medallion';
  if (code >= 8 && code <= 10) return 'lance';
  return undefined;
}
/** The permanent part of an item code: 4 the banner, 14 the armour, else 0. */
const permanent = (code: number) => (code >= 4 && code <= 8 ? 4 : code >= 10 && code <= 14 ? 14 : 0);
/** The squares where a defender on STAND never retreats on its own, and whose terrain is a fort. */
const FORTS = [Terrain.PortCity, Terrain.FortifiedCity, Terrain.Tower, Terrain.Fortress, Terrain.DwarvenFort];
const SOLANTHUS = 19, CLERIST_KNIGHTS = 25;
const isBigType = (type: UnitType) => type === UnitType.Infantry || type === UnitType.Cavalry || type === UnitType.Draconian;
/** Which items go first (the order below). */
const ORDER: ItemKind[] = ['lance', 'orb', 'gnome', 'medallion'];

export interface Holder {
  unit: number;
  at: Sq;
  /** Dragons that could attack the square next turn (believed). */
  dragons: number;
  /** The strength that could attack it next turn (the threat map). */
  threat: number;
  /** Whether the stack has dragons of its own (an orb may turn them away). */
  ownDragons: boolean;
}

export interface HolderInput {
  s: StateBlock;
  t: MapTables;
  viewer: Side;
  /** Where each of our units ends the turn (fleets where they are). */
  finals: { unit: number; at: Sq }[];
  enemies: KnownEnemy[];
  /** RECON's estimate of a square's troops (knowledge.ts `reconTroops`). */
  recon: (x: number, y: number) => number | undefined;
  /** A doomed nation (its units never hold an item). */
  doomed: (nation: number) => boolean;
  /** A nation's capital (CAPITALS). */
  capital: (nation: number) => Sq | undefined;
  /** Units shipped this turn. */
  shipped: Set<number>;
  /** The level of play (UN+22) and the turn, for the battle. */
  level: number;
  turn: number;
  /** The roll the battle is fought at (default the top roll). */
  roll?: number;
}

/** Our eligible holders, one a stack, with what could attack each next turn. */
export function eligibleHolders(input: HolderInput): Holder[] {
  return survey(input).holders;
}

/** Where an item is now: what could attack its holder's square, and whether the holder is at risk of elimination next turn. */
export interface Spot extends Holder {
  /** Its stack could be destroyed outright, or it eliminated, in the worst battle next turn; or it is shipped, of a doomed nation, or its nation's capital could fall. */
  atRisk: boolean;
}

/** The spots of the units holding items (`holding`), from where they end the turn. */
export function itemSpots(input: HolderInput, holding: number[]): Map<number, Spot> {
  return survey(input, holding).spots;
}

function survey(input: HolderInput, holding: number[] = []): { holders: Holder[]; spots: Map<number, Spot> } {
  const { s, t, viewer } = input;
  const map = threatMap(s, t, input.enemies, viewer);
  const stacks = new Map<string, { at: Sq; units: number[] }>();
  for (const f of input.finals) {
    const k = `${f.at}`;
    if (!stacks.has(k)) stacks.set(k, { at: f.at, units: [] });
    stacks.get(k)!.units.push(f.unit);
  }
  const occupied = (q: Sq) => stacks.has(`${q}`);
  /** Whether the nation's capital is ours to the end of next turn (the Clerist Tower's knights go with Solanthus). */
  const capitalHolds = (nation: number) => {
    const q = input.capital(nation === CLERIST_KNIGHTS ? SOLANTHUS : nation);
    if (!q) return true;
    const attackers = map.attackers(q[0], q[1]);
    if (!attackers.length) return true;
    const stack = stacks.get(`${q}`);
    return !!stack && battle(input, q, stack.units, attackers).destroyed === false;
  };
  /** Whether a stack on `q` could be surrounded next turn: no unit of ours next door, and every neighbour in reach of an enemy's zone of control. */
  const surroundable = (q: Sq) => {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const x = q[0] + dx, y = q[1] + dy;
      if (x < 0 || y < 0 || x > t.maxX || y > t.maxY) continue;
      if (occupied([x, y]) || !map.zoc(x, y)) return false;
    }
    return true;
  };
  const dragonsAt = (attackers: KnownEnemy[]) => attackers.filter((e) => (e.type ?? readUnit(s, e.unit!).type) === UnitType.Dragon)
    .reduce((a, e) => a + Math.max(1, Math.round(e.strength / 200)), 0);
  const spots = new Map<number, Spot>();
  for (const unit of holding) {
    const at = input.finals.find((f) => f.unit === unit)?.at;
    if (!at) continue;
    const units = stacks.get(`${at}`)!.units;
    const attackers = map.attackers(at[0], at[1]);
    const nation = readUnit(s, unit).nation;
    let atRisk = input.doomed(nation) || input.shipped.has(unit) || !capitalHolds(nation);
    if (!atRisk && attackers.length) {
      // (Surrounded, at its worst: module F's 35%, + 15 for a city, + 30 for a tower or fort.)
      const tr = terrainAt(s, at[0], at[1]);
      const fortClass = tr === Terrain.PortCity || tr === Terrain.FortifiedCity ? 1 : tr === Terrain.Tower || tr === Terrain.DwarvenFort || tr === Terrain.Fortress ? 2 : 0;
      const r = battle(input, at, units, attackers, surroundable(at) ? 35 + 15 * fortClass : 100);
      atRisk = r.destroyed || r.eliminated(unit);
    }
    spots.set(unit, { unit, at, dragons: dragonsAt(attackers), threat: map.strength(at[0], at[1]),
      ownDragons: units.some((u) => readUnit(s, u).type === UnitType.Dragon), atRisk });
  }
  const out: Holder[] = [];
  for (const { at, units } of stacks.values()) {
    if (!FORTS.includes(terrainAt(s, at[0], at[1]))) continue;
    const big = units.filter((u) => isBigType(readUnit(s, u).type))
      .sort((a, b) => readUnit(s, b).troops - readUnit(s, a).troops || readUnit(s, b).quality - readUnit(s, a).quality);
    const holder = big[0];
    if (holder === undefined || readUnit(s, holder).troops < 100) continue;
    const nation = readUnit(s, holder).nation;
    if (input.doomed(nation) || input.shipped.has(holder) || surroundable(at) || !capitalHolds(nation)) continue;
    const attackers = map.attackers(at[0], at[1]);
    const dragons = dragonsAt(attackers);
    if (attackers.length) {
      const r = battle(input, at, units, attackers);
      if (r.destroyed || r.eliminated(holder)) continue;
    }
    const defenders = units.filter((u) => readUnit(s, u).type !== UnitType.Fleet);
    out.push({ unit: holder, at, dragons, threat: map.strength(at[0], at[1]), ownDragons: defenders.some((u) => readUnit(s, u).type === UnitType.Dragon) });
  }
  return { holders: out, spots };
}

/** The battle `attackers` could bring the stack on `at` (at the top roll, unless `input.roll` says otherwise): whether it is destroyed outright, and which of its units are lost. */
function battle(input: HolderInput, at: Sq, units: number[], attackers: KnownEnemy[], surround = 100): { destroyed: boolean; eliminated: (unit: number) => boolean } {
  const { s } = input;
  const defenders = units.filter((u) => readUnit(s, u).type !== UnitType.Fleet);
  const own = defenders.map((u) => ({ ...ownCombatUnit(s, u), item: permanent(readUnit(s, u).item) }));
  // The attackers: dragons as believed; the rest of each square with the
  // troops recon shows when looked at, at the quality their icons show (iconQuality: a
  // stack's, the mean of the units seen going in). No event: one that helps the attacker is
  // bad luck.
  const squares = new Map<string, KnownEnemy[]>();
  for (const e of attackers) squares.set(`${e.x},${e.y}`, [...(squares.get(`${e.x},${e.y}`) ?? []), e]);
  const theirs: CombatUnit[] = [];
  for (const es of squares.values()) {
    const isDragon = (e: KnownEnemy) => (e.type ?? readUnit(s, e.unit!).type) === UnitType.Dragon;
    for (const e of es.filter(isDragon)) theirs.push(believedAttacker(s, e));
    const seen = input.recon(es[0]!.x, es[0]!.y);
    const rest = es.filter((e) => !isDragon(e));
    const known = rest.filter((e) => e.icon !== undefined);
    const quality = known.length ? Math.round(known.reduce((a, e) => a + iconQuality(e.icon), 0) / known.length) : 3;
    if (seen !== undefined && rest.length) theirs.push({ type: UnitType.Infantry, troops: Math.max(1, seen), quality });
    else for (const e of rest) theirs.push({ ...believedAttacker(s, e), quality: iconQuality(e.icon) });
  }
  const r = resolve({ attacker: (1 - input.viewer) as Side, attackers: theirs, defenders: own, terrain: terrainAt(s, at[0], at[1]),
    defOrder: 1, attOrder: 2, attDragons: 1, level: input.level, turn: input.turn, surround }, () => input.roll ?? 255 / 256);
  return { destroyed: r.destroyed, eliminated: (unit) => !!r.defenders[defenders.indexOf(unit)]?.eliminated };
}

export interface Transfer {
  from: number;
  fromAt: Sq;
  to: number;
  toAt: Sq;
}

/**
 * Where each of our items should be: in this order (lances, orbs, gnomes, medallions),
 * each takes the best place still free for it; with none, it stays if its holder is
 * eligible, else goes to any eligible holder still free (the most threatened first). Its
 * holder is kept on a tie. Returns the transfers, those that free a holder first.
 */
export function allocateItems(s: StateBlock, items: { unit: number; at: Sq }[], holders: Holder[], spots?: Map<number, Spot>): Transfer[] {
  const kindOf = (u: number) => itemKind(readUnit(s, u).item)!;
  const want = (kind: ItemKind, h: Holder): number | undefined => {
    if (kind === 'lance') return h.dragons > 0 ? h.dragons * 1e6 + h.threat : undefined;
    if (kind === 'orb') return h.dragons > 0 && !h.ownDragons ? h.dragons * 1e6 + h.threat : undefined;
    return h.threat > 0 ? h.threat : undefined;
  };
  const taken = new Set<number>();
  const target = new Map<number, Holder>();
  const sorted = [...items].sort((a, b) => ORDER.indexOf(kindOf(a.unit)) - ORDER.indexOf(kindOf(b.unit)));
  for (const item of sorted) {
    const kind = kindOf(item.unit);
    const free = holders.filter((h) => !taken.has(h.unit));
    const current = free.find((h) => h.unit === item.unit);
    // With `spots` (the keep rule, v27-keep): an item on a holder that isn't eligible but isn't
    // at risk either moves only to a place that wants it at least as much as its own.
    const spot = current ? undefined : spots?.get(item.unit);
    const keep = spot && !spot.atRisk ? want(kind, spot) ?? 0 : undefined;
    const ranked = free.map((h) => ({ h, v: want(kind, h) })).filter((x): x is { h: Holder; v: number } => x.v !== undefined && (keep === undefined || x.v >= keep))
      .sort((a, b) => b.v - a.v || (a.h.unit === item.unit ? -1 : b.h.unit === item.unit ? 1 : 0));
    const best = ranked[0]?.h ?? current ?? (keep === undefined ? [...free].sort((a, b) => b.threat - a.threat)[0] : undefined);
    if (!best) continue;
    taken.add(best.unit);
    target.set(item.unit, best);
  }
  // The transfers, ordered so that a holder is emptied before it is given one; a cycle (two
  // holders swapping) is left as it is.
  const pending = sorted.filter((i) => target.get(i.unit) && target.get(i.unit)!.unit !== i.unit)
    .map((i) => ({ from: i.unit, fromAt: i.at, to: target.get(i.unit)!.unit, toAt: target.get(i.unit)!.at }));
  const out: Transfer[] = [];
  const holding = new Set(items.map((i) => i.unit));
  for (let progress = true; progress && pending.length;) {
    progress = false;
    for (let i = 0; i < pending.length; i++) {
      const p = pending[i]!;
      if (holding.has(p.to)) continue;
      out.push(p);
      holding.delete(p.from);
      holding.add(p.to);
      pending.splice(i--, 1);
      progress = true;
    }
  }
  return out;
}

