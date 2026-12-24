// The screen, checked against docs/rules/screen.md: making it, peek and poke, drawing a
// character, the output on both pages (wrapping and scrolling included), the BASIC statements,
// the clears, a box, DRAW.F's strings, the cursor of typed lines, the CALL numbers (on a fake
// map display that records its calls), where the screen throws, and the pauses through onDelay.

import { describe, expect, it } from 'vitest';
import type { MapDisplayApi, ScreenApi } from '../../engine/api';
import { StateBlock } from '../../engine/state/block';
import { NEW_FOUNDATIONS } from '../index';
import { createScreen } from './screen';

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
const FONT = 0xfd00;

/** The text address of row r, as the doc's Terms give it. */
const textRow = (r: number) => 0x400 + 128 * (((r % 8) + 8) % 8) + 40 * Math.floor(r / 8);
/** The hi-res address of row r's top line. */
const hiresRow = (r: number) => 0x2000 + 128 * (r % 8) + 40 * Math.floor(r / 8);

/** A font whose bytes are all different from glyph to glyph and line to line. */
function fontByte(glyph: number, line: number): number {
  return (glyph * 8 + line * 37 + 11) & 0xff;
}

function stateWithFont(): StateBlock {
  const s = new StateBlock();
  for (let g = 0; g < 96; g++) for (let i = 0; i < 8; i++) s.bytes[FONT - 0xd000 + 8 * g + i] = fontByte(g, i);
  return s;
}

type MapCall = string;

function fakeMap(calls: MapCall[]): (screen: ScreenApi) => MapDisplayApi {
  return () => {
    const rec = (name: string) => () => { calls.push(name); };
    return {
      redraw: rec('redraw'),
      drawSquare: rec('drawSquare'),
      square: rec('square'),
      cursor: rec('cursor'),
      centre: rec('centre'),
      follow: rec('follow'),
      scrollDown: rec('scrollDown'),
      scrollUp: rec('scrollUp'),
      scrollRight: rec('scrollRight'),
      scrollLeft: rec('scrollLeft'),
      moveCursor: rec('moveCursor'),
      movedUnit: rec('movedUnit'),
      changedSquare: rec('changedSquare'),
      side: 0,
    };
  };
}

/** A screen with the font, a full-screen window (0, 40, 0, 24), normal video and the cursor at 0, 0. */
function make(): { s: ScreenApi; mapCalls: MapCall[] } {
  const mapCalls: MapCall[] = [];
  const s = createScreen(stateWithFont(), undefined, fakeMap(mapCalls));
  setWindow(s, 0, 40, 0, 24);
  s.ram[INVFLG] = 255;
  at(s, 0, 0);
  return { s, mapCalls };
}

function setWindow(s: ScreenApi, left: number, width: number, top: number, bottom: number): void {
  s.ram[WNDLFT] = left;
  s.ram[WNDWDTH] = width;
  s.ram[WNDTOP] = top;
  s.ram[WNDBTM] = bottom;
}

/** The cursor at (ch, cv), BAS worked out for the window's left edge. */
function at(s: ScreenApi, ch: number, cv: number): void {
  s.ram[CH] = ch;
  s.ram[CV] = cv;
  const bas = textRow(cv) + s.ram[WNDLFT]!;
  s.ram[BASL] = bas & 0xff;
  s.ram[BASH] = bas >> 8;
}

const bas = (s: ScreenApi) => s.ram[BASL]! + 256 * s.ram[BASH]!;

/** The eight hi-res bytes of a cell. */
function cell(s: ScreenApi, row: number, col: number): number[] {
  return Array.from({ length: 8 }, (_, i) => s.ram[hiresRow(row) + col + 1024 * i]!);
}

/** The glyph of character c as drawn in normal video. */
function glyph(c: number, flip = 0): number[] {
  const g = ((c % 128) - 32) & 0xff;
  return Array.from({ length: 8 }, (_, i) => fontByte(g, i) ^ flip);
}

describe('making a screen', () => {
  it('keeps the state block, copies the first 48 KB of memory and makes the map last', () => {
    const state = new StateBlock();
    const mem = new Uint8Array(0x10000).fill(7);
    let seen: ScreenApi | undefined;
    let ramThen = 0;
    const s = createScreen(state, mem, (screen) => {
      seen = screen;
      ramThen = screen.ram.length;
      return fakeMap([])(screen);
    });
    expect(s.state).toBe(state);
    expect(seen).toBe(s);
    expect(ramThen).toBe(0xc000);
    expect(s.ram.length).toBe(0xc000);
    expect(s.ram[0xbfff]).toBe(7);
    mem[5] = 9;
    expect(s.ram[5]).toBe(7);
    expect(s.textMode).toBe(false);
    expect(s.animationSteps).toBe(0);
    expect(s.clears).toBe(0);
    expect(s.onDelay).toBeUndefined();
    expect(s.onMark).toBeUndefined();
  });

  it('gives zeros without a memory and a shorter ram for a shorter memory', () => {
    const a = createScreen(new StateBlock(), undefined, fakeMap([]));
    expect(a.ram.length).toBe(0xc000);
    expect(a.ram.every((b) => b === 0)).toBe(true);
    const b = createScreen(new StateBlock(), new Uint8Array(100), fakeMap([]));
    expect(b.ram.length).toBe(100);
  });

  it('is registered as the new screen', () => {
    expect(NEW_FOUNDATIONS.screen).toBe(createScreen);
  });
});

describe('peek, poke and hires', () => {
  it('reads and writes main memory, the state block and nothing between', () => {
    const { s } = make();
    s.poke(0x300, 300);
    expect(s.ram[0x300]).toBe(44);
    s.poke(0x301, -1);
    expect(s.peek(0x301)).toBe(255);
    s.poke(0xd010, 2.7);
    expect(s.state.peek(0xd010)).toBe(2);
    expect(s.peek(0xd010)).toBe(2);
    s.poke(0xc010, 5);
    expect(s.peek(0xc010)).toBe(0);
    s.poke(-1, 9); // 65,535: the state block's last byte
    expect(s.state.peek(0xffff)).toBe(9);
    expect(s.peek(0x10300)).toBe(44);
    expect(s.peek(0x300 + 0.9)).toBe(44);
  });

  it('gives hi-res page 1 as a view of ram', () => {
    const { s } = make();
    const h = s.hires();
    expect(h.length).toBe(8192);
    s.ram[0x2005] = 77;
    expect(h[5]).toBe(77);
  });
});

describe('drawChar', () => {
  it('draws the glyph in normal video and inverse', () => {
    const { s } = make();
    s.drawChar(3, 7, 0xc1);
    expect(cell(s, 3, 7)).toEqual(glyph(0xc1));
    s.ram[INVFLG] = 63;
    s.drawChar(9, 12, 0x41);
    expect(cell(s, 9, 12)).toEqual(glyph(0x41, 255));
  });

  it('throws for a code below 32 (modulo 128) and draws nothing', () => {
    const { s } = make();
    expect(() => s.drawChar(0, 0, 0x81)).toThrow();
    expect(() => s.drawChar(0, 0, 31)).toThrow();
    expect(cell(s, 0, 0).every((b) => b === 0)).toBe(true);
  });

  it('changes no zero page and not the text page', () => {
    const { s } = make();
    const before = s.ram.slice(0, 0x800);
    s.drawChar(1, 1, 0xc8);
    expect(s.ram.slice(0, 0x800)).toEqual(before);
  });
});

describe('outdo and cout', () => {
  it('prints on both pages and moves the cursor', () => {
    const { s } = make();
    at(s, 5, 2);
    s.print('AB');
    expect(cell(s, 2, 5)).toEqual(glyph(0xc1));
    expect(cell(s, 2, 6)).toEqual(glyph(0xc2));
    expect(s.ram[textRow(2) + 5]).toBe(0xc1);
    expect(s.ram[textRow(2) + 6]).toBe(0xc2);
    expect(s.ram[CH]).toBe(7);
    expect(s.ram[CV]).toBe(2);
  });

  it('ORs FLASH into printable characters only', () => {
    const { s } = make();
    s.ram[FLASH] = 0x40;
    s.outdo(0x41);
    expect(s.ram[textRow(0)]).toBe(0xc1);
    s.ram[FLASH] = 0x01;
    s.outdo(0x40); // 0xC0 | 1 = 0xC1
    expect(s.ram[textRow(0) + 1]).toBe(0xc1);
  });

  it('stores inverse characters as 0–63 (worked example 3)', () => {
    const { s } = make();
    s.inverse();
    at(s, 5, 2);
    s.print('A');
    expect(cell(s, 2, 5)).toEqual(glyph(0xc1, 255));
    expect(s.ram[textRow(2) + 5]).toBe(1);
    expect(s.ram[CH]).toBe(6);
    s.htab(6);
    expect(() => s.hideCursor()).toThrow();
  });

  it('stores a character below 128 on the text page only', () => {
    const { s } = make();
    s.cout(0x41);
    expect(s.ram[textRow(0)]).toBe(0x41);
    expect(s.ram[CH]).toBe(1);
    expect(cell(s, 0, 0).every((b) => b === 0)).toBe(true);
  });

  it('uses the window left edge on the text page only (worked example 2)', () => {
    const { s } = make();
    setWindow(s, 1, 39, 13, 23);
    s.home();
    expect(s.ram[CH]).toBe(0);
    expect(s.ram[CV]).toBe(13);
    expect(bas(s)).toBe(0x06a9);
    s.print('AB');
    expect(cell(s, 13, 0)).toEqual(glyph(0xc1));
    expect(cell(s, 13, 1)).toEqual(glyph(0xc2));
    expect(s.ram[0x06a9]).toBe(0xc1);
    expect(s.ram[0x06aa]).toBe(0xc2);
    s.clearWindow();
    expect(cell(s, 13, 0)).toEqual(glyph(0xc1));
    expect(cell(s, 13, 1).every((b) => b === 0)).toBe(true);
  });

  it('wraps and scrolls at the bottom of the whole screen (worked example 1)', () => {
    const { s } = make();
    // Something on row 1 to see the hi-res scroll move it, and row 23 to see it blanked.
    s.drawChar(1, 4, 0xc5);
    s.ram[textRow(1) + 4] = 0xc5;
    s.ram[textRow(0) + 4] = 0xc6;
    at(s, 39, 23);
    s.print('X');
    expect(cell(s, 22, 39)).toEqual(glyph(0xd8));
    expect(cell(s, 0, 4)).toEqual(glyph(0xc5));
    expect(cell(s, 23, 39)).toEqual(glyph(0xa0));
    expect(cell(s, 23, 0)).toEqual(glyph(0xa0));
    expect(s.ram[textRow(22) + 39]).toBe(0xd8);
    expect(s.ram[textRow(0) + 4]).toBe(0xc5);
    for (let c = 0; c < 40; c++) expect(s.ram[textRow(23) + c]).toBe(160);
    expect(s.ram[CH]).toBe(0);
    expect(s.ram[CV]).toBe(23);
    expect(bas(s)).toBe(0x07d0);
  });

  it('moves the hi-res cursor down on a carriage return and puts it back', () => {
    const { s } = make();
    setWindow(s, 0, 40, 0, 3);
    s.drawChar(1, 0, 0xc1);
    at(s, 5, 2);
    s.cr();
    // The hi-res window scrolled: row 1 to row 0, row 2 blanked with spaces.
    expect(cell(s, 0, 0)).toEqual(glyph(0xc1));
    expect(cell(s, 2, 0)).toEqual(glyph(0xa0));
    expect(s.ram[CH]).toBe(0);
    expect(s.ram[CV]).toBe(2);
  });

  it('blanks the scrolled hi-res row in inverse when the video is inverse', () => {
    const { s } = make();
    setWindow(s, 0, 2, 0, 1);
    s.ram[INVFLG] = 63;
    at(s, 0, 0);
    s.cr();
    expect(cell(s, 0, 0)).toEqual(glyph(0xa0, 255));
    expect(cell(s, 0, 1)).toEqual(glyph(0xa0, 255));
    expect(cell(s, 0, 2).every((b) => b === 0)).toBe(true);
  });

  it('does a line feed and a backspace on the text page', () => {
    const { s } = make();
    at(s, 7, 3);
    s.cout(138);
    expect(s.ram[CH]).toBe(7);
    expect(s.ram[CV]).toBe(4);
    expect(bas(s)).toBe(textRow(4));
    s.cout(136);
    expect(s.ram[CH]).toBe(6);
    at(s, 0, 4);
    s.cout(136);
    expect(s.ram[CH]).toBe(39);
    expect(s.ram[CV]).toBe(3);
    expect(bas(s)).toBe(textRow(3));
    at(s, 0, 0);
    s.cout(136);
    expect(s.ram[CH]).toBe(39);
    expect(s.ram[CV]).toBe(0);
    s.cout(0x85); // a control code that does nothing
    expect(s.ram[CH]).toBe(39);
  });

  it('fills row −1 ($0758) when the line feed scrolls with WNDBTM 0', () => {
    const { s } = make();
    setWindow(s, 0, 2, 0, 0);
    at(s, 0, 0);
    s.cout(138);
    expect(s.ram[0x0758]).toBe(160);
    expect(s.ram[0x0759]).toBe(160);
    expect(s.ram[CV]).toBe(0);
  });
});

describe('numbers', () => {
  it.each([
    [0, '0'],
    [-0, '0'],
    [7, '7'],
    [348, '348'],
    [-12, '-12'],
    [999999999, '999999999'],
    [-999999999, '-999999999'],
  ])('prints %d as %s', (x, text) => {
    const { s } = make();
    s.num(x);
    const got = Array.from(s.ram.subarray(textRow(0), textRow(0) + text.length), (b) => String.fromCharCode(b - 128));
    expect(got.join('')).toBe(text);
    expect(s.ram[CH]).toBe(text.length);
  });

  it.each([1000000000, -1000000000, 0.5, -0.25, 1 / 3, 0.001, 1e30, NaN, Infinity])('throws for %d, printing nothing', (x) => {
    const { s } = make();
    expect(() => s.num(x)).toThrow();
    expect(s.ram[CH]).toBe(0);
    expect(s.ram[textRow(0)]).toBe(0);
  });
});

describe('the BASIC statements', () => {
  it('comma goes to the next multiple of 16 or a new line (worked example 4)', () => {
    const { s } = make();
    at(s, 3, 1);
    s.comma();
    expect(s.ram[CH]).toBe(16);
    at(s, 20, 1);
    s.comma();
    expect(s.ram[CH]).toBe(32);
    at(s, 30, 1);
    s.comma();
    expect(s.ram[CH]).toBe(0);
    expect(s.ram[CV]).toBe(2);
    expect(s.ram[textRow(1) + 30]).toBe(0);
  });

  it('spc prints spaces, its count taken modulo 256', () => {
    const { s } = make();
    s.spc(3);
    expect(s.ram[CH]).toBe(3);
    expect(s.ram[textRow(0)]).toBe(160);
    s.spc(256);
    expect(s.ram[CH]).toBe(3);
  });

  it('tab prints spaces up to its column and never goes back', () => {
    const { s } = make();
    at(s, 2, 0);
    s.tab(6);
    expect(s.ram[CH]).toBe(5);
    at(s, 20, 0);
    s.tab(5);
    expect(s.ram[CH]).toBe(20);
  });

  it('htab sets the column, with carriage returns for 41 and up and for 0', () => {
    const { s } = make();
    at(s, 9, 2);
    s.htab(1.5);
    expect(s.ram[CH]).toBe(0);
    expect(s.ram[CV]).toBe(2);
    s.htab(41);
    expect(s.ram[CH]).toBe(0);
    expect(s.ram[CV]).toBe(3);
    s.htab(0);
    expect(s.ram[CH]).toBe(15);
    expect(s.ram[CV]).toBe(9);
  });

  it('vtab sets the row and BAS, keeps CH, ignores the window', () => {
    const { s } = make();
    setWindow(s, 1, 39, 13, 23);
    at(s, 4, 13);
    s.vtab(9);
    expect(s.ram[CV]).toBe(8);
    expect(bas(s)).toBe(0x0429);
    expect(s.ram[CH]).toBe(4);
  });

  it('vtab throws for 0 and 25 and changes nothing', () => {
    const { s } = make();
    at(s, 4, 6);
    expect(() => s.vtab(0)).toThrow();
    expect(() => s.vtab(25)).toThrow();
    expect(s.ram[CV]).toBe(6);
    expect(bas(s)).toBe(textRow(6));
  });

  it('inverse and normal set INVFLG and FLASH', () => {
    const { s } = make();
    s.ram[FLASH] = 0x40;
    s.inverse();
    expect(s.ram[INVFLG]).toBe(63);
    expect(s.ram[FLASH]).toBe(0);
    s.ram[FLASH] = 0x40;
    s.normal();
    expect(s.ram[INVFLG]).toBe(255);
    expect(s.ram[FLASH]).toBe(0);
  });

  it('home clears the text window only', () => {
    const { s } = make();
    setWindow(s, 2, 3, 1, 3);
    s.ram.fill(0x41, 0x400, 0x800);
    s.ram[0x2000 + 1] = 9;
    s.home();
    for (const r of [1, 2]) {
      expect(s.ram[textRow(r) + 1]).toBe(0x41);
      for (let c = 2; c < 5; c++) expect(s.ram[textRow(r) + c]).toBe(160);
      expect(s.ram[textRow(r) + 5]).toBe(0x41);
    }
    expect(s.ram[textRow(0) + 2]).toBe(0x41);
    expect(s.ram[textRow(3) + 2]).toBe(0x41);
    expect(s.ram[CH]).toBe(0);
    expect(s.ram[CV]).toBe(1);
    expect(bas(s)).toBe(textRow(1) + 2);
    expect(s.ram[0x2001]).toBe(9);
    expect(s.clears).toBe(0);
  });

  it('text sets the full window and row 23, keeping CH; CALL 3519 switches back', () => {
    const { s } = make();
    setWindow(s, 1, 39, 13, 20);
    at(s, 6, 14);
    s.inverse();
    s.text();
    expect(s.textMode).toBe(true);
    expect([s.ram[WNDLFT], s.ram[WNDWDTH], s.ram[WNDTOP], s.ram[WNDBTM]]).toEqual([0, 40, 0, 24]);
    expect(s.ram[CV]).toBe(23);
    expect(bas(s)).toBe(0x07d0);
    expect(s.ram[CH]).toBe(6);
    expect(s.ram[INVFLG]).toBe(63);
    s.call(3519);
    expect(s.textMode).toBe(false);
  });
});

describe('clears', () => {
  it('clears from a row to the window bottom, right to left down to WNDLFT', () => {
    const { s } = make();
    setWindow(s, 2, 5, 0, 4);
    s.ram.fill(0xff, 0x2000, 0x4000);
    s.clearRows(2);
    expect(s.clears).toBe(1);
    for (const r of [2, 3]) {
      for (let i = 0; i < 8; i++) {
        const base = hiresRow(r) + 1024 * i;
        expect(s.ram[base + 1]).toBe(0xff);
        for (let c = 2; c < 5; c++) expect(s.ram[base + c]).toBe(0);
        expect(s.ram[base + 5]).toBe(0xff);
      }
    }
    expect(cell(s, 1, 3)).toEqual(Array(8).fill(0xff));
    expect(cell(s, 4, 3)).toEqual(Array(8).fill(0xff));
  });

  it('clears the row given even below the window, and only column 255 with WNDWDTH 0', () => {
    const { s } = make();
    setWindow(s, 0, 0, 0, 2);
    s.ram.fill(0xff, 0x2000, 0x4000);
    s.clearRows(5);
    expect(s.ram[hiresRow(5) + 255]).toBe(0);
    expect(s.ram[hiresRow(5) + 254]).toBe(0xff);
    expect(s.ram[hiresRow(5)]).toBe(0xff);
    expect(s.ram[hiresRow(6) + 255]).toBe(0xff);
  });

  it('clearWindow and clearBottom (CALL 3528, 3549)', () => {
    const { s } = make();
    setWindow(s, 0, 40, 3, 24);
    s.ram.fill(0xff, 0x2000, 0x4000);
    s.call(3549);
    expect(cell(s, 19, 0)).toEqual(Array(8).fill(0xff));
    expect(cell(s, 20, 0)).toEqual(Array(8).fill(0));
    expect(cell(s, 23, 39)).toEqual(Array(8).fill(0));
    s.call(3528);
    expect(cell(s, 2, 0)).toEqual(Array(8).fill(0xff));
    expect(cell(s, 3, 0)).toEqual(Array(8).fill(0));
    s.clearWindow();
    s.clearBottom();
    expect(s.clears).toBe(4);
  });
});

describe('a box', () => {
  it('draws its pieces, odd columns one more, and leaves $0385 and $FCA7', () => {
    const { s } = make();
    s.boxAt(2, 1, 5, 4);
    expect([s.ram[902], s.ram[903], s.ram[904], s.ram[905]]).toEqual([2, 5, 1, 4]);
    // Corners all 224 (225 in an odd column), drawn last.
    expect(cell(s, 1, 2)).toEqual(glyph(224));
    expect(cell(s, 1, 5)).toEqual(glyph(225));
    expect(cell(s, 4, 2)).toEqual(glyph(224));
    expect(cell(s, 4, 5)).toEqual(glyph(225));
    // Sides: vertical pieces at rows 2 and 3.
    expect(cell(s, 2, 2)).toEqual(glyph(228));
    expect(cell(s, 3, 5)).toEqual(glyph(229));
    // Top and bottom: horizontal pieces at columns 3 and 4.
    expect(cell(s, 1, 3)).toEqual(glyph(227));
    expect(cell(s, 4, 4)).toEqual(glyph(226));
    expect(s.ram[901]).toBe(4);
    expect(s.state.peek(0xfca7)).toBe(5);
    // Nothing inside, nothing on the text page.
    expect(cell(s, 2, 3).every((b) => b === 0)).toBe(true);
    expect(s.ram.subarray(0x400, 0x800).every((b) => b === 0)).toBe(true);
    expect(s.ram[CH]).toBe(0);
  });

  it('draws one piece below the top and one beside the left for a flat box', () => {
    const { s } = make();
    s.boxAt(4, 6, 4, 6);
    // The side's piece at row 7, and the edge's at column 5 (odd, so 227).
    expect(cell(s, 7, 4)).toEqual(glyph(228));
    expect(cell(s, 6, 5)).toEqual(glyph(227));
    expect(cell(s, 6, 4)).toEqual(glyph(224));
    expect(s.ram[901]).toBe(8);
  });

  it('draws a side piece below the top even when the bottom is above it', () => {
    const { s } = make();
    s.boxAt(0, 3, 6, 2);
    expect(cell(s, 4, 0)).toEqual(glyph(228));
    expect(cell(s, 4, 6)).toEqual(glyph(228));
    expect(s.ram[901]).toBe(5);
  });

  it('box reads 902–905 as they are (CALL 3552)', () => {
    const { s } = make();
    s.ram[902] = 10;
    s.ram[903] = 12;
    s.ram[904] = 0;
    s.ram[905] = 2;
    s.call(3552);
    expect(cell(s, 0, 10)).toEqual(glyph(224));
    expect(cell(s, 1, 12)).toEqual(glyph(228));
    expect(cell(s, 2, 11)).toEqual(glyph(227));
    expect(s.state.peek(0xfca7)).toBe(12);
  });

  it('boxAt reduces its numbers to bytes', () => {
    const { s } = make();
    s.boxAt(258.7, -255, 260, 4);
    expect([s.ram[902], s.ram[903], s.ram[904], s.ram[905]]).toEqual([2, 4, 1, 4]);
  });
});

describe("DRAW.F's strings (CALL 3537)", () => {
  function withList(s: ScreenApi, at: number, bytes: number[]): void {
    for (let i = 0; i < bytes.length; i++) s.poke(at + i, bytes[i]!);
    s.ram[44] = at & 0xff;
    s.ram[45] = at >> 8;
  }

  it('skips to string n and prints its bytes raw through cout', () => {
    const { s } = make();
    withList(s, 0xe000, [0xc1, 0xff, 0xc2, 0xc3, 0xff, 0xc4, 0x8d, 0x45, 0xff, 0xc6, 0xff]);
    s.ram[0] = 2;
    s.ram[4] = 9;
    s.call(3537);
    expect(s.ram[4]).toBe(0);
    expect(s.ram[1]).toBe(2);
    expect(s.ram[0]).toBe(2);
    expect(s.ram[textRow(0)]).toBe(0xc4);
    expect(s.ram[textRow(1)]).toBe(0x45);
    expect(cell(s, 0, 0)).toEqual(glyph(0xc4));
    expect(cell(s, 1, 0).every((b) => b === 0)).toBe(true);
    expect(s.ram[CH]).toBe(1);
    expect(s.ram[CV]).toBe(1);
    expect(s.ram[44]! + 256 * s.ram[45]!).toBe(0xe008);
  });

  it('prints the first string with n = 0, from main memory too', () => {
    const { s } = make();
    withList(s, 0x5000, [0xd9, 0xff]);
    s.ram[0] = 0;
    s.ram[1] = 7;
    s.printString();
    expect(s.ram[textRow(0)]).toBe(0xd9);
    expect(s.ram[1]).toBe(0);
    expect(s.ram[44]! + 256 * s.ram[45]!).toBe(0x5001);
  });
});

describe('the cursor of typed lines', () => {
  it('shows the cursor block and draws back the character under it', () => {
    const { s } = make();
    at(s, 3, 2);
    s.ram[textRow(2) + 3] = 0xc1;
    s.showCursor();
    expect(cell(s, 2, 3)).toEqual(glyph(104));
    expect(s.underCursor()).toBe(0xc1);
    s.hideCursor();
    expect(cell(s, 2, 3)).toEqual(glyph(0xc1));
  });

  it('hideCursor throws for a control code under the cursor, drawing nothing', () => {
    const { s } = make();
    at(s, 3, 2);
    s.showCursor();
    s.ram[textRow(2) + 3] = 0x85;
    expect(() => s.hideCursor()).toThrow();
    expect(cell(s, 2, 3)).toEqual(glyph(104));
  });

  it('clearToEnd blanks the text row from the cursor to the window width', () => {
    const { s } = make();
    setWindow(s, 1, 6, 0, 24);
    at(s, 3, 2);
    s.ram.fill(0x41, textRow(2), textRow(2) + 40);
    s.clearToEnd();
    expect(s.ram[textRow(2) + 3]).toBe(0x41);
    for (let c = 4; c < 7; c++) expect(s.ram[textRow(2) + c]).toBe(160);
    expect(s.ram[textRow(2) + 7]).toBe(0x41);
    expect(s.ram[CH]).toBe(3);
  });
});

describe('CALL n', () => {
  it.each([
    [3456, 'redraw'],
    [3459, 'scrollDown'],
    [3462, 'scrollUp'],
    [3465, 'scrollRight'],
    [3468, 'scrollLeft'],
    [3492, 'cursor'],
    [3531, 'square'],
    [3534, 'centre'],
  ])('CALL %d goes to the map display\'s %s', (n, name) => {
    const { s, mapCalls } = make();
    s.call(n);
    expect(mapCalls).toEqual([name]);
  });

  it('CALL 3546 copies a third of the state block to the hi-res page', () => {
    const { s } = make();
    for (let i = 0; i < 0x3000; i++) s.state.bytes[i] = (i * 13 + (i >> 12)) & 0xff;
    for (const k of [0, 1, 2]) {
      s.ram[251] = k;
      s.call(3546);
      expect(s.ram.subarray(0x2000, 0x3000)).toEqual(s.state.bytes.subarray(k * 0x1000, k * 0x1000 + 0x1000));
    }
    expect(s.ram[0x3000]).toBe(0);
  });

  it('CALL 3546 throws for another main memory 251, changing nothing', () => {
    const { s } = make();
    s.state.bytes.fill(5, 0, 0x1000);
    s.ram[251] = 3;
    expect(() => s.call(3546)).toThrow();
    expect(s.ram[0x2000]).toBe(0);
  });

  it.each([3471, 3474, 3498, 3516, 3522, 3525, 3495, 3501, 3540, 3543, 17000, 17012, 0])('CALL %d throws', (n) => {
    const { s, mapCalls } = make();
    expect(() => s.call(n)).toThrow();
    expect(mapCalls).toEqual([]);
  });
});

describe('pauses and marks', () => {
  function recorder(s: ScreenApi): unknown[][] {
    const got: unknown[][] = [];
    s.onDelay = (...args: unknown[]) => { got.push(args); };
    return got;
  }

  it('reports the cycles of a delay, with one argument', () => {
    const { s } = make();
    const got = recorder(s);
    s.delay(2000);
    s.delay(0);
    s.delay(500, 'applesoft');
    s.delay(1000, 'compiled', 1560);
    s.delay(160, 'machine');
    s.delay(3360, 'machine');
    s.delay(40, 'machine');
    s.delay(100, 'machine');
    s.delay(7, undefined, undefined);
    expect(got).toEqual([[1354000], [0], [950000], [1560000], [806], [16926], [202], [504], [4739]]);
  });

  it('rounds a half toward +∞ (−0.5 to −0)', () => {
    const { s } = make();
    const got = recorder(s);
    s.delay(-0.5, 'compiled', 1);
    expect(Object.is(got[0]![0], -0)).toBe(true);
  });

  it('reports work with exactly two arguments, the label undefined when not given', () => {
    const { s } = make();
    const got = recorder(s);
    s.work(1234.5);
    s.work(99, 'alliance');
    expect(got).toEqual([[1234.5, undefined], [99, 'alliance']]);
    expect(got[0]!.length).toBe(2);
  });

  it('does nothing without onDelay, and calls onMark at a mark', () => {
    const { s } = make();
    expect(() => { s.delay(10); s.work(5); s.mark(1); }).not.toThrow();
    const marks: number[] = [];
    s.onMark = (pc) => { marks.push(pc); };
    s.mark(0x1234);
    expect(marks).toEqual([0x1234]);
  });
});
