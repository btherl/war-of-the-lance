// Checks module J (naval combat) against the original, run headless, after the computer
// Highlord's turn 8 of the `defending` game, and with fleets planted in copies of it.

import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame } from '../test-support/original-game';
import { Lockstep } from '../test-support/lockstep';
import { fromTable } from '../test-support/module-table';
import { atNaval } from '../test-support/chains';
import { prng } from '../test-support/combat-fuzz';
import { mutateNaval } from '../test-support/naval-fuzz';
import { type KeyWait, Module } from '../engine/rules/context';

/** J, as the module table gives it. */
const navalPhase = fromTable(Module.Naval);

const CASES = Number(process.env.FUZZ_CASES ?? 12);
const SEED = Number(process.env.FUZZ_SEED ?? 1);

const have = !!loadOriginalDisks() && haveOriginalGame('defending');

describe.skipIf(!have)('module J (naval combat) matches the original', () => {
  it('after the computer Highlord moves on turn 8', () => {
    const game = atNaval();
    game.watch('F', 'D');
    const j = new Lockstep(game, navalPhase, { strayRead: true, screen: true });
    j.check('J: first stop');
    const log: string[] = [];
    for (let k = 1; !j.last.done && k <= 60; k++) {
      log.push(JSON.stringify(j.last.value as KeyWait));
      fs.writeFileSync('local/j.log', log.join('\n'));
      j.press(' ', `J: key ${k}`);
    }
    expect(j.last.done).toBe(true);
    expect([Module.Combat, Module.Movement]).toContain(j.last.value);
  }, 600_000);

  it('with fleets planted around the Highlord fleets (fuzz)', () => {
    const start = atNaval();
    const log: string[] = [];
    let battles = 0;
    let skipped = 0;
    for (let c = 0; c < CASES; c++) {
      const r = prng(SEED * 7919 + c);
      const game = start.clone();
      const notes = mutateNaval(game, r);
      game.watch('F', 'D');
      const j = new Lockstep(game, navalPhase, { strayRead: true, screen: true });
      // Zero page and the stack change as the original runs, so after J reads them by
      // mistake (the stray read `interception`: docs/rules/naval.md, step 3.2) the two can't
      // be compared: such cases end.
      const volatile = () => j.strayReads.some((a) => a < 0x0800);
      try {
        j.check(`case ${c} (${notes}): first stop`);
        const keys: string[] = [];
        for (let k = 1; !j.last.done && k <= 200; k++) {
          const wait = j.last.value as KeyWait;
          const key = wait.kind === 'menu' && r(3) === 0 ? ['K', 'J', String.fromCharCode(8)][r(3)]! : ' ';
          keys.push(key);
          log.push(`case ${c} key ${k}: ${JSON.stringify(key)} at ${JSON.stringify(wait)}`);
          if (wait.kind === 'space') battles++;
          j.press(key, `case ${c} (${notes}) key ${k}; keys ${JSON.stringify(keys.join(''))}`);
        }
      } catch (e) {
        if (!volatile()) throw e;
        skipped++;
        continue;
      } finally {
        fs.writeFileSync('local/j-fuzz.log', log.join(String.fromCharCode(10)));
      }
      expect(j.last.done, `case ${c}: J should end`).toBe(true);
    }
    console.log(`naval fuzz: ${battles} loss screens; ${skipped} cases ended by a stray read of zero page`);
    expect(skipped, 'too many cases cut short').toBeLessThan(CASES / 4);
  }, 3_600_000);
});
