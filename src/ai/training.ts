// Training: low-quality infantry and cavalry that end their turn next to
// the enemy, fresh enough, make a LIGHT attack to gain experience. Module H gives every
// infantry, cavalry, leader and Draconian below quality 7 in a battle +1 quality when
// `RND × (98 + turn / 6) > 94` (6–9% a battle), so the enemy's units gain too: a stack that
// can't gain (dragons, fliers, fleets, wizards, citadels, Soth's undead at quality 7) is the
// better target, a pure gain for us. Then the weakest stack nearby. Never a doomed defence's
// units (they only need to hold out), nor a unit already attacking, nor a square already
// attacked (its orders stay as planned).

import type { StateBlock } from '../engine/state/block';
import { readUnit, UnitType } from '../engine/state/units';
import { canAttackInto, type KnownEnemy } from './threat-map';
import { terrainAt } from '../engine/state/map';
import type { Sq } from './front';

export interface TrainingParams {
  /** Units at or below this quality train. */
  maxQuality: number;
  /** Only units with this fatigue or less. */
  maxFatigue: number;
  /** Only units with at least this many troops (the gain is in troops × quality: a small unit gains little). */
  minTroops?: number;
  /**
   * Only stacks that can't gain quality, leaving their leaders out (a
   * leader's quality means very little).
   */
  onlyNoGain?: boolean;
}

export interface TrainingInput {
  s: StateBlock;
  /** Our units and where each ends the turn. */
  finals: { unit: number; at: Sq }[];
  enemies: KnownEnemy[];
  /** Units that may not train (a doomed defence's, already attacking, shipped). */
  excluded: (unit: number) => boolean;
  /** Squares already attacked this turn. */
  attacked: Set<string>;
  params: TrainingParams;
  /** Attacks only where the game fights them: tunnels and dwarven forts only from each other or a tunnel entrance (combat-setup.md, Terms: tunnels). */
  tunnelRule?: boolean;
}

export interface TrainingAttack {
  unit: number;
  at: Sq;
  target: Sq;
}

/** The icon of Soth's undead, quality 7: they can't gain. */
const UNDEAD_ICON = 17;
const GAINS = [UnitType.Infantry, UnitType.Cavalry, UnitType.Leader, UnitType.Draconian];

/** Whether a known enemy unit could gain quality in a battle, as far as its icon shows (leaders aside, with `leaders` false). */
function mayGain(s: StateBlock, e: KnownEnemy, leaders: boolean): boolean {
  if (e.icon === UNDEAD_ICON) return false;
  const type = e.type ?? readUnit(s, e.unit!).type;
  return GAINS.includes(type) && (leaders || type !== UnitType.Leader);
}

/**
 * Whether a square's enemy could gain quality: a single unit by its icon; a stack, unless
 * every unit seen going in can't (the unseen rest, without an icon, is left out then).
 */
export function squareMayGain(s: StateBlock, es: KnownEnemy[], leaders = true): boolean {
  const seen = es.filter((e) => e.icon !== undefined || e.unit !== undefined);
  if (!seen.length) return true;
  return seen.some((e) => mayGain(s, e, leaders));
}

/** The training attacks: each trainee's target, a neighbouring enemy square. */
export function planTraining(input: TrainingInput): TrainingAttack[] {
  const { s, params } = input;
  const squares = new Map<string, { at: Sq; es: KnownEnemy[] }>();
  for (const e of input.enemies) {
    const k = `${e.x},${e.y}`;
    const sq = squares.get(k) ?? { at: [e.x, e.y] as Sq, es: [] };
    sq.es.push(e);
    squares.set(k, sq);
  }
  const rank = new Map<string, { gains: boolean; strength: number }>();
  for (const [k, { es }] of squares) rank.set(k, { gains: squareMayGain(s, es, !params.onlyNoGain), strength: es.reduce((a, e) => a + e.strength, 0) });
  const out: TrainingAttack[] = [];
  for (const { unit, at } of input.finals) {
    const u = readUnit(s, unit);
    if (u.type !== UnitType.Infantry && u.type !== UnitType.Cavalry) continue;
    if (u.quality > params.maxQuality || u.fatigue > params.maxFatigue || u.troops < (params.minTroops ?? 0) || input.excluded(unit)) continue;
    let best: { k: string; at: Sq } | undefined;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const k = `${at[0] + dx},${at[1] + dy}`;
      const sq = squares.get(k);
      if (!sq || input.attacked.has(k)) continue;
      if (input.tunnelRule && !canAttackInto(terrainAt(s, at[0], at[1]), terrainAt(s, sq.at[0], sq.at[1]))) continue;
      const r = rank.get(k)!;
      if (params.onlyNoGain && r.gains) continue;
      const b = best && rank.get(best.k)!;
      if (!b || Number(r.gains) - Number(b.gains) < 0 || (r.gains === b.gains && r.strength < b.strength)) best = { k, at: sq.at };
    }
    if (best) out.push({ unit, at, target: best.at });
  }
  return out;
}
