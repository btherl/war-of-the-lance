// Runs the original to the start of a module through a chain of engine modules in
// lockstep (each checked on the way), for tests of later modules.

import { type ModuleName, type OriginalGame, originalGame } from './original-game';
import { Lockstep, type ModuleStart } from './lockstep';
import { Module } from '../engine/rules/context';
import { moduleStart } from '../engine/modules';

/** Q, P and S, as the module table gives them (each started as from the module before). */
const startTurn: ModuleStart = (ctx) => moduleStart(Module.NextTurn)!(ctx, { fromMap: false, afterNews: false });
const turnMessages: ModuleStart = (ctx) => moduleStart(Module.Messages)!(ctx, { fromMap: false, afterNews: false });
const statusPhase: ModuleStart = (ctx) => moduleStart(Module.Status)!(ctx, { fromMap: false, afterNews: false });
/** W, A, K and E, as the module table gives them. */
const questPhase: ModuleStart = (ctx) => moduleStart(Module.Quests)!(ctx, { fromMap: false, afterNews: false });
const reinforcementPhase: ModuleStart = (ctx) => moduleStart(Module.Reinforcements)!(ctx, { fromMap: false, afterNews: false });
const subversionPhase: ModuleStart = (ctx) => moduleStart(Module.Subversion)!(ctx, { fromMap: false, afterNews: false });
const diplomacyPhase: ModuleStart = (ctx) => moduleStart(Module.Diplomacy)!(ctx, { fromMap: false, afterNews: false });
/** B and C, as the module table gives them. */
const computerObjectives: ModuleStart = (ctx) => moduleStart(Module.ComputerTurn)!(ctx, { fromMap: false, afterNews: false });
const computerMoves: ModuleStart = (ctx) => moduleStart(Module.ComputerMoves)!(ctx, { fromMap: false, afterNews: false });

/** Runs each [module, modules to stop at, keys] in lockstep. */
export function runChain(game: OriginalGame, chain: [ModuleStart, ModuleName[], string[]][]): void {
  for (const [start, next, keys] of chain) {
    const ls = new Lockstep(game, start);
    game.watch(...next);
    ls.check(`${start.name}: first stop`);
    let k = 0;
    while (!ls.last.done) ls.press(keys[k]!, `${start.name}: key ${++k}`);
  }
}

/**
 * The original at the start of module S on turn 8: from the `defending` save, the end of
 * the Silvanesti battle, then Q, P, the Highlord's W A K E and the human Whitestone's.
 */
export function atStatus(): OriginalGame {
  const game = originalGame('defending', ['Q']);
  game.watch('Q');
  game.press(' ', ' ', ' ', ' ');
  game.watch('P');
  runChain(game, [
    [startTurn, ['P'], []],
    [turnMessages, ['W'], Array(6).fill(' ')],
    [questPhase, ['A'], []],
    [reinforcementPhase, ['K'], []],
    [subversionPhase, ['E'], []],
    [diplomacyPhase, ['W'], []],
    [questPhase, ['A'], Array(20).fill(' ')],
    [reinforcementPhase, ['K'], Array(80).fill(' ')],
    [subversionPhase, ['E'], ['K', 'K', 'K', ' ']],
    [diplomacyPhase, ['S'], ['K', 'K', 'K', ' ', 'K', 'K', 'K', 'K', ' ']],
  ]);
  return game;
}

/**
 * The original at the start of a side's quest phase (module W) on turn 8: the human
 * Whitestone's, or (`side` 0) the computer Highlord's.
 */
export function atQuests(side: 0 | 1 = 1): OriginalGame {
  const game = originalGame('defending', ['Q']);
  game.watch('Q');
  game.press(' ', ' ', ' ', ' ');
  game.watch('P');
  runChain(game, [
    [startTurn, ['P'], []],
    [turnMessages, ['W'], Array(6).fill(' ')],
  ]);
  if (side === 0) return game;
  runChain(game, [
    [questPhase, ['A'], []],
    [reinforcementPhase, ['K'], []],
    [subversionPhase, ['E'], []],
    [diplomacyPhase, ['W'], []],
  ]);
  return game;
}

/**
 * The original at the start of a side's reinforcements (module A) on turn 8: the human
 * Whitestone's, or (`side` 0) the computer Highlord's.
 */
export function atReinforcements(side: 0 | 1 = 1): OriginalGame {
  const game = originalGame('defending', ['Q']);
  game.watch('Q');
  game.press(' ', ' ', ' ', ' ');
  game.watch('P');
  runChain(game, [
    [startTurn, ['P'], []],
    [turnMessages, ['W'], Array(6).fill(' ')],
    [questPhase, ['A'], []],
  ]);
  if (side === 0) return game;
  runChain(game, [
    [reinforcementPhase, ['K'], []],
    [subversionPhase, ['E'], []],
    [diplomacyPhase, ['W'], []],
    [questPhase, ['A'], Array(20).fill(' ')],
  ]);
  return game;
}

/**
 * The original at the start of a side's subversion phase (module K) on turn 8: the human
 * Whitestone's, or (`side` 0) the computer Highlord's.
 */
export function atSubversion(side: 0 | 1 = 1): OriginalGame {
  const game = originalGame('defending', ['Q']);
  game.watch('Q');
  game.press(' ', ' ', ' ', ' ');
  game.watch('P');
  runChain(game, [
    [startTurn, ['P'], []],
    [turnMessages, ['W'], Array(6).fill(' ')],
    [questPhase, ['A'], []],
    [reinforcementPhase, ['K'], []],
  ]);
  if (side === 0) return game;
  runChain(game, [
    [subversionPhase, ['E'], []],
    [diplomacyPhase, ['W'], []],
    [questPhase, ['A'], Array(20).fill(' ')],
    [reinforcementPhase, ['K'], Array(80).fill(' ')],
  ]);
  return game;
}

/**
 * The original at the start of a side's diplomacy (module E) on turn 8: the human
 * Whitestone's, or (`side` 0) the computer Highlord's.
 */
export function atDiplomacy(side: 0 | 1 = 1): OriginalGame {
  const game = originalGame('defending', ['Q']);
  game.watch('Q');
  game.press(' ', ' ', ' ', ' ');
  game.watch('P');
  runChain(game, [
    [startTurn, ['P'], []],
    [turnMessages, ['W'], Array(6).fill(' ')],
    [questPhase, ['A'], []],
    [reinforcementPhase, ['K'], []],
    [subversionPhase, ['E'], []],
  ]);
  if (side === 0) return game;
  runChain(game, [
    [diplomacyPhase, ['W'], []],
    [questPhase, ['A'], Array(20).fill(' ')],
    [reinforcementPhase, ['K'], Array(80).fill(' ')],
    [subversionPhase, ['E'], ['K', 'K', 'K', ' ']],
  ]);
  return game;
}

/** The original at the start of the computer Highlord's turn (module B) on turn 8. */
export function atComputerTurn(): OriginalGame {
  const game = atStatus();
  runChain(game, [[statusPhase, ['D', 'B'], [' ', ' ']]]);
  return game;
}

/**
 * The original at the start of the human Whitestone's movement (module D) on turn 8. The
 * Highlord has the initiative: the original plays the computer's turn by itself, and
 * space answers each prompt of its battles.
 */
export function atMovement(): OriginalGame {
  const game = atStatus();
  runChain(game, [[statusPhase, ['D', 'B'], [' ', ' ']]]);
  game.watch('D');
  let stop = game.run();
  for (let n = 0; stop !== 'D'; n++) {
    if (n > 300) throw new Error('module D did not start');
    stop = game.press(' ');
  }
  return game;
}

/** The original at the start of module J after the computer Highlord's turn 8. */
export function atNaval(): OriginalGame {
  const game = atComputerTurn();
  game.watch('C');
  new Lockstep(game, computerObjectives, { strayRead: true }).check('B');
  game.watch('J');
  new Lockstep(game, computerMoves, { strayRead: true }).check('C');
  return game;
}
