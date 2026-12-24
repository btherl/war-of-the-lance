// A study, not a test: where the fighting near Solamnia's final line happens, from saved
// game records (RECORDS=1 in the diagnosis study). Every battle's losses, for both sides, by
// where the loser stood (on the line, behind it, in front of it: Fronts.behindLine) and by
// what attacked (the attacker's unit types next to the square).
// STUDY=1 RECORDS_GLOB=v14-deep npx vitest run src/studies/losses-where

import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { loadOriginalDisks } from '../test-support/originals';
import { SL, TU, UD } from '../engine/state/block';
import { readUnit, UnitType } from '../engine/state/units';
import { parseRecord, replay } from '../engine/game-record';
import type { StateBlock } from '../engine/state/block';
import { Fronts } from '../ai/front';
import { SOLAMNIA_SOLID } from '../ai/strategy';

type U = { side: number; x: number; y: number; troops: number; type: UnitType };
function units(s: StateBlock): Map<number, U> {
  const out = new Map<number, U>();
  for (let side = 0; side < 2; side++) for (let slot = 0; slot < 180; slot++) {
    const unit = s.peek(SL + slot + side * 180);
    if (unit === 255) continue;
    const p = UD + (slot + side * 180) * 4;
    if (s.peek(p) > 69) continue;
    const u = readUnit(s, unit);
    out.set(unit, { side, x: s.peek(p), y: s.peek(p + 1), troops: u.type === UnitType.Leader || u.type === UnitType.Wizard ? 1 : u.troops, type: u.type });
  }
  return out;
}

describe.skipIf(!process.env.STUDY || !loadOriginalDisks())('study', () => it('where the fighting near the line is', () => {
  const disks = loadOriginalDisks()!;
  const line = SOLAMNIA_SOLID.lines[SOLAMNIA_SOLID.lines.length - 1]!;
  const squares = [...line.strong, ...line.screens, ...(line.hold ?? [])];
  const fronts = new Fronts(SOLAMNIA_SOLID);
  const glob = process.env.RECORDS_GLOB ?? 'v14-deep';
  const dir = process.env.RECORDS_DIR ?? 'local/records';
  const files = readdirSync(dir).filter((f) => f.startsWith(`${glob}-seed`) && f.endsWith('.json')).sort();
  // side lost → place → attacker kinds → troops
  const tally = new Map<string, number>();
  const add = (k: string, n: number) => tally.set(k, (tally.get(k) ?? 0) + n);
  for (const f of files) {
    const record = parseRecord(readFileSync(`${dir}/${f}`, 'utf8'));
    let before: Map<number, U> | undefined;
    let behind: ((x: number, y: number) => boolean) | undefined;
    let lastTurn = -1;
    replay(record, disks, (g) => {
      const s = g.state;
      const turn = s.peek(TU);
      if (turn !== lastTurn) { behind = undefined; lastTurn = turn; }
      const now = units(s);
      if (before) for (const [unit, b] of before) {
        const a = now.get(unit);
        const lost = b.troops - (a && a.side === b.side ? a.troops : 0);
        if (lost <= 0 || b.x < 18 || b.x > 40 || b.y < 8 || b.y > 30) continue;
        // (Only near the line: within 3 squares of it.)
        if (!squares.some((q) => Math.max(Math.abs(q[0] - b.x), Math.abs(q[1] - b.y)) <= 3)) continue;
        behind ??= fronts.behindLine(s, g.mapTables, line);
        const place = squares.some((q) => q[0] === b.x && q[1] === b.y) ? 'on the line' : behind(b.x, b.y) ? 'behind' : 'in front';
        const kinds = new Set<string>();
        for (const e of before.values()) if (e.side !== b.side && Math.max(Math.abs(e.x - b.x), Math.abs(e.y - b.y)) === 1)
          kinds.add(e.type === UnitType.Dragon ? 'dragons' : e.type === UnitType.Wizard || e.type === UnitType.Leader ? 'commanders' : 'army');
        const by = kinds.size ? [...kinds].sort().join('+') : 'none next to it';
        // (Whose turn: the attacker's. TU + 1 is 1 in Whitestone's.)
        const attacking = (s.peek(TU + 1) === 1 ? 1 : 0) === b.side ? 'attacking' : 'defending';
        add(`${b.side === 1 ? 'WS' : 'HL'} ${attacking} | ${place} | ${by}`, lost);
        add(`${b.side === 1 ? 'WS' : 'HL'} ${attacking} | ${place} | (all)`, lost);
        if (place === 'behind' && b.side === 1 && attacking === 'defending') add(`square WS defending behind | (${b.x},${b.y}) | ${by}`, lost);
      }
      before = now;
    });
  }
  console.log(`LOSSES ${glob}: ${files.length} games, troops lost a game near Solamnia's final line`);
  for (const [k, v] of [...tally].sort()) console.log(`LOSSES   ${k}: ${Math.round(v / files.length)}`);
  expect(files.length).toBeGreaterThan(0);
}, 3_600_000));
