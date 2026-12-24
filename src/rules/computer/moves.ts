// Module C, the moves (module 3), written from docs/rules/computer-moves.md: the second half of a
// computer side's turn, which moves the side's units class by class, one square at a time, towards
// the targets module B gave them, and then decides which of Whitestone's stacks the Highlord's units
// will attack. C waits for no key; it draws random numbers (the 'highlord' stream). With a screen it
// shows the map, HIGHLORD MOVING and each unit's steps; headless it makes no screen action and
// changes the state block the same way.
//
// This file holds Part 1 (the start), Part 6 (the order of moving), Part 7 (the classes), Part 19
// (the end) and the module's start. A unit's move (Parts 8 and 10 to 13) is moves-steps.ts; the
// small routines of Parts 2 to 5 are C's own (moves-routines.ts), on the shared values
// (moves-values.ts); Parts 9, 14 with chooseRegion, and 18 are the second half's (moves-hooks.ts).

import type { Keys, ModuleStart } from '../../engine/api';
import { Module } from '../../engine/rules/context';
import { NA, SL, TU, UN } from '../../engine/state/block';
import { secondHalf } from './moves-hooks';
import { C, RX, U2 } from './moves-routines';
import { moveSteps } from './moves-steps';

/** Part 1, steps 1 to 4: the side, the landing, the preferences, the screen's start, the level. */
export function part1(c: C): void {
  const st = c.st;
  c.side = st.peek(TU + 1);
  c.landX = st.peek(UN);
  c.landY = st.peek(UN + 1);
  for (let i = 0; i <= 63; i += 1) st.poke(NA + 546 + i, c.readData());
  const s = c.ctx.screen;
  if (s) {
    // setUpScreen.
    s.home();
    s.call(3528);
    s.poke(3225, 1);
    s.poke(801, 0);
    s.poke(798, 0);
    s.poke(837, 255);
    s.poke(843, 255);
    c.showWindow();
    c.showCursor();
    s.vtab(22);
    s.htab(12);
    s.print('HIGHLORD MOVING');
    s.cr();
  }
  c.level = st.peek(RX + 51);
}

/** Part 6: the moved bits cleared, then the order list by class, with the class counts. */
export function buildOrderList(c: C): void {
  const st = c.st;
  c.forLoop('slot', 0, st.peek(TU + 332 + c.side), () => {
    c.readSlotSquare();
    if (c.x < 255) {
      c.unit = st.peek(SL + c.slot);
      c.readOps();
      st.poke(U2 + c.unit, c.op);
    }
  });
  st.poke(UN + 14, 0);
  c.n = 0;
  c.forLoop('loopCounter', 0, 4, () => {
    c.forLoop('slot', 0, st.peek(TU + 332 + c.side), () => {
      c.readSlotSquare();
      if (c.x === 255) return;
      c.unit = st.peek(SL + c.slot);
      if (st.peek(U2 + c.unit) > 63) return;
      c.readType();
      const k = c.loopCounter;
      const t = c.utype;
      if (
        (k === 0 && (t === 0 || t === 1 || t === 8)) || (k === 1 && (t === 3 || t === 4)) || (k === 2 && (t === 5 || t === 6)) ||
        (k === 3 && (t === 7 || t === 9)) || (k === 4 && t === 2)
      ) {
        c.readOps();
        st.poke(U2 + c.unit, 64 + c.op);
        st.poke(NA + c.n, c.unit);
        c.n = c.n + 1;
      }
    });
    st.poke(UN + 15 + c.loopCounter, c.n);
  });
  st.poke(NA + c.n, 255);
}

/** Part 7: the window's corner, each class's units moved in turn, then Part 18. */
export function classes(c: C): void {
  const st = c.st;
  c.classNumber = 0;
  // readWindowCorner: the corner, read and never used (the stray read of 792 and 793).
  const stray = c.ctx.strayRead;
  c.x = 10 + (stray ? stray(792) : 0);
  c.y = 5 + (stray ? stray(793) : 0);
  do {
    // moveClassUnits.
    c.orderPlace = st.peek(UN + 14 + c.classNumber) - 1;
    c.classLast = st.peek(UN + 15 + c.classNumber) - 1;
    for (;;) {
      c.orderPlace = c.orderPlace + 1;
      c.unit = st.peek(NA + c.orderPlace);
      if (c.unit === 255 || c.orderPlace > c.classLast) break;
      moveSteps.moveUnit(c);
    }
    // advanceToNextClass.
    c.classNumber = c.classNumber + 1;
  } while (c.classNumber < 5);
  secondHalf.chooseAttacks(c);
}

/** Part 19: with a screen, the mark, HOME, the window cleared and POKE 9, 10; then J. */
export function finishMoves(c: C): number {
  const s = c.ctx.screen;
  if (s) {
    s.mark(0x81ec);
    s.home();
    s.call(3528);
    s.poke(9, 10);
  }
  return Module.Naval;
}

export const movesPhase: ModuleStart = function* movesPhase(ctx): Keys {
  const c = new C(ctx);
  part1(c);
  buildOrderList(c);
  classes(c);
  return finishMoves(c);
};
