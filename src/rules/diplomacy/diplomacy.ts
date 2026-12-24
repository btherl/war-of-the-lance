// Module E, diplomacy, written from docs/rules/diplomacy.md: for the side whose turn it is, its
// diplomats at work on their missions; the alliance chance of every neutral nation; one attempt
// at an alliance (a human through the PLAYER and ALLY menus, the computer Highlord by its
// strategy list); then the diplomats (a human moves them through the DIPLOMATS menu, and the
// Highlord may declare war once; the computer Highlord may declare war and sends its diplomats
// by its lists). A nation that joins a side places its units, and a human side may then deploy
// them (deploy.ts). Then module W after the Highlord's phase, or S after Whitestone's. E is a
// compiled module: each wait has one poll before it, and its formulas with RND or a fraction
// follow the FAC's rule (reading.md). Without a screen every screen action and pause is skipped;
// the waits, the draws and the state block's writes are the same, and each box is `drawBox`.

import type { KeyWait, Keys, ModuleStart, ScreenApi } from '../../engine/api';
import { fac } from '../../engine/applesoft/fac';
import { fixed } from '../../engine/fixes';
import { Module, basicFor, drawBox } from '../../engine/rules/context';
import { NA, RX, SL, TU, UD, UN } from '../../engine/state/block';
import { compiledData } from '../../original/compiled';
import { mapRoutines } from '../map/routines';
import { deployUnits, maelstromSquare, placeUnits } from './deploy';
import {
  allegiance, blankRows, bottomLine, cursorDrawn, cursorKeys, cursorPrompt, innerWindow, mapSettings, menu, menuKey, pause,
  printNation, printWord, readRating, readStatus, typeOf, wholeWindowCleared, windowCentred,
} from './pieces';
import type { Cursor } from './pieces';

/** The search's fixed parameters (docs/rules/diplomacy.md, "Calls to the foundations"). */
const SEARCH = { originSlot: 255, originSide: 1, targetSide: 0, budget: 99, facing: 0, arcTest: 128, defaultHeight: 5, stopAtFirst: 0 } as const;

/** The knight nations: Caergoth, Gunthar, Northern Ergoth and Solanthus. */
const KNIGHTS = [1, 3, 14, 19];

/** The AL column's letters, for a chance up to 30, 31–70 and 71–100. */
const AL = ['L', 'M', 'H'];

export const diplomacyPhase: ModuleStart = function* diplomacyPhase(ctx): Keys {
  const st = ctx.state;
  const s = ctx.screen;
  const t = ctx.tables;

  // E's variables (diplomacy.md, "E's variables"), all 0 at the start.
  let diplomats = 0;
  let noMission = 0;
  let neutrals = 0;
  let selected = 0;
  let diplomat = 0;
  let choice = 0;
  let massed = 0;
  let allies = 0;
  let warDeclared = 0;
  let nation = 0;
  let status = 0;
  let low = 0;
  let tens = 0;
  let rating = 0;
  let message = '';
  const cur: Cursor = { x: 0, y: 0 };

  const readStatusOf = (n: number): number => {
    ({ status, low } = readStatus(st, n));
    return status;
  };
  const readRatingOf = (i: number): void => {
    ({ tens, rating } = readRating(st, i));
  };
  /** The Highlord's units found by the search from (x, y) within range − 1. */
  const search = (x: number, y: number, range: number) =>
    mapRoutines.searchUnits(st, t, { ...SEARCH, x, y, range });
  /** A diplomat of the side (listSide): active, and its own nation of the side's two statuses. */
  const ofSide = (i: number, ls: number): boolean => {
    readRatingOf(i);
    if (tens < 2 || tens > 3) return false;
    readStatusOf(Math.floor(i / 2));
    return !(status === 2 || status === 1 - ls || status === 4 - ls);
  };

  // ---- Part 1: the start ----

  if (!ctx.files) throw new Error("module E needs its file 'E', and the context has no file source");
  const items = compiledData(ctx.files('E'));
  for (let i = 0; i <= 49; i++) st.poke(NA + 84 + i, Number(items[i]));
  const labels = items.slice(50, 64);
  if (s) {
    s.home();
    s.call(3528);
    s.boxAt(0, 0, 39, 23);
    s.boxAt(7, 9, 30, 13);
    s.vtab(12);
    s.htab(10);
    s.print('PLEASE WAIT A MOMENT');
    s.cr();
    innerWindow(s);
    s.poke(792, 16);
    s.poke(793, 15);
  } else {
    drawBox(st, 39);
    drawBox(st, 30);
  }
  const turn = st.peek(TU);
  let side = st.peek(TU + 1);
  const computer = st.peek(UN + 20 + side) === 1;
  cur.x = 35;
  cur.y = 24;

  // ---- The screen's pieces that read E's lists (Part 6) ----

  const neutralLine = (s: ScreenApi, j: number): void => {
    const row = 4 + Math.floor(j / 2);
    const c = j - 2 * Math.floor(j / 2);
    const n = st.peek(NA + 36 + j);
    const a = allegiance(st, n);
    const ag = 1 + (a > 19 ? 1 : 0) + (a > 39 ? 1 : 0) + (a > 59 ? 1 : 0) + (a > 89 ? 1 : 0) + (a > 109 ? 1 : 0)
      + (a > 139 ? 1 : 0) + (a > 159 ? 1 : 0) + (a > 179 ? 1 : 0);
    const ch = st.peek(NA + 60 + j);
    const al = (ch > 30 ? 1 : 0) + (ch > 70 ? 1 : 0);
    const dr = st.peek(NA + 134 + n);
    s.vtab(row);
    s.htab(2 + 19 * c);
    printNation(s, n);
    s.vtab(row);
    s.htab(13 + 19 * c);
    s.num(ag);
    s.print('  ');
    s.print(AL[al]!);
    s.print(' ');
    s.num(dr);
    s.cr();
    s.normal();
  };
  const statusScreen = (): void => {
    if (!s) {
      drawBox(st, 39);
      drawBox(st, 39);
      drawBox(st, 39);
      return;
    }
    s.vtab(2);
    s.htab(2);
    s.print('COUNTRY   AG AL DR COUNTRY   AG AL DR');
    s.cr();
    s.boxAt(0, 0, 39, 23);
    s.boxAt(0, 2, 39, 15);
    s.boxAt(19, 2, 39, 15);
    innerWindow(s);
    basicFor(0, neutrals - 1, (j) => {
      if (j === selected) s.inverse();
      neutralLine(s, j);
    });
  };
  const diplomatLine = (): void => {
    const i = st.peek(NA + diplomat);
    readRatingOf(i);
    const mission = st.peek(TU + 334 + i);
    if (!s) return;
    blankRows(s, 20, 20);
    if (computer) return;
    s.vtab(20);
    s.htab(2);
    s.num(diplomat + 1);
    s.htab(6);
    s.num(rating);
    s.htab(10);
    printNation(s, Math.floor(i / 2));
    s.htab(24);
    printNation(s, mission);
  };
  const listPrompt = (s: ScreenApi, r: number): void => {
    blankRows(s, 21, 23);
    s.inverse();
    s.vtab(r);
    s.htab(2);
    s.print('MOVE CURSOR OR PRESS <SPACE> TO EXIT');
    s.normal();
  };
  /** MAP in either menu: the cursor at the side's start, then its keys. */
  function* mapView(): Generator<KeyWait, void, number> {
    cur.x = 41 - 17 * side;
    cur.y = 21 - side;
    if (s) {
      wholeWindowCleared(s);
      mapSettings(s);
      windowCentred(s, cur.x, cur.y);
      cursorDrawn(s, cur.x, cur.y);
      cursorPrompt(s);
      bottomLine(s, st, cur.x, cur.y);
    }
    yield* cursorKeys(ctx, cur);
  }
  /** The country keys: the neutral nation selected, moved in the list's two columns. */
  function* countryKeys(): Generator<KeyWait, void, number> {
    for (;;) {
      const next = yield* menuKey(ctx, 'COUNTRY', selected, neutrals - 1, 2);
      if (next === undefined) return;
      const old = selected;
      selected = next;
      if (s) {
        neutralLine(s, old);
        s.inverse();
        neutralLine(s, selected);
        s.normal();
      }
    }
  }
  const showMessage = (s: ScreenApi, text: string, inverse: boolean): void => {
    s.vtab(22);
    s.htab(2);
    if (inverse) s.inverse();
    s.print(text);
    s.normal();
    pause(s, st);
  };

  // ---- Part 3: the diplomats at work ----

  for (let n = 0; n <= 24; n++) st.poke(NA + 134 + n, 0);
  const bonus = st.peek(UN + 28) === 1 + side ? 2 : 0;
  for (let i = 0; i <= 49; i++) {
    if (!ofSide(i, side)) continue;
    st.poke(NA + diplomats, i);
    diplomats = diplomats + 1;
    const mission = st.peek(TU + 334 + i);
    readStatusOf(mission);
    st.poke(NA + 134 + mission, rating + st.peek(NA + 134 + mission));
    if (status !== 2) {
      noMission = noMission + 1;
      continue;
    }
    let a = allegiance(st, mission);
    const effect = a > 99 ? 200 - a : a;
    ctx.rndKey?.('diplomacy', turn, side, 'mission', i, mission);
    // diplomacy.md, "Comparisons and the FAC": p, the roll and the shift.
    const p = fac(ctx.rnd()).mul(effect * (bonus + rating)).add(side * 100).st();
    const roll = fac(ctx.rnd()).mul(250).add(p).st();
    const shift = fac(250).divInto(roll).int().st();
    a = a + shift * (1 - 2 * side);
    if (st.peek(UN + 20) === 0 && turn > 9 && a < 110 && side === 1) a = a - 1;
    if (a < 0) a = 0;
    if (a > 200) a = 200;
    st.poke(TU + 582 + mission, a);
  }

  // ---- Part 4: the massed Highlord units, and the count of allies ----

  massed = 0;
  if (st.peek(TU + 1) === 1 && search(16, 20, 19).length > 7) massed = 20;
  allies = -1;
  for (let n = 0; n <= 24; n++) {
    readStatusOf(n);
    if (status === 0 || status === 3) allies = allies + 1;
  }

  // ---- Part 5: the neutral nations and their chances ----

  for (let n = 0; n <= 24; n++) {
    readStatusOf(n);
    if (status !== 2) continue;
    st.poke(NA + 36 + neutrals, n);
    const a = allegiance(st, n);
    const x0 = st.peek(NA + 84 + 2 * n);
    const y0 = st.peek(NA + 85 + 2 * n);
    const hits = search(x0, y0, 15);
    const knight = KNIGHTS.includes(n) ? 1 : 0;
    let chance = low + side * (15 * (turn > 15 ? 1 : 0)) + allies * (knight * (side * 5) + 3) + (10 * st.peek(UN + 27) - 30);
    let near = 0;
    if (hits.length > 0) {
      const sl = hits[0]!.slot;
      const hx = st.peek(UD + 4 * sl);
      const hy = st.peek(UD + 4 * sl + 1);
      const dist = Math.max(Math.abs(hx - x0), Math.abs(hy - y0));
      near = massed + (40 - 5 * Math.floor((dist + 1) / 2));
      near = Math.floor(near / 2);
    }
    chance = chance + near;
    chance = chance - (side === 0 ? Math.floor((200 - a) / 5) : Math.floor(a / 5));
    if (chance < 5) chance = 5;
    if (chance > 100) chance = 100;
    st.poke(NA + 60 + neutrals, chance);
    neutrals = neutrals + 1;
  }

  // ---- Part 15: a nation joins `side` (with the mover in `listSide`) ----

  function* joins(listSide: number): Generator<KeyWait, void, number> {
    if (s) wholeWindowCleared(s);
    const joined = nation;
    let cx = st.peek(NA + 84 + 2 * joined);
    let cy = st.peek(NA + 85 + 2 * joined);
    if (joined === 18) cx = cx - 1;
    selected = 0;
    if (joined === 10) [cx, cy] = maelstromSquare(ctx, turn, side);
    for (const i of [2 * joined, 2 * joined + 1]) {
      readRatingOf(i);
      st.poke(TU + 458 + i, rating + 20);
    }
    // The neutral list again, without the nation.
    let w = 0;
    basicFor(0, neutrals - 1, (j) => {
      const n = st.peek(NA + 36 + j);
      const c = st.peek(NA + 60 + j);
      if (n !== joined) {
        st.poke(NA + 36 + w, n);
        st.poke(NA + 60 + w, c);
        w = w + 1;
      }
    });
    neutrals = w;
    // The diplomat list and noMission again, the mover's.
    diplomats = 0;
    for (let i = 0; i <= 49; i++) {
      if (!ofSide(i, listSide)) continue;
      st.poke(NA + diplomats, i);
      diplomats = diplomats + 1;
    }
    noMission = 0;
    for (let i = 0; i <= 49; i++) {
      if (!ofSide(i, listSide)) continue;
      readStatusOf(st.peek(TU + 334 + i));
      if (status !== 2) noMission = noMission + 1;
    }
    st.poke(TU + 87 + 2 * side, 2 + st.peek(TU + 87 + 2 * side));
    if (s) {
      mapSettings(s);
      windowCentred(s, cx, cy);
    }
    const placed = placeUnits(ctx, side, joined, cx, cy);
    yield* deployUnits(ctx, side, joined, placed, labels);
  }

  // ---- Part 8: the alliance roll: true to go back to the PLAYER panel ----

  function* allianceRoll(): Generator<KeyWait, boolean, number> {
    const a = allegiance(st, nation);
    readStatusOf(nation);
    if (!((a > 109 && side === 0) || (a < 90 && side === 1))) {
      if (computer) return false;
      if (s) showMessage(s, 'COUNTRY ALIGNED TOWARDS ENEMY.', false);
      choice = 0;
      return true;
    }
    const chance = st.peek(NA + 60 + selected);
    const event = st.peek(UN + 28) === 1 + side ? 30 : 0;
    ctx.rndKey?.('diplomacy', turn, side, 'alliance', nation);
    const r = fac(ctx.rnd()).mul(100).st();
    if (!(chance + event > r)) {
      if (computer) return false;
      if (s) showMessage(s, 'ALLIANCE FAILED!!', true);
      choice = 0;
      return false;
    }
    readStatusOf(nation);
    st.poke(TU + 607 + nation, low + 50 * side);
    yield* joins(side);
    choice = 0;
    return false;
  }

  // ---- Part 7: the alliance menus (a human side) ----

  const playerItem = (s: ScreenApi, i: number): void => {
    s.vtab(20);
    s.htab([2, 11, 17, 22][i]!);
    s.print(labels[i]!);
    s.normal();
  };
  const yesNoItem = (row: number, col: number, gap: number) => (s: ScreenApi, i: number): void => {
    s.vtab(row);
    s.htab(col + gap * i);
    printWord(s, 6 + i);
    s.normal();
  };

  function* playerMenus(): Generator<KeyWait, void, number> {
    let screen = true;
    for (;;) {
      if (screen) {
        if (s) {
          s.home();
          s.call(3528);
        }
        statusScreen();
      }
      screen = false;
      // The player's panel.
      if (s) {
        blankRows(s, 18, 23);
        s.vtab(18);
        s.htab(2);
        s.inverse();
        printWord(s, side);
        s.print(' PLAYER');
        s.cr();
        s.normal();
      }
      choice = yield* menu(ctx, 'PLAYER', choice, 3, 4, playerItem, false);
      if (choice === 0) {
        if (s) {
          blankRows(s, 20, 23);
          listPrompt(s, 20);
        }
        yield* countryKeys();
        choice = 1;
        continue;
      }
      if (choice === 2) {
        yield* mapView();
        choice = 1;
        screen = true;
        continue;
      }
      if (choice === 3) return;
      // ALLY WITH.
      if (s) blankRows(s, 20, 23);
      choice = 0;
      nation = st.peek(NA + 36 + selected);
      if (s) {
        s.vtab(20);
        s.htab(2);
        s.print('ALLY WITH ');
        printNation(s, nation);
        s.print('?');
      }
      choice = yield* menu(ctx, 'ALLY', choice, 1, 2, yesNoItem(20, 24, 4), true);
      if (choice === 0) continue;
      if (!(yield* allianceRoll())) return;
    }
  }

  // ---- Part 9: the computer's choice of an alliance ----

  const dragonCount = (): number => {
    const hits = search(32, 19, 6);
    if (hits.length === 0) return 0;
    const fix = fixed(ctx, 'dragons-border');
    let dragons = 0;
    for (const h of hits) {
      const slot = fix ? h.slot : 255;
      const u = st.peek(SL + slot + 180 * side);
      if (typeOf(st, u) === 5) dragons = dragons + 1;
    }
    return dragons > 2 ? 1 : 0;
  };

  const computerChoice = (): void => {
    for (let j = 0; j <= 19; j++) st.poke(TU + 222 + j, 255);
    let listed = 0;
    basicFor(0, neutrals - 1, (j) => {
      if (listed < 20) {
        st.poke(TU + 222 + listed, j);
        listed = listed + 1;
      }
    });
    let pass = 0;
    let firstIdx = 0;
    let firstNation = 255;
    for (;;) {
      // A scan.
      let best = -1;
      let bestIdx = 0;
      let bestNation = 0;
      basicFor(0, listed - 1, (j) => {
        if (st.peek(TU + 222 + j) === 255) return;
        const n = st.peek(NA + 36 + j);
        const c = st.peek(NA + 60 + j);
        if (allegiance(st, n) < 110) return;
        if (c > best) {
          best = c;
          bestIdx = j;
          bestNation = n;
          st.poke(TU + 222 + j, 255);
          if (pass === 0) {
            firstIdx = j;
            firstNation = n;
          }
        }
      });
      if (best === -1) pass = 30;
      else if ((bestNation === 9 || bestNation === 22) && dragonCount() === 0) continue;
      // The strategy list.
      for (;;) {
        nation = st.peek(RX + pass);
        pass = pass + 1;
        if (pass > 23 || nation > 24) {
          selected = firstIdx;
          nation = firstNation;
          return;
        }
        readStatusOf(nation);
        if (status === 2) break;
      }
      ctx.rndKey?.('diplomacy', turn, side, 'choose', nation);
      const r1 = fac(ctx.rnd()).mul(100).st();
      if (nation === bestNation && (r1 < 90 || turn === 1)) {
        selected = bestIdx;
        nation = bestNation;
        return;
      }
      const r2 = fac(ctx.rnd()).mul(100).st();
      if (nation !== bestNation && r2 < 70 + 40 * (turn === 1 ? 1 : 0)) {
        selected = bestIdx;
        nation = bestNation;
        return;
      }
    }
  };

  // ---- Part 11: sending a diplomat ----

  const send = (): 'high' | 'same' | 'sent' => {
    const i = st.peek(NA + diplomat);
    readRatingOf(i);
    const target = st.peek(NA + 36 + selected);
    const total = rating + st.peek(NA + 134 + target);
    if (total > 25) return 'high';
    const old = st.peek(TU + 334 + i);
    if (old === target) return 'same';
    st.poke(NA + 134 + old, Math.abs(st.peek(NA + 134 + old) - rating));
    st.poke(NA + 134 + target, total);
    readStatusOf(old);
    if (status !== 2) noMission = Math.abs(noMission - 1);
    st.poke(TU + 334 + i, target);
    diplomatLine();
    return 'sent';
  };

  // ---- Part 12: the war ----

  function* war(): Generator<KeyWait, void, number> {
    warDeclared = 1;
    readStatusOf(nation);
    const a = allegiance(st, nation);
    const event = st.peek(UN + 28) === 1 ? 30 : 0;
    ctx.rndKey?.('diplomacy', turn, side, 'war', nation);
    const r = fac(ctx.rnd()).mul(100).st();
    const sided = 200 - a - event > r ? 1 : 0;
    st.poke(TU + 607 + nation, low + 50 * sided);
    if (s) {
      s.vtab(23);
      s.htab(2);
      if (!computer) {
        s.inverse();
        printNation(s, nation);
        s.print(' SIDED WITH ');
        printWord(s, sided);
        s.normal();
        pause(s, st);
      }
    }
    const listSide = side;
    side = sided;
    yield* joins(listSide);
    side = listSide;
    choice = 0;
    if (s) {
      s.home();
      s.call(3528);
    }
  }

  // ---- Part 13: the computer's war ----

  function* computerWar(): Generator<KeyWait, void, number> {
    let pass = 0;
    let decided = 0;
    let target = 0;
    for (;;) {
      nation = st.peek(RX + 25 + pass);
      pass = pass + 1;
      if (pass > 23 || nation > 24) return;
      readStatusOf(nation);
      if (status === 0 || status === 3 || status === 4) continue;
      if (decided !== 1) {
        target = nation;
        if (KNIGHTS.includes(target) && search(st.peek(NA + 84 + 2 * target), st.peek(NA + 85 + 2 * target), 8).length < 3) continue;
        if (status !== 1) {
          yield* war();
          return;
        }
        // Whitestone's ally.
        decided = 1;
        ctx.rndKey?.('diplomacy', turn, side, 'declare', target);
        if (fac(ctx.rnd()).mul(100).st() > 50) continue;
        if (target !== 19 && target !== 23) return;
        if (fac(ctx.rnd()).mul(100).st() > 75) return;
        let other = false;
        for (const n of [9, 5, 23]) {
          nation = n;
          if (readStatusOf(n) === 2) {
            other = true;
            break;
          }
        }
        if (!other) return;
      }
      // The last check.
      if (status === 1) return;
      if (search(st.peek(NA + 84 + 2 * nation), st.peek(NA + 85 + 2 * nation), 8).length < 6) return;
      yield* war();
      return;
    }
  }

  // ---- Part 14: the computer's diplomats ----

  const computerDiplomats = (): void => {
    basicFor(0, diplomats - 1, (d) => {
      diplomat = d;
      const i = st.peek(NA + diplomat);
      readRatingOf(i);
      let pass = 0;
      for (;;) {
        nation = st.peek(RX + pass);
        pass = pass + 1;
        if (pass > 23 || nation > 25) return;
        readStatusOf(nation);
        if (status !== 2) continue;
        let found = false;
        basicFor(0, neutrals - 1, (j) => {
          if (st.peek(NA + 36 + j) !== nation) return;
          selected = j;
          found = true;
          return 'break';
        });
        if (!found) continue;
        const a = allegiance(st, nation);
        const c = st.peek(NA + 60 + selected);
        const few = neutrals < 9 ? 1 : 0;
        const m = few * noMission;
        if (a > 170 + 5 * m || a < 70 - 10 * m) continue;
        const total = rating + st.peek(NA + 134 + nation);
        ctx.rndKey?.('diplomacy', turn, side, 'reassign', nation);
        // diplomacy.md, "Comparisons and the FAC": the allowance.
        const w1 = fac(ctx.rnd()).mul(6).add(9).st();
        const w2 = fac(20).divInto(c).add(w1).st();
        let want = fac(m).mul(6).add(w2).st();
        if (want > 23) want = 23;
        if (want < total) continue;
        if (send() === 'high') continue;
        return;
      }
    });
  };

  // ---- Part 10: the diplomat menus ----

  const diplomatItem = (s: ScreenApi, i: number): void => {
    s.vtab(22);
    s.htab([2, 10, 19, 28, 32, 37][i]!);
    s.print(labels[4 + i]!);
    s.normal();
  };

  function* diplomatMenus(): Generator<KeyWait, void, number> {
    for (;;) {
      // Step 1, the start.
      if (s) {
        s.home();
        s.call(3528);
      }
      diplomat = 0;
      choice = 0;
      if (diplomats === 0 || neutrals === 0) return;
      if (computer) {
        yield* computerWar();
        computerDiplomats();
        return;
      }
      let step = 2;
      for (;;) {
        if (step === 2) {
          if (s) {
            s.home();
            s.call(3528);
          }
          statusScreen();
          if (s) {
            s.vtab(17);
            s.htab(2);
            printWord(s, side);
            s.print(' DIPLOMATS:');
            s.num(diplomats);
            s.print('  NO MISSION:');
            s.num(noMission);
            s.cr();
            s.vtab(19);
            s.htab(2);
            s.inverse();
            s.print('#  RTG  HOME COUNTRY  MISSION COUNTRY');
            s.cr();
            s.normal();
          }
          step = 3;
        }
        if (step === 3) {
          diplomatLine();
          step = 4;
        }
        if (step === 4 && s) blankRows(s, 22, 23);
        if (step === 6) {
          if (s) {
            s.vtab(23);
            s.htab(2);
            s.inverse();
            s.print(message);
            pause(s, st);
            s.normal();
            blankRows(s, 23, 23);
          }
          choice = 0;
          step = 4;
          continue;
        }
        step = 5;
        choice = yield* menu(ctx, 'DIPLOMATS', choice, 5 - side, 6 - side, diplomatItem, false);
        if (choice === 0) {
          if (s) {
            s.vtab(22);
            s.htab(2);
            s.spc(38);
            listPrompt(s, 22);
          }
          yield* countryKeys();
          choice = 1;
          step = 4;
        } else if (choice === 1) {
          diplomat = diplomat + 1;
          if (diplomat > diplomats - 1) diplomat = 0;
          step = 3;
        } else if (choice === 2) {
          const r = send();
          if (r === 'high') {
            message = 'CANNOT TRANSFER. RATINGS TOO HIGH!!';
            step = 6;
          } else {
            choice = 1;
            step = r === 'same' ? 5 : 2;
          }
        } else if (choice === 3) {
          yield* mapView();
          choice = 1;
          break;
        } else if (choice === 4) {
          return;
        } else {
          // WAR: the question.
          if (s) {
            blankRows(s, 22, 23);
            s.vtab(22);
            s.htab(2);
            s.spc(38);
          }
          choice = 0;
          nation = st.peek(NA + 36 + selected);
          if (s) {
            s.vtab(22);
            s.htab(2);
            s.print('DECLARE WAR WITH ');
            printNation(s, nation);
            s.print('?');
          }
          choice = yield* menu(ctx, 'DECLARE WAR', choice, 1, 2, yesNoItem(22, 33, 3), true);
          if (choice === 0) {
            step = 4;
          } else {
            message = 'CANNOT DECLARE WAR!!';
            if (side === 0 && warDeclared === 0) {
              yield* war();
              break;
            }
            step = 6;
          }
        }
      }
    }
  }

  // ---- The alliance and the diplomats ----

  if (neutrals !== 0) {
    if (!computer) {
      yield* playerMenus();
    } else {
      if (s) {
        s.home();
        s.call(3528);
      }
      computerChoice();
      if (nation <= 24) yield* allianceRoll();
    }
    yield* diplomatMenus();
  }

  // ---- Part 19: the end ----

  if (s) {
    s.home();
    s.call(3528);
    wholeWindowCleared(s);
    s.home();
    s.call(3528);
  }
  if (side === 0) {
    st.poke(TU + 1, 1);
    return Module.Quests;
  }
  st.poke(TU + 1, st.peek(UN + 23));
  return Module.Status;
};
