// Playing on past the last turn (the remake's addition, GameOptions.playOnOffered): at the
// GAME OVER that ends the war by time (TU+3 = 2, set by Q on turn 31), C lifts the limit and
// the turn carries on from its news, as if the war had not ended; S's screen at GAME OVER
// leaves the state as it found it. Not after a decisive victory, nor without the offer.

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { gamePlayer, openingPlayer } from '../test-support/players';
import { prng } from '../test-support/combat-fuzz';
import { quickRun } from '../test-support/slow';
import { RdosSaveDisk } from './save/save-disk';
import { renamedDisk } from '../test-support/save-disks';
import { Game } from './game';
import { type KeyWait, Module } from './rules/context';
import { NA, TU } from './state/block';
import { seedOnOriginalCycle } from './applesoft/rnd';
import { GameRecorder, parseRecord } from './game-record';

const disks = loadOriginalDisks();
const C = 67;
/** The last turn once C lifts the limit (TU+3; docs/rules/status.md, "5. GAME OVER"). */
const PLAY_ON_LAST_TURN = 200;

/**
 * A random game (the turn set to 30 at its first movement phase, so the war ends at the next
 * turn's news) to its GAME OVER. `atStatus` is called as S starts on turn 31.
 */
function toGameOver(playOn: boolean, atStatus?: (game: Game) => void) {
  const r = prng(5);
  const seed = seedOnOriginalCycle(5 * 977);
  const saveDisk = new RdosSaveDisk(renamedDisk({ SYSTEMBOOT: 'XYSTEMBOOT' }));
  const recorder = new GameRecorder(seed, saveDisk.image, false, undefined, false, false, playOn);
  const game = Game.fromBoot(disks!, seed, saveDisk, { humanTiming: true, playOn });
  const opening = openingPlayer(r);
  const play = gamePlayer(r, () => game.state);
  const gen = game.play();
  let ev = gen.next(0);
  let shortened = false;
  const press = (key: number) => { recorder.key(key); ev = gen.next(key); };
  const settle = () => {
    while (!ev.done && ev.value.kind === 'module') {
      if (ev.value.module === Module.Status && game.state.peek(TU) === 31) atStatus?.(game);
      ev = gen.next(0);
    }
  };
  for (let keys = 0; keys < 100_000; keys++) {
    settle();
    if (ev.done) break;
    const wait = ev.value as KeyWait;
    if (wait.kind === 'space' && wait.screen === 'game over') break;
    if (!shortened && game.module === Module.Movement) {
      game.state.poke(TU, 30);
      shortened = true;
    }
    press((game.module === Module.Opening ? opening(wait) : play(wait, game.module)).charCodeAt(0));
  }
  return { game, play, recorder, wait: () => ev, press, settle };
}

describe.skipIf(!disks)('playing on past the last turn', () => {
  it('C at the GAME OVER of turn 31 lifts the limit: the turn goes on from its news, and the game past it', () => {
    let atS: Uint8Array | undefined;
    const g = toGameOver(true, (game) => { atS ??= game.state.bytes.slice(); });
    const s = g.game.state;
    expect(g.wait().value).toMatchObject({ kind: 'space', screen: 'game over', playOn: true });
    expect([s.peek(TU), s.peek(TU + 3)]).toEqual([31, 2]);
    // Other keys leave it over.
    g.press(32);
    g.settle();
    expect(g.wait().value).toMatchObject({ kind: 'space', screen: 'game over' });
    g.press(C);
    // S's screen changed nothing (the turn's modifier not applied again): only the limit, and
    // P's loader's NAT.DAT at NA (over S's, at $E52F), as when Q hands over to P.
    const after = s.bytes.slice();
    const diff = [...after.keys()].filter((i) => after[i] !== atS![i] && i !== TU + 3 - 0xd000 && !(i >= NA - 0xd000 && i < NA - 0xd000 + 225))
      .map((i) => `${(i + 0xd000).toString(16)}: ${atS![i]} → ${after[i]}`);
    expect(diff).toEqual([]);
    expect(s.peek(TU + 3)).toBe(PLAY_ON_LAST_TURN);
    // P again, from after the news.
    expect(g.wait().value).toEqual({ kind: 'module', module: Module.Messages });
    // On, past turn 31 (in the full suite, to the end: GAME OVER for good after turn 200,
    // before the quest counters, which run a few turns ahead of the turn, outgrow a byte).
    const until = quickRun ? 33 : PLAY_ON_LAST_TURN + 1;
    const modules: number[] = [];
    let w: KeyWait | undefined;
    for (let keys = 0; keys < 10_000_000; keys++) {
      while (!g.wait().done && (g.wait().value as { kind: string }).kind === 'module') {
        modules.push((g.wait().value as { module: number }).module);
        g.settle();
      }
      w = g.wait().value as KeyWait;
      if ((w.kind === 'space' && w.screen === 'game over') || (quickRun && s.peek(TU) >= until)) break;
      g.press(g.play(w, g.game.module).charCodeAt(0));
    }
    expect(s.peek(TU)).toBe(until);
    expect(modules).toContain(Module.Status);
    if (!quickRun) {
      expect(w).toEqual({ kind: 'space', screen: 'game over' });
      g.press(C);
      g.settle();
      expect(g.wait().value).toEqual({ kind: 'space', screen: 'game over' });
    } else expect(w).not.toMatchObject({ screen: 'game over' });
    expect(parseRecord(JSON.stringify(g.recorder.record(s))).playOn).toBe(true);
  }, 600_000);

  it('C does nothing without the offer, or after a decisive victory', () => {
    const plain = toGameOver(false);
    expect(plain.wait().value).toEqual({ kind: 'space', screen: 'game over' });
    plain.press(C);
    plain.settle();
    expect(plain.wait().value).toEqual({ kind: 'space', screen: 'game over' });
    expect(plain.game.state.peek(TU + 3)).toBe(2);
    // Whitestone's early victory (TU+3 = 1, as Q sets it).
    const won = toGameOver(true, (game) => game.state.poke(TU + 3, 1));
    expect(won.wait().value).toEqual({ kind: 'space', screen: 'game over' });
    won.press(C);
    won.settle();
    expect(won.wait().value).toEqual({ kind: 'space', screen: 'game over' });
    expect(won.game.state.peek(TU + 3)).toBe(1);
  }, 600_000);
});
