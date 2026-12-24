// Module C's unit move, checked against docs/rules/computer-moves.md: Part 8 (a unit's move
// begins: the mark, the values reset, the target, the fleets' hook, the waypoint taken, the class,
// no OP, the window, Part 9's hook), Part 10 (before each step: the zone of control, the draws and
// their comparisons at their limits, next to the target, a random neighbour of the target), Part
// 11 (the heading, the tried table, the last direction again, the preferences, the kept direction
// and the end), Part 12 (one step: each refusal, the costs, the move with and without a screen, the
// progress check), Part 13 (the end of a move, and the way back from a square where the unit may
// not stop), and whole moves for both sides and past turn 30.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { fac } from '../../engine/applesoft/fac';
import { UD } from '../../engine/state/block';
import { searchGives } from './fixture';
import { attacks } from './moves-attacks';
import { secondHalf } from './moves-hooks';
import { regions } from './moves-regions';
import {
  NA, PREFERENCES, SL, ap, drawFor, TGX, TGY, TU, U, cSetup, drawsGive, nationStatus, noCountries, placeOn, putMover, recordDraws,
  recordScreen, setColumn, setTerrain, setTile, type MoveUnitFields,
} from './moves-fixture';
import type { C } from './moves-routines';
import { moveSteps } from './moves-steps';

afterEach(() => {
  vi.restoreAllMocks();
});

/** The draw that gives INT(1 + 8 × RND) = d. */
const dirDraw = (d: number): number => (d - 0.5) / 8;

/** A setup with no countries and C's preferences in NA+546 on. */
function mk(opts: { screen?: boolean } = {}) {
  const r = cSetup(opts);
  noCountries(r.st);
  PREFERENCES.flat().forEach((v, i) => r.st.poke(NA + 546 + i, v));
  return r;
}

/** Unit 10 in the Highlord's slot 0 at (x, y), read by readUnit as the mover, with C's usual values. */
function mover(r: ReturnType<typeof mk>, x: number, y: number, f: MoveUnitFields = {}, target: [number, number] = [x, y]) {
  placeOn(r.st, 0, 0, 10, x, y, { op: 10, moved: 1, ...f }, target);
  const c = r.c;
  Object.assign(c, { side: 0, unit: 10, mover: 10, slot: 0 });
  c.readUnit();
  Object.assign(c, { tx: target[0], ty: target[1], lastDir: 20, backX: x, backY: y, fourX: x, fourY: y });
  c.cls = 2 * (c.utype === 2 ? 1 : 0) + (c.utype > 2 && c.utype < 7 ? 1 : 0) + 3 * (c.utype === 9 ? 1 : 0);
  return c;
}

describe('the checks on the draws used at their limits', () => {
  it('100 × RND and 10 × RND, stored, give the limits exactly', () => {
    // No Applesoft number gives 100 × RND = 30 or 10 × RND = 6 exactly: those limits are never met.
    expect(() => drawFor(100, 30)).toThrow();
    expect(() => drawFor(10, 6)).toThrow();
    expect(fac(drawFor(10, 5)).mul(10).st()).toBe(5);
    expect(fac(drawFor(10, 8)).mul(10).st()).toBe(8);
    expect(fac(ap(0.31)).mul(100).st()).toBeGreaterThan(30);
    for (let d = 1; d <= 8; d++) expect(fac(dirDraw(d)).mul(8).add(1).int().st()).toBe(d);
    // The largest RND below 0.5 gives direction 4, not 5.
    expect(fac(0.5 - 2 ** -33).mul(8).add(1).int().st()).toBe(4);
  });
});

describe('Part 8: a unit\'s move begins (moveUnit)', () => {
  it('step 1: the mark first, with a screen; step 2: the values reset; step 7: no OP ends the move', () => {
    const r = mk({ screen: true });
    placeOn(r.st, 0, 4, 10, 10, 10, { op: 0, moved: 1 }, [20, 10]);
    const c = r.c;
    Object.assign(c, {
      unit: 10, country: 5, zocHere: 1, zocNext: 1, regionSet: 1, cantStop: 1, stuck: 1, steps: 9, four: 3,
      lastDir: 4, retried: 1, arrived: 1, kept: 6, retries: 1, backX: 77, passedValue: 12,
    });
    const calls = recordScreen(r.ctx.screen!);
    moveSteps.moveUnit(c);
    expect(calls).toEqual([['mark', 0x58c3]]);
    expect([c.mover, c.country, c.zocHere, c.zocNext, c.regionSet, c.cantStop, c.stuck, c.slot, c.steps, c.four, c.lastDir, c.retried, c.arrived, c.kept])
      .toEqual([10, 0, 0, 0, 0, 0, 0, 4, 0, 0, 20, 0, 0, 0]);
    // Not reset: retries (step 8), backX, the scratch values.
    expect([c.retries, c.backX, c.passedValue]).toEqual([1, 77, 12]);
    expect(r.st.peek(U(2) + 10)).toBe(64);
  });

  it('step 3: readUnit and the slot\'s target, tx, ty the target', () => {
    const r = mk();
    placeOn(r.st, 0, 4, 10, 10, 10, { op: 0, moved: 1, nation: 7, utype: 1 }, [20, 12]);
    const c = r.c;
    c.unit = 10;
    moveSteps.moveUnit(c);
    expect([c.nation, c.utype, c.x, c.y, c.ax, c.ay, c.dist, c.tx, c.ty]).toEqual([7, 1, 10, 10, 20, 12, 10, 20, 12]);
  });

  it('step 5: on its target, the waypoint taken; still there, the move is over at once', () => {
    const r = mk({ screen: true });
    placeOn(r.st, 0, 4, 10, 10, 10, { op: 5, moved: 1, u8: 10, u9: 10 }, [10, 10]);
    r.st.poke(U(2) + 10, 64 + 5);
    const c = r.c;
    c.unit = 10;
    const calls = recordScreen(r.ctx.screen!);
    const goOn = vi.spyOn(moveSteps, 'goOn');
    moveSteps.moveUnit(c);
    expect(calls).toEqual([['mark', 0x58c3]]);
    expect(goOn).not.toHaveBeenCalled();
    expect([c.arrived, c.cls, r.st.peek(U(2) + 10)]).toEqual([1, 0, 69]);
  });

  it('step 5: a waypoint elsewhere becomes the target, and the move goes on', () => {
    const r = mk();
    placeOn(r.st, 0, 4, 10, 10, 10, { op: 5, moved: 1, u8: 13, u9: 10, utype: 4 }, [10, 10]);
    const c = r.c;
    c.unit = 10;
    const goOn = vi.spyOn(moveSteps, 'goOn').mockImplementation(() => {});
    moveSteps.moveUnit(c);
    expect([c.tx, c.ty, c.arrived, c.dist, c.cls]).toEqual([13, 10, 1, 3, 1]);
    expect([r.st.peek(TGX + 4), r.st.peek(TGY + 4)]).toEqual([13, 10]);
    expect(goOn).toHaveBeenCalledWith(c, 'afterStep');
  });

  it('step 4: a fleet runs chooseRegion and skips step 5, even on its target', () => {
    const r = mk();
    placeOn(r.st, 0, 4, 10, 10, 10, { op: 5, moved: 1, utype: 2, u8: 30, u9: 30 }, [10, 10]);
    const c = r.c;
    c.unit = 10;
    const chooseRegion = vi.spyOn(secondHalf, 'chooseRegion');
    const goOn = vi.spyOn(moveSteps, 'goOn').mockImplementation(() => {});
    moveSteps.moveUnit(c);
    expect(chooseRegion).toHaveBeenCalledWith(c);
    expect([c.arrived, c.tx, c.cls]).toEqual([0, 10, 2]);
    expect(goOn).toHaveBeenCalledWith(c, 'afterStep');
  });

  it('step 4: a fleet with no OP after chooseRegion ends at step 7', () => {
    const r = mk();
    placeOn(r.st, 0, 4, 10, 10, 10, { op: 0, moved: 1, utype: 2 }, [12, 10]);
    r.c.unit = 10;
    const goOn = vi.spyOn(moveSteps, 'goOn').mockImplementation(() => {});
    moveSteps.moveUnit(r.c);
    expect(goOn).not.toHaveBeenCalled();
  });

  it('step 6: the class of each type', () => {
    const cls: number[] = [];
    for (let t = 0; t <= 9; t++) {
      const r = mk();
      placeOn(r.st, 0, 4, 10, 10, 10, { op: 0, moved: 1, utype: t }, [12, 10]);
      r.c.unit = 10;
      moveSteps.moveUnit(r.c);
      cls.push(r.c.cls);
    }
    expect(cls).toEqual([0, 0, 2, 1, 1, 1, 1, 0, 0, 3]);
  });

  it('step 8: the back and progress squares, retries 0, U2 without its moved bit, the window; step 10: afterStep', () => {
    const r = mk({ screen: true });
    placeOn(r.st, 0, 4, 10, 10, 11, { op: 7, moved: 1 }, [15, 11]);
    r.st.poke(U(2) + 10, 64 + 7);
    const c = r.c;
    Object.assign(c, { unit: 10, retries: 2 });
    const calls = recordScreen(r.ctx.screen!);
    const goOn = vi.spyOn(moveSteps, 'goOn').mockImplementation(() => {});
    moveSteps.moveUnit(c);
    expect([c.backX, c.backY, c.fourX, c.fourY, c.retries, c.moved]).toEqual([10, 11, 10, 11, 0, 1]);
    expect(r.st.peek(U(2) + 10)).toBe(7);
    expect(calls).toEqual([
      ['mark', 0x58c3], ['poke', 8, 10], ['poke', 9, 11], ['call', 3534], ['work', 530000], ['poke', 8, 10], ['poke', 9, 11],
      ['call', 3492], ['work', 330000],
    ]);
    expect(goOn).toHaveBeenCalledWith(c, 'afterStep');
  });

  it('step 9: Part 9 for dragons, leaders and wizards only, before afterStep', () => {
    const called: number[] = [];
    for (let t = 0; t <= 9; t++) {
      const r = mk();
      placeOn(r.st, 0, 4, 10, 10, 10, { op: 3, moved: 1, utype: t }, [12, 10]);
      r.c.unit = 10;
      const order: string[] = [];
      vi.spyOn(secondHalf, 'chooseOwnTarget').mockImplementation(() => {
        order.push('chooseOwnTarget');
      });
      vi.spyOn(secondHalf, 'chooseRegion').mockImplementation(() => {});
      vi.spyOn(moveSteps, 'goOn').mockImplementation(() => {
        order.push('goOn');
      });
      moveSteps.moveUnit(r.c);
      if (order[0] === 'chooseOwnTarget') called.push(t);
      expect(order[order.length - 1]).toBe('goOn');
      vi.restoreAllMocks();
    }
    expect(called).toEqual([5, 7, 9]);
  });

  it('goOn runs the places in turn until the move is over', () => {
    const r = mk();
    const seen: string[] = [];
    vi.spyOn(moveSteps, 'measureAgain').mockImplementation(() => {
      seen.push('measureAgain');
      return 'endWithRedraw';
    });
    vi.spyOn(moveSteps, 'endWithRedraw').mockImplementation(() => {
      seen.push('endWithRedraw');
      return 'done';
    });
    moveSteps.goOn(r.c, 'measureAgain');
    expect(seen).toEqual(['measureAgain', 'endWithRedraw']);
  });
});

describe('Part 10: before each step', () => {
  it('step 1, afterStep: the zone of control here, the distance to tx, ty; on to measureAgain', () => {
    const r = mk();
    const c = mover(r, 10, 10, {}, [14, 12]);
    placeOn(r.st, 1, 0, 100, 11, 9);
    Object.assign(c, { qx: 0, qy: 0 });
    expect(moveSteps.afterStep(c)).toBe('measureAgain');
    expect([c.qx, c.qy, c.zocHere, c.ax, c.ay, c.dist]).toEqual([10, 10, 1, 14, 12, 4]);
    r.st.poke(UD + 180 * 4, 255);
    expect(moveSteps.afterStep(c)).toBe('measureAgain');
  });

  it('step 1: no OP goes to endOfMove; a fleet to Part 14, going on where it says', () => {
    const r = mk();
    const c = mover(r, 10, 10, {}, [14, 12]);
    c.op = 0;
    expect(moveSteps.afterStep(c)).toBe('endOfMove');
    c.op = 1;
    c.utype = 2;
    const moveFleet = vi.spyOn(secondHalf, 'moveFleet').mockReturnValue('measureAgain');
    expect(moveSteps.afterStep(c)).toBe('measureAgain');
    expect(moveFleet).toHaveBeenCalledWith(c);
    c.op = 0;
    expect(moveSteps.afterStep(c)).toBe('endOfMove');
    expect(moveFleet).toHaveBeenCalledTimes(1);
  });

  it("the hooks run the second half: Part 9, Part 15's chooseRegion, Part 14 (its place given back) and Part 18", () => {
    const r = mk();
    const chooseRegion = vi.spyOn(regions, 'chooseRegion').mockImplementation(() => {});
    const chooseAttacks = vi.spyOn(attacks, 'chooseAttacks').mockImplementation(() => {});
    secondHalf.chooseRegion(r.c);
    secondHalf.chooseAttacks(r.c);
    expect(chooseRegion).toHaveBeenCalledWith(r.c);
    expect(chooseAttacks).toHaveBeenCalledWith(r.c);
    // Part 14 on the Maelstrom ends the move; Part 9 for a leader bound for (48, 38) sets workD alone.
    setTile(r.st, 0, 0, 77);
    setTerrain(r.st, 77, 12);
    Object.assign(r.c, { qx: 0, qy: 0 });
    expect(secondHalf.moveFleet(r.c)).toBe('endOfMove');
    expect(r.c.tileHere).toBe(77);
    Object.assign(r.c, { tx: 48, ty: 38, utype: 7 });
    secondHalf.chooseOwnTarget(r.c);
    expect(r.c.workD).toBe(1);
  });

  it('step 2, measureAgain: the distance again; above 0 to checkZone, else goForWaypoint', () => {
    const r = mk();
    const c = mover(r, 10, 10);
    Object.assign(c, { ax: 11, ay: 10, dist: 0 });
    expect(moveSteps.measureAgain(c)).toBe('checkZone');
    expect(c.dist).toBe(1);
    Object.assign(c, { ax: 10, ay: 10, dist: 5 });
    expect(moveSteps.measureAgain(c)).toBe('goForWaypoint');
  });

  it('step 3, goForWaypoint: the waypoint taken; on it to endOfMove, else on to checkZone', () => {
    const r = mk();
    const c = mover(r, 10, 10, { u8: 10, u9: 10 });
    expect(moveSteps.goForWaypoint(c)).toBe('endOfMove');
    expect(c.arrived).toBe(1);
    r.st.poke(U(8) + 10, 12);
    expect(moveSteps.goForWaypoint(c)).toBe('checkZone');
    expect([c.tx, c.dist]).toEqual([12, 2]);
  });

  describe('step 4, checkZone: the zone of control\'s draw', () => {
    const at = (vals: Partial<C>, draw: number) => {
      const r = mk();
      const c = mover(r, 10, 10);
      Object.assign(c, vals);
      const log = drawsGive(r.ctx, draw);
      return { place: moveSteps.checkZone(c), c, log };
    };

    it('a draw always, keyed by the mover, stored in tempC', () => {
      const { log } = at({ zocHere: 0, dist: 5 }, 0.9);
      expect(log).toEqual([['key', 'highlord', 0, 10], ['rnd', ap(0.9)]]);
    });

    it('in a zone of control with fewer than 4 OP: to inEnemyZone', () => {
      expect(at({ zocHere: 1, op: 3, stuck: 0, dist: 5 }, 0).place).toBe('inEnemyZone');
      expect(at({ zocHere: 1, op: 3, stuck: 0, dist: 5 }, 0).c.tempC).toBe(1);
    });

    it('in a zone of control with 4 OP: to inEnemyZone when 100 × RND is above 30', () => {
      expect(at({ zocHere: 1, op: 4, stuck: 0, dist: 5 }, 0.31).place).toBe('inEnemyZone');
      expect(at({ zocHere: 1, op: 4, stuck: 0, dist: 5 }, 0.2999).place).toBe('chooseDirection');
      expect(at({ zocHere: 1, op: 4, stuck: 0, dist: 1 }, 0.2999).place).toBe('nextToTarget');
      // 100 × RND, not 99 × RND; above 30, not 31.
      expect(at({ zocHere: 1, op: 4, stuck: 0, dist: 5 }, 0.302).place).toBe('inEnemyZone');
      expect(at({ zocHere: 1, op: 4, stuck: 0, dist: 5 }, 0.305).place).toBe('inEnemyZone');
    });

    it('not in a zone of control, or stuck: on by the distance', () => {
      expect(at({ zocHere: 0, op: 3, stuck: 0, dist: 2 }, 0.9).place).toBe('chooseDirection');
      expect(at({ zocHere: 0, op: 3, stuck: 0, dist: 1 }, 0.9).place).toBe('nextToTarget');
      expect(at({ zocHere: 1, op: 3, stuck: 1, dist: 2 }, 0.9).place).toBe('chooseDirection');
      expect(at({ zocHere: 1, op: 3, stuck: 1, dist: 1 }, 0.9).place).toBe('nextToTarget');
      expect(at({ zocHere: 0, op: 3, stuck: 0, dist: 1 }, 0.9).c.tempC).toBe(0);
    });
  });

  describe('step 5, inEnemyZone: in an enemy\'s zone of control', () => {
    const at = (tx: number, utype: number, draw: number) => {
      const r = mk();
      const c = mover(r, 10, 10, { utype });
      Object.assign(c, { ax: tx, ay: 10 });
      const log = drawsGive(r.ctx, draw);
      return { place: moveSteps.inEnemyZone(c), log, c };
    };

    it('more than 3 from the target: on for dragons, wizards and cavalry', () => {
      expect([at(14, 5, 0).place, at(14, 9, 0).place, at(14, 1, 0).place]).toEqual(['chooseDirection', 'chooseDirection', 'chooseDirection']);
      expect(at(14, 5, 0).log.length).toBe(2);
    });

    it('more than 3 from the target: on for others when 10 × RND is above 5', () => {
      expect([at(14, 0, 0.6).place, at(14, 0, drawFor(10, 5)).place, at(14, 7, 0.6).place, at(14, 3, drawFor(10, 5)).place]).toEqual(['chooseDirection', 'endOfMove', 'chooseDirection', 'endOfMove']);
      // 10 × RND, not 9 × RND; above 5, not 6.
      expect([at(14, 0, 0.54).place, at(14, 0, 0.55).place]).toEqual(['chooseDirection', 'chooseDirection']);
    });

    it('3 or less from the target: the move ends, the draw made', () => {
      const r = at(13, 5, 0.9);
      expect([r.place, r.c.dist, r.log.length]).toEqual(['endOfMove', 3, 2]);
    });
  });

  describe('step 6, nextToTarget: next to the target', () => {
    it('an empty target: to chooseDirection, over 0', () => {
      const r = mk();
      const c = mover(r, 10, 10, {}, [11, 10]);
      c.over = 2;
      expect(moveSteps.nextToTarget(c)).toBe('chooseDirection');
      expect([c.over, c.qx, c.qy, c.n, c.workA]).toEqual([0, 11, 10, 0, 1]);
    });

    it("the side's own units: checkStacking; one limit broken outside a zone of control, to tryKeptDirection", () => {
      const r = mk();
      const c = mover(r, 10, 10, {}, [11, 10]);
      placeOn(r.st, 0, 1, 11, 11, 10, { utype: 0 });
      placeOn(r.st, 0, 2, 12, 11, 10, { utype: 0 });
      c.zocHere = 0;
      expect(moveSteps.nextToTarget(c)).toBe('tryKeptDirection');
      expect([c.workA, c.over, c.unit, c.slot]).toEqual([2, 1, 10, 0]);
      c.zocHere = 1;
      expect(moveSteps.nextToTarget(c)).toBe('targetOccupied');
    });

    it("the side's own units with room, or two limits broken: to targetOccupied", () => {
      const r = mk();
      const c = mover(r, 10, 10, {}, [11, 10]);
      placeOn(r.st, 0, 1, 11, 11, 10, { utype: 0 });
      expect(moveSteps.nextToTarget(c)).toBe('targetOccupied');
      expect(c.over).toBe(0);
      const r2 = mk();
      const c2 = mover(r2, 10, 10, { utype: 3 }, [11, 10]);
      for (let s = 1; s < 4; s++) placeOn(r2.st, 0, s, 10 + s, 11, 10, { utype: 0 });
      placeOn(r2.st, 0, 4, 14, 11, 10, { utype: 3 });
      placeOn(r2.st, 0, 5, 15, 11, 10, { utype: 3 });
      expect(moveSteps.nextToTarget(c2)).toBe('targetOccupied');
      expect(c2.over).toBe(2);
    });

    it('the enemy: to targetOccupied, with no stacking count', () => {
      const r = mk();
      const c = mover(r, 10, 10, {}, [11, 10]);
      placeOn(r.st, 1, 1, 101, 11, 10, { utype: 0 });
      c.over = 2;
      expect(moveSteps.nextToTarget(c)).toBe('targetOccupied');
      expect([c.workA, c.over]).toEqual([3, 0]);
    });

    it('for Whitestone, the Highlord on the target is the enemy', () => {
      const r = mk();
      const c = mover(r, 10, 10, {}, [11, 10]);
      c.side = 1;
      placeOn(r.st, 0, 1, 11, 11, 10, { utype: 0 });
      expect(moveSteps.nextToTarget(c)).toBe('targetOccupied');
      expect(c.workA).toBe(3);
    });
  });

  describe('step 7, targetOccupied: another square next to the target', () => {
    const at = (f: MoveUnitFields, draw: number) => {
      const r = mk();
      const c = mover(r, 10, 10, f, [11, 10]);
      c.workD = 5;
      const log = drawsGive(r.ctx, draw);
      return { place: moveSteps.targetOccupied(c), c, log };
    };

    it('fewer than 5 OP: the move ends, the draw made', () => {
      const r = at({ op: 4 }, 0);
      expect([r.place, r.log.length, r.c.workD]).toEqual(['endOfMove', 2, 0]);
      expect(at({ op: 5 }, 0).place).toBe('pickNeighbourTarget');
    });

    it('a wizard: the move ends', () => {
      expect(at({ op: 9, utype: 9 }, 0).place).toBe('endOfMove');
    });

    it('a dragon gives up when 10 × RND, stored, is above 8, a leader above 6 (the FAC case: 10 × 0.8000000000465661 is 8 stored)', () => {
      expect(drawFor(10, 8) * 10).toBeGreaterThan(8);
      expect([at({ utype: 5 }, 0.81).place, at({ utype: 5 }, drawFor(10, 8)).place]).toEqual(['endOfMove', 'pickNeighbourTarget']);
      expect([at({ utype: 7 }, 0.61).place, at({ utype: 7 }, 0.5999).place]).toEqual(['endOfMove', 'pickNeighbourTarget']);
      expect([at({ utype: 0 }, 0.99).place, at({ utype: 6 }, 0.99).place, at({ utype: 8 }, 0.99).place]).toEqual(['pickNeighbourTarget', 'pickNeighbourTarget', 'pickNeighbourTarget']);
    });
  });

  describe('step 8, pickNeighbourTarget: a random neighbour of the target as the new target', () => {
    it('a neighbour differing from the unit\'s square in both column and row is taken', () => {
      const r = mk();
      const c = mover(r, 10, 10, {}, [11, 10]);
      c.workD = 0;
      const log = drawsGive(r.ctx, dirDraw(3), dirDraw(7), dirDraw(2));
      expect(moveSteps.pickNeighbourTarget(c)).toBe('chooseDirection');
      expect(log.filter((e) => e[0] === 'rnd').length).toBe(3);
      expect(log[0]).toEqual(['key', 'highlord', 0, 10]);
      expect([c.tx, c.ty, c.qx, c.qy, c.x, c.y, c.workD, c.dir, c.passedValue, c.workE]).toEqual([12, 9, 10, 10, 10, 10, 3, 2, 10, 10]);
      expect([r.st.peek(TGX), r.st.peek(TGY), r.st.peek(U(8) + 10), r.st.peek(U(9) + 10)]).toEqual([12, 9, 12, 9]);
    });

    it('after 9 tries none is taken: the unit\'s square back, to endOfMove', () => {
      const r = mk();
      const c = mover(r, 10, 10, {}, [11, 10]);
      c.workD = 0;
      const log = drawsGive(r.ctx, dirDraw(3));
      expect(moveSteps.pickNeighbourTarget(c)).toBe('endOfMove');
      expect(log.filter((e) => e[0] === 'rnd').length).toBe(9);
      expect([c.x, c.y, c.tx, c.ty, c.workD]).toEqual([10, 10, 11, 10, 9]);
    });

    it('workD counts on from what targetOccupied left: it starts at 0 there', () => {
      const r = mk();
      const c = mover(r, 10, 10, { op: 9 }, [11, 10]);
      c.workD = 4;
      const log = drawsGive(r.ctx, 0.5, dirDraw(3));
      expect(moveSteps.targetOccupied(c)).toBe('pickNeighbourTarget');
      expect(moveSteps.pickNeighbourTarget(c)).toBe('endOfMove');
      expect(log.filter((e) => e[0] === 'rnd').length).toBe(10);
    });

    it('each direction drawn: INT(1 + 8 × RND)', () => {
      const dirs: number[] = [];
      for (const d of [5, 6, 8]) {
        const r = mk();
        const c = mover(r, 30, 30, {}, [20, 20]);
        c.workD = 0;
        drawsGive(r.ctx, dirDraw(d));
        expect(moveSteps.pickNeighbourTarget(c)).toBe('chooseDirection');
        dirs.push(c.dir, c.tx, c.ty);
      }
      expect(dirs).toEqual([5, 20, 21, 6, 19, 21, 8, 19, 19]);
    });

    it('next to the edge, a neighbour off the map is taken, stored as its low byte', () => {
      const r = mk();
      const c = mover(r, 1, 5, {}, [0, 5]);
      c.workD = 0;
      drawsGive(r.ctx, dirDraw(8));
      expect(moveSteps.pickNeighbourTarget(c)).toBe('chooseDirection');
      expect([c.tx, c.ty]).toEqual([-1, 4]);
      expect([r.st.peek(TGX), r.st.peek(TGY), r.st.peek(U(8) + 10), r.st.peek(U(9) + 10)]).toEqual([255, 4, 255, 4]);
    });

    it('the test is of the neighbour\'s column and row against the unit\'s, not of the map', () => {
      const r = mk();
      const c = mover(r, 10, 10, {}, [11, 11]);
      c.workD = 0;
      // From (11, 11): N is (11, 10), same row as the unit; W (10, 11) same column; NE (12, 10) same row.
      drawsGive(r.ctx, dirDraw(1), dirDraw(7), dirDraw(2), dirDraw(4));
      expect(moveSteps.pickNeighbourTarget(c)).toBe('chooseDirection');
      expect([c.tx, c.ty, c.workD]).toEqual([12, 12, 4]);
    });
  });
});

describe('Part 11: the direction and the other tries', () => {
  it('step 1, chooseDirection: the heading, dir, and the tried table (index 0 tried); workB as measureDistance left it', () => {
    const r = mk();
    const c = mover(r, 10, 10, {}, [13, 11]);
    for (let i = 0; i < 9; i++) r.st.poke(NA + 610 + i, 99);
    expect(moveSteps.chooseDirection(c)).toBe('tryDirection');
    expect([c.ax, c.ay, c.dist, c.heading, c.dir, c.workB]).toEqual([13, 11, 3, 3, 3, 3]);
    expect(Array.from({ length: 8 }, (_, i) => r.st.peek(NA + 610 + i))).toEqual([12, 1, 2, 3, 4, 5, 6, 7]);
    expect(r.st.peek(NA + 618)).toBe(99);
  });

  it('step 2, tryDirection: cost 0, qx, qy the unit\'s square, tries 0', () => {
    const r = mk();
    const c = mover(r, 10, 11);
    Object.assign(c, { cost: 3, qx: 0, qy: 0, tries: 3 });
    expect(moveSteps.tryDirection(c)).toBe('stepInDirection');
    expect([c.cost, c.qx, c.qy, c.tries]).toEqual([0, 10, 11, 0]);
  });

  it('step 4, inNeutralCountry: the target in the blocked square\'s neutral country ends the move', () => {
    const r = mk();
    const c = mover(r, 10, 10, {}, [20, 10]);
    setColumn(r.st, 20, [[8, 48]]);
    Object.assign(c, { country: 8 });
    expect(moveSteps.inNeutralCountry(c)).toBe('endOfMove');
    expect([c.workE, c.qx, c.qy, c.country]).toEqual([8, 20, 10, 8]);
    c.country = 9;
    expect(moveSteps.inNeutralCountry(c)).toBe('stepBlocked');
  });

  it('step 5, costsTooMuch: in two zones of control with fewer than 5 OP, the move ends', () => {
    const r = mk();
    const c = mover(r, 10, 10);
    const at = (zocHere: number, zocNext: number, op: number) => {
      Object.assign(c, { zocHere, zocNext, op });
      return moveSteps.costsTooMuch(c);
    };
    expect([at(1, 1, 4), at(1, 1, 5), at(1, 0, 4), at(0, 1, 4), at(0, 0, 0)]).toEqual(['endOfMove', 'stepBlocked', 'stepBlocked', 'stepBlocked', 'stepBlocked']);
  });

  describe('step 6, stepBlocked: blocked', () => {
    it('next to the target and not stuck: straight to tryKeptDirection', () => {
      const r = mk();
      const c = mover(r, 10, 10, {}, [11, 10]);
      Object.assign(c, { stuck: 0, lastDir: 3, retried: 0, retries: 0, qx: 10, qy: 10 });
      expect(moveSteps.stepBlocked(c)).toBe('tryKeptDirection');
      expect([c.ax, c.ay, c.dist]).toEqual([11, 10, 1]);
    });

    it('the last direction stepped tried again, outside a zone of control, at most twice', () => {
      const r = mk();
      const c = mover(r, 10, 10, {}, [15, 10]);
      Object.assign(c, { stuck: 0, lastDir: 2, retried: 0, retries: 0, qx: 11, qy: 10, dir: 3 });
      expect(moveSteps.stepBlocked(c)).toBe('stepInDirection');
      expect([c.retried, c.dir, c.retries, c.workA]).toEqual([1, 2, 1, 0]);
      expect(moveSteps.stepBlocked(c)).toBe('tryNextDirection');
      c.retried = 0;
      expect(moveSteps.stepBlocked(c)).toBe('stepInDirection');
      expect(c.retries).toBe(2);
      c.retried = 0;
      expect(moveSteps.stepBlocked(c)).toBe('tryNextDirection');
    });

    it('not after no step (lastDir 20), nor at (qx, qy) in a zone of control', () => {
      const r = mk();
      const c = mover(r, 10, 10, {}, [15, 10]);
      Object.assign(c, { stuck: 0, lastDir: 20, retried: 0, retries: 0, qx: 11, qy: 10 });
      expect(moveSteps.stepBlocked(c)).toBe('tryNextDirection');
      Object.assign(c, { lastDir: 8 });
      expect(moveSteps.stepBlocked(c)).toBe('stepInDirection');
      Object.assign(c, { lastDir: 9, retried: 0, retries: 0 });
      expect(moveSteps.stepBlocked(c)).toBe('tryNextDirection');
      placeOn(r.st, 1, 0, 100, 12, 11);
      Object.assign(c, { lastDir: 3, retried: 0, retries: 0, qx: 11, qy: 10 });
      expect(moveSteps.stepBlocked(c)).toBe('tryNextDirection');
      expect(c.workA).toBe(1);
    });

    it('next to the target but stuck: the zone of control and the retry as elsewhere', () => {
      const r = mk();
      const c = mover(r, 10, 10, {}, [11, 10]);
      Object.assign(c, { stuck: 1, lastDir: 3, retried: 0, retries: 0, qx: 10, qy: 10 });
      expect(moveSteps.stepBlocked(c)).toBe('stepInDirection');
    });
  });

  describe('step 7, tryNextDirection: the next preference', () => {
    it('the lowest index not yet tried (1 to 6), marked tried, its direction from the heading\'s preferences', () => {
      const r = mk();
      const c = mover(r, 10, 10, {}, [15, 10]);
      moveSteps.chooseDirection(c);
      expect(c.heading).toBe(3);
      const dirs: number[] = [];
      for (let i = 0; i < 6; i++) {
        expect(moveSteps.tryNextDirection(c)).toBe('tryDirection');
        dirs.push(c.dir);
        moveSteps.tryDirection(c);
      }
      expect(dirs).toEqual([2, 4, 1, 5, 8, 6]);
      expect(Array.from({ length: 8 }, (_, i) => r.st.peek(NA + 610 + i))).toEqual([12, 12, 12, 12, 12, 12, 12, 7]);
      expect(moveSteps.tryNextDirection(c)).toBe('tryKeptDirection');
      expect([c.workA, c.workD]).toEqual([12, 7]);
    });

    it('reads the preferences from NA+546 on, by the heading', () => {
      const r = mk();
      const c = mover(r, 10, 10, {}, [10, 5]);
      moveSteps.chooseDirection(c);
      r.st.poke(NA + 546 + 1, 6);
      moveSteps.tryNextDirection(c);
      expect([c.heading, c.dir, c.workC]).toEqual([1, 6, 1]);
    });

    it('an index already marked is passed over; the lowest value wins, not the first', () => {
      const r = mk();
      const c = mover(r, 10, 10, {}, [15, 10]);
      moveSteps.chooseDirection(c);
      r.st.poke(NA + 611, 12);
      r.st.poke(NA + 613, 0);
      moveSteps.tryNextDirection(c);
      expect([c.workC, c.dir]).toEqual([3, 1]);
    });

    it('tries above 4 go to tryKeptDirection', () => {
      const r = mk();
      const c = mover(r, 10, 10, {}, [15, 10]);
      moveSteps.chooseDirection(c);
      c.tries = 3;
      expect(moveSteps.tryNextDirection(c)).toBe('tryDirection');
      c.tries = 4;
      expect(moveSteps.tryNextDirection(c)).toBe('tryKeptDirection');
      expect(c.tries).toBe(5);
      c.tries = 10;
      expect(moveSteps.tryNextDirection(c)).toBe('tryKeptDirection');
    });
  });

  describe('step 8, tryKeptDirection', () => {
    it('a kept direction tried last once, with tries 10', () => {
      const r = mk();
      const c = mover(r, 10, 10);
      Object.assign(c, { kept: 4, tries: 5, arrived: 0 });
      expect(moveSteps.tryKeptDirection(c)).toBe('stepInDirection');
      expect([c.dir, c.tries]).toEqual([4, 10]);
      expect(moveSteps.tryKeptDirection(c)).toBe('goForWaypoint');
      Object.assign(c, { tries: 6 });
      expect(moveSteps.tryKeptDirection(c)).toBe('goForWaypoint');
    });

    it('a kept direction of 1 (N) counts as kept', () => {
      const r = mk();
      const c = mover(r, 10, 10);
      Object.assign(c, { kept: 1, tries: 0, arrived: 1 });
      expect(moveSteps.tryKeptDirection(c)).toBe('stepInDirection');
      expect(c.dir).toBe(1);
    });

    it('otherwise the waypoint (not yet taken) or the end', () => {
      const r = mk();
      const c = mover(r, 10, 10);
      Object.assign(c, { kept: 0, tries: 0, arrived: 0 });
      expect(moveSteps.tryKeptDirection(c)).toBe('goForWaypoint');
      c.arrived = 1;
      expect(moveSteps.tryKeptDirection(c)).toBe('endOfMove');
    });
  });
});

describe('Part 12: one step (stepInDirection)', () => {
  /** Unit 10 at (10, 10), stepping in direction dir, after `prepare`. */
  const step = (dir: number, f: MoveUnitFields = {}, prepare: (r: ReturnType<typeof mk>, c: C) => void = () => {}, screen = false) => {
    const r = mk({ screen });
    const c = mover(r, 10, 10, f, [15, 10]);
    c.dir = dir;
    prepare(r, c);
    const calls = screen ? recordScreen(r.ctx.screen!) : [];
    const place = moveSteps.stepInDirection(c);
    return { place, c, st: r.st, calls };
  };

  it('steps 1–3: the terrain stepped from, the neighbour, zocNext = zocHere', () => {
    const { c } = step(3, {}, (r, c2) => {
      setTile(r.st, 10, 10, 40);
      setTerrain(r.st, 40, 4);
      c2.zocHere = 1;
    });
    expect(c.fromTerrain).toBe(4);
  });

  it('step 4: off the map, qx, qy back to the unit\'s square, to stepBlocked', () => {
    const r = mk();
    const c = mover(r, 0, 10, {}, [5, 10]);
    c.dir = 7;
    expect(moveSteps.stepInDirection(c)).toBe('stepBlocked');
    expect([c.qx, c.qy, c.zocNext]).toEqual([0, 10, 0]);
  });

  it("step 4: off the map, stepBlocked's zone of control is the unit's own square's", () => {
    const r = mk();
    const c = mover(r, 10, 0, {}, [10, 20]);
    placeOn(r.st, 1, 0, 100, 11, 1);
    Object.assign(c, { dir: 1, lastDir: 3, retried: 0, retries: 0 });
    expect(moveSteps.stepInDirection(c)).toBe('stepBlocked');
    expect(moveSteps.stepBlocked(c)).toBe('tryNextDirection');
    expect(c.workA).toBe(1);
  });

  it('step 5: the reverse of the last step is refused', () => {
    expect(step(7, {}, (_r, c) => {
      c.lastDir = 3;
    }).place).toBe('stepBlocked');
    expect(step(8, {}, (_r, c) => {
      c.lastDir = 4;
    }).place).toBe('stepBlocked');
    expect(step(1, {}, (_r, c) => {
      c.lastDir = 6;
    }).place).toBe('afterStep');
    expect(step(3, {}, (_r, c) => {
      c.lastDir = 2;
    }).place).toBe('afterStep');
  });

  it('step 6: a square holding the enemy is refused; workD 0, cantStop 0', () => {
    const { place, c } = step(3, {}, (r, c2) => {
      placeOn(r.st, 1, 0, 100, 11, 10);
      Object.assign(c2, { workD: 5, cantStop: 1 });
    });
    expect([place, c.workD, c.cantStop, c.n]).toEqual(['stepBlocked', 0, 0, 1]);
  });

  it('step 7: a limit broken makes the square one the unit may not stop on', () => {
    const { place, c } = step(3, {}, (r) => {
      placeOn(r.st, 0, 1, 11, 11, 10, { utype: 0 });
      placeOn(r.st, 0, 2, 12, 11, 10, { utype: 0 });
    });
    expect([place, c.over, c.cantStop, c.stuck, c.x]).toEqual(['afterStep', 1, 1, 1, 11]);
    const two = step(3, { utype: 3 }, (r) => {
      for (let s = 1; s < 4; s++) placeOn(r.st, 0, s, 10 + s, 11, 10, { utype: 0 });
      placeOn(r.st, 0, 4, 14, 11, 10, { utype: 3 });
      placeOn(r.st, 0, 5, 15, 11, 10, { utype: 3 });
    });
    expect([two.c.over, two.c.cantStop]).toEqual([2, 0]);
  });

  it('step 7: nine units, no limit broken: the unit may stop there', () => {
    const { place, c } = step(3, {}, (r) => {
      for (let s = 1; s < 10; s++) placeOn(r.st, 0, s, 10 + s, 11, 10, { utype: 2 });
    });
    expect([place, c.n, c.over, c.cantStop]).toEqual(['afterStep', 9, 0, 0]);
  });

  it('step 8: a second square in a row where it may not stop: the direction kept, to tryNextDirection', () => {
    const prep = (kept: number) => (r: ReturnType<typeof mk>, c: C) => {
      placeOn(r.st, 0, 1, 11, 11, 10, { utype: 0 });
      placeOn(r.st, 0, 2, 12, 11, 10, { utype: 0 });
      Object.assign(c, { stuck: 1, kept });
    };
    const k = step(3, {}, prep(0));
    expect([k.place, k.c.kept]).toEqual(['tryNextDirection', 3]);
    const k2 = step(3, {}, prep(6));
    expect([k2.place, k2.c.kept]).toEqual(['afterStep', 6]);
    const k3 = step(3, {}, (r, c) => {
      Object.assign(c, { stuck: 1, kept: 0 });
    });
    expect([k3.place, k3.c.kept]).toEqual(['afterStep', 0]);
  });

  it('step 9: a fleet refuses the Maelstrom and land', () => {
    const at = (terrain: number, tile = 40) => step(3, { utype: 2 }, (r) => {
      setTile(r.st, 11, 10, tile);
      setTerrain(r.st, tile, terrain);
      vi.spyOn(r.c, 'findEnemyFleetBeside').mockImplementation(() => {
        r.c.workD = 0;
      });
    }).place;
    expect([at(12), at(1), at(11), at(10), at(7), at(9), at(1, 20)]).toEqual(['stepBlocked', 'stepBlocked', 'afterStep', 'afterStep', 'afterStep', 'afterStep', 'afterStep']);
    // The Maelstrom is refused even on a tile that counts as water.
    expect(at(12, 20)).toBe('stepBlocked');
  });

  it('step 10: foot units and leaders refuse coast and sea, rivers with no fleet, marsh and desert', () => {
    const at = (terrain: number, f: MoveUnitFields = {}, fleet = false) => step(3, f, (r) => {
      setTile(r.st, 11, 10, 40);
      setTerrain(r.st, 40, terrain);
      if (fleet) placeOn(r.st, 0, 1, 11, 11, 10, { utype: 2 });
    });
    expect([at(10), at(11), at(12), at(9), at(13)].map((s) => s.place)).toEqual(['stepBlocked', 'stepBlocked', 'stepBlocked', 'afterStep', 'afterStep']);
    expect([at(7).place, at(7, {}, true).place, at(19).place, at(20).place, at(18).place]).toEqual(['stepBlocked', 'afterStep', 'stepBlocked', 'stepBlocked', 'afterStep']);
    expect([at(10, { utype: 7 }).place, at(10, { utype: 3 }).place, at(19, { utype: 3 }).place]).toEqual(['stepBlocked', 'afterStep', 'afterStep']);
    expect([at(10, { utype: 3 }).c.workE, at(9, { utype: 3 }).c.workE, at(13, { utype: 3 }).c.workE]).toEqual([1, 0, 0]);
    expect([at(10, { utype: 1 }).place, at(11, { utype: 8 }).place]).toEqual(['stepBlocked', 'stepBlocked']);
    const fleet = step(3, { utype: 2 }, (r) => {
      setTile(r.st, 11, 10, 40);
      setTerrain(r.st, 40, 10);
      vi.spyOn(r.c, 'findEnemyFleetBeside').mockImplementation(() => {
        r.c.workD = 0;
      });
    });
    expect([fleet.place, fleet.c.workE]).toEqual(['afterStep', 0]);
  });

  it('step 11: no country (27) is never looked up as a nation', () => {
    const { place } = step(3, {}, (r) => {
      nationStatus(r.st, 27, 2);
      nationStatus(r.st, 26, 2);
      nationStatus(r.st, 28, 2);
    });
    expect(place).toBe('afterStep');
  });

  it('step 11: the Clerist Tower (country 25) refused while the byte U6 + 200 is 2 or more', () => {
    const at = (u6: number) => step(3, {}, (r) => {
      setColumn(r.st, 11, [[25, 48]]);
      r.st.poke(U(6) + 200, u6);
    }).place;
    expect([at(2), at(7), at(1), at(0)]).toEqual(['stepBlocked', 'stepBlocked', 'afterStep', 'afterStep']);
  });

  it('step 11: a neutral country (status 2) goes to inNeutralCountry, unless a fleet onto a coast; nation back to the unit\'s', () => {
    const at = (status: number, f: MoveUnitFields = {}, terrain = 0) => step(3, { nation: 4, ...f }, (r) => {
      setColumn(r.st, 11, [[8, 48]]);
      nationStatus(r.st, 8, status);
      setTile(r.st, 11, 10, 40);
      setTerrain(r.st, 40, terrain);
      vi.spyOn(r.c, 'findEnemyFleetBeside').mockImplementation(() => {
        r.c.workD = 0;
      });
    });
    const n = at(2);
    expect([n.place, n.c.country, n.c.status, n.c.nation]).toEqual(['inNeutralCountry', 8, 2, 4]);
    expect([at(1).place, at(0).place, at(3).place]).toEqual(['afterStep', 'afterStep', 'afterStep']);
    expect([at(2, { utype: 2 }, 10).place, at(2, { utype: 2 }, 11).place, at(2, { utype: 3 }, 10).place]).toEqual(['afterStep', 'inNeutralCountry', 'inNeutralCountry']);
  });

  it('step 12: zocNext; a wizard or flier onto coast or sea may not stop there', () => {
    const at = (f: MoveUnitFields, terrain: number, enemy = false) => step(3, f, (r) => {
      setTile(r.st, 11, 10, 40);
      setTerrain(r.st, 40, terrain);
      if (enemy) placeOn(r.st, 1, 0, 100, 12, 11);
    }).c;
    expect(at({}, 0, true).zocNext).toBe(1);
    expect(at({}, 0).zocNext).toBe(0);
    expect([at({ utype: 9 }, 11).cantStop, at({ utype: 4 }, 10).cantStop, at({ utype: 9 }, 9).cantStop, at({ utype: 7 }, 9).cantStop]).toEqual([1, 1, 0, 0]);
  });

  it('step 12: mountains refused to foot units and leaders of nations other than the mountain nations', () => {
    const at = (f: MoveUnitFields) => step(3, f, (r) => {
      setTile(r.st, 11, 10, 40);
      setTerrain(r.st, 40, 3);
    }).place;
    expect([at({ nation: 1 }), at({ nation: 5 }), at({ nation: 24 }), at({ nation: 1, utype: 7 }), at({ nation: 1, utype: 3 })])
      .toEqual(['stepBlocked', 'afterStep', 'afterStep', 'stepBlocked', 'afterStep']);
  });

  it('step 13: the tunnels', () => {
    const at = (f: number, t: number) => step(3, {}, (r) => {
      setTile(r.st, 10, 10, 40);
      setTerrain(r.st, 40, f);
      setTile(r.st, 11, 10, 41);
      setTerrain(r.st, 41, t);
    }).place;
    expect([at(15, 5), at(15, 6), at(15, 0), at(15, 15)]).toEqual(['afterStep', 'afterStep', 'stepBlocked', 'stepBlocked']);
    expect([at(5, 15), at(5, 6), at(5, 0), at(5, 5)]).toEqual(['afterStep', 'afterStep', 'stepBlocked', 'stepBlocked']);
    expect([at(0, 15), at(6, 15), at(0, 5), at(6, 5), at(6, 6), at(0, 6)]).toEqual(['stepBlocked', 'afterStep', 'stepBlocked', 'afterStep', 'afterStep', 'afterStep']);
  });

  it('step 14: a fleet with an enemy fleet on patrol next to it: patrol 2, to endOfMove', () => {
    searchGives([{ slot: 0, distance: 1 }]);
    const { place, c, st } = step(3, { utype: 2, nation: 9, carrying: 1 }, (r) => {
      setTile(r.st, 11, 10, 40);
      setTerrain(r.st, 40, 11);
      placeOn(r.st, 1, 0, 100, 10, 11, { utype: 2, patrol: 1 });
    });
    expect([place, c.patrol, st.peek(U(3) + 10)]).toEqual(['endOfMove', 2, 128 + 64 + 9]);
    expect(st.peek(UD)).toBe(10);
  });

  it('step 14: no such fleet, the step goes on', () => {
    searchGives([]);
    const { place } = step(3, { utype: 2 }, (r) => {
      setTile(r.st, 11, 10, 40);
      setTerrain(r.st, 40, 11);
    });
    expect(place).toBe('afterStep');
  });

  describe('step 15: the cost', () => {
    const cost = (f: MoveUnitFields, terrain = 0, zoc = [0, 0]) => {
      const before = f.op ?? 10;
      const r = step(3, f, (s, c) => {
        setTile(s.st, 11, 10, 40);
        setTerrain(s.st, 40, terrain);
        c.zocHere = zoc[0]!;
        if (zoc[1]) placeOn(s.st, 1, 0, 100, 12, 11);
      });
      return { cost: r.c.cost, spent: before - r.c.op, place: r.place };
    };

    it('1; 2 in forest for foot units and leaders but of the forest nations', () => {
      expect([cost({}).cost, cost({}, 2).cost, cost({ nation: 2 }, 2).cost, cost({ nation: 18 }, 2).cost, cost({ nation: 16 }, 2).cost]).toEqual([1, 2, 1, 1, 1]);
      expect([cost({ nation: 4 }, 2).cost, cost({ utype: 7, nation: 1 }, 2).cost, cost({ utype: 3 }, 2).cost]).toEqual([1, 2, 1]);
    });

    it('3 more from one zone of control to another', () => {
      expect([cost({}, 0, [1, 1]).cost, cost({}, 0, [1, 0]).cost, cost({}, 0, [0, 1]).cost]).toEqual([4, 1, 1]);
    });

    it('1 more for a loaded pegasus or griffon', () => {
      expect([cost({ utype: 3, carrying: 1 }).cost, cost({ utype: 4, carrying: 1 }).cost, cost({ utype: 5, carrying: 1 }).cost, cost({ utype: 3 }).cost])
        .toEqual([2, 2, 1, 1]);
    });

    it('dearer than the OP left: cost = op, and with the moved bit to costsTooMuch', () => {
      const r = cost({ op: 1, moved: 1 }, 2);
      expect([r.cost, r.spent, r.place]).toEqual([1, 0, 'costsTooMuch']);
      const r0 = cost({ op: 1, moved: 0 }, 2);
      expect([r0.cost, r0.spent, r0.place]).toEqual([1, 1, 'afterStep']);
      const eq = cost({ op: 2, moved: 1 }, 2);
      expect([eq.cost, eq.spent, eq.place]).toEqual([2, 2, 'afterStep']);
    });
  });

  describe('step 16: the move', () => {
    it('op less the cost, U2 64 + op, the unit moved, U4\'s top bits cleared, the values', () => {
      const { place, c, st } = step(4, { op: 7, race: 0xe5 }, (r, c2) => {
        Object.assign(c2, { retried: 1, steps: 2, four: 1, cantStop: 0 });
      });
      expect(place).toBe('afterStep');
      expect([c.moved, c.op, st.peek(U(2) + 10), st.peek(U(4) + 10)]).toEqual([1, 6, 70, 5]);
      expect([c.x, c.y, c.qx, c.qy, c.stuck, c.lastDir, c.retried, c.backX, c.backY, c.steps, c.four]).toEqual([11, 11, 10, 10, 0, 4, 0, 11, 11, 3, 2]);
      expect([st.peek(UD), st.peek(UD + 1)]).toEqual([11, 11]);
      expect(c.race).toBe(5);
    });

    it('the moved bit set by the step', () => {
      const { c, st } = step(3, { op: 7, moved: 0 });
      expect([c.moved, st.peek(U(2) + 10)]).toEqual([1, 70]);
    });

    it('a wizard\'s steps cost nothing', () => {
      const { c, st } = step(3, { op: 7, utype: 9 });
      expect([c.op, st.peek(U(2) + 10)]).toEqual([7, 71]);
    });

    it('onto a square where it may not stop: stuck 1, the back square kept', () => {
      const { c } = step(3, {}, (r) => {
        placeOn(r.st, 0, 1, 11, 11, 10, { utype: 0 });
        placeOn(r.st, 0, 2, 12, 11, 10, { utype: 0 });
      });
      expect([c.stuck, c.backX, c.backY, c.x]).toEqual([1, 10, 10, 11]);
    });

    it('with a screen: the six pokes, movedUnit of the old square, the pause', () => {
      const { calls } = step(2, { op: 7 }, () => {}, true);
      expect(calls).toEqual([
        ['poke', 8, 10], ['poke', 9, 10], ['poke', 235, 0], ['poke', 804, 1], ['poke', 800, 0], ['poke', 799, 1], ['movedUnit', 10, 10],
        ['work', 380000],
      ]);
    });

    it('every fourth step, the progress check: less than 2 squares since, the move ends', () => {
      const r = step(3, {}, (_s, c) => {
        Object.assign(c, { four: 3, fourX: 10, fourY: 10, steps: 3 });
      });
      expect([r.place, r.c.four, r.c.fourX, r.c.fourY, r.c.dist]).toEqual(['endOfMove', 0, 11, 10, 1]);
      const r2 = step(4, {}, (_s, c) => {
        Object.assign(c, { four: 3, fourX: 9, fourY: 10, steps: 3 });
      });
      expect([r2.place, r2.c.dist, r2.c.fourX, r2.c.fourY]).toEqual(['afterStep', 2, 11, 11]);
      const r3 = step(3, {}, (_s, c) => {
        Object.assign(c, { four: 2, fourX: 11, fourY: 10, steps: 3 });
      });
      expect([r3.place, r3.c.four, r3.c.fourX]).toEqual(['afterStep', 3, 11]);
    });

    it('and the 64th step ends it', () => {
      const r = step(3, {}, (_s, c) => {
        Object.assign(c, { four: 3, fourX: 0, fourY: 10, steps: 63 });
      });
      expect([r.place, r.c.steps]).toEqual(['endOfMove', 64]);
      const r2 = step(3, {}, (_s, c) => {
        Object.assign(c, { four: 3, fourX: 0, fourY: 10, steps: 62 });
      });
      expect(r2.place).toBe('afterStep');
    });

    it('for Whitestone, side 1\'s slot moves, and movedUnit is given its old square', () => {
      const r = mk({ screen: true });
      placeOn(r.st, 1, 3, 10, 10, 12, { op: 5, moved: 1 }, [15, 12]);
      placeOn(r.st, 1, 2, 12, 40, 41);
      placeOn(r.st, 1, 4, 14, 42, 43);
      placeOn(r.st, 0, 3, 13, 44, 45);
      const c = r.c;
      Object.assign(c, { side: 1, unit: 10, mover: 10, slot: 3 });
      c.readUnit();
      Object.assign(c, { tx: 15, ty: 12, lastDir: 20, dir: 3 });
      const calls = recordScreen(r.ctx.screen!);
      expect(moveSteps.stepInDirection(c)).toBe('afterStep');
      expect([r.st.peek(UD + 4 * 183), c.x, c.y]).toEqual([11, 11, 12]);
      expect(calls[4]).toEqual(['poke', 800, 1]);
      expect(calls[6]).toEqual(['movedUnit', 10, 12]);
    });
  });
});

describe('Part 13: the end of a unit\'s move', () => {
  it('endOfMove: not stuck, the square redrawn (endWithRedraw)', () => {
    const r = mk({ screen: true });
    const c = mover(r, 10, 10);
    c.stuck = 0;
    expect(moveSteps.endOfMove(c)).toBe('endWithRedraw');
    const calls = recordScreen(r.ctx.screen!);
    expect(moveSteps.endWithRedraw(c)).toBe('done');
    expect(calls).toEqual([['poke', 8, 10], ['poke', 9, 10], ['call', 3531]]);
    c.stuck = 2;
    expect(moveSteps.endOfMove(c)).toBe('endWithRedraw');
    c.stuck = 1;
    expect(moveSteps.endOfMove(c)).toBe('goBackToStop');
  });

  it('goBackToStop: back to the last square where it could stop, an OP back for each square of the distance', () => {
    const r = mk({ screen: true });
    const c = mover(r, 13, 10, { op: 2, moved: 1 });
    Object.assign(c, { stuck: 1, backX: 10, backY: 10 });
    const calls = recordScreen(r.ctx.screen!);
    expect(moveSteps.goBackToStop(c)).toBe('done');
    expect([c.op, c.x, c.y, r.st.peek(U(2) + 10), r.st.peek(UD), r.st.peek(UD + 1)]).toEqual([5, 10, 10, 69, 10, 10]);
    expect(calls).toEqual([
      ['poke', 8, 13], ['poke', 9, 10], ['poke', 251, 0], ['poke', 235, 0], ['changedSquare', 13, 10],
      ['poke', 8, 10], ['poke', 9, 10], ['poke', 251, 0], ['poke', 235, 0], ['changedSquare'],
    ]);
  });

  it('goBackToStop: the back square in both column and row', () => {
    const r = mk();
    const c = mover(r, 13, 12, { op: 2, moved: 1 });
    Object.assign(c, { stuck: 1, backX: 10, backY: 10 });
    moveSteps.goBackToStop(c);
    expect([c.op, c.x, c.y, r.st.peek(UD), r.st.peek(UD + 1)]).toEqual([5, 10, 10, 10, 10]);
  });

  it('goBackToStop: at most 60 OP, and the moved bit as it is', () => {
    const r = mk();
    const c = mover(r, 13, 10, { op: 58, moved: 0 });
    Object.assign(c, { stuck: 1, backX: 10, backY: 10 });
    moveSteps.goBackToStop(c);
    expect([c.op, r.st.peek(U(2) + 10)]).toEqual([60, 60]);
    const r2 = mk();
    const c2 = mover(r2, 13, 10, { op: 57, moved: 1 });
    Object.assign(c2, { stuck: 1, backX: 10, backY: 10 });
    moveSteps.goBackToStop(c2);
    expect([c2.op, r2.st.peek(U(2) + 10)]).toEqual([60, 124]);
  });
});

describe('whole moves', () => {
  it('a foot unit walks east to its target, then takes its waypoint, which is the target', () => {
    const r = mk();
    placeOn(r.st, 0, 0, 10, 10, 10, { op: 10, moved: 1, u8: 15, u9: 10 }, [15, 10]);
    r.st.poke(U(2) + 10, 64 + 10);
    const log = recordDraws(r.ctx);
    r.c.unit = 10;
    moveSteps.moveUnit(r.c);
    expect([r.st.peek(UD), r.st.peek(UD + 1), r.st.peek(U(2) + 10)]).toEqual([15, 10, 64 + 5]);
    expect(log.filter((e) => e[0] === 'rnd').length).toBe(5);
    expect(r.c.arrived).toBe(1);
  });

  it('a foot unit next to the enemy with 1 OP, 5 from its target, stops (10 × RND not above 5)', () => {
    const r = mk();
    placeOn(r.st, 0, 0, 10, 10, 10, { op: 1, moved: 1, u8: 15, u9: 10 }, [15, 10]);
    placeOn(r.st, 1, 0, 100, 11, 10);
    r.st.poke(U(2) + 10, 64 + 1);
    drawsGive(r.ctx, 0);
    r.c.unit = 10;
    moveSteps.moveUnit(r.c);
    expect([r.st.peek(UD), r.st.peek(UD + 1)]).toEqual([10, 10]);
  });

  it('from a square where it may not stop, the move ends back where it could', () => {
    const r = mk();
    placeOn(r.st, 0, 0, 10, 10, 10, { op: 1, moved: 1, u8: 15, u9: 10 }, [15, 10]);
    placeOn(r.st, 0, 1, 11, 11, 10, { utype: 0 });
    placeOn(r.st, 0, 2, 12, 11, 10, { utype: 0 });
    r.st.poke(U(2) + 10, 64 + 1);
    drawsGive(r.ctx, 0.9);
    r.c.unit = 10;
    moveSteps.moveUnit(r.c);
    // One step onto the full square (its OP 0), then Part 13 takes it back with 1 OP.
    expect([r.st.peek(UD), r.st.peek(UD + 1), r.st.peek(U(2) + 10)]).toEqual([10, 10, 64 + 1]);
  });

  it("for Whitestone: the Highlord's unit in the slot number, Whitestone's slot moved; past turn 30, the key's turn", () => {
    const r = mk();
    r.st.poke(TU, 150);
    putMover(r.st, 33, { op: 3, moved: 1, u8: 20, u9: 20 });
    r.st.poke(U(7) + 33, 0);
    r.st.poke(SL + 0, 33);
    placeOn(r.st, 1, 0, 120, 20, 17, { op: 9 }, [20, 20]);
    r.st.poke(TGX + 0, 20);
    r.st.poke(TGY + 0, 20);
    const log = recordDraws(r.ctx);
    Object.assign(r.c, { side: 1, unit: 33 });
    moveSteps.moveUnit(r.c);
    expect([r.st.peek(UD + 4 * 180), r.st.peek(UD + 4 * 180 + 1)]).toEqual([20, 20]);
    expect(r.st.peek(U(2) + 33)).toBe(64);
    expect(log[0]).toEqual(['key', 'highlord', 150, 33]);
  });
});
