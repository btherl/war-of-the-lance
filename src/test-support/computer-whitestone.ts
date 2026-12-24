// The reference for the computer Whitestone in the browser game: the original game, with
// Whitestone's computer flag (UN+21) set, plays Whitestone's turn with its own code (the
// computer Highlord's modules B and C, run for side 1). The frames are the text screens
// the original shows, each time a module starts, at each pause, and (B and C wait for no
// key) whenever the screen changed during a run, sampled as it goes: the text page, and
// the hi-res screen read back as text (what is shown, boxes and map squares included).

import fs from 'node:fs';
import { TU, UN } from '../engine/state/block';
import { hiresText } from './hires-text';
import { haveOriginalGame, originalGame, type ModuleName, type OriginalGame } from './original-game';

const MODULES: ModuleName[] = ['A', 'B', 'C', 'D', 'E', 'F', 'H', 'I', 'J', 'K', 'S', 'W'];

/** Stops (pauses and module starts) allowed before the run is given up. */
const STEPS = 200;

/** The screen is looked at once every this many instructions. */
const SAMPLE = 20_000;

export interface ComputerWhitestoneRun {
  /** The text screens, keyed "<module letter> <n>" in the order they were seen. */
  frames: Map<string, string[]>;
  /** The hi-res screen at each frame, read as text (`hiresText`), under the same keys. */
  hires: Map<string, string[]>;
  /** The state block and main memory ($0000-$BFFF) at each frame, under the same keys. */
  snapshots: Map<string, { state: Uint8Array; ram: Uint8Array }>;
  /** How many samples (of SAMPLE instructions) each frame stayed on screen: how long it showed. */
  samples: Map<string, number>;
  /** The side whose phase it was (TU+1) each time module B started. */
  bSides: number[];
  /** Whether the original was still waiting for a key to continue when the run ended. */
  endedWaiting: boolean;
  /** The original game, where the run ended. */
  game: OriginalGame;
}

let cached: ComputerWhitestoneRun | undefined;

/**
 * From the JUL/AUG 349 news (after the Silvanesti battle) with Whitestone made a computer
 * player, the original runs until Whitestone's movement phase and its combat are over (the
 * next turn's W starts), and every screen is recorded.
 */
export function computerWhitestoneRun(): ComputerWhitestoneRun | undefined {
  if (!haveOriginalGame('defendingResults')) return undefined;
  if (cached) return cached;
  const game = originalGame('defendingResults', MODULES);
  game.pokeState(UN + 21, 1);
  const frames = new Map<string, string[]>();
  const hires = new Map<string, string[]>();
  const samples = new Map<string, number>();
  const snapshots = new Map<string, { state: Uint8Array; ram: Uint8Array }>();
  const bSides: number[] = [];
  let module = '?';
  let n = 0;
  let last = '';
  const record = () => {
    const screen = game.screen();
    const text = screen.join('\n');
    if (text === last) {
      const key = `${module} ${n}`;
      samples.set(key, (samples.get(key) ?? 0) + 1);
      return;
    }
    last = text;
    const key = `${module} ${++n}`;
    frames.set(key, screen);
    hires.set(key, hiresText(game.ram().subarray(0x2000, 0x4000), game.state()));
    samples.set(key, 1);
    snapshots.set(key, { state: game.state().bytes.slice(), ram: game.ram().slice(0, 0xc000) });
    if (process.env.CW_DEBUG) fs.appendFileSync(process.env.CW_DEBUG, `--- ${key}\n${text}\n--- ${key} (hi-res)\n${hires.get(key)!.join('\n')}\n`);
  };
  // Looks at the screen as the original runs (B and C draw while they work, with no pause).
  const m = game.machine();
  const step = m.cpu.step.bind(m.cpu);
  let count = 0;
  m.cpu.step = () => { if (++count % SAMPLE === 0) record(); step(); };

  let stop = game.run();
  let phases = 0; // movement phases begun by B (a computer's) since the start
  for (let i = 0; i < STEPS; i++) {
    if (stop !== 'idle') {
      if (stop === 'W' && phases >= 2) break; // the next turn begins
      module = stop;
      last = ''; // a module's first screen is recorded even if it looks the same
      if (stop === 'B') { phases++; bSides.push(game.state().peek(TU + 1)); }
    }
    record();
    // W is an Applesoft program, "started" at every statement: watch it again only after
    // another module has run.
    if (stop !== 'idle') game.watch(...MODULES.filter((w) => w !== 'W' || stop !== 'W'));
    stop = stop === 'idle' ? game.press(' ') : game.run();
  }
  m.cpu.step = step;
  cached = { frames, hires, snapshots, samples, bSides, endedWaiting: game.runUntilKeyTaken(), game };
  return cached;
}

export const computerWhitestoneFrames = (): Map<string, string[]> | undefined => computerWhitestoneRun()?.frames;
