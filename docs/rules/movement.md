# The movement phase (module D)

This is module D, the movement phase of a human side (module 4): the main menu and its map
cursor, a unit's menu, moving a unit step by step with what follows a move (EXIT, ABORT, ABORT 1
SQ, AUTO MOVE), the attack orders, the magic items, loading and unloading transports, patrols,
RECON, LAST, QUAD, the delay, the full-map view and D's exits to J and G. It states D's
behaviour exactly, so that after every key the state block, the screen, all of main memory, RND
and its count are fixed, with a screen and without one.

Conventions are `docs/rules/reading.md`'s, and this doc relies on it throughout (the waits, the
screen actions, the pauses, the draws and `rndKey`, the fixes, the variables that carry over, the
FAC). One step of movement (its legality, cost, stop value and paying for it, with the fatigue
roll and its `'move'` key) is `docs/rules/movement-steps.md`'s: this doc points there for it and
does not repeat it. The map routines are `docs/rules/map-routines.md`'s, the map display's calls
`docs/rules/map-display.md`'s, the screen's `docs/rules/screen.md`'s.

**What this doc describes** is the remake's D (`src/rules/movement/`), which keeps the
original's variables by their addresses and its GOTO structure, and behaves as the original
does except where "Where the remake differs from the original", near the end, lists a difference.
Citations are D's addresses (`L` and the address); they are citations only, and a reader needs
none of them.

## Contents

- Terms and names
- Names
- What D uses of its context
- D's start, its exits, and what it leaves
- The keys: the key reader and D's waits
- The screen's pieces
- A unit's fields, and the unit panel
- The map's pieces
- The main menu, and the cursor's commands
- MENU: COMBAT, SAVE, MENU, DELAY
- A unit selected, and its menu
- MOVE
- After a move: the MOVE menu, the stop check and AUTO MOVE
- NEXT and PATROL
- ATTACK: the attack orders
- ITEM
- The transports: DISPLAY UNITS, LOAD, UNLOAD
- The messages and their pauses
- Every wait, in one table
- Without a screen
- The draws and the keys of comparison mode
- The write table
- Comparisons and the FAC
- Where the remake differs from the original
- D's places, in one table
- Two worked examples

## Terms and names

- **Side 0** is the Highlord, **side 1** Whitestone. D moves the side whose turn it is (the byte
  TU+1); only a human side reaches D.
- **The byte X** means the state block's byte at the address X, read with `ctx.state`'s `peek`
  (a plain read: every address D reads in the state block lies in $D000–$FFFF, except NO
  ATTACK's stray read, below), and written with its `poke`.
- **The unit arrays.** MG = $D000. U1 = MG + 255, U2 = U1 + 255, and so on to U9; SL = U9 + 255 =
  $D9F6. "The byte U3 + u" is unit u's U3 field. A unit's ten bytes are MG + u, U1 + u, …, U9 + u
  (MG + u + 255 × k for k = 0 to 9).
- **A slot's unit**: the byte SL + k + 180 × d, for slot k of side d. **A slot's position**: the
  bytes UD + 4 × g and UD + 4 × g + 1 (x and y; UD = $E7B8), with g = k + 180 × d; the byte
  UD + 4 × g + 2 is the slot's icon. A slot off the map has x and y 255.
- **TU** = $DB6B, **UN** = $DB4A (`reading.md`, Terms). DT = TU + 672, the direction table: the
  byte DT + 15 + dir is the x offset of direction dir (1 to 8) plus 1, the byte DT + 23 + dir its y
  offset plus 1.
- **The map's size**: the tables' `maxX` and `maxY` (`ctx.tables`; 69 and 47 with the game's
  tables). The original reads them from main memory 3218 and 3219; the remake from the tables.
- **MENU.DAT** is in the state block at $E566 (58726), 43 texts each ended by the byte 255 (bit 7
  of each character set). "MENU.DAT text i" is the i-th (from 0), as read from the state block at
  the time, each character with bit 7 cleared. With the game's file they are:

| i | Text | i | Text | i | Text | i | Text |
|---|---|---|---|---|---|---|---|
| 0 | CURSOR | 11 | X | 22 | TARGET ALL | 33 | UNLOAD |
| 1 | GET | 12 | MOVE | 23 | NO ATTACK | 34 | EXIT |
| 2 | RECON | 13 | EXIT | 24 | EXIT | 35 | UNLOAD UNIT |
| 3 | LAST | 14 | ATTACK | 25 | NEXT UNIT | 36 | EXIT |
| 4 | QUAD | 15 | NEXT | 26 | TRANSFER | 37 | NEXT SQUARE |
| 5 | MAP | 16 | ITEM | 27 | EXIT | 38 | MAR/APR |
| 6 | MENU | 17 | (UN)LOAD | 28 | ABORT | 39 | MAY/JUN |
| 7 | COMBAT | 18 | PATROL | 29 | ABORT 1 SQ | 40 | JUL/AUG |
| 8 | SAVE | 19 | NO | 30 | AUTO MOVE | 41 | SEP/OCT |
| 9 | MENU | 20 | YES | 31 | DISPLAY UNITS | 42 | WINTER |
| 10 | DELAY | 21 | TARGET | 32 | LOAD | | |

  D never uses texts 11, 25 and 26. The menus' waits give their options as these texts, read
  from the state block (with or without a screen); the screen prints them with DRAW.F (below,
  "The string lists").
- **D's variables.** D is one loop of labelled places joined by jumps, and keeps its values in
  variables global to the module, all 0 when D starts (`reading.md`, "Variables"), which carry from
  one place to the next. This doc names them as the code does (and as `movement-steps.md` does): by
  the decompile's name where it has one (CX, CY, nx, ny, side, slot, unit, stackCount, …) and
  otherwise by the plain name of "Names", below (menuChoice, scratchD, …). An implementation may
  name them as they like, but must keep each as one value that every place reads and writes, as
  listed (the scratch values follow the rule in "Names"): many results depend on a value some
  earlier place left (below, "The write table"). Every variable is a number (whole in every case
  but the RECON figures and the fatigue roll), except messageText, a text. The main ones:

| Name | What it holds |
|---|---|
| CX, CY | the cursor's square; while a unit is selected, usually its square |
| nx, ny | the square last looked at (listed, its terrain read, or stepped into) |
| side | the side D works for (TU+1 at the start; a chosen stack's side after GET) |
| slot, gslot | a slot number; gslot = slot + 180 × side, as slotSquare last set it |
| unit, selectedUnit | a unit number; selectedUnit the selected unit |
| stackCount, stackSide | the listing's count (at most 11) and its first unit's side (255 when empty) |
| the listing | the units in the square last listed (DRAW.F's $0800 and $0880; below) |
| the found list | the search's results (DRAW.F's $0900; below), which LOAD rewrites |
| menuChoice | the main menu's, MENU's, the unit menu's and most other menus' selection |
| moveChoice | the MOVE menu's selection (3 while auto-moving) |
| scratchD, scratchE, scratchG, scratchF, scratchA, scratchB, scratchC | scratch, each with many uses (the write table) |
| troops, quality, item, onPatrol, moved, op, carrying, patrol, nation, fortLevel (fort), race, fatigue, ordinal, utype, owner, uslot, targetX, targetY | the fields of the unit last loaded (below) |
| natStatus, natLow | a nation's status, from nationStatus |
| terrain, tile, country, fromTerrain | from terrainAt and countryAt |
| mclass | the selected unit's movement class (L8441) |
| the move's variables | moveStartX, moveStartY (the move's start), previousX, previousY (the square before the last step), lastDirection (the last direction), wantedDirection (the direction), stopValue (the stop value), distanceLeft, refusedTries, destX, destY (the destination), squaresAway, progressX, progressY, stepsTaken, stepsSinceCheck, moveCost |
| the transport's variables | transportUnit (the transport), cargoBig, cargoCount, sameSquareLoad, transportMoved, anyLoaded, unloadTotal, unloadTry, searchReach |
| the key reader's | KY, keyMode (its mode), selectedItem, drawnItem, arrowCode, and scratchB, scratchC as its arguments |
| messageText | a text: the unit menu's Y/N list, or a message |
| turn | the byte TU, read once at D's start (the original's turn) |

## Names

The original's labels (L####) and variable addresses (V####) are given plain names here, and the
rest of this doc uses the names. A label stays in the text only as a citation, in parentheses where
the doc cites the original's code. A name is a camelCase noun for a value and a verb phrase or a
place name for a step: a place (a label the phase jumps to) is named for where in the phase it is,
and a routine the code already has as a function (clearBottomLine, loadUnit, bottomLine and the
like) has that function's name. D's variables are its own: the same-looking address in another
module is another variable. The values the doc already named (CX, CY, nx, ny, side, slot, unit,
troops and the rest of "Terms and names") are not listed here: only the original's names that had
none are. scratchA to scratchG are the compiler's scratch values, which many places use for whatever
they need. **One rule for them**: the variable keeps its table name for the role its row lists
first; every other role gets a local name that says that role; and where a later routine reads the
value across calls (so a plain local would change behaviour), the code keeps it in the shared value
and uses an alias that shares its storage. A routine that sets a value for its caller to read (a
flag, a count) is such a case, and each row names the cases it knows of. The tests use no lowercase
spellings (l####, v####, run####, setV####). Labels that the text cites only for a line inside a
step (the rule's step list, in `movement-steps.md`) stay citations and have no name. This table and
`movement-steps.md`'s share many rows: a name that has a row in both is one thing, with one name.

| Original | Name | What it is |
|---|---|---|
| V9199 | refusedTries | how many directions the auto-move has tried after a refused step (0 at takeStepKey, plus 1 at each refusal) |
| V919E | unloadTry | UNLOAD: the number of the square tried for the cargo unit (0, then plus 1 at each next square; the squares end after 8) |
| V91A3 | unloadTotal | UNLOAD: the number of cargo units when the unload began (the last cargo number) |
| V91A8 | messageText | a text: the unit menu's Y/N list, or a message (NO UNITS LOADED, LOAD) |
| V91D1 | transportUnit | the transport's unit number |
| V91E0 | anyLoaded | LOAD: 1 once a unit has been loaded (0 at the transport menu's start) |
| V91E5 | enemySide | the enemy side the patrol search looked at; set, never read |
| V91EA | drawnItem | the key reader's item drawn last (the old item, drawn plain again when the selection moves) |
| V91EF | menuChoice | the main menu's, MENU's, the unit menu's and most other menus' selection; some places also use it as a mode |
| V91F4 | moveCostCopy | moveCost kept after a step; set, never read |
| V91F9 | moveChoice | the MOVE menu's selection, 3 while auto-moving; 0 by hand |
| V91FE | distanceLeft | 5 by hand, the distance to the destination while auto-moving; 1 refuses a step that cannot stop |
| V9221 | scratchD | scratch. First role: the unit menu's item number. Other roles: a slot kept aside (LOAD), a column, a sum (RECON), a count. Across calls (alias): LOAD's count of candidates, which makeLoad reduces, and (the original's) GET's list's column, which the code keeps local to GET |
| V9226 | scratchE | scratch. First role: a row (the 23 of the main menu, the target's). Other roles: a nation (LOAD), a slot kept aside (ITEM), 63. Across calls (alias): the slot ITEM keeps aside until it is restored |
| V922B | fleetWater | the stacking step's flag for the fleet's water test |
| V9230 | scratchF | scratch. First role: a loop's counter. Other roles: its count, a sea flag, a type (LOAD). Across calls (alias): the count stacking leaves for the step, and DISPLAY UNITS' value, which it leaves as cargoCount |
| V9241 | limitsBroken | the number of stacking limits the square would break (0, 1 or 2); ITEM keeps the giver's item here |
| V9246 | fleetCount | the stacking count of fleets in the square |
| V924B | flierCount | the stacking count of fliers (pegasus, griffon, dragon) in the square |
| V9250 | bigCount | the stacking count of big units (infantry, cavalry, Draconians) in the square |
| V9255 | wantedDirection | the direction the next step goes: the key's, or the one towards the auto-move's destination |
| V925A | selectedUnit | the selected unit's number |
| V925F | unusedCargoZero | 0 in cargoList; set, never read |
| V926E | stopValue | the step's stop value (0, 1 or 2): the step's cantStop, kept |
| V9273 | stepsTaken | auto-moving: the steps made in this move |
| V9278 | stepsSinceCheck | auto-moving: the steps since the last progress check (reset after 4) |
| V927D | lastDirection | the last step's direction, which AUTO MOVE never goes straight back along |
| V9282 | moveStartY | the row the move started from |
| V9287 | moveStartX | the column the move started from |
| V928C | previousY | the row of the square before the last step |
| V9291 | previousX | the column of the square before the last step |
| V9296 | turn | the byte TU, read once at D's start |
| V929B | progressY | the row of the last progress check |
| V92A0 | progressX | the column of the last progress check |
| V92A5 | squaresAway | the distance from the cursor to the destination, or to the last progress check |
| V92AA | destY | the destination's row: the unit's square at the unit menu, where the unit ended its move, or UNLOAD's start square |
| V92AF | destX | the destination's column (as destY) |
| V92B4 | selectedItem | the key reader's selected item |
| V92B9 | arrowCode | the key reader's arrow: 1 left, 2 right, 3 down, 4 up, 0 none |
| V92BE | keyMode | the key reader's mode |
| V92C8 | bottomLineCopy | scratchB kept at the bottom line; set, never read |
| V92CD | lastPromptText | the prompt's text, kept; set, never read |
| V932D | fortLevel | a unit's fort level (the U4 byte's upper part) |
| V937A | scratchG | scratch. First role: a loop's counter (GET's list, RECON, the orders' loop, ITEM, LOAD). Other roles: turn minus 1 (the heading), 0 or 1. Across calls (alias): the found flag search and patrolNearby set for their callers, and a loop's counter that a later place goes on with (GET's list, ITEM's candidates, LOAD's candidates) |
| V938B | searchReach | the search's range minus 1 (the search looks within this plus 1). Other role: UNLOAD's cargo index, which counts up across its places (an alias sharing storage, not a local) |
| V93D0 | scratchC | scratch. First role: the key reader's number of items. Other roles: 1, the year, a direction flag, a count. Across calls (alias): directionTowards' direction flag and patrolNearby's count, which their own routine reads on |
| V93D5 | scratchA | scratch. First role: the byte a load has just read. Other roles: the side (the heading), the gain (paying), the slot of the twelfth listed unit. Across calls (alias): the flag cantPutDown sets, and directionTowards' read of distanceToDestination's value. (The original also leaves oneStepAway's off-map flag here for its callers; the code returns it from oneStepAway instead.) |
| V93E6 | menuDatIndex | the text number the string lists set; set, never read |
| V943B | scratchB | scratch. First role: the key's code, then the key reader's row length. Other roles: a zone-of-control flag, a mountain-nation flag, a slot, the season. Across calls (alias): the flags zocHere and mountainNation set for their callers, directionTowards' read of distanceToDestination's value, the troops' high bit (loadTroops sets it, and the ITEM transfer reads it after loadTroops), and the unload with no free slot, which reads the row length the UNLOAD menu's keys set. (The original's oneStepAway also reads its direction here, as direction + 15; the code passes the direction as an argument.) |
| L4F09 | clearBottomLine | the bottom line cleared (row 24) |
| L4F28 | boxScreen | the box screen |
| L4F72 | exitToMap | MAP: the exit, returns 0 |
| L4FB5 | mapScreenAfresh | the map screen afresh |
| L500A | printMenu | print a MENU.DAT text (the menus' items and the seasons) |
| L5068 | printWord | print a WL2.DAT word (the sides, terrains, units, items) |
| L5098 | printName | print a NAT.DAT name (the nations and countries) |
| L50C8 | oneStepAway | the square one step away in a direction: nx, ny, and the off-map flag (the code takes the direction as an argument and returns the flag; the original reads the direction from scratchB, as direction + 15, and leaves the flag in scratchA) |
| L5157 | windowCentred | the window centred on the cursor, then the cursor drawn |
| L5172 | cursorDrawn | the cursor drawn at the cursor's square |
| L51CD | pressSpace | PRESS SPACE TO CONTINUE and its wait |
| L51FD | listing | the listing of the units in (nx, ny) |
| L5274 | terrainAt | the tile code and terrain of (nx, ny) |
| L52AA | zocHere | whether (nx, ny) is in the enemy's zone of control |
| L52F5 | search | the search for units near a square |
| L53C4 | writeMoves | write back the unit's U5 and U2 bytes (fatigue and ordinal; OP, moved and patrol flag) |
| L53FB | loadUnit | read every field of the unit, then its square |
| L540E | loadTroops | read the MG and U1 bytes: troops, quality, item |
| L5467 | loadMoves | read the U2 byte: onPatrol, moved, op |
| L54A8 | loadOrders | read the U3 byte: carrying, patrol, nation (with loadFort for U4) |
| L54E4 | loadFort | read the U4 byte: the fort level and the race |
| L5511 | loadFatigue | read the U5 byte: fatigue, ordinal (and, with loadType, the type and owner) |
| L5539 | loadType | read the U6 byte: utype, owner |
| L556A | loadTargets | read the U7 to U9 bytes: uslot, targetX, targetY |
| L5593 | slotSquare | the position of the slot: gslot, CX, CY |
| L55CB | nationStatus | a nation's status and low part |
| L5663 | writeOrders | write back the U3 byte |
| L56DA | unitName | the unit's name, where the text cursor is |
| L57B3 | unitFigures | the troops on row 21, then the unit's lines |
| L57EF | unitLines | the unit's lines 22 and 23 |
| L59FC | prompt | a prompt on row 23 |
| L5A35 | bottomLine | the bottom line: the terrain and country under the cursor, then the cursor |
| L5AA4 | closeCargoList | the cargo list closed up |
| L5AFB | readKey | the key reader |
| L5DA9 | cursorStep | the key reader's mode 1: the cursor's step |
| L5E03 | distanceToDestination | the distance from the cursor to the destination |
| L5E35 | distanceToCheckpoint | the distance from the cursor to the last progress check |
| L5E6F | heading | the heading on row 21: the side, MOVEMENT, the season and the year |
| L5EE3 | cantPutDown | a flag set where a ground unit cannot be put down |
| L5F51 | removeHere | the unit's slot removed from the map |
| L5F85 | placeHere | the unit's slot placed at the cursor's square |
| L5FBC | mountainNation | a flag for a mountain nation (the rule's list MOUNTAIN_NATIONS) |
| L5FF9 | baseline | the move's baseline for ABORT |
| L6079 | restore | ABORT's restore of the unit's bytes, with a point of fatigue |
| L60DE | cargoList | the transport's cargo, read from the units' bytes |
| L6213 | directionTowards | AUTO MOVE's direction towards the destination |
| L6299 | stacking | stacking at (nx, ny) for the selected unit |
| L6412 | countryAt | the country of (nx, ny), with its scratch variables |
| L64D0 | makeStep | one step in the direction from the cursor's square, with the phase's stops and its paying |
| L6A8E | attackMenu | ATTACK: the menu, the keys and the plain square |
| L6B92 | selectTarget | ATTACK: SELECT TARGET |
| L6BB4 | setTarget | TARGET and TARGET ALL: the target's tests and TARGET's order |
| L6C6E | noAttack | NO ATTACK and the orders' loop |
| L6CEA | attackMessage | the same one function, `message` (not a second function); this name is only the role of its calls in ATTACK |
| L6D00 | exitAttack | ATTACK's exit, and what follows an illegal target |
| L6D09 | patrolNearby | a fleet next to an enemy patrol |
| L6DCA | freeSlot | the side's first free slot |
| L6E1C | startTransportMenu | the transport menu's start |
| L6E89 | transportMenu | the transport menu: its keys and tests |
| L6F78 | transportMessage | the transport menu's message, then the menu again |
| L6FFC | startLoad | LOAD: the search and the list of candidates |
| L70CF | findLoadable | LOAD: which units the transport can take |
| L71E2 | askLoadUnit | LOAD: LOAD UNIT? for each candidate |
| L7319 | makeLoad | LOAD: the load |
| L7482 | startUnload | UNLOAD's start |
| L74B7 | nextCargoUnit | UNLOAD: the next cargo unit tried |
| L7514 | nextUnloadSquare | UNLOAD: the next square tried |
| L757B | testUnloadSquare | UNLOAD: the tests of a square, then UNLOAD offered |
| L764E | offerUnload | UNLOAD offered on a square |
| L7747 | makeUnload | UNLOAD: the unload |
| L78D8 | finishCargoUnit | UNLOAD: the next cargo unit, or the end |
| L7908 | cannotLoad | LOAD: CANNOT LOAD!! |
| L7919 | loadMessage | the same one function, `message` (not a second function); this name is only the role of its calls in the transport menu, LOAD and UNLOAD |
| L7942 | displayUnits | DISPLAY UNITS |
| L79C5 | redisplayTransport | the end of DISPLAY UNITS: the transport loaded again |
| L79E3 | startItem | ITEM: the giver's test and the search |
| L7A67 | itemCandidate | ITEM: each candidate, then TRANSFER TO UNIT? |
| L7BE5 | transferItem | ITEM: the transfer |
| L7D2A | nextItemCandidate | ITEM: the next candidate |
| L7D43 | returnToUnit | back to the selected unit, loaded again |
| L7D5E | startPhase | D's start |
| L7DE4 | resetMainMenu | the main menu's start (its selection 0) |
| L7DEA | showMainMenu | the main menu: heading, menu, bottom line, keys |
| L7E1E | mainMenuKeys | the main menu's keys alone |
| L7EF9 | chooseCommand | the main menu's choice, going to its command |
| L7F19 | cursorHeading | CURSOR: the heading and the bottom line |
| L7F1F | cursorCommand | CURSOR: the prompt and the cursor wait |
| L7F41 | getUnit | GET |
| L803E | getLine | GET's list: one line of the list |
| L80FA | quadSquare | QUAD |
| L822B | saveGame | SAVE |
| L823A | startMenu | MENU's start |
| L8256 | menuScreen | MENU: the heading, the menu, the keys |
| L836F | lastSquare | LAST |
| L838D | changeDelay | DELAY |
| L83C1 | selectUnit | the selection of a unit |
| L8441 | findMovementClass | the unit's movement class |
| L8491 | reloadUnit | the selected unit loaded again and centred |
| L849D | enterUnitMenu | the unit panel, then the unit menu (or auto-moving) |
| L84C2 | abortMove | ABORT |
| L84DA | abortOneSquare | ABORT 1 SQ |
| L8506 | startStopCheck | the stop check's start (selection 1) |
| L850C | stopCheck | the stop check |
| L859B | message | the message routine: the code has one function for L859B, L6CEA and L7919, and it takes this name; this label is the call in MOVE (the stop check, the unit menu) |
| L85B6 | startMove | MOVE's start |
| L85C2 | prepareMove | the move's variables set, the bottom line, the Maelstrom test |
| L85EA | waitDirection | MOVE: the direction wait by hand |
| L8622 | autoDirection | MOVE: auto-moving's direction and ends |
| L8659 | setStepKey | MOVE: refused tries 0, the step's key |
| L866C | moveMenu | the MOVE menu |
| L8749 | moveMenuChoice | the MOVE menu's choice |
| L8782 | startAutoMove | AUTO MOVE's start |
| L878B | endAutoMove | AUTO MOVE: the start square's listing |
| L87B9 | unitMenu | the unit menu: the menu, the keys |
| L883C | drawYesNoList | the unit menu's drawing of the Y/N list |
| L8921 | unitMenuFallback | the unit menu's choice past its items, never reached: the remake sets the selection to 1, the original clears the bottom line |
| L8927 | togglePatrol | PATROL |
| L8946 | refusedStep | a refused step |
| L8A50 | messagePause | the message pause |
| L8A76 | commenceCombat | COMBAT: COMMENCE COMBAT? |
| L8B62 | startNext | NEXT's start |
| L8B6B | findNextUnit | NEXT: the search for the next unit |
| L8C19 | recon | RECON |

## What D uses of its context

- `ctx.state`, `ctx.tables`, `ctx.rnd`, and `ctx.screen` (absent headless).
- `ctx.rndKey`, when given (comparison mode): before each step's fatigue roll (`movement-steps.md`)
  and before RECON's draw (below).
- `ctx.say`, when given: the texts under "The messages and their pauses".
- `ctx.fixes` and `ctx.originalBugs`, through `fixed`, for four fixes: `stack-limits` (rules),
  `unload-full` (core), `no-attack-square` (rules) and `abort-refund` (rules).
- `ctx.strayRead` and `ctx.usrRead`, for NO ATTACK's stray read only, and `ctx.strayImpact` there
  when given (ATTACK, below).
- Nothing else: not `files`, `saveDisk`, `playOn` and the rest. D never calls `pollRnd`.
- **The map routines**, `mapRoutines` from `src/rules/map/routines.ts`, each called with
  `ctx.state` and `ctx.tables` first (left unsaid below): `unitsInSquare`, `zoneOfControl`,
  `searchUnits`, `placeUnit`, `removeUnit` and `moveOneSquare`. And `tileCode`
  (`src/engine/rules/context.ts`, the map at $EDF8) for every tile code D reads, never
  `mapRoutines.tile`.
- **The step rule**, `stepRule` from `src/rules/movement/steps.ts` (written from
  `movement-steps.md`; its interface is `StepRules` in `src/engine/api.ts`), for each step's
  tests, as `movement-steps.md` says.
- `drawBox` (`context.ts`) headless only, `fac` (`src/engine/applesoft/fac.ts`) for RECON's
  figures and the fatigue roll, `basicFor` where a loop is a compiled FOR.

## D's start, its exits, and what it leaves

### The start (L7D5E)

D is module 4 (`Module.Movement`). At its first resumption it does, in this order:

1. turn = the byte TU; side = the byte TU+1.
2. **The cursor's start.**
   - `entry.fromMap` true (D started again after its MAP option): CX = the byte TU+6, CY = the
     byte TU+7 (where MAP left them, below). Nothing is written.
   - Otherwise: CX = 41 − 14 × side, CY = 21 (41, 21 for the Highlord; 27, 21 for Whitestone).
     The byte TU+16 = CX, then the byte TU+17 = CY (LAST's square, below).
3. **The map screen afresh** (mapScreenAfresh, "The screen's pieces").
4. To the main menu, at resetMainMenu (its selection set to 0: CURSOR).

The original tells the two starts apart by main memory $09 (4 from D's loader; 0 after the map
view); the remake reads nothing there and uses `entry.fromMap` (`reading.md`, "The module's
entry"). Whatever module came before D, D's start is the same but for `fromMap`. D ignores
`entry.afterNews`.

### The exits

D returns three numbers, and no other:

| Return | When | Written first |
|---|---|---|
| 0 (`Module.MapView`) | MAP, chosen in the main menu | with a screen: `home`, `call` 3528, then main memory 880 = 1 − (main memory 880) (`peek` then `poke` on the screen); then, with or without a screen, the byte TU+6 = CX, the byte TU+7 = CY; then, with a screen, main memory 9 = 0 |
| 7 (`Module.Save`) | SAVE, chosen in MENU | with a screen, main memory 9 = 7 |
| 10 (`Module.Naval`) | YES at COMMENCE COMBAT? | with a screen, main memory 9 = 10; then, with or without a screen, the byte UN = 1 |

Main memory 880 is the map display's mode, which the loaders read before the full-map view
(`reading.md`, "What it leaves for the loaders"). Of the other bytes the loaders read, D never
writes UN+1, and writes the byte UN (its listings and the exit to J) but never returns P, the
only module before which the loaders read it. After returning, D does nothing more.

The driver starts D again (with `fromMap` true) after the map view, so CX, CY come back from TU+6
and TU+7, and every variable is 0 again: the selection, the move's ABORT baseline variables and
the rest. TU+6 to TU+15 are also ABORT's copy of the selected unit's bytes (baseline, below); MAP
overwrites TU+6 and TU+7 with the cursor.

### What D leaves for others

- **The state block**, as each place below writes it; the write table lists every byte. In short:
  the units' bytes (moves, orders, items, loads, patrols, fatigue), the positions and the slots,
  UN+0 to UN+10 (the last listing's slots; UN+0 = 1 when D ends for J), UN+30 (the delay), TU+6 to
  TU+15 (ABORT's copy, or MAP's cursor at TU+6 and TU+7), TU+16 and TU+17 (LAST), TU+252 to TU+261
  (the last transport's cargo list), and $FCA7 (the last box's right column, 39).
- **DRAW.F's result pages ($0800–$09FF).** In the original, D's listings fill $0800 (the first
  unit's side) and $0880 (the slots), its searches $0900 (their count and slots), and LOAD writes
  $0900 itself (POKE 2304 and 2305 + i). **The remake writes none of these into main memory**,
  with a screen or without: it keeps the last listing and the last search as its own lists
  (a `mapRoutines.pages` object, or two lists: nothing can tell). D never reads
  a byte of them before writing it in the same start, so no stray read arises there. A module that
  reads $0800–$09FF after D, before writing them itself, sees main memory as the remake left it
  there, not D's last listing (that module's doc says what it reads).
- **Main memory**: only the screen's writes and the pokes this doc lists (all with a screen): the
  string lists' 0, 44 and 45; the map display's 8, 9, 235, 251, 799, 800 and 804; mapScreenAfresh's
  3225, 801, 798, 837 and 843; MAP's 880; and 9 at each exit.

## The keys: the key reader and D's waits

### No polls, no `side`

D draws nothing for its key loops and writes nothing for them (`reading.md`, "RND while waiting for
a key": D is in the "Nothing" row). The original draws RND at every pass of its key loop (L518E) and
keeps it in scratchA; the remake keeps nothing there, and no place reads scratchA after a wait
before setting it, so nothing shows.

**No wait of D gives `side`** (nor `animate` or `playOn`). The UI's owner of every D wait is the
side moving, from the state; D says nothing about it.

### The key reader (L5AFB)

Every wait of D but the two PRESS <SPACE> waits goes through one reader. It has a **mode**
(keyMode): 0 a menu, 1 the cursor, 2 a direction, 99 the GET list; and, for a menu, three values the
caller sets just before: the selection selectedItem, the row length scratchB, and the number of
items scratchC.

The reader yields its wait (the object the caller gives; for a `'cursor'` wait, a new object with
the same fields and `x`, `y` = CX, CY as they are at that yield, field order kept: `kind`,
`prompt`, `x`, `y`), and is resumed with a key KY. Then:

1. **Space (32)**: the reader returns, KY = 32. Nothing else changes.
2. **Modes 1 and 2** (the cursor, a direction): the key is turned into a direction, 0 if it is
   none of these (a code is in one row only):

| Direction | dx, dy | Keys (codes) |
|---|---|---|
| 1 (N) | 0, −1 | I (73), ↑ (11), 8 (56) |
| 2 (NE) | +1, −1 | O (79), 9 (57) |
| 3 (E) | +1, 0 | K (75), → (21), 6 (54) |
| 4 (SE) | +1, +1 | , (44), 3 (51) |
| 5 (S) | 0, +1 | M (77), ↓ (10), 2 (50) |
| 6 (SW) | −1, +1 | N (78), 1 (49) |
| 7 (W) | −1, 0 | J (74), ← (8), 4 (52) |
| 8 (NW) | −1, −1 | U (85), 7 (55) |

   (dx, dy are what the game's direction table holds; D reads the table, below.) scratchB = the
   key's code, then KY = the direction.
   - KY 0: the same wait again (step 1), with KY 0 and scratchB the key's code; nothing else
     changed.
   - Otherwise scratchB = KY + 15 and the square one step away is worked out (oneStepAway, "The
     map's pieces": nx, ny, scratchC = 1, and scratchA = 1 if it is off the map, else 0). Off the
     map: the wait again, with nx and ny left on the square off the map, scratchC and scratchA 1,
     scratchB = KY + 15 and KY the direction; CX, CY and everything else unchanged, and nothing
     drawn.
   - **Mode 2**: the reader returns, KY = the direction (1 to 8).
   - **Mode 1, the cursor's step** (L5DA9): with a screen, main memory 8 = CX, 9 = CY, 235 = 255,
     804 = 1, 799 = KY − 1, then the map display's `moveCursor()`. Then, with or without a screen,
     CX = nx, CY = ny (the original reads them back from $08 and $09, which the display has set to
     the same square); then the bottom line (bottomLine, below); then the wait again (step 1), a new
     `'cursor'` object with the new x and y. The reader returns only on space in this mode.
3. **Modes 0 and 99**: arrowCode = 1 for ← (8) or J (74), 2 for → (21) or K (75), 3 for ↓ (10) or M
   (77), 4 for ↑ (11) or I (73), 0 for any other key. KY keeps the key's code.
   - **Mode 99**: the reader returns, whatever the key (the GET list decides, below).
   - **Mode 0**, arrowCode 0: the wait again, with KY the key's code and arrowCode 0; nothing else
     changed.
   - **Mode 0** otherwise: selectedItem = selectedItem − 1 for 1 (left), + 1 for 2 (right), +
     scratchB for 3 (down), − scratchB for 4 (up); then, if selectedItem is below 0, selectedItem =
     scratchC + selectedItem; then, if selectedItem is scratchC or more, selectedItem = selectedItem
     − scratchC. The reader returns (KY is the arrow's code, not 32).

So a menu takes the arrows and I, J, K, M (small letters do nothing); "down" and "up" move by the
row length. That is the menu's number of items in every menu but QUAD's, so there they leave the
selection where it was; in QUAD (row length 3, nine items) they move by a row. The selection
wraps. A wait yielded again after an ignored key may be the
same object (nothing in it has changed) or a new one with the same fields: nothing can tell.

### A menu: drawn, then keys (the common pattern)

Most of D's menus follow one pattern, given once here; each menu below gives its title, its items,
how each item is drawn, its row length and its selection variable (menuChoice, moveChoice or
scratchD), and what follows space.

1. **Drawn**: for each item i from 0 to the last, in order: if i is the selection, `inverse`; then
   the item's drawing (which always ends with `normal`). (In the original a FOR loop with scratchA;
   the remake does not keep the loop's variable: nothing reads it.)
2. For the main menu, MENU and ATTACK only: the bottom line (L5A35) after the items.
3. **The keys**: mode 0; scratchB = the row length; scratchC = the number of items; drawnItem = the
   selection; selectedItem = the selection; the key reader with a new `'menu'` wait (`kind`
   `'menu'`, `title`, `options` the items' texts, `selected` = selectedItem; then `unit` and `at`
   where the menu gives them, in that order); then the selection = selectedItem.
4. Space: the menu is over (the caller goes on). Any other key that the reader returned with (an
   arrow): the old item drawnItem is drawn again, with no `normal` before it (the video is normal
   already: every item's drawing ends with `normal`), then `inverse`, then the new selection's item
   is drawn; and back to step 3. Step 2's bottom line is not drawn again. Two menus (COMMENCE
   COMBAT? and LOAD UNIT?) instead draw every item again, as in step 1 (with the new selection
   inverted), and go back to step 3; the unit menu has its own pattern (below).

An arrow that leaves the selection where it was (up and down in every menu but QUAD) still
redraws: the item normal, then inverted. A key the reader ignores changes only the key reader's
own values (KY the key's code, arrowCode 0, as "The key reader" gives them) and draws nothing. The
item numbers drawn are drawnItem and the selection as they are, even outside the menu's items (only
the MOVE menu can start with its selection outside: "After a move").

## The screen's pieces

Each piece is a list of screen actions (`reading.md`, "Screens"), skipped headless, unless it says
otherwise. "Row r, column c" is `vtab` r then `htab` c (D always gives the row first).

### The string lists (CALL 3537)

DRAW.F prints the n-th text of a list: main memory 0 = n, 44 and 45 = the list's address (low,
high byte), then `call` 3537. The three lists:

| List | 44, 45 | Address | Texts |
|---|---|---|---|
| MENU.DAT (L500A) | 102, 229 | $E566 | the menus' items and the seasons |
| WL2.DAT's words (L5068) | 83, 222 | $DE53 | the sides, the terrains, the units' words, the items |
| NAT.DAT's names (L5098) | 133, 228 | $E485 | the nations and countries |

"Print MENU.DAT text n" (or "word n", "name n") means these four actions, with the n given. The
variable the original pokes from (menuDatIndex for MENU.DAT, scratchA for the others) is set to n
with or without a screen where this doc says so; menuDatIndex is never read otherwise and need not
be kept.

### Small pieces

- **The bottom line cleared** (L4F09): row 24, column 1; `spc` 38; row 24, column 1.
- **The box screen** (L4F28): `home`; `call` 3528; `boxAt` (0, 0, 39, 23). Headless: `drawBox`
  with `ctx.state` and 39 (the state block's $FCA7 = 39), and nothing else.
- **The map screen afresh** (L4FB5): `home`; `call` 3528; main memory 3225 = 1, 801 = 0, 798 = 0,
  837 = 255, 843 = 255; then the window centred (below). (The original then draws the cursor a
  second time: the remake does not, "Where the remake differs from the original".)
- **The window centred** (L5157): main memory 8 = CX, 9 = CY; the map display's `centre()`; then
  the cursor drawn (below).
- **The cursor drawn** (L5172): main memory 8 = CX, 9 = CY; the map display's `cursor()`.
- **A square drawn plain** at (x, y) (CALL 3531): main memory 8 = x, 9 = y; the map display's
  `square()`. It takes the cursor off that square.
- **The bottom lines cleared**: `call` 3549.
- **A prompt** (L59FC), with a text p: row 23, column 1; `spc` 38; row 23, column 1; `inverse`;
  print p; print " OR PRESS <SPACE> TO EXIT"; `normal`. (Neither print ends its line.)
- **The message pause** (L8A50): `normal`; then `delay` with 2000 × (the byte UN+30), kind
  `'compiled'` (the default). The count is what the remake passes, a FOR 1 TO n loop's limit
  (`reading.md`, "Pauses"). UN+30 is 1 to 9 in play.
- **A message** m (message, attackMessage, loadMessage): the bottom line cleared; `inverse`;
  print m (line not ended); the message pause; the bottom line cleared.
- **PRESS <SPACE>** (L51CD), with a screen name: `inverse`; print "PRESS <SPACE> TO CONTINUE" (line
  not ended); `normal`; then the wait: `kind` `'space'`, then `screen` the screen's name, and no
  other field; yielded again (the same fields, nothing drawn) for any key but space (32). Headless
  the wait is the same. D's two: RECON's `'enemy strength'` and DISPLAY UNITS' `'cargo'`.

### The heading (L5E6F)

Variables first, with or without a screen: scratchG = turn − 1; scratchC = 348 + INT(scratchG ÷ 5)
(the year); scratchB = scratchG − 5 × INT(scratchG ÷ 5) (the season, 0 to 4). Then: the bottom lines
cleared (`call` 3549); row 21, column 1; scratchA = side (made headless too); print word side (the
side's name); print " MOVEMENT " (four spaces at the end; line not ended); print MENU.DAT text
scratchB + 38 (the season); print " "; `num` scratchC; `cr`.

### The bottom line (L5A35)

The terrain and the country under the cursor, then the cursor:

1. The bottom line cleared.
2. nx = CX, ny = CY; tile = `tileCode`(nx, ny) and terrain = the byte TU + 94 + tile (L5274).
3. scratchA = terrain + 53; print word scratchA (the terrain's name).
4. The country at (nx, ny) (countryAt, below), with its scratch variables: country.
5. print "("; scratchA = country; print name scratchA; print ")".
6. The cursor drawn.

Headless, steps 2 and 4 and the assignments to scratchA are still made (they set nx, ny, tile,
terrain, country and the scratch variables); nothing is drawn.

## A unit's fields, and the unit panel

### The loads (loadUnit and its parts)

"Load the unit" (L53FB) reads unit `unit`'s bytes into the variables, in this order, with or
without a screen:

1. **loadTroops** (MG, U1): troops = the byte MG + unit; scratchA = the byte U1 + unit; scratchB =
   INT(scratchA ÷ 128); troops = troops + 256 × scratchB; scratchC = scratchA − 128 × scratchB;
   quality = INT(scratchC ÷ 15); item = scratchC − 15 × quality.
2. **loadMoves** (U2): scratchA = the byte U2 + unit; onPatrol = INT(scratchA ÷ 128); scratchB =
   scratchA − 128 × onPatrol; moved = INT(scratchB ÷ 64); op = scratchB − 64 × moved.
3. **loadOrders** (U3, then U4): scratchA = the byte U3 + unit; carrying = INT(scratchA ÷ 128);
   scratchB = scratchA − 128 × carrying; patrol = INT(scratchB ÷ 32); nation = scratchB − 32 ×
   patrol; then **loadFort**: scratchA = the byte U4 + unit; fortLevel = INT(scratchA ÷ 32) (the
   fort level); race = scratchA − 32 × fortLevel.
4. **loadFatigue** (U5, then U6): scratchA = the byte U5 + unit; fatigue = INT(scratchA ÷ 10);
   ordinal = scratchA − 10 × fatigue; then **loadType**: scratchA = the byte U6 + unit; utype =
   INT(scratchA ÷ 3); owner = scratchA − 3 × utype.
5. **loadTargets** (U7 to U9): uslot = the byte U7 + unit; targetX = the byte U8 + unit; targetY =
   the byte U9 + unit.
6. **slotSquare** (the position): gslot = slot + 180 × side; CX = the byte UD + 4 × gslot; CY = the
   byte UD + 4 × gslot + 1. **slot and side are the variables as they are**, not the unit's: a load
   puts CX, CY on the position of slot `slot` of side `side`. (Every load in D sets slot to the
   unit's slot first, except UNLOAD's load of a cargo unit, where slot is 255: below.)

The parts are also called alone: "loadOrders" below means step 3 (always with loadFort), "loadType"
step 4's second half, "loadTargets" step 5, "slotSquare" step 6, "loadTroops" step 1, "loadFort"
alone where said. All are whole-number divisions: exact. The remake wraps each read address to
16 bits, but no read here needs it in play: the highest, slotSquare's with slot 255 of side 1, is
$EE85, inside the state block.

**The writes back**: writeMoves: the byte U5 + unit = ordinal + 10 × fatigue, then the byte U2 +
unit = op + 64 × moved + 128 × onPatrol. writeOrders: the byte U3 + unit = nation + (128 × carrying
+ 32 × patrol). nationStatus (a nation's status): scratchA = the byte TU + 607 + nation; natStatus =
INT(scratchA ÷ 50); natLow = scratchA − 50 × natStatus.

### The unit's name (L56DA)

Printed where the text cursor is, nothing ending the line:

1. If nation is not 27: scratchA = nation; print name scratchA; print " ".
2. If utype is 7 (a leader): scratchA = 77 + the byte TU + 384 + (unit − 219); if scratchA is above
   101 and not 104, print word scratchA (the champion's name).
3. If utype is not 7: scratchA = ordinal + 20; print word scratchA; then, if race is below 22:
   scratchA = race + 30; print " "; print word scratchA.
4. print " "; scratchA = utype + 8; print word scratchA (the type).

Headless, nothing is printed, but every assignment to scratchA above is made, under the same tests
(so scratchA is left at utype + 8).

### The unit's figures (unitFigures, unitLines)

unitFigures: if utype is below 6 or is 8: row 21, column 35; print "#:"; `num` troops; `cr`. Then
unitLines in every case.

unitLines, the unit's lines 22 and 23:

1. Row 22, column 1; `spc` 39; row 22, column 1.
2. If utype is below 3, or 7, or 8: print "QUALITY:"; `num` quality; print "  ".
3. If utype is neither 6 nor 9: print "FATIGUE:"; `num` fatigue; print "  ".
4. If utype is not 9: print "OP:"; `num` op; print "  "; then, if utype is below 2 or is 8: print
   "FORT:"; `num` fortLevel.
5. Row 23, column 1; `spc` 38; row 23, column 1.
6. If targetY is above maxY or targetX is above maxX: print "NO ATTACK  "; otherwise print
   "ATTACK  " (two spaces at the end of each).
7. If utype is below 2 or above 6: print "ITEM:"; scratchA = item + 142; print word scratchA; print
   " ".
8. If utype is 2, 3, 4 or 6: print "CARRY:"; scratchA = carrying + 6; print word scratchA; print "
   ".
9. If utype is 2: print "PATROL:"; scratchA = patrol + (6 − (1 if patrol is 2, else 0)); print word
   scratchA; print "  ".

No print ends its line but the `cr` in unitFigures. Headless, only the assignments to scratchA are
made.

### The unit panel (enterUnitMenu's)

The bottom lines cleared (`call` 3549); row 21, column 1; the unit's name; the unit's figures
(unitFigures). Used after every selection and by LOAD UNIT?, TRANSFER TO UNIT? and UNLOAD. Headless,
only the name's and the figures' assignments to scratchA are made.

## The map's pieces

### One step away (L50C8)

With a direction dir in scratchB (scratchB = dir + 15): scratchC = 0; scratchA = (the byte scratchB
+ DT) − 1; scratchC = 1; nx = CX + scratchA; scratchA = (the byte scratchB + DT + 8) − 1; scratchC =
1; ny = CY + scratchA; then scratchA = 1 if nx is below 0, nx above maxX, ny below 0 or ny above
maxY, else 0. So scratchC is left
1. Used by the key reader, the step (`movement-steps.md`, step 3) and UNLOAD's NEXT SQUARE.

### The listing (L51FD)

Of the square (nx, ny): `unitsInSquare`(nx, ny). Its list is the listing (D's $0800/$0880); of it:

- stackCount = 0; for each entry in order while stackCount is below 11: scratchA = the entry's slot;
  the byte UN + stackCount = scratchA; stackCount = stackCount + 1. Then scratchA = the slot of
  entry stackCount (the twelfth) if there is one, else 255.
- stackSide = entry 0's side, or 255 when the list is empty.

The bytes from UN + stackCount on are not touched: they keep older listings' slots. **RECON and
LOAD read the listing's own entries** (by index, below stackCount), the others read UN + i. With a
screen or without, the remake makes none of the original's pokes (8, 9) before the routine.

### The terrain (L5274), the zone of control (zocHere), the country (countryAt)

- terrainAt: tile = `tileCode`(nx, ny); terrain = the byte TU + 94 + tile.
- zocHere: `zoneOfControl`(side, nx, ny); scratchB = 1 if its `total` is not 0, else 0. (Only the
  step uses it.)
- countryAt, the country of (nx, ny), with its scratch variables (`movement-steps.md`, step 11,
  gives the test's meaning): scratchB = $E23B + (the byte $E42F + nx) + 255 × (1 if nx is above 39,
  else 0); scratchE = 0; then repeatedly: scratchC = the byte scratchB; scratchB = scratchB + 1;
  scratchG = INT(scratchC ÷ 32); scratchD = scratchC − 32 × scratchG; scratchE = 1 + (scratchE +
  scratchG) + 15 × (1 if scratchD is 30, else 0); if scratchD is 31, country = 27 and countryAt
  ends; otherwise the loop goes on while ny is scratchE or more. After the loop: if scratchD is 30,
  scratchD = 27; country = scratchD.

None of these pokes main memory in the remake (the original pokes 8, 9, 800 and 837 around
DRAW.F's calls: "Where the remake differs from the original").

### The search (L52F5)

`searchUnits` with: originSlot = slot, originSide = side, targetSide = 1 − side, x = CX, y = CY,
budget 99, facing 0, arcTest 128, range = searchReach + 1, defaultHeight 5, stopAtFirst 0 (slot,
side, CX, CY and searchReach as the variables are at the call). The found list = its count, then its
hits' slots in order (D's $0900 and on). scratchG = 1 if the count is above 0, else 0. The original
pokes 813, 815, 816, 817, 819, 823, 843, 842, 838, 839 and 846 first; the remake none.

D searches three times: patrolNearby (a fleet next to an enemy patrol: range 2, side as it is), ITEM
(range 5) and LOAD (range 2), the last two with side turned to the other side around the call (so
that targetSide is the moving side itself) and slot 255 (so the origin is CX, CY).

### Removing and placing a unit

- **Remove** slot k of side d, (x, y) given for the display (CALL 3474): read the slot's position
  (ux, uy) first; `removeUnit`(d, k); then, with a screen: main memory 8 = x, 9 = y, 251 = d, 235 =
  k; the map display's `changedSquare(ux, uy)`.
- **Place** slot k of side d at (x, y) (CALL 3471): read whether the slot's position is (255, 255)
  first ("free"); `placeUnit`(d, k, x, y); then, with a screen: main memory 8 = x, 9 = y, 251 = d,
  235 = k; and, if it was free and y is at most maxY and x at most maxX, the map display's
  `changedSquare()` (no arguments).
- removeHere is "remove slot `slot` of side `side`, (CX, CY) given". placeHere is "place slot `slot`
  of side `side` at (CX, CY)", then unitLines (the unit's lines).
- **Move one square** is the step's: `movement-steps.md`, "Paying for the step", item 8.

### The other helpers

- **cantPutDown** (can a ground unit be put down at (nx, ny)?): terrainAt; scratchA = 1 if terrain
  is 3, 7, 10, 11 or 12, or above 18, else 0; then mountainNation; then, if terrain is 3 and
  scratchB is 1, scratchA = 0.
- **mountainNation**: scratchB = 1 if nation is 0, 5, 6, 21 or 24 (the mountain nations), else 0.
- **baseline** (the move's baseline, for ABORT): for k = 0 to 9, the byte TU + 6 + k = the byte MG +
  unit + 255 × k; then previousX = CX, previousY = CY, moveStartX = CX, moveStartY = CY,
  lastDirection = 0, progressX = CX, progressY = CY, stepsSinceCheck = 0, stepsTaken = 0, stopValue
  = 0.
- **restore** (ABORT's restore): for k = 0 to 9, the byte MG + unit + 255 × k = the byte TU + 6 + k;
  load the unit (L53FB); fatigue = fatigue + 1 if fatigue is below 24; writeMoves; CX = moveStartX,
  CY = moveStartY.
- **cargoList** (the transport's cargo): cargoBig = 0, cargoCount = 0; if carrying is 0, nothing
  more. Otherwise, for unit = 0 to 254: loadOrders; if carrying is not 0 and the byte U8 + unit is
  selectedUnit: loadType, and if utype is below 2 or above 6: the byte TU + 252 + cargoCount = unit;
  cargoBig = cargoBig + 1 if utype is below 2 or is 8; cargoCount = cargoCount + 1. After the loop:
  unit = selectedUnit; loadOrders; loadType.
- **distanceToDestination**: scratchA = |CX − destX|, scratchB = |CY − destY|, squaresAway = the
  larger (scratchA unless scratchA is below scratchB). **distanceToCheckpoint**: the same with
  progressX, progressY.
- **directionTowards** (AUTO MOVE's direction towards (destX, destY)): distanceToDestination. If
  squaresAway is 1: distanceToDestination again; scratchC = 1 if destY is above CY, else 0; if
  scratchA is 0, wantedDirection = 1 + 4 × scratchC (N or S), done; if scratchB is 0,
  wantedDirection = 3 + 4 × (1 if destX is below CX, else 0) (E or W), done. If squaresAway is not
  1: scratchC as above; if scratchB is above 2 × scratchA, wantedDirection = 1 + 4 × scratchC, done;
  if scratchA is above 2 × scratchB, wantedDirection = 3 + 4 × (1 if destX is below CX, else 0),
  done. Then (both cases) wantedDirection = 8 − 2 × scratchC, and if destX is above CX,
  wantedDirection = 2 + 2 × scratchC (the diagonals: NW or SW, NE or SE).
- **stacking** (stacking at (nx, ny) for the unit selectedUnit): `movement-steps.md`, step 7 and
  "What a step attempt leaves in D's variables". It uses the listing (stackCount, stackSide, UN + i)
  as the last listing left it, and leaves bigCount, flierCount, fleetCount, limitsBroken (0, 1 or 2:
  the limits broken), scratchF, fleetWater, tile, terrain, and, when stackCount is not 0, unit =
  selectedUnit, utype and owner the mover's, slot = uslot. Outside the step D uses it at the stop
  check (L850C) and UNLOAD.
- **patrolNearby** (a fleet next to an enemy patrol; `movement-steps.md`, the fleet item of "The
  step: D's order with the phase's stops"): searchReach = 1; the search; if nothing is found, done
  (scratchG 0). Otherwise scratchG = 0; scratchC = the count; for stackCount = 0 to scratchC − 1:
  slot = the found list's hit number stackCount + 1 (from 1); unit = the byte slot + SL + 180 × (1 −
  side); loadOrders; loadType; if utype is 2 and patrol is 1, scratchG = 1. After the loop
  stackCount = scratchC. Then unit = selectedUnit; slot = the byte unit + U7; loadOrders; loadType.
  **stackCount is left at the number of enemy units found**, not the listing's count (NO ATTACK
  reads it: below).
- **freeSlot** (the side's first free slot): for slot = 0 to 179 − 20 × side: slotSquare (gslot, CX,
  CY: the slot's position); if CX is 255: scratchB = slot, slot = 199 (which ends the loop at the
  NEXT). Then slot = scratchB. **CX, CY and gslot are left at the free slot's** (CX 255), or, with
  no free slot, at the last slot tried (179 − 20 × side), with slot = scratchB as it was (UNLOAD,
  below). It tells whether a free slot was found (the remake's, for the `unload-full` fix).
- **closeCargoList** (the cargo list closed up): scratchB = 0; for k = 0 to 9: scratchC = the byte
  TU + 252 + k; if scratchC is below 255: the byte TU + 252 + scratchB = scratchC, scratchB =
  scratchB + 1. The bytes from TU + 252 + scratchB on are left as they were. (The original counts k
  in scratchA; the remake leaves scratchA as it was, and the next load sets it before anything
  reads it.)

## The main menu, and the cursor's commands

### The main menu (resetMainMenu, showMainMenu)

- **resetMainMenu**: menuChoice = 0 (CURSOR selected); then showMainMenu.
- **showMainMenu**: the heading; scratchE = 23 (nothing reads it before it is set again); then the
  menu pattern:

| | |
|---|---|
| Title | `'MOVEMENT'` |
| Items | MENU.DAT texts 0 to 6: CURSOR, GET, RECON, LAST, QUAD, MAP, MENU |
| Item i drawn | row 23, column 1 + (0, 7, 11, 17, 22, 27, 31 for i = 0 to 6); print MENU.DAT text i; `normal` |
| Row length, items, selection | 7, 7, menuChoice |
| After the items | the bottom line (L5A35) |

- **mainMenuKeys**, the main menu's keys alone: the pattern's steps 3 and 4 (with the main menu's
  values), without drawing it first. Reached only from GET on an enemy stack (below).
- **After space** (L7EF9): moveChoice = 0; then by menuChoice: 0 CURSOR, 1 GET, 2 RECON, 3 LAST, 4
  QUAD, 5 MAP, 6 MENU.

**Where D comes back to the main menu.** Three ways, which differ in what is drawn and selected:

| Way | Drawn | Selected | Reached from |
|---|---|---|---|
| resetMainMenu | the heading, the items, the bottom line | CURSOR (menuChoice = 0) | D's start; GET's EXIT; COMMENCE COMBAT? NO; COMBAT after the last turn |
| showMainMenu | the same | menuChoice as it is: GET (1), after CURSOR | CURSOR's end |
| cursorHeading | the heading, the bottom line, then CURSOR at once (no menu) | (CURSOR's end then selects GET) | RECON, LAST, QUAD, MENU's MENU, a move's end by EXIT or the stop check, TARGET, TARGET ALL, NO ATTACK, AUTO MOVE's end, GET's empty square (cursorCommand: CURSOR alone) |

### CURSOR (cursorHeading, cursorCommand)

- **cursorHeading**: the heading; the bottom line (L5A35); then cursorCommand.
- **cursorCommand**: the prompt with "MOVE CURSOR"; mode 1; the key reader with `{ kind: 'cursor',
  prompt: 'MOVE CURSOR', x: CX, y: CY }` (x and y follow the cursor at each yield: the key reader).
  Each direction key moves the cursor one square (the key reader's mode 1: the display's step, CX
  and CY, the bottom line), unless it would leave the map. On space: menuChoice = 1; the bottom
  lines cleared (`call` 3549); then showMainMenu (the main menu, drawn, GET selected).

### GET (L7F41)

1. The listing of (nx, ny). (nx, ny is the cursor's square: the bottom line, drawn with the menu,
   set it, and the menu's keys change neither.)
2. stackCount 0: to cursorCommand (CURSOR, without the heading).
3. stackSide is not side, and turn is at most the byte TU+3 (the last turn): to mainMenuKeys (the
   main menu's keys, GET still selected, nothing drawn). After the last turn, GET takes the other
   side's stack too, and side becomes that side (the list's step 2, or the selection's side =
   stackSide), until a later GET or selection sets it again or D starts again.
4. stackCount 1: to selectUnit (a unit selected: UN+0 holds its slot).
5. **The unit list** (two or more units):
   1. The box screen (headless: `drawBox`).
   2. side = stackSide; scratchD = 0.
   3. For scratchG = 0 to stackCount (stackCount + 1 lines): if scratchG is scratchD, `inverse`;
      then the list's line scratchG (below). scratchG is left at stackCount + 1.
   4. **The keys** (L7FB8), again and again: mode 99; drawnItem = scratchD; the key reader with
      `{ kind: 'menu', title: 'UNITS', options, selected: scratchD }`, where options is "UNIT 1",
      "UNIT 2", … up to "UNIT n" (n = stackCount), then "EXIT", made afresh each time.
      - Space: the list is over (step 6).
      - arrowCode below 3 (any key but ↓, M, ↑ and I): the keys again, nothing drawn.
      - Otherwise scratchD = scratchD + (7 − 2 × arrowCode) (down + 1, up − 1); if scratchD is below
        0, scratchD = stackCount; if it is above stackCount, scratchD = 0. scratchG = drawnItem; the
        line scratchG; scratchG = scratchD; `inverse`; the line scratchG. Then the keys again.
   5. **The list's line scratchG** (L803E): if scratchG is below stackCount: slot = the byte UN +
      scratchG; unit = the byte slot + SL + 180 × side; load the unit (loadUnit: every field, CX and
      CY too). Then: row 2 + 2 × scratchG, column 3; `num` scratchG + 1; print ")"; `normal`; row 2
      + 2 × scratchG, column 7; then, if scratchG is stackCount: print "EXIT" and `cr`; otherwise
      the unit's name (unitName). The loads are made headless too.
   6. **After space** (L80CF): if scratchD is stackCount (EXIT): the map screen afresh, then
      resetMainMenu. Otherwise: the byte UN = the byte UN + scratchD (the chosen unit's slot becomes
      the listing's first); the map screen afresh; then selectUnit.

### RECON (L8C19)

1. The listing of (nx, ny) (the cursor's square, as for GET).
2. If stackCount is 0 or stackSide is side: to cursorHeading, nothing else.
3. scratchD = 1; for scratchG = 1 to stackCount: slot = the slot of the listing's entry scratchG −
   1; unit = the byte slot + SL + 180 × stackSide; loadTroops (troops, quality, item, and scratchA,
   scratchB, scratchC); scratchD = troops + scratchD. (So scratchD is 1 plus the listed units'
   troops: at most 11 units.) scratchG is left at stackCount (the remake; the original's loop
   leaves stackCount + 1: never read).
4. The bottom lines cleared (`call` 3549); row 22, column 1.
5. **The draw.** When `ctx.rndKey` is given: `rndKey('recon', the byte TU, side, nx, ny)`. Then one
   draw of `ctx.rnd`, r.
6. scratchA = 70 + r × (256 ÷ 4): in the FAC, 256 ÷ 4 (64), times r, plus 70, then stored (rounded).
   troops = INT(scratchD × (scratchA ÷ 100)): in the FAC, scratchA ÷ 100, times scratchD, INT, then
   stored. (`fac`: 4 into the FAC, 256 divided by it, times r, 70 added, stored; then 100 into the
   FAC, scratchA divided by it, times scratchD, INT, stored.) troops is a whole number, from 70% to
   just under 134% of scratchD.
7. `say` "ENEMY STRENGTH: " followed by troops as a whole number (for example "ENEMY STRENGTH:
   1234"), when `ctx.say` is given.
8. print "ENEMY STRENGTH: "; `num` troops; `cr`; row 24, column 1.
9. PRESS <SPACE> with the screen `'enemy strength'` (one draw already made; none at the wait).
10. To cursorHeading.

RECON works on any square with enemy units, with no range limit. Its draw is made with or without
a screen, in comparison mode too (from the `'recon'` stream).

### LAST (L836F)

CX = the byte TU+16, CY = the byte TU+17; the window centred; to cursorHeading. TU+16 and TU+17 are
set at D's start (not after the map view) and at every selection (selectUnit: the selected unit's
square as listed).

### QUAD (L80FA)

1. The bottom lines cleared (`call` 3549); row 21, column 13; `inverse`; print "QUADRANT MAP";
   `cr`; `normal`.
2. scratchD = 4; then the menu pattern:

| | |
|---|---|
| Title | `'QUADRANT MAP'` |
| Items | the texts "1" to "9" |
| Item i drawn | scratchG = i; scratchA = INT(i ÷ 3); scratchB = i − 3 × scratchA; row 22 + scratchA, column 13 + 6 × scratchB; `num` i + 1; `normal` |
| Row length, items, selection | 3, 9, scratchD |

3. After space: scratchA = INT(scratchD ÷ 3); scratchB = scratchD − 3 × scratchA; CX = 14 + 20 ×
   scratchB; CY = 12 + 9 × scratchA + 6 × (1 if scratchA is 2, else 0). So the columns are 14, 34,
   54 and the rows 12, 21,
   36. Then the window centred; the bottom lines cleared (`call` 3549); to cursorHeading.

The item drawings set scratchG, scratchA and scratchB with or without a screen (the remake sets
them in its drawing whether or not it draws); the keys' step sets scratchB to 3 again before each
wait.

### MAP (L4F72)

D's exit 0: "D's start, its exits, and what it leaves". The cursor's square goes to TU+6 and TU+7,
and D starts again from there.

## MENU: COMBAT, SAVE, MENU, DELAY

### MENU (startMenu, menuScreen)

- **startMenu**: menuChoice = 0; row 23, column 1; `spc` 37; then menuScreen.
- **menuScreen**: the heading; then the menu pattern:

| | |
|---|---|
| Title | `'MENU'` |
| Items | MENU.DAT texts 7 to 10: COMBAT, SAVE, MENU, DELAY |
| Item i drawn | row 23, column 1 + (0, 8, 14, 20 for i = 0 to 3); print MENU.DAT text i + 7; if i is 3: print "("; `num` the byte UN+30; print ")"; then `normal` |
| Row length, items, selection | 4, 4, menuChoice |
| After the items | the bottom line (L5A35) |

- After space, by menuChoice: 0 COMBAT (L8A76), 1 SAVE (D's exit 7), 2 MENU (to cursorHeading: back
  to the cursor), 3 DELAY (changeDelay).

### DELAY (L838D)

scratchA = 1 + the byte UN+30; if scratchA is above 9, scratchA = 1; the byte UN+30 = scratchA; then
menuScreen (MENU drawn again, DELAY still selected, showing the new value). UN+30 is the delay of
every message pause ("The screen's pieces").

### COMBAT and COMMENCE COMBAT? (L8A76)

1. If turn is above the byte TU+3 (after the last turn): to resetMainMenu, nothing else. (Playing on
   past the last turn, `docs/rules/turn.md`, raises TU+3.)
2. The bottom lines cleared (`call` 3549); `inverse`; row 22, column 8; print "COMMENCE COMBAT?";
   `normal`; print " ".
3. menuChoice = 0; the menu pattern, **every item drawn again after an arrow**:

| | |
|---|---|
| Title | `'COMMENCE COMBAT?'` |
| Items | MENU.DAT texts 19 and 20: NO, YES |
| Item i drawn | row 22, column 25 + 3 × i; print MENU.DAT text 19 + i; `normal` |
| Row length, items, selection | 2, 2, menuChoice |

4. NO (menuChoice 0): to resetMainMenu. YES: D's exit 10 (main memory 9 = 10 with a screen; the byte
   UN = 1).

## A unit selected, and its menu

### The selection (L83C1)

Reached from GET (one unit, or the list), NEXT and AUTO MOVE. The listing is of the unit's square,
and UN+0 holds the unit's slot.

1. The byte TU+16 = nx, the byte TU+17 = ny (LAST's square: the square listed).
2. stopValue = 0; slot = the byte UN; side = stackSide; unit = the byte slot + SL + 180 × side; load
   the unit (L53FB); menuChoice = 0; selectedUnit = unit.
3. **A fleet next to an enemy patrol.** If utype is 2: patrolNearby; if scratchG is then 1: patrol =
   2, and writeOrders (the byte U3 + unit = nation + 128 × carrying + 32 × patrol). The fleet can't
   move this turn (the step's patrol test, `movement-steps.md`).
4. **findMovementClass**: if stopValue is 0: baseline (the move's baseline: TU+6 to TU+15 and the
   move's variables). Then mclass = 2 × (1 if utype is 2) + (1 if utype is 3 to 6) + 3 × (1 if utype
   is 9) (`movement-steps.md`, "The movement class").
5. **reloadUnit**: selectedUnit = unit; slotSquare (gslot, CX, CY: the unit's square); the window
   centred.
6. **enterUnitMenu**: the unit panel. Then, if moveChoice is 3 (auto-moving): to autoDirection (the
   next step, MOVE below). Otherwise: the unit menu.

findMovementClass, reloadUnit and enterUnitMenu are also reached on their own (the write table lists
from where); each runs to the end of this list from where it starts.

### The unit menu (L87B9)

1. The bottom line cleared.
2. messageText, the items shown (Y) and not (N), by utype:

| utype | messageText | Items |
|---|---|---|
| below 2, or 7, 8, 9 | YYYYYNN | MOVE EXIT ATTACK NEXT ITEM |
| 2 (fleet) | YYYYNYY | MOVE EXIT ATTACK NEXT (UN)LOAD PATROL |
| 3, 4 (pegasus, griffon), 6 (citadel) | YYYYNYN | MOVE EXIT ATTACK NEXT (UN)LOAD |
| 5 (dragon) | YYYYNNN | MOVE EXIT ATTACK NEXT |

3. **Drawn** (L883C): row 24, column 1; scratchA = 0; for i = 1 to 7: if the i-th letter of
   messageText is N, nothing; otherwise: if scratchA is menuChoice, `inverse` and scratchD = i;
   print MENU.DAT text i + 11; `normal`; print " "; scratchA = scratchA + 1. (The items follow each
   other on row 24, each with one space after it.)
4. **The keys**: mode 0; scratchB = scratchA; scratchC = scratchA; selectedItem = menuChoice; the
   key reader with `{ kind: 'menu', title: 'UNIT', options, selected: menuChoice }`, options the
   shown items' texts in order; menuChoice = selectedItem. On any key but space (an arrow): back to
   step 3, the whole menu drawn again (from row 24, column 1).
5. **On space**: destX = CX, destY = CY (the unit's square: AUTO MOVE's and ATTACK's reference);
   then by scratchD, the chosen item's number among all seven (set at the last drawing): 1 MOVE
   (L85B6), 2 EXIT (startStopCheck), 3 ATTACK (selectTarget), 4 NEXT (startNext), 5 ITEM
   (startItem), 6 (UN)LOAD (startTransportMenu), 7 PATROL (togglePatrol).

menuChoice, the item selected on entry, is set by the place that came to the menu: 0 (MOVE) after a
selection, ABORT, a load, a transfer or the transport's EXIT; 1 (EXIT) after PATROL, ATTACK's EXIT,
an illegal target, MOVE's EXIT, and ITEM with nothing to give. (scratchD is always set at the
drawing, since menuChoice is always below the number of items shown. The original's jump has no
target for any other scratchD, and the remake would then go on to its unitMenuFallback:
menuChoice = 1, then enterUnitMenu (the original's unitMenuFallback clears the bottom line instead).
Never reached.)

## MOVE

### The move's start (startMove, prepareMove)

1. **startMove** (MOVE chosen): moveStartX = CX, moveStartY = CY (the move's start, which ABORT
   returns to).
2. **prepareMove** (also ABORT 1 SQ's way back): natLow = 0; moveCost = 0; paid = 0 (the
   `abort-refund` fix's value, below: not the original's); moveChoice = 0; distanceLeft = 5; the
   bottom line (bottomLine: nx, ny = CX, CY, the unit's square, and its terrain); if terrain is 12
   (the Maelstrom): to findMovementClass (the baseline reset if stopValue is 0, mclass, the window
   centred, the panel, the unit menu with menuChoice as it was). Any unit standing on the Maelstrom
   gets no direction wait.

### The direction (waitDirection, autoDirection)

3. **waitDirection**: if moveChoice is 0 (by hand): mode 2; the key reader with `{ kind:
   'direction', x: CX, y: CY }` (CX, CY do not change while it waits); wantedDirection = KY. If KY
   is 32 (space): destX = CX, destY = CY (where the unit stopped: AUTO MOVE's destination); to
   moveMenu. Otherwise on to autoDirection with the direction (the key reader has also left nx, ny
   on that square, scratchA 0, scratchC 1 and scratchB = KY + 15). Any other key, and a direction
   whose square is off the map, is ignored by the key reader: the wait again, nothing drawn, CX and
   CY unchanged, but KY, scratchB and (for an off-map direction) nx, ny, scratchA and scratchC left
   as "The key reader" says.
4. **autoDirection**: if moveChoice is 3 (auto-moving): directionTowards (wantedDirection, the
   direction towards (destX, destY), and squaresAway, the distance there); distanceLeft =
   squaresAway; if squaresAway is 0 or op is 0: to moveMenu.
5. **setStepKey**: refusedTries = 0; KY = wantedDirection; the step.

### The step (makeStep)

The step in direction KY from (CX, CY) is `movement-steps.md`'s: "What the phase does around the
rule" gives D's order with the rule's tests (`stepRule`, with the mover's values from D's
variables), the listing every attempt makes, the phase's own stops (a fleet with patrol 2; a fleet
next to an enemy patrol; distanceLeft 1), paying for an allowed step (the `'move'` key, the fatigue
roll, the unit's bytes, its orders cleared, the move on the map with its pokes and, auto-moving, its
pause of 750,000 cycles, the fort cleared), AUTO MOVE's progress check, the unit's lines and the
bottom line drawn again, and the Maelstrom's stop; and "What a step attempt leaves in D's variables"
what every attempt leaves. The step ends one of three ways:

| End | Goes to |
|---|---|
| refused (any of the rule's tests, or distanceLeft 1 with a stop value of 1) | refusedStep, below |
| stopped: the patrol stops; auto-moving, too little progress or too many steps; a fleet into the Maelstrom | moveMenu |
| made | waitDirection: by hand the next direction wait; auto-moving (moveChoice 3) straight on to autoDirection |

### A refused step (L8946)

1. If moveChoice is 0 (by hand): to waitDirection, the direction wait again. Nothing is drawn; the
   attempt's writes (the listing's UN bytes, the variables) stay.
2. Auto-moving: refusedTries = refusedTries + 1. If refusedTries is above 4, or distanceLeft is 1,
   or moveChoice is not 3: to moveMenu (the unit gives up).
3. Otherwise the next direction to try: scratchA = refusedTries − 2 × INT(refusedTries ÷ 2);
   scratchB = INT((refusedTries + 1) ÷ 2); KY = wantedDirection + scratchB × (2 × scratchA − 1); if
   KY is above 8, KY = KY − 8; if KY is below 1, KY = 8 + KY. So tries 1 to 4 are wantedDirection +
   1, − 1, + 2, − 2, wrapped to 1 to 8.
4. scratchA = (KY − 4) × (1 if KY is above 4, else 0) + (KY + 4) × (1 if KY is below 5, else 0) (the
   opposite direction). If scratchA is lastDirection (the direction is straight back along the last
   step): step 2 again (the next try). Otherwise the step with KY, straight in (makeStep, not
   setStepKey: refusedTries keeps its count; wantedDirection is not changed, so the tries are all
   around the first direction).

## After a move: the MOVE menu, the stop check and AUTO MOVE

### The MOVE menu (L866C)

1. If stopValue is 1 (the unit is where it can't stop): to startStopCheck (EXIT: the stop check,
   below), with no menu.
2. Otherwise (stopValue 0, or 2: both stacking limits broken, which the step lets pass): the bottom
   line cleared; then the menu pattern:

| | |
|---|---|
| Title | `'MOVE'` |
| Items | MENU.DAT texts 27 to 30 − stopValue: EXIT, ABORT, ABORT 1 SQ, AUTO MOVE (4 − stopValue of them: all four, or EXIT and ABORT when stopValue is 2) |
| Item i drawn | row 24, column 1 + (0, 6, 13, 25 for i = 0 to 3); print MENU.DAT text i + 27; `normal` |
| Row length, items, selection | 4 − stopValue, 4 − stopValue, moveChoice |

   The selection starts at moveChoice: 0 (EXIT) by hand, 3 (AUTO MOVE) when an automatic move ended.
   With stopValue 2 and moveChoice 3 no item is inverted at first, and the keys work from 3 (row
   length and count 2): left gives 0 (2, then 2 − 2), right 4 then 2 (one subtraction only), up 1,
   down 5 then 3. The item drawings take i as it is (the columns and texts above for i up to 3), so
   an arrow then redraws item 3 normally and the new item inverted; space then chooses by the new
   value (2 ABORT 1 SQ, 1 ABORT, 3 AUTO MOVE). Never reached in play (stopValue 2 is never reached:
   "How often").
3. **After space** (L8749): the square (destX, destY) drawn plain (CALL 3531, with a screen only).
   destX, destY is where the move stopped when space ended it by hand (the cursor taken off there);
   when it ended otherwise it is the square the unit menu was left from (MOVE's space), or,
   auto-moving, the auto move's destination: then the cursor at (CX, CY) stays unless that is the
   same square. menuChoice = 1; then by moveChoice: 0 EXIT (findMovementClass), 1 ABORT (abortMove),
   2 ABORT 1 SQ (abortOneSquare), 3 AUTO MOVE (startAutoMove).

### EXIT (from the MOVE menu)

To findMovementClass: if stopValue is 0, baseline (the move is kept: ABORT now returns here);
mclass; reloadUnit (selectedUnit, slotSquare, the window centred); the panel; the unit menu with
EXIT selected (menuChoice 1). With stopValue 2 no baseline is set, and a later ABORT still returns
to the move's start.

### ABORT (L84C2)

1. removeHere: remove slot `slot` of side `side`, (CX, CY) given.
2. restore: the unit's ten bytes back from TU+6 to TU+15; the unit loaded; fatigue + 1 (below 24
   only); writeMoves (U5, U2 written); CX = moveStartX, CY = moveStartY.
3. placeHere: place slot `slot` of side `side` at (CX, CY); unitLines.
4. baseline (a new baseline: TU+6 to TU+15 from the unit's bytes as they now are, the restored ones
   with the added fatigue in U5, so a second ABORT adds another point).
5. The window centred; menuChoice = 0; to enterUnitMenu (the panel; moveChoice is not 3, so the unit
   menu, MOVE selected).

The restored bytes are all ten (MG to U9): U2 (op, moved), U3 (the patrol state), U4 (the fort
level), U5, U7 (the slot) and U8, U9 (the orders) among them, so everything the move changed comes
back; then one point of fatigue is added, whatever the unit's type (wizards and citadels too). ABORT
also follows a failed stop check (below), with moveChoice = 0.

### ABORT 1 SQ (L84DA)

1. removeHere (remove, (CX, CY) given).
2. CX = previousX, CY = previousY (the square before the last step made; baseline's CX, CY when no
   step was made since).
3. **The OP given back.** With `abort-refund` on (`fixed(ctx, 'abort-refund')`, asked here, at
   every ABORT 1 SQ): op = op + paid, what the last step made took from op (below). With it off
   (the original): op = op + moveCost: the last cost the step worked out, even for a step then
   refused at its cost test (`movement-steps.md`, "moveCost"), and even for a wizard, which paid
   nothing. moveCost is 0 after MOVE's start (L85C2) until a step sets it. op is not limited: a
   unit that steps, is refused a dearer step and takes the first back gains the difference, and a
   wizard that steps and takes the step back again and again gains moveCost each time, so op can
   pass 63.
4. writeMoves (U5 and U2 written: fatigue is not given back; moved as it is, 1 once a step was
   made). The byte U2 + unit is the low byte of op + moved × 64 + onPatrol × 128 (that sum modulo
   256), as the original stores it: op past 63 spills into moved's and onPatrol's bits, and past 255
   it wraps. With `abort-refund` on op never passes what the unit had, so the sum is the plain one.
5. placeHere (place at (CX, CY); unitLines); the cursor drawn. **paid** (the `abort-refund` fix's
own value, kept by D and not in the original's memory, so nothing else reads it): 0 at prepareMove
(MOVE's start, and ABORT 1 SQ's way back); at each step made, when the step pays
(`movement-steps.md`, "Paying", item 4), what op lost: moveCost, or 0 for a wizard (utype 9). A step
refused, at any test, leaves it as it was. So ABORT 1 SQ gives back the cost of the step it takes
back, and nothing more: nothing for a wizard, and nothing at a second ABORT 1 SQ at once.

6. To prepareMove: the move goes on from there (moveStartX, moveStartY, the move's start,
   unchanged). previousX, previousY are not changed, so a second ABORT 1 SQ at once puts the unit
   back on the same square and gives back moveCost, which prepareMove has set to 0.

### The stop check (startStopCheck, stopCheck)

Reached from EXIT in the unit menu (startStopCheck: menuChoice = 1), from moveMenu with stopValue 1
(the same), from NEXT (menuChoice = 2) and from AUTO MOVE (menuChoice = 3).

1. nx = CX, ny = CY; the listing.
2. If stackCount is above 10: the message "ILLEGAL STACKING!!" (step 5).
3. Otherwise stacking (with selectedUnit, the unit itself, among the listed units and skipped). If
   limitsBroken is 1, or limitsBroken is above 1 and `fixed(ctx, 'stack-limits')` (asked only then):
   "ILLEGAL STACKING!!". Otherwise, if utype is 9, 3, 4 or 5 and terrain (stacking's, of (nx, ny))
   is 10, 11 or 12: "ILLEGAL TERRAIN!!".
4. No message: by menuChoice: 1 to cursorHeading (the cursor; the unit is done with), 2 to NEXT's
   search (L8B6B), 3 to AUTO MOVE's next unit (endAutoMove). (Any other menuChoice would go on to
   the message "ILLEGAL STACKING!!", as the original's jump falls through; never reached.)
5. **A message**: messageText = the message; `say` it; the message (bottom line cleared, inverse,
   the text, the message pause, bottom line cleared); moveChoice = 0; to ABORT (L84C2).

**`stack-limits`** (rules): with it off, a square over both limits at once (limitsBroken 2) passes
the check, as the original; with it on, it is refused. The step itself is the same either way
(`movement-steps.md`, "What cantStop means"). A citadel (utype 6) over sea passes step 3: the step
marks it as unable to stop there (stopValue 1), but the check, which tests only types 3, 4, 5 and 9
for terrain, lets it stay, and the move ends there.

### AUTO MOVE (startAutoMove, endAutoMove)

AUTO MOVE sends every other unit of the move's starting square, one by one, towards the square
where the first one stopped (destX, destY: set when space ended its move by hand; if its move
ended otherwise, the square the unit menu was left from, its start, so each unit there arrives at
once).

1. **startAutoMove**: menuChoice = 3; the stop check for the unit just moved (a message aborts it,
   and the auto move ends there with that unit's menu).
2. **endAutoMove**: nx = moveStartX, ny = moveStartY (the move's start); the listing. If stackCount
   is above 0: to selectUnit, the selection of the listing's first unit, whichever it is: a unit
   that auto-moved and could not leave the square is chosen again, and AUTO MOVE then never gets
   past it (TU+16, TU+17 = the start square; its own baseline by baseline, since stopValue is 0, so
   moveStartX, moveStartY stay the starting square). moveChoice is still 3, so enterUnitMenu goes
   straight to autoDirection: no unit menu, no direction wait.
3. If the starting square is empty: CX = moveStartX, CY = moveStartY; the window centred; to
   cursorHeading.

Each unit auto-moves step by step (autoDirection to the step and back to waitDirection, which skips
the wait while moveChoice is 3) until a stop: arriving (squaresAway 0), no OP left, a refused step
with no other try, too little progress (less than 2 squares in 4 steps) or more than 63 steps
(`movement-steps.md`, paying item 14), a patrol stop, or the Maelstrom. Then moveMenu: with
stopValue 1, the stop check (if the unit may stay after all, to cursorHeading, which ends the auto
move; if not, the message and ABORT, and that unit's menu); otherwise **the MOVE menu, with AUTO
MOVE selected**: the player presses space to send the next unit, or chooses otherwise.

## NEXT and PATROL

### NEXT (startNext, findNextUnit)

1. menuChoice = 2; the stop check (above). If it fails: the message and ABORT; NEXT goes no further.
2. **The search** (L8B6B), from `unit` (the selected unit: the stop check's stacking left it so)
   onwards, again and again: unit = unit + 1; if it is above 254, unit = 0; slot = the byte U7 +
   unit; if slot is 255, next. If CX is below 255: the square drawn plain at (CX, CY). loadType; if
   owner is not side, next. slotSquare (CX, CY: the slot's position); if CX is 255, next. Otherwise
   the unit is found. (So the square drawn plain is the selected unit's at first, then that of the
   last of side's units examined, drawn again for every unit with a slot until one is found. Unit
   255 is never examined.)
3. Load the unit; nx = CX, ny = CY; the byte UN = slot; the window centred; to selectUnit (with the
   stop check's listing: stackSide the moving side, which the selection sets as side).

### PATROL (L8927)

loadOrders (the selected unit's U3 and U4); patrol = |1 − patrol| (0 and 1 swap; 2, stopped by an
enemy patrol, becomes 1); writeOrders (U3 written); menuChoice = 1; to enterUnitMenu (the panel, the
unit menu with EXIT selected).

## ATTACK: the attack orders

### SELECT TARGET (L6B92) and the ATTACK menu (attackMenu)

1. The prompt with "SELECT TARGET"; the bottom line (L5A35); mode 1; the key reader with
   `{ kind: 'cursor', prompt: 'SELECT TARGET', x: CX, y: CY }`, the cursor moving as in CURSOR.
   On space: menuChoice = 1.
2. Row 23, column 1; `spc` 39; then the menu pattern:

| | |
|---|---|
| Title | `'ATTACK'` |
| Items | MENU.DAT texts 21 to 24: TARGET, TARGET ALL, NO ATTACK, EXIT |
| Item i drawn | row 23, column 1 + (0, 8, 20, 31 for i = 0 to 3); print MENU.DAT text i + 21; `normal` |
| Row length, items, selection | 4, 4, menuChoice (TARGET ALL first) |
| After the items | the bottom line (L5A35) |

3. After space (L6B17): the square drawn plain at (CX, CY) (the target square, under the cursor);
   then by menuChoice: 0 TARGET and 1 TARGET ALL to setTarget, 2 NO ATTACK to noAttack, 3 EXIT to
   exitAttack.

### TARGET and TARGET ALL (L6BB4)

1. nx = CX, ny = CY (the cursor's square); the listing; distanceToDestination (squaresAway = the
   distance from (CX, CY) to (destX, destY), the unit's square as the unit menu left it).
2. **ILLEGAL TARGET** if stackCount is 0, or stackCount is above 0 and stackSide is side, or
   squaresAway is above 1: `say` "ILLEGAL TARGET!!"; the message "ILLEGAL TARGET!!"; to exitAttack.
   So the target must hold the enemy's units and be next to the unit (diagonals too).
3. scratchD = CX, scratchE = CY (the target).
4. **TARGET** (menuChoice 0): loadTargets (the unit's uslot, targetX, targetY); targetX = nx,
   targetY = ny; the byte U8 + unit = targetX; the byte U9 + unit = targetY; slotSquare (CX, CY back
   to the unit's square); to cursorHeading. The selected unit alone gets the order.
5. **TARGET ALL** (menuChoice 1): slotSquare (CX, CY = the unit's square); nx = CX, ny = CY; the
   listing; if stackCount is 0, to exitAttack; otherwise noAttack, which gives the order (scratchD,
   scratchE) to every unit listed in the attacker's square (at most 11).

### NO ATTACK and the orders' loop (L6C6E)

1. If menuChoice is 2 (NO ATTACK): scratchD = 0, scratchE = 63 (no order: row 63 is off the map).
2. **NO ATTACK with `no-attack-square` on** (`fixed(ctx, 'no-attack-square')`, asked only for NO
   ATTACK): the attacker's square is the position of slot `slot` of side `side` (the bytes UD + 4 ×
   g and UD + 4 × g + 1, g = slot + 180 × side); `unitsInSquare` of that square, all its entries
   (not cut to 11); for each entry in order: u = the byte SL + its slot + 180 × its side; the byte
   U8 + u = 0, then the byte U9 + u = 63. Then unit = selectedUnit; loadTargets; to cursorHeading.
   Nothing else is written: not the UN bytes, stackCount, stackSide or scratchG.
3. **Otherwise** (NO ATTACK with the fix off, and TARGET ALL either way), the loop over the listing
   as it stands: for scratchG = 0 to stackCount − 1, the body running once even when stackCount is 0
   (with scratchG = 0):
   - a = SL + (the byte UN + scratchG) + 180 × stackSide, wrapped to 16 bits.
   - If a is $D000 or above: unit = the byte a; loadTargets; the byte U8 + unit = scratchD, then the
     byte U9 + unit = scratchE.
   - If a is below $D000 (only when stackSide is 255, an empty listing: a = $8D42 + the byte UN +
     scratchG, in every pass, as many passes as stackCount gives, below): **the stray read**
     (`docs/stray-reads.md`, "D: NO ATTACK"). If `ctx.strayRead` is absent, the loop ends there, at
     its first pass, nothing read or written (unit unchanged, scratchG 0). Otherwise unit =
     `ctx.usrRead(a)` when `ctx.usrRead` is given, else `ctx.strayRead(a)`; loadTargets; then, when
     `ctx.strayImpact` is given, `strayImpact('D no attack', changed)` with changed true if the byte
     U8 + unit is not scratchD or the byte U9 + unit is not scratchE (read before the writes); then
     the byte U8 + unit = scratchD and the byte U9 + unit = scratchE. (The intended loop runs no
     pass for an empty square: nothing would change.) `usrRead` alone, without `strayRead`, reads
     nothing.

   After the loop: unit = selectedUnit; loadTargets; to cursorHeading. (The remake leaves
   scratchG at the last pass's value, not stackCount; nothing reads it before cursorHeading's
   heading sets it.)

**Which units NO ATTACK reaches with the fix off**: those of the last listing D made, as
stackCount, stackSide and the bytes UN + i stand (the original's bug; the rules fix
`no-attack-square` lists the attacker's square instead):

- after a selection by GET (a lone unit) or AUTO MOVE, the unit's own square: the intended units;
- after GET's list with a unit other than the first chosen, the unit's square, but UN+0 now holds
  the chosen unit's slot (GET's L80CF): the chosen unit is reached twice (at UN+0 and at its own
  entry) and the square's first unit not at all;
- after NEXT, UN+0 is the new unit's slot, but stackCount, stackSide and UN+1 on are still the
  stop check's listing of the previous unit's square: the new unit, then the previous square's
  other units (stackSide is side);
- after a move (the MOVE menu's EXIT, or ABORT by hand), the last square a step attempt listed:
  the square the unit stepped into, listed before it arrived (when that square was empty,
  stackSide is 255: the stray read above), or the last square a refused attempt listed;
- after a stop check that failed (ILLEGAL STACKING or ILLEGAL TERRAIN, then ABORT), the square the
  stop check listed: where the move had ended;
- after ILLEGAL TARGET, the target square (the enemy's units there get no order: their orders are
  cleared);
- after UNLOAD, the last square it listed (step 4's listing of a square it tried that passed the
  terrain and tunnel tests);
- **stackCount set elsewhere**: patrolNearby, when it found any enemy units, leaves it at their
  number (a fleet selected, or stepping, next to enemy units); ITEM at the number of units its
  search found; LOAD, once it reaches findLoadable, at its found count (for a pegasus or griffon,
  the number of the other units in its own square, which it listed). The loop then runs that many
  passes over UN + 0 onwards, reading bytes of older listings past the last one's end, each looked
  up as a slot of stackSide (with stackSide 255, every pass is the stray read).

TARGET ALL always lists the attacker's square first (step 5), so its loop sees that square.

### EXIT, and after an illegal target (L6D00)

menuChoice = 1; to reloadUnit (selectedUnit = unit; slotSquare, the unit's square; the window
centred; the panel; the unit menu with EXIT selected).

## ITEM

### The givers and their receivers (L79E3)

1. menuChoice = 1; limitsBroken = item. If item is 0, 4 or 14 (nothing it can give): to
   enterUnitMenu (the panel; the unit menu, EXIT selected).
2. searchReach = 4; scratchE = slot; side = 1 − side; slot = 255; the search (range 5 from (CX, CY),
   the unit's square: the moving side's units within DRAW.F's search distance 4, `searchReaches` in
   `docs/rules/map-routines.md`); slot = scratchE; side = 1 − side; stackCount = the found count. If
   stackCount is below 2: to enterUnitMenu.
3. scratchE = 0; scratchG = 1.
4. **Each found unit in turn** (L7A67): slot = the found list's hit scratchG; unit = the byte slot +
   SL + 180 × side; menuChoice = 0; the square drawn plain at (CX, CY) (the giver's square at first,
   then the last candidate's); load the unit (CX, CY its square). If item is not 0, 4 or 14 (it
   holds a transferable item: the giver itself among them), or utype is 2 to 6 (a fleet, pegasus,
   griffon, dragon or citadel): to step 6.
5. **TRANSFER TO UNIT?** (L7AED): the window centred (on the candidate); the unit panel (the
   candidate's); row 24, column 1; `inverse`; print "TRANSFER TO UNIT?"; `normal`; print "  "; then
   the menu pattern:

| | |
|---|---|
| Title | `'TRANSFER TO UNIT?'` |
| Items | MENU.DAT texts 19, 20, 24: NO, YES, EXIT |
| Item i drawn | row 24, column 20 + 5 × i; print MENU.DAT text 19 + i + 3 × (1 if i is 2, else 0); `normal` |
| Row length, items, selection | 3, 3, menuChoice (NO first) |
| The wait's last field | `unit`: the candidate (unit) |

   After space: NO to step 6, YES to the transfer, EXIT to returnToUnit.
6. **The next** (L7D2A): scratchG = scratchG + 1; if it is above stackCount, to returnToUnit;
   otherwise step 4.

### The transfer (L7BE5)

With given = limitsBroken, the giver's item:

1. scratchD = given − 4 × (1 if given is above 4) − 6 × (1 if given is above 10); if scratchD is
   above 3, scratchD = 9. (The transferable part: 1 gnome, 2 orb, 3 medallion, 9 lance.)
2. loadTroops (the receiver's troops, quality, item; scratchB its troops' high bit). The byte U1 +
   unit = scratchD + (128 × scratchB + 15 × quality) + 4 × (1 if item is 4) + (10 × (1 if item is
   14) − 5 × (1 if item is 4 and scratchD is 9) − 9 × (1 if item is 14 and scratchD is 9)).
3. unit = selectedUnit; slot = the byte U7 + unit; load the unit (the giver).
4. scratchD = 4 × (1 if given is 4 to 8) + 14 × (1 if given is 10 to 13) (what the giver keeps);
   loadTroops; the byte U1 + unit = scratchD + (128 × scratchB + 15 × quality); item = scratchD.
5. menuChoice = 0; to reloadUnit (the giver's square centred, its panel, the unit menu, MOVE
   selected).

| Giver's item | Gives | Keeps | A receiver's 0 becomes | 4 (banner) becomes | 14 (armour) becomes |
|---|---|---|---|---|---|
| 1, 2, 3 | 1, 2, 3 | 0 | 1, 2, 3 | 5, 6, 7 | 11, 12, 13 |
| 5, 6, 7 | 1, 2, 3 | 4 | 1, 2, 3 | 5, 6, 7 | 11, 12, 13 |
| 8 | 9 (lance) | 4 | 9 | 8 | 10 |
| 9 | 9 | 0 | 9 | 8 | 10 |
| 10 | 9 | 14 | 9 | 8 | 10 |
| 11, 12, 13 | 1, 2, 3 | 14 | 1, 2, 3 | 5, 6, 7 | 11, 12, 13 |

The banner (4) and the armour (14) never move. The receiver's troops' high bit and its quality are
kept.

### Back to the selected unit (L7D43)

unit = selectedUnit; loadTargets; slot = uslot; load the unit; menuChoice = 0; to reloadUnit. Used
by ITEM, LOAD, UNLOAD and the transport menu's EXIT.

## The transports: DISPLAY UNITS, LOAD, UNLOAD

Fleets (utype 2), pegasi and griffons (3, 4) and citadels (6) carry units. A loaded unit is off the
map: its slot is freed (U7 255), its U3 has bit 7 set, its U8 holds the transport's unit number and
its U9 its map icon less 64 + 17 × side; the transport's U3 has bit 7 set while it carries anything.
The cargo list is the bytes TU+252 to TU+261 (255 for none).

### The transport menu ((UN)LOAD chosen, startTransportMenu)

1. anyLoaded = 0; for i = 0 to 9, the byte TU + 252 + i = 255; sameSquareLoad = 1 if utype is 3 or
   4, else 0; the bottom lines cleared (`call` 3549); transportMoved = moved; transportUnit =
   selectedUnit; cargoList (the cargo list from the units' bytes: cargoCount, cargoBig); menuChoice
   = 0.
2. **transportMenu**: the menu pattern:

| | |
|---|---|
| Title | `'TRANSPORT'` |
| Items | MENU.DAT texts 31 to 34: DISPLAY UNITS, LOAD, UNLOAD, EXIT |
| Item i drawn | row 23, column 1 + (0, 15, 21, 29 for i = 0 to 3); print MENU.DAT text i + 31; `normal` |
| Row length, items, selection | 4, 4, menuChoice |

3. After space (L6EFD):
   - menuChoice 0 or 2 (DISPLAY UNITS, UNLOAD) and (cargoCount is 0 or carrying is 0): messageText =
     "NO UNITS LOADED"; to step 4.
   - Otherwise, menuChoice 1 (LOAD) and cargoCount 10: `say` "MAXIMUM LOAD REACHED"; print "MAXIMUM
     LOAD REACHED" and `cr` (where the menu's last drawing left the text cursor, on row 23); to step
     4.
   - Otherwise by menuChoice: 0 DISPLAY UNITS (L7942), 1 LOAD (startLoad), 2 UNLOAD (startUnload), 3
     EXIT (returnToUnit).
4. **transportMessage**: `say` messageText; the bottom line cleared; `inverse`; print messageText;
   the message pause (`normal`, the delay); the bottom lines cleared (`call` 3549); menuChoice = 0;
   unit = transportUnit; slot = the byte U7 + unit; load the unit; to transportMenu (the menu again,
   DISPLAY UNITS selected). After MAXIMUM LOAD REACHED, messageText is not that message but whatever
   it last held: the unit menu's Y/N list ("YYYYNYY" for a fleet, "YYYYNYN" for the others), or "NO
   UNITS LOADED" if that came earlier in this transport menu. D says and prints it: the original's
   cosmetic bug, kept.

### DISPLAY UNITS (L7942)

1. If cargoCount is not 0: the box screen (headless: `drawBox`); for scratchF = 0 to cargoCount − 1:
   unit = the byte TU + 252 + scratchF; slot = the byte U7 + unit (255); load the unit; row 3 + 2 ×
   scratchF, column 3; `num` scratchF + 1; print ") "; the unit's name. Then scratchF = cargoCount;
   row 3 + 2 × scratchF, column 3; PRESS <SPACE> with the screen `'cargo'`.
2. **redisplayTransport**: menuChoice = 0; unit = transportUnit; loadTargets; slot = uslot; load the
   unit; the map screen afresh; to transportMenu.

### LOAD (L6FFC)

1. messageText = "LOAD"; scratchD = slot; slot = 255; side = 1 − side; searchReach = 1; the search
   (range 2 from (CX, CY), the transport's square: the moving side's units within 1 square, the
   transport among them); side = 1 − side; slot = scratchD. If nothing was found (scratchG 0): to
   step 6.
2. **Pegasi and griffons** (sameSquareLoad 1) take only units in their own square: scratchC = 0;
   slotSquare (CX, CY = the transport's square); nx = CX, ny = CY; the listing; for scratchA = 0 to
   stackCount − 1: scratchB = the slot of the listing's entry scratchA; if scratchB is not slot (the
   transport's), the found list's hit scratchC + 1 = scratchB and scratchC = scratchC + 1. The found
   count = scratchC (the hits after it keep the search's). If scratchC is 0: to step 6.
3. **Which it can take** (L70CF): scratchE = nation (the transport's); scratchF = utype (the
   transport's); stackCount = the found count; scratchD = 0; for scratchG = 0 to stackCount − 1:
   unit = the byte SL + (the found list's hit scratchG + 1) + 180 × side; loadType; then the unit is
   skipped if utype is 2 to 6 (fleets, fliers, dragons, citadels); or, when (scratchF is 6 and
   cargoBig is 3) or (scratchF is not 6 and cargoBig is 1), if utype is below 2 or is 8 (the big
   units: a citadel takes three, the others one); or, when scratchF is 3 or 4, after loadOrders, if
   nation is not scratchE (a pegasus or griffon takes only its own nation's units). Otherwise the
   found list's hit scratchD + 1 = unit (a unit number now, not a slot) and scratchD = scratchD + 1.
   After the loop scratchG = stackCount. If scratchD is 0: to step 6. Otherwise scratchG = 1.
4. **LOAD UNIT?**, each candidate in turn (L71E2): menuChoice = 0; the square drawn plain at (CX,
   CY); unit = the found list's hit scratchG; slot = the byte U7 + unit; load the unit; the window
   centred; the unit panel; row 24, column 1; `inverse`; print "LOAD UNIT?"; `normal`; print " ";
   then the menu pattern, **every item drawn again after an arrow**:

| | |
|---|---|
| Title | `'LOAD UNIT?'` |
| Items | MENU.DAT texts 19, 20, 24: NO, YES, EXIT |
| Item i drawn | row 24, column 13 + 5 × i; print MENU.DAT text 19 + i + 3 × (1 if i is 2, else 0); `normal` |
| Row length, items, selection | 3, 3, menuChoice (NO first) |
| The wait's last field | `unit`: the candidate |

   After space: NO: scratchG = scratchG + 1, back to 1 past scratchD; step 4 again (the candidates
   go round). YES: step 5. EXIT: returnToUnit.
5. **The load** (L7319):
   1. loadTargets (the candidate's); slotSquare (gslot, CX, CY: its square).
   2. The byte U9 + unit = (the byte UD + 4 × gslot + 2) − 64 − 17 × side (its icon).
   3. Remove slot `slot` of side `side`, (CX, CY) given; the square drawn plain at (CX, CY).
   4. The byte U7 + unit = 255; the byte SL + slot + 180 × side = 255; the byte TU + 252 +
      cargoCount = unit; the byte U3 + unit = nation + (128 + 32 × patrol); the byte U8 + unit =
      selectedUnit (the transport).
   5. loadType; cargoBig = cargoBig + 1 if utype is below 2 or is 8.
   6. unit = selectedUnit; slot = the byte U7 + unit; load the unit; the byte U3 + unit = nation +
      (128 + 32 × patrol) (the transport now carries).
   7. anyLoaded = 1; cargoCount = cargoCount + 1; scratchD = scratchD − 1.
   8. unit = transportUnit; loadTargets; slot = uslot; load the unit; baseline (a new baseline:
      ABORT keeps the load); menuChoice = 0.
   9. If cargoCount is 10 or scratchD is 0: to enterUnitMenu (the panel; the unit menu, MOVE
      selected). Otherwise to step 1 (a new search and list, without the units now aboard).
6. **Nothing to load** (L7908): if anyLoaded is not 1 (nothing loaded since the transport menu was
   opened): `say` "CANNOT LOAD!!"; the message "CANNOT LOAD!!" (the original prints "CANNOT ",
   messageText, which is always "LOAD" here, and "!!" in turn; the remake prints the one text,
   which draws the same). Then returnToUnit.

### UNLOAD (L7482)

1. unloadTotal = cargoCount; searchReach = 1; destX = CX, destY = CY (the transport's square); nx =
   CX, ny = CY; terrainAt; fromTerrain = terrain.
2. **Each cargo unit in turn** (L74B7), searchReach from 1 to unloadTotal: menuChoice = 0; the
   square drawn plain at (CX, CY); unit = the byte TU + 251 + searchReach; loadTargets; slot = uslot
   (255); load the unit (its CX, CY come from slot 255's bytes, replaced at once); unloadTry = 0; CX
   = destX, CY = destY; nx = destX, ny = destY; to step 4: **the transport's own square first**, for
   every transport.
3. **The next square** (L7514): if sameSquareLoad is 1, to step 7 (pegasi and griffons unload only
   in their own square). The square drawn plain at (CX, CY); unloadTry = unloadTry + 1; if it is
   above 8, to step 7. scratchB = unloadTry + 15; CX = destX, CY = destY; one step away
   (oneStepAway, direction unloadTry: nx, ny); if off the map, step 3 again.
4. **May the unit go to (nx, ny)?** (L757B) Each failed test goes to step 3:
   - cantPutDown: scratchA 1 (terrain 3 unless the unit's nation is a mountain nation; 7, 10, 11,
     12, or above 18);
   - terrain 15 with fromTerrain neither 5 nor 6, or terrain 5 with fromTerrain neither 15 nor 6
     (the tunnels, from the transport's square);
   - the listing of (nx, ny): stackCount above 0 and stackSide not side, or stackCount exactly 10
     (a square listing 11 passes this test, as in the original);
   - selectedUnit = unit; stacking; selectedUnit = transportUnit: limitsBroken 1, or limitsBroken
     above 1 and `fixed(ctx, 'stack-limits')` (asked only then);
   - countryAt; if country is not 27: scratchB = nation; nation = country; nationStatus; nation =
     scratchB; natStatus 2 (a neutral country).
5. **UNLOAD** offered (L764E): the unit panel (the cargo unit's); CX = nx, CY = ny; the cursor
   drawn; then the menu pattern:

| | |
|---|---|
| Title | `'UNLOAD'` |
| Items | MENU.DAT texts 35 to 37: UNLOAD UNIT, EXIT, NEXT SQUARE (the last left out when sameSquareLoad is 1) |
| Item i drawn | row 24, column 1 + 13 × (1 if i is 1) + 19 × (1 if i is 2) (1, 14, 20); print MENU.DAT text 35 + i; `normal` |
| Row length, items, selection | 3 − sameSquareLoad, 3 − sameSquareLoad, menuChoice (UNLOAD UNIT first) |
| The wait's last fields | `unit`: the cargo unit; then `at`: [nx, ny] |

   After space: UNLOAD UNIT to step 6; EXIT to returnToUnit (the rest of the cargo stays aboard);
   NEXT SQUARE to step 3.
6. **The unload** (L7747):
   1. freeSlot (the first free slot of side: slot; gslot, CX, CY left at it).
   2. **`unload-full`** (core): if no slot was free and `fixed(ctx, 'unload-full')` (asked only
      then): to returnToUnit, as EXIT. With the fix off (or with a free slot), on. With no free slot
      (the original's bug): slot is scratchB as it last was, which is the UNLOAD menu's row length
      (its keys set it before every wait, and nothing since has changed it): 3, or 2 for a pegasus
      or griffon; gslot, CX and CY stay at the last slot freeSlot tried (slot 179 − 20 × side, so
      gslot = 179 + 160 × side). Step 4 then writes that last slot's icon byte, and steps 6 and 7
      put the unit in slot 3 (or 2) of side, over the unit there (the write table, leftover 6).
   3. loadTargets (the cargo unit's uslot, targetX, targetY).
   4. The byte UD + 4 × gslot + 2 = targetY + 64 + 17 × side (its icon back, from U9).
   5. The byte U9 + unit = 63.
   6. Place slot `slot` of side `side` at (nx, ny); the square drawn plain at (nx, ny).
   7. The byte SL + slot + 180 × side = unit; the byte U7 + unit = slot.
   8. loadFort; the byte U4 + unit = race (its fort level 0).
   9. The byte U3 + unit = nation + 32 × patrol (no longer carried); the byte U8 + unit = 0.
   10. scratchA = op + 64 × moved; if transportMoved is 1 and utype is below 9, scratchA = 64
       (moved, no OP: a unit unloaded from a transport that moved this turn can't move; a wizard
       keeps its OP); the byte U2 + unit = scratchA.
   11. The byte TU + 251 + searchReach = 255; cargoBig = cargoBig − 1 if utype is below 2 or is 8.
   12. menuChoice = 0; unit = selectedUnit; slot = the byte U7 + unit; load the unit (the
       transport); cargoCount = cargoCount − 1; if cargoCount is 0: the byte U3 + unit = nation + 32
       × patrol, carrying = 0.
   13. baseline (a new baseline); then step 7.
7. **The next cargo unit** (L78D8): searchReach = searchReach + 1. If it is above unloadTotal:
   menuChoice = 0; the bottom lines cleared (`call` 3549); closeCargoList (the cargo list closed
   up); to returnToUnit. Otherwise step 2.

So every transport offers its own square first: a citadel on land unloads into its own square, as
can a fleet in a coastal city (the manual's "adjacent squares" is not what the code does). Pegasi
and griffons offer only their own. The tunnel test uses the transport's square's terrain
(fromTerrain), the mountain test the cargo unit's own nation.

## The messages and their pauses

Every text D gives `ctx.say` (when given), with where it is said and what is drawn. "The message" is
"The screen's pieces"' message (bottom line cleared, `inverse`, the text, `normal`, `delay` 2000 ×
UN+30, bottom line cleared); transportMessage's form leaves out the last clearing and clears the
bottom lines (`call` 3549) instead.

| Text said | Where | Said | Drawn | Then |
|---|---|---|---|---|
| ENEMY STRENGTH: n | RECON | after the draw and the figures, before the printing | row 22: the text, `num` n, `cr`; row 24: PRESS <SPACE> | the `'enemy strength'` wait |
| ILLEGAL STACKING!! | the stop check | before the message | the message | ABORT |
| ILLEGAL TERRAIN!! | the stop check | before the message | the message | ABORT |
| ILLEGAL TARGET!! | TARGET, TARGET ALL | before the message | the message | exitAttack |
| NO UNITS LOADED | the transport menu (DISPLAY UNITS or UNLOAD with nothing aboard) | at transportMessage | transportMessage's form | the transport menu |
| MAXIMUM LOAD REACHED | the transport menu (LOAD with ten aboard) | before its print | the text and `cr`, where the text cursor is | transportMessage |
| messageText as it stands (the unit menu's Y/N list, or NO UNITS LOADED) | transportMessage after MAXIMUM LOAD REACHED | at transportMessage | transportMessage's form | the transport menu |
| CANNOT LOAD!! | LOAD, nothing loaded at all | before the message | the message | returnToUnit |

No other text is said: not the menus, the panels, the cursor's prompts or PRESS <SPACE>. Every
pause of D is one of these messages' `delay`, or the step's `work` of 750,000 cycles while
auto-moving (`movement-steps.md`); D has no other pause and no `mark`.

## Every wait, in one table

Each is yielded by the key reader (but the two `'space'` waits), with the fields in this order;
none has `side`. "Again" is what an ignored key does: the same wait, nothing drawn, and nothing
changed but the key reader's own values (below the table).

| Where | The wait | Keys that act |
|---|---|---|
| main menu | `{ kind: 'menu', title: 'MOVEMENT', options: [CURSOR … MENU], selected }` | arrows, I J K M; space |
| MENU | `{ kind: 'menu', title: 'MENU', options: [COMBAT, SAVE, MENU, DELAY], selected }` | as above |
| COMMENCE COMBAT? | `{ kind: 'menu', title: 'COMMENCE COMBAT?', options: [NO, YES], selected }` | as above (every item drawn again) |
| QUAD | `{ kind: 'menu', title: 'QUADRANT MAP', options: ['1' … '9'], selected }` | as above (up and down move by 3) |
| CURSOR | `{ kind: 'cursor', prompt: 'MOVE CURSOR', x: CX, y: CY }` | the direction keys (the cursor moves; a new wait; off the map: again); space |
| GET's list | `{ kind: 'menu', title: 'UNITS', options: ['UNIT 1' … 'UNIT n', 'EXIT'], selected: scratchD }` | ↓ M, ↑ I; space (others: again) |
| RECON | `{ kind: 'space', screen: 'enemy strength' }` | space |
| the unit menu | `{ kind: 'menu', title: 'UNIT', options: the shown items, selected: menuChoice }` | arrows, I J K M (the menu drawn again); space |
| MOVE's direction | `{ kind: 'direction', x: CX, y: CY }` | the direction keys (a step, unless off the map: again); space |
| the MOVE menu | `{ kind: 'menu', title: 'MOVE', options: [EXIT, ABORT, ABORT 1 SQ, AUTO MOVE] (two when stopValue is 2), selected: moveChoice }` | arrows, I J K M; space |
| SELECT TARGET | `{ kind: 'cursor', prompt: 'SELECT TARGET', x: CX, y: CY }` | as CURSOR |
| ATTACK | `{ kind: 'menu', title: 'ATTACK', options: [TARGET, TARGET ALL, NO ATTACK, EXIT], selected }` | arrows, I J K M; space |
| TRANSFER TO UNIT? | `{ kind: 'menu', title: 'TRANSFER TO UNIT?', options: [NO, YES, EXIT], selected, unit }` | as above |
| TRANSPORT | `{ kind: 'menu', title: 'TRANSPORT', options: [DISPLAY UNITS, LOAD, UNLOAD, EXIT], selected }` | as above |
| DISPLAY UNITS | `{ kind: 'space', screen: 'cargo' }` | space |
| LOAD UNIT? | `{ kind: 'menu', title: 'LOAD UNIT?', options: [NO, YES, EXIT], selected, unit }` | as above (every item drawn again) |
| UNLOAD | `{ kind: 'menu', title: 'UNLOAD', options: [UNLOAD UNIT, EXIT, NEXT SQUARE] (two for a pegasus or griffon), selected, unit, at: [nx, ny] }` | as above |

The options are MENU.DAT's texts as the state block holds them at the time (the texts in brackets
are the game's); GET's and QUAD's are made by D. In a `'menu'` wait `selected` is selectedItem as
the key reader starts (the menu's selection). The `'cursor'` and `'direction'` waits carry CX, CY at
each yield. A key D's reader does not use (any key but space in a `'space'` wait; small letters; in
a menu any key but the arrows and I, J, K, M; in GET's list any key but space, the down and up
arrows, M and I; in the cursor and direction waits any key but the direction keys, and a direction
off the map) brings the same wait again, with nothing drawn and nothing drawn from RND. It changes
only the key reader's own values ("The key reader"): in a menu, KY (the key's code) and arrowCode
(0; in GET's list, 1 or 2 for the left and right arrows, J and K); in the cursor and direction
waits, KY and scratchB (KY 0 and scratchB the key's code; for a direction off the map, KY the
direction, scratchB = KY + 15, nx and ny the square off the map, scratchC and scratchA 1). A
`'space'` wait changes nothing, not even KY.

## Without a screen

Headless (`ctx.screen` absent), D:

- yields the same waits, in the same order, with the same fields;
- makes the same draws (the steps' fatigue rolls, RECON's) and the same `rndKey` calls;
- makes every change to the state block, with the same values and in the same order, the map
  routines' included (`placeUnit`, `removeUnit`, `moveOneSquare`);
- sets every variable the same (the heading's, the bottom line's lookups, the item drawings'
  scratchA and the rest: only the screen calls are left out);
- calls `say` the same;
- writes the state block's $FCA7 = 39 (`drawBox` with 39) in place of each box screen (GET's list
  of two or more units, DISPLAY UNITS with cargo), and nothing else in place of a screen action;
- makes no pause, writes no main memory (no pokes 0, 8, 9, 44, 45, 235, 251, 798–804, 837, 843,
  880, 3225, nor $09 at its exits; MAP's 880 is not flipped: the driver's own record is), and
  reads none (MAP's `peek` of 880 is the screen's).

## The draws and the keys of comparison mode

In order, as they come (none at the waits):

1. **Each step made** (`movement-steps.md`, "Paying for the step", items 1 and 2): `rndKey('move',
   the byte TU, side, unit)` when `ctx.rndKey` is given, then one draw, the fatigue roll. A
   refused or stopped step draws nothing. Auto-moving steps draw the same way.
2. **RECON**, when it gets past its tests: `rndKey('recon', the byte TU, side, nx, ny)` when given
   (nx, ny the square listed), then one draw.

Nothing else draws. The driver makes the stream `('module', 4, TU, TU+1)` current at each of D's
starts (`reading.md`); every draw of D follows one of D's own `rndKey` calls, so in comparison mode
none comes from it. In the classic game each draw is the next of the one stream.

## The write table

For every variable D reads, every place that writes it; then every state byte D writes. Places are
named by this doc's sections and by the places' names ("Names"). "The loads" are loadUnit and its
parts ("A unit's fields"); "the listing" is listing; "the search" search. `movement-steps.md`'s
write table gives the same for the step's own reads, and "What a step attempt leaves" what an
attempt writes: they are not repeated here beyond naming the step.

### D's variables

| Variable | Written at |
|---|---|
| turn | D's start (the byte TU) |
| CX, CY | D's start (TU+6, TU+7, or 41 − 14 × side, 21); slotSquare (in every load, and alone at TARGET, TARGET ALL, freeSlot's loop, LOAD's pegasus branch, the load makeLoad, reloadUnit, NEXT's search); the cursor's step (nx, ny); restore (moveStartX, moveStartY); the step (the new square); UNLOAD's nextCargoUnit and nextUnloadSquare (destX, destY) and offerUnload (nx, ny); QUAD; LAST (TU+16, TU+17); ABORT 1 SQ (previousX, previousY); AUTO MOVE's end (moveStartX, moveStartY) |
| nx, ny | oneStepAway (the cursor and direction keys, the step's target, UNLOAD's next square); bottomLine (CX, CY); TARGET (CX, CY); TARGET ALL (CX, CY); LOAD's pegasus branch (CX, CY); UNLOAD's start and nextCargoUnit (destX, destY); the stop check (CX, CY); AUTO MOVE's endAutoMove (moveStartX, moveStartY); NEXT (CX, CY); the step (its start: CX, CY; after paying: the old square) |
| side | D's start (TU+1); GET's list (stackSide); the selection (stackSide); ITEM and LOAD (turned to the other side around the search, and back) |
| slot | the selection (UN+0); GET's list lines (UN + i); RECON (the listing's slots); stacking (each listed slot, then uslot); patrolNearby (the found slots, then U7 + selectedUnit); freeSlot (its loop, then scratchB); transportMessage (U7 + transportUnit); DISPLAY UNITS (U7 + each cargo unit); redisplayTransport (uslot); LOAD (saved in scratchD, 255, restored; askLoadUnit: U7 + the candidate; makeLoad: U7 + selectedUnit, then uslot); UNLOAD (nextCargoUnit: uslot; makeUnload: freeSlot, then U7 + selectedUnit); ITEM (saved in scratchE, 255, restored; itemCandidate: the found slot; transferItem: U7 + selectedUnit); returnToUnit (uslot); NEXT's search (U7 + each unit) |
| gslot | slotSquare only |
| unit | the selection; GET's list lines; cargoList (0 to 254, then selectedUnit); stacking (each listed unit, then selectedUnit); patrolNearby (each found unit, then selectedUnit); RECON (each listed unit); the orders' loop (each listed unit, or the stray read; then selectedUnit); NO ATTACK's fix (selectedUnit); transportMessage (transportUnit); DISPLAY UNITS (each cargo unit), redisplayTransport (transportUnit); LOAD (findLoadable's loop; askLoadUnit: the candidate; makeLoad: selectedUnit, then transportUnit); UNLOAD (nextCargoUnit: the cargo unit; makeUnload: selectedUnit); ITEM (itemCandidate: each found unit; transferItem: selectedUnit); returnToUnit (selectedUnit); NEXT's search (+ 1, wrapping) |
| selectedUnit | the selection (unit); reloadUnit (unit); UNLOAD's tests (the cargo unit around stacking, then transportUnit) |
| stackCount | the listing; patrolNearby (the number of enemy units found, only when it found any); ITEM (the found count, after its search); LOAD (the found count, only once it reaches findLoadable) |
| stackSide | the listing only |
| the listing | the listing only: stackCount, stackSide and UN + 0 to UN + stackCount − 1; the bytes after them stay as older listings left them, and UN + 0 is also written by GET's list, NEXT and COMMENCE COMBAT? YES (the state bytes, below) |
| the found list | the search (replaced whole); LOAD (the pegasus branch's slots and count; findLoadable's unit numbers) |
| UN + i (read by the selection, GET's list, the stacking test, the orders' loop) | see the state bytes |
| menuChoice | resetMainMenu (0); CURSOR's end (1); the main menu's keys; startMenu (0); MENU's keys; COMMENCE COMBAT? (0; its keys); the selection (0); the unit menu's keys; moveMenuChoice (1); ABORT (0); startStopCheck (1); NEXT (2); startAutoMove (3); PATROL (1); SELECT TARGET's end (1); ATTACK's keys; exitAttack (1); ITEM (1; itemCandidate 0; its keys; transferItem 0); returnToUnit (0); the transport menu (0; its keys; transportMessage 0; redisplayTransport 0); LOAD (askLoadUnit 0; its keys; makeLoad 0); UNLOAD (nextCargoUnit 0; its keys; makeUnload 0; finishCargoUnit 0) |
| moveChoice | chooseCommand (0); prepareMove (0); the MOVE menu's keys; the stop check's message (0) |
| scratchD | GET's list (0; its keys); RECON (the sum); QUAD (4; its keys); the unit menu's drawing (the item's number); TARGET, TARGET ALL (CX); NO ATTACK (0); countryAt (its scratch: in every bottom line, step and UNLOAD test); the transfer; LOAD (the slot saved; findLoadable's count, − 1 at each load) |
| scratchE | showMainMenu (23); countryAt (its scratch); TARGET, TARGET ALL (CY); NO ATTACK (63); ITEM (the slot saved; then 0); LOAD (the transport's nation) |
| scratchG | the heading (turn − 1); the search (found or not); countryAt (its scratch); GET's list (its loop; drawnItem; scratchD); RECON's loop; QUAD's item drawing (i); the orders' loop; patrolNearby (0, 1); ITEM (1, + 1); LOAD (findLoadable's loop, then stackCount, then 1; NO: + 1); the step (0) |
| searchReach | patrolNearby (1); ITEM (4); LOAD (1); UNLOAD (1, + 1) |
| scratchF | stacking (its loop, then the count); the step (sea); LOAD (the transport's type); DISPLAY UNITS (its loop, then cargoCount) |
| limitsBroken | stacking (the limits broken); ITEM (the giver's item) |
| scratchA, scratchB, scratchC | scratch, set by nearly every piece (the loads, the heading, the bottom line, the menus' keys, oneStepAway, distanceToDestination, directionTowards, countryAt, cantPutDown, mountainNation, freeSlot, closeCargoList, QUAD, the tries of refusedStep, UNLOAD); each read is of the value its own piece has just set, except scratchB at the unload with no free slot (below) and directionTowards's use of distanceToDestination's scratchA, scratchB |
| messageText | the unit menu (its Y/N list); the stop check's messages; the transport menu (NO UNITS LOADED); LOAD ("LOAD") |
| transportUnit, anyLoaded, sameSquareLoad, transportMoved | the transport menu's start; anyLoaded = 1 at each load |
| cargoCount, cargoBig | cargoList (0, then counted); the load (+ 1); the unload (− 1) |
| unloadTotal, unloadTry | UNLOAD's start; nextCargoUnit (0), nextUnloadSquare (+ 1) |
| destX, destY | the unit menu's space (CX, CY); the direction wait's space (CX, CY); UNLOAD's start (CX, CY) |
| squaresAway | distanceToDestination, distanceToCheckpoint |
| wantedDirection | the direction wait (KY); directionTowards |
| refusedTries | setStepKey (0); refusedStep (+ 1) |
| distanceLeft | prepareMove (5); autoDirection (squaresAway) |
| stopValue | the selection (0); baseline (0); the step (the stop value) |
| moveStartX, moveStartY | startMove (CX, CY); baseline (CX, CY) |
| previousX, previousY, lastDirection, stepsTaken, stepsSinceCheck, progressX, progressY | baseline; the step |
| moveCost | prepareMove (0); the step |
| paid (the `abort-refund` fix's, not the original's) | prepareMove (0); the step, when it pays (moveCost, or 0 for a wizard) |
| mclass | findMovementClass only |
| fromTerrain | the step; UNLOAD's start |
| terrain, tile | terrainAt (in the bottom line, the step, cantPutDown, stacking and UNLOAD's start) |
| country | countryAt (in the bottom line, the step and UNLOAD's tests) |
| natStatus, natLow | nationStatus (the step, UNLOAD's tests); natLow = 0 at prepareMove |
| troops, quality, item | loadTroops (the loads, RECON's loop, the transfer); troops = RECON's estimate; item = the giver's new item (the transfer) |
| onPatrol, moved, op | loadMoves (the loads); moved, op: the step; op: ABORT 1 SQ |
| carrying, patrol, nation | loadOrders (the loads, cargoList, patrolNearby, LOAD's pegasus test, PATROL); patrol = 2 at the selection and in the step; patrol: PATROL; nation: the step (the country), UNLOAD's test (swapped and back); carrying = 0 at the unload that empties the transport |
| fortLevel, race | loadFort (with loadOrders, and alone in the step and the unload); fortLevel = 0 in the step |
| fatigue, ordinal | loadFatigue (the loads); fatigue: restore (+ 1), the step |
| utype, owner | loadType (the loads, and alone in cargoList, stacking, patrolNearby, LOAD's tests, the load and NEXT's search) |
| uslot, targetX, targetY | loadTargets (the loads, and alone at TARGET, the orders' loop's end, NO ATTACK's fix, makeLoad, nextCargoUnit, makeUnload, redisplayTransport, returnToUnit); targetX, targetY: TARGET (nx, ny); the step (0, 63) |
| KY | the key reader; setStepKey (wantedDirection); refusedStep's tries |
| keyMode, selectedItem, drawnItem, arrowCode | the menus and the key reader |

### The values the doc's places read from elsewhere

These are the reads of a value another place left, path by path; every other read is of a value
its own place has just set.

1. **NO ATTACK (fix off) and the listing**: "Which units NO ATTACK reaches", above: stackCount,
   stackSide and the bytes UN + i as the last place that wrote them left them (after a selection,
   GET's list, NEXT, a move, a failed stop check then ABORT, ILLEGAL TARGET, UNLOAD, or with
   stackCount from patrolNearby, ITEM or LOAD), and, with stackSide 255, the stray read at $8D42 +
   the byte UN + scratchG.
2. **ABORT 1 SQ's moveCost**: the last cost the step worked out (or 0 after prepareMove).
3. **NEXT's first unit** is `unit` as the stop check's stacking left it: selectedUnit, since the
   unit's own square always lists at least the unit (stackCount above 0).
4. **The unit menu's scratchD**: set by its own drawing (always, as menuChoice is below the items'
   number).
5. **messageText at MAXIMUM LOAD REACHED**: the unit menu's Y/N list, or NO UNITS LOADED.
6. **The unload with no free slot** (`unload-full` off): slot = scratchB, which the UNLOAD menu's
   keys set to its row length just before the wait: 3, or 2 for a pegasus or griffon. The unit takes
   that slot of side's, over the unit there; gslot is the last slot freeSlot tried, (179 − 20 ×
   side) + 180 × side, so the icon is written to that slot's +2 byte.
7. **side after GET** of a stack of the other side (after the last turn only): that side, in every
   place that reads side, until a later GET's list or selection sets it again (to the stack's
   side) or D starts again (ITEM and LOAD turn it over and back, leaving it as it was).
8. **destX, destY**: AUTO MOVE's destination is where the first unit's move ended by space (if the
   move ended another way, the unit's square from the unit menu); ATTACK's distance is measured
   from the unit's square from the unit menu.
9. **CX, CY in the plain squares** of ITEM (L7A67), LOAD (askLoadUnit), UNLOAD (nextCargoUnit,
   nextUnloadSquare) and NEXT: the last square the previous place left (the candidate's, the
   transport's, the last unit examined).
10. **The step's slot, patrol and the mover's fields**: `movement-steps.md`'s write table, and
    "Every path back to MOVE", below.
11. **moveStartX, moveStartY** (ABORT's square): any baseline resets them to CX, CY, so after a
    load, an unload, ABORT itself, or EXIT from the MOVE menu, ABORT returns to the unit's square at
    that moment.
12. **mclass** is set only at findMovementClass: every selection passes there, and ABORT, the
    transfer, the transport menu and PATROL leave the unit, and so its type, the same.
13. **RECON's and GET's square** (nx, ny) is the cursor's: the main menu's bottom line sets it
    before the keys, and the keys do not change it.

### Every path back to MOVE (slot and patrol)

MOVE is chosen only in the unit menu; the step reads slot (the search in patrolNearby, the move on
the map) and patrol (the patrol stop). On each path into the unit menu (or into autoDirection while
auto-moving), slot is the selected unit's slot and patrol its U3 field:

| Path | slot | patrol |
|---|---|---|
| the selection (GET, NEXT, AUTO MOVE) | UN+0, the unit's slot | loaded; 2 if patrolNearby found a patrol |
| EXIT in the MOVE menu (L8441) | unchanged since the step (the step's stacking sets it back to uslot; patrolNearby to U7 + selectedUnit) | as the step left it (2 after a patrol stop) |
| ABORT (L849D) | unchanged (restore loads but does not set slot) | reloaded from the restored U3 |
| ABORT 1 SQ (prepareMove, straight back to the direction wait) | unchanged | unchanged |
| PATROL (L849D) | unchanged | toggled |
| ITEM with nothing to give, or one unit found (L849D) | restored from scratchE | unchanged (no other unit loaded) |
| a transfer (L8491) | U7 + selectedUnit | reloaded (the giver) |
| ITEM's EXIT or the list's end, LOAD's EXIT or failure, UNLOAD's end or EXIT, the transport's EXIT (L7D43) | uslot of selectedUnit | reloaded |
| ATTACK's EXIT or ILLEGAL TARGET (L6D00) | unchanged (the listings do not set slot) | unchanged |
| a load ending at enterUnitMenu | uslot of transportUnit | reloaded (the transport, after its U3 write) |
| the Maelstrom start (findMovementClass from prepareMove) | unchanged | unchanged |

So the claim holds on every path: no other unit's slot or patrol reaches a step. (The transport's
own fields are another unit's during cargoList, patrolNearby and LOAD's pegasus test; each path
above reloads the selected unit before the unit menu.)

### The state bytes D writes

| Bytes | Written at |
|---|---|
| UN + 0 … UN + 10 | the listing (UN + 0 to stackCount − 1); UN + 0 also by GET's list (the chosen slot), NEXT (the found slot) and COMMENCE COMBAT? YES (1) |
| UN+30 | DELAY |
| TU+6, TU+7 | baseline (the unit's MG and U1 bytes); MAP (CX, CY) |
| TU+8 … TU+15 | baseline (the unit's U2 to U9 bytes) |
| TU+16, TU+17 | D's start (not after the map view); the selection (nx, ny) |
| TU+252 … TU+261 | the transport menu's start (all 255); cargoList (the cargo, from TU+252 on); the load (TU + 252 + cargoCount); the unload (TU + 251 + searchReach = 255); closeCargoList |
| MG … U9 + unit (ten bytes) | ABORT's restore (L6079) |
| U1 + unit | the transfer (the receiver, then the giver) |
| U2 + unit | writeMoves (the step; ABORT; ABORT 1 SQ: op + 64 × moved + 128 × onPatrol, as its low byte: with `abort-refund` off, op is not limited, and a wizard that steps and takes the step back with ABORT 1 SQ again and again can carry op past 63, into moved's and onPatrol's bits, and the sum past 255, which D stores as its low byte, as the original does; no game is known to reach it); the unload (the cargo unit) |
| U3 + unit | writeOrders (the selection's patrol stop; the step's; PATROL); the load (the cargo unit, then the transport); the unload (the cargo unit; the transport when it empties) |
| U4 + unit | the step (the fort cleared); the unload (the cargo unit) |
| U5 + unit | writeMoves |
| U7 + unit | the load (255); the unload (the new slot) |
| U8 + unit | the step (0); TARGET; the orders' loop and NO ATTACK's fix; the load (the transport); the unload (0) |
| U9 + unit | the step (63); TARGET; the orders' loop and NO ATTACK's fix; the load (the icon); the unload (63) |
| SL + slot + 180 × side | the load (255); the unload (the unit) |
| the positions UD + 4 × g, + 1, and the map's occupied bits | `removeUnit`, `placeUnit` and `moveOneSquare`: ABORT, ABORT 1 SQ, the step, the load, the unload |
| UD + 4 × gslot + 2 (the icon) | the unload |
| $FCA7 | each box screen (`boxAt` with a screen, `drawBox` headless): 39 |

Nothing else of the state block is written by D. (The map routines write only what their doc says;
the screen's calls write $FCA7 only through `boxAt`.)

### Main memory D writes (with a screen)

Beside what the screen's calls write (`docs/rules/screen.md`, `docs/rules/map-display.md`): 0, 44,
45 (the string lists); 8, 9 (each display call, and $09 at the exits: 0, 7, 10); 235, 251 (placing,
removing, the steps, the cursor's step: 255); 799, 800, 804 (the steps and the cursor's step; 800
only for a unit's step); 798, 801, 837, 843, 3225 (the map screen afresh); 880 (MAP).

## Comparisons and the FAC

Every comparison in D is of whole numbers but one, the step's fatigue roll, which
`movement-steps.md` ("The fatigue roll and the FCOMP rule") checks: the stored roll against a whole
number, exact either way, the remake as the original. RECON's two figures are not compared:
scratchA = 70 + r × 64 is stored (rounded), and troops = INT(scratchD × (scratchA ÷ 100)) is worked
out in the FAC from the stored scratchA and only its INT is stored; the remake does both through
`fac` in the same order, so the estimate is the original's. Every other value D works with is a
byte, a sum, difference or product of bytes, or INT of a quotient of whole numbers (by 2, 3, 5, 10,
15, 32, 50, 64, 128), exact in either arithmetic.

**FCOMP findings: none new.** No comparison of D has a side that is not a whole number but the
fatigue roll's, already checked; no case of the rounding carrying into the byte before arises.

## Where the remake differs from the original

This doc gives the remake's behaviour in each of these:

1. **No pokes around the map routines**: the original pokes main
   memory 8 and 9 before each listing (L51FD) and each terrain lookup (terrainAt); 800, 8 and 9
   before the zone of control (zocHere) and 837 = 255 after it; 813, 815, 816, 817, 819, 823, 843,
   842, 838, 839 and 846 before each search. The remake makes none of them, with a screen or
   without, and the routines' results (the tile code at $0349, the listing at $0800 and $0880, the
   zone of control's figures at $0800 on, the search's $0900 on) are not written into main memory
   either; nor are LOAD's own writes to $0900 (POKE 2304, 2305 + i). Main memory therefore keeps, in
   those bytes, what the display calls and earlier modules left.
2. **The map screen afresh draws the cursor once.** The original's mapScreenAfresh calls
   windowCentred, which runs on into cursorDrawn (CALL 3492), then calls cursorDrawn again: the
   cursor is drawn twice. The second draw draws the same inverted square over the first, so no byte
   is expected to differ; listed for completeness.
3. **No polls** (the global difference, `reading.md`): the original draws RND at every pass of its
   key loop and keeps the value in scratchA; nothing reads that scratchA.
4. **Where the cursor is after its step**: the remake takes nx, ny (the original reads $08 and
   $09 back after CALL 3498: the same square); after a unit's step, `moveOneSquare`'s result
   (`movement-steps.md`).
5. **The map's size** from the tables (`maxX`, `maxY`), not main memory 3218 and 3219 (oneStepAway,
   unitLines).
6. **D's start after the map view** is told by `entry.fromMap`, not by main memory $09.
7. **Loops' leftover counters**: the original counts its loops in its own variables, and a FOR
   leaves its counter one step past the last pass. The remake keeps no counter at all in
   closeCargoList, baseline and restore (the original's scratchA, left at 10), the transport menu's
   start (scratchA), the menus' drawings (scratchA) and the message pause (scratchA): the variable
   keeps the value it had before. After the orders' loop and RECON's it leaves scratchG at the last
   pass's value (the original: stackCount, 1 when stackCount is 0, or stackCount + 1 for RECON's),
   and after LOAD's pegasus branch scratchA likewise. Nothing reads any of them before setting it.
8. **CANNOT LOAD!!** is printed as one text, where the original prints three; the screen is the
   same.
9. **Values the original keeps and the remake does not** (nothing reads them): the prompt text
   lastPromptText (set to "" by baseline and restore), bottomLineCopy (L5A35), enemySide
   (patrolNearby), moveCostCopy (the step), menuDatIndex (the string lists), unusedCargoZero
   (cargoList). And the keyboard strobe (POKE −16368) is not a memory write.
10. **NO ATTACK's stray read** follows the context's readers (`reading.md`): with `strayRead`
    absent, the loop ends at its first pass, nothing read or written (the intended value); with
    it, every pass reads the unit number at $8D42 + the byte UN + scratchG through `usrRead` if
    given, else `strayRead`. `usrRead` alone reads nothing.
11. **unitMenuFallback** (the unit menu's jump with no target, never reached): the remake sets
    menuChoice = 1 and goes to enterUnitMenu; the original clears the bottom line (L4F09) and goes
    to enterUnitMenu.

None of these changes the state block in play (11 is never reached). Items 1, 2, 4 and 5 could
change main memory or the screen only through bytes that the remake leaves alone and the
original writes (1); 2, 4 and 5 give the same bytes in play.

## D's places, in one table

Every place of D that another jumps to, with where it goes next; an implementation may shape
the code as it likes, as long as each place does what its section says and goes where this table
says.

| Place | Section | Does | Goes to |
|---|---|---|---|
| startPhase | D's start | turn, side, the cursor's start, the map screen afresh | resetMainMenu |
| resetMainMenu | the main menu | menuChoice = 0 | showMainMenu |
| showMainMenu | the main menu | the heading, the menu drawn, the bottom line, the keys | chooseCommand |
| mainMenuKeys | the main menu | the keys alone | chooseCommand |
| chooseCommand | the main menu | moveChoice = 0; by menuChoice | cursorCommand, getUnit, recon, lastSquare, quadSquare, exitToMap, startMenu |
| cursorHeading | CURSOR | the heading, the bottom line | cursorCommand |
| cursorCommand | CURSOR | the prompt, the cursor wait; menuChoice = 1; `call` 3549 | showMainMenu |
| getUnit | GET | the listing; the list | cursorCommand, mainMenuKeys, selectUnit, resetMainMenu |
| recon | RECON | the listing, the sum, the draw, the estimate | cursorHeading |
| lastSquare | LAST | CX, CY from TU+16, TU+17; centred | cursorHeading |
| quadSquare | QUAD | the menu; CX, CY; centred | cursorHeading |
| exitToMap | MAP | the exit | returns 0 |
| startMenu | MENU | menuChoice = 0; row 23 cleared (37) | menuScreen |
| menuScreen | MENU | the heading, the menu, the keys | commenceCombat, saveGame, cursorHeading, changeDelay |
| changeDelay | DELAY | UN+30 + 1, wrapping | menuScreen |
| saveGame | SAVE | main memory 9 = 7 | returns 7 |
| commenceCombat | COMBAT | COMMENCE COMBAT? | resetMainMenu, or returns 10 |
| selectUnit | the selection | TU+16, TU+17; the unit; the patrol test | findMovementClass |
| findMovementClass | the selection | baseline if stopValue is 0; mclass | reloadUnit |
| reloadUnit | the selection | selectedUnit, slotSquare, centred | enterUnitMenu |
| enterUnitMenu | the selection | the panel | autoDirection (moveChoice 3), unitMenu |
| unitMenu | the unit menu | the menu, the keys; destX, destY | startMove, startStopCheck, selectTarget, startNext, startItem, startTransportMenu, togglePatrol (unitMenuFallback never) |
| unitMenuFallback | (never reached) | the remake: menuChoice = 1 (the original: the bottom line cleared) | enterUnitMenu |
| togglePatrol | PATROL | patrol toggled, U3 | enterUnitMenu |
| startMove | MOVE | moveStartX, moveStartY | prepareMove |
| prepareMove | MOVE | the move's variables; the bottom line; the Maelstrom test | findMovementClass, waitDirection |
| waitDirection | MOVE | the direction wait (by hand) | moveMenu, autoDirection |
| autoDirection | MOVE | auto-moving: the direction, the ends | moveMenu, setStepKey |
| setStepKey | MOVE | refusedTries = 0, KY | the step |
| the step (L64D0) | `movement-steps.md` | the step | refusedStep, moveMenu, waitDirection |
| refusedStep | a refused step | by hand: back; auto: the next try | waitDirection, moveMenu, the step |
| moveMenu | the MOVE menu | stopValue 1: on; else the menu | startStopCheck, moveMenuChoice |
| moveMenuChoice | the MOVE menu | the plain square; menuChoice = 1 | findMovementClass, abortMove, abortOneSquare, startAutoMove |
| abortMove | ABORT | remove, restore, place, baseline, centred; menuChoice = 0 | enterUnitMenu |
| abortOneSquare | ABORT 1 SQ | remove, back one square, op, place, cursor | prepareMove |
| startAutoMove | AUTO MOVE | menuChoice = 3 | stopCheck |
| startStopCheck | the stop check | menuChoice = 1 | stopCheck |
| stopCheck | the stop check | the listing, the tests | cursorHeading, findNextUnit, endAutoMove, or a message then abortMove |
| endAutoMove | AUTO MOVE | the start square's listing | selectUnit, cursorHeading |
| startNext | NEXT | menuChoice = 2 | stopCheck |
| findNextUnit | NEXT | the search for the next unit | selectUnit |
| selectTarget | ATTACK | SELECT TARGET | attackMenu |
| attackMenu | ATTACK | the menu, the keys, the plain square | setTarget, noAttack, exitAttack |
| setTarget | TARGET, TARGET ALL | the target's tests; TARGET's order | exitAttack, cursorHeading, noAttack |
| noAttack | the orders' loop | NO ATTACK's values; the fix or the loop | cursorHeading |
| exitAttack | ATTACK | menuChoice = 1 | reloadUnit |
| startItem | ITEM | the giver's test, the search | enterUnitMenu, itemCandidate |
| itemCandidate | ITEM | each candidate; TRANSFER TO UNIT? | nextItemCandidate, transferItem, returnToUnit |
| transferItem | the transfer | the two U1 bytes | reloadUnit |
| nextItemCandidate | ITEM | the next candidate | itemCandidate, returnToUnit |
| returnToUnit | back to the selected unit | the unit loaded; menuChoice = 0 | reloadUnit |
| startTransportMenu | the transport menu | its start | transportMenu |
| transportMenu | the transport menu | the menu, the keys, the tests | transportMessage, displayUnits, startLoad, startUnload, returnToUnit |
| transportMessage | the transport menu | the message; the transport loaded again | transportMenu |
| displayUnits | DISPLAY UNITS | the list and its wait; redisplayTransport | transportMenu |
| startLoad | LOAD | the search, the list of candidates | cannotLoad, askLoadUnit |
| askLoadUnit | LOAD | LOAD UNIT? | askLoadUnit, makeLoad, returnToUnit |
| makeLoad | LOAD | the load | enterUnitMenu, startLoad |
| cannotLoad | LOAD | CANNOT LOAD!! (if nothing loaded) | returnToUnit |
| startUnload | UNLOAD | its start | nextCargoUnit |
| nextCargoUnit | UNLOAD | each cargo unit | testUnloadSquare |
| nextUnloadSquare | UNLOAD | the next square | finishCargoUnit, testUnloadSquare, nextUnloadSquare |
| testUnloadSquare | UNLOAD | the tests; UNLOAD offered | nextUnloadSquare, makeUnload, returnToUnit |
| makeUnload | UNLOAD | the unload | returnToUnit (`unload-full`), finishCargoUnit |
| finishCargoUnit | UNLOAD | the next cargo unit, or the end | nextCargoUnit, returnToUnit |

## Two worked examples

### D's start for Whitestone, and the first wait

The state block: TU+1 = 1 (Whitestone), TU = 8 (turn 8: scratchG 7, the year 348 + INT(7 ÷ 5) = 349,
the season 7 − 5 = 2, JUL/AUG), UN+30 = 3; D started with `fromMap` false, with a screen.

1. turn = 8; side = 1; CX = 41 − 14 = 27, CY = 21; the byte TU+16 = 27, the byte TU+17 = 21.
2. `home`; `call` 3528; pokes 3225 = 1, 801 = 0, 798 = 0, 837 = 255, 843 = 255; pokes 8 = 27, 9 =
   21; `map.centre()`; pokes 8 = 27, 9 = 21; `map.cursor()`.
3. menuChoice = 0. The heading: scratchG = 7, scratchC = 349, scratchB = 2; `call` 3549; `vtab` 21;
   `htab` 1; scratchA = 1; pokes 0 = 1, 44 = 83, 45 = 222; `call` 3537; `print` " MOVEMENT "; pokes
   0 = 40, 44 = 102, 45 = 229; `call` 3537; `print` " "; `num` 349; `cr`. scratchE = 23.
4. The items: `inverse`; `vtab` 23; `htab` 1; pokes 0 = 0, 44 = 102, 45 = 229; `call` 3537;
   `normal`; then for i = 1 to 6 the same without `inverse`, at columns 8, 12, 18, 23, 28 and 32
   with the texts 1 to 6.
5. The bottom line: `vtab` 24; `htab` 1; `spc` 38; `vtab` 24; `htab` 1; nx = 27, ny = 21; tile and
   terrain of (27, 21); scratchA = terrain + 53; the word (pokes 0, 44 = 83, 45 = 222; `call` 3537);
   the country (L6412); `print` "("; scratchA = country; the name (pokes 0, 44 = 133, 45 = 228;
   `call` 3537); `print` ")"; pokes 8 = 27, 9 = 21; `map.cursor()`.
6. keyMode = 0, scratchB = 7, scratchC = 7, drawnItem = 0, selectedItem = 0; the wait `{ kind:
   'menu', title: 'MOVEMENT', options: ['CURSOR', 'GET', 'RECON', 'LAST', 'QUAD', 'MAP', 'MENU'],
   selected: 0 }`.

No draw, no `say`. Headless, steps 1, the variables of 3, 5's nx, ny, tile, terrain, country and
scratch, and 6 are made, and nothing else.

### NO ATTACK after a step into an empty square (the fix off)

A land unit (not a fleet: patrolNearby would set stackCount) has just stepped by hand from (20, 10)
into (21, 10), which was empty: the step's listing of
(21, 10) gave stackCount 0 and stackSide 255, and left UN+0 as an older listing wrote it, say 17.
The player presses space (the MOVE menu: EXIT), then ATTACK, then space at once in SELECT TARGET
(the cursor on (21, 10)), then → once (from TARGET ALL) and space: NO ATTACK.

1. noAttack: menuChoice is 2: scratchD = 0, scratchE = 63.
2. `no-attack-square` off (`fixed` says no): the loop, once (stackCount 0): a = SL + 17 + 180 × 255
   = $D9F6 + 17 + 45,900, wrapped: $8D53, below $D000.
3. Without `ctx.strayRead`: nothing more; unit stays the selected unit. With it: unit =
   `ctx.usrRead($8D53)` if `usrRead` is given, else `ctx.strayRead($8D53)`; loadTargets of that
   unit; `strayImpact('D no attack', …)` if given; the bytes U8 and U9 of that unit = 0 and 63.
4. unit = selectedUnit; loadTargets; cursorHeading.

With the fix on, the units of the selected unit's square (21, 10) get U8 = 0 and U9 = 63 instead
(the unit itself among them: its orders were already cleared by the step), and the UN bytes are
not read.
