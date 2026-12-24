// Module B's small routines, written from docs/rules/objectives.md, Parts 2 to 4: reading a unit's
// fields, a slot's square, a nation's status, a slot's objective, a capital and a gathering point;
// assign; a unit's strength (with the FAC) and the tallies and classes; the search, a square's
// units, its terrain, the distance, a direction, a step and a square's region. Each sets exactly
// the values the doc lists, on B's value store (values.ts), which every part shares.
//
// A B is made once when the module starts: its context, its pages object (with the context's
// stray reader as `stale`), and its DATA, read in order from its file (items 0 to 103 by Part 1,
// 104 on by Part 21).

import type { DrawFPagesApi, MapTablesApi, ModuleContext } from '../../engine/api';
import { fac } from '../../engine/applesoft/fac';
import { tileCode } from '../../engine/rules/context';
import { MG, NA, type StateBlock, TU, UD, UN } from '../../engine/state/block';
import { mapRoutines } from '../map/routines';
import { DataReader, compiledFor, pageByte, pokeLow } from './shared';
import { BValues, type NumberValue } from './values';

/** The areas (objectives.md, "Terms and names"). */
export const RX = 64280;
export const OBJ = 59140;
export const TGX = NA + 186;
export const TGY = NA + 366;
export const DT = TU + 672;

/** The unit arrays: the byte Uk + unit is the unit's field k. */
export const U0 = MG;
export const U1 = MG + 255;
export const U3 = MG + 255 * 3;
export const U5 = MG + 255 * 5;
export const U6 = MG + 255 * 6;
export const U7 = MG + 255 * 7;
export const U8 = MG + 255 * 8;
export const U9 = MG + 255 * 9;

export class B extends BValues {
  readonly ctx: ModuleContext;
  readonly st: StateBlock;
  readonly t: MapTablesApi;
  /** B's result pages, made once with the context's stray reader. */
  readonly pages: DrawFPagesApi;
  readonly #data: DataReader;

  constructor(ctx: ModuleContext) {
    super();
    this.ctx = ctx;
    this.st = ctx.state;
    this.t = ctx.tables;
    this.pages = mapRoutines.pages(ctx.strayRead);
    this.#data = new DataReader(ctx.files!('B'));
  }

  /** READ: B's next DATA item, as a number. */
  readData(): number {
    return this.#data.next();
  }

  /** PEEK of a page byte ($0800–$09FF). */
  page(a: number): number {
    return pageByte(this.pages, a);
  }

  /** The word at a: high byte first. */
  word(a: number): number {
    return 256 * this.st.peek(a) + this.st.peek(a + 1);
  }

  /** A poke with the low byte rule: a number above 255 stores its low byte. */
  pokeLow(a: number, v: number): void {
    pokeLow(this.st, a, v);
  }

  /**
   * The compiled FOR on one of B's values: the limit worked out once, the body run at least
   * once, the value up by 1 after each pass and the loop over when it passes the limit. A body
   * that sets the value leaves the loop at the check.
   */
  forLoop(name: NumberValue, from: number, to: number, body: () => void): void {
    compiledFor<BValues>(this, name, from, to, body);
  }

  // ---- Part 2: reading units, slots and nations ----

  /** A unit's troops, quality and item. */
  readTroops(): void {
    this.workA = this.st.peek(U1 + this.unit);
    this.workB = Math.floor(this.workA / 128);
    this.str = this.st.peek(U0 + this.unit) + 256 * this.workB;
    this.workC = this.workA - 128 * this.workB;
    this.quality = Math.floor(this.workC / 15);
    this.item = this.workC - 15 * this.quality;
  }

  /** A unit's nation, and whether it carries units. */
  readUnitNation(): void {
    this.workA = this.st.peek(U3 + this.unit);
    this.carrying = Math.floor(this.workA / 128);
    this.workB = this.workA - 128 * this.carrying;
    this.unitNation = this.workB - 32 * Math.floor(this.workB / 32);
  }

  /** A unit's fatigue and ordinal. */
  readFatigue(): void {
    this.workA = this.st.peek(U5 + this.unit);
    this.fatigue = Math.floor(this.workA / 10);
    this.ordinal = this.workA - 10 * this.fatigue;
  }

  /** A unit's type and owner. */
  readUnitType(): void {
    this.workA = this.st.peek(U6 + this.unit);
    this.utype = Math.floor(this.workA / 3);
    this.owner = this.workA - 3 * this.utype;
  }

  /** A slot's square in side's list. */
  readSlotSquare(): void {
    this.slotEntry = this.slot + 180 * this.side;
    this.px = this.st.peek(UD + 4 * this.slotEntry);
    this.py = this.st.peek(UD + 1 + 4 * this.slotEntry);
  }

  /** The status of nation unitNation, and its low part. */
  readNationStatus(): void {
    this.workA = this.st.peek(TU + 607 + this.unitNation);
    this.status = Math.floor(this.workA / 50);
    this.low = this.workA - 50 * this.status;
  }

  /** A slot's objective, split into its order and its nation. */
  readSlotObjective(): void {
    this.workA = this.st.peek(OBJ + this.slot);
    this.slotOrder = Math.floor(this.workA / 32);
    this.slotNation = this.workA - 32 * this.slotOrder;
  }

  /** Nation's capital, into ox, oy. */
  readCapital(): void {
    this.ox = this.st.peek(NA + 2 * this.nation);
    this.oy = this.st.peek(NA + 2 * this.nation + 1);
  }

  /** Gathering point key, into ox, oy. */
  readGatheringPoint(): void {
    this.ox = this.st.peek(NA + 80 + 2 * this.key);
    this.oy = this.st.peek(NA + 81 + 2 * this.key);
  }

  /** assignTarget: slot's target (tx, ty) and objective (nation, order). */
  assign(): void {
    this.st.poke(TGX + this.slot, this.tx);
    this.st.poke(TGY + this.slot, this.ty);
    this.st.poke(OBJ + this.slot, this.nation + 32 * this.order);
  }

  // ---- Part 3: a unit's strength, the tallies and the classes ----

  /** str, a unit's troops, turned into its strength. */
  workOutStrength(): void {
    if (this.utype === 6) return;
    if (this.utype === 7 || this.utype === 9) {
      this.str = 50 + (this.utype === 9 ? 1 : 0) * (300 + 350 * this.opening);
    }
    this.readFatigue();
    this.workB = 1 + (this.utype === 5 ? 1 : 0) * (149 + 150 * this.opening);
    const product = this.str * this.workB;
    const sum = 80 - this.fatigue + 10 * this.quality;
    this.str = fac(400).divInto(sum).mul(product).int().st();
  }

  /** A tally: tally side tallySide, band tallyBand. */
  readTally(): void {
    this.savedValue = NA + 50 + 9 * this.tallySide + 3 * this.tallyBand;
    this.bandStrength = this.word(this.savedValue);
    this.workB = this.st.peek(this.savedValue + 2);
  }

  /** A class's word: class workA. */
  readClassTotal(): void {
    this.workB = this.word(NA + 68 + 2 * this.workA);
  }

  // ---- Part 4: the map routines and the other small steps ----

  /** The search: sought's units within range of (px, py), into the pages. */
  searchForUnits(): void {
    const hits = mapRoutines.searchUnits(this.st, this.t, {
      originSlot: 255,
      originSide: this.seer as 0 | 1,
      targetSide: this.sought as 0 | 1,
      x: this.px,
      y: this.py,
      budget: 255,
      facing: 0,
      arcTest: 128,
      range: this.range + 1,
      defaultHeight: 5,
      stopAtFirst: 0,
    });
    this.pages.search(hits);
  }

  /** A square's units: their slots into UN on (at most 11), their count and the first's side. */
  listUnitsInSquare(): void {
    this.pages.square(mapRoutines.unitsInSquare(this.st, this.t, this.qx, this.qy));
    const first = this.pages.p08;
    this.unitsHere = 0;
    for (;;) {
      this.workA = first[128 + this.unitsHere]!;
      if (!(this.workA < 255 && this.unitsHere < 11)) break;
      this.st.poke(UN + this.unitsHere, this.workA);
      this.unitsHere += 1;
    }
    this.firstSide = first[0]!;
  }

  /** A square's tile code and terrain. */
  readTerrain(): void {
    this.tile = tileCode(this.st, this.qx, this.qy);
    this.workB = this.tile;
    this.terrain = this.st.peek(TU + 94 + this.tile);
  }

  /** The distance from (px, py) to (ox, oy). */
  measureDistance(): void {
    this.workA = Math.abs(this.px - this.ox);
    this.workB = Math.abs(this.py - this.oy);
    this.d = Math.max(this.workA, this.workB);
  }

  /** The direction from (px, py) towards (ox, oy). */
  findDirection(): void {
    this.measureDistance();
    this.downFlag = this.oy > this.py ? 1 : 0;
    if (this.workA === 0) {
      this.dir = 1 + 4 * this.downFlag;
      return;
    }
    if (this.workB === 0) {
      this.dir = 3 + 4 * (this.ox < this.px ? 1 : 0);
      return;
    }
    this.dir = 8 - 2 * this.downFlag;
    if (this.ox > this.px) this.dir = 2 + 2 * this.downFlag;
  }

  /** stepCount steps from (px, py) in direction workB − 15, into (qx, qy); workA 1 off the map. */
  stepToNeighbour(): void {
    this.downFlag = 0;
    this.workA = this.st.peek(DT + this.workB + 8 * this.downFlag) - 1;
    this.downFlag = 1;
    this.qx = this.px + this.workA * this.stepCount;
    this.workA = this.st.peek(DT + this.workB + 8) - 1;
    this.qy = this.py + this.workA * this.stepCount;
    const off = this.qx < 0 || this.qx > this.t.maxX || this.qy < 0 || this.qy > this.t.maxY;
    this.workA = off ? 1 : 0;
  }

  /** The region (0–13) of the square (px, py), into workA: the first that fits. */
  findRegion(): void {
    const x = this.px;
    const y = this.py;
    let r: number;
    if (x > 63) r = 13;
    else if (x > 20 && x < 34 && y < 29) r = 10;
    else if (x > 33 && x < 49 && y > 33) r = 0;
    else if (x > 48 && y > 33) r = 1;
    else if (x > 33 && x < 43 && y > 26 && y < 34) r = 2;
    else if (x > 42 && x < 49 && y > 26 && y < 34) r = 3;
    else if (x > 42 && x < 49 && y > 20 && y < 27) r = 4;
    else if (x > 38 && x < 43 && y < 12) r = 8;
    else if (x > 42 && y < 12) r = 7;
    else if (x > 46 && y > 11 && y < 21) r = 6;
    else if (x > 48 && y > 20 && y < 34) r = 5;
    else if (x > 33 && x < 47 && y < 27) r = 9;
    else if (x < 34 && y > 28) r = 11;
    else r = 12;
    this.workA = r;
  }
}
