// Module D's pieces (docs/rules/movement.md, "The screen's pieces", "A unit's fields, and the unit
// panel", "The map's pieces"): the screen's small pieces, the heading and the bottom line, the
// loads of a unit's fields and their writes back, the unit panel, and the map's lookups, listings,
// searches, placings and the other helpers the places share. Each screen action is skipped
// headless; the variables are set either way.
//
// The compiler's scratch values (scratchA to scratchG) keep their table names only in the role
// the table lists first; a routine that used one as a temporary of its own uses a local here, and
// a flag a routine set for its caller is its return value.

import { drawBox, tileCode } from '../../engine/rules/context';
import type { Side } from '../../engine/state/units';
import { mapRoutines } from '../map/routines';
import { MOUNTAIN_NATIONS } from './steps';
import { D, DT, SL, TU, U, UD, UN } from './vars';

const COUNTRY_DATA = 0xe23b;
const COUNTRY_INDEX = 0xe42f;

// ---- The string lists (CALL 3537) ------------------------------------------------------------

function printList(d: D, n: number, lo: number, hi: number): void {
  const s = d.scr;
  if (!s) return;
  s.poke(0, n);
  s.poke(44, lo);
  s.poke(45, hi);
  s.call(3537);
}

/** MENU.DAT text n. */
export const printMenu = (d: D, n: number): void => printList(d, n, 102, 229);
/** WL2.DAT's word n. */
export const printWord = (d: D, n: number): void => printList(d, n, 83, 222);
/** NAT.DAT's name n. */
export const printName = (d: D, n: number): void => printList(d, n, 133, 228);

// ---- Small pieces ----------------------------------------------------------------------------

/** Row r, column c (D always gives the row first). */
export function at(d: D, r: number, c: number): void {
  d.scr?.vtab(r);
  d.scr?.htab(c);
}

export const print = (d: D, text: string): void => d.scr?.print(text);
export const num = (d: D, n: number): void => d.scr?.num(n);
export const cr = (d: D): void => d.scr?.cr();
export const inverse = (d: D): void => d.scr?.inverse();
export const normal = (d: D): void => d.scr?.normal();
export const spc = (d: D, n: number): void => d.scr?.spc(n);
export const call = (d: D, n: number): void => d.scr?.call(n);

/** The bottom lines cleared (CALL 3549). */
export const clearBottomLines = (d: D): void => call(d, 3549);

/** The bottom line cleared. */
export function clearBottomLine(d: D): void {
  at(d, 24, 1);
  spc(d, 38);
  at(d, 24, 1);
}

/** The box screen; headless, the state block's $FCA7 = 39 alone. */
export function boxScreen(d: D): void {
  const s = d.scr;
  if (!s) {
    drawBox(d.st, 39);
    return;
  }
  s.home();
  s.call(3528);
  s.boxAt(0, 0, 39, 23);
}

/** The cursor drawn at (CX, CY). */
export function cursorDrawn(d: D): void {
  const s = d.scr;
  if (!s) return;
  s.poke(8, d.CX);
  s.poke(9, d.CY);
  s.map.cursor();
}

/** The window centred on (CX, CY), then the cursor drawn. */
export function windowCentred(d: D): void {
  const s = d.scr;
  if (!s) return;
  s.poke(8, d.CX);
  s.poke(9, d.CY);
  s.map.centre();
  cursorDrawn(d);
}

/** The map screen afresh. */
export function mapScreenAfresh(d: D): void {
  const s = d.scr;
  if (!s) return;
  s.home();
  s.call(3528);
  s.poke(3225, 1);
  s.poke(801, 0);
  s.poke(798, 0);
  s.poke(837, 255);
  s.poke(843, 255);
  windowCentred(d);
}

/** CALL 3531: the square (x, y) drawn plain. */
export function squarePlain(d: D, x: number, y: number): void {
  const s = d.scr;
  if (!s) return;
  s.poke(8, x);
  s.poke(9, y);
  s.map.square();
}

/** A prompt on row 23. */
export function prompt(d: D, p: string): void {
  at(d, 23, 1);
  spc(d, 38);
  at(d, 23, 1);
  inverse(d);
  print(d, p);
  print(d, ' OR PRESS <SPACE> TO EXIT');
  normal(d);
}

/** The message pause, 2000 × UN+30 passes. */
export function messagePause(d: D): void {
  normal(d);
  d.scr?.delay(2000 * d.peek(UN + 30));
}

/** A message (the stop check's, ATTACK's, the transport menu's and LOAD's): bottom line cleared, the text inverted, the pause, cleared. */
export function message(d: D, m: string): void {
  clearBottomLine(d);
  inverse(d);
  print(d, m);
  messagePause(d);
  clearBottomLine(d);
}

/** `say`, when the context has it. */
export const say = (d: D, text: string): void => d.ctx.say?.(text);

// ---- The heading and the bottom line ---------------------------------------------------------

/** The heading on row 21: the side, MOVEMENT, the season and the year. */
export function heading(d: D): void {
  const past = d.turn - 1;
  const year = 348 + Math.floor(past / 5);
  const season = past - 5 * Math.floor(past / 5);
  clearBottomLines(d);
  at(d, 21, 1);
  printWord(d, d.side);
  print(d, ' MOVEMENT    ');
  printMenu(d, season + 38);
  print(d, ' ');
  num(d, year);
  cr(d);
}

/** The tile code and terrain of (nx, ny). */
export function terrainAt(d: D): void {
  d.tile = tileCode(d.st, d.nx, d.ny);
  d.terrain = d.peek(TU + 94 + d.tile);
}

/**
 * The country of (nx, ny), from the country map's runs down its column. This repeats steps.ts's
 * `countryAt` (the step rule's step 11), which gives the rule only its verdict, and the two must
 * agree: a change to how the country map is read goes into both.
 */
export function countryAt(d: D): void {
  let from = COUNTRY_DATA + d.peek(COUNTRY_INDEX + d.nx) + 255 * (d.nx > 39 ? 1 : 0);
  let rows = 0;
  let code = 0;
  do {
    const run = d.peek(from);
    from = from + 1;
    const length = Math.floor(run / 32);
    code = run - 32 * length;
    rows = 1 + (rows + length) + 15 * (code === 30 ? 1 : 0);
    if (code === 31) {
      d.country = 27;
      return;
    }
  } while (d.ny >= rows);
  if (code === 30) code = 27;
  d.country = code;
}

/** The bottom line: the terrain and country under the cursor, then the cursor. */
export function bottomLine(d: D): void {
  clearBottomLine(d);
  d.nx = d.CX;
  d.ny = d.CY;
  terrainAt(d);
  printWord(d, d.terrain + 53);
  countryAt(d);
  print(d, '(');
  printName(d, d.country);
  print(d, ')');
  cursorDrawn(d);
}

// ---- A unit's fields -------------------------------------------------------------------------

/** MG and U1: troops, quality, item. */
export function loadTroops(d: D): void {
  d.troops = d.peek(U(0) + d.unit);
  d.scratchA = d.peek(U(1) + d.unit);
  const high = Math.floor(d.scratchA / 128);
  d.troops = d.troops + 256 * high;
  const rest = d.scratchA - 128 * high;
  d.quality = Math.floor(rest / 15);
  d.item = rest - 15 * d.quality;
}

/** U2: onPatrol, moved, op. */
function loadMoves(d: D): void {
  d.scratchA = d.peek(U(2) + d.unit);
  d.onPatrol = Math.floor(d.scratchA / 128);
  const rest = d.scratchA - 128 * d.onPatrol;
  d.moved = Math.floor(rest / 64);
  d.op = rest - 64 * d.moved;
}

/** U4: the fort level and the race. */
export function loadFort(d: D): void {
  d.scratchA = d.peek(U(4) + d.unit);
  d.fortLevel = Math.floor(d.scratchA / 32);
  d.race = d.scratchA - 32 * d.fortLevel;
}

/** U3 and U4 (with loadFort): carrying, patrol, nation; the fort level, the race. */
export function loadOrders(d: D): void {
  d.scratchA = d.peek(U(3) + d.unit);
  d.carrying = Math.floor(d.scratchA / 128);
  const rest = d.scratchA - 128 * d.carrying;
  d.patrol = Math.floor(rest / 32);
  d.nation = rest - 32 * d.patrol;
  loadFort(d);
}

/** U6: utype, owner. */
export function loadType(d: D): void {
  d.scratchA = d.peek(U(6) + d.unit);
  d.utype = Math.floor(d.scratchA / 3);
  d.owner = d.scratchA - 3 * d.utype;
}

/** U5 and U6 (with loadType): fatigue, ordinal; utype, owner. */
function loadFatigue(d: D): void {
  d.scratchA = d.peek(U(5) + d.unit);
  d.fatigue = Math.floor(d.scratchA / 10);
  d.ordinal = d.scratchA - 10 * d.fatigue;
  loadType(d);
}

/** U7 to U9: uslot, targetX, targetY. */
export function loadTargets(d: D): void {
  d.uslot = d.peek(U(7) + d.unit);
  d.targetX = d.peek(U(8) + d.unit);
  d.targetY = d.peek(U(9) + d.unit);
}

/** The position of slot `slot` of side `side` (the variables as they are): gslot, CX, CY. */
export function slotSquare(d: D): void {
  d.gslot = d.slot + 180 * d.side;
  d.CX = d.peek(UD + 4 * d.gslot);
  d.CY = d.peek(UD + 4 * d.gslot + 1);
}

/** Every field of unit `unit`, then slotSquare. */
export function loadUnit(d: D): void {
  loadTroops(d);
  loadMoves(d);
  loadOrders(d);
  loadFatigue(d);
  loadTargets(d);
  slotSquare(d);
}

/** U5, then U2, written back (U2 as the low byte of the sum, as the original stores it). */
export function writeMoves(d: D): void {
  d.poke(U(5) + d.unit, d.ordinal + 10 * d.fatigue);
  d.poke(U(2) + d.unit, (d.op + 64 * d.moved + 128 * d.onPatrol) % 256);
}

/** U3 written back. */
export function writeOrders(d: D): void {
  d.poke(U(3) + d.unit, d.nation + (128 * d.carrying + 32 * d.patrol));
}

/** Nation `nation`'s status. */
export function nationStatus(d: D): void {
  d.scratchA = d.peek(TU + 607 + d.nation);
  d.natStatus = Math.floor(d.scratchA / 50);
  d.natLow = d.scratchA - 50 * d.natStatus;
}

// ---- The unit panel --------------------------------------------------------------------------

/** The unit's name, where the text cursor is. */
export function unitName(d: D): void {
  if (d.nation !== 27) {
    printName(d, d.nation);
    print(d, ' ');
  }
  if (d.utype === 7) {
    const word = 77 + d.peek(TU + 384 + (d.unit - 219));
    if (word > 101 && word !== 104) printWord(d, word);
  }
  if (d.utype !== 7) {
    printWord(d, d.ordinal + 20);
    if (d.race < 22) {
      print(d, ' ');
      printWord(d, d.race + 30);
    }
  }
  print(d, ' ');
  printWord(d, d.utype + 8);
}

/** The unit's lines 22 and 23. */
export function unitLines(d: D): void {
  const ut = d.utype;
  at(d, 22, 1);
  spc(d, 39);
  at(d, 22, 1);
  if (ut < 3 || ut === 7 || ut === 8) {
    print(d, 'QUALITY:');
    num(d, d.quality);
    print(d, '  ');
  }
  if (ut !== 6 && ut !== 9) {
    print(d, 'FATIGUE:');
    num(d, d.fatigue);
    print(d, '  ');
  }
  if (ut !== 9) {
    print(d, 'OP:');
    num(d, d.op);
    print(d, '  ');
    if (ut < 2 || ut === 8) {
      print(d, 'FORT:');
      num(d, d.fortLevel);
    }
  }
  at(d, 23, 1);
  spc(d, 38);
  at(d, 23, 1);
  print(d, d.targetY > d.t.maxY || d.targetX > d.t.maxX ? 'NO ATTACK  ' : 'ATTACK  ');
  if (ut < 2 || ut > 6) {
    print(d, 'ITEM:');
    printWord(d, d.item + 142);
    print(d, '  ');
  }
  if (ut === 2 || ut === 3 || ut === 4 || ut === 6) {
    print(d, 'CARRY:');
    printWord(d, d.carrying + 6);
    print(d, '  ');
  }
  if (ut === 2) {
    print(d, 'PATROL:');
    printWord(d, d.patrol + (6 - (d.patrol === 2 ? 1 : 0)));
    print(d, '  ');
  }
}

/** The troops on row 21 for the units that have them, then unitLines. */
export function unitFigures(d: D): void {
  if (d.utype < 6 || d.utype === 8) {
    at(d, 21, 35);
    print(d, '#:');
    num(d, d.troops);
    cr(d);
  }
  unitLines(d);
}

/** The unit panel: the bottom lines cleared, the name on row 21, the figures. */
export function unitPanel(d: D): void {
  clearBottomLines(d);
  at(d, 21, 1);
  unitName(d);
  unitFigures(d);
}

// ---- The map's pieces ------------------------------------------------------------------------

/** The square one step away in direction `direction` (1 to 8) from (CX, CY): nx, ny; true if it is off the map. */
export function oneStepAway(d: D, direction: number): boolean {
  d.nx = d.CX + (d.peek(DT + 15 + direction) - 1);
  d.ny = d.CY + (d.peek(DT + 23 + direction) - 1);
  return d.nx < 0 || d.nx > d.t.maxX || d.ny < 0 || d.ny > d.t.maxY;
}

/** The listing of (nx, ny): UN + 0 … the first 11 slots, stackCount, stackSide. */
export function listing(d: D): void {
  const list = mapRoutines.unitsInSquare(d.st, d.t, d.nx, d.ny);
  d.listing = list;
  d.stackCount = 0;
  for (const e of list) {
    if (d.stackCount >= 11) break;
    d.poke(UN + d.stackCount, e.slot);
    d.stackCount = d.stackCount + 1;
  }
  d.stackSide = list[0]?.side ?? 255;
}

/** The search, range searchReach + 1 from slot `slot` (or CX, CY): the found list, and true if it found any. */
export function search(d: D): boolean {
  const hits = mapRoutines.searchUnits(d.st, d.t, {
    originSlot: d.slot,
    originSide: d.side as Side,
    targetSide: (1 - d.side) as Side,
    x: d.CX,
    y: d.CY,
    budget: 99,
    facing: 0,
    arcTest: 128,
    range: d.searchReach + 1,
    defaultHeight: 5,
    stopAtFirst: 0,
  });
  d.foundCount = hits.length;
  d.found = [0, ...hits.map((h) => h.slot)];
  return d.foundCount > 0;
}

/** CALL 3474: slot k of side s removed, (x, y) given for the display. */
export function removeSlot(d: D, s: number, k: number, x: number, y: number): void {
  const g = k + 180 * s;
  const ux = d.peek(UD + 4 * g);
  const uy = d.peek(UD + 4 * g + 1);
  mapRoutines.removeUnit(d.st, d.t, s as Side, k);
  const sc = d.scr;
  if (!sc) return;
  sc.poke(8, x);
  sc.poke(9, y);
  sc.poke(251, s);
  sc.poke(235, k);
  sc.map.changedSquare(ux, uy);
}

/** CALL 3471: slot k of side s placed at (x, y). */
export function placeSlot(d: D, s: number, k: number, x: number, y: number): void {
  const g = k + 180 * s;
  const free = d.peek(UD + 4 * g) === 255 && d.peek(UD + 4 * g + 1) === 255;
  mapRoutines.placeUnit(d.st, d.t, s as Side, k, x, y);
  const sc = d.scr;
  if (!sc) return;
  sc.poke(8, x);
  sc.poke(9, y);
  sc.poke(251, s);
  sc.poke(235, k);
  if (free && y <= d.t.maxY && x <= d.t.maxX) sc.map.changedSquare();
}

/** Slot `slot` of side `side` removed, (CX, CY) given. */
export const removeHere = (d: D): void => removeSlot(d, d.side, d.slot, d.CX, d.CY);

/** Slot `slot` of side `side` placed at (CX, CY), then unitLines. */
export function placeHere(d: D): void {
  placeSlot(d, d.side, d.slot, d.CX, d.CY);
  unitLines(d);
}

/** Whether the unit's nation is a mountain nation. */
export function mountainNation(d: D): boolean {
  return MOUNTAIN_NATIONS.includes(d.nation);
}

/** Whether a ground unit can't be put down at (nx, ny). */
export function cantPutDown(d: D): boolean {
  terrainAt(d);
  const t = d.terrain;
  const cant = t === 3 || t === 7 || t === 10 || t === 11 || t === 12 || t > 18;
  return t === 3 && mountainNation(d) ? false : cant;
}

/** The move's baseline, for ABORT. */
export function baseline(d: D): void {
  for (let k = 0; k <= 9; k++) d.poke(TU + 6 + k, d.peek(U(0) + d.unit + 255 * k));
  d.previousX = d.CX;
  d.previousY = d.CY;
  d.moveStartX = d.CX;
  d.moveStartY = d.CY;
  d.lastDirection = 0;
  d.progressX = d.CX;
  d.progressY = d.CY;
  d.stepsSinceCheck = 0;
  d.stepsTaken = 0;
  d.stopValue = 0;
}

/** ABORT's restore of the unit's ten bytes, with a point of fatigue. */
export function restore(d: D): void {
  for (let k = 0; k <= 9; k++) d.poke(U(0) + d.unit + 255 * k, d.peek(TU + 6 + k));
  loadUnit(d);
  if (d.fatigue < 24) d.fatigue = d.fatigue + 1;
  writeMoves(d);
  d.CX = d.moveStartX;
  d.CY = d.moveStartY;
}

/** The transport's cargo, from the units' bytes, into TU + 252 on. */
export function cargoList(d: D): void {
  d.cargoBig = 0;
  d.cargoCount = 0;
  if (d.carrying === 0) return;
  for (d.unit = 0; d.unit <= 254; d.unit++) {
    loadOrders(d);
    if (d.carrying !== 0 && d.peek(U(8) + d.unit) === d.selectedUnit) {
      loadType(d);
      if (d.utype < 2 || d.utype > 6) {
        d.poke(TU + 252 + d.cargoCount, d.unit);
        if (d.utype < 2 || d.utype === 8) d.cargoBig = d.cargoBig + 1;
        d.cargoCount = d.cargoCount + 1;
      }
    }
  }
  d.unit = d.selectedUnit;
  loadOrders(d);
  loadType(d);
}

/** squaresAway, the distance from (CX, CY) to (destX, destY). */
export function distanceToDestination(d: D): void {
  const columns = Math.abs(d.CX - d.destX);
  const rows = Math.abs(d.CY - d.destY);
  d.squaresAway = columns < rows ? rows : columns;
}

/** squaresAway, the distance from (CX, CY) to (progressX, progressY). */
export function distanceToCheckpoint(d: D): void {
  const columns = Math.abs(d.CX - d.progressX);
  const rows = Math.abs(d.CY - d.progressY);
  d.squaresAway = columns < rows ? rows : columns;
}

/** wantedDirection, AUTO MOVE's direction towards (destX, destY). */
export function directionTowards(d: D): void {
  distanceToDestination(d);
  const columns = Math.abs(d.CX - d.destX);
  const rows = Math.abs(d.CY - d.destY);
  const west = (): number => (d.destX < d.CX ? 1 : 0);
  const south = d.destY > d.CY ? 1 : 0;
  if (d.squaresAway === 1) {
    if (columns === 0) {
      d.wantedDirection = 1 + 4 * south;
      return;
    }
    if (rows === 0) {
      d.wantedDirection = 3 + 4 * west();
      return;
    }
  } else {
    if (rows > 2 * columns) {
      d.wantedDirection = 1 + 4 * south;
      return;
    }
    if (columns > 2 * rows) {
      d.wantedDirection = 3 + 4 * west();
      return;
    }
  }
  d.wantedDirection = 8 - 2 * south;
  if (d.destX > d.CX) d.wantedDirection = 2 + 2 * south;
}

/**
 * Stacking at (nx, ny) for the unit selectedUnit, from the listing as it stands. This repeats
 * steps.ts's step-7 counting (big units, fliers, fleets, the roomy squares) because D needs the
 * numbers themselves in its variables, at the stop check and UNLOAD, where the rule gives only a
 * verdict. The two must agree: a change to the stacking rule goes into both.
 */
export function stacking(d: D): void {
  loadType(d);
  d.bigCount = d.utype < 2 || d.utype === 8 ? 1 : 0;
  d.flierCount = d.utype > 2 && d.utype < 6 ? 1 : 0;
  d.fleetCount = 0;
  terrainAt(d);
  d.limitsBroken = 0;
  if (d.stackCount > 0) {
    for (let i = 0; i < d.stackCount; i++) {
      d.slot = d.peek(UN + i);
      d.unit = d.peek(SL + d.slot + 180 * d.stackSide);
      if (d.unit === d.selectedUnit) continue;
      loadType(d);
      if (d.utype < 2 || d.utype === 8) d.bigCount = d.bigCount + 1;
      if (d.utype > 2 && d.utype < 6) d.flierCount = d.flierCount + 1;
      if (d.utype === 2) d.fleetCount = d.fleetCount + 1;
    }
    const roomy = d.terrain === 9 || d.terrain === 18 ? 1 : 0;
    d.limitsBroken = (d.bigCount > 2 + roomy ? 1 : 0) + (d.flierCount > 2 ? 1 : 0);
    d.unit = d.selectedUnit;
    loadType(d);
    d.slot = d.uslot;
  }
}

/** A fleet next to an enemy patrol: whether one of the units found is on patrol. */
export function patrolNearby(d: D): boolean {
  d.searchReach = 1;
  if (!search(d)) return false;
  let patrolling = false;
  const hits = d.foundCount;
  for (d.stackCount = 0; ; d.stackCount++) {
    d.slot = d.found[d.stackCount + 1]!;
    d.unit = d.peek(d.slot + SL + 180 * (1 - d.side));
    loadOrders(d);
    loadType(d);
    if (d.utype === 2 && d.patrol === 1) patrolling = true;
    if (d.stackCount + 1 > hits - 1) break;
  }
  d.stackCount = hits;
  d.unit = d.selectedUnit;
  d.slot = d.peek(d.unit + U(7));
  loadOrders(d);
  loadType(d);
  return patrolling;
}

/**
 * The side's first free slot into `slot`; whether one was found. With none, `slot` is whatever
 * scratchB holds, the row length the UNLOAD menu's keys set (the stray read the rules fix
 * `unload-full` stops).
 */
export function freeSlot(d: D): boolean {
  const last = 179 - 20 * d.side;
  for (d.slot = 0; d.slot <= last; d.slot++) {
    slotSquare(d);
    if (d.CX === 255) return true;
  }
  d.slot = d.scratchB;
  return false;
}

/** The cargo list closed up. */
export function closeCargoList(d: D): void {
  let kept = 0;
  for (let k = 0; k <= 9; k++) {
    const entry = d.peek(TU + 252 + k);
    if (entry < 255) {
      d.poke(TU + 252 + kept, entry);
      kept = kept + 1;
    }
  }
}
