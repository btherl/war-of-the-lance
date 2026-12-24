# DRAW.F's map routines: units in a square, placing and moving, the zone of control, the search

DRAW.F is the game's machine-code library, loaded at $0D80–$1FFF (`docs/disk-analysis.md`, the
memory map). Besides its display work it has the routines the modules use to read and change
the map: the units in a square (CALL 3477), placing a unit (CALL 3471) and removing one
(CALL 3474), moving a unit one square (CALL 3498), the zone of control (CALL 3489) and the unit
search by distance (CALL 3516). They work on the unit positions and the map in the state block,
with parameters from a table file loaded at $0B00 (WL.INIT, or TAC.INIT in a battle) and
tables inside DRAW.F itself. Their results go to two pages of main memory, $0800–$09FF, which
the modules read back.

This doc states what the remake's routines do (`DrawFApi` and `DrawFPagesApi` in
`src/engine/api.ts`): the results, their order, and every byte written. It follows
`docs/rules/reading.md`. Citations are DRAW.F's and WL.INIT's addresses. The display side of these
calls (the square redrawn, the window following a moved unit) is not here: it belongs to the map
display (`MapDisplayApi`).

## Common to all the routines

### What they touch, and what they don't

- **No module context.** The routines take the state block, the tables and plain numbers, and
  nothing else. They draw no RND, make no `rndKey` call, draw nothing on the screen, pause
  nowhere, wait for no key, ask no fix (`fixed`) and say nothing.
- **Main memory: nothing.** No routine writes main memory, not even zero page, page 3 or the
  result pages $0800–$09FF. The original writes its working bytes there; the remake does not.
  The results the original leaves in
  $0800–$09FF are kept by the module in its own pages object (below, "The result pages").
- **The state block** is written only by placing, removing and moving a unit, and only the bytes
  each section lists.
- **Reads of the state block** use two different reads, and the difference counts:
  - a unit's **position bytes** are read with the state block's `peek` (they are always inside the
    block, below);
  - a square's **map byte** is read with the state block's `memory`: the address is taken to
    16 bits, a byte at $D000 or above is the state block's, and a byte below $D000 is whatever
    the state block's `stray` hook gives, or 0 without one (the engine never sets the hook; only a
    test does). So a square off the map is never an error: it reads some byte (below, "Squares
    off the map").
- Writes to the state block are `poke`s of whole numbers 0–255; every write below is one.
- **The number and order of the reads are not part of the contract.** Only the results and
  the bytes written count; a read changes nothing, and the `stray` hook is a test's, which only
  supplies a byte. An implementation may read a square's map byte once or several times, and
  before or after scanning the slots.

### What the callers pass

Every routine takes plain numbers, and none of them takes any number to 8 bits first. The
callers (the modules and the computer Whitestone's search in `src/ai/`) only ever pass:

- **sides** 0 or 1;
- **slots** whole numbers 0–255 (the classic modules pass their bytes; the computer Whitestone
  passes slots below each side's count, 0–179 and 0–159);
- **coordinates** whole numbers 0–255. The classic modules pass bytes, among them the positions
  of units off the map or carried as cargo (so 255, or other numbers past the map). The computer
  Whitestone's call sites pass squares on the map (x 0 to `maxX`, y 0 to `maxY`): the squares it
  builds from a neighbour or an offset are tested against the map's bounds before use;
- **search parameters** whole numbers 0–255: `arcTest` 128, `facing` 0, `defaultHeight` 5 and
  `stopAtFirst` 0 in every call; `budget` 99, 255 or a module's byte; `range` 1–255 (2, 4,
  or a module's count or distance plus 1; the computer Whitestone's `searchReaches` passes 5);
- **directions** 0–7 (the modules pass their direction less 1), with one exception: module I can
  pass 8 to `moveOneSquare` (its direction 9, `docs/rules/battle-display.md`, step 7.4,
  "Direction 9"). The routine's rule for a direction outside 0–7 (no part is made: the unit is
  removed and placed back on its square) is then the one that counts; the map display's `movedUnit`
  gets the same 8 through POKE 799 and takes it modulo 8.

Callers never pass a negative number, a fraction or a number above 255 in any of these, so what
the remake does with one is not stated here. (Module I's leftover square of its step 10.2 can be off
the map, even −1 or 20, for a `tile` whose result is unused; I's doc lets that call be left out.)
Where this doc says "bit 7 set" of a parameter, that is the same as "128 or more" for the numbers
callers pass.

### Sides and slots

- Side 0 is the Highlord and side 1 Whitestone. In the address of a slot's position entry
  (below), **any side but 0** is treated as side 1.
- A slot is a number from 0 up. The routines do not check it against the side's slot count
  except where a section says so, so a slot past the count addresses another entry (below).

### A slot's position entry

Each slot has 4 bytes, starting at:

- the table's `positionBase` plus 4 times the slot, for side 0;
- the table's `positionBase` plus 4 times (the slot plus `slotCounts[0]`), for side 1.

So Whitestone's entries follow the Highlord's. With WL.INIT (`positionBase` $E7B8, 180 and 160
slots) side 1's slot 0 is at $E7B8 + 720 = $EA88. Side 0's slot 255 is Whitestone's slot 75
($E7B8 + 1020), as in the original (module C moves slot 255 when a fleet can't unload). In a
battle (TAC.INIT: `positionBase` $ED08, 30 and 30 slots) side 1's slot 0 is at $ED08 + 120.

With slots 0–255 (all callers pass), every entry is inside the state block with all three
table files: the last byte reachable is side 1's slot 255's +3, $EE87 with WL.INIT and $F17F
with TAC.INIT. (The state block's `peek` throws a range error outside $D000–$FFFF; no caller
reaches it.)

- **Do not use `slotPosition`** from `src/engine/state/units.ts` (nor `UD` with 180 per side)
  for these routines: it is fixed at $E7B8 and 180 slots, which is wrong in a battle. The
  entry is always worked out from the tables, as above.
- `docs/state-layout.md` and `units.ts` call +3 "unknown"; the meaning below is what these
  routines do with it, and is the one to follow for them. The map display reads bit 7 too, as
  a "hidden" flag for the unit icons (`docs/rules/map-display.md`).

| Byte | Meaning to these routines |
|---|---|
| +0 | The column (x). 255 with +1 at 255: off the map. |
| +1 | The row (y). |
| +2 | The map icon. No routine here reads or writes it. |
| +3 | Bit 7: a flag the zone of control reads for a friendly unit (and then ignores: below). Bits 0–6: the unit's height above its square, for the search's line of sight. |

A unit is **off the map** when +0 and +1 are both 255. Other positions outside the map occur
(the positions of units carried as cargo, and the half-written position below, "placeUnit");
each routine says what it does with them.

### A square's map byte

The map byte of square (x, y) is at the table's `mapBase` plus y times (`maxX` + 1) plus x, the
sum taken to 16 bits (the remainder after dividing by 65536). With WL.INIT that is $EDF8 +
70 × y + x; in a battle, $E485 + 20 × y + x.

- Bits 0–6: the **tile code** (0–127).
- Bit 7: the **occupied flag**, set by placing a unit and cleared when the square's last unit
  leaves.

### Squares off the map

The map is the squares with x from 0 to `maxX` and y from 0 to `maxY` (69 and 47; 19 and 9 in a
battle). The routines that only read a square (the tile code, the zone of control, the search)
take any coordinates 0–255 and read the map byte at the address above, whatever it is:

- inside the state block, past the map (row 48 of the main map starts at $FB18, the computer
  Highlord's strategy lists), the byte is the state block's, read as a tile code and flag like
  any map byte;
- past $FFFF the address wraps round; below $D000 it reads 0 (with no `stray` hook), which is an
  empty square of tile 0.

The routines that write (placing, removing, moving) write a map byte only for a square on the
map.

### Directions

Moving a unit and the zone of control number the eight directions 0–7 and step as follows. Each
step is made of up to four parts, always tried in this order: x + 1, then y + 1, then x − 1,
then y − 1. A part is possible only if: for x + 1, x is less than `maxX` (impossible when x is
`maxX` or more); for y + 1, y is less than `maxY`; for x − 1, x is not 0; for y − 1, y is not
0. So from column 68 (with `maxX` 69) x + 1 reaches 69, and from 69 it is impossible.

| Direction | Name | Parts, in the order tried |
|---|---|---|
| 0 | N | y − 1 |
| 1 | NE | x + 1, y − 1 |
| 2 | E | x + 1 |
| 3 | SE | x + 1, y + 1 |
| 4 | S | y + 1 |
| 5 | SW | y + 1, x − 1 |
| 6 | W | x − 1 |
| 7 | NW | x − 1, y − 1 |

So north is y − 1 (the row above). At the first part that is not possible the step stops
($1C5C). What happens to the parts already made differs: moving a unit keeps them (a partial
step), the zone of control counts the whole direction as off the map. A direction outside 0–7
has no parts: nothing moves.

## loadMapTables: the tables

`loadMapTables` is given two files: the table file (WL.INIT or TAC.INIT, as loaded at $0B00) and
DRAW.F (as loaded at $0D80). Each is the file's data only, the bytes that land in memory, with
no header: byte 0 of the table file is $0B00, byte 0 of DRAW.F is $0D80 (the disks' `file`
gives them so). It returns a new `MapTablesApi` object, its fields in this order, each read
from the file's byte at the given address less the file's load address. The six tables are
copies (new `Uint8Array`s holding the bytes, not views of the file). It reads nothing else and
checks nothing. Callers always pass the whole files (640 bytes for each table file, 4735 for
DRAW.F, $0D80–$1FFF), so every address read is inside its file; callers never pass a shorter
one.

| Field | From | Address | Bytes | What it is |
|---|---|---|---|---|
| `tileHeight` | table file | $0B00 | 128, a new array | each tile code's height, for blocking a line |
| `tileElevation` | table file | $0B80 | 128, a new array | each tile code's ground height, for a line's ends |
| `tileCost` | table file | $0C00 | 128, a new array | how much a tile code that blocks a line takes from its budget |
| `positionBase` | table file | $0C82, $0C83 | low byte + 256 × high byte | the position entries |
| `mapBase` | table file | $0C84, $0C85 | low byte + 256 × high byte | the map |
| `slotCounts` | table file | $0C86, $0C87 | a list of the two bytes, side 0 first | the slots scanned per side |
| `maxX` | table file | $0C92 | 1 | the largest column |
| `maxY` | table file | $0C93 | 1 | the largest row |
| `twoWay` | table file | $0C99 | true when the byte is not 0 | look along lines from both ends |
| `stepMajor` | DRAW.F | $179D | 129, a new array | the line's long-axis increment, by slope |
| `stepMinor` | DRAW.F | $181D | 129, a new array | the line's short-axis increment, by slope |
| `arcMasks` | DRAW.F | $16CA | 8, a new array | the arc test's mask per facing |

The three table files of the game give:

| File | `positionBase` | `mapBase` | `slotCounts` | `maxX`, `maxY` | `twoWay` | `tileCost` |
|---|---|---|---|---|---|---|
| WL.INIT, scenario disk (disk 1) | $E7B8 | $EDF8 | 180, 160 | 69, 47 | true | all 0 |
| WL.INIT, game disk (disk 2) | $E7B8 | $EDF8 | 180, 160 | 69, 47 | true | all 0 |
| TAC.INIT, game disk | $ED08 | $E485 | 30, 30 | 19, 9 | true | all 0 |

- The two WL.INITs differ only in `tileHeight`: the game disk's is all 0; the scenario disk's
  has non-zero heights in its first 20 entries and 0 after. (Those 20 bytes are not SSI's: the
  cracked disk 1 the remake plays keeps a list of disk sectors for its own loader there,
  `docs/disk-analysis.md`. That loader is not part of the game.)
  `tileElevation` is 0 everywhere but its last two entries
  (126 and 127), which are 255 on the scenario disk's and 0 on the others. None of this changes a
  result, since every `tileCost` is 0 (below, "The walk along the line").
- Which file is loaded when (the scenario disk's WL.INIT from the boot, TAC.INIT during the
  battle display, the game disk's WL.INIT after it) is the game driver's business
  (`docs/rules/loader.md`), not this foundation's.
- `arcMasks` are, for facings 0 to 7: $21, $28, $0A, $18, $11, $14, $06, $24.
- `stepMajor` and `stepMinor` are 129 entries, indexed 0 to 128 by the line's slope (128 times
  the short side over the long side). The index is always 0–128 (below, "The line"); index 0
  occurs only for a long side above 128, which squares on the map never give. Some entries, for
  checking: index 1
  gives 255 and 2; index 43 gives 243 and 82; index 96 gives 205 and 154; index 128 gives 181
  and 181.

## tile: the tile code of a square

`tile(s, t, x, y)` (CALL 3483, $1263) returns the map byte of (x, y) with bit 7 cleared: the
tile code 0–127. It reads with `memory` (above), so a square off the map gives whatever is at
its address, and 0 below $D000. It writes nothing.

## unitsInSquare: the units in a square

`unitsInSquare(s, t, x, y)` (CALL 3477, $11DE) returns the list of units whose position is
(x, y), as `{ side, slot }` objects (the fields in that order):

1. side 0's slots from 0 up to `slotCounts[0]` − 1, in that order, then side 1's from 0 up to
   `slotCounts[1]` − 1;
2. a slot is in the list when its entry's +0 equals x and its +1 equals y (both read with
   `peek`);
3. the list stops at 128 units: the first 128 found are returned.

So the Highlord's units come first, each side's in slot order. The occupied flag is not read: a
unit counts by its position alone, whatever the map byte says. Any x and y may be given; a
square off the map lists whatever units have that position (for (255, 255), every unit off the
map). An empty square gives an empty list. Nothing is written; the result pages are filled by
the module afterwards with the pages' `square` (below).

## placeUnit: a unit put on the map

`placeUnit(s, t, side, slot, x, y)` (CALL 3471, $1161) puts a unit that is off the map into
square (x, y):

1. If the entry's +0 or +1 is not 255 (the unit is not off the map), nothing happens.
2. If y is greater than `maxY`, nothing happens.
3. +1 is set to y.
4. If x is greater than `maxX`, the routine stops here: the row has been written and the column
   has not, which leaves the position (255, y). The original does the same.
5. +0 is set to x.
6. The occupied flag of (x, y)'s map byte is set (the byte read with `peek` and written with
   bit 7 set; the square is on the map, so inside the state block).

+2 and +3 are not touched. Nothing else is written.

A unit left at (255, y) by step 4 cannot be placed again (its +1 is not 255) nor removed (its x
is past `maxX`, below), and the search skips it (its +0 is 255); `unitsInSquare` lists it only
for the square (255, y).

## removeUnit: a unit taken off the map

`removeUnit(s, t, side, slot)` (CALL 3474, $1B67):

1. x is the entry's +0. If x is greater than `maxX`, nothing happens.
2. y is the entry's +1. If y is greater than `maxY`, nothing happens.
3. +0 is set to 255, then +1 to 255.
4. If no unit is now at (x, y) (as `unitsInSquare` would list them: both sides, the slots below
   each side's count), the occupied flag of (x, y)'s map byte is cleared (bit 7 cleared, the
   other bits kept). If some unit is still there, the map byte is not written.

+2 and +3 are not touched.

## moveOneSquare: a unit moved one square

`moveOneSquare(s, t, side, slot, d)` (CALL 3498, $129F, with a unit) moves a unit one square in
direction d and returns its new square as a list [x, y]:

1. If side is 2 or more, or slot is greater than `slotCounts[side]`, it returns `undefined` and
   nothing happens. (A slot equal to the count is accepted.)
2. x and y are read from the entry's +0 and +1.
3. The unit is removed, exactly as `removeUnit` (which does nothing for a unit not on the map).
4. (x, y) is stepped in direction d (above, "Directions"): each possible part is made in turn,
   and at the first impossible one the step stops, keeping the parts made. A direction outside
   0–7 makes no part.
5. The unit is placed at the stepped square, exactly as `placeUnit`.
6. It returns [x, y], the stepped square.

So a unit on the map always ends on the map: at the edge a diagonal step can move it along one
axis only (NE at the top row: x + 1 is made, y − 1 is not). For a unit not on the map neither
step 3 nor step 5 writes anything (step 5 finds the unit not off the map, or y past `maxY`), and
the result is the stepped square worked out from its old position all the same (from (255, 255)
direction W gives [254, 255]). The display part (the old square redrawn, the window following,
$08 and $09 set to the new square) is the map display's `movedUnit`, which the module calls.

## zoneOfControl: enemy units around a square

`zoneOfControl(s, t, side, x, y)` (CALL 3489, $1BAF) looks at the eight squares around (x, y)
and at (x, y) itself, for units of the side that is not `side` (the enemy; `side` is 0 or 1). It
returns a `ZocResult`, its fields in this order: `directions` (a list of eight numbers),
`orthogonal`, `diagonal`, `total`, all starting at 0.

**An enemy square.** A square holds an enemy when both hold:

- its map byte (read with `memory`) has the occupied flag set; and
- some slot of the enemy side, from 0 up to that side's count − 1, has the square's position
  (+0 and +1 equal to its x and y).

The flag is tested first; without it the square holds no enemy, whatever units have its
position. A square whose flag is set but whose units are all `side`'s own holds no enemy.
(The original also looks at `side`'s own units, ignoring those whose +3 has bit 7 set; nothing
it finds changes the result.)

**The steps**, in order:

1. For each direction d from 0 to 7, in order: (x, y) is stepped in direction d (above). If any
   part of the step is impossible, `directions[d]` is set to 255 and nothing is counted. Otherwise,
   if the stepped square holds an enemy, `directions[d]` is set to 1, `total` goes up by 1, and
   `diagonal` goes up by 1 for an odd d (NE, SE, SW, NW) or `orthogonal` for an even d (N, E, S,
   W). A square on the map with no enemy leaves `directions[d]` at 0.
2. Then (x, y) itself: if it holds an enemy, `orthogonal`, `diagonal` and `total` each go up by
   1 (`directions` does not change).

So `total` is the number of enemy squares among the nine, the centre included; module D tests it
for "in an enemy zone of control". `directions` are 0, 1 or 255; `orthogonal` and `diagonal` are
0–5 each, and `total` 0–9.

Squares off the map: a coordinate off the map is stepped by the same rule as any other (x + 1
is impossible when x is `maxX` or more, y + 1 when y is `maxY` or more, x − 1 when x is 0, and
y − 1 when y is 0), and the squares
reached are read as above, so (255, 255) gives 255 for every direction with an x + 1 or y + 1
part and reads the squares (254, 254), (255, 254) and (254, 255) for the others. Nothing is
written; the result pages are filled by the module with the pages' `zoc` (below).

## searchUnits: the units within range

`searchUnits(s, t, p)` (CALL 3516, $15EC) finds `p.targetSide`'s units within `p.range` − 1 of
an origin, nearest first. It is built as a line-of-sight test: heights at both ends, the squares
along the line, and a budget that squares rising above the line use up. In this game the test
never blocks (every `tileCost` is 0 in all three table files), and every caller turns the arc
test off (`arcTest` 128 or more), so it finds units by distance: the number of steps along the
line from one square to the other, within range. The code still implements every step below,
since the tables are inputs.

### The parameters

`SearchParams`, with the page 3 byte the original reads each from (the module's POKE):

| Field | Original | Meaning |
|---|---|---|
| `originSlot` | $032D (POKE 813) | the searching unit's slot, or 255 for the square (`x`, `y`) |
| `originSide` | $032F (POKE 815) | the searching unit's side |
| `targetSide` | $0330 (POKE 816) | the side whose units are looked for (it may be `originSide`) |
| `x`, `y` | $0331, $0333 (POKE 817, 819) | the origin square when `originSlot` is 255 |
| `budget` | $0337 (POKE 823) | the line-of-sight budget, 0–255 |
| `facing` | $034A (POKE 842) | the facing 0–7, for the arc test |
| `arcTest` | $034B (POKE 843) | 0: the arc test strict; 1–127: lenient; 128 or more: off |
| `range` | $034E (POKE 846) | the largest distance found, plus 1 |
| `defaultHeight` | $0355 (POKE 853; HELLO sets 5) | the origin's height above its square when `originSlot` is 255 |
| `stopAtFirst` | $036B (POKE 875; HELLO sets 0) | bit 7 set: stop at the first unit found |

### The order units are tried in, and the result

1. The target side's slots are tried from `slotCounts[targetSide]` − 1 down to 0.
2. A slot whose +0 is 255 is skipped (only +0 is tested: a slot with +0 not 255 is tried
   whatever its +1).
3. The slot's line of sight is worked out (below). If it is blocked or out of range, the slot is
   skipped.
4. If 127 units have already been found, the search stops here (this slot is not added).
5. The slot is added, with its distance.
6. If `stopAtFirst` has bit 7 set (128 or more), the search stops.

Then the list is sorted by distance, nearest first, by this exact sort ($1651): for n from the
list's length down to 2, the pairs at places 1 and 2, 2 and 3, … up to n − 1 and n are looked
at in turn, and a pair is swapped when the second's distance is strictly smaller than the
first's. Equal distances are never swapped, so units at the same distance stay in the order
found: the higher slot first.

The result is the list of `{ slot, distance }` objects (the fields in that order), at most 127.
The searching unit itself, and any unit in the origin's square, is found at distance 0 when it
is of the target side. Nothing is written; the result pages are filled by the module with the
pages' `search` (below).

### One slot's line of sight ($13D0)

**The ends** ($1396). The first end is the origin, the second the target slot's square.

- The second end's x and y are the target slot's +0 and +1, and its height offset its +3 with bit
  7 cleared.
- If `originSlot` is 255, the first end is (`x`, `y`) with the height offset `defaultHeight`,
  used whole (bit 7 is not cleared; callers pass 5).
  Otherwise the first end's x and y are the entry of `originSlot` on `originSide` (+0 and +1,
  whatever they are, the slot's number not checked), and its offset that entry's +3 with bit 7
  cleared.

**The heights** ($14E3). Each end's height is `tileElevation` of its square's tile code (read
with `memory`, as `tile`) plus its offset, taken to 8 bits (the remainder after dividing by 256).
From the two heights, first end's E1 and second end's E2:

- **falling** is true when E1 is at least E2;
- **low** is the smaller, **high** the larger, and **rise** is high minus low;
- the **start height** is E1.

**The passes.** When `twoWay` is true there are two passes: the first from the first end to the
second, the second back from the second end to the first. When it is false there is only the
first. Each pass does, in order:

1. **The same square.** If both ends are the same square, the slot is found at distance 0 (at
   once, whichever pass this is).
2. **The line** (below): its increments, from the ends' differences.
3. **The arc test** (below). If it blocks, the slot is not found.
4. **The steps** (below), at most `range` of them. Their number is the **length**. If the length
   is 128 or more, or `range` or more, the slot is not found.
5. **The walk** (below). If it blocks, the slot is not found.
6. If this was the last pass, the slot is found, at a distance of this pass's length. Otherwise,
   for the next pass: the two ends' squares are swapped (x and y); falling is negated; the
   start height becomes high when falling (now) is true and low otherwise; and the facing
   becomes the facing plus 4, taken to 0–7 (the remainder after dividing by 8). Low, high and
   rise are kept from the first pass, not worked out again: the ends' heights are not looked at
   again.

So with `twoWay` (every table file) the distance is the length of the line looked along from the
target back to the origin. For the game's lines both lengths are the same (below, "Distances").

### The line ($136F, $1303, $1747)

From the pass's start square (x1, y1) and far square (x2, y2):

- dx is the difference of the two x's without its sign, dy that of the y's;
- **x falls** when x2 is less than x1, **y falls** when y2 is less than y1.

The two increments, x's and y's (each 0–255):

- if dx is 0: x's increment 0, y's 255;
- otherwise if dy is 0: x's 255, y's 0;
- otherwise: the **long side** is dx and the **short side** dy, unless dx is less than dy, when
  the long side is dy and the short side dx (the line is **steep**). The short side times 128 is
  divided by the long side by the eight-step division (below), giving a quotient and a
  remainder. The **index** is the quotient, plus 1 when the remainder is not 0 and is at least
  half the long side rounded up (the long side halved, dropping any half, plus 1 when the long
  side is odd). Then a is `stepMajor` at the index and b is `stepMinor` at the index. For a
  steep line x's increment is b and y's is a; otherwise x's is a and y's is b.

The index is always 0–128, for every long side 1–255 and short side 1 to the long side (checked
for all of them). Index 0 occurs only when the long side is above 128 (a
coordinate past the map, from a junk position), and reads entry 0 of each table like any other.

**The eight-step division** ($1729), used here and in the walk, divides a number below 65536
(its high byte H and low byte L) by a byte D (1–255) into a quotient byte and a remainder byte:

1. The quotient starts at 0, the remainder at H.
2. Eight times:
   1. the quotient is doubled, kept to 8 bits;
   2. the remainder is doubled and the top bit of L added, kept to 8 bits (a bit doubled out of
      the remainder's top is lost);
   3. L is doubled, kept to 8 bits;
   4. if the remainder is now D or more, D is taken from it and 1 is added to the quotient.
3. The quotient and the remainder are the results.

When H is less than D and D is at most 128 this is the ordinary whole quotient and remainder;
otherwise it can differ, and the routine's results are what this division gives.

Examples (the index, then x's and y's increments): dx 3, dy 1: 128 by 3 gives 42 remainder 2,
which is at least 2, so index 43, increments 243 and 82. dx 2, dy 2: 256 by 2 gives 128
remainder 0, index 128, increments 181 and 181. dx 1, dy 3 (steep): index 43, increments 82 and
243.

### The steps ($15A3)

The line is followed from the start square by two accumulators, x's and y's, both starting at
128. The current square starts at the start square. Then, repeatedly:

1. If the current square is the far square, the steps end.
2. y's increment is added to y's accumulator. If the sum is more than 255, the accumulator keeps
   the sum less 256 and the current y moves by 1: down by 1 when y falls, else up by 1, taken to
   0–255 (from 0 down gives 255).
3. Then the same for x, with x's increment, x's accumulator and x falls.
4. The current square is recorded as the next step.
5. If the number of steps recorded is `range` or more, the steps end.

The steps are the squares recorded, in order; the far square is the last of them when it was
reached. A line that does not land exactly on the far square goes on until `range` steps and is
then out of range. With `range` 0 one step is recorded, then 1 is 0 or more and the steps end:
the length is 1, which is out of range. (Callers never pass `range` 0.)

### The arc test ($16D2, $168B)

It runs only when `arcTest` is less than 128 and an earlier pass of this slot has not switched it
off. Everything in it is the current pass's: dx, dy, x falls and y falls from this pass's start
and far squares (on the second pass, after the swap, so the falls are reversed), and the pass's
facing (on the second pass, the facing plus 4 taken to 0–7). Every facing used, the pass's and
the pass's less 1 and plus 1, is taken to 0–7 (the remainder after dividing by 8, so 0 less 1
is 7) before its mask is looked up. A **direction code** of the line is the sum of:

- 2 if dx is less than dy, 0 if they are equal, 1 if dx is more;
- when dx is not 0: 8 if x falls, else 4;
- when dy is not 0: 32 if y falls, else 16.

A facing **covers** the line when its entry of `arcMasks` (for the facing taken to 0–7) and the
direction code have a bit in common. Then:

- with `arcTest` 0: the slot is blocked when the pass's facing covers the line;
- with `arcTest` 1–127: when the facing does not cover the line, the test passes. When it does,
  the facing less 1 and the facing plus 1 (each taken to 0–7) are tested too: if both cover the
  line, the slot is blocked; if not, the test passes and is **switched off** for this slot's
  later pass.

### The walk along the line ($141E)

A budget starts at `budget` on each pass (a whole number, which may go below 0). For each step
but the last, the k-th step for k from 1 up to the length less 1, in order:

1. The square's map byte is read (with `memory`). Its tile code is T; its **height** is
   `tileHeight` of T, plus 6 when the occupied flag is set (taken to 8 bits).
2. If the height is at most low, this square is passed.
3. Rise times k is divided by the length by the eight-step division, giving q and a remainder r.
   If twice r, taken to 8 bits, is more than the length, or equal to it while falling is true, q
   goes up by 1 (taken to 8 bits).
4. The **line's height** here is the start height less q when falling is true, or q plus the
   start height when not, taken to 8 bits.
5. If the line's height is at least the square's height, this square is passed.
6. Otherwise `tileCost` of T is taken from the budget. If the budget is now below 0, the slot is
   blocked.

With every `tileCost` 0 the walk never blocks, and its reads change nothing.

### Distances

With the game's tables and the arc test off, the distance from a square to a square dx columns
and dy rows away (either way, any sign), within range:

| | dx 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 |
|---|---|---|---|---|---|---|---|---|---|
| dy 0 | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 |
| dy 1 | 1 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 |
| dy 2 | 2 | 2 | 3 | 4 | 4 | 5 | 6 | 7 | 8 |
| dy 3 | 3 | 3 | 4 | 4 | 5 | 6 | 7 | 8 | 8 |
| dy 4 | 4 | 4 | 4 | 5 | 5 | 6 | 7 | 8 | 9 |
| dy 5 | 5 | 5 | 5 | 6 | 6 | 7 | 8 | 8 | 9 |
| dy 6 | 6 | 6 | 6 | 7 | 7 | 8 | 8 | 9 | 10 |

The table is the same in both directions and for every sign of dx and dy (checked for dx and dy
0–20, every sign, and for 0–10 both ways). A diagonal of 2 is 3 steps and one of 3 is 4, so a unit 3
squares away diagonally is out of a search with `range` 4 (distance 3 at most). For example, dx 4
and dy 3 steps through (1, 1), (2, 1), (2, 2), (3, 2), (4, 3) from (0, 0): 5 steps.

## searchReaches: whether the search reaches a square

`searchReaches(t, x0, y0, x1, y1, range)` is not one of DRAW.F's routines but the remake's
own helper, for the computer Whitestone: whether `searchUnits` with the arc test off would find a
unit at (x1, y1) from the origin square (x0, y0) with this `range`, with no unit or state needed.
It reads neither the state block nor the heights, and writes nothing. It returns true or false:

1. The first pass is from (x0, y0) to (x1, y1); when `twoWay` is true, a second pass follows from
   (x1, y1) back to (x0, y0).
2. In each pass, in order: if the two squares are the same, the answer is true at once.
   Otherwise the line's increments and its steps are worked out as in the search (with this
   `range`); if the length is 128 or more, or `range` or more, the answer is false at once.
3. After the last pass the answer is true.

It does not test whether either square is on the map. Since every `tileCost` is 0, it agrees
with the search for every unit the search tries.

## The result pages: `pages` and `DrawFPagesApi`

In the original the routines leave their results in main memory, $0800–$09FF, where the modules
PEEK them, and an earlier module's results stay there until overwritten. In the remake each
module keeps the pages as its own: it makes one pages object when it starts, with
`pages(stale)`, and after each call of a routine it fills the object by the matching member. The
pages object is all there is: nothing is written into main memory ($0800–$09FF of the screen's
memory is never written by any of this). So a module's pages start fresh each time the module
starts; what an earlier module left is reached only through `stale`.

The object has:

- **`p08` and `p09`**, two arrays of 256 bytes, $0800–$08FF and $0900–$09FF, both all 0 when made.
  Modules read them directly too (`p08` at index 0, and the slots from `p08` at index 128,
  $0880, on, after a square's units); a direct read gives the array's byte, never `stale`.
- **A record of which of the 512 bytes the module has written** (by a fill below or a `poke`),
  none at first. It is internal; only `read` uses it.
- **`stale`**, the function given to `pages` (or none). The modules give `ctx.strayRead`.

Its members:

| Member | What it does |
|---|---|
| `square(units)` (after CALL 3477) | All 256 bytes of `p08` are set to 255 and marked written. Then for each of the first 128 units of the list, the i-th (from 0): `p08[i]` is set to its side and `p08[128 + i]` to its slot. `p09` is not touched. |
| `search(hits)` (after CALL 3516) | All of `p08` and `p09` are set to 255 and all 512 bytes marked written. `p09[0]` is set to the number of hits; for the i-th hit (from 0), `p09[1 + i]` is set to its slot and `p09[129 + i]` to its distance. |
| `zoc(z)` (after CALL 3489) | `p08[0]`–`p08[7]` are set to `z.directions`, `p08[8]` to `z.orthogonal`, `p08[9]` to `z.diagonal`, `p08[10]` to `z.total`; those 11 bytes are marked written. Nothing else changes. |
| `poke(addr, v)` | A module's POKE into the pages (addr $0800–$09FF): the byte at addr is set to v (in `p08` below $0900, else `p09`, at addr's low byte) and marked written. |
| (callers) | Modules give `poke` only addresses $0800–$09FF and values 0–255, and `search` only a list from `searchUnits` (at most 127 hits, so the last slot is at most `p09[127]` and the last distance `p09[255]`). Nothing else is passed, so the handling of anything else is not stated. |
| `read(addr)` | A module's PEEK: `undefined` when addr is below $0800 or $0A00 or above (the module then reads elsewhere). For a byte marked written, its value. For a byte never written by this object, `stale(addr)`, called at each such read, or 0 without `stale`. |

So, as the modules see them:

- **A square's units**: the sides from $0800 and the slots from $0880, one unit to each place,
  the Highlord's first. **The end** is the first 255 among the sides (at $0800 plus the number of
  units); 255 also fills both lists past the end. An empty square gives 255 at $0800. With 128
  units there is no end mark in the sides.
- **A search**: the count at $0900, the slots from $0901 and the distances from $0981, nearest
  first; 255 past the last hit, and at $0980. An empty search gives 0 at $0900 and 255 from
  $0901. A search also sets all of $0800–$08FF to 255, wiping a square's units listed before it.
- **A zone of control**: $0800–$080A as above. The rest of $0800–$08FF keeps what the last
  square or search left there (or is still unwritten).
- **Left stale**: a square's listing leaves $0900–$09FF as the last search left them; a zone of
  control leaves $080B–$08FF as they were. A byte the module has not yet written at all reads
  through `stale`.

### What the stray reads see

Two of the stray reads of `docs/stray-reads.md` are in these routines. Neither asks `fixed`;
both follow the readers given, as all stray reads do (`docs/rules/reading.md`, "Fixes and stray
reads").

- **The result pages before they are written** (`drawf-pages`): `read` of a byte this module has
  not written calls `stale`. With the core fixes on, the modules give no `strayRead`, so such a
  byte reads 0. With the core fixes off, `strayRead` reads the engine's own main memory, which
  holds at $0800–$09FF whatever the boot and the loaders left there (nothing in this doc ever
  writes there); the tests give the original's memory. In the eight play-throughs of
  `docs/stray-reads.md` no module read a byte before writing it.
- **Squares off the map, and the positions of units carried as cargo** (`off-map`): a map byte
  whose address falls below $D000 is read through the state block's `stray` hook. The engine
  never sets the hook, so such a byte reads 0 (unoccupied, tile 0) **with the core fixes on or
  off**; only a test that runs the original sets it. The original reads its own main memory
  there. This reaches the tile code (A's
  terrain under a reinforcement, I's rough-terrain bonus), the zone of control (A placing near
  the edge) and the search's heights (which never matter).

## Where the remake differs from the original

- The result pages are each module's own, not main memory.
- The routines' working bytes in zero page and page 3 are not written.
- Squares whose map byte lies below $D000 read 0 even with the core fixes off.
