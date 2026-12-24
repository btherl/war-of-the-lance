// Keyed random streams for comparing strategies (GameOptions.comparison).
// The classic game draws every RND from one stream, so one extra draw anywhere (a keypress,
// a battle) moves every later one: two strategies' games part at the first difference,
// and the dice decide as much as the strategies. Here each kind of event draws from its own
// stream (mulberry32), seeded from the game's seed and the event's key (a battle by its
// turn, side and square; a unit's move by the unit), so what didn't change draws the same.
// Not the original's RND: only for studies, never the classic game.

/** One 32-bit hash step (FNV-1a) over a string. */
function hash(text: string, h = 0x811c9dc5): number {
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

/** Where every stream is, and the current key (KeyedRnd.save). */
export interface KeyedRndState {
  streams: [string, number][];
  current: string;
}

export class KeyedRnd {
  private readonly base: number;
  /** Each key's mulberry32 state. */
  private readonly streams = new Map<string, number>();
  private current = '';

  constructor(seed: readonly number[]) {
    this.base = hash(seed.join(','));
  }

  /** The stream the next draws come from (a key that comes back carries on its stream). */
  key(...parts: (string | number)[]): void {
    this.current = parts.join('|');
  }

  /** Where every stream is (a copy), for resuming a game (Game.checkpoint). */
  save(): KeyedRndState {
    return { streams: [...this.streams], current: this.current };
  }

  /** Every stream back where `s` has it (the base, from the seed, is the constructor's). */
  restore(s: KeyedRndState): void {
    this.streams.clear();
    for (const [k, v] of s.streams) this.streams.set(k, v);
    this.current = s.current;
  }

  /** The next number of the current stream: in [0, 1), a multiple of 2^-32 (exact as an Applesoft float). */
  next(): number {
    let state = this.streams.get(this.current) ?? hash(this.current, this.base);
    state = (state + 0x6d2b79f5) >>> 0;
    this.streams.set(this.current, state);
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  }
}
