// Whitestone's diplomats moved by the AI in the real module E (the engine's), from the
// original's turn 8: a packed plan that swaps the diplomats of two full nations needs one
// of them parked elsewhere first (each transfer must keep its nation within 25 points).

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame } from '../test-support/original-game';
import { atDiplomacy } from '../test-support/chains';
import { originalFile } from '../test-support/lockstep';
import { TU, UN } from '../engine/state/block';
import { nationStatus, NationStatus } from '../engine/state/nations';
import { fromTable } from '../test-support/module-table';
import { type KeyWait, Module, type ModuleContext } from '../engine/rules/context';
import { PRIORITY_DIPLOMACY, DiplomacyDriver, readDiplomats } from './diplomacy';
import { loadMapTables } from '../engine/foundations';

/** E as the module table gives it. */
const diplomacyPhase = fromTable(Module.Diplomacy);

const have = !!loadOriginalDisks() && haveOriginalGame('defending');

describe.skipIf(!have)('the diplomats, packed', () => {
  it('a swap between two full nations: 9 + 9 + 7 on one, five 5s on the other, and the 5s are worth more first', () => {
    const g = atDiplomacy(1);
    const s = g.state();
    const t = loadMapTables(g.ram().slice(0x0b00, 0x0d80), originalFile('DRAW.F'));
    s.poke(UN + 20 + 1, 0); // Whitestone human
    const neutral = Array.from({ length: 25 }, (_, n) => n).filter((n) => nationStatus(s, n) === NationStatus.Neutral);
    expect(neutral.length).toBeGreaterThanOrEqual(5); // (two targets, somewhere to park, two more allies)
    const [first, second] = neutral as [number, number];
    // Two more allies, for their diplomats (turn 8 has only four).
    for (const n of neutral.slice(3, 5)) s.poke(TU + 607 + n, 50 + (s.peek(TU + 607 + n) % 50));
    // Eight of Whitestone's diplomats: 9, 9, 7 on the first nation, five 5s on the second; the rest out of play.
    const eight = [...readDiplomats(s).map((d) => d.index), ...neutral.slice(3, 5).flatMap((n) => [2 * n, 2 * n + 1])];
    expect(eight).toHaveLength(8);
    const ratings = [9, 9, 7, 5, 5, 5, 5, 5];
    eight.forEach((i, k) => {
      s.poke(TU + 458 + i, 20 + ratings[k]!);
      s.poke(TU + 334 + i, k < 3 ? first : second);
    });
    const ours = readDiplomats(s);
    expect(ours.map((d) => d.index).sort((a, b) => a - b)).toEqual([...eight].sort((a, b) => a - b));
    const driver = new DiplomacyDriver({ ...PRIORITY_DIPLOMACY, alliances: false, priority: [first, second], exclude: [], swayAg: 0, diplomatMinAg: 1, pack: true });
    const ctx: ModuleContext = { state: s, tables: t, rnd: () => 0.5, files: originalFile };
    const gen = diplomacyPhase(ctx);
    let ev = gen.next(0);
    let keys = 0;
    let transfers = 0;
    for (; !ev.done && keys < 5000; keys++) {
      const w = ev.value as KeyWait;
      const k = driver.key(w, s);
      if (w.kind === 'menu' && w.title === 'DIPLOMATS' && w.selected === 2 && k === ' ') transfers++;
      ev = gen.next(k.charCodeAt(0));
    }
    expect(ev.done).toBe(true);
    const missions = eight.map((i) => s.peek(TU + 334 + i));
    expect(missions).toEqual([second, second, second, first, first, first, first, first]);
    expect(transfers).toBe(11); // (the eight moves, and three of them parked on the way: each frees room for one)
  });
});
