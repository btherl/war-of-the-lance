// Module D's keys (docs/rules/movement.md, "The keys: the key reader and D's waits"): the one key
// reader every wait but PRESS <SPACE> goes through, with its four modes (a menu, the cursor, a
// direction, the GET list); the menus' common pattern (drawn, then keys, redrawn after an arrow);
// and PRESS <SPACE>. D draws nothing from RND at its waits and no wait of D gives `side`.

import type { KeyWait } from '../../engine/api';
import { bottomLine, inverse, normal, oneStepAway, print } from './pieces';
import type { D } from './vars';

const SPACE = 32;

/** The direction of each direction key (1 N to 8 NW), 0 for any other key. */
const DIRECTIONS: Record<number, number> = {
  73: 1, 11: 1, 56: 1,
  79: 2, 57: 2,
  75: 3, 21: 3, 54: 3,
  44: 4, 51: 4,
  77: 5, 10: 5, 50: 5,
  78: 6, 49: 6,
  74: 7, 8: 7, 52: 7,
  85: 8, 55: 8,
};

/** The arrow of a key in a menu (the key reader's arrowCode): 1 left, 2 right, 3 down, 4 up, 0 none. */
function arrowOf(k: number): number {
  if (k === 8 || k === 74) return 1;
  if (k === 21 || k === 75) return 2;
  if (k === 10 || k === 77) return 3;
  if (k === 11 || k === 73) return 4;
  return 0;
}

/**
 * The key reader, in mode `keyMode`. `wait` makes the wait for each yield (a cursor wait is
 * made afresh with CX, CY as they are then). It returns with KY set as the doc says.
 */
export function* readKey(d: D, wait: () => KeyWait): Generator<KeyWait, void, number> {
  for (;;) {
    const k = yield wait();
    if (k === SPACE) {
      d.KY = SPACE;
      return;
    }
    const mode = d.keyMode;
    if (mode === 1 || mode === 2) {
      // Kept although nothing here reads it: freeSlot's stray read can see the last key's code.
      d.scratchB = k;
      d.KY = DIRECTIONS[k] ?? 0;
      if (d.KY === 0) continue;
      if (oneStepAway(d, d.KY)) continue;
      if (mode === 2) return;
      // The cursor's step (the key reader's mode 1).
      const s = d.scr;
      if (s) {
        s.poke(8, d.CX);
        s.poke(9, d.CY);
        s.poke(235, 255);
        s.poke(804, 1);
        s.poke(799, d.KY - 1);
        s.map.moveCursor();
      }
      d.CX = d.nx;
      d.CY = d.ny;
      bottomLine(d);
      continue;
    }
    d.arrowCode = arrowOf(k);
    d.KY = k;
    if (mode === 99) return;
    if (d.arrowCode === 0) continue;
    if (d.arrowCode === 1) d.selectedItem = d.selectedItem - 1;
    else if (d.arrowCode === 2) d.selectedItem = d.selectedItem + 1;
    else if (d.arrowCode === 3) d.selectedItem = d.selectedItem + d.scratchB;
    else d.selectedItem = d.selectedItem - d.scratchB;
    if (d.selectedItem < 0) d.selectedItem = d.scratchC + d.selectedItem;
    if (d.selectedItem >= d.scratchC) d.selectedItem = d.selectedItem - d.scratchC;
    return;
  }
}

/** The cursor's wait (modes 1): CURSOR's and SELECT TARGET's, CX, CY followed at each yield. */
export function* cursorWait(d: D, promptText: string): Generator<KeyWait, void, number> {
  d.keyMode = 1;
  yield* readKey(d, () => ({ kind: 'cursor', prompt: promptText, x: d.CX, y: d.CY }));
}

/** A menu of the common pattern. */
export interface MenuSpec {
  title: string;
  /** The items' texts, as the wait gives them (read when the wait is made). */
  options: () => string[];
  /** The number of items, and the row length. */
  count: number;
  rowLength: number;
  /** The selection's variable. */
  get: () => number;
  set: (v: number) => void;
  /** Item i drawn (ending with `normal`), its variables set headless too. */
  draw: (i: number) => void;
  /** The bottom line after the items (the main menu, MENU, ATTACK). */
  bottom?: boolean;
  /** Every item drawn again after an arrow (COMMENCE COMBAT?, LOAD UNIT?). */
  redrawAll?: boolean;
  /** The wait's last fields. */
  unit?: () => number;
  at?: () => [number, number];
}

function drawAll(d: D, m: MenuSpec): void {
  for (let i = 0; i < m.count; i++) {
    if (i === m.get()) inverse(d);
    m.draw(i);
  }
}

/** The menu's keys alone (the pattern's steps 3 and 4), until space. */
export function* menuKeys(d: D, m: MenuSpec): Generator<KeyWait, void, number> {
  for (;;) {
    d.keyMode = 0;
    d.scratchB = m.rowLength;
    d.scratchC = m.count;
    d.drawnItem = m.get();
    d.selectedItem = m.get();
    yield* readKey(d, () => {
      const w: Extract<KeyWait, { kind: 'menu' }> = { kind: 'menu', title: m.title, options: m.options(), selected: d.selectedItem };
      if (m.unit) w.unit = m.unit();
      if (m.at) w.at = m.at();
      return w;
    });
    m.set(d.selectedItem);
    if (d.KY === SPACE) return;
    if (m.redrawAll) {
      drawAll(d, m);
    } else {
      m.draw(d.drawnItem);
      inverse(d);
      m.draw(m.get());
    }
  }
}

/** A menu of the common pattern: drawn, the bottom line where it has one, then its keys. */
export function* menu(d: D, m: MenuSpec): Generator<KeyWait, void, number> {
  drawAll(d, m);
  if (m.bottom) bottomLine(d);
  yield* menuKeys(d, m);
}

/** PRESS <SPACE>, and its wait, again for any key but space. */
export function* pressSpace(d: D, screen: string): Generator<KeyWait, void, number> {
  inverse(d);
  print(d, 'PRESS <SPACE> TO CONTINUE');
  normal(d);
  for (;;) {
    const k = yield { kind: 'space', screen };
    if (k === SPACE) return;
  }
}
