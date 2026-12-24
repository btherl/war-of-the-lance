// Fleets intercepting enemy fleets (docs/rules/naval.md): a naval battle
// starts when the moving side's fleet ends its move next to enemy fleets, and troops aboard
// a fleet that is hit die with its ships. So the free fleets sail together next to an
// enemy fleet when their strength (ships × (55 + 15 × quality − fatigue / 2)%) is at least
// twice what the enemy's could be (its believed ships, at the minotaurs' quality 5).

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame } from '../test-support/original-game';
import { TU } from '../engine/state/block';
import { Terrain, terrainAt } from '../engine/state/map';
import { UnitType } from '../engine/state/units';
import { emptyBoard, HIGHLORD, put, WHITESTONE } from './test-board';
import type { KnownEnemy } from './threat-map';
import { moverOf, reach } from './reach';
import { navalStrength, planIntercept } from './intercept';

const have = !!loadOriginalDisks() && haveOriginalGame('whitestoneMoving');
const [SILVANESTI, KOTHAS] = [18, 8];

function board(enemyShips: number) {
  const { s, t } = emptyBoard();
  s.poke(TU, 10);
  s.poke(TU + 607 + SILVANESTI, 50 + (s.peek(TU + 607 + SILVANESTI) % 50));
  const fleets = [40, 41, 42].map((slot) => put(s, t, WHITESTONE, slot, 48, 41, UnitType.Fleet, SILVANESTI, { troops: 23, quality: 3, op: 39 }));
  // A sea square 3–6 from the fleets, with a square next to it they can end on.
  const r = reach(s, t, moverOf(s, fleets[0]!), 48, 41, 39);
  let at: [number, number] | undefined;
  for (let y = 30; y <= 47 && !at; y++) for (let x = 44; x <= 62; x++) {
    const d = Math.max(Math.abs(x - 48), Math.abs(y - 41));
    if (d < 3 || d > 6 || terrainAt(s, x, y) !== Terrain.Sea) continue;
    let next = false;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && r.canEnd(x + dx, y + dy)) next = true;
    if (next) { at = [x, y]; break; }
  }
  const unit = put(s, t, HIGHLORD, 40, at![0], at![1], UnitType.Fleet, KOTHAS, { troops: enemyShips, quality: 5 });
  const enemies: KnownEnemy[] = [{ unit, x: at![0], y: at![1], op: 30, strength: enemyShips * 3, type: UnitType.Fleet }];
  return { s, t, fleets, at: at!, enemies };
}

describe.skipIf(!have)('fleets intercepting', () => {
  it("a fleet's naval strength: ships × (55 + 15 × quality − fatigue / 2)%", () => {
    expect(navalStrength(23, 3, 0)).toBeCloseTo(23, 5);
    expect(navalStrength(20, 5, 10)).toBeCloseTo(25, 5);
  });

  it('three fleets of 23 sail together next to a fleet of 10 (69 against at most 13)', () => {
    const { s, t, fleets, at, enemies } = board(10);
    const moves = planIntercept({ s, t, viewer: WHITESTONE, fleets, enemies, ratio: 2 });
    expect(moves.map((m) => m.unit).sort()).toEqual([...fleets].sort());
    const to = moves[0]!.to;
    for (const m of moves) expect(m.to).toEqual(to);
    expect(Math.max(Math.abs(to[0] - at[0]), Math.abs(to[1] - at[1]))).toBe(1);
  });

  it('a stack of four fleets seen going in (strength not known: their troops are in the stack) counts 20 ships each, too many', () => {
    const { s, t, fleets, at } = board(10);
    const seen: KnownEnemy[] = [0, 1, 2, 3].map(() => ({ x: at[0], y: at[1], op: 30, strength: 0, type: UnitType.Fleet }));
    expect(planIntercept({ s, t, viewer: WHITESTONE, fleets, enemies: seen, ratio: 2 })).toEqual([]);
  });

  it('a stack at sea of unknown units is fleets (nothing else can be there)', () => {
    const { s, t, fleets, at } = board(10);
    // Small (recon: 30 strength, 10 ships): taken on. Large (450: 150 ships): left alone.
    const small: KnownEnemy[] = [{ x: at[0], y: at[1], op: 6, strength: 30, type: UnitType.Infantry }];
    expect(planIntercept({ s, t, viewer: WHITESTONE, fleets, enemies: small, ratio: 2 }).length).toBe(3);
    const large: KnownEnemy[] = [{ x: at[0], y: at[1], op: 6, strength: 450, type: UnitType.Infantry }];
    expect(planIntercept({ s, t, viewer: WHITESTONE, fleets, enemies: large, ratio: 0.5 })).toEqual([]);
  });

  it('but not next to one that could be as strong as they are', () => {
    const { s, t, fleets, enemies } = board(60);
    expect(planIntercept({ s, t, viewer: WHITESTONE, fleets, enemies, ratio: 2 })).toEqual([]);
  });
});
