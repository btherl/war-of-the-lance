// Long random play-throughs: the game driver against the original from the opening menu
// (the `opening` save), screens and all, with random options in U and a random player
// everywhere after, to GAME OVER or a number of turns. Each seed is one game. The player
// saves now and then (module G, weight PLAY_SAVE against 100 in D's MENU) on a save disk
// (a copy of the scenario disk with room for one game), and after each visit to G the
// files on the original's save disk must be the engine's.
//
// By default one short game (PLAY_TURNS turns, 3). For whole games:
//   PLAY_SEEDS=1,2,3 PLAY_TURNS=99 npx vitest run src/engine/playthrough.test.ts
// The keys and waits go to local/playthrough-<seed>.log.

import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame, originalGame } from '../test-support/original-game';
import { GameLockstep } from '../test-support/game-lockstep';
import { gamePlayer, openingPlayer } from '../test-support/players';
import { prng } from '../test-support/combat-fuzz';
import { renamedDisk } from '../test-support/save-disks';
import { RdosSaveDisk } from './save/save-disk';
import { Module } from './rules/context';
import { TU } from './state/block';

const have = !!loadOriginalDisks() && haveOriginalGame('opening');
const SEEDS = (process.env.PLAY_SEEDS ?? '1').split(',').map(Number);
const TURNS = Number(process.env.PLAY_TURNS ?? 3);
const SAVE = Number(process.env.PLAY_SAVE ?? 10);

function playThrough(seed: number): void {
  const r = prng(seed);
  const orig = originalGame('opening');
  const saveDisk = new RdosSaveDisk(renamedDisk({ SYSTEMBOOT: 'XYSTEMBOOT' }));
  const gl = new GameLockstep(orig, Module.Opening, { screen: true, resumed: true, saveDisk });
  const opening = openingPlayer(r);
  const play = gamePlayer(r, () => gl.game.state, { save: SAVE });
  const log: string[] = [];
  let turns = 0;
  let first: number | undefined;
  let lastModule = -1, inModule = 0;
  const started = Date.now();
  try {
    gl.runUntilModule((m) => {
      if (m !== Module.Messages) return false;
      first ??= gl.game.state.peek(TU);
      turns = gl.game.state.peek(TU) - first;
      return turns >= TURNS;
    }, (wait, module) => {
      // A player going round in circles (2000 keys in one module) is the player's bug.
      inModule = module === lastModule ? inModule + 1 : 0;
      lastModule = module;
      if (inModule > 2000) {
        fs.writeFileSync(`local/stuck-${seed}.bin`, gl.game.state.bytes);
        throw new Error(`the player is stuck in module ${String.fromCharCode(64 + module)} (state: local/stuck-${seed}.bin)`);
      }
      const key = module === Module.Opening ? opening(wait) : play(wait, module);
      log.push(`${String.fromCharCode(64 + module)} ${JSON.stringify(key)} at ${JSON.stringify(wait)}`);
      if (log.length % 500 === 0) fs.writeFileSync(`local/playthrough-${seed}.log`, log.join(String.fromCharCode(10)));
      return key;
    }, 1_000_000);
  } finally {
    fs.writeFileSync(`local/playthrough-${seed}.log`, log.join(String.fromCharCode(10)));
  }
  expect(gl.stoppedAt, `the driver stopped at module ${gl.stoppedAt}`).toBeUndefined();
  const s = gl.game.state;
  const end = gl.atGameOver ? `GAME OVER on turn ${s.peek(TU)} (result ${s.peek(TU + 3)})` : `turn ${s.peek(TU)}`;
  const summary = `seed ${seed}: ${end}; ${log.length} keys, ${gl.screensCompared} screens and ${gl.savesCompared} save disks compared, `
    + `${gl.usrReads} stray reads ${JSON.stringify(gl.strays)}, impacts ${JSON.stringify(gl.impacts)}, ${Math.round((Date.now() - started) / 1000)} s`;
  console.log(summary);
  fs.writeFileSync(`local/playthrough-${seed}.summary`, summary);
  expect(gl.atGameOver || turns >= TURNS, 'neither GAME OVER nor the turns played').toBe(true);
}

describe.skipIf(!have)('random play-throughs from the opening menu match the original', () => {
  for (const seed of SEEDS) {
    it(`seed ${seed}, ${TURNS} turns or to GAME OVER`, () => playThrough(seed), 24 * 3_600_000);
  }
});
