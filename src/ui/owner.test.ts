// Who answers each key wait in the browser game: the human, the computer Whitestone, or nobody
// (an automatic key). Real waits, from a computer-against-computer game.

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { originalFile } from '../test-support/lockstep';
import { compiledData } from '../original/compiled';
import { Game } from '../engine/game';
import { type KeyWait, Module } from '../engine/rules/context';
import { StateBlock, TU, UN } from '../engine/state/block';
import { Side } from '../engine/state/units';
import { seedOnOriginalCycle } from '../engine/applesoft/rnd';
import { RdosSaveDisk } from '../engine/save/save-disk';
import { renamedDisk } from '../test-support/save-disks';
import { WhitestoneAi } from '../ai/whitestone';
import { rndFrom } from '../site/simulate';
import { answeredBy, autoKey, lingerOf, ownerOf, pauseStatus, playersOf } from './owner';

const disks = loadOriginalDisks();

type Seen = { wait: KeyWait; module: number; owner: Side | 'nobody'; mover: number; game: Game };

describe.skipIf(!disks)('who answers each wait', () => {
  /** Play a computer-against-computer game until each wanted wait has been seen. */
  const found = (() => {
    const out: Record<'dMove' | 'iDisplay' | 'fOrders' | 'aArrival' | 'display', Seen | undefined> = { dMove: undefined, iDisplay: undefined, fOrders: undefined, aArrival: undefined, display: undefined };
    let game: Game | undefined;
    const run = () => {
      if (game) return;
      game = Game.fromBoot(disks!, seedOnOriginalCycle(1013), new RdosSaveDisk(renamedDisk({ SYSTEMBOOT: 'XYSTEMBOOT' })), { humanTiming: true, whitestone: true });
      const ai = new WhitestoneAi({ baseOpTable: compiledData(originalFile('S')).slice(27).map(Number), rnd: rndFrom(1), watchMovement: true });
      const gen = game.play();
      let ev = gen.next(0);
      // NEW GAME, down to B, toggle it, down to PLAY GAME, space.
      for (const k of ' M MMMMMMMM ') {
        while (!ev.done && ev.value.kind === 'module') ev = gen.next(0);
        ev = gen.next(k.charCodeAt(0));
      }
      for (let keys = 0; keys < 200_000 && !ev.done && Object.values(out).some((v) => !v); keys++) {
        while (!ev.done && ev.value.kind === 'module') ev = gen.next(0);
        if (ev.done) break;
        const wait = ev.value as KeyWait;
        const s = game.state;
        const mover = s.peek(TU + 1);
        const m = game.module;
        const at = (): Seen => ({ wait, module: m, owner: ownerOf(wait, m, s), mover, game: game! });
        if (!out.dMove && m === Module.Movement && mover === 1) out.dMove = at();
        if (!out.display && wait.kind === 'menu' && wait.title === 'DISPLAY BATTLE?') out.display = at();
        if (!out.iDisplay && m === Module.BattleDisplay) out.iDisplay = at();
        if (!out.fOrders && m === Module.Combat && mover === 0 && wait.kind === 'menu' && wait.title === 'WHITESTONE ORDERS:') out.fOrders = at();
        if (!out.aArrival && m === Module.Reinforcements && mover === 1 && wait.kind === 'space') out.aArrival = at();
        // (The AI answers DISPLAY BATTLE? with NO; say YES, so module I's screens appear.)
        const key = wait.kind === 'menu' && wait.title === 'DISPLAY BATTLE?' ? (wait.selected === 1 ? ' ' : 'K') : ai.key(wait, m, s, game.mapTables);
        ev = gen.next(key.charCodeAt(0));
      }
    };
    return () => { run(); return out; };
  })();

  it("a movement wait in Whitestone's turn is Whitestone's own, and the computer answers", () => {
    const w = found().dMove!;
    expect(w, 'a D wait').toBeDefined();
    expect(w.owner).toBe(1);
    expect(playersOf(w.game)).toEqual({ highlord: 'computer', whitestone: 'computer' });
    expect(answeredBy(w.owner, playersOf(w.game))).toBe('ai');
  }, 600_000);

  it('a battle display belongs to nobody: automatic with two computers, the human\'s with a human Highlord', () => {
    const w = found().iDisplay!;
    expect(w, 'an I wait').toBeDefined();
    expect(w.owner).toBe('nobody');
    const both = playersOf(w.game);
    expect(answeredBy(w.owner, both)).toBe('auto');
    expect(answeredBy(w.owner, { ...both, highlord: 'human' })).toBe('human');
    // The Highlord's flag, read from a clone of the state with UN+20 set to 0.
    const clone = w.game.state.clone();
    clone.poke(UN + 20, 0);
    expect(playersOf({ state: clone, whitestoneComputer: true }).highlord).toBe('human');
  }, 600_000);

  it('DISPLAY BATTLE? is nobody\'s: automatic with two computers, the human\'s with a human Highlord', () => {
    const w = found().display!;
    expect(w, 'a DISPLAY BATTLE? wait').toBeDefined();
    expect(w.wait.kind === 'menu' && w.wait.side).toBe(1); // (the engine names a side; the owner rule ignores it)
    expect(w.owner).toBe('nobody');
    const both = playersOf(w.game);
    expect(answeredBy(w.owner, both)).toBe('auto');
    expect(answeredBy(w.owner, { ...both, highlord: 'human' })).toBe('human');
  }, 600_000);

  it('F\'s WHITESTONE ORDERS: during the Highlord\'s turn is Whitestone\'s', () => {
    const w = found().fOrders!;
    expect(w, 'an F orders menu').toBeDefined();
    expect(w.mover).toBe(0);
    expect(w.owner).toBe(1);
    expect(answeredBy(w.owner, playersOf(w.game))).toBe('ai');
  }, 600_000);

  it("an arrival space (A) in Whitestone's turn is Whitestone's own", () => {
    const w = found().aArrival!;
    expect(w, 'an A wait').toBeDefined();
    expect(w.owner).toBe(1);
  }, 600_000);

  it('the other rules', () => {
    const both = { highlord: 'computer', whitestone: 'computer' } as const;
    const human = { highlord: 'human', whitestone: 'human' } as const;
    expect(answeredBy(0, both)).toBe('auto');
    expect(answeredBy(1, human)).toBe('human');
    expect(answeredBy(Side.Whitestone, { highlord: 'human', whitestone: 'computer' })).toBe('ai');
    expect(answeredBy('nobody', { highlord: 'computer', whitestone: 'human' })).toBe('human');
    expect(autoKey({ kind: 'space', screen: 'x' })).toBe(32);
    expect(autoKey({ kind: 'menu', title: 't', options: ['a'], selected: 0 })).toBe(32);
    expect(autoKey({ kind: 'key', screen: 'x' })).toBe(32);
    // DISPLAY BATTLE? (NO, YES): NO, the cursor moved to it first if need be.
    expect(autoKey({ kind: 'menu', title: 'DISPLAY BATTLE?', options: ['NO', 'YES'], selected: 0 })).toBe(32);
    expect(autoKey({ kind: 'menu', title: 'DISPLAY BATTLE?', options: ['NO', 'YES'], selected: 1 })).toBe(74);
    expect(() => autoKey({ kind: 'text', prompt: '?', typed: '' })).toThrow();
    expect(() => autoKey({ kind: 'cursor', prompt: '?', x: 0, y: 0 })).toThrow();
  });

  it("E's deploying of a new ally belongs to the side it joined, in either side's turn", () => {
    const s = new StateBlock();
    s.poke(TU + 1, 0); // the Highlord moving (a war the Highlord declared sent the nation to Whitestone)
    expect(ownerOf({ kind: 'menu', title: 'DEPLOY', options: [], selected: 0, side: Side.Whitestone }, Module.Diplomacy, s)).toBe(Side.Whitestone);
    expect(ownerOf({ kind: 'cursor', prompt: 'MOVE CURSOR', x: 1, y: 1, side: Side.Whitestone }, Module.Diplomacy, s)).toBe(Side.Whitestone);
    expect(ownerOf({ kind: 'cursor', prompt: 'MOVE CURSOR', x: 1, y: 1 }, Module.Diplomacy, s)).toBe(Side.Highlord);
  });
});

describe('what a wait or pause shows, for the delays of a game with no human', () => {
  const space = (screen: string): KeyWait => ({ kind: 'space', screen });
  it("P's news, S's score screens, the battles' losses, W's quests; nothing else", () => {
    expect(lingerOf(Module.Messages, space('event 3'))).toBe('news');
    expect(lingerOf(Module.Messages, space('fallen'))).toBe('news');
    expect(lingerOf(Module.Status, space('countries'))).toBe('score');
    expect(lingerOf(Module.Status, space('score'))).toBe('score');
    expect(lingerOf(Module.Battle, space('losses'))).toBe('battle');
    expect(lingerOf(Module.BattleDisplay, space('defender losses'))).toBe('battle');
    expect(lingerOf(Module.BattleDisplay, space('attacker losses'))).toBe('battle');
    expect(lingerOf(Module.Naval, space('naval losses'))).toBe('battle');
    expect(lingerOf(Module.Quests, space('champions'))).toBe('quests');
    // (A pause, no wait: only W's count, its quests' messages.)
    expect(lingerOf(Module.Quests)).toBe('quests');
    expect(lingerOf(Module.Messages)).toBeUndefined();
    expect(lingerOf(Module.Status, space('game over'))).toBeUndefined();
    expect(lingerOf(Module.Combat, space('map'))).toBeUndefined();
    expect(lingerOf(Module.Reinforcements, space('arrival'))).toBeUndefined();
  });

  it("E's pause where a new ally's units have been placed (either side's): the alliances' delay", () => {
    expect(lingerOf(Module.Diplomacy, undefined, 'alliance')).toBe('alliance');
    expect(lingerOf(Module.Diplomacy)).toBeUndefined();
  });
});

describe('the status line during a pause', () => {
  it("names the computer Highlord during its objectives' and moves' pauses (B and C wait for no key)", () => {
    expect(pauseStatus(Module.ComputerTurn)).toBe('The computer Highlord is playing.');
    expect(pauseStatus(Module.ComputerMoves)).toBe('The computer Highlord is playing.');
  });

  it("leaves the line alone in every other module's pauses", () => {
    for (const m of [Module.Movement, Module.Messages, Module.Status, Module.Quests, Module.Reinforcements]) expect(pauseStatus(m)).toBeUndefined();
  });
});
