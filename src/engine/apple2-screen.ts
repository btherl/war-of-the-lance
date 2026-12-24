// The Apple II's screen as the original uses it, for the screen, the UI and the tests alike:
// the hi-res address of each text row, and how long the original's counting loops take.

import type { DelayKind } from './api';

/** $1E31/$1E49: the hi-res address of each text row's top line. */
export const rowBase = (row: number) => 0x2000 + (row & 7) * 0x80 + (row >> 3) * 0x28;

/**
 * The 6502 cycles of one pass of a counting loop, measured on the original (cycle-counting
 * 6502): one compiled iteration 504–858 (its float arithmetic varies), one interpreted
 * iteration 1560–2145 (it depends on the program); AP's DEY/BNE loop 806 cycles per 160 passes.
 */
export const CYCLES_PER_PASS: Record<DelayKind, number> = { compiled: 677, applesoft: 1900, machine: 806 / 160 };
