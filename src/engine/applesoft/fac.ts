// Applesoft arithmetic as the compiled game modules do it, for porting formulas exactly.
//
// The compiler evaluates `a op b` by loading b into the FAC first, then calling the ROM
// routine with a from memory: FADD (a + FAC), FSUB (a − FAC), FMULT (a × FAC), FDIV
// (a / FAC). The FAC keeps its rounding byte from one operation to the next, and only a
// store (to a variable or a compiler temporary) rounds to the 5-byte format. The raw
// decompiles (local/dec/raw/<module>.bas) show each statement as one such chain.
//
// Example: the compiled `m = 100 - k * 4` is
//   fac(4).mul(k).subFrom(100).st()
// and `s = s * (m / 100)` is
//   fac(100).divInto(m).mul(s).st()
//
// Plain integer arithmetic (sums and products of small integers, INT(a / b) of small
// integers) is exact either way and can use JavaScript numbers directly.

import { ApplesoftFloat, type Packed } from './float';
import { unpack } from './rnd';

/** A JavaScript number as a packed Applesoft float. It must be exactly representable. */
export function pack(x: number): Packed {
  if (x === 0) return [0, 0, 0, 0, 0];
  const neg = x < 0;
  let m = Math.abs(x);
  let e = 0x80;
  while (m >= 1) { m /= 2; e++; }
  while (m < 0.5) { m *= 2; e--; }
  const mant = m * 2 ** 32;
  if (!Number.isInteger(mant) || e < 1 || e > 255) throw new Error(`${x} is not an Applesoft number`);
  return [e, (Math.floor(mant / 2 ** 24) & 0x7f) | (neg ? 0x80 : 0), Math.floor(mant / 2 ** 16) & 0xff, Math.floor(mant / 2 ** 8) & 0xff, mant & 0xff];
}

export class Fac {
  private readonly fp = new ApplesoftFloat();

  constructor(x: number) {
    this.fp.movfm(pack(x));
  }

  /** FAC = x + FAC */
  add(x: number): this { this.fp.fadd(pack(x)); return this; }
  /** FAC = x − FAC */
  subFrom(x: number): this { this.fp.fsub(pack(x)); return this; }
  /** FAC = x × FAC */
  mul(x: number): this { this.fp.fmult(pack(x)); return this; }
  /** FAC = x / FAC */
  divInto(x: number): this { this.fp.fdiv(pack(x)); return this; }
  /** FAC = INT(FAC) */
  int(): this { this.fp.int(); return this; }
  /** FAC = ABS(FAC) */
  abs(): this { this.fp.abs(); return this; }

  /** Stores the FAC (MOVMF, which rounds) and returns the stored value. */
  st(): number {
    return unpack(this.fp.movmf());
  }
}

/** Starts a chain: FAC = x. */
export const fac = (x: number) => new Fac(x);
