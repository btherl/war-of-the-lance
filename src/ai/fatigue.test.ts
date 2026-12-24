// The price of moving in fatigue: each step tires a unit, and a unit
// that moves recovers less at the end of the turn (module S's recovery: unused OP, twice
// over out of enemy zones of control, none in winter or on turn 1). High when enemies are
// near, low in the clear.

import { describe, expect, it } from 'vitest';
import { quickRun } from '../test-support/slow';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame } from '../test-support/original-game';
import { SL, TU, UD, UN } from '../engine/state/block';
import { readUnit, type Side, UnitType } from '../engine/state/units';
import { originalFile } from '../test-support/lockstep';
import { compiledData } from '../original/compiled';
import { Game } from '../engine/game';
import { type KeyWait, Module } from '../engine/rules/context';
import { seedOnOriginalCycle } from '../engine/applesoft/rnd';
import { RdosSaveDisk } from '../engine/save/save-disk';
import { renamedDisk } from '../test-support/save-disks';
import { WhitestoneAi } from './whitestone';
import { rndFrom } from '../site/simulate';
import { emptyBoard, HIGHLORD, NERAKA, put, WHITESTONE } from './test-board';
import { expectedFatigue, movePrice } from './fatigue';

const have = !!loadOriginalDisks() && haveOriginalGame('whitestoneMoving');
/** A nation whose home square in the recovery's table is (26, 23) (the table's bytes overlap by nation). */
const HOME_NATION = 10;

describe.skipIf(!have)('expected fatigue at the start of next turn (recovery, module S)', () => {
  it('standing still in the clear at home: fatigue − 1 − unused OP × 2 (never below 0)', () => {
    const { s, t } = emptyBoard();
    s.poke(TU, 8);
    const u = put(s, t, WHITESTONE, 40, 26, 23, UnitType.Infantry, HOME_NATION, { troops: 150, op: 6 });
    expect(expectedFatigue(s, t, u, [26, 23], 6, 20)).toBe(7); // 20 − 1 − 12
    expect(expectedFatigue(s, t, u, [26, 23], 2, 20)).toBe(15); // 20 − 1 − 4
    expect(expectedFatigue(s, t, u, [26, 23], 6, 5)).toBe(0);
  });

  it('half as much in an enemy zone of control; cavalry recover at half the rate', () => {
    const { s, t } = emptyBoard();
    s.poke(TU, 8);
    const u = put(s, t, WHITESTONE, 40, 26, 23, UnitType.Infantry, HOME_NATION, { troops: 150, op: 6 });
    put(s, t, HIGHLORD, 40, 27, 24, UnitType.Infantry, NERAKA, { troops: 150 });
    expect(expectedFatigue(s, t, u, [26, 23], 6, 20)).toBe(13); // 20 − 1 − 6
    const b = emptyBoard();
    b.s.poke(TU, 8);
    const c = put(b.s, b.t, WHITESTONE, 41, 26, 23, UnitType.Cavalry, HOME_NATION, { troops: 100, op: 8 });
    expect(expectedFatigue(b.s, b.t, c, [26, 23], 8, 20)).toBe(11); // 20 − 1 − INT(16 / 2)
  });

  it('no recovery in winter (every fifth turn)', () => {
    const { s, t } = emptyBoard();
    s.poke(TU, 10);
    const u = put(s, t, WHITESTONE, 40, 26, 23, UnitType.Infantry, HOME_NATION, { troops: 150, op: 6 });
    expect(expectedFatigue(s, t, u, [26, 23], 6, 20)).toBe(20);
  });
});

describe.skipIf(!havePrice())('the price of a move', () => {
  it("near enemies: the steps now, and the difference next turn; in the clear: a quarter of next turn's difference", () => {
    const { s, t } = emptyBoard();
    s.poke(TU, 8);
    const u = put(s, t, WHITESTONE, 40, 26, 23, UnitType.Infantry, HOME_NATION, { troops: 150, op: 6, fatigue: 20 });
    // Four squares for 4 OP. Staying: 20 − 1 − 12 = 7 next turn. Moving: 20 + 3.2 from the
    // steps, − 1 − INT(2 OP × 2 × 96%) = 19.2 (it ends 2 squares from home, halved for this
    // nation, so 96% recovery). Next turn's difference: 12.2.
    expect(movePrice(s, t, u, [26, 23], [26, 19], 4, 4, true)).toBeCloseTo(3.2 + 12.2, 5);
    expect(movePrice(s, t, u, [26, 23], [26, 19], 4, 4, false)).toBeCloseTo(12.2 / 4, 5);
    // A fresh unit is fresh again by next turn either way: near enemies only the steps count.
    const fresh = put(s, t, WHITESTONE, 41, 26, 23, UnitType.Infantry, HOME_NATION, { troops: 150, op: 6, fatigue: 0 });
    expect(movePrice(s, t, fresh, [26, 23], [26, 19], 4, 4, true)).toBeCloseTo(3.2, 5);
    expect(movePrice(s, t, fresh, [26, 23], [26, 19], 4, 4, false)).toBe(0);
    // Staying costs nothing.
    expect(movePrice(s, t, u, [26, 23], [26, 23], 0, 0, true)).toBe(0);
  });
});

function havePrice() { return have; }

describe.skipIf(quickRun || !loadOriginalDisks())('against the game', () => {
  it("predicts every unit's fatigue after module S's recovery, through a game's turns", () => {
    const disks = loadOriginalDisks()!;
    const game = Game.fromBoot(disks, seedOnOriginalCycle(1013), new RdosSaveDisk(renamedDisk({ SYSTEMBOOT: 'XYSTEMBOOT' })), { humanTiming: true });
    const ai = new WhitestoneAi({ baseOpTable: compiledData(originalFile('S')).slice(27).map(Number), rnd: rndFrom(1), watchMovement: true });
    const gen = game.play();
    let ev = gen.next(0);
    let predicted: Map<number, number> | undefined;
    let checked = 0, turns = 0;
    for (let keys = 0; keys < 200_000 && !ev.done && game.state.peek(TU) < 16; keys++) {
      while (!ev.done && ev.value.kind === 'module') {
        if (predicted && game.module !== Module.Status) {
          for (const [unit, want] of predicted) { expect(readUnit(game.state, unit).fatigue, `unit ${unit}`).toBe(want); checked++; }
          predicted = undefined;
          turns++;
        }
        ev = gen.next(0);
      }
      if (ev.done) break;
      const s = game.state;
      // At S's first wait (before its recovery): every unit on the map, as it stands.
      if (game.module === Module.Status && !predicted && s.peek(UN + 28) !== 5 && s.peek(UN + 28) !== 6) {
        predicted = new Map();
        for (const side of [0, 1] as Side[]) for (let slot = 0; slot < 180; slot++) {
          const unit = s.peek(SL + slot + side * 180);
          if (unit === 255) continue;
          const p = UD + (slot + side * 180) * 4;
          if (s.peek(p) > 69) continue;
          const u = readUnit(s, unit);
          predicted.set(unit, expectedFatigue(s, game.mapTables, unit, [s.peek(p), s.peek(p + 1)], u.op, u.fatigue));
        }
      }
      const wait = ev.value as KeyWait;
      const key = game.module === Module.Opening
        ? (wait.kind === 'menu' && wait.title === 'NEW OR SAVED GAME' ? (wait.selected === 0 ? ' ' : 'J') : wait.kind === 'menu' && wait.title === 'OPTIONS' ? (wait.selected === 8 ? ' ' : 'M') : ' ')
        : ai.key(wait, game.module, s, game.mapTables);
      ev = gen.next(key.charCodeAt(0));
    }
    expect(turns).toBeGreaterThan(4);
    expect(checked).toBeGreaterThan(500);
  }, 900_000);
});
