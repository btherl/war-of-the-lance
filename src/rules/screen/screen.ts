// The screen, written from docs/rules/screen.md: Applesoft's PRINT and its relatives, the
// monitor's output to the text page, DRAW.F's output hook that draws the same text on the
// hi-res screen, DRAW.F's clears, BORDER.O's boxes, the cursor of typed lines, DRAW.F's list of
// strings (CALL 3537), the CALL numbers it hands to the map display, and the pauses. The window
// and the cursor live only in zero page: every routine reads them from main memory each time.
// Apart from drawChar (which writes through poke), the routines read and write `ram` directly
// at the address worked out, unwrapped, so a write past its end is lost.

import type { DelayKind, MapDisplayApi, MapDisplayFactory, PauseLabel, ScreenApi, ScreenFactory } from '../../engine/api';
import { CYCLES_PER_PASS, rowBase } from '../../engine/apple2-screen';
import type { StateBlock } from '../../engine/state/block';

const MAIN_SIZE = 0xc000;
const STATE_START = 0xd000;

// Zero page.
const WNDLFT = 0x20;
const WNDWDTH = 0x21;
const WNDTOP = 0x22;
const WNDBTM = 0x23;
const CH = 0x24;
const CV = 0x25;
const BASL = 0x28;
const BASH = 0x29;
const INVFLG = 0x32;
const FLASH = 0xf3;

// The box's corners in page 3, the row its right side ended on, and BORDER.O's column byte.
const BOX_LEFT = 902;
const BOX_RIGHT = 903;
const BOX_TOP = 904;
const BOX_BOTTOM = 905;
const BOX_ROW = 901;
const BORDER_COLUMN = 0xfca7;

const FONT = 0xfd00;
const SPACE = 160;
const RETURN = 141;
const LINE_FEED = 138;
const BACKSPACE = 136;
const CURSOR_BLOCK = 104;
const CORNER = 224;
const HORIZONTAL = 226;
const VERTICAL = 228;

/** The whole part of x, modulo m, a negative counting back from m; not a number gives 0. */
function wrap(x: number, m: number): number {
  const t = Math.trunc(x);
  if (!Number.isFinite(t)) return 0;
  return ((t % m) + m) % m;
}

const byteOf = (x: number) => wrap(x, 256);

/** The monitor's BASCALC for any row: no bits of r are dropped (row −1 is $0758). */
function textAddress(r: number): number {
  return 0x400 + 128 * (((r % 8) + 8) % 8) + 40 * Math.floor(r / 8);
}

/** The digits of a whole number below 1,000,000,000 either way; anything else throws. */
function numberText(x: number): string {
  if (!Number.isInteger(x) || Math.abs(x) >= 1e9) throw new Error(`FOUT of ${x} not modelled`);
  return x === 0 ? '0' : String(x);
}

class Screen implements ScreenApi {
  readonly state: StateBlock;
  readonly ram: Uint8Array;
  readonly map: MapDisplayApi;
  textMode = false;
  animationSteps = 0;
  clears = 0;
  onDelay?: (cycles: number, label?: PauseLabel) => void;
  onMark?: (pc: number) => void;

  constructor(state: StateBlock, memory: Uint8Array | undefined, makeMap: MapDisplayFactory) {
    this.state = state;
    this.ram = memory ? Uint8Array.from(memory.subarray(0, MAIN_SIZE)) : new Uint8Array(MAIN_SIZE);
    // Last, so the map display finds every field and ram in place.
    this.map = makeMap(this);
  }

  // ---- Memory ------------------------------------------------------------------------------

  peek(a: number): number {
    const addr = wrap(a, 0x10000);
    if (addr < MAIN_SIZE) return this.ram[addr]!;
    if (addr >= STATE_START) return this.state.peek(addr);
    return 0;
  }

  poke(a: number, v: number): void {
    const addr = wrap(a, 0x10000);
    const value = byteOf(v);
    if (addr < MAIN_SIZE) this.ram[addr] = value;
    else if (addr >= STATE_START) this.state.poke(addr, value);
  }

  hires(): Uint8Array {
    return this.ram.subarray(0x2000, 0x4000);
  }

  // ---- Zero page helpers -------------------------------------------------------------------

  private z(a: number): number {
    return this.ram[a]!;
  }

  private bas(): number {
    return this.z(BASL) + 256 * this.z(BASH);
  }

  /** TABV/VTAB: CV becomes r, BAS the row's text address plus WNDLFT (CH kept). */
  private setRow(r: number): void {
    this.ram[CV] = byteOf(r);
    const sum = (textAddress(r) + this.z(WNDLFT)) & 0xffff;
    this.ram[BASL] = sum & 0xff;
    this.ram[BASH] = sum >> 8;
  }

  // ---- Drawing a character -----------------------------------------------------------------

  drawChar(row: number, col: number, c: number): void {
    const glyph = FONT + 8 * byteOf((c % 128) - 32);
    const flip = this.z(INVFLG) >= 128 ? 0 : 255;
    const base = rowBase(row) + col;
    for (let i = 0; i < 8; i++) {
      // A glyph past $FFFF (a control code) throws on its first read, before any write.
      const b = this.state.peek(glyph + i);
      this.poke(base + 1024 * i, b ^ flip);
    }
  }

  // ---- Output ------------------------------------------------------------------------------

  outdo(c: number): void {
    let ch = c | 128;
    if (ch >= 160) ch |= this.z(FLASH);
    this.cout(ch);
  }

  cout(c: number): void {
    const ch = this.z(CH);
    const cv = this.z(CV);
    this.hiresOut(c);
    this.ram[CH] = ch;
    this.ram[CV] = cv;
    this.textOut(c);
  }

  /** DRAW.F's hook: the character on the hi-res screen, moving CH and CV (put back after). */
  private hiresOut(c: number): void {
    if (c >= 160) {
      this.drawChar(this.z(CV), this.z(CH), c);
      this.ram[CH] = this.z(CH) + 1;
      if (this.z(CH) >= this.z(WNDWDTH)) this.hiresDown();
    } else if (c === RETURN) {
      this.hiresDown();
    }
  }

  private hiresDown(): void {
    this.ram[CV] = this.z(CV) + 1;
    if (this.z(CV) >= this.z(WNDBTM)) this.scrollHires();
  }

  /** DRAW.F $1F30: the hi-res window's rows up one, the last row reached blanked. */
  private scrollHires(): void {
    const left = this.z(WNDLFT);
    const width = this.z(WNDWDTH);
    const bottom = this.z(WNDBTM);
    let to = this.z(WNDTOP);
    for (let from = to + 1; from < 24 && from < bottom; from++) {
      for (let line = 0; line < 8; line++) {
        const src = rowBase(from) + 1024 * line;
        const dst = rowBase(to) + 1024 * line;
        for (let col = left; col < width; col++) this.ram[dst + col] = this.ram[src + col]!;
      }
      to++;
    }
    for (let col = left; col < width; col++) this.drawChar(to, col, SPACE);
  }

  /** The monitor's COUT1: the character on the text page, or a control code. */
  private textOut(c: number): void {
    const ch = c >= 160 ? c & this.z(INVFLG) : c;
    if (ch >= 160 || ch < 128) {
      this.ram[this.bas() + this.z(CH)] = ch;
      this.ram[CH] = this.z(CH) + 1;
      if (this.z(CH) >= this.z(WNDWDTH)) this.textReturn();
    } else if (ch === RETURN) {
      this.textReturn();
    } else if (ch === LINE_FEED) {
      this.textLineFeed();
    } else if (ch === BACKSPACE) {
      this.textBackspace();
    }
  }

  private textReturn(): void {
    this.ram[CH] = 0;
    this.textLineFeed();
  }

  private textLineFeed(): void {
    this.ram[CV] = this.z(CV) + 1;
    if (this.z(CV) < this.z(WNDBTM)) {
      this.setRow(this.z(CV));
      return;
    }
    this.ram[CV] = this.z(CV) - 1;
    this.scrollText();
    this.setRow(this.z(CV));
  }

  /** The monitor's SCROLL: the text window's rows up one, its last row filled with spaces. */
  private scrollText(): void {
    const left = this.z(WNDLFT);
    const width = this.z(WNDWDTH);
    const bottom = this.z(WNDBTM);
    for (let r = this.z(WNDTOP); r + 1 < bottom; r++) {
      const src = textAddress(r + 1) + left;
      const dst = textAddress(r) + left;
      for (let x = 0; x < width; x++) this.ram[dst + x] = this.ram[src + x]!;
    }
    this.fillText(textAddress(bottom - 1) + left, width);
  }

  private fillText(start: number, count: number): void {
    for (let x = 0; x < count; x++) this.ram[start + x] = SPACE;
  }

  private textBackspace(): void {
    this.ram[CH] = this.z(CH) - 1;
    if (this.z(CH) < 128) return;
    this.ram[CH] = this.z(WNDWDTH) - 1;
    if (this.z(WNDTOP) >= this.z(CV)) return;
    this.setRow(this.z(CV) - 1);
  }

  // ---- The BASIC statements ----------------------------------------------------------------

  print(text: string): void {
    for (let i = 0; i < text.length; i++) this.outdo(text.charCodeAt(i));
  }

  num(x: number): void {
    this.print(numberText(x));
  }

  cr(): void {
    this.outdo(13);
  }

  comma(): void {
    const ch = this.z(CH);
    if (ch >= 24) this.cr();
    else this.ram[CH] = (Math.floor(ch / 16) + 1) * 16;
  }

  spc(n: number): void {
    this.spaces(byteOf(n));
  }

  private spaces(count: number): void {
    for (let i = 0; i < count; i++) this.outdo(32);
  }

  tab(n: number): void {
    const count = byteOf(n - 1) - this.z(CH);
    if (count > 0) this.spaces(count);
  }

  htab(n: number): void {
    let x = byteOf(n - 1);
    while (x >= 40) {
      x -= 40;
      this.cr();
    }
    this.ram[CH] = x;
  }

  vtab(n: number): void {
    const y = byteOf(n - 1);
    if (y >= 24) throw new RangeError(`VTAB ${n} out of range`);
    this.setRow(y);
  }

  inverse(): void {
    this.ram[INVFLG] = 63;
    this.ram[FLASH] = 0;
  }

  normal(): void {
    this.ram[INVFLG] = 255;
    this.ram[FLASH] = 0;
  }

  home(): void {
    const left = this.z(WNDLFT);
    const width = this.z(WNDWDTH);
    for (let r = this.z(WNDTOP); r < this.z(WNDBTM); r++) this.fillText(textAddress(r) + left, width);
    this.ram[CH] = 0;
    this.setRow(this.z(WNDTOP));
  }

  text(): void {
    this.textMode = true;
    this.ram[WNDLFT] = 0;
    this.ram[WNDWDTH] = 40;
    this.ram[WNDTOP] = 0;
    this.ram[WNDBTM] = 24;
    this.setRow(23);
  }

  // ---- Clears ------------------------------------------------------------------------------

  clearRows(top: number): void {
    this.clears++;
    const left = this.z(WNDLFT);
    const width = this.z(WNDWDTH);
    for (let row = top; ; row++) {
      for (let line = 0; line < 8; line++) {
        const base = rowBase(row) + 1024 * line;
        let y = width - 1;
        do {
          this.ram[base + byteOf(y)] = 0;
          y--;
        } while (y >= 0 && y >= left);
      }
      if (row + 1 >= this.z(WNDBTM)) return;
    }
  }

  clearWindow(): void {
    this.clearRows(this.z(WNDTOP));
  }

  clearBottom(): void {
    this.clearRows(20);
  }

  // ---- Boxes -------------------------------------------------------------------------------

  /** A box piece: in an odd column the character after the one named. */
  private piece(row: number, col: number, c: number): void {
    const column = byteOf(col);
    this.drawChar(row, column, c + (column & 1));
  }

  /** A side: a vertical piece from row top + 1 while below bottom (at least one); the row it ended on. */
  private side(col: number, top: number, bottom: number): number {
    let row = byteOf(top + 1);
    do {
      this.piece(row, col, VERTICAL);
      row = byteOf(row + 1);
    } while (row < bottom);
    this.state.poke(BORDER_COLUMN, col);
    return row;
  }

  /** An edge: a horizontal piece from column left + 1 while below right (at least one). */
  private edge(row: number, left: number, right: number): void {
    let col = byteOf(left + 1);
    do {
      this.piece(row, col, HORIZONTAL);
      col = byteOf(col + 1);
    } while (col < right);
  }

  box(): void {
    const left = this.z(BOX_LEFT);
    const right = this.z(BOX_RIGHT);
    const top = this.z(BOX_TOP);
    const bottom = this.z(BOX_BOTTOM);
    this.piece(bottom, right, CORNER);
    this.piece(top, right, VERTICAL);
    this.piece(bottom, left, HORIZONTAL);
    this.piece(top, left, CORNER);
    this.side(left, top, bottom);
    this.ram[BOX_ROW] = this.side(right, top, bottom);
    this.edge(top, left, right);
    this.edge(bottom, left, right);
    this.piece(top, left, CORNER);
    this.piece(top, right, CORNER);
    this.piece(bottom, left, CORNER);
    this.piece(bottom, right, CORNER);
  }

  boxAt(left: number, top: number, right: number, bottom: number): void {
    this.ram[BOX_LEFT] = byteOf(left);
    this.ram[BOX_TOP] = byteOf(top);
    this.ram[BOX_RIGHT] = byteOf(right);
    this.ram[BOX_BOTTOM] = byteOf(bottom);
    this.box();
  }

  // ---- DRAW.F's strings --------------------------------------------------------------------

  private listPointer(): number {
    return this.z(44) + 256 * this.z(45);
  }

  /** The byte at P, read afresh from 44 and 45. */
  private listByte(): number {
    return this.peek(this.listPointer());
  }

  private advanceList(): void {
    const p = (this.listPointer() + 1) & 0xffff;
    this.ram[44] = p & 0xff;
    this.ram[45] = p >> 8;
  }

  printString(): void {
    this.ram[4] = 0;
    const n = this.z(0);
    for (let k = 1; k <= n; k++) {
      let b: number;
      do {
        b = this.listByte();
        this.advanceList();
      } while (b !== 255);
      this.ram[1] = k;
    }
    this.ram[1] = n;
    for (;;) {
      const b = this.listByte();
      if (b === 255) return;
      this.cout(b);
      this.listByte(); // read again, as DRAW.F does; its value is not used
      this.advanceList();
    }
  }

  // ---- The cursor of typed lines -----------------------------------------------------------

  showCursor(): void {
    this.drawChar(this.z(CV), this.z(CH), CURSOR_BLOCK);
  }

  hideCursor(): void {
    this.drawChar(this.z(CV), this.z(CH), this.underCursor());
  }

  underCursor(): number {
    return this.ram[this.bas() + this.z(CH)]!;
  }

  clearToEnd(): void {
    const base = this.bas();
    for (let x = this.z(CH); x < this.z(WNDWDTH); x++) this.ram[base + x] = SPACE;
  }

  // ---- CALL n ------------------------------------------------------------------------------

  call(n: number): void {
    switch (n) {
      case 3456: return this.map.redraw();
      case 3459: return this.map.scrollDown();
      case 3462: return this.map.scrollUp();
      case 3465: return this.map.scrollRight();
      case 3468: return this.map.scrollLeft();
      case 3492: return this.map.cursor();
      case 3519: this.textMode = false; return;
      case 3528: return this.clearWindow();
      case 3531: return this.map.square();
      case 3534: return this.map.centre();
      case 3537: return this.printString();
      case 3546: return this.copyStateThird();
      case 3549: return this.clearBottom();
      case 3552: return this.box();
      default: throw new Error(`CALL ${n} is not a display entry`);
    }
  }

  /** CALL 3546: 4 KB of the state block (main memory 251 picks which) onto $2000–$2FFF. */
  private copyStateThird(): void {
    const k = this.z(251);
    if (k > 2) throw new RangeError(`CALL 3546 with PEEK(251) = ${k}`);
    const from = 0x1000 * k;
    for (let i = 0; i < 0x1000; i++) this.ram[0x2000 + i] = this.state.bytes[from + i]!;
  }

  // ---- Pauses and marks --------------------------------------------------------------------

  delay(n: number, kind?: DelayKind, cyclesPerPass?: number): void {
    const perPass = cyclesPerPass ?? CYCLES_PER_PASS[kind ?? 'compiled'];
    const cycles = Math.round(n * perPass);
    this.onDelay?.(cycles);
  }

  work(cycles: number, label?: PauseLabel): void {
    this.onDelay?.(cycles, label);
  }

  mark(pc: number): void {
    this.onMark?.(pc);
  }
}

/** A screen on the state block given, with a copy of main memory, its map display made last. */
export const createScreen: ScreenFactory = (state, ram, makeMap) => new Screen(state, ram, makeMap);
