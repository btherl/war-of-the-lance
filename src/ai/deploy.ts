// Deploying a new ally's units. When a nation joins Whitestone, module
// E places its units around its capital, then lets a human move each of them anywhere in its
// own country, for nothing: no OP, no fatigue (docs/rules/diplomacy.md, "Deployment"). Only
// the square a unit ends on is checked: in the nation's own country, the stacking limits,
// and terrain it may stand on (diplomacy.md, Parts 17 and 18).
//
// Diplomacy comes after movement, so the units stand where they are put through the
// enemy's turn. In order:
// 1. the capital's garrison stays in the capital;
// 2. any groups the strategy names (Zhakar's dwarves to its north tunnel entrance, its
//    griffons to the mountains);
// 3. threatened ground first: with the enemy in reach, military units go to the forts;
//    a nation on a front goes onto the lines held (their strong points first), or the forts;
//    one whose country holds none of the lines (Caergoth), as near them as it allows, its
//    leaders too, unless it joined by war or the enemy is near (enemyNearLand); unless the strategy ships its units or sends them somewhere (steps 5 and 6);
// 4. fleets to where the strategy wants them (by the ferry's loading squares);
// 5. units to be shipped line up on the ferry's squares, beside the fleets;
// 6. marching units as far along their way as the country allows (to the forward base, or
//    where the strategy says: Palanthus towards Vingaard, by the High Clerist's Tower);
// 7. defenders dig in, in the forts.

import { SL, type StateBlock, TU, UD, unitArray } from '../engine/state/block';
import type { KeyWait } from '../engine/rules/context';
import { countryAt, Terrain, terrainAt } from '../engine/state/map';
import { readUnit, type Side, UnitType } from '../engine/state/units';
import { moverOf, reach } from './reach';
import { fliersBeside, isFort, type Role } from './roles';
import type { Sq } from './front';
import { type KnownEnemy, threatMap } from './threat-map';
import type { MapTablesApi as MapTables } from '../engine/api';
import { unitsInSquare } from '../engine/foundations';

/** What the strategy wants of one nation's deployment. */
export interface DeploySpec {
  /** Where its fleets go, in order. */
  fleets?: Sq[];
  /** Where the units to be shipped line up (big units and leaders), in order. */
  ferried?: Sq[];
  /** Marching units go as near this as the country allows (the forward base if unset). */
  toward?: Sq;
  /** Units of these types, up to `count`, to these squares. */
  groups?: { types: UnitType[]; count?: number; at: Sq[] }[];
}

export interface DeployInput {
  s: StateBlock;
  t: MapTables;
  viewer: Side;
  nation: number;
  /** The nation's units, in the order module E offers them (the order it placed them). */
  units: number[];
  role: Role;
  /** Whether the enemy can reach the nation's land next turn. */
  threatened: boolean;
  /** The threat on a square (to put the forts' defenders where it is greatest). */
  threat: (x: number, y: number) => number;
  /** The unit holding the capital, and the capital. */
  garrison?: number;
  capital: Sq;
  /** Where marching units go by default. */
  base: Sq;
  /**
   * For a nation on a front (front.ts): the squares of the lines held, strong points first;
   * its military units deploy onto those in its country (or its forts), not towards the base.
   */
  front?: Sq[];
  /**
   * Strategy `deployNearLine`: the lines' squares (those held, else all its front set's); with
   * none of them in the country, its units deploy as near them as the country allows. Not
   * for a nation that joined by war (role 'defend', roles.ts), nor with `enemyNear`: then as
   * before, the forts.
   */
  nearLine?: Sq[];
  /** The enemy near the nation's land (enemyNearLand). */
  enemyNear?: boolean;
  /** Strategy `leaders.withTroops`: a leader deploys onto a square of its nation's troops, never alone. */
  leadersWithTroops?: boolean;
  spec?: DeploySpec;
}

const MOUNTAIN_NATIONS = [0, 5, 6, 21, 24];

const isBigType = (t: UnitType) => t === UnitType.Infantry || t === UnitType.Cavalry || t === UnitType.Draconian;
const isFlierType = (t: UnitType) => t === UnitType.Pegasus || t === UnitType.Griffon || t === UnitType.Dragon;

/**
 * Whether the enemy is near `nation`'s land: a ground unit that could
 * attack it next turn, or a flier beside it (or on it) now. (Dragons can reach almost
 * anywhere in a turn: only those already beside it count.)
 */
export function enemyNearLand(s: StateBlock, t: MapTables, nation: number, enemies: KnownEnemy[], viewer: Side): boolean {
  const typeOf = (e: KnownEnemy) => e.type ?? readUnit(s, e.unit!).type;
  const ours = (x: number, y: number) => x >= 0 && y >= 0 && x <= t.maxX && y <= t.maxY && countryAt(s, x, y) === nation;
  if (fliersBeside(s, t, nation, enemies).length) return true;
  const ground = threatMap(s, t, enemies.filter((e) => isBigType(typeOf(e))), viewer);
  for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) if (ours(x, y) && ground.strength(x, y) > 0) return true;
  return false;
}

/** Module E's terrain check for a deploying unit (diplomacy.md, Part 17): whether it may stand on (x, y). */
export function deployTerrainOk(s: StateBlock, unit: number, x: number, y: number): boolean {
  const u = readUnit(s, unit);
  const terrain = terrainAt(s, x, y);
  if (u.type === UnitType.Fleet) return terrain === Terrain.River || (terrain > Terrain.Stream && terrain < Terrain.Glacier);
  const mclass = u.type > UnitType.Fleet && u.type < UnitType.Leader ? 1 : u.type === UnitType.Wizard ? 3 : 0;
  const bad = terrain === Terrain.Desert || (mclass === 0 && terrain === Terrain.Marsh) || terrain === Terrain.River
    || terrain === Terrain.Coast || terrain === Terrain.Sea || (terrain === Terrain.Mountain && mclass === 0 && !MOUNTAIN_NATIONS.includes(u.nation));
  return !bad;
}

/**
 * Where each of the nation's units should deploy (those not in the map stay where module E
 * put them). The plan follows the order module E offers the units in, so each square's
 * stacking is checked as it will be when that unit is set down.
 */
export function planDeployment(input: DeployInput): Map<number, Sq> {
  const { s, t, viewer, nation } = input;
  const spec = input.spec ?? {};
  const plan = new Map<number, Sq>();
  const at = (unit: number): Sq => {
    const p = UD + (s.peek(unitArray(7) + unit) + viewer * 180) * 4;
    return [s.peek(p), s.peek(p + 1)];
  };
  // Who stands where (counts by square), as the units are set down one by one.
  const count = new Map<string, { big: number; fliers: number; all: number }>();
  const tally = (q: Sq) => {
    const k = `${q}`;
    if (!count.has(k)) {
      const c = { big: 0, fliers: 0, all: 0 };
      for (const e of unitsInSquare(s, t, q[0], q[1])) {
        const ty = readUnit(s, s.peek(SL + e.slot + e.side * 180)).type;
        c.all++;
        if (isBigType(ty)) c.big++;
        if (isFlierType(ty)) c.fliers++;
      }
      count.set(k, c);
    }
    return count.get(k)!;
  };
  const city = (q: Sq) => [Terrain.PortCity, Terrain.FortifiedCity].includes(terrainAt(s, q[0], q[1]));
  const ok = (unit: number, q: Sq) => {
    if (q[0] < 0 || q[1] < 0 || q[0] > t.maxX || q[1] > t.maxY || countryAt(s, q[0], q[1]) !== nation) return false;
    if (!deployTerrainOk(s, unit, q[0], q[1])) return false;
    const here = at(unit);
    if (here[0] === q[0] && here[1] === q[1]) return true;
    const c = tally(q), ty = readUnit(s, unit).type;
    return c.all + 1 <= 9 && (!isBigType(ty) || c.big + 1 <= 2 + (city(q) ? 1 : 0)) && (!isFlierType(ty) || c.fliers + 1 <= 2);
  };
  const go = (unit: number, q: Sq) => {
    const from = at(unit);
    if (from[0] !== q[0] || from[1] !== q[1]) {
      const ty = readUnit(s, unit).type;
      const a = tally(from), b = tally(q);
      a.all--; b.all++;
      if (isBigType(ty)) { a.big--; b.big++; }
      if (isFlierType(ty)) { a.fliers--; b.fliers++; }
    }
    plan.set(unit, q);
  };
  // The nation's land.
  const land: Sq[] = [];
  for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) if (countryAt(s, x, y) === nation) land.push([x, y]);
  /** The first of `squares` the unit may deploy to, or undefined. */
  const firstOk = (unit: number, squares: Sq[]) => squares.find((q) => ok(unit, q));
  /** The square of its land nearest the goals by the unit's own way there (or as the crow flies, without one). */
  const nearest = (unit: number, ...goals: Sq[]) => {
    const fields = goals.map((goal) => ({ goal, field: reach(s, t, moverOf(s, unit), goal[0], goal[1], 300) }));
    const d = (q: Sq) => Math.min(...fields.map(({ goal, field }) => {
      const left = field.opLeft(q[0], q[1]);
      return left >= 0 ? 300 - left : 1000 + Math.max(Math.abs(q[0] - goal[0]), Math.abs(q[1] - goal[1]));
    }));
    // (Never back into the capital: the garrison holds it, and the rest move on.)
    return [...land].filter((q) => ok(unit, q) && (q[0] !== input.capital[0] || q[1] !== input.capital[1])).sort((a, b) => d(a) - d(b))[0];
  };
  // (A front held beyond the country: Caergoth's, on Kaolyn's and Solanthus's land.)
  const near = input.nearLine ?? [];
  const frontAbroad = near.length > 0 && near.every((q) => countryAt(s, q[0], q[1]) !== nation)
    && input.role === 'march' && !input.enemyNear;
  const groupsLeft = (spec.groups ?? []).map((g) => ({ ...g, left: g.count ?? Infinity }));
  // Where the nation's troops (big units) are set down, as the plan goes.
  const troopEnds: Sq[] = [];
  for (const unit of input.units) {
    const u = readUnit(s, unit);
    const military = u.type !== UnitType.Leader && u.type !== UnitType.Wizard && u.type !== UnitType.Fleet;
    let to: Sq | undefined;
    // 1. The garrison holds the capital.
    if (unit === input.garrison) to = ok(unit, input.capital) ? input.capital : at(unit);
    // 2. The strategy's groups.
    if (!to) {
      const g = groupsLeft.find((x) => x.left > 0 && x.types.includes(u.type));
      if (g) { to = firstOk(unit, g.at); if (to) g.left--; }
    }
    // 3. Threatened: the forts, the most threatened first.
    if (!to && input.threatened && military) {
      to = [...land].filter((q) => isFort(terrainAt(s, q[0], q[1]))).sort((a, b) => input.threat(b[0], b[1]) - input.threat(a[0], a[1]))
        .find((q) => ok(unit, q));
    }
    // 3b. On a front: its squares in the country, in order; else the forts. (Not a nation
    // the strategy ships or sends somewhere: Gunthar lines up for its fleets, Palanthus goes
    // towards Vingaard.)
    if (!to && input.front && military && !spec.ferried && !spec.toward) {
      to = input.front.find((q) => ok(unit, q))
        ?? (frontAbroad ? nearest(unit, ...near) : [...land].filter((q) => isFort(terrainAt(s, q[0], q[1]))).find((q) => ok(unit, q)));
    }
    if (!to && frontAbroad && u.type === UnitType.Leader && !spec.ferried && !spec.toward) to = nearest(unit, ...near);
    // 4. Fleets, 5. those to be shipped.
    if (!to && u.type === UnitType.Fleet && spec.fleets) to = firstOk(unit, spec.fleets);
    if (!to && spec.ferried && (isBigType(u.type) || u.type === UnitType.Leader)) to = firstOk(unit, spec.ferried);
    // 6. Marching: as far along the way as the country allows; 7. defenders dig in.
    if (!to && u.type !== UnitType.Fleet && !spec.ferried && ((input.role === 'march' && !input.front) || spec.toward)) to = nearest(unit, spec.toward ?? input.base);
    if (!to && input.role !== 'march' && military && !isFort(terrainAt(s, ...at(unit)))) {
      to = [...land].filter((q) => isFort(terrainAt(s, q[0], q[1]))).find((q) => ok(unit, q));
    }
    // A leader with its troops: where it was going if they are there, else their square
    // nearest it (the capital's garrison only if there is no other).
    if (input.leadersWithTroops && u.type === UnitType.Leader && troopEnds.length) {
      const goal = to ?? at(unit);
      const with_ = (q: Sq) => troopEnds.some((e) => e[0] === q[0] && e[1] === q[1]);
      if (!with_(goal)) {
        const cap = (q: Sq) => q[0] === input.capital[0] && q[1] === input.capital[1];
        const d = (q: Sq) => Math.max(Math.abs(q[0] - goal[0]), Math.abs(q[1] - goal[1])) + (cap(q) ? 1000 : 0);
        const q = [...troopEnds].filter((e) => ok(unit, e)).sort((a, b) => d(a) - d(b))[0];
        if (q) to = q;
      }
    }
    if (to) go(unit, to);
    if (isBigType(u.type)) troopEnds.push(plan.get(unit) ?? at(unit));
  }
  return plan;
}

/** The number keys for the directions 1–8 (N, NE, E, SE, S, SW, W, NW), as module E reads them. */
const DIGIT = ['', '8', '9', '6', '3', '2', '1', '4', '7'];
const towards = (x: number, y: number, tx: number, ty: number): number => {
  const table: Record<string, number> = { '0,-1': 1, '1,-1': 2, '1,0': 3, '1,1': 4, '0,1': 5, '-1,1': 6, '-1,0': 7, '-1,-1': 8 };
  return table[`${Math.sign(tx - x)},${Math.sign(ty - y)}`]!;
};

/**
 * Presses module E's DEPLOY step: the menu's first item takes the next of the new units (in
 * the order they were placed, TU+6…), whose cursor carries it a square a key; SPACE sets it
 * down, if the square is allowed (else the cursor waits again). EXIT once no unit still
 * has to move. A unit refused where it was meant to go goes back to where it started.
 */
export class DeployDriver {
  private plan: Map<number, Sq> | undefined;
  private units: number[] = [];
  private k = 0;
  private placing = false;
  private start: Sq | undefined;
  private target: Sq | undefined;
  private pressed = false;

  constructor(private readonly viewer: Side, private readonly planFor: (nation: number, units: number[]) => Map<number, Sq>) {}

  /** The new units, as module E lists them at TU+6… (all the joining nation's). */
  private placed(s: StateBlock): number[] {
    const out: number[] = [];
    let nation = -1;
    for (let i = 0; i < 40; i++) {
      const slot = s.peek(TU + 6 + i);
      const unit = s.peek(SL + slot + this.viewer * 180);
      if (slot > 179 || unit === 255) break;
      const n = readUnit(s, unit).nation;
      if (nation < 0) nation = n;
      if (n !== nation) break;
      out.push(unit);
    }
    return out;
  }

  private positionOf(s: StateBlock, unit: number): Sq {
    const p = UD + (s.peek(unitArray(7) + unit) + this.viewer * 180) * 4;
    return [s.peek(p), s.peek(p + 1)];
  }

  /** The key for a wait of the DEPLOY step, or undefined if it isn't one. */
  key(wait: KeyWait, s: StateBlock): string | undefined {
    if (wait.kind === 'menu' && wait.title === 'DEPLOY') {
      if (!this.plan) {
        this.units = this.placed(s);
        this.plan = this.units.length ? this.planFor(readUnit(s, this.units[0]!).nation, this.units) : new Map();
      }
      if (this.placing && this.pressed) { this.k++; }
      this.placing = false;
      this.pressed = false;
      const go = (i: number) => (wait.selected === i ? ' ' : wait.selected < i ? 'K' : 'J');
      const still = this.units.slice(this.k).some((u) => {
        const to = this.plan!.get(u);
        const at = this.positionOf(s, u);
        return to !== undefined && (to[0] !== at[0] || to[1] !== at[1]);
      });
      if (!still) return go(1); // EXIT
      const k = go(0);
      if (k === ' ') { this.placing = true; this.start = undefined; }
      return k;
    }
    if (wait.kind === 'cursor' && this.placing) {
      const unit = this.units[this.k]!;
      if (!this.start) { this.start = [wait.x, wait.y]; this.target = this.plan!.get(unit) ?? this.start; }
      // Refused where it was meant to go (the cursor asks again): back to where it started.
      if (this.pressed) { this.pressed = false; this.target = this.start; }
      const to = this.target!;
      if (wait.x === to[0] && wait.y === to[1]) { this.pressed = true; return ' '; }
      return DIGIT[towards(wait.x, wait.y, to[0], to[1])]!;
    }
    return undefined;
  }
}
