// The movement driver: the AI's plans turned into the keys a human presses in module D,
// run against the engine's own movement phase from the start of Whitestone's movement.

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame, originalGame } from '../test-support/original-game';
import { originalFile } from '../test-support/lockstep';
import { directionOffset, terrainAt } from '../engine/state/map';
import { SL, StateBlock, UD, unitArray } from '../engine/state/block';
import { readUnit, type Side, UnitType, writeUnit } from '../engine/state/units';
import { type KeyWait, Module, type ModuleContext } from '../engine/rules/context';
import { fromTable } from '../test-support/module-table';
import { moverOf, reach } from './reach';
import { canStand } from './front';
import { type Intent, MovementDriver } from './movement-driver';
import { rndFrom } from '../site/simulate';
import { planItemMove } from './wizards';
import { iconOf } from './test-board';
import { loadMapTables, placeUnit, removeUnit, unitsInSquare } from '../engine/foundations';

const movementPhase = fromTable(Module.Movement);

const have = !!loadOriginalDisks() && haveOriginalGame('whitestoneMovingStart');
const WHITESTONE = 1 as Side;

function setup() {
  const g = originalGame('whitestoneMovingStart');
  const s = g.state();
  const t = loadMapTables(g.ram().slice(0x0b00, 0x0d80), originalFile('DRAW.F'));
  return { s, t };
}

const pos = (s: StateBlock, unit: number): [number, number] => {
  const p = UD + (s.peek(unitArray(7) + unit) + WHITESTONE * 180) * 4;
  return [s.peek(p), s.peek(p + 1)];
};

/** Plays module D with the driver answering every key, until the phase ends. */
function play(s: StateBlock, t: ReturnType<typeof loadMapTables>, intents: Intent[]): { ended: boolean; keys: number; titles: string[] } {
  const ctx: ModuleContext = { state: s, tables: t, rnd: rndFrom(9), files: originalFile };
  const driver = new MovementDriver(intents, () => s, t, WHITESTONE);
  const gen = movementPhase(ctx);
  let ev = gen.next(0);
  let keys = 0;
  const titles: string[] = []; // (each menu waited on, a line a key)
  for (; !ev.done && keys < 3000; keys++) {
    const wait = ev.value as KeyWait;
    titles.push(wait.kind === 'menu' ? wait.title : wait.kind);
    ev = gen.next(driver.key(wait).charCodeAt(0));
  }
  return { ended: !!ev.done, keys, titles };
}

/** Whitestone units on the map: alone in their square, or in a stack. */
function ownUnits(s: StateBlock, t: ReturnType<typeof loadMapTables>) {
  const out: { unit: number; at: [number, number]; stack: number }[] = [];
  for (let slot = 0; slot < 180; slot++) {
    const unit = s.peek(SL + slot + 180);
    if (unit === 255) continue;
    const at = pos(s, unit);
    if (at[0] > 69) continue;
    const u = readUnit(s, unit);
    if (u.type === UnitType.Fleet || u.op < 3) continue;
    out.push({ unit, at, stack: unitsInSquare(s, t, at[0], at[1]).length });
  }
  return out;
}

/** A square the unit can end on, at least two steps away, and the path there. */
function destination(s: StateBlock, t: ReturnType<typeof loadMapTables>, unit: number, at: [number, number]) {
  const r = reach(s, t, moverOf(s, unit), at[0], at[1], readUnit(s, unit).op);
  for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) {
    const path = r.path(x, y);
    if (r.canEnd(x, y) && path && path.length >= 2) return { to: [x, y] as [number, number], path };
  }
  return undefined;
}

describe.skipIf(!have)('the movement driver', () => {
  it('moves a lone unit along its path, and ends the phase', () => {
    const { s, t } = setup();
    const lone = ownUnits(s, t).find((u) => u.stack === 1 && destination(s, t, u.unit, u.at))!;
    const { to, path } = destination(s, t, lone.unit, lone.at)!;
    const r = play(s, t, [{ kind: 'move', unit: lone.unit, at: lone.at, path }]);
    expect(pos(s, lone.unit)).toEqual(to);
    expect(r.ended).toBe(true);
  });

  it('skips an intent whose unit is no longer on its square (it would never be selected), and carries on', () => {
    const { s, t } = setup();
    const lone = ownUnits(s, t).find((u) => u.stack === 1 && destination(s, t, u.unit, u.at))!;
    const { to, path } = destination(s, t, lone.unit, lone.at)!;
    // The same move twice: after the first, the unit isn't where the second expects it.
    const r = play(s, t, [{ kind: 'move', unit: lone.unit, at: lone.at, path }, { kind: 'move', unit: lone.unit, at: lone.at, path }]);
    expect(pos(s, lone.unit)).toEqual(to);
    expect(r.ended).toBe(true);
  });

  it('gives up a unit the game refuses to GET (an enemy unit in its square), and carries on', () => {
    // (The original's module C can put our unit into an enemy fleet's square: seed 3 of the
    // keyed study, turn 21. GET then sees the enemy's stack and goes back to the menu.)
    const { s, t } = setup();
    const [stuck, free] = ownUnits(s, t).filter((u) => u.stack === 1 && destination(s, t, u.unit, u.at));
    let slot = 0;
    while (s.peek(SL + slot) === 255 || s.peek(UD + slot * 4) > 69) slot++;
    removeUnit(s, t, 0 as Side, slot);
    placeUnit(s, t, 0 as Side, slot, stuck!.at[0], stuck!.at[1]);
    const { to, path } = destination(s, t, free!.unit, free!.at)!;
    const r = play(s, t, [{ kind: 'move', unit: stuck!.unit, at: stuck!.at, path: destination(s, t, stuck!.unit, stuck!.at)!.path }, { kind: 'move', unit: free!.unit, at: free!.at, path }]);
    expect(r.ended).toBe(true);
    expect(pos(s, stuck!.unit)).toEqual(stuck!.at);
    expect(pos(s, free!.unit)).toEqual(to);
  });

  it('moves one unit out of a stack, leaving the others', () => {
    const { s, t } = setup();
    const stacked = ownUnits(s, t).filter((u) => u.stack >= 2 && destination(s, t, u.unit, u.at));
    // The second unit listed in its square, if there is one.
    const pick = stacked.find((u) => unitsInSquare(s, t, u.at[0], u.at[1]).findIndex((e) => s.peek(SL + e.slot + 180) === u.unit) >= 1) ?? stacked[0]!;
    const others = unitsInSquare(s, t, pick.at[0], pick.at[1]).map((e) => s.peek(SL + e.slot + 180)).filter((u) => u !== pick.unit);
    const { to, path } = destination(s, t, pick.unit, pick.at)!;
    play(s, t, [{ kind: 'move', unit: pick.unit, at: pick.at, path }]);
    expect(pos(s, pick.unit)).toEqual(to);
    for (const o of others) expect(pos(s, o)).toEqual(pick.at);
  });

  it('gives a unit next to an enemy its attack order', () => {
    const { s, t } = setup();
    let found: { unit: number; at: [number, number]; target: [number, number] } | undefined;
    for (const u of ownUnits(s, t)) {
      for (let dy = -1; dy <= 1 && !found; dy++) for (let dx = -1; dx <= 1; dx++) {
        const x = u.at[0] + dx, y = u.at[1] + dy;
        if ((dx || dy) && unitsInSquare(s, t, x, y).some((e) => e.side === 0)) { found = { unit: u.unit, at: u.at, target: [x, y] }; break; }
      }
      if (found) break;
    }
    if (!found) {
      // No contact at the start of this movement: put a Highlord unit next to one.
      const u = ownUnits(s, t)[0]!;
      const hl = Array.from({ length: 180 }, (_, slot) => slot).find((slot) => s.peek(SL + slot) !== 255 && s.peek(UD + slot * 4) <= 69)!;
      for (let dy = -1; dy <= 1 && !found; dy++) for (let dx = -1; dx <= 1; dx++) {
        const x = u.at[0] + dx, y = u.at[1] + dy;
        if ((!dx && !dy) || unitsInSquare(s, t, x, y).length || ![0, 1, 2].includes(terrainAt(s, x, y))) continue;
        removeUnit(s, t, 0, hl);
        placeUnit(s, t, 0, hl, x, y);
        found = { unit: u.unit, at: u.at, target: [x, y] };
        break;
      }
    }
    if (!found) throw new Error('could not set up a contact');
    play(s, t, [{ kind: 'attack', unit: found.unit, at: found.at, target: found.target }]);
    expect([readUnit(s, found.unit).targetX, readUnit(s, found.unit).targetY]).toEqual(found.target);
  });
});

describe.skipIf(!have)('shipping', () => {
  it('loads a unit onto a fleet, sails, and unloads it on the chosen square, all in one phase', () => {
    const { s, t } = setup();
    // A fleet with a big unit within a square of it.
    let found: { fleet: number; at: [number, number]; cargo: number; cargoAt: [number, number] } | undefined;
    for (let slot = 0; slot < 180 && !found; slot++) {
      const f = s.peek(SL + slot + 180);
      if (f === 255 || readUnit(s, f).type !== UnitType.Fleet) continue;
      const at = pos(s, f);
      if (at[0] > 69) continue;
      for (const u of ownUnits(s, t)) {
        const ty = readUnit(s, u.unit).type;
        if ((ty === UnitType.Infantry || ty === UnitType.Cavalry) && Math.max(Math.abs(u.at[0] - at[0]), Math.abs(u.at[1] - at[1])) <= 1) {
          found = { fleet: f, at, cargo: u.unit, cargoAt: u.at };
          break;
        }
      }
    }
    expect(found).toBeDefined();
    const { fleet, at, cargo } = found!;
    // Where to: a square the fleet can end on, 2 or more away, with land beside it the unit could stand on.
    const r = reach(s, t, moverOf(s, fleet), at[0], at[1], readUnit(s, fleet).op);
    const land = moverOf(s, cargo);
    let plan: { to: [number, number]; drop: [number, number]; path: number[] } | undefined;
    for (let y = 0; y <= t.maxY && !plan; y++) for (let x = 0; x <= t.maxX && !plan; x++) {
      if (!r.canEnd(x, y) || Math.max(Math.abs(x - at[0]), Math.abs(y - at[1])) < 2) continue;
      for (let dy = -1; dy <= 1 && !plan; dy++) for (let dx = -1; dx <= 1; dx++) {
        const q: [number, number] = [x + dx, y + dy];
        if ((!dx && !dy) || unitsInSquare(s, t, q[0], q[1]).length) continue;
        if (canStand(s, t, land, q[0], q[1])) { plan = { to: [x, y], drop: q, path: r.path(x, y)! }; break; }
      }
    }
    expect(plan).toBeDefined();
    const result = play(s, t, [{ kind: 'ship', unit: fleet, at, cargo: [cargo], path: plan!.path, drop: [{ unit: cargo, at: plan!.drop }] }]);
    expect(result.ended).toBe(true);
    expect(pos(s, fleet)).toEqual(plan!.to);
    expect(pos(s, cargo)).toEqual(plan!.drop);
    // No more loading questions than units the game can offer (it offers them in turn, and
    // once one comes round again, it has offered them all), and into the transport menu only
    // to load and to unload.
    let around = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) around += unitsInSquare(s, t, at[0] + dx, at[1] + dy).length;
    expect(result.titles.filter((x) => x === 'LOAD UNIT?').length).toBeLessThanOrEqual(around + 1);
    expect(result.titles.filter((x, i) => x === 'TRANSPORT' && result.titles[i - 1] !== 'TRANSPORT').length).toBe(2);
  });

  it('a full trip: lands its unit, then sails back with the movement points left (`after`)', () => {
    const { s, t } = setup();
    let found: { fleet: number; at: [number, number]; cargo: number } | undefined;
    for (let slot = 0; slot < 180 && !found; slot++) {
      const f = s.peek(SL + slot + 180);
      if (f === 255 || readUnit(s, f).type !== UnitType.Fleet || pos(s, f)[0] > 69) continue;
      const at = pos(s, f);
      const near = ownUnits(s, t).find((u) => [UnitType.Infantry, UnitType.Cavalry].includes(readUnit(s, u.unit).type) && Math.max(Math.abs(u.at[0] - at[0]), Math.abs(u.at[1] - at[1])) <= 1);
      if (near) found = { fleet: f, at, cargo: near.unit };
    }
    expect(found).toBeDefined();
    const { fleet, at, cargo } = found!;
    const r = reach(s, t, moverOf(s, fleet), at[0], at[1], readUnit(s, fleet).op);
    const land = moverOf(s, cargo);
    // A landing 2 or more away that leaves the movement points to sail back to the start.
    let plan: { to: [number, number]; drop: [number, number]; path: number[]; after: number[] } | undefined;
    for (let y = 0; y <= t.maxY && !plan; y++) for (let x = 0; x <= t.maxX && !plan; x++) {
      if (!r.canEnd(x, y) || Math.max(Math.abs(x - at[0]), Math.abs(y - at[1])) < 2) continue;
      const back = reach(s, t, moverOf(s, fleet), x, y, r.opLeft(x, y));
      if (!back.canEnd(at[0], at[1])) continue;
      for (let dy = -1; dy <= 1 && !plan; dy++) for (let dx = -1; dx <= 1; dx++) {
        const q: [number, number] = [x + dx, y + dy];
        if ((!dx && !dy) || unitsInSquare(s, t, q[0], q[1]).length) continue;
        if (canStand(s, t, land, q[0], q[1])) { plan = { to: [x, y], drop: q, path: r.path(x, y)!, after: back.path(at[0], at[1])! }; break; }
      }
    }
    expect(plan).toBeDefined();
    const result = play(s, t, [{ kind: 'ship', unit: fleet, at, cargo: [cargo], path: plan!.path, drop: [{ unit: cargo, at: plan!.drop }], after: plan!.after }]);
    expect(result.ended).toBe(true);
    expect(pos(s, cargo)).toEqual(plan!.drop);
    expect(pos(s, fleet)).toEqual(at);
  });

  it('a pickup on the way (`before`): the fleet sails to its unit, loads it, sails on and lands it', () => {
    const { s, t } = setup();
    let found: { fleet: number; at: [number, number]; cargo: number } | undefined;
    for (let slot = 0; slot < 180 && !found; slot++) {
      const f = s.peek(SL + slot + 180);
      if (f === 255 || readUnit(s, f).type !== UnitType.Fleet || pos(s, f)[0] > 69) continue;
      const at = pos(s, f);
      const near = ownUnits(s, t).find((u) => [UnitType.Infantry, UnitType.Cavalry].includes(readUnit(s, u.unit).type) && Math.max(Math.abs(u.at[0] - at[0]), Math.abs(u.at[1] - at[1])) <= 1);
      if (near) found = { fleet: f, at, cargo: near.unit };
    }
    const { fleet, at, cargo } = found!;
    const r = reach(s, t, moverOf(s, fleet), at[0], at[1], readUnit(s, fleet).op);
    const land = moverOf(s, cargo);
    // A landing 2 or more away, with the movement points to have come from there first.
    let plan: { to: [number, number]; drop: [number, number]; path: number[]; before: number[] } | undefined;
    for (let y = 0; y <= t.maxY && !plan; y++) for (let x = 0; x <= t.maxX && !plan; x++) {
      if (!r.canEnd(x, y) || Math.max(Math.abs(x - at[0]), Math.abs(y - at[1])) < 2) continue;
      const back = reach(s, t, moverOf(s, fleet), x, y, r.opLeft(x, y));
      if (!back.canEnd(at[0], at[1])) continue;
      for (let dy = -1; dy <= 1 && !plan; dy++) for (let dx = -1; dx <= 1; dx++) {
        const q: [number, number] = [x + dx, y + dy];
        if ((!dx && !dy) || unitsInSquare(s, t, q[0], q[1]).length) continue;
        if (canStand(s, t, land, q[0], q[1])) { plan = { to: [x, y], drop: q, path: r.path(x, y)!, before: back.path(at[0], at[1])! }; break; }
      }
    }
    expect(plan).toBeDefined();
    // The fleet starts out at the landing's sea square: it sails to its unit first.
    const slot = s.peek(unitArray(7) + fleet);
    removeUnit(s, t, WHITESTONE, slot);
    placeUnit(s, t, WHITESTONE, slot, plan!.to[0], plan!.to[1]);
    const result = play(s, t, [{ kind: 'ship', unit: fleet, at: plan!.to, cargo: [cargo], before: plan!.before, path: plan!.path, drop: [{ unit: cargo, at: plan!.drop }] }]);
    expect(result.ended).toBe(true);
    expect(pos(s, cargo)).toEqual(plan!.drop);
    expect(pos(s, fleet)).toEqual(plan!.to);
  });

  it('a pickup cut short (an enemy patrol stops the fleet on the way): no LOAD, and the phase still ends', () => {
    // (A campaign game stalled so, pressing LOAD forever: the game said CANNOT LOAD!!, the
    // cargo still squares away. Module D ends a fleet's move when an enemy fleet on patrol
    // is next to it: movement-steps.md, patrolNearby.)
    const { s, t } = setup();
    // (The Highlord has no fleet in this save: one of its units becomes one.)
    let enemy = -1;
    for (let hs = 0; hs < 180 && enemy < 0; hs++) if (s.peek(SL + hs) !== 255) enemy = hs;
    const sea = (x: number, y: number) => [10, 11].includes(terrainAt(s, x, y)) && !unitsInSquare(s, t, x, y).length;
    // A fleet with a unit beside it, and a sea square `to` 3 or more steps away, to start
    // from and sail back (`before`); after its first step, an enemy fleet on patrol is next
    // to it (on a sea square two from `to`).
    let found: { fleet: number; cargo: number; to: [number, number]; before: number[]; first: [number, number]; patrolAt: [number, number] } | undefined;
    for (let slot = 0; slot < 180 && !found; slot++) {
      const f = s.peek(SL + slot + 180);
      if (f === 255 || readUnit(s, f).type !== UnitType.Fleet || pos(s, f)[0] > 69) continue;
      const at = pos(s, f);
      const near = ownUnits(s, t).find((u) => [UnitType.Infantry, UnitType.Cavalry].includes(readUnit(s, u.unit).type) && Math.max(Math.abs(u.at[0] - at[0]), Math.abs(u.at[1] - at[1])) <= 1);
      if (!near) continue;
      const r = reach(s, t, moverOf(s, f), at[0], at[1], readUnit(s, f).op);
      for (let y = 0; y <= t.maxY && !found; y++) for (let x = 0; x <= t.maxX && !found; x++) {
        const path = r.path(x, y);
        if (x < 3 || y < 3 || x > t.maxX - 3 || y > t.maxY - 3 || !r.canEnd(x, y) || !path || path.length < 3) continue;
        const before = reach(s, t, moverOf(s, f), x, y, readUnit(s, f).op).path(at[0], at[1]);
        if (!before || before.length < 2) continue;
        const [dx, dy] = directionOffset(s, before[0]!);
        const first: [number, number] = [x + dx, y + dy];
        for (let ey = first[1] - 1; ey <= first[1] + 1 && !found; ey++) for (let ex = first[0] - 1; ex <= first[0] + 1 && !found; ex++) {
          if (Math.max(Math.abs(ex - x), Math.abs(ey - y)) < 2 || !sea(ex, ey)) continue;
          found = { fleet: f, cargo: near.unit, to: [x, y], before, first, patrolAt: [ex, ey] };
        }
      }
    }
    expect(found).toBeDefined();
    const { fleet, cargo, to, before, first, patrolAt } = found!;
    const slot = s.peek(unitArray(7) + fleet);
    removeUnit(s, t, WHITESTONE, slot);
    placeUnit(s, t, WHITESTONE, slot, to[0], to[1]);
    removeUnit(s, t, 0 as Side, enemy);
    placeUnit(s, t, 0 as Side, enemy, patrolAt[0], patrolAt[1]);
    const eu = readUnit(s, s.peek(SL + enemy)); eu.type = UnitType.Fleet; eu.patrol = 1;
    writeUnit(s, s.peek(SL + enemy), eu);
    const result = play(s, t, [{ kind: 'ship', unit: fleet, at: to, cargo: [cargo], before, path: [], drop: [] }]);
    expect(result.ended).toBe(true);
    expect(pos(s, fleet)).toEqual(first);
    expect(result.titles).not.toContain('TRANSPORT');
  });

  it('sails a fleet and puts it on patrol (PATROL on its menu, once: it toggles)', () => {
    const { s, t } = setup();
    let fleet = -1;
    for (let slot = 0; slot < 180 && fleet < 0; slot++) {
      const f = s.peek(SL + slot + 180);
      if (f !== 255 && readUnit(s, f).type === UnitType.Fleet && pos(s, f)[0] <= 69 && readUnit(s, f).op >= 3) fleet = f;
    }
    expect(fleet).toBeGreaterThanOrEqual(0);
    const at = pos(s, fleet);
    expect(readUnit(s, fleet).patrol).toBe(0);
    const r = reach(s, t, moverOf(s, fleet), at[0], at[1], readUnit(s, fleet).op);
    let to: [number, number] | undefined;
    for (let y = 0; y <= t.maxY && !to; y++) for (let x = 0; x <= t.maxX && !to; x++) {
      if (r.canEnd(x, y) && Math.max(Math.abs(x - at[0]), Math.abs(y - at[1])) >= 2) to = [x, y];
    }
    const result = play(s, t, [{ kind: 'move', unit: fleet, at, path: r.path(to![0], to![1])!, patrol: true }]);
    expect(result.ended).toBe(true);
    expect(pos(s, fleet)).toEqual(to);
    expect(readUnit(s, fleet).patrol).toBe(1);
  });

  it('puts a fleet already in place on patrol without moving it, and leaves one on patrol so', () => {
    const { s, t } = setup();
    const fleets: number[] = [];
    for (let slot = 0; slot < 180; slot++) {
      const f = s.peek(SL + slot + 180);
      if (f !== 255 && readUnit(s, f).type === UnitType.Fleet && pos(s, f)[0] <= 69) fleets.push(f);
    }
    expect(fleets.length).toBeGreaterThanOrEqual(2);
    const [a, b] = fleets as [number, number];
    const ub = readUnit(s, b); ub.patrol = 1;
    writeUnit(s, b, ub);
    const result = play(s, t, [{ kind: 'move', unit: a, at: pos(s, a), path: [], patrol: true }, { kind: 'move', unit: b, at: pos(s, b), path: [], patrol: true }]);
    expect(result.ended).toBe(true);
    expect(readUnit(s, a).patrol).toBe(1);
    expect(readUnit(s, b).patrol).toBe(1);
  });

  it('a move the game refuses (a fleet in the Maelstrom gets no direction prompt) is given up, and the phase still ends', () => {
    const { s, t } = setup();
    let fleet = -1;
    for (let slot = 0; slot < 180 && fleet < 0; slot++) {
      const f = s.peek(SL + slot + 180);
      if (f !== 255 && readUnit(s, f).type === UnitType.Fleet && pos(s, f)[0] <= 69) fleet = f;
    }
    let deep: [number, number] | undefined;
    for (let y = 0; y <= t.maxY && !deep; y++) for (let x = 0; x <= t.maxX && !deep; x++) if (terrainAt(s, x, y) === 12 && terrainAt(s, x + 1, y) === 12) deep = [x, y];
    const slot = s.peek(unitArray(7) + fleet);
    removeUnit(s, t, WHITESTONE, slot);
    placeUnit(s, t, WHITESTONE, slot, deep![0], deep![1]);
    const result = play(s, t, [{ kind: 'move', unit: fleet, at: deep!, path: [3], patrol: true }]);
    expect(result.ended).toBe(true);
    expect(pos(s, fleet)).toEqual(deep);
    expect(readUnit(s, fleet).patrol).toBe(1);
  });

  it('where nothing can be unloaded (open sea), it gives up after a try and the phase still ends', () => {
    const { s, t } = setup();
    let found: { fleet: number; at: [number, number]; cargo: number } | undefined;
    for (let slot = 0; slot < 180 && !found; slot++) {
      const f = s.peek(SL + slot + 180);
      if (f === 255 || readUnit(s, f).type !== UnitType.Fleet) continue;
      const at = pos(s, f);
      if (at[0] > 69) continue;
      const u = ownUnits(s, t).find((o) => [UnitType.Infantry, UnitType.Cavalry].includes(readUnit(s, o.unit).type)
        && Math.max(Math.abs(o.at[0] - at[0]), Math.abs(o.at[1] - at[1])) <= 1);
      if (u) found = { fleet: f, at, cargo: u.unit };
    }
    const { fleet, at, cargo } = found!;
    const r = reach(s, t, moverOf(s, fleet), at[0], at[1], readUnit(s, fleet).op);
    const land = moverOf(s, cargo);
    // A square with no square beside it the unit could stand on.
    let sea: [number, number] | undefined;
    for (let y = 0; y <= t.maxY && !sea; y++) for (let x = 0; x <= t.maxX && !sea; x++) {
      if (!r.canEnd(x, y)) continue;
      let any = false;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && canStand(s, t, land, x + dx, y + dy)) any = true;
      if (!any) sea = [x, y];
    }
    expect(sea).toBeDefined();
    const result = play(s, t, [{ kind: 'ship', unit: fleet, at, cargo: [cargo], path: r.path(sea![0], sea![1])!, drop: [{ unit: cargo, at: [sea![0] + 1, sea![1]] }] }]);
    expect(result.ended).toBe(true);
  });

  /** Makes `unit` a wizard where it stands (its type, side array and map icon). */
  function makeWizard(s: StateBlock, unit: number) {
    const u = readUnit(s, unit);
    u.type = UnitType.Wizard;
    writeUnit(s, unit, u);
    s.poke(unitArray(6) + unit, UnitType.Wizard * 3 + WHITESTONE);
    const p = UD + (s.peek(unitArray(7) + unit) + WHITESTONE * 180) * 4;
    s.poke(p + 2, 64 + iconOf(UnitType.Wizard) + 17 * WHITESTONE);
  }
  const giveOrb = (s: StateBlock, unit: number) => { const u = readUnit(s, unit); u.item = 2; writeUnit(s, unit, u); };
  const itemOf = (s: StateBlock, unit: number) => readUnit(s, unit).item;
  const dist = (a: [number, number], b: [number, number]) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
  const foot = (s: StateBlock, unit: number) => [UnitType.Infantry, UnitType.Cavalry].includes(readUnit(s, unit).type) && itemOf(s, unit) === 0;

  it('ITEM: a unit hands its orb to one of ours within 4 squares', () => {
    const { s, t } = setup();
    const own = ownUnits(s, t).filter((u) => foot(s, u.unit));
    const [a, b] = own.flatMap((a) => own.filter((b) => b.unit !== a.unit && dist(a.at, b.at) >= 2 && dist(a.at, b.at) <= 4).map((b) => [a, b] as const))
      .find(([a, b]) => { giveOrb(s, a.unit); const p = planItemMove({ s, t, viewer: WHITESTONE, request: { from: a.unit, to: b.unit }, wizards: [] });
        const u = readUnit(s, a.unit); u.item = 0; writeUnit(s, a.unit, u); return 'intents' in p; })!;
    giveOrb(s, a.unit);
    const plan = planItemMove({ s, t, viewer: WHITESTONE, request: { from: a.unit, to: b.unit }, wizards: [] });
    expect(plan).toEqual({ intents: [{ kind: 'item', unit: a.unit, at: a.at, to: b.unit }] });
    const r = play(s, t, 'intents' in plan ? plan.intents : []);
    expect(itemOf(s, a.unit)).toBe(0);
    expect(itemOf(s, b.unit)).toBe(2);
    expect(r.titles).toContain('TRANSFER TO UNIT?');
    expect(r.ended).toBe(true);
  });

  it('ITEM by wizard: a wizard fetches the orb, takes it 4 squares or less from the unit to have it, hands it over, and goes home', () => {
    const { s, t } = setup();
    const own = ownUnits(s, t).filter((u) => foot(s, u.unit));
    let found: { a: (typeof own)[number]; b: (typeof own)[number]; w: (typeof own)[number]; intents: Intent[] } | undefined;
    for (const w of own) {
      makeWizard(s, w.unit);
      for (const a of own) for (const b of own) {
        if (found || new Set([a.unit, b.unit, w.unit]).size < 3 || dist(a.at, b.at) < 8 || dist(w.at, a.at) < 6) continue;
        giveOrb(s, a.unit);
        const plan = planItemMove({ s, t, viewer: WHITESTONE, request: { from: a.unit, to: b.unit }, wizards: [{ unit: w.unit, at: w.at }] });
        if ('intents' in plan) found = { a, b, w, intents: plan.intents };
        else { const u = readUnit(s, a.unit); u.item = 0; writeUnit(s, a.unit, u); }
      }
      if (found) break;
      const u = readUnit(s, w.unit); u.type = UnitType.Infantry; writeUnit(s, w.unit, u); // (back, for this test's search)
    }
    expect(found).toBeDefined();
    const { a, b, w, intents } = found!;
    const r = play(s, t, intents);
    expect(itemOf(s, a.unit)).toBe(0);
    expect(itemOf(s, b.unit)).toBe(2);
    expect(itemOf(s, w.unit)).toBe(0);
    expect(pos(s, w.unit)).toEqual(w.at);
    expect(r.ended).toBe(true);
  });
});
