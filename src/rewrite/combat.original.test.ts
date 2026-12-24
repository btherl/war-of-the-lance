// Checks the combat modules against the original game, run headless from the save
// states, in lockstep (see src/test-support/lockstep.ts).

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame, originalGame } from '../test-support/original-game';
import { Lockstep, originalFile } from '../test-support/lockstep';
import { fromTable } from '../test-support/module-table';
import { battleSquare, editState } from '../test-support/combat-fuzz';
import { ApplesoftRnd } from '../engine/applesoft/rnd';
import type { Packed } from '../engine/applesoft/float';
import { type KeyWait, Module, type ModuleContext } from '../engine/rules/context';
import { SL, StateBlock, UN, unitArray } from '../engine/state/block';
import { loadMapTables, unitsInSquare } from '../engine/foundations';

/** F and H, as the module table gives them. */
const combatSetup = fromTable(Module.Combat);
const resolveBattle = fromTable(Module.Battle);

const have = !!loadOriginalDisks() && haveOriginalGame('highlordObjectives');

describe.skipIf(!have)('modules F and H (combat) match the original', () => {
  // The computer Highlord attacks in Silvanesti; Whitestone (human) defends. Keys: J/K move
  // left/right in a menu, space chooses. After F, H resolves the battle; with the text
  // results, two loss screens wait for space each.
  const cases: [string, string[], string[]][] = [
    ['STAND, no battle display', [' ', ' '], [' ', ' ']],
    ['RETREAT, no battle display', ['J', ' ', ' '], [' ', ' ']],
    ['COUNTERATTACK, with the battle display', ['K', ' ', 'K', ' '], []],
    ['MAP, then STAND', ['K', 'K', ' ', ' ', ' ', ' '], [' ', ' ']],
  ];
  for (const [name, fKeys, hKeys] of cases) {
    it(name, () => {
      const game = originalGame('highlordObjectives', ['F']);
      game.watch('F', 'H', 'I');
      const f = new Lockstep(game, combatSetup, { screen: true });
      f.check('F: at the defender orders menu');
      fKeys.forEach((k, i) => f.press(k, `F: key ${i + 1} (${JSON.stringify(k)})`));
      expect(f.last.done).toBe(true);
      expect(f.last.value).toBe(Module.Battle);

      const h = new Lockstep(game, resolveBattle, { screen: true });
      h.check('H: first stop');
      hKeys.forEach((k, i) => h.press(k, `H: key ${i + 1} (${JSON.stringify(k)})`));
      expect(h.last.done).toBe(true);
      expect(h.last.value).toBe(hKeys.length ? Module.Combat : Module.BattleDisplay);
    });
  }
});

describe.skipIf(!have)("the computer defender's retreat check (L73CA)", () => {
  // Its search for a square to retreat to never sets the direction, so it looks at DT
  // offset 0, (0, +1): the square to the south, eight times. With the computer defending
  // (Whitestone made computer-controlled), badly outmatched, on open ground, only that
  // square decides between RETREAT (0) and STAND (1). The engine must agree with the
  // original in every case (docs/rules/combat.md, "The computer's orders").
  const GRASS = 38; // tile 38: grassland
  const SEA = 0; // tile 0: sea
  const cases: [string, [number, number][], number][] = [
    ['all neighbours open', [], 0],
    ['only the south blocked', [[0, 1]], 1],
    ['only the north blocked', [[0, -1]], 0],
    ['all but the south blocked', [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]], 0],
  ];
  for (const [name, blocked, want] of cases) {
    it(name, () => {
      const game = originalGame('highlordObjectives', ['F']);
      const [tx, ty] = battleSquare(game);
      editState(game, (s, t) => {
        s.poke(UN + 21, 1);
        const tile = (x: number, y: number, v: number) => {
          const a = 0xedf8 + y * 70 + x;
          s.poke(a, (s.peek(a) & 0x80) | v);
        };
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) tile(tx + dx, ty + dy, GRASS);
        for (const [dx, dy] of blocked) tile(tx + dx, ty + dy, SEA);
        for (const p of unitsInSquare(s, t, tx, ty)) {
          const u = s.peek(SL + p.slot + p.side * 180);
          s.poke(unitArray(0) + u, 1);
          s.poke(unitArray(1) + u, s.peek(unitArray(1) + u) & 0x7f);
        }
      });
      game.watch('F', 'H', 'I');
      const f = new Lockstep(game, combatSetup);
      f.check(`F: ${name}`);
      expect(game.state().peek(UN + 12), "the defender's order").toBe(want);
    });
  }
});

describe.skipIf(!have)('a dragon orb in a displayed battle (fixed; docs/rules/combat.md)', () => {
  // The Highlord's turn-8 attack (its slots 35–37 on Whitestone's 5 and 10), with four
  // dragons for slot 35 and an orb for Whitestone's slot 5, resolved by the engine alone
  // with DISPLAY BATTLE? YES. The original lets a turned-away dragon fight at full strength
  // when the battle is displayed (`originalBugs`); fixed, its strength is 1, as with the
  // text results, so the defenders lose less.
  it('turned-away dragons no longer fight', () => {
    const g = originalGame('highlordObjectives', ['F']);
    const tables = loadMapTables(g.ram().slice(0x0b00, 0x0d80), originalFile('DRAW.F'));
    const base = g.state();
    const dragons = base.peek(SL + 35), orb = base.peek(SL + 180 + 5), other = base.peek(SL + 180 + 10);
    base.poke(unitArray(0) + dragons, 4);
    base.poke(unitArray(1) + dragons, 15); // quality 1, no item
    base.poke(unitArray(6) + dragons, 5 * 3); // dragons, Highlord
    const u1 = base.peek(unitArray(1) + orb);
    base.poke(unitArray(1) + orb, u1 - ((u1 % 128) % 15) + 2); // item 2: a dragon orb
    const troops = (s: StateBlock, u: number) => s.peek(unitArray(0) + u) + Math.floor(s.peek(unitArray(1) + u) / 128) * 256;
    const defenderLosses = (originalBugs: boolean, seed: number) => {
      const s = base.clone();
      const rnd = new ApplesoftRnd([0x80, seed, 3, 0x4f, 0x12] as Packed);
      const ctx: ModuleContext = { state: s, tables, rnd: () => rnd.next(), files: originalFile, originalBugs };
      const key = (w: KeyWait) => (w.kind === 'menu' && w.title === 'DISPLAY BATTLE?' && w.selected === 0 ? 'K' : ' ');
      for (const start of [combatSetup, resolveBattle]) {
        const gen = start(ctx);
        let ev = gen.next(0);
        for (let k = 0; !ev.done && k < 200; k++) ev = gen.next(key(ev.value).charCodeAt(0));
      }
      return [orb, other].reduce((n, u) => n + troops(base, u) - troops(s, u), 0);
    };
    let fixed = 0, original = 0;
    for (let seed = 1; seed <= 40; seed++) {
      fixed += defenderLosses(false, seed);
      original += defenderLosses(true, seed);
    }
    expect(fixed).toBeLessThan(original);
  }, 300_000);
});
