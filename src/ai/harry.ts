// Safe harrying (docs/whitestone-strategy.md, priority 4 and section 8): attacking enemy
// units near the base (and around Zhakar) at good odds, only where it is safe. For each
// enemy square within reach, the harriers that can move next to it this turn (at most two
// big units a square, three in a city or port; never from a river, stream or bridge,
// which weaken attackers) attack, and the plan stands only if:
//   1. the odds are good: the combat model fights the attack against the believed
//      defenders, and the average odds are at least `minOdds`;
//   2. exposure: where the harriers end up, everything that can reach them next turn
//      wouldn't cost them more than the base's limits;
//   3. a clear escape route: each group could get back to the base next turn, and no
//      enemy other than the target could get into the way to flank or cut it off;
//   4. no serious attention: the enemy that could reach them within two turns isn't much
//      stronger than they are.
// Fliers (`fliers`) skip 2 and 4: they retreat when attacked, and drawing attention is their
// job; the escape route stays as a best effort: a way home next turn, as things stand.
// Among the safe targets it takes the best trade, then looks again with the units left.

import { type StateBlock, unitArray } from '../engine/state/block';
import { TU, UN } from '../engine/state/block';
import { countryAt, Terrain, terrainAt, tileAt } from '../engine/state/map';
import { nationStatus, NationStatus } from '../engine/state/nations';
import { readUnit, type Side, UnitType } from '../engine/state/units';
import { SL } from '../engine/state/block';
import { type Battle, resolve, terrainBonus } from '../rules/combat/model';
import { moverOf, reach } from './reach';
import { canAttackInto, type KnownEnemy, nextTurnOp, type ThreatMap, threatMap } from './threat-map';
import { believedAttacker, DEFAULT_DEFENCE, type DefenceParams, exposure, ownCombatUnit } from './base-defence';
import { effectiveStrength, type Move } from './rotation';
import { lossValue } from './sally';
import { CAPITALS } from './roles';
import type { MapTablesApi as MapTables } from '../engine/api';
import { placeUnit, removeUnit, unitsInSquare } from '../engine/foundations';

export interface HarryParams extends DefenceParams {
  /** The lowest average odds worth an attack (150: where trading starts to favour the attacker). */
  minOdds: number;
  /** The attack orders: 1 LIGHT (a skirmish), 2 HEAVY (the default). */
  attOrder?: number;
  /** false: a hunt, for units that are lost anyway (a doomed defence): no checks on where the harriers end up. */
  safe?: boolean;
  /** Judge the trade in victory points (a dragon 100, cavalry and fliers 2 a trooper…), not troops. */
  byValue?: boolean;
  /** How much the harriers' own losses count against the enemy's (1; less for units lost anyway). */
  ownWeight?: number;
  /** Try the strongest one, two, … of the units that can reach a target, for the best damage per attacker (the rest go elsewhere). */
  split?: boolean;
  /** Judge under LIGHT and HEAVY orders, and take the better. */
  bothOrders?: boolean;
  /** Serious attention: enemy strength within two turns' reach above this multiple of the harriers'. */
  seriousMultiple: number;
  /**
   * Flier harrying: only leaders, wizards and dragons, or a lone army
   * unit under `maxLone` troops; never from a capital; from a square with at least 4 squares
   * a flier could retreat to, and without our other units when there is one.
   */
  fliers?: { maxLone: number };
}

/** First guesses, to be tuned in play (docs/whitestone-strategy.md, section 8). */
export const DEFAULT_HARRY: HarryParams = { ...DEFAULT_DEFENCE, minOdds: 150, seriousMultiple: 2 };

export interface HarryPlan {
  target: [number, number];
  attackers: Move[];
  /** The average odds, and the expected troops lost by the enemy and by the harriers. */
  odds: number;
  enemyLoss: number;
  ownLoss: number;
  /** How the plan ranks: the trade, per attacker when split. */
  score?: number;
  /** The orders it was judged best under (with bothOrders): 1 LIGHT, 2 HEAVY. */
  order?: number;
}

export interface HarryInput {
  s: StateBlock;
  t: MapTables;
  viewer: Side;
  /** The units free to harry. */
  units: number[];
  /** The enemy units the AI believes in (knowledge.ts). */
  enemies: KnownEnemy[];
  /** Where the harriers fall back to: the base's city and tower. */
  havens: [number, number][];
  /** Only these targets (by default, every square with believed enemies). */
  targets?: [number, number][];
  /** The targets have passed the fliers' rule already (the caller judged them, by recon). */
  vetted?: boolean;
  /** Attack only from these squares (mountain-harry.ts: the dwarves' stations). */
  from?: [number, number][];
  /** Attacks only where the game fights them: tunnels and dwarven forts only from each other or a tunnel entrance (combat-setup.md, Terms: tunnels). */
  tunnelRule?: boolean;
  ownBaseOp: (unit: number) => number;
  params?: HarryParams;
  rnd: () => number;
}

const position = (s: StateBlock, viewer: Side, unit: number): [number, number] => {
  const p = 0xe7b8 + (s.peek(unitArray(7) + unit) + viewer * 180) * 4;
  return [s.peek(p), s.peek(p + 1)];
};
/** Units that count against the stacking limit of 2 big units (3 in a city). */
export const isBig = (type: UnitType) => type < UnitType.Fleet || type === UnitType.Draconian;
export const bigLimit = (s: StateBlock, x: number, y: number) => {
  const ter = terrainAt(s, x, y);
  return ter === Terrain.PortCity || ter === Terrain.FortifiedCity ? 3 : 2;
};
/** Pegasi, griffons and dragons: 2 to a square, whatever they are (movement-steps.md, step 7). */
export const isFlier = (type: UnitType) => type === UnitType.Pegasus || type === UnitType.Griffon || type === UnitType.Dragon;

/**
 * Whether one more of our units of `type` may end on `q` (movement-steps.md, step 7, stacking): with
 * it, at most 2 big units (3 in a city), 2 fliers and 10 units, counting those of ours there
 * (but `unit` itself) and `extra`, the arrivals already planned this turn.
 */
export function hasRoom(s: StateBlock, t: MapTables, viewer: Side, type: UnitType, q: [number, number],
  extra: { big?: number; fliers?: number; all?: number } = {}, unit?: number): boolean {
  const here = unitsInSquare(s, t, q[0], q[1]).filter((e) => e.side === viewer).map((e) => s.peek(SL + e.slot + viewer * 180)).filter((u) => u !== unit)
    .map((u) => readUnit(s, u).type);
  if (here.length + (extra.all ?? 0) + 1 > 10) return false;
  if (isBig(type) && here.filter(isBig).length + (extra.big ?? 0) + 1 > bigLimit(s, q[0], q[1])) return false;
  if (isFlier(type) && here.filter(isFlier).length + (extra.fliers ?? 0) + 1 > 2) return false;
  return true;
}

/**
 * The squares around `at` a flier of ours could retreat to: on the map, ground it may stand on
 * (not water), in no neutral country, with no enemy, and room for a big unit; `not` left out.
 */
export function flierRetreats(s: StateBlock, t: MapTables, viewer: Side, at: [number, number], not?: [number, number]): number {
  let n = 0;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const x = at[0] + dx, y = at[1] + dy;
    if ((!dx && !dy) || x < 0 || y < 0 || x > t.maxX || y > t.maxY || (not && x === not[0] && y === not[1])) continue;
    if ([Terrain.Coast, Terrain.Sea, Terrain.Maelstrom].includes(terrainAt(s, x, y))) continue;
    const c = countryAt(s, x, y);
    if (c < 25 && nationStatus(s, c) === NationStatus.Neutral) continue;
    const here = unitsInSquare(s, t, x, y);
    if (here.some((e) => e.side !== viewer)) continue;
    if (here.filter((e) => isBig(readUnit(s, s.peek(SL + e.slot + viewer * 180)).type)).length >= bigLimit(s, x, y)) continue;
    n++;
  }
  return n;
}

/**
 * Serious attention: the believed enemy strength that could reach any of `at` within two
 * turns (twice its OP) is more than `multiple` times the units' own.
 */
export function seriousAttention(input: { s: StateBlock; t: MapTables; viewer: Side; at: [number, number][]; units: number[];
  enemies: KnownEnemy[]; multiple?: number }): boolean {
  const { s, t, viewer, at, units } = input;
  const twoTurns = threatMap(s, t, input.enemies.map((e) => ({ ...e, op: e.op * 2 })), viewer);
  const near = new Set<KnownEnemy>();
  for (const [x, y] of at) for (const e of twoTurns.attackers(x, y)) near.add(e);
  const theirs = [...near].reduce((a, e) => a + e.strength, 0);
  const ours = units.reduce((a, u) => a + effectiveStrength(s, u), 0);
  return theirs > (input.multiple ?? DEFAULT_HARRY.seriousMultiple) * ours;
}

/**
 * A clear escape route (by definition): the slowest of `units` at `at` could get back
 * to one of the `havens` next turn, and no flanking enemy (any but the target's own units)
 * could get into the corridor between, where it could cut them off. The corridor is the
 * squares it could reach on the way that are no farther from the haven than it is now.
 */
/** No flankers at all (a flier's way home is a best effort). */
const NO_FLANKERS: ThreatMap = { attackers: () => [], strength: () => 0, zoc: () => false };

export function clearRoute(s: StateBlock, t: MapTables, units: number[], at: [number, number], havens: [number, number][],
  flankers: ThreatMap, ownBaseOp: (unit: number) => number): boolean {
  const u = units.reduce((a, b) => (ownBaseOp(b) < ownBaseOp(a) ? b : a));
  const r = reach(s, t, moverOf(s, u), at[0], at[1], nextTurnOp(ownBaseOp(u), { favoured: false }));
  const home = havens.filter(([x, y]) => r.canEnd(x, y));
  if (!home.length) return false;
  const dist = (a: [number, number], b: [number, number]) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
  for (const h of home) {
    let clear = true;
    for (let y = 0; y <= t.maxY && clear; y++) for (let x = 0; x <= t.maxX; x++) {
      if (r.opLeft(x, y) < 0 || dist([x, y], h) > dist(at, h)) continue;
      if (flankers.zoc(x, y)) { clear = false; break; }
    }
    if (clear) return true;
  }
  return false;
}

export function planHarry(input: HarryInput): HarryPlan[] {
  const { s, t, viewer, enemies, ownBaseOp, rnd } = input;
  const params = input.params ?? DEFAULT_HARRY;
  const map = threatMap(s, t, enemies, viewer);
  const free = new Set(input.units);
  const plans: HarryPlan[] = [];
  let targets = input.targets ?? [...new Map(enemies.map((e) => [`${e.x},${e.y}`, [e.x, e.y] as [number, number]])).values()];
  // Fliers: only leaders, wizards and dragons, or a lone army unit under maxLone troops.
  if (params.fliers && !input.vetted) {
    const typeOf = (e: KnownEnemy) => e.type ?? (e.unit !== undefined ? readUnit(s, e.unit).type : undefined);
    const fair = (q: [number, number]) => {
      const there = enemies.filter((e) => e.x === q[0] && e.y === q[1]);
      if (there.every((e) => [UnitType.Leader, UnitType.Wizard, UnitType.Dragon].includes(typeOf(e) as UnitType))) return there.length > 0;
      const ty = typeOf(there[0]!);
      return there.length === 1 && [UnitType.Infantry, UnitType.Cavalry, UnitType.Draconian].includes(ty as UnitType) && there[0]!.strength / 3 < params.fliers!.maxLone;
    };
    targets = targets.filter(fair);
  }
  for (;;) {
    let best: HarryPlan | undefined;
    for (const target of targets) {
      if (plans.some((p) => p.target[0] === target[0] && p.target[1] === target[1])) continue;
      const plan = tryTarget(target);
      if (plan && (!best || plan.score! > best.score!)) best = plan;
    }
    if (!best) return plans;
    plans.push(best);
    for (const m of best.attackers) free.delete(m.unit);
  }

  function tryTarget(target: [number, number]): HarryPlan | undefined {
    // Who can get next to it this turn, and where (the least threatened square, then the
    // best for defending), within the stacking limits.
    const room = new Map<string, { big: number; fliers: number; all: number }>();
    let moves: Move[] = [];
    for (const u of free) {
      const from = position(s, viewer, u);
      const r = reach(s, t, moverOf(s, u), from[0], from[1], readUnit(s, u).op);
      let pick: { at: [number, number]; key: [number, number, number] } | undefined;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const x = target[0] + dx, y = target[1] + dy;
        if (!r.canEnd(x, y) || (input.from && !input.from.some((q) => q[0] === x && q[1] === y))) continue;
        const ter = terrainAt(s, x, y);
        if (ter === Terrain.River || ter === Terrain.Stream || ter === Terrain.Bridge) continue;
        if (input.tunnelRule && !canAttackInto(ter, terrainAt(s, target[0], target[1]))) continue;
        if (!hasRoom(s, t, viewer, readUnit(s, u).type, [x, y], room.get(`${x},${y}`), u)) continue;
        // Fliers: never from a capital; with 4 squares to retreat to; alone if they can be.
        if (params.fliers && (CAPITALS.some((c) => c[0] === x && c[1] === y) || flierRetreats(s, t, viewer, [x, y], target) < 4)) continue;
        const crowded = params.fliers && (unitsInSquare(s, t, x, y).some((e) => e.side === viewer && s.peek(SL + e.slot + viewer * 180) !== u)) ? 1 : 0;
        const key: [number, number, number] = [crowded, map.strength(x, y), -terrainBonus(ter)];
        if (!pick || key[0] < pick.key[0] || (key[0] === pick.key[0] && (key[1] < pick.key[1] || (key[1] === pick.key[1] && key[2] < pick.key[2])))) pick = { at: [x, y], key };
      }
      if (!pick) continue;
      const k = `${pick.at[0]},${pick.at[1]}`;
      const ty = readUnit(s, u).type;
      const was = room.get(k) ?? { big: 0, fliers: 0, all: 0 };
      room.set(k, { big: was.big + (isBig(ty) ? 1 : 0), fliers: was.fliers + (isFlier(ty) ? 1 : 0), all: was.all + 1 });
      moves.push({ unit: u, from, to: pick.at });
    }
    if (!moves.length) return undefined;

    // 1. The odds and the trade: for the whole group, or (split) for its strongest one,
    // two, … (the best damage per attacker), under the given orders or (bothOrders) the
    // better of LIGHT and HEAVY.
    const defenders = enemies.filter((e) => e.x === target[0] && e.y === target[1]).map((e) => believedAttacker(s, e));
    const evaluate = (group: Move[], order: number) => {
      const battle: Battle = {
        attacker: viewer, defenders, terrain: terrainAt(s, target[0], target[1]), defOrder: 1, attOrder: order,
        attackers: group.map((m) => ({ ...ownCombatUnit(s, m.unit), terrain: terrainAt(s, m.to[0], m.to[1]), tile: tileAt(s, m.to[0], m.to[1]) })),
        level: s.peek(UN + 22) || 3, turn: s.peek(TU) || 8,
      };
      let odds = 0, enemyLoss = 0, ownLoss = 0;
      for (let i = 0; i < params.battles; i++) {
        const r = resolve(battle, rnd);
        odds += r.odds;
        if (params.byValue) {
          enemyLoss += r.defenders.reduce((a, d, k) => a + lossValue(defenders[k]!.type, d.loss, d.eliminated), 0);
          ownLoss += r.attackers.reduce((a, d, k) => a + lossValue(readUnit(s, group[k]!.unit).type, d.loss, d.eliminated), 0);
        } else {
          enemyLoss += r.defenders.reduce((a, d) => a + d.loss, 0);
          ownLoss += r.attackers.reduce((a, d) => a + d.loss, 0);
        }
      }
      return { odds: odds / params.battles, enemyLoss: enemyLoss / params.battles, ownLoss: (ownLoss / params.battles) * (params.ownWeight ?? 1) };
    };
    const groups = params.split
      ? [...moves].sort((a, b) => effectiveStrength(s, b.unit) - effectiveStrength(s, a.unit)).map((_, k, all) => all.slice(0, k + 1))
      : [moves];
    const orders = params.bothOrders ? [1, 2] : [params.attOrder ?? 2];
    let chosen: { group: Move[]; order: number; odds: number; enemyLoss: number; ownLoss: number; score: number } | undefined;
    for (const group of groups) for (const order of orders) {
      const e = evaluate(group, order);
      if (e.odds < params.minOdds || (params.byValue && e.enemyLoss <= e.ownLoss)) continue;
      const score = (e.enemyLoss - e.ownLoss) / (params.split ? group.length : 1);
      if (!chosen || score > chosen.score) chosen = { group, order, ...e, score };
    }
    if (!chosen) return undefined;
    moves = chosen.group;
    const { odds, enemyLoss, ownLoss } = chosen;
    const order = params.bothOrders ? chosen.order : undefined;
    if (params.safe === false) return { target, attackers: moves, odds, enemyLoss, ownLoss, score: chosen.score, order };

    // 2–4. Where the harriers end up: exposure, escape, serious attention.
    const after = s.clone();
    for (const m of moves) {
      const slot = after.peek(unitArray(7) + m.unit);
      removeUnit(after, t, viewer, slot);
      placeUnit(after, t, viewer, slot, m.to[0], m.to[1]);
    }
    const squares = [...new Map(moves.map((m) => [`${m.to[0]},${m.to[1]}`, m.to])).values()];
    // The flankers: every believed enemy but the target's own units.
    const flankers = threatMap(s, t, enemies.filter((e) => e.x !== target[0] || e.y !== target[1]), viewer);
    for (const sq of squares) {
      const here = moves.filter((m) => m.to[0] === sq[0] && m.to[1] === sq[1]).map((m) => m.unit);
      // (Fliers retreat when attacked, so exposure is no bar for them.)
      if (!params.fliers) {
        const e = exposure(after, viewer, here, sq, map, params, rnd);
        if (e.expectedLossShare > params.maxLossShare || e.destroyedChance > params.maxDestroyed) return undefined;
      }
      // (Fliers: a best effort: a way home next turn as things stand; the
      // enemy may cut it, and leading it off is time won elsewhere.)
      if (!clearRoute(after, t, here, sq, input.havens, params.fliers ? NO_FLANKERS : flankers, ownBaseOp)) return undefined;
    }
    // (Nor serious attention: drawing it is their job. The way home is a best effort.)
    if (!params.fliers && seriousAttention({ s: after, t, viewer, at: squares, units: moves.map((m) => m.unit), enemies, multiple: params.seriousMultiple })) return undefined;
    return { target, attackers: moves, odds, enemyLoss, ownLoss, score: chosen.score, order };
  }
}

/**
 * Withdrawing harriers (a strategic retreat): each group of `units` out beyond the havens
 * goes back when the Highlord turns serious attention on it, or where it stands it would
 * lose more next turn than the base's limits allow. Each unit goes to the least threatened
 * haven it can reach this turn, or else as near a haven as it can get, on the least
 * threatened ground.
 */
export function planWithdrawal(input: Omit<HarryInput, 'targets'>): Move[] {
  const { s, t, viewer, enemies, havens, rnd } = input;
  const params = input.params ?? DEFAULT_HARRY;
  const map = threatMap(s, t, enemies, viewer);
  const isHaven = (x: number, y: number) => havens.some(([hx, hy]) => hx === x && hy === y);
  const groups = new Map<string, { at: [number, number]; units: number[] }>();
  for (const u of input.units) {
    const at = position(s, viewer, u);
    if (isHaven(...at)) continue;
    const g = groups.get(`${at}`) ?? { at, units: [] };
    g.units.push(u);
    groups.set(`${at}`, g);
  }
  const moves: Move[] = [];
  for (const { at, units } of groups.values()) {
    const e = exposure(s, viewer, units, at, map, params, rnd);
    const danger = e.expectedLossShare > params.maxLossShare || e.destroyedChance > params.maxDestroyed
      || seriousAttention({ s, t, viewer, at: [at], units, enemies, multiple: params.seriousMultiple });
    if (!danger) continue;
    for (const u of units) {
      const r = reach(s, t, moverOf(s, u), at[0], at[1], readUnit(s, u).op);
      let best: { to: [number, number]; key: number[] } | undefined;
      for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) {
        if (!r.canEnd(x, y)) continue;
        const nearest = Math.min(...havens.map(([hx, hy]) => Math.max(Math.abs(hx - x), Math.abs(hy - y))));
        const key = [nearest, map.strength(x, y)];
        if (!best || key[0]! < best.key[0]! || (key[0] === best.key[0] && key[1]! < best.key[1]!)) best = { to: [x, y], key };
      }
      if (best && (best.to[0] !== at[0] || best.to[1] !== at[1])) moves.push({ unit: u, from: at, to: best.to });
    }
  }
  return moves;
}
