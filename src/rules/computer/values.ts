// Module B's values (docs/rules/objectives.md, "B's values"): every value is module-wide, starts
// at 0 when B starts (route, the one string, empty), and keeps whatever it was last set to across
// parts and routines. The names are the doc's ("Names").
// A loop's variable is one of these values too, and keeps the value that ended the loop.

export class BValues {
  /** The byte TU+1 as B starts: the side whose turn it is. */
  mover = 0;
  /** 1 − mover. */
  enemy = 0;
  /** The side whose slot list and positions a slot is read in. */
  side = 0;
  /** The byte TU. */
  turn = 0;
  /** The byte RX+50, the strategy (0–3). */
  strategy = 0;
  /** 1 while Part 5's totals are made. */
  opening = 0;
  /** The aggression level, 0–8. */
  level = 0;
  /** The Highlord's fleets' troops. */
  hlFleets = 0;
  /** Whitestone's dragons' troops. */
  wsDragons = 0;
  /** Each side's total strength, plus 1. */
  hlStrength = 0;
  wsStrength = 0;
  /** The nation invaded (255: none). */
  invasion = 0;
  /** The next target nation (255: none) and a square. */
  next = 0;
  nextX = 0;
  nextY = 0;
  /** Places in the target list RX+25 on. */
  listPlace = 0;
  place = 0;
  /** A Whitestone nation found weakly held (255: none). */
  fallback = 0;
  /** 1 when every free unit falls back on Neraka (the `neraka` fix only). */
  concentrate = 0;
  /** Always 0. */
  alwaysZero = 0;
  /** 55 during Part 15, else 0. */
  shorten = 0;
  /** 1 while a key square is being held. */
  hold = 0;
  /** 0, or 4 during Part 15's gathering. */
  cut = 0;
  /** The objective's number (and a loop's nation, and Part 18's gathering point). */
  key = 0;
  /** The nation and the order written into objective bytes. */
  nation = 0;
  order = 0;
  /** The objective's square. */
  ox = 0;
  oy = 0;
  /** A square: a search's origin, a slot's square. */
  px = 0;
  py = 0;
  /** A square: a listed square, a step's square. */
  qx = 0;
  qy = 0;
  /** The target square written by assign. */
  tx = 0;
  ty = 0;
  /** The strength an objective wants, and the strength given to it so far. */
  wanted = 0;
  got = 0;
  /** Foot units and leaders given to the objective. */
  foot = 0;
  leaders = 0;
  /** Dragons (troops) and wizards given by Part 10. */
  dragonsAdded = 0;
  wizardsAdded = 0;
  /** The distance of the nearest enemy found (or a part's own number). */
  near = 0;
  /** Enemy units counted near the objective, and their strength. */
  enemies = 0;
  enemyStr = 0;
  /** The side's units counted near the objective, and their strength. */
  owns = 0;
  ownStr = 0;
  /** A tally's strength (Part 7). */
  hereStr = 0;
  /** The strength of the side's units with no target (Part 14). */
  freeStr = 0;
  /** Neraka's turn bonus. */
  bonus = 0;
  /** 1 for the wider tally bands. */
  wide = 0;
  /** Counters, and the best distance. */
  tries = 0;
  best = 0;
  /** Who holds a key square's capital (Part 16). */
  keyHeld = 0;
  /** A unit, a slot, a unit's troops or strength. */
  unit = 0;
  slot = 0;
  str = 0;
  /** A unit's fields (Part 2). */
  utype = 0;
  owner = 0;
  quality = 0;
  item = 0;
  carrying = 0;
  fatigue = 0;
  ordinal = 0;
  /** A unit's nation (or any nation number), and a nation's status and low part. */
  unitNation = 0;
  status = 0;
  low = 0;
  /** A slot's objective byte, split. */
  slotOrder = 0;
  slotNation = 0;
  /** A distance. */
  d = 0;
  /** A search's sides and its reach. */
  seer = 0;
  sought = 0;
  range = 0;
  /** The landing square left in UN, UN+1. */
  landX = 0;
  landY = 0;
  /** The fleet worked on (Part 19). */
  fleetSlot = 0;
  /** A square's tile code and terrain; a direction. */
  tile = 0;
  terrain = 0;
  dir = 0;
  // The scratch values, by the doc's names.
  workA = 0;
  workB = 0;
  slotEntry = 0;
  workC = 0;
  workD = 0;
  unitsHere = 0;
  foundCount = 0;
  ownOnSquare = 0;
  tallyBand = 0;
  tallySide = 0;
  savedValue = 0;
  bandStrength = 0;
  loopIndex = 0;
  nearestOrCount = 0;
  talliedUnits = 0;
  talliedStrength = 0;
  passCounter = 0;
  ownNextStrength = 0;
  downFlag = 0;
  carryIndex = 0;
  dirIndex = 0;
  unitRegion = 0;
  /** route$, Part 21's route string. */
  route = '';

  // The same values in other roles: the original keeps these in the variable named beside each, as
  // the doc's "Names" says. A routine in that role uses the alias; it is the same value, shared
  // across routines like the rest.
  /** talliedUnits: addWizardOrDragon's pass (0 for wizards, 1 for dragons). */
  get pass(): number { return this.talliedUnits; }
  set pass(v: number) { this.talliedUnits = v; }
  /** foundCount: the side of the first unit after listUnitsInSquare. */
  get firstSide(): number { return this.foundCount; }
  set firstSide(v: number) { this.foundCount = v; }
  /** foundCount: the strongest strength found in the swap. */
  get strongestStrength(): number { return this.foundCount; }
  set strongestStrength(v: number) { this.foundCount = v; }
  /** bandStrength: the number of steps stepToNeighbour takes (always 1). */
  get stepCount(): number { return this.bandStrength; }
  set stepCount(v: number) { this.bandStrength = v; }
  /** bandStrength: a running sum of strengths. */
  get runningSum(): number { return this.bandStrength; }
  set runningSum(v: number) { this.bandStrength = v; }
  /** tallyBand: the weakest unit's strength in the swap. */
  get weakestStrength(): number { return this.tallyBand; }
  set weakestStrength(v: number) { this.tallyBand = v; }
  /** tallyBand: the nation kept aside in the swap. */
  get keptNation(): number { return this.tallyBand; }
  set keptNation(v: number) { this.tallyBand = v; }
  /** tallySide: the count of free units sorted. */
  get freeCount(): number { return this.tallySide; }
  set freeCount(v: number) { this.tallySide = v; }
  /** tallySide: the weakest unit's number in the swap. */
  get weakestUnit(): number { return this.tallySide; }
  set weakestUnit(v: number) { this.tallySide = v; }
  /** tallySide: the loop over the capitals (0) and the gathering points (1). */
  get loopSide(): number { return this.tallySide; }
  set loopSide(v: number) { this.tallySide = v; }
}

/** The names of B's number values. */
export type NumberValue = { [K in keyof BValues]: BValues[K] extends number ? K : never }[keyof BValues];
