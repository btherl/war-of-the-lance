// The table of the modules and foundations of the rules (written from docs/rules/): NEW_MODULES
// holds each module's start by its number (the driver, src/engine/modules.ts, runs them), and
// NEW_FOUNDATIONS the foundations under them (the map routines, the screen, the map display, the
// pictures, the start and the loaders), which src/engine/foundations.ts forwards to.

import type { FoundationImpls, ModuleStart } from '../engine/api';
import { Module } from '../engine/rules/context';
import { landBattle } from './combat/battle';
import { battleDisplay } from './combat/battle-display';
import { seaBattles } from './combat/naval';
import { battleOrders } from './combat/setup';
import { movesPhase } from './computer/moves';
import { objectivesPhase } from './computer/objectives';
import { diplomacyPhase } from './diplomacy/diplomacy';
import { loader } from './frame/loader';
import { turnMessages } from './frame/messages';
import { openingMenu } from './frame/opening';
import { savePhase } from './frame/save';
import { statusPhase } from './frame/status';
import { startTurn } from './frame/turn-start';
import { mapRoutines } from './map/routines';
import { movementPhase } from './movement/phase';
import { questPhase } from './quests/quests';
import { reinforcementPhase } from './reinforcements/reinforcements';
import { createMapDisplay } from './screen/map-display';
import { createPictures } from './screen/pictures';
import { createScreen } from './screen/screen';
import { start } from './start/new-game';
import { subversionPhase } from './subversion/subversion';
import { acceleratorMenu, titleScreen } from './title';

/** Each module's start, by its number. */
export const NEW_MODULES: Partial<Record<Module, ModuleStart>> = {
  [Module.Title]: titleScreen,
  [Module.Setup]: acceleratorMenu,
  [Module.Opening]: openingMenu,
  [Module.ComputerTurn]: objectivesPhase,
  [Module.ComputerMoves]: movesPhase,
  [Module.Movement]: movementPhase,
  [Module.Save]: savePhase,
  [Module.Combat]: battleOrders,
  [Module.Battle]: landBattle,
  [Module.BattleDisplay]: battleDisplay,
  [Module.Naval]: seaBattles,
  [Module.Messages]: turnMessages,
  [Module.NextTurn]: startTurn,
  [Module.Status]: statusPhase,
  [Module.Quests]: questPhase,
  [Module.Reinforcements]: reinforcementPhase,
  [Module.Subversion]: subversionPhase,
  [Module.Diplomacy]: diplomacyPhase,
};

/** The foundations. */
export const NEW_FOUNDATIONS: FoundationImpls = {
  drawf: mapRoutines,
  screen: createScreen,
  mapDisplay: createMapDisplay,
  pictures: createPictures,
  start,
  loader,
};
