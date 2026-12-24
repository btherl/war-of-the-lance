#!/usr/bin/env node
// Extracts memory from an AppleWin save state (.aws.yaml, version 2).
//
// Usage: node tools/aws-state.mjs <state.aws.yaml> <outdir>
// Writes main.bin and aux.bin (64 KB each, as AppleWin stores them) plus cpu.json.
//
// Note: on a //e, AppleWin's 64 KB main-memory image keeps language-card RAM
// bank 2 at $D000-$DFFF and bank 1 in the otherwise unused $C000-$CFFF range.
// $E000-$FFFF is the language card's common RAM.

import fs from 'node:fs';
import path from 'node:path';

export function parseAws(text) {
  const lines = text.split(/\r?\n/);
  const blocks = {};
  const cpu = {};
  let current = null;
  let inCpu = false;
  const disk = {}; // drive 1 of the Disk II card: the inserted image and head position
  let inUnit0 = false;
  for (const line of lines) {
    if (/^\s+Unit0:\s*$/.test(line)) inUnit0 = true;
    else if (/^\s+Unit1:\s*$/.test(line)) inUnit0 = false;
    if (inUnit0) {
      const ph = line.match(/^\s+Phase: (\d+)\s*$/);
      if (ph) disk.phase = Number(ph[1]);
      const fn = line.match(/^\s+Absolute Path: (.*\S)\s*$/);
      if (fn) disk.path = fn[1];
    }
    const header = line.match(/^\s*(Main Memory|Auxiliary Memory Bank00):\s*$/);
    if (header) {
      current = header[1] === 'Main Memory' ? 'main' : 'aux';
      blocks[current] = Buffer.alloc(0x10000);
      continue;
    }
    const data = current && line.match(/^\s*([0-9A-F]{4}):\s*([0-9A-F]+)\s*$/);
    if (data) {
      Buffer.from(data[2], 'hex').copy(blocks[current], parseInt(data[1], 16));
      continue;
    }
    if (current && line.trim() !== '') current = null;
    if (/^\s*CPU:\s*$/.test(line)) { inCpu = true; continue; }
    if (inCpu) {
      const kv = line.match(/^\s+(Type|A|X|Y|P|S|PC):\s*(\S+)/);
      if (kv) cpu[kv[1]] = kv[2];
      else if (!/^\s+(Cumulative|Defer)/.test(line)) inCpu = false;
    }
  }
  return { ...blocks, cpu, disk };
}

if (process.argv[1]?.endsWith('aws-state.mjs')) {
  const [file, outDir] = process.argv.slice(2);
  const state = parseAws(fs.readFileSync(file, 'utf8'));
  fs.mkdirSync(outDir, { recursive: true });
  if (state.main) fs.writeFileSync(path.join(outDir, 'main.bin'), state.main);
  if (state.aux) fs.writeFileSync(path.join(outDir, 'aux.bin'), state.aux);
  fs.writeFileSync(path.join(outDir, 'cpu.json'), JSON.stringify(state.cpu, null, 2));
  console.log(`wrote ${Object.keys(state).filter((k) => k !== 'cpu' && k !== 'disk').join(', ')} and cpu.json to ${outDir}`);
}
