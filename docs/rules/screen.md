# The screen (`ScreenApi`)

The screen is everything the modules draw with: Applesoft's PRINT and its relatives, the
monitor's output to the text page, DRAW.F's output hook that draws the same text on the hi-res
screen, DRAW.F's clears, BORDER.O's boxes, the cursor of typed lines, DRAW.F's list of strings
(CALL 3537), and the pauses. This doc states what the remake's screen does for each member
of `ScreenApi` (`src/engine/api.ts`), byte for byte: the hi-res page, the text page, zero page,
the rest of main memory and the state block, and the pauses it reports. "Where the remake
differs from the original", at the end, lists the differences from the original.

The map display (the map window, the full map, the cursor square, the scrolls) is a separate
foundation with its own doc, `docs/rules/map-display.md`. This doc says only how the screen
builds it and which CALL numbers it hands to it.

Citations are the original's addresses: DRAW.F's ($0D80–$1FFF), the runtime library L's
($A700–$AFFF), Applesoft's ($D000–$F7FF), the monitor's ($F800–$FFFF), and BORDER.O's in the
state block ($FC00). Numbers in this doc are decimal unless written with `$` (hexadecimal).

## Terms

- **Byte arithmetic.** Every zero-page and main-memory value here is a byte. "CH becomes CH +
  1" means the byte at $24 becomes (CH + 1) modulo 256, and so on for every step that stores
  into a byte. A comparison of two bytes compares them as unsigned numbers 0–255. A value
  worked out from bytes but **not stored** (a difference, a count, a loop's column or row) is a
  plain number, which can be negative or above 255; the doc says so where it matters.
- **Reducing a number to a byte or an address.** Where the doc takes "the whole part of x,
  modulo 256" (or 65,536), the fraction is dropped toward 0 first (−1.5 gives −1, 2.7 gives 2;
  not a number and the infinities give 0), and then the result is taken modulo 256, a negative
  counting back from 256 (−1 gives 255, −2 gives 254). Where the doc says "n − 1, its whole
  part", 1 is subtracted **first**, then the fraction dropped: n = 0.5 gives −0.5, whose whole
  part is 0, so 0; n = 0 gives −1, so 255.
- **The window and the cursor** are these zero-page bytes of main memory. The screen keeps
  nothing of them elsewhere: every routine reads them from main memory each time, so a POKE by
  a module changes them at once.

| Address | Name | Meaning |
|---|---|---|
| $20 (32) | WNDLFT | the window's left edge (text page column) |
| $21 (33) | WNDWDTH | the window's width |
| $22 (34) | WNDTOP | the window's top row |
| $23 (35) | WNDBTM | the row below the window's last row |
| $24 (36) | CH | the cursor's column |
| $25 (37) | CV | the cursor's row |
| $28, $29 (40, 41) | BASL, BASH | the text page address where the cursor's row starts in the window (low byte, high byte) |
| $32 (50) | INVFLG | the video: 255 normal, 63 inverse |
| $F3 (243) | FLASH | Applesoft's flash mask, OR-ed into printed characters |

- **BAS** means the 16-bit address BASL + 256 × BASH.
- **The text address of row r** (the monitor's BASCALC) is $0400 + 128 × (r mod 8) + 40 × (r
  div 8), where r mod 8 is always 0–7 and r div 8 rounds down. Row 0 is $0400, row 1 $0480, row
  8 $0428, row 23 $07D0. This is the remake's formula exactly, for any r: it does not keep
  only r's low bits, so row 24 is $0478, row 255 is $0C58, and row −1 (reached only as WNDBTM −
  1 with WNDBTM 0) is $0758.
- **The hi-res address of row r** (DRAW.F $1E31/$1E49) is $2000 + 128 × (r mod 8) + 40 × (r
  div 8): the address of the text row's top line, column 0. Line i of the row (0–7, top to
  bottom) is 1024 × i further on. Code may import this as `rowBase` from
  `src/engine/apple2-screen.ts`. Neither formula limits r; the routines below say which rows
  they reach.
- **Setting the row to r** (the monitor's TABV and VTAB) means: CV becomes r, then BAS becomes
  the text address of row r plus WNDLFT, added as 16-bit numbers (a carry out of the low byte
  goes into BASH): BASL the low byte of the sum, BASH the high byte. CH is not changed.
- **How the screen writes and reads main memory.** `drawChar` writes through `poke` (below).
  Every other routine here reads and writes the bytes of `ram` directly, at the address worked
  out, which is not wrapped: an address of 49,152 or more (BAS + CH can reach one only if a
  module pokes BASH high) is outside `ram`, so a write there is lost (nothing is written
  anywhere) and a read there gives no number (`undefined`, which the routine then uses as it
  is). The modules never make such addresses.
- **The two columns.** On the text page a character goes to BAS + CH, so CH counts from the
  window's left edge. On the hi-res screen DRAW.F's hook draws at column CH of the row, counting
  from the screen's left edge: it ignores WNDLFT. With a window whose left edge is 0 the two
  agree. With WNDLFT = 1 (windows of E, G, U, W and the news use it), text the cursor puts in
  column CH lands one column further right on the text page than on the hi-res screen (worked
  example 2). The original does this too. (`api.ts` calls `clearRows` "inside the
  window": it clears these hi-res columns, WNDLFT to WNDWDTH − 1 from the screen's edge, which is
  the window only when WNDLFT is 0. Where `api.ts`'s comments and this doc differ, this doc gives
  the remake's behaviour.)

## Making a screen (`ScreenFactory`)

A `ScreenFactory` is called with a state block, a main memory (`ram`, or nothing) and a map
display factory (`makeMap`). It makes the screen in this order:

1. `state` is the state block given (the same object, not a copy): every write the screen makes
   to the state block goes into it.
2. The fields start as: `textMode` false, `animationSteps` 0, `clears` 0, `onDelay` and `onMark`
   not set.
3. `ram` is a **new** array holding a copy of the first 49,152 bytes ($0000–$BFFF) of the memory
   given; without one it is 49,152 zero bytes. A memory shorter than 49,152 bytes gives a `ram`
   just as long as it (no zeros added); the start always gives at least 49,152. The memory given
   is not used again.
4. `map` is `makeMap` called once with the new screen itself, last, so every field and `ram`
   exist when the map display is made (it works on the screen's `ram`, `peek` and `poke`).

The screen sets up nothing else: it writes nothing into main memory or the state block when it
is made. The window, the cursor, the video and the font are whatever the memory given holds
(the start, `StartApi.boot`, gives memory as HELLO leaves it).

## Where the screen throws

In these cases the screen throws an error, at the same point; any error will do, since nothing
compares the message. These are the remake's guards on inputs no module gives. In each case the
call has changed nothing when it throws:

1. `vtab(n)` when n − 1 (its whole part, modulo 256) is 24 or more.
2. `num(x)` when x is not a whole number below 1,000,000,000 either way.
3. `drawChar` with a character whose code modulo 128 is below 32, which `hideCursor` passes for
   a text page byte 0–31 or 128–159 under the cursor (the first glyph byte is read before any
   byte is written, so nothing is drawn).
4. `call(3546)` when main memory 251 is not 0, 1 or 2.
5. `call(n)` for any n not in the table under "CALL n".

Nowhere else does the screen stop: no other value it is given makes it throw, and it clamps
nothing. One case never ends instead: `printString` on a list without enough 255s loops for
ever (no module gives such a list).

## Memory: `ram`, `peek`, `poke`, `hires`

- `ram` is main memory $0000–$BFFF, written in place by every routine below.
- `peek(a)`: a is first reduced modulo 65,536 (a whole number; a fraction is dropped toward 0,
  and a negative a counts back from 65,536). Then: below $C000, the byte of `ram`; from $D000,
  the state block's byte; from $C000 to $CFFF, 0.
- `poke(a, v)`: a as for `peek`; v is reduced to a byte (its whole part modulo 256, so 256 is 0
  and −1 is 255). Below $C000 the byte of `ram` is set; from $D000 the state block's byte is set
  (with the byte, so the state block never refuses it); from $C000 to $CFFF nothing happens.
- `hires()` gives hi-res page 1, the 8,192 bytes of `ram` from $2000 to $3FFF, as a view of
  `ram` itself (not a copy): later writes show through it.

## Drawing a character (`drawChar`, DRAW.F $1E93)

`drawChar(row, col, c)` draws the font's glyph for character c in text row `row`, column `col`
of the hi-res screen. The font is ROPE.CHR, 768 bytes in the state block at $FD00–$FFFF: 96
glyphs of 8 bytes, one byte a line from the top, each byte written to the screen as it is (bit
7 the hi-res palette bit, bits 0–6 the dots).

1. The glyph number is (c mod 128) − 32, taken modulo 256. Its glyph starts at $FD00 + 8 × that
   number in the state block. Characters 32–95 (and 160–223) are the letters, digits and
   punctuation; 96–101 are the box pieces and 104 the cursor block (below); 102, 103 and
   105–127 draw whatever the font holds there.
2. If c mod 128 is below 32 the glyph would lie past $FFFF. The screen then throws the
   state block's range error (a read outside it) before it writes anything ("Where the screen
   throws"). (The original reads zero page there instead.)
3. The flip is 0 when INVFLG is 128 or more (normal video) and 255 otherwise (inverse).
4. For each line i from 0 to 7, in order: glyph byte i is read, then the byte at the hi-res
   address of `row`, plus `col`, plus 1024 × i, is set to it XOR the flip, through `poke` (so the
   address is reduced as `poke` reduces it). For every row and column 0–255, which is all the
   screen and the modules give, the address is below $C000.

Nothing else changes: no cursor, no zero page, not the text page. The video used is the one in
INVFLG at the time of the call, whatever character is drawn.

## Output: `outdo`, `cout`

Every character the screen prints goes through `cout`; `print`, `num`, `cr`, `spc` and `tab`
go through `outdo` first.

### `outdo(c)` (Applesoft's OUTDO, $DB5C)

1. c becomes c OR 128 (bit 7 set).
2. If c is now 160 or more, c becomes c OR FLASH (the byte at $F3).
3. `cout(c)`.

`inverse` and `normal` both set FLASH to 0, so step 2 changes nothing unless a module pokes
243.

### `cout(c)` (the monitor's COUT, through DRAW.F's output hook $1EEA)

c is a byte, 0–255: the screen and the modules never give anything else to `cout` or `outdo`,
and a new screen need not reduce it. The hook draws on the hi-res screen whatever `textMode` is
(TEXT does not switch it off), so text printed while the text page shows is drawn on the hi-res
page too. The hook draws on the hi-res screen first and then hands c to the monitor's
COUT1, which writes the text page. In order:

1. **Remember** CH and CV.
2. **The hi-res screen** (DRAW.F $1EFD–$1F18):
   - if c is 160 or more: draw c at row CV, column CH (`drawChar`); then CH becomes CH + 1; if CH is
     now WNDWDTH or more, CV becomes CV + 1, and if CV is now WNDBTM or more, scroll the hi-res
     window (below);
   - else if c is 141 (a carriage return): CV becomes CV + 1, and if CV is now WNDBTM or more, scroll
     the hi-res window;
   - else: nothing.
3. **Put back** CH and CV as remembered in step 1. (BAS was not changed.)
4. **The text page** (COUT1):
   1. if c is 160 or more, c becomes c AND INVFLG (so in inverse video a printed character is
      stored as 0–63);
   2. if c is now 160 or more, or below 128: the byte at BAS + CH is set to c; CH becomes CH + 1;
      and if CH is now WNDWDTH or more, a carriage return on the text page (below). Done;
   3. otherwise (128–159): 141 is a carriage return on the text page, 138 a line feed on the
      text page, 136 a backspace; every other code does nothing.

So the cursor after `cout` is the text page's: the hi-res part's changes to CH and CV never
last. A character below 128 (which only `printString` and direct `cout` calls can pass) draws
nothing on the hi-res screen but is stored on the text page and moves CH.

### Scrolling the hi-res window (DRAW.F $1F30, as the remake does it)

1. Let `to` be WNDTOP. For `from` = WNDTOP + 1, WNDTOP + 2, …, while `from` is below 24 **and**
   below WNDBTM (tested before each row, so possibly no row at all): for each line 0–7 in order,
   copy the hi-res bytes of columns WNDLFT, WNDLFT + 1, … up to WNDWDTH − 1, in that order (none
   when WNDLFT is WNDWDTH or more), from row `from` to row `to`; then `to` becomes `to` + 1
   (`from` and `to` are plain numbers).
2. On row `to` (the last row reached; WNDTOP itself when no row was copied), draw character 160
   (a space) at each column WNDLFT, WNDLFT + 1, … up to WNDWDTH − 1, in that order, with
   `drawChar`; none when WNDLFT is WNDWDTH or more. So the row is blanked in the current video
   (in inverse video it is filled with inverse spaces).

The columns are counted from the screen's left edge, as in the hook: WNDLFT up to WNDWDTH − 1,
not WNDLFT up to WNDLFT + WNDWDTH − 1. The original's code at $1F71 lowers CV, which the hook
then puts back; the remake does not change CV here. (The remake differs from the
original only in windows one row high or with WNDLFT at or past WNDWDTH: see the differences at
the end.)

### The text page's carriage return, line feed and backspace (the monitor's)

- **Carriage return:** CH becomes 0, then a line feed.
- **Line feed:** CV becomes CV + 1 (a byte). If CV is now below WNDBTM, set the row to CV.
  Otherwise CV becomes CV − 1 again, and the text window scrolls:
  1. for each row r = WNDTOP, WNDTOP + 1, … while r + 1 is below WNDBTM (none when WNDBTM is
     WNDTOP + 1 or less), in order: the WNDWDTH bytes of row r + 1 starting at its text address
     plus WNDLFT are copied, left to right, to the same places of row r;
  2. the WNDWDTH bytes of row WNDBTM − 1 starting at its text address plus WNDLFT are set to 160
     (a normal space, whatever the video), left to right. This is done even when no row was
     copied; WNDBTM − 1 is a plain number here, so with WNDBTM 0 it is row −1 ($0758, Terms);
  3. set the row to CV (BAS is worked out again).
- **Backspace:** CH becomes CH − 1 (a byte). If CH is now below 128, done. Otherwise (CH was 0,
  or 129 or more) CH becomes WNDWDTH − 1; then, if WNDTOP is CV or more, done (the cursor stays
  on its row); else set the row to CV − 1.

The text page's window is WNDLFT to WNDLFT + WNDWDTH − 1, as the text page counts it.

## The BASIC statements

### `print(text)` (PRINT of a string, the line not ended)

Each character of the text in order, by its code, through `outdo`. The modules print codes 32–95
only (capitals, digits, punctuation, space); a code 0–31 or 96–127 goes through the same steps.
No text has a code above 127 (no module prints one), and a new screen need not handle one.

### `num(x)` (PRINT of a number, the line not ended: PRNTFAC $ED2E, FOUT then STROUT)

The number's text, then `print` of it. The remake formats **whole numbers only**:

- x must be a whole number with an absolute value below 1,000,000,000. Its text is its decimal
  digits, with no leading zeros, no spaces before or after, and a minus sign first when it is
  negative. Zero (and minus zero) is `0`.
- Anything else (a fraction, a number of 1,000,000,000 or more either way, not a number, an
  infinity) makes the screen throw an error (`FOUT of x not modelled`) before anything is
  printed: it prints nothing.

| x | Printed |
|---|---|
| 0 | `0` |
| 7 | `7` |
| 348 | `348` |
| −12 | `-12` |
| 999999999 | `999999999` |
| −999999999 | `-999999999` |
| 1000000000 | error |
| 0.5, −0.25, 1/3 | error |
| 0.001, 1E30 | error |

What the original prints for the error cases is Applesoft's FOUT (see the differences at the
end). No module is known to print such a number; each phase doc says what its numbers are.

### `cr()` (PRINT's carriage return, CRDO $DAFB)

`outdo(13)`, which is `cout(141)`: on the hi-res screen the cursor row moves down (scrolling the
hi-res window when it passes WNDBTM) and is put back; on the text page a carriage return.

### `comma()` (PRINT's comma, L $A92A)

No character is printed and nothing is drawn. If CH is 24 or more, `cr()`. Otherwise CH becomes the
next multiple of 16 above CH (CH 0–15 go to 16, CH 16–23 to 32). BAS is not changed.

### `spc(n)` (SPC, L $A93B)

The whole part of n, modulo 256 (Terms; so `spc(256)` prints none and `spc(-1)` 255), spaces: that many `outdo(32)`, one
after another (each a space with FLASH OR-ed in, drawn in the current video).

### `tab(n)` (TAB, L $A94A)

Let the target be n − 1, its whole part modulo 256 (Terms: the 1 subtracted first). The count is
the target minus CH, as plain numbers (not a byte: it can be negative). If the count is above 0,
that many spaces, as `spc` prints them; if it is 0 or below, nothing. So TAB 5 at CH 20 prints
nothing. TAB never moves the cursor back, and moves it only by printing spaces.

### `htab(n)` (HTAB, L $A95A → Applesoft $F7EA)

1. Let x be n − 1, its whole part modulo 256 (Terms: HTAB 1 is 0; HTAB 0 is 255; HTAB 1.5 is 0).
2. While x is 40 or more: x becomes x − 40, then `cr()`.
3. CH becomes x.

So HTAB 41 does one carriage return and goes to column 0; HTAB 0 does six and goes to column 15.
BAS changes only through the carriage returns.

### `vtab(n)` (VTAB, L $A960 → Applesoft $F259 → TABV $FB5B)

Let y be n − 1, its whole part modulo 256 (Terms). If y is 24 or more (VTAB 0, VTAB 25 and up),
the screen throws a range error and changes nothing. Otherwise set the row to y (CV and
BAS; CH is kept). VTAB ignores the window's top and bottom.

### `inverse()`, `normal()` (Applesoft $F277, $F273)

- `inverse`: INVFLG becomes 63 and FLASH 0.
- `normal`: INVFLG becomes 255 and FLASH 0.

Nothing else changes; nothing is redrawn.

### `home()` (HOME, the monitor's $FC58)

The text page only; the hi-res screen is untouched and `clears` does not change.

1. For each row r = WNDTOP, WNDTOP + 1, … while r is below WNDBTM (none when WNDTOP is WNDBTM or
   more), in order: the WNDWDTH bytes starting at the row's text address plus WNDLFT are set to
   160, left to right.
2. CH becomes 0, and set the row to WNDTOP.

### `text()` (TEXT, Applesoft $F399 → the monitor's INIT $FB2F)

1. `textMode` becomes true.
2. WNDLFT becomes 0, WNDWDTH 40, WNDTOP 0 and WNDBTM 24.
3. Set the row to 23 (CV 23, BAS $07D0). CH is kept.

Nothing else changes: nothing is drawn or cleared, and INVFLG and FLASH are kept. Only module G
uses it, while it saves; CALL 3519 switches back. The output still draws on the hi-res page
while `textMode` is true (under `cout`).

## Clears

### `clearRows(top)` (DRAW.F $1E61)

1. `clears` becomes `clears` + 1.
2. For row = `top`, `top` + 1, …:
   1. for each line 0–7 of the row, in order: let the column y be WNDWDTH − 1, as a plain number
      (−1 when WNDWDTH is 0). Then repeat: the hi-res byte at the row's address plus 1024 × the
      line plus (y modulo 256) is set to 0; y becomes y − 1; go on while y is 0 or more **and**
      y is WNDLFT or more (plain numbers). So the first byte is always cleared (column 255 when
      WNDWDTH is 0, and then only that one), the columns go right to left, and the run stops
      after column WNDLFT, or after column 0;
   2. if row + 1 is WNDBTM or more, stop; otherwise go on with the next row.

At least the row `top` is cleared, even when it is not above WNDBTM. A cleared byte is 0
(black), whatever the video. The columns count from the screen's left edge, as the hook's do.
The text page, the cursor and zero page are untouched.

### `clearWindow()` (CALL 3528, DRAW.F $1E8E) and `clearBottom()` (CALL 3549, $1E89)

`clearRows(WNDTOP)` and `clearRows(20)`. A module clears the screen with `call(3528)` and
`call(3549)` (`docs/rules/reading.md`, "Screens"): the same thing.

### `clears`

A count of the clears, for a UI that needs to know whether a fresh screen has been drawn:
`clearRows` adds 1 each time, nothing else changes it, and nothing in the engine reads it. It is
not compared.

## Boxes (`box`, `boxAt`; CALL 3552, BORDER.O at $FC00)

### `box()`

The box's corners are read from main memory: left column 902 ($0386), right column 903 ($0387),
top row 904 ($0388), bottom row 905 ($0389). Each piece is a character drawn with `drawChar`,
in the current video, at a row and a column; the column is taken modulo 256, and **in an odd
column the character is one more** than the one named ($FC8F). This holds for **every piece in
every step below, corners included**: each character named below is the one for an even column,
and in an odd column the one after it is drawn (a corner named 224 at column 3 is drawn as 225;
a vertical piece named 228 at column 39 is 229). The characters are 224 (a corner), 226 (a
horizontal piece) and 228 (a vertical piece), so 224–229 with the odd ones; their glyphs are the
font's 96–101. In order:

1. The first corners: 224 at (bottom, right); 228 at (top, right); 226 at (bottom, left); 224 at
   (top, left). (Rows first, then columns, in this list.)
2. The left side, then the right side ($FC98): for the side's column, a vertical piece at each
   row from top + 1 while the row is below bottom, rows counted modulo 256 and always at least
   the row top + 1 (so a box of height 0 or 1 still draws one piece below its top). After each
   side, the state block's byte $FCA7 is set to that side's column (BORDER.O keeps the column in
   its own code there): left, then right.
3. Main memory 901 ($0385) becomes the row the right side's loop ended on: the first row after top + 1
   that is not below bottom, which is the bottom row for every box more than one row high.
4. The top, then the bottom ($FCB9): for the edge's row, a horizontal piece at each column from
   left + 1 while the column is below right, columns counted modulo 256 and always at least the
   column left + 1.
5. The corners again, all four named 224 (so 225 in an odd column): (top, left), (top, right), (bottom, left), (bottom,
   right).

The box is drawn on the hi-res screen only: the text page, the cursor (CH, CV, BAS) and INVFLG
are untouched. What it leaves: hi-res bytes, $0385, and the state block's $FCA7 = the right
column. 902–905 keep the corners.

### `boxAt(left, top, right, bottom)`

Sets main memory 902 to left, 904 to top, 903 to right and 905 to bottom (each its whole part
modulo 256, Terms), in that order, then `box()`. The phase docs give every box as `boxAt`
(`docs/rules/title.md`, "A box"; `docs/rules/reading.md`, "Screens").

Without a screen there is no box: a module that keeps $FCA7 up to date then does it itself with
`drawBox` (`src/engine/rules/context.ts`), as its phase doc says.

## DRAW.F's strings (`printString`, CALL 3537, DRAW.F $1920)

Prints one string of a list. The list is a run of strings, each ended by the byte 255, starting
at address P = main memory 44 + 256 × main memory 45 ($2C, $2D). The modules' lists are in the
state block (as `api.ts` says), but the screen reads wherever P points: each byte is read with
`peek` (main memory below $C000, the state block from $D000, 0 between), and P is read afresh
from 44 and 45 at every read. The string wanted is number main memory 0, counting from 0. In
order:

1. Main memory 4 becomes 0. Then n is read from main memory 0 (once).
2. Skip n strings: n times, read the byte at P, then at once write P + 1 (modulo 65,536) back to
   44 and 45 (low byte, high byte), and go on so until the byte read was 255 (P then points just
   past it); then, after the k-th string skipped, main memory 1 becomes k. With n = 0 nothing is
   skipped.
3. Main memory 1 becomes n.
4. Print, for each byte: read the byte at P; if it is 255, stop; else `cout` of that byte (as it
   is: no `outdo`, so no bit 7 added and no FLASH), then read the byte at P once more (its value
   unused) and write P + 1 back to 44 and 45.

So the string's bytes go to `cout` raw: bytes 160 and up are drawn and stored (AND INVFLG),
141 is a carriage return, and a byte below 128 is stored on the text page only (above). P ends
pointing at the 255 that ended the string printed. Main memory 0 is not changed. A list without
enough 255s never ends: the screen loops for ever ("Where
the screen throws"); the lists the modules give always have them.

## The cursor of typed lines

These four serve the typed lines (INPUT on GETLN, `inputString`) and the disk
catalog; their rules are in those docs. They work at the cursor (CV, CH, BAS) and move nothing.

- `showCursor()` (DRAW.F's input hook $1FBF, before the key wait): `drawChar(CV, CH, 104)`, the
  cursor block (the font's glyph 72, at $FF40), in the current video.
- `hideCursor()` ($1FD4, after the key): `drawChar(CV, CH, c)` with c the text page's byte at
  BAS + CH: the character under the cursor drawn back. An inverse character on the text page
  (0–63) is drawn as that code: a code below 32 (or 128–159) makes the screen throw (see `drawChar`).
  Nothing has been drawn when it throws.
- `underCursor()`: gives the text page's byte at BAS + CH (GETLN's → key copies it); changes
  nothing.
- `clearToEnd()` (the monitor's CLREOL $FC9C): the text page's bytes at BAS + x, for x from CH
  up to WNDWDTH − 1, left to right, are set to 160 (none when CH is WNDWDTH or more). The hi-res screen and CH
  are untouched.

## CALL n (`call`)

`call(n)` does DRAW.F's display entries. These fourteen numbers are the only ones it handles.
DRAW.F's column gives the entry and the routine it reaches: the map display's entries and 3552
reach theirs through a short stub (from $0DE6 on) that switches the state block's memory in,
calls the routine and switches it out again, which the screen has nothing to do for.

| n | DRAW.F | What the screen does |
|---|---|---|
| 3456 | $0D80 → $0F73 | `map.redraw()`: the whole map window redrawn |
| 3459 | $0D83 → $0ED4 | `map.scrollDown()`: the window moves down 2 squares (1 at the bottom of the map) |
| 3462 | $0D86 → $0F94 | `map.scrollUp()`: the window moves up 2 squares (1 at the top) |
| 3465 | $0D89 → $1021 | `map.scrollRight()`: the window moves right 2 squares (1 at the map's edge) |
| 3468 | $0D8C → $10B4 | `map.scrollLeft()`: the window moves left 2 squares (1 at the map's edge) |
| 3492 | $0DA4 → $1CA8 | `map.cursor()`: square ($08, $09) drawn inverted (the cursor) |
| 3519 | $0DBF → $1F8B | `textMode` becomes false (the hi-res screen, page 1, full screen, shown again). Nothing else changes: no memory, no window |
| 3528 | $0DC8 → $1E8E | `clearWindow()` |
| 3531 | $0DCB → $1CB6 | `map.square()`: square ($08, $09) drawn normally |
| 3534 | $0DCE → $18E4 | `map.centre()`: the window centred on ($08, $09) (on an even square), redrawn |
| 3537 | $0DD1 → $1920 | `printString()` |
| 3546 | $0DDA → $19BC | copies a third of the state block to the hi-res screen (below) |
| 3549 | $0DDD → $1E89 | `clearBottom()` |
| 3552 | $0DE0 → BORDER.O $FC00 | `box()`, from 902–905 as they are |

The map display's own rules (what each of its methods draws and writes) are in
`docs/rules/map-display.md`; the screen only calls the method, with no arguments, and does
nothing before or after it.

- **CALL 3546** (DRAW.F $19BC): let k be main memory 251 ($FB). For k = 0, 1 or 2, the 4,096
  bytes of the state block from $D000, $E000 or $F000 are copied, in order, to main memory
  $2000–$2FFF (the first half of hi-res page 1), into `ram` directly. Any other k makes the
  screen throw an error, changing nothing. Only G uses it.
- **Any other number** makes the screen throw an error, changing nothing. That includes DRAW.F's
  map routines (3471, 3474, 3477, 3480, 3483, 3486, 3489, 3498, 3516: the modules reach them
  through `DrawFApi` and the map display's `changedSquare`, `movedUnit` and `moveCursor`), the
  hook entries 3522 and 3525 (the start's work), 3495, 3501–3513, 3540, 3543, and the news
  pictures' 17000–17012 (`AnimationApi`). The screen throws for every one of them.

The map display's other methods (`drawSquare`, `follow`, `moveCursor`, `movedUnit`,
`changedSquare`, `side`) have no CALL number here: the modules call them on `screen.map`
directly, as their phase docs say.

## Pauses (`delay`, `work`, `onDelay`) and marks

The screen does not wait: it reports each pause to `onDelay`, a function the driver or the UI
sets (a UI shows the screen for that long). When `onDelay` is not set, a pause does nothing. Cycles
are 6502 cycles at 1.02 MHz.

### `delay(n, kind, cyclesPerPass)`

A pause of n passes of a counting loop.

1. `kind` is `'compiled'` when it is not given (or undefined).
2. The cycles a pass are `cyclesPerPass` when given (and not undefined); otherwise the kind's
   figure, `CYCLES_PER_PASS` in `src/engine/apple2-screen.ts` (code may import it):

| Kind | Cycles a pass | Which loops |
|---|---|---|
| `'compiled'` | 677 | a compiled FOR/NEXT (every module but U, W and G); measured on the original at 504–858 a pass (its float arithmetic varies) |
| `'applesoft'` | 1900 | an Applesoft FOR/NEXT (U, W, G); measured at 1,560–2,145 a pass, depending on the program, so a module's doc may give its own figure |
| `'machine'` | 806/160 (5.0375) | AP's wait, a DEY/BNE loop: 806 cycles every 160 passes |

3. The cycles are n times the cycles a pass, worked out in double precision and rounded to the
   nearest whole number, a half going up, toward +∞ (so 201.5 gives 202 and −0.5 gives −0). The
   machine figure is the double nearest 806/160 (806 divided by 160 as a double, which is what
   `CYCLES_PER_PASS` holds). n is used as given, never checked: the modules pass whole numbers
   0 or more, and anything else (negative, not a number) gives what this rounding gives.
4. `onDelay` is called with the cycles only: exactly one argument, no label.

Examples: `delay(2000)` reports 1,354,000; `delay(0)` reports 0 (a call all the same); `delay(500,
'applesoft')` 950,000; `delay(1000, 'compiled', 1560)` 1,560,000; `delay(160, 'machine')` 806;
`delay(3360, 'machine')` 16,926; `delay(40, 'machine')` 202 (201.5 rounded up); `delay(100,
'machine')` 504 (503.74999… in doubles).

The pass count is what the module passes (`docs/rules/reading.md`, "Pauses": FOR 1 TO n passes
n, even 0). The screen does not correct it.

### `work(cycles, label)`

Time the original takes without a counting loop (thinking, drawing). `onDelay` is called with
exactly two arguments, always: `cycles` as given (not rounded) and `label` as given (undefined
when not given, still passed as the second argument). The labels (`PauseLabel`, whose type has
both, though `api.ts`'s comment names only the first) name the pauses a UI may treat differently: `'highlordObjectives'` (B's HIGHLORD
SETTING OBJECTIVES) and `'alliance'` (E's new ally's units). The screen does nothing else with
them.

### `mark(pc)`

For tests: a point where the original's screen can be compared, `pc` the original's program
address there. `onMark` is called with `pc` when it is set; otherwise nothing. Nothing else
changes.

## The other fields

- `textMode`: whether the text page is showing instead of the hi-res screen. False when the
  screen is made; `text()` sets it, CALL 3519 clears it; nothing else changes it.
- `animationSteps`: the number of calls of the news pictures' `step` (CALL 17000), for tests,
  whether or not the call draws a frame. The screen never changes it (it starts at 0); each
  `AnimationApi.step` adds 1 (`docs/rules/pictures.md`).
- `clears`: above, under "Clears".

## What the screen writes, in all

- **Zero page:** the window $20–$23 (only `text`), the cursor $24, $25 and BAS $28, $29 (the
  output, `htab`, `vtab`, `comma`, `home`, `text`), INVFLG $32 and FLASH $F3 (`inverse`,
  `normal`), and bytes 0, 1, 4, 44 and 45 (`printString`: 0 is read only). Nothing else in zero
  page: DRAW.F's scratch bytes are not written (see the differences at the end).
- **Page 3:** 901–905 (`box`, `boxAt`).
- **The text page** $0400–$07FF (the output, `home`, `clearToEnd`) and **the hi-res page**
  $2000–$3FFF (the output, `drawChar`, the clears, boxes, CALL 3546).
- **The state block:** only $FCA7 (`box`). The font ($FD00–$FFFF) and the strings are read only.
- Whatever `poke` is given, and whatever the map display writes through `map`.
- **Not $0370**, nor any other page 3 byte but 901–905: $0370 is the map display's
  (`docs/rules/map-display.md`; `docs/rules/reading.md` says how it is compared with the screen);
  the screen itself never reads or writes it.

## Worked examples

1. **Wrapping at the bottom of the whole screen.** Window 0, 40, 0, 24; normal video; CH 39, CV
   23. `print('X')`: X is drawn at row 23, column 39; CH becomes 40, which is the width, so CV
   becomes 24, which is the bottom, and the hi-res window scrolls: rows 1–23 move up a row (the
   X with them, to row 22) and row 23 is drawn with spaces. CH and CV go back to 39 and 23. On
   the text page X ($D8) is stored at row 23, column 39; CH becomes 40, so a carriage return:
   CH 0, and the line feed scrolls the text page (X to row 22) and fills row 23 with 160. The
   cursor ends at CH 0, CV 23, BAS $07D0: both pages show X at row 22, column 39.
2. **A window one column in.** Window 1, 39, 13, 23 (as W's lower window); `home()` sets CH 0,
   CV 13, BAS $06A9 (the text address of row 13, $06A8, plus 1). `print('AB')`: on the hi-res
   screen A is drawn at row 13, column 0 and B at column 1; on the text page A goes to $06A9
   (column 1) and B to $06AA (column 2). A `clearWindow()` here clears hi-res columns 38 down to
   1 of rows 13–22, which leaves column 0 (and the A) alone; a module that wants its text inside
   the cleared area starts it with HTAB 2.
3. **Inverse.** After `inverse()`, `print('A')` at CH 5, CV 2 draws A's glyph with every byte
   XOR 255 at row 2, column 5, and stores 65 + 128 = 193 AND 63 = 1 on the text page (CH
   becomes 6). With the cursor put back on it (`htab(6)`), `hideCursor()` would draw character
   1, and the screen throws (see `drawChar`).
4. **A comma.** At CH 3, `comma()` moves CH to 16 and prints nothing; at CH 20, to 32; at CH 30,
   it is a carriage return.

## Where the remake differs from the original

- DRAW.F's text routines keep working values in main memory that the remake does not write: the
  character routine $1E93 writes zero page $00–$03 and $E8, the row's address at $04/$05, and the
  column into its own code at $1ECB; the output hook $1EEA writes $00 (the character), $E9, $FE
  and $45–$47; the scroll $1F30 writes $06, $07, $EC and $FB; the clears $1E61 write $FB, $04 and
  $05; CALL 3546 writes $04–$07 and $EC. So after any text, $00 holds the last character printed
  in the original, not CALL 3537's string number. (CALL 3537 sets $04 to 0, as the original does
  before it prints.)
- For a character whose code modulo 128 is below 32, $1E93's glyph address wraps to zero page in
  the original: it draws the 8 bytes at 8 × (code modulo 32). The remake stops with the state
  block's range error (`drawChar`).
- The original's hi-res scroll copies one row even in a window one row high (row WNDTOP + 1 into
  WNDTOP, then blanks row WNDTOP + 1, below the window), and its column loops always do at least
  column WNDLFT. The remake copies nothing in a one-row window and blanks row WNDTOP, and does
  no columns when WNDLFT is at or past WNDWDTH.
- PRINT of a number that is not whole, or of 1,000,000,000 or more either way, is Applesoft's
  FOUT in the original: 0.5 prints `.5`, −0.25 `-.25`, 1/3 `.333333333`, 2/3 `.666666667`, 0.01
  `.01`, 0.015 `.015`, 123.456 `123.456`, 0.001 `1E-03`, −0.000015 `-1.5E-05`, 1E9 `1E+09`,
  1234567890 `1.23456789E+09`, 1E30 `1E+30`. The remake stops with an error
  (`FOUT of x not modelled`).

None of the last three is known to happen in play: no module is known to print such a number or
to use such a window, and the second needs the cursor of a typed line over an inverse character.
