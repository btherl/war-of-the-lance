// Module J, the sea battles, written from docs/rules/naval.md: the Maelstrom acting on the fleets
// in it and beside it (ENTER MAELSTROM? for a human side not moving), the moving side's fleets
// drawing enemy fleets into battle (the adjacent ones, and patrols up to four squares away, which
// sail up unless hemmed in), each battle fought round by round (the strengths, the odds, the
// hits, the losses of the fleets and of what they carry), fog, withdrawal and pursuit, the other
// side's fleets sent back, both sides' losses shown, and then F or, for a human side that asks,
// D. J reads its DATA (the menus' labels) from its own file. It has no polls. Without a screen
// every screen action, pause and menu drawing is skipped and each frame is a write of 39 to
// $FCA7; the draws, the map routines, the state writes, `say` and the waits are the same.
//
// J's values are the original's variables: one of each, kept from step to step and set by
// whatever unit or step last set it (the doc's "Sides, and the values J keeps"), so they are
// plain variables of the module here, read and written by its helpers.

import type { FileSource, ModuleStart, ScreenApi } from '../../engine/api';
import { fac, pack } from '../../engine/applesoft/fac';
import { ApplesoftFloat } from '../../engine/applesoft/float';
import { fixed } from '../../engine/fixes';
import { drawBox, Module, tileCode } from '../../engine/rules/context';
import type { Keys, KeyWait } from '../../engine/rules/context';
import { COUNTRY_DATA, COUNTRY_INDEX, MG, NA, SL, TU, UD, UN } from '../../engine/state/block';
import type { Side } from '../../engine/state/units';
import { compiledData } from '../../original/compiled';
import { mapRoutines } from '../map/routines';

const SPACE = 32;
/** The eight move keys: the arrows and J, K, M, I. Any one switches a two-item menu. */
const MOVE_KEYS = new Set([8, 21, 10, 11, 74, 75, 77, 73]);

/** The address of array k of unit u (u 255 is the next array's unit 0). */
const arr = (k: number, u: number): number => MG + 255 * k + u;

const PLAYER_TITLES = ['HIGHLORD PLAYER', 'WHITESTONE PLAYER'] as const;
const FOG = 'FOG ROLLS IN. BATTLE OVER.';
const ENEMY_WITHDRAWING = 'ENEMY SHIPS WITHDRAWING FROM BATTLE';

// ---- The formulas (FAC chains as docs/rules/naval.md writes them) ---------------------------

/** strengthBase = 55 + (15 × quality − fatigue ÷ 2), stored. */
export const strengthBaseOf = (quality: number, fatigue: number): number =>
  fac(2).divInto(fatigue).subFrom(15 * quality).add(55).st();

/** str = t × (strengthBase ÷ 100), stored. */
export const strengthOf = (t: number, base: number): number => fac(100).divInto(base).mul(t).st();

/** A side's sum: FAC = str; sum + FAC; stored. */
export const addStrength = (sum: number, str: number): number => fac(str).add(sum).st();

/** n × (6 ÷ 5), stored (the hits compare with the FAC unrounded instead: `exceedsSixFifths`). */
export const sixFifths = (n: number): number => fac(5).divInto(6).mul(n).st();

/**
 * n > of × (6 ÷ 5) as the original decides it (step 6.4): FAC = 5; 6 ÷ FAC; of × FAC, not stored,
 * then FCOMP of n against the FAC as it stands. FCOMP compares the exponent and the first three
 * mantissa bytes as they are (then the last byte, less one when the FAC's rounding byte is $80 or
 * more); n is above the FAC when its bytes are the greater, so a FAC just under a whole number
 * (30 ÷ 25: $EF $FF $FF $FF, rounding byte $D8) is below it.
 */
export const exceedsSixFifths = (n: number, of: number): boolean => {
  const fp = new ApplesoftFloat();
  fp.movfm(pack(5));
  fp.fdiv(pack(6));
  fp.fmult(pack(of));
  const z = fp.z;
  const mem = pack(n);
  const facBytes = [z[0x9d]!, z[0x9e]! | 0x80, z[0x9f]!, z[0xa0]!];
  const memBytes = [mem[0], mem[1] | 0x80, mem[2], mem[3]];
  for (let i = 0; i < 4; i++) if (memBytes[i] !== facBytes[i]) return memBytes[i]! > facBytes[i]!;
  // Equal as far as the third mantissa byte: n's last mantissa byte is 0 (a count of ships), so it
  // is never above the FAC's, with or without the rounding byte's one.
  return false;
};

/** The odds' ratio: 100 × INT(Sm ÷ So), or with `sea-odds` 100 × (Sm ÷ So); stored. */
export const oddsRatio = (sm: number, so: number, unrounded: boolean): number =>
  unrounded ? fac(so).divInto(sm).mul(100).st() : fac(so).divInto(sm).int().mul(100).st();

/** The Maelstrom's damage: INT(t × (keep ÷ 10)). */
export const keptShips = (t: number, keep: number): number => fac(10).divInto(keep).mul(t).int().st();

/** pct = INT(100 × (H ÷ t)). */
export const hitPercent = (h: number, t: number): number => fac(t).divInto(h).mul(100).int().st();

/** The troops aboard: lost = INT(t × (pct ÷ 300)). */
export const cargoLoss = (t: number, pct: number): number => fac(300).divInto(pct).mul(t).int().st();

/** OP = INT(OP × (2 ÷ 3)). */
export const twoThirds = (op: number): number => fac(3).divInto(2).mul(op).int().st();

/** hitsM = 1 + INT(hitsM × (dealt ÷ hitsO)). */
export const scaledHits = (hitsM: number, dealt: number, hitsO: number): number =>
  fac(hitsO).divInto(dealt).mul(hitsM).int().add(1).st();

/** A computer's limit: So × (tenths ÷ 10), stored. */
export const withdrawLimit = (so: number, tenths: number): number => fac(10).divInto(tenths).mul(so).st();

/** k × RND, stored (RND drawn into the FAC). */
export const timesRnd = (r: number, k: number): number => fac(r).mul(k).st();

/** INT(k × RND) (exact either way). */
const intTimes = (r: number, k: number): number => fac(r).mul(k).int().st();

// ---- The module -----------------------------------------------------------------------------

export const seaBattles: ModuleStart = function* seaBattles(ctx): Keys {
  const st = ctx.state;
  const scr: ScreenApi | undefined = ctx.screen;
  const tables = ctx.tables;
  const peek = (a: number): number => st.peek(a);
  const poke = (a: number, v: number): void => st.poke(a, v);

  // ---- 1.1 The DATA (ctx.files is called unchecked), then the pages ----
  const data = compiledData((ctx.files as FileSource)('J'));
  const label = (i: number): string => data[i]!;
  const pages = mapRoutines.pages(ctx.strayRead);

  // ---- The values J keeps ----
  let s = 0;
  let j = 0;
  let u = 0;
  let t = 0;
  let quality = 0;
  let item = 0;
  let OP = 0;
  let onPatrol = 0;
  let moved = 0;
  let carrying = 0;
  let patrol = 0;
  let nation = 0;
  let race = 0;
  let fatigue = 0;
  let ordinal = 0;
  let type = 0;
  let owner = 0;
  let tx = 0;
  let ty = 0;
  /** cur, the current square. */
  let cx = 0;
  let cy = 0;
  /** look, the square looked at. */
  let lx = 0;
  let ly = 0;
  let tile = 0;
  let terrain = 0;
  let country = 0;
  let ok = 0;
  let n = 0;
  let listSide = 0;
  let bx = 0;
  let by = 0;
  let base = 0;
  let k = 0;
  let cargoCount = 0;
  let cargoLast = 0;
  let choice = 0;
  let hitsO = 0;
  let hitsM = 0;
  let dealt = 0;
  let withdrew = 0;
  let endKind = 0;
  /** lastHit. */
  let lastX = 0;
  let lastY = 0;
  /**
   * from, the interception's measuring point and the square directions are taken towards: the
   * battle square at step 3.7, each patrol's own square at step 3.8.6, the retreating fleet's.
   */
  let fromX = 0;
  let fromY = 0;
  let e = 0;
  /** The strength's results: str, and the fleet's ships. */
  let str = 0;
  let shipsOf = 0;

  // ---- A unit's fields ----
  const readTroops = (v: number) => {
    const a1 = peek(arr(1, v));
    t = peek(arr(0, v)) + 256 * Math.floor(a1 / 128);
    quality = Math.floor((a1 % 128) / 15);
    item = (a1 % 128) - 15 * quality;
  };
  const readOP = (v: number) => {
    const a2 = peek(arr(2, v));
    onPatrol = Math.floor(a2 / 128);
    moved = Math.floor((a2 % 128) / 64);
    OP = a2 % 64;
  };
  const readNation = (v: number) => {
    const a3 = peek(arr(3, v));
    carrying = Math.floor(a3 / 128);
    patrol = Math.floor((a3 % 128) / 32);
    nation = a3 % 32;
    race = peek(arr(4, v)) % 32;
  };
  const readType = (v: number) => {
    const a6 = peek(arr(6, v));
    type = Math.floor(a6 / 3);
    owner = a6 - 3 * type;
  };
  const readFatigue = (v: number) => {
    const a5 = peek(arr(5, v));
    fatigue = Math.floor(a5 / 10);
    ordinal = a5 - 10 * fatigue;
    readType(v);
  };
  const readTargets = (v: number) => {
    tx = peek(arr(8, v));
    ty = peek(arr(9, v));
  };
  const slotUnit = (slot: number, side: number) => peek(SL + slot + 180 * side);
  const slotSquare = (slot: number, side: number): [number, number] => {
    const a = UD + 4 * (slot + 180 * side);
    return [peek(a), peek(a + 1)];
  };
  /** cur = slot j's square of side s (naval.md, Terms: squares). */
  const curToSlot = () => {
    [cx, cy] = slotSquare(j, s);
  };
  const readAll = (v: number) => {
    readTroops(v);
    readOP(v);
    readNation(v);
    readFatigue(v);
    readTargets(v);
    curToSlot();
  };
  const writeTroops = (v: number) => {
    poke(arr(0, v), t % 256);
    poke(arr(1, v), 128 * Math.floor(t / 256) + 15 * quality + item * (t > 0 ? 1 : 0));
  };
  const writeTroopsKeepingItem = (v: number) => {
    poke(arr(0, v), t % 256);
    poke(arr(1, v), item + (128 * Math.floor(t / 256) + 15 * quality));
  };
  const isComputer = (side: number) => peek(UN + 20 + side) === 1;

  // ---- Squares ----
  const offMap = (x: number, y: number) => x < 0 || x > tables.maxX || y < 0 || y > tables.maxY;
  const neighbour = (x: number, y: number, d: number): [number, number] =>
    [x + peek(TU + 687 + d) - 1, y + peek(TU + 695 + d) - 1];
  /** "Directions past 8": 0 becomes 8, −1 to −3 become 9 to 11. */
  const wrap = (d: number) => {
    if (d > 8) d = d - 8;
    if (d < 1) d = 8 - d;
    return d;
  };
  const terrainOf = (x: number, y: number) => {
    tile = tileCode(st, x, y);
    terrain = peek(TU + 94 + tile);
  };
  const distance = (x1: number, y1: number, x2: number, y2: number) => Math.max(Math.abs(x1 - x2), Math.abs(y1 - y2));
  /** The direction from cur towards from (naval.md, Terms: squares). */
  const directionTowards = (): number => {
    const dx = Math.abs(cx - fromX);
    const dy = Math.abs(cy - fromY);
    const south = fromY > cy ? 1 : 0;
    const west = fromX < cx ? 1 : 0;
    const diagonal = () => (fromX > cx ? 2 + 2 * south : 8 - 2 * south);
    if (distance(cx, cy, fromX, fromY) === 1) {
      if (dx === 0) return 1 + 4 * south;
      if (dy === 0) return 3 + 4 * west;
      return diagonal();
    }
    if (dy > 2 * dx) return 1 + 4 * south;
    if (dx > 2 * dy) return 3 + 4 * west;
    return diagonal();
  };

  /** Listing look (naval.md, Terms: listing a square): UN+0 … UN+n − 1, n (at most 11) and listSide. */
  const listLook = () => {
    pages.square(mapRoutines.unitsInSquare(st, tables, lx & 255, ly & 255));
    n = 0;
    if (offMap(lx, ly)) return;
    for (let i = 0; pages.p08[128 + i]! < 255 && i < 11; i++) {
      poke(UN + i, pages.p08[128 + i]!);
      n = i + 1;
    }
    listSide = pages.p08[0]!;
  };

  /** The zone test at look for side q (naval.md, Terms: the zone test). */
  const zoneTest = (q: Side): number => {
    const z = mapRoutines.zoneOfControl(st, tables, q, lx, ly);
    pages.zoc(z);
    return z.total !== 0 ? 1 : 0;
  };

  /** The country of look (naval.md, Terms: the water test): country, and the lookup's working values base and k. */
  const countryOfLook = () => {
    let p = COUNTRY_DATA + peek(COUNTRY_INDEX + lx) + (lx > 39 ? 255 : 0);
    let covered = 0;
    for (;;) {
      const b = peek(p);
      p = p + 1;
      const runLength = Math.floor(b / 32);
      const code = b - runLength * 32;
      covered = 1 + (covered + runLength) + (code === 30 ? 15 : 0);
      base = code === 30 ? 27 : code;
      k = covered;
      if (code === 31) {
        country = 27;
        return;
      }
      if (ly < covered) {
        country = code === 30 ? 27 : code;
        return;
      }
    }
  };

  /** The water test at look (naval.md, Terms: the water test). */
  const waterTest = () => {
    terrainOf(lx, ly);
    countryOfLook();
    ok = terrain === 7 || (terrain > 8 && terrain < 13) || tile < 21 ? 1 : 0;
    if (terrain === 12 || (country === 27 && (terrain === 7 || terrain === 9 || terrain === 17))) ok = 0;
  };

  /** Look listed: no unit of the other side than s, at most 9 units, and water. */
  const freeWater = (): boolean => {
    listLook();
    if (n > 9 || (n > 0 && listSide !== s)) return false;
    waterTest();
    return ok === 1;
  };

  /** Water next to cur (naval.md, Terms: water next to a square) towards dir; or entered after the listing, look already set. */
  const waterNext = (dir: number, atList: boolean): boolean => {
    for (let wt = 0; wt < 8; wt++) {
      if (!(atList && wt === 0)) {
        const d = wrap(dir + Math.floor((wt + 1) / 2) * (2 * (wt % 2) - 1));
        [lx, ly] = neighbour(cx, cy, d);
        if (offMap(lx, ly)) continue;
      }
      if (freeWater()) return true;
    }
    return false;
  };

  /** The cargo scan of fleet w (naval.md, Terms: the cargo scan). */
  const cargoScan = (w: number) => {
    scr?.work(3500000);
    cargoLast = 255;
    cargoCount = 0;
    for (let a = 0; a <= 254; a++) {
      u = a;
      readNation(a);
      if (carrying === 0 || peek(arr(8, a)) !== w) continue;
      readType(a);
      if (!(type < 2 || type > 6)) continue;
      poke(TU + 262 + cargoCount, a);
      cargoCount = cargoCount + 1;
      cargoLast = a;
    }
    u = w;
    readNation(w);
    readType(w);
  };

  // ---- The screen's pieces (each called with a screen only) ----
  const at = (row: number, col: number) => {
    scr!.vtab(row);
    scr!.htab(col);
  };
  const word = (i: number) => {
    scr!.poke(0, i);
    scr!.poke(44, 83);
    scr!.poke(45, 222);
    scr!.call(3537);
  };
  const nationName = (i: number) => {
    scr!.poke(0, i);
    scr!.poke(44, 133);
    scr!.poke(45, 228);
    scr!.call(3537);
  };
  /** The name of unit v (naval.md, Terms: the screen's pieces), from the fields J holds. */
  const unitName = (v: number) => {
    nationName(nation);
    scr!.print(' ');
    if (type === 7) {
      word(77 + peek(TU + 384 + (v - 219)));
    } else {
      const r = race === 11 ? 10 : race;
      word(ordinal + 20);
      if (r < 22) {
        scr!.print(' ');
        word(r + 30);
      }
    }
    scr!.print(' ');
    word(type + 8);
  };
  const blankRow = (r: number) => {
    at(r, 1);
    scr!.spc(37);
    at(r, 1);
  };
  const frame = () => {
    if (!scr) {
      drawBox(st, 39);
      return;
    }
    scr.home();
    scr.call(3528);
    scr.boxAt(0, 0, 39, 23);
  };
  const heading = (q: number) => {
    if (!scr) return;
    at(3, 3);
    scr.inverse();
    word(q);
    scr.print(' COMBAT UNITS:');
    scr.cr();
    scr.normal();
  };
  const pause = () => {
    if (!scr) return;
    scr.normal();
    scr.delay(1000 + 500 * peek(UN + 30));
  };
  const cursorAtCur = () => {
    if (!scr) return;
    scr.poke(8, cx);
    scr.poke(9, cy);
    scr.call(3492);
  };
  const centreAtCur = () => {
    if (!scr) return;
    scr.poke(8, cx);
    scr.poke(9, cy);
    scr.call(3534);
    cursorAtCur();
  };
  const mapScreenAfresh = () => {
    if (!scr) return;
    scr.home();
    scr.call(3528);
    scr.poke(3225, 1);
    scr.poke(801, 0);
    scr.poke(798, 0);
    scr.poke(837, 255);
    scr.poke(843, 255);
    centreAtCur();
  };
  const elimText = () => {
    scr!.print(' ');
    scr!.inverse();
    scr!.print('ELIM');
    scr!.normal();
  };
  function* pressSpace(): Generator<KeyWait, void, number> {
    if (scr) {
      at(22, 3);
      scr.print('PRESS <SPACE> TO CONTINUE');
      scr.cr();
    }
    for (;;) {
      const key = yield { kind: 'space', screen: 'naval losses' };
      if (key === SPACE) return;
    }
  }
  const leave = (next: number): number => {
    if (scr) {
      scr.home();
      scr.call(3528);
    }
    return next;
  };

  // ---- Placing and removing (CALL 3471, 3474) ----
  const remove = (q: Side, slot: number, x: number, y: number, square: boolean) => {
    const [x0, y0] = slotSquare(slot, q);
    mapRoutines.removeUnit(st, tables, q, slot);
    if (!scr) return;
    scr.poke(8, x);
    scr.poke(9, y);
    scr.poke(251, q);
    scr.poke(235, slot);
    scr.map.changedSquare(x0, y0);
    if (square) scr.call(3531);
  };
  const place = (q: Side, slot: number, x: number, y: number) => {
    const [x0, y0] = slotSquare(slot, q);
    const free = x0 === 255 && y0 === 255;
    mapRoutines.placeUnit(st, tables, q, slot, x, y);
    if (!scr) return;
    scr.poke(8, x);
    scr.poke(9, y);
    scr.poke(251, q);
    scr.poke(235, slot);
    if (free && x <= tables.maxX && y <= tables.maxY) scr.map.changedSquare();
    scr.call(3531);
  };

  // ---- The two-item menus (naval.md, Terms: the two-item menus): choice is the option selected ----
  function* menu(title: string, options: readonly string[], draw: (i: number) => void, side: Side, square?: [number, number]): Generator<KeyWait, void, number> {
    if (scr) {
      for (let i = 0; i < 2; i++) {
        if (i === choice) scr.inverse();
        draw(i);
      }
    }
    for (;;) {
      const wait: KeyWait = square
        ? { kind: 'menu', title, options, selected: choice, at: [square[0], square[1]], side }
        : { kind: 'menu', title, options, selected: choice, side };
      const key = yield wait;
      if (key === SPACE) return;
      if (!MOVE_KEYS.has(key)) continue;
      const old = choice;
      choice = 1 - choice;
      if (scr) {
        draw(old);
        scr.inverse();
        draw(choice);
      }
    }
  }

  // ---- The draws ----
  const maelstromDraw = () => {
    ctx.rndKey?.('maelstrom', peek(TU), peek(TU + 1), u);
    return ctx.rnd();
  };
  const navalDraw = () => {
    ctx.rndKey?.('naval', peek(TU), peek(TU + 1), bx, by);
    return ctx.rnd();
  };

  // ---- Eliminating a unit (naval.md, Terms: eliminating a unit) ----
  const marks = (v: number) => {
    poke(arr(3, v), nation + 32 * patrol);
    poke(arr(8, v), 63);
    if (type === 7) {
      const a = TU + 508 + (v - 219);
      poke(a, (peek(a) % 10) + 60);
    }
  };
  const eliminateOnMap = (v: number) => {
    if (cx !== 255 && j !== 255) {
      remove(owner as Side, j, cx, cy, false);
      poke(SL + j + 180 * owner, 255);
      poke(arr(7, v), 255);
    }
    marks(v);
  };

  /** Adding a loss of unit v to list li (naval.md, Terms: the losses lists). */
  const addLoss = (loss: number, v: number, li: number) => {
    const list = NA + 230 + 120 * li;
    for (let i = 0; i <= 39; i++) {
      const b = peek(list + 3 * i);
      if (b === v || b === 255) {
        e = i;
        break;
      }
    }
    const a = list + 3 * e;
    const total = loss + (256 * peek(a + 1) + peek(a + 2));
    poke(a, v);
    poke(a + 1, Math.floor(total / 256));
    poke(a + 2, total - 256 * Math.floor(total / 256));
  };

  // ---- 1. The start ----
  cx = 35;
  cy = 24;
  poke(UN + 29, 0);
  mapScreenAfresh();
  const m = peek(TU + 1) as Side;
  const o = (1 - m) as Side;

  /** The moved marks cleared (step 10.4). */
  const clearMoved = () => {
    for (u = 0; u <= 254; u++) {
      if (peek(arr(7, u)) < 255) {
        readOP(u);
        poke(arr(2, u), OP + 128 * onPatrol);
      }
    }
  };

  /** A fleet's strength (naval.md, Terms: a fleet's strength) for the side s J holds: str and shipsOf. */
  const strength = (w: number) => {
    u = w;
    readTroops(w);
    shipsOf = t;
    readFatigue(w);
    str = strengthOf(t, strengthBaseOf(quality, fatigue));
    fatigue = fatigue + 2 + 2 * (s === m ? 1 : 0);
    if (fatigue > 24) fatigue = 24;
    poke(arr(5, w), ordinal + 10 * fatigue);
    readOP(w);
    OP = OP - Math.floor(5 / (1 + (s === o ? 1 : 0)));
    if (!(OP > 0)) OP = 0;
    poke(arr(2, w), OP + (128 * onPatrol + 64 * moved));
    j = peek(arr(7, w));
    curToSlot();
    lx = cx;
    ly = cy;
    terrainOf(lx, ly);
    if (terrain === 14) str = fac(2).mul(str).st();
    for (let a = 213; a <= 230; a++) {
      u = a;
      readNation(a);
      if (carrying === 0 || a === 228 || (a > 218 && a < 227)) continue;
      readTroops(a);
      if (peek(arr(8, a)) !== w) continue;
      const sum = fac(50 * (a < 219 ? 1 : 0)).add(str).st();
      str = fac(10 * quality * (a > 218 ? 1 : 0)).add(sum).st();
    }
    u = 231;
    cursorAtCur();
  };

  /** The pick (naval.md, step 7) of side s from the list at `list`: false for no fleet. */
  const pick = (list: number, size: number): boolean => {
    let picks = 0;
    for (;;) {
      const i = intTimes(navalDraw(), size);
      const w = peek(list + i);
      picks = picks + 1;
      if (w === 255) {
        if (picks > 9) return false;
        continue;
      }
      u = w;
      j = peek(arr(7, w));
      readAll(w);
      if (type !== 2 || t === 0) continue;
      return true;
    }
  };

  // ---- 2. The Maelstrom ----

  /** The roll (step 2.8), for fleet u (slot j, side s, at cur). */
  const roll = () => {
    const r = timesRnd(maelstromDraw(), 100);
    if (r < 40) return;
    if (r < 60) {
      const w = u;
      cargoScan(w);
      readTroops(w);
      const keep = fac(maelstromDraw()).mul(4).add(5).int().st();
      t = keptShips(t, keep);
      writeTroopsKeepingItem(w);
      const damage = (v: number) => {
        readTroops(v);
        if (t >= 10) {
          t = keptShips(t, keep);
          writeTroopsKeepingItem(v);
        }
      };
      if (fixed(ctx, 'maelstrom-cargo')) {
        for (let i = 0; i < cargoCount; i++) damage(peek(TU + 262 + i));
      } else {
        for (let i = 0; i <= cargoCount; i++) damage(peek(TU + 252 + i));
      }
      return;
    }
    cx = 59;
    cy = 17;
    const heading = 1 + intTimes(maelstromDraw(), 8);
    do {
      let d = heading + (intTimes(maelstromDraw(), 3) - 1);
      if (d < 1) d = 8;
      if (d > 8) d = 1;
      [lx, ly] = neighbour(cx, cy, d);
      terrainOf(lx, ly);
      cx = lx;
      cy = ly;
    } while (terrain === 12);
    curToSlot();
    remove(s as Side, j, cx, cy, true);
    place(s as Side, j, lx, ly);
    cx = lx;
    cy = ly;
  };

  /** One slot of the Maelstrom's loop (steps 2.1–2.7). */
  function* maelstromSlot(): Generator<KeyWait, void, number> {
    curToSlot();
    if (cx === 255) return;
    u = slotUnit(j, s);
    readType(u);
    if (type !== 2) return;
    readNation(u);
    if (patrol === 2) {
      patrol = 0;
      poke(arr(3, u), nation + 128 * carrying);
    }
    lx = cx;
    ly = cy;
    terrainOf(lx, ly);
    if (terrain !== 12) {
      if (s === peek(TU + 1)) return;
      let found = false;
      for (let d = 1; d <= 8; d++) {
        [lx, ly] = neighbour(cx, cy, d);
        if (offMap(lx, ly)) continue;
        terrainOf(lx, ly);
        if (terrain === 12) {
          found = true;
          break;
        }
      }
      if (!found) return;
      choice = 0;
      if (isComputer(s)) return;
      scr?.call(3549);
      readAll(u);
      if (scr) {
        centreAtCur();
        at(21, 1);
        unitName(u);
        at(23, 1);
        scr.print('ENTER MAELSTROM? ');
      }
      yield* menu('ENTER MAELSTROM?', ['NO', 'YES'], (i) => {
        at(23, 18 + 4 * i);
        word(6 + i);
        scr!.normal();
      }, s as Side);
      if (choice === 0) return;
    }
    // 2.7 It suffers.
    centreAtCur();
    roll();
    scr?.call(3549);
  }

  for (s = 0; s <= 1; s++) {
    const limit = peek(TU + 332 + s);
    // The slot counter is e's variable (the losses lists' entry index).
    for (e = 0; ; ) {
      j = e;
      yield* maelstromSlot();
      e = e + 1;
      if (e > limit) break;
    }
  }

  // ---- 3. Interception ----
  let q = 0;
  let b = 0;
  let joined = 0;

  /** Each enemy the search found (step 3.8), the h-th. */
  const enemy = (h: number) => {
    j = pages.read(2304 + h)!;
    [cx, cy] = slotSquare(j, o);
    // dist from the measuring point: the battle square until a patrol of this search reaches 3.8.6.
    const dist = distance(cx, cy, fromX, fromY);
    if (dist > 4) return;
    const v = peek(SL + 180 * o + j);
    u = v;
    readType(v);
    if (type !== 2) return;
    readNation(v);
    if (dist > 1 && patrol === 0) return;
    if (dist > 1) {
      lx = cx;
      ly = cy;
      if (zoneTest(o) === 1) {
        let beside = 0;
        const around = fixed(ctx, 'patrol-hemmed');
        for (let dd = 1; dd <= 8; dd++) {
          [lx, ly] = neighbour(cx, cy, around ? dd : -14);
          if (offMap(lx, ly)) continue;
          listLook();
          if (n === 0 || listSide === o) continue;
          for (let i = 0; i < n; i++) {
            const w = peek(SL + 180 * listSide + peek(UN + i));
            readType(w);
            beside = beside + (type === 2 ? 1 : 0);
          }
        }
        u = v;
        j = peek(arr(7, v));
        if (beside > 0) return;
      }
    }
    if (dist === 1) {
      joined = 1;
      [cx, cy] = slotSquare(j, o);
      readTargets(v);
      poke(arr(8, v), cx);
      poke(arr(9, v), cy);
      centreAtCur();
      return;
    }
    // A patrol sails up (naval.md, step 3), dist 0, 2, 3 or 4: from its own square, kept whether or not it
    // finds water.
    [cx, cy] = slotSquare(j, o);
    fromX = cx;
    fromY = cy;
    cx = bx;
    cy = by;
    if (!waterNext(directionTowards(), false)) return;
    joined = 1;
    [cx, cy] = slotSquare(j, o);
    readTargets(v);
    poke(arr(8, v), cx);
    poke(arr(9, v), cy);
    remove(o, j, cx, cy, true);
    cx = lx;
    cy = ly;
    centreAtCur();
    place(o, j, lx, ly);
  };

  /** One pass of the interception loop (steps 3.1–3.8), for slot k. */
  const intercept = () => {
    s = m;
    j = k;
    curToSlot();
    if (cx === 255) return;
    // 3.2 The unit, read where the original reads it (the stray read `interception`).
    const a = (base + j) & 65535;
    const intended = peek(SL + 180 * m + j);
    if (a >= 0xd000) u = peek(a);
    else if (ctx.strayRead) u = ctx.usrRead ? ctx.usrRead(a) : ctx.strayRead(a);
    else u = intended;
    if (a < 0xd000 && ctx.strayRead && ctx.strayImpact) {
      const fleetness = (v: number) => (Math.floor(peek(arr(6, v)) / 3) === 2 ? 'fleet' : 'no fleet');
      ctx.strayImpact(`J intercept (intended ${fleetness(intended)}, original ${fleetness(u)})`, u !== intended);
    }
    readType(u);
    if (type !== 2) return;
    for (let i = 0; i < q; i++) {
      if (peek(TU + 6 + 2 * i) === cx && peek(TU + 7 + 2 * i) === cy) return;
    }
    poke(TU + 252 + b, u);
    b = b + 1;
    if (q < 20) {
      poke(TU + 6 + 2 * q, cx);
      poke(TU + 7 + 2 * q, cy);
      q = q + 1;
    }
    // 3.6 The search (naval.md, Terms: the search).
    pages.search(mapRoutines.searchUnits(st, tables, {
      originSlot: j, originSide: m, targetSide: o, x: cx, y: cy,
      budget: 99, facing: 0, arcTest: 128, range: 8, defaultHeight: 5, stopAtFirst: 0,
    }));
    const searchCount = pages.read(2304)!;
    if (searchCount === 0) return;
    bx = cx;
    by = cy;
    fromX = cx;
    fromY = cy;
    s = o;
    for (let h = 1; h <= searchCount; h++) enemy(h);
  };

  base = SL + 180 * m;
  const kLimit = peek(TU + 332 + m);
  // A water test overwrites k (and base): the loop goes on from the value it leaves.
  for (k = 0; ; ) {
    intercept();
    k = k + 1;
    if (k > kLimit) break;
  }

  if (joined === 0) {
    scr?.poke(9, 6);
    clearMoved();
    return leave(Module.Combat);
  }

  // ---- 4–9. The battles ----
  // The battle's values, kept to its end.
  let r = 0;
  let fm = 0;
  let fo = 0;
  let Sm = 0;
  let So = 0;
  let Nm = 0;
  let No = 0;

  /** A side's losses (step 7, parts 1–9) for the picked fleet w (u = w). */
  function* sideLosses(w: number, moving: boolean): Generator<KeyWait, void, number> {
    const li = moving ? 1 : 0;
    const H = moving ? hitsM : hitsO;
    let D = moving ? hitsM : dealt;
    let pct = hitPercent(H, t);
    const before = t;
    t = t - H;
    if (t < 1) {
      D = before;
      t = 0;
      pct = 400;
    }
    if (moving) {
      hitsM = D;
      Nm = Nm - D;
    } else {
      dealt = D;
      No = No - D;
    }
    writeTroops(w);
    if (scr) {
      if (moving) blankRow(24);
      blankRow(23);
      unitName(w);
      if (t > 0) {
        scr.print(' LOST ');
        scr.num(D);
      }
    }
    addLoss(D, w, li);
    let sunk = 0;
    if (t === 0) {
      if (scr) elimText();
      eliminateOnMap(u);
      sunk = 1;
    }
    cargoScan(w);
    if (cargoCount === 0 || cargoLast === 255) return;
    const count = cargoCount;
    for (let i = 0; i < count; i++) {
      const v = peek(TU + 262 + i);
      u = v;
      readAll(v);
      if (type < 2 || type === 8) {
        let lost = cargoLoss(t, pct);
        const had = t;
        t = t - lost;
        if (t < 1 || sunk === 1) {
          lost = had;
          t = 0;
        }
        writeTroops(v);
        if (scr) {
          blankRow(24);
          unitName(v);
        }
        addLoss(lost, v, li);
        if (scr) {
          if (t > 0) {
            scr.print(' LOST ');
            scr.num(lost);
          }
          if (t === 0) elimText();
        }
        if (t === 0) marks(v);
      } else {
        const survive = (sunk === 0 ? 1 : 0) & (timesRnd(navalDraw(), 100) < 94 + quality / 2 ? 1 : 0);
        if (!survive) {
          const loss = t;
          t = 0;
          writeTroops(v);
          if (scr) {
            blankRow(24);
            unitName(v);
            scr.print(' KILLED');
          }
          marks(v);
          pause();
          addLoss(loss, v, li);
        }
      }
      if (i + 1 < count) pause();
    }
    cargoScan(w);
    if (cargoCount === 0) poke(arr(3, w), nation + 32 * patrol);
    pause();
  }

  /** The retreat (naval.md, step 9) of the fleet at slot j of side o (s is o), away from (bx, by): rt. */
  const retreat = (): number => {
    curToSlot();
    fromX = cx;
    fromY = cy;
    cx = bx;
    cy = by;
    const dir = directionTowards();
    curToSlot();
    let best = dir;
    let rt = 0;
    let d = dir;
    let phase = 1;
    for (;;) {
      [lx, ly] = neighbour(cx, cy, d);
      if (!offMap(lx, ly) && freeWater()) {
        cx = lx;
        cy = ly;
        if (phase === 2) {
          waterNext(d, true);
          return rt;
        }
        phase = 2;
        rt = 0;
        best = d;
        continue;
      }
      rt = rt + 1;
      if (rt > 7) return rt;
      d = wrap(best + Math.floor((rt + 1) / 2) * (2 * (rt % 2) - 1));
    }
  };

  /** Side p's choice (step 8.6). */
  function* sideChoice(p: Side): Generator<KeyWait, void, number> {
    if (isComputer(p)) {
      choice = 0;
      s = peek(TU + 1);
      const tenths = fac(navalDraw()).mul(6).add(7).int().st();
      const limit = withdrawLimit(So, tenths);
      if ((peek(TU + 1) === p && Sm < limit) || (peek(TU + 1) !== p && Sm > limit)) choice = 1;
    } else {
      if (scr) {
        scr.inverse();
        at(21, 1);
        word(p);
        scr.print(' PLAYER:');
        scr.cr();
        scr.normal();
      }
      yield* menu(PLAYER_TITLES[p], [label(0), label(1)], (i) => {
        at(23, 1 + 17 * i);
        scr!.print(label(i));
        scr!.cr();
        scr!.normal();
      }, p, [bx, by]);
    }
    poke(UN + 10 + p, choice);
  }

  /** Steps 5 to 8, round after round: false when it goes back to step 4.1, true for step 9. */
  function* battle(): Generator<KeyWait, boolean, number> {
    for (;;) {
      // ---- 5. A round: the fleets ----
      lx = cx;
      ly = cy;
      listLook();
      if (n === 0) return false;
      bx = cx;
      by = cy;
      fm = 0;
      for (let i = 0; i < n; i++) {
        const w = peek(SL + 180 * m + pages.p08[128 + i]!);
        u = w;
        readType(w);
        if (type === 2) {
          poke(TU + 299 + fm, w);
          fm = fm + 1;
        }
      }
      if (fm === 0) return false;
      fo = 0;
      for (let d = 1; d <= 8; d++) {
        [lx, ly] = neighbour(cx, cy, d);
        if (offMap(lx, ly)) continue;
        listLook();
        if (n === 0 || listSide === m) continue;
        for (let i = 0; i < n; i++) {
          const w = peek(SL + 180 * o + peek(UN + i));
          u = w;
          readType(w);
          if (type === 2) {
            poke(TU + 6 + fo, w);
            fo = fo + 1;
          }
        }
      }
      if (fo === 0) return false;
      if (scr) {
        scr.poke(8, bx);
        scr.poke(9, by);
        scr.call(3534);
      }
      Sm = 1;
      So = 1;
      Nm = 0;
      No = 0;
      s = m;
      for (let i = 0; i < fm; i++) {
        strength(peek(TU + 299 + i));
        Sm = addStrength(Sm, str);
        Nm = Nm + shipsOf;
      }
      s = o;
      if (Nm === 0) return false;
      for (let i = 0; i < fo; i++) {
        strength(peek(TU + 6 + i));
        So = addStrength(So, str);
        No = No + shipsOf;
      }
      s = m;
      if (No === 0) return false;

      // ---- 6. The screen, the odds and the hits ----
      ctx.say?.(`COMBAT ROUND: ${r + 1}`);
      if (scr) {
        scr.call(3549);
        at(21, 1);
        scr.print('COMBAT ROUND: ');
        scr.num(r + 1);
        scr.cr();
        at(22, 1);
        scr.print('FLEETS: ');
        word(m);
        scr.print(':');
        scr.num(Nm);
        scr.print('  ');
        word(o);
        scr.print(':');
        scr.num(No);
        scr.cr();
      }
      let cls: number;
      if (Sm > fac(4).mul(So).st()) cls = 7;
      else {
        const ratio = oddsRatio(Sm, So, fixed(ctx, 'sea-odds'));
        cls = 1 + (ratio > 15 ? 1 : 0) + (ratio > 30 ? 1 : 0) + (ratio > 60 ? 1 : 0) + (ratio > 139 ? 1 : 0)
          + (ratio > 199 ? 1 : 0) + (ratio > 299 ? 1 : 0);
      }
      const hitBase = fac(10).divInto(Nm).add(1).int().st();
      const more = exceedsSixFifths(Nm, No) ? 1 : 0;
      hitsO = hitBase + (more === 1 && cls < 6 ? 1 : 0) + (cls - 4) * (cls > 4 ? 1 : 0) + intTimes(navalDraw(), 2);
      const moreM = exceedsSixFifths(No, Nm) ? 1 : 0;
      const baseM = fixed(ctx, 'sea-hits') ? fac(10).divInto(No).add(1).int().st() : hitBase;
      hitsM = baseM + (moreM === 1 && cls > 1 ? 1 : 0) + (4 - cls) * (cls < 4 ? 1 : 0) + intTimes(navalDraw(), 2);
      if (hitsO >= No) {
        hitsO = No;
        hitsM = Math.floor(hitsO / 2);
      }
      if (hitsM >= Nm) {
        hitsM = Nm;
        hitsO = Math.floor(hitsM / 2);
      }
      hitsO = hitsO + 1;
      hitsM = hitsM + 1;
      dealt = hitsO;

      // ---- 7. The losses: the other side's, then the moving side's ----
      s = 1 - peek(TU + 1);
      if (pick(TU + 6, fo)) {
        lastX = cx;
        lastY = cy;
        yield* sideLosses(u, false);
      }
      s = peek(TU + 1);
      if (dealt < hitsO) hitsM = scaledHits(hitsM, dealt, hitsO);
      if (pick(TU + 299, fm)) yield* sideLosses(u, true);

      // ---- 8. After a round ----
      endKind = 0;
      if (Nm === 0 || No === 0) return true;
      r = r + 1;
      const nextRoll = timesRnd(navalDraw(), 10);
      if (r < 2 || (r < 3 && nextRoll < 5)) {
        cx = bx;
        cy = by;
        continue;
      }
      endKind = 1;
      const fogRoll = timesRnd(navalDraw(), 100);
      if (scr) {
        scr.call(3549);
        at(21, 1);
        scr.inverse();
      }
      if (fogRoll < 10) {
        ctx.say?.(FOG);
        if (scr) {
          scr.print(FOG);
          scr.cr();
          pause();
          scr.call(3549);
        }
        return true;
      }
      endKind = 2;
      choice = 0;
      scr?.call(3549);
      yield* sideChoice(0);
      yield* sideChoice(1);
      const hl = peek(UN + 10);
      const ws = peek(UN + 11);
      if (hl + ws === 2) return true;
      if (hl + ws === 0) {
        cx = bx;
        cy = by;
        continue;
      }
      // One withdrew: the side that stays (p) may pursue.
      const p = hl as Side;
      choice = 0;
      scr?.call(3549);
      if (!isComputer(p)) {
        ctx.say?.(ENEMY_WITHDRAWING);
        if (scr) {
          at(21, 1);
          scr.inverse();
          scr.print(ENEMY_WITHDRAWING);
          scr.cr();
          at(22, 1);
          word(p);
          scr.print(' PLAYER:');
          scr.normal();
        }
        yield* menu(PLAYER_TITLES[p], [label(2), label(3)], (i) => {
          at(24, 1 + 14 * i);
          scr!.print(label(2 + i));
          scr!.normal();
        }, p, [bx, by]);
      }
      const pursueRoll = timesRnd(navalDraw(), 100);
      if (choice === 1 || pursueRoll > 60) return true;
      cx = bx;
      cy = by;
    }
  }

  /** The losses screens of list li, for side q (step 9.4). */
  function* lossesScreens(q: number, li: number): Generator<KeyWait, void, number> {
    const list = NA + 230 + 120 * li;
    frame();
    heading(q);
    let shown = 0;
    for (e = 0; e <= 39; e++) {
      const v = peek(list + 3 * e);
      if (v === 255) {
        e = 41;
        break;
      }
      const loss = 256 * peek(list + 3 * e + 1) + peek(list + 3 * e + 2);
      u = v;
      readAll(v);
      const row = e > 15 ? 5 + e - 16 : 5 + e;
      shown = 1;
      if (scr) {
        at(row, 3);
        unitName(v);
        scr.print(' ');
        if (loss === 0) scr.print('NO LOSSES');
        else if (t > 0) {
          scr.print('LOST ');
          scr.num(loss);
          scr.print('  ');
        } else {
          scr.inverse();
          scr.print('ELIM');
          scr.normal();
        }
      }
      if (e === 15) {
        yield* pressSpace();
        shown = 0;
        if (peek(list + 3 * 16) < 255) {
          frame();
          heading(q);
        }
      }
    }
    if (shown === 1) yield* pressSpace();
  }

  /** OP = INT(OP × (2 ÷ 3)) for fleet w (steps 9.2, 9.3.2). */
  const thirdOff = (w: number) => {
    readOP(w);
    OP = twoThirds(OP);
    poke(arr(2, w), OP + (128 * onPatrol + 64 * moved));
  };

  for (;;) {
    // ---- 4. The next battle ----
    s = m;
    let found = false;
    for (let i = 0; ; ) {
      const v = peek(TU + 252 + i);
      if (v < 255) {
        u = v;
        poke(TU + 252 + i, 255);
        found = true;
        break;
      }
      i = i + 1;
      if (i > b - 1) break;
    }
    if (!found) break;
    for (let i = 0; i < 80; i++) {
      poke(NA + 230 + 3 * i, 255);
      poke(NA + 231 + 3 * i, 0);
      poke(NA + 232 + 3 * i, 0);
    }
    r = 0;
    j = peek(arr(7, u));
    [cx, cy] = slotSquare(j, m);
    if (j === 255 || cx === 255) continue;
    if (!(yield* battle())) continue;

    // ---- 9. After a battle ----
    if (endKind !== 1) {
      withdrew = (peek(UN + 10) === 1 && peek(TU + 1) === 1) || (peek(UN + 11) === 1 && peek(TU + 1) === 0) ? 1 : 0;
    }
    if (endKind !== 1 && withdrew === 0) {
      for (let i = 0; i < fm; i++) {
        const w = peek(TU + 299 + i);
        u = w;
        if (peek(arr(7, w)) !== 255) thirdOff(w);
      }
    }
    s = o;
    for (let i = 0; i < fo; i++) {
      const w = peek(TU + 6 + i);
      u = w;
      j = peek(arr(7, w));
      if (j === 255) continue;
      if (withdrew === 1) thirdOff(w);
      if (withdrew === 1 || endKind === 1) {
        readNation(w);
        poke(arr(3, w), nation + 128 * carrying);
      }
      [cx, cy] = slotSquare(j, o);
      readTargets(w);
      if (cx === tx && cy === ty) {
        // It fought where it stood: two squares back, away from the battle, or it stays.
        readAll(w);
        const rt = retreat();
        tx = lx;
        ty = ly;
        if (rt > 7) continue;
      }
      [cx, cy] = slotSquare(j, o);
      centreAtCur();
      remove(o, j, cx, cy, true);
      place(o, j, tx, ty);
    }
    yield* lossesScreens(1 - peek(TU + 1), 0);
    yield* lossesScreens(peek(TU + 1), 1);
    if (scr) {
      scr.home();
      scr.call(3528);
    }
    cx = lastX;
    cy = lastY;
    mapScreenAfresh();
  }

  // ---- 10. The end ----
  scr?.call(3549);
  choice = 0;
  if (isComputer(m)) {
    scr?.poke(9, 6);
    clearMoved();
    return leave(Module.Combat);
  }
  yield* menu('NAVAL COMBAT OVER', [label(4), label(5)], (i) => {
    at(21, 1 + 8 * i);
    scr!.print(label(4 + i));
    scr!.normal();
  }, m);
  scr?.poke(9, 6 - 2 * choice);
  if (choice === 1) return leave(Module.Movement);
  clearMoved();
  return leave(Module.Combat);
};
