// Module D, the movement phase of a human side (module 4), written from docs/rules/movement.md: the
// main menu and its map cursor (CURSOR, GET, RECON, LAST, QUAD, MAP, MENU), MENU's COMBAT, SAVE and
// DELAY, a unit selected and its menu, NEXT and PATROL; MOVE and what follows a move are in
// move.ts, the attack orders and the items in orders.ts, the transports in transport.ts, the pieces
// they share in pieces.ts and the key reader and menus in keys.ts.
//
// D is one loop of labelled places joined by jumps (the doc's "D's places, in one table"), each
// here a function of D's variables (vars.ts) that yields its waits and says where D goes next:
// another place, or the number D returns: 0 for the full-map view, 7 for SAVE, 10 for J.

import type { KeyWait, ModuleStart } from '../../engine/api';
import { fac } from '../../engine/applesoft/fac';
import { Module } from '../../engine/rules/context';
import type { Keys } from '../../engine/rules/context';
import { cursorWait, menu, menuKeys, type MenuSpec, pressSpace, readKey } from './keys';
import { MOVE_PLACES } from './move';
import { ORDER_PLACES } from './orders';
import {
  at, baseline, bottomLine, boxScreen, clearBottomLine, clearBottomLines, cr, heading, inverse, listing, loadOrders, loadTroops,
  loadType, loadUnit, mapScreenAfresh, normal, num, patrolNearby, print, printMenu, prompt, say, slotSquare, spc,
  squarePlain, unitName, unitPanel, windowCentred, writeOrders,
} from './pieces';
import { TRANSPORT_PLACES } from './transport';
import { D, type Go, type PlaceFn, SL, TU, U, UN } from './vars';

const SPACE = 32;
/** The main menu's and MENU's columns, by item. */
const MAIN_COLUMNS = [0, 7, 11, 17, 22, 27, 31];
const MENU_COLUMNS = [0, 8, 14, 20];
/** The unit menu's items shown (Y) and not (N), by unit type. */
function itemsShown(utype: number): string {
  if (utype === 2) return 'YYYYNYY';
  if (utype === 3 || utype === 4 || utype === 6) return 'YYYYNYN';
  if (utype === 5) return 'YYYYNNN';
  return 'YYYYYNN';
}
/** The unit menu's places, by the chosen item's number among all seven. */
const UNIT_ITEMS: Record<number, string> = { 1: 'startMove', 2: 'startStopCheck', 3: 'selectTarget', 4: 'startNext', 5: 'startItem', 6: 'startTransportMenu', 7: 'togglePatrol' };

/** RECON's estimate, the factor: 70 + RND × (256 ÷ 4), stored. */
export const reconFactor = (r: number): number => fac(4).divInto(256).mul(r).add(70).st();
/** RECON's estimate: troops = INT(sum × (factor ÷ 100)), stored. */
export const reconTroops = (sum: number, factor: number): number => fac(100).divInto(factor).mul(sum).int().st();

/** The main menu, in the menus' common pattern. */
function mainMenu(d: D): MenuSpec {
  return {
    title: 'MOVEMENT',
    options: () => [0, 1, 2, 3, 4, 5, 6].map((i) => d.menuText(i)),
    count: 7,
    rowLength: 7,
    get: () => d.menuChoice,
    set: (v) => { d.menuChoice = v; },
    draw: (i) => {
      at(d, 23, 1 + MAIN_COLUMNS[i]!);
      printMenu(d, i);
      normal(d);
    },
    bottom: true,
  };
}

/** GET's list: line `scratchG`. */
function getLine(d: D): void {
  if (d.scratchG < d.stackCount) {
    d.slot = d.peek(UN + d.scratchG);
    d.unit = d.peek(d.slot + SL + 180 * d.side);
    loadUnit(d);
  }
  at(d, 2 + 2 * d.scratchG, 3);
  num(d, d.scratchG + 1);
  print(d, ')');
  normal(d);
  at(d, 2 + 2 * d.scratchG, 7);
  if (d.scratchG === d.stackCount) {
    print(d, 'EXIT');
    cr(d);
  } else {
    unitName(d);
  }
}

const MAIN_PLACES: Record<string, PlaceFn> = {
  // D's start.
  *startPhase(d) {
    d.turn = d.peek(TU);
    d.side = d.peek(TU + 1);
    if (d.fromMap) {
      d.CX = d.peek(TU + 6);
      d.CY = d.peek(TU + 7);
    } else {
      d.CX = 41 - 14 * d.side;
      d.CY = 21;
      d.poke(TU + 16, d.CX);
      d.poke(TU + 17, d.CY);
    }
    mapScreenAfresh(d);
    return 'resetMainMenu';
  },
  // The main menu.
  *resetMainMenu(d) {
    d.menuChoice = 0;
    return 'showMainMenu';
  },
  *showMainMenu(d) {
    heading(d);
    yield* menu(d, mainMenu(d));
    return 'chooseCommand';
  },
  *mainMenuKeys(d) {
    yield* menuKeys(d, mainMenu(d));
    return 'chooseCommand';
  },
  *chooseCommand(d) {
    d.moveChoice = 0;
    return ['cursorCommand', 'getUnit', 'recon', 'lastSquare', 'quadSquare', 'exitToMap', 'startMenu'][d.menuChoice]!;
  },
  // CURSOR.
  *cursorHeading(d) {
    heading(d);
    bottomLine(d);
    return 'cursorCommand';
  },
  *cursorCommand(d) {
    prompt(d, 'MOVE CURSOR');
    yield* cursorWait(d, 'MOVE CURSOR');
    d.menuChoice = 1;
    clearBottomLines(d);
    return 'showMainMenu';
  },
  // GET.
  *getUnit(d) {
    listing(d);
    if (d.stackCount === 0) return 'cursorCommand';
    if (d.stackSide !== d.side && d.turn <= d.peek(TU + 3)) return 'mainMenuKeys';
    if (d.stackCount === 1) return 'selectUnit';
    boxScreen(d);
    d.side = d.stackSide;
    let selected = 0;
    for (d.scratchG = 0; d.scratchG <= d.stackCount; d.scratchG++) {
      if (d.scratchG === selected) inverse(d);
      getLine(d);
    }
    for (;;) {
      d.keyMode = 99;
      d.drawnItem = selected;
      yield* readKey(d, (): KeyWait => ({
        kind: 'menu',
        title: 'UNITS',
        options: [...Array.from({ length: d.stackCount }, (_, i) => `UNIT ${i + 1}`), 'EXIT'],
        selected,
      }));
      if (d.KY === SPACE) break;
      if (d.arrowCode < 3) continue;
      selected = selected + (7 - 2 * d.arrowCode);
      if (selected < 0) selected = d.stackCount;
      if (selected > d.stackCount) selected = 0;
      d.scratchG = d.drawnItem;
      getLine(d);
      d.scratchG = selected;
      inverse(d);
      getLine(d);
    }
    if (selected === d.stackCount) {
      mapScreenAfresh(d);
      return 'resetMainMenu';
    }
    d.poke(UN, d.peek(UN + selected));
    mapScreenAfresh(d);
    return 'selectUnit';
  },
  // RECON.
  *recon(d) {
    listing(d);
    if (d.stackCount === 0 || d.stackSide === d.side) return 'cursorHeading';
    let sum = 1;
    for (d.scratchG = 1; ; d.scratchG++) {
      d.slot = d.listing[d.scratchG - 1]!.slot;
      d.unit = d.peek(d.slot + SL + 180 * d.stackSide);
      loadTroops(d);
      sum = d.troops + sum;
      if (d.scratchG + 1 > d.stackCount) break;
    }
    clearBottomLines(d);
    at(d, 22, 1);
    d.ctx.rndKey?.('recon', d.peek(TU), d.side, d.nx, d.ny);
    const r = d.ctx.rnd();
    d.troops = reconTroops(sum, reconFactor(r));
    say(d, `ENEMY STRENGTH: ${d.troops}`);
    print(d, 'ENEMY STRENGTH: ');
    num(d, d.troops);
    cr(d);
    at(d, 24, 1);
    yield* pressSpace(d, 'enemy strength');
    return 'cursorHeading';
  },
  // LAST.
  *lastSquare(d) {
    d.CX = d.peek(TU + 16);
    d.CY = d.peek(TU + 17);
    windowCentred(d);
    return 'cursorHeading';
  },
  // QUAD.
  *quadSquare(d) {
    clearBottomLines(d);
    at(d, 21, 13);
    inverse(d);
    print(d, 'QUADRANT MAP');
    cr(d);
    normal(d);
    let quadrant = 4;
    yield* menu(d, {
      title: 'QUADRANT MAP',
      options: () => ['1', '2', '3', '4', '5', '6', '7', '8', '9'],
      count: 9,
      rowLength: 3,
      get: () => quadrant,
      set: (v) => { quadrant = v; },
      draw: (i) => {
        const row = Math.floor(i / 3);
        at(d, 22 + row, 13 + 6 * (i - 3 * row));
        num(d, i + 1);
        normal(d);
      },
    });
    const quadrantRow = Math.floor(quadrant / 3);
    d.CX = 14 + 20 * (quadrant - 3 * quadrantRow);
    d.CY = 12 + 9 * quadrantRow + 6 * (quadrantRow === 2 ? 1 : 0);
    windowCentred(d);
    clearBottomLines(d);
    return 'cursorHeading';
  },
  // MAP: D's exit 0.
  *exitToMap(d) {
    const s = d.scr;
    if (s) {
      s.home();
      s.call(3528);
      s.poke(880, 1 - s.peek(880));
    }
    d.poke(TU + 6, d.CX);
    d.poke(TU + 7, d.CY);
    s?.poke(9, 0);
    return Module.MapView;
  },
  // MENU.
  *startMenu(d) {
    d.menuChoice = 0;
    at(d, 23, 1);
    spc(d, 37);
    return 'menuScreen';
  },
  *menuScreen(d) {
    heading(d);
    yield* menu(d, {
      title: 'MENU',
      options: () => [7, 8, 9, 10].map((i) => d.menuText(i)),
      count: 4,
      rowLength: 4,
      get: () => d.menuChoice,
      set: (v) => { d.menuChoice = v; },
      draw: (i) => {
        at(d, 23, 1 + MENU_COLUMNS[i]!);
        printMenu(d, i + 7);
        if (i === 3) {
          print(d, '(');
          num(d, d.peek(UN + 30));
          print(d, ')');
        }
        normal(d);
      },
      bottom: true,
    });
    return ['commenceCombat', 'saveGame', 'cursorHeading', 'changeDelay'][d.menuChoice]!;
  },
  // DELAY.
  *changeDelay(d) {
    let delay = 1 + d.peek(UN + 30);
    if (delay > 9) delay = 1;
    d.poke(UN + 30, delay);
    return 'menuScreen';
  },
  // SAVE: D's exit 7.
  *saveGame(d) {
    d.scr?.poke(9, 7);
    return Module.Save;
  },
  // COMBAT and COMMENCE COMBAT?
  *commenceCombat(d) {
    if (d.turn > d.peek(TU + 3)) return 'resetMainMenu';
    clearBottomLines(d);
    inverse(d);
    at(d, 22, 8);
    print(d, 'COMMENCE COMBAT?');
    normal(d);
    print(d, ' ');
    d.menuChoice = 0;
    yield* menu(d, {
      title: 'COMMENCE COMBAT?',
      options: () => [d.menuText(19), d.menuText(20)],
      count: 2,
      rowLength: 2,
      get: () => d.menuChoice,
      set: (v) => { d.menuChoice = v; },
      draw: (i) => {
        at(d, 22, 25 + 3 * i);
        printMenu(d, 19 + i);
        normal(d);
      },
      redrawAll: true,
    });
    if (d.menuChoice === 0) return 'resetMainMenu';
    d.scr?.poke(9, 10);
    d.poke(UN, 1);
    return Module.Naval;
  },
  // A unit selected.
  *selectUnit(d) {
    d.poke(TU + 16, d.nx);
    d.poke(TU + 17, d.ny);
    d.stopValue = 0;
    d.slot = d.peek(UN);
    d.side = d.stackSide;
    d.unit = d.peek(d.slot + SL + 180 * d.side);
    loadUnit(d);
    d.menuChoice = 0;
    d.selectedUnit = d.unit;
    if (d.utype === 2 && patrolNearby(d)) {
      d.patrol = 2;
      writeOrders(d);
    }
    return 'findMovementClass';
  },
  *findMovementClass(d) {
    if (d.stopValue === 0) baseline(d);
    const ut = d.utype;
    d.mclass = 2 * (ut === 2 ? 1 : 0) + (ut >= 3 && ut <= 6 ? 1 : 0) + 3 * (ut === 9 ? 1 : 0);
    return 'reloadUnit';
  },
  *reloadUnit(d) {
    d.selectedUnit = d.unit;
    slotSquare(d);
    windowCentred(d);
    return 'enterUnitMenu';
  },
  *enterUnitMenu(d) {
    unitPanel(d);
    if (d.moveChoice === 3) return 'autoDirection';
    return 'unitMenu';
  },
  // The unit menu.
  *unitMenu(d) {
    clearBottomLine(d);
    d.messageText = itemsShown(d.utype);
    const shown = (): string[] => {
      const out: string[] = [];
      for (let i = 1; i <= 7; i++) if (d.messageText[i - 1] !== 'N') out.push(d.menuText(i + 11));
      return out;
    };
    for (;;) {
      at(d, 24, 1);
      let position = 0;
      for (let i = 1; i <= 7; i++) {
        if (d.messageText[i - 1] === 'N') continue;
        if (position === d.menuChoice) {
          inverse(d);
          d.scratchD = i;
        }
        printMenu(d, i + 11);
        normal(d);
        print(d, ' ');
        position = position + 1;
      }
      d.keyMode = 0;
      d.scratchB = position;
      d.scratchC = position;
      d.selectedItem = d.menuChoice;
      yield* readKey(d, () => ({ kind: 'menu', title: 'UNIT', options: shown(), selected: d.menuChoice }));
      d.menuChoice = d.selectedItem;
      if (d.KY === SPACE) break;
    }
    d.destX = d.CX;
    d.destY = d.CY;
    return UNIT_ITEMS[d.scratchD] ?? 'unitMenuFallback';
  },
  // The unit menu's jump with no target (never reached): selects item 1 and reopens the
  // menu. The original clears the bottom line instead.
  *unitMenuFallback(d) {
    d.menuChoice = 1;
    return 'enterUnitMenu';
  },
  // PATROL.
  *togglePatrol(d) {
    loadOrders(d);
    d.patrol = Math.abs(1 - d.patrol);
    writeOrders(d);
    d.menuChoice = 1;
    return 'enterUnitMenu';
  },
  // NEXT.
  *startNext(d) {
    d.menuChoice = 2;
    return 'stopCheck';
  },
  *findNextUnit(d) {
    for (;;) {
      d.unit = d.unit + 1;
      if (d.unit > 254) d.unit = 0;
      d.slot = d.peek(U(7) + d.unit);
      if (d.slot === 255) continue;
      if (d.CX < 255) squarePlain(d, d.CX, d.CY);
      loadType(d);
      if (d.owner !== d.side) continue;
      slotSquare(d);
      if (d.CX === 255) continue;
      break;
    }
    loadUnit(d);
    d.nx = d.CX;
    d.ny = d.CY;
    d.poke(UN, d.slot);
    windowCentred(d);
    return 'selectUnit';
  },
};

/** Every place of D. */
const PLACES: Record<string, PlaceFn> = { ...MAIN_PLACES, ...MOVE_PLACES, ...ORDER_PLACES, ...TRANSPORT_PLACES };

/** Module D: the movement phase. */
export const movementPhase: ModuleStart = function* movementPhase(ctx, entry): Keys {
  const d = new D(ctx, entry.fromMap);
  let place: Go = 'startPhase';
  for (;;) {
    const f: PlaceFn | undefined = PLACES[place as string];
    if (!f) throw new Error(`D has no place ${String(place)}`);
    const go: Go = yield* f(d);
    if (typeof go === 'number') return go;
    place = go;
  }
};
