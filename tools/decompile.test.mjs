// Regression tests for the decompiler, run against module D from the original disks.
// Usage: node --test tools/*.test.mjs   (needs local/disk3/D.bin, the extracted disk 3)

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { decompile, decodeFloat } from './decompile.mjs';

const D_PATH = 'local/disk3/D.bin';
const haveD = fs.existsSync(D_PATH);
const decompileD = () => decompile(fs.readFileSync(D_PATH), 0x4000, { entries: [0x4000, 0x4003] }).render();
const block = (text, label) => {
  const start = text.indexOf(`\n${label}:`);
  return text.slice(start, text.indexOf('RETURN', start));
};

test('decodes Applesoft floats', () => {
  assert.equal(decodeFloat([0x90, 0x64, 0x85, 0x00, 0x00]), 58501);
  assert.equal(decodeFloat([0x81, 0x00, 0x00, 0x00, 0x00]), 1);
  assert.equal(decodeFloat([0x00, 0, 0, 0, 0]), 0);
  assert.equal(decodeFloat([0x81, 0x80, 0x00, 0x00, 0x00]), -1);
});

test('keeps a variable that is read twice after one write', { skip: !haveD }, () => {
  const b = block(decompileD(), 'L540E');
  assert.match(b, /V93D0 = V93D5 - V943B \* 128/);
  assert.match(b, /V9346 = INT\(V93D0 \/ 15\)/);
  assert.match(b, /V9341 = V93D0 - V9346 \* 15/);
});

test('folds nested OR temporaries into one expression', { skip: !haveD }, () => {
  const b = block(decompileD(), 'L50C8');
  assert.match(b, /V93D5 = ABS\(V93CB < 0 OR V93CB > PEEK\(3218\) OR V93C6 < 0 OR V93C6 > PEEK\(3219\)\)/);
  assert.doesNotMatch(b, /V9194/);
});

test('subtraction keeps operand order (memory - FAC)', { skip: !haveD }, () => {
  assert.match(block(decompileD(), 'L5131'), /- 1\n/);
});

test('date calculation matches module G\'s BASIC', { skip: !haveD }, () => {
  const b = block(decompileD(), 'L5E6F');
  assert.match(b, /= 348 \+ INT\(V937A \/ 5\)/);
  assert.match(b, /= V937A - 5 \* INT\(V937A \/ 5\)/);
});

test('every module construct is recognised', { skip: !haveD }, () => {
  assert.doesNotMatch(decompileD(), /REM call|REM asm|<FAC>|<ARG>|unrecognised|raw branch/);
});

test('automatic names agree with the hand-checked names for module D', { skip: !haveD }, async () => {
  const { autoNames } = await import('./decompile-all.mjs');
  const auto = autoNames(decompile(fs.readFileSync(D_PATH), 0x4000, { entries: [0x4000, 0x4003] }).stmts);
  const manual = JSON.parse(fs.readFileSync('analysis/names/D.json', 'utf8'));
  for (const [addr, name] of Object.entries(auto)) {
    if (manual[addr] !== undefined) assert.equal(name, manual[addr], `variable ${addr}`);
  }
  assert.ok(Object.keys(auto).length >= 20);
});

test('JSR $ABD6 + word is ONERR GOTO, and the code after it runs (module Y\'s title)', { skip: !fs.existsSync('local/disk1/Y.bin') }, () => {
  const y = decompile(fs.readFileSync('local/disk1/Y.bin'), 0x4000, { entries: [0x4000, 0x4003] }).render();
  assert.match(y, /ONERR GOTO L4506\n +447E {2}POKE -16368, 0/);
  assert.match(y, /ONERR GOTO L471C\n +46A2 {2}V9465 = 1 \+ INT\(20 \* RND/);
  assert.doesNotMatch(y, /unreached[\s\S]*STRATEGIC SIMULATIONS/);
  assert.doesNotMatch(y, /\bEND\b/);
});
