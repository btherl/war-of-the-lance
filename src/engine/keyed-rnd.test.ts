// Keyed random streams for comparing strategies: each kind of event draws
// from its own stream, seeded from the game's seed and the event's key, so a change in one
// place (an extra battle, another keypress) leaves the others' dice as they were.

import { describe, expect, it } from 'vitest';
import { KeyedRnd } from './keyed-rnd';

const draws = (r: KeyedRnd, n: number) => Array.from({ length: n }, () => r.next());

describe('keyed random streams', () => {
  it("a key's draws don't depend on the draws made under other keys in between", () => {
    const a = new KeyedRnd([1, 2, 3, 4, 5]);
    a.key('battle', 8, 1, 27, 20);
    const plain = draws(a, 5);
    const b = new KeyedRnd([1, 2, 3, 4, 5]);
    b.key('move', 8, 1, 66);
    draws(b, 7);
    b.key('battle', 8, 1, 27, 20);
    expect(draws(b, 5)).toEqual(plain);
  });

  it('a key that comes back carries on its own stream where it left off', () => {
    const a = new KeyedRnd([9, 9, 9, 9, 9]);
    a.key('x');
    const all = draws(a, 6);
    const b = new KeyedRnd([9, 9, 9, 9, 9]);
    b.key('x');
    const first = draws(b, 2);
    b.key('y');
    draws(b, 3);
    b.key('x');
    expect([...first, ...draws(b, 4)]).toEqual(all);
  });

  it('other keys and other seeds give other numbers, all in [0, 1) and multiples of 2^-32', () => {
    const a = new KeyedRnd([1, 2, 3, 4, 5]);
    a.key('x');
    const x = draws(a, 50);
    a.key('y');
    const y = draws(a, 50);
    const c = new KeyedRnd([1, 2, 3, 4, 6]);
    c.key('x');
    expect(y).not.toEqual(x);
    expect(draws(c, 50)).not.toEqual(x);
    for (const v of [...x, ...y]) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      expect(Number.isInteger(v * 2 ** 32)).toBe(true);
    }
  });
});
