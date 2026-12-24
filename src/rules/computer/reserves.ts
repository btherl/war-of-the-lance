// Module B, Parts 17 and 18, written from docs/rules/objectives.md: the side's units with no
// target yet sorted into free units and reserves (sortFreeUnits), each free unit's goal (sendFreeUnit); then the
// reserves, each sent to the nearest safe place (sendReserves) by the safety test (checkPlaceSafe). Every routine
// works on B's shared values; calls go through the table `reserves`, so that the tests reach them
// by name.

import { SL, TU } from '../../engine/state/block';
import { type B, OBJ, TGX } from './routines';

const flag = (c: boolean): number => (c ? 1 : 0);
const isFoot = (t: number): boolean => t === 0 || t === 1 || t === 8;

/** Part 17: the side's slots with no target sorted; then each free unit's goal. */
export function sortFreeUnits(b: B): void {
  const st = b.st;
  b.tallyBand = 0;
  b.tries = 0;
  b.freeCount = 0;
  b.ownOnSquare = 255;
  b.forLoop('loopIndex', 0, st.peek(TU + 332 + b.side), () => {
    b.slot = b.loopIndex;
    b.unit = st.peek(SL + b.slot + 180 * b.side);
    if (b.unit === 255) return;
    b.readSlotSquare();
    if (b.px === 255 || st.peek(TGX + b.slot) < 255) return;
    b.readTroops();
    b.readFatigue();
    b.readUnitType();
    b.readSlotObjective();
    // Foot units in the far west are free where they are.
    if (isFoot(b.utype) && b.px < 20) {
      b.tx = b.px;
      b.ty = b.py;
      b.nation = 27;
      b.order = 5;
      b.assign();
      return;
    }
    // Units of Kaolyn, Lemish and Throtyl go home, with the order as last set.
    b.readUnitNation();
    const n = b.unitNation;
    if (n === 5 || n === 9 || n === 22) {
      b.nation = b.unitNation;
      b.readCapital();
      b.tx = b.ox;
      b.ty = b.oy;
      b.assign();
      return;
    }
    const t = b.utype;
    b.order = 4;
    if (!((b.px > 62 && isFoot(t)) || t === 2)) {
      if (b.str > 49 || t === 5 || t === 6 || t === 7 || t === 9) b.order = 5;
    }
    if (b.order === 4 || b.freeCount > 39) {
      b.order = 4;
      b.slotNation = 27;
    } else {
      st.poke(TU + 6 + b.freeCount, b.slot);
      b.freeCount += 1;
    }
    st.poke(OBJ + b.slot, b.slotNation + 32 * b.order);
  });
  if (b.freeCount === 0 || (b.invasion === 255 && b.next === 255)) return;
  b.order = 5;
  b.forLoop('loopIndex', 0, b.freeCount - 1, () => {
    b.slot = st.peek(TU + 6 + b.loopIndex);
    reserves.sendFreeUnit(b);
  });
}

/** Part 17: a free unit's goal (slot, order 5). */
export function sendFreeUnit(b: B): void {
  b.unit = b.st.peek(SL + b.slot + 180 * b.side);
  b.readUnitType();
  // Concentrating: every free unit falls back on Neraka.
  if (b.concentrate === 1) {
    b.nation = 12;
    b.tx = 41;
    b.ty = 21;
    b.assign();
    return;
  }
  if (b.invasion !== 255) {
    // Silvanesti invaded: (47, 41), or (49, 41) for an even unit, with nation as last set.
    if (b.invasion === 18 && (b.alwaysZero < 2 || b.utype !== 5)) {
      b.tx = 47 + 2 * flag(b.unit % 2 === 0);
      b.ty = 41;
      b.assign();
      return;
    }
    b.workA = flag(b.unit > 3 && b.utype === 8);
    if (b.invasion === 15 && b.next < 255) b.workA = 0;
    if (b.utype === 9 || b.utype === 5 || b.workA === 1) {
      b.nation = b.invasion;
      b.readCapital();
      b.tx = b.ox;
      b.ty = b.oy;
      b.assign();
      return;
    }
  }
  b.readUnitNation();
  // Blode's units.
  if (b.unitNation === 0) {
    b.tx = 41;
    b.ty = 27;
    if (b.strategy < 2) {
      b.tx = 43 + 4 * flag(b.unit > 57);
      b.ty = 37 + 4 * flag(b.unit > 57);
    }
    b.nation = 27;
    b.unitNation = 24 - 6 * flag(b.strategy < 2);
    b.readNationStatus();
    if (b.status === 2) {
      b.tx = 39;
      b.ty = 30;
    }
    b.assign();
    return;
  }
  if (b.unitNation === 9 || b.unitNation === 22) {
    b.nation = b.unitNation;
    b.readCapital();
    b.tx = b.ox;
    b.ty = b.oy;
    b.assign();
    return;
  }
  if (b.next === 255) return;
  b.nation = b.next;
  b.tx = b.nextX;
  b.ty = b.nextY;
  b.assign();
}

/** Part 18: each reserve (order 4, not a fleet) sent to the nearest safe place. */
export function sendReserves(b: B): void {
  const st = b.st;
  b.forLoop('loopIndex', 0, st.peek(TU + 332 + b.side), () => {
    b.slot = b.loopIndex;
    b.unit = st.peek(SL + b.slot + 180 * b.side);
    b.readSlotObjective();
    b.order = b.slotOrder;
    b.readUnitType();
    if (b.order !== 4 || b.utype === 2) return;
    b.best = 255;
    b.readSlotSquare();
    b.tx = b.px;
    b.ty = b.py;
    if (b.px > 62) {
      b.readUnitNation();
      b.nation = b.unitNation;
      b.readCapital();
      b.tx = b.ox;
      b.ty = b.oy;
    } else {
      // The capitals (loopSide = 0), then the gathering points (loopSide = 1).
      b.forLoop('loopSide', 0, 1, () => {
        b.forLoop('key', 0, 24 + 2 * b.loopSide, () => {
          b.d = 255;
          if (b.loopSide === 1) {
            b.readGatheringPoint();
            b.measureDistance();
          }
          if (b.loopSide === 0) {
            b.unitNation = b.key;
            b.nation = b.key;
            b.readNationStatus();
            const k = b.key;
            const s = b.status;
            if (k === 8 || k === 10 || k === 11 || s === 1 || s === 2 || s === 3) return;
            b.readCapital();
            b.measureDistance();
          }
          if (b.d > b.best) return;
          b.px = b.ox;
          b.py = b.oy;
          reserves.checkPlaceSafe(b);
          b.readSlotSquare();
          if (b.tries === 0) return;
          b.best = b.d;
          b.qx = b.ox;
          b.qy = b.oy;
          if (b.best < 4) {
            b.key = 255;
            b.loopSide = 1;
          }
        });
      });
    }
    b.nation = 27;
    b.order = 4;
    b.assign();
  });
}

/** Part 18: whether (px, py) is a safe place (tries 1, and tx, ty = ox, oy) or not (tries 0). */
export function checkPlaceSafe(b: B): void {
  b.seer = b.mover;
  b.sought = b.enemy;
  b.range = 4;
  b.searchForUnits();
  b.foundCount = b.page(2304);
  b.bandStrength = b.page(2433);
  b.seer = b.enemy;
  b.sought = b.mover;
  b.searchForUnits();
  b.tries = 0;
  if (b.foundCount > 0 && b.bandStrength < b.page(2433)) return;
  if (b.px < 63) {
    b.qx = b.px;
    b.qy = b.py;
    b.listUnitsInSquare();
    if (b.unitsHere > 2 && b.firstSide === b.side) return;
  }
  b.tries = 1;
  b.tx = b.ox;
  b.ty = b.oy;
}

/** The routines, called through this table (so the tests reach them by name). */
export const reserves = { sortFreeUnits, sendFreeUnit, sendReserves, checkPlaceSafe };
