// The screen font made from ROPE.CHR: a TrueType file whose checksums hold and whose glyphs,
// read back, are the character set's pixels (a made-up character set: no originals needed).

import { describe, expect, it } from 'vitest';
import { screenFont } from './screen-font';

function tables(font: Uint8Array): Map<string, Uint8Array> {
  const v = new DataView(font.buffer, font.byteOffset);
  const out = new Map<string, Uint8Array>();
  for (let i = 0; i < v.getUint16(4); i++) {
    const r = 12 + i * 16;
    const tag = String.fromCharCode(...font.subarray(r, r + 4));
    out.set(tag, font.subarray(v.getUint32(r + 8), v.getUint32(r + 8) + v.getUint32(r + 12)));
  }
  return out;
}

function sum(b: Uint8Array): number {
  let s = 0;
  for (let i = 0; i < b.length; i += 4) s = (s + ((b[i]! << 24) | ((b[i + 1] ?? 0) << 16) | ((b[i + 2] ?? 0) << 8) | (b[i + 3] ?? 0))) >>> 0;
  return s;
}

/** Glyph g's pixels, rows of 7 bits (bit 0 leftmost), from its rectangles. */
function pixels(t: Map<string, Uint8Array>, g: number): number[] {
  const loca = new DataView(t.get('loca')!.buffer, t.get('loca')!.byteOffset);
  const glyf = t.get('glyf')!;
  const start = loca.getUint32(g * 4), end = loca.getUint32(g * 4 + 4);
  const rows = new Array<number>(8).fill(0);
  if (start === end) return rows;
  const v = new DataView(glyf.buffer, glyf.byteOffset + start);
  const contours = v.getInt16(0);
  const n = contours * 4, flags = 10 + contours * 2 + 2;
  let x = 0, y = 0;
  const xs: number[] = [], ys: number[] = [];
  for (let i = 0; i < n; i++) xs.push(x += v.getInt16(flags + n + i * 2));
  for (let i = 0; i < n; i++) ys.push(y += v.getInt16(flags + n + n * 2 + i * 2));
  for (let c = 0; c < contours; c++) {
    const [x0, x1, y0] = [xs[c * 4]! / 128, xs[c * 4 + 2]! / 128, ys[c * 4]! / 128];
    for (let px = x0; px < x1; px++) rows[7 - y0]! |= 1 << px;
  }
  return rows;
}

describe('screenFont', () => {
  let seed = 7;
  const chr = Uint8Array.from({ length: 768 }, () => (seed = (seed * 1103515245 + 12345) >>> 0) >>> 24);
  const font = screenFont(chr);
  const t = tables(font);

  it('has valid checksums', () => {
    const v = new DataView(font.buffer, font.byteOffset);
    for (let i = 0; i < t.size; i++) {
      const r = 12 + i * 16, tag = String.fromCharCode(...font.subarray(r, r + 4));
      const data = Uint8Array.from(t.get(tag)!);
      if (tag === 'head') data.fill(0, 8, 12);
      expect(v.getUint32(r + 4), tag).toBe(sum(data));
    }
    expect(sum(font)).toBe(0xb1b0afba);
  });

  it('draws each character $20–$7E as its pixels', () => {
    for (let c = 0; c < 95; c++) expect(pixels(t, c + 1), `$${(c + 0x20).toString(16)}`).toEqual([...chr.subarray(c * 8, c * 8 + 8)].map((b) => b & 0x7f));
  });
});
