// Module D's MOVE (docs/rules/movement.md, "MOVE" and "After a move"): the move's start, the
// direction wait, AUTO MOVE's direction, the step (movement-steps.md's rule, `stepRule`, with the
// phase's own stops and the paying for an allowed step), a refused step and AUTO MOVE's tries, the
// MOVE menu, ABORT, ABORT 1 SQ, the stop check and AUTO MOVE's next unit.
//
// The step's legality and cost are `stepRule`'s alone. The phase needs three more things from
// it, each asked of the rule rather than worked out again: whether the step got past the rule's
// steps 1 to 18 (the rule asked with OP 255 and not moved, which its step 19 never refuses), the
// cost then (moveCost, kept even when step 19 refuses the step), and the stop value 0, 1 or 2 (a
// stop value that is not 0 is 1 exactly when the rule, asked with OP equal to the cost and not
// moved, refuses the step).
//
// The step leaves unset the variables that movement-steps.md lists for the rule's steps 9 to 16:
// the country, natStatus and natLow, the fleet's water flag, and step 11's reload of the unit's
// fields. That is safe because no later reader takes them from the step: every piece that reads
// one of them (the country's lookup, the nation's status, the loads, the stacking count) sets it
// first, and step 11's reload gives back the values the fields already hold.

import type { Mover, SquareLook } from '../../engine/api';
import { fac } from '../../engine/applesoft/fac';
import { fixed } from '../../engine/fixes';
import type { Side, UnitType } from '../../engine/state/units';
import { mapRoutines } from '../map/routines';
import { menu, readKey } from './keys';
import {
  at, baseline, bottomLine, clearBottomLine, cursorDrawn, directionTowards, distanceToCheckpoint, listing,
  loadFort, message, normal, oneStepAway, patrolNearby, placeHere, printMenu, removeHere, restore, say, squarePlain,
  stacking, terrainAt, unitLines, windowCentred, writeMoves, writeOrders,
} from './pieces';
import { stepRule } from './steps';
import { type D, type Go, type PlaceFn, TU, U, UD } from './vars';

const SPACE = 32;
const ILLEGAL_STACKING = 'ILLEGAL STACKING!!';
const ILLEGAL_TERRAIN = 'ILLEGAL TERRAIN!!';
/** The MOVE menu's columns, by item. */
const MOVE_COLUMNS = [0, 6, 13, 25];

/** The fatigue roll: 100 × RND, stored. */
export const fatigueRoll = (r: number): number => fac(r).mul(100).st();

/** The step's `look`: DRAW.F's listing and the zone of control, with D's side. */
function lookFor(d: D): SquareLook {
  return {
    units: (x, y) => mapRoutines.unitsInSquare(d.st, d.t, x, y),
    zoc: (x, y) => mapRoutines.zoneOfControl(d.st, d.t, d.side as Side, x, y).total !== 0,
  };
}

/** The step in direction KY from (CX, CY), with the phase's stops and its paying. */
function makeStep(d: D): Go {
  // The rule's steps 1 to 3, as D leaves them in its variables.
  const x = d.CX;
  const y = d.CY;
  d.nx = d.CX;
  d.ny = d.CY;
  terrainAt(d);
  d.fromTerrain = d.terrain;
  if (oneStepAway(d, d.KY)) return 'refusedStep';
  // A fleet stopped by a patrol.
  if (d.patrol === 2) return 'moveMenu';
  // The listing of the target, at every attempt that gets here.
  listing(d);
  if (d.stackCount > 0 && d.stackSide !== d.side) return 'refusedStep';
  // Step 7's stacking, as D leaves it (the mover's type reloaded, unit and slot set back).
  stacking(d);

  const m: Mover = { side: d.side as Side, unit: d.selectedUnit, type: d.utype as UnitType, nation: d.nation, carrying: d.carrying !== 0 };
  const look = lookFor(d);
  const dir = d.KY;
  const past18 = stepRule(d.st, d.t, m, x, y, dir, 255, false, look);
  if (!past18.legal) return 'refusedStep';

  // A fleet next to an enemy patrol stops, whatever the cost.
  if (d.utype === 2) {
    if (patrolNearby(d)) {
      d.patrol = 2;
      writeOrders(d);
      return 'moveMenu';
    }
  }

  d.moveCost = past18.cost;
  let stop = 0;
  if (past18.cantStop) stop = stepRule(d.st, d.t, m, x, y, dir, past18.cost, false, look).legal ? 2 : 1;
  const r = stepRule(d.st, d.t, m, x, y, dir, d.op, d.moved !== 0, look);
  if (!r.legal || (d.distanceLeft === 1 && stop === 1)) return 'refusedStep';
  d.moveCost = r.cost;

  // Paying for the step.
  d.ctx.rndKey?.('move', d.peek(TU), d.side, d.unit);
  const roll = fatigueRoll(d.ctx.rnd());
  const gain = roll < 20 + 30 * d.mclass ? 0 : 1;
  d.moved = 1;
  d.paid = d.utype !== 9 ? d.moveCost : 0;
  d.op = d.op - d.paid;
  if (d.fatigue < 24 && d.utype !== 6 && d.utype !== 9) d.fatigue = d.fatigue + gain;
  writeMoves(d);
  d.poke(U(8) + d.unit, 0);
  d.poke(U(9) + d.unit, 63);
  d.targetX = 0;
  d.targetY = 63;
  const g = d.slot + 180 * d.side;
  const ox = d.peek(UD + 4 * g);
  const oy = d.peek(UD + 4 * g + 1);
  const to = mapRoutines.moveOneSquare(d.st, d.t, d.side as Side, d.slot, d.KY - 1);
  const s = d.scr;
  if (s) {
    s.poke(8, d.CX);
    s.poke(9, d.CY);
    s.poke(235, d.slot);
    s.poke(804, 1);
    s.poke(800, d.side);
    s.poke(799, d.KY - 1);
    s.map.movedUnit(ox, oy);
    if (d.moveChoice >= 3) s.work(750000);
  }
  d.previousX = d.CX;
  d.previousY = d.CY;
  loadFort(d);
  d.fortLevel = 0;
  d.poke(U(4) + d.unit, d.race);
  d.lastDirection = d.KY;
  d.nx = d.CX;
  d.ny = d.CY;
  if (to) {
    d.CX = to[0];
    d.CY = to[1];
  }
  d.stopValue = stop;
  if (d.moveChoice >= 3) {
    d.stepsTaken = d.stepsTaken + 1;
    d.stepsSinceCheck = d.stepsSinceCheck + 1;
    if (d.stepsSinceCheck > 3) {
      distanceToCheckpoint(d);
      d.stepsSinceCheck = 0;
      d.progressX = d.CX;
      d.progressY = d.CY;
      if (d.squaresAway < 2 || d.stepsTaken > 63) return 'moveMenu';
    }
  }
  unitLines(d);
  bottomLine(d);
  if (d.terrain === 12 && d.utype === 2) return 'moveMenu';
  return 'waitDirection';
}

/** A refused step: by hand, the direction wait again; auto-moving, the next try. */
function refusedStep(d: D): Go {
  if (d.moveChoice === 0) return 'waitDirection';
  for (;;) {
    d.refusedTries = d.refusedTries + 1;
    if (d.refusedTries > 4 || d.distanceLeft === 1 || d.moveChoice !== 3) return 'moveMenu';
    const odd = d.refusedTries - 2 * Math.floor(d.refusedTries / 2);
    const turns = Math.floor((d.refusedTries + 1) / 2);
    d.KY = d.wantedDirection + turns * (2 * odd - 1);
    if (d.KY > 8) d.KY = d.KY - 8;
    if (d.KY < 1) d.KY = 8 + d.KY;
    const opposite = (d.KY - 4) * (d.KY > 4 ? 1 : 0) + (d.KY + 4) * (d.KY < 5 ? 1 : 0);
    if (opposite !== d.lastDirection) return 'makeStep';
  }
}

/** The stop check: may the unit stay at (CX, CY)? */
function stopCheck(d: D): Go {
  d.nx = d.CX;
  d.ny = d.CY;
  listing(d);
  let m: string | undefined;
  if (d.stackCount > 10) {
    m = ILLEGAL_STACKING;
  } else {
    stacking(d);
    if (d.limitsBroken === 1 || (d.limitsBroken > 1 && fixed(d.ctx, 'stack-limits'))) m = ILLEGAL_STACKING;
    else if ((d.utype === 9 || d.utype === 3 || d.utype === 4 || d.utype === 5)
      && (d.terrain === 10 || d.terrain === 11 || d.terrain === 12)) m = ILLEGAL_TERRAIN;
  }
  if (m === undefined) {
    if (d.menuChoice === 1) return 'cursorHeading';
    if (d.menuChoice === 2) return 'findNextUnit';
    if (d.menuChoice === 3) return 'endAutoMove';
    m = ILLEGAL_STACKING;
  }
  d.messageText = m;
  say(d, m);
  message(d, m);
  d.moveChoice = 0;
  return 'abortMove';
}

export const MOVE_PLACES: Record<string, PlaceFn> = {
  // MOVE chosen: the move's start.
  *startMove(d) {
    d.moveStartX = d.CX;
    d.moveStartY = d.CY;
    return 'prepareMove';
  },
  *prepareMove(d) {
    d.natLow = 0;
    d.moveCost = 0;
    d.paid = 0;
    d.moveChoice = 0;
    d.distanceLeft = 5;
    bottomLine(d);
    if (d.terrain === 12) return 'findMovementClass';
    return 'waitDirection';
  },
  // The direction wait, by hand.
  *waitDirection(d) {
    if (d.moveChoice === 0) {
      d.keyMode = 2;
      yield* readKey(d, () => ({ kind: 'direction', x: d.CX, y: d.CY }));
      d.wantedDirection = d.KY;
      if (d.KY === SPACE) {
        d.destX = d.CX;
        d.destY = d.CY;
        return 'moveMenu';
      }
    }
    return 'autoDirection';
  },
  // Auto-moving: the direction towards the destination, and the ends.
  *autoDirection(d) {
    if (d.moveChoice === 3) {
      directionTowards(d);
      d.distanceLeft = d.squaresAway;
      if (d.squaresAway === 0 || d.op === 0) return 'moveMenu';
    }
    return 'setStepKey';
  },
  *setStepKey(d) {
    d.refusedTries = 0;
    d.KY = d.wantedDirection;
    return 'makeStep';
  },
  *makeStep(d) {
    return makeStep(d);
  },
  *refusedStep(d) {
    return refusedStep(d);
  },
  // The MOVE menu.
  *moveMenu(d) {
    if (d.stopValue === 1) return 'startStopCheck';
    clearBottomLine(d);
    const n = 4 - d.stopValue;
    yield* menu(d, {
      title: 'MOVE',
      options: () => Array.from({ length: n }, (_, i) => d.menuText(27 + i)),
      count: n,
      rowLength: n,
      get: () => d.moveChoice,
      set: (v) => { d.moveChoice = v; },
      draw: (i) => {
        at(d, 24, 1 + MOVE_COLUMNS[i]!);
        printMenu(d, i + 27);
        normal(d);
      },
    });
    return 'moveMenuChoice';
  },
  *moveMenuChoice(d) {
    squarePlain(d, d.destX, d.destY);
    d.menuChoice = 1;
    switch (d.moveChoice) {
      case 0: return 'findMovementClass';
      case 1: return 'abortMove';
      case 2: return 'abortOneSquare';
      default: return 'startAutoMove';
    }
  },
  // ABORT.
  *abortMove(d) {
    removeHere(d);
    restore(d);
    placeHere(d);
    baseline(d);
    windowCentred(d);
    d.menuChoice = 0;
    return 'enterUnitMenu';
  },
  // ABORT 1 SQ.
  *abortOneSquare(d) {
    removeHere(d);
    d.CX = d.previousX;
    d.CY = d.previousY;
    d.op = d.op + (fixed(d.ctx, 'abort-refund') ? d.paid : d.moveCost);
    writeMoves(d);
    placeHere(d);
    cursorDrawn(d);
    return 'prepareMove';
  },
  // The stop check, from EXIT in the unit menu or a move ended where the unit can't stay.
  *startStopCheck(d) {
    d.menuChoice = 1;
    return 'stopCheck';
  },
  *stopCheck(d) {
    return stopCheck(d);
  },
  // AUTO MOVE.
  *startAutoMove(d) {
    d.menuChoice = 3;
    return 'stopCheck';
  },
  *endAutoMove(d) {
    d.nx = d.moveStartX;
    d.ny = d.moveStartY;
    listing(d);
    if (d.stackCount > 0) return 'selectUnit';
    d.CX = d.moveStartX;
    d.CY = d.moveStartY;
    windowCentred(d);
    return 'cursorHeading';
  },
};
