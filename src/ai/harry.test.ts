// Safe harrying (docs/whitestone-strategy.md, priority 4 and section 8): attack enemy
// units near the base at good odds, only where the harriers could get away again and
// would not be cut off or overwhelmed next turn. Scenarios on the corridor by the base's
// fortified city (38, 12), two strong harriers in the city.

import { describe, expect, it } from 'vitest';
import { quickRun } from '../test-support/slow';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame } from '../test-support/original-game';
import { countryAt, NO_COUNTRY, Terrain, terrainAt } from '../engine/state/map';
import { readUnit, UnitType } from '../engine/state/units';
import type { StateBlock } from '../engine/state/block';
import { BLODE, emptyBoard, HIGHLORD, NERAKA, put, WHITESTONE } from './test-board';
import type { KnownEnemy } from './threat-map';
import { reach } from './reach';
import { DEFAULT_HARRY, type HarryParams, hasRoom, planHarry, planWithdrawal, seriousAttention } from './harry';
import { rndFrom } from '../site/simulate';
import type { MapTablesApi as MapTables } from '../engine/api';

const have = !!loadOriginalDisks() && haveOriginalGame('whitestoneMoving');
const CITY: [number, number] = [38, 12];
const SOLANTHUS = 19;
const ownBaseOp = () => 5;

/** Open, unowned squares `d` from the city that infantry from the city can reach next to (in 4 OP). */
function openAt(s: StateBlock, t: MapTables, d: number): [number, number][] {
  const walk = reach(s, t, { side: WHITESTONE, unit: 255, type: UnitType.Infantry, nation: SOLANTHUS, carrying: false }, CITY[0], CITY[1], 4);
  const out: [number, number][] = [];
  for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) {
    if (Math.max(Math.abs(x - CITY[0]), Math.abs(y - CITY[1])) !== d) continue;
    if (![Terrain.Grassland, Terrain.Steppe].includes(terrainAt(s, x, y)) || countryAt(s, x, y) !== NO_COUNTRY) continue;
    let nextTo = false;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && walk.canEnd(x + dx, y + dy)) nextTo = true;
    if (nextTo) out.push([x, y]);
  }
  return out;
}

/** Two strong harriers in the city, with 5 OP. */
function harriers(s: StateBlock, t: MapTables): number[] {
  return [40, 41].map((slot) => put(s, t, WHITESTONE, slot, CITY[0], CITY[1], UnitType.Infantry, SOLANTHUS, { troops: 220, quality: 4, op: 5 }));
}

function enemy(s: StateBlock, t: MapTables, slot: number, at: [number, number], type: UnitType, troops: number, op: number, quality = 3): KnownEnemy {
  const unit = put(s, t, HIGHLORD, slot, at[0], at[1], type, NERAKA, { troops, quality });
  return { unit, x: at[0], y: at[1], op, strength: type === UnitType.Dragon ? troops * 200 : troops * Math.max(1, readUnit(s, unit).quality) };
}

describe.skipIf(!have)('safe harrying', () => {
  it('harries a weak, lone target at good odds, from squares next to it', () => {
    const { s, t } = emptyBoard();
    const units = harriers(s, t);
    const target = openAt(s, t, 3)[0]!;
    const enemies = [enemy(s, t, 40, target, UnitType.Infantry, 120, 4, 2)];
    const plans = planHarry({ s, t, viewer: WHITESTONE, units, enemies, havens: [CITY], ownBaseOp, rnd: rndFrom(1) });
    expect(plans).toHaveLength(1);
    const [p] = plans;
    expect(p!.target).toEqual(target);
    expect(p!.odds).toBeGreaterThanOrEqual(150);
    expect(p!.attackers.length).toBeGreaterThan(0);
    for (const m of p!.attackers) expect(Math.max(Math.abs(m.to[0] - target[0]), Math.abs(m.to[1] - target[1]))).toBe(1);
  });

  it('a skirmish under LIGHT orders costs the attackers less than a HEAVY attack', () => {
    const { s, t } = emptyBoard();
    const units = harriers(s, t);
    const target = openAt(s, t, 3)[0]!;
    const enemies = [enemy(s, t, 40, target, UnitType.Infantry, 250, 4, 2)];
    const plan = (attOrder: number) => planHarry({ s, t, viewer: WHITESTONE, units, enemies, havens: [CITY], ownBaseOp, rnd: rndFrom(1),
      params: { ...DEFAULT_HARRY, minOdds: 100, attOrder } })[0]!;
    expect(plan(1).ownLoss).toBeLessThan(plan(2).ownLoss);
  });

  it('a hunt (safe: false) ignores the escape and the danger, and judged by victory points goes for a lone dragon stack', () => {
    const { s, t } = emptyBoard();
    const units = harriers(s, t);
    const target = openAt(s, t, 3)[0]!;
    const near = openAt(s, t, 4).find(([x, y]) => Math.max(Math.abs(x - target[0]), Math.abs(y - target[1])) <= 2)!;
    const enemies = [enemy(s, t, 40, target, UnitType.Dragon, 3, 12), enemy(s, t, 41, near, UnitType.Infantry, 480, 6, 5)];
    const ask = (params: typeof DEFAULT_HARRY) => planHarry({ s, t, viewer: WHITESTONE, units, enemies, havens: [CITY], targets: [target], ownBaseOp, rnd: rndFrom(6), params });
    expect(ask(DEFAULT_HARRY)).toEqual([]);
    const hunt = ask({ ...DEFAULT_HARRY, minOdds: 0, safe: false, byValue: true });
    expect(hunt).toHaveLength(1);
    expect(hunt[0]!.enemyLoss).toBeGreaterThan(hunt[0]!.ownLoss);
  });

  it('splitting: with two lone dragon stacks in reach, the harriers take one each rather than both on one', () => {
    const { s, t } = emptyBoard();
    const units = harriers(s, t);
    const open = openAt(s, t, 3);
    const a = open[0]!;
    const b = open.find(([x, y]) => Math.max(Math.abs(x - a[0]), Math.abs(y - a[1])) >= 3)!;
    const enemies = [enemy(s, t, 40, a, UnitType.Dragon, 3, 12), enemy(s, t, 41, b, UnitType.Dragon, 3, 12)];
    const hunt = { ...DEFAULT_HARRY, minOdds: 0, safe: false, byValue: true };
    const together = planHarry({ s, t, viewer: WHITESTONE, units, enemies, havens: [CITY], ownBaseOp, rnd: rndFrom(7), params: hunt });
    expect(together).toHaveLength(1);
    const split = planHarry({ s, t, viewer: WHITESTONE, units, enemies, havens: [CITY], ownBaseOp, rnd: rndFrom(7), params: { ...hunt, split: true } });
    expect(split).toHaveLength(2);
    expect(split.map((p) => p.attackers.length)).toEqual([1, 1]);
    expect(split.map((p) => String(p.target)).sort()).toEqual([String(a), String(b)].sort());
  });

  it('both orders: the plan says which, LIGHT or HEAVY, did better', () => {
    const { s, t } = emptyBoard();
    const units = harriers(s, t);
    const target = openAt(s, t, 3)[0]!;
    const enemies = [enemy(s, t, 40, target, UnitType.Infantry, 250, 4, 2)];
    const p = planHarry({ s, t, viewer: WHITESTONE, units, enemies, havens: [CITY], ownBaseOp, rnd: rndFrom(8), params: { ...DEFAULT_HARRY, minOdds: 0, safe: false, byValue: true, bothOrders: true } });
    expect(p).toHaveLength(1);
    expect([1, 2]).toContain(p[0]!.order);
  });

  it('not when dragons and big stacks could fall on the harriers next turn', () => {
    const { s, t } = emptyBoard();
    const units = harriers(s, t);
    const [target, ...others] = [...openAt(s, t, 3), ...openAt(s, t, 4)];
    const enemies = [
      enemy(s, t, 40, target!, UnitType.Infantry, 120, 4, 2),
      enemy(s, t, 41, others[0]!, UnitType.Dragon, 5, 20),
      enemy(s, t, 42, others[1]!, UnitType.Infantry, 250, 5, 4),
      enemy(s, t, 43, others[1]!, UnitType.Infantry, 250, 5, 4),
    ];
    expect(planHarry({ s, t, viewer: WHITESTONE, units, enemies, havens: [CITY], ownBaseOp, rnd: rndFrom(2) })).toEqual([]);
  });

  it('not a target too strong for good odds', () => {
    const { s, t } = emptyBoard();
    const units = harriers(s, t);
    const target = openAt(s, t, 3)[0]!;
    const enemies = [enemy(s, t, 40, target, UnitType.Infantry, 260, 5, 5), enemy(s, t, 41, target, UnitType.Infantry, 260, 5, 5)];
    expect(planHarry({ s, t, viewer: WHITESTONE, units, enemies, havens: [CITY], ownBaseOp, rnd: rndFrom(3) })).toEqual([]);
  });

  it('not when fast units could cut the harriers off', () => {
    const { s, t } = emptyBoard();
    const units = harriers(s, t);
    const target = openAt(s, t, 3)[0]!;
    const ring = [...openAt(s, t, 4), ...openAt(s, t, 5), ...openAt(s, t, 2)].filter(([x, y]) => x !== target[0] || y !== target[1]);
    const enemies = [enemy(s, t, 40, target, UnitType.Infantry, 120, 4, 2),
      ...ring.slice(0, 8).map((at, i) => enemy(s, t, 41 + i, at, UnitType.Cavalry, 25, 14))];
    expect(planHarry({ s, t, viewer: WHITESTONE, units, enemies, havens: [CITY], ownBaseOp, rnd: rndFrom(4) })).toEqual([]);
  });
});

describe.skipIf(!have)('serious attention', () => {
  it('when the enemy that could reach the harriers within two turns is much stronger', () => {
    const { s, t } = emptyBoard();
    const units = harriers(s, t);
    const far = [...openAt(s, t, 6), ...openAt(s, t, 7), ...openAt(s, t, 8), ...openAt(s, t, 5)];
    expect(far.length).toBeGreaterThan(2);
    const light = [enemy(s, t, 40, far[0]!, UnitType.Infantry, 60, 5)];
    expect(seriousAttention({ s, t, viewer: WHITESTONE, at: [CITY], units, enemies: light })).toBe(false);
    const heavy = [...light, enemy(s, t, 41, far[1]!, UnitType.Dragon, 6, 20),
      enemy(s, t, 42, far[2]!, UnitType.Infantry, 280, 5, 5), enemy(s, t, 43, far[2]!, UnitType.Infantry, 280, 5, 5)];
    expect(seriousAttention({ s, t, viewer: WHITESTONE, at: [CITY], units, enemies: heavy })).toBe(true);
  });
});

describe.skipIf(quickRun || !have)('ogres in the mountains', () => {
  it('an ogre that could come through the mountains to flank stops a harry that infantry in its place would not', () => {
    const { s, t } = emptyBoard();
    const units = harriers(s, t);
    const targets = openAt(s, t, 3);
    // Search the mountain edge of Neraka for a square from which an ogre threatens the
    // harry's way home and an ordinary Neraka infantry unit does not.
    for (const target of targets) {
      for (let y = 13; y <= 22; y++) for (let x = 36; x <= 44; x++) {
        if (terrainAt(s, x, y) === Terrain.Mountain || (x === target[0] && y === target[1])) continue;
        const base = emptyBoard();
        const us = harriers(base.s, base.t);
        const goal = enemy(base.s, base.t, 40, target, UnitType.Infantry, 120, 4, 2);
        const ogre = { ...enemy(base.s, base.t, 41, [x, y], UnitType.Infantry, 200, 5), nation: BLODE };
        const human = { ...ogre, nation: NERAKA };
        const withOgre = planHarry({ s: base.s, t: base.t, viewer: WHITESTONE, units: us, enemies: [goal, ogre], havens: [CITY], ownBaseOp, rnd: rndFrom(5) });
        const withHuman = planHarry({ s: base.s, t: base.t, viewer: WHITESTONE, units: us, enemies: [goal, human], havens: [CITY], ownBaseOp, rnd: rndFrom(5) });
        if (withOgre.length === 0 && withHuman.some((p) => p.target[0] === target[0] && p.target[1] === target[1])) {
          console.log(`ogre at ${x},${y} stops a harry on ${target}; Neraka infantry there would not`);
          return;
        }
      }
    }
    void units;
    throw new Error('no square where only an ogre would flank: the scenario needs rethinking');
  }, 600_000);
});

describe.skipIf(!have)('withdrawing harriers', () => {
  it('a harrier out under serious attention goes back to the base; one under a light threat stays', () => {
    const { s, t } = emptyBoard();
    const out = openAt(s, t, 2)[0]!;
    const unit = put(s, t, WHITESTONE, 40, out[0], out[1], UnitType.Infantry, SOLANTHUS, { troops: 220, quality: 4, op: 5 });
    const far = [...openAt(s, t, 6), ...openAt(s, t, 7), ...openAt(s, t, 8), ...openAt(s, t, 5)];
    const light = [enemy(s, t, 40, far[0]!, UnitType.Infantry, 60, 5)];
    expect(planWithdrawal({ s, t, viewer: WHITESTONE, units: [unit], enemies: light, havens: [CITY], ownBaseOp, rnd: rndFrom(6) })).toEqual([]);
    const heavy = [...light, enemy(s, t, 41, far[1]!, UnitType.Dragon, 6, 20),
      enemy(s, t, 42, far[2]!, UnitType.Infantry, 280, 5, 5), enemy(s, t, 43, far[2]!, UnitType.Infantry, 280, 5, 5)];
    expect(planWithdrawal({ s, t, viewer: WHITESTONE, units: [unit], enemies: heavy, havens: [CITY], ownBaseOp, rnd: rndFrom(7) }))
      .toEqual([{ unit, from: out, to: CITY }]);
  });

  // Flier harrying: griffons and pegasi harry only leaders, wizards and
  // dragons, or a lone army unit under 40 troops; never from a capital (its few places are for
  // defenders, and fliers in it can't retreat without giving it up); from a square with at
  // least 4 squares to retreat to, and one without our other units if there is one.
  describe('fliers', () => {
    const FLIERS = { ...DEFAULT_HARRY, fliers: { maxLone: 40 } };
    const griffons = (s: StateBlock, t: MapTables) => [40, 41].map((slot) => put(s, t, WHITESTONE, slot, CITY[0], CITY[1], UnitType.Griffon, 24, { troops: 120, quality: 4, op: 12 }));
    const plan = (s: StateBlock, t: MapTables, units: number[], enemies: KnownEnemy[], havens: [number, number][] = [CITY]) =>
      planHarry({ s, t, viewer: WHITESTONE, units, enemies, havens, ownBaseOp: () => 12, rnd: rndFrom(1), params: FLIERS });

    it('a lone leader, or a lone army unit under 40 troops; not a stack with an army, nor a lone unit of 40 or more', () => {
      const target = (s: StateBlock, t: MapTables) => openAt(s, t, 3)[0]!;
      let b = emptyBoard();
      expect(plan(b.s, b.t, griffons(b.s, b.t), [enemy(b.s, b.t, 40, target(b.s, b.t), UnitType.Leader, 1, 6)])).toHaveLength(1);
      b = emptyBoard();
      expect(plan(b.s, b.t, griffons(b.s, b.t), [enemy(b.s, b.t, 40, target(b.s, b.t), UnitType.Infantry, 30, 4, 2)])).toHaveLength(1);
      b = emptyBoard();
      expect(plan(b.s, b.t, griffons(b.s, b.t), [enemy(b.s, b.t, 40, target(b.s, b.t), UnitType.Infantry, 60, 4, 2)])).toEqual([]);
      b = emptyBoard();
      const q = target(b.s, b.t);
      expect(plan(b.s, b.t, griffons(b.s, b.t), [enemy(b.s, b.t, 40, q, UnitType.Leader, 1, 6), enemy(b.s, b.t, 41, q, UnitType.Infantry, 30, 4, 2)])).toEqual([]);
    });

    it('never from a capital, nor from a square with fewer than 4 to retreat to', () => {
      const { s, t } = emptyBoard();
      // Griffons in Solanthus's capital (27, 20); a lone leader beside it.
      const units = [40, 41].map((slot) => put(s, t, WHITESTONE, slot, 27, 20, UnitType.Griffon, 19, { troops: 120, quality: 4, op: 12 }));
      const plans = plan(s, t, units, [enemy(s, t, 40, [28, 21], UnitType.Leader, 1, 6)], [[27, 20]]);
      expect(plans).toHaveLength(1);
      for (const m of plans[0]!.attackers) {
        expect(m.to).not.toEqual([27, 20]);
        let open = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const x = m.to[0] + dx, y = m.to[1] + dy;
          if ((dx || dy) && ![Terrain.Coast, Terrain.Sea, Terrain.Maelstrom].includes(terrainAt(s, x, y)) && countryAt(s, x, y) !== 9 && (x !== 28 || y !== 21)) open++;
        }
        expect(open).toBeGreaterThanOrEqual(4);
      }
    });

    it('serious attention and exposure are no bar for fliers (they retreat when attacked); for ground harriers they are', () => {
      const { s, t } = emptyBoard();
      const units = griffons(s, t);
      const enemies = [enemy(s, t, 40, openAt(s, t, 3)[0]!, UnitType.Leader, 1, 6)];
      // Limits no harry could meet: any enemy in reach is serious attention, any exposure too much.
      const strict = { seriousMultiple: 0, maxLossShare: -1, maxDestroyed: -1 };
      const go = (params: HarryParams) => planHarry({ s, t, viewer: WHITESTONE, units, enemies, havens: [CITY], ownBaseOp: () => 12, rnd: rndFrom(1), params });
      expect(go({ ...DEFAULT_HARRY, ...strict })).toEqual([]);
      expect(go({ ...FLIERS, ...strict })).toHaveLength(1);
    });

    it('the way home is a best effort: enemies that could cut it off next turn are no bar (leading them off is time won)', () => {
      const { s, t } = emptyBoard();
      const units = griffons(s, t);
      const target = openAt(s, t, 3)[0]!;
      const ring = [...openAt(s, t, 4), ...openAt(s, t, 5), ...openAt(s, t, 2)].filter(([x, y]) => x !== target[0] || y !== target[1]);
      const enemies = [enemy(s, t, 40, target, UnitType.Leader, 1, 6), ...ring.slice(0, 8).map((at, i) => enemy(s, t, 41 + i, at, UnitType.Cavalry, 25, 14))];
      expect(planHarry({ s, t, viewer: WHITESTONE, units, enemies, havens: [CITY], ownBaseOp: () => 12, rnd: rndFrom(4), params: DEFAULT_HARRY })).toEqual([]);
      expect(plan(s, t, units, enemies)).toHaveLength(1);
    });

    it('from a square without our other units, when there is one', () => {
      const b = emptyBoard();
      const target = openAt(b.s, b.t, 3)[0]!;
      const first = plan(b.s, b.t, griffons(b.s, b.t), [enemy(b.s, b.t, 40, target, UnitType.Leader, 1, 6)])[0]!.attackers[0]!.to;
      const c = emptyBoard();
      put(c.s, c.t, WHITESTONE, 42, first[0], first[1], UnitType.Infantry, SOLANTHUS, { troops: 100 });
      const again = plan(c.s, c.t, griffons(c.s, c.t), [enemy(c.s, c.t, 40, target, UnitType.Leader, 1, 6)])[0]!;
      for (const m of again.attackers) expect(m.to).not.toEqual(first);
    });
  });

  it("stacking (module D): 2 fliers a square, whatever they are, counting moves planned this turn; 2 big units (3 in a city)", () => {
    const { s, t } = emptyBoard();
    const q = openAt(s, t, 2)[0]!;
    put(s, t, WHITESTONE, 40, q[0], q[1], UnitType.Dragon, 25, { troops: 3 });
    expect(hasRoom(s, t, WHITESTONE, UnitType.Griffon, q)).toBe(true);
    expect(hasRoom(s, t, WHITESTONE, UnitType.Griffon, q, { fliers: 1 })).toBe(false);
    put(s, t, WHITESTONE, 41, q[0], q[1], UnitType.Pegasus, 16, { troops: 80 });
    expect(hasRoom(s, t, WHITESTONE, UnitType.Dragon, q)).toBe(false);
    // (Big units have their own limit.)
    expect(hasRoom(s, t, WHITESTONE, UnitType.Infantry, q)).toBe(true);
    expect(hasRoom(s, t, WHITESTONE, UnitType.Infantry, q, { big: 2 })).toBe(false);
  });
});
