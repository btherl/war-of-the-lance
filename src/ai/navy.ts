// The navy: a fleet's main work is transport. Ours carry our troops;
// the enemy's are caught when they carry theirs, and kept out of our waters by patrols at
// the narrows (docs/whitestone-strategy.md, priority 6).
//
// In a naval battle (module J, docs/rules/naval.md), each round's hits turn on the odds
// class, and the classes turn at 1:1: the weaker side takes the extra hits. So Whitestone
// fights on while its fleets there are at least as strong as the enemy's, and withdraws
// otherwise; it pursues a withdrawing enemy only when it is the stronger. It judges the
// enemy's fleets by the ships the battle shows, at the minotaurs' quality 5 (the careful
// guess), and its own as they are.

import { SL, type StateBlock, UD } from '../engine/state/block';
import { readUnit, type Side, SLOTS, UnitType } from '../engine/state/units';
import { nationStatus, NationStatus } from '../engine/state/nations';
import { Terrain, terrainAt } from '../engine/state/map';
import type { KeyWait } from '../engine/rules/context';
import { iconMeaning } from './knowledge';
import { enemyFleetSquares, navalStrength, planIntercept } from './intercept';
import type { FleetWatch } from './fleet-watch';
import type { KnownEnemy } from './threat-map';
import type { Intent } from './movement-driver';
import { moverOf, reach } from './reach';
import { positionOf, type Sq } from './front';
import type { MapTablesApi as MapTables } from '../engine/api';

/**
 * A gate: narrows where fleets on patrol stop the enemy's fleets that come by (an enemy
 * fleet that steps next to a patrolling fleet stops there, and the patrols within 4 squares
 * join the battle: docs/rules/naval.md). One patrol stops everything within a square of it,
 * so a passage three squares wide needs one fleet, and wider ones a fleet every three.
 */
export interface Gate {
  name: string;
  /** The patrol squares; the gate's fleets share them out. */
  at: Sq[];
  /** Whose fleets hold it. */
  nations: number[];
  /** Held only while this nation is the enemy's ally (Sanction's gate: while it has fleets to shut in). */
  when?: number;
  /**
   * Where its fleets go instead when the enemy's fleets within `watch` squares of it (25 if
   * unset) are stronger than they are: another gate's name (they join its fleets there).
   */
  fallback?: string;
  watch?: number;
}

export interface NavyParams {
  gates: Gate[];
  /** Free fleets attack a loaded enemy fleet in reach at this ratio of strength or better (none if unset). */
  intercept?: number;
}

export interface NavyInput {
  s: StateBlock;
  t: MapTables;
  viewer: Side;
  /** The fleets free for the navy (not ferrying, not in a doomed defence). */
  fleets: number[];
  watch: FleetWatch;
  enemies: KnownEnemy[];
  params: NavyParams;
}

/**
 * The navy's moves this turn: first, free fleets strong enough attack the loaded enemy
 * fleets they can reach (a transport sunk drowns its troops); then each gate's fleets sail
 * for it, as near by sea as they can get, and patrol (on the way too: a patrol anywhere
 * stops what passes it).
 */
export function planNavy(input: NavyInput): Intent[] {
  const { s, t, viewer, params } = input;
  const intents: Intent[] = [];
  const free = new Set(input.fleets);
  const pathTo = (fleet: number, to: Sq): number[] | undefined => {
    const at = positionOf(s, viewer, fleet);
    if (at[0] === to[0] && at[1] === to[1]) return [];
    const r = reach(s, t, moverOf(s, fleet), at[0], at[1], readUnit(s, fleet).op);
    return r.canEnd(to[0], to[1]) ? r.path(to[0], to[1]) ?? undefined : undefined;
  };
  // Interceptions: one loaded transport after another, while fleets are left.
  if (params.intercept !== undefined) {
    const done: Sq[] = [];
    for (let n = 0; n < 4 && free.size; n++) {
      const targets = input.watch.fleets().filter((f) => f.loaded).map((f) => f.at)
        .filter((q) => !done.some((d) => Math.max(Math.abs(q[0] - d[0]), Math.abs(q[1] - d[1])) <= 1));
      if (!targets.length) break;
      const moves = planIntercept({ s, t, viewer, fleets: [...free], enemies: input.enemies, ratio: params.intercept, targets });
      if (!moves.length) break;
      for (const m of moves) {
        const path = pathTo(m.unit, m.to);
        if (!path) continue;
        free.delete(m.unit);
        intents.push({ kind: 'move', unit: m.unit, at: m.from, path });
      }
      // (The transports next to that square are taken care of: the next round looks for another.)
      done.push(moves[0]!.to);
    }
  }
  // The gates. Each gate's fleets, or the fallback's when the enemy's fleets near the gate
  // are stronger than they are.
  const hostile = viewer === 1 ? NationStatus.AlliedHighlord : NationStatus.AlliedWhitestone;
  const enemyFleets = enemyFleetSquares(s, input.enemies);
  const strength = (f: number) => { const u = readUnit(s, f); return navalStrength(u.troops, u.quality, u.fatigue); };
  const dist = (a: Sq, b: Sq) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
  const crews = new Map<string, number[]>();
  for (const gate of params.gates) {
    if (gate.when !== undefined && nationStatus(s, gate.when) !== hostile) continue;
    const fleets = [...free].filter((f) => gate.nations.includes(readUnit(s, f).nation));
    if (!fleets.length) continue;
    for (const f of fleets) free.delete(f);
    const theirs = enemyFleets.filter((e) => dist(e.at, gate.at[0]!) <= (gate.watch ?? 25)).reduce((a, e) => a + e.strength, 0);
    const ours = fleets.reduce((a, f) => a + strength(f), 0);
    const to = gate.fallback && theirs > ours ? gate.fallback : gate.name;
    crews.set(to, [...(crews.get(to) ?? []), ...fleets]);
  }
  // No battle on the way it didn't plan: no passing or ending next to an enemy fleet.
  const danger = (x: number, y: number) => enemyFleets.some((e) => dist(e.at, [x, y]) <= 1);
  for (const [name, fleets] of crews) {
    const gate = params.gates.find((g) => g.name === name)!;
    fleets.forEach((fleet, i) => {
      const to = gate.at[i % gate.at.length]!;
      const at = positionOf(s, viewer, fleet);
      const mover = moverOf(s, fleet);
      const r = reach(s, t, mover, at[0], at[1], readUnit(s, fleet).op, undefined, danger);
      if (at[0] === to[0] && at[1] === to[1]) { intents.push({ kind: 'move', unit: fleet, at, path: [], patrol: true }); return; }
      if (r.canEnd(to[0], to[1])) { intents.push({ kind: 'move', unit: fleet, at, path: r.path(to[0], to[1])!, patrol: true }); return; }
      // Not this turn: as near by sea as it can get (not into the Maelstrom: it would be stuck
      // there, and battered).
      const bySea = reach(s, t, mover, to[0], to[1], 300, undefined, danger);
      let best: { to: Sq; left: number } | undefined;
      for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) {
        const left = bySea.opLeft(x, y);
        if (r.canEnd(x, y) && left >= 0 && terrainAt(s, x, y) !== Terrain.Maelstrom && (!best || left > best.left)) best = { to: [x, y], left };
      }
      if (best && best.left > bySea.opLeft(at[0], at[1])) intents.push({ kind: 'move', unit: fleet, at, path: r.path(best.to[0], best.to[1])!, patrol: true });
      else intents.push({ kind: 'move', unit: fleet, at, path: [], patrol: true });
    });
  }
  return intents;
}

/** The quality assumed for an enemy fleet: the minotaurs' (5). */
const ENEMY_QUALITY = 5;

/** Each side's naval strength within a square of `at` (the battle square and those around it). */
export function strengthsAround(s: StateBlock, t: MapTables, viewer: Side, at: [number, number]): { ours: number; theirs: number } {
  let ours = 0, theirs = 0;
  for (const side of [0, 1] as Side[]) for (let slot = 0; slot < SLOTS[side]; slot++) {
    const unit = s.peek(SL + slot + side * 180);
    if (unit === 255) continue;
    const p = UD + (slot + side * 180) * 4;
    const x = s.peek(p), y = s.peek(p + 1);
    if (x > t.maxX || y > t.maxY || Math.max(Math.abs(x - at[0]), Math.abs(y - at[1])) > 1) continue;
    if (iconMeaning(s.peek(p + 2) - 64 - 17 * side).type !== UnitType.Fleet) continue;
    const u = readUnit(s, unit);
    if (side === viewer) ours += navalStrength(u.troops, u.quality, u.fatigue);
    else theirs += navalStrength(u.troops, ENEMY_QUALITY, 0);
  }
  return { ours, theirs };
}

/**
 * The option to take on module J's player menus (CONTINUE BATTLE / WITHDRAW, PURSUE ENEMY /
 * END BATTLE): the first (fight on, pursue) when as strong as the enemy, else the second.
 */
export function navalChoice(s: StateBlock, t: MapTables, viewer: Side, wait: Extract<KeyWait, { kind: 'menu' }>): number {
  if (!wait.at) return 0;
  const { ours, theirs } = strengthsAround(s, t, viewer, wait.at);
  const pursuing = /PURSUE/.test(wait.options[0] ?? '');
  return (pursuing ? ours > theirs : ours >= theirs) ? 0 : 1;
}
