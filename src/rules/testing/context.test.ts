// The shared test context, checked against docs/rules/reading.md ("The shared test context"):
// the context's RND, its seed and its count; the boot, the state block, the screen and the
// tables with and without files; the fields given and those left absent; and runModule's
// waits, next module and keys left.

import { describe, expect, it } from 'vitest';
import type { KeyWait, Keys, ModuleContext } from '../../engine/rules/context';
import { ApplesoftRnd, seedOnOriginalCycle } from '../../engine/applesoft/rnd';
import { StateBlock } from '../../engine/state/block';
import type { SaveDisk } from '../../engine/save/save-disk';
import { mapRoutines } from '../map/routines';
import { runModule, testContext } from './context';

/** A file's made-up bytes: different from file to file and from byte to byte, never 0. */
function fileBytes(name: string, length: number): Uint8Array {
  let seed = 0;
  for (const c of name) seed = (seed * 31 + c.charCodeAt(0)) & 0xff;
  return Uint8Array.from({ length }, (_, i) => ((i * 7 + seed + (i >> 8) * 13) % 255) + 1);
}

const BOOT_FILES: Record<string, number> = { 'ROPE.CHR': 768, 'BORDER.O': 230, 'DRAW.F': 4735, L: 2304, 'scenario/WL.INIT': 640 };

function files(name: string): Uint8Array {
  if (!(name in BOOT_FILES)) throw new Error(`no ${name} on the disks`);
  return fileBytes(name, BOOT_FILES[name]!);
}

const waitA: KeyWait = { kind: 'space', screen: 'first' };
const waitB: KeyWait = { kind: 'key', screen: 'second' };

/** A made-up module: two waits, then 7. It records the keys it is given and its entry. */
function twoWaits(log: unknown[]) {
  return function* (ctx: ModuleContext, entry: { fromMap: boolean; afterNews: boolean }): Keys {
    log.push(entry);
    log.push(yield { ...waitA });
    log.push(yield { ...waitB });
    return 7;
  };
}

describe('testContext: RND', () => {
  it('draws count each RND', () => {
    const a = testContext({ seed: 9 });
    const b = testContext({ seed: 9 });
    const va = [a.ctx.rnd(), a.ctx.rnd(), a.ctx.rnd()];
    const vb = [b.ctx.rnd(), b.ctx.rnd(), b.ctx.rnd()];
    expect(a.draws()).toBe(3);
    expect(b.draws()).toBe(3);
    expect(va).toEqual(vb);
  });

  it('starts from the seed that many draws along the original cycle (1 by default)', () => {
    const expected = (n: number) => {
      const r = new ApplesoftRnd(seedOnOriginalCycle(n));
      return [r.next(), r.next()];
    };
    const d = testContext().ctx;
    expect([d.rnd(), d.rnd()]).toEqual(expected(1));
    const s = testContext({ seed: 250 }).ctx;
    expect([s.rnd(), s.rnd()]).toEqual(expected(250));
    expect(expected(250)).not.toEqual(expected(1));
  });

  it('counts draws made through a replacement that calls the original, but not polls', () => {
    const { ctx, draws } = testContext();
    const orig = ctx.rnd;
    ctx.rnd = () => orig();
    ctx.rnd();
    ctx.rndPoll = () => {};
    ctx.rndPoll();
    expect(draws()).toBe(1);
  });

  it('writes no RNDSEED into zero page', () => {
    const { ctx } = testContext({ screen: true });
    ctx.rnd();
    expect([...ctx.screen!.ram.subarray(0xc9, 0xce)]).toEqual([0, 0, 0, 0, 0]);
  });
});

describe('testContext: state, screen and tables', () => {
  it('a screen when asked', () => {
    // Without files its main memory is all 0 (INVFLG too, which would store 'A' as 0), so the
    // test sets NORMAL and HOME first.
    const { ctx } = testContext({ screen: true });
    ctx.screen!.normal();
    ctx.screen!.home();
    ctx.screen!.print('A');
    expect(ctx.screen!.ram[0x0400]).toBe(0xc1);
    expect(ctx.screen!.state).toBe(ctx.state);
    // With files, the boot's screen is ready as HELLO leaves it.
    const booted = testContext({ files, screen: true }).ctx.screen!;
    booted.print('A');
    expect(booted.ram[0x0400]).toBe(0xc1);
  });

  it('headless by default: no screen, a new state block of zeros, tables of zeros', () => {
    const { ctx } = testContext();
    expect(ctx.screen).toBeUndefined();
    expect(ctx.state.bytes.every((b) => b === 0)).toBe(true);
    const t = ctx.tables;
    expect([t.tileHeight.length, t.tileElevation.length, t.tileCost.length]).toEqual([128, 128, 128]);
    expect([t.stepMajor.length, t.stepMinor.length, t.arcMasks.length]).toEqual([129, 129, 8]);
    for (const a of [t.tileHeight, t.tileElevation, t.tileCost, t.stepMajor, t.stepMinor, t.arcMasks]) {
      expect(a.every((b) => b === 0)).toBe(true);
    }
    expect([t.positionBase, t.mapBase, t.slotCounts, t.maxX, t.maxY, t.twoWay]).toEqual([0, 0, [0, 0], 0, 0, false]);
  });

  it('a screen without files: on the given state block, its main memory zeros', () => {
    const state = new StateBlock();
    const { ctx } = testContext({ state, screen: true });
    expect(ctx.state).toBe(state);
    expect(ctx.screen!.state).toBe(state);
    expect(ctx.screen!.ram.every((b) => b === 0)).toBe(true);
    expect(typeof ctx.screen!.map.redraw).toBe('function');
  });

  it('with files: the boot state and screen, ctx.files, and the scenario tables', () => {
    const { ctx } = testContext({ files, screen: true });
    expect(ctx.files).toBe(files);
    // The boot's state block: BORDER.O at $FC00, ROPE.CHR at $FD00.
    expect(ctx.state.peek(0xfc00)).toBe(files('BORDER.O')[0]);
    expect(ctx.state.peek(0xfd00)).toBe(files('ROPE.CHR')[0]);
    // The boot's screen: DRAW.F at $0D80, and HELLO's bytes.
    expect(ctx.screen!.ram[0x0d80]).toBe(files('DRAW.F')[0]);
    expect(ctx.screen!.ram[853]).toBe(5);
    expect(ctx.screen!.state).toBe(ctx.state);
    expect(ctx.tables).toEqual(mapRoutines.loadMapTables(files('scenario/WL.INIT'), files('DRAW.F')));
  });

  it('with files, headless: the boot state, no screen', () => {
    const { ctx } = testContext({ files });
    expect(ctx.screen).toBeUndefined();
    expect(ctx.state.peek(0xfd00)).toBe(files('ROPE.CHR')[0]);
  });

  it('with files and state: the given state, a new screen with a copy of the boot memory', () => {
    const state = new StateBlock();
    const { ctx } = testContext({ files, state, screen: true });
    expect(ctx.state).toBe(state);
    expect(state.peek(0xfd00)).toBe(0);
    const scr = ctx.screen!;
    expect(scr.state).toBe(state);
    expect(scr.ram[0x0d80]).toBe(files('DRAW.F')[0]);
    expect(scr.ram[853]).toBe(5);
    // A new screen: nothing on it is as the boot's HOME left it but main memory.
    expect(scr.clears).toBe(0);
    expect(scr.textMode).toBe(false);
  });

  it('runs the boot with files even when no screen is asked for', () => {
    const asked: string[] = [];
    testContext({ files: (n) => { asked.push(n); return files(n); } });
    expect(asked).toEqual(expect.arrayContaining(['ROPE.CHR', 'BORDER.O', 'DRAW.F', 'L', 'scenario/WL.INIT']));
  });
});

describe('testContext: the other fields', () => {
  it('gives each option as the field of the same name', () => {
    const strayRead = (a: number) => a & 0xff;
    const usrRead = (a: number) => a >> 8;
    const fixes = { core: false };
    const saveDisk = {} as SaveDisk;
    const { ctx } = testContext({ fixes, originalBugs: true, strayRead, usrRead, saveDisk, whitestoneOffered: true, playOnOffered: true });
    expect(ctx.fixes).toBe(fixes);
    expect(ctx.originalBugs).toBe(true);
    expect(ctx.strayRead).toBe(strayRead);
    expect(ctx.usrRead).toBe(usrRead);
    expect(ctx.saveDisk).toBe(saveDisk);
    expect(ctx.whitestoneOffered).toBe(true);
    expect(ctx.playOnOffered).toBe(true);
  });

  it('leaves everything else absent', () => {
    const { ctx } = testContext({ screen: true });
    for (const k of ['rndKey', 'rndPoll', 'say', 'strayImpact', 'setWhitestoneComputer', 'playOn', 'files', 'fixes', 'originalBugs', 'strayRead', 'usrRead', 'saveDisk', 'whitestoneOffered', 'playOnOffered']) {
      expect(k in ctx, k).toBe(false);
    }
    expect(ctx.screen!.onDelay).toBeUndefined();
    expect(ctx.screen!.onMark).toBeUndefined();
  });
});

describe('runModule', () => {
  it('runs a module to its end', () => {
    const log: unknown[] = [];
    const { ctx } = testContext();
    const r = runModule(twoWaits(log), ctx, [32, 13]);
    expect(r.waits).toEqual([waitA, waitB]);
    expect(r.next).toBe(7);
    expect(r.keysLeft).toBe(0);
    expect(log).toEqual([{ fromMap: false, afterNews: false }, 32, 13]);
  });

  it('stops when the keys run out', () => {
    const { ctx } = testContext();
    const r = runModule(twoWaits([]), ctx, [32]);
    expect(r.waits).toEqual([waitA, waitB]);
    expect(r.next).toBeUndefined();
    expect(r.keysLeft).toBe(0);
  });

  it('with no keys, the first wait', () => {
    const r = runModule(twoWaits([]), testContext().ctx, []);
    expect(r.waits).toEqual([waitA]);
    expect(r.next).toBeUndefined();
    expect(r.keysLeft).toBe(0);
  });

  it('counts the keys left after the return', () => {
    const r = runModule(twoWaits([]), testContext().ctx, [1, 2, 3, 4]);
    expect(r.next).toBe(7);
    expect(r.keysLeft).toBe(2);
  });

  it('keeps the wait objects themselves', () => {
    const yielded: KeyWait[] = [];
    function* mod(): Keys {
      const w: KeyWait = { kind: 'space', screen: 'x' };
      yielded.push(w);
      yield w;
      return 4;
    }
    const r = runModule(mod, testContext().ctx, [32]);
    expect(r.waits[0]).toBe(yielded[0]);
  });

  it('passes the context and the entry, first resuming with 0', () => {
    let seen: unknown[] = [];
    function* mod(ctx: ModuleContext, entry: { fromMap: boolean; afterNews: boolean }): Keys {
      seen = [ctx, entry];
      return 3;
    }
    const { ctx } = testContext();
    expect(runModule(mod, ctx, [], { afterNews: true })).toEqual({ waits: [], next: 3, keysLeft: 0 });
    expect(seen).toEqual([ctx, { fromMap: false, afterNews: true }]);
    expect(seen[0]).toBe(ctx);
    runModule(mod, ctx, [], { fromMap: true });
    expect(seen[1]).toEqual({ fromMap: true, afterNews: false });
  });

  it('lets an error from the module through', () => {
    function* mod(): Keys {
      yield { kind: 'key', screen: '' };
      throw new Error('boom');
    }
    expect(() => runModule(mod, testContext().ctx, [1])).toThrow('boom');
  });
});
