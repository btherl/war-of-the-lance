// Checks module E (diplomacy), as the module table gives it, against the original, run
// headless, from the start of the human Whitestone's diplomacy on turn 8, and the Highlord's
// made human (for DECLARE WAR): random allegiances (so that alliances can be made and the new
// allies deploy), and random keys in every menu, the map and deployment.
// The state and the screen must match after every key. FUZZ_CASES / FUZZ_SEED as elsewhere.

import { describe, it } from 'vitest';
import fs from 'node:fs';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame } from '../test-support/original-game';
import { Lockstep } from '../test-support/lockstep';
import { atDiplomacy } from '../test-support/chains';
import { prng } from '../test-support/combat-fuzz';
import { DIR_KEYS } from '../test-support/players';
import { fromTable } from '../test-support/module-table';
import { TU, UN } from '../engine/state/block';
import { Module, type KeyWait } from '../engine/rules/context';

const have = !!loadOriginalDisks() && haveOriginalGame('defending');
const CASES = Number(process.env.FUZZ_CASES ?? 8);
const SEED = Number(process.env.FUZZ_SEED ?? 1);

describe.skipIf(!have)('module E (diplomacy) matches the original', () => {
  it('random allegiances and keys, in either side\'s diplomacy on turn 8', () => {
    const starts = [atDiplomacy(0), atDiplomacy(1)];
    const log: string[] = [];
    for (let c = 0; c < CASES; c++) {
      if (process.env.FUZZ_CASE && c !== Number(process.env.FUZZ_CASE)) continue;
      const r = prng(SEED * 4099 + c);
      const side = c % 2;
      const game = starts[side]!.clone();
      game.pokeState(UN + 20 + side, 0); // a human side
      // Neutral nations leaning one way or the other; sometimes a good chance (UN+27).
      for (let n = 0; n < 25; n++) {
        const st = game.state().peek(TU + 607 + n);
        if (Math.floor(st / 50) === 2 && r(2)) game.pokeState(TU + 582 + n, r(3) ? r(90) : r(201));
      }
      if (r(2)) game.pokeState(UN + 27, 3 + r(5));
      game.watch(side === 0 ? 'W' : 'S');
      const ls = new Lockstep(game, fromTable(Module.Diplomacy), { screen: true });
      ls.check(`case ${c}: first stop`);
      const keys: string[] = [];
      for (let k = 0; k < 160 && !ls.last.done; k++) {
        const wait = ls.last.value as KeyWait;
        let key: string;
        if (wait.kind === 'cursor') key = r(4) ? DIR_KEYS[1 + r(8)]! : ' ';
        else key = r(5) < 2 ? ' ' : ['J', 'K', 'I', 'M', 'J', 'K', 'A'][r(7)]!;
        if (k > 120) key = r(3) ? ' ' : 'K'; // head for the exits
        keys.push(key);
        log.push(`case ${c} key ${k}: ${JSON.stringify(key)} at ${JSON.stringify(wait)}`);
        fs.writeFileSync('local/e-fuzz.log', log.join(String.fromCharCode(10)));
        ls.press(key, `case ${c} key ${k} (${JSON.stringify(key)}); keys ${JSON.stringify(keys.join(''))}`);
      }
    }
  }, 3_600_000);
});
