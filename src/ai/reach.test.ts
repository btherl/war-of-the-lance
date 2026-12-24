// The AI's movement rules (reach.ts) against module D's own, D driven by its keys (the unit
// selected, MOVE, the direction keys: test-support/movement-keys.ts): for units of both sides in
// a real turn-8 position, every step the pure rule allows must be one D allows, at the same cost,
// and the other way round. Both the AI's stepRule and D's step ask src/rules/movement/steps.ts,
// so for legality this checks D's own additions (patrol, the Maelstrom, the payment, the stop
// check) more than the rule; the rule itself is checked against the original by
// src/rewrite/movement-steps.original.test.ts and, bit-exact, by recorded games.

import { describe, expect, it } from 'vitest';
import { quickRun } from '../test-support/slow';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame, originalGame } from '../test-support/original-game';
import { originalFile } from '../test-support/lockstep';
import { prng } from '../test-support/combat-fuzz';
import { SL, StateBlock, TU, UD, unitArray } from '../engine/state/block';
import { dMove } from '../test-support/movement-keys';
import { readUnit, type Side, UnitType } from '../engine/state/units';
import { MoveIndex, moverOf, reach, stepRule } from './reach';
import { emptyBoard, HIGHLORD, NERAKA } from './test-board';
import { loadMapTables, unitsInSquare, zoneOfControl } from '../engine/foundations';
import type { MapTablesApi as MapTables } from '../engine/api';

const have = !!loadOriginalDisks() && haveOriginalGame('whitestoneMoving');

describe.skipIf(quickRun || !have)('stepRule matches module D', () => {
  for (const save of ['whitestoneMoving', 'highlordObjectives'] as const) it(`on random units and directions (${save})`, () => {
    const g = originalGame(save);
    const base = g.state();
    const tables = loadMapTables(g.ram().slice(0x0b00, 0x0d80), originalFile('DRAW.F'));
    const r = prng(42);
    let compared = 0;
    // Every unit on the map (fleets aside).
    const onMap: { side: Side; slot: number; unit: number; x: number; y: number }[] = [];
    for (const side of [0, 1] as Side[]) for (let slot = 0; slot < 180; slot++) {
      const unit = base.peek(SL + slot + side * 180);
      const p = UD + (slot + side * 180) * 4;
      if (unit !== 255 && base.peek(p) <= 69) onMap.push({ side, slot, unit, x: base.peek(p), y: base.peek(p + 1) });
    }
    const seen = { legal: 0, illegal: 0, zoc: 0, cantStop: 0, unselectable: 0 };
    for (let trial = 0; trial < 3000; trial++) {
      const { side, slot, unit, x, y } = onMap[r(onMap.length)]!;
      const u = readUnit(base, unit);
      if (u.type === UnitType.Fleet) continue; // (fleet patrol stops are not modelled)
      const op = 1 + r(12);
      const dir = 1 + r(8);
      const s = base.clone();
      // OP set, not moved yet (U2: on-patrol bit 7, moved bit 6, OP bits 0–5).
      s.poke(unitArray(2) + unit, (s.peek(unitArray(2) + unit) & 0x80) | op);
      const engine = dMove(s, tables, side, slot, x, y, [dir]);
      if (!engine) { seen.unselectable++; continue; }
      const ours = stepRule(base, tables, moverOf(base, unit), x, y, dir, op, false);
      const label = `trial ${trial}: side ${side} slot ${slot} type ${u.type} nation ${u.nation} at ${x},${y} dir ${dir} op ${op}`;
      if (ours.legal) { seen.legal++; if (ours.cost >= 4) seen.zoc++; if (ours.cantStop) seen.cantStop++; } else seen.illegal++;
      if (engine.moved) {
        expect(ours, label).toMatchObject({ legal: true, x: engine.x, y: engine.y });
        if (u.type !== UnitType.Wizard) expect(ours.legal && ours.cost, label).toBe(op - readUnit(engine.after, unit).op);
      } else {
        expect(ours.legal, label).toBe(false);
      }
      compared++;
    }
    console.log('stepRule cases', JSON.stringify(seen));
    expect(seen.unselectable, 'units D could not select').toBeLessThan(150);
    expect(compared).toBeGreaterThan(2500);
    expect(Math.min(seen.legal, seen.illegal)).toBeGreaterThan(20);
    if (save === 'highlordObjectives') expect(seen.zoc).toBeGreaterThan(5);
  }, 300_000);
});

/**
 * Every square module D lets the unit end its move on, by trying every path as one move by D's
 * keys: each square reached keeps the path that got there with the most OP left, and the next
 * steps go on from it (the whole path pressed again, then one more direction).
 */
function engineEndSquares(base: StateBlock, tables: MapTables, side: Side, slot: number, unit: number, op: number): Set<string> {
  const ends = new Set<string>();
  const best = new Map<string, number>(); // square → most OP left seen there
  const start = base.clone();
  start.poke(unitArray(2) + unit, (start.peek(unitArray(2) + unit) & 0x80) | op);
  const p = UD + (slot + side * 180) * 4;
  const x = start.peek(p), y = start.peek(p + 1);
  ends.add(`${x},${y}`);
  const queue: number[][] = [[]];
  while (queue.length) {
    const path = queue.pop()!;
    for (let d = 1; d <= 8; d++) {
      const m = dMove(start, tables, side, slot, x, y, [...path, d]);
      if (!m?.moved) continue;
      const left = readUnit(m.after, unit).op;
      const key = `${m.x},${m.y}`;
      if (m.canStop) ends.add(key);
      // Go on only from the best path seen to a square (more OP left goes further).
      if ((best.get(key) ?? -1) >= left) continue;
      best.set(key, left);
      if (left > 0) queue.push([...path, d]);
    }
  }
  return ends;
}

describe.skipIf(quickRun || !have)('reach matches every path module D allows', () => {
  for (const save of ['whitestoneMoving', 'highlordObjectives'] as const) it(save, () => {
    const g = originalGame(save);
    const base = g.state();
    const tables = loadMapTables(g.ram().slice(0x0b00, 0x0d80), originalFile('DRAW.F'));
    const r = prng(7);
    const onMap: { side: Side; slot: number; unit: number; x: number; y: number }[] = [];
    for (const side of [0, 1] as Side[]) for (let slot = 0; slot < 180; slot++) {
      const unit = base.peek(SL + slot + side * 180);
      const p = UD + (slot + side * 180) * 4;
      if (unit !== 255 && base.peek(p) <= 69 && readUnit(base, unit).type !== UnitType.Fleet) {
        onMap.push({ side, slot, unit, x: base.peek(p), y: base.peek(p + 1) });
      }
    }
    let moving = 0;
    for (let k = 0; k < 25; k++) {
      const { side, slot, unit, x, y } = onMap[r(onMap.length)]!;
      const op = 1 + r(5);
      const want = engineEndSquares(base, tables, side, slot, unit, op);
      const got = reach(base, tables, moverOf(base, unit), x, y, op);
      const ends = new Set<string>();
      for (let yy = 0; yy <= tables.maxY; yy++) for (let xx = 0; xx <= tables.maxX; xx++) if (got.canEnd(xx, yy)) ends.add(`${xx},${yy}`);
      expect([...ends].sort(), `${save}: side ${side} slot ${slot} type ${readUnit(base, unit).type} at ${x},${y} op ${op}`).toEqual([...want].sort());
      if (want.size > 1) moving++;
    }
    expect(moving, 'units D let move').toBeGreaterThan(10);
  }, 600_000);
});

describe.skipIf(quickRun || !have)('reach paths', () => {
  it('the path to a square, step by step, gets there by the rules with the OP reach says it leaves', () => {
    const g = originalGame('highlordObjectives');
    const base = g.state();
    const tables = loadMapTables(g.ram().slice(0x0b00, 0x0d80), originalFile('DRAW.F'));
    const r = prng(11);
    let checked = 0;
    for (let k = 0; k < 40; k++) {
      const side = r(2) as Side, slot = r(180);
      const unit = base.peek(SL + slot + side * 180);
      const p = UD + (slot + side * 180) * 4;
      if (unit === 255 || base.peek(p) > 69 || readUnit(base, unit).type === UnitType.Fleet) continue;
      const x = base.peek(p), y = base.peek(p + 1), op = 2 + r(6);
      const m = moverOf(base, unit);
      const got = reach(base, tables, m, x, y, op);
      for (let ty = 0; ty <= tables.maxY; ty++) for (let tx = 0; tx <= tables.maxX; tx++) {
        if (!got.canEnd(tx, ty) || (tx === x && ty === y)) continue;
        const dirs = got.path(tx, ty)!;
        let cx = x, cy = y, left = op;
        dirs.forEach((d, i) => {
          const st = stepRule(base, tables, m, cx, cy, d, left, i > 0);
          expect(st.legal, `unit ${unit} to ${tx},${ty} step ${i}`).toBe(true);
          if (!st.legal) return;
          cx = st.x; cy = st.y;
          left -= m.type === UnitType.Wizard ? 0 : st.cost;
        });
        expect([cx, cy]).toEqual([tx, ty]);
        expect(left).toBe(got.opLeft(tx, ty));
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(100);
  }, 300_000);
});

describe.skipIf(!have)('the move index', () => {
  for (const save of ['whitestoneMoving', 'highlordObjectives'] as const) it(`lists every square's units and zone of control as DRAW.F does (${save})`, () => {
    const g = originalGame(save);
    const s = g.state();
    const t = loadMapTables(g.ram().slice(0x0b00, 0x0d80), originalFile('DRAW.F'));
    let units = 0, zoc = 0;
    for (const side of [0, 1] as Side[]) {
      const index = new MoveIndex(s, t, side);
      for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) {
        const want = unitsInSquare(s, t, x, y);
        expect(index.units(x, y)).toEqual(want);
        const inZoc = zoneOfControl(s, t, side, x, y).total !== 0;
        expect(index.zoc(x, y), `(${x}, ${y}) for side ${side}`).toBe(inZoc);
        units += want.length;
        if (inZoc) zoc++;
      }
    }
    expect(units).toBeGreaterThan(100);
    expect(zoc).toBeGreaterThan(50);
  });
});

describe.skipIf(!have)('blocked squares', () => {
  it('a square treated as holding enemy units can be neither entered nor passed through', () => {
    const { s, t } = emptyBoard();
    const m = { side: HIGHLORD, unit: 255, type: UnitType.Infantry, nation: NERAKA, carrying: false };
    // Neraka's west, by Throtyl's ridge: (37, 17) is on the way out.
    const free = reach(s, t, m, 38, 19, 6);
    expect(free.canEnd(37, 17)).toBe(true);
    const blocked = reach(s, t, m, 38, 19, 6, undefined, (x, y) => x === 37 && y === 17);
    expect(blocked.opLeft(37, 17)).toBe(-1);
  });
});

describe.skipIf(!have)('fleets and the Maelstrom', () => {
  it('a fleet entering the Maelstrom stops there; one in it cannot move at all (movement.md, the MOVE menu: no direction asked)', async () => {
    const { s, t } = emptyBoard();
    const { put, WHITESTONE } = await import('./test-board');
    const { Terrain, terrainAt } = await import('../engine/state/map');
    const at = (x: number, y: number) => (x < 0 || y < 0 || x > t.maxX || y > t.maxY ? -1 : terrainAt(s, x, y));
    s.poke(TU + 607 + 10, 50); // (the Maelstrom, a country too, Whitestone's ally: open to its fleets)
    const around = (x: number, y: number) => [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]].map(([dx, dy]) => at(x + dx!, y + dy!));
    // A sea square beside the Maelstrom, and a Maelstrom square deep inside it (two squares from its edge).
    let sea: [number, number] | undefined, deep: [number, number] | undefined;
    for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) {
      if (!sea && at(x, y) === Terrain.Sea && around(x, y).includes(Terrain.Maelstrom)) sea = [x, y];
      let ok = at(x, y) === Terrain.Maelstrom;
      for (let dy = -2; dy <= 2 && ok; dy++) for (let dx = -2; dx <= 2; dx++) if (at(x + dx, y + dy) !== Terrain.Maelstrom) ok = false;
      if (!deep && ok) deep = [x, y];
    }
    const f = put(s, t, WHITESTONE, 40, sea![0], sea![1], UnitType.Fleet, 10, { troops: 20, op: 40 });
    const r = reach(s, t, moverOf(s, f), sea![0], sea![1], 40);
    const edge = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]].map(([dx, dy]) => [sea![0] + dx!, sea![1] + dy!] as [number, number])
      .find(([x, y]) => at(x, y) === Terrain.Maelstrom)!;
    expect(r.canEnd(edge[0], edge[1])).toBe(true);
    // Squares deep in the Maelstrom are reached only through it: out of reach.
    expect(r.opLeft(deep![0], deep![1])).toBe(-1);
    const inside = put(s, t, WHITESTONE, 41, deep![0], deep![1], UnitType.Fleet, 10, { troops: 20, op: 40 });
    const ri = reach(s, t, moverOf(s, inside), deep![0], deep![1], 40);
    for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) if (x !== deep![0] || y !== deep![1]) expect(ri.canEnd(x, y)).toBe(false);
  });
});

describe.skipIf(!have)('wizards', () => {
  it("a wizard's path takes the fewest legal steps (its moves cost nothing, so every way leaves the same OP)", () => {
    const { s, t } = emptyBoard();
    const m = { side: 1 as Side, unit: 255, type: UnitType.Wizard, nation: 19, carrying: false };
    const r = reach(s, t, m, 27, 20, 12);
    // The fewest steps to every square, breadth first over the legal steps.
    const w = t.maxX + 1, steps = new Int16Array(w * (t.maxY + 1)).fill(-1);
    steps[20 * w + 27] = 0;
    for (const queue = [[27, 20]], seen = [0]; seen[0]! < queue.length;) {
      const [x, y] = queue[seen[0]!++]!;
      for (let d = 1; d <= 8; d++) {
        const st = stepRule(s, t, m, x!, y!, d, 12, x !== 27 || y !== 20);
        if (!st.legal || steps[st.y * w + st.x]! >= 0) continue;
        steps[st.y * w + st.x] = steps[y! * w + x!]! + 1;
        queue.push([st.x, st.y]); // (through squares it can't stop on too, the sea)
      }
    }
    let ends = 0;
    for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) {
      if (!r.canEnd(x, y)) continue;
      ends++;
      expect([x, y, r.path(x, y)!.length]).toEqual([x, y, steps[y * w + x]]);
    }
    expect(ends).toBeGreaterThan(500);
  });
});
