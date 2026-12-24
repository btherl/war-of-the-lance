// Applesoft's RND falls into short cycles; the original always plays on one of 37,758
// numbers (docs/rnd.md). The remake starts its games on that cycle.

import { describe, expect, it } from 'vitest';
import { ApplesoftRnd, ORIGINAL_CYCLE_LENGTH, ORIGINAL_CYCLE_SEED, seedOnOriginalCycle } from './rnd';
import { haveOriginalGame, originalGame, SAVES, type SaveName } from '../../test-support/original-game';
import type { Packed } from './float';

const key = (p: Packed) => p.join(',');

describe("the original's RND cycle", () => {
  it(`is ${ORIGINAL_CYCLE_LENGTH} numbers long`, () => {
    const r = new ApplesoftRnd(ORIGINAL_CYCLE_SEED);
    const start = key(ORIGINAL_CYCLE_SEED);
    let n = 0;
    do { r.next(); n++; } while (key(r.state) !== start && n <= ORIGINAL_CYCLE_LENGTH);
    expect(n).toBe(ORIGINAL_CYCLE_LENGTH);
  });

  it('seedOnOriginalCycle walks along it', () => {
    const r = new ApplesoftRnd(ORIGINAL_CYCLE_SEED);
    for (let i = 0; i < 1234; i++) r.next();
    expect(seedOnOriginalCycle(1234)).toEqual(r.state);
    expect(seedOnOriginalCycle(ORIGINAL_CYCLE_LENGTH + 5)).toEqual(seedOnOriginalCycle(5));
  });

  describe.skipIf(!haveOriginalGame('opening'))("every one of the save states is on it", () => {
    for (const save of Object.keys(SAVES) as SaveName[]) {
      it(save, () => {
        if (!haveOriginalGame(save)) return;
        const r = new ApplesoftRnd(originalGame(save).seed());
        const target = key(ORIGINAL_CYCLE_SEED);
        let n = 0;
        while (key(r.state) !== target && n < ORIGINAL_CYCLE_LENGTH + 5000) { r.next(); n++; }
        expect(key(r.state), `${save}: not on the cycle after ${n} draws`).toBe(target);
      }, 300_000);
    }
  });
});
