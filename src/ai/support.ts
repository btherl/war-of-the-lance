// Supporting threatened capitals. A nation falls when the enemy takes
// its capital, and its units are disbanded with it: so a strategically important capital
// (Palanthus, Vingaard, Solanthus, Kaolyn, Lemish; Throtyl when it's ours and defensible;
// Caergoth and the western nations when threatened) gets reinforced when the enemy that
// could attack it next turn outweighs the units holding it, terrain counted. Not when even
// the reinforcements couldn't hold it: no feeding a lost cause. Zhakar, the southern
// continent and the remote north and east aren't supported (they're off the list).

import type { StateBlock } from '../engine/state/block';
import { SL } from '../engine/state/block';
import { nationStatus, NationStatus } from '../engine/state/nations';
import { terrainAt } from '../engine/state/map';
import { readUnit, type Side, UnitType } from '../engine/state/units';
import { terrainBonus } from '../rules/combat/model';
import { moverOf, reach } from './reach';
import { bigLimit, isBig, isFlier } from './harry';
import { effectiveStrength, type Move } from './rotation';
import { CAPITALS } from './roles';
import type { KnownEnemy, ThreatMap } from './threat-map';
import { movePrice, priceInStrength } from './fatigue';
import type { MapTablesApi as MapTables } from '../engine/api';
import { removeUnit, unitsInSquare } from '../engine/foundations';

export interface SupportInput {
  s: StateBlock;
  t: MapTables;
  viewer: Side;
  /** The nations whose capitals are supported, most important first. */
  nations: number[];
  /** The units free to go. */
  units: { unit: number; at: [number, number] }[];
  map: ThreatMap;
  /** Supported only if, with every unit that can get there, the defence is at least this times the threat. */
  ratio: number;
  /**
   * Highly mobile threats apart: the known enemies, for the dragons. The
   * land threat is then the armies alone; a dragon in reach puts a capital on alert, and one
   * next to it means an attack. (Fleets are the navy's: they threaten too many places.)
   */
  mobile?: { enemies: KnownEnemy[] };
  /**
   * A nation's own units that will hold its capital this turn, wherever they are now (the
   * frontier nations, strategy `frontier`): counted as its defence in place of its units
   * there now, and a stronger supporter may take the place of the weakest of them.
   */
  holders?: (nation: number) => number[] | undefined;
  /**
   * Filled with the holders' nations whose capitals can't be held: even
   * with every unit that could get there, the defence falls short of all that could attack it,
   * dragons too, by `giveUp`. Those get no support at all, and those there leave.
   */
  lost?: Set<number>;
  /**
   * Whether to give a capital up, from the best defence over the threat this turn (by default,
   * below `ratio`).
   */
  giveUp?: (nation: number, ratio: number) => boolean;
  /** A capital given up still gets ground support; only dragons and wizards are kept away. */
  giveUpFliersOnly?: boolean;
}

/** How a capital is supported: against armies, on alert (dragons in reach), against an attack (a dragon next to it). */
export type SupportResponse = 'land' | 'alert' | 'attack';
export type SupportMove = Move & { response: SupportResponse };

/** Never support: commanders, fleets, and the weak fliers (transport and harrying only). */
const NEVER = [UnitType.Leader, UnitType.Wizard, UnitType.Fleet, UnitType.Griffon, UnitType.Pegasus];

const nextTo = (e: { x: number; y: number }, c: [number, number]) => Math.max(Math.abs(e.x - c[0]), Math.abs(e.y - c[1])) === 1;

/**
 * Whether the threat that brought a supporter to a capital lasts (it stays while it does): an
 * attack while an enemy dragon is next to it; an alert while one is in reach (or next to it);
 * the land threat while enemy armies could attack it.
 */
export function capitalThreatened(map: ThreatMap, enemies: KnownEnemy[], capital: [number, number], response: SupportResponse): boolean {
  const adjacent = enemies.some((e) => e.type === UnitType.Dragon && nextTo(e, capital));
  const attackers = map.attackers(capital[0], capital[1]);
  if (response === 'attack') return adjacent;
  if (response === 'alert') return adjacent || attackers.some((e) => e.type === UnitType.Dragon);
  return attackers.some((e) => e.type !== UnitType.Dragon && e.type !== UnitType.Fleet && e.strength > 0);
}

/**
 * The moves that reinforce the threatened capitals: for each nation on the list (allied
 * to the viewer), while the threat to its capital outweighs its defence (the units there,
 * times the terrain's bonus), the strongest units that can get there this turn (counting
 * the fatigue of the move), within the stacking limits. With `mobile`: against an attack,
 * two dragons and a wizard first, and no lost cause given up; on alert, the capital filled
 * to three big units with ground units, no more.
 */
export function supportCapitals(input: SupportInput): SupportMove[] {
  const { s, t, viewer, map } = input;
  const moves: SupportMove[] = [];
  const used = new Set<number>();
  for (const nation of input.nations) {
    if (nationStatus(s, nation) !== (viewer === 1 ? NationStatus.AlliedWhitestone : NationStatus.AlliedHighlord)) continue;
    const cap = CAPITALS[nation]!;
    const attackers = map.attackers(cap[0], cap[1]);
    const attack = !!input.mobile?.enemies.some((e) => e.type === UnitType.Dragon && nextTo(e, cap));
    const alert = !!input.mobile && !attack && attackers.some((e) => e.type === UnitType.Dragon);
    const threat = input.mobile && !attack ? attackers.filter((e) => e.type !== UnitType.Dragon).reduce((a, e) => a + e.strength, 0) : map.strength(cap[0], cap[1]);
    if (threat <= 0 && !alert) continue;
    const bonus = (100 + terrainBonus(terrainAt(s, cap[0], cap[1]))) / 100;
    const limit = bigLimit(s, cap[0], cap[1]);
    const holders = input.holders?.(nation);
    let there = unitsInSquare(s, t, cap[0], cap[1]).filter((e) => e.side === viewer).map((e) => s.peek(SL + e.slot + viewer * 180));
    // (The holders: in place of the nation's own units there now, its strongest that fit; the
    // free units there are candidates like any other.)
    const swappable: number[] = [];
    const free = new Set(input.units.map((u) => u.unit));
    if (holders) {
      there = there.filter((u) => !holders.includes(u) && readUnit(s, u).nation !== nation && !(input.lost && free.has(u)));
      let room = limit - there.filter((u) => isBig(readUnit(s, u).type)).length;
      for (const u of [...holders].sort((a, b) => effectiveStrength(s, b) - effectiveStrength(s, a))) {
        if (isBig(readUnit(s, u).type) && room-- <= 0) continue;
        there.push(u);
        if (isBig(readUnit(s, u).type)) swappable.unshift(u); // (the weakest first)
      }
    }
    let defence = there.reduce((a, u) => a + effectiveStrength(s, u), 0) * bonus;
    let big = there.filter((u) => isBig(readUnit(s, u).type)).length;
    let fliers = there.filter((u) => isFlier(readUnit(s, u).type)).length;
    // (Module D's stacking: the big units' limit, 2 fliers a square; a holder gives way to a stronger supporter.)
    const swap = (c: { arrives: number }) => swappable.length > 0 && effectiveStrength(s, swappable[0]!) < c.arrives;
    const fits = (c: { big: boolean; flier: boolean; arrives: number }) => (!c.big || big < limit || swap(c)) && (!c.flier || fliers < 2);
    // Who can get there, by their strength on arriving (with holders, as if those in the
    // capital had made room: they move first).
    let view = s;
    if (holders) {
      view = s.clone();
      for (const e of unitsInSquare(s, t, cap[0], cap[1])) if (e.side === viewer && holders.includes(s.peek(SL + e.slot + viewer * 180))) removeUnit(view, t, viewer, e.slot);
    }
    const arrivals = (ok: (type: UnitType) => boolean) => input.units.filter(({ unit }) => !used.has(unit) && ok(readUnit(s, unit).type))
      .map(({ unit, at }) => {
        const r = reach(view, t, moverOf(s, unit), at[0], at[1], readUnit(s, unit).op);
        if (!r.canEnd(cap[0], cap[1])) return undefined;
        const strength = effectiveStrength(s, unit);
        const price = movePrice(s, t, unit, at, cap, r.path(cap[0], cap[1])?.length ?? 0, readUnit(s, unit).op - r.opLeft(cap[0], cap[1]), true);
        return { unit, at, arrives: strength - priceInStrength(strength, price), big: isBig(readUnit(s, unit).type), flier: isFlier(readUnit(s, unit).type) };
      })
      .filter((c): c is NonNullable<typeof c> => !!c)
      .sort((a, b) => b.arrives - a.arrives);
    let fliersAway = false; // (given up, but for the ground units)
    if (holders && input.lost) {
      // Holdable at all, with the strongest that could be there (big units within the
      // stacking limit, 2 fliers), against all that could attack it?
      const cands = arrivals((type) => !NEVER.includes(type));
      const fixed = there.filter((u) => !swappable.includes(u));
      const bigs = [...swappable.map((u) => effectiveStrength(s, u)), ...cands.filter((c) => c.big).map((c) => c.arrives)].sort((a, b) => b - a)
        .slice(0, limit - fixed.filter((u) => isBig(readUnit(s, u).type)).length);
      const flying = cands.filter((c) => c.flier).map((c) => c.arrives).slice(0, Math.max(0, 2 - fixed.filter((u) => isFlier(readUnit(s, u).type)).length));
      const best = (fixed.reduce((a, u) => a + effectiveStrength(s, u), 0) + [...bigs, ...flying].reduce((a, x) => a + x, 0)) * bonus;
      const ratio = best / Math.max(1, map.strength(cap[0], cap[1]));
      if (input.giveUp ? input.giveUp(nation, ratio) : ratio < input.ratio) {
        input.lost.add(nation);
        if (!input.giveUpFliersOnly) continue;
        fliersAway = true;
      }
    }
    const send = (c: { unit: number; at: [number, number]; arrives: number; big: boolean; flier: boolean }, response: SupportResponse) => {
      moves.push({ unit: c.unit, from: c.at, to: cap, response });
      used.add(c.unit);
      if (c.big && big >= limit) defence -= effectiveStrength(s, swappable.shift()!) * bonus;
      else if (c.big) big++;
      if (c.flier) fliers++;
      defence += c.arrives * bonus;
    };
    if (attack) {
      // An attack: our strongest response. Two dragons and a wizard, then ground units.
      for (const c of fliersAway ? [] : arrivals((type) => type === UnitType.Dragon).slice(0, 2)) if (fits(c)) send(c, 'attack');
      const wizard = fliersAway ? undefined : arrivals((type) => type === UnitType.Wizard)[0];
      if (wizard) send(wizard, 'attack');
      for (const c of arrivals((type) => !NEVER.includes(type) && type !== UnitType.Dragon)) {
        if (defence >= threat) break;
        if (!fits(c)) continue;
        send(c, 'attack');
      }
      continue;
    }
    // Against armies (with `mobile`, dragons left out of both threat and support).
    const ground = (type: UnitType) => !NEVER.includes(type) && !(input.mobile && type === UnitType.Dragon);
    if (threat > 0 && defence < threat) {
      const can = arrivals(ground);
      // Holdable at all? (with all of them, within the stacking limit)
      let room = limit - big;
      let best = can.filter((c) => !c.big || room-- > 0).reduce((a, c) => a + c.arrives, 0) * bonus;
      if (swappable.length) {
        // (Or with the holders' places taken by stronger supporters: the strongest that fit.)
        const held = swappable.map((u) => effectiveStrength(s, u));
        const places = limit - big + held.length;
        const strongest = [...held, ...can.filter((c) => c.big).map((c) => c.arrives)].sort((a, b) => b - a).slice(0, places);
        best = (strongest.reduce((a, x) => a + x, 0) - held.reduce((a, x) => a + x, 0) + can.filter((c) => !c.big).reduce((a, c) => a + c.arrives, 0)) * bonus;
      }
      if (defence + best >= input.ratio * threat) {
        for (const c of can) {
          if (defence >= threat) break;
          if (!fits(c)) continue;
          send(c, 'land');
        }
      }
    }
    // On alert: filled to three big units (or the stacking limit), and no more.
    if (alert) for (const c of arrivals(ground)) {
      if (big >= Math.min(3, limit)) break;
      if (c.big) send(c, 'alert');
    }
  }
  return moves;
}
