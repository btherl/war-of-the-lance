// The new game, written from docs/rules/start.md ("The new game"): module U's starting data
// (lines 9905–9909), the computer Highlord's strategy (lines 9915, 10000–10100) and the
// options (lines 97–109), and newGame, which runs the three on a fresh state block with N.TER
// loaded between the first two. With boot, they make `start`.

import type { FileSource, NewGameOptions, StartApi } from '../../engine/api';
import { fac } from '../../engine/applesoft/fac';
import { StateBlock } from '../../engine/state/block';
import type { OriginalDisks } from '../../original/rdos';
import { boot } from './boot';

/** The computer Highlord's strategy lists start here (RX); RX+50 holds the strategy number. */
const RX = 64280;

/** The campaign's files, in the order they are loaded, with their addresses. */
const CAMPAIGN_FILES: ReadonlyArray<readonly [string, number]> = [
  ['WL.MAP', 0xedf8],
  ['WL.DAT', 0xd000],
  ['WL.UNT', 0xe7b8],
  ['WL2.DAT', 0xde53],
];

/** N.TER, the map's terrain table, at TU+94. */
const N_TER = 56265;

/** The run of 255s that ends each first list (255 ends a list). */
const TAIL = [255, 255, 255, 255, 255, 255, 255, 255];

/** U's four strategies (U lines 20000–20072): for each, RX+0 to RX+24, then RX+25 to RX+49. */
const STRATEGIES: ReadonlyArray<readonly [readonly number[], readonly number[]]> = [
  [
    [7, 6, 0, 11, 8, 17, 22, 9, 10, 20, 21, 15, 24, 5, 16, 18, 4, ...TAIL],
    [7, 13, 2, 18, 22, 9, 19, 23, 5, 15, 1, 14, 4, 3, 16, 21, 20, 17, 24, 0, 6, 8, 11, 255, 255],
  ],
  [
    [7, 0, 6, 8, 11, 17, 22, 9, 10, 20, 21, 15, 24, 5, 16, 18, 4, ...TAIL],
    [7, 18, 2, 13, 22, 9, 19, 23, 5, 15, 1, 4, 14, 3, 17, 24, 0, 20, 21, 16, 6, 11, 8, 255, 255],
  ],
  [
    [7, 6, 8, 22, 9, 0, 11, 17, 10, 15, 20, 21, 24, 16, 5, 4, 18, ...TAIL],
    [7, 13, 2, 22, 9, 19, 23, 5, 15, 1, 14, 3, 4, 16, 21, 20, 17, 0, 24, 18, 6, 8, 11, 255, 255],
  ],
  [
    [22, 9, 6, 7, 8, 11, 0, 17, 10, 15, 20, 21, 24, 16, 5, 4, 18, ...TAIL],
    [13, 22, 9, 19, 23, 5, 15, 1, 14, 3, 4, 17, 6, 7, 2, 24, 0, 18, 20, 21, 16, 8, 11, 255, 255],
  ],
];

export function loadGameData(s: StateBlock, files: FileSource, scenario: boolean): void {
  if (scenario) {
    s.load(files('SCEN.DAT'), 0xd000);
    return;
  }
  for (const [name, addr] of CAMPAIGN_FILES) s.load(files(name), addr);
}

export function chooseStrategy(s: StateBlock, scenario: boolean, rnd: () => number): void {
  s.poke(56469, 0);
  s.poke(56499, 0);
  // A = RND(RD) * 100, in this order: RND into the FAC, times 100, stored.
  const a = fac(rnd()).mul(100).st();
  const b = scenario ? (a > 50 ? 1 : 0) : (a > 30 ? 1 : 0) + (a > 60 ? 1 : 0) + (a > 80 ? 1 : 0);
  s.poke(RX + 50, b);
  const [first, second] = STRATEGIES[b]!;
  for (let i = 0; i < 25; i++) s.poke(RX + i, first[i]!);
  for (let i = 0; i < 25; i++) s.poke(RX + 25 + i, second[i]!);
}

export function applyOptions(s: StateBlock, options: NewGameOptions): void {
  s.poke(56160, options.level);
  s.poke(56501, options.strengthHighlord);
  s.poke(56502, options.strengthWhitestone);
  s.poke(56163, options.replacementsHighlord);
  s.poke(56164, options.replacementsWhitestone);
  s.poke(56165, options.allianceLevel);
  s.poke(56158, options.highlordComputer ? 1 : 0);
  s.poke(56170, 1);
}

export function newGame(disks: OriginalDisks, options: NewGameOptions, rnd: () => number): StateBlock {
  const s = new StateBlock();
  loadGameData(s, (name) => disks.scenario.file(name), options.scenario);
  s.load(disks.gameBack.file('N.TER'), N_TER);
  chooseStrategy(s, options.scenario, rnd);
  applyOptions(s, options);
  return s;
}

/** The start of a game. */
export const start: StartApi = { boot, loadGameData, chooseStrategy, applyOptions, newGame };
