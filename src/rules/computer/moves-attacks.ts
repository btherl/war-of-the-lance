// Module C's Part 18, written from docs/rules/computer-moves.md: the attacks, run at the end of Part 7,
// after every unit's move (then Part 19). Every Highlord unit's orders are cleared and every
// Whitestone unit's U8; then in two passes over Whitestone's slots (the fortified stacks first, then
// the others) each stack in a zone of control is weighed: the defenders' strengths (doubled on a
// fortified square) against the Highlord's units next to it that join (a unit already sent against an
// earlier stack joins only from a few terrains, half the time). The attackers get the stack's square
// as their orders when they are strong enough for the level, and every unit of the stack is marked
// dealt with. The strengths go through the FAC as the original's arithmetic does. Calls go through the
// table `attacks`, so that the tests reach them by name.

import { fac } from '../../engine/applesoft/fac';
import { SL, TU, UN } from '../../engine/state/block';
import { type C, U8, U9, flag, times } from './moves-routines';

export const attacks = {
  /** A unit's strength into str, with passedValue the multiplier. */
  workOutAttackStrength(c: C): void {
    c.readTroops();
    c.readFatigue();
    c.tempA = flag(c.utype === 9);
    c.tempA = flag(c.tempA === 1 || c.utype === 5);
    if (c.tempA === 1 || c.utype === 7) c.str = c.str * (100 - 95 * flag(c.utype === 7));
    c.tempA = 5 * c.quality;
    c.tempA = 100 + (c.tempA - c.fatigue);
    c.str = fac(100).divInto(c.tempA).mul(c.str).st();
    c.str = fac(c.passedValue).add(1).mul(c.str).st();
    c.str = fac(10).divInto(c.str).int().st();
  },

  /** Part 18: the orders cleared, then the two passes over Whitestone's stacks. */
  chooseAttacks(c: C): void {
    const st = c.st;
    c.forLoop('slot', 0, st.peek(TU + 332), () => {
      c.unit = st.peek(SL + c.slot);
      if (c.unit < 255) {
        st.poke(U8 + c.unit, 0);
        st.poke(U9 + c.unit, 63);
      }
    });
    c.forLoop('slot', 0, st.peek(TU + 333), () => {
      c.unit = st.peek(SL + 180 + c.slot);
      if (c.unit < 255) st.poke(U8 + c.unit, 0);
    });
    c.forLoop('loopCounter', 0, 1, () => {
      c.forLoop('stackIndex', 0, st.peek(TU + 333), () => {
        attacks.judgeStack(c);
      });
    });
  },

  /** One Whitestone stack, from its slot stackIndex, in pass loopCounter. */
  judgeStack(c: C): void {
    const st = c.st;
    c.slot = c.stackIndex;
    c.unit = st.peek(SL + 180 + c.slot);
    c.side = 1;
    if (c.unit === 255 || st.peek(U8 + c.unit) === 1) return;
    c.readSlotSquare();
    if (c.x === 255) return;
    c.qx = c.x;
    c.qy = c.y;
    c.checkZoneOfControl();
    c.zocHere = c.workA;
    c.listUnitsInSquare();
    c.lastDir = c.n;
    c.forLoop('workE', 0, c.n - 1, () => {
      c.slot = st.peek(UN + c.workE);
      c.unit = st.peek(SL + c.slot + 180 * c.sqSide);
      st.poke(TU + 222 + c.workE, c.unit);
    });
    if (c.zocHere !== 0 && !weigh(c)) return;
    // markStackDealtWith.
    c.forLoop('attackIndex', 0, c.lastDir - 1, () => {
      c.unit = st.peek(TU + 222 + c.attackIndex);
      st.poke(U8 + c.unit, 1);
    });
  },

  /** One Highlord unit near the stack, workE its place in the search. */
  considerAttacker(c: C): void {
    const st = c.st;
    c.slot = c.page(2305 + c.workE);
    if (c.slot === 255) return;
    c.unit = st.peek(SL + c.slot);
    c.readSlotSquare();
    if (c.unit === 255 || c.x === 255) return;
    c.readType();
    if (c.utype === 2) return;
    c.readOrders();
    c.workA = times(c, 10);
    c.qx = c.ax;
    c.qy = c.ay;
    if (c.qx !== 0) {
      c.readTerrain();
      const t = c.terrain;
      c.workB = flag(t === 9 || t === 14 || t === 15 || t === 16 || t === 19);
      if (c.workB === 0 || c.workA > 5) return;
    }
    // countAttacker.
    attacks.workOutAttackStrength(c);
    if (c.str < 6 && (c.utype < 2 || c.utype === 8)) return;
    c.tempB = flag(c.utype < 2);
    c.cantStop = c.cantStop + c.str * flag(c.tempB === 1 || c.utype === 8);
    c.stuck = c.stuck + c.str * flag(c.utype === 5);
    st.poke(TU + 6 + c.attackersTaken, c.unit);
    c.attackersTaken = c.attackersTaken + 1;
    c.qx = c.x;
    c.qy = c.y;
    c.readTerrain();
    c.tempB = 10 - 3 * flag(c.terrain === 7);
    c.tempB = c.tempB - 2 * flag(c.terrain === 8);
    c.str = fac(10).divInto(c.tempB).mul(c.str).st();
    c.attackStrength = fac(c.str).add(c.attackStrength).st();
  },
};

/**
 * judgeStack, steps 4 to 8: the stack in a zone of control weighed and perhaps attacked. False when the
 * stack is not this pass's (it is then not marked); true to go on to the marks (step 9).
 */
function weigh(c: C): boolean {
  const st = c.st;
  c.readTerrain();
  c.stackX = c.x;
  c.stackY = c.y;
  const t = c.terrain;
  c.passedValue = flag(t === 9 || (t > 13 && t < 19 && t !== 17));
  c.fromTerrain = c.passedValue;
  if (c.loopCounter === c.passedValue) return false;
  // The defenders.
  c.defenceStrength = 1;
  c.attackStrength = 1;
  c.forLoop('workE', 0, c.lastDir - 1, () => {
    c.unit = st.peek(TU + 222 + c.workE);
    attacks.workOutAttackStrength(c);
    c.defenceStrength = c.defenceStrength + c.str;
  });
  // The attackers.
  c.findEnemyBeside();
  c.findEnemyNear();
  c.attackersFound = c.page(2304);
  if (c.attackersFound === 0) return true;
  if (c.attackersFound > 25) c.attackersFound = 25;
  c.cantStop = 0;
  c.stuck = 0;
  c.passedValue = 0;
  c.attackersTaken = 0;
  c.side = 0;
  c.forLoop('workE', 0, c.attackersFound - 1, () => {
    attacks.considerAttacker(c);
  });
  c.attackersFound = c.attackersTaken;
  // The decision.
  c.workA = 20 - 7 * c.level;
  if (c.fromTerrain === 1) c.workA = 5 - c.level;
  if (c.loopCounter === 1 && c.cantStop === 0 && c.stuck > 0) return true;
  const near = c.loopCounter === 1 && c.attackStrength > 50 && Math.abs(c.stackX - 26) < 3 && Math.abs(c.stackY - 20) < 3;
  if (!near && c.attackStrength < fac(10).divInto(c.workA).mul(c.defenceStrength).st()) return true;
  // The attack.
  c.forLoop('attackIndex', 0, c.attackersFound - 1, () => {
    c.unit = st.peek(TU + 6 + c.attackIndex);
    st.poke(U8 + c.unit, c.stackX);
    st.poke(U9 + c.unit, c.stackY);
  });
  return true;
}
