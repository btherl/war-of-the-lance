// Checks the computer Highlord (modules B and C, as the module table gives them) against the
// original, run headless, on turn 8 of the `defending` game (reached through the engine's chain
// Q … S).

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame } from '../test-support/original-game';
import { Lockstep } from '../test-support/lockstep';
import { atComputerTurn } from '../test-support/chains';
import { fromTable } from '../test-support/module-table';
import { Module } from '../engine/rules/context';
import { RX, TU } from '../engine/state/block';

const computerObjectives = fromTable(Module.ComputerTurn);
const computerMoves = fromTable(Module.ComputerMoves);

const have = !!loadOriginalDisks() && haveOriginalGame('defending');

describe.skipIf(!have)('the computer Highlord matches the original', () => {
  it('module B (objectives) on turn 8', () => {
    const game = atComputerTurn();
    game.watch('C');
    const b = new Lockstep(game, computerObjectives, { strayRead: true, screen: true });
    expect(b.last.done).toBe(true);
    expect(b.last.value).toBe(Module.ComputerMoves);
    b.check('B: at the start of module C');
  }, 600_000);

  it("module B with Nordmaar the objective and neutral: the cavalry pairs run to their FOR's limit", () => {
    // The case: the original gives Neraka's cavalry unit 28 (slot 9) Nordmaar's objective.
    const game = atComputerTurn();
    game.pokeState(RX + 25, 13);
    const low = game.state().peek(TU + 607 + 13) % 50;
    game.pokeState(TU + 607 + 13, 2 * 50 + low);
    game.watch('C');
    const b = new Lockstep(game, computerObjectives, { strayRead: true, screen: true });
    expect(b.last.done).toBe(true);
    b.check('B, Nordmaar the objective: at the start of module C');
  }, 600_000);

  it('module C (moves) on turn 8', () => {
    const game = atComputerTurn();
    game.watch('C');
    new Lockstep(game, computerObjectives, { strayRead: true, screen: true }).check('B');
    game.watch('J');
    const c = new Lockstep(game, computerMoves, { strayRead: true, screen: true });
    expect(c.last.done).toBe(true);
    expect(c.last.value).toBe(Module.Naval);
    // The screens were compared before each unit's move and at the end.
    expect(c.marks).toBeGreaterThan(10);
    console.log(`module C: screens compared at ${c.marks} points`);
    c.check('C: at the start of module J');
  }, 600_000);
});
