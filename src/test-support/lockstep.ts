// Runs an engine module alongside the original game (headless), for differential tests.
//
// The engine module starts where the original starts it (same state block and RNDSEED);
// then both get the same keys. After every key the engine's RND is set to the seed the
// original had when it read the key (the original calls RND while it waits, so its
// sequence depends on timing). After each key, and when the module ends, the two state
// blocks must match byte for byte.

import { expect } from 'vitest';
import fs from 'node:fs';
// @ts-expect-error -- plain JavaScript tool module
import { writePng } from '../../tools/screenshot.mjs';
import { ApplesoftRnd } from '../engine/applesoft/rnd';
import type { Packed } from '../engine/applesoft/float';
import { StateBlock, STATE_BASE } from '../engine/state/block';
import type { KeyWait, ModuleContext } from '../engine/rules/context';
import type { SaveDisk } from '../engine/save/save-disk';
import { loadOriginalDisks } from './originals';
import type { OriginalGame } from './original-game';
import { enterModule, leaveBattleDisplay, loadMapTables, makeScreen } from '../engine/foundations';
import { rowBase } from '../engine/apple2-screen';

const disks = loadOriginalDisks();

/** A data file from whichever original disk has it. */
export const originalFile = (name: string) => {
  if (name.startsWith('scenario/')) return disks!.scenario.file(name.slice(9));
  for (const d of [disks!.gameFront, disks!.gameBack, disks!.scenario]) if (d.has(name)) return d.file(name);
  throw new Error(`no ${name} on the disks`);
};

/** A hi-res screen as rows of pixels (bit 7 of each byte, the colour bit, ignored). */
export function hiresRows(bytes: Uint8Array): number[][] {
  const rows: number[][] = [];
  for (let y = 0; y < 192; y++) {
    const base = (y & 7) * 0x400 + ((y >> 3) & 7) * 0x80 + (y >> 6) * 0x28;
    const row: number[] = [];
    for (let x = 0; x < 40; x++) for (let b = 0; b < 7; b++) row.push((bytes[base + x]! >> b) & 1);
    rows.push(row);
  }
  return rows;
}

/** Writes both screens to local/shots/ when they differ (engine.png, original.png). */
function dumpScreens(engine: Uint8Array, original: Uint8Array): void {
  fs.mkdirSync('local/shots', { recursive: true });
  writePng('local/shots/engine.png', hiresRows(engine));
  writePng('local/shots/original.png', hiresRows(original));
  fs.writeFileSync('local/shots/engine.bin', engine);
  fs.writeFileSync('local/shots/original.bin', original);
}

/** Where two hi-res screens differ, as text rows and columns (at most 12). */
export function screenDiff(a: Uint8Array, b: Uint8Array): string {
  const out: string[] = [];
  for (let row = 0; row < 24 && out.length < 12; row++) {
    for (let col = 0; col < 40 && out.length < 12; col++) {
      for (let line = 0; line < 8; line++) {
        const i = rowBase(row) - 0x2000 + line * 0x400 + col;
        if (a[i] !== b[i]) { out.push(`row ${row} col ${col}`); break; }
      }
    }
  }
  if (out.length) dumpScreens(a, b);
  return out.join(', ');
}

/** Addresses where two state blocks differ, as text (at most 20). */
export function stateDiff(a: StateBlock, b: StateBlock): string {
  const out: string[] = [];
  for (let i = 0; i < a.bytes.length && out.length < 20; i++) {
    if (a.bytes[i] !== b.bytes[i]) out.push(`$${(STATE_BASE + i).toString(16)}: ${a.bytes[i]} vs ${b.bytes[i]}`);
  }
  return out.join(', ');
}

export type ModuleStart = (ctx: ModuleContext) => Generator<KeyWait, number, number>;

export class Lockstep {
  private rnd: ApplesoftRnd;
  /** The main-memory addresses the engine read through `strayRead`. */
  readonly strayReads: number[] = [];
  readonly ctx: ModuleContext;
  private gen: Generator<KeyWait, number, number>;
  last: IteratorResult<KeyWait, number>;

  /**
   * `strayRead`: the engine reads main memory where the original reads it by mistake
   * (ModuleContext.strayRead), from the original's RAM as it is after the last key.
   */
  private swaps: number;
  /** The original's animation steps (module P animates its picture while it waits). */
  private calls?: { n: number };

  /** The engine's picture is stepped as often as the original's was. */
  private syncAnimation(): void {
    const sc = this.ctx.screen;
    const wait = this.last.done ? undefined : this.last.value;
    if (!sc || !this.calls || !wait || wait.kind !== 'space' || !wait.animate) return;
    while (sc.animationSteps < this.calls.n) wait.animate();
  }
  /** How many marked points were compared. */
  marks = 0;

  /**
   * `screen`: the engine draws on a screen (started as the original's), and the hi-res
   * screens must match too (except where the original asked for a disk, which the engine
   * leaves out).
   */
  constructor(readonly game: OriginalGame, start: ModuleStart, private readonly options: { strayRead?: boolean; screen?: boolean; battleDisplay?: boolean; animatePc?: number; saveDisk?: SaveDisk } = {}) {
    // DRAW.F's tables as they are in the original's memory (which WL.INIT is loaded varies).
    const tables = loadMapTables(game.ram().slice(0x0b00, 0x0d80), disks!.scenario.file('DRAW.F'));
    this.rnd = new ApplesoftRnd(game.seed());
    this.ctx = { state: game.state(), tables, rnd: () => this.rnd.next(), files: originalFile, saveDisk: options.saveDisk, originalBugs: true };
    if (options.screen) {
      const sc = makeScreen(this.ctx.state, game.ram());
      this.ctx.screen = sc;
      // A marked point: the original runs up to it, and the screens must match there.
      sc.onMark = (pc) => {
        game.runToPc(pc);
        this.marks++;
        expect(screenDiff(sc.hires(), game.ram().subarray(0x2000, 0x4000)), `at $${pc.toString(16)} (mark ${this.marks})`).toBe('');
      };
    }
    this.swaps = game.diskSwaps();
    if (options.animatePc !== undefined) this.calls = game.countPc(options.animatePc);
    if (options.strayRead) {
      this.ctx.strayRead = (addr) => {
        this.strayReads.push(addr);
        return game.ram()[addr]!;
      };
    }
    this.gen = start(this.ctx);
    this.last = this.gen.next();
  }

  /** When the engine's module has ended: the loader's work before the next module. */
  private loadNext(): void {
    if (!this.last.done) return;
    // (After the battle display, V5 loads the strategic tables back first.)
    if (this.options.battleDisplay) leaveBattleDisplay(this.ctx.state, originalFile, this.ctx.screen);
    enterModule(this.ctx.state, originalFile, this.last.value, this.ctx.screen);
  }

  private compare(stop: string, label: string): void {
    expect(stateDiff(this.ctx.state, this.game.state()), label).toBe('');
    const swaps = this.game.diskSwaps();
    this.syncAnimation();
    if (this.ctx.screen && swaps === this.swaps) {
      expect(screenDiff(this.ctx.screen.hires(), this.game.ram().subarray(0x2000, 0x4000)), `${label} (screen)`).toBe('');
    }
    this.swaps = swaps;
    if (stop === 'idle') expect(this.last.done, `${label}: the engine should be waiting for a key`).toBe(false);
    else expect(this.last.done, `${label}: the engine should have ended the module`).toBe(true);
  }

  /** Runs the original on to its next stop and checks the engine is in the same place. */
  check(label: string): void {
    const stop = this.game.run();
    this.loadNext();
    this.compare(stop, label);
  }

  /**
   * Presses a key in both, the original running only until its program counter reaches
   * `pc` (for an original that then never waits again, like S's GAME OVER loop).
   */
  pressTo(key: string, pc: number, label: string): void {
    this.game.type(key);
    this.game.runToPc(pc);
    this.rnd = new ApplesoftRnd(this.game.seedAtKey() as Packed);
    this.last = this.gen.next(key.charCodeAt(0));
    expect(stateDiff(this.ctx.state, this.game.state()), label).toBe('');
    if (this.ctx.screen) expect(screenDiff(this.ctx.screen.hires(), this.game.ram().subarray(0x2000, 0x4000)), `${label} (screen)`).toBe('');
  }

  /**
   * Presses a key in both. With a screen, the original runs only until it takes the key,
   * then the engine (whose marked points run the original up to them), then the original
   * runs on to its next stop.
   */
  press(key: string, label: string): void {
    if (this.ctx.screen && this.game.runUntilKeyTaken !== undefined) {
      this.game.type(key);
      if (this.game.runUntilKeyTaken()) {
        this.syncAnimation();
        this.rnd = new ApplesoftRnd(this.game.seedAtKey() as Packed);
        this.last = this.gen.next(key.charCodeAt(0));
        const stop = this.game.run();
        this.loadNext();
        this.compare(stop, label);
        return;
      }
      // (The key was not taken: the original runs on as for any key.)
      const stop = this.game.run();
      this.rnd = new ApplesoftRnd(this.game.seedAtKey() as Packed);
      this.last = this.gen.next(key.charCodeAt(0));
      this.loadNext();
      this.compare(stop, label);
      return;
    }
    const stop = this.game.press(key);
    this.rnd = new ApplesoftRnd(this.game.seedAtKey() as Packed);
    this.last = this.gen.next(key.charCodeAt(0));
    this.loadNext();
    this.compare(stop, label);
  }
}
