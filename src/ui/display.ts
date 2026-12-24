// The screen as the video option shows it: AppleWin's NTSC modes (ntsc.ts), or its RGB card
// (hires.ts, each pixel drawn 2 × 2), into 560 × 384 RGBA.

import { renderHires } from './hires';
import { NTSC_HEIGHT, NTSC_WIDTH, renderNtsc } from './ntsc';

export type VideoMode = 'tv' | 'monitor' | 'rgb' | 'amber' | 'green' | 'white';

export const SCREEN_WIDTH = NTSC_WIDTH;
export const SCREEN_HEIGHT = NTSC_HEIGHT;

const pixels = new Uint8ClampedArray(280 * 192 * 4);

export function renderScreen(hires: Uint8Array, out: Uint8ClampedArray, mode: VideoMode): void {
  if (mode !== 'rgb') return renderNtsc(hires, out, mode);
  renderHires(hires, pixels);
  for (let y = 0; y < SCREEN_HEIGHT; y++) {
    for (let x = 0; x < SCREEN_WIDTH; x++) {
      const i = ((y >> 1) * 280 + (x >> 1)) * 4, o = (y * SCREEN_WIDTH + x) * 4;
      out[o] = pixels[i]!;
      out[o + 1] = pixels[i + 1]!;
      out[o + 2] = pixels[i + 2]!;
      out[o + 3] = 255;
    }
  }
}
