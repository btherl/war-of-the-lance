// Helpers for the combat fuzz test (random changes to a battle in the original game).

import { MAP, RX, STATE_BASE, type StateBlock, TU, UN, UD, unitArray } from '../engine/state/block';
import { SLOTS } from '../engine/state/units';
import { originalFile } from './lockstep';
import type { OriginalGame } from './original-game';
import { loadMapTables } from '../engine/foundations';
import type { MapTablesApi as MapTables } from '../engine/api';

export function prng(seed: number) {
  let s = seed;
  return (n: number) => {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    return (s >>> 8) % n;
  };
}

/** The square the first attacking Highlord unit targets. */
export function battleSquare(game: OriginalGame): [number, number] {
  const st = game.state();
  for (let u = 0; u < 255; u++) {
    if (st.peek(unitArray(6) + u) % 3 !== 0) continue;
    const ty = st.peek(unitArray(9) + u);
    if (ty !== 63 && st.peek(unitArray(7) + u) !== 255) return [st.peek(unitArray(8) + u), ty];
  }
  throw new Error('no attack found');
}

/** Random changes to the battle, written into the original (the engine copies its state). */
export function mutateBattle(game: OriginalGame, r: (n: number) => number): string {
  const st = game.state();
  const poke = (a: number, v: number) => game.pokeState(a, v);
  const [tx, ty] = battleSquare(game);
  const notes: string[] = [`battle at (${tx},${ty})`];
  // Units within 2 squares of the battle.
  for (const side of [0, 1] as const) {
    for (let slot = 0; slot < SLOTS[side]; slot++) {
      const p = UD + (slot + side * 180) * 4;
      const x = st.peek(p), y = st.peek(p + 1);
      if (x === 255 || Math.max(Math.abs(x - tx), Math.abs(y - ty)) > 2) continue;
      const u = st.peek(0xd9f6 + slot + side * 180);
      if (u === 255) continue;
      const a = (k: number) => unitArray(k) + u;
      let type = Math.floor(st.peek(a(6)) / 3);
      if (r(4) === 0) {
        type = [0, 0, 1, 1, 2, 3, 4, 5, 5, 6, 7, 8, 9][r(13)]!;
        poke(a(6), type * 3 + side);
      }
      const troops = type === 5 || type === 2 ? 1 + r(12) : type === 7 || type === 9 ? 1 : 5 + r(300);
      const quality = 1 + r(7), item = r(3) === 0 ? r(15) : 0;
      poke(a(0), troops & 0xff);
      poke(a(1), Math.floor(troops / 256) * 128 + quality * 15 + item);
      const u2 = st.peek(a(2));
      poke(a(2), (u2 & 0x40) + r(13) + (r(5) === 0 ? 128 : 0));
      poke(a(4), r(4) * 32 + (r(3) === 0 ? r(21) : st.peek(a(4)) % 32));
      poke(a(5), r(21) * 10 + (st.peek(a(5)) % 10));
      notes.push(`${side ? 'W' : 'H'}${u}: type ${type} troops ${troops} q${quality} item ${item}`);
    }
  }
  // Terrain around the battle (keeping the occupied flags).
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (r(3) !== 0) continue;
      const m = MAP + (ty + dy) * 70 + tx + dx;
      poke(m, (st.peek(m) & 0x80) | r(40));
    }
  }
  poke(UN + 22, 1 + r(5)); // level of play
  poke(UN + 28, r(3) === 0 ? r(13) : 0); // event
  poke(TU, 1 + r(30)); // turn (winter every 5th)
  poke(UN + 20, r(3) === 0 ? 0 : 1); // Highlord computer?
  poke(UN + 21, r(3) === 0 ? 1 : 0); // Whitestone computer?
  poke(RX + 51, r(4)); // the computer's strategy
  return notes.join('; ');
}


/**
 * Edits the original's state with engine helpers: `fn` changes a copy (with DRAW.F's
 * tables as the original has them), and every byte it changed is written into the original.
 */
export function editState(game: OriginalGame, fn: (s: StateBlock, t: MapTables) => void): void {
  const before = game.state();
  const s = before.clone();
  fn(s, loadMapTables(game.ram().slice(0x0b00, 0x0d80), originalFile('DRAW.F')));
  for (let i = 0; i < s.bytes.length; i++) if (s.bytes[i] !== before.bytes[i]) game.pokeState(STATE_BASE + i, s.bytes[i]!);
}
