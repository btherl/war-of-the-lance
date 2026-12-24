// The opening menu's defaults, for the new game and its callers alike.

import type { NewGameOptions } from './api';

/** Module U's defaults (lines 1100–1110). */
export const DEFAULT_OPTIONS: NewGameOptions = {
  highlordComputer: true,
  scenario: true,
  level: 3,
  strengthHighlord: 3,
  strengthWhitestone: 3,
  replacementsHighlord: 3,
  replacementsWhitestone: 3,
  allianceLevel: 3,
};
