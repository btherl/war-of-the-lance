// The start of a game against the original disks: the new game's starting forces (from the
// disks' data files) and the computer Highlord's strategy as module U chooses it (the lists in
// the new-scenario save states), built through the foundations switch (foundations.ts).

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { RX, type StateBlock } from '../engine/state/block';
import { DEFAULT_OPTIONS } from '../engine/new-game-options';
import { NERAKA } from '../engine/state/nations';
import { unitsInPlay, UnitType } from '../engine/state/units';
import { newGame } from '../engine/foundations';

const disks = loadOriginalDisks();
const fixedRnd = () => 0.5;

describe.skipIf(!disks)('the start of a game', () => {
  if (!disks) return; // (the body is still collected when skipped)
  const campaign = newGame(disks, { ...DEFAULT_OPTIONS, scenario: false }, fixedRnd);
  const scenario = newGame(disks, DEFAULT_OPTIONS, fixedRnd);

  it('has the campaign starting forces: Neraka only', () => {
    const units = unitsInPlay(campaign);
    expect(units).toHaveLength(28);
    const infantry = units.filter((u) => u.unit.nation === NERAKA && u.unit.type === UnitType.Infantry);
    expect(infantry).toHaveLength(8);
    for (const u of infantry) expect(u.unit).toMatchObject({ troops: 200, quality: 3 });
    // Two green dragons (the manual's appendix says one).
    expect(units.filter((u) => u.unit.type === UnitType.Dragon && u.unit.race === 5)).toHaveLength(2);
  });

  it('has the scenario starting forces', () => {
    expect(unitsInPlay(scenario)).toHaveLength(88);
  });

  it("picks the computer's strategy as module U does (lists at RX, number at RX+50)", () => {
    // RND × 100 = 50 is not > 50: strategy 0 in the scenario, 1 in the campaign.
    const rx = (st: StateBlock) => Array.from({ length: 51 }, (_, i) => st.peek(RX + i));
    // Strategy 0's lists, as in the new-scenario save states.
    expect(rx(scenario).slice(0, 26)).toEqual([7, 6, 0, 11, 8, 17, 22, 9, 10, 20, 21, 15, 24, 5, 16, 18, 4,
      255, 255, 255, 255, 255, 255, 255, 255, 7]);
    expect(rx(scenario)[50]).toBe(0);
    expect(rx(campaign)[50]).toBe(1);
    expect(rx(campaign).slice(0, 3)).toEqual([7, 0, 6]);
  });
});
