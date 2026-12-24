#!/usr/bin/env node
// Exports the strategic map as data, for drawing maps outside the game (the game-internals
// site's map page): every square's map code (its tile), terrain and country, the terrain and
// nation names, and, for each river, stream and bridge tile, where its water meets the
// square's edges, read from the tile's graphics. No graphics are exported: only which edges a
// watercourse touches and where along each it enters, as fractions of the edge.
//
// Usage: node tools/map-export.mjs out.json [campaign|scenario|state.aws.yaml|NAME.D1]
//
// The tile drawn for map code c is the byte at $0D00 + c in WL.INIT (loaded at $0B00); the
// graphics of tile t are 32 bytes at the address in $0C80 (overlay N, loaded at $9700): four
// bytes for each of 8 lines, the first two the tile's top half's two screen bytes, the next
// two its bottom half's (map-display.ts, DRAW.F $1E3x). A square is 14 dots by 16 lines.

import fs from 'node:fs';
import { loadState, readStringTable, WL2_STRINGS } from './state.mjs';
import { MAP_W, MAP_H, NO_COUNTRY, tileAt, countryAt } from './map.mjs';

const [out, source = 'campaign'] = process.argv.slice(2);
if (!out) throw new Error('usage: node tools/map-export.mjs out.json [source]');

const state = loadState(source);
const ter = fs.readFileSync('local/disk3/N.TER.bin');
const words = readStringTable(state.buf.subarray(WL2_STRINGS - 0xd000, WL2_STRINGS - 0xd000 + 2405));
const nations = readStringTable(fs.readFileSync('local/disk1/NAT.DAT.bin'));
const init = fs.readFileSync('local/disk1/WL.INIT.bin');
const initAt = (a) => init[a - 0xb00];
const overlay = fs.readFileSync('local/disk3/N.bin');
const tileBase = initAt(0xc80) + 256 * initAt(0xc81) - 0x9700;

/** Tile t's dots: 16 rows of 14 (true = lit). */
function dots(t) {
  const g = tileBase + t * 32;
  const rows = [];
  for (let half = 0; half < 2; half++) {
    for (let line = 0; line < 8; line++) {
      const o = g + line * 4 + half * 2;
      const row = [];
      for (const b of [overlay[o], overlay[o + 1]]) for (let i = 0; i < 7; i++) row.push(((b >> i) & 1) === 1);
      rows.push(row);
    }
  }
  return rows;
}

/**
 * Where a tile's water meets each edge, from the two-dot band along the edge (hi-res colour
 * leaves every other dot dark): its runs of lit dots, single gaps bridged; runs lying only in
 * the last four dots at either end are a neighbouring edge's bank and are dropped; the longest
 * left is the water. `at`: its middle, `width`: its length, both as fractions of the edge (from
 * the top or left).
 */
function edges(t) {
  const d = dots(t), h = d.length, w = d[0].length;
  const water = (cells) => {
    const n = cells.length, runs = [];
    let start = -1, last = -2;
    cells.forEach((v, i) => {
      if (!v) return;
      if (i - last > 2) { if (start >= 0) runs.push([start, last]); start = i; }
      last = i;
    });
    if (start >= 0) runs.push([start, last]);
    const kept = runs.filter(([a, b]) => !(b < 4 || a > n - 5));
    if (!kept.length) return undefined;
    const [a, b] = kept.reduce((m, r) => (r[1] - r[0] > m[1] - m[0] ? r : m));
    const r2 = (v) => Math.round(v * 100) / 100;
    return { at: r2((a + b + 1) / 2 / n), width: r2((b - a + 1) / n) };
  };
  const either = (p, q) => p.map((v, i) => v || q[i]);
  const e = {
    n: water(either(d[0], d[1])), s: water(either(d[h - 1], d[h - 2])),
    w: water(d.map((r) => r[0] || r[1])), e: water(d.map((r) => r[w - 1] || r[w - 2])),
  };
  return Object.fromEntries(Object.entries(e).filter(([, v]) => v !== undefined));
}

const typeOf = (code) => ter[code];
const name = (type) => words[53 + type];
const codes = [], flags = [], country = [];
const used = new Set();
for (let y = 0; y < MAP_H; y++) {
  const row = [], crow = [];
  for (let x = 0; x < MAP_W; x++) {
    const byte = state.peek(0xedf8 + y * MAP_W + x);
    const code = tileAt(state, x, y);
    if (byte & 0x80) flags.push([x, y]);
    row.push(code);
    used.add(code);
    const c = countryAt(state, x, y);
    crow.push(c === NO_COUNTRY ? null : c);
  }
  codes.push(row);
  country.push(crow);
}

const terrain = {}, watercourses = {};
for (const code of [...used].sort((a, b) => a - b)) {
  terrain[code] = typeOf(code);
  const n = name(typeOf(code));
  const kind = n === 'RIVER' ? 'river' : n === 'STREAM' ? 'stream' : n === 'BRIDGE' ? 'bridge' : null;
  const tile = initAt(0xd00 + code);
  if (kind) watercourses[code] = { kind, tile, edges: edges(tile) };
}
const types = [...new Set(Object.values(terrain))].sort((a, b) => a - b);

const data = {
  about: 'War of the Lance (Apple II) strategic map, exported by WarOfTheLance tools/map-export.mjs from the '
    + `${source} game state. codes[y][x]: the square's map code (also its tile number); terrain: map code -> terrain type; `
    + 'terrainNames: type -> the game\'s name; country[y][x]: nation index or null; nations: the game\'s nation names; '
    + 'watercourses: for river, stream and bridge codes, where the water meets each edge (n, e, s, w): at = the middle, '
    + 'width = its extent, as fractions of the edge from the top or left; flags: squares whose map byte has bit 7 set (meaning not yet decoded).',
  width: MAP_W, height: MAP_H,
  codes, terrain,
  terrainNames: Object.fromEntries(types.map((t) => [t, name(t)])),
  country, nations: nations.slice(0, 27),
  watercourses, flags,
};
fs.writeFileSync(out, JSON.stringify(data, null, 0).replace(/\],\[/g, '],\n[') + '\n');
console.log(`wrote ${out}: ${used.size} map codes, ${Object.keys(watercourses).length} watercourse tiles, ${flags.length} flagged squares`);
