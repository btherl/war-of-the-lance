// Module C's Part 14, written from docs/rules/computer-moves.md: a fleet's move (moveFleet, loadOrUnload), run
// from Part 10, step 1, before each of a fleet's steps. A fleet on the Maelstrom or with patrol 2
// ends its move; away from its target it steps on (Part 11), unless it is loaded, in an enemy's zone
// of control, within 4 of the landing, on a river, port or coast square. Otherwise its region and
// target are worked out again (Part 15's chooseNextSquare), and, but on open sea (terrain 11, not tiles 52 and
// 54), a loaded fleet unloads within 4 of the landing or in a zone of control, an empty one waits
// within 4 of the landing west of column 62 and otherwise tries to load (Parts 16 and 17). It gives
// back the place the move goes on at.

import { cargo } from './moves-cargo';
import type { FleetPlace } from './moves-hooks';
import { regions } from './moves-regions';
import type { C } from './moves-routines';

/** Part 14: a fleet's move, from (x, y) with qx, qy its square and dist the distance to tx, ty. */
export function moveFleet(c: C): FleetPlace {
  c.readTerrain();
  c.tileHere = c.tile;
  if (c.terrain === 12 || c.patrol === 2) return 'endOfMove';
  const t = c.terrain;
  const near = c.carrying === 1 && c.zocHere === 1 && Math.abs(c.x - c.landX) < 5 && Math.abs(c.y - c.landY) < 5 &&
    (t === 7 || t === 9 || t === 10);
  if (!near && c.dist > 0) return 'chooseDirection';
  // loadOrUnload.
  regions.chooseNextSquare(c);
  c.ax = c.landX;
  c.ay = c.landY;
  c.measureDistance();
  c.ax = c.tx;
  c.ay = c.ty;
  if (!(c.terrain === 11 && c.tileHere !== 52 && c.tileHere !== 54)) {
    if (c.carrying === 1 && (c.dist < 5 || c.zocHere === 1)) {
      c.job = 2;
      return cargo.startLoading(c);
    }
    if (c.carrying === 0 && c.dist < 5 && c.x < 62) return 'endOfMove';
    if (c.carrying === 0) {
      c.job = 1;
      return cargo.startLoading(c);
    }
  }
  if (c.dist === 0) return 'endOfMove';
  return 'chooseDirection';
}
