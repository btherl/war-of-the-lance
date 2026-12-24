// The threat map (docs/whitestone-strategy.md, section 8): what the enemy units the AI knows
// of could do next turn, by the movement rules (reach.ts). For each square: which of them
// could attack it, their estimated strength, and whether it could be in their zone of
// control. It works only from what it is given (what the AI knows: positions, and its
// estimates of each unit's OP and strength), not from what it can't see.

import type { StateBlock } from '../engine/state/block';
import { Terrain, terrainAt } from '../engine/state/map';
import { type Side, UnitType } from '../engine/state/units';
import { type Mover, moverOf, reach } from './reach';
import { fac } from '../engine/applesoft/fac';
import type { MapTablesApi as MapTables } from '../engine/api';

/**
 * An enemy unit as the AI knows it: an actual unit (`unit`, with what the state says about
 * it unless overridden), or one it only believes in (`side`, `type` and `nation`).
 */
export interface KnownEnemy {
  unit?: number;
  side?: Side;
  x: number;
  y: number;
  /** The operation points it is expected to have next turn. */
  op: number;
  /** Its estimated combat strength. */
  strength: number;
  /** What it is believed to be, when that differs from the state (by default, the state's). */
  type?: UnitType;
  nation?: number;
  /** The icon it was seen by, if any. */
  icon?: number;
}

export interface ThreatMap {
  /** The known enemy units that could attack (x, y) next turn. */
  attackers(x: number, y: number): KnownEnemy[];
  /** Their estimated strength, added up. */
  strength(x: number, y: number): number;
  /** Whether (x, y) could be in an enemy zone of control next turn. */
  zoc(x: number, y: number): boolean;
}

/** The mover for a known enemy: the unit's own, or one made up from what is believed. */
function moverFor(s: StateBlock, e: KnownEnemy): Mover {
  if (e.unit !== undefined) {
    return { ...moverOf(s, e.unit), ...(e.type !== undefined ? { type: e.type } : {}), ...(e.nation !== undefined ? { nation: e.nation } : {}) };
  }
  if (e.side === undefined || e.type === undefined || e.nation === undefined) throw new Error('a believed enemy needs side, type and nation');
  return { side: e.side, unit: 255, type: e.type, nation: e.nation, carrying: false };
}

/** Leaders and wizards: not military units. */
export const isCommander = (type: UnitType) => type === UnitType.Leader || type === UnitType.Wizard;

/**
 * Tunnels and dwarven forts can only be attacked from each other or a tunnel entrance
 * (combat-setup.md, Terms).
 */
export function canAttackInto(from: number, to: number): boolean {
  const T = Terrain;
  if ((to === T.DwarvenFort && from !== T.Tunnel && from !== T.TunnelEntrance) || (to === T.Tunnel && from !== T.DwarvenFort && from !== T.TunnelEntrance)) return false;
  if ((from === T.DwarvenFort && to !== T.Tunnel && to !== T.TunnelEntrance) || (from === T.Tunnel && to !== T.DwarvenFort && to !== T.TunnelEntrance)) return false;
  return true;
}

/**
 * The threat map for side `viewer`, from the enemy units it knows of. A unit could attack
 * any square next to one it can end its move on; it could put in its zone of control any
 * square next to one it can end on (or the square itself).
 *
 * Only military units count: leaders and wizards are left out altogether. They can't attack
 * alone (module F drops such battles), can move anywhere at any time, and are vulnerable on
 * their own, so the AI doesn't plan around them, not even their zone of control.
 */
export function threatMap(s: StateBlock, t: MapTables, enemies: KnownEnemy[], viewer: Side): ThreatMap {
  const w = t.maxX + 1, h = t.maxY + 1;
  const attackers: KnownEnemy[][] = Array.from({ length: w * h }, () => []);
  const strength = new Float64Array(w * h);
  const zoc = new Uint8Array(w * h);
  void viewer;
  for (const e of enemies) {
    const mover = moverFor(s, e);
    if (isCommander(mover.type)) continue;
    const r = reach(s, t, mover, e.x, e.y, e.op);
    const hit = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (!r.canEnd(x, y)) continue;
      const from = terrainAt(s, x, y);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
        const i = ny * w + nx;
        zoc[i] = 1;
        if ((dx === 0 && dy === 0) || hit[i]) continue;
        if (!canAttackInto(from, terrainAt(s, nx, ny))) continue;
        hit[i] = 1;
        attackers[i]!.push(e);
        strength[i]! += e.strength;
      }
    }
  }
  const inside = (x: number, y: number) => x >= 0 && x < w && y >= 0 && y < h;
  return {
    attackers: (x, y) => (inside(x, y) ? attackers[y * w + x]! : []),
    strength: (x, y) => (inside(x, y) ? strength[y * w + x]! : 0),
    zoc: (x, y) => inside(x, y) && zoc[y * w + x] === 1,
  };
}

/**
 * The OP a unit gets back at the end of the turn (status.md, step 9): its base allowance
 * (the manual's movement points), +25% for the favoured side, × 1.2 or × 0.8 for events
 * 7 and 8, within 3–60. Who will be favoured isn't known in advance, so by default the
 * enemy is assumed to be (the careful guess).
 */
export function nextTurnOp(base: number, opts: { favoured?: boolean; event?: number }): number {
  const favoured = opts.favoured ?? true;
  const event = opts.event ?? 0;
  const scale = 10 + 2 * (event === 7 ? 1 : 0) - 2 * (event === 8 ? 1 : 0);
  let op = fac(4).divInto(4 + (favoured ? 1 : 0)).mul(base).int().st();
  op = fac(10).divInto(scale).mul(op).int().st();
  return Math.min(60, Math.max(3, op));
}
