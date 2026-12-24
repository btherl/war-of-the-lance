// Module B, Part 14 (the invasion's target), written from docs/rules/objectives.md: the first
// nation on the target list fit to invade (chooseInvasionTarget), and the invasion itself (launchInvasion) with the
// strength of the side's units with no target (sumFreeStrength), before Part 9 works out its force.

import { SL, TU } from '../../engine/state/block';
import { objective } from './objective';
import { type B, RX, TGX } from './routines';

/** The first nation listed from RX+25 on, allied to Whitestone or neutral, to invade. */
export function chooseInvasionTarget(b: B): void {
  b.side = b.mover;
  b.forLoop('place', 0, 24, () => {
    b.unitNation = b.st.peek(RX + 25 + b.place);
    b.key = b.unitNation;
    b.readNationStatus();
    const n = b.unitNation;
    if (b.status === 0 || b.status > 2 || n > 24 || n === 10 || n === 5) return;
    b.nation = b.key;
    b.readCapital();
    if (b.key === 1 || b.key === 3 || b.key === 14 || b.key === 19) {
      // A knight country: only with a Whitestone unit within 2 of its capital.
      b.px = b.ox;
      b.py = b.oy;
      b.seer = 0;
      b.sought = 1;
      b.range = 2;
      b.searchForUnits();
      if (b.page(2304) === 0) return;
    }
    b.invasion = b.unitNation;
    b.listPlace = b.place + 1;
    b.place = 25;
  });
}

/** The invasion: its objective (order 3), unless a Highlord unit holds the capital. */
export function launchInvasion(b: B): void {
  b.unitNation = b.invasion;
  b.nation = b.invasion;
  b.key = b.invasion;
  b.readCapital();
  b.qx = b.ox;
  b.qy = b.oy;
  b.listUnitsInSquare();
  if (b.unitsHere > 0 && b.firstSide === 0) return;
  if (b.invasion === 18) {
    b.qx = 47;
    b.qy = 38;
    b.listUnitsInSquare();
    if (b.unitsHere > 0 && b.firstSide === 1) {
      b.ox = 47;
      b.oy = 38;
    }
  }
  invasionRoutines.sumFreeStrength(b);
  b.px = b.ox;
  b.py = b.oy;
  objective.setObjective(b);
}

/** freeStr: the strength of side's units on the map with no target. */
export function sumFreeStrength(b: B): void {
  const st = b.st;
  b.freeStr = 0;
  b.forLoop('slot', 0, st.peek(TU + 332 + b.side), () => {
    b.readSlotSquare();
    if (b.px === 255) return;
    b.unit = st.peek(SL + b.slot + 180 * b.side);
    if (st.peek(TGX + b.slot) === 255) {
      b.readTroops();
      b.readUnitType();
      b.workOutStrength();
      b.freeStr += b.str;
    }
  });
}

/** The routines, called through this table (so the second half and the tests reach them by name). */
export const invasionRoutines = { chooseInvasionTarget, launchInvasion, sumFreeStrength };
