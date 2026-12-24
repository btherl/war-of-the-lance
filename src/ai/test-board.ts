// Test helpers for the AI: a real map position with units placed where a test wants them.

import { originalGame } from '../test-support/original-game';
import { originalFile } from '../test-support/lockstep';
import { SL, StateBlock, UD, unitArray } from '../engine/state/block';
import { readUnit, type Side, SLOTS, UnitType, writeUnit } from '../engine/state/units';
import { loadMapTables, placeUnit, removeUnit } from '../engine/foundations';
import type { MapTablesApi as MapTables } from '../engine/api';

export const HIGHLORD = 0 as Side, WHITESTONE = 1 as Side;
export const NERAKA = 12, BLODE = 0;

/** The turn-8 position with every unit taken off the map, and its tables. */
export function emptyBoard(): { s: StateBlock; t: MapTables } {
  const g = originalGame('whitestoneMoving');
  const s = g.state();
  const t = loadMapTables(g.ram().slice(0x0b00, 0x0d80), originalFile('DRAW.F'));
  for (const side of [0, 1] as Side[]) for (let slot = 0; slot < SLOTS[side]; slot++) {
    const p = UD + (slot + side * 180) * 4;
    if (s.peek(SL + slot + side * 180) !== 255 && s.peek(p) <= 69) removeUnit(s, t, side, slot);
  }
  return { s, t };
}

/** The map icon of a unit type (and race, for infantry), as the game's units use them. */
export function iconOf(type: UnitType, race = 10): number {
  const byType: Partial<Record<UnitType, number>> = {
    [UnitType.Draconian]: 0, [UnitType.Dragon]: 1, [UnitType.Fleet]: 2, [UnitType.Leader]: 3,
    [UnitType.Wizard]: 4, [UnitType.Cavalry]: 6, [UnitType.Griffon]: 8,
  };
  if (type === UnitType.Infantry) return race === 9 ? 10 : race === 13 ? 12 : 5;
  return byType[type] ?? 5;
}

/**
 * Puts side-slot `slot` at (x, y) as a unit of `type`, `nation` and `troops`, with the map
 * icon that goes with it; returns its unit number.
 */
export function put(s: StateBlock, t: MapTables, side: Side, slot: number, x: number, y: number, type: UnitType, nation: number,
  opts: { troops?: number; race?: number; quality?: number; op?: number; fatigue?: number } = {}): number {
  const unit = s.peek(SL + slot + side * 180);
  const u = readUnit(s, unit);
  u.type = type;
  u.nation = nation;
  u.carrying = false;
  if (opts.troops !== undefined) u.troops = opts.troops;
  if (opts.race !== undefined) u.race = opts.race;
  if (opts.quality !== undefined) u.quality = opts.quality;
  if (opts.op !== undefined) { u.op = opts.op; u.moved = false; }
  if (opts.fatigue !== undefined) u.fatigue = opts.fatigue;
  writeUnit(s, unit, u);
  s.poke(unitArray(6) + unit, type * 3 + side);
  s.poke(unitArray(7) + unit, slot); // (the unit's own record of its slot, as in a real game)
  const p = UD + (slot + side * 180) * 4;
  s.poke(p + 2, 64 + iconOf(type, opts.race) + 17 * side);
  s.poke(p + 3, s.peek(p + 3) & 0x7f);
  placeUnit(s, t, side, slot, x, y);
  return unit;
}

/** The first square (x, y) of the map with `ok` true. */
export function find(t: MapTables, ok: (x: number, y: number) => boolean): [number, number] {
  for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) if (ok(x, y)) return [x, y];
  throw new Error('no such square');
}
