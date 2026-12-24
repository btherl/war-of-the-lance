// Module D driven by its keys, as a player presses them: the cursor to a square, GET, the unit
// chosen from the square's list, MOVE and the direction keys, the MOVE menu's items. For tests that
// check D's rules through D itself, on the engine alone (`dFrom`) or on the engine in lockstep
// with the original (`dLockstep`). The keys and menus are docs/rules/movement.md's.

import type { FixSettings } from '../engine/fixes';
import { expect } from 'vitest';
import { type KeyWait, Module, type ModuleContext } from '../engine/rules/context';
import { type StateBlock, TU, UN } from '../engine/state/block';
import type { MapTablesApi } from '../engine/api';
import type { Side } from '../engine/state/units';
import { type Lockstep, originalFile } from './lockstep';
import { fromTable } from './module-table';

/** The keys of directions 1 to 8 (N, NE, E, SE, S, SW, W, NW). */
export const DIR_KEYS = ['', 'I', 'O', 'K', ',', 'M', 'N', 'J', 'U'] as const;

/** The direction of the step (dx, dy), each −1, 0 or 1 and not both 0. */
export function directionOf(dx: number, dy: number): number {
  const dirs: Record<string, number> = { '0,-1': 1, '1,-1': 2, '1,0': 3, '1,1': 4, '0,1': 5, '-1,1': 6, '-1,0': 7, '-1,-1': 8 };
  return dirs[`${dx},${dy}`]!;
}

/** The address of the position (x, y) of side `side`'s slot `slot` (DRAW.F's tables). */
export const positionOf = (t: MapTablesApi, side: number, slot: number): number =>
  t.positionBase + 4 * (side === 0 ? slot : slot + t.slotCounts[0]);

/** Module D as a test drives it: its wait, a key pressed, the state. */
export interface DKeys {
  wait(): KeyWait | undefined;
  press(key: string, label?: string): void;
  state(): StateBlock;
}

/** Module D from its start on the engine alone, on `state` (changed in place). */
export function dFrom(state: StateBlock, tables: MapTablesApi, rnd: () => number = () => 0.5, fixes?: FixSettings): DKeys {
  const ctx: ModuleContext = { state, tables, rnd, files: originalFile, fixes };
  const gen = fromTable(Module.Movement)(ctx);
  let last = gen.next(0);
  return {
    wait: () => (last.done ? undefined : last.value),
    press: (key) => { last = gen.next(key.charCodeAt(0)); },
    state: () => state,
  };
}

/** Module D in lockstep with the original (each key checked by the Lockstep). */
export function dLockstep(ls: Lockstep): DKeys {
  return {
    wait: () => (ls.last.done ? undefined : ls.last.value),
    press: (key, label) => ls.press(key, label ?? JSON.stringify(key)),
    state: () => ls.ctx.state,
  };
}

const describe = (w: KeyWait | undefined) => JSON.stringify(w);

/**
 * The items of D's menus in order (movement.md), for headless games, whose menus have empty texts
 * (the texts come from the screen's string lists). The unit menu's first four are every unit's.
 */
const ITEMS: Record<string, readonly string[]> = {
  MOVEMENT: ['CURSOR', 'GET', 'RECON', 'LAST', 'QUAD', 'MAP', 'MENU'],
  UNIT: ['MOVE', 'EXIT', 'ATTACK', 'NEXT'],
  MOVE: ['EXIT', 'ABORT', 'ABORT 1 SQ', 'AUTO MOVE'],
};

/**
 * Chooses `option` in the menu titled `title` (right arrows, or down in a stack's list, then
 * space).
 */
export function choose(d: DKeys, title: string, option: string): void {
  const w = d.wait();
  if (w?.kind !== 'menu' || w.title !== title) throw new Error(`expected the ${title} menu, at ${describe(w)}`);
  let index = w.options.indexOf(option);
  if (index < 0 && w.options.every((o) => o === '')) index = ITEMS[title]?.indexOf(option) ?? -1;
  if (index < 0) throw new Error(`no ${option} in ${describe(w)}`);
  const key = title === 'UNITS' ? 'M' : 'K';
  for (let n = 0; n <= w.options.length; n++) {
    const now = d.wait() as Extract<KeyWait, { kind: 'menu' }>;
    if (now.selected === index) { d.press(' ', `${title}: ${option}`); return; }
    d.press(key, `${title}: towards ${option}`);
  }
  throw new Error(`${option} never selected in ${describe(d.wait())}`);
}

/** The cursor moved to (x, y), at D's cursor wait. */
export function cursorTo(d: DKeys, x: number, y: number): void {
  for (let n = 0; n < 200; n++) {
    const w = d.wait();
    if (w?.kind !== 'cursor') throw new Error(`expected the cursor, at ${describe(w)}`);
    if (w.x === x && w.y === y) return;
    d.press(DIR_KEYS[directionOf(Math.sign(x - w.x), Math.sign(y - w.y))]!, `cursor towards ${x},${y}`);
  }
  throw new Error(`the cursor never reached ${x},${y}`);
}

/**
 * From D's main menu, the unit of the moving side in its side's slot `slot` (the value GET's list compares with the
 * byte UN; side TU+1) selected at
 * (x, y): CURSOR, the cursor there, GET, and in a stack the unit's line of the list. Ends at the
 * unit menu. Returns false (at the main menu or the cursor) if GET lists no such unit.
 */
export function selectUnit(d: DKeys, x: number, y: number, slot: number): boolean {
  choose(d, 'MOVEMENT', 'CURSOR');
  cursorTo(d, x, y);
  d.press(' ', 'the square chosen');
  choose(d, 'MOVEMENT', 'GET');
  const w = d.wait();
  if (w?.kind === 'menu' && w.title === 'UNITS') {
    // The list's line i is the unit in the slot at UN + i (movement.md, GET's step 5).
    const lines = w.options.length - 1;
    let line = -1;
    for (let i = 0; i < lines; i++) if (d.state().peek(UN + i) === slot) line = i;
    if (line < 0) { choose(d, 'UNITS', 'EXIT'); return false; }
    for (let n = 0; n <= lines && (d.wait() as Extract<KeyWait, { kind: 'menu' }>).selected !== line; n++) d.press('M', 'the list: down');
    d.press(' ', `the list: UNIT ${line + 1}`);
  }
  const u = d.wait();
  if (u?.kind !== 'menu' || u.title !== 'UNIT') return false;
  return d.state().peek(UN) === slot;
}

/** What a move's last step did, by D's keys. */
export interface DStep {
  moved: boolean;
  x: number;
  y: number;
  /** The state just after the direction key (a copy). */
  after: StateBlock;
  /**
   * Moved, whether space then gave the MOVE menu. A unit the stop check lets stay without the
   * menu (a citadel over the sea) ends there with canStop false.
   */
  canStop: boolean;
}

/**
 * A move of the unit of side `side` in that side's slot `slot`, at (x, y), by D's keys on a copy
 * of `base` with TU+1 set to `side` (so that D moves that side): the unit selected, MOVE, the
 * direction keys `dirs` one after another (one move), then space. What the last key did. Undefined
 * if the unit could not be selected, got no direction wait (on the Maelstrom) or stopped before
 * the last key.
 */
export function dMove(base: StateBlock, tables: MapTablesApi, side: Side, slot: number, x: number, y: number, dirs: readonly number[]): DStep | undefined {
  const s = base.clone();
  s.poke(TU + 1, side);
  const d = dFrom(s, tables);
  if (!selectUnit(d, x, y, slot)) return undefined;
  choose(d, 'UNIT', 'MOVE');
  const p = positionOf(tables, side, slot);
  let px = x, py = y;
  for (const dir of dirs) {
    if (d.wait()?.kind !== 'direction') return undefined;
    px = s.peek(p); py = s.peek(p + 1);
    d.press(DIR_KEYS[dir]!, `direction ${dir}`);
  }
  const nx = s.peek(p), ny = s.peek(p + 1);
  const after = s.clone();
  const moved = nx !== px || ny !== py;
  // By hand, a step made or refused gives the direction wait again; a stopped one the MOVE menu.
  // Space after a step gives the MOVE menu unless the unit can't stop there (the stop check).
  let w = d.wait();
  if (moved && w?.kind === 'direction') { d.press(' ', 'the move ended'); w = d.wait(); }
  return { moved, x: nx, y: ny, after, canStop: w?.kind === 'menu' && w.title === 'MOVE' };
}

/** Fails the test unless D is waiting with a wait of `kind`. */
export function expectWait(d: DKeys, kind: KeyWait['kind'], label: string): void {
  expect(d.wait()?.kind, `${label}: ${describe(d.wait())}`).toBe(kind);
}
