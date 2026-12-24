// Module D with and without a screen (docs/rules/movement.md, "Without a screen"): the same keys
// give the same waits, the same state block, the same RND draws and the same next module; only
// the screen's calls differ. Each case walks through several of D's parts.

import { describe, expect, it } from 'vitest';
import { run, setTerrain, setup, unit, KEY, LEFT, RIGHT, SP, type SetupOpts } from './fixture';

type Prep = NonNullable<Parameters<typeof setup>[1]>;

const CASES: [string, Prep, number[]][] = [
  ['a move, ABORT 1 SQ, a step again, EXIT, ATTACK and TARGET ALL', (st) => {
    unit(st, 12, { slot: 7, at: [41, 21], op: 20 });
    unit(st, 40, { owner: 1, slot: 3, at: [44, 20] });
  }, [RIGHT, SP, SP, KEY.E, KEY.E, SP, RIGHT, RIGHT, SP, KEY.E, SP, SP, RIGHT, RIGHT, SP, KEY.NE, SP, SP]],
  ['a citadel loading two units and unloading one', (st) => {
    unit(st, 12, { slot: 0, at: [41, 21], type: 6 });
    unit(st, 20, { slot: 1, at: [40, 22], type: 7 });
    unit(st, 21, { slot: 2, at: [42, 21], type: 0 });
  }, [RIGHT, SP, RIGHT, RIGHT, RIGHT, RIGHT, SP, RIGHT, SP, RIGHT, SP, RIGHT, SP,
    RIGHT, RIGHT, RIGHT, RIGHT, SP, SP, SP, RIGHT, RIGHT, SP, SP, SP]],
  ['RECON, QUAD, the cursor and LAST', (st) => {
    unit(st, 12, { slot: 7, at: [41, 21] });
    unit(st, 40, { owner: 1, slot: 3, at: [43, 22] });
    setTerrain(st, 42, 21, 4);
  }, [RIGHT, RIGHT, SP, KEY.SE, KEY.E, SP, SP, LEFT, LEFT, SP, KEY.S, SP, SP, RIGHT, RIGHT, RIGHT, SP]],
];

describe('module D without a screen', () => {
  for (const [what, prep, keys] of CASES) {
    for (const o of [{}, { fixes: { rules: false, core: false } }] as SetupOpts[]) {
      it(`${what} (${JSON.stringify(o)}): the same waits, state, draws and end`, () => {
        const a = setup({ ...o, screen: true, rnd: Array(40).fill(0.37) }, prep);
        const b = setup({ ...o, screen: false, rnd: Array(40).fill(0.37) }, prep);
        const ra = run(a, keys);
        const rb = run(b, keys);
        expect(JSON.stringify(rb.waits)).toBe(JSON.stringify(ra.waits));
        expect(rb.next).toBe(ra.next);
        expect(b.drawn).toEqual(a.drawn);
        expect(b.draws()).toBe(a.draws());
        expect(Buffer.from(b.st.bytes).equals(Buffer.from(a.st.bytes))).toBe(true);
        expect(b.log).toEqual([]);
        expect(a.log.length).toBeGreaterThan(0);
        expect(ra.waits.length).toBeGreaterThan(keys.length / 2);
      });
    }
  }
});
