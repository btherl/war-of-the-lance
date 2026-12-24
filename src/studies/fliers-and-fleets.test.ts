// A study, not a test: land battles between fliers (and others) and fleets, fought by the
// engine's modules F and H in the turn-8 Silvanesti battle with its units and squares
// replaced. Results: docs/rules/combat.md ("Fleets in land battles").
// Runs only with STUDY=1: STUDY=1 npx vitest run src/studies
import { describe, it } from 'vitest';
import { originalGame } from '../test-support/original-game';
import { originalFile } from '../test-support/lockstep';
import { fromTable } from '../test-support/module-table';
import { SL, StateBlock, UD, UN, unitArray } from '../engine/state/block';
import { type KeyWait, type ModuleContext, Module } from '../engine/rules/context';
import type { Side } from '../engine/state/units';
import { rndFrom } from '../site/simulate';
import { loadMapTables, moveOneSquare, removeUnit } from '../engine/foundations';

/** F and H, as the module table gives them. */
const combatSetup = fromTable(Module.Combat);
const resolveBattle = fromTable(Module.Battle);

const MAP = 0xedf8, GRASS = 38, SEA = 0;
type Spec = { slot: number; side: number; type: number; troops: number; quality: number };
const [DX, DY] = [48, 38];
const ATT_SQUARES: Record<number, [number, number]> = { 10: [47, 37], 12: [49, 38], 13: [49, 38] };

function setUp(base: StateBlock, t: ReturnType<typeof loadMapTables>, attackers: Spec[], defenders: Spec[], defTile: number, attTile: number): StateBlock {
  const s = base.clone();
  s.poke(UN + 20, 0); s.poke(UN + 21, 0); s.poke(UN + 22, 3); s.poke(UN + 28, 0);
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const a = MAP + (DY + dy) * 70 + DX + dx; s.poke(a, (s.peek(a) & 0x80) | GRASS); }
  const tile = (x: number, y: number, v: number) => { const a = MAP + y * 70 + x; s.poke(a, (s.peek(a) & 0x80) | v); };
  tile(DX, DY, defTile);
  for (const [x, y] of Object.values(ATT_SQUARES)) tile(x, y, attTile);
  const keep = new Set([...attackers, ...defenders].map((x) => `${x.side}:${x.slot}`));
  for (let side = 0; side <= 1; side++) for (let slot = 0; slot < 180; slot++) {
    const p = UD + (slot + side * 180) * 4;
    if (s.peek(p) === 255 || keep.has(`${side}:${slot}`)) continue;
    const u = s.peek(SL + slot + side * 180);
    if (s.peek(unitArray(8) + u) === DX && s.peek(unitArray(9) + u) === DY) { s.poke(unitArray(8) + u, 0); s.poke(unitArray(9) + u, 63); }
    if (s.peek(p) === DX && s.peek(p + 1) === DY) removeUnit(s, t, side as Side, slot);
  }
  for (const x of [...attackers, ...defenders]) {
    const u = s.peek(SL + x.slot + x.side * 180);
    s.poke(unitArray(0) + u, x.troops & 0xff);
    s.poke(unitArray(1) + u, Math.floor(x.troops / 256) * 128 + x.quality * 15);
    s.poke(unitArray(3) + u, s.peek(unitArray(3) + u) & 0x7f);
    s.poke(unitArray(5) + u, s.peek(unitArray(5) + u) % 10);
    s.poke(unitArray(6) + u, x.type * 3 + x.side);
  }
  for (const x of attackers) { const u = s.peek(SL + x.slot); s.poke(unitArray(8) + u, DX); s.poke(unitArray(9) + u, DY); }
  void moveOneSquare;
  return s;
}

const key = (w: KeyWait) => {
  if (w.kind !== 'menu') return ' ';
  const go = (i: number) => (w.selected === i ? ' ' : w.selected < i ? 'K' : 'J');
  if (w.title === 'DISPLAY BATTLE?') return go(0);
  return ' '; // HEAVY, STAND, Dragon Fear, ADVANCE YES
};

const troopsOf = (s: StateBlock, u: number) => s.peek(unitArray(0) + u) + Math.floor(s.peek(unitArray(1) + u) / 128) * 256;

describe.skipIf(!process.env.STUDY)('study', () => it('fliers against fleets', () => {
  const g = originalGame('highlordObjectives', ['F']);
  const base = g.state();
  const t = loadMapTables(g.ram().slice(0x0b00, 0x0d80), originalFile('DRAW.F'));
  const N = 300;
  const fleetWS = (slot: number): Spec => ({ slot, side: 1, type: 2, troops: 20, quality: 3 });
  const att = (type: number, troops: number, q: number, slots = [12, 13]): Spec[] => slots.map((slot) => ({ slot, side: 0, type, troops, quality: q }));
  const cases: [string, Spec[], Spec[], number, number][] = [
    ['2 x 240 griffons attack 2 fleets (20 ships) at sea', att(4, 240, 1), [fleetWS(7), fleetWS(8)], SEA, GRASS],
    ['2 x 30 pegasi attack 2 fleets at sea', att(3, 30, 1), [fleetWS(7), fleetWS(8)], SEA, GRASS],
    ['2 x 200 infantry attack 2 fleets at sea', att(0, 200, 3), [fleetWS(7), fleetWS(8)], SEA, GRASS],
    ['4 dragons attack 2 fleets at sea', att(5, 4, 1, [10]), [fleetWS(7), fleetWS(8)], SEA, GRASS],
    ['2 fleets (20 ships) attack 2 x 240 griffons on land', att(2, 20, 3), [{ slot: 7, side: 1, type: 4, troops: 240, quality: 1 }, { slot: 8, side: 1, type: 4, troops: 240, quality: 1 }], GRASS, SEA],
    ['2 fleets attack 2 x 200 infantry on land', att(2, 20, 3), [{ slot: 7, side: 1, type: 0, troops: 200, quality: 3 }, { slot: 8, side: 1, type: 0, troops: 200, quality: 3 }], GRASS, SEA],
  ];
  for (const [name, attackers, defenders, defTile, attTile] of cases) {
    let fought = 0;
    const lostA = attackers.map(() => 0), lostD = defenders.map(() => 0);
    let defRet = 0, attRet = 0;
    for (let i = 0; i < N; i++) {
      const s = setUp(base, t, attackers, defenders, defTile, attTile);
      const ua = attackers.map((x) => s.peek(SL + x.slot + x.side * 180)), ud = defenders.map((x) => s.peek(SL + x.slot + x.side * 180));
      const ba = ua.map((u) => troopsOf(s, u)), bd = ud.map((u) => troopsOf(s, u));
      const ctx: ModuleContext = { state: s, tables: t, rnd: rndFrom(77 + i), files: originalFile } as ModuleContext;
      const f = combatSetup(ctx);
      let ev = f.next(0);
      for (let k = 0; !ev.done && k < 200; k++) ev = f.next(key(ev.value).charCodeAt(0));
      if (ev.value !== Module.Battle) continue;
      const h = resolveBattle(ctx);
      let hv = h.next(0);
      for (let k = 0; !hv.done && k < 400; k++) hv = h.next(32);
      fought++;
      ua.forEach((u, k) => { lostA[k]! += ba[k]! - troopsOf(s, u); });
      ud.forEach((u, k) => { lostD[k]! += bd[k]! - troopsOf(s, u); });
      defRet += s.peek(UN + 18); attRet += s.peek(UN + 19);
    }
    const avg = (v: number[]) => v.map((x) => (x / Math.max(1, fought)).toFixed(1)).join(' + ');
    console.log(`CASE ${name}: fought ${fought}/${N}; attackers lost ${avg(lostA)}; defenders lost ${avg(lostD)}; defender retreats ${(100 * defRet / Math.max(1, fought)).toFixed(0)}%, attacker retreats ${(100 * attRet / Math.max(1, fought)).toFixed(0)}%`);
  }
}, 1_800_000));
