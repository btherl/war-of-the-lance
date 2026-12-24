// Who answers each key wait in the browser game: the human, the computer Whitestone, or
// nobody (an automatic key). No DOM here, so the rules can be tested alone.

import type { Game } from '../engine/game';
import { type KeyWait, Module } from '../engine/rules/context';
import { type StateBlock, TU, UN } from '../engine/state/block';
import { Side } from '../engine/state/units';
import type { Linger } from './settings';
import type { PauseLabel } from '../engine/api';

export type Players = { highlord: 'human' | 'computer'; whitestone: 'human' | 'computer' };

/** Who plays each side: the Highlord's computer flag is in the state, Whitestone's is the game's. */
export function playersOf(game: Pick<Game, 'state' | 'whitestoneComputer'>): Players {
  return {
    highlord: game.state.peek(UN + 20) !== 0 ? 'computer' : 'human',
    whitestone: game.whitestoneComputer ? 'computer' : 'human',
  };
}

// The modules whose prompts belong to the side moving. G (the save menu) is entered only
// from D's menu, so it is the mover's too.
const MOVER_MODULES = new Set<number>([Module.Movement, Module.Diplomacy, Module.Subversion, Module.Quests,
  Module.Reinforcements, Module.Save]);

/**
 * Whose prompt this is: the side the wait names (F's orders, J's menus, E's deploying), else the side moving
 * in the modules that belong to it, else nobody (battle displays, messages, status, the
 * opening and the map view).
 */
export function ownerOf(wait: KeyWait, module: number, s: StateBlock): Side | 'nobody' {
  // DISPLAY BATTLE? is a display choice, not a decision of a side: the human's when one plays,
  // else NO (autoKey: watching the battles adds little), never the AI's.
  if (wait.kind === 'menu' && wait.title === 'DISPLAY BATTLE?') return 'nobody';
  if ((wait.kind === 'menu' || wait.kind === 'space' || wait.kind === 'cursor') && wait.side !== undefined) return wait.side;
  if (MOVER_MODULES.has(module)) return s.peek(TU + 1) === 1 ? Side.Whitestone : Side.Highlord;
  return 'nobody';
}

/**
 * The status line while a pause of `module` plays, or undefined to leave it as it is. The
 * computer Highlord's objectives and moves (B and C) wait for no key, so without this the line
 * would still name the last wait, perhaps the computer Whitestone's.
 */
export function pauseStatus(module: number): string | undefined {
  return module === Module.ComputerTurn || module === Module.ComputerMoves ? 'The computer Highlord is playing.' : undefined;
}

/**
 * Who presses the keys for a prompt of this owner. The computer Highlord's prompts never
 * reach the UI (the original skips them), so one that did is answered automatically.
 */
export function answeredBy(owner: Side | 'nobody', p: Players): 'human' | 'ai' | 'auto' {
  if (owner === 'nobody') return p.highlord === 'human' || p.whitestone === 'human' ? 'human' : 'auto';
  if (owner === Side.Whitestone) return p.whitestone === 'computer' ? 'ai' : 'human';
  return p.highlord === 'computer' ? 'auto' : 'human';
}

/**
 * Who answers `wait` in `game` as it is now, with `players` playing (the computer Whitestone's
 * waits are the human's when `ai` is false: no computer Whitestone has joined).
 */
export function whoAnswers(wait: KeyWait, game: Pick<Game, 'state' | 'module' | 'whitestoneComputer'>, players: Players, ai: boolean): 'human' | 'ai' | 'auto' {
  // Without a computer Whitestone, the classic game: every key the human's.
  if (!game.whitestoneComputer) return 'human';
  // GAME OVER waits for ever: it stays on the screen, as for a human.
  if (wait.kind === 'space' && wait.screen === 'game over') return 'human';
  const who = answeredBy(ownerOf(wait, game.module, game.state), players);
  if (who === 'ai' && !ai) return 'human';
  // (A wait with no automatic key, such as a cursor, is left to whoever is at the keyboard.)
  if (who === 'auto' && !(wait.kind === 'space' || wait.kind === 'key' || wait.kind === 'menu')) return 'human';
  return who;
}

/**
 * The key for a wait nobody owns: space (a menu's choice is already highlighted), save
 * DISPLAY BATTLE? (NO, YES), answered NO: the cursor moved left (J) to it first, if need be.
 */
export function autoKey(wait: KeyWait): number {
  if (wait.kind === 'menu' && wait.title === 'DISPLAY BATTLE?') return wait.options[wait.selected] === 'NO' ? 32 : 74;
  if (wait.kind === 'space' || wait.kind === 'key' || wait.kind === 'menu') return 32;
  throw new Error(`no automatic key for a ${wait.kind} wait`);
}

const BATTLE_RESULTS = new Set(['losses', 'defender losses', 'attacker losses', 'naval losses']);

/**
 * What a wait of nobody's (or, without `wait`, a pause, `label` its PauseLabel) in `module`
 * shows, for the delays a game with no human adds (settings.ts): P's news, S's score screens,
 * H's, I's and J's battle results, W's quests (its champions and every pause, its messages),
 * E's new ally's units on the map; else nothing.
 */
export function lingerOf(module: number, wait?: KeyWait, label?: PauseLabel): Linger | undefined {
  if (module === Module.Quests) return 'quests';
  if (label === 'alliance') return 'alliance';
  if (!wait || wait.kind !== 'space') return undefined;
  if (module === Module.Messages) return 'news';
  if (module === Module.Status && (wait.screen === 'countries' || wait.screen === 'score')) return 'score';
  if (BATTLE_RESULTS.has(wait.screen)) return 'battle';
  return undefined;
}
