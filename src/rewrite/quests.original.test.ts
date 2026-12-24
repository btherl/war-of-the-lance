// Checks module W (the quest phase, an Applesoft program), as the module table gives it,
// against the original, run headless, from either side's quest phase on turn 8, made human or
// left to the computer, with the heroes in random states and random keys in their menus. The
// state and the screen must match after every key.

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame } from '../test-support/original-game';
import { Lockstep } from '../test-support/lockstep';
import { atQuests } from '../test-support/chains';
import { prng } from '../test-support/combat-fuzz';
import { fromTable } from '../test-support/module-table';
import { TU, UN } from '../engine/state/block';
import { Module } from '../engine/rules/context';

const have = !!loadOriginalDisks() && haveOriginalGame('defending');
const CASES = Number(process.env.FUZZ_CASES ?? 10);
const SEED = Number(process.env.FUZZ_SEED ?? 1);

describe.skipIf(!have)('module W (quests) matches the original', () => {
  it('heroes in random states, random keys', () => {
    const starts = [atQuests(0), atQuests(1)];
    for (let c = 0; c < CASES; c++) {
      const r = prng(SEED * 7001 + c);
      const side = c % 2;
      const game = starts[side]!.clone();
      const human = r(4) !== 0;
      game.pokeState(UN + 20 + side, human ? 0 : 1);
      for (let n = 15 - side * 15; n <= 25 - side * 11; n++) {
        if (r(2)) game.pokeState(TU + 544 + n, [4, 5, 7, 8, 8, 8][r(6)]! * 10 + 1 + r(9));
      }
      if (r(2)) game.pokeState(TU, 6 + r(20)); // later turns: the party may be discovered
      const label = `case ${c} (side ${side}, ${human ? 'human' : 'computer'})`;
      game.watch('A');
      const ls = new Lockstep(game, fromTable(Module.Quests), { screen: true });
      ls.check(`${label}: first stop`);
      const keys: string[] = [];
      for (let k = 0; k < 60 && !ls.last.done; k++) {
        const key = r(3) ? ' ' : ['J', 'K', 'I', 'M'][r(4)]!;
        keys.push(key);
        ls.press(key, `${label}: key ${k + 1}; keys ${JSON.stringify(keys.join(''))}`);
      }
      expect(ls.last.done, `${label}: W should end`).toBe(true);
    }
  }, 3_600_000);
});
