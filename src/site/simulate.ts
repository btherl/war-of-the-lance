// Runs the combat model many times and averages what happened, for the combat page.

import { type Battle, resolve, UnitType } from '../rules/combat/model';

/**
 * Random numbers in [0, 1) for the model: a seeded generator (mulberry32) giving k ÷ 2³²,
 * which the model's Applesoft arithmetic holds exactly.
 *
 * Not Applesoft's own RND: fighting the same battle over and over draws the same number of
 * values each time, and at a fixed stride Applesoft's RND is far from random (a dragon's
 * loss roll, say, can come out low nearly every time). The original escapes that in play
 * because it also calls RND while waiting for each key.
 */
export function rndFrom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

export interface UnitSummary {
  /** Average troops lost (dragons: dragons lost). */
  loss: number;
  /** Share of battles in which the unit was eliminated, 0–1. */
  eliminated: number;
  strength: number;
}

export interface Summary {
  n: number;
  attLoss: number;
  defLoss: number;
  /** Troops actually lost by each side's units (after quality, armour, elimination). */
  attLost: number;
  defLost: number;
  defRetreats: number;
  attRetreats: number;
  destroyed: number;
  odds: number;
  defStrength: number;
  attStrength: number;
  attackAgain: number;
  attDragonsLost: number;
  defDragonsLost: number;
  defenders: UnitSummary[];
  attackers: UnitSummary[];
  /** How often each defender loss total (troops) happened, for a histogram. */
  defLostCounts: Map<number, number>;
  attLostCounts: Map<number, number>;
}

/** `n` battles: the averages, shares and loss counts. */
export function simulate(b: Battle, n: number, rnd: () => number): Summary {
  const unit = () => ({ loss: 0, eliminated: 0, strength: 0 });
  const s: Summary = {
    n, attLoss: 0, defLoss: 0, attLost: 0, defLost: 0, defRetreats: 0, attRetreats: 0, destroyed: 0, odds: 0,
    defStrength: 0, attStrength: 0, attackAgain: 0, attDragonsLost: 0, defDragonsLost: 0,
    defenders: b.defenders.map(unit), attackers: b.attackers.map(unit), defLostCounts: new Map(), attLostCounts: new Map(),
  };
  for (let i = 0; i < n; i++) {
    const r = resolve(b, rnd);
    s.attLoss += r.attLoss;
    s.defLoss += r.defLoss;
    s.defRetreats += r.defRetreats ? 1 : 0;
    s.attRetreats += r.attRetreats ? 1 : 0;
    s.destroyed += r.destroyed ? 1 : 0;
    s.odds += r.odds;
    s.defStrength += r.defStrength;
    s.attStrength += r.attStrength;
    s.attackAgain += r.attackAgain / 100;
    let defLost = 0, attLost = 0;
    r.defenders.forEach((u, k) => {
      const x = s.defenders[k]!;
      x.loss += u.loss;
      x.eliminated += u.eliminated ? 1 : 0;
      x.strength += u.strength;
      if (b.defenders[k]!.type === UnitType.Dragon) s.defDragonsLost += u.loss;
      else defLost += u.loss;
    });
    r.attackers.forEach((u, k) => {
      const x = s.attackers[k]!;
      x.loss += u.loss;
      x.eliminated += u.eliminated ? 1 : 0;
      x.strength += u.strength;
      if (b.attackers[k]!.type === UnitType.Dragon) s.attDragonsLost += u.loss;
      else attLost += u.loss;
    });
    s.defLost += defLost;
    s.attLost += attLost;
    s.defLostCounts.set(defLost, (s.defLostCounts.get(defLost) ?? 0) + 1);
    s.attLostCounts.set(attLost, (s.attLostCounts.get(attLost) ?? 0) + 1);
  }
  for (const k of ['attLoss', 'defLoss', 'attLost', 'defLost', 'defRetreats', 'attRetreats', 'destroyed', 'odds', 'defStrength', 'attStrength', 'attackAgain', 'attDragonsLost', 'defDragonsLost'] as const) s[k] /= n;
  for (const u of [...s.defenders, ...s.attackers]) {
    u.loss /= n;
    u.eliminated /= n;
    u.strength /= n;
  }
  return s;
}

/** Lets the browser draw between long runs of battles. */
export const breathe = () => new Promise<void>((r) => setTimeout(r, 0));
