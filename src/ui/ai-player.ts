// The computer Whitestone as a player in the browser game: the handler the worker
// (ai-worker.ts) runs, one WhitestoneAi answering each of Whitestone's waits from a copy of
// the game's state. No DOM and no worker here, so it can be tested alone (ai-player.test.ts).

import type { KeyWait } from '../engine/rules/context';
import { StateBlock, TU } from '../engine/state/block';
import { WhitestoneAi } from '../ai/whitestone';
import { LATEST, STRATEGIES } from '../ai/strategy';
import { rndFrom } from '../site/simulate';
import type { MapTablesApi as MapTables } from '../engine/api';

/** The first message: S's base-OP table (unit → base OP) and the AI's own seed. */
export type AiStart = { kind: 'start'; baseOpTable: number[]; seed: number };
/** A wait to answer (without `animate`, which cannot be posted), with the game as it is now. */
export type AiKey = { kind: 'key'; id: number; wait: KeyWait; module: number; state: Uint8Array; tables: MapTables };
/** A request for each unit's purpose in the last movement plan (window.wotl, for development). */
export type AiAskPurposes = { kind: 'purposes'; id: number };
/** The purposes asked for (AiPlayer.purposes). */
export type AiPurposes = { kind: 'purposes'; id: number; purposes: [number, string][] };
/** The key's code, or why there is none. */
export type AiAnswer = { kind: 'key'; id: number; key: number } | { kind: 'failed'; id: number; reason: string };

/** More keys than this in one phase, and the AI is taken to be stuck. */
const MAX_KEYS = 50_000;

export class AiPlayer {
  private readonly ai: WhitestoneAi;
  // One state block, refilled from each message: the AI's drivers keep hold of the block.
  private readonly state = new StateBlock();
  /** The phase (module, turn, side moving) the keys are counted in, and the count. */
  private phase = '';
  private keys = 0;

  constructor(start: AiStart) {
    this.ai = new WhitestoneAi({ baseOpTable: start.baseOpTable, rnd: rndFrom(start.seed), watchMovement: true, strategy: STRATEGIES[LATEST]! });
  }

  answer(msg: AiKey): AiAnswer {
    try {
      this.state.bytes.set(msg.state);
      const phase = `${msg.module} ${this.state.peek(TU)} ${this.state.peek(TU + 1)}`;
      if (phase !== this.phase) {
        this.phase = phase;
        this.keys = 0;
      }
      if (++this.keys > MAX_KEYS) return { kind: 'failed', id: msg.id, reason: 'more than 50,000 keys in one phase' };
      return { kind: 'key', id: msg.id, key: this.ai.key(msg.wait, msg.module, this.state, msg.tables).charCodeAt(0) };
    } catch (e) {
      return { kind: 'failed', id: msg.id, reason: e instanceof Error ? e.message : String(e) };
    }
  }

  /** Each unit's purpose in the last movement plan (WhitestoneAi.purposes). */
  purposes(): [number, string][] {
    return [...this.ai.purposes];
  }
}
