// Module F, the battle orders, written from docs/rules/combat-setup.md: the next attacking stack
// and its target square found, both sides' units listed (with any cargo), the kender taunt and
// the surround, the strengths and the battle screen's fuzzed troop counts, the odds, both sides'
// orders (by menu, or from the computer, with the fixes `computer-retreat` and `dragon-fear`),
// DISPLAY BATTLE?, the side bonuses and the battle display's figures, then H. When no battle is
// left, the attacking side's targets are cleared, the turn passes to the other side, and F goes
// on to Q, B or D. F reads its DATA (the menus' labels) from its own file. Each of its waits has
// one poll. Without a screen every screen action and the pause are skipped, and each box is a
// write of its right column to $FCA7; the draws, the map routines, the state writes, `say` and
// the waits are the same.

import type { FileSource, ModuleStart, ScreenApi } from '../../engine/api';
import { fac } from '../../engine/applesoft/fac';
import { fixed } from '../../engine/fixes';
import { basicFor, drawBox, Module, pollRnd, tileCode } from '../../engine/rules/context';
import type { Keys, KeyWait } from '../../engine/rules/context';
import { MG, NA, RX, SL, TU, UD, UN } from '../../engine/state/block';
import type { Side } from '../../engine/state/units';
import { compiledData } from '../../original/compiled';
import { mapRoutines } from '../map/routines';

const SPACE = 32;

/** The address of array k of unit u. */
const arr = (k: number, u: number): number => MG + 255 * k + u;

/** The two messages. */
const KENDER = 'KENDER TAUNT SUCCESSFUL!';
const SURROUNDED = 'DEFENDER IS SURROUNDED!!';

/** The menus' options, as the waits give them. */
const ATTACKER_OPTIONS = ['RETREAT', 'LIGHT', 'HEAVY', 'ABORT', 'MAP'] as const;
const DEFENDER_OPTIONS = ['RETREAT', 'STAND', 'COUNTERATTACK', 'MAP'] as const;
const DRAGON_OPTIONS = ['DRAGON FEAR', 'ATTACK'] as const;
const NO_YES = ['NO', 'YES'] as const;
const ORDERS_TITLES = ['HIGHLORD ORDERS:', 'WHITESTONE ORDERS:'] as const;

// ---- The formulas (FAC chains as docs/rules/combat-setup.md writes them) ----------------------

/** A unit's strength s2 (combat-setup.md, step 6): troops × (1 + 149 × big), then × (f ÷ 100). */
export function strengthOf(troops: number, quality: number, fatigue: number, type: number): number {
  const s1 = fac(type === 5 || type === 9 ? 1 : 0).mul(149).add(1).mul(troops).st();
  const f = 100 - fatigue + 5 * quality;
  return fac(100).divInto(f).mul(s1).st();
}

/** A side's sum: FAC = the strength; then sum +; stored. */
export function sumInto(sum: number, strength: number): number {
  return fac(strength).add(sum).st();
}

/** def: FAC = 100; then factor ÷; then def ×; stored. */
export function scaleDef(def: number, factor: number): number {
  return fac(100).divInto(factor).mul(def).st();
}

/** The fuzz of a unit's troops with the draw r (combat-setup.md, step 6). */
export function fuzzTroops(troops: number, r: number): number {
  const a = fac(r).mul(6).add(7).st();
  return fac(10).divInto(a).mul(troops).add(1).int().st();
}

/** The odds (combat-setup.md, step 7): 100 when att is above 10 × def, else INT(10 × (att ÷ def)). */
export function oddsOf(att: number, def: number): number {
  const t = fac(def).mul(10).st();
  if (att > t) return 100;
  return fac(def).divInto(att).mul(10).int().st();
}

/** The surround's a (combat-setup.md, step 5): INT(20 × r) + 35, stored. */
export function surroundStrength(r: number): number {
  return fac(r).mul(20).int().add(35).st();
}

/** A leader's bonus (combat-setup.md, step 10): INT(rating × ((100 − 2 × fatigue) ÷ 100)). */
export function leaderBonus(rating: number, fatigue: number): number {
  const f = 100 - 2 * fatigue;
  return fac(100).divInto(f).mul(rating).int().st();
}

/** Adding to a bonus b (combat-setup.md, step 10) with type ty and item it; a leader's rating and fatigue. */
export function addBonusValue(b: number, ty: number, it: number, rating: number, fatigue: number): number {
  if (ty === 9) b = b + 30;
  if (ty === 5) b = b + 30;
  if (it > 0) b = b + 10 + (it === 7 ? 10 : 0) - (it === 4 && b > 19 ? 10 : 0);
  if (ty === 7) b = b + leaderBonus(rating, fatigue);
  if (b > 200) b = 200;
  return b;
}

/** "A new draw times 100, stored". */
const hundred = (r: number): number => fac(r).mul(100).st();

// ---- The module -----------------------------------------------------------------------------

interface Menu {
  title: string;
  options: readonly string[];
  start: number;
  step: number;
  side: Side;
  /** 'items' redraws the old item and the new; 'all' draws the whole menu again. */
  redraw: 'items' | 'all';
  before?: () => void;
  draw: (i: number) => void;
}

export const battleOrders: ModuleStart = function* battleOrders(ctx): Keys {
  const st = ctx.state;
  const s: ScreenApi | undefined = ctx.screen;
  const peek = (a: number): number => st.peek(a);
  const poke = (a: number, v: number): void => st.poke(a, v);

  // ---- 1. The start: the DATA (ctx.files is called unchecked) ----
  const data = compiledData((ctx.files as FileSource)('F'));
  const label = (i: number): string => data[i]!;

  // ---- Units, slots and squares ----
  const troopsOf = (u: number) => peek(arr(0, u)) + 256 * Math.floor(peek(arr(1, u)) / 128);
  const lowOf = (u: number) => {
    const a1 = peek(arr(1, u));
    return a1 - 128 * Math.floor(a1 / 128);
  };
  const qualityOf = (u: number) => Math.floor(lowOf(u) / 15);
  const itemOf = (u: number) => lowOf(u) - 15 * qualityOf(u);
  const movedOf = (u: number) => Math.floor((peek(arr(2, u)) % 128) / 64);
  const opOf = (u: number) => peek(arr(2, u)) % 64;
  const carryingOf = (u: number) => Math.floor(peek(arr(3, u)) / 128);
  const raceOf = (u: number) => peek(arr(4, u)) % 32;
  const fatigueOf = (u: number) => Math.floor(peek(arr(5, u)) / 10);
  const typeOf = (u: number) => Math.floor(peek(arr(6, u)) / 3);
  const markMoved = (u: number) => {
    const a2 = peek(arr(2, u));
    poke(arr(2, u), (a2 % 64) + 64 + 128 * Math.floor(a2 / 128));
  };
  const slotUnit = (k: number, d: number) => peek(SL + k + 180 * d);
  const squareOf = (k: number, d: number): [number, number] => {
    const a = UD + 4 * (k + 180 * d);
    return [peek(a), peek(a + 1)];
  };
  const offMap = (x: number, y: number) => x < 0 || x > ctx.tables.maxX || y < 0 || y > ctx.tables.maxY;
  const neighbour = (x: number, y: number, d: number): [number, number] =>
    [x + (peek(TU + 687 + d) - 1), y + (peek(TU + 695 + d) - 1)];
  const isComputer = (side: number) => peek(UN + 20 + side) === 1;

  /** The terrain of (x, y); the last one looked up is kept for step 11. */
  let lastTerrain = 0;
  const terrain = (x: number, y: number): number => {
    lastTerrain = peek(TU + 94 + tileCode(st, x, y));
    return lastTerrain;
  };

  /** Listing a square: its entries' slots into UN+0…. */
  const listSquare = (x: number, y: number) => {
    const list = mapRoutines.unitsInSquare(st, ctx.tables, x, y);
    list.forEach((e, i) => poke(UN + i, e.slot));
    return list;
  };

  /** Tunnels: the unit in slot k of side d may not attack (tx, ty). */
  const mayNotAttack = (k: number, d: number, tx: number, ty: number): boolean => {
    const [x, y] = squareOf(k, d);
    const from = terrain(x, y);
    const to = terrain(tx, ty);
    return (to === 15 && from !== 5 && from !== 6) || (to === 5 && from !== 15 && from !== 6)
      || (from === 15 && to !== 5 && to !== 6) || (from === 5 && to !== 15 && to !== 6);
  };

  const addToWord = (a: number, v: number) => {
    const t = v + 256 * peek(a) + peek(a + 1);
    const hi = Math.floor(t / 256);
    poke(a, hi);
    poke(a + 1, t - 256 * hi);
  };
  const troopWord = (side: number, type: number) => {
    const a = TU + 6 + 20 * side + 2 * type;
    return 256 * peek(a) + peek(a + 1);
  };

  // ---- The screen's pieces (each called with a screen only) ----
  const at = (row: number, col: number) => {
    s!.vtab(row);
    s!.htab(col);
  };
  const printWord = (n: number) => {
    s!.poke(0, n);
    s!.poke(44, 83);
    s!.poke(45, 222);
    s!.call(3537);
  };
  const blank21 = () => {
    at(21, 3);
    s!.spc(37);
  };
  const lineItem = (col: number, t: string) => {
    at(21, col);
    s!.print(t);
    s!.cr();
    s!.normal();
  };
  const heading = (side: number) => {
    at(19, 3);
    s!.inverse();
    printWord(side);
    s!.print(' ORDERS:');
    s!.normal();
    s!.print('    ');
    s!.cr();
  };
  const message = (text: string) => {
    ctx.say?.(text);
    if (!s) {
      drawBox(st, 39);
      drawBox(st, 32);
      return;
    }
    s.home();
    s.call(3528);
    s.boxAt(0, 0, 39, 23);
    s.boxAt(5, 9, 32, 13);
    at(12, 8);
    s.print(text);
    s.cr();
    s.mark(0x4ef7);
    s.delay(4000 + 500 * peek(UN + 30));
    s.home();
    s.call(3528);
  };

  /** A menu (combat-setup.md, The menus): its first drawing, then its waits; the selection chosen. */
  function* menu(m: Menu): Generator<KeyWait, number, number> {
    const c = m.options.length;
    let sel = m.start;
    const drawAll = () => {
      m.before?.();
      for (let i = 0; i < c; i++) {
        if (i === sel) s!.inverse();
        m.draw(i);
      }
    };
    if (s) drawAll();
    for (;;) {
      pollRnd(ctx);
      const k = yield { kind: 'menu', title: m.title, options: m.options, selected: sel, side: m.side };
      if (k === SPACE) return sel;
      const move = k === 8 || k === 74 ? 1 : k === 21 || k === 75 ? 2 : k === 10 || k === 77 ? 3 : k === 11 || k === 73 ? 4 : 0;
      if (move === 0) continue;
      let next = move === 1 ? sel - 1 : move === 2 ? sel + 1 : move === 3 ? sel + m.step : sel - m.step;
      if (next < 0) next = c + next;
      if (next >= c) next = next - c;
      const old = sel;
      sel = next;
      if (s) {
        if (m.redraw === 'items') {
          m.draw(old);
          s.inverse();
          m.draw(sel);
        } else drawAll();
      }
    }
  }

  // ---- The battle's values (the module's variables, kept across the battle loop) ----
  let attacker: Side = 0;
  let defender: Side = 1;
  let defCount = 0;
  let attCount = 0;
  let cargoCount = 0;
  let fliers = 0;
  let surrounded = 0;
  let kender = 0;
  let fast = 0;
  let targetX = 0;
  let targetY = 0;
  let fortClass = 0;
  let fortified = 0;
  let att = 0;
  let def = 0;
  let noFuzzAtt = 0;
  let noFleet = 0;
  let noDisplay = 0;
  let onlyLeaders = 0;
  let odds = 0;
  let defTroops = 0;
  let attTroops = 0;
  let attDragons = 0;

  /** Adding a transport's cargo (combat-setup.md, step 6). */
  const addCargo = (t: number, toDefenders: boolean) => {
    const found: number[] = [];
    for (let v = 0; v <= 254; v++) {
      const type = typeOf(v);
      if (carryingOf(v) === 1 && peek(arr(8, v)) === t && (type < 2 || type > 6)) {
        poke(TU + 272 + found.length, v);
        found.push(v);
      }
    }
    for (const v of found) {
      if (toDefenders) {
        poke(TU + 252 + defCount, v);
        defCount = defCount + 1;
        poke(NA + 560 + cargoCount, v);
        cargoCount = cargoCount + 1;
      } else {
        poke(TU + 299 + attCount, v);
        attCount = attCount + 1;
        poke(NA + 590 + cargoCount, v);
        cargoCount = cargoCount + 1;
        markMoved(v);
      }
    }
  };

  /** The unit's strength (combat-setup.md, step 6), with its fuzz and its troop word. */
  const strength = (u: number, side: number): number => {
    let troops = troopsOf(u);
    const type = typeOf(u);
    const s2 = strengthOf(troops, qualityOf(u), fatigueOf(u), type);
    if (type !== 7 && type !== 9) onlyLeaders = 0;
    if ((type < 6 && type !== 2) || type === 8) {
      troops = fuzzTroops(troops, ctx.rnd());
      noFuzzAtt = 0;
    }
    if (type === 2 || type === 6) noFleet = 0;
    addToWord(TU + 6 + 20 * side + 2 * type, troops);
    return s2;
  };

  /** Adding to the bonus of role r (combat-setup.md, step 10). */
  const addBonus = (r: number, ty: number, it: number, u: number) => {
    const b = peek(UN + 18 + r);
    const rating = ty === 7 ? peek(TU + 289 + u) % 10 : 0;
    const fatigue = ty === 7 ? fatigueOf(u) : 0;
    poke(UN + 18 + r, addBonusValue(b, ty, it, rating, fatigue));
  };

  /** 8.2: a human side's battle screen. */
  const battleScreen = (side: number) => {
    if (!s) {
      drawBox(st, 39);
      return;
    }
    s.home();
    s.call(3528);
    s.boxAt(0, 0, 39, 23);
    s.boxAt(0, 2, 39, 2);
    s.boxAt(0, 16, 39, 16);
    at(2, 3);
    s.print('HIGHLORD UNITS');
    s.cr();
    at(2, 22);
    s.print('WHITESTONE UNITS');
    s.cr();
    for (const i of [0, 1]) {
      at(5, 3 + 19 * i);
      s.print('UNIT TYPE:');
      at(5, 14 + 19 * i);
      s.print('AMOUNT:');
      s.cr();
    }
    s.normal();
    at(6, 3);
    s.print('-'.repeat(37));
    s.cr();
    for (let t = 0; t <= 9; t++) {
      for (const k of [0, 1]) {
        at(7 + t, 3 + 19 * k);
        printWord(8 + t);
        at(7 + t, 14 + 19 * k);
        s.num(troopWord(k, t));
        s.cr();
      }
    }
    heading(side);
  };

  /** 8.2: a human side's order. */
  function* humanOrder(role: number, side: Side): Generator<KeyWait, number, number> {
    const cols = role === 1 ? [3, 12, 19, 26, 33] : [3, 12, 19, 34];
    for (;;) {
      battleScreen(side);
      const order = yield* menu({
        title: ORDERS_TITLES[side]!,
        options: role === 1 ? ATTACKER_OPTIONS : DEFENDER_OPTIONS,
        start: role === 1 ? 2 : 1,
        step: role === 1 ? 5 : 4,
        side,
        redraw: 'items',
        draw: (i) => lineItem(cols[i]!, label(i + 2 + 4 * role)),
      });
      if (order < 3 || (role === 1 && order === 3)) return order;
      // MAP.
      poke(UN + 12 + role, order);
      if (s) {
        s.home();
        s.call(3528);
        s.poke(3225, 1);
        s.poke(801, 0);
        s.poke(798, 0);
        s.poke(837, 255);
        s.poke(843, 255);
        s.poke(8, targetX);
        s.poke(9, targetY);
        s.call(3534);
        s.call(3492);
        basicFor(0, attCount - 1, (i) => {
          const u = peek(TU + 299 + i);
          const [x, y] = squareOf(peek(arr(7, u)), peek(TU + 1));
          s.poke(8, x);
          s.poke(9, y);
          s.call(3492);
        });
        at(22, 8);
        s.inverse();
        s.print('PRESS <SPACE> TO CONTINUE');
        s.normal();
      }
      for (;;) {
        pollRnd(ctx);
        const k = yield { kind: 'space', screen: 'map' };
        if (k === SPACE) break;
      }
      if (s) {
        s.home();
        s.call(3528);
      }
    }
  }

  /** 8.3: the computer's order. */
  const computerOrder = (role: number): number => {
    let order: number;
    if (role === 1) {
      order = 1 + (odds > 10 ? 1 : 0) + 2 * (odds < 7 && fortified === 0 ? 1 : 0);
      const big = defTroops > 200 || (def > 200 && defTroops > 100) ? 1 : 0;
      if (attTroops < 50 && big === 1 && attDragons > 0 && targetX === 48 && targetY === 38) order = 3;
      const r = hundred(ctx.rnd());
      if (fortified > 0 && attTroops < 50 && attDragons > 0 && attDragons < 18 && big === 1 && r > 20) order = 3;
    } else {
      const strategy = peek(RX + 51);
      if (odds < 5 && strategy > 0) order = 2;
      else if (fortified > 0 || odds < 25 - 5 * strategy) order = 1;
      else {
        const fix = fixed(ctx, 'computer-retreat');
        const side = peek(TU + 1);
        let free = false;
        for (let d = 1; d <= 8; d++) {
          const [x, y] = fix
            ? neighbour(targetX, targetY, d)
            : [targetX + peek(TU + 672) - 1, targetY + peek(TU + 680) - 1];
          if (offMap(x, y)) continue;
          const t = terrain(x, y);
          const list = listSquare(x, y);
          if (list.length > 0 && (list[0]!.side === side || 2 < list.length + defCount)) continue;
          if (t === 3 || t === 7 || t === 10 || t === 11 || t === 12 || t > 18) continue;
          free = true;
          break;
        }
        order = free ? 0 : 1;
      }
    }
    if (role === 1 && surrounded === 1 && order < 3) message(SURROUNDED);
    return order;
  };

  /** 8.4: the computer's dragons. */
  const computerDragons = (role: number): number => {
    if (role === 0) {
      const fix = fixed(ctx, 'dragon-fear');
      const draw = ctx.rnd();
      const r = fix ? hundred(draw) : draw;
      return r > 75 - 25 * (defTroops > 100 ? 1 : 0) ? 1 : 0;
    }
    const r = hundred(ctx.rnd());
    return fortified > 0 || (attTroops > 150 && r > 70 + odds) ? 1 : 0;
  };

  // ---- 1. The start's screen ----
  if (s) {
    s.home();
    s.call(3528);
  }

  battles: for (;;) {
    // ---- 2. Finding a battle ----
    for (let i = 0; i <= 9; i++) poke(UN + 10 + i, 0);
    for (let i = 0; i <= 59; i++) poke(NA + 560 + i, 255);
    attacker = peek(TU + 1) as Side;
    defender = (1 - attacker) as Side;
    defCount = 0;
    fliers = 0;
    surrounded = 0;
    let found = false;
    basicFor(0, peek(TU + 332 + attacker), (k) => {
      const u = slotUnit(k, attacker);
      if (u === 255) return;
      if (peek(arr(9, u)) === 63) return;
      if (movedOf(u) === 1) return;
      const type = typeOf(u);
      if (type === 7 || type === 9) return;
      const [x, y] = squareOf(k, attacker);
      if (Math.max(Math.abs(x - peek(arr(8, u))), Math.abs(y - peek(arr(9, u)))) > 1) return;
      if (mayNotAttack(k, attacker, peek(arr(8, u)), peek(arr(9, u)))) return;
      const list = listSquare(peek(arr(8, u)), peek(arr(9, u)));
      if (list.length === 0 || list[0]!.side === attacker) return;
      if (type === 3 || type === 4 || type === 5) fliers = fliers + 1;
      cargoCount = 0;
      kender = 0;
      let lastType = 0;
      for (const e of list) {
        const d = slotUnit(e.slot, defender);
        poke(TU + 252 + defCount, d);
        defCount = defCount + 1;
        targetX = peek(arr(8, u));
        targetY = peek(arr(9, u));
        const dType = typeOf(d);
        if (carryingOf(d) === 1 && (dType === 2 || dType === 3 || dType === 4 || dType === 6)) addCargo(d, true);
        if (raceOf(d) === 14) kender = kender + 1;
        lastType = dType;
      }
      if (defCount > 0 && lastType === 6 && fliers === 0) defCount = 0;
      if (defCount > 0) {
        found = true;
        return 'break';
      }
    });
    if (!found) break;
    ctx.rndKey?.('battle', peek(TU), attacker, targetX, targetY);

    // ---- 3. The kender taunt ----
    const kr = hundred(ctx.rnd());
    if (kender === 0 || kr > 50) kender = 0;
    else {
      message(KENDER);
      kender = 1;
    }

    // ---- 4. The attackers ----
    attCount = 0;
    cargoCount = 0;
    fast = 0;
    for (let d = 1; d <= 8; d++) {
      const [x, y] = neighbour(targetX, targetY, d);
      if (offMap(x, y)) continue;
      const list = listSquare(x, y);
      if (list.length === 0 || list[0]!.side !== attacker) continue;
      for (const e of list) {
        const u = slotUnit(e.slot, attacker);
        if (movedOf(u) === 1) continue;
        if (peek(arr(8, u)) !== targetX || peek(arr(9, u)) !== targetY) continue;
        if (mayNotAttack(e.slot, attacker, targetX, targetY)) continue;
        poke(TU + 299 + attCount, u);
        attCount = attCount + 1;
        markMoved(u);
        const type = typeOf(u);
        const big = type > 1 && type !== 8 ? 1 : 0;
        if (opOf(u) > 3 + 9 * big) fast = fast + 1;
        if (carryingOf(u) === 1 && (type === 2 || type === 3 || type === 4 || type === 6)) addCargo(u, false);
      }
      if (kender === 1 && attCount > 0) break;
    }

    // ---- 5. Surrounded? ----
    poke(TU + 632, 100);
    const tt = terrain(targetX, targetY);
    fortClass = tt === 9 || tt === 18 ? 1 : tt === 14 || tt === 15 || tt === 16 ? 2 : 0;
    let count = 0;
    for (let d = 1; d <= 8; d++) {
      const [x, y] = neighbour(targetX, targetY, d);
      if (offMap(x, y)) {
        count = count + 1;
        continue;
      }
      const list = listSquare(x, y);
      if (mapRoutines.zoneOfControl(st, ctx.tables, defender, x, y).total !== 0) count = count + 1;
      if (list.length > 0 && list[0]!.side === defender) {
        count = 0;
        break;
      }
    }
    if (count >= 8) {
      const a = surroundStrength(ctx.rnd());
      const v = a + (15 * fortClass - 2 * fast);
      poke(TU + 632, Math.abs(v));
      surrounded = 1;
    }

    // ---- 6. The strengths and the battle screen's counts ----
    fortified = fortClass;
    const factor = (fortClass + 1) * peek(TU + 632);
    att = 1;
    def = 1;
    for (let i = 6; i <= 45; i++) poke(TU + i, 0);
    noFuzzAtt = 1;
    noFleet = 1;
    basicFor(0, defCount - 1, (i) => {
      def = sumInto(def, strength(peek(TU + 252 + i), defender));
    });
    noDisplay = noFuzzAtt;
    def = scaleDef(def, factor);
    noFuzzAtt = 1;
    onlyLeaders = 1;
    basicFor(0, attCount - 1, (i) => {
      att = sumInto(att, strength(peek(TU + 299 + i), attacker));
    });
    if (noFleet === 0 || noFuzzAtt === 1 || noDisplay === 1) noDisplay = 1;
    if (onlyLeaders === 1) continue battles;

    // ---- 7. The totals and the odds ----
    defTroops = troopWord(defender, 0) + troopWord(defender, 1) + troopWord(defender, 8);
    attTroops = troopWord(attacker, 0) + troopWord(attacker, 1) + troopWord(attacker, 8);
    attDragons = troopWord(attacker, 5);
    odds = oddsOf(att, def);

    // ---- 8. The orders ----
    for (let i = 200; i <= 319; i++) poke(NA + i, 255);
    for (const role of [1, 0]) {
      const side = (role === 1 ? attacker : defender) as Side;
      if (role === 1 && surrounded === 1 && peek(UN + 20 + side) === 0) message(SURROUNDED);
      const order = isComputer(side) ? computerOrder(role) : yield* humanOrder(role, side);
      poke(UN + 12 + role, order);
      if (role === 1 && order === 3) continue battles;
      if (order < 3 && peek(TU + 17 + 20 * side) !== 0) {
        let dragons: number;
        if (isComputer(side)) dragons = computerDragons(role);
        else {
          dragons = yield* menu({
            title: ORDERS_TITLES[side]!,
            options: DRAGON_OPTIONS,
            start: 0,
            step: 2,
            side,
            redraw: 'all',
            before: blank21,
            draw: (i) => lineItem(3 + 13 * i, label(i)),
          });
        }
        poke(UN + 10 + role, dragons);
        if (dragons === 1) addBonus(role, 5, 0, 0);
      }
      if (role === 1) {
        if (isComputer(side)) poke(TU + 2, 1);
        else {
          if (s) {
            blank21();
            at(21, 3);
            s.print('ADVANCE?');
          }
          const advance = yield* menu({
            title: 'ADVANCE?',
            options: NO_YES,
            start: 1,
            step: 2,
            side: attacker,
            redraw: 'all',
            draw: (i) => lineItem(13 + 3 * i, label(11 + i)),
          });
          poke(TU + 2, advance);
        }
      }
    }

    // ---- 9. DISPLAY BATTLE? ----
    let display = 0;
    if (noDisplay === 0) {
      const h = (isComputer(peek(TU + 1)) ? defender : attacker) as Side;
      if (s) {
        heading(h);
        blank21();
        at(21, 3);
        s.print('DISPLAY BATTLE?');
      }
      display = yield* menu({
        title: 'DISPLAY BATTLE?',
        options: NO_YES,
        start: 0,
        step: 2,
        side: h,
        redraw: 'all',
        draw: (i) => lineItem(20 + 3 * i, label(11 + i)),
      });
    }
    poke(TU + 633, 1 - display);
    if (s) {
      s.home();
      s.call(3528);
    }

    // ---- 10. The side bonuses ----
    for (const r of [0, 1]) {
      const list = r === 0 ? TU + 252 : TU + 299;
      const n = r === 0 ? defCount : attCount;
      let shown = 0;
      basicFor(0, n - 1, (i) => {
        const u = peek(list + i);
        const type = typeOf(u);
        const it = type === 2 ? 0 : itemOf(u);
        if ((it >= 3 && it <= 8) || it === 13) addBonus(r, type, it, u);
        if (type === 7 || type === 9) addBonus(r, type, 0, u);
        if (peek(TU + 633) === 1 || (type !== 7 && type !== 9)) {
          poke(NA + 200 + 30 * r + shown, u);
          shown = shown + 1;
        }
      });
      poke(UN + 16 + r, shown);
    }

    // ---- 11. The battle display's figures ----
    if (display === 1) {
      const t = lastTerrain;
      const fortTerrain = t === 5 || t === 6 || t === 9 || t === 14 || t === 15 || t === 16 || t === 18;
      for (const r of [0, 1]) {
        let filled = 0;
        let left = peek(UN + 16 + r);
        const list = NA + 200 + 30 * r;
        let total = 7 + 8 * (left > 3 ? 1 : 0) + 3 * (left > 6 ? 1 : 0) + 6 * (left > 9 ? 1 : 0) + 6 * (left > 12 ? 1 : 0);
        if (fortTerrain) {
          if (r === 0) total = 7 - (t === 9 ? 1 : 0);
          else total = 7 + 8 * (left > 6 ? 1 : 0) + 9 * (left > 14 ? 1 : 0) + 6 * (left > 22 ? 1 : 0);
        }
        poke(UN + 14 + r, total);
        basicFor(0, left - 1, (p) => {
          const u = peek(list + p);
          let share = Math.floor(total / left);
          const tr = troopsOf(u);
          if (tr < share) {
            total = tr + (total - share);
            poke(UN + 14 + r, tr + (peek(UN + 14 + r) - share));
            share = tr;
          }
          basicFor(1, share, () => {
            poke(list + 300 + filled, 0);
            poke(list + 60 + filled, u);
            filled = filled + 1;
            total = total - 1;
          });
          left = left - 1;
        });
      }
      for (let i = 500; i <= 559; i++) poke(NA + i, 255);
    }

    // ---- 12. To H ----
    poke(UN + 16, defCount);
    poke(UN + 17, attCount);
    return Module.Battle;
  }

  // ---- 13. No battle left: the end of the phase ----
  ctx.rndKey?.('combat end', peek(TU), attacker);
  const side = peek(TU + 1);
  basicFor(0, peek(TU + 332 + side), (k) => {
    const [x] = squareOf(k, side);
    if (x === 255) return;
    const u = slotUnit(k, side);
    if (peek(arr(9, 0) + u) < 62) poke(arr(9, 0) + u, 63);
  });
  const next = 1 - peek(TU + 1);
  poke(TU + 1, next);
  if (next === peek(UN + 23)) return Module.NextTurn;
  if (peek(UN + 20 + next) === 1) return Module.ComputerTurn;
  return Module.Movement;
};
