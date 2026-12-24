// Unit records, packed into the ten 255-byte unit arrays exactly as the original does
// (movement.md, loadTroops; quests.md). Names in comments are module W's.

import { SL, StateBlock, UD, unitArray } from './block';

export const MAX_UNITS = 255;
export const SLOTS = [180, 160] as const; // Highlord, Whitestone
export const NO_UNIT = 255;

export enum Side {
  Highlord = 0,
  Whitestone = 1,
}

export enum UnitType {
  Infantry = 0,
  Cavalry = 1,
  Fleet = 2,
  Pegasus = 3,
  Griffon = 4,
  Dragon = 5,
  Citadel = 6,
  Leader = 7,
  Draconian = 8,
  Wizard = 9,
}

export interface Unit {
  /** CP: troops; the number of dragons for dragons, ships for fleets. 0–511. */
  troops: number;
  /** QL: quality 0–7. */
  quality: number;
  /** SI: item code 0–14 (see docs/rules/movement.md). */
  item: number;
  /** OP: operation points left, 0–63. */
  op: number;
  /** UM: moved this turn. */
  moved: boolean;
  /** QU: on subversion (quest) patrol. */
  onPatrol: boolean;
  /** NA: nation (NAT.DAT index; 27 = none). */
  nation: number;
  /** SC: fleet patrol state: 0 off, 1 on, 2 stopped by an enemy patrol. */
  patrol: number;
  /** EM: carrying units (transport) or being carried (cargo). */
  carrying: boolean;
  /** SN: race (WL2 word 30 + race; ≥ 22 = none). */
  race: number;
  /** FK: fort level 0–7. */
  fort: number;
  /** NU: ordinal 0–9 ("1ST"–"10TH"). */
  ordinal: number;
  /** FT: fatigue 0–24. */
  fatigue: number;
  /** TY: unit type. */
  type: UnitType;
  /** SD: side (0 Highlord, 1 Whitestone, 2 neutral). */
  side: number;
  /** PT: slot in its side's list, or 255 if not in play. */
  slot: number;
  /** AX: attack target column; for cargo, the transport's unit index. */
  targetX: number;
  /** AY: attack target row (63 = none); for cargo, its saved map icon. */
  targetY: number;
}

export function readUnit(s: StateBlock, u: number): Unit {
  const p = (k: number) => s.peek(unitArray(k) + u);
  const u1 = p(1), u2 = p(2), u3 = p(3), u4 = p(4), u5 = p(5), u6 = p(6);
  const low1 = u1 % 128;
  return {
    troops: p(0) + Math.floor(u1 / 128) * 256,
    quality: Math.floor(low1 / 15),
    item: low1 % 15,
    op: u2 % 64,
    moved: Math.floor((u2 % 128) / 64) === 1,
    onPatrol: u2 >= 128,
    nation: u3 % 32,
    patrol: Math.floor((u3 % 128) / 32),
    carrying: u3 >= 128,
    race: u4 % 32,
    fort: Math.floor(u4 / 32),
    ordinal: u5 % 10,
    fatigue: Math.floor(u5 / 10),
    type: Math.floor(u6 / 3),
    side: u6 % 3,
    slot: p(7),
    targetX: p(8),
    targetY: p(9),
  };
}

export function writeUnit(s: StateBlock, u: number, unit: Unit): void {
  const put = (k: number, v: number) => s.poke(unitArray(k) + u, v);
  put(0, unit.troops % 256);
  put(1, Math.floor(unit.troops / 256) * 128 + unit.quality * 15 + unit.item);
  put(2, unit.op + (unit.moved ? 64 : 0) + (unit.onPatrol ? 128 : 0));
  put(3, unit.nation + unit.patrol * 32 + (unit.carrying ? 128 : 0));
  put(4, unit.race + unit.fort * 32);
  put(5, unit.ordinal + unit.fatigue * 10);
  put(6, unit.type * 3 + unit.side);
  put(7, unit.slot);
  put(8, unit.targetX);
  put(9, unit.targetY);
}

/** The unit in side-slot `slot`, or 255. */
export function slotUnit(s: StateBlock, side: Side, slot: number): number {
  return s.peek(SL + slot + side * 180);
}

export interface Position {
  /** Column, or 255 when not on the map. */
  x: number;
  /** Row, or 255 when not on the map. */
  y: number;
  /** Map icon: 64 + icon + 17 × side. */
  icon: number;
  /** Unknown ($05 at the start of the campaign). */
  b3: number;
}

/** Position of side-slot `slot` (global slot = slot + 180 × side). */
export function slotPosition(s: StateBlock, side: Side, slot: number): Position {
  const a = UD + (slot + side * 180) * 4;
  return { x: s.peek(a), y: s.peek(a + 1), icon: s.peek(a + 2), b3: s.peek(a + 3) };
}

/** All units in play: index, record and position. */
export function unitsInPlay(s: StateBlock): { index: number; unit: Unit; position: Position }[] {
  const out: { index: number; unit: Unit; position: Position }[] = [];
  for (const side of [Side.Highlord, Side.Whitestone]) {
    for (let slot = 0; slot < SLOTS[side]; slot++) {
      const index = slotUnit(s, side, slot);
      if (index === NO_UNIT) continue;
      out.push({ index, unit: readUnit(s, index), position: slotPosition(s, side, slot) });
    }
  }
  return out;
}
