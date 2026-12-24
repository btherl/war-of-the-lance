#!/usr/bin/env node
// Minimal NMOS 6502 disassembler.
//
// Usage: node tools/dis6502.mjs <file.bin> <loadAddrHex> [startHex] [endHex]
// Undocumented opcodes are shown as .byte.

import fs from 'node:fs';

// [mnemonic, mode] per opcode. Modes:
// imp, acc, imm, zp, zpx, zpy, abs, absx, absy, ind, indx, indy, rel
const OPS = {};
const def = (list, mode) => {
  for (const [op, mn] of list) OPS[op] = [mn, mode];
};
def([[0x00,'BRK'],[0x08,'PHP'],[0x18,'CLC'],[0x28,'PLP'],[0x38,'SEC'],[0x40,'RTI'],[0x48,'PHA'],[0x58,'CLI'],
  [0x60,'RTS'],[0x68,'PLA'],[0x78,'SEI'],[0x88,'DEY'],[0x8a,'TXA'],[0x98,'TYA'],[0x9a,'TXS'],[0xa8,'TAY'],
  [0xaa,'TAX'],[0xb8,'CLV'],[0xba,'TSX'],[0xc8,'INY'],[0xca,'DEX'],[0xd8,'CLD'],[0xe8,'INX'],[0xea,'NOP'],
  [0xf8,'SED']], 'imp');
def([[0x0a,'ASL'],[0x2a,'ROL'],[0x4a,'LSR'],[0x6a,'ROR']], 'acc');
def([[0x10,'BPL'],[0x30,'BMI'],[0x50,'BVC'],[0x70,'BVS'],[0x90,'BCC'],[0xb0,'BCS'],[0xd0,'BNE'],[0xf0,'BEQ']], 'rel');
def([[0x20,'JSR'],[0x4c,'JMP']], 'abs');
def([[0x6c,'JMP']], 'ind');
// Regular ALU groups: ORA AND EOR ADC STA LDA CMP SBC
const alu = ['ORA','AND','EOR','ADC','STA','LDA','CMP','SBC'];
alu.forEach((mn, i) => {
  const b = i << 5;
  OPS[b | 0x01] = [mn, 'indx']; OPS[b | 0x05] = [mn, 'zp']; OPS[b | 0x0d] = [mn, 'abs'];
  OPS[b | 0x11] = [mn, 'indy']; OPS[b | 0x15] = [mn, 'zpx']; OPS[b | 0x19] = [mn, 'absy'];
  OPS[b | 0x1d] = [mn, 'absx'];
  if (mn !== 'STA') OPS[b | 0x09] = [mn, 'imm'];
});
// Read-modify-write: ASL ROL LSR ROR / DEC INC
['ASL','ROL','LSR','ROR'].forEach((mn, i) => {
  const b = i << 5;
  OPS[b | 0x06] = [mn, 'zp']; OPS[b | 0x0e] = [mn, 'abs']; OPS[b | 0x16] = [mn, 'zpx']; OPS[b | 0x1e] = [mn, 'absx'];
});
def([[0xc6,'DEC'],[0xe6,'INC']], 'zp'); def([[0xce,'DEC'],[0xee,'INC']], 'abs');
def([[0xd6,'DEC'],[0xf6,'INC']], 'zpx'); def([[0xde,'DEC'],[0xfe,'INC']], 'absx');
def([[0x24,'BIT']], 'zp'); def([[0x2c,'BIT']], 'abs');
def([[0x84,'STY'],[0x86,'STX'],[0xa4,'LDY'],[0xa6,'LDX'],[0xc4,'CPY'],[0xe4,'CPX']], 'zp');
def([[0x8c,'STY'],[0x8e,'STX'],[0xac,'LDY'],[0xae,'LDX'],[0xcc,'CPY'],[0xec,'CPX']], 'abs');
def([[0xa0,'LDY'],[0xa2,'LDX'],[0xc0,'CPY'],[0xe0,'CPX']], 'imm');
def([[0x94,'STY'],[0xb4,'LDY']], 'zpx'); def([[0x96,'STX'],[0xb6,'LDX']], 'zpy');
def([[0xbc,'LDY']], 'absx'); def([[0xbe,'LDX']], 'absy');

const LEN = { imp: 1, acc: 1, imm: 2, zp: 2, zpx: 2, zpy: 2, abs: 3, absx: 3, absy: 3, ind: 3, indx: 2, indy: 2, rel: 2 };
const h2 = (n) => n.toString(16).toUpperCase().padStart(2, '0');
const h4 = (n) => n.toString(16).toUpperCase().padStart(4, '0');

export function disassembleOne(mem, base, addr) {
  const i = addr - base;
  const op = mem[i];
  const entry = OPS[op];
  if (!entry || i + LEN[entry[1]] > mem.length) {
    return { addr, len: 1, bytes: [op], text: `.byte $${h2(op)}` };
  }
  const [mn, mode] = entry;
  const len = LEN[mode];
  const b1 = mem[i + 1];
  const w = mem[i + 1] | (mem[i + 2] << 8);
  let operand = '';
  let target;
  switch (mode) {
    case 'acc': operand = 'A'; break;
    case 'imm': operand = `#$${h2(b1)}`; break;
    case 'zp': operand = `$${h2(b1)}`; break;
    case 'zpx': operand = `$${h2(b1)},X`; break;
    case 'zpy': operand = `$${h2(b1)},Y`; break;
    case 'abs': operand = `$${h4(w)}`; target = w; break;
    case 'absx': operand = `$${h4(w)},X`; break;
    case 'absy': operand = `$${h4(w)},Y`; break;
    case 'ind': operand = `($${h4(w)})`; break;
    case 'indx': operand = `($${h2(b1)},X)`; break;
    case 'indy': operand = `($${h2(b1)}),Y`; break;
    case 'rel': target = (addr + 2 + ((b1 << 24) >> 24)) & 0xffff; operand = `$${h4(target)}`; break;
  }
  return { addr, len, bytes: [...mem.subarray(i, i + len)], text: `${mn} ${operand}`.trim(), mn, mode, target };
}

export function disassemble(mem, base, start = base, end = base + mem.length) {
  const out = [];
  for (let a = start; a < end; ) {
    const ins = disassembleOne(mem, base, a);
    out.push(ins);
    a += ins.len;
  }
  return out;
}

if (process.argv[1]?.endsWith('dis6502.mjs')) {
  const [file, loadHex, startHex, endHex] = process.argv.slice(2);
  const mem = fs.readFileSync(file);
  const base = parseInt(loadHex, 16);
  const start = startHex ? parseInt(startHex, 16) : base;
  const end = endHex ? parseInt(endHex, 16) : base + mem.length;
  for (const ins of disassemble(mem, base, start, end)) {
    const bytes = ins.bytes.map(h2).join(' ').padEnd(9);
    console.log(`${h4(ins.addr)}  ${bytes}  ${ins.text}`);
  }
}
