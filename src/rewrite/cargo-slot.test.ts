// Module C, the computer Highlord's moves: the original's bug the remake fixes (`cargo-slot`).
// When a fleet can't unload and may not stop where it is (the square over
// the stacking limit), the original ends the fleet's move still holding the cargo unit it tried,
// whose slot is 255 (it is aboard), and so steps "slot 255" back a square: slot 255 of the
// Highlord's position table is Whitestone's slot 75. The fleet stays where it may not stop.
// (docs/rules/computer-moves.md, Part 17.)

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadOriginalDisks } from '../test-support/originals';
import { renamedDisk } from '../test-support/save-disks';
import { RdosSaveDisk } from '../engine/save/save-disk';
import { LEGACY_FIXES } from '../engine/fixes';
import { Game } from '../engine/game';
import type { Packed } from '../engine/applesoft/float';
import { SL, TU, UD } from '../engine/state/block';

const disks = loadOriginalDisks();
const fixture = JSON.parse(readFileSync(new URL('../test-support/fixtures/cargo-slot.json', import.meta.url), 'utf8')) as { seed: number[]; keys: string };

/** Plays the fixture's keys, then on to the next key: the Highlord's turn 21 moves. */
function play(originalBugs: boolean) {
  const game = Game.fromBoot(disks!, fixture.seed as unknown as Packed, new RdosSaveDisk(renamedDisk({ SYSTEMBOOT: 'XYSTEMBOOT' })),
    { humanTiming: true, comparison: true, originalBugs, fixes: LEGACY_FIXES }); // (as the fixture's game was played)
  const gen = game.play();
  let ev = gen.next(0);
  for (const c of fixture.keys) {
    while (!ev.done && ev.value.kind === 'module') ev = gen.next(0);
    ev = gen.next(c.charCodeAt(0));
  }
  while (!ev.done && ev.value.kind === 'module') ev = gen.next(0);
  const s = game.state;
  const at = (side: number, unit: number) => {
    for (let slot = 0; slot < 180; slot++) if (s.peek(SL + slot + side * 180) === unit) {
      const p = UD + (slot + side * 180) * 4;
      return [s.peek(p), s.peek(p + 1)];
    }
    return undefined;
  };
  return { turn: s.peek(TU), dragon: at(1, 203), fleet: at(0, 43) };
}

describe.skipIf(!disks)("module C: a fleet that can't unload", () => {
  it("in the original, Whitestone's slot 75 (a dragon) is moved into the fleet's square", () => {
    const r = play(true);
    expect(r.turn).toBe(21);
    expect(r.dragon).toEqual([3, 20]);
    expect(r.fleet).toEqual([3, 21]);
  });

  it('fixed, our dragon stays where it was, and the fleet goes back a square instead', () => {
    const r = play(false);
    expect(r.dragon).toEqual([13, 18]);
    expect(r.fleet).toEqual([3, 20]);
  });
});
