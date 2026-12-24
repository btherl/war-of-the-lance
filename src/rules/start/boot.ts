// The boot, written from docs/rules/start.md ("boot"): the state block and main memory as the
// scenario disk's HELLO and the loaders V1 and V2 leave them before the title screen. Files go in whole
// (StateBlock.load, or a typed array's set into the screen's ram); the bytes go straight into ram, never through the screen's poke.

import type { FileSource, ScreenApi } from '../../engine/api';
import { StateBlock } from '../../engine/state/block';

/** Main memory bytes set after the files, in HELLO line 5's order, then Z's two. */
const BOOT_BYTES: ReadonlyArray<readonly [number, number]> = [
  [875, 0], // $036B: the search's stop-at-first flag
  [823, 1], // $0337: the search's line-of-sight budget
  [853, 5], // $0355: the search origin's height
  [10, 76], // $0A: the USR vector, JMP ...
  [880, 0], // $0370: the map display mode
  [11, 215], // $0B: ... $0DD7, low byte
  [12, 13], // $0C: ... high byte
  [9000, 0], // $2328: U's speed-up flag
  [9030, 0], // $2346: U's joystick flag
];

/** CALL 3525's hooks into DRAW.F's own code: COUT1 ($FDF0) and KEYIN ($FD1B). */
const HOOK_BYTES: ReadonlyArray<readonly [number, number]> = [
  [0x1f2b, 0xf0],
  [0x1f2c, 0xfd],
  [0x1fd2, 0x1b],
  [0x1fd3, 0xfd],
];

/** The text window: the whole screen. */
const WINDOW_BYTES: ReadonlyArray<readonly [number, number]> = [
  [0x20, 0],
  [0x21, 40],
  [0x22, 0],
  [0x23, 24],
];

function setAll(ram: Uint8Array, bytes: ReadonlyArray<readonly [number, number]>): void {
  for (const [a, v] of bytes) ram[a] = v;
}

export function boot(files: FileSource, makeScreen: (state: StateBlock, ram?: Uint8Array) => ScreenApi): { state: StateBlock; screen: ScreenApi } {
  const state = new StateBlock();
  state.load(files('ROPE.CHR'), 0xfd00);
  state.load(files('BORDER.O'), 0xfc00);
  const screen = makeScreen(state);
  const ram = screen.ram;
  ram.set(files('DRAW.F'), 0x0d80);
  ram.set(files('L'), 0xa700);
  ram.set(files('scenario/WL.INIT'), 0x0b00);
  setAll(ram, BOOT_BYTES);
  setAll(ram, HOOK_BYTES);
  setAll(ram, WINDOW_BYTES);
  screen.normal();
  screen.home();
  return { state, screen };
}
