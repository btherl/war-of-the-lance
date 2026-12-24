// Loads War of the Lance's 12 KB game-state block ($D000-$FFFF in language-card RAM,
// with $D000-$DFFF in bank 1) from any of the original sources, and decodes it.
//
// Sources:
//   campaign            WL.DAT + WL2.DAT + WL.UNT + WL.MAP from disk 1 (as module U loads them)
//   scenario            SCEN.DAT from disk 1
//   <file.aws.yaml>     an AppleWin save state
//   <NAME>.D1           a saved game (NAME.D1, .D2, .D3 next to it)

import fs from 'node:fs';
import path from 'node:path';
import { parseAws } from './aws-state.mjs';

export const STATE_BASE = 0xd000;
export const STATE_SIZE = 0x3000;

export function loadState(source, diskDir = 'local/disk1') {
  const buf = Buffer.alloc(STATE_SIZE);
  const put = (data, addr) => Buffer.from(data).copy(buf, addr - STATE_BASE);
  if (source === 'campaign') {
    put(fs.readFileSync(path.join(diskDir, 'WL.DAT.bin')), 0xd000);
    put(fs.readFileSync(path.join(diskDir, 'WL2.DAT.bin')), 0xde53);
    put(fs.readFileSync(path.join(diskDir, 'WL.UNT.bin')), 0xe7b8);
    put(fs.readFileSync(path.join(diskDir, 'WL.MAP.bin')), 0xedf8);
  } else if (source === 'scenario') {
    put(fs.readFileSync(path.join(diskDir, 'SCEN.DAT.bin')), 0xd000);
  } else if (source.endsWith('.yaml')) {
    const { main } = parseAws(fs.readFileSync(source, 'utf8'));
    // AppleWin keeps language-card bank 1's $D000-$DFFF at $C000-$CFFF of its image.
    put(main.subarray(0xc000, 0xd000), 0xd000);
    put(main.subarray(0xe000, 0x10000), 0xe000);
  } else if (/\.D1$/i.test(source)) {
    const stem = source.slice(0, -3);
    put(fs.readFileSync(`${stem}.D1`), 0xd000);
    put(fs.readFileSync(`${stem}.D2`), 0xe000);
    put(fs.readFileSync(`${stem}.D3`), 0xf000);
  } else {
    throw new Error(`unknown state source ${source}`);
  }
  return { buf, peek: (addr) => buf[addr - STATE_BASE] };
}

// String tables: high-bit ASCII entries separated by $FF, indexed from 0.
export function readStringTable(bytes) {
  const out = [];
  let cur = '';
  for (const b of bytes) {
    if (b === 0xff) { out.push(cur); cur = ''; } else cur += String.fromCharCode(b & 0x7f);
  }
  if (cur) out.push(cur);
  return out;
}

// --- Addresses (from module D's initialisation; see docs/state-layout.md)
export const MG = 0xd000;               // unit arrays base
export const UNIT_ARRAY = (k) => MG + 255 * k; // U0..U9, 255 bytes each
export const SL = MG + 255 * 10;        // $D9F6: side slot lists, 180 Highlord + 160 Whitestone
export const UN = 0xdb4a;               // game settings
export const TU = UN + 33;              // $DB6B: turn data
export const UD = 0xe7b8;               // unit positions, 4 bytes per global slot
export const WL2_STRINGS = 0xde53;      // general word list (WL2.DAT)

export const UNIT_TYPES = ['INFANTRY', 'CAVALRY', 'FLEET', 'PEGASUS', 'GRIFFON', 'DRAGON', 'CITADEL', 'LEADER', 'DRACONIAN', 'WIZARD'];

// Decodes unit u (0..254) exactly as module D's subroutines L540E..L5593 do.
export function decodeUnit(state, u) {
  const p = (k) => state.peek(UNIT_ARRAY(k) + u);
  const u1 = p(1), u2 = p(2), u3 = p(3), u5 = p(5), u6 = p(6);
  const low1 = u1 % 128;
  return {
    index: u,
    troops: p(0) + Math.floor(u1 / 128) * 256,  // "#:" on the unit summary
    quality: Math.floor(low1 / 15),
    item: low1 % 15,
    op: u2 % 64,
    flag64: Math.floor((u2 % 128) / 64),
    flag128: Math.floor(u2 / 128),
    nation: u3 % 32,
    patrol: Math.floor((u3 % 128) / 32),
    carrying: Math.floor(u3 / 128),
    race: p(4) % 32,
    u4high: Math.floor(p(4) / 32),
    ordinal: u5 % 10,
    fatigue: Math.floor(u5 / 10),
    type: Math.floor(u6 / 3),
    u6low: u6 % 3,
    slot: p(7),
    targetX: p(8),
    targetY: p(9),
  };
}

// Global slot g = slot + side * 180 -> position record in UD.
export function slotPosition(state, g) {
  const a = UD + g * 4;
  return { x: state.peek(a), y: state.peek(a + 1), b2: state.peek(a + 2), b3: state.peek(a + 3) };
}

// The unit occupying side-slot `slot` (0..179 Highlord, 0..159 Whitestone).
export const slotUnit = (state, side, slot) => state.peek(SL + slot + side * 180);
