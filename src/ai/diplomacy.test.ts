// Whitestone's diplomacy (docs/whitestone-strategy.md, priority 2): which nation to ask to
// ally, and where the diplomats go, from what module E's screens show.

import { describe, expect, it } from 'vitest';
import { agBand, alBand, PRIORITY_DIPLOMACY, chooseAlly, DEFAULT_DIPLOMACY, diplomatShift, planDiplomats } from './diplomacy';

const [CAERGOTH, GUNTHAR, PALANTHUS, ZHAKAR, THORBARDIN, TARSIS, SILVANESTI, KAOLYN] = [1, 3, 15, 24, 21, 20, 18, 5];

describe("what module E's status screen shows", () => {
  it('AG: allegiance in nine bands (1 fully Whitestone … 9 fully Highlord); AL: the alliance chance as L, M, H', () => {
    expect([0, 19, 20, 89, 90, 109, 110, 200].map(agBand)).toEqual([1, 1, 2, 4, 5, 5, 6, 9]);
    expect([0, 30, 31, 70, 71, 100].map(alBand)).toEqual([0, 0, 1, 1, 2, 2]);
  });
});

describe('alliances', () => {
  it("asks the nation that leans Whitestone's way (AG 4 or less) with the best chance, then by priority", () => {
    const neutrals = [
      { nation: PALANTHUS, ag: 5, al: 2, dr: 0 }, // not eligible (AG 5: 90–109)
      { nation: GUNTHAR, ag: 1, al: 1, dr: 0 },
      { nation: CAERGOTH, ag: 1, al: 2, dr: 0 },
      { nation: KAOLYN, ag: 2, al: 2, dr: 0 },
    ];
    const priority = [PALANTHUS, GUNTHAR, KAOLYN, CAERGOTH];
    expect(chooseAlly(neutrals, { ...DEFAULT_DIPLOMACY, priority })).toBe(KAOLYN);
    expect(chooseAlly(neutrals.slice(0, 1), DEFAULT_DIPLOMACY)).toBeUndefined();
    expect(chooseAlly(neutrals, { ...DEFAULT_DIPLOMACY, alliances: false })).toBeUndefined();
  });
});

describe('diplomats', () => {
  it('fill the targets in priority order up to 25 points each, leaving nations already leaning Whitestone', () => {
    const neutrals = [
      { nation: PALANTHUS, ag: 5, al: 1, dr: 0 },
      { nation: ZHAKAR, ag: 5, al: 1, dr: 0 },
      { nation: GUNTHAR, ag: 1, al: 2, dr: 0 },
      { nation: KAOLYN, ag: 2, al: 1, dr: 16 },
    ];
    const diplomats = [
      { index: 36, rating: 4, mission: SILVANESTI }, // wasted on an ally
      { index: 37, rating: 7, mission: SILVANESTI },
      { index: 38, rating: 7, mission: KAOLYN },
      { index: 39, rating: 9, mission: KAOLYN },
    ];
    const priority = [PALANTHUS, GUNTHAR, ZHAKAR, KAOLYN];
    // Palanthus takes 4 + 7 + 7 = 18; the 9 would make 27, so it goes to Zhakar (Gunthar, AG 1, needs none).
    expect(planDiplomats(neutrals, diplomats, { ...DEFAULT_DIPLOMACY, priority })).toEqual([PALANTHUS, PALANTHUS, PALANTHUS, ZHAKAR]);
  });

  it('a diplomat with nowhere better stays on its mission', () => {
    const neutrals = [{ nation: KAOLYN, ag: 2, al: 1, dr: 9 }];
    expect(planDiplomats(neutrals, [{ index: 38, rating: 9, mission: KAOLYN }], DEFAULT_DIPLOMACY)).toEqual([KAOLYN]);
  });

  it('none of them move when diplomacy is off', () => {
    const neutrals = [{ nation: THORBARDIN, ag: 5, al: 1, dr: 0 }, { nation: TARSIS, ag: 5, al: 1, dr: 0 }];
    expect(planDiplomats(neutrals, [{ index: 38, rating: 9, mission: SILVANESTI }], { ...DEFAULT_DIPLOMACY, diplomats: false })).toEqual([SILVANESTI]);
  });
});

describe("the diplomacy priorities", () => {
  const [ZHAKAR, PALANTHUS, MAELSTROM, QUALINESTI, TARSIS, THORBARDIN, LEMISH, KOTHAS] = [24, 15, 10, 16, 20, 21, 9, 8];
  const n = (nation: number, ag: number, dr = 0) => ({ nation, ag, al: 1, dr });
  const d = (index: number, rating: number, mission: number) => ({ index, rating, mission });

  it('Zhakar, Palanthus, the Maelstrom first, each up to 25 points', () => {
    const neutrals = [n(MAELSTROM, 5), n(PALANTHUS, 5), n(ZHAKAR, 5), n(QUALINESTI, 5)];
    const diplomats = [d(1, 9, 3), d(2, 9, 3), d(3, 9, 3), d(4, 9, 3), d(5, 9, 3), d(6, 9, 3)];
    expect(planDiplomats(neutrals, diplomats, PRIORITY_DIPLOMACY)).toEqual([ZHAKAR, ZHAKAR, PALANTHUS, PALANTHUS, MAELSTROM, MAELSTROM]);
  });

  it('then the easier of Qualinesti and Tarsis (the lower AG)', () => {
    expect(planDiplomats([n(QUALINESTI, 6), n(TARSIS, 5)], [d(1, 9, 3)], PRIORITY_DIPLOMACY)).toEqual([TARSIS]);
    expect(planDiplomats([n(QUALINESTI, 4), n(TARSIS, 6)], [d(1, 9, 3)], PRIORITY_DIPLOMACY)).toEqual([QUALINESTI]);
  });

  it('never Thorbardin', () => {
    expect(planDiplomats([n(THORBARDIN, 5)], [d(1, 9, 3)], PRIORITY_DIPLOMACY)).toEqual([3]);
  });

  it('diplomats stay until a nation reaches AG 3, not 4', () => {
    expect(planDiplomats([n(ZHAKAR, 4)], [d(1, 9, 3)], PRIORITY_DIPLOMACY)).toEqual([ZHAKAR]);
    expect(planDiplomats([n(ZHAKAR, 3)], [d(1, 9, 3)], PRIORITY_DIPLOMACY)).toEqual([3]);
  });

  it('after those, any nation still within reach (AG 6 or less), the easiest first', () => {
    expect(planDiplomats([n(KOTHAS, 8), n(LEMISH, 6)], [d(1, 9, 3)], PRIORITY_DIPLOMACY)).toEqual([LEMISH]);
    expect(planDiplomats([n(KOTHAS, 8)], [d(1, 9, 3)], PRIORITY_DIPLOMACY)).toEqual([3]);
  });
});

describe('packed diplomats (each target, in order, gets the diplomats that move it most within 25 points)', () => {
  const [ZHAKAR, PALANTHUS, MAELSTROM, KOTHAS] = [24, 15, 10, 8];
  const n = (nation: number, ag: number, dr = 0) => ({ nation, ag, al: 1, dr });
  const d = (index: number, rating: number, mission: number) => ({ index, rating, mission });
  const PACK = { ...PRIORITY_DIPLOMACY, priority: [ZHAKAR, PALANTHUS, MAELSTROM], exclude: [], pack: true };

  it("a diplomat's worth: 0.4 a turn, and 0.002 × e a rating point (e from the AG band)", () => {
    expect(diplomatShift(5, 9)).toBeCloseTo(0.4 + (95 * 9) / 500);
    expect(diplomatShift(8, 0)).toBeCloseTo(0.4);
  });

  it('fills the first target as well as it can: 7 + 7 + 9 = 23, not the first that fit, 4 + 7 + 7 = 18 (a game, seed 1, turn 7)', () => {
    const diplomats = [d(1, 4, 3), d(2, 7, 3), d(3, 7, 3), d(4, 9, 3)];
    expect(planDiplomats([n(ZHAKAR, 5), n(PALANTHUS, 5)], diplomats, { ...PACK, pack: false })).toEqual([ZHAKAR, ZHAKAR, ZHAKAR, PALANTHUS]);
    expect(planDiplomats([n(ZHAKAR, 5), n(PALANTHUS, 5)], diplomats, PACK)).toEqual([PALANTHUS, ZHAKAR, ZHAKAR, ZHAKAR]);
  });

  it('more diplomats can beat higher ratings, most of all on a nation leaning to the Highlord', () => {
    // AG 8 (e about 30): five 5s move it 2 + 1.5 = 3.5 a turn; 9 + 9 + 7, 1.2 + 1.5 = 2.7.
    const diplomats = [d(1, 9, 3), d(2, 9, 3), d(3, 7, 3), d(4, 5, 3), d(5, 5, 3), d(6, 5, 3), d(7, 5, 3), d(8, 5, 3)];
    expect(planDiplomats([n(ZHAKAR, 8), n(PALANTHUS, 5)], diplomats, PACK)).toEqual([PALANTHUS, PALANTHUS, PALANTHUS, ZHAKAR, ZHAKAR, ZHAKAR, ZHAKAR, ZHAKAR]);
  });

  it('moves nobody without a reason: the missions as they are when nothing moves the targets more', () => {
    const diplomats = [d(1, 9, ZHAKAR), d(2, 9, ZHAKAR), d(3, 7, ZHAKAR), d(4, 5, PALANTHUS)];
    expect(planDiplomats([n(ZHAKAR, 5, 25), n(PALANTHUS, 5, 5)], diplomats, PACK)).toEqual([ZHAKAR, ZHAKAR, ZHAKAR, PALANTHUS]);
    // Two 7s, room for one: the one already there stays.
    expect(planDiplomats([n(ZHAKAR, 5, 25), n(PALANTHUS, 5, 7)], [d(1, 9, ZHAKAR), d(2, 9, ZHAKAR), d(3, 7, PALANTHUS), d(4, 7, ZHAKAR)], PACK))
      .toEqual([ZHAKAR, ZHAKAR, PALANTHUS, ZHAKAR]);
  });

  it('all leave a nation at AG 3, even with the targets full (back when it shows 4)', () => {
    // Zhakar full with five 5s (nothing beats that); Palanthus won over (AG 3) still has a 9
    // and an 8: off to Kothas.
    const diplomats = [d(1, 5, ZHAKAR), d(2, 5, ZHAKAR), d(3, 5, ZHAKAR), d(4, 5, ZHAKAR), d(5, 5, ZHAKAR), d(6, 9, PALANTHUS), d(7, 8, PALANTHUS)];
    expect(planDiplomats([n(ZHAKAR, 5, 25), n(PALANTHUS, 3, 17), n(KOTHAS, 9)], diplomats, { ...PACK, priority: [ZHAKAR, PALANTHUS] }))
      .toEqual([ZHAKAR, ZHAKAR, ZHAKAR, ZHAKAR, ZHAKAR, KOTHAS, KOTHAS]);
    // Back at AG 4, it's a target again: they go to it.
    expect(planDiplomats([n(ZHAKAR, 5, 25), n(PALANTHUS, 4), n(KOTHAS, 9, 17)], diplomats.map((x, i) => (i > 4 ? { ...x, mission: KOTHAS } : x)), { ...PACK, priority: [ZHAKAR, PALANTHUS] }))
      .toEqual([ZHAKAR, ZHAKAR, ZHAKAR, ZHAKAR, ZHAKAR, PALANTHUS, PALANTHUS]);
  });

  it('one on a target with no room in the plan moves off it, to another neutral', () => {
    // Zhakar: 9 + 9 + 7 = 25 is best, so the 5 already there goes, to Kothas (AG 9: no target).
    const diplomats = [d(1, 9, 3), d(2, 9, 3), d(3, 7, 3), d(4, 5, ZHAKAR)];
    expect(planDiplomats([n(ZHAKAR, 5, 5), n(KOTHAS, 9)], diplomats, { ...PACK, priority: [ZHAKAR] }))
      .toEqual([ZHAKAR, ZHAKAR, ZHAKAR, KOTHAS]);
  });
});
