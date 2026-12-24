// Items for defence (docs/items.md): who may hold one (an item is lost
// with its holder), who should, and one wizard carrying them all after the turn's moves.

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame } from '../test-support/original-game';
import { SL, type StateBlock } from '../engine/state/block';
import { Terrain, terrainAt } from '../engine/state/map';
import { readUnit, type Side, UnitType, writeUnit } from '../engine/state/units';
import { emptyBoard, find, HIGHLORD, NERAKA, put, WHITESTONE } from './test-board';
import type { KnownEnemy } from './threat-map';
import { allocateItems, eligibleHolders, type Holder, type HolderInput, itemKind, itemSpots } from './items';
import { planItemRound } from './wizards';
import type { Sq } from './front';
import type { Intent } from './movement-driver';
import { directionOffset } from '../engine/state/map';

function end(s: StateBlock, i: Extract<Intent, { kind: 'move' }>): Sq {
  let [x, y] = i.at;
  for (const d of i.path) { const [dx, dy] = directionOffset(s, d); x += dx; y += dy; }
  return [x, y];
}

const have = !!loadOriginalDisks() && haveOriginalGame('whitestoneMoving');
const NATION = 13;
const LANCE = 9, ORB = 2, GNOME = 1, MEDALLION = 3;
const slots = (s: StateBlock, side: Side) => Array.from({ length: 180 }, (_, i) => i).filter((i) => s.peek(SL + i + side * 180) !== 255);
const setItem = (s: StateBlock, u: number, item: number) => { const x = readUnit(s, u); x.item = item; writeUnit(s, u, x); };

describe('itemKind', () => {
  it('reads the transferable part of every item code', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14].map(itemKind)).toEqual([
      undefined, 'gnome', 'orb', 'medallion', undefined, 'gnome', 'orb', 'medallion', 'lance', 'lance', 'lance', 'gnome', 'orb', 'medallion', undefined]);
  });
});

describe.skipIf(!have)('items for defence', () => {
  /** A fortified city with an open neighbour, and our stack in it (two infantry of 200) with a unit next door. */
  function board() {
    const { s, t } = emptyBoard();
    const open = (x: number, y: number) => terrainAt(s, x, y) === Terrain.Grassland;
    const city = find(t, (x, y) => terrainAt(s, x, y) === Terrain.FortifiedCity && x > 3 && y > 3 && x < t.maxX - 3 && y < t.maxY - 3
      && open(x + 1, y) && open(x - 2, y) && open(x - 3, y)) as Sq;
    const ws = slots(s, WHITESTONE);
    const big = put(s, t, WHITESTONE, ws[0]!, city[0], city[1], UnitType.Infantry, NATION, { troops: 200, quality: 3, op: 6 });
    const second = put(s, t, WHITESTONE, ws[1]!, city[0], city[1], UnitType.Infantry, NATION, { troops: 180, quality: 3, op: 6 });
    const next = put(s, t, WHITESTONE, ws[2]!, city[0] + 1, city[1], UnitType.Infantry, NATION, { troops: 150, quality: 3, op: 6 });
    return { s, t, city, big, second, next, ws };
  }
  const input = (s: StateBlock, t: ReturnType<typeof emptyBoard>['t'], finals: { unit: number; at: Sq }[], enemies: KnownEnemy[] = [],
    more: Partial<HolderInput> = {}): HolderInput => ({ s, t, viewer: WHITESTONE, finals, enemies, recon: () => undefined, doomed: () => false, capital: () => undefined,
    shipped: new Set(), level: 3, turn: 8, ...more });
  const at = (s: StateBlock, units: number[], q: Sq) => units.map((unit) => ({ unit, at: q }));
  /** Enemy infantry stacks of `troops` two squares west of the city, able to attack it next turn. */
  function attackers(s: StateBlock, t: ReturnType<typeof emptyBoard>['t'], city: Sq, troops: number[], dragons = 0): KnownEnemy[] {
    const hl = slots(s, HIGHLORD);
    const q: Sq = [city[0] - 2, city[1]];
    const out: KnownEnemy[] = troops.map((n, i) => ({ unit: put(s, t, HIGHLORD, hl[i]!, q[0], q[1], UnitType.Infantry, NERAKA, { troops: n }), x: q[0], y: q[1], op: 12, strength: n * 3 }));
    if (dragons) out.push({ unit: put(s, t, HIGHLORD, hl[troops.length]!, q[0], q[1], UnitType.Dragon, NERAKA, { troops: dragons }), x: q[0], y: q[1], op: 12, strength: dragons * 200 });
    return out;
  }

  it('eligible: the biggest unit of a stack in a fortified city, with a neighbour, against a beatable attack', () => {
    const { s, t, city, big, second, next } = board();
    const enemies = attackers(s, t, city, [200, 200]);
    const holders = eligibleHolders(input(s, t, [...at(s, [big, second], city), { unit: next, at: [city[0] + 1, city[1]] }], enemies));
    expect(holders.map((h) => h.unit)).toEqual([big]);
    expect(holders[0]!.threat).toBeGreaterThan(0);
  });

  it('not eligible: in the open, under 100 troops, of a doomed nation, or shipped', () => {
    const { s, t, city, big, second, next } = board();
    const sq = (q: Sq) => [...at(s, [big, second], q), { unit: next, at: [q[0] + 1, q[1]] as Sq }];
    const inCity = (h: Holder[]) => h.filter((x) => x.at[0] === city[0] && x.at[1] === city[1]);
    expect(eligibleHolders(input(s, t, at(s, [big, second], [city[0] - 3, city[1]])))).toEqual([]); // grass
    expect(inCity(eligibleHolders(input(s, t, sq(city), [], { doomed: (n) => n === NATION })))).toEqual([]);
    expect(inCity(eligibleHolders(input(s, t, sq(city), [], { shipped: new Set([big]) })))).toEqual([]);
    for (const u of [big, second]) { const x = readUnit(s, u); x.troops = 90; writeUnit(s, u, x); }
    expect(inCity(eligibleHolders(input(s, t, sq(city))))).toEqual([]);
  });

  it('surrounded: alone, with nobody about, it is eligible; with the enemy able to reach round it, only with one of ours next door', () => {
    const { s, t, city, big, second, next } = board();
    expect(eligibleHolders(input(s, t, at(s, [big, second], city))).map((h) => h.unit)).toEqual([big]);
    const enemies = attackers(s, t, city, [100]);
    expect(eligibleHolders(input(s, t, at(s, [big, second], city), enemies))).toEqual([]);
    expect(eligibleHolders(input(s, t, [...at(s, [big, second], city), { unit: next, at: [city[0] + 1, city[1]] }], enemies)).map((h) => h.unit)).toEqual([big]);
  });

  it("not eligible: its nation's capital could fall next turn (conquest disbands every unit of the nation)", () => {
    const { s, t, city, big, second, next } = board();
    const enemies = attackers(s, t, city, [100]);
    const finals = [...at(s, [big, second], city), { unit: next, at: [city[0] + 1, city[1]] as Sq }];
    // The capital: the empty square the enemy stands next to.
    const capital: Sq = [city[0] - 1, city[1]];
    expect(eligibleHolders(input(s, t, finals, enemies, { capital: () => capital }))).toEqual([]);
    // Its own square, held: it stands.
    expect(eligibleHolders(input(s, t, finals, enemies, { capital: () => city })).map((h) => h.unit)).toEqual([big]);
  });

  it('not eligible: an attack the stack might not survive (6× its troops)', () => {
    const { s, t, city, big, second, next } = board();
    const enemies = attackers(s, t, city, Array.from({ length: 12 }, () => 200));
    const holders = eligibleHolders(input(s, t, [...at(s, [big, second], city), { unit: next, at: [city[0] + 1, city[1]] }], enemies));
    expect(holders.filter((h) => h.unit === big)).toEqual([]);
  });

  it("not eligible by recon: a stack that looks small but recon shows big", () => {
    const { s, t, city, big, second, next } = board();
    const enemies = attackers(s, t, city, [150]);
    const finals = [...at(s, [big, second], city), { unit: next, at: [city[0] + 1, city[1]] as Sq }];
    expect(eligibleHolders(input(s, t, finals, enemies)).map((h) => h.unit)).toContain(big);
    expect(eligibleHolders(input(s, t, finals, enemies, { recon: () => 2000 })).map((h) => h.unit)).not.toContain(big);
  });

  it('the attack by recon and icons: troops as recon shows them, at the quality the icons show', () => {
    const eligible = (icon: number, troops: number) => {
      const { s, t, city, big, second, next } = board();
      const enemies = attackers(s, t, city, [150]).map((e) => ({ ...e, icon }));
      const finals = [...at(s, [big, second], city), { unit: next, at: [city[0] + 1, city[1]] as Sq }];
      return eligibleHolders(input(s, t, finals, enemies, { recon: () => troops })).some((h) => h.unit === big);
    };
    // 1,500 hobgoblins (quality 2) are beaten off; as many plain infantry (3) are not.
    expect(eligible(14, 1500)).toBe(true);
    expect(eligible(5, 1500)).toBe(false);
    // 1,000 plain infantry are beaten off; as many minotaurs (6) or Soth's undead (7) are not.
    expect(eligible(5, 1000)).toBe(true);
    expect(eligible(9, 1000)).toBe(false);
    expect(eligible(17, 1000)).toBe(false);
  });

  const holder = (unit: number, at: Sq, dragons: number, threat: number, ownDragons = false): Holder => ({ unit, at, dragons, threat, ownDragons });

  it('allocation: a lance to the most dragons, an orb to the most dragons where the stack has none of its own, gnome and medallion to the biggest attacks', () => {
    const { s, ws } = board();
    const [h1, h2, h3, h4, h5, a, b, c, d] = ws.slice(3, 12).map((sl) => s.peek(SL + sl + 180));
    for (const [u, item] of [[a, LANCE], [b, ORB], [c, GNOME], [d, MEDALLION]] as const) setItem(s, u!, item);
    const holders = [holder(h1!, [1, 1], 3, 500, true), holder(h2!, [2, 2], 2, 400), holder(h3!, [3, 3], 0, 2000), holder(h4!, [4, 4], 0, 1500), holder(h5!, [5, 5], 0, 100)];
    const items = [d, c, b, a].map((u, i) => ({ unit: u!, at: [20 + i, 20] as Sq }));
    const moved = new Map(allocateItems(s, items, holders).map((x) => [x.from, x.to]));
    expect(moved.get(a!)).toBe(h1); // the lance: 3 dragons (our dragons there don't matter)
    expect(moved.get(b!)).toBe(h2); // the orb: not where we have dragons
    expect(moved.get(c!)).toBe(h3); // the gnome: the biggest attack
    expect(moved.get(d!)).toBe(h4); // the medallion: the next biggest
  });

  it('allocation: an item on an eligible holder stays on a tie, and with no threat anywhere', () => {
    const { s, ws } = board();
    const [h1, h2] = ws.slice(3, 5).map((sl) => s.peek(SL + sl + 180));
    setItem(s, h2!, GNOME);
    expect(allocateItems(s, [{ unit: h2!, at: [2, 2] }], [holder(h1!, [1, 1], 0, 900), holder(h2!, [2, 2], 0, 900)])).toEqual([]);
    expect(allocateItems(s, [{ unit: h2!, at: [2, 2] }], [holder(h1!, [1, 1], 0, 0), holder(h2!, [2, 2], 0, 0)])).toEqual([]);
  });

  it('allocation: an item on a unit no longer eligible goes to an eligible one even with no threat', () => {
    const { s, ws } = board();
    const [h1, x] = ws.slice(3, 5).map((sl) => s.peek(SL + sl + 180));
    setItem(s, x!, MEDALLION);
    expect(allocateItems(s, [{ unit: x!, at: [9, 9] }], [holder(h1!, [1, 1], 0, 0)])).toEqual([{ from: x, fromAt: [9, 9], to: h1, toAt: [1, 1] }]);
  });

  it('spots: a holder outside a fort is at risk only against an attack it might not come through', () => {
    const { s, t, city, big, second } = board();
    const grass: Sq = [city[0] - 3, city[1]];
    const finals = at(s, [big, second], grass);
    setItem(s, big, MEDALLION);
    const weak = attackers(s, t, [grass[0] + 3, grass[1]], [100]);
    expect(itemSpots(input(s, t, finals, weak), [big]).get(big)!.atRisk).toBe(false);
    const strong = attackers(s, t, [grass[0] + 3, grass[1]], Array.from({ length: 12 }, () => 200));
    expect(itemSpots(input(s, t, finals, strong), [big]).get(big)!.atRisk).toBe(true);
  });

  it('the keep rule (v27-keep): an item on a holder not eligible but not at risk moves only to a place wanting it as much', () => {
    const { s, ws } = board();
    const [h1, x] = ws.slice(3, 5).map((sl) => s.peek(SL + sl + 180));
    setItem(s, x!, MEDALLION);
    const item = [{ unit: x!, at: [9, 9] as Sq }];
    const spot = (threat: number, atRisk: boolean) => new Map([[x!, { ...holder(x!, [9, 9], 0, threat), atRisk }]]);
    expect(allocateItems(s, item, [holder(h1!, [1, 1], 0, 500)], spot(900, false))).toEqual([]); // stays at the front
    expect(allocateItems(s, item, [holder(h1!, [1, 1], 0, 900)], spot(900, false))).toEqual([{ from: x, fromAt: [9, 9], to: h1, toAt: [1, 1] }]);
    expect(allocateItems(s, item, [holder(h1!, [1, 1], 0, 0)], spot(900, true))).toEqual([{ from: x, fromAt: [9, 9], to: h1, toAt: [1, 1] }]); // at risk: off it goes
    expect(allocateItems(s, item, [holder(h1!, [1, 1], 0, 0)], spot(0, false))).toEqual([]); // nowhere wants it: it stays
  });

  it('allocation: a holder is emptied before it is given another item (the lance displaces the gnome)', () => {
    const { s, ws } = board();
    const [h1, h2, l] = ws.slice(3, 6).map((sl) => s.peek(SL + sl + 180));
    setItem(s, h1!, GNOME);
    setItem(s, l!, LANCE);
    const out = allocateItems(s, [{ unit: h1!, at: [1, 1] }, { unit: l!, at: [9, 9] }], [holder(h1!, [1, 1], 4, 900), holder(h2!, [2, 2], 0, 800)]);
    expect(out).toEqual([{ from: h1, fromAt: [1, 1], to: h2, toAt: [2, 2] }, { from: l, fromAt: [9, 9], to: h1, toAt: [1, 1] }]);
  });

  it('one wizard carries every item in turn, then goes to its station; one it cannot reach is left', () => {
    const { s, t } = emptyBoard();
    const ws = slots(s, WHITESTONE);
    const unit = (i: number, q: Sq) => put(s, t, WHITESTONE, ws[i]!, q[0], q[1], UnitType.Infantry, NATION, { troops: 200, quality: 3, op: 6 });
    const a1 = unit(0, [32, 10]), b1 = unit(1, [44, 10]), a2 = unit(2, [26, 10]), b2 = unit(3, [35, 13]);
    setItem(s, a1, ORB);
    setItem(s, a2, GNOME);
    const w = put(s, t, WHITESTONE, ws[4]!, 38, 16, UnitType.Wizard, NATION, { troops: 1, op: 6 });
    const round = planItemRound({ s, t, viewer: WHITESTONE, wizard: { unit: w, at: [38, 16], station: [35, 13] },
      transfers: [{ from: a1, fromAt: [32, 10], to: b1, toAt: [44, 10] }, { from: a2, fromAt: [26, 10], to: b2, toAt: [35, 13] }] });
    expect(round.done).toEqual([a1, a2]);
    const gives = round.intents.filter((i) => i.kind === 'item').map((i) => [i.unit, i.kind === 'item' ? i.to : 0]);
    expect(gives).toEqual([[a1, w], [w, b1], [a2, w], [w, b2]]);
    // It ends at its station: by a last move there, or with its last handover made there.
    const last = round.intents.at(-1)!;
    expect(last.kind === 'item' ? last.at : end(s, last as Extract<Intent, { kind: 'move' }>)).toEqual([35, 13]);
    // Unreachable: a holder ringed 5 squares out by the enemy. Left, and the next still made.
    const hl = slots(s, HIGHLORD);
    let i = 0;
    for (let y = 5; y <= 15; y++) for (let x = 27; x <= 37; x++) if (Math.max(Math.abs(x - 32), Math.abs(y - 10)) === 5) put(s, t, HIGHLORD, hl[i++]!, x, y, UnitType.Infantry, NERAKA, { troops: 200 });
    const cut = planItemRound({ s, t, viewer: WHITESTONE, wizard: { unit: w, at: [38, 16], station: [38, 16] },
      transfers: [{ from: a1, fromAt: [32, 10], to: b1, toAt: [44, 10] }, { from: a2, fromAt: [26, 10], to: b2, toAt: [35, 13] }] });
    expect(cut.done).toEqual([a2]);
  });
});
