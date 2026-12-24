// Cycle counts on known code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Cpu6502 } from './cpu6502.mjs';

test('a DEX/BNE loop and a page-crossing read take the documented cycles', () => {
  const cpu = new Cpu6502();
  // $0300: LDX #$00 / DEX / BNE $0302 / LDA $10FF,X (X = 0: no cross) / LDY #1 / LDA $10FF,Y (cross) / RTS
  cpu.mem.set([0xa2, 0x00, 0xca, 0xd0, 0xfd, 0xbd, 0xff, 0x10, 0xa0, 0x01, 0xb9, 0xff, 0x10, 0x60], 0x300);
  cpu.call(0x300);
  // JSR 6 is not counted by call(); LDX 2, 256 × DEX 2, 255 × taken BNE 3, 1 × not taken 2,
  // LDA abs,X 4, LDY 2, LDA abs,Y 4 + 1, RTS 6.
  assert.equal(cpu.cycles, 2 + 256 * 2 + 255 * 3 + 2 + 4 + 2 + 5 + 6);
});
