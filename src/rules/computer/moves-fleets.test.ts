// Module C's Part 14, checked against docs/rules/computer-moves.md: a fleet's move (moveFleet, loadOrUnload): the
// Maelstrom and patrol 2, the loaded fleet near the landing in an enemy's zone of control at each edge
// of its test, chooseNextSquare and the distance to the landing, open sea (but tiles 52 and 54), unloading,
// waiting near the landing west of column 62, loading, and the place each way goes on at.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cargo } from './moves-cargo';
import { moveFleet } from './moves-fleets';
import { cSetup, noCountries, placeOn, setTerrain, setTile, type MoveUnitFields } from './moves-fixture';
import { regions } from './moves-regions';

afterEach(() => {
  vi.restoreAllMocks();
});

interface FleetCase {
  x?: number;
  y?: number;
  tile?: number;
  terrain?: number;
  fields?: MoveUnitFields;
  values?: Record<string, number>;
}

/**
 * The fleet unit 20 in the Highlord's slot 3 at (x, y) on a tile of the terrain given, as Part 10,
 * step 1 leaves it (qx, qy its square, dist to tx, ty), with chooseNextSquare and Part 16 stubbed and recorded.
 */
function fleet(k: FleetCase = {}) {
  const r = cSetup();
  noCountries(r.st);
  const x = k.x ?? 30;
  const y = k.y ?? 20;
  setTile(r.st, x, y, k.tile ?? 40);
  setTerrain(r.st, k.tile ?? 40, k.terrain ?? 10);
  placeOn(r.st, 0, 3, 20, x, y, { utype: 2, op: 9, ...k.fields });
  const c = r.c;
  Object.assign(c, { side: 0, unit: 20, mover: 20, slot: 3 });
  c.readUnit();
  Object.assign(c, { qx: x, qy: y, landX: 33, landY: 22, tx: x, ty: y, zocHere: 0, ...k.values });
  c.ax = c.tx;
  c.ay = c.ty;
  c.measureDistance();
  const seen: unknown[] = [];
  const chooseNextSquare = vi.spyOn(regions, 'chooseNextSquare').mockImplementation(() => {
    seen.push('chooseNextSquare');
  });
  const startLoading = vi.spyOn(cargo, 'startLoading').mockImplementation((cc) => {
    seen.push(['startLoading', cc.job, cc.dist]);
    return 'endWithRedraw';
  });
  return { r, c, seen, chooseNextSquare, startLoading };
}

describe('Part 14, step 1: the fleet\'s square', () => {
  it('tileHere is its tile; on the Maelstrom (12) or with patrol 2 the move ends (endOfMove)', () => {
    const a = fleet({ tile: 77, terrain: 12, values: { tx: 50 } });
    expect(moveFleet(a.c)).toBe('endOfMove');
    expect([a.c.tileHere, a.c.tile, a.c.terrain]).toEqual([77, 77, 12]);
    expect(a.seen).toEqual([]);
    const b = fleet({ fields: { patrol: 2 }, values: { tx: 50 } });
    expect(moveFleet(b.c)).toBe('endOfMove');
    expect(b.seen).toEqual([]);
    const d = fleet({ fields: { patrol: 1 }, values: { tx: 50 } });
    expect(moveFleet(d.c)).toBe('chooseDirection');
  });
});

describe('Part 14, step 2: away from its target', () => {
  it('goes to chooseDirection unless at its target (dist 0)', () => {
    const a = fleet({ values: { tx: 31 } });
    expect(moveFleet(a.c)).toBe('chooseDirection');
    expect(a.seen).toEqual([]);
    const b = fleet({ x: 10, values: { tx: 10 } });
    moveFleet(b.c);
    expect(b.seen[0]).toBe('chooseNextSquare');
  });

  it('a loaded fleet in a zone of control, within 4 of the landing, on a river, port or coast goes on', () => {
    const goesOn = (k: FleetCase) => {
      const f = fleet({ fields: { carrying: 1 }, ...k, values: { zocHere: 1, tx: 50, ...k.values } });
      const place = moveFleet(f.c);
      return f.seen[0] === 'chooseNextSquare' ? 'on' : place;
    };
    // The landing is (33, 22).
    for (const terrain of [7, 9, 10]) expect(goesOn({ terrain })).toBe('on');
    for (const [x, y] of [[29, 18], [37, 26], [37, 18], [29, 26]]) expect(goesOn({ x, y })).toBe('on');
    for (const terrain of [8, 11, 6]) expect(goesOn({ terrain })).toBe('chooseDirection');
    for (const [x, y] of [[28, 22], [38, 22], [33, 17], [33, 27]]) expect(goesOn({ x, y })).toBe('chooseDirection');
    expect(goesOn({ values: { zocHere: 0 } })).toBe('chooseDirection');
    expect(goesOn({ fields: { carrying: 0 } })).toBe('chooseDirection');
  });
});

describe('Part 14, steps 3 to 5: loadOrUnload', () => {
  it('step 3: chooseNextSquare, then dist to the landing and ax, ay the target', () => {
    const f = fleet({ x: 30, y: 20, terrain: 11, tile: 50 });
    f.chooseNextSquare.mockImplementation((cc) => {
      cc.tx = 40;
      cc.ty = 41;
    });
    expect(moveFleet(f.c)).toBe('chooseDirection');
    expect([f.c.dist, f.c.ax, f.c.ay]).toEqual([3, 40, 41]);
  });

  it('step 4 is skipped on open sea (terrain 11), but tiles 52 and 54: step 5, dist 0 ends the move', () => {
    const a = fleet({ terrain: 11, tile: 50, fields: { carrying: 1 } });
    expect(moveFleet(a.c)).toBe('chooseDirection');
    expect(a.seen).toEqual(['chooseNextSquare']);
    const b = fleet({ x: 33, y: 22, terrain: 11, tile: 50, fields: { carrying: 1 } });
    expect(moveFleet(b.c)).toBe('endOfMove');
    for (const tile of [52, 54]) {
      const d = fleet({ terrain: 11, tile, fields: { carrying: 1 } });
      expect(moveFleet(d.c)).toBe('endWithRedraw');
      expect(d.seen).toEqual(['chooseNextSquare', ['startLoading', 2, 3]]);
    }
  });

  it('4.1: a loaded fleet unloads within 4 of the landing, or in a zone of control; going on where Part 16 says', () => {
    const at = (x: number, zocHere: number) => {
      const f = fleet({ x, y: 22, fields: { carrying: 1 }, values: { zocHere, tx: x } });
      return { place: moveFleet(f.c), seen: f.seen, job: f.c.job };
    };
    expect(at(29, 0)).toEqual({ place: 'endWithRedraw', seen: ['chooseNextSquare', ['startLoading', 2, 4]], job: 2 });
    expect(at(28, 1)).toEqual({ place: 'endWithRedraw', seen: ['chooseNextSquare', ['startLoading', 2, 5]], job: 2 });
    expect(at(28, 0)).toEqual({ place: 'chooseDirection', seen: ['chooseNextSquare'], job: 0 });
  });

  it('4.2 and 4.3: an empty fleet waits within 4 of the landing west of column 62, and otherwise loads', () => {
    const at = (x: number, landX: number) => {
      const f = fleet({ x, y: 22, values: { landX, tx: x } });
      return { place: moveFleet(f.c), seen: f.seen, job: f.c.job };
    };
    expect(at(61, 65)).toEqual({ place: 'endOfMove', seen: ['chooseNextSquare'], job: 0 });
    expect(at(62, 65)).toEqual({ place: 'endWithRedraw', seen: ['chooseNextSquare', ['startLoading', 1, 3]], job: 1 });
    expect(at(30, 35)).toEqual({ place: 'endWithRedraw', seen: ['chooseNextSquare', ['startLoading', 1, 5]], job: 1 });
    expect(at(30, 34)).toEqual({ place: 'endOfMove', seen: ['chooseNextSquare'], job: 0 });
  });

  it("Part 16's place comes back as it is", () => {
    for (const p of ['measureAgain', 'endOfMove', 'endWithRedraw'] as const) {
      const f = fleet({ values: { landX: 50 } });
      f.startLoading.mockReturnValue(p);
      expect(moveFleet(f.c)).toBe(p);
    }
  });
});

describe('Part 14, step 3 at its edge', () => {
  it('the distance is to the landing\'s own row, not the row chooseNextSquare left in ay', () => {
    const f = fleet({ x: 30, y: 20, terrain: 11, tile: 50, values: { landX: 33, landY: 30 } });
    f.chooseNextSquare.mockImplementation((cc) => {
      cc.tx = 40;
      cc.ty = 41;
      cc.ay = 20;
    });
    moveFleet(f.c);
    expect(f.c.dist).toBe(10);
  });
});
