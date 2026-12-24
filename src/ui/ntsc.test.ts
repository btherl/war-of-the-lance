import { describe, expect, it } from 'vitest';
import { NTSC_HEIGHT, NTSC_WIDTH, type NtscMode, renderNtsc } from './ntsc';

/** The top line's bytes repeating `bytes`; the RGB of row `row`, dots `from` to `to`. */
function dots(bytes: number | number[], mode: NtscMode, from: number, to: number, row = 0): number[][] {
  const hires = new Uint8Array(0x2000);
  const pattern = [bytes].flat();
  for (let b = 0; b < 40; b++) hires[b] = pattern[b % pattern.length]!;
  const out = new Uint8ClampedArray(NTSC_WIDTH * NTSC_HEIGHT * 4);
  renderNtsc(hires, out, mode);
  return Array.from({ length: to - from }, (_, i) => {
    const o = (row * NTSC_WIDTH + from + i) * 4;
    return [out[o]!, out[o + 1]!, out[o + 2]!];
  });
}

describe('renderNtsc', () => {
  it('a monochrome monitor shows each dot sharp, in its colour', () => {
    expect(dots(0x01, 'amber', 0, 4)).toEqual([[254, 127, 0], [254, 127, 0], [0, 0, 0], [0, 0, 0]]);
    expect(dots(0x01, 'green', 0, 2, 1)).toEqual([[0, 191, 0], [0, 191, 0]]);
  });

  it('a monochrome monitor stays monochrome after a colour mode has been drawn', () => {
    dots([0x55, 0x2a], 'monitor', 0, 1);
    expect(dots([0x55, 0x2a], 'white', 0, 4)).toEqual([[254, 254, 254], [254, 254, 254], [0, 0, 0], [0, 0, 0]]);
  });

  it('every other pixel lit is one solid colour on a monitor, varying only at the ends', () => {
    const line = dots([0x55, 0x2a], 'monitor', 20, 540);
    expect(new Set(line.map(String)).size).toBeLessThanOrEqual(4); // the four phases of the subcarrier
    expect(line[0]![0]! + line[0]![2]!).toBeGreaterThan(2 * line[0]![1]!); // violet: red and blue over green
  });

  it('a run of lit pixels is white, and nothing lit is black', () => {
    expect(dots(0x7f, 'tv', 20, 24)).toEqual(Array(4).fill([255, 255, 255]));
    expect(dots(0x00, 'monitor', 0, 560).every((c) => c.every((v) => v === 0))).toBe(true);
  });

  it("the TV's row under a line is half that line blended with the next", () => {
    expect(dots(0x7f, 'tv', 20, 21, 1)).toEqual([[127, 127, 127]]);
    expect(dots(0x7f, 'monitor', 20, 21, 1)).toEqual([[255, 255, 255]]);
  });
});
