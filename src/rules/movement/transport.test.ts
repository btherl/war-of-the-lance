// Module D's transports, checked against docs/rules/movement.md ("The transports: DISPLAY UNITS,
// LOAD, UNLOAD"): the TRANSPORT menu and its messages (NO UNITS LOADED, MAXIMUM LOAD REACHED saying
// the Y/N list, CANNOT LOAD!!); DISPLAY UNITS; LOAD (the search, a pegasus's own square and nation,
// the big units' limits, LOAD UNIT? with its `unit` and every item redrawn, the load's bytes); and
// UNLOAD (the own square first, NEXT SQUARE, each test, the unload's bytes, a moved transport, and
// `unload-full` both ways with no free slot).

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { KeyWait } from '../../engine/api';
import { MAP, SL, TU, UD, UN } from '../../engine/state/block';
import {
  arr, at, LEFT, last, menuText, message, RIGHT, run, setCountryColumn, setStatus, setTerrain, setup, SP, unit, type UnitFields,
} from './fixture';

afterEach(() => vi.restoreAllMocks());

const json = (w: unknown) => JSON.stringify(w);
type Prep = (st: Parameters<NonNullable<Parameters<typeof setup>[1]>>[0]) => void;
const CITADEL_MENU = ['MOVE', 'EXIT', 'ATTACK', 'NEXT', '(UN)LOAD'];
const UNIT_MENU = (selected: number, options = CITADEL_MENU): KeyWait => ({ kind: 'menu', title: 'UNIT', options, selected });
const TRANSPORT = (selected: number): KeyWait => ({ kind: 'menu', title: 'TRANSPORT', options: ['DISPLAY UNITS', 'LOAD', 'UNLOAD', 'EXIT'], selected });
const LOAD_UNIT = (selected: number, u: number): KeyWait => ({ kind: 'menu', title: 'LOAD UNIT?', options: ['NO', 'YES', 'EXIT'], selected, unit: u } as KeyWait);
const UNLOAD = (selected: number, u: number, x: number, y: number, n = 3): KeyWait =>
  ({ kind: 'menu', title: 'UNLOAD', options: ['UNLOAD UNIT', 'EXIT', 'NEXT SQUARE'].slice(0, n), selected, unit: u, at: [x, y] } as KeyWait);
/** GET on the lone transport at (41, 21), then (UN)LOAD. */
const TO_T = [RIGHT, SP, RIGHT, RIGHT, RIGHT, RIGHT, SP];
/** The same with other units in its square: GET's list, its first unit (the transport). */
const TO_T2 = [RIGHT, SP, SP, RIGHT, RIGHT, RIGHT, RIGHT, SP];
const citadel = (f: UnitFields = {}): Prep => (st) => unit(st, 12, { slot: 0, at: [41, 21], type: 6, ...f });
/** Unit u carried by unit 12. */
const aboard = (st: Parameters<Prep>[0], u: number, f: UnitFields = {}) => unit(st, u, { carrying: 1, a8: 12, a9: 5, ...f });
const bytes = (st: { peek(a: number): number }, u: number) => Array.from({ length: 10 }, (_, k) => st.peek(arr(k, u)));
const asked = (waits: KeyWait[], title: string) => waits.filter((w) => w.kind === 'menu' && w.title === title) as (KeyWait & { unit?: number; at?: number[] })[];

describe('module D: the TRANSPORT menu', () => {
  it('opens with DISPLAY UNITS selected, the cargo list cleared to 255', () => {
    const fx = setup({}, (st) => {
      citadel()(st);
      for (let i = 0; i < 10; i++) st.poke(TU + 252 + i, 3);
    });
    const r = run(fx, TO_T);
    expect(json(last(r.waits))).toBe(json(TRANSPORT(0)));
    for (let i = 0; i < 10; i++) expect(fx.st.peek(TU + 252 + i)).toBe(255);
  });

  it('is drawn on row 23 at columns 1, 16, 22 and 30', () => {
    const fx = setup({ screen: true }, citadel());
    run(fx, TO_T);
    expect(fx.log.slice(-17)).toEqual([
      ['inverse'], ...at(23, 1), ...menuText(31), ['normal'],
      ...at(23, 16), ...menuText(32), ['normal'],
      ...at(23, 22), ...menuText(33), ['normal'],
      ...at(23, 30), ...menuText(34), ['normal'],
    ].slice(-17));
  });

  for (const [what, keys] of [['DISPLAY UNITS', [SP]], ['UNLOAD', [RIGHT, RIGHT, SP]]] as [string, number[]][]) {
    it(`${what} with nothing aboard: NO UNITS LOADED said and shown, then the menu again, DISPLAY UNITS selected`, () => {
      const fx = setup({ screen: true }, citadel());
      const r = run(fx, [...TO_T, ...keys]);
      expect(fx.said).toEqual(['NO UNITS LOADED']);
      expect(json(last(r.waits))).toBe(json(TRANSPORT(0)));
      const i = fx.log.findIndex((c) => c[0] === 'print' && c[1] === 'NO UNITS LOADED');
      expect(fx.log.slice(i - 6, i + 3)).toEqual([...at(24, 1), ['spc', 38], ...at(24, 1), ['inverse'], ['print', 'NO UNITS LOADED'], ['normal'], ['delay', 2000]].slice(-9));
      expect(fx.log[i + 3]).toEqual(['call', 3549]);
    });
  }

  it('EXIT goes back to the unit menu, MOVE selected', () => {
    const fx = setup({}, citadel());
    const r = run(fx, [...TO_T, LEFT, SP]);
    expect(json(last(r.waits))).toBe(json(UNIT_MENU(0)));
  });

  it('LOAD with ten aboard: MAXIMUM LOAD REACHED said, printed with a cr, then the Y/N list said and shown', () => {
    const fx = setup({ screen: true }, (st) => {
      citadel({ carrying: 1 })(st);
      for (let i = 0; i < 10; i++) aboard(st, 20 + i, { type: 7 });
    });
    const r = run(fx, [...TO_T, RIGHT, SP]);
    expect(fx.said).toEqual(['MAXIMUM LOAD REACHED', 'YYYYNYN']);
    expect(json(last(r.waits))).toBe(json(TRANSPORT(0)));
    const i = fx.log.findIndex((c) => c[0] === 'print' && c[1] === 'MAXIMUM LOAD REACHED');
    expect(fx.log[i + 1]).toEqual(['cr']);
    expect(fx.log.some((c) => c[0] === 'print' && c[1] === 'YYYYNYN')).toBe(true);
  });
});

describe('module D: DISPLAY UNITS', () => {
  const prep: Prep = (st) => {
    citadel({ carrying: 1 })(st);
    aboard(st, 20, { type: 0, nation: 7, ordinal: 2 });
    aboard(st, 21, { type: 7, nation: 7, ordinal: 3 });
  };

  it('lists the cargo on the box screen with numbers, waits for space (screen `cargo`), then the map afresh and the menu', () => {
    const fx = setup({ screen: true }, prep);
    const r = run(fx, [...TO_T, SP, SP]);
    expect(r.waits.map((w) => w.kind === 'space' ? json(w) : '').filter(Boolean)).toEqual([json({ kind: 'space', screen: 'cargo' })]);
    expect(json(last(r.waits))).toBe(json(TRANSPORT(0)));
    const i = fx.log.findIndex((c) => c[0] === 'num' && c[1] === 1);
    expect(fx.log.slice(i - 2, i + 2)).toEqual([...at(3, 3), ['num', 1], ['print', ') ']]);
    const j = fx.log.findIndex((c) => c[0] === 'num' && c[1] === 2);
    expect(fx.log.slice(j - 2, j)).toEqual(at(5, 3));
    const k = fx.log.findIndex((c) => c[0] === 'print' && c[1] === 'PRESS <SPACE> TO CONTINUE');
    expect(fx.log.slice(k - 3, k)).toEqual([...at(7, 3), ['inverse']]);
    expect(fx.log.slice(k).some((c) => c[0] === 'home')).toBe(true);
  });

  it('other keys at the space wait are ignored', () => {
    const fx = setup({}, prep);
    const r = run(fx, [...TO_T, SP, 65, 66]);
    expect(r.waits.slice(-3).map(json)).toEqual(Array(3).fill(json({ kind: 'space', screen: 'cargo' })));
  });

  it('writes only the cargo list', () => {
    const fx = setup({}, prep);
    run(fx, [...TO_T, SP]);
    const n = fx.writes.length;
    const fy = setup({}, prep);
    run(fy, [...TO_T, SP, SP]);
    expect(fy.writes.slice(n)).toEqual([]);
    expect([fy.st.peek(TU + 252), fy.st.peek(TU + 253), fy.st.peek(TU + 254)]).toEqual([20, 21, 255]);
  });
});

describe('module D: LOAD', () => {
  it('nothing near: CANNOT LOAD!! said and shown, then the unit menu, MOVE selected', () => {
    const fx = setup({ screen: true }, citadel());
    const r = run(fx, [...TO_T, RIGHT, SP]);
    expect(fx.said).toEqual(['CANNOT LOAD!!']);
    expect(json(last(r.waits))).toBe(json(UNIT_MENU(0)));
    const i = fx.log.findIndex((c) => c[0] === 'print' && c[1] === 'CANNOT LOAD!!');
    expect(fx.log.slice(i - 6, i + 8)).toEqual(message('CANNOT LOAD!!'));
  });

  const near: Prep = (st) => {
    citadel({ nation: 7 })(st);
    unit(st, 20, { slot: 1, at: [40, 22], type: 7, nation: 7 });
    unit(st, 21, { slot: 2, at: [42, 21], type: 0, nation: 3, a9: 63, op: 9, patrol: 1 });
    unit(st, 22, { slot: 3, at: [43, 21], type: 7 });
    unit(st, 23, { slot: 4, at: [41, 20], type: 2 });
    unit(st, 40, { owner: 1, slot: 5, at: [41, 22], type: 7 });
  };

  it('offers the moving side\'s units within one square, not fleets to citadels, NO going round, `unit` given', () => {
    const fx = setup({}, near);
    const r = run(fx, [...TO_T, RIGHT, SP, SP, SP]);
    const a = asked(r.waits, 'LOAD UNIT?');
    // In the search's order (DRAW.F's).
    expect(a.map((w) => w.unit)).toEqual([21, 20, 21]);
    expect(json(a[0])).toBe(json(LOAD_UNIT(0, 21)));
  });

  it('LOAD UNIT? draws every item again after an arrow', () => {
    const fx = setup({ screen: true }, near);
    run(fx, [...TO_T, RIGHT, SP]);
    const n = fx.log.length;
    const fy = setup({ screen: true }, near);
    run(fy, [...TO_T, RIGHT, SP, RIGHT]);
    expect(fy.log.slice(n)).toEqual([
      ...at(24, 13), ...menuText(19), ['normal'],
      ['inverse'], ...at(24, 18), ...menuText(20), ['normal'],
      ...at(24, 23), ...menuText(24), ['normal'],
    ]);
  });

  it('YES loads the unit: its bytes, the cargo list, the transport carrying; then the next candidate', () => {
    const fx = setup({}, (st) => {
      near(st);
      st.poke(UD + 4 * 2 + 2, 64 + 9);
    });
    const r = run(fx, [...TO_T, RIGHT, SP, RIGHT, SP]);
    const b = bytes(fx.st, 21);
    expect(b[7]).toBe(255);
    expect(b[3]).toBe(3 + 128 + 32);
    expect(b[8]).toBe(12);
    expect(b[9]).toBe(9);
    expect(fx.st.peek(SL + 2)).toBe(255);
    expect([fx.st.peek(UD + 8), fx.st.peek(UD + 9)]).toEqual([255, 255]);
    expect(fx.st.peek(MAP + 70 * 21 + 42) & 0x80).toBe(0);
    expect(fx.st.peek(TU + 252)).toBe(21);
    expect(fx.st.peek(arr(3, 12)) & 0x80).toBe(0x80);
    // A new baseline: the transport's bytes at TU+6.
    expect(Array.from({ length: 10 }, (_, k) => fx.st.peek(TU + 6 + k))).toEqual(bytes(fx.st, 12));
    expect(json(last(r.waits))).toBe(json(LOAD_UNIT(0, 20)));
  });

  it('the last candidate loaded: the unit menu, MOVE selected', () => {
    const fx = setup({}, (st) => {
      citadel()(st);
      unit(st, 20, { slot: 1, at: [42, 21], type: 7 });
    });
    const r = run(fx, [...TO_T, RIGHT, SP, RIGHT, SP]);
    expect(json(last(r.waits))).toBe(json(UNIT_MENU(0)));
    expect(fx.said).toEqual([]);
  });

  it('EXIT: back to the unit menu, nothing loaded; after a load, no CANNOT LOAD', () => {
    const fx = setup({}, near);
    const r = run(fx, [...TO_T, RIGHT, SP, LEFT, SP]);
    expect(json(last(r.waits))).toBe(json(UNIT_MENU(0)));
    expect(fx.st.peek(arr(7, 21))).toBe(2);
  });

  it('a citadel takes three big units, the others one', () => {
    const fx = setup({}, (st) => {
      citadel({ carrying: 1 })(st);
      aboard(st, 30, { type: 0 });
      aboard(st, 31, { type: 1 });
      aboard(st, 32, { type: 8 });
      unit(st, 20, { slot: 1, at: [42, 21], type: 0 });
      unit(st, 21, { slot: 2, at: [42, 22], type: 7 });
    });
    const r = run(fx, [...TO_T, RIGHT, SP]);
    expect(asked(r.waits, 'LOAD UNIT?').map((w) => w.unit)).toEqual([21]);
    const fy = setup({}, (st) => {
      citadel({ carrying: 1 })(st);
      aboard(st, 30, { type: 0 });
      aboard(st, 31, { type: 1 });
      unit(st, 20, { slot: 1, at: [42, 21], type: 8 });
    });
    const r2 = run(fy, [...TO_T, RIGHT, SP]);
    expect(asked(r2.waits, 'LOAD UNIT?').map((w) => w.unit)).toEqual([20]);
  });

  describe('a pegasus', () => {
    const PEG_MENU = ['MOVE', 'EXIT', 'ATTACK', 'NEXT', '(UN)LOAD'];
    const peg = (f: UnitFields = {}): Prep => (st) => unit(st, 12, { slot: 0, at: [41, 21], type: 3, nation: 7, ...f });

    it('takes only units of its own square and nation, one big unit at most', () => {
      const fx = setup({}, (st) => {
        peg()(st);
        unit(st, 20, { slot: 1, at: [41, 21], type: 0, nation: 7 });
        unit(st, 21, { slot: 2, at: [41, 21], type: 7, nation: 6 });
        unit(st, 22, { slot: 3, at: [42, 21], type: 7, nation: 7 });
        unit(st, 23, { slot: 4, at: [41, 21], type: 1, nation: 7 });
      });
      const r = run(fx, [...TO_T2, RIGHT, SP, RIGHT, SP]);
      const a = asked(r.waits, 'LOAD UNIT?');
      expect(a[0]!.unit).toBe(20);
      // Loaded 20 (big): 23 is big too; 21 is of another nation: nothing more to load.
      expect(json(last(r.waits))).toBe(json(UNIT_MENU(0, PEG_MENU)));
      expect(fx.said).toEqual([]);
    });

    it('alone in its square: CANNOT LOAD!!, though units stand next to it', () => {
      const fx = setup({}, (st) => {
        peg()(st);
        unit(st, 22, { slot: 3, at: [42, 21], type: 7, nation: 7 });
      });
      run(fx, [...TO_T, RIGHT, SP]);
      expect(fx.said).toEqual(['CANNOT LOAD!!']);
    });

    it('offers only its own square for UNLOAD, without NEXT SQUARE', () => {
      const fx = setup({}, (st) => {
        peg({ carrying: 1 })(st);
        aboard(st, 20, { type: 7 });
      });
      const r = run(fx, [...TO_T, RIGHT, RIGHT, SP, RIGHT, RIGHT, SP]);
      expect(asked(r.waits, 'UNLOAD').map(json)).toEqual([UNLOAD(0, 20, 41, 21, 2), UNLOAD(1, 20, 41, 21, 2), UNLOAD(0, 20, 41, 21, 2)].map(json));
      // Right twice wraps back to 0: UNLOAD UNIT, into the first free slot, 1.
      expect(fx.st.peek(arr(7, 20))).toBe(1);
    });
  });
});

describe('module D: UNLOAD', () => {
  const loaded = (f: UnitFields = {}, g: UnitFields = {}): Prep => (st) => {
    citadel({ carrying: 1, slot: 7, ...f })(st);
    aboard(st, 20, { type: 0, nation: 7, op: 11, a9: 9, fort: 2, race: 4, ...g });
  };
  const TO_U = [...TO_T, RIGHT, RIGHT, SP];

  it('offers the transport\'s own square first, then each square round it from the north; NEXT SQUARE stays selected', () => {
    const fx = setup({}, loaded());
    const r = run(fx, [...TO_U, LEFT, SP, SP, SP]);
    // The selection is not reset between squares (UNLOAD's next square leaves the menu's selection): NEXT SQUARE stays selected.
    expect(asked(r.waits, 'UNLOAD').map((w) => [w.at, (w as { selected: number }).selected])).toEqual([
      [[41, 21], 0], [[41, 21], 2], [[41, 20], 2], [[42, 20], 2], [[42, 21], 2],
    ]);
  });

  it('the unload: the first free slot, its bytes, the cargo list closed, the transport empty, then the unit menu', () => {
    const fx = setup({}, loaded());
    const r = run(fx, [...TO_U, SP]);
    const b = bytes(fx.st, 20);
    expect(b[7]).toBe(0);
    expect(b[3]).toBe(7);
    expect(b[4]).toBe(4);
    expect(b[8]).toBe(0);
    expect(b[9]).toBe(63);
    expect(b[2]).toBe(11);
    expect(fx.st.peek(SL)).toBe(20);
    expect([fx.st.peek(UD), fx.st.peek(UD + 1), fx.st.peek(UD + 2)]).toEqual([41, 21, 64 + 9]);
    expect(fx.st.peek(TU + 252)).toBe(255);
    expect(fx.st.peek(arr(3, 12)) & 0x80).toBe(0);
    expect(json(last(r.waits))).toBe(json(UNIT_MENU(0)));
  });

  it('a transport that moved this turn: the unit unloaded has moved and no OP; a wizard keeps its OP', () => {
    const fx = setup({}, loaded({ moved: 1 }));
    run(fx, [...TO_U, SP]);
    expect(fx.st.peek(arr(2, 20))).toBe(64);
    const fy = setup({}, loaded({ moved: 1 }, { type: 9 }));
    run(fy, [...TO_U, SP]);
    expect(fy.st.peek(arr(2, 20))).toBe(11);
  });

  it('with two aboard, the second offered after the first unloads; EXIT then leaves the list as it is', () => {
    const fx = setup({}, (st) => {
      loaded()(st);
      aboard(st, 21, { type: 7 });
    });
    const r = run(fx, [...TO_U, SP, RIGHT, SP]);
    expect(asked(r.waits, 'UNLOAD').map((w) => w.unit)).toEqual([20, 21, 21]);
    expect([fx.st.peek(TU + 252), fx.st.peek(TU + 253)]).toEqual([255, 21]);
    expect(fx.st.peek(arr(3, 12)) & 0x80).toBe(0x80);
  });

  it('EXIT leaves the rest aboard', () => {
    const fx = setup({}, loaded());
    const r = run(fx, [...TO_U, RIGHT, SP]);
    expect(json(last(r.waits))).toBe(json(UNIT_MENU(0)));
    expect(fx.st.peek(arr(7, 20))).toBe(255);
    expect(fx.st.peek(arr(3, 12)) & 0x80).toBe(0x80);
  });

  it('past the eighth square, the next cargo unit (none: the unit menu)', () => {
    const fx = setup({}, loaded());
    const r = run(fx, [...TO_U, LEFT, ...Array(9).fill(SP)]);
    expect(new Set(asked(r.waits, 'UNLOAD').map((w) => json(w.at))).size).toBe(9);
    expect(fx.st.peek(TU + 252)).toBe(20);
    expect(json(last(r.waits))).toBe(json(UNIT_MENU(0)));
  });

  describe('the squares refused', () => {
    const firstOffered = (prep: Prep, o = {}) => {
      const fx = setup(o, prep);
      const r = run(fx, TO_U);
      return asked(r.waits, 'UNLOAD')[0]?.at;
    };

    it('terrain it can\'t stand on (7, 10, 11, 12, above 18, 3 for most nations)', () => {
      for (const t of [7, 10, 11, 12, 19, 3]) {
        expect(firstOffered((st) => { loaded()(st); setTerrain(st, 41, 21, t); })).toEqual([41, 20]);
      }
      for (const t of [0, 5, 6, 15, 18]) {
        expect(firstOffered((st) => { loaded()(st); setTerrain(st, 41, 21, t); setTerrain(st, 41, 20, t === 5 || t === 15 ? 6 : 0); })).toEqual(t === 5 || t === 15 ? [41, 20] : [41, 21]);
      }
    });

    it('the tunnels: 15 only from 5 or 6, 5 only from 15 or 6', () => {
      const tun = (from: number, to: number) => firstOffered((st) => { loaded()(st); setTerrain(st, 41, 21, from); setTerrain(st, 41, 20, to); });
      // The own square (5, from 5) refused; (41, 20) (15, from 5) allowed.
      expect(tun(5, 15)).toEqual([41, 20]);
      // From 6 (the citadel's own square is offered first; it is 6, so allowed): check (41, 20).
      const fx = setup({}, (st) => { loaded()(st); setTerrain(st, 41, 21, 0); setTerrain(st, 41, 20, 15); });
      const r = run(fx, [...TO_U, LEFT, SP]);
      expect(asked(r.waits, 'UNLOAD').map((w) => w.at)).toEqual([[41, 21], [41, 21], [42, 20]]);
      const fy = setup({}, (st) => { loaded()(st); setTerrain(st, 41, 21, 6); setTerrain(st, 41, 20, 5); });
      const r2 = run(fy, [...TO_U, LEFT, SP]);
      expect(asked(r2.waits, 'UNLOAD').map((w) => w.at)).toEqual([[41, 21], [41, 21], [41, 20]]);
    });

    it('an enemy\'s square, and a square of ten', () => {
      const fx = setup({}, (st) => {
        loaded()(st);
        for (let i = 0; i < 9; i++) unit(st, 100 + i, { slot: 20 + i, at: [41, 21], type: 7 });
        unit(st, 110, { owner: 1, slot: 0, at: [41, 20], type: 7 });
      });
      const r = run(fx, [RIGHT, SP, SP, RIGHT, RIGHT, RIGHT, RIGHT, SP, RIGHT, RIGHT, SP]);
      expect(asked(r.waits, 'UNLOAD')[0]?.at).toEqual([42, 20]);
    });

    it('a neutral country (status 2), but not a friendly one', () => {
      const prep = (status: number): Prep => (st) => {
        loaded()(st);
        setCountryColumn(st, 41, 5, 10);
        setStatus(st, 5, status);
      };
      expect(firstOffered(prep(2))).toEqual([42, 20]);
      expect(firstOffered(prep(1))).toEqual([41, 21]);
    });

    it('stacking over a limit; both limits with `stack-limits` on refused, off allowed', () => {
      // Over the big units' limit: three big units already there.
      const big: Prep = (st) => {
        loaded()(st);
        for (let i = 0; i < 3; i++) unit(st, 100 + i, { slot: 20 + i, at: [41, 20], type: 0 });
        setTerrain(st, 41, 21, 7);
      };
      expect(firstOffered(big)).toEqual([42, 20]);
      // Both limits: three big units and three fliers, and the unit a big one: stop value 2.
      const both: Prep = (st) => {
        big(st);
        for (let i = 0; i < 3; i++) unit(st, 110 + i, { slot: 30 + i, at: [41, 20], type: 3 });
      };
      expect(firstOffered(both, { fixes: { 'stack-limits': true } })).toEqual([42, 20]);
      expect(firstOffered(both, { fixes: { 'stack-limits': false } })).toEqual([41, 20]);
    });
  });

  describe('a full side', () => {
    // Every slot of side 0 taken but the transport's: the transport in slot 7, units in all others.
    const full = (st: Parameters<Prep>[0]) => {
      loaded()(st);
      for (let k = 0; k < 180; k++) {
        if (k === 7) continue;
        st.poke(UD + 4 * k, 0);
        st.poke(UD + 4 * k + 1, 0);
        st.poke(UD + 4 * k + 2, 77);
        st.poke(SL + k, 200);
      }
      unit(st, 50, { slot: 3, at: [0, 0] });
    };

    for (const o of [{ fixes: { 'unload-full': true } }, {}]) {
      it(`with unload-full on (${json(o)}): as EXIT, nothing unloaded, nothing written`, () => {
      const fx = setup(o, full);
      run(fx, TO_U);
      const n = fx.writes.length;
      const fy = setup(o, full);
      const r = run(fy, [...TO_U, SP]);
      expect(fy.writes.slice(n)).toEqual([]);
      expect(fy.st.peek(arr(7, 20))).toBe(255);
      expect(fy.st.peek(SL + 3)).toBe(50);
      expect(json(last(r.waits))).toBe(json(UNIT_MENU(0)));
      });
    }

    for (const o of [{ fixes: { 'unload-full': false } }, { originalBugs: true }]) {
      it(`with it off (${json(o)}): slot 3 (the menu's row length) taken over, the last slot's icon written`, () => {
        const fy = setup(o, full);
        run(fy, [...TO_U, SP]);
        expect(fy.st.peek(arr(7, 20))).toBe(3);
        expect(fy.st.peek(SL + 3)).toBe(20);
        // The place does nothing: slot 3 is on the map already, where it stays.
        expect([fy.st.peek(UD + 12), fy.st.peek(UD + 13)]).toEqual([0, 0]);
        expect(fy.st.peek(UD + 4 * 179 + 2)).toBe(9 + 64);
      });
    }

    it('a pegasus with it off: slot 2', () => {
      const fy = setup({ fixes: { 'unload-full': false } }, (st) => {
        full(st);
        unit(st, 12, { slot: 7, at: [41, 21], type: 3, carrying: 1 });
      });
      run(fy, [...TO_U, SP]);
      expect(fy.st.peek(arr(7, 20))).toBe(2);
      expect(fy.st.peek(SL + 2)).toBe(20);
    });
  });

  it('the UN bytes of the last listing are the only other writes', () => {
    const fx = setup({}, loaded());
    run(fx, TO_U);
    const n = fx.writes.length;
    const fy = setup({}, loaded());
    run(fy, [...TO_U, SP]);
    const addrs = new Set(fy.writes.slice(n).map(([a]) => a));
    const allowed = new Set([
      UD, UD + 1, UD + 2, MAP + 70 * 21 + 41, SL, arr(9, 20), arr(7, 20), arr(4, 20), arr(3, 20), arr(8, 20), arr(2, 20),
      TU + 252, arr(3, 12), ...Array.from({ length: 10 }, (_, k) => TU + 6 + k), ...Array.from({ length: 10 }, (_, k) => TU + 252 + k),
    ]);
    for (const a of addrs) expect(allowed.has(a) || (a >= UN && a < UN + 12), `address ${a.toString(16)}`).toBe(true);
  });
});
