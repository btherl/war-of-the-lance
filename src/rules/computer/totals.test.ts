// Module B, Part 5 (the totals and the level), checked against docs/rules/objectives.md: the start's
// values, turn 1's clearing, the totals cleared, each unit counted or skipped (owner 2, no troops,
// off the map and not carried, carried, the other side's unit read in the mover's list), the
// troops' and strengths' words with opening's dragon, the low byte rule past 65,535, the side
// totals, the level at its FAC case and each clamp, RX+51, the targets cleared, the values left;
// both sides played for, and a turn past 30.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { NA, OBJ, RX, TGX, TGY, TU, UD, place, putUnit, setup, setWord, word } from './fixture';
import { totals } from './totals';

afterEach(() => {
  vi.restoreAllMocks();
});

const run = (prepare: (st: ReturnType<typeof setup>['st']) => void, turn = 5, mover = 0) => {
  const r = setup();
  r.st.poke(TU, turn);
  r.st.poke(TU + 1, mover);
  prepare(r.st);
  totals(r.b);
  return r;
};

/** Strengths made of citadels (strength = troops): hl and ws totals, and a Whitestone dragon. */
function forces(st: ReturnType<typeof setup>['st'], hl: number[], ws: number[], dragon = true): void {
  let slot = 0;
  for (const t of hl) {
    place(st, 0, slot, 100 + slot, 10, 10, { troops: t, utype: 6 });
    slot += 1;
  }
  for (const t of ws) {
    place(st, 0, slot, 100 + slot, 10, 10, { troops: t, utype: 6, owner: 1 });
    slot += 1;
  }
  // A dragon of 1 troop, quality 0, fatigue 25: strength INT(300 × 55 / 400) = 41.
  if (dragon) place(st, 0, slot, 100 + slot, 10, 10, { troops: 1, utype: 5, owner: 1, fatigue: 25 });
}

describe('Part 5, step 1: the start', () => {
  it('mover, enemy, side and turn, both sides played for', () => {
    const a = run(() => {}, 7, 0).b;
    expect([a.mover, a.enemy, a.side, a.turn, a.opening]).toEqual([0, 1, 0, 7, 0]);
    const w = run(() => {}, 7, 1).b;
    expect([w.mover, w.enemy, w.side, w.turn]).toEqual([1, 0, 1, 7]);
  });
});

describe('Part 5, step 2: turn 1', () => {
  const junk = (st: ReturnType<typeof setup>['st']) => {
    for (let a = RX + 51; a <= RX + 77; a++) st.poke(a, 9);
    for (let s = -1; s <= 181; s++) st.poke(OBJ + s, 9);
    for (let a = RX + 25; a <= RX + 50; a++) st.poke(a, 9);
  };

  it('clears RX+52 to RX+76 and sets OBJ+0 to OBJ+179 to 219', () => {
    const { st } = run(junk, 1);
    for (let a = RX + 52; a <= RX + 76; a++) expect(st.peek(a)).toBe(0);
    expect(st.peek(RX + 77)).toBe(9);
    for (let s = 0; s <= 179; s++) expect(st.peek(OBJ + s)).toBe(219);
    expect(st.peek(OBJ + 180)).toBe(9);
    expect(st.peek(OBJ - 1)).toBe(9);
    // The rest of RX: the target list and the strategy stay.
    expect([st.peek(RX + 25), st.peek(RX + 49), st.peek(RX + 50)]).toEqual([9, 9, 9]);
  });

  it('does nothing of it on turn 2', () => {
    const { st } = run(junk, 2);
    expect(st.peek(RX + 52)).toBe(9);
    expect(st.peek(RX + 76)).toBe(9);
    expect(st.peek(OBJ)).toBe(9);
    expect(st.peek(OBJ + 179)).toBe(9);
  });
});

describe('Part 5, step 3: the totals cleared', () => {
  it('TU+6 to TU+45 and TU+222 to TU+261, nothing either side', () => {
    const { st } = run((s) => {
      for (let a = TU + 5; a <= TU + 46; a++) s.poke(a, 3);
      for (let a = TU + 221; a <= TU + 262; a++) s.poke(a, 3);
    });
    expect(st.peek(TU + 5)).toBe(3);
    expect(st.peek(TU + 46)).toBe(3);
    expect(st.peek(TU + 221)).toBe(3);
    expect(st.peek(TU + 262)).toBe(3);
    for (let a = TU + 6; a <= TU + 45; a++) expect(st.peek(a)).toBe(0);
    for (let a = TU + 222; a <= TU + 261; a++) expect(st.peek(a)).toBe(0);
  });
});

describe('Part 5, step 4: the totals', () => {
  it("adds a unit's troops and strength by owner and type (opening: a dragon at 300 times)", () => {
    const { st, b } = run((s) => {
      place(s, 0, 3, 30, 10, 10, { troops: 4, quality: 2, utype: 5 });
      place(s, 0, 4, 31, 10, 10, { troops: 100, quality: 2, utype: 1 });
      place(s, 0, 5, 32, 10, 10, { troops: 200, quality: 2, utype: 1 });
      place(s, 1, 6, 140, 10, 10, { troops: 40, quality: 2, utype: 0, owner: 1 });
      // Whitestone's unit is read in the mover's list: slot 6 of the Highlord's is on the map.
      place(s, 0, 6, 33, 11, 11, {});
      putUnit(s, 33, { owner: 2 });
    });
    expect(word(st, TU + 6 + 10)).toBe(4);
    expect(word(st, TU + 222 + 10)).toBe(300);
    expect(word(st, TU + 6 + 2)).toBe(300);
    expect(word(st, TU + 222 + 2)).toBe(75);
    expect(word(st, TU + 6 + 20)).toBe(40);
    expect(word(st, TU + 222 + 20)).toBe(10);
    expect(b.unit).toBe(255);
  });

  it('skips a third owner, a unit with no troops (a leader, which workOutStrength would make 50), and one off the map not carried', () => {
    const { st } = run((s) => {
      place(s, 0, 3, 30, 10, 10, { troops: 4, utype: 0, owner: 2 });
      place(s, 0, 4, 31, 10, 10, { troops: 0, utype: 7 });
      place(s, 0, 5, 32, 255, 255, { troops: 7, utype: 6 });
    });
    for (let a = TU + 6; a <= TU + 45; a++) expect(st.peek(a)).toBe(0);
    for (let a = TU + 222; a <= TU + 261; a++) expect(st.peek(a)).toBe(0);
    // A third owner's words would be TU+46 and TU+262 on.
    expect([st.peek(TU + 46), st.peek(TU + 47), st.peek(TU + 262), st.peek(TU + 263)]).toEqual([0, 0, 0, 0]);
  });

  it('counts a carried unit (slot 255), and one whose row only is 255', () => {
    const { st } = run((s) => {
      putUnit(s, 32, { troops: 7, utype: 6, carrying: 1 });
      place(s, 0, 5, 33, 3, 255, { troops: 9, utype: 6 });
    });
    expect(word(st, TU + 6 + 12)).toBe(16);
  });

  it("reads the other side's unit in the mover's list: off there, it is skipped", () => {
    const { st } = run((s) => {
      place(s, 1, 6, 140, 10, 10, { troops: 40, utype: 6, owner: 1 });
    });
    expect(word(st, TU + 6 + 32)).toBe(0);
  });

  it("for Whitestone, a Highlord unit's square is read in Whitestone's list", () => {
    const { st, b } = run((s) => {
      place(s, 0, 6, 40, 10, 10, { troops: 40, utype: 6 });
      place(s, 1, 6, 140, 10, 10, { troops: 50, utype: 6, owner: 1 });
      place(s, 0, 7, 41, 10, 10, { troops: 60, utype: 6 });
    }, 5, 1);
    expect(word(st, TU + 6 + 12)).toBe(40);
    expect(word(st, TU + 6 + 32)).toBe(50);
    expect(b.side).toBe(1);
  });

  it('stores the low byte of a total above 65,535, and never throws', () => {
    const { st, b } = run((s) => {
      place(s, 0, 0, 0, 10, 10, {});
      for (let u = 0; u < 200; u++) {
        putUnit(s, u, { troops: 511, utype: 6 });
        s.poke(0xd000 + 255 * 7 + u, 0);
      }
    });
    // 200 × 511 = 102,200 = 399 × 256 + 56: the high byte 399 stored as 143.
    expect([st.peek(TU + 18), st.peek(TU + 19)]).toEqual([143, 56]);
    expect([st.peek(TU + 234), st.peek(TU + 235)]).toEqual([143, 56]);
    // The level: the Highlord's strength is read from the stored bytes.
    expect(b.hlStrength).toBe(143 * 256 + 56 + 1);
  });

  it('adds to the word already there, with the carry into the high byte', () => {
    const { st } = run((s) => {
      place(s, 0, 0, 10, 10, 10, { troops: 200, utype: 6 });
      place(s, 0, 1, 11, 10, 10, { troops: 100, utype: 6 });
    });
    expect([st.peek(TU + 18), st.peek(TU + 19)]).toEqual([1, 44]);
  });
});

describe('Part 5, steps 5 to 7: the side totals', () => {
  it('hlFleets, wsDragons, the strengths, and the values left', () => {
    const { b } = run((s) => {
      place(s, 0, 0, 10, 10, 10, { troops: 30, quality: 2, utype: 2 });
      place(s, 0, 1, 11, 10, 10, { troops: 2, quality: 2, utype: 5, owner: 1 });
      place(s, 0, 2, 12, 10, 10, { troops: 100, quality: 2, utype: 0 });
      place(s, 0, 3, 13, 10, 10, { troops: 100, quality: 2, utype: 9, owner: 1 });
    });
    expect([b.hlFleets, b.wsDragons, b.workB]).toEqual([30, 2, 2]);
    // The Highlord: 30 × 0.25 (7) and 100 × 0.25 (25); Whitestone: 600 × 0.25 (150) and 175.
    expect([b.hlStrength, b.wsStrength]).toEqual([1 + 7 + 25, 1 + 150 + 175]);
    expect([b.opening, b.invasion, b.utype]).toEqual([0, 255, 10]);
  });

  it('sums all ten words of each side, and only those', () => {
    const { b } = run((s) => {
      place(s, 0, 0, 10, 10, 10, { troops: 5, utype: 6 });
      place(s, 0, 1, 11, 10, 10, { troops: 4, quality: 2, utype: 9 });
      place(s, 0, 2, 12, 10, 10, { troops: 50, utype: 6, owner: 1 });
      place(s, 0, 3, 13, 10, 10, { troops: 4, quality: 2, utype: 9, owner: 1 });
    });
    expect([b.hlStrength, b.wsStrength]).toEqual([1 + 5 + 175, 1 + 50 + 175]);
  });
});

describe('Part 5, step 8: the level', () => {
  const level = (hl: number[], ws: number[], dragon = true) => {
    const { b, st } = run((s) => forces(s, hl, ws, dragon));
    return [b.level, st.peek(RX + 51), b.workD];
  };

  it('the FAC: 900 / 1000 gives 8, not 9: level 3', () => {
    expect(level([450, 449], [479, 479])).toEqual([3, 1, 8]);
  });

  it('a ratio of 1: level 4', () => {
    expect(level([500, 499], [479, 479])).toEqual([4, 1, 10]);
  });

  it('below a tenth: workD raised to 1, level 0', () => {
    expect(level([], [479, 479])).toEqual([0, 0, 1]);
  });

  // Whitestone's strength 1,024 (479 + 479 + 24 + the dragon's 41, plus 1): exact ratios.
  const WS = [479, 479, 24];

  it('a ratio of 2 gives level 8 (not 9: the clamp), 1.75 level 8; RX+51 2', () => {
    expect(level([500, 500, 500, 500, 47], WS)).toEqual([8, 2, 20]);
    expect(level([500, 500, 500, 291], WS)).toEqual([8, 2, 17]);
  });

  it('a ratio of 1.5: level 7, RX+51 2; of 1.375: level 6, RX+51 2; of 1.25: level 5, RX+51 1', () => {
    expect(level([500, 500, 500, 35], WS)).toEqual([7, 2, 15]);
    expect(level([500, 500, 407], WS)).toEqual([6, 2, 13]);
    expect(level([500, 500, 279], WS)).toEqual([5, 1, 12]);
  });

  it('above ten times: workD 100, level 8', () => {
    expect(level([500, 500, 500], [100], true)).toEqual([8, 2, 100]);
  });

  it("level 8 whenever Whitestone has no dragons", () => {
    expect(level([450, 449], [500, 499], false)).toEqual([8, 2, 8]);
  });
});

describe('Part 5, step 9: the targets cleared', () => {
  it("clears the mover's slots on the map, to the last slot, and leaves slot one past it", () => {
    const { st, b } = run((s) => {
      s.poke(TU + 332, 4);
      for (let i = 0; i < 7; i++) {
        s.poke(TGX + i, 7);
        s.poke(TGY + i, 8);
      }
      for (const i of [0, 2, 4, 5]) {
        s.poke(UD + 4 * i, 20);
        s.poke(UD + 4 * i + 1, 20);
      }
      s.poke(UD + 4 * 3, 254);
    });
    expect([0, 1, 2, 3, 4, 5].map((i) => st.peek(TGX + i))).toEqual([255, 7, 255, 255, 255, 7]);
    expect([0, 1, 2, 3, 4, 5].map((i) => st.peek(TGY + i))).toEqual([255, 8, 255, 255, 255, 8]);
    expect(b.slot).toBe(5);
  });

  it("for Whitestone, Whitestone's slots and last slot", () => {
    const { st } = run((s) => {
      s.poke(TU + 332, 9);
      s.poke(TU + 333, 1);
      for (let i = 0; i < 3; i++) s.poke(TGX + i, 7);
      s.poke(UD + 4 * 180, 20);
      s.poke(UD + 4 * 181, 20);
      s.poke(UD + 4 * 2, 20);
    }, 5, 1);
    expect([0, 1, 2].map((i) => st.peek(TGX + i))).toEqual([255, 255, 7]);
  });

  it('runs once for a last slot of 0', () => {
    const { st } = run((s) => {
      s.poke(TU + 332, 0);
      s.poke(TGX, 7);
      s.poke(TGX + 1, 7);
      s.poke(UD, 20);
      s.poke(UD + 4, 20);
      // Starts at slot 0: the bytes a slot -1 would read and write.
      s.poke(UD - 4, 20);
      s.poke(TGX - 1, 7);
    });
    expect([st.peek(TGX), st.peek(TGX + 1), st.peek(TGX - 1)]).toEqual([255, 7, 7]);
  });

  it('does not clear the objectives', () => {
    const { st } = run((s) => {
      s.poke(OBJ, 77);
      s.poke(UD, 20);
    });
    expect(st.peek(OBJ)).toBe(77);
  });
});

describe('Part 5, step 10, and a turn past 30', () => {
  it('cut, fallback, concentrate, alwaysZero, shorten and hold', () => {
    const r = setup();
    Object.assign(r.b, { cut: 4, fallback: 3, concentrate: 1, alwaysZero: 2, shorten: 55, hold: 1 });
    r.st.poke(TU, 5);
    totals(r.b);
    const b = r.b;
    expect([b.cut, b.fallback, b.concentrate, b.alwaysZero, b.shorten, b.hold]).toEqual([0, 255, 0, 0, 0, 0]);
  });

  it('turn 150 works as any other', () => {
    const { b, st } = run((s) => forces(s, [450, 449], [479, 479]), 150);
    expect([b.turn, b.level, st.peek(RX + 51)]).toEqual([150, 3, 1]);
  });

  it('writes only the totals, RX+51 and the targets (no NA)', () => {
    const { st } = run((s) => {
      setWord(s, NA + 50, 1234);
    });
    expect(word(st, NA + 50)).toBe(1234);
  });
});
