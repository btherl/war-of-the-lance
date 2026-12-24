// No file under src/ carries the original's labels or variables (L5D5A, V9447, run75AF and the
// like): comments cite the rules docs' parts instead. The test support and the tests that run the original are left out:
// they name the original's addresses to drive it.

import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * A label (L or l, then four hex digits), a variable (V, likewise, perhaps after a lower-case
 * prefix such as `set`), or a port's `run` routine. At least one of the four is a decimal digit,
 * so words such as "placed" and "replaced" pass.
 */
const NAME =
  /(?<![0-9A-Za-z])(?:[a-z]+)?[LlVv](?=[0-9A-Fa-f]{0,3}[0-9])[0-9A-Fa-f]{4}(?![0-9A-Za-z])|(?<![0-9A-Za-z])run(?=[0-9A-F]{0,3}[0-9])[0-9A-F]{4}(?![0-9A-Za-z])/;

const SRC = join(__dirname, '..');

function files(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...files(p));
    else if (e.name.endsWith('.ts')) out.push(p);
  }
  return out;
}

const skipped = (rel: string) =>
  rel.startsWith(`test-support${sep}`) || rel.startsWith(`rewrite${sep}`) || rel.endsWith('.original.test.ts');

describe("the original's names", () => {
  it('the pattern catches labels and variables, and passes addresses and words', () => {
    for (const s of ['L85AF', 'l5d6f', 'V9447', 'VA653', 'setV9447', 'run75AF']) expect(NAME.test(s), s).toBe(true);
    for (const s of ['0x5D5A', '$FCA7', 'UN+21', 'level1234x', '3000', 'placed', 'replaced', 'Lead', 'vaced'])
      expect(NAME.test(s), s).toBe(false);
  });

  it('no file under src/ carries them', () => {
    const hits: string[] = [];
    for (const f of files(SRC)) {
      const rel = relative(SRC, f);
      if (skipped(rel)) continue;
      readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
        const m = NAME.exec(line);
        if (m) hits.push(`src/${rel.split(sep).join('/')}:${i + 1}: ${m[0]}`);
      });
    }
    expect(hits).toEqual([]);
  });
});
