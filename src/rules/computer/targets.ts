// Module B, Parts 15 and 16, written from docs/rules/objectives.md: a weakly held Whitestone
// capital (strikeWeakCapital); the next nation on the target list after the invasion's (chooseNextTarget); a key
// square's holder (findKeySquareHolder) and holding or attacking it (holdOrAttackKeySquare); and Silvanesti's, Solanthus's and
// the Clerist Tower's key squares (holdKeySquares). Every routine works on B's shared values; calls go
// through the tables `targets` and `force`, so that the tests reach them by name.

import { SL, UN } from '../../engine/state/block';
import { force } from './force';
import { type B, RX } from './routines';

const flag = (c: boolean): number => (c ? 1 : 0);

/** Part 15: the first Whitestone ally whose capital is weakly held, and what is sent there. */
export function strikeWeakCapital(b: B): void {
  const st = b.st;
  if (b.concentrate === 1) return;
  b.side = b.mover;
  b.forLoop('key', 0, 24, () => {
    b.unitNation = b.key;
    b.readNationStatus();
    if (b.status !== 1) return;
    const n = b.unitNation;
    if (n === b.invasion || n === 10 || n === 18 || n === 19) return;
    b.nation = b.key;
    b.readCapital();
    b.px = b.ox;
    b.py = b.oy;
    // The Highlord's units within 4 of the capital, then Whitestone's within 3.
    b.seer = 1;
    b.sought = 0;
    b.range = 4;
    b.searchForUnits();
    b.unitsHere = b.page(2304);
    b.seer = 0;
    b.sought = 1;
    b.range = 3;
    b.searchForUnits();
    b.workA = flag(b.key === 1 || b.key === 3 || b.key === 14);
    if (b.page(2304) === 0) {
      // No Whitestone unit within 3: the knight countries are passed over; the rest go to step 14.
      if (b.workA === 1) return;
    } else {
      // Step 8: the strength of Whitestone's units within 3, from Whitestone's list.
      b.runningSum = 0;
      b.forLoop('nearestOrCount', 0, b.page(2304) - 1, () => {
        b.slot = b.page(2305 + b.nearestOrCount);
        b.unit = st.peek(SL + 180 + b.slot);
        b.readTroops();
        b.readUnitType();
        b.workOutStrength();
        b.runningSum += b.str;
      });
      if (b.runningSum > 90) return;
      const k = b.key;
      const notListed = k === 0 || k === 5 || k === 6 || k === 7 || k === 9;
      if (!notListed && !(k >= 18 && k !== 20)) b.fallback = k;
      if (b.unitsHere === 0) {
        b.key = 30;
        return;
      }
      b.near = 0;
      b.foot = 0;
      b.leaders = 6;
      b.cut = 4;
      b.order = 1;
      b.wanted = 300;
      force.gatherForce(b);
      b.cut = 0;
    }
    // Step 14: a dragon or two (and a wizard) within reach; the loop ends after this pass.
    b.key = 30;
    b.wizardsAdded = 0;
    force.addWizardOrDragon(b);
    if (st.peek(UN + 23) === 0) force.addWizardOrDragon(b);
  });
}

/**
 * Part 16: the next nation on the list, from listPlace on, allied to Whitestone or neutral. The walk
 * has no bound of its own: the target list ends in 255 (objectives.md guarantees it), which stops it.
 */
export function chooseNextTarget(b: B): void {
  b.next = 255;
  b.nextX = 255;
  for (;;) {
    b.unitNation = b.st.peek(RX + 25 + b.listPlace);
    b.readNationStatus();
    if (b.unitNation === 255) return;
    if (b.status === 0 || b.status > 2) {
      b.listPlace += 1;
      continue;
    }
    break;
  }
  if (b.unitNation < 25) {
    b.next = b.unitNation;
    b.nation = b.next;
    b.readCapital();
    b.nextX = b.ox;
    b.nextY = b.oy;
  }
}

/** Part 16: who holds (qx, qy), into workB: 0 empty, 1 side's unit first, 2 the enemy's. */
export function findKeySquareHolder(b: B): void {
  b.got = 0;
  b.ox = b.qx;
  b.oy = b.qy;
  b.listUnitsInSquare();
  b.workB = 0;
  if (b.unitsHere === 0) return;
  b.workB = 1 + flag(b.firstSide !== b.side);
}

/** Part 16: hold a key square (workB below 2), or attack it with dragons and wizards first. */
export function holdOrAttackKeySquare(b: B): void {
  b.tries = 0;
  b.wanted = 90;
  b.order = 1;
  if (b.workB < 2) {
    b.hold = 1;
  } else {
    b.hold = 0;
    b.wanted = 500 + 75 * b.unitsHere;
    b.order = 3;
    for (;;) {
      b.tries += 1;
      if (!(b.tries < 3 + 5 * flag(b.keyHeld < 2))) break;
      force.addWizardOrDragon(b);
    }
  }
  b.key = 27;
  b.near = 6;
  force.gatherForce(b);
}

/** holdKeySquares's "hold or attack": a square held by the enemy is attacked only while keyHeld is below 2. */
function holdOrAttack(b: B): void {
  if (!(b.workB < 2 || (b.workB === 2 && b.keyHeld < 2))) b.workB = 0;
  targets.holdOrAttackKeySquare(b);
}

/** Part 16: Silvanesti's, Solanthus's and the Clerist Tower's key squares (level 4 and above). */
export function holdKeySquares(b: B): void {
  const st = b.st;
  // Silvanesti, allied to Whitestone and invaded.
  b.key = 18;
  b.unitNation = 18;
  b.readNationStatus();
  if (b.status === 1 && b.invasion === 18) {
    b.nation = 18;
    b.readCapital();
    b.qx = b.ox;
    b.qy = b.oy;
    targets.findKeySquareHolder(b);
    b.keyHeld = b.workB;
    b.qx = 49;
    b.qy = 41;
    targets.findKeySquareHolder(b);
    targets.holdOrAttackKeySquare(b);
    b.qx = 43;
    b.qy = 37;
    targets.findKeySquareHolder(b);
    holdOrAttack(b);
    b.qx = 47;
    b.qy = 41;
    targets.findKeySquareHolder(b);
    holdOrAttack(b);
  }

  // Solanthus.
  b.hold = 0;
  b.key = 19;
  b.unitNation = 19;
  b.workA = st.peek(RX + 52 + 19);
  if (b.workA !== 0) {
    b.nation = 19;
    b.readCapital();
    b.qx = b.ox;
    b.qy = b.oy;
    targets.findKeySquareHolder(b);
    b.keyHeld = b.workB;
    b.qx = 25;
    b.qy = 21;
    targets.findKeySquareHolder(b);
    if (b.workB < 2 || (b.workB === 2 && b.keyHeld < 2)) targets.holdOrAttackKeySquare(b);
  }

  // The Clerist Tower: only with a Highlord unit within 5, and unit 200 Whitestone's.
  b.px = 25;
  b.py = 15;
  b.range = 5;
  b.seer = 1;
  b.sought = 0;
  b.searchForUnits();
  if (b.page(2304) === 0) return;
  b.unit = 200;
  b.readUnitType();
  if (b.owner !== 1) return;
  b.qx = 25;
  b.qy = 15;
  b.keyHeld = 0;
  targets.findKeySquareHolder(b);
  targets.holdOrAttackKeySquare(b);
}

/** The routines, called through this table (so the tests reach them by name). */
export const targets = { strikeWeakCapital, chooseNextTarget, findKeySquareHolder, holdOrAttackKeySquare, holdKeySquares };
