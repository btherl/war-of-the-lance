// The DEPLOY step, pressed by the AI in the real module E (the engine's): on turn 8, the
// alliance succeeds (the dice say so), and each new unit ends where the plan put it.

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame } from '../test-support/original-game';
import { atDiplomacy } from '../test-support/chains';
import { originalFile } from '../test-support/lockstep';
import { TU, UD, UN, unitArray } from '../engine/state/block';
import { nationStatus, NationStatus } from '../engine/state/nations';
import { fromTable } from '../test-support/module-table';
import { type KeyWait, Module, type ModuleContext } from '../engine/rules/context';
import type { Side } from '../engine/state/units';
import { DiplomacyDriver, PRIORITY_DIPLOMACY } from './diplomacy';
import { DeployDriver, planDeployment } from './deploy';
import { CAPITALS } from './roles';
import { loadMapTables } from '../engine/foundations';

/** E as the module table gives it. */
const diplomacyPhase = fromTable(Module.Diplomacy);

const have = !!loadOriginalDisks() && haveOriginalGame('defending');
const WHITESTONE = 1 as Side;

describe.skipIf(!have)('the DEPLOY step', () => {
  it('a new ally\'s units, each moved to its planned square in its own country; then EXIT', () => {
    const g = atDiplomacy(1);
    const s = g.state();
    const t = loadMapTables(g.ram().slice(0x0b00, 0x0d80), originalFile('DRAW.F'));
    s.poke(UN + 20 + 1, 0); // Whitestone human
    const before = Array.from({ length: 25 }, (_, n) => nationStatus(s, n));
    const plans = new Map<number, [number, number]>();
    let movesPlanned = 0;
    const deploy = new DeployDriver(WHITESTONE, (nation, units) => {
      const cap = [CAPITALS.flat()[nation * 2]!, CAPITALS.flat()[nation * 2 + 1]!] as [number, number];
      const plan = planDeployment({ s, t, viewer: WHITESTONE, nation, units, role: 'march', threatened: false, threat: () => 0,
        garrison: units[0], capital: cap, base: [38, 12] });
      for (const [u, q] of plan) {
        plans.set(u, q);
        const p = UD + (s.peek(unitArray(7) + u) + 180) * 4;
        if (s.peek(p) !== q[0] || s.peek(p + 1) !== q[1]) movesPlanned++;
      }
      return plan;
    });
    const driver = new DiplomacyDriver({ ...PRIORITY_DIPLOMACY, diplomats: false }, deploy);
    const ctx: ModuleContext = { state: s, tables: t, rnd: () => 0, files: originalFile };
    const gen = diplomacyPhase(ctx);
    let ev = gen.next(0);
    let keys = 0, deploys = 0;
    for (; !ev.done && keys < 3000; keys++) {
      const wait = ev.value as KeyWait;
      if (wait.kind === 'menu' && wait.title === 'DEPLOY') deploys++;
      ev = gen.next(driver.key(wait, s).charCodeAt(0));
    }
    expect(ev.done).toBe(true);
    const joined = Array.from({ length: 25 }, (_, n) => n).filter((n) => before[n] !== NationStatus.AlliedWhitestone && nationStatus(s, n) === NationStatus.AlliedWhitestone);
    expect(joined).toHaveLength(1);
    expect(deploys).toBeGreaterThan(0);
    expect(plans.size).toBeGreaterThan(0);
    let moved = 0;
    for (const [u, q] of plans) {
      const p = UD + (s.peek(unitArray(7) + u) + 180) * 4;
      expect([s.peek(p), s.peek(p + 1)]).toEqual(q);
      moved++;
    }
    expect(moved).toBe(plans.size);
    expect(movesPlanned).toBeGreaterThan(0); // (some of them really moved)
    void TU;
  });
});
