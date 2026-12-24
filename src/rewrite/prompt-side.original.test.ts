// The prompts that belong to a named side carry its number (KeyWait.side): the side whose
// computer flag the original checks before skipping the prompt, so the browser game can
// hand each one to the player that owns it.

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame, originalGame } from '../test-support/original-game';
import { originalFile } from '../test-support/lockstep';
import { fromTable } from '../test-support/module-table';
import { ApplesoftRnd } from '../engine/applesoft/rnd';
import type { Packed } from '../engine/applesoft/float';
import { type KeyWait, type Keys, Module, type ModuleContext } from '../engine/rules/context';
import { type StateBlock, UN, unitArray } from '../engine/state/block';
import { UnitType } from '../engine/state/units';
import { emptyBoard, HIGHLORD, put, WHITESTONE } from '../ai/test-board';
import { loadMapTables } from '../engine/foundations';
import type { MapTablesApi as MapTables } from '../engine/api';

/** F and J, as the module table gives them. */
const combatSetup = fromTable(Module.Combat);
const navalPhase = fromTable(Module.Naval);

const have = !!loadOriginalDisks() && haveOriginalGame('highlordObjectives');

/** Every prompt `start` waits at, answered with space (and `K`, the other item, where `pick` says). */
function prompts(start: (ctx: ModuleContext) => Keys, s: StateBlock, tables: MapTables): KeyWait[] {
  const rnd = new ApplesoftRnd([0x80, 1, 3, 0x4f, 0x12] as Packed);
  const gen = start({ state: s, tables, rnd: () => rnd.next(), files: originalFile });
  const seen: KeyWait[] = [];
  let ev = gen.next(0);
  for (let k = 0; !ev.done && k < 300; k++) {
    seen.push(ev.value);
    ev = gen.next(32);
  }
  return seen;
}
const side = (waits: KeyWait[], title: string) => {
  const w = waits.find((x) => x.kind === 'menu' && x.title === title);
  expect(w, `a ${title} menu`).toBeDefined();
  return (w as KeyWait & { kind: 'menu' }).side;
};

describe.skipIf(!have)("module F's prompts name their side", () => {
  // The Highlord's turn-8 attack on Whitestone's units in Silvanesti.
  const position = () => {
    const g = originalGame('highlordObjectives', ['F']);
    return { s: g.state(), t: loadMapTables(g.ram().slice(0x0b00, 0x0d80), originalFile('DRAW.F')) };
  };

  it('the computer Highlord attacks: Whitestone is asked for its orders, and whether to show the battle', () => {
    const { s, t } = position();
    const waits = prompts(combatSetup, s, t);
    expect(side(waits, 'WHITESTONE ORDERS:')).toBe(1);
    // (the heading names the human side: the original checks the computer's flag at L7132)
    expect(side(waits, 'DISPLAY BATTLE?')).toBe(1);
    expect(waits.some((w) => w.kind === 'menu' && w.title === 'HIGHLORD ORDERS:')).toBe(false);
    expect(waits.some((w) => w.kind === 'menu' && w.title === 'ADVANCE?')).toBe(false);
  });

  it("the Highlord human: HIGHLORD ORDERS:, ADVANCE? (the attacker) and DISPLAY BATTLE? are the Highlord's", () => {
    const { s, t } = position();
    s.poke(UN + 20, 0);
    const waits = prompts(combatSetup, s, t);
    expect(side(waits, 'HIGHLORD ORDERS:')).toBe(0);
    expect(side(waits, 'WHITESTONE ORDERS:')).toBe(1);
    expect(side(waits, 'ADVANCE?')).toBe(0);
    expect(side(waits, 'DISPLAY BATTLE?')).toBe(0);
  });

  it("Whitestone attacks: ADVANCE? is Whitestone's", () => {
    const { s, t } = emptyBoard();
    const a = put(s, t, WHITESTONE, 40, 30, 20, UnitType.Infantry, 15, { troops: 300, quality: 4, op: 12 });
    put(s, t, HIGHLORD, 40, 31, 20, UnitType.Infantry, 8, { troops: 100, quality: 4 });
    s.poke(unitArray(8) + a, 31);
    s.poke(unitArray(9) + a, 20);
    s.poke(UN + 20, 0); // both players human
    s.poke(UN + 21, 0);
    const waits = prompts(combatSetup, s, t);
    expect(side(waits, 'WHITESTONE ORDERS:')).toBe(1);
    expect(side(waits, 'ADVANCE?')).toBe(1);
    expect(side(waits, 'HIGHLORD ORDERS:')).toBe(0);
  });
});

describe.skipIf(!have || !haveOriginalGame('whitestoneMoving'))("module J's prompts name their side", () => {
  const sea = () => {
    const { s, t } = emptyBoard();
    put(s, t, WHITESTONE, 40, 28, 4, UnitType.Fleet, 15, { troops: 18, quality: 4, op: 30 });
    put(s, t, HIGHLORD, 40, 29, 4, UnitType.Fleet, 8, { troops: 20, quality: 4 });
    return { s, t };
  };

  it('each side is asked for its own decision', () => {
    const { s, t } = sea();
    s.poke(UN + 20, 0); // both players human
    const waits = prompts(navalPhase, s, t);
    expect(side(waits, 'HIGHLORD PLAYER')).toBe(0);
    expect(waits.filter((w) => w.kind === 'menu' && w.title === 'WHITESTONE PLAYER').map((w) => (w as { side?: number }).side))
      .toEqual(expect.arrayContaining([1]));
    expect(side(waits, 'NAVAL COMBAT OVER')).toBe(1);
  });
});
