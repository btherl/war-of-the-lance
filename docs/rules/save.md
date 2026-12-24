# Saving (module G)

Module G is the save-game menu, reached from the movement phase's SAVE (module D): SAVE GAME
writes the state block to the save disk as three files, F.D1, F.D2 and F.D3 (F the name the
player types), and a marker, F.T, a one-sector text file whose presence tells U's saved-game
recall, and G itself, that the game is there; DELETE FILE removes them,
CATALOG DISK lists the disk, INIT DISK formats one, and EXIT goes back to the movement phase.
It is an Applesoft program on the game disk (disk 2, file `G`, RUN at 16384), not compiled
BASIC, so `docs/rules/reading.md`'s "The Applesoft modules" applies.

This doc states what the remake does (`savePhase`), key for key: the waits, the screen calls in
their order, the pause, the calls to the foundations and to the save disk with their arguments,
and every byte written to the state block and to main memory. It follows `reading.md` and does
not repeat it. Citations are G's line numbers (its Applesoft listing). Numbers are decimal unless
written with `$`. Where the remake differs from the original, the last section lists it.

**Names.** F is always the typed file name; **the tiles `N`** is always the file `N` (the map's
tiles, recalled at 38656). They are never the same thing.

**G's pieces are not U's** (`docs/rules/opening.md`), though they look alike; the code shares no
helper between them:

- G's press space is a `'space'` wait (space only) with its own `cr()` and `htab(3)` first; U's
  is a `'key'` wait (any key) with neither.
- Both use the labels `'disk error'` and `'catalog'`, with different kinds and different screens.
- G's inner window is (1, 39, 7, 23); U's is (1, 38, 5, 23).
- After `catalogListing`, U adds a `cr()` of its own; G does not (its press space starts with one).
- G has no ONERR state: it never passes `onerr` to `inputString` (so it is always true).

## Common points

### Module start and end

- **Number:** 7 (`Module.Save`). It is a `ModuleStart`, `savePhase`. It ignores `entry`.
- **Returns:** 4 (`Module.Movement`, D), only from EXIT (section 7). Nothing else: every other
  path leads back to the menu, and G never ends otherwise.
- **$09:** with a screen, `poke(9, 4)` in EXIT, in its place there (not the last screen action).
  Headless, nothing.
- **The loaders' bytes:** G never writes UN or UN+1. It writes main memory 880 ($0370) with 0
  at its start when it was 1 (section 1), with a screen.

### The context

G uses, beyond `state`, `rnd` (never called) and `screen` (`tables` is not used):

- **`saveDisk`**: the save disk, read once at the start. When it is absent, G uses `NO_DISK`
  from `src/engine/save/save-disk.ts` (the project's own code; G imports it, and
  `DISK_FULL`, from there), every one of whose methods gives the number 8 (an error).
  The disk is the project's `SaveDisk` and is used as it is: what each method does to the disk
  image, and which numbers it gives, are its own business. G only calls it, as listed below,
  and tests each result as this doc says: for `read`, `define`, `store`, `remove` and `format`,
  0 is success and any other number an error; for `catalogSlots`, a list is success and any number
  (0 included) an error.
- **`files`**: with a screen, for the tiles `N` (only when 880 is 1), `SSI.INIT` (at the start) and
  `WL.INIT` (at EXIT); headless, only for `SSI.INIT` in INIT DISK. Names are plain (no
  `scenario/`): `WL.INIT` is the game disk's, as the driver's source gives it. G assumes
  `files` is given; without it, the first use throws (any error).
- **`fixes`, `originalBugs`**: only through `fixed(ctx, 'disk-full')` (`src/engine/fixes.ts`),
  asked at one site (section 3, step 11).

G makes no `rndKey` call, has no stray read, and calls no `say`, `mark`, `work`, `strayImpact`
or `playOn`; it does not read `whitestoneOffered` or `playOnOffered`.

**Errors.** The original routes every error inside the menu, through ONERR, back to the menu
(line 900's ONERR GOTO 900), and its routines (lines 1020–1100, 2000–2030) set other ONERR
lines to tell a missing file from a present one. In the remake there is nothing to catch:
each save-disk result and `inputString`'s error is tested where it comes, and the sections below
say where each goes. Nothing G does catches a throw (from `files`, the screen, the save disk or
a foundation): it goes out of the module, with whatever was written before it in place.

**"Back to the menu"**, everywhere in this doc, means section 2 from its step 1: the menu
drawn again with K = 0, so SAVE GAME is highlighted.

### Keys

Keys come as `reading.md`'s "Waits" says. The menu knows ↓ (10) and M (77), ↑ (11) and I (73),
and space (32); every space wait takes only space. Small letters are other keys. ← (8), → (21),
J (74) and K (75), which the original's key routine (line 162) classifies, are other keys too on
this menu (they classify below 3 and are ignored, line 164).

### RND, polls and think time

- **Draws:** none, anywhere in G. No `pollRnd`. The original draws nothing at G's waits either
  (its key loop, line 12000, reads the keyboard only).
- **Comparison mode:** G names no stream and draws nothing, so nothing changes.
- **Think time:** the driver draws none for G's waits (`reading.md`, "Think time"), nor for its
  `'text'` waits. G does nothing for it.

### Evaluation

G's only arithmetic is the date (the frame, below), on small whole numbers, exact with no FAC.
Let t be the state block's byte TU (the turn) and d be t − 1:

- the **season** s = d − 5 × floor(d / 5), a whole number 0–4 (for t = 0, d = −1, floor(−1/5)
  is −1 and s is 4);
- the **year** y = 348 + floor(d / 5).

floor is the largest whole number not above its argument (Applesoft's INT). G's variables start
at 0 at each start and carry as stated where they are read. Only two are carried across
screens: K, the menu's highlighted item, and s, the season of the frame drawn last (read at
section 3, step 11). The others (KK, F, p) are read only within the step that sets them.

### Pieces of screen used more than once

Every screen action is one `ScreenApi` call, named as `reading.md`'s "Screens" table names
them. "Row r, column c" is `vtab(r)` then `htab(c)`: in G the row always comes first. "print
… and end the line" is `print` then `cr()`.

- **Clear** (HOME : CALL 3528): `home()`, then `call(3528)`.
- **The window to (left, width, top, bottom)**: `poke(32, left)`, `poke(33, width)`,
  `poke(34, top)`, `poke(35, bottom)`, in that order. G uses two: **the whole screen**
  (0, 40, 0, 24) and **the inner window** (1, 39, 7, 23).
- **Full screen** (line 100): the window to the whole screen, then clear.
- **The frame** (lines 80–92 and 9000–9030), in this order:
  1. clear;
  2. `boxAt(0, 0, 39, 23)`, then `boxAt(0, 6, 39, 6)`;
  3. row 3, column 12, print `WAR OF THE LANCE` and end the line;
  4. s and y worked out from t (above; the byte TU is read with or without a screen);
  5. row 5, column 3, `print('DATE: ')`, `print` of the season's text (s 0 `MAR/APR`, 1
     `MAY/JUN`, 2 `JUL/AUG`, 3 `SEP/OCT`, 4 `WINTER`), `print(' ')`, `num(y)`, `print('  ')`
     (two spaces);
  6. `poke(0, p)` where p is the state block's byte TU+1 (the side whose turn it is, 0 the
     Highlord, 1 Whitestone), then `poke(44, 83)`, `poke(45, 222)`, `call(3537)` (DRAW.F's
     string number p of WL2.DAT's word list at $DE53, whose strings 0 and 1 are `HIGHLORD` and
     `WHITESTONE`: `docs/rules/messages.md`; `docs/rules/screen.md`, "DRAW.F's strings"). So
     the line reads, for example, `DATE: MAY/JUN 348  WHITESTONE PHASE`;
  7. print ` PHASE` (a space first) and end the line; `cr()`;
  8. the window to the inner window.

  Headless only step 4 is made (and TU+1 is not read). The frame's last box leaves the state
  block's $FCA7 at 39 (`screen.md`, "Boxes"); headless no box is drawn and G writes $FCA7 nowhere
  (no `drawBox`).
- **Press space** (line 5000), with a label: `cr()`, `htab(3)`, `print('PRESS <SPACE> TO
  CONTINUE')` (line not ended); then the wait `{ kind: 'space', screen: <label> }` (those two
  fields, in that order). Space (32) goes on. Any other key: the same wait again (a new
  object), nothing drawn.
- **The file name check** (lines 8000–8040), on a name F (the value `inputString` returned): F
  is **good** when it has 1 to 8 characters, the first is a capital A–Z (codes 65–90), and every
  one is a capital A–Z or a digit 0–9 (48–57). A good name goes on, with nothing drawn. A bad
  one: `cr()`, `inverse()`, `htab(3)`, print `BAD FILENAME ENTERED` and end the line, `normal()`,
  press space with the label `'bad filename'`; then back to the menu.
- **The disk error** (line 66), **at the cursor** wherever it is (no row or column first):
  print `** DISK ERROR **` and end the line; row 9, column 3, print `IS THE SSI DATA DISKETTE
  INSERTED` and end the line; `htab(3)`, `print('PROPERLY?')` (line not ended); press space with
  the label `'disk error'`; then back to the menu.

  **The lines write over each other, and that is meant.** It is the original's
  behaviour too (line 66 is reached from line 60 after VTAB 9 : HTAB 3, and from line
  1040 at the cursor, and goes to VTAB 9 in both): a cosmetic bug, kept (cosmetic bugs are not
  fix options), and so no difference. The calls are exactly the ones above, with no
  row corrected. What is left on the screen:
  - from section 3, step 11 (the cursor at row 9, column 3): `** DISK ERROR **` goes on row 9,
    and the 33-character second line covers it whole, so it is never seen; `PROPERLY?` on row
    10, the press space line on row 11;
  - from section 3, step 4 (the cursor at the start of the row below the typed line, row 10 when
    the input printed nothing more): `** DISK ERROR **` on row 10; the second line over the
    typed line's row 9 from column 3; then `PROPERLY?` from column 3 of row 10, over the middle
    of the first, leaving `**PROPERLY?OR **`; the press space line on row 11.

## 1. The start (lines 3–10, 850)

In this order:

1. With a screen: `peek(880)` (main memory 880, the map display's mode, which D's MAP flips);
   if it is exactly 1, `poke(880, 0)`, then `recall` of the tiles `N` (`files('N')`, 4,096
   bytes) at 38656 ($9700–$A6FF); any other value, nothing more. Headless: no read and no file.
2. Clear (line 6).
3. With a screen: `recall` of file `SSI.INIT` (1,280 bytes) at 2048 ($0800–$0CFF, over the
   table file at $0B00, which EXIT puts back) (line 10). Headless: neither the call nor the
   file.
4. The frame (line 10, GOSUB 80).
5. Clear (line 850). Row 9, column 3, print `PLACE SAVE-GAME DISK IN DRIVE #1` and end the
   line.
6. Press space with the label `'place save-game disk'`.

Then the menu.

## 2. The menu (lines 900–995, 160–170)

1. Clear. `inverse()`, row 9, column 3, print `SAVE GAME ROUTINES` and end the line,
   `normal()`. `htab(3)`, print `------------------` (18 hyphens) and end the line. K = 0.
2. The five items, A = 0 to 4 in turn: `inverse()` if A is K; then **the item** (line 990): row
   11 + 2A, column 3, `print` of its text (line not ended), `normal()`. The texts, A = 0 to 4:
   `SAVE GAME`, `DELETE FILE`, `CATALOG DISK`, `INIT DISK`, `EXIT`.
3. Row 22, column 3, print `USE CURSOR OR <SPACE> TO EXIT` and end the line.
4. **The wait** (line 160):

   `{ kind: 'menu', title: 'SAVE GAME ROUTINES', options: ['SAVE GAME', 'DELETE FILE', 'CATALOG DISK', 'INIT DISK', 'EXIT'], selected: K }`

   - **Space**: by K: 0 SAVE GAME (section 3), 1 DELETE FILE (4), 2 CATALOG DISK (5), 3 INIT
     DISK (6), 4 EXIT (7).
   - **↓ (10) or M (77)** (a step of +1), **↑ (11) or I (73)** (−1): KK = K; K becomes K plus
     the step, 4 when below 0, 0 when above 4; item KK drawn (as step 2's item, with no video
     call before it: the video is normal here, as every item ends with `normal()`), `inverse()`,
     item K drawn; then the wait again.
   - **Any other key**: the same wait again, nothing drawn.

## 3. SAVE GAME (lines 1000–1110, 25–35, 60–66)

1. Clear. Row 9, column 3, `print('SAVE FILENAME ')` (with its trailing space; line not ended).
   The video is normal (no call).
2. **`inputString(sc, prompt)`** (`docs/rules/input.md`), with `ctx.screen` (undefined
   headless) and the prompt `'SAVE FILENAME'`, `onerr` not given (so true). Its question mark,
   echoes and `'text'` waits are input.md's.
   - **`{ error: 254 }`**: back to the menu, nothing drawn.
   - **A value** F: on.
3. The file name check on F (a bad name: its screen, then back to the menu).
4. `saveDisk.read('SYSTEMBOOT')` (line 1030). **0** (meant as "a game disk is in the drive";
   whatever the save disk would give for a real game disk, G tests only for 0): the disk error,
   at the cursor wherever the input left it (the start of the row below the typed line, or below
   ?EXTRA IGNORED), then back to the menu. Any other number: on.
5. `saveDisk.read(F + '.T')` (line 1055; for F `TURN7`, `'TURN7.T'`). **0** (the marker is
   there): clear, `inverse()`, row 9, column 3, print `FILE ALREADY ON DISK!` and end the line,
   press space with the label `'file already on disk'` (in inverse video), `normal()`, back to the
   menu. Any other number: on.
6. Full screen (its window and its clear), then a second clear (`home()`, `call(3528)` again),
   then `text()`, then `home()` (line 1110: GOSUB 100, HOME : CALL 3528, TEXT, HOME; the text page
   is shown while the pages pass through the hi-res page).
7. `saveDisk.define(F + '.T', 1)` (line 25: the marker, a text file of one sector). Not 0: to
   step 10, with no page written.
8. The three pages, p = 0, 1, 2 in turn (lines 27–29):
   1. `poke(251, p)`, then `call(3546)` (with a screen: the state block's 4,096 bytes from
      $D000 + 4096p copied to main memory $2000–$2FFF, `screen.md`, "CALL n");
   2. `saveDisk.store(F + '.D' + (p + 1), bytes, 8192)`: for p = 0 `F.D1`, then `F.D2`, `F.D3`.
      **bytes** is a new `Uint8Array` of 4,096 bytes, the state block's bytes $D000 + 4096p to
      $D000 + 4096p + 4095, in order, as they are at that moment, with or without a screen (the
      remake takes them from the state block, not from main memory $2000; with a screen they
      are the same bytes). 8192 is the original's address ($2000). The state block is not the
      same with and without a screen: with one, every frame's boxes have set $FCA7 to 39, so
      F.D3's byte $0CA7 (4,096 × 2 + $0CA7 into the block) is 39; headless nothing writes $FCA7,
      and that byte is whatever the block held. Nothing is done to make the two agree (no
      `drawBox`).
   3. Not 0: stop, to step 10; the later pages are not written (and their `poke` and `call` not
      made). The files written so far stay on the disk.
9. **All four done** (every result 0): `delay(500, 'applesoft')` (line 30), `call(3519)` (the
   hi-res screen back), the frame, back to the menu.
10. **An error** (line 60): `call(3519)`, the frame (which sets s, the season), row 9, column 3.
11. **The `disk-full` site**: `fixed(ctx, 'disk-full')` asked once, here. The number tested is
    s when the fix is off, the error number (the non-zero result of step 7 or 8) when it is on.
    If it is 4 (`DISK_FULL`): `print('** DISK FULL **')` (line not ended), press space with the
    label `'disk full'`, back to the menu. Otherwise: the disk error (from here, at row 9,
    column 3), back to the menu.

So `read('SYSTEMBOOT')`, `read(F + '.T')`, `define`, and up to three `store`s are made, in that
order, each only if the one before allowed it. With the fix off, see "The `disk-full` bug".

## 4. DELETE FILE (lines 6000–6020)

1. Clear. Row 9, column 3, `print('DELETE FILE NAME ')` (with its trailing space; line not
   ended). The video is normal (no call: the menu's items end with `normal()`).
2. `inputString(sc, 'DELETE FILE NAME')` (`onerr` not given). `{ error: 254 }`: back to the menu.
   A value F: on.
3. The file name check on F (a bad name: its screen, then back to the menu).
4. `saveDisk.remove(F + '.D1')`, then `remove(F + '.D2')`, `remove(F + '.D3')`, `remove(F +
   '.T')`, in that order, stopping at the first that gives a number other than 0 (the later ones
   not made).
   A deleted file's slot stays in the catalog, and CATALOG DISK lists it as `<NOT IN USE>`.
5. Back to the menu, whatever the results, with nothing drawn: no message for a file deleted or
   one not found.

In the original, an error from & DEL goes back to the menu through ONERR; when all four succeed,
line 6020's RETURN, with no GOSUB to return to, is an error itself, and ONERR takes it back to the
menu too. Both are step 5 here.

## 5. CATALOG DISK (lines 2000–2040)

1. Clear.
2. `saveDisk.read('SYSTEMBOOT')`. **0** (meant as a game disk; G tests only for 0): back to the
   menu, nothing drawn. Any other number: on.
3. Full screen (its window and its clear), then a second clear (`home()`, `call(3528)` again)
   (line 2040: GOSUB 100, HOME : CALL 3528).
4. `saveDisk.catalogSlots()` (every slot of the catalog, in use, deleted or empty: `input.md`). A
   number rather than a list (any number, 0 included): back to the menu, nothing drawn. A list
   of slots (an empty one included): on.
5. **`catalogListing(sc, entries)`** (`docs/rules/input.md`) with `ctx.screen` (undefined
   headless) and the list as it came: its header, lines and waits `{ kind: 'key', screen:
   'catalog' }` before the 19th, 37th, … line listed.
6. Press space with the label `'catalog'` (its `cr()` first, at the cursor as the listing left
   it): `{ kind: 'space', screen: 'catalog' }`, space only.
7. The frame. Back to the menu.

## 6. INIT DISK (lines 3000–3015)

1. Clear. Row 9, column 3, print `INSERT BLANK DISK IN DRIVE #1` and end the line. Row 11,
   column 3, print `TYPE 'INIT' AND <RETURN>` and end the line. Row 13, column 3, print `TO
   FORMAT DISK` and end the line. `cr()`. `htab(3)`. The video is normal (no call: the menu's
   items end with `normal()`).
2. `inputString(sc, "TYPE 'INIT'")` (the prompt `TYPE 'INIT'`, with its two apostrophes;
   `onerr` not given). `{ error: 254 }`, or a value that is not exactly `INIT` (four capitals,
   nothing before or after): back to the menu, nothing drawn. `INIT`: on.
3. The formatter's bytes: with a screen, a new array, a slice of the screen's `ram` from 2048 up
   to but not including 3328 (1,280 bytes, as they are now: SSI.INIT from the start, unless
   something has written there since); headless, the array `files('SSI.INIT')` gives, itself
   (not a copy), as the file is.
4. `saveDisk.format(bytes)`, once (it stands for the original's CALL 2048 and & STORE
   "SSI.INIT",2048,1280: line 3010).
5. With a screen, `poke(0, 1)` if the result is not 0, `poke(0, 0)` if it is.
6. Result 0: back to the menu, nothing drawn. Not 0: clear, row 9, column 3, print
   `INITIALIZATION UNSUCCESSFUL` and end the line, press space with the label `'initialization
   unsuccessful'`, back to the menu.

## 7. EXIT (lines 1200–1320, 40)

Every step but the last is a screen action or needs a screen, and is skipped headless.

1. `normal()` (line 1210).
2. With a screen, `poke(9, 4)` (line 1220).
3. Clear (line 1220; its INSERT BACKSIDE OF GAME DISK prompt, and line 1223's second clear and
   SYSTEMBOOT read, are not in the remake).
4. With a screen, `poke(790, 8)`, `poke(786, 4)`, `poke(791, 2)`, `poke(787, 1)`, in that order
   (line 40: page-3 bytes $0316, $0312, $0317, $0313, which G sets for the game's machine code
   before the movement phase; what reads them has not been found, and nothing in the remake
   reads them back, but every one is written, with these values).
5. With a screen: `recall` of file `WL.INIT` (the game disk's, 640 bytes) at 2816
   ($0B00–$0D7F) (line 1310). Headless: neither the call nor the file.
6. Full screen (line 1320).
7. Return 4.

The driver then makes its own map mode 0 and rebuilds the tables for the game disk's WL.INIT
(`docs/rules/loader.md`, "InitTable" and "What the driver does around them"); G does nothing for
that.

## The `disk-full` bug and its fix

The fix `disk-full` (group core, on by default) is asked at one site, section 3's step 11, after
an error from `define` or `store`.

- **The original (the fix off):** line 60 takes the error number into A, then redraws the frame,
  whose date (line 9000) sets A to the season. So the test "A is 4" is really "the season is
  WINTER": ** DISK FULL ** is shown in winter whatever the error, and the disk error in every other
  season, even for a full disk. Line 65's test for error 255 (back to the menu, no message) is
  then never true. With the fix off: the number tested is s, the season of the
  frame just drawn.
- **The fix on:** the number tested is the error itself; ** DISK FULL ** for 4 (`DISK_FULL`, the
  save disk's number for a full disk), the disk error for any other. The remake has no test
  for 255 (the save disk never gives it), so 255 would show the disk error.

`fixed` gives the answer (`reading.md`, "Fixes and stray reads"): off when `ctx.originalBugs` is
set, else the fix's own setting, then the core group's, on when neither is set. The site tests
nothing else.

## The waits, in all

Each is a new object at every yield; fields in the order given. None polls. No `side`, `unit`,
`at`, `prompt` (on a menu, space or key wait) or `animate` anywhere.

| Where | Wait | Keys |
|---|---|---|
| The start | `{ kind: 'space', screen: 'place save-game disk' }` | space |
| The menu | `{ kind: 'menu', title: 'SAVE GAME ROUTINES', options: ['SAVE GAME', 'DELETE FILE', 'CATALOG DISK', 'INIT DISK', 'EXIT'], selected: K }` | space, ↓ M, ↑ I |
| SAVE GAME's name | `inputString`'s `{ kind: 'text', prompt: 'SAVE FILENAME', typed: … }` | input.md |
| DELETE FILE's name | `{ kind: 'text', prompt: 'DELETE FILE NAME', typed: … }` | input.md |
| INIT DISK's word | `{ kind: 'text', prompt: "TYPE 'INIT'", typed: … }` | input.md |
| A bad name | `{ kind: 'space', screen: 'bad filename' }` | space |
| The marker there | `{ kind: 'space', screen: 'file already on disk' }` | space |
| A full disk | `{ kind: 'space', screen: 'disk full' }` | space |
| The disk error | `{ kind: 'space', screen: 'disk error' }` | space |
| The catalog's listing | `catalogListing`'s `{ kind: 'key', screen: 'catalog' }` | any |
| After the catalog | `{ kind: 'space', screen: 'catalog' }` | space |
| INIT failed | `{ kind: 'space', screen: 'initialization unsuccessful' }` | space |

## Pauses

One: `delay(500, 'applesoft')` after a save with every result 0, before `call(3519)` (section 3,
step 9). No `work`. Headless it is skipped with the rest of the screen.

## The calls, in order

**The foundations** (`recall` from `loader` in `src/rules/frame/loader.ts`, with `ctx.state` and
`ctx.screen`; each file asked for just before its call):

| When | Call | Arguments |
|---|---|---|
| The start, with a screen, 880 was 1 (after `poke(880, 0)`) | `recall` | the tiles, `files('N')`, 38656 |
| The start, with a screen (after the first clear) | `recall` | `files('SSI.INIT')`, 2048 |
| EXIT, with a screen (after the four pokes) | `recall` | `files('WL.INIT')`, 2816 |

`recall` writes main memory only here (every byte falls below $C000), never the state block.
`inputString` and `catalogListing` (`src/rules/frame/input.ts`, `src/rules/frame/catalog.ts`,
input.md) are called where sections 3–6 say.

**The save disk** (`ctx.saveDisk`, or `NO_DISK`), with F the typed name:

| Routine | Calls, in order, each made only if the one before allowed it |
|---|---|
| SAVE GAME | `read('SYSTEMBOOT')`; `read(F + '.T')`; `define(F + '.T', 1)`; `store(F + '.D1', $D000–$DFFF, 8192)`; `store(F + '.D2', $E000–$EFFF, 8192)`; `store(F + '.D3', $F000–$FFFF, 8192)` |
| DELETE FILE | `remove(F + '.D1')`; `remove(F + '.D2')`; `remove(F + '.D3')`; `remove(F + '.T')` |
| CATALOG DISK | `read('SYSTEMBOOT')`; `catalogSlots()` |
| INIT DISK | `format(the 1,280 bytes of section 6, step 3)` |

The menu, EXIT and the start call none.

## What G leaves

### The state block

With a screen, $FCA7 = 39 from each frame's boxes (`screen.md`, "Boxes"). Nothing else: G reads
the byte TU (every frame), TU+1 (every frame, with a screen) and the three pages (when saving),
and writes none of them; none of its variables.

### Main memory, with a screen

The screen calls' own writes (the text page, the hi-res page, the cursor, the window, the video
flags, `textMode`, 901–905 from the boxes, 1, 4, 44 and 45 from `call(3537)`, $2000–$2FFF from
`call(3546)`; `screen.md`), and:

| Bytes | Written by |
|---|---|
| 880 | 0, at the start, when it was 1 |
| $9700–$A6FF | the tiles `N`, at the start, when 880 was 1 |
| $0800–$0CFF | SSI.INIT, at the start ($0B00–$0CFF later overwritten by WL.INIT at EXIT, up to $0D7F; $0800–$0AFF keep SSI.INIT's bytes) |
| 32–35 | the windows (each frame, full screen) |
| 0 | the side, TU+1, each frame; at INIT DISK, 1 or 0 |
| 44, 45 | 83, 222, each frame (then `call(3537)` moves them along the list) |
| 251 | 0, 1, 2 for the pages saved |
| $07F8 | halved at each key `inputString` reads (input.md) |
| 36 | CH, by `catalogListing`'s `poke` (input.md) |
| 9 | 4, at EXIT |
| 790, 786, 791, 787 | 8, 4, 2, 1, at EXIT |
| $0B00–$0D7F | the game disk's WL.INIT, at EXIT |

Nothing else: not ONERR's or Applesoft's own bytes, not the save disk's working bytes, not G's
variables. At the return the window is the whole screen and the video normal.

### For the loaders and the next module

G returns 4; the driver runs the loaders for D. With a screen G has left $09 = 4, 880 = 0 (if it
was 1, else as D left it), the game disk's WL.INIT at $0B00 and the tiles `N` at $9700 (if they
were recalled). The state block is as G found it but for $FCA7.

### Headless

The same waits in the same order, the same calls to `inputString` and `catalogListing` (with the
screen undefined), `fixed`, and the same season test. The save disk gets the same calls in the
same order, with these arguments:

- `read`, `define`, `remove` and `catalogSlots`: the same as with a screen (names built from F, and
  1 for `define`);
- `store`: the same names and 8192, and the state block's bytes as they are; these differ from
  a game with a screen only where the screen's boxes wrote the block, which is $FCA7, in F.D3
  (39 with a screen, as found headless: section 3, step 8);
- `format`: the array `files('SSI.INIT')` gives, itself, where a game with a screen passes a
  slice of main memory 2048–3327 (section 6, step 3).

Every screen action, the pause and every main-memory write are skipped, no `recall` is made, the
tiles `N`, `SSI.INIT` (but at INIT DISK) and `WL.INIT` are not asked for, and the state block is
not written at all (no $FCA7).

## Where the remake differs from the original

- Only counting loops are timed (the save's FOR 1 TO 500).
- G's variables are not in main memory.
- What INPUT and & C AT leave in main memory is not written (`input.md`). The catalog lists a
  deleted file's slot as `<NOT IN USE>`, as the original does, so that is not a difference.
- EXIT's INSERT BACKSIDE OF GAME DISK prompt, its second clear and its SYSTEMBOOT read are left
  out.
- ONERR's, Applesoft's and RDOS's own bytes are not written.
- INIT DISK's formatter and store are one call.
