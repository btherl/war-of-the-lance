// The helpers modules B and C share (docs/rules/objectives.md and docs/rules/computer-moves.md,
// "Reusing B's code"): the low byte rule of a compiled POKE, the compiled FOR on one of a module's
// named values, a module's DATA read in order, and a PEEK of the result pages. Each module keeps
// its own values; these take the module's store, state block or pages as an argument.

import type { DrawFPagesApi } from '../../engine/api';
import type { StateBlock } from '../../engine/state/block';
import { compiledData } from '../../original/compiled';

/** The names of an object's number fields. */
export type NumberKey<T> = { [K in keyof T]: T[K] extends number ? K : never }[keyof T];

/**
 * A compiled POKE into the state block: the value made a 16-bit whole number and its low byte
 * stored (256 as 0, −1 as 255), never refused.
 */
export function pokeLow(st: StateBlock, a: number, v: number): void {
  st.poke(a, v - 256 * Math.floor(v / 256));
}

/**
 * The compiled FOR on the value `name` of `store`: the limit worked out once, the body run at
 * least once, the value up by 1 after each pass and the loop over when it passes the limit. A
 * body that sets the value leaves the loop at the check.
 */
export function compiledFor<T>(store: T, name: NumberKey<T>, from: number, to: number, body: () => void): void {
  const s = store as Record<NumberKey<T>, number>;
  s[name] = from;
  for (;;) {
    body();
    s[name] += 1;
    if (s[name] > to) return;
  }
}

/** A compiled module's DATA, read in order from its file (READ), each item as a number. */
export class DataReader {
  readonly #items: string[];
  #next = 0;

  constructor(file: Uint8Array) {
    this.#items = compiledData(file);
  }

  /** READ: the next item, as a number. */
  next(): number {
    const v = Number(this.#items[this.#next]);
    this.#next += 1;
    return v;
  }
}

/** PEEK of a result page byte ($0800–$09FF), through the pages object. */
export function pageByte(pages: DrawFPagesApi, a: number): number {
  return pages.read(a)!;
}
