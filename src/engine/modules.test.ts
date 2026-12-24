// The module table (modules.ts): the code each module runs (the new rules), the test-only
// `differ`, and the driver's count of RND draws.

import { describe, expect, it, vi } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { gamePlayer, openingPlayer } from '../test-support/players';
import { prng } from '../test-support/combat-fuzz';
import { seedOnOriginalCycle } from './applesoft/rnd';
import { Game, type GameEvent } from './game';
import { KeyedRnd } from './keyed-rnd';
import * as table from './modules';
import { moduleStart, parseModules, type ModuleStart } from './modules';
import { NEW_MODULES } from '../rules/index';
import { type KeyWait, type Keys, Module } from './rules/context';

const disks = loadOriginalDisks();

/** Resumes `gen` past any module events, to the next key wait (or the end). */
function toWait(gen: Generator<GameEvent, number, number>, key: number): IteratorResult<GameEvent, number> {
  let ev = gen.next(key);
  while (!ev.done && ev.value.kind === 'module') ev = gen.next(0);
  return ev;
}

/** A module number the table has no code for. */
const NONE = 13 as Module;

describe('moduleStart', () => {
  it('has no old/new switch', () => {
    expect('OLD_MODULES' in table).toBe(false);
    expect('DEFAULT_NEW' in table).toBe(false);
    expect('setModuleDefaults' in table).toBe(false);
  });

  it('runs the rules code for every module', () => {
    expect(moduleStart(Module.Movement)).toBe(NEW_MODULES[Module.Movement]);
    expect(moduleStart(Module.ComputerMoves)).toBe(NEW_MODULES[Module.ComputerMoves]);
    expect(moduleStart(Module.ComputerTurn)).toBe(NEW_MODULES[Module.ComputerTurn]);
    for (const m of (Object.keys(NEW_MODULES).map(Number) as Module[])) expect(moduleStart(m), `module ${m}`).toBe(NEW_MODULES[m]);
    expect(Object.keys(NEW_MODULES).length).toBeGreaterThan(0);
  });

  it("takes a test's own module function", () => {
    const fn: ModuleStart = function* (): Keys { return Module.Setup; };
    expect(moduleStart(Module.Movement, { [Module.Movement]: fn })).toBe(fn);
    expect(moduleStart(Module.Movement, {})).toBe(NEW_MODULES[Module.Movement]);
  });

  it('has none for a module number that has no code (the driver stops there)', () => {
    expect(moduleStart(NONE)).toBeUndefined();
  });

  it('parses a choice: only `differ`, and only with WOTL_TEST_VARIANTS=1', () => {
    vi.stubEnv('WOTL_TEST_VARIANTS', '');
    try {
      expect(parseModules('')).toEqual({});
      expect(() => parseModules('4=new')).toThrow();
      expect(() => parseModules('4=old')).toThrow();
      expect(() => parseModules('99=differ')).toThrow();
      expect(() => parseModules('17=differ')).toThrow('differ only with WOTL_TEST_VARIANTS=1');
      expect(() => moduleStart(Module.NextTurn, { [Module.NextTurn]: 'differ' })).toThrow('differ only with WOTL_TEST_VARIANTS=1');
      vi.stubEnv('WOTL_TEST_VARIANTS', '1');
      expect(parseModules('17=differ')).toEqual({ 17: 'differ' });
      expect(() => parseModules('17=differ=new')).toThrow();
      expect(() => parseModules('4=new')).toThrow();
      const changed = moduleStart(Module.NextTurn, { [Module.NextTurn]: 'differ' });
      expect(typeof changed).toBe('function');
      expect(changed).not.toBe(NEW_MODULES[Module.NextTurn]);
      // (The new module changed: a module with no code has none to change.)
      expect(() => moduleStart(NONE, { [NONE]: 'differ' })).toThrow('no new module for 13');
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe.skipIf(!disks)('the driver', () => {
  it('runs a module given as a function', () => {
    const fake: ModuleStart = function* (): Keys {
      yield { kind: 'key', screen: 'fake' };
      return Module.Setup;
    };
    const game = Game.fromBoot(disks!, seedOnOriginalCycle(1), undefined, { title: true, use: { [Module.Title]: fake } });
    const gen = game.play();
    const first = gen.next(0);
    expect(first.value).toEqual({ kind: 'module', module: Module.Title });
    expect(toWait(gen, 0).value).toEqual({ kind: 'key', screen: 'fake' });
    const after = gen.next(32);
    expect(after.value).toEqual({ kind: 'module', module: Module.Setup });
  });


  it('counts draws', () => {
    const game = Game.fromBoot(disks!, seedOnOriginalCycle(1), undefined, { title: true, humanTiming: true });
    let count = 0;
    const next = game.rnd.next.bind(game.rnd);
    game.rnd.next = () => {
      count++;
      return next();
    };
    const gen = game.play();
    toWait(gen, 0);
    toWait(gen, 32);
    expect(count).toBeGreaterThan(0);
    expect(game.draws).toBe(count);
  });

  it('counts keyed draws', () => {
    const spy = vi.spyOn(KeyedRnd.prototype, 'next');
    try {
      const game = Game.fromBoot(disks!, seedOnOriginalCycle(1), undefined, { comparison: true });
      const r = prng(5);
      const opening = openingPlayer(r);
      const player = gamePlayer(r, () => game.state);
      const gen = game.play();
      let ev = toWait(gen, 0);
      for (let k = 0; k < 300 && !ev.done; k++) {
        const wait = ev.value as KeyWait;
        const key = game.module === Module.Opening ? opening(wait) : player(wait, game.module);
        ev = toWait(gen, key.charCodeAt(0));
      }
      expect(spy.mock.calls.length).toBeGreaterThan(0);
      expect(game.draws).toBe(spy.mock.calls.length);
    } finally {
      spy.mockRestore();
    }
  }, 60_000);
});
