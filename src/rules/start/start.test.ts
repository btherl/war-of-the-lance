// The start, checked against docs/rules/start.md: every byte boot leaves in the state block and
// main memory, the files it asks for and the order, its use of the screen; for the scenario and
// the campaign, where each file goes and what stays; the strategy on each side of each threshold,
// with its lists and its one draw; each option's byte; newGame's order; and where each throws.

import { describe, expect, it } from 'vitest';
import type { MapDisplayApi, NewGameOptions, ScreenApi } from '../../engine/api';
import { fac } from '../../engine/applesoft/fac';
import { StateBlock } from '../../engine/state/block';
import type { OriginalDisks, RdosDisk } from '../../original/rdos';
import { loadOriginalDisks } from '../../test-support/originals';
import { NEW_FOUNDATIONS } from '../index';
import { createScreen } from '../screen/screen';
import { boot } from './boot';
import { applyOptions, chooseStrategy, loadGameData, newGame, start } from './new-game';

const RX = 64280;

/** A file's made-up bytes: different from file to file and from byte to byte, never 0. */
function fileBytes(name: string, length: number): Uint8Array {
  let seed = 0;
  for (const c of name) seed = (seed * 31 + c.charCodeAt(0)) & 0xff;
  return Uint8Array.from({ length }, (_, i) => ((i * 7 + seed + (i >> 8) * 13) % 255) + 1);
}

/** A file source with the given files (name to length), logging each name asked for. */
function source(lengths: Record<string, number>, log: string[]): (name: string) => Uint8Array {
  return (name) => {
    log.push(name);
    if (!(name in lengths)) throw new Error(`no ${name} on the disks`);
    return fileBytes(name, lengths[name]!);
  };
}

const BOOT_FILES = { 'ROPE.CHR': 768, 'BORDER.O': 230, 'DRAW.F': 4735, L: 2304, 'scenario/WL.INIT': 640 };

function noMap(): MapDisplayApi {
  return new Proxy({}, { get: (_t, p) => (p === 'side' ? 0 : () => { throw new Error(`map ${String(p)} called`); }) }) as MapDisplayApi;
}

/** The text address of row r. */
const textRow = (r: number) => 0x400 + 128 * (r % 8) + 40 * Math.floor(r / 8);

describe('boot', () => {
  function run(lengths: Record<string, number> = BOOT_FILES) {
    const log: string[] = [];
    const screenCalls: string[] = [];
    const made: { args: unknown[]; screen?: ScreenApi; logAtCall?: string[]; stateAtCall?: Uint8Array } = { args: [] };
    const makeScreen = (...args: unknown[]) => {
      made.args = args;
      made.logAtCall = [...log];
      made.stateAtCall = Uint8Array.from((args[0] as StateBlock).bytes);
      const s = createScreen(args[0] as StateBlock, args[1] as Uint8Array | undefined, noMap);
      for (const m of ['poke', 'normal', 'home', 'clearWindow', 'text', 'inverse', 'call'] as const) {
        const orig = (s[m] as (...a: number[]) => void).bind(s);
        (s as unknown as Record<string, unknown>)[m] = (...a: number[]) => { screenCalls.push(m); if (m !== 'poke') orig(...a); else throw new Error('poke'); };
      }
      made.screen = s;
      return s;
    };
    const result = boot(source(lengths, log), makeScreen as (s: StateBlock, ram?: Uint8Array) => ScreenApi);
    return { result, log, screenCalls, made };
  }

  it('asks for the five files, by these names, in this order, once each', () => {
    expect(run().log).toEqual(['ROPE.CHR', 'BORDER.O', 'DRAW.F', 'L', 'scenario/WL.INIT']);
  });

  it('leaves the state block as ROPE.CHR at $FD00, BORDER.O at $FC00 and 0 elsewhere', () => {
    const { result } = run();
    const want = new Uint8Array(0x3000);
    want.set(fileBytes('ROPE.CHR', 768), 0xfd00 - 0xd000);
    want.set(fileBytes('BORDER.O', 230), 0xfc00 - 0xd000);
    expect(result.state.bytes).toEqual(want);
  });

  it('makes the screen once, with the state block alone, after the two state files and before the rest', () => {
    const { result, made } = run();
    expect(made.args.length).toBe(1);
    expect(made.args[0]).toBe(result.state);
    expect(result.screen).toBe(made.screen);
    expect(result.screen.state).toBe(result.state);
    expect(made.logAtCall).toEqual(['ROPE.CHR', 'BORDER.O']);
    expect(Array.from(made.stateAtCall!.subarray(0xfd00 - 0xd000, 0xfd00 - 0xd000 + 768))).toEqual(Array.from(fileBytes('ROPE.CHR', 768)));
  });

  it('leaves main memory exactly as the doc lists it', () => {
    const { result } = run();
    const want = new Uint8Array(0xc000);
    want.set(fileBytes('scenario/WL.INIT', 640), 0x0b00);
    want.set(fileBytes('DRAW.F', 4735), 0x0d80);
    want.set(fileBytes('L', 2304), 0xa700);
    const set: Array<[number, number]> = [
      [0x0a, 76], [0x0b, 215], [0x0c, 13], [0x20, 0], [0x21, 40], [0x22, 0], [0x23, 24],
      [0x24, 0], [0x25, 0], [0x28, 0], [0x29, 4], [0x32, 255], [0xf3, 0],
      [0x0337, 1], [0x0355, 5], [0x036b, 0], [0x0370, 0], [0x2328, 0], [0x2346, 0],
      [0x1f2b, 0xf0], [0x1f2c, 0xfd], [0x1fd2, 0x1b], [0x1fd3, 0xfd],
    ];
    for (const [a, v] of set) want[a] = v;
    for (let r = 0; r < 24; r++) want.fill(160, textRow(r), textRow(r) + 40);
    expect(result.screen.ram.length).toBe(0xc000);
    // Byte by byte, so a failure names the address.
    const diffs: string[] = [];
    for (let a = 0; a < 0xc000; a++) if (result.screen.ram[a] !== want[a]) diffs.push(`$${a.toString(16)}: ${result.screen.ram[a]} not ${want[a]}`);
    expect(diffs.slice(0, 20)).toEqual([]);
  });

  it('uses the screen only for normal then home, never its poke, and clears nothing', () => {
    const { result, screenCalls } = run();
    expect(screenCalls).toEqual(['normal', 'home']);
    expect(result.screen.clears).toBe(0);
    expect(result.screen.textMode).toBe(false);
    expect(result.screen.animationSteps).toBe(0);
  });

  it('throws where a file is missing, with what came before in place', () => {
    let screen: ScreenApi | undefined;
    const log: string[] = [];
    const { L: _l, ...lengths } = BOOT_FILES;
    expect(() => boot(source(lengths, log), (s) => (screen = createScreen(s, undefined, noMap)))).toThrow();
    expect(log).toEqual(['ROPE.CHR', 'BORDER.O', 'DRAW.F', 'L']);
    expect(screen!.ram[0x0d80]).toBe(fileBytes('DRAW.F', 1)[0]);
    expect(screen!.ram[0x0a]).toBe(0);
    expect(screen!.ram[0x0b00]).toBe(0);
  });

  it('throws where a file does not fit, writing nothing of it', () => {
    let screen: ScreenApi | undefined;
    expect(() => boot(source({ ...BOOT_FILES, L: 0xc000 - 0xa700 + 1 }, []), (s) => (screen = createScreen(s, undefined, noMap)))).toThrow(RangeError);
    expect(screen!.ram[0xa700]).toBe(0);
    expect(() => boot(source({ ...BOOT_FILES, 'ROPE.CHR': 769 }, []), (s) => createScreen(s, undefined, noMap))).toThrow(RangeError);
  });
});

const SCENARIO_FILES = { 'SCEN.DAT': 12288 };
const CAMPAIGN_FILES = { 'WL.MAP': 3360, 'WL.DAT': 3667, 'WL.UNT': 1600, 'WL2.DAT': 2405 };

/** A state block filled with a pattern, to see what is written and what is not. */
function filled(): StateBlock {
  const s = new StateBlock();
  s.bytes.fill(0xaa);
  return s;
}

describe('loadGameData', () => {
  it('the scenario: SCEN.DAT over the whole state block, and nothing else asked for', () => {
    const s = filled();
    const log: string[] = [];
    loadGameData(s, source(SCENARIO_FILES, log), true);
    expect(log).toEqual(['SCEN.DAT']);
    expect(s.bytes).toEqual(fileBytes('SCEN.DAT', 12288));
  });

  it('the campaign: the four files at their addresses in order, and $FB18 onwards untouched', () => {
    const s = filled();
    const log: string[] = [];
    loadGameData(s, source(CAMPAIGN_FILES, log), false);
    expect(log).toEqual(['WL.MAP', 'WL.DAT', 'WL.UNT', 'WL2.DAT']);
    const want = new Uint8Array(0x3000).fill(0xaa);
    want.set(fileBytes('WL.MAP', 3360), 0xedf8 - 0xd000);
    want.set(fileBytes('WL.DAT', 3667), 0);
    want.set(fileBytes('WL.UNT', 1600), 0xe7b8 - 0xd000);
    want.set(fileBytes('WL2.DAT', 2405), 0xde53 - 0xd000);
    expect(s.bytes).toEqual(want);
    expect(s.bytes[0xfb17 - 0xd000]).toBe(fileBytes('WL.MAP', 3360)[3359]);
    expect(s.bytes[0xfb18 - 0xd000]).toBe(0xaa);
  });

  it('the campaign: a later file goes over an earlier one where they overlap (the order)', () => {
    // WL.DAT made long enough to run into WL2.DAT, which is loaded after it.
    const s = new StateBlock();
    loadGameData(s, source({ ...CAMPAIGN_FILES, 'WL.DAT': 3667 + 10 }, []), false);
    expect(s.bytes[0xde53 - 0xd000]).toBe(fileBytes('WL2.DAT', 1)[0]);
    // WL.DAT made long enough to run into WL.MAP, which is loaded before it.
    const t = new StateBlock();
    loadGameData(t, source({ ...CAMPAIGN_FILES, 'WL.DAT': 0xedf8 - 0xd000 + 4 }, []), false);
    expect(t.bytes[0xedf8 - 0xd000]).toBe(fileBytes('WL.DAT', 0xedf8 - 0xd000 + 1)[0xedf8 - 0xd000]);
  });

  it('throws on a missing file, the files before it in place', () => {
    const s = filled();
    const { 'WL.UNT': _u, ...lengths } = CAMPAIGN_FILES;
    const log: string[] = [];
    expect(() => loadGameData(s, source(lengths, log), false)).toThrow();
    expect(log).toEqual(['WL.MAP', 'WL.DAT', 'WL.UNT']);
    expect(s.bytes[0]).toBe(fileBytes('WL.DAT', 1)[0]);
    expect(s.bytes[0xedf8 - 0xd000]).toBe(fileBytes('WL.MAP', 1)[0]);
    expect(s.bytes[0xde53 - 0xd000 + 300]).toBe(0xaa);
  });

  it('throws where a file runs past $FFFF, writing nothing of it', () => {
    const s = filled();
    expect(() => loadGameData(s, source({ 'SCEN.DAT': 12289 }, []), true)).toThrow(RangeError);
    expect(s.bytes.every((b) => b === 0xaa)).toBe(true);
  });
});

/** The strategies as the doc's table gives them. */
const T8 = [255, 255, 255, 255, 255, 255, 255, 255];
const LISTS = [
  [[7, 6, 0, 11, 8, 17, 22, 9, 10, 20, 21, 15, 24, 5, 16, 18, 4, ...T8], [7, 13, 2, 18, 22, 9, 19, 23, 5, 15, 1, 14, 4, 3, 16, 21, 20, 17, 24, 0, 6, 8, 11, 255, 255]],
  [[7, 0, 6, 8, 11, 17, 22, 9, 10, 20, 21, 15, 24, 5, 16, 18, 4, ...T8], [7, 18, 2, 13, 22, 9, 19, 23, 5, 15, 1, 4, 14, 3, 17, 24, 0, 20, 21, 16, 6, 11, 8, 255, 255]],
  [[7, 6, 8, 22, 9, 0, 11, 17, 10, 15, 20, 21, 24, 16, 5, 4, 18, ...T8], [7, 13, 2, 22, 9, 19, 23, 5, 15, 1, 14, 3, 4, 16, 21, 20, 17, 0, 24, 18, 6, 8, 11, 255, 255]],
  [[22, 9, 6, 7, 8, 11, 0, 17, 10, 15, 20, 21, 24, 16, 5, 4, 18, ...T8], [13, 22, 9, 19, 23, 5, 15, 1, 14, 3, 4, 17, 6, 7, 2, 24, 0, 18, 20, 21, 16, 8, 11, 255, 255]],
];

/** A as U stores it from an RND of r. */
const storedA = (r: number) => fac(r).mul(100).st();

/** The step between 5-byte numbers at r (0 < r < 1). */
function ulp(r: number): number {
  return 2 ** (Math.floor(Math.log2(r)) + 1 - 32);
}

/** The two neighbouring RNDs either side of threshold t: A at most t, then A above it. */
function around(t: number): [number, number] {
  const u = ulp(t / 100);
  let r = Math.round(t / 100 / u) * u;
  while (storedA(r) > t) r -= u;
  while (storedA(r + u) <= t) r += u;
  expect(storedA(r)).toBeLessThanOrEqual(t);
  expect(storedA(r + u)).toBeGreaterThan(t);
  expect(Math.abs(storedA(r) - t)).toBeLessThan(1e-6);
  return [r, r + u];
}

function strategyOf(scenario: boolean, r: number): { b: number; s: StateBlock; draws: number } {
  const s = filled();
  let draws = 0;
  chooseStrategy(s, scenario, () => { draws++; return r; });
  return { b: s.peek(RX + 50), s, draws };
}

describe('chooseStrategy', () => {
  it('the scenario: 1 only above 50', () => {
    const [lo, hi] = around(50);
    expect(strategyOf(true, lo).b).toBe(0);
    expect(strategyOf(true, hi).b).toBe(1);
    expect(strategyOf(true, 0).b).toBe(0);
    expect(strategyOf(true, 1 - 2 ** -32).b).toBe(1);
  });

  it('the campaign: 0 up to 30, 1 up to 60, 2 up to 80, 3 above', () => {
    for (const [t, below] of [[30, 0], [60, 1], [80, 2]] as const) {
      const [lo, hi] = around(t);
      expect(strategyOf(false, lo).b, `just at ${t}`).toBe(below);
      expect(strategyOf(false, hi).b, `just above ${t}`).toBe(below + 1);
    }
    expect(strategyOf(false, 0).b).toBe(0);
    expect(strategyOf(false, 1 - 2 ** -32).b).toBe(3);
  });

  it("the doc's worked examples", () => {
    for (const [r, scen, camp] of [[0.5, 0, 1], [0.25, 0, 0], [0.625, 1, 2], [0.75, 1, 2]] as const) {
      expect(strategyOf(true, r).b, `scenario ${r}`).toBe(scen);
      expect(strategyOf(false, r).b, `campaign ${r}`).toBe(camp);
    }
  });

  it("writes the two flags' 0s, B and strategy B's lists, and nothing else, with one draw", () => {
    const rs = [0.125, 0.375, 0.6875, 0.875];
    for (let b = 0; b < 4; b++) {
      const { s, draws } = strategyOf(false, rs[b]!);
      expect(draws).toBe(1);
      const want = new Uint8Array(0x3000).fill(0xaa);
      want[56469 - 0xd000] = 0;
      want[56499 - 0xd000] = 0;
      want[RX + 50 - 0xd000] = b;
      want.set([...LISTS[b]![0]!, ...LISTS[b]![1]!], RX - 0xd000);
      expect(s.bytes, `strategy ${b}`).toEqual(want);
    }
    expect(LISTS.every(([a, c]) => a!.length === 25 && c!.length === 25)).toBe(true);
  });

  it('throws on an RND that is no 5-byte number, after the two flags and before B', () => {
    const s = filled();
    expect(() => chooseStrategy(s, true, () => Math.PI / 4)).toThrow();
    expect(s.peek(56469)).toBe(0);
    expect(s.peek(56499)).toBe(0);
    expect(s.peek(RX + 50)).toBe(0xaa);
    expect(s.peek(RX)).toBe(0xaa);
  });
});

const OPTIONS: NewGameOptions = {
  highlordComputer: true,
  scenario: true,
  level: 11,
  strengthHighlord: 12,
  strengthWhitestone: 13,
  replacementsHighlord: 14,
  replacementsWhitestone: 15,
  allianceLevel: 16,
};

describe('applyOptions', () => {
  it("sets each option's byte, the computer flag and TU-1, and nothing else", () => {
    const s = filled();
    applyOptions(s, OPTIONS);
    const want = new Uint8Array(0x3000).fill(0xaa);
    for (const [a, v] of [[56160, 11], [56501, 12], [56502, 13], [56163, 14], [56164, 15], [56165, 16], [56158, 1], [56170, 1]]) want[a! - 0xd000] = v!;
    expect(s.bytes).toEqual(want);
  });

  it('the computer flag: 0 for a human Highlord, 1 for any truthy value', () => {
    const s = filled();
    applyOptions(s, { ...OPTIONS, highlordComputer: false });
    expect(s.peek(56158)).toBe(0);
    applyOptions(s, { ...OPTIONS, highlordComputer: 'yes' as unknown as boolean });
    expect(s.peek(56158)).toBe(1);
    applyOptions(s, { ...OPTIONS, highlordComputer: 0 as unknown as boolean });
    expect(s.peek(56158)).toBe(0);
  });

  it('uses the values as given and throws on one that is no byte, those before it set', () => {
    const s = filled();
    applyOptions(s, { ...OPTIONS, level: 0, allianceLevel: 255 });
    expect(s.peek(56160)).toBe(0);
    expect(s.peek(56165)).toBe(255);
    const t = filled();
    expect(() => applyOptions(t, { ...OPTIONS, replacementsHighlord: 2.5 })).toThrow();
    expect([t.peek(56160), t.peek(56501), t.peek(56502), t.peek(56163), t.peek(56158), t.peek(56170)]).toEqual([11, 12, 13, 0xaa, 0xaa, 0xaa]);
  });
});

/** Disks with the given files on the scenario disk and N.TER on the back, logging every read. */
function fakeDisks(scenarioFiles: Record<string, number>, log: string[], withBack = true): OriginalDisks {
  const disk = (tag: string, lengths: Record<string, number>) => ({
    file(name: string) {
      log.push(`${tag}:${name}`);
      if (!(name in lengths)) throw new Error(`file ${name} not found on disk`);
      return fileBytes(name, lengths[name]!);
    },
  }) as unknown as RdosDisk;
  return {
    scenario: disk('scenario', scenarioFiles),
    gameFront: disk('front', {}),
    gameBack: (withBack ? disk('back', { 'N.TER': 128 }) : undefined) as unknown as RdosDisk,
  };
}

describe('newGame', () => {
  const disks = loadOriginalDisks();

  for (const scenario of [true, false]) {
    it(`the ${scenario ? 'scenario' : 'campaign'}: the files, N.TER, the draw and the options, in order, on a fresh block`, () => {
      const log: string[] = [];
      const r = scenario ? 0.75 : 0.625;
      const s = newGame(fakeDisks(scenario ? SCENARIO_FILES : CAMPAIGN_FILES, log), { ...OPTIONS, scenario }, () => { log.push('rnd'); return r; });
      const names = scenario ? ['SCEN.DAT'] : ['WL.MAP', 'WL.DAT', 'WL.UNT', 'WL2.DAT'];
      expect(log).toEqual([...names.map((n) => `scenario:${n}`), 'back:N.TER', 'rnd']);
      const want = new Uint8Array(0x3000);
      if (scenario) want.set(fileBytes('SCEN.DAT', 12288), 0);
      else {
        want.set(fileBytes('WL.MAP', 3360), 0xedf8 - 0xd000);
        want.set(fileBytes('WL.DAT', 3667), 0);
        want.set(fileBytes('WL.UNT', 1600), 0xe7b8 - 0xd000);
        want.set(fileBytes('WL2.DAT', 2405), 0xde53 - 0xd000);
      }
      want.set(fileBytes('N.TER', 128), 56265 - 0xd000);
      const b = scenario ? 1 : 2;
      want[56469 - 0xd000] = 0;
      want[56499 - 0xd000] = 0;
      want[RX + 50 - 0xd000] = b;
      want.set([...LISTS[b]![0]!, ...LISTS[b]![1]!], RX - 0xd000);
      for (const [a, v] of [[56160, 11], [56501, 12], [56502, 13], [56163, 14], [56164, 15], [56165, 16], [56158, 1], [56170, 1]]) want[a! - 0xd000] = v!;
      expect(s.bytes).toEqual(want);
      if (!scenario) expect(s.bytes.subarray(0xfb4b - 0xd000).every((x) => x === 0)).toBe(true);
    });
  }

  it('throws a TypeError without the back disk, after the starting data and before the draw', () => {
    const log: string[] = [];
    expect(() => newGame(fakeDisks(CAMPAIGN_FILES, log, false), { ...OPTIONS, scenario: false }, () => { log.push('rnd'); return 0.5; })).toThrow(TypeError);
    expect(log).toEqual(['scenario:WL.MAP', 'scenario:WL.DAT', 'scenario:WL.UNT', 'scenario:WL2.DAT']);
  });

  it.skipIf(!disks)('on the original disks: the scenario is SCEN.DAT but for the bytes the start sets', () => {
    const s = newGame(disks!, { ...OPTIONS, scenario: true }, () => 0.25);
    const scen = disks!.scenario.file('SCEN.DAT');
    const set = new Set([56469, 56499, ...Array.from({ length: 51 }, (_, i) => RX + i), 56160, 56501, 56502, 56163, 56164, 56165, 56158, 56170]);
    for (let a = 0xd000; a <= 0xffff; a++) if (!set.has(a)) expect(s.peek(a), `$${a.toString(16)}`).toBe(scen[a - 0xd000]);
    expect(Array.from(s.bytes.subarray(56265 - 0xd000, 56265 - 0xd000 + 128))).toEqual(Array.from(disks!.gameBack.file('N.TER')));
  });
});

describe('the registration', () => {
  it('is NEW_FOUNDATIONS.start, with the five functions', () => {
    expect(NEW_FOUNDATIONS.start).toBe(start);
    expect(start).toEqual({ boot, loadGameData, chooseStrategy, applyOptions, newGame });
  });
});
