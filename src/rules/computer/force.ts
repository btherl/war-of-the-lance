// Module B, Parts 10 to 13, written from docs/rules/objectives.md: adding a wizard or a dragon
// (addWizardOrDragon), the units already on the objective (keepUnitsOnObjective) and the swap (swapForStronger), gathering the force
// (gatherForce) with the Highlord's cavalry offered to Nordmaar (offerCavalryToNordmaar, offerUnitsInRange), a unit joining (joinObjective)
// and how many units are enough (workOutForceSize). Every routine works on B's shared values, and the calls
// between them go through the table `force`, so that the second half and the tests reach them by
// name.

import { fac } from '../../engine/applesoft/fac';
import { SL, UN } from '../../engine/state/block';
import { type B, TGX, U7 } from './routines';

const flag = (c: boolean): number => (c ? 1 : 0);
const isFoot = (t: number): boolean => t === 0 || t === 1 || t === 8;

/** Part 10: the nearest free wizard (unless two were added) and the nearest free dragon. */
export function addWizardOrDragon(b: B): void {
  const st = b.st;
  if (b.order === 1 && (b.key === 7 || b.key === 17)) return;
  b.tx = b.ox;
  b.ty = b.oy;
  b.forLoop('pass', flag(b.wizardsAdded > 1), 1, () => {
    b.range = 80 - b.shorten;
    b.forLoop('unit', 213 - 184 * b.pass, 215 - 179 * b.pass, () => {
      b.workA = st.peek(UN + 23);
      if (b.shorten > 0 && b.pass === 0 && (b.workA === 0 || b.bandStrength > 0)) return;
      b.slot = st.peek(U7 + b.unit);
      if (b.slot === 255) return;
      if (st.peek(TGX + b.slot) < 255 && b.key < 25) return;
      b.readSlotSquare();
      b.measureDistance();
      if (b.d < b.range) {
        b.savedValue = b.unit;
        b.range = b.d;
      }
    });
    if (b.range <= 79 - b.shorten) {
      b.unit = b.savedValue;
      b.slot = st.peek(U7 + b.unit);
      b.readTroops();
      b.readUnitType();
      b.workB = flag(b.utype === 5);
      b.dragonsAdded += b.workB * b.str;
      b.wizardsAdded += 1 - b.workB;
      b.workOutStrength();
      b.assign();
      b.got += b.str;
    }
  });
}

/** Part 11: the units of the last search that already had the objective get it back. */
export function keepUnitsOnObjective(b: B): void {
  const st = b.st;
  if (b.turn === 1) return;
  b.tx = b.ox;
  b.ty = b.oy;
  b.forLoop('loopIndex', 1, b.owns, () => {
    b.slot = b.page(2304 + b.loopIndex);
    b.readSlotSquare();
    if (b.px === 255) return;
    b.readSlotObjective();
    if (b.slotNation !== b.nation) return;
    // The type is the unit's as last set: step 4 sets unit only after this test.
    b.readUnitType();
    if ((b.utype === 5 || b.utype === 9) && b.order < 3) return;
    b.unit = st.peek(SL + b.slot + 180 * b.side);
    force.joinObjective(b);
    if (b.got >= b.wanted) b.loopIndex = 255;
  });
}

/** Part 11: the swap of the weakest on the square for the strongest next to it. */
export function swapForStronger(b: B): void {
  const st = b.st;
  force.keepUnitsOnObjective(b);
  if (b.near > 2 || b.got >= b.wanted || b.turn < 3) return;
  b.nearestOrCount = 0;
  b.tallySide = 0;
  b.tallyBand = 2;
  b.readTally();
  b.ownOnSquare = b.workB;
  b.workD = b.bandStrength;
  b.tallyBand = 1;
  b.readTally();
  b.unitsHere = b.workB;
  b.ownNextStrength = b.bandStrength;
  if (b.ownOnSquare + b.unitsHere < 2 || b.unitsHere === 0) return;

  // The weakest on the square.
  b.weakestStrength = 2048;
  b.forLoop('loopIndex', 1, b.ownOnSquare, () => {
    b.slot = b.page(2304 + b.loopIndex);
    if (b.slot === 255) return;
    b.unit = st.peek(SL + b.slot + 180 * b.side);
    b.readTroops();
    b.readUnitType();
    b.workOutStrength();
    const t = b.utype;
    if (b.str < b.weakestStrength && (isFoot(t) || t === 3 || t === 4)) {
      b.weakestStrength = b.str;
      b.weakestUnit = b.unit;
    }
  });
  if (b.weakestStrength === 2048) return;

  // The strongest next to it.
  b.strongestStrength = 0;
  b.forLoop('loopIndex', b.ownOnSquare + 1, b.ownOnSquare + b.unitsHere, () => {
    b.slot = b.page(2304 + b.loopIndex);
    if (b.slot === 255) return;
    b.unit = st.peek(SL + b.slot + 180 * b.side);
    b.readTroops();
    b.readUnitType();
    b.workOutStrength();
    if (b.str > b.strongestStrength && b.utype !== 2 && b.utype !== 6) {
      b.strongestStrength = b.str;
      b.savedValue = b.unit;
    }
  });
  if (b.strongestStrength === 0 || b.strongestStrength <= b.weakestStrength) return;

  // The swap: the strong unit takes the objective at the weak unit's square; the weak unit is
  // freed and sent to the strong unit's square.
  b.unit = b.weakestUnit;
  b.slot = st.peek(U7 + b.unit);
  b.readSlotSquare();
  b.tx = b.px;
  b.ty = b.py;
  b.unitsHere = b.order;
  b.keptNation = b.nation;
  b.unit = b.savedValue;
  b.slot = st.peek(U7 + b.unit);
  b.readSlotSquare();
  b.assign();
  b.readTroops();
  b.readUnitType();
  b.workOutStrength();
  b.got += b.str;
  b.unit = b.weakestUnit;
  b.slot = st.peek(U7 + b.unit);
  b.tx = b.px;
  b.ty = b.py;
  b.nation = 27;
  b.order = 5;
  b.assign();
  b.readSlotObjective();
  if (b.slotNation === b.key) {
    b.readTroops();
    b.readUnitType();
    b.workOutStrength();
    b.got -= b.str;
  }
  b.order = b.unitsHere;
  b.nation = b.keptNation;
}

/** Part 12: the units within 8 (8 − cut), then 20 (20 − cut), offered to the objective. */
export function gatherForce(b: B): void {
  const st = b.st;
  b.range = 8 - b.cut;
  b.passCounter = 0;
  if (b.order === 0) {
    b.unitNation = 24;
    b.readNationStatus();
    b.wanted += 75 * flag(b.status === 1);
  }
  for (;;) {
    // A pass.
    b.qx = b.ox;
    b.qy = b.oy;
    b.tx = b.ox;
    b.ty = b.oy;
    b.seer = b.enemy;
    b.sought = b.mover;
    b.side = b.mover;
    b.px = b.ox;
    b.py = b.oy;
    b.searchForUnits();
    b.nearestOrCount = b.page(2304);
    if (b.nearestOrCount !== 0) {
      if (b.key === 13 && b.order !== 1) force.offerCavalryToNordmaar(b);
      b.forLoop('loopIndex', b.passCounter, b.nearestOrCount - 1, () => {
        b.slot = b.page(2305 + b.loopIndex);
        b.unit = st.peek(SL + b.slot + 180 * b.side);
        force.joinObjective(b);
        force.workOutForceSize(b);
        b.workC = flag(b.got > b.wanted);
        if (b.got >= b.wanted) {
          const footEnough = b.foot > b.workA + (b.workB - b.workC * flag(b.near > 2));
          const leadersEnough = b.order !== 3 || b.leaders > b.workB + 1 + b.workD;
          if (footEnough && leadersEnough) {
            b.loopIndex = 255;
            b.got = b.wanted;
          }
        }
        if (b.foot === 2 && (b.key === 8 || b.key === 11 || b.key === 17 || b.hold === 1)) {
          b.loopIndex = 255;
          b.got = b.wanted;
        }
      });
      if (b.got >= b.wanted || b.cut > 0) return;
    }
    if (b.key === 8 || b.key === 11) return;
    b.range += 12;
    b.passCounter = b.nearestOrCount;
    if (b.range >= 24) return;
  }
}

/** Part 12: the Highlord's cavalry offered to Nordmaar, in three pairs. */
export function offerCavalryToNordmaar(b: B): void {
  for (const [a, last] of [[27, 28], [177, 178], [182, 184]] as const) {
    b.workA = a;
    b.workB = last;
    force.offerUnitsInRange(b);
  }
}

/**
 * Part 12: units workA to workB offered. The loop's end is worked out once, when its FOR starts
 * (the workB of then); what a pass writes to workB does not move it.
 */
export function offerUnitsInRange(b: B): void {
  const st = b.st;
  const end = b.workB;
  b.unit = b.workA;
  for (;;) {
    b.slot = st.peek(U7 + b.unit);
    b.readUnitType();
    b.readTroops();
    if (b.owner === 0 && b.str > 0) force.joinObjective(b);
    b.unit += 1;
    if (b.unit > end) return;
  }
}

/** Part 13: slot (unit) gets the objective at (tx, ty), if it is free and suitable. */
export function joinObjective(b: B): void {
  const st = b.st;
  if (st.peek(TGX + b.slot) < 255) return;
  b.readUnitType();
  const t = b.utype;
  if (t === 5 || t === 6 || t === 9 || t === 2) return;
  b.readUnitNation();
  const n = b.unitNation;
  if ((n === 5 || n === 9 || n === 22) && b.tx > 34) return;
  force.workOutForceSize(b);
  if (b.got >= b.wanted) {
    if (b.foot > b.workA + (b.workB - flag(b.got > b.wanted)) && isFoot(t)) return;
    if (b.leaders > b.workB + 1 + b.workD && t === 7) return;
  }
  b.readTroops();
  b.readFatigue();
  b.readSlotObjective();
  const weak = 50 - 20 * b.cut + flag(b.order === 3) * (50 - 4 * b.quality);
  if (b.str < weak && (isFoot(t) || t === 3 || t === 4)) return;
  b.readSlotSquare();
  b.measureDistance();
  if ((b.px > 62 && b.d > 2) || (b.px < 20 && b.py < 28 && b.d > 4)) return;
  if (b.tx === 48 && b.ty === 38 && b.py > 39) return;
  if (b.d > 2) {
    b.qx = b.px;
    b.qy = b.py;
    b.readTerrain();
    if (b.terrain === 9 || b.terrain === 15 || b.terrain === 18) return;
  }
  if (b.order === 3) {
    b.readUnitNation();
    if (b.unitNation === 0 && b.key !== 24 && b.key !== 18) return;
  }
  b.unitsHere = b.tx;
  if (b.tx === 38 && b.ty === 48 && (b.utype < 2 || b.utype > 6)) b.tx = 37;
  b.foot += flag(isFoot(b.utype));
  b.leaders += flag(b.utype === 7);
  b.workOutStrength();
  b.assign();
  b.got += b.str;
  b.tx = b.unitsHere;
}

/** Part 13: the force's size, workB, workA and workD. */
export function workOutForceSize(b: B): void {
  b.workB = flag(b.order === 0);
  b.workA = 1 + flag(b.near < 3) + flag(b.order === 3) * (2 + fac(140).divInto(b.wanted).int().st());
  b.workD = fac(10).divInto(7).mul(b.workA).int().st();
  if (b.key === 18) b.workA = 4;
}

/** The routines, called through this table (so the second half and the tests reach them by name). */
export const force = { addWizardOrDragon, keepUnitsOnObjective, swapForStronger, gatherForce, offerCavalryToNordmaar, offerUnitsInRange, joinObjective, workOutForceSize };
