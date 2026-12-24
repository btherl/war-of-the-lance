// The game state: the original 12 KB block at $D000–$FFFF (see docs/state-layout.md).
//
// The engine keeps the state in exactly the original layout. Rules code uses the typed
// accessors (units.ts, map.ts, nations.ts); code translated mechanically from the original
// (the computer AI) can use peek/poke on the original addresses. Saved games are this
// block plus the random generator's seed.

export const STATE_BASE = 0xd000;
export const STATE_SIZE = 0x3000;

/** Base pointers, with the original BASIC names (modules U and W). */
export const MG = 0xd000; // unit arrays
export const UN = MG + 2890; // $DB4A: settings and the combat parameter block
export const TU = UN + 33; // $DB6B: turn data
export const UD = 0xe7b8; // unit positions, 4 bytes per global slot
export const SL = MG + 255 * 10; // $D9F6: side slot lists (SH in module W)
export const MAP = 0xedf8; // 70 × 48 map tiles
export const WL2_WORDS = 0xde53; // WL2.DAT word list
export const NA = 58501; // $E485: NAT.DAT, also a shared scratch area for modules
export const RX = 64280; // $FB18: the computer Highlord's strategy lists
export const COUNTRY_DATA = 57915; // $E23B: country map, run-length encoded by column
export const COUNTRY_INDEX = 58415; // $E42F: start offset of each column's run data

/** Unit array k (0–9), 255 bytes each. */
export const unitArray = (k: number) => MG + 255 * k;

export class StateBlock {
  readonly bytes: Uint8Array;

  constructor(bytes?: Uint8Array) {
    this.bytes = bytes ? Uint8Array.from(bytes) : new Uint8Array(STATE_SIZE);
    if (this.bytes.length !== STATE_SIZE) throw new Error(`state must be ${STATE_SIZE} bytes`);
  }

  /** USR(addr): reads one byte of state. */
  peek(addr: number): number {
    const i = addr - STATE_BASE;
    if (i < 0 || i >= STATE_SIZE) throw new RangeError(`peek $${addr.toString(16)} outside the state block`);
    return this.bytes[i]!;
  }

  /**
   * Main memory outside the block, for the few reads the original makes there by
   * mistake (DRAW.F's map address is 16 bits, so a junk square reads main memory).
   * Unset, such reads give 0, which is what the original's runs checked so far saw (the
   * engine leaves it unset; reading the original's memory at another moment gave worse
   * results than 0).
   */
  stray?: (addr: number) => number;

  /** A read of the 64 KB address space as the 6502 sees it (the address wraps). */
  memory(addr: number): number {
    const a = addr & 0xffff;
    return a >= STATE_BASE ? this.bytes[a - STATE_BASE]! : this.stray?.(a) ?? 0;
  }

  /** POKE addr, value. Applesoft POKE accepts 0–255 only. */
  poke(addr: number, value: number): void {
    const i = addr - STATE_BASE;
    if (i < 0 || i >= STATE_SIZE) throw new RangeError(`poke $${addr.toString(16)} outside the state block`);
    if (!Number.isInteger(value) || value < 0 || value > 255) {
      // Applesoft would stop with ?ILLEGAL QUANTITY ERROR.
      throw new RangeError(`poke $${addr.toString(16)} with ${value}`);
    }
    this.bytes[i] = value;
  }

  /** Copies a file into the block at its load address (like & RECALL). */
  load(data: Uint8Array, addr: number): void {
    this.bytes.set(data, addr - STATE_BASE);
  }

  clone(): StateBlock {
    return new StateBlock(this.bytes);
  }
}
