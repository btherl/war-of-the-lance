// What the screen shows around the computer Whitestone's keys: the game's own screen, or the
// presenter's (presenter.ts) while Whitestone's turn is drawn as the original draws a computer
// side's. The controller (controller.ts) runs it as the game is played; the record viewer
// (viewer.ts) runs it key by key, so a record shows Whitestone's turns as they were seen. No DOM
// here, and nothing waits: the frames to show are queued, each with its pause.

import { type KeyWait, Module } from '../engine/rules/context';
import { TU, UN } from '../engine/state/block';
import { Side } from '../engine/state/units';
import type { ControlledGame } from './controller';
import type { Presenter } from '../rules/computer/presenter';
import type { PauseLabel } from '../engine/api';
import { W_PASS_CYCLES } from '../rules/quests/quests';

/**
 * The modules the presenter draws in place of the real screen (D as B and C draw it; E, K, W,
 * A as the original shows a computer side): the real screen's pauses there are left out, but
 * W's and A's own (a hero's result, the replacements' delay), which the original shows. In
 * F and J it only holds a frame for the AI's prompt, so a pause there (J's losses, F's after
 * the orders) ends the AI's stretch and is shown.
 */
const DRAWN_IN_PLACE = new Set<number>([Module.Movement, Module.Diplomacy, Module.Subversion, Module.Quests, Module.Reinforcements]);

/** A pass of W's loop (Applesoft) and of the compiled modules' loops, in cycles. */
const COMPILED_PASS = 677;

/**
 * How one pause of the real screen's is shown, decided as it is asked:
 * - `hidden`: not shown (the presenter's screen stands in for it);
 * - `real`: shown with its own frame, the AI's stretch ending (the real screen comes back);
 * - `held`: shown with `frame` (the presenter's screen as it then is), for the pause's own
 *   length, the stretch going on (a hero's result, the replacements' delay);
 * - `noUnits`: K with no units for the computer Whitestone: replaced by the presenter's
 *   NO UNITS AVAILABLE!! frames (`noUnits` of this stage), played when it comes.
 */
export type PauseHow = { kind: 'hidden' } | { kind: 'real' } | { kind: 'held'; frame: Uint8Array } | { kind: 'noUnits' };

export class Stage {
  private view: 'game' | 'presenter' = 'game';
  /** The module of the AI's last wait: the real screen's pauses there belong to the AI's stretch. */
  private aiModule: number | undefined;
  /** The movement phase (turn) whose first key the presenter has drawn. */
  private movePhase: number | undefined;
  /** A pause already classified `real` in this run: the stretch has ended, though it is not yet played. */
  private ended = false;
  /** The AI's last wait. */
  private lastWait: KeyWait | undefined;
  /** The presenter's pauses since they were last taken: the frame and the cycles. */
  private queued: { frame: Uint8Array; cycles: number }[] = [];
  private shown: Presenter | undefined;

  constructor(private readonly game: ControlledGame) {}

  /** The presenter drawing the AI's turn, if any. */
  get presenter(): Presenter | undefined {
    return this.shown;
  }

  /** Whitestone is the computer's: `p` draws its turns. */
  attach(p: Presenter): void {
    this.shown = p;
    p.screen.onDelay = (cycles) => this.queued.push({ frame: p.screen.hires().slice(), cycles });
  }

  /** Whitestone is no longer the computer's: the real screen, as it is, from now on. */
  detach(): void {
    this.shown = undefined;
    this.view = 'game';
  }

  /** Which screen is on display: the game's own, or the presenter's (an AI stretch). */
  showing(): 'game' | 'presenter' {
    return this.view;
  }

  /** The module of the AI's last wait. */
  module(): number | undefined {
    return this.aiModule;
  }

  /**
   * How a pause of the real screen's, in `module` (`label`, `cycles`), is shown; asked as the
   * pause is made, while the game's screen is as the pause shows it. While the presenter shows
   * the AI's stretch, the engine's own pauses in the AI's module are mostly left out (what a
   * human would see is the presenter's screen), but a hero's result, the replacements' delay
   * and a new ally's units are shown, and K with no units, which makes no wait, gets the
   * presenter's own frames. A labelled pause with a delay of its own (`extra`: a new ally's
   * units, with no human) is shown.
   */
  classify(module: number, label: PauseLabel | undefined, cycles: number, extra: number): PauseHow {
    const p = this.shown;
    const real: PauseHow = { kind: 'real' };
    if (!p) return real;
    const g = this.game;
    // (The replacements' running total is never shown for a computer Whitestone: only A's delay 3000 is.)
    const wsMoving = g.whitestoneComputer && g.state.peek(TU + 1) === Side.Whitestone;
    if (module === Module.Reinforcements && wsMoving && cycles !== 3000 * COMPILED_PASS) return { kind: 'hidden' };
    const presenting = this.view === 'presenter' && !this.ended && module === this.aiModule;
    if (module === Module.Subversion && !label && !presenting && g.whitestoneComputer && g.state.peek(TU + 1) === Side.Whitestone) {
      // (The one pause K makes with no wait of the AI's: NO UNITS AVAILABLE!!.)
      return { kind: 'noUnits' };
    }
    if (!presenting || !DRAWN_IN_PLACE.has(module) || (label && extra)) return this.end(real);
    switch (module) {
      case Module.Quests: {
        // A result of the hero's choice: the short pause, with the result's line on row 20 (the
        // next hero's KILLED!! line and the pictures' pauses are the real screen's).
        const w = this.lastWait;
        const short = (2500 + 500 * g.state.peek(UN + 30)) * W_PASS_CYCLES;
        if (w?.kind === 'menu' && w.title === 'HERO' && cycles === short && g.screen!.ram[0x25] === 19) {
          p.result(g.screen!);
          return { kind: 'held', frame: p.screen.hires().slice() };
        }
        return this.end(real);
      }
      case Module.Reinforcements: {
        // The replacements' delay 3000: the arrival's frame stays if the AI's last wait was one.
        const w = this.lastWait;
        if (cycles === 3000 * COMPILED_PASS) return w?.kind === 'space' && w.screen === 'arrival' ? { kind: 'held', frame: p.screen.hires().slice() } : this.end(real);
        return { kind: 'hidden' };
      }
      default:
        return { kind: 'hidden' };
    }
  }

  /** A `real` pause: the stretch ends with it, for the pauses classified after it in the same run. */
  private end(how: PauseHow): PauseHow {
    this.ended = true;
    return how;
  }

  /**
   * K with no units for the computer Whitestone (a `noUnits` pause): its stretch begins on
   * `shown` if the real screen was on display, and the presenter's NO UNITS AVAILABLE!! frames
   * are queued (`take`).
   */
  noUnits(shown: Uint8Array): void {
    const p = this.shown!;
    if (this.view === 'game') {
      p.begin(shown, this.game.screen!.ram);
      this.view = 'presenter';
    }
    this.aiModule = Module.Subversion;
    this.ended = false;
    this.lastWait = undefined;
    p.noUnits();
  }

  /** Back to the real screen (a pause of it is to be shown), the AI's prompts painted over. */
  toGame(): void {
    this.ended = false;
    if (this.view === 'presenter') this.shown?.repaint(this.game.screen!);
    this.view = 'game';
  }

  /** The presenter's screen was left half drawn (it threw): the real screen, as it is. */
  abandon(): void {
    this.ended = false;
    this.view = 'game';
    this.queued = [];
  }

  /**
   * The AI's wait, before its key: the presenter's screen for it (beginning on `shown`, the
   * frame last on the screen): B's while the movement phase's first key is planned, C's from
   * that key on, else what the wait's module draws, held for its pause. Returns whether this is
   * the movement phase's first key (`moving` follows once the key is chosen).
   */
  beforeAi(wait: KeyWait, shown: Uint8Array): boolean {
    const g = this.game;
    const p = this.shown!;
    const module = g.module;
    this.aiModule = module;
    this.ended = false;
    this.lastWait = wait;
    let began = false;
    if (this.view === 'game') {
      p.begin(shown, g.screen!.ram);
      this.view = 'presenter';
      began = true;
    }
    if (module === Module.Movement) {
      const turn = g.state.peek(TU);
      if (turn !== this.movePhase) {
        this.movePhase = turn;
        p.objectives();
        return true;
      }
      if (began) p.moving(); // (back to the phase after a wait of someone else's: C's screen again)
    } else {
      const cycles = p.module(module, wait, g.screen!);
      if (cycles) this.queued.push({ frame: p.screen.hires().slice(), cycles });
    }
    return false;
  }

  /** The presenter's pauses so far, oldest first; taken, so each is shown once. */
  take(): { frame: Uint8Array; cycles: number }[] {
    return this.queued.splice(0);
  }
}
