// Randomised naval situations for differential tests of module J: fleets planted around
// the Highlord fleets of turn 8 (adjacent, on patrol, split up, in the Maelstrom), with
// random strengths, cargo and human/computer sides.

import { editState } from './combat-fuzz';
import type { atNaval } from './chains';
import { SL, TU, UD, UN, unitArray } from '../engine/state/block';
import type { Side } from '../engine/state/units';
import { tileCode } from '../engine/rules/context';
import { placeUnit, removeUnit } from '../engine/foundations';

/** Random fleet positions and strengths around the turn 8 fleets (Highlord 49–52, Whitestone 103–106). */
export function mutateNaval(game: ReturnType<typeof atNaval>, r: (n: number) => number): string {
  const notes: string[] = [];
  editState(game, (s, t) => {
    const terrain = (x: number, y: number) => s.peek(TU + 94 + tileCode(s, x, y));
    const sea = (x: number, y: number) => x >= 0 && x <= 69 && y >= 0 && y <= 47 && tileCode(s, x, y) < 21 && terrain(x, y) !== 12;
    const U = (k: number, u: number) => unitArray(k) + u;
    const slotOf = (u: number) => s.peek(U(7, u));
    const pos = (side: number, slot: number) => [s.peek(UD + (slot + side * 180) * 4), s.peek(UD + (slot + side * 180) * 4 + 1)] as const;
    const move = (side: number, u: number, x: number, y: number) => {
      const slot = slotOf(u);
      removeUnit(s, t, side as Side, slot);
      placeUnit(s, t, side as Side, slot, x, y);
    };
    const near = (x: number, y: number, dmin: number, dmax: number): [number, number] | undefined => {
      const list: [number, number][] = [];
      for (let yy = y - dmax; yy <= y + dmax; yy++) {
        for (let xx = x - dmax; xx <= x + dmax; xx++) {
          const d = Math.max(Math.abs(xx - x), Math.abs(yy - y));
          if (d >= dmin && d <= dmax && sea(xx, yy)) list.push([xx, yy]);
        }
      }
      return list.length ? list[r(list.length)] : undefined;
    };
    const hl = [49, 50, 51, 52], ws = [103, 104, 105, 106];
    for (const u of [...hl, ...ws]) {
      const ships = 1 + r(30), quality = 1 + r(6);
      s.poke(U(0, u), ships);
      s.poke(U(1, u), quality * 15 + (s.peek(U(1, u)) % 15));
      s.poke(U(5, u), r(20) * 10 + (s.peek(U(5, u)) % 10));
      s.poke(U(2, u), r(2) * 64 + r(40));
    }
    const [hx, hy] = pos(0, slotOf(49));
    const kind = r(5);
    if (kind === 0 || kind === 1) {
      // Whitestone's fleets next to the Highlord's (all, or some of them).
      const sq = near(hx, hy, 1, 1);
      if (sq) for (const u of ws) if (kind === 0 || r(2)) move(1, u, sq[0], sq[1]);
      notes.push(`adjacent at ${sq}`);
    } else if (kind === 2) {
      // On patrol within 2–4 squares.
      const sq = near(hx, hy, 2, 4);
      if (sq) for (const u of ws) move(1, u, sq[0], sq[1]);
      for (const u of ws) s.poke(U(3, u), 32 + (s.peek(U(3, u)) % 32) + (s.peek(U(3, u)) & 128));
      notes.push(`patrol at ${sq}`);
    } else if (kind === 3) {
      // The fleets split up around the Highlord's.
      for (const u of ws) { const sq = near(hx, hy, 1, 3); if (sq) move(1, u, sq[0], sq[1]); }
      for (const u of hl) { const sq = near(hx, hy, 0, 1); if (sq && r(2)) move(0, u, sq[0], sq[1]); }
      for (const u of ws) if (r(2)) s.poke(U(3, u), 32 + (s.peek(U(3, u)) % 32));
      notes.push('split');
    } else {
      // The Maelstrom.
      const mael: [number, number][] = [];
      for (let y = 0; y < 48; y++) for (let x = 0; x < 70; x++) if (terrain(x, y) === 12) mael.push([x, y]);
      if (mael.length) {
        const [mx, my] = mael[r(mael.length)]!;
        const by = near(mx, my, 1, 1);
        if (r(2) && by) for (const u of ws) move(1, u, by[0], by[1]);
        else for (const u of ws.slice(0, 1 + r(4))) move(1, u, mx, my);
        if (r(2)) move(0, 49, mx, my);
        notes.push(`maelstrom ${mx},${my}`);
      }
    }
    // Cargo: Highlord ground units aboard fleet 49.
    if (r(2)) {
      let n = 0;
      for (let u = 0; u < 255 && n < 1 + r(4); u++) {
        const u6 = s.peek(U(6, u));
        if (u6 % 3 !== 0 || ![0, 1, 7, 8].includes(Math.floor(u6 / 3))) continue;
        const slot = slotOf(u);
        if (slot === 255 || u === 49) continue;
        const a = UD + slot * 4;
        if (s.peek(a) === 255 || r(3)) continue;
        s.poke(U(9, u), Math.max(0, s.peek(a + 2) - 64));
        removeUnit(s, t, 0, slot);
        s.poke(SL + slot, 255);
        s.poke(U(7, u), 255);
        s.poke(U(3, u), 128 + (s.peek(U(3, u)) % 128));
        s.poke(U(8, u), 49);
        n++;
      }
      if (n) s.poke(U(3, 49), 128 + (s.peek(U(3, 49)) % 128));
      notes.push(`cargo ${n}`);
    }
    s.poke(UN + 21, r(3) === 0 ? 1 : 0); // Whitestone: computer or human
    s.poke(UN + 20, r(4) === 0 ? 0 : 1); // the Highlord (moving): human or computer
    notes.push(`kind ${kind}, computer ${s.peek(UN + 20)}/${s.peek(UN + 21)}`);
  });
  return notes.join('; ');
}

