// Module C's Parts 16 and 17, written from docs/rules/computer-moves.md: a fleet's loading and
// unloading, run from Part 14 with job 1 (load) or 2 (unload).
//
// Part 16 (startLoading) clears the cargo list and lists the units aboard (listCargo). To load, it looks for the
// Highlord's units near the fleet and takes aboard the first foot unit within search distance 1
// (findLoaders, takeAboard), or waits east of column 63 or at (39, 24) with fewer than 3 to take, or while a
// unit is 2 to 4 away; then it goes on at Part 10's measureAgain towards the landing, or waits at Part 13's
// endWithRedraw (finishLoading).
//
// Part 17 (unloadCargo) puts down the first unit listed on the fleet's square or the first neighbour it may
// stand on, in the side's first free slot (checkLandingSquare, findFreeSlot, tryLandingSquare, putCargoDown), and goes on at Part 13's
// endOfMove. A failure (no square, or no free slot with a slot of 256 or more) puts back every value
// copied when the unloading began when the `cargo-slot` fix is on (always for the slot), and keeps
// them, the cargo's, when it is off.
//
// Calls go through the table `cargo`, so that the tests reach them by name.

import { fixed } from '../../engine/fixes';
import { SL, TU, UD } from '../../engine/state/block';
import type { FleetPlace } from './moves-hooks';
import { regions } from './moves-regions';
import { type C, U2, U3, U7, U8, U9, flag } from './moves-routines';

export const cargo = {
  /** Part 16: loading, or unloading through Part 17 (job 2). */
  startLoading(c: C): FleetPlace {
    c.forLoop('workB', 0, 9, () => {
      c.st.poke(TU + 252 + c.workB, 255);
    });
    c.flierCarrier = flag(c.utype === 3 || c.utype === 4);
    c.fleetMoved = c.moved;
    c.fleet = c.mover;
    cargo.listCargo(c);
    if (c.job === 2) return cargo.unloadCargo(c);
    c.searchFromSide = 1;
    c.searchForSide = 0;
    c.searchReach = 4;
    c.searchFromSquare();
    c.workB = c.page(2304);
    c.far = 0;
    if (c.workB > 0) c.far = c.page(2432 + c.workB);
    c.searchReach = 1;
    c.searchFromSquare();
    c.workD = flag(c.page(2304) > 0);
    if (c.workD !== 0) findLoaders(c);
    // finishLoading.
    c.unit = c.fleet;
    c.readOrders();
    c.slot = c.uslot;
    c.readUnit();
    if (c.far > 1) return 'endWithRedraw';
    c.tx = c.landX;
    c.ty = c.landY;
    regions.chooseRegion(c);
    return 'measureAgain';
  },

  /** Part 16, step 2: the units aboard the fleet (mover) listed from TU+252. */
  listCargo(c: C): void {
    c.cargoBig = 0;
    c.cargoN = 0;
    if (c.carrying === 0) return;
    c.forLoop('unit', 0, 254, () => {
      c.readNation();
      if (c.carrying === 0 || c.st.peek(U8 + c.unit) !== c.mover) return;
      c.readType();
      if (c.utype >= 2 && c.utype <= 6) return;
      c.st.poke(TU + 252 + c.cargoN, c.unit);
      c.cargoBig = c.cargoBig + flag(c.utype < 2 || c.utype === 8);
      c.cargoN = c.cargoN + 1;
    });
    c.unit = c.mover;
    c.readNation();
    c.readType();
  },

  /** Part 17: the unloading of the first unit listed. */
  unloadCargo(c: C): FleetPlace {
    const fixOn = fixed(c.ctx, 'cargo-slot');
    const copy = c.copyValues();
    c.searchReach = 1;
    c.fx = c.x;
    c.fy = c.y;
    c.redrawSquare();
    c.unit = c.st.peek(TU + 251 + c.searchReach);
    c.readOrders();
    c.slot = c.uslot;
    c.readUnit();
    c.nb = 0;
    c.x = c.fx;
    c.y = c.fy;
    c.qx = c.fx;
    c.qy = c.fy;
    while (!tryLandingSquare(c)) {
      // tryNextLandingSquare.
      if (!nextSquare(c)) {
        if (fixOn) c.putBack(copy);
        return 'endOfMove';
      }
    }
    // putCargoDown.
    c.x = c.qx;
    c.y = c.qy;
    cargo.findFreeSlot(c);
    if (c.slot >= 256) {
      c.putBack(copy);
      return 'endOfMove';
    }
    c.readOrders();
    c.pokeLow(UD + 4 * c.entry + 2, c.ay + 64 + 17 * c.side);
    c.st.poke(U9 + c.unit, 63);
    c.placeUnitOnSquare(c.qx, c.qy);
    c.ctx.screen?.call(3531);
    c.st.poke(SL + c.slot + 180 * c.side, c.unit);
    c.st.poke(U7 + c.unit, c.slot);
    c.st.poke(U3 + c.unit, c.nation + 32 * c.patrol);
    c.st.poke(U8 + c.unit, 0);
    c.workB = c.op + 64 * c.moved;
    if (c.fleetMoved === 1 && c.utype < 9) c.workB = 64;
    c.st.poke(U2 + c.unit, c.workB);
    c.st.poke(TU + 251 + c.workD, 255);
    c.unit = c.mover;
    c.slot = c.st.peek(U7 + c.unit);
    c.readUnit();
    c.st.poke(U3 + c.unit, c.nation + 32 * c.patrol);
    c.carrying = 0;
    return 'endOfMove';
  },

  /** A square (qx, qy) a unit may not be put down on: workB 1. */
  checkLandingSquare(c: C): void {
    c.readTerrain();
    const t = c.terrain;
    c.workB = flag(t === 3 || t === 5 || t === 7 || t === 10 || t === 11 || t === 12 || t === 15 || t > 18);
    c.checkMountainNation();
    if (c.terrain === 3 && c.workA === 1) c.workB = 0;
  },

  /** The side's first free slot into slot (with none, workA as last set). */
  findFreeSlot(c: C): void {
    c.forLoop('slot', 0, 179 - 20 * c.side, () => {
      c.readSlotSquare();
      if (c.x === 255) {
        c.workA = c.slot;
        c.slot = 199;
      }
    });
    c.slot = c.workA;
  },
};

/** Part 16, step 5: the Highlord's units within 1 taken (findLoaders), and the first loaded (takeAboard) or the wait. */
function findLoaders(c: C): void {
  c.passedValue = c.nation;
  c.workE = c.utype;
  c.n = c.page(2304);
  c.loopCounter = 0;
  c.forLoop('workD', 0, c.n - 1, () => {
    c.slot = c.page(2305 + c.workD);
    c.unit = c.st.peek(SL + c.slot + 180 * c.side);
    c.readType();
    if (c.utype < 2 || c.utype === 8) {
      c.pages.poke(0x0901 + c.loopCounter, c.unit);
      c.loopCounter = c.loopCounter + 1;
    }
  });
  if (c.loopCounter === 0) return;
  if (c.loopCounter < 3 && (c.x > 63 || (c.x === 39 && c.y === 24))) {
    c.far = 2;
    return;
  }
  // takeAboard.
  c.workD = 1;
  c.redrawSquare();
  c.unit = c.page(2305);
  c.slot = c.st.peek(U7 + c.unit);
  c.readUnit();
  c.showWindow();
  c.readOrders();
  c.readSlotSquare();
  c.pokeLow(U9 + c.unit, c.st.peek(UD + 4 * c.entry + 2) - 64 - 17 * c.side);
  c.removeUnitFromSquare();
  c.ctx.screen?.call(3531);
  c.st.poke(U7 + c.unit, 255);
  c.st.poke(SL + c.slot + 180 * c.side, 255);
  c.st.poke(TU + 252 + c.cargoN, c.unit);
  c.st.poke(U3 + c.unit, c.nation + 128 + 32 * c.patrol);
  c.st.poke(U8 + c.unit, c.mover);
  c.readType();
  c.unit = c.mover;
  c.slot = c.st.peek(U7 + c.unit);
  c.readUnit();
  c.st.poke(U3 + c.unit, c.nation + 128 + 32 * c.patrol);
  c.far = 0;
}

/** Part 17, step 3 (tryNextLandingSquare): the next neighbour of the fleet on the map into (qx, qy); false: none left. */
function nextSquare(c: C): boolean {
  for (;;) {
    if (c.flierCarrier === 1) return false;
    c.redrawSquare();
    c.nb = c.nb + 1;
    if (c.nb > 8) return false;
    c.workA = c.nb + 15;
    c.x = c.fx;
    c.y = c.fy;
    c.findNeighbour();
    if (c.workB !== 1) return true;
  }
}

/** Part 17, step 4 (tryLandingSquare): whether the cargo (unit) may be put down on (qx, qy). */
function tryLandingSquare(c: C): boolean {
  cargo.checkLandingSquare(c);
  if (c.workB === 1 && c.terrain !== 5 && c.terrain !== 15) return false;
  c.listUnitsInSquare();
  if ((c.n > 0 && c.sqSide !== c.side) || c.n === 10) return false;
  c.mover = c.unit;
  c.checkStacking();
  c.mover = c.fleet;
  if (c.over === 1) return false;
  c.findCountry();
  if (c.country !== 27) {
    c.workA = c.nation;
    c.nation = c.country;
    c.readNationStatus();
    c.nation = c.workA;
    if (c.status === 2) return false;
  }
  return true;
}
