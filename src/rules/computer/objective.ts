// Module B, Parts 7 to 9, written from docs/rules/objectives.md: an objective (setObjective), with the
// tally by distance band (tallyByBand) and the troops by class (tallyByClass); a strong threat and the
// `neraka` fix (meetStrongThreat); the invasion force (buildInvasionForce). Calls between routines go through the tables
// `objective` and `force`.

import { fac, pack } from '../../engine/applesoft/fac';
import { ApplesoftFloat } from '../../engine/applesoft/float';
import { fixed } from '../../engine/fixes';
import { NA, SL } from '../../engine/state/block';
import { force } from './force';
import { type B, RX } from './routines';

const flag = (c: boolean): number => (c ? 1 : 0);

/** INT(x × (k / 10)) with the FAC. */
const tenths = (x: number, k: number): number => fac(10).divInto(k).mul(x).int().st();

/** Part 7: what one objective needs, and the units it is given. */
export function setObjective(b: B): void {
  const st = b.st;
  // Step 1.
  b.got = 0;
  b.dragonsAdded = 0;
  b.foot = 0;
  b.leaders = 0;
  b.wizardsAdded = 0;
  for (let a = NA + 50; a <= NA + 67; a += 1) st.poke(a, 0);
  b.workA = 18;
  // Step 2.
  b.bonus = 0;
  if (b.order === 0) {
    b.bonus = b.turn;
    if (b.turn > 15 && b.wsDragons === 0) b.bonus = 15;
  }
  // Step 3: the enemy near (always Whitestone's units).
  b.workD = 2305;
  b.seer = 0;
  b.sought = 1;
  b.side = b.enemy;
  b.tallySide = 1;
  b.wide = flag(b.order !== 3);
  objective.tallyByBand(b);
  b.enemies = b.talliedUnits;
  b.enemyStr = b.talliedStrength;
  b.near = b.nearestOrCount;
  // Step 4: the side's own near (always the Highlord's units).
  b.seer = 1;
  b.sought = 0;
  b.side = b.mover;
  b.wide = 0;
  b.tallySide = 0;
  b.px = b.ox;
  b.py = b.oy;
  objective.tallyByBand(b);
  b.owns = b.talliedUnits;
  b.ownStr = b.talliedStrength;
  // Step 5.
  b.tallySide = 0;
  b.tallyBand = 2;
  b.readTally();
  b.side = b.mover;
  b.foundCount = b.workB;
  b.hereStr = b.bandStrength;
  objective.tallyByClass(b);
  // Step 6.
  if (b.order === 3) {
    objective.buildInvasionForce(b);
    return;
  }
  // Step 7.
  if (!(b.order === 0 && b.wsDragons > 0)) {
    const o1 = flag(b.order === 1);
    const o2 = flag(b.order > 1);
    if (b.enemies === 0) {
      b.wanted = 150 - 30 * o1 - 60 * o2 + 10 * b.bonus;
      force.swapForStronger(b);
      force.gatherForce(b);
      return;
    }
    if (b.near >= 5) {
      b.wanted = 170 - 70 * o1 - 130 * o2 + 10 * b.bonus;
      b.workA = tenths(b.enemyStr, 5);
      if (b.workA > b.wanted && b.order === 0) b.wanted = b.workA;
      force.swapForStronger(b);
      force.gatherForce(b);
      return;
    }
    if (b.near >= 3 - flag(b.order === 0)) {
      b.tallySide = 1;
      b.tallyBand = 0;
      b.readTally();
      b.side = b.mover;
      b.foundCount = b.workB;
      b.hereStr = b.bandStrength;
      objective.tallyByClass(b);
      b.workA = 0;
      b.readClassTotal();
      b.tallySide = 1;
      b.tallyBand = 1;
      b.readTally();
      b.enemyStr = b.bandStrength;
      b.tallyBand = 2;
      b.readTally();
      b.enemyStr += b.bandStrength;
      b.wanted = 200 - 100 * o1 - 175 * o2 + 10 * b.bonus;
      b.workA = tenths(b.enemyStr, 7);
      if (b.workA > b.wanted && b.order === 0) b.wanted = b.workA;
      if (b.order === 0 && b.near === 3 && b.enemyStr > 250) force.addWizardOrDragon(b);
      force.swapForStronger(b);
      force.gatherForce(b);
      return;
    }
  }
  // Step 8: a strong threat.
  objective.meetStrongThreat(b);
}

/** Part 7: the tally by distance band around (px, py), into tally side tallySide. */
export function tallyByBand(b: B): void {
  const st = b.st;
  b.talliedUnits = 0;
  b.talliedStrength = 0;
  b.range = 6 + 3 * b.wide;
  b.nearestOrCount = b.range;
  b.searchForUnits();
  b.foundCount = b.page(2304);
  if (b.foundCount === 0) return;
  if (b.order < 3 && b.foundCount > 10) b.foundCount = 10;
  b.slot = b.page(2305);
  b.readSlotSquare();
  b.measureDistance();
  if (b.d > b.range) return;
  b.nearestOrCount = b.d;
  b.forLoop('loopIndex', 0, b.foundCount - 1, () => {
    b.slot = b.page(b.workD + b.loopIndex);
    b.unit = st.peek(SL + b.slot + 180 * b.side);
    b.readSlotSquare();
    b.measureDistance();
    if (b.d > 4 + 2 * b.wide) {
      b.loopIndex = b.foundCount;
      return;
    }
    b.readTroops();
    b.readUnitType();
    b.workOutStrength();
    b.tallyBand = flag(b.d < 1 + 2 * b.wide) + flag(b.d < 2 + 3 * b.wide);
    b.readTally();
    b.bandStrength += b.str;
    b.workB += 1;
    b.workA = Math.floor(b.bandStrength / 256);
    b.workC = b.bandStrength - 256 * b.workA;
    b.pokeLow(b.savedValue, b.workA);
    b.st.poke(b.savedValue + 1, b.workC);
    b.pokeLow(b.savedValue + 2, b.workB);
    b.talliedUnits += 1;
    b.talliedStrength += b.str;
  });
}

/** The class of a unit type: 1 fleet, 2 pegasus, griffon or citadel, 3 dragon, 4 leader, 5 wizard. */
function classOf(t: number): number {
  if (t === 2) return 1;
  if (t === 3 || t === 4 || t === 6) return 2;
  if (t === 5) return 3;
  if (t === 7) return 4;
  if (t === 9) return 5;
  return 0;
}

/** Part 7: the troops by class of the first foundCount units of the last search. */
export function tallyByClass(b: B): void {
  const st = b.st;
  for (let a = NA + 68; a <= NA + 79; a += 1) st.poke(a, 0);
  b.workA = 12;
  if (b.foundCount === 0) return;
  b.forLoop('loopIndex', 0, b.foundCount - 1, () => {
    b.slot = b.page(2305 + b.loopIndex);
    b.unit = st.peek(SL + b.slot + 180 * b.side);
    if (b.slot === 255 || b.unit === 255) {
      b.loopIndex = b.foundCount;
      return;
    }
    b.readTroops();
    b.readUnitType();
    b.workC = classOf(b.utype);
    b.savedValue = NA + 68 + 2 * b.workC;
    b.workA = b.str + b.word(b.savedValue);
    b.workB = Math.floor(b.workA / 256);
    b.workD = b.workA - 256 * b.workB;
    b.pokeLow(b.savedValue, b.workB);
    st.poke(b.savedValue + 1, b.workD);
  });
}

/** Part 8: a strong threat, and the `neraka` fix. */
export function meetStrongThreat(b: B): void {
  // Step 1: Whitestone's strength in bands 1 and 2.
  b.tallySide = 1;
  b.tallyBand = 1;
  b.readTally();
  b.enemyStr = b.bandStrength;
  b.tallyBand = 2;
  b.readTally();
  b.enemyStr += b.bandStrength;
  // Step 2.
  if (b.order === 2) {
    b.tries = 0;
    b.workA = 2 - 2 * flag(b.enemyStr > 2 * b.ownStr && b.near === 0 && b.enemyStr > 90);
    b.st.poke(RX + 52 + b.key, b.workA);
    if (b.workA === 0) return;
  }
  // Step 3: the fix (made after step 2, for every order).
  let more = false;
  if (fixed(b.ctx, 'neraka') && b.order === 0 && b.wsDragons > 0 && b.enemyStr > 500) {
    b.concentrate = 1;
    b.level = 3;
    b.wanted = 1000;
    more = true;
  }
  if (!more) {
    // Step 4.
    b.wanted = 250 - 150 * flag(b.order === 1) - 200 * flag(b.order > 1) + 8 * b.bonus;
    b.workA = tenths(b.enemyStr, 7);
    if (b.workA > b.wanted && b.order === 0) b.wanted = b.workA;
    // Step 5.
    if (b.order > 1 || b.turn < 3 || b.enemyStr < 200) {
      force.swapForStronger(b);
      force.gatherForce(b);
      return;
    }
  }
  // Step 6: more dragons and wizards.
  do {
    force.addWizardOrDragon(b);
    b.tries += 1;
  } while (b.tries < 5 - 3 * b.order + 3 * b.concentrate && b.dragonsAdded < 16 + 14 * b.concentrate);
  // Step 7.
  force.swapForStronger(b);
  force.gatherForce(b);
}

/**
 * Part 9, step 2: wanted, cut to INT(freeStr × (7 / 10)) when it is above that product as the
 * original decides it: FAC = 10; 7 ÷ FAC; freeStr × FAC, not stored, then FCOMP of wanted against
 * the FAC as it stands. FCOMP compares the exponent and the first three mantissa bytes as they are
 * (then the last byte, less one when the FAC's rounding byte is $80 or more), so for a freeStr
 * that is a multiple of 10 the FAC is just under 0.7 × freeStr and a wanted of exactly that is above it.
 */
export function invasionCap(wanted: number, freeStr: number): number {
  const fp = new ApplesoftFloat();
  fp.movfm(pack(10));
  fp.fdiv(pack(7));
  fp.fmult(pack(freeStr));
  const z = fp.z;
  const mem = pack(wanted);
  // Only the exponent and the first two mantissa bytes are compared. Where those are all equal,
  // wanted is below 65,536, so its last two bytes are 0 and never above the FAC's; a larger
  // wanted is decided by the exponent.
  const facBytes = [z[0x9d]!, z[0x9e]! | 0x80, z[0x9f]!];
  const memBytes = [mem[0], mem[1] | 0x80, mem[2]];
  let above = false;
  for (let i = 0; i < 3; i++) {
    if (memBytes[i] !== facBytes[i]) {
      above = memBytes[i]! > facBytes[i]!;
      break;
    }
  }
  return above ? tenths(freeStr, 7) : wanted;
}

/** Part 9: the invasion force. */
export function buildInvasionForce(b: B): void {
  // Step 1.
  b.downFlag = 0;
  b.wanted = b.enemyStr * (3 - flag(b.enemyStr > 500));
  // Step 2 (31(d)): the cap compares with the unrounded FAC.
  b.wanted = invasionCap(b.wanted, b.freeStr);
  // Step 3.
  b.unitNation = b.key;
  b.readNationStatus();
  let dragons = true;
  if (b.status === 2 || b.key === 15 || b.key === 19) {
    // Step 4.
    b.wanted = 600 - 200 * flag(b.key === 15);
  } else if (b.key === 18) {
    // Step 5: Silvanesti's capital.
    b.qx = 48;
    b.qy = 38;
    b.listUnitsInSquare();
    if (b.unitsHere === 0 || (b.unitsHere > 0 && b.firstSide === 0)) {
      b.wanted = 90;
      dragons = false;
    }
  }
  if (dragons) {
    // Step 6.
    if (b.key === 7) b.wanted = 0;
    // Step 7.
    do {
      force.addWizardOrDragon(b);
      b.tries += 1;
    } while (
      (b.dragonsAdded + 2 * b.wizardsAdded < 13 || b.got < fac(100).divInto(65).mul(b.wanted).st()) && b.tries < 8
    );
  }
  // Step 8.
  force.keepUnitsOnObjective(b);
  force.gatherForce(b);
}

/** The routines, called through this table (so the second half and the tests reach them by name). */
export const objective = { setObjective, tallyByBand, tallyByClass, meetStrongThreat, buildInvasionForce };
