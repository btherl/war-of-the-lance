// The computer Whitestone playing whole games against the classic computer Highlord, in
// the engine: it must answer every key of every phase and reach GAME OVER.

import { describe, expect, it } from 'vitest';
import { emptyBoard, put, WHITESTONE as WHITESTONE_SIDE } from './test-board';
import { haveOriginalGame } from '../test-support/original-game';
import { UnitType } from '../engine/state/units';

import { quickRun } from '../test-support/slow';
import { loadOriginalDisks } from '../test-support/originals';
import { originalFile } from '../test-support/lockstep';
import { compiledData } from '../original/compiled';
import { Game } from '../engine/game';
import { type KeyWait, Module } from '../engine/rules/context';
import { TU, UN } from '../engine/state/block';
import { seedOnOriginalCycle } from '../engine/applesoft/rnd';
import { RdosSaveDisk } from '../engine/save/save-disk';
import { renamedDisk } from '../test-support/save-disks';
import { WhitestoneAi } from './whitestone';
import { LATEST, STRATEGIES } from './strategy';
import { roleOf } from './roles';
import type { Intent } from './movement-driver';
import { countryAt, directionOffset } from '../engine/state/map';
import { readUnit } from '../engine/state/units';
import { nationStatus, NationStatus, setNationStatus } from '../engine/state/nations';
import { rndFrom } from '../site/simulate';

const disks = loadOriginalDisks();
const SEEDS = (process.env.AI_SEEDS ?? '1').split(',').map(Number);

describe.skipIf(quickRun || !disks)('strategy variants', () => {
  it("hold: in the first movement phase, every marching nation's unit stays in its own country", () => {
    const game = Game.fromBoot(disks!, seedOnOriginalCycle(1013), new RdosSaveDisk(renamedDisk({ SYSTEMBOOT: 'XYSTEMBOOT' })), { humanTiming: true });
    const opts = { baseOpTable: compiledData(originalFile('S')).slice(27).map(Number), rnd: rndFrom(1), watchMovement: true };
    const ai = new WhitestoneAi(opts);
    const gen = game.play();
    let ev = gen.next(0);
    for (let keys = 0; keys < 100_000 && !ev.done && !(game.module === Module.Movement && ev.value.kind !== 'module'); keys++) {
      if (ev.value.kind === 'module') { ev = gen.next(0); continue; }
      const wait = ev.value as KeyWait;
      const key = game.module === Module.Opening
        ? (wait.kind === 'menu' && wait.title === 'NEW OR SAVED GAME' ? (wait.selected === 0 ? ' ' : 'J') : wait.kind === 'menu' && wait.title === 'OPTIONS' ? (wait.selected === 8 ? ' ' : 'M') : ' ')
        : ai.key(wait, game.module, game.state, game.mapTables);
      ev = gen.next(key.charCodeAt(0));
    }
    expect(game.module).toBe(Module.Movement);
    const s = game.state;
    // The starting allies didn't join by a declaration of war.
    ai.key(ev.value as KeyWait, game.module, s, game.mapTables);
    expect([...ai.joinedByWar]).toEqual([]);
    const ends = (plan: Intent[]) => plan.filter((i) => i.kind === 'move').map((i) => {
      let [x, y] = i.at;
      for (const d of i.path) { const [dx, dy] = directionOffset(s, d); x += dx; y += dy; }
      return { nation: readUnit(s, i.unit).nation, from: countryAt(s, ...i.at), to: countryAt(s, x, y) };
    });
    const marching = (e: { nation: number; from: number }) => e.from === e.nation && roleOf(e.nation, new Set()) === 'march';
    // Version two marches some of them out; holding, none leave.
    expect(ends(new WhitestoneAi({ ...opts, strategy: STRATEGIES.v2! }).planMovement(s, game.mapTables)).filter(marching).some((e) => e.to !== e.nation)).toBe(true);
    const held = ends(new WhitestoneAi({ ...opts, strategy: STRATEGIES.hold! }).planMovement(s, game.mapTables)).filter(marching);
    expect(held.filter((e) => e.to !== e.nation)).toEqual([]);
  }, 600_000);
});

describe.skipIf(quickRun || !disks)('diplomacy', () => {
  it("v3: by turn 10 it has won allies, and Silvanesti's diplomats are no longer wasted on Silvanesti", () => {
    const game = Game.fromBoot(disks!, seedOnOriginalCycle(1013), new RdosSaveDisk(renamedDisk({ SYSTEMBOOT: 'XYSTEMBOOT' })), { humanTiming: true });
    const ai = new WhitestoneAi({ baseOpTable: compiledData(originalFile('S')).slice(27).map(Number), rnd: rndFrom(1), watchMovement: true, strategy: STRATEGIES.v3! });
    const gen = game.play();
    let ev = gen.next(0);
    for (let keys = 0; keys < 200_000 && !ev.done && game.state.peek(TU) < 10; keys++) {
      if (ev.value.kind === 'module') { ev = gen.next(0); continue; }
      const wait = ev.value as KeyWait;
      const key = game.module === Module.Opening
        ? (wait.kind === 'menu' && wait.title === 'NEW OR SAVED GAME' ? (wait.selected === 0 ? ' ' : 'J') : wait.kind === 'menu' && wait.title === 'OPTIONS' ? (wait.selected === 8 ? ' ' : 'M') : ' ')
        : ai.key(wait, game.module, game.state, game.mapTables);
      ev = gen.next(key.charCodeAt(0));
    }
    const s = game.state;
    expect(s.peek(TU)).toBe(10);
    const allies = Array.from({ length: 25 }, (_, n) => n).filter((n) => nationStatus(s, n) === NationStatus.AlliedWhitestone);
    expect(allies.length).toBeGreaterThan(2);
    expect([36, 37].map((i) => s.peek(TU + 334 + i))).not.toContain(18);
  }, 600_000);
});

describe.skipIf(quickRun || !disks)('the computer Whitestone plays whole games', () => {
  // (The latest version only: the earlier ones are kept for studies, not played here.)
  for (const seed of SEEDS) for (const name of [LATEST]) {
    it(`${name}, seed ${seed}: to GAME OVER against the computer Highlord`, () => {
      const game = Game.fromBoot(disks!, seedOnOriginalCycle(seed * 1013), new RdosSaveDisk(renamedDisk({ SYSTEMBOOT: 'XYSTEMBOOT' })), { humanTiming: true });
      const ai = new WhitestoneAi({ baseOpTable: compiledData(originalFile('S')).slice(27).map(Number), rnd: rndFrom(seed), watchMovement: true, strategy: STRATEGIES[name]! });
      const gen = game.play();
      let ev = gen.next(0);
      let keys = 0, lastTurn = 0;
      const perTurn: number[] = [];
      for (; keys < 400_000 && !ev.done; keys++) {
        while (!ev.done && ev.value.kind === 'module') ev = gen.next(0);
        if (ev.done) break;
        const wait = ev.value as KeyWait;
        if (wait.kind === 'space' && wait.screen === 'game over') break;
        let key: string;
        if (game.module === Module.Opening) {
          // A new game with the default options (the computer plays the Highlord).
          key = wait.kind === 'menu' && wait.title === 'NEW OR SAVED GAME' ? (wait.selected === 0 ? ' ' : 'J')
            : wait.kind === 'menu' && wait.title === 'OPTIONS' ? (wait.selected === 8 ? ' ' : 'M') : ' ';
        } else key = ai.key(wait, game.module, game.state, game.mapTables);
        const turn = game.state.peek(TU);
        if (turn !== lastTurn) { perTurn.push(keys); lastTurn = turn; }
        ev = gen.next(key.charCodeAt(0));
      }
      const s = game.state;
      const score = s.peek(TU + 4) * 256 + s.peek(TU + 5) - 30000;
      console.log(`${name} seed ${seed}: ${keys} keys, turn ${s.peek(TU)}, Highlord computer ${s.peek(UN + 20)}, score ${score}`);
      console.log('plans', ai.history.map((h) => `t${h.turn}:${h.moves}m/${h.attacks}a/${h.atBase}b`).join(' '));
      expect(ev.done).toBe(false);
      const w = ev.value as KeyWait;
      expect(w.kind === 'space' && w.screen === 'game over', `no GAME OVER after ${keys} keys (turn ${s.peek(TU)}, module ${game.module})`).toBe(true);
    }, 1_800_000);
  }
});

describe.skipIf(!disks || !haveOriginalGame('whitestoneMoving'))('garrisons and ferries', () => {
  it("a marching island nation's home garrison never waits for a ferry: it isn't mustered or shipped", () => {
    const { s, t } = emptyBoard();
    s.poke(TU + 607 + 3, 50); // Gunthar, Whitestone's
    const strong = put(s, t, WHITESTONE_SIDE, 40, 3, 24, UnitType.Infantry, 3, { troops: 200, op: 4, quality: 4, fatigue: 0 });
    const mid = put(s, t, WHITESTONE_SIDE, 41, 3, 24, UnitType.Infantry, 3, { troops: 160, op: 4, quality: 4, fatigue: 0 });
    const weak = put(s, t, WHITESTONE_SIDE, 42, 3, 24, UnitType.Infantry, 3, { troops: 90, op: 4, quality: 4, fatigue: 0 });
    put(s, t, WHITESTONE_SIDE, 43, 6, 24, UnitType.Fleet, 3, { troops: 20, op: 40 });
    const ai = new WhitestoneAi({ baseOpTable: compiledData(originalFile('S')).slice(27).map(Number), rnd: rndFrom(1), watchMovement: true, strategy: STRATEGIES['v10-strait']! });
    const plan = ai.planMovement(s, t);
    // The capital's garrison (the strongest) stays, and so does the home garrison (the
    // weakest): never shipped or sent to a muster square. The other goes to the muster at
    // (5, 24), by the fleet.
    const shipped = (u: number) => plan.some((i) => i.kind === 'ship' && i.cargo.includes(u));
    const end = (u: number) => {
      const i = plan.find((x) => x.unit === u);
      if (!i || i.kind === 'attack' || i.kind === 'item') return undefined;
      let [x, y] = i.at;
      for (const d of i.path) { const [dx, dy] = directionOffset(s, d); x += dx; y += dy; }
      return [x, y];
    };
    // (All three in the capital, a fortified city: digging in there is staying put.)
    expect(end(strong)).toBeUndefined();
    expect(shipped(weak)).toBe(false);
    expect(end(weak)).toBeUndefined();
    expect(end(mid)).toEqual([5, 24]);
  });
});

describe.skipIf(!disks || !haveOriginalGame('whitestoneMoving'))('joined by war', () => {
  it("an ally won by Whitestone's own diplomacy did not join by war; one that joined in the Highlord's turn did", () => {
    const { s, t } = emptyBoard();
    const ai = new WhitestoneAi({ baseOpTable: compiledData(originalFile('S')).slice(27).map(Number), rnd: rndFrom(1) });
    const hero: KeyWait = { kind: 'menu', title: 'HERO', options: ['REST', 'GO ON'], selected: 0 };
    const menu: KeyWait = { kind: 'menu', title: 'DIPLOMACY', options: ['EXIT'], selected: 0 };
    for (const n of [3, 20]) setNationStatus(s, n, NationStatus.Neutral);
    s.poke(TU + 1, 1);
    // (The nations' status is first taken in Whitestone's first movement phase.)
    ai.key({ kind: 'menu', title: 'MOVEMENT', options: ['END'], selected: 0 }, Module.Movement, s, t);
    // Whitestone's diplomacy phase: Gunthar joins by its alliance, and the phase goes on (the deploying, its menu).
    ai.key(menu, Module.Diplomacy, s, t);
    setNationStatus(s, 3, NationStatus.AlliedWhitestone);
    ai.key(menu, Module.Diplomacy, s, t);
    s.poke(TU + 1, 0);
    // The Highlord's turn: the Highlord declares war on Tarsis, which sides with Whitestone.
    setNationStatus(s, 20, NationStatus.AlliedWhitestone);
    ai.key(hero, Module.Quests, s, t);
    expect([...ai.joinedByWar]).toEqual([20]);
  });
});
