// The map display, written from docs/rules/map-display.md: DRAW.F's map window (20 × 10
// squares of 2 × 2 text cells) and full-map view (40 × 20 cells), the units' icons, the cursor
// (a square drawn inverted), the window's scrolls and the cursor's step. The display keeps
// nothing of its own: every zero-page, page 3 and table byte is read from the screen's `ram`
// each time and written there as a plain byte; the position entries, the map, the tile
// graphics and the hi-res page go through the screen's `peek` and `poke`.

import type { MapDisplayApi, MapDisplayFactory, ScreenApi } from '../../engine/api';
import { rowBase } from '../../engine/apple2-screen';

// Zero page.
const ADDR = 0x00; // $00, $01: the map byte's address
const SX = 0x08;
const SY = 0x09;
const PROD = 0x19; // $19–$1C: the address's product
const WCOL = 0x1d;
const WROW = 0x1e;
const SLOT_COUNT = 0xeb;
const EC = 0xec;
const F9 = 0xf9;
const FA = 0xfa;
const FB = 0xfb;
const START_X = 0xfc;
const START_COL = 0xfd;
const AFTER_SLOTS = 0xfe; // $FE, $FF

// Page 3.
const END_COL = 0x0307;
const END_ROW = 0x0308;
const SIDE_ICON = 0x030a; // $030A + side
const ORIGIN_X = 0x0318;
const ORIGIN_Y = 0x0319;
const TERRAIN = 0x031e;
const DIRECTION = 0x031f;
const SIDE = 0x0320;
const INVERTED = 0x0321;
const KEPT_X = 0x0322;
const KEPT_Y = 0x0323;
const CURSOR_AFTER = 0x0324;
const SHOWN_SIDE = 0x0345;
const MODE = 0x0370;
const ONE_SQUARE = 0x0371;
const OFF_MAP_TILE = 0x0384;

// The tables.
const GFX0 = 0x0c80;
const POSITIONS = 0x0c82;
const MAP = 0x0c84;
const SLOTS = 0x0c86; // + side
const SIDES = 0x0c8a;
const CONTESTED = 0x0c8b;
const STACK_ICON = 0x0c8c; // + side
const LARGEST_X = 0x0c90;
const LARGEST_Y = 0x0c91;
const MAX_X = 0x0c92;
const MAX_Y = 0x0c93;
const GFX1 = 0x0c9e;
const TILE_OF = 0x0d00;

/** $1281: the step's parts for each direction: 8 x + 1, 4 y + 1, 2 x − 1, 1 y − 1. */
const STEP_MASKS = [1, 9, 8, 12, 4, 6, 2, 3];

class MapDisplay implements MapDisplayApi {
  constructor(private readonly screen: ScreenApi) {}

  // ---- Memory ------------------------------------------------------------------------------

  private r(a: number): number {
    return this.screen.ram[a]!;
  }

  private w(a: number, v: number): void {
    this.screen.ram[a] = ((v % 256) + 256) % 256;
  }

  private word(a: number): number {
    return this.r(a) + 256 * this.r(a + 1);
  }

  private setWord(a: number, v: number): void {
    this.w(a, v & 0xff);
    this.w(a + 1, (v >> 8) & 0xff);
  }

  private peek(a: number): number {
    return this.screen.peek(a & 0xffff);
  }

  private poke(a: number, v: number): void {
    this.screen.poke(a & 0xffff, v);
  }

  private get mode1(): boolean {
    return this.r(MODE) !== 0;
  }

  private get flip(): number {
    return this.r(INVERTED) !== 0 ? 255 : 0;
  }

  // ---- Common steps ------------------------------------------------------------------------

  private keep(): void {
    this.w(KEPT_X, this.r(SX));
    this.w(KEPT_Y, this.r(SY));
  }

  private restore(): void {
    this.w(SX, this.r(KEPT_X));
    this.w(SY, this.r(KEPT_Y));
  }

  /** $1235: the map byte's address of ($08, $09), with its writes. */
  private mapAddress(): number {
    const w = (this.r(MAX_X) + 1) & 0xff;
    const product = this.r(SY) * w;
    this.w(PROD, 0);
    this.w(PROD + 1, w);
    this.w(PROD + 2, product & 0xff);
    this.w(PROD + 3, product >> 8);
    const addr = (this.word(MAP) + product + this.r(SX)) & 0xffff;
    this.setWord(ADDR, addr);
    return addr;
  }

  /** $1ADF: the units' icon for ($08, $09), 255 when no unit is shown. */
  private unitsIcon(): number {
    for (let s = 0; s < 4; s++) this.w(SIDE_ICON + s, 255);
    this.w(FB, 255);
    let p = this.word(POSITIONS);
    for (let s = 0; s < this.r(SIDES); s++) {
      let k = 0;
      do {
        if (this.peek(p) === this.r(SX) && this.peek(p + 1) === this.r(SY)
          && (s === this.r(SHOWN_SIDE) || this.peek(p + 3) < 128)) {
          if (this.r(SIDE_ICON + s) >= 128) this.w(SIDE_ICON + s, this.peek(p + 2));
          else this.w(SIDE_ICON + s, this.r(STACK_ICON + s));
        }
        p = (p + 4) & 0xffff;
        k = (k + 1) & 0xff;
      } while (k < this.r(SLOTS + s));
      this.w(SLOT_COUNT, k);
    }
    this.setWord(AFTER_SLOTS, p);
    for (let s = 0; s < this.r(SIDES); s++) {
      const icon = this.r(SIDE_ICON + s);
      if (icon >= 128) continue;
      if (this.r(FB) < 128) return this.r(CONTESTED);
      this.w(FB, icon);
    }
    return this.r(FB);
  }

  /** $1D10 ($1D13 with the map byte given): the tile of ($08, $09). */
  private tile(given?: number): number {
    const mapByte = given ?? this.peek(this.mapAddress());
    let t: number;
    if (mapByte < 128) t = this.r(TILE_OF + mapByte);
    else if (this.r(TERRAIN) !== 0) t = this.r(TILE_OF + mapByte - 128);
    else {
      const icon = this.unitsIcon();
      t = icon !== 255 ? icon : this.r(TILE_OF + (this.peek(this.word(ADDR)) % 128));
    }
    if (this.r(SX) > this.r(MAX_X)) t = this.r(OFF_MAP_TILE);
    if (this.r(SY) > this.r(MAX_Y)) t = this.r(OFF_MAP_TILE);
    return t;
  }

  /** $19FC ($1A01 keeping $0371): the window's squares from ($1D, $1E) to ($0307, $0308). */
  private drawRegion(keepOne = false): void {
    if (!keepOne) this.w(ONE_SQUARE, 0);
    if (this.mode1) {
      this.drawFullMap();
      return;
    }
    this.w(START_X, this.r(SX));
    this.w(START_COL, this.r(WCOL));
    for (;;) {
      this.w(F9, 0);
      this.w(FB, 0);
      this.w(EC, 0);
      const t = this.tile();
      const g = (this.word(GFX0) + 32 * t) & 0xffff;
      const top = rowBase(2 * this.r(WROW)) + 2 * this.r(WCOL);
      const flip = this.flip;
      for (let i = 0; i < 8; i++) {
        const a = top + 1024 * i;
        this.poke(a, this.peek(g + 4 * i) ^ flip);
        this.poke(a + 1, this.peek(g + 4 * i + 1) ^ flip);
        this.poke(a + 128, this.peek(g + 4 * i + 2) ^ flip);
        this.poke(a + 129, this.peek(g + 4 * i + 3) ^ flip);
      }
      this.w(F9, 32);
      if (this.r(WCOL) !== this.r(END_COL)) {
        this.w(SX, this.r(SX) + 1);
        this.w(WCOL, this.r(WCOL) + 1);
        continue;
      }
      if (this.r(WROW) === this.r(END_ROW)) {
        this.restore();
        return;
      }
      this.w(SY, this.r(SY) + 1);
      this.w(WROW, this.r(WROW) + 1);
      this.w(SX, this.r(START_X));
      this.w(WCOL, this.r(START_COL));
    }
  }

  /** $1D49: the whole full map, or (with $0371 set) the square's cell alone, unclipped. */
  private drawFullMap(): void {
    const maxX = this.r(MAX_X);
    const maxY = this.r(MAX_Y);
    if (this.r(ORIGIN_X) + 39 > maxX) this.w(ORIGIN_X, Math.max(0, maxX - 39));
    if (this.r(ORIGIN_Y) + 19 > maxY) this.w(ORIGIN_Y, Math.max(0, maxY - 19));
    if (this.r(ONE_SQUARE) !== 0) {
      this.w(END_COL, this.r(SX));
      this.w(END_ROW, this.r(SY));
    } else {
      this.w(SX, this.r(ORIGIN_X));
      this.w(END_COL, this.r(ORIGIN_X) + 40);
      this.w(SY, this.r(ORIGIN_Y));
      this.w(END_ROW, this.r(ORIGIN_Y) + 20);
    }
    let t = this.tile();
    for (;;) {
      const g0 = (this.word(GFX1) + 16 * t) & 0xffff;
      const row = (this.r(SY) - this.r(ORIGIN_Y)) & 0xff;
      const col = (this.r(SX) - this.r(ORIGIN_X)) & 0xff;
      this.w(WCOL, col);
      const g = col & 1 ? g0 + 8 : g0;
      const flip = this.flip;
      for (let i = 0; i < 8; i++) this.poke(rowBase(row) + 1024 * i + col, this.peek(g + i) ^ flip);
      this.w(SX, this.r(SX) + 1);
      if (this.r(SX) < this.r(END_COL)) {
        const addr = (this.word(ADDR) + 1) & 0xffff;
        this.setWord(ADDR, addr);
        t = this.tile(this.peek(addr));
        continue;
      }
      this.w(SY, this.r(SY) + 1);
      if (this.r(SY) >= this.r(END_ROW)) break;
      this.w(SX, this.r(ORIGIN_X));
      t = this.tile();
    }
    this.restore();
    this.w(ONE_SQUARE, 0);
  }

  /** Text row f copied to text row t, line by line, column 39 down to 0. */
  private copyRow(f: number, t: number): void {
    for (let line = 0; line < 8; line++) {
      for (let c = 39; c >= 0; c--) {
        this.poke(rowBase(t) + 1024 * line + c, this.peek(rowBase(f) + 1024 * line + c));
      }
    }
  }

  /** $1C5C: ($08, $09) one square in direction $031F, undone whole at the map's edge. */
  private step(): void {
    this.w(FA, 0);
    this.keep();
    const mask = STEP_MASKS[this.r(DIRECTION) % 8]!;
    this.w(FB, mask);
    const edge = (): void => {
      this.restore();
      this.w(FA, 1);
    };
    if (mask & 8) {
      if (this.r(SX) >= this.r(MAX_X)) return edge();
      this.w(SX, this.r(SX) + 1);
    }
    if (mask & 4) {
      if (this.r(SY) >= this.r(MAX_Y)) return edge();
      this.w(SY, this.r(SY) + 1);
    }
    if (mask & 2) {
      if (this.r(SX) === 0) return edge();
      this.w(SX, this.r(SX) - 1);
    }
    if (mask & 1) {
      if (this.r(SY) === 0) return edge();
      this.w(SY, this.r(SY) - 1);
    }
  }

  // ---- The methods -------------------------------------------------------------------------

  redraw(): void {
    this.keep();
    this.w(SX, this.r(ORIGIN_X));
    this.w(SY, this.r(ORIGIN_Y));
    this.w(WCOL, 0);
    this.w(WROW, 0);
    this.w(END_COL, 19);
    this.w(END_ROW, 9);
    this.drawRegion();
  }

  drawSquare(): void {
    this.keep();
    const width = this.mode1 ? 40 : 20;
    const height = this.mode1 ? 20 : 10;
    if (this.r(SX) > this.r(MAX_X)) return;
    const dx = this.r(SX) - this.r(ORIGIN_X);
    if (dx < 0 || dx >= width) return;
    this.w(WCOL, dx);
    this.w(END_COL, dx);
    if (this.r(SY) > this.r(MAX_Y)) return;
    const dy = this.r(SY) - this.r(ORIGIN_Y);
    if (dy < 0 || dy >= height) return;
    this.w(WROW, dy);
    this.w(END_ROW, dy);
    this.w(ONE_SQUARE, 1);
    this.drawRegion(true);
  }

  square(): void {
    this.w(INVERTED, 0);
    this.drawSquare();
  }

  cursor(): void {
    this.w(INVERTED, 1);
    this.drawSquare();
    this.w(INVERTED, 0);
  }

  centre(): void {
    for (const i of [1, 0]) {
      this.w(FA, i + (this.mode1 ? 2 : 0));
      const half = this.mode1 ? (i ? 9 : 19) : (i ? 4 : 9);
      const v = this.r(i ? SY : SX) - half;
      const largest = this.r(i ? LARGEST_Y : LARGEST_X);
      const at = i ? ORIGIN_Y : ORIGIN_X;
      if (v < 0) this.w(at, 0);
      else if (v > largest) this.w(at, largest);
      else this.w(at, v % 2 === 0 ? v : v - 1);
    }
    this.redraw();
  }

  follow(): void {
    this.w(FA, 255);
    if (this.r(SX) === this.r(ORIGIN_X)) this.scrollLeft();
    if (this.r(SY) === this.r(ORIGIN_Y)) this.scrollUp();
    const right = (this.r(ORIGIN_X) + (this.mode1 ? 39 : 19)) & 0xff;
    if (right === this.r(SX) && right !== this.r(MAX_X)) this.scrollRight();
    const bottom = (this.r(ORIGIN_Y) + (this.mode1 ? 19 : 9)) & 0xff;
    if (bottom === this.r(SY) && bottom !== this.r(MAX_Y)) this.scrollDown();
  }

  scrollDown(): void {
    this.keep();
    this.w(FA, 0);
    if (this.r(ORIGIN_Y) === this.r(LARGEST_Y)) return;
    this.w(ORIGIN_Y, this.r(ORIGIN_Y) + 1);
    this.w(FA, 1);
    if (this.r(ORIGIN_Y) !== this.r(LARGEST_Y)) {
      this.w(ORIGIN_Y, this.r(ORIGIN_Y) + 1);
      this.w(FA, 2);
    }
    const n = this.r(FA);
    if (this.mode1) {
      this.drawFullMap();
      return;
    }
    this.w(WROW, 0);
    this.w(WCOL, 2 + n);
    this.w(END_COL, 19);
    for (;;) {
      this.copyRow(this.r(WCOL), this.r(WROW));
      if (this.r(WCOL) === this.r(END_COL)) break;
      this.w(WCOL, this.r(WCOL) + 1);
      this.w(WROW, this.r(WROW) + 1);
    }
    this.w(FA, 10 - n);
    this.w(SY, this.r(ORIGIN_Y) + 10 - n);
    this.w(SX, this.r(ORIGIN_X));
    this.w(WCOL, 0);
    this.w(WROW, 10 - n);
    this.w(END_COL, 19);
    this.w(END_ROW, 9);
    this.drawRegion();
  }

  scrollUp(): void {
    this.keep();
    this.w(FA, 0);
    if (this.r(ORIGIN_Y) === 0) return;
    this.w(FA, 1);
    this.w(ORIGIN_Y, this.r(ORIGIN_Y) - 1);
    if (this.r(ORIGIN_Y) !== 0) {
      this.w(FA, 2);
      this.w(ORIGIN_Y, this.r(ORIGIN_Y) - 1);
    }
    const n = this.r(FA);
    if (this.mode1) {
      this.drawFullMap();
      return;
    }
    this.w(WROW, 19);
    this.w(WCOL, 17 - n);
    this.w(END_COL, 0);
    for (;;) {
      this.copyRow(this.r(WCOL), this.r(WROW));
      if (this.r(WCOL) === this.r(END_COL)) break;
      this.w(WCOL, this.r(WCOL) - 1);
      this.w(WROW, this.r(WROW) - 1);
    }
    this.w(SY, this.r(ORIGIN_Y));
    this.w(SX, this.r(ORIGIN_X));
    this.w(WCOL, 0);
    this.w(WROW, 0);
    this.w(END_COL, 19);
    this.w(END_ROW, n - 1);
    this.drawRegion();
  }

  scrollRight(): void {
    this.keep();
    if (this.r(ORIGIN_X) === this.r(LARGEST_X)) return;
    let n = 1;
    this.w(ORIGIN_X, this.r(ORIGIN_X) + 1);
    if (this.r(ORIGIN_X) !== this.r(LARGEST_X)) {
      n = 2;
      this.w(ORIGIN_X, this.r(ORIGIN_X) + 1);
    }
    if (this.mode1) {
      this.drawFullMap();
      return;
    }
    this.w(FA, n);
    for (let row = 0; row < 20; row++) {
      for (let line = 0; line < 8; line++) {
        const base = rowBase(row) + 1024 * line;
        for (let c = 2 * n; c <= 39; c++) this.poke(base + c - 2 * n, this.peek(base + c));
      }
      this.w(WROW, row);
    }
    this.w(WROW, 0);
    this.w(WCOL, 20 - n);
    this.w(END_COL, 19);
    this.w(END_ROW, 9);
    this.w(SX, this.r(ORIGIN_X) + 20 - n);
    this.w(SY, this.r(ORIGIN_Y));
    this.drawRegion();
  }

  scrollLeft(): void {
    this.keep();
    if (this.r(ORIGIN_X) === 0) return;
    let n = 1;
    this.w(ORIGIN_X, this.r(ORIGIN_X) - 1);
    if (this.r(ORIGIN_X) !== 0) {
      n = 2;
      this.w(ORIGIN_X, this.r(ORIGIN_X) - 1);
    }
    if (this.mode1) {
      this.drawFullMap();
      return;
    }
    this.w(FA, n);
    for (let row = 0; row < 20; row++) {
      for (let line = 0; line < 8; line++) {
        const base = rowBase(row) + 1024 * line;
        for (let c = 39 - 2 * n; c >= 0; c--) this.poke(base + c + 2 * n, this.peek(base + c));
      }
    }
    this.w(WROW, 0);
    this.w(WCOL, 0);
    this.w(END_COL, n - 1);
    this.w(END_ROW, 9);
    this.w(SX, this.r(ORIGIN_X));
    this.w(SY, this.r(ORIGIN_Y));
    this.drawRegion();
  }

  moveCursor(): void {
    this.drawSquare();
    this.step();
    this.follow();
    if (this.r(CURSOR_AFTER) !== 0) this.cursor();
  }

  movedUnit(x: number, y: number): void {
    if (x > this.r(MAX_X)) return;
    this.w(SX, x);
    if (y > this.r(MAX_Y)) return;
    this.w(SY, y);
    this.drawSquare();
    this.step();
    this.follow();
    this.drawSquare();
    if (this.r(CURSOR_AFTER) !== 0) this.cursor();
  }

  changedSquare(x?: number, y?: number): void {
    if (x === undefined || y === undefined) {
      this.drawSquare();
      return;
    }
    if (x > this.r(MAX_X)) return;
    this.w(SX, x);
    if (y > this.r(MAX_Y)) return;
    this.w(SY, y);
    this.drawSquare();
  }

  get side(): number {
    return this.r(SIDE);
  }
}

/** The map display on a screen's memory; it reads and writes nothing until a method is called. */
export const createMapDisplay: MapDisplayFactory = (screen) => new MapDisplay(screen);
