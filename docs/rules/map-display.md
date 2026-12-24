# DRAW.F's map display (`MapDisplayApi`)

The map display draws the strategic map on the hi-res screen: the map window (20 × 10 squares,
each 2 × 2 text cells) or the full-map view (40 × 20 squares, each one text cell), the unit icon
on each square, the cursor (a square drawn inverted), and the window's scrolls when the cursor
or a unit reaches its edge. It is DRAW.F's code from $0ED4 to the end of the full map's routine,
which starts at $1D49 (`docs/disk-analysis.md`, the memory map). This doc states what the remake's
map display does for each member of `MapDisplayApi` (`src/engine/api.ts`), byte for byte: hi-res
page 1, zero page, page 3 and the state block. `src/rewrite/map-display.original.test.ts` compares
it with DRAW.F in the emulator.

It follows `docs/rules/reading.md`. The screen it draws through is `docs/rules/screen.md`, which
also says which CALL numbers reach which method ("CALL n"). DRAW.F's map routines (units in a
square, placing, removing and moving a unit) are `docs/rules/map-routines.md`. Citations are
DRAW.F's addresses. Numbers are decimal unless written with `$`. Where `api.ts`'s comments and
this doc differ, this doc gives the remake's behaviour.

## Terms

- **Bytes.** Every zero-page, page 3 and table value here is a byte of main memory. "$08
  becomes $08 + 1" means the byte at $08 becomes ($08 + 1) modulo 256; the same for every step
  that stores into a byte (−1 stores as 255). Comparisons of bytes are unsigned, 0–255. A value
  worked out from bytes and **not stored** (a difference, a column, an address) is a plain
  number, which can be negative or above 255; the doc says where that matters.
- **A word at a** is the byte at a plus 256 times the byte at a + 1.
- **The hi-res address of text row r** is screen.md's (Terms): $2000 + 128 × (r mod 8) + 40 ×
  (r div 8), for a whole number r of 0 or more. Line i (0–7) of the row is 1024 × i further on.
  Code may import it as `rowBase` from `src/engine/apple2-screen.ts`.
- **maxX and maxY** are the bytes $0C92 and $0C93 in main memory (69 and 47 with WL.INIT), read
  there each time: not `ctx.tables.maxX`. The **largest origin** is the bytes $0C90 and $0C91.
- **Hidden:** a unit whose position entry's +3 has bit 7 set (below, "Where the pictures come
  from").
- **The window's width and height** are 20 and 10 squares in mode 0, 40 and 20 in mode 1 (the
  table below).
- **The square** is ($08, $09): column $08, row $09 of the map. Every method works on it, or on
  the square given as arguments.
- **The window** is the part of the map shown, whose top-left square is ($0318, $0319), the
  **origin**. Its size depends on the **display mode**, the byte $0370 (POKE 880):

| $0370 | Mode | Squares shown | Each square | Hi-res area |
|---|---|---|---|---|
| 0 | the map window | 20 columns × 10 rows | 2 × 2 text cells (14 dots × 16 lines) | text rows 0–19, columns 0–39 |
| 1 | the full-map view | 40 columns × 20 rows | 1 text cell (7 dots × 8 lines) | text rows 0–19, columns 0–39 |

  Window column c and row r (counting from 0 at the origin) are map square (origin x + c,
  origin y + r). The modules only ever poke 0 or 1 into 880 (D's MAP toggles it; the loaders set
  it to 0), and this doc covers only those two values.

## How the display reaches memory

The display keeps nothing of its own: every byte below is read from memory each time it is
needed, so a module's POKE changes it at once. It uses the screen's memory in two ways, and the
difference counts:

- **Directly in `ram`** (the screen's main memory array): every zero-page and page 3 byte, and
  the tables at $0C80–$0D7F. Writes there are plain byte stores into `ram`.
- **Through the screen's `peek` and `poke`** (screen.md, "Memory"): the units' position entries,
  the map bytes, the tile graphics, and every byte of the hi-res page read or written. So a map
  byte whose address falls below $C000 reads **main memory**, one from $C000 to $CFFF reads 0,
  and one from $D000 the state block. (DRAW.F's map routines read such bytes differently:
  map-routines.md, "Squares off the map".) Every address given to `peek` and `poke` below is
  taken modulo 65,536.

The display writes no byte of the state block, draws no RND, pauses nowhere, waits for no key,
asks no fix and says nothing. It writes the text page never.

### The parameters

| Address | Set by | Meaning to the display |
|---|---|---|
| $08, $09 | POKE 8, 9 | the square (column, row) |
| $0318, $0319 | the display | the window's origin (column, row) |
| $031E | POKE 798 | if not 0, a square shows its terrain even with units on it (every module pokes 0) |
| $031F | POKE 799 | the direction of the cursor's step, 0–7 (below, "The step") |
| $0320 | POKE 800 | the side of the unit moved; the display only gives it back (`side`) |
| $0321 | the display, and POKE 801 (the modules poke only 0) | if not 0, squares are drawn inverted (the cursor) |
| $0324 | POKE 804 | if not 0, the square the cursor or unit moved to is drawn inverted after the move (every module that pokes it pokes 1) |
| $0345 | POKE 837 | the side whose hidden units are shown (every module pokes 255: none) |
| $0370 | POKE 880 | the display mode (above) |
| $0384 | POKE 900 | the tile drawn for a square off the map (nothing in the game sets it: 0) |

### The tables at $0C80–$0D7F (WL.INIT or TAC.INIT, in main memory)

The table file loaded at $0B00 (map-routines.md, "loadMapTables") also holds the display's
tables. The display reads them from main memory, not from `ctx.tables`.

| Address | Meaning | WL.INIT | TAC.INIT |
|---|---|---|---|
| $0C80, $0C81 | word: the window's tile graphics (mode 0) | $9700 | $9700 |
| $0C82, $0C83 | word: the unit position entries | $E7B8 | $ED08 |
| $0C84, $0C85 | word: the map | $EDF8 | $E485 |
| $0C86, $0C87 | the slots scanned, side 0 and side 1 | 180, 160 | 30, 30 |
| $0C8A | the number of sides | 2 | 2 |
| $0C8B | the icon of a square with both sides' units | 0 | 0 |
| $0C8C, $0C8D | the icon of a stack of several units, side 0 and side 1 | 80, 96 | 80, 96 |
| $0C90, $0C91 | the largest origin (column, row) | 50, 38 | 0, 0 |
| $0C92, $0C93 | the largest column and row of the map (maxX, maxY) | 69, 47 | 19, 9 |
| $0C9E, $0C9F | word: the full map's tile graphics (mode 1) | $9700 | $4268 |
| $0D00–$0D7F | the tile drawn for each tile code 0–127 | below | below |

Both WL.INITs (disk 1 and disk 2) have the same values here. $0D00 + c holds c for every code
c from 0 to 63; $0D40–$0D7F hold other bytes, which the map's tile codes (0–61 in the game)
never reach.

## Where the pictures come from

- **Tile graphics, mode 0** (overlay N, 4,096 bytes, loaded at $9700): 128 tiles of 32 bytes.
  Tile t starts at the word at $0C80 plus 32 × t (modulo 65,536). For each line i from 0 to 7
  of the square, bytes 4i, 4i + 1, 4i + 2 and 4i + 3 of the tile are, in that order, the line's
  byte of the top-left cell, the top-right cell, the bottom-left cell and the bottom-right cell.
  So bytes 0–31 give the square's top text row in lines 0–7 (left and right cell) and its
  bottom text row in lines 0–7, interleaved.
- **Tile graphics, mode 1** (overlay O, 2,048 bytes, loaded at $9700 for D's MAP view): 128
  tiles of 16 bytes. Tile t starts at the word at $0C9E plus 16 × t (modulo 65,536). Bytes 0–7
  are lines 0–7 of the cell when the cell's screen column is even, bytes 8–15 when it is odd (the
  hi-res colours shift with the column).
- Which overlay is loaded at $9700 when (N for most modules, O for D's MAP view when $0370 is
  1, COMBAT.SHP for the battle display) is the loaders' business, not the display's. The display
  draws whatever bytes the words at $0C80 and $0C9E point to.
- **The tile codes** are the map bytes' bits 0–6 (map-routines.md, "A square's map byte"); bit
  7 is the occupied flag. The tile drawn for code c is the byte at $0D00 + c.
- **The unit icons** are tile numbers into the same graphics: a unit's own icon is +2 of its
  position entry (map-routines.md, "A slot's position entry"; the game's icons are 64–96), a stack
  of one side's units shows that side's stack icon ($0C8C + side), and a square with both
  sides' units shows the contested icon ($0C8B). A unit whose +3 has bit 7 set is hidden: it
  counts only for the side named by $0345. This is the display's own reading of the bit, beside
  the uses map-routines.md gives it for DRAW.F's map routines (the zone of control, the
  search's heights in bits 0–6); the icon lookup below does test it.

## Common steps

The methods below are made of these steps. Each step's writes are listed; only the bytes'
final values are compared, but the order matters wherever a later read depends on an earlier
write, and the steps give that order.

### Keep and restore the square ($1289, $1294)

- **Keep:** $0322 becomes $08, then $0323 becomes $09.
- **Restore:** $08 becomes $0322, then $09 becomes $0323.

### The map byte's address ($1235)

1. Let w be maxX + 1, as a byte (the byte $0C92 plus 1, modulo 256: 70 with WL.INIT).
2. Let the product be $09 times w (a plain number, 0–65,025).
3. Writes: $19 becomes 0; $1A becomes w; $1B becomes the product's low byte; $1C its high byte
   (the product divided by 256, rounded down).
4. The address is the word at $0C84 plus the product plus $08, modulo 65,536. $00 becomes its
   low byte and $01 its high byte.

### The units' icon for the square ($1ADF)

1. $030D, $030C, $030B and $030A each become 255 (one byte a side, 4 in all), and $FB becomes
   255.
2. Let p be the word at $0C82. For each side s from 0, while s is below the byte $0C8A (tested
   before each side, so with 0 there no side is scanned; both table files give 2):
   1. For the slots k = 0, 1, …: if `peek(p)` is $08 and `peek(p + 1)` is $09 (the slot is on
      the square), and either s equals the byte $0345 or `peek(p + 3)` is below 128 (the unit is
      not hidden), then: if the byte $030A + s is 128 or more, it becomes `peek(p + 2)` (the
      unit's icon); otherwise it becomes the byte $0C8C + s (the side's stack icon). Then p
      becomes p + 4 (modulo 65,536) and k becomes k + 1 (a byte). Go on while k is below the
      byte $0C86 + s. The first slot is always tried, so a count of 0 tries one slot.
   2. $EB becomes k, after each side (so after both sides, the last side's count: 160 with WL.INIT, 30 in a
      battle).
3. $FE becomes p's low byte and $FF its high byte.
4. For each side s from 0, while s is below $0C8A (tested first, as in step 2): if the byte $030A + s is 128 or more, go to
   the next side. Otherwise, if $FB is below 128, the icon is the byte $0C8B (contested): stop
   here, leaving $FB as it is. Otherwise $FB becomes the byte $030A + s.
5. If no contested icon was found, the icon is $FB (255 when no unit is shown).

So side 1's slots follow side 0's in the table, as in map-routines.md. The slot count of each
side is read afresh for each slot.

### The tile of the square ($1D10, or $1D13 with the map byte given)

1. The map byte: when the step is given one, that byte; otherwise the address is worked out
   ("The map byte's address", with its writes) and the byte is `peek` of it.
2. If the map byte is below 128 (no unit): the tile is the byte $0D00 + the map byte.
3. Else, if $031E is not 0: the tile is the byte $0D00 + (the map byte − 128).
4. Else: the units' icon (above, with its writes). If it is not 255, the tile is the icon.
   If it is 255 (no unit shown): let a be the word at $00 (the address held in $00, $01, not
   the byte at address 0); the tile is the byte at $0D00 plus (`peek(a)` modulo 128), the map
   byte read again.
5. Then, if $08 is greater than maxX ($0C92), the tile becomes the byte $0384. Then, if $09 is
   greater than maxY ($0C93), the tile becomes the byte $0384.

The icon lookup of step 4 is made, with its writes, even for a square off the map, whose tile
step 5 then replaces.

### Drawing squares of the map window ($19FC; $1A01 keeps $0371)

The squares from window column $1D, row $1E (map square $08, $09) to window column $0307, row
$0308, row by row. Called "drawing the region"; with "keeping $0371" it skips step 1.

1. $0371 becomes 0.
2. If $0370 is not 0: draw the full map (below) instead, and nothing more here.
3. $FC becomes $08, then $FD becomes $1D.
4. Draw one square:
   1. $F9 becomes 0, $FB 0, $EC 0.
   2. Work out the tile of the square ($08, $09) (above).
   3. Let g be the word at $0C80 plus 32 × the tile (modulo 65,536), and the top be the hi-res
      address of text row (2 × $1E), and then 2 × $1D added to that address (a plain number):
      the row's address plus 2 × $1D, never the address of row 2 × $1E + 2 × $1D. The flip is 255 when $0321 is
      not 0, else 0.
   4. For each line i from 0 to 7, in order, let a be the top plus 1024 × i, and set, in this
      order: a to `peek(g + 4i)` XOR the flip; a + 1 to `peek(g + 4i + 1)` XOR the flip; a + 128
      to `peek(g + 4i + 2)` XOR the flip; a + 129 to `peek(g + 4i + 3)` XOR the flip. (A + 128
      is the same line of the next text row.)
   5. $F9 becomes 32.
5. If $1D is not $0307: $08 becomes $08 + 1, $1D becomes $1D + 1, and go to step 4.
6. If $1E is $0308: restore the square and stop.
7. $09 becomes $09 + 1, $1E becomes $1E + 1, $08 becomes $FC, $1D becomes $FD, and go to step 4.

The loop stops only on equality: every caller below gives an end column and row at or past the
start.

### Drawing the full map ($1D49)

All of the view, or (when $0371 is not 0) the square ($08, $09) alone.

1. If origin x + 39 is greater than maxX (plain numbers), the origin x becomes maxX − 39, or 0
   if that is below 0. Then the same for y: if origin y + 19 is greater than maxY, it becomes
   maxY − 19, or 0. (With WL.INIT the largest origin here is (30, 28), not $0C90's (50, 38).)
2. If $0371 is not 0: $0307 becomes $08 and $0308 becomes $09. Otherwise: $08 becomes origin
   x, $0307 origin x + 40, $09 origin y, $0308 origin y + 20.
3. Work out the tile of the square ($08, $09), the address worked out afresh.
4. Draw one cell:
   1. Let g0 be the word at $0C9E plus 16 × the tile (modulo 65,536). The row is ($09 − origin
      y) and the column ($08 − origin x), each modulo 256. $1D becomes the column.
   2. g is g0 + 8 when the column is odd, else g0. The flip is 255 when $0321 is not 0, else 0.
   3. For each line i from 0 to 7, in order: the byte at the hi-res address of the row, plus
      1024 × i, plus the column, is set to `peek(g + i)` XOR the flip.
5. $08 becomes $08 + 1. If $08 is now below $0307: the address in $00, $01 becomes that word
   plus 1 (modulo 65,536: $00 its low byte, $01 its high byte), the tile of the square is
   worked out with the map byte `peek` of that address (so $19–$1C are not written for it), and
   go to step 4.
6. $09 becomes $09 + 1. If $09 is now $0308 or more, go to step 7. Otherwise $08 becomes origin
   x, the tile of the square ($08, $09) is worked out with the address worked out afresh, and
   go to step 4.
7. Restore the square, then $0371 becomes 0.

So a whole view is 40 × 20 cells, drawn row by row, left to right. Nothing clips the cell's
place, in either of the two ways a single cell ($0371 set) can fall outside the view; a new
display must not clip either:

- **Through `drawSquare`**, which tested dx and dy against the origin before step 1 lowered it:
  the cell can only be right of or below the view (with WL.INIT, origin (50, 38) lowered to
  (30, 28): column up to 59, row up to 29).
- **Through a mode-1 scroll with $0371 set** (below, "The scrolls"): the square can be anywhere
  against the moved origin, so left of or above it too, and then the column or row is its
  difference modulo 256 (216–255 and the like).

The bytes go wherever the address falls (hi-res page 1 and, for rows past 23 or large columns,
main memory beyond it, up to about $4557), through `poke`.

None of $F9, $FB (outside the icon lookup), $EC, $FC or $FD is written in mode 1.

## The methods

### `redraw()` (CALL 3456, $0F73): the whole window

1. Keep the square.
2. $08 becomes origin x, $09 origin y, $1D 0, $1E 0, $0307 19, $0308 9.
3. Draw the region (with $0371 set to 0 first). In mode 1 that is the whole full map.

### `drawSquare()` ($1192): the square, if it is in the window

The square is $08, $09 as they are. (Callers poke whole numbers 0–255 there; so do the arguments
of `movedUnit` and `changedSquare`, below.)

1. Keep the square.
2. If $08 is greater than maxX: stop.
3. Let dx be $08 − origin x (a plain number). If dx is below 0, or dx is the window's width (20
   in mode 0, 40 in mode 1) or more: stop.
4. $1D becomes dx, and $0307 becomes dx.
5. If $09 is greater than maxY: stop.
6. Let dy be $09 − origin y. If dy is below 0, or dy is the window's height (10, or 20) or more:
   stop.
7. $1E becomes dy, $0308 becomes dy, and $0371 becomes 1.
8. Draw the region keeping $0371 (so in mode 0 it stays 1 afterwards; in mode 1 the full-map
   step clears it).

The square is drawn in the video $0321 holds (0, normal, unless a caller left it set). Each
"stop" leaves the bytes written so far (the kept square, and $1D and $0307 from step 4). In mode
1 the test of step 3 uses the origin as it is, before the full-map step keeps it on the map.

### `square()` (CALL 3531, $1CB6) and `cursor()` (CALL 3492, $1CA8)

- `square()`: $0321 becomes 0, then `drawSquare()`.
- `cursor()`: $0321 becomes 1, then `drawSquare()`, then $0321 becomes 0.

The cursor is the square drawn inverted: every byte of its tile XOR 255. It is removed by
drawing the square again normally; the display keeps no note of where it is.

### `centre()` (CALL 3534, $18E4): the window centred on the square

1. For the row first, then the column (i = 1, then i = 0):
   1. $FA becomes i, plus 2 in mode 1.
   2. Let v be the square's coordinate ($09 for the row, $08 for the column) less the half
      size: 4 for the row and 9 for the column in mode 0; 9 and 19 in mode 1 (from $191C). v is a
      plain number.
   3. If v is below 0: the origin's coordinate becomes 0.
   4. Else, if v is greater than the largest origin ($0C91 for the row, $0C90 for the column):
      the origin's coordinate becomes that largest origin.
   5. Else: the origin's coordinate becomes v if v is even, v − 1 if it is odd.
2. `redraw()`.

So the origin is always even unless the largest origin is odd (it is 50 and 38, or 0 and 0).
$FA ends 0 (mode 0) or 2 (mode 1). In mode 1 the largest origin is still $0C90, $0C91; the
full-map step then keeps the origin on the map (30, 28 at most).

Example: the square (30, 20) in mode 0: row 20 − 4 = 16, even, so origin y 16; column 30 − 9 =
21, odd, so origin x 20. The square is then at window column 10, row 4.

### `follow()` ($1CBE): the window follows the square

After the cursor or a unit has moved to the square, the window scrolls when the square is on
its edge. In this order, each test reading the bytes as they are then (a scroll changes the
origin; every scroll leaves $08 and $09 as they were):

1. $FA becomes 255.
2. If $08 is origin x: `scrollLeft()`.
3. If $09 is origin y: `scrollUp()`.
4. Let the right edge be origin x + 19 (mode 0) or + 39 (mode 1), as a byte. If it is $08, and
   it is not maxX: `scrollRight()`.
5. Let the bottom edge be origin y + 9 (mode 0) or + 19 (mode 1), as a byte. If it is $09, and
   it is not maxY: `scrollDown()`.

So the window scrolls when the square reaches its first or last column or row, except at the
map's right and bottom edges. At the left and top edges the scroll itself does nothing when
the origin is 0 already.

### The scrolls: 2 squares, 1 at the map's edge

Each scroll moves the origin 2 squares, or 1 when one step reaches the limit (0, or the largest
origin $0C90 / $0C91, in mode 1 too). In mode 0 it moves the picture already on the screen and
draws only the squares that came in. In mode 1 it moves nothing on the screen and does the
full-map step ("Drawing the full map") with $0371 **as it is**, not cleared first, and the
steps rule:

- with $0371 at 0 (the usual case) the whole view is drawn again, the origin first kept on the
  map (so the origin can go past maxX − 39 or maxY − 19 and come back: worked example 6);
- with $0371 not 0, only the one cell of the square ($08, $09) is drawn, unchecked against the
  view, at the new origin (see the note under "Drawing the full map"), and then $0371 becomes 0.
  $0371 is left at 1 by a mode-0 `drawSquare`; in the game D centres the window (CALL 3534,
  which clears it) when it starts after switching the mode, so the
  one-cell case does not arise in play, but the display does it as stated.

In mode 1 `scrollRight` and `scrollLeft` do not write $FA (step 5 comes after step 4);
`scrollDown` and `scrollUp` leave it at n.

#### `scrollDown()` (CALL 3459, $0ED4)

1. Keep the square. $FA becomes 0.
2. If origin y is $0C91: stop.
3. Origin y becomes origin y + 1, and $FA 1. If origin y is not $0C91 now: origin y becomes
   origin y + 1, and $FA 2. Let n be $FA (1 or 2).
4. In mode 1: draw the full map (with $0371 as it is, not cleared first), and stop.
5. $1E becomes 0, $1D becomes 2 + n, $0307 becomes 19.
6. Copy text row $1D to text row $1E (below, "Copying a row"). If $1D is $0307, go to step 7.
   Otherwise $1D becomes $1D + 1, $1E becomes $1E + 1, and repeat this step.
7. $FA becomes 10 − n. $09 becomes origin y + (10 − n), $08 becomes origin x, $1D becomes 0, $1E
   becomes 10 − n, $0307 19, $0308 9.
8. Draw the region (with $0371 set to 0 first): window rows 10 − n to 9.

So text rows 2 + n … 19 move up to rows 0 … 17 − n. With n = 2 that is 4 text rows, 2 squares,
as it should be. **With n = 1 it is 3 text rows**, one more than a square: rows 0–16 then hold
the old rows 3–19, half a square out of place, row 17 keeps what it had, and only window row 9
(text rows 18–19) is drawn. The window stays so until something redraws it. This is the
original's code, kept (a cosmetic bug).

#### `scrollUp()` (CALL 3462, $0F94)

1. Keep the square. $FA becomes 0.
2. If origin y is 0: stop.
3. $FA becomes 1, and origin y becomes origin y − 1. If origin y is not 0 now: $FA becomes 2,
   and origin y becomes origin y − 1. Let n be $FA.
4. In mode 1: draw the full map ($0371 as it is), and stop.
5. $1E becomes 19, $1D becomes 17 − n, $0307 becomes 0.
6. Copy text row $1D to text row $1E. If $1D is $0307, go to step 7. Otherwise $1D becomes $1D
   − 1, $1E becomes $1E − 1, and repeat this step.
7. $09 becomes origin y, $08 origin x, $1D 0, $1E 0, $0307 19, $0308 n − 1.
8. Draw the region ($0371 to 0 first): window rows 0 to n − 1.

Text rows 17 − n … 0 move down to rows 19 … 2 + n, the bottom ones first. With n = 1 the shift is
again 3 text rows (rows 0–16 to 3–19; text row 2 keeps what it had; window row 0 is drawn): the
same kept bug. $FA ends n.

#### `scrollRight()` (CALL 3465, $1021)

1. Keep the square.
2. If origin x is $0C90: stop.
3. Let n be 1, and origin x becomes origin x + 1. If origin x is not $0C90 now: n is 2, and
   origin x becomes origin x + 1.
4. In mode 1: draw the full map ($0371 as it is), and stop.
5. $FA becomes n.
6. For each text row from 0 to 19, in order: for each line 0–7, in order, the bytes of columns
   2n, 2n + 1, … 39 are copied, left to right, to columns 0, 1, … 39 − 2n of the same line (a
   byte read with `peek`, then written with `poke`, one at a time). After each row, $1E becomes
   the row.
7. $1E becomes 0, $1D becomes 20 − n, $0307 19, $0308 9, $08 becomes origin x + 20 − n, $09
   becomes origin y.
8. Draw the region ($0371 to 0 first): window columns 20 − n to 19.

Columns 40 − 2n to 39 keep their old bytes until step 8 draws over them. $FA is not written when
the scroll stops at step 2 or 4.

#### `scrollLeft()` (CALL 3468, $10B4)

1. Keep the square.
2. If origin x is 0: stop.
3. Let n be 1, and origin x becomes origin x − 1. If origin x is not 0 now: n is 2, and origin x
   becomes origin x − 1.
4. In mode 1: draw the full map ($0371 as it is), and stop.
5. $FA becomes n.
6. For each text row from 0 to 19, and each line 0–7, in order: the bytes of columns 39 − 2n,
   38 − 2n, … 0 are copied, right to left, to columns 39, 38, … 2n of the same line. ($1E is not
   written here.)
7. $1E becomes 0, $1D 0, $0307 n − 1, $0308 9, $08 origin x, $09 origin y.
8. Draw the region ($0371 to 0 first): window columns 0 to n − 1.

#### Copying a row (scrollDown, scrollUp)

Copying text row f to text row t: for each line 0–7, in order, for each column from 39 down to
0, the byte at the hi-res address of row t, plus 1024 × the line, plus the column, is set to
`peek` of the same place in row f.

### The step ($1C5C)

Used by `moveCursor` and `movedUnit`. It steps the square one square in direction $031F:

1. $FA becomes 0. Keep the square.
2. The mask is, for $031F modulo 8 = 0 to 7: 1, 9, 8, 12, 4, 6, 2, 3 (from $1281). $FB becomes
   the mask.
3. In this order, for each part in the mask:
   1. 8 (x + 1): if $08 is maxX or more, the edge; else $08 becomes $08 + 1.
   2. 4 (y + 1): if $09 is maxY or more, the edge; else $09 becomes $09 + 1.
   3. 2 (x − 1): if $08 is 0, the edge; else $08 becomes $08 − 1.
   4. 1 (y − 1): if $09 is 0, the edge; else $09 becomes $09 − 1.
4. **The edge:** restore the square (the parts already made are undone: the square is back
   where it started), $FA becomes 1, and the step ends.

So the directions are N, NE, E, SE, S, SW, W, NW, as in map-routines.md ("Directions"), but at
an edge the whole step is undone, even a diagonal's first part. $FA ends 0 after a step made
and 1 at an edge.

### `moveCursor()` (CALL 3498 with slot 255, $12DC): the cursor moves

The module has poked the cursor's square into 8 and 9, the direction into 799, 1 into 804, and
255 into 235 (which the display does not read).

1. `drawSquare()`: the old square drawn in the video $0321 holds (normally, removing the
   cursor).
2. The step.
3. `follow()`.
4. If $0324 is not 0: `cursor()` (the square, now the new one, inverted).

At an edge the square does not move, so with $0324 set the cursor is drawn again where it was.
With $0324 at 0 the cursor is left undrawn. The square the cursor ends on is in $08, $09.

### `movedUnit(x, y)`: the display part of CALL 3498 with a unit

The module has moved the unit in the state (`DrawFApi.moveOneSquare`) and passes the square
(x, y) the unit was on before; it has poked the direction into 799, 1 into 804 and the side into
800.

1. If x is greater than maxX: stop (nothing written).
2. $08 becomes x.
3. If y is greater than maxY: stop.
4. $09 becomes y.
5. `drawSquare()`: the old square, now without the unit.
6. The step.
7. `follow()`.
8. `drawSquare()`: the new square, with the unit.
9. If $0324 is not 0: `cursor()`.

$08 and $09 end at the square the display's own step left: the stepped square when the step is
made, and **the old square at an edge**, since the step is then undone whole (above). This is
so even when `moveOneSquare` moved the unit part of the way (map-routines.md, "moveOneSquare":
it keeps the parts made): the display does not use `moveOneSquare`'s result, `follow` works
from the old square, and step 8 draws the old square again; the unit's partly-stepped square is
not drawn. x and y are whole numbers 0–255 (the unit's +0 and +1 before the move). The original
differs here (see the differences at the end).

### `changedSquare(x, y)`: a square redrawn after a unit was placed or removed

- Without arguments (after a unit is placed, CALL 3471, or CALL 3480): `drawSquare()` on the
  square ($08, $09) as the module poked it.
- With x and y (after a unit is removed, CALL 3474, or CALL 3486: the unit's square before):
  1. If x is greater than maxX: stop (nothing written).
  2. $08 becomes x.
  3. If y is greater than maxY: stop.
  4. $09 becomes y, then `drawSquare()`.

Both arguments are given or neither; the modules never give one alone. They are whole numbers
0–255 (a unit's +0 and +1). (With only one given,
the remake ignores it and draws ($08, $09).)

### `side`

The byte $0320 (POKE 800), read from main memory each time it is asked. The display itself
never reads it.

## Making the display (`MapDisplayFactory`)

The factory is called once, by the screen as it is made, with the screen (screen.md, "Making a
screen", step 4). It writes nothing and reads nothing then. The display it returns works on that
screen's `ram`, `peek` and `poke` from then on.

There is no display without a screen: in the headless games the modules skip every display call
(reading.md, "Without a screen").

## Where the display throws

Nowhere. No method throws, whatever the bytes hold: there are no guards here on inputs no module
gives.

## What the display writes, in all

| Where | Bytes | By |
|---|---|---|
| Zero page | $00, $01 (the map byte's address) | every tile worked out |
| | $08, $09 (the square) | most methods: see each |
| | $19, $1A, $1B, $1C (the address's product) | each address worked out afresh |
| | $1D (window column) | drawing the region, drawing the full map (the cell's column), `drawSquare`, the scrolls, `redraw` |
| | $1E (window row) | drawing the region (mode 0 only), `drawSquare`, the mode-0 scrolls, `redraw`; never by drawing the full map |
| | $EB (the last side's slot count) | each icon lookup |
| | $EC, $F9, $FC, $FD | drawing the region (mode 0) |
| | $FA | `centre` (ends 0 or 2), `follow` (255), the step (0 or 1), the scrolls: `scrollDown` ends 0 if it stops at once, else 10 − n in mode 0 and n in mode 1; `scrollUp` 0 or n; `scrollRight`, `scrollLeft` n in mode 0, not written otherwise |
| | $FB | the icon lookup, drawing the region (mode 0), the step |
| | $FE, $FF (the position after the last slot) | each icon lookup |
| Page 3 | $0307, $0308 (the end column and row) | the drawing steps, `drawSquare`, the scrolls, `redraw` |
| | $030A–$030D (each side's icon) | each icon lookup |
| | $0318, $0319 (the origin) | `centre`, the scrolls, drawing the full map |
| | $0321 (inverted) | `square`, `cursor` |
| | $0322, $0323 (the kept square) | keep the square |
| | $0371 (one square) | drawing the region, `drawSquare`, drawing the full map |
| Hi-res page 1 | text rows 0–19 (and, in the unclipped case of the full map, wherever the address falls) | the drawing steps, the scrolls |

Nothing else: not the text page, not the state block, not the other page 3 bytes. Note that $EB
is the byte modules poke the unit's slot into (POKE 235): any square drawn with a unit on it
changes it.

## Worked examples

1. **One square in the window.** Mode 0, origin (20, 16), $0321 0, $031E 0. `square()` with the
   square (30, 20), whose map byte is 13 (no unit): $0322, $0323 = 30, 20; dx 10, dy 4; $1D,
   $0307 = 10; $1E, $0308 = 4; $0371 = 1. The tile is $0D00 + 13, which holds 13; g = $9700 + 416
   = $98A0. The top is the hi-res address of text row 8 plus 20: $2028 + 20 = $203C. Line 0
   writes $203C, $203D, $20BC, $20BD from $98A0–$98A3; line 1 writes $243C, $243D, $24BC, $24BD
   from $98A4–$98A7; and so on to line 7. Then $F9 32, $FB 0, $EC 0, $FC 30, $FD 10, $19 0, $1A
   70, $1B and $1C the product 20 × 70 = 1400 ($78, $05), $00, $01 the address $EDF8 + 1400 + 30
   = $F38E. $08, $09 end 30, 20 (restored); $0371 stays 1.
2. **A square with units.** As example 1, but the map byte is 141 (13 with the occupied flag)
   and two Highlord units and no Whitestone unit are on it, neither hidden. The icon lookup
   gives $030A the stack icon 80 (the first unit gives its icon, the second turns it into the
   stack), $030B stays 255, $FB 80, $EB 160, $FE, $FF the address after Whitestone's last slot
   ($E7B8 + 4 × 340 = $ED08). Tile 80 is drawn from $9700 + 2560 = $A100.
3. **The cursor moving east to the window's last column.** Mode 0, origin (20, 16), the cursor
   at (38, 20), POKE 799 = 2, POKE 804 = 1. `moveCursor()`: (38, 20) is drawn normally; the step
   makes $08 39 ($FB 8, $FA 0); `follow()`: 39 is not origin x and 20 not origin y; the right
   edge 20 + 19 = 39 is $08 and not maxX, so `scrollRight()`: origin x 22, n 2, every line of
   text rows 0–19 shifted 4 bytes left, and window columns 18 and 19 (map columns 40 and 41)
   drawn; the bottom edge 25 is not 20. Then `cursor()` draws (39, 20) inverted at window
   column 17. So the cursor never rests on the window's last column or row, except at the map's
   right or bottom edge.
4. **A scroll of one square at the map's edge.** Mode 0, origin x 49, $0C90 50: `scrollRight()`
   makes origin x 50, n 1, shifts every line 2 bytes left, and draws window column 19 (map
   column 69).
5. **Centring in the full-map view.** Mode 1, the square (60, 40): row 40 − 9 = 31, odd, so 30;
   column 60 − 19 = 41, odd, so 40. `redraw()`: drawing the full map keeps the origin on the map:
   40 + 39 is past 69, so origin x 30; 30 + 19 is past 47, so origin y 28. The view shows
   columns 30–69 and rows 28–47, and $FA ends 2.
6. **A scroll in the full-map view.** Mode 1, origin (30, 28), $0371 0, $FA 255.
   `scrollRight()` (CALL 3465; `follow` would not call it here, the right edge 69 being maxX):
   origin x is not $0C90 (50), so it becomes 31, then 32 (n 2); in mode 1 the full map is drawn: 32
   + 39 is past 69, so origin x goes back to 30, and the whole view is drawn again as it was. $FA
   stays 255. `scrollDown()` from the same origin: origin y 28 is not $0C91 (38), so it becomes 29,
   then 30, $FA 2; the full map puts origin y back to 28. So in mode 1 the window never moves past
   (30, 28), and a scroll there redraws the view unchanged.

## Where the remake differs from the original

- The step's direction (POKE 799) is taken modulo 8; the original reads its mask at $1281 plus
  the direction as it is, so a direction of 8 or more reads DRAW.F's code after the table.
- The display part of CALL 3498 with a unit (`movedUnit`) differs for a unit off the map and at
  an edge: it stops at once, writing nothing, when x is past maxX, and after setting $08 when y
  is past maxY, and it does not write $FB = side or $EB = slot. The original steps and follows
  whether or not the unit was on the map.

The vertical scrolls' 3-row shift for one square is the original's own, kept.
