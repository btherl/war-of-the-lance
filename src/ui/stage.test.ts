// The stage with the real presenter: which real pauses of the game's own
// screen it leaves out, shows with their own frame or shows with the presenter's, and K with no
// units drawn by the presenter, the frames queued with their cycles.

import { describe, expect, it } from 'vitest';
import type { Game } from '../engine/game';
import { makeScreen } from '../engine/foundations';
import { type KeyWait, Module } from '../engine/rules/context';
import { StateBlock, TU, UN } from '../engine/state/block';
import { Presenter } from '../rules/computer/presenter';
import { Stage } from './stage';

function setup(module: number, un30 = 1) {
  const state = new StateBlock();
  state.poke(TU, 7);
  state.poke(TU + 1, 1);
  state.poke(UN + 30, un30);
  const game = { state, module, whitestoneComputer: true, mapTables: {}, screen: makeScreen(state) } as unknown as Game;
  const stage = new Stage(game);
  const presenter = new Presenter(state, () => ({}) as never, makeScreen(new StateBlock()));
  stage.attach(presenter);
  return { game, stage, presenter, state };
}

const heroMenu: KeyWait = { kind: 'menu', title: 'HERO', options: ['REST', 'SEEK AID', 'REJOIN'], selected: 0 };

describe('the stage: K with no units (33(f))', () => {
  it('queues the presenter\'s two pauses, each with its cycles and no label, beginning the stretch', () => {
    for (const un30 of [0, 1, 5, 9]) {
      const { stage, game } = setup(Module.Subversion, un30);
      const how = stage.classify(Module.Subversion, undefined, 1_000_000, 0);
      expect(how).toEqual({ kind: 'noUnits' });
      expect(stage.showing()).toBe('game');
      stage.noUnits(game.screen!.hires().slice());
      expect(stage.showing()).toBe('presenter');
      expect(stage.module()).toBe(Module.Subversion);
      const q = stage.take();
      expect(q.map((x) => x.cycles)).toEqual([(3000 + 500 * un30) * 677, (3000 + 500 * un30) * 677]);
      expect(q.every((x) => x.frame.length === 8192)).toBe(true);
      expect(stage.take()).toEqual([]);
    }
  });

  it('is not shown for the real K when the AI waited in K (its pauses are left out)', () => {
    const { stage, game } = setup(Module.Subversion);
    stage.beforeAi({ kind: 'menu', title: 'SUBVERSION', options: ['END'], selected: 0 }, game.screen!.hires().slice());
    stage.take();
    expect(stage.classify(Module.Subversion, undefined, 5, 0)).toEqual({ kind: 'hidden' });
  });
});

describe('the stage: W\'s result and A\'s delay (33(d), (e))', () => {
  it('a result frame is the presenter\'s, with the hero\'s menu over the real screen as W has drawn it', () => {
    const { stage, game } = setup(Module.Quests);
    // The real W has a menu on row 18 and then a result on row 20.
    const real = game.screen!;
    stage.beforeAi(heroMenu, real.hires().slice());
    stage.take();
    real.ram[0x2000 + 40 * 8 + 5] = 0x55; // (a mark on the hi-res page: the result's pixels)
    real.ram[0x25] = 19;
    const before = stage.presenter!.screen.hires().slice();
    const how = stage.classify(Module.Quests, undefined, (2500 + 500) * 1818, 0);
    expect(how.kind).toBe('held');
    const frame = (how as { frame: Uint8Array }).frame;
    expect(frame).toEqual(stage.presenter!.screen.hires());
    expect(frame).not.toEqual(before);
    expect(frame[40 * 8 + 5]).toBe(0x55);
    expect(stage.showing()).toBe('presenter');
  });

  it('the replacements: delay 3000 held on the arrival\'s frame at any level; the total\'s work and others hidden', () => {
    for (const un30 of [0, 1, 5, 9]) {
      const { stage, game } = setup(Module.Reinforcements, un30);
      stage.beforeAi({ kind: 'space', screen: 'arrival' }, game.screen!.hires().slice());
      stage.take();
      expect(stage.classify(Module.Reinforcements, undefined, 3000 * 677, 0).kind).toBe('held');
      expect(stage.classify(Module.Reinforcements, undefined, 31000, 0).kind).toBe('hidden');
    }
  });
});
