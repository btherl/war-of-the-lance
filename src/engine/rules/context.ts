// What every module works with, and helpers they share.

import type { StateBlock } from '../state/block';
import type { MapTablesApi, ScreenApi } from '../api';
import type { SaveDisk } from '../save/save-disk';
import type { FixSettings } from '../fixes';
import type { Side } from '../state/units';

/**
 * Reads a data file (or a module image) from the original disks: the game disk's, or the
 * scenario disk's when the name starts 'scenario/' (WL.INIT is on both, and differs). A plain
 * name the game disk lacks comes from the scenario disk (Q1.DAT, Q2.DAT and most P*n* are only
 * there; docs/rules/loader.md).
 */
export type FileSource = (name: string) => Uint8Array;

export interface ModuleContext {
  state: StateBlock;
  tables: MapTablesApi;
  /** RND(1). */
  rnd: () => number;
  /**
   * Comparison mode (GameOptions.comparison): the random stream the next draws come from,
   * by what is being decided (a battle by its turn, side and square; a unit's move by the
   * unit). The classic game has none: one stream, as the original.
   */
  rndKey?: (...key: (string | number)[]) => void;
  /** Comparison mode: a draw the original makes only while it waits for a key (see `pollRnd`). */
  rndPoll?: () => void;
  /**
   * The screen, when the original's output is wanted: the modules print and draw on it as
   * the original does (main memory below $C000; the state block is `state`).
   */
  screen?: ScreenApi;
  /** Text the original shows (messages, results), for the UI. */
  say?: (text: string) => void;
  /** The original disks' files, for modules that read their own DATA or data files. */
  files?: FileSource;
  /**
   * Main memory below $D000, for the few places where the original reads stray memory by
   * mistake (module Q's country lookup reads zero page: turn-start.md, the western Highlord
   * armies). Without it the engine does what the code intended; see the module's notes.
   */
  strayRead?: (addr: number) => number;
  /**
   * The stray reads that are USR(addr) (the language-card PEEK, DRAW.F's $199F) below
   * $D000: Q's country lookup, D's and K's phantom unit, J's intercepting fleet. The byte the
   * original reads there at that moment (the tests take it from the original as it runs); without it, `strayRead`.
   */
  usrRead?: (addr: number) => number;
  /**
   * Tests only: at a stray read the engine follows the original (with `usrRead` or
   * `strayRead`), works out the intended result too, and reports whether they differ
   * (docs/stray-reads.md).
   */
  strayImpact?: (site: string, differs: boolean) => void;
  /**
   * The bug fixes on, by group (fixes.ts; both on if unset): the player's Options. Each bug
   * site asks `fixed(ctx, id)`. (The stray reads are fixed by leaving out `strayRead`.)
   */
  fixes?: FixSettings;
  /**
   * Tests: keep every bug of the original that the remake can fix (other than the stray
   * reads, which follow `strayRead`), so the engine can be compared with the original.
   */
  originalBugs?: boolean;
  /** The save-game disk in the drive (module G); none, no disk. */
  saveDisk?: SaveDisk;
  /** The remake's addition: module U offers B) WHITESTONE HUMAN COMPUTER, and asks after a recall. */
  whitestoneOffered?: boolean;
  /** Module U's choice of who plays Whitestone (the Game keeps it; the state block does not). */
  setWhitestoneComputer?: (on: boolean) => void;
  /** The remake's addition: S's GAME OVER at the last turn offers C, to play on (status.md). */
  playOnOffered?: boolean;
  /** S's C at GAME OVER: module P, next, starts after its news (the Game keeps it). */
  playOn?: () => void;
}

/**
 * RND drawn while waiting for a key, its value unused (the original's key loops): in the
 * classic game a draw, in comparison mode none (the number of keys pressed would move the dice).
 */
export function pollRnd(ctx: Pick<ModuleContext, 'rnd' | 'rndPoll'>): void {
  if (ctx.rndPoll) ctx.rndPoll();
  else ctx.rnd();
}

/** What the original is waiting for. */
export type KeyWait =
  /** A menu: arrows (J K I M, or ←→↑↓) move, space chooses. */
  /**
   * A menu. `unit` and `at`, when given, are what the screen shows with it (the unit in the
   * panel, the cursor's square): module D's LOAD UNIT? and UNLOAD say which unit and square.
   * `side`, when given, is whose prompt it is: the side whose computer flag (UN+20+side)
   * the original checks before it skips the prompt (F's orders, J's player menus).
   */
  | { kind: 'menu'; title: string; options: readonly string[]; selected: number; unit?: number; at?: [number, number]; side?: Side }
  /**
   * PRESS <SPACE> TO CONTINUE. `animate`, when given, is one step of the picture the
   * original animates while it waits (module P), to be called again and again. `side`, as
   * for a menu, when the prompt belongs to one side. `playOn`: S's GAME OVER, where C plays on.
   */
  | { kind: 'space'; screen: string; animate?: () => void; side?: Side; playOn?: true }
  /**
   * A map cursor (modules D, E, K): direction keys move it, space chooses the square. `side`,
   * as for a menu, when it belongs to one side (E's deploying of a new ally's units).
   */
  | { kind: 'cursor'; prompt: string; x: number; y: number; side?: Side }
  /** A unit moving (module D): direction keys step, space ends the move. */
  | { kind: 'direction'; x: number; y: number }
  /**
   * A line being typed (INPUT, modules G and U): each key in turn, RETURN ending it (see
   * docs/rules/input.md, and src/rules/frame/input.ts, for the editing keys). `typed` is the
   * line so far.
   */
  | { kind: 'text'; prompt: string; typed: string }
  /** Any key (a pause in a listing), or the keys `prompt` names (module Z's 1–4). */
  | { kind: 'key'; screen: string; prompt?: string };

/** A module: yields when the original waits for a key, resumed with the key's code. */
export type Keys = Generator<KeyWait, number, number>;

/** The modules (the values a module POKEs into $09 for the loader). */
export enum Module {
  /** The full-map view (D's MAP option), which returns to D. */
  MapView = 0,
  Reinforcements = 1, // A
  ComputerTurn = 2, // B
  ComputerMoves = 3, // C
  Movement = 4, // D
  Diplomacy = 5, // E
  Combat = 6, // F
  Save = 7, // G
  Battle = 8, // H
  BattleDisplay = 9, // I
  Naval = 10, // J
  Subversion = 11, // K
  Messages = 16, // P
  NextTurn = 17, // Q
  Status = 19, // S
  Opening = 21, // U
  Quests = 23, // W
  Title = 25, // Y
  Setup = 26, // Z
}

/**
 * FOR i = from TO to: as in Applesoft (and the compiled code), the body always runs at
 * least once; NEXT adds 1 and stops when i passes the limit.
 */
export function basicFor(from: number, to: number, body: (i: number) => void | 'break'): void {
  for (let i = from; ; i++) {
    if (body(i) === 'break') return;
    if (i + 1 > to) return;
  }
}

/**
 * CALL 3552: draws a box on the text screen (DRAW.F → $FC00, code that lives in the
 * language card, inside the state block). Its side-drawing loop saves the column in Y by
 * patching its own LDY operand at $FCA7, so afterwards that state byte holds the box's
 * right column (the value POKEd into 903). The engine keeps that side effect.
 */
export function drawBox(state: StateBlock, right: number): void {
  state.poke(0xfca7, right);
}

/**
 * CALL 3483 ($1263): the tile code at (x, y), as DRAW.F computes the address (row × 70 +
 * column from $EDF8, 16 bits). Units carried as cargo have no square, and the modules read
 * a junk position for them; such squares read outside the map. The state block covers
 * $D000–$FFFF, and anything below it (program memory) reads as 0 here.
 */
export function tileCode(state: StateBlock, x: number, y: number): number {
  const addr = (0xedf8 + y * 70 + x) & 0xffff;
  // (Off the map the address can wrap below $D000: a stray read, StateBlock.memory.)
  return state.memory(addr) & 0x7f;
}
