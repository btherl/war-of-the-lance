// The news pictures, written from docs/rules/pictures.md: AP's animation (CALL 17000–17012) of
// the run-length coded pictures P0–P12, drawn on a screen. AP keeps nothing of its own: every
// variable lives in main memory at AP's addresses, read from the screen's `ram` at each use and
// written there at each change. The picture's bytes and the bytes under an XOR are read with
// the screen's `peek`, and the drawn bytes go through its `poke`.

import type { AnimationApi, AnimationFactory, ScreenApi } from '../../engine/api';

// Zero page.
const DATA = 0x00; // $00, $01: the data pointer
const LINE_ADDR = 0x04; // $04, $05
const PRODUCT = 0x06; // $06, $07
const PICTURE = 0x3c; // $3C, $3D

// AP's variables.
const HEADER = 0x427a; // $427A–$429C, the picture's first 35 bytes
const FACTOR = HEADER; // offset 0
const WIDTH = HEADER + 1; // offset 1
const DURATIONS = HEADER + 3; // offset 3 + frame
const FRAME = 0x429d;
const DURATION = 0x429e;
const COLUMN = 0x429f;
const LINE = 0x42a0;
const BYTE = 0x42a1;
const LEFT = 0x42a2;
const TOP = 0x42a3;
const RUN_BYTE = 0x4371;
const COUNT = 0x43ab;
const STREAM = 0x43ae; // $43AE, $43AF
const OPCODE = 0x43cd;
const PAGE = 0x4444;
const LOW_TABLE = 0x4485;
const HIGH_TABLE = 0x4545;
const DATA_ADDR = 0x4605; // $4605, $4606

const STORE = 0x91;
const XOR = 0x51;
const HEADER_SIZE = 35;
const PASSES_PER_K = 3360;

/** init's entries: the picture's address and its corner. */
const ENTRIES = new Map<number, { picture: number; left: number; top: number }>([
  [17003, { picture: 0x4650, left: 3, top: 24 }],
  [17006, { picture: 0x4a50, left: 3, top: 64 }],
  [17009, { picture: 0x4650, left: 27, top: 8 }],
  [17012, { picture: 0x4a50, left: 27, top: 48 }],
]);

class Pictures implements AnimationApi {
  private readonly screen: ScreenApi;

  constructor(screen: ScreenApi) {
    this.screen = screen;
  }

  private get ram(): Uint8Array {
    return this.screen.ram;
  }

  private word(a: number): number {
    return this.ram[a]! + 256 * this.ram[a + 1]!;
  }

  private setWord(a: number, v: number): void {
    this.ram[a] = v & 0xff;
    this.ram[a + 1] = (v >> 8) & 0xff;
  }

  // ---- The helpers -------------------------------------------------------------------------

  /** AP $4439: the line address for column x and line y into $04/$05. */
  private lineAddress(x: number, y: number): void {
    const ram = this.ram;
    let sum = ram[LOW_TABLE + y]! + x;
    let carry = 0;
    if (sum >= 256) {
      sum -= 256;
      carry = 1;
    }
    ram[LINE_ADDR] = sum;
    ram[LINE_ADDR + 1] = (ram[HIGH_TABLE + y]! + ram[PAGE]! + carry) & 0xff;
  }

  /** AP $43EF: to the picture's top-left corner. */
  private toCorner(): void {
    const ram = this.ram;
    ram[LINE] = ram[TOP]!;
    ram[COLUMN] = ram[LEFT]!;
    this.lineAddress(ram[COLUMN]!, ram[LINE]!);
    ram[BYTE] = 0;
  }

  /** AP $43B5: the data pointer on by one. */
  private nextDataByte(): void {
    this.setWord(DATA, (this.word(DATA) + 1) & 0xffff);
  }

  /** AP $43CA: one byte v drawn at the next position. */
  private draw(v: number): void {
    const ram = this.ram;
    const target = (this.word(LINE_ADDR) + ram[BYTE]!) & 0xffff;
    if (ram[OPCODE] === STORE) this.screen.poke(target, v);
    else this.screen.poke(target, v ^ this.screen.peek(target));
    ram[BYTE] = (ram[BYTE]! + 1) & 0xff;
    if (ram[BYTE] === ram[WIDTH]) {
      ram[LINE] = (ram[LINE]! + 1) & 0xff;
      this.lineAddress(ram[COLUMN]!, ram[LINE]!);
      ram[BYTE] = 0;
    }
  }

  /** AP $42EA: back to frame 0, stored. */
  private restart(): void {
    const ram = this.ram;
    ram[FRAME] = 0;
    ram[OPCODE] = STORE;
    const start = (this.word(PICTURE) + HEADER_SIZE) & 0xffff;
    this.setWord(DATA, start);
    this.setWord(STREAM, start);
    ram[PAGE] = 0;
  }

  /** AP $438C: the data pointer saved as the stream. */
  private saveStream(): void {
    this.setWord(STREAM, this.word(DATA));
  }

  /** AP $4404, $4448, $4418: the product, and the machine-code wait. */
  private pause(): void {
    const ram = this.ram;
    const product = ram[DURATION]! * ram[FACTOR]!;
    ram[PRODUCT] = product & 0xff;
    ram[PRODUCT + 1] = (product >> 8) & 0xff;
    const k = ram[PRODUCT] === 0 ? 256 : ram[PRODUCT]!;
    this.screen.delay(k * PASSES_PER_K, 'machine');
  }

  /** The count ($43AB) down by one, written back; true when it is then 0. */
  private countDown(): boolean {
    const ram = this.ram;
    ram[COUNT] = (ram[COUNT]! - 1) & 0xff;
    return ram[COUNT] === 0;
  }

  // ---- The entries -------------------------------------------------------------------------

  init(entry: number): void {
    const e = ENTRIES.get(entry);
    if (!e) throw new TypeError(`no picture entry ${entry}`);
    const ram = this.ram;
    this.setWord(PICTURE, e.picture);
    this.setWord(DATA_ADDR, e.picture);
    ram[LEFT] = e.left;
    ram[TOP] = e.top;
    for (let i = HEADER_SIZE - 1; i >= 0; i--) ram[HEADER + i] = this.screen.peek(e.picture + i);
    this.restart();
  }

  step(): void {
    const ram = this.ram;
    this.screen.animationSteps += 1;
    this.setWord(PICTURE, this.word(DATA_ADDR));
    this.setWord(DATA, this.word(STREAM));
    this.toCorner();
    ram[DURATION] = ram[DURATIONS + ram[FRAME]!]!;
    if (ram[DURATION] === 0) {
      this.restart();
      this.saveStream();
      return;
    }
    for (;;) {
      const c = this.screen.peek(this.word(DATA));
      if (c === 0) break;
      if (c >= 128) {
        ram[COUNT] = c - 128;
        const v = this.screen.peek((this.word(DATA) + 1) & 0xffff);
        ram[RUN_BYTE] = v;
        do this.draw(v);
        while (!this.countDown());
        this.nextDataByte();
        this.nextDataByte();
      } else {
        ram[COUNT] = c;
        this.nextDataByte();
        do {
          this.draw(this.screen.peek(this.word(DATA)));
          this.nextDataByte();
        } while (!this.countDown());
      }
    }
    ram[FRAME] = (ram[FRAME]! + 1) & 0xff;
    this.pause();
    this.toCorner();
    this.nextDataByte();
    ram[OPCODE] = XOR;
    this.saveStream();
  }
}

/** The news pictures on a screen: making them reads and writes nothing. */
export const createPictures: AnimationFactory = (screen) => new Pictures(screen);
