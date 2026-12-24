// The foundations: the code under the modules. DRAW.F's map routines (drawf), the screen
// (screen), the map display (mapDisplay), the news pictures (pictures), the start (start: HELLO's
// memory and module U's new game) and the loaders (loader: what V1-V6 load and do between
// modules) are all clean-room code (NEW_FOUNDATIONS, src/rules/index.ts): DRAW.F's
// map routines (src/rules/map/routines.ts), the screen (src/rules/screen/screen.ts), the map
// display (src/rules/screen/map-display.ts), the news pictures (src/rules/screen/pictures.ts),
// the start (src/rules/start/) and the loaders (src/rules/frame/loader.ts).
// Everything else imports the foundations' functions from here, which forward to that code. The
// clean-room code (src/rules/) never imports this file.

import type { AnimationFactory, DrawFApi, LoaderApi, ScreenApi, StartApi } from './api';
import type { StateBlock } from './state/block';
import { NEW_FOUNDATIONS } from '../rules/index';

// ---------------------------------------------------------------------------------------
// DRAW.F's map routines.

export const loadMapTables: DrawFApi['loadMapTables'] = (wlInit, drawF) => NEW_FOUNDATIONS.drawf.loadMapTables(wlInit, drawF);
export const unitsInSquare: DrawFApi['unitsInSquare'] = (s, t, x, y) => NEW_FOUNDATIONS.drawf.unitsInSquare(s, t, x, y);
export const placeUnit: DrawFApi['placeUnit'] = (s, t, side, slot, x, y) => NEW_FOUNDATIONS.drawf.placeUnit(s, t, side, slot, x, y);
export const removeUnit: DrawFApi['removeUnit'] = (s, t, side, slot) => NEW_FOUNDATIONS.drawf.removeUnit(s, t, side, slot);
export const moveOneSquare: DrawFApi['moveOneSquare'] = (s, t, side, slot, d) => NEW_FOUNDATIONS.drawf.moveOneSquare(s, t, side, slot, d);
export const zoneOfControl: DrawFApi['zoneOfControl'] = (s, t, side, x, y) => NEW_FOUNDATIONS.drawf.zoneOfControl(s, t, side, x, y);
export const searchUnits: DrawFApi['searchUnits'] = (s, t, p) => NEW_FOUNDATIONS.drawf.searchUnits(s, t, p);
export const searchReaches: DrawFApi['searchReaches'] = (t, x0, y0, x1, y1, range) => NEW_FOUNDATIONS.drawf.searchReaches(t, x0, y0, x1, y1, range);
export const tile: DrawFApi['tile'] = (s, t, x, y) => NEW_FOUNDATIONS.drawf.tile(s, t, x, y);

// ---------------------------------------------------------------------------------------
// The screen, the map display and the pictures.

/** A screen on `state` (main memory `ram`, or zeros), with the current map display. */
export function makeScreen(state: StateBlock, ram?: Uint8Array): ScreenApi {
  return NEW_FOUNDATIONS.screen(state, ram, NEW_FOUNDATIONS.mapDisplay);
}

/** The news pictures on a screen. */
export const makeAnimation: AnimationFactory = (screen) => NEW_FOUNDATIONS.pictures(screen);

// ---------------------------------------------------------------------------------------
// The start.

/** The state block and the screen (from `makeScreen`) as HELLO leaves them. */
export const boot = (files: Parameters<StartApi['boot']>[0]): ReturnType<StartApi['boot']> => NEW_FOUNDATIONS.start.boot(files, makeScreen);
export const loadGameData: StartApi['loadGameData'] = (s, files, scenario) => NEW_FOUNDATIONS.start.loadGameData(s, files, scenario);
export const chooseStrategy: StartApi['chooseStrategy'] = (s, scenario, rnd) => NEW_FOUNDATIONS.start.chooseStrategy(s, scenario, rnd);
export const applyOptions: StartApi['applyOptions'] = (s, options) => NEW_FOUNDATIONS.start.applyOptions(s, options);
export const newGame: StartApi['newGame'] = (disks, options, rnd) => NEW_FOUNDATIONS.start.newGame(disks, options, rnd);

// ---------------------------------------------------------------------------------------
// The loaders.

export const recall: LoaderApi['recall'] = (s, data, addr, screen) => NEW_FOUNDATIONS.loader.recall(s, data, addr, screen);
export const enterModule: LoaderApi['enterModule'] = (s, files, next, screen) => NEW_FOUNDATIONS.loader.enterModule(s, files, next, screen);
export const leaveBattleDisplay: LoaderApi['leaveBattleDisplay'] = (s, files, screen) => NEW_FOUNDATIONS.loader.leaveBattleDisplay(s, files, screen);
export const enterMapView: LoaderApi['enterMapView'] = (screen, files) => NEW_FOUNDATIONS.loader.enterMapView(screen, files);
