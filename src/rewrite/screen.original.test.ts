// Checks the screen's text output against the original: the same statements run as ROM,
// runtime (L) and DRAW.F calls on the original machine, resumed from a save state. The
// screen is the switch's (foundations.ts's makeScreen).

import { describe, expect, it } from 'vitest';
import { haveOriginalGame } from '../test-support/original-game';
import { machine, prng } from '../test-support/machine';
import { StateBlock } from '../engine/state/block';
import { makeScreen } from '../engine/foundations';

const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ 0123456789.,:!?<>()-/';

describe.skipIf(!haveOriginalGame('whitestoneMovingStart'))('the screen matches the original', () => {
  it('prints text like the original (random statements)', () => {
    const base = machine('whitestoneMovingStart');
    for (let seed = 1; seed <= 6; seed++) {
      const r = prng(seed);
      const m = base.clone();
      const scr = makeScreen(new StateBlock(m.stateBlock()), m.ram);
      const call = (addr: number, a = 0, x = 0) => { m.cpu.a = a; m.cpu.x = x; m.cpu.call(addr); };
      const log: string[] = [];
      for (let step = 0; step < 150; step++) {
        const op = r(100);
        if (op < 45) {
          let s = '';
          for (let n = 1 + r(r(4) ? 12 : 60); n > 0; n--) s += CHARS[r(CHARS.length)];
          log.push(`PRINT "${s}";`);
          for (const c of s) call(0xdb5c, c.charCodeAt(0));
          scr.print(s);
        } else if (op < 55) {
          log.push('PRINT');
          call(0xdafb);
          scr.cr();
        } else if (op < 67) {
          const n = 1 + r(r(8) ? 40 : 60);
          log.push(`HTAB ${n}`);
          call(0xf7ea, 0, n);
          scr.htab(n);
        } else if (op < 79) {
          const n = 1 + r(24);
          log.push(`VTAB ${n}`);
          call(0xf259, 0, n);
          scr.vtab(n);
        } else if (op < 85) {
          log.push('INVERSE');
          call(0xf277);
          scr.inverse();
        } else if (op < 90) {
          log.push('NORMAL');
          call(0xf273);
          scr.normal();
        } else if (op < 93) {
          log.push('PRINT ,');
          call(0xa92a);
          scr.comma();
        } else if (op < 98 && r(4) === 0) {
          log.push('HOME');
          call(0xfc58);
          scr.home();
        } else if (op < 96 && r(2)) {
          const left = r(36), right = left + 2 + r(39 - left - 1), top = r(20), bottom = top + 2 + r(23 - top - 1);
          log.push(`BOX ${left} ${right} ${top} ${bottom}`);
          for (const [a, v] of [[902, left], [903, right], [904, top], [905, bottom]] as const) { m.ram[a] = v; scr.ram[a] = v; }
          call(3552);
          scr.box();
        } else if (op < 98) {
          const [lo, hi, n] = ([[0x66, 0xe5, 20], [0x53, 0xde, 60], [0x85, 0xe4, 25]] as const)[r(3)]!;
          const k = r(n);
          log.push(`STRING ${k} at ${hi}/${lo}`);
          for (const [a, v] of [[0, k], [44, lo], [45, hi]] as const) { m.ram[a] = v; scr.ram[a] = v; }
          call(3537);
          scr.printString();
        } else if (op < 99) {
          log.push('CALL 3528');
          call(3528);
          scr.clearWindow();
        } else {
          log.push('CALL 3549');
          call(3549);
          scr.clearBottom();
        }
        const want = m.ram.subarray(0x2000, 0x4000);
        const at = scr.hires().findIndex((b, i) => b !== want[i]);
        const zp = [0x24, 0x25, 0x28, 0x29, 0x32].map((a) => [m.ram[a], scr.ram[a]]);
        const text = m.ram.subarray(0x400, 0x800).findIndex((b: number, i: number) => b !== scr.ram[0x400 + i]);
        expect({ seed, step, hires: at, zp: zp.filter(([a, b]) => a !== b), text, last: log.slice(-4) })
          .toEqual({ seed, step, hires: -1, zp: [], text: -1, last: log.slice(-4) });
      }
    }
  });
});
