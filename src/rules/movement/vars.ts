// Module D's values (docs/rules/movement.md, "Terms and names"): D is one loop of labelled places
// joined by jumps, and keeps its values in variables global to the module, all 0 when D starts,
// which carry from one place to the next. They are kept here as one object, `D`, that every place
// reads and writes, named as the doc's "Names" table names them. Nothing here is written into
// main memory.

import type { KeyWait, MapTablesApi, ModuleContext, ScreenApi, SlotRef } from '../../engine/api';
import { MG, SL, StateBlock, TU, UD, UN } from '../../engine/state/block';

export { MG, SL, TU, UD, UN };

/** Unit array k (MG, U1, … U9), each 255 bytes. */
export const U = (k: number): number => MG + 255 * k;
/** The direction table: the byte DT + 15 + dir is dir's x offset plus 1, DT + 23 + dir its y offset plus 1. */
export const DT = TU + 672;
/** MENU.DAT in the state block: 43 texts, each ended by 255, bit 7 of each character set. */
export const MENU_DAT = 0xe566;

/** A place of D, by its name (the doc's "D's places"). */
export type Place = string;
/** Where a place goes: another place, or a number D returns (its next module). */
export type Go = Place | number;
/** A place: it runs, yields its waits, and says where D goes next. */
export type PlaceFn = (d: D) => Generator<KeyWait, Go, number>;

/** D's variables, all 0 (the text empty) at each start, with the context they work on. */
export class D {
  readonly st: StateBlock;
  readonly t: MapTablesApi;
  readonly scr: ScreenApi | undefined;

  constructor(readonly ctx: ModuleContext, readonly fromMap: boolean) {
    this.st = ctx.state;
    this.t = ctx.tables;
    this.scr = ctx.screen;
  }

  // The cursor, the squares, the side and the units.
  turn = 0;
  side = 0;
  CX = 0;
  CY = 0;
  nx = 0;
  ny = 0;
  slot = 0;
  gslot = 0;
  unit = 0;
  selectedUnit = 0;

  // The listing and the found list (the search's, D's $0900).
  stackCount = 0;
  stackSide = 0;
  /** The last listing's entries, all of them (D's $0800 and $0880). */
  listing: SlotRef[] = [];
  foundCount = 0;
  /** The found list's hits by number, from 1 (index 0 unused). */
  found: number[] = [];

  // Selections and scratch. scratchA to scratchG are the compiler's scratch values: each keeps
  // the name of the role its row in the doc's table lists first, and the aliases below are the
  // other roles that a later routine reads across calls (the others are locals in the code).
  menuChoice = 0;
  moveChoice = 0;
  /** The unit menu's item number. */
  scratchD = 0;
  /** A row: the main menu's 23, the attack target's. */
  scratchE = 0;
  /** A loop's counter, kept by the places that go on with it (GET's list, ITEM's and LOAD's candidates). */
  scratchG = 0;
  /** DISPLAY UNITS' loop counter. */
  scratchF = 0;
  /** The byte a load has just read. */
  scratchA = 0;
  /** The key's code, then the key reader's row length. */
  scratchB = 0;
  /** The key reader's number of items. */
  scratchC = 0;
  searchReach = 0;
  limitsBroken = 0;
  bigCount = 0;
  flierCount = 0;
  fleetCount = 0;
  messageText = '';

  // The fields of the unit last loaded.
  troops = 0;
  quality = 0;
  item = 0;
  onPatrol = 0;
  moved = 0;
  op = 0;
  carrying = 0;
  patrol = 0;
  nation = 0;
  fortLevel = 0;
  race = 0;
  fatigue = 0;
  ordinal = 0;
  utype = 0;
  owner = 0;
  uslot = 0;
  targetX = 0;
  targetY = 0;
  natStatus = 0;
  natLow = 0;

  // The map's lookups.
  terrain = 0;
  tile = 0;
  country = 0;
  fromTerrain = 0;
  mclass = 0;

  // The move's.
  moveStartX = 0;
  moveStartY = 0;
  previousX = 0;
  previousY = 0;
  lastDirection = 0;
  wantedDirection = 0;
  stopValue = 0;
  distanceLeft = 0;
  refusedTries = 0;
  destX = 0;
  destY = 0;
  squaresAway = 0;
  progressX = 0;
  progressY = 0;
  stepsTaken = 0;
  stepsSinceCheck = 0;
  moveCost = 0;
  /** What the last step made took from OP (the abort-refund fix's, not the original's). */
  paid = 0;

  // The transport's.
  transportUnit = 0;
  cargoBig = 0;
  cargoCount = 0;
  sameSquareLoad = 0;
  transportMoved = 0;
  anyLoaded = 0;
  unloadTotal = 0;
  unloadTry = 0;

  // The key reader's.
  KY = 0;
  keyMode = 0;
  selectedItem = 0;
  drawnItem = 0;
  arrowCode = 0;

  // The same values in other roles, kept in the variable named beside each (the doc's "Names"):
  // a routine in that role uses the alias, and the value is shared across routines like the rest.
  /** scratchD: the attack target's column. */
  get targetColumn(): number { return this.scratchD; }
  set targetColumn(v: number) { this.scratchD = v; }
  /** scratchE: the attack target's row. */
  get targetRow(): number { return this.scratchE; }
  set targetRow(v: number) { this.scratchE = v; }
  /** scratchD: LOAD's number of candidates, which makeLoad reduces. */
  get loadableCount(): number { return this.scratchD; }
  set loadableCount(v: number) { this.scratchD = v; }
  /** limitsBroken: the item ITEM's giver holds, kept for the transfer. */
  get givenItem(): number { return this.limitsBroken; }
  set givenItem(v: number) { this.limitsBroken = v; }
  /** searchReach: UNLOAD's number of the cargo unit, which counts up across its places. */
  get cargoIndex(): number { return this.searchReach; }
  set cargoIndex(v: number) { this.searchReach = v; }

  peek(a: number): number {
    return this.st.peek(a);
  }

  poke(a: number, v: number): void {
    this.st.poke(a, v);
  }

  /** MENU.DAT text i, as the state block holds it now, each character with bit 7 cleared. */
  menuText(i: number): string {
    let a = MENU_DAT;
    for (let k = 0; k < i; k++) {
      while (this.peek(a) !== 255) a++;
      a++;
    }
    let s = '';
    for (let b = this.peek(a); b !== 255; b = this.peek(++a)) s += String.fromCharCode(b & 0x7f);
    return s;
  }
}
