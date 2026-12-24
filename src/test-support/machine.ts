// The original machine resumed from one of the save states and run until it waits for a
// key, for tests that call the original's routines directly (m.cpu.call(addr)).

import fs from 'node:fs';
import { SAVES } from './original-game';
// @ts-expect-error -- plain JavaScript tool module
import { Apple2 } from '../../tools/apple2.mjs';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function machine(save: keyof typeof SAVES): any {
  const config = JSON.parse(fs.readFileSync('local.config.json', 'utf8'));
  const m = new Apple2(new Uint8Array(fs.readFileSync('local/rom/apple2e-enhanced.bin')), `${config.originalsDir}/${SAVES[save]}`);
  m.runUntilIdle();
  return m;
}

/** A deterministic pseudo-random sequence for choosing test cases. */
export function prng(seed: number) {
  let s = seed;
  return (n: number) => {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    return (s >>> 8) % n;
  };
}
