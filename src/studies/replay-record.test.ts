// A study, not a test: a game played in the browser, replayed from its record
// (engine/game-record.ts), to learn from where the units are put. At the end of each of
// Whitestone's movement phases it lists Whitestone's units in the region (square, nation,
// type, troops, quality, fatigue), and at the end the conquests and the score.
// STUDY=1 RECORD=path/to/wotl-game.json npx vitest run src/studies/replay-record
// (REGION=x0,x1,y0,y1 for another region; Solamnia by default).

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadOriginalDisks } from '../test-support/originals';
import { Module } from '../engine/rules/context';
import { SL, TU, UD } from '../engine/state/block';
import { nationStatus } from '../engine/state/nations';
import { readUnit, UnitType } from '../engine/state/units';
import { hashState, parseRecord, replay } from '../engine/game-record';
import type { StateBlock } from '../engine/state/block';

const NAMES = ['Blode', 'Caergoth', 'Goodlund', 'Gunthar', 'Hylo', 'Kaolyn', 'Kern', 'Khur', 'Kothas', 'Lemish', 'Maelstrom',
  'Mithas', 'Neraka', 'Nordmaar', 'N. Ergoth', 'Palanthus', 'Qualinesti', 'Sanction', 'Silvanesti', 'Solanthus', 'Tarsis',
  'Thorbardin', 'Throtyl', 'Vingaard', 'Zhakar'];
const STATUS = ['HL ally', 'WS ally', 'neutral', 'WS conquered', 'HL conquered'];

function listUnits(s: StateBlock, [x0, x1, y0, y1]: number[]): string[] {
  const at = new Map<string, string[]>();
  for (let slot = 0; slot < 180; slot++) {
    const unit = s.peek(SL + slot + 180);
    if (unit === 255) continue;
    const p = UD + (slot + 180) * 4;
    const x = s.peek(p), y = s.peek(p + 1);
    if (x < x0! || x > x1! || y < y0! || y > y1!) continue;
    const u = readUnit(s, unit);
    const k = `(${x},${y})`;
    at.set(k, [...(at.get(k) ?? []), `${NAMES[u.nation] ?? u.nation} ${UnitType[u.type]} ${u.troops} q${u.quality} f${u.fatigue}`]);
  }
  return [...at].sort().map(([k, v]) => `${k} ${v.join('; ')}`);
}

describe.skipIf(!process.env.STUDY || !process.env.RECORD || !loadOriginalDisks())('study', () => it('a recorded game', () => {
  const record = parseRecord(readFileSync(process.env.RECORD!, 'utf8'));
  const region = (process.env.REGION ?? '18,40,8,30').split(',').map(Number);
  let lastModule = -1;
  const status: number[] = [];
  const game = replay(record, loadOriginalDisks()!, (g) => {
    const s = g.state;
    if (g.module !== lastModule) {
      // Leaving Whitestone's movement phase: where everything ended up.
      if (lastModule === Module.Movement && s.peek(TU + 1) === 1) {
        console.log(`REC turn ${s.peek(TU)}, after Whitestone's movement:`);
        for (const line of listUnits(s, region)) console.log(`REC   ${line}`);
      }
      for (let n = 0; n < 25; n++) {
        const st = nationStatus(s, n);
        if (status[n] !== undefined && status[n] !== st) console.log(`REC turn ${s.peek(TU)}: ${NAMES[n]} ${STATUS[st]}`);
        status[n] = st;
      }
      lastModule = g.module;
    }
  });
  const s = game.state;
  console.log(`REC end: turn ${s.peek(TU)}, score ${s.peek(TU + 4) * 256 + s.peek(TU + 5) - 30000}, ${record.keys.length} keys`);
  expect(hashState(s)).toBe(record.stateHash);
}, 1_800_000));
