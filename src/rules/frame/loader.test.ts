// The loaders, checked against docs/rules/loader.md: recall's rule byte by byte (the state
// block, main memory, the bytes dropped, no screen call), a made-up saved game recalled; for
// every module number, the screen work, the files enterModule asks for and their order, every
// byte it leaves in the state block and main memory, and its result, with and without a
// screen; the battle display's names read from UN and UN+1 when they are made, and the throws
// for names the disks lack; leaveBattleDisplay; and the map view's entry and return.

import { describe, expect, it } from 'vitest';
import type { FileSource, ScreenApi } from '../../engine/api';
import { StateBlock } from '../../engine/state/block';
import { NEW_FOUNDATIONS } from '../index';
import { testContext } from '../testing/context';
import { loader } from './loader';

const UN = 0xdb4a;

/** A file's made-up bytes: different from file to file and from byte to byte, never 0. */
function fileBytes(name: string, length: number): Uint8Array {
  let seed = 0;
  for (const c of name) seed = (seed * 31 + c.charCodeAt(0)) & 0xff;
  return Uint8Array.from({ length }, (_, i) => ((i * 7 + seed + (i >> 8) * 13) % 255) + 1);
}

/** The files on the disks, by name, with their lengths (the doc's brackets). */
const LENGTHS: Record<string, number> = {
  'C.TER': 128,
  'COMBAT.SHP': 4096,
  'TAC.INIT': 640,
  'NAT.DAT': 225,
  'MENU.DAT': 295,
  N: 4096,
  O: 2048,
  AP: 928,
  'Q1.DAT': 7000,
  'Q2.DAT': 5728,
  'N.TER': 128,
  'WL.INIT': 640,
};
for (let n = 0; n <= 17; n++) LENGTHS[`MAP${n}`] = 200;
for (let n = 0; n <= 12; n++) LENGTHS[`P${n}`] = n === 4 || n === 10 ? 768 : 1024;

/** A file source with LENGTHS' files, logging each name asked for; `onAsk` runs before it gives one. */
function source(log: string[], onAsk?: (name: string) => void): FileSource {
  return (name) => {
    log.push(name);
    onAsk?.(name);
    if (!(name in LENGTHS)) throw new Error(`no ${name} on the disks`);
    return fileBytes(name, LENGTHS[name]!);
  };
}

/** A pattern for memory to start with, so that a clear or a stray write shows. */
function fillPattern(bytes: Uint8Array, salt: number): void {
  for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 13 + salt + (i >> 9)) & 0xff;
}

/** A full-screen window, so the reference's home and clear behave as in a game. */
function setWindow(ram: Uint8Array): void {
  ram[0x20] = 0;
  ram[0x21] = 40;
  ram[0x22] = 0;
  ram[0x23] = 24;
  ram[0x24] = 0;
  ram[0x25] = 0;
  ram[0x32] = 255;
}

/** Records the screen's top-level calls (a call made from inside another is not recorded). */
function record(screen: ScreenApi): string[] {
  const calls: string[] = [];
  let depth = 0;
  const target = screen as unknown as Record<string, unknown>;
  const names = new Set<string>();
  for (let o: object | null = screen; o && o !== Object.prototype; o = Object.getPrototypeOf(o)) {
    for (const k of Object.getOwnPropertyNames(o)) names.add(k);
  }
  for (const k of names) {
    if (k === 'constructor') continue;
    const desc = Object.getOwnPropertyDescriptor(screen, k) ?? findDesc(screen, k);
    if (!desc || typeof desc.value !== 'function') continue;
    const orig = desc.value as (...a: unknown[]) => unknown;
    target[k] = function (this: unknown, ...a: unknown[]) {
      if (depth === 0) calls.push(`${k}(${a.join(',')})`);
      depth++;
      try {
        return orig.apply(screen, a);
      } finally {
        depth--;
      }
    };
  }
  return calls;
}

function findDesc(o: object, k: string): PropertyDescriptor | undefined {
  for (let p: object | null = o; p; p = Object.getPrototypeOf(p)) {
    const d = Object.getOwnPropertyDescriptor(p, k);
    if (d) return d;
  }
  return undefined;
}

/** A context's state and screen (or none), both filled with the pattern; UN = 7 and UN+1 = 5. */
function setup(withScreen: boolean, un = 7, un1 = 5) {
  const { ctx } = testContext({ screen: withScreen });
  fillPattern(ctx.state.bytes, 3);
  ctx.state.bytes[UN - 0xd000] = un;
  ctx.state.bytes[UN + 1 - 0xd000] = un1;
  if (ctx.screen) {
    fillPattern(ctx.screen.ram, 101);
    setWindow(ctx.screen.ram);
  }
  return { state: ctx.state, screen: ctx.screen };
}

/** A reference screen like `screen` (a copy of its state and memory), to make the expected bytes. */
function referenceOf(state: StateBlock, screen?: ScreenApi): { state: StateBlock; screen?: ScreenApi } {
  if (!screen) return { state: state.clone() };
  const { ctx } = testContext({ state: state.clone(), screen: true });
  ctx.screen!.ram.set(screen.ram);
  return { state: ctx.state, screen: ctx.screen };
}

/** The doc's rule, applied to the reference by hand. */
function put(ref: { state: StateBlock; screen?: ScreenApi }, name: string, addr: number): void {
  const data = fileBytes(name, LENGTHS[name]!);
  for (let i = 0; i < data.length; i++) {
    const a = addr + i;
    if (a >= 0xd000 && a <= 0xffff) ref.state.bytes[a - 0xd000] = data[i]!;
    else if (ref.screen && a < 0xc000) ref.screen.ram[a] = data[i]!;
  }
}

type Load = { name: string; addr: number; screenOnly?: boolean };

/** The doc's loads for each module number, in order; `poke880` for C and J. */
function expectedLoads(next: number, un: number, un1: number): { loads: Load[]; poke880: boolean; result?: 'tactical' } {
  switch (next) {
    case 9:
      return {
        loads: [
          { name: 'C.TER', addr: 56265 },
          { name: 'COMBAT.SHP', addr: 38656, screenOnly: true },
          { name: 'TAC.INIT', addr: 2816, screenOnly: true },
          { name: `MAP${un1}`, addr: 58501 },
        ],
        poke880: false,
        result: 'tactical',
      };
    case 2:
      return { loads: [], poke880: false };
    case 3:
      return { loads: [{ name: 'N', addr: 38656, screenOnly: true }], poke880: true };
    case 4:
      return { loads: [{ name: 'NAT.DAT', addr: 58501 }, { name: 'MENU.DAT', addr: 58726 }], poke880: false };
    case 8:
      return { loads: [{ name: 'NAT.DAT', addr: 36352 }], poke880: false };
    case 10:
      return { loads: [{ name: 'NAT.DAT', addr: 58501 }, { name: 'N', addr: 38656, screenOnly: true }], poke880: true };
    case 16:
      return {
        loads: [
          { name: 'AP', addr: 17000, screenOnly: true },
          { name: 'Q1.DAT', addr: 25600, screenOnly: true },
          { name: 'Q2.DAT', addr: 32600, screenOnly: true },
          { name: `P${un}`, addr: 18000, screenOnly: true },
          { name: 'NAT.DAT', addr: 58501 },
        ],
        poke880: false,
      };
    case 1:
    case 19:
      return { loads: [{ name: 'NAT.DAT', addr: 58671 }, { name: 'N', addr: 38656, screenOnly: true }], poke880: false };
    default:
      return { loads: [], poke880: false };
  }
}

function runEnter(next: number, withScreen: boolean, un = 7, un1 = 5) {
  const { state, screen } = setup(withScreen, un, un1);
  const ref = referenceOf(state, screen);
  const calls = screen ? record(screen) : [];
  const log: string[] = [];
  const result = loader.enterModule(state, source(log), next, screen);
  return { state, screen, ref, calls, log, result };
}

describe('the registry', () => {
  it('registers the loader as NEW_FOUNDATIONS.loader', () => {
    expect(NEW_FOUNDATIONS.loader).toBe(loader);
  });
});

describe('recall', () => {
  it('copies bytes from $D000 to $FFFF into the state given, and below $C000 into main memory directly', () => {
    const { ctx } = testContext({ screen: true });
    const screen = ctx.screen!;
    fillPattern(screen.ram, 9);
    const other = new StateBlock();
    fillPattern(other.bytes, 21);
    const before = Uint8Array.from(other.bytes);
    const screenStateBefore = Uint8Array.from(screen.state.bytes);
    const ramBefore = Uint8Array.from(screen.ram);
    const calls = record(screen);
    // Straddles $C000, runs through $C000–$CFFF into the state block.
    const data = fileBytes('X', 0x1100 + 0x20);
    loader.recall(other, data, 0xbff0, screen);
    expect(calls).toEqual([]);
    for (let i = 0; i < data.length; i++) {
      const a = 0xbff0 + i;
      if (a < 0xc000) expect(screen.ram[a]).toBe(data[i]);
      else if (a >= 0xd000) expect(other.bytes[a - 0xd000]).toBe(data[i]);
    }
    // Nothing else in main memory, the given state block beyond the copy, or the screen's state block.
    const ramExpected = Uint8Array.from(ramBefore);
    ramExpected.set(data.subarray(0, 0x10), 0xbff0);
    expect(screen.ram).toEqual(ramExpected);
    const stateExpected = Uint8Array.from(before);
    stateExpected.set(data.subarray(0x1010), 0);
    expect(other.bytes).toEqual(stateExpected);
    expect(screen.state.bytes).toEqual(screenStateBefore);
  });

  it('drops bytes past $FFFF without wrapping, and returns nothing', () => {
    const { ctx } = testContext({ screen: true });
    const screen = ctx.screen!;
    fillPattern(screen.ram, 4);
    const ramBefore = Uint8Array.from(screen.ram);
    const state = new StateBlock();
    const data = fileBytes('Y', 0x40);
    expect(loader.recall(state, data, 0xfff0, screen)).toBeUndefined();
    const expected = new Uint8Array(0x3000);
    expected.set(data.subarray(0, 0x10), 0x2ff0);
    expect(state.bytes).toEqual(expected);
    expect(screen.ram).toEqual(ramBefore);
  });

  it('without a screen, writes only the state block', () => {
    const state = new StateBlock();
    fillPattern(state.bytes, 5);
    const before = Uint8Array.from(state.bytes);
    const data = fileBytes('Z', 0x2000);
    loader.recall(state, data, 0xc800);
    const expected = Uint8Array.from(before);
    expected.set(data.subarray(0x800), 0);
    expect(state.bytes).toEqual(expected);
    // Wholly below $C000: nothing at all.
    loader.recall(state, data, 0x0800);
    expect(state.bytes).toEqual(expected);
  });

  it('drops bytes for $C000-$CFFF, with or without a screen', () => {
    const { ctx } = testContext({ screen: true });
    const screen = ctx.screen!;
    fillPattern(screen.ram, 8);
    fillPattern(ctx.state.bytes, 6);
    const ramBefore = Uint8Array.from(screen.ram);
    const stateBefore = Uint8Array.from(ctx.state.bytes);
    loader.recall(ctx.state, fileBytes('V', 0x1000), 0xc000, screen);
    loader.recall(ctx.state, fileBytes('V', 0x1000), 0xc000);
    expect(screen.ram).toEqual(ramBefore);
    expect(ctx.state.bytes).toEqual(stateBefore);
  });

  it('never goes through the screen\'s poke', () => {
    const { ctx } = testContext({ screen: true });
    const screen = ctx.screen!;
    (screen as unknown as { poke: unknown }).poke = () => {
      throw new Error('poke called');
    };
    loader.recall(ctx.state, fileBytes('W', 640), 2816, screen);
    expect(Array.from(screen.ram.subarray(2816, 2816 + 640))).toEqual(Array.from(fileBytes('W', 640)));
  });

  it('recalls a made-up saved game: its state block whole, its tables into main memory', () => {
    const { ctx } = testContext({ screen: true });
    const screen = ctx.screen!;
    const saved = fileBytes('SAVED.GAME', 0x3000);
    saved[0] = 0;
    saved[0x2fff] = 255;
    const tables = fileBytes('WL.INIT', 640);
    loader.recall(ctx.state, saved, 0xd000, screen);
    loader.recall(ctx.state, tables, 2816, screen);
    expect(ctx.state.bytes).toEqual(saved);
    expect(screen.state.bytes).toEqual(saved);
    const ram = new Uint8Array(0xc000);
    ram.set(tables, 2816);
    // The test context's screen starts with zeros in main memory.
    expect(screen.ram).toEqual(ram);

    const headless = testContext({});
    loader.recall(headless.ctx.state, saved, 0xd000);
    loader.recall(headless.ctx.state, tables, 2816);
    expect(headless.ctx.state.bytes).toEqual(saved);
  });
});

describe('enterModule', () => {
  for (let next = 1; next <= 26; next++) {
    for (const withScreen of [true, false]) {
      it(`module ${next}, ${withScreen ? 'with' : 'without'} a screen: the screen work, the files and every byte`, () => {
        const { state, screen, ref, calls, log, result } = runEnter(next, withScreen);
        const exp = expectedLoads(next, 7, 5);
        const loads = exp.loads.filter((l) => withScreen || !l.screenOnly);
        expect(log).toEqual(loads.map((l) => l.name));
        if (ref.screen) {
          ref.screen.home();
          ref.screen.call(3528);
        }
        for (const l of loads) put(ref, l.name, l.addr);
        if (ref.screen && exp.poke880) ref.screen.poke(880, 0);
        expect(result).toBe(exp.result);
        expect(state.bytes).toEqual(ref.state.bytes);
        if (screen) {
          expect(screen.ram).toEqual(ref.screen!.ram);
          expect(calls).toEqual(exp.poke880 ? ['home()', 'call(3528)', 'poke(880,0)'] : ['home()', 'call(3528)']);
        }
      });
    }
  }

  it('does the screen work before the first file is asked for', () => {
    const { state, screen } = setup(true);
    const calls = record(screen!);
    const seen: string[][] = [];
    loader.enterModule(state, source([], () => seen.push([...calls])), 9, screen);
    expect(seen[0]).toEqual(['home()', 'call(3528)']);
  });

  it('asks for each file just before it is copied', () => {
    const { state, screen } = setup(true);
    const at: Record<string, number> = {};
    loader.enterModule(state, source([], (name) => {
      at[name] = name === 'TAC.INIT' ? screen!.ram[2816]! : name === 'MAP5' ? state.peek(58501) : -1;
    }), 9, screen);
    // When TAC.INIT is asked for, COMBAT.SHP is in and TAC.INIT not yet; likewise MAP5.
    expect(at['TAC.INIT']).not.toBe(fileBytes('TAC.INIT', 640)[0]);
    expect(at['MAP5']).not.toBe(fileBytes('MAP5', 200)[0]);
    expect(screen!.ram[38656]).toBe(fileBytes('COMBAT.SHP', 4096)[0]);
  });

  it('reads UN+1 for the battle map just before the name is made', () => {
    const { state, screen } = setup(true, 7, 5);
    const log: string[] = [];
    loader.enterModule(state, source(log, (name) => {
      if (name === 'TAC.INIT') state.bytes[UN + 1 - 0xd000] = 12;
    }), 9, screen);
    expect(log).toEqual(['C.TER', 'COMBAT.SHP', 'TAC.INIT', 'MAP12']);
  });

  it('reads UN for the picture just before the name is made', () => {
    const { state, screen } = setup(true, 7, 5);
    const log: string[] = [];
    loader.enterModule(state, source(log, (name) => {
      if (name === 'Q2.DAT') state.bytes[UN - 0xd000] = 10;
    }), 16, screen);
    expect(log).toEqual(['AP', 'Q1.DAT', 'Q2.DAT', 'P10', 'NAT.DAT']);
  });

  it('names the battle map MAP0 to MAP17 in decimal, and throws for one the disks lack', () => {
    for (const n of [0, 9, 17]) {
      expect(runEnter(9, false, 7, n).log).toEqual(['C.TER', `MAP${n}`]);
    }
    const { state, screen } = setup(true, 7, 18);
    const log: string[] = [];
    expect(() => loader.enterModule(state, source(log), 9, screen)).toThrow('no MAP18');
    expect(log).toEqual(['C.TER', 'COMBAT.SHP', 'TAC.INIT', 'MAP18']);
    // The copies before it are in place.
    expect(state.peek(56265)).toBe(fileBytes('C.TER', 128)[0]);
    expect(screen!.ram[2816]).toBe(fileBytes('TAC.INIT', 640)[0]);
  });

  it('names P0 to P12, with P4 and P10 shorter, and for UN above 12 throws before NAT.DAT', () => {
    for (const n of [0, 4, 10, 12]) {
      const r = runEnter(16, true, n, 5);
      expect(r.log).toEqual(['AP', 'Q1.DAT', 'Q2.DAT', `P${n}`, 'NAT.DAT']);
      // The byte after a 768-byte picture is left as it was.
      const len = LENGTHS[`P${n}`]!;
      expect(r.screen!.ram[18000 + len]).toBe(r.ref.screen!.ram[18000 + len]);
    }
    const { state, screen } = setup(true, 13, 5);
    const natBefore = state.peek(58501);
    const log: string[] = [];
    expect(() => loader.enterModule(state, source(log), 16, screen)).toThrow('no P13');
    expect(log).toEqual(['AP', 'Q1.DAT', 'Q2.DAT', 'P13']);
    expect(screen!.ram[32600]).toBe(fileBytes('Q2.DAT', 5728)[0]);
    expect(state.peek(58501)).toBe(natBefore);
    // Headless, the pictures are never asked for, so nothing throws.
    expect(runEnter(16, false, 13, 5).log).toEqual(['NAT.DAT']);
  });

  it('lets a missing file throw from the source, with the copies before it in place', () => {
    const { state, screen } = setup(true);
    const files: FileSource = (name) => {
      if (name === 'MENU.DAT') throw new Error('MENU.DAT missing');
      return fileBytes(name, LENGTHS[name]!);
    };
    expect(() => loader.enterModule(state, files, 4, screen)).toThrow('MENU.DAT missing');
    expect(state.peek(58501)).toBe(fileBytes('NAT.DAT', 225)[0]);
  });

  it('loads its files by its own rule, not through the exported recall', () => {
    const saved = loader.recall;
    (loader as { recall: unknown }).recall = () => {
      throw new Error('exported recall used');
    };
    try {
      const r = runEnter(4, true);
      expect(r.state.peek(58726)).toBe(fileBytes('MENU.DAT', 295)[0]);
    } finally {
      (loader as { recall: unknown }).recall = saved;
    }
  });
});

describe('leaveBattleDisplay', () => {
  for (const withScreen of [true, false]) {
    it(`${withScreen ? 'with' : 'without'} a screen: N.TER, then WL.INIT and N with a screen; no screen calls; 'game'`, () => {
      const { state, screen } = setup(withScreen);
      const ref = referenceOf(state, screen);
      const calls = screen ? record(screen) : [];
      const log: string[] = [];
      expect(loader.leaveBattleDisplay(state, source(log), screen)).toBe('game');
      const loads: Load[] = [
        { name: 'N.TER', addr: 56265 },
        { name: 'WL.INIT', addr: 2816, screenOnly: true },
        { name: 'N', addr: 38656, screenOnly: true },
      ].filter((l) => withScreen || !l.screenOnly);
      expect(log).toEqual(loads.map((l) => l.name));
      for (const l of loads) put(ref, l.name, l.addr);
      expect(state.bytes).toEqual(ref.state.bytes);
      if (screen) {
        expect(screen.ram).toEqual(ref.screen!.ram);
        expect(calls).toEqual([]);
      }
    });
  }
});

describe('enterMapView', () => {
  for (const mode of [0, 1, 2]) {
    it(`with 880 = ${mode}: the ${mode ? 'full map\'s tiles O' : 'window\'s tiles N'} at $9700, only a peek of 880`, () => {
      const { screen } = setup(true);
      screen!.ram[880] = mode;
      const ref = referenceOf(screen!.state, screen);
      const stateBefore = Uint8Array.from(screen!.state.bytes);
      const calls = record(screen!);
      const log: string[] = [];
      expect(loader.enterMapView(screen!, source(log))).toBeUndefined();
      const name = mode ? 'O' : 'N';
      expect(log).toEqual([name]);
      put(ref, name, 38656);
      expect(screen!.ram).toEqual(ref.screen!.ram);
      expect(screen!.state.bytes).toEqual(stateBefore);
      expect(calls).toEqual(['peek(880)']);
    });
  }

  it('O leaves the last 2,048 bytes of N in place: the entry and the return', () => {
    const { screen } = setup(true);
    screen!.ram[880] = 0;
    loader.enterMapView(screen!, source([]));
    const n = fileBytes('N', 4096);
    expect(Array.from(screen!.ram.subarray(38656, 38656 + 4096))).toEqual(Array.from(n));
    screen!.ram[880] = 1;
    loader.enterMapView(screen!, source([]));
    const expected = Uint8Array.from(n);
    expected.set(fileBytes('O', 2048), 0);
    expect(Array.from(screen!.ram.subarray(38656, 38656 + 4096))).toEqual(Array.from(expected));
    screen!.ram[880] = 0;
    loader.enterMapView(screen!, source([]));
    expect(Array.from(screen!.ram.subarray(38656, 38656 + 4096))).toEqual(Array.from(n));
  });
});
