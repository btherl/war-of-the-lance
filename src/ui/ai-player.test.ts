// The computer Whitestone as a player (AiPlayer): the keys it answers are the study's
// WhitestoneAi's, given the same waits and seed; and its two failures.

import { describe, expect, it, vi } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { originalFile } from '../test-support/lockstep';
import { compiledData } from '../original/compiled';
import { Game } from '../engine/game';
import { type KeyWait, Module } from '../engine/rules/context';
import { STATE_BASE, STATE_SIZE, TU } from '../engine/state/block';
import { seedOnOriginalCycle } from '../engine/applesoft/rnd';
import { RdosSaveDisk } from '../engine/save/save-disk';
import { renamedDisk } from '../test-support/save-disks';
import { WhitestoneAi } from '../ai/whitestone';
import { STRATEGIES, LATEST } from '../ai/strategy';
import { rndFrom } from '../site/simulate';
import { answeredBy, autoKey, ownerOf, playersOf } from './owner';
import { type AiKey, AiPlayer } from './ai-player';

const disks = loadOriginalDisks();

/** A key message for `wait`, as the client posts it (the wait without `animate`). */
function message(id: number, wait: KeyWait, game: Game): AiKey {
  const { animate: _, ...plain } = wait as KeyWait & { animate?: unknown };
  return { kind: 'key', id, wait: plain as KeyWait, module: game.module, state: game.state.bytes.slice(), tables: game.mapTables };
}

describe('AiPlayer', () => {
  it.skipIf(!disks)('answers a whole Whitestone turn as WhitestoneAi does', () => {
    const game = Game.fromBoot(disks!, seedOnOriginalCycle(1013), new RdosSaveDisk(renamedDisk({ SYSTEMBOOT: 'XYSTEMBOOT' })), { humanTiming: true, whitestone: true });
    const baseOpTable = compiledData(originalFile('S')).slice(27).map(Number);
    const seed = 1;
    const ai = new WhitestoneAi({ baseOpTable, rnd: rndFrom(seed), watchMovement: true, strategy: STRATEGIES[LATEST]! });
    const player = new AiPlayer({ kind: 'start', baseOpTable, seed });
    const gen = game.play();
    let ev = gen.next(0);
    // NEW GAME, down to B, toggle it, down to PLAY GAME, space.
    for (const k of ' M MMMMMMMM ') {
      while (!ev.done && ev.value.kind === 'module') ev = gen.next(0);
      ev = gen.next(k.charCodeAt(0));
    }
    expect(game.whitestoneComputer).toBe(true);
    let id = 0, moved = 0, wasMoving = false;
    for (let keys = 0; keys < 100_000 && !ev.done; keys++) {
      while (!ev.done && ev.value.kind === 'module') ev = gen.next(0);
      if (ev.done) break;
      const wait = ev.value as KeyWait;
      const moving = game.module === Module.Movement && game.state.peek(TU + 1) === 1;
      if (wasMoving && !moving) break; // the end of Whitestone's movement phase
      wasMoving = moving;
      let key: number;
      if (answeredBy(ownerOf(wait, game.module, game.state), playersOf(game)) === 'ai') {
        const answer = player.answer(message(++id, wait, game));
        key = ai.key(wait, game.module, game.state, game.mapTables).charCodeAt(0);
        expect(answer, `key ${id}`).toEqual({ kind: 'key', id, key });
        if (moving) moved++;
      } else key = autoKey(wait);
      ev = gen.next(key);
    }
    expect(wasMoving, 'reached Whitestone\'s movement').toBe(true);
    expect(moved).toBeGreaterThan(50);
    expect(new Map(player.purposes())).toEqual(ai.purposes);
    expect(ai.purposes.size).toBeGreaterThan(0);
  }, 120_000);

  it('fails after 50,000 keys in one phase', () => {
    const player = new AiPlayer({ kind: 'start', baseOpTable: [], seed: 1 });
    const msg = (id: number, turn = 0): AiKey => {
      const state = new Uint8Array(STATE_SIZE);
      state[TU - STATE_BASE] = turn;
      return { kind: 'key', id, wait: { kind: 'space', screen: 'x' }, module: Module.Messages, state, tables: tables() };
    };
    for (let id = 1; id <= 50_000; id++) expect(player.answer(msg(id)).kind).toBe('key');
    expect(player.answer(msg(50_001))).toEqual({ kind: 'failed', id: 50_001, reason: 'more than 50,000 keys in one phase' });
    // A new phase (the turn changes) counts afresh.
    expect(player.answer(msg(50_002, 2))).toEqual({ kind: 'key', id: 50_002, key: 32 });
  });

  it('a thrown error is a failed answer', () => {
    const player = new AiPlayer({ kind: 'start', baseOpTable: [], seed: 1 });
    const spy = vi.spyOn(WhitestoneAi.prototype, 'key').mockImplementation(() => { throw new Error('boom'); });
    try {
      const answer = player.answer({ kind: 'key', id: 7, wait: { kind: 'space', screen: 'x' }, module: Module.Messages, state: new Uint8Array(STATE_SIZE), tables: tables() });
      expect(answer).toEqual({ kind: 'failed', id: 7, reason: 'boom' });
    } finally {
      spy.mockRestore();
    }
  });
});

/** Empty map tables (the stub waits never reach the map). */
function tables(): AiKey['tables'] {
  const z = () => new Uint8Array(0);
  return { tileHeight: z(), tileElevation: z(), tileCost: z(), positionBase: 0, mapBase: 0, slotCounts: [180, 160], maxX: 69, maxY: 47,
    twoWay: false, stepMajor: z(), stepMinor: z(), arcMasks: z() };
}
