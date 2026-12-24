# The title screen and the accelerator menu (modules Y and Z)

Modules Y and Z are compiled BASIC on the scenario disk (disk 1, files `Y` and `Z`, each
loaded at $4000). HELLO's loader runs Y, Y hands over to Z, and Z to the opening menu, module
U. Y is SSI's title screen; Z asks which speed-up board the computer has. Neither touches the
game's rules: what they leave behind is a few bytes of memory and the screen.

This doc states what the remake does in each, key for key (the state block, the screen, the RND
draws and the waits). Citations are the original's addresses (its line labels, `L` and the
address). "Where the remake differs from the original" at the end lists the differences.

## Common to both

- **Module numbers.** Y is module 25 (`Module.Title`) and Z module 26 (`Module.Setup`). Each
  is a `ModuleStart`; neither uses its `entry` argument. Y ends by returning 26, Z by
  returning 21 (`Module.Opening`). The original also stores the next module's number in zero
  page $09 for its loader (Y at L47AB, Z at L4601); the engine does not: the module's return
  value is the next module, and nothing writes $09.
- **What comes before.** Neither module sets up the screen before it draws, beyond what is
  stated below: Y draws on the screen as the game's boot leaves it (the text window the whole
  screen, normal video, the hi-res and text pages clear, the hi-res screen showing), and
  between Y and Z the driver does the loader's clearing of the screen. That is the driver's
  work, not the module's.
- **Text mode.** Neither module switches between the text page and the hi-res screen: the
  screen's `textMode` is false when Y starts (as the boot leaves it) and stays false through
  both.
- **Without a screen.** When `ctx.screen` is absent (games run headless), every screen action
  below is skipped, and so are the writes into main memory (bytes 9000 and 9030, the window's
  bytes 32–35 and byte 0: main memory is the screen's). Nothing stands in for them: no copy of
  the window or of those bytes is kept anywhere, and the state block's $FCA7 (the box
  routine's side effect, below) is left as it was, since it is written only by `boxAt` on the
  screen. Nothing calls `drawBox` from `context.ts`. What remains without a screen: the same
  waits in the same order, Y's one RND draw, and Z's change to the state block for choice (1),
  which is made with or without a screen, on `ctx.state`.

### The screen actions, and the calls that make them

Each screen action below is one `ScreenApi` call, and only that call:

| Action in this doc | Call |
|---|---|
| column n (counting from 1, BASIC's HTAB) | `htab(n)` |
| row n (counting from 1, BASIC's VTAB) | `vtab(n)` |
| print a text, the line not ended | `print(text)` |
| print a text and end the line | `print(text)`, then `cr()` |
| a carriage return alone | `cr()` |
| inverse video, normal video | `inverse()`, `normal()` |
| home (the text window cleared on the text page, the cursor to its top left) | `home()` |
| the window cleared (on the hi-res screen) | `call(3528)` |
| a box from (left, top) to (right, bottom), in columns and rows counting from 0 | `boxAt(left, top, right, bottom)` |
| main memory byte a set to v | `poke(a, v)` |

- **The window cleared** is always `call(3528)`, not `clearWindow()`, so that the screen's
  `clears` count rises once each time (it is not compared,
  and `home()` does not count). In the original, every such clear follows a home: both are
  always done together, home first.
- **A box** is always `boxAt`, and never pokes of 902–905 with `call(3552)` or `box()`, nor
  `drawBox`. `boxAt` draws the box on the hi-res screen only (not on the text page), in the
  video mode set at the time, and moves no cursor (zero page $24, $25, $28, $29 and $32 are
  untouched). What it leaves, which the module need not and must not write itself: main memory
  902–905 hold the box's left column, right column, top row and bottom row (in the order
  left, right, top, bottom), 901 ($0385) the row its side loop ended on (the bottom row, for
  every box here taller than one row), and the state block's $FCA7 the box's right column.
  (The original stores 902, 904, 903, 905 in that order, then calls the box routine at 3552,
  L4472–L44B9 and the like; `boxAt` is that.)

### Other common points

- **No pauses, no messages.** Neither module has a counting loop or any other pause (no
  `delay`, no `work`), calls `mark`, `say`, `files`, `rndKey` or any fix: there are no fix
  ids for Y or Z in `src/engine/fixes.ts`, and neither has a stray read.
- **Key codes.** The engine passes each key as its ASCII code without bit 7 (space is 32,
  the digit 1 is 49). The original reads the keyboard and takes 128 off, which is the same.
  Both modules clear the keyboard's strobe before they wait and after each key; the engine
  has nothing to do for that.
- **Errors.** Each module sets an error handler (Y at L446D to its title text L4506, and at
  L4686 to L471C; Z at L4348 to its start). The engine has no errors there; nothing to do.

### RND while waiting

Both modules' key loops draw RND on every pass while no key is down: Y once a pass (L44BF),
Z six times a pass (L4624, each value scaled to 0–254 and stored into main memory 861–866,
which nothing reads). **The remake's modules draw nothing for these loops and write nothing
into 861–866**, a difference from the original. The driver stands for them: in a classic game
with `GameOptions.humanTiming` it draws RND for the player's think time after each key
(`rndPassesPerSecond` in `src/engine/game.ts`: 220 a second for Y's wait, 139 for both of Z's),
and in comparison mode it draws none. So neither module calls `pollRnd` or `rndPoll`; the only
draw either module makes is Y's one, below.

## Module Y: the title screen

### What it draws, in order

1. A box from column 0, row 0 to column 39, row 23 (the frame round the screen; L4472–L44B9).
2. The title text (from L4506). Each line is placed with the column first, then the row, and
   is printed with its line ended, except the last, which is described after the table. All of
   it is in normal video.

| Order | Column | Row | Text |
|---|---|---|---|
| a | 7 | 3 | `STRATEGIC SIMULATIONS INC.` |
| b | 15 | 5 | `PRESENTS...` |
| c | – | – | a box from column 8, row 6 to column 27, row 10 |
| d | 11 | 9 | `WAR OF THE LANCE` |
| e | – | – | normal video (it is normal already; the call is made all the same) |
| f | 18 | 13 | `BY` |
| g | 5 | 15 | `DAVID LANDREY & CHUCK KROEGEL` |
| h | 2 | 17 | `(C) 1989 TSR, INC, ALL RIGHTS RESERVED` |
| i | 3 | 18 | `(C) 1989 STRATEGIC SIMULATIONS, INC.` |
| j | 14 | 20 | `VERSION 1.0` |

(Columns and rows in the table count from 1, as `htab` and `vtab` take them; the boxes'
count from 0.)

3. The prompt: column 7, row 22, then `PRESS ` (with its trailing space) printed in normal
   video with the line not ended; inverse video; `<SPACE>`, line not ended; normal video;
   ` TO CONTINUE` (with its leading space), line not ended; and then a carriage return alone.

   The carriage return is the engine's, not the original's: the original's line L4659 leaves
   the line open, so its cursor stays after the text (column 32 of row 22, counting from 1,
   seen in the emulator: CH = 31, CV = 21), where the engine's goes to column 1 of row 23
   (CH = 0, CV = 22). Nothing on either screen shows the difference (no cursor is drawn, and
   the next screen action after the wait is a home), but zero page $24, $25 and the base
   address $28, $29 differ during the wait. The remake does the carriage return.

### The wait

Y then waits (L466B) with

| Field | Value |
|---|---|
| `kind` | `'space'` |
| `screen` | `'title'` |

(those two fields only, in that order). Any key but space (32) is ignored: the same wait is
yielded again, with nothing drawn on the screen and nothing drawn from RND. Space goes on.

### After space

1. **One RND draw** (`ctx.rnd()`, an ordinary draw, made in comparison mode too). The
   original uses it to choose the documentation check's question, one of 20 (L46A2), and then
   reads that question's three DATA strings (L46B6–L4719); none of it is used again, so the
   value is not used and nothing is read or printed.
2. Home, then the window cleared (with the window still the whole screen, this clears the
   whole text page and the whole hi-res screen; L47AB).
3. Return 26 (module Z).

Y changes nothing in the state block itself; with a screen, its boxes leave $FCA7 at 27 (the
second box's right column) through `boxAt`, and main memory 901 at 10.

### The original's documentation check, and the crack

The original disk 1 asks a documentation check here: after space, one of 20 questions (chosen
by the draw above) naming a section of the manual and a word in it, typed in and compared
with the answer; a wrong answer asks the same question again, and the right one goes to Z.
The disk images the remake plays are the 1989 crack's (disk 1 repaired, as
`docs/disk-analysis.md` describes), whose Y jumps at L471C, before anything of the question is
printed, straight to the code that follows a right answer (L47AB, the home and the clearing
above). So the question is chosen (the RND draw) but **nothing about it is printed**: no
DOCUMENTATION CHECK heading, no question, no typed line. The remake plays the crack's Y: the
one draw kept, so the random numbers are those of both versions, and nothing else of the
check.

## Module Z: the accelerator menu

### What it draws, in order (L4320–L4444)

1. Home, then the window cleared.
2. Home, then the window cleared again (the frame's own clear, L46AB).
3. Four boxes, in this order (the frame U draws too):
   - column 0, row 0 to column 39, row 23;
   - column 0, row 4 to column 39, row 4 (the line under the title);
   - column 9, row 0 to column 9, row 4;
   - column 28, row 0 to column 28, row 4.
4. Row 3, then column 12, then `WAR OF THE LANCE` printed with the line **not** ended (L4790).
5. Main memory byte 9000 set to 0, then byte 9030 set to 0 (see "What Z leaves" below).
6. The text window, by four writes into zero page in this order: byte 32 (the window's left
   column) set to 1, byte 33 (its width) to 39, byte 34 (its top row) to 5, byte 35 (the row
   below its bottom) to 23. From here the window is columns 1–39 and rows 5–22 (counting from
   0).
7. Home, then the window cleared (the new window only).
8. The menu. Each line is placed with the row first, then the column, and is printed with
   its line ended. The column counts from the window's left edge, so column 3 puts the text
   in screen column 4 (counting from 1); `htab(3)` is all the module does.

| Order | Row | Column | Text |
|---|---|---|---|
| a | 7 | 3 | `(1) ACCELERATOR BOARD` |
| b | 9 | 3 | `(2) SPEED DEMON` |
| c | 11 | 3 | `(3) APPLE IIGS` |
| d | 13 | 3 | `(4) NO SPEED UP BOARD` |
| e | 16 | 3 | `PRESS KEYS (1-4)` |
| f | 19 | 3 | see below |

   Line f, in this order (L442B–L4444): row 19, column 3, **then** inverse video, then
   `NOTE:DEPRESS CAPS LOCK KEY` (no space after the colon) printed with its line ended (the
   carriage return in inverse video too), then normal video.

### The menu's wait

Z waits (L4447) with

| Field | Value |
|---|---|
| `kind` | `'key'` |
| `screen` | `'accelerator'` |
| `prompt` | `'Press 1 to 4'` |

(those three fields, in that order; the prompt is the project's own label, used by the
on-screen keypad and the monkey games, not text on the screen). The choice is the key's code
less 48; anything but 1–4 (keys 49–52) is ignored and the same wait is yielded again, with
nothing drawn.

### After the choice (L4470–L4623)

1. For choices 1, 2 and 3 (not 4): main memory byte 9000 set to 1.
2. By the choice:
   - **(1) ACCELERATOR BOARD:** the state block's byte at 55000 ($D6D8) is set to 77 (L449E).
     The original then reads it back through the language card, to see whether the language
     card can be written; it always can, so the question it would ask otherwise (ENTER SLOT#
     OF ACCELERATOR BOARD, L44C2–L451E) never comes. Nothing else.
   - **(2) SPEED DEMON:** the note (L4521–L45F0):
     1. home, then the window cleared;
     2. six lines, each placed with the row, then column 3, and printed with the line ended:

        | Row | Text |
        |---|---|
        | 7 | `NOTE: IF YOU HAVE AN OLDER SPEED` |
        | 8 | `DEMON WHICH DOES NOT HAVE DIP` |
        | 9 | `SWITCHES, THE GAME MAY SOMETIMES` |
        | 10 | `NOT WORK PROPERLY. CONTACT THE` |
        | 11 | `MCT COMPANY FOR AN UPDATED` |
        | 12 | `VERSION.` |

     3. in this order: inverse video, **then** row 14, column 3, then
        `PRESS <SPACE> TO CONTINUE` printed with the line ended (in inverse video), then
        normal video;
     4. a wait with `kind` `'space'` and `screen` `'speed demon'` (those two fields, in that
        order), yielded again for any key but space (32), with nothing drawn.
   - **(3) APPLE IIGS:** nothing here.
   - **(4) NO SPEED UP BOARD:** nothing here, and step 3 is skipped.
3. For choices 1, 2 and 3: byte 9000 set to 1 again (L45F5).
4. Home, then the window cleared (the window is still columns 1–39, rows 5–22; L4601).
5. Zero page byte 0 set to 0 (main memory).
6. Return 21 (module U).

Z makes no RND draws of its own (its key loops' draws are the driver's, above).

The order of the inverse and normal video calls against the row and column calls, as stated
for line f and the note's prompt, is the original's; with these calls nothing differs either
way, but follow it.

### What Z leaves

- **The text window** set at step 6: left 1, width 39, top 5, bottom 23 (zero page $20–$23).
  Z leaves it so for U.
- **Bytes 9000 and 9030** ($2328 and $2346). The original's later module U reads them as
  flags: 9000 a speed-up board, 9030 a joystick. Z sets both to 0 at step 5; it then sets
  9000 to 1 for choices 1–3, and leaves 9030 at 0 whatever the choice. Both bytes are inside
  hi-res page 1, on the top dot row of text row 14 (counting from 0), at columns 0 and 30, so
  the writes change the screen: setting 9000 to 0 blanks the top dots of the frame's left
  edge there, and setting it to 1 lights only the leftmost dot of that byte (bit 0, with the
  colour bit 7 off).
  - Column 0 is outside Z's window, so none of Z's later clears touches byte 9000: it keeps
    the value Z last set.
  - Column 30 is inside the window, so the later clears (step 7, the Speed Demon note's and
    the last) do reach byte 9030 and write 0 there, the value already there. Nothing has to
    be done to keep it: the clears and the step 5 write all leave it 0.
  This is the original's behaviour, kept (it is cosmetic: not a fix option).
- **The state block's byte at 55000 ($D6D8)** is 77 after choice (1), unchanged (0) after
  the others. It is U6 for slot 222 of the unit arrays (`docs/state-layout.md`); a new game's
  data (SCEN.DAT or WL.DAT at $D000) or a recalled game loads over it later, but the state
  block is compared after every key, so the change must be made, and only for choice (1).
- **$FCA7** in the state block: 28 after Z's boxes (the last box's right column), by
  `boxAt`, when there is a screen; and main memory 901 at 4.
- **Zero page byte 0** is 0.
- Nothing else: nothing into $09, nothing into 861–866, and nothing for Z's variables. With
  the core fixes off, later modules' stray reads read the engine's main memory, so the modules
  write only what is listed here and what the screen calls write.

## Core fixes off

With the core fixes off (`GameOptions.fixes.core` false), the later modules' stray reads read
the engine's main memory, and the driver keeps it as the original's loaders leave it: it loads
each module's file at $4000 before the module runs (Y's at the start of a game that begins at
the title, Z's after Y, U's after Z). That is the driver's work (`Game.fromBoot` and
`Game.play` in `src/engine/game.ts`), not Y's or Z's, and nothing in either module changes
with the fixes: they have no stray reads and no fix options.

## Checked

- The remake's Y and Z were run against the original's, loaded at $4000 and called on the
  headless //e from a save state at the opening menu, after every key: the hi-res screen, the
  text page, the state block, RNDSEED at each module's end and the next module all match,
  for space after other keys, each of the four choices, keys outside 1–4, and a key other
  than space at the Speed Demon note.
- Zero page at each wait and at each module's end was read from the original in the same way:
  the window, the inverse flag ($32, $FF: normal), $F3 (0) and 9000/9030 as above; the only
  difference from the engine is Y's cursor during its wait (above).

## Where the remake differs from the original

- **Y's closing carriage return.** The remake ends Y's prompt line with a carriage return, where
  the original leaves the line open (above, "The prompt"). Only zero page $24, $25, $28 and $29
  differ, during the wait.
- **RND while waiting.** Y and Z draw no RND at their key loops and Z writes nothing into
  861–866 (above, "RND while waiting"). The driver draws for the player's think time instead.
- **Zero page $09.** Neither module stores the next module's number there ("Common to both").
