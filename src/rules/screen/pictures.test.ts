// The news pictures, checked against docs/rules/pictures.md on a screen built here with AP's
// line tables in main memory and made-up pictures: init's writes for each entry and its throws,
// a picture's frames step by step (runs and literals across rows, the run of 256, the stores of
// frame 0 and the XORs of the others), the XOR's return to the first frame, the restart (nothing
// drawn, no pause), the pause per frame with its product, animationSteps, a new object going on
// where the last left off, and the bytes of main memory written.

import { describe, expect, it } from 'vitest';
import type { AnimationApi, MapDisplayApi, ScreenApi } from '../../engine/api';
import { StateBlock } from '../../engine/state/block';
import { NEW_FOUNDATIONS } from '../index';
import { createPictures } from './pictures';
import { createScreen } from './screen';

const LOW = 0x4485;
const HIGH = 0x4545;
const PIC = 0x4650;
const PIC2 = 0x4a50;

/** Hi-res page 1's line y, as the doc gives the tables. */
const lineAddr = (y: number) => 0x2000 + 1024 * (y % 8) + 128 * (Math.floor(y / 8) % 8) + 40 * Math.floor(y / 64);

interface Setup {
  screen: ScreenApi;
  ram: Uint8Array;
  pauses: { n: number; kind: unknown; args: number }[];
  cycles: number[];
  /** Main memory as it was at each pause. */
  atPause: Uint8Array[];
}

function setup(): Setup {
  const screen = createScreen(new StateBlock(), undefined, () => ({}) as MapDisplayApi);
  const ram = screen.ram;
  for (let y = 0; y < 192; y++) {
    ram[LOW + y] = lineAddr(y) & 0xff;
    ram[HIGH + y] = lineAddr(y) >> 8;
  }
  const pauses: Setup['pauses'] = [];
  const cycles: number[] = [];
  const atPause: Uint8Array[] = [];
  screen.onDelay = (c) => { cycles.push(c); };
  const delay = screen.delay.bind(screen);
  screen.delay = (...args: Parameters<ScreenApi['delay']>) => {
    pauses.push({ n: args[0], kind: args[1], args: args.length });
    atPause.push(Uint8Array.from(ram));
    delay(...args);
  };
  return { screen, ram, pauses, cycles, atPause };
}

/** A picture at `at`: the header (factor, width, height, durations then 0), padded to 35, then the frames. */
function writePicture(ram: Uint8Array, at: number, factor: number, width: number, durations: number[], frames: number[][]): void {
  const header = [factor, width, 9, ...durations, 0];
  while (header.length < 35) header.push(1);
  const bytes = [...header, ...frames.flat()];
  bytes.forEach((b, i) => { ram[at + i] = b; });
}

/** The picture's bytes as drawn, row by row (width bytes from column left of each line from top). */
function region(ram: Uint8Array, left: number, top: number, width: number, lines: number): number[][] {
  const out: number[][] = [];
  for (let y = top; y < top + lines; y++) out.push(Array.from(ram.subarray(lineAddr(y) + left, lineAddr(y) + left + width)));
  return out;
}

// The made-up picture: width 3. Frame 0 (9 bytes, 3 rows): a literal of 2 crossing into a run of 4
// crossing a row, then a literal of 3. Frame 1 XORs a run of 9 bytes of $0F. Frame 2 the same.
const F0 = [2, 0x11, 0x22, 128 + 4, 0x33, 3, 0x44, 0x55, 0x66, 0];
const F1 = [128 + 9, 0x0f, 0];
const F0_ROWS = [
  [0x11, 0x22, 0x33],
  [0x33, 0x33, 0x33],
  [0x44, 0x55, 0x66],
];
/** The word at a, low byte first. */
const word = (ram: Uint8Array, a: number) => ram[a]! + 256 * ram[a + 1]!;
const xor = (rows: number[][], v: number) => rows.map((r) => r.map((b) => b ^ v));

describe('init', () => {
  it('writes the picture address, the corner, the header and the restart, for each entry', () => {
    const corners: [number, number, number, number][] = [
      [17003, PIC, 3, 24],
      [17006, PIC2, 3, 64],
      [17009, PIC, 27, 8],
      [17012, PIC2, 27, 48],
    ];
    for (const [entry, pic, left, top] of corners) {
      const { screen, ram, pauses } = setup();
      writePicture(ram, pic, 2, 3, [1, 2], [F0, F1]);
      ram[0x429e] = 77; // the duration: kept
      ram[0x4444] = 9; // the page: back to 0
      ram[0x43cd] = 0x51;
      ram[0x429d] = 5;
      const before = Uint8Array.from(ram);
      createPictures(screen).init(entry);
      expect(word(ram, 0x3c)).toBe(pic);
      expect(word(ram, 0x4605)).toBe(pic);
      expect(ram[0x42a2]).toBe(left);
      expect(ram[0x42a3]).toBe(top);
      for (let i = 0; i < 35; i++) expect(ram[0x427a + i]).toBe(ram[pic + i]);
      expect(ram[0x429d]).toBe(0);
      expect(ram[0x43cd]).toBe(0x91);
      expect(word(ram, 0x00)).toBe(pic + 35);
      expect(word(ram, 0x43ae)).toBe(pic + 35);
      expect(ram[0x4444]).toBe(0);
      expect(ram[0x429e]).toBe(77);
      expect(screen.animationSteps).toBe(0);
      expect(pauses).toEqual([]);
      // Nothing else written.
      const allowed = new Set([0x00, 0x01, 0x3c, 0x3d, 0x429d, 0x43ae, 0x43af, 0x43cd, 0x4444, 0x4605, 0x4606, 0x42a2, 0x42a3]);
      for (let i = 0; i < 35; i++) allowed.add(0x427a + i);
      for (let a = 0; a < ram.length; a++) if (!allowed.has(a)) expect(ram[a], `$${a.toString(16)}`).toBe(before[a]);
    }
  });

  it('throws on any other entry, before writing anything', () => {
    for (const bad of [17000, 17015, 17009.5, 0, NaN, -17009, 17001, '17009' as unknown as number]) {
      const { screen, ram } = setup();
      writePicture(ram, PIC, 1, 3, [1], [F0]);
      const before = Uint8Array.from(ram);
      expect(() => createPictures(screen).init(bad), String(bad)).toThrow();
      expect(Array.from(ram), String(bad)).toEqual(Array.from(before));
    }
    const { screen, ram } = setup();
    writePicture(ram, PIC, 1, 3, [1], [F0]);
    expect(() => createPictures(screen).init(17009.0)).not.toThrow();
    expect(word(ram, 0x3c)).toBe(PIC);
  });

  it('making the object reads and writes nothing', () => {
    const { screen, ram } = setup();
    const before = Uint8Array.from(ram);
    createPictures(screen);
    expect(Array.from(ram)).toEqual(Array.from(before));
    expect(screen.animationSteps).toBe(0);
  });
});

describe('step', () => {
  it('draws the frames one by one, XORs the later ones back to the first, restarts and pauses once a frame', () => {
    const { screen, ram, pauses, cycles } = setup();
    // Factor 2, durations 1, 3, 3: frames 1 and 2 are the same XOR, so frame 2 returns to frame 0.
    writePicture(ram, PIC, 2, 3, [1, 3, 3], [F0, F1, F1]);
    // Something under the picture, which frame 0's store replaces.
    for (let y = 8; y < 11; y++) for (let x = 27; x < 30; x++) ram[lineAddr(y) + x] = 0xaa;
    const p = createPictures(screen);
    p.init(17009);

    p.step(); // frame 0, stored
    expect(region(ram, 27, 8, 3, 3)).toEqual(F0_ROWS);
    expect(screen.animationSteps).toBe(1);
    expect(pauses).toEqual([{ n: 2 * 3360, kind: 'machine', args: 2 }]);
    expect(ram[0x06]).toBe(2);
    expect(ram[0x07]).toBe(0);
    expect(ram[0x429d]).toBe(1);
    expect(ram[0x43cd]).toBe(0x51);
    expect(word(ram, 0x43ae)).toBe(PIC + 35 + F0.length);
    expect(word(ram, 0x00)).toBe(PIC + 35 + F0.length);
    // Back at the corner.
    expect(ram[0x42a0]).toBe(8);
    expect(ram[0x429f]).toBe(27);
    expect(ram[0x42a1]).toBe(0);
    expect(word(ram, 0x04)).toBe(lineAddr(8) + 27);
    // The row past the picture is untouched.
    expect(ram[lineAddr(11) + 27]).toBe(0);

    p.step(); // frame 1, XORed
    expect(region(ram, 27, 8, 3, 3)).toEqual(xor(F0_ROWS, 0x0f));
    expect(pauses[1]).toEqual({ n: 6 * 3360, kind: 'machine', args: 2 });
    expect(ram[0x06]).toBe(6);
    expect(ram[0x429e]).toBe(3);
    expect(word(ram, 0x43ae)).toBe(PIC + 35 + F0.length + F1.length);

    p.step(); // frame 2, the same XOR: back to frame 0
    expect(region(ram, 27, 8, 3, 3)).toEqual(F0_ROWS);
    expect(pauses).toHaveLength(3);
    expect(pauses[2]).toEqual({ n: 6 * 3360, kind: 'machine', args: 2 });
    expect(ram[0x429d]).toBe(3);
    expect(word(ram, 0x43ae)).toBe(PIC + 35 + F0.length + 2 * F1.length);

    // The restart: nothing drawn, no pause.
    for (let y = 8; y < 11; y++) for (let x = 27; x < 30; x++) ram[lineAddr(y) + x] = 0x01;
    const hires = Array.from(screen.hires());
    p.step();
    expect(Array.from(screen.hires())).toEqual(hires);
    expect(pauses).toHaveLength(3);
    expect(screen.animationSteps).toBe(4);
    expect(ram[0x429d]).toBe(0);
    expect(ram[0x429e]).toBe(0);
    expect(ram[0x43cd]).toBe(0x91);
    expect(word(ram, 0x00)).toBe(PIC + 35);
    expect(word(ram, 0x43ae)).toBe(PIC + 35);

    // Frame 0 stored again over whatever is there.
    p.step();
    expect(region(ram, 27, 8, 3, 3)).toEqual(F0_ROWS);
    expect(pauses).toHaveLength(4);
    expect(screen.animationSteps).toBe(5);
    // The screen reports AP's pause as the machine kind's cycles.
    expect(cycles[0]).toBe(2 * 16926);
  });

  it('a one-frame picture: drawn, nothing, drawn again (the worked example, P2 at 17009)', () => {
    const { screen, ram, pauses } = setup();
    // An 11 × 88 frame: rows of 11 bytes, as runs of 128 + 121 (lines of 11 bytes × 11) eight times.
    const frame: number[] = [];
    for (let i = 0; i < 8; i++) frame.push(128 + 121, 0x80 + i);
    frame.push(0);
    writePicture(ram, PIC, 1, 11, [1], [frame]);
    const p = createPictures(screen);
    p.init(17009);
    p.step();
    for (let y = 8; y < 96; y++) for (let x = 27; x < 38; x++) expect(ram[lineAddr(y) + x]).toBe(0x80 + Math.floor((y - 8) / 11));
    expect(ram[lineAddr(96) + 27]).toBe(0);
    expect(ram[lineAddr(8) + 26]).toBe(0);
    expect(ram[lineAddr(8) + 38]).toBe(0);
    expect(pauses).toEqual([{ n: 3360, kind: 'machine', args: 2 }]);
    const drawn = Array.from(screen.hires());
    p.step();
    expect(pauses).toHaveLength(1);
    p.step();
    expect(Array.from(screen.hires())).toEqual(drawn);
    expect(pauses).toHaveLength(2);
    expect(screen.animationSteps).toBe(3);
  });

  it('a run of 128 draws 256 bytes; a width of 0 makes 256-byte rows; a product of low byte 0 waits 256', () => {
    const { screen, ram, pauses } = setup();
    // Factor 16, duration 16: product 256, $06 = 0, $07 = 1.
    writePicture(ram, PIC, 16, 0, [16], [[128, 0x5a, 0]]);
    const p = createPictures(screen);
    p.init(17003);
    p.step();
    const base = lineAddr(24) + 3;
    for (let i = 0; i < 256; i++) expect(ram[base + i]).toBe(0x5a);
    expect(ram[base + 256]).toBe(0);
    expect(ram[0x06]).toBe(0);
    expect(ram[0x07]).toBe(1);
    expect(pauses).toEqual([{ n: 256 * 3360, kind: 'machine', args: 2 }]);
  });

  it('a frame whose first code is 0 draws nothing but pauses', () => {
    const { screen, ram, pauses } = setup();
    writePicture(ram, PIC, 1, 3, [1, 1], [[0], F1]);
    for (let y = 8; y < 11; y++) for (let x = 27; x < 30; x++) ram[lineAddr(y) + x] = 0xa0;
    const p = createPictures(screen);
    p.init(17009);
    const hires = Array.from(screen.hires());
    p.step();
    expect(Array.from(screen.hires())).toEqual(hires);
    expect(pauses).toHaveLength(1);
    expect(word(ram, 0x00)).toBe(PIC + 36);
    p.step();
    expect(region(ram, 27, 8, 3, 3)).toEqual([[0xaf, 0xaf, 0xaf], [0xaf, 0xaf, 0xaf], [0xaf, 0xaf, 0xaf]]);
  });

  it('a frame not ending at a row end: the next frame starts at the corner', () => {
    const { screen, ram } = setup();
    writePicture(ram, PIC, 1, 3, [1, 1], [[4, 1, 2, 3, 4, 0], [1, 0xff, 0]]);
    const p = createPictures(screen);
    p.init(17009);
    p.step();
    expect(region(ram, 27, 8, 3, 2)).toEqual([[1, 2, 3], [4, 0, 0]]);
    expect(ram[0x42a0]).toBe(8);
    p.step();
    expect(region(ram, 27, 8, 3, 2)).toEqual([[0xfe, 2, 3], [4, 0, 0]]);
  });

  it('a new object on the same screen goes on where the last left off, without init', () => {
    const { screen, ram } = setup();
    writePicture(ram, PIC, 1, 3, [1, 1], [F0, F1]);
    createPictures(screen).init(17009);
    createPictures(screen).step();
    expect(region(ram, 27, 8, 3, 3)).toEqual(F0_ROWS);
    createPictures(screen).step();
    expect(region(ram, 27, 8, 3, 3)).toEqual(xor(F0_ROWS, 0x0f));
    expect(screen.animationSteps).toBe(2);
  });

  it('writes only AP\'s variables and the drawn bytes', () => {
    const { screen, ram } = setup();
    writePicture(ram, PIC, 2, 3, [1, 3], [F0, F1]);
    const before = Uint8Array.from(ram);
    const p: AnimationApi = createPictures(screen);
    p.init(17009);
    p.step();
    p.step();
    p.step();
    const allowed = new Set([0x00, 0x01, 0x04, 0x05, 0x06, 0x07, 0x3c, 0x3d, 0x4371, 0x43ab, 0x43ae, 0x43af, 0x43cd, 0x4444, 0x4605, 0x4606]);
    for (let a = 0x427a; a <= 0x42a3; a++) allowed.add(a);
    for (let y = 8; y < 11; y++) for (let x = 27; x < 30; x++) allowed.add(lineAddr(y) + x);
    for (let a = 0; a < ram.length; a++) if (!allowed.has(a)) expect(ram[a], `$${a.toString(16)}`).toBe(before[a]);
    // The run's byte and the count as the last run left them.
    expect(ram[0x4371]).toBe(0x0f);
    expect(ram[0x43ab]).toBe(0);
  });

  it('step reads the line tables from main memory, carries into the high byte and adds the page', () => {
    const { screen, ram } = setup();
    writePicture(ram, PIC, 1, 2, [1], [[128 + 4, 7, 0]]);
    const p = createPictures(screen);
    p.init(17009);
    // Lines 8 and 9 moved: line 8 at $30F0 (+27 carries), line 9 at $3100.
    ram[LOW + 8] = 0xf0; ram[HIGH + 8] = 0x30;
    ram[LOW + 9] = 0x00; ram[HIGH + 9] = 0x31;
    // The page: 1 added to each line's high byte, so lines 8 and 9 land at $320B and $321B.
    ram[0x4444] = 1;
    p.step();
    expect(ram[0x310b]).toBe(0);
    expect(ram[0x311b]).toBe(0);
    expect(ram[0x320b]).toBe(7);
    expect(ram[0x320c]).toBe(7);
    expect(ram[0x321b]).toBe(7);
    expect(ram[0x321c]).toBe(7);
    expect(word(ram, 0x04)).toBe(0x320b);
  });

  it('at each pause the frame is complete, counted on and its product written; the corner, opcode and stream not yet reset', () => {
    const { screen, ram, atPause } = setup();
    writePicture(ram, PIC, 2, 3, [1, 3], [F0, F1]);
    const p = createPictures(screen);
    p.init(17009);
    ram[0x06] = 0xee;
    ram[0x07] = 0xee;
    p.step();
    p.step();
    expect(atPause).toHaveLength(2);
    const check = (m: Uint8Array, rows: number[][], frame: number, product: number, dataAt: number, opcode: number, stream: number, runByte: number) => {
      expect(region(m, 27, 8, 3, 3)).toEqual(rows);
      expect(m[0x429d]).toBe(frame);
      expect(m[0x06]).toBe(product);
      expect(m[0x07]).toBe(0);
      // The last byte drawn ended the third row: line 11, byte 0, $04/$05 on line 11.
      expect(m[0x42a0]).toBe(11);
      expect(m[0x42a1]).toBe(0);
      expect(m[0x429f]).toBe(27);
      expect(word(m, 0x04)).toBe(lineAddr(11) + 27);
      // The data pointer at the frame's 0.
      expect(word(m, 0x00)).toBe(dataAt);
      expect(m[dataAt]).toBe(0);
      expect(m[0x43cd]).toBe(opcode);
      expect(word(m, 0x43ae)).toBe(stream);
      expect(m[0x4371]).toBe(runByte);
      expect(m[0x43ab]).toBe(0);
    };
    check(atPause[0]!, F0_ROWS, 1, 2, PIC + 35 + F0.length - 1, 0x91, PIC + 35, 0x33);
    check(atPause[1]!, xor(F0_ROWS, 0x0f), 2, 6, PIC + 35 + F0.length + F1.length - 1, 0x51, PIC + 35 + F0.length, 0x0f);
  });

  it('step copies the data address to the picture address and the stream to the data pointer', () => {
    const { screen, ram } = setup();
    writePicture(ram, PIC, 1, 3, [1], [F0]);
    writePicture(ram, PIC2, 1, 3, [1], [F0]);
    const p = createPictures(screen);
    p.init(17009);
    // Junk in the destinations: the step must take the stream and the data address.
    ram[0x00] = 0x78; ram[0x01] = 0x56;
    ram[0x3c] = 0x34; ram[0x3d] = 0x12;
    p.step();
    expect(region(ram, 27, 8, 3, 3)).toEqual(F0_ROWS);
    expect(word(ram, 0x3c)).toBe(PIC);
    // The restart takes the picture address from the data address ($4605), not what $3C held.
    ram[0x3c] = 0x34; ram[0x3d] = 0x12;
    ram[0x4605] = PIC2 & 0xff; ram[0x4606] = PIC2 >> 8;
    p.step();
    expect(word(ram, 0x3c)).toBe(PIC2);
    expect(word(ram, 0x00)).toBe(PIC2 + 35);
    expect(word(ram, 0x43ae)).toBe(PIC2 + 35);
  });

  describe('read at each use: a drawn byte that lands on one of AP\'s variables', () => {
    /** Line y's table entries set so that column 27 of it is address a. */
    const moveLine = (ram: Uint8Array, y: number, a: number) => {
      ram[LOW + y] = (a - 27) & 0xff;
      ram[HIGH + y] = (a - 27) >> 8;
    };

    it('the run\'s byte is held, though the draw changes $4371', () => {
      const { screen, ram } = setup();
      writePicture(ram, PIC, 1, 11, [1, 1], [[0], [128 + 3, 0x22, 0]]);
      const p = createPictures(screen);
      p.init(17009);
      p.step(); // frame 0: nothing
      moveLine(ram, 8, 0x4370);
      ram[0x4370] = 0x01;
      ram[0x4372] = 0x04;
      p.step(); // frame 1, XORed over $4370–$4372
      expect(ram[0x4370]).toBe(0x23);
      expect(ram[0x4371]).toBe(0); // 0x22 written, then 0x22 XORed into it
      expect(ram[0x4372]).toBe(0x26); // still v, not the 0 now at $4371
    });

    it('the count is read again after each byte', () => {
      const { screen, ram } = setup();
      writePicture(ram, PIC, 1, 11, [1], [[128 + 5, 2, 0]]);
      const p = createPictures(screen);
      p.init(17009);
      moveLine(ram, 8, 0x43ab);
      ram[0x43ad] = 0x99;
      p.step();
      // The first byte stores 2 into the count: two bytes drawn, not five.
      expect(ram[0x43ab]).toBe(0);
      expect(ram[0x43ac]).toBe(2);
      expect(ram[0x43ad]).toBe(0x99);
    });

    it('the width is read again after each byte', () => {
      const { screen, ram } = setup();
      writePicture(ram, PIC, 1, 3, [1], [[3, 1, 0x0a, 0x0b, 0]]);
      const p = createPictures(screen);
      p.init(17009);
      moveLine(ram, 8, 0x427b);
      p.step();
      // The first byte sets the width to 1: each later byte is a row of its own.
      expect(ram[0x427b]).toBe(1);
      expect(ram[lineAddr(9) + 27]).toBe(0x0a);
      expect(ram[lineAddr(10) + 27]).toBe(0x0b);
      expect(ram[0x427c]).toBe(9);
    });

    it('the opcode is read again for each byte', () => {
      const { screen, ram } = setup();
      writePicture(ram, PIC, 1, 11, [1], [[3, 0x51, 0x0f, 0x0f, 0]]);
      const p = createPictures(screen);
      p.init(17009);
      moveLine(ram, 8, 0x43cd);
      ram[0x43ce] = 0xf0;
      ram[0x43cf] = 0xf0;
      p.step();
      // Frame 0 stores $51 into the opcode, so its next bytes are XORed.
      expect(ram[0x43ce]).toBe(0xff);
      expect(ram[0x43cf]).toBe(0xff);
    });

    it('a literal\'s bytes are read afresh, after the draws before them', () => {
      const { screen, ram } = setup();
      writePicture(ram, PIC, 1, 1, [1], [[3, 0x0a, 0x0b, 0x0c, 0]]);
      const p = createPictures(screen);
      p.init(17009);
      // Line 9 is the literal's third byte (PIC + 38): the second byte is drawn over it.
      moveLine(ram, 9, PIC + 38);
      p.step();
      expect(ram[lineAddr(8) + 27]).toBe(0x0a);
      expect(ram[PIC + 38]).toBe(0x0b);
      expect(ram[lineAddr(10) + 27]).toBe(0x0b);
    });
  });

  it('a product above 255 waits for its low byte only', () => {
    const { screen, ram, pauses } = setup();
    writePicture(ram, PIC, 16, 3, [17], [F0]);
    const p = createPictures(screen);
    p.init(17009);
    p.step();
    expect(ram[0x06]).toBe(0x10);
    expect(ram[0x07]).toBe(1);
    expect(pauses).toEqual([{ n: 16 * 3360, kind: 'machine', args: 2 }]);
  });

  it('a frame of 32 reads its duration past the header ($429D, the frame itself)', () => {
    const { screen, ram, pauses } = setup();
    writePicture(ram, PIC, 1, 3, [1], [F0]);
    const p = createPictures(screen);
    p.init(17009);
    ram[0x429d] = 32;
    p.step();
    expect(ram[0x429e]).toBe(32);
    expect(region(ram, 27, 8, 3, 3)).toEqual(F0_ROWS);
    expect(ram[0x429d]).toBe(33);
    expect(pauses).toEqual([{ n: 32 * 3360, kind: 'machine', args: 2 }]);
  });

  it('is the registered foundation', () => {
    expect(NEW_FOUNDATIONS.pictures).toBe(createPictures);
  });
});
