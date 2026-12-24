// Checks the TypeScript RND against the original Applesoft ROM, run in a 6502 emulator.
// Needs local/rom/applesoft-d000.bin (node tools/extract-rom.mjs); skipped without it.

import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { ApplesoftRnd, unpack } from './rnd';
import type { Packed } from './float';
// @ts-expect-error -- plain JavaScript tool module
import { Cpu6502 } from '../../../tools/cpu6502.mjs';

const ROM_PATH = 'local/rom/applesoft-d000.bin';
const haveRom = fs.existsSync(ROM_PATH);

function romRnd(seed: Packed, count: number): Packed[] {
  const mem = new Uint8Array(0x10000);
  mem.set(fs.readFileSync(ROM_PATH), 0xd000);
  const cpu = new Cpu6502(mem);
  mem.set(seed, 0xc9);
  const out: Packed[] = [];
  for (let i = 0; i < count; i++) {
    // FAC = 1.0
    mem.set([0x81, 0x80, 0, 0, 0, 0], 0x9d);
    mem[0xac] = 0;
    cpu.sp = 0xff;
    cpu.call(0xefae);
    out.push(Array.from(mem.subarray(0xc9, 0xce)) as Packed);
  }
  return out;
}

describe('unpack', () => {
  it('decodes Applesoft floats', () => {
    expect(unpack([0x81, 0x00, 0, 0, 0])).toBe(1);
    expect(unpack([0x90, 0x64, 0x85, 0, 0])).toBe(58501);
    expect(unpack([0, 0, 0, 0, 0])).toBe(0);
  });
});

describe.skipIf(!haveRom)('ApplesoftRnd matches the ROM', () => {
  const seeds: Packed[] = [
    [0x80, 0x4f, 0xc7, 0x52, 0x58], // an arbitrary normalized seed
    [0x81, 0x00, 0x00, 0x00, 0x00],
    [0x7f, 0x12, 0x34, 0x56, 0x78],
    [0x80, 0x7f, 0xff, 0xff, 0xff],
  ];
  // A few hundred random seeds too. Seeds are always positive (RND stores them that way).
  let s = 12345;
  const lcg = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) & 0xff;
  for (let i = 0; i < 300; i++) seeds.push([0x70 + (lcg() & 0x1f), lcg() & 0x7f, lcg(), lcg(), lcg()]);

  it('produces the same sequences, byte for byte', () => {
    for (const seed of seeds) {
      const expected = romRnd(seed, 200);
      const rnd = new ApplesoftRnd(seed);
      for (let i = 0; i < expected.length; i++) {
        rnd.next();
        expect(rnd.state, `seed ${seed.map((b) => b.toString(16)).join(' ')} step ${i}`).toEqual(expected[i]);
      }
    }
  });

  it('stays within 0 ≤ r < 1', () => {
    const rnd = new ApplesoftRnd([0x80, 0x4f, 0xc7, 0x52, 0x58]);
    for (let i = 0; i < 10000; i++) {
      const r = rnd.next();
      expect(r).toBeGreaterThanOrEqual(0);
      expect(r).toBeLessThan(1);
    }
  });
});
