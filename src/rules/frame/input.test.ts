// Typed input (INPUT on GETLN) and the disk catalog (RDOS's & C AT), checked against
// docs/rules/input.md: the screen calls in order, the waits, the line's editing keys and limits,
// the response read out of the line, ?REENTER and the error result, the catalog's lines and its
// pause, with a screen and without one. The screen is a real one (src/rules/screen/screen.ts,
// from the shared test context) seen through a recorder that logs each call made on it.

import { describe, expect, it } from 'vitest';
import type { ScreenApi } from '../../engine/api';
import type { KeyWait } from '../../engine/rules/context';
import type { CatalogEntry } from '../../engine/save/save-disk';
import { testContext } from '../testing/context';
import { catalogListing } from './catalog';
import { inputString, type InputResult } from './input';

const WNDLFT = 0x20;
const WNDWDTH = 0x21;
const WNDTOP = 0x22;
const WNDBTM = 0x23;
const CH = 0x24;
const CV = 0x25;
const BASL = 0x28;
const BASH = 0x29;
const INVFLG = 0x32;
const FLASH = 0xf3;
const HOLE = 0x7f8;

const RETURN = 13;
const LEFT = 8;
const RIGHT = 21;
const CTRL_X = 24;

/** The text address of row r (rows 0–23). */
const textRow = (r: number) => 0x400 + 128 * (r % 8) + 40 * Math.floor(r / 8);

interface Recorded {
  sc: ScreenApi;
  real: ScreenApi;
  log: string[];
}

/**
 * A screen from the shared test context, set up as a full 40 × 24 window in normal video with
 * the cursor at the top left and the text page all spaces, seen through a recorder. `overrides`
 * replace methods of the screen (the call is still logged).
 */
function screen(overrides: Partial<Record<keyof ScreenApi, (...a: number[]) => unknown>> = {}): Recorded {
  const { ctx } = testContext({ screen: true });
  const real = ctx.screen!;
  const ram = real.ram;
  ram.fill(160, 0x400, 0x800);
  ram[WNDLFT] = 0;
  ram[WNDWDTH] = 40;
  ram[WNDTOP] = 0;
  ram[WNDBTM] = 24;
  ram[CH] = 0;
  ram[CV] = 0;
  ram[BASL] = 0;
  ram[BASH] = 4;
  ram[INVFLG] = 255;
  ram[FLASH] = 0;
  ram[HOLE] = 0;
  const log: string[] = [];
  const sc = new Proxy(real, {
    get(target, prop) {
      const v = Reflect.get(target, prop, target) as unknown;
      if (typeof v !== 'function') return v;
      const name = String(prop);
      return (...args: number[]) => {
        log.push(name === 'showCursor' ? `showCursor[${target.ram[HOLE]}]` : `${name}(${args.map((a) => JSON.stringify(a)).join(',')})`);
        const o = overrides[prop as keyof ScreenApi];
        return o ? o(...args) : (v as (...a: number[]) => unknown).apply(target, args);
      };
    },
  });
  return { sc, real, log };
}

/** Runs a generator with keys: its waits (the pending one included), its result, keys left. */
function run<T>(gen: Generator<KeyWait, T, number>, keys: readonly number[]): { waits: KeyWait[]; result: T | undefined; keysLeft: number } {
  const waits: KeyWait[] = [];
  let i = 0;
  let r = gen.next(0);
  while (!r.done) {
    waits.push(r.value);
    if (i >= keys.length) return { waits, result: undefined, keysLeft: 0 };
    r = gen.next(keys[i++]!);
  }
  return { waits, result: r.value, keysLeft: keys.length - i };
}

/** The key codes of a text. */
const k = (s: string) => [...s].map((c) => c.charCodeAt(0));

const typedOf = (waits: KeyWait[]) => waits.map((w) => (w.kind === 'text' ? w.typed : `<${w.kind}>`));

/** The screen calls of one key read, after the halving to `hole`. */
const keyRead = (hole: number) => [`showCursor[${hole}]`, 'hideCursor()'];

/** Types a line headless and gives the result. */
function respond(keys: readonly number[], onerr?: boolean): { result: InputResult | undefined; waits: KeyWait[] } {
  const gen = onerr === undefined ? inputString(undefined, 'P') : inputString(undefined, 'P', onerr);
  return run(gen, keys);
}

describe('inputString: the waits and the screen calls', () => {
  it('does nothing until it is first resumed', () => {
    const s = screen();
    inputString(s.sc, 'P');
    expect(s.log).toEqual([]);
  });

  it('worked example 1: AB, ←, C, RETURN', () => {
    const s = screen();
    s.real.ram[HOLE] = 200;
    const { waits, result } = run(inputString(s.sc, 'SAVE'), [...k('AB'), LEFT, ...k('C'), RETURN]);
    expect(s.log).toEqual([
      'outdo(63)',
      'cout(128)',
      ...keyRead(100), 'cout(193)',
      ...keyRead(50), 'cout(194)',
      ...keyRead(25), 'cout(136)',
      ...keyRead(12), 'cout(195)',
      ...keyRead(6), 'clearToEnd()', 'cout(141)',
    ]);
    expect(waits.map((w) => JSON.stringify(w))).toEqual(
      ['', 'A', 'AB', 'A', 'AC'].map((t) => JSON.stringify({ kind: 'text', prompt: 'SAVE', typed: t })),
    );
    expect(result).toEqual({ value: 'AC' });
    expect(Object.keys(result!)).toEqual(['value']);
    // The echoes on the text page: the C over the B; the RETURN cleared the rest of the row.
    expect(s.real.ram[textRow(0)]).toBe(191); // the question mark
    expect(s.real.ram[textRow(0) + 1]).toBe(193);
    expect(s.real.ram[textRow(0) + 2]).toBe(195);
    expect(s.real.ram[CV]).toBe(1);
    expect(s.real.ram[CH]).toBe(0);
  });

  it('halves $07F8 once for every key read, only through the screen, and changes nothing else in the low pages', () => {
    const s = screen();
    s.real.ram[HOLE] = 255;
    const before = s.real.ram.slice(0x200, 0x300);
    run(inputString(s.sc, 'P'), [...k('XY'), RETURN]);
    expect(s.real.ram[HOLE]).toBe(31);
    expect(s.real.ram.slice(0x200, 0x300)).toEqual(before);
    expect(s.real.ram[0x1ff]).toBe(0);
    expect(s.real.ram[0x33]).toBe(0);
  });

  it('gives each wait as a new object, its typed kept as it was', () => {
    const { waits } = run(inputString(undefined, 'P'), k('ABC'));
    expect(new Set(waits).size).toBe(4);
    expect(typedOf(waits)).toEqual(['', 'A', 'AB', 'ABC']);
  });

  it('uses the prompt given in every wait', () => {
    const { waits } = run(inputString(undefined, 'DELETE FILE NAME'), k('A'));
    expect(waits.every((w) => w.kind === 'text' && w.prompt === 'DELETE FILE NAME')).toBe(true);
  });
});

describe('inputString: the editing keys', () => {
  it('← at the start of a line starts it again on the next row', () => {
    const s = screen();
    s.real.ram[CH] = 5;
    const { waits } = run(inputString(s.sc, 'P'), [LEFT]);
    expect(s.log).toEqual(['outdo(63)', 'cout(128)', ...keyRead(0), 'cout(136)', 'cout(141)', 'cout(128)', 'showCursor[0]']);
    expect(typedOf(waits)).toEqual(['', '']);
    expect(s.real.ram[CV]).toBe(1);
  });

  it('← in a line drops its last character and erases nothing', () => {
    const s = screen();
    const { waits } = run(inputString(s.sc, 'P'), [...k('AB'), LEFT]);
    expect(typedOf(waits)).toEqual(['', 'A', 'AB', 'A']);
    expect(s.log.slice(-1)).toEqual(['showCursor[0]']);
    expect(s.log.slice(-3, -1)).toEqual(['hideCursor()', 'cout(136)']);
    // The B stays on the text page; the cursor is back on it.
    expect(s.real.ram[textRow(0) + 2]).toBe(194);
    expect(s.real.ram[CH]).toBe(2);
  });

  it('← twice back to the start, then a third starts the line again', () => {
    const { waits } = run(inputString(undefined, 'P'), [...k('AB'), LEFT, LEFT, LEFT, ...k('C'), RETURN]);
    expect(typedOf(waits)).toEqual(['', 'A', 'AB', 'A', '', '', 'C']);
  });

  it('worked example 3: X, Ctrl-X, OLDGAME, RETURN', () => {
    const s = screen();
    const { waits, result } = run(inputString(s.sc, 'P'), [...k('X'), CTRL_X, ...k('OLDGAME'), RETURN]);
    expect(typedOf(waits)).toEqual(['', 'X', '', 'O', 'OL', 'OLD', 'OLDG', 'OLDGA', 'OLDGAM', 'OLDGAME']);
    expect(result).toEqual({ value: 'OLDGAME' });
    expect(s.log.slice(0, 11)).toEqual([
      'outdo(63)', 'cout(128)',
      ...keyRead(0), 'cout(216)',
      ...keyRead(0), 'cout(152)', 'cout(220)', 'cout(141)', 'cout(128)',
    ]);
  });

  it('worked example 4: → over spaces stores a space each time', () => {
    const s = screen();
    const { waits, result } = run(inputString(s.sc, 'P'), [RIGHT, RIGHT, ...k('A'), RETURN]);
    expect(typedOf(waits)).toEqual(['', ' ', '  ', '  A']);
    expect(result).toEqual({ value: 'A' });
    expect(s.log).toContain('underCursor()');
    expect(s.log.filter((l) => l === 'cout(160)')).toHaveLength(2);
    // underCursor is asked after hideCursor and before the echo.
    expect(s.log.slice(2, 6)).toEqual(['showCursor[0]', 'hideCursor()', 'underCursor()', 'cout(160)']);
  });

  it('→ copies the character under the cursor, as it is', () => {
    const s = screen();
    s.real.ram[textRow(0) + 1] = 209; // Q
    s.real.ram[textRow(0) + 2] = 65; // a byte below 128 (flashing A)
    const { waits } = run(inputString(s.sc, 'P'), [RIGHT, RIGHT]);
    expect(typedOf(waits)).toEqual(['', 'Q', 'QA']);
    expect(s.log).toContain('cout(209)');
    expect(s.log).toContain('cout(65)');
  });

  it('→ without a screen is a space whatever the screen would show', () => {
    const { waits, result } = run(inputString(undefined, 'P'), [...k('A'), RIGHT, ...k('B'), RETURN]);
    expect(typedOf(waits)).toEqual(['', 'A', 'A ', 'A B']);
    expect(result).toEqual({ value: 'A B' });
  });

  it('a → that picks up 136 acts as ←, and one that picks up 13 is not RETURN', () => {
    const left = screen({ underCursor: () => 136 });
    const a = run(inputString(left.sc, 'P'), [...k('AB'), RIGHT]);
    expect(typedOf(a.waits)).toEqual(['', 'A', 'AB', 'A']);
    expect(left.log).toContain('cout(136)');

    const thirteen = screen({ underCursor: () => 13 });
    const b = run(inputString(thirteen.sc, 'P'), [RIGHT, RETURN]);
    expect(typedOf(b.waits)).toEqual(['', '\r']);
    expect(b.result).toEqual({ value: '\r' });
    expect(thirteen.log).toContain('cout(13)');

    const ctrlX = screen({ underCursor: () => 152 });
    const c = run(inputString(ctrlX.sc, 'P'), [...k('A'), RIGHT]);
    expect(typedOf(c.waits)).toEqual(['', 'A', '']);
    expect(ctrlX.log.slice(-5, -1)).toEqual(['cout(152)', 'cout(220)', 'cout(141)', 'cout(128)']);

    const ret = screen({ underCursor: () => 141 });
    const d = run(inputString(ret.sc, 'P'), [...k('A'), RIGHT]);
    expect(d.result).toEqual({ value: 'A' });
    expect(ret.log.slice(-2)).toEqual(['clearToEnd()', 'cout(141)']);
  });

  it('small letters stay small', () => {
    const s = screen();
    const { waits, result } = run(inputString(s.sc, 'P'), [...k('ab'), RETURN]);
    expect(typedOf(waits)).toEqual(['', 'a', 'ab']);
    expect(result).toEqual({ value: 'ab' });
    expect(s.log).toContain('cout(225)');
  });

  it('takes the low seven bits of the key and sets bit 7', () => {
    const { result } = respond([65 + 128, 13 + 128]);
    expect(result).toEqual({ value: 'A' });
    const s = screen();
    run(inputString(s.sc, 'P'), [65 + 128]);
    expect(s.log).toContain('cout(193)');
  });

  it('control characters, ESC and Ctrl-C are stored and counted', () => {
    const s = screen();
    const { waits, result } = run(inputString(s.sc, 'P'), [1, 27, 3, ...k('A'), RETURN]);
    expect(typedOf(waits)).toEqual(['', '\x01', '\x01\x1b', '\x01\x1b\x03', '\x01\x1b\x03A']);
    expect(result).toEqual({ value: '\x01\x1b\x03A' });
    expect(s.log).toContain('cout(129)');
    expect(s.log).toContain('cout(155)');
    expect(s.log).toContain('cout(131)');
    // They draw nothing and do not move the cursor: the A is in column 1, after the question mark.
    expect(s.real.ram[textRow(0) + 1]).toBe(193);
  });

  it('in inverse video, hideCursor over an echoed letter after ← throws (the screen does)', () => {
    const s = screen();
    s.real.inverse();
    const gen = inputString(s.sc, 'P');
    gen.next(0);
    gen.next(65);
    gen.next(LEFT);
    expect(() => gen.next(66)).toThrow();
  });
});

describe('inputString: the limits', () => {
  it('rings the bell from the 249th character, and the 256th cancels the line', () => {
    const s = screen();
    s.real.ram[WNDWDTH] = 40;
    const keys = Array(255).fill(65);
    const { waits } = run(inputString(s.sc, 'P'), keys);
    expect(waits).toHaveLength(256);
    const last = waits[255]!;
    expect(last.kind === 'text' && last.typed.length).toBe(255);
    expect(s.log.filter((l) => l === 'cout(135)')).toHaveLength(7);
    // The 248th has no bell, the 249th has.
    const s2 = screen();
    run(inputString(s2.sc, 'P'), Array(248).fill(65));
    expect(s2.log.filter((l) => l === 'cout(135)')).toHaveLength(0);
    const s3 = screen();
    run(inputString(s3.sc, 'P'), [...Array(248).fill(65), 82]);
    expect(s3.log.slice(-3)).toEqual(['cout(210)', 'cout(135)', 'showCursor[0]']);

    // The 256th: echoed, rung, cancelled.
    const s4 = screen();
    const r4 = run(inputString(s4.sc, 'P'), Array(256).fill(65));
    expect(s4.log.slice(-7)).toEqual(['hideCursor()', 'cout(193)', 'cout(135)', 'cout(220)', 'cout(141)', 'cout(128)', 'showCursor[0]']);
    const w = r4.waits[256]!;
    expect(w.kind === 'text' && w.typed).toBe('');
  });

  it('the same without a screen', () => {
    const { waits, result } = run(inputString(undefined, 'P'), [...Array(256).fill(66), ...k('OK'), RETURN]);
    expect(waits).toHaveLength(259);
    expect(result).toEqual({ value: 'OK' });
  });

  it('keeps the first 239 characters of a longer line', () => {
    for (const [n, kept] of [[238, 238], [239, 239], [240, 239], [245, 239], [255, 239]] as const) {
      const letters = Array.from({ length: n }, (_, i) => 65 + (i % 26));
      const { result } = respond([...letters, RETURN]);
      expect(result).toEqual({ value: String.fromCharCode(...letters.slice(0, kept)) });
    }
  });

  it('← below 256 keeps the line going after the bell', () => {
    const { waits, result } = respond([...Array(255).fill(65), LEFT, LEFT, ...k('B'), RETURN]);
    const typed = typedOf(waits);
    expect(typed[257]!.length).toBe(253);
    expect(result).toEqual({ value: 'A'.repeat(239) });
  });
});

describe('inputString: the response', () => {
  const cases: [string, string, boolean][] = [
    ['', '', false],
    ['  AB ', 'AB ', false],
    ['AB,CD', 'AB', true],
    [':X', '', true],
    ['"A,B"', 'A,B', false],
    ['"AB', 'AB', false],
    ['"AB" ,X', 'AB', true],
    ['"AB" ', 'AB', false],
    ['""', '', false],
    ['" A B "', ' A B ', false],
    ['A B:C', 'A B', true],
    ['   ', '', false],
  ];
  for (const [line, value, extra] of cases) {
    it(`${JSON.stringify(line)} gives ${JSON.stringify(value)}${extra ? ' and ?EXTRA IGNORED' : ''}`, () => {
      const s = screen();
      const { result } = run(inputString(s.sc, 'P'), [...k(line), RETURN]);
      expect(result).toEqual({ value });
      expect(Object.keys(result!)).toEqual(['value']);
      const tail = extra ? ['clearToEnd()', 'cout(141)', 'print("?EXTRA IGNORED")', 'cr()'] : ['clearToEnd()', 'cout(141)'];
      expect(s.log.slice(-tail.length)).toEqual(tail);
      expect(s.log.filter((l) => l.startsWith('print'))).toHaveLength(extra ? 1 : 0);
    });
  }

  it('an empty line: one wait, the RETURN', () => {
    const s = screen();
    const { waits, result } = run(inputString(s.sc, 'P'), [RETURN]);
    expect(typedOf(waits)).toEqual(['']);
    expect(result).toEqual({ value: '' });
    expect(s.log).toEqual(['outdo(63)', 'cout(128)', ...keyRead(0), 'clearToEnd()', 'cout(141)']);
  });

  it('a key of code 0 ends an unquoted value, with no ?EXTRA IGNORED', () => {
    const s = screen();
    const { result } = run(inputString(s.sc, 'P'), [...k('A'), 0, ...k('B,C'), RETURN]);
    expect(result).toEqual({ value: 'A' });
    expect(s.log.some((l) => l.startsWith('print'))).toBe(false);
  });

  it('the closing quote is looked for past a 0', () => {
    expect(respond([...k('"A'), 0, ...k('B"'), RETURN]).result).toEqual({ value: 'A\0B' });
    expect(respond([...k('"AB'), 0, RETURN]).result).toEqual({ value: 'AB\0' });
    // A 0 after the closing quote counts as the line's end.
    expect(respond([...k('"AB"'), 0, ...k('X'), RETURN]).result).toEqual({ value: 'AB' });
  });

  it('the quoted value is read from the first 239 characters only', () => {
    const letters = Array(240).fill(66);
    expect(respond([34, ...letters, 34, RETURN]).result).toEqual({ value: 'B'.repeat(238) });
  });

  it('a 239-character cut can drop what would make the response bad', () => {
    const { result } = respond([34, ...Array(237).fill(67), 34, 88, RETURN]);
    expect(result).toEqual({ value: 'C'.repeat(237) });
  });
});

describe('inputString: a bad response', () => {
  it('gives error 254 by default, printing nothing', () => {
    const s = screen();
    const { result, keysLeft } = run(inputString(s.sc, 'P'), [...k('"AB"X'), RETURN, ...k('Z')]);
    expect(result).toEqual({ error: 254 });
    expect(Object.keys(result!)).toEqual(['error']);
    expect(keysLeft).toBe(1);
    expect(s.log.slice(-2)).toEqual(['clearToEnd()', 'cout(141)']);
    expect(s.log.some((l) => l.startsWith('print'))).toBe(false);
  });

  it('gives error 254 with onerr true', () => {
    expect(respond([...k('"A" B'), RETURN], true).result).toEqual({ error: 254 });
    expect(respond([...k('"A"B'), RETURN], true).result).toEqual({ error: 254 });
  });

  it('with onerr false prints ?REENTER and starts the whole INPUT again', () => {
    const s = screen();
    const { waits, result } = run(inputString(s.sc, 'P', false), [...k('"A"X'), RETURN, ...k('B'), RETURN]);
    expect(result).toEqual({ value: 'B' });
    expect(typedOf(waits)).toEqual(['', '"', '"A', '"A"', '"A"X', '', 'B']);
    const at = s.log.indexOf('print("?REENTER")');
    expect(s.log.slice(at - 2, at + 5)).toEqual([
      'clearToEnd()', 'cout(141)', 'print("?REENTER")', 'cr()', 'outdo(63)', 'cout(128)', 'showCursor[0]',
    ]);
    expect(rowText(s.real, 1).slice(0, 8)).toBe('?REENTER');
    expect(s.real.ram[textRow(2)]).toBe(191); // the new question mark
  });

  it('with onerr false asks as many times as it takes', () => {
    const { result, waits } = respond([...k('"A"X'), RETURN, ...k('"B"Y'), RETURN, RETURN], false);
    expect(result).toEqual({ value: '' });
    expect(waits).toHaveLength(11);
  });
});

describe('inputString: without a screen', () => {
  it('gives the same waits and result as with one', () => {
    const keys = [...k('AB'), RIGHT, CTRL_X, ...k('  XY,Z'), LEFT, ...k('Q'), RETURN];
    const s = screen();
    const a = run(inputString(s.sc, 'P'), keys);
    const b = run(inputString(undefined, 'P'), keys);
    expect(JSON.stringify(b.waits)).toBe(JSON.stringify(a.waits));
    expect(b.result).toEqual(a.result);
    expect(b.result).toEqual({ value: 'XY' });
  });
});

/** A catalog entry with a name padded to 24 with spaces. */
function entry(type: string, sectors: number, name: string, length: number, start: number): CatalogEntry {
  const bytes = new Uint8Array(24).fill(160);
  [...name].forEach((c, i) => (bytes[i] = c.charCodeAt(0) | 128));
  return { type: type.charCodeAt(0) | 128, sectors, name: bytes, length, start };
}

const HEADER = '  LEN         -<NAME>-       LENGTH BLK';

/** The text of a row of the text page, bit 7 cleared. */
function rowText(sc: ScreenApi, r: number): string {
  return String.fromCharCode(...sc.ram.slice(textRow(r), textRow(r) + 40).map((b) => b & 127));
}

describe('catalogListing', () => {
  it('does nothing until it is first resumed', () => {
    const s = screen();
    catalogListing(s.sc, [entry('B', 5, 'X', 1, 2)]);
    expect(s.log).toEqual([]);
  });

  it('prints the header alone for no entries, with no wait', () => {
    const s = screen();
    const { waits, result, keysLeft } = run(catalogListing(s.sc, []), []);
    expect(HEADER).toHaveLength(39);
    expect(waits).toEqual([]);
    expect(result).toBeUndefined();
    expect(keysLeft).toBe(0);
    expect(s.log).toEqual([`print(${JSON.stringify(HEADER)})`, 'cr()']);
  });

  it('prints each line through cout, with the column set by CH', () => {
    const s = screen();
    const e = entry('B', 5, 'NAME.D1', 4096, 33);
    run(catalogListing(s.sc, [e]), []);
    expect(s.log).toEqual([
      `print(${JSON.stringify(HEADER)})`, 'cr()',
      'cout(194)', 'cout(160)', 'cout(176)', 'cout(176)', 'cout(181)', 'cout(160)',
      ...[...e.name].map((b) => `cout(${b})`),
      'cout(180)', 'cout(176)', 'cout(185)', 'cout(182)',
      'poke(36,36)',
      'cout(176)', 'cout(179)', 'cout(179)',
      'cout(141)',
    ]);
    expect(rowText(s.real, 0)).toBe(HEADER + ' ');
    expect(rowText(s.real, 1)).toBe('B 005 ' + 'NAME.D1'.padEnd(24) + '4096  033 ');
    expect(s.real.ram[CV]).toBe(2);
    expect(s.real.ram[CH]).toBe(0);
  });

  it('pads the sectors and start to three digits, the length not at all', () => {
    const a = screen();
    run(catalogListing(a.sc, [entry('T', 255, 'A', 0, 7)]), []);
    expect(rowText(a.real, 1)).toBe('T 255 ' + 'A'.padEnd(24) + '0     007 ');
    const b = screen();
    run(catalogListing(b.sc, [entry('A', 0, 'B', 65535, 1234)]), []);
    expect(rowText(b.real, 1)).toBe('A 000 ' + 'B'.padEnd(24) + '65535 1234');
    const c = screen();
    run(catalogListing(c.sc, [entry('A', 12, 'C', 5, 12345)]), []);
    expect(c.log.slice(-7)).toEqual(['poke(36,36)', 'cout(177)', 'cout(178)', 'cout(179)', 'cout(180)', 'cout(181)', 'cout(141)']);
  });

  it('a short name field moves the length, and CH still puts the start at column 36', () => {
    const s = screen();
    const e = entry('B', 1, 'AB', 12, 3);
    e.name = e.name.slice(0, 2);
    run(catalogListing(s.sc, [e]), []);
    expect(rowText(s.real, 1)).toBe('B 001 AB12'.padEnd(36) + '003 ');
  });

  it('cout, not outdo: no FLASH on the lines', () => {
    const s = screen();
    s.real.ram[FLASH] = 64;
    run(catalogListing(s.sc, [entry('B', 1, 'A', 2, 3)]), []);
    expect(s.real.ram[textRow(1)]).toBe(194);
    expect(s.log.filter((l) => l.startsWith('outdo'))).toEqual([]);
  });

  const lines = (n: number) => Array.from({ length: n }, (_, i) => entry('B', i, `F${i}`, i, i));
  const lineStarts = (log: string[]) => log.flatMap((l, i) => (l === 'cout(194)' ? [i] : []));

  for (const n of [17, 18]) {
    it(`${n} files: ${n} lines and no wait`, () => {
      const s = screen();
      s.real.ram[WNDBTM] = 24;
      const { waits } = run(catalogListing(s.sc, lines(n)), []);
      expect(waits).toEqual([]);
      expect(lineStarts(s.log)).toHaveLength(n);
      expect(s.log.some((l) => l.startsWith('showCursor'))).toBe(false);
    });
  }

  it('19 files: 18 lines, the pause, the 19th line', () => {
    const s = screen();
    const gen = catalogListing(s.sc, lines(19));
    const first = gen.next(0);
    expect(first.done).toBe(false);
    expect(JSON.stringify(first.value)).toBe(JSON.stringify({ kind: 'key', screen: 'catalog' }));
    expect(lineStarts(s.log)).toHaveLength(18);
    expect(s.log.slice(-2)).toEqual(['cout(141)', 'showCursor[0]']);
    const at = s.log.length;
    const end = gen.next(32);
    expect(end.done).toBe(true);
    expect(end.value).toBeUndefined();
    expect(s.log[at]).toBe('hideCursor()');
    expect(s.log[at + 1]).toBe('cout(194)');
    expect(lineStarts(s.log)).toHaveLength(19);
    // $07F8 is not halved at the catalog's pause.
    expect(s.real.ram[HOLE]).toBe(0);
  });

  it('37 files: two waits; 36 files: one; any key goes on', () => {
    for (const [n, w] of [[36, 1], [37, 2], [54, 2], [55, 3]] as const) {
      const s = screen();
      const { waits, keysLeft } = run(catalogListing(s.sc, lines(n)), [0, 127, 65, 13]);
      expect(waits).toHaveLength(w);
      expect(keysLeft).toBe(4 - w);
      expect(lineStarts(s.log)).toHaveLength(n);
      expect(new Set(waits).size).toBe(w);
    }
  });

  it('without a screen: the same waits, nothing else', () => {
    for (const [n, w] of [[0, 0], [18, 0], [19, 1], [37, 2]] as const) {
      const { waits, result } = run(catalogListing(undefined, lines(n)), [1, 2, 3]);
      expect(waits).toHaveLength(w);
      expect(waits.every((x) => JSON.stringify(x) === '{"kind":"key","screen":"catalog"}')).toBe(true);
      expect(result).toBeUndefined();
    }
  });
});
