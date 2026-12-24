#!/usr/bin/env node
// Decompiler for War of the Lance's compiled Applesoft BASIC modules.
//
// Usage: node tools/decompile.mjs <module.bin> [--base 4000] [--names names.json] [--asm] [--no-inline]
//
// See docs/decompiler.md for how the compiler's output is structured. In brief:
//   - Arithmetic runs through the Applesoft ROM floating-point accumulator (FAC):
//     "LDA #lo / LDY #hi / JSR rom" applies a ROM routine to the 5-byte float at hi:lo.
//     Most such sequences are factored into 7-byte "thunks" (LDA, LDY, JMP rom) that the
//     main code JSRs to; they are inlined here.
//   - Statements are recognised from calls into the ROM, the runtime library L
//     ($A700-$AFFF) and DRAW.F ($0D80-$1FFF).
//   - GOSUB = JSR, RETURN = RTS, GOTO = JMP, IF = LDA $9D / BEQ|BNE.

import fs from 'node:fs';
import { disassembleOne } from './dis6502.mjs';

const h2 = (n) => n.toString(16).toUpperCase().padStart(2, '0');
const h4 = (n) => n.toString(16).toUpperCase().padStart(4, '0');

// ---------------------------------------------------------------------------
// Applesoft 5-byte float.
export function decodeFloat(b) {
  const e = b[0];
  if (e === 0) return 0;
  const sign = b[1] & 0x80 ? -1 : 1;
  const mant = ((b[1] | 0x80) * 2 ** 24 + b[2] * 2 ** 16 + b[3] * 2 ** 8 + b[4]) / 2 ** 32;
  return sign * mant * 2 ** (e - 128);
}

function formatNumber(n) {
  if (Number.isInteger(n)) return String(n);
  return String(Number(n.toPrecision(9)));
}

// ---------------------------------------------------------------------------
// Expression trees.
const PREC = { OR: 1, AND: 2, '=': 3, '<>': 3, '<': 3, '>': 3, '<=': 3, '>=': 3, '+': 4, '-': 4, '*': 5, '/': 5, '^': 6 };

const lit = (v) => ({ k: 'num', v });
const str = (v) => ({ k: 'str', v });
const ref = (addr, name, isString = false) => ({ k: 'var', addr, name, isString });
const bin = (op, a, b) => ({ k: 'bin', op, a, b });
const fn = (name, ...args) => ({ k: 'fn', name, args });
const unknown = (what) => ({ k: 'unk', what });

function show(e, parentPrec = 0, rightSide = false) {
  switch (e.k) {
    case 'num': return e.v < 0 ? `(${formatNumber(e.v)})` : formatNumber(e.v);
    case 'str': return JSON.stringify(e.v);
    case 'var': return e.name;
    case 'unk': return `<${e.what}>`;
    case 'fn': return `${e.name}(${e.args.map((a) => show(a)).join(', ')})`;
    case 'neg': return `-${show(e.a, 7)}`;
    case 'not': return `NOT ${show(e.a, 7)}`;
    case 'bin': {
      const p = PREC[e.op];
      const s = `${show(e.a, p)} ${e.op} ${show(e.b, p, true)}`;
      return p < parentPrec || (p === parentPrec && rightSide) ? `(${s})` : s;
    }
  }
  return '?';
}

// Calls f on every variable reference in e.
function eachVar(e, f) {
  if (!e) return;
  if (e.k === 'var') f(e);
  else if (e.k === 'bin') { eachVar(e.a, f); eachVar(e.b, f); }
  else if (e.k === 'fn') e.args.forEach((a) => eachVar(a, f));
  else if (e.k === 'neg' || e.k === 'not') eachVar(e.a, f);
}

function substitute(e, addr, repl) {
  if (!e) return e;
  if (e.k === 'var') return e.addr === addr && !e.isString ? repl : e;
  if (e.k === 'bin') return { ...e, a: substitute(e.a, addr, repl), b: substitute(e.b, addr, repl) };
  if (e.k === 'fn') return { ...e, args: e.args.map((a) => substitute(a, addr, repl)) };
  if (e.k === 'neg' || e.k === 'not') return { ...e, a: substitute(e.a, addr, repl) };
  return e;
}

// ---------------------------------------------------------------------------
// Known routines.

// ROM routines that combine memory operand M with FAC: FAC = M op FAC.
const ROM_BINOP = { 0xe7be: '+', 0xe7a7: '-', 0xe97f: '*', 0xea66: '/' };
// Runtime comparisons via FCOMP: FAC = (M op FAC) ? 1 : 0.
const RT_COMPARE = { 0xa7b1: '>', 0xa7b9: '>=', 0xa7c1: '=', 0xa7c9: '<=', 0xa7d1: '<', 0xa7d9: '<>' };
// String comparisons: FAC = (M$ op S$).
const RT_STRCOMPARE = { 0xae5b: '>', 0xae61: '>=', 0xae67: '=', 0xae6d: '<=', 0xae73: '<', 0xae79: '<>' };
const RT_LOGIC = { 0xa792: 'OR', 0xa7a3: 'AND' };
// Functions of FAC.
const FAC_FN = {
  0xebaf: 'ABS', 0xec23: 'INT', 0xefae: 'RND', 0xeb90: 'SGN', 0xee8d: 'SQR', 0xaa7a: 'PEEK', 0x000a: 'USR',
  0xdfcd: 'PDL',
};
// Statements that take FAC.
const FAC_STMT = { 0xa95a: 'HTAB', 0xa960: 'VTAB', 0xa93b: 'PRINT SPC', 0xa94a: 'PRINT TAB', 0xed2e: 'PRINT', 0xa924: 'CALL' };
// Statements with no operand.
const PLAIN_STMT = { 0xf273: 'NORMAL', 0xf277: 'INVERSE', 0xfc58: 'HOME', 0xdafb: 'PRINT', 0xa92a: 'PRINT ,' };

// ---------------------------------------------------------------------------
export function decompile(mem, base, opts = {}) {
  const end = base + mem.length;
  const inModule = (a) => a >= base && a < end;
  const byte = (a) => mem[a - base];
  const names = opts.names ?? {};

  // --- thunks: [LDA|LDX #lo] [LDY #hi] [JMP target outside the module]
  const thunkCache = new Map();
  function thunkAt(a) {
    if (thunkCache.has(a)) return thunkCache.get(a);
    let t = null;
    if (inModule(a) && inModule(a + 6)) {
      const op0 = byte(a);
      if ((op0 === 0xa9 || op0 === 0xa2) && byte(a + 2) === 0xa0 && byte(a + 4) === 0x4c) {
        const operand = byte(a + 1) | (byte(a + 3) << 8);
        const target = byte(a + 5) | (byte(a + 6) << 8);
        if (!inModule(target)) t = { reg: op0 === 0xa9 ? 'A' : 'X', operand, target };
      }
    }
    thunkCache.set(a, t);
    return t;
  }

  // The data area (strings and float constants) runs from the header to the first thunk,
  // and the thunk table runs up to the main code.
  let firstThunk = end;
  for (let a = base; a < end - 21; a++) {
    if (thunkAt(a) && thunkAt(a + 7) && thunkAt(a + 14)) { firstThunk = a; break; }
  }
  let codeStart = firstThunk;
  while (thunkAt(codeStart)) codeStart += 7;

  const isConstant = (a) => inModule(a) && a < firstThunk;
  const nameOf = (a, isString) => {
    const n = names[h4(a)];
    if (n) return isString && !n.endsWith('$') ? `${n}$` : n;
    return `V${h4(a)}${isString ? '$' : ''}`;
  };
  const operandExpr = (a) => (isConstant(a) ? lit(decodeFloat(mem.subarray(a - base, a - base + 5))) : ref(a, nameOf(a, false)));
  function stringAt(a) {
    let s = '';
    for (let p = a; inModule(p) && byte(p) !== 0 && s.length < 200; p++) s += String.fromCharCode(byte(p) & 0x7f);
    return s;
  }
  const stringOperand = (a) => (isConstant(a) ? str(stringAt(a)) : ref(a, nameOf(a, true), true));

  // --- code discovery by recursive traversal, then a sweep for unreached code
  const code = new Map();
  const labels = new Map();
  const tables = new Map();
  const onErrs = new Map(); // JSR $ABD6 → its ONERR GOTO target
  const addLabel = (a, kind) => {
    if (!labels.has(a)) labels.set(a, new Set());
    labels.get(a).add(kind);
  };
  const work = [];
  const visit = (a, kind) => {
    if (!inModule(a)) return;
    if (kind) addLabel(a, kind);
    if (!code.has(a)) work.push(a);
  };
  function trace() {
    while (work.length) {
      let a = work.pop();
      while (inModule(a) && !code.has(a)) {
        const ins = disassembleOne(mem, base, a);
        code.set(a, ins);
        const next = a + ins.len;
        if (ins.mn === undefined || ins.mn === 'BRK' || ins.mn === 'RTS' || ins.mn === 'RTI') break;
        if (ins.mn === 'JMP') {
          if (ins.mode === 'abs' && inModule(ins.target) && !thunkAt(ins.target)) visit(ins.target, 'goto');
          break;
        }
        if (ins.mode === 'rel') visit(ins.target, 'branch');
        if (ins.mn === 'JSR' && ins.target === 0xabd6) {
          // ONERR GOTO: the next word is where an error goes; the code carries on after it.
          const target = byte(next) | (byte(next + 1) << 8);
          onErrs.set(a, target);
          if (inModule(target) && !thunkAt(target)) visit(target, 'onerr');
          a = next + 2;
          continue;
        }
        if (ins.mn === 'JSR' && (ins.target === 0xab62 || ins.target === 0xab68)) {
          // ON expr GOSUB/GOTO with an inline table:
          //   word  resume address - 1
          //   byte  (unused)
          //   byte  2 * (number of targets + 1)
          //   words targets (the first overlaps the unused/count bytes' successor)
          const resume = (byte(next) | (byte(next + 1) << 8)) + 1;
          const count = (byte(next + 2) >> 1) - 1;
          const targets = [];
          for (let i = 1; i <= count; i++) {
            const p = next + 1 + 2 * i;
            targets.push(byte(p) | (byte(p + 1) << 8));
          }
          const kind = ins.target === 0xab62 ? 'GOSUB' : 'GOTO';
          tables.set(a, { kind, targets, resume });
          for (const t of targets) visit(t, kind === 'GOSUB' ? 'gosub' : 'goto');
          visit(resume, 'branch');
          break;
        }
        if (ins.mn === 'JSR' && inModule(ins.target) && !thunkAt(ins.target)) visit(ins.target, 'gosub');
        a = next;
      }
    }
  }
  for (const entry of opts.entries ?? [base]) visit(entry, 'entry');
  trace();
  // Sweep: anything after the thunk table not yet reached is treated as dead code.
  // Tables' inline data are skipped by marking those bytes as covered.
  const covered = new Uint8Array(mem.length);
  const markCovered = () => {
    for (const [a, ins] of code) for (let i = 0; i < ins.len; i++) covered[a - base + i] = 1;
    for (const [a, t] of tables) for (let p = a + 3; p < t.resume; p++) covered[p - base] = 1;
    for (const a of onErrs.keys()) { covered[a + 3 - base] = 1; covered[a + 4 - base] = 1; }
  };
  markCovered();
  for (let a = codeStart; a < end; a++) {
    if (covered[a - base]) continue;
    // Skip zero padding at the end of the module.
    if (byte(a) === 0) continue;
    visit(a, 'unreached');
    trace();
    markCovered();
  }

  // --- statement generation
  const sorted = [...code.keys()].sort((x, y) => x - y);
  const stmts = [];
  let fac = unknown('FAC');
  let arg = unknown('ARG');
  let pokeAddr = null;
  let sReg = unknown('S$');
  let regA = null, regX = null, regY = null;
  let ifCond = null;
  let stepAddr = null;
  let elem = unknown('elem');
  let inputMode = false;
  const ptrs = new Map();
  const arrName = (a, suffix) => {
    const n = names[h4(a)];
    return n ? (n.endsWith(suffix) ? n : n + suffix) : `A${h4(a)}${suffix}`;
  };
  const emit = (addr, s) => stmts.push({ addr, ...s });

  function applyCall(addr, target, A, X, Y) {
    const AY = A !== null && Y !== null ? A | (Y << 8) : null;
    const XY = X !== null && Y !== null ? X | (Y << 8) : null;
    if (target === 0xeaf9) { fac = operandExpr(AY); return; }
    if (target === 0xe9e3) { arg = operandExpr(AY); return; }
    if (target === 0xeb2b) { emit(addr, { t: 'let', target: XY, name: nameOf(XY, false), e: fac }); return; }
    if (ROM_BINOP[target]) { fac = bin(ROM_BINOP[target], operandExpr(AY), fac); return; }
    if (RT_COMPARE[target]) { fac = bin(RT_COMPARE[target], operandExpr(AY), fac); return; }
    if (RT_LOGIC[target]) { fac = bin(RT_LOGIC[target], operandExpr(AY), fac); return; }
    if (RT_STRCOMPARE[target]) { fac = bin(RT_STRCOMPARE[target], stringOperand(AY), sReg); return; }
    if (target === 0xa7e1) { fac = { k: 'not', a: fac }; return; }
    if (target === 0xeed0) { fac = { k: 'neg', a: fac }; return; }
    if (FAC_FN[target]) { fac = fn(FAC_FN[target], fac); return; }
    if (target === 0xa810) { pokeAddr = fac; return; }
    if (target === 0xa81a) { emit(addr, { t: 'poke', a: pokeAddr ?? unknown('addr'), e: fac }); return; }
    if (FAC_STMT[target]) { emit(addr, { t: 'raw', text: FAC_STMT[target], e: fac }); return; }
    if (target === 0xafc6) { emit(addr, { t: 'raw', text: 'PRINT', e: sReg, suffix: ';' }); return; }
    if (PLAIN_STMT[target]) { emit(addr, { t: 'raw', text: PLAIN_STMT[target] }); return; }
    // Strings. S$ is the runtime's current string ($06/$07).
    if (target === 0xada3) { sReg = stringOperand(AY); return; }
    if (target === 0xada8) { sReg = bin('+', sReg, stringOperand(AY)); return; }
    if (target === 0xae31 || target === 0xae2e) { emit(addr, { t: 'slet', name: nameOf(XY ?? AY, true), e: sReg }); return; }
    if (target === 0xadf6) { fac = fn('LEN', sReg); return; }
    if (target === 0xae01) { fac = fn('ASC', sReg); return; }
    if (target === 0xae12) { sReg = fn('CHR$', fac); return; }
    if (target === 0xae08) { sReg = fn('STR$', fac); return; }
    if (target === 0xae20) { fac = fn('VAL', sReg); return; }
    if (target === 0xae92) { sReg = fn('LEFT$', stringOperand(AY), fac); return; }
    if (target === 0xaea5) { sReg = fn('RIGHT$', stringOperand(AY), fac); return; }
    if (target === 0xaed3) { sReg = fn('MID$', stringOperand(AY), arg, fac); return; }
    if (target === 0xaeb6) { sReg = fn('MID$', stringOperand(AY), fac); return; }
    // FOR frame: variable at V, limit at V+5, step at V+10, loop address after that.
    if (target === 0xa915) { stepAddr = AY; return; }
    if (target === 0xa835 || target === 0xa87e) { emit(addr, { t: 'for', stepAddr }); stepAddr = null; return; }
    if (target === 0xa8d0 || target === 0xa891) { emit(addr, { t: 'raw', text: `NEXT ${AY !== null ? nameOf(AY) : ''}`.trim() }); return; }
    // DATA/READ. A data descriptor holds [start, current] pointers into the module's DATA text.
    if (target === 0xaa5d) return;                                           // begin READ
    if (target === 0xaa84) { inputMode = false; return; }                    // end READ/INPUT
    if (target === 0xa966 || target === 0xa974) { inputMode = true; return; } // INPUT: reads parse the input line
    if (target === 0xa9b6) { emit(addr, { t: 'raw', text: 'RESTORE' }); return; }
    if (target === 0xa7e7) { emit(addr, { t: 'raw', text: 'CLEAR' }); return; }
    const readKw = () => (inputMode ? 'INPUT' : 'READ');
    if (target === 0xa9e3) { emit(addr, { t: 'raw', text: `${readKw()} ${nameOf(AY, false)}` }); return; }
    if (target === 0xaeff) { emit(addr, { t: 'raw', text: `${readKw()} ${nameOf(AY, true)}` }); return; }
    if (target === 0xa9e0 || target === 0xaefc) {
      emit(addr, { t: 'raw', text: readKw(), e: ptrs.get(AY) ?? ref(AY, `*${nameOf(AY, false)}`) });
      return;
    }
    // Arrays. Element addresses are computed into $50/$51 ("elem"), optionally saved in a
    // pointer variable (A731), and then loaded or stored through it.
    if (target === 0xa76c || target === 0xa750) { elem = fn(arrName(AY, target === 0xa750 ? '%' : ''), fac); return; }
    if (target === 0xaf68) { elem = fn(arrName(AY, '$'), fac); return; }
    if (target === 0xa731) { ptrs.set(AY, elem); return; }
    if (target === 0xabb8) { fac = fn(arrName(AY, ''), fac); return; }
    if (target === 0xabc4) { fac = fn(arrName(AY, '%'), fac); return; }
    if (target === 0xaef0) { sReg = fn(arrName(AY, '$'), fac); return; }
    if (target === 0xa71e) { fac = ptrs.get(AY) ?? unknown(`*${h4(AY)}`); return; }
    if (target === 0xa741 || target === 0xa724) {
      emit(addr, { t: 'elet', target: ptrs.get(XY) ?? unknown(`*${h4(XY)}`), e: fac });
      return;
    }
    if (target === 0xae2e) { emit(addr, { t: 'elet', target: ptrs.get(XY ?? AY) ?? unknown('*str'), e: sReg }); return; }
    if (target >= 0x0d80 && target < 0x2000) { emit(addr, { t: 'raw', text: `CALL ${target}` }); return; }
    if (target < 0xa700 && !inModule(target) && target > 0xff) { emit(addr, { t: 'raw', text: `CALL ${target}` }); return; }
    if (target === 0xac66) return; // first half of ONERR GOTO, see 0xabd6
    if (target === 0xdb02) { emit(addr, { t: 'raw', text: 'REM runtime init' }); return; }
    if (target === 0xe003) return; // trailer before the final BRK
    if (target === 0xafd5) { emit(addr, { t: 'raw', text: 'REM runtime: save context' }); return; }
    const r = (v) => (v === null ? '?' : '$' + h2(v));
    emit(addr, { t: 'raw', text: `REM call $${h4(target)} A=${r(A)} X=${r(X)} Y=${r(Y)} FAC=${show(fac)}` });
  }

  const thunkCall = (a, th) =>
    applyCall(a, th.target, th.reg === 'A' ? th.operand & 0xff : regA, th.reg === 'X' ? th.operand & 0xff : regX, th.operand >> 8);

  let prev = -1;
  for (const a of sorted) {
    const ins = code.get(a);
    if (labels.has(a) || a !== prev) {
      if (labels.has(a)) stmts.push({ addr: a, t: 'label', kinds: [...labels.get(a)] });
      fac = unknown('FAC'); arg = unknown('ARG'); regA = regX = regY = null;
    }
    prev = a + ins.len;
    if (ins.consumed) continue;
    if (opts.asm) emit(a, { t: 'raw', text: `' ${ins.text}` });
    const t = ins.target;
    switch (ins.mn) {
      case 'LDA':
        if (ins.mode === 'imm') regA = ins.bytes[1];
        else if (ins.mode === 'zp' && ins.bytes[1] === 0x9d) { ifCond = fac; regA = null; }
        else { regA = null; emit(a, { t: 'raw', text: `REM asm: ${ins.text}` }); }
        break;
      case 'LDX': if (ins.mode === 'imm') regX = ins.bytes[1]; else { regX = null; emit(a, { t: 'raw', text: `REM asm: ${ins.text}` }); } break;
      case 'LDY': if (ins.mode === 'imm') regY = ins.bytes[1]; else { regY = null; emit(a, { t: 'raw', text: `REM asm: ${ins.text}` }); } break;
      case 'BEQ': case 'BNE': {
        // IF: LDA $9D / BEQ|BNE over / JMP dest.
        const cond = ifCond ?? unknown('cond');
        const jmp = code.get(a + 2);
        if (jmp && jmp.mn === 'JMP' && jmp.mode === 'abs' && t === a + 5) {
          emit(a, { t: 'if', cond, negate: ins.mn === 'BNE', dest: jmp.target });
          jmp.consumed = true;
        } else {
          emit(a, { t: 'if', cond, negate: ins.mn === 'BEQ', dest: t, raw: true });
        }
        ifCond = null;
        break;
      }
      case 'JSR': {
        const th = thunkAt(t);
        if (th) thunkCall(a, th);
        else if (onErrs.has(a)) emit(a, { t: 'raw', text: `ONERR GOTO L${h4(onErrs.get(a))}` });
        else if (tables.has(a)) {
          const tb = tables.get(a);
          emit(a, { t: 'on', e: fac, kind: tb.kind, targets: tb.targets });
        } else if (inModule(t)) { emit(a, { t: 'gosub', dest: t }); fac = unknown('FAC'); }
        else applyCall(a, t, regA, regX, regY);
        break;
      }
      case 'JMP': {
        if (ins.mode === 'abs' && inModule(t)) {
          const th = thunkAt(t);
          if (th) { thunkCall(a, th); emit(a, { t: 'raw', text: 'RETURN' }); }
          else emit(a, { t: 'goto', dest: t });
        } else if (ins.mode === 'abs') {
          applyCall(a, t, regA, regX, regY);
          emit(a, { t: 'raw', text: 'RETURN' });
        } else emit(a, { t: 'raw', text: `REM asm: ${ins.text}` });
        break;
      }
      case 'RTS': emit(a, { t: 'raw', text: 'RETURN' }); break;
      case 'CLC': case 'SEC': break; // selects float/integer target for READ
      case 'BRK': emit(a, { t: 'raw', text: 'REM end of compiled program' }); break;
      default: emit(a, { t: 'raw', text: `REM asm: ${ins.text}` });
    }
  }

  if (opts.inline !== false) inlineTemps(stmts);
  foldFor(stmts, nameOf);
  return { stmts, firstThunk, codeStart, codeSize: code.size, render: () => render(stmts) };
}

// FOR: the preceding statements assign V (start), V+5 (limit) and optionally V+10 (step).
function foldFor(stmts, nameOf) {
  for (let i = 0; i < stmts.length; i++) {
    const s = stmts[i];
    if (s.t !== 'for') continue;
    let step = null;
    let j = i - 1;
    let stepAddr = s.stepAddr;
    if (stepAddr === null && stmts[j]?.t === 'let') { stepAddr = stmts[j].target; step = stmts[j].e; j--; }
    const v = stepAddr - 10;
    const limit = stmts[j]?.t === 'let' && stmts[j].target === v + 5 ? stmts[j--] : null;
    const start = stmts[j]?.t === 'let' && stmts[j].target === v ? stmts[j--] : null;
    if (!limit || !start) { s.t = 'raw'; s.text = `FOR ?  REM unrecognised frame, step at $${h4(stepAddr ?? 0)}`; continue; }
    const removeFrom = j + 1;
    stmts.splice(removeFrom, i - removeFrom, );
    i = removeFrom;
    Object.assign(stmts[i], { t: 'forfull', name: nameOf(v, false), start: start.e, limit: limit.e, step });
  }
}

// Temporaries. A variable is a compiler temporary when it is never live across a label:
// every read of it is preceded by a write to it in the same block. Temporaries can nest
// (one is computed while another waits), so "T = e" is folded into the next statement that
// references T when:
//   - that statement reads T exactly once,
//   - everything in between is an assignment to another temporary that doesn't change a
//     variable used in e (so evaluation order and side effects are unchanged), and
//   - T is not read again afterwards in the block before being rewritten.
function inlineTemps(stmts) {
  const exprsOf = (s) => [s.e, s.a, s.cond, s.start, s.limit, s.step].filter(Boolean);
  const readsIn = (s, addr) => {
    let n = 0;
    exprsOf(s).forEach((e) => eachVar(e, (v) => { if (v.addr === addr && !v.isString) n++; }));
    return n;
  };
  const varsIn = (e) => {
    const out = new Set();
    eachVar(e, (v) => { if (!v.isString) out.add(v.addr); });
    return out;
  };
  const isTemp = new Map();
  let written = new Set();
  for (const s of stmts) {
    if (s.t === 'label') { written = new Set(); continue; }
    for (const e of exprsOf(s)) for (const a of varsIn(e)) if (!written.has(a)) isTemp.set(a, false);
    if (s.t === 'let') {
      if (!isTemp.has(s.target)) isTemp.set(s.target, true);
      written.add(s.target);
    }
  }
  const tempLet = (s) => s.t === 'let' && isTemp.get(s.target);

  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < stmts.length; i++) {
      const s = stmts[i];
      if (!tempLet(s)) continue;
      const deps = varsIn(s.e);
      // Find the next statement that references T.
      let r = i + 1;
      let ok = true;
      while (r < stmts.length) {
        const n = stmts[r];
        if (n.t === 'label') { ok = false; break; }
        if (readsIn(n, s.target) > 0 || (n.t === 'let' && n.target === s.target)) break;
        if (!tempLet(n) || deps.has(n.target)) { ok = false; break; }
        r++;
      }
      if (!ok || r >= stmts.length || readsIn(stmts[r], s.target) !== 1) continue;
      // T must be dead after statement r (unless r itself rewrites it).
      if (!(stmts[r].t === 'let' && stmts[r].target === s.target)) {
        let live = false;
        for (let q = r + 1; q < stmts.length && stmts[q].t !== 'label'; q++) {
          if (readsIn(stmts[q], s.target) > 0) { live = true; break; }
          if (stmts[q].t === 'let' && stmts[q].target === s.target) break;
        }
        if (live) continue;
      }
      const n = stmts[r];
      for (const key of ['e', 'a', 'cond', 'start', 'limit', 'step']) if (n[key]) n[key] = substitute(n[key], s.target, s.e);
      stmts.splice(i, 1);
      changed = true;
      i--;
    }
  }
}

const label = (a) => `L${h4(a)}`;
function render(stmts) {
  const out = [];
  for (const s of stmts) {
    const pre = `  ${h4(s.addr)}  `;
    switch (s.t) {
      case 'label': out.push(`\n${label(s.addr)}:  ' ${s.kinds.join(', ')}`); break;
      case 'let': out.push(pre + `${s.name} = ${show(s.e)}`); break;
      case 'slet': out.push(pre + `${s.name} = ${show(s.e)}`); break;
      case 'elet': out.push(pre + `${show(s.target)} = ${show(s.e)}`); break;
      case 'poke': out.push(pre + `POKE ${show(s.a)}, ${show(s.e)}`); break;
      case 'if': out.push(pre + `IF ${s.negate ? `NOT (${show(s.cond)})` : show(s.cond)} THEN GOTO ${label(s.dest)}${s.raw ? "  ' raw branch" : ''}`); break;
      case 'gosub': out.push(pre + `GOSUB ${label(s.dest)}`); break;
      case 'goto': out.push(pre + `GOTO ${label(s.dest)}`); break;
      case 'on': out.push(pre + `ON ${show(s.e)} ${s.kind} ${s.targets.map(label).join(', ')}`); break;
      case 'forfull': out.push(pre + `FOR ${s.name} = ${show(s.start)} TO ${show(s.limit)}${s.step ? ` STEP ${show(s.step)}` : ''}`); break;
      case 'raw': out.push(pre + s.text + (s.e ? ` ${show(s.e)}` : '') + (s.suffix ?? '')); break;
      default: out.push(pre + `?? ${s.t}`);
    }
  }
  return out.join('\n');
}

// ---------------------------------------------------------------------------
if (process.argv[1]?.endsWith('decompile.mjs')) {
  const args = process.argv.slice(2);
  const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
  const base = parseInt(opt('--base') ?? '4000', 16);
  const names = opt('--names') ? JSON.parse(fs.readFileSync(opt('--names'), 'utf8')) : {};
  const mem = fs.readFileSync(args[0]);
  const r = decompile(mem, base, { names, asm: args.includes('--asm'), inline: !args.includes('--no-inline'), entries: [base, base + 3] });
  console.log(r.render());
}
