// Checks module Q (the start of a turn) against the original, run headless, and the modules
// after it: turn 8 starts after the Silvanesti battle, then P, the Highlord's W, A, K and E,
// and the human Whitestone's, then S. The engine runs every module as src/engine/modules.ts's
// table gives it (Q is the rules code, src/rules/frame/turn-start.ts, written from
// docs/rules/turn-start.md). It lives here, not beside
// src/rules/frame/turn-start.ts, because it runs the original, which src/rules/ never imports.

import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame, type ModuleName, originalGame } from '../test-support/original-game';
import { Lockstep, type ModuleStart } from '../test-support/lockstep';
import { Module } from '../engine/rules/context';
import { moduleStart } from '../engine/modules';

/** Each module as the module table gives it, started as from the previous module. */
const entry = { fromMap: false, afterNews: false };
const startTurn: ModuleStart = (ctx) => moduleStart(Module.NextTurn)!(ctx, entry);
const turnMessages: ModuleStart = (ctx) => moduleStart(Module.Messages)!(ctx, entry);
const questPhase: ModuleStart = (ctx) => moduleStart(Module.Quests)!(ctx, entry);
const reinforcementPhase: ModuleStart = (ctx) => moduleStart(Module.Reinforcements)!(ctx, entry);
const subversionPhase: ModuleStart = (ctx) => moduleStart(Module.Subversion)!(ctx, entry);
const diplomacyPhase: ModuleStart = (ctx) => moduleStart(Module.Diplomacy)!(ctx, entry);
const statusPhase: ModuleStart = (ctx) => moduleStart(Module.Status)!(ctx, entry);

const have = !!loadOriginalDisks() && haveOriginalGame('defending');

describe.skipIf(!have)('module Q (start of turn) matches the original', () => {
  it('after the Silvanesti battle: turn 8 starts', () => {
    // Stand, no display, two loss screens; F finds no more battles and the turn ends.
    const game = originalGame('defending', ['Q']);
    game.watch('Q');
    expect(game.press(' ', ' ', ' ', ' ')).toBe('Q');
    game.watch('P');
    const q = new Lockstep(game, startTurn, { screen: true });
    expect(q.last.done).toBe(true);
    expect(q.last.value).toBe(Module.Messages);
    q.check('Q: at the start of module P');
  });
});

describe.skipIf(!have)('modules W, A, K and E match the original', () => {
  it("after the turn 8 news: the Highlord's quest, reinforcements, subversion and diplomacy", () => {
    const game = originalGame('defending', ['Q']);
    game.watch('Q');
    game.press(' ', ' ', ' ', ' ');
    game.watch('P');
    new Lockstep(game, startTurn, { screen: true }).check('Q');
    game.watch('W');
    const p = new Lockstep(game, turnMessages, { screen: true, animatePc: 0x4268 });
    p.check('P: first stop');
    for (let k = 0; !p.last.done && k < 10; k++) p.press(' ', `P: key ${k + 1}`);
    game.watch('A', 'S');
    const w = new Lockstep(game, questPhase);
    w.check('W: first stop');
    for (let k = 0; !w.last.done && k < 20; k++) w.press(' ', `W: key ${k + 1}`);
    expect(w.last.done).toBe(true);
    expect(w.last.value).toBe(Module.Reinforcements);
    game.watch('K', 'D');
    const a = new Lockstep(game, reinforcementPhase);
    a.check('A: first stop');
    for (let k = 0; !a.last.done && k < 20; k++) a.press(' ', `A: key ${k + 1}`);
    expect(a.last.done).toBe(true);
    expect(a.last.value).toBe(Module.Subversion);
    game.watch('E');
    const k = new Lockstep(game, subversionPhase);
    k.check('K: first stop');
    for (let n = 0; !k.last.done && n < 20; n++) k.press(' ', `K: key ${n + 1}`);
    expect(k.last.done).toBe(true);
    expect(k.last.value).toBe(Module.Diplomacy);
    game.watch('W', 'S');
    const e = new Lockstep(game, diplomacyPhase);
    e.check('E: first stop');
    for (let n = 0; !e.last.done && n < 20; n++) e.press(' ', `E: key ${n + 1}`);
    expect(e.last.done).toBe(true);
    expect(e.last.value).toBe(Module.Quests);
  });
});

describe.skipIf(!have)("Whitestone's (human) W, A, K, E, then S, match the original", () => {
  it('with scripted keys: exit each menu', () => {
    const game = originalGame('defending', ['Q']);
    game.watch('Q');
    game.press(' ', ' ', ' ', ' ');
    // The engine runs Q … the Highlord's E as before, in lockstep.
    const chain: [ModuleStart, ModuleName[], string[]][] = [
      [startTurn, ['P'], []],
      [turnMessages, ['W'], [' ', ' ', ' ', ' ', ' ', ' ']],
      [questPhase, ['A'], []],
      [reinforcementPhase, ['K'], []],
      [subversionPhase, ['E'], []],
      [diplomacyPhase, ['W'], []],
      // Whitestone (human):
      [questPhase, ['A'], Array(20).fill(' ')],
      [reinforcementPhase, ['K'], Array(80).fill(' ')],
      [subversionPhase, ['E'], ['K', 'K', 'K', ' ']],
      [diplomacyPhase, ['S'], ['K', 'K', 'K', ' ', 'K', 'K', 'K', 'K', ' ']],
      [statusPhase, ['D', 'B'], [' ', ' ']],
    ];
    game.watch('P');
    const log: string[] = [];
    const save = () => fs.writeFileSync('local/chain.log', log.map((l) => l + String.fromCharCode(10)).join(''));
    for (const [start, next, keys] of chain) {
      const ls = new Lockstep(game, start);
      game.watch(...next);
      log.push(`${start.name}: started; engine ${ls.last.done ? 'done ' + ls.last.value : 'waits ' + JSON.stringify(ls.last.value)}`);
      save();
      ls.check(`${start.name}: first stop`);
      log.push(`  first stop ok; screen: ${game.screen().filter((l) => l.trim()).slice(-3).join(' | ')}`);
      save();
      let k = 0;
      while (!ls.last.done) {
        expect(k < keys.length, `${start.name}: ran out of scripted keys`).toBe(true);
        log.push(`  key ${JSON.stringify(keys[k])}; engine waits ${JSON.stringify(ls.last.value)}`);
        save();
        ls.press(keys[k]!, `${start.name}: key ${k + 1} (${JSON.stringify(keys[k])})`);
        k++;
      }
    }
  }, 300_000);
});
