// Module C's values (docs/rules/computer-moves.md, "C's values"): every value is module-wide,
// starts at 0 when C starts, and keeps whatever it was last set to across parts, routines and
// units. The names are the doc's; the values with no stable meaning are workA to workE and tempA to tempC. A
// loop's variable is one of these values too, and keeps the value that ended the loop. The values
// the doc says are set and never read (turn, strategy, defenceStrength's 20, unusedClear, startX, startY, clearedBits,
// unusedZero, cargoCopy, Part 1's counter) are left out.
//
// The store can copy every value at once and put them all back (Part 17's `cargo-slot` copy).

export class CValues {
  /** The side C plays for (the byte TU+1 at the start); Part 18 sets it to 1, then 0. */
  side = 0;
  /** B's landing square (the bytes UN and UN+1 at the start). */
  landX = 0;
  landY = 0;
  /** The byte RX+51, 0–2. */
  level = 0;
  /** A unit number; a slot number. */
  unit = 0;
  slot = 0;
  /** The unit whose move is being made. */
  mover = 0;
  /** A unit's U7 byte; slot + 180 × side (readSlotSquare). */
  uslot = 0;
  entry = 0;
  /** A square: the moving unit's, mostly. */
  x = 0;
  y = 0;
  /** A square looked at: listed, stepped to, tested. */
  qx = 0;
  qy = 0;
  /** The target written by writeTarget. */
  tx = 0;
  ty = 0;
  /** The square a distance or direction is worked out to. */
  ax = 0;
  ay = 0;
  /** A distance. */
  dist = 0;
  /** The direction to the target (findHeading); the direction of the step tried (dir). */
  heading = 0;
  dir = 0;
  /** The last direction stepped (20 at a unit's start); Part 18: the number of defenders. */
  lastDir = 0;
  /** The units listed in a square (and a count), and the side of the first (255: none). */
  n = 0;
  sqSide = 0;
  /** A square's tile code and terrain. */
  tile = 0;
  terrain = 0;
  /** A unit's troops, then its strength. */
  str = 0;
  /** From U1: quality and item (a fleet's sea region). */
  quality = 0;
  item = 0;
  /** From U2: operation points and the moved bit. */
  op = 0;
  moved = 0;
  /** From U3. */
  carrying = 0;
  patrol = 0;
  nation = 0;
  /** U4's low five bits. */
  race = 0;
  /** From U5. */
  fatigue = 0;
  ordinal = 0;
  /** From U6. */
  utype = 0;
  owner = 0;
  /** A nation's status and low part (readNationStatus). */
  status = 0;
  low = 0;
  /** The country of a square (findCountry; 27: none). */
  country = 0;
  /** An enemy next to the unit's square; next to the square stepped to. */
  zocHere = 0;
  zocNext = 0;
  /** The moving unit's class (Part 8). */
  cls = 0;
  /** Stacking (checkStacking): limits broken; 1 for water a fleet may enter. */
  over = 0;
  water = 0;
  /** checkStacking's counts. */
  big = 0;
  fliers = 0;
  fleets = 0;
  /** 1 when the square stepped to is one the unit may not stop on; Part 18: the foot units' strength. */
  cantStop = 0;
  /** cantStop of the last step made; Part 18: the dragons' strength. */
  stuck = 0;
  /** The last square the unit could stop on. */
  backX = 0;
  backY = 0;
  /** A direction kept to try last (0: none). */
  kept = 0;
  /** 1 once the unit has taken its waypoint as its target. */
  arrived = 0;
  /** 1 once the last direction stepped has been tried again since that step; how often in this move. */
  retried = 0;
  retries = 0;
  /** Steps made; steps since the last progress check, and the square then. */
  steps = 0;
  four = 0;
  fourX = 0;
  fourY = 0;
  /** Refusals since the last try from tryDirection (10 while the kept direction is tried). */
  tries = 0;
  /** A step's cost; the terrain stepped from (Part 18: the fortified flag). */
  cost = 0;
  fromTerrain = 0;
  /** A fleet's tile code (Part 14). */
  tileHere = 0;
  /** The sea region a fleet heads for (Part 15). */
  goal = 0;
  /** 1 once Part 15 has given the fleet its region's square this move. */
  regionSet = 0;
  /** 1 load, 2 unload (Part 16). */
  job = 0;
  /** 1 if the unit loading is a pegasus or griffon (never). */
  flierCarrier = 0;
  /** The fleet's moved bit and number when Part 16 starts. */
  fleetMoved = 0;
  fleet = 0;
  /** Part 16: the farthest Highlord unit's search distance within 4 (2: wait). */
  far = 0;
  /** Part 16: units listed as cargo; the foot units among them. */
  cargoN = 0;
  cargoBig = 0;
  /** Part 17: the fleet's square; the neighbour tried. */
  fx = 0;
  fy = 0;
  nb = 0;
  /** Part 18: 1 + the defenders' strength; 1 + the attackers'. */
  defenceStrength = 0;
  attackStrength = 0;
  /** Part 18: Highlord units found; attackers taken. */
  attackersFound = 0;
  attackersTaken = 0;
  /** Part 18: the stack's square. */
  stackX = 0;
  stackY = 0;
  /** Part 18's loops. */
  stackIndex = 0;
  attackIndex = 0;
  /** Part 7: the place in the order list, the class's last place, the class. */
  orderPlace = 0;
  classLast = 0;
  classNumber = 0;
  /** Read by measureLandingDistance and never set: always 0. */
  alwaysZero = 0;
  // The scratch values, by the doc's names.
  workA = 0;
  workB = 0;
  workC = 0;
  workD = 0;
  passedValue = 0;
  workE = 0;
  loopCounter = 0;
  tempA = 0;
  tempB = 0;
  tempC = 0;
  searchReach = 0;
  searchForSide = 0;
  searchFromSide = 0;
  otherSide = 0;
  regionDist = 0;

  // The same value in other roles: the original keeps these in loopCounter, as the doc's "Names"
  // says. A routine in that role uses the alias.
  /** loopCounter: the low part of a country byte, in findCountry. */
  get countryLow(): number { return this.loopCounter; }
  set countryLow(v: number) { this.loopCounter = v; }
  /** loopCounter: a fleet's region (item) kept aside while the troops are read, in writeFleetTarget. */
  get keptItem(): number { return this.loopCounter; }
  set keptItem(v: number) { this.loopCounter = v; }

  /** A copy of every value, as it is now. */
  copyValues(): CValueCopy {
    const copy: Record<string, number> = {};
    for (const [k, v] of Object.entries(this)) if (typeof v === 'number') copy[k] = v;
    return copy as CValueCopy;
  }

  /** Every value put back as `copy` holds it. */
  putBack(copy: CValueCopy): void {
    Object.assign(this, copy);
  }
}

/** The names of C's values. */
export type CValue = { [K in keyof CValues]: CValues[K] extends number ? K : never }[keyof CValues];

/** Every value of C at one moment. */
export type CValueCopy = Readonly<Record<Exclude<CValue, 'countryLow' | 'keptItem'>, number>>;
