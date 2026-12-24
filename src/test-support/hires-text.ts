// Reads text back off a hi-res screen: each 8×8 cell matched against the game's font (at
// $FD00 in the state block), normal or inverse. For looking at screens in tests and logs.

import type { StateBlock } from '../engine/state/block';
import { rowBase } from '../engine/apple2-screen';

/**
 * The screen's 24 rows as text: inverse characters in lower case, blank cells as spaces,
 * cells that are no character as '·'. `hires` is $2000–$3FFF.
 */
export function hiresText(hires: Uint8Array, state: StateBlock): string[] {
  const glyphs = new Map<string, string>();
  for (let c = 0x20; c < 0x80; c++) {
    const g = Array.from({ length: 8 }, (_, i) => state.peek(0xfd00 + (c - 0x20) * 8 + i) & 0x7f);
    const ch = String.fromCharCode(c);
    if (!glyphs.has(g.join())) glyphs.set(g.join(), ch);
    const inv = g.map((b) => b ^ 0x7f).join();
    if (!glyphs.has(inv)) glyphs.set(inv, c === 0x20 ? '█' : ch.toLowerCase());
  }
  const rows: string[] = [];
  for (let row = 0; row < 24; row++) {
    let line = '';
    for (let col = 0; col < 40; col++) {
      const g = Array.from({ length: 8 }, (_, i) => hires[rowBase(row) - 0x2000 + col + i * 0x400]! & 0x7f);
      line += glyphs.get(g.join()) ?? '·';
    }
    rows.push(line.trimEnd());
  }
  return rows;
}
