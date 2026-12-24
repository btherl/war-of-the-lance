// A game record: everything needed to play a browser game again exactly, headless. A game
// is decided by its RNDSEED, the save disk it started with (a saved game may be loaded from
// it) and the keys it took; the player's think time between keys comes from the seed too
// (Game's humanTiming). So the record keeps those, and a fingerprint of the state after the
// last key, which a replay must reach.

import type { Packed } from './applesoft/float';
import type { OriginalDisks } from '../original/rdos';
import type { KeyWait } from './rules/context';
import { Game, type GameEvent, type GameOptions } from './game';
import { RdosSaveDisk } from './save/save-disk';
import type { StateBlock } from './state/block';
import { TU } from './state/block';
import { LEGACY_FIXES } from './fixes';

export const RECORD_FORMAT = 'wotl-game-record';

export interface GameRecord {
  format: typeof RECORD_FORMAT;
  version: 1;
  /** When the game started (ISO time). */
  started: string;
  /** RNDSEED at boot. */
  seed: number[];
  /** The save disk as the game started, base64. */
  saveDisk: string;
  /** Every key the game took, in order (Apple key codes). */
  keys: number[];
  /** Played in comparison mode (GameOptions.comparison); absent, the classic game. */
  comparison?: true;
  /** The bug fixes on (GameOptions.fixes); absent, a game from before the options (LEGACY_FIXES). */
  fixes?: { core: boolean; rules: boolean };
  /** The game started at the title screen (module Y); absent, at the opening menu, as before the title screen existed. */
  title?: true;
  /** B) WHITESTONE was offered in the opening menu (GameOptions.whitestoneOffered); absent, not. */
  whitestone?: true;
  /** C at the last turn's GAME OVER plays on (GameOptions.playOnOffered); absent, not offered. */
  playOn?: true;
  /** A side's player chosen mid-game (Game.chooseWhitestone, chooseHighlord), each before key `key`; absent, none. */
  players?: PlayerChoice[];
  /** The turn after the last key, and the state's fingerprint then. */
  turn: number;
  stateHash: string;
}

/** One side's player chosen mid-game: `whitestone` or `highlord`, true for the computer. */
export type PlayerChoice = { key: number; whitestone?: boolean; highlord?: boolean };

/** FNV-1a over the state block: the fingerprint a replay must reach. */
export function hashState(s: StateBlock): string {
  let h = 0x811c9dc5;
  for (const b of s.bytes) h = Math.imul(h ^ b, 0x01000193) >>> 0;
  return h.toString(16).padStart(8, '0');
}

const toBase64 = (bytes: Uint8Array) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
export const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

/** Keeps a game's record as it is played: give it every key the game takes. */
export class GameRecorder {
  private readonly keys: number[] = [];
  private readonly players: PlayerChoice[] = [];
  private readonly started = new Date().toISOString();
  private readonly saveDisk: string;

  /** `fixes`: the game's bug fixes; none, LEGACY_FIXES (the studies' games, comparable with the earlier ones). */
  constructor(private readonly seed: Packed, saveDisk: Uint8Array, private readonly comparison = false,
    private readonly fixes?: { core: boolean; rules: boolean }, private readonly title = false,
    private readonly whitestone = false, private readonly playOn = false) {
    this.saveDisk = toBase64(saveDisk);
  }

  key(code: number): void {
    this.keys.push(code);
  }

  /** A side's player chosen mid-game, before the next key. */
  player(side: 'whitestone' | 'highlord', computer: boolean): void {
    this.players.push({ key: this.keys.length, [side]: computer });
  }

  /** The record so far, with `state` as the game is now. */
  record(state: StateBlock): GameRecord {
    return { format: RECORD_FORMAT, version: 1, started: this.started, seed: [...this.seed], saveDisk: this.saveDisk,
      keys: [...this.keys], ...(this.comparison ? { comparison: true as const } : {}), ...(this.fixes ? { fixes: { ...this.fixes } } : {}), ...(this.title ? { title: true as const } : {}), ...(this.whitestone ? { whitestone: true as const } : {}), ...(this.playOn ? { playOn: true as const } : {}), ...(this.players.length ? { players: this.players.map((p) => ({ ...p })) } : {}), turn: state.peek(TU), stateHash: hashState(state) };
  }
}

/** A record from its JSON, checked for its format. */
export function parseRecord(json: string): GameRecord {
  const r = JSON.parse(json) as Partial<GameRecord>;
  if (r.format !== RECORD_FORMAT || r.version !== 1 || !Array.isArray(r.keys) || !Array.isArray(r.seed) || typeof r.saveDisk !== 'string') {
    throw new Error('not a War of the Lance game record');
  }
  return r as GameRecord;
}

/**
 * A record's game, ready to play from the start (not yet given any key): the same game the
 * browser started, from the record's seed and save disk.
 */
export function recordedGame(record: GameRecord, disks: OriginalDisks, extra: Pick<GameOptions, 'use' | 'say'> = {}): Game {
  return Game.fromBoot(disks, record.seed as Packed, new RdosSaveDisk(fromBase64(record.saveDisk)),
    { humanTiming: true, comparison: !!record.comparison, fixes: record.fixes ?? LEGACY_FIXES, title: !!record.title, whitestone: !!record.whitestone, playOn: !!record.playOn, ...extra });
}

/** What a replay may add to a record's game (none of it changes the game the record plays). */
export interface ReplayExtra extends Pick<GameOptions, 'use' | 'say'> {
  /** Called at every event the game yields (module starts and waits), the last one after the last key too. */
  onEvent?: (game: Game, ev: GameEvent) => void;
}

/**
 * Plays a record again, headless: every key, in order, as the browser gave them.
 * `onKey(game, i, wait)` is called before key i (the game waiting for it), to look at the game.
 * `extra`: which code runs each module, what the game says, and a look at every event.
 */
export function replay(record: GameRecord, disks: OriginalDisks, onKey?: (game: Game, i: number, wait: KeyWait) => void, extra: ReplayExtra = {}): Game {
  const { onEvent, ...options } = extra;
  const game = recordedGame(record, disks, options);
  const gen = game.play();
  let ev = gen.next(0);
  if (!ev.done) onEvent?.(game, ev.value);
  for (let i = 0; i < record.keys.length; i++) {
    while (!ev.done && ev.value.kind === 'module') {
      ev = gen.next(0);
      if (!ev.done) onEvent?.(game, ev.value);
    }
    if (ev.done) throw new Error(`the game ended before key ${i} of ${record.keys.length}`);
    choosePlayers(record, game, i);
    onKey?.(game, i, ev.value as KeyWait);
    ev = gen.next(record.keys[i]!);
    if (!ev.done) onEvent?.(game, ev.value);
  }
  choosePlayers(record, game, record.keys.length);
  return game;
}

/** The players chosen mid-game before key `i` of `record`, chosen again in `game`. */
export function choosePlayers(record: GameRecord, game: Game, i: number): void {
  for (const p of record.players ?? []) {
    if (p.key !== i) continue;
    if (p.whitestone !== undefined) game.chooseWhitestone(p.whitestone);
    if (p.highlord !== undefined) game.chooseHighlord(p.highlord);
  }
}
