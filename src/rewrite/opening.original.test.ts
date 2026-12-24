// Checks module U (the opening menu) against the original, from the save state at its
// first choice (NEW GAME / SAVED GAME). The engine runs U, as src/engine/modules.ts's table
// gives it (the rules code, src/rules/frame/opening.ts, written from docs/rules/opening.md), from
// its start on the original's memory (U clears and redraws the screen first), so its first
// wait must match the save. It lives here, not beside src/rules/frame/opening.ts, because it
// runs the original and the engine's driver, which src/rules/ never imports.

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { haveOriginalGame, type ModuleName, originalGame } from '../test-support/original-game';
import { Lockstep } from '../test-support/lockstep';
import { renamedDisk } from '../test-support/save-disks';
import { RdosSaveDisk } from '../engine/save/save-disk';
import { Game } from '../engine/game';
import { seedOnOriginalCycle } from '../engine/applesoft/rnd';
import { UN } from '../engine/state/block';
import { type KeyWait, Module, type ModuleContext } from '../engine/rules/context';
import { moduleStart } from '../engine/modules';

/** U, as the module table gives it (it reads nothing of its entry). */
const openingMenu = (ctx: ModuleContext) => moduleStart(Module.Opening)!(ctx, { fromMap: false, afterNews: false });

const disks = loadOriginalDisks();
const have = !!disks && haveOriginalGame('opening');

const RETURN = '\r';
const DOWN = '\x0a';

/**
 * Runs U in both with `keys` ('@' puts the save disk in the original's drive); U must
 * end at `end` (the original then starting module `next`), or still be running.
 */
function run(label: string, keys: string, end?: { module: number; next: ModuleName }, image?: Uint8Array): void {
  const game = originalGame('opening');
  if (end) game.watch(end.next);
  const ls = new Lockstep(game, openingMenu, { screen: true, saveDisk: image ? new RdosSaveDisk(image.slice()) : undefined });
  ls.check(`${label}: first stop`);
  let n = 0;
  for (const k of keys) {
    if (ls.last.done) break;
    if (k === '@') { game.insertDisk(image!.slice()); continue; }
    ls.press(k, `${label}: key ${++n} (${JSON.stringify(k)})`);
  }
  if (end) {
    expect(ls.last.done, `${label}: U should have ended`).toBe(true);
    expect(ls.last.value).toBe(end.module);
  } else {
    expect(ls.last.done, `${label}: U should still be running`).toBe(false);
  }
}

describe.skipIf(!have)('module U (opening menu) matches the original', () => {
  it('a new game with the default options', () => {
    run('default', ' MMMMMMMM ', { module: Module.NextTurn, next: 'Q' });
  }, 300_000);

  it('the options changed: human Highlord, campaign, levels, the list wrapping round', () => {
    // J, K: SAVED and back; A: human; B: campaign; C: 3 → 5; E: 3 → 4; up past A to I.
    run('options', `JK  M M  ${DOWN}M IIIII `, { module: Module.NextTurn, next: 'Q' });
  }, 300_000);

  it('a new campaign with other strengths and alliance level', () => {
    // B: campaign; D: 4; E: 3 → 1 (wrapping); H: 4; then I.
    run('campaign', ' M MM M   MMM M ', { module: Module.NextTurn, next: 'Q' });
  }, 300_000);

  it("SAVED GAME: the catalog, a file that isn't there, EXIT to the options", () => {
    // The disk prompt, CATALOG (with its pauses), RECALL of a missing file (DISK ERROR,
    // then the disk prompt again), EXIT: the options.
    const save = renamedDisk({ SYSTEMBOOT: 'XYSTEMBOOT' });
    run('saved', `K @  XXX M NOSUCH${RETURN}  MM `, undefined, save);
  }, 300_000);

  it('SAVED GAME: a saved game loaded, then module D', () => {
    // A save disk holding OLDGAME: the state pages of another save state.
    const from = originalGame('whitestoneMoving').state();
    const disk = new RdosSaveDisk(renamedDisk({ SYSTEMBOOT: 'XYSTEMBOOT' }));
    for (let p = 0; p < 3; p++) {
      expect(disk.store(`OLDGAME.D${p + 1}`, from.bytes.slice(p * 0x1000, (p + 1) * 0x1000), 8192)).toBe(0);
    }
    expect(disk.define('OLDGAME.T', 1)).toBe(0);
    run('load', `K @ M OLDGAME${RETURN}`, { module: Module.Movement, next: 'D' }, disk.image);
  }, 300_000);
});

// B) WHITESTONE HUMAN COMPUTER: the remake's addition, offered only when the game is created
// with `whitestone`. These run the engine alone (the original has no such line).
describe.skipIf(!disks)('module U: B) WHITESTONE (the remake\'s addition)', () => {
  /** A game at the opening menu, a drive for its keys, and the text on its screen. */
  function start(whitestone: boolean, saveDisk?: RdosSaveDisk) {
    const game = Game.fromBoot(disks!, seedOnOriginalCycle(11), saveDisk, { whitestone });
    const gen = game.play();
    let ev = gen.next(0);
    const settle = () => { while (!ev.done && ev.value.kind === 'module') ev = gen.next(0); return ev.value as KeyWait; };
    const press = (keys: string): KeyWait => {
      for (const k of keys) { settle(); ev = gen.next(k.charCodeAt(0)); }
      return settle();
    };
    const row = (vtab: number) => {
      const r = vtab - 1; // (VTAB counts from 1)
      const base = 0x400 + (r & 7) * 0x80 + (r >> 3) * 0x28;
      return Array.from(game.screen!.ram.subarray(base, base + 40), (c) => String.fromCharCode(c >= 0x80 ? c & 0x7f : c < 0x20 ? c + 0x40 : c)).join('').trimEnd();
    };
    return { game, press, row, wait: settle };
  }
  const TEN = ['HIGHLORD', 'WHITESTONE', 'GAME SELECTION', 'LEVEL OF PLAY', 'STRENGTH-HL', 'STRENGTH-WS',
    'REPLACEMENTS-HL', 'REPLACEMENTS-WS', 'ALLIANCE LEVEL', 'PLAY GAME'];

  it('offered: ten lines, A to J, WHITESTONE second', () => {
    const t = start(true);
    const w = t.press(' ') as Extract<KeyWait, { kind: 'menu' }>; // NEW GAME
    expect(w.title).toBe('OPTIONS');
    expect(w.options).toEqual(TEN);
    expect(t.row(8)).toContain('B) WHITESTONE      HUMAN  COMPUTER');
    expect(t.row(16)).toContain('J) PLAY GAME');
  });

  it('offered: space on B makes Whitestone the computer; PLAY GAME keeps it', () => {
    const t = start(true);
    expect(t.game.whitestoneComputer).toBe(false);
    t.press(' M '); // NEW GAME, down to B, toggle it
    const w = t.press('MMMMMMMM') as Extract<KeyWait, { kind: 'menu' }>;
    expect(w.selected).toBe(9);
    t.press(' ');
    expect(t.game.whitestoneComputer).toBe(true);
    expect(t.game.state.peek(UN + 21)).toBe(0);
  }, 300_000);

  it('offered: the highlight wraps at ten', () => {
    const t = start(true);
    const w = t.press(' IIII') as Extract<KeyWait, { kind: 'menu' }>;
    expect(w.selected).toBe(6);
    expect((t.press('MMMM') as Extract<KeyWait, { kind: 'menu' }>).selected).toBe(0);
  });

  function savedGameDisk(): RdosSaveDisk {
    const from = Game.fromBoot(disks!, seedOnOriginalCycle(1)).state;
    const disk = new RdosSaveDisk(renamedDisk({ SYSTEMBOOT: 'XYSTEMBOOT' }));
    for (let p = 0; p < 3; p++) expect(disk.store(`OLDGAME.D${p + 1}`, from.bytes.slice(p * 0x1000, (p + 1) * 0x1000), 8192)).toBe(0);
    expect(disk.define('OLDGAME.T', 1)).toBe(0);
    return disk;
  }
  const recall = `K  M OLDGAME${RETURN}`;

  it('offered: a recalled game asks who plays Whitestone', () => {
    const t = start(true, savedGameDisk());
    const w = t.press(recall) as Extract<KeyWait, { kind: 'menu' }>;
    expect(w.title).toBe('WHITESTONE');
    expect(w.options).toEqual(['HUMAN', 'COMPUTER']);
    expect(w.selected).toBe(0);
    expect(t.row(9)).toContain('WHITESTONE  HUMAN  COMPUTER');
    expect(t.row(11)).toContain('PRESS <SPACE> OR CURSOR KEYS');
    expect((t.press('K') as Extract<KeyWait, { kind: 'menu' }>).selected).toBe(1);
    t.press(' ');
    expect(t.game.whitestoneComputer).toBe(true);
    expect(t.game.module).toBe(Module.Movement);
    expect(t.game.state.peek(UN + 21)).toBe(0);
  }, 300_000);

  it('not offered: nine options as the original, and no question after a recall', () => {
    const t = start(false);
    const w = t.press(' ') as Extract<KeyWait, { kind: 'menu' }>;
    expect(w.options).toHaveLength(9);
    expect(w.options[8]).toBe('PLAY GAME');
    expect(t.row(8)).not.toContain('WHITESTONE');
    const r = start(false, savedGameDisk());
    const after = r.press(recall);
    expect(after.kind === 'menu' && after.title === 'WHITESTONE').toBe(false);
    expect(r.game.whitestoneComputer).toBe(false);
  }, 300_000);
});
