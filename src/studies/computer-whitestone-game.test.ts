// The computer Whitestone in the browser game's routing, headless: whole games through the
// Controller (owner.ts's owners, the presenter drawing Whitestone's turn, the AiPlayer the worker
// runs, called directly). Computer against computer it must play the same game as a direct
// loop (the studies' loop, the AI given its own waits), and its record must replay;
// against a scripted human Highlord, it answers only Whitestone's waits, with UN+21 left 0.
// Slow (whole games): only in the full suite, or with the file named.

import { describe, expect, it } from 'vitest';
import { quickRun } from '../test-support/slow';
import { loadOriginalDisks } from '../test-support/originals';
import { originalFile } from '../test-support/lockstep';
import { renamedDisk } from '../test-support/save-disks';
import { gamePlayer } from '../test-support/players';
import { compiledData } from '../original/compiled';
import { Game } from '../engine/game';
import { GameRecorder, hashState, replay } from '../engine/game-record';
import { type KeyWait, Module } from '../engine/rules/context';
import { TU, UN } from '../engine/state/block';
import { Side } from '../engine/state/units';
import { seedOnOriginalCycle } from '../engine/applesoft/rnd';
import type { Packed } from '../engine/applesoft/float';
import { RdosSaveDisk } from '../engine/save/save-disk';
import { LEGACY_FIXES } from '../engine/fixes';
import { WhitestoneAi } from '../ai/whitestone';
import { LATEST, STRATEGIES } from '../ai/strategy';
import { rndFrom } from '../site/simulate';
import { AiPlayer } from '../ui/ai-player';
import { Controller } from '../ui/controller';
import type { PauseHow } from '../ui/stage';
import type { PauseLabel } from '../engine/api';
import { autoKey, ownerOf } from '../ui/owner';
import { Presenter } from '../rules/computer/presenter';
import { makeScreen } from '../engine/foundations';

const disks = loadOriginalDisks();
/** The study's seed 1: RNDSEED on the original's cycle at 1013, the AI's own RNG from 1. */
const SEED = 1;

const baseOpTable = () => compiledData(originalFile('S')).slice(27).map(Number);

/** A new game as the study starts one (seed, save disk, LEGACY_FIXES), with B) WHITESTONE offered. */
function newGame(): { game: Game; seed: Packed; saveDisk: RdosSaveDisk } {
  const seed = seedOnOriginalCycle(SEED * 1013);
  const saveDisk = new RdosSaveDisk(renamedDisk({ SYSTEMBOOT: 'XYSTEMBOOT' }));
  return { game: Game.fromBoot(disks!, seed, saveDisk, { humanTiming: true, fixes: LEGACY_FIXES, whitestone: true }), seed, saveDisk };
}

/** The opening's keys: NEW GAME, a space on each option in `toggle` (A is 0, B 1), then J) PLAY GAME. */
function openingPlayer(toggle: number[]) {
  const left = new Set(toggle);
  return (wait: KeyWait): number => {
    if (wait.kind !== 'menu') return 32;
    if (wait.title === 'NEW OR SAVED GAME') return wait.selected === 0 ? 32 : 74;
    if (wait.title !== 'OPTIONS') return 32;
    if (left.delete(wait.selected)) return 32;
    return wait.selected === 9 ? 32 : 77; // M: down
  };
}

const gameOver = (w: KeyWait) => w.kind === 'space' && w.screen === 'game over';

/**
 * Plays `game` through the Controller as main.ts does: each wait handed to `next`, and a
 * human's answered by `human` (typed). The AI and the presenter join once the game is past
 * the opening with a computer Whitestone. Returns the keys pressed.
 */
async function throughController(game: Game, recorder: GameRecorder, human: (wait: KeyWait, module: number) => number,
  until: (wait: KeyWait) => boolean, tally?: Map<string, number>): Promise<number[]> {
  const gen = game.play();
  let ev = gen.next(0);
  const keys: number[] = [];
  const failures: string[] = [];
  const controller = new Controller(game, {
    pause: () => new Promise((r) => setImmediate(r)), autoMillis: () => 0, millis: () => 0,
    press: (k) => { keys.push(k); recorder.key(k); ev = gen.next(k); },
    failed: (reason) => failures.push(reason),
    show: () => {}, shown: () => game.screen!.hires(), hold: async () => { holds++; },
  });
  // The real screen's pauses, each as the page plays them (main.ts): classified as it is asked,
  // played before the wait that follows.
  let holds = 0;
  const pauses: { frame: Uint8Array; cycles: number; label?: PauseLabel; module: number; how: PauseHow }[] = [];
  game.screen!.onDelay = (cycles, label) => pauses.push({ frame: game.screen!.hires().slice(), cycles, label, module: game.module, how: controller.classify(game.module, label, cycles) });
  let attached = false;
  for (let n = 0; n < 400_000; n++) {
    while (!ev.done && ev.value.kind === 'module') ev = gen.next(0);
    if (ev.done) break;
    const w = ev.value as KeyWait;
    if (until(w)) break;
    if (!attached && game.whitestoneComputer && ![Module.Title, Module.Setup, Module.Opening].includes(game.module)) {
      attached = true;
      const player = new AiPlayer({ kind: 'start', baseOpTable: baseOpTable(), seed: SEED });
      let id = 0;
      controller.attach({ key: async (wait, g) => player.answer({ kind: 'key', id: ++id, wait, module: g.module, state: g.state.bytes.slice(), tables: g.mapTables }) },
        new Presenter(game.state, () => game.mapTables, makeScreen(game.state)));
    }
    for (const p of pauses.splice(0)) {
      const kind = `${p.how.kind} ${String.fromCharCode(64 + p.module)}`;
      tally?.set(kind, (tally.get(kind) ?? 0) + 1);
      await controller.playPause(p.how, p, 1);
    }
    await controller.next(w);
    if (!ev.done && ev.value === w) controller.typed(human(w, game.module));
  }
  expect(failures).toEqual([]);
  expect(attached).toBe(true);
  expect(holds).toBeGreaterThan(0);
  return keys;
}

describe.skipIf(quickRun || !disks)('the computer Whitestone in the browser game', () => {
  it('computer against computer, to GAME OVER, through the controller, as the study plays it', async () => {
    // The studies' direct loop, with the browser's owners (owner.ts): each of Whitestone's
    // waits to the AI, and nobody's (the displays, DISPLAY BATTLE? among them) answered as the
    // controller's automatic key answers them. (Not every wait to the AI, as the studies give
    // them: what it sees changes what it knows, a different game from turn 22 on seed 1, and
    // module I's waits come with the battle map's tables, which it can't read.)
    const ref = newGame().game;
    const ai = new WhitestoneAi({ baseOpTable: baseOpTable(), rnd: rndFrom(SEED), watchMovement: true, strategy: STRATEGIES[LATEST]! });
    const opening = openingPlayer([1]);
    const refKeys: number[] = [];
    const gen = ref.play();
    let ev = gen.next(0);
    for (let n = 0; n < 400_000 && !ev.done; n++) {
      while (!ev.done && ev.value.kind === 'module') ev = gen.next(0);
      if (ev.done) break;
      const w = ev.value as KeyWait;
      if (gameOver(w)) break;
      const key = ref.module === Module.Opening ? opening(w)
        : ownerOf(w, ref.module, ref.state) === Side.Whitestone ? ai.key(w, ref.module, ref.state, ref.mapTables).charCodeAt(0)
          : autoKey(w);
      refKeys.push(key);
      ev = gen.next(key);
    }
    expect(!ev.done && gameOver(ev.value as KeyWait)).toBe(true);
    expect(ref.whitestoneComputer).toBe(true);

    const { game, seed, saveDisk } = newGame();
    const recorder = new GameRecorder(seed, saveDisk.image, false, undefined, false, true);
    const tally = new Map<string, number>();
    const keys = await throughController(game, recorder, openingPlayer([1]), gameOver, tally);
    console.log(`the real pauses by how they were shown: ${JSON.stringify([...tally.entries()].sort())}`);
    // The new pauses are in the game: a hero's result and the replacements' delay (held), K with no units.
    expect([...tally.keys()].some((k) => k.startsWith('held W'))).toBe(true);
    expect(tally.get('held A')).toBeGreaterThan(0);
    // The running total (203 works of 31,000 a turn) is hidden in every Whitestone A: what is shown is the delays.
    expect(tally.get('real A') ?? 0).toBeLessThan(200);
    console.log(`computer against computer, seed ${SEED}: ${keys.length} keys, turn ${game.state.peek(TU)}`);
    let same = 0;
    while (same < keys.length && keys[same] === refKeys[same]) same++;
    expect(same, `the keys differ from key ${same}`).toBe(refKeys.length);
    expect(keys.length).toBe(refKeys.length);
    expect(game.state.peek(UN + 21)).toBe(0);
    expect(hashState(game.state)).toBe(hashState(ref.state));
    // The record replays exactly, without the AI.
    const record = recorder.record(game.state);
    expect(hashState(replay(record, disks!).state)).toBe(record.stateHash);
  }, 3_600_000);

  it('a human Highlord against the computer Whitestone, three turns', async () => {
    const { game, seed, saveDisk } = newGame();
    const recorder = new GameRecorder(seed, saveDisk.image, false, undefined, false, true);
    const opening = openingPlayer([0, 1]); // A) HUMAN, B) COMPUTER
    let r = 7;
    const rng = (n: number) => { r = (r * 1103515245 + 12345) >>> 0; return (r >>> 8) % n; };
    // A human who leaves every choice at once (space, EXIT): never a wait of Whitestone's.
    const player = gamePlayer(rng, () => game.state, { movementKeys: 0, otherKeys: 0 });
    let humanKeys = 0;
    const human = (w: KeyWait, module: number): number => {
      if (module === Module.Opening || module === Module.Title || module === Module.Setup) return opening(w);
      expect(ownerOf(w, module, game.state)).not.toBe(Side.Whitestone);
      expect(game.state.peek(UN + 21)).toBe(0);
      humanKeys++;
      return player(w, module).charCodeAt(0);
    };
    const keys = await throughController(game, recorder, human, () => game.state.peek(TU) >= 10);
    console.log(`human Highlord: ${keys.length} keys, ${humanKeys} the human's, turn ${game.state.peek(TU)}`);
    expect(game.state.peek(UN + 20)).toBe(0);
    expect(game.state.peek(UN + 21)).toBe(0);
    expect(game.state.peek(TU)).toBe(10);
    expect(humanKeys).toBeGreaterThan(0);
    expect(keys.length - humanKeys).toBeGreaterThan(100);
  }, 3_600_000);
});
