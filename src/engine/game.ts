// The game driver: runs the original's modules in turn, as the loaders V1–V6 do, with what
// the original keeps outside the 12 KB state block: RNDSEED and which DRAW.F table file is
// loaded at $0B00 (it changes after a battle display).
//
// `play()` is a generator: it yields what the game waits for (a key) and, at each module
// start, a `module` event (resumed with any value), which lets tests line it up with the
// original and lets a UI show the phase.

import { ApplesoftRnd } from './applesoft/rnd';
import type { Packed } from './applesoft/float';
import { StateBlock, TU, UN } from './state/block';
import { KeyedRnd, type KeyedRndState } from './keyed-rnd';
import type { OriginalDisks } from '../original/rdos';
import { type FileSource, type KeyWait, type Keys, Module, type ModuleContext } from './rules/context';
import { moduleStart, type ModuleUse } from './modules';
import type { FixSettings } from './fixes';
import { RdosSaveDisk, type SaveDisk } from './save/save-disk';
import { boot, enterMapView, enterModule, leaveBattleDisplay, loadMapTables, makeScreen, recall } from './foundations';
import type { InitTable, MapTablesApi as MapTables, ScreenApi as Screen } from './api';

/** A module start: the module's number (the value POKEd into $09). */
export interface ModuleEvent {
  kind: 'module';
  module: number;
}

export type GameEvent = KeyWait | ModuleEvent;

/**
 * A game at a module start (`Game.checkpoint`): everything `Game.play()` needs to carry on from
 * there, copied, so that it can be resumed any number of times (`Game.fromCheckpoint`).
 */
export interface Checkpoint {
  /** The module about to start, and how the loader came to it. */
  module: number;
  fromMap: boolean;
  afterNews: boolean;
  /** The 12 KB state block. */
  state: Uint8Array;
  /** The screen: main memory $0000–$BFFF and the fields kept beside it; none, no display. */
  screen?: { ram: Uint8Array; textMode: boolean; animationSteps: number; clears: number };
  /** RNDSEED, and the draws so far. */
  seed: Packed;
  draws: number;
  /** Comparison mode's streams (KeyedRnd.save). */
  keyed?: KeyedRndState;
  /** The think-time generator's state, and whether it has been seeded yet. */
  think: { state: number; seeded: boolean };
  init: InitTable;
  mapMode: number;
  whitestoneComputer: boolean;
  /** The players chosen mid-game, waiting for the next turn's start. */
  whitestoneNext?: boolean;
  highlordNext?: boolean;
  /** The save disk in the drive (a copy). */
  saveDisk?: SaveDisk;
  /** The game's options, less what is rebuilt or given anew on resuming (the screen, the save disk, `use`, `say`). */
  options: Omit<GameOptions, 'screen' | 'saveDisk' | 'use' | 'say'>;
}

/** A copy of a save disk, so that a resumed game's saves leave the checkpoint's alone (a disk with no image, e.g. NO_DISK, is shared). */
const copyDisk = (d?: SaveDisk) => (d instanceof RdosSaveDisk ? new RdosSaveDisk(d.image.slice()) : d);

export interface GameOptions {
  /** The module to start at (its loader's work is assumed done). */
  module: number;
  /** RNDSEED. */
  seed: Packed;
  /** The DRAW.F table file at $0B00. */
  init?: InitTable;
  /** Main memory, for the original's stray reads (ModuleContext.strayRead). */
  strayRead?: (addr: number) => number;
  /** The original's stray USR reads (ModuleContext.usrRead). */
  usrRead?: (addr: number) => number;
  /** Tests: ModuleContext.strayImpact. */
  strayImpact?: (site: string, differs: boolean) => void;
  /**
   * Draw RND while the player thinks, as the original's key loops do (the browser turns
   * this on). Off, each key wait draws only what the module port draws, as the tests that
   * follow the original need (they take the original's seed at every key).
   */
  humanTiming?: boolean;
  /**
   * Comparison mode, for studies comparing strategies (keyed-rnd.ts): no
   * think time, and keyed random streams instead of Applesoft's RND, so what a change didn't
   * touch draws the same numbers in both games. Not the classic game.
   */
  comparison?: boolean;
  /** The bug fixes on, by group (ModuleContext.fixes; both on if unset). */
  fixes?: FixSettings;
  /**
   * The screen's RAM stands in for the original's main memory (core fixes off): each
   * module's code is loaded into it as the loaders do, after their data, for the stray reads.
   */
  memoryStandIn?: boolean;
  /** Tests: ModuleContext.originalBugs. */
  originalBugs?: boolean;
  say?:(text: string) => void;
  /** A module of a test's own, or the test-only `differ` (modules.ts); unset, the rules code. */
  use?: ModuleUse;
  /** The screen the modules draw on (main memory as the original has it); none, no display. */
  screen?: Screen;
  /** The save-game disk in the drive (module G). */
  saveDisk?: SaveDisk;
  /** The remake's addition: the opening menu offers B) WHITESTONE HUMAN COMPUTER (and asks after a recall). */
  whitestoneOffered?: boolean;
  /** The remake's addition: the last turn's GAME OVER offers C, to play on (docs/rules/status.md). */
  playOnOffered?: boolean;
}

/**
 * How often the original calls RND while it waits for a key, per second (measured on the
 * headless //e): about 220 in the compiled modules' key loops (D 232, F 208, Y 232; Z 139,
 * six a pass), about 45 in the Applesoft ones (U, W), and none while P animates its
 * pictures, during INPUT, or in G.
 */
export function rndPassesPerSecond(module: number, wait: KeyWait): number {
  if (wait.kind === 'text') return 0;
  if (module === Module.Messages || module === Module.Save) return 0;
  if (module === Module.Opening || module === Module.Quests) return 45;
  if (module === Module.Setup) return 139;
  return 220;
}

export class Game {
  readonly rnd: ApplesoftRnd;
  /** RND draws so far, Applesoft's or comparison mode's keyed streams, think time included. */
  draws = 0;
  /** Comparison mode's streams. */
  private readonly keyed?: KeyedRnd;
  init: InitTable;
  module: number;
  /** $0370: the map display D shows (MAP switches it; the original loads tiles N or O). */
  mapMode = 0;
  /** Who plays Whitestone, chosen in the opening (not in the state block: UN+21 stays 0). */
  whitestoneComputer = false;
  /** Who plays Whitestone from the next turn, when chosen mid-game: module Q's start hands over. */
  whitestoneNext?: boolean;
  /** P next starts after its news: the game played on from S's GAME OVER (docs/rules/status.md). */
  private afterNews = false;
  /** Who plays the Highlord from the next turn, when chosen mid-game (its flag, UN+20, set as module Q starts). */
  highlordNext?: boolean;
  readonly screen?: Screen;
  /** At a module event (play() has yielded it): how the loader came to the module, for a checkpoint. */
  private atStart?: { fromMap: boolean; afterNews: boolean };
  /** D again after the full-map view when play() begins (a game resumed there). */
  private resumeFromMap = false;
  private tables: MapTables;
  private readonly files: FileSource;

  constructor(private readonly disks: OriginalDisks, readonly state: StateBlock, private readonly options: GameOptions) {
    this.rnd = new ApplesoftRnd(options.seed);
    if (options.comparison) this.keyed = new KeyedRnd(options.seed);
    this.init = options.init ?? 'scenario';
    this.module = options.module;
    this.screen = options.screen;
    if (this.screen) this.mapMode = this.screen.peek(880);
    this.files = (name) => {
      if (name.startsWith('scenario/')) return disks.scenario.file(name.slice(9));
      for (const d of [disks.gameFront, disks.gameBack, disks.scenario]) if (d.has(name)) return d.file(name);
      throw new Error(`no ${name} on the disks`);
    };
    this.tables = this.loadTables();
  }

  /** DRAW.F's tables as they are now (for the computer player's map reading). */
  get mapTables(): MapTables {
    return this.tables;
  }

  /** DRAW.F's tables with the WL.INIT (or TAC.INIT) that is loaded. */
  private loadTables(): MapTables {
    const init = this.init === 'scenario' ? this.disks.scenario.file('WL.INIT')
      : this.init === 'game' ? this.disks.gameFront.file('WL.INIT') : this.disks.gameFront.file('TAC.INIT');
    return loadMapTables(init, this.disks.scenario.file('DRAW.F'));
  }

  /**
   * A game from the start, as the original boots, drawing on a screen set up as HELLO
   * leaves it: the title screen (module Y) with `title`, else the opening menu (module U),
   * as games recorded before the title screen existed start.
   */
  static fromBoot(disks: OriginalDisks, seed: Packed, saveDisk?: SaveDisk, extra: Pick<GameOptions, 'humanTiming' | 'comparison' | 'originalBugs' | 'fixes' | 'use' | 'say'> & { title?: boolean; whitestone?: boolean; playOn?: boolean } = {}): Game {
    const files = (name: string) => {
      if (name.startsWith('scenario/')) return disks.scenario.file(name.slice(9));
      for (const d of [disks.scenario, disks.gameFront, disks.gameBack]) if (d.has(name)) return d.file(name);
      throw new Error(`no ${name} on the disks`);
    };
    const { state, screen } = boot(files);
    // Core fixes off: the stray reads read the engine's main memory (the screen's RAM, with
    // the modules' code as the loaders leave it), a stand-in for the original's.
    const standIn = extra.fixes?.core === false;
    const strayRead = standIn ? (a: number) => (a < 0xc000 ? screen.ram[a]! : 0) : undefined;
    const { title, whitestone, playOn, ...options } = extra;
    if (title && standIn) recall(state, files('Y'), 0x4000, screen); // V2 line 9
    return new Game(disks, state, { module: title ? Module.Title : Module.Opening, seed, init: 'scenario', screen, saveDisk, ...(whitestone ? { whitestoneOffered: true } : {}), ...(playOn ? { playOnOffered: true } : {}), ...(standIn ? { strayRead, memoryStandIn: true } : {}), ...options });
  }

  /** Module `n`'s file (its letter), if the disks have it. */
  private moduleCode(n: number): Uint8Array | undefined {
    try {
      return this.files(String.fromCharCode(64 + n));
    } catch {
      return undefined;
    }
  }

  /** What a saved game holds: the state block, RNDSEED, the tables at $0B00, the module. */
  snapshot(): { state: Uint8Array; seed: Packed; init: InitTable; module: number; mapMode: number } {
    return { state: this.state.bytes.slice(), seed: this.rnd.state, init: this.init, module: this.module, mapMode: this.mapMode };
  }

  /**
   * The game at a module start, while play() waits at its module event, for resuming there
   * (fromCheckpoint). It copies and changes nothing: no draws, no state.
   */
  checkpoint(): Checkpoint {
    if (!this.atStart) throw new Error('a checkpoint is taken at a module event');
    const { screen: _screen, saveDisk: _disk, use: _use, say: _say, ...options } = this.options;
    const s = this.screen;
    return {
      module: this.module, ...this.atStart,
      state: this.state.bytes.slice(),
      ...(s ? { screen: { ram: s.ram.slice(), textMode: s.textMode, animationSteps: s.animationSteps, clears: s.clears } } : {}),
      seed: this.rnd.state, draws: this.draws,
      ...(this.keyed ? { keyed: this.keyed.save() } : {}),
      think: { state: this.thinkState, seeded: this.thinkSeeded },
      init: this.init, mapMode: this.mapMode,
      whitestoneComputer: this.whitestoneComputer,
      ...(this.whitestoneNext !== undefined ? { whitestoneNext: this.whitestoneNext } : {}),
      ...(this.highlordNext !== undefined ? { highlordNext: this.highlordNext } : {}),
      ...(this.options.saveDisk ? { saveDisk: copyDisk(this.options.saveDisk) } : {}),
      options: { ...options },
    };
  }

  /**
   * A game whose play() carries on from checkpoint `c`'s module start (yielding its module
   * event first), running each module's code as `use` says, saying what it says to `say`.
   */
  static fromCheckpoint(disks: OriginalDisks, c: Checkpoint, use?: ModuleUse, extra: Pick<GameOptions, 'say'> = {}): Game {
    const state = new StateBlock(c.state);
    let screen: Screen | undefined;
    if (c.screen) {
      screen = makeScreen(state, c.screen.ram);
      screen.textMode = c.screen.textMode;
      screen.animationSteps = c.screen.animationSteps;
      screen.clears = c.screen.clears;
    }
    const options: GameOptions = { ...c.options, module: c.module, init: c.init, ...(screen ? { screen } : {}),
      ...(c.saveDisk ? { saveDisk: copyDisk(c.saveDisk) } : {}), ...(use ? { use } : {}), ...(extra.say ? { say: extra.say } : {}) };
    // (The stand-in's stray reads read this game's main memory: Game.fromBoot.)
    if (options.memoryStandIn && screen) options.strayRead = (a: number) => (a < 0xc000 ? screen.ram[a]! : 0);
    const game = new Game(disks, state, options);
    game.rnd.state = c.seed;
    game.draws = c.draws;
    if (c.keyed) game.keyed!.restore(c.keyed);
    game.thinkState = c.think.state;
    game.thinkSeeded = c.think.seeded;
    game.mapMode = c.mapMode;
    game.whitestoneComputer = c.whitestoneComputer;
    game.whitestoneNext = c.whitestoneNext;
    game.highlordNext = c.highlordNext;
    game.afterNews = c.afterNews;
    game.resumeFromMap = c.fromMap;
    return game;
  }

  /** Sets RNDSEED (tests use it to follow the original, whose RND runs while it waits). */
  reseed(seed: Packed): void {
    this.rnd.state = seed;
  }

  /**
   * Whitestone's player chosen mid-game: it takes over at the next turn's start (module Q, before
   * the news), so no phase changes hands half done. Chosen back before then, nothing changes.
   */
  chooseWhitestone(computer: boolean): void {
    this.whitestoneNext = computer === this.whitestoneComputer ? undefined : computer;
  }

  /** The Highlord's player chosen mid-game, as chooseWhitestone: its flag (UN+20) changes at the next turn's start. */
  chooseHighlord(computer: boolean): void {
    this.highlordNext = computer === (this.state.peek(UN + 20) === 1) ? undefined : computer;
  }

  /** Runs the game from `module` on. Returns at a module number that has no start. */
  *play(): Generator<GameEvent, number, number> {
    let fromMap = this.resumeFromMap;
    this.resumeFromMap = false;
    for (;;) {
      const afterNews = this.module === Module.Messages && this.afterNews;
      this.afterNews = false;
      const start = moduleStart(this.module, this.options.use);
      if (!start) return this.module;
      if (this.module === Module.NextTurn && this.whitestoneNext !== undefined) {
        this.whitestoneComputer = this.whitestoneNext;
        this.whitestoneNext = undefined;
      }
      if (this.module === Module.NextTurn && this.highlordNext !== undefined) {
        this.state.poke(UN + 20, this.highlordNext ? 1 : 0);
        this.highlordNext = undefined;
      }
      this.atStart = { fromMap, afterNews };
      yield { kind: 'module', module: this.module };
      this.atStart = undefined;
      const keyed = this.keyed;
      // (Comparison mode: each module's own stream for its turn and side, until it keys its
      // draws; the battle modules H and I carry on with the battle's, keyed by F.)
      if (keyed && this.module !== Module.Battle && this.module !== Module.BattleDisplay) keyed.key('module', this.module, this.state.peek(TU), this.state.peek(TU + 1));
      const ctx: ModuleContext = {
        state: this.state, tables: this.tables, rnd: keyed ? () => { this.draws++; return keyed.next(); } : () => { this.draws++; return this.rnd.next(); }, files: this.files,
        ...(keyed ? { rndKey: (...key: (string | number)[]) => keyed.key(...key), rndPoll: () => {} } : {}),
        strayRead: this.options.strayRead, usrRead: this.options.usrRead, strayImpact: this.options.strayImpact, originalBugs: this.options.originalBugs, fixes: this.options.fixes, say:this.options.say, screen: this.screen,
        saveDisk: this.options.saveDisk,
        whitestoneOffered: this.options.whitestoneOffered,
        setWhitestoneComputer: (on) => { this.whitestoneComputer = on; },
        playOnOffered: this.options.playOnOffered,
        playOn: () => { this.afterNews = true; },
      };
      const entry: { fromMap: boolean; afterNews: boolean } = { fromMap, afterNews };
      const next: number = yield* (this.options.humanTiming && !keyed ? this.withThinkTime(start(ctx, entry)) : start(ctx, entry));
      fromMap = next === Module.MapView;
      if (fromMap) {
        // V4: the other map display's code, and D again (without the loads).
        this.mapMode ^= 1;
        if (this.screen) enterMapView(this.screen, this.files);
        this.module = Module.Movement;
        continue;
      }
      // V5, after the battle display: N.TER and the game disk's WL.INIT back in.
      if (this.module === Module.BattleDisplay) this.leaveBattleDisplay();
      // U: the scenario disk's WL.INIT (loaded at boot, and again for a new game).
      if (this.module === Module.Opening) {
        this.init = 'scenario';
        this.tables = this.loadTables();
      }
      // G on EXIT: the map display reset, the game disk's WL.INIT loaded.
      if (this.module === Module.Save) {
        this.mapMode = 0;
        this.init = 'game';
        this.tables = this.loadTables();
      }
      const init = enterModule(this.state, this.files, next, this.screen);
      // The loader's last load: the module itself, at $4000 (P and W at 19100), V2–V6 line 9.
      if (this.options.memoryStandIn && this.screen) {
        const code = this.moduleCode(next);
        if (code) recall(this.state, code, next === 16 || next === 23 ? 19100 : 0x4000, this.screen);
      }
      if (next === Module.ComputerMoves || next === Module.Naval) this.mapMode = 0; // V4: POKE 880, 0
      if (init) {
        this.init = init;
        this.tables = this.loadTables();
      }
      this.module = next;
    }
  }

  /**
   * A module, with RND drawn as the original draws it while the player thinks: its key
   * loops call RND on every pass until a key is down (docs/rnd.md). After each key, RND
   * advances by the passes a person would have taken, so each run of draws starts at a
   * position the player's timing chose, as in the original.
   */
  private *withThinkTime(gen: Generator<KeyWait, number, number>): Generator<KeyWait, number, number> {
    let ev = gen.next(0);
    while (!ev.done) {
      const key = yield ev.value;
      const passes = Math.floor(rndPassesPerSecond(this.module, ev.value) * this.thinkTime());
      for (let i = 0; i < passes; i++) this.rnd.next();
      this.draws += passes;
      ev = gen.next(key);
    }
    return ev.value;
  }

  /** The side generator for think times, seeded from the game's RNDSEED (reproducible). */
  private thinkState = 0;
  private thinkSeeded = false;

  /** A person's time to press the next key: 0.25–3 seconds. */
  private thinkTime(): number {
    if (!this.thinkSeeded) {
      this.thinkState = this.options.seed.reduce((a, b) => (Math.imul(a, 31) + b) >>> 0, 0x9e3779b9);
      this.thinkSeeded = true;
    }
    // mulberry32
    this.thinkState = (this.thinkState + 0x6d2b79f5) >>> 0;
    let t = this.thinkState;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    const u = ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
    return 0.25 + 2.75 * u;
  }

  /** After the battle display (module I): its loader's work. */
  leaveBattleDisplay(): void {
    this.init = leaveBattleDisplay(this.state, this.files, this.screen);
    this.tables = this.loadTables();
  }
}
