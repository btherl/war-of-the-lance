# D's step rules: one step of movement (from module D)

This doc is D's rule for one step of movement: whether a unit may step from one square into the
next, what the step costs, and whether the unit may end its move there. It has two uses:

- **The step rules**, `StepRules` (`src/engine/api.ts`, with `Mover`, `Step` and `SquareLook`):
  `movementClass`, `MOUNTAIN_NATIONS`, `FOREST_NATIONS` and `stepRule`
  (`src/rules/movement/steps.ts`). The computer Whitestone (`src/ai/`) asks `stepRule` thousands
  of times a turn, on states and squares that are not the game's (a unit put on another square,
  squares marked as blocked); the rule must give the same answer for those as for the game's own.
- **The movement phase**, which uses it. "What the phase does around the rule", below, says
  once what D does before, between and after the rule's tests when a unit actually steps: the
  phase's own stops, paying for the step, the fatigue roll and its `'move'` key, the move on the
  map and the scratch bytes. The phase's doc (`docs/rules/movement.md`) points here for all of it.

Conventions are `docs/rules/reading.md`'s. Citations are D's addresses.

**What this doc describes** is the step as the remake's D makes it (`src/rules/movement/`),
which follows the original's code. The computer player's own search, `src/ai/reach.ts`, asks
`stepRule`; the last section lists what that search leaves out of the phase.

## Terms

- **The mover** is `stepRule`'s `m`: its side (0 the Highlord, 1 Whitestone), its unit number, its
  type, its nation and whether it is carrying units. Everything the rule knows of the mover comes
  from `m`: it never reads the mover's own bytes in the state. Its **class** is
  `movementClass(m.type)` (below), and every test of "the mover's type" is of `m.type`. (In the
  phase these are D's variables side, selectedUnit, utype, nation and carrying, each equal to the
  unit's own bytes when the step is made; the write table below says where each is set.)
- **The start square** is (x, y), `stepRule`'s `x` and `y`; **the target** is (nx, ny), the square
  one step away in direction `dir`. The rule is meant for a start square on the map; it reads the
  start square's map byte and asks `look` about it before anything else, whatever x and y are.
- **The listed units**: the list `look.units(nx, ny)` gives, cut to its first 11 entries; n is
  their number (0 to 11). Entry 0 is the first of them. In the game the list is DRAW.F's
  `unitsInSquare` (the Highlord's slots first, each side's in slot order), which D's listing copies,
  11 at most.
- **A slot's unit**: the unit in slot k of side d is the byte SL + k + 180 × d (SL = $D9F6).
- **A unit's type**: INT((the byte U6 + u) ÷ 3), U6 = $D5FA, for unit number u (any number 0–255
  read from a slot: the byte is read as it is).
- **A plain read**: the state block's byte at an address, as `StateBlock.peek` gives it, which
  fails for an address outside $D000–$FFFF. Every byte the rule reads is read this way.
- **A square's tile code**: the byte at $EDF8 + 70 × y + x, by a plain read, with bit 7
  cleared (0–127). Bit 7 is the square's occupied flag, which the rule never looks at.
- **A square's terrain**: the byte TU + 94 + c (TU = $DB6B, so $DBC9 + c), c the square's tile
  code. The terrain numbers are in "The terrains", below.
- **Whole numbers.** Every value the rule works with is a whole number, and every comparison is
  of whole numbers: the rule needs no FAC, and draws no random number. Each test below is stated
  for any whole number, whether or not the game ever gives it (an OP of 0 for a unit that has not
  moved, a nation of 31, a type of 9 carrying units, and so on).

## The movement class

`movementClass(type)` (L848E):

| Type | Name | Class |
|---|---|---|
| 0 | infantry | 0 (ground) |
| 1 | cavalry | 0 (ground) |
| 2 | fleet | 2 (fleet) |
| 3 | pegasus | 1 (air) |
| 4 | griffon | 1 (air) |
| 5 | dragon | 1 (air) |
| 6 | citadel | 1 (air) |
| 7 | leader | 0 (ground) |
| 8 | Draconian | 0 (ground) |
| 9 | wizard | 3 (wizard) |

Any other number is class 0. (D's formula: 2 if the type is 2, plus 1 if the type is above 2 and
below 7, plus 3 if the type is 9.) Leaders and Draconians are ground units; the citadel is an air
unit for the class, though stacking does not count it as a flier (below).

## The mountain and forest nations

`MOUNTAIN_NATIONS` (L5FBC), in this order:

| Nation | Name |
|---|---|
| 0 | Blode |
| 5 | Kaolyn |
| 6 | Kern |
| 21 | Thorbardin |
| 24 | Zhakar |

`FOREST_NATIONS` (L681B), in this order:

| Nation | Name |
|---|---|
| 2 | Goodlund |
| 4 | Hylo |
| 16 | Qualinesti |
| 18 | Silvanesti |

Both lists are by the mover's nation, never its race: a ground unit of a mountain nation may enter
mountains (step 14), and a ground unit of a forest nation pays nothing extra for forest (step 17).

## What the rule reads, and what it writes

**It writes nothing**: not the state block, not the tables, not `look`, not `m`. It draws no random
number and needs no context.

**Of `look`**, in this order, and only as far as the step gets:

1. `look.zoc(x, y)`, always, first (step 2).
2. `look.units(nx, ny)`, only when the target is on the map (step 5). Of its list the rule reads:
   - whether it is empty;
   - if not, entry 0's side, and nothing else of it yet; if that side is not the mover's, the step
     is refused there, and no other entry, nor entry 0's slot, is read;
   - otherwise, for each of the first 11 entries in order, its slot (step 7). Every entry's unit is
     looked up as a slot of **entry 0's side** (D's stacking uses the side of the first unit listed
     for all of them): the entries' own sides are not read after entry 0's.

   So a square that lists one of the mover's enemies first is refused before anything of its units
   but that first side is read. (This is what lets `reach.ts`'s `lookWith` stand in for a blocked
   square by putting an enemy entry first, whatever its slot.)
3. `look.zoc(nx, ny)`, only when the step has passed the country's tests (step 12).

`look.units` is never asked about the start square, and `look.zoc` about no square but these two.

**Of the tables** `t`: `maxX` and `maxY` (step 4), nothing else.

**Of the state block**, each a plain read of one byte (Terms):

| Bytes | Step | What |
|---|---|---|
| $EDF8 + 70 × y + x | 1 | the start square's map byte (its tile code) |
| TU + 94 + c ($DBC9 + c) | 1, 6 | the terrain of tile code c |
| TU + 687 + dir, TU + 695 + dir ($DE1A + dir, $DE22 + dir) | 3 | the direction's offsets, each plus 1 |
| $EDF8 + 70 × ny + nx | 6 | the target's map byte |
| SL + k + 180 × d ($D9F6 + …) | 7 | the unit of each listed slot k, d being entry 0's side |
| U6 + u ($D5FA + u) | 7 | each listed unit's type |
| $E42F + nx, then $E23B + … onwards | 11 | the country map: the column's offset, then its runs |
| U6 + 200 ($D6C2) | 11 | unit 200's type and owner (the Clerist Tower) |
| TU + 607 + country ($DDCA + country) | 11 | the country's status |

Nothing else of the state is read: not the mover's bytes, not the positions, not the occupied
flags (`look` stands for them).

## Names

The original's labels (L####) and variable addresses (V####) are given plain names here, and the
rest of this doc uses the names. A label stays in the text only as a citation, in parentheses where
the doc cites the original's code; a label cited only for a line inside a step (L6506 and the like)
has no name. A name is a camelCase noun for a value and a verb phrase or a place name for a step,
and a routine the code already has as a function has that function's name. The same names are in
`movement.md`'s table ("Names"): a name that has a row in both is one thing, with one name, and the
rows say the same. The values the doc already named (CX, CY, nx, ny, side, slot, unit, utype, nation
and the rest) are not listed. scratchA to scratchG are the compiler's scratch values, which many
places use for whatever they need. **One rule for them** (the same as `movement.md`'s): the variable
keeps its table name for the role its row lists first; every other role gets a local name that says
that role; and where a later routine reads the value across calls (so a plain local would change
behaviour), the code keeps it in the shared value and uses an alias that shares its storage. A
routine that sets a value for its caller to read (a flag, a count) is such a case, and each row
names the cases it knows of. The tests use no lowercase spellings.

| Original | Name | What it is |
|---|---|---|
| V9194 | fatigueRoll | the fatigue roll: 100 x the draw, stored (the compiler's temporary); the code's function fatigueRoll makes it |
| V9199 | refusedTries | how many directions the auto-move has tried after a refused step (0 at takeStepKey, plus 1 at each refusal) |
| V91D1 | transportUnit | the transport's unit number |
| V91E5 | enemySide | the enemy side the patrol search looked at; set, never read |
| V91F4 | moveCostCopy | moveCost kept after a step; set, never read |
| V91F9 | moveChoice | the MOVE menu's selection, 3 while auto-moving; 0 by hand |
| V91FE | distanceLeft | 5 by hand, the distance to the destination while auto-moving; 1 refuses a step that cannot stop |
| V9221 | scratchD | scratch. First role: the unit menu's item number. Other roles: a slot kept aside (LOAD), a column, a sum (RECON), a count. Across calls (alias): LOAD's count of candidates, which makeLoad reduces, and GET's list's column |
| V9226 | scratchE | scratch. First role: a row (the 23 of the main menu, the target's). Other roles: a nation (LOAD), a slot kept aside (ITEM), 63. Across calls (alias): the slot ITEM keeps aside until it is restored |
| V922B | fleetWater | the stacking step's flag for the fleet's water test |
| V9230 | scratchF | scratch. First role: a loop's counter. Other roles: its count, a sea flag, a type (LOAD). Across calls (alias): the count stacking leaves for the step, and DISPLAY UNITS' value, which it leaves as cargoCount |
| V9241 | limitsBroken | the number of stacking limits the square would break (0, 1 or 2); ITEM keeps the giver's item here |
| V9246 | fleetCount | the stacking count of fleets in the square |
| V924B | flierCount | the stacking count of fliers (pegasus, griffon, dragon) in the square |
| V9250 | bigCount | the stacking count of big units (infantry, cavalry, Draconians) in the square |
| V9255 | wantedDirection | the direction the next step goes: the key's, or the one towards the auto-move's destination |
| V925A | selectedUnit | the selected unit's number |
| V926E | stopValue | the step's stop value (0, 1 or 2): the step's cantStop, kept |
| V9273 | stepsTaken | auto-moving: the steps made in this move |
| V9278 | stepsSinceCheck | auto-moving: the steps since the last progress check (reset after 4) |
| V927D | lastDirection | the last step's direction, which AUTO MOVE never goes straight back along |
| V9282 | moveStartY | the row the move started from |
| V9287 | moveStartX | the column the move started from |
| V928C | previousY | the row of the square before the last step |
| V9291 | previousX | the column of the square before the last step |
| V929B | progressY | the row of the last progress check |
| V92A0 | progressX | the column of the last progress check |
| V92A5 | squaresAway | the distance from the cursor to the destination, or to the last progress check |
| V92AA | destY | the destination's row: the unit's square at the unit menu, where the unit ended its move, or UNLOAD's start square |
| V92AF | destX | the destination's column (as destY) |
| V92BE | keyMode | the key reader's mode |
| V932D | fortLevel | a unit's fort level (the U4 byte's upper part) |
| V937A | scratchG | scratch. First role: a loop's counter (GET's list, RECON, the orders' loop, ITEM, LOAD). Other roles: turn minus 1 (the heading), 0 or 1. Across calls (alias): the found flag search and patrolNearby set for their callers, and a loop's counter that a later place goes on with (GET's list, ITEM's candidates, LOAD's candidates) |
| V938B | searchReach | the search's range minus 1 (the search looks within this plus 1). Other role: UNLOAD's cargo index, which counts up across its places (an alias sharing storage, not a local) |
| V93D0 | scratchC | scratch. First role: the key reader's number of items. Other roles: 1, the year, a direction flag, a count. Across calls (alias): directionTowards' direction flag and patrolNearby's count, which their own routine reads on |
| V93D5 | scratchA | scratch. First role: the byte a load has just read. Other roles: the side (the heading), the gain (paying), the slot of the twelfth listed unit. Across calls (alias): the off-map flag oneStepAway sets for its callers, the flag cantPutDown sets, and directionTowards' read of distanceToDestination's value |
| V943B | scratchB | scratch. First role: the key's code, then the key reader's row length. Other roles: a zone-of-control flag, a mountain-nation flag, a slot, the season. Across calls (alias): the flags zocHere and mountainNation set for their callers, directionTowards' read of distanceToDestination's value, and the unload with no free slot, which reads the row length the UNLOAD menu's keys set |
| L50C8 | oneStepAway | the square one step away in a direction: nx, ny, and the off-map flag |
| L51FD | listing | the listing of the units in (nx, ny) |
| L5274 | terrainAt | the tile code and terrain of (nx, ny) |
| L52AA | zocHere | whether (nx, ny) is in the enemy's zone of control |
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
| L57EF | unitLines | the unit's lines 22 and 23 |
| L5A35 | bottomLine | the bottom line: the terrain and country under the cursor, then the cursor |
| L5E35 | distanceToCheckpoint | the distance from the cursor to the last progress check |
| L5FBC | mountainNation | a flag for a mountain nation (the rule's list MOUNTAIN_NATIONS) |
| L5FF9 | baseline | the move's baseline for ABORT |
| L60DE | cargoList | the transport's cargo, read from the units' bytes |
| L6213 | directionTowards | AUTO MOVE's direction towards the destination |
| L6299 | stacking | stacking at (nx, ny) for the selected unit |
| L6412 | countryAt | the country of (nx, ny), with its scratch variables |
| L64D0 | makeStep | one step in the direction from the cursor's square, with the phase's stops and its paying |
| L6D09 | patrolNearby | a fleet next to an enemy patrol |
| L6DCA | freeSlot | the side's first free slot |
| L757B | testUnloadSquare | UNLOAD: the tests of a square, then UNLOAD offered |
| L83C1 | selectUnit | the selection of a unit |
| L8441 | findMovementClass | the unit's movement class |
| L850C | stopCheck | the stop check |
| L85B6 | startMove | MOVE's start |
| L85C2 | prepareMove | the move's variables set, the bottom line, the Maelstrom test |
| L85EA | waitDirection | MOVE: the direction wait by hand |
| L8622 | autoDirection | MOVE: auto-moving's direction and ends |
| L8659 | setStepKey | MOVE: refused tries 0, the step's key |
| L866C | moveMenu | the MOVE menu |
| L8946 | refusedStep | a refused step |

## One step, in D's order

`stepRule(s, t, m, x, y, dir, op, moved, look)` works through these steps in order. "Refused"
means the result is `{ legal: false }`, with no other field, and nothing after that step is read.
Steps marked **(phase)** are D's but not the rule's; they are here so that the order is whole, and
"What the phase does around the rule" says what D does there.

1. **The start square's terrain.** from = the terrain of (x, y) (L64DC).
2. **The start square's zone of control.** fromZoc = `look.zoc(x, y)` (L64E5): whether an enemy
   unit is in the start square or next to it.
3. **The target.** dx = (the byte TU + 687 + dir) − 1 and dy = (the byte TU + 695 + dir) − 1, each
   byte read and then 1 taken from it (oneStepAway, L5131; D's DT table at TU + 672, entry dir +
   15). nx = x + dx, ny = y + dy. In every game's data the bytes give, for dir 1 to 8: (0, −1), (1,
   −1), (1, 0), (1, 1), (0, 1), (−1, 1), (−1, 0), (−1, −1): N, NE, E, SE, S, SW, W, NW, north being
   the row above. The rule reads the bytes; it does not assume them.
4. **The map's edge.** Refused if nx is below 0 or above `t.maxX` (69), or ny is below 0 or above
   `t.maxY` (47) (oneStepAway's off-map flag, L6506).
   - **(phase)** A fleet stopped by a patrol: D ends the move here when its patrol field is 2
     (L6513).
5. **The target's units.** If the list is not empty and entry 0's side is not the mover's side,
   refused (L652F): a unit never steps into a square holding the enemy. (In the game a
   square holds one side's units only, so the first unit's side is the square's.)
6. **The target's terrain.** c = the target's tile code; t = the terrain of c (L6545).
7. **Stacking** (L6299). Three counts start from the mover's own type:
   - **big** = 1 if the mover's type is below 2 or is 8 (infantry, cavalry, Draconian), else 0;
   - **fliers** = 1 if the mover's type is above 2 and below 6 (pegasus, griffon, dragon), else 0;
   - **fleets** = 0.

   If n is above 0, then for each listed entry in order: u = its slot's unit (the byte SL + slot +
   180 × entry 0's side); if u is the mover's unit number, the entry is skipped (the mover is not
   counted twice); otherwise, with its type (INT((the byte U6 + u) ÷ 3)), big goes up by 1 for a
   type below 2 or of 8, fliers by 1 for a type above 2 and below 6, and fleets by 1 for a type
   of 2. Then **over** = (1 if big is above 2 + b) + (1 if fliers is above 2), where b is 1 when t
   is 9 or 18 (port city, fortified city) and 0 otherwise. If n is 0, over is 0 and no entry is
   read.

   Over is 0, 1 or 2: the number of limits the square would break with the mover in it. The
   limits: at most 2 big units (3 in a port city or fortified city), and at most 2 fliers. Leaders,
   wizards, citadels and fleets count against neither. Fleets are counted for step 10.
8. **The step's stop value** (D's cantStop, L6524) starts as over; then, if n is above 9 (10
   or 11 units listed), it becomes 1. It ends as 0, 1 or 2; "What cantStop means" below says what
   each is.
9. **A fleet's water.** If the mover's type is 2: refused unless t is 7 (river), or t is above 8
   and below 13 (port city, coast, sea, Maelstrom), or c is below 21 (L640E's water flag).
   The tile-code test stands alone: a square whose tile code is below 21 is water for a fleet
   whatever its terrain.
10. **The sea, and ground units.** sea = 1 if t is above 9 and below 13 (coast, sea, Maelstrom)
    and the mover's type is not 2, else 0 (L65A6). If the mover's class is 0, refused when sea is 1,
    or t is 7 (river) and fleets is 0, or t is above 18 (marsh, desert, and any higher number).
    A ground unit crosses a river only into a square where a fleet of its side is listed.
11. **The country** of the target (countryAt, the country map run-length coded by column):
    1. o = the byte at $E42F + nx (the column's start offset);
    2. p = $E23B + o + 255 if nx is above 39, else $E23B + o (an address: the 255 is added to the
       address, not to the byte);
    3. h = 0; then repeatedly: v = the byte at p; p goes up by 1; hi = INT(v ÷ 32), lo = v − 32 ×
       hi; h = 1 + h + hi, plus 15 more when lo is 30. If lo is 31, the country is 27 and the
       reading stops. Otherwise, if ny is h or more, the next byte is read; else the reading stops
       with the country lo, or 27 when lo is 30.

    Then:
    - **Country 27** (no country): nothing is tested.
    - **Country 25** (the Clerist Tower): refused unless the byte U6 + 200 is below 2 (L662B). Unit
      200 is the tower's infantry; its byte is its type × 3 + its owner, so the tower's squares
      open once that infantry (type 0) belongs to a side (owner 0 or 1), and stay closed while it
      is neutral (owner 2). The country's status is not looked at.
    - **Any other country**: status = INT((the byte TU + 607 + country) ÷ 50) (L55CB). Refused if
      status is 2 (neutral), unless the mover's type is 2 and t is 10: a fleet may sail into a
      neutral country's coast, and no other unit may enter a neutral country.
12. **The target's zone of control.** toZoc = `look.zoc(nx, ny)` (L6666).
13. **Crossing the sea.** If the mover's class is 1, or its type is 9, and sea is 1, the stop
    value becomes 1 (L6693): an air unit or a wizard may fly over coast, sea and the Maelstrom but
    not end its move there. (A fleet's sea is 0, so a fleet is never stopped by this.)
14. **Mountains.** Refused if t is 3, the mover's class is 0 and its nation is not in
    `MOUNTAIN_NATIONS` (L66C1). Air units, fleets and wizards may enter mountains.
15. **Citadels.** Refused if the mover's type is 6 and t is 5, 6 or 15 (tunnel, tunnel entrance,
    dwarven fort) (L66F2).
16. **Tunnels**, two tests, each refusing (L673B):
    - from the start: if from is 15 (dwarven fort) and t is neither 5 nor 6, or from is 5 (tunnel)
      and t is neither 15 nor 6;
    - into the target: if t is 15 and from is neither 5 nor 6, or t is 5 and from is neither 15
      nor 6.

    So a dwarven fort leads only into a tunnel or a tunnel entrance, and is entered only from
    one; a tunnel likewise with the dwarven fort in place of the tunnel. A tunnel entrance (6) can
    be entered from anywhere and left for anywhere. These hold for every unit, air units and
    wizards too.
    - **(phase)** A fleet next to an enemy patrol: for a fleet D searches for one here, and if
      it finds one the fleet's patrol field becomes 2 and the move ends (L6791).
17. **The cost** (L681B): cost = 1, plus 1 if the mover's class is 0, t is 2 (forest) and its
    nation is not in `FOREST_NATIONS`, plus 3 if fromZoc and toZoc are both true.
18. **A loaded carrier.** If the mover's type is 3 or 4 (pegasus, griffon) and it is carrying
    units, cost goes up by 1 (L683E). (A fleet or citadel pays nothing for its cargo.)
19. **What it can afford** (L6894). Refused if `moved` is true and cost is above `op`, or if cost
    equals `op` and the stop value is exactly 1. (D also refuses here when its distanceLeft is 1,
    with a stop value of 1: "What the phase does around the rule", below. The rule has no such
    input.)
20. **A first step is always possible.** If cost is above `op` (which step 19 allows only when
    `moved` is false), cost becomes `op` (L68A1). A unit that has not moved this turn may always
    take one step, whatever it costs, for the OP it has, even 0.
21. **The result**: `{ legal: true, x: nx, y: ny, cost, cantStop }`, with exactly these fields,
    where cantStop is true when the stop value is not 0.

The order decides nothing but what is read (the refusals all give the same result), and, in the
phase, which of D's own stops comes first.

## What cantStop means

The stop value (D's cantStop) is 0, 1 or 2 when the step is legal:

- **0**: the unit may end its move on the target.
- **1**: the unit may step there but not end its move there: the square would hold more than 9
  units besides the mover (step 8), or it breaks exactly one stacking limit (step 7), or the mover
  is an air unit or wizard over coast, sea or the Maelstrom (step 13). Such a step is refused when
  it would use the unit's last OP (step 19: cost equal to OP), since the unit would be left where
  it can't stop.
- **2**: the square would break **both** stacking limits at once (over is 2), with no more than 9
  units listed and no sea crossing. D tests the stop value for exactly 1 (step 19, and at the end
  of the move), so a 2 passes both, as if the unit could stop there: the original's bug,
  which the rules fix `stack-limits` corrects where D checks a square's stacking outside the
  step: at the end of the move (L850C) and at UNLOAD (testUnloadSquare), both the phase's doc's.
  **`stack-limits` is not asked during the step**: with the fix on or off the step is the same.

`Step.cantStop` is true for 1 and 2 alike. The phase needs the number itself (it keeps it as
stopValue, and the MOVE menu that follows shows 4 − stopValue items), which it has from steps 7, 8
and 13.

## The terrains

What each terrain t of the target means to the rule (the step numbers are the section above's):

| t | Terrain | Fleet's water (9) | Sea (10, 13) | Ground (10, 14) | Other |
|---|---|---|---|---|---|
| 0 | grassland | by tile only | no | yes | |
| 1 | steppe | by tile only | no | yes | |
| 2 | forest | by tile only | no | yes | ground +1 OP unless a forest nation (17) |
| 3 | mountain | by tile only | no | mountain nations only | |
| 4 | mountain pass | by tile only | no | yes | |
| 5 | tunnel | by tile only | no | yes | tunnel rules (16); no citadel (15) |
| 6 | tunnel entrance | by tile only | no | yes | no citadel (15) |
| 7 | river | yes | no | only where a fleet is listed | |
| 8 | stream | by tile only | no | yes | |
| 9 | port city | yes | no | yes | 3 big units (7) |
| 10 | coast | yes | yes | no | a fleet may enter a neutral country's (11) |
| 11 | sea | yes | yes | no | |
| 12 | Maelstrom | yes | yes | no | the phase stops a fleet that enters it |
| 13 | glacier | by tile only | no | yes | |
| 14 | tower | by tile only | no | yes | |
| 15 | dwarven fort | by tile only | no | yes | tunnel rules (16); no citadel (15) |
| 16 | fortress | by tile only | no | yes | |
| 17 | bridge | by tile only | no | yes | |
| 18 | fortified city | by tile only | no | yes | 3 big units (7) |
| 19 | marsh | by tile only | no | no | |
| 20 | desert | by tile only | no | no | |
| above 20 | (none in the data) | by tile only | no | no | |

"By tile only": a fleet may enter only if the target's tile code is below 21 (step 9). "Sea" is
for every mover but a fleet. "Ground" is for class 0 only; the other classes are refused by none of
step 10's terrains.

The start square's terrain (from) matters only for the tunnels (step 16).

## The cost

| What | OP |
|---|---|
| any step | 1 |
| a ground unit (class 0) into forest (t = 2), its nation not a forest nation | + 1 |
| from a square in the enemy's zone of control into another | + 3 |
| a pegasus or griffon (type 3 or 4) carrying units | + 1 |

Then step 19's test and step 20's cut to the OP left. The rule gives the cost; a wizard's step
costs as much as any other, though the phase takes no OP from a wizard ("Paying", below).

## What the phase does around the rule

This section is the movement phase's: what D does when a unit steps (autoDirection
to L6A7C). The phase's doc points here and does not repeat it. Names are D's variables; a variable
keeps its value until something sets it again (`docs/rules/reading.md`, "Variables").

### Before the step

- **At MOVE** (startMove, prepareMove): moveStartX, moveStartY = CX, CY (the move's start;
  prepareMove, reached again by ABORT 1 SQ, does not set them); natLow = 0; moveCost = 0; moveChoice
  = 0; distanceLeft = 5; then bottomLine (the bottom line, below); and if terrain (the unit's own
  square's, which bottomLine has just looked up) is 12, the move ends at once, to findMovementClass,
  for any unit on the Maelstrom.
- **The direction** (L85EA): by hand (moveChoice = 0), D waits for a direction key (keyMode = 2),
  and wantedDirection = KY; space ends the move (destX, destY = CX, CY; to moveMenu). Auto-moving
  (moveChoice = 3, autoDirection): directionTowards sets wantedDirection to the direction towards
  the destination (destX, destY) and squaresAway to the distance there; distanceLeft = squaresAway;
  the move ends (to moveMenu) when squaresAway is 0 or op is 0.
- Then refusedTries = 0 and KY = wantedDirection (L8659), and the step (makeStep) is made for
  direction KY, from (CX, CY), the unit's square.

### The step: D's order with the phase's stops

D makes the rule's steps 1 to 21 in order, with the mover's values from its variables (side,
selectedUnit, utype, nation, carrying; op, moved) and `look` standing for DRAW.F (`unitsInSquare`
and `zoneOfControl` with D's side: a square is in the zone of control when the result's `total` is
not 0). Between them:

- **After step 4, a fleet stopped by a patrol.** If the variable patrol is 2, the move ends: to
  moveMenu, with nothing written. (patrol is the mover's U3 field, 0 to 3, from its last load; the
  test is for every type, but only a fleet's patrol field becomes 2.)
- **Between steps 4 and 5, the listing** (listing, L651E). D lists the target's units before it
  tests their side: the slots of the first 11 (n of them) are written to the bytes UN + 0 to UN + n
  − 1 (UN = $DB4A), in order, one byte each; stackCount = n; stackSide = entry 0's side, or 255 when
  the target is empty; scratchA = the slot of the twelfth unit listed, or 255 when there are 11 or
  fewer. **Every step attempt that passes step 4 and the patrol test writes these bytes, legal or
  refused.** The bytes from UN + n on are not touched. These are the only bytes of the state block a
  refused step writes.
- **In the neutral-country test** (step 11, a country other than 25 and 27): D sets nation to the
  country, reads its status (natStatus = INT(byte ÷ 50), natLow = the byte − 50 × natStatus), then
  reloads the mover's U3 and U4 fields (loadOrders, loadFort: carrying, patrol, nation, the fort
  level and the race, from the state), before testing the status. So natStatus and natLow are left
  at the country's, whatever the test gives.
- **After step 16, a fleet next to an enemy patrol** (L6791): for a fleet (utype 2) D runs
  patrolNearby, the search for enemy units within 1 square of the mover's square (DRAW.F's search,
  range 2, from the mover's slot): if any is a fleet whose patrol field is 1, the mover's patrol
  becomes 2, written to its U3 byte (writeOrders: nation + carrying × 128 + patrol × 32), and the
  move ends (to moveMenu), whatever the cost tests would give. patrolNearby leaves stackCount as the
  number of units found when it found any (it uses stackCount as its loop variable), and restores
  unit, slot and the mover's U3 and U6 fields.
- **In step 19**, D's test has a third part: refused also when distanceLeft is 1 and the stop value
  is exactly 1. distanceLeft is 5 by hand, and while auto-moving the distance to the destination, so
  an auto-moving unit one square from its destination never steps where it can't stop.
- **moveCost** is set at step 17 and changed at steps 18 and 20: a step refused at step 19 leaves
  the full cost of that step in moveCost, which ABORT 1 SQ adds back to op (L84F7) even though that
  step was never paid (with the `abort-refund` fix on, ABORT 1 SQ gives back what the last step made
  paid instead: `movement.md`, "ABORT 1 SQ"). A step refused before step 17 leaves moveCost as it
  was.

So the rule's result alone does not give the phase's outcome: a fleet with patrol 2 stops even
where the rule would refuse the step; a fleet that finds an enemy patrol stops even where step 19
would refuse it; and distanceLeft = 1 refuses steps the rule allows.

A refused step goes to refusedStep: by hand, D waits for the next direction; auto-moving, the next
direction is tried (the phase's doc, AUTO MOVE).

### Paying for the step (L68AC)

For a step D allows, in this order:

1. **The `'move'` key.** In comparison mode, `ctx.rndKey('move', the byte TU, side, unit)`: the
   turn, the mover's side and its unit number (a no-op in the classic game; `docs/rules/reading.md`,
   "Comparison mode").
2. **The fatigue roll** (L68B9): one draw of `ctx.rnd`; roll = 100 × the draw, **stored** (D's
   temporary fatigueRoll: the FAC holds the draw, 100 times it is worked out in the FAC, and the
   store rounds it). gain = 0 if roll is below 20 + 30 × mclass, else 1. So a ground unit gains
   fatigue with a chance of 80%, an air unit 50%, a fleet 20%, a wizard none (its threshold is 110).
   See "The fatigue roll and the FCOMP rule", below.
3. moved = 1.
4. op = op − moveCost, except for a wizard (utype 9), whose op does not change.
5. fatigue = fatigue + gain, but only when fatigue is below 24 and utype is neither 6 nor 9: a
   citadel and a wizard never tire from moving, and fatigue stops at 24.
6. **The unit's bytes** (L53C4): the byte U5 + unit = ordinal + fatigue × 10; then the byte U2 +
   unit = op + moved × 64 + onPatrol × 128. ordinal and onPatrol are D's variables, as the unit's
   last load left them (the write table).
7. **Its orders cleared**: the byte U8 + unit = 0, then the byte U9 + unit = 63; targetX = 0,
   targetY = 63.
8. **The move on the map** (CALL 3498): the unit's old square is read from its position entry
   (UD + 4 × (slot + 180 × side), and the next byte), then `moveOneSquare(side, slot, KY − 1)` on
   the state; its result is the new square. Then, with a screen only: the pokes 8 = CX, 9 = CY,
   235 = slot, 804 = 1, 800 = side, 799 = KY − 1 (the original makes them before the CALL; only
   main memory sees them), the map display's `movedUnit` with the old square, and while
   auto-moving (moveChoice 3 or more) a pause of 750,000 cycles (`work`, the time the original takes
   between two automatic steps). Without a screen, no poke is made. Since the rule refused every
   target off the map, the unit lands on (nx, ny) when the direction table holds the usual
   offsets.
9. previousX, previousY = CX, CY (the square before the step, for ABORT 1 SQ).
10. **The fort level cleared** (loadFort, L69B0): the mover's U4 byte is read again (fortLevel =
    INT(byte ÷ 32), race = the byte − 32 × fortLevel); fortLevel = 0; the byte U4 + unit = race.
11. lastDirection = KY (the last direction, which AUTO MOVE never goes straight back along).
12. nx, ny = CX, CY (the old square); then CX, CY = the new square (D reads $08 and $09 that the
    CALL left; the remake takes `moveOneSquare`'s result, or keeps CX, CY if it gives none).
13. stopValue = the stop value (0, 1 or 2).
14. **Auto-moving only** (moveChoice is 3 or more): stepsTaken and stepsSinceCheck each go up by 1.
    If stepsSinceCheck is then above 3: squaresAway = the distance from (progressX, progressY) to
    (CX, CY) (the larger of the two coordinates' differences, distanceToCheckpoint); stepsSinceCheck
    = 0; progressX, progressY = CX, CY; and if squaresAway is below 2 or stepsTaken is above 63, the
    move ends (to moveMenu): less than 2 squares' progress in 4 steps, or more than 63 steps.
15. **The display** (L6A62): unitLines (the unit's line, the phase's doc) and bottomLine (the bottom
    line: the terrain and country under the cursor, which sets nx, ny to CX, CY and looks up their
    tile, terrain and country again, with countryAt's scratch variables).
16. **The Maelstrom**: if terrain (the new square's) is 12 and utype is 2, the move ends (to
    moveMenu): a fleet that sails into the Maelstrom stops there. Otherwise D sets moveCostCopy =
    moveCost (L6A88; nothing in D reads moveCostCopy, and the remake does not keep it) and asks
    for the next direction (waitDirection).

### What the remake does not write

- **Main memory.** D's map lookups poke DRAW.F's parameters before each call (terrainAt: POKE 8 and
  9, and CALL 3483 leaves the tile code at $0349; listing: POKE 8 and 9, and CALL 3477 fills $0800
  and $0880; zocHere: POKE 800, 8 and 9, CALL 3489, then POKE 837, 255). The remake makes none
  of these pokes, with a screen or without; it keeps the listing ($0800/$0880) as its own (the
  phase's `square`), and the tile code as a variable. The only main-memory writes of a step are item
  8's, with a screen.
- **The variables** are D's own: none of them is written to main memory (`docs/rules/reading.md`,
  "Variables").

### What a step attempt leaves in D's variables

Each is set where the step gets to it; a step refused or stopped earlier leaves the ones after its
end as they were. In the order D sets them:

| Where | Variables, and what they hold |
|---|---|
| step 1 | nx, ny = CX, CY; tile, terrain = the start square's; fromTerrain = terrain |
| step 2 | scratchB = fromZOC = 1 or 0 |
| step 3 | scratchB = KY + 15; scratchC = 1; nx, ny = the target; scratchA = 1 if it is off the map, else 0 |
| after the patrol test | scratchG = 0; the listing (above): stackCount, stackSide, scratchA; cantStop = 0 |
| step 6 | tile, terrain = the target's |
| step 7 (L6299) | utype, owner = the mover's (from U6); bigCount, flierCount, fleetCount = big, fliers, fleets; limitsBroken = over; when n is above 0, scratchF = n, unit = selectedUnit and slot = uslot after the loop (during it, slot and unit are each entry's); fleetWater = the fleet's water flag (step 9) |
| step 8 | cantStop = the stop value so far |
| step 10 | scratchF = sea |
| step 11 | country, and countryAt's scratch (scratchB, scratchE, scratchC, scratchG, scratchD); for another country than 25 and 27: nation, natStatus, natLow, scratchA, then (reloaded) carrying, patrol, nation, fortLevel, race, scratchB, scratchA |
| step 12 | scratchB = toZOC = 1 or 0 |
| step 13 | cantStop = 1 when crossing the sea |
| step 14 | scratchB = 1 for a mountain nation, else 0 |
| after step 16 (fleets) | patrolNearby's: searchReach = 1, the search's results, scratchG; when units were found, enemySide = the enemy side, scratchC = stackCount = their number, unit = selectedUnit, slot = the mover's (from U7), and carrying, patrol, nation, fortLevel, race, utype, owner reloaded (the mover's) |
| steps 17–20 | moveCost |
| paying | fatigueRoll, scratchA = gain, moved, op, fatigue, targetX, targetY, previousX, previousY, fortLevel = 0, race, lastDirection, nx, ny, CX, CY, stopValue, and (auto-moving) stepsTaken, stepsSinceCheck, progressX, progressY, squaresAway; then bottomLine's; then moveCostCopy |

## The fatigue roll and the FCOMP rule

The step's only comparison of a value that is not a whole number is the fatigue roll's (L68D6):
"100 × RND below 20 + 30 × mclass". Its left side, 100 × RND, is a complex operand, so the
compiled code works it out and stores it (the temporary, fatigueRoll, is 100 ×
RND) before the right side, 20 + 30 × mclass, goes into the FAC. The right side is a whole
number (20, 50, 80 or 110), exact in the FAC with a rounding byte of 0, so FCOMP compares the
stored roll with it exactly (`docs/rules/reading.md`, "Conditions and comparisons"): no case of
the rounding carrying into the byte before arises. The remake's phase does the same (it
works out 100 × the draw in the FAC, stores it, and compares the stored value), so the roll is
the original's.

Every other value in the step is a whole number: the byte reads, their differences, INT of a byte
÷ 32 or ÷ 50 (exact either way, `reading.md`, "Numbers, the FAC and stores"), and the sums and
products of whole numbers in the tests. No other FAC case.

## The write table

For every byte and variable the step reads, every place in D that writes it. "The loads" are D's
unit loads: loadUnit (all of the selected unit's fields: loadTroops, loadMoves, loadOrders,
loadFatigue, loadTargets, slotSquare), called at 60BC, 6FA2, 721B, 7418, 745A, 74F0, 78A1, 7982,
79DA, 7AAC, 7CBB, 7D52, 8073, 840C, 8BF8; loadOrders (U3: carrying, patrol, nation; with loadFort,
U4), called alone at 611C and 619D (cargoList: each unit of the side in turn, then the selected one
again), 663E (the step), 6D85 and 6DC3 (patrolNearby: each enemy unit found, then the mover again),
71A4 (the LOAD list: each candidate) and 8927 (PATROL); loadType (U6: utype, owner), called alone at
613E, 61A0, 6299, 6325, 63C7, 6D88, 6DC6, 7121, 73E8 and 8BD4; loadTargets (U7–U9: uslot, targetX,
targetY), alone at 6C14, 6CBA, 6CE4, 7319, 7451, 74E7, 774A, 79D1 and 7D49.

### The state block

| Bytes | Read at | Written in D at |
|---|---|---|
| the map's tile codes (bits 0–6 of $EDF8 …) | steps 1, 6, 9 | never (place, remove and move change bit 7 only: CALL 3471 at 5FB5 and 77B4, CALL 3474 at 5F81 and 737F, CALL 3498 at 699B; the CALL 3498 at 5DE8 moves the cursor only) |
| the terrain table TU + 94 … | steps 1, 6 | never |
| the direction table TU + 687 … TU + 703 | step 3 | never |
| UN + 0 … UN + 10 | step 7 (the listing's slots) | 524F (listing; called at 651E in the step, and at 6BC0, 6C5E, 7062, 75D4, 7F41, 8518, 8797, 8C19), 80F1 (GET: UN + 0), 8B5C (COMMENCE COMBAT: UN + 0 = 1), 8C10 (NEXT: UN + 0); the step reads only the bytes its own listing has just written |
| SL … (the slots' units) | step 7 | 73AC (LOAD: the slot emptied, 255), 77D2 (UNLOAD: the slot given the unit) |
| U6 … (every unit's type and owner) | step 7; U6 + 200 at step 11 | 60B6 (ABORT: the mover's ten bytes, U6 among them, restored from TU + 6 …); never another unit's |
| the country map $E23B …, $E42F … | step 11 | never |
| TU + 607 … (the nations' status) | step 11 | never |
| U3 + the mover (carrying, patrol, nation) | step 11's reload; patrolNearby | 5685 (writeOrders, called at 67AC (the patrol stop), 843E (a fleet selected next to an enemy patrol), 893A (PATROL)), 73D6 and 7430 (LOAD), 7808 and 78CC (UNLOAD), 60B6 (ABORT) |
| U4 + the mover (fort, race) | paying, item 10 | 69BF (paying), 77F3 (UNLOAD), 60B6 (ABORT) |
| U7 + the mover (its slot) | patrolNearby's restore; the loads | 7391 (LOAD: 255), 77E1 (UNLOAD), 60B6 (ABORT) |
| the positions UD … | `look`; CALL 3498 | CALL 3471, 3474 and 3498 (above; the CALL 3498 at 5DE8 is the cursor's step, with slot 255, and moves no unit); 7772 writes a slot's +2 byte (its icon), not its position (734C only reads that byte, for U9) |
| TU (the turn, for the `'move'` key) | paying, item 1 | never |

### D's variables

| Variable | Read at | Written in D at |
|---|---|---|
| CX, CY (the unit's square) | step 1; paying | 55AF/55C7 (slotSquare, in the loads and at 6C49, 6C4F, 6DEE, 7053, 731C, 8497, 8BE8), 5DF1/5DFA (the cursor's step), 60D4/60DA (ABORT), 69DA/69E3 (the step), 74FC/7502 and 7562/7568 (UNLOAD), 7666/766C, 7D98/7DA4 and 7DBA/7DC0 (D's start), 81FD/821F (QUAD), 8378/8384 (LAST), 84E4/84EE (ABORT 1 SQ), 87AA/87B0 (AUTO MOVE) |
| KY (the direction) | step 3; paying | 51A4, 51BA (the key read), 5CAC, 5D1E, 5D72 (a key made a direction), 8666 (= wantedDirection), 89D5, 89EB, 8A05 (refusedStep's next try) |
| wantedDirection | before the step | 61C9, 61E9, 61F6, 620F, 624C, 626F, 627C, 6295 (directionTowards and L61A4), 8603 (the key) |
| side | `look`; step 5; the `'move'` key; CALL 3498 | 7D78 (D's start: TU + 1), 7F87 and 83F1 (a unit chosen: its square's first side), 7018/702A and 7A2A/7A42 (each a pair, turned and turned back) |
| patrol | the patrol test | 54D5 (L54A8), 67A9 and 843B (= 2), 8937 (PATROL) |
| unit, selectedUnit (the mover) | step 7; step 11's reload (U3 + unit); paying | unit: 6119 (cargoList's loop), 619A, 63C4, 6CE1, 6DB4, 7409, 7892, 7CAC, 7D46 (= selectedUnit), 6322 (stacking's loop), 6CB7, 6D82, 6F93, 711E, 720C, 744E, 74E4, 7973, 79CE, 7A88, 8070, 8409, 8B71, 8B88, 8C6C; selectedUnit: 75FF, 8418, 8494 (= unit), 7608 (= transportUnit, the transport) |
| utype | steps 7–18 | 5552 (L5539) only; the step's stacking reads the mover's again before its first use (6299, 63C7) |
| mclass | steps 10, 13, 14, 17; the roll | 848E (findMovementClass, after every selection) only |
| nation | steps 14, 17 | 54E1 (L54A8), 6638 (step 11: = country), 7635 and 763E (UNLOAD) |
| carrying | step 18 | 54BD (L54A8), 78D2 (UNLOAD) |
| moved, op | step 19; paying | moved: 5498 (loadMoves, the loads), 68DC (paying); op: 54A4 (L5467), 68F6 (paying), 84F7 (ABORT 1 SQ) |
| ordinal, onPatrol | paying, item 6 | ordinal: 5536 (loadFatigue, the loads); onPatrol: 5480 (loadMoves, the loads) |
| fatigue | paying | 5526 (L5511), 60CB (ABORT: + 1), 6920 (paying) |
| slot, uslot | patrolNearby's search (its origin); CALL 3498 | uslot: 5577 (L556A); slot: 630A and 63CD (stacking), 6D62 and 6DC0 (patrolNearby), 6DEB, 6E0B and 6E18 (freeSlot), 6F9F, 700F, 7030, 7218, 7415, 7457, 74ED, 789E, 797F, 79D7, 7A30, 7A39, 7A70, 7CB8, 7D4F, 8058, 83EB, 8B94, 8C5A |
| distanceLeft | step 19 | 85D7 (= 5), 8639 (= squaresAway) |
| moveChoice | paying, items 8 and 14 | 7EFC, 85B0, 85D1 (= 0), 86D1 (the MOVE menu's choice: 3 for AUTO MOVE) |
| stepsTaken, stepsSinceCheck, progressX, progressY | paying, item 14 | 606F, 6069, 605D, 6063 (baseline: 0, 0, CX, CY), 6A0B, 6A18, 6A32, 6A38, 6A3E (paying) |
| moveCost | ABORT 1 SQ | 681B, 684D, 68A9 (steps 17, 18, 20), 85CB (MOVE: = 0) |

Two of these are worth a note for a reader of the phase:
- **slot** at CALL 3498: stacking sets it back to uslot only when the target listed units; for an
  empty target it is whatever it was when the step began. Every selection sets it to the selected
  unit's slot (selectUnit at 83EB, NEXT at 8B94, patrolNearby at 6DC0). The other writes above are
  in the transport's menus, ITEM and GET's list; as far as this reading followed them (not every
  path), each ends with a load (L53FB) or sets slot to uslot (or U7 + selectedUnit) again before the
  unit's menu. The remake's phase keeps every one of them, so a phase that keeps D's variables
  keeps this too.
- **patrol** and the other U3 fields are another unit's during cargoList, patrolNearby and the LOAD
  list (611C, 6D85, 71A4); each of those reloads the selected unit's before the unit's menu (619D,
  6DC3, and LOAD's end through loadUnit).

## What the computer player's reach leaves out of D

`src/ai/reach.ts` asks `stepRule` for each step of its search, and models some of the phase's own
steps around the rule. It leaves out the following, which are the phase's, outside `StepRules`:

1. **The patrol stops.** The phase ends a fleet's move when its patrol field is 2 (after step 4)
   and when an enemy patrol is next to it (after step 16). `reach.ts` models neither (its header
   says so: a fleet's reach is an upper bound).
2. **distanceLeft = 1** (auto-moving, one square from the destination). The phase's step 19 also
   refuses a stop value of 1 then; `reach.ts` has no such input and answers as for distanceLeft not
   1 (by hand).
3. **The Maelstrom.** `reach.ts`'s search stops a fleet that enters the Maelstrom, and lets no
   fleet already there move, as the phase does (L6A7C). But the phase's MOVE ends at once for
   **any** unit standing on the Maelstrom, not only a fleet; another unit is found there only
   after ABORT 1 SQ back onto a Maelstrom square it flew over.
