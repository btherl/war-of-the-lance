// Mountain harrying: dwarves stationed on the mountains beside a route the
// enemy's armies take (Zhakar's eastern rim over the steppe to Khur, the pass at (42, 24)),
// putting the route in their zone of control and attacking what passes at good odds. Only
// mountain nations' units (ogres, dwarves) can follow them into the mountains. Each turn:
//   1. harrying (harry.ts) from the stations only: an enemy square next to one, attacked by
//      the dwarves that can get onto the stations beside it, if the odds, exposure, escape
//      and attention checks pass (the stations and the havens are where they fall back to);
//   2. the dwarves left go to the stations in order, two a square (the stacking limit in the
//      mountains), where they would be safe enough there by the harry rules' exposure (bold:
//      anywhere); a dwarf with no such station is left to the caller (it digs in). Hit and
//      run: they go back to the havens instead, to recover.

import { type StateBlock, unitArray } from '../engine/state/block';
import { readUnit, type Side } from '../engine/state/units';
import { reach, moverOf } from './reach';
import { type KnownEnemy, threatMap } from './threat-map';
import { exposure } from './base-defence';
import { iconQuality } from './knowledge';
import { Terrain, terrainAt } from '../engine/state/map';
import { terrainBonus } from '../rules/combat/model';
import { effectiveStrength, type Move } from './rotation';
import { DEFAULT_HARRY, hasRoom, type HarryParams, type HarryPlan, isBig, planHarry } from './harry';
import type { Sq } from './front';
import type { MapTablesApi as MapTables } from '../engine/api';
import { placeUnit, removeUnit } from '../engine/foundations';

export interface MountainHarryParams {
  /** Whose infantry harries (Zhakar's dwarves). */
  nations: number[];
  /** The mountain squares they harry from, in order of preference. */
  stations: Sq[];
  /** How many of them (the strongest), once the capital's garrison is chosen. */
  count: number;
  /** Where they fall back to besides the stations (the fort, the tunnels). */
  havens: Sq[];
  /** The harry rules (by default, the strategy's). */
  harry?: HarryParams;
  /**
   * No checks on where they end up: beside Neraka, 30 to 45 enemy units
   * could reach every station next turn, so by the harry rules' worst case (all of them
   * attacking) no station is ever safe; bold, they trust the mountains, and harry with only
   * the odds checked.
   */
  bold?: boolean;
  /**
   * Hit and run: the dwarves wait in the havens, and step out onto a
   * station only to attack a lone unit beside it (not one whose icon shows quality 6 or more:
   * minotaurs, Soth's undead) at `minOdds` or better, if they have no more than `maxFatigue`
   * and at least `minTroops`; the rest, and those tired or weakened, go back to the havens to
   * recover. No standing on the stations. With `maxThreat`, only where the enemy strength
   * that could attack the square they end on, next turn, is at most that multiple of theirs
   * there (with the square's defence, and the dwarves' ×1.2 in the mountains).
   */
  hitAndRun?: { minOdds: number; maxFatigue: number; minTroops: number; maxThreat?: number };
}

export interface MountainHarryInput {
  s: StateBlock;
  t: MapTables;
  viewer: Side;
  /** The dwarves free to harry. */
  units: number[];
  enemies: KnownEnemy[];
  ownBaseOp: (unit: number) => number;
  params: MountainHarryParams;
  rnd: () => number;
  /** Our units already planned onto each square this turn (the stacking limits). */
  planned?: (q: Sq) => { big: number; fliers: number; all: number } | undefined;
  /** Attacks only where the game fights them: tunnels and dwarven forts only from each other or a tunnel entrance (combat-setup.md, Terms: tunnels). */
  tunnelRule?: boolean;
}

export interface MountainHarryPlan {
  harries: HarryPlan[];
  /** The rest, to their stations (a dwarf already on its station is in `stay`). */
  moves: Move[];
  stay: number[];
}

const position = (s: StateBlock, viewer: Side, unit: number): Sq => {
  const p = 0xe7b8 + (s.peek(unitArray(7) + unit) + viewer * 180) * 4;
  return [s.peek(p), s.peek(p + 1)];
};
const near = (a: Sq, b: Sq) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])) <= 1;

export function planMountainHarry(input: MountainHarryInput): MountainHarryPlan {
  const { s, t, viewer, enemies, ownBaseOp, rnd, params } = input;
  const harryParams: HarryParams = { ...(params.harry ?? DEFAULT_HARRY), ...(params.bold ? { safe: false } : {}) };
  const stations = params.stations;
  const hr = params.hitAndRun;
  // 1. Harrying, from the stations only, at what is next to them (hit and run: lone units not
  // too good, by the fresh and strong).
  const lone = (e: KnownEnemy) => enemies.filter((o) => o.x === e.x && o.y === e.y).length === 1 && iconQuality(e.icon) < 6;
  const targets = [...new Map(enemies.filter((e) => stations.some((q) => near(q, [e.x, e.y])) && (!hr || lone(e)))
    .map((e) => [`${e.x},${e.y}`, [e.x, e.y] as Sq])).values()];
  const fit = (u: number) => !hr || (readUnit(s, u).fatigue <= hr.maxFatigue && readUnit(s, u).troops >= hr.minTroops);
  const harries = targets.length
    ? planHarry({ s, t, viewer, units: input.units.filter(fit), enemies, havens: [...stations, ...params.havens], targets, from: stations, ownBaseOp, rnd, tunnelRule: input.tunnelRule,
      params: hr ? { ...harryParams, minOdds: hr.minOdds } : harryParams })
    : [];
  const map = threatMap(s, t, enemies, viewer);
  if (hr?.maxThreat !== undefined) {
    const held = (h: HarryPlan) => [...new Set(h.attackers.map((m) => `${m.to}`))].every((k) => {
      const q = k.split(',').map(Number) as Sq, ter = terrainAt(s, q[0], q[1]);
      const ours = h.attackers.filter((m) => `${m.to}` === k).reduce((a, m) => a + effectiveStrength(s, m.unit), 0)
        * (100 + terrainBonus(ter)) / 100 * (ter === Terrain.Mountain ? 1.2 : 1);
      return map.strength(q[0], q[1]) <= hr.maxThreat! * ours;
    });
    harries.splice(0, harries.length, ...harries.filter(held));
  }
  const busy = new Set(harries.flatMap((h) => h.attackers.map((m) => m.unit)));
  // 2. The rest to their stations, two a square, the strongest first.
  const extra = new Map<string, { big: number; fliers: number; all: number }>();
  const add = (q: Sq, unit: number) => {
    const k = `${q}`, p = extra.get(k) ?? { ...(input.planned?.(q) ?? { big: 0, fliers: 0, all: 0 }) };
    extra.set(k, { big: p.big + (isBig(readUnit(s, unit).type) ? 1 : 0), fliers: p.fliers, all: p.all + 1 });
  };
  for (const h of harries) for (const m of h.attackers) add(m.to, m.unit);
  const moves: Move[] = [], stay: number[] = [];
  const at = new Map<string, number[]>(); // (the dwarves placed on each station so far)
  const safeAt = (group: number[], q: Sq) => {
    const after = s.clone();
    for (const g of group) {
      const slot = after.peek(unitArray(7) + g);
      removeUnit(after, t, viewer, slot);
      placeUnit(after, t, viewer, slot, q[0], q[1]);
    }
    const e = exposure(after, viewer, group, q, map, harryParams, rnd);
    return e.expectedLossShare <= harryParams.maxLossShare && e.destroyedChance <= harryParams.maxDestroyed;
  };
  const rest = input.units.filter((u) => !busy.has(u)).sort((a, b) => effectiveStrength(s, b) - effectiveStrength(s, a));
  for (const u of rest) {
    const from = position(s, viewer, u);
    const r = reach(s, t, moverOf(s, u), from[0], from[1], readUnit(s, u).op);
    for (const q of hr ? params.havens : stations) {
      const here = from[0] === q[0] && from[1] === q[1];
      if (!here && !r.canEnd(q[0], q[1])) continue;
      if (!hasRoom(s, t, viewer, readUnit(s, u).type, q, extra.get(`${q}`) ?? input.planned?.(q), u)) continue;
      // Safe enough there, with those already placed (the harry rules' exposure), unless bold.
      const group = [...(at.get(`${q}`) ?? []), u];
      if (!params.bold && !hr && !safeAt(group, q)) continue;
      at.set(`${q}`, group);
      add(q, u);
      if (here) stay.push(u);
      else moves.push({ unit: u, from, to: q });
      break;
    }
  }
  return { harries, moves, stay };
}
