// Think time (GameOptions.humanTiming): after each key the game draws RND as the
// original's key loops would have while the player thought (docs/rnd.md). The same seed
// and keys give the same game; without it, RND advances only by what the rules draw.

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { gamePlayer, openingPlayer } from '../test-support/players';
import { prng } from '../test-support/combat-fuzz';
import { Game } from './game';
import { type KeyWait, Module } from './rules/context';
import { seedOnOriginalCycle } from './applesoft/rnd';

const disks = loadOriginalDisks();

/** Plays `keys` keys from boot; returns RNDSEED and the state block. */
function play(humanTiming: boolean, keys: number) {
  const r = prng(5);
  const game = Game.fromBoot(disks!, seedOnOriginalCycle(4321), undefined, { humanTiming });
  const opening = openingPlayer(r);
  const player = gamePlayer(r, () => game.state);
  const gen = game.play();
  let ev = gen.next(0);
  for (let k = 0; k < keys && !ev.done; k++) {
    while (!ev.done && ev.value.kind === 'module') ev = gen.next(0);
    if (ev.done) break;
    const wait = ev.value as KeyWait;
    const key = game.module === Module.Opening ? opening(wait) : player(wait, game.module);
    ev = gen.next(key.charCodeAt(0));
  }
  return { seed: game.rnd.state.join(','), state: game.state.bytes.slice() };
}

describe.skipIf(!disks)('think time', () => {
  it('replays the same with the same seed and keys, and moves RND on', () => {
    const a = play(true, 400), b = play(true, 400), c = play(false, 400);
    expect(a.seed).toBe(b.seed);
    expect(Buffer.from(a.state).equals(Buffer.from(b.state))).toBe(true);
    expect(a.seed).not.toBe(c.seed);
  }, 300_000);
});
