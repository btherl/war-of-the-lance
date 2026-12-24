# The computer's moves (module C)

Module C is the second half of a computer side's turn: after module B has given every unit a
target, C moves the side's units, class by class, one square at a time; dragons, leaders and
wizards may pick a target of their own; fleets sail from sea region to sea region towards the
landing square B left, and load or unload one unit there; and at the end C decides which of
Whitestone's stacks the Highlord's units will attack. Then it hands over to module J. C waits for
no key. It draws random numbers (the `'highlord'` stream). With a screen it shows the map, HIGHLORD
MOVING, and each unit's steps.

This doc gives the remake's behaviour, which follows the original's code (checked byte for byte
against the original; `docs/rules/reading.md`). Where the remake differs from the original, the
doc says so ("Where the remake differs from the original"). The original's labels (L6BA6 and the
like) and variable addresses are given plain names ("Names"), which this doc uses; a label
appears only as a citation of C's decompile, not as an instruction. The plain-English account is
`docs/highlord-strategy.md`, sections 4 and 5; B is `docs/rules/objectives.md`, whose conventions
this doc follows.

C is written, as B is, as one long routine with many small subroutines that share the module's
variables. This doc keeps that shape: it names C's values (below), and every step says which
values it sets and which it reads. **A value keeps whatever it was last set to, across parts and
across units**, and several steps read a value some earlier part (or the previous unit's move)
left behind; where that matters the doc says "as last set". Exactly:

- Nothing is local. The small routines of Parts 2 to 5 set the module's own values, and a value a
  routine sets stays set after it returns; a step that runs a routine sets everything the routine
  sets on the way it takes, in the routine's order (a routine that returns early, such as
  findCountry with country 27, sets only what it set before returning).
- A loop's variable is a named value too, and keeps the value that ended the loop: b + 1 after
  "for i = a to b", or one more than the value a step set to leave it early. (No loop in C is left
  by a jump or a return.)
- "As last set" means the last assignment C made, in the order it ran, whichever part made it;
  before the first, the value is 0 ("C's values").
- A unit's move resets only the values Part 8, step 2 lists (and what steps 3 and 8 set); every
  other value, the scratch values above all, comes into the unit's move as the previous unit's
  move (or Part 6, for the first) left it.

## Contents

- Terms and names; C's values; C's DATA; what C uses of its context; its start and end; the
  screen; how the parts are written.
- Part 1: the start (L4C9C, L8177, L81AD, setUpScreen)
- Part 2: reading a unit (readUnit and its pieces, readNationStatus, writeNation)
- Part 3: squares, distances and directions (measureDistance, measureProgress, findHeading,
  findNeighbour, readTargetDistance, writeTarget, makeWaypointTarget)
- Part 4: the map routines and the screen's small steps (listUnitsInSquare, readTerrain,
  checkZoneOfControl, findEnemyBeside, findEnemyNear, searchFromSquare, removeUnitFromSquare,
  placeUnitOnSquare, redrawSquare, showWindow, showCursor)
- Part 5: stacking, the country, and two checks (checkStacking, findCountry, checkMountainNation,
  findEnemyFleetBeside)
- Part 6: the order of moving (buildOrderList)
- Part 7: the classes (readWindowCorner, moveClassUnits, advanceToNextClass)
- Part 8: a unit's move begins (moveUnit, chooseClass)
- Part 9: a dragon's, leader's or wizard's own target (chooseOwnTarget)
- Part 10: before each step (afterStep, measureAgain, goForWaypoint, checkZone, inEnemyZone,
  nextToTarget, targetOccupied)
- Part 11: the direction and the other tries (chooseDirection, tryDirection, inNeutralCountry,
  costsTooMuch, stepBlocked, tryNextDirection, tryKeptDirection)
- Part 12: one step (stepInDirection to L70B4)
- Part 13: the end of a unit's move (endOfMove, endWithRedraw, goBackToStop)
- Part 14: a fleet's move (moveFleet, loadOrUnload)
- Part 15: a fleet's sea region (chooseRegion, chooseNextSquare, measureLandingDistance,
  findRegionSquare)
- Part 16: loading (startLoading, listCargo, findLoaders, takeAboard, finishLoading)
- Part 17: unloading, and the `cargo-slot` fix (unloadCargo, checkLandingSquare, findFreeSlot,
  tryNextLandingSquare, tryLandingSquare, putCargoDown)
- Part 18: the attacks (chooseAttacks, judgeStack, workOutAttackStrength, considerAttacker)
- Part 19: the end (finishMoves)
- Cross-cutting: the pauses, the marks and without a screen; calls to the foundations; the draws;
  the write table; comparisons and the FAC; the side C plays for; playing on past turn 30; the
  limits; the fix and the stray reads; where the remake differs from the original.

## Terms and names

B's doc ("Terms and names") defines, and this doc uses as there: **side 0** (the Highlord) and
**side 1** (Whitestone); **the byte X** and its `peek` and `poke`; **the areas** TU = $DB6B, UN =
$DB4A, NA = $E485, RX = $FB18, UD = $E7B8, SL = $D9F6, DT = TU + 672, **TGX** = NA + 186 and
**TGY** = NA + 366 (a slot's target square); **the unit arrays** U0 to U9; **slots**, the byte
SL + slot + 180 × s and **a slot's square in side s's list**, and **the last slot** of side s,
the byte TU + 332 + s; **a nation's status** (the byte TU + 607 + n = 50 × status + low); the
**nations**, **types** and **foot**; **the distance**, **the search distance** and **directions**
1 to 8 (N, NE, E, SE, S, SW, W, NW, with x step (the byte TU + 687 + d) − 1 and y step (the byte TU
+ 695 + d) − 1); **a flag** "(a = b)"; and **the pages** (C's result pages object, and "the page
byte a"). In addition:

- **The order list**: the bytes NA + 0 on (C's own use of NA; B's tables there are no longer
  needed by C): the units to move, in order, with 255 after the last.
- **The preferences**: the bytes NA + 546 to NA + 609, from C's DATA: 8 directions for each
  heading, the byte NA + 546 + 8 × (heading − 1) + i being the i-th (from 0).
- **The tried table**: the bytes NA + 610 to NA + 617.
- **Terrain** t of a tile code c: the byte TU + 94 + c. The numbers C tests: 2 forest, 3 mountain,
  5 tunnel, 6 tunnel entrance, 7 river, 8 stream, 9 port city, 10 coast, 11 sea, 12 the Maelstrom,
  14 tower, 15 dwarven fort, 16 fortress, 17 bridge, 18 fortified city, 19 marsh, 20 desert
  (`docs/rules/movement-steps.md`, "The terrains").
- **The mountain nations**: 0, 5, 6, 21 and 24 (Blode, Kaolyn, Kern, Thorbardin, Zhakar).
  **The forest nations**: 2, 4, 16 and 18 (Goodlund, Hylo, Qualinesti, Silvanesti).
- **Classes** (cls, Part 8): 0 foot units and leaders, 1 pegasi, griffons, dragons and citadels,
  2 fleets, 3 wizards.
- **maxX, maxY**: the tables' `maxX` and `maxY` (69 and 47; the original's PEEK(3218) and
  PEEK(3219)).
- **A square's region** for fleets: the sea regions 0 to 8 of Part 15 (not B's findRegion regions).

### C's values

Every value starts at 0 when C starts (the loader runs C from its start, whose CLEAR zeroes them)
and is module-wide. The names are the doc's; the original's variable is given for citation.
Values with no stable meaning are named in "Names" (workA to workE, tempA to tempC and the rest).

| Name | Original | What it holds |
|---|---|---|
| side | V93DE | the byte TU+1 at the start: the side C plays for; Part 18 sets it to 1, then 0 |
| turn | V93E3 | the byte TU (never read again) |
| landX, landY | V93D9, V93D4 | the bytes UN and UN+1 at the start: B's landing square |
| level, strategy | V9160, V914A | the bytes RX+51 (0–2) and RX+50 (strategy is never read) |
| unit, slot | V9316, V9394 | a unit number; a slot number |
| mover | V929E | the unit whose move is being made (Part 17 sets it to the cargo for one checkStacking, then back to the fleet) |
| uslot, entry | V92DA, V92D5 | a unit's U7 byte; slot + 180 × side (readSlotSquare) |
| x, y | V93A5, V93C5 | a square: the moving unit's, mostly |
| qx, qy | V9380, V937B | a square looked at: listed, stepped to, tested |
| tx, ty | V938F, V938A | the target written by writeTarget |
| ax, ay | V93AA, V93CA | the square a distance or direction is worked out to |
| dist | V9385 | a distance (measureDistance, measureLandingDistance, measureProgress) |
| heading, dir | V93AF, V9222 | the direction to the target (findHeading); the direction of the step tried |
| lastDir | V926C | the last direction stepped (20 at a unit's start); Part 18: the number of defenders |
| n, sqSide | V9351, V934C | the units listed in a square (0–11, listUnitsInSquare), and the side of the first (255: none); n is also Part 6's count of units in the order list, findEnemyFleetBeside's loop and Part 16's count of found units |
| tile, terrain | (PEEK 841), V9347 | a square's tile code and terrain |
| str | V9371 | a unit's troops (readTroops), then its strength (workOutAttackStrength) |
| quality, item | (named), V9311 | from U1; item is a fleet's sea region |
| op, moved | V9302, V9307 | from U2: operation points (0–63) and the moved bit |
| carrying, patrol, nation | V92FD, V92F8, V92F3 | from U3 |
| race | (named) | U4's low five bits |
| fatigue, ordinal | (named) | from U5 |
| utype, owner | (named) | from U6 |
| status, low | V92D0, V92CB | a nation's status (readNationStatus) |
| country | V9299 | the country of a square (findCountry; 27: none) |
| zocHere, zocNext | V928F, V928A | an enemy next to the unit's square; next to the square stepped to |
| cls | V9258 | the moving unit's class (Part 8) |
| over, water | V9244, V920E | stacking (checkStacking): limits broken (0–2, then made 1 by n > 9); 1 for water a fleet may enter |
| big, fliers, fleets | V921D, V9218, V9213 | checkStacking's counts |
| cantStop | V9280 | 1 when the square stepped to is one the unit may not stop on; Part 18: the foot units' strength |
| stuck | V927B | cantStop of the last step made; Part 18: the dragons' strength |
| backX, backY | V9253, V924E | the last square the unit could stop on |
| kept | V925D | a direction kept to try last (0: none) |
| arrived | V9262 | 1 once the unit has taken its waypoint as its target (makeWaypointTarget) |
| retried, retries | V9267, V9249 | 1 once the last direction stepped has been tried again since that step; how often in this move (Part 11) |
| steps, four, fourX, fourY | V9276, V9271, V92B7, V92B2 | steps made; steps since the last progress check, and the square then |
| tries | V91E4 | not a count of alternatives: 0 at each try from tryDirection (the heading's and each preference's), up by 1 at each refusal that reaches tryNextDirection; 10 while the kept direction is tried (Part 11) |
| cost, fromTerrain | V91EE, V91A3 | a step's cost; the terrain stepped from (Part 18: the fortified flag) |
| tileHere | V91F8 | a fleet's tile code (Part 14) |
| goal | V9194 | the sea region a fleet heads for (Part 15) |
| regionSet | V9285 | 1 once Part 15 has given the fleet its region's square this move |
| job | V91F3 | 1 load, 2 unload (Part 16) |
| flierCarrier | V91CB | 1 if the unit loading is a pegasus or griffon (never: Part 16) |
| fleetMoved, fleet | V91C6, V91C1 | the fleet's moved bit and number when Part 16 starts |
| far | V91BC | Part 16: the farthest Highlord unit's search distance within 4 (2: wait) |
| cargoN, cargoBig | V91D5, V91DA | Part 16: units listed as cargo; the foot units among them |
| fx, fy, nb | V91B2, V91AD, V91A8 | Part 17: the fleet's square; the neighbour tried |
| defenceStrength, attackStrength | V9294, V916F | Part 18: 1 + the defenders' strength; 1 + the attackers' (defenceStrength is set to 20 at each unit's start and not read in the moves) |
| attackersFound, attackersTaken | V916A, V9165 | Part 18: Highlord units found; attackers taken |
| stackX, stackY | V9179, V9174 | Part 18: the stack's square |
| stackIndex, attackIndex | V917E, V914F | Part 18's loops |
| orderPlace, classLast, classNumber | V92A8, V92A3, V92AD | Part 7: the place in the order list, the class's last place, the class |
| workA, workB, workC, workD, passedValue, workE, loopCounter, tempA, tempB, tempC, searchReach, searchForSide, searchFromSide, otherSide, regionDist | V9447, V93B4, V93CF, V9331, V9362, V9233, V91FD, V9140, V9145, V913B, V9342, V9327, V932C, V91DF, V918F | as each part says |

Set and never read (they may be left out): turn, strategy, defenceStrength's 20, unusedClear
(0 at tryDirection), startX and startY (the step's start square), clearedBits (0 at each step),
unusedZero (0 in listCargo), cargoCopy (cargoN in Part 17), and the first loop counter of Part 1.
**alwaysZero** is read (measureLandingDistance) and never set: it is always 0. The original also has
the compiler's temporaries within one statement (the raw decompile's); they carry nothing between
statements. This doc names three of them, tempA, tempB and tempC, only where a part spells a
statement out step by step (to show where a draw is stored); each is set and read within that one
statement, so the scratch row above lists them, but nothing reads one "as last set".

### C's DATA

C reads its DATA from its own file on the disks, as the original does: `compiledData` on
`ctx.files('C')`, 65 texts, read as numbers; items 0 to 63 are read at the start (Part 1) into
NA+546 to NA+609; the last text is empty and never read. They are the preferences: for heading h
(1 to 8), items 8(h − 1) to 8(h − 1) + 7:

| Heading | Preferences, index 0 to 7 |
|---|---|
| 1 (N) | 1, 8, 2, 7, 3, 6, 4, 5 |
| 2 (NE) | 2, 1, 3, 8, 4, 7, 5, 6 |
| 3 (E) | 3, 2, 4, 1, 5, 8, 6, 7 |
| 4 (SE) | 4, 3, 5, 2, 6, 1, 7, 8 |
| 5 (S) | 5, 4, 6, 3, 7, 2, 8, 1 |
| 6 (SW) | 6, 5, 7, 4, 8, 3, 1, 2 |
| 7 (W) | 7, 6, 8, 5, 1, 4, 2, 3 |
| 8 (NW) | 8, 7, 1, 6, 2, 5, 3, 4 |

Index 0 is the heading itself, then the neighbours to either side alternately, widening, the one
anticlockwise first (heading − 1, then heading + 1, counted round 1 to 8); index 7
is the opposite direction. C reads the table (it does not assume it); Part 11 uses indices 1 to 6
only, so the opposite direction is never tried as an alternative.

## What C uses of its context

- `state`, and `tables` (for the map routines, and `maxX`, `maxY`).
- `files`: C's file, for its DATA (required).
- `rnd`, and `rndKey` when given ("The draws").
- `screen`: optional. Without it C makes no screen action, no pause and no mark ("The pauses, the
  marks and without a screen").
- `strayRead`: given to the pages object as its `stale` reader, and read directly for the
  window's corner (Part 7) ("The fix and the stray reads").
- `fixes` and `originalBugs`, through `fixed(ctx, 'cargo-slot')` (Part 17).
- Nothing else: no poll, no `say`, no `usrRead`, no `strayImpact`. It ignores `entry`.

## C's start, its end, and what it leaves

- C is module 3 (`Module.ComputerMoves`). It always returns 10 (`Module.Naval`, J), after Part 19.
- With a screen it POKEs 9 with 10 just before returning (Part 19). Headless it writes nothing
  there.
- Of the bytes the loaders read (reading.md), C writes UN+0 to UN+10 (square listings) and UN+14
  to UN+19 (the class counts); the loaders read UN only before P. It writes nothing to main memory
  880.
- What C leaves in the state block is the write table's list ("The write table"). J reads the
  units' squares, U2, U3, U8 and U9 among others, and TU+252 on (`docs/rules/naval.md`).

## The screen

The driver has done the loader's HOME and CALL 3528 before C starts. C's screen actions are in
Parts 1, 4, 8, 12, 13, 16, 17 and 19; with a screen only, and in the order the parts give. Each is
the `ScreenApi` member named: `home`, `call(n)`, `poke(a, v)`, `vtab`, `htab`, `print`, `cr`,
`work(cycles)` (never with a label), `mark(pc)`, `map.movedUnit(x, y)` and
`map.changedSquare(x?, y?)`. The text says HIGHLORD whichever side C plays for, as in the original.
(The remake's computer Whitestone never runs C: the presenter draws C's start and steps for it,
with WHITESTONE MOVING at column 11 and its own rules for which steps are drawn,
`docs/rules/computer-whitestone.md`, Parts 3 and 4.)

## How the parts are written

As B's doc: each part is a list of steps run in order. "Set a = b" assigns a named value (often
written "a = b"); "return" ends the routine the part describes; "go to a place" goes on at that step
of the part named (C's routines jump between places; each part says where each way out leads). A
routine named in a step ("run readSlotSquare") is run there in full, with every value it sets. **A
loop "for i = a to b"** is the compiled FOR: b is worked out once, at the start; the body always
runs at least once, even when a > b; after each pass i goes up by 1 and the loop ends when i > b. A
step that sets the loop's own variable takes effect at that check.

## Names

The original's labels (L####) and variable addresses (V####, VA###) are given plain names here, and
the rest of this doc uses the names. A label stays in the text only as a citation, in parentheses
where the doc cites the original's code. A name is a camelCase noun for a value and a verb phrase
for a step; a place (a label the unit's move goes on from) is named for where in the move it is. C's
variables are its own: the same-looking address in B is another variable, with its own row in B's
doc. showWindow and showCursor (L50A3 and L50BE, which the presenter also draws) are one thing in
both docs, with one name. The values the doc already named (unit, slot, side, str and the rest, "C's
values") are not listed here: only the original's names that had none are. workA to workE are C's
working values, which several routines use for whatever they need; tempA to tempC are the compiler's
temporaries within one statement. A row with a lowercase original is the spelling a test uses (a
case variant, or a test's helper name).

| Original | Name | What it is |
|---|---|---|
| V913B | tempC | the compiler's temporary within one statement: a flag, or 100 x a random number |
| V9140 | tempA | the compiler's temporary within one statement: a flag, or 10 x a random number |
| V9145 | tempB | the compiler's temporary within one statement: a flag |
| V914F | attackIndex | Part 18: the loops over the attackers and the defenders |
| V9165 | attackersTaken | Part 18: the attackers taken |
| V916A | attackersFound | Part 18: the Highlord units found near a stack |
| V916F | attackStrength | Part 18: 1 + the attackers' strength |
| V9174 | stackY | Part 18: the stack's row |
| V9179 | stackX | Part 18: the stack's column |
| V917E | stackIndex | Part 18: the loop over Whitestone's slots |
| V918F | regionDist | the distance from the region's square to the landing |
| V9199 | startY | the step's start row (set, never read) |
| V919E | startX | the step's start column (set, never read) |
| V91B7 | cargoCopy | cargoN kept in Part 17 (set, never read) |
| V91D0 | unusedZero | 0 in listCargo (set, never read) |
| V91DF | otherSide | 1 - side, the other side's number |
| V91E9 | unusedClear | 0 in tryDirection (set, never read) |
| V91FD | loopCounter | a loop counter: the order's class (Part 6), the pass of the attacks, the tries of a random neighbour, the units taken aboard; the original also keeps a country byte's low part here: use a local name there |
| V9222 | dir | the direction of the step tried (the doc's own name for it) |
| V9233 | workE | the loop over a square's listed units or a unit's neighbours; also the number of neighbours of a square, a unit's y kept aside, a water flag |
| V926C | lastDir | the last direction stepped (20 at a unit's start); in Part 18, the number of units in the stack (the doc's own name for it) |
| V9294 | defenceStrength | Part 18: 1 + the defenders' strength (20 at each unit's start, never read in the moves) |
| V92A3 | classLast | the last place in the order list of the class being moved |
| V92A8 | orderPlace | the place in the order list of the unit being moved |
| V92AD | classNumber | the class being moved (0 to 4) |
| V92BC | alwaysZero | read by measureLandingDistance and never set: always 0 |
| V92EE | clearedBits | 0 at each step (set, never read) |
| V9327 | searchForSide | the side a search looks for |
| V932C | searchFromSide | the side a search looks from |
| V9331 | workD | a flag or count left by the searches: an enemy was found, the high part of a country byte, a loop's counter |
| V9342 | searchReach | the reach less one: a search's range is reach + 1 |
| V9362 | passedValue | a value one routine leaves for a later one: the country walk's end row, a unit's x, a search distance, a nation, the fortified flag, the attack's multiplier |
| V93B4 | workB | second working value: a byte just read, the absolute dx, the off-map flag, a loop counter, an op byte |
| V93CF | workC | third working value: a byte read, a flag (ay > y), the best preference's index |
| V9447 | workA | first working value: a direction code (15 + a direction), an address, a zone-of-control flag, a region, the country walk's address |
| v916f | attackStrength | a case variant of V916F (a test's spelling) |
| v9362 | passedValue | a case variant of V9362 (a test's spelling) |
| L4EBC | writeTarget | poke a slot's target square from (tx, ty) |
| L4EE3 | redrawSquare | redraw the square (x, y) on the screen |
| L4EFF | setUpScreen | the screen's start: HOME, the window, the cursor, HIGHLORD MOVING |
| L4F54 | findHeading | the direction from (x, y) towards (ax, ay) |
| L4FD3 | findNeighbour | the neighbour of (x, y) in a direction, and whether it is off the map |
| L50A3 | showWindow | the window on (x, y), with its pauses and the marker (the presenter draws it too) |
| L50BE | showCursor | the cursor on (x, y) (the presenter draws it too) |
| L50DA | readTargetDistance | the slot's target as (ax, ay) and the distance to it |
| L5130 | workOutAttackStrength | a unit's strength for the attack decision |
| L51C2 | listUnitsInSquare | list a square's units into UN+0 on, with their count and the first one's side |
| L5239 | readTerrain | a square's tile code and terrain |
| L526F | checkZoneOfControl | whether an enemy is in or next to a square |
| L52BA | findEnemyBeside | the enemy within search distance 1 of a slot's square (sets reach 1, goes on into findEnemyNear) |
| L52C0 | findEnemyNear | the enemy within the reach of a slot's square |
| L5367 | searchFromSquare | a search for units near (x, y) |
| L53EE | readUnit | every field of a unit and its slot's square |
| L5401 | readTroops | a unit's troops, quality and item |
| L545E | readOps | a unit's operation points and moved bit |
| L54A3 | readNation | a unit's nation, patrol and carrying bit |
| L54DF | readRace | a unit's race |
| L550C | readFatigue | a unit's fatigue and ordinal |
| L553C | readType | a unit's type and owner |
| L556D | readOrders | a unit's slot, waypoint and icon fields |
| L5596 | readSlotSquare | a slot's square in a side's list |
| L55CE | readNationStatus | a nation's status and low part |
| L566A | writeNation | poke a unit's nation, patrol and carrying byte |
| L5782 | measureDistance | the distance between (x, y) and (ax, ay) |
| L57B4 | measureLandingDistance | the distance to the landing, with the row difference taken from landY |
| L57EA | measureProgress | the distance from (x, y) to the square four steps ago |
| L5824 | readWindowCorner | the map window's corner, read and never used |
| L584E | moveClassUnits | the units of one class, in order |
| L5882 | moveUnit | one unit's move, from its start to its end |
| L596B | chooseClass | a unit's class (0 to 3) |
| L5A10 | afterStep | Place: after a step (or the first): the zone, the distance |
| L5A4E | measureAgain | Place: the distance to the target is worked out again |
| L5A5E | goForWaypoint | Place: the target reached: take the waypoint |
| L5A77 | endOfMove | Place: the end of a unit's move |
| L5A84 | endWithRedraw | Place: the move ends with the square redrawn |
| L5A8A | goBackToStop | Place: the unit is on a square where it may not stop: back to the last one it could |
| L5AE3 | checkZone | Place: decide by the zone of control and the OP left |
| L5B35 | nextToTarget | Place: next to the target |
| L5BB2 | targetOccupied | Place: next to an occupied target: stop or pick another square |
| L5C0F | pickNeighbourTarget | Place: pick a neighbour of the target as the new target |
| L5C24 | tryRandomTargetNeighbour | the random neighbour of the target tried again and again |
| L5CCB | inEnemyZone | Place: in an enemy's zone of control |
| L5D1A | checkStacking | the stacking limits of a square for the moving unit |
| L5EB8 | findCountry | the country of a square |
| L5F7E | makeWaypointTarget | the unit's waypoint becomes its target |
| L5FAF | moveFleet | a fleet's move (Part 14) |
| L6052 | loadOrUnload | a fleet at its target: unload, wait or load |
| L6120 | chooseDirection | Place: the direction to try first |
| L6164 | tryDirection | Place: a direction tried |
| L6189 | findEnemyFleetBeside | an enemy fleet on patrol next to the moving fleet |
| L624A | findFreeSlot | a free slot in the side's list |
| L62E7 | checkLandingSquare | whether a unit may not be put down on a square |
| L636D | removeUnitFromSquare | take a unit off a square (the state, and the screen's marks) |
| L63A1 | placeUnitOnSquare | put a unit on a square (the state, and the screen's marks) |
| L63D5 | checkMountainNation | whether the nation is a mountain nation |
| L6412 | listCargo | the units aboard the fleet |
| L64E0 | startLoading | a fleet's load or unload begins: the cargo's list |
| L664A | findLoaders | the foot units that can be taken aboard |
| L6751 | takeAboard | the first unit taken aboard |
| L6899 | finishLoading | the end of a load or unload attempt |
| L68CE | unloadCargo | put one unit down (Part 17) |
| L694D | tryNextLandingSquare | the next square around the fleet to put the cargo on |
| L69B4 | tryLandingSquare | the square (qx, qy) tried for the cargo |
| L6A56 | putCargoDown | the cargo is put down |
| L6BA6 | stepInDirection | Place: one step in dir |
| L6D82 | checkNextZone | the zone of control at the square stepped to |
| L6E9C | workOutCost | the step's cost |
| L6F56 | makeStep | the move itself |
| L70B7 | chooseOwnTarget | a dragon's, leader's or wizard's own target |
| L720F | weighSearchDistance | Part 9's way on by the found unit's search distance |
| L723D | weighNeighbours | Part 9's count of neighbours and the choice of way on |
| L72EC | tryRandomNeighbours | a random neighbour tried up to 12 times |
| L7358 | writeOwnTarget | the target written, with the waypoint |
| L7391 | restoreMover | the mover's unit, slot and square back |
| L73A7 | chooseRegion | the sea region a fleet heads for |
| L74CD | chooseNextSquare | the fleet's next square |
| L757D | testGoalRegion | in the goal region: the landing or the region's square |
| L7630 | testNearTarget | an empty fleet near its target keeps it |
| L7678 | headForRegion | head for the region's square, or the next region's |
| L76D6 | writeFleetTarget | the region kept in the fleet's byte, the target written |
| L7725 | findRegionSquare | a sea region's square |
| L781E | advanceToNextClass | the next class |
| L7841 | buildOrderList | the order of moving: the moved bits and the order list |
| L7A17 | inNeutralCountry | Place: blocked by a neutral country |
| L7A3C | costsTooMuch | Place: the step costs more than the OP left |
| L7A58 | stepBlocked | Place: the step is blocked |
| L7ADC | tryNextDirection | Place: the next preference |
| L7B79 | tryKeptDirection | Place: the kept direction, or the end |
| L7BC1 | chooseAttacks | which of Whitestone's stacks the Highlord's units attack |
| L7C96 | judgeStack | one Whitestone stack |
| L7E6A | considerAttacker | one Highlord unit near the stack |
| L7F36 | countAttacker | a unit counted as an attacker |
| L8134 | markStackDealtWith | mark every unit of the stack as dealt with |
| L81EC | finishMoves | C's end: the mark, HOME, return 10 |
| l5faf | moveFleet | a case variant of L5FAF (a test's spelling) |
| l64e0 | startLoading | a case variant of L64E0 (a test's spelling) |
| l73a7 | chooseRegion | a case variant of L73A7 (a test's spelling) |
| l74cd | chooseNextSquare | a case variant of L74CD (a test's spelling) |
| l7bc1 | chooseAttacks | a case variant of L7BC1 (a test's spelling) |
| run7C96 | runJudgeStack | a test's helper name: "run" + 7C96 |

## Part 1: the start (L4C9C, L8177, L81AD, setUpScreen)

1. turn = the byte TU; side = the byte TU+1; landX = the byte UN; landY = the byte UN+1.
2. Read DATA items 0–63 into NA+546 to NA+609, in order. This sets no named value (the original's
   counter workB and item workA, left as 64 and 4, are set again before anything reads them).
3. With a screen (setUpScreen): `home`; `call(3528)`; `poke(3225, 1)`; `poke(801, 0)`; `poke(798,
   0)`; `poke(837, 255)`; `poke(843, 255)`; run showWindow (with x, y both 0: the window at the
   map's corner); run showCursor; `vtab(22)`; `htab(12)`; `print('HIGHLORD MOVING')`; `cr()`.
4. level = the byte RX+51; strategy = the byte RX+50.
5. Go to Part 6.

## Part 2: reading a unit

These read the fields of unit (or of slot). Each sets exactly the values listed.

- **readTroops** (L5401; troops, quality, item): str = the byte U0 + unit; workB = the byte U1 +
  unit; workA = INT(workB / 128); str = str + 256 × workA; workC = workB − 128 × workA; quality =
  INT(workC / 15); item = workC − 15 × quality. (B's readTroops, with C's names.)
- **readOps** (L545E; op): workB = the byte U2 + unit; workA = workB − 128 × INT(workB / 128); moved
  = INT(workA / 64); op = workA − 64 × moved.
- **readNation** (L54A3; nation): workB = the byte U3 + unit; carrying = INT(workB / 128); workA =
  workB − 128 × carrying; patrol = INT(workA / 32); nation = workA − 32 × patrol; then run readRace.
- **readRace** (L54DF): workB = the byte U4 + unit; race = workB − 32 × INT(workB / 32).
- **readFatigue** (L550C): workB = the byte U5 + unit; fatigue = INT(workB / 10); ordinal = workB −
  10 × fatigue; then run readType.
- **readType** (L553C; type): workB = the byte U6 + unit; utype = INT(workB / 3); owner = workB − 3
  × utype. (B's readUnitType.)
- **readOrders** (L556D; orders): uslot = the byte U7 + unit; ax = the byte U8 + unit; ay = the byte
  U9 + unit.
- **readSlotSquare** (L5596; a slot's square): entry = slot + 180 × side; x = the byte UD + 4 ×
  entry; y = the byte UD + 1 + 4 × entry. (B's readSlotSquare, with side for B's side.)
- **readUnit** (L53EE; everything): run readTroops, readOps, readNation, readFatigue, readOrders,
  readSlotSquare, in that order.
- **readNationStatus** (L55CE; a nation's status): workB = the byte TU + 607 + nation; status =
  INT(workB / 50); low = workB − 50 × status. (B's readNationStatus, with nation for unitNation: C
  puts a country there too.)
- **writeNation** (L566A): poke U3 + unit with nation + 128 × carrying + 32 × patrol.

Every unit number is used as it is, 255 included (the byte Uk + 255 is the byte U(k+1) + 0), and
every slot too (slot 255 of side 0 is entry 255, Whitestone's slot 75's).

## Part 3: squares, distances and directions

- **measureDistance, the distance** (L5782): workB = |x − ax|; workA = |y − ay|; dist = workB, and
  if workB < workA, dist = workA. (B's measureDistance.)
- **measureProgress** (L57EA): the same from (x, y) to (fourX, fourY): workB = |x − fourX|; workA =
  |y − fourY|; dist the larger.
- **readTargetDistance** (L50DA; the slot's target): ax = the byte TGX + slot; ay = the byte TGY +
  slot; run measureDistance.
- **writeTarget** (L4EBC; a slot's target written): poke TGX + slot with tx and TGY + slot with ty
  ("Big numbers" in "The limits" for values outside 0–255).
- **makeWaypointTarget** (L5F7E; the waypoint becomes the target): tx = the byte U8 + unit; ty = the
  byte U9 + unit; ax = tx; ay = ty; run measureDistance; run writeTarget; arrived = 1.
- **findNeighbour, a neighbour** (L4FD3): from (x, y), the square in direction workA − 15 (callers
  set workA = 15 + a direction 1 to 8). workC = 0; workB = (the byte DT + workA + 8 × workC) − 1;
  workC = 1; qx = x + workB; workB = (the byte DT + workA + 8) − 1; qy = y + workB; then workB = 1
  if qx < 0, qx > maxX, qy < 0 or qy > maxY, else 0. (B's stepToNeighbour with one step; the
  original's L5044 is the byte read.) Nothing is refused here: the caller looks at workB.
- **findHeading, the heading** (L4F54; towards (ax, ay) from (x, y); dist, workB and workA as
  measureDistance last left them, which every caller has just run):
  - If dist is 1: run measureDistance again; workC = (ay > y). If workB = 0: heading = 1 + 4 ×
    workC; return. If workA = 0: heading = 3 + 4 × (ax < x); return. Otherwise go on to the
    diagonal.
  - Otherwise: workC = (ay > y). If workA > 2 × workB: heading = 1 + 4 × workC; return. If workB >
    2 × workA: heading = 3 + 4 × (ax < x); return.
  - The diagonal: heading = 8 − 2 × workC (NW or SW); then if ax > x, heading = 2 + 2 × workC (NE
    or SE).

  So a target more than twice as far one way as the other is headed for straight (N, S, E or W), and
  anything else diagonally; next to the target, straight only when it is straight. (B's
  findDirection is the next-to-the-target rule alone.)

## Part 4: the map routines and the screen's small steps

- **listUnitsInSquare, a square's units** (L51C2): `unitsInSquare` at (qx, qy), given to the pages
  object's `square`. Then n = 0, and while the page byte $0880 + n (read directly from the pages
  object's first page, `p08`, never through its stale reader) is below 255 and n is below 11: poke
  UN + n with it, and n + 1. workB is left as the last byte read. Then sqSide = `p08[0]` (read
  directly): the first unit's side, 255 for an empty square. (B's listUnitsInSquare.)
- **readTerrain, a square's terrain** (L5239): tile = `tileCode` at (qx, qy); terrain = the byte TU
  + 94 + tile. (B's readTerrain, without B's workB.)
- **checkZoneOfControl, the zone of control** (L526F): `zoneOfControl` for side at (qx, qy), given
  to the pages object's `zoc`; workA = (its `total` is not 0): 1 when an enemy unit (of 1 − side) is
  in the square or next to it.
- **findEnemyBeside, findEnemyNear, the enemy near a slot** (L52BA): findEnemyBeside sets
  searchReach = 1 and goes on into findEnemyNear. findEnemyNear: `searchUnits` with originSlot slot,
  originSide side, targetSide 1 − side, x = x, y = y, budget 4, facing 0, arcTest 128, range
  searchReach + 1, defaultHeight 5, stopAtFirst 0, given to the pages object's `search`; workD =
  (the page byte 2304 > 0). (The origin is the slot's square in side's list; x and y are passed but
  not used for a slot other than 255.)
- **searchFromSquare, a search from a square** (L5367): `searchUnits` with originSlot 255,
  originSide searchFromSide, targetSide searchForSide, x = x, y = y, budget 99, facing 0, arcTest
  128, range searchReach + 1, defaultHeight 5, stopAtFirst 0, given to the pages object's `search`.
  It sets no C value. (B's searchForUnits, with budget 99: the budget never matters,
  `docs/rules/map-routines.md`.)
- **removeUnitFromSquare, a unit taken off** (L636D; "remove"): with s = side and the slot: read the
  slot's entry (UD + 4 × (slot + 180 × s), +0 and +1) as (ox, oy); `removeUnit(s, slot)`; then with
  a screen: `poke(8, x)`, `poke(9, y)`, `poke(251, s)`, `poke(235, slot)`, `map.changedSquare(ox,
  oy)`.
- **placeUnitOnSquare, a unit put on** (L63A1; "place", at (x, y)): with s = side: free = (the
  slot's entry is (255, 255) before); `placeUnit(s, slot, x, y)`; then with a screen: `poke(8, x)`,
  `poke(9, y)`, `poke(251, s)`, `poke(235, slot)`, and `map.changedSquare()` (no arguments) only if
  free and x ≤ maxX and y ≤ maxY.
- **redrawSquare, the square redrawn** (L4EE3; "redraw (x, y)"): with a screen, `poke(8, x)`,
  `poke(9, y)`, `call(3531)`.
- **showWindow, the window on (x, y)** (L50A3): with a screen, `poke(8, x)`, `poke(9, y)`,
  `call(3534)`, `work(530000)`; run showCursor; `work(330000)`. (In the original showWindow falls
  through into showCursor; the two pauses are fixed, "The pauses".)
- **showCursor, the cursor on (x, y)** (L50BE): with a screen, `poke(8, x)`, `poke(9, y)`,
  `call(3492)`.

Without a screen removeUnitFromSquare and placeUnitOnSquare still make their `removeUnit` and
`placeUnit`, and redrawSquare, showWindow and showCursor do nothing.

## Part 5: stacking, the country, and two checks

**checkStacking, stacking at (qx, qy)** (L5D1A) for mover, after a listing of (qx, qy) by
listUnitsInSquare (n, sqSide and UN + 0 on as it left them):

1. Run readType (for unit as it is: the caller's unit).
2. big = (utype < 2 or utype = 8); fliers = (utype > 2 and utype < 6); fleets = 0; over = 0.
3. Run readTerrain (tile and terrain of (qx, qy)).
4. If n is not 0:
   1. For workE = 0 to n − 1: slot = the byte UN + workE; unit = the byte SL + slot + 180 ×
      sqSide; run readType; if unit is not mover: big = big + (utype < 2 or utype = 8); fliers =
      fliers + (utype > 2 and utype < 6); fleets = fleets + (utype = 2).
   2. over = (big > 2 + (terrain = 9 or terrain = 18)) + (fliers > 2).
   3. unit = mover; run readType; slot = the byte U7 + unit.
5. water = (terrain = 7, or terrain > 8 and terrain < 12, or tile < 21).
6. over = over + (n > 9) × (1 − over).

So with n above 9, over ends 1 (a 2 becomes 1, a 0 becomes 1); otherwise over is 0, 1 or 2, the
number of limits broken (more than 2 big units, 3 in a port or fortified city; more than 2 fliers;
step 2 counts the caller's unit, and the list skips mover). The caller's unit is mover in Parts 10
and 12, and in Part 17, which sets mover to the cargo for the call; in Part 9 it is the found unit,
counted by step 2 and again in the list, while the mover is not counted (Part 9, step 7). With n =
0, steps 4.1 to 4.3 are skipped: unit and slot keep what the caller had. The step's rules
(`docs/rules/movement-steps.md`, steps 7, 8 and 9) are the same counts, but C tests over for
exactly 1 in Parts 10, 12 and 17 (a 2 passes there; Part 12 also refuses n above 9), and for 0 in
Part 9 (a 2 counts as full there); C never asks `stack-limits`.

**findCountry, the country of (qx, qy)** (L5EB8): the walk of `docs/rules/movement-steps.md`, step
11, with C's values: workA = $E23B + (the byte $E42F + qx) + 255 × (qx > 39); passedValue = 0; then
repeatedly: workC = the byte workA; workA = workA + 1; workD = INT(workC / 32); loopCounter =
workC − 32 × workD; passedValue = 1 + passedValue + workD + 15 × (loopCounter = 30); if
loopCounter = 31: country = 27 and return; if qy ≥ passedValue, go on reading, otherwise stop. Then
if loopCounter = 30, loopCounter = 27; country = loopCounter. So it leaves workA (an address, above
57,915), workC, workD (0–7), loopCounter and passedValue (the run's end row) set; Parts 9, 12
and 17 read some of them as last set.

**checkMountainNation, a mountain nation** (L63D5): workA = (nation is 0, 5, 6, 21 or 24).

**findEnemyFleetBeside, an enemy fleet on patrol next to the moving fleet** (L6189; Part 12, step
14):

1. searchReach = 1; run findEnemyBeside (the enemy within search distance 1 of slot's square;
   workD).
2. If workD = 0: return.
3. workD = 0; otherSide = 1 − side; workC = the page byte 2304. For n = 0 to workC − 1: slot =
   the page byte 2305 + n; unit = the byte SL + slot + 180 × otherSide; run readNation; run
   readType; if utype = 2 and patrol = 1: workD = 1.
4. unit = mover; slot = the byte U7 + unit; run readNation; run readType.

(The loop's variable is n, V9351, as in the original: it leaves n at workC.)

## Part 6: the order of moving (buildOrderList)

1. For slot = 0 to the byte TU + 332 + side: run readSlotSquare; if x < 255: unit = the byte SL +
   slot (no side term: the Highlord's list, whatever side is: "The side C plays for"); run readOps;
   poke U2 + unit with op. (For the Highlord every unit with a square loses its moved bit and bit 7.
   For Whitestone the unit changed is the Highlord's unit in each slot number whose Whitestone slot
   has a square, whatever the byte SL + slot holds, 255 included: Part 2's last paragraph.)
2. Poke UN+14 with 0; n = 0.
3. For loopCounter = 0 to 4 (the order's class: not cls, Part 8, step 6):
   1. For slot = 0 to the byte TU + 332 + side (worked out at each class): run readSlotSquare; if x
      is 255, next. unit = the byte SL + slot; if the byte U2 + unit > 63, next. Run readType. If
      (loopCounter = 0 and utype is 0, 1 or 8) or (loopCounter = 1 and utype is 3 or 4) or
      (loopCounter = 2 and utype is 5 or 6) or (loopCounter = 3 and utype is 7 or 9) or (loopCounter
      = 4 and utype is 2): run readOps; poke U2 + unit with 64 + op; poke NA + n with unit; n = n +
      1.
   2. Poke UN + 15 + loopCounter with n.
4. Poke NA + n with 255.

So the order list holds foot units, then pegasi and griffons, then dragons and citadels, then
leaders and wizards, then fleets, each class in slot order, and UN+15 + c is the list's length
after class c (UN+14 the start of class 0). Each listed unit's U2 gets 64 (its moved bit set).
A unit in no class (none in the game: every type 0–9 is in one) is not listed.

## Part 7: the classes (readWindowCorner, moveClassUnits, advanceToNextClass)

1. classNumber = 0.
2. **The window's corner** (readWindowCorner): x = 10 + the corner's first byte, y = 5 + its second,
   where the original reads main memory 792 and 793 ($0318, $0319, the map window's top-left
   square). The remake reads each through its pages object, which gives nothing below $0800,
   then `ctx.strayRead(792)` and `ctx.strayRead(793)` when given (each called once, in that order,
   with a screen or without), else 0: so x = 10 + strayRead(792) and y = 5 + strayRead(793), or x =
   10 and y = 5. The values are never used: Part 8 (readSlotSquare in step 3) sets x and y before
   any read, and with no unit to move Part 18 sets them (readSlotSquare) before reading them ("The
   fix and the stray reads").
3. **A class** (moveClassUnits): orderPlace = (the byte UN + 14 + classNumber) − 1; classLast = (the
   byte UN + 15 + classNumber) − 1. Then repeatedly: orderPlace = orderPlace + 1; unit = the byte NA
   + orderPlace; if unit is 255 or orderPlace > classLast, the class is done (unit stays as read:
   the next class's first unit, or 255); otherwise run Part 8 (the unit's whole move) and repeat.
4. (advanceToNextClass) classNumber = classNumber + 1; if classNumber < 5, go to step 3.
5. Run Part 18 (the attacks), then Part 19.

## Part 8: a unit's move begins (moveUnit, chooseClass)

With unit the unit to move:

1. With a screen: `mark(0x58C3)`.
2. mover = unit; country = 0; defenceStrength = 20; zocHere = 0; zocNext = 0; regionSet = 0;
   cantStop = 0; stuck = 0; slot = the byte U7 + unit; steps = 0; four = 0; lastDir = 20; retried =
   0; arrived = 0; kept = 0.
3. Run readUnit; run readTargetDistance (ax, ay = the slot's target; dist to it); tx = ax; ty = ay.
4. If utype is 2: run chooseRegion (Part 15); go to step 6.
5. If dist is 0: run makeWaypointTarget (the waypoint becomes the target); if dist is now 0, the
   move is over (return to Part 7: no window, no redraw, nothing else; U2 keeps the 64 that Part 6
   gave it).
6. **chooseClass** (L596B): cls = 2 × (utype = 2) + (utype > 2 and utype < 7) + 3 × (utype = 9). So
   cls is 0 for foot units, 1 for pegasi, griffons, dragons and citadels, 2 for fleets, 3 for
   wizards, and 0 for leaders (type 7).
7. If op is 0: the move is over (return; U2 keeps the 64 that Part 6 gave it).
8. backX = x; backY = y; fourX = x; fourY = y; retries = 0; poke U2 + unit with op (the moved bit
   cleared); run showWindow (the window on the unit).
9. If utype is 5, 7 or 9: run Part 9.
10. Go to Part 10, afterStep.

## Part 9: a dragon's, leader's or wizard's own target (chooseOwnTarget)

On entry tx, ty is the target (the slot's, or the waypoint when step 5 of Part 8 took it), dist the
distance to it as Part 8 left it, unit = mover. The steps go to places within this part.

1. workD = (tx = 48 and ty = 38) (Silvanesti's capital). If workD = 1 and utype is not 5:
   return (nothing changed but workD).
2. loopCounter = 0. If utype is 7 and (tx is not the byte U8 + unit, or ty is not the byte U9 +
   unit): return (a leader looks only when its target is its waypoint).
3. searchFromSide = 1; searchForSide = 0; x = tx; y = ty; qx = x; qy = y; run listUnitsInSquare (the
   target's units).
4. If n is 0: go to **restoreMover** (L7391).
5. If workD = 1 (a dragon bound for (48, 38)): go to **tryRandomNeighbours** (L72EC).
6. If dist is 1: poke the page byte 2433 with 1 (`pages.poke`); go to **weighSearchDistance**
   (L720F). (The original writes $0981, which nothing reads afterwards; weighSearchDistance reads
   passedValue, not the page byte, so passedValue is **as last set**: by the country walk
   findCountry (Parts 5, 12, 15, 17: its end row, 1 or more), by pickNeighbourTarget (Part 10, step
   8: a unit's x), by Part 9 (step 7: a search distance), or by findLoaders (Part 16: a fleet's
   nation), whichever ran last, in this unit's move or an earlier one; 0 before the first (Part 18
   sets it too, but after every move). So on this way passedValue can be anything from 0 up: 0 goes
   to writeOwnTarget with the target unchanged, 1 to weighNeighbours from the target, 2 or more to
   weighNeighbours from (x, y), which step 3 made the target too.)
7. Otherwise: searchReach = 11; run searchFromSquare (side 0's units within 11 of the target, seen
   by side 1: the Highlord's units whichever side C plays for). If the page byte 2304 is 0: go to
   **restoreMover**. slot = the page byte 2305 (the nearest); if slot is 255: go to
   **restoreMover**. unit = the byte SL + slot (the Highlord's list); run readSlotSquare (its
   square, in side's list); qx = x; qy = y; passedValue = the page byte 2433 (its search distance).
   If passedValue > 3: run listUnitsInSquare at (qx, qy) and checkStacking; if over is 0, go to
   **writeOwnTarget** (L7358). Go to **weighSearchDistance**.
   - Note: checkStacking starts from unit = the found unit, so that unit is counted by
     checkStacking's step 2 and again in the list, and the mover is not counted; if n is above 0 it
     ends with unit = mover and slot = the mover's slot, if n is 0 unit stays the found unit.
   - For Whitestone (side 1) the found slot is a Highlord slot, and readSlotSquare reads that slot
     number in Whitestone's list: (x, y) is the square of Whitestone's unit in that slot, or (255,
     255) when Whitestone's slot is free. At (255, 255) a search distance above 3 lists the square
     as empty (n = 0, over 0) and goes to writeOwnTarget with (255, 255); one of 2 or 3 goes to
     weighNeighbours, where every neighbour is off the map, so workE is 0 and
     tryRandomNeighbours's 12 tries all fall off the map: the last one tried is kept, (254, 255, or
     256) in each coordinate, 256 when the last direction is NE, E or SE (x) or SE, S or SW (y).
     ("Big numbers" in "The limits": the stores for those five directions are of 256, the low byte
     0; for N, W and NW they are 255 or 254.)
8. **weighSearchDistance**: if passedValue < 2: x = tx; y = ty; and if passedValue is 0, go to
   **writeOwnTarget**. Go on to weighNeighbours.
9. **weighNeighbours** (L723D): workE = 0. For dir = 1 to 8: workA = dir + 15; run findNeighbour
   (from (x, y)); if workB is 0 (on the map): tempB = (n > 0); workE = workE + (tempB = 1
   and sqSide = side). Here **n and sqSide are those of the last listing** (the target's, step 3, or
   the found unit's square, step 7), not the neighbour's: so workE ends as 0, or as the number
   of (x, y)'s neighbours on the map. Then tempB = (workE > 4); tempA = 10 × RND, stored (a
   draw, "The draws"); workB = (tempB = 1 and tempA > 3); tempA = (dist = 1). If tempA = 1 and workB
   = 1: run readSlotSquare (x, y = slot's square in side's list: the mover's square, since dist is 1
   only on step 6's way, where slot is still the mover's); go to **writeOwnTarget**. If workB = 1:
   go to **restoreMover**. Otherwise go on to tryRandomNeighbours.
10. **tryRandomNeighbours**: repeatedly: dir = INT(1 + 8 × RND) (a draw; in the FAC, RND times 8,
    plus 1, then INT); workA = dir + 15; run findNeighbour (from (x, y)); if workB is not 1: run
    listUnitsInSquare at (qx, qy), and if n is 0: x = qx; y = qy; go to **writeOwnTarget**. Then
    loopCounter = loopCounter + 1; if loopCounter < 12, repeat; otherwise x = qx; y = qy (the last
    neighbour tried, on the map or not); go to **writeOwnTarget**.
11. **writeOwnTarget**: tx = x; ty = y; slot = the byte U7 + mover; run writeTarget (the mover's
    slot's target); poke U8 + unit with tx and U9 + unit with ty, with **unit as last set**: the
    found Highlord unit whenever step 7 set it and checkStacking did not set it back (passedValue of
    3 or less, or n of 0 in step 7's listing), otherwise the mover. Values outside 0–255 ("Big
    numbers").
12. **restoreMover**: unit = mover; slot = the byte U7 + unit; run readSlotSquare.

So the unit's target becomes: an empty neighbour of the target (or of the nearest Highlord unit to
it) picked at random, or the last one tried after 12 tries; or, next to a target holding its own
side's units with more than 4 neighbours on the map, its own square (seven times in ten); or the
nearest Highlord unit's square, when that unit is more than 3 from the target and its square not
full; or it stays as it was. Every way through writeOwnTarget also writes U8 and U9 (the waypoint)
of unit as last set: the mover's (so a mover whose target stays as it was at writeOwnTarget gets
that target as its waypoint), or the found unit's. For the Highlord the found unit's square always
lists it (n above 0), so the found unit's U8 and U9 are written only when its search distance is 3
or less and the way reaches writeOwnTarget: 0, the target itself; 1, a neighbour of the target; 2 or
3, a neighbour of its own square. The ways to restoreMover without writeOwnTarget (n of 0 at step 4,
the search finding nothing, or weighNeighbours's workB of 1 with dist not 1) write no target and no
U8 or U9.

## Part 10: before each step

Each place is a step the move goes on from.

1. **afterStep** (L5A10): qx = x; qy = y; run checkZoneOfControl; zocHere = workA; ax = tx; ay = ty;
   run measureDistance. If op is 0: go to Part 13 (endOfMove). If utype is 2: go to Part 14
   (moveFleet).
2. **measureAgain** (L5A4E): run measureDistance. If dist > 0: go to step 4.
3. **goForWaypoint** (L5A5E): run makeWaypointTarget (the waypoint becomes the target). If dist is
   0: go to Part 13 (endOfMove). Otherwise go on.
4. **checkZone** (L5AE3): tempB = (zocHere = 1); tempA = (op < 4); tempC = 100 × RND, stored (a
   draw, always made); tempC = (tempB = 1 and (tempA = 1 or tempC > 30)). If tempC = 1 and stuck is
   0: go to step 5. Otherwise: if dist > 1, go to Part 11 (chooseDirection); else go to step 6.
5. **inEnemyZone** (L5CCB; in an enemy's zone of control): run measureDistance; tempB = (dist > 3);
   tempC = (utype is 5, 9 or 1); tempA = 10 × RND, stored (a draw, always made). If tempB = 1 and
   (tempC = 1 or tempA > 5): go to Part 11 (chooseDirection). Otherwise go to Part 13 (endOfMove).
6. **nextToTarget** (L5B35; next to the target): qx = tx; qy = ty; over = 0; run listUnitsInSquare.
   workA = 1 + (n > 0 and sqSide = side) + 2 × (n > 0 and sqSide is not side).
   - workA = 1 (empty): go to Part 11 (chooseDirection).
   - workA = 2 (own units): run checkStacking; if over is 1 and zocHere is 0, go to Part 11
     (tryKeptDirection); otherwise go on to step 7.
   - workA = 3 (the enemy): go on to step 7.
7. **targetOccupied** (L5BB2; another square next to the target): workD = 0; tempA = (op < 5);
   tempC = (utype is 5 or 7); tempB = 10 × RND, stored (a draw, always made); tempB = (tempA = 1 or
   (tempC = 1 and tempB > 13 − utype)). If tempB = 1 or utype is 9: go to Part 13 (endOfMove).
8. **pickNeighbourTarget** (L5C0F): passedValue = x; workE = y; x = tx; y = ty. Then repeatedly
   (**tryRandomTargetNeighbour** (L5C24)): dir = INT(1 + 8 × RND) (a draw, worked out as Part 9's
   tryRandomNeighbours); workD = workD + 1; workA = dir + 15; run findNeighbour (from the
   target).
   - If passedValue is not qx and workE is not qy (the neighbour differs from the unit's square
     in both column and row; whether it is on the map is not looked at): run readSlotSquare (x, y
     back to the unit's square); tx = qx; ty = qy; qx = x; qy = y; run writeTarget; poke U8 + unit
     with tx and U9 + unit with ty (values outside 0–255: "Big numbers"); go to Part 11
     (chooseDirection).
   - Otherwise, if workD > 8: run readSlotSquare; go to Part 13 (endOfMove). Otherwise repeat.

So a unit in an enemy's zone of control, with fewer than 4 OP or otherwise 70 times in 100 (100 ×
RND above 30), stops unless its target is more than 3 squares away, and then goes on if it is a
dragon, wizard or cavalry, or 1 time in 2 otherwise; this is skipped while it is on a square
where it may not stop (stuck 1). Next to its target (distance 1), it steps there if the target is
empty; if the target holds units (the enemy's, or its own side's unless that makes the square full
outside a zone of control), it stops when it has fewer than 5 OP, or is a wizard, or (a dragon 2
times in 10, a leader 4 in 10) gives up; otherwise it takes a random neighbour of the target as
its new target.

## Part 11: the direction and the other tries

1. **chooseDirection** (L6120): run readTargetDistance (ax, ay = the slot's target; dist); run
   findHeading (heading); dir = heading. For workB = 0 to 7: poke NA + 610 + workB with workB (the
   original's loop variable is workB, left at 8; the remake counts with its own variable and
   leaves workB as it was, which nothing sees: Part 12, step 2 sets workB before any read). Then
   poke NA + 610 with 12.
2. **tryDirection** (L6164): cost = 0; qx = x; qy = y; unusedClear = 0; tries = 0.
3. **stepInDirection** (L6BA6): Part 12 (the step), which ends by going to afterStep (a step made),
   Part 13, inNeutralCountry, costsTooMuch, stepBlocked or tryNextDirection.
4. **inNeutralCountry** (L7A17; a neutral country, Part 12 step 11): workE = country (the
   blocked square's); qx = tx; qy = ty; run findCountry (the target's country). If workE =
   country: go to Part 13 (endOfMove) (the target is in that neutral country: the move ends).
   Otherwise go to step 6.
5. **costsTooMuch** (L7A3C; the step costs more than the OP left): if zocHere + zocNext = 2 and op <
   5: go to Part 13 (endOfMove). Otherwise go on.
6. **stepBlocked** (L7A58; blocked): ax = tx; ay = ty; run readTargetDistance. If dist is 1 and
   stuck is 0: go to step 8. Run checkZoneOfControl at (qx, qy) **as last set** (the blocked
   neighbour, or the unit's own square after an off-map step, or the target after inNeutralCountry).
   If retried is 0 and lastDir < 9 and workA is 0 and retries < 2: retried = 1; dir = lastDir;
   retries = retries + 1; go to step 3 (the last direction stepped is tried again, outside a zone of
   control, at most twice in the unit's move).
7. **tryNextDirection** (L7ADC; the next preference): workD = 0; workA = 12; tries = tries + 1;
   if tries > 4: go to step 8. Then repeatedly: workB = the byte NA + 610 + workD; if workB <
   workA: workA = workB and workC = workD; workD = workD + 1; repeat while workD <
   7. If workA is 12: go to step 8. Poke NA + 610 + workC with 12; dir = the byte NA + 546 + 8 ×
   (heading − 1) + workC; go to step 2.
8. **tryKeptDirection** (L7B79): if kept > 0 and tries < 6: dir = kept; tries = 10; go to step 3.
   Otherwise, if arrived is 0, go to Part 10 (goForWaypoint); else go to Part 13 (endOfMove).

So for each square the unit tries the heading, then the preferences of index 1 to 6 in order (the
lowest index not yet tried: step 2 resets tries before each, so the limit of 4 is never reached
there, and only the kept direction's tries of 10 make it): up to six alternatives, never the
opposite of the heading (index 7), and never the reverse of the last step (Part 12, step 5). Before
them, outside a zone of control, the last direction stepped may be tried again (step 6). A direction
that would put the unit on a second square in a row where it may not stop is kept (Part 12, step 8)
and tried once more after the others; only the first such direction is kept, and it stays kept for
the rest of the unit's move (only Part 8 clears kept), so it is tried last at every later square
too. Tried as the kept direction, step 8 of Part 12 no longer stops it (kept is not 0), so the unit
can step onto that second square; if its move ends on a square where it may not stop, Part 13 takes
it back. When all fail, a unit that has not yet taken its waypoint takes it (goForWaypoint) and goes
on towards it; otherwise the move ends. Next to the target (distance 1, not stuck), a blocked step
goes straight to the kept direction or that end (step 6).

## Part 12: one step (stepInDirection to L70B4)

In direction dir, from (x, y). Steps 1 to 15 test; step 16 moves.

1. qx = x; qy = y; run readTerrain; fromTerrain = terrain.
2. workA = dir + 15; run findNeighbour (qx, qy = the neighbour; workB off the map).
3. zocNext = zocHere.
4. If workB is 1: qx = x; qy = y; go to stepBlocked.
5. If |dir − lastDir| is 4 (the reverse of the last step): go to stepBlocked.
6. workD = 0; run listUnitsInSquare at (qx, qy); cantStop = 0. If n is not 0 and sqSide is not
   side: go to stepBlocked.
7. Run checkStacking. If over is 1 or n > 9: cantStop = 1.
8. If stuck + cantStop = 2 and kept is 0: kept = dir; go to tryNextDirection.
9. If utype is 2 and (terrain is 12 or water is 0): go to stepBlocked.
10. workE = (terrain > 9 and terrain < 13 and utype is not 2). If cls is 0 and (workE = 1,
    or terrain is 7 and fleets is 0, or terrain > 18): go to stepBlocked.
11. Run findCountry. If country is not 27:
    - country 25 (the Clerist Tower): if the byte U6 + 200 is not below 2, go to stepBlocked;
    - any other: nation = country; run readNationStatus; run readNation (nation back to the unit's);
      if status is 2 and (utype is not 2 or terrain is not 10): go to inNeutralCountry.
12. (checkNextZone) Run checkZoneOfControl at (qx, qy); zocNext = workA. If (utype is 9 or cls is 1)
    and workE = 1: cantStop = 1. Run checkMountainNation. If terrain is 3 and cls is 0 and workA
    is 0: go to stepBlocked.
13. The tunnels, with f = fromTerrain and t = terrain: go to stepBlocked if (f = 15 and t is neither
    5 nor 6) or (f = 5 and t is neither 15 nor 6), or if (t = 15 and f is neither 5 nor 6) or (t = 5
    and f is neither 15 nor 6).
14. If utype is 2: run findEnemyFleetBeside; if workD is 1: run readNation; patrol = 2; run
    writeNation; go to Part 13 (endOfMove). (An enemy fleet on patrol next to the fleet ends its
    move, and the fleet's patrol field becomes 2.)
15. **The cost** (workOutCost): cost = 1 + (cls = 0 and terrain = 2 and nation is not 2, 4, 16 or
    18) + 3 × (zocHere + zocNext = 2). If utype is 3 or 4 and carrying is 1: cost = cost + 1. If
    cost > op: cost = op, and if moved is 1, go to costsTooMuch. (nation is the unit's: step 11's
    readNation or as last set by Part 8.)
16. **The move** (makeStep):
    1. moved = 1; op = op − cost × (utype is not 9) (a wizard's steps cost nothing); poke U2 +
       unit with 64 + op.
    2. Read the slot's entry (UD + 4 × (slot + 180 × side), +0 and +1) as (ox, oy); `to` =
       `moveOneSquare(side, slot, dir − 1)` (the state changes here, with or without a screen).
    3. With a screen: `poke(8, x)`, `poke(9, y)`, `poke(235, slot)`, `poke(804, 1)`, `poke(800,
       side)`, `poke(799, dir − 1)`, `map.movedUnit(ox, oy)`, `work(380000)`.
    4. startX = x; startY = y; run readRace; clearedBits = 0; poke U4 + unit with race (U4's top
       three bits cleared).
    5. stuck = cantStop; lastDir = dir; qx = x; qy = y; then (x, y) = `to` (unchanged if `to` is
       `undefined`); retried = 0. If stuck is 0: backX = x; backY = y.
    6. steps = steps + 1; four = four + 1. If four > 3: run measureProgress; four = 0; fourX = x;
       fourY = y; and if dist < 2 or steps > 63, go to Part 13 (endOfMove).
    7. Go to Part 10 (afterStep).

So the step's rules are D's (`docs/rules/movement-steps.md`: the map's edge, an enemy in the square,
stacking, a fleet's water, the sea and rivers for ground units, the Clerist Tower and neutral
countries, mountains, the tunnels, the zones of control's cost, a loaded pegasus or griffon), with
C's own order and these differences: C refuses the reverse of the last step; it refuses terrain 12
for fleets; it has no citadel test (a citadel may enter a tunnel, a tunnel entrance or a dwarven
fort, by the tunnel rules); it does not refuse a step that costs exactly the OP left onto a
square where the unit may not stop (D's step 19 does: in C the unit steps there, its op becomes
0, and Part 13 takes it back to its last square where it could stop); and a first step is not
always possible (step 15 refuses a step dearer than the OP left once moved is 1, which Part 6's
listing has set for every unit). The mountains (step 12) are D's rule
(`movement-steps.md`, step 14: cls 0, foot units and leaders, of nations other than the
mountain nations), and a wizard's steps cost it nothing in D's phase too. Every four steps a unit
that has made less than 2 squares' progress stops; so does one that has made 64 steps.

## Part 13: the end of a unit's move (endOfMove, endWithRedraw, goBackToStop)

1. **endOfMove** (L5A77): if stuck is not 1: **endWithRedraw** (L5A84): redraw (x, y)
   (redrawSquare); the move is over.
2. **goBackToStop** (L5A8A; on a square where it may not stop): ax = backX; ay = backY; run
   measureDistance; op = op + dist; if op > 60, op = 60; poke U2 + unit with op + 64 × moved; run
   removeUnitFromSquare (remove slot); x = backX; y = backY; run placeUnitOnSquare (place slot at
   (x, y)); the move is over.

The unit goes back to the last square where it could stop, and gets back one OP for each square
of the distance (whatever the steps cost). unit and slot are as last set: the mover's, except
after a failed unload with the `cargo-slot` fix off (Part 17).

## Part 14: a fleet's move (moveFleet, loadOrUnload)

From Part 10, step 1, with qx, qy = x, y (the fleet's square) and dist the distance to tx, ty.

1. **moveFleet** (L5FAF): run readTerrain; tileHere = tile. If terrain is 12 or patrol is 2: go to
   Part 13 (endOfMove).
2. If not (carrying is 1 and zocHere is 1 and |x − landX| < 5 and |y − landY| < 5 and terrain is 7,
   9 or 10): if dist > 0, go to Part 11 (chooseDirection). Otherwise go on.
3. **loadOrUnload** (L6052): run chooseNextSquare (Part 15); ax = landX; ay = landY; run
   measureDistance (dist to the landing); ax = tx; ay = ty.
4. If not (terrain is 11 and tileHere is neither 52 nor 54). (terrain is still the fleet's square's:
   step 1's readTerrain, or chooseNextSquare's own readTerrain at testNearTarget, which reads the
   same square, (x, y); chooseNextSquare runs no other readTerrain, and its country walk
   findCountry, though it moves qx, qy, sets no terrain.)
   1. If carrying is 1 and (dist < 5 or zocHere is 1): job = 2; run Part 16; go where it says.
   2. If carrying is 0 and dist < 5 and x < 62: go to Part 13 (endOfMove).
   3. If carrying is 0: job = 1; run Part 16; go where it says.
5. If dist is 0: go to Part 13 (endOfMove). Otherwise go to Part 11 (chooseDirection).

(terrain and tile are the fleet's square's: Part 15's readTerrain reads the same square. dist at
step 5 is the distance to the landing.) So loading and unloading are looked at only when the fleet
is at its target (its region's square, or the landing), or, loaded, in an enemy's zone of control on
a river, port or coast square within 4 of the landing; and never on open sea (terrain 11, but tiles
52 and 54). There a loaded fleet unloads when it is within 4 of the landing or in a zone of control;
an empty fleet waits within 4 of the landing (west of column 62) and otherwise tries to load.

## Part 15: a fleet's sea region

**findRegionSquare, a region's square** (L7725; workA the region; it sets tx, ty): 0: (49, 46); 1:
(65, 35); 2: (63, 10 + 3 × (x > 10)); 3: (51, 1); 4: (37, 1); 5: (24, 4); 6: (17, 4); 7: (20, 29);
any other number: (27, 29). The other numbers are 8, and 9 to 14 when a fleet's U1 holds one (U1's
field holds 0 to 14; chooseNextSquare's step 5 only moves it by one towards goal, 0 to 8); never a
number below 0 (that step lowers item only when goal, 0 or more, is below it).

**measureLandingDistance** (L57B4): workB = |landX − tx|; workA = |landY − alwaysZero| (alwaysZero
is always 0, so this is landY); dist = workB, and if workB < workA, dist = workA.

**chooseRegion, the region to head for** (L73A7):

1. qx = landX; qy = landY; run findCountry (the landing's country).
2. If |landX − 25| < 3 and |landY − 35| < 3: goal = 8. Otherwise, if (|landX − 15| < 3 and |landY −
   21| < 3) or country is 27: goal = 6. Otherwise goal = 7 × (country = 1) + 2 × (country is 2, 8
   or 11) + 3 × (country = 13) + 5 × (country = 15) + 6 × (country is 3, 4 or 14) (0 for any other
   country).
3. Go on into chooseNextSquare.

**chooseNextSquare, the fleet's next square** (L74CD; item is the fleet's current region, from U1):

1. ax = landX; ay = landY; run measureDistance; workD = dist.
2. If item is 6 and workD ≥ 5 and (x, y) is not (5, 16), two tests, both inside that one: if
   |x − 17| < 3 and |y − 4| < 3 and landX < 18, tx = 5 and ty = 16; then, whatever the first gave,
   if x < 14, tx = 5 and ty = 16. Outside the first condition neither test is made.
3. **testGoalRegion** (L757D): if goal = item and not (carrying is 0 and tx = 15 and ty = 22 and
   landX is not 15 and landY is not 22):
   1. ax = landX; ay = landY; run measureDistance; workD = dist; workA = item; run
      findRegionSquare; run measureLandingDistance; regionDist = dist; ax = tx; ay = ty; run
      measureDistance.
   2. If workD < regionDist + 2: tx = landX; ty = landY.
   3. Go to step 6.
4. **testNearTarget** (L7630): if carrying is not 1: ax = tx; ay = ty; run measureDistance; qx = x;
   qy = y; run readTerrain; if dist < 4 and regionSet is 0, go to step 6.
5. **headForRegion** (L7678): workA = item; run findRegionSquare; ax = tx; ay = ty; run
   measureDistance; regionSet = 1. If dist ≤ 1 (at the region's square): workA = item − (goal <
   item) + (goal > item); run findRegionSquare; item = workA.
6. **writeFleetTarget** (L76D6): loopCounter = item; run readTroops; item = loopCounter; poke U1 +
   unit with item + 128 × workA + 15 × quality (workA is readTroops's troops bit 8; values above
   255: "Big numbers"); run writeTarget; run readTargetDistance; ax = tx; ay = ty; qx = x; qy = y.

So fleets go from region square to region square, the region number moving by one towards the goal
each time a fleet reaches its region's square, and in the goal region they head for the landing when
they are less than 2 farther from it than the region's square is (as measureLandingDistance measures
it, with landY for the row difference), and otherwise for the region's square; but step 3 passes
over an empty fleet whose target is (15, 22) when the landing's column and row are both other than
15 and 22, which goes on at step 4 as outside the goal region. Outside the goal region, an empty
fleet within 3 of its target keeps that target until regionSet is 1 (step 4); otherwise step 5 heads
for its region's square, or the next region's once it is within 1 of it. The western detour (step 2,
a fleet in region 6 around (17, 4) at least 5 from the landing) sets the target to (5, 16), but
steps 3 and 5 put a region's square in its place: only an empty fleet that step 4 sends on to step 6
keeps it.

## Part 16: loading (startLoading, listCargo, findLoaders, takeAboard, finishLoading)

Run from Part 14 with job 1 (load) or 2 (unload); it ends by naming where the move goes on.

1. **startLoading** (L64E0): for workB = 0 to 9: poke TU + 252 + workB with 255 (workB is left 10;
   every way on sets it again before reading it). flierCarrier = (utype is 3 or 4) (always 0: only
   fleets come here); fleetMoved = moved; fleet = mover.
2. **listCargo, the cargo listed** (L6412): cargoBig = 0; cargoN = 0; unusedZero = 0. If carrying is
   0: step 2 ends here (nothing else is set: unit, carrying and the rest stay the fleet's).
   Otherwise: for unit = 0 to 254: run readNation; if carrying (now the unit's) is 0 or the byte U8
   + unit is not mover, next; run readType; if utype is not below 2 and not above 6, next; poke TU +
   252 + cargoN with unit; cargoBig = cargoBig + (utype < 2 or utype = 8); cargoN = cargoN + 1.
   After the loop: unit = mover; run readNation; run readType (the fleet's fields again). (Units
   aboard of types 2 to 6 are not listed. There is no limit of 10: "The limits".)
3. If job is 2: go to Part 17.
4. searchFromSide = 1; searchForSide = 0; searchReach = 4; run searchFromSquare (side 0's units
   within 4 of (x, y)). workB = the page byte 2304; far = 0; if workB > 0, far = the page byte 2432
   + workB (the farthest one's search distance). searchReach = 1; run searchFromSquare (within 1);
   workD = (the page byte 2304 > 0).
5. If workD is not 0:
   1. (If flierCarrier is not 0, a list of the fleet's square's units would be made here (port lines
      1219–1236); never reached.)
   2. **findLoaders** (L664A): passedValue = nation; workE = utype; n = the page byte 2304;
      loopCounter = 0. For workD = 0 to n − 1: slot = the page byte 2305 + workD; unit = the
      byte SL + slot + 180 × side (for Whitestone, a Highlord unit's slot read in Whitestone's list:
      "The side C plays for"); run readType; the unit is taken if utype is below 2 or is 8 (a
      pegasus or griffon loader would also test nation against passedValue: never reached); if
      taken, poke the page byte $0901 + loopCounter with unit (`pages.poke`) and loopCounter =
      loopCounter + 1.
   3. If loopCounter is 0: go to step 6.
   4. If loopCounter < 3 and (x > 63 or (x, y) is (39, 24)): far = 2; go to step 6.
   5. **takeAboard** (L6751): workD = 1; redraw (x, y) (redrawSquare: the fleet's square); unit
      = the page byte 2305 (the first unit taken); slot = the byte U7 + unit; run readUnit (its
      fields, x, y its square); run showWindow (the window on it); run readOrders; run
      readSlotSquare; poke U9 + unit with (the byte UD + 4 × entry + 2) − 64 − 17 × side (its icon,
      kept; values below 0: "Big numbers"); run removeUnitFromSquare (remove slot, from (x, y));
      with a screen `call(3531)`; poke U7 + unit with 255; poke SL + slot + 180 × side with 255;
      poke TU + 252 + cargoN with unit; poke U3 + unit with nation + 128 + 32 × patrol (its own
      nation and patrol, carrying set); poke U8 + unit with mover; run readType. Then unit = mover;
      slot = the byte U7 + unit; run readUnit (the fleet's fields and square); poke U3 + unit with
      nation + 128 + 32 × patrol (the fleet carrying); far = 0.
6. **finishLoading** (L6899): unit = fleet; run readOrders; slot = uslot; run readUnit. If far > 1:
   go to Part 13, **endWithRedraw** (L5A84) (the fleet waits, redrawn). Otherwise tx = landX; ty =
   landY; run chooseRegion (Part 15); go to Part 10, **measureAgain** (L5A4E).

So an empty fleet takes aboard the first foot unit (by the search's order: nearest first, the higher
slot first at equal distances) of the Highlord's units within search distance 1 (the fleet itself is
among them, at distance 0, and is never taken); with fewer than 3 such units east of column 63 or at
(39, 24) it waits instead. It also waits whenever a Highlord unit is at search distance 2 to 4 and
none was taken. The unit taken keeps its OP. finishLoading's readUnit reads the fleet's U2, whose
moved bit Part 8 cleared and only a step sets again, so after a load attempt before the fleet's
first step moved is 0 (Part 12, step 15).

## Part 17: unloading, and the `cargo-slot` fix

**checkLandingSquare, a square a unit may not be put down on** (L62E7; qx, qy): run readTerrain;
workB = (terrain is 3, 5, 7, 10, 11, 12 or 15, or above 18); run checkMountainNation; if terrain is
3 and workA is 1: workB = 0.

**findFreeSlot, a free slot** (L624A): for slot = 0 to 179 − 20 × side: run readSlotSquare; if x is
255: workA = slot and slot = 199. Then slot = workA. With no free slot, slot is workA **as last
set** ("The limits"). (readSlotSquare sets x, y, entry at each pass: they are left as the free
slot's (255, 255), or as the last slot's.)

**unloadCargo, the unloading** (L68CE):

1. **The fix asked**: `fixed(ctx, 'cargo-slot')`, once each time this part starts. With the fix on,
   take a copy of every C value ("C's values", every named and scratch value) now. (C takes
   the copy whichever way the fix is asked, for step 5's slot of 256 or more: "The limits".)
2. cargoCopy = cargoN; searchReach = 1; fx = x; fy = y; redraw (x, y) (redrawSquare). unit = the
   byte TU + 251 + searchReach (TU + 252: the first cargo listed; 255 if none); run readOrders; slot
   = uslot (255: aboard); run readUnit (the cargo's fields; x, y its slot's square, slot 255's). nb
   = 0; x = fx; y = fy; qx = fx; qy = fy. Go to step 4 (the fleet's own square is tried first).
3. **tryNextLandingSquare** (L694D; the next square): if flierCarrier is 1, fail (never). Redraw (x,
   y) (redrawSquare: the fleet's square). nb = nb + 1; if nb > 8, fail. workA = nb + 15; x = fx; y =
   fy; run findNeighbour; if workB is 1 (off the map), repeat this step.
4. **tryLandingSquare** (L69B4; the square qx, qy tried):
   1. Run checkLandingSquare. If workB is 1 and terrain is neither 5 nor 15: go to step 3.
   2. Run listUnitsInSquare. If (n > 0 and sqSide is not side) or n is 10: go to step 3.
   3. mover = unit (the cargo); run checkStacking; mover = fleet. If over is 1: go to step 3.
   4. Run findCountry. If country is not 27: workA = nation; nation = country; run readNationStatus;
      nation = workA; if status is 2: go to step 3.
   5. Go to step 5.
5. **putCargoDown** (L6A56; the unit put down): x = qx; y = qy; run findFreeSlot. **If slot is 256
   or more** (no free slot, and workA the country walk's address: "The limits"; the remake's way,
   "Where the remake differs from the original", 3): go to step 6. Otherwise: run readOrders (the
   cargo's orders: ay,
   its U9, the icon kept); poke UD + 4 × entry + 2 with ay + 64 + 17 × side (entry as findFreeSlot's
   last pass left it: the free slot's; values above 255: "Big numbers"); poke U9 + unit with 63; run
   placeUnitOnSquare with (qx, qy) (place slot at (qx, qy): the original's POKEs 8 and 9 take qx and
   qy here, and so does the remake; x, y are not the square, findFreeSlot has just set them to a
   slot's); with a screen `call(3531)`; poke SL + slot + 180 × side with unit; poke U7 + unit with
   slot; poke U3 + unit with nation + 32 × patrol (carrying cleared); poke U8 + unit with 0; workB =
   op + 64 × moved; if fleetMoved is 1 and utype < 9, workB = 64; poke U2 + unit with workB; poke TU
   + 251 + workD with 255, **workD as last set** (by step 4.4's findCountry: the high part,
   0–7, of the last byte of the country walk; so the byte cleared is any of TU + 251 to TU + 258,
   not necessarily the cargo's TU + 252). Then unit = mover; slot = the byte U7 + unit; run readUnit
   (the fleet); poke U3 + unit with nation + 32 × patrol (the fleet's carrying bit cleared, though
   other units may still be aboard); carrying = 0; go to Part 13 (endOfMove).
6. **Fail** (tryNextLandingSquare's two exits): with the `cargo-slot` fix **on**, put every C value
   back to the copy step 1 took (unit, slot, x, y, stuck and all the rest are the fleet's again;
   nothing in the state block, the pages object or on the screen is undone: UN + 0 on, the redraws);
   with it **off**, keep them as they are. Then go to Part 13 (endOfMove). (From step 5's test, a
   slot of 256 or more, C puts the copy back whichever way the fix is asked: "The limits".)

With the fix off, at a failure unit is the cargo, slot is 255, and x, y are the fleet's square (fx,
fy): if stuck is 1 (the fleet is where it may not stop), goBackToStop pokes the cargo's U2 with the
cargo's op plus the distance from (x, y) to (backX, backY) (at most 60) and the cargo's moved bit,
and moves slot 255 of side (for the Highlord, entry 255: Whitestone's slot 75) to (backX, backY)
(`fixes.ts`: "A fleet that can't unload moves one of Whitestone's units"); if stuck is 0,
endWithRedraw only redraws. With the fix on, the fleet itself goes back (or is redrawn), as the code
meant. A case in play (turn 21 of a game with a computer Highlord): a Highlord fleet that may not
stop on its square fails to unload, with its back square (3, 20). With the fix off, Whitestone's
slot 75, holding Whitestone's dragon 203 at (13, 18), is moved to (3, 20) and the fleet stays; with
the fix on, the dragon stays at (13, 18) and the fleet goes back to (3, 20).
(`src/rules/computer/moves-cargo.test.ts` plays the fixed bug both ways.)

So one unit is put down per unloading: the first listed, on the fleet's own square or the first
neighbour (N, NE, E, … NW) that is land it may stand on (tunnels and dwarven forts allowed;
mountains for mountain nations), holds no enemy and fewer than 10 units, would not break exactly one
stacking limit, and is not in a neutral country. It arrives with no OP and its moved bit set (when
the fleet's moved bit was 1, as it always is but after a load attempt with no step since) or with
its own OP and moved bit (a wizard, type 9, always with its own).

## Part 18: the attacks (chooseAttacks, judgeStack, workOutAttackStrength, considerAttacker)

**workOutAttackStrength, a unit's strength** (L5130; unit; passedValue the multiplier, set by the
caller):

1. Run readTroops (str = troops); run readFatigue.
2. tempA = (utype = 9); tempA = (tempA = 1 or utype = 5). If tempA = 1 or utype is 7: str = str ×
   (100 − 95 × (utype = 7)) (a whole number: × 100 for a wizard or dragon, × 5 for a leader).
3. tempA = 5 × quality; tempA = 100 + (tempA − fatigue) (a whole number, 75 to 140: the
   original's statement is str = str × ((100 + (quality × 5 − fatigue)) / 100), whose sum is stored
   in a temporary before the division).
4. str = str × (tempA / 100), with the FAC: the FAC holds tempA / 100 (tempA the dividend, 100 the
   divisor), unrounded; str is multiplied by it; the product is stored into str (rounded).
5. str = str × (1 + passedValue), with the FAC: the FAC is loaded with passedValue; 1 is added to
   it; str is multiplied by that sum; the product is stored into str.
6. str = INT(str / 10), with the FAC: the FAC holds str / 10 (str the dividend, 10 the divisor),
   unrounded; INT of it is stored into str.

(Not B's workOutStrength. The FAC: "Comparisons and the FAC".)

**chooseAttacks** (L7BC1):

1. For slot = 0 to the byte TU + 332: unit = the byte SL + slot; if unit < 255: poke U8 + unit with
   0 and U9 + unit with 63. (Every Highlord unit's orders cleared.)
2. For slot = 0 to the byte TU + 333: unit = the byte SL + 180 + slot; if unit < 255: poke U8 + unit
   with 0. (Every Whitestone unit's U8 cleared: the mark "dealt with" is 1.)
3. For loopCounter = 0 to 1 (the pass): for stackIndex = 0 to the byte TU + 333: run judgeStack.

**judgeStack, one Whitestone stack** (L7C96):

1. slot = stackIndex; unit = the byte SL + 180 + slot; side = 1. If unit is 255 or the byte U8 +
   unit is 1: return. Run readSlotSquare (its square in Whitestone's list); if x is 255: return.
2. qx = x; qy = y; run checkZoneOfControl; zocHere = workA; run listUnitsInSquare; lastDir = n. For
   workE = 0 to n − 1: slot = the byte UN + workE; unit = the byte SL + slot + 180 × sqSide;
   poke TU + 222 + workE with unit. (slot is left as the last unit's; TU+222 on holds the
   stack's units.)
3. If zocHere is 0: go to step 9.
4. Run readTerrain; stackX = x; stackY = y; passedValue = (terrain is 9, or terrain > 13 and terrain
   < 19 and terrain is not 17) (fortified: port city, tower, dwarven fort, fortress, fortified
   city); fromTerrain = passedValue. If loopCounter = passedValue: return (pass 0 takes the
   fortified stacks, pass 1 the others; the stack is not marked).
5. **The defenders**: defenceStrength = 1; attackStrength = 1. For workE = 0 to lastDir − 1:
   unit = the byte TU + 222 + workE; run workOutAttackStrength (with passedValue the fortified
   flag: doubled when fortified); defenceStrength = defenceStrength + str.
6. **The attackers**: run findEnemyBeside (the Highlord's units within search distance 1 of slot's
   square: the stack's); then the same search again (the original's CALL 3516 with the parameters
   left; the remake runs findEnemyNear again: the same result). attackersFound = the page byte
   2304. If attackersFound is 0: go to step 9. If attackersFound > 25: attackersFound = 25. cantStop
   = 0; stuck = 0; passedValue = 0; attackersTaken = 0; side = 0. For workE = 0 to
   attackersFound − 1: run considerAttacker. Then attackersFound = attackersTaken.
7. **The decision**: workA = 20 − 7 × level; if fromTerrain is 1, workA = 5 − level.
   1. If loopCounter is 1 and cantStop is 0 and stuck > 0: go to step 9 (open ground, dragons with
      no foot units: no attack).
   2. If loopCounter is 1 and attackStrength > 50 and |stackX − 26| < 3 and |stackY − 20| < 3:
      attack (step 8).
   3. Otherwise attack unless attackStrength < defenceStrength × (workA / 10); no attack: step 9.
      The right side, with the FAC: the FAC holds workA / 10 (workA the dividend, 10 the divisor),
      unrounded; defenceStrength is multiplied by it, unrounded. The remake stores that product
      (rounding it) and compares attackStrength with the stored value; the original compares with
      the FAC unrounded ("Comparisons and the FAC").
8. **The attack**: for attackIndex = 0 to attackersFound − 1: unit = the byte TU + 6 + attackIndex;
   poke U8 + unit with stackX and U9 + unit with stackY. (With attackersFound 0 the loop still runs
   once, for the byte TU + 6 as an earlier stack, or B, left it: "The limits", no attacker.)
9. **markStackDealtWith** (L8134): for attackIndex = 0 to lastDir − 1: unit = the byte TU + 222 +
   attackIndex; poke U8 + unit with 1.

**considerAttacker, one Highlord unit near the stack** (L7E6A; workE its place in the search):

1. slot = the page byte 2305 + workE; if slot is 255: return. unit = the byte SL + slot; run
   readSlotSquare (side 0); if unit is 255 or x is 255: return.
2. Run readType; if utype is 2: return.
3. Run readOrders (ax, ay = its U8, U9); workA = 10 × RND, stored (a draw: "The draws"); qx = ax; qy
   = ay.
4. If qx is not 0 (it was given an earlier stack's square in this pass or the last): run
   readTerrain; workB = (terrain is 9, 14, 15, 16 or 19); if workB is 0 or workA > 5: return.
5. **countAttacker** (L7F36): run workOutAttackStrength (passedValue is 0); if str < 6 and (utype <
   2 or utype = 8): return.
6. tempB = (utype < 2); cantStop = cantStop + str × (tempB = 1 or utype = 8); stuck = stuck + str ×
   (utype = 5); poke TU + 6 + attackersTaken with unit; attackersTaken = attackersTaken + 1.
7. qx = x; qy = y; run readTerrain; tempB = 10 − 3 × (terrain = 7); tempB = tempB − 2 × (terrain =
   8) (a whole number, 10, 7 or 8: the original's statement is str = str × ((10 − 3 × (terrain = 7)
   − 2 × (terrain = 8)) / 10), whose difference is stored in a temporary before the division). Then
   str = str × (tempB / 10), with the FAC: the FAC holds tempB / 10 (tempB the dividend, 10 the
   divisor), unrounded; str is multiplied by it, unrounded; the product is stored into str. Then
   attackStrength = attackStrength + str, with the FAC: the FAC is loaded with str; attackStrength
   is added to it; the sum is stored into attackStrength.

So the threshold is the defenders' strength × 2, 1.3 or 0.6 for level 0, 1 or 2 on open ground,
and × 0.5, 0.4 or 0.3 of the doubled strength on a fortified square. A unit already sent against
an earlier stack (U8 not 0) joins only if that stack's square is of terrain 9, 14, 15, 16 or 19
(19 is marsh: the original's test; a fortified city, 18, is not in it), and then half the time.

## Part 19: the end (finishMoves)

1. With a screen: `mark(0x81EC)`; `home()`; `call(3528)`; `poke(9, 10)`.
2. Return 10 (J).

## The pauses, the marks and without a screen

C's pauses are fixed ones (measured on the original, averages), each a `work`
with no label:

- **530,000 cycles** after the window is centred (showWindow's `call(3534)`), and **330,000** after
  the cursor is put there (showWindow's showCursor): at the start (Part 1), at each unit's move that
  gets past Part 8's step 7, and for each unit loaded (Part 16, takeAboard).
- **380,000 cycles** after each step (Part 12, step 16.3).

So with a screen a unit's move makes, in order: `mark(0x58C3)`; past Part 8's step 7, showWindow's
`poke(8, x)`, `poke(9, y)`, `call(3534)`, `work(530000)`, `poke(8, x)`, `poke(9, y)`, `call(3492)`,
`work(330000)`; then for each step its six pokes, `map.movedUnit(ox, oy)` and `work(380000)`; and at
its end redrawSquare's redraw, or goBackToStop's removeUnitFromSquare and placeUnitOnSquare (a
fleet's loading and unloading add theirs where Parts 16 and 17 say: redraws, `call(3531)`, and
showWindow with its two pauses for each unit loaded). Part 1 makes showWindow's calls and pauses
once and then showCursor's three calls again, with no pause, before its text. The map display calls
are only these: `map.movedUnit(ox, oy)` after each step's pokes and before its pause (Part 12, step
16.3); `map.changedSquare(ox, oy)` after removeUnitFromSquare's four pokes (Parts 13 and 16); and
`map.changedSquare()` after placeUnitOnSquare's four pokes when the slot was free and its square is
on the map (Parts 13 and 17). No pause has a label, and nothing else waits.

The original's time is its own work's ("Where the remake differs from the original", 2). C waits
for no key:
there is no poll and no `KeyWait`. **Marks**: `mark(0x58C3)` at the start of each unit's move
(Part 8, step 1, before anything else, for every unit Part 7 takes, those that do not move too),
and `mark(0x81EC)` at the end (Part 19), each with a screen only; the emulator tests compare the
screen there. Without a screen C makes no screen action at all (no text, no `work`, no mark, no
`home`, no poke of 9) and changes the state block exactly as with one: the map routines
(`removeUnit`, `placeUnit`, `moveOneSquare`) are called either way.

## Calls to the foundations

| Call | Where | The original |
|---|---|---|
| `unitsInSquare` + `pages.square` | listUnitsInSquare (Parts 9, 10, 12, 17, 18) | POKE 8, 9; CALL 3477; PEEK 2048 and 2176 on |
| `tileCode` | readTerrain (Parts 5, 12, 14, 15, 17, 18) | POKE 8, 9; CALL 3483; PEEK 841 |
| `zoneOfControl` + `pages.zoc` | checkZoneOfControl (Parts 10, 11, 12, 18) | POKE 800, 8, 9; CALL 3489; POKE 837, 255; PEEK 2058 |
| `searchUnits` + `pages.search` | findEnemyNear (Parts 5, 18), searchFromSquare (Parts 9, 16) | POKE 813, 815, 816, 817, 819, 823, 843, 842 (findEnemyNear only), 838 (99), 839 (5), 846; CALL 3516; PEEK 2304 on |
| `removeUnit` | removeUnitFromSquare (Parts 13, 16) | POKE 8, 9, 251, 235; CALL 3474 |
| `placeUnit` | placeUnitOnSquare (Parts 13, 17) | POKE 8, 9, 251, 235; CALL 3471 |
| `moveOneSquare` | Part 12 | POKE 8, 9, 235, 804, 800, 799; CALL 3498 |
| `pages.poke` | Part 9 (2433), Part 16 ($0901 on) | POKE |
| `pages.read`, `p08` | every page byte | PEEK |
| `tables.maxX`, `maxY` | findNeighbour | PEEK 3218, 3219 |
| `compiledData` | Part 1 | READ |
| `fac` | Parts 9, 10, 18 | the compiled arithmetic |

The pages object is made once, when C starts, with `ctx.strayRead` as its `stale`. Both
`p08` reads of listUnitsInSquare are direct. The screen calls are the screen's (above).

## The draws

Each draw is `ctx.rnd()`. Before each, when the context has `rndKey`, C calls
`ctx.rndKey('highlord', the byte TU, unit)` with unit as it is at that moment
(`docs/rules/reading.md`, "Keyed streams": C's kind is keyed by the turn and the unit worked on).

| Where | Draw | Used as | unit at the draw |
|---|---|---|---|
| Part 9, weighNeighbours | 10 × RND, stored | > 3 | unit as last set (Part 9, step 11): the found Highlord unit when step 7 set it and checkStacking did not set it back, otherwise the mover |
| Part 9, tryRandomNeighbours | INT(1 + 8 × RND), up to 12 | a direction | the same |
| Part 10, checkZone | 100 × RND, stored, at every pass | > 30 | the mover |
| Part 10, inEnemyZone | 10 × RND, stored | > 5 | the mover |
| Part 10, targetOccupied | 10 × RND, stored | > 13 − utype | the mover |
| Part 10, tryRandomTargetNeighbour | INT(1 + 8 × RND), up to 9 | a direction | the mover |
| Part 18, considerAttacker | 10 × RND, stored | > 5 | the candidate attacker (after the fleet test) |

Every draw in a condition is made whatever the rest of the condition gives (AND and OR are
evaluated in full). The original stores each 100 × RND and 10 × RND in a variable before comparing
(the raw decompile), as the remake does.

No other place draws: none at the start or the end, none while waiting (C waits for no key), and
none for a unit Part 8 ends at step 5 or 7. So a run's draw count is the number of times these seven
places are reached: per pass through checkZone one, and one more at inEnemyZone or targetOccupied
when the pass goes there; 1 to 9 at tryRandomTargetNeighbour; at weighNeighbours one; 1 to 12 at
tryRandomNeighbours; and one for each Highlord unit near a stack that passes considerAttacker's
first two steps.

## The write table

What C writes in the state block, and where:

| Bytes | Part | Value |
|---|---|---|
| NA+0 to NA + (the units listed) | 6 | the order list, then 255 |
| NA+546 to NA+609 | 1 | the preferences (DATA) |
| NA+610 to NA+617 | 11 | the tried table |
| TGX + slot, TGY + slot | writeTarget (Parts 3, 9, 10, 15) | a slot's target (the mover's, or the fleet's) |
| UN+0 to UN+10 | listUnitsInSquare | the slots of a square's units |
| UN+14 to UN+19 | 6 | the class counts |
| U1 + unit | 15 (writeFleetTarget) | a fleet's region (item) |
| U2 + unit | 6, 8, 12, 13, 17 | op and the moved bit |
| U3 + unit | 12 (writeNation), 16, 17 | patrol 2; carrying set (cargo and fleet) and cleared |
| U4 + unit | 12 | race (the top three bits cleared at each step) |
| U7 + unit | 16 (255), 17 | the cargo's slot |
| U8 + unit, U9 + unit | 9, 10, 16, 17, 18 | waypoints; the cargo's fleet and icon; 0 and 63; the Highlord's orders (0, 63, or a stack's square); Whitestone's U8 (0, or 1 when dealt with) |
| SL + slot + 180 × side | 16 (255), 17 | the cargo's slot |
| UD + 4 × entry + 2 | 17 | the unloaded unit's icon |
| TU+6 to TU+30 | 18 | the attackers (at most 25) |
| TU+222 to TU+232 | 18 | a stack's units (at most 11) |
| TU+251 to TU+261 | 16, 17 | the cargo list (255s; the cargo; the cleared byte TU + 251 + workD); past TU+261 with more than 10 units listed ("The limits", constructed states only) |
| positions and map bytes | `moveOneSquare`, `removeUnit`, `placeUnit` | (`docs/rules/map-routines.md`) |

Nothing else (checked in the emulator: the remake's state block matched the original's at
C's end, for the Highlord at turn 150 and for both sides at turn 8). C reads, besides: TU, TU+1,
TU+6 on (Part 18, step 8: with no attacker taken, the byte TU+6 as an earlier stack or B left it),
TU+94 on, TU+222 on and TU+252 on (as it wrote them), TU+332 and TU+333, TU+607 on, TU+687 on,
UN, UN+1, RX+50, RX+51, the country map ($E23B on, $E42F on), the unit arrays U0–U9 (U6 + 200
among them, Part 12, step 11), SL, UD, NA+0 on and TGX, TGY.

In main memory C writes nothing itself, with a screen or without: the routines' results fill its
pages object (`pages.poke` included). With a screen, the screen's `poke` writes main memory at 3225,
801, 798, 837 and 843 (Part 1), 8 and 9 (showWindow, showCursor, redrawSquare, removeUnitFromSquare,
placeUnitOnSquare, each step, and 9 = 10 last, Part 19), 251 and 235 (removeUnitFromSquare,
placeUnitOnSquare), and 235, 804, 800 and 799 (each step); the screen's `call`s and `map` calls
write what they write (`docs/rules/screen.md`, `docs/rules/map-display.md`). Without a screen
nothing is written there.

## Comparisons and the FAC

C's arithmetic is whole numbers except these, each through `fac` (`docs/rules/reading.md`):

| Where | Formula | What the FAC gives |
|---|---|---|
| workOutAttackStrength (Part 18) | str × ((100 + 5q − f) / 100), stored; × (1 + passedValue), stored; INT(/ 10) | not always the exact INT: troops 375 of quality 6 and fatigue 2 (100 + 30 − 2 = 128) give 47, not 48; 4 such cases among troops 1–600, every factor C can give (75–140) and both multipliers |
| considerAttacker (Part 18) | str × ((10 − 3(t = 7) − 2(t = 8)) / 10), stored; attackStrength + str, stored | not whole on rivers and streams (1 × 0.7 is 0.6999999999534339) |
| judgeStack (Part 18) | attackStrength < defenceStrength × (workA / 10) | the remake compares with the stored product; the original's FCOMP with the FAC, unrounded. They could differ only if attackStrength's first three mantissa bytes equal the FAC's in FCOMP's carry case (the FAC just below a stored value, for workA 13, 6, 4 or 3 and defenceStrength a multiple of 5); a search of sums of up to two attackers found none. Flagged, not a known difference |
| Parts 9, 10 | INT(1 + 8 × RND) | in the FAC: RND times 8, plus 1, then INT, nothing rounded before the store; as the original |
| Parts 9, 10, 18 | 10 × RND, 100 × RND | stored, then compared (as the original: "The draws") |

The others (INT(x / 128), / 64, / 32, / 15, / 10, / 3, / 50) are of whole numbers: plain integer
division.

## The side C plays for

C plays for side, the byte TU+1 as it starts. In the remake only the Highlord's computer runs C
in a game; the original runs C for Whitestone when UN+21 is 1,
and the remake does the same as the original there (checked in the emulator: the
`defendingResults` save with UN+21 = 1, turn 8, both sides' C). Side is the byte wherever this
doc says side, and every fixed side and list the doc gives stays fixed. For Whitestone (side 1):

- Part 6 tries slots 0 to the byte TU+333 with positions in Whitestone's list, but takes each unit
  from the Highlord's list (the byte SL + slot): the Highlord's unit in the same slot number. Its
  move reads that unit's fields and U7 (that slot number) and moves Whitestone's slot of that
  number (readSlotSquare, `moveOneSquare`, `removeUnit`, `placeUnit` with side 1).
- findEnemyNear searches the other side's units in their own list; findEnemyFleetBeside reads them
  in 1 − side's list.
- searchFromSquare always looks for the Highlord's units (searchForSide = 0) seen by Whitestone
  (searchFromSide = 1): Part 9 then reads the found unit in the Highlord's list (SL + slot) but its
  square in Whitestone's (readSlotSquare with side 1); Part 16 reads the found slots in Whitestone's
  list (SL + slot + 180 × side).
- checkStacking reads each listed slot in sqSide's list (right for both).
- Part 17's free slot is side's (0 to 159), and its pokes use side.
- Part 15's regions and squares and Part 14's tests are the same for both sides.
- Part 18 is always the Highlord attacking Whitestone: it sets side to 1, then 0.

So for Whitestone, C moves Whitestone's pieces with the Highlord's units' fields, and in Part 9
can read a square of (255, 255) for the nearest unit, which gives a target of 256 ("The limits",
big numbers). That is what the original does; it is not the computer Whitestone of `src/ai/`.

## Playing on past turn 30

C reads the turn (the byte TU) only into turn, which nothing reads, and into each draw's key. No
table is indexed by the turn, year or season. So past turn 30 (to turn 200,
`GameOptions.playOnOffered`) C works as before, and the keyed draws carry the turn as it is
(`rndKey('highlord', turn, unit)`, up to 200). Checked in the emulator at turn 150: the original,
resumed from a save on turn 8 and
played on to the start of the computer Highlord's B, with the turn byte TU set to 150 before B and
C ran, against the remake from the same state.

## The limits

- **No units.** Every slot loop "for slot = 0 to the last slot" runs at least once: slot 0, skipped
  as off the map. With nothing listed, the order list is just 255 at NA+0, UN+14 to UN+19 are 0, and
  each class ends at once. Part 18's loops run slot 0 and skip it.
- **Slot 255.** A carried unit's slot is 255 (U7 = 255): Part 17 reads slot 255's square (entry 255
  + 180 × side; for the Highlord Whitestone's slot 75's) while working on the cargo, and with the
  `cargo-slot` fix off may move it (Part 17). The search's 255 past its hits is never read as a slot
  (Part 9 step 7 and considerAttacker test for it).
- **A unit aboard a fleet** has no slot and is never listed by Part 6 or found by a search; Part 16
  lists it by its U8 (the fleet) and U3's carrying bit. A fleet with the carrying bit but no listed
  cargo (all aboard of types 2–6, or none) unloads unit 255 (the byte TU+252 = 255): every field
  read from the next array's first byte. More than 10 units listed write past TU+261 (TU+262 on).
  Constructed states only.
- **A fleet with no sea square**: a fleet's steps are refused off water (Part 12, step 9); with
  every direction refused it ends its move (Part 11). An unloading with no square for the cargo
  fails (Part 17, step 6).
- **No dragon or leader**: Part 9 is not run; nothing else depends on them.
- **The map's edge.** findNeighbour reports a neighbour off the map; the step (Part 12, step 4),
  weighNeighbours and Part 17 skip it. tryRandomTargetNeighbour (Part 10) does not test it: a target
  next to the edge can give a target of −1 or maxX + 1 (or maxY + 1). tryRandomNeighbours's last try
  is kept even off the map. `moveOneSquare` is never asked to step off the map.
- **The window's corner** (Part 7) is read and never used.
- **A target of (255, 255)** (a slot with no target): the unit heads for it as for any square
  (south-east), and Part 9 lists the square (255, 255), off the map, which reads as empty (the
  remake reads 0 there: "Where the remake differs from the original").
- **A stack at its limit.** listUnitsInSquare lists at most 11 units. Over 2 (both limits broken
  with at most 9 units listed) is not refused by the step or the unloading: C never asks
  `stack-limits`.
- **No free slot at an unloading** (Part 17, findFreeSlot: every slot 0 to 179 − 20 × side has x not
  255): slot is workA as last set: the cargo's nation (0–24, a slot in use) when the square's
  country is not 27, otherwise the country walk's address (above 57,915). entry, x and y are left as
  findFreeSlot's last pass set them: the last slot's (179 − 20 × side). With a nation number the
  remake (and the original) go on: the icon goes to the last slot's entry + 2, not slot's;
  `placeUnit` does nothing (slot is on the map, `docs/rules/map-routines.md`, step 1); the cargo
  takes slot in SL and U7, and with it the slot's square, and the slot's own unit is left out of the
  list (its U7 still slot); the rest of step 5 as usual. With the address the original writes
  wrapped addresses in main memory; the remake does not: with a slot of 256 or more, the unloading
  fails before any poke (step 5's test), and step 6 puts back the copy step 1 took whichever way
  the fix is asked (with the fix off, keeping the values would send slot, 256 or more, to Part
  13's goBackToStop when stuck is 1; "Where the remake differs from the original", 3). C never asks
  `unload-full` (D's fix for a
  human side's unloading into a full side). No game comes near a full side.
- **No attacker joining an attack** (Part 18, step 8): with no unit taken (attackersTaken = 0),
  attackStrength is still 1, and it passes the test when defenceStrength × (workA / 10) is 1 or less
  (the stored product: 0.6000000000931323 for defenceStrength = 1 at level 2 on open
  ground; exactly 1 for defenceStrength = 2 at a fortified level 0; 0.8000000000465661 for 2 at
  level 1; 0.8999999999068677 for 3 at level 2): so defenceStrength = 1 at level 2 on open ground,
  defenceStrength up to 2 on a fortified square at levels 0 and 1, and up to 3 at level 2
  (defenceStrength is 1 + the defenders' strengths). Then the loop's one pass gives the unit in the
  byte TU+6, as left there (by an earlier stack in this run, or by B; any byte, 255 included: Part
  2's last paragraph), the stack's square.
- **Big numbers.** Where a stored value can lie outside 0–255, the compiled POKE stores the low
  byte (256 as 0, −1 as 255). C does the same and never throws. The stores:
  - writeTarget's target and the U8, U9 pokes of Part 9 (writeOwnTarget) and Part 10 (L5C86): −1 or
    maxX + 1 from the edge; 256 from Part 9 for Whitestone (the nearest Highlord unit's square read
    as (255, 255) at a search distance of 2 or 3, then tryRandomNeighbours's 12 tries all off the
    map: x = 256 when the last is NE, E or SE, y = 256 when it is SE, S or SW; with the low byte,
    0). By reading this is Part 9's only way to 256. For N, W and NW the last try is kept as (255,
    254), (254, 255) or (254, 254), U8 and U9 of the found Highlord unit with it.
  - U1 in Part 15 (writeFleetTarget): item + 128 × bit + 15 × quality reaches 256 for a fleet of
    quality 8 with troops of 256 or more moved to region 8.
  - U9 in Part 16 (takeAboard): an icon below 64 + 17 × side gives a negative number.
  - The icon in Part 17 (putCargoDown): a U9 above 191 − 17 × side gives more than 255.

  Every other byte C pokes is 0–255 by construction.

## The fix and the stray reads

- **`cargo-slot`** (the core group; `src/engine/fixes.ts`): Part 17, both ways (step 6). Asked once
  at each unloading's start. Off: the original, every core-off game and `originalBugs`: at a
  failure the values are kept (the cargo's, with slot 255), and Part 13 may move slot 255. On
  (every game with core fixes on, and LEGACY_FIXES): the fleet's values are put back. Either way,
  C puts them back at a failure from a slot of 256 or more, and so takes the copy at every
  unloading's start (Part 17, steps 1, 5 and 6; "Where the remake differs from the original", 3).
- **The window's corner** (`docs/stray-reads.md`, "C: the map window's corner (readWindowCorner)"):
  Part 7, step 2. It asks no fix: `ctx.strayRead(792)` and `ctx.strayRead(793)` are called when the
  context gives `strayRead` (core fixes off), else 0 is used; either way the values are overwritten
  before any use, so C's result is the same.
- **The result pages before they are written** (`drawf-pages`): no read of C's reaches a page byte
  C has not filled in the same run: every read from $0900 on follows a search, and the listings'
  reads are direct. So `stale` is never called (checked in the emulator with `strayRead` given:
  only 792 and 793 were read).
- **Squares off the map** (`off-map`): the listings, terrains and zones of control of squares off
  the map (Part 9's (255, 255), tryRandomTargetNeighbour's targets) read through the state block's
  `stray` hook, 0 in the engine ("Where the remake differs from the original").

## Where the remake differs from the original

The remake follows the original except in these three places.

1. **The map routines in main memory.** The original POKEs $08 and $09 (and 800, 251, 235, 804, 799)
   before its CALLs, and page 3 before CALL 3516, POKEs 837 after CALL 3489, and reads the results
   in main memory ($0800 on, $0900 on, 841, 2058, 3218, 3219); it POKEs 2433 and $0901 on (Parts 9 and
   16). The remake keeps the results in its pages object, `tileCode` and the tables, and writes
   main memory only through the screen's pokes. As B's (1) and A's 28 (a).
2. **The pauses.** The original's time is its own work's; the remake reports fixed `work`s of
   530,000, 330,000 and 380,000 cycles, unlabelled. As B's (2).
3. **An unloading with no free slot** ("The limits"): the original's slot is workA as last set (the
   cargo's nation, or the country walk's address). With a nation number the remake does the same.
   With the address the original's POKEs go to wrapped addresses in main memory; the remake makes
   the unloading fail when the slot is 256 or more, putting back the values it had when the
   unloading began whichever way `cargo-slot` is asked.

Also, as for every module: squares whose map byte lies below $D000 read 0 (`docs/stray-reads.md`,
"Squares off the map").
