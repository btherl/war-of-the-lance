// The knowledge layer: what the computer player may know about enemy units, from what a
// human player sees (docs/whitestone-strategy.md, section 5).

import { describe, expect, it } from 'vitest';
import { quickRun } from '../test-support/slow';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame, originalGame } from '../test-support/original-game';
import { SL, TU, UD } from '../engine/state/block';
import { Game } from '../engine/game';
import { Module } from '../engine/rules/context';
import { UnitType } from '../engine/state/units';
import { BLODE, emptyBoard, HIGHLORD, iconOf, NERAKA, put, WHITESTONE } from './test-board';
import { baseOpByType, knownEnemies, MovementLog, MovementWatcher, observe, reconTroops } from './knowledge';
import { type KnownEnemy, nextTurnOp, threatMap } from './threat-map';
import { compiledData } from '../original/compiled';
import { originalFile } from '../test-support/lockstep';
import { loadMapTables, placeUnit, removeUnit } from '../engine/foundations';

const have = !!loadOriginalDisks() && haveOriginalGame('whitestoneMoving');
const BASE_OP = (type: UnitType) => (type === UnitType.Cavalry ? 8 : type === UnitType.Dragon ? 16 : 4);

describe.skipIf(!have)('what the map shows', () => {
  it('a single unit by its icon, a stack only as several units; not its own units, not hidden ones', () => {
    const { s, t } = emptyBoard();
    put(s, t, HIGHLORD, 40, 30, 13, UnitType.Cavalry, NERAKA);
    put(s, t, HIGHLORD, 41, 33, 13, UnitType.Infantry, NERAKA);
    put(s, t, HIGHLORD, 42, 33, 13, UnitType.Infantry, NERAKA);
    put(s, t, WHITESTONE, 40, 25, 13, UnitType.Infantry, 19);
    put(s, t, HIGHLORD, 43, 36, 13, UnitType.Infantry, NERAKA);
    s.poke(UD + 43 * 4 + 3, s.peek(UD + 43 * 4 + 3) | 0x80); // hidden from the other side
    const seen = observe(s, t, WHITESTONE);
    expect(seen).toEqual([
      { x: 30, y: 13, units: 'one', icon: iconOf(UnitType.Cavalry), type: UnitType.Cavalry },
      { x: 33, y: 13, units: 'stack' },
    ]);
  });

  it('an ogre by its icon', () => {
    const { s, t } = emptyBoard();
    put(s, t, HIGHLORD, 40, 30, 13, UnitType.Infantry, BLODE, { race: 9 });
    expect(observe(s, t, WHITESTONE)[0]).toMatchObject({ units: 'one', type: UnitType.Infantry, race: 9 });
  });
});

describe.skipIf(!have)('recon', () => {
  it("the game's estimate, 70–134% of the troops, rolled once per square per turn", () => {
    const { s, t } = emptyBoard();
    put(s, t, HIGHLORD, 41, 33, 13, UnitType.Infantry, NERAKA, { troops: 150 });
    put(s, t, HIGHLORD, 42, 33, 13, UnitType.Infantry, NERAKA, { troops: 150 });
    const seen = new Set<number>();
    for (let turn = 1; turn <= 30; turn++) {
      const a = reconTroops(s, t, WHITESTONE, 33, 13, turn, 5)!;
      expect(reconTroops(s, t, WHITESTONE, 33, 13, turn, 5)).toBe(a);
      expect(a).toBeGreaterThanOrEqual(Math.floor(301 * 0.7));
      expect(a).toBeLessThanOrEqual(Math.floor(301 * 1.34));
      seen.add(a);
    }
    expect(seen.size).toBeGreaterThan(10);
    expect(reconTroops(s, t, WHITESTONE, 40, 40, 1, 5)).toBeUndefined(); // no enemy there
  });
});

describe('watching movement', () => {
  it('remembers which units went into a square, and out of it', () => {
    const log = new MovementLog();
    log.moved(iconOf(UnitType.Cavalry), [30, 13], [33, 13], 8);
    log.moved(iconOf(UnitType.Dragon), [40, 10], [33, 13], 8);
    expect(log.at(33, 13).map((u) => u.type).sort()).toEqual([UnitType.Cavalry, UnitType.Dragon].sort());
    log.moved(iconOf(UnitType.Cavalry), [33, 13], [34, 14], 9);
    expect(log.at(33, 13).map((u) => u.type)).toEqual([UnitType.Dragon]);
    expect(log.at(34, 14)).toMatchObject([{ type: UnitType.Cavalry, turn: 9 }]);
  });
});

describe.skipIf(!have)('known enemies, for the threat map', () => {
  it('a single unit: its type, its next-turn OP, strength from recon', () => {
    const { s, t } = emptyBoard();
    put(s, t, HIGHLORD, 40, 30, 13, UnitType.Cavalry, NERAKA, { troops: 200 });
    const view = observe(s, t, WHITESTONE);
    const plain = knownEnemies(view, { viewer: WHITESTONE, baseOp: BASE_OP, recon: () => 200 });
    expect(plain).toEqual([{ side: HIGHLORD, x: 30, y: 13, type: UnitType.Cavalry, nation: NERAKA, op: nextTurnOp(8, {}), strength: 600, icon: 6 }]);
    // Careful: the troops may be as many as the estimate allows (it can be 70% of them).
    const careful = knownEnemies(view, { viewer: WHITESTONE, baseOp: BASE_OP, recon: () => 200, careful: true });
    expect(careful[0]!.strength).toBe(Math.round(200 / 0.7) * 3);
  });

  it('an ogre may cross mountains', () => {
    const { s, t } = emptyBoard();
    put(s, t, HIGHLORD, 40, 30, 13, UnitType.Infantry, BLODE, { race: 9 });
    const [e] = knownEnemies(observe(s, t, WHITESTONE), { viewer: WHITESTONE, baseOp: BASE_OP });
    expect(e!.nation).toBe(BLODE); // (a mountain nation)
  });

  it('a stack: infantry by default, or what was seen going in', () => {
    const { s, t } = emptyBoard();
    put(s, t, HIGHLORD, 41, 33, 13, UnitType.Infantry, NERAKA);
    put(s, t, HIGHLORD, 42, 33, 13, UnitType.Dragon, NERAKA);
    const view = observe(s, t, WHITESTONE);
    expect(knownEnemies(view, { viewer: WHITESTONE, baseOp: BASE_OP }).map((e) => e.type)).toEqual([UnitType.Infantry]);
    const log = new MovementLog();
    log.moved(iconOf(UnitType.Dragon), [40, 10], [33, 13], 8);
    const withLog = knownEnemies(view, { viewer: WHITESTONE, baseOp: BASE_OP, log });
    expect(withLog.map((e) => e.type).sort()).toEqual([UnitType.Infantry, UnitType.Dragon].sort());
    expect(withLog.find((e) => e.type === UnitType.Dragon)!.op).toBe(nextTurnOp(16, {}));
  });
});

describe.skipIf(!have)('movement allowances by type', () => {
  it("the most any unit of a type has, from module S's table (the manual's figures)", () => {
    const g = originalGame('whitestoneMoving');
    const baseOp = baseOpByType(g.state(), compiledData(originalFile('S')).slice(27).map(Number));
    expect(baseOp(UnitType.Dragon)).toBe(16);
    expect(baseOp(UnitType.Draconian)).toBe(6);
    expect(baseOp(UnitType.Cavalry)).toBeGreaterThanOrEqual(8);
    expect(baseOp(UnitType.Infantry)).toBeGreaterThanOrEqual(4);
  });
});

describe.skipIf(!have)('what the AI sees, against the truth', () => {
  it('watching movement, or assuming any stack may hide a dragon, misses no real threat; the map alone misses dragons', () => {
    const g = originalGame('whitestoneMoving');
    const s = g.state();
    const t = loadMapTables(g.ram().slice(0x0b00, 0x0d80), originalFile('DRAW.F'));
    const table = compiledData(originalFile('S')).slice(27).map(Number);
    const baseOp = baseOpByType(s, table);
    // The truth: every Highlord unit on the map, with its own allowance; and a log of
    // every one of them seen moving to where it is.
    const truth: KnownEnemy[] = [];
    const log = new MovementLog();
    for (let slot = 0; slot < 180; slot++) {
      const unit = s.peek(SL + slot);
      const p = UD + slot * 4;
      if (unit === 255 || s.peek(p) > 69) continue;
      truth.push({ unit, x: s.peek(p), y: s.peek(p + 1), op: nextTurnOp(table[unit]!, {}), strength: 1 });
      log.moved(s.peek(p + 2) - 64, [99, 99], [s.peek(p), s.peek(p + 1)], 8);
    }
    const real = threatMap(s, t, truth, WHITESTONE);
    const view = observe(s, t, WHITESTONE);
    const missed = (es: KnownEnemy[]) => {
      const m = threatMap(s, t, es, WHITESTONE);
      let threatened = 0, miss = 0, extra = 0;
      for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) {
        const r = real.attackers(x, y).length > 0, k = m.attackers(x, y).length > 0;
        if (r) { threatened++; if (!k) miss++; } else if (k) extra++;
      }
      return { threatened, miss, extra };
    };
    const watched = missed(knownEnemies(view, { viewer: WHITESTONE, baseOp, log }));
    const careful = missed(knownEnemies(view, { viewer: WHITESTONE, baseOp, stacksMayHideDragons: true }));
    const mapOnly = missed(knownEnemies(view, { viewer: WHITESTONE, baseOp }));
    console.log('knowledge vs truth', JSON.stringify({ watched, careful, mapOnly }));
    expect(watched.threatened).toBeGreaterThan(1000);
    expect(watched.miss).toBe(0);
    expect(careful.miss).toBe(0);
    expect(careful.extra).toBeGreaterThan(watched.extra); // (the price of not watching)
    expect(mapOnly.miss).toBeGreaterThan(0); // the dragons hidden in stacks
  }, 300_000);
});

describe.skipIf(!have)('the movement watcher', () => {
  it('logs enemy units that moved, appeared or vanished since it last looked', () => {
    const { s, t } = emptyBoard();
    put(s, t, HIGHLORD, 40, 30, 13, UnitType.Cavalry, NERAKA);
    put(s, t, HIGHLORD, 41, 33, 13, UnitType.Dragon, NERAKA);
    put(s, t, WHITESTONE, 40, 25, 13, UnitType.Infantry, 19);
    const w = new MovementWatcher(WHITESTONE);
    w.update(s, t, 8);
    // The cavalry joins the dragon's square; a griffon appears; the Whitestone unit moves.
    removeUnit(s, t, HIGHLORD, 40);
    placeUnit(s, t, HIGHLORD, 40, 33, 13);
    put(s, t, HIGHLORD, 42, 36, 14, UnitType.Griffon, NERAKA);
    removeUnit(s, t, WHITESTONE, 40);
    placeUnit(s, t, WHITESTONE, 40, 26, 13);
    w.update(s, t, 8);
    expect(w.log.at(33, 13).map((u) => u.type).sort()).toEqual([UnitType.Cavalry, UnitType.Dragon].sort());
    expect(w.log.at(30, 13)).toEqual([]);
    expect(w.log.at(36, 14).map((u) => u.type)).toEqual([UnitType.Griffon]);
    expect(w.log.at(26, 13)).toEqual([]); // its own units aren't logged
    // The dragon is eliminated (taken off the map): it no longer counts in the stack.
    removeUnit(s, t, HIGHLORD, 41);
    w.update(s, t, 9);
    expect(w.log.at(33, 13).map((u) => u.type)).toEqual([UnitType.Cavalry]);
  });

  it('ignores hidden units', () => {
    const { s, t } = emptyBoard();
    const w = new MovementWatcher(WHITESTONE);
    w.update(s, t, 8);
    put(s, t, HIGHLORD, 40, 30, 13, UnitType.Cavalry, NERAKA);
    s.poke(UD + 40 * 4 + 3, s.peek(UD + 40 * 4 + 3) | 0x80);
    w.update(s, t, 8);
    expect(w.log.at(30, 13)).toEqual([]);
  });
});

describe.skipIf(quickRun || !have || !haveOriginalGame('highlordObjectives'))('watching a whole computer Highlord turn', () => {
  it('knows where every Highlord unit that moved has gone', () => {
    const orig = originalGame('highlordObjectives');
    const before = orig.state();
    const game = new Game(loadOriginalDisks()!, before.clone(), { module: Module.ComputerTurn, seed: orig.seed(), init: 'scenario' });
    const watcher = new MovementWatcher(WHITESTONE);
    const turn = before.peek(TU);
    const gen = game.play();
    let ev = gen.next(0);
    // Look at the start of every module, as the AI's driver will, up to Whitestone's first
    // decision (a key wait outside the computer's own modules).
    for (let k = 0; k < 10_000 && !ev.done; k++) {
      if (ev.value.kind === 'module') {
        watcher.update(game.state, game.mapTables, turn);
        ev = gen.next(0);
        continue;
      }
      break;
    }
    watcher.update(game.state, game.mapTables, turn);
    const s = game.state;
    let moved = 0;
    for (let slot = 0; slot < 180; slot++) {
      const unit = s.peek(SL + slot);
      if (unit === 255) continue;
      const p = UD + slot * 4;
      const x = s.peek(p), y = s.peek(p + 1);
      if (x > 69 || s.peek(p + 3) & 0x80) continue;
      const b = UD + slot * 4;
      if (before.peek(SL + slot) === unit && before.peek(b) === x && before.peek(b + 1) === y) continue;
      moved++;
      const icon = s.peek(p + 2) - 64;
      expect(watcher.log.at(x, y).some((u) => u.icon === icon), `unit ${unit} at ${x},${y}`).toBe(true);
    }
    expect(moved).toBeGreaterThan(10);
  }, 600_000);
});
