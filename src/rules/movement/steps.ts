// D's step rules (docs/rules/movement-steps.md): whether a unit may step from one square into the
// next, what the step costs, and whether it may end its move there. The rule reads the state
// block, two of DRAW.F's table values and what `look` says of the two squares; it writes nothing,
// draws no random number and needs no context. Every value it works with is a whole number.

import type { MapTablesApi, Mover, SlotRef, SquareLook, Step, StepRules } from '../../engine/api';
import type { StateBlock } from '../../engine/state/block';
import type { UnitType } from '../../engine/state/units';

// The doc's addresses.
const MAP = 0xedf8; // the map's tile codes, 70 to a row
const TU = 0xdb6b; // the turn data
const TERRAIN = TU + 94; // the terrain of each tile code
const DIR_X = TU + 687; // each direction's column offset, plus 1
const DIR_Y = TU + 695; // each direction's row offset, plus 1
const STATUS = TU + 607; // each country's status (÷ 50)
const SL = 0xd9f6; // the slots' units, 180 to a side
const U6 = 0xd5fa; // each unit's type × 3 + its owner
const COUNTRY_INDEX = 0xe42f; // each column's offset into the country map
const COUNTRY_DATA = 0xe23b; // the country map, run-length coded by column

/** The most units of the target's list the rule looks at. */
const LISTED = 11;
/** No country. */
const NO_COUNTRY = 27;
/** The Clerist Tower's country. */
const CLERIST_TOWER = 25;

// The terrains the rule names.
const FOREST = 2;
const MOUNTAIN = 3;
const TUNNEL = 5;
const TUNNEL_ENTRANCE = 6;
const RIVER = 7;
const PORT_CITY = 9;
const COAST = 10;
const DWARVEN_FORT = 15;
const FORTIFIED_CITY = 18;

/** A unit type's movement class: 0 ground, 1 air, 2 fleet, 3 wizard; 0 for any other number. */
export function movementClass(type: UnitType): number {
  return (type === 2 ? 2 : 0) + (type > 2 && type < 7 ? 1 : 0) + (type === 9 ? 3 : 0);
}

/** The nations whose ground units may enter mountains: Blode, Kaolyn, Kern, Thorbardin, Zhakar. */
export const MOUNTAIN_NATIONS: readonly number[] = Object.freeze([0, 5, 6, 21, 24]);

/** The nations whose ground units pay nothing extra for forest: Goodlund, Hylo, Qualinesti, Silvanesti. */
export const FOREST_NATIONS: readonly number[] = Object.freeze([2, 4, 16, 18]);

/** A square's tile code: its map byte with bit 7 (the occupied flag) cleared. */
function tileCode(s: StateBlock, x: number, y: number): number {
  return s.peek(MAP + 70 * y + x) & 127;
}

/** Whether a type counts as a big unit (infantry, cavalry, Draconian). */
const isBig = (type: number) => type < 2 || type === 8;
/** Whether a type counts as a flier (pegasus, griffon, dragon; never the citadel). */
const isFlier = (type: number) => type > 2 && type < 6;

/** The country of (x, y), from the country map's runs down column x; 27 for none. */
function countryAt(s: StateBlock, x: number, y: number): number {
  const offset = s.peek(COUNTRY_INDEX + x);
  let p = COUNTRY_DATA + offset + (x > 39 ? 255 : 0);
  let h = 0;
  for (;;) {
    const v = s.peek(p);
    p++;
    const hi = Math.floor(v / 32);
    const lo = v - 32 * hi;
    h = 1 + h + hi + (lo === 30 ? 15 : 0);
    if (lo === 31) return NO_COUNTRY;
    if (y < h) return lo === 30 ? NO_COUNTRY : lo;
  }
}

/**
 * One step of `m` in direction `dir` from (x, y), with `op` OP left and `moved` if it has moved
 * this turn: refused, or the target, its cost and whether the unit can't end its move there.
 * The numbered comments are the doc's steps.
 */
export function stepRule(s: StateBlock, t: MapTablesApi, m: Mover, x: number, y: number, dir: number, op: number,
  moved: boolean, look: SquareLook): Step {
  const refused: Step = { legal: false };
  const mclass = movementClass(m.type);

  // 1–2. The start square's terrain and zone of control.
  const from = s.peek(TERRAIN + tileCode(s, x, y));
  const fromZoc = look.zoc(x, y);

  // 3–4. The target, and the map's edge.
  const nx = x + (s.peek(DIR_X + dir) - 1);
  const ny = y + (s.peek(DIR_Y + dir) - 1);
  if (nx < 0 || nx > t.maxX || ny < 0 || ny > t.maxY) return refused;

  // 5. The target's units: never a square whose first unit is the enemy's.
  const list: readonly SlotRef[] = look.units(nx, ny).slice(0, LISTED);
  const n = list.length;
  const listSide = n > 0 ? list[0]!.side : 0;
  if (n > 0 && listSide !== m.side) return refused;

  // 6. The target's terrain.
  const c = tileCode(s, nx, ny);
  const terrain = s.peek(TERRAIN + c);

  // 7. Stacking: every listed unit looked up as a slot of the first entry's side, the mover
  // skipped; then how many of the two limits the square would break.
  let big = isBig(m.type) ? 1 : 0;
  let fliers = isFlier(m.type) ? 1 : 0;
  let fleets = 0;
  let over = 0;
  if (n > 0) {
    for (const entry of list) {
      const u = s.peek(SL + entry.slot + 180 * listSide);
      if (u === m.unit) continue;
      const type = Math.floor(s.peek(U6 + u) / 3);
      if (isBig(type)) big++;
      if (isFlier(type)) fliers++;
      if (type === 2) fleets++;
    }
    const roomy = terrain === PORT_CITY || terrain === FORTIFIED_CITY ? 1 : 0;
    over = (big > 2 + roomy ? 1 : 0) + (fliers > 2 ? 1 : 0);
  }

  // 8. The stop value: 1 with 10 or more listed.
  let stop = over;
  if (n > 9) stop = 1;

  // 9. A fleet's water.
  if (m.type === 2 && !(terrain === RIVER || (terrain > 8 && terrain < 13) || c < 21)) return refused;

  // 10. The sea, the river and the land no ground unit enters.
  const sea = terrain > 9 && terrain < 13 && m.type !== 2;
  if (mclass === 0 && (sea || (terrain === RIVER && fleets === 0) || terrain > 18)) return refused;

  // 11. The country: the Clerist Tower opens once its infantry belongs to a side; a neutral
  // country takes nothing but a fleet on its coast.
  const country = countryAt(s, nx, ny);
  if (country === CLERIST_TOWER) {
    if (!(s.peek(U6 + 200) < 2)) return refused;
  } else if (country !== NO_COUNTRY) {
    const status = Math.floor(s.peek(STATUS + country) / 50);
    if (status === 2 && !(m.type === 2 && terrain === COAST)) return refused;
  }

  // 12. The target's zone of control.
  const toZoc = look.zoc(nx, ny);

  // 13. Air units and wizards may cross the sea but not stop on it.
  if ((mclass === 1 || m.type === 9) && sea) stop = 1;

  // 14. Mountains, for ground units of the mountain nations only.
  if (terrain === MOUNTAIN && mclass === 0 && !MOUNTAIN_NATIONS.includes(m.nation)) return refused;

  // 15. No citadel underground.
  if (m.type === 6 && (terrain === TUNNEL || terrain === TUNNEL_ENTRANCE || terrain === DWARVEN_FORT)) return refused;

  // 16. The tunnels: a dwarven fort and a tunnel join only each other and tunnel entrances.
  if ((from === DWARVEN_FORT && terrain !== TUNNEL && terrain !== TUNNEL_ENTRANCE)
    || (from === TUNNEL && terrain !== DWARVEN_FORT && terrain !== TUNNEL_ENTRANCE)) return refused;
  if ((terrain === DWARVEN_FORT && from !== TUNNEL && from !== TUNNEL_ENTRANCE)
    || (terrain === TUNNEL && from !== DWARVEN_FORT && from !== TUNNEL_ENTRANCE)) return refused;

  // 17–18. The cost.
  let cost = 1;
  if (mclass === 0 && terrain === FOREST && !FOREST_NATIONS.includes(m.nation)) cost++;
  if (fromZoc && toZoc) cost += 3;
  if ((m.type === 3 || m.type === 4) && m.carrying) cost++;

  // 19–20. What the unit can afford; a first step is always possible, for the OP there is.
  if ((moved && cost > op) || (cost === op && stop === 1)) return refused;
  if (cost > op) cost = op;

  return { legal: true, x: nx, y: ny, cost, cantStop: stop !== 0 };
}

/** The step rules, as `StepRules`. */
export const steps: StepRules = { movementClass, MOUNTAIN_NATIONS, FOREST_NATIONS, stepRule };
