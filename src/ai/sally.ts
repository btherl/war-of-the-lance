// Sallies (docs/whitestone-strategy.md, tactics): a strong point's units attack
// an enemy square next to it from where they stand. An attacker never moves, whether or
// not it retreats, and one in a fortified square never advances (combat.md, "After the
// battle"), so a sally stays in its fort and costs only the battle's losses and fatigue
// (+4 for every unit in a battle).
//
// Judged with the combat model, the battle played many times under LIGHT and under HEAVY
// orders, the defenders standing (the AI doesn't count on the computer Highlord's orders):
// worth it at good odds, when the enemy loses clearly more than the garrison (in victory
// points: a dragon or leader 100, a wizard 200, cavalry and fliers 2 a trooper, ships 5),
// the garrison loses little, and a fort that holds now still holds afterwards.

import { StateBlock, TU, UN } from '../engine/state/block';
import { terrainAt, tileAt } from '../engine/state/map';
import { readUnit, type Side, UnitType } from '../engine/state/units';
import { SL } from '../engine/state/block';
import { type Battle, resolve, terrainBonus } from '../rules/combat/model';
import { believedAttacker, ownCombatUnit } from './base-defence';
import { effectiveStrength, type Move } from './rotation';
import { canAttackInto, type KnownEnemy, type ThreatMap } from './threat-map';
import type { MapTablesApi as MapTables } from '../engine/api';
import { unitsInSquare } from '../engine/foundations';

export interface SallyParams {
  /** The lowest average odds (as the combat model gives them, as for harrying). */
  minOdds: number;
  /** The enemy's loss at least this times the garrison's, in victory points. */
  minTrade: number;
  /** The garrison loses at most this share of its troops. */
  maxLossShare: number;
  /** The enemy loses at least this many victory points (a bloodless sally isn't worth its fatigue). */
  minGain: number;
  battles: number;
}

export const DEFAULT_SALLY: SallyParams = { minOdds: 150, minTrade: 1.5, maxLossShare: 0.2, minGain: 10, battles: 300 };

export interface SallyPlan {
  target: [number, number];
  /** The units attacking, each staying where it is (from = to = its strong point). */
  attackers: Move[];
  /** 1 LIGHT, 2 HEAVY. */
  order: number;
  odds: number;
  /** Expected losses, in victory points. */
  enemyLoss: number;
  ownLoss: number;
}

export interface SallyInput {
  s: StateBlock;
  t: MapTables;
  viewer: Side;
  /** Attacks only where the game fights them: tunnels and dwarven forts only from each other or a tunnel entrance (combat-setup.md, Terms: tunnels). */
  tunnelRule?: boolean;
  /** The strong points whose units may sally. */
  points: [number, number][];
  enemies: KnownEnemy[];
  map: ThreatMap;
  rnd: () => number;
  params?: SallyParams;
}

const POINTS: Partial<Record<UnitType, number>> = {
  [UnitType.Cavalry]: 2, [UnitType.Pegasus]: 2, [UnitType.Griffon]: 2, [UnitType.Fleet]: 5, [UnitType.Dragon]: 100,
};
const WHOLE: Partial<Record<UnitType, number>> = { [UnitType.Leader]: 100, [UnitType.Wizard]: 200, [UnitType.Citadel]: 200 };

/** A unit's loss in victory points (leaders, wizards and citadels count only when lost). */
export const lossValue = (type: UnitType, loss: number, eliminated: boolean) =>
  WHOLE[type] !== undefined ? (eliminated ? WHOLE[type]! : 0) : loss * (POINTS[type] ?? 1);

/** The best sally from each strong point, if any is worth it. */
export function planSally(input: SallyInput): SallyPlan[] {
  const { s, t, viewer, enemies, map, rnd } = input;
  const p = input.params ?? DEFAULT_SALLY;
  const plans: SallyPlan[] = [];
  const targeted = new Set<string>();
  for (const sq of input.points) {
    const units = unitsInSquare(s, t, sq[0], sq[1]).filter((e) => e.side === viewer).map((e) => s.peek(SL + e.slot + viewer * 180))
      .filter((u) => readUnit(s, u).type !== UnitType.Fleet);
    if (!units.length) continue;
    const troops = units.reduce((a, u) => a + readUnit(s, u).troops, 0);
    const bonus = (100 + terrainBonus(terrainAt(s, sq[0], sq[1]))) / 100;
    const defence = units.reduce((a, u) => a + effectiveStrength(s, u), 0) * bonus;
    const threat = map.strength(sq[0], sq[1]);
    const targets = [...new Map(enemies.filter((e) => Math.max(Math.abs(e.x - sq[0]), Math.abs(e.y - sq[1])) === 1)
      .filter((e) => !input.tunnelRule || canAttackInto(terrainAt(s, sq[0], sq[1]), terrainAt(s, e.x, e.y)))
      .map((e) => [`${e.x},${e.y}`, [e.x, e.y] as [number, number]])).values()];
    let best: SallyPlan | undefined;
    for (const target of targets) {
      if (targeted.has(`${target}`)) continue;
      const there = enemies.filter((e) => e.x === target[0] && e.y === target[1]);
      const defenders = there.map((e) => believedAttacker(s, e));
      const enemyTroops = defenders.reduce((a, d) => a + d.troops, 0);
      const targetStrength = there.reduce((a, e) => a + e.strength, 0);
      for (const order of [1, 2]) {
        const battle: Battle = {
          attacker: viewer, defenders, terrain: terrainAt(s, target[0], target[1]), defOrder: 1, attOrder: order,
          attackers: units.map((u) => ({ ...ownCombatUnit(s, u), terrain: terrainAt(s, sq[0], sq[1]), tile: tileAt(s, sq[0], sq[1]) })),
          level: s.peek(UN + 22) || 3, turn: s.peek(TU) || 8,
        };
        let odds = 0, enemyLoss = 0, ownLoss = 0, ownTroopLoss = 0, enemyTroopLoss = 0;
        for (let i = 0; i < p.battles; i++) {
          const r = resolve(battle, rnd);
          odds += r.odds;
          r.defenders.forEach((d, k) => { enemyLoss += lossValue(defenders[k]!.type, d.loss, d.eliminated); enemyTroopLoss += d.loss; });
          r.attackers.forEach((a, k) => { ownLoss += lossValue(readUnit(s, units[k]!).type, a.loss, a.eliminated); ownTroopLoss += a.loss; });
        }
        odds /= p.battles; enemyLoss /= p.battles; ownLoss /= p.battles; ownTroopLoss /= p.battles; enemyTroopLoss /= p.battles;
        if (odds < p.minOdds || enemyLoss < p.minGain || enemyLoss < p.minTrade * ownLoss || ownTroopLoss > p.maxLossShare * troops) continue;
        // A fort that holds now must still hold: the garrison after its losses and the
        // battle's fatigue (+4 each), against the threat less what the target loses.
        if (defence >= threat) {
          const share = 1 - ownTroopLoss / Math.max(1, troops);
          const after = units.reduce((a, u) => {
            const r = readUnit(s, u);
            const per = r.type === UnitType.Dragon ? 200 : Math.max(1, r.quality);
            return a + r.troops * share * per * (100 - 4 * Math.min(24, r.fatigue + 4)) / 100;
          }, 0) * bonus;
          const threatAfter = threat - targetStrength * Math.min(1, enemyTroopLoss / Math.max(1, enemyTroops));
          if (after < threatAfter) continue;
        }
        const plan: SallyPlan = { target, attackers: units.map((u) => ({ unit: u, from: sq, to: sq })), order, odds, enemyLoss, ownLoss };
        if (!best || plan.enemyLoss - plan.ownLoss > best.enemyLoss - best.ownLoss) best = plan;
      }
    }
    if (best) { plans.push(best); targeted.add(`${best.target}`); }
  }
  return plans;
}
