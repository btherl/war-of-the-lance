#!/usr/bin/env node
// Lists the units in a game state, using the field layout decoded from module D.
//
// Usage: node tools/units.mjs <campaign|scenario|state.aws.yaml|NAME.D1> [--all]

import fs from 'node:fs';
import { loadState, readStringTable, decodeUnit, slotPosition, slotUnit, UNIT_TYPES, WL2_STRINGS, TU } from './state.mjs';

const [source, flag] = process.argv.slice(2);
const state = loadState(source ?? 'campaign');
const nations = readStringTable(fs.readFileSync('local/disk1/NAT.DAT.bin'));
const words = readStringTable(state.buf.subarray(WL2_STRINGS - 0xd000, WL2_STRINGS - 0xd000 + 2405));

const SIDES = ['HL', 'WS'];
const rows = [];
for (let side = 0; side < 2; side++) {
  for (let slot = 0; slot < 180 - side * 20; slot++) {
    const u = slotUnit(state, side, slot);
    if (u === 255 && flag !== '--all') continue;
    const unit = u === 255 ? null : decodeUnit(state, u);
    const pos = slotPosition(state, slot + side * 180);
    rows.push({ side, slot, u, unit, pos });
  }
}

const pad = (s, n) => String(s).padEnd(n);
for (const { side, slot, u, unit, pos } of rows) {
  if (!unit) { console.log(`${SIDES[side]} slot ${pad(slot, 3)} empty`); continue; }
  // Leaders (units 219-254) have personal names: WL2 word 77 + byte at TU+384+(u-219),
  // shown when > 101 and not 104 (module D, L56DA).
  const leaderWord = unit.type === 7 && u >= 219 ? 77 + state.peek(TU + 384 + (u - 219)) : 0;
  const name = [
    nations[unit.nation] ?? `nat${unit.nation}`,
    unit.type === 7 ? (leaderWord > 101 && leaderWord !== 104 ? words[leaderWord] : '') : words[unit.ordinal + 20],
    unit.race < 22 ? words[unit.race + 30] : '',
    words[unit.type + 8] ?? UNIT_TYPES[unit.type],
  ].filter(Boolean).join(' ');
  const where = pos.x === 255 ? 'off map' : `(${pos.x},${pos.y})`;
  console.log(
    `${SIDES[side]} slot ${pad(slot, 3)} u${pad(u, 3)} ${pad(name, 38)} #${pad(unit.troops, 4)} Q${unit.quality} F${pad(unit.fatigue, 2)} OP${pad(unit.op, 2)} item${pad(unit.item, 2)} ${pad(where, 9)} pos.b2=${pos.b2.toString(16)} u6low=${unit.u6low} u4hi=${unit.u4high} f64=${unit.flag64} f128=${unit.flag128}`,
  );
}
console.log(`${rows.filter((r) => r.unit).length} units`);
