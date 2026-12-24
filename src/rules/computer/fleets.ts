// Module B, Parts 19 and 20, written from docs/rules/objectives.md: the fleets (directFleets: the
// landing square; directOneFleet: each Highlord fleet, with the troops it carries (sailTowardsTroops), the coastal
// square by the landing (findCoastalSquare) and the orders (orderTroops, orderFleet)), and the citadels (sendCitadels). Every
// routine works on B's shared values; calls go through the table `fleets`, so that the tests
// reach them by name.

import { SL, TU } from '../../engine/state/block';
import { type B, U3, U7 } from './routines';

const flag = (c: boolean): number => (c ? 1 : 0);
const isFoot = (t: number): boolean => t === 0 || t === 1 || t === 8;

/** The invasion's coast square, where it has one (else its capital is the landing). */
const COAST: Partial<Record<number, [number, number]>> = {
  1: [24, 27],
  2: [57, 25],
  3: [3, 22],
  4: [18, 18],
  8: [65, 17],
  11: [65, 11],
  13: [47, 4],
  14: [13, 20],
  15: [25, 10],
  16: [25, 35],
  18: [48, 40],
  20: [25, 35],
  21: [25, 35],
};

/** Part 19: the landing square, then each of the Highlord's fleets. */
export function directFleets(b: B): void {
  b.ox = 15;
  b.oy = 22;
  b.passCounter = 0;
  if (b.hlFleets === 0) return;
  const v = b.invasion;
  if (v === 0 || v === 5 || v === 6 || v === 7 || v === 9 || v === 10 || v === 17 || v === 19 || v > 21) {
    b.invasion = b.fallback;
  }
  if (b.invasion !== 255) {
    b.nation = b.invasion;
    b.readCapital();
    const coast = COAST[b.invasion];
    if (coast) [b.ox, b.oy] = coast;
  }
  b.landX = b.ox;
  b.landY = b.oy;
  b.nextX = b.ox;
  b.nextY = b.oy;
  b.forLoop('loopIndex', 0, b.st.peek(TU + 332), () => {
    fleets.directOneFleet(b);
  });
}

/** Whether the square (qx, qy) readTerrain read counts as water, with tiles below `below`. */
const water = (b: B, below: number): number => {
  const t = b.terrain;
  return flag(t === 7 || t === 9 || t === 10 || t === 11 || b.tile < below);
};

/** sailTowardsTroops: the fleet sails towards the troops; true when it found where to stop (step 11 next). */
function sail(b: B): boolean {
  b.readSlotSquare();
  b.ox = b.px;
  b.oy = b.py;
  b.slot = b.fleetSlot;
  b.readSlotSquare();
  b.nearestOrCount = 0;
  b.qx = b.ox;
  b.qy = b.oy;
  for (;;) {
    b.findDirection();
    if (b.d === 0) {
      b.workA = 0;
    } else {
      b.workB = b.dir + 15;
      b.stepCount = 1;
      b.stepToNeighbour();
      if (b.workA === 1) return false;
      b.readTerrain();
      b.workA = water(b, 19);
    }
    if (b.workA === 0 || b.terrain === 9) {
      b.ox = b.qx;
      b.oy = b.qy;
      b.qx = b.px;
      b.qy = b.py;
      return true;
    }
    b.nearestOrCount += 1;
    b.px = b.qx;
    b.py = b.qy;
    if (b.nearestOrCount >= 10) return false;
  }
}

/** findCoastalSquare: the first water square around the landing (N to NW), which becomes the landing. */
function coastal(b: B): void {
  b.px = b.tx;
  b.py = b.ty;
  b.stepCount = 1;
  b.forLoop('dirIndex', 1, 8, () => {
    b.workB = b.dirIndex + 15;
    b.stepToNeighbour();
    if (b.workA === 1) return;
    b.readTerrain();
    b.workA = water(b, 21);
    if (b.workA === 1) {
      b.dirIndex = 8;
      b.landX = b.qx;
      b.landY = b.qy;
    }
  });
}

/** orderFleet: the fleet's own objective, to (qx, qy). */
function fleetOrder(b: B): void {
  b.order = 2;
  b.nation = 27;
  b.slot = b.fleetSlot;
  b.tx = b.qx;
  b.ty = b.qy;
  b.assign();
}

/**
 * Steps 6 to 9: troops to carry, and the sail. It also sets values as it goes (the search, carryIndex,
 * savedValue, and the sail's squares). True: the fleet sails towards troops it can carry and found a
 * place to stop. False: there is no such place (it carries troops already, is near, found no troop
 * to carry or no way to them), so the caller goes to step 10 for a coastal square.
 */
function found(b: B): boolean {
  const st = b.st;
  if (b.carrying === 1 || (b.passCounter > 6 && b.px < 60)) return false;
  b.measureDistance();
  if (b.d < 5) return false;
  b.seer = 1;
  b.sought = 0;
  b.range = 6 - 4 * flag(b.px > 62);
  b.searchForUnits();
  if (b.page(2304) === 0) return false;
  b.forLoop('carryIndex', 0, b.page(2304) - 1, () => {
    b.slot = b.page(2305 + b.carryIndex);
    b.unit = st.peek(SL + b.slot);
    b.readUnitType();
    if (isFoot(b.utype)) {
      b.readSlotObjective();
      if (b.slotOrder > 2) {
        b.carryIndex = 255;
        b.savedValue = b.slot;
      }
    }
  });
  if (b.carryIndex < 200) return false;
  return sail(b);
}

/** Part 19: a fleet, the Highlord's slot loopIndex. */
export function directOneFleet(b: B): void {
  const st = b.st;
  b.slot = b.loopIndex;
  b.unit = st.peek(SL + b.slot);
  if (b.unit === 255) return;
  b.readUnitType();
  if (b.utype !== 2) return;
  b.tx = b.nextX;
  b.ty = b.nextY;
  b.ox = b.nextX;
  b.oy = b.nextY;
  b.carryIndex = 0;
  b.fleetSlot = b.slot;
  b.readUnitNation();
  st.poke(U3 + b.unit, 32 + b.unitNation + 128 * b.carrying);
  if (b.invasion === 255) {
    b.qx = b.landX;
    b.qy = b.landY;
    fleetOrder(b);
    return;
  }
  b.side = 0;
  b.readSlotSquare();
  if (!found(b)) coastal(b);
  // orderTroops: the troops' objective, when troops were found; then the fleet's.
  b.order = 2;
  b.nation = 27;
  if (b.carryIndex > 200) {
    b.slot = b.savedValue;
    b.tx = b.ox;
    b.ty = b.oy;
    b.assign();
    b.passCounter += 1;
  }
  fleetOrder(b);
}

/** Part 20: the citadels, units 210 to 212, around Neraka. */
export function sendCitadels(b: B): void {
  b.forLoop('unit', 210, 212, () => {
    b.slot = b.st.peek(U7 + b.unit);
    b.readSlotSquare();
    if (b.slot === 255 || b.px === 255) return;
    b.nation = 12;
    b.order = 1;
    b.tx = 40 + flag(b.unit === 211);
    b.ty = 20 + 2 * flag(b.unit === 212);
    b.assign();
  });
}

/** The routines, called through this table (so the tests reach them by name). */
export const fleets = { directFleets, directOneFleet, sendCitadels };
