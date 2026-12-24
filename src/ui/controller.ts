// Who presses each key in the browser game, and what the screen shows meanwhile: the routing
// loop between the game's waits and its players (owner.ts). A human's wait takes the keys
// typed; the computer Whitestone's is asked of the AI (in its worker) and its key pressed,
// with the presenter (presenter.ts) drawing Whitestone's turn as the original draws a computer side's;
// a wait of nobody's with no human playing goes on by itself after a pause. Every key goes
// through `press`, the path a typed key takes (the record, the save disk and the pauses work
// unchanged). No DOM here, so it can be tested alone (controller.test.ts).
//
// Keys typed while the AI plays, or while the game goes on by itself, are dropped; between a
// human's key and the next wait, or while the page is busy at a human's wait (P's animation
// step), the keyboard latch holds one, the last typed, as the //e's does. If the AI fails,
// Whitestone is the human's from that wait on.

import type { Game } from '../engine/game';
import { type KeyWait, Module } from '../engine/rules/context';
import type { AiAnswer } from './ai-player';
import { autoKey, lingerOf, playersOf, whoAnswers } from './owner';
import type { Presenter } from '../rules/computer/presenter';
import { type PauseHow, Stage } from './stage';
import type { Linger } from './settings';
import type { PauseLabel } from '../engine/api';

/** What the controller needs of the game. */
export type ControlledGame = Pick<Game, 'state' | 'module' | 'whitestoneComputer' | 'mapTables' | 'screen'>;

export interface ControllerDeps {
  /** The computer Whitestone (AiClient, or an AiPlayer called directly in tests). */
  ai?: { key(wait: KeyWait, game: ControlledGame): Promise<AiAnswer> };
  /** Draws the AI's turn; none, the real screen is shown throughout. */
  presenter?: Presenter;
  /** Waits `ms` (a macrotask, even at 0: the page stays responsive). */
  pause: (ms: number) => Promise<void>;
  /** How long a wait of nobody's is shown before it goes on by itself. */
  autoMillis: () => number;
  /** Presses a key into the game. */
  press: (key: number) => void;
  /** The AI stopped (`reason`): Whitestone is the human's from now on. */
  failed: (reason: string) => void;
  /** A presenter's pause (6502 cycles) in milliseconds (pauseMillis); none, not shown. */
  millis?: (cycles: number) => number;
  /** Puts a hi-res page on the screen. */
  show?: (hires: Uint8Array) => void;
  /** The frame last put on the screen (the presenter begins on it); none, the real screen's. */
  shown?: () => Uint8Array;
  /** Whether the page is busy (main.ts: an animation step): a human's key is latched till `release`. */
  busy?: () => boolean;
  /** With no human: how much longer `kind` is shown than the speed allows (settings.ts: lingerMillis). */
  lingerMillis?: (kind: Linger) => number;
  /** Waits `ms` for a delay of `lingerMillis`'s (main.ts: space ends it early); none, `pause`. */
  dwell?: (ms: number) => Promise<void>;
  /** Resolves once the game may go on (main.ts: the Pause button); every key of the AI's or automatic one waits for it. */
  hold?: () => Promise<void>;
}

type Mode = 'human' | 'ai' | 'auto' | 'between';

export class Controller {
  private mode: Mode = 'between';
  /** A key typed between a human's key (or a real pause shown) and the next wait, or at a human's wait while busy. */
  private latched: number | undefined;
  /** Whether a key typed between waits is held (after a human's key) or dropped (after the AI's). */
  private latching = true;
  /** The AI failed: Whitestone is the human's. */
  private dead = false;
  private stopped = false;
  /** What the screen shows: the game's own, or the presenter's. */
  private readonly stage: Stage;
  /** Each wait is handled once the one before is done (its pauses played). */
  private chain: Promise<void> = Promise.resolve();

  constructor(private readonly game: ControlledGame, private readonly deps: ControllerDeps) {
    this.stage = new Stage(game);
    if (deps.presenter) this.stage.attach(deps.presenter);
  }

  /** The AI and its presenter, once the game has a computer Whitestone (main.ts: after the opening). */
  attach(ai: NonNullable<ControllerDeps['ai']>, presenter?: Presenter): void {
    this.deps.ai = ai;
    if (presenter) {
      this.deps.presenter = presenter;
      this.stage.attach(presenter);
    }
  }

  /** The AI gone (Whitestone the human's from the next turn): a later attach starts afresh. */
  detach(): void {
    this.deps.ai = undefined;
    this.deps.presenter = undefined;
    this.dead = false;
    this.stage.detach();
    this.latching = true;
  }

  /** Which screen is on display: the game's own, or the presenter's (an AI stretch). */
  showing(): 'game' | 'presenter' {
    return this.stage.showing();
  }

  /**
   * How a pause of the real screen's, in `module`, is to be shown (main.ts asks as the pause is
   * made): see `PauseHow`. While the presenter shows the AI's stretch the engine's own pauses
   * in the AI's module are left out, but a hero's result and the replacements' delay are
   * shown, and K with no units has the presenter's frames. With the AI failed, every pause is
   * the real screen's.
   */
  classify(module: number, label: PauseLabel | undefined, cycles: number): PauseHow {
    if (this.dead) return { kind: 'real' };
    return this.stage.classify(module, label, cycles, label ? this.extraMillis(module, undefined, label) : 0);
  }

  /**
   * Plays one pause of the real screen's as `classify` decided, `ms` long (the settings'):
   * the real screen's own frame with the stretch ending, the presenter's frame held, or
   * K's NO UNITS AVAILABLE!! frames.
   */
  async playPause(how: PauseHow, pause: { frame: Uint8Array; cycles: number; label?: PauseLabel; module: number }, ms: number): Promise<void> {
    if (how.kind === 'hidden') return;
    if (how.kind === 'noUnits') {
      await this.playNoUnits();
      return;
    }
    // (Whitestone's quests' messages, a new ally's units: their delays too, with no human.)
    const extra = this.extraMillis(pause.module, undefined, pause.label);
    if (how.kind === 'held') {
      this.deps.show?.(how.frame);
      if (ms || extra) await this.wait(ms, extra);
      return;
    }
    const leaving = this.showing() === 'presenter';
    this.toGame();
    if (!ms && !extra) {
      if (leaving) this.deps.show?.(pause.frame);
      return;
    }
    this.deps.show?.(pause.frame);
    await this.wait(ms, extra);
  }

  /** K with no units: the presenter's box and its two pauses, then its screen as it rests. */
  private async playNoUnits(): Promise<void> {
    const p = this.stage.presenter;
    if (!p || !this.game.screen) return;
    if (!this.drawing(() => this.stage.noUnits(this.deps.shown?.() ?? this.game.screen!.hires()))) return;
    await this.playPresenter();
  }

  /** Back to the real screen (a pause of it is to be shown), the AI's prompts painted over. */
  toGame(): void {
    this.stage.toGame();
    this.latching = true;
  }

  /** Done with the waits handed over so far. */
  idle(): Promise<void> {
    return this.chain;
  }

  /** Nothing more is pressed. */
  stop(): void {
    this.stopped = true;
    this.mode = 'between';
  }

  /** A key typed: pressed if the wait is the human's, held between waits after a human's key, else dropped. */
  typed(key: number): void {
    if (this.stopped) return;
    if (this.mode === 'human') this.pressKey(key, true);
    else if (this.mode === 'between' && this.latching) this.latched = key;
  }

  /**
   * Whether a human's key is latched for `wait` (typed while the page was busy, at the wait or
   * just before it): the page's animation of it stops for the key, as it did before there was
   * a controller.
   */
  holding(wait: KeyWait): boolean {
    if (this.stopped || this.latched === undefined) return false;
    return this.mode === 'human' || (this.mode === 'between' && this.latching && this.who(wait) === 'human');
  }

  /** The page is no longer busy: the key latched at a human's wait, if any, is pressed. */
  release(): void {
    if (this.stopped || this.mode !== 'human' || this.latched === undefined) return;
    const k = this.latched!;
    this.pressKey(k, true);
  }

  /** The game waits: decides who answers, and (AI or automatic) answers. Resolves once it is answered or handed to the human. */
  next(wait: KeyWait): Promise<void> {
    const run = this.chain.then(() => this.handle(wait));
    this.chain = run.catch(() => {});
    return run;
  }

  private pressKey(key: number, human: boolean): void {
    // (A human's key while the page is busy: latched, the wait still the human's, the last key winning.)
    if (human && this.deps.busy?.()) {
      this.mode = 'human';
      this.latched = key;
      return;
    }
    this.mode = 'between';
    this.latched = undefined;
    this.latching = human;
    this.deps.press(key);
  }

  private players() {
    const p = playersOf(this.game);
    return this.dead ? { ...p, whitestone: 'human' as const } : p;
  }

  /** Who answers `wait`, the game as it is now. */
  who(wait: KeyWait): 'human' | 'ai' | 'auto' {
    return whoAnswers(wait, this.game, this.players(), !!this.deps.ai);
  }

  private async handle(wait: KeyWait): Promise<void> {
    if (this.stopped) return;
    const who = this.who(wait);
    if (who === 'ai') return this.playAi(wait);
    // DISPLAY BATTLE? with no human: answered at once, never shown (the screen stays on what
    // was last shown, so no AI's battle screen is left half painted over under it).
    if (who === 'auto' && wait.kind === 'menu' && wait.title === 'DISPLAY BATTLE?') {
      this.mode = 'auto';
      this.latched = undefined;
      await this.deps.pause(0); // (a macrotask, as for every automatic key)
      if (await this.held()) this.pressKey(autoKey(wait), false);
      return;
    }
    this.toGame();
    this.showReal();
    if (who === 'human') {
      this.mode = 'human';
      const k = this.latched;
      this.latched = undefined;
      if (k !== undefined) this.pressKey(k, true);
      return;
    }
    this.mode = 'auto';
    this.latched = undefined;
    const extra = this.extraMillis(this.game.module, wait);
    await this.wait(this.deps.autoMillis(), extra);
    if (!(await this.held())) return;
    this.pressKey(autoKey(wait), false);
  }

  /**
   * How much longer a wait of nobody's, or a pause (no `wait`), in `module` is shown with no
   * human playing: the news, the score, the battle results, the quests, a new ally's units
   * (owner.ts: lingerOf; `label`, the pause's).
   */
  extraMillis(module: number, wait?: KeyWait, label?: PauseLabel): number {
    const kind = lingerOf(module, wait, label);
    if (!kind || !this.deps.lingerMillis) return 0;
    const p = this.players();
    return p.highlord === 'computer' && p.whitestone === 'computer' ? this.deps.lingerMillis(kind) : 0;
  }

  /** `ms`, and `extra` more: the whole of it skippable (dwell) when there is extra. */
  private wait(ms: number, extra: number): Promise<void> {
    return extra && this.deps.dwell ? this.deps.dwell(ms + extra) : this.deps.pause(ms + extra);
  }

  /** Waits while the game is paused; false once it is stopped. */
  private async held(): Promise<boolean> {
    if (this.stopped) return false;
    await this.deps.hold?.();
    return !this.stopped;
  }

  private showReal(): void {
    if (this.game.screen) this.deps.show?.(this.game.screen.hires());
  }

  /**
   * The AI's wait: the presenter's screen for it (B's while the movement phase's first key is
   * planned, C's from that key on, else what `module` draws, held for its pause), the AI's
   * key pressed, and each unit's step drawn after it.
   */
  private async playAi(wait: KeyWait): Promise<void> {
    this.mode = 'ai';
    this.latched = undefined;
    const g = this.game;
    const module = g.module;
    const p = g.screen ? this.stage.presenter : undefined;
    const before = g.state.bytes.slice();
    let firstMove = false;
    if (p) {
      const drawn = this.drawing(() => { firstMove = this.stage.beforeAi(wait, this.deps.shown?.() ?? g.screen!.hires()); });
      if (!drawn) {
        this.mode = 'human';
        return;
      }
      await this.playPresenter();
      if (this.stopped) return;
    }
    let answer: AiAnswer;
    try {
      answer = await this.deps.ai!.key(wait, g);
    } catch (e) {
      if (this.stopped) return;
      answer = { kind: 'failed', id: 0, reason: e instanceof Error ? e.message : String(e) };
    }
    if (this.stopped) return;
    if (answer.kind === 'failed') {
      this.fail(answer.reason);
      this.mode = 'human';
      return;
    }
    if (p && firstMove && !this.drawing(() => p.moving())) {
      this.mode = 'human';
      return;
    }
    if (!(await this.held())) return;
    const key = answer.key;
    this.pressKey(key, false);
    // (A failure drawing the key: it is pressed, and Whitestone's next wait is the human's.)
    if (p && module === Module.Movement && !this.drawing(() => p.afterKey(before, wait, key))) return;
    if (p) await this.playPresenter();
  }

  /** The AI stopped (`reason`): Whitestone is the human's from now on, the real screen shown. */
  private fail(reason: string): void {
    this.dead = true;
    this.deps.failed(reason);
    this.stage.take();
    this.toGame();
    this.showReal();
  }

  /** Runs one of the presenter's drawings; one that throws is the AI's failure. Returns whether it drew. */
  private drawing(draw: () => void): boolean {
    try {
      draw();
      return true;
    } catch (e) {
      // (The presenter's screen may be half drawn: the real screen comes back without its prompts painted over.)
      this.stage.abandon();
      this.fail(`the presenter: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
  }

  /** The presenter's pauses so far, each frame shown for its time, then its screen as it is. */
  private async playPresenter(): Promise<void> {
    const p = this.stage.presenter!;
    const module = this.stage.module();
    for (const q of this.stage.take()) {
      const ms = this.deps.millis?.(q.cycles) ?? 0;
      // (Whitestone's quests' messages: the quests' delay too, with no human.)
      const extra = module === undefined ? 0 : this.extraMillis(module);
      if (!ms && !extra) continue;
      this.deps.show?.(q.frame);
      await this.wait(ms, extra);
      if (this.stopped) return;
    }
    if (this.stage.showing() === 'presenter') this.deps.show?.(p.screen.hires());
  }
}
