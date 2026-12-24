// The interfaces the modules work with, types only: the screen (DRAW.F's display, Applesoft's
// and the monitor's output) and DRAW.F's tables. The new code implements them
// (the screen, src/rules/screen/; the map tables, src/rules/map/), and the clean-room modules (src/rules/) see
// only these, with the module context (rules/context.ts), the state block (state/) and the
// Applesoft arithmetic and RND (applesoft/). Nothing here imports a port.
//
// The foundations under the modules (DRAW.F's map routines, the screen, the map display, the
// news pictures, the start and the loaders) are here too, as the switch (foundations.ts) offers
// them, from src/rules/index.ts's NEW_FOUNDATIONS.

import type { OriginalDisks } from '../original/rdos';
import type { StateBlock } from './state/block';
import type { Side, UnitType } from './state/units';
import type { FileSource, Keys, ModuleContext } from './rules/context';

export type { FileSource, KeyWait, Keys, ModuleContext } from './rules/context';

/**
 * A module's start. `entry` is how the loader came to it: `fromMap`, D again after the
 * full-map view (V4); `afterNews`, P started after its news, as when the game plays on
 * from S's GAME OVER.
 */
export type ModuleStart = (ctx: ModuleContext, entry: { fromMap: boolean; afterNews: boolean }) => Keys;

/** What a pause counts: see `ScreenApi.delay`. */
export type DelayKind = 'compiled' | 'applesoft' | 'machine';

/** Pauses a UI may show differently (its options): HIGHLORD SETTING OBJECTIVES (module B). */
export type PauseLabel = 'highlordObjectives' | 'alliance';

/** DRAW.F's tables, from WL.INIT and DRAW.F (docs/rules/map-routines.md). */
export interface MapTablesApi {
  /** $0B00: height of each tile code (for blocking lines of sight). */
  tileHeight: Uint8Array;
  /** $0B80: ground elevation of each tile code (for the line's endpoints). */
  tileElevation: Uint8Array;
  /** $0C00: how much each tile code reduces the line-of-sight budget (0 for every tile). */
  tileCost: Uint8Array;
  /** $0C82/$0C83: the unit position table (UD, or $ED08 for the battle display). */
  positionBase: number;
  /** $0C84/$0C85: the map ($EDF8, or the battle map at $E485). */
  mapBase: number;
  /** $0C86/$0C87: number of slots scanned per side (180, 160; 30, 30 in battle). */
  slotCounts: [number, number];
  /** $0C92/$0C93: largest column and row (69, 47). */
  maxX: number;
  maxY: number;
  /** $0C99: check lines of sight from both ends. */
  twoWay: boolean;
  /** $179D and $181D: line-stepping increments by slope (129 entries each). */
  stepMajor: Uint8Array;
  stepMinor: Uint8Array;
  /** $16CA: direction masks for the arc test (8 entries). */
  arcMasks: Uint8Array;
}

/** A unit by side and slot (docs/rules/map-routines.md). */
export interface SlotRef {
  side: Side;
  slot: number;
}

/** The zone of control around a square (docs/rules/map-routines.md). */
export interface ZocResult {
  /** Per direction N … NW: 1 if an enemy unit is there, 0 if not, 255 off the map ($0800–$0807). */
  directions: number[];
  /** Enemy squares among N, E, S, W (+1 for the centre square) ($0808). */
  orthogonal: number;
  /** Enemy squares among the diagonals (+1 for the centre square) ($0809). */
  diagonal: number;
  /** All enemy squares, including the centre ($080A). Module D tests this for "in enemy ZOC". */
  total: number;
}

/** The search's parameters, POKEd before CALL 3516 (docs/rules/map-routines.md). */
export interface SearchParams {
  /** $032D (POKE 813): the searching unit's slot, or 255 to use `x`/`y`. */
  originSlot: number;
  /** $032F (POKE 815): the searching unit's side. */
  originSide: Side;
  /** $0330 (POKE 816): the side whose units are searched for. */
  targetSide: Side;
  /** $0331/$0333 (POKE 817/819): origin square when `originSlot` is 255. */
  x: number;
  y: number;
  /** $0337 (POKE 823): line-of-sight budget. */
  budget: number;
  /** $034A (POKE 842): facing direction 0–7 for the arc test. */
  facing: number;
  /** $034B (POKE 843): 128 or more turns the arc test off. */
  arcTest: number;
  /** $034E (POKE 846): maximum distance + 1. */
  range: number;
  /** $0355 (POKE 853, 5 from HELLO): the origin's height when `originSlot` is 255. */
  defaultHeight: number;
  /** $036B (POKE 875, 0 from HELLO): if bit 7 is set, stop at the first unit found. */
  stopAtFirst: number;
}

/** A unit the search found (docs/rules/map-routines.md). */
export interface SearchHit {
  slot: number;
  distance: number;
}

/** $0800–$09FF as DRAW.F's routines leave them (docs/rules/map-routines.md). */
export interface DrawFPagesApi {
  /** $0800–$08FF. */
  readonly p08: Uint8Array;
  /** $0900–$09FF. */
  readonly p09: Uint8Array;
  /** POKE of a byte of the pages. */
  poke(addr: number, v: number): void;
  /** After CALL 3477 (unitsInSquare). */
  square(units: SlotRef[]): void;
  /** After CALL 3516 (searchUnits). */
  search(hits: SearchHit[]): void;
  /** After CALL 3489 (zoneOfControl). */
  zoc(z: ZocResult): void;
  /** PEEK of $0800–$09FF, or undefined elsewhere. */
  read(addr: number): number | undefined;
}

/** DRAW.F's map routines, on the state block (docs/rules/map-routines.md). */
export interface DrawFApi {
  /** DRAW.F's tables, from WL.INIT (or TAC.INIT) and DRAW.F. */
  loadMapTables(wlInit: Uint8Array, drawF: Uint8Array): MapTablesApi;
  /** CALL 3477 ($11DE): the units in square (x, y), Highlord slots first, at most 128. */
  unitsInSquare(s: StateBlock, t: MapTablesApi, x: number, y: number): SlotRef[];
  /** CALL 3471 ($1161): a unit off the map put in square (x, y), the square marked occupied. */
  placeUnit(s: StateBlock, t: MapTablesApi, side: Side, slot: number, x: number, y: number): void;
  /** CALL 3474 ($1B67): a unit taken off the map, its square's mark cleared when it empties. */
  removeUnit(s: StateBlock, t: MapTablesApi, side: Side, slot: number): void;
  /** CALL 3498 ($129F): a unit moved one square in direction d (0–7); its new square. */
  moveOneSquare(s: StateBlock, t: MapTablesApi, side: Side, slot: number, d: number): [number, number] | undefined;
  /** CALL 3489 ($1BAF): enemy units around (x, y), from `side`'s point of view. */
  zoneOfControl(s: StateBlock, t: MapTablesApi, side: Side, x: number, y: number): ZocResult;
  /** CALL 3516 ($15EC): `targetSide`'s units within range, nearest first. */
  searchUnits(s: StateBlock, t: MapTablesApi, p: SearchParams): SearchHit[];
  /** Whether the search from (x0, y0) reaches (x1, y1) within `range`. */
  searchReaches(t: MapTablesApi, x0: number, y0: number, x1: number, y1: number, range: number): boolean;
  /** CALL 3483 ($1263): the tile code at (x, y). */
  tile(s: StateBlock, t: MapTablesApi, x: number, y: number): number;
  /** A module's result pages; `stale` reads a byte read before it is written (the doc). */
  pages(stale?: (addr: number) => number): DrawFPagesApi;
}

/** DRAW.F's map display: the map window on the hi-res screen (docs/rules/map-display.md). */
export interface MapDisplayApi {
  /** CALL 3456: the whole window redrawn (docs/rules/map-display.md). */
  redraw(): void;
  /** $1192: square ($08, $09) redrawn if it is in the window (docs/rules/map-display.md). */
  drawSquare(): void;
  /** CALL 3531: square ($08, $09) drawn normally (docs/rules/map-display.md). */
  square(): void;
  /** CALL 3492: square ($08, $09) drawn inverted, the cursor (docs/rules/map-display.md). */
  cursor(): void;
  /** CALL 3534: the window centred on ($08, $09) and redrawn (docs/rules/map-display.md). */
  centre(): void;
  /** $1CBE: the window scrolled when ($08, $09) is on its edge (docs/rules/map-display.md). */
  follow(): void;
  /** CALL 3459: the window down (docs/rules/map-display.md). */
  scrollDown(): void;
  /** CALL 3462: the window up (docs/rules/map-display.md). */
  scrollUp(): void;
  /** CALL 3465: the window right (docs/rules/map-display.md). */
  scrollRight(): void;
  /** CALL 3468: the window left (docs/rules/map-display.md). */
  scrollLeft(): void;
  /** CALL 3498 without a unit: the cursor's step (docs/rules/map-display.md). */
  moveCursor(): void;
  /** CALL 3498's display with a unit moved from (x, y) (docs/rules/map-display.md). */
  movedUnit(x: number, y: number): void;
  /** The display part of CALL 3471, 3474, 3480 and 3486 (docs/rules/map-display.md). */
  changedSquare(x?: number, y?: number): void;
  /** POKE 800, the side for the units routines (docs/rules/map-display.md). */
  readonly side: number;
}

/** The screen: hi-res page 1, the text page and the memory under them (docs/rules/screen.md). */
export interface ScreenApi {
  /** The state block, the screen's memory from $D000 (docs/rules/screen.md). */
  readonly state: StateBlock;
  /** Main memory $0000–$BFFF (docs/rules/screen.md). */
  readonly ram: Uint8Array;
  /** DRAW.F's map display (docs/rules/screen.md). */
  readonly map: MapDisplayApi;
  /** CALL n for DRAW.F's display entries (docs/rules/screen.md). */
  call(n: number): void;
  /** PEEK (docs/rules/screen.md). */
  peek(a: number): number;
  /** POKE (docs/rules/screen.md). */
  poke(a: number, v: number): void;
  /** Called at each pause, with its length in 6502 cycles and its label (docs/rules/screen.md). */
  onDelay?: (cycles: number, label?: PauseLabel) => void;
  /** A pause of `n` passes of a counting loop (docs/rules/screen.md). */
  delay(n: number, kind?: DelayKind, cyclesPerPass?: number): void;
  /** Visible time without a counting loop: about `cycles` (docs/rules/screen.md). */
  work(cycles: number, label?: PauseLabel): void;
  /** For tests: called at `mark` (docs/rules/screen.md). */
  onMark?: (pc: number) => void;
  /** A point where the original's screen can be compared (docs/rules/screen.md). */
  mark(pc: number): void;
  /** POKE 902–905, CALL 3552: a box (docs/rules/screen.md). */
  boxAt(left: number, top: number, right: number, bottom: number): void;
  /** The text page showing instead of the hi-res screen (docs/rules/screen.md). */
  textMode: boolean;
  /** How many times the news pictures' step has been called, for tests (docs/rules/screen.md). */
  animationSteps: number;
  /** Hi-res page 1 (docs/rules/screen.md). */
  hires(): Uint8Array;
  /** HOME (docs/rules/screen.md). */
  home(): void;
  /** TEXT (docs/rules/screen.md). */
  text(): void;
  /** INVERSE (docs/rules/screen.md). */
  inverse(): void;
  /** NORMAL (docs/rules/screen.md). */
  normal(): void;
  /** HTAB n (docs/rules/screen.md). */
  htab(n: number): void;
  /** VTAB n (docs/rules/screen.md). */
  vtab(n: number): void;
  /** PRINT of a string, no newline (docs/rules/screen.md). */
  print(text: string): void;
  /** PRINT of a number, no newline (docs/rules/screen.md). */
  num(x: number): void;
  /** PRINT's newline (docs/rules/screen.md). */
  cr(): void;
  /** PRINT's comma (docs/rules/screen.md). */
  comma(): void;
  /** SPC(n) (docs/rules/screen.md). */
  spc(n: number): void;
  /** TAB(n) (docs/rules/screen.md). */
  tab(n: number): void;
  /** OUTDO ($DB5C) (docs/rules/screen.md). */
  outdo(c: number): void;
  /** COUT with DRAW.F's hook (docs/rules/screen.md). */
  cout(c: number): void;
  /** $1E93: character c drawn at a text row and column (docs/rules/screen.md). */
  drawChar(row: number, col: number, c: number): void;
  /** CLREOL ($FC9C) (docs/rules/screen.md). */
  clearToEnd(): void;
  /** $1FBF: the cursor of a typed line drawn (docs/rules/screen.md). */
  showCursor(): void;
  /** $1FD4: the cursor taken away (docs/rules/screen.md). */
  hideCursor(): void;
  /** The text page's character under the cursor (docs/rules/screen.md). */
  underCursor(): number;
  /** A count of fresh screens, for a UI (docs/rules/screen.md). */
  clears: number;
  /** $1E61: hi-res text rows cleared from `top` (docs/rules/screen.md). */
  clearRows(top: number): void;
  /** CALL 3528 ($1E8E) (docs/rules/screen.md). */
  clearWindow(): void;
  /** CALL 3549 ($1E89) (docs/rules/screen.md). */
  clearBottom(): void;
  /** CALL 3552 (docs/rules/screen.md). */
  box(): void;
  /** CALL 3537 ($1920): a string from a list (docs/rules/screen.md). */
  printString(): void;
}

/** The map display for a screen (the screen builds it with itself). */
export type MapDisplayFactory = (screen: ScreenApi) => MapDisplayApi;

/** A screen on a state block, with a copy of main memory `ram` (or zeros), its map from `makeMap` (docs/rules/screen.md). */
export type ScreenFactory = (state: StateBlock, ram: Uint8Array | undefined, makeMap: MapDisplayFactory) => ScreenApi;

/** The news pictures: AP's animation of the pictures P0–P12 on a screen (docs/rules/pictures.md). */
export interface AnimationApi {
  /** CALL 17003, 17006, 17009 or 17012: a picture started (docs/rules/pictures.md). */
  init(entry: number): void;
  /** CALL 17000: one frame drawn, or the restart (docs/rules/pictures.md). */
  step(): void;
}

/** The news pictures on a screen; making them reads and writes nothing (docs/rules/pictures.md). */
export type AnimationFactory = (screen: ScreenApi) => AnimationApi;

/** The opening menu's choices (module U). */
export interface NewGameOptions {
  /** A) Highlord played by the computer. */
  highlordComputer: boolean;
  /** B) The scenario (true) or the full campaign (false). */
  scenario: boolean;
  /** C) Level of play 1–5 (1 favours Whitestone, 5 Highlord). */
  level: number;
  /** D/E) Starting strength 1–5 (60%, 80%, 100%, 120%, 140%). */
  strengthHighlord: number;
  strengthWhitestone: number;
  /** F/G) Replacements 1–5. */
  replacementsHighlord: number;
  replacementsWhitestone: number;
  /** H) Alliance level 1–5. */
  allianceLevel: number;
}

/** The start: memory as HELLO leaves it, and a new game's state as module U builds it (docs/rules/start.md). */
export interface StartApi {
  /** The state block and the screen as HELLO leaves them, on a screen from `makeScreen` (docs/rules/start.md). */
  boot(files: FileSource, makeScreen: (state: StateBlock, ram?: Uint8Array) => ScreenApi): { state: StateBlock; screen: ScreenApi };
  /** U lines 9905–9909: the scenario's or the campaign's starting data (docs/rules/start.md). */
  loadGameData(s: StateBlock, files: FileSource, scenario: boolean): void;
  /** U lines 9915 and 10000: the computer Highlord's strategy, from one RND (docs/rules/start.md). */
  chooseStrategy(s: StateBlock, scenario: boolean, rnd: () => number): void;
  /** U lines 97–109: the options into the state (docs/rules/start.md). */
  applyOptions(s: StateBlock, options: NewGameOptions): void;
  /** The starting state, without the opening menu's screens (docs/rules/start.md). */
  newGame(disks: OriginalDisks, options: NewGameOptions, rnd: () => number): StateBlock;
}

/**
 * Which DRAW.F table file is at $0B00: the scenario disk's WL.INIT (loaded at boot), TAC.INIT
 * (during the battle display), or the game disk's WL.INIT (after a battle display), whose tile
 * heights differ from the scenario disk's.
 */
export type InitTable = 'scenario' | 'tactical' | 'game';

/** The loaders: what the module loaders V1–V6 load and do between modules (docs/rules/loader.md). */
export interface LoaderApi {
  /** & RECALL: a file loaded at `addr` (into the state block, and main memory if shown). */
  recall(state: StateBlock, data: Uint8Array, addr: number, screen?: ScreenApi): void;
  /** The loads before module `next` starts; the DRAW.F table file now at $0B00, if the loader changed it. */
  enterModule(state: StateBlock, files: FileSource, next: number, screen?: ScreenApi): InitTable | undefined;
  /** The loads after module I (the battle display) ends. */
  leaveBattleDisplay(state: StateBlock, files: FileSource, screen?: ScreenApi): InitTable;
  /** After D's MAP, the tiles for the map mode now set. */
  enterMapView(screen: ScreenApi, files: FileSource): void;
}

/** The unit taking a step, as the step rules see it (docs/rules/movement-steps.md). */
export interface Mover {
  /** The side it belongs to. */
  side: Side;
  /** Its unit number. */
  unit: number;
  /** Its unit type. */
  type: UnitType;
  /** Its nation. */
  nation: number;
  /** Whether it is carrying units (a transport with cargo aboard). */
  carrying: boolean;
}

/** One step's outcome: illegal, or where it goes and what it costs. */
export type Step =
  | { legal: false }
  /** `cantStop`: the unit may pass through but not end its move here. */
  | { legal: true; x: number; y: number; cost: number; cantStop: boolean };

/** What a step needs to know of the squares around it. */
export interface SquareLook {
  /** The units in (x, y), as DRAW.F's unitsInSquare lists them. */
  units(x: number, y: number): readonly SlotRef[];
  /** Whether (x, y) is in the zone of control of the moving unit's enemy. */
  zoc(x: number, y: number): boolean;
}

/** D's step rules: whether one step of movement is legal and what it costs (docs/rules/movement-steps.md). */
export interface StepRules {
  /** A unit type's movement class: 0 ground, 1 air, 2 fleet, 3 wizard. */
  movementClass(type: UnitType): number;
  /** The mountain nations (docs/rules/movement-steps.md). */
  MOUNTAIN_NATIONS: readonly number[];
  /** The forest nations (docs/rules/movement-steps.md). */
  FOREST_NATIONS: readonly number[];
  /**
   * One step of `m` in direction `dir` (1–8) from (x, y), with `op` operation points left and
   * `moved` if it has already moved this turn; `look` gives the squares' units and the enemy's
   * zones of control. It changes nothing.
   */
  stepRule(s: StateBlock, t: MapTablesApi, m: Mover, x: number, y: number, dir: number, op: number,
    moved: boolean, look: SquareLook): Step;
}

/** The foundations, one implementation of each. */
export type FoundationImpls = {
  drawf: DrawFApi;
  screen: ScreenFactory;
  mapDisplay: MapDisplayFactory;
  pictures: AnimationFactory;
  start: StartApi;
  loader: LoaderApi;
};
