// Checks module P (the news at the start of each turn) against the original, run headless,
// screens and all: the turn 8 news after the Silvanesti battle, then fallen nations, the
// desertion, news events and the end of the game, poked into the state block.
// The engine runs P as src/engine/modules.ts's table gives it (the rules code,
// src/rules/frame/messages.ts, written from docs/rules/messages.md). It lives here, not beside
// src/rules/frame/messages.ts, because it runs the original, which src/rules/ never imports.
// Q, which starts each case, runs as the table gives it too.

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame, originalGame } from '../test-support/original-game';
import { Lockstep } from '../test-support/lockstep';
import { Module, type ModuleContext } from '../engine/rules/context';
import { TU, UN } from '../engine/state/block';
import { moduleStart } from '../engine/modules';

/** A module as the module table gives it, started as from the previous module. */
const fromTable = (m: Module) => (ctx: ModuleContext) => moduleStart(m)!(ctx, { fromMap: false, afterNews: false });
const startTurn = fromTable(Module.NextTurn);
const turnMessages = fromTable(Module.Messages);

const have = !!loadOriginalDisks() && haveOriginalGame('defending');

describe.skipIf(!have)('module P (messages) matches the original', () => {
  it('after the Silvanesti battle: the turn 8 news, then on to W', () => {
    const game = originalGame('defending', ['Q']);
    game.watch('Q');
    game.press(' ', ' ', ' ', ' ');
    game.watch('P');
    new Lockstep(game, startTurn, { screen: true }).check('Q: at the start of module P');
    game.watch('W', 'S');
    const p = new Lockstep(game, turnMessages, { screen: true, animatePc: 0x4268 });
    p.check('P: first stop');
    for (let k = 0; !p.last.done && k < 10; k++) p.press(' ', `P: key ${k + 1}`);
    expect(p.last.done).toBe(true);
    expect(p.last.value).toBe(Module.Quests);
  });
});

describe.skipIf(!have)('module P matches the original with other news', () => {
  it('fallen nations, desertion, news events, the end of the game', () => {
    const start = originalGame('defending', ['Q']);
    start.watch('Q');
    start.press(' ', ' ', ' ', ' ');
    start.watch('P');
    new Lockstep(start, startTurn, { screen: true }).check('Q: at the start of module P');
    for (let c = 0; c < 10; c++) {
      const game = start.clone();
      const fallen = [[], [3], [7, 12, 20], [1, 2, 4, 5, 6, 8]][c % 4]!;
      fallen.forEach((n, i) => game.pokeState(TU + 6 + i, n));
      game.pokeState(TU + 6 + fallen.length, 255);
      game.pokeState(UN + 1, c % 3 === 1 ? 1 : 0);
      game.pokeState(UN + 10, c % 5 === 0 ? 255 : (c * 7) % 30);
      game.pokeState(UN + 11, c % 4 === 3 ? 255 : 30 + ((c * 11) % 32));
      if (c === 9) game.pokeState(TU + 3, 1); // the game has ended
      game.watch('W', 'S');
      const p = new Lockstep(game, turnMessages, { screen: true, animatePc: 0x4268 });
      p.check(`case ${c}: first stop`);
      for (let k = 0; !p.last.done && k < 12; k++) p.press(' ', `case ${c}: key ${k + 1}`);
      expect(p.last.done).toBe(true);
    }
  }, 600_000);
});
