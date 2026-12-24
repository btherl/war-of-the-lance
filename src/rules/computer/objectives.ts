// Module B, the objectives (module 2), written from docs/rules/objectives.md: the first half of a
// computer side's turn, which works out an objective, a target square and the next square for
// every unit of the side, and leaves the invasion's landing square for module C. B waits for no
// key and draws no random number. With a screen it shows HIGHLORD SETTING OBJECTIVES for the whole
// of its work; headless it makes no screen action and changes the state block the same way.
//
// This file holds Part 1 (the start), Part 6 (the order of the work), Part 22 (the end) and the
// module's start. Part 5 is totals.ts, Parts 7 to 9 objective.ts, Parts 10 to 13 force.ts, Part 14
// invasion.ts, Parts 15 and 16 targets.ts, Parts 17 and 18 reserves.ts, Parts 19 and 20
// fleets.ts and Part 21 waypoints.ts; the small routines of Parts 2 to 4 are B's own
// (routines.ts), on the shared values (values.ts).

import type { Keys, ModuleContext, ModuleStart } from '../../engine/api';
import { Module } from '../../engine/rules/context';
import { NA, UN } from '../../engine/state/block';
import { fleets } from './fleets';
import { invasionRoutines } from './invasion';
import { objective } from './objective';
import { reserves } from './reserves';
import { B, RX } from './routines';
import { targets } from './targets';
import { totals } from './totals';
import { waypoints } from './waypoints';

/** Part 1: the strategy, the text, and DATA items 0 to 103 (the capitals, the gathering points). */
export function part1(b: B): void {
  b.strategy = b.st.peek(RX + 50);
  const s = b.ctx.screen;
  if (s) {
    s.vtab(10);
    s.htab(6);
    s.print('HIGHLORD SETTING OBJECTIVES');
    s.cr();
  }
  for (let i = 0; i <= 49; i += 1) b.st.poke(NA + i, b.readData());
  for (let i = 80; i <= 133; i += 1) b.st.poke(NA + i, b.readData());
}

/** Part 6, steps 1 to 4. */
function firstSteps(b: B): void {
  // Step 1: Neraka (order 0).
  b.key = 12;
  b.nation = 12;
  b.readCapital();
  b.px = b.ox;
  b.py = b.oy;
  b.order = 0;
  objective.setObjective(b);

  // Step 2: the side's own nations (order 1).
  b.side = b.mover;
  b.forLoop('key', 0, 24, () => {
    b.unitNation = b.key;
    b.readNationStatus();
    if (b.status !== b.side || b.key === 12 || b.key === 10) return;
    b.nation = b.key;
    b.readCapital();
    b.px = b.ox;
    b.py = b.oy;
    b.order = 1;
    objective.setObjective(b);
  });

  // Step 3: Whitestone's nations with one of the Highlord's units on the capital (order 2).
  b.side = b.mover;
  b.forLoop('key', 0, 24, () => {
    b.unitNation = b.key;
    b.readNationStatus();
    if (b.status !== 1 || b.key === 10) return;
    b.nation = b.key;
    b.readCapital();
    b.px = b.ox;
    b.py = b.oy;
    b.order = 2;
    b.seer = 1;
    b.sought = 0;
    b.side = b.mover;
    b.tallySide = 0;
    b.wide = 0;
    b.workD = 2305;
    objective.tallyByBand(b);
    if (b.page(2433) < 1) {
      b.px = b.ox;
      b.py = b.oy;
      objective.setObjective(b);
    }
  });

  // Step 4: the invasion.
  b.order = 3;
  if (b.level >= 4) {
    invasionRoutines.chooseInvasionTarget(b);
    if (b.invasion !== 255) invasionRoutines.launchInvasion(b);
  }
}

/** Parts 1 and 5, and Part 6's steps 1 to 4: B's first half, on a new B. */
export function firstHalf(ctx: ModuleContext): B {
  const b = new B(ctx);
  part1(b);
  totals(b);
  firstSteps(b);
  return b;
}

/** Part 6, steps 5 to 7 (without Part 22): B's second half, on the B the first half left. */
export function secondHalf(b: B): void {
  // Step 5: a weakly held Whitestone capital, with the dragons' reach shortened.
  b.shorten = 55;
  targets.strikeWeakCapital(b);
  b.order = 3;
  b.shorten = 0;
  // Step 6: the next target; Silvanesti, Solanthus and the Clerist Tower.
  targets.chooseNextTarget(b);
  if (b.level >= 4) targets.holdKeySquares(b);
  // Step 7 (sendReserves): the free units, the reserves, the fleets, the citadels and the waypoints.
  reserves.sortFreeUnits(b);
  reserves.sendReserves(b);
  fleets.directFleets(b);
  fleets.sendCitadels(b);
  waypoints.setWaypoints(b);
}

/** Part 22: the landing square for C; with a screen, the long pause, HOME and POKE 9, 3. */
export function finishObjectives(b: B): number {
  b.st.poke(UN, b.landX);
  b.st.poke(UN + 1, b.landY);
  const s = b.ctx.screen;
  if (s) {
    s.work(39000000, 'highlordObjectives');
    s.home();
    s.poke(9, 3);
  }
  return Module.ComputerMoves;
}

export const objectivesPhase: ModuleStart = function* objectivesPhase(ctx): Keys {
  const b = firstHalf(ctx);
  secondHalf(b);
  return finishObjectives(b);
};
