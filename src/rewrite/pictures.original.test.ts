// Checks the news pictures' animation (AP) against AP itself: the same steps (CALL 17000)
// and starts (CALL 17003 …) on the original machine, at the opening news screen, and on the
// switch's pictures (foundations.ts's makeAnimation).

import { describe, expect, it } from 'vitest';
import { haveOriginalGame } from '../test-support/original-game';
import { machine } from '../test-support/machine';
import { StateBlock } from '../engine/state/block';
import { makeAnimation, makeScreen } from '../engine/foundations';

describe.skipIf(!haveOriginalGame('intro'))('the news animation matches AP', () => {
  it('steps and restarts the pictures like the original', () => {
    const m = machine('intro');
    const scr = makeScreen(new StateBlock(m.stateBlock()), m.ram);
    const anim = makeAnimation(scr);
    const vars = [0x429d, 0x429e, 0x429f, 0x42a0, 0x42a1, 0x43ab, 0x43ae, 0x43af, 0x43cd, 0x00, 0x01, 0x04, 0x05, 0x06, 0x07];
    const check = (label: string) => {
      const want = m.ram.subarray(0x2000, 0x4000);
      const at = scr.hires().findIndex((b, i) => b !== want[i]);
      const diff = vars.filter((a) => m.ram[a] !== scr.ram[a]).map((a) => `$${a.toString(16)}: ${m.ram[a]} vs ${scr.ram[a]}`);
      expect({ label, hires: at, diff }).toEqual({ label, hires: -1, diff: [] });
    };
    for (const entry of [0, 17009, 17003, 17012, 17006]) {
      if (entry) {
        m.cpu.call(entry);
        anim.init(entry);
        check(`init ${entry}`);
      }
      for (let n = 0; n < 40; n++) {
        m.cpu.call(17000, 50_000_000);
        anim.step();
        check(`entry ${entry} step ${n}`);
      }
    }
  });
});
