// Mountain harrying: Zhakar's dwarves attack what passes beside their
// mountain stations, from the stations only, and otherwise wait there, two a square.

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame } from '../test-support/original-game';
import { SL, type StateBlock } from '../engine/state/block';
import { NationStatus, setNationStatus } from '../engine/state/nations';
import { readUnit, type Side, UnitType, writeUnit } from '../engine/state/units';
import { emptyBoard, HIGHLORD, NERAKA, put, WHITESTONE } from './test-board';
import type { KnownEnemy } from './threat-map';
import { planMountainHarry } from './mountain-harry';
import { DEFAULT_HARRY } from './harry';
import { rndFrom } from '../site/simulate';

const have = !!loadOriginalDisks() && haveOriginalGame('whitestoneMoving');
const ZHAKAR = 24, KHUR = 7;
const slots = (s: StateBlock, side: Side) => Array.from({ length: 180 }, (_, i) => i).filter((i) => s.peek(SL + i + side * 180) !== 255);
const PARAMS = { nations: [ZHAKAR], count: 4, havens: [[41, 27], [41, 26]] as [number, number][],
  stations: [[43, 28], [43, 29], [42, 27]] as [number, number][], harry: DEFAULT_HARRY };

describe.skipIf(!have)('mountain harrying', () => {
  /** Four dwarves in Zhakar's fort, Zhakar ours and Khur the Highlord's. */
  function board() {
    const { s, t } = emptyBoard();
    setNationStatus(s, ZHAKAR, NationStatus.AlliedWhitestone);
    setNationStatus(s, KHUR, NationStatus.AlliedHighlord);
    const ws = slots(s, WHITESTONE), hl = slots(s, HIGHLORD);
    const dwarves = [0, 1, 2, 3].map((i) => put(s, t, WHITESTONE, ws[i]!, 41, 27, UnitType.Infantry, ZHAKAR, { troops: 200, quality: 3, race: 3, op: 12 }));
    let n = 0;
    const enemy = (x: number, y: number, troops: number): KnownEnemy => ({
      unit: put(s, t, HIGHLORD, hl[n++]!, x, y, UnitType.Infantry, NERAKA, { troops, quality: 2 }), x, y, op: 12, strength: troops * 2, type: UnitType.Infantry });
    const plan = (enemies: KnownEnemy[], bold = false, hitAndRun?: { minOdds: number; maxFatigue: number; minTroops: number; maxThreat?: number }) => planMountainHarry({
      s, t, viewer: WHITESTONE, units: dwarves, enemies, ownBaseOp: () => 12, rnd: rndFrom(1), params: { ...PARAMS, bold, ...(hitAndRun ? { hitAndRun } : {}) } });
    return { s, dwarves, enemy, plan };
  }

  it('with nothing passing, the dwarves wait on the stations, two a square, in order', () => {
    const { plan } = board();
    const p = plan([]);
    expect(p.harries).toEqual([]);
    expect(p.moves.map((m) => `${m.to}`).sort()).toEqual(['43,28', '43,28', '43,29', '43,29']);
  });

  it('a lone weak unit on the steppe beside a station is attacked from the stations only', () => {
    const { plan, enemy } = board();
    const p = plan([enemy(44, 28, 60)]);
    expect(p.harries).toHaveLength(1);
    expect(p.harries[0]!.target).toEqual([44, 28]);
    for (const m of p.harries[0]!.attackers) expect(PARAMS.stations.map(String)).toContain(`${m.to}`);
  });

  it('nothing two squares from every station is a target', () => {
    const { plan, enemy } = board();
    expect(plan([enemy(46, 28, 60)]).harries).toEqual([]);
  });

  it('with an army in reach of every station, they stay home; bold, they go anyway', () => {
    const { plan, enemy } = board();
    const army = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => enemy(46 + (i % 2), 27 + (i >> 1), 300));
    expect(plan(army).moves).toEqual([]);
    expect(plan(army, true).moves).toHaveLength(4);
  });

  const RAID = { minOdds: 200, maxFatigue: 4, minTroops: 120 };
  const isHaven = (q: [number, number]) => PARAMS.havens.some((h) => `${h}` === `${q}`);

  it('hit and run: with nothing to attack, nobody goes onto a station', () => {
    const { plan } = board();
    const p = plan([], false, RAID);
    expect(p.harries).toEqual([]);
    for (const m of p.moves) expect(isHaven(m.to)).toBe(true);
  });

  it('hit and run: a lone weak unit is attacked, by the fresh only; a stack of two is not', () => {
    const b = board();
    const x = readUnit(b.s, b.dwarves[0]!); x.fatigue = 5; writeUnit(b.s, b.dwarves[0]!, x);
    const p = b.plan([b.enemy(44, 28, 60)], false, RAID);
    expect(p.harries).toHaveLength(1);
    expect(p.harries[0]!.attackers.map((m) => m.unit)).not.toContain(b.dwarves[0]);
    const c = board();
    expect(c.plan([c.enemy(44, 28, 60), c.enemy(44, 28, 60)], false, RAID).harries).toEqual([]);
  });

  it('hit and run with maxThreat: no raid where an army could fall on the raiders next turn', () => {
    const b = board();
    const target = b.enemy(44, 28, 60);
    const army = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => b.enemy(46 + (i % 2), 27 + (i >> 1), 300));
    // (The harry rules' own checks already refuse it; bold, only the threat limit does.)
    expect(b.plan([target, ...army], false, RAID).harries).toEqual([]);
    expect(b.plan([target, ...army], true, RAID).harries).toHaveLength(1);
    expect(b.plan([target, ...army], true, { ...RAID, maxThreat: 1.5 }).harries).toEqual([]);
    expect(b.plan([target], true, { ...RAID, maxThreat: 1.5 }).harries).toHaveLength(1);
  });
});
