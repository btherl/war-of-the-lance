// Fleet awareness: where the enemy's fleets are and what they are
// doing, as a player watching the Highlord's moves would know it. A fleet's main work is
// transport: a land unit vanishing next to a fleet has gone aboard (it is loaded, and
// headed somewhere); one appearing next to it has landed. Fleets that appear from nowhere
// (Sanction's, when it joins) are newcomers.

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame } from '../test-support/original-game';
import { countryAt, Terrain, terrainAt } from '../engine/state/map';
import { nationStatus, NationStatus } from '../engine/state/nations';
import { TU } from '../engine/state/block';
import { UnitType } from '../engine/state/units';
import { unitArray } from '../engine/state/block';
import { emptyBoard, HIGHLORD, NERAKA, put, WHITESTONE } from './test-board';
import { FleetWatch, landingThreats } from './fleet-watch';
import { placeUnit, removeUnit } from '../engine/foundations';

const have = !!loadOriginalDisks() && haveOriginalGame('whitestoneMoving');
const KOTHAS = 8;

describe.skipIf(!have)('watching the enemy fleets', () => {
  it('a land unit vanishing next to a fleet: the fleet is loaded, and its track shows where it went; a unit appearing next to it: unloaded', () => {
    const { s, t } = emptyBoard();
    const land = (x: number, y: number) => x >= 0 && y >= 0 && x <= t.maxX && y <= t.maxY && ![Terrain.Coast, Terrain.Sea, Terrain.Maelstrom, Terrain.River].includes(terrainAt(s, x, y));
    // A sea square with land beside it, and another sea square further off.
    let a: [number, number] | undefined, l: [number, number] | undefined;
    for (let y = 8; y <= 40 && !a; y++) for (let x = 5; x <= 60 && !a; x++) {
      if (terrainAt(s, x, y) !== Terrain.Sea) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!l && land(x + dx!, y + dy!)) { a = [x, y]; l = [x + dx!, y + dy!]; }
    }
    let b: [number, number] | undefined;
    for (let y = 0; y <= t.maxY && !b; y++) for (let x = 0; x <= t.maxX && !b; x++) {
      if (terrainAt(s, x, y) === Terrain.Sea && Math.max(Math.abs(x - a![0]), Math.abs(y - a![1])) >= 4) {
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!b && land(x + dx!, y + dy!)) b = [x, y];
      }
    }
    const fleet = put(s, t, HIGHLORD, 40, a![0], a![1], UnitType.Fleet, KOTHAS, { troops: 20, quality: 5 });
    const foot = put(s, t, HIGHLORD, 41, l![0], l![1], UnitType.Infantry, NERAKA, { troops: 150 });
    const watch = new FleetWatch(WHITESTONE);
    watch.update(s, t, 8);
    expect(watch.fleets()).toHaveLength(1);
    expect(watch.fleets()[0]!.loaded).toBe(false);

    // The Highlord's turn: the infantry goes aboard, and the fleet sails.
    removeUnit(s, t, HIGHLORD, s.peek(unitArray(7) + foot));
    removeUnit(s, t, HIGHLORD, s.peek(unitArray(7) + fleet));
    placeUnit(s, t, HIGHLORD, s.peek(unitArray(7) + fleet), b![0], b![1]);
    watch.update(s, t, 9);
    const [f] = watch.fleets();
    expect(f!.at).toEqual(b);
    expect(f!.loaded).toBe(true);
    expect(f!.cargo).toEqual([UnitType.Infantry]);
    expect(f!.track.map((p) => p.at)).toEqual([a, b]);

    // It lands the unit beside it.
    const next = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => [b![0] + dx!, b![1] + dy!] as [number, number]).find(([x, y]) => land(x, y))!;
    placeUnit(s, t, HIGHLORD, s.peek(unitArray(7) + foot), next[0], next[1]);
    watch.update(s, t, 10);
    expect(watch.fleets()[0]!.loaded).toBe(false);
  });

  it('a fleet appearing after the first look is a newcomer (new allies, reinforcements)', () => {
    const { s, t } = emptyBoard();
    const watch = new FleetWatch(WHITESTONE);
    put(s, t, HIGHLORD, 40, 58, 12, UnitType.Fleet, KOTHAS, { troops: 20 });
    watch.update(s, t, 8);
    expect(watch.fleets()[0]!.newcomer).toBe(false);
    put(s, t, HIGHLORD, 41, 60, 14, UnitType.Fleet, 17, { troops: 20 });
    watch.update(s, t, 12);
    const newcomer = watch.fleets().find((f) => f.at[0] === 60 && f.at[1] === 14)!;
    expect(newcomer.newcomer).toBe(true);
    expect(newcomer.firstSeen).toBe(12);
  });

  it("Whitestone's own fleets are not watched", () => {
    const { s, t } = emptyBoard();
    put(s, t, WHITESTONE, 40, 58, 12, UnitType.Fleet, 10, { troops: 20 });
    const watch = new FleetWatch(WHITESTONE);
    watch.update(s, t, 8);
    expect(watch.fleets()).toEqual([]);
  });

  it("a loaded fleet threatens landings on the shores of Whitestone's allies it could reach, not on a neutral's", () => {
    const { s, t } = emptyBoard();
    // A coast square beside a Whitestone ally's land.
    let a: [number, number] | undefined, l: [number, number] | undefined;
    for (let y = 0; y <= t.maxY && !a; y++) for (let x = 0; x <= t.maxX && !a; x++) {
      if (terrainAt(s, x, y) !== Terrain.Coast) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const q: [number, number] = [x + dx!, y + dy!];
        if (a || q[0] < 0 || q[1] < 0 || q[0] > t.maxX || q[1] > t.maxY) continue;
        const c = countryAt(s, q[0], q[1]);
        if (c < 25 && nationStatus(s, c) === NationStatus.AlliedWhitestone && terrainAt(s, q[0], q[1]) === Terrain.Grassland) { a = [x, y]; l = q; }
      }
    }
    put(s, t, HIGHLORD, 40, a![0], a![1], UnitType.Fleet, KOTHAS, { troops: 20 });
    const watch = new FleetWatch(WHITESTONE);
    watch.update(s, t, 8);
    const threats = landingThreats(s, t, WHITESTONE, watch.fleets()[0]!);
    expect(threats).toContainEqual(l);
    for (const q of threats) expect(nationStatus(s, countryAt(s, q[0], q[1]))).toBe(NationStatus.AlliedWhitestone);
    // The same shore, neutral: no landing there.
    const c = countryAt(s, l![0], l![1]);
    s.poke(TU + 607 + c, NationStatus.Neutral * 50);
    expect(landingThreats(s, t, WHITESTONE, watch.fleets()[0]!)).not.toContainEqual(l);
  });

  it('a unit vanishing beside one of ours may have died in battle: no boarding; two units boarding a stack of fleets fill two fleets', () => {
    const { s, t } = emptyBoard();
    const land = (x: number, y: number) => x >= 0 && y >= 0 && x <= t.maxX && y <= t.maxY && ![Terrain.Coast, Terrain.Sea, Terrain.Maelstrom, Terrain.River].includes(terrainAt(s, x, y));
    // A coast square with two land squares beside it.
    let a: [number, number] | undefined, ls: [number, number][] = [];
    for (let y = 5; y <= 40 && !a; y++) for (let x = 5; x <= 60 && !a; x++) {
      if (terrainAt(s, x, y) !== Terrain.Coast) continue;
      ls = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => [x + dx!, y + dy!] as [number, number]).filter(([qx, qy]) => land(qx, qy));
      if (ls.length >= 2) a = [x, y];
    }
    const f1 = put(s, t, HIGHLORD, 40, a![0], a![1], UnitType.Fleet, KOTHAS, { troops: 20 });
    const f2 = put(s, t, HIGHLORD, 41, a![0], a![1], UnitType.Fleet, KOTHAS, { troops: 20 });
    const u1 = put(s, t, HIGHLORD, 42, ls[0]![0], ls[0]![1], UnitType.Infantry, NERAKA, { troops: 150 });
    const u2 = put(s, t, HIGHLORD, 43, ls[1]![0], ls[1]![1], UnitType.Infantry, NERAKA, { troops: 150 });
    const watch = new FleetWatch(WHITESTONE);
    watch.update(s, t, 8);
    removeUnit(s, t, HIGHLORD, s.peek(unitArray(7) + u1));
    removeUnit(s, t, HIGHLORD, s.peek(unitArray(7) + u2));
    watch.update(s, t, 9);
    const byKey = new Map(watch.fleets().map((f) => [f.key, f]));
    expect(byKey.get(f1)!.cargo).toEqual([UnitType.Infantry]);
    expect(byKey.get(f2)!.cargo).toEqual([UnitType.Infantry]);

    // Another, beside a Whitestone unit, vanishes: perhaps killed, so not counted.
    const { s: s2, t: t2 } = emptyBoard();
    put(s2, t2, HIGHLORD, 40, a![0], a![1], UnitType.Fleet, KOTHAS, { troops: 20 });
    const v = put(s2, t2, HIGHLORD, 42, ls[0]![0], ls[0]![1], UnitType.Infantry, NERAKA, { troops: 150 });
    const next = [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => [ls[0]![0] + dx!, ls[0]![1] + dy!] as [number, number])
      .find(([x, y]) => land(x, y))!;
    put(s2, t2, WHITESTONE, 40, next[0], next[1], UnitType.Infantry, 19, { troops: 150 });
    const w2 = new FleetWatch(WHITESTONE);
    w2.update(s2, t2, 8);
    removeUnit(s2, t2, HIGHLORD, s2.peek(unitArray(7) + v));
    w2.update(s2, t2, 9);
    expect(w2.fleets()[0]!.loaded).toBe(false);
  });

  it('a leader vanishing beside an empty fleet does not load it (alone it is not troops)', () => {
    const { s, t } = emptyBoard();
    const land = (x: number, y: number) => x >= 0 && y >= 0 && x <= t.maxX && y <= t.maxY && ![Terrain.Coast, Terrain.Sea, Terrain.Maelstrom, Terrain.River].includes(terrainAt(s, x, y));
    let a: [number, number] | undefined, l: [number, number] | undefined;
    for (let y = 5; y <= 40 && !a; y++) for (let x = 5; x <= 60 && !a; x++) {
      if (terrainAt(s, x, y) !== Terrain.Coast) continue;
      const q = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => [x + dx!, y + dy!] as [number, number]).find(([qx, qy]) => land(qx, qy));
      if (q) { a = [x, y]; l = q; }
    }
    put(s, t, HIGHLORD, 40, a![0], a![1], UnitType.Fleet, KOTHAS, { troops: 20 });
    const leader = put(s, t, HIGHLORD, 41, l![0], l![1], UnitType.Leader, NERAKA);
    const watch = new FleetWatch(WHITESTONE);
    watch.update(s, t, 8);
    removeUnit(s, t, HIGHLORD, s.peek(unitArray(7) + leader));
    watch.update(s, t, 9);
    expect(watch.fleets()[0]!.loaded).toBe(false);
  });

  it("a fleet first seen as Kothas or Mithas joins the Highlord is assumed carrying (the minotaurs board on their islands, unseen); other newcomers are not", () => {
    const { s, t } = emptyBoard();
    const MITHAS = 11;
    s.poke(TU + 607 + MITHAS, NationStatus.Neutral * 50);
    const watch = new FleetWatch(WHITESTONE);
    watch.update(s, t, 8);
    s.poke(TU + 607 + MITHAS, NationStatus.AlliedHighlord * 50);
    put(s, t, HIGHLORD, 40, 58, 12, UnitType.Fleet, MITHAS, { troops: 20 });
    watch.update(s, t, 9);
    expect(watch.fleets()[0]!.loaded).toBe(true);
    // The next newcomer, a turn later, is not.
    put(s, t, HIGHLORD, 41, 60, 14, UnitType.Fleet, MITHAS, { troops: 20 });
    watch.update(s, t, 10);
    expect(watch.fleets().find((f) => f.at[0] === 60)!.loaded).toBe(false);
  });
});
