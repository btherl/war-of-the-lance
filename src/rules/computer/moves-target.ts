// Module C's Part 9, written from docs/rules/computer-moves.md: a dragon's, leader's or wizard's own
// target (chooseOwnTarget), run from Part 8, step 9, before the unit's first step. The unit's target becomes a
// random empty neighbour of the target (or of the nearest Highlord unit to it), or the last tried
// after 12 tries; next to a target holding its own side's units with more than 4 neighbours on the
// map, its own square, seven times in ten; the nearest Highlord unit's square, when that unit is more
// than 3 from the target and its square not full; or it stays as it was. Every way through writeOwnTarget
// writes the target and the waypoint (U8, U9) of unit as last set. The steps' labels are the doc's;
// each way goes on at the label it names, and Part 9 then returns to Part 8, step 10.

import { SL } from '../../engine/state/block';
import { type C, U7, U8, U9, flag, randomDirection, times } from './moves-routines';

type Way = 'weighSearchDistance' | 'tryRandomNeighbours' | 'writeOwnTarget' | 'restoreMover';

/** Part 9: the target of a dragon, a leader or a wizard (unit = mover). */
export function chooseOwnTarget(c: C): void {
  c.workD = flag(c.tx === 48 && c.ty === 38);
  if (c.workD === 1 && c.utype !== 5) return;
  c.loopCounter = 0;
  if (c.utype === 7 && (c.tx !== c.st.peek(U8 + c.unit) || c.ty !== c.st.peek(U9 + c.unit))) return;
  c.searchFromSide = 1;
  c.searchForSide = 0;
  c.x = c.tx;
  c.y = c.ty;
  c.qx = c.x;
  c.qy = c.y;
  c.listUnitsInSquare();
  let way: Way = 'weighSearchDistance';
  if (c.n === 0) way = 'restoreMover';
  else if (c.workD === 1) way = 'tryRandomNeighbours';
  else if (c.dist === 1) c.pages.poke(2433, 1);
  else way = nearest(c);
  if (way === 'weighSearchDistance') way = weighSearchDistance(c);
  if (way === 'tryRandomNeighbours') tryRandomNeighbours(c);
  if (way !== 'restoreMover') writeOwnTarget(c);
  // restoreMover.
  c.unit = c.mover;
  c.slot = c.st.peek(U7 + c.unit);
  c.readSlotSquare();
}

/** Step 7: the nearest Highlord unit to the target, seen by side 1, within 11. */
function nearest(c: C): Way {
  c.searchReach = 11;
  c.searchFromSquare();
  if (c.page(2304) === 0) return 'restoreMover';
  c.slot = c.page(2305);
  if (c.slot === 255) return 'restoreMover';
  c.unit = c.st.peek(SL + c.slot);
  c.readSlotSquare();
  c.qx = c.x;
  c.qy = c.y;
  c.passedValue = c.page(2433);
  if (c.passedValue > 3) {
    c.listUnitsInSquare();
    c.checkStacking();
    if (c.over === 0) return 'writeOwnTarget';
  }
  return 'weighSearchDistance';
}

/** Step 8: with passedValue below 2, from the target; with 0, the target kept. */
function weighSearchDistance(c: C): Way {
  if (c.passedValue < 2) {
    c.x = c.tx;
    c.y = c.ty;
    if (c.passedValue === 0) return 'writeOwnTarget';
  }
  return weighNeighbours(c);
}

/** Step 9: the neighbours of (x, y) on the map counted with the last listing, and a draw. */
function weighNeighbours(c: C): Way {
  c.workE = 0;
  c.forLoop('dir', 1, 8, () => {
    c.workA = c.dir + 15;
    c.findNeighbour();
    if (c.workB === 0) {
      c.tempB = flag(c.n > 0);
      c.workE = c.workE + flag(c.tempB === 1 && c.sqSide === c.side);
    }
  });
  c.tempB = flag(c.workE > 4);
  c.tempA = times(c, 10);
  c.workB = flag(c.tempB === 1 && c.tempA > 3);
  c.tempA = flag(c.dist === 1);
  if (c.tempA === 1 && c.workB === 1) {
    c.readSlotSquare();
    return 'writeOwnTarget';
  }
  if (c.workB === 1) return 'restoreMover';
  return 'tryRandomNeighbours';
}

/** Step 10: a random empty neighbour of (x, y) into (x, y), or the last tried after 12 tries. */
function tryRandomNeighbours(c: C): void {
  for (;;) {
    c.dir = randomDirection(c);
    c.workA = c.dir + 15;
    c.findNeighbour();
    if (c.workB !== 1) {
      c.listUnitsInSquare();
      if (c.n === 0) {
        c.x = c.qx;
        c.y = c.qy;
        return;
      }
    }
    c.loopCounter = c.loopCounter + 1;
    if (!(c.loopCounter < 12)) break;
  }
  c.x = c.qx;
  c.y = c.qy;
}

/** Step 11: (x, y) becomes the mover's slot's target and the waypoint of unit as last set (low bytes). */
function writeOwnTarget(c: C): void {
  c.tx = c.x;
  c.ty = c.y;
  c.slot = c.st.peek(U7 + c.mover);
  c.writeTarget();
  c.pokeLow(U8 + c.unit, c.tx);
  c.pokeLow(U9 + c.unit, c.ty);
}
