// The step rules (src/rules/movement/steps.ts, through module D as the module table gives it)
// against the original's module D, run headless from the start of the human Whitestone's movement
// on turn 8: units selected by the cursor and GET, then walked by random direction keys, through
// NEXT, ABORT and ABORT 1 SQ, compared after every key (the state, the screen) by the Lockstep.

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame } from '../test-support/original-game';
import { Lockstep } from '../test-support/lockstep';
import { atMovement } from '../test-support/chains';
import { fromTable } from '../test-support/module-table';
import { choose, DIR_KEYS, type DKeys, dLockstep, expectWait, positionOf, selectUnit } from '../test-support/movement-keys';
import { SL, TU } from '../engine/state/block';
import { Module } from '../engine/rules/context';

const have = !!loadOriginalDisks() && haveOriginalGame('defending');

function prng(seed: number) {
  let s = seed;
  return (n: number) => {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    return (s >>> 8) % n;
  };
}

describe.skipIf(!have)('the step rules through module D match the original', () => {
  const start = have ? atMovement() : undefined;

  /** D in lockstep from its start, with the first unit of the moving side at (x, y) selected. */
  function selectAt(x: number, y: number): DKeys {
    const ls = new Lockstep(start!.clone(), fromTable(Module.Movement), { strayRead: true, screen: true });
    ls.check('the first stop');
    const d = dLockstep(ls);
    const side = d.state().peek(TU + 1);
    let slot = -1;
    for (let k = 0; k < ls.ctx.tables.slotCounts[side as 0 | 1] && slot < 0; k++) {
      const p = positionOf(ls.ctx.tables, side, k);
      if (d.state().peek(SL + k + side * 180) !== 255 && d.state().peek(p) === x && d.state().peek(p + 1) === y) slot = k;
    }
    expect(slot, `a unit of side ${side} at ${x},${y}`).toBeGreaterThanOrEqual(0);
    expect(selectUnit(d, x, y, slot), `GET at ${x},${y}`).toBe(true);
    return d;
  }

  /** Up to `n` random direction keys of one move, until the move stops; how many were pressed. */
  function walk(d: DKeys, r: (n: number) => number, n: number, label: string): number {
    choose(d, 'UNIT', 'MOVE');
    let k = 0;
    for (; k < n && d.wait()?.kind === 'direction'; k++) {
      const dir = 1 + r(8);
      d.press(DIR_KEYS[dir]!, `${label} step ${k} dir ${dir}`);
    }
    return k;
  }

  // Whitestone's stacks at this start: the Silvanesti stacks near the Highlord's armies (48,38,
  // 49,41 and 48,41: elves, griffons, a leader, fleets), and stacks and lone units in the north.
  const STACKS: [number, number][] = [[48, 38], [49, 41], [48, 41], [32, 15], [26, 18], [25, 21]];

  it('selects a unit like the original (GET)', () => {
    selectAt(32, 15);
  });

  it('moves step by step like the original, including illegal steps', () => {
    const r = prng(7);
    let keys = 0;
    for (const [x, y] of STACKS) for (let w = 0; w < 6; w++) keys += walk(selectAt(x, y), r, 10, `(${x},${y}) walk ${w}`);
    expect(keys).toBeGreaterThan(200);
  }, 1_800_000);

  it('cycles units with NEXT and moves them like the original (griffons, leaders, fleets)', () => {
    const r = prng(11);
    let keys = 0;
    for (let pick = 1; pick <= 12; pick++) {
      const d = selectAt(49, 41);
      for (let i = 0; i < pick && d.wait()?.kind === 'menu'; i++) choose(d, 'UNIT', 'NEXT');
      if (d.wait()?.kind === 'menu' && (d.wait() as { title: string }).title === 'UNIT') keys += walk(d, r, 10, `NEXT ×${pick}`);
    }
    expect(keys).toBeGreaterThan(40);
  }, 1_800_000);

  for (const item of ['ABORT', 'ABORT 1 SQ']) it(`${item} like the original`, () => {
    const d = selectAt(32, 15);
    choose(d, 'UNIT', 'MOVE');
    for (const dir of [7, 7]) d.press(DIR_KEYS[dir]!, `dir ${dir}`);
    expectWait(d, 'direction', 'after two steps');
    d.press(' ', 'the move ended');
    choose(d, 'MOVE', item);
  });
});
