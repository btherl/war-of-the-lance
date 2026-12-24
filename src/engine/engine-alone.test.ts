// The engine on its own, as the browser runs it: no original alongside, so every stray
// read takes the intended path (docs/stray-reads.md). Random games from boot to GAME OVER
// must play through without the engine stopping. (Whether they match the original is
// what playthrough.test.ts checks, with the original's own reads.)

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { gamePlayer, openingPlayer } from '../test-support/players';
import { prng } from '../test-support/combat-fuzz';
import { RdosSaveDisk } from './save/save-disk';
import { renamedDisk } from '../test-support/save-disks';
import { Game } from './game';
import { type KeyWait, Module } from './rules/context';
import { TU } from './state/block';
import { seedOnOriginalCycle } from './applesoft/rnd';

const disks = loadOriginalDisks();
const SEEDS = (process.env.ALONE_SEEDS ?? '1,2,3,4,5,6,11,23').split(',').map(Number);

describe.skipIf(!disks)('the engine alone plays whole games', () => {
  for (const seed of SEEDS) {
    it(`seed ${seed}, to GAME OVER`, () => {
      const r = prng(seed);
      // Odd seeds play as the browser does: on the original's RND cycle, with think time.
      const browser = seed % 2 === 1;
      const game = Game.fromBoot(disks!, browser ? seedOnOriginalCycle(seed * 977) : [0x80, seed & 0x7f, 1, 2, 3],
        new RdosSaveDisk(renamedDisk({ SYSTEMBOOT: 'XYSTEMBOOT' })), { humanTiming: browser });
      const opening = openingPlayer(r);
      const play = gamePlayer(r, () => game.state, { save: 10 });
      const gen = game.play();
      let ev = gen.next(0);
      let keys = 0;
      for (; keys < 200_000 && !ev.done; keys++) {
        while (!ev.done && ev.value.kind === 'module') ev = gen.next(0);
        if (ev.done) break;
        const wait = ev.value as KeyWait;
        if (wait.kind === 'space' && wait.screen === 'game over') break;
        const key = game.module === Module.Opening ? opening(wait) : play(wait, game.module);
        ev = gen.next(key.charCodeAt(0));
      }
      expect(ev.done, `the engine stopped at module ${ev.done ? ev.value : ''}`).toBe(false);
      const w = ev.value as KeyWait;
      expect(w.kind === 'space' && w.screen === 'game over', `no GAME OVER after ${keys} keys (turn ${game.state.peek(TU)})`).toBe(true);
    }, 600_000);
  }
});
