#!/usr/bin/env node
// Applesoft BASIC detokenizer.
//
// Usage: node tools/applesoft.mjs <file.bin> [loadAddress]
// loadAddress defaults to $0801. Each line is: next-line pointer (2 bytes),
// line number (2 bytes), tokenized text, $00. A $0000 pointer ends the program.

import fs from 'node:fs';

const TOKENS = [
  'END', 'FOR', 'NEXT', 'DATA', 'INPUT', 'DEL', 'DIM', 'READ', 'GR', 'TEXT', 'PR#', 'IN#',
  'CALL', 'PLOT', 'HLIN', 'VLIN', 'HGR2', 'HGR', 'HCOLOR=', 'HPLOT', 'DRAW', 'XDRAW', 'HTAB',
  'HOME', 'ROT=', 'SCALE=', 'SHLOAD', 'TRACE', 'NOTRACE', 'NORMAL', 'INVERSE', 'FLASH',
  'COLOR=', 'POP', 'VTAB', 'HIMEM:', 'LOMEM:', 'ONERR', 'RESUME', 'RECALL', 'STORE', 'SPEED=',
  'LET', 'GOTO', 'RUN', 'IF', 'RESTORE', '&', 'GOSUB', 'RETURN', 'REM', 'STOP', 'ON', 'WAIT',
  'LOAD', 'SAVE', 'DEF', 'POKE', 'PRINT', 'CONT', 'LIST', 'CLEAR', 'GET', 'NEW', 'TAB(', 'TO',
  'FN', 'SPC(', 'THEN', 'AT', 'NOT', 'STEP', '+', '-', '*', '/', '^', 'AND', 'OR', '>', '=',
  '<', 'SGN', 'INT', 'ABS', 'USR', 'FRE', 'SCRN(', 'PDL', 'POS', 'SQR', 'RND', 'LOG', 'EXP',
  'COS', 'SIN', 'TAN', 'ATN', 'PEEK', 'LEN', 'STR$', 'VAL', 'ASC', 'CHR$', 'LEFT$', 'RIGHT$',
  'MID$',
];

export function detokenize(buf, load = 0x0801) {
  const lines = [];
  let p = 0;
  while (p + 4 <= buf.length) {
    const next = buf.readUInt16LE(p);
    if (next === 0) break;
    const lineNo = buf.readUInt16LE(p + 2);
    let q = p + 4;
    let text = '';
    let inQuote = false;
    let inRem = false;
    while (q < buf.length && buf[q] !== 0) {
      const c = buf[q++];
      if (c >= 0x80 && !inQuote && !inRem) {
        const tok = TOKENS[c - 0x80] ?? `<${c.toString(16)}>`;
        // Spaces around keywords for reading; the program's own characters (in strings,
        // DATA and REM) are kept exactly, spaces included.
        text += `${text === '' || text.endsWith(' ') ? '' : ' '}${tok} `;
        if (tok === 'REM') inRem = true;
      } else {
        const ch = c & 0x7f;
        if (ch === 0x22) inQuote = !inQuote;
        text += ch < 0x20 ? `<${ch.toString(16).padStart(2, '0')}>` : String.fromCharCode(ch);
      }
    }
    lines.push(`${lineNo} ${text.trimEnd()}`);
    const nextOffset = next - load;
    // Fall back to sequential scanning if the link pointer looks wrong.
    p = nextOffset > p && nextOffset <= buf.length ? nextOffset : q + 1;
  }
  return lines.join('\n');
}

if (process.argv[1]?.endsWith('applesoft.mjs')) {
  const [file, loadArg] = process.argv.slice(2);
  const load = loadArg ? parseInt(loadArg.replace('$', ''), 16) : 0x0801;
  console.log(detokenize(fs.readFileSync(file), load));
}
