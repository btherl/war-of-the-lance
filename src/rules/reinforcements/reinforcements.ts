// Module A, the reinforcements, written from docs/rules/reinforcements.md: for the side whose
// turn it is, the units that arrive (a wizard by chance; the Highlord's Soth and two undead
// units, a flying citadel and a Draconian unit; Whitestone's good dragons and the Clerist Tower
// knights), each placed on a square found near Neraka or near one of the side's capitals and
// shown; then, from turn 2, the replacements; then the items the turn's two news events award.
// Then module K. A is a compiled module: each wait has one poll before it, and its formulas
// follow the FAC's rule (reading.md). Without a screen every screen action and pause is skipped;
// the waits, the draws and the state block's writes are the same.

import type { FileSource, ModuleStart, ScreenApi } from '../../engine/api';
import { fac } from '../../engine/applesoft/fac';
import { Module, pollRnd, tileCode } from '../../engine/rules/context';
import type { Keys, KeyWait } from '../../engine/rules/context';
import { MG, NA, SL, TU, UD, UN } from '../../engine/state/block';
import type { Side } from '../../engine/state/units';
import { compiledData } from '../../original/compiled';
import { mapRoutines } from '../map/routines';

const SPACE = 32;

/** The unit arrays: the byte Uk + u is unit u's field k (reinforcements.md, Terms). */
const U = (k: number): number => MG + 255 * k;
const U0 = U(0);
const U1 = U(1);
const U3 = U(3);
const U4 = U(4);
const U5 = U(5);
const U6 = U(6);
const U7 = U(7);
const U9 = U(9);

/** WL2's word w, printed by DRAW.F (reinforcements.md, "The screen's pieces"). */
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

/** The bottom lines blanked. */
function blankBottom(s: ScreenApi): void {
  for (let r = 22; r <= 24; r++) {
    s.vtab(r);
    s.htab(1);
    s.print(' '.repeat(39));
  }
}

export const reinforcementPhase: ModuleStart = function* reinforcementPhase(ctx): Keys {
  const st = ctx.state;
  const s = ctx.screen;
  const t = ctx.tables;

  // A's variables (reinforcements.md, "A's variables"), all 0 at the start.
  let side = 0;
  let u = 0;
  let troops = 0;
  let H = 0;
  let quality = 0;
  let item = 0;
  let carrying = 0;
  let nation = 0;
  let race = 0;
  let type = 0;
  let owner = 0;
  let status = 0;
  let x = 0;
  let y = 0;
  let tx = 0;
  let ty = 0;
  let slot = 0;
  let pos = 0;
  let showMode = 0;
  let count = 0;
  let firstSide = 0;
  let terrain = 0;
  let found = 0;
  let given = 0;

  // ---- Reading a unit (Terms) ----

  const readTroops = (): void => {
    const v1 = st.peek(U1 + u);
    H = Math.floor(v1 / 128);
    troops = st.peek(U0 + u) + 256 * H;
    quality = Math.floor((v1 - 128 * H) / 15);
    item = v1 - 128 * H - 15 * quality;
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
  const readStatus = (): void => {
    status = Math.floor(st.peek(TU + 607 + nation) / 50);
  };
  const readPosition = (sl: number): void => {
    pos = sl + 180 * side;
    x = st.peek(UD + 4 * pos);
    y = st.peek(UD + 4 * pos + 1);
  };
  const writeTroops = (): void => {
    const hi = Math.floor(troops / 256);
    st.poke(U0 + u, troops - 256 * hi);
    st.poke(U1 + u, item + (128 * hi + 15 * quality));
  };
  /** An item written: the byte U1 + u with the new item and the last read quality and H. */
  const writeU1 = (): void => {
    st.poke(U1 + u, item + 15 * quality + 128 * H);
  };
  /** The side's 16-bit troop total at a, increased by n (Part 3, step 8). */
  const addTotal = (a: number, n: number): void => {
    const total = n + (256 * st.peek(a) + st.peek(a + 1));
    const hi = Math.floor(total / 256);
    st.poke(a, hi);
    st.poke(a + 1, total - 256 * hi);
  };

  /** Listing a square: UN + i = each unit's slot, the count and the first unit's side. */
  const list = (): void => {
    const units = mapRoutines.unitsInSquare(st, t, tx, ty);
    units.forEach((e, i) => st.poke(UN + i, e.slot));
    count = units.length;
    firstSide = count ? units[0]!.side : 255;
  };
  /** The terrain of (tx, ty): TU + 94 + its tile code. */
  const readTerrain = (): void => {
    terrain = st.peek(TU + 94 + tileCode(st, tx, ty));
  };

  // ---- Part 2: finding a square ----

  /** The search by the capitals (reinforcements.md, Part 2). */
  const searchCapitals = (): void => {
    found = 2;
    for (let i = 0; i <= 23; i++) {
      nation = st.peek(NA + 50 + 24 * side + i);
      if (nation === 10) continue;
      readStatus();
      if (status !== side) continue;
      tx = st.peek(NA + 2 * nation);
      ty = st.peek(NA + 2 * nation + 1);
      found = 1;
      list();
      if (count !== 0 && firstSide !== status) {
        found = 2;
        continue;
      }
      // Room near the capital.
      readType();
      x = tx;
      y = ty;
      readTerrain();
      let dir = 0;
      for (;;) {
        if (count < 2 || (count === 2 && (terrain === 9 || terrain === 18)) || (type === 9 && count < 10)) return;
        // The next direction, until one passes the map, terrain and enemy tests.
        for (;;) {
          dir = dir + 1;
          if (dir > 8) break;
          tx = x + st.peek(TU + 687 + dir) - 1;
          ty = y + st.peek(TU + 695 + dir) - 1;
          if (tx < 0 || tx > t.maxX || ty < 0 || ty > t.maxY) continue;
          readTerrain();
          if (terrain === 3 || terrain === 7 || terrain === 10 || terrain === 11) continue;
          list();
          if (firstSide !== side && count > 0) continue;
          break;
        }
        if (dir > 8) {
          found = 2;
          break;
        }
      }
    }
  };

  /** The search by Neraka (reinforcements.md, Part 2). */
  const searchNeraka = (): void => {
    found = 1;
    tx = 41;
    ty = 21;
    list();
    if ((count < 3 && firstSide === 0) || count === 0) return;
    if (firstSide === 1) {
      searchCapitals();
      return;
    }
    ty = 22;
    list();
    if ((count < 2 && firstSide === 0) || count === 0) return;
    tx = 42;
    ty = 20;
    list();
    if ((count < 2 && firstSide === 0) || count === 0) return;
    searchCapitals();
  };

  // ---- The screen's pieces ----

  /** The PRESS line on row r, its key by the label, TU+298 (A's DATA items 103 on). */
  const pressLine = (r: number): void => {
    if (!s) return;
    s.vtab(r);
    s.htab(1);
    s.print('PRESS <');
    s.print(texts[5 + st.peek(TU + 298)] ?? '');
    s.print('> TO EXIT');
  };
  /** A wait for space, its poll before each yield. */
  function* waitSpace(screen: string): Generator<KeyWait, void, number> {
    for (;;) {
      pollRnd(ctx);
      const wait: KeyWait = { kind: 'space', screen };
      if ((yield wait) === SPACE) return;
    }
  }

  // ---- Part 3: a unit's display ----

  function* display(): Generator<KeyWait, void, number> {
    if (showMode === 1) {
      slot = st.peek(U7 + u);
      readPosition(slot);
      tx = x;
      ty = y;
      if (tx === 255 || slot === 255) return;
    }
    if (s) {
      blankBottom(s);
      s.vtab(22);
      s.htab(1);
      s.poke(8, tx);
      s.poke(9, ty);
      s.call(3534);
      s.call(3492);
    }
    readNation();
    const ordinal = st.peek(U5 + u) % 10;
    readType();
    if (s) {
      if (type === 5 || type === 6 || type === 9) {
        printWord(s, side);
        s.print(' ');
      }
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
      if (showMode === 1) {
        s.vtab(23);
        s.htab(1);
        s.print('HAS RECEIVED ');
        printWord(s, 142 + item);
        s.print('!!');
      }
    }
    if (st.peek(UN + 20 + side) === 1) {
      if (s) {
        s.mark(0x5d21);
        s.delay(1500, 'compiled');
      }
      return;
    }
    pressLine(23 + showMode);
    yield* waitSpace('arrival');
  }

  // ---- Part 3: an arrival of u at (tx, ty) ----

  function* arrive(): Generator<KeyWait, void, number> {
    let free = H;
    for (let sl = 0; sl <= 179 - 20 * side; sl++) {
      readPosition(sl);
      if (x === 255) {
        free = sl;
        break;
      }
    }
    slot = free;
    st.poke(UD + 4 * pos + 2, st.peek(U9 + u) + 64 + 17 * side);
    st.poke(U9 + u, 63);
    readType();
    st.poke(U6 + u, side + 3 * type);
    mapRoutines.placeUnit(st, t, side as Side, slot, tx, ty);
    if (s) {
      s.poke(8, tx);
      s.poke(9, ty);
      s.poke(251, side);
      s.poke(235, slot);
      if (tx <= t.maxX && ty <= t.maxY) s.map.changedSquare();
    }
    readTroops();
    const option = st.peek(TU + 330 + side);
    if (option < 6 && (type < 5 || type === 8)) {
      // reinforcements.md, "Comparisons and the FAC": the arrival's troops.
      troops = fac(10).divInto(4 + 2 * option).mul(troops).int().st();
      writeTroops();
    }
    addTotal(TU + 46 + 2 * side + 4 * type, troops);
    showMode = 0;
    yield* display();
    st.poke(U7 + u, slot);
    st.poke(SL + 180 * side + slot, u);
  }

  // ---- Part 1: the start ----

  const items = compiledData((ctx.files as FileSource)('A'));
  for (let i = 0; i <= 97; i++) st.poke(NA + i, Number(items[i]));
  const texts = items.slice(98);
  const turn = st.peek(TU);
  const hl = st.peek(UN + 10);
  const ws = st.peek(UN + 11);
  side = st.peek(TU + 1);
  x = 41 - 17 * side;
  y = 21 - side;
  if (s) {
    s.poke(32, 0);
    s.poke(33, 40);
    s.poke(34, 0);
    s.poke(35, 24);
    s.home();
    s.call(3528);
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
    s.inverse();
    s.vtab(21);
    s.htab(1);
    s.print('REINFORCEMENT PHASE');
    s.cr();
    s.normal();
  }

  // ---- Part 4: a wizard ----

  let tries = 0;
  if (fac(ctx.rnd()).mul(100).st() <= 20) {
    for (;;) {
      u = 213 + fac(ctx.rnd()).mul(3).int().st() + 3 * side;
      readTroops();
      readType();
      if (st.peek(U7 + u) < 255 || troops === 0 || owner < 2) {
        tries = tries + 1;
        if (tries > 20) break;
        continue;
      }
      searchCapitals();
      if (found === 1) yield* arrive();
      break;
    }
  }

  // ---- Part 5: news event 55, Soth and two undead units ----

  if (side === 0 && (hl === 55 || ws === 55)) {
    for (u of [147, 148, 243]) {
      readTroops();
      readType();
      if (owner < 2) continue;
      searchNeraka();
      if (found === 1) yield* arrive();
    }
  }

  // ---- Part 6: news events 56 and 59, a flying citadel ----

  tries = 0;
  if (side === 0 && (hl === 56 || hl === 59 || ws === 56 || ws === 59)) {
    searchNeraka();
    if (found !== 2) {
      for (;;) {
        u = 210 + fac(ctx.rnd()).mul(3).int().st();
        readTroops();
        readType();
        if (st.peek(U7 + u) < 255 || owner < 2) {
          tries = tries + 1;
          if (tries > 20) break;
          continue;
        }
        yield* arrive();
        break;
      }
    }
  }

  // ---- Part 7: news event 35, the good dragons ----

  if ((hl === 35 || ws === 35) && side === 1) {
    for (u = 203; u <= 209; u++) {
      readTroops();
      readType();
      if (troops === 0 || st.peek(U7 + u) < 255 || owner < 2) continue;
      searchCapitals();
      if (found === 2) break;
      yield* arrive();
    }
  }

  // ---- Part 8: a Draconian unit ----

  if (side !== 1) {
    for (u = 0; u <= 18; u++) {
      readTroops();
      readNation();
      readType();
      if (owner !== 2 || troops === 0 || st.peek(U7 + u) < 255 || carrying === 1) continue;
      searchNeraka();
      if (found === 1) yield* arrive();
      break;
    }
  }

  // ---- Part 9: the Clerist Tower knights ----

  if (side !== 0) {
    let knights = 0;
    for (const n of [1, 3, 14, 19]) {
      nation = n;
      readStatus();
      if (status !== 2) knights++;
    }
    u = 200;
    readType();
    if (knights !== 0 && owner >= 2) {
      for (u = 200; u <= 202; u++) {
        tx = 25;
        ty = u === 202 ? 16 : 15;
        yield* arrive();
      }
    }
  }

  // ---- Part 10: the replacements ----

  if (s) s.delay(3000, 'compiled');
  const level = st.peek(UN + 20 + side) === 1 ? 1 : 0;
  if (turn !== 1) {
    if (s) {
      s.call(3549);
      s.inverse();
      s.vtab(21);
      s.htab(1);
      printWord(s, side);
      s.print(' REPLACEMENT PHASE');
      s.cr();
      s.normal();
    }
    let received = 0;
    let conquered = 0;
    // The loop leaves `nation` at 25, as the doc's variable does; nothing reads it before it is set again.
    for (nation = 0; nation <= 24; nation++) {
      readStatus();
      if (status === 4 - side) conquered++;
    }
    for (u = 0; u <= 202; u++) {
      ctx.rndKey?.('replacements', st.peek(TU), side, u);
      if (!(st.peek(U7 + u) === 255 && st.peek(U3 + u) < 128)) {
        readNation();
        readType();
        readStatus();
        if (!(owner !== side || (type > 2 && type < 8) || u === 147 || u === 148)) {
          // The unit's replacements (reinforcements.md, Part 10, step 6.5).
          readTroops();
          const rate = level * 2 + st.peek(UN + 25 + status);
          const foot = type === 0 || type === 8 ? 1 : 0;
          slot = st.peek(U7 + u);
          readPosition(slot);
          tx = x;
          ty = y;
          readTerrain();
          const fortified = [9, 14, 15, 16, 18].includes(terrain) ? 1 : 0;
          const roll = fac(ctx.rnd()).mul(fortified).st();
          const base = fac(type === 2 ? 1 : 0).mul(2).subFrom(4).mul(roll).int().st();
          let gain: number;
          if (type === 2) {
            const r = fac(ctx.rnd()).mul(100).st();
            gain = base + (r < rate * 12 + conquered * 2 ? 1 : 0);
          } else {
            const g = fac(ctx.rnd()).mul(rate).add(foot).add(base).st();
            const r = fac(ctx.rnd()).mul(100).st();
            gain = fac(r < conquered * 10 ? 1 : 0).add(g).st();
          }
          const before = troops;
          troops = troops + Math.floor(gain);
          received = received + Math.floor(gain);
          if (troops > 511) troops = 511;
          writeTroops();
          addTotal(TU + 46 + 2 * owner + 4 * type, troops - before);
        }
      }
      if (s && level === 0) {
        s.vtab(22);
        s.htab(1);
        s.print('REPLACEMENTS RECEIVED: ');
        s.num(received);
        s.cr();
        s.work(31000);
      }
    }
    if (level === 0) {
      pressLine(23);
      yield* waitSpace('replacements');
    }
  }

  // ---- Part 11: the items ----

  if (s) {
    s.mark(0x67f3);
    s.call(3549);
  }
  side = st.peek(TU + 1);
  showMode = 1;

  /** Giving item `code` to u (reinforcements.md, Part 11): whether to stop. */
  function* giveItem(code: number): Generator<KeyWait, boolean, number> {
    readTroops();
    item = code + 4 * (item === 4 ? 1 : 0) + 10 * (item === 14 ? 1 : 0);
    writeU1();
    yield* display();
    given = given + 1;
    const r = 4 * ctx.rnd();
    return code !== 3 || given > r;
  }
  /** Giving the lance to u. */
  function* giveLance(): Generator<KeyWait, void, number> {
    readTroops();
    item = 9 - (item === 4 ? 1 : 0) + (item === 14 ? 1 : 0);
    writeU1();
    yield* display();
  }
  /** The award for event e (reinforcements.md, Part 11). */
  function* awardFor(e: number): Generator<KeyWait, void, number> {
    if (e === 255) return;
    const is = (...v: number[]): number => (v.includes(e) ? 1 : 0);
    const code = 9 * is(28, 58) + 14 * is(29, 30) + 4 * is(31) + is(34) + 3 * is(19) + 2 * is(24, 32, 33, 18, 48, 49);
    if (code === 0) return;
    const forSide = code === 1 || code === 3 || code === 9 || is(29, 24, 32, 33) ? 1 : 0;
    if (code === 4) {
      // The banners, for the side whose turn it is.
      for (u of [37, 38, 39, 40, 45, 46, 47, 48, 227, 230]) {
        readType();
        if (owner !== side) continue;
        readTroops();
        if (item > 3 && item !== 9) continue;
        item = 4 + (item - 5 * (item === 9 ? 1 : 0));
        writeU1();
        yield* display();
      }
      return;
    }
    if (forSide !== side) return;
    if (e === 29) {
      // The knights' armour; the owner is not tested.
      const list: number[] = [];
      for (let k = 75; k <= 202; k++) if (!(k >= 90 && k <= 190) && k !== 198 && k !== 199) list.push(k);
      for (u of [...list, 220, 222, 232, 237, 244]) {
        if (u <= 202) readType();
        readTroops();
        if (item > 3 && item !== 9) continue;
        item = 10 + (item - 9 * (item === 9 ? 1 : 0)) + 4 * (item === 0 ? 1 : 0);
        writeU1();
        yield* display();
      }
      return;
    }
    if (e === 30) {
      // The dragon armour; the owner is not tested here either.
      const list: number[] = [];
      for (let k = 0; k <= 28; k++) list.push(k);
      for (let k = 245; k <= 254; k++) list.push(k);
      for (u of list) {
        readTroops();
        readType();
        if (item > 3) continue;
        item = 14 - 2 * (item === 2 ? 1 : 0);
        writeU1();
        yield* display();
      }
      return;
    }
    // The front line (codes 1, 2, 3 and 9).
    let first = 255;
    given = 0;
    const last = st.peek(TU + 332 + side);
    for (let sl = 0; ; sl++) {
      u = st.peek(SL + 180 * side + sl);
      if (u !== 255) {
        readTroops();
        readPosition(sl);
        if (item === 0 || item === 4 || item === 14) {
          readType();
          if (!(type === 9 || (type > 1 && type < 7))) {
            if (first === 255) first = u;
            tx = x;
            ty = y;
            const zoc = mapRoutines.zoneOfControl(st, t, side as Side, tx, ty);
            if (!(zoc.total !== 0 || troops < 99)) {
              const hits = mapRoutines.searchUnits(st, t, {
                originSlot: sl,
                originSide: side as Side,
                targetSide: (1 - side) as Side,
                x,
                y,
                budget: 99,
                facing: 0,
                arcTest: 128,
                range: 4,
                defaultHeight: 5,
                stopAtFirst: 0,
              });
              const near = hits.length ? 1 : 0;
              first = u;
              if (code === 9) {
                if (near === 0) {
                  yield* giveLance();
                  return;
                }
              } else if (near === 1 && hits[0]!.distance > 1) {
                if (yield* giveItem(code)) return;
              }
            }
          }
        }
      }
      if (sl + 1 > last) break;
    }
    if (first < 255) {
      u = first;
      if (code === 9) yield* giveLance();
      else yield* giveItem(code);
    }
  }

  yield* awardFor(hl);
  yield* awardFor(ws);

  // ---- Part 12: the end ----

  if (s) {
    s.home();
    s.call(3528);
    s.poke(9, 11);
  }
  return Module.Subversion;
};
