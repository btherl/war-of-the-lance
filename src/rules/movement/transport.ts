// Module D's transports (docs/rules/movement.md, "The transports: DISPLAY UNITS, LOAD, UNLOAD"):
// the transport menu and its messages, DISPLAY UNITS, LOAD (the search for candidates, a pegasus's
// or griffon's own square, which units it can take, LOAD UNIT? and the load) and UNLOAD (each cargo
// unit in turn, the squares tried, the tests, the UNLOAD menu and the unload, with the core fix
// `unload-full`). A loaded unit is off the map, its U3 with bit 7 set and its U8 the transport; the
// cargo list is TU+252 to TU+261.

import { fixed } from '../../engine/fixes';
import { menu, pressSpace } from './keys';
import {
  at, baseline, boxScreen, cargoList, cantPutDown, clearBottomLine, clearBottomLines, closeCargoList, countryAt,
  cr, cursorDrawn, freeSlot, inverse, listing, loadFort, loadOrders, loadTargets, loadType, loadUnit, mapScreenAfresh,
  message, messagePause, nationStatus, normal, num, oneStepAway, placeSlot, print, printMenu, removeHere, say, search,
  slotSquare, squarePlain, stacking, terrainAt, unitName, unitPanel, windowCentred,
} from './pieces';
import { type PlaceFn, SL, TU, U, UD } from './vars';

const NO_UNITS_LOADED = 'NO UNITS LOADED';
const MAXIMUM_LOAD = 'MAXIMUM LOAD REACHED';
const CANNOT_LOAD = 'CANNOT LOAD!!';
/** The TRANSPORT menu's columns, by item. */
const TRANSPORT_COLUMNS = [0, 15, 21, 29];

/** A big unit, for the cargo's count: infantry, cavalry, Draconian. */
const isBig = (utype: number): boolean => utype < 2 || utype === 8;

export const TRANSPORT_PLACES: Record<string, PlaceFn> = {
  // (UN)LOAD chosen: the transport menu's start.
  *startTransportMenu(d) {
    d.anyLoaded = 0;
    for (let i = 0; i <= 9; i++) d.poke(TU + 252 + i, 255);
    d.sameSquareLoad = d.utype === 3 || d.utype === 4 ? 1 : 0;
    clearBottomLines(d);
    d.transportMoved = d.moved;
    d.transportUnit = d.selectedUnit;
    cargoList(d);
    d.menuChoice = 0;
    return 'transportMenu';
  },
  // The transport menu.
  *transportMenu(d) {
    yield* menu(d, {
      title: 'TRANSPORT',
      options: () => [31, 32, 33, 34].map((i) => d.menuText(i)),
      count: 4,
      rowLength: 4,
      get: () => d.menuChoice,
      set: (v) => { d.menuChoice = v; },
      draw: (i) => {
        at(d, 23, 1 + TRANSPORT_COLUMNS[i]!);
        printMenu(d, i + 31);
        normal(d);
      },
    });
    if ((d.menuChoice === 0 || d.menuChoice === 2) && (d.cargoCount === 0 || d.carrying === 0)) {
      d.messageText = NO_UNITS_LOADED;
      return 'transportMessage';
    }
    if (d.menuChoice === 1 && d.cargoCount === 10) {
      say(d, MAXIMUM_LOAD);
      print(d, MAXIMUM_LOAD);
      cr(d);
      return 'transportMessage';
    }
    if (d.menuChoice === 0) return 'displayUnits';
    if (d.menuChoice === 1) return 'startLoad';
    if (d.menuChoice === 2) return 'startUnload';
    return 'returnToUnit';
  },
  // The transport menu's message, then the menu again.
  *transportMessage(d) {
    say(d, d.messageText);
    clearBottomLine(d);
    inverse(d);
    print(d, d.messageText);
    messagePause(d);
    clearBottomLines(d);
    d.menuChoice = 0;
    d.unit = d.transportUnit;
    d.slot = d.peek(U(7) + d.unit);
    loadUnit(d);
    return 'transportMenu';
  },
  // DISPLAY UNITS.
  *displayUnits(d) {
    if (d.cargoCount !== 0) {
      boxScreen(d);
      for (d.scratchF = 0; d.scratchF <= d.cargoCount - 1; d.scratchF++) {
        d.unit = d.peek(TU + 252 + d.scratchF);
        d.slot = d.peek(U(7) + d.unit);
        loadUnit(d);
        at(d, 3 + 2 * d.scratchF, 3);
        num(d, d.scratchF + 1);
        print(d, ') ');
        unitName(d);
      }
      d.scratchF = d.cargoCount;
      at(d, 3 + 2 * d.scratchF, 3);
      yield* pressSpace(d, 'cargo');
    }
    d.menuChoice = 0;
    d.unit = d.transportUnit;
    loadTargets(d);
    d.slot = d.uslot;
    loadUnit(d);
    mapScreenAfresh(d);
    return 'transportMenu';
  },

  // LOAD: the search for the transport's own side's units within 1 square.
  *startLoad(d) {
    d.messageText = 'LOAD';
    const keptSlot = d.slot;
    d.slot = 255;
    d.side = 1 - d.side;
    d.searchReach = 1;
    const anyNear = search(d);
    d.side = 1 - d.side;
    d.slot = keptSlot;
    if (!anyNear) return 'cannotLoad';
    // A pegasus or griffon takes only the units in its own square.
    if (d.sameSquareLoad === 1) {
      let own = 0;
      slotSquare(d);
      d.nx = d.CX;
      d.ny = d.CY;
      listing(d);
      for (let i = 0; ; i++) {
        const other = d.listing[i]?.slot ?? 255;
        if (other !== d.slot) {
          d.found[own + 1] = other;
          own = own + 1;
        }
        if (i + 1 > d.stackCount - 1) break;
      }
      d.foundCount = own;
      if (own === 0) return 'cannotLoad';
    }
    // Which it can take.
    const transportNation = d.nation;
    const transportType = d.utype;
    d.stackCount = d.foundCount;
    d.loadableCount = 0;
    for (d.scratchG = 0; ; d.scratchG++) {
      d.unit = d.peek(SL + d.found[d.scratchG + 1]! + 180 * d.side);
      loadType(d);
      let take = !(d.utype >= 2 && d.utype <= 6);
      if (take && ((transportType === 6 && d.cargoBig === 3) || (transportType !== 6 && d.cargoBig === 1)) && isBig(d.utype)) take = false;
      if (take && (transportType === 3 || transportType === 4)) {
        loadOrders(d);
        if (d.nation !== transportNation) take = false;
      }
      if (take) {
        d.found[d.loadableCount + 1] = d.unit;
        d.loadableCount = d.loadableCount + 1;
      }
      if (d.scratchG + 1 > d.stackCount - 1) break;
    }
    d.scratchG = d.stackCount;
    if (d.loadableCount === 0) return 'cannotLoad';
    d.scratchG = 1;
    return 'askLoadUnit';
  },
  // LOAD UNIT?, each candidate in turn.
  *askLoadUnit(d) {
    d.menuChoice = 0;
    squarePlain(d, d.CX, d.CY);
    d.unit = d.found[d.scratchG]!;
    d.slot = d.peek(U(7) + d.unit);
    loadUnit(d);
    windowCentred(d);
    unitPanel(d);
    at(d, 24, 1);
    inverse(d);
    print(d, 'LOAD UNIT?');
    normal(d);
    print(d, '  ');
    yield* menu(d, {
      title: 'LOAD UNIT?',
      options: () => [19, 20, 24].map((i) => d.menuText(i)),
      count: 3,
      rowLength: 3,
      get: () => d.menuChoice,
      set: (v) => { d.menuChoice = v; },
      draw: (i) => {
        at(d, 24, 13 + 5 * i);
        printMenu(d, 19 + i + 3 * (i === 2 ? 1 : 0));
        normal(d);
      },
      redrawAll: true,
      unit: () => d.unit,
    });
    if (d.menuChoice === 0) {
      d.scratchG = d.scratchG + 1;
      if (d.scratchG > d.loadableCount) d.scratchG = 1;
      return 'askLoadUnit';
    }
    if (d.menuChoice === 1) return 'makeLoad';
    return 'returnToUnit';
  },
  // The load.
  *makeLoad(d) {
    loadTargets(d);
    slotSquare(d);
    d.poke(U(9) + d.unit, d.peek(UD + 4 * d.gslot + 2) - 64 - 17 * d.side);
    removeHere(d);
    squarePlain(d, d.CX, d.CY);
    d.poke(U(7) + d.unit, 255);
    d.poke(SL + d.slot + 180 * d.side, 255);
    d.poke(TU + 252 + d.cargoCount, d.unit);
    d.poke(U(3) + d.unit, d.nation + (128 + 32 * d.patrol));
    d.poke(U(8) + d.unit, d.selectedUnit);
    loadType(d);
    if (isBig(d.utype)) d.cargoBig = d.cargoBig + 1;
    d.unit = d.selectedUnit;
    d.slot = d.peek(U(7) + d.unit);
    loadUnit(d);
    d.poke(U(3) + d.unit, d.nation + (128 + 32 * d.patrol));
    d.anyLoaded = 1;
    d.cargoCount = d.cargoCount + 1;
    d.loadableCount = d.loadableCount - 1;
    d.unit = d.transportUnit;
    loadTargets(d);
    d.slot = d.uslot;
    loadUnit(d);
    baseline(d);
    d.menuChoice = 0;
    if (d.cargoCount === 10 || d.loadableCount === 0) return 'enterUnitMenu';
    return 'startLoad';
  },
  // Nothing to load.
  *cannotLoad(d) {
    if (d.anyLoaded !== 1) {
      say(d, CANNOT_LOAD);
      message(d, CANNOT_LOAD);
    }
    return 'returnToUnit';
  },

  // UNLOAD: its start.
  *startUnload(d) {
    d.unloadTotal = d.cargoCount;
    d.cargoIndex = 1;
    d.destX = d.CX;
    d.destY = d.CY;
    d.nx = d.CX;
    d.ny = d.CY;
    terrainAt(d);
    d.fromTerrain = d.terrain;
    return 'nextCargoUnit';
  },
  // Each cargo unit in turn, the transport's own square first.
  *nextCargoUnit(d) {
    d.menuChoice = 0;
    squarePlain(d, d.CX, d.CY);
    d.unit = d.peek(TU + 251 + d.cargoIndex);
    loadTargets(d);
    d.slot = d.uslot;
    loadUnit(d);
    d.unloadTry = 0;
    d.CX = d.destX;
    d.CY = d.destY;
    d.nx = d.destX;
    d.ny = d.destY;
    return 'testUnloadSquare';
  },
  // The next square.
  *nextUnloadSquare(d) {
    for (;;) {
      if (d.sameSquareLoad === 1) return 'finishCargoUnit';
      squarePlain(d, d.CX, d.CY);
      d.unloadTry = d.unloadTry + 1;
      if (d.unloadTry > 8) return 'finishCargoUnit';
      d.CX = d.destX;
      d.CY = d.destY;
      if (!oneStepAway(d, d.unloadTry)) return 'testUnloadSquare';
    }
  },
  // May the unit go to (nx, ny)? Then UNLOAD offered.
  *testUnloadSquare(d) {
    if (cantPutDown(d)) return 'nextUnloadSquare';
    const t = d.terrain;
    const from = d.fromTerrain;
    if ((t === 15 && from !== 5 && from !== 6) || (t === 5 && from !== 15 && from !== 6)) return 'nextUnloadSquare';
    listing(d);
    if ((d.stackCount > 0 && d.stackSide !== d.side) || d.stackCount === 10) return 'nextUnloadSquare';
    d.selectedUnit = d.unit;
    stacking(d);
    d.selectedUnit = d.transportUnit;
    if (d.limitsBroken === 1 || (d.limitsBroken > 1 && fixed(d.ctx, 'stack-limits'))) return 'nextUnloadSquare';
    countryAt(d);
    if (d.country !== 27) {
      const ownNation = d.nation;
      d.nation = d.country;
      nationStatus(d);
      d.nation = ownNation;
      if (d.natStatus === 2) return 'nextUnloadSquare';
    }
    // UNLOAD offered on the square.
    unitPanel(d);
    d.CX = d.nx;
    d.CY = d.ny;
    cursorDrawn(d);
    const n = 3 - d.sameSquareLoad;
    yield* menu(d, {
      title: 'UNLOAD',
      options: () => Array.from({ length: n }, (_, i) => d.menuText(35 + i)),
      count: n,
      rowLength: n,
      get: () => d.menuChoice,
      set: (v) => { d.menuChoice = v; },
      draw: (i) => {
        at(d, 24, 1 + 13 * (i === 1 ? 1 : 0) + 19 * (i === 2 ? 1 : 0));
        printMenu(d, 35 + i);
        normal(d);
      },
      unit: () => d.unit,
      at: () => [d.nx, d.ny],
    });
    if (d.menuChoice === 0) return 'makeUnload';
    if (d.menuChoice === 1) return 'returnToUnit';
    return 'nextUnloadSquare';
  },
  // The unload.
  *makeUnload(d) {
    const free = freeSlot(d);
    if (!free && fixed(d.ctx, 'unload-full')) return 'returnToUnit';
    loadTargets(d);
    d.poke(UD + 4 * d.gslot + 2, d.targetY + 64 + 17 * d.side);
    d.poke(U(9) + d.unit, 63);
    placeSlot(d, d.side, d.slot, d.nx, d.ny);
    squarePlain(d, d.nx, d.ny);
    d.poke(SL + d.slot + 180 * d.side, d.unit);
    d.poke(U(7) + d.unit, d.slot);
    loadFort(d);
    d.poke(U(4) + d.unit, d.race);
    d.poke(U(3) + d.unit, d.nation + 32 * d.patrol);
    d.poke(U(8) + d.unit, 0);
    let movesByte = d.op + 64 * d.moved;
    if (d.transportMoved === 1 && d.utype < 9) movesByte = 64;
    d.poke(U(2) + d.unit, movesByte);
    d.poke(TU + 251 + d.cargoIndex, 255);
    if (isBig(d.utype)) d.cargoBig = d.cargoBig - 1;
    d.menuChoice = 0;
    d.unit = d.selectedUnit;
    d.slot = d.peek(U(7) + d.unit);
    loadUnit(d);
    d.cargoCount = d.cargoCount - 1;
    if (d.cargoCount === 0) {
      d.poke(U(3) + d.unit, d.nation + 32 * d.patrol);
      d.carrying = 0;
    }
    baseline(d);
    return 'finishCargoUnit';
  },
  // The next cargo unit, or the end.
  *finishCargoUnit(d) {
    d.cargoIndex = d.cargoIndex + 1;
    if (d.cargoIndex > d.unloadTotal) {
      d.menuChoice = 0;
      clearBottomLines(d);
      closeCargoList(d);
      return 'returnToUnit';
    }
    return 'nextCargoUnit';
  },
};
