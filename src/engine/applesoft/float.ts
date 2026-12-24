// Bit-exact port of the Applesoft ROM floating-point routines: those RND needs, plus the
// arithmetic the compiled game modules use (FADD, FSUB, FMULT, FDIV, INT, ABS).
//
// Applesoft keeps numbers in a 5-byte packed format: exponent (bias $80, 0 means zero),
// then a 32-bit mantissa whose top bit is replaced by the sign. Arithmetic happens in the
// floating-point accumulator FAC ($9D–$A2, plus the rounding byte $AC) and the argument
// register ARG ($A5–$AA).
//
// Each routine below is a line-by-line translation of the ROM code, keeping the 6502's
// register and carry behaviour, so results match the original exactly. The ROM addresses
// are noted so the translation can be checked against a disassembly. Error paths
// (overflow, division by zero) throw.
//
// Tested against the ROM itself, run in tools/cpu6502.mjs (rnd.test.ts, float.test.ts).

export type Packed = [number, number, number, number, number];

/** Zero-page locations used by the routines (as in the ROM). */
const FAC = 0x9d; // exponent; mantissa $9E..$A1; sign $A2
const ARG = 0xa5; // exponent; mantissa $A6..$A9; sign $AA
const SGNCPR = 0xab;
const FACEXT = 0xac;
const SHIFTSIGNEXT = 0xa4;
const RESULT = 0x62; // $62..$65
const ARGEXT = 0x92;

export class ApplesoftFloat {
  /** The zero page as the routines see it. */
  readonly z = new Uint8Array(256);
  private c = 0; // carry flag
  private y = 0; // the Y register after the shift routines (QINT stores it in $A4)

  // --- small 6502 helpers --------------------------------------------------------------
  private adc(a: number, m: number): number {
    const r = a + m + this.c;
    this.c = r > 0xff ? 1 : 0;
    return r & 0xff;
  }
  private sbc(a: number, m: number): number {
    const r = a - m - (1 - this.c);
    this.c = r >= 0 ? 1 : 0;
    return r & 0xff;
  }
  private ror(addr: number): void {
    const v = this.z[addr]!;
    const out = v & 1;
    this.z[addr] = (v >> 1) | (this.c << 7);
    this.c = out;
  }
  private rol(addr: number): void {
    const v = this.z[addr]!;
    const out = v >> 7;
    this.z[addr] = ((v << 1) | this.c) & 0xff;
    this.c = out;
  }

  // --- $EAF9 MOVFM: FAC = packed number ------------------------------------------------
  movfm(p: Packed): void {
    const z = this.z;
    z[FAC + 4] = p[4];
    z[FAC + 3] = p[3];
    z[FAC + 2] = p[2];
    z[FAC + 5] = p[1];
    z[FAC + 1] = p[1] | 0x80;
    z[FAC] = p[0];
    z[FACEXT] = 0;
  }

  // --- $E9E3 CONUPK: ARG = packed number -----------------------------------------------
  private conupk(p: Packed): number {
    const z = this.z;
    z[ARG + 4] = p[4];
    z[ARG + 3] = p[3];
    z[ARG + 2] = p[2];
    z[ARG + 5] = p[1];
    z[SGNCPR] = p[1] ^ z[FAC + 5]!;
    z[ARG + 1] = p[1] | 0x80;
    z[ARG] = p[0];
    return z[FAC]!;
  }

  // --- $EB2B MOVMF: packed number = FAC (rounded) --------------------------------------
  movmf(): Packed {
    this.roundFac();
    const z = this.z;
    const out: Packed = [z[FAC]!, (z[FAC + 5]! | 0x7f) & z[FAC + 1]!, z[FAC + 2]!, z[FAC + 3]!, z[FAC + 4]!];
    z[FACEXT] = 0;
    return out;
  }

  // --- $EB72 ROUND.FAC -----------------------------------------------------------------
  private roundFac(): void {
    const z = this.z;
    if (z[FAC] === 0) return;
    // ASL $AC
    this.c = z[FACEXT]! >> 7;
    z[FACEXT] = (z[FACEXT]! << 1) & 0xff;
    if (!this.c) return;
    // JSR $E8C6 INCREMENT.MANTISSA; BNE done; JMP $E88F
    if (this.incrementMantissa() !== 0) return;
    this.e88f();
  }

  // --- $E8C6: increment mantissa ($A1 upwards). Returns the last incremented byte. -----
  private incrementMantissa(): number {
    const z = this.z;
    for (const a of [FAC + 4, FAC + 3, FAC + 2, FAC + 1]) {
      z[a] = (z[a]! + 1) & 0xff;
      if (z[a] !== 0) return z[a]!;
    }
    return 0;
  }

  // --- $E88F: mantissa overflowed: bump exponent and shift right one bit ---------------
  private e88f(): void {
    const z = this.z;
    z[FAC] = (z[FAC]! + 1) & 0xff;
    if (z[FAC] === 0) throw new Error('?OVERFLOW ERROR');
    this.ror(FAC + 1);
    this.ror(FAC + 2);
    this.ror(FAC + 3);
    this.ror(FAC + 4);
    this.ror(FACEXT);
  }

  // --- $E84E: FAC = 0 -------------------------------------------------------------------
  private zeroFac(): void {
    this.z[FAC] = 0;
    this.z[FAC + 5] = 0;
  }

  // --- $E82E NORMALIZE.FAC.2 -----------------------------------------------------------
  normalize(): void {
    const z = this.z;
    let a = 0; // TYA with Y = 0
    this.c = 0;
    // Shift whole bytes while the top mantissa byte is zero.
    while (z[FAC + 1] === 0) {
      z[FAC + 1] = z[FAC + 2]!;
      z[FAC + 2] = z[FAC + 3]!;
      z[FAC + 3] = z[FAC + 4]!;
      z[FAC + 4] = z[FACEXT]!;
      z[FACEXT] = 0;
      a = this.adc(a, 8);
      if (a === 0x20) { this.zeroFac(); return; }
    }
    // $E880: shift bits left until the top bit is set, counting in A.
    while ((z[FAC + 1]! & 0x80) === 0) {
      a = this.adc(a, 1);
      this.c = z[FACEXT]! >> 7; z[FACEXT] = (z[FACEXT]! << 1) & 0xff;
      this.rol(FAC + 4);
      this.rol(FAC + 3);
      this.rol(FAC + 2);
      this.rol(FAC + 1);
    }
    // $E882: SEC; SBC $9D
    this.c = 1;
    a = this.sbc(a, z[FAC]!);
    if (this.c) { this.zeroFac(); return; } // underflow
    // EOR #$FF; ADC #$01
    a = this.adc(a ^ 0xff, 1);
    z[FAC] = a;
    // $E88D: BCC done; else overflow handling
    if (this.c) this.e88f();
  }

  // --- $E8DA / $E8F0 / $E907: shift the 4 bytes at x+1..x+4 right by -a bits ----------
  // (a is a negative shift count; the bits shifted out go into the returned A register.)
  private shiftRight(x: number, a: number, enterAt: 'E8DA' | 'E8F0'): number {
    const z = this.z;
    let y = 0;
    let entry = enterAt;
    for (;;) {
      if (entry === 'E8DA') {
        // $E8DC: move bytes right by one byte.
        z[FACEXT] = z[x + 4]!;
        z[x + 4] = z[x + 3]!;
        z[x + 3] = z[x + 2]!;
        z[x + 2] = z[x + 1]!;
        z[x + 1] = z[SHIFTSIGNEXT]!;
      }
      entry = 'E8DA';
      // $E8F0: ADC #$08; BMI/BEQ loop.
      a = this.adc(a, 8);
      if (a & 0x80 || a === 0) continue;
      break;
    }
    // $E8F6: SBC #$08; TAY; LDA $AC; BCS done
    a = this.sbc(a, 8);
    y = a;
    a = z[FACEXT]!;
    if (this.c) { this.c = 0; this.y = y; return a; }
    // $E8FD: shift right one bit at a time, sign-extending the top byte.
    do {
      const top = z[x + 1]!;
      this.c = top >> 7;
      z[x + 1] = (top << 1) & 0xff;
      if (this.c) z[x + 1] = (z[x + 1]! + 1) & 0xff;
      this.ror(x + 1);
      this.ror(x + 1);
      this.ror(x + 2);
      this.ror(x + 3);
      this.ror(x + 4);
      // ROR A
      const out = a & 1;
      a = (a >> 1) | (this.c << 7);
      this.c = out;
      y = (y + 1) & 0xff;
    } while (y !== 0);
    this.c = 0;
    this.y = 0;
    return a;
  }

  // --- $E97F FMULT: FAC = packed × FAC -------------------------------------------------
  fmult(p: Packed): void {
    const z = this.z;
    if (this.conupk(p) === 0) return; // FAC is zero: result zero
    if (!this.addExponents()) return; // underflow: FAC set to zero
    z[RESULT] = 0; z[RESULT + 1] = 0; z[RESULT + 2] = 0; z[RESULT + 3] = 0;
    this.multiplyByte(z[FACEXT]!, false);
    this.multiplyByte(z[FAC + 4]!, false);
    this.multiplyByte(z[FAC + 3]!, false);
    this.multiplyByte(z[FAC + 2]!, false);
    this.multiplyByte(z[FAC + 1]!, true);
    // $EAE6: copy RESULT to the mantissa and normalize.
    z[FAC + 1] = z[RESULT]!;
    z[FAC + 2] = z[RESULT + 1]!;
    z[FAC + 3] = z[RESULT + 2]!;
    z[FAC + 4] = z[RESULT + 3]!;
    this.normalize();
  }

  // --- $E9B0 / $E9B5 -------------------------------------------------------------------
  private multiplyByte(byte: number, last: boolean): void {
    const z = this.z;
    if (byte === 0 && !last) {
      // $E8DA with X = $61 and A = 0: shift RESULT right by one byte.
      this.shiftRight(RESULT - 1, 0, 'E8DA');
      return;
    }
    // LSR A; ORA #$80
    this.c = byte & 1;
    let a = (byte >> 1) | 0x80;
    for (;;) {
      const y = a;
      if (this.c) {
        this.c = 0;
        z[RESULT + 3] = this.adc(z[RESULT + 3]!, z[ARG + 4]!);
        z[RESULT + 2] = this.adc(z[RESULT + 2]!, z[ARG + 3]!);
        z[RESULT + 1] = this.adc(z[RESULT + 1]!, z[ARG + 2]!);
        z[RESULT] = this.adc(z[RESULT]!, z[ARG + 1]!);
      }
      this.ror(RESULT);
      this.ror(RESULT + 1);
      this.ror(RESULT + 2);
      this.ror(RESULT + 3);
      this.ror(FACEXT);
      // TYA; LSR A; BNE loop
      this.c = y & 1;
      a = y >> 1;
      if (a === 0) return;
    }
  }

  // --- $EA0E ADD.EXPONENTS. Returns false when the result underflows to zero. ----------
  private addExponents(): boolean {
    const z = this.z;
    let a = z[ARG]!;
    if (a === 0) { this.zeroFac(); return false; }
    this.c = 0;
    a = this.adc(a, z[FAC]!);
    if (!this.c) {
      // $EA1B: BPL → underflow (zero).
      if ((a & 0x80) === 0) { this.zeroFac(); return false; }
    } else {
      if (a & 0x80) throw new Error('?OVERFLOW ERROR');
      this.c = 0;
    }
    a = this.adc(a, 0x80);
    z[FAC] = a;
    if (a === 0) {
      // JMP $E852: STA $A2 (A = 0), RTS — FMULT carries on with a zero exponent.
      z[FAC + 5] = 0;
      return true;
    }
    z[FAC + 5] = z[SGNCPR]!;
    return true;
  }

  // --- $E7BE FADD: FAC = packed + FAC --------------------------------------------------
  fadd(p: Packed): void {
    this.faddt(this.conupk(p));
  }

  // --- $E7A7 FSUB: FAC = packed − FAC --------------------------------------------------
  fsub(p: Packed): void {
    const z = this.z;
    this.conupk(p);
    z[FAC + 5] = z[FAC + 5]! ^ 0xff;
    z[SGNCPR] = z[FAC + 5]! ^ z[ARG + 5]!;
    this.faddt(z[FAC]!);
  }

  // --- $E7C1 FADDT: FAC = ARG + FAC (facExp is FAC's exponent, as in A) ----------------
  private faddt(facExp: number): void {
    const z = this.z;
    if (facExp === 0) {
      // $EB53: FAC = ARG
      z[FAC + 5] = z[ARG + 5]!;
      for (let i = 0; i < 5; i++) z[FAC + i] = z[ARG + i]!;
      z[FACEXT] = 0;
      return;
    }
    z[ARGEXT] = z[FACEXT]!; // $E7C6
    let x = ARG; // the operand to shift right
    let a = z[ARG]!;
    const y = a;
    if (a === 0) return; // $E79F: adding zero
    this.c = 1;
    a = this.sbc(a, z[FAC]!);
    if (a !== 0) {
      if (!this.c) {
        // $E7EA: ARG is smaller.
        z[FACEXT] = 0;
      } else {
        // $E7D8: FAC is smaller: FAC takes ARG's exponent and sign, and is shifted.
        z[FAC] = y;
        z[FAC + 5] = z[ARG + 5]!;
        a = this.adc(a ^ 0xff, 0);
        z[ARGEXT] = 0;
        x = FAC;
      }
      // $E7EE: CMP #$F9; BMI $E7B9
      this.c = a >= 0xf9 ? 1 : 0;
      if (((a - 0xf9) & 0x80) !== 0) {
        a = this.shiftRight(x, a, 'E8F0'); // $E7B9: JSR $E8F0 (returns with carry clear)
      } else {
        a = this.shiftBits(x, a); // $E7F2
      }
    }
    // $E7FA: BIT $AB; BPL $E855 (same signs: add)
    if ((z[SGNCPR]! & 0x80) !== 0) {
      // $E7FE: different signs: the unshifted operand minus the shifted one, into FAC.
      const from = x === ARG ? FAC : ARG;
      this.c = 1;
      z[FACEXT] = this.adc(a ^ 0xff, z[ARGEXT]!);
      z[FAC + 4] = this.sbc(z[from + 4]!, z[x + 4]!);
      z[FAC + 3] = this.sbc(z[from + 3]!, z[x + 3]!);
      z[FAC + 2] = this.sbc(z[from + 2]!, z[x + 2]!);
      z[FAC + 1] = this.sbc(z[from + 1]!, z[x + 1]!);
      if (!this.c) this.complementFac(); // $E829: BCS $E82E; JSR $E89E
      this.normalize();
      return;
    }
    z[FACEXT] = this.adc(a, z[ARGEXT]!);
    z[FAC + 4] = this.adc(z[FAC + 4]!, z[ARG + 4]!);
    z[FAC + 3] = this.adc(z[FAC + 3]!, z[ARG + 3]!);
    z[FAC + 2] = this.adc(z[FAC + 2]!, z[ARG + 2]!);
    z[FAC + 1] = this.adc(z[FAC + 1]!, z[ARG + 1]!);
    if (this.c) this.e88f(); // $E871 → $E88D
  }

  // --- $E89E: negate FAC (sign and two's complement of the mantissa) -------------------
  private complementFac(): void {
    const z = this.z;
    z[FAC + 5] = z[FAC + 5]! ^ 0xff;
    this.complementMantissa();
  }

  // --- $E8A4: two's complement of the mantissa and rounding byte -----------------------
  private complementMantissa(): void {
    const z = this.z;
    for (const a of [FAC + 1, FAC + 2, FAC + 3, FAC + 4, FACEXT]) z[a] = z[a]! ^ 0xff;
    z[FACEXT] = (z[FACEXT]! + 1) & 0xff;
    if (z[FACEXT] !== 0) return;
    this.incrementMantissa();
  }

  // --- $EA66 FDIV: FAC = packed / FAC --------------------------------------------------
  fdiv(p: Packed): void {
    const z = this.z;
    if (this.conupk(p) === 0) throw new Error('?DIVISION BY ZERO ERROR');
    this.roundFac(); // $EA6B
    this.c = 1;
    z[FAC] = this.sbc(0, z[FAC]!);
    if (!this.addExponents()) return;
    z[FAC] = (z[FAC]! + 1) & 0xff;
    if (z[FAC] === 0) throw new Error('?OVERFLOW ERROR');
    let x = 0xfc;
    let a = 1;
    let compare = true;
    for (;;) {
      if (compare) {
        // $EA80: carry = ARG mantissa ≥ FAC mantissa (first differing byte, or the last)
        let i = 1;
        while (i < 4 && z[ARG + i] === z[FAC + i]) i++;
        this.c = z[ARG + i]! >= z[FAC + i]! ? 1 : 0;
      }
      // $EA96: PHP; ROL A
      const saved = this.c;
      const out = a >> 7;
      a = ((a << 1) | saved) & 0xff;
      if (out) {
        x = (x + 1) & 0xff;
        z[(0x65 + x) & 0xff] = a; // STA $65,X: RESULT, then $66 (unused)
        if (x === 0) {
          a = 0x40; // $EAD1: two more quotient bits
        } else if (x < 0x80) {
          // $EAD5: the two extra bits become the rounding byte; $EAE6 copies RESULT.
          z[FACEXT] = (a << 6) & 0xff;
          z[FAC + 1] = z[RESULT]!;
          z[FAC + 2] = z[RESULT + 1]!;
          z[FAC + 3] = z[RESULT + 2]!;
          z[FAC + 4] = z[RESULT + 3]!;
          this.normalize();
          return;
        } else {
          a = 1;
        }
      }
      // $EAA3: PLP; BCS $EAB4 (subtract FAC from ARG)
      if (saved) {
        this.c = 1;
        z[ARG + 4] = this.sbc(z[ARG + 4]!, z[FAC + 4]!);
        z[ARG + 3] = this.sbc(z[ARG + 3]!, z[FAC + 3]!);
        z[ARG + 2] = this.sbc(z[ARG + 2]!, z[FAC + 2]!);
        z[ARG + 1] = this.sbc(z[ARG + 1]!, z[FAC + 1]!);
      }
      // $EAA6: shift ARG left.
      this.c = z[ARG + 4]! >> 7;
      z[ARG + 4] = (z[ARG + 4]! << 1) & 0xff;
      this.rol(ARG + 3);
      this.rol(ARG + 2);
      this.rol(ARG + 1);
      if (this.c) { compare = false; continue; } // BCS $EA96 with carry set
      if (z[ARG + 1]! & 0x80) { compare = true; continue; } // BMI $EA80
      compare = false; // BPL $EA96 with carry clear
    }
  }

  // --- $EC23 INT ------------------------------------------------------------------------
  int(): void {
    const z = this.z;
    if (z[FAC]! >= 0xa0) return;
    this.qint(); // $EBF2
    z[FACEXT] = this.y;
    const sign = z[FAC + 5]!;
    z[FAC + 5] = this.y;
    this.c = (sign ^ 0x80) >> 7; // EOR #$80; ROL A
    z[FAC] = 0xa0;
    z[0x0d] = z[FAC + 4]!;
    if (!this.c) this.complementFac(); // $E829: BCS $E82E; JSR $E89E
    this.normalize();
  }

  // --- $EBF2 QINT: FAC's mantissa = the integer part (32-bit two's complement) ---------
  private qint(): void {
    const z = this.z;
    let a = z[FAC]!;
    if (a === 0) {
      // $EC40
      z[FAC + 1] = 0; z[FAC + 2] = 0; z[FAC + 3] = 0; z[FAC + 4] = 0;
      this.y = 0;
      return;
    }
    this.c = 1;
    a = this.sbc(a, 0xa0);
    if (z[FAC + 5]! & 0x80) {
      z[SHIFTSIGNEXT] = 0xff;
      this.complementMantissa(); // $E8A4 (TAX/TXA keep A)
    }
    // $EC06: CMP #$F9; BPL $EC12
    this.c = a >= 0xf9 ? 1 : 0;
    if (((a - 0xf9) & 0x80) !== 0) {
      this.shiftRight(FAC, a, 'E8F0');
    } else {
      // $EC12: shift the sign bit in at the top, then the bit shifts at $E907.
      const top = z[FAC + 1]!;
      this.c = top & 1;
      z[FAC + 1] = (z[FAC + 5]! & 0x80) | (top >> 1);
      this.shiftBits907(FAC, a, z[FAC + 1]!);
    }
    z[SHIFTSIGNEXT] = this.y;
  }

  // --- $EBAF ABS ------------------------------------------------------------------------
  abs(): void {
    this.z[FAC + 5] = this.z[FAC + 5]! >> 1;
  }

  // $E7F2..$E911 path: shift x's mantissa right by -a bits (a in $F9..$FF).
  private shiftBits(x: number, a: number): number {
    const z = this.z;
    // TAY; LDA $AC; LSR 1,X then enter $E907 (ROR 2,X …)
    const top = z[x + 1]!;
    this.c = top & 1;
    z[x + 1] = top >> 1;
    return this.shiftBits907(x, a, z[FACEXT]!);
  }

  // $E907..$E911 with Y = count (negative), A = acc, and the carry holding the bit to
  // rotate into byte 2.
  private shiftBits907(x: number, count: number, acc0: number): number {
    const z = this.z;
    let y = count;
    let acc = acc0;
    for (;;) {
      this.ror(x + 2);
      this.ror(x + 3);
      this.ror(x + 4);
      const out = acc & 1;
      acc = (acc >> 1) | (this.c << 7);
      this.c = out;
      y = (y + 1) & 0xff;
      if (y === 0) break;
      // loop back to $E8FD: arithmetic shift of the top byte
      const t = z[x + 1]!;
      this.c = t >> 7;
      z[x + 1] = (t << 1) & 0xff;
      if (this.c) z[x + 1] = (z[x + 1]! + 1) & 0xff;
      this.ror(x + 1);
      this.ror(x + 1);
    }
    this.c = 0;
    this.y = 0;
    return acc;
  }
}
