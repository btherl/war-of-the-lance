// Checks the combat model (src/rules/combat/model.ts, written clean-room from docs/rules/combat.md's
// Part 3) against modules F and H, battle by battle: random units, orders and terrain are put
// into the Highlord's turn-8 attack on Silvanesti at (48, 38) (Whitestone's slots 7–9 and 17–19
// defending, the Highlord units around it that target it attacking), the engine resolves the
// battle, and the model, given the same units and the random numbers H drew, must agree with what
// F and H leave in the state: the side bonuses (UN+18, UN+19 as F leaves them), the retreats
// (UN+18, UN+19 as H leaves them), H's loss table (NA+320…) and each unit's troops after the
// battle. F and H come from the module table. The strengths, the odds and the side losses before
// they are spread are H's own: it leaves them neither in the state nor on the screen, so they
// are checked only through the losses. F's battle is not always the one at (48, 38) (when the
// computer Highlord aborts it, F goes on to the next, such as the attack on (43, 37)), so the
// model is given the terrain of the battle's own square, the first defender's, as H reads it
// (docs/rules/combat.md, Part 3's "Background, not a rule").

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame, originalGame } from '../test-support/original-game';
import { originalFile } from '../test-support/lockstep';
import { fromTable } from '../test-support/module-table';
import { prng } from '../test-support/combat-fuzz';
import { ApplesoftRnd } from '../engine/applesoft/rnd';
import type { Packed } from '../engine/applesoft/float';
import { NA, SL, StateBlock, TU, UD, UN, unitArray } from '../engine/state/block';
import { LEGACY_FIXES } from '../engine/fixes';
import { type KeyWait, type ModuleContext, Module } from '../engine/rules/context';
import { type CombatUnit, resolve, type Side } from '../rules/combat/model';
import { loadMapTables, unitsInSquare } from '../engine/foundations';

/** F and H, as the module table gives them. */
const combatSetup = fromTable(Module.Combat);
const resolveBattle = fromTable(Module.Battle);

const have = !!loadOriginalDisks() && haveOriginalGame('highlordObjectives');
const CASES = Number(process.env.MODEL_CASES ?? 300);

const MAP = 0xedf8;
const [DX, DY] = [48, 38];
/** Map tiles for the defender's square, by terrain (N.TER). */
const DEF_TILES = [38, 39, 40, 42, 45, 49, 36, 35, 37, 34, 23, 10, 41, 43, 1];
/** Map tiles for the attackers' square: grassland, forest, river, stream, the bridges. */
const ATT_TILES = [38, 38, 38, 40, 10, 23, 19, 21];
const TYPES = [0, 0, 0, 1, 1, 3, 4, 5, 7, 8, 9];
const RACES = [9, 10, 12, 13, 14, 22, 1, 16];

const a = (s: StateBlock, k: number, u: number) => s.peek(unitArray(k) + u);

function modelUnit(s: StateBlock, u: number): CombatUnit {
  const u1 = a(s, 1, u), hi = Math.floor(u1 / 128), low = u1 - hi * 128;
  const quality = Math.floor(low / 15);
  const u4 = a(s, 4, u);
  return {
    type: Math.floor(a(s, 6, u) / 3), troops: a(s, 0, u) + hi * 256, quality, item: low - quality * 15,
    fatigue: Math.floor(a(s, 5, u) / 10), race: u4 % 32, fort: Math.floor(u4 / 32),
    op: (a(s, 2, u) % 128) % 64, rating: s.peek(TU + 458 + 50 + u - 219) % 10,
  };
}

describe.skipIf(!have)('the combat model matches modules F and H', () => {
  it(`${CASES} random battles`, () => {
    const g = originalGame('highlordObjectives', ['F']);
    const tables = loadMapTables(g.ram().slice(0x0b00, 0x0d80), originalFile('DRAW.F'));
    const start = g.state();
    let compared = 0, cornered = 0;
    for (let c = 0; c < CASES; c++) {
      const r = prng(4000 + c);
      const s = start.clone();
      const tile = (x: number, y: number, v: number) => { const p = MAP + y * 70 + x; s.poke(p, (s.peek(p) & 0x80) | v); };
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) tile(DX + dx, DY + dy, 38);
      tile(DX, DY, DEF_TILES[r(DEF_TILES.length)]!);
      s.poke(UN + 20, r(3) === 0 ? 1 : 0);
      s.poke(UN + 21, r(3) === 0 ? 1 : 0);
      s.poke(UN + 22, 1 + r(5));
      s.poke(TU, 1 + r(40));
      s.poke(UN + 28, [0, 0, 0, 7, 8, 9, 10, 11, 12][r(9)]!);
      // The battle's units: some of each side, made random.
      const att: { side: number; slot: number }[] = [];
      for (let u = 0; u < 255; u++) {
        if (a(s, 8, u) === DX && a(s, 9, u) === DY && a(s, 7, u) !== 255) att.push({ side: 0, slot: a(s, 7, u) });
      }
      const attTile = ATT_TILES[r(ATT_TILES.length)]!;
      for (const p of att) { const q = UD + p.slot * 4; tile(s.peek(q), s.peek(q + 1), attTile); }
      const def = unitsInSquare(s, tables, DX, DY).filter((p) => p.side === 1);
      for (const p of [...att, ...def]) {
        const u = s.peek(SL + p.slot + p.side * 180);
        const type = TYPES[r(TYPES.length)]!;
        const troops = type === 5 ? 1 + r(8) : type === 7 || type === 9 ? 1 : 20 + r(type > 2 ? 60 : 280);
        const quality = r(8), item = r(3) === 0 ? r(15) : 0;
        s.poke(unitArray(0) + u, troops & 0xff);
        s.poke(unitArray(1) + u, Math.floor(troops / 256) * 128 + quality * 15 + item);
        s.poke(unitArray(2) + u, (a(s, 2, u) & 0x80) | (r(4) === 0 ? 0 : 1 + r(20)));
        s.poke(unitArray(3) + u, a(s, 3, u) & 0x7f); // carrying nothing
        s.poke(unitArray(4) + u, r(8) * 32 + RACES[r(RACES.length)]!);
        s.poke(unitArray(5) + u, r(13) * 10 + (a(s, 5, u) % 10));
        s.poke(unitArray(6) + u, type * 3 + p.side);
      }
      // Engine: F (orders by keys, text results), then H with its random numbers recorded.
      const rnd = new ApplesoftRnd([0x80, c & 0x7f, (c >> 7) & 0xff, 0x4f, 0x12] as Packed);
      const drawn: number[] = [];
      let record = false;
      // (The model is the original's rules, with the dragon orb fixed: LEGACY_FIXES.)
      const ctx: ModuleContext = { state: s, tables, files: originalFile, fixes: LEGACY_FIXES, rnd: () => { const v = rnd.next(); if (record) drawn.push(v); return v; } };
      const choice = { def: r(3), att: r(3), dragon: r(2), advance: r(2) };
      const key = (w: KeyWait) => {
        if (w.kind !== 'menu') return ' ';
        const go = (i: number) => (w.selected === i ? ' ' : w.selected < i ? 'K' : 'J');
        if (w.options[0] === 'RETREAT' && w.options[1] === 'STAND') return go(choice.def);
        if (w.options[0] === 'RETREAT' && w.options[1] === 'LIGHT') return go(choice.att);
        if (w.options[0] === 'DRAGON FEAR') return go(choice.dragon);
        if (w.title === 'ADVANCE?') return go(choice.advance);
        if (w.title === 'DISPLAY BATTLE?') return go(0);
        return ' ';
      };
      const f = combatSetup(ctx);
      let ev = f.next(0);
      for (let k = 0; !ev.done && k < 200; k++) ev = f.next(key(ev.value).charCodeAt(0));
      if (ev.value !== Module.Battle) continue;
      // The model's battle, read from the state as F left it.
      const list = (at: number, n: number) => Array.from({ length: n }, (_, i) => s.peek(at + i));
      const defUnits = list(TU + 252, s.peek(UN + 16)), attUnits = list(TU + 299, s.peek(UN + 17));
      if ([...list(NA + 560, 30), ...list(NA + 590, 30)].some((u) => u < 255)) continue; // (cargo: not modelled)
      const terrainAt = (x: number, y: number) => s.peek(TU + 94 + (s.peek(MAP + y * 70 + x) & 0x7f));
      const attacker = s.peek(TU + 1) as Side;
      // The battle's own square: the first defender's, as H reads it.
      const defSquare = ((u: number) => { const q = UD + (a(s, 7, u) + (1 - attacker) * 180) * 4; return [s.peek(q), s.peek(q + 1)] as const; })(defUnits[0]!);
      const battle = {
        attacker,
        defenders: defUnits.map((u) => modelUnit(s, u)),
        attackers: attUnits.map((u) => {
          const q = UD + (a(s, 7, u) + attacker * 180) * 4, x = s.peek(q), y = s.peek(q + 1);
          return { ...modelUnit(s, u), terrain: terrainAt(x, y), tile: s.peek(MAP + y * 70 + x) & 0x7f };
        }),
        terrain: terrainAt(...defSquare), defOrder: s.peek(UN + 12), attOrder: s.peek(UN + 13),
        defDragons: s.peek(UN + 10), attDragons: s.peek(UN + 11), level: s.peek(UN + 22), turn: s.peek(TU),
        event: s.peek(UN + 28), surround: s.peek(TU + 632), computer: [s.peek(UN + 20) === 1, s.peek(UN + 21) === 1] as [boolean, boolean],
        advance: s.peek(TU + 2) === 1,
      };
      // (F leaves the side bonuses in UN+18 and UN+19; H replaces them with the retreats.)
      const bonuses = [s.peek(UN + 18), s.peek(UN + 19)];
      const where = (u: number, side: number) => { const q = UD + (a(s, 7, u) + side * 180) * 4; return [s.peek(q), s.peek(q + 1)] as const; };
      const roles = [defUnits.map((u) => ({ u, side: 1 - attacker })), attUnits.map((u) => ({ u, side: attacker }))];
      const before = roles.map((list) => list.map(({ u, side }) => where(u, side)));
      const slots = roles.map((list) => list.map(({ u }) => a(s, 7, u)));
      record = true;
      const run = resolveBattle(ctx);
      let hv = run.next(0);
      for (let k = 0; !hv.done && k < 400; k++) hv = run.next(32);
      // The model, on H's random numbers.
      let i = 0;
      const m = resolve(battle, () => { if (i >= drawn.length) throw new Error('the model drew more numbers than H'); return drawn[i++]!; });
      const label = `case ${c}: ${JSON.stringify(battle)}`;
      expect([m.defBonus, m.attBonus], `${label}: bonuses`).toEqual(bonuses);
      const retreats = [s.peek(UN + 18) === 1, s.peek(UN + 19) === 1];
      expect([m.defRetreats, m.attRetreats], `${label}: retreats`).toEqual(retreats);
      // A unit of a retreating side that the model has surviving but that did not move one
      // square could not retreat: H destroys it, or takes more troops from it, which the model
      // leaves out (it has no map). In such battles only that bound is compared: no unit has
      // more troops after in H than in the model.
      const results = [m.defenders, m.attackers];
      const stuck = [0, 1].some((role) => retreats[role] && roles[role]!.some(({ side }, k) => {
        if (results[role]![k]!.troopsAfter === 0) return false;
        const q = UD + (slots[role]![k]! + side * 180) * 4, [x0, y0] = before[role]![k]!;
        return Math.max(Math.abs(s.peek(q) - x0), Math.abs(s.peek(q + 1) - y0)) !== 1;
      }));
      const engineTroops = [...defUnits, ...attUnits].map((u) => modelUnit(s, u).troops);
      const modelTroops = [...m.defenders, ...m.attackers].map((x) => x.troopsAfter);
      if (stuck) {
        cornered++;
        engineTroops.forEach((t, k) => expect(t, `${label}: unit ${k}'s troops after, cornered`).toBeLessThanOrEqual(modelTroops[k]!));
        continue;
      }
      // Each unit's loss, from H's loss table (NA+320…, a word per unit), and its troops after.
      const table = (role: number, n: number) => Array.from({ length: n }, (_, k) => 256 * s.peek(NA + 320 + role * 60 + k * 2) + s.peek(NA + 320 + role * 60 + k * 2 + 1));
      const engineLosses = [...table(0, defUnits.length), ...table(1, attUnits.length)];
      const modelLosses = [...m.defenders, ...m.attackers].map((x) => x.loss);
      expect(modelLosses, `${label}: unit losses`).toEqual(engineLosses);
      expect(modelTroops, `${label}: troops after`).toEqual(engineTroops);
      compared++;
    }
    console.log(`combat model: ${compared} of ${CASES} battles compared (${cornered} with a unit that could not retreat)`);
    expect(compared).toBeGreaterThan(CASES / 2);
    expect(cornered, 'battles with a cornered unit').toBeLessThan(CASES / 10);
  }, 1_800_000);
});
