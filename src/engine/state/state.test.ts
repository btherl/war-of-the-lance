// The state block's accessors (the map, the nations, the units) on a new game from the
// original disks, built through the foundations switch (foundations.ts). The start's own
// checks are in src/rewrite/start.original.test.ts.

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../../test-support/originals';
import { StateBlock } from './block';
import { countryAt, MAP_HEIGHT, MAP_WIDTH, Terrain, terrainAt } from './map';
import { NationStatus, nationStatus, NERAKA } from './nations';
import { DEFAULT_OPTIONS } from '../new-game-options';
import { newGame } from '../foundations';
import { readUnit, writeUnit } from './units';

const disks = loadOriginalDisks();
const fixedRnd = () => 0.5;

describe.skipIf(!disks)('new game state', () => {
  if (!disks) return; // (the body is still collected when skipped)
  const campaign = newGame(disks, { ...DEFAULT_OPTIONS, scenario: false }, fixedRnd);
  const scenario = newGame(disks, DEFAULT_OPTIONS, fixedRnd);

  it('decodes the terrain map', () => {
    const counts = new Map<number, number>();
    for (let y = 0; y < MAP_HEIGHT; y++) for (let x = 0; x < MAP_WIDTH; x++) {
      const t = terrainAt(campaign, x, y);
      counts.set(t, (counts.get(t) ?? 0) + 1);
    }
    expect(counts.get(Terrain.Sea)).toBe(1410);
    expect(counts.get(Terrain.FortifiedCity)).toBe(19);
    expect(counts.get(Terrain.PortCity)).toBe(7);
    expect(counts.get(Terrain.Maelstrom)).toBe(89);
  });

  it('decodes countries', () => {
    expect(countryAt(campaign, 40, 15)).toBe(NERAKA);
    expect(countryAt(campaign, 0, 0)).toBe(27);
  });

  it('starts the campaign with Neraka allied to Highlord', () => {
    expect(nationStatus(campaign, NERAKA)).toBe(NationStatus.AlliedHighlord);
  });

  it('round-trips every unit exactly', () => {
    for (const s of [campaign, scenario]) {
      const copy = new StateBlock(s.bytes);
      for (let u = 0; u < 255; u++) writeUnit(copy, u, readUnit(s, u));
      expect(copy.bytes).toEqual(s.bytes);
    }
  });
});
