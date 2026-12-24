/*
 * The hi-res screen as AppleWin's NTSC video modes show it: Color TV, Color (Composite Monitor)
 * and the monochrome monitors. A port of AppleWin's source/NTSC.cpp (the colour tables, the
 * filters, the hi-res line and the scan-line doubling), at github.com/AppleWin/AppleWin.
 *
 * AppleWin : An Apple //e emulator for Windows
 *
 * Copyright (C) 2010-2011, William S Simms
 * Copyright (C) 2014-2016, Michael Pohoreski, Tom Charlesworth
 *
 * This file, like the rest of the War of the Lance remake, is free software: you can
 * redistribute it and/or modify it under the terms of the GNU General Public License as
 * published by the Free Software Foundation; either version 2 of the License, or (at your
 * option) any later version.
 *
 * It is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even
 * the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the GNU
 * General Public License for more details: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
 */

// How it works. The Apple's hi-res byte puts out 7 pixels as 14 dots of the 14.318 MHz clock
// (bit 7 set: half a pixel later, the first dot repeating the last of the byte before), four
// dots to a cycle of the colour subcarrier. A monitor or TV decodes that signal: for each dot,
// AppleWin looks up the colour of the last 12 dots, at the dot's phase of the subcarrier, in a
// table built by running filters over them (`buildTables`). A line of 280 pixels is 560 dots,
// and each Apple line is drawn twice (384 rows): the TV's second row is the blend of its line
// and the next.

/** The video modes drawn here (AppleWin's names). */
export type NtscMode = 'tv' | 'monitor' | 'amber' | 'green' | 'white';

export const NTSC_WIDTH = 560;
export const NTSC_HEIGHT = 384;

// C's float arithmetic, where AppleWin's constants and its angles are floats.
const f = Math.fround;
const PI = f(3.1415926535898);
const RAD_45 = f(PI * f(0.25));
const RAD_90 = f(PI * f(0.5));
const CYCLESTART = f(f(PI * 45) / f(180));

const CHROMA_GAIN = f(7.438011255), CHROMA_0 = f(-0.7318893645), CHROMA_1 = f(1.2336442711);
const LUMA_GAIN = f(13.7133157), LUMA_0 = f(-0.3961075449), LUMA_1 = f(1.1044202472);
const SIGNAL_GAIN = f(7.614490548), SIGNAL_0 = f(-0.2718798058), SIGNAL_1 = f(0.7465656072);

const I_TO_R = f(0.956), I_TO_G = f(-0.272), I_TO_B = f(-1.105);
const Q_TO_R = f(0.621), Q_TO_G = f(-0.647), Q_TO_B = f(1.702);

/** A two-pole filter whose state carries on from one call to the next (C's statics). */
function filter(gain: number, a0: number, a1: number, inverted: boolean): (z: number) => number {
  const x = [0, 0, 0], y = [0, 0, 0];
  return (z) => {
    x[0] = x[1]!; x[1] = x[2]!; x[2] = z / gain;
    y[0] = y[1]!; y[1] = y[2]!;
    y[2] = (inverted ? -x[0] + x[2] : x[0] + x[2] + 2 * x[1]) + a0 * y[0] + a1 * y[1];
    return y[2];
  };
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
/** (uint8_t)(clampZeroOne((float)v) * 255) */
const byte = (v: number) => Math.trunc(f(clamp01(f(v)) * 255));

interface Tables {
  /** [phase][last 12 dots] → RGB, 3 bytes each. */
  monitor: Uint8Array[];
  tv: Uint8Array[];
}

let tables: Tables | undefined;

/**
 * initChromaPhaseTables, run twice, its filters' state running on from the first run into the
 * second: AppleWin initialises its video twice as it starts, and the second run's tables are
 * the ones its screenshots match (the first run's Color TV is a level or two out in places).
 */
function buildTables(): Tables {
  const filterSignal = filter(SIGNAL_GAIN, SIGNAL_0, SIGNAL_1, false);
  const filterChroma = filter(CHROMA_GAIN, CHROMA_0, CHROMA_1, true);
  const filterLuma0 = filter(LUMA_GAIN, LUMA_0, LUMA_1, false);
  const filterLuma1 = filter(LUMA_GAIN, LUMA_0, LUMA_1, false);
  const grey1 = byte(f(0x83) / f(0xff)), grey2 = byte(f(0x78) / f(0xff));
  let monitor: Uint8Array[] = [], tv: Uint8Array[] = [];
  for (let run = 0; run < 2; run++) {
    monitor = [];
    tv = [];
    for (let phase = 0; phase < 4; phase++) {
      const mon = new Uint8Array(4096 * 3), t = new Uint8Array(4096 * 3);
      monitor.push(mon);
      tv.push(t);
      let phi = f(f(phase * RAD_90) + CYCLESTART);
      for (let s = 0; s < 4096; s++) {
        let bits = s;
        let y0 = 0, y1 = 0, i = 0, q = 0;
        for (let n = 0; n < 12; n++) {
          const z = bits & 0x800 ? 1 : 0;
          bits <<= 1;
          for (let k = 0; k < 2; k++) {
            const zz = filterSignal(z);
            let c = filterChroma(zz);
            y0 = filterLuma0(zz);
            y1 = filterLuma1(zz - c);
            c = c * 2;
            i = i + (c * Math.cos(phi) - i) / 8;
            q = q + (c * Math.sin(phi) - q) / 8;
            phi += RAD_45;
          }
        }
        const colour = s & 15; // the last four dots
        const put = (out: Uint8Array, y: number, grey: boolean) => {
          let r = byte(y + I_TO_R * i + Q_TO_R * q);
          let g = byte(y + I_TO_G * i + Q_TO_G * q);
          let b = byte(y + I_TO_B * i + Q_TO_B * q);
          if (colour === 15) r = g = b = 255; // white without ringing
          else if (colour === 0) r = g = b = 0; // black without ghosting
          else if (grey && colour === 5) r = g = b = grey1; // the greys without chroma
          else if (grey && colour === 10) r = g = b = grey2;
          out[s * 3] = r;
          out[s * 3 + 1] = g;
          out[s * 3 + 2] = b;
        };
        put(mon, y0, true);
        put(t, y1, false);
      }
    }
  }
  return { monitor, tv };
}

/** A monochrome monitor's colour (AppleWin's, each channel scaled by 255 / 256). */
const MONO: Record<'amber' | 'green' | 'white', [number, number, number]> = {
  amber: [0xff, 0x80, 0x00],
  green: [0x00, 0xc0, 0x00],
  white: [0xff, 0xff, 0xff],
};

/**
 * Draws hi-res page 1 (`hires`, $2000–$3FFF) into `out`, 560 × 384 RGBA, as AppleWin's `mode`
 * shows it with full scan lines (Video Style 0).
 */
export function renderNtsc(hires: Uint8Array, out: Uint8ClampedArray, mode: NtscMode): void {
  const colour = mode === 'tv' || mode === 'monitor';
  if (colour) tables ??= buildTables();
  const table = mode === 'tv' ? tables!.tv : mode === 'monitor' ? tables!.monitor : undefined;
  const mono = colour ? undefined : MONO[mode].map((c) => (255 * c) >> 8);
  // TV and monitor draw 2 dots early (their table's colour lags the signal).
  const shift = colour ? 2 : 0;
  const line = new Uint8Array(NTSC_WIDTH * 3);
  const prev = new Uint8Array(NTSC_WIDTH * 3);
  for (let y = 0; y < 192; y++) {
    const base = (y & 7) * 0x400 + ((y >> 3) & 7) * 0x80 + (y >> 6) * 0x28;
    line.fill(0);
    let phase = 0, window = 0, last = 0, x = -shift;
    const dot = (d: number) => {
      window = ((window << 1) | d) & 0xfff;
      if (x >= 0 && x < NTSC_WIDTH) {
        const o = x * 3;
        if (table) {
          const t = table[phase]!, k = window * 3;
          line[o] = t[k]!;
          line[o + 1] = t[k + 1]!;
          line[o + 2] = t[k + 2]!;
        } else if (d) {
          line[o] = mono![0]!;
          line[o + 1] = mono![1]!;
          line[o + 2] = mono![2]!;
        }
      }
      phase = (phase + 1) & 3;
      x++;
    };
    for (let b = 0; b < 40; b++) {
      const m = hires[base + b]!;
      let bits = 0;
      for (let i = 0; i < 7; i++) if (m & (1 << i)) bits |= 3 << (i * 2);
      if (m & 0x80) bits = (bits << 1) | last;
      for (let i = 0; i < 14; i++) {
        dot(bits & 1);
        if (i < 13) bits >>= 1;
      }
      last = b === 39 ? 0 : bits & 1;
    }
    dot(last); // the last 14M dot, then its ringing one
    dot(0);
    const row = (r: number, src: Uint8Array, half: boolean, blendWith?: Uint8Array) => {
      if (r < 0 || r >= NTSC_HEIGHT) return;
      let o = r * NTSC_WIDTH * 4;
      for (let i = 0; i < NTSC_WIDTH * 3; i += 3, o += 4) {
        for (let c = 0; c < 3; c++) {
          const v = src[i + c]!;
          out[o + c] = blendWith ? ((v & 0xfe) >> 1) + ((blendWith[i + c]! & 0xfe) >> 1) : half ? (v & 0xfe) >> 1 : v;
        }
        out[o + 3] = 255;
      }
    };
    row(2 * y, line, false);
    if (mode === 'tv') {
      // The row between this line and the one above: half of each.
      if (y > 0) row(2 * y - 1, line, false, prev);
      if (y === 191) row(2 * y + 1, line, true);
    } else row(2 * y + 1, line, false);
    prev.set(line);
  }
}
