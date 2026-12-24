// Checks module D (the movement phase, as the module table gives it) against the original, run headless: keys chosen
// by a random but guided player from the start of the human Whitestone's movement on
// turn 8, compared byte for byte after every key. FUZZ_CASES=n runs more cases;
// FUZZ_SEED picks another sequence; FUZZ_KEYS sets the keys per case; FUZZ_CASE runs one.

import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame } from '../test-support/original-game';
import { Lockstep } from '../test-support/lockstep';
import { atMovement } from '../test-support/chains';
import { prng } from '../test-support/combat-fuzz';
import { unitArray } from '../engine/state/block';
import { movementPlayer as player } from '../test-support/players';
import { type KeyWait, Module } from '../engine/rules/context';
import { fromTable } from '../test-support/module-table';

const have = !!loadOriginalDisks() && haveOriginalGame('defending');
const CASES = Number(process.env.FUZZ_CASES ?? 6);
const SEED = Number(process.env.FUZZ_SEED ?? 1);
const KEYS = Number(process.env.FUZZ_KEYS ?? 250);

describe.skipIf(!have)('module D (movement) matches the original', () => {
  it('a guided random player from the start of the phase', () => {
    const start = atMovement();
    const log: string[] = [];
    const seen = new Map<string, number>();
    for (let c = 0; c < CASES; c++) {
      if (process.env.FUZZ_CASE && c !== Number(process.env.FUZZ_CASE)) continue;
      const r = prng(SEED * 1000 + c);
      const game = start.clone();
      game.watch('J');
      if (c % 3 === 1) {
        // Magic items for some of Whitestone's units on the map, to hand over (ITEM).
        const st = game.state();
        for (let u = 0, k = 0; u < 255; u++) {
          if (st.peek(unitArray(7) + u) === 255 || st.peek(unitArray(6) + u) % 3 !== 1) continue;
          if (k++ % 2 !== 0) continue;
          const u1 = st.peek(unitArray(1) + u);
          const rest = u1 - ((u1 % 128) % 15);
          game.pokeState(unitArray(1) + u, rest + [1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12, 13][r(12)]!);
        }
      }
      const ls = new Lockstep(game, fromTable(Module.Movement), { strayRead: true, screen: true });
      ls.check(`case ${c}: first stop`);
      const play = player(r, () => ls.ctx.state);
      const keys: string[] = [];
      for (let n = 0; n < KEYS && !ls.last.done; n++) {
        const wait = ls.last.value as KeyWait;
        const what = wait.kind === 'menu' ? `${wait.title}:${wait.options[wait.selected] ?? '?'}` : wait.kind;
        seen.set(what, (seen.get(what) ?? 0) + 1);
        let key = play(wait);
        // Never MAP (the map view) or SAVE (module G, Applesoft): the harness can't follow.
        if (key === ' ' && wait.kind === 'menu'
          && ((wait.title === 'MOVEMENT' && wait.selected === 5) || (wait.title === 'MENU' && wait.selected === 1))) key = 'K';
        keys.push(key);
        log.push(`case ${c} key ${n}: ${JSON.stringify(key)} at ${JSON.stringify(wait)}`);
        fs.writeFileSync('local/d-fuzz.log', log.join('\n'));
        ls.press(key, `case ${c} key ${n} (${JSON.stringify(key)}); keys ${JSON.stringify(keys.join(''))}`);
      }
      if (ls.last.done) expect(ls.last.value).toBe(Module.Naval);
    }
    fs.writeFileSync('local/d-fuzz-coverage.txt', [...seen].sort().map(([k, v]) => `${v}\t${k}`).join('\n'));
  }, 3_600_000);
});
