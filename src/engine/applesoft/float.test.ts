// Checks the float routines against the Applesoft ROM, run in a 6502 emulator: random
// chains of operations, as compiled statements do them (the FAC and its rounding byte
// carry from one operation to the next), compared byte for byte after every step.
// Needs local/rom/applesoft-d000.bin (node tools/extract-rom.mjs); skipped without it.

import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { ApplesoftFloat, type Packed } from './float';
// @ts-expect-error -- plain JavaScript tool module
import { Cpu6502 } from '../../../tools/cpu6502.mjs';

const ROM_PATH = 'local/rom/applesoft-d000.bin';
const haveRom = fs.existsSync(ROM_PATH);

const OPS = ['fadd', 'fsub', 'fmult', 'fdiv', 'int', 'abs'] as const;
type Op = (typeof OPS)[number];
const ROM_ENTRY: Record<Op, number> = { fadd: 0xe7be, fsub: 0xe7a7, fmult: 0xe97f, fdiv: 0xea66, int: 0xec23, abs: 0xebaf };
const OPERAND = 0x0300;

function prng(seed: number) {
  let s = seed;
  return (n: number) => {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    return (s >>> 8) % n;
  };
}

/** Packs a small integer exactly (as Applesoft stores it). */
function packInt(n: number): Packed {
  if (n === 0) return [0, 0, 0, 0, 0];
  const neg = n < 0;
  let m = Math.abs(n);
  let e = 0x80;
  while (m >= 1) { m /= 2; e++; }
  while (m < 0.5) { m *= 2; e--; }
  const mant = Math.round(m * 2 ** 32);
  return [e, ((mant >>> 24) & 0x7f) | (neg ? 0x80 : 0), (mant >>> 16) & 0xff, (mant >>> 8) & 0xff, mant & 0xff];
}

/** Random operands like the game's: small integers, percentages, fractions, randoms. */
function operand(r: (n: number) => number): Packed {
  switch (r(4)) {
    case 0: return packInt(r(1000) - (r(8) === 0 ? 500 : 0));
    case 1: return packInt([1, 2, 3, 4, 5, 10, 20, 50, 100, 150, 175, 200, 255, 256][r(14)]!);
    default: {
      // any normalized number with a modest exponent, sometimes negative
      return [0x78 + r(24), r(256) & (r(6) === 0 ? 0xff : 0x7f), r(256), r(256), r(256)];
    }
  }
}

function romMachine() {
  const mem = new Uint8Array(0x10000);
  mem.set(fs.readFileSync(ROM_PATH), 0xd000);
  const cpu = new Cpu6502(mem);
  const run = (addr: number, p?: Packed) => {
    if (p) mem.set(p, OPERAND);
    cpu.a = OPERAND & 0xff;
    cpu.x = OPERAND & 0xff; // (MOVMF takes the address in X, Y)
    cpu.y = OPERAND >> 8;
    cpu.sp = 0xff;
    cpu.call(addr);
  };
  return { mem, run };
}

const facBytes = (z: Uint8Array) => [...z.subarray(0x9d, 0xa3), z[0xac]];

describe.skipIf(!haveRom)('Applesoft float routines match the ROM', () => {
  it('in random chains of FADD, FSUB, FMULT, FDIV, INT and ABS', () => {
    const r = prng(7);
    const rom = romMachine();
    let ops = 0;
    for (let chain = 0; chain < 30000; chain++) {
      const ours = new ApplesoftFloat();
      const start = operand(r);
      rom.run(0xeaf9, start); // MOVFM
      ours.movfm(start);
      expect(facBytes(ours.z)).toEqual(facBytes(rom.mem));
      for (let k = 0; k < 6; k++) {
        const op = OPS[r(OPS.length)]!;
        const p = operand(r);
        // Skip what would be an error in the ROM: division by zero, or overflow.
        if (op === 'fdiv' && rom.mem[0x9d] === 0) continue;
        if (rom.mem[0x9d]! > 0xa8 && (op === 'fmult' || op === 'fdiv')) break;
        const before = facBytes(rom.mem);
        rom.run(ROM_ENTRY[op], op === 'int' || op === 'abs' ? undefined : p);
        if (op === 'int' || op === 'abs') ours[op]();
        else ours[op](p);
        ops++;
        expect(facBytes(ours.z), `${op} ${p.map((b) => b.toString(16))} on FAC ${before.map((b) => b!.toString(16))}`)
          .toEqual(facBytes(rom.mem));
      }
      // And the store (MOVMF rounds).
      rom.run(0xeb2b);
      expect(ours.movmf()).toEqual(Array.from(rom.mem.subarray(OPERAND, OPERAND + 5)));
    }
    expect(ops).toBeGreaterThan(100000);
  });
});
