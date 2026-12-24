// Module H, the land battle, written from docs/rules/combat.md (Part 2): both sides added up,
// gnome technology rolled, each unit's strength and the odds worked out, the battle's losses and
// each unit's share, who retreats, the retreats, the advance and any attack again; then the losses
// screens (the text results) or the battle display's bytes, and back to F or on to I. H reads its
// DATA (the unit types' names) from its own file. Its only waits are the losses screens', each
// with one poll. Without a screen every screen action and pause is skipped, and each clear frame
// is a write of 39 to $FCA7; the draws, the map routines, the state writes, `say` and the waits
// are the same. The fixes `attacker-losses`, `dig-in`, `dragon-losses`, `orb` and `retreat` are
// asked where the doc says.

import type { FileSource, ModuleStart, ScreenApi } from '../../engine/api';
import { fac } from '../../engine/applesoft/fac';
import { fixed } from '../../engine/fixes';
import { basicFor, drawBox, Module, pollRnd, tileCode } from '../../engine/rules/context';
import type { Keys, KeyWait } from '../../engine/rules/context';
import { MG, NA, SL, TU, UD, UN } from '../../engine/state/block';
import type { Side } from '../../engine/state/units';
import { compiledData } from '../../original/compiled';
import { mapRoutines } from '../map/routines';

const SPACE = 32;

/** The address of array k of unit u. */
const arr = (k: number, u: number): number => MG + 255 * k + u;

/** The battle display's map number by terrain and side (step 9, text 0). */
const CODES = 'AABBCCDDEEFFGHAABBIJAAAAAAOOKLPQMNAAKLRRAA';

/** A side's totals (step 2). */
export interface Totals {
  units: number;
  troops: number;
  big: number;
  dragons: number;
  lances: number;
  fliers: number;
  fleets: number;
  orbs: number;
}

const noTotals = (): Totals => ({ units: 0, troops: 0, big: 0, dragons: 0, lances: 0, fliers: 0, fleets: 0, orbs: 0 });

const yes = (b: boolean): number => (b ? 1 : 0);

// ---- The formulas (FAC chains as docs/rules/combat.md writes them) ---------------------------

/** "A new draw times 100, stored". */
const hundred = (r: number): number => fac(r).mul(100).st();

/** A side's strength (4.2, 4.5): FAC = 100; then (100 + bonus) ÷; then sum ×; INT; stored. */
export function sideStrength(sum: number, bonus: number): number {
  return fac(100).divInto(100 + bonus).mul(sum).int().st();
}

/** Whether the attacker's fifth is above the defender (4.6). */
function fifthAbove(att: number, def: number): boolean {
  return fac(5).divInto(att).st() > def;
}

/** The odds (4.6, 4.7): 500, or INT(100 × att ÷ def) and at least 50. */
export function oddsOf(att: number, def: number): number {
  if (fifthAbove(att, def)) return 500;
  const odds = fac(def).divInto(att).mul(100).int().st();
  return odds < 50 ? 50 : odds;
}

/** What one unit's strength depends on, from step 5 of "u's strength" on. */
export interface StrengthInput {
  role: number;
  side: number;
  type: number;
  troops: number;
  quality: number;
  item: number;
  fatigue: number;
  op: number;
  fort: number;
  race: number;
  /** The unit's own square's terrain (0 with no square). */
  terrain: number;
  tileAtUnit: number;
  defTerrain: number;
  /** The byte UN+28. */
  event: number;
  /** The byte UN+12. */
  defPosture: number;
  /** The byte UN+22. */
  level: number;
  gnome: number;
  /** The byte TU+632. */
  surround: number;
  /** The enemy side's lances (attLances for role 0, defLances for role 1). */
  enemyLances: number;
  /** The fix `dig-in`. */
  digIn: boolean;
}

/** u's strength, steps 5–18 (combat.md, Part 2, step 4). */
export function unitStrength(p: StrengthInput): number {
  const { role, side, type, troops, quality, item, defTerrain: dt, terrain } = p;
  // 5.
  const d = 1 + yes(type === 3 || type === 4);
  let s = fac(d).divInto(quality).mul(troops).st();
  // 6.
  if (type === 5) {
    s = fac(100).mul(troops).st();
    if (p.enemyLances === 0) s = fac(100).mul(troops).add(s).st();
  }
  // 7.
  s = fac(100).divInto(100 - 4 * p.fatigue).mul(s).st();
  // 8.
  if (role === 1 && p.op === 0) s = fac(5).divInto(4).mul(s).st();
  // 9.
  const e = p.event;
  if (!(e < 9 || e === 10 - side || e === 12 - side)) s = fac(10).divInto(8 + 4 * yes(e < 11)).mul(s).st();
  // 10.
  if (role === 0) {
    let bonus = 30 * yes(dt === 1) + 150 * yes(dt === 5 || dt === 9 || dt === 14 || dt === 18) + 200 * yes(dt === 16);
    bonus = bonus + 300 * yes(dt === 15) + 50 * yes(dt === 4 || dt === 6) + 30 * yes(dt === 2 || dt === 3);
    if (bonus > 50 && (p.defPosture === 0 || p.defPosture === 2)) bonus = fac(2).divInto(bonus).st();
    const b = fac(bonus).add(100).st();
    s = fac(100).divInto(b).mul(s).st();
  }
  // 11.
  const tunnel = yes(dt === 5 || dt === 15 || terrain === 5 || terrain === 15);
  if ((type === 3 || type === 4 || type === 5 || type === 6) && tunnel === 0) s = fac(10).divInto(11).mul(s).st();
  if (type === 1 && tunnel === 0) s = fac(10).divInto(11).mul(s).st();
  // 12.
  if (type !== 2 && (item === 8 || item === 9 || item === 10)) s = fac(2).mul(s).st();
  // 13.
  if (role === 0) {
    s = p.digIn ? fac(10).divInto(10 + 3 * p.fort).mul(s).st() : fac(10).divInto(10 + 3 * p.fort).add(s).st();
  }
  // 14.
  if (p.gnome > 0 && side === 1 && (type < 2 || type === 8)) s = fac(2).divInto(p.gnome).mul(s).st();
  // 15.
  if (role === 0) s = fac(100).divInto(p.surround).mul(s).st();
  // 16.
  if ((p.race === 9 || p.race === 12) && dt === 3) s = fac(10).divInto(12).mul(s).st();
  if ((p.race === 13 || p.race === 14) && dt === 2) s = fac(10).divInto(13).mul(s).st();
  // 17.
  if (side === 0) s = fac(10).divInto(7 + p.level).mul(s).st();
  if (side === 1) s = fac(10).divInto(13 - p.level).mul(s).st();
  // 18.
  if (role === 1) {
    if (terrain === 7) s = fac(2).divInto(s).st();
    if (terrain === 8) s = fac(10).divInto(7).mul(s).st();
    const t = p.tileAtUnit;
    const k = yes(t === 19 || t === 20) + 2 * yes(t === 21 || t === 22);
    if (k > 0) s = fac(10).divInto(3 + 2 * k).mul(s).st();
    if (type === 5 && (dt === 9 || dt === 14 || dt === 15 || dt === 16 || dt === 18)) s = fac(10).divInto(7).mul(s).st();
  }
  return s;
}

/** What step 5 reads. */
export interface LossInput {
  def: Totals;
  att: Totals;
  /** The bytes UN+10 … UN+13 when step 5 reads them. */
  un10: number;
  un11: number;
  un12: number;
  un13: number;
  odds: number;
  winter: number;
  eventScale: number;
  /** The fixes `attacker-losses` and `dragon-losses`. */
  attackerFix: boolean;
  dragonFix: boolean;
}

/** Step 5.2: how many of the six minimal-loss tests hold. */
export function minimalCount(p: LossInput): number {
  const { def, att } = p;
  let m = 0;
  if (Math.abs(def.dragons - def.troops) < 10 && def.dragons > 0 && (p.un10 === 0 || p.un12 === 0)) m++;
  if (Math.abs(att.dragons - att.troops) < 10 && att.dragons > 0 && (p.un11 === 0 || p.un13 === 0)) m++;
  if (Math.abs(def.fleets - def.troops) < 20 && def.fleets > 0 && att.fliers === 0) m++;
  if (Math.abs(att.fleets - att.troops) < 20 && att.fleets > 0 && def.fliers === 0) m++;
  if (Math.abs(def.fliers - def.troops) < 10 && def.fliers > 0 && att.fliers === 0 && p.un12 === 0) m++;
  if (Math.abs(att.fliers - att.troops) < 10 && att.fliers > 0 && def.fliers === 0 && p.un13 === 0) m++;
  return m;
}

/** Step 5.5: attLoss: FAC = 100; then roll ÷; then base ×; INT; stored. */
export function attackerBase(base: number, roll: number): number {
  return fac(100).divInto(roll).mul(base).int().st();
}

/** Step 5.7: attLoss: FAC = winter; then 100 ×; then 100 +; then pct ÷; then attLoss ×; stored. */
export function postureScale(attLoss: number, winter: number, pct: number): number {
  return fac(winter).mul(100).add(100).divInto(pct).mul(attLoss).st();
}

/** Step 5.8: attLoss: FAC = 10; then eventScale ÷; then attLoss ×; INT; stored. */
export function eventScaled(attLoss: number, eventScale: number): number {
  return fac(10).divInto(eventScale).mul(attLoss).int().st();
}

/** Step 5.9: b: FAC = 150; then odds ÷; then attLoss ×; INT; stored. */
export function defenderBase(attLoss: number, odds: number): number {
  return fac(150).divInto(odds).mul(attLoss).int().st();
}

/** Step 5: the battle's losses, with its draws (the roll, then one or two). */
export function battleLosses(p: LossInput, rnd: () => number): { attLoss: number; defLoss: number } {
  const { def, att } = p;
  const diff = att.troops - (p.attackerFix ? att.big : def.big);
  const size = fac(3).divInto(diff).subFrom(att.troops).st();
  const minimal = minimalCount(p);
  const roll = fac(rnd()).mul(10).add(20).int().st();
  const extra = 30 + 15 * att.dragons;
  const base = fac(yes(att.dragons > 0)).mul(extra).add(size).st();
  let attLoss = attackerBase(base, roll);
  const q = 3 * p.un12 + p.un13;
  let pct = 100 + 50 * yes(q === 8) - 60 * yes(q === 4) - 70 * yes(q === 2 || q === 6) - 80 * yes(q === 1)
    - 90 * yes(q === 3) - 95 * yes(q === 0);
  if (minimal > 0) pct = 1;
  attLoss = postureScale(attLoss, p.winter, pct);
  attLoss = eventScaled(attLoss, p.eventScale);
  const b = defenderBase(attLoss, p.odds);
  const g = p.dragonFix ? b : 0;
  let defLoss = b + 2 * def.dragons * yes(g < 99);
  const near = fac(10).subFrom(def.troops).st();
  if (defLoss >= near) {
    const quarter = fac(4).divInto(def.troops).st();
    const r = rnd();
    attLoss = fac(5).divInto(def.troops).mul(r).add(quarter).int().st();
    defLoss = def.troops;
  } else {
    const r = rnd();
    attLoss = fac(10).divInto(attLoss).mul(r).add(attLoss).int().st();
    const r2 = rnd();
    defLoss = fac(10).divInto(defLoss).mul(r2).add(defLoss).int().st();
  }
  return { attLoss, defLoss };
}

/** u's losses, step 2: loss: FAC = sideTroops; then troops ÷; then sideLoss ×; INT; stored. */
export function unitShare(sideLoss: number, troops: number, sideTroops: number): number {
  return fac(sideTroops).divInto(troops).mul(sideLoss).int().st();
}

/** A fleet's n (step 4.2): t: FAC = 175; then fl ÷; stored; n: FAC = 3; then dr ÷; then t +; stored. */
export function fleetN(fl: number, dr: number): number {
  const t = fac(175).divInto(fl).st();
  return fac(3).divInto(dr).add(t).st();
}

/** Any other unit (step 5.2): loss: FAC = 100; then (130 − 10 × quality) ÷; then loss ×; then t +; INT; stored. */
export function otherLoss(loss: number, quality: number, t: number): number {
  return fac(100).divInto(130 - 10 * quality).mul(loss).add(t).int().st();
}

/** Armour (step 5.4): loss: FAC = 10; then f ÷; then loss ×; then 1 +; INT; stored. */
export function armourLoss(loss: number, f: number): number {
  return fac(10).divInto(f).mul(loss).add(1).int().st();
}

/** A leader's or wizard's limit (step 7). */
export function leaderLimit(quality: number, wiped: number, doomed: number, type: number): number {
  let h = fac(2).divInto(quality).st();
  h = fac(wiped).mul(10).subFrom(h).st();
  return fac(doomed).mul(100).subFrom(h).add(87 + type).st();
}

/** A retreating unit (step 10): loss: FAC = 100; then (120 − 2 × quality − 50 × cavalry) ÷; then loss ×; INT; stored. */
export function retreatLoss(loss: number, quality: number, type: number): number {
  return fac(100).divInto(120 - 2 * quality - 50 * yes(type === 1)).mul(loss).int().st();
}

/** Experience (step 12): v: FAC = 6; then turn ÷; then 98 +; then r ×; stored. */
export function experienceValue(r: number, turn: number): number {
  return fac(6).divInto(turn).add(98).mul(r).st();
}

/** The dragon's risk (step 2), × 2/3 for a computer side. */
export function dragonRisk(risk: number, computer: boolean): number {
  return computer ? fac(3).divInto(2).mul(risk).st() : risk;
}

/** The dragon's limit (step 7): lim: FAC = risk; then 95 −; stored. */
export function dragonLimit(risk: number): number {
  return fac(risk).subFrom(95).st();
}

/** The duel's share (step 5): FAC = attDragons; then defDragons +; then ownDragons ÷; then 200 ×; stored. */
export function dragonShare(own: number, defDragons: number, attDragons: number): number {
  return fac(attDragons).add(defDragons).divInto(own).mul(200).st();
}

/** The defender's retreat share (7.5): FAC = defTroops; then defLoss ÷; then 160 ×; stored. */
export function retreatShare(defLoss: number, defTroops: number): number {
  return fac(defTroops).divInto(defLoss).mul(160).st();
}

/** Step 7.5's test, with r the draw times 100 and the fix `retreat`. */
export function defenderRetreats(defLoss: number, defTroops: number, r: number, fix: boolean): boolean {
  const h = fac(9).divInto(defTroops).st();
  const share = retreatShare(defLoss, defTroops);
  return defLoss > h && (fix ? r < share : r > share);
}

/** Step 7.6's test, with r the draw times 100. */
export function attackerRetreats(attLoss: number, attTroops: number, r: number): boolean {
  const half = fac(2).divInto(attTroops).st();
  const third = fac(3).divInto(attTroops).st();
  return attLoss > half || (attLoss > third && r > 70);
}

// ---- The module -----------------------------------------------------------------------------

export const landBattle: ModuleStart = function* landBattle(ctx): Keys {
  const st = ctx.state;
  const s: ScreenApi | undefined = ctx.screen;
  const peek = (a: number): number => st.peek(a);
  const poke = (a: number, v: number): void => st.poke(a, v);
  const word = (a: number): number => 256 * peek(a) + peek(a + 1);

  // ---- 1.1 The start, and the DATA (ctx.files is called unchecked) ----
  const turn = peek(TU);
  const winter = yes(turn % 5 === 0);
  const e0 = peek(UN + 28);
  const eventScale = 10 + (2 * yes(e0 === 7) - 3 * yes(e0 === 8));
  const data = compiledData((ctx.files as FileSource)('H'));
  const typeName = (t: number): string => (t <= 9 ? data[t] ?? '' : '');

  // ---- The unit's fields (carried over from unit to unit, as the original's variables) ----
  let troops = 0;
  let quality = 0;
  let item = 0;
  let onPatrol = 0;
  let op = 0;
  let carrying = 0;
  let patrol = 0;
  let nation = 0;
  let fort = 0;
  let race = 0;
  let fatigue = 0;
  let ordinal = 0;
  let type = 0;
  let owner = 0;
  let slot = 0;
  let x = 0;
  let y = 0;
  let side = 0;

  const readTroops = (u: number) => {
    const a1 = peek(arr(1, u));
    troops = peek(arr(0, u)) + 256 * Math.floor(a1 / 128);
    const low = a1 - 128 * Math.floor(a1 / 128);
    quality = Math.floor(low / 15);
    item = low - 15 * quality;
  };
  const readPatrol = (u: number) => {
    const a2 = peek(arr(2, u));
    onPatrol = Math.floor(a2 / 128);
    op = (a2 - 128 * onPatrol) % 64;
  };
  const readFort = (u: number) => {
    const a4 = peek(arr(4, u));
    fort = Math.floor(a4 / 32);
    race = a4 - 32 * fort;
  };
  const readCarrying = (u: number) => {
    const a3 = peek(arr(3, u));
    carrying = Math.floor(a3 / 128);
    const rest = a3 - 128 * carrying;
    patrol = Math.floor(rest / 32);
    nation = rest - 32 * patrol;
    readFort(u);
  };
  const readType = (u: number) => {
    const a6 = peek(arr(6, u));
    type = Math.floor(a6 / 3);
    owner = a6 - 3 * type;
  };
  const readFatigue = (u: number) => {
    const a5 = peek(arr(5, u));
    fatigue = Math.floor(a5 / 10);
    ordinal = a5 - 10 * fatigue;
    readType(u);
  };
  const readXY = () => {
    const a = UD + 4 * (slot + 180 * side);
    x = peek(a);
    y = peek(a + 1);
  };
  const readAll = (u: number) => {
    readTroops(u);
    readPatrol(u);
    readCarrying(u);
    readFatigue(u);
    readXY();
  };
  const writeTroops = (u: number) => {
    const hi = Math.floor(troops / 256);
    poke(arr(0, u), troops - 256 * hi);
    poke(arr(1, u), item + (128 * hi + 15 * quality));
  };

  // ---- Squares ----
  let tile = 0;
  let terrain = 0;
  const lookup = (lx: number, ly: number) => {
    tile = tileCode(st, lx, ly);
    terrain = peek(TU + 94 + tile);
  };
  const fortified = () => terrain > 8 && terrain < 19 && terrain !== 13 && terrain !== 17;
  let nx = 0;
  let ny = 0;
  /** The neighbour in direction d of (x, y) into (nx, ny); whether it is on the map. */
  const neighbour = (d: number): boolean => {
    nx = x + (peek(TU + 687 + d) - 1);
    ny = y + (peek(TU + 695 + d) - 1);
    return !(nx < 0 || nx > ctx.tables.maxX || ny < 0 || ny > ctx.tables.maxY);
  };
  let n = 0;
  let squareSide = 0;
  const listSquare = (lx: number, ly: number) => {
    const list = mapRoutines.unitsInSquare(st, ctx.tables, lx, ly);
    list.forEach((e, i) => poke(UN + i, e.slot));
    n = list.length;
    if (n > 0) squareSide = list[0]!.side;
  };
  const countAround = (cx: number, cy: number, sd: number): number =>
    mapRoutines.searchUnits(st, ctx.tables, {
      originSlot: 255, originSide: sd as Side, targetSide: (1 - sd) as Side, x: cx, y: cy, budget: 99,
      facing: 0, arcTest: 128, range: 2, defaultHeight: 5, stopAtFirst: 0,
    }).length;
  /** The country of (cx, cy) (combat.md, Part 2, step 8), 27 for none. */
  const countryOf = (cx: number, cy: number): number => {
    const o = peek(0xe42f + cx);
    let p = 0xe23b + o + 255 * yes(cx > 39);
    let h = 0;
    for (;;) {
      const b = peek(p);
      p = p + 1;
      const hi = Math.floor(b / 32);
      const lo = b - 32 * hi;
      h = 1 + (h + hi) + 15 * yes(lo === 30);
      if (lo === 31) return 27;
      if (cy >= h) continue;
      return lo === 30 ? 27 : lo;
    }
  };

  // ---- 1.2 ----
  side = peek(TU + 1);
  const text = peek(TU + 633);
  let msg = 0;

  // ---- The screen's pieces (each called with a screen only) ----
  const at = (row: number, col: number) => {
    s!.vtab(row);
    s!.htab(col);
  };
  const printWord = (w: number) => {
    s!.poke(0, w);
    s!.poke(44, 83);
    s!.poke(45, 222);
    s!.call(3537);
  };
  const printNation = (w: number) => {
    s!.poke(0, w);
    s!.poke(44, 0);
    s!.poke(45, 142);
    s!.call(3537);
  };
  const printName = (u: number) => {
    if (nation !== 27) {
      printNation(nation);
      s!.print(' ');
    }
    if (type === 7) {
      const w = 77 + peek(TU + 165 + u);
      if (w > 101 && w !== 104) printWord(w);
    }
    const r = race === 11 ? 10 : race;
    if (type !== 7) {
      printWord(ordinal + 20);
      if (r < 22) {
        s!.print(' ');
        printWord(r + 30);
      }
    }
    s!.print(' ');
    s!.print(typeName(type));
  };
  const pause = () => {
    if (text !== 1 || !s) return;
    s.mark(0x8372);
    s.normal();
    s.delay(2000 + 500 * peek(UN + 30));
  };
  const twoPauses = () => {
    pause();
    pause();
    if (s) s.call(3549);
  };
  const cursorOn = () => {
    if (text !== 1 || x >= 255 || !s) return;
    s.poke(8, x);
    s.poke(9, y);
    s.call(3492);
  };
  let loss = 0;
  const lossLine = (u: number) => {
    if (!s) return;
    s.call(3549);
    at(21, 1);
    printName(u);
    if (loss === 0) s.print(' NO LOSSES');
    else {
      s.print(' LOST ');
      s.num(loss);
    }
    s.cr();
  };
  const clearFrame = () => {
    if (!s) {
      drawBox(st, 39);
      return;
    }
    s.home();
    s.call(3528);
    s.boxAt(0, 0, 39, 23);
  };

  // ---- 1.3–1.7 ----
  if (s) {
    s.home();
    s.call(3528);
    if (text === 0) {
      at(12, 10);
      s.print('PLEASE WAIT A MOMENT');
      s.cr();
      s.poke(792, 200);
      s.poke(793, 200);
    }
  }
  for (let i = 320; i <= 439; i++) poke(NA + i, 0);
  const defCount = peek(UN + 16);
  const attCount = peek(UN + 17);
  const defBonus = peek(UN + 18);
  const attBonus = peek(UN + 19);
  let u = peek(TU + 252);
  slot = peek(arr(7, u));
  side = 1 - side;
  readXY();
  const defX = x;
  const defY = y;
  side = 1 - side;
  if (text === 1 && s) {
    s.home();
    s.call(3528);
    s.poke(3225, 1);
    s.poke(801, 0);
    s.poke(798, 0);
    s.poke(837, 255);
    s.poke(843, 255);
    s.poke(8, x);
    s.poke(9, y);
    s.call(3534);
    cursorOn();
    cursorOn();
  }

  // ---- 2. The side totals ----
  const def = noTotals();
  const att = noTotals();
  let gnome = 0;
  const countFor = (t: Totals, v: number) => {
    t.units = t.units + 1;
    readTroops(v);
    readType(v);
    t.troops = t.troops + troops;
    item = item * yes(type !== 2);
    t.big = t.big + troops * yes(type < 2 || type === 8);
    t.dragons = t.dragons + troops * yes(type === 5);
    if (item === 8 || item === 9 || item === 10) t.lances = t.lances + 1;
    t.fliers = t.fliers + troops * yes(type === 3 || type === 4 || type === 5);
    t.fleets = t.fleets + troops * yes(type === 2);
    if (item === 1 || item === 5 || item === 11) gnome = gnome + 1;
    if (item === 2 || item === 6 || item === 12) t.orbs = t.orbs + 1;
  };
  basicFor(0, defCount - 1, (i) => countFor(def, peek(TU + 252 + i)));
  for (let i = 0; i <= 29; i++) {
    const v = peek(NA + 560 + i);
    if (v < 255) countFor(def, v);
  }
  basicFor(0, attCount - 1, (i) => countFor(att, peek(TU + 299 + i)));
  for (let i = 0; i <= 29; i++) {
    const v = peek(NA + 590 + i);
    if (v < 255) countFor(att, v);
  }

  // ---- 3. Gnome technology ----
  if (gnome > 0) {
    const r = hundred(ctx.rnd());
    gnome = 2 + 2 * yes(r > 40);
    if (text === 1) {
      const ok = gnome === 4;
      ctx.say?.(ok ? 'GNOME TECHNOLOGY SUCCESSFUL!!' : 'GNOME TECHNOLOGY FAILED!!');
      if (s) {
        s.inverse();
        s.call(3549);
        at(22, 10 - gnome);
        s.print('GNOME TECHNOLOGY ');
        s.print(ok ? 'SUCCESSFUL!!' : 'FAILED!!');
        s.cr();
      }
      twoPauses();
    }
  }

  // ---- 4. The strengths and the odds ----
  let role = 0;
  let strength = 0;
  let tileAtUnit = 0;
  let defTerrain = 0;

  /** The orb (combat.md, Part 2, step 4), for a dragon v. */
  const orb = (v: number) => {
    strength = 0;
    const r = hundred(ctx.rnd());
    if (r > 30 + 5 * quality) return;
    if (text === 1) {
      strength = 1;
      ctx.say?.('TURNED AWAY BY DRAGON ORB!!');
      if (s) {
        s.call(3549);
        at(21, 1);
        printName(v);
        at(22, 1);
        s.print('TURNED AWAY BY DRAGON ORB!!');
        s.cr();
      }
      twoPauses();
      return;
    }
    const figures = peek(UN + 14 + role);
    basicFor(0, figures - 1, (i) => {
      if (peek(NA + 260 + 30 * role + i) === v) poke(NA + 500 + i, 15);
    });
    if (fixed(ctx, 'orb')) strength = 1;
  };

  /** u's strength (combat.md, Part 2, step 4), for the side and role then current. */
  const strengthOf = (v: number): number => {
    slot = peek(arr(7, v));
    readAll(v);
    if (x === 255) terrain = 0;
    else {
      lookup(x, y);
      tileAtUnit = tile;
      if (role === 0) defTerrain = terrain;
    }
    if (type === 5 && def.orbs + att.orbs > 0) {
      orb(v);
      if (strength === 1) return 1;
    }
    if (type === 6 || type === 7 || type === 9) {
      strength = 1;
      return 1;
    }
    if (role === 0) readFort(v);
    strength = unitStrength({
      role, side, type, troops, quality, item, fatigue, op, fort, race, terrain, tileAtUnit, defTerrain,
      event: peek(UN + 28), defPosture: peek(UN + 12), level: peek(UN + 22), gnome, surround: peek(TU + 632),
      enemyLances: role === 0 ? att.lances : def.lances, digIn: role === 0 && fixed(ctx, 'dig-in'),
    });
    return strength;
  };

  side = 1 - side;
  role = 0;
  let defStrength = 0;
  basicFor(0, defCount - 1, (i) => {
    u = peek(TU + 252 + i);
    defStrength = fac(strengthOf(u)).add(defStrength).st();
  });
  defStrength = sideStrength(defStrength, defBonus);
  side = 1 - side;
  role = 1;
  let attStrength = 0;
  basicFor(0, attCount - 1, (i) => {
    u = peek(TU + 299 + i);
    attStrength = fac(strengthOf(u)).add(attStrength).st();
  });
  const lastAttTerrain = terrain;
  attStrength = sideStrength(attStrength, attBonus);
  const high = fifthAbove(attStrength, defStrength);
  const odds = oddsOf(attStrength, defStrength);
  if (!high && peek(UN + 21 - side) === 1 && Math.abs(def.fleets - def.troops) < 5 && def.fleets > 0) poke(UN + 12, 0);

  // ---- 5. The battle's losses ----
  const losses = battleLosses({
    def, att, un10: peek(UN + 10), un11: peek(UN + 11), un12: peek(UN + 12), un13: peek(UN + 13), odds, winter,
    eventScale, attackerFix: fixed(ctx, 'attacker-losses'), dragonFix: fixed(ctx, 'dragon-losses'),
  }, () => ctx.rnd());
  const attLoss = losses.attLoss;
  const defLoss = losses.defLoss;

  // ---- 6. Spreading the losses ----
  let sideLoss = 0;
  let sideTroops = 0;
  let sideUnits = 0;
  let ownDragons = 0;
  let enemyDragons = 0;
  let dragonsLost = 0;
  let enemyLances = 0;
  let leadersLost = 0;
  let enemyTroops = 0;
  let index = 0;
  let before = 0;
  let wiped = 0;
  let saved = 0;
  let up = 0;
  let doomed = 0;
  let defRetreats = 0;
  let attRetreats = 0;
  let advanced = 0;
  let dir = 0;
  let tries = 0;
  void sideUnits;
  void onPatrol;

  /** Recording the loss (combat.md, Part 2, step 6). */
  const record = () => {
    const a = NA + 320 + 60 * role + 2 * index;
    const w = loss + word(a);
    poke(a, Math.floor(w / 256));
    poke(a + 1, w - 256 * Math.floor(w / 256));
  };

  /** Clearing v (combat.md, Part 2, step 6). */
  const clearUnit = (v: number) => {
    poke(arr(3, v), nation + 32 * patrol);
    poke(arr(8, v), 63);
    poke(arr(0, v), 0);
    poke(arr(1, v), 0);
    if (text === 1) {
      ctx.say?.('UNIT ELIMINATED!!');
      if (s) {
        at(23, 1);
        s.inverse();
        s.print('UNIT ELIMINATED!!');
        s.cr();
      }
    }
    if (type === 7) poke(TU + 289 + v, (peek(TU + 289 + v) % 10) + 60);
  };

  /** The transport's flag (combat.md, Part 2, step 6). */
  const transportFlag = (v: number) => {
    if (carrying !== 1) return;
    const t = peek(arr(8, v));
    let found = 0;
    for (let i = 0; i <= 29; i++) {
      const b = peek(NA + 560 + i + 30 * role);
      // No test reaches this: the transport is never itself cargo in play (combat.md, Part 2, step 6).
      if (b === t && b !== v) {
        found = 1;
        break;
      }
    }
    readCarrying(t);
    poke(arr(3, t), nation + (128 * found + 32 * patrol));
  };

  /** Eliminating v (combat.md, Part 2, step 6). */
  const eliminate = (v: number) => {
    if (x === 255 || slot === 255) {
      transportFlag(v);
      clearUnit(v);
      return;
    }
    const e = UD + 4 * (slot + 180 * owner);
    const ux = peek(e);
    const uy = peek(e + 1);
    mapRoutines.removeUnit(st, ctx.tables, owner as Side, slot);
    if (s) {
      s.poke(235, slot);
      s.poke(8, x);
      s.poke(9, y);
      s.poke(251, owner);
      s.map.changedSquare(ux, uy);
    }
    clearUnit(v);
    poke(SL + slot + 180 * owner, 255);
    poke(arr(7, v), 255);
    // No test reaches this block: a carrying unit is never in its own side's cargo list in play
    // (combat.md, Part 2, step 6, eliminating u).
    if (carrying === 1 && (type === 3 || type === 4 || type === 6)) {
      for (let i = 0; i <= 29; i++) {
        const c = peek(NA + 560 + i + 30 * role);
        if (c === v) {
          slot = peek(arr(7, c));
          readAll(c);
          loss = troops;
          lossLine(c);
          clearUnit(c);
        }
      }
    }
  };

  /** The dragon's losses (combat.md, Part 2, step 6). */
  const dragonLosses = () => {
    const a = fac(ctx.rnd()).mul(200).st();
    let risk = 15 * yes(dragonsLost > 3) + 20 * yes(enemyLances > 0) + 10 * yes(sideTroops < 50);
    risk = dragonRisk(risk, peek(UN + 20 + side) === 1);
    loss = 0;
    if (role === 1 && enemyLances === 0 && def.dragons === 0 && (att.big > 400 || dragonsLost > 0 || def.troops < 50)) return;
    if (def.dragons > 0 && att.dragons > 0) {
      const share = dragonShare(ownDragons, def.dragons, att.dragons);
      loss = yes(a > share);
    }
    if (role === 1 && dragonsLost > 0 && defLoss >= def.troops) return;
    const exposed = wiped === 1 || enemyLances > 0 || peek(UN + 10 + role) === 1;
    const r = hundred(ctx.rnd());
    const lim = dragonLimit(risk);
    if (exposed && r > lim) loss = 1;
    dragonsLost = dragonsLost + loss;
  };

  /** u's losses (combat.md, Part 2, step 6). */
  const unitLosses = (v: number) => {
    slot = peek(arr(7, v));
    readAll(v);
    if (troops === 0) return;
    before = troops;
    loss = unitShare(sideLoss, troops, sideTroops);
    wiped = yes(sideLoss >= sideTroops);
    if (type === 6) {
      loss = 0;
      record();
      return;
    }
    if (type === 2) {
      const fl = role === 0 ? att.fliers : def.fliers;
      const dr = role === 0 ? att.dragons : def.dragons;
      let own = role === 0 ? def.fleets : att.fleets;
      // No test reaches this: a fleet's own troops are in its side's fleets total, so own is never 0
      // (combat.md, Part 2, step 4).
      if (own === 0) own = own + 1;
      let fn = fleetN(fl, dr);
      if (fn > 2) {
        const r = ctx.rnd();
        fn = fac(2).subFrom(fn).mul(r).add(3).st();
      }
      let cap = 1 + 4 * peek(UN + 12) + 3 * peek(UN + 13);
      if (peek(UN + 13) === 0) cap = fac(2).divInto(cap).st();
      if (fn > cap) fn = cap;
      const t3 = fac(own).divInto(troops).mul(fn).st();
      loss = fac(ctx.rnd()).mul(2).add(t3).int().st();
    } else {
      let t = fac(ctx.rnd()).mul(3).st();
      t = fac(yes(enemyTroops > 100)).mul(t).add(1).st();
      loss = otherLoss(loss, quality, t);
      saved = yes(doomed === 0 && leadersLost > 0);
      if (item > 9) {
        const f = 7 + side - 2 * yes(side === 0 && enemyDragons > 0);
        loss = armourLoss(loss, f);
      }
    }
    cursorOn();
    if (type === 7 || type === 9) {
      const r = hundred(ctx.rnd());
      const limit = leaderLimit(quality, wiped, doomed, type);
      if (saved === 1 || r < limit) loss = 0;
    }
    if ((type === 7 || type === 9) && loss > 0) leadersLost = leadersLost + 1;
    if (wiped === 1 && type !== 2) {
      sideLoss = sideTroops * 5;
      if (loss > 0) loss = troops;
    }
    if (type === 5) dragonLosses();
    else if (type !== 7 && type !== 9) {
      if (wiped === 0 && peek(UN + 12 + role) === 0) {
        loss = retreatLoss(loss, quality, type);
        fatigue = fatigue + 2;
      }
    }
    fatigue = fatigue + 4;
    if (fatigue > 24) fatigue = 24;
    up = 0;
    const r = ctx.rnd();
    const exp = experienceValue(r, turn);
    if (exp > 94 && quality < 7 && (type === 0 || type === 1 || type === 7 || type === 8)) {
      quality = quality + 1;
      up = 1;
    }
    troops = troops - loss;
    if (troops < 1 + 19 * yes(type === 0 || type === 1 || type === 3 || type === 4 || type === 8)) {
      troops = 0;
      loss = before;
    }
    if (text === 1) {
      ctx.say?.(loss === 0 ? 'NO LOSSES' : `LOST ${loss}`);
      lossLine(v);
    }
    if (text === 1 && troops > 0 && up === 1) {
      ctx.say?.("UNIT'S QUALITY INCREASED!!");
      if (s) {
        at(22, 1);
        s.print("UNIT'S QUALITY INCREASED!!");
        s.cr();
      }
    }
    poke(arr(5, v), ordinal + 10 * fatigue);
    if (troops === 0) eliminate(v);
    writeTroops(v);
    pause();
    record();
  };

  side = 1 - side;
  sideLoss = defLoss;
  sideTroops = def.troops;
  sideUnits = def.units;
  defRetreats = 0;
  attRetreats = 0;
  ownDragons = def.dragons;
  enemyDragons = att.dragons;
  dragonsLost = 0;
  role = 0;
  enemyLances = att.lances;
  leadersLost = 0;
  enemyTroops = att.troops;
  basicFor(0, defCount - 1, (i) => {
    index = i;
    u = peek(TU + 252 + i);
    unitLosses(u);
  });
  side = 1 - side;
  sideLoss = attLoss;
  sideUnits = att.units;
  sideTroops = att.troops;
  ownDragons = att.dragons;
  enemyDragons = def.dragons;
  dragonsLost = 0;
  role = 1;
  enemyLances = def.lances;
  leadersLost = 0;
  enemyTroops = def.troops;
  basicFor(0, attCount - 1, (i) => {
    index = i;
    u = peek(TU + 299 + i);
    unitLosses(u);
  });

  // ---- 7. Who retreats ----
  {
    let c = 0;
    let a = 0;
    basicFor(0, defCount - 1, (i) => {
      u = peek(TU + 252 + i);
      readTroops(u);
      readType(u);
      if (type === 7 || type === 9) c = c + 1;
      if (troops > 0) a = a + 1;
    });
    if (c === a && peek(UN + 13) > 0) defRetreats = 1;
  }
  x = defX;
  y = defY;
  lookup(x, y);
  const defSquareTerrain = terrain;
  const defFortified = yes(fortified());
  if (peek(UN + 12) === 0 || defLoss >= def.troops) defRetreats = 1;
  if (peek(UN + 13) === 0) attRetreats = 1;
  else {
    let decided = false;
    if (!(defLoss < def.troops && defFortified === 1)) {
      const fix = fixed(ctx, 'retreat');
      const r = hundred(ctx.rnd());
      if (defenderRetreats(defLoss, def.troops, r, fix)) {
        defRetreats = 1;
        decided = true;
      }
    }
    if (!decided && defRetreats === 0 && defFortified === 0) {
      const r = hundred(ctx.rnd());
      if (attackerRetreats(attLoss, att.troops, r)) attRetreats = 1;
    }
  }
  let fortX = 255;
  let fortY = 255;
  void fortX;
  void fortY;

  // ---- 8. Retreats, the advance and attack again ----

  /** Nowhere to go (combat.md, Part 2, step 8). */
  const nowhere = (v: number) => {
    if (role === 1 && attRetreats === 0) return;
    dragonsLost = 5;
    sideUnits = def.units;
    ownDragons = def.dragons;
    enemyDragons = att.dragons;
    enemyLances = att.lances;
    sideTroops = troops;
    sideLoss = Math.floor(troops / 3) + 70 * yes(troops < 60);
    doomed = 1;
    unitLosses(v);
  };

  /** Entering (nx, ny) (combat.md, Part 2, step 8); whether it succeeds. */
  const enter = (v: number): boolean => {
    lookup(x, y);
    const from = terrain;
    defTerrain = from;
    lookup(nx, ny);
    const t = terrain;
    const klass = 2 * yes(type === 2) + yes(type === 3 || type === 4 || type === 5 || type === 6) + 3 * yes(type === 9);
    listSquare(nx, ny);
    let fleetsThere = 0;
    if (n > 0 && (squareSide !== side || n > 9)) return false;
    readType(v);
    let bigThere = yes(type < 2 || type === 8);
    let flyThere = yes(type === 3 || type === 4 || type === 5);
    fleetsThere = 0;
    let over = 0;
    if (n > 0) {
      for (let i = 0; i <= n - 1; i++) {
        slot = peek(UN + i);
        const w = peek(SL + slot + 180 * squareSide);
        readType(w);
        if (w === v) continue;
        bigThere = bigThere + yes(type < 2 || type === 8);
        flyThere = flyThere + yes(type === 3 || type === 4 || type === 5);
        fleetsThere = fleetsThere + yes(type === 2);
      }
      over = yes(bigThere > 2 + yes(t === 18 || t === 9)) + yes(flyThere > 2);
      readType(v);
      slot = peek(arr(7, v));
    }
    const water = yes(t === 7 || (t >= 9 && t <= 12) || tile < 21);
    if (over === 1) return false;
    if (type === 2 && water === 0) return false;
    if (klass !== 2 && (t === 10 || t === 11 || t === 12)) return false;
    if (klass === 0 && ((fleetsThere === 0 && t === 7) || t > 18)) return false;
    const country = countryOf(nx, ny);
    if (country !== 27) {
      const status = Math.floor(peek(TU + 607 + country) / 50);
      readCarrying(v);
      if (status === 2 && (type !== 2 || t !== 10)) return false;
    }
    if (t === 20 && klass !== 3) return false;
    if (t === 3 && klass === 0 && ![0, 5, 6, 21, 24].includes(nation)) return false;
    if ((from === 15 && t !== 5 && t !== 6) || (from === 5 && t !== 15 && t !== 6)) return false;
    if (type === 6 && (t === 5 || t === 6 || t === 15)) return false;
    if ((t === 15 && from !== 5 && from !== 6) || (t === 5 && from !== 15 && from !== 6)) return false;
    mapRoutines.moveOneSquare(st, ctx.tables, side as Side, slot, dir - 1);
    if (s) {
      s.poke(8, x);
      s.poke(9, y);
      s.poke(235, slot);
      s.poke(804, 1);
      s.poke(800, side);
      s.poke(799, dir - 1);
      s.map.movedUnit(x, y);
      s.work(310000);
    }
    readFort(v);
    poke(arr(4, v), race);
    advanced = advanced + role;
    return true;
  };

  /** Choosing a square (combat.md, Part 2, step 8). */
  const choose = (v: number) => {
    for (;;) {
      tries = tries + 1;
      if (tries > 8) {
        nowhere(v);
        return;
      }
      let best = 0;
      for (let d = 1; d <= 8; d++) {
        const b = peek(TU + 281 + d);
        if (b > best) {
          dir = d;
          best = b;
        }
      }
      if (best === 0) {
        tries = 9;
        nowhere(v);
        return;
      }
      // Off the map never happens: its score is 0 (combat.md, Part 2, step 8, choosing a square 4).
      if (!neighbour(dir)) continue;
      poke(TU + 281 + dir, 0);
      if (enter(v)) return;
    }
  };

  /** u retreats (combat.md, Part 2, step 8). */
  const retreat = (v: number) => {
    slot = peek(arr(7, v));
    if (slot === 255) return;
    readType(v);
    side = owner;
    readAll(v);
    if (x === 255) return;
    if (troops === 0) {
      eliminate(v);
      return;
    }
    if (role === 1) {
      lookup(x, y);
      if (terrain >= 14 && terrain <= 18) {
        fortX = x;
        fortY = y;
      }
    }
    for (let d = 1; d <= 8; d++) {
      sideTroops = 0;
      if (neighbour(d)) {
        listSquare(nx, ny);
        if (!(n > 0 && squareSide !== side)) {
          sideTroops = 100 + 5 * yes(n > 0);
          sideUnits = 1;
          slot = 255;
          const enemies = countAround(nx, ny, side);
          side = 1 - side;
          const friends = countAround(nx, ny, side);
          slot = peek(arr(7, v));
          side = 1 - side;
          sideTroops = sideTroops + (2 * friends - enemies);
          // No test reaches either cap: the low one needs over 105 enemy units round the square, the
          // high one over 77 friendly (combat.md, Part 2, step 8, u retreats 4).
          if (sideTroops < 0) sideTroops = 1;
          if (sideTroops > 255) sideTroops = 255;
        }
      }
      poke(TU + 281 + d, sideTroops);
    }
    if (s) s.work(1800000);
    tries = 0;
    choose(v);
  };

  /** u advances (combat.md, Part 2, step 8). */
  const advance = (v: number) => {
    slot = peek(arr(7, v));
    if (slot === 255) return;
    readType(v);
    side = owner;
    readAll(v);
    if (x === 255) return;
    if (troops === 0) {
      eliminate(v);
      return;
    }
    lookup(x, y);
    if (fortified()) return;
    const tx = defX;
    const ty = defY;
    // No test reaches this: no test builds a battle with no defenders' square (combat.md, Part 2, step 8, u advances 4).
    if (tx === 255 || ty === 255) return;
    const dx = Math.abs(x - tx);
    const dy = Math.abs(y - ty);
    const m = Math.max(dx, dy);
    if (m > 1) return;
    const down = yes(ty > y);
    const diagonal = tx > x ? 2 + 2 * down : 8 - 2 * down;
    // With m 0, dx and dy are both 0: the two tests never hold and dir is the diagonal's, as the
    // doc says (combat.md, Part 2, step 8, u advances 5), so no test reaches their lines.
    if (m === 1) {
      if (dx === 0) dir = 1 + 4 * down;
      else if (dy === 0) dir = 3 + 4 * yes(tx < x);
      else dir = diagonal;
    } else if (dy > 2 * dx) dir = 1 + 4 * down;
    else if (dx > 2 * dy) dir = 3 + 4 * yes(tx < x);
    else dir = diagonal;
    tries = 8;
    // Off the map only for m 0 with the north-west heading, at the map's corner: no test builds it.
    if (!neighbour(dir)) return;
    if (!enter(v)) choose(v);
  };

  /** Attack again (combat.md, Part 2, step 8), with side the attacker. */
  const attackAgain = () => {
    x = defX;
    y = defY;
    let found = false;
    for (let d = 1; d <= 8; d++) {
      if (!neighbour(d)) continue;
      listSquare(nx, ny);
      if (n > 0 && squareSide !== side) {
        found = true;
        break;
      }
    }
    if (!found) return;
    basicFor(0, attCount - 1, (i) => {
      index = i;
      u = peek(TU + 299 + i);
      readPatrol(u);
      slot = peek(arr(7, u));
      readXY();
      if (x < 255 && slot < 255) {
        poke(arr(2, u), op);
        poke(arr(8, u), nx);
        poke(arr(9, u), ny);
      }
    });
    const k = peek(UN + 29);
    poke(UN + 29, k + yes(k < 10));
    if (text === 0) return;
    ctx.say?.('ATTACKING FORCES MAY ATTACK AGAIN!!');
    if (s) {
      s.call(3549);
      s.inverse();
      at(22, 2);
      s.print('ATTACKING FORCES MAY ATTACK AGAIN!!');
      s.cr();
    }
    msg = 1;
    pause();
    if (s) s.call(3549);
  };

  const attackersRetreat = () => {
    role = 1;
    basicFor(0, attCount - 1, (i) => {
      index = i;
      u = peek(TU + 299 + i);
      retreat(u);
    });
    poke(UN + 29, 0);
  };

  if (defRetreats + attRetreats === 0) poke(UN + 29, 0);
  else if (defRetreats === 1) {
    role = 0;
    basicFor(0, defCount - 1, (i) => {
      index = i;
      u = peek(TU + 252 + i);
      retreat(u);
    });
    if (attRetreats === 1) attackersRetreat();
    else if (peek(TU + 2) === 0) poke(UN + 29, 0);
    else {
      let m = 0;
      basicFor(0, attCount - 1, (i) => {
        u = peek(TU + 299 + i);
        readFort(u);
        if (race === 9 || race === 12) m = m + 1;
      });
      const t = defSquareTerrain;
      if (!((t === 3 && m === 0) || t === 7 || t > 18)) {
        role = 1;
        basicFor(0, attCount - 1, (i) => {
          index = i;
          u = peek(TU + 299 + i);
          advance(u);
        });
        if (peek(UN + 29) > 0) poke(UN + 29, 0);
        else {
          const chance = 20 * peek(UN + 13) - 10 * peek(UN + 12) + 100 * yes(att.troops + 6 * att.dragons > 10 * def.troops);
          side = peek(TU + 1);
          const r = hundred(ctx.rnd());
          if (advanced > 0 && r < chance + 30 * yes(defLoss >= def.troops)) attackAgain();
        }
      }
    }
  } else attackersRetreat();

  // ---- 9. The results ----
  if (text === 1) {
    const heading = (sd: number) => {
      if (!s) return;
      at(3, 3);
      s.inverse();
      printWord(sd);
      s.print(' COMBAT UNITS:');
      s.cr();
      s.normal();
    };
    function* waitSpace(): Generator<KeyWait, void, number> {
      for (;;) {
        pollRnd(ctx);
        const k = yield { kind: 'space', screen: 'losses' };
        if (k === SPACE) return;
      }
    }
    clearFrame();
    for (const r of [0, 1]) {
      side = r === 0 ? 1 - peek(TU + 1) : peek(TU + 1);
      const count = r === 0 ? defCount : attCount;
      const list = r === 0 ? TU + 252 : TU + 299;
      const words = r === 0 ? NA + 320 : NA + 380;
      heading(side);
      for (let i = 0; ; i++) {
        u = peek(list + i);
        slot = peek(arr(7, u));
        readAll(u);
        loss = word(words + 2 * i);
        if (s) {
          at(i > 15 ? 5 + i - 16 : 5 + i, 3);
          printName(u);
          s.print(' ');
          if (loss === 0) s.print('NO LOSSES');
          else if (troops > 0) {
            s.print('LOST ');
            s.num(loss);
            s.print('  ');
          } else {
            s.inverse();
            s.print('ELIM');
            s.normal();
          }
        }
        if (i === 15 || i === count - 1) {
          if (s) {
            at(22, 3);
            s.print('PRESS <SPACE> TO CONTINUE');
            s.cr();
          }
          yield* waitSpace();
          clearFrame();
        }
        if (i === 15 && count > 16) heading(side);
        if (i + 1 > count - 1) break;
      }
    }
  } else if (text === 0) {
    poke(UN + 3, defX);
    poke(UN + 4, defY);
    poke(UN + 2, gnome);
    lookup(defX, defY);
    let t = terrain;
    side = peek(TU + 1);
    if (t === 6 && (lastAttTerrain === 5 || lastAttTerrain === 15)) t = 5;
    const code = CODES.charCodeAt(side + 2 * t) - 65;
    poke(UN, t);
    poke(UN + 1, code);
    for (let a = UD + 1360; a <= UD + 1599; a++) poke(a, 255);
  }

  // ---- 10. The end ----
  poke(UN + 18, defRetreats);
  poke(UN + 19, attRetreats);
  poke(UN + 5, msg);
  if (s) {
    s.mark(0x8be2);
    s.home();
    s.call(3528);
  }
  return text === 1 ? Module.Combat : Module.BattleDisplay;
};
