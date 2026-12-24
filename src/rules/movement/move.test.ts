// Module D's MOVE, checked against docs/rules/movement.md ("MOVE", "After a move") and the phase's
// part of movement-steps.md: the direction wait; a step's writes, draw, key and screen; the fatigue
// roll (its FAC case); refused steps by hand (the listing's bytes the only writes); the MOVE menu;
// EXIT, ABORT and ABORT 1 SQ after several steps, byte by byte; the stop check's two messages and
// `stack-limits` both ways; AUTO MOVE (the next unit, the tries, the progress check, the
// destination one square away); a fleet, loaded, into the Maelstrom; the patrol stops; a wizard;
// ABORT 1 SQ's low byte and `abort-refund`.

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { KeyWait } from '../../engine/api';
import { MAP, TU, UD, UN } from '../../engine/state/block';
import { mapRoutines } from '../map/routines';
import {
  arr, at, bottomCalls, clearLine, DOWN, KEY, last, LEFT, menuText, message, plain, RIGHT, run,
  rep, setTerrain, setup, SP, unit, type UnitFields, UP, word,
} from './fixture';
import { movementPhase } from './phase';
import { fatigueRoll } from './move';

afterEach(() => vi.restoreAllMocks());

const json = (w: unknown) => JSON.stringify(w);
const DIR = (x: number, y: number): KeyWait => ({ kind: 'direction', x, y });
const MOVE_MENU = (selected: number, two = false): KeyWait => ({
  kind: 'menu', title: 'MOVE', options: two ? ['EXIT', 'ABORT'] : ['EXIT', 'ABORT', 'ABORT 1 SQ', 'AUTO MOVE'], selected,
});
const UNIT_MENU = (selected: number, options = ['MOVE', 'EXIT', 'ATTACK', 'NEXT', 'ITEM']): KeyWait => ({ kind: 'menu', title: 'UNIT', options, selected });
const CURSOR = (x: number, y: number): KeyWait => ({ kind: 'cursor', prompt: 'MOVE CURSOR', x, y });
/** GET on the cursor's square (41, 21), then MOVE. */
const TO_MOVE = [RIGHT, SP, SP];
type Prep = (st: Parameters<NonNullable<Parameters<typeof setup>[1]>>[0]) => void;
const mover = (f: UnitFields = {}): Prep => (st) => unit(st, 12, { slot: 7, at: [41, 21], op: 20, fatigue: 2, ordinal: 3, race: 4, fort: 2, ...f });
const pos = (st: { peek(a: number): number }, side: number, slot: number) => [st.peek(UD + 4 * (slot + 180 * side)), st.peek(UD + 4 * (slot + 180 * side) + 1)];
const bytes = (st: { peek(a: number): number }, u: number) => Array.from({ length: 10 }, (_, k) => st.peek(arr(k, u)));

describe('module D: MOVE, the direction wait', () => {
  it('waits for a direction at the unit\'s square; other keys and directions off the map are ignored', () => {
    const fx = setup({}, mover({ at: [69, 21] }));
    fx.st.poke(TU + 6, 69);
    fx.st.poke(TU + 7, 21);
    const r = run(fx, [RIGHT, SP, SP, KEY.E, 65, 97], { fromMap: true });
    expect(r.waits.slice(3).map(json)).toEqual([DIR(69, 21), DIR(69, 21), DIR(69, 21), DIR(69, 21)].map(json));
    expect(fx.draws()).toBe(0);
  });

  it('on space at once goes to the MOVE menu, drawn on row 24, EXIT selected', () => {
    const fx = setup({ screen: true }, mover());
    run(fx, TO_MOVE);
    const n = fx.log.length;
    const fy = setup({ screen: true }, mover());
    const r = run(fy, [...TO_MOVE, SP]);
    expect(json(last(r.waits))).toBe(json(MOVE_MENU(0)));
    expect(fy.log.slice(n)).toEqual([
      ...clearLine(),
      ['inverse'], ...at(24, 1), ...menuText(27), ['normal'],
      ...at(24, 7), ...menuText(28), ['normal'],
      ...at(24, 14), ...menuText(29), ['normal'],
      ...at(24, 26), ...menuText(30), ['normal'],
    ]);
  });

  it("MOVE's start draws the bottom line, and a unit on the Maelstrom gets no direction wait", () => {
    const fx = setup({ screen: true }, mover());
    run(fx, [RIGHT, SP]);
    const n = fx.log.length;
    const fy = setup({ screen: true }, mover());
    run(fy, TO_MOVE);
    expect(fy.log.slice(n)).toEqual(bottomCalls(41, 21));
    const fz = setup({}, (st) => {
      mover({ type: 3 })(st);
      setTerrain(st, 41, 21, 12);
    });
    const r = run(fz, TO_MOVE);
    expect(json(last(r.waits))).toBe(json(UNIT_MENU(0, ['MOVE', 'EXIT', 'ATTACK', 'NEXT', '(UN)LOAD'])));
  });
});

describe('module D: a step', () => {
  it('writes the unit\'s bytes, moves it, draws once with its key, and waits for the next direction', () => {
    const fx = setup({ screen: true, rnd: [0.9], keyed: true }, mover());
    run(fx, TO_MOVE);
    const n = fx.log.length;
    const w = fx.writes.length;
    const fy = setup({ screen: true, rnd: [0.9], keyed: true }, mover());
    const r = run(fy, [...TO_MOVE, KEY.E]);
    expect(json(last(r.waits))).toBe(json(DIR(42, 21)));
    expect(fy.ev).toEqual([['rndKey', 'move', 8, 0, 12], ['rnd', rep(0.9)]]);
    expect(fy.draws()).toBe(1);
    // Fatigue 2 + 1, op 20 − 1, moved; the orders cleared; the unit moved; the fort cleared.
    const g = UD + 4 * 7;
    expect(fy.writes.slice(w)).toEqual([
      [arr(5, 12), 3 + 30], [arr(2, 12), 19 + 64], [arr(8, 12), 0], [arr(9, 12), 63],
      [g, 255], [g + 1, 255], [MAP + 70 * 21 + 41, 21], [g + 1, 21], [g, 42], [MAP + 70 * 21 + 42, 21 | 128],
      [arr(4, 12), 4],
    ]);
    expect(fy.log.slice(n)).toEqual([
      ['poke', 8, 41], ['poke', 9, 21], ['poke', 235, 7], ['poke', 804, 1], ['poke', 800, 0], ['poke', 799, 2], ['map.movedUnit', 41, 21],
      ...at(22, 1), ['spc', 39], ...at(22, 1),
      ['print', 'QUALITY:'], ['num', 3], ['print', '  '], ['print', 'FATIGUE:'], ['num', 3], ['print', '  '],
      ['print', 'OP:'], ['num', 19], ['print', '  '], ['print', 'FORT:'], ['num', 0],
      ...at(23, 1), ['spc', 38], ...at(23, 1), ['print', 'NO ATTACK  '], ['print', 'ITEM:'], ...word(142), ['print', '  '],
      ...bottomCalls(42, 21),
    ]);
  });

  it('headless writes the same bytes and draws the same', () => {
    const a = setup({ screen: true, rnd: [0.9] }, mover());
    const b = setup({ rnd: [0.9] }, mover());
    const keys = [...TO_MOVE, KEY.E, KEY.SE, KEY.S, SP];
    const ra = run(a, keys);
    const rb = run(b, keys);
    expect(rb.waits.map(json)).toEqual(ra.waits.map(json));
    expect(b.writes.filter(([ad]) => ad !== 0xfca7)).toEqual(a.writes.filter(([ad]) => ad !== 0xfca7));
    expect(b.draws()).toBe(3);
  });

  it('the fatigue roll: 100 × RND stored, against 20 + 30 × the class', () => {
    // The stored roll differs from plain JavaScript's product (the FAC case of the roll's value).
    const r = 0.0004997501248453773;
    expect(fatigueRoll(r)).not.toBe(r * 100);
    expect(fatigueRoll(r)).toBe(0.04997501248726621);
    // At the threshold: a stored 20 is not below 20, so the unit tires.
    const at20 = 0.20000000001164153;
    expect(fatigueRoll(at20)).toBe(20);
    const ground = (rnd: number, f: UnitFields = {}) => {
      const fx = setup({ rnd: [rnd] }, mover(f));
      run(fx, [...TO_MOVE, KEY.E]);
      return Math.floor(fx.st.peek(arr(5, 12)) / 10);
    };
    expect(ground(at20)).toBe(3);
    expect(ground(0.19999)).toBe(2);
    expect(ground(0.4999, { type: 3 })).toBe(2);
    expect(ground(0.5, { type: 3 })).toBe(3);
    expect(ground(0.99, { fatigue: 24 })).toBe(24);
    expect(ground(0.99, { type: 6 })).toBe(2);
    expect(ground(0.99999, { type: 9 })).toBe(2);
  });

  it('a wizard pays no OP; a citadel does', () => {
    const fx = setup({ rnd: [0.9] }, mover({ type: 9, op: 5 }));
    run(fx, [...TO_MOVE, KEY.E]);
    expect(fx.st.peek(arr(2, 12))).toBe(5 + 64);
    const fy = setup({ rnd: [0.9] }, mover({ type: 6, op: 5 }));
    run(fy, [...TO_MOVE, KEY.E]);
    expect(fy.st.peek(arr(2, 12))).toBe(4 + 64);
  });

  it("a first step is always possible, for the OP there is; after it, no OP is no step", () => {
    const fx = setup({ rnd: [0.9, 0.9] }, mover({ op: 0 }));
    const r = run(fx, [...TO_MOVE, KEY.E, KEY.E]);
    expect(fx.st.peek(arr(2, 12))).toBe(64);
    expect(r.waits.slice(3).map(json)).toEqual([DIR(41, 21), DIR(42, 21), DIR(42, 21)].map(json));
    expect(fx.draws()).toBe(1);
  });
});

describe('module D: a refused step by hand', () => {
  it('waits again, drawing nothing; the listing\'s UN bytes are its only writes', () => {
    const prep: Prep = (st) => {
      mover()(st);
      unit(st, 40, { owner: 1, slot: 11, at: [42, 21] });
      unit(st, 41, { owner: 1, slot: 13, at: [42, 21] });
    };
    const fx = setup({ screen: true }, prep);
    run(fx, TO_MOVE);
    const n = fx.log.length;
    const w = fx.writes.length;
    const fy = setup({ screen: true }, prep);
    const r = run(fy, [...TO_MOVE, KEY.E]);
    expect(json(last(r.waits))).toBe(json(DIR(41, 21)));
    expect(fy.log.length).toBe(n);
    expect(fy.writes.slice(w)).toEqual([[UN, 11], [UN + 1, 13]]);
    expect(fy.draws()).toBe(0);
  });

  it('a step off the map writes nothing at all', () => {
    const fx = setup({}, mover({ at: [41, 0] }));
    fx.st.poke(TU + 6, 41);
    fx.st.poke(TU + 7, 0);
    run(fx, [RIGHT, SP, SP], { fromMap: true });
    const w = fx.writes.length;
    const fy = setup({}, mover({ at: [41, 0] }));
    fy.st.poke(TU + 6, 41);
    fy.st.poke(TU + 7, 0);
    run(fy, [RIGHT, SP, SP, KEY.N], { fromMap: true });
    expect(fy.writes.length).toBe(w);
  });
});

describe('module D: after a move', () => {
  const twoSteps = [...TO_MOVE, KEY.E, KEY.E];

  it('space ends the move: the stopping square drawn plain, then EXIT keeps the move as the new baseline', () => {
    const fx = setup({ screen: true, rnd: [0.9, 0.1] }, mover());
    run(fx, [...twoSteps, SP]);
    const n = fx.log.length;
    const fy = setup({ screen: true, rnd: [0.9, 0.1] }, mover());
    const r = run(fy, [...twoSteps, SP, SP]);
    expect(fy.log.slice(n, n + 3)).toEqual(plain(43, 21));
    expect(json(last(r.waits))).toBe(json(UNIT_MENU(1)));
    expect(Array.from({ length: 10 }, (_, k) => fy.st.peek(TU + 6 + k))).toEqual(bytes(fy.st, 12));
    // A later ABORT returns here, not to the move's start.
    const fz = setup({ rnd: [0.9, 0.1, 0.9] }, mover());
    run(fz, [...twoSteps, SP, SP, LEFT, SP, KEY.E, SP, RIGHT, SP]);
    expect(pos(fz.st, 0, 7)).toEqual([43, 21]);
  });

  it('ABORT after two steps restores the ten bytes with one more point of fatigue, and the square', () => {
    const prep = mover({ a8: 44, a9: 22, patrol: 1, onPatrol: 1 });
    const fx = setup({ screen: true, rnd: [0.9, 0.9] }, prep);
    const before = bytes(fx.st, 12);
    run(fx, [...twoSteps, SP, RIGHT]);
    const w = fx.writes.length;
    const n = fx.log.length;
    const r = run(setup({ screen: true, rnd: [0.9, 0.9] }, prep), [...twoSteps, SP, RIGHT, SP]);
    const fy = setup({ screen: true, rnd: [0.9, 0.9] }, prep);
    run(fy, [...twoSteps, SP, RIGHT, SP]);
    expect(json(last(r.waits))).toBe(json(UNIT_MENU(0)));
    const after = bytes(fy.st, 12);
    expect(after).toEqual([...before.slice(0, 5), before[5]! + 10, ...before.slice(6)]);
    expect(pos(fy.st, 0, 7)).toEqual([41, 21]);
    expect(fy.st.peek(MAP + 70 * 21 + 41)).toBe(21 | 128);
    expect(fy.st.peek(MAP + 70 * 21 + 43)).toBe(21);
    // The writes: the unit's ten bytes, U5 and U2 again, the slot's position and the two squares' marks, TU+6 … TU+15.
    const allowed = new Set([...Array.from({ length: 10 }, (_, k) => arr(k, 12)), UD + 28, UD + 29, MAP + 70 * 21 + 41, MAP + 70 * 21 + 43,
      ...Array.from({ length: 10 }, (_, k) => TU + 6 + k)]);
    for (const [a] of fy.writes.slice(w)) expect(allowed.has(a)).toBe(true);
    expect(Array.from({ length: 10 }, (_, k) => fy.st.peek(TU + 6 + k))).toEqual(after);
    // The screen: the square plain, remove's and place's display calls, the unit's lines, centred, the panel.
    const tail = fy.log.slice(n);
    expect(tail.slice(0, 3 + 4 + 1)).toEqual([
      ...plain(43, 21), ['poke', 8, 43], ['poke', 9, 21], ['poke', 251, 0], ['poke', 235, 7], ['map.changedSquare', 43, 21],
    ].slice(0, 8));
    expect(tail).toContainEqual(['map.changedSquare']);
    // A second ABORT adds another point.
    const fz = setup({ rnd: [0.9, 0.9] }, prep);
    run(fz, [...twoSteps, SP, RIGHT, SP, SP, SP, RIGHT, SP]);
    expect(fz.st.peek(arr(5, 12))).toBe(before[5]! + 20);
  });

  it('ABORT 1 SQ takes back the last step and its cost (not the fatigue), and goes on from there', () => {
    const fx = setup({ screen: true, rnd: [0.9, 0.9] }, mover());
    const r = run(fx, [...twoSteps, SP, RIGHT, RIGHT, SP]);
    expect(json(last(r.waits))).toBe(json(DIR(42, 21)));
    expect(pos(fx.st, 0, 7)).toEqual([42, 21]);
    // op 20 − 2 + 1; fatigue 2 + 2; moved.
    expect(fx.st.peek(arr(2, 12))).toBe(19 + 64);
    expect(fx.st.peek(arr(5, 12))).toBe(3 + 40);
    // At once again: the same square, moveCost 0 since MOVE's start.
    const fy = setup({ rnd: [0.9, 0.9] }, mover());
    const r2 = run(fy, [...twoSteps, SP, RIGHT, RIGHT, SP, SP, RIGHT, RIGHT, SP]);
    expect(json(last(r2.waits))).toBe(json(DIR(42, 21)));
    expect(fy.st.peek(arr(2, 12))).toBe(19 + 64);
    // ABORT then returns to the move's start.
    const fz = setup({ rnd: [0.9, 0.9] }, mover());
    run(fz, [...twoSteps, SP, RIGHT, RIGHT, SP, SP, RIGHT, SP]);
    expect(pos(fz.st, 0, 7)).toEqual([41, 21]);
  });

  it('ABORT 1 SQ gives back the cost of a step then refused at its cost test (abort-refund off); on, nothing', () => {
    for (const [o, op] of [[{ fixes: { 'abort-refund': false } }, 1], [{ originalBugs: true }, 1], [{}, 0]] as const) {
      const fx = setup({ rnd: [0.9], ...o }, mover({ op: 0, moved: 1 }));
      const r = run(fx, [...TO_MOVE, KEY.E, SP, RIGHT, RIGHT, SP]);
      expect(json(last(r.waits))).toBe(json(DIR(41, 21)));
      expect(fx.st.peek(arr(2, 12))).toBe(op + 64);
      expect(fx.draws()).toBe(0);
    }
  });

  describe('ABORT 1 SQ and the abort-refund fix', () => {
    const STEP_BACK = [KEY.E, SP, RIGHT, RIGHT, SP];
    const u2 = (fx: { st: { peek(a: number): number } }) => fx.st.peek(arr(2, 12));
    /** Forest ahead of the second step (terrain 2): a class-0 unit pays 2 for it. */
    const forest = (f: UnitFields): Prep => (st) => { mover(f)(st); setTerrain(st, 43, 21, 2); };

    it('a wizard (fix on): step and ABORT 1 SQ again and again leave OP where it started, with no draws but the steps own', () => {
      const fx = setup({ rnd: [0.9, 0.9, 0.9] }, mover({ type: 9, op: 62, onPatrol: 1 }));
      run(fx, [...TO_MOVE, ...STEP_BACK, ...STEP_BACK, ...STEP_BACK]);
      expect(u2(fx)).toBe(62 + 64 + 128);
      expect(fx.draws()).toBe(3);
    });

    it('a non-wizard (fix on): a dearer step refused after a paid one gives back the paid one only', () => {
      const keys = [...TO_MOVE, KEY.E, KEY.E, SP, RIGHT, RIGHT, SP];
      const on = setup({ rnd: [0.9] }, forest({ op: 2 }));
      const r = run(on, keys);
      expect(json(last(r.waits))).toBe(json(DIR(41, 21)));
      expect(u2(on)).toBe(2 + 64);
      expect(on.draws()).toBe(1);
      const off = setup({ rnd: [0.9], fixes: { 'abort-refund': false } }, forest({ op: 2 }));
      run(off, keys);
      expect(u2(off)).toBe(3 + 64);
    });

    it('a second ABORT 1 SQ at once gives back nothing (fix on)', () => {
      const keys = [...TO_MOVE, KEY.E, KEY.E, SP, RIGHT, RIGHT, SP, SP, RIGHT, RIGHT, SP];
      const fx = setup({ rnd: [0.9] }, forest({ op: 2 }));
      run(fx, keys);
      expect(u2(fx)).toBe(2 + 64);
    });

    it('a refused step leaves what was paid as it was', () => {
      // Step (pays 1), a step refused (the same dearer square), ABORT 1 SQ: still the first step's 1.
      const fx = setup({ rnd: [0.9] }, forest({ op: 2 }));
      run(fx, [...TO_MOVE, KEY.E, KEY.E, KEY.E, SP, RIGHT, RIGHT, SP]);
      expect(u2(fx)).toBe(2 + 64);
    });

    it('a new MOVE sets what was paid to 0: ABORT 1 SQ in it gives back nothing', () => {
      const fx = setup({ rnd: [0.9] }, forest({ op: 2 }));
      // Step (pays 1), end the move, ABORT 1 SQ is not offered there; start a move again by EXIT, MOVE.
      run(fx, [...TO_MOVE, KEY.E, SP, SP, LEFT, SP, SP, RIGHT, RIGHT, SP]);
      expect(u2(fx)).toBe(1 + 64);
    });

    it("with the original's bugs (or the rules group off) a wizard's sum past 255 is stored as its low byte", () => {
      for (const o of [{ originalBugs: true }, { fixes: { rules: false } }, { fixes: { 'abort-refund': false } }]) {
        const one = setup({ rnd: [0.9], ...o }, mover({ type: 9, op: 62, onPatrol: 1 }));
        run(one, [...TO_MOVE, ...STEP_BACK]);
        // moveCost 1 each time: 62 + 1; moved 64; onPatrol 128.
        expect(u2(one)).toBe(63 + 64 + 128);
        const two = setup({ rnd: [0.9, 0.9], ...o }, mover({ type: 9, op: 62, onPatrol: 1 }));
        run(two, [...TO_MOVE, ...STEP_BACK, ...STEP_BACK]);
        // op 64: 64 + 64 + 128 = 256, low byte 0.
        expect(u2(two)).toBe(0);
        const three = setup({ rnd: [0.9, 0.9, 0.9], ...o }, mover({ type: 9, op: 62, onPatrol: 1 }));
        run(three, [...TO_MOVE, ...STEP_BACK, ...STEP_BACK, ...STEP_BACK]);
        // op 65: 65 + 64 + 128 = 257, low byte 1.
        expect(u2(three)).toBe(1);
        const four = setup({ rnd: [0.9, 0.9, 0.9, 0.9], ...o }, mover({ type: 9, op: 62, onPatrol: 0 }));
        run(four, [...TO_MOVE, ...STEP_BACK, ...STEP_BACK, ...STEP_BACK, ...STEP_BACK]);
        // op 66, no patrol: 66 + 64 = 130.
        expect(u2(four)).toBe(130);
      }
    });

    it('ABORT 1 SQ writes only the bytes the doc names (fix on)', () => {
      const before = setup({ rnd: [0.9] }, mover());
      run(before, [...TO_MOVE, KEY.E, SP, RIGHT, RIGHT]);
      const w = before.writes.length;
      const fx = setup({ rnd: [0.9] }, mover());
      run(fx, [...TO_MOVE, KEY.E, SP, RIGHT, RIGHT, SP]);
      // The unit's square emptied (UD, then the map's occupied bit), U5 and U2, and the unit placed
      // on the square it left (UD, the map): no other byte.
      expect(fx.writes.slice(w)).toEqual([
        [UD + 4 * 7, 255], [UD + 4 * 7 + 1, 255], [MAP + 70 * 21 + 42, 21],
        [arr(5, 12), 3 + 10 * 3], [arr(2, 12), 20 + 64],
        [UD + 4 * 7 + 1, 21], [UD + 4 * 7, 41], [MAP + 70 * 21 + 41, 149],
      ]);
    });
  });
});

describe('module D: the stop check', () => {
  const big = (st: Parameters<Prep>[0], u: number, slot: number, at: [number, number], type = 0) => unit(st, u, { slot, at, type });

  it('ILLEGAL STACKING!!: a third big unit stops and is sent back by ABORT', () => {
    const prep: Prep = (st) => {
      mover()(st);
      big(st, 20, 1, [42, 21]);
      big(st, 21, 2, [42, 21]);
    };
    const fx = setup({ screen: true, rnd: [0.9], delay: 2 }, prep);
    run(fx, [...TO_MOVE, KEY.E]);
    const n = fx.log.length;
    const fy = setup({ screen: true, rnd: [0.9], delay: 2 }, prep);
    const r = run(fy, [...TO_MOVE, KEY.E, SP]);
    expect(fy.said).toEqual(['ILLEGAL STACKING!!']);
    expect(json(last(r.waits))).toBe(json(UNIT_MENU(0)));
    expect(fy.log.slice(n, n + message('ILLEGAL STACKING!!', 2).length)).toEqual(message('ILLEGAL STACKING!!', 2));
    expect(pos(fy.st, 0, 7)).toEqual([41, 21]);
    // The fatigue from before the move (2), plus one.
    expect(fy.st.peek(arr(5, 12))).toBe(3 + 30);
    // The step to the square was allowed (one limit broken) but the unit can't stay: no MOVE menu.
    expect(r.waits.map((w) => (w as { title?: string }).title)).not.toContain('MOVE');
  });

  it('a step onto a square broken by one limit is refused when it would use the last OP', () => {
    const fx = setup({ rnd: [0.9] }, (st) => {
      mover({ op: 1, moved: 1 })(st);
      big(st, 20, 1, [42, 21]);
      big(st, 21, 2, [42, 21]);
    });
    const r = run(fx, [...TO_MOVE, KEY.E]);
    expect(json(last(r.waits))).toBe(json(DIR(41, 21)));
  });

  it('ILLEGAL TERRAIN!!: a pegasus may fly over the sea but not stay there', () => {
    const fx = setup({ screen: true, rnd: [0.9] }, (st) => {
      mover({ type: 3 })(st);
      setTerrain(st, 42, 21, 11);
    });
    const r = run(fx, [...TO_MOVE, KEY.E, SP]);
    expect(fx.said).toEqual(['ILLEGAL TERRAIN!!']);
    expect(json(last(r.waits))).toBe(json(UNIT_MENU(0, ['MOVE', 'EXIT', 'ATTACK', 'NEXT', '(UN)LOAD'])));
    expect(pos(fx.st, 0, 7)).toEqual([41, 21]);
  });

  it('a citadel over the sea passes the stop check and stays', () => {
    const fx = setup({ rnd: [0.9] }, (st) => {
      mover({ type: 6 })(st);
      setTerrain(st, 42, 21, 11);
    });
    const r = run(fx, [...TO_MOVE, KEY.E, SP]);
    expect(fx.said).toEqual([]);
    expect(json(last(r.waits))).toBe(json(CURSOR(42, 21)));
  });

  it('ILLEGAL STACKING!! with eleven units listed', () => {
    const fx = setup({ rnd: [0.9] }, (st) => {
      mover({ type: 7 })(st);
      for (let i = 0; i < 10; i++) unit(st, 100 + i, { slot: 20 + i, at: [42, 21], type: 7 });
    });
    run(fx, [...TO_MOVE, KEY.E, SP]);
    expect(fx.said).toEqual(['ILLEGAL STACKING!!']);
  });

  describe('both limits broken at once (stack-limits)', () => {
    const prep: Prep = (st) => {
      mover()(st);
      for (let i = 0; i < 3; i++) big(st, 20 + i, 1 + i, [42, 21]);
      for (let i = 0; i < 3; i++) big(st, 30 + i, 10 + i, [42, 21], 3);
    };

    it('the step lets it pass (the MOVE menu has two items), and EXIT keeps no baseline', () => {
      const fx = setup({ rnd: [0.9] }, prep);
      const r = run(fx, [...TO_MOVE, KEY.E, SP]);
      expect(json(last(r.waits))).toBe(json(MOVE_MENU(0, true)));
      const fy = setup({ rnd: [0.9] }, prep);
      const r2 = run(fy, [...TO_MOVE, KEY.E, SP, SP]);
      expect(json(last(r2.waits))).toBe(json(UNIT_MENU(1)));
      // TU+6 … still the bytes before the move.
      expect(fy.st.peek(TU + 8)).toBe(20);
    });

    it('with the fix on, the stop check refuses it', () => {
      const fx = setup({ rnd: [0.9], fixes: { 'stack-limits': true } }, prep);
      const r = run(fx, [...TO_MOVE, KEY.E, SP, SP, SP]);
      expect(fx.said).toEqual(['ILLEGAL STACKING!!']);
      expect(json(last(r.waits))).toBe(json(UNIT_MENU(0)));
      expect(pos(fx.st, 0, 7)).toEqual([41, 21]);
    });

    it('with the fix off (or the original\'s bugs), the unit stays', () => {
      for (const o of [{ fixes: { 'stack-limits': false } }, { originalBugs: true }, { fixes: { rules: false } }]) {
        const fx = setup({ rnd: [0.9], ...o }, prep);
        const r = run(fx, [...TO_MOVE, KEY.E, SP, SP, SP]);
        expect(fx.said).toEqual([]);
        expect(json(last(r.waits))).toBe(json(CURSOR(42, 21)));
      }
    });
  });
});

/** Whether `part` appears in `log` as a run of consecutive calls. */
function hasRun(log: unknown[], part: unknown[]): boolean {
  const a = log.map(json);
  const b = part.map(json);
  for (let i = 0; i + b.length <= a.length; i++) if (b.every((c, j) => a[i + j] === c)) return true;
  return false;
}

describe('module D: AUTO MOVE', () => {
  const pair: Prep = (st) => {
    mover()(st);
    unit(st, 13, { slot: 8, at: [41, 21], op: 20, type: 1 });
  };
  /** GET, the list's first unit, MOVE. */
  const TO_MOVE2 = [RIGHT, SP, SP, SP];

  /** D run with `keys`, `between` done to the state after them, then `more`. */
  function runBetween(fx: ReturnType<typeof setup>, keys: number[], between: () => void, more: number[]): KeyWait[] {
    const gen = movementPhase(fx.ctx, { fromMap: false, afterNews: false });
    const waits: KeyWait[] = [];
    let r = gen.next(0);
    for (const k of keys) {
      waits.push(r.value as KeyWait);
      r = gen.next(k);
    }
    between();
    for (const k of more) {
      waits.push(r.value as KeyWait);
      r = gen.next(k);
    }
    if (!r.done) waits.push(r.value);
    return waits;
  }

  it('sends the next unit of the start square to where the first stopped, step by step, then offers AUTO MOVE again', () => {
    const fx = setup({ screen: true, rnd: Array(6).fill(0.9) }, pair);
    const keys = [...TO_MOVE2, KEY.E, KEY.E, KEY.E, SP, LEFT, SP];
    const r = run(fx, keys);
    expect(json(last(r.waits))).toBe(json(MOVE_MENU(3)));
    expect(pos(fx.st, 0, 8)).toEqual([44, 21]);
    expect(fx.draws()).toBe(6);
    expect(fx.log.filter((c) => c[0] === 'work')).toEqual([['work', 750000], ['work', 750000], ['work', 750000]]);
    // No unit menu and no direction wait for the second unit.
    expect(r.waits.slice(-2).map(json)).toEqual([MOVE_MENU(3), MOVE_MENU(3)].map(json));
    // The destination's square is drawn plain when the first unit's move ends.
    expect(hasRun(fx.log, plain(44, 21))).toBe(true);
    // Space: the second unit passes its stop check; the start square is empty: back to the cursor there.
    const fy = setup({ screen: true, rnd: Array(6).fill(0.9) }, pair);
    const r2 = run(fy, [...keys, SP]);
    expect(json(last(r2.waits))).toBe(json(CURSOR(41, 21)));
  });

  it('tries the directions around the first, never straight back, and stops after four steps that made too little progress', () => {
    // Leaders (no stacking), the destination (46, 21); then the enemies placed (the second worked by hand).
    const blocks: [number, number][] = [[42, 21], [42, 22], [43, 18], [43, 19], [43, 20], [43, 21], [43, 22], [43, 23], [44, 18], [44, 19], [44, 20]];
    const fx = setup({ rnd: Array(30).fill(0.9), keyed: true }, (st) => {
      unit(st, 12, { slot: 7, at: [41, 21], op: 30, type: 7 });
      unit(st, 13, { slot: 8, at: [41, 21], op: 30, type: 7 });
    });
    const waits = runBetween(fx, [...TO_MOVE2, KEY.E, KEY.E, KEY.E, KEY.E, KEY.E, SP],
      () => blocks.forEach(([x, y], i) => unit(fx.st, 100 + i, { owner: 1, slot: i, at: [x, y] })), [LEFT, SP]);
    // E refused, SE refused, NE (42, 20); then E, SE, NE, S refused, N (42, 19); then SE refused, S straight
    // back skipped, E refused, SW (41, 20); then E (42, 20): one square from the checkpoint (41, 21).
    expect(pos(fx.st, 0, 8)).toEqual([42, 20]);
    expect(fx.draws()).toBe(9);
    expect(json(last(waits))).toBe(json(MOVE_MENU(3)));
    expect(fx.ev.filter((e) => e[0] === 'rndKey').slice(5)).toEqual(Array(4).fill(['rndKey', 'move', 8, 0, 13]));
  });

  it('more than 63 steps ends the auto move', () => {
    const fx = setup({ rnd: Array(140).fill(0.9) }, (st) => {
      unit(st, 12, { slot: 7, at: [0, 21], op: 5, type: 9 });
      unit(st, 13, { slot: 8, at: [0, 21], op: 5, type: 9 });
      st.poke(TU + 6, 0);
      st.poke(TU + 7, 21);
    });
    const r = run(fx, [...TO_MOVE2, ...Array(69).fill(KEY.E), SP, LEFT, SP], { fromMap: true });
    expect(pos(fx.st, 0, 7)).toEqual([69, 21]);
    expect(pos(fx.st, 0, 8)).toEqual([64, 21]);
    expect(fx.draws()).toBe(69 + 64);
    expect(json(last(r.waits))).toBe(json(MOVE_MENU(3)));
  });

  it('one square from the destination, it will not step where it cannot stop', () => {
    const fx = setup({ rnd: Array(8).fill(0.9) }, (st) => {
      unit(st, 12, { slot: 7, at: [41, 21], op: 20, type: 0 });
      unit(st, 13, { slot: 8, at: [41, 21], op: 20, type: 3 });
      unit(st, 20, { slot: 1, at: [42, 21], type: 3 });
      unit(st, 21, { slot: 2, at: [42, 21], type: 4 });
    });
    const r = run(fx, [...TO_MOVE2, KEY.E, SP, LEFT, SP]);
    expect(pos(fx.st, 0, 7)).toEqual([42, 21]);
    expect(pos(fx.st, 0, 8)).toEqual([41, 21]);
    expect(fx.draws()).toBe(1);
    expect(json(last(r.waits))).toBe(json(MOVE_MENU(3)));
  });

  it('a unit with no OP left goes no further', () => {
    const fx = setup({ rnd: Array(8).fill(0.9) }, (st) => {
      mover()(st);
      unit(st, 13, { slot: 8, at: [41, 21], op: 1, moved: 1, type: 1 });
    });
    const r = run(fx, [...TO_MOVE2, KEY.E, KEY.E, KEY.E, SP, LEFT, SP]);
    expect(pos(fx.st, 0, 8)).toEqual([42, 21]);
    expect(json(last(r.waits))).toBe(json(MOVE_MENU(3)));
  });

  it('with the start square left empty, AUTO MOVE ends at the cursor on it', () => {
    const fx = setup({ screen: true, rnd: [0.9] }, mover());
    const r = run(fx, [...TO_MOVE, KEY.E, SP, LEFT, SP]);
    expect(json(last(r.waits))).toBe(json(CURSOR(41, 21)));
  });

  it('a unit that cannot leave the start square is chosen again and again', () => {
    const fx = setup({ rnd: [0.9] }, (st) => {
      mover()(st);
      unit(st, 13, { slot: 8, at: [41, 21], op: 0, moved: 1, type: 1 });
    });
    const r = run(fx, [...TO_MOVE2, KEY.E, SP, LEFT, SP, SP, SP]);
    expect(r.waits.slice(-3).map(json)).toEqual([MOVE_MENU(3), MOVE_MENU(3), MOVE_MENU(3)].map(json));
    expect(pos(fx.st, 0, 8)).toEqual([41, 21]);
    expect(fx.st.peek(TU + 16)).toBe(41);
  });

  it('the MOVE menu with both limits broken and AUTO MOVE selected: nothing inverted, the keys from 3 (left gives 0, by the key reader)', () => {
    // The second unit steps onto a square over the fliers' limit, adding the big units' (stop value 2),
    // then finds every way on blocked: the MOVE menu has two items and its selection is 3.
    const prep: Prep = (st) => {
      unit(st, 12, { slot: 7, at: [41, 21], op: 40, type: 7 });
      unit(st, 13, { slot: 8, at: [41, 21], op: 20, type: 0 });
    };
    const between = (fx: ReturnType<typeof setup>) => () => {
      for (let i = 0; i < 2; i++) unit(fx.st, 20 + i, { slot: 1 + i, at: [42, 21] });
      for (let i = 0; i < 3; i++) unit(fx.st, 30 + i, { slot: 10 + i, at: [42, 21], type: 3 });
      [[43, 21], [43, 22], [43, 20], [42, 22], [42, 20]].forEach(([x, y], i) => unit(fx.st, 100 + i, { owner: 1, slot: i, at: [x!, y!] }));
    };
    const toAuto = [...TO_MOVE2, KEY.E, KEY.E, KEY.E, SP];
    const fx = setup({ screen: true, rnd: Array(8).fill(0.9) }, prep);
    const waits = runBetween(fx, toAuto, between(fx), [LEFT, SP]);
    expect(json(last(waits))).toBe(json(MOVE_MENU(3, true)));
    expect(pos(fx.st, 0, 8)).toEqual([42, 21]);
    // Drawn: the bottom line cleared, then items 0 and 1, neither inverted.
    expect(fx.log.slice(-19)).toEqual([...clearLine(), ...at(24, 1), ...menuText(27), ['normal'], ...at(24, 7), ...menuText(28), ['normal']]);
    // The arrows wrap over the two items: from 3, left gives 0 (2 is past the end).
    const fy = setup({ screen: true, rnd: Array(8).fill(0.9) }, prep);
    const w2 = runBetween(fy, toAuto, between(fy), [LEFT, SP, LEFT, RIGHT, UP, DOWN]);
    expect(w2.slice(-5).map((w) => (w as { selected: number }).selected)).toEqual([3, 0, 1, 1, 1]);
    // An arrow redraws item 3 plainly (its column, 26) and inverts the new one.
    const fz = setup({ screen: true, rnd: Array(8).fill(0.9) }, prep);
    runBetween(fz, toAuto, between(fz), [LEFT, SP]);
    const m = fz.log.length;
    const fw = setup({ screen: true, rnd: Array(8).fill(0.9) }, prep);
    runBetween(fw, toAuto, between(fw), [LEFT, SP, LEFT]);
    expect(fw.log.slice(m)).toEqual([...at(24, 26), ...menuText(30), ['normal'], ['inverse'], ...at(24, 1), ...menuText(27), ['normal']]);
    // Space on 3 is AUTO MOVE: the stop check for the unit just moved, where it can't stop; the
    // message, ABORT (back to its start) and that unit's menu.
    const fv = setup({ rnd: Array(8).fill(0.9) }, prep);
    const w3 = runBetween(fv, toAuto, between(fv), [LEFT, SP, SP]);
    expect(json(last(w3))).toBe(json(UNIT_MENU(0)));
    expect(pos(fv.st, 0, 8)).toEqual([41, 21]);
    expect(fv.said.join(" ")).toContain('ILLEGAL STACKING');
  });
});

describe('module D: fleets', () => {
  const sea = (st: Parameters<Prep>[0], x0: number, x1: number, y0: number, y1: number, t = 11) => {
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) setTerrain(st, x, y, t);
  };

  it('a loaded fleet sails, its cargo untouched, and stops on entering the Maelstrom', () => {
    const fx = setup({ screen: true, rnd: [0.9, 0.9] }, (st) => {
      sea(st, 38, 46, 18, 24);
      setTerrain(st, 43, 21, 12);
      mover({ type: 2, carrying: 1 })(st);
      unit(st, 90, { carrying: 1, a8: 12 });
    });
    const cargo = bytes(fx.st, 90);
    const r = run(fx, [...TO_MOVE.slice(0, 2), SP, KEY.E, KEY.E]);
    expect(json(last(r.waits))).toBe(json(MOVE_MENU(0)));
    expect(pos(fx.st, 0, 7)).toEqual([43, 21]);
    expect(bytes(fx.st, 90)).toEqual(cargo);
    // op 20 − 2: a fleet pays nothing for its cargo.
    expect(fx.st.peek(arr(2, 12)) & 63).toBe(18);
  });

  it('a fleet with patrol 2 does not move, and nothing is written', () => {
    const fx = setup({}, (st) => {
      sea(st, 38, 46, 18, 24);
      mover({ type: 2, patrol: 2 })(st);
    });
    run(fx, TO_MOVE);
    const w = fx.writes.length;
    const fy = setup({}, (st) => {
      sea(st, 38, 46, 18, 24);
      mover({ type: 2, patrol: 2 })(st);
    });
    const r = run(fy, [...TO_MOVE, KEY.E]);
    expect(json(last(r.waits))).toBe(json(MOVE_MENU(0)));
    expect(fy.writes.length).toBe(w);
  });

  it('a fleet that comes next to an enemy patrol stops, its patrol 2', () => {
    const fx = setup({ rnd: [0.9, 0.9] }, (st) => {
      sea(st, 36, 46, 18, 24);
      mover({ type: 2, at: [39, 21], nation: 9 })(st);
      unit(st, 50, { owner: 1, slot: 3, at: [42, 21], type: 2, patrol: 1 });
    });
    fx.st.poke(TU + 6, 39);
    fx.st.poke(TU + 7, 21);
    const spy = vi.spyOn(mapRoutines, 'searchUnits');
    const r = run(fx, [RIGHT, SP, SP, KEY.E, KEY.E, KEY.NE], { fromMap: true });
    expect(pos(fx.st, 0, 7)).toEqual([41, 21]);
    expect(fx.st.peek(arr(3, 12))).toBe(9 + 64);
    expect(json(last(r.waits))).toBe(json(MOVE_MENU(0)));
    expect(fx.draws()).toBe(2);
    expect(spy).toHaveBeenCalled();
  });
});

