// Module E, diplomacy, checked against docs/rules/diplomacy.md: registration, the start and the
// end; E's DATA; the diplomats at work (the list, the points, each roll term by term with its FAC
// case, the drift, the clamps); the massed units and the count of allies; each neutral nation's
// chance term by term; the status screen (AG, AL, DR); the PLAYER, COUNTRY, ALLY and MAP waits
// and their keys; the alliance roll (aligned or not, the event, its FAC boundary); the computer's
// choice (the candidates, the strategy list, its draws, the first turn, the dragon count with
// `dragons-border` both ways); the DIPLOMATS menu, TRANSFER and its three outcomes; the war, by a
// human Highlord and by the computer (its list, the knights, Whitestone's allies); the computer's
// diplomats (the window, the allowance and its FAC case); headless runs; comparison mode; a turn
// past 30; and what E leaves, as narrow write sets. A nation joining and DEPLOY (Parts 15 to 18)
// are in deploy.test.ts.

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SearchParams } from '../../engine/api';
import { fac } from '../../engine/applesoft/fac';
import { Module } from '../../engine/rules/context';
import { MAP, NA, RX, SL, StateBlock, TU, UD, UN } from '../../engine/state/block';
import { NEW_MODULES } from '../index';
import { diplomacyPhase } from './diplomacy';
import {
  SP, LEFT, RIGHT, DOWN, UP, KEY_I, KEY_J, KEY_K, KEY_M, KEY_A, CAPITALS, L, capital, tables, arr,
  setStatus, statusOf, setAllegiance, allegianceOf, neutral, diplomatAt, terrainAt, country, unit, rep,
  R, exact, setup, run, of, json, last, rnds, keyed, screenOnly, has, count, changedBy, range, word,
  nationName, blank, inner, whole, settings, centred, cursorAt, bottom, cursorPrompt, listPrompt,
  pauseOf, pleaseWait, ending, statusHead, neutralLine, playerItem, diplomatItem, yesNo, items, redraw,
  panel, menuW, deployW, cursorW, PLAYER_EXIT, DIPLOMATS_EXIT, ALLY_YES, DEPLOY_EXIT,
} from './support';
import type { Call, SetupOpts, Setup } from './support';

afterEach(() => {
  vi.restoreAllMocks();
});

// =================================================================================================

describe('registration, the start and the end', () => {
  it('is NEW_MODULES[Module.Diplomacy]', () => {
    expect(NEW_MODULES[Module.Diplomacy]).toBe(diplomacyPhase);
  });

  it('does nothing until its first resumption', () => {
    const su = setup();
    const before = su.st.bytes.slice();
    diplomacyPhase(su.ctx, { fromMap: false, afterNews: false });
    expect(su.ev).toEqual([]);
    expect(su.st.bytes).toEqual(before);
  });

  it('the Highlord: TU+1 = 1 and module W (23)', () => {
    const su = setup({ side: 0, initiative: 1 });
    const r = run(su);
    expect(r.next).toBe(Module.Quests);
    expect(r.next).toBe(23);
    expect(r.waits).toEqual([]);
    expect(su.st.peek(TU + 1)).toBe(1);
  });

  it('Whitestone: TU+1 = the byte UN+23 and module S (19)', () => {
    for (const init of [0, 1]) {
      const su = setup({ side: 1, initiative: init });
      const r = run(su);
      expect(r.next).toBe(Module.Status);
      expect(r.next).toBe(19);
      expect(su.st.peek(TU + 1)).toBe(init);
    }
  });

  it("reads E's DATA: the capitals into NA + 84 on, with or without a screen", () => {
    for (const screen of [false, true]) {
      const su = setup({ screen });
      run(su);
      expect(of(su, 'files')).toEqual([['files', 'E']]);
      for (let i = 0; i < 50; i++) expect(su.st.peek(NA + 84 + i)).toBe(CAPITALS[i]);
    }
  });

  it('with a screen: PLEASE WAIT, then the end; no neutral, nothing between', () => {
    const su = setup({ screen: true });
    run(su);
    expect(screenOnly(su.log)).toEqual([...pleaseWait, ...ending]);
  });

  it('headless: drawBox 39 then 30 ($FCA7), no main memory written', () => {
    const su = setup();
    const changed = changedBy(su.st, () => run(su));
    expect(su.st.peek(0xfca7)).toBe(30);
    expect(changed).toContain(0xfca7);
    expect(su.ctx.screen).toBeUndefined();
  });

  it('what E leaves with nothing to do: the capitals, $FCA7, TU+1', () => {
    const su = setup({ side: 0 });
    const changed = changedBy(su.st, () => run(su));
    expect(changed).toEqual([...range(TU + 1, TU + 1), ...range(NA + 84, NA + 133), 0xfca7].sort((a, b) => a - b));
  });

  it('nothing is written below $C000 but by the screen calls listed (no $09 at the end)', () => {
    const su = setup({ screen: true });
    run(su);
    const pokes = su.log.filter((c) => c[0] === 'poke').map((c) => c[1]);
    expect(pokes).not.toContain(9);
  });
});

// =================================================================================================

describe('Part 3: the diplomats at work', () => {
  /** A computer Highlord: no waits, and with RX empty no draws but the missions'. */
  const hl = (o: SetupOpts, prep: (st: StateBlock) => void) => setup({ side: 0, computer: true, ...o }, prep);

  it('the roll, against the doc\'s formula term by term, over sides, allegiances, ratings and bonuses', () => {
    /** Part 3, steps 7 to 10, as the doc gives them (no drift: turn 8). */
    const model = (side: number, a: number, rating: number, bonus: number, r1: number, r2: number) => {
      const effect = a > 99 ? 200 - a : a;
      const p = fac(r1).mul(effect * (bonus + rating)).add(side * 100).st();
      const roll = fac(r2).mul(250).add(p).st();
      const shift = fac(250).divInto(roll).int().st();
      return Math.min(200, Math.max(0, a + shift * (1 - 2 * side)));
    };
    const rs = [0.0024999999, 0.2, 0.5, 0.75, 0.9, 0.99, 0.9975].map(rep);
    let k = 0;
    const seen = new Set<number>();
    for (const side of [0, 1]) {
      for (const a of [0, 1, 50, 98, 99, 100, 101, 150, 199, 200, 201]) {
        for (const rating of [0, 4, 9]) {
          for (const mod of [0, 1, 2]) {
            const r1 = rs[k % rs.length]!;
            const r2 = rs[(3 * k + 1) % rs.length]!;
            k++;
            const su = setup({ side, computer: true, modifier: mod, byKey: { mission: [r1, r2] } }, (st) => {
              setStatus(st, 9, side === 0 ? 0 : 1);
              diplomatAt(st, 18, rating, 4);
              setStatus(st, 4, 2);
              setAllegiance(st, 4, a);
            });
            run(su);
            const want = model(side, a, rating, mod === 1 + side ? 2 : 0, r1, r2);
            seen.add(want - Math.min(200, a));
            expect(allegianceOf(su.st, 4), `side ${side} a ${a} rating ${rating} mod ${mod}`).toBe(want);
          }
        }
      }
    }
    expect(seen.size).toBeGreaterThan(4);
  });

  it('FAC cases: the bonus of 2, the effect 200 − a, p\'s 100 × side, the 250s', () => {
    const one = (side: number, a: number, rating: number, mod: number, r1: number, r2: number) => {
      const su = setup({ side, computer: true, modifier: mod, byKey: { mission: [r1, r2] } }, (st) => {
        setStatus(st, 9, side === 0 ? 0 : 1);
        diplomatAt(st, 18, rating, 4);
        setStatus(st, 4, 2);
        setAllegiance(st, 4, a);
      });
      run(su);
      return allegianceOf(su.st, 4);
    };
    // Bonus 2 (not 3): p = 200 × 0.99 = 198, roll 198 + 50 = 248: no shift (300 × 0.99 would).
    expect(one(0, 100, 0, 1, rep(0.99), rep(0.2))).toBe(100);
    // 200 − a (not 201 − a): effect 50, p = 450 × 0.99 = 445.5, roll 495.5: shift 1 (459 would make 2).
    expect(one(0, 150, 9, 0, rep(0.99), rep(0.2))).toBe(151);
    // Whitestone's p starts at 100: 100 + 0 + 250 × 0.6 = 250: shift 1 (101 would not change it; 249 would).
    expect(one(1, 50, 0, 0, rep(0.5), exact(150, 250) )).toBe(49);
    expect(one(1, 50, 0, 0, rep(0.5), exact(149, 250))).toBe(50);
    // 200 at most, even from 201 (a stray allegiance): effect −1, p −0.5, roll about 124.5: no shift.
    expect(one(0, 201, 0, 1, rep(0.25), rep(0.5))).toBe(200);
  });

  it('diplomat 49 is the last tried; NA + 159 is not cleared', () => {
    const su = setup({ side: 0, computer: true }, (st) => {
      setStatus(st, 24, 0);
      diplomatAt(st, 49, 2, 30);
      st.poke(TU + 458 + 50, 25); // a 'diplomat 50', of the side if read
      st.poke(TU + 607 + 25, 0);
      st.poke(NA + 159, 77);
    });
    run(su);
    expect(su.st.peek(NA)).toBe(49);
    expect(su.st.peek(NA + 1)).not.toBe(50);
    expect(su.st.peek(NA + 159)).toBe(77);
  });

  it('the points are cleared, then each active diplomat adds its rating to its mission', () => {
    const su = hl({}, (st) => {
      for (let n = 0; n <= 24; n++) st.poke(NA + 134 + n, 77);
      setStatus(st, 4, 0);
      diplomatAt(st, 8, 5, 12);
      diplomatAt(st, 9, 3, 12, 3);
      diplomatAt(st, 10, 4, 1); // nation 5, conquered by the Highlord: not the Highlord's
    });
    run(su);
    for (let n = 0; n <= 24; n++) expect(su.st.peek(NA + 134 + n)).toBe(n === 12 ? 8 : 0);
  });

  it('the list: tens 2 or 3 only; the Highlord takes statuses 0 and 3, in diplomat order', () => {
    const su = hl({}, (st) => {
      setStatus(st, 0, 0);
      setStatus(st, 1, 3);
      setStatus(st, 2, 1);
      setStatus(st, 3, 2);
      for (let i = 0; i < 10; i++) diplomatAt(st, i, 1, 20);
      st.poke(TU + 458 + 1, 15); // tens 1
      st.poke(TU + 458 + 3, 41); // tens 4
      st.poke(TU + 458 + 2, 35); // tens 3
    });
    run(su);
    expect(range(0, 2).map((j) => su.st.peek(NA + j))).toEqual([0, 2, 0]);
  });

  it('Whitestone takes statuses 1 and 4', () => {
    const su = setup({ side: 1, computer: true }, (st) => {
      setStatus(st, 0, 0);
      setStatus(st, 1, 1);
      setStatus(st, 2, 3);
      setStatus(st, 3, 4);
      setStatus(st, 4, 2);
      for (let i = 0; i < 10; i++) diplomatAt(st, i, 1, 20);
    });
    run(su);
    expect(range(0, 3).map((j) => su.st.peek(NA + j))).toEqual([2, 3, 6, 7]);
  });

  /** A Highlord diplomat (8, of nation 4) with rating 5 on a mission to neutral nation 7. */
  const mission = (a: number, rnd: number[], o: SetupOpts = {}, rating = 5) =>
    hl({ rnd: rnd.map(rep), ...o }, (st) => {
      setStatus(st, 4, 0);
      neutral(st, 7, a);
      diplomatAt(st, 8, rating, 7);
    });

  it('the roll: p = 100 × side + effect × (bonus + rating) × RND, roll = p + 250 × RND, shift = INT(roll ÷ 250)', () => {
    const cases: [number, number, number][] = [[0.5, 0.5, 101], [0.9, 0.9, 102], [0.1, 0.1, 100], [0.99, 0.99, 102]];
    for (const [r1, r2, want] of cases) {
      const su = mission(100, [r1, r2]);
      run(su);
      expect(allegianceOf(su.st, 7)).toBe(want);
      expect(rnds(su)).toEqual([rep(r1), rep(r2)]);
    }
  });

  it('the shift up to 5: rating 9, bonus 2, effect 100', () => {
    const su = hl({ rnd: [rep(0.99), rep(0.99)], modifier: 1 }, (st) => {
      setStatus(st, 4, 0);
      neutral(st, 7, 100);
      diplomatAt(st, 8, 9, 7);
    });
    run(su);
    // 1100 × 0.99 = 1089, + 247.5 = 1336.5: shift 5.
    expect(allegianceOf(su.st, 7)).toBe(105);
  });

  it('the shift, FAC case: the stored roll is 250 where exact arithmetic gives just below', () => {
    const su = mission(100, [0.00024993751560487, 0.9995001249480993]);
    run(su);
    expect(allegianceOf(su.st, 7)).toBe(101);
  });

  it('the bonus: 2 when UN+28 is 1 + side', () => {
    for (const [mod, want] of [[1, 102], [2, 101], [0, 101]] as const) {
      const su = mission(100, [0.7, 0.1], { modifier: mod });
      run(su);
      expect(allegianceOf(su.st, 7)).toBe(want);
    }
  });

  it('the effect: 200 − a above 99, a otherwise', () => {
    // a = 120: effect 80, 400 × 0.9 + 125 = 485: shift 1.
    let su = mission(120, [0.9, 0.5]);
    run(su);
    expect(allegianceOf(su.st, 7)).toBe(121);
    // a = 99: effect 99, 495 × 0.99 + 5 = 495.05: shift 1 (505 would give 2).
    su = mission(99, [0.99, 0.02]);
    run(su);
    expect(allegianceOf(su.st, 7)).toBe(100);
    // a = 60: effect 60.
    su = mission(60, [0.9, 0.9]);
    run(su);
    expect(allegianceOf(su.st, 7)).toBe(61);
  });

  it('Whitestone lowers the allegiance, with 100 added to p', () => {
    const ws = (a: number, rnd: number[], o: SetupOpts = {}) =>
      setup({ side: 1, computer: true, rnd: rnd.map(rep), ...o }, (st) => {
        setStatus(st, 4, 1);
        neutral(st, 7, a);
        diplomatAt(st, 8, 5, 7);
      });
    // 100 + 500 × 0.5 + 250 × 0.5 = 475: shift 1.
    let su = ws(100, [0.5, 0.5], { hl: 1 });
    run(su);
    expect(allegianceOf(su.st, 7)).toBe(99);
    // 100 + 500 × 0.3 + 0 = 250: shift 1 (without the 100, 0).
    su = ws(100, [0.3, 0], { hl: 1 });
    run(su);
    expect(allegianceOf(su.st, 7)).toBe(99);
    // The clamp at 0: a = 0, effect 0, 100 + 175 = 275.
    su = ws(0, [0.5, 0.7], { hl: 1 });
    run(su);
    expect(allegianceOf(su.st, 7)).toBe(0);
  });

  it('the drift: −1 with a human Highlord, turn > 9, a < 110, in Whitestone\'s phase', () => {
    const ws = (a: number, o: SetupOpts) =>
      setup({ side: 1, ws: 1, rnd: [0, 0], ...o }, (st) => {
        setStatus(st, 4, 1);
        neutral(st, 7, a);
        diplomatAt(st, 8, 5, 7);
      });
    const cases: [number, SetupOpts, number][] = [
      [100, { turn: 10, hl: 0 }, 99],
      [100, { turn: 9, hl: 0 }, 100],
      [100, { turn: 10, hl: 1 }, 100],
      [109, { turn: 10, hl: 0 }, 108],
      [110, { turn: 10, hl: 0 }, 110],
      [100, { turn: 31, hl: 0 }, 99],
    ];
    for (const [a, o, want] of cases) {
      const su = ws(a, o);
      run(su);
      expect(allegianceOf(su.st, 7)).toBe(want);
    }
  });

  it('no drift in the Highlord\'s phase (a human Highlord, turn 10)', () => {
    const su = setup({ side: 0, rnd: [0, 0], turn: 10 }, (st) => {
      setStatus(st, 4, 0);
      neutral(st, 7, 100);
      diplomatAt(st, 8, 5, 7);
    });
    run(su, [...PLAYER_EXIT, ...DIPLOMATS_EXIT]);
    expect(allegianceOf(su.st, 7)).toBe(100);
  });

  it('an allegiance above 200 is clamped to 200', () => {
    const su = mission(250, [0, 0]);
    run(su);
    expect(allegianceOf(su.st, 7)).toBe(200);
  });

  it('each diplomat rolls in turn on the allegiance the one before left', () => {
    const su = hl({ rnd: [0.9, 0.9, 0.9, 0.9].map(rep) }, (st) => {
      setStatus(st, 4, 0);
      neutral(st, 7, 100);
      diplomatAt(st, 8, 5, 7);
      diplomatAt(st, 9, 5, 7);
    });
    run(su);
    // 100 → 102 (effect 100); then effect 98: 490 × 0.9 + 225 = 666: 2 → 104.
    expect(allegianceOf(su.st, 7)).toBe(104);
  });

  it('a mission to a nation not neutral: no roll, counted without a mission', () => {
    const su = hl({}, (st) => {
      setStatus(st, 4, 0);
      setStatus(st, 7, 1);
      neutral(st, 9, 100);
      diplomatAt(st, 8, 5, 7);
    });
    run(su);
    expect(of(su, 'rnd')).toEqual([]);
    expect(allegianceOf(su.st, 7)).toBe(100);
  });

  it('comparison mode: rndKey(diplomacy, turn, side, mission, i, mission), then two draws', () => {
    const su = hl({ keyed: true, rnd: [0.5, 0.5, 0.5, 0.5].map(rep), turn: 12 }, (st) => {
      setStatus(st, 4, 0);
      setStatus(st, 6, 3);
      neutral(st, 7, 100);
      neutral(st, 3, 100);
      diplomatAt(st, 8, 5, 7);
      diplomatAt(st, 12, 2, 3);
    });
    run(su);
    expect(keyed(su)).toEqual([
      ['rndKey', 'diplomacy', 12, 0, 'mission', 8, 7], ['rnd', rep(0.5)], ['rnd', rep(0.5)],
      ['rndKey', 'diplomacy', 12, 0, 'mission', 12, 3], ['rnd', rep(0.5)], ['rnd', rep(0.5)],
    ]);
  });
});

// =================================================================================================

describe('Parts 4 and 5: the neutral nations and their chances', () => {
  /** A computer side with neutral nation 4 (low 40, allegiance a), nothing else to do. */
  const one = (o: SetupOpts, a: number, prep?: (st: StateBlock) => void) =>
    setup({ computer: true, ...o }, (st) => {
      neutral(st, 4, a, 40);
      prep?.(st);
    });
  const chance0 = (su: Setup) => su.st.peek(NA + 60);

  it('the Highlord: low + allies × 3 + 10 × level − 30 − INT((200 − a) ÷ 5)', () => {
    let su = one({ side: 0 }, 150);
    run(su);
    expect(su.st.peek(NA + 36)).toBe(4);
    expect(chance0(su)).toBe(40 - 3 - 10);
    su = one({ side: 0, level: 5 }, 150);
    run(su);
    expect(chance0(su)).toBe(47);
    su = one({ side: 0, level: 1 }, 150);
    run(su);
    expect(chance0(su)).toBe(7);
    su = one({ side: 0 }, 145);
    run(su);
    expect(chance0(su)).toBe(26);
    su = one({ side: 0 }, 200);
    run(su);
    expect(chance0(su)).toBe(37);
  });

  it('allies: statuses 0 and 3 count, less one', () => {
    const su = one({ side: 0 }, 150, (st) => {
      setStatus(st, 0, 0);
      setStatus(st, 1, 0);
      setStatus(st, 2, 3);
      setStatus(st, 3, 1);
    });
    run(su);
    expect(chance0(su)).toBe(40 + 2 * 3 - 10);
  });

  it('Whitestone: 15 more after turn 15, the knight term, − INT(a ÷ 5)', () => {
    let su = one({ side: 1, turn: 15 }, 50);
    run(su);
    expect(chance0(su)).toBe(40 - 3 - 10);
    su = one({ side: 1, turn: 16 }, 50);
    run(su);
    expect(chance0(su)).toBe(40 + 15 - 3 - 10);
    su = one({ side: 1, turn: 31 }, 54);
    run(su);
    expect(chance0(su)).toBe(40 + 15 - 3 - 10);
    su = one({ side: 1, turn: 8 }, 55);
    run(su);
    expect(chance0(su)).toBe(40 - 3 - 11);
    // A knight nation (1) with three allies: 3 × (5 + 3).
    su = setup({ side: 1, computer: true }, (st) => {
      neutral(st, 1, 50, 40);
      setStatus(st, 5, 0);
      setStatus(st, 6, 3);
      setStatus(st, 7, 0);
      setStatus(st, 8, 0);
    });
    run(su);
    expect(chance0(su)).toBe(40 + 3 * 8 - 10);
  });

  it('Whitestone\'s knight nations: 1, 3, 14 and 19, not 13 or 15', () => {
    for (const n of [3, 13, 14, 15, 19]) {
      const su = setup({ side: 1, computer: true }, (st) => {
        neutral(st, n, 50, 40);
        setStatus(st, 5, 0);
        setStatus(st, 6, 0);
      });
      run(su);
      expect(chance0(su), `nation ${n}`).toBe(40 + ([3, 14, 19].includes(n) ? 8 : 3) - 10);
    }
  });

  it('nation 24 counts among the allies; nation 25 is never listed', () => {
    const su = one({ side: 0 }, 150, (st) => {
      setStatus(st, 24, 0);
      setStatus(st, 23, 0);
      st.poke(TU + 607 + 25, 100 + 40); // status 2 if read
    });
    run(su);
    expect(chance0(su)).toBe(40 + 3 - 10);
    expect(su.st.peek(NA + 37)).not.toBe(25);
  });

  it('INT((200 − a) ÷ 5) at a of 196 is 0; the clamps at 5 and 100 (4 and 101 are clamped)', () => {
    let su = one({ side: 0 }, 196);
    run(su);
    expect(chance0(su)).toBe(40 - 3 - 0);
    // 4: low 7 − 3, clamped to 5.
    su = setup({ side: 0, computer: true }, (st) => neutral(st, 4, 200, 7));
    run(su);
    expect(su.st.peek(NA + 60)).toBe(5);
    // 101: low 22 + 3 × 23 (24 allies less one) + 10 (level 4), clamped to 100.
    su = setup({ side: 0, computer: true, level: 4 }, (st) => {
      neutral(st, 4, 200, 22);
      for (const n of [0, 1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24]) setStatus(st, n, 0);
    });
    run(su);
    expect(su.st.peek(NA + 60)).toBe(100);
  });

  it('the Highlord gets no knight term', () => {
    const su = setup({ side: 0, computer: true }, (st) => {
      neutral(st, 14, 150, 40);
      setStatus(st, 5, 0);
      setStatus(st, 6, 0);
    });
    run(su);
    expect(chance0(su)).toBe(40 + 3 - 10);
  });

  it('near: the first unit found within 14 of the capital, INT((massed + 40 − 5 × INT((dist + 1) ÷ 2)) ÷ 2)', () => {
    const [x0, y0] = capital(4);
    const at = (dx: number, dy: number) =>
      one({ side: 0, search: (p) => (p.range === 15 ? [{ slot: 3, distance: 0 }, { slot: 4, distance: 0 }] : []) }, 150, (st) => {
        unit(st, 100, { owner: 0, slot: 3, at: [x0 + dx, y0 + dy] });
        unit(st, 101, { owner: 0, slot: 4, at: [x0, y0] });
      });
    const want: [number, number, number][] = [[2, -1, 17], [-3, 2, 15], [0, 0, 20], [-5, 4, 12], [1, 0, 17]];
    for (const [dx, dy, near] of want) {
      const su = at(dx, dy);
      run(su);
      expect(chance0(su)).toBe(27 + near);
    }
  });

  it('the search at each capital: range 15, from (x, y), the Highlord\'s units', () => {
    const su = setup({ side: 0, computer: true }, (st) => {
      neutral(st, 4, 150);
      neutral(st, 20, 150);
    });
    run(su);
    expect(su.searches).toEqual([
      { originSlot: 255, originSide: 1, targetSide: 0, x: 18, y: 17, budget: 99, facing: 0, arcTest: 128, range: 15, defaultHeight: 5, stopAtFirst: 0 },
      { originSlot: 255, originSide: 1, targetSide: 0, x: 25, y: 43, budget: 99, facing: 0, arcTest: 128, range: 15, defaultHeight: 5, stopAtFirst: 0 },
    ]);
  });

  it("massed: in Whitestone's phase, more than 7 of the Highlord's units within 18 of (16, 20) add 20 to near", () => {
    const [x0, y0] = capital(4);
    const ws = (n: number) =>
      one({ side: 1, search: (p) => (p.range === 19 ? Array.from({ length: n }, (_, i) => ({ slot: i, distance: 1 })) : [{ slot: 3, distance: 0 }]) }, 50, (st) => {
        unit(st, 100, { owner: 0, slot: 3, at: [x0 + 2, y0] });
      });
    // At the capital itself: INT((20 + 40) ÷ 2) = 30 (19 would make 29).
    const ws0 = one({ side: 1, search: (p) => (p.range === 19 ? Array.from({ length: 8 }, (_, i) => ({ slot: i, distance: 1 })) : [{ slot: 3, distance: 0 }]) }, 50, (st) => {
      unit(st, 100, { owner: 0, slot: 3, at: [x0, y0] });
    });
    run(ws0);
    expect(chance0(ws0)).toBe(27 + 30);
    let su = ws(8);
    run(su);
    expect(su.searches[0]).toEqual({ originSlot: 255, originSide: 1, targetSide: 0, x: 16, y: 20, budget: 99, facing: 0, arcTest: 128, range: 19, defaultHeight: 5, stopAtFirst: 0 });
    expect(chance0(su)).toBe(27 + Math.floor((20 + 35) / 2));
    su = ws(7);
    run(su);
    expect(chance0(su)).toBe(27 + 17);
  });

  it("no massed search in the Highlord's phase", () => {
    const su = one({ side: 0 }, 150);
    run(su);
    expect(su.searches.map((p) => p.range)).toEqual([15]);
  });

  it('clamped to 5 and 100', () => {
    let su = one({ side: 0, level: 1 }, 100, (st) => neutral(st, 4, 100, 0));
    run(su);
    expect(chance0(su)).toBe(5);
    su = one({ side: 0, level: 5 }, 200, (st) => {
      neutral(st, 4, 200, 49);
      for (let n = 10; n < 25; n++) setStatus(st, n, 0);
    });
    run(su);
    expect(chance0(su)).toBe(100);
    // Exactly 5 stays 5 (40 − 3 − 30 − 2 = 5).
    su = one({ side: 0, level: 0 }, 190);
    run(su);
    expect(chance0(su)).toBe(5);
  });

  it('the lists: NA + 36 + j the nations, NA + 60 + j the chances, in nation order', () => {
    const su = setup({ side: 0, computer: true }, (st) => {
      neutral(st, 2, 150, 20);
      neutral(st, 9, 200, 30);
      neutral(st, 21, 180, 10);
    });
    run(su);
    expect([0, 1, 2].map((j) => su.st.peek(NA + 36 + j))).toEqual([2, 9, 21]);
    expect([0, 1, 2].map((j) => su.st.peek(NA + 60 + j))).toEqual([7, 27, 5]);
  });
});

// =================================================================================================

describe('Part 6: the status screen', () => {
  const human = (a: number[], chances: number[] | undefined, o: SetupOpts = {}) =>
    setup({ side: 0, screen: true, ...o }, (st) => {
      a.forEach((v, j) => neutral(st, j, v, 40));
    });

  it('the heading, the three boxes, the inner window, and each neutral\'s line (AG, AL, DR)', () => {
    const su = human([150, 20], undefined);
    run(su, []);
    const ch0 = su.st.peek(NA + 60);
    const ch1 = su.st.peek(NA + 61);
    const al = (c: number) => ['L', 'M', 'H'][(c > 30 ? 1 : 0) + (c > 70 ? 1 : 0)]!;
    expect(has(su.log, [
      ['home'], ['call', 3528], ...statusHead, ['inverse'], ...neutralLine(0, 0, 7, al(ch0), 0), ...neutralLine(1, 1, 2, al(ch1), 0), ...panel(0),
    ])).toBe(true);
  });

  it('AG: the 1–9 display at each boundary', () => {
    const bounds: [number, number][] = [
      [0, 1], [19, 1], [20, 2], [39, 2], [40, 3], [59, 3], [60, 4], [89, 4], [90, 5], [109, 5],
      [110, 6], [139, 6], [140, 7], [159, 7], [160, 8], [179, 8], [180, 9], [200, 9],
    ];
    const su = setup({ side: 0, screen: true }, (st) => {
      bounds.forEach(([a], j) => neutral(st, j, a));
    });
    run(su, []);
    const ags = su.log.filter((c) => c[0] === 'num').map((c) => c[1]);
    expect(ags.filter((_, i) => i % 2 === 0)).toEqual(bounds.map(([, ag]) => ag));
  });

  it('AL: L up to 30, M to 70, H above; DR the points', () => {
    const su = setup({ side: 0, screen: true }, (st) => {
      neutral(st, 0, 200, 0);
      neutral(st, 1, 200, 1);
      neutral(st, 2, 200, 40);
      neutral(st, 3, 200, 41);
      neutral(st, 5, 200, 49);
      setStatus(st, 9, 0);
      diplomatAt(st, 18, 4, 2);
      diplomatAt(st, 19, 3, 2);
    });
    run(su, []);
    // Chances: low − 3 + 0 − 0: −3, −2 → 5; 37; 38; 46. With 1 ally (−1 + 1 = 0 allies): low + 0.
    const ch = [0, 1, 2, 3, 4].map((j) => su.st.peek(NA + 60 + j));
    expect(ch).toEqual([5, 5, 40, 41, 49]);
    const lines = su.log.filter((c) => c[0] === 'print' && (c[1] === 'L' || c[1] === 'M' || c[1] === 'H')).map((c) => c[1]);
    expect(lines).toEqual(['L', 'L', 'M', 'M', 'M']);
    const nums = su.log.filter((c) => c[0] === 'num').map((c) => c[1]);
    expect(nums.filter((_, i) => i % 2 === 1)).toEqual([0, 0, 7, 0, 0]);
  });

  it('AL at 30/31 and 70/71', () => {
    const su = setup({ side: 0, screen: true, level: 3 }, (st) => {
      setStatus(st, 9, 0);
      neutral(st, 0, 200, 30);
      neutral(st, 1, 200, 31);
      neutral(st, 2, 200, 10);
      neutral(st, 3, 200, 11);
      st.poke(UN + 27, 7); // +40
    });
    run(su, []);
    expect([0, 1, 2, 3].map((j) => su.st.peek(NA + 60 + j))).toEqual([70, 71, 50, 51]);
    const lines = su.log.filter((c) => c[0] === 'print' && (c[1] === 'L' || c[1] === 'M' || c[1] === 'H')).map((c) => c[1]);
    expect(lines).toEqual(['M', 'H', 'M', 'M']);
  });

  it('AL at 30/31', () => {
    const su = setup({ side: 0, screen: true }, (st) => {
      setStatus(st, 9, 0);
      neutral(st, 0, 200, 30);
      neutral(st, 1, 200, 31);
    });
    run(su, []);
    const lines = su.log.filter((c) => c[0] === 'print' && (c[1] === 'L' || c[1] === 'M' || c[1] === 'H')).map((c) => c[1]);
    expect(lines).toEqual(['L', 'M']);
  });

  it('headless: drawBox 39 three times for the status screen', () => {
    const su = setup({ side: 0 }, (st) => neutral(st, 0, 150));
    const pokes: number[] = [];
    const orig = su.st.poke.bind(su.st);
    su.st.poke = (a: number, v: number) => {
      if (a === 0xfca7) pokes.push(v);
      orig(a, v);
    };
    run(su, []);
    expect(pokes).toEqual([39, 30, 39, 39, 39]);
  });
});

// =================================================================================================

describe('Part 7: the alliance menus (a human side)', () => {
  const human = (o: SetupOpts = {}, prep?: (st: StateBlock) => void) =>
    setup({ side: 0, ...o }, (st) => {
      for (let n = 0; n < 5; n++) neutral(st, n, 150, 40);
      prep?.(st);
    });

  it('the PLAYER wait, no side; ← → move, ↓ ↑ M I leave it, other keys are ignored with a poll each', () => {
    const su = human();
    const r = run(su, [RIGHT, KEY_K, DOWN, UP, KEY_M, KEY_I, KEY_A, LEFT, KEY_J, LEFT]);
    expect(json(r.waits)).toEqual([
      menuW('PLAYER', 0), menuW('PLAYER', 1), menuW('PLAYER', 2), menuW('PLAYER', 2), menuW('PLAYER', 2), menuW('PLAYER', 2),
      menuW('PLAYER', 2), menuW('PLAYER', 2), menuW('PLAYER', 1), menuW('PLAYER', 0), menuW('PLAYER', 0),
    ]);
    expect(of(su, 'poll')).toHaveLength(11);
    expect(r.waits.every((w) => !('side' in w))).toBe(true);
  });

  it('→ past EXIT (3) is refused', () => {
    const su = human();
    const r = run(su, [RIGHT, RIGHT, RIGHT, RIGHT]);
    expect(json(r.waits).slice(-2)).toEqual([menuW('PLAYER', 3), menuW('PLAYER', 3)]);
  });

  it('EXIT: on to the diplomat menus (none: the end)', () => {
    const su = human();
    const r = run(su, PLAYER_EXIT);
    expect(r.next).toBe(23);
    expect(of(su, 'rnd')).toEqual([]);
  });

  it('the panel and its items, with a screen; the two items redrawn after an arrow', () => {
    const su = human({ screen: true });
    run(su, [RIGHT, DOWN]);
    expect(has(su.log, [...panel(0), ...items(4, 0, playerItem), ...redraw(playerItem, 0, 1), ...redraw(playerItem, 1, 1)])).toBe(true);
  });

  it('COUNTRY: the list prompt, the country keys (±1, ±2 in two columns), then the panel with ALLY', () => {
    const su = human({ screen: true });
    const r = run(su, [SP, DOWN, RIGHT, UP, LEFT, LEFT, DOWN, DOWN, DOWN, SP]);
    expect(json(r.waits)).toEqual([
      menuW('PLAYER', 0), menuW('COUNTRY', 0), menuW('COUNTRY', 2), menuW('COUNTRY', 3), menuW('COUNTRY', 1), menuW('COUNTRY', 0),
      menuW('COUNTRY', 0), menuW('COUNTRY', 2), menuW('COUNTRY', 4), menuW('COUNTRY', 4), menuW('PLAYER', 1),
    ]);
    expect(has(su.log, [...items(4, 0, playerItem), ...blank(20, 23), ...listPrompt(20)])).toBe(true);
    // The old line, inverse, the new line, normal.
    const line = (j: number) => {
      const n = j;
      const a = 150;
      return neutralLine(j, n, a > 139 ? 7 : 6, ['L', 'M', 'H'][(su.st.peek(NA + 60 + j) > 30 ? 1 : 0) + (su.st.peek(NA + 60 + j) > 70 ? 1 : 0)]!, 0);
    };
    expect(has(su.log, [...line(0), ['inverse'], ...line(2), ['normal']])).toBe(true);
    expect(has(su.log, [...line(4), ['inverse'], ...line(4), ['normal'], ...panel(0), ...items(4, 1, playerItem)])).toBe(true);
  });

  it('the country list with one neutral: no move at all', () => {
    const su = setup({ side: 0 }, (st) => neutral(st, 3, 150));
    const r = run(su, [SP, RIGHT, LEFT, DOWN]);
    expect(json(r.waits).slice(1)).toEqual([menuW('COUNTRY', 0), menuW('COUNTRY', 0), menuW('COUNTRY', 0), menuW('COUNTRY', 0)]);
  });

  it('MAP: the cursor from (41, 21) for the Highlord, (24, 20) for Whitestone; then the screen again with ALLY', () => {
    let su = human({ screen: true });
    let r = run(su, [RIGHT, RIGHT, SP, SP]);
    expect(json(r.waits).slice(-2)).toEqual([cursorW(41, 21), menuW('PLAYER', 1)]);
    expect(has(su.log, [
      ...whole, ...settings, ...centred(41, 21), ...cursorAt(41, 21), ...cursorPrompt, ...bottom(),
    ])).toBe(true);
    expect(has(su.log, [['home'], ['call', 3528], ...statusHead])).toBe(true);
    su = setup({ side: 1, screen: true }, (st) => neutral(st, 2, 50));
    r = run(su, [RIGHT, RIGHT, SP]);
    expect(json(r.waits).slice(-1)).toEqual([cursorW(24, 20)]);
  });

  it('MAP headless: the same waits; the cursor moves by the 20 keys and stops at the map', () => {
    const su = human();
    const keys = [RIGHT, RIGHT, SP, 73, 11, 56, 79, 57, 75, 21, 54, 44, 51, 77, 10, 50, 78, 49, 74, 8, 52, 85, 55, KEY_A];
    const r = run(su, keys);
    const path = json(r.waits).slice(3).map((w) => [(w as { x: number }).x, (w as { y: number }).y]);
    expect(path).toEqual([
      [41, 21], [41, 20], [41, 19], [41, 18], [42, 17], [43, 16], [44, 16], [45, 16], [46, 16], [47, 17], [48, 18],
      [48, 19], [48, 20], [48, 21], [47, 22], [46, 23], [45, 23], [44, 23], [43, 23], [42, 22], [41, 21], [41, 21],
    ]);
  });

  it('the cursor refuses a step off the map, nothing drawn; with a screen each step draws', () => {
    const su = human({ screen: true }, (st) => {
      terrainAt(st, 41, 20, 3);
      country(st, 6, 41, 41, 0, 47);
    });
    su.ctx.tables.maxY = 21;
    run(su, [RIGHT, RIGHT, SP, 77, 73]);
    expect(has(su.log, [['poke', 8, 41], ['poke', 9, 21], ['poke', 235, 255], ['poke', 804, 1], ['poke', 799, 0], ['map.moveCursor'], ...bottom(3, 6)])).toBe(true);
    expect(su.log.filter((c) => c[0] === 'map.moveCursor')).toHaveLength(1);
  });

  it('at the edges: x 0 and y 0 refuse W and N; x = maxX and y = maxY refuse E and S', () => {
    const su = human();
    su.ctx.tables.maxX = 41;
    su.ctx.tables.maxY = 21;
    const r = run(su, [RIGHT, RIGHT, SP, 75, 77, 79, 51]);
    expect(json(r.waits).slice(3).map((w) => [(w as { x: number }).x, (w as { y: number }).y])).toEqual([[41, 21], [41, 21], [41, 21], [41, 21], [41, 21]]);
    const su2 = setup({ side: 1 }, (st) => neutral(st, 2, 50));
    su2.ctx.tables.maxX = 69;
    // From (24, 20): 24 steps W to 0, then W refused.
    const r2 = run(su2, [RIGHT, RIGHT, SP, ...Array(25).fill(KEY_J), ...Array(21).fill(KEY_I), 85]);
    const ws = json(r2.waits).slice(3).map((w) => [(w as { x: number }).x, (w as { y: number }).y]);
    expect(ws[24]).toEqual([0, 20]);
    expect(ws[25]).toEqual([0, 20]);
    expect(ws[45]).toEqual([0, 0]);
    expect(ws[46]).toEqual([0, 0]);
    expect(ws[47]).toEqual([0, 0]);
  });

  it('ALLY WITH …?: its line, YES/NO with all the items redrawn; NO back to the panel with COUNTRY', () => {
    const su = human({ screen: true });
    const r = run(su, [RIGHT, SP, RIGHT, LEFT, SP]);
    expect(json(r.waits)).toEqual([menuW('PLAYER', 0), menuW('PLAYER', 1), menuW('ALLY', 0), menuW('ALLY', 1), menuW('ALLY', 0), menuW('PLAYER', 0)]);
    const yn = yesNo(20, 24, 4);
    expect(has(su.log, [
      ...blank(20, 23), ['vtab', 20], ['htab', 2], ['print', 'ALLY WITH '], ...nationName(0), ['print', '?'],
      ...items(2, 0, yn), ...items(2, 1, yn), ...items(2, 0, yn), ...panel(0), ...items(4, 0, playerItem),
    ])).toBe(true);
  });

  it('after MAP, the whole screen again (home, call 3528, the status screen), ALLY chosen', () => {
    const su = human({ screen: true });
    const r = run(su, [RIGHT, RIGHT, SP, SP]);
    expect(json(r.waits).slice(-1)).toEqual([menuW('PLAYER', 1)]);
    expect(count(su.log, statusHead)).toBe(2);
  });

  it('ALLY WITH: rows 20 to 23 blanked (not 19), the question; up and down leave the item', () => {
    let su = human({ screen: true });
    run(su, [RIGHT, SP]);
    expect(has(su.log, [['print', 'T1'], ['normal'], ...blank(20, 23), ['vtab', 20], ['htab', 2], ['print', 'ALLY WITH ']])).toBe(true);
    su = human();
    const r = run(su, [RIGHT, SP, DOWN]);
    expect(json(r.waits).slice(-2)).toEqual([menuW('ALLY', 0), menuW('ALLY', 0)]);
  });

  it('the attempt is on the nation selected', () => {
    const su = human({ rnd: [exact(99)] }, (st) => neutral(st, 3, 109));
    const r = run(su, [SP, RIGHT, RIGHT, RIGHT, SP, ...ALLY_YES.slice(1)]);
    // Nation 3 is misaligned (109): no roll, back to the panel.
    expect(json(r.waits).slice(-1)).toEqual([menuW('PLAYER', 0)]);
    expect(of(su, 'rnd')).toEqual([]);
  });
});

// =================================================================================================

describe('Part 8: the alliance roll', () => {
  /** Nation 4 neutral at allegiance a, low 40: the Highlord's chance 27 (a 150). */
  const try4 = (side: number, a: number, rnd: number[], o: SetupOpts = {}) =>
    setup({ side, rnd, ...o }, (st) => {
      neutral(st, 4, a, 40);
    });

  it('aligned: the Highlord above 109, Whitestone below 90; otherwise COUNTRY ALIGNED TOWARDS ENEMY., no roll, the panel with COUNTRY', () => {
    for (const [side, a, aligned] of [[0, 110, true], [0, 109, false], [1, 89, true], [1, 90, false], [0, 50, false], [1, 150, false]] as const) {
      const su = try4(side, a, [exact(99)], { screen: true });
      const r = run(su, ALLY_YES);
      if (aligned) {
        expect(of(su, 'rnd')).toHaveLength(1);
        expect(su.log.some((c) => c[0] === 'print' && c[1] === 'COUNTRY ALIGNED TOWARDS ENEMY.')).toBe(false);
      } else {
        expect(of(su, 'rnd')).toEqual([]);
        expect(json(r.waits).slice(-1)).toEqual([menuW('PLAYER', 0)]);
        expect(has(su.log, [['vtab', 22], ['htab', 2], ['print', 'COUNTRY ALIGNED TOWARDS ENEMY.'], ['normal'], pauseOf(), ...panel(side)])).toBe(true);
      }
    }
  });

  it('the roll: made if chance + event > 100 × RND stored (the FAC boundary)', () => {
    // 0.2685: 100 × RND 26.85 (made), where 101 × RND would be 27.12.
    for (const [r, made] of [[exact(27), false], [exact(26), true], [R(26), true], [R(27), false], [rep(0.2685), true]] as const) {
      const su = try4(0, 150, [r]);
      run(su, ALLY_YES);
      expect(su.st.peek(NA + 60)).toBe(27);
      expect(statusOf(su.st, 4)).toBe(made ? 0 : 2);
    }
  });

  it('a computer side\'s failed roll prints nothing', () => {
    const su = setup({ side: 0, computer: true, screen: true, keyed: true, byKey: { choose: [R(0)], alliance: [R(99)] } }, (st) => {
      neutral(st, 4, 150, 40);
      st.poke(RX, 4);
    });
    run(su);
    expect(statusOf(su.st, 4)).toBe(2);
    expect(su.log.some((c) => c[0] === 'print' && c[1] === 'ALLIANCE FAILED!!')).toBe(false);
  });

  it('up and down in the PLAYER menu leave the item (step 4, past the last item)', () => {
    const su = try4(0, 150, []);
    const r = run(su, [DOWN, RIGHT, DOWN, UP]);
    expect(json(r.waits)).toEqual([menuW('PLAYER', 0), menuW('PLAYER', 0), menuW('PLAYER', 1), menuW('PLAYER', 1), menuW('PLAYER', 1)]);
  });

  it('the event: 30 more when UN+28 is 1 + side', () => {
    for (const [mod, r, made] of [[1, exact(56), true], [1, exact(57), false], [2, exact(56), false]] as const) {
      const su = try4(0, 150, [r], { modifier: mod });
      run(su, ALLY_YES);
      expect(statusOf(su.st, 4)).toBe(made ? 0 : 2);
    }
    // Whitestone: UN+28 = 2.
    const su = setup({ side: 1, rnd: [exact(56)], modifier: 2 }, (st) => neutral(st, 4, 50, 40));
    run(su, ALLY_YES);
    expect(su.st.peek(NA + 60)).toBe(27);
    expect(statusOf(su.st, 4)).toBe(1);
  });

  it('made: the status byte becomes low + 50 × side; then DEPLOY (no unit), and with no neutral left the end', () => {
    let su = try4(0, 150, [R(10)]);
    let r = run(su, [...ALLY_YES, ...DEPLOY_EXIT]);
    expect(su.st.peek(TU + 607 + 4)).toBe(40);
    // No neutral nation left: E ends after DEPLOY.
    expect(json(r.waits).slice(-2)).toEqual([deployW(0, 0), deployW(1, 0)]);
    expect(r.next).toBe(23);
    su = setup({ side: 1, rnd: [R(10)] }, (st) => neutral(st, 4, 50, 33));
    r = run(su, [...ALLY_YES, ...DEPLOY_EXIT]);
    expect(su.st.peek(TU + 607 + 4)).toBe(83);
    expect(json(r.waits).slice(-2)).toEqual([deployW(0, 1), deployW(1, 1)]);
    expect(r.next).toBe(19);
  });

  it('failed: ALLIANCE FAILED!! in inverse, the pause, then the diplomat menus', () => {
    const su = try4(0, 150, [R(90)], { screen: true, delay: 4 });
    const r = run(su, ALLY_YES);
    expect(r.next).toBe(23);
    expect(has(su.log, [['vtab', 22], ['htab', 2], ['inverse'], ['print', 'ALLIANCE FAILED!!'], ['normal'], pauseOf(4), ['home'], ['call', 3528]])).toBe(true);
    expect(statusOf(su.st, 4)).toBe(2);
  });

  it('one roll per E: after a failure the diplomat menus, no second attempt', () => {
    const su = try4(0, 150, [R(90)], {}, );
    const su2 = setup({ side: 0, rnd: [R(90)] }, (st) => {
      neutral(st, 4, 150, 40);
      setStatus(st, 9, 0);
      diplomatAt(st, 18, 3, 4);
    });
    const r = run(su2, ALLY_YES);
    expect(json(r.waits).slice(-1)).toEqual([menuW('DIPLOMATS', 0)]);
    void su;
  });

  it('comparison mode: rndKey(diplomacy, turn, side, alliance, nation), then one draw', () => {
    const su = setup({ side: 1, turn: 22, keyed: true, rnd: [R(90)] }, (st) => neutral(st, 4, 50, 40));
    run(su, ALLY_YES);
    expect(su.ev.filter((e) => e[0] === 'rndKey' || e[0] === 'rnd')).toEqual([['rndKey', 'diplomacy', 22, 1, 'alliance', 4], ['rnd', R(90)]]);
  });
});

// =================================================================================================

describe('Part 9: the computer\'s choice of an alliance', () => {
  /** A computer Highlord with neutral nations [n, allegiance, low] and the strategy list. */
  const cpu = (neutrals: [number, number, number][], list: number[], o: SetupOpts = {}, prep?: (st: StateBlock) => void) =>
    setup({ side: 0, computer: true, keyed: true, ...o }, (st) => {
      for (const [n, a, low] of neutrals) neutral(st, n, a, low);
      list.forEach((n, i) => st.poke(RX + i, n));
      prep?.(st);
    });
  const tried = (su: Setup) => su.ev.filter((e) => e[0] === 'rndKey' && (e[4] === 'choose' || e[4] === 'alliance')).map((e) => e.slice(4));

  it('the candidates: TU + 222 on, the first 20 places, 255 crossed out; the best chance is tried', () => {
    const su = cpu([[2, 150, 20], [4, 150, 45], [6, 100, 49]], [4], { rnd: [R(10), R(95)] });
    run(su);
    expect(range(0, 19).map((j) => su.st.peek(TU + 222 + j))).toEqual([255, 255, 2, ...Array(17).fill(255)]);
    expect(tried(su)).toEqual([['choose', 4], ['alliance', 4]]);
  });

  it('a candidate needs an allegiance of 110 or more', () => {
    let su = cpu([[4, 110, 45]], [4], { rnd: [R(10), R(95)] });
    run(su);
    expect(tried(su)).toEqual([['choose', 4], ['alliance', 4]]);
    su = cpu([[4, 109, 45]], [4], { rnd: [R(10), R(95)] });
    run(su);
    expect(tried(su)).toEqual([]);
  });

  it('the roll is on the best candidate\'s place (its chance, NA + 60 + bestIdx)', () => {
    // 2 (place 0): chance 5, not a candidate; 4 (place 1): chance 32. 20 < 32 but not < 5.
    const su = cpu([[2, 100, 10], [4, 150, 45]], [4], { rnd: [R(10), R(20)] });
    run(su);
    expect(su.st.peek(NA + 60)).toBe(5);
    expect(statusOf(su.st, 4)).toBe(0);
  });

  it('the 21st neutral nation is never a candidate, even the only one', () => {
    const su = cpu(Array.from({ length: 21 }, (_, n) => [n, n === 20 ? 150 : 100, 40] as [number, number, number]), [20], { rnd: [R(10), R(10)] },
      (st) => st.poke(TU + 242, 0));
    run(su);
    expect(tried(su)).toEqual([]);
    expect(su.st.peek(TU + 242)).toBe(0);
  });

  it('more than 20 neutral nations: only the first 20 are candidates', () => {
    const su = cpu(Array.from({ length: 22 }, (_, n) => [n, 100, 40] as [number, number, number]), []);
    run(su);
    expect(range(0, 19).map((j) => su.st.peek(TU + 222 + j))).toEqual(range(0, 19));
  });

  it("the list's nation is the best: 90% (r1 < 90), certain on turn 1", () => {
    for (const [turn, r1, chosen] of [[8, exact(89), true], [8, exact(90), false], [1, exact(95), true], [2, exact(95), false]] as const) {
      const su = cpu([[4, 150, 45], [2, 150, 20]], [4], { turn, rnd: [r1, R(95), R(95)] });
      run(su);
      // Either way the list runs out and the first scan's best (4) is tried.
      expect(tried(su)).toEqual(chosen ? [['choose', 4], ['alliance', 4]] : [['choose', 4], ['alliance', 4]]);
      expect(rnds(su)).toHaveLength(chosen ? 2 : 3);
    }
  });

  it('r1 is 100 × RND stored (89.5 is below 90)', () => {
    const su = cpu([[4, 150, 45], [2, 150, 20]], [4], { rnd: [rep(0.895), R(95), R(95)] });
    run(su);
    expect(rnds(su)).toHaveLength(2);
  });

  it('the choice keys: (\'diplomacy\', turn, side, \'choose\', nation) then (\'diplomacy\', turn, side, \'alliance\', nation)', () => {
    const su = cpu([[4, 150, 45]], [4], { rnd: [R(10), R(95)] });
    run(su);
    expect(su.ev.filter((e) => e[0] === 'rndKey')).toEqual([
      ['rndKey', 'diplomacy', 8, 0, 'choose', 4], ['rndKey', 'diplomacy', 8, 0, 'alliance', 4],
    ]);
  });

  it('the r2 branch tries the best candidate at its own place (selected = bestIdx)', () => {
    // List: 2 (place 0, chance 17), not the best; the best is 4 (place 1, chance 42). 30 < 42, not < 17.
    const su = cpu([[2, 150, 20], [4, 150, 45]], [2], { rnd: [R(95), R(5), R(30)] });
    run(su);
    expect(tried(su)).toEqual([['choose', 2], ['alliance', 4]]);
    expect(statusOf(su.st, 4)).toBe(0);
  });

  it('the list run out: the first scan\'s best at its own place (selected = firstIdx)', () => {
    // 2 (place 0, chance 5): not a candidate; 4 (place 1, chance 32). 20 < 32, not < 5.
    const su = cpu([[2, 100, 10], [4, 150, 45]], [], { rnd: [R(20)] });
    run(su);
    expect(tried(su)).toEqual([['alliance', 4]]);
    expect(statusOf(su.st, 4)).toBe(0);
  });

  it('nation 24 in the list is a nation (above 24 ends it)', () => {
    const su = cpu([[24, 150, 45]], [24], { rnd: [R(10), R(95)] });
    run(su);
    expect(tried(su)).toEqual([['choose', 24], ['alliance', 24]]);
  });

  it("the list's nation is not the best: 70% (r2 < 70), certain on turn 1; else a new scan", () => {
    // Neutral 2 (chance 17) on the list; candidates 4 (42) and 6 (37).
    const mk = (turn: number, r2: number) =>
      cpu([[2, 150, 20], [4, 150, 45], [6, 150, 40]], [2, 2], { turn, rnd: [R(5), r2, R(5), R(5), R(5)] });
    let su = mk(8, exact(69));
    run(su);
    expect(tried(su)).toEqual([['choose', 2], ['alliance', 4]]);
    su = mk(8, exact(70));
    run(su);
    // The second scan's best is 6: the list's next entry (2) gates it.
    expect(tried(su)).toEqual([['choose', 2], ['choose', 2], ['alliance', 6]]);
    su = mk(1, exact(109));
    run(su);
    expect(tried(su)).toEqual([['choose', 2], ['alliance', 4]]);
    su = mk(1, exact(110));
    run(su);
    expect(tried(su)).toEqual([['choose', 2], ['choose', 2], ['alliance', 6]]);
  });

  it('the list runs out: the first scan\'s best is tried, with no more draws; no candidate, nothing', () => {
    let su = cpu([[4, 150, 35], [6, 150, 40]], [9, 30]);
    run(su);
    expect(tried(su)).toEqual([['alliance', 6]]);
    expect(su.st.peek(NA + 60 + 1)).toBe(27);
    // No candidate (all below 110): no draw, no roll.
    su = cpu([[4, 109, 45]], [4]);
    run(su);
    expect(tried(su)).toEqual([]);
    expect(rnds(su)).toEqual([]);
  });

  it('list entries not neutral are passed over; the 24th entry (RX+23) is never read', () => {
    const ent = (k: number) => [...Array(k).fill(3), 4];
    let su = cpu([[4, 150, 45]], ent(22), { rnd: [R(95), R(95)] }, (st) => setStatus(st, 3, 0));
    run(su);
    expect(tried(su)).toEqual([['choose', 4], ['alliance', 4]]);
    su = cpu([[4, 150, 45]], ent(23), {}, (st) => setStatus(st, 3, 0));
    run(su);
    expect(tried(su)).toEqual([['alliance', 4]]);
  });

  it('an entry above 24 ends the list', () => {
    const su = cpu([[4, 150, 45]], [25, 4]);
    run(su);
    expect(tried(su)).toEqual([['alliance', 4]]);
  });

  it('a scan crosses out each better candidate at once (the first, 255, even if a better follows)', () => {
    // 2 (27) then 4 (32): both crossed out; 6 (22) not. The second scan finds 6, which the
    // list's 2 does not take; the third finds none: the first scan's best, 4.
    const su = cpu([[2, 150, 40], [4, 150, 45], [6, 150, 35]], [2, 2, 2], { rnd: [R(5), R(95), R(5), R(95), R(5)] });
    run(su);
    expect(tried(su)).toEqual([['choose', 2], ['choose', 2], ['alliance', 4]]);
    // Two draws for each choice, one for the alliance (the reassignments follow).
    const upTo = su.ev.findIndex((e) => e[0] === 'rndKey' && e[4] === 'reassign');
    expect(su.ev.slice(0, upTo).filter((e) => e[0] === 'rnd')).toHaveLength(5);
  });

  it('a candidate equal to the best is not better', () => {
    const su = cpu([[2, 150, 40], [4, 150, 40]], [9]);
    run(su);
    expect(tried(su)).toEqual([['alliance', 2]]);
  });

  describe('the dragon count (Lemish 9, Throtyl 22) and dragons-border', () => {
    const dragons = (st: StateBlock, n: number, firstSlot = 10) => {
      for (let i = 0; i < n; i++) unit(st, 120 + i, { type: 5, owner: 0, slot: firstSlot + i, at: [32, 19] });
    };
    const hits = (n: number, firstSlot = 10) => (p: SearchParams) =>
      p.range === 6 ? Array.from({ length: n }, (_, i) => ({ slot: firstSlot + i, distance: 1 })) : [];

    it('the search: (32, 19), range 6', () => {
      const su = cpu([[9, 150, 45]], [], { search: hits(0) });
      run(su);
      expect(su.searches.filter((p) => p.range === 6)).toEqual([
        { originSlot: 255, originSide: 1, targetSide: 0, x: 32, y: 19, budget: 99, facing: 0, arcTest: 128, range: 6, defaultHeight: 5, stopAtFirst: 0 },
      ]);
    });

    it('fix on: more than two dragons found keep the nation; two do not', () => {
      // Nation 11 (chance 17) is a candidate the first scan leaves: the second scan's.
      for (const [n, kept] of [[3, true], [2, false]] as const) {
        const su = cpu([[9, 150, 45], [11, 150, 30]], [], { search: hits(n), fixes: { 'dragons-border': true } }, (st) => dragons(st, n));
        run(su);
        expect(tried(su)).toEqual([['alliance', kept ? 9 : 11]]);
      }
      // Throtyl too; a non-dragon among them does not count.
      const su = cpu([[22, 150, 45], [23, 150, 30]], [], { search: hits(4), fixes: { 'dragons-border': true } }, (st) => {
        dragons(st, 3);
        unit(st, 140, { type: 0, owner: 0, slot: 13, at: [32, 19] });
      });
      run(su);
      expect(tried(su)).toEqual([['alliance', 22]]);
    });

    it('Throtyl (22) without dragons is passed over too; 21 and 23 are not checked', () => {
      for (const [n, other, want] of [[22, 23, 23], [21, 20, 21], [23, 20, 23]] as const) {
        const su = cpu([[n, 150, 45], [other, 150, 30]], [], { search: hits(0), fixes: { 'dragons-border': true } });
        run(su);
        expect(tried(su), `nation ${n}`).toEqual([['alliance', want]]);
      }
    });

    it('fix off (and originalBugs): every pass reads slot 255, the unit in the byte SL + 255', () => {
      const options: SetupOpts[] = [{ fixes: { 'dragons-border': false } }, { originalBugs: true }, { fixes: { core: false } }];
      for (const o of options) {
        let su = cpu([[9, 150, 45], [11, 150, 30]], [], { search: hits(3), ...o }, (st) => dragons(st, 3));
        run(su);
        expect(tried(su)).toEqual([['alliance', 11]]);
        // A dragon in SL + 255: every pass counts it.
        su = cpu([[9, 150, 45], [11, 150, 30]], [], { search: hits(3), ...o }, (st) => {
          unit(st, 150, { type: 5 });
          st.poke(SL + 255, 150);
        });
        run(su);
        expect(tried(su)).toEqual([['alliance', 9]]);
      }
    });

    it('the fix is asked only when the search finds a unit, once a count', () => {
      for (const [n, asked] of [[0, 0], [3, 1]] as const) {
        const su = cpu([[9, 150, 45], [4, 150, 40]], [], { search: hits(n) }, (st) => dragons(st, n));
        let reads = 0;
        Object.defineProperty(su.ctx, 'originalBugs', { get: () => { reads++; return undefined; }, configurable: true });
        run(su);
        expect(reads).toBe(asked);
      }
    });

    it("Whitestone's computer counts in its own list (SL + 180)", () => {
      const su = setup({ side: 1, computer: true, keyed: true, search: hits(3), fixes: { 'dragons-border': false } }, (st) => {
        neutral(st, 9, 30, 45);
        neutral(st, 4, 30, 40);
        unit(st, 150, { type: 5 });
        st.poke(SL + 255 + 180, 150);
      });
      // Whitestone's candidates need allegiance 110 or more (as the Highlord's): none here.
      run(su);
      expect(tried(su)).toEqual([]);
    });

    it('Whitestone\'s computer, fix on: the dragons read from its own list (SL + slot + 180); its choice prints nothing', () => {
      // Candidates 9 (chance 30) and 11 (15) by allegiance 150; Whitestone's dragons in its slots
      // 10 to 12, the Highlord's slots there not dragons. Three dragons keep 9: the list's 9 is the
      // best, one draw (r1 < 90). Without them 11 would be the best: two draws.
      const su = setup({ side: 1, computer: true, keyed: true, screen: true, search: hits(3), fixes: { 'dragons-border': true }, rnd: [R(10), R(10), R(10)] }, (st) => {
        neutral(st, 9, 150, 45);
        neutral(st, 11, 150, 30);
        st.poke(RX, 9);
        for (let i = 0; i < 3; i++) unit(st, 120 + i, { type: 5, owner: 1, slot: 10 + i, at: [32, 19] });
        for (let i = 0; i < 4; i++) unit(st, 130 + i, { type: 0, owner: 0, slot: 9 + i, at: [1, 1] });
      });
      run(su);
      const k = su.ev.findIndex((e) => e[0] === 'rndKey' && e[4] === 'choose');
      expect(su.ev[k]).toEqual(['rndKey', 'diplomacy', 8, 1, 'choose', 9]);
      expect(su.ev.slice(k)).toEqual([['rndKey', 'diplomacy', 8, 1, 'choose', 9], ['rnd', R(10)]]);
      // Nation 9 leans to the Highlord: a computer side makes no roll and prints no message.
      expect(statusOf(su.st, 9)).toBe(2);
      expect(su.log.some((c) => c[0] === 'print' && c[1] === 'COUNTRY ALIGNED TOWARDS ENEMY.')).toBe(false);
    });

    it('no dragons: a new scan without that nation, which then sets the first candidate again', () => {
      // Places: 4 (27), 6 (17), 9 (32). The first scan crosses out 4 and 9 (the first candidate
      // 9); no dragons: the second scan (pass still 0) finds 6, the first candidate now. The list's
      // 6 is it: 95 fails, a new scan finds none, and the first candidate, 6, is tried.
      const su = cpu([[9, 150, 45], [4, 150, 40], [6, 150, 30]], [6], { search: hits(0), rnd: [R(95), R(95)] });
      run(su);
      expect(tried(su)).toEqual([['choose', 6], ['alliance', 6]]);
    });
  });
});

// =================================================================================================

describe('Part 10: the diplomat menus', () => {
  /** A human side with neutral nations 4 and 6 and diplomats 18, 19 (nation 9, an ally). */
  const human = (side: number, o: SetupOpts = {}, prep?: (st: StateBlock) => void) =>
    setup({ side, ...o }, (st) => {
      neutral(st, 4, side ? 50 : 150, 40);
      neutral(st, 6, side ? 50 : 150, 40);
      setStatus(st, 9, side ? 1 : 0);
      diplomatAt(st, 18, 4, 4);
      diplomatAt(st, 19, 3, 12);
      prep?.(st);
    });
  const toDip = PLAYER_EXIT;

  it('the screen: the status screen, the counts, the heading; the diplomat, the menu with WAR for the Highlord', () => {
    const su = human(0, { screen: true });
    const r = run(su, toDip);
    expect(json(r.waits).slice(-1)).toEqual([menuW('DIPLOMATS', 0)]);
    expect(has(su.log, [
      ['home'], ['call', 3528], ['home'], ['call', 3528], ...statusHead,
    ])).toBe(true);
    expect(has(su.log, [
      ['vtab', 17], ['htab', 2], ...word(0), ['print', ' DIPLOMATS:'], ['num', 2], ['print', '  NO MISSION:'], ['num', 1], ['cr'],
      ['vtab', 19], ['htab', 2], ['inverse'], ['print', '#  RTG  HOME COUNTRY  MISSION COUNTRY'], ['cr'], ['normal'],
      ...blank(20, 20), ['vtab', 20], ['htab', 2], ['num', 1], ['htab', 6], ['num', 4], ['htab', 10], ...nationName(9), ['htab', 24], ...nationName(4),
      ...blank(22, 23), ...items(6, 0, diplomatItem),
    ])).toBe(true);
  });

  it('down from the first item leaves it for either side (the step, 6 − side, is past the last item)', () => {
    for (const side of [0, 1]) {
      const su = human(side);
      const r = run(su, [...toDip, DOWN]);
      expect(json(r.waits).slice(-2)).toEqual([menuW('DIPLOMATS', 0), menuW('DIPLOMATS', 0)]);
    }
  });

  it('DIPLOMAT redraws the diplomat\'s line only, not the whole screen', () => {
    const pair: Call[] = [['home'], ['call', 3528]];
    const before = human(0, { screen: true });
    run(before, toDip);
    const su = human(0, { screen: true });
    run(su, [...toDip, RIGHT, SP]);
    expect(count(su.log, pair)).toBe(count(before.log, pair));
    expect(count(su.log, [['print', ' DIPLOMATS:']])).toBe(1);
  });

  it('Whitestone has no WAR: max 4', () => {
    const su = human(1);
    const r = run(su, [...toDip, RIGHT, RIGHT, RIGHT, RIGHT, RIGHT]);
    expect(json(r.waits).slice(-2)).toEqual([menuW('DIPLOMATS', 4), menuW('DIPLOMATS', 4)]);
    const su0 = human(0);
    const r0 = run(su0, [...toDip, RIGHT, RIGHT, RIGHT, RIGHT, RIGHT, RIGHT]);
    expect(json(r0.waits).slice(-2)).toEqual([menuW('DIPLOMATS', 5), menuW('DIPLOMATS', 5)]);
  });

  it('↓ ↑ leave the item (step 6 − side)', () => {
    for (const side of [0, 1]) {
      const su = human(side);
      const r = run(su, [...toDip, RIGHT, DOWN, UP]);
      expect(json(r.waits).slice(-3)).toEqual([menuW('DIPLOMATS', 1), menuW('DIPLOMATS', 1), menuW('DIPLOMATS', 1)]);
    }
  });

  it('EXIT: the end', () => {
    const su = human(0);
    const r = run(su, [...toDip, ...DIPLOMATS_EXIT]);
    expect(r.next).toBe(23);
  });

  it('COUNTRY: spc 38, the list prompt at 22, the country keys; then DIPLOMAT inverse', () => {
    const su = human(0, { screen: true });
    const r = run(su, [...toDip, SP, RIGHT, SP]);
    expect(json(r.waits).slice(-3)).toEqual([menuW('COUNTRY', 0), menuW('COUNTRY', 1), menuW('DIPLOMATS', 1)]);
    expect(has(su.log, [['vtab', 22], ['htab', 2], ['spc', 38], ...listPrompt(22)])).toBe(true);
    expect(has(su.log, [['normal'], ...blank(22, 23), ...items(6, 1, diplomatItem)])).toBe(true);
  });

  it('DIPLOMAT: the next diplomat, round to the first; its line', () => {
    const su = human(0, { screen: true });
    run(su, [...toDip, RIGHT, SP, SP, SP]);
    const lines = su.log.filter((c, i) => c[0] === 'num' && su.log[i - 1]?.[0] === 'htab' && su.log[i - 1]?.[1] === 2 && su.log[i - 2]?.[1] === 20);
    expect(lines.map((c) => c[1])).toEqual([1, 2, 1, 2]);
  });

  describe('TRANSFER (Part 11)', () => {
    it('sent: the points moved, the mission set, noMission less one (from a nation not neutral), the whole screen again', () => {
      // COUNTRY: nation 6; DIPLOMAT: diplomat 2 (19, rating 3, mission 12 not neutral); TRANSFER.
      const su2 = human(0, { screen: true });
      const r2 = run(su2, [...toDip, SP, RIGHT, SP, SP, RIGHT, SP]);
      expect(json(r2.waits).slice(-1)).toEqual([menuW('DIPLOMATS', 1)]);
      expect(su2.st.peek(TU + 334 + 19)).toBe(6);
      expect(su2.st.peek(NA + 134 + 12)).toBe(0);
      expect(su2.st.peek(NA + 134 + 6)).toBe(3);
      // noMission 1 → 0 on the redrawn screen.
      expect(count(su2.log, [['print', '  NO MISSION:'], ['num', 0]])).toBe(1);
      // The diplomat's line with its new mission, then the whole screen again.
      expect(has(su2.log, [
        ...blank(20, 20), ['vtab', 20], ['htab', 2], ['num', 2], ['htab', 6], ['num', 3], ['htab', 10], ...nationName(9), ['htab', 24], ...nationName(6),
        ['home'], ['call', 3528],
      ])).toBe(true);
    });

    it('sent from a neutral nation: noMission unchanged; noMission 0 from a non-neutral becomes 1 (|0 − 1|)', () => {
      const su = human(0, { screen: true });
      // Diplomat 1 (18, rating 4, on 4) to nation 6.
      run(su, [...toDip, SP, RIGHT, SP, RIGHT, SP]);
      expect(su.st.peek(TU + 334 + 18)).toBe(6);
      expect(su.st.peek(NA + 134 + 4)).toBe(0);
      expect(su.st.peek(NA + 134 + 6)).toBe(4);
      expect(count(su.log, [['print', '  NO MISSION:'], ['num', 1]])).toBe(2);
      const su2 = setup({ side: 0, screen: true }, (st) => {
        neutral(st, 4, 150, 40);
        neutral(st, 6, 150, 40);
        setStatus(st, 9, 0);
        setStatus(st, 12, 4);
        diplomatAt(st, 18, 4, 4);
        diplomatAt(st, 19, 3, 6);
        st.poke(TU + 334 + 18, 12);
        st.poke(TU + 334 + 19, 4);
      });
      // noMission is 1 (18 on 12); 18 → 6: noMission 0. Then 19 (on 4, neutral) → 6: still 0.
      run(su2, [...toDip, SP, RIGHT, SP, RIGHT, SP]);
      expect(count(su2.log, [['print', '  NO MISSION:'], ['num', 0]])).toBe(1);
    });

    it('a points byte larger than the rating: |points − rating|', () => {
      const su = human(0, {}, (st) => {
        diplomatAt(st, 20, 9, 4);
        setStatus(st, 10, 0);
      });
      // Points on 4: 4 + 9 = 13. Diplomat 1 (18, rating 4) to 6: 13 − 4 = 9.
      run(su, [...toDip, SP, RIGHT, SP, RIGHT, SP]);
      expect(su.st.peek(NA + 134 + 4)).toBe(9);
    });

    it('the same nation: nothing changes, DIPLOMAT inverse, the items only', () => {
      const su = human(0, { screen: true });
      const before = su.st.bytes.slice();
      const r = run(su, [...toDip, RIGHT, RIGHT, SP]);
      expect(json(r.waits).slice(-1)).toEqual([menuW('DIPLOMATS', 1)]);
      expect(su.st.peek(TU + 334 + 18)).toBe(before[TU + 334 + 18 - 0xd000]);
      expect(has(su.log, [...redraw(diplomatItem, 1, 2), ...items(6, 1, diplomatItem)])).toBe(true);
    });

    it('too high: more than 25 points: CANNOT TRANSFER. RATINGS TOO HIGH!!, the pause, COUNTRY', () => {
      const su = human(0, { screen: true }, (st) => {
        setStatus(st, 10, 0);
        setStatus(st, 11, 0);
        diplomatAt(st, 20, 9, 6);
        diplomatAt(st, 21, 9, 6);
        diplomatAt(st, 22, 4, 6);
      });
      // Points on 6: 22. Diplomat 1 (18, rating 4) → 26: too high.
      const r = run(su, [...toDip, SP, RIGHT, SP, RIGHT, SP]);
      expect(json(r.waits).slice(-1)).toEqual([menuW('DIPLOMATS', 0)]);
      expect(su.st.peek(TU + 334 + 18)).toBe(4);
      expect(has(su.log, [
        ['vtab', 23], ['htab', 2], ['inverse'], ['print', 'CANNOT TRANSFER. RATINGS TOO HIGH!!'], pauseOf(), ['normal'], ...blank(23, 23), ...blank(22, 23), ...items(6, 0, diplomatItem),
      ])).toBe(true);
      // Exactly 25 is allowed.
      const su2 = human(0, {}, (st) => {
        setStatus(st, 10, 0);
        setStatus(st, 11, 0);
        diplomatAt(st, 20, 9, 6);
        diplomatAt(st, 21, 9, 6);
        diplomatAt(st, 22, 3, 6);
      });
      run(su2, [...toDip, SP, RIGHT, SP, RIGHT, SP]);
      expect(su2.st.peek(TU + 334 + 18)).toBe(6);
      expect(su2.st.peek(NA + 134 + 6)).toBe(25);
    });
  });

  it('MAP: the cursor, then the diplomat menus from their start (the first diplomat, COUNTRY)', () => {
    const su = human(0);
    const r = run(su, [...toDip, RIGHT, SP, RIGHT, RIGHT, SP, SP]);
    expect(json(r.waits).slice(-2)).toEqual([cursorW(41, 21), menuW('DIPLOMATS', 0)]);
  });

  it('no diplomat, or no neutral: no menus', () => {
    const su = setup({ side: 0 }, (st) => neutral(st, 4, 150));
    const r = run(su, PLAYER_EXIT);
    expect(r.next).toBe(23);
  });
});

// =================================================================================================

describe('Part 12: declaring war (a human Highlord)', () => {
  const human = (o: SetupOpts = {}, prep?: (st: StateBlock) => void) =>
    setup({ side: 0, ...o }, (st) => {
      neutral(st, 4, 100, 30);
      neutral(st, 6, 150, 40);
      setStatus(st, 9, 0);
      diplomatAt(st, 18, 4, 30);
      prep?.(st);
    });
  const toWar = [...PLAYER_EXIT, RIGHT, RIGHT, RIGHT, RIGHT, RIGHT, SP];

  it('the question: DECLARE WAR WITH …?, YES/NO all redrawn; NO back to the menu with COUNTRY', () => {
    const su = human({ screen: true });
    const r = run(su, [...toWar, RIGHT, LEFT, SP]);
    expect(json(r.waits).slice(-4)).toEqual([menuW('DECLARE WAR', 0), menuW('DECLARE WAR', 1), menuW('DECLARE WAR', 0), menuW('DIPLOMATS', 0)]);
    const yn = yesNo(22, 33, 3);
    expect(has(su.log, [
      ...blank(22, 23), ['vtab', 22], ['htab', 2], ['spc', 38], ['vtab', 22], ['htab', 2], ['print', 'DECLARE WAR WITH '], ...nationName(4), ['print', '?'],
      ...items(2, 0, yn), ...items(2, 1, yn), ...items(2, 0, yn), ...blank(22, 23), ...items(6, 0, diplomatItem),
    ])).toBe(true);
    expect(r.waits.every((w) => !('side' in w))).toBe(true);
  });

  it('YES: the war roll (200 − a − event > 100 × RND stored); the nation sides; its message', () => {
    for (const [r, mod, sided] of [[exact(99), 0, 1], [exact(100), 0, 0], [exact(69), 1, 1], [exact(70), 1, 0], [exact(99), 2, 1]] as const) {
      const su = human({ rnd: [r], modifier: mod, screen: true, keyed: true });
      const w = run(su, [...toWar, RIGHT, SP]);
      expect(su.st.peek(TU + 607 + 4)).toBe(30 + 50 * sided);
      expect(su.ev.filter((e) => e[0] === 'rndKey')).toEqual([['rndKey', 'diplomacy', 8, 0, 'war', 4]]);
      expect(has(su.log, [['vtab', 23], ['htab', 2], ['inverse'], ...nationName(4), ['print', ' SIDED WITH '], ...word(sided), ['normal'], pauseOf()])).toBe(true);
      // The new ally's DEPLOY (no unit placed) is the side it joined.
      expect(json(w.waits).slice(-1)).toEqual([deployW(0, sided)]);
    }
  });

  it('the war roll is 100 × RND stored (99.5 is below 100)', () => {
    const su = human({ rnd: [rep(0.995)] });
    run(su, [...toWar, RIGHT, SP]);
    expect(statusOf(su.st, 4)).toBe(1);
  });

  it('FCOMP\'s carry case: 100 × RND just below 99 is stored as 99, and the stored value is compared', () => {
    // RND = round(0.99 × 2^32) ÷ 2^32: 100 × RND is 98.9999999991 exactly, stored 99. With
    // allegiance 101, 200 − a = 99 is not greater than the stored 99: the Highlord's side (the
    // original, comparing the FAC, would find it greater: "Comparisons and the FAC").
    const v = Math.round(0.99 * 2 ** 32) / 2 ** 32;
    expect(v * 100).toBeLessThan(99);
    expect(fac(v).mul(100).st()).toBe(99);
    const su = human({ rnd: [v] }, (st) => setAllegiance(st, 4, 101));
    run(su, [...toWar, RIGHT, SP]);
    expect(su.st.peek(TU + 607 + 4)).toBe(30);
  });

  it('with a screen, the war ends with home and call 3528 (then Part 10\'s own)', () => {
    const su = human({ rnd: [exact(99)], screen: true });
    run(su, [...toWar, RIGHT, SP, ...DEPLOY_EXIT]);
    const pair: Call[] = [['home'], ['call', 3528]];
    expect(has(su.log, [...pair, ...pair, ...pair])).toBe(true);
  });

  it('after the war: back to the diplomat menus from their start, the mover again', () => {
    const su = human({ rnd: [exact(99)] });
    const r = run(su, [...toWar, RIGHT, SP, ...DEPLOY_EXIT]);
    expect(json(r.waits).slice(-1)).toEqual([menuW('DIPLOMATS', 0)]);
    // The mover's lists: the Highlord's diplomat 18 still listed, nation 4 gone from the neutrals.
    expect(su.st.peek(NA + 36)).toBe(6);
    const r2 = run(human({ rnd: [exact(99)] }), [...toWar, RIGHT, SP, ...DEPLOY_EXIT, ...DIPLOMATS_EXIT]);
    expect(r2.next).toBe(23);
  });

  it('a second war: CANNOT DECLARE WAR!!, the pause, the menu', () => {
    const su = human({ rnd: [exact(99)], screen: true });
    const r = run(su, [...toWar, RIGHT, SP, ...DEPLOY_EXIT, RIGHT, RIGHT, RIGHT, RIGHT, RIGHT, SP, RIGHT, SP]);
    expect(json(r.waits).slice(-1)).toEqual([menuW('DIPLOMATS', 0)]);
    expect(of(su, 'rnd')).toHaveLength(1);
    expect(has(su.log, [['vtab', 23], ['htab', 2], ['inverse'], ['print', 'CANNOT DECLARE WAR!!'], pauseOf(), ['normal'], ...blank(23, 23)])).toBe(true);
  });

  it('headless: the second war\'s message is skipped, the menu again', () => {
    const su = human({ rnd: [exact(99)] });
    const r = run(su, [...toWar, RIGHT, SP, ...DEPLOY_EXIT, RIGHT, RIGHT, RIGHT, RIGHT, RIGHT, SP, RIGHT, SP]);
    expect(json(r.waits).slice(-1)).toEqual([menuW('DIPLOMATS', 0)]);
  });

  it('the war is on the nation selected (NA + 36 + selected); DECLARE WAR\'s up and down leave the item', () => {
    const su = human({ rnd: [exact(99)], screen: true, keyed: true });
    const r = run(su, [...PLAYER_EXIT, SP, RIGHT, SP, RIGHT, RIGHT, RIGHT, RIGHT, SP, DOWN, RIGHT, SP]);
    expect(json(r.waits).filter((w) => (w as { title?: string }).title === 'DECLARE WAR')).toEqual([menuW('DECLARE WAR', 0), menuW('DECLARE WAR', 0), menuW('DECLARE WAR', 1)]);
    expect(has(su.log, [['print', 'DECLARE WAR WITH '], ...nationName(6), ['print', '?']])).toBe(true);
    expect(su.ev.filter((e) => e[0] === 'rndKey')).toEqual([['rndKey', 'diplomacy', 8, 0, 'war', 6]]);
    // The question's rows: 22 and 23 blanked after the WAR item's redraw (not 21).
    expect(has(su.log, [['print', 'T9'], ['normal'], ...blank(22, 23), ['vtab', 22], ['htab', 2], ['spc', 38]])).toBe(true);
  });

  it('after the war, the diplomat menus start again with the first diplomat', () => {
    const su = human({ rnd: [exact(99)], screen: true }, (st) => diplomatAt(st, 19, 2, 30));
    run(su, [...PLAYER_EXIT, RIGHT, SP, RIGHT, RIGHT, RIGHT, RIGHT, SP, RIGHT, SP, ...DEPLOY_EXIT]);
    const lines = su.log.filter((c, i) => c[0] === 'num' && su.log[i - 1]?.[0] === 'htab' && su.log[i - 1]?.[1] === 2 && su.log[i - 2]?.[1] === 20);
    expect(lines.map((c) => c[1])).toEqual([1, 2, 1]);
  });

  it("the nation's diplomats become active, the mover's lists are kept", () => {
    const su = human({ rnd: [exact(99)] }, (st) => {
      st.poke(TU + 458 + 8, 4);
      st.poke(TU + 458 + 9, 17);
    });
    run(su, [...toWar, RIGHT, SP, ...DEPLOY_EXIT]);
    expect(su.st.peek(TU + 458 + 8)).toBe(24);
    expect(su.st.peek(TU + 458 + 9)).toBe(27);
    // Nation 4 sided with Whitestone: its diplomats are not the Highlord's.
    expect(su.st.peek(NA + 0)).toBe(18);
  });
});

// =================================================================================================

describe('Part 13: the computer\'s war', () => {
  /** A computer Highlord with an active diplomat (so the war is reached) and the invasion list. */
  const cpu = (list: number[], o: SetupOpts = {}, prep?: (st: StateBlock) => void) =>
    setup({ side: 0, computer: true, keyed: true, ...o }, (st) => {
      setStatus(st, 11, 0);
      diplomatAt(st, 22, 4, 30);
      list.forEach((n, i) => st.poke(RX + 25 + i, n));
      prep?.(st);
    });
  const keys = (su: Setup) => su.ev.filter((e) => e[0] === 'rndKey').map((e) => e.slice(4));
  const near = (n: number) => (p: SearchParams) => (p.range === 8 ? Array.from({ length: n }, (_, i) => ({ slot: i, distance: 1 })) : []);

  it('the first neutral nation of the list gets the war; nations 0, 3, 4 statuses are skipped', () => {
    const su = cpu([2, 3, 7, 5], {}, (st) => {
      setStatus(st, 2, 0);
      setStatus(st, 3, 3);
      neutral(st, 5, 100, 10);
    });
    run(su);
    expect(keys(su)).toEqual([['war', 5]]);
    expect(su.searches.filter((p) => p.range === 8)).toEqual([]);
  });

  it('nation 24 in the list is a nation (above 24 ends it)', () => {
    const su = cpu([24], {}, (st) => neutral(st, 24, 100, 10));
    run(su);
    expect(keys(su)).toEqual([['war', 24]]);
  });

  it('Whitestone\'s ally: the full keys; r > 50 (100 × RND stored) goes on; r > 75 gives up', () => {
    // 50.3: goes on down the list (99 × RND would be 49.8); then 4 (neutral, six units near): war.
    let su = cpu([2, 4], { ws: 1, search: near(6), byKey: { declare: [rep(0.503)] } }, (st) => {
      setStatus(st, 2, 1);
      neutral(st, 4, 100, 10);
    });
    run(su);
    expect(su.ev.filter((e) => e[0] === 'rndKey').slice(0, 2)).toEqual([
      ['rndKey', 'diplomacy', 8, 0, 'declare', 2], ['rndKey', 'diplomacy', 8, 0, 'war', 4],
    ]);
    // Solanthus (19): 10 then 75.5 (> 75; 99 × RND would be 74.7): no war.
    su = cpu([19], { ws: 1, search: near(6), byKey: { declare: [rep(0.1), rep(0.755)] } }, (st) => {
      setStatus(st, 19, 1);
      neutral(st, 9, 100, 10);
    });
    run(su);
    expect(keys(su)).toEqual([['declare', 19]]);
  });

  it('one war at most: after the last check\'s war, no other', () => {
    const su = cpu([2, 4, 6], { ws: 1, search: near(6), byKey: { declare: [rep(0.503)] } }, (st) => {
      setStatus(st, 2, 1);
      neutral(st, 4, 100, 10);
      neutral(st, 6, 100, 10);
    });
    run(su);
    expect(keys(su).filter((k) => k[0] === 'war')).toEqual([['war', 4]]);
  });

  it('a knight nation needs three Highlord units within 7 of its capital', () => {
    for (const [n, war] of [[2, false], [3, true]] as const) {
      const su = cpu([3, 4], { search: near(n) }, (st) => {
        neutral(st, 3, 100, 10);
        neutral(st, 4, 100, 10);
      });
      run(su);
      expect(keys(su)).toEqual([['war', war ? 3 : 4]]);
      const [x, y] = capital(3);
      expect(su.searches.filter((p) => p.range === 8)[0]).toEqual({ originSlot: 255, originSide: 1, targetSide: 0, x, y, budget: 99, facing: 0, arcTest: 128, range: 8, defaultHeight: 5, stopAtFirst: 0 });
    }
  });

  it("a Whitestone ally: r > 50 sets decided and goes on; the next nation needs six units (no knight test)", () => {
    for (const [units, war] of [[6, true], [5, false]] as const) {
      const su = cpu([5, 1, 4], { search: near(units), rnd: [exact(51), exact(99)] }, (st) => {
        setStatus(st, 5, 1);
        neutral(st, 1, 100, 10);
        neutral(st, 4, 100, 10);
      });
      run(su);
      expect(keys(su)).toEqual(war ? [['declare', 5], ['war', 1]] : [['declare', 5]]);
      const [x, y] = capital(1);
      expect(su.searches.filter((p) => p.range === 8).map((p) => [p.x, p.y])).toEqual([[x, y]]);
    }
  });

  it('decided: a Whitestone ally next ends with no war', () => {
    const su = cpu([5, 7, 4], { search: near(9), rnd: [exact(51)] }, (st) => {
      setStatus(st, 5, 1);
      setStatus(st, 7, 1);
      neutral(st, 4, 100, 10);
    });
    run(su);
    expect(keys(su)).toEqual([['declare', 5]]);
  });

  it('r ≤ 50 at an ally other than Solanthus or Vingaard: no war', () => {
    const su = cpu([5, 4], { search: near(9), rnd: [exact(50)] }, (st) => {
      setStatus(st, 5, 1);
      neutral(st, 4, 100, 10);
    });
    run(su);
    expect(keys(su)).toEqual([['declare', 5]]);
    expect(rnds(su)).toHaveLength(1);
  });

  it('Solanthus or Vingaard, r ≤ 50: a second draw ≤ 75 takes the first neutral of Lemish, Kaolyn, Vingaard', () => {
    const cases: [number, number, number[], number | undefined][] = [
      [19, exact(75), [9, 5], 9],
      [23, exact(75), [5], 5],
      [19, exact(76), [9], undefined],
      [19, exact(10), [], undefined],
    ];
    for (const [ally, r2, neutrals, war] of cases) {
      const su = cpu([ally, 4], { search: near(6), rnd: [exact(50), r2, exact(99)] }, (st) => {
        setStatus(st, ally, 1);
        for (const n of neutrals) neutral(st, n, 100, 10);
        neutral(st, 4, 100, 10);
        if (ally === 19) setStatus(st, 23, 0);
      });
      run(su);
      expect(keys(su)).toEqual(war === undefined ? [['declare', ally]] : [['declare', ally], ['war', war]]);
      expect(rnds(su)).toHaveLength(war === undefined ? 2 : 3);
    }
    // Vingaard neutral itself (as the third choice).
    const su = cpu([19], { search: near(6), rnd: [exact(50), exact(10), exact(99)] }, (st) => {
      setStatus(st, 19, 1);
      neutral(st, 23, 100, 10);
    });
    run(su);
    expect(keys(su)).toEqual([['declare', 19], ['war', 23]]);
    expect(su.searches.filter((p) => p.range === 8).map((p) => [p.x, p.y])).toEqual([capital(19), capital(23)]);
  });

  it('the knight test applies before decided only; a knight ally needs its three units too', () => {
    const su = cpu([19, 4], { search: (p) => (p.range === 8 && p.x === capital(19)[0] ? [] : near(9)(p)) }, (st) => {
      setStatus(st, 19, 1);
      neutral(st, 4, 100, 10);
    });
    run(su);
    expect(keys(su)).toEqual([['war', 4]]);
  });

  it('the list ends at an entry above 24 or after 23 entries', () => {
    let su = cpu([25, 4], {}, (st) => neutral(st, 4, 100, 10));
    run(su);
    expect(keys(su)).toEqual([]);
    su = cpu([...Array(22).fill(2), 4], {}, (st) => {
      setStatus(st, 2, 0);
      neutral(st, 4, 100, 10);
    });
    run(su);
    expect(keys(su)).toEqual([['war', 4]]);
    su = cpu([...Array(23).fill(2), 4], {}, (st) => {
      setStatus(st, 2, 0);
      neutral(st, 4, 100, 10);
    });
    run(su);
    expect(keys(su)).toEqual([]);
  });

  it("the war's roll: sided with Whitestone, the deployment's DEPLOY is Whitestone's (human), side 1; no message", () => {
    const su = cpu([4], { rnd: [exact(99)], screen: true }, (st) => neutral(st, 4, 100, 10));
    const r = run(su, DEPLOY_EXIT);
    expect(json(r.waits)).toEqual([deployW(0, 1), deployW(1, 1)]);
    expect(r.next).toBe(23);
    expect(su.st.peek(TU + 607 + 4)).toBe(60);
    expect(su.log.some((c) => c[0] === 'print' && c[1] === ' SIDED WITH ')).toBe(false);
    expect(su.log.some((c) => c[0] === 'delay')).toBe(false);
    expect(has(su.log, [['home'], ['call', 3528], ['vtab', 23], ['htab', 2], ...whole])).toBe(true);
  });

  it('sided with the Highlord (a computer side): no DEPLOY', () => {
    const su = cpu([4], { rnd: [exact(100)] }, (st) => neutral(st, 4, 100, 10));
    const r = run(su);
    expect(r.waits).toEqual([]);
    expect(su.st.peek(TU + 607 + 4)).toBe(10);
  });

  it('a computer Whitestone (UN+21 = 1) gets no DEPLOY either', () => {
    const su = cpu([4], { rnd: [exact(99)], ws: 1 }, (st) => neutral(st, 4, 100, 10));
    const r = run(su);
    expect(r.waits).toEqual([]);
  });

  it('no diplomat: no war, no diplomats', () => {
    const su = setup({ side: 0, computer: true, keyed: true }, (st) => {
      neutral(st, 4, 100, 10);
      st.poke(RX + 25, 4);
    });
    run(su);
    expect(keys(su)).toEqual([]);
  });
});

// =================================================================================================

describe('Part 14: the computer\'s diplomats', () => {
  /**
   * A computer Highlord, diplomats [i, rating, mission] of nations 9 and 10 (allies: chance
   * + 3), its list; nation 6 neutral (allegiance 50, outside the window) so that a mission there
   * counts as a mission. Each reassignment draws from its own queue.
   */
  const cpu = (dips: [number, number, number][], list: number[], want: number[], prep?: (st: StateBlock) => void) =>
    setup({ side: 0, computer: true, keyed: true, byKey: { reassign: want, mission: Array(10).fill(0) } }, (st) => {
      setStatus(st, 9, 0);
      setStatus(st, 10, 0);
      neutral(st, 6, 50, 0);
      for (const [i, r, m] of dips) diplomatAt(st, i, r, m);
      list.forEach((n, i) => st.poke(RX + i, n));
      prep?.(st);
    });
  const keys = (su: Setup) => su.ev.filter((e) => e[0] === 'rndKey' && e[4] === 'reassign').map((e) => e.slice(4));

  it('each diplomat goes to the first neutral nation of the list within the window, when the allowance covers it', () => {
    // Nation 4 neutral, a 100: chance 40 + 3 − 20 = 23.
    const su = cpu([[18, 5, 6]], [9, 4], [R(50)], (st) => neutral(st, 4, 100, 40));
    run(su);
    expect(su.st.peek(NA + 60 + 0)).toBe(23);
    expect(keys(su)).toEqual([['reassign', 4]]);
    expect(su.st.peek(TU + 334 + 18)).toBe(4);
    expect(su.st.peek(NA + 134 + 4)).toBe(5);
    expect(su.st.peek(NA + 134 + 6)).toBe(0);
  });

  it('with a screen, a computer\'s diplomat sent blanks row 20 and prints no line', () => {
    const su = setup({ side: 0, computer: true, screen: true, keyed: true, byKey: { reassign: [R(50)], mission: Array(10).fill(0) } }, (st) => {
      setStatus(st, 9, 0);
      neutral(st, 6, 50, 0);
      neutral(st, 4, 100, 40);
      diplomatAt(st, 18, 5, 6);
      st.poke(RX, 4);
    });
    run(su);
    expect(su.st.peek(TU + 334 + 18)).toBe(4);
    expect(has(su.log, blank(20, 20))).toBe(true);
    expect(has(su.log, [['vtab', 20], ['htab', 2], ['num', 1]])).toBe(false);
  });

  it('the window: allegiance from 70 − 10m to 170 + 5m; m = noMission when fewer than 9 neutrals', () => {
    const cases: [number, number, boolean][] = [
      [170, 0, true], [171, 0, false], [70, 0, true], [69, 0, false],
      [175, 1, true], [176, 1, false], [60, 1, true], [59, 1, false],
      [180, 2, true], [181, 2, false], [50, 2, true], [49, 2, false],
    ];
    for (const [a, m, inWindow] of cases) {
      const dips: [number, number, number][] = [[18, 1, m ? 12 : 6], [19, 1, m > 1 ? 13 : 6]];
      const su = cpu(dips, [4], [R(99), R(99)], (st) => {
        neutral(st, 4, a, 10);
        setStatus(st, 12, 4);
        setStatus(st, 13, 4);
      });
      run(su);
      expect([a, m, keys(su).length > 0]).toEqual([a, m, inWindow]);
    }
  });

  it('nine or more neutral nations: m is 0', () => {
    for (const [extra, sent] of [[8, false], [7, true]] as const) {
      const su = cpu([[18, 1, 12]], [4], [R(99)], (st) => {
        for (let n = 0; n <= extra; n++) if (n !== 4 && n !== 6) neutral(st, n, 100, 10);
        neutral(st, 4, 175, 10);
        setStatus(st, 12, 4);
      });
      run(su);
      expect(keys(su).length > 0).toBe(sent);
    }
  });

  it('the allowance: want = 9 + 6 × RND + c ÷ 20 + 6m, compared with rating + points', () => {
    // c = 23; diplomat 18 (rating 9), another (19, rating 4) on 4: total 13.
    const mk = (r: number, m = 0) =>
      cpu([[18, 9, m ? 12 : 6], [19, 4, 4]], [4], [r], (st) => {
        neutral(st, 4, 100, 40);
        setStatus(st, 12, 4);
      });
    // 9 + 6 × 0.45 + 1.15 = 12.85 < 13: not sent; 0.5: 13.15, sent.
    let su = mk(rep(0.45));
    run(su);
    expect(su.st.peek(TU + 334 + 18)).toBe(6);
    su = mk(rep(0.5));
    run(su);
    expect(su.st.peek(TU + 334 + 18)).toBe(4);
    // m = 1 adds 6: 0 → 16.15.
    su = mk(0, 1);
    run(su);
    expect(su.st.peek(TU + 334 + 18)).toBe(4);
    // c ÷ 20 counts: chance 3 lower (20 + 0 = 1.0): 0.5 → 13.0, sent; 0.49 → 12.94, not.
    const low = (r: number) =>
      cpu([[18, 9, 6], [19, 4, 4]], [4], [r], (st) => {
        neutral(st, 4, 100, 37);
      });
    su = low(rep(0.5));
    run(su);
    expect(su.st.peek(NA + 60)).toBe(20);
    expect(su.st.peek(TU + 334 + 18)).toBe(4);
    su = low(rep(0.49));
    run(su);
    expect(su.st.peek(TU + 334 + 18)).toBe(6);
  });

  it('the allowance, term by term: c from the nation\'s own place, c ÷ 20, 6 × m; the key', () => {
    // Nation 2 at place 0 (chance 5), nation 4 at place 1 (chance 20): 9 + 6 × 0.5 + 20 ÷ 20 = 13.
    let su = cpu([[18, 9, 6], [19, 4, 4]], [4], [rep(0.5)], (st) => {
      neutral(st, 2, 100, 0);
      neutral(st, 4, 100, 37);
    });
    run(su);
    expect([su.st.peek(NA + 60), su.st.peek(NA + 61)]).toEqual([5, 20]);
    expect(su.st.peek(TU + 334 + 18)).toBe(4);
    // Each diplomat's key (19 is on 4 already: the same nation).
    expect(su.ev.filter((e) => e[0] === 'rndKey' && e[4] === 'reassign')).toEqual(Array(2).fill(['rndKey', 'diplomacy', 8, 0, 'reassign', 4]));
    // c 19: 9 + 6 × 0.505 + 0.95 = 12.98 < 13 (c ÷ 19 would make 13.03).
    su = cpu([[18, 9, 6], [19, 4, 4]], [4], [rep(0.505)], (st) => neutral(st, 4, 100, 36));
    run(su);
    expect(su.st.peek(NA + 60)).toBe(19);
    expect(su.st.peek(TU + 334 + 18)).toBe(6);
    // m = 1, total 17 (9 + 8): 9 + 6R + 1.15 + 6 ≥ 17 from R 0.1417 (5m: 0.308; 7m: always).
    const m1 = (r: number) => {
      const x = cpu([[18, 9, 12], [19, 8, 4]], [4], [r], (st) => {
        neutral(st, 4, 100, 40);
        setStatus(st, 12, 4);
      });
      run(x);
      return x.st.peek(TU + 334 + 18) === 4;
    };
    expect(m1(rep(0.2))).toBe(true);
    expect(m1(rep(0.1))).toBe(false);
  });

  it('the cap: 22.51 stays (below a total of 23); exactly 24 becomes 23 (below a total of 24)', () => {
    // m = 2 (18 on 12, 21 on 13); c 23: 21 + 6 × 0.06 + 1.15 = 22.51; total 9 + 9 + 5 = 23.
    let su = cpu([[18, 9, 12], [19, 9, 4], [20, 5, 4], [21, 1, 13]], [4], [rep(0.06)], (st) => {
      neutral(st, 4, 100, 40);
      setStatus(st, 12, 4);
      setStatus(st, 13, 4);
    });
    run(su);
    expect(su.st.peek(NA + 60)).toBe(23);
    expect(su.st.peek(TU + 334 + 18)).toBe(12);
    // m = 2; c 60 (allegiance 170, low 48, six allies): 21 + 0 + 3 = 24, capped at 23; total 9 + 9 + 6 = 24.
    su = cpu([[18, 9, 12], [19, 9, 4], [20, 6, 4], [21, 1, 13]], [4], [0], (st) => {
      neutral(st, 4, 170, 48);
      setStatus(st, 12, 4);
      setStatus(st, 13, 4);
      for (let n = 14; n <= 18; n++) setStatus(st, n, 0);
    });
    run(su);
    expect(su.st.peek(NA + 60)).toBe(60);
    expect(su.st.peek(TU + 334 + 18)).toBe(12);
  });

  it('the allowance is capped at 23', () => {
    // Diplomat 18 (9) with 15 points on 4: 24, more than 23 though want is 28 with m = 2.
    const mk = (third: number) =>
      cpu([[18, 9, 12], [19, 9, 4], [20, third, 4], [21, 1, 13]], [4], [rep(0.99), rep(0.99), rep(0.99), rep(0.99)], (st) => {
        neutral(st, 4, 100, 40);
        setStatus(st, 12, 4);
        setStatus(st, 13, 4);
      });
    let su = mk(6);
    run(su);
    expect(su.st.peek(TU + 334 + 18)).toBe(12);
    su = mk(5);
    run(su);
    expect(su.st.peek(TU + 334 + 18)).toBe(4);
  });

  it('the allowance, FAC case: want stored exactly 10 where exact arithmetic gives just below', () => {
    // c = 5 (the chance clamped), m = 0; total 10: rating 9 + 1 point.
    const su = cpu([[18, 9, 6], [19, 1, 4]], [4], [0.12499999994179234], (st) => neutral(st, 4, 100, 0));
    run(su);
    expect(su.st.peek(NA + 60)).toBe(5);
    expect(su.st.peek(TU + 334 + 18)).toBe(4);
  });

  it('the list: entries not neutral are passed over; above 25 or past 23 entries end it', () => {
    const go = (list: number[]) => {
      const su = cpu([[18, 1, 6]], list, [R(99)], (st) => neutral(st, 4, 100, 40));
      run(su);
      return keys(su);
    };
    expect(go([9, 2, 26, 4])).toEqual([]);
    expect(go([9, 2, 25, 4])).toEqual([['reassign', 4]]);
    expect(go([...Array(22).fill(9), 4])).toEqual([['reassign', 4]]);
    expect(go([...Array(23).fill(9), 4])).toEqual([]);
  });

  it('a neutral nation not in the list of neutrals is passed over', () => {
    // Nation 25 reads as neutral (its byte 100) but is no neutral nation of the list.
    const su = cpu([[18, 1, 6]], [25, 4], [R(99)], (st) => {
      neutral(st, 4, 100, 40);
      st.poke(TU + 607 + 25, 100);
    });
    run(su);
    expect(keys(su)).toEqual([['reassign', 4]]);
  });

  it('the same nation: the next diplomat; an allowance short of the total: the list goes on', () => {
    // 18 is on 4 already: it stays. 19 (rating 9) to 4 with 9 points there (18): want about 16, on to 7.
    const su = cpu([[18, 1, 4], [19, 9, 6], [20, 8, 4]], [4, 7], Array(6).fill(R(99)), (st) => {
      neutral(st, 4, 100, 40);
      neutral(st, 7, 100, 40);
    });
    run(su);
    expect([18, 19].map((i) => su.st.peek(TU + 334 + i))).toEqual([4, 7]);
    expect(keys(su).slice(0, 3)).toEqual([['reassign', 4], ['reassign', 4], ['reassign', 7]]);
  });

  it('each diplomat starts the list again', () => {
    const su = cpu([[18, 1, 6], [19, 1, 6]], [4], [R(99), R(99)], (st) => neutral(st, 4, 100, 40));
    run(su);
    expect(keys(su)).toEqual([['reassign', 4], ['reassign', 4]]);
    expect([18, 19].map((i) => su.st.peek(TU + 334 + i))).toEqual([4, 4]);
  });
});

// =================================================================================================

describe('headless, comparison mode, the polls, and a turn past 30', () => {
  const scene = (o: SetupOpts) =>
    setup({ side: 0, rnd: [R(50), R(50), R(0), R(40)], ...o }, (st) => {
      neutral(st, 4, 150, 40);
      neutral(st, 6, 150, 40);
      setStatus(st, 9, 0);
      diplomatAt(st, 18, 4, 4);
      country(st, 4, 14, 22, 12, 22);
      unit(st, 173, { nation: 4, type: 0 });
      unit(st, 174, { nation: 4, type: 1 });
    });
  // The alliance with 4, its two units moved about in DEPLOY, then WAR on 6 (YES), then EXIT.
  const keys = [
    ...ALLY_YES, SP, KEY_M, SP, SP, DEPLOY_EXIT[0]!, SP, SP, RIGHT, SP, LEFT, SP, RIGHT, SP, ...DIPLOMATS_EXIT,
    RIGHT, RIGHT, RIGHT, RIGHT, RIGHT, SP, RIGHT, SP, ...DIPLOMATS_EXIT,
  ];

  it('headless and with a screen: the same waits, draws and state block', () => {
    // One after the other: each setup's spies replace the last one's.
    const a = scene({});
    const ra = run(a, keys);
    const b = scene({ screen: true });
    const rb = run(b, keys);
    expect(json(ra.waits)).toEqual(json(rb.waits));
    expect(a.ev.filter((e) => e[0] !== 'files')).toEqual(b.ev.filter((e) => e[0] !== 'files'));
    expect(a.st.bytes).toEqual(b.st.bytes);
    expect(ra.next).toBe(rb.next);
    expect(screenOnly(a.log)).toEqual([]);
  });

  it('a computer side with a screen: home and call 3528 before its choice (Part 9), then Part 10\'s', () => {
    const su = setup({ side: 0, computer: true, screen: true }, (st) => neutral(st, 4, 100, 40));
    run(su);
    // Part 1; Part 9; Part 10, step 1; Part 19's three.
    expect(count(su.log, [['home'], ['call', 3528]])).toBe(6);
  });

  it('the polls: one draw per wait in the classic game', () => {
    const su = scene({ pollsDraw: true });
    const r = run(su, keys);
    const nonPoll = of(su, 'rnd').length - r.waits.length;
    expect(su.draws()).toBe(of(su, 'rnd').length);
    expect(nonPoll).toBe(4); // the mission's two, the alliance's and the war's
  });

  it('comparison mode: every draw after one of E\'s rndKey calls; polls draw nothing', () => {
    const su = scene({ keyed: true, turn: 31 });
    const r = run(su, keys);
    expect(of(su, 'poll')).toHaveLength(r.waits.length);
    const seq = su.ev.filter((e) => e[0] === 'rndKey' || e[0] === 'rnd');
    expect(seq).toEqual([
      ['rndKey', 'diplomacy', 31, 0, 'mission', 18, 4], ['rnd', R(50)], ['rnd', R(50)],
      ['rndKey', 'diplomacy', 31, 0, 'alliance', 4], ['rnd', R(0)],
      ['rndKey', 'diplomacy', 31, 0, 'war', 6], ['rnd', R(40)],
    ]);
  });

  it('a turn past 30 (E has no year table): Whitestone\'s 15, the drift and the first-turn odds read as from turn 16', () => {
    // Whitestone's 15 (turn > 15) at turns 31 and 200, as at 16.
    for (const turn of [16, 31, 200]) {
      const su = setup({ side: 1, computer: true, turn }, (st) => neutral(st, 4, 50, 40));
      run(su);
      expect(su.st.peek(NA + 60), `turn ${turn}`).toBe(40 + 15 - 3 - 10);
    }
    // The drift (a human Highlord, turn > 9, a < 110, Whitestone's diplomat): no shift (both draws
    // 0: p 100, roll 100), then − 1 at turns 10, 31 and 200; none at 9.
    for (const [turn, a] of [[9, 50], [10, 49], [31, 49], [200, 49]] as const) {
      const su = setup({ side: 1, computer: true, turn, byKey: { mission: [0, 0] } }, (st) => {
        setStatus(st, 9, 1);
        diplomatAt(st, 18, 4, 4);
        neutral(st, 4, 50, 40);
      });
      run(su);
      expect(su.ev.filter((e) => e[0] === 'rndKey')[0]).toEqual(['rndKey', 'diplomacy', turn, 1, 'mission', 18, 4]);
      expect(allegianceOf(su.st, 4), `turn ${turn}`).toBe(a);
    }
    // The computer's first-turn odds (turn is 1) are off past 30: r1 of 95 fails at 31 and 200.
    for (const turn of [31, 200]) {
      const hl = setup({ side: 0, computer: true, keyed: true, turn, rnd: [exact(95), exact(95), R(99)] }, (st) => {
        neutral(st, 4, 150, 45);
        st.poke(RX, 4);
      });
      run(hl);
      expect(of(hl, 'rnd')).toHaveLength(3);
      expect(hl.ev.filter((e) => e[0] === 'rndKey')[0]).toEqual(['rndKey', 'diplomacy', turn, 0, 'choose', 4]);
    }
  });
});

// =================================================================================================

describe('what E leaves: narrow write sets', () => {
  const capitals = range(NA + 84, NA + 133);

  it('a computer Highlord, no neutral nation: the diplomats\' list, the capitals, the points, $FCA7, TU+1', () => {
    const su = setup({ side: 0, computer: true, rnd: [R(50), R(50)] }, (st) => {
      setStatus(st, 9, 0);
      diplomatAt(st, 18, 4, 4);
      for (let n = 0; n <= 24; n++) st.poke(NA + 134 + n, 1);
    });
    const changed = changedBy(su.st, () => run(su));
    expect(changed).toEqual([NA + 0, ...capitals, ...range(NA + 134, NA + 158), TU + 1, 0xfca7].sort((a, b) => a - b));
  });

  it('a mission rolled and an alliance made by the computer: the allegiance, the diplomats, the status', () => {
    const su = setup({ side: 0, computer: true, rnd: [R(90), R(90), R(5), R(0)] }, (st) => {
      setStatus(st, 9, 0);
      diplomatAt(st, 18, 4, 4);
      neutral(st, 4, 150, 40);
      st.poke(RX, 4);
      for (let j = 0; j < 20; j++) st.poke(TU + 222 + j, 255);
    });
    const changed = changedBy(su.st, () => run(su));
    // Nation 4's diplomats (8 and 9) join the list (NA + 1, NA + 2) and become active (TU + 458).
    expect(changed).toEqual([
      NA + 0, NA + 1, NA + 2, NA + 36, NA + 60, ...capitals, NA + 134 + 4,
      TU + 1, TU + 87, TU + 458 + 8, TU + 458 + 9, TU + 582 + 4, TU + 607 + 4, 0xfca7,
    ].sort((a, b) => a - b));
  });

  it('dragons-border both ways: on, Lemish (9) with three dragons near joins; off, the next candidate (11) does', () => {
    // Candidates 9 (chance 45 − 3 − 10 = 32) and 11 (17). Three of the Highlord's dragons in slots
    // 0 to 2 near (32, 19). On: each found unit read by its slot, three dragons, 9 kept. Off: every
    // pass reads slot 255 (no dragon there), 9 passed over, 11 tried. The roll (R(0)) makes it.
    const go = (fix: boolean) => {
      const su = setup({ side: 0, computer: true, fixes: { 'dragons-border': fix }, rnd: [R(0)],
        search: (p) => (p.range === 6 ? [0, 1, 2].map((slot) => ({ slot, distance: 1 })) : []) }, (st) => {
        neutral(st, 9, 150, 45);
        neutral(st, 11, 150, 30);
        for (let k = 0; k < 3; k++) unit(st, 120 + k, { type: 5, owner: 0, slot: k, at: [32, 19] });
      });
      const changed = changedBy(su.st, () => run(su));
      return { changed, st: su.st };
    };
    const on = go(true);
    const off = go(false);
    // The joining nation's status (low + 50 × 0) and its two diplomats (tens 2): 9's, or 11's.
    const own = (n: number) => [TU + 607 + n, TU + 458 + 2 * n, TU + 458 + 2 * n + 1];
    for (const a of own(9)) expect(on.changed).toContain(a);
    for (const a of own(11)) expect(on.changed).not.toContain(a);
    for (const a of own(11)) expect(off.changed).toContain(a);
    for (const a of own(9)) expect(off.changed).not.toContain(a);
    // Otherwise the same addresses.
    expect(on.changed.filter((a) => !own(9).includes(a))).toEqual(off.changed.filter((a) => !own(11).includes(a)));
    // And the values: the status bytes, the neutral list left (11, or 9, with its chance).
    expect([statusOf(on.st, 9), statusOf(on.st, 11)]).toEqual([0, 2]);
    expect([statusOf(off.st, 9), statusOf(off.st, 11)]).toEqual([2, 0]);
    expect([on.st.peek(NA + 36), on.st.peek(NA + 60)]).toEqual([11, 17]);
    expect([off.st.peek(NA + 36), off.st.peek(NA + 60)]).toEqual([9, 32]);
    expect([on.st.peek(TU + 458 + 18), off.st.peek(TU + 458 + 22)]).toEqual([20, 20]);
  });

  it('a unit placed: its fields, the slot, the totals, the listing, the map', () => {
    const su = setup({ side: 0, computer: true, keyed: true, byKey: { choose: [R(0)], alliance: [R(0)] } }, (st) => {
      neutral(st, 4, 200, 40);
      st.poke(RX, 4);
      country(st, 4, 14, 22, 12, 22);
      unit(st, 173, { nation: 4, type: 0, troops: 40 });
      st.poke(TU + 330, 5);
      for (let j = 0; j < 20; j++) st.poke(TU + 222 + j, 255);
    });
    const changed = changedBy(su.st, () => run(su));
    // TU + 6 gets slot 0 (unchanged); the allegiance stays 200.
    expect(changed).toEqual([
      arr(0, 173), arr(6, 173), arr(7, 173), arr(9, 173), SL + 0,
      TU + 1, TU + 47, TU + 87, TU + 458 + 8, TU + 458 + 9, TU + 607 + 4,
      NA + 0, NA + 1, NA + 36, NA + 60, ...capitals,
      UD + 0, UD + 1, UD + 2, MAP + 70 * 17 + 18, 0xfca7,
    ].sort((a, b) => a - b));
  });
});
