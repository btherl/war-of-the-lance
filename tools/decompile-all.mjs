#!/usr/bin/env node
// Decompiles every compiled module from the extracted disks into local/dec/<module>.bas.
// Variable names come from analysis/names/<module>.json when present. Also writes
// local/dec/raw/<module>.bas without inlining the compiler's temporaries: each statement
// there is one chain of float operations, and every temporary is a rounding point, which
// matters for porting arithmetic bit for bit.
//
// Usage: node tools/decompile-all.mjs   (after extracting the disks with rdos.mjs)

import fs from 'node:fs';
import path from 'node:path';
import { decompile } from './decompile.mjs';

// Compiled modules and their load addresses. G, U and W are plain Applesoft;
// L is the runtime library; N and O are graphics overlays.
const MODULES = {
  A: ['disk2', 0x4000], B: ['disk3', 0x4000], C: ['disk3', 0x4000], D: ['disk3', 0x4000],
  E: ['disk2', 0x4000], F: ['disk3', 0x4000], H: ['disk3', 0x4000], I: ['disk2', 0x4000],
  J: ['disk3', 0x4000], K: ['disk2', 0x4000], P: ['disk1', 0x4a9c], Q: ['disk1', 0x4000],
  S: ['disk2', 0x4000], Y: ['disk1', 0x4000], Z: ['disk1', 0x4000],
};

const h4 = (n) => n.toString(16).toUpperCase().padStart(4, '0');

// Every module's start-up code sets up the same pointers into the game state:
//   MG = 53248, UN = MG + 2890, TU = UN + 33, K = 255, U1 = MG + K, U2 = U1 + K, ... SL,
//   plus constants such as UD = 59320 and the country-map tables.
// Recognise them so the base names don't have to be assigned by hand in every module.
export function autoNames(stmts) {
  const names = {};
  const lets = stmts.filter((s) => s.t === 'let');
  const isNum = (e, v) => e.k === 'num' && e.v === v;
  const isSum = (e, a, b) => e.k === 'bin' && e.op === '+' && e.a.k === 'var' && e.a.addr === a && (typeof b === 'number' ? isNum(e.b, b) : e.b.k === 'var' && e.b.addr === b);
  const find = (pred) => lets.find(pred)?.target;
  const set = (addr, name) => { if (addr !== undefined) names[h4(addr)] = name; };

  const mg = find((s) => isNum(s.e, 53248));
  set(mg, 'MG');
  const un = mg !== undefined ? find((s) => isSum(s.e, mg, 2890)) : undefined;
  set(un, 'UN');
  const tu = un !== undefined ? find((s) => isSum(s.e, un, 33)) : undefined;
  set(tu, 'TU');
  // Unit array chain.
  let prev = mg;
  for (let k = 1; k <= 10 && prev !== undefined; k++) {
    const s = lets.find((x) => x.e.k === 'bin' && x.e.op === '+' && x.e.a.k === 'var' && x.e.a.addr === prev && x.e.b.k === 'var');
    if (!s) break;
    set(s.target, k === 10 ? 'SL' : `U${k}`);
    prev = s.target;
  }
  set(find((s) => isNum(s.e, 59320)), 'UD');
  set(find((s) => isNum(s.e, 57915)), 'CRLE');
  set(find((s) => isNum(s.e, 58415)), 'CIDX');
  set(find((s) => isNum(s.e, 64280)), 'RX');
  if (tu !== undefined) {
    set(find((s) => isSum(s.e, tu, 672)), 'DT');
    set(find((s) => isSum(s.e, tu, 298)), 'T298');
  }
  Object.assign(names, unitFieldNames(stmts, names));
  return names;
}

// Unit fields are unpacked with the same arithmetic in every module (see module D,
// L540E-L5593), e.g. utype = INT(W / 3) where W = USR(U6 + i). Name the variables that
// receive each field. A variable is only named when every assignment to it produces the
// same field; general-purpose variables that are reused for other values stay unnamed.
function unitFieldNames(stmts, base) {
  const byName = Object.fromEntries(Object.entries(base).map(([a, n]) => [n, parseInt(a, 16)]));
  const arrayOf = new Map(); // variable addr -> unit array name its value came from
  const out = {};
  const conflicts = new Set();
  const matched = new Map(); // addr -> number of assignments that matched a field
  const name = (addr, n) => {
    const key = h4(addr);
    if (base[key]) return;
    matched.set(addr, (matched.get(addr) ?? 0) + 1);
    if (out[key] && out[key] !== n) conflicts.add(key);
    else out[key] = n;
  };
  const totalLets = new Map();
  for (const s of stmts) if (s.t === 'let') totalLets.set(s.target, (totalLets.get(s.target) ?? 0) + 1);
  // (Only the arrays the module defines: a missing one must not match "undefined".)
  const arrays = Object.fromEntries(['MG', 'U1', 'U2', 'U3', 'U4', 'U5', 'U6', 'U7', 'U8', 'U9']
    .filter((n) => byName[n] !== undefined).map((n) => [byName[n], n]));
  const varAddr = (e) => (e.k === 'var' ? e.addr : undefined);
  // USR(Uk + x) or USR(x + Uk)
  const usrArray = (e) => {
    if (e.k !== 'fn' || e.name !== 'USR' || e.args[0].k !== 'bin' || e.args[0].op !== '+') return undefined;
    const { a, b } = e.args[0];
    return arrays[varAddr(a)] ?? arrays[varAddr(b)];
  };
  // INT(W / d) -> [W, d]
  const intDiv = (e) =>
    e.k === 'fn' && e.name === 'INT' && e.args[0].k === 'bin' && e.args[0].op === '/' && e.args[0].b.k === 'num'
      ? [e.args[0].a, e.args[0].b.v] : undefined;
  const FIELDS = {
    U1: { 128: 'troopsHi', 15: 'quality' }, U2: { 128: 'onPatrol', 64: 'moved' }, U3: { 128: 'carrying', 32: 'patrol' },
    U5: { 10: 'fatigue' }, U6: { 3: 'utype' },
  };
  const REMAINDER = { U1: { 15: 'item' }, U2: { 64: 'op' }, U3: { 32: 'nation' }, U5: { 10: 'ordinal' }, U6: { 3: 'owner' }, U4: { 32: 'race' } };
  const DIRECT = { U7: 'uslot', U8: 'targetX', U9: 'targetY' };
  const quotient = new Map(); // var addr -> [source array, divisor]
  for (const s of stmts) {
    if (s.t !== 'let') continue;
    const e = s.e;
    const arr = usrArray(e);
    if (arr) {
      arrayOf.set(s.target, arr);
      if (DIRECT[arr]) name(s.target, DIRECT[arr]);
      continue;
    }
    const d = intDiv(e);
    if (d) {
      const src = arrayOf.get(varAddr(d[0]));
      if (src && FIELDS[src]?.[d[1]]) { name(s.target, FIELDS[src][d[1]]); quotient.set(s.target, [src, d[1]]); }
      continue;
    }
    // W - Q * d  (remainder); the result may itself be unpacked further (e.g. U1 low 7 bits).
    if (e.k === 'bin' && e.op === '-' && e.b.k === 'bin' && e.b.op === '*') {
      const src = arrayOf.get(varAddr(e.a));
      const q = [e.b.a, e.b.b].map(varAddr).find((a) => quotient.has(a));
      const divisor = [e.b.a, e.b.b].find((x) => x.k === 'num')?.v;
      if (src && q !== undefined && divisor) {
        if (REMAINDER[src]?.[divisor]) name(s.target, REMAINDER[src][divisor]);
        arrayOf.set(s.target, src);
      } else if (src && divisor === 32 && e.b.a.k === 'fn') {
        // race = W - INT(W / 32) * 32
        name(s.target, 'race');
      }
    }
  }
  for (const k of conflicts) delete out[k];
  // A name given to two different variables would mislead: drop it from both.
  const byValue = new Map();
  for (const [k, n] of Object.entries(out)) byValue.set(n, [...(byValue.get(n) ?? []), k]);
  for (const ks of byValue.values()) if (ks.length > 1) for (const k of ks) delete out[k];
  for (const k of Object.keys(out)) {
    const addr = parseInt(k, 16);
    if (matched.get(addr) !== totalLets.get(addr)) delete out[k];
  }
  return out;
}

if (process.argv[1]?.endsWith('decompile-all.mjs')) {
  fs.mkdirSync('local/dec/raw', { recursive: true });
  for (const [mod, [disk, base]] of Object.entries(MODULES)) {
    const namesFile = path.join('analysis', 'names', `${mod}.json`);
    const manual = fs.existsSync(namesFile) ? JSON.parse(fs.readFileSync(namesFile, 'utf8')) : {};
    const mem = fs.readFileSync(path.join('local', disk, `${mod}.bin`));
    const first = decompile(mem, base, { entries: [base, base + 3] });
    const names = { ...autoNames(first.stmts), ...manual };
    const r = decompile(mem, base, { names, entries: [base, base + 3] });
    const text = r.render();
    fs.writeFileSync(path.join('local', 'dec', `${mod}.bas`), text + '\n');
    const raw = decompile(mem, base, { names, entries: [base, base + 3], inline: false });
    fs.writeFileSync(path.join('local', 'dec', 'raw', `${mod}.bas`), raw.render() + '\n');
    const unknowns = (text.match(/REM call|REM asm|<FAC>|<ARG>|<S\$>|<cond>|raw branch|unrecognised/g) ?? []).length;
    console.log(`${mod}: ${text.split('\n').length} lines, ${unknowns} unhandled`);
  }
}
