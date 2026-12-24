// Checks module K (subversion), as the module table gives it, against the original, run
// headless, from the start of the human Whitestone's subversion phase on turn 8, and the
// Highlord's made human: random keys in the menus, the map cursor and the unit lists (sending
// units on patrol, bringing them back). The state and the screen must match after every key.
// FUZZ_CASES / FUZZ_SEED.

import { describe, it } from 'vitest';
import fs from 'node:fs';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame } from '../test-support/original-game';
import { Lockstep } from '../test-support/lockstep';
import { atSubversion } from '../test-support/chains';
import { prng } from '../test-support/combat-fuzz';
import { DIR_KEYS } from '../test-support/players';
import { fromTable } from '../test-support/module-table';
import { UN } from '../engine/state/block';
import { Module, type KeyWait } from '../engine/rules/context';

const have = !!loadOriginalDisks() && haveOriginalGame('defending');
const CASES = Number(process.env.FUZZ_CASES ?? 8);
const SEED = Number(process.env.FUZZ_SEED ?? 1);

describe.skipIf(!have)('module K (subversion) matches the original', () => {
  it('random keys in either side\'s subversion phase on turn 8', () => {
    const starts = [atSubversion(0), atSubversion(1)];
    const log: string[] = [];
    for (let c = 0; c < CASES; c++) {
      if (process.env.FUZZ_CASE && c !== Number(process.env.FUZZ_CASE)) continue;
      const r = prng(SEED * 5003 + c);
      const side = c % 2;
      const game = starts[side]!.clone();
      game.pokeState(UN + 20 + side, 0); // a human side
      game.watch('E');
      const ls = new Lockstep(game, fromTable(Module.Subversion), { screen: true, strayRead: true });
      ls.check(`case ${c}: first stop`);
      const keys: string[] = [];
      for (let k = 0; k < 200 && !ls.last.done; k++) {
        const wait = ls.last.value as KeyWait;
        let key: string;
        if (wait.kind === 'cursor') key = r(5) ? DIR_KEYS[1 + r(8)]! : ' ';
        else key = r(5) < 2 ? ' ' : ['J', 'K', 'I', 'M', 'K', 'A'][r(6)]!;
        if (k > 160) key = r(3) ? ' ' : 'K'; // head for the exits
        keys.push(key);
        log.push(`case ${c} key ${k}: ${JSON.stringify(key)} at ${JSON.stringify(wait)}`);
        fs.writeFileSync('local/k-fuzz.log', log.join(String.fromCharCode(10)));
        ls.press(key, `case ${c} key ${k} (${JSON.stringify(key)}); keys ${JSON.stringify(keys.join(''))}`);
      }
    }
  }, 3_600_000);
});
