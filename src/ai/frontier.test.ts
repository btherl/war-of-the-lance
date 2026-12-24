// The frontier nations (strategy `frontier`): Throtyl's and Lemish's
// infantry and cavalry hold their capital and the squares next to it, never a line further
// back, and a stronger supporter may take a weaker one's place in the capital.

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame } from '../test-support/original-game';
import { originalFile } from '../test-support/lockstep';
import { compiledData } from '../original/compiled';
import { SL, type StateBlock, TU, unitArray } from '../engine/state/block';
import { NationStatus, setNationStatus } from '../engine/state/nations';
import { directionOffset } from '../engine/state/map';
import { type Side, UnitType } from '../engine/state/units';
import { emptyBoard, HIGHLORD, NERAKA, put, WHITESTONE } from './test-board';
import { WhitestoneAi } from './whitestone';
import { STRATEGIES } from './strategy';
import { rndFrom } from '../site/simulate';

const have = !!loadOriginalDisks() && haveOriginalGame('whitestoneMoving');
const THROTYL = 22, SOLANTHUS = 19, CAP: [number, number] = [34, 17];
const slots = (s: StateBlock, side: Side) => Array.from({ length: 180 }, (_, i) => i).filter((i) => s.peek(SL + i + side * 180) !== 255);

describe.skipIf(!have)('frontier nations', () => {
  /** Throtyl ours, three of its infantry in the capital and three west of it, a Neraka army east (big: big enough to need support). */
  function board(big: boolean | 'huge', extra?: (s: StateBlock, t: ReturnType<typeof emptyBoard>['t'], slot: number, slot2: number) => void, strategy = 'v28-frontier', turns = 1) {
    const { s, t } = emptyBoard();
    setNationStatus(s, THROTYL, NationStatus.AlliedWhitestone);
    const ws = slots(s, WHITESTONE), hl = slots(s, HIGHLORD);
    const own = (big === 'huge' ? [40, 40, 40, 40, 40, 40] : [160, 150, 140, 130, 120, 110]).map((troops, i) =>
      put(s, t, WHITESTONE, ws[i]!, i < 3 ? CAP[0] : 31, i < 3 ? CAP[1] : 17, UnitType.Infantry, THROTYL, { troops, quality: 3, op: 12, fatigue: 0 }));
    // (Huge: next to the capital on seven squares and on three beyond, two strong units on each, against weak defenders.)
    const around = [[34, 16], [35, 16], [35, 17], [35, 18], [34, 18], [33, 18], [33, 16], [36, 16], [36, 17], [36, 18]];
    for (let i = 0; i < (big === 'huge' ? 20 : 8); i++) {
      const [x, y] = big === 'huge' ? around[i >> 1]! : [36 + (i % 2), 16 + (i >> 1)];
      put(s, t, HIGHLORD, hl[i]!, x!, y!, UnitType.Infantry, NERAKA, { troops: big === 'huge' ? 511 : big ? 230 : 120, quality: big === 'huge' ? 7 : 4, op: 12 });
    }
    extra?.(s, t, ws[6]!, ws[7]!);
    const ai = new WhitestoneAi({ baseOpTable: compiledData(originalFile('S')).slice(27).map(Number), rnd: rndFrom(1), strategy: STRATEGIES[strategy]! });
    // (With turns, the same board planned on as many turns running, the last one's plan kept.)
    for (let k = 1; k < turns; k++) { ai.planMovement(s, t); s.poke(TU, s.peek(TU) + 1); }
    const plan = ai.planMovement(s, t);
    const at = (u: number): [number, number] => {
      const p = 0xe7b8 + (s.peek(unitArray(7) + u) + 180) * 4;
      return [s.peek(p), s.peek(p + 1)];
    };
    const end = (u: number): [number, number] => {
      const i = plan.find((x) => x.unit === u && x.kind === 'move');
      let [x, y] = at(u);
      if (i && i.kind === 'move') for (const d of i.path) { const [dx, dy] = directionOffset(s, d); x += dx; y += dy; }
      return [x, y];
    };
    return { own, end, ai };
  }
  const near = (q: [number, number]) => Math.max(Math.abs(q[0] - CAP[0]), Math.abs(q[1] - CAP[1]));

  it('they hold the capital, the strongest three, and the rest stand next to it', () => {
    const { own, end, ai } = board(false);
    expect(own.slice(0, 3).map(end)).toEqual([CAP, CAP, CAP]);
    for (const u of own.slice(3)) expect(near(end(u))).toBe(1);
    for (const u of own) expect(ai.purposes.get(u) ?? '').toMatch(/^frontier: /);
  });

  it('a stronger supporter takes the weakest one\'s place in the capital', () => {
    let helper = -1;
    const { own, end, ai } = board(true, (s, t, slot, slot2) => {
      helper = put(s, t, WHITESTONE, slot, 32, 18, UnitType.Infantry, SOLANTHUS, { troops: 400, quality: 6, op: 12, fatigue: 0 });
      put(s, t, WHITESTONE, slot2, 27, 20, UnitType.Infantry, SOLANTHUS, { troops: 100, quality: 3, op: 12, fatigue: 0 }); // (Solanthus's capital garrison)
    });
    expect([end(helper), ai.purposes.get(helper)]).toEqual([CAP, 'support: land']);
    expect(own.slice(0, 2).map(end)).toEqual([CAP, CAP]);
    expect(near(end(own[2]!))).toBe(1);
  });

  it('holdable only: no support for a capital that would fall even with it two turns running, while one that can be held gets it', () => {
    let helper = -1;
    const withHelper = (s: StateBlock, t: ReturnType<typeof emptyBoard>['t'], slot: number, slot2: number) => {
      helper = put(s, t, WHITESTONE, slot, 32, 18, UnitType.Infantry, SOLANTHUS, { troops: 400, quality: 6, op: 12, fatigue: 0 });
      put(s, t, WHITESTONE, slot2, 27, 20, UnitType.Infantry, SOLANTHUS, { troops: 100, quality: 3, op: 12, fatigue: 0 });
    };
    expect(board('huge', withHelper, 'v28-frontier').end(helper)).toEqual(CAP);
    expect(board('huge', withHelper, 'v28-frontier-hold').end(helper)).toEqual(CAP); // (one turn: not yet)
    const lost = board('huge', withHelper, 'v28-frontier-hold', 2);
    expect(lost.end(helper)).not.toEqual(CAP);
    expect(lost.own.slice(0, 3).map(lost.end)).toEqual([CAP, CAP, CAP]);
    expect(board(true, withHelper, 'v28-frontier-hold').end(helper)).toEqual(CAP);
  });

  it('fliers only: a capital given up still gets ground support, but no dragons', () => {
    let helper = -1, dragon = -1;
    const both = (s: StateBlock, t: ReturnType<typeof emptyBoard>['t'], slot: number, slot2: number) => {
      helper = put(s, t, WHITESTONE, slot, 32, 18, UnitType.Infantry, SOLANTHUS, { troops: 300, quality: 5, op: 12, fatigue: 0 });
      put(s, t, WHITESTONE, slot2, 27, 20, UnitType.Infantry, SOLANTHUS, { troops: 100, quality: 3, op: 12, fatigue: 0 });
      dragon = put(s, t, WHITESTONE, slots(s, WHITESTONE)[8]!, 30, 17, UnitType.Dragon, SOLANTHUS, { troops: 1, quality: 6, op: 24, fatigue: 0 });
    };
    const before = board('huge', both, 'v28-frontier', 2);
    expect([before.end(helper), before.end(dragon)]).toEqual([CAP, CAP]);
    const after = board('huge', both, 'v28-frontier-fliers', 2);
    expect(after.end(helper)).toEqual(CAP);
    expect(after.end(dragon)).not.toEqual(CAP);
  });
});
