import { describe, expect, it } from 'vitest';
import { renderHires } from './hires';

// The top row's first byte is at $2000: pixel x of it is bit x.
function row(byte: number | number[], mode?: Parameters<typeof renderHires>[2]): number[][] {
  const hires = new Uint8Array(0x2000);
  hires.set([byte].flat());
  const out = new Uint8ClampedArray(280 * 192 * 4);
  renderHires(hires, out, mode);
  return Array.from({ length: 14 }, (_, x) => [out[x * 4]!, out[x * 4 + 1]!, out[x * 4 + 2]!]);
}

const BLACK = [0, 0, 0];
const VIOLET = [255, 68, 253];
const WHITE = [255, 255, 255];
const GREEN = [20, 245, 60];

describe('renderHires', () => {
  it('shows every other pixel lit as solid colour, as a colour monitor does', () => {
    expect(row(0x55).slice(0, 7)).toEqual(Array(7).fill(VIOLET));
  });

  it('keeps the sharp pixels internally', () => {
    expect(row(0x55, 'sharp').slice(0, 3)).toEqual([VIOLET, BLACK, VIOLET]);
  });

  it('gives a gap the colour of the lit pixel on its right, between white runs too', () => {
    expect(row(0x1b).slice(0, 5)).toEqual([WHITE, WHITE, GREEN, WHITE, WHITE]);
  });

  it("takes a gap's palette from its own byte", () => {
    expect(row([0x20, 0x81]).slice(5, 8)).toEqual([GREEN, GREEN, [255, 106, 60]]);
  });

  it('leaves two dark pixels in a row black', () => {
    expect(row(0x09).slice(0, 4)).toEqual([VIOLET, BLACK, BLACK, GREEN]);
  });

  it('shows the real pixels in monochrome', () => {
    expect(row(0x55, 'mono').slice(0, 3)).toEqual([WHITE, BLACK, WHITE]);
  });
});
