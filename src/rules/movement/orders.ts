// Module D's attack orders and items (docs/rules/movement.md, "ATTACK: the attack orders" and
// "ITEM"): SELECT TARGET and the ATTACK menu, TARGET and TARGET ALL, NO ATTACK (with the rules fix
// `no-attack-square`, and the stray read of an empty listing), ITEM's search for receivers,
// TRANSFER TO UNIT? and the transfer, and the way back to the selected unit.

import { fixed } from '../../engine/fixes';
import { mapRoutines } from '../map/routines';
import { cursorWait, menu } from './keys';
import {
  at, bottomLine, distanceToDestination, inverse, listing, loadTargets, loadTroops, loadUnit, message, normal, print,
  printMenu, prompt, say, search, spc, slotSquare, squarePlain, unitPanel, windowCentred,
} from './pieces';
import { type PlaceFn, SL, U, UD, UN } from './vars';

const ILLEGAL_TARGET = 'ILLEGAL TARGET!!';
/** The ATTACK menu's columns, by item. */
const ATTACK_COLUMNS = [0, 8, 20, 31];

/** An item the unit can't give: none, the banner, the armour. */
const keeps = (item: number): boolean => item === 0 || item === 4 || item === 14;

export const ORDER_PLACES: Record<string, PlaceFn> = {
  // SELECT TARGET.
  *selectTarget(d) {
    prompt(d, 'SELECT TARGET');
    bottomLine(d);
    yield* cursorWait(d, 'SELECT TARGET');
    d.menuChoice = 1;
    return 'attackMenu';
  },
  // The ATTACK menu.
  *attackMenu(d) {
    at(d, 23, 1);
    spc(d, 39);
    yield* menu(d, {
      title: 'ATTACK',
      options: () => [21, 22, 23, 24].map((i) => d.menuText(i)),
      count: 4,
      rowLength: 4,
      get: () => d.menuChoice,
      set: (v) => { d.menuChoice = v; },
      draw: (i) => {
        at(d, 23, 1 + ATTACK_COLUMNS[i]!);
        printMenu(d, i + 21);
        normal(d);
      },
      bottom: true,
    });
    squarePlain(d, d.CX, d.CY);
    if (d.menuChoice === 0 || d.menuChoice === 1) return 'setTarget';
    if (d.menuChoice === 2) return 'noAttack';
    return 'exitAttack';
  },
  // TARGET and TARGET ALL.
  *setTarget(d) {
    d.nx = d.CX;
    d.ny = d.CY;
    listing(d);
    distanceToDestination(d);
    if (d.stackCount === 0 || (d.stackCount > 0 && d.stackSide === d.side) || d.squaresAway > 1) {
      say(d, ILLEGAL_TARGET);
      message(d, ILLEGAL_TARGET);
      return 'exitAttack';
    }
    d.targetColumn = d.CX;
    d.targetRow = d.CY;
    if (d.menuChoice === 0) {
      loadTargets(d);
      d.targetX = d.nx;
      d.targetY = d.ny;
      d.poke(U(8) + d.unit, d.targetX);
      d.poke(U(9) + d.unit, d.targetY);
      slotSquare(d);
      return 'cursorHeading';
    }
    slotSquare(d);
    d.nx = d.CX;
    d.ny = d.CY;
    listing(d);
    if (d.stackCount === 0) return 'exitAttack';
    return 'noAttack';
  },
  // NO ATTACK, and the orders' loop.
  *noAttack(d) {
    if (d.menuChoice === 2) {
      d.targetColumn = 0;
      d.targetRow = 63;
    }
    if (d.menuChoice === 2 && fixed(d.ctx, 'no-attack-square')) {
      const g = d.slot + 180 * d.side;
      const x = d.peek(UD + 4 * g);
      const y = d.peek(UD + 4 * g + 1);
      for (const e of mapRoutines.unitsInSquare(d.st, d.t, x, y)) {
        const u = d.peek(SL + e.slot + 180 * e.side);
        d.poke(U(8) + u, 0);
        d.poke(U(9) + u, 63);
      }
    } else {
      for (d.scratchG = 0; ; d.scratchG++) {
        const a = (SL + d.peek(UN + d.scratchG) + 180 * d.stackSide) & 0xffff;
        if (a >= 0xd000) {
          d.unit = d.peek(a);
          loadTargets(d);
        } else {
          // The stray read (docs/stray-reads.md, "D: NO ATTACK").
          const stray = d.ctx.strayRead;
          if (!stray) break;
          d.unit = d.ctx.usrRead ? d.ctx.usrRead(a) : stray(a);
          loadTargets(d);
          d.ctx.strayImpact?.('D no attack', d.peek(U(8) + d.unit) !== d.targetColumn || d.peek(U(9) + d.unit) !== d.targetRow);
        }
        d.poke(U(8) + d.unit, d.targetColumn);
        d.poke(U(9) + d.unit, d.targetRow);
        if (d.scratchG + 1 > d.stackCount - 1) break;
      }
    }
    d.unit = d.selectedUnit;
    loadTargets(d);
    return 'cursorHeading';
  },
  // ATTACK's EXIT, and after an illegal target.
  *exitAttack(d) {
    d.menuChoice = 1;
    return 'reloadUnit';
  },

  // ITEM: the giver, and its search for receivers.
  *startItem(d) {
    d.menuChoice = 1;
    d.givenItem = d.item;
    if (keeps(d.item)) return 'enterUnitMenu';
    d.searchReach = 4;
    const keptSlot = d.slot;
    d.side = 1 - d.side;
    d.slot = 255;
    search(d);
    d.slot = keptSlot;
    d.side = 1 - d.side;
    d.stackCount = d.foundCount;
    if (d.stackCount < 2) return 'enterUnitMenu';
    d.scratchG = 1;
    return 'itemCandidate';
  },
  // Each found unit in turn, and TRANSFER TO UNIT?
  *itemCandidate(d) {
    d.slot = d.found[d.scratchG]!;
    d.unit = d.peek(d.slot + SL + 180 * d.side);
    d.menuChoice = 0;
    squarePlain(d, d.CX, d.CY);
    loadUnit(d);
    if (!keeps(d.item) || (d.utype >= 2 && d.utype <= 6)) return 'nextItemCandidate';
    windowCentred(d);
    unitPanel(d);
    at(d, 24, 1);
    inverse(d);
    print(d, 'TRANSFER TO UNIT?');
    normal(d);
    print(d, '  ');
    yield* menu(d, {
      title: 'TRANSFER TO UNIT?',
      options: () => [19, 20, 24].map((i) => d.menuText(i)),
      count: 3,
      rowLength: 3,
      get: () => d.menuChoice,
      set: (v) => { d.menuChoice = v; },
      draw: (i) => {
        at(d, 24, 20 + 5 * i);
        printMenu(d, 19 + i + 3 * (i === 2 ? 1 : 0));
        normal(d);
      },
      unit: () => d.unit,
    });
    if (d.menuChoice === 0) return 'nextItemCandidate';
    if (d.menuChoice === 1) return 'transferItem';
    return 'returnToUnit';
  },
  // The transfer.
  *transferItem(d) {
    const given = d.givenItem;
    let received = given - 4 * (given > 4 ? 1 : 0) - 6 * (given > 10 ? 1 : 0);
    if (received > 3) received = 9;
    loadTroops(d);
    const lance = received === 9 ? 1 : 0;
    const banner = d.item === 4 ? 1 : 0;
    const armour = d.item === 14 ? 1 : 0;
    // The troops' bit above the byte (256) is the U1 byte's bit 7, put back as it was read.
    const high = Math.floor(d.troops / 256);
    d.poke(U(1) + d.unit, received + (128 * high + 15 * d.quality) + 4 * banner
      + (10 * armour - 5 * (banner & lance) - 9 * (armour & lance)));
    d.unit = d.selectedUnit;
    d.slot = d.peek(U(7) + d.unit);
    loadUnit(d);
    const kept = 4 * (given >= 4 && given <= 8 ? 1 : 0) + 14 * (given >= 10 && given <= 13 ? 1 : 0);
    loadTroops(d);
    d.poke(U(1) + d.unit, kept + (128 * Math.floor(d.troops / 256) + 15 * d.quality));
    d.item = kept;
    d.menuChoice = 0;
    return 'reloadUnit';
  },
  // The next candidate.
  *nextItemCandidate(d) {
    d.scratchG = d.scratchG + 1;
    if (d.scratchG > d.stackCount) return 'returnToUnit';
    return 'itemCandidate';
  },
  // Back to the selected unit.
  *returnToUnit(d) {
    d.unit = d.selectedUnit;
    loadTargets(d);
    d.slot = d.uslot;
    loadUnit(d);
    d.menuChoice = 0;
    return 'reloadUnit';
  },
};
