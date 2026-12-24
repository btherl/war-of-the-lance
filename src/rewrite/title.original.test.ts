// Checks modules Y (the title screen) and Z (the accelerator menu) against the original.
// No save state starts there, so the original's Y and Z are run on the headless //e from
// the save at the opening menu (its memory has DRAW.F, L and the state block as HELLO
// leaves them), on a cleared screen, each loaded at $4000 and CALLed as the loader V2 does.
// The engine runs the clean-room Y and Z (src/rules/title.ts, the defaults) on a
// screen started as the original's; after every key, and when each module ends, the screens
// (hi-res and text page), the state blocks, the next module and RNDSEED must match. It lives
// here, not beside src/rules/title.ts, because it runs the original and reaches the screen and
// DRAW.F's tables through foundations.ts, which src/rules/ never imports.

import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Packed } from '../engine/applesoft/float';
import { ApplesoftRnd } from '../engine/applesoft/rnd';
import { loadMapTables, makeScreen } from '../engine/foundations';
import { StateBlock } from '../engine/state/block';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame } from '../test-support/original-game';
import { originalFile, screenDiff, stateDiff } from '../test-support/lockstep';
import { type KeyWait, Module, type ModuleContext } from '../engine/rules/context';
import { moduleStart } from '../engine/modules';
// @ts-expect-error -- plain JavaScript tool module
import { Apple2 } from '../../tools/apple2.mjs';

const disks = loadOriginalDisks();
const have = !!disks && haveOriginalGame('opening');

/** Where the CALLs return to: a JMP to itself at $0300. */
const TRAP = 0x300;

function original() {
  const config = JSON.parse(fs.readFileSync('local.config.json', 'utf8'));
  const a = new Apple2(fs.readFileSync('local/rom/apple2e-enhanced.bin'), `${config.originalsDir}/Warlance_Newgame_Savedgame_Choice.aws.yaml`);
  // A clear screen and the whole screen as the text window, as HELLO leaves them.
  a.ram.fill(0, 0x2000, 0x4000);
  a.ram.fill(0xa0, 0x400, 0x800);
  a.ram.set([0, 40, 0, 24], 0x20);
  a.ram.set([0x4c, TRAP & 0xff, TRAP >> 8], TRAP);
  return a;
}

/** The original, from a CALL of `module` at $4000, until it waits for a key or returns. */
function call(a: any, module: string): void {
  a.ram.set(disks!.scenario.file(module), 0x4000);
  a.cpu.sp = 0xff;
  a.cpu.push((TRAP - 1) >> 8);
  a.cpu.push((TRAP - 1) & 0xff);
  a.cpu.pc = 0x4000;
}

function run(a: any): 'idle' | 'returned' {
  for (let i = 0; i < 50_000_000; i++) {
    a.cpu.step();
    if (a.cpu.pc === TRAP) return 'returned';
    if (a.keys.length === 0 && a.keyPolls >= 300) return 'idle';
  }
  throw new Error('the original neither waited nor returned');
}

const seed = (a: any) => Array.from(a.ram.subarray(0xc9, 0xce)) as unknown as Packed;

/** Y then Z with `keys` (Y's first, then Z's), in both. */
function check(keys: string): void {
  const a = original();
  const state = new StateBlock();
  state.bytes.set(a.stateBlock());
  const sc = makeScreen(state, a.ram);
  let rnd = new ApplesoftRnd(seed(a));
  const ctx: ModuleContext = {
    state, screen: sc, files: originalFile, rnd: () => rnd.next(),
    tables: loadMapTables(a.ram.slice(0x0b00, 0x0d80), disks!.scenario.file('DRAW.F')),
  };
  const same = (where: string) => {
    expect(screenDiff(sc.hires(), a.ram.subarray(0x2000, 0x4000)), `${where}: hi-res`).toBe('');
    expect(Array.from(sc.ram.subarray(0x400, 0x800)), `${where}: text page`).toEqual(Array.from(a.ram.subarray(0x400, 0x800)));
    expect(stateDiff(state, (() => { const b = new StateBlock(); b.bytes.set(a.stateBlock()); return b; })()), `${where}: state`).toBe('');
  };
  let k = 0;
  for (const [module, m, next] of [['Y', Module.Title, Module.Setup], ['Z', Module.Setup, Module.Opening]] as const) {
    call(a, module);
    const gen = moduleStart(m)!(ctx, { fromMap: false, afterNews: false });
    let ev: IteratorResult<KeyWait, number> = gen.next();
    for (;;) {
      const r = run(a);
      if (r === 'returned') break;
      expect(ev.done, `${module} waits as the original does`).toBe(false);
      same(`${module} before key ${k}`);
      const key = keys.charCodeAt(k++);
      a.keys.push(key | 0x80);
      a.keyPolls = 0;
      a.runUntilKeyTaken();
      rnd = new ApplesoftRnd(a.seedAtKey);
      ev = gen.next(key);
    }
    expect(ev.done, `${module} ends with the original`).toBe(true);
    expect(ev.value).toBe(next);
    expect(a.ram[9]).toBe(next);
    same(`${module} at its end`);
    expect(rnd.state, `${module}: RNDSEED at its end`).toEqual(seed(a));
  }
  expect(k).toBe(keys.length);
}

describe.skipIf(!have)('modules Y and Z against the original', () => {
  it('title, then no speed-up board', () => check(' 4'));
  it('keys other than space at the title, and outside 1-4 in the menu', () => check('xA 0954'));
  it('an accelerator board', () => check(' 1'));
  it('a Speed Demon, with its note', () => check(' 2x '));
  it('an Apple IIgs', () => check(' 3'));
});
