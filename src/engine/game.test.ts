// Runs the game driver against the original, module after module, from the start of
// turn 8 of the `defending` game, with a simple player: exits menus, takes the default in
// battles, never asks for the battle display, and ends each human movement phase at once
// (MENU → COMBAT → YES).

import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame, originalGame } from '../test-support/original-game';
import { GameLockstep } from '../test-support/game-lockstep';
import { gamePlayer } from '../test-support/players';
import { prng } from '../test-support/combat-fuzz';
import { type KeyWait, Module } from './rules/context';
import { TU } from './state/block';

const have = !!loadOriginalDisks() && haveOriginalGame('defending');
const MAX_KEYS = Number(process.env.GAME_KEYS ?? 2000);
const UNTIL_TURN = Number(process.env.GAME_TURN ?? 11);
const RANDOM_TURN = Number(process.env.GAME_RANDOM_TURN ?? 10);
const SEED = Number(process.env.FUZZ_SEED ?? 1);

let last: { title: string; selected: number; key: string } | undefined;
let display = false;
let useMap = false;
let mapDone = false;

function simplePlayer(wait: KeyWait, module: number): string {
  const key = choose(wait, module);
  last = wait.kind === 'menu' ? { title: wait.title, selected: wait.selected, key } : undefined;
  return key;
}

function choose(wait: KeyWait, module: number): string {
  if (wait.kind !== 'menu') return ' ';
  if (wait.options.length === 0) {
    // A menu without names (K, E): the last item, by going right until it stops moving.
    const stuck = last && last.title === wait.title && last.key === 'K' && last.selected === wait.selected;
    return stuck ? ' ' : 'K';
  }
  const go = (i: number) => (wait.selected === i ? ' ' : wait.selected < i ? 'K' : 'J');
  if (module !== Module.Movement) mapDone = false;
  if (module === Module.Movement) {
    if (wait.title === 'MOVEMENT' && useMap && !mapDone) {
      // MAP once per movement phase (the map display switches and D starts again).
      if (wait.selected === 5) { mapDone = true; return ' '; }
      return wait.selected < 5 ? 'K' : 'J';
    }
    if (wait.title === 'MOVEMENT') return wait.selected === 6 ? ' ' : 'J';
    if (wait.title === 'MENU') return go(0);
    if (wait.title === 'COMMENCE COMBAT?') return go(1);
    return ' ';
  }
  const exit = wait.options.findIndex((o) => /EXIT|^END|COMBAT/.test(o));
  if (exit >= 0) return go(exit);
  if (wait.title === 'DISPLAY BATTLE?') return go(display ? 1 : 0);
  if (wait.options.length === 2 && wait.options[0] === 'NO' && wait.options[1] === 'YES') return go(0);
  return ' ';
}

function playFromTurn8(untilTurn: number): void {
  const orig = originalGame('defending', ['Q']);
  orig.watch('Q');
  orig.press(' ', ' ', ' ', ' ');
  const gl = new GameLockstep(orig, Module.NextTurn);
  const log: string[] = [];
  let reached = false;
  try {
    reached = gl.runUntilModule((m) => m === Module.Messages && gl.game.state.peek(TU) >= untilTurn, (wait, module) => {
      const key = simplePlayer(wait, module);
      log.push(`${String.fromCharCode(64 + module)} ${JSON.stringify(key)} at ${JSON.stringify(wait)}`);
      return key;
    }, MAX_KEYS);
  } finally {
    fs.writeFileSync('local/game.log', log.join(String.fromCharCode(10)));
  }
  expect(gl.stoppedAt, `the driver stopped at module ${gl.stoppedAt}`).toBeUndefined();
  expect(reached, `turn ${untilTurn} not reached in ${MAX_KEYS} keys`).toBe(true);
}

describe.skipIf(!have)('the game driver matches the original', () => {
  it(`from turn 8 to turn ${UNTIL_TURN}`, () => {
    display = false;
    useMap = false;
    playFromTurn8(UNTIL_TURN);
  }, 3_600_000);

  it(`a random player from turn 8 to turn ${RANDOM_TURN}`, () => {
    const orig = originalGame('defending', ['Q']);
    orig.watch('Q');
    orig.press(' ', ' ', ' ', ' ');
    const gl = new GameLockstep(orig, Module.NextTurn);
    const play = gamePlayer(prng(SEED), () => gl.game.state);
    const log: string[] = [];
    let reached = false;
    try {
      reached = gl.runUntilModule((m) => m === Module.Messages && gl.game.state.peek(TU) >= RANDOM_TURN, (wait, module) => {
        const key = play(wait, module);
        log.push(`${String.fromCharCode(64 + module)} ${JSON.stringify(key)} at ${JSON.stringify(wait)}`);
        return key;
      }, 100_000);
    } finally {
      fs.writeFileSync('local/game-random.log', log.join(String.fromCharCode(10)));
    }
    expect(gl.stoppedAt, `the driver stopped at module ${gl.stoppedAt}`).toBeUndefined();
    expect(reached).toBe(true);
  }, 7_200_000);

  it('with the battle display and the map view, from turn 8 to turn 10', () => {
    display = true;
    useMap = true;
    playFromTurn8(10);
  }, 3_600_000);
});

const haveOpening = !!loadOriginalDisks() && haveOriginalGame('opening');
const BOOT_TURNS = Number(process.env.GAME_BOOT_TURNS ?? 2);

describe.skipIf(!haveOpening)('the game driver from the opening menu, screens and all', () => {
  it(`a new scenario game (default options), ${BOOT_TURNS} turns`, () => {
    display = true;
    useMap = true;
    const orig = originalGame('opening');
    const gl = new GameLockstep(orig, Module.Opening, { screen: true, resumed: true });
    const log: string[] = [];
    let reached = false;
    try {
      let first: number | undefined;
      reached = gl.runUntilModule((m) => {
        if (m !== Module.Messages) return false;
        first ??= gl.game.state.peek(TU);
        return gl.game.state.peek(TU) >= first + BOOT_TURNS;
      }, (wait, module) => {
        // U: NEW GAME, then down to I) PLAY GAME.
        const key = wait.kind === 'menu' && wait.title === 'OPTIONS' ? (wait.selected === 8 ? ' ' : 'M')
          : module === Module.Opening ? ' ' : simplePlayer(wait, module);
        log.push(`${String.fromCharCode(64 + module)} ${JSON.stringify(key)} at ${JSON.stringify(wait)}`);
        return key;
      }, MAX_KEYS);
    } finally {
      fs.writeFileSync('local/game-boot.log', log.join(String.fromCharCode(10)));
    }
    expect(gl.stoppedAt, `the driver stopped at module ${gl.stoppedAt}`).toBeUndefined();
    expect(reached, `${BOOT_TURNS} turns not played`).toBe(true);
    expect(gl.screensCompared).toBeGreaterThan(log.length / 2);
    console.log(`${log.length} keys, ${gl.screensCompared} screens compared, modules: ${gl.trail.filter((t) => t.startsWith('[')).join('')}`);
  }, 3_600_000);
});
