// Module K, subversion, written from docs/rules/subversion.md: for the side whose turn it is, the
// list of its units on subversion patrol; then, for a human side, the menu to send more units on
// patrol (at most 10), to bring one back to a fortified square of its own nation, or to look at
// the map; for the computer Highlord, a chance for each of seven units to go on patrol. Then
// module E. K is a compiled module: each wait has one poll before it, and its one formula with
// RND follows the FAC's rule (reading.md). Without a screen every screen action and pause is
// skipped; the waits, the draws and the state block's writes are the same, and each box is
// `drawBox`.

import type { FileSource, KeyWait, Keys, ModuleStart, ScreenApi } from '../../engine/api';
import { fac } from '../../engine/applesoft/fac';
import { fixed } from '../../engine/fixes';
import { Module, drawBox, pollRnd, tileCode } from '../../engine/rules/context';
import { COUNTRY_DATA, COUNTRY_INDEX, MG, NA, SL, TU, UD, UN } from '../../engine/state/block';
import type { Side } from '../../engine/state/units';
import { compiledData } from '../../original/compiled';
import { mapRoutines } from '../map/routines';

const SPACE = 32;

/** The unit arrays: the byte Uk + u is unit u's field k (subversion.md, "Terms and names"). */
const U = (k: number): number => MG + 255 * k;
const U0 = U(0);
const U1 = U(1);
const U2 = U(2);
const U3 = U(3);
const U4 = U(4);
const U5 = U(5);
const U6 = U(6);
const U7 = U(7);
const U9 = U(9);

/** The computer Highlord's candidates, in the order tried (Part 3). */
const CANDIDATES = [26, 3, 9, 58, 59, 170, 171];

/** The cursor's direction for each key (Part 6): 1 N, 2 NE, … 8 NW. */
const DIRECTIONS = new Map<number, number>([
  [73, 1], [11, 1], [56, 1],
  [79, 2], [57, 2],
  [75, 3], [21, 3], [54, 3],
  [44, 4], [51, 4],
  [77, 5], [10, 5], [50, 5],
  [78, 6], [49, 6],
  [74, 7], [8, 7], [52, 7],
  [85, 8], [55, 8],
]);

/** WL2's word w, printed by DRAW.F. */
function printWord(s: ScreenApi, w: number): void {
  s.poke(0, w);
  s.poke(44, 83);
  s.poke(45, 222);
  s.call(3537);
}

/** Nation n's name, from NAT.DAT's list. */
function printNation(s: ScreenApi, n: number): void {
  s.poke(0, n);
  s.poke(44, 47);
  s.poke(45, 229);
  s.call(3537);
}

/** Rows r1 to r2 blanked from column 2. */
function blankRows(s: ScreenApi, r1: number, r2: number): void {
  for (let r = r1; r <= r2; r++) {
    s.vtab(r);
    s.htab(2);
    s.print(' '.repeat(38));
  }
}

/** A menu's items drawn, `inverse` before the one chosen. */
function drawItems(s: ScreenApi, n: number, chosen: number, drawItem: (s: ScreenApi, i: number) => void): void {
  for (let i = 0; i < n; i++) {
    if (i === chosen) s.inverse();
    drawItem(s, i);
  }
}

export const subversionPhase: ModuleStart = function* subversionPhase(ctx): Keys {
  const st = ctx.state;
  const s = ctx.screen;
  const t = ctx.tables;

  // K's variables (subversion.md, "K's variables"), all 0 at the start.
  let u = 0;
  let troops = 0;
  let quality = 0;
  let item = 0;
  let onPatrol = 0;
  let op = 0;
  let carrying = 0;
  let nation = 0;
  let race = 0;
  let fatigue = 0;
  let ordinal = 0;
  let type = 0;
  let owner = 0;
  let slot = 0;
  let pos = 0;
  let x = 0;
  let y = 0;
  let count = 0;
  let firstSide = 0;
  let patrols = 0;
  let choice = 0;
  let option = 0;
  let pick = 0;
  let selected = 0;
  let row = 0;
  let unit = 0;

  // ---- Part 1: the start ----

  const labels = compiledData((ctx.files as FileSource)('K'));
  const side = st.peek(TU + 1);
  if (s) {
    s.poke(792, 32 - 14 * side);
    s.poke(793, 17);
  }
  const turn = st.peek(TU);
  const computer = st.peek(UN + 20 + side) === 1;

  // ---- Reading a unit ----

  const readTroops = (): void => {
    const v1 = st.peek(U1 + u);
    const H = Math.floor(v1 / 128);
    troops = st.peek(U0 + u) + 256 * H;
    quality = Math.floor((v1 - 128 * H) / 15);
    item = v1 - 128 * H - 15 * quality;
  };
  const readPatrol = (): void => {
    const v2 = st.peek(U2 + u);
    onPatrol = Math.floor(v2 / 128);
    op = (v2 - 128 * onPatrol) % 64;
  };
  const readNation = (): void => {
    const v3 = st.peek(U3 + u);
    carrying = Math.floor(v3 / 128);
    nation = (v3 - 128 * carrying) % 32;
    race = st.peek(U4 + u) % 32;
  };
  const readType = (): void => {
    const v6 = st.peek(U6 + u);
    type = Math.floor(v6 / 3);
    owner = v6 - 3 * type;
  };
  const readFatigue = (): void => {
    const v5 = st.peek(U5 + u);
    fatigue = Math.floor(v5 / 10);
    ordinal = v5 - 10 * fatigue;
    readType();
  };
  const readAll = (): void => {
    readTroops();
    readPatrol();
    readNation();
    readFatigue();
  };
  const readStatus = (n: number): number => Math.floor(st.peek(TU + 607 + n) / 50);
  const readPosition = (sl: number): void => {
    pos = sl + 180 * side;
    x = st.peek(UD + 4 * pos);
    y = st.peek(UD + 4 * pos + 1);
  };

  /** Listing the cursor's square: UN + i = each unit's slot, the count and the first side. */
  const list = (): void => {
    const units = mapRoutines.unitsInSquare(st, t, x, y);
    units.forEach((e, i) => st.poke(UN + i, e.slot));
    count = units.length;
    firstSide = count ? units[0]!.side : 255;
  };
  /** The terrain of the cursor's square: TU + 94 + its tile code. */
  const terrainHere = (): number => st.peek(TU + 94 + tileCode(st, x, y));
  /** The country of the cursor's square, from the country map run-length coded by column. */
  const countryHere = (): number => {
    let p = COUNTRY_DATA + st.peek(COUNTRY_INDEX + x) + 255 * (x > 39 ? 1 : 0);
    let covered = 0;
    for (;;) {
      const b = st.peek(p);
      p = p + 1;
      const run = Math.floor(b / 32);
      const code = b - 32 * run;
      covered = 1 + (covered + run) + 15 * (code === 30 ? 1 : 0);
      if (code === 31) return 27;
      if (y >= covered) continue;
      return code === 30 ? 27 : code;
    }
  };

  // ---- The screen's pieces ----

  /** A unit's name, from the fields last read; nothing for a computer side. */
  const unitName = (s: ScreenApi): void => {
    if (computer) return;
    if (nation !== 27) {
      printNation(s, nation);
      s.print(' ');
    }
    if (type === 7) {
      const w = 77 + st.peek(TU + 384 + u - 219);
      if (w > 101 && w !== 104) printWord(s, w);
    }
    if (type !== 7) {
      printWord(s, 20 + ordinal);
      if (race < 22) {
        s.print(' ');
        printWord(s, 30 + race);
      }
    }
    s.print(' ');
    printWord(s, 8 + type);
  };
  /** A unit's figures, from the fields last read. */
  const unitFigures = (s: ScreenApi): void => {
    if (type < 6 || type === 8) {
      s.vtab(21);
      s.htab(30);
      s.print('#:');
      s.num(troops);
      s.cr();
    }
    s.vtab(22);
    s.htab(1);
    if (type < 3 || type === 7 || type === 8) {
      s.print('QUALITY:');
      s.num(quality);
      s.print('  ');
    }
    if (type < 2 || type > 6) {
      s.print('ITEM:');
      printWord(s, 142 + item);
      s.print('  ');
    }
    if (type !== 6 && type !== 9) {
      s.print('FATIGUE:');
      s.num(fatigue);
      s.print('  ');
    }
  };
  /** The unit got: the unit in the slot in the byte UN, read, and with a screen shown. */
  const unitGot = (): void => {
    slot = st.peek(UN);
    u = st.peek(SL + 180 * side + slot);
    readAll();
    if (!s) return;
    blankRows(s, 21, 23);
    s.vtab(21);
    s.htab(1);
    unitName(s);
    unitFigures(s);
  };
  const phaseLine = (s: ScreenApi): void => {
    s.call(3549);
    s.vtab(22);
    s.htab(1);
    printWord(s, side);
    s.print(' SUBVERSION PHASE');
    s.cr();
  };
  const cursorDrawn = (s: ScreenApi): void => {
    s.poke(8, x);
    s.poke(9, y);
    s.call(3492);
  };
  const bottomLine = (s: ScreenApi): void => {
    s.vtab(24);
    s.htab(1);
    s.spc(38);
    s.vtab(24);
    s.htab(1);
    printWord(s, terrainHere() + 53);
    s.print('(');
    printNation(s, countryHere());
    s.print(')');
    cursorDrawn(s);
  };
  const prompt = (s: ScreenApi, bottom: boolean): void => {
    phaseLine(s);
    s.print('MOVE CURSOR OR PRESS <SPACE> TO EXIT');
    s.cr();
    if (bottom) bottomLine(s);
  };
  /** The map screen, centred on the cursor. */
  const mapScreen = (s: ScreenApi): void => {
    s.home();
    s.call(3528);
    s.poke(3225, 0);
    s.poke(801, 0);
    s.poke(798, 0);
    s.poke(837, 255);
    s.poke(843, 255);
    s.poke(8, x);
    s.poke(9, y);
    s.call(3534);
    cursorDrawn(s);
  };
  /** The frame: two boxes (headless, `drawBox` twice). */
  const frame = (): void => {
    if (!s) {
      drawBox(st, 39);
      drawBox(st, 39);
      return;
    }
    s.home();
    s.call(3528);
    s.boxAt(0, 0, 39, 23);
    s.boxAt(0, 4, 39, 4);
  };
  const messageDelay = (): number => 3000 + 500 * st.peek(UN + 30);
  const noUnits = (s: ScreenApi): void => {
    s.inverse();
    s.print('NO UNITS AVAILABLE!!');
    s.normal();
    s.delay(messageDelay(), 'compiled');
  };
  const max10 = (s: ScreenApi): void => {
    s.vtab(23);
    s.htab(3);
    s.inverse();
    s.print('MAX 10 UNITS ON SUBVERSION!!');
    s.normal();
    s.delay(messageDelay(), 'compiled');
  };
  const mainItem = (s: ScreenApi, i: number): void => {
    s.vtab(22);
    s.htab(3 + [0, 5, 13, 18][i]!);
    s.print(labels[5 + i]!);
    s.normal();
  };
  const unitItem = (s: ScreenApi, i: number): void => {
    s.vtab(23);
    s.htab(1 + 5 * i);
    s.print(labels[12 + i]!);
    s.normal();
  };
  const recallItem = (s: ScreenApi, i: number): void => {
    s.vtab(22);
    s.htab(1 + [0, 8, 16][i]!);
    s.print(labels[14 + i]!);
    s.normal();
  };

  // ---- Part 4: the key reader ----

  /** One key of a menu: undefined for space, else the new item (refused moves leave it). */
  function* menuKey(sel: number, max: number, step: number): Generator<KeyWait, number | undefined, number> {
    for (;;) {
      pollRnd(ctx);
      const key = yield { kind: 'menu', title: 'SUBVERSION', options: [], selected: sel };
      if (key === SPACE) return undefined;
      const a = key === 8 || key === 74 ? 1 : key === 21 || key === 75 ? 2 : key === 10 || key === 77 ? 3 : key === 11 || key === 73 ? 4 : 0;
      if (a === 0) continue;
      let next = sel - (a === 1 ? 1 : 0) + (a === 2 ? 1 : 0) + (a === 3 ? step : 0) - (a === 4 ? step : 0);
      if (next < 0 || next > max) next = sel;
      return next;
    }
  }
  /** A menu whose items are drawn: its keys, each arrow redrawing the old item and the new; the item chosen. */
  function* menu(sel: number, max: number, step: number, drawItem: (s: ScreenApi, i: number) => void): Generator<KeyWait, number, number> {
    for (;;) {
      const next = yield* menuKey(sel, max, step);
      if (next === undefined) return sel;
      if (s) {
        drawItem(s, sel);
        s.inverse();
        drawItem(s, next);
      }
      sel = next;
    }
  }

  // ---- Part 6: the map cursor ----

  /** One step of the cursor in direction d, by parts, each stopping at an edge. */
  const stepCursor = (d: number): void => {
    if (d === 2 || d === 3 || d === 4) {
      if (x >= t.maxX) return;
      x = x + 1;
    }
    if (d === 4 || d === 5 || d === 6) {
      if (y >= t.maxY) return;
      y = y + 1;
    }
    if (d === 6 || d === 7 || d === 8) {
      if (x === 0) return;
      x = x - 1;
    }
    if (d === 8 || d === 1 || d === 2) {
      if (y === 0) return;
      y = y - 1;
    }
  };
  function* cursorKeys(): Generator<KeyWait, void, number> {
    for (;;) {
      pollRnd(ctx);
      const key = yield { kind: 'cursor', prompt: 'MOVE CURSOR', x, y };
      if (key === SPACE) return;
      const d = DIRECTIONS.get(key) ?? 0;
      if (d === 0) continue;
      const nx = x + st.peek(TU + 687 + d) - 1;
      const ny = y + st.peek(TU + 695 + d) - 1;
      if (nx < 0 || nx > t.maxX || ny < 0 || ny > t.maxY) continue;
      if (s) {
        s.poke(8, x);
        s.poke(9, y);
        s.poke(235, 255);
        s.poke(804, 1);
        s.poke(799, d - 1);
      }
      stepCursor(d);
      if (s) {
        s.map.moveCursor();
        bottomLine(s);
      }
    }
  }

  // ---- Part 7: the cursor menu ----

  /** Line i of a square's units (the last, EXIT). */
  const squareLine = (i: number): void => {
    if (i < count) {
      slot = st.peek(UN + i);
      u = st.peek(SL + 180 * side + slot);
      readAll();
    }
    if (!s) return;
    s.vtab(7 + i);
    s.htab(3);
    s.num(i + 1);
    s.print(')');
    s.normal();
    s.vtab(7 + i);
    s.htab(7);
    if (i === count) {
      s.print('EXIT');
      s.cr();
    } else {
      unitName(s);
    }
  };

  /** CURSOR, GET, EXIT: true when a unit is got (its slot in the byte UN), false on EXIT. */
  function* cursorMenu(): Generator<KeyWait, boolean, number> {
    option = 0;
    let atCursor = true;
    for (;;) {
      if (atCursor) {
        if (s) prompt(s, true);
        yield* cursorKeys();
        if (s) blankRows(s, 23, 23);
        option = 1;
        atCursor = false;
      }
      if (s) {
        s.vtab(23);
        s.htab(1);
        for (let i = 0; i <= 2; i++) {
          if (i === option) s.inverse();
          s.print(labels[9 + i]!);
          s.normal();
          s.print('  ');
        }
      }
      const next = yield* menuKey(option, 2, 3);
      if (next !== undefined) {
        option = next;
        continue;
      }
      if (option === 0) {
        atCursor = true;
        continue;
      }
      if (option === 2) return false;
      // GET.
      option = 0;
      list();
      if (count === 0 || firstSide !== side) continue;
      pick = 0;
      if (count !== 1) {
        // The square's units.
        frame();
        if (s) {
          s.vtab(3);
          s.htab(3);
          s.print('UNITS IN SQUARE:');
          s.cr();
        }
        for (let i = 0; i <= count; i++) {
          if (s && i === pick) s.inverse();
          squareLine(i);
        }
        for (;;) {
          pollRnd(ctx);
          const key = yield { kind: 'menu', title: 'UNITS IN SQUARE', options: [], selected: pick };
          if (key === SPACE) break;
          const old = pick;
          if (key === 10 || key === 77) pick = pick + 1;
          else if (key === 11 || key === 73) pick = pick - 1;
          else continue;
          if (pick < 0) pick = count;
          if (pick > count) pick = 0;
          squareLine(old);
          if (s) s.inverse();
          squareLine(pick);
        }
        if (pick === count) {
          if (s) mapScreen(s);
          atCursor = true;
          continue;
        }
      }
      st.poke(UN, st.peek(UN + pick));
      return true;
    }
  }

  // ---- Part 9: going on patrol ----

  const goOnPatrol = (): void => {
    readAll();
    readPosition(slot);
    st.poke(U2 + u, 128 + op);
    if (type === 7) {
      const a = TU + 508 + (u - 219);
      const tens = Math.floor(st.peek(a) / 10);
      const units = st.peek(a) - 10 * tens;
      st.poke(a, units + 10 * (tens === 3 ? 7 : 8));
    }
    const icon = st.peek(UD + 4 * pos + 2) - 64 - 17 * side;
    st.poke(U9 + u, icon);
    st.poke(U7 + u, 255);
    st.poke(SL + slot + 180 * side, 255);
    const x0 = st.peek(UD + 4 * pos);
    const y0 = st.peek(UD + 4 * pos + 1);
    mapRoutines.removeUnit(st, t, side as Side, slot);
    if (s) {
      s.poke(235, slot);
      s.poke(8, x);
      s.poke(9, y);
      s.poke(251, side);
      s.map.changedSquare(x0, y0);
    }
    patrols = patrols + 1;
  };

  // ---- Part 3: the computer Highlord's choices ----

  const computerChoices = (): void => {
    if (patrols > 5) return;
    for (const c of CANDIDATES) {
      u = c;
      readAll();
      slot = st.peek(U7 + u);
      readPosition(slot);
      if (onPatrol === 1 || troops === 0 || x === 255 || carrying === 1 || owner > 0) continue;
      if (turn > 22) continue;
      // subversion.md, "Comparisons and the FAC": the chance.
      const r = fac(turn * 10 + patrols * 25).mul(ctx.rnd()).st();
      if (r > 20) continue;
      if (s) {
        s.poke(792, 200);
        s.poke(793, 200);
      }
      goOnPatrol();
    }
  };

  // ---- Part 8: ADD ----

  function* add(): Generator<KeyWait, void, number> {
    x = 41 - 14 * side;
    y = 21 - side;
    if (s) mapScreen(s);
    for (;;) {
      if (!(yield* cursorMenu())) {
        if (s) {
          s.home();
          s.call(3528);
        }
        return;
      }
      if (s) mapScreen(s);
      unitGot();
      for (;;) {
        if (s) {
          drawItems(s, 2, 0, unitItem);
          bottomLine(s);
        }
        if ((yield* menu(0, 1, 2, unitItem)) === 1) break;
        if (patrols > 9) {
          if (s) {
            s.call(3549);
            max10(s);
          }
          break;
        }
        slot = st.peek(UN);
        u = st.peek(SL + 180 * side + slot);
        readAll();
        if (type === 2 || carrying === 1 || nation > 24) {
          if (s) {
            blankRows(s, 23, 23);
            s.inverse();
            s.vtab(23);
            s.htab(1);
            s.print('UNIT INELIGIBLE!!');
            s.delay(3000, 'compiled');
            s.normal();
            blankRows(s, 23, 23);
          }
          continue;
        }
        goOnPatrol();
        break;
      }
    }
  }

  // ---- Part 12: the stacking count ----

  const stackingCount = (terrain: number): number => {
    u = unit;
    readType();
    let big = type < 2 || type === 8 ? 1 : 0;
    let fliers = type > 2 && type < 6 ? 1 : 0;
    const city = terrain === 9 || terrain === 18 ? 1 : 0;
    // An empty square's loop still runs once in the original, reading stray memory: only when
    // strayRead is given (subversion.md, Part 12).
    const passes = count > 0 ? count : ctx.strayRead ? 1 : 0;
    const intended = (big > 2 + city ? 1 : 0) + (fliers > 2 ? 1 : 0);
    for (let i = 0; i < passes; i++) {
      slot = st.peek(UN + i);
      const a = (slot + SL + 180 * firstSide) % 65536;
      if (a >= 0xd000) u = st.peek(a);
      // A read below $D000 only happens in an empty square's one pass, which `passes` allows only
      // when strayRead is given, so strayRead is there.
      else u = ctx.usrRead ? ctx.usrRead(a) : ctx.strayRead!(a);
      readType();
      big = big + (type < 2 || type === 8 ? 1 : 0);
      fliers = fliers + (type > 2 && type < 6 ? 1 : 0);
      u = unit;
      readType();
    }
    const result = (big > 2 + city ? 1 : 0) + (fliers > 2 ? 1 : 0);
    if (count === 0 && ctx.strayRead) ctx.strayImpact?.('K stacking', result !== intended);
    return result;
  };

  // ---- Part 13: placing the unit ----

  const place = (): void => {
    const px = x;
    const py = y;
    let free = 0;
    for (let sl = 0; sl <= 179 - 20 * side; sl++) {
      slot = sl;
      readPosition(sl);
      if (x === 255) {
        free = sl;
        break;
      }
    }
    slot = free;
    const icon = st.peek(U9 + unit);
    st.poke(UD + 4 * pos + 2, icon + 64 + 17 * side);
    st.poke(U9 + unit, 63);
    mapRoutines.placeUnit(st, t, side as Side, slot, px, py);
    if (s) {
      s.poke(8, px);
      s.poke(9, py);
      s.poke(251, side);
      s.poke(235, slot);
      if (px <= t.maxX && py <= t.maxY) s.map.changedSquare();
      s.call(3531);
    }
    st.poke(SL + slot + 180 * side, unit);
    st.poke(U7 + unit, slot);
  };

  // ---- Part 11: the recall ----

  function* recall(): Generator<KeyWait, void, number> {
    if (s) {
      s.home();
      s.call(3528);
    }
    x = 41 - 14 * side;
    y = 21 - side;
    if (s) mapScreen(s);
    unit = st.peek(NA + 4 + selected);
    choice = 0;
    // Where each pass enters: 3 the cursor, 4 the bottom lines cleared, 5 the menu.
    let enter = 3;
    for (;;) {
      u = unit;
      readAll();
      if (enter === 3) {
        if (s) {
          prompt(s, true);
          s.vtab(21);
          s.htab(1);
          unitName(s);
        }
        yield* cursorKeys();
        choice = 1;
      }
      if (enter !== 5 && s) s.call(3549);
      if (s) drawItems(s, 3, choice, recallItem);
      choice = yield* menu(choice, 2, 3, recallItem);
      if (choice === 0) {
        enter = 3;
        continue;
      }
      if (choice === 2) {
        if (s) {
          s.home();
          s.call(3528);
        }
        return;
      }
      // REMOVE: the square at the cursor.
      list();
      if (count !== 0 && firstSide !== side) {
        choice = 0;
        enter = 5;
        continue;
      }
      const terrain = terrainHere();
      let refused = (terrain < 14 && terrain !== 9) || terrain > 18 || terrain === 17;
      if (!refused) refused = countryHere() !== nation;
      if (!refused) {
        // A count of 1 is refused; a count of 2 (both limits broken) only with the rules fix
        // stack-limits on, which is asked for that count alone (subversion.md, Part 12, step 7).
        const result = stackingCount(terrain);
        refused = result === 1 || (result === 2 && fixed(ctx, 'stack-limits'));
      }
      if (refused) {
        if (s) {
          s.vtab(23);
          s.htab(1);
          s.inverse();
          s.print('CANNOT PUT UNIT IN SQUARE');
          s.delay(1000 * st.peek(UN + 30), 'compiled');
          s.normal();
        }
        choice = 0;
        enter = 4;
        continue;
      }
      st.poke(U2 + unit, 0);
      u = unit;
      place();
      if (s) {
        s.home();
        s.call(3528);
      }
      return;
    }
  }

  // ---- Part 10: REMOVE ----

  /** Line i of the units on patrol. */
  const patrolLine = (i: number): void => {
    u = st.peek(NA + 4 + i);
    readAll();
    if (!s) return;
    s.vtab(6 + i);
    s.htab(3);
    unitName(s);
  };

  function* remove(): Generator<KeyWait, void, number> {
    if (count === 1) {
      selected = 0;
    } else {
      if (s) prompt(s, false);
      for (;;) {
        pollRnd(ctx);
        const key = yield { kind: 'menu', title: 'UNITS ON SUBVERSION', options: [], selected };
        if (key === SPACE) break;
        const old = selected;
        if (key === 10 || key === 77) selected = selected + 1;
        else if (key === 11 || key === 73) selected = selected - 1;
        else continue;
        if (selected < 0) selected = count - 1;
        if (selected > count - 1) selected = 0;
        patrolLine(old);
        if (s) s.inverse();
        patrolLine(selected);
        if (s) s.normal();
      }
    }
    yield* recall();
  }

  // ---- Part 14: MAP ----

  function* mapView(): Generator<KeyWait, void, number> {
    if (s) {
      s.home();
      s.call(3528);
    }
    x = 41 - 14 * side;
    y = 21;
    if (s) mapScreen(s);
    for (;;) {
      if (!(yield* cursorMenu())) {
        if (s) {
          s.home();
          s.call(3528);
        }
        return;
      }
      if (s) {
        s.call(3549);
        if (count > 1) mapScreen(s);
        blankRows(s, 21, 23);
      }
      unitGot();
      if (s) {
        s.vtab(23);
        s.htab(1);
        s.print('PRESS <SPACE> TO EXIT');
        bottomLine(s);
      }
      for (;;) {
        pollRnd(ctx);
        const key = yield { kind: 'space', screen: 'unit' };
        if (key === SPACE) break;
      }
    }
  }

  // ---- Part 5: the main menu ----

  /** The main menu: 'round' for a new round, 'end' for EXIT. */
  function* mainMenu(): Generator<KeyWait, 'round' | 'end', number> {
    let drawn = true;
    for (;;) {
      if (drawn && s) {
        blankRows(s, 22, 23);
        drawItems(s, 4, choice, mainItem);
      }
      drawn = true;
      choice = yield* menu(choice, 3, 4, mainItem);
      if (choice === 0) {
        if (patrols >= 10) {
          if (s) max10(s);
          choice = 1;
          continue;
        }
        yield* add();
        return 'round';
      }
      if (choice === 1) {
        if (count === 0) {
          if (s) {
            s.vtab(23);
            s.htab(3);
            noUnits(s);
            blankRows(s, 23, 23);
          }
          drawn = false;
          continue;
        }
        yield* remove();
        return 'round';
      }
      if (choice === 2) {
        yield* mapView();
        return 'round';
      }
      return 'end';
    }
  }

  // ---- Part 2: the rounds ----

  for (;;) {
    count = 0;
    patrols = 0;
    choice = 0;
    selected = 0;
    row = 6;
    if (computer) {
      if (s) {
        s.home();
        s.call(3528);
        s.boxAt(0, 0, 39, 23);
        s.boxAt(5, 8, 33, 12);
        s.vtab(11);
        s.htab(8);
        printWord(s, side);
        s.print(' SUBVERSION PHASE');
        s.cr();
      } else {
        drawBox(st, 39);
        drawBox(st, 33);
      }
    } else {
      frame();
      if (s) {
        s.boxAt(0, 19, 39, 19);
        s.vtab(3);
        s.htab(7);
        printWord(s, side);
        s.print(' SUBVERSION PHASE');
        s.cr();
      } else {
        drawBox(st, 39);
      }
    }
    // The list of units on patrol, at most 10.
    for (u = 0; u <= 254; u++) {
      if (st.peek(U2 + u) < 128) continue;
      readAll();
      if (nation > 24) continue;
      const status = readStatus(nation);
      if (status === 2 || status === 1 - side || status === 4 - side) continue;
      st.poke(NA + 4 + count, u);
      if (s) {
        if (selected === count) s.inverse();
        s.vtab(row);
        s.htab(3);
        unitName(s);
      }
      row = row + 1;
      count = count + 1;
      if (s) s.normal();
      if (count > 9) break;
    }
    patrols = count;
    if (count === 0 && st.peek(TU + 332 + side) === 0) {
      if (s) {
        s.vtab(8);
        s.htab(10);
        noUnits(s);
      }
      break;
    }
    if (computer) {
      computerChoices();
      break;
    }
    if ((yield* mainMenu()) === 'end') break;
  }

  // ---- Part 15: the end ----

  if (s) {
    // A computer side pauses here and a human side does not, as the original (Part 15).
    if (computer) s.delay(messageDelay(), 'compiled');
    s.home();
    s.call(3528);
    s.poke(9, 5);
  }
  return Module.Diplomacy;
};
