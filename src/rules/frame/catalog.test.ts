// & C AT over every catalog slot (docs/rules/input.md): the walk stops at the first empty slot
// (type 0), and a deleted file's slot is listed as <NOT IN USE>.

import { describe, expect, it } from 'vitest';
import type { ScreenApi } from '../../engine/api';
import type { KeyWait } from '../../engine/rules/context';
import type { CatalogEntry } from '../../engine/save/save-disk';
import { testContext } from '../testing/context';
import { catalogListing } from './catalog';

const NOT_IN_USE = '<NOT IN USE>';

/** A catalog entry with a name padded to 24 with spaces. */
function entry(type: string, sectors: number, name: string, length: number, start: number): CatalogEntry {
  const bytes = new Uint8Array(24).fill(160);
  [...name].forEach((c, i) => (bytes[i] = c.charCodeAt(0) | 128));
  return { type: type.charCodeAt(0) | 128, sectors, name: bytes, length, start };
}

/** A deleted file's slot: its first name byte 128, the rest and the type kept. */
function deleted(type: string, sectors: number, name: string, length: number, start: number): CatalogEntry {
  const e = entry(type, sectors, name, length, start);
  e.name[0] = 128;
  return e;
}

/** A slot never used. */
function empty(): CatalogEntry {
  return { type: 0, sectors: 0, name: new Uint8Array(24).fill(160), length: 0, start: 0 };
}

/** The codes of a text with bit 7 set. */
const high = (s: string) => [...s].map((c) => c.charCodeAt(0) | 128);

/** What a run listed: the cout codes by line (split at each 141), and the waits with the lines before each. */
function list(entries: CatalogEntry[]) {
  const { ctx } = testContext({ screen: true });
  const real = ctx.screen!;
  const ram = real.ram;
  ram.fill(160, 0x400, 0x800);
  // A full 40 x 24 window in normal video, the cursor at the top left.
  const set: Record<number, number> = { 0x20: 0, 0x21: 40, 0x22: 0, 0x23: 24, 0x24: 0, 0x25: 0, 0x28: 0, 0x29: 4, 0x32: 255, 0xf3: 0, 0x7f8: 0 };
  for (const [a, v] of Object.entries(set)) ram[Number(a)] = v;
  const couts: number[] = [];
  const events: string[] = [];
  const sc = new Proxy(real, {
    get(target, prop) {
      const v = Reflect.get(target, prop, target) as unknown;
      if (typeof v !== 'function') return v;
      return (...args: number[]) => {
        if (prop === 'cout') {
          couts.push(args[0]!);
          if (args[0] === 141) events.push('line');
        } else if (prop === 'showCursor') events.push('wait');
        return (v as (...a: number[]) => unknown).apply(target, args);
      };
    },
  }) as ScreenApi;
  const gen = catalogListing(sc, entries);
  const waits: KeyWait[] = [];
  let r = gen.next(0);
  while (!r.done) {
    waits.push(r.value);
    r = gen.next(32);
  }
  const lines: number[][] = [];
  let cur: number[] = [];
  for (const c of couts) {
    cur.push(c);
    if (c === 141) {
      lines.push(cur);
      cur = [];
    }
  }
  return { lines, waits, events };
}

/** One line's text, its 36th-column poke ignored. */
const text = (line: number[]) => String.fromCharCode(...line.map((c) => c & 127));

describe('catalogListing over every slot', () => {
  it('a deleted slot among used ones: <NOT IN USE>, its first sector, no length; the walk goes on', () => {
    const { lines, waits } = list([entry('B', 16, 'SAVE1.D1', 4096, 33), deleted('B', 16, 'OLD.D1', 4096, 70), entry('T', 2, 'SAVE1.T', 7, 90)]);
    expect(waits).toEqual([]);
    expect(lines).toHaveLength(3);
    expect(lines[1]).toEqual([...high('B'), 160, ...high('016'), 160, ...high(NOT_IN_USE), ...high('070'), 141]);
    expect(text(lines[0]!)).toBe('B 016 SAVE1.D1' + ' '.repeat(16) + '4096033\r');
    expect(text(lines[2]!)).toContain('SAVE1.T');
  });

  it('a deleted slot last is listed', () => {
    const { lines } = list([entry('B', 16, 'A', 1, 33), deleted('A', 3, 'GONE', 9, 5)]);
    expect(lines).toHaveLength(2);
    expect(lines[1]).toEqual([...high('A'), 160, ...high('003'), 160, ...high(NOT_IN_USE), ...high('005'), 141]);
  });

  it('a deleted slot is listed from the byte that is 0 on: position 5 prints IN USE>', () => {
    const e = entry('B', 1, 'ABCDEFGH', 1, 2);
    e.name[5] = 0;
    const { lines } = list([e]);
    expect(lines[0]).toEqual([...high('B'), 160, ...high('001'), 160, ...high('ABCDE'), ...high('IN USE>'), ...high('002'), 141]);
  });

  it('the low seven bits decide: a 0 byte and a 128 byte are alike', () => {
    const e = entry('B', 1, 'AB', 1, 2);
    e.name[1] = 0;
    const f = entry('B', 1, 'AB', 1, 2);
    f.name[1] = 128;
    const want = [[...high('B'), 160, ...high('001'), 160, ...high('A'), ...high('NOT IN USE>'), ...high('002'), 141]];
    expect(list([e]).lines).toEqual(want);
    expect(list([f]).lines).toEqual(want);
  });

  it('a name byte with only bit 0 set below bit 7 (129) is an ordinary character, not a deletion', () => {
    const e = entry('B', 1, 'AB', 3, 2);
    e.name[1] = 129;
    const { lines } = list([e]);
    expect(lines[0]).toEqual([...high('B'), 160, ...high('001'), 160, 193, 129, ...new Array(22).fill(160), ...high('3'), ...high('002'), 141]);
  });

  it('an empty slot before used ones stops the walk: nothing for it or after it', () => {
    const { lines, waits } = list([entry('B', 1, 'A', 1, 2), empty(), entry('B', 1, 'LATER', 1, 3), deleted('B', 1, 'X', 1, 4)]);
    expect(lines).toHaveLength(1);
    expect(waits).toEqual([]);
  });

  it('a first slot empty gives no lines and no wait', () => {
    const { lines, waits } = list([empty(), entry('B', 1, 'A', 1, 2)]);
    expect(lines).toEqual([]);
    expect(waits).toEqual([]);
  });

  const used = (n: number) => Array.from({ length: n }, (_, i) => entry('B', 1, `F${i}`, 1, i));

  it('18 lines with a deleted one among them: 18 lines, no wait', () => {
    const slots = [...used(9), deleted('B', 1, 'D', 1, 50), ...used(8), empty()];
    const { lines, waits } = list(slots);
    expect(lines).toHaveLength(18);
    expect(waits).toEqual([]);
  });

  it('17 lines with a deleted one: no wait', () => {
    const { lines, waits } = list([...used(8), deleted('B', 1, 'D', 1, 50), ...used(8)]);
    expect(lines).toHaveLength(17);
    expect(waits).toEqual([]);
  });

  it('19 lines with a deleted one among the first 18: the wait comes before the 19th', () => {
    const { lines, waits, events } = list([...used(9), deleted('B', 1, 'D', 1, 50), ...used(9)]);
    expect(lines).toHaveLength(19);
    expect(waits).toEqual([{ kind: 'key', screen: 'catalog' }]);
    expect(events.indexOf('wait')).toBe(18);
    expect(events).toHaveLength(20);
  });

  it('a deleted slot as the 19th line is counted too: the wait is before it', () => {
    const { lines, waits, events } = list([...used(18), deleted('B', 1, 'D', 1, 50)]);
    expect(lines).toHaveLength(19);
    expect(waits).toHaveLength(1);
    expect(events.indexOf('wait')).toBe(18);
  });

  it('18 lines then an empty slot: no wait', () => {
    expect(list([...used(18), empty(), ...used(3)]).waits).toEqual([]);
  });

  it('37 lines, deleted ones among them: two waits', () => {
    const slots = Array.from({ length: 37 }, (_, i) => (i % 5 === 0 ? deleted('B', 1, 'D', 1, i) : entry('B', 1, 'F', 1, i)));
    const { lines, waits } = list(slots);
    expect(lines).toHaveLength(37);
    expect(waits).toHaveLength(2);
  });

  it('headless: the same waits', () => {
    const slots = [...used(10), deleted('B', 1, 'D', 1, 50), ...used(10), empty(), ...used(2)];
    const gen = catalogListing(undefined, slots);
    let n = 0;
    let r = gen.next(0);
    while (!r.done) {
      n++;
      r = gen.next(1);
    }
    expect(n).toBe(list(slots).waits.length);
    expect(n).toBe(1);
  });
});
