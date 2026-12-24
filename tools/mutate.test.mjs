// tools/mutate.mjs: its operators on a small source, and a run on a small file and its test (in a
// folder of its own under tools/, removed afterwards): the outcomes, --lines, the resume, and the
// refusal of an out.txt begun for another source.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { candidates } from './mutate.mjs';

test('makes every candidate of its operators', () => {
  const src = [
    'type T = 0 | 1;',
    "const o = { 3: 'a', k: 0x1f };",
    '// a < b in a comment',
    'export function f(x: number, y: boolean): boolean {',
    '  if (x < 0 && (y) || x >= 2) return true;',
    '  let z = (x as number) + 1;',
    '  z -= 2;',
    '  switch (x) { case 1: z = 0; break; }',
    '  return x === z;',
    '}',
    '',
  ].join('\n');
  const got = candidates(src).map((c) => `${c.kind} ${c.from} -> ${c.text}`);
  assert.deepEqual(got, [
    // (Not the type's literals, nor the object's key.)
    'int 0x1f -> 0x1e',
    'int 0x1f -> 0x20',
    'delete if (x < 0 && (y) || x >= 2) return true; -> ;',
    'compare < -> <=',
    'compare < -> >=',
    'int 0 -> (-1)',
    'int 0 -> 1',
    'logic && -> ||',
    'logic || -> &&',
    'compare >= -> <',
    'compare >= -> >',
    'int 2 -> 1',
    'int 2 -> 3',
    'return true -> false',
    // (Not the declaration: without it the file can't load.)
    'arith + -> -',
    'int 1 -> 0',
    'int 1 -> 2',
    'delete z -= 2; -> ;',
    'arith -= -> +=',
    'int 2 -> 1',
    'int 2 -> 3',
    'delete switch (x) { case 1: z = 0; break; } -> ;',
    'int 1 -> 0',
    'int 1 -> 2',
    'delete z = 0; -> ;',
    'int 0 -> (-1)',
    'int 0 -> 1',
    'delete break; -> ;',
    'delete return x === z; -> ;',
    'return x === z -> !(x === z)',
    'compare === -> !==',
  ]);
  // (Each change is the source's text between start and end.)
  for (const c of candidates(src)) assert.equal(src.slice(c.start, c.end), c.from);
});

/** The tool's exit code and output. */
const mutate = (...args) => {
  try {
    return { code: 0, out: execFileSync(process.execPath, ['tools/mutate.mjs', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) };
  } catch (e) {
    return { code: e.status, out: e.stdout + e.stderr };
  }
};

test('runs each candidate, resumes, and refuses another source', { timeout: 900_000 }, () => {
  const dir = `tools/mutate-test-${process.pid}`;
  mkdirSync(dir);
  try {
    const source = join(dir, 'm.ts');
    writeFileSync(source, [
      'export function count(n: number): number {',
      '  let i = 0;',
      '  while (i < n) i += 1;',
      '  return i;',
      '}',
      'export function small(x: number): boolean {',
      '  return x < 3;',
      '}',
      '',
    ].join('\n'));
    writeFileSync(join(dir, 'm.test.ts'), [
      "import { expect, it } from 'vitest';",
      "import { count, small } from './m';",
      "it('counts', () => { expect(count(2)).toBe(2); expect(small(1)).toBe(true); });",
      '',
    ].join('\n'));
    // A second test file (so that the run has several files), which also checks that the run
    // uses the project's vitest config (its `--mode all` gives ALL_TESTS=1).
    writeFileSync(join(dir, 'n.test.ts'), [
      "import { expect, it } from 'vitest';",
      "import { small } from './m';",
      "it('is run as the project runs all tests', () => { expect(process.env.ALL_TESTS).toBe('1'); expect(small(0)).toBe(true); });",
      '',
    ].join('\n'));
    // A copy a killed run left behind (the process that made it is gone): the next run removes it.
    const dead = spawnSync(process.execPath, ['-e', '0']).pid ?? 0;
    const stale = join(dir, `m.mutant-${dead}-1.ts`);
    writeFileSync(stale, 'throw new Error("stale");\n');
    const out = join(dir, 'out.txt');
    const results = () => readFileSync(out, 'utf8').split('\n').filter((l) => l !== '').slice(1).map((l) => l.split('\t'));

    // Lines 6 to 8 (small): 6 candidates.
    const first = mutate(source, out, '--lines', '6-8', '--jobs', '4', '--timeout', '30', '--tests', `${join(dir, 'm.test.ts')},${join(dir, 'n.test.ts')}`);
    assert.equal(first.code, 0, first.out);
    assert.equal(existsSync(stale), false);
    assert.match(first.out, /15 candidates, 6 in lines 6-8, 0 done already, 6 to run/);
    assert.match(first.out, /^3 caught, 3 survived, 0 timed out \(of 6\)/m);
    assert.match(readFileSync(out, 'utf8'), /^# mutate tools\/mutate-test-\d+\/m\.ts sha256:[0-9a-f]{16} tests tools\/mutate-test-\d+\/m\.test\.ts,tools\/mutate-test-\d+\/n\.test\.ts\n/);
    // (In the order they ended, which the jobs at once decide.)
    assert.deepEqual(results().map(([s, id]) => `${s} ${id}`).sort(), [
      'caught 7:3 delete return x < 3; -> ;',
      'caught 7:10 return x < 3 -> !(x < 3)',
      'survived 7:12 compare < -> <=',
      'caught 7:12 compare < -> >=',
      'survived 7:14 int 3 -> 2',
      'survived 7:14 int 3 -> 4',
    ].sort());

    // The whole file, with both test files: the 6 skipped, the other 9 run (an endless loop timed
    // out, twice, with two files as with one).
    const second = mutate(source, out, '--jobs', '4', '--timeout', '20', '--tests', `${join(dir, 'm.test.ts')},${join(dir, 'n.test.ts')}`);
    assert.equal(second.code, 0, second.out);
    assert.match(second.out, /15 candidates, 6 done already, 9 to run/);
    assert.match(second.out, /^7 caught, 6 survived, 2 timed out \(of 15\)/m);
    const byId = Object.fromEntries(results().map(([s, id]) => [id, s]));
    assert.equal(Object.keys(byId).length, 15);
    assert.equal(results().length, 15);
    assert.equal(byId['3:19 arith += -> -='], 'timed out');
    assert.equal(byId['3:22 int 1 -> 0'], 'timed out');
    assert.equal(byId['3:12 compare < -> <='], 'caught');
    assert.equal(byId['2:11 int 0 -> (-1)'], 'survived');
    assert.equal(byId['3:3 delete while (i < n) i += 1; -> ;'], 'caught');

    // Again: nothing to run, and no copy left behind.
    const third = mutate(source, out, '--tests', `${join(dir, 'm.test.ts')},${join(dir, 'n.test.ts')}`);
    assert.equal(third.code, 0, third.out);
    assert.match(third.out, /15 candidates, 15 done already, 0 to run/);
    assert.equal(results().length, 15);
    assert.deepEqual(readdirSync(dir).filter((f) => f.includes('mutant')), []);

    // Another source (or other tests) for the same out.txt: refused.
    writeFileSync(source, readFileSync(source, 'utf8').replace('x < 3', 'x < 4'));
    const changed = mutate(source, out);
    assert.equal(changed.code, 1);
    assert.match(changed.out, /was begun for another source or other tests/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  assert.equal(existsSync(dir), false);
});
