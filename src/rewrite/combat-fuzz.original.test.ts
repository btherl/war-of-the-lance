// Differential fuzzing of combat: the original, stopped where module F starts after the
// computer Highlord's turn, is cloned; in each clone the units around the battle, the
// terrain there and some settings are changed at random, identically in the original and
// the engine; then both play the combat phase with the same random keys, module by module
// (F, H, F, …), and must match byte for byte after every key.

import { beforeAll, describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame, originalGame, type ModuleName, type OriginalGame } from '../test-support/original-game';
import { Lockstep, type ModuleStart } from '../test-support/lockstep';
import { fromTable } from '../test-support/module-table';
import { mutateBattle, prng } from '../test-support/combat-fuzz';
import { Module } from '../engine/rules/context';

const have = !!loadOriginalDisks() && haveOriginalGame('highlordObjectives');
const CASES = Number(process.env.FUZZ_CASES ?? 24);
const ALL_MODULES: ModuleName[] = ['A', 'B', 'C', 'D', 'E', 'F', 'H', 'I', 'J', 'K', 'P', 'Q', 'S'];

const START: Partial<Record<number, ModuleStart>> = {
  [Module.Combat]: fromTable(Module.Combat),
  [Module.Battle]: fromTable(Module.Battle),
  [Module.BattleDisplay]: fromTable(Module.BattleDisplay),
};

describe.skipIf(!have)('combat matches the original in random battles', () => {
  let base: OriginalGame;
  let displays = 0;
  beforeAll(() => {
    base = originalGame('highlordObjectives', ['F']);
  });

  for (let seed = 1; seed <= CASES; seed++) {
    it(`random battle ${seed}`, () => {
      const r = prng(seed * 7919);
      const game = base.clone();
      const notes = mutateBattle(game, r);
      game.watch(...ALL_MODULES);
      let module: number = Module.Combat;
      const log: string[] = [];
      for (let step = 0; step < 12; step++) {
        const start = START[module];
        if (!start) break; // a module with no start
        const name = module === Module.Combat ? 'F' : module === Module.Battle ? 'H' : 'I';
        const ls = new Lockstep(game, start, { screen: true, battleDisplay: module === Module.BattleDisplay });
        const label = () => `seed ${seed}, ${name}: ${log.join(' ')} [${notes}]`;
        ls.check(label());
        for (let k = 0; !ls.last.done && k < 300; k++) {
          const wait = ls.last.value;
          const key = wait.kind === 'menu' ? ['J', 'K', 'I', 'M', ' ', ' ', ' ', 'X'][r(8)]! : r(6) === 0 ? 'X' : ' ';
          log.push(`${name}${key === ' ' ? '_' : key}`);
          ls.press(key, label());
        }
        expect(ls.last.done, label()).toBe(true);
        if (name === 'I') displays++;
        module = ls.last.value as number;
        log.push(`→${module}`);
      }
    });
  }
  it('ran some battle displays', () => {
    console.log(`combat fuzz: ${displays} battle displays`);
    if (CASES >= 12) expect(displays).toBeGreaterThan(0);
  });
});
