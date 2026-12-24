// Modules Y (the title screen) and Z (the accelerator menu), checked against
// docs/rules/title.md: the screen calls in order, the waits, the RND draws, the state block
// and the main memory left. The screen is a fake that records each call (and keeps main
// memory for its pokes); the context has a counting RND.

import { describe, expect, it } from 'vitest';
import type { ScreenApi } from '../engine/api';
import type { KeyWait, Keys, ModuleContext } from '../engine/rules/context';
import { Module } from '../engine/rules/context';
import { StateBlock } from '../engine/state/block';
import { NEW_MODULES } from './index';
import { acceleratorMenu, titleScreen } from './title';

type Call = (string | number)[];

function fakeScreen(state: StateBlock): { screen: ScreenApi; log: Call[] } {
  const log: Call[] = [];
  const ram = new Uint8Array(0xc000);
  const rec = (name: string) => (...args: (string | number)[]) => { log.push([name, ...args]); };
  const screen = {
    state,
    ram,
    textMode: false,
    animationSteps: 0,
    clears: 0,
    call: rec('call'),
    poke(a: number, v: number) { log.push(['poke', a, v]); if (a < 0xc000) ram[a] = v; else if (a >= 0xd000) state.poke(a, v); },
    peek(a: number) { return a < 0xc000 ? ram[a]! : a >= 0xd000 ? state.peek(a) : 0; },
    boxAt: rec('boxAt'),
    home: rec('home'),
    inverse: rec('inverse'),
    normal: rec('normal'),
    htab: rec('htab'),
    vtab: rec('vtab'),
    print: rec('print'),
    cr: rec('cr'),
  };
  // Any other call is one the doc does not name: record it under its own name, so a test fails.
  const proxy = new Proxy(screen as Record<string, unknown>, {
    get(target, prop) {
      if (typeof prop === 'string' && !(prop in target)) return rec(`unexpected:${prop}`);
      return target[prop as string];
    },
    set(target, prop, value) {
      if (prop !== 'clears') log.push(['set', String(prop)]);
      target[prop as string] = value;
      return true;
    },
  });
  return { screen: proxy as unknown as ScreenApi, log };
}

function makeCtx(withScreen: boolean) {
  const state = new StateBlock();
  let draws = 0;
  const ctx = {
    state,
    tables: {} as ModuleContext['tables'],
    rnd: () => { draws++; return 0.5; },
    rndPoll: () => { throw new Error('rndPoll called'); },
  } as ModuleContext;
  const fake = withScreen ? fakeScreen(state) : undefined;
  if (fake) ctx.screen = fake.screen;
  return { ctx, state, log: fake?.log ?? [], ram: fake?.screen.ram, draws: () => draws };
}

/** Runs a module with the given keys: each wait yielded, and the module returned. */
function run(gen: Keys, keys: number[]): { waits: KeyWait[]; next: number | undefined; left: number } {
  const waits: KeyWait[] = [];
  let r = gen.next(0);
  let i = 0;
  while (!r.done) {
    waits.push(r.value);
    if (i >= keys.length) return { waits, next: undefined, left: 0 };
    r = gen.next(keys[i++]!);
  }
  return { waits, next: r.value, left: keys.length - i };
}

const line = (col: number, row: number, text: string): Call[] => [['htab', col], ['vtab', row], ['print', text], ['cr']];
const rowFirst = (row: number, col: number, text: string): Call[] => [['vtab', row], ['htab', col], ['print', text], ['cr']];
const clear: Call[] = [['home'], ['call', 3528]];

const TITLE_DRAWING: Call[] = [
  ['boxAt', 0, 0, 39, 23],
  ...line(7, 3, 'STRATEGIC SIMULATIONS INC.'),
  ...line(15, 5, 'PRESENTS...'),
  ['boxAt', 8, 6, 27, 10],
  ...line(11, 9, 'WAR OF THE LANCE'),
  ['normal'],
  ...line(18, 13, 'BY'),
  ...line(5, 15, 'DAVID LANDREY & CHUCK KROEGEL'),
  ...line(2, 17, '(C) 1989 TSR, INC, ALL RIGHTS RESERVED'),
  ...line(3, 18, '(C) 1989 STRATEGIC SIMULATIONS, INC.'),
  ...line(14, 20, 'VERSION 1.0'),
  ['htab', 7], ['vtab', 22], ['print', 'PRESS '], ['inverse'], ['print', '<SPACE>'], ['normal'],
  ['print', ' TO CONTINUE'], ['cr'],
];

const MENU_DRAWING: Call[] = [
  ...clear,
  ...clear,
  ['boxAt', 0, 0, 39, 23],
  ['boxAt', 0, 4, 39, 4],
  ['boxAt', 9, 0, 9, 4],
  ['boxAt', 28, 0, 28, 4],
  ['vtab', 3], ['htab', 12], ['print', 'WAR OF THE LANCE'],
  ['poke', 9000, 0], ['poke', 9030, 0],
  ['poke', 32, 1], ['poke', 33, 39], ['poke', 34, 5], ['poke', 35, 23],
  ...clear,
  ...rowFirst(7, 3, '(1) ACCELERATOR BOARD'),
  ...rowFirst(9, 3, '(2) SPEED DEMON'),
  ...rowFirst(11, 3, '(3) APPLE IIGS'),
  ...rowFirst(13, 3, '(4) NO SPEED UP BOARD'),
  ...rowFirst(16, 3, 'PRESS KEYS (1-4)'),
  ['vtab', 19], ['htab', 3], ['inverse'], ['print', 'NOTE:DEPRESS CAPS LOCK KEY'], ['cr'], ['normal'],
];

const SPEED_DEMON_NOTE: Call[] = [
  ...clear,
  ...rowFirst(7, 3, 'NOTE: IF YOU HAVE AN OLDER SPEED'),
  ...rowFirst(8, 3, 'DEMON WHICH DOES NOT HAVE DIP'),
  ...rowFirst(9, 3, 'SWITCHES, THE GAME MAY SOMETIMES'),
  ...rowFirst(10, 3, 'NOT WORK PROPERLY. CONTACT THE'),
  ...rowFirst(11, 3, 'MCT COMPANY FOR AN UPDATED'),
  ...rowFirst(12, 3, 'VERSION.'),
  ['inverse'], ['vtab', 14], ['htab', 3], ['print', 'PRESS <SPACE> TO CONTINUE'], ['cr'], ['normal'],
];

const MENU_WAIT = { kind: 'key', screen: 'accelerator', prompt: 'Press 1 to 4' };
const TITLE_WAIT = { kind: 'space', screen: 'title' };
const NOTE_WAIT = { kind: 'space', screen: 'speed demon' };
const entry = { fromMap: false, afterNews: false };
const blank = new StateBlock().bytes;

describe('module Y: the title screen', () => {
  it('draws the title, waits for space, draws once and clears, then goes to Z', () => {
    const { ctx, state, log, draws } = makeCtx(true);
    const gen = titleScreen(ctx, entry);
    let r = gen.next(0);
    expect(log).toEqual(TITLE_DRAWING);
    expect(JSON.stringify(r.value)).toBe(JSON.stringify(TITLE_WAIT));
    expect(draws()).toBe(0);
    const before = log.length;
    for (const k of [65, 13, 49, 0x1b]) {
      r = gen.next(k);
      expect(JSON.stringify(r.value)).toBe(JSON.stringify(TITLE_WAIT));
      expect(log.length).toBe(before);
      expect(draws()).toBe(0);
    }
    r = gen.next(32);
    expect(r.done).toBe(true);
    expect(r.value).toBe(Module.Setup);
    expect(draws()).toBe(1);
    expect(log.slice(before)).toEqual(clear);
    expect(state.bytes).toEqual(blank);
  });

  it('without a screen: the same wait, one draw, and on to Z', () => {
    const { ctx, state, draws } = makeCtx(false);
    const { waits, next } = run(titleScreen(ctx, entry), [66, 32]);
    expect(waits.map((w) => JSON.stringify(w))).toEqual([JSON.stringify(TITLE_WAIT), JSON.stringify(TITLE_WAIT)]);
    expect(next).toBe(26);
    expect(draws()).toBe(1);
    expect(state.bytes).toEqual(blank);
  });
});

describe('module Z: the accelerator menu', () => {
  it('draws the frame and menu and waits for 1 to 4, ignoring other keys', () => {
    const { ctx, log, ram } = makeCtx(true);
    const gen = acceleratorMenu(ctx, entry);
    let r = gen.next(0);
    expect(log).toEqual(MENU_DRAWING);
    expect(JSON.stringify(r.value)).toBe(JSON.stringify(MENU_WAIT));
    expect([ram![32], ram![33], ram![34], ram![35]]).toEqual([1, 39, 5, 23]);
    const before = log.length;
    for (const k of [48, 53, 32, 65, 33]) {
      r = gen.next(k);
      expect(JSON.stringify(r.value)).toBe(JSON.stringify(MENU_WAIT));
      expect(log.length).toBe(before);
    }
  });

  const tail = (board: boolean): Call[] => [
    ...(board ? [['poke', 9000, 1]] as Call[] : []),
    ...clear,
    ['poke', 0, 0],
  ];

  it('(1) ACCELERATOR BOARD: 9000 set, $D6D8 set to 77, on to U', () => {
    const { ctx, state, log, ram, draws } = makeCtx(true);
    ram![0] = 9;
    const gen = acceleratorMenu(ctx, entry);
    gen.next(0);
    const before = log.length;
    const r = gen.next(49);
    expect(r).toEqual({ done: true, value: Module.Opening });
    expect(log.slice(before)).toEqual([['poke', 9000, 1], ...tail(true)]);
    const expected = new StateBlock();
    expected.poke(55000, 77);
    expect(state.bytes).toEqual(expected.bytes);
    expect([ram![9000], ram![9030], ram![0]]).toEqual([1, 0, 0]);
    expect(draws()).toBe(0);
  });

  it('(2) SPEED DEMON: the note and its space wait, then on to U', () => {
    const { ctx, state, log, ram, draws } = makeCtx(true);
    const gen = acceleratorMenu(ctx, entry);
    gen.next(0);
    const before = log.length;
    let r = gen.next(50);
    expect(log.slice(before)).toEqual([['poke', 9000, 1], ...SPEED_DEMON_NOTE]);
    expect(JSON.stringify(r.value)).toBe(JSON.stringify(NOTE_WAIT));
    const atNote = log.length;
    for (const k of [49, 13, 65]) {
      r = gen.next(k);
      expect(JSON.stringify(r.value)).toBe(JSON.stringify(NOTE_WAIT));
      expect(log.length).toBe(atNote);
    }
    r = gen.next(32);
    expect(r).toEqual({ done: true, value: 21 });
    expect(log.slice(atNote)).toEqual(tail(true));
    expect(state.bytes).toEqual(blank);
    expect([ram![9000], ram![9030]]).toEqual([1, 0]);
    expect(draws()).toBe(0);
  });

  it('(3) APPLE IIGS: 9000 set twice, on to U', () => {
    const { ctx, state, log, ram } = makeCtx(true);
    const gen = acceleratorMenu(ctx, entry);
    gen.next(0);
    const before = log.length;
    expect(gen.next(51)).toEqual({ done: true, value: 21 });
    expect(log.slice(before)).toEqual([['poke', 9000, 1], ...tail(true)]);
    expect(state.bytes).toEqual(blank);
    expect(ram![9000]).toBe(1);
  });

  it('(4) NO SPEED UP BOARD: 9000 left 0, on to U', () => {
    const { ctx, state, log, ram } = makeCtx(true);
    const gen = acceleratorMenu(ctx, entry);
    gen.next(0);
    const before = log.length;
    expect(gen.next(52)).toEqual({ done: true, value: 21 });
    expect(log.slice(before)).toEqual(tail(false));
    expect(state.bytes).toEqual(blank);
    expect([ram![9000], ram![9030]]).toEqual([0, 0]);
  });

  it('without a screen: the same waits, $D6D8 set only for (1), no draws', () => {
    for (const choice of [49, 50, 51, 52]) {
      const { ctx, state, draws } = makeCtx(false);
      const keys = choice === 50 ? [55, choice, 66, 32] : [55, choice];
      const { waits, next, left } = run(acceleratorMenu(ctx, entry), keys);
      const expected = [MENU_WAIT, MENU_WAIT, ...(choice === 50 ? [NOTE_WAIT, NOTE_WAIT] : [])];
      expect(waits.map((w) => JSON.stringify(w))).toEqual(expected.map((w) => JSON.stringify(w)));
      expect(next).toBe(21);
      expect(left).toBe(0);
      expect(draws()).toBe(0);
      expect(state.peek(55000)).toBe(choice === 49 ? 77 : 0);
      const others = Uint8Array.from(state.bytes);
      others[55000 - 0xd000] = 0;
      expect(others).toEqual(blank);
    }
  });
});

describe('registration', () => {
  it('Y and Z are in NEW_MODULES', () => {
    expect(NEW_MODULES[Module.Title]).toBe(titleScreen);
    expect(NEW_MODULES[Module.Setup]).toBe(acceleratorMenu);
  });
});
