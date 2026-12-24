// tools/missing-imports.mjs on fixtures of its own (temporary folders, removed afterwards): the
// tests whose imports reach a file that is not there.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { testsReachingMissing } from './missing-imports.mjs';

/** A folder holding `files` (path → text), removed after `f` runs on it. */
function withFixture(files, f) {
  const root = mkdtempSync(join(tmpdir(), 'missing-imports-'));
  try {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    f(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('lists a test that reaches a missing file', () => {
  withFixture({
    'src/a.test.ts': "import { b } from './b';\n",
    'src/b.ts': "import { gone } from './gone';\nexport const b = gone;\n",
    'src/c.test.ts': "import { b2 } from './b2';\n",
    'src/b2.ts': 'export const b2 = 1;\n',
  }, (root) => {
    assert.deepEqual(testsReachingMissing(root), ['src/a.test.ts']);
  });
});

test('follows index.ts and .mjs', () => {
  withFixture({
    'src/d.test.ts': "import { d } from './dir';\n",
    'src/dir/index.ts': "export { x as d } from './x.mjs';\n",
    'src/e.test.ts': "import { e } from './dir2';\n",
    'src/dir2/index.ts': "export { y as e } from '../../tools/y.mjs';\n",
    'tools/y.mjs': "export { z as y } from './z.mjs';\n",
    'tools/z.mjs': 'export const z = 1;\n',
  }, (root) => {
    assert.deepEqual(testsReachingMissing(root), ['src/d.test.ts']);
  });
});

test('reads every form of import, and leaves out what only types import', () => {
  withFixture({
    'src/f.test.ts': "import {\n  f,\n} from './f';\n",
    'src/f.ts': "export const f = await import('./gone');\n",
    'src/g.test.ts': "import './gone';\n",
    'src/h.test.ts': "import type { T } from './gone';\nexport type { U } from './gone2';\n",
    'src/i.test.ts': "import { readFileSync } from 'node:fs';\nimport { j } from './j.ts';\n",
    'src/j.ts': 'export const j = 1;\n',
    // (Imports in a fixture's text, a comment or a regular expression are not followed.)
    'src/k.test.ts': [
      'const re = /[`]/;',
      "const text = `import { a } from './gone';\nimport './gone2';\n${await import('./j')}`;",
      "// import { b } from './gone3';",
      "/* import './gone4'; */",
      "const other = /import '.\\/gone5'/;",
    ].join('\n'),
  }, (root) => {
    assert.deepEqual(testsReachingMissing(root), ['src/f.test.ts', 'src/g.test.ts']);
  });
});
