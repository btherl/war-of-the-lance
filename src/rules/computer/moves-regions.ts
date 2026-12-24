// Module C's Part 15, written from docs/rules/computer-moves.md: a fleet's sea region. chooseRegion picks the
// region to head for (goal) from the landing square B left and its country, then goes on into chooseNextSquare,
// which gives the fleet its target: the landing in the goal region when it is less than 2 farther
// than the region's square (as measureLandingDistance measures it), otherwise its region's square, or the next
// region's once it is within 1 of it, the region number moving one towards the goal; an empty fleet
// near a target outside the goal region keeps it until it has had its region's square this move. The
// fleet's region (item) is written back into U1 with the low byte, and its target into its slot's.
// Calls go through the table `regions`, so that the tests reach them by name.

import { type C, U1, flag } from './moves-routines';

export const regions = {
  /** A region's square (workA the region) into tx, ty. */
  findRegionSquare(c: C): void {
    switch (c.workA) {
      case 0:
        [c.tx, c.ty] = [49, 46];
        break;
      case 1:
        [c.tx, c.ty] = [65, 35];
        break;
      case 2:
        [c.tx, c.ty] = [63, 10 + 3 * flag(c.x > 10)];
        break;
      case 3:
        [c.tx, c.ty] = [51, 1];
        break;
      case 4:
        [c.tx, c.ty] = [37, 1];
        break;
      case 5:
        [c.tx, c.ty] = [24, 4];
        break;
      case 6:
        [c.tx, c.ty] = [17, 4];
        break;
      case 7:
        [c.tx, c.ty] = [20, 29];
        break;
      default:
        [c.tx, c.ty] = [27, 29];
    }
  },

  /** The distance from the landing to (tx, alwaysZero). */
  measureLandingDistance(c: C): void {
    c.workB = Math.abs(c.landX - c.tx);
    c.workA = Math.abs(c.landY - c.alwaysZero);
    c.dist = c.workB;
    if (c.workB < c.workA) c.dist = c.workA;
  },

  /** The region to head for, from the landing; then chooseNextSquare. */
  chooseRegion(c: C): void {
    c.qx = c.landX;
    c.qy = c.landY;
    c.findCountry();
    const k = c.country;
    if (Math.abs(c.landX - 25) < 3 && Math.abs(c.landY - 35) < 3) c.goal = 8;
    else if ((Math.abs(c.landX - 15) < 3 && Math.abs(c.landY - 21) < 3) || k === 27) c.goal = 6;
    else {
      c.goal = 7 * flag(k === 1) + 2 * flag(k === 2 || k === 8 || k === 11) + 3 * flag(k === 13) + 5 * flag(k === 15) +
        6 * flag(k === 3 || k === 4 || k === 14);
    }
    regions.chooseNextSquare(c);
  },

  /** The fleet's next square (item its region). */
  chooseNextSquare(c: C): void {
    c.ax = c.landX;
    c.ay = c.landY;
    c.measureDistance();
    c.workD = c.dist;
    if (c.item === 6 && c.workD >= 5 && !(c.x === 5 && c.y === 16)) {
      if (Math.abs(c.x - 17) < 3 && Math.abs(c.y - 4) < 3 && c.landX < 18) {
        c.tx = 5;
        c.ty = 16;
      }
      if (c.x < 14) {
        c.tx = 5;
        c.ty = 16;
      }
    }
    if (c.goal === c.item && !(c.carrying === 0 && c.tx === 15 && c.ty === 22 && c.landX !== 15 && c.landY !== 22)) {
      // testGoalRegion.
      c.ax = c.landX;
      c.ay = c.landY;
      c.measureDistance();
      c.workD = c.dist;
      c.workA = c.item;
      regions.findRegionSquare(c);
      regions.measureLandingDistance(c);
      c.regionDist = c.dist;
      c.ax = c.tx;
      c.ay = c.ty;
      c.measureDistance();
      if (c.workD < c.regionDist + 2) {
        c.tx = c.landX;
        c.ty = c.landY;
      }
    } else if (!testNearTarget(c)) {
      // headForRegion.
      c.workA = c.item;
      regions.findRegionSquare(c);
      c.ax = c.tx;
      c.ay = c.ty;
      c.measureDistance();
      c.regionSet = 1;
      if (c.dist <= 1) {
        c.workA = c.item - flag(c.goal < c.item) + flag(c.goal > c.item);
        regions.findRegionSquare(c);
        c.item = c.workA;
      }
    }
    // writeFleetTarget.
    c.keptItem = c.item;
    c.readTroops();
    c.item = c.keptItem;
    c.pokeLow(U1 + c.unit, c.item + 128 * c.workA + 15 * c.quality);
    c.writeTarget();
    c.readTargetDistance();
    c.ax = c.tx;
    c.ay = c.ty;
    c.qx = c.x;
    c.qy = c.y;
  },
};

/** Step 4: an empty fleet within 3 of its target keeps it while regionSet is 0 (true: go to step 6). */
function testNearTarget(c: C): boolean {
  if (c.carrying === 1) return false;
  c.ax = c.tx;
  c.ay = c.ty;
  c.measureDistance();
  c.qx = c.x;
  c.qy = c.y;
  c.readTerrain();
  return c.dist < 4 && c.regionSet === 0;
}
