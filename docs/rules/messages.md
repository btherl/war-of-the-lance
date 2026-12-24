# The news (module P)

Module P is the news at the start of each turn: compiled BASIC on the game disk (file `P`,
loaded at 19100, $4A9C), run after Q. It shows the date, the nations that fell, Silvanesti's
desertion and the turn's two news events, each with a wait for space while the news picture
animates; then, if the game goes on, maybe a report of a Highlord advance and maybe a modifier
for the turn (UN+28, read by later phases: `docs/rules/turn.md`, `combat.md`, `diplomacy.md`).

This doc states what module P does (`turnMessages`), key for key: the state block, the screen
and main memory, the pauses, the RND draws and the waits. It follows the original's code, except
where "Where the remake differs from the original", at the end, says otherwise. It follows
`docs/rules/reading.md` and does not repeat it. The screen is `docs/rules/screen.md`, the
picture `docs/rules/pictures.md`. Citations are P's addresses (`L` and the address).

## Start and end

- **Module number:** 16 (`Module.Messages`). A `ModuleStart`.
- **`entry.afterNews`:** when true (P started straight after S's `playOn`: the game played on
  from S's GAME OVER, `docs/rules/turn.md`, "Playing on"), P draws its frame, title, picture and
  date as always, then skips the fallen nations, the desertion and the two news events (steps
  4–6 below) and goes straight on to step 7. `entry.fromMap` is ignored.
- **Returns:**
  - 19 (`Module.Status`, S) when the byte TU+3 is below 3 (the game is over; step 8);
  - 23 (`Module.Quests`, W) otherwise.
  No other value.
- **$09:** never written (the original POKEs 9 with 19 or 23 at its end: "Where the remake
  differs from the original").
- **The loaders' bytes:** P writes none of UN, UN+1 or main memory 880. (The picture P shows is
  the one the loader before P put at 18000: file P followed by the byte UN, which Q set for the
  turn's news, `docs/rules/loader.md`. P does not choose it.)
- **The disk prompt** (INSERT FRONTSIDE OF GAME DISK, L6211 on) is left out, with its wait and
  the home and clear after it: the remake has no disks to swap.

## The context

- **`files`** (required): P reads its own DATA from `ctx.files('P')` with `compiledData(file,
  19100)` (below), **once, at its first resumption, before anything else** (before any screen
  action, write or draw), with or without a screen, and whatever it goes on to show. Without
  `ctx.files` the module throws there, having done nothing (any error will do).
- **`say`** (optional): called for the fallen nations and the desertion, when present; when
  absent, nothing is done in its place.
- Nothing else: no `fixes` (P has no fix ids and asks `fixed` nowhere), no stray reads, no
  `rndKey`, no `saveDisk`, no `playOn`.
- **The pictures:** with a screen, P makes one pictures object when it starts, with
  `createPictures(ctx.screen)` (`src/rules/screen/pictures.ts`); headless it makes none.

## P's DATA

`compiledData(ctx.files('P'), 19100)` gives 69 items. P uses the first 68 (the 69th is an
empty text after the last comma, never read):

| Index | Read as | What it is |
|---|---|---|
| 0–62 | numbers (63 items) | **the event table**: item e is the number of news event e's first line in the event strings (below), for e = 0–61; item 62 (344) ends event 61. The values rise from 0 (item 0) to 344 (item 62); item 30 is 175 |
| 63–67 | texts (5 items) | **the seasons**, for the date: `MAR/APR`, `MAY/JUN`, `JUL/AUG`, `SEP/OCT`, `WINTER` |

Call item e of 0–62 `first(e)` below and item 63 + s `season(s)`. Event e's lines are the
lines numbered `first(e)` to `first(e + 1)` − 1 of the event strings.

- Items 0–62 are plain decimal numerals (digits only: no spaces, signs or points), so each is
  the number `Number` gives for its text.
- Items 63–67 on the disk are exactly the five texts in the table (no spaces around them); the
  module prints the item's text as `compiledData` gives it.
- So for events 0–29 the lines printed are 0–174, and for events 30–61 the string numbers
  printed from the later list (line − 175) are 0–168: every number poked into byte 0 is a whole
  number 0–174.

## The string lists P prints from

Each is DRAW.F's string list (CALL 3537, `printString`: `docs/rules/screen.md`): the screen
pokes main memory 0 with the string's number, 44 and 45 with the list's address (low, high),
then calls 3537. "Print list L string i" below means, with a screen, these four calls in this
order: `poke(0, i)`, `poke(44, lo)`, `poke(45, hi)`, `call(3537)` (P L55FB, L562B, L5657, L5683).

| Name here | lo, hi | Address | What it holds |
|---|---|---|---|
| the nations | 133, 228 | $E485 (NA, NAT.DAT, in the state block) | nation n's name is string n |
| the words | 83, 222 | $DE53 (WL2.DAT, in the state block) | string 0 `HIGHLORD`, string 1 `WHITESTONE` |
| the first events | 0, 100 | $6400 (25600: Q1.DAT, main memory) | the event strings, from line 0 |
| the later events | 75, 125 | $7D4B (32075, inside Q1.DAT) | the event strings from line 175 on |

Q1.DAT (7,000 bytes, 189 strings) and Q2.DAT (5,728 bytes, 155 strings) are loaded by the loader
before P, back to back at 25600 and 32600 (`docs/rules/loader.md`), so together they are one list
of 344 lines. 32075 is where Q1.DAT's line 175 starts, so the later events' list is the same
list counted from line 175: event e > 29 prints string `first(e) − 175` of it, which is line
`first(e)` of the whole. Lines 189 on are Q2.DAT's. The module needs nothing of this: it pokes
the numbers given and the screen reads main memory.

## The draws and the arithmetic

P names no stream: in comparison mode all its draws come from the module's stream the driver
makes current (`'module'`, 16, the byte TU and the byte TU+1 as P starts). P never polls: its
waits draw nothing (`reading.md`, "RND while waiting"), and the driver draws no think time for
P. Every draw is `ctx.rnd()`, made with or without a screen.

**R** below always means "100 times RND, stored": RND drawn, then 100 times it in the FAC, then
stored (rounded) as a 5-byte number: with `fac.ts`, the FAC is loaded with the value
`ctx.rnd()` returned, multiplied by 100 (the left operand), and stored. Every
comparison of an R is of that stored value. P's draws are all R's, in this order (all in step 7;
none in steps 1–6):

1. **The advance's chance:** R. The report is looked for only when R is **not** greater than
   60 − turn × 3 (turn the byte TU as P started; whole numbers, exact).
2. **The advance's search** (only if 1 said so): for each nation n from 0 to 24 in order, one R
   per pass, drawn whatever the count (both sides of AND are evaluated), until the first hit:
   d = R − count × 3, as the original writes it (L5D05: R first, stored; then count × 3 into the
   FAC, count the left operand and 3 the FAC's; then R minus the FAC), and d **stored** before
   the comparison. count × 3 is a product of small whole numbers, exact in either operand order.
   The hit is count > 4 and d < 50. No draws after the hit.
3. **The advance's text** (only on a hit): R, choosing one of four texts.
4. **The modifier's chance:** R, always drawn (when step 7 runs). No modifier when R > 80.
5. **The modifier's kind** (only when 4's R is not above 80): R, called k below.
6. **The modifier's side** (likewise): R; the side is 1 if R > 50, else 0.

So step 7 draws 2 R's at least (1 and 4: no report, no modifier) and at most 1 + 25 + 1 + 3 = 30.
With `afterNews` the draws are the same (step 7 runs as always). When TU+3 is below 3, step 7
does not run, and P draws nothing at all.

## What P does, in order

"Row r, column c" is `vtab(r)` then `htab(c)`, in that order, everywhere in P: rows and columns
counting from 1, so row r is CV r − 1. The window's bounds given after the pokes below are the
bytes' own values (CV and text-page columns, counting from 0). "Print t" is `print(t)`; "and end
the line" adds `cr()`. Headless, every screen action and pause below is skipped; what remains is
listed under "Headless".

P sets no video before its frame and title: they are drawn in the video (INVFLG) P finds as it
starts. Its only `inverse` and `normal` calls are those of the space wait.

The turn is the byte TU, read as P starts (the same value throughout; P never writes TU).

### 1. The screen cleared, the window inside the frame (L5414)

1. `home()`, `call(3528)`.
2. `poke(32, 1)`, `poke(33, 39)`, `poke(34, 1)`, `poke(35, 23)` (WNDLFT 1, WNDWDTH 39, WNDTOP 1,
   WNDBTM 23: on the text page, columns 1–39 and CV 1–22; how the hi-res clears and wraps use
   these bytes is `screen.md`'s), `home()`, `call(3528)`.

### 2. The frame, the title, the picture and the date (L599C, L552A)

1. `boxAt(0, 0, 39, 23)`, `boxAt(0, 0, 39, 12)`, `boxAt(25, 0, 39, 12)` (the frame, the top
   panel, the picture's panel; $FCA7 is left at 39).
2. Row 3, column 5; print `WAR OF THE LANCE` and end the line.
3. The picture: the pictures' `init(17009)`, then `step()` (which draws the picture and makes its
   own pause, `delay(3360, 'machine')` for every picture of the game: `pictures.md`).
4. The date: row 5, column 7; print `season((turn − 1) modulo 5)`; print ` ` (one space); `num`
   with 348 + INT((turn − 1) ÷ 5); `cr()`. (Turn 1 is `MAR/APR 348`, turn 5 `WINTER 348`,
   turn 6 `MAR/APR 349`.) The texts and the number are not ended otherwise: one `cr` only.

With `afterNews`, steps 1 and 2 are the same.

### The space wait (L5876, L5883, L573F)

Each message below ends with this, called "the space wait with screen s":

1. `inverse()`; row 11, column 3; print `PRESS <SPACE> TO EXIT` (the line not ended).
2. The wait: yield `{ kind: 'space', screen: s, animate }` (fields in that order). `animate` is a
   function that calls the pictures' `step()`, then `delay(500)` (one argument: the compiled
   kind, L5785's FOR 1 TO 500). Headless the wait is `{ kind: 'space', screen: s }`, with no
   `animate` field.
3. On every key, whatever it is, P calls `animate` once itself (with a screen; nothing
   headless). Then, if the key was space (32), it goes on to step 4; on any other key it yields
   the same wait again (a new object with the same fields, back to step 2; nothing else drawn).
   So each key makes exactly one step of the picture and one `delay(500)`; a UI may call
   `animate` more while it waits, which the module never sees.
4. `normal()`; row 11, column 3; `spc(21)` (the line not ended).
5. `poke(32, 1)`, `poke(33, 39)`, `poke(34, 13)`, `poke(35, 23)`, `home()`, `call(3528)` (the
   bottom panel cleared, and the window left there: WNDTOP 13, so CV 13–22, L55C4).
6. `normal()`.

No poll and no draw at any of P's waits.

### 3. Steps 4–6 are skipped with `afterNews`

### 4. The fallen nations (L5A43–L5AD7)

For i from 0 to 19, read n = the byte TU+6+i. If n is 255, stop (no more of the list is read).
Otherwise, with k the number printed so far (0 for the first):

1. Row 15 + k, column 3.
2. Print list "the nations" string n (the four calls above).
3. Print ` HAS FALLEN!!` and end the line.
4. `say` with `nation ` + n (in decimal) + ` HAS FALLEN!!` (for nation 3: `nation 3 HAS
   FALLEN!!`), when `say` is given; with or without a screen. This is the text as it is: the
   nation's **number**, not its name, and the word `nation` in lower case.

The list at TU+6 is Q's (ended by 255; `turn-start.md`, "The conquest check of nation n"). More
than 10 nations before its 255 (or none in its 20 bytes) is not ruled out by any bound the rules
give (the list has room for 20), though no game has come near it. What P does then:

- **With a screen:** the eleventh nation (k = 10) is placed at row 25, and `vtab(25)` throws
  (`screen.md`, `vtab`). So P has printed ten nations and made ten `say` calls, and throws before
  anything of the eleventh (no print, no `say`, no wait), from the screen's own `vtab`.
- **Headless:** there is no `vtab`, so every nation up to the 255, or all 20, is said, and the
  `'fallen'` wait follows as usual.

If k ≥ 1 after the loop: the space wait with screen `'fallen'`. If no nation fell, no wait.

### 5. The desertion (L5ADA)

If the byte UN+1 is not 0 (Q's flag: `turn-start.md`, "Silvanesti's desertion"; it is read as P starts
and nothing changes it before here):

1. `say` with `THE SILVANESTI CAPITAL HAS BEEN TAKEN. SOME OF THE SILVANESTI FORCES HAVE
   DESERTED!` (one text, single spaces), when given.
2. Row 15, column 3; print `THE SILVANESTI CAPITAL HAS BEEN` and end the line.
3. Row 16, column 3; print `TAKEN. SOME OF THE SILVANESTI FORCES` and end the line.
4. Row 17, column 3; print `HAVE DESERTED!` and end the line.
5. The space wait with screen `'desertion'`.

### 6. The two news events (L5B39, L57C1)

The Highlord's event is the byte UN+10, Whitestone's the byte UN+11 (both chosen by Q, 255 for
none; `turn-start.md`, "The news" and "Storing the events"). The Highlord's event is shown first, then Whitestone's
(nothing writes either byte in between, so when they are read does not matter). For each event
e:

- If e is 255: nothing (no text, no wait).
- Otherwise, for each line of the event, line i (counting from 0) being line number
  j = `first(e)` + i, for j from `first(e)` to `first(e + 1)` − 1 (at least one pass: a FOR
  loop; every event has at least one line):
  1. Row 14 + i, column 3 (so the first line is `vtab(14)`).
  2. For e below 30: print list "the first events" string j. For e of 30 or more: print list
     "the later events" string j − 175.
  3. `cr()`.

  Then the space wait with screen `` `event ${e}` `` (for example `'event 12'`).

Q chooses only events 0–61, so an e of 62–254 is no case to handle. The rows run from 14 to at
most 21 (the longest events have 8 lines).

### 7. TU+1, the end test, the advance and the modifier (L5B8F–L5EB7)

1. Write 0 to the byte TU+1 (the side whose turn it is: the Highlord's).
2. If the byte TU+3 is below 3 (the game is over: S set it), go to step 8 and return 19. Nothing
   below is done: no draws, and UN+28 and TU+252… are left as they were.
3. **Where the Highlord armies are** (L5BB4): write 0 to the 30 bytes TU+252 to TU+281. Then for
   each slot s from 0 to the byte TU+332 (read once, at the start; the Highlord's last used slot;
   at least one pass), in order:
   1. x = the byte UD + s × 4, y = the byte UD + 1 + s × 4 (UD = $E7B8, the unit positions:
      the column and the row).
   2. If x is 255, the slot is skipped.
   3. c = the country at (x, y) (below, "The country of a square").
   4. If c is not below 25, skipped.
   5. Read b = the byte at address TU+607 + c (nation c's status byte). If INT(b ÷ 50) is not 1
      (the nation's status, `state-layout.md`, "Nations"), skipped. The division and INT are of
      small whole numbers, exact.
   6. Otherwise the byte at TU+252 + c goes up by 1 (it is read, then written, each time).
      A count can't pass 255 in play: the Highlord's slots are 0–179 (Whitestone's start at
      180, L56B3), so TU+332 is at most 179 and no count passes 180. Were TU+332 255 and every
      slot in one country, the 256th write would throw (the state block's `poke` refuses 256).
4. **The report** (L5C71–L5EB3): draw 1 (above). If its R is greater than 60 − turn × 3, no
   report: go to 5. Otherwise the search, draw 2, for n = 0 to 24 with count = the byte TU+252 +
   n; at the first hit, the nation is that n. With no hit, no report: go to 5. On a hit:
   1. Row 15, column 3.
   2. Draw 3, R. Then one of four texts, with "the name" meaning: print list "the nations"
      string (the nation):
      - **R ≥ 75:** print `THE HIGHLORD DRAGONARMIES HAVE` and end the line; row 16, column 3;
        print `ADVANCED INTO `; the name; print `.` (the line not ended).
      - **50 ≤ R < 75:** print `THE DRAGONARMIES HAVE MOVED INTO` and end the line; row 16,
        column 3; the name; print `.`; print ` THEY ARE CONTINUING` and end the line; row 17,
        column 3; print `THEIR ASSAULT ON THE BRAVE` and end the line; row 18, column 3; print
        `WHITESTONE FORCES.` and end the line.
      - **25 ≤ R < 50:** print `THE HIGHLORD ARMIES ARE ON THE` and end the line; row 16,
        column 3; print `OFFENSIVE. THEY ARE NOW IN THE` and end the line; row 17, column 3;
        print `NATION OF `; the name; print `.` and end the line.
      - **R < 25:** print `THE WHITESTONE FORCES IN `; the name (the line not ended); row 16,
        column 3; print `ARE TRYING TO HURRIEDLY BUILD THEIR` and end the line; row 17,
        column 3; print `DEFENSIVE POSITIONS.` and end the line.

      (The tests are R < 75, then R < 50, then R < 25, on the stored R.)
   3. The space wait with screen `'advance'`.
5. **The turn's modifier** (L5EB7):
   1. Write 0 to the byte UN+28.
   2. Draw 4, R. If R > 80: no modifier, go to 6.
   3. Draw 5, k (an R). The kind is 1 + (k > 15) + (k > 25) + (k > 45) + (k > 65) + (k > 85),
      each comparison 1 or 0: so 1–6.
   4. Draw 6; the side is 1 if its R > 50, else 0.
   5. If (turn < 3 and kind ≠ 4) or (turn < 5 and kind ≠ 4 and side = 1): no modifier (UN+28
      stays 0), go to 6. (In turns 1–2 only the weather can come; in turns 3–4 the Highlord's
      modifiers and the weather.)
   6. Row 15, column 3.
   7. Write side + (kind × 2 − 1) to the byte UN+28 (so 1–12: odd for the Highlord, even for
      Whitestone; 7 and 8 the weather).
   8. The text. For every kind but 4, first print list "the words" string (the side), the line
      not ended (`HIGHLORD` or `WHITESTONE`). Then, for each line below, the first printed where
      the cursor is and each later one at row 15 + its position (16, 17), column 3; each line
      printed and ended:

      | Kind | UN+28 | Lines |
      |---|---|---|
      | 1 | 1, 2 | ` DIPLOMATS ARE EXTREMELY` / `EFFECTIVE. THEY RECEIVE A BONUS IN` / `ALL OF THEIR DIPLOMATIC EFFORTS!` |
      | 2 | 3, 4 | ` ARMIES ARE BEING BETTER` / `TRAINED. THE QUALITY OF THEIR UNITS` / `MAY BE INCREASED!` |
      | 3 | 5, 6 | ` ARMIES GET A CHANCE TO` / `REST MORE. THEY RECOVER SOME OF` / `THEIR FATIGUE!` |
      | 4, side 0 | 7 | `THE WEATHER IS EXTREMELY MILD AND` / `DRY ALLOWING GREATER MOVEMENT!` |
      | 4, side 1 | 8 | `THE WEATHER IS VERY POOR. RAINS HAVE` / `TURNED THE GROUND TO MUD. HIGH WINDS` / `HAVE HINDERED AIR AND SEA MOVEMENT!` |
      | 5 | 9, 10 | ` LEADERS HAVE INSPIRED` / `THEIR ARMIES GIVING THEM A BONUS` / `IN COMBAT!` |
      | 6 | 11, 12 | ` FORCES HAVE THEIR COMBAT` / `EFFECTIVENESS REDUCED. THEIR LEADERS` / `ARE NOT MOTIVATING THEIR TROOPS!` |

      (Each first line of kinds 1–3, 5 and 6 starts with one space, after the side's word.)
   9. The space wait with screen `'modifier'`.
6. Go to step 8 and return 23.

### 8. The end (L61D7)

`poke(32, 0)`, `poke(33, 40)`, `poke(34, 0)`, `poke(35, 24)` (the whole screen as the window),
`home()`, `call(3528)`. Then return: 19 from step 7.2, 23 from step 7.6. This is done on both
returns, and with `afterNews` too.

## The country of a square (L58B6)

The country map is run-length coded by column in the state block: COUNTRY_INDEX = $E42F holds
one byte for each column, COUNTRY_DATA = $E23B the runs (`src/engine/state/block.ts`). For the
square (x, y):

1. p = COUNTRY_DATA + (the byte COUNTRY_INDEX + x) + (255 if x > 39, else 0).
2. covered = 0.
3. Again and again:
   1. b = the byte at p; p goes up by 1.
   2. run = INT(b ÷ 32); code = b − run × 32 (0–31).
   3. covered = 1 + (covered + run) + (15 if code = 30, else 0).
   4. If code is 31: the country is 27 (none); stop.
   5. If y ≥ covered: go round again.
   6. Otherwise the country is 27 if code is 30, else code; stop.

- **255, not 256**, is right: the original's L58E8 adds 255 × (x > 39), and so does the remake.
- Every read is of the state block (whole numbers only: no FAC needed).
- x and y are whatever the slot holds (x 0–254, since 255 is skipped; y 0–255), junk positions
  included. The loop always ends: covered grows by at least 1 each pass, so at most y + 1 passes
  (256) are made before y < covered, if no code 31 comes first. So p stays below COUNTRY_DATA +
  255 + 255 + 256 ($E53A) and the index read below COUNTRY_INDEX + 255: all inside the state
  block.

## Headless

Without a screen, P does all of the above but the screen actions and the pauses:

- no home, no clear, no pokes of 32–35 or 0, 44, 45, no prints, no `init`/`step`, no
  `delay`;
- in place of the three boxes, it writes 39 to the state block's $FCA7 three times (`drawBox`
  with 39; the same end value as the boxes leave);
- the waits are the same, in the same order, with no `animate` field, and no step on a key;
- the draws, the writes to TU+1, TU+252…281 and UN+28, the `say` calls and the return are the
  same.

## What P leaves

- **The state block:** TU+1 = 0 (always); $FCA7 = 39 (always); when TU+3 ≥ 3, TU+252–TU+281
  (the counts by country, 0 for 25–29) and UN+28 (0, or the modifier). Nothing else: UN, UN+1,
  UN+10, UN+11 and TU+6… are read only.
- **Main memory (with a screen):** the window bytes 32–35 (0, 40, 0, 24 at the end); bytes 0,
  44 and 45 as the last list print left them (and 1 and 4, written by `printString`); the text
  page and the hi-res screen, both cleared by step 8's home and clear; 901–905 from
  the boxes; AP's bytes and the picture (`pictures.md`); the cursor; INVFLG normal (from the
  space wait's `normal()`) if any wait came, else as P found it (P calls no `normal` otherwise).
- **`animationSteps`:** 1 for the start's step, plus 1 for each key at any wait.

## The waits, in order

All are `kind` `'space'`, with `screen` then (with a screen) `animate`; only space (32) goes on.

| When | `screen` |
|---|---|
| at least one nation fell (step 4) | `'fallen'` |
| UN+1 not 0 (step 5) | `'desertion'` |
| UN+10 not 255 (step 6) | `` `event ${UN+10}` `` |
| UN+11 not 255 (step 6) | `` `event ${UN+11}` `` |
| TU+3 ≥ 3 and a hit (step 7.4) | `'advance'` |
| TU+3 ≥ 3 and a modifier (step 7.5) | `'modifier'` |

With `afterNews` only the last two can come. P may have no wait at all (no news, game over, or no
report and no modifier), and then runs from start to return on its first resumption.

## Pauses

With a screen, in order: the start's `step()` (its `delay(3360, 'machine')`, when the frame
draws); at each key of each wait, the `animate` call: `step()` (a pause of 3360 machine passes
when it draws a frame, none when it restarts: `pictures.md`), then `delay(500)`. No other pause
(no `work`, no use of UN+30), no `mark`.

## Where the remake differs from the original

- The disk prompt at the end is left out.
- The original steps the picture on every pass of its key loop, without end until a key comes.
  The module steps once per key, and a UI calls `animate` on each pass while it waits, as the
  Play page does, so the picture animates as the original's does; P's step on a key is the pass
  that reads it. Headless, the key comes on the first pass.
- $09 is not written.
