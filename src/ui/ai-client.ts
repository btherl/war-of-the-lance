// The page's side of the computer Whitestone: it posts each of Whitestone's waits to the worker
// (ai-worker.ts) with a copy of the game's state, and hands back the answer as a promise.
// Once stopped, nothing more is pressed: pending and later keys reject with "stopped". A
// worker that fails (to load, or later) fails every key from then on, pending or not.

import type { Packed } from '../engine/applesoft/float';
import type { Game } from '../engine/game';
import type { KeyWait } from '../engine/rules/context';
import type { AiAnswer, AiAskPurposes, AiKey, AiPurposes, AiStart } from './ai-player';

/** The AI's seed from the game's RNDSEED: the fold Game.thinkTime makes of it. */
export function aiSeed(seed: Packed): number {
  return seed.reduce((a, b) => (Math.imul(a, 31) + b) >>> 0, 0x9e3779b9);
}

type Pending = { resolve: (a: AiAnswer | AiPurposes) => void; reject: (e: Error) => void };

export class AiClient {
  private readonly worker: Worker;
  private readonly pending = new Map<number, Pending>();
  private nextId = 0;
  private stopped = false;
  /** Why the worker failed, once it has: every key from then on is failed with it. */
  private error: string | undefined;

  constructor(makeWorker: () => Worker, start: AiStart) {
    this.worker = makeWorker();
    this.worker.onmessage = (e: MessageEvent<AiAnswer | AiPurposes>) => {
      if (this.stopped) return;
      const p = this.pending.get(e.data.id);
      this.pending.delete(e.data.id);
      p?.resolve(e.data);
    };
    // (A worker that fails to load or throws answers every pending key with its error, and
    // every later one: before any key is asked, too.)
    this.worker.onerror = (e: ErrorEvent) => {
      if (this.stopped) return;
      this.error ??= e.message || 'the worker failed';
      for (const [id, p] of this.pending) p.resolve({ kind: 'failed', id, reason: this.error });
      this.pending.clear();
    };
    this.worker.postMessage(start);
  }

  /** Whitestone's key for `wait`, with `game` as it is now (its state copied: the game goes on). */
  key(wait: KeyWait, game: Pick<Game, 'state' | 'module' | 'mapTables'>): Promise<AiAnswer> {
    if (this.stopped) return Promise.reject(new Error('stopped'));
    const id = ++this.nextId;
    if (this.error !== undefined) return Promise.resolve({ kind: 'failed', id, reason: this.error });
    const { animate: _, ...plain } = wait as KeyWait & { animate?: unknown };
    const msg: AiKey = { kind: 'key', id, wait: plain as KeyWait, module: game.module, state: game.state.bytes.slice(), tables: game.mapTables };
    return new Promise<AiAnswer>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as Pending['resolve'], reject });
      this.worker.postMessage(msg);
    });
  }

  /** Each unit's purpose in the AI's last movement plan (for development: window.wotl). */
  async purposes(): Promise<[number, string][]> {
    if (this.stopped) return [];
    const id = ++this.nextId;
    const msg: AiAskPurposes = { kind: 'purposes', id };
    const a = await new Promise<AiAnswer | AiPurposes>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage(msg);
    });
    return a.kind === 'purposes' ? a.purposes : [];
  }

  /** Ends the worker; whatever it still answers is ignored. */
  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    this.worker.terminate();
    for (const p of this.pending.values()) p.reject(new Error('stopped'));
    this.pending.clear();
  }
}
