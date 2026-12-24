// Module C's second half, as the first half calls it (docs/rules/computer-moves.md): Part 9,
// a dragon's, leader's or wizard's own target (called from Part 8, step 9, and going on at
// Part 8, step 10; moves-target.ts); chooseRegion, a fleet's sea region (from Part 8, step 4;
// moves-regions.ts); Part 14, a fleet's move (from Part 10, step 1; moves-fleets.ts), which gives
// back the place the move goes on at, after Parts 16 and 17 (moves-cargo.ts); and Part 18, the
// attacks (from Part 7, step 5, then Part 19; moves-attacks.ts). Calls go through the table
// `secondHalf`, so that the tests reach them by name.

import { attacks } from './moves-attacks';
import { moveFleet } from './moves-fleets';
import { regions } from './moves-regions';
import type { C } from './moves-routines';
import { chooseOwnTarget } from './moves-target';

/** The places a unit's move goes on at (Parts 10 to 13), and 'done' when the move is over. */
export type Place =
  | 'afterStep' | 'measureAgain' | 'goForWaypoint' | 'checkZone' | 'inEnemyZone' | 'nextToTarget' | 'targetOccupied' | 'pickNeighbourTarget'
  | 'chooseDirection' | 'tryDirection' | 'stepInDirection' | 'inNeutralCountry' | 'costsTooMuch' | 'stepBlocked' | 'tryNextDirection' | 'tryKeptDirection'
  | 'endOfMove' | 'endWithRedraw' | 'goBackToStop' | 'done';

/** Where a fleet's move (Part 14) goes on: Part 11's chooseDirection, Part 13's endOfMove or endWithRedraw, or Part 10's measureAgain. */
export type FleetPlace = 'chooseDirection' | 'endOfMove' | 'endWithRedraw' | 'measureAgain';

export const secondHalf = {
  /** Part 9: a dragon's, leader's or wizard's own target. */
  chooseOwnTarget(c: C): void {
    chooseOwnTarget(c);
  },
  /** Part 15: the sea region a fleet heads for, and its next square. */
  chooseRegion(c: C): void {
    regions.chooseRegion(c);
  },
  /** Part 14: a fleet's move. */
  moveFleet(c: C): FleetPlace {
    return moveFleet(c);
  },
  /** Part 18: the attacks. */
  chooseAttacks(c: C): void {
    attacks.chooseAttacks(c);
  },
};
