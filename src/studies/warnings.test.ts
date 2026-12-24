// The study's warnings: a stalled ferry, a refused deployment square.

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame } from '../test-support/original-game';
import { TU, unitArray } from '../engine/state/block';
import { UnitType } from '../engine/state/units';
import { Module } from '../engine/rules/context';
import { emptyBoard, put, WHITESTONE } from '../ai/test-board';
import { STRATEGIES } from '../ai/strategy';
import { StudyWarnings } from './warnings';
import { placeUnit, removeUnit } from '../engine/foundations';

const have = !!loadOriginalDisks() && haveOriginalGame('whitestoneMoving');

describe.skipIf(!have)('study warnings', () => {
  it('a ferry whose waiting units and fleets have all stood still 3 turns: one warning, until it moves again', () => {
    const { s, t } = emptyBoard();
    put(s, t, WHITESTONE, 40, 18, 18, UnitType.Infantry, 4, { troops: 150 }); // Hylo's, waiting (not in a fort: (18, 17) is its capital)
    const fleet = put(s, t, WHITESTONE, 41, 23, 24, UnitType.Fleet, 3, { troops: 20 });
    const w = new StudyWarnings(STRATEGIES.v10!);
    for (let turn = 10; turn <= 14; turn++) { s.poke(TU, turn); w.look(s, t); }
    expect(w.lines).toHaveLength(1);
    expect(w.lines[0]).toMatch(/^WARN t13: ferry 0 .* stalled: 1 units waiting at 18,18 .* idle at 23,24/);
    // The fleet moves: no warning while it does; idle again 3 turns: a second.
    const slot = s.peek(unitArray(7) + fleet);
    removeUnit(s, t, WHITESTONE, slot);
    placeUnit(s, t, WHITESTONE, slot, 22, 23);
    for (let turn = 15; turn <= 17; turn++) { s.poke(TU, turn); w.look(s, t); }
    expect(w.lines).toHaveLength(1);
    s.poke(TU, 18); w.look(s, t);
    expect(w.lines).toHaveLength(2);
  });

  it('no warning while the fleets come and go', () => {
    const { s, t } = emptyBoard();
    put(s, t, WHITESTONE, 40, 18, 18, UnitType.Infantry, 4, { troops: 150 });
    const fleet = put(s, t, WHITESTONE, 41, 23, 24, UnitType.Fleet, 3, { troops: 20 });
    const w = new StudyWarnings(STRATEGIES.v10!);
    const slot = s.peek(unitArray(7) + fleet);
    for (let turn = 10; turn <= 16; turn++) {
      s.poke(TU, turn);
      removeUnit(s, t, WHITESTONE, slot);
      placeUnit(s, t, WHITESTONE, slot, turn % 2 ? 23 : 22, 24);
      w.look(s, t);
    }
    expect(w.lines).toEqual([]);
  });

  it('a deployment square refused: the cursor asks again where SPACE set the unit down', () => {
    const { s } = emptyBoard();
    s.poke(TU, 12);
    const w = new StudyWarnings(STRATEGIES.v10!);
    w.key(s, Module.Diplomacy, { kind: 'cursor', prompt: 'MOVE CURSOR', x: 24, y: 38 }, '6');
    w.key(s, Module.Diplomacy, { kind: 'cursor', prompt: 'MOVE CURSOR', x: 25, y: 38 }, ' ');
    expect(w.lines).toEqual([]);
    w.key(s, Module.Diplomacy, { kind: 'cursor', prompt: 'MOVE CURSOR', x: 25, y: 38 }, '4');
    expect(w.lines).toEqual(['WARN t12: deployment refused at 25,38']);
    // Accepted: the menu comes back, no warning.
    w.key(s, Module.Diplomacy, { kind: 'cursor', prompt: 'MOVE CURSOR', x: 24, y: 38 }, ' ');
    w.key(s, Module.Diplomacy, { kind: 'menu', title: 'DEPLOY', options: ['NEXT', 'EXIT'], selected: 0 }, ' ');
    expect(w.lines).toHaveLength(1);
  });

  it('a unit left idle by the plan 3 movement phases in a row: one warning, naming it and where it is', () => {
    const { s, t } = emptyBoard();
    const u = put(s, t, WHITESTONE, 40, 24, 23, UnitType.Infantry, 3, { troops: 150 });
    const v = put(s, t, WHITESTONE, 41, 26, 20, UnitType.Infantry, 3, { troops: 150 });
    const w = new StudyWarnings(STRATEGIES.v10!);
    for (let turn = 18; turn <= 21; turn++) {
      s.poke(TU, turn);
      w.plan(s, t, new Map([[u, 'idle: nowhere to march'], [v, 'front line']]));
    }
    expect(w.lines).toEqual([`WARN t20: idle 3+ turns: Gunthar Infantry #${u} at 24,23 (idle: nowhere to march)`]);
  });
});
