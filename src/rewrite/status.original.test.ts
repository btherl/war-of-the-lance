// Checks module S (status, score, initiative, recovery, forts and OP) against the original,
// run headless, from the human Whitestone's S on turn 8 and variants of it. The engine runs S
// as src/engine/modules.ts's table gives it (the rules code, src/rules/frame/status.ts, written
// from docs/rules/status.md). It lives here, not beside src/rules/frame/status.ts, because it
// runs the original, which src/rules/ never imports.

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame, type OriginalGame } from '../test-support/original-game';
import { Lockstep, type ModuleStart } from '../test-support/lockstep';
import { atStatus } from '../test-support/chains';
import { TU, UN } from '../engine/state/block';
import { Module } from '../engine/rules/context';
import { moduleStart } from '../engine/modules';

/** S as the module table gives it, started as from the module before. */
const statusPhase: ModuleStart = (ctx) => moduleStart(Module.Status)!(ctx, { fromMap: false, afterNews: false });

const have = !!loadOriginalDisks() && haveOriginalGame('defending');

/** Runs S in lockstep with the original (spaces until it ends, or `maxKeys`). */
function runStatus(game: OriginalGame, label: string, maxKeys = 4): Lockstep {
  game.watch('D', 'B');
  const ls = new Lockstep(game, statusPhase, { screen: true });
  ls.check(`${label}: first stop`);
  for (let k = 1; !ls.last.done && k <= maxKeys; k++) ls.press(' ', `${label}: key ${k}`);
  return ls;
}

describe.skipIf(!have)('module S (status) matches the original', () => {
  it('turn 8 as played, and with each turn modifier, on turn 1, in winter and past the last turn', () => {
    const start = atStatus();
    const variants: [string, [number, number][], boolean][] = [
      ['as played', [], true],
      ...[3, 4, 5, 6, 7, 8].map((e): [string, [number, number][], boolean] => [`modifier ${e}`, [[UN + 28, e]], true]),
      ['turn 1', [[TU, 1]], true],
      ['winter (turn 10)', [[TU, 10]], true],
      ['turn 5 (winter, Whitestone initiative likelier)', [[TU, 5], [TU + 4, 0xa0]], true],
    ];
    for (const [label, pokes, ends] of variants) {
      const game = start.clone();
      for (const [a, v] of pokes) game.pokeState(a, v);
      const ls = runStatus(game, label);
      expect(ls.last.done, `${label}: S should ${ends ? '' : 'not '}end`).toBe(ends);
    }
    // Past the last turn: after the score, GAME OVER and an endless loop (L61F9).
    const game = start.clone();
    game.pokeState(TU + 3, 7);
    const ls = new Lockstep(game, statusPhase, { screen: true });
    ls.check('game over: first stop');
    ls.pressTo(' ', 0x61f9, 'game over: the score');
    expect(ls.last.done).toBe(false);
    expect(ls.last.value).toEqual({ kind: 'space', screen: 'game over' });
  }, 600_000);
});
