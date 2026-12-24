// Module D, checked against docs/rules/movement.md: registration; the start (the first worked
// example, with and without a screen, and after the map view); the key reader and the main menu's
// keys; CURSOR; GET (an empty square, an enemy stack before and after the last turn, one unit, the
// list); RECON (its draw, its key, its estimate with the FAC); LAST; QUAD; MAP; MENU, DELAY, SAVE and
// COMBAT; the selection (a fleet next to an enemy patrol) and the unit menu by type; PATROL; NEXT.

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { KeyWait } from '../../engine/api';
import { Module } from '../../engine/rules/context';
import { TU, UN } from '../../engine/state/block';
import { NEW_MODULES } from '../index';
import { mapRoutines } from '../map/routines';
import {
  afresh, arr, at, bottomCalls, type Call, centred, clearLine, cursor, DOWN, headingCalls, KEY, last, LEFT, MENU_TEXTS,
  menuText, name, plain, RIGHT, run, setup, SP, UP, unit, word,
} from './fixture';
import { movementPhase, reconFactor, reconTroops } from './phase';

afterEach(() => vi.restoreAllMocks());

const MAIN = (selected: number): KeyWait => ({ kind: 'menu', title: 'MOVEMENT', options: MENU_TEXTS.slice(0, 7), selected });
const MAIN_COLUMNS = [0, 7, 11, 17, 22, 27, 31];
const mainItems = (sel: number): Call[] =>
  MAIN_COLUMNS.flatMap((c, i) => [...(i === sel ? [['inverse']] : []), ...at(23, 1 + c), ...menuText(i), ['normal']]);
const prompt = (p: string): Call[] => [...at(23, 1), ['spc', 38], ...at(23, 1), ['inverse'], ['print', p], ['print', ' OR PRESS <SPACE> TO EXIT'], ['normal']];
const cursorWait = (x: number, y: number, p = 'MOVE CURSOR'): KeyWait => ({ kind: 'cursor', prompt: p, x, y });
const json = (w: unknown) => JSON.stringify(w);

describe('module D: registration', () => {
  it('is NEW_MODULES[Module.Movement], 4', () => {
    expect(Module.Movement).toBe(4);
    expect(NEW_MODULES[Module.Movement]).toBe(movementPhase);
  });

  it('does nothing until it is first resumed', () => {
    const fx = setup({ screen: true });
    movementPhase(fx.ctx, { fromMap: false, afterNews: false });
    expect(fx.log).toEqual([]);
    expect(fx.writes).toEqual([]);
  });
});

describe('module D: the start (the first worked example)', () => {
  it("draws Whitestone's start and waits in the main menu, CURSOR selected", () => {
    const fx = setup({ screen: true, side: 1, turn: 8, delay: 3 });
    const r = run(fx, []);
    expect(r.waits).toHaveLength(1);
    expect(json(r.waits[0])).toBe(json(MAIN(0)));
    expect(fx.log).toEqual([
      ...afresh(27, 21),
      ...headingCalls(8, 1),
      ...mainItems(0),
      ...bottomCalls(27, 21),
    ]);
    // The heading's figures: the year 349, the season JUL/AUG (text 40).
    expect(headingCalls(8, 1)).toContainEqual(['num', 349]);
    expect(headingCalls(8, 1)).toEqual(expect.arrayContaining(menuText(40)));
    expect(fx.writes).toEqual([[TU + 16, 27], [TU + 17, 21]]);
    expect(fx.draws()).toBe(0);
    expect(fx.said).toEqual([]);
  });

  it("puts the Highlord's cursor at (41, 21)", () => {
    const fx = setup({ screen: true, side: 0 });
    run(fx, []);
    expect(fx.log.slice(0, afresh(41, 21).length)).toEqual(afresh(41, 21));
    expect(fx.writes).toEqual([[TU + 16, 41], [TU + 17, 21]]);
  });

  it('headless, gives the same wait and writes, and nothing else', () => {
    const fx = setup({ side: 1 });
    const r = run(fx, []);
    expect(json(r.waits[0])).toBe(json(MAIN(0)));
    expect(fx.writes).toEqual([[TU + 16, 27], [TU + 17, 21]]);
    expect(fx.ctx.screen).toBeUndefined();
  });

  it('after the map view, takes the cursor from TU+6 and TU+7 and writes nothing', () => {
    const fx = setup({ screen: true }, (st) => {
      st.poke(TU + 6, 50);
      st.poke(TU + 7, 30);
    });
    const r = run(fx, [], { fromMap: true });
    expect(json(r.waits[0])).toBe(json(MAIN(0)));
    expect(fx.log.slice(0, afresh(50, 30).length)).toEqual(afresh(50, 30));
    expect(fx.writes).toEqual([]);
  });

  it('the heading wraps the season and counts the year from turn 1', () => {
    expect(headingCalls(1, 0)).toContainEqual(['num', 348]);
    const fx = setup({ screen: true, turn: 1 });
    run(fx, []);
    expect(fx.log).toEqual(expect.arrayContaining([...menuText(38)]));
    const fx2 = setup({ screen: true, turn: 10 });
    run(fx2, []);
    // turn 10: the turns past 9, the year 349, the season 4 (WINTER, text 42).
    const h = fx2.log.findIndex((c) => c[0] === 'print' && c[1] === ' MOVEMENT    ');
    expect(fx2.log.slice(h + 1, h + 5)).toEqual(menuText(42));
    expect(fx2.log).toContainEqual(['num', 349]);
  });

  it('the bottom line prints the terrain (word t + 53) and the country (name c)', () => {
    const fx = setup({ screen: true }, (st) => {
      st.poke(0xedf8 + 70 * 21 + 41, 30);
      st.poke(TU + 94 + 30, 11);
      // Column 41 (above 39: the data 255 further on) is country 9 from row 0.
      st.poke(0xe42f + 41, 4);
      for (let i = 0; i < 6; i++) st.poke(0xe23b + 4 + 255 + i, (7 << 5) | 9);
    });
    run(fx, []);
    const tail = fx.log.slice(fx.log.length - bottomCalls(41, 21, 11, 9).length);
    expect(tail).toEqual(bottomCalls(41, 21, 11, 9));
  });
});

describe('module D: the main menu and the key reader', () => {
  it('an arrow redraws the old item plainly, then the new inverted; up and down redraw in place', () => {
    const fx = setup({ screen: true });
    let r = run(fx, []);
    const n = fx.log.length;
    const fx2 = setup({ screen: true });
    r = run(fx2, [RIGHT]);
    expect(json(last(r.waits))).toBe(json(MAIN(1)));
    expect(fx2.log.slice(n)).toEqual([
      ...at(23, 1), ...menuText(0), ['normal'], ['inverse'], ...at(23, 8), ...menuText(1), ['normal'],
    ]);
    const fx3 = setup({ screen: true });
    r = run(fx3, [DOWN]);
    expect(json(last(r.waits))).toBe(json(MAIN(0)));
    expect(fx3.log.slice(n)).toEqual([...at(23, 1), ...menuText(0), ['normal'], ['inverse'], ...at(23, 1), ...menuText(0), ['normal']]);
  });

  it('wraps left from CURSOR to MENU, and takes J, K, I, M as arrows', () => {
    expect(json(last(run(setup(), [LEFT]).waits))).toBe(json(MAIN(6)));
    expect(json(last(run(setup(), [74]).waits))).toBe(json(MAIN(6)));
    expect(json(last(run(setup(), [75, 75]).waits))).toBe(json(MAIN(2)));
    expect(json(last(run(setup(), [RIGHT, 73]).waits))).toBe(json(MAIN(1)));
    expect(json(last(run(setup(), [RIGHT, 77]).waits))).toBe(json(MAIN(1)));
  });

  it('ignores small letters and other keys, drawing nothing', () => {
    const fx = setup({ screen: true });
    const n = run(setup({ screen: true }), []).waits.length;
    const r = run(fx, [107, 106, 88, 13, 48]);
    expect(r.waits).toHaveLength(n + 5);
    for (const w of r.waits) expect(json(w)).toBe(json(MAIN(0)));
    const base = setup({ screen: true });
    run(base, []);
    expect(fx.log).toEqual(base.log);
  });
});

describe('module D: CURSOR', () => {
  it('prompts, moves the cursor a square a key with its pokes, and follows it in the wait', () => {
    const fx = setup({ screen: true });
    run(fx, []);
    const n = fx.log.length;
    const fy = setup({ screen: true });
    const r = run(fy, [SP, KEY.E, KEY.S]);
    expect(r.waits.map(json)).toEqual([MAIN(0), cursorWait(41, 21), cursorWait(42, 21), cursorWait(42, 22)].map(json));
    expect(fy.log.slice(n)).toEqual([
      ...prompt('MOVE CURSOR'),
      ['poke', 8, 41], ['poke', 9, 21], ['poke', 235, 255], ['poke', 804, 1], ['poke', 799, 2], ['map.moveCursor'],
      ...bottomCalls(42, 21),
      ['poke', 8, 42], ['poke', 9, 21], ['poke', 235, 255], ['poke', 804, 1], ['poke', 799, 4], ['map.moveCursor'],
      ...bottomCalls(42, 22),
    ]);
  });

  it('takes the arrows and the digits, and ignores a step off the map', () => {
    const r = run(setup(), [SP, 8, 11, 57, 51, 49, 55]);
    // W, N, NE, SE, SW, NW from (41, 21).
    expect(r.waits.slice(2).map((w) => [(w as { x: number }).x, (w as { y: number }).y])).toEqual(
      [[40, 21], [40, 20], [41, 19], [42, 20], [41, 21], [40, 20]],
    );
    const fx = setup({ screen: true }, (st) => {
      st.poke(TU + 6, 69);
      st.poke(TU + 7, 0);
    });
    const r2 = run(fx, [SP], { fromMap: true });
    const n = fx.log.length;
    const fy = setup({ screen: true }, (st) => {
      st.poke(TU + 6, 69);
      st.poke(TU + 7, 0);
    });
    const r3 = run(fy, [SP, KEY.E, KEY.N, KEY.NE, 65], { fromMap: true });
    expect(r3.waits.slice(r2.waits.length).map(json)).toEqual([cursorWait(69, 0), cursorWait(69, 0), cursorWait(69, 0), cursorWait(69, 0)].map(json));
    expect(fy.log.length).toBe(n);
  });

  it('on space clears the bottom lines and draws the main menu with GET selected', () => {
    const fx = setup({ screen: true });
    run(fx, [SP]);
    const n = fx.log.length;
    const fy = setup({ screen: true });
    const r = run(fy, [SP, SP]);
    expect(json(last(r.waits))).toBe(json(MAIN(1)));
    expect(fy.log.slice(n)).toEqual([['call', 3549], ...headingCalls(8, 0), ...mainItems(1), ...bottomCalls(41, 21)]);
  });
});

describe('module D: GET', () => {
  const unitMenu = (opts: string[], selected = 0): KeyWait => ({ kind: 'menu', title: 'UNIT', options: opts, selected });
  const GROUND = ['MOVE', 'EXIT', 'ATTACK', 'NEXT', 'ITEM'];

  it('on an empty square goes to the cursor at once, without the heading', () => {
    const fx = setup({ screen: true });
    run(fx, [RIGHT]);
    const n = fx.log.length;
    const fy = setup({ screen: true });
    const r = run(fy, [RIGHT, SP]);
    expect(json(last(r.waits))).toBe(json(cursorWait(41, 21)));
    expect(fy.log.slice(n)).toEqual(prompt('MOVE CURSOR'));
  });

  it("on the enemy's stack before the last turn goes back to the main menu's keys, drawing nothing", () => {
    const prep = (st: Parameters<NonNullable<Parameters<typeof setup>[1]>>[0]) => unit(st, 30, { owner: 1, slot: 4, at: [41, 21] });
    const fx = setup({ screen: true }, prep);
    run(fx, [RIGHT]);
    const n = fx.log.length;
    const fy = setup({ screen: true }, prep);
    const r = run(fy, [RIGHT, SP]);
    expect(json(last(r.waits))).toBe(json(MAIN(1)));
    expect(fy.log.length).toBe(n);
    // UN+0 has the listing's slot.
    expect(fy.st.peek(UN)).toBe(4);
    // The keys work as the main menu's: an arrow redraws.
    const fz = setup({ screen: true }, prep);
    const r2 = run(fz, [RIGHT, SP, RIGHT]);
    expect(json(last(r2.waits))).toBe(json(MAIN(2)));
  });

  it("after the last turn takes the enemy's unit, and side becomes its side", () => {
    const fx = setup({ turn: 31, last: 30 }, (st) => unit(st, 30, { owner: 1, slot: 4, at: [41, 21], type: 5 }));
    const r = run(fx, [RIGHT, SP]);
    expect(json(last(r.waits))).toBe(json(unitMenu(['MOVE', 'EXIT', 'ATTACK', 'NEXT']))); // a dragon's
    // TU+6 … TU+15: the unit's ten bytes.
    for (let k = 0; k <= 9; k++) expect(fx.st.peek(TU + 6 + k)).toBe(fx.st.peek(arr(k, 30)));
  });

  it("selects a lone unit: LAST's square, the baseline, the panel and the unit menu", () => {
    const fx = setup({ screen: true }, (st) => unit(st, 12, { slot: 7, at: [41, 21], troops: 300, quality: 4, item: 2, op: 17, fatigue: 3, ordinal: 2, race: 5, nation: 9, fort: 1 }));
    run(fx, [RIGHT]);
    const n = fx.log.length;
    const w0 = fx.writes.length;
    const fy = setup({ screen: true }, (st) => unit(st, 12, { slot: 7, at: [41, 21], troops: 300, quality: 4, item: 2, op: 17, fatigue: 3, ordinal: 2, race: 5, nation: 9, fort: 1 }));
    const r = run(fy, [RIGHT, SP]);
    expect(json(last(r.waits))).toBe(json(unitMenu(GROUND)));
    expect(fy.writes.slice(w0)).toEqual([
      [UN, 7], [TU + 16, 41], [TU + 17, 21],
      ...Array.from({ length: 10 }, (_, k) => [TU + 6 + k, fy.st.peek(arr(k, 12))]),
    ]);
    const unitLines = [
      ...at(22, 1), ['spc', 39], ...at(22, 1),
      ['print', 'QUALITY:'], ['num', 4], ['print', '  '], ['print', 'FATIGUE:'], ['num', 3], ['print', '  '],
      ['print', 'OP:'], ['num', 17], ['print', '  '], ['print', 'FORT:'], ['num', 1],
      ...at(23, 1), ['spc', 38], ...at(23, 1), ['print', 'NO ATTACK  '],
      ['print', 'ITEM:'], ...word(144), ['print', '  '],
    ];
    expect(fy.log.slice(n)).toEqual([
      ...centred(41, 21),
      ['call', 3549], ...at(21, 1), ...name(9), ['print', ' '], ...word(22), ['print', ' '], ...word(35), ['print', ' '], ...word(8),
      ...at(21, 35), ['print', '#:'], ['num', 300], ['cr'], ...unitLines,
      ...clearLine(), ...at(24, 1),
      ['inverse'], ...menuText(12), ['normal'], ['print', ' '],
      ...menuText(13), ['normal'], ['print', ' '],
      ...menuText(14), ['normal'], ['print', ' '],
      ...menuText(15), ['normal'], ['print', ' '],
      ...menuText(16), ['normal'], ['print', ' '],
    ]);
  });

  describe('the list of two or more units', () => {
    const prep = (st: Parameters<NonNullable<Parameters<typeof setup>[1]>>[0]) => {
      unit(st, 12, { slot: 7, at: [41, 21], nation: 3 });
      unit(st, 13, { slot: 9, at: [41, 21], nation: 4, type: 1 });
    };
    const UNITS = (selected: number): KeyWait => ({ kind: 'menu', title: 'UNITS', options: ['UNIT 1', 'UNIT 2', 'EXIT'], selected });

    it('draws the box and the lines, and moves with the down and up keys only', () => {
      const fx = setup({ screen: true }, prep);
      run(fx, [RIGHT]);
      const n = fx.log.length;
      const fy = setup({ screen: true }, prep);
      const r = run(fy, [RIGHT, SP, RIGHT, LEFT, 65, DOWN, 77, 77, UP]);
      expect(r.waits.slice(2).map(json)).toEqual([UNITS(0), UNITS(0), UNITS(0), UNITS(0), UNITS(1), UNITS(2), UNITS(0), UNITS(2)].map(json));
      const line = (i: number, inv: boolean, nat?: number, type?: number): Call[] => [
        ...(inv ? [['inverse']] : []), ...at(2 + 2 * i, 3), ['num', i + 1], ['print', ')'], ['normal'], ...at(2 + 2 * i, 7),
        ...(nat === undefined ? [['print', 'EXIT'], ['cr']] : [...name(nat), ['print', ' '], ...word(21), ['print', ' '], ...word(31), ['print', ' '], ...word(8 + type!)]),
      ];
      expect(fy.log.slice(n, n + 3 + line(0, true, 3, 0).length + line(1, false, 4, 1).length + line(2, false).length)).toEqual([
        ['home'], ['call', 3528], ['boxAt', 0, 0, 39, 23], ...line(0, true, 3, 0), ...line(1, false, 4, 1), ...line(2, false),
      ]);
      const after = fy.log.slice(n + 3 + line(0, true, 3, 0).length + line(1, false, 4, 1).length + line(2, false).length);
      expect(after.slice(0, line(0, false, 3, 0).length + line(1, true, 4, 1).length)).toEqual([...line(0, false, 3, 0), ...line(1, true, 4, 1)]);
    });

    it('headless writes 39 to $FCA7 for the box', () => {
      const fx = setup({}, prep);
      run(fx, [RIGHT, SP]);
      expect(fx.writes).toContainEqual([0xfca7, 39]);
    });

    it("choosing the second unit puts its slot first in UN and selects it", () => {
      const fx = setup({}, prep);
      const r = run(fx, [RIGHT, SP, DOWN, SP]);
      expect(fx.st.peek(UN)).toBe(9);
      expect(json(last(r.waits))).toBe(json(unitMenu(GROUND)));
      for (let k = 0; k <= 9; k++) expect(fx.st.peek(TU + 6 + k)).toBe(fx.st.peek(arr(k, 13)));
    });

    it('EXIT redraws the map screen and the main menu with CURSOR selected', () => {
      const fx = setup({ screen: true }, prep);
      const r = run(fx, [RIGHT, SP, UP, SP]);
      expect(json(last(r.waits))).toBe(json(MAIN(0)));
      // The map screen afresh is centred on the last unit the lines loaded (the second unit's square).
      expect(fx.log).toEqual(expect.arrayContaining(afresh(41, 21)));
      expect(fx.st.peek(UN)).toBe(7);
    });
  });
});

describe('module D: RECON', () => {
  const enemies = (troops: number[]) => (st: Parameters<NonNullable<Parameters<typeof setup>[1]>>[0]) => {
    troops.forEach((t, i) => unit(st, 40 + i, { owner: 1, slot: 10 + i, at: [41, 21], troops: t }));
  };

  it('draws once, says and prints the estimate, and waits for space (the FAC case: 38, not 39)', () => {
    const fx = setup({ screen: true, rnd: [0.125], keyed: true }, enemies([20, 29]));
    run(fx, [RIGHT, RIGHT]);
    const n = fx.log.length;
    const fy = setup({ screen: true, rnd: [0.125], keyed: true }, enemies([20, 29]));
    const r = run(fy, [RIGHT, RIGHT, SP, 65, 13, SP]);
    expect(r.waits.slice(3, 6).map(json)).toEqual([0, 1, 2].map(() => json({ kind: 'space', screen: 'enemy strength' })));
    expect(fy.ev).toEqual([['rndKey', 'recon', 8, 0, 41, 21], ['rnd', 0.125], ['say', 'ENEMY STRENGTH: 38']]);
    expect(fy.draws()).toBe(1);
    expect(fy.log.slice(n, n + 11)).toEqual([
      ['call', 3549], ...at(22, 1), ['print', 'ENEMY STRENGTH: '], ['num', 38], ['cr'], ...at(24, 1),
      ['inverse'], ['print', 'PRESS <SPACE> TO CONTINUE'], ['normal'],
    ]);
    // Then CURSOR: the heading, the bottom line, the prompt.
    expect(fy.log.slice(n + 11)).toEqual([...headingCalls(8, 0), ...bottomCalls(41, 21), ...prompt('MOVE CURSOR')]);
    expect(json(last(r.waits))).toBe(json(cursorWait(41, 21)));
    // Plain JavaScript would give 39 here (78 ÷ 100 × 50).
    expect(Math.floor(50 * (78 / 100))).toBe(39);
  });

  it('stores 70 + RND × 64 before the estimate (the FAC case: 3371)', () => {
    const r = 0.7760361197870225;
    expect(reconFactor(r)).not.toBe(70 + r * 64);
    expect(Math.floor(2817 * ((70 + r * 64) / 100))).toBe(3370);
    const fx = setup({ rnd: [r] }, enemies([470, 470, 470, 470, 470, 466]));
    run(fx, [RIGHT, RIGHT, SP]);
    expect(fx.said).toEqual(['ENEMY STRENGTH: 3371']);
    expect(reconTroops(2817, reconFactor(r))).toBe(3371);
  });

  it('draws headless all the same, and counts at most the first 11 units listed', () => {
    const fx = setup({ rnd: [0.5] }, enemies(Array.from({ length: 12 }, () => 10)));
    run(fx, [RIGHT, RIGHT, SP]);
    // 1 + 11 × 10 = 111; × 102 ÷ 100 = 113.
    expect(fx.said).toEqual([`ENEMY STRENGTH: ${reconTroops(111, reconFactor(0.5))}`]);
    expect(reconTroops(111, reconFactor(0.5))).toBe(113);
    expect(fx.draws()).toBe(1);
  });

  it('does nothing on an empty square or its own stack but go back to the cursor', () => {
    for (const prep of [undefined, (st: Parameters<NonNullable<Parameters<typeof setup>[1]>>[0]) => unit(st, 5, { slot: 1, at: [41, 21] })]) {
      const fx = setup({ screen: true }, prep);
      run(fx, [RIGHT, RIGHT]);
      const n = fx.log.length;
      const fy = setup({ screen: true }, prep);
      const r = run(fy, [RIGHT, RIGHT, SP]);
      expect(fy.draws()).toBe(0);
      expect(fy.log.slice(n)).toEqual([...headingCalls(8, 0), ...bottomCalls(41, 21), ...prompt('MOVE CURSOR')]);
      expect(json(last(r.waits))).toBe(json(cursorWait(41, 21)));
    }
  });
});

describe('module D: LAST, QUAD and MAP', () => {
  it('LAST centres on TU+16 and TU+17', () => {
    const fx = setup({ screen: true }, (st) => {
      st.poke(TU + 6, 30);
      st.poke(TU + 7, 10);
      st.poke(TU + 16, 12);
      st.poke(TU + 17, 13);
    });
    run(fx, [RIGHT, RIGHT, RIGHT], { fromMap: true });
    const n = fx.log.length;
    const r = run(fx, [SP], { fromMap: true });
    void r;
    const fy = setup({ screen: true }, (st) => {
      st.poke(TU + 6, 30);
      st.poke(TU + 7, 10);
      st.poke(TU + 16, 12);
      st.poke(TU + 17, 13);
    });
    const r2 = run(fy, [RIGHT, RIGHT, RIGHT, SP], { fromMap: true });
    expect(fy.log.slice(n)).toEqual([...centred(12, 13), ...headingCalls(8, 0), ...bottomCalls(12, 13), ...prompt('MOVE CURSOR')]);
    expect(json(last(r2.waits))).toBe(json(cursorWait(12, 13)));
  });

  const QUAD = (selected: number): KeyWait => ({ kind: 'menu', title: 'QUADRANT MAP', options: ['1', '2', '3', '4', '5', '6', '7', '8', '9'], selected });
  const quadItem = (i: number): Call[] => [...at(22 + Math.floor(i / 3), 13 + 6 * (i % 3)), ['num', i + 1], ['normal']];

  it('QUAD draws its nine items with 5 selected, and moves a row with up and down', () => {
    const fx = setup({ screen: true });
    run(fx, [RIGHT, RIGHT, RIGHT, RIGHT]);
    const n = fx.log.length;
    const fy = setup({ screen: true });
    const r = run(fy, [RIGHT, RIGHT, RIGHT, RIGHT, SP, DOWN, DOWN, UP, RIGHT, LEFT, LEFT, LEFT]);
    expect(r.waits.slice(5).map(json)).toEqual([QUAD(4), QUAD(7), QUAD(1), QUAD(7), QUAD(8), QUAD(7), QUAD(6), QUAD(5)].map(json));
    expect(fy.log.slice(n, n + 7 + 9 * 4 + 1)).toEqual([
      ['call', 3549], ...at(21, 13), ['inverse'], ['print', 'QUADRANT MAP'], ['cr'], ['normal'],
      ...[0, 1, 2, 3, 4, 5, 6, 7, 8].flatMap((i) => [...(i === 4 ? [['inverse']] : []), ...quadItem(i)]),
    ]);
    expect(fy.log.slice(n + 7 + 9 * 4 + 1, n + 7 + 9 * 4 + 1 + 9)).toEqual([...quadItem(4), ['inverse'], ...quadItem(7)]);
  });

  it.each([[4, 34, 21], [0, 14, 12], [8, 54, 36], [6, 14, 36], [5, 54, 21]])('QUAD %i puts the cursor at (%i, %i)', (q, x, y) => {
    const keys = [RIGHT, RIGHT, RIGHT, RIGHT, SP];
    const moves = { 4: [], 0: [UP, LEFT], 8: [DOWN, RIGHT], 6: [DOWN, LEFT], 5: [RIGHT] }[q as 0 | 4 | 5 | 6 | 8];
    const fx = setup({ screen: true });
    run(fx, [...keys, ...moves]);
    const n = fx.log.length;
    const fy = setup({ screen: true });
    const r = run(fy, [...keys, ...moves, SP]);
    expect(json(last(r.waits))).toBe(json(cursorWait(x, y)));
    expect(fy.log.slice(n, n + centred(x, y).length + 1)).toEqual([...centred(x, y), ['call', 3549]]);
  });

  it('MAP returns 0, flipping 880 and writing the cursor to TU+6 and TU+7, then $09 = 0', () => {
    const fx = setup({ screen: true });
    run(fx, [LEFT]);
    const n = fx.log.length;
    const w = fx.writes.length;
    const fy = setup({ screen: true });
    const r = run(fy, [LEFT, LEFT, SP, KEY.E]);
    expect(r.next).toBe(Module.MapView);
    expect(r.keysLeft).toBe(1);
    expect(fy.log.slice(n + 15)).toEqual([['home'], ['call', 3528], ['peek', 880], ['poke', 880, 1], ['poke', 9, 0]]);
    expect(fy.writes.slice(w)).toEqual([[TU + 6, 41], [TU + 7, 21]]);
    expect(fy.real!.ram[880]).toBe(1);
    expect(fy.real!.ram[9]).toBe(0);
    // And back from 1 to 0.
    const fz = setup({ screen: true });
    fz.real!.ram[880] = 1;
    run(fz, [LEFT, LEFT, SP]);
    expect(fz.real!.ram[880]).toBe(0);
  });

  it('MAP headless writes TU+6 and TU+7 only', () => {
    const fx = setup({ side: 1 });
    const r = run(fx, [KEY.S, LEFT, LEFT, SP]);
    expect(r.next).toBe(0);
    expect(fx.writes).toEqual([[TU + 16, 27], [TU + 17, 21], [TU + 6, 27], [TU + 7, 21]]);
  });
});

describe('module D: MENU, DELAY, SAVE and COMBAT', () => {
  const MENU = (selected: number): KeyWait => ({ kind: 'menu', title: 'MENU', options: ['COMBAT', 'SAVE', 'MENU', 'DELAY'], selected });
  const menuItems = (sel: number, delay: number): Call[] => [0, 8, 14, 20].flatMap((c, i) => [
    ...(i === sel ? [['inverse']] : []), ...at(23, 1 + c), ...menuText(i + 7), ...(i === 3 ? [['print', '('], ['num', delay], ['print', ')']] : []), ['normal'],
  ]);

  it('MENU clears row 23 and draws its items with the delay', () => {
    const fx = setup({ screen: true, delay: 4 });
    run(fx, [LEFT]);
    const n = fx.log.length;
    const fy = setup({ screen: true, delay: 4 });
    const r = run(fy, [LEFT, SP]);
    expect(json(last(r.waits))).toBe(json(MENU(0)));
    expect(fy.log.slice(n)).toEqual([...at(23, 1), ['spc', 37], ...headingCalls(8, 0), ...menuItems(0, 4), ...bottomCalls(41, 21)]);
  });

  it('DELAY counts UN+30 up, 9 back to 1, and draws MENU again with DELAY selected', () => {
    const fx = setup({ delay: 8 });
    const r = run(fx, [LEFT, SP, LEFT, SP, SP]);
    expect(json(last(r.waits))).toBe(json(MENU(3)));
    expect(fx.st.peek(UN + 30)).toBe(1);
    const fy = setup({ screen: true, delay: 2 });
    run(fy, [LEFT, SP, LEFT]);
    const n = fy.log.length;
    const fz = setup({ screen: true, delay: 2 });
    run(fz, [LEFT, SP, LEFT, SP]);
    expect(fz.log.slice(n)).toEqual([...headingCalls(8, 0), ...menuItems(3, 3), ...bottomCalls(41, 21)]);
  });

  it("MENU's MENU goes back to the cursor", () => {
    const r = run(setup(), [LEFT, SP, RIGHT, RIGHT, SP]);
    expect(json(last(r.waits))).toBe(json(cursorWait(41, 21)));
  });

  it('SAVE returns 7 with $09 = 7', () => {
    const fx = setup({ screen: true });
    const r = run(fx, [LEFT, SP, RIGHT, SP]);
    expect(r.next).toBe(Module.Save);
    expect(fx.log[fx.log.length - 1]).toEqual(['poke', 9, 7]);
    const fy = setup();
    expect(run(fy, [LEFT, SP, RIGHT, SP]).next).toBe(7);
    expect(fy.writes).toEqual([[TU + 16, 41], [TU + 17, 21]]);
  });

  const COMMENCE = (selected: number): KeyWait => ({ kind: 'menu', title: 'COMMENCE COMBAT?', options: ['NO', 'YES'], selected });
  const yn = (sel: number): Call[] => [0, 1].flatMap((i) => [...(i === sel ? [['inverse']] : []), ...at(22, 25 + 3 * i), ...menuText(19 + i), ['normal']]);

  it('COMMENCE COMBAT? draws every item again after an arrow; NO goes to the main menu', () => {
    const fx = setup({ screen: true });
    run(fx, [LEFT, SP]);
    const n = fx.log.length;
    const fy = setup({ screen: true });
    const r = run(fy, [LEFT, SP, SP, RIGHT, LEFT, SP]);
    expect(r.waits.slice(3).map(json)).toEqual([COMMENCE(0), COMMENCE(1), COMMENCE(0), MAIN(0)].map(json));
    expect(fy.log.slice(n, n + 7 + yn(0).length * 3)).toEqual([
      ['call', 3549], ['inverse'], ...at(22, 8), ['print', 'COMMENCE COMBAT?'], ['normal'], ['print', ' '], ...yn(0), ...yn(1), ...yn(0),
    ]);
  });

  it('YES returns 10 with $09 = 10, then UN = 1', () => {
    const fx = setup({ screen: true });
    const r = run(fx, [LEFT, SP, SP, RIGHT, SP]);
    expect(r.next).toBe(Module.Naval);
    expect(fx.log[fx.log.length - 1]).toEqual(['poke', 9, 10]);
    expect(fx.writes[fx.writes.length - 1]).toEqual([UN, 1]);
    const fy = setup();
    expect(run(fy, [LEFT, SP, SP, LEFT, SP]).next).toBe(10);
    expect(fy.writes).toEqual([[TU + 16, 41], [TU + 17, 21], [UN, 1]]);
  });

  it('after the last turn COMBAT goes straight to the main menu', () => {
    const fx = setup({ screen: true, turn: 31, last: 30 });
    run(fx, [LEFT, SP]);
    const n = fx.log.length;
    const fy = setup({ screen: true, turn: 31, last: 30 });
    const r = run(fy, [LEFT, SP, SP]);
    expect(json(last(r.waits))).toBe(json(MAIN(0)));
    expect(fy.log.slice(n)).toEqual([...headingCalls(31, 0), ...mainItems(0), ...bottomCalls(41, 21)]);
  });
});

describe('module D: the unit menu', () => {
  const pick = (type: number, f: Parameters<typeof unit>[2] = {}) => (st: Parameters<NonNullable<Parameters<typeof setup>[1]>>[0]) =>
    unit(st, 12, { slot: 7, at: [41, 21], type, ...f });

  it.each([
    [0, ['MOVE', 'EXIT', 'ATTACK', 'NEXT', 'ITEM']],
    [1, ['MOVE', 'EXIT', 'ATTACK', 'NEXT', 'ITEM']],
    [7, ['MOVE', 'EXIT', 'ATTACK', 'NEXT', 'ITEM']],
    [8, ['MOVE', 'EXIT', 'ATTACK', 'NEXT', 'ITEM']],
    [9, ['MOVE', 'EXIT', 'ATTACK', 'NEXT', 'ITEM']],
    [2, ['MOVE', 'EXIT', 'ATTACK', 'NEXT', '(UN)LOAD', 'PATROL']],
    [3, ['MOVE', 'EXIT', 'ATTACK', 'NEXT', '(UN)LOAD']],
    [4, ['MOVE', 'EXIT', 'ATTACK', 'NEXT', '(UN)LOAD']],
    [6, ['MOVE', 'EXIT', 'ATTACK', 'NEXT', '(UN)LOAD']],
    [5, ['MOVE', 'EXIT', 'ATTACK', 'NEXT']],
  ])('type %i shows %j', (type, options) => {
    const r = run(setup({}, pick(type)), [RIGHT, SP]);
    expect(json(last(r.waits))).toBe(json({ kind: 'menu', title: 'UNIT', options, selected: 0 }));
  });

  it('an arrow draws the whole menu again from row 24, column 1', () => {
    const fx = setup({ screen: true }, pick(5));
    run(fx, [RIGHT, SP]);
    const n = fx.log.length;
    const fy = setup({ screen: true }, pick(5));
    const r = run(fy, [RIGHT, SP, LEFT, 65]);
    expect(r.waits.slice(3).map(json)).toEqual([0, 1].map(() => json({ kind: 'menu', title: 'UNIT', options: ['MOVE', 'EXIT', 'ATTACK', 'NEXT'], selected: 3 })));
    expect(fy.log.slice(n)).toEqual([
      ...at(24, 1),
      ...menuText(12), ['normal'], ['print', ' '], ...menuText(13), ['normal'], ['print', ' '],
      ...menuText(14), ['normal'], ['print', ' '], ['inverse'], ...menuText(15), ['normal'], ['print', ' '],
    ]);
  });

  it('PATROL toggles a fleet\'s patrol (0 to 1, 2 to 1) and comes back with EXIT selected', () => {
    for (const [from, to] of [[0, 1], [1, 0], [2, 1]] as const) {
      const fx = setup({}, pick(2, { patrol: from, nation: 9 }));
      const r = run(fx, [RIGHT, SP, LEFT, SP]);
      expect(fx.st.peek(arr(3, 12))).toBe(9 + 32 * to);
      expect(json(last(r.waits))).toBe(json({ kind: 'menu', title: 'UNIT', options: ['MOVE', 'EXIT', 'ATTACK', 'NEXT', '(UN)LOAD', 'PATROL'], selected: 1 }));
    }
  });

  it("a fleet selected next to an enemy patrol gets patrol 2 in its U3", () => {
    const fx = setup({}, (st) => {
      unit(st, 12, { slot: 7, at: [41, 21], type: 2, nation: 9 });
      unit(st, 50, { owner: 1, slot: 3, at: [42, 21], type: 2, patrol: 1 });
    });
    const spy = vi.spyOn(mapRoutines, 'searchUnits');
    run(fx, [RIGHT, SP]);
    expect(fx.st.peek(arr(3, 12))).toBe(9 + 64);
    expect(spy).toHaveBeenCalledWith(fx.st, fx.ctx.tables, {
      originSlot: 7, originSide: 0, targetSide: 1, x: 41, y: 21, budget: 99, facing: 0, arcTest: 128, range: 2, defaultHeight: 5, stopAtFirst: 0,
    });
    // Without a patrol among the enemy fleets found, nothing is written.
    const fy = setup({}, (st) => {
      unit(st, 12, { slot: 7, at: [41, 21], type: 2, nation: 9 });
      unit(st, 50, { owner: 1, slot: 3, at: [42, 21], type: 2, patrol: 0 });
      unit(st, 51, { owner: 1, slot: 4, at: [42, 21], type: 0, patrol: 1 });
    });
    run(fy, [RIGHT, SP]);
    expect(fy.st.peek(arr(3, 12))).toBe(9);
  });
});

describe('module D: NEXT', () => {
  it("passes the stop check and selects the side's next unit with a slot on the map", () => {
    const fx = setup({ screen: true }, (st) => {
      unit(st, 12, { slot: 7, at: [41, 21] });
      unit(st, 13, { slot: 255 }); // no slot
      unit(st, 14, { owner: 1, slot: 2, at: [5, 5] }); // the other side's
      unit(st, 15, { slot: 8, at: [10, 12] });
      st.poke(arr(7, 16), 9); // a slot, but off the map
      st.poke(arr(6, 16), 0);
    });
    run(fx, [RIGHT, SP, RIGHT, RIGHT]);
    const n = fx.log.length;
    const fy = setup({ screen: true }, (st) => {
      unit(st, 12, { slot: 7, at: [41, 21] });
      unit(st, 13, { slot: 255 });
      unit(st, 14, { owner: 1, slot: 2, at: [5, 5] });
      unit(st, 15, { slot: 8, at: [10, 12] });
    });
    const r = run(fy, [RIGHT, SP, RIGHT, RIGHT, RIGHT, SP]);
    expect(json(last(r.waits))).toBe(json({ kind: 'menu', title: 'UNIT', options: ['MOVE', 'EXIT', 'ATTACK', 'NEXT', 'ITEM'], selected: 0 }));
    expect(fy.st.peek(UN)).toBe(8);
    expect(fy.st.peek(TU + 16)).toBe(10);
    expect(fy.st.peek(TU + 17)).toBe(12);
    // The square drawn plain for unit 14 (a slot, the other side's), then the window centred twice.
    const tail = fy.log.slice(n);
    expect(tail.slice(tail.length > 0 ? 0 : 0)).toEqual(expect.arrayContaining([...plain(41, 21), ...centred(10, 12)]));
    void cursor;
  });
});
