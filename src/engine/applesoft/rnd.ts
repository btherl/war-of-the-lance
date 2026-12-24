// Applesoft's RND, bit for bit (ROM $EFAE), as a seeded generator.
//
// For RND(x) with x > 0, Applesoft computes, on its 5-byte floats:
//   seed = seed × 11879546 + 3.927677739E-8, then swaps the first and last mantissa bytes,
//   clears the sign, moves the exponent into the rounding byte, sets the exponent to $80
//   and normalizes. The result (0 ≤ r < 1) becomes the new seed.
// The two constants live at $EFA6 and $EFAA in the ROM and overlap by one byte.

import { ApplesoftFloat, type Packed } from './float';

const MULTIPLIER: Packed = [0x98, 0x35, 0x44, 0x7a, 0x68]; // $EFA6
const ADDEND: Packed = [0x68, 0x28, 0xb1, 0x46, 0x20]; // $EFAA

/** Converts a packed Applesoft float to a JavaScript number (exactly). */
export function unpack(p: Packed): number {
  if (p[0] === 0) return 0;
  const sign = p[1] & 0x80 ? -1 : 1;
  const mant = ((p[1] | 0x80) * 2 ** 24 + p[2] * 2 ** 16 + p[3] * 2 ** 8 + p[4]) / 2 ** 32;
  return sign * mant * 2 ** (p[0] - 128);
}

/**
 * The cycle the original always plays on. Applesoft's RND falls into a short cycle from any
 * seed (202, 4,082, 32,366 or 37,758 numbers, …); the original never reseeds and starts
 * from the same RNDSEED, so every game of it runs on this cycle of 37,758, entered within
 * about 2,000 draws of the opening menu (every one of the AppleWin save states is on it). One
 * of its seeds, and its length (docs/rnd.md).
 */
export const ORIGINAL_CYCLE_SEED: Packed = [114, 61, 179, 37, 128];
export const ORIGINAL_CYCLE_LENGTH = 37758;

/**
 * A seed `steps` draws along the original's cycle: where the original's RND would be
 * after its player had waited for some time at the opening menu.
 */
export function seedOnOriginalCycle(steps: number): Packed {
  const r = new ApplesoftRnd(ORIGINAL_CYCLE_SEED);
  for (let i = 0; i < steps % ORIGINAL_CYCLE_LENGTH; i++) r.next();
  return r.state;
}

export class ApplesoftRnd {
  private seed: Packed;
  private readonly fp = new ApplesoftFloat();

  /** @param seed the 5-byte RNDSEED ($C9–$CD). */
  constructor(seed: Packed) {
    this.seed = [...seed] as Packed;
  }

  /** The current seed, e.g. for saving a game. */
  get state(): Packed {
    return [...this.seed] as Packed;
  }

  /** Sets the seed (as a loaded game, or a test following the original, does). */
  set state(seed: Packed) {
    this.seed = [...seed] as Packed;
  }

  /** RND(1): the next number in the sequence, 0 ≤ r < 1. */
  next(): number {
    const fp = this.fp;
    const z = fp.z;
    fp.movfm(this.seed);
    fp.fmult(MULTIPLIER);
    fp.fadd(ADDEND);
    // $EFCC: swap the first and last mantissa bytes.
    const lo = z[0xa1]!;
    z[0xa1] = z[0x9e]!;
    z[0x9e] = lo;
    z[0xa2] = 0; // positive
    z[0xac] = z[0x9d]!; // the old exponent becomes the rounding byte
    z[0x9d] = 0x80;
    fp.normalize();
    this.seed = fp.movmf();
    return unpack(this.seed);
  }
}
