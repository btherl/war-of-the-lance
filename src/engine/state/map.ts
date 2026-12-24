// The strategic map (see docs/state-layout.md, "Map").

import { COUNTRY_DATA, COUNTRY_INDEX, MAP, StateBlock, TU } from './block';

export const MAP_WIDTH = 70;
export const MAP_HEIGHT = 48;
export const NO_COUNTRY = 27;

export enum Terrain {
  Grassland = 0,
  Steppe = 1,
  Forest = 2,
  Mountain = 3,
  MountainPass = 4,
  Tunnel = 5,
  TunnelEntrance = 6,
  River = 7,
  Stream = 8,
  PortCity = 9,
  Coast = 10,
  Sea = 11,
  Maelstrom = 12,
  Glacier = 13,
  Tower = 14,
  DwarvenFort = 15,
  Fortress = 16,
  Bridge = 17,
  FortifiedCity = 18,
  Marsh = 19,
  Desert = 20,
}

/** Where the tile → terrain table (N.TER, or C.TER in battle mode) is loaded. */
export const TERRAIN_TABLE = TU + 94;

export const onMap = (x: number, y: number) => x >= 0 && x < MAP_WIDTH && y >= 0 && y < MAP_HEIGHT;

/** The map tile code at (x, y): low 7 bits of the map byte. */
export function tileAt(s: StateBlock, x: number, y: number): number {
  return s.peek(MAP + y * MAP_WIDTH + x) & 0x7f;
}

/** Bit 7 of the map byte (meaning still to decode). */
export function mapFlagAt(s: StateBlock, x: number, y: number): boolean {
  return (s.peek(MAP + y * MAP_WIDTH + x) & 0x80) !== 0;
}

/** Terrain at (x, y) via the tile table at TU+94 (movement.md, terrainAt). */
export function terrainAt(s: StateBlock, x: number, y: number): Terrain {
  return s.peek(TERRAIN_TABLE + tileAt(s, x, y));
}

/** Country at (x, y), or NO_COUNTRY (movement-steps.md, countryAt). */
export function countryAt(s: StateBlock, x: number, y: number): number {
  let p = COUNTRY_DATA + s.peek(COUNTRY_INDEX + x) + 255 * (x > 39 ? 1 : 0);
  let covered = 0;
  for (;;) {
    const b = s.peek(p++);
    const run = b >> 5;
    const code = b & 31;
    covered = 1 + covered + run + (code === 30 ? 15 : 0);
    if (code === 31) return NO_COUNTRY;
    if (y < covered) return code === 30 ? NO_COUNTRY : code;
  }
}

/** Chebyshev distance, as the original computes it (naval.md, Squares: the distance). */
export const distance = (x1: number, y1: number, x2: number, y2: number) =>
  Math.max(Math.abs(x1 - x2), Math.abs(y1 - y2));

/** Direction offsets 1–8 (N, NE, E, SE, S, SW, W, NW), as stored at TU+687. */
export function directionOffset(s: StateBlock, dir: number): [number, number] {
  const base = TU + 672 + 15 + dir;
  return [s.peek(base) - 1, s.peek(base + 8) - 1];
}
