#!/usr/bin/env node
// Extracts the ROMs from the AppleWin executable named in local.config.json ("applewin"):
// the Applesoft BASIC ROM ($D000-$FFFF) into local/rom/applesoft-d000.bin, and the enhanced
// //e's whole ROM ($C000-$FFFF) into local/rom/apple2e-enhanced.bin.
//
// The ROMs are never committed. Applesoft's generates test vectors (for example by running
// the ROM's own RND routine in tools/cpu6502.mjs); the //e's runs the headless Apple
// (tools/apple2.mjs), which the tests against the original game need.

import fs from 'node:fs';

const config = JSON.parse(fs.readFileSync('local.config.json', 'utf8'));
const exe = fs.readFileSync(config.applewin);
// Applesoft's statement dispatch table starts at $D000 with $D86F-1, $D765-1 (END, FOR).
const signature = Buffer.from([0x6f, 0xd8, 0x65, 0xd7]);
const at = exe.indexOf(signature);
if (at < 0) throw new Error('Applesoft ROM not found in ' + config.applewin);
const rom = exe.subarray(at, at + 0x3000);
// Sanity check: RND at $EFAE starts with JSR SIGN ($EB82).
if (rom[0x1fae] !== 0x20 || rom[0x1faf] !== 0x82 || rom[0x1fb0] !== 0xeb) {
  throw new Error('unexpected ROM contents at $EFAE');
}
fs.mkdirSync('local/rom', { recursive: true });
fs.writeFileSync('local/rom/applesoft-d000.bin', rom);
console.log(`wrote local/rom/applesoft-d000.bin (${rom.length} bytes from offset 0x${at.toString(16)})`);

// The enhanced //e's full 16 KB image ($C000–$FFFF), for tools/apple2.mjs: the first image
// whose IRQ vector is $C3FA (the enhanced //e's firmware entry).
for (let i = exe.indexOf(signature); i >= 0; i = exe.indexOf(signature, i + 1)) {
  if (exe[i + 0x2ffe] === 0xfa && exe[i + 0x2fff] === 0xc3) {
    fs.writeFileSync('local/rom/apple2e-enhanced.bin', exe.subarray(i - 0x1000, i + 0x3000));
    console.log(`wrote local/rom/apple2e-enhanced.bin (from offset 0x${(i - 0x1000).toString(16)})`);
    break;
  }
}
