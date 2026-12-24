// Module I, the battle display, written from docs/rules/battle-display.md: the battle map's tile
// changes, the messages for dragons turned away and gnome technology, the orders of the figures
// that have none, the figures placed (from I's DATA or the layouts, each on a free square near its
// own), four or six rounds of moves and attacks in which figures are routed or eliminated, each
// side's losses, and back to F. I reads its DATA (the type labels and the placement tables) from
// its own file. It draws nothing at its waits. Without a screen every screen action, pause and
// the flash's two writes are skipped, and each clear frame is a write of 39 to $FCA7; the draws,
// the map routines, the state writes, `say` and the waits are the same. I asks no fix.

import type { DrawFPagesApi, ModuleStart, ScreenApi } from '../../engine/api';
import { fac } from '../../engine/applesoft/fac';
import { drawBox, Module } from '../../engine/rules/context';
import type { Keys, KeyWait } from '../../engine/rules/context';
import { MG, NA, TU, UN } from '../../engine/state/block';
import type { Side } from '../../engine/state/units';
import { compiledData } from '../../original/compiled';
import { mapRoutines } from '../map/routines';

const SPACE = 32;
/** The slots' position entries with TAC.INIT: $ED08 + 4 × (i + 30 × s). */
const SLOTS = 0xed08;

/** The address of array k of unit u. */
const arr = (k: number, u: number): number => MG + 255 * k + u;
/** A slot's entry. */
const entryOf = (s: number, i: number): number => SLOTS + 4 * (i + 30 * s);

const yes = (b: boolean): number => (b ? 1 : 0);

/** The layouts (battle-display.md, step 6), by entry 1–10: three digits a figure, the column then the row. */
const LAYOUTS: Record<number, string> = {
  1: '113114124123133143',
  2: '073074064054053063',
  3: '144165163143145153154155164173174175',
  4: '044035023015043045033025034024014013',
  5: '157122156132142136146',
  6: '042087067032077022057',
  7: '144165163143145153154155164173174175',
  8: '044035023015043045033025034024014013',
  9: '124143141144154152134142153151',
  10: '035054036044025026034024',
};

const ORB = 'TURNED AWAY BY DRAGON ORB!!';
const GNOME = 'GNOME TECHNOLOGY';
const AGAIN = 'ATTACKING FORCES MAY ATTACK AGAIN!!';

// ---- The formulas -------------------------------------------------------------------------------

/** "100 × RND, stored": the draw into the FAC, times 100, rounded by the store. */
export function hundred(r: number): number {
  return fac(r).mul(100).st();
}

/** The hit's limit (8.11.3): FAC = 2 + 2 × defRetreated; r × FAC; 2 + FAC; stored (rounded). */
export function hitLimit(r: number, defRetreated: number): number {
  return fac(2 + 2 * defRetreated).mul(r).add(2).st();
}

/** The DATA skip of step 6.2.1 for a role with `count` figures. */
export function dataSkip(count: number): number {
  return 14 * yes(count > 7) + 44 * yes(count > 15) + 80 * yes(count > 18) + 128 * yes(count > 24);
}

/** A figure's icon (battle-display.md, step 6), for its type, race and side. */
export function iconOf(ty: number, ra: number, s: number): number {
  return (
    44 * yes(ty === 1) +
    36 * yes(ty === 2) +
    46 * yes(ty === 3) +
    48 * yes(ty === 4) +
    94 * yes(ty === 5) +
    38 * yes(ty === 7) +
    92 * yes(ty === 8) +
    40 * yes(ty === 9) +
    42 * yes(ty === 0 && (ra === 2 || ra === 10 || ra === 11)) +
    50 * yes(ra === 8) +
    52 * yes(ra === 9) +
    54 * yes(ra === 12) +
    56 * yes(ra === 13) +
    58 * yes(ra === 14) +
    62 * yes(ra === 15) +
    60 * yes(ra === 16) +
    30 * s -
    s * 60 * yes(ty === 5)
  );
}

/** The distance and the heading from (x, y) to (gx, gy) (battle-display.md, Terms: squares and directions): the plain rule, or the step rule. */
export function headingOf(x: number, y: number, gx: number, gy: number, stepRule: boolean): { dist: number; heading: number } {
  const adx = Math.abs(x - gx);
  const ady = Math.abs(y - gy);
  const dist = adx >= ady ? adx : ady;
  const down = yes(gy > y);
  const diagonal = (): number => (gx > x ? 2 + 2 * down : 8 - 2 * down);
  let heading: number;
  if (stepRule && dist === 1) {
    if (adx === 0) heading = 1 + 4 * down;
    else if (ady === 0) heading = 3 + 4 * yes(gx < x);
    else heading = diagonal();
  } else if (ady > 2 * adx) heading = 1 + 4 * down;
  else if (adx > 2 * ady) heading = 3 + 4 * yes(gx < x);
  else heading = diagonal();
  return { dist, heading };
}

/** A retry's direction (battle-display.md, step 7.4): heading + 1, − 1, + 2, − 2; above 8 less 8; below 1, 8 − dir. */
export function retryDir(heading: number, tries: number): number {
  let dir = heading + Math.floor((tries + 1) / 2) * (2 * (tries - 2 * Math.floor(tries / 2)) - 1);
  if (dir > 8) dir = dir - 8;
  if (dir < 1) dir = 8 - dir;
  return dir;
}

// ---- The module ---------------------------------------------------------------------------------

export const battleDisplay: ModuleStart = function* (ctx): Keys {
  // Step 1: the DATA (throws without files, before anything else), the pages.
  const items = compiledData(ctx.files!('I'));
  const pages: DrawFPagesApi = mapRoutines.pages(ctx.strayRead);
  const st = ctx.state;
  const t = ctx.tables;
  const sc: ScreenApi | undefined = ctx.screen;
  const peek = (a: number): number => st.peek(a);

  const labels = items.slice(0, 10);
  const label = (k: number): string => (k <= 9 ? labels[k] ?? '' : '');
  let ptr = 10;
  const readNum = (): number => {
    const v = Number(items[ptr] ?? '');
    ptr++;
    return Number.isNaN(v) ? 0 : v;
  };

  const mapNo = peek(UN + 1);
  const battleTerrain = peek(UN);
  let gnome = peek(UN + 2);
  const again = peek(UN + 5);
  const defRetreated = peek(UN + 18);
  const attRetreated = peek(UN + 19);
  const defCount = peek(UN + 16);
  const attCount = peek(UN + 17);
  const atk = (): number => peek(TU + 1);
  if (sc) sc.call(3528);

  // The fields, each kept until the next read of its group.
  let troops = 0;
  let item = 0;
  let nation = 0;
  let race = 0;
  let ordinal = 0;
  let type = 0;
  let owner = 0;
  const readTroopsItem = (u: number): void => {
    const a1 = peek(arr(1, u));
    troops = peek(arr(0, u)) + 256 * Math.floor(a1 / 128);
    const low = a1 - 128 * Math.floor(a1 / 128);
    item = low - 15 * Math.floor(low / 15);
  };
  const readRace = (u: number): void => {
    race = peek(arr(4, u)) % 32;
  };
  const readNationRace = (u: number): void => {
    nation = (peek(arr(3, u)) % 128) % 32;
    readRace(u);
  };
  const readTypeOwner = (u: number): void => {
    const a6 = peek(arr(6, u));
    type = Math.floor(a6 / 3);
    owner = a6 - 3 * type;
  };
  const readAll = (u: number): void => {
    readTroopsItem(u);
    readNationRace(u);
    ordinal = peek(arr(5, u)) % 10;
    readTypeOwner(u);
  };

  // The map: the terrain, listing a square, the zone of control, the search.
  let lastTile = 0;
  const terrainAt = (x: number, y: number): number => {
    lastTile = mapRoutines.tile(st, t, x, y);
    return peek(TU + 94 + lastTile);
  };
  const impassable = (tr: number): boolean => tr === 7 || tr === 9 || tr === 14;
  const listSquare = (x: number, y: number): number => {
    pages.square(mapRoutines.unitsInSquare(st, t, x & 255, y & 255));
    let n = 0;
    while ((pages.p08[128 + n] ?? 255) < 255) {
      st.poke(UN + n, pages.p08[128 + n]!);
      n++;
    }
    return n;
  };
  const inZocOf = (s: number, x: number, y: number): number => {
    const z = mapRoutines.zoneOfControl(st, t, s as Side, x, y);
    pages.zoc(z);
    return z.total !== 0 ? 1 : 0;
  };
  /** The search; the nearest's slot, or undefined when none is found. */
  const search = (i: number, s: number, x: number, y: number, range: number, budget: number): number | undefined => {
    const hits = mapRoutines.searchUnits(st, t, {
      originSlot: i,
      originSide: s as Side,
      targetSide: (1 - s) as Side,
      x,
      y,
      budget,
      facing: 0,
      arcTest: 128,
      range,
      defaultHeight: 5,
      stopAtFirst: 0,
    });
    pages.search(hits);
    return (pages.read(2304) ?? 0) > 0 ? pages.read(2305) : undefined;
  };
  const inDir = (d: number, x: number, y: number): [number, number] => [x + peek(TU + 687 + d) - 1, y + peek(TU + 695 + d) - 1];
  const offMap = (x: number, y: number): boolean => x < 0 || x > t.maxX || y < 0 || y > t.maxY;

  // The screen's pieces.
  const word = (k: number): void => {
    sc!.poke(0, k);
    sc!.poke(44, 83);
    sc!.poke(45, 222);
    sc!.call(3537);
  };
  const at = (row: number, col: number): void => {
    sc!.vtab(row);
    sc!.htab(col);
  };
  const cursorAt = (x: number, y: number): void => {
    sc!.poke(8, x);
    sc!.poke(9, y);
    sc!.call(3492);
  };
  const squareAt = (x: number, y: number): void => {
    if (!sc) return;
    sc.poke(8, x);
    sc.poke(9, y);
    sc.call(3531);
  };
  const shortPause = (): void => {
    if (!sc) return;
    sc.mark(0x74dd);
    sc.normal();
    sc.delay(1000 + 500 * peek(UN + 30));
  };
  const messagePause = (): void => {
    if (!sc) return;
    sc.mark(0x7896);
    sc.delay(3000 + 500 * peek(UN + 30));
    sc.call(3549);
  };
  const clearFrame = (): void => {
    if (sc) {
      sc.home();
      sc.call(3528);
      sc.boxAt(0, 0, 39, 23);
    } else drawBox(st, 39);
  };

  let quiet = 0;
  /** The name of unit u (battle-display.md, Terms: the name), figure index i of side s at (x, y). */
  const name = (u: number, i: number, s: number, x: number, y: number): void => {
    if (race === 11) race = 10;
    if (!sc) return;
    if (nation !== 27) {
      word(nation + 77);
      sc.print(' ');
    }
    if (type === 7) {
      const w = 77 + peek(TU + 165 + u);
      if (w > 101 && w !== 104) word(w);
    }
    if (type !== 7) {
      word(ordinal + 20);
      if (race < 22) {
        sc.print(' ');
        word(race + 30);
      }
    }
    sc.print(' ');
    sc.print(label(type));
    if (quiet === 1) return;
    const a = SLOTS + 2 + 4 * (i + 30 * s);
    const v = st.memory(a);
    st.poke(a, (v + 1) % 256);
    cursorAt(x, y);
    sc.delay(200);
    st.poke(a, v);
    cursorAt(x, y);
  };

  /** The removal (battle-display.md, Terms: the removal) of figure i of side `owner`, at (x, y), with `troops`. */
  const removal = (i: number, x: number, y: number): void => {
    const e = entryOf(owner, i);
    const ox = peek(e);
    const oy = peek(e + 1);
    mapRoutines.removeUnit(st, t, owner as Side, i);
    if (sc) {
      sc.poke(235, i);
      sc.poke(8, x);
      sc.poke(9, y);
      sc.poke(251, owner);
      sc.map.changedSquare(ox, oy);
    }
    if (troops === 999) {
      troops = 0;
      return;
    }
    const m = troops === 0 ? 'UNIT ELIMINATED!!' : 'UNIT ROUTED!!';
    ctx.say?.(m);
    if (sc) {
      at(24, 1);
      sc.print(m);
    }
  };

  // Step 2: the tile changes.
  if (![5, 6, 7, 14, 15, 16].includes(mapNo)) {
    for (let i = 0; i < 200; i++) {
      if (peek(NA + i) !== 5) continue;
      if (hundred(ctx.rnd()) < 92) continue;
      const r = hundred(ctx.rnd());
      st.poke(NA + i, 1 + 2 * yes(r > 60) + 31 * yes(r > 90));
    }
  }

  // Step 3: the battle map shown.
  if (sc) {
    sc.home();
    sc.call(3528);
    sc.poke(3225, 1);
    sc.poke(801, 0);
    sc.poke(798, 0);
    sc.poke(837, 255);
    sc.poke(843, 255);
    sc.poke(8, 0);
    sc.poke(9, 0);
    sc.call(3534);
  }

  // Step 4: the messages.
  for (let p = 0; p <= 1; p++) {
    const s = p === 0 ? atk() : 1 - atk();
    const n = peek(UN + 14 + p);
    for (let i = 0; ; i++) {
      const u = peek(NA + 260 + 30 * p + i);
      let show = false;
      if (gnome > 0) {
        readTroopsItem(u);
        if (item === 1 || item === 5 || item === 11) {
          gnome = 0;
          show = true;
        }
      }
      if (show || peek(NA + 500 + 30 * p + i) !== 255) {
        readAll(u);
        const x = peek(entryOf(s, i));
        const y = peek(entryOf(s, i) + 1);
        if (item === 0) {
          ctx.say?.(ORB);
          if (sc) {
            sc.call(3549);
            at(21, 1);
          }
          name(u, i, s, x, y);
          if (sc) {
            at(22, 1);
            sc.print(ORB);
            sc.cr();
          }
        } else {
          ctx.say?.(GNOME);
          if (sc) {
            sc.inverse();
            sc.call(3549);
            at(22, 10 - gnome);
            sc.print(GNOME + ' ');
            sc.print(gnome === 4 ? 'SUCCESSFUL!!' : 'FAILED!!');
            sc.cr();
          }
        }
        messagePause();
      }
      if (i + 1 > n - 1) break;
    }
  }

  // Step 5: the orders.
  const ord = peek(UN + 12);
  for (let i = 0, n = peek(UN + 14); ; i++) {
    if (peek(NA + 500 + i) === 255) {
      const k = fac(ctx.rnd()).mul(3).int().st();
      st.poke(NA + 500 + i, ord + 3 * ord + 9 * k);
    }
    if (i + 1 > n - 1) break;
  }
  for (let i = 0, n = peek(UN + 15); ; i++) {
    if (peek(NA + 530 + i) === 255) {
      const k = fac(ctx.rnd()).mul(3).int().st();
      st.poke(NA + 530 + i, 2 + 3 * 2 + 9 * k);
    }
    if (i + 1 > n - 1) break;
  }

  // Step 6: the figures placed.
  const tt = battleTerrain;
  const fortTerrain = tt === 9 || tt === 14 || tt === 15 || tt === 16 || tt === 18;
  /** A free square near (cx, cy) for side s (battle-display.md, step 6). */
  const freeSquare = (cx: number, cy: number, s: number): [number, number] => {
    for (;;) {
      let d = 0;
      let tx = cx;
      let ty = cy;
      for (;;) {
        // Test (tx, ty).
        if (listSquare(tx, ty) !== 1 && !impassable(terrainAt(tx, ty))) return [tx, ty];
        // The next direction around the centre that is on the map.
        let next: [number, number] | undefined;
        while (!next) {
          d++;
          if (d > 8) break;
          const sq = inDir(d, cx, cy);
          if (!offMap(sq[0], sq[1])) next = sq;
        }
        if (!next) break;
        [tx, ty] = next;
      }
      // None free around the centre.
      const { dist, heading } = headingOf(cx, cy, 18 - 18 * s, 5, false);
      if (dist > 0) [cx, cy] = inDir(heading, cx, cy);
      else {
        cx = 12 - 5 * s;
        cy = fac(ctx.rnd()).mul(6).add(2).int().st();
      }
    }
  };
  for (let r = 0; r <= 1; r++) {
    const s = r === 0 ? 1 - atk() : atk();
    const count = peek(UN + 14 + r);
    if (!(r === 0 && fortTerrain)) ptr += dataSkip(count);
    for (let i = 0; ; i++) {
      const u = peek(NA + 260 + 30 * r + i);
      readRace(u);
      readTypeOwner(u);
      let cx: number;
      let cy: number;
      const noLayout = tt < 9 || tt === 13 || tt === 17 || tt > 18 || (r === 1 && tt !== 15);
      if (noLayout) {
        cx = readNum();
        cy = readNum();
        if (s === 0) cx = 19 - cx;
      } else {
        const g = yes(tt > 9) + yes(tt > 14) + yes(tt > 15) + yes(tt > 16);
        const layout = LAYOUTS[s + 1 + 2 * g]!;
        if (layout.length <= 3 * i) {
          cx = 15;
          cy = 5;
        } else {
          cx = Number(layout.slice(3 * i, 3 * i + 2));
          cy = Number(layout[3 * i + 2]);
        }
      }
      const [x, y] = freeSquare(cx, cy, s);
      const e = entryOf(s, i);
      st.poke(e + 2, iconOf(type, race, s));
      st.poke(e + 3, 5);
      const free = peek(e) === 255 && peek(e + 1) === 255;
      mapRoutines.placeUnit(st, t, s as Side, i, x, y);
      if (sc) {
        sc.poke(8, x);
        sc.poke(9, y);
        sc.poke(251, s);
        sc.poke(235, i);
        if (free && x <= 19 && y <= 9) sc.map.changedSquare();
        sc.call(3531);
      }
      if (i + 1 > count - 1) break;
    }
  }

  // Step 7: the rounds.
  let onField = 0;
  let goalX = 0;
  let goalY = 0;

  /** One figure's move (7.2–7.4). */
  const move = (q: number, i: number, round: number): void => {
    let s = atk();
    if (q === 0) s = 1 - s;
    const u = peek(NA + 260 + 30 * q + i);
    const orderAt = NA + 500 + 30 * q + i;
    let row = 0;
    let speed = 0;
    let stance = 0;
    let x = 0;
    let y = 0;
    const decode = (): void => {
      const o = peek(orderAt);
      row = Math.floor(o / 9);
      const rest = o - 9 * row;
      speed = Math.floor(rest / 3);
      stance = rest - 3 * speed;
      x = peek(entryOf(s, i));
      y = peek(entryOf(s, i) + 1);
    };
    decode();
    if (x < 20) onField++;
    if (round === 3 && ((q === 0 && defRetreated === 1) || (q === 1 && attRetreated === 1))) {
      st.poke(orderAt, 3 + 9 * row);
      decode();
    }
    if (x === 255) return;
    if (q === 0) {
      terrainAt(x, y);
      if (lastTile === 0) return;
    }
    // The first roll.
    const r = hundred(ctx.rnd());
    if (r > 10) {
      if (stance === 1) return;
    } else {
      const old = stance;
      speed = 0;
      stance = 0;
      if (old === 2) return;
    }
    // 7.3: off the field, and the goal.
    troops = 0;
    if ((x === 0 && s === 1) || (x === 19 && s === 0)) {
      troops = 999;
      removal(i, x, y);
      onField--;
      return;
    }
    let lastDir = 99;
    goalY = 1 + 3 * yes(row === 1) + 7 * yes(row === 2);
    if ((s === 0 && stance === 2) || (s === 1 && stance === 0)) goalX = 0;
    if ((s === 1 && stance === 2) || (s === 0 && stance === 0)) goalX = 19;
    // 7.4: the steps.
    for (;;) {
      if (!((x > 3 && s === 0) || (x < 16 && s === 1))) {
        if (x < s || x > 18 + s) return;
        const nearest = search(i, s, x, y, 8, 99);
        if (nearest === undefined) return;
        const e = nearest + 30 * (1 - s);
        goalX = peek(SLOTS + 4 * e);
        goalY = peek(SLOTS + 4 * e + 1);
      }
      readRace(u);
      readTypeOwner(u);
      const inZoc = inZocOf(s, x, y);
      const hold = yes(stance > 0 && inZoc === 1);
      const roll = hundred(ctx.rnd());
      if (hold === 1 && roll > 5 + 10 * yes(type === 5)) {
        squareAt(x, y);
        return;
      }
      const { dist, heading } = headingOf(x, y, goalX, goalY, true);
      let dir = heading;
      let tries = 0;
      if (dist === 0) {
        squareAt(x, y);
        return;
      }
      // One step.
      for (;;) {
        const [nx, ny] = inDir(dir, x, y);
        let retry = true;
        if (!offMap(nx, ny) && dir !== lastDir - 4 && dir !== lastDir + 4 && listSquare(nx, ny) === 0) {
          terrainAt(nx, ny);
          const tr = terrainAt(nx, ny);
          const enemyNear = inZocOf(s, nx, ny);
          if (!impassable(tr)) {
            retry = false;
            if (
              enemyNear === 1 &&
              !((type === 3 || type === 4 || type === 5) && defRetreated === 1) &&
              (tr === 2 || tr === 3 || tr === 5 || tr === 11 || tr === 16)
            ) {
              speed = 0;
            } else {
              const e = entryOf(s, i);
              const ox = peek(e);
              const oy = peek(e + 1);
              const res = mapRoutines.moveOneSquare(st, t, s as Side, i, dir - 1);
              if (sc) {
                sc.poke(8, x);
                sc.poke(9, y);
                sc.poke(235, i);
                sc.poke(804, 1);
                sc.poke(800, s);
                sc.poke(799, dir - 1);
                sc.map.movedUnit(ox, oy);
              }
              lastDir = dir;
              if (res) [x, y] = res;
            }
          }
        }
        if (!retry) break;
        tries++;
        if (tries > 4) {
          speed = 0;
          break;
        }
        dir = retryDir(heading, tries);
      }
      speed--;
      if (speed >= 0) continue;
      squareAt(x, y);
      return;
    }
  };

  /** One figure's attack (step 8). */
  const attack = (p: number, i: number, round: number): void => {
    let s = atk();
    if (p === 0) s = 1 - atk();
    let u = peek(NA + 260 + 30 * p + i);
    let x = peek(entryOf(s, i));
    let y = peek(entryOf(s, i) + 1);
    if (x === 255) return;
    readNationRace(u);
    readTypeOwner(u);
    const attType = type;
    const j = search(i, s, x, y, 3, 4);
    if (j === undefined) return;
    const ax = x;
    const ay = y;
    if (sc) {
      sc.call(3549);
      at(21, 1);
      name(u, i, s, x, y);
      sc.print(' ATTACKS ');
      sc.cr();
    }
    // The target.
    const tp = 1 - p;
    const ts = 1 - s;
    u = peek(NA + 260 + 30 * tp + j);
    const loss = 256 * peek(NA + 320 + 60 * tp + 2 * j) + peek(NA + 321 + 60 * tp + 2 * j);
    x = peek(entryOf(ts, j));
    y = peek(entryOf(ts, j) + 1);
    readNationRace(u);
    readTypeOwner(u);
    // The hit.
    readTroopsItem(u);
    if (troops <= loss) troops = 0;
    if (sc) at(23, 1);
    name(u, j, ts, x, y);
    if (sc) {
      sc.print(' HIT');
      sc.cr();
    }
    const r = ctx.rnd();
    if (round < hitLimit(r, defRetreated)) shortPause();
    else {
      if (troops === 0) removal(j, x, y);
      if (type !== 5 && defRetreated === 1) {
        if (hundred(ctx.rnd()) < 40 + 50 * yes(attType === 5)) removal(j, x, y);
      }
      shortPause();
    }
    squareAt(ax, ay);
    squareAt(x, y);
  };

  for (let round = 0; ; ) {
    for (let q = 0; q <= 1; q++) {
      onField = 0;
      const n = peek(UN + 14 + q);
      for (let i = 0; ; i++) {
        move(q, i, round);
        if (i + 1 > n - 1) break;
      }
      if (onField === 0) break;
    }
    if (onField === 0) break;
    for (let p = 0; p <= 1; p++) {
      const n = peek(UN + 14 + p);
      for (let i = 0; ; i++) {
        attack(p, i, round);
        if (i + 1 > n - 1) break;
      }
    }
    round++;
    if (!(round < 4 + 2 * yes(defRetreated === 1 || attRetreated === 1))) break;
  }

  // Step 10: the losses.
  clearFrame();
  quiet = 1;
  const heading = (s: number): void => {
    if (!sc) return;
    at(3, 3);
    sc.inverse();
    word(s);
    sc.print(' COMBAT UNITS:');
    sc.cr();
    sc.normal();
  };
  function* losses(s: number, count: number, list: number, words: number, screen: string): Generator<KeyWait, void, number> {
    for (let k = 0; ; k++) {
      const u = peek(list + k);
      readAll(u);
      const loss = 256 * peek(words + 2 * k) + peek(words + 1 + 2 * k);
      const line = k > 15 ? k - 16 : k;
      if (sc) at(5 + line, 3);
      name(u, 0, s, 0, 0);
      if (sc) {
        sc.print(' ');
        if (loss === 0) sc.print('NO LOSSES');
        else if (troops > 0) {
          sc.print('LOST ');
          sc.num(loss);
          sc.print('  ');
        } else {
          sc.inverse();
          sc.print('ELIM');
          sc.normal();
        }
      }
      if (k === 15 || k === count - 1) {
        if (sc) {
          at(22, 3);
          sc.print('PRESS <SPACE> TO CONTINUE');
          sc.cr();
        }
        for (;;) {
          const key = yield { kind: 'space', screen };
          if (key === SPACE) break;
        }
        clearFrame();
      }
      if (k === 15 && count > 16) heading(s);
      if (k + 1 > count - 1) break;
    }
  }
  let s = 1 - atk();
  heading(s);
  yield* losses(s, defCount, TU + 252, NA + 320, 'defender losses');
  s = atk();
  heading(s);
  yield* losses(s, attCount, TU + 299, NA + 380, 'attacker losses');

  // Step 11: the end.
  if (sc) sc.poke(9, 6);
  if (again !== 0) {
    clearFrame();
    ctx.say?.(AGAIN);
    if (sc) {
      at(12, 3);
      sc.inverse();
      sc.print(AGAIN);
      sc.cr();
    }
    shortPause();
  }
  if (sc) {
    sc.home();
    sc.call(3528);
  }
  return Module.Combat;
};
