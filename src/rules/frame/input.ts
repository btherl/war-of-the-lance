// Typed input: Applesoft's INPUT A$, with the //e's line input GETLN and DRAW.F's input hook
// drawing the cursor on the hi-res screen, then INLIN and INPUT's reading of the line. Written
// clean-room from docs/rules/input.md; modules U and G call it.

import type { ScreenApi } from '../../engine/api';
import type { KeyWait } from '../../engine/rules/context';

/** A good response's string, or the error a bad one gives the caller's ONERR. */
export type InputResult = { value: string } | { error: 254 };

/** Main memory $07F8, which RDCHAR halves before each key. */
const HALVED = 0x7f8;

const RETURN = 141;
const BACKSPACE = 136;
const CANCEL = 152;
const RIGHT = 149;
const BACKSLASH = 220;
const BELL = 135;
const NO_PROMPT = 128;
const SPACE = 160;

/** The most characters INLIN keeps of a line. */
const KEPT = 239;

/**
 * GETLN: one line, key by key, until RETURN, started again after ← at its start, Ctrl-X or a
 * 256th character. Gives the stored codes, the RETURN not among them.
 */
function* getLine(sc: ScreenApi | undefined, prompt: string): Generator<KeyWait, number[], number> {
  // The first start prints only the prompt character; a start again ends the row first.
  let again = false;
  for (;;) {
    if (again) sc?.cout(RETURN);
    sc?.cout(NO_PROMPT);
    again = true;
    const stored: number[] = [];
    let x = 0;
    for (;;) {
      // A key is read: $07F8 halved, the cursor shown, the wait, the cursor taken away.
      if (sc) {
        sc.ram[HALVED] = sc.ram[HALVED]! >> 1;
        sc.showCursor();
      }
      const typed = String.fromCharCode(...stored.slice(0, x).map((c) => c & 127));
      const key = yield { kind: 'text', prompt, typed };
      sc?.hideCursor();
      let c = (key & 127) + 128;

      // What the key does. A → is the character under the cursor as it is (a space headless),
      // and the tests below are made on that.
      if (c === RIGHT) c = sc ? sc.underCursor() : SPACE;
      stored[x] = c;
      if (c === RETURN) {
        sc?.clearToEnd();
        sc?.cout(RETURN);
        return stored.slice(0, x);
      }
      sc?.cout(c);
      if (c === BACKSPACE) {
        if (x === 0) break;
        x--;
        continue;
      }
      if (c === CANCEL) {
        sc?.cout(BACKSLASH);
        break;
      }
      if (x >= 248) sc?.cout(BELL);
      x++;
      if (x === 256) {
        sc?.cout(BACKSLASH);
        break;
      }
    }
  }
}

/** INPUT's reading of the line (its codes and a final 0): the value, or undefined when bad. */
function readResponse(line: number[]): { value: number[]; extra: boolean } | undefined {
  const end = line.length - 1; // the final 0
  const ends = (c: number | undefined) => c === 0 || c === 44 || c === 58;
  let i = 0;
  while (line[i] === 32) i++;
  let value: number[];
  if (line[i] === 34) {
    // The closing quote is looked for up to the final 0, past any 0 before it.
    const e = line.indexOf(34, i + 1);
    if (e >= 0 && e < end) {
      value = line.slice(i + 1, e);
      i = e + 1;
    } else {
      value = line.slice(i + 1, end);
      i = end;
    }
    while (line[i] === 32) i++;
    if (!ends(line[i])) return undefined;
  } else {
    let j = i;
    while (!ends(line[j])) j++;
    value = line.slice(i, j);
    i = j;
  }
  return { value, extra: line[i] !== 0 };
}

/**
 * INPUT A$: the question mark, a typed line, and its response. `prompt` names the line in each
 * wait (the caller prints its own text). With `onerr` (the caller's ONERR GOTO in effect) a bad
 * response gives error 254; without it, ?REENTER and the whole INPUT again.
 */
export function* inputString(sc: ScreenApi | undefined, prompt: string, onerr = true): Generator<KeyWait, InputResult, number> {
  for (;;) {
    sc?.outdo(63);
    const codes = yield* getLine(sc, prompt);
    const line = [...codes.slice(0, KEPT).map((c) => c & 127), 0];
    const response = readResponse(line);
    if (response) {
      if (response.extra) {
        sc?.print('?EXTRA IGNORED');
        sc?.cr();
      }
      return { value: String.fromCharCode(...response.value) };
    }
    if (onerr) return { error: 254 };
    sc?.print('?REENTER');
    sc?.cr();
  }
}
