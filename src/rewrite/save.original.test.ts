// Checks module G (the save-game menu) against the original, run headless, screens and
// all: the menu, the catalog, file names good and bad, a file already there, a game disk
// in the drive, INIT not confirmed, deleting a file that isn't there, EXIT, and saving
// (the original's RDOS writing to the save disk in the headless drive), on a full disk too.
// The engine runs G as src/engine/modules.ts's table gives it (the rules code,
// src/rules/frame/save.ts, written from docs/rules/save.md). It lives here, not beside
// src/rules/frame/save.ts, because it runs the original, which src/rules/ never imports.
// (More in the random play-throughs, playthrough.test.ts.)

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame, originalGame, type OriginalGame } from '../test-support/original-game';
import { Lockstep } from '../test-support/lockstep';
import { renamedDisk, saveDiskDiff } from '../test-support/save-disks';
import { TU } from '../engine/state/block';
import { RdosSaveDisk } from '../engine/save/save-disk';
import { Module, type ModuleContext } from '../engine/rules/context';
import { moduleStart } from '../engine/modules';

/** G, as the module table gives it (it reads nothing of its entry). */
const savePhase = (ctx: ModuleContext) => moduleStart(Module.Save)!(ctx, { fromMap: false, afterNews: false });

const have = !!loadOriginalDisks() && haveOriginalGame('whitestoneMovingStart');

/** The original at the start of G (MENU, SAVE from the movement phase's menu). */
let start: OriginalGame | undefined;
function atSave(): OriginalGame {
  if (!start) {
    start = originalGame('whitestoneMovingStart', ['G']);
    for (const k of ['J', ' ', 'K']) start.press(k);
    expect(start.press(' ')).toBe('G');
  }
  return start.clone();
}

/** The keys of a case; '\r' is RETURN. `turn`: the turn is changed to it first. */
function run(label: string, image: Uint8Array, keys: string, end = false, turn?: number): { saved: () => Uint8Array; disk: RdosSaveDisk } {
  const game = atSave();
  game.watch('D');
  // The save disk as the original leaves it (taken out at the next disk prompt).
  let out: Uint8Array | undefined;
  game.onDiskSwap = (image) => { out ??= image(); };
  if (turn !== undefined) game.pokeState(TU, turn);
  const disk = new RdosSaveDisk(image.slice());
  const ls = new Lockstep(game, savePhase, { screen: true, saveDisk: disk });
  ls.check(`${label}: first stop`);
  game.insertDisk(image.slice());
  let n = 0;
  for (const k of keys) {
    if (ls.last.done) break;
    ls.press(k, `${label}: key ${++n} (${JSON.stringify(k)})`);
  }
  if (end) {
    expect(ls.last.done, `${label}: G should have ended`).toBe(true);
    expect(ls.last.value).toBe(Module.Movement);
  } else {
    expect(ls.last.done, `${label}: G should still be running`).toBe(false);
  }
  return { saved: () => out ?? game.diskImage(), disk };
}

/** A save disk holding one saved game (GAME), so another doesn't fit. */
function fullDisk(): Uint8Array {
  const disk = new RdosSaveDisk(renamedDisk({ SYSTEMBOOT: 'XYSTEMBOOT' }));
  const state = atSave().state();
  expect(disk.define('GAME.T', 1)).toBe(0);
  for (let p = 0; p < 3; p++) expect(disk.store(`GAME.D${p + 1}`, state.bytes.slice(p * 4096, (p + 1) * 4096), 8192)).toBe(0);
  return disk.image;
}

describe.skipIf(!have)('module G (save game) matches the original', () => {
  // A save disk: no SYSTEMBOOT, a saved game OLDGAME (its marker file), and a file
  // BINGAME.T that isn't a text file (so & READ fails on it, and & DEF too).
  const saveDisk = () => renamedDisk({ SYSTEMBOOT: 'XYSTEMBOOT', 'WL.INIT': 'OLDGAME.T:T', 'WL.MAP': 'BINGAME.T' });

  it('the menu and EXIT', () => {
    run('exit', saveDisk(), ' MMMIIIMMMM ', true);
  });

  it('the catalog, with its pauses', () => {
    run('catalog', saveDisk(), ' MM X\r ');
  });

  it('the catalog with a deleted file between two others: <NOT IN USE>, as RDOS lists it (16(e))', () => {
    const disk = new RdosSaveDisk(saveDisk());
    expect(disk.remove('BINGAME.T')).toBe(0);
    // The deleted slot has a file in use after it, before the first empty slot.
    const slots = disk.catalogSlots() as { type: number; name: Uint8Array }[];
    const end = slots.findIndex((e) => e.type === 0);
    const deleted = slots.findIndex((e) => e.type !== 0 && e.name[0] === 128);
    expect(deleted).toBeGreaterThan(0);
    expect(slots.slice(deleted + 1, end).some((e) => e.name[0] !== 128)).toBe(true);
    run('catalog, deleted', disk.image, ' MM X\r ');
  });

  it('a game disk in the drive: no catalog, no saving', () => {
    const game = loadOriginalDisks() && renamedDisk({});
    run('game disk', game!, ' MM  ABC\r ');
  });

  it('file names: bad ones, a file already there, typing keys', () => {
    run('names', saveDisk(), [
      ' ', // the save disk is in
      ' ab\r ', // lower case: bad
      ' \r ', // empty: bad
      ' ABCDEFGHI\r ', // too long
      ' A\bB\x15\x15C\r ', // backspace, → copies the blank under the cursor
      ' X\x18OLDGAME\r ', // Ctrl-X, then a file that's there
      ' BINGAME\r ', // its .T isn't a text file: & DEF fails, DISK ERROR
      ' "OLDGAME"X\r', // junk after the quotes: back to the menu
      ' "OLDGAME" \r ', // quoted
    ].join(''));
  });

  it("saving a game: the files written are the original's", () => {
    const { saved, disk } = run('save', renamedDisk({ SYSTEMBOOT: 'XYSTEMBOOT' }), '  TURN7\rI ', true);
    expect(saveDiskDiff(disk.image, saved())).toBe('');
    expect(disk.read('TURN7.T')).toBe(0);
  });

  it('a full disk: a disk error, except in winter (G tests the season, not the error)', () => {
    // MAY/JUN: the disk error; the files written before the disk filled stay, in both.
    const spring = run('full', fullDisk(), '  X\r ');
    expect(saveDiskDiff(spring.disk.image, spring.saved())).toBe('');
    // WINTER (turn 10): ** DISK FULL **.
    const winter = run('full in winter', fullDisk(), '  X\r ', false, 10);
    expect(saveDiskDiff(winter.disk.image, winter.saved())).toBe('');
  }, 240_000);

  it('DELETE FILE and INIT DISK, without changing the disk', () => {
    // (Valid names that aren't on the disk: & DEL fails, back to the menu.)
    run('delete', saveDisk(), ' M NOSUCH\r M  \bNOPE\r M AB,CD\r M :X\r MMM INIT\x08\x08\x08\x08NO\r');
  });
});
