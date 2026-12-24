// The threat map: what known enemy units could do next turn, by the movement rules.
// Scenarios on the real map (the turn-8 position), with units placed where the test wants.

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame } from '../test-support/original-game';
import { Terrain, terrainAt } from '../engine/state/map';
import { UnitType } from '../engine/state/units';
import { BLODE, emptyBoard, find, HIGHLORD, NERAKA, put, WHITESTONE } from './test-board';
import { lookWith, MoveIndex, moverOf, reach, stepRule } from './reach';
import { nextTurnOp, threatMap } from './threat-map';

const have = !!loadOriginalDisks() && haveOriginalGame('whitestoneMoving');



describe.skipIf(!have)('the threat map', () => {
  it('a unit threatens squares within its reach, and not beyond', () => {
    const { s, t } = emptyBoard();
    // Open grassland north of Throtyl: a Highlord infantry unit at (33, 13).
    const unit = put(s, t, HIGHLORD, 40, 33, 13, UnitType.Infantry, NERAKA);
    const map = threatMap(s, t, [{ unit, x: 33, y: 13, op: 3, strength: 500 }], WHITESTONE);
    // It can end 3 squares away, so it can attack a square 4 away; not one 6 away.
    expect(map.attackers(33 + 1, 13).length).toBe(1);
    const near = find(t, (x, y) => Math.max(Math.abs(x - 33), Math.abs(y - 13)) === 4 && reach(s, t, moverOf(s, unit), 33, 13, 3).canEnd(x + Math.sign(33 - x), y + Math.sign(13 - y)));
    expect(map.attackers(...near).length).toBe(1);
    expect(map.strength(...near)).toBe(500);
    expect(map.attackers(33 + 6, 13).length).toBe(0);
  });

  it("Blode's ogres reach into Neraka's mountains, where Neraka's infantry can't", () => {
    const { s, t } = emptyBoard();
    // An open square in Neraka with mountains next to it.
    const [x, y] = find(t, (px, py) => px >= 37 && px <= 44 && py >= 15 && py <= 23 && terrainAt(s, px, py) !== Terrain.Mountain
      && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => terrainAt(s, px + dx!, py + dy!) === Terrain.Mountain));
    const ogre = put(s, t, HIGHLORD, 40, x, y, UnitType.Infantry, BLODE);
    const ogres = reach(s, t, moverOf(s, ogre), x, y, 4);
    const human = reach(s, t, { ...moverOf(s, ogre), nation: NERAKA }, x, y, 4);
    let mountains = 0, onlyOgres = 0;
    for (let py = 0; py <= t.maxY; py++) for (let px = 0; px <= t.maxX; px++) {
      if (human.canEnd(px, py)) expect(ogres.canEnd(px, py), `${px},${py}`).toBe(true);
      if (ogres.canEnd(px, py) && terrainAt(s, px, py) === Terrain.Mountain) mountains++;
      if (human.canEnd(px, py)) expect(terrainAt(s, px, py)).not.toBe(Terrain.Mountain);
      if (ogres.canEnd(px, py) && !human.canEnd(px, py)) onlyOgres++;
    }
    expect(mountains).toBeGreaterThan(0);
    expect(onlyOgres).toBeGreaterThan(0);
    // So the ogres threaten squares the infantry can't.
    const asOgre = threatMap(s, t, [{ unit: ogre, x, y, op: 4, strength: 300 }], WHITESTONE);
    const asHuman = threatMap(s, t, [{ unit: ogre, x, y, op: 4, strength: 300, nation: NERAKA }], WHITESTONE);
    let more = 0;
    for (let py = 0; py <= t.maxY; py++) for (let px = 0; px <= t.maxX; px++) {
      if (asHuman.attackers(px, py).length) expect(asOgre.attackers(px, py).length).toBe(1);
      if (asOgre.attackers(px, py).length && !asHuman.attackers(px, py).length) more++;
    }
    expect(more).toBeGreaterThan(0);
  });

  it('a dragon can put zone of control on squares far away', () => {
    const { s, t } = emptyBoard();
    const dragon = put(s, t, HIGHLORD, 40, 40, 13, UnitType.Dragon, NERAKA);
    const map = threatMap(s, t, [{ unit: dragon, x: 40, y: 13, op: 16, strength: 800 }], WHITESTONE);
    // Twelve squares west, on the corridor north of Throtyl.
    expect(map.zoc(28, 13)).toBe(true);
    expect(map.attackers(28, 13).length).toBe(1);
    // A slow infantry unit from the same square can't.
    const inf = threatMap(s, t, [{ unit: dragon, x: 40, y: 13, op: 4, strength: 500, type: UnitType.Infantry }], WHITESTONE);
    expect(inf.zoc(28, 13)).toBe(false);
  });

  it('leaders and wizards are left out: only military units count as threats', () => {
    // They can't attack alone, can move anywhere at any time, and are vulnerable on their
    // own, so the AI doesn't plan around them, zone of control included.
    const { s, t } = emptyBoard();
    const wizard = put(s, t, HIGHLORD, 40, 33, 13, UnitType.Wizard, NERAKA);
    const leader = put(s, t, HIGHLORD, 41, 30, 13, UnitType.Leader, NERAKA);
    const map = threatMap(s, t, [
      { unit: wizard, x: 33, y: 13, op: 10, strength: 1 },
      { unit: leader, x: 30, y: 13, op: 10, strength: 1 },
    ], WHITESTONE);
    for (const [x, y] of [[34, 13], [34, 14], [31, 13], [29, 12]] as const) {
      expect(map.attackers(x, y).length, `${x},${y}`).toBe(0);
      expect(map.zoc(x, y), `${x},${y}`).toBe(false);
    }
  });
});

describe('nextTurnOp: the OP a unit gets back at the end of the turn (status.md, step 9)', () => {
  it('is the base, +25% when favoured, then the event, within 3–60', () => {
    expect(nextTurnOp(4, { favoured: false })).toBe(4);
    expect(nextTurnOp(4, { favoured: true })).toBe(5);
    expect(nextTurnOp(16, {})).toBe(20); // favoured unless told otherwise (the careful guess)
    // Events 7 and 8 scale by 12/10 and 8/10 in Applesoft floats, a hair under 1.2 and 0.8,
    // so the original's results come out a point low: 10 OP becomes 11 or 7.
    expect(nextTurnOp(10, { favoured: false, event: 7 })).toBe(11);
    expect(nextTurnOp(10, { favoured: false, event: 8 })).toBe(7);
    expect(nextTurnOp(2, { favoured: false })).toBe(3);
    expect(nextTurnOp(60, { favoured: true })).toBe(60);
  });
});

describe.skipIf(!have)('reach with zones of control the enemy could add', () => {
  it('steps between two such squares cost 3 more, as real zones of control do', () => {
    const { s, t } = emptyBoard();
    const unit = put(s, t, WHITESTONE, 40, 33, 13, UnitType.Infantry, 19);
    const free = reach(s, t, moverOf(s, unit), 33, 13, 6);
    // The squares east of it may be in enemy zone of control by next turn.
    const zoc = (x: number, y: number) => x >= 33 && y >= 12 && y <= 14;
    const slowed = reach(s, t, moverOf(s, unit), 33, 13, 6, zoc);
    expect(free.canEnd(38, 13)).toBe(true);
    expect(slowed.canEnd(38, 13)).toBe(false);
    // Out of it, the way stays open: some square outside the zone is still reachable.
    let outside = 0;
    for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) if (!zoc(x, y) && slowed.canEnd(x, y)) outside++;
    expect(outside).toBeGreaterThan(3);
    // A step from one such square to another costs 3 more (S, from (33, 13) to (33, 14)).
    const plain = stepRule(s, t, moverOf(s, unit), 33, 13, 5, 6, false);
    const zoned = stepRule(s, t, moverOf(s, unit), 33, 13, 5, 6, false, lookWith(new MoveIndex(s, t, WHITESTONE), WHITESTONE, zoc));
    expect(plain.legal && zoned.legal && zoned.cost - plain.cost).toBe(3);
  });
});

describe.skipIf(!have)('reach with large allowances', () => {
  it('works with more than 63 OP (two turns of a fleet or dragon)', () => {
    const { s, t } = emptyBoard();
    const unit = put(s, t, HIGHLORD, 40, 40, 13, UnitType.Dragon, NERAKA);
    const r = reach(s, t, moverOf(s, unit), 40, 13, 120);
    expect(r.opLeft(40, 13)).toBe(120);
    let reachable = 0;
    for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) if (r.canEnd(x, y)) reachable++;
    expect(reachable).toBeGreaterThan(1000); // (most of the land)
  });
});
