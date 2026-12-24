// Our wizards: items ferried by a wizard (module D's ITEM reaches 4
// squares), and each wizard's station at the end of the turn: a capital, never alone, one in
// each defendable capital the enemy could attack.

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame } from '../test-support/original-game';
import { SL } from '../engine/state/block';
import { readUnit, type Side, UnitType, writeUnit } from '../engine/state/units';
import { directionOffset } from '../engine/state/map';
import type { StateBlock } from '../engine/state/block';
import { emptyBoard, HIGHLORD, NERAKA, put, WHITESTONE } from './test-board';
import { planItemMove, planWizardStations } from './wizards';
import type { Intent } from './movement-driver';
import type { Sq } from './front';
import { originalGame } from '../test-support/original-game';
import { originalFile } from '../test-support/lockstep';
import { compiledData } from '../original/compiled';
import { UD, unitArray } from '../engine/state/block';
import { nationStatus, NationStatus } from '../engine/state/nations';
import { WhitestoneAi } from './whitestone';
import { STRATEGIES } from './strategy';
import { CAPITALS } from './roles';
import { iconOf } from './test-board';
import { rndFrom } from '../site/simulate';
import { loadMapTables } from '../engine/foundations';

const have = !!loadOriginalDisks() && haveOriginalGame('whitestoneMoving');
const NATION = 13;
const ORB = 2;
/** The holder, the unit to have the item (12 squares east), and the wizard between them. */
const A: Sq = [32, 10], B: Sq = [44, 10], W: Sq = [38, 16];
const dist = (a: Sq, b: Sq) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));

/** Slots of `side` holding units (some slots are empty: 255). */
const slots = (s: StateBlock, side: Side) => Array.from({ length: 180 }, (_, i) => i).filter((i) => s.peek(SL + i + side * 180) !== 255);

function board(withWizard = true) {
  const { s, t } = emptyBoard();
  const [s1, s2, s3] = slots(s, WHITESTONE);
  const holder = put(s, t, WHITESTONE, s1!, A[0], A[1], UnitType.Infantry, NATION, { troops: 200, quality: 3, op: 6 });
  const u = readUnit(s, holder);
  u.item = ORB;
  writeUnit(s, holder, u);
  const taker = put(s, t, WHITESTONE, s2!, B[0], B[1], UnitType.Infantry, NATION, { troops: 200, quality: 3, op: 6 });
  const wizard = withWizard ? put(s, t, WHITESTONE, s3!, W[0], W[1], UnitType.Wizard, NATION, { troops: 1, quality: 3, op: 6 }) : undefined;
  return { s, t, holder, taker, wizard };
}

/** Enemy infantry on every square at distance `r` from `c` (a closed ring: a step changes the distance by 1 at most). */
function ring(s: StateBlock, t: ReturnType<typeof emptyBoard>['t'], c: Sq, r: number) {
  const free = slots(s, HIGHLORD);
  let i = 0;
  for (let y = c[1] - r; y <= c[1] + r; y++) for (let x = c[0] - r; x <= c[0] + r; x++) {
    if (dist([x, y], c) === r) put(s, t, HIGHLORD, free[i++]!, x, y, UnitType.Infantry, NERAKA, { troops: 200 });
  }
}

/** Where a move intent ends. */
function end(s: StateBlock, i: Extract<Intent, { kind: 'move' }>): Sq {
  let [x, y] = i.at;
  for (const d of i.path) { const [dx, dy] = directionOffset(s, d); x += dx; y += dy; }
  return [x, y];
}

describe.skipIf(!have)('wizards', () => {
  it('items: within 4 squares, the holder hands it over itself', () => {
    const { s, t, holder } = board(false);
    const near: Sq = [A[0] + 3, A[1] + 1];
    const close = put(s, t, WHITESTONE, slots(s, WHITESTONE)[3]!, near[0], near[1], UnitType.Infantry, NATION, { troops: 200, quality: 3, op: 6 });
    expect(planItemMove({ s, t, viewer: WHITESTONE, request: { from: holder, to: close }, wizards: [] }))
      .toEqual({ intents: [{ kind: 'item', unit: holder, at: A, to: close }] });
  });

  it('items: further, a wizard goes to the holder, takes it, hands it over, and goes back', () => {
    const { s, t, holder, taker, wizard } = board();
    const plan = planItemMove({ s, t, viewer: WHITESTONE, request: { from: holder, to: taker }, wizards: [{ unit: wizard!, at: W }] });
    expect('intents' in plan).toBe(true);
    if (!('intents' in plan)) return;
    expect(plan.wizard).toBe(wizard);
    expect(plan.intents.map((i) => i.kind)).toEqual(['move', 'item', 'move', 'item', 'move']);
    const [go, take, on, give, back] = plan.intents as [Extract<Intent, { kind: 'move' }>, Extract<Intent, { kind: 'item' }>, Extract<Intent, { kind: 'move' }>, Extract<Intent, { kind: 'item' }>, Extract<Intent, { kind: 'move' }>];
    expect(go.at).toEqual(W);
    expect(dist(end(s, go), A)).toBeLessThanOrEqual(4);
    expect(take).toEqual({ kind: 'item', unit: holder, at: A, to: wizard });
    expect(on.at).toEqual(end(s, go));
    expect(dist(end(s, on), B)).toBeLessThanOrEqual(4);
    expect(give).toEqual({ kind: 'item', unit: wizard, at: end(s, on), to: taker });
    expect(back.at).toEqual(end(s, on));
    expect(end(s, back)).toEqual(W);
  });

  it('items: a holder surrounded on all 8 sides is still within reach (the wizard stops 2–4 squares off)', () => {
    const { s, t, holder, taker, wizard } = board();
    ring(s, t, A, 1);
    const plan = planItemMove({ s, t, viewer: WHITESTONE, request: { from: holder, to: taker }, wizards: [{ unit: wizard!, at: W }] });
    expect('intents' in plan).toBe(true);
    if (!('intents' in plan)) return;
    const stop = end(s, plan.intents[0] as Extract<Intent, { kind: 'move' }>);
    expect(dist(stop, A)).toBeGreaterThanOrEqual(2);
    expect(dist(stop, A)).toBeLessThanOrEqual(4);
  });

  it('items: a holder ringed 5 squares out is out of reach: nothing moves, the item stays', () => {
    const { s, t, holder, taker, wizard } = board();
    ring(s, t, A, 5);
    expect(planItemMove({ s, t, viewer: WHITESTONE, request: { from: holder, to: taker }, wizards: [{ unit: wizard!, at: W }] }))
      .toEqual({ problem: 'no wizard can reach both ends' });
  });

  it('items: the unit to have it ringed 5 squares out: the item is never picked up', () => {
    const { s, t, holder, taker, wizard } = board();
    ring(s, t, B, 5);
    expect(planItemMove({ s, t, viewer: WHITESTONE, request: { from: holder, to: taker }, wizards: [{ unit: wizard!, at: W }] }))
      .toEqual({ problem: 'no wizard can reach both ends' });
  });

  it('items: a wizard holding an item of its own cannot take another', () => {
    const { s, t, holder, taker, wizard } = board();
    const u = readUnit(s, wizard!);
    u.item = 3;
    writeUnit(s, wizard!, u);
    expect(planItemMove({ s, t, viewer: WHITESTONE, request: { from: holder, to: taker }, wizards: [{ unit: wizard!, at: W }] }))
      .toEqual({ problem: 'no wizard free' });
  });

  /** Two wizards, and three capitals (squares here): `troops` where our troops end the turn. */
  function stations(threat: (q: Sq) => number, opts: { capitals?: Sq[]; troops?: Sq[] } = {}) {
    const { s, t } = emptyBoard();
    const [s1, s2] = slots(s, WHITESTONE);
    const w1 = put(s, t, WHITESTONE, s1!, A[0], A[1], UnitType.Wizard, NATION, { troops: 1, op: 6 });
    const w2 = put(s, t, WHITESTONE, s2!, W[0], W[1], UnitType.Wizard, NATION, { troops: 1, op: 6 });
    const capitals = opts.capitals ?? [A, B, W];
    const troops = opts.troops ?? [A, B, W];
    return { w1, w2, ...planWizardStations({ s, t, viewer: WHITESTONE, wizards: [{ unit: w1, at: A }, { unit: w2, at: W }],
      capitals, threat, troopsAt: (q) => troops.some((p) => p[0] === q[0] && p[1] === q[1]),
      troops, room: () => true }) };
  }

  it('stations: a capital the enemy could attack gets one wizard, the nearest; the other stays in its capital', () => {
    const { w1, w2, moves, purposes } = stations((q) => (q[0] === B[0] && q[1] === B[1] ? 900 : 0));
    expect(moves).toEqual([{ unit: w2, from: W, to: B }]);
    expect(purposes.get(w1)).toBe('wizard: in a capital');
  });

  it("stations: never a doomed nation's capital (not among the defendable ones): its wizard leaves for one that is", () => {
    const { w1, moves } = stations(() => 0, { capitals: [B, W] });
    expect(moves.find((m) => m.unit === w1)?.to).toEqual(W);
  });

  it('stations: never alone: a wizard leaves a capital without troops for one with them', () => {
    const { w1, w2, moves } = stations(() => 0, { troops: [B, W] });
    const to = moves.find((m) => m.unit === w1)!.to;
    expect([B, W].some((q) => q[0] === to[0] && q[1] === to[1])).toBe(true);
    expect(moves.find((m) => m.unit === w2)).toBeUndefined();
  });

  describe('in the player (v26)', () => {
    const SILVANESTI = 18;
    function game() {
      const g = originalGame('whitestoneMoving');
      const s = g.state();
      const t = loadMapTables(g.ram().slice(0x0b00, 0x0d80), originalFile('DRAW.F'));
      const ai = (itemRequests?: () => { from: number; to: number }[]) => new WhitestoneAi({ baseOpTable: compiledData(originalFile('S')).slice(27).map(Number),
        rnd: rndFrom(1), watchMovement: true, strategy: STRATEGIES.v26!, itemRequests });
      return { s, t, ai };
    }
    const at = (s: StateBlock, unit: number): Sq => { const p = UD + (s.peek(unitArray(7) + unit) + WHITESTONE * 180) * 4; return [s.peek(p), s.peek(p + 1)]; };
    /** Our units on the map, by nation. */
    const ours = (s: StateBlock, t: ReturnType<typeof emptyBoard>['t']) => slots(s, WHITESTONE)
      .filter((sl) => s.peek(UD + (sl + 180) * 4) <= t.maxX && s.peek(unitArray(7) + s.peek(SL + sl + 180)) === sl).map((sl) => s.peek(SL + sl + 180));
    function makeWizard(s: StateBlock, unit: number) {
      const u = readUnit(s, unit);
      u.type = UnitType.Wizard;
      u.item = 0;
      writeUnit(s, unit, u);
      s.poke(unitArray(6) + unit, UnitType.Wizard * 3 + WHITESTONE);
      s.poke(UD + (s.peek(unitArray(7) + unit) + WHITESTONE * 180) * 4 + 2, 64 + iconOf(UnitType.Wizard) + 17 * WHITESTONE);
    }
    const endOf = (s: StateBlock, plan: Intent[], unit: number, from: Sq): Sq => {
      const moves = plan.filter((i): i is Extract<Intent, { kind: 'move' }> => i.kind === 'move' && i.unit === unit);
      return moves.length ? end(s, moves.at(-1)!) : from;
    };

    it("a wizard in Silvanesti (a doomed defence) leaves it for another capital, where our troops end the turn", () => {
      const { s, t, ai } = game();
      expect(nationStatus(s, SILVANESTI)).toBe(NationStatus.AlliedWhitestone);
      const w = ours(s, t).find((u) => readUnit(s, u).nation === SILVANESTI && readUnit(s, u).type === UnitType.Leader)!;
      makeWizard(s, w);
      const plan = ai().planMovement(s, t);
      const to = endOf(s, plan, w, at(s, w));
      expect(CAPITALS.some((q) => q[0] === to[0] && q[1] === to[1])).toBe(true);
      expect(to).not.toEqual(CAPITALS[SILVANESTI]);
      const a = new WhitestoneAi({ baseOpTable: compiledData(originalFile('S')).slice(27).map(Number), rnd: rndFrom(1), watchMovement: true, strategy: STRATEGIES.v26! });
      a.planMovement(s, t);
      expect(a.purposes.get(w)).toMatch(/^wizard: /);
    });

    it("an item request: after every unit's move, from where they end the turn, the orb goes from its holder to the unit to have it", () => {
      const { s, t, ai } = game();
      const foot = ours(s, t).filter((u) => [UnitType.Infantry, UnitType.Cavalry].includes(readUnit(s, u).type) && readUnit(s, u).nation !== SILVANESTI);
      const w = foot[0]!;
      makeWizard(s, w);
      const [from, to] = [foot[1]!, foot.at(-1)!];
      const x = readUnit(s, from);
      x.item = ORB;
      writeUnit(s, from, x);
      const plan = ai(() => [{ from, to }]).planMovement(s, t);
      const gives = plan.filter((i): i is Extract<Intent, { kind: 'item' }> => i.kind === 'item');
      expect(gives[0]!.unit).toBe(from);
      expect(gives.at(-1)!.to).toBe(to);
      const lastMove = plan.reduce((m, i, k) => (i.kind !== 'item' && i.kind !== 'attack' && i.unit !== w ? k : m), -1);
      expect(plan.indexOf(gives[0]!)).toBeGreaterThan(lastMove);
    });
  });
});
