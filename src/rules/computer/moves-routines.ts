// Module C's small routines, written from docs/rules/computer-moves.md, Parts 2 to 5: reading a
// unit's fields, a slot's square and a nation's status, U3 written back; the distances, the
// slot's target, the target written, the waypoint taken, a neighbour and the heading; a square's
// units, its terrain, the zone of control, the searches, a unit taken off and put on, the square
// redrawn, the window and the cursor; stacking, the country walk, a mountain nation and an enemy
// fleet on patrol. Each sets exactly the values the doc lists, on C's value store (moves-values.ts),
// which every part shares, and nothing is local: a value a routine sets stays set after it returns.
//
// A C is made once when the module starts: its context, its pages object (with the context's stray
// reader as `stale`), and its DATA, read in order from its file. The draws go through `draw`, which
// names C's keyed stream first when the context has one.

import type { DrawFPagesApi, MapTablesApi, ModuleContext } from '../../engine/api';
import { fac } from '../../engine/applesoft/fac';
import { tileCode } from '../../engine/rules/context';
import { COUNTRY_DATA, COUNTRY_INDEX, MG, NA, SL, type StateBlock, TU, UD, UN } from '../../engine/state/block';
import type { Side } from '../../engine/state/units';
import { mapRoutines } from '../map/routines';
import { DataReader, compiledFor, pageByte, pokeLow } from './shared';
import { type CValue, CValues } from './moves-values';

/** The areas (computer-moves.md, "Terms and names"). */
export const RX = 64280;
export const TGX = NA + 186;
export const TGY = NA + 366;
export const DT = TU + 672;

/** The unit arrays: the byte Uk + unit is the unit's field k. */
export const U0 = MG;
export const U1 = MG + 255;
export const U2 = MG + 255 * 2;
export const U3 = MG + 255 * 3;
export const U4 = MG + 255 * 4;
export const U5 = MG + 255 * 5;
export const U6 = MG + 255 * 6;
export const U7 = MG + 255 * 7;
export const U8 = MG + 255 * 8;
export const U9 = MG + 255 * 9;

/** A flag: 1 when the condition holds, else 0. */
export const flag = (b: boolean): number => (b ? 1 : 0);

/** INT(1 + 8 × RND), in the FAC: RND times 8, plus 1, then INT, stored (a draw). */
export const randomDirection = (c: C): number => fac(c.draw()).mul(8).add(1).int().st();

/** k × RND, stored (a draw). */
export const times = (c: C, k: number): number => fac(c.draw()).mul(k).st();

export class C extends CValues {
  readonly ctx: ModuleContext;
  readonly st: StateBlock;
  readonly t: MapTablesApi;
  /** C's result pages, made once with the context's stray reader. */
  readonly pages: DrawFPagesApi;
  readonly #data: DataReader;

  constructor(ctx: ModuleContext) {
    super();
    this.ctx = ctx;
    this.st = ctx.state;
    this.t = ctx.tables;
    this.pages = mapRoutines.pages(ctx.strayRead);
    this.#data = new DataReader(ctx.files!('C'));
  }

  /** READ: C's next DATA item, as a number. */
  readData(): number {
    return this.#data.next();
  }

  /** PEEK of a page byte ($0800–$09FF). */
  page(a: number): number {
    return pageByte(this.pages, a);
  }

  /** A poke with the low byte rule ("Big numbers"): 256 stores 0, −1 stores 255. */
  pokeLow(a: number, v: number): void {
    pokeLow(this.st, a, v);
  }

  /** The compiled FOR on one of C's values ("How the parts are written"). */
  forLoop(name: CValue, from: number, to: number, body: () => void): void {
    compiledFor<CValues>(this, name, from, to, body);
  }

  /** RND, after rndKey('highlord', the byte TU, unit) when the context has rndKey ("The draws"). */
  draw(): number {
    if (this.ctx.rndKey) this.ctx.rndKey('highlord', this.st.peek(TU), this.unit);
    return this.ctx.rnd();
  }

  // ---- Part 2: reading a unit ----

  /** Troops, quality and item. */
  readTroops(): void {
    this.str = this.st.peek(U0 + this.unit);
    this.workB = this.st.peek(U1 + this.unit);
    this.workA = Math.floor(this.workB / 128);
    this.str = this.str + 256 * this.workA;
    this.workC = this.workB - 128 * this.workA;
    this.quality = Math.floor(this.workC / 15);
    this.item = this.workC - 15 * this.quality;
  }

  /** Operation points and the moved bit. */
  readOps(): void {
    this.workB = this.st.peek(U2 + this.unit);
    this.workA = this.workB - 128 * Math.floor(this.workB / 128);
    this.moved = Math.floor(this.workA / 64);
    this.op = this.workA - 64 * this.moved;
  }

  /** Carrying, patrol and nation; then the race. */
  readNation(): void {
    this.workB = this.st.peek(U3 + this.unit);
    this.carrying = Math.floor(this.workB / 128);
    this.workA = this.workB - 128 * this.carrying;
    this.patrol = Math.floor(this.workA / 32);
    this.nation = this.workA - 32 * this.patrol;
    this.readRace();
  }

  /** The race: U4's low five bits. */
  readRace(): void {
    this.workB = this.st.peek(U4 + this.unit);
    this.race = this.workB - 32 * Math.floor(this.workB / 32);
  }

  /** Fatigue and ordinal; then the type. */
  readFatigue(): void {
    this.workB = this.st.peek(U5 + this.unit);
    this.fatigue = Math.floor(this.workB / 10);
    this.ordinal = this.workB - 10 * this.fatigue;
    this.readType();
  }

  /** Type and owner. */
  readType(): void {
    this.workB = this.st.peek(U6 + this.unit);
    this.utype = Math.floor(this.workB / 3);
    this.owner = this.workB - 3 * this.utype;
  }

  /** The orders: U7, U8 and U9. */
  readOrders(): void {
    this.uslot = this.st.peek(U7 + this.unit);
    this.ax = this.st.peek(U8 + this.unit);
    this.ay = this.st.peek(U9 + this.unit);
  }

  /** A slot's square in side's list. */
  readSlotSquare(): void {
    this.entry = this.slot + 180 * this.side;
    this.x = this.st.peek(UD + 4 * this.entry);
    this.y = this.st.peek(UD + 1 + 4 * this.entry);
  }

  /** Everything. */
  readUnit(): void {
    this.readTroops();
    this.readOps();
    this.readNation();
    this.readFatigue();
    this.readOrders();
    this.readSlotSquare();
  }

  /** A nation's status and low part. */
  readNationStatus(): void {
    this.workB = this.st.peek(TU + 607 + this.nation);
    this.status = Math.floor(this.workB / 50);
    this.low = this.workB - 50 * this.status;
  }

  /** U3 written back. */
  writeNation(): void {
    this.st.poke(U3 + this.unit, this.nation + 128 * this.carrying + 32 * this.patrol);
  }

  // ---- Part 3: squares, distances and directions ----

  /** The distance from (x, y) to (ax, ay). */
  measureDistance(): void {
    this.workB = Math.abs(this.x - this.ax);
    this.workA = Math.abs(this.y - this.ay);
    this.dist = this.workB;
    if (this.workB < this.workA) this.dist = this.workA;
  }

  /** The distance from (x, y) to (fourX, fourY). */
  measureProgress(): void {
    this.workB = Math.abs(this.x - this.fourX);
    this.workA = Math.abs(this.y - this.fourY);
    this.dist = this.workB;
    if (this.workB < this.workA) this.dist = this.workA;
  }

  /** The slot's target, and the distance to it. */
  readTargetDistance(): void {
    this.ax = this.st.peek(TGX + this.slot);
    this.ay = this.st.peek(TGY + this.slot);
    this.measureDistance();
  }

  /** The slot's target written (the low byte of each). */
  writeTarget(): void {
    this.pokeLow(TGX + this.slot, this.tx);
    this.pokeLow(TGY + this.slot, this.ty);
  }

  /** The waypoint becomes the target. */
  makeWaypointTarget(): void {
    this.tx = this.st.peek(U8 + this.unit);
    this.ty = this.st.peek(U9 + this.unit);
    this.ax = this.tx;
    this.ay = this.ty;
    this.measureDistance();
    this.writeTarget();
    this.arrived = 1;
  }

  /** The neighbour of (x, y) in direction workA − 15, into (qx, qy); workB 1 off the map. */
  findNeighbour(): void {
    this.workC = 0;
    this.workB = this.st.peek(DT + this.workA + 8 * this.workC) - 1;
    this.workC = 1;
    this.qx = this.x + this.workB;
    this.workB = this.st.peek(DT + this.workA + 8) - 1;
    this.qy = this.y + this.workB;
    this.workB = flag(this.qx < 0 || this.qx > this.t.maxX || this.qy < 0 || this.qy > this.t.maxY);
  }

  /** The heading from (x, y) towards (ax, ay), with dist, workB and workA as measureDistance left them. */
  findHeading(): void {
    if (this.dist === 1) {
      this.measureDistance();
      this.workC = flag(this.ay > this.y);
      if (this.workB === 0) {
        this.heading = 1 + 4 * this.workC;
        return;
      }
      if (this.workA === 0) {
        this.heading = 3 + 4 * flag(this.ax < this.x);
        return;
      }
    } else {
      this.workC = flag(this.ay > this.y);
      if (this.workA > 2 * this.workB) {
        this.heading = 1 + 4 * this.workC;
        return;
      }
      if (this.workB > 2 * this.workA) {
        this.heading = 3 + 4 * flag(this.ax < this.x);
        return;
      }
    }
    this.heading = 8 - 2 * this.workC;
    if (this.ax > this.x) this.heading = 2 + 2 * this.workC;
  }

  // ---- Part 4: the map routines and the screen's small steps ----

  /** A square's units: their slots into UN on (at most 11), their count and the first's side. */
  listUnitsInSquare(): void {
    this.pages.square(mapRoutines.unitsInSquare(this.st, this.t, this.qx, this.qy));
    const first = this.pages.p08;
    this.n = 0;
    for (;;) {
      this.workB = first[128 + this.n]!;
      if (!(this.workB < 255 && this.n < 11)) break;
      this.st.poke(UN + this.n, this.workB);
      this.n += 1;
    }
    this.sqSide = first[0]!;
  }

  /** A square's tile code and terrain. */
  readTerrain(): void {
    this.tile = tileCode(this.st, this.qx, this.qy);
    this.terrain = this.st.peek(TU + 94 + this.tile);
  }

  /** The zone of control: workA 1 when an enemy of 1 − side is in (qx, qy) or next to it. */
  checkZoneOfControl(): void {
    const z = mapRoutines.zoneOfControl(this.st, this.t, this.side as Side, this.qx, this.qy);
    this.pages.zoc(z);
    this.workA = flag(z.total !== 0);
  }

  /** The enemy within search distance 1 of slot's square. */
  findEnemyBeside(): void {
    this.searchReach = 1;
    this.findEnemyNear();
  }

  /** The enemy within search distance searchReach of slot's square: workD whether any. */
  findEnemyNear(): void {
    const hits = mapRoutines.searchUnits(this.st, this.t, {
      originSlot: this.slot,
      originSide: this.side as Side,
      targetSide: (1 - this.side) as Side,
      x: this.x,
      y: this.y,
      budget: 4,
      facing: 0,
      arcTest: 128,
      range: this.searchReach + 1,
      defaultHeight: 5,
      stopAtFirst: 0,
    });
    this.pages.search(hits);
    this.workD = flag(this.page(2304) > 0);
  }

  /** A search from (x, y): side searchForSide's units within searchReach, seen by side searchFromSide. */
  searchFromSquare(): void {
    const hits = mapRoutines.searchUnits(this.st, this.t, {
      originSlot: 255,
      originSide: this.searchFromSide as Side,
      targetSide: this.searchForSide as Side,
      x: this.x,
      y: this.y,
      budget: 99,
      facing: 0,
      arcTest: 128,
      range: this.searchReach + 1,
      defaultHeight: 5,
      stopAtFirst: 0,
    });
    this.pages.search(hits);
  }

  /** The slot taken off the map; with a screen, its old square redrawn. */
  removeUnitFromSquare(): void {
    const s = this.side;
    const e = UD + 4 * (this.slot + 180 * s);
    const ox = this.st.peek(e);
    const oy = this.st.peek(e + 1);
    mapRoutines.removeUnit(this.st, this.t, s as Side, this.slot);
    const scr = this.ctx.screen;
    if (scr) {
      scr.poke(8, this.x);
      scr.poke(9, this.y);
      scr.poke(251, s);
      scr.poke(235, this.slot);
      scr.map.changedSquare(ox, oy);
    }
  }

  /** The slot put on (px, py), (x, y) unless given; with a screen, the square drawn when it was free. */
  placeUnitOnSquare(px = this.x, py = this.y): void {
    const s = this.side;
    const e = UD + 4 * (this.slot + 180 * s);
    const free = this.st.peek(e) === 255 && this.st.peek(e + 1) === 255;
    mapRoutines.placeUnit(this.st, this.t, s as Side, this.slot, px, py);
    const scr = this.ctx.screen;
    if (scr) {
      scr.poke(8, px);
      scr.poke(9, py);
      scr.poke(251, s);
      scr.poke(235, this.slot);
      if (free && px <= this.t.maxX && py <= this.t.maxY) scr.map.changedSquare();
    }
  }

  /** The square (x, y) redrawn. */
  redrawSquare(): void {
    const scr = this.ctx.screen;
    if (!scr) return;
    scr.poke(8, this.x);
    scr.poke(9, this.y);
    scr.call(3531);
  }

  /** The window on (x, y), then the cursor there, each with its pause. */
  showWindow(): void {
    const scr = this.ctx.screen;
    if (!scr) return;
    scr.poke(8, this.x);
    scr.poke(9, this.y);
    scr.call(3534);
    scr.work(530000);
    this.showCursor();
    scr.work(330000);
  }

  /** The cursor on (x, y). */
  showCursor(): void {
    const scr = this.ctx.screen;
    if (!scr) return;
    scr.poke(8, this.x);
    scr.poke(9, this.y);
    scr.call(3492);
  }

  // ---- Part 5: stacking, the country, and two checks ----

  /** Stacking at (qx, qy) for mover, after a listing of (qx, qy) by listUnitsInSquare. */
  checkStacking(): void {
    this.readType();
    this.big = flag(this.utype < 2 || this.utype === 8);
    this.fliers = flag(this.utype > 2 && this.utype < 6);
    this.fleets = 0;
    this.over = 0;
    this.readTerrain();
    if (this.n !== 0) {
      this.forLoop('workE', 0, this.n - 1, () => {
        this.slot = this.st.peek(UN + this.workE);
        this.unit = this.st.peek(SL + this.slot + 180 * this.sqSide);
        this.readType();
        if (this.unit !== this.mover) {
          this.big = this.big + flag(this.utype < 2 || this.utype === 8);
          this.fliers = this.fliers + flag(this.utype > 2 && this.utype < 6);
          this.fleets = this.fleets + flag(this.utype === 2);
        }
      });
      this.over = flag(this.big > 2 + flag(this.terrain === 9 || this.terrain === 18)) + flag(this.fliers > 2);
      this.unit = this.mover;
      this.readType();
      this.slot = this.st.peek(U7 + this.unit);
    }
    this.water = flag(this.terrain === 7 || (this.terrain > 8 && this.terrain < 12) || this.tile < 21);
    this.over = this.over + flag(this.n > 9) * (1 - this.over);
  }

  /** The country of (qx, qy): the country map's walk down the column (27: none). */
  findCountry(): void {
    this.workA = COUNTRY_DATA + this.st.peek(COUNTRY_INDEX + this.qx) + 255 * flag(this.qx > 39);
    this.passedValue = 0;
    for (;;) {
      this.workC = this.st.peek(this.workA);
      this.workA = this.workA + 1;
      this.workD = Math.floor(this.workC / 32);
      this.countryLow = this.workC - 32 * this.workD;
      this.passedValue = 1 + this.passedValue + this.workD + 15 * flag(this.countryLow === 30);
      if (this.countryLow === 31) {
        this.country = 27;
        return;
      }
      if (!(this.qy >= this.passedValue)) break;
    }
    if (this.countryLow === 30) this.countryLow = 27;
    this.country = this.countryLow;
  }

  /** workA 1 for a mountain nation. */
  checkMountainNation(): void {
    const n = this.nation;
    this.workA = flag(n === 0 || n === 5 || n === 6 || n === 21 || n === 24);
  }

  /** An enemy fleet on patrol next to the moving fleet: workD 1 if one is. */
  findEnemyFleetBeside(): void {
    this.searchReach = 1;
    this.findEnemyBeside();
    if (this.workD === 0) return;
    this.workD = 0;
    this.otherSide = 1 - this.side;
    this.workC = this.page(2304);
    this.forLoop('n', 0, this.workC - 1, () => {
      this.slot = this.page(2305 + this.n);
      this.unit = this.st.peek(SL + this.slot + 180 * this.otherSide);
      this.readNation();
      this.readType();
      if (this.utype === 2 && this.patrol === 1) this.workD = 1;
    });
    this.unit = this.mover;
    this.slot = this.st.peek(U7 + this.unit);
    this.readNation();
    this.readType();
  }
}
