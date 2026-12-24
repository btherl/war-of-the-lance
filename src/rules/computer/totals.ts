// Module B, Part 5 (the totals and the level), written from docs/rules/objectives.md: the start's
// values, turn 1's clearing, every unit's troops and strength by owner and type, the side totals,
// the aggression level (with the FAC) and RX+51, and the mover's targets cleared.

import { fac } from '../../engine/applesoft/fac';
import { TU } from '../../engine/state/block';
import { type B, OBJ, RX, TGX, TGY, U7 } from './routines';

/** Adds str to the word at `address` (workA), with the low byte rule for its high byte (step 4.4). */
function addTo(b: B, address: number): void {
  b.workA = address;
  b.workB = b.word(b.workA) + b.str;
  b.workC = Math.floor(b.workB / 256);
  b.workD = b.workB - 256 * b.workC;
  b.pokeLow(b.workA, b.workC);
  b.st.poke(b.workA + 1, b.workD);
}

export function totals(b: B): void {
  const st = b.st;

  // Step 1.
  b.mover = st.peek(TU + 1);
  b.side = b.mover;
  b.enemy = 1 - b.mover;
  b.turn = st.peek(TU);
  b.opening = 1;

  // Step 2: turn 1. The clearing loops here and in step 3 are local: the doc names no loop
  // value for them, so no B value is left after them.
  if (b.turn === 1) {
    for (let a = RX + 52; a <= RX + 76; a += 1) st.poke(a, 0);
    for (let s = 0; s <= 179; s += 1) st.poke(OBJ + s, 219);
  }

  // Step 3.
  for (let a = TU + 6; a <= TU + 45; a += 1) st.poke(a, 0);
  for (let a = TU + 222; a <= TU + 261; a += 1) st.poke(a, 0);

  // Step 4: the totals.
  b.forLoop('unit', 0, 254, () => {
    b.readUnitType();
    if (b.owner === 2) return;
    b.readTroops();
    if (b.str === 0) return;
    b.slot = st.peek(U7 + b.unit);
    b.readSlotSquare();
    b.readUnitNation();
    if (b.px === 255 && b.carrying === 0) return;
    addTo(b, TU + 6 + 20 * b.owner + 2 * b.utype);
    b.workOutStrength();
    addTo(b, TU + 222 + 20 * b.owner + 2 * b.utype);
  });

  // Step 5.
  b.opening = 0;
  b.invasion = 255;

  // Step 6: the side totals.
  b.hlFleets = b.word(TU + 10);
  b.wsDragons = b.word(TU + 36);
  b.workB = b.wsDragons;

  // Step 7: each side's strength, the ten words of its types.
  let hl = 1;
  let ws = 1;
  for (b.utype = 0; b.utype <= 9; b.utype += 1) {
    hl += b.word(TU + 222 + 2 * b.utype);
    ws += b.word(TU + 242 + 2 * b.utype);
  }
  b.hlStrength = hl;
  b.wsStrength = ws;

  // Step 8: the level.
  if (b.hlStrength > 10 * b.wsStrength) {
    b.workD = 100;
  } else {
    b.workD = fac(b.wsStrength).divInto(b.hlStrength).mul(10).int().st();
    if (b.workD < 1) b.workD = 1;
  }
  b.level = Math.floor((b.workD + 1) / 2) - 1;
  if (b.level > 8 || b.wsDragons === 0) b.level = 8;
  st.poke(RX + 51, Math.floor(b.level / 3));

  // Step 9: the mover's targets cleared (not the objectives).
  b.side = b.mover;
  b.forLoop('slot', 0, st.peek(TU + 332 + b.side), () => {
    b.readSlotSquare();
    if (b.px < 255) {
      st.poke(TGX + b.slot, 255);
      st.poke(TGY + b.slot, 255);
    }
  });

  // Step 10.
  b.cut = 0;
  b.fallback = 255;
  b.concentrate = 0;
  b.alwaysZero = 0;
  b.shorten = 0;
  b.hold = 0;
}
