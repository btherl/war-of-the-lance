# The objectives (module B)

Module B is the first half of a computer side's turn: it works out, for every unit of the side,
an objective (a nation and an order), a target square and the next square to head for, and
leaves the invasion's landing square for module C, which moves the units
(`docs/rules/computer-moves.md`). B waits for no key and draws no random number. With a
screen it shows HIGHLORD SETTING OBJECTIVES for the whole of its work.

This doc gives the remake's behaviour, which follows the original's code (checked byte for byte
against the original; `docs/rules/reading.md`). Where the remake differs from the original, the
doc says so ("Where the remake differs from the original"). The original's labels (L85AF and the
like) and variable addresses are given plain names ("Names"), which this doc uses; a label appears
only as a citation of B's decompile, not as an instruction. The plain-English account is
`docs/highlord-strategy.md`, section 3.

B is written as one long routine of the original's, with many small subroutines that share the
module's variables. This doc keeps that shape: it names B's values (below), and every step says
which values it sets and which it reads. **A value keeps whatever it was last set to, across
parts**, and many steps read a value some earlier part left behind; where that matters the doc
says "as last set". Keeping every named value module-wide, and making every assignment the doc
lists, gets those carried values right. Exactly:

- Nothing is local. The small routines of Parts 2 to 4 set the module's own values (Part 2's
  utype, Part 4's workA and the rest), and a value a routine sets stays set after it returns;
  a step that runs a routine sets everything the routine sets, in the routine's order.
- A loop's variable is a named value too, and keeps the value that ended the loop: b + 1 after
  "for i = a to b", or one more than the value a step set to leave it early ("How the parts are
  written"). A loop left by "return" keeps the value of the pass it was in.
- "As last set" means the last assignment B made, in the order it ran, whichever part made it;
  before the first, the value is 0 ("B's values").

## Contents

- Terms and names; B's values; B's DATA; what B uses of its context; its start and end; the
  screen; how the parts are written.
- Part 1: the start (L51AE, L914C)
- Part 2: reading units, slots and nations
- Part 3: a unit's strength (workOutStrength), and the tallies (readTally, readClassTotal)
- Part 4: the map routines and the other small steps (searchForUnits, listUnitsInSquare,
  readTerrain, measureDistance, findDirection, stepToNeighbour, findRegion)
- Part 5: the totals and the level (L6916–L6D80)
- Part 6: the order of the work (L6D86–L6F4B, L7104–L712D, sendReserves)
- Part 7: an objective (setObjective, tallyByBand, tallyByClass)
- Part 8: a strong threat, and the `neraka` fix (L88DC–L8A8F)
- Part 9: the invasion force (buildInvasionForce)
- Part 10: adding a wizard or a dragon (addWizardOrDragon)
- Part 11: units already on the objective (keepUnitsOnObjective), and the swap (swapForStronger)
- Part 12: gathering the force (gatherForce, offerCavalryToNordmaar)
- Part 13: a unit joins (joinObjective), and how many units are enough (workOutForceSize)
- Part 14: the invasion's target (chooseInvasionTarget, launchInvasion, sumFreeStrength)
- Part 15: a weakly held Whitestone capital (strikeWeakCapital)
- Part 16: the next target (chooseNextTarget); Silvanesti, Solanthus and the Clerist Tower
  (holdKeySquares, findKeySquareHolder, holdOrAttackKeySquare)
- Part 17: the free units (sortFreeUnits, sendFreeUnit)
- Part 18: the reserves (sendReserves, checkPlaceSafe)
- Part 19: the fleets (L7935–L7F20)
- Part 20: the citadels (sendCitadels)
- Part 21: the waypoints (setWaypoints, lookUpRoute)
- Part 22: the end (finishObjectives)
- Cross-cutting: the pause and the screen without one; calls to the foundations; the draws; the
  write table; comparisons and the FAC; the side B plays for; playing on past turn 30; the
  limits; the fix and the stray reads; where the remake differs from the original.

## Terms and names

- **Side 0** is the Highlord, **side 1** Whitestone. **The mover** is the byte TU+1 as B starts:
  the side whose turn it is. In play the remake runs B only for the computer Highlord (mover 0);
  the original runs it for either side ("The side B plays for").
- **The byte X** is the state block's byte at address X, read with `ctx.state`'s `peek` and
  written with its `poke`. Every address B reads or writes in the state block is in $D000–$FFFF.
  **The word at X** is 256 × (the byte X) + (the byte X + 1), high byte first.
- **The areas**: TU = $DB6B (56171), UN = $DB4A (56138), NA = $E485 (58501), RX = $FB18 (64280),
  UD = $E7B8 (59320), SL = $D9F6 (55798), DT = TU + 672 = $DE0B (56843). **OBJ** = $E704
  (59140): the byte OBJ + slot is a slot's objective, nation + 32 × order (219 = none: nation 27,
  order 6). **TGX** = NA + 186 and **TGY** = NA + 366: the bytes TGX + slot and TGY + slot are a
  slot's target square, column and row (255: none).
- **The unit arrays**: Uk = $D000 + 255 × k for k = 0 to 9 (U0 = $D000, U1 = $D0FF, U2 = $D1FE,
  U3 = $D2FD, U4 = $D3FC, U5 = $D4FB, U6 = $D5FA, U7 = $D6F9, U8 = $D7F8, U9 = $D8F7). "The byte
  Uk + unit" is the unit's field k (`docs/state-layout.md`). A unit number can be 255 in B's
  formulas (an empty slot's), which reads the next array's first byte: that is what B does.
- **Slots**: the byte SL + slot + 180 × s is the unit in slot `slot` of side s's list (255:
  empty). **A slot's square in side s's list** is (the byte UD + 4 × (slot + 180 × s), the byte UD
  + 1 + 4 × (slot + 180 × s)); a slot off the map has 255 there. B uses this for every slot,
  whatever its number (0–255) and whatever the side value is; it never checks the slot against
  the side's count. **The last slot** of side s is the byte TU + 332 + s.
- **A nation's status**: the byte TU + 607 + n = 50 × status + low. Statuses: 0 allied to the
  Highlord, 1 allied to Whitestone, 2 neutral, 3 conquered by Whitestone, 4 conquered by the
  Highlord (`docs/rules/diplomacy.md`, "Terms and names").
- **Nations**: 0 Blode, 1 Caergoth, 2 Goodlund, 3 Gunthar, 4 Hylo, 5 Kaolyn, 6 Kern, 7 Khur,
  8 Kothas, 9 Lemish, 10 the Maelstrom, 11 Mithas, 12 Neraka, 13 Nordmaar, 14 Northern Ergoth,
  15 Palanthus, 16 Qualinesti, 17 Sanction, 18 Silvanesti, 19 Solanthus, 20 Tarsis,
  21 Thorbardin, 22 Throtyl, 23 Vingaard, 24 Zhakar; 25 the Clerist Tower, 26 Soth, 27 none.
- **Types**: 0 infantry, 1 cavalry, 2 fleet, 3 pegasus, 4 griffon, 5 dragon, 6 citadel, 7 leader,
  8 Draconian, 9 wizard. **Foot** means type 0, 1 or 8.
- **Orders** (the high part of an objective byte): 0 defend Neraka, 1 defend or hold, 2 a fleet's
  (or a captured Whitestone capital's), 3 attack, 4 reserve, 5 free. (The names are the doc's; B
  gives orders only as numbers.)
- **The distance** between (ax, ay) and (bx, by) is the larger of |ax − bx| and |ay − by|
  (measureDistance). **The search distance** is the search's own (`docs/rules/map-routines.md`,
  "Distances"), never smaller than the distance.
- **Directions** 1 to 8 are N, NE, E, SE, S, SW, W, NW. Direction d's x step is (the byte TU + 687
  + d) − 1 and its y step (the byte TU + 695 + d) − 1 (the direction table, at DT + 15 + d and DT +
  23 + d).
- **Terrain**: the terrain of a tile code c is the byte TU + 94 + c. Types used here: 7 river,
  9 port city, 10 coast, 11 sea, 15 dwarven fort, 18 fortified city.
- **A flag** written "(a = b)" is 1 when it holds and 0 when not, as in the original; so
  "60 × (order = 1)" is 60 for order 1 and 0 otherwise.
- **The pages** are B's result pages object (`docs/rules/reading.md`, "How a module reaches the
  foundations"); "the page byte a" ($0800 ≤ a ≤ $09FF) is that object's `read(a)`. After a search
  the page byte 2304 ($0900) is the number of units found, 2305 + i the slot of the i-th (from 0)
  and 2433 + i its search distance; every byte past the found ones is 255.

### B's values

Every value starts at 0 when B starts (the loader runs B from its start, whose CLEAR zeroes them;
route, the one string, starts empty) and is module-wide. The names are the doc's; the
original's variable is given for citation. Values B keeps only as scratch are named in "Names"
(the working values workA to workD and the others).

| Name | Original | What it holds |
|---|---|---|
| mover, enemy | VA4A9, VA527 | the byte TU+1 at the start; 1 − mover |
| side | VA5AD | the side whose slot list and positions a slot is read in (changes often) |
| turn, strategy | VA4BD, VA67D | the byte TU; the byte RX+50 (the strategy, 0–3) |
| opening | VA509 | 1 while the totals of Part 5 are made, else 0 |
| level | VA445 | the aggression level, 0–8 |
| hlFleets, wsDragons | VA46D, VA454 | the Highlord's fleets' troops; Whitestone's dragons |
| hlStrength, wsStrength | VA44F, VA44A | each side's total strength, plus 1 |
| invasion | VA486 | the nation invaded (255: none) |
| next, nextX, nextY | VA3FD, VA402, VA3F8 | the next target nation (255: none) and a square (its capital, later other squares) |
| listPlace, place | VA41B, VA420 | places in the target list RX+25 on |
| fallback | VA43B | a Whitestone nation found weakly held (255: none) |
| concentrate | VA436 | 1 when every free unit falls back on Neraka (the `neraka` fix only) |
| alwaysZero | VA431 | always 0 (set to 0 in Part 6 and never changed) |
| shorten | VA490 | 55 during Part 15, else 0: shortens Part 10's reach |
| hold | VA49A | 1 while a key square is being held (Part 16) |
| cut | VA4B3 | 0, or 4 during Part 15's gathering: shortens Part 12's reach |
| key | VA633 | the objective's number: a nation, 27 for a key square, 30 or 31 after Part 15; also a loop's nation, and Part 18's gathering point |
| nation | VA62E | the nation written into objective bytes |
| order | VA5DF | the order written into objective bytes |
| ox, oy | VA649, VA669 | the objective's square (also other squares where a part says) |
| px, py | VA644, VA664 | a square: a search's origin, a slot's square |
| qx, qy | VA604, VA5FF | a square: a listed square, a step's square |
| tx, ty | VA5E9, VA5E4 | the target square written by "assign" |
| wanted, got | VA5D5, VA4C2 | the strength an objective wants; the strength given to it so far |
| foot, leaders | VA4A4, VA49F | foot units and leaders given to the objective |
| dragonsAdded, wizardsAdded | VA48B, VA495 | dragons (troops) and wizards given by Part 10 |
| near | VA5DA | the distance of the nearest enemy found (or a part's own number) |
| enemies, enemyStr | VA3BD, VA3B8 | enemy units counted near the objective; their strength |
| owns, ownStr | VA3B3, VA3AE | the side's units counted near the objective; their strength |
| hereStr | VA3A9 | a tally's strength (Part 7) |
| freeStr | VA3A4 | the strength of the side's units with no target (Part 14) |
| bonus | VA3C2 | Neraka's turn bonus |
| wide | VA4EE | 1 for the wider tally bands |
| tries, best | VA407, VA40C | counters (tries also "accepted" in Part 18); the best distance |
| keyHeld | VA416 | who holds a key square's capital (Part 16) |
| unit, slot, str | VA58D, VA5EE, VA59E | a unit, a slot, a unit's troops or strength |
| utype, owner, quality, item, carrying, fatigue, ordinal | (named in the decompile) | a unit's fields (Part 2) |
| unitNation, status, low | VA560, VA5C6, VA522 | a unit's nation (or any nation number); a nation's status and low part |
| slotOrder, slotNation | VA513, VA50E | a slot's objective byte, split |
| d | VA609 | a distance |
| seer, sought, range | VA5B2, VA5A3, VA5A8 | a search's sides and its reach |
| landX, landY | VA3F3, VA3EE | the landing square left in UN, UN+1 |
| fleetSlot | VA3D8 | the fleet worked on (Part 19) |
| tile, terrain, dir | (PEEK 841), VA5B7, VA64E | a square's tile code and terrain; a direction |
| workA, workB, slotEntry, workC, workD, unitsHere, foundCount, ownOnSquare, tallyBand, tallySide, savedValue, bandStrength, loopIndex, nearestOrCount, talliedUnits, talliedStrength, passCounter, downFlag, carryIndex, dirIndex, unitRegion, route | VA653, VA6D7, VA52C, VA588, VA5D0, VA5C1, VA5BC, VA5CB, VA613, VA618, VA629, VA60E, VA4CC, VA4DD, VA4F8, VA4F3, VA4AE, VA66E, VA3DD, VA3C7, VA39F, route (VA376$) | as each part says |

The original also has the compiler's temporaries within one statement: they carry nothing from one
statement to the next, and this doc does not name them. unreadCount, ownNextStrength, one more value
and eight totals (Part 5 says what they would be) are set but never read: they may be left
out. (One more value, INT(level / 3), is only poked into RX+51.)

### B's DATA

B reads its DATA from its own file on the disks, as the original does: `compiledData` on
`ctx.files('B')`, 245 texts, read as numbers (the last text is empty and never read). Items 0 to
103 are read at the start (Part 1), items 104 to 243 at the waypoints (Part 21); B never
RESTOREs.

**The capitals** (items 0–49, written to NA+0 to NA+49): nation n's capital is (item 2n, item
2n + 1), at NA + 2n and NA + 2n + 1.

| n | Nation | Items | Capital |
|---|---|---|---|
| 0 | Blode | 0, 1 | 39, 30 |
| 1 | Caergoth | 2, 3 | 21, 27 |
| 2 | Goodlund | 4, 5 | 56, 26 |
| 3 | Gunthar | 6, 7 | 4, 24 |
| 4 | Hylo | 8, 9 | 18, 17 |
| 5 | Kaolyn | 10, 11 | 26, 23 |
| 6 | Kern | 12, 13 | 47, 18 |
| 7 | Khur | 14, 15 | 44, 26 |
| 8 | Kothas | 16, 17 | 65, 15 |
| 9 | Lemish | 18, 19 | 30, 24 |
| 10 | the Maelstrom | 20, 21 | 58, 17 |
| 11 | Mithas | 22, 23 | 66, 10 |
| 12 | Neraka | 24, 25 | 41, 21 |
| 13 | Nordmaar | 26, 27 | 46, 6 |
| 14 | Northern Ergoth | 28, 29 | 13, 19 |
| 15 | Palanthus | 30, 31 | 25, 12 |
| 16 | Qualinesti | 32, 33 | 23, 34 |
| 17 | Sanction | 34, 35 | 39, 24 |
| 18 | Silvanesti | 36, 37 | 48, 38 |
| 19 | Solanthus | 38, 39 | 27, 20 |
| 20 | Tarsis | 40, 41 | 25, 43 |
| 21 | Thorbardin | 42, 43 | 24, 38 |
| 22 | Throtyl | 44, 45 | 34, 17 |
| 23 | Vingaard | 46, 47 | 28, 16 |
| 24 | Zhakar | 48, 49 | 41, 27 |

**The gathering points** (items 50–103, written to NA+80 to NA+133): point k is (item 50 + 2k,
item 51 + 2k), at NA + 80 + 2k and NA + 81 + 2k. Part 18 tries points 0 to 26.

| k | Square | k | Square | k | Square |
|---|---|---|---|---|---|
| 0 | 40, 18 | 9 | 24, 35 | 18 | 40, 21 |
| 1 | 53, 26 | 10 | 20, 37 | 19 | 43, 26 |
| 2 | 38, 12 | 11 | 15, 29 | 20 | 36, 20 |
| 3 | 35, 12 | 12 | 7, 21 | 21 | 41, 24 |
| 4 | 49, 41 | 13 | 41, 22 | 22 | 43, 23 |
| 5 | 47, 41 | 14 | 42, 20 | 23 | 37, 17 |
| 6 | 43, 37 | 15 | 36, 18 | 24 | 32, 15 |
| 7 | 25, 21 | 16 | 33, 13 | 25 | 42, 23 |
| 8 | 25, 15 | 17 | 31, 18 | 26 | 39, 15 |

**The route table** (items 104–243, written to NA+0 to NA+139 in Part 21): 35 entries, entry r
at NA + 4r: a target square (NA + 4r, NA + 4r + 1) and a waypoint (NA + 4r + 2, NA + 4r + 3). A
0 in either coordinate means "none" (Part 21 then uses the unit's own target).

| r | Target | Waypoint | r | Target | Waypoint | r | Target | Waypoint |
|---|---|---|---|---|---|---|---|---|
| 0 | 44, 32 | 44, 26 | 12 | 44, 26 | 44, 32 | 24 | 35, 40 | 0, 0 |
| 1 | 44, 34 | 44, 26 | 13 | 49, 25 | 44, 26 | 25 | 43, 9 | 0, 0 |
| 2 | 44, 26 | 0, 0 | 14 | 43, 24 | 44, 26 | 26 | 35, 40 | 44, 34 |
| 3 | 49, 25 | 0, 0 | 15 | 43, 24 | 38, 18 | 27 | 45, 16 | 43, 9 |
| 4 | 0, 0 | 0, 0 | 16 | 41, 23 | 36, 20 | 28 | 49, 25 | 45, 16 |
| 5 | 43, 9 | 45, 16 | 17 | 49, 25 | 41, 23 | 29 | 43, 24 | 0, 0 |
| 6 | 43, 24 | 56, 26 | 18 | 44, 13 | 39, 15 | 30 | 49, 36 | 40, 36 |
| 7 | 46, 36 | 50, 36 | 19 | 40, 8 | 35, 12 | 31 | 44, 34 | 35, 40 |
| 8 | 50, 36 | 46, 36 | 20 | 38, 12 | 34, 12 | 32 | 44, 26 | 44, 34 |
| 9 | 42, 35 | 0, 0 | 21 | 33, 19 | 0, 0 | 33 | 41, 21 | 44, 26 |
| 10 | 46, 36 | 0, 0 | 22 | 44, 34 | 0, 0 | 34 | 44, 23 | 44, 26 |
| 11 | 50, 36 | 0, 0 | 23 | 41, 23 | 0, 0 | | | |

**The route strings** are in B's code (L90D3–L9141), not its DATA, and the remake has them
written into its code too: one string of 28 digits for each target region 0 to 11 (Part 4's
regions), read as 14 two-digit route entries, one for each region the unit is in (0 to 13).
Regions 7 and 8 share a string. Target regions 12 and 13 have none: they take route entry 4,
whose four bytes are all 0 (so the unit's own target is both target and waypoint), and no string
is read for them.

| Target region | String |
|---|---|
| 0 | 0407091012131305051206040404 |
| 1 | 1104091112131305051206040404 |
| 2 | 0404042222130404040423240404 |
| 3 | 1010290404040404042929100404 |
| 4 | 3232290404040404042929320404 |
| 5 | 0000010203040405050606010404 |
| 6 | 0000010404040425250404260404 |
| 7, 8 | 0000012727282704040404260404 |
| 9 | 0000012904130425040404260404 |
| 10 | 0000011516171819202104010404 |
| 11 | 0430303132131305333334040404 |

So a unit in region u heading for region g takes entry r = the two digits at positions 2u + 1
and 2u + 2 (counting from 1) of g's string: from region 2 to region 0, "09", entry 9.

## What B uses of its context

- `state`, and `tables` (for the map routines, and `maxX`, `maxY`: the original's PEEK(3218) and
  PEEK(3219), which the remake takes from the tables).
- `files`: B's file, for its DATA (required).
- `screen`: optional. Without it B makes no screen action and no pause ("Without a screen").
- `strayRead`: given to the pages object as its `stale` reader, as every module does. B never
  reads a page byte it has not filled in the same run, so `stale` is never called ("The fix and
  the stray reads").
- `fixes` and `originalBugs`, through `fixed(ctx, 'neraka')` (Part 8).
- Nothing else: B has no `rnd` draw, no `rndKey`, no poll, no `say`, no `usrRead` and no
  `strayImpact`. It ignores `entry`.

## B's start, its end, and what it leaves

- B is module 2 (`Module.ComputerTurn`). It always returns 3 (`Module.ComputerMoves`), after
  Part 22.
- With a screen it POKEs 9 with 3 just before returning (Part 22), after HOME. Headless it
  writes nothing there.
- Of the bytes the loaders read (reading.md), B writes the state block's UN and UN+1 (the
  landing square, Part 22); the loaders read UN only before P, and B's next module is C. It
  writes nothing to main memory 880.
- What B leaves in the state block is the write table's list ("The write table"). C reads the
  targets (TGX, TGY), the objectives (OBJ), U8 and U9, UN and UN+1 and RX+51.

## The screen

The driver has done the loader's HOME and CALL 3528 before B starts. B's screen actions, in
order, all with a screen only:

1. Part 1: column 6, row 10 (in the order `vtab` 10, then `htab` 6); print HIGHLORD SETTING
   OBJECTIVES and end the line (`print`, then `cr`). The text is 27 characters, columns 6 to 32
   of 40, nearly centred. It is one `print`; how the screen draws it (the observed frames call it
   "typed out", `docs/rules/computer-whitestone.md`) is the screen's business.
2. Part 22: `work` with 39,000,000 cycles and the label `'highlordObjectives'`; `home`; `poke` 9
   with 3.

The text says HIGHLORD whichever side B plays for, as in the original. There is nothing else: B
draws no map, no box and no unit, and has no mark. (The remake's computer Whitestone never runs B:
the presenter draws this screen for it with WHITESTONE at column 5 and without item 2,
`docs/rules/computer-whitestone.md`, Part 2.)

## How the parts are written

Each part is a list of steps run in order. "Set a = b" assigns a named value; "return" ends the
routine the part describes (back to its caller); "next" goes on to the loop's next pass. A routine
named in a step ("run readSlotSquare") is run there in full, with every value it sets. **A loop "for
i = a to b"** is the compiled FOR: b is worked out once, at the start; the body always runs at least
once, even when a > b; after each pass i goes up by 1 and the loop ends when i > b. A step that sets
the loop's own variable (the original's way of leaving a loop early, "set i to 255") takes effect at
that check. A step in the body that sets the value the limit was worked out from (workB, in
offerUnitsInRange) does not change the loop's end.

The scratch values (workA, workB, workD and the rest) matter: some are read later, by a part
that does not set them first. Every step that sets one says so.

## Names

The original's labels (L####) and variable addresses (V####, VA###) are given plain names here, and
the rest of this doc uses the names. A label stays in the text only as a citation, in parentheses
where the doc cites the original's code. A name is a camelCase noun for a value and a verb phrase
for a step. B's variables are its own: the same-looking address in C is another variable, with its
own row in C's doc. showWindow and showCursor (C's L50A3 and L50BE, which the presenter also draws)
are one thing in both docs, with one name. The values the doc already named (unit, slot, side, str
and the rest, "B's values") are not listed here: only the original's names that had none are. workA
to workD are B's working values, which several routines use for whatever they need; the rows say
what each holds in which routine. The two rows with a lowercase original and L5D21 are not B's own:
the lowercase ones are the spellings a test uses, and L5D21 is module A's delay (the presenter's).

| Original | Name | What it is |
|---|---|---|
| VA376 | route | the route string for a region (the one string value; starts empty) |
| VA39F | unitRegion | the region of a unit's square, found by findRegion in lookUpRoute |
| VA3C7 | dirIndex | the loop over the eight directions around the landing square |
| VA3DD | carryIndex | in directOneFleet: the loop over the troops a fleet may carry, then 255 when found; later the flag that troops were found (above 200) |
| VA431 | alwaysZero | always 0: set to 0 in Part 6 and never changed |
| VA4AE | passCounter | where gatherForce's second pass starts; also the count of troops picked up by fleets |
| VA4B8 | ownNextStrength | the strength of the own units next to the objective (set, never read) |
| VA4C7 | unreadCount | the count of fleets, pegasi, griffons and citadels among tallyByClass's units (set, never read) |
| VA4CC | loopIndex | the loop counter of the loops over found units, slots and fleets (set to 255 or past the end to leave a loop early) |
| VA4DD | nearestOrCount | the distance of the nearest unit a tally found (the range when none), or the number of units a gathering search found |
| VA4F3 | talliedStrength | the strength of the units a distance-band tally counted |
| VA4F8 | talliedUnits | the number of units a distance-band tally counted; the original also keeps addWizardOrDragon's pass number here: use a local name there |
| VA52C | slotEntry | a slot's entry in the position table, slot + 180 x side |
| VA588 | workC | third working value: the low part of a unit's troops byte, a unit's class number, a total's high byte, a comparison flag, a target's region |
| VA5BC | foundCount | the number of units a search found; the original also keeps the first unit's side after listUnitsInSquare, and the strongest strength in the swap, here: use a local name there |
| VA5C1 | unitsHere | the number of units listed in a square by listUnitsInSquare (0 to 11); also the own units next to the objective and the units a search found within 4 |
| VA5CB | ownOnSquare | the number of the side's own units on the objective's square (tally band 2) |
| VA5D0 | workD | fourth working value: the page byte where a search's list starts (2305), a total's low byte, a level, a leaders limit, a route number |
| VA60E | bandStrength | a tally band's strength as read by readTally; the original also keeps a step count (always 1) and a running sum here: use a local name there |
| VA613 | tallyBand | the tally band (0 to 2) the caller asks readTally for; the original also keeps the weakest unit's strength and a nation kept aside here: use a local name there |
| VA618 | tallySide | the tally side (0 or 1) the caller asks readTally for; the original also keeps the count of free units, the weakest unit's number and a loop's side here: use a local name there |
| VA629 | savedValue | an address or a unit or slot kept from a tally or a loop (a tally word's address, the nearest unit found, the troops' slot) |
| VA653 | workA | first working value of B's small routines: the byte just read from a unit, slot or nation, a distance's absolute dx, a flag, a region; a loop's own counter in the data reads |
| VA66E | downFlag | 1 when the objective is south of the origin (oy > py); also 0 when stepToNeighbour reads the x table |
| VA6D7 | workB | second working value: the high bit or part of a byte just read, a distance's absolute dy, a tile code, a direction code (15 + a direction), a tally's count of units |
| L50A3 | showWindow | C's window on (x, y), with its pauses and the marker (the presenter draws it too) |
| L50BE | showCursor | C's cursor on (x, y) (the presenter draws it too) |
| L5351 | findDirection | the direction from (px, py) towards (ox, oy), and the distance |
| L53C0 | readGatheringPoint | a gathering point's square from the table, for key |
| L53F5 | readCapital | a nation's capital square |
| L5417 | readTally | read one tally: its strength and count of units for tally side and band |
| L54D7 | stepToNeighbour | one step from (px, py) in a direction: the neighbour's square and whether it is off the map |
| L5578 | assignTarget | "assign": poke a slot's target square and its objective byte (nation + 32 x order) |
| L55B0 | readClassTotal | read a class's word from the class table |
| L55D8 | workOutForceSize | how many foot units and leaders may join once the strength wanted is reached |
| L56E5 | listUnitsInSquare | list a square's units into UN+0 on, with their count and the first one's side |
| L575C | readTerrain | a square's tile code and terrain |
| L5874 | searchForUnits | the search for a side's units near (px, py) within range |
| L58EF | readTroops | a unit's troops, quality and item |
| L59A5 | readUnitNation | a unit's nation, and whether it is carried |
| L5A1F | readFatigue | a unit's fatigue and ordinal |
| L5A50 | readUnitType | a unit's type and owner |
| L5ADA | readSlotSquare | a slot's square in a side's list |
| L5B0E | readNationStatus | a nation's status and low part |
| L5BAA | readSlotObjective | a slot's objective byte, split into order and nation |
| L5CB3 | workOutStrength | turn a unit's troops into its strength |
| L5D21 | computerSideDelay | module A's delay on a computer side's screens (the presenter's 1500 passes); not B's own |
| L5D6F | tallyByBand | the tally of a side's units around (px, py) by distance band |
| L5EEF | measureDistance | the distance between (px, py) and (ox, oy) |
| L5F29 | tallyByClass | the troops of the found units by class |
| L60A8 | swapForStronger | the swap: a stronger unit next to the objective takes the place of the weakest on it |
| L633D | gatherForce | give the objective units within 8, then 20, squares |
| L6542 | findRegion | a square's region (0 to 13) |
| L6775 | addWizardOrDragon | add the nearest free wizard and the nearest free dragon to the objective |
| L6F5B | chooseInvasionTarget | the first nation on the target list that can be invaded |
| L7074 | launchInvasion | the invasion's objective: the capital or key square, the free strength, the invasion force |
| L712D | holdKeySquares | Silvanesti's, Solanthus's and the Clerist Tower's key squares |
| L7300 | sendReserves | each reserve goes to the nearest safe place |
| L74C9 | checkPlaceSafe | whether (px, py) is a safe place for a reserve |
| L7575 | offerCavalryToNordmaar | offer the Highlord's mercenary cavalry to an objective in Nordmaar |
| L75AF | offerUnitsInRange | offer units a to b to the objective |
| L75F3 | joinObjective | give a unit the objective if it is free and suitable |
| L78B7 | chooseNextTarget | the next nation on the target list after the invasion's |
| L7935 | directFleets | the fleets (Part 19): the landing square and each fleet's orders |
| L7B61 | directOneFleet | one fleet's orders |
| L7D3F | sailTowardsTroops | a water square next to the troops a fleet picks up |
| L7E15 | findCoastalSquare | a coastal square by the landing |
| L7EC0 | orderTroops | the order for the troops a fleet picks up |
| L7EFF | orderFleet | the fleet's own objective |
| L7F26 | sortFreeUnits | sort the slots with no target into reserves and free units |
| L8141 | sendFreeUnit | a free unit's goal |
| L8386 | strikeWeakCapital | a weakly held Whitestone capital: the units sent against it (Part 15) |
| L85AF | setObjective | work out what one objective needs and give it units |
| L88DC | meetStrongThreat | an objective with a strong threat near |
| L8A90 | buildInvasionForce | the invasion's force (order 3) |
| L8BCB | keepUnitsOnObjective | give the objective back the units that already have it |
| L8C7F | sumFreeStrength | the strength of the side's units with no target |
| L8CF5 | findKeySquareHolder | who holds a key square |
| L8D32 | holdOrAttackKeySquare | hold or attack a key square |
| L8DB6 | sendCitadels | the citadels' targets (Part 20) |
| L8E3B | setWaypoints | every Highlord unit's waypoint (Part 21) |
| L8FA3 | lookUpRoute | a unit's route entry from the route table |
| L91B0 | finishObjectives | B's end: the landing square written, the pause, return 3 |
| l6f5b | chooseInvasionTarget | a case variant of L6F5B (a test's spelling) |
| setVA6D7 | setWorkB | a test's helper name: "set" + workB's old name |

## Part 1: the start (L51AE, L914C)

1. Set strategy = the byte RX+50.
2. With a screen: the text of "The screen", item 1.
3. Read DATA items 0–49 into NA+0 to NA+49, in order, then items 50–103 into NA+80 to NA+133.
   This sets no named value: the counter and the item read are the step's own, not named
   values. (The original's are workA and workB, left as 54 and 15; Part 5 sets both before it
   reads either, so nothing can tell.)

## Part 2: reading units, slots and nations

These small routines read a unit's fields. Each sets exactly the values listed.

- **readTroops** (L58EF; a unit's troops): workA = the byte U1 + unit; workB = INT(workA / 128); str
  = (the byte U0 + unit) + 256 × workB; workC = workA − 128 × workB; quality = INT(workC / 15); item
  = workC − 15 × quality.
- **readUnitNation** (L59A5; its nation): workA = the byte U3 + unit; carrying = INT(workA / 128);
  workB = workA − 128 × carrying; unitNation = workB − 32 × INT(workB / 32).
- **readFatigue** (L5A1F): workA = the byte U5 + unit; fatigue = INT(workA / 10); ordinal = workA −
  10 × fatigue.
- **readUnitType** (L5A50): workA = the byte U6 + unit; utype = INT(workA / 3); owner = workA − 3 ×
  utype.
- **readSlotSquare** (L5ADA; a slot's square): slotEntry = slot + 180 × side; px = the byte UD + 4 ×
  slotEntry; py = the byte UD + 1 + 4 × slotEntry.
- **readNationStatus** (L5B0E; a nation's status): workA = the byte TU + 607 + unitNation; status =
  INT(workA / 50); low = workA − 50 × status. (unitNation here is whatever nation number the caller
  put there: B uses unitNation for any nation number.)
- **readSlotObjective** (L5BAA; a slot's objective): workA = the byte OBJ + slot; slotOrder =
  INT(workA / 32); slotNation = workA − 32 × slotOrder.
- **readCapital** (L53F5; a capital): ox = the byte NA + 2 × nation; oy = the byte NA + 2 × nation +
  1.
- **readGatheringPoint** (L53C0; a gathering point): ox = the byte NA + 80 + 2 × key; oy = the byte
  NA + 81 + 2 × key.
- **assignTarget, "assign"** (L5578): poke TGX + slot with tx, TGY + slot with ty, and OBJ + slot
  with nation + 32 × order. (slot can be 255: the bytes TGX + 255, TGY + 255 and OBJ + 255 are then
  written, as in the original: "The limits".)

## Part 3: a unit's strength (workOutStrength), and the tallies

**workOutStrength** (L5CB3) turns str (a unit's troops, from readTroops) into its strength, for the
unit whose utype, quality and number are set:

1. If utype is 6 (a citadel): return (str stays its troops).
2. If utype is 7 or 9: str = 50 + (utype = 9) × (300 + 350 × opening). (A leader is 50, a wizard
   700 while opening is 1 and 350 after.)
3. Run readFatigue (fatigue; workA).
4. workB = 1 + (utype = 5) × (149 + 150 × opening). (A dragon counts 300 times its troops while
   opening is 1, 150 times after.)
5. str = INT((str × workB) × ((80 − fatigue + 10 × quality) / 400)), with the FAC ("Comparisons
   and the FAC"): the product str × workB and the sum 80 − fatigue + 10 × quality are whole numbers
   (stored); then the FAC divides the sum by 400, multiplies that quotient by the product, and
   takes INT, in that order, with no rounding to a stored value between. 200 troops of quality 3,
   fatigue 0, give 54, not 55.

**The tallies** (the bytes NA+50 to NA+67): for tally side t (0 or 1) and band b (0, 1, 2), the word
at NA + 50 + 9t + 3b is a strength and the byte NA + 52 + 9t + 3b a count of units. **readTally**
(L5417) reads one: savedValue = NA + 50 + 9 × tallySide + 3 × tallyBand; bandStrength = the word at
savedValue; workB = the byte savedValue + 2. (tallySide is the tally side and tallyBand the band,
set by the caller.)

**The classes** (the words NA+68 to NA+79): class c's word at NA + 68 + 2c. **readClassTotal**
(L55B0): workB = the word at NA + 68 + 2 × workA.

## Part 4: the map routines and the other small steps

- **searchForUnits, the search** (L5874): `searchUnits` with originSlot 255, originSide seer,
  targetSide sought, x = px, y = py, budget 255, facing 0, arcTest 128, range = range + 1,
  defaultHeight 5, stopAtFirst 0; its hits go to the pages object's `search` (`pages.search`). So
  it finds sought's units at a search distance of range or less, nearest first:
  the page byte 2304 is their number, 2305 + i the i-th one's slot (in sought's list), 2433 + i its
  search distance, and 255 every byte after them. It sets no B value.
- **listUnitsInSquare, a square's units** (L56E5): `unitsInSquare` at (qx, qy), given to the pages
  object's `square`. Then count (unitsHere) = 0, and while the page byte $0880 + count (read
  directly from the pages object's first page, never through its stale reader) is below 255 and
  count is below 11: poke UN + count with it, and count + 1. workA is left as the last byte read
  (the 255, or the twelfth slot). Then foundCount = the page byte $0800 (read directly the same
  way): the first unit's side (the Highlord's units come first), 255 for an empty square. So it
  writes UN+0 to UN+10 with up to 11 slots.
- **readTerrain, a square's terrain** (L575C): tile = `tileCode` at (qx, qy) (the original's PEEK
  841 after CALL 3483); workB = tile; terrain = the byte TU + 94 + tile.
- **measureDistance, the distance** (L5EEF): workA = |px − ox|; workB = |py − oy|; d = the larger.
- **findDirection, a direction** (L5351): run measureDistance; downFlag = (oy > py). If workA = 0:
  dir = 1 + 4 × downFlag (N or S); return. If workB = 0: dir = 3 + 4 × (ox < px) (E or W); return.
  Otherwise dir = 8 − 2 × downFlag (NW or SW), and if ox > px, dir = 2 + 2 × downFlag (NE or SE).
- **stepToNeighbour, a step** (L54D7): from (px, py), bandStrength steps in direction workB − 15.
  downFlag = 0; workA = (the byte DT + workB + 8 × downFlag) − 1; downFlag = 1; qx = px + workA ×
  bandStrength; workA = (the byte DT + workB + 8) − 1; qy = py + workA × bandStrength; then workA =
  1 if qx < 0, qx > maxX, qy < 0 or qy > maxY, else 0. (B only calls it with bandStrength = 1 and
  workB = 15 + a direction 1 to 8 (dir, or Part 19's loop over the eight directions): one step to
  the neighbour in that direction.)
- **findRegion, a square's region** (L6542; 0–13), for the square (px, py), into workA, the first
  that fits: 13 if px > 63; 10 if 20 < px < 34 and py < 29; 0 if 33 < px < 49 and py > 33; 1 if px >
  48 and py > 33; 2 if 33 < px < 43 and 26 < py < 34; 3 if 42 < px < 49 and 26 < py < 34; 4 if 42 <
  px < 49 and 20 < py < 27; 8 if 38 < px < 43 and py < 12; 7 if px > 42 and py < 12; 6 if px > 46
  and 11 < py < 21; 5 if px > 48 and 20 < py < 34; 9 if 33 < px < 47 and py < 27; 11 if px < 34 and
  py > 28; otherwise 12.

## Part 5: the totals and the level (L6916–L6D80)

1. side = mover = the byte TU+1; enemy = 1 − mover; turn = the byte TU; opening = 1.
2. If turn is 1: poke RX+52 to RX+76 with 0, and OBJ+0 to OBJ+179 with 219.
3. Poke TU+6 to TU+45 and TU+222 to TU+261 with 0.
4. **The totals.** For unit = 0 to 254:
   1. Run readUnitType. If owner is 2: next.
   2. Run readTroops. If str is 0: next.
   3. slot = the byte U7 + unit; run readSlotSquare (in side, the mover's list, whatever the unit's
      owner); run readUnitNation. If px is 255 and carrying is 0: next.
   4. Add str to the word at TU + 6 + 20 × owner + 2 × utype (workA = that address; workB = the
      new total; workC its high byte and workD its low byte, poked in that order). **The low
      byte rule**: if workC is above 255, poke its low byte (workC − 256 ×
      INT(workC / 256)) and keep workC as it is.
   5. Run workOutStrength, and add str (now the strength) to the word at TU + 222 + 20 × owner + 2 ×
      utype the same way, with the low byte rule for the high byte.
5. opening = 0; invasion = 255.
6. The side totals (the words read are the troops at TU+6… and the strengths at TU+222…; owner 0
   is the Highlord's, owner 1 Whitestone's): hlFleets = the Highlord's fleets' troops (the word
   at TU+10); wsDragons = Whitestone's dragons' troops (the word at TU+36). workB is left as
   wsDragons. (The original also sums each side's troops and strengths of infantry, cavalry and
   Draconians, and of pegasi and griffons, and the Highlord's dragons, into values never read.)
7. hlStrength = 1 + the sum of the ten words at TU+222 to TU+241; wsStrength = 1 + the sum of the
   ten at TU+242 to TU+261. (utype is left as 10.)
8. **The level.** If hlStrength > 10 × wsStrength: workD = 100. Otherwise workD = INT(10 ×
   (hlStrength / wsStrength)) with the FAC (the division first, then × 10, then INT: 900 / 1000
   gives 8, not 9), and if that is below 1, workD = 1. Then level = INT((workD + 1) / 2) − 1; if
   level > 8 or wsDragons is 0, level = 8. Poke RX+51 with INT(level / 3).
9. **The targets cleared.** side = mover. For slot = 0 to the byte TU + 332 + side: run
   readSlotSquare; if px < 255, poke TGX + slot and TGY + slot with 255. (The objectives are not
   cleared.)
10. cut = 0; fallback = 255; concentrate = 0; alwaysZero = 0; shorten = 0; hold = 0.

In words: the level is about (Highlord's strength ÷ Whitestone's) × 5, less 1, from 0 to 8, and
8 whenever Whitestone has no dragons; RX+51 is 0, 1 or 2 (C reads it). Both strengths count every
unit of the side with troops that is carried or whose slot number has a square in the mover's list
(for the mover's own units, those on the map; for the other side's, the test reads the mover's
slot of the same number, step 4.3), with dragons at 300 times their troops and wizards at 700
(opening), whichever side moves.

## Part 6: the order of the work (L6D86–L6F4B, L7104, sendReserves)

After Part 5:

1. **Neraka** (order 0): key = 12; nation = 12; run readCapital (ox, oy = (41, 21)); px, py = ox,
   oy; order = 0; run setObjective (Part 7).
2. **The side's own nations** (order 1): side = mover. For key = 0 to 24: unitNation = key; run
   readNationStatus; if status is not side (as last set: the mover, "The side B plays for"), or key
   is 12 or 10: next. nation = key; run readCapital; px, py = ox, oy; order = 1; run setObjective.
3. **Whitestone's nations with one of the Highlord's units on the capital** (order 2): side = mover.
   For key = 0 to 24:
   1. unitNation = key; run readNationStatus; if status is not 1, or key is 10: next.
   2. nation = key; run readCapital; px, py = ox, oy; order = 2; seer = 1; sought = 0; side = mover;
      tallySide = 0; wide = 0; workD = 2305; run tallyByBand (Part 7). (This adds to tally side 0
      without clearing it.)
   3. If the page byte 2433 is below 1 (the nearest unit found is at search distance 0: on the
      capital; 255 when none was found): px, py = ox, oy; run setObjective. (The original tests "U5
      > 0 AND PEEK(2433) < 1"; U5 is the address $D4FB, always above 0.)
4. order = 3. If level ≥ 4: **the invasion** (Part 14: chooseInvasionTarget, then launchInvasion if
   a nation was chosen).
5. shorten = 55; run **strikeWeakCapital** (L8386; Part 15); order = 3; shorten = 0.
6. Run **chooseNextTarget** (L78B7; Part 16). If level ≥ 4: run **holdKeySquares** (L712D; Part 16).
7. **sendReserves** (L7300): run sortFreeUnits and the free units (Part 17), the reserves (Part 18),
   the fleets (directFleets, Part 19), the citadels (sendCitadels, Part 20), the waypoints
   (setWaypoints, Part 21) and the end (finishObjectives, Part 22), in that order.

## Part 7: an objective (setObjective, tallyByBand, tallyByClass)

**setObjective** (L85AF) works out what one objective needs and gives it units. On entry: key (the
objective's nation, 0–24), nation (the same), order (0–3), ox, oy (its square: the capital, or Part
14's square) and px, py = ox, oy.

1. got = 0; dragonsAdded = 0; foot = 0; leaders = 0; wizardsAdded = 0. Poke NA+50 to NA+67 with
   0 (workA is left as 18).
2. bonus = 0. If order is 0: bonus = turn, and if turn > 15 and wsDragons is 0, bonus = 15.
3. **The enemy near** (always Whitestone's units): workD = 2305; seer = 0; sought = 1; side = enemy;
   tallySide = 1; wide = (order ≠ 3). Run tallyByBand. enemies = talliedUnits; enemyStr =
   talliedStrength; near = nearestOrCount.
4. **The side's own near** (always the Highlord's units): seer = 1; sought = 0; side = mover; wide =
   0; tallySide = 0; px, py = ox, oy. Run tallyByBand. owns = talliedUnits; ownStr =
   talliedStrength.
5. tallySide = 0; tallyBand = 2; run readTally; side = mover; foundCount = workB (the own units at
   distance 0); hereStr = bandStrength. Run tallyByClass.
6. If order is 3: run **buildInvasionForce** (L8A90; Part 9) and return.
7. Unless order is 0 and wsDragons > 0 (then go to step 8):
   1. **No enemy near** (enemies = 0): wanted = 150 − 30 × (order = 1) − 60 × (order > 1) + 10 ×
      bonus. Run swapForStronger (Part 11), then gatherForce (Part 12); return.
   2. **The nearest enemy 5 or more away** (near ≥ 5): wanted = 170 − 70 × (order = 1) − 130 ×
      (order > 1) + 10 × bonus. workA = INT(enemyStr × (5 / 10)) (the FAC: exact). If workA >
      wanted and order is 0, wanted = workA. Run swapForStronger, then gatherForce; return.
   3. **The nearest enemy 3 or 4 away (2 to 4 for Neraka)** (near ≥ 3 − (order = 0)): tallySide = 1;
      tallyBand = 0; run readTally; side = mover; foundCount = workB (the enemy's units in band 0);
      hereStr = bandStrength; run tallyByClass; workA = 0; run readClassTotal. tallySide = 1;
      tallyBand = 1; run readTally; enemyStr = bandStrength; tallyBand = 2; run readTally; enemyStr
      = enemyStr + bandStrength. wanted = 200 − 100 × (order = 1) − 175 × (order > 1) + 10 × bonus.
      workA = INT(enemyStr × (7 / 10)) (the FAC: 0.7 × enemyStr less 1 when enemyStr is a multiple
      of 10 above 0, else the whole part). If workA > wanted and order is 0, wanted = workA. If
      order is 0, near is 3 and enemyStr > 250, run addWizardOrDragon (Part 10). Run
      swapForStronger, then gatherForce; return.
8. Otherwise **a strong threat**: Part 8 (meetStrongThreat).

So the strength wanted, by order (0 Neraka, 1 own nation, 2 Whitestone's nation with a unit on
its capital), before the turn bonus:

| Nearest enemy | Neraka (0) | Own (1) | Whitestone's (2) |
|---|---|---|---|
| none within reach | 150 | 120 | 90 |
| 5 or more | 170, or half the enemy's strength | 100 | 40 |
| 3–4 (Neraka 2–4) | 200, or 0.7 × the enemy's (bands 1 and 2) | 100 | 25 |
| nearer (Part 8) | 250, or 0.7 × the enemy's | 100 | 50 |

with + 10 × bonus (+ 8 × bonus in Part 8) for Neraka; and for Neraka with Whitestone owning a
dragon, always Part 8.

**tallyByBand, the tally by distance band** (L5D6F), around (px, py), into tally side tallySide:

1. talliedUnits = 0; talliedStrength = 0; range = 6 + 3 × wide; nearestOrCount = range.
2. Run searchForUnits (the search: sought's units within range of (px, py)). foundCount = the page
   byte 2304 (their number). If it is 0: return.
3. If order < 3 and foundCount > 10: foundCount = 10.
4. slot = the page byte 2305 (the nearest); run readSlotSquare (in side's list); run measureDistance
   (d from that slot's square to (ox, oy)). If d > range: return. nearestOrCount = d.
5. For loopIndex = 0 to foundCount − 1:
   1. slot = the page byte workD + loopIndex (B always has workD = 2305 here); unit = the byte SL +
      slot + 180 × side; run readSlotSquare; run measureDistance.
   2. If d > 4 + 2 × wide: loopIndex = foundCount (the loop ends).
   3. Otherwise: run readTroops, readUnitType and workOutStrength (str = the unit's strength).
      tallyBand = (d < 1 + 2 × wide) + (d < 2 + 3 × wide). Run readTally. bandStrength =
      bandStrength + str; workB = workB + 1; workA = INT(bandStrength / 256); workC = bandStrength −
      256 × workA; poke savedValue with workA, savedValue + 1 with workC and savedValue + 2 with
      workB, each with the low byte rule (Part 5, step 4.4: workA and workB can pass 255; workC
      cannot). talliedUnits = talliedUnits + 1; talliedStrength = talliedStrength + str.

So nearestOrCount is the distance of the nearest unit found (or range when there is none, or it is
out of range), and a unit's band is 2 on the square (d = 0; with wide, d ≤ 2), 1 next to it (d = 1;
with wide, d 3–4), 0 further out, to 4 (with wide, d 5–6); units further out end the count. The
distance in step 4 and in the bands is measureDistance's, from the unit's square to (ox, oy); the
units come in the search's order.

**tallyByClass, the troops by class** (L5F29), of the first foundCount units of the last search:

1. unreadCount = 0. Poke NA+68 to NA+79 with 0 (workA is left as 12). If foundCount is 0: return.
2. For loopIndex = 0 to foundCount − 1:
   1. slot = the page byte 2305 + loopIndex; unit = the byte SL + slot + 180 × side.
   2. If slot is 255 or unit is 255: loopIndex = foundCount (the loop ends).
   3. Otherwise: run readTroops and readUnitType. workC = the class: 1 for a fleet, 2 for a pegasus,
      griffon or citadel, 3 for a dragon, 4 for a leader, 5 for a wizard, else 0. unreadCount =
      unreadCount + (workC is 1 or 2). savedValue = NA + 68 + 2 × workC; workA = str + the word at
      savedValue; workB = INT(workA / 256); workD = workA − 256 × workB; poke savedValue with workB
      (with the low byte rule) and savedValue + 1 with workD.

What tallyByClass writes (NA+68 to NA+79, which Part 21 overwrites) is read only by step 7.3's
readClassTotal, whose workB the next readTally there replaces at once; unreadCount is never read. So
only tallyByClass's scratch values (loopIndex, slot, unit, workC, savedValue, workA, workB, workD
and those of readTroops and readUnitType) carry on, and step 7.3 then sets them again.

## Part 8: a strong threat, and the `neraka` fix (L88DC–L8A8F)

1. tallySide = 1; tallyBand = 1; run readTally; enemyStr = bandStrength; tallyBand = 2; run
   readTally; enemyStr = enemyStr + bandStrength. (Whitestone's strength in bands 1 and 2: within 1
   of (ox, oy), or within 4 when wide, which it is for orders 0 to 2.)
2. If order is 2: tries = 0; workA = 2 − 2 × (enemyStr > 2 × ownStr and near = 0 and enemyStr >
   90); poke RX + 52 + key with workA. If workA is 0: return. (So the byte is 0 when Whitestone's
   units on and around its capital outweigh the Highlord's twice over (ownStr is the Highlord's
   strength whichever side moves: Part 7, step 4), and 2 otherwise. Part 16 reads
   Solanthus's.) The original's test of order 0 here is inside this branch, so it never holds:
   step 3 is never reached in the original's way.
3. **The `neraka` fix** (`fixed(ctx, 'neraka')`; the fix is tested here, after step 2,
   for every order): if the fix is on, order is 0, wsDragons > 0 and enemyStr > 500:
   concentrate = 1; level = 3; wanted = 1000; go to step 6.
4. wanted = 250 − 150 × (order = 1) − 200 × (order > 1) + 8 × bonus. workA = INT(enemyStr × (7 /
   10)) (the FAC, as in Part 7). If workA > wanted and order is 0, wanted = workA.
5. If order > 1, turn < 3 or enemyStr < 200: run swapForStronger, then gatherForce; return.
6. **More dragons and wizards** (L8A3C): repeat: run addWizardOrDragon; tries = tries + 1; until not
   (tries < 5 − 3 × order + 3 × concentrate and dragonsAdded < 16 + 14 × concentrate). (tries is as
   last set: 0 for Neraka, the first setObjective; for an own nation it carries from earlier, so
   addWizardOrDragon runs once there if tries is 1 or more, and at most twice.)
7. Run swapForStronger, then gatherForce.

In words: Part 8 is reached when Whitestone's nearest unit is within 2 of an own nation's capital
(within 1 of Neraka's, or anywhere when Whitestone has a dragon), or on and around a Whitestone
capital with a Highlord unit on it. Neraka or an own nation facing 200 or more of Whitestone's
strength within 4 (from turn 3) gets dragons and wizards first. With the fix, a Whitestone force
over 500 by Neraka while Whitestone has a dragon makes the Highlord **concentrate**: every free unit
falls back on Neraka (Part 17), Neraka wants 1,000 and gets up to 8 of addWizardOrDragon's calls
(tries runs from 0 to 8), ending early once dragonsAdded reaches 30 troops (when not concentrating,
Neraka's limits are 5 calls and 16 troops), strikeWeakCapital is skipped (Part 15), and level 3
means no invasion and no holdKeySquares this turn (RX+51 was written before). Without the fix (the
original), none of this happens.

## Part 9: the invasion force (buildInvasionForce)

On entry (from setObjective with order 3): key = nation = the nation invaded, enemyStr =
Whitestone's strength within 4 of (ox, oy) (all three bands, wide being 0), freeStr from
sumFreeStrength (Part 14).

1. downFlag = 0. wanted = enemyStr × (3 − (enemyStr > 500)).
2. If wanted > freeStr × (7 / 10): wanted = INT(freeStr × (7 / 10)) (the FAC: 0.7 × freeStr less
   1 when freeStr is a multiple of 10 above 0, else the whole part). The comparison is with the
   **unrounded FAC** of the chain (FAC = 10; 7 ÷ FAC; freeStr × FAC, not stored), under the
   FCOMP rule (`reading.md`, "What a comparison compares"). For a freeStr that is a multiple of
   10 the FAC is just below 0.7 × freeStr (freeStr 10: 6.99999999…, mantissa $DF $FF $FF $FF with
   rounding byte $C0, which a store would round to 7), and FCOMP compares it unrounded. So a
   wanted of exactly 0.7 × freeStr (7 for 10, 700 for 1,000) is above it, and is cut to INT(...),
   one less. For every other freeStr, 0.7 × freeStr is not a whole number and the answer is the
   same as with the stored value. (Checked with the ROM's FCOMP on the ROM's FAC for every
   multiple of 10 from 10 to 20,000, and with `fac.ts` for every other freeStr to 20,000.)
3. unitNation = key; run readNationStatus.
4. If status is 2 (neutral), or key is 15 or 19: wanted = 600 − 200 × (key = 15) (Palanthus 400,
   the rest 600); go to step 6.
5. Otherwise, if key is 18 (Silvanesti, allied to Whitestone): qx, qy = (48, 38); run
   listUnitsInSquare. If no unit is there (unitsHere = 0), or unitsHere > 0 and the first unit's
   side foundCount is 0: wanted = 90, and go to step 8.
6. If key is 7: wanted = 0.
7. Repeat: run addWizardOrDragon; tries = tries + 1; until not ((dragonsAdded + 2 × wizardsAdded <
   13 or got < wanted × (65 / 100)) and tries < 8). (tries is as last set. wanted × (65 / 100) is
   the stored value; compared with whole numbers it gives the same answers as the exact 0.65 ×
   wanted, and so does the original's comparison with the FAC: checked against the ROM for wanted 1
   to 30,000.)
8. Run keepUnitsOnObjective (Part 11), then gatherForce (Part 12).

## Part 10: adding a wizard or a dragon (addWizardOrDragon)

The Highlord's three wizards are units 213–215 and its dragons units 29–36, whoever moves.

1. If order is 1 and key is 7 or 17 (Khur, Sanction): return.
2. tx, ty = ox, oy.
3. For talliedUnits = (wizardsAdded > 1) to 1 (pass 0 the wizards, pass 1 the dragons):
   1. range = 80 − shorten.
   2. For unit = 213 − 184 × talliedUnits to 215 − 179 × talliedUnits:
      1. workA = the byte UN+23 (the side with the initiative).
      2. If shorten > 0, talliedUnits is 0 and (workA is 0 or bandStrength > 0): next (no wizard
         while the Highlord has the initiative, or when bandStrength, as last set, is above 0).
      3. slot = the byte U7 + unit. If slot is 255: next. If the byte TGX + slot is below 255 and
         key < 25: next (it has a target already; with key 30, Part 15, or 27, Part 16's
         holdOrAttackKeySquare, it is taken anyway).
      4. Run readSlotSquare (in side's list) and measureDistance. If d < range: savedValue = unit;
         range = d.
   3. If range ≤ 79 − shorten (one was found): unit = savedValue; slot = the byte U7 + unit; run
      readTroops and readUnitType; workB = (utype = 5); dragonsAdded = dragonsAdded + workB × str
      (its troops); wizardsAdded = wizardsAdded + 1 − workB; run workOutStrength; assign (tx, ty,
      nation, order); got = got + str.

So each call adds the nearest free wizard within 79 (24 with shorten) and the nearest free dragon,
nearest by measureDistance's distance from the slot's square to the objective; ties go to the lower
unit number ("free": with no target, unless key is 27 or 30, which take any). A unit's owner and
troops are not checked. Once two wizards have been added to an objective, only dragons are.

## Part 11: units already on the objective (keepUnitsOnObjective), and the swap (swapForStronger)

**keepUnitsOnObjective** (L8BCB) gives the objective back the units of the last search that already
had it:

1. If turn is 1: return.
2. tx, ty = ox, oy.
3. For loopIndex = 1 to owns:
   1. slot = the page byte 2304 + loopIndex; run readSlotSquare. If px is 255: next.
   2. Run readSlotObjective. If slotNation is not nation: next.
   3. Run readUnitType. If utype is 5 or 9 and order < 3: next.
   4. unit = the byte SL + slot + 180 × side; run joinObjective (Part 13). If got ≥ wanted:
      loopIndex = 255.

("The last search" is the one in setObjective's step 4: the Highlord's units around the objective;
owns is the number of them within 4. When owns is 0 the loop still runs once, with the page byte
2305: 255 when nothing was found, "The limits".)

**swapForStronger, the swap** (L60A8):

1. Run keepUnitsOnObjective. If near > 2, got ≥ wanted or turn < 3: return.
2. nearestOrCount = 0. tallySide = 0; tallyBand = 2; run readTally; ownOnSquare = workB; workD =
   bandStrength. tallyBand = 1; run readTally; unitsHere = workB; ownNextStrength = bandStrength.
   (The own units on the square, and next to it.)
3. If ownOnSquare + unitsHere < 2 or unitsHere is 0: return.
4. **The weakest on the square**: tallyBand = 2048. For loopIndex = 1 to ownOnSquare: slot = the
   page byte 2304 + loopIndex; if slot is not 255: unit = the byte SL + slot + 180 × side; run
   readTroops, readUnitType and workOutStrength; if str < tallyBand and utype is 0, 1, 3, 4 or 8:
   tallyBand = str; tallySide = unit. (With ownOnSquare 0, no own unit on the square, the loop still
   runs once, for loopIndex = 1: the first unit the search found, not on the square, may be taken as
   the weakest.)
5. If tallyBand is 2048: return.
6. **The strongest next to it**: foundCount = 0. For loopIndex = ownOnSquare + 1 to ownOnSquare +
   unitsHere: slot = the page byte 2304 + loopIndex; if slot is not 255: unit = the byte SL + slot +
   180 × side; run readTroops, readUnitType and workOutStrength; if str > foundCount and utype is
   not 2 or 6: foundCount = str; savedValue = unit.
7. If foundCount is 0, or foundCount ≤ tallyBand: return.
8. **The swap**: unit = tallySide; slot = the byte U7 + unit; run readSlotSquare; tx, ty = px, py.
   unitsHere = order; tallyBand = nation. unit = savedValue; slot = the byte U7 + unit; run
   readSlotSquare; assign (the strong unit takes the objective, at the weak unit's square); run
   readTroops, readUnitType and workOutStrength; got = got + str. unit = tallySide; slot = the byte
   U7 + unit; tx, ty = px, py (the strong unit's square); nation = 27; order = 5; assign (the weak
   unit is freed, sent to the strong unit's square). Run readSlotObjective; if slotNation = key
   (never: it was just set to 27), run readTroops, readUnitType and workOutStrength and got = got −
   str. order = unitsHere; nation = tallyBand.

The page positions 1 to ownOnSquare are taken as the units on the square and the next unitsHere as
those next to it: the search's order, nearest first. The strong unit is reassigned whatever its
objective was.

## Part 12: gathering the force (gatherForce, offerCavalryToNordmaar)

**gatherForce** (L633D) gives the objective units within 8 squares (8 − cut), then 20 (20 − cut) if
that was not enough:

1. range = 8 − cut; passCounter = 0.
2. If order is 0: unitNation = 24; run readNationStatus; wanted = wanted + 75 × (status = 1) (Neraka
   wants 75 more when Zhakar is Whitestone's ally).
3. **A pass**: qx, qy = ox, oy; tx, ty = ox, oy; seer = enemy; sought = mover; side = mover; px,
   py = ox, oy; run searchForUnits. nearestOrCount = the page byte 2304.
4. If nearestOrCount is not 0:
   1. If key is 13 and order is not 1: run offerCavalryToNordmaar.
   2. For loopIndex = passCounter to nearestOrCount − 1:
      1. slot = the page byte 2305 + loopIndex; unit = the byte SL + slot + 180 × side; run
         joinObjective; run workOutForceSize (Part 13). workC = (got > wanted).
      2. If got ≥ wanted: if foot > workA + (workB − workC × (near > 2)) and (order is not 3 or
         leaders > workB + 1 + workD): loopIndex = 255; got = wanted.
      3. If foot is 2 and (key is 8, 11 or 17, or hold is 1): loopIndex = 255; got = wanted.
   3. If got ≥ wanted, or cut > 0: return.
5. If key is 8 or 11: return. range = range + 12; passCounter = nearestOrCount. If range ≥ 24:
   return. Go to step 3.

So there are at most two passes, and the second starts at the first's count: its loop starts at
the first unit the first pass did not see. **When the second pass finds no more units** than the
first, its loop still runs once, at the place past the last hit: slot 255 ("The limits").

**offerCavalryToNordmaar, the Highlord's cavalry offered to Nordmaar** (L7575; Neraka's two
mercenary cavalry, 27 and 28, Lemish's, 177 and 178, and Tarsis's, 182 to 184) (when key is 13 and
order is not 1): for each pair (a, b) of (27, 28), (177, 178) and (182, 184): workA = a; workB = b;
run offerUnitsInRange.

**offerUnitsInRange** (L75AF): for unit = workA to workB: slot = the byte U7 + unit; run
readUnitType; run readTroops; if owner is 0 and str > 0, run joinObjective.

**The loop's end.** The loop runs from workA to b, the limit worked out when its FOR starts (the
value workB had then, which is the pair's b: workB = b is set just before), and it is not worked
out again: whatever a pass writes to workB does not move the end. So each pair runs to its end
whichever way its passes go: unit 27 and 28; 177 and 178; 182, 183 and 184 (seven passes in all
when the offer runs), and unit is left at b + 1. A pass writes workB all the same (readTroops sets
it to the troops' high bit, 0 or 1, and joinObjective sets it again on most of its paths: the
nation byte, workOutForceSize's leader need, the troops' bit, the distance's absolute dy, a tile
code, or 1 from workOutStrength), and workA likewise: what the offer leaves in them is what the
last pass (the last unit of the last pair, 184) left, and gatherForce's step 4.2 reads it "as
last set". So the second unit of each pair, and Tarsis's third, are offered the objective each
time the offer runs. Checked in the
emulator: `atComputerTurn` at turn 8 with Nordmaar the target (RX+25 = 13) and its
status made 2: the original ran offerUnitsInRange's body 7 times and gave Neraka's cavalry unit
28 (slot 9) the objective.

## Part 13: a unit joins (joinObjective), and how many units are enough (workOutForceSize)

**joinObjective** (L75F3) gives slot (unit) the objective at (tx, ty), if it is free and suitable.
It returns at the first step that says so:

1. If the byte TGX + slot is below 255 (it has a target): return.
2. Run readUnitType. If utype is 5, 6, 9 or 2: return.
3. Run readUnitNation. If unitNation is 5, 9 or 22 (Kaolyn, Lemish, Throtyl) and tx > 34: return.
4. Run workOutForceSize. If got ≥ wanted: if (foot > workA + (workB − (got > wanted)) and utype is
   0, 1 or 8) or (leaders > workB + 1 + workD and utype is 7): return.
5. Run readTroops, readFatigue and readSlotObjective.
6. If str (its troops) < 50 − 20 × cut + (order = 3) × (50 − 4 × quality) and utype is 0, 1, 3, 4
   or 8: return. (A weak unit stays: below 50 troops, or 50 + (50 − 4 × quality) for an attack,
   and below 50 − 80 = never during Part 15's gathering.)
7. Run readSlotSquare and measureDistance (d from the unit's square to (ox, oy)).
8. If (px > 62 and d > 2) or (px < 20 and py < 28 and d > 4): return.
9. If tx is 48, ty is 38 and py > 39: return.
10. If d > 2: qx, qy = px, py; run readTerrain; if terrain is 9, 15 or 18 (a port city, dwarven fort
    or fortified city): return.
11. If order is 3: run readUnitNation; if unitNation is 0 (Blode) and key is not 24 or 18: return.
12. unitsHere = tx. If tx is 38, ty is 48 and (utype < 2 or utype > 6): tx = 37.
13. foot = foot + (utype is 0, 1 or 8); leaders = leaders + (utype = 7).
14. Run workOutStrength; assign; got = got + str. tx = unitsHere.

**workOutForceSize** (L55D8), the force's size (sets workB, workA and workD):

1. workB = (order = 0) (the leaders over which no more join: 1 + this + workD).
2. workA = 1 + (near < 3) + (order = 3) × (2 + INT(wanted / 140)) (INT of the FAC's quotient,
   which is exact here).
3. workD = INT(workA × (7 / 10)) with the FAC (one less than 0.7 × workA when workA is a
   multiple of 10: 10 gives 6).
4. If key is 18: workA = 4.

So once the strength wanted is reached, foot units still join until there are more than workA +
(order = 0) − (got > wanted) of them, workA being 1 + (near < 3), plus 2 + INT(wanted / 140) for an
attack (4 for key 18); and leaders until there are more than 1 + (order = 0) + workD. (gatherForce's
own test, Part 12, takes (got > wanted) only when near > 2.)

## Part 14: the invasion's target (chooseInvasionTarget, launchInvasion, sumFreeStrength)

**chooseInvasionTarget** (L6F5B; when level ≥ 4): side = mover. For place = 0 to 24:

1. unitNation = the byte RX + 25 + place; key = unitNation; run readNationStatus.
2. If status is 0 or above 2, or the nation is above 24, 10 or 5: next.
3. nation = key; run readCapital.
4. If key is 1, 3, 14 or 19 (the knight countries): px, py = ox, oy; seer = 0; sought = 1; range =
   2; run searchForUnits; if the page byte 2304 is 0 (no Whitestone unit within 2 of the capital):
   next.
5. invasion = unitNation; listPlace = place + 1; place = 25 (the loop ends).

If invasion is not 255, run **launchInvasion** (L7074):

1. unitNation = invasion; nation = invasion; key = invasion; run readCapital; qx, qy = ox, oy; run
   listUnitsInSquare. If unitsHere > 0 and foundCount is 0 (a Highlord unit holds the capital):
   return.
2. If invasion is 18: qx, qy = (47, 38); run listUnitsInSquare; if unitsHere > 0 and foundCount is
   1: ox, oy = (47, 38).
3. Run **sumFreeStrength** (L8C7F): freeStr = 0; for slot = 0 to the byte TU + 332 + side: run
   readSlotSquare; if px is not 255: unit = the byte SL + slot + 180 × side; if the byte TGX + slot
   is 255, run readTroops, readUnitType and workOutStrength and freeStr = freeStr + str.
4. px, py = ox, oy; run setObjective (order is 3: Part 9).

## Part 15: a weakly held Whitestone capital (strikeWeakCapital)

Run with shorten = 55 (Part 6, step 5).

1. If concentrate is 1: return.
2. side = mover.
3. For key = 0 to 24 (the limit 24 fixed at the start: when a pass sets key to 30, the loop
   ends after it):
   1. unitNation = key; run readNationStatus. If status is not 1: next.
   2. If unitNation is invasion, 10, 18 or 19: next.
   3. nation = key; run readCapital; px, py = ox, oy.
   4. seer = 1; sought = 0; range = 4; run searchForUnits; unitsHere = the page byte 2304 (the
      Highlord's units within 4 of the capital).
   5. seer = 0; sought = 1; range = 3; run searchForUnits (Whitestone's units within 3).
   6. workA = (key is 1, 3 or 14).
   7. If the page byte 2304 is 0 (no Whitestone unit within 3): if workA is 1, next; otherwise go
      to step 14 (the original's ON … GOTO, L8586 and L85AB).
   8. bandStrength = 0. For nearestOrCount = 0 to (the page byte 2304) − 1: slot = the page byte
      2305 + nearestOrCount; unit = the byte SL + 180 + slot (Whitestone's list); run readTroops,
      readUnitType and workOutStrength; bandStrength = bandStrength + str.
   9. If bandStrength > 90: next.
   10. If key is not 0, 5, 6, 7 or 9, and is not 18 or above other than 20 (so key is 1–4, 8,
       10–17 or 20): fallback = key.
   11. If unitsHere is 0: key = 30 (the loop ends); next.
   12. near = 0; foot = 0; leaders = 6; cut = 4; order = 1; wanted = 300. Run gatherForce (Part 12:
       the mover's units within 4, then 16, of the capital; it stops after a pass that finds any).
       got is not set here: it is as last set, by the last objective worked on before Part 15 (Part
       14's invasion, or Part 6's last setObjective), so the first unit gatherForce offers may
       already find got ≥ wanted. hold is as last set too (0, from Part 5).
   13. cut = 0.
   14. key = 30 (the loop ends); wizardsAdded = 0; run addWizardOrDragon (Part 10, with shorten 55:
       within 24); if the byte UN+23 is 0, run addWizardOrDragon again. addWizardOrDragon assigns
       with nation = this pass's key, tx, ty = the capital, and order as last set: 1 when step 12
       ran, otherwise 3 (Part 6, step 4). Its wizard test reads bandStrength as last set: step 8's
       sum when steps 8 to 13 ran (gatherForce does not change it); otherwise whatever set it last
       (an earlier pass's step 8, or a part before Part 15).

In words: the first Whitestone ally (other than the invasion's target, the Maelstrom, Silvanesti
and Solanthus) whose capital is weakly held ends the loop, and is the one the Highlord goes for,
one way or the other:
- **Whitestone units within 3, with 90 strength or less** (steps 8 to 14): if a Highlord unit is
  within 4, the Highlord's units within 4 (then 16) gather for a 300-strength attack (order 1), and
  a dragon or two within 24 (and a wizard, when Whitestone has the initiative and bandStrength is 0)
  are sent too. If no Highlord unit is within 4, nothing is sent at all (step 11 ends the loop
  before step 14). This nation is also the fleets' fallback target (Part 19), if it is one of those
  listed in step 10.
- **No Whitestone unit within 3** (step 7 to step 14; not Caergoth, Gunthar or Northern Ergoth,
  which are passed over): no gathering and no test for Highlord units near. Only step 14 runs: the
  nearest dragon within 24 of the capital (and a wizard too when Whitestone has the initiative and
  bandStrength, as last set before this pass, is 0), and a second dragon when the Highlord has the
  initiative (UN+23 = 0); with order 3 (Part 6, step 4). No fallback is set.

## Part 16: the next target (chooseNextTarget); Silvanesti, Solanthus and the Clerist Tower

**chooseNextTarget** (L78B7), the next nation on the list after the invasion's:

1. next = 255; nextX = 255.
2. Repeat: unitNation = the byte RX + 25 + listPlace; run readNationStatus; if unitNation is 255:
   return; if status is 0 or above 2: listPlace = listPlace + 1, and repeat.
3. If unitNation < 25: next = unitNation; nation = next; run readCapital; nextX = ox; nextY = oy.

(listPlace is Part 14's place + 1, or 0 when Part 14 did not run or found no nation.)

**findKeySquareHolder** (L8CF5), a key square's holder, at (qx, qy): got = 0; ox, oy = qx, qy; run
listUnitsInSquare; workB = 0; if unitsHere is 0, return; workB = 1 + (foundCount is not side). (0:
empty; 1: the first unit is side's; 2: the enemy's.)

**holdOrAttackKeySquare** (L8D32), hold or attack a key square: tries = 0; wanted = 90; order = 1.
If workB < 2: hold = 1. Otherwise: hold = 0; wanted = 500 + 75 × unitsHere (unitsHere as
findKeySquareHolder left it: the number of units on the square); order = 3; then repeat: tries =
tries + 1; if not (tries < 3 + 5 × (keyHeld < 2)), stop; run addWizardOrDragon. (So addWizardOrDragon runs 7 times when keyHeld < 2, else 2.) Then key
= 27; near = 6; run gatherForce (Part 12).

What holdOrAttackKeySquare reads as last set, and does not set:

- nation (below), ox, oy (findKeySquareHolder's square), and got (0, from findKeySquareHolder).
- foot and leaders: never reset here or in findKeySquareHolder, so they carry from the last
  gatherForce or setObjective (Part 15's step 12, or before), and from one key square to the next.
- wizardsAdded and dragonsAdded: carried the same way (wizardsAdded decides whether
  addWizardOrDragon still tries a wizard, Part 10).
- key, during the addWizardOrDragon calls (key is set to 27 only after them): 18 at Silvanesti's
  first square, 27 at its other squares (left by the first holdOrAttackKeySquare), 19 at
  Solanthus's, and at the Tower 27 if Solanthus's holdOrAttackKeySquare ran, else 19. With key 27,
  addWizardOrDragon takes a dragon or wizard that already has a target (Part 10, step 3.2.3: the
  test is key < 25), so an attack on a later key square can take back the dragons and wizards just
  given to an earlier one. With key 27 in gatherForce, a Blode unit never joins an attack (Part 13,
  step 11).

**holdKeySquares** (L712D; when level ≥ 4), with "hold or attack" meaning: if workB < 2, or workB is
2 and keyHeld < 2, run holdOrAttackKeySquare as it is; otherwise set workB = 0 and run
holdOrAttackKeySquare (the square is held, not attacked).

1. **Silvanesti.** key = 18; unitNation = 18; run readNationStatus. If status is 1 and invasion is
   18:
   1. nation = 18; run readCapital; qx, qy = ox, oy (48, 38); run findKeySquareHolder; keyHeld =
      workB.
   2. qx, qy = (49, 41); run findKeySquareHolder; run holdOrAttackKeySquare.
   3. qx, qy = (43, 37); run findKeySquareHolder; hold or attack.
   4. qx, qy = (47, 41); run findKeySquareHolder; hold or attack.
2. **Solanthus.** hold = 0; key = 19; unitNation = 19; workA = the byte RX + 52 + 19. If it is not
   0: nation = 19; run readCapital; qx, qy = ox, oy (27, 20); run findKeySquareHolder; keyHeld =
   workB; qx, qy = (25, 21); run findKeySquareHolder; if workB < 2, or workB is 2 and keyHeld < 2,
   run holdOrAttackKeySquare (otherwise nothing).
3. **The Clerist Tower.** px, py = (25, 15); range = 5; seer = 1; sought = 0; run searchForUnits; if
   the page byte 2304 is 0 (no Highlord unit within 5): return. unit = 200; run readUnitType; if
   owner is not 1: return. qx, qy = (25, 15); keyHeld = 0; run findKeySquareHolder; run
   holdOrAttackKeySquare.

The key squares' objectives take nation as last set (holdOrAttackKeySquare, addWizardOrDragon and
gatherForce never set it): 18 for Silvanesti's; 19 for Solanthus's square. For the Tower: 19 if
Solanthus's branch ran (the byte RX + 52 + 19 not 0); otherwise 18 if Silvanesti's branch ran;
otherwise whatever was last set before holdKeySquares (chooseNextTarget's next, when it found one;
else Part 15's or an earlier part's).

## Part 17: the free units (sortFreeUnits, sendFreeUnit)

**sortFreeUnits** (L7F26) sorts the side's slots that have no target yet (side is the mover here:
the parts before it always leave it so; it stays so through Part 18):

1. tallyBand = 0; tries = 0; tallySide = 0 (the count of free units); ownOnSquare = 255.
2. For loopIndex = 0 to the byte TU + 332 + side:
   1. slot = loopIndex; unit = the byte SL + slot + 180 × side. If unit is 255: next.
   2. Run readSlotSquare. If px is 255, or the byte TGX + slot is below 255: next.
   3. Run readTroops, readFatigue, readUnitType and readSlotObjective.
   4. If utype is 0, 1 or 8 and px < 20 (the far west): tx, ty = px, py; nation = 27; order = 5;
      assign; next.
   5. Run readUnitNation. If unitNation is 5, 9 or 22: nation = unitNation; run readCapital; tx, ty
      = ox, oy; assign (with order as last set); next. (Units of Kaolyn, Lemish and Throtyl go
      home.)
   6. order = 4. Unless (px > 62 and utype is 0, 1 or 8) or utype is 2: if str (troops) > 49, or
      utype is 5, 6, 7 or 9, order = 5.
   7. If order is 4 or tallySide > 39: order = 4; slotNation = 27. Otherwise poke TU + 6 + tallySide
      with slot, and tallySide = tallySide + 1.
   8. Poke OBJ + slot with slotNation + 32 × order. (A free unit keeps its old objective's nation;
      its target stays 255.)
3. If tallySide is 0, or invasion and next are both 255: return.
4. order = 5. For loopIndex = 0 to tallySide − 1: run sendFreeUnit for the free unit in slot = the
   byte TU + 6 + loopIndex.

So a reserve (order 4) is a fleet, a weak unit (troops below 50, other than dragons, citadels,
leaders and wizards), a foot unit east of column 62, or any unit past the first 40 free ones.

**sendFreeUnit** (L8141), a free unit's goal (unit = the byte SL + slot + 180 × side; run
readUnitType):

1. If concentrate is 1: nation = 12; tx, ty = (41, 21); assign; done.
2. If invasion is not 255:
   1. If invasion is 18 (and alwaysZero < 2, which always holds, or the unit is not a dragon): tx =
      47 + 2 × (unit is even); ty = 41; assign (nation as last set); done.
   2. workA = (unit > 3 and utype is 8). If invasion is 15 and next < 255: workA = 0.
   3. If utype is 9 or 5, or workA is 1: nation = invasion; run readCapital; tx, ty = ox, oy;
      assign; done.
3. Run readUnitNation. If unitNation is 0 (Blode's units): tx, ty = (41, 27); if strategy < 2, tx =
   43 + 4 × (unit > 57) and ty = 37 + 4 × (unit > 57); nation = 27; unitNation = 24 − 6 × (strategy
   < 2) (Zhakar, or Silvanesti); run readNationStatus; if status is 2, tx, ty = (39, 30); assign;
   done.
4. If unitNation is 9 or 22: nation = unitNation; run readCapital; tx, ty = ox, oy; assign; done.
   (Never: step 2.5 of sortFreeUnits sent them home.)
5. If next is 255: done (the slot keeps order 5 and no target).
6. nation = next; tx, ty = nextX, nextY; assign.

## Part 18: the reserves (sendReserves, checkPlaceSafe)

For loopIndex = 0 to the byte TU + 332 + side (empty slots are not skipped):

1. slot = loopIndex; unit = the byte SL + slot + 180 × side; run readSlotObjective; order =
   slotOrder; run readUnitType. If order is not 4, or utype is 2: next.
2. best = 255; run readSlotSquare; tx, ty = px, py.
3. If px > 62: run readUnitNation; nation = unitNation; run readCapital; tx, ty = ox, oy.
4. Otherwise, for tallySide = 0 to 1, and inside it for key = 0 to 24 + 2 × tallySide (each limit
   fixed at its loop's start), **a place** (L73A2):
   1. d = 255.
   2. If tallySide is 1: run readGatheringPoint (gathering point key); run measureDistance.
   3. If tallySide is 0: unitNation = key; nation = key; run readNationStatus; if key is 8, 10 or
      11, or status is 1, 2 or 3: next; run readCapital (the capital); run measureDistance.
   4. If d > best: next.
   5. px, py = ox, oy; run checkPlaceSafe; run readSlotSquare (px, py are the slot's square again).
      If tries is 0: next.
   6. best = d; qx, qy = ox, oy. If best < 4: key = 255; tallySide = 1 (both loops end).
5. nation = 27; order = 4; assign.

**checkPlaceSafe** (L74C9), whether (px, py) is a safe place (tries = 1) or not (0):

1. seer = mover; sought = enemy; range = 4; run searchForUnits; foundCount = the page byte 2304;
   bandStrength = the page byte 2433.
2. seer = enemy; sought = mover; run searchForUnits (range still 4).
3. tries = 0. If foundCount > 0 and bandStrength < the page byte 2433: return (an enemy unit is
   nearer than any of the mover's; the byte is 255 when the mover has none within 4).
4. If px < 63: qx, qy = px, py; run listUnitsInSquare; if unitsHere > 2 and foundCount is side:
   return (three or more units there, the mover's first).
5. tries = 1; tx, ty = ox, oy.

In words: each reserve goes to the nearest safe place (by measureDistance's distance; on a tie the
last found, since step 4.4 skips only a place further than best, and a safe place at the same
distance replaces it), among the capitals of the Highlord's allies and conquests (status 0 or 4,
whichever side B plays for; not Kothas, the Maelstrom or Mithas) and then the 27 gathering points,
stopping at the first safe one within 3; it stays where it is if none is safe; east of column 62 it
goes to its own nation's capital.

## Part 19: the fleets (L7935–L7F20)

1. ox, oy = (15, 22); passCounter = 0.
2. If hlFleets is 0: return (landX and landY stay 0).
3. If invasion is 0, 5, 6, 7, 9, 10, 17, 19, or above 21 (255 among them): invasion = fallback.
4. If invasion is not 255: nation = invasion; run readCapital; then if invasion has a coast square
   in the table below, ox, oy = that square (otherwise the capital stays).
5. landX, landY = ox, oy; nextX, nextY = ox, oy.
6. For loopIndex = 0 to the byte TU + 332 (the Highlord's last slot): **a fleet** (directOneFleet),
   below.

| Invasion | Coast square |
|---|---|
| 1 Caergoth | 24, 27 |
| 2 Goodlund | 57, 25 |
| 3 Gunthar | 3, 22 |
| 4 Hylo | 18, 18 |
| 8 Kothas | 65, 17 |
| 11 Mithas | 65, 11 |
| 13 Nordmaar | 47, 4 |
| 14 Northern Ergoth | 13, 20 |
| 15 Palanthus | 25, 10 |
| 16 Qualinesti, 20 Tarsis, 21 Thorbardin | 25, 35 |
| 18 Silvanesti | 48, 40 |

**A fleet** (directOneFleet), for slot = loopIndex in the Highlord's list (no side term):

1. unit = the byte SL + slot. If unit is 255: next. Run readUnitType; if utype is not 2: next.
2. tx, ty = nextX, nextY; ox, oy = nextX, nextY; carryIndex = 0; fleetSlot = slot.
3. Run readUnitNation; poke U3 + unit with 32 + unitNation + 128 × carrying (patrol on: bits 5–6 =
   1).
4. If invasion is 255: qx, qy = landX, landY; go to step 11's second half (only the fleet's own
   objective, orderFleet).
5. side = 0; run readSlotSquare (the fleet's square).
6. If carrying is 1, or (passCounter > 6 and px < 60): go to step 10. Run measureDistance; if d < 5:
   go to step 10.
7. seer = 1; sought = 0; range = 6 − 4 × (px > 62); run searchForUnits; if the page byte 2304 is 0:
   go to step 10.
8. **Troops to carry**: for carryIndex = 0 to (the page byte 2304) − 1: slot = the page byte 2305 +
   carryIndex; unit = the byte SL + slot; run readUnitType; if utype is 0, 1 or 8: run
   readSlotObjective, and if slotOrder > 2 (attack, reserve or free): carryIndex = 255 and
   savedValue = slot. If, after the loop, carryIndex < 200 (none found): go to step 10.
9. **A water square next to them** (sailTowardsTroops): run readSlotSquare (the troops' square, slot
   being theirs); ox, oy = px, py; slot = fleetSlot; run readSlotSquare (the fleet's square);
   nearestOrCount = 0; qx, qy = ox, oy. Repeat:
   1. Run findDirection (dir, and d, from (px, py) towards (ox, oy)).
   2. If d is 0: workA = 0. Otherwise: workB = dir + 15; bandStrength = 1; run stepToNeighbour; if
      it is off the map (workA = 1), go to step 10; run readTerrain; workA = 1 if terrain is 7, 9,
      10 or 11, or tile < 19, else 0.
   3. If workA is 0 or terrain is 9: ox, oy = qx, qy; qx, qy = px, py; go to step 11.
   4. nearestOrCount = nearestOrCount + 1; px, py = qx, qy; if nearestOrCount ≥ 10, go to step 10.
      Repeat.
10. **A coastal square by the landing** (findCoastalSquare): px, py = tx, ty (nextX, nextY, from
    step 2); bandStrength = 1; for dirIndex = 1 to 8: workB = dirIndex + 15; run stepToNeighbour
    (qx, qy = the neighbour in direction dirIndex); if it is off the map (workA = 1): next.
    Otherwise run readTerrain; workA = 1 if terrain is 7, 9, 10 or 11, or tile < 21, else 0; if
    workA is 1: dirIndex = 8 (the loop ends) and landX, landY = qx, qy.
11. **The orders** (orderTroops): order = 2; nation = 27. If carryIndex > 200 (troops were found):
    slot = savedValue; tx, ty = ox, oy; assign; passCounter = passCounter + 1. Then (orderFleet):
    order = 2; nation = 27; slot = fleetSlot; tx, ty = qx, qy; assign.

In words: every fleet heads for the invasion's coast. On the way, a fleet that is empty, more
than 4 from it, and has foot units with orders 3 to 5 of the Highlord's within 6 (2 east of
column 62) picks one up: it sails towards them until the next step would be land (or a port), and
the troops are sent to that land square, the fleet to the last water square. Otherwise (or after
seven pick-ups west of column 60) the fleet's target is the first water square found around the
landing square, N to NW (or, when none is, the NW neighbour), and that square also becomes
landX, landY for C. When troops were found but the sail towards them fails (off the map, or 10
steps), step 11 still gives the troops the order, with their own square as target (ox, oy as step
9 set them), and counts them in passCounter; the fleet goes to the square step 10 found. With no
invasion and no fallback, each fleet's target is the landing square (the default (15, 22)).

## Part 20: the citadels (sendCitadels)

For unit = 210 to 212: slot = the byte U7 + unit; run readSlotSquare (in side's list, as last set: 0
after any fleet reached step 5, else the mover). If slot is 255 or px is 255: next. nation = 12;
order = 1; tx = 40 + (unit = 211); ty = 20 + 2 × (unit = 212); assign. (210 to (40, 20), 211 to (41,
20), 212 to (40, 22).)

## Part 21: the waypoints (setWaypoints, lookUpRoute)

1. Read DATA items 104–243 into NA+0 to NA+139 (the route table). As in Part 1, this sets no
   named value (the original's counter workA and item workB, left as 140 and 26, are set again
   before anything reads them).
2. side = 0. For slot = 0 to the byte TU + 332 (the Highlord's slots):
   1. unit = the byte SL + slot; run readSlotSquare. If unit is 255 or px is 255: next.
   2. ox = the byte TGX + slot; oy = the byte TGY + slot; qx, qy = ox, oy. Run readUnitType and
      measureDistance.
   3. If utype is 0, 1, 7 or 8 and d ≥ 2: nextX, nextY = ox, oy; run lookUpRoute.
   4. If ox is 48, oy is 38, utype is not 5 and d > 1: ox = 47.
   5. Poke TGX + slot with ox, TGY + slot with oy, U8 + unit with qx and U9 + unit with qy.

**lookUpRoute** (L8FA3), the route (d is not changed):

1. Run findRegion (the unit's square's region); unitRegion = workA.
2. px, py = ox, oy; run findRegion (the target's region); workC = workA. qx, qy = ox, oy.
3. workD = 0. If workC is 12 or 13: workD = 4. Otherwise route = the string for region workC ("B's
   DATA"), and workD = the number made by its two digits at positions 2 × unitRegion + 1 and 2 ×
   unitRegion + 2.
4. ox = the byte NA + 4 × workD; oy = the byte NA + 4 × workD + 1; if either is 0, ox, oy = nextX,
   nextY.
5. qx = the byte NA + 4 × workD + 2; qy = the byte NA + 4 × workD + 3; if either is 0, qx, qy =
   nextX, nextY.

So a foot unit or leader 2 or more from its target gets, from the route table, a new target (the
entry's first square) and a next square U8, U9 (its second), each the real target when the entry
has none. Every other unit keeps its target, and U8, U9 are the target. Then a target of (48,
38), Silvanesti's capital, becomes (47, 38) for any unit but a dragon more than 1 away (step 4),
while U8, U9 keep what step 2 or lookUpRoute gave (so (48, 38) when they were the target). A unit
with no target (255, 255) keeps it: its target's region is 13, and entry 4 is all 0. Fleets,
dragons and the rest use the target as it is (but for that change to (47, 38)).

## Part 22: the end (finishObjectives)

1. Poke UN with landX and UN+1 with landY.
2. With a screen: `work(39000000, 'highlordObjectives')`, `home()`, `poke(9, 3)`.
3. Return 3 (C).

## The pause, and without a screen

B's one pause is Part 22's `work` of 39,000,000 cycles with the label `highlordObjectives` (the
time measured in the original from a save state made during B to C's start; the original's time
is its work's, which varies: "Where the remake differs from the original", 2). It waits for no key:
there is
no poll and no `KeyWait`. Without a screen B makes no screen action at all (no text, no `work`,
no `home`, no poke of 9) and changes the state block exactly as with one.

## Calls to the foundations

| Call | Where | The original |
|---|---|---|
| `searchUnits` + `pages.search` | searchForUnits (Parts 6, 7, 12, 14, 15, 16, 18, 19) | POKEs 813, 815, 816, 817, 819, 823, 838, 843 and 846; CALL 3516; PEEK of $0900 on |
| `unitsInSquare` + `pages.square` | listUnitsInSquare (Parts 9, 14, 16, 18) | POKE $08, $09; CALL 3477; PEEK of $0800 and $0880 on |
| `tileCode` | readTerrain (Parts 13, 19) | POKE $08, $09; CALL 3483; PEEK 841 |
| `tables.maxX`, `maxY` | stepToNeighbour (Part 19) | PEEK 3218, 3219 |
| `pages.read` | every page byte from $0900 | PEEK |

The pages object is made once, when B starts, with `ctx.strayRead` as its `stale`. B never
writes the pages itself (no `pages.poke`) and never reads them from an earlier module.

## The draws

None. B draws no random number and names no keyed stream (`docs/rules/reading.md`, "Keyed
streams"). Its result depends only on the state block, its DATA, the tables and the `neraka`
fix.

## The write table

What B writes in the state block, and where:

| Bytes | Part | Value |
|---|---|---|
| NA+0 to NA+49 | 1, then 21 | the capitals; at the end the route table |
| NA+50 to NA+67 | 7 | the tallies; at the end the route table |
| NA+68 to NA+79 | 7 (tallyByClass) | the troops by class; at the end the route table |
| NA+80 to NA+133 | 1, then 21 | the gathering points; at the end the route table |
| NA+134 to NA+139 | 21 | the route table's last 6 bytes |
| TU+6 to TU+45 | 5, 17 | the troops by owner and type; TU + 6 + i then the i-th free unit's slot |
| TU+222 to TU+261 | 5 | the strengths by owner and type |
| RX+51 | 5 | INT(level / 3) |
| RX+52 to RX+76 | 5 (turn 1: 0), 8 | RX + 52 + key: 0 or 2 for a Whitestone capital with a Highlord unit on it |
| OBJ+0 to OBJ+179 | 5 (turn 1: 219), assign, 17 | each slot's objective |
| OBJ+255 ($E803) | assign | the phantom slot 255's ("The limits"); the address is UD + 75, the fourth byte of the Highlord's slot 18's position |
| TGX + slot, TGY + slot (slot 0–179) | 5 (255), assign, 21 | each slot's target |
| TGX + 255, TGY + 255 (NA+441, NA+621) | assign | the phantom slot 255's |
| UN+0 to UN+10 | listUnitsInSquare (Parts 9, 14, 16, 18) | the slots of a square's units |
| UN, UN+1 | 22 | landX, landY |
| U3 + unit | 19 | the Highlord's fleets: patrol bits set to 1 |
| U8 + unit, U9 + unit | 21 | the Highlord's units on the map: the next square |

Nothing else (checked in the emulator: every byte of the state block the original changed in B,
for the Highlord and for Whitestone at turn 8, is one the remake pokes, and every byte the remake
pokes is in this table). B reads, besides: TU, TU+1, TU+6 to TU+261 (its own totals), TU+94
on (terrain), TU+332 and TU+333, TU+607 on (statuses), TU+687 on (the direction table), UN+23,
RX+25 on, RX+50, RX+52 + 19, the unit arrays U0–U7, SL, UD, NA+0 to NA+139 (what it wrote there),
OBJ, TGX and TGY; and the foundations it calls read the state block for themselves
(`docs/rules/map-routines.md`). In main memory B writes nothing itself: the foundations' results
fill its pages object, and the poke of 9 at the end is the screen's.

## Comparisons and the FAC

B's arithmetic is whole numbers except these, each through `fac` (`docs/rules/reading.md`):

| Where | Formula | What the FAC gives |
|---|---|---|
| workOutStrength (Part 3) | INT(P × (k / 400)), P = str × workB, k = 80 − fatigue + 10 × quality | not always the exact INT: 200 × 110 / 400 gives 54; 100 × 80 / 400 gives 19 |
| Part 5 | INT(10 × (hlStrength / wsStrength)) | not always the exact INT: 900 / 1000 gives 8 |
| workOutForceSize (Part 13) | INT(wanted / 140) | exact |
| workOutForceSize | INT(workA × (7 / 10)) | one less at multiples of 10 |
| setObjective (Part 7) | INT(enemyStr × (5 / 10)) | exact |
| setObjective, meetStrongThreat (Parts 7, 8) | INT(enemyStr × (7 / 10)) | one less at multiples of 10 above 0 (checked to 20,000) |
| buildInvasionForce (Part 9) | wanted > freeStr × (7 / 10) | the FAC itself, unrounded (FCOMP): below 0.7 × freeStr at multiples of 10, so wanted = 0.7 × freeStr is above it (checked to 20,000) |
| buildInvasionForce | INT(freeStr × (7 / 10)) | one less at multiples of 10 above 0 |
| buildInvasionForce | got < wanted × (65 / 100) | the stored value; the same answers as exact for whole numbers, and as the original's FAC (checked to 30,000) |

The others (INT(x / 128), / 15, / 10, / 3, / 50, / 32, / 256, (workD + 1) / 2, level / 3) are of
whole numbers by whole numbers: plain integer division.

## The side B plays for

B plays for the mover, the byte TU+1 as it starts. The module table runs B when the side to move
is a computer side: UN+20 for the Highlord, UN+21 for Whitestone. In the remake only the
Highlord's computer runs B in a game (the computer Whitestone keeps UN+21 at 0 and plays through
the human modules); but the original runs B for Whitestone when UN+21 is 1, and the remake does the
same as the original there (checked in the emulator). So "mover", "enemy" and "side" in this doc
are the byte's side, and every fixed side the doc gives stays fixed. For Whitestone (mover 1) that
means:

- Part 5: the totals and the level are the same whichever side moves (the Highlord's strength over
  Whitestone's), and so is RX+51. Every unit's slot is read in the mover's list (readSlotSquare with
  side = mover), so a Highlord unit's position is read from Whitestone's list.
- Part 6: "own nations" are those of status 1 (Whitestone's allies); the "Whitestone's nations"
  loop is the same as for the Highlord (status 1, the Highlord's units on the capital).
- Part 7: the enemy tally searches Whitestone's units (sought 1) but reads their slots in the
  enemy's list (side = enemy = 0), and the own tally searches the Highlord's (sought 0) and reads
  them in the mover's list. So for Whitestone both tallies read slots in the other side's list
  (tallyByBand's distance check can then fail).
- Parts 10 and 20: the Highlord's unit numbers (wizards, dragons, citadels), their slots read in
  side's list.
- Part 15: always Whitestone's allies, Highlord units within 4 and Whitestone units within 3, in
  Whitestone's list.
- Parts 19 and 21: always the Highlord's slots (side 0): the fleets and the waypoints are the
  Highlord's, whoever moves.
- Part 18: the places are those of status 0 or 4 whoever moves.

So for Whitestone B writes objectives and targets for Whitestone's slots (Parts 7 to 18) while
the waypoints, U8 and U9 are made for the Highlord's slots. That is what the original does; it is
not the computer Whitestone of `src/ai/`.

## Playing on past turn 30

B reads the turn (the byte TU) only for: turn 1's clearing (Part 5, step 2); Neraka's bonus (Part 7,
step 2: the turn itself, capped at 15 only when Whitestone has no dragons); turn < 3 in
swapForStronger and Part 8's step 5; and turn 1 in keepUnitsOnObjective. No table is indexed by the
turn, year or season. So past turn 30 (to turn 200, `GameOptions.playOnOffered`) B works as before.
Only Neraka's wanted strength grows with the turn, and only while Whitestone has a dragon: Neraka
then always takes Part 8, where wanted is 250 + 8 × turn (1,850 at turn 200, before Part 8's 0.7 ×
enemyStr and gatherForce's 75 for Zhakar; 1,000 when concentrating). Without a Whitestone dragon the
bonus stops at 15 from turn 16, so Neraka's base (before the share of enemyStr) is at most 350 in
Part 7 and 370 in Part 8. These are whole numbers well within B's arithmetic.

## The limits

- **No units.** A side with no slots in use still runs every loop "for slot = 0 to the last slot"
  once: slot 0, skipped as empty (its unit 255 or its square 255), except in Part 18, which does not
  skip empty slots. A search that finds nothing gives 0 at 2304 and 255 at every other page byte.
  B's loops "to count − 1" are guarded by a test of the count, except keepUnitsOnObjective's (to
  owns: it runs once with owns 0) and swapForStronger's first (to ownOnSquare, which may be 0).
- **Slot 255.** A page byte past the last hit is 255, and B then uses slot 255 as any slot:
  - **gatherForce's second pass** (L633D) with no new unit (Part 12) runs joinObjective for slot
    255, unit = the byte SL + 255 + 180 × side (for side 0, Whitestone's slot 75's unit). Its target
    is the byte TGX + 255 = NA+441 (TGY + 75, slot 75's target row); if that is 255, the unit can
    join, and assign writes TGX + 255, TGY + 255 (NA+621) and OBJ + 255 ($E803). This happens in
    play, in the original too.
  - **keepUnitsOnObjective with owns 0** (L8BCB) reads slot 255 (page byte 2305): its square is the
    byte UD + 4 × (255 + 180 × side) (side 0: Whitestone's slot 75's), and it goes on if that is not
    255.
  - **Part 18** runs every slot, empty ones too: an empty slot whose objective byte still says
    order 4 (from an earlier turn), and whose utype, read from unit 255 (the byte U6 + 255, U7's
    first byte: unit 0's slot), is not 2, has its square read as 255, so px > 62: its target
    becomes the capital of the nation read from unit 255's U3 byte (the byte U3 + 255, U4's first
    byte), and its objective 155 (27 + 4 × 32).
  - tallyByClass and swapForStronger test for slot 255 and stop or skip.
- **A unit aboard a fleet.** Loading (D's LOAD, `docs/rules/movement.md`) sets the unit's U7 to
  255 and empties its slot (the byte SL + slot + 180 × side = 255). The carried unit's own U8
  holds the transport's unit number, and its own U3 gets bit 7 (carrying); the transport's U3
  gets bit 7 too, and the transport's cargo list is TU+252 on. So a carried unit has no slot and no
  square, and:
  - **Part 5** counts it: step 4.3 reads slot 255's square (the byte UD + 4 × (255 + 180 ×
    side)), but carrying is 1, so it is never skipped. Its troops and strength go into the totals
    and the level.
  - **The slot loops** never see it: Part 5's clearing, sumFreeStrength, sortFreeUnits (Part 17),
    the reserves (Part 18), the fleets (Part 19) and the waypoints (Part 21) go through slots, and
    its slot is empty. Part 17 skips the empty slot (unit 255) and Part 21 too; Part 18 does not
    skip empty slots, so the slot it left is handled as "Slot 255" above says for an empty slot (if
    its objective byte still says order 4, its target becomes the capital of the nation read from
    unit 255's U3 byte, not the carried unit's, and its objective 155).
  - **The searches** (searchForUnits, listUnitsInSquare) list the units in slots on the map, so it
    is never found.
  - **By unit number**: addWizardOrDragon (a carried wizard or dragon) and Part 20 (a carried
    citadel) read U7 = 255 and skip it. offerUnitsInRange (Part 12) does not test the slot: a
    carried unit of 27–28, 177–178 or 182–184 that is the Highlord's with troops runs joinObjective
    with slot 255, which goes on as the phantom slot 255 above does (its target byte is TGX + 255,
    NA+441).
- **A fleet with no sea square.** The search around the landing (Part 19, step 10) tries the
  eight neighbours: if none is water, landX, landY stay as they were and the fleet's target is the
  last neighbour tried (NW of the landing square). Part 19's two ways out of its walk (off the map,
  and 10 steps) are never taken, and step 10 never steps off the map:
  - the walk steps from the fleet's square towards the troops' square, both on the map, so every
    step lies between them; and the troops are within 6 (the search's range), so the walk reaches
    them (d = 0) in at most 6 steps;
  - every landing square (the coast squares, the capitals and (15, 22)) is at least 3 squares from
    the map's edge;
  - a fleet in a slot with no square (255) would search from (255, 255), where the search
    distance, never below the distance, finds no troops within 2, so it goes straight to step
    10. No game has such a fleet.

  With hlFleets 0 there is no fleet work and UN, UN+1 are 0, 0.
- **No dragon or leader.** addWizardOrDragon with no free wizard or dragon within reach adds
  nothing; its repeat loops end by their tries. A dead dragon's or wizard's slot (U7 = 255) is
  skipped; a unit's troops and owner are not checked.
- **The map's edge.** stepToNeighbour reports off the map (with maxX, maxY from the tables), and
  Part 19 handles it, though it never happens (above); no other part steps. B's fixed squares are
  all on the map but (38, 48) in joinObjective's step 12, which is off it (row 48), so it never
  matches.
- **A stack at its limit.** B never checks stacking; checkPlaceSafe avoids a square with three or
  more units, the mover's first. listUnitsInSquare lists at most 11 units (UN+0 to UN+10).
- **Big numbers.** A total, tally or class word above 65,535, or a tally's count above 255, does not
  fit: the compiled POKE stores the low byte, and so does B; it never throws. These are the only
  stores in B that can exceed 255: Part 5's totals (step
  4.4 and 4.5, the high bytes), tallyByBand's tallies (step 5.3, the high byte and the count) and
  tallyByClass's troops by class (step 2.3, the high byte). Every other byte B pokes is 0–255 by
  construction. No game comes near.
- **Lists.** RX+25 on holds nations 0–24 and 255 (`docs/rules/start.md`), and its position 23 is
  always 255, so chooseNextTarget's walk always ends within the list.

## The fix and the stray reads

- **`neraka`** (the rules group; `src/engine/fixes.ts`): Part 8, step 3, both ways. Off (the
  original, and every legacy record): the test is inside the order-2 branch and never holds, so
  concentrate stays 0. On: the test is made for every order after step 2, and holds for Neraka
  (order 0) when Whitestone has a dragon and more than 500 strength within 4 of Neraka (bands 1
  and 2, with wide). `fixes.test.ts`'s `neraka` test builds that case.
- **Stray reads: none reachable.** B reads main memory only through its pages object, and every
  read follows a fill by the same run of B: a search before every read from $0900 on, a square's
  listing before every read of $0800 and $0880 on (those two read directly from the pages
  object's first page). Every address
  read stays within $0900–$09FF (2304 + 255 at most) or $0800–$08FF. So `stale`
  (`ctx.strayRead`) is never called, and B's result is the same with `strayRead` given or not:
  checked in the emulator with `strayRead` given (no stray read).

## Where the remake differs from the original

The remake follows the original except in these two places.

1. **The map routines in main memory.** The original POKEs $08 and $09 before CALL 3477 and
   3483, and page 3 (813, 815, 816, 817, 819, 823, 838, 843, 846) before CALL 3516, and reads the
   results in main memory ($0800 on, $0900 on, 841, 3218, 3219). The remake makes none of
   those pokes and keeps the results in its pages object, `tileCode` and the tables.
2. **The pause.** The original's time in B is its own work's; the remake reports one fixed `work`
   of 39,000,000 cycles, which simulates the original's.
