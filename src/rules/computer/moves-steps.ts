// Module C's unit move, written from docs/rules/computer-moves.md: Part 8 (a unit's move begins),
// Part 10 (before each step), Part 11 (the direction and the other tries), Part 12 (one step) and
// Part 13 (the end of a unit's move). Part 9 and Part 14, with chooseRegion, are the second half's
// (moves-hooks.ts). Each label of the doc is a place: a step that runs from it and gives the place
// the move goes on at, until the move is over ('done'). Calls go through the table `moveSteps`, so
// that the tests reach them by name.

import { NA, UD } from '../../engine/state/block';
import type { Side } from '../../engine/state/units';
import { mapRoutines } from '../map/routines';
import { type Place, secondHalf } from './moves-hooks';
import { type C, U2, U4, U6, U7, U8, U9, flag, randomDirection, times } from './moves-routines';

type Step = (c: C) => Place;

export const moveSteps: Record<Exclude<Place, 'done'>, Step> & { moveUnit(c: C): void; goOn(c: C, from: Place): void } = {
  // ---- Part 8: a unit's move begins ----

  /** The move of unit, from its start to its end. */
  moveUnit(c: C): void {
    const scr = c.ctx.screen;
    if (scr) scr.mark(0x58c3);
    c.mover = c.unit;
    c.country = 0;
    c.zocHere = 0;
    c.zocNext = 0;
    c.regionSet = 0;
    c.cantStop = 0;
    c.stuck = 0;
    c.slot = c.st.peek(U7 + c.unit);
    c.steps = 0;
    c.four = 0;
    c.lastDir = 20;
    c.retried = 0;
    c.arrived = 0;
    c.kept = 0;
    c.readUnit();
    c.readTargetDistance();
    c.tx = c.ax;
    c.ty = c.ay;
    if (c.utype === 2) {
      secondHalf.chooseRegion(c);
    } else if (c.dist === 0) {
      c.makeWaypointTarget();
      if (c.dist === 0) return;
    }
    // chooseClass.
    c.cls = 2 * flag(c.utype === 2) + flag(c.utype > 2 && c.utype < 7) + 3 * flag(c.utype === 9);
    if (c.op === 0) return;
    c.backX = c.x;
    c.backY = c.y;
    c.fourX = c.x;
    c.fourY = c.y;
    c.retries = 0;
    c.st.poke(U2 + c.unit, c.op);
    c.showWindow();
    if (c.utype === 5 || c.utype === 7 || c.utype === 9) secondHalf.chooseOwnTarget(c);
    moveSteps.goOn(c, 'afterStep');
  },

  /** The places in turn, from `from`, until the move is over. */
  goOn(c: C, from: Place): void {
    let p = from;
    while (p !== 'done') p = moveSteps[p](c);
  },

  // ---- Part 10: before each step ----

  afterStep(c: C): Place {
    c.qx = c.x;
    c.qy = c.y;
    c.checkZoneOfControl();
    c.zocHere = c.workA;
    c.ax = c.tx;
    c.ay = c.ty;
    c.measureDistance();
    if (c.op === 0) return 'endOfMove';
    if (c.utype === 2) return secondHalf.moveFleet(c);
    return 'measureAgain';
  },

  measureAgain(c: C): Place {
    c.measureDistance();
    if (c.dist > 0) return 'checkZone';
    return 'goForWaypoint';
  },

  goForWaypoint(c: C): Place {
    c.makeWaypointTarget();
    if (c.dist === 0) return 'endOfMove';
    return 'checkZone';
  },

  checkZone(c: C): Place {
    c.tempB = flag(c.zocHere === 1);
    c.tempA = flag(c.op < 4);
    c.tempC = times(c, 100);
    c.tempC = flag(c.tempB === 1 && (c.tempA === 1 || c.tempC > 30));
    if (c.tempC === 1 && c.stuck === 0) return 'inEnemyZone';
    if (c.dist > 1) return 'chooseDirection';
    return 'nextToTarget';
  },

  /** In an enemy's zone of control. */
  inEnemyZone(c: C): Place {
    c.measureDistance();
    c.tempB = flag(c.dist > 3);
    c.tempC = flag(c.utype === 5 || c.utype === 9 || c.utype === 1);
    c.tempA = times(c, 10);
    if (c.tempB === 1 && (c.tempC === 1 || c.tempA > 5)) return 'chooseDirection';
    return 'endOfMove';
  },

  /** Next to the target. */
  nextToTarget(c: C): Place {
    c.qx = c.tx;
    c.qy = c.ty;
    c.over = 0;
    c.listUnitsInSquare();
    c.workA = 1 + flag(c.n > 0 && c.sqSide === c.side) + 2 * flag(c.n > 0 && c.sqSide !== c.side);
    if (c.workA === 1) return 'chooseDirection';
    if (c.workA === 2) {
      c.checkStacking();
      if (c.over === 1 && c.zocHere === 0) return 'tryKeptDirection';
    }
    return 'targetOccupied';
  },

  /** Another square next to the target. */
  targetOccupied(c: C): Place {
    c.workD = 0;
    c.tempA = flag(c.op < 5);
    c.tempC = flag(c.utype === 5 || c.utype === 7);
    c.tempB = times(c, 10);
    c.tempB = flag(c.tempA === 1 || (c.tempC === 1 && c.tempB > 13 - c.utype));
    if (c.tempB === 1 || c.utype === 9) return 'endOfMove';
    return 'pickNeighbourTarget';
  },

  /** A random neighbour of the target as the new target (pickNeighbourTarget, then tryRandomTargetNeighbour repeatedly). */
  pickNeighbourTarget(c: C): Place {
    c.passedValue = c.x;
    c.workE = c.y;
    c.x = c.tx;
    c.y = c.ty;
    for (;;) {
      c.dir = randomDirection(c);
      c.workD = c.workD + 1;
      c.workA = c.dir + 15;
      c.findNeighbour();
      if (c.passedValue !== c.qx && c.workE !== c.qy) {
        c.readSlotSquare();
        c.tx = c.qx;
        c.ty = c.qy;
        c.qx = c.x;
        c.qy = c.y;
        c.writeTarget();
        c.pokeLow(U8 + c.unit, c.tx);
        c.pokeLow(U9 + c.unit, c.ty);
        return 'chooseDirection';
      }
      if (c.workD > 8) {
        c.readSlotSquare();
        return 'endOfMove';
      }
    }
  },

  // ---- Part 11: the direction and the other tries ----

  chooseDirection(c: C): Place {
    c.readTargetDistance();
    c.findHeading();
    c.dir = c.heading;
    for (let i = 0; i <= 7; i += 1) c.st.poke(NA + 610 + i, i);
    c.st.poke(NA + 610, 12);
    return 'tryDirection';
  },

  tryDirection(c: C): Place {
    c.cost = 0;
    c.qx = c.x;
    c.qy = c.y;
    c.tries = 0;
    return 'stepInDirection';
  },

  /** A neutral country. */
  inNeutralCountry(c: C): Place {
    c.workE = c.country;
    c.qx = c.tx;
    c.qy = c.ty;
    c.findCountry();
    if (c.workE === c.country) return 'endOfMove';
    return 'stepBlocked';
  },

  /** The step costs more than the OP left. */
  costsTooMuch(c: C): Place {
    if (c.zocHere + c.zocNext === 2 && c.op < 5) return 'endOfMove';
    return 'stepBlocked';
  },

  /** Blocked. */
  stepBlocked(c: C): Place {
    c.ax = c.tx;
    c.ay = c.ty;
    c.readTargetDistance();
    if (c.dist === 1 && c.stuck === 0) return 'tryKeptDirection';
    c.checkZoneOfControl();
    if (c.retried === 0 && c.lastDir < 9 && c.workA === 0 && c.retries < 2) {
      c.retried = 1;
      c.dir = c.lastDir;
      c.retries = c.retries + 1;
      return 'stepInDirection';
    }
    return 'tryNextDirection';
  },

  /** The next preference. */
  tryNextDirection(c: C): Place {
    c.workD = 0;
    c.workA = 12;
    c.tries = c.tries + 1;
    if (c.tries > 4) return 'tryKeptDirection';
    do {
      c.workB = c.st.peek(NA + 610 + c.workD);
      if (c.workB < c.workA) {
        c.workA = c.workB;
        c.workC = c.workD;
      }
      c.workD = c.workD + 1;
    } while (c.workD < 7);
    if (c.workA === 12) return 'tryKeptDirection';
    c.st.poke(NA + 610 + c.workC, 12);
    c.dir = c.st.peek(NA + 546 + 8 * (c.heading - 1) + c.workC);
    return 'tryDirection';
  },

  tryKeptDirection(c: C): Place {
    if (c.kept > 0 && c.tries < 6) {
      c.dir = c.kept;
      c.tries = 10;
      return 'stepInDirection';
    }
    if (c.arrived === 0) return 'goForWaypoint';
    return 'endOfMove';
  },

  // ---- Part 12: one step ----

  stepInDirection(c: C): Place {
    c.qx = c.x;
    c.qy = c.y;
    c.readTerrain();
    c.fromTerrain = c.terrain;
    c.workA = c.dir + 15;
    c.findNeighbour();
    c.zocNext = c.zocHere;
    if (c.workB === 1) {
      c.qx = c.x;
      c.qy = c.y;
      return 'stepBlocked';
    }
    if (Math.abs(c.dir - c.lastDir) === 4) return 'stepBlocked';
    c.workD = 0;
    c.listUnitsInSquare();
    c.cantStop = 0;
    if (c.n !== 0 && c.sqSide !== c.side) return 'stepBlocked';
    c.checkStacking();
    if (c.over === 1 || c.n > 9) c.cantStop = 1;
    if (c.stuck + c.cantStop === 2 && c.kept === 0) {
      c.kept = c.dir;
      return 'tryNextDirection';
    }
    if (c.utype === 2 && (c.terrain === 12 || c.water === 0)) return 'stepBlocked';
    c.workE = flag(c.terrain > 9 && c.terrain < 13 && c.utype !== 2);
    if (c.cls === 0 && (c.workE === 1 || (c.terrain === 7 && c.fleets === 0) || c.terrain > 18)) return 'stepBlocked';
    c.findCountry();
    if (c.country !== 27) {
      if (c.country === 25) {
        if (c.st.peek(U6 + 200) >= 2) return 'stepBlocked';
      } else {
        c.nation = c.country;
        c.readNationStatus();
        c.readNation();
        if (c.status === 2 && (c.utype !== 2 || c.terrain !== 10)) return 'inNeutralCountry';
      }
    }
    // checkNextZone.
    c.checkZoneOfControl();
    c.zocNext = c.workA;
    if ((c.utype === 9 || c.cls === 1) && c.workE === 1) c.cantStop = 1;
    c.checkMountainNation();
    if (c.terrain === 3 && c.cls === 0 && c.workA === 0) return 'stepBlocked';
    const f = c.fromTerrain;
    const t = c.terrain;
    if ((f === 15 && t !== 5 && t !== 6) || (f === 5 && t !== 15 && t !== 6)) return 'stepBlocked';
    if ((t === 15 && f !== 5 && f !== 6) || (t === 5 && f !== 15 && f !== 6)) return 'stepBlocked';
    if (c.utype === 2) {
      c.findEnemyFleetBeside();
      if (c.workD === 1) {
        c.readNation();
        c.patrol = 2;
        c.writeNation();
        return 'endOfMove';
      }
    }
    // workOutCost: the cost.
    const forest = c.nation === 2 || c.nation === 4 || c.nation === 16 || c.nation === 18;
    c.cost = 1 + flag(c.cls === 0 && c.terrain === 2 && !forest) + 3 * flag(c.zocHere + c.zocNext === 2);
    if ((c.utype === 3 || c.utype === 4) && c.carrying === 1) c.cost = c.cost + 1;
    if (c.cost > c.op) {
      c.cost = c.op;
      if (c.moved === 1) return 'costsTooMuch';
    }
    // makeStep: the move.
    c.moved = 1;
    c.op = c.op - c.cost * flag(c.utype !== 9);
    c.st.poke(U2 + c.unit, 64 + c.op);
    const e = UD + 4 * (c.slot + 180 * c.side);
    const ox = c.st.peek(e);
    const oy = c.st.peek(e + 1);
    const to = mapRoutines.moveOneSquare(c.st, c.t, c.side as Side, c.slot, c.dir - 1);
    const scr = c.ctx.screen;
    if (scr) {
      scr.poke(8, c.x);
      scr.poke(9, c.y);
      scr.poke(235, c.slot);
      scr.poke(804, 1);
      scr.poke(800, c.side);
      scr.poke(799, c.dir - 1);
      scr.map.movedUnit(ox, oy);
      scr.work(380000);
    }
    c.readRace();
    c.st.poke(U4 + c.unit, c.race);
    c.stuck = c.cantStop;
    c.lastDir = c.dir;
    c.qx = c.x;
    c.qy = c.y;
    if (to) [c.x, c.y] = to;
    c.retried = 0;
    if (c.stuck === 0) {
      c.backX = c.x;
      c.backY = c.y;
    }
    c.steps = c.steps + 1;
    c.four = c.four + 1;
    if (c.four > 3) {
      c.measureProgress();
      c.four = 0;
      c.fourX = c.x;
      c.fourY = c.y;
      if (c.dist < 2 || c.steps > 63) return 'endOfMove';
    }
    return 'afterStep';
  },

  // ---- Part 13: the end of a unit's move ----

  endOfMove(c: C): Place {
    if (c.stuck !== 1) return 'endWithRedraw';
    return 'goBackToStop';
  },

  /** The square redrawn; the move is over. */
  endWithRedraw(c: C): Place {
    c.redrawSquare();
    return 'done';
  },

  /** Back to the last square where the unit could stop; the move is over. */
  goBackToStop(c: C): Place {
    c.ax = c.backX;
    c.ay = c.backY;
    c.measureDistance();
    c.op = c.op + c.dist;
    if (c.op > 60) c.op = 60;
    c.st.poke(U2 + c.unit, c.op + 64 * c.moved);
    c.removeUnitFromSquare();
    c.x = c.backX;
    c.y = c.backY;
    c.placeUnitOnSquare();
    return 'done';
  },
};
