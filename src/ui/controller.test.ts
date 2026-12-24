// The routing loop (Controller) with a fake AI and a fake presenter: who answers each wait,
// keys typed while the AI plays dropped, a failed AI handing Whitestone to the human, the
// automatic keys' pauses, and the presenter's calls in the AI's movement phase.

import { describe, expect, it } from 'vitest';
import type { Game } from '../engine/game';
import { type KeyWait, Module } from '../engine/rules/context';
import { StateBlock, TU, UD, UN } from '../engine/state/block';
import { Side } from '../engine/state/units';
import type { AiAnswer } from './ai-player';
import type { Presenter } from '../rules/computer/presenter';
import { Controller } from './controller';
import { makeScreen } from '../engine/foundations';

/** A game in `module`, Whitestone moving (TU+1 = 1), with the players given. */
function fakeGame(module: number, players: { highlord: 'human' | 'computer'; whitestone: 'human' | 'computer' }) {
  const state = new StateBlock();
  state.poke(TU + 1, 1);
  state.poke(UN + 20, players.highlord === 'computer' ? 1 : 0);
  return { state, module, whitestoneComputer: players.whitestone === 'computer', mapTables: {}, screen: makeScreen(state) } as unknown as Game;
}

/** An AI that answers when the test says: each call's resolve, in order. */
function fakeAi() {
  const calls: { wait: KeyWait; resolve: (a: AiAnswer) => void; reject: (e: Error) => void }[] = [];
  return {
    calls,
    key: (wait: KeyWait) => new Promise<AiAnswer>((resolve, reject) => { calls.push({ wait, resolve, reject }); }),
  };
}

/** Lets the promises queued so far run. */
const settle = () => new Promise<void>((r) => setTimeout(r, 0));

const unitMenu: KeyWait = { kind: 'menu', title: 'UNIT', options: ['MOVE', 'EXIT'], selected: 0 };
const space: KeyWait = { kind: 'space', screen: 'message' };

/** Whether a real pause (of no length, with `label`) in `module` is left out. */
const hidden = (c: Controller, module: number, label?: 'alliance') => c.classify(module, label, 0).kind === 'hidden';

function make(game: Game, extra: Partial<ConstructorParameters<typeof Controller>[1]> = {}) {
  const pressed: number[] = [];
  const failures: string[] = [];
  const pauses: number[] = [];
  const ai = fakeAi();
  const c = new Controller(game, {
    ai, pause: async (ms) => { pauses.push(ms); await settle(); }, autoMillis: () => 0,
    press: (k) => pressed.push(k), failed: (r) => failures.push(r), ...extra,
  });
  return { c, ai, pressed, failures, pauses };
}

describe('the controller', () => {
  it('the human answers the human\'s waits, and a key typed between waits is held for the next', async () => {
    const game = fakeGame(Module.Messages, { highlord: 'human', whitestone: 'computer' });
    const { c, pressed } = make(game);
    await c.next(space);
    expect(c.showing()).toBe('game');
    c.typed(65);
    expect(pressed).toEqual([65]);
    // (Between its key and the next wait: the keyboard latch holds one.)
    c.typed(66);
    expect(pressed).toEqual([65]);
    await c.next(space);
    expect(pressed).toEqual([65, 66]);
  });

  it('Whitestone\'s player changed mid-game: detached, the waits are the human\'s; attached again, a failed AI\'s successor plays', async () => {
    const game = fakeGame(Module.Movement, { highlord: 'computer', whitestone: 'computer' });
    const { c, ai, failures } = make(game);
    expect(c.who(unitMenu)).toBe('ai');
    void c.next(unitMenu);
    await settle();
    ai.calls[0]!.reject(new Error('broken'));
    await settle();
    expect(failures.length).toBe(1);
    expect(c.who(unitMenu)).toBe('human');
    // Human from the next turn: the AI leaves.
    (game as { whitestoneComputer: boolean }).whitestoneComputer = false;
    c.detach();
    expect(c.who(unitMenu)).toBe('human');
    // Computer again: a new AI, the failure forgotten.
    (game as { whitestoneComputer: boolean }).whitestoneComputer = true;
    const fresh = fakeAi();
    c.attach(fresh);
    expect(c.who(unitMenu)).toBe('ai');
    void c.next(unitMenu);
    await settle();
    expect(fresh.calls.length).toBe(1);
  });

  it('two keys typed during one of P\'s animation steps: only the second is pressed (one latch, the last key wins)', async () => {
    // (As main.ts plays P's space wait: a step at a time, busy meanwhile, and the key looked
    // at between steps; a key pressed while busy is held by main until then.)
    const animated: KeyWait = { kind: 'space', screen: 'message', animate: () => {} };
    for (const whitestone of ['human', 'computer'] as const) {
      const game = fakeGame(Module.Messages, { highlord: 'human', whitestone });
      const pressed: number[] = [];
      let busy = false;
      let held: number | undefined;
      const press = (k: number) => { if (busy) held = k; else pressed.push(k); };
      const c = new Controller(game, { pause: async () => {}, autoMillis: () => 0, press, failed: () => {}, busy: () => busy });
      busy = true; // (the step: main's loop sets busy before the controller takes the wait)
      const handled = c.next(animated);
      await handled;
      c.typed(65);
      c.typed(66);
      expect(c.holding(animated)).toBe(true); // (the step ends the animation)
      busy = false;
      if (held !== undefined) { const k = held; held = undefined; press(k); } else c.release();
      await c.next(space); // (the next wait: nothing more latched)
      expect(pressed, whitestone).toEqual([66]);
    }
  });

  it('a key typed during the pauses before P\'s animated wait: no animation step, pressed once', async () => {
    const animated: KeyWait = { kind: 'space', screen: 'message', animate: () => {} };
    const game = fakeGame(Module.Messages, { highlord: 'human', whitestone: 'human' });
    const pressed: number[] = [];
    let busy = false;
    const c = new Controller(game, { pause: async () => {}, autoMillis: () => 0, press: (k) => pressed.push(k), failed: () => {}, busy: () => busy });
    await c.next(space);
    c.typed(65); // (the human's key: the pauses after it are played, busy)
    busy = true;
    c.typed(66);
    c.typed(67);
    busy = false;
    // (main.ts hands the controller the wait, then looks at the key before each step.)
    const handled = c.next(animated);
    expect(c.holding(animated)).toBe(true);
    c.release();
    await handled;
    expect(pressed).toEqual([65, 67]);
  });

  it('keys typed while the AI plays are dropped', async () => {
    const game = fakeGame(Module.Movement, { highlord: 'human', whitestone: 'computer' });
    const { c, ai, pressed } = make(game);
    const done = c.next(unitMenu);
    await settle();
    expect(ai.calls.length).toBe(1);
    c.typed(65);
    c.typed(32);
    ai.calls[0]!.resolve({ kind: 'key', id: 1, key: 75 });
    await done;
    expect(pressed).toEqual([75]);
    // Typed after the AI's key, before the next wait (the AI's again): still dropped.
    c.typed(66);
    const next = c.next(unitMenu);
    await settle();
    ai.calls[1]!.resolve({ kind: 'key', id: 2, key: 32 });
    await next;
    expect(pressed).toEqual([75, 32]);
    // And not held for a human's wait that follows.
    game.module = Module.Messages;
    await c.next(space);
    expect(pressed).toEqual([75, 32]);
  });

  it('a failed AI hands Whitestone to the human at the same wait', async () => {
    const game = fakeGame(Module.Movement, { highlord: 'human', whitestone: 'computer' });
    const { c, ai, pressed, failures } = make(game);
    const done = c.next(unitMenu);
    await settle();
    ai.calls[0]!.resolve({ kind: 'failed', id: 1, reason: 'more than 50,000 keys in one phase' });
    await done;
    expect(failures).toEqual(['more than 50,000 keys in one phase']);
    expect(c.showing()).toBe('game');
    c.typed(77);
    expect(pressed).toEqual([77]);
    // From then on Whitestone is the human's: the AI is not asked again.
    await c.next(unitMenu);
    c.typed(32);
    expect(pressed).toEqual([77, 32]);
    expect(ai.calls.length).toBe(1);
  });

  it('an AI that throws is a failure too', async () => {
    const game = fakeGame(Module.Movement, { highlord: 'human', whitestone: 'computer' });
    const { c, ai, pressed, failures } = make(game);
    const done = c.next(unitMenu);
    await settle();
    ai.calls[0]!.reject(new Error('the worker failed'));
    await done;
    expect(failures).toEqual(['the worker failed']);
    c.typed(32);
    expect(pressed).toEqual([32]);
  });

  it('stopped during an AI wait: nothing is pressed', async () => {
    const game = fakeGame(Module.Movement, { highlord: 'human', whitestone: 'computer' });
    const { c, ai, pressed, failures } = make(game);
    const done = c.next(unitMenu);
    await settle();
    c.stop();
    ai.calls[0]!.resolve({ kind: 'key', id: 1, key: 75 });
    await done;
    c.typed(32);
    expect(pressed).toEqual([]);
    // (The client's own "stopped" rejection is no failure.)
    const g2 = make(game);
    const d2 = g2.c.next(unitMenu);
    await settle();
    g2.c.stop();
    g2.ai.calls[0]!.reject(new Error('stopped'));
    await d2;
    expect(g2.pressed).toEqual([]);
    expect([...failures, ...g2.failures]).toEqual([]);
  });

  it('automatic keys yield to the event loop, even at no pauses', async () => {
    const game = fakeGame(Module.Messages, { highlord: 'computer', whitestone: 'computer' });
    const gates: (() => void)[] = [];
    const pauses: number[] = [];
    const { c, pressed } = make(game, { pause: (ms) => { pauses.push(ms); return new Promise((r) => gates.push(r)); }, autoMillis: () => 0 });
    for (let i = 1; i <= 3; i++) {
      const done = c.next(space);
      await settle();
      // The key waits for the pause (a macrotask), even of 0 ms.
      expect(pressed.length).toBe(i - 1);
      c.typed(65); // (nobody plays: dropped)
      gates.shift()!();
      await done;
      expect(pressed).toEqual(Array(i).fill(32));
    }
    expect(pauses).toEqual([0, 0, 0]);
  });

  it('an automatic key waits a second at the original speed', async () => {
    const game = fakeGame(Module.Status, { highlord: 'computer', whitestone: 'computer' });
    const { c, pressed, pauses } = make(game, { autoMillis: () => 1000 });
    await c.next(space);
    expect(pauses).toEqual([1000]);
    expect(pressed).toEqual([32]);
    // A cursor (no automatic key): the human's.
    await c.next({ kind: 'cursor', prompt: 'MOVE CURSOR', x: 0, y: 0 });
    c.typed(32);
    expect(pressed).toEqual([32, 32]);
  });

  it('with no human, the news, score, battle results and quests stay up longer, the whole wait skippable (dwell)', async () => {
    const extra = { news: 5000, score: 10000, battle: 5000, quests: 2000, alliance: 4000 };
    const game = fakeGame(Module.Messages, { highlord: 'computer', whitestone: 'computer' });
    const dwells: number[] = [];
    const { c, pressed, pauses } = make(game, {
      autoMillis: () => 250, lingerMillis: (k) => extra[k], dwell: async (ms) => { dwells.push(ms); await settle(); },
    });
    await c.next({ kind: 'space', screen: 'event 3' });
    game.module = Module.Status;
    await c.next({ kind: 'space', screen: 'score' });
    game.module = Module.Battle;
    await c.next({ kind: 'space', screen: 'losses' });
    // (Any other wait: the speed's pause only.)
    game.module = Module.Combat;
    await c.next({ kind: 'space', screen: 'map' });
    expect(dwells).toEqual([5250, 10250, 5250]);
    expect(pauses).toEqual([250]);
    expect(pressed).toEqual([32, 32, 32, 32]);
    // W's pauses (its quests' messages): the quests' delay.
    expect(c.extraMillis(Module.Quests)).toBe(2000);
    expect(c.extraMillis(Module.Movement)).toBe(0);
    // E's new ally's units placed: the alliances' delay.
    expect(c.extraMillis(Module.Diplomacy, undefined, 'alliance')).toBe(4000);
  });

  it("a human playing: no extra delays (the waits of nobody's are the human's anyway)", async () => {
    const game = fakeGame(Module.Messages, { highlord: 'human', whitestone: 'computer' });
    const dwells: number[] = [];
    const { c, pressed, pauses } = make(game, {
      autoMillis: () => 250, lingerMillis: () => 2000, dwell: async (ms) => { dwells.push(ms); },
    });
    await c.next({ kind: 'space', screen: 'event 3' });
    expect(pressed).toEqual([]);
    c.typed(32);
    expect(pressed).toEqual([32]);
    expect(pauses).toEqual([]);
    expect(dwells).toEqual([]);
    expect(c.extraMillis(Module.Quests)).toBe(0);
  });

  it('DISPLAY BATTLE? with no human: NO at once, the screen left as it was', async () => {
    const game = fakeGame(Module.Combat, { highlord: 'computer', whitestone: 'computer' });
    const shown: Uint8Array[] = [];
    const { c, pressed, pauses } = make(game, { autoMillis: () => 1000, show: (h) => shown.push(h) });
    await c.next({ kind: 'menu', title: 'DISPLAY BATTLE?', options: ['NO', 'YES'], selected: 0 });
    expect(pressed).toEqual([32]);
    expect(pauses).toEqual([0]);
    expect(shown).toEqual([]);
  });

  it("paused, neither the AI's keys nor the automatic ones are pressed until it goes on", async () => {
    const game = fakeGame(Module.Movement, { highlord: 'computer', whitestone: 'computer' });
    let resume = () => {};
    let paused = true;
    const hold = () => (paused ? new Promise<void>((r) => { resume = () => { paused = false; r(); }; }) : Promise.resolve());
    const { c, ai, pressed } = make(game, { hold });
    const done = c.next(unitMenu);
    await settle();
    ai.calls[0]!.resolve({ kind: 'key', id: 1, key: 32 });
    await settle();
    expect(pressed).toEqual([]);
    resume();
    await done;
    expect(pressed).toEqual([32]);
    // An automatic key, paused again.
    game.module = Module.Status;
    paused = true;
    const next = c.next(space);
    await settle();
    await settle();
    expect(pressed).toEqual([32]);
    resume();
    await next;
    expect(pressed).toEqual([32, 32]);
  });

  it('the presenter: SETTING OBJECTIVES while the AI plans, WHITESTONE MOVING with its first key, each key drawn; back to the game repainted', async () => {
    const game = fakeGame(Module.Movement, { highlord: 'human', whitestone: 'computer' });
    const calls: string[] = [];
    const at = UD + Side.Whitestone * 720; // (Whitestone's first slot's square)
    const screen = makeScreen(new StateBlock());
    const presenter = {
      screen,
      begin: () => calls.push('begin'),
      objectives: () => calls.push('objectives'),
      moving: () => { calls.push('moving'); screen.work(1_020_484); },
      afterKey: (before: Uint8Array, wait: KeyWait, key: number) => calls.push(`afterKey ${new StateBlock(before).peek(at)} -> ${game.state.peek(at)} ${wait.kind} ${key}`),
      module: (m: number) => { calls.push(`module ${m}`); return 2_040_968; },
      repaint: () => calls.push('repaint'),
    } as unknown as Presenter;
    const shown: string[] = [];
    const { c, ai, pressed, pauses } = make(game, {
      presenter, millis: (cycles) => cycles / 1020.484, show: () => shown.push(c.showing()),
      press: (k) => { pressed.push(k); game.state.poke(at, game.state.peek(at) + 5); },
    });
    const done = c.next(unitMenu);
    await settle();
    expect(calls).toEqual(['begin', 'objectives']);
    expect(c.showing()).toBe('presenter');
    ai.calls[0]!.resolve({ kind: 'key', id: 1, key: 32 });
    await done;
    expect(calls).toEqual(['begin', 'objectives', 'moving', 'afterKey 0 -> 5 menu 32']);
    expect(pauses).toEqual([1000]);
    // The next key of the phase: no new screen.
    const second = c.next(unitMenu);
    await settle();
    ai.calls[1]!.resolve({ kind: 'key', id: 2, key: 32 });
    await second;
    expect(calls.slice(4)).toEqual(['afterKey 5 -> 10 menu 32']);
    // An arrival (A) held for its pause before the AI's key.
    game.module = Module.Reinforcements;
    const arrival = c.next({ kind: 'space', screen: 'arrival' });
    await settle();
    expect(calls.slice(5)).toEqual([`module ${Module.Reinforcements}`]);
    expect(pauses).toEqual([1000, 2000]);
    await settle();
    ai.calls[2]!.resolve({ kind: 'key', id: 3, key: 32 });
    await arrival;
    // A wait of nobody's: the real screen again, repainted first.
    game.module = Module.Messages;
    await c.next(space);
    expect(calls.slice(6)).toEqual(['repaint']);
    expect(c.showing()).toBe('game');
    expect(shown.at(-1)).toBe('game');
    expect(pressed).toEqual([32, 32, 32]);
  });

  it("the real screen's pauses in the AI's own module are hidden while the presenter shows", async () => {
    const game = fakeGame(Module.Movement, { highlord: 'human', whitestone: 'computer' });
    const presenter = {
      screen: makeScreen(new StateBlock()), begin() {}, objectives() {}, moving() {}, afterKey() {}, module: () => 0, repaint() {},
    } as unknown as Presenter;
    const { c, ai } = make(game, { presenter });
    expect(hidden(c, Module.Movement)).toBe(false);
    const done = c.next(unitMenu);
    await settle();
    ai.calls[0]!.resolve({ kind: 'key', id: 1, key: 32 });
    await done;
    expect(hidden(c, Module.Movement)).toBe(true);
    expect(hidden(c, Module.ComputerMoves)).toBe(false);
    c.toGame();
    expect(c.showing()).toBe('game');
    expect(hidden(c, Module.Movement)).toBe(false);
  });

  it('GAME OVER is never answered automatically: it stays on the screen', async () => {
    const game = fakeGame(Module.Status, { highlord: 'computer', whitestone: 'computer' });
    const { c, pressed, pauses } = make(game);
    const over: KeyWait = { kind: 'space', screen: 'game over' };
    expect(c.who(over)).toBe('human');
    await c.next(over);
    await settle();
    expect(pressed).toEqual([]);
    expect(pauses).toEqual([]);
  });

  it("with the option off, every wait is the human's: no automatic keys at all", async () => {
    const game = fakeGame(Module.Diplomacy, { highlord: 'computer', whitestone: 'human' });
    game.state.poke(TU + 1, 0); // the computer Highlord moving: ownerOf gives the Highlord a wait with no side
    const menu: KeyWait = { kind: 'menu', title: 'DIPLOMATS', options: [], selected: 0 };
    const { c, pressed, pauses } = make(game, { ai: undefined });
    expect(c.who(menu)).toBe('human');
    await c.next(menu);
    expect(pressed).toEqual([]);
    expect(pauses).toEqual([]);
    c.typed(32);
    expect(pressed).toEqual([32]);
  });

  it("in J the presenter only holds a frame: a pause of J's after the AI's PLAYER menu ends the AI's stretch", async () => {
    const game = fakeGame(Module.Naval, { highlord: 'human', whitestone: 'computer' });
    const calls: string[] = [];
    const presenter = {
      screen: makeScreen(new StateBlock()), begin: () => calls.push('begin'), objectives() {}, moving() {}, afterKey() {},
      module: () => { calls.push('module'); return 0; }, repaint: () => calls.push('repaint'),
    } as unknown as Presenter;
    const { c, ai } = make(game, { presenter, lingerMillis: () => 5000 });
    const done = c.next({ kind: 'menu', title: 'WHITESTONE PLAYER', options: ['FIGHT', 'WITHDRAW'], selected: 0, side: Side.Whitestone });
    await settle();
    ai.calls[0]!.resolve({ kind: 'key', id: 1, key: 32 });
    await done;
    expect(c.showing()).toBe('presenter');
    // J's losses (a pause of the real screen in J): shown, so the stretch ends, repainted.
    expect(hidden(c, Module.Naval)).toBe(false);
    c.toGame();
    expect(calls).toEqual(['begin', 'module', 'repaint']);
    expect(c.showing()).toBe('game');
    // (In the modules it draws in place of the real screen, they stay hidden.)
    game.module = Module.Diplomacy;
    const e = c.next({ kind: 'menu', title: 'DIPLOMATS', options: [], selected: 0 });
    await settle();
    expect(hidden(c, Module.Diplomacy)).toBe(true);
    // (A new ally's units placed: hidden with a human playing; with none, shown for the alliances' delay.)
    expect(hidden(c, Module.Diplomacy, 'alliance')).toBe(true);
    game.state.poke(UN + 20, 1);
    expect(hidden(c, Module.Diplomacy, 'alliance')).toBe(false);
    ai.calls[1]!.resolve({ kind: 'key', id: 2, key: 32 });
    await e;
  });

  it('a presenter that throws is the AI failing: Whitestone to the human, the real screen shown', async () => {
    const game = fakeGame(Module.Movement, { highlord: 'human', whitestone: 'computer' });
    const presenter = {
      screen: makeScreen(new StateBlock()), begin() {}, objectives: () => { throw new Error('boom'); }, moving() {}, afterKey() {},
      module: () => 0, repaint() {},
    } as unknown as Presenter;
    const shown: string[] = [];
    const { c, ai, pressed, failures } = make(game, { presenter, show: () => shown.push(c.showing()) });
    await c.next(unitMenu);
    expect(failures).toEqual(['the presenter: boom']);
    expect(ai.calls.length).toBe(0);
    expect(c.showing()).toBe('game');
    expect(shown.at(-1)).toBe('game');
    c.typed(32);
    expect(pressed).toEqual([32]);
    // And after the AI's key (afterKey throwing): the key stands, the next wait is the human's.
    const g2 = fakeGame(Module.Movement, { highlord: 'human', whitestone: 'computer' });
    const p2 = { ...presenter, objectives() {}, afterKey: () => { throw new Error('bang'); } } as unknown as Presenter;
    const m2 = make(g2, { presenter: p2 });
    const d2 = m2.c.next(unitMenu);
    await settle();
    m2.ai.calls[0]!.resolve({ kind: 'key', id: 1, key: 75 });
    await d2;
    expect(m2.pressed).toEqual([75]);
    expect(m2.failures).toEqual(['the presenter: bang']);
    await m2.c.next(unitMenu);
    expect(m2.ai.calls.length).toBe(1);
    m2.c.typed(32);
    expect(m2.pressed).toEqual([75, 32]);
  });
});

/** A presenter that notes its calls and draws a mark on its screen for each, so frames can be told apart. */
function notingPresenter(calls: string[]) {
  const screen = makeScreen(new StateBlock());
  const mark = (n: number) => { screen.ram[0x2000 + n] = (screen.ram[0x2000 + n]! + 1) & 255; };
  const presenter = {
    screen,
    begin: () => calls.push('begin'),
    objectives() {}, moving() {}, afterKey() {}, repaint: () => calls.push('repaint'),
    module: (m: number) => { calls.push(`module ${m}`); return 0; },
    result: () => { calls.push('result'); screen.home(); mark(1); screen.vtab(18); screen.print(`R${calls.length}`); },
    noUnits: () => { calls.push('noUnits'); screen.print('NO UNITS'); screen.work(1000); screen.work(2000); },
  } as unknown as Presenter;
  return { presenter, screen };
}

const heroMenu: KeyWait = { kind: 'menu', title: 'HERO', options: ['REST', 'SEEK AID', 'REJOIN'], selected: 0 };
const arrival: KeyWait = { kind: 'space', screen: 'arrival' };
const champions: KeyWait = { kind: 'space', screen: 'champions' };
const WAIT_SHORT = (un30: number) => (2500 + 500 * un30) * 1818;
const A_DELAY = 3000 * 677;

/** The AI answers `wait` in `game`'s module and the key is pressed. */
async function aiAnswers(c: Controller, ai: ReturnType<typeof fakeAi>, wait: KeyWait) {
  const before = ai.calls.length;
  const done = c.next(wait);
  await settle();
  ai.calls[before]!.resolve({ kind: 'key', id: before + 1, key: 32 });
  await done;
}

describe('the real pauses while the presenter shows the AI\'s stretch', () => {
  it('a hero\'s result: each short pause after the hero menu\'s key is shown with the presenter\'s result frame', async () => {
    for (const un30 of [0, 3]) {
      const game = fakeGame(Module.Quests, { highlord: 'human', whitestone: 'computer' });
      game.state.poke(UN + 30, un30);
      const calls: string[] = [];
      const { presenter, screen } = notingPresenter(calls);
      const shown: Uint8Array[] = [];
      const waits: number[] = [];
      const { c, ai } = make(game, { presenter, show: (h) => shown.push(h.slice()), pause: async (ms) => { waits.push(ms); } });
      await aiAnswers(c, ai, heroMenu);
      // The real W has printed the result on row 20: the cursor is on it.
      game.screen!.ram[0x25] = 19;
      const how = c.classify(Module.Quests, undefined, WAIT_SHORT(un30));
      expect(how.kind).toBe('held');
      expect(calls.filter((x) => x === 'result').length).toBe(1);
      expect(c.showing()).toBe('presenter');
      const frame = (how as { frame: Uint8Array }).frame;
      expect(frame).toEqual(screen.hires());
      // Shown, for the pause's own length, and the stretch goes on.
      const pause = { frame: game.screen!.hires().slice(), cycles: WAIT_SHORT(un30), module: Module.Quests };
      shown.length = 0;
      await c.playPause(how, pause, 321);
      expect(shown).toEqual([frame]);
      expect(waits).toContain(321);
      expect(c.showing()).toBe('presenter');
      // A second result (HEALED!! then DISCOVERED!!): shown the same way, again.
      expect(c.classify(Module.Quests, undefined, WAIT_SHORT(un30)).kind).toBe('held');
      expect(calls.filter((x) => x === 'result').length).toBe(2);
    }
  });

  it('the pauses that are not a result are the real screen\'s: the next hero\'s KILLED!! line, a picture\'s, any with no hero menu before', async () => {
    const game = fakeGame(Module.Quests, { highlord: 'human', whitestone: 'computer' });
    const calls: string[] = [];
    const { presenter } = notingPresenter(calls);
    const { c, ai } = make(game, { presenter });
    await aiAnswers(c, ai, champions);
    game.screen!.ram[0x25] = 19;
    expect(c.classify(Module.Quests, undefined, WAIT_SHORT(0)).kind).toBe('real');
    await aiAnswers(c, ai, heroMenu);
    game.screen!.ram[0x25] = 15; // (a KILLED!! line on row 16)
    expect(c.classify(Module.Quests, undefined, WAIT_SHORT(0)).kind).toBe('real');
    game.screen!.ram[0x25] = 19;
    expect(c.classify(Module.Quests, undefined, 16_926).kind).toBe('real');
    expect(calls).not.toContain('result');
  });

  it('the replacements: the delay 3000 is shown on the arrival\'s frame, at every level; the running total\'s work is not', async () => {
    for (const un30 of [0, 1, 5, 9]) {
      const game = fakeGame(Module.Reinforcements, { highlord: 'human', whitestone: 'computer' });
      game.state.poke(UN + 30, un30);
      const { presenter, screen } = notingPresenter([]);
      const shown: Uint8Array[] = [];
      const { c, ai } = make(game, { presenter, show: (h) => shown.push(h.slice()) });
      await aiAnswers(c, ai, arrival);
      const how = c.classify(Module.Reinforcements, undefined, A_DELAY);
      expect(how.kind).toBe('held');
      expect((how as { frame: Uint8Array }).frame).toEqual(screen.hires());
      expect(c.classify(Module.Reinforcements, undefined, 31000).kind).toBe('hidden');
      expect(c.classify(Module.Reinforcements, undefined, 1500 * 677).kind).toBe('hidden');
      expect(c.showing()).toBe('presenter');
    }
  });

  it('the replacements after W\'s champions: the delay is the real screen\'s, the stretch ending', async () => {
    const game = fakeGame(Module.Quests, { highlord: 'human', whitestone: 'computer' });
    const calls: string[] = [];
    const { presenter } = notingPresenter(calls);
    const shown: Uint8Array[] = [];
    const { c, ai } = make(game, { presenter, show: (h) => shown.push(h.slice()) });
    await aiAnswers(c, ai, champions);
    game.module = Module.Reinforcements;
    const how = c.classify(Module.Reinforcements, undefined, A_DELAY);
    expect(how.kind).toBe('real');
    const real = game.screen!.hires().slice();
    await c.playPause(how, { frame: real, cycles: A_DELAY, module: Module.Reinforcements }, 50);
    expect(c.showing()).toBe('game');
    expect(shown.at(-1)).toEqual(real);
    expect(calls).toContain('repaint');
  });

  it('K with no units: the presenter\'s box and its two pauses stand in for the real K\'s pause', async () => {
    const game = fakeGame(Module.Subversion, { highlord: 'human', whitestone: 'computer' });
    const calls: string[] = [];
    const { presenter, screen } = notingPresenter(calls);
    const shown: Uint8Array[] = [];
    const waits: number[] = [];
    const { c } = make(game, {
      presenter, millis: (cycles) => cycles / 10, show: (h) => shown.push(h.slice()), pause: async (ms) => { waits.push(ms); },
      shown: () => game.screen!.hires(),
    });
    // (The real screen on display; no AI wait in K.)
    const how = c.classify(Module.Subversion, undefined, 5_000_000);
    expect(how).toEqual({ kind: 'noUnits' });
    await c.playPause(how, { frame: game.screen!.hires().slice(), cycles: 5_000_000, module: Module.Subversion }, 999);
    expect(calls).toEqual(['begin', 'noUnits']);
    expect(waits).toEqual([100, 200]); // the presenter's two pauses with their cycles, not the real K's 999
    expect(shown.length).toBe(3); // each pause's frame, then the screen as it rests
    expect(shown[2]).toEqual(screen.hires());
    expect(c.showing()).toBe('presenter');
  });

  it('K with no units is only that case: not with the AI having waited in K, a human Whitestone, the Highlord moving, or the AI failed', async () => {
    const make1 = (side: number, whitestone: 'human' | 'computer') => {
      const game = fakeGame(Module.Subversion, { highlord: 'human', whitestone });
      game.state.poke(TU + 1, side);
      const { presenter } = notingPresenter([]);
      return { game, ...make(game, { presenter }) };
    };
    // The AI waited in K: its pauses are hidden.
    const a = make1(1, 'computer');
    await aiAnswers(a.c, a.ai, { kind: 'menu', title: 'SUBVERSION', options: ['END'], selected: 0 });
    expect(a.c.classify(Module.Subversion, undefined, 5).kind).toBe('hidden');
    // The Highlord moving: not Whitestone's K.
    expect(make1(0, 'computer').c.classify(Module.Subversion, undefined, 5).kind).toBe('real');
    // A human Whitestone: no presenter case.
    expect(make1(1, 'human').c.classify(Module.Subversion, undefined, 5).kind).toBe('real');
    // The AI failed: the real screen's.
    const f = make1(1, 'computer');
    void f.c.next(unitMenu);
    await settle();
    f.ai.calls[0]!.reject(new Error('broken'));
    await settle();
    expect(f.c.classify(Module.Subversion, undefined, 5).kind).toBe('real');
  });

  it('a held result and K with no units finish with the delay skipped (dwell) or the screen held, and the next wait goes on', async () => {
    const game = fakeGame(Module.Quests, { highlord: 'computer', whitestone: 'computer' });
    const calls: string[] = [];
    const { presenter } = notingPresenter(calls);
    const dwelled: number[] = [];
    const { c, ai, pressed } = make(game, {
      presenter, lingerMillis: () => 4000, millis: (cycles) => cycles / 1000, shown: () => game.screen!.hires(),
      dwell: async (ms) => { dwelled.push(ms); }, // (space skips: resolves at once)
    });
    await aiAnswers(c, ai, heroMenu);
    game.screen!.ram[0x25] = 19;
    const how = c.classify(Module.Quests, undefined, WAIT_SHORT(0));
    expect(how.kind).toBe('held');
    await c.playPause(how, { frame: game.screen!.hires().slice(), cycles: WAIT_SHORT(0), module: Module.Quests }, 70);
    expect(dwelled).toEqual([70 + 4000]); // (no human: the quests' delay too)
    game.module = Module.Subversion;
    const k = c.classify(Module.Subversion, undefined, 1);
    expect(k.kind).toBe('noUnits'); // (the AI's last wait was W's, not K's)
    await c.playPause(k, { frame: game.screen!.hires().slice(), cycles: 1, module: Module.Subversion }, 5);
    expect(calls.slice(-1)).toEqual(['noUnits']);
    // The turn goes on: the next wait is answered.
    game.module = Module.Diplomacy;
    await aiAnswers(c, ai, { kind: 'menu', title: 'DIPLOMATS', options: [], selected: 0 });
    expect(pressed.length).toBe(2);
  });
});

describe('fixes from task 11\'s review', () => {
  it('an A with no arrival, after W\'s champions: the delay 3000 is the real one, the running total\'s work is never shown', async () => {
    for (const un30 of [0, 5]) {
      const game = fakeGame(Module.Quests, { highlord: 'human', whitestone: 'computer' });
      game.state.poke(UN + 30, un30);
      const { presenter } = notingPresenter([]);
      const { c, ai } = make(game, { presenter });
      await aiAnswers(c, ai, champions);
      game.module = Module.Reinforcements;
      expect(c.classify(Module.Reinforcements, undefined, A_DELAY).kind).toBe('real');
      expect(c.classify(Module.Reinforcements, undefined, 31000).kind).toBe('hidden');
      // (And with no AI wait at all before it: a fresh stretch.)
      c.toGame();
      expect(c.classify(Module.Reinforcements, undefined, 31000).kind).toBe('hidden');
      expect(c.classify(Module.Reinforcements, undefined, A_DELAY).kind).toBe('real');
    }
  });

  it('a pause after one that brought the real screen back, in the same run, is the real screen\'s too (E\'s new ally, then its own delay)', async () => {
    const game = fakeGame(Module.Diplomacy, { highlord: 'computer', whitestone: 'computer' });
    const { presenter } = notingPresenter([]);
    const { c, ai } = make(game, { presenter, lingerMillis: () => 5000 });
    await aiAnswers(c, ai, { kind: 'menu', title: 'DIPLOMATS', options: [], selected: 0 });
    expect(hidden(c, Module.Diplomacy)).toBe(true);
    expect(c.classify(Module.Diplomacy, 'alliance', 0).kind).toBe('real');
    // (Not yet played: the stretch has still ended.)
    expect(c.classify(Module.Diplomacy, undefined, 100).kind).toBe('real');
    // A new AI wait begins a stretch again.
    await aiAnswers(c, ai, { kind: 'menu', title: 'DIPLOMATS', options: [], selected: 0 });
    expect(hidden(c, Module.Diplomacy)).toBe(true);
  });
});
