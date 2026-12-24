#!/usr/bin/env node
// Decodes the strategic map from a game state: terrain per square and country per square.
//
// Usage: node tools/map.mjs [campaign|scenario|state.aws.yaml|NAME.D1] [--terrain|--country|--list x,y]
//
// Terrain: tile = WL.MAP byte at $EDF8 + y*70 + x (low 7 bits; bit 7 is a flag), and
//   terrain type = N.TER[tile], N.TER being the 128-byte table loaded at TU+94 ($DBC9).
//   Names are WL2 words 53 + type. (DRAW.F $1235/$1263, module D L5274.)
// Country: run-length encoded per column (module D L6412). Column x starts at
//   $E23B + peek($E42F + x) + 255 * (x > 39). Each byte: run = b >> 5, code = b & 31.
//   The run covers (run + 1) rows, or (run + 16) rows when code is 30. Codes 30 and 31 mean
//   "no country" (27); 31 also ends the column.

import fs from 'node:fs';
import { loadState, readStringTable, WL2_STRINGS, TU } from './state.mjs';

export const MAP_W = 70;
export const MAP_H = 48;
const MAP_BASE = 0xedf8;
const COUNTRY_DATA = 0xe23b;
const COUNTRY_INDEX = 0xe42f;
export const NO_COUNTRY = 27;

export function tileAt(state, x, y) {
  return state.peek(MAP_BASE + y * MAP_W + x) & 0x7f;
}

export function terrainAt(state, x, y, ter) {
  return ter[tileAt(state, x, y)];
}

// Mirrors module D, L6412.
export function countryAt(state, x, y) {
  let p = COUNTRY_DATA + state.peek(COUNTRY_INDEX + x) + 255 * (x > 39 ? 1 : 0);
  let covered = 0;
  for (;;) {
    const b = state.peek(p++);
    const run = b >> 5;
    let code = b & 31;
    covered = 1 + covered + run + 15 * (code === 30 ? 1 : 0);
    if (code === 31) return NO_COUNTRY;
    if (y < covered) return code === 30 ? NO_COUNTRY : code;
  }
}

if (process.argv[1]?.endsWith('map.mjs')) {
  const args = process.argv.slice(2);
  const source = args.find((a) => !a.startsWith('--')) ?? 'campaign';
  const state = loadState(source);
  // N.TER is normally loaded over TU+94 by the loader; use the disk copy.
  const ter = fs.readFileSync('local/disk3/N.TER.bin');
  const words = readStringTable(state.buf.subarray(WL2_STRINGS - 0xd000, WL2_STRINGS - 0xd000 + 2405));
  const nations = readStringTable(fs.readFileSync('local/disk1/NAT.DAT.bin'));
  const terrainName = (t) => words[53 + t] ?? `?${t}`;

  if (args.includes('--list')) {
    const [x, y] = args[args.indexOf('--list') + 1].split(',').map(Number);
    const t = terrainAt(state, x, y, ter);
    console.log(`(${x},${y}) tile ${tileAt(state, x, y)} terrain ${t} ${terrainName(t)} country ${nations[countryAt(state, x, y)]}`);
  } else if (args.includes('--country')) {
    const sym = '0123456789ABCDEFGHIJKLMNOPQRSTUV';
    for (let y = 0; y < MAP_H; y++) {
      let row = '';
      for (let x = 0; x < MAP_W; x++) { const c = countryAt(state, x, y); row += c === NO_COUNTRY ? '.' : sym[c]; }
      console.log(row);
    }
    console.log(nations.slice(0, 27).map((n, i) => `${sym[i]}=${n}`).join(' '));
  } else {
    const sym = '.,fMp=tRsPc~@*gTDFbCm#XYZ';
    const used = new Map();
    for (let y = 0; y < MAP_H; y++) {
      let row = '';
      for (let x = 0; x < MAP_W; x++) {
        const t = terrainAt(state, x, y, ter);
        used.set(t, (used.get(t) ?? 0) + 1);
        row += sym[t] ?? '?';
      }
      console.log(row);
    }
    console.log([...used].sort((a, b) => a[0] - b[0]).map(([t, n]) => `${sym[t] ?? '?'}=${terrainName(t)}(${t}):${n}`).join(' '));
  }
}
