// Module D: cases the first mutation run showed the other tests missing (docs/rules/movement.md):
// every direction key; AUTO MOVE's tries wrapping past NW; the step count of each auto-moved unit;
// the panel's CARRY, PATROL and ATTACK lines; stacking's fliers, roomy squares and side 1's
// listing; UNLOAD's tunnels, squares of no country, cursor and columns; the cargo list closed up;
// LOAD's limits and a pegasus's square; ITEM's fleets, the Highlord's search and the giver's slot;
// a full side 1.

import { describe, expect, it } from 'vitest';
import type { KeyWait } from '../../engine/api';
import { SL, TU, UD } from '../../engine/state/block';
import { movementPhase } from './phase';
import { directionTowards } from './pieces';
import { D } from './vars';
import {
  arr, at, cursor, KEY, last, LEFT, menuText, name, RIGHT, run, setStatus, setTerrain, setup, SP, unit, type UnitFields, word,
} from './fixture';

const json = (w: unknown) => JSON.stringify(w);
type Prep = NonNullable<Parameters<typeof setup>[1]>;
const pos = (st: { peek(a: number): number }, side: number, slot: number) => [st.peek(UD + 4 * (slot + 180 * side)), st.peek(UD + 4 * (slot + 180 * side) + 1)];
const asked = (waits: KeyWait[], title: string) => waits.filter((w) => w.kind === 'menu' && w.title === title) as (KeyWait & { unit?: number; at?: number[] })[];

/** D run with `keys`, `between` done to the state, then `more`. */
function runBetween(fx: ReturnType<typeof setup>, keys: number[], between: () => void, more: number[]): KeyWait[] {
  const gen = movementPhase(fx.ctx, { fromMap: false, afterNews: false });
  const waits: KeyWait[] = [];
  let r = gen.next(0);
  for (const k of [...keys, -1, ...more]) {
    if (k === -1) { between(); continue; }
    if (r.done) break;
    waits.push(r.value);
    r = gen.next(k);
  }
  if (!r.done) waits.push(r.value);
  return waits;
}

describe('module D: every direction key', () => {
  const TABLE: [number, number, number][] = [
    [73, 0, -1], [11, 0, -1], [56, 0, -1], [79, 1, -1], [57, 1, -1], [75, 1, 0], [21, 1, 0], [54, 1, 0],
    [44, 1, 1], [51, 1, 1], [77, 0, 1], [10, 0, 1], [50, 0, 1], [78, -1, 1], [49, -1, 1],
    [74, -1, 0], [8, -1, 0], [52, -1, 0], [85, -1, -1], [55, -1, -1],
  ];
  for (const [k, dx, dy] of TABLE) {
    it(`key ${k} steps (${dx}, ${dy})`, () => {
      const fx = setup({ rnd: [0.9] }, (st) => unit(st, 12, { slot: 7, at: [41, 21] }));
      run(fx, [RIGHT, SP, SP, k]);
      expect(pos(fx.st, 0, 7)).toEqual([41 + dx, 21 + dy]);
    });
  }

  it('a step to column 0 and to row 0 or 47 is on the map; past them is not', () => {
    for (const [x, y, k, want] of [[1, 21, KEY.W, [0, 21]], [41, 1, KEY.N, [41, 0]], [41, 46, KEY.S, [41, 47]], [0, 21, KEY.W, [0, 21]], [41, 47, KEY.S, [41, 47]]] as [number, number, number, number[]][]) {
      const fx = setup({ rnd: [0.9] }, (st) => unit(st, 12, { slot: 7, at: [x, y] }));
      fx.st.poke(TU + 6, x);
      fx.st.poke(TU + 7, y);
      run(fx, [RIGHT, SP, SP, k], { fromMap: true });
      expect(pos(fx.st, 0, 7)).toEqual(want);
    }
  });
});

describe('module D: AUTO MOVE, more', () => {
  it('the tries wrap past NW: NW refused, then N', () => {
    const fx = setup({ rnd: Array(12).fill(0.9) }, (st) => {
      unit(st, 12, { slot: 7, at: [41, 21], type: 7, op: 30 });
      unit(st, 13, { slot: 8, at: [41, 21], type: 7, op: 30 });
    });
    runBetween(fx, [RIGHT, SP, SP, SP, KEY.NW, KEY.NW, KEY.NW, SP], () => setTerrain(fx.st, 40, 20, 19), [LEFT, SP]);
    expect(fx.drawn.length).toBeGreaterThan(4);
    // B's first step: NW refused (terrain 19), the first try N: (41, 20).
    expect(pos(fx.st, 0, 8)).not.toEqual([41, 21]);
    const fy = setup({ rnd: Array(12).fill(0.9) }, (st) => {
      unit(st, 12, { slot: 7, at: [41, 21], type: 7, op: 30 });
      unit(st, 13, { slot: 8, at: [41, 21], type: 7, op: 1, moved: 1 });
    });
    runBetween(fy, [RIGHT, SP, SP, SP, KEY.NW, KEY.NW, KEY.NW, SP], () => setTerrain(fy.st, 40, 20, 19), [LEFT, SP]);
    expect(pos(fy.st, 0, 8)).toEqual([41, 20]);
  });

  it('each auto-moved unit counts its own steps: a third unit also goes 64 squares', () => {
    const fx = setup({ rnd: Array(220).fill(0.9) }, (st) => {
      for (let i = 0; i < 3; i++) unit(st, 12 + i, { slot: 7 + i, at: [0, 21], op: 5, type: 9 });
      st.poke(TU + 6, 0);
      st.poke(TU + 7, 21);
    });
    run(fx, [RIGHT, SP, SP, SP, ...Array(69).fill(KEY.E), SP, LEFT, SP, SP], { fromMap: true });
    expect(pos(fx.st, 0, 8)).toEqual([64, 21]);
    expect(pos(fx.st, 0, 9)).toEqual([64, 21]);
  });
});

describe('module D: the panel\'s last line', () => {
  const panel = (f: UnitFields) => {
    const fx = setup({ screen: true }, (st) => unit(st, 12, { slot: 7, at: [41, 21], ...f }));
    run(fx, [RIGHT, SP]);
    return fx.log;
  };
  const after = (log: unknown[][], text: string, n: number) => {
    const i = log.findIndex((c) => c[0] === 'print' && c[1] === text);
    return i < 0 ? null : log.slice(i + 1, i + 1 + n);
  };

  for (const [carrying, patrol, pw] of [[0, 0, 6], [1, 1, 7], [0, 2, 7]] as const) {
    it(`a fleet carrying ${carrying}, patrol ${patrol}: CARRY word ${6 + carrying}, PATROL word ${pw}, no ITEM`, () => {
      const log = panel({ type: 2, carrying, patrol });
      expect(after(log, 'CARRY:', 5)).toEqual([...word(6 + carrying), ['print', '  ']]);
      expect(after(log, 'PATROL:', 5)).toEqual([...word(pw), ['print', '  ']]);
      expect(after(log, 'ITEM:', 1)).toBeNull();
    });
  }

  it('a pegasus has CARRY and no PATROL; a land unit ITEM and no CARRY', () => {
    const p = panel({ type: 3 });
    expect(after(p, 'CARRY:', 1)).not.toBeNull();
    expect(after(p, 'PATROL:', 1)).toBeNull();
    const l = panel({ type: 0 });
    expect(after(l, 'CARRY:', 1)).toBeNull();
    expect(after(l, 'ITEM:', 1)).not.toBeNull();
  });

  for (const [a8, a9, text] of [[69, 47, 'ATTACK  '], [69, 48, 'NO ATTACK  '], [70, 47, 'NO ATTACK  '], [0, 0, 'ATTACK  ']] as const) {
    it(`orders (${a8}, ${a9}): ${text.trim()}`, () => {
      expect(after(panel({ a8, a9 }), text, 0)).toEqual([]);
    });
  }
});

describe('module D: stacking, more (through UNLOAD\'s offers)', () => {
  const firstOffered = (prep: Prep, o = {}) => {
    const fx = setup(o, (st) => { prep(st); st.poke(TU + 6, 41); st.poke(TU + 7, 21); });
    const r = run(fx, [RIGHT, SP, SP, RIGHT, RIGHT, RIGHT, RIGHT, SP, RIGHT, RIGHT, SP], { fromMap: true });
    return asked(r.waits, 'UNLOAD')[0]?.at;
  };
  const loaded = (side = 0, more: Prep = () => {}): Prep => (st) => {
    unit(st, 12, { slot: 0, at: [41, 21], type: 6, carrying: 1, owner: side });
    unit(st, 20, { carrying: 1, a8: 12, a9: 9, type: 0, owner: side });
    more(st);
  };

  it('three fliers (types 3 to 5) fill a square; citadels are not fliers', () => {
    const with3 = (type: number): Prep => loaded(0, (st) => {
      for (let i = 0; i < 3; i++) unit(st, 100 + i, { slot: 20 + i, at: [41, 21], type });
    });
    expect(firstOffered(with3(5))).toEqual([41, 20]);
    expect(firstOffered(with3(4))).toEqual([41, 20]);
    expect(firstOffered(with3(6))).toEqual([41, 21]);
    expect(firstOffered(with3(2))).toEqual([41, 21]);
  });

  it('a port or fortified city (terrain 9 or 18) holds a third big unit', () => {
    const big = (n: number, t: number): Prep => loaded(0, (st) => {
      for (let i = 0; i < n; i++) unit(st, 100 + i, { slot: 20 + i, at: [41, 21], type: 0 });
      setTerrain(st, 41, 21, t);
    });
    // The unit itself counts: two big units there and the unit make three.
    expect(firstOffered(big(2, 9))).toEqual([41, 21]);
    expect(firstOffered(big(2, 18))).toEqual([41, 21]);
    expect(firstOffered(big(3, 9))).toEqual([41, 20]);
    expect(firstOffered(big(2, 8))).toEqual([41, 20]);
  });

  it('side 1\'s units are looked up as side 1\'s', () => {
    const prep = loaded(1, (st) => {
      for (let i = 0; i < 3; i++) unit(st, 100 + i, { slot: 20 + i, at: [41, 21], type: 0, owner: 1 });
    });
    expect(firstOffered(prep, { side: 1 })).toEqual([41, 20]);
  });

  it('the tunnels from a dwarven fort (6): into 15 allowed, from grassland not', () => {
    const full = (from: number): Prep => loaded(0, (st) => {
      for (let i = 0; i < 9; i++) unit(st, 100 + i, { slot: 20 + i, at: [41, 21], type: 7 });
      setTerrain(st, 41, 21, from);
      setTerrain(st, 41, 20, 15);
    });
    expect(firstOffered(full(6))).toEqual([41, 20]);
    expect(firstOffered(full(0))).toEqual([42, 20]);
  });
});

describe('module D: UNLOAD, more', () => {
  const prep: Prep = (st) => {
    unit(st, 12, { slot: 0, at: [41, 21], type: 6, carrying: 1 });
    unit(st, 20, { carrying: 1, a8: 12, a9: 9, type: 7, nation: 6 });
    unit(st, 21, { carrying: 1, a8: 12, a9: 9, type: 7, nation: 5 });
  };
  const TO_U = [RIGHT, SP, RIGHT, RIGHT, RIGHT, RIGHT, SP, RIGHT, RIGHT, SP];

  it('the menu at columns 1, 14 and 20, and the cursor on the square offered', () => {
    const fx = setup({ screen: true }, prep);
    run(fx, [...TO_U, LEFT, SP]);
    const s = JSON.stringify(fx.log);
    expect(s).toContain(JSON.stringify([...at(24, 1), ...menuText(35)]).slice(1, -1));
    expect(s).toContain(JSON.stringify([...at(24, 14), ...menuText(36)]).slice(1, -1));
    expect(s).toContain(JSON.stringify([...at(24, 20), ...menuText(37)]).slice(1, -1));
    expect(s).toContain(JSON.stringify(cursor(41, 20)).slice(1, -1));
  });

  it('the first unloaded, the second passed over every square: the list closed up at the end, the rest left', () => {
    const fx = setup({}, prep);
    const r = run(fx, [...TO_U, SP, LEFT, ...Array(9).fill(SP)]);
    expect(json(last(r.waits))).toBe(json({ kind: 'menu', title: 'UNIT', options: ['MOVE', 'EXIT', 'ATTACK', 'NEXT', '(UN)LOAD'], selected: 0 }));
    // Closed up: 21 moved down; the bytes after it left as they were.
    expect([fx.st.peek(TU + 252), fx.st.peek(TU + 253)]).toEqual([21, 21]);
  });

  it('DISPLAY UNITS names each cargo unit', () => {
    const fx = setup({ screen: true }, prep);
    run(fx, [RIGHT, SP, RIGHT, RIGHT, RIGHT, RIGHT, SP, SP]);
    const s = JSON.stringify(fx.log);
    const i = s.indexOf(JSON.stringify(name(6)).slice(1, -1));
    const j = s.indexOf(JSON.stringify(name(5)).slice(1, -1));
    expect(i).toBeGreaterThan(0);
    expect(j).toBeGreaterThan(i);
  });

  it('carrying set but nothing aboard: NO UNITS LOADED', () => {
    const fx = setup({}, (st) => unit(st, 12, { slot: 0, at: [41, 21], type: 6, carrying: 1 }));
    run(fx, [RIGHT, SP, RIGHT, RIGHT, RIGHT, RIGHT, SP, SP]);
    expect(fx.said).toEqual(['NO UNITS LOADED']);
  });

  it('a full side 1 with `unload-full` off: the last slot tried is 159', () => {
    const fx = setup({ side: 1, fixes: { 'unload-full': false } }, (st) => {
      unit(st, 12, { slot: 7, at: [41, 21], type: 6, carrying: 1, owner: 1 });
      unit(st, 20, { carrying: 1, a8: 12, a9: 9, type: 7, owner: 1 });
      for (let k = 0; k < 160; k++) {
        if (k === 7) continue;
        const g = k + 180;
        st.poke(UD + 4 * g, 0);
        st.poke(UD + 4 * g + 1, 0);
        st.poke(SL + g, 200);
      }
    });
    fx.st.poke(TU + 6, 41);
    fx.st.poke(TU + 7, 21);
    run(fx, [...TO_U, SP], { fromMap: true });
    expect(fx.st.peek(UD + 4 * (159 + 180) + 2)).toBe(9 + 64 + 17);
    expect(fx.st.peek(arr(7, 20))).toBe(3);
  });
});

describe('module D: LOAD, more', () => {
  const TO_L = [RIGHT, SP, SP, RIGHT, RIGHT, RIGHT, RIGHT, SP, RIGHT, SP];

  it('a citadel with three big units aboard offers only the others, round and round', () => {
    const fx = setup({}, (st) => {
      unit(st, 12, { slot: 0, at: [41, 21], type: 6, carrying: 1 });
      for (let i = 0; i < 3; i++) unit(st, 30 + i, { carrying: 1, a8: 12, type: 0 });
      unit(st, 20, { slot: 1, at: [42, 21], type: 0 });
      unit(st, 21, { slot: 2, at: [42, 22], type: 7 });
    });
    const r = run(fx, [RIGHT, SP, RIGHT, RIGHT, RIGHT, RIGHT, SP, RIGHT, SP, SP]);
    expect(asked(r.waits, 'LOAD UNIT?').map((w) => w.unit)).toEqual([21, 21]);
  });

  it('a pegasus with one unit of its nation in its square offers it; the last of the listing too', () => {
    const fx = setup({}, (st) => {
      unit(st, 12, { slot: 0, at: [41, 21], type: 3, nation: 7 });
      unit(st, 20, { slot: 1, at: [41, 21], type: 7, nation: 7 });
    });
    const r = run(fx, TO_L);
    expect(asked(r.waits, 'LOAD UNIT?').map((w) => w.unit)).toEqual([20]);
    const fy = setup({}, (st) => {
      unit(st, 12, { slot: 0, at: [41, 21], type: 3, nation: 7 });
      unit(st, 20, { slot: 1, at: [41, 21], type: 7, nation: 6 });
      unit(st, 21, { slot: 2, at: [41, 21], type: 7, nation: 7 });
    });
    const r2 = run(fy, [...TO_L, SP]);
    expect(asked(r2.waits, 'LOAD UNIT?').map((w) => w.unit)).toEqual([21, 21]);
  });
});

describe('module D: ITEM, more', () => {
  const TO_ITEM = [RIGHT, SP, RIGHT, RIGHT, RIGHT, RIGHT, SP];

  it('a fleet is never asked', () => {
    const fx = setup({}, (st) => {
      unit(st, 12, { slot: 7, at: [41, 21], item: 1 });
      unit(st, 16, { slot: 11, at: [41, 22], type: 2 });
    });
    const r = run(fx, TO_ITEM);
    expect(asked(r.waits, 'TRANSFER TO UNIT?')).toEqual([]);
  });

  it('side 1\'s giver searches side 1\'s units', () => {
    const fx = setup({ side: 1 }, (st) => {
      unit(st, 12, { slot: 7, at: [41, 21], item: 1, owner: 1 });
      unit(st, 16, { slot: 11, at: [41, 22], owner: 1 });
      unit(st, 17, { slot: 11, at: [42, 22] });
    });
    fx.st.poke(TU + 6, 41);
    fx.st.poke(TU + 7, 21);
    const r = run(fx, [...TO_ITEM, RIGHT, SP], { fromMap: true });
    expect(asked(r.waits, 'TRANSFER TO UNIT?').map((w) => w.unit)).toEqual([16, 16]);
    expect(fx.st.peek(arr(1, 16)) % 15).toBe(1 + 0);
  });

  it('after a transfer the giver moves from its own square', () => {
    const fx = setup({ rnd: [0.9] }, (st) => {
      unit(st, 12, { slot: 7, at: [41, 21], item: 1, a8: 2 });
      unit(st, 16, { slot: 11, at: [41, 22] });
    });
    run(fx, [...TO_ITEM, RIGHT, SP, SP, KEY.E]);
    expect(pos(fx.st, 0, 7)).toEqual([42, 21]);
  });
});

describe('module D: after the second mutation run', () => {
  it('the panel\'s QUALITY line: land units, fleets, leaders and Draconians, not fliers', () => {
    for (const [type, shown] of [[0, true], [2, true], [3, false], [5, false], [7, true], [8, true], [9, false]] as const) {
      const fx = setup({ screen: true }, (st) => unit(st, 12, { slot: 7, at: [41, 21], type }));
      run(fx, [RIGHT, SP]);
      expect(fx.log.some((c) => c[0] === 'print' && c[1] === 'QUALITY:'), `type ${type}`).toBe(shown);
    }
  });

  it('two aboard, both passed over every square: the list closed up unchanged', () => {
    const fx = setup({}, (st) => {
      unit(st, 12, { slot: 0, at: [41, 21], type: 6, carrying: 1 });
      unit(st, 20, { carrying: 1, a8: 12, type: 7 });
      unit(st, 21, { carrying: 1, a8: 12, type: 7 });
    });
    run(fx, [RIGHT, SP, RIGHT, RIGHT, RIGHT, RIGHT, SP, RIGHT, RIGHT, SP, LEFT, ...Array(9).fill(SP), LEFT, ...Array(9).fill(SP)]);
    // Each cargo unit's offers start at UNLOAD UNIT again: LEFT for NEXT SQUARE.
    expect([fx.st.peek(TU + 252), fx.st.peek(TU + 253), fx.st.peek(TU + 254)]).toEqual([20, 21, 255]);
  });

  it('UNLOAD with `stack-limits` off still refuses a square over one limit', () => {
    const fx = setup({ fixes: { 'stack-limits': false } }, (st) => {
      unit(st, 12, { slot: 0, at: [41, 21], type: 6, carrying: 1 });
      unit(st, 20, { carrying: 1, a8: 12, type: 0 });
      for (let i = 0; i < 2; i++) unit(st, 100 + i, { slot: 20 + i, at: [41, 21], type: 0 });
    });
    const r = run(fx, [RIGHT, SP, SP, RIGHT, RIGHT, RIGHT, RIGHT, SP, RIGHT, RIGHT, SP]);
    expect(asked(r.waits, 'UNLOAD')[0]?.at).toEqual([41, 20]);
  });

  it('NO ATTACK with the fix on for side 1 clears side 1\'s units of the square', () => {
    const fx = setup({ side: 1, fixes: { 'no-attack-square': true } }, (st) => {
      unit(st, 12, { slot: 7, at: [41, 21], owner: 1, a8: 5, a9: 6 });
      unit(st, 13, { slot: 8, at: [41, 21], owner: 1, type: 7, a8: 5, a9: 6 });
      st.poke(TU + 6, 41);
      st.poke(TU + 7, 21);
    });
    run(fx, [RIGHT, SP, SP, RIGHT, RIGHT, SP, SP, RIGHT, SP], { fromMap: true });
    expect([fx.st.peek(arr(8, 12)), fx.st.peek(arr(9, 12)), fx.st.peek(arr(8, 13)), fx.st.peek(arr(9, 13))]).toEqual([0, 63, 0, 63]);
  });

  it('with `stack-limits` off, the limit on fliers alone still stops a move: ILLEGAL STACKING!!', () => {
    // A pegasus stepping into a square of two fliers (three with it): over the fliers' limit only.
    for (const type of [3, 5]) {
      const fx = setup({ rnd: [0.9], fixes: { 'stack-limits': false } }, (st) => {
        unit(st, 12, { slot: 7, at: [41, 21], type });
        unit(st, 20, { slot: 1, at: [42, 21], type: 3 });
        unit(st, 21, { slot: 2, at: [42, 21], type: 4 });
      });
      const r = run(fx, [RIGHT, SP, SP, KEY.E, SP]);
      expect(fx.said, `type ${type}`).toContain('ILLEGAL STACKING!!');
      expect(pos(fx.st, 0, 7)).toEqual([41, 21]);
      expect(r.waits.length).toBeGreaterThan(4);
    }
  });

  it('UNLOAD from a dwarven fort (15) into a tunnel (5) is allowed', () => {
    const fx = setup({}, (st) => {
      unit(st, 12, { slot: 0, at: [41, 21], type: 6, carrying: 1 });
      unit(st, 20, { carrying: 1, a8: 12, type: 7 });
      setTerrain(st, 41, 21, 15);
      setTerrain(st, 41, 20, 5);
    });
    const r = run(fx, [RIGHT, SP, RIGHT, RIGHT, RIGHT, RIGHT, SP, RIGHT, RIGHT, SP]);
    // The own square (15, from 15) refused; (41, 20) (5, from 15) offered.
    expect(asked(r.waits, 'UNLOAD')[0]?.at).toEqual([41, 20]);
  });
});

describe('directionTowards', () => {
  /** AUTO MOVE's direction (1 N to 8 NW) from (30, 20) towards (x, y). */
  const towards = (x: number, y: number): number => {
    const d = new D(setup().ctx, false);
    d.CX = 30;
    d.CY = 20;
    d.destX = x;
    d.destY = y;
    directionTowards(d);
    return d.wantedDirection;
  };

  it('goes to each of the eight neighbours by its own direction', () => {
    expect([
      towards(30, 19), towards(31, 19), towards(31, 20), towards(31, 21),
      towards(30, 21), towards(29, 21), towards(29, 20), towards(29, 19),
    ]).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('goes straight along a column or a row when far away', () => {
    expect([towards(30, 10), towards(40, 20), towards(30, 30), towards(20, 20)]).toEqual([1, 3, 5, 7]);
  });

  it('goes diagonally to a far corner, and straight when the other distance is under half', () => {
    expect([towards(40, 10), towards(40, 30), towards(20, 30), towards(20, 10)]).toEqual([2, 4, 6, 8]);
    expect([towards(32, 10), towards(40, 22), towards(32, 30), towards(20, 22)]).toEqual([1, 3, 5, 7]);
  });
});
