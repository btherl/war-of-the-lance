// Runs the engine's game driver alongside the original game (headless), module after
// module: both stop at each module start and at each key wait, their state blocks must
// match there, and both get the same keys (the engine's RND is set to the original's seed
// at each key, as in Lockstep).

import fs from 'node:fs';
import { expect } from 'vitest';
import { Game, type GameEvent } from '../engine/game';
import type { Packed } from '../engine/applesoft/float';
import { type KeyWait, Module } from '../engine/rules/context';
import { loadOriginalDisks } from './originals';
import { screenDiff, stateDiff } from './lockstep';
import { RdosSaveDisk, type SaveDisk } from '../engine/save/save-disk';
import { saveDiskDiff } from './save-disks';
// @ts-expect-error (a plain .mjs tool)
import { writePng } from '../../tools/screenshot.mjs';
import type { ModuleName, OriginalGame, Stop } from './original-game';
import { makeScreen } from '../engine/foundations';
import type { InitTable, ScreenApi as Screen } from '../engine/api';

const disks = loadOriginalDisks();

const WATCHED: ModuleName[] = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'P', 'Q', 'S', 'W'];
/** The Applesoft modules: watched only until they start (they would stop at each statement). */
const watchedIn = (running: string) => WATCHED.filter((m) => !((m === 'W' || m === 'G') && m === running));
/** S's endless loop after GAME OVER. */
const GAME_OVER_LOOP = 0x61f9;
const letter = (module: number) => String.fromCharCode(64 + module);

/** Which DRAW.F table file the original has at $0B00. */
function initIn(game: OriginalGame): InitTable {
  const ram = game.ram().slice(0x0b00, 0x0d80);
  const same = (f: Uint8Array) => f.every((b, i) => b === ram[i]);
  if (same(disks!.scenario.file('WL.INIT'))) return 'scenario';
  if (same(disks!.gameFront.file('WL.INIT'))) return 'game';
  if (same(disks!.gameFront.file('TAC.INIT'))) return 'tactical';
  throw new Error('unknown tables at $0B00');
}

/** A hi-res page's pixels, row by row (for writePng). */
function hiresRows(hires: Uint8Array): number[][] {
  return Array.from({ length: 192 }, (_, y) => {
    const base = (y & 7) * 0x400 + ((y >> 3) & 7) * 0x80 + (y >> 6) * 0x28;
    return Array.from({ length: 280 }, (_, x) => (hires[base + Math.floor(x / 7)]! >> (x % 7)) & 1);
  });
}

export class GameLockstep {
  readonly game: Game;
  private readonly gen: Generator<GameEvent, number, number>;
  private ev: IteratorResult<GameEvent, number>;
  private origStop: Stop;
  private swaps = 0;
  /** Every module start and key, for failure messages. */
  readonly trail: string[] = [];

  private readonly screen?: Screen;
  /** CALL 17000s (the news pictures' animation steps) the original has made. */
  private readonly animationCalls?: { n: number };
  /** Skip the first module start: the original is already waiting inside it. */

  /**
   * `orig` must be stopped at the start of module `module`, or (`resumed`) be waiting for
   * a key inside it (as in a save state), the engine starting it from its beginning.
   * `screen`: the hi-res screens must match too, at each key (not across disk prompts).
   */
  constructor(readonly orig: OriginalGame, module: number, options: { screen?: boolean; resumed?: boolean; saveDisk?: SaveDisk } = {}) {
    // (U is Applesoft at the same place as G: G is not watched while U runs.)
    orig.watch(...(module === Module.Opening ? watchedIn('G') : WATCHED));
    this.origStop = options.resumed ? 'idle' : letter(module) as Stop;
    const state = orig.state();
    if (options.screen) {
      this.screen = makeScreen(state, orig.ram());
      this.animationCalls = orig.countPc(0x4268);
      this.screenSwaps = orig.diskSwaps();
    }
    this.game = new Game(disks!, state, {
      module, seed: orig.seed() as Packed, init: initIn(orig),
      strayRead: (a) => {
        // ('page': DRAW.F's result pages read before this module wrote them.)
        this.countStray(a >= 0x0800 && a <= 0x09ff ? 'page' : 'ram');
        return orig.ram()[a]!;
      },
      strayImpact: (site, differs) => {
        const k = `${site} ${differs ? 'differs' : 'same'}`;
        this.impacts[k] = (this.impacts[k] ?? 0) + 1;
      },
      // The original's own read, made when it gets there (the engine runs ahead of it).
      usrRead: (a) => {
        const r = orig.nextUsrRead();
        if (r.addr !== a) throw new Error(`stray USR read: the engine reads $${a.toString(16)}, the original $${r.addr.toString(16)}`);
        this.usrReads++;
        this.countStray('usr');
        return r.v;
      },
      originalBugs: true,
      screen: this.screen, saveDisk: options.saveDisk,
    });
    state.stray = () => { this.countStray('junk'); return 0; };
    this.swaps = orig.diskSwaps();
    if (options.saveDisk instanceof RdosSaveDisk) {
      const engineDisk = options.saveDisk;
      this.origSaveDisk = engineDisk.image.slice();
      // The save disk comes out at the next disk prompt (G's end): its files must be the
      // engine's (the files, not the disk's layout: see docs/open-questions.md).
      orig.onDiskSwap = (image) => {
        if (!this.saveDiskIn) return;
        this.saveDiskIn = false;
        this.origSaveDisk = image();
        expect(saveDiskDiff(engineDisk.image, this.origSaveDisk), `the save disk's files; trail: ${this.trail.slice(-12).join(' ')}`)
          .toBe('');
        this.savesCompared++;
      };
    }
    this.gen = this.game.play();
    this.ev = this.gen.next(0);
    // Resumed: the engine runs the module from its start to its first wait, where the
    // original already is.
    if (options.resumed && !this.ev.done && this.ev.value.kind === 'module') this.ev = this.gen.next(0);
  }

  get done(): boolean {
    return !!this.ev.done;
  }

  /** What the engine waits for now (a key), after any module starts are checked. */
  get waiting(): KeyWait | undefined {
    this.sync();
    return this.ev.done ? undefined : (this.ev.value as KeyWait);
  }

  /** The module the engine ran into and can't run (when done). */
  get stoppedAt(): number | undefined {
    return this.ev.done ? this.ev.value : undefined;
  }

  /** The original's save disk (as it was when last taken out of its drive). */
  private origSaveDisk?: Uint8Array;
  private saveDiskIn = false;
  /** How many stray USR reads the original answered (ModuleContext.usrRead). */
  usrReads = 0;
  /**
   * Stray reads by module and kind: 'usr' (USR below $D000, ModuleContext.usrRead), 'ram'
   * (other main-memory reads outside DRAW.F's pages, answered from the original's memory
   * as it is when the engine asks), 'junk' (DRAW.F's map address past the state block:
   * StateBlock.memory, which gives 0).
   */
  readonly strays: Record<string, number> = {};
  /** Whether the original's result differed from the intended one, by site (strayImpact). */
  readonly impacts: Record<string, number> = {};

  private countStray(kind: string): void {
    const k = `${letter(this.game.module)} ${kind}`;
    this.strays[k] = (this.strays[k] ?? 0) + 1;
  }
  /** How many times the save disks' files were compared (after G). */
  savesCompared = 0;

  private screenSwaps = -1;
  /** How many times the screens were compared. */
  screensCompared = 0;

  private compare(label: string): void {
    expect(stateDiff(this.game.state, this.orig.state()), `${label}; trail: ${this.trail.slice(-12).join(' ')}`).toBe('');
    if (!this.screen) return;
    // Between modules the news pictures must have been stepped as often in both (the
    // engine is caught up only while it waits, so a step too many shows here).
    if (label.startsWith('at the start')) {
      expect(this.screen.animationSteps, `${label}: animation steps; trail: ${this.trail.slice(-12).join(' ')}`)
        .toBe(this.animationCalls!.n);
    }
    // The news pictures: step the engine's as often as the original's.
    const wait = this.ev.done || this.ev.value.kind === 'module' ? undefined : this.ev.value;
    if (wait?.kind === 'space' && wait.animate) while (this.screen.animationSteps < this.animationCalls!.n) wait.animate();
    const swaps = this.orig.diskSwaps();
    if (swaps === this.screenSwaps) {
      const diff = screenDiff(this.screen.hires(), this.orig.ram().subarray(0x2000, 0x4000));
      if (diff) {
        // For looking at: both screens as PNGs.
        writePng('local/mismatch-engine.png', hiresRows(this.screen.hires()));
        writePng('local/mismatch-original.png', hiresRows(this.orig.ram().subarray(0x2000, 0x4000)));
        fs.writeFileSync('local/mismatch-engine.bin', this.screen.hires());
        fs.writeFileSync('local/mismatch-original.bin', this.orig.ram().subarray(0x2000, 0x4000));
        fs.writeFileSync('local/mismatch-engine-ram.bin', this.screen.ram.subarray(0, 0xc000));
        fs.writeFileSync('local/mismatch-original-ram.bin', this.orig.ram().subarray(0, 0xc000));
      }
      const steps = this.animationCalls ? ` (animation steps: engine ${this.screen.animationSteps}, original ${this.animationCalls.n})` : '';
      expect(diff, `${label} (screen${steps}; local/mismatch-*.png); trail: ${this.trail.slice(-12).join(' ')}`).toBe('');
      this.screensCompared++;
    }
    this.screenSwaps = swaps;
  }

  /** Lines up module starts: both must reach the same module, with the same state. */
  private sync(): void {
    while (!this.ev.done && this.ev.value.kind === 'module') {
      const want = letter(this.ev.value.module);
      if (this.origStop === 'idle') this.origStop = this.orig.run();
      expect(this.origStop, `the original should start module ${want}; trail: ${this.trail.slice(-12).join(' ')}`).toBe(want);
      this.trail.push(`[${want}]`);
      this.compare(`at the start of ${want}`);
      // A disk prompt on the way: the original ran RND while it waited (the engine has
      // no such prompts), so the engine takes the original's seed.
      if (this.orig.diskSwaps() !== this.swaps) {
        this.swaps = this.orig.diskSwaps();
        this.game.reseed(this.orig.seed() as Packed);
        this.trail.push('(disk)');
      }
      this.origStop = 'idle'; // (it now runs on into the module)
      // W (Applesoft) would stop at each of its statements: not W while it runs.
      this.orig.watch(...watchedIn(want));
      this.ev = this.gen.next(0);
    }
    if (!this.ev.done) {
      if (this.origStop !== 'idle') {
        // The original stopped at a module start the engine has already passed: impossible.
        throw new Error(`the original is at module ${this.origStop}, the engine waits for a key`);
      }
    }
  }

  /**
   * Plays (with `player` choosing keys) until the next module to start satisfies `pred`,
   * and stops there, before it runs: both the engine and the original are at its start.
   * Also stops (false) at GAME OVER (`atGameOver`), the two compared there.
   */
  runUntilModule(pred: (module: number) => boolean, player: (wait: KeyWait, module: number) => string, maxKeys = 2000): boolean {
    for (let k = 0; k < maxKeys; k++) {
      // Line up module starts one at a time, stopping at the wanted one.
      while (!this.ev.done && this.ev.value.kind === 'module') {
        if (pred(this.ev.value.module)) {
          const want = letter(this.ev.value.module);
          if (this.origStop === 'idle') this.origStop = this.orig.run();
          expect(this.origStop).toBe(want);
          this.compare(`at the start of ${want}`);
          if (this.orig.diskSwaps() !== this.swaps) {
            this.swaps = this.orig.diskSwaps();
            this.game.reseed(this.orig.seed() as Packed);
          }
          return true;
        }
        const ev = this.ev;
        this.sync1();
        if (ev === this.ev) break;
      }
      if (this.ev.done || this.atGameOver) return false;
      if (this.ev.value.kind === 'module') continue;
      this.press(player(this.ev.value, this.game.module));
    }
    return false;
  }

  /** Lines up one module start. */
  private sync1(): void {
    if (this.ev.done || this.ev.value.kind !== 'module') return;
    const want = letter(this.ev.value.module);
    if (this.origStop === 'idle') this.origStop = this.orig.run();
    expect(this.origStop, `the original should start module ${want}; trail: ${this.trail.slice(-12).join(' ')}`).toBe(want);
    this.trail.push(`[${want}]`);
    this.compare(`at the start of ${want}`);
    if (this.orig.diskSwaps() !== this.swaps) {
      this.swaps = this.orig.diskSwaps();
      this.game.reseed(this.orig.seed() as Packed);
      this.trail.push('(disk)');
    }
    this.origStop = 'idle';
    this.orig.watch(...watchedIn(want));
    this.ev = this.gen.next(0);
  }

  /** Presses a key in both and checks the states. */
  press(key: string): void {
    this.sync();
    if (this.ev.done) throw new Error('the engine has stopped');
    // The original must be waiting for the key too.
    const stop = this.orig.run();
    expect(stop, `the original should wait for a key; trail: ${this.trail.slice(-12).join(' ')}`).toBe('idle');
    this.compare('before the key');
    this.trail.push(JSON.stringify(key));
    // G's PLACE SAVE-GAME DISK: the player puts it in the original's drive.
    const wait = this.ev.value;
    if (this.origSaveDisk && wait.kind === 'space' && wait.screen === 'place save-game disk') {
      this.orig.insertDisk(this.origSaveDisk.slice());
      this.saveDiskIn = true;
    }
    // P's wait loop (L574E) polls the keyboard, steps the picture, tests the key. The
    // original stops here just after a poll that found no key, so that pass's step is still
    // to come: the engine takes it now, before the key's own pass.
    if (wait.kind === 'space' && wait.animate) wait.animate();
    // The original takes the key, then the engine runs: at GAME OVER the original loops for
    // good without reading the keyboard (L61F9 in S), so it is run only that far.
    this.orig.type(key);
    const taken = this.orig.runUntilKeyTaken();
    if (taken) {
      this.game.reseed(this.orig.seedAtKey() as Packed);
      this.ev = this.gen.next(key.charCodeAt(0));
      if (this.atGameOver) {
        this.orig.runToPc(GAME_OVER_LOOP);
        this.origStop = 'idle';
        this.compare('at GAME OVER');
        return;
      }
      this.origStop = this.orig.run();
    } else {
      // (A key P never clears: it counted as polls meanwhile. Counted afresh, the original
      // stops just after a poll again, the pending step above still to come.)
      this.orig.machine().keyPolls = 0;
      this.origStop = this.orig.run();
      this.game.reseed(this.orig.seedAtKey() as Packed);
      this.ev = this.gen.next(key.charCodeAt(0));
    }
    if (!this.ev.done && this.ev.value.kind !== 'module' && this.origStop === 'idle') this.compare(`after ${JSON.stringify(key)}`);
  }

  /** Whether the engine shows GAME OVER (S's endless wait), where the game ends. */
  get atGameOver(): boolean {
    return !this.ev.done && this.ev.value.kind === 'space' && this.ev.value.screen === 'game over';
  }
}
