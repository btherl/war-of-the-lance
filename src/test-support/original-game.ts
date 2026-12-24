// Test helper: the original game running headless (tools/apple2.mjs), resumed from an
// AppleWin save state in the originals folder (local.config.json). Needs
// local/rom/apple2e-enhanced.bin (node tools/extract-rom.mjs). The headless machine has a
// read-only disk drive holding the disk the save state had inserted, so the game can load
// its modules; the computer Highlord's turns run to completion.

import fs from 'node:fs';
import path from 'node:path';
import type { Packed } from '../engine/applesoft/float';
import { StateBlock } from '../engine/state/block';
import { RdosDisk, type OriginalDisks } from '../original/rdos';
import { loadOriginalDisks } from './originals';
// @ts-expect-error -- plain JavaScript tool module
import { Apple2 } from '../../tools/apple2.mjs';

const ROM = 'local/rom/apple2e-enhanced.bin';

/** The save states (all from a new scenario game, default options, except where noted). */
export const SAVES = {
  /**
   * Whitestone's movement phase in a scenario game in progress (the first save). It was
   * Warlanc1.aws.yaml until AppleWin overwrote it (its name for a state saved on exit); rebuilt
   * from local/state1.
   */
  whitestoneMoving: 'Warlance_Earlier_Game_Whitestone_Moving.aws.yaml',
  /** The opening news screen, MAY/JUN 349. */
  intro: 'Warlance_New_Scenario_Intro.aws.yaml',
  highlordQuest: 'Warlance_New_Scenario_Highlord_Quest.aws.yaml',
  whitestoneQuest: 'Warlance_New_Scenario_Whitestone_Quest.aws.yaml',
  /** The start of Whitestone's first movement phase. */
  whitestoneMovingStart: 'Warlance_New_Scenario_Whitestone_Movement_Phase.aws.yaml',
  /** The computer Highlord's turn, before it sets objectives. */
  highlordObjectives: 'Warlance_New_Scenario_Highlord_Setting_Objectives.aws.yaml',
  /** The computer Highlord's turn, just after it starts moving. */
  highlordMoving: 'Warlance_New_Scenario_Highlord_Moving.aws.yaml',
  /** A Highlord attack in Silvanesti: Whitestone chooses its response. */
  defending: 'Warlance_Defending_Highlord_Attack.aws.yaml',
  /** After that battle: the JUL/AUG 349 news screen. */
  defendingResults: 'Warlance_Defending_Highlord_Attack_Results.aws.yaml',
  /** The opening menu (module U): NEW GAME / SAVED GAME, just after boot. */
  opening: 'Warlance_Newgame_Savedgame_Choice.aws.yaml',
  /** The opening menu after choosing SAVED GAME: INSERT SSI SAVED GAME DISKETTE. */
  openingSaved: 'Warlance_After_Savegame_Choice.aws.yaml',
} as const;

export type SaveName = keyof typeof SAVES;

function savePath(save: SaveName): string | undefined {
  if (!fs.existsSync('local.config.json')) return undefined;
  const config = JSON.parse(fs.readFileSync('local.config.json', 'utf8'));
  const p = `${config.originalsDir}/${SAVES[save]}`;
  return fs.existsSync(p) ? p : undefined;
}

export const haveOriginalGame = (save: SaveName = 'whitestoneMoving') =>
  fs.existsSync(ROM) && savePath(save) !== undefined;

/** DRAW.F's USR routine ($199F): its LDA ($A1),Y, with the address at $A1/$A2. */
const USR_READ = 0x19ab;

/** The modules a test can stop at, and the disk each is on (G and W are Applesoft). */
export type ModuleName = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H' | 'I' | 'J' | 'K' | 'P' | 'Q' | 'S' | 'U' | 'W';
const MODULE_DISK: Record<ModuleName, keyof OriginalDisks> = {
  A: 'gameFront', B: 'gameBack', C: 'gameBack', D: 'gameBack', E: 'gameFront', F: 'gameBack', G: 'gameFront', H: 'gameBack',
  I: 'gameFront', J: 'gameBack', K: 'gameFront', P: 'scenario', Q: 'scenario', S: 'gameFront',
  U: 'scenario', W: 'gameFront',
};

/** Where the original stopped: waiting for a key, or at the start of a watched module. */
export type Stop = 'idle' | ModuleName;

export interface OriginalGame {
  /**
   * Types keys (characters or key codes), each run until the game waits for more or a
   * watched module starts. Returns where the last one stopped.
   */
  press(...keys: (string | number)[]): Stop;
  /** Runs on (without keys) until the game waits for a key or a watched module starts. */
  run(): Stop;
  /** Modules to stop at when they start (the engine can only start at a module start). */
  watch(...modules: ModuleName[]): void;
  state(): StateBlock;
  /** Writes a byte of the game-state block. */
  pokeState(addr: number, value: number): void;
  /** An independent copy of the game in its current state. */
  clone(): OriginalGame;
  screen(): string[];
  /** RNDSEED when the last key was read. */
  seedAtKey(): Packed;
  /** RNDSEED now. */
  seed(): Packed;
  /** Main memory (for reading a module's variables while debugging). */
  ram(): Uint8Array;
  /** Records writes to `addr` (with the PC of the next instruction), for debugging. */
  watchWrites(addr: number): { pc: number; v: number }[];
  /** Runs until the program counter reaches `addr` (a breakpoint, for debugging). */
  runToPc(addr: number, maxSteps?: number): void;
  /** Types a key without running (then `runToPc` to follow what the game does with it). */
  type(key: string | number): void;
  /** Runs until the game has taken the key typed (cleared the strobe); false if it didn't. */
  runUntilKeyTaken(): boolean;
  /** How many disk prompts have been answered (the original runs RND while it waits). */
  diskSwaps(): number;
  /** Called at each disk prompt, before the disk is swapped (`image`: the one taken out). */
  onDiskSwap?: (image: () => Uint8Array) => void;
  /** Counts from now on how often the program counter reaches `addr`. */
  countPc(addr: number): { n: number };
  /**
   * Runs on to the next USR(addr) below $D000 (a stray read: DRAW.F's USR routine reads at
   * $19AB) and returns its address and the byte there now. For the engine's `usrRead`.
   */
  nextUsrRead(maxSteps?: number): { addr: number; v: number };
  /** Puts a disk image (140 KB .DSK) in drive 1. */
  insertDisk(image: Uint8Array): void;
  /** The disk in drive 1 as a .DSK image, with what the game has written to it. */
  diskImage(): Uint8Array;
  /** The drive's nibble tracks (for debugging disk writes). */
  diskTracks(): Uint8Array[] | null;
  /** The headless Apple itself (tools/apple2.mjs), for debugging. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  machine(): any;
  /** The 6502 (pc, sp, a, x, y), for debugging. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  cpu(): any;
}

/**
 * The original game, resumed from a save state and run until it waits for a key (or a
 * watched module starts). When the game asks for another disk ("INSERT … DISK"), the disk
 * is swapped and space pressed automatically.
 */
export function originalGame(save: SaveName = 'whitestoneMoving', watch: ModuleName[] = []): OriginalGame {
  const m = new Apple2(new Uint8Array(fs.readFileSync(ROM)), savePath(save)!);
  const game = wrap(m, [...watch]);
  game.run(); // the computer Highlord's turn takes ~140M instructions
  return game;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function wrap(m: any, watch: ModuleName[]): OriginalGame {
  const disks = loadOriginalDisks()!;
  const images = diskImages();
  let watched = watch;
  let swaps = 0;
  const run = (): Stop => {
    // The space typed at a disk prompt is not a player's key: keep the seed of the last one.
    let keySeed: number[] | undefined;
    const done = (stop: Stop): Stop => {
      if (keySeed) m.seedAtKey = keySeed;
      return stop;
    };
    for (;;) {
      const r = m.runUntilIdleOrModule(watched.map((w) => (w === 'W'
        ? { txttab: 19100 } // W is an Applesoft program, run at 19100
        : w === 'G' || w === 'U' ? { txttab: 16384 } // G and U too, at 16384
        : { image: disks[MODULE_DISK[w]].file(w), base: w === 'P' ? 19100 : 0x4000 })));
      if (r !== 'idle') return done(watched[r]!);
      // (Only the game's own disk prompts: G's INIT DISK says INSERT BLANK DISK.)
      const prompt = (m.screen() as string[]).find((l) => /INSERT (FRONT|BACK)SIDE OF (GAME|SCENARIO) DISK/.test(l));
      if (!prompt) return done('idle');
      keySeed ??= m.seedAtKey;
      game.onDiskSwap?.(() => m.diskImage());
      const want = prompt.includes('SCENARIO') ? 'scenario' : prompt.includes('BACKSIDE') ? 'gameBack' : 'gameFront';
      m.insertDisk(images[want]);
      swaps++;
      m.type(' ');
    }
  };
  const game: OriginalGame = {
    press(...keys) {
      let stop: Stop = 'idle';
      for (const k of keys) { m.type(k); stop = run(); }
      return stop;
    },
    run,
    watch(...modules) { watched = modules; },
    state: () => new StateBlock(m.stateBlock()),
    pokeState: (addr, v) => m.pokeState(addr, v),
    clone: () => wrap(m.clone(), [...watched]),
    screen: () => m.screen(),
    seedAtKey: () => m.seedAtKey,
    seed: () => m.rndSeed(),
    ram: () => m.ram,
    watchWrites(addr) {
      m.writeWatch = { addr, hits: [] };
      return m.writeWatch.hits;
    },
    runToPc(addr, maxSteps = 200_000_000) {
      for (let n = 0; n < maxSteps; n++) {
        m.cpu.step();
        if (m.cpu.pc === addr) return;
      }
      throw new Error(`did not reach $${addr.toString(16)}`);
    },
    type: (k) => m.type(k),
    nextUsrRead(maxSteps = 50_000_000) {
      const at = () => m.cpu.pc === USR_READ && (m.ram[0xa1] | (m.ram[0xa2] << 8)) < 0xd000;
      if (at()) m.cpu.step();
      for (let n = 0; n < maxSteps; n++) {
        if (at()) {
          const addr = m.ram[0xa1] | (m.ram[0xa2] << 8);
          return { addr, v: m.ram[addr] };
        }
        m.cpu.step();
      }
      throw new Error('the original made no stray USR read');
    },
    runUntilKeyTaken: () => m.runUntilKeyTaken(),
    diskSwaps: () => swaps,
    insertDisk: (image) => m.insertDisk(image),
    diskImage: () => m.diskImage(),
    diskTracks: () => m.disk.tracks,
    machine: () => m,
    cpu: () => m.cpu,
    countPc(addr) {
      const c = { n: 0 };
      const step = m.cpu.step.bind(m.cpu);
      m.cpu.step = () => { if (m.cpu.pc === addr) c.n++; step(); };
      return c;
    },
  };
  return game;
}

/** The raw disk images, by role. */
export function diskImages(): Record<keyof OriginalDisks, Uint8Array> {
  const config = JSON.parse(fs.readFileSync('local.config.json', 'utf8'));
  const all = [config.disks.disk1, config.disks.disk2, config.disks.disk3]
    .map((f: string) => new Uint8Array(fs.readFileSync(path.join(config.originalsDir, f))));
  const find = (marker: string) => all.find((img) => new RdosDisk(img).has(marker))!;
  return { scenario: find('SCEN.DAT'), gameFront: find('COMBAT.SHP'), gameBack: find('MENU.DAT') };
}
