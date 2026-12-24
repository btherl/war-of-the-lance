// Checks the map display against DRAW.F itself: the same CALLs on the original machine
// (resumed from a save state in the movement phase) and on the switch's map display (the
// screen's, from foundations.ts's makeScreen).

import { describe, expect, it } from 'vitest';
import { haveOriginalGame } from '../test-support/original-game';
import { StateBlock } from '../engine/state/block';
import { makeScreen } from '../engine/foundations';
import { machine, prng } from '../test-support/machine';


describe.skipIf(!haveOriginalGame('whitestoneMovingStart'))('the map display matches DRAW.F', () => {
  it('centres, scrolls, redraws and moves the cursor like the original', () => {
    const base = machine('whitestoneMovingStart');
    for (let seed = 1; seed <= 8; seed++) {
      const r = prng(seed);
      const m = base.clone();
      const scr = makeScreen(new StateBlock(m.stateBlock()), m.ram);
      const map = scr.map;
      const poke = (a: number, v: number) => { m.ram[a] = v; scr.ram[a] = v; };
      const call = (addr: number) => m.cpu.call(addr);
      // Mode 1 (the full-map view) draws the mode-0 tiles' bytes here (overlay N is
      // loaded), which checks the code all the same.
      poke(0x370, seed > 6 ? 1 : 0);
      poke(0x345, r(2));
      poke(0x31e, r(4) === 0 ? 1 : 0);
      const log: string[] = [];
      for (let step = 0; step < 120; step++) {
        const op = r(100);
        const x = r(72), y = r(50);
        if (op < 15) {
          log.push(`CENTRE ${x},${y}`);
          poke(8, x); poke(9, y);
          call(3534);
          map.centre();
        } else if (op < 30) {
          log.push(`SQUARE ${x},${y}`);
          poke(8, x); poke(9, y);
          call(3531);
          map.square();
        } else if (op < 40) {
          log.push(`CURSOR ${x},${y}`);
          poke(8, x); poke(9, y);
          call(3492);
          map.cursor();
        } else if (op < 85) {
          // Moving the cursor from somewhere in the window, often from its edge.
          const ox = m.ram[0x318], oy = m.ram[0x319];
          const w = m.ram[0x370] ? 40 : 20, h = m.ram[0x370] ? 20 : 10;
          const cx = r(3) ? ox + [0, w - 1][r(2)]! : ox + r(w);
          const cy = r(3) ? oy + [0, h - 1][r(2)]! : oy + r(h);
          const d = r(8), after = r(4) ? 1 : 0;
          log.push(`MOVE ${cx},${cy} dir ${d} cursor ${after}`);
          poke(8, cx & 0xff); poke(9, cy & 0xff); poke(0xeb, 255); poke(0x31f, d); poke(0x324, after);
          call(3498);
          map.moveCursor();
        } else if (op < 90) {
          log.push('REDRAW');
          call(3456);
          map.redraw();
        } else {
          const which = r(4);
          log.push(`SCROLL ${['down', 'up', 'right', 'left'][which]}`);
          call([3459, 3462, 3465, 3468][which]!);
          [() => map.scrollDown(), () => map.scrollUp(), () => map.scrollRight(), () => map.scrollLeft()][which]!();
        }
        const want = m.ram.subarray(0x2000, 0x4000);
        const at = scr.hires().findIndex((b, i) => b !== want[i]);
        const vars = [0x08, 0x09, 0x318, 0x319, 0x321, 0x371].filter((a) => m.ram[a] !== scr.ram[a]).map((a) => `$${a.toString(16)}: ${m.ram[a]} vs ${scr.ram[a]}`);
        expect({ seed, step, hires: at, vars, last: log.slice(-3) }).toEqual({ seed, step, hires: -1, vars: [], last: log.slice(-3) });
      }
    }
  });
});
