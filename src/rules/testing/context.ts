// The shared test context, written from docs/rules/reading.md ("The shared test context"): a
// module context for one start of a module, without the driver, and a runner that gives the
// module its keys and collects its waits.

import type { FileSource, KeyWait, MapTablesApi, ModuleContext, ModuleStart, ScreenApi } from '../../engine/api';
import { ApplesoftRnd, seedOnOriginalCycle } from '../../engine/applesoft/rnd';
import type { FixSettings } from '../../engine/fixes';
import type { SaveDisk } from '../../engine/save/save-disk';
import { StateBlock } from '../../engine/state/block';
import { mapRoutines } from '../map/routines';
import { createMapDisplay } from '../screen/map-display';
import { createScreen } from '../screen/screen';
import { boot } from '../start/boot';

export interface TestContextOptions {
  state?: StateBlock;
  seed?: number;
  screen?: boolean;
  files?: FileSource;
  fixes?: FixSettings;
  originalBugs?: boolean;
  strayRead?: (addr: number) => number;
  usrRead?: (addr: number) => number;
  saveDisk?: SaveDisk;
  whitestoneOffered?: boolean;
  playOnOffered?: boolean;
}

/** A new screen on `state`, with a copy of `ram` as its main memory (zeros without it). */
function newScreen(state: StateBlock, ram?: Uint8Array): ScreenApi {
  return createScreen(state, ram, createMapDisplay);
}

/** Tables of zeros, for a context without files. */
function zeroTables(): MapTablesApi {
  return {
    tileHeight: new Uint8Array(128),
    tileElevation: new Uint8Array(128),
    tileCost: new Uint8Array(128),
    positionBase: 0,
    mapBase: 0,
    slotCounts: [0, 0],
    maxX: 0,
    maxY: 0,
    twoWay: false,
    stepMajor: new Uint8Array(129),
    stepMinor: new Uint8Array(129),
    arcMasks: new Uint8Array(8),
  };
}

/** The options given to the context as fields of the same names, each only when given. */
const PASSED = ['files', 'fixes', 'originalBugs', 'strayRead', 'usrRead', 'saveDisk', 'whitestoneOffered', 'playOnOffered'] as const;

/** A module context for one start, and the number of draws of its RND so far. */
export function testContext(opts: TestContextOptions = {}): { ctx: ModuleContext; draws(): number } {
  const booted = opts.files ? boot(opts.files, newScreen) : undefined;
  const state = opts.state ?? booted?.state ?? new StateBlock();

  // The boot's own screen when its state block is used; otherwise a new one on the state,
  // with a copy of the boot's main memory if there was a boot.
  let screen: ScreenApi | undefined;
  if (opts.screen) screen = booted && !opts.state ? booted.screen : newScreen(state, booted?.screen.ram);

  const tables = opts.files ? mapRoutines.loadMapTables(opts.files('scenario/WL.INIT'), opts.files('DRAW.F')) : zeroTables();

  const rnd = new ApplesoftRnd(seedOnOriginalCycle(opts.seed ?? 1));
  let count = 0;
  const ctx: ModuleContext = {
    state,
    tables,
    rnd: () => {
      count++;
      return rnd.next();
    },
  };
  if (screen) ctx.screen = screen;
  const fields = ctx as unknown as Record<string, unknown>;
  for (const k of PASSED) {
    if (opts[k] !== undefined) fields[k] = opts[k];
  }
  return { ctx, draws: () => count };
}

/** Runs a module start with `keys`: every wait it yielded, its return, and the keys not given. */
export function runModule(
  start: ModuleStart,
  ctx: ModuleContext,
  keys: readonly number[],
  entry: { fromMap?: boolean; afterNews?: boolean } = {},
): { waits: KeyWait[]; next: number | undefined; keysLeft: number } {
  const gen = start(ctx, { fromMap: entry.fromMap ?? false, afterNews: entry.afterNews ?? false });
  const waits: KeyWait[] = [];
  let i = 0;
  // The first resumption's value is not a key, and the module never reads it.
  let r = gen.next(0);
  while (!r.done) {
    waits.push(r.value);
    if (i >= keys.length) return { waits, next: undefined, keysLeft: 0 };
    r = gen.next(keys[i++]!);
  }
  return { waits, next: r.value, keysLeft: keys.length - i };
}
