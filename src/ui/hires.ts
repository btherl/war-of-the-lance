// Draws hi-res page 1 ($2000–$3FFF) as AppleWin's RGB mode shows it (the Video option's
// Color (RGB); the TV and the monitors are ntsc.ts), into 280 × 192 RGBA pixels: a lit pixel
// next to another lit pixel is white; a lone one is violet or green (blue or orange when its
// byte's bit 7 is set), by whether its column is even. Colour spreads across a pixel, so a dark
// pixel between two lit ones shows their column's colour (in its own byte's palette): every
// other pixel lit (water, fields of colour) is solid. This matches AppleWin's RGB mode pixel for
// pixel, and its Composite Idealized mode but for that mode's half-pixel shift of the bytes with
// bit 7 set. 'sharp' leaves those gaps black (the pixels as they are in memory, for looking
// closely); 'mono' is a monochrome monitor.

export type HiresMode = 'monitor' | 'sharp' | 'mono';

const BLACK = [0, 0, 0];
const WHITE = [255, 255, 255];
const COLOURS = [
  [[255, 68, 253], [20, 245, 60]], // violet, green
  [[20, 207, 253], [255, 106, 60]], // blue, orange
];

export function renderHires(hires: Uint8Array, out: Uint8ClampedArray, mode: HiresMode = 'monitor'): void {
  const on = new Uint8Array(282); // pixel x is at x + 1, with a dark pixel either side
  const pal = new Uint8Array(282);
  const mono = mode === 'mono';
  for (let y = 0; y < 192; y++) {
    const base = (y & 7) * 0x400 + ((y >> 3) & 7) * 0x80 + (y >> 6) * 0x28;
    for (let b = 0; b < 40; b++) {
      const v = hires[base + b]!;
      for (let i = 0; i < 7; i++) {
        on[1 + b * 7 + i] = (v >> i) & 1;
        pal[1 + b * 7 + i] = v >> 7;
      }
    }
    for (let x = 0; x < 280; x++) {
      const p = x + 1;
      let c = BLACK;
      if (on[p]) c = mono || on[p - 1] || on[p + 1] ? WHITE : COLOURS[pal[p]!]![x & 1]!;
      else if (mode === 'monitor' && on[p - 1] && on[p + 1]) c = COLOURS[pal[p]!]![(x + 1) & 1]!;
      const o = (y * 280 + x) * 4;
      out[o] = c[0]!;
      out[o + 1] = c[1]!;
      out[o + 2] = c[2]!;
      out[o + 3] = 255;
    }
  }
}
