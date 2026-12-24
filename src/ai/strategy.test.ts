// The strategies' squares make sense on the map.

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame } from '../test-support/original-game';
import { countryAt, Terrain, terrainAt } from '../engine/state/map';
import { emptyBoard } from './test-board';
import { STRATEGIES } from './strategy';

const have = !!loadOriginalDisks() && haveOriginalGame('whitestoneMoving');

describe.skipIf(!have)("the strategies' squares", () => {
  it('every muster square, and every square where units line up to be shipped, is beside water a fleet can use', () => {
    const { s, t } = emptyBoard();
    const water = (x: number, y: number) => x >= 0 && y >= 0 && x <= t.maxX && y <= t.maxY
      && [Terrain.River, Terrain.PortCity, Terrain.Coast, Terrain.Sea].includes(terrainAt(s, x, y));
    const beside = ([x, y]: [number, number]) => [-1, 0, 1].some((dy) => [-1, 0, 1].some((dx) => (dx || dy) && water(x + dx, y + dy)));
    const bad: string[] = [];
    for (const [name, st] of Object.entries(STRATEGIES)) {
      for (const f of [...(st.ferry ? [st.ferry] : []), ...(st.ferries ?? [])]) for (const q of f.muster ?? []) if (!beside(q)) bad.push(`${name} muster ${q}`);
      for (const [n, d] of Object.entries(st.deploy ?? {})) {
        for (const q of d?.ferried ?? []) {
          if (!beside(q)) bad.push(`${name} deploy ${n} ferried ${q}`);
          if (countryAt(s, q[0], q[1]) !== Number(n)) bad.push(`${name} deploy ${n} ferried ${q} (not its country)`);
        }
      }
    }
    expect(bad).toEqual([]);
  });
});
