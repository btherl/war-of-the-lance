// Checks module A (reinforcements, replacements, items), as the module table gives it, against
// the original, run headless, from the start of either side's module A on turn 8, made human or
// left to the computer, with the turn's news events varied (wizards, citadels, Soth, good
// dragons, knights, banners, armour, lances, orbs). The state and the screen must match after every key.

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame } from '../test-support/original-game';
import { Lockstep } from '../test-support/lockstep';
import { atReinforcements } from '../test-support/chains';
import { prng } from '../test-support/combat-fuzz';
import { fromTable } from '../test-support/module-table';
import { TU, UN } from '../engine/state/block';
import { Module } from '../engine/rules/context';

const have = !!loadOriginalDisks() && haveOriginalGame('defending');
const CASES = Number(process.env.FUZZ_CASES ?? 12);
const SEED = Number(process.env.FUZZ_SEED ?? 1);
const EVENTS = [255, 255, 35, 55, 56, 59, 28, 58, 29, 30, 31, 34, 19, 24, 32, 33, 18, 48, 49];

describe.skipIf(!have)('module A (reinforcements) matches the original', () => {
  it('either side, human or computer, with the news events varied', () => {
    const starts = [atReinforcements(0), atReinforcements(1)];
    for (let c = 0; c < CASES; c++) {
      if (process.env.FUZZ_CASE && c !== Number(process.env.FUZZ_CASE)) continue;
      const r = prng(SEED * 6007 + c);
      const side = c % 2;
      const game = starts[side]!.clone();
      const human = r(3) !== 0;
      game.pokeState(UN + 20 + side, human ? 0 : 1);
      const hl = EVENTS[r(EVENTS.length)]!, ws = EVENTS[r(EVENTS.length)]!;
      game.pokeState(UN + 10, hl);
      game.pokeState(UN + 11, ws);
      if (r(4) === 0) game.pokeState(TU + 607 + [1, 3, 14, 19][r(4)]!, 50); // a Knight country joins
      const label = `case ${c} (side ${side}, ${human ? 'human' : 'computer'}, events ${hl}/${ws})`;
      game.watch('K');
      const ls = new Lockstep(game, fromTable(Module.Reinforcements), { screen: true });
      ls.check(`${label}: first stop`);
      for (let k = 0; k < 60 && !ls.last.done; k++) ls.press(' ', `${label}: key ${k + 1}`);
      expect(ls.last.done, `${label}: A should end`).toBe(true);
      expect(ls.marks, `${label}: screens compared mid-way`).toBeGreaterThan(0);
    }
  }, 3_600_000);
});
