# The opening menu (module U)

Module U is the opening menu: NEW GAME or SAVED GAME, then either the options A)–I) and the
new game's set-up, or the saved-game menu (the catalog, a saved game recalled, EXIT). It is an
Applesoft program on the scenario disk (disk 1, file `U`, RUN by V2 at 16384), not compiled
BASIC, so `docs/rules/reading.md`'s "The Applesoft modules" applies.

This doc states what the remake does (`openingMenu`), key for key: the waits, the screen calls in
their order, the pauses, the draws, the calls to the foundations, and every byte written to the
state block and to main memory. It follows `reading.md` and does not repeat it. Citations are U's
line numbers (its Applesoft listing). Numbers are decimal unless written with `$`. Where the
remake differs from the original, the last section lists it. The remake leaves out the prompts
for the game disk and its back side (lines 14–15, 160, 400, 500), but keeps U's own screens for
the saved-game disk (INSERT SSI SAVED GAME DISKETTE, DISK ERROR). Only counting loops are timed,
so U's one pause (the highlight's) is a `delay` and nothing else is.

## Common points

### Module start and end

- **Number:** 21 (`Module.Opening`). It is a `ModuleStart`, `openingMenu`. It ignores `entry`.
- **Returns:** 17 (`Module.NextTurn`, Q) after a new game; 4 (`Module.Movement`, D) after a
  saved game is recalled. Nothing else. It never ends otherwise: every other path leads back to
  one of its menus.
- **$09:** with a screen, `poke(9, 17)` before returning 17 and `poke(9, 4)` before returning 4,
  each in its place below (not the last screen action). Headless, nothing.
- **The loaders' bytes:** U writes UN and UN+1 only through `loadGameData` and the recall (as
  whatever those files hold), and never main memory 880.

### The context

U uses, beyond `state`, `tables` (unused), `rnd` and `screen`:

- **`files`**, always: for WL.SHP (with a screen), the new game's data and WL.INIT. U
  assumes it is given; without it, the first use throws.
- **`saveDisk`**: the saved-game disk. When it is absent, U uses `NO_DISK` from
  `src/engine/save/save-disk.ts` (a module may import it), whose `read`, `load`
  and `catalogSlots` all give the number 8 (an error).
- **`whitestoneOffered`**: the remake's B) WHITESTONE (below). Absent or false: every screen,
  wait and key is the original's.
- **`setWhitestoneComputer`**: called only when `whitestoneOffered` is true, and then only if it
  is given. Absent, nothing is called and nothing else changes: the B) WHITESTONE line and the
  Whitestone question are still shown, with their waits, whenever `whitestoneOffered` is true.

U makes no `rndKey` call, asks no fix (`fixed`: there are no fix ids for U), has no stray read,
calls no `say`, `mark`, `work`, `strayImpact`, `playOn`, and does not read `fixes`,
`originalBugs` or `playOnOffered`.

### Keys

Keys come as `reading.md`'s "Waits" says. The letter keys U knows are capitals only: I (73),
J (74), K (75) and M (77); a small letter takes each wait's "any other key" branch, whatever that
branch does there (on most waits the same wait again with nothing drawn; on NEW OR SAVED GAME and
the Whitestone question a redraw first, as their sections say). ← is 8, → 21, ↑ 11,
↓ 10, space 32, RETURN 13.

### RND, polls and think time

- **Polls:** none. U's key loop (line 50) draws RND on every pass in the original; the remake
  draws nothing at any of U's waits, in the classic game or in comparison mode (`reading.md`,
  "RND while waiting"), a difference from the original. No `pollRnd`. The polls' variable A is
  never read afterwards before something else sets it (lines 1020, 135, 1640 set it from the key
  at once), so nothing is lost.
- **Draws:** exactly one, and only for a new game: `chooseStrategy`'s (below). A recalled game
  draws nothing. Nothing else in U draws.
- **Comparison mode:** U names no stream, so the draw comes from the stream the driver made
  current at U's start (`'module'`, 21, the byte TU, the byte TU+1).
- **Think time** is the driver's (45 passes a second for U's waits, none for `'text'`), not U's.

### Evaluation

U's own arithmetic is all small whole numbers, so every result is exact and needs no FAC:

- the key's classification, a sum of comparisons (each 1 or 0) times small constants (lines
  1020, 135, 1640), both sides of each OR evaluated (nothing in them draws);
- an option's next value: v + 1, less 5 when v was 5 (so 1 → 2 → … → 5 → 1; lines 21–26);
- the highlight's step and wrap (lines 1660, 16).

The one formula with RND, `RND(1) * 100`, is inside `chooseStrategy` and is that function's
business (`docs/rules/start.md`, including its note on the operand order the remake uses).
U's variables all start at 0 (strings empty) at each start, and carry between the screens below
as stated where they are read. FOR loops: the saved-game menu's (three passes, A = 0 to 2) and
the pauses' (below); none of them is read afterwards.

### Pieces of screen used more than once

Every screen action is one `ScreenApi` call, named as `reading.md`'s "Screens" table names them.
"Row r, column c" is `vtab(r)` then `htab(c)`: in U the row always comes first.

- **Clear** (line 60): `home()`, then `call(3528)`.
- **The window to w = (left, width, top, bottom)**: `poke(32, left)`, `poke(33, width)`,
  `poke(34, top)`, `poke(35, bottom)`, in that order. U uses two: **the whole screen**
  (0, 40, 0, 24; line 33) and **the inner window** (1, 38, 5, 23; lines 6 and 34).
- **The title** (lines 11–13): `boxAt(0, 0, 9, 4)`, `boxAt(28, 0, 39, 4)`, row 3, column 12,
  `print('WAR OF THE LANCE')` (line not ended).
- **The frame** (line 9): clear; `boxAt(0, 0, 39, 23)`; `boxAt(0, 4, 39, 4)`; the title.
- **The second frame** (lines 30–33): clear; `boxAt(0, 0, 39, 4)`; `boxAt(0, 0, 39, 23)`; the
  title; the window to the whole screen.
- **Press space** (lines 45, 49): `print('PRESS <SPACE> TO CONTINUE')` (line not ended), then a
  wait `{ kind: 'key', screen: <label> }` (those two fields, in that order). Any key goes on (the
  key's value is not used: not only space).

Each `boxAt` leaves the state block's $FCA7 at the box's right column and main memory 901–905 as
`docs/rules/screen.md`, "Boxes", says; U writes neither itself. The last box of the frame and of the second
frame is the title's `boxAt(28, 0, 39, 4)`, so after either $FCA7 is 39.

## 1. The start (lines 2–8)

In this order:

1. With a screen: `recall` of file `WL.SHP` (4,096 bytes) at 38656 ($9700–$A6FF), with
   `ctx.state` and `ctx.screen` (line 2). Headless: neither the call nor the file is asked for.
2. Clear (line 4).
3. `poke(823, 1)` ($0337, the search's line-of-sight budget), `poke(853, 5)` ($0355, the
   search origin's default height) (line 4).
4. The window to the inner window (line 6).
5. `poke(3225, 1)` ($0C99, the table file's two-way byte), `poke(801, 0)` ($0321, the map
   display's inverted squares off), `poke(798, 0)` ($031E, terrain under units off),
   `poke(837, 255)` ($0345, no side's hidden units shown), `poke(843, 255)` ($034B, the search's
   arc test off) (line 8).
6. The frame (line 8, GOSUB 9).

The pokes of steps 3 and 5 are writes into main memory only, made with a screen and skipped
headless, and every one is made even though nothing in the remake reads it back: they change
neither `ctx.tables` (the driver's, rebuilt from the disks: U never touches it) nor any argument
of a map routine (U calls none). The bytes already hold 1, 5 and 1 from boot (823, 853, and
WL.INIT's own byte at $0C99), so those three writes change nothing; a new game's recall of
WL.INIT (section 4) writes $0C99 again, with the same 1.

The options' starting values (lines 1100–1110), the module's variables:

| Variable | Option | Start |
|---|---|---|
| HC | A) Highlord: 1 computer, 0 human | 1 |
| WC | B) Whitestone (the remake's): 1 computer, 0 human | 0 |
| SC | game selection: 0 scenario, 1 campaign | 0 |
| LP | level of play | 3 |
| HL | strength, Highlord | 3 |
| WL | strength, Whitestone | 3 |
| HR | replacements, Highlord | 3 |
| WR | replacements, Whitestone | 3 |
| AC | alliance level | 3 |

and NG (0 a new game, 1 a saved game), SI (the highlighted option line), D (the line a space
changes), all 0. (The original also has ET, always 0, and its PLAY GAME is never in inverse; and
SU and MZ, read from main memory 9000 and 9030, which the remake takes as 0.)
**ONERR** is the module's record of where an error goes, one of four values: **none**; **the
disk error** (the original's line 600); **the saved-game menu** (line 115); **the catalog from its
step 4** (line 2030). It starts as none. It is set only where this doc says: to the disk error at
a new game's step 3 and at the file name's step 3; to the catalog at CATALOG DISK's step 1; to
the saved-game menu at CATALOG DISK's step 4. So on the saved-game path it is none until one of
those, and a first RECALL SAVE GAME, with no catalog before it, calls `inputString` with `onerr`
false. ONERR applies only to the save disk's error numbers and `inputString`'s error 254, as the
sections below route them: **nothing U does catches a throw** (from `files`, `StateBlock.load`,
the save disk's methods or a foundation). Whatever throws goes out of the module, with what was
written before it still in place.

Then NEW OR SAVED GAME.

## 2. NEW OR SAVED GAME (lines 1000–1035, 1120)

1. NG = 0. Clear.
2. **The line** (1005, 1010): row 7, column 10, then
   - NG 0: `inverse()`, `print('NEW GAME')`, `normal()`, `print('  SAVED GAME')`, `cr()`;
   - NG 1: `print('NEW GAME  ')`, `inverse()`, `print('SAVED GAME')`, `cr()`, `normal()` (the
     carriage return in inverse).
3. **The prompt and the wait** (1020): row 9, column 7, `print('PRESS <SPACE> TO CONTINUE')`
   (line not ended), then the wait

   `{ kind: 'menu', title: 'NEW OR SAVED GAME', options: ['NEW GAME', 'SAVED GAME'], selected: NG }`

   - ← (8), J (74), → (21) or K (75): NG becomes 1 − NG; back to step 2 (the line, then the
     prompt again).
   - Space (32): on to step 4.
   - Any other key: back to step 3: row 9, column 7 and the prompt printed again (the same text
     over itself), then the same wait again.
4. NG 0: the options (section 3). NG 1: clear (line 90, in the inner window, which is still the
   window here), then the saved game's disk prompt (section 5).

## 3. The options (lines 1125, 1180–1390, 1600–1660, 16–26, 1760–1764)

### The option lines

There are nine lines in the original, ten with B) WHITESTONE offered. Line n (counting from 0)
is at row 7 + n, column 3, and its letter is the n-th of `ABCDEFGHIJ`. Drawing line n is: row
7 + n, column 3, `print(letter)` (in whatever video is set, so a caller sets inverse first to
draw it highlighted), `normal()`, then its text:

| Line, not offered | Line, offered | Text after `normal()` |
|---|---|---|
| 0 (A) | 0 (A) | `print(') HIGHLORD        ')`; the pair HUMAN / COMPUTER for HC |
| – | 1 (B) | `print(') WHITESTONE      ')`; the pair HUMAN / COMPUTER for WC |
| 1 (B) | 2 (C) | `print(') GAME SELECTION  ')`; then `inverse()` if SC is 0, `print('SCENARIO')`, `normal()`, `print(' ')`, `inverse()` if SC is 1, `print('CAMPAIGN')`, `normal()` |
| 2 (C) | 3 (D) | `print(')')`, `print(' LEVEL OF PLAY   ')`, the scale for LP |
| 3 (D) | 4 (E) | `print(')')`, `print(' STRENGTH-HL     ')`, the scale for HL |
| 4 (E) | 5 (F) | `print(')')`, `print(' STRENGTH-WS     ')`, the scale for WL |
| 5 (F) | 6 (G) | `print(')')`, `print(' REPLACEMENTS-HL ')`, the scale for HR |
| 6 (G) | 7 (H) | `print(')')`, `print(' REPLACEMENTS-WS ')`, the scale for WR |
| 7 (H) | 8 (I) | `print(')')`, `print(' ALLIANCE LEVEL  ')`, the scale for AC |
| 8 (I) | 9 (J) | `print(')')`, `print(' ')`, `print('PLAY GAME')`, `cr()`, `normal()` |

(Each label's spaces are exact: `) HIGHLORD` and `) WHITESTONE` are padded to 18 characters,
`) GAME SELECTION` to 18, and the numbered labels, after their `)`, are 17 characters with
their leading space.) Only PLAY GAME's line is ended.

- **The pair** for a value v: `inverse()` if v is 0, `print('HUMAN')`, `normal()`, `print('  ')`
  (two spaces), `inverse()` if v is 1, `print('COMPUTER')`, `normal()`. The line is not ended.
- **The scale** for a value v from 1 to 5 (lines 40–44): the text `1 2 3 4 5` with the digit v in
  inverse: `print` of the part before it (`''`, `'1 '`, `'1 2 '`, `'1 2 3 '` or `'1 2 3 4 '`),
  `inverse()`, `print` of the digit, `normal()`, `print` of the part after it (`' 2 3 4 5'`,
  `' 3 4 5'`, `' 4 5'`, `' 5'` or `''`). The line is not ended. (The remake prints the empty
  part too; printing an empty text changes nothing, so whether it is called does not matter.)

Let **last** be 8, or 9 when B) WHITESTONE is offered: PLAY GAME's line.

### The screen, and the wait

1. Clear (line 1125).
2. Lines 0 to last, in order, each as above (line 1600), with no `inverse()` or `normal()` call
   before them: the video is normal already (each line ends normal, and every path here leaves
   it normal).
3. `inverse()`; row 7, column 3, `print('A')`, `cr()`, `normal()` (line 1610: the letter of the
   highlighted line 0 redrawn in inverse, its line ended).
4. Row 18, column 3, `print('PRESS <SPACE> OR CURSOR KEYS')`, `cr()` (line 1620).
5. **The wait** (line 1640):

   `{ kind: 'menu', title: 'OPTIONS', options: <the list>, selected: SI }`

   The list, not offered: `['HIGHLORD', 'GAME SELECTION', 'LEVEL OF PLAY', 'STRENGTH-HL',
   'STRENGTH-WS', 'REPLACEMENTS-HL', 'REPLACEMENTS-WS', 'ALLIANCE LEVEL', 'PLAY GAME']`; offered,
   the same with `'WHITESTONE'` second, after `'HIGHLORD'` (ten items).

   - **Space on PLAY GAME** (SI is last): the new game (section 4).
   - **Space on any other line**: line D changed (below); then the same wait again (a new object,
     `selected` SI).
   - **↑ (11) or I (73)**, **↓ (10) or M (77)**: the highlight moves (below); then the wait again.
   - **Any other key**: the same wait again, nothing drawn.

SI and D are 0 when the options are first drawn (the options are reached only once in a run of
U: from NEW GAME, or from the saved-game menu's EXIT, which no change of options can precede).
D is the line last highlighted, so it always equals SI.

### A line changed (lines 17–26)

By the line D:

| Line D, not offered | Line D, offered | Change |
|---|---|---|
| 0 | 0 | HC becomes 1 − HC |
| – | 1 | WC becomes 1 − WC |
| 1 | 2 | SC becomes 1 − SC |
| 2 | 3 | LP: the next value |
| 3 | 4 | HL: the next value |
| 4 | 5 | WL: the next value |
| 5 | 6 | HR: the next value |
| 6 | 7 | WR: the next value |
| 7 | 8 | AC: the next value |

(the next value: v + 1, and 1 after 5). Then `inverse()` and line D drawn again (so its letter
in inverse and the rest as the table). PLAY GAME's line is never changed: space on it is the new
game.

### The highlight moved (lines 1660, 16, 1760–1764)

1. SG = SI. SI becomes SI + 1 for ↓ or M, SI − 1 for ↑ or I.
2. The wrap: if SI is now below 0, it becomes last; if it is now above last, it becomes 0. (So up
   from A goes to PLAY GAME, and down from PLAY GAME to A.)
3. D = SG. `normal()`.
4. The pause: `delay(20, 'applesoft', 2050)` (line 1762; the original's loop runs 20 + SU × 150
   passes; see the differences at the end).
5. The old line's letter: row SG + 7, column 3, `print` of line SG's letter (the capital A–J,
   as the option lines' table gives it), `cr()`, `normal()` (line 1764; the line is ended).
6. D = SI. `inverse()`.
7. The pause again: `delay(20, 'applesoft', 2050)`.
8. The new line's letter: row SI + 7, column 3, `print` of its letter, `cr()`, `normal()`.
9. `normal()` (line 1760's last).

## 4. The new game (lines 90–109, 9905–10100, 160–200)

Reached only from PLAY GAME, with NG 0. (NG 1 also passes through line 90's clear, but goes on to
the saved game's disk prompt at once: section 2 and DISK ERROR say so, and ONERR is not set on
that path.)

1. Clear (line 90).
2. (Nothing: the NG 1 branch, above.)
3. ONERR becomes the disk error (line 96). Nothing here ever uses it: the game files are always
   there, and a missing one (or any other failure in steps 4–7) throws, uncaught (a difference,
   below).
4. **`loadGameData`** with `ctx.state`, `ctx.files` and `scenario` true when SC is 0, false when
   SC is 1 (lines 9905–9909). It writes the state block (`start.md`).
5. With a screen: **`recall`** of file `scenario/WL.INIT` (640 bytes, the scenario disk's) at 2816
   ($0B00–$0D7F), with `ctx.state` and `ctx.screen` (line 9910). Headless: neither the call nor
   the file is asked for.
6. **`chooseStrategy`** with `ctx.state`, `scenario` as in step 4, and `ctx.rnd` (lines 9915,
   10000–10100): the one draw; it writes 56469, 56499, RX+50 and RX to RX+49 (`start.md`).
7. **`applyOptions`** with `ctx.state` and the options, the object's fields in this order:
   `highlordComputer` HC is 1, `scenario` SC is 0, `level` LP, `strengthHighlord` HL,
   `strengthWhitestone` WL, `replacementsHighlord` HR, `replacementsWhitestone` WR,
   `allianceLevel` AC (lines 97–109). It writes UN+22, TU+330, TU+331, UN+25, UN+26, UN+27,
   UN+20, TU−1 (`start.md`).
8. Offered only: `ctx.setWhitestoneComputer(WC is 1)`, a boolean, when the callback is given.
   Not offered: nothing (even with WC 0 and the callback given). Nothing in the state block
   says who plays Whitestone: UN+21 stays as the data left it.
9. Row 12, column 10, `inverse()`, `normal()` (lines 102, 109: nothing printed).
10. `poke(9, 17)` (line 109).
11. Clear (line 164), then clear again (line 200).
12. Return 17.

(The original reads SYSTEMBOOT between the two clears, line 165, to check the disk: not in the
remake.)

## 5. The saved game

### The disk prompt (line 110)

Reached by NEW OR SAVED GAME's SAVED GAME and by DISK ERROR, each after a clear (line 90) made in
whatever window is current then (the inner window from NEW OR SAVED GAME, the whole screen from
DISK ERROR); then:

1. The second frame.
2. Row 9, column 5, `print('INSERT SSI SAVED GAME DISKETTE')`, `cr()`.
3. Row 11, column 7, press space with the label `'insert saved game disk'`:
   `{ kind: 'key', screen: 'insert saved game disk' }`. Any key goes on.

### The saved-game menu (lines 115–145)

1. The second frame. K = 0.
2. The three items, A = 0, 1, 2 in turn: `inverse()` if A is K; then the item (line 140): row
   7 + 2A, column 3, `print` of its text, `cr()`, `normal()`. The texts: `CATALOG DISK`,
   `RECALL SAVE GAME`, `EXIT`.
3. **The wait** (line 130):

   `{ kind: 'menu', title: 'SAVED GAME', options: ['CATALOG DISK', 'RECALL SAVE GAME', 'EXIT'], selected: K }`

   - **Space**: by K: 0 the catalog, 1 the file name, 2 EXIT.
   - **↑ (11) or I (73)** (a step of −1), **↓ (10) or M (77)** (+1): KK = K; K becomes K plus the
     step, 2 when below 0, 0 when above 2; item KK drawn (as step 2's item, with no video call
     before it: the video is normal here, as every item ends with `normal()`), `inverse()`, item K
     drawn; then the wait again.
   - **Any other key**: the same wait again, nothing drawn.

### EXIT (line 146)

NG = 0; the window to the whole screen; the frame; the window to the inner window; then the
options (section 3, from its step 1).

### CATALOG DISK (lines 2000–2040)

1. ONERR becomes the catalog from its step 4.
2. The window to the whole screen; clear.
3. `saveDisk.read('SYSTEMBOOT')` (with or without a screen). If it gives 0 (the file is there:
   the disk in the drive is a game disk), back to the saved-game menu (step 1 there), ONERR
   staying the catalog (so a later bad quoted file name goes to step 4 here). Otherwise (any
   other number) on to step 4: the original's error, caught by its ONERR.
4. ONERR becomes the saved-game menu. Clear.
5. `saveDisk.catalogSlots()` (every slot of the catalog, in use, deleted or empty: `input.md`;
   a slot G has deleted is listed as `<NOT IN USE>`, as the original lists it). If it gives a
   number (an error), back to the saved-game menu. Otherwise, a list of slots:
6. **`catalogListing`** with `ctx.screen` (absent headless) and that list
   (`docs/rules/input.md`, "`catalogListing(sc, entries)`": its header, lines and waits
   `{ kind: 'key', screen: 'catalog' }` before each 19th, 37th, … line listed).
7. `cr()` (line 2040's PRINT).
8. Press space with the label `'catalog'`, **at the cursor** (no `vtab` or `htab` before it: the
   text goes on the line below the listing's last, as the carriage returns left it, scrolling the
   window if they put the cursor at its foot): `{ kind: 'key', screen: 'catalog' }`.
9. Clear. Back to the saved-game menu.

### RECALL SAVE GAME: the file name (lines 150–151, 9902–9904, 9915)

1. Clear. Row 7, column 3, `print('SAVED GAME FILENAME ')` (with its trailing space; line not
   ended). The video is normal here (no call: the saved-game menu's items end with `normal()`),
   so `inputString` echoes in normal video.
2. **`inputString(sc, prompt, onerr)`** (`docs/rules/input.md`, "`inputString(sc, prompt,
   onerr)`: INPUT A$"), called with `ctx.screen` (undefined headless), the prompt
   `'SAVED GAME FILENAME'`, and `onerr` true when ONERR is anything but none, false when none (a
   first RECALL with no catalog before it: false). It gives an `InputResult`, `{ value: string }`
   or `{ error: 254 }`; its question mark and its `'text'` waits are input.md's.
   - **`{ error: 254 }`** (only possible with `onerr` true, a bad quoted response): go where
     ONERR points, ONERR unchanged: the disk error, the saved-game menu (from its step 1), or the
     catalog from its step 4.
   - **A value**: the name N, exactly as returned (it may be empty, or hold small letters or
     spaces).
3. ONERR becomes the disk error.
4. **The files**, p = 1, 2, 3 in turn: `saveDisk.load(N + '.D' + p)` (so `OLDGAME.D1`). If it
   gives a number, stop: the disk error (below), with the pages loaded so far left in the state
   block, and the later files not asked for. If it gives bytes, they are copied whole into the
   state block at $D000, $E000 and $F000 for p = 1, 2 and 3 (`StateBlock.load`, `start.md`'s
   "Copying a file": all the bytes, at once, however many; so a D1 or D2 longer than 4,096 bytes
   runs on into the next page, which the next file then overwrites). A file that would run past
   $FFFF makes `StateBlock.load` throw a `RangeError` before writing any of it: that is not caught
   (not by ONERR). This is not `recall`. With or without a screen.
5. State byte 56469 ($DC95) set to 0, then state byte 56499 ($DCB3) set to 0 (line 9915: the
   original copies MZ and SU; entries 13 and 18). Nothing else is written to the state block
   (not WL.INIT: line 9910 is skipped for a recalled game, and the driver's tables stay the
   scenario's).
6. Offered only: the Whitestone question (below), then on.
7. `poke(9, 4)` (line 151).
8. The window to the whole screen (line 151).
9. Clear (line 164), then clear again (line 200).
10. Return 4.

(The original's line 160 asks for the backside of the game disk here, and line 165 reads
SYSTEMBOOT: neither is in the remake.)

### The Whitestone question (the remake's, offered only)

Not offered, this screen does not exist and step 6 above does nothing. Offered, it is shown
with its waits whether or not `setWhitestoneComputer` is given; only step 5 depends on that.

1. The second frame. W = 0.
2. Row 9, column 5, `print('WHITESTONE  ')` (two spaces after), `inverse()` if W is 0,
   `print('HUMAN')`, `normal()`, `print('  ')`, `inverse()` if W is 1, `print('COMPUTER')`,
   `cr()`, `normal()` (the carriage return in whichever video COMPUTER had).
3. Row 11, column 7, `print('PRESS <SPACE> OR CURSOR KEYS')` (line not ended).
4. **The wait**: `{ kind: 'menu', title: 'WHITESTONE', options: ['HUMAN', 'COMPUTER'], selected: W }`
   - **Space**: on to step 5.
   - **← (8), → (21), J (74) or K (75)**: W becomes 1 − W; back to step 2.
   - **Any other key**: back to step 2 as well, W unchanged (the line and the prompt are drawn
     again, the same text over itself, and the wait yielded again). This is the remake's own
     screen (its loop redraws before every wait); it differs from NEW OR SAVED GAME, which
     reprints only the prompt.
5. `ctx.setWhitestoneComputer(W is 1)`, when the callback is given.

### DISK ERROR (lines 600–610)

Reached from a file that is not on the save disk (a number from `saveDisk.load`), or from
`inputString`'s error 254 while ONERR is the disk error.

1. Clear.
2. Row 7, column 3, `inverse()`, `print('DISK ERROR')`, `cr()`.
3. Row 9, column 3, `print('IS THE SSI SAVED GAME DISK')`, `cr()` (still in inverse).
4. Row 11, column 3, `print('IN THE DRIVE?')`, `cr()`.
5. `normal()`.
6. Row 13, column 3, press space with the label `'disk error'`:
   `{ kind: 'key', screen: 'disk error' }`.
7. Clear (line 90); NG is 1, so the disk prompt (above) and the saved-game menu again. ONERR stays
   the disk error.

(The original's line 600 has a branch for NG 0, a game disk error, which the remake never
takes.)

## The waits, in all

Each is a new object at every yield; fields in the order given.

| Where | Wait |
|---|---|
| NEW OR SAVED GAME | `{ kind: 'menu', title: 'NEW OR SAVED GAME', options: ['NEW GAME', 'SAVED GAME'], selected: NG }` |
| The options | `{ kind: 'menu', title: 'OPTIONS', options: <nine or ten>, selected: SI }` |
| The disk prompt | `{ kind: 'key', screen: 'insert saved game disk' }` |
| The saved-game menu | `{ kind: 'menu', title: 'SAVED GAME', options: ['CATALOG DISK', 'RECALL SAVE GAME', 'EXIT'], selected: K }` |
| The catalog's listing | `catalogListing`'s `{ kind: 'key', screen: 'catalog' }` (input.md) |
| After the catalog | `{ kind: 'key', screen: 'catalog' }` |
| The file name | `inputString`'s `{ kind: 'text', prompt: 'SAVED GAME FILENAME', typed: … }` (input.md) |
| The Whitestone question (offered) | `{ kind: 'menu', title: 'WHITESTONE', options: ['HUMAN', 'COMPUTER'], selected: W }` |
| DISK ERROR | `{ kind: 'key', screen: 'disk error' }` |

None polls. No `side`, `unit`, `at`, `prompt` (on a menu or key wait) or `animate` anywhere.

## Pauses

Only the highlight's two, `delay(20, 'applesoft', 2050)` (2050 cycles a pass, U's measured
figure), at each move of the options' highlight; none anywhere else (no `work`). Headless they
are skipped with the rest of the screen.

## The calls to the foundations, in order

| When | Call | Arguments |
|---|---|---|
| The start, with a screen | `recall` | `files('WL.SHP')`, 38656 |
| A new game | `loadGameData` | `ctx.state`, `ctx.files`, SC is 0 |
| A new game, with a screen | `recall` | `files('scenario/WL.INIT')`, 2816 |
| A new game | `chooseStrategy` | `ctx.state`, SC is 0, `ctx.rnd` |
| A new game | `applyOptions` | `ctx.state`, the options as section 4 |

(`recall` with `ctx.state` and `ctx.screen`.) Each file is asked for just before its call.
`inputString` and `catalogListing` (input.md) are called as above; the save disk's `read`,
`catalogSlots` and `load` are `ctx.saveDisk`'s (or `NO_DISK`'s).

## What U leaves

### The state block

- **A new game:** what `loadGameData`, `chooseStrategy` and `applyOptions` write (start.md), in
  that order, over boot's block as Y, Z and U left it. With a screen, $FCA7 is 39 from U's
  boxes, which SCEN.DAT then overwrites (a scenario) or leaves (a campaign: WL.* stop at $FB17).
- **A recalled game:** NAME.D1–D3 at $D000, $E000, $F000, then 56469 = 0 and 56499 = 0; with
  the Whitestone question's second frame (offered, with a screen), $FCA7 = 39 after that.
- **Headless**, U writes $FCA7 nowhere (no `drawBox` in place of its boxes): only the calls and
  writes above.
- Nothing else: none of U's variables.

### Main memory, with a screen

The screen calls' own writes (the text page, the hi-res page, the cursor, the window, the video
flags, 901–905 from the boxes; `screen.md`), and:

| Bytes | Written by |
|---|---|
| $9700–$A6FF | WL.SHP (the start) |
| 823, 853 | 1, 5 (the start) |
| 32–35 | the window (the start, the second frame, EXIT, CATALOG DISK, the recall's end) |
| 3225, 801, 798, 837, 843 | 1, 0, 0, 255, 255 (the start) |
| $0B00–$0D7F | the scenario disk's WL.INIT (a new game) |
| $09 | 17 (a new game), 4 (a recall) |
| $07F8 | halved at each key `inputString` reads (input.md) |
| 36 | CH, by `catalogListing`'s `poke` (input.md) |

Nothing else: not 9000, 9030 (U does not read them), not U's variables, not the polls.

### Headless

The same waits in the same order, the same draw, the same calls to `loadGameData`,
`chooseStrategy`, `applyOptions`, `setWhitestoneComputer`, the save disk's `read`, `catalogSlots`
and `load`, and the same state block writes (but $FCA7). Every screen action, pause and main-memory
write is skipped; neither `recall` is made and WL.SHP and WL.INIT are not asked for.

## Where the remake differs from the original

- No RND is drawn at U's waits (the original draws it on every pass of its key loop).
- No prompts for the game disk or its back side (U's lines 14–15, 160, 400, 500); U's own
  saved-game disk screens are kept.
- Only counting loops are timed (U's highlight pause).
- 56469 and 56499 are written 0 by `chooseStrategy`.
- SU and MZ (Z's flags, main memory 9000 and 9030) are taken as 0: the highlight's pause is
  always 20 passes, and a recalled game gets 0 in 56469 and 56499.
- The recall's INSERT BACKSIDE prompt and both paths' SYSTEMBOOT check are left out.
- The new game's disk-error path (NG 0) is not modelled: a missing file throws.
