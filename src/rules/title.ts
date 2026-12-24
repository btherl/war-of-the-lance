// Modules Y (SSI's title screen) and Z (the accelerator menu), written from
// docs/rules/title.md. Y draws the title and waits for space, then makes the one RND draw
// that chose the documentation check's question (the crack asks none) and goes to Z. Z asks
// which speed-up board the computer has, leaves its answer in main memory byte 9000 (and,
// for an accelerator board, 77 in the state block's $D6D8), sets the text window for U and
// goes to U. Neither draws RND while it waits: the driver does that for the think time.
// Without a screen, every screen call and every write into main memory is skipped.

import type { ModuleStart, ScreenApi } from '../engine/api';
import { Module } from '../engine/rules/context';
import type { Keys, KeyWait } from '../engine/rules/context';

const SPACE = 32;

/** Home, then the window cleared (CALL 3528, which counts as a fresh screen). */
function clearWindow(s: ScreenApi): void {
  s.home();
  s.call(3528);
}

/** Column first, then row, then the text with its line ended (Y's title lines). */
function atColumnRow(s: ScreenApi, col: number, row: number, text: string): void {
  s.htab(col);
  s.vtab(row);
  s.print(text);
  s.cr();
}

/** Row first, then column, then the text with its line ended (Z's lines). */
function atRowColumn(s: ScreenApi, row: number, col: number, text: string): void {
  s.vtab(row);
  s.htab(col);
  s.print(text);
  s.cr();
}

/** Yields the wait until space is pressed; any other key yields the same wait again. */
function* waitForSpace(screen: string): Generator<KeyWait, void, number> {
  for (;;) {
    const key = yield { kind: 'space', screen };
    if (key === SPACE) return;
  }
}

export const titleScreen: ModuleStart = function* titleScreen(ctx): Keys {
  const s = ctx.screen;
  if (s) {
    s.boxAt(0, 0, 39, 23);
    atColumnRow(s, 7, 3, 'STRATEGIC SIMULATIONS INC.');
    atColumnRow(s, 15, 5, 'PRESENTS...');
    s.boxAt(8, 6, 27, 10);
    atColumnRow(s, 11, 9, 'WAR OF THE LANCE');
    s.normal();
    atColumnRow(s, 18, 13, 'BY');
    atColumnRow(s, 5, 15, 'DAVID LANDREY & CHUCK KROEGEL');
    atColumnRow(s, 2, 17, '(C) 1989 TSR, INC, ALL RIGHTS RESERVED');
    atColumnRow(s, 3, 18, '(C) 1989 STRATEGIC SIMULATIONS, INC.');
    atColumnRow(s, 14, 20, 'VERSION 1.0');
    s.htab(7);
    s.vtab(22);
    s.print('PRESS ');
    s.inverse();
    s.print('<SPACE>');
    s.normal();
    s.print(' TO CONTINUE');
    // The engine's carriage return: the original leaves the line open here.
    s.cr();
  }

  yield* waitForSpace('title');

  // The documentation check's question, chosen and then never asked (the crack skips it).
  ctx.rnd();
  if (s) clearWindow(s);
  return Module.Setup;
};

export const acceleratorMenu: ModuleStart = function* acceleratorMenu(ctx): Keys {
  const s = ctx.screen;
  if (s) {
    clearWindow(s);
    clearWindow(s);
    s.boxAt(0, 0, 39, 23);
    s.boxAt(0, 4, 39, 4);
    s.boxAt(9, 0, 9, 4);
    s.boxAt(28, 0, 28, 4);
    s.vtab(3);
    s.htab(12);
    s.print('WAR OF THE LANCE');
    // U's flags: a speed-up board, a joystick.
    s.poke(9000, 0);
    s.poke(9030, 0);
    // The text window: columns 1-39, rows 5-22.
    s.poke(32, 1);
    s.poke(33, 39);
    s.poke(34, 5);
    s.poke(35, 23);
    clearWindow(s);
    atRowColumn(s, 7, 3, '(1) ACCELERATOR BOARD');
    atRowColumn(s, 9, 3, '(2) SPEED DEMON');
    atRowColumn(s, 11, 3, '(3) APPLE IIGS');
    atRowColumn(s, 13, 3, '(4) NO SPEED UP BOARD');
    atRowColumn(s, 16, 3, 'PRESS KEYS (1-4)');
    s.vtab(19);
    s.htab(3);
    s.inverse();
    s.print('NOTE:DEPRESS CAPS LOCK KEY');
    s.cr();
    s.normal();
  }

  let choice: number;
  for (;;) {
    choice = (yield { kind: 'key', screen: 'accelerator', prompt: 'Press 1 to 4' }) - 48;
    if (choice >= 1 && choice <= 4) break;
  }

  const board = choice !== 4;
  if (board && s) s.poke(9000, 1);
  if (choice === 1) {
    // The language card's test byte (U6 of slot 222), written with or without a screen.
    ctx.state.poke(55000, 77);
  } else if (choice === 2) {
    if (s) {
      clearWindow(s);
      atRowColumn(s, 7, 3, 'NOTE: IF YOU HAVE AN OLDER SPEED');
      atRowColumn(s, 8, 3, 'DEMON WHICH DOES NOT HAVE DIP');
      atRowColumn(s, 9, 3, 'SWITCHES, THE GAME MAY SOMETIMES');
      atRowColumn(s, 10, 3, 'NOT WORK PROPERLY. CONTACT THE');
      atRowColumn(s, 11, 3, 'MCT COMPANY FOR AN UPDATED');
      atRowColumn(s, 12, 3, 'VERSION.');
      s.inverse();
      atRowColumn(s, 14, 3, 'PRESS <SPACE> TO CONTINUE');
      s.normal();
    }
    yield* waitForSpace('speed demon');
  }
  if (board && s) s.poke(9000, 1);

  if (s) {
    clearWindow(s);
    s.poke(0, 0);
  }
  return Module.Opening;
};
