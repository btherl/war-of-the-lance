// Module B, Parts 19 and 20, checked against docs/rules/objectives.md: the fleets (the landing
// square, each fleet's troops to carry, the water square next to them, the coastal square by the
// landing, the orders) and the citadels.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { fleets } from './fleets';
import type { B } from './routines';
import { MAP, OBJ, TGX, TGY, TU, U, fakeSearch, place, putSlot, setStatus, setup, writeCapitals } from './fixture';

afterEach(() => {
  vi.restoreAllMocks();
});

function scene(mover = 0) {
  const calls = fakeSearch();
  const r = setup();
  writeCapitals(r.st);
  for (let n = 0; n < 27; n++) setStatus(r.st, n, 2);
  r.st.poke(TU + 332, 5);
  Object.assign(r.b, { mover, enemy: 1 - mover, side: mover, invasion: 16, fallback: 255, hlFleets: 100 });
  return { ...r, calls };
}

const target = (b: B, slot: number) => [b.st.peek(TGX + slot), b.st.peek(TGY + slot), b.st.peek(OBJ + slot)];
/** A tile code (and its terrain) at a square; the blank map's tile 0 is water. */
const tile = (b: B, x: number, y: number, code = 40, terrain = 0) => {
  b.st.poke(MAP + 70 * y + x, code);
  b.st.poke(TU + 94 + code, terrain);
};

/** The fleet unit 50 in the Highlord's slot 3 at (x, y). */
const putFleet = (b: B, x: number, y: number, u3 = 64 + 3) => {
  place(b.st, 0, 3, 50, x, y, { troops: 10, utype: 2 });
  b.st.poke(U(3) + 50, u3);
};

describe('Part 19: the landing square (directFleets)', () => {
  it('no Highlord fleet troops: nothing, landX and landY stay 0', () => {
    const { b, st } = scene();
    putFleet(b, 30, 30);
    Object.assign(b, { hlFleets: 0, passCounter: 5, invasion: 0, fallback: 16 });
    fleets.directFleets(b);
    expect([b.ox, b.oy, b.passCounter, b.landX, b.landY, b.invasion]).toEqual([15, 22, 0, 0, 0, 0]);
    expect(st.peek(U(3) + 50)).toBe(67);
    expect(target(b, 3)).toEqual([255, 255, 0]);
  });

  it('an invasion of 0, 5, 6, 7, 9, 10, 17, 19 or above 21 is replaced by the fallback', () => {
    const got: number[] = [];
    for (const v of [...Array(25).keys(), 255]) {
      const { b } = scene();
      vi.spyOn(fleets, 'directOneFleet').mockImplementation(() => {});
      Object.assign(b, { invasion: v, fallback: 99 });
      fleets.directFleets(b);
      if (b.invasion === 99) got.push(v);
      else expect(b.invasion).toBe(v);
    }
    expect(got).toEqual([0, 5, 6, 7, 9, 10, 17, 19, 22, 23, 24, 255]);
  });

  it("the landing: the invasion's coast square, or its capital; (15, 22) with none", () => {
    const land: Record<number, [number, number]> = {
      1: [24, 27], 2: [57, 25], 3: [3, 22], 4: [18, 18], 8: [65, 17], 11: [65, 11], 12: [41, 21], 13: [47, 4],
      14: [13, 20], 15: [25, 10], 16: [25, 35], 18: [48, 40], 20: [25, 35], 21: [25, 35], 255: [15, 22],
    };
    for (const [v, sq] of Object.entries(land)) {
      const { b } = scene();
      vi.spyOn(fleets, 'directOneFleet').mockImplementation(() => {});
      b.invasion = Number(v);
      fleets.directFleets(b);
      expect([b.landX, b.landY, b.nextX, b.nextY, b.ox, b.oy]).toEqual([...sq, ...sq, ...sq]);
    }
  });

  it("every slot of the Highlord's list, whoever moves", () => {
    for (const mover of [0, 1]) {
      const { b, st } = scene(mover);
      st.poke(TU + 332, 3);
      st.poke(TU + 333, 9);
      const seen: number[] = [];
      vi.spyOn(fleets, 'directOneFleet').mockImplementation((x) => {
        seen.push(x.loopIndex);
      });
      fleets.directFleets(b);
      expect(seen).toEqual([0, 1, 2, 3]);
    }
  });
});

describe('Part 19: a fleet (directOneFleet)', () => {
  /** directOneFleet for slot 3, with the landing at (25, 35) unless values say otherwise. */
  const run = (prepare: (b: B) => void, values: Partial<B> = {}) => {
    const s = scene();
    prepare(s.b);
    // side and sought set otherwise than directOneFleet sets them, to see that it does.
    Object.assign(s.b, { nextX: 25, nextY: 35, landX: 25, landY: 35, passCounter: 0, loopIndex: 3, side: 1, sought: 1 }, values);
    fleets.directOneFleet(s.b);
    return { ...s, fleet: target(s.b, 3) };
  };

  it('an empty slot, or a unit not a fleet: nothing', () => {
    const empty = run(() => {});
    expect(empty.fleet).toEqual([255, 255, 0]);
    expect(empty.b.unit).toBe(255);
    const army = run((b) => place(b.st, 0, 3, 50, 30, 30, { troops: 10 }));
    expect(army.fleet).toEqual([255, 255, 0]);
    expect(army.st.peek(U(3) + 50)).toBe(0);
  });

  it('patrol set (bits 5–6 = 1); no invasion: the fleet to the landing square, side untouched', () => {
    const r = run((b) => putFleet(b, 30, 30), { invasion: 255, landX: 15, landY: 22, side: 1 });
    expect(r.st.peek(U(3) + 50)).toBe(32 + 3);
    expect(r.fleet).toEqual([15, 22, 27 + 64]);
    expect([r.b.side, r.b.fleetSlot, r.b.carryIndex, r.b.tx, r.b.ty]).toEqual([1, 3, 0, 15, 22]);
    expect(r.calls).toEqual([]);
    const carrying = run((b) => putFleet(b, 30, 30, 128 + 64 + 9), { invasion: 255 });
    expect(carrying.st.peek(U(3) + 50)).toBe(128 + 32 + 9);
  });

  it('a fleet carrying units: the first water square around the landing, N to NW, which becomes the landing', () => {
    // carryIndex and savedValue as an earlier fleet that found troops left them: set afresh.
    const r = run((b) => {
      putFleet(b, 40, 40, 128 + 3);
      place(b.st, 0, 2, 52, 30, 30, { troops: 100 });
    }, { carryIndex: 256, savedValue: 2 });
    expect(r.fleet).toEqual([25, 34, 91]);
    expect([r.b.landX, r.b.landY, r.b.side, r.b.dirIndex, r.b.passCounter]).toEqual([25, 34, 0, 9, 0]);
    expect(target(r.b, 2)).toEqual([255, 255, 0]);
    expect(r.calls).toEqual([]);
  });

  it('the water around the landing: tiles below 21, or terrain 7, 9, 10 or 11', () => {
    const first = (code: number, terrain: number) =>
      run((b) => {
        putFleet(b, 40, 40, 128);
        tile(b, 25, 34, code, terrain);
      });
    const at = (code: number, terrain: number) => {
      const r = first(code, terrain);
      return [r.fleet[0], r.fleet[1], r.b.landX, r.b.landY];
    };
    expect(at(20, 0)).toEqual([25, 34, 25, 34]);
    expect(at(21, 0)).toEqual([26, 34, 26, 34]);
    for (const t of [7, 9, 10, 11]) expect(at(40, t)).toEqual([25, 34, 25, 34]);
    expect(at(40, 8)).toEqual([26, 34, 26, 34]);
  });

  it('neighbours of the landing off the map are passed over', () => {
    const r = run((b) => putFleet(b, 40, 40, 128), { nextX: 35, nextY: 0, landX: 35, landY: 0 });
    expect(r.fleet).toEqual([36, 0, 91]);
    expect([r.b.landX, r.b.landY]).toEqual([36, 0]);
  });

  it('no water around the landing: the fleet to its NW neighbour, the landing unchanged', () => {
    const r = run((b) => {
      putFleet(b, 40, 40, 128);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) tile(b, 25 + dx, 35 + dy);
    });
    expect(r.fleet).toEqual([24, 34, 91]);
    expect([r.b.landX, r.b.landY, r.b.dirIndex]).toEqual([25, 35, 9]);
  });

  /** A fleet at (30, 30), and Highlord troops in slot 4 at (34, 30) on land, with objective order 3. */
  const pickUp = (prepare: (b: B) => void = () => {}, values: Partial<B> = {}, troops = {}) =>
    run((b) => {
      // nearestOrCount as an earlier sail left it: the walk counts from 0 again.
      putFleet(b, 30, 30);
      place(b.st, 0, 4, 51, 34, 30, { troops: 100, ...troops });
      b.st.poke(OBJ + 4, 3 * 32 + 16);
      tile(b, 34, 30);
      prepare(b);
    }, { nearestOrCount: 8, ...values });

  it('troops to carry: the fleet sails towards them; they go to the land square, the fleet to the last water', () => {
    const r = pickUp();
    expect(target(r.b, 4)).toEqual([34, 30, 91]);
    expect(r.fleet).toEqual([33, 30, 91]);
    expect([r.b.passCounter, r.b.carryIndex, r.b.savedValue, r.b.nearestOrCount, r.b.landX, r.b.landY]).toEqual([1, 256, 4, 3, 25, 35]);
    expect(r.calls.map((c) => [c.originSide, c.targetSide, c.range, c.x, c.y])).toEqual([[1, 0, 7, 30, 30]]);
  });

  it('troops on a water square: both to it', () => {
    const r = pickUp((b) => tile(b, 34, 30, 0));
    expect(target(r.b, 4)).toEqual([34, 30, 91]);
    expect(r.fleet).toEqual([34, 30, 91]);
    expect(r.b.workA).toBe(0);
  });

  it('the walk stops at land: a tile of 19 or more not water, or a port', () => {
    const stop = (code: number, terrain: number) => {
      const r = pickUp((b) => tile(b, 32, 30, code, terrain));
      return [target(r.b, 4)[0], r.fleet[0]];
    };
    expect(stop(18, 0)).toEqual([34, 33]);
    expect(stop(19, 0)).toEqual([32, 31]);
    for (const t of [7, 10, 11]) expect(stop(41, t)).toEqual([34, 33]);
    expect(stop(41, 9)).toEqual([32, 31]);
    expect(stop(5, 9)).toEqual([32, 31]);
  });

  it('only foot units (0, 1, 8) with orders above 2 are carried', () => {
    for (const t of [1, 8]) expect(target(pickUp(() => {}, {}, { utype: t }).b, 4)).toEqual([34, 30, 91]);
    const peg = pickUp(() => {}, {}, { utype: 3 });
    expect(target(peg.b, 4)).toEqual([255, 255, 112]);
    expect([peg.fleet, peg.b.carryIndex, peg.b.passCounter]).toEqual([[25, 34, 91], 2, 0]);
    const held = pickUp((b) => b.st.poke(OBJ + 4, 2 * 32 + 16));
    expect(target(held.b, 4)).toEqual([255, 255, 80]);
    expect(held.fleet).toEqual([25, 34, 91]);
  });

  it('the first troops found are taken', () => {
    const r = pickUp((b) => {
      place(b.st, 0, 2, 52, 30, 33, { troops: 100 });
      tile(b, 30, 33);
      tile(b, 30, 32);
      b.st.poke(OBJ + 2, 5 * 32);
    });
    // The walk south stops before (30, 32), land: the troops go there, not to their own square.
    expect(target(r.b, 2)).toEqual([30, 32, 91]);
    expect(target(r.b, 4)).toEqual([255, 255, 112]);
    expect(r.fleet).toEqual([30, 31, 91]);
  });

  it('a fleet within 4 of the landing, or after seven pick-ups west of column 60, goes to the landing', () => {
    const near = pickUp(() => {}, { nextX: 26, nextY: 30, landX: 26, landY: 30 });
    expect(target(near.b, 4)).toEqual([255, 255, 112]);
    expect(near.fleet).toEqual([26, 29, 91]);
    expect(near.calls).toEqual([]);
    const five = pickUp(() => {}, { nextX: 25, nextY: 30, landX: 25, landY: 30 });
    expect(target(five.b, 4)).toEqual([34, 30, 91]);
    expect(pickUp(() => {}, { passCounter: 7 }).calls).toEqual([]);
    expect(pickUp(() => {}, { passCounter: 6 }).b.passCounter).toBe(7);
  });

  it("troops on the fleet's own square, listed before it: both stay there", () => {
    const r = run((b) => {
      putFleet(b, 30, 30);
      place(b.st, 0, 4, 51, 30, 30, { troops: 100 });
      b.st.poke(OBJ + 4, 3 * 32);
      place(b.st, 0, 2, 52, 10, 10, { troops: 100 });
      b.st.poke(OBJ + 2, 3 * 32);
    }, { qx: 1, qy: 2 });
    expect(target(r.b, 4)).toEqual([30, 30, 91]);
    expect(r.fleet).toEqual([30, 30, 91]);
    expect(target(r.b, 2)).toEqual([255, 255, 96]);
    expect([r.b.savedValue, r.b.nearestOrCount]).toEqual([4, 0]);
  });

  it("a fleet off the map finds no troops: the page's slot 255 is not read", () => {
    const r = run((b) => {
      place(b.st, 0, 3, 50, 255, 255, { troops: 10, utype: 2 });
      place(b.st, 1, 75, 175, 30, 30, { troops: 100, owner: 1 });
      b.st.poke(OBJ + 255, 3 * 32);
    });
    expect(r.calls.map((c) => c.range)).toEqual([3]);
    expect(r.fleet).toEqual([25, 34, 91]);
    expect([r.st.peek(TGX + 255), r.st.peek(OBJ + 255), r.b.carryIndex]).toEqual([255, 96, 0]);
  });

  it('an empty slot whose unit 255 reads as a fleet is passed over', () => {
    const r = run((b) => b.st.poke(U(7), 6));
    expect(r.fleet).toEqual([255, 255, 0]);
    expect(r.st.peek(U(4))).toBe(0);
  });

  it('seven pick-ups: a fleet at column 60 still picks up', () => {
    const r = run((b) => {
      putFleet(b, 60, 20);
      place(b.st, 0, 4, 51, 64, 20, { troops: 100 });
      b.st.poke(OBJ + 4, 3 * 32);
      tile(b, 64, 20);
    }, { passCounter: 7 });
    expect(r.b.passCounter).toBe(8);
    expect(r.calls[0]!.range).toBe(7);
    const w = run((b) => {
      putFleet(b, 59, 20);
      place(b.st, 0, 4, 51, 63, 20, { troops: 100 });
      b.st.poke(OBJ + 4, 3 * 32);
    }, { passCounter: 7 });
    expect([w.b.passCounter, w.calls.length]).toEqual([7, 0]);
  });

  it('east of column 62 the troops are looked for within 2', () => {
    const east = run((b) => putFleet(b, 63, 20));
    expect(east.calls[0]!.range).toBe(3);
    const west = run((b) => putFleet(b, 62, 20));
    expect(west.calls[0]!.range).toBe(7);
  });

  it('a sail that fails (off the map): the troops still get the order, with their own square', () => {
    const r = pickUp((b) => {
      vi.spyOn(b, 'stepToNeighbour').mockImplementationOnce(function (this: B) {
        this.workA = 1;
      });
    });
    expect(target(r.b, 4)).toEqual([34, 30, 91]);
    expect(r.b.passCounter).toBe(1);
    expect(r.b.nearestOrCount).toBe(0);
    // The fleet goes by the landing (step 10).
    expect(r.fleet).toEqual([25, 34, 91]);
    expect([r.b.landX, r.b.landY]).toEqual([25, 34]);
  });

  it('a sail of 10 steps: the troops get the order at their square, the fleet goes by the landing', () => {
    const r = pickUp((b) => {
      tile(b, 34, 30, 0);
      vi.spyOn(b, 'findDirection').mockImplementation(function (this: B) {
        this.d = 1;
        this.dir = 3;
      });
    });
    expect(r.b.nearestOrCount).toBe(10);
    expect(target(r.b, 4)).toEqual([34, 30, 91]);
    expect(r.fleet).toEqual([25, 34, 91]);
    expect([r.b.landX, r.b.landY]).toEqual([25, 34]);
  });

  it('nine steps are not ten', () => {
    const r = pickUp((b) => {
      tile(b, 34, 30, 0);
      let n = 0;
      vi.spyOn(b, 'findDirection').mockImplementation(function (this: B) {
        n += 1;
        this.d = n < 10 ? 1 : 0;
        this.dir = 3;
      });
    });
    expect(r.b.nearestOrCount).toBe(9);
    expect(r.fleet).toEqual([39, 30, 91]);
  });

  it('the fleets as a whole: each picks up, and passCounter counts', () => {
    const { b, st } = scene();
    st.poke(TU + 332, 6);
    putFleet(b, 30, 30);
    place(st, 0, 6, 56, 30, 20, { troops: 10, utype: 2 });
    place(st, 0, 4, 51, 34, 30, { troops: 100 });
    place(st, 0, 5, 52, 34, 20, { troops: 100 });
    st.poke(OBJ + 4, 3 * 32);
    st.poke(OBJ + 5, 4 * 32);
    tile(b, 34, 30);
    tile(b, 34, 20);
    fleets.directFleets(b);
    expect(b.passCounter).toBe(2);
    expect([target(b, 3), target(b, 4), target(b, 5), target(b, 6)]).toEqual([
      [33, 30, 91], [34, 30, 91], [34, 20, 91], [33, 20, 91],
    ]);
  });
});

describe('Part 20: the citadels (sendCitadels)', () => {
  it('units 210, 211 and 212 to (40, 20), (41, 20) and (40, 22), for Neraka, order 1', () => {
    const { b, st } = scene();
    place(st, 0, 5, 210, 10, 10, { utype: 6 });
    place(st, 0, 6, 211, 11, 10, { utype: 6 });
    place(st, 0, 7, 212, 12, 10, { utype: 6 });
    place(st, 0, 8, 213, 12, 10, { utype: 6 });
    place(st, 0, 4, 209, 12, 10, { utype: 6 });
    b.side = 0;
    fleets.sendCitadels(b);
    expect([5, 6, 7, 8, 4].map((s) => target(b, s))).toEqual([
      [40, 20, 44], [41, 20, 44], [40, 22, 44], [255, 255, 0], [255, 255, 0],
    ]);
    expect([b.unit, b.nation, b.order]).toEqual([213, 12, 1]);
  });

  it("a citadel with no slot, or off the map, is passed over; side's list as last set", () => {
    const { b, st } = scene();
    putSlot(st, 0, 6, 211);
    place(st, 1, 7, 212, 12, 10, { utype: 6, owner: 1 });
    b.side = 0;
    fleets.sendCitadels(b);
    expect([target(b, 6), target(b, 7)]).toEqual([[255, 255, 0], [255, 255, 0]]);
    b.side = 1;
    fleets.sendCitadels(b);
    expect(target(b, 7)).toEqual([40, 22, 44]);
    expect([b.nation, b.order]).toEqual([12, 1]);
    // With no slot, slot 255's square (Whitestone's slot 75's, side 0) is read but not used.
    const phantom = scene();
    place(phantom.st, 1, 75, 175, 30, 30, { owner: 1 });
    phantom.b.side = 0;
    fleets.sendCitadels(phantom.b);
    expect([phantom.st.peek(TGX + 255), phantom.st.peek(OBJ + 255), phantom.b.px]).toEqual([255, 0, 30]);
    const none = scene();
    Object.assign(none.b, { nation: 4, order: 3 });
    fleets.sendCitadels(none.b);
    expect([none.b.nation, none.b.order, none.b.slot]).toEqual([4, 3, 255]);
  });
});
