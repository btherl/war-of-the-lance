// A small NMOS 6502 emulator, for running original ROM routines to produce test vectors.
// Documented opcodes only; no decimal-mode arithmetic (Applesoft never uses it). Counts
// cycles (`cycles`), for measuring how long the original's pauses take.

import { CYCLES, PAGE_PENALTY } from './cycles6502.mjs';

export class Cpu6502 {
  constructor(mem = new Uint8Array(0x10000)) {
    this.mem = mem;
    this.a = 0; this.x = 0; this.y = 0; this.sp = 0xfd; this.pc = 0;
    this.c = 0; this.z = 0; this.i = 1; this.d = 0; this.v = 0; this.n = 0;
    this.cycles = 0;
  }

  read(a) { return this.mem[a & 0xffff]; }
  write(a, v) { this.mem[a & 0xffff] = v & 0xff; }
  read16(a) { return this.read(a) | (this.read(a + 1) << 8); }
  // 6502 indirect-JMP page-wrap bug.
  read16bug(a) { return this.read(a) | (this.read((a & 0xff00) | ((a + 1) & 0xff)) << 8); }
  push(v) { this.write(0x100 + this.sp, v); this.sp = (this.sp - 1) & 0xff; }
  pull() { this.sp = (this.sp + 1) & 0xff; return this.read(0x100 + this.sp); }
  setZN(v) { this.z = (v & 0xff) === 0 ? 1 : 0; this.n = (v >> 7) & 1; return v & 0xff; }
  get p() { return (this.n << 7) | (this.v << 6) | 0x20 | (this.d << 3) | (this.i << 2) | (this.z << 1) | this.c; }
  set p(v) { this.n = (v >> 7) & 1; this.v = (v >> 6) & 1; this.d = (v >> 3) & 1; this.i = (v >> 2) & 1; this.z = (v >> 1) & 1; this.c = v & 1; }

  // Calls the subroutine at addr and runs until it returns. Throws on BRK or runaway.
  call(addr, maxSteps = 5_000_000) {
    const sentinel = 0xfff0;
    this.push(((sentinel - 1) >> 8) & 0xff);
    this.push((sentinel - 1) & 0xff);
    this.pc = addr;
    for (let n = 0; n < maxSteps; n++) {
      if (this.pc === sentinel) return;
      this.step();
    }
    throw new Error(`routine at $${addr.toString(16)} did not return`);
  }

  step() {
    const op = this.read(this.pc);
    const pc1 = this.pc + 1;
    this.cycles += CYCLES[op];
    const cross = (base, addr) => { if (PAGE_PENALTY.has(op) && (base & 0xff00) !== (addr & 0xff00)) this.cycles++; return addr; };
    const imm = () => { this.pc += 2; return this.read(pc1); };
    const zp = () => { this.pc += 2; return this.read(pc1); };
    const zpx = () => { this.pc += 2; return (this.read(pc1) + this.x) & 0xff; };
    const zpy = () => { this.pc += 2; return (this.read(pc1) + this.y) & 0xff; };
    const abs = () => { this.pc += 3; return this.read16(pc1); };
    const absx = () => { this.pc += 3; const b = this.read16(pc1); return cross(b, (b + this.x) & 0xffff); };
    const absy = () => { this.pc += 3; const b = this.read16(pc1); return cross(b, (b + this.y) & 0xffff); };
    const indx = () => { this.pc += 2; const z = (this.read(pc1) + this.x) & 0xff; return this.read(z) | (this.read((z + 1) & 0xff) << 8); };
    const indy = () => { this.pc += 2; const z = this.read(pc1); const b = this.read(z) | (this.read((z + 1) & 0xff) << 8); return cross(b, (b + this.y) & 0xffff); };

    const adc = (m) => {
      if (this.d) throw new Error('decimal mode not supported');
      const r = this.a + m + this.c;
      this.v = (~(this.a ^ m) & (this.a ^ r) & 0x80) ? 1 : 0;
      this.c = r > 0xff ? 1 : 0;
      this.a = this.setZN(r);
    };
    const sbc = (m) => adc(m ^ 0xff);
    const cmp = (r, m) => { const t = r - m; this.c = t >= 0 ? 1 : 0; this.setZN(t); };
    const branch = (cond) => {
      const off = this.read(pc1);
      this.pc += 2;
      if (cond) {
        const to = (this.pc + ((off << 24) >> 24)) & 0xffff;
        this.cycles += (to & 0xff00) === (this.pc & 0xff00) ? 1 : 2;
        this.pc = to;
      }
    };
    const asl = (v) => { this.c = (v >> 7) & 1; return this.setZN(v << 1); };
    const lsr = (v) => { this.c = v & 1; return this.setZN(v >> 1); };
    const rol = (v) => { const c = this.c; this.c = (v >> 7) & 1; return this.setZN((v << 1) | c); };
    const ror = (v) => { const c = this.c; this.c = v & 1; return this.setZN((v >> 1) | (c << 7)); };
    const rmw = (addr, f) => this.write(addr, f(this.read(addr)));
    const bit = (m) => { this.z = (this.a & m) === 0 ? 1 : 0; this.n = (m >> 7) & 1; this.v = (m >> 6) & 1; };

    const ALU = [
      (m) => { this.a = this.setZN(this.a | m); },
      (m) => { this.a = this.setZN(this.a & m); },
      (m) => { this.a = this.setZN(this.a ^ m); },
      adc,
      null, // STA
      (m) => { this.a = this.setZN(m); },
      (m) => cmp(this.a, m),
      sbc,
    ];
    const group = op >> 5;
    if ((op & 3) === 1) {
      const modes = [indx, zp, imm, abs, indy, zpx, absy, absx];
      const mode = (op >> 2) & 7;
      if (group === 4) {
        if (mode === 2) throw new Error(`illegal opcode $${op.toString(16)}`);
        const a = modes[mode]();
        this.write(a, this.a);
      } else {
        const v = mode === 2 ? modes[mode]() : this.read(modes[mode]());
        ALU[group](v);
      }
      return;
    }

    switch (op) {
      // Read-modify-write.
      case 0x0a: this.a = asl(this.a); this.pc += 1; break;
      case 0x06: rmw(zp(), asl); break; case 0x16: rmw(zpx(), asl); break;
      case 0x0e: rmw(abs(), asl); break; case 0x1e: rmw(absx(), asl); break;
      case 0x4a: this.a = lsr(this.a); this.pc += 1; break;
      case 0x46: rmw(zp(), lsr); break; case 0x56: rmw(zpx(), lsr); break;
      case 0x4e: rmw(abs(), lsr); break; case 0x5e: rmw(absx(), lsr); break;
      case 0x2a: this.a = rol(this.a); this.pc += 1; break;
      case 0x26: rmw(zp(), rol); break; case 0x36: rmw(zpx(), rol); break;
      case 0x2e: rmw(abs(), rol); break; case 0x3e: rmw(absx(), rol); break;
      case 0x6a: this.a = ror(this.a); this.pc += 1; break;
      case 0x66: rmw(zp(), ror); break; case 0x76: rmw(zpx(), ror); break;
      case 0x6e: rmw(abs(), ror); break; case 0x7e: rmw(absx(), ror); break;
      case 0xc6: rmw(zp(), (v) => this.setZN(v - 1)); break; case 0xd6: rmw(zpx(), (v) => this.setZN(v - 1)); break;
      case 0xce: rmw(abs(), (v) => this.setZN(v - 1)); break; case 0xde: rmw(absx(), (v) => this.setZN(v - 1)); break;
      case 0xe6: rmw(zp(), (v) => this.setZN(v + 1)); break; case 0xf6: rmw(zpx(), (v) => this.setZN(v + 1)); break;
      case 0xee: rmw(abs(), (v) => this.setZN(v + 1)); break; case 0xfe: rmw(absx(), (v) => this.setZN(v + 1)); break;
      // Loads and stores of X/Y.
      case 0xa2: this.x = this.setZN(imm()); break; case 0xa6: this.x = this.setZN(this.read(zp())); break;
      case 0xb6: this.x = this.setZN(this.read(zpy())); break; case 0xae: this.x = this.setZN(this.read(abs())); break;
      case 0xbe: this.x = this.setZN(this.read(absy())); break;
      case 0xa0: this.y = this.setZN(imm()); break; case 0xa4: this.y = this.setZN(this.read(zp())); break;
      case 0xb4: this.y = this.setZN(this.read(zpx())); break; case 0xac: this.y = this.setZN(this.read(abs())); break;
      case 0xbc: this.y = this.setZN(this.read(absx())); break;
      case 0x86: this.write(zp(), this.x); break; case 0x96: this.write(zpy(), this.x); break; case 0x8e: this.write(abs(), this.x); break;
      case 0x84: this.write(zp(), this.y); break; case 0x94: this.write(zpx(), this.y); break; case 0x8c: this.write(abs(), this.y); break;
      // Compares.
      case 0xe0: cmp(this.x, imm()); break; case 0xe4: cmp(this.x, this.read(zp())); break; case 0xec: cmp(this.x, this.read(abs())); break;
      case 0xc0: cmp(this.y, imm()); break; case 0xc4: cmp(this.y, this.read(zp())); break; case 0xcc: cmp(this.y, this.read(abs())); break;
      case 0x24: bit(this.read(zp())); break; case 0x2c: bit(this.read(abs())); break;
      // Branches.
      case 0x10: branch(!this.n); break; case 0x30: branch(this.n); break;
      case 0x50: branch(!this.v); break; case 0x70: branch(this.v); break;
      case 0x90: branch(!this.c); break; case 0xb0: branch(this.c); break;
      case 0xd0: branch(!this.z); break; case 0xf0: branch(this.z); break;
      // Jumps.
      case 0x4c: this.pc = this.read16(pc1); break;
      case 0x6c: this.pc = this.read16bug(this.read16(pc1)); break;
      case 0x20: { const t = this.read16(pc1); const ret = this.pc + 2; this.push(ret >> 8); this.push(ret & 0xff); this.pc = t; break; }
      case 0x60: { const lo = this.pull(); const hi = this.pull(); this.pc = ((hi << 8) | lo) + 1; break; }
      case 0x40: { this.p = this.pull(); const lo = this.pull(); const hi = this.pull(); this.pc = (hi << 8) | lo; break; }
      // Implied.
      case 0xaa: this.x = this.setZN(this.a); this.pc++; break; case 0x8a: this.a = this.setZN(this.x); this.pc++; break;
      case 0xa8: this.y = this.setZN(this.a); this.pc++; break; case 0x98: this.a = this.setZN(this.y); this.pc++; break;
      case 0xba: this.x = this.setZN(this.sp); this.pc++; break; case 0x9a: this.sp = this.x; this.pc++; break;
      case 0xe8: this.x = this.setZN(this.x + 1); this.pc++; break; case 0xca: this.x = this.setZN(this.x - 1); this.pc++; break;
      case 0xc8: this.y = this.setZN(this.y + 1); this.pc++; break; case 0x88: this.y = this.setZN(this.y - 1); this.pc++; break;
      case 0x48: this.push(this.a); this.pc++; break; case 0x68: this.a = this.setZN(this.pull()); this.pc++; break;
      case 0x08: this.push(this.p | 0x10); this.pc++; break; case 0x28: this.p = this.pull(); this.pc++; break;
      case 0x18: this.c = 0; this.pc++; break; case 0x38: this.c = 1; this.pc++; break;
      case 0x58: this.i = 0; this.pc++; break; case 0x78: this.i = 1; this.pc++; break;
      case 0xb8: this.v = 0; this.pc++; break; case 0xd8: this.d = 0; this.pc++; break; case 0xf8: this.d = 1; this.pc++; break;
      case 0xea: this.pc++; break;
      case 0x00: throw new Error(`BRK at $${this.pc.toString(16)}`);
      default: throw new Error(`illegal opcode $${op.toString(16)} at $${this.pc.toString(16)}`);
    }
  }
}
