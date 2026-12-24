// The loaders V1–V6, written from docs/rules/loader.md: the work done between modules. A load is a
// file asked for by its plain name just before it is copied, and copied by recall's rule (the
// state block from $D000, main memory below $C000 with a screen, everything else dropped).
// Steps marked as needing a screen are skipped whole without one, their files not asked for. Nothing here draws RND, waits, or touches $09.

import type { FileSource, InitTable, LoaderApi, ScreenApi } from '../../engine/api';
import type { StateBlock } from '../../engine/state/block';
import { NA, UN } from '../../engine/state/block';

const STATE_START = 0xd000;
const STATE_END = 0xffff;
const MAIN_END = 0xc000;

// Load addresses.
const TERRAIN = 56265; // $DBC9, TU+94: the terrain table
const TILES = 38656; // $9700: the map's tiles, or the battle's shapes
const TABLE_FILE = 2816; // $0B00: DRAW.F's table file
const NAT_HIGH = 58671; // $E52F: NAT.DAT for A and S
const NAT_H = 36352; // $8E00: NAT.DAT for H, in main memory
const MENU = 58726; // $E566: MENU.DAT for D
const AP_AT = 17000;
const Q1_AT = 25600;
const Q2_AT = 32600;
const PICTURE_AT = 18000;
const MAP_MODE = 880; // $0370: the map display's mode

// The module numbers the loaders tell apart.
const A = 1;
const B = 2;
const C = 3;
const D = 4;
const H = 8;
const I = 9;
const J = 10;
const P = 16;
const S = 19;

/** & RECALL's rule: each byte to its address in turn. */
function copy(state: StateBlock, data: Uint8Array, addr: number, screen?: ScreenApi): void {
  for (let i = 0; i < data.length; i++) {
    const a = addr + i;
    if (a >= STATE_START && a <= STATE_END) state.bytes[a - STATE_START] = data[i]!;
    else if (screen && a < MAIN_END) screen.ram[a] = data[i]!;
  }
}

/** A file asked for, then copied at `addr`. */
function load(state: StateBlock, files: FileSource, name: string, addr: number, screen?: ScreenApi): void {
  copy(state, files(name), addr, screen);
}

function enterModule(state: StateBlock, files: FileSource, next: number, screen?: ScreenApi): InitTable | undefined {
  if (screen) {
    screen.home();
    screen.call(3528);
  }

  if (next === I) {
    load(state, files, 'C.TER', TERRAIN, screen);
    if (screen) load(state, files, 'COMBAT.SHP', TILES, screen);
    if (screen) load(state, files, 'TAC.INIT', TABLE_FILE, screen);
    load(state, files, `MAP${state.peek(UN + 1)}`, NA, screen);
    return 'tactical';
  }

  if (next === B || next === C || next === D || next === H || next === J) {
    if (next === D || next === J) load(state, files, 'NAT.DAT', NA, screen);
    if (next === H) load(state, files, 'NAT.DAT', NAT_H, screen);
    if (next === D) load(state, files, 'MENU.DAT', MENU, screen);
    if ((next === C || next === J) && screen) {
      load(state, files, 'N', TILES, screen);
      screen.poke(MAP_MODE, 0);
    }
    return undefined;
  }

  if (next === P) {
    if (screen) {
      load(state, files, 'AP', AP_AT, screen);
      load(state, files, 'Q1.DAT', Q1_AT, screen);
      load(state, files, 'Q2.DAT', Q2_AT, screen);
      load(state, files, `P${state.peek(UN)}`, PICTURE_AT, screen);
    }
    load(state, files, 'NAT.DAT', NA, screen);
    return undefined;
  }

  if (next === A || next === S) {
    load(state, files, 'NAT.DAT', NAT_HIGH, screen);
    if (screen) load(state, files, 'N', TILES, screen);
    return undefined;
  }

  return undefined;
}

function leaveBattleDisplay(state: StateBlock, files: FileSource, screen?: ScreenApi): InitTable {
  load(state, files, 'N.TER', TERRAIN, screen);
  if (screen) {
    load(state, files, 'WL.INIT', TABLE_FILE, screen);
    load(state, files, 'N', TILES, screen);
  }
  return 'game';
}

function enterMapView(screen: ScreenApi, files: FileSource): void {
  const mode = screen.peek(MAP_MODE);
  load(screen.state, files, mode !== 0 ? 'O' : 'N', TILES, screen);
}

export const loader: LoaderApi = {
  recall: copy,
  enterModule,
  leaveBattleDisplay,
  enterMapView,
};
