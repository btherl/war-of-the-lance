// The map display, checked against docs/rules/map-display.md on a screen built here with
// WL.INIT's table values in main memory, a made-up map and tile graphics: the window's squares
// after a redraw (both modes), the worked examples, the units' icons (stacks, both sides,
// hidden units), squares off the map, the cursor's inverse, centring on odd squares, follow at
// each of the window's edges and at the map's, the scrolls of two squares and of one (with the
// vertical scrolls' kept three-row shift), the step at the map's edge, movedUnit and
// changedSquare, side, and the factory.

import { describe, expect, it } from 'vitest';
import type { ScreenApi } from '../../engine/api';
import { rowBase } from '../../engine/apple2-screen';
import { StateBlock } from '../../engine/state/block';
import { NEW_FOUNDATIONS } from '../index';
import { createMapDisplay } from './map-display';
import { createScreen } from './screen';

const POS = 0xe7b8;
const MAP = 0xedf8;
const GFX = 0x9700;
const SLOTS = 340;

/** The made-up map's tile code at (x, y): 0–59, never occupied. */
const codeAt = (x: number, y: number) => (x * 7 + y * 3) % 60;
/** The made-up graphics: byte j of tile t's 4,096 bytes from $9700. */
const gfx = (t: number, j: number) => (t * 37 + j * 11 + ((t * j) >> 2) + 5) & 0xff;

function setup(mode = 0): { screen: ScreenApi; ram: Uint8Array; state: StateBlock } {
  const state = new StateBlock();
  for (let y = 0; y < 48; y++) for (let x = 0; x < 70; x++) state.poke(MAP + 70 * y + x, codeAt(x, y));
  // Every slot off the map.
  for (let k = 0; k < SLOTS; k++) {
    state.poke(POS + 4 * k, 254);
    state.poke(POS + 4 * k + 1, 254);
  }
  const screen = createScreen(state, undefined, createMapDisplay);
  const ram = screen.ram;
  const word = (a: number, v: number) => { ram[a] = v & 0xff; ram[a + 1] = v >> 8; };
  word(0x0c80, GFX);
  word(0x0c82, POS);
  word(0x0c84, MAP);
  ram[0x0c86] = 180;
  ram[0x0c87] = 160;
  ram[0x0c8a] = 2;
  ram[0x0c8b] = 0;
  ram[0x0c8c] = 80;
  ram[0x0c8d] = 96;
  ram[0x0c90] = 50;
  ram[0x0c91] = 38;
  ram[0x0c92] = 69;
  ram[0x0c93] = 47;
  word(0x0c9e, GFX);
  for (let c = 0; c < 128; c++) ram[0x0d00 + c] = c < 64 ? c : 200 + (c & 31);
  for (let j = 0; j < 4096; j++) ram[GFX + j] = gfx(j >> 5, j & 31);
  ram[0x0345] = 255;
  ram[0x0370] = mode;
  return { screen, ram, state };
}

function origin(ram: Uint8Array, x: number, y: number): void {
  ram[0x0318] = x;
  ram[0x0319] = y;
}

function at(ram: Uint8Array, x: number, y: number): void {
  ram[0x08] = x;
  ram[0x09] = y;
}

/** The 32 bytes mode 0 shows at window square (c, r), in the tile's byte order. */
function shown0(ram: Uint8Array, c: number, r: number): number[] {
  const out: number[] = [];
  const top = rowBase(2 * r) + 2 * c;
  for (let i = 0; i < 8; i++) {
    const a = top + 1024 * i;
    out.push(ram[a]!, ram[a + 1]!, ram[a + 128]!, ram[a + 129]!);
  }
  return out;
}

const tile0 = (t: number, flip = 0) => Array.from({ length: 32 }, (_, j) => gfx(t, j) ^ flip);

/** The 8 bytes mode 1 shows at cell (c, r). */
const shown1 = (ram: Uint8Array, c: number, r: number) =>
  Array.from({ length: 8 }, (_, i) => ram[rowBase(r) + 1024 * i + c]!);

/** Tile t in mode 1 at a column of parity c, 16 bytes a tile. */
const tile1 = (t: number, c: number) =>
  Array.from({ length: 8 }, (_, i) => { const j = 16 * t + (c & 1 ? 8 : 0) + i; return gfx(j >> 5, j & 31); });

/** Every window square of mode 0 shows the map from the origin. */
function expectWindow0(ram: Uint8Array, ox: number, oy: number, skip?: [number, number]): void {
  for (let r = 0; r < 10; r++) for (let c = 0; c < 20; c++) {
    if (skip && skip[0] === c && skip[1] === r) continue;
    expect(shown0(ram, c, r), `square ${c},${r}`).toEqual(tile0(codeAt(ox + c, oy + r)));
  }
}

const hiresCopy = (ram: Uint8Array) => Uint8Array.from(ram.subarray(0x2000, 0x4000));

describe('the factory', () => {
  it('is registered as the new map display', () => {
    expect(NEW_FOUNDATIONS.mapDisplay).toBe(createMapDisplay);
  });
  it('writes nothing when made', () => {
    const state = new StateBlock();
    const ram = new Uint8Array(0xc000);
    for (let i = 0; i < ram.length; i++) ram[i] = (i * 7) & 0xff;
    const screen = createScreen(state, ram, createMapDisplay);
    expect(screen.ram).toEqual(ram);
    expect(state.bytes.every((b) => b === 0)).toBe(true);
  });
  it('side is the byte $0320, read each time', () => {
    const { screen, ram } = setup();
    ram[0x0320] = 1;
    expect(screen.map.side).toBe(1);
    ram[0x0320] = 0;
    expect(screen.map.side).toBe(0);
  });
});

describe('redraw', () => {
  it('draws every square of the window, mode 0', () => {
    const { screen, ram } = setup();
    origin(ram, 20, 16);
    at(ram, 3, 4);
    screen.map.redraw();
    expectWindow0(ram, 20, 16);
    expect([ram[0x08], ram[0x09], ram[0x0322], ram[0x0323]]).toEqual([3, 4, 3, 4]);
    expect([ram[0x1d], ram[0x1e], ram[0x0307], ram[0x0308], ram[0x0371]]).toEqual([19, 9, 19, 9, 0]);
    expect([ram[0xfc], ram[0xfd], ram[0xf9]]).toEqual([20, 0, 32]);
  });

  it('draws the full map in mode 1, the origin kept on the map', () => {
    const { screen, ram } = setup(1);
    origin(ram, 50, 38);
    at(ram, 7, 8);
    ram[0xfc] = 99;
    screen.map.redraw();
    expect([ram[0x0318], ram[0x0319]]).toEqual([30, 28]);
    for (let r = 0; r < 20; r++) for (let c = 0; c < 40; c++) {
      expect(shown1(ram, c, r), `cell ${c},${r}`).toEqual(tile1(codeAt(30 + c, 28 + r), c));
    }
    expect([ram[0x08], ram[0x09], ram[0x0371], ram[0xfc]]).toEqual([7, 8, 0, 99]);
    expect([ram[0x0307], ram[0x0308]]).toEqual([70, 48]);
  });

  it('a square off the map shows the tile $0384', () => {
    const { screen, ram } = setup();
    ram[0x0c93] = 40;
    ram[0x0384] = 5;
    origin(ram, 50, 38);
    screen.map.redraw();
    for (let r = 0; r < 10; r++) for (let c = 0; c < 20; c++) {
      const t = 38 + r > 40 ? 5 : codeAt(50 + c, 38 + r);
      expect(shown0(ram, c, r), `square ${c},${r}`).toEqual(tile0(t));
    }
  });
});

describe('a square (worked examples 1 and 2)', () => {
  it('example 1: one square in the window', () => {
    const { screen, ram, state } = setup();
    origin(ram, 20, 16);
    state.poke(MAP + 70 * 20 + 30, 13);
    at(ram, 30, 20);
    const before = hiresCopy(ram);
    screen.map.square();
    expect(shown0(ram, 10, 4)).toEqual(tile0(13));
    expect(ram[0x203c]).toBe(gfx(13, 0));
    expect(ram[0x20bd]).toBe(gfx(13, 3));
    expect(ram[0x243c]).toBe(gfx(13, 4));
    // Nothing else of the page changed.
    const after = hiresCopy(ram);
    let changed = 0;
    for (let i = 0; i < after.length; i++) if (after[i] !== before[i]) changed++;
    expect(changed).toBeLessThanOrEqual(32);
    expect([ram[0x0322], ram[0x0323], ram[0x1d], ram[0x0307], ram[0x1e], ram[0x0308], ram[0x0371]])
      .toEqual([30, 20, 10, 10, 4, 4, 1]);
    expect([ram[0xf9], ram[0xfb], ram[0xec], ram[0xfc], ram[0xfd]]).toEqual([32, 0, 0, 30, 10]);
    expect([ram[0x19], ram[0x1a], ram[0x1b], ram[0x1c]]).toEqual([0, 70, 0x78, 0x05]);
    expect(ram[0x00]! + 256 * ram[0x01]!).toBe(0xf38e);
    expect([ram[0x08], ram[0x09], ram[0x0321]]).toEqual([30, 20, 0]);
  });

  it('example 2: a stack of one side shows its stack icon', () => {
    const { screen, ram, state } = setup();
    origin(ram, 20, 16);
    state.poke(MAP + 70 * 20 + 30, 141);
    for (const [k, icon] of [[3, 70], [9, 71]] as const) {
      state.poke(POS + 4 * k, 30);
      state.poke(POS + 4 * k + 1, 20);
      state.poke(POS + 4 * k + 2, icon);
      state.poke(POS + 4 * k + 3, 0);
    }
    at(ram, 30, 20);
    screen.map.square();
    expect([ram[0x030a], ram[0x030b], ram[0x030c], ram[0x030d]]).toEqual([80, 255, 255, 255]);
    expect([ram[0xfb], ram[0xeb]]).toEqual([80, 160]);
    expect(ram[0xfe]! + 256 * ram[0xff]!).toBe(0xed08);
    expect(shown0(ram, 10, 4)).toEqual(tile0(80));
  });

  it('one unit shows its own icon; both sides the contested icon', () => {
    const { screen, ram, state } = setup();
    origin(ram, 20, 16);
    state.poke(MAP + 70 * 20 + 30, 141);
    const k1 = 180 + 5; // side 1's slot 5
    state.poke(POS + 4 * k1, 30);
    state.poke(POS + 4 * k1 + 1, 20);
    state.poke(POS + 4 * k1 + 2, 66);
    at(ram, 30, 20);
    screen.map.square();
    expect(shown0(ram, 10, 4)).toEqual(tile0(66));
    expect([ram[0x030a], ram[0x030b]]).toEqual([255, 66]);
    state.poke(POS, 30);
    state.poke(POS + 1, 20);
    state.poke(POS + 2, 72);
    screen.map.square();
    expect(shown0(ram, 10, 4)).toEqual(tile0(0));
    expect([ram[0x030a], ram[0x030b], ram[0xfb]]).toEqual([72, 66, 72]);
  });

  it('a hidden unit shows only to the side named by $0345', () => {
    const { screen, ram, state } = setup();
    origin(ram, 20, 16);
    state.poke(MAP + 70 * 20 + 30, 141);
    const k1 = 180;
    state.poke(POS + 4 * k1, 30);
    state.poke(POS + 4 * k1 + 1, 20);
    state.poke(POS + 4 * k1 + 2, 66);
    state.poke(POS + 4 * k1 + 3, 128);
    at(ram, 30, 20);
    screen.map.square();
    // No unit shown: the map byte's own tile (13).
    expect(shown0(ram, 10, 4)).toEqual(tile0(13));
    ram[0x0345] = 1;
    screen.map.square();
    expect(shown0(ram, 10, 4)).toEqual(tile0(66));
  });

  it('$031E shows the terrain under units', () => {
    const { screen, ram, state } = setup();
    origin(ram, 20, 16);
    state.poke(MAP + 70 * 20 + 30, 141);
    state.poke(POS, 30);
    state.poke(POS + 1, 20);
    state.poke(POS + 2, 72);
    ram[0x031e] = 1;
    at(ram, 30, 20);
    screen.map.square();
    expect(shown0(ram, 10, 4)).toEqual(tile0(13));
  });

  it('drawSquare stops for a square outside the window', () => {
    const { screen, ram } = setup();
    origin(ram, 20, 16);
    const before = hiresCopy(ram);
    at(ram, 40, 20);
    screen.map.drawSquare();
    expect(hiresCopy(ram)).toEqual(before);
    expect([ram[0x0322], ram[0x0323], ram[0x0371]]).toEqual([40, 20, 0]);
    at(ram, 25, 26);
    screen.map.drawSquare();
    expect(hiresCopy(ram)).toEqual(before);
    expect([ram[0x1d], ram[0x0307], ram[0x1e]]).toEqual([5, 5, 0]);
  });
});

describe('the cursor', () => {
  it('is the square inverted, and $0321 ends 0', () => {
    const { screen, ram } = setup();
    origin(ram, 20, 16);
    screen.map.redraw();
    at(ram, 25, 18);
    screen.map.cursor();
    expect(shown0(ram, 5, 2)).toEqual(tile0(codeAt(25, 18), 255));
    expect(ram[0x0321]).toBe(0);
    expectWindow0(ram, 20, 16, [5, 2]);
    screen.map.square();
    expectWindow0(ram, 20, 16);
  });

  it('in mode 1 the cell is inverted', () => {
    const { screen, ram } = setup(1);
    origin(ram, 0, 0);
    screen.map.redraw();
    at(ram, 7, 3);
    screen.map.cursor();
    expect(shown1(ram, 7, 3)).toEqual(tile1(codeAt(7, 3), 7).map((b) => b ^ 255));
    expect([ram[0x0321], ram[0x0371], ram[0x08], ram[0x09]]).toEqual([0, 0, 7, 3]);
  });
});

describe('centre', () => {
  it('mode 0: an odd row or column goes one less (the doc\'s example)', () => {
    const { screen, ram } = setup();
    at(ram, 30, 20);
    screen.map.centre();
    expect([ram[0x0318], ram[0x0319], ram[0xfa]]).toEqual([20, 16, 0]);
    expectWindow0(ram, 20, 16);
  });

  it('mode 0: an odd row, an even column', () => {
    const { screen, ram } = setup();
    at(ram, 31, 21);
    screen.map.centre();
    expect([ram[0x0318], ram[0x0319]]).toEqual([22, 16]);
  });

  it('mode 0: limited to 0 and the largest origin', () => {
    const { screen, ram } = setup();
    at(ram, 3, 46);
    screen.map.centre();
    expect([ram[0x0318], ram[0x0319]]).toEqual([0, 38]);
    at(ram, 69, 2);
    screen.map.centre();
    expect([ram[0x0318], ram[0x0319]]).toEqual([50, 0]);
  });

  it('mode 1: example 5, the full map keeps the origin on the map', () => {
    const { screen, ram } = setup(1);
    at(ram, 60, 40);
    screen.map.centre();
    expect([ram[0x0318], ram[0x0319], ram[0xfa]]).toEqual([30, 28, 2]);
    expect(shown1(ram, 39, 19)).toEqual(tile1(codeAt(69, 47), 39));
  });

  it('mode 1: an odd square in the middle', () => {
    const { screen, ram } = setup(1);
    at(ram, 40, 30);
    screen.map.centre();
    // Column 40 − 19 = 21 → 20; row 30 − 9 = 21 → 20; both already on the map.
    expect([ram[0x0318], ram[0x0319]]).toEqual([20, 20]);
  });
});

describe('follow', () => {
  it('scrolls left at the first column', () => {
    const { screen, ram } = setup();
    origin(ram, 20, 16);
    screen.map.redraw();
    at(ram, 20, 20);
    screen.map.follow();
    expect([ram[0x0318], ram[0x0319], ram[0xfa], ram[0x08], ram[0x09]]).toEqual([18, 16, 2, 20, 20]);
    expectWindow0(ram, 18, 16);
  });

  it('scrolls up at the first row', () => {
    const { screen, ram } = setup();
    origin(ram, 20, 16);
    screen.map.redraw();
    at(ram, 25, 16);
    screen.map.follow();
    expect([ram[0x0318], ram[0x0319], ram[0xfa], ram[0x08], ram[0x09]]).toEqual([20, 14, 2, 25, 16]);
    expectWindow0(ram, 20, 14);
  });

  it('scrolls right at the last column', () => {
    const { screen, ram } = setup();
    origin(ram, 20, 16);
    screen.map.redraw();
    at(ram, 39, 20);
    screen.map.follow();
    expect([ram[0x0318], ram[0x0319], ram[0xfa], ram[0x08], ram[0x09]]).toEqual([22, 16, 2, 39, 20]);
    expectWindow0(ram, 22, 16);
  });

  it('scrolls down at the last row', () => {
    const { screen, ram } = setup();
    origin(ram, 20, 16);
    screen.map.redraw();
    at(ram, 25, 25);
    screen.map.follow();
    // scrollDown leaves $FA at 10 − n in mode 0.
    expect([ram[0x0318], ram[0x0319], ram[0xfa], ram[0x08], ram[0x09]]).toEqual([20, 18, 8, 25, 25]);
    expectWindow0(ram, 20, 18);
  });

  it('does not scroll away from the edges', () => {
    const { screen, ram } = setup();
    origin(ram, 20, 16);
    screen.map.redraw();
    at(ram, 30, 20);
    screen.map.follow();
    expect([ram[0x0318], ram[0x0319], ram[0xfa]]).toEqual([20, 16, 255]);
  });

  it('does not scroll at the map\'s right and bottom edges', () => {
    const { screen, ram } = setup();
    origin(ram, 50, 38);
    screen.map.redraw();
    const before = hiresCopy(ram);
    at(ram, 69, 47);
    screen.map.follow();
    expect([ram[0x0318], ram[0x0319], ram[0xfa]]).toEqual([50, 38, 255]);
    expect(hiresCopy(ram)).toEqual(before);
  });

  it('at the map\'s top-left the scrolls do nothing', () => {
    const { screen, ram } = setup();
    origin(ram, 0, 0);
    screen.map.redraw();
    const before = hiresCopy(ram);
    at(ram, 0, 0);
    screen.map.follow();
    expect([ram[0x0318], ram[0x0319], ram[0xfa]]).toEqual([0, 0, 0]);
    expect(hiresCopy(ram)).toEqual(before);
  });

  it('mode 1 uses the edges 39 and 19 squares on', () => {
    const { screen, ram } = setup(1);
    origin(ram, 10, 10);
    screen.map.redraw();
    at(ram, 49, 15);
    screen.map.follow();
    // scrollRight makes 12, then the full map keeps it on the map: 12 + 39 ≤ 69.
    expect([ram[0x0318], ram[0x0319], ram[0xfa]]).toEqual([12, 10, 255]);
    for (let c = 0; c < 40; c++) expect(shown1(ram, c, 0)).toEqual(tile1(codeAt(12 + c, 10), c));
  });
});

describe('the scrolls at the map\'s edge', () => {
  it('example 4: scrollRight by one square', () => {
    const { screen, ram } = setup();
    origin(ram, 49, 16);
    screen.map.redraw();
    screen.map.scrollRight();
    expect([ram[0x0318], ram[0xfa]]).toEqual([50, 1]);
    expectWindow0(ram, 50, 16);
    // At the largest origin it stops: $FA not written.
    ram[0xfa] = 77;
    screen.map.scrollRight();
    expect([ram[0x0318], ram[0xfa]]).toEqual([50, 77]);
  });

  it('scrollLeft by one square', () => {
    const { screen, ram } = setup();
    origin(ram, 1, 16);
    screen.map.redraw();
    screen.map.scrollLeft();
    expect([ram[0x0318], ram[0xfa]]).toEqual([0, 1]);
    expectWindow0(ram, 0, 16);
  });

  it('scrollDown by one square shifts 3 text rows (the kept bug)', () => {
    const { screen, ram } = setup();
    origin(ram, 20, 37);
    screen.map.redraw();
    const before = hiresCopy(ram);
    screen.map.scrollDown();
    expect([ram[0x0319], ram[0xfa]]).toEqual([38, 9]);
    const row = (img: Uint8Array, r: number, line: number) =>
      Array.from(img.subarray(rowBase(r) + 1024 * line - 0x2000, rowBase(r) + 1024 * line - 0x2000 + 40));
    const after = hiresCopy(ram);
    for (let line = 0; line < 8; line++) {
      for (let r = 0; r <= 16; r++) expect(row(after, r, line)).toEqual(row(before, r + 3, line));
      expect(row(after, 17, line)).toEqual(row(before, 17, line));
    }
    for (let c = 0; c < 20; c++) expect(shown0(ram, c, 9)).toEqual(tile0(codeAt(20 + c, 47)));
    // At the largest origin: nothing but $FA 0.
    screen.map.scrollDown();
    expect([ram[0x0319], ram[0xfa]]).toEqual([38, 0]);
  });

  it('scrollUp by one square shifts 3 text rows (the kept bug)', () => {
    const { screen, ram } = setup();
    origin(ram, 20, 1);
    screen.map.redraw();
    const before = hiresCopy(ram);
    screen.map.scrollUp();
    expect([ram[0x0319], ram[0xfa]]).toEqual([0, 1]);
    const row = (img: Uint8Array, r: number, line: number) =>
      Array.from(img.subarray(rowBase(r) + 1024 * line - 0x2000, rowBase(r) + 1024 * line - 0x2000 + 40));
    const after = hiresCopy(ram);
    for (let line = 0; line < 8; line++) {
      for (let r = 3; r <= 19; r++) expect(row(after, r, line)).toEqual(row(before, r - 3, line));
      expect(row(after, 2, line)).toEqual(row(before, 2, line));
    }
    for (let c = 0; c < 20; c++) expect(shown0(ram, c, 0)).toEqual(tile0(codeAt(20 + c, 0)));
    screen.map.scrollUp();
    expect([ram[0x0319], ram[0xfa]]).toEqual([0, 0]);
  });

  it('example 6: in mode 1 a scroll at (30, 28) redraws the view unchanged', () => {
    const { screen, ram } = setup(1);
    origin(ram, 30, 28);
    screen.map.redraw();
    const before = hiresCopy(ram);
    ram[0xfa] = 255;
    screen.map.scrollRight();
    expect([ram[0x0318], ram[0xfa]]).toEqual([30, 255]);
    screen.map.scrollDown();
    expect([ram[0x0319], ram[0xfa]]).toEqual([28, 2]);
    expect(hiresCopy(ram)).toEqual(before);
  });

  it('mode 1 with $0371 set draws only the square\'s cell, unclipped', () => {
    const { screen, ram } = setup(1);
    origin(ram, 10, 0);
    ram[0x0371] = 1;
    at(ram, 5, 3);
    const before = hiresCopy(ram);
    screen.map.scrollLeft();
    // Origin 8; column (5 − 8) mod 256 = 253, row 3.
    expect([ram[0x0318], ram[0x0371], ram[0x08], ram[0x09], ram[0x1d]]).toEqual([8, 0, 5, 3, 253]);
    expect(shown1(ram, 253, 3)).toEqual(tile1(codeAt(5, 3), 253));
    const after = hiresCopy(ram);
    let changed = 0;
    for (let i = 0; i < after.length; i++) if (after[i] !== before[i]) changed++;
    expect(changed).toBeLessThanOrEqual(8);
  });
});

describe('moveCursor and the step', () => {
  it('example 3: the cursor moving east to the window\'s last column', () => {
    const { screen, ram } = setup();
    origin(ram, 20, 16);
    screen.map.redraw();
    at(ram, 38, 20);
    screen.map.cursor();
    ram[0x031f] = 2;
    ram[0x0324] = 1;
    screen.map.moveCursor();
    expect([ram[0x08], ram[0x09], ram[0x0318], ram[0x0319], ram[0xfb]]).toEqual([39, 20, 22, 16, 0]);
    expect(shown0(ram, 17, 4)).toEqual(tile0(codeAt(39, 20), 255));
    expectWindow0(ram, 22, 16, [17, 4]);
  });

  it('with $0324 at 0 the cursor is left undrawn', () => {
    const { screen, ram } = setup();
    origin(ram, 20, 16);
    screen.map.redraw();
    at(ram, 30, 20);
    screen.map.cursor();
    ram[0x031f] = 4;
    screen.map.moveCursor();
    expect([ram[0x08], ram[0x09]]).toEqual([30, 21]);
    expectWindow0(ram, 20, 16);
  });

  it('every direction steps as N, NE, E, SE, S, SW, W, NW, modulo 8', () => {
    const steps = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]];
    for (let d = 0; d < 16; d++) {
      const { screen, ram } = setup();
      origin(ram, 20, 16);
      at(ram, 30, 20);
      ram[0x031f] = d;
      screen.map.moveCursor();
      expect([ram[0x08], ram[0x09]], `direction ${d}`).toEqual([30 + steps[d % 8]![0]!, 20 + steps[d % 8]![1]!]);
    }
  });

  it('at the map\'s edge the whole step is undone, a diagonal\'s first part too', () => {
    const { screen, ram } = setup();
    origin(ram, 20, 0);
    screen.map.redraw();
    at(ram, 30, 0);
    ram[0x031f] = 1; // NE: x + 1 made, then y − 1 at the edge
    ram[0x0324] = 1;
    screen.map.moveCursor();
    expect([ram[0x08], ram[0x09], ram[0x0318], ram[0x0319]]).toEqual([30, 0, 20, 0]);
    expect(shown0(ram, 10, 0)).toEqual(tile0(codeAt(30, 0), 255));
    origin(ram, 50, 16);
    at(ram, 69, 20);
    ram[0x031f] = 3; // SE: x + 1 at the edge
    ram[0x0324] = 0;
    screen.map.moveCursor();
    expect([ram[0x08], ram[0x09], ram[0xfb]]).toEqual([69, 20, 12]);
  });
});

describe('movedUnit and changedSquare', () => {
  it('movedUnit draws the old square, follows, and draws the new one', () => {
    const { screen, ram, state } = setup();
    origin(ram, 20, 16);
    screen.map.redraw();
    // The unit is already at (31, 20) in the state.
    state.poke(MAP + 70 * 20 + 31, 128 + codeAt(31, 20));
    state.poke(POS, 31);
    state.poke(POS + 1, 20);
    state.poke(POS + 2, 70);
    ram[0x031f] = 2;
    ram[0x0324] = 0;
    screen.map.movedUnit(30, 20);
    expect([ram[0x08], ram[0x09]]).toEqual([31, 20]);
    expect(shown0(ram, 11, 4)).toEqual(tile0(70));
    expect(shown0(ram, 10, 4)).toEqual(tile0(codeAt(30, 20)));
    ram[0x0324] = 1;
    ram[0x031f] = 2;
    screen.map.movedUnit(30, 20);
    expect(shown0(ram, 11, 4)).toEqual(tile0(70, 255));
  });

  it('movedUnit at the map\'s edge ends on the old square', () => {
    const { screen, ram } = setup();
    origin(ram, 50, 16);
    ram[0x031f] = 2;
    screen.map.movedUnit(69, 20);
    expect([ram[0x08], ram[0x09]]).toEqual([69, 20]);
  });

  it('movedUnit off the map writes nothing', () => {
    const { screen, ram } = setup();
    at(ram, 1, 2);
    const before = Uint8Array.from(ram);
    screen.map.movedUnit(70, 3);
    expect(ram).toEqual(before);
    screen.map.movedUnit(3, 48);
    expect(ram[0x08]).toBe(3);
    ram[0x08] = 1;
    expect(ram).toEqual(before);
  });

  it('changedSquare draws ($08, $09), or the square given', () => {
    const { screen, ram, state } = setup();
    origin(ram, 20, 16);
    screen.map.redraw();
    state.poke(MAP + 70 * 18 + 22, 7);
    at(ram, 22, 18);
    screen.map.changedSquare();
    expect(shown0(ram, 2, 2)).toEqual(tile0(7));
    state.poke(MAP + 70 * 19 + 23, 9);
    screen.map.changedSquare(23, 19);
    expect(shown0(ram, 3, 3)).toEqual(tile0(9));
    expect([ram[0x08], ram[0x09]]).toEqual([23, 19]);
    const before = Uint8Array.from(ram);
    screen.map.changedSquare(200, 19);
    expect(ram).toEqual(before);
  });
});
