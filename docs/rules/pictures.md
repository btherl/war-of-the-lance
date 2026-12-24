# The news pictures: AP's animation (CALL 17000)

The news screen (module P) and the quest screens (module W) show a small picture in the top
right panel. The pictures are drawn by AP, a short machine-code routine loaded at 17000
($4268), from picture files P0–P12 loaded at 18000 ($4650). A picture is a header and one or
more frames; each frame is run-length coded and is stored into the hi-res screen (the first
frame) or XORed into it (the others). P starts a picture with CALL 17009 and draws a frame
with each CALL 17000; it calls 17000 again each time round its key loop, so the picture
animates while P waits.

This doc states what the remake does (`src/rules/screen/pictures.ts`, checked against AP in the
emulator by `src/rewrite/pictures.original.test.ts`; `AnimationApi` and `AnimationFactory` are in
`src/engine/api.ts`): every byte of main memory, the hi-res screen, the pauses and
`animationSteps`. It follows `docs/rules/reading.md`. The screen it draws on is
`docs/rules/screen.md`; this doc does not restate it. Citations are AP's addresses.

## What it touches, and what it doesn't

- **Only the screen.** `AnimationFactory` is called with a screen (`ScreenApi`) and gives an
  `AnimationApi` with two methods, `init(entry)` and `step()`. Both work only through that
  screen: its `ram`, `peek`, `poke`, `delay` and `animationSteps`. Nothing else: no module
  context, no RND, no `rndKey`, no text, no box, no `say`, no fix asked, no wait.
- **No state of its own.** Every value AP keeps lives in main memory, inside AP's own code, at
  the addresses below, as in the original. The `AnimationApi` object holds nothing but its
  screen, and **making it reads and writes nothing** (not `ram`, not `animationSteps`). So a new
  object made on the same screen goes on exactly where the last one left off, and P and W each
  make a new one when they start (below, "What P and W do with it").
- **Read at each use, written at each change.** Every one of AP's variables (the table below,
  zero page included) is read from `ram` each time a step below uses it, and written to `ram`
  at once each time a step changes it; nothing is held in the code from one use to the next.
  The only values held are the ones the steps name as held: the code byte c, the run's byte v,
  the target address and the picture address in `init`. So a drawn byte that lands on one of
  AP's variables (only possible through a frame that runs far past its picture, or a line past
  191, below) changes that variable at once, and every later use sees the new value; a drawn
  byte that lands on AP's code or tables changes them as data only (the remake runs no 6502
  code; see the differences at the end). No picture of the game does either.
- **The state block** is never written in play. It could be reached only through `peek` and
  `poke` at $D000 or above (below, "Reads and writes"), which no picture does.
- **Throws.** `init` with any entry but 17003, 17006, 17009 and 17012 throws (with a
  TypeError). `step` never throws.
- There is no headless form: without a screen there is no `AnimationApi` (P and W make none).

## Where it lives in main memory

The loaders are the small modules (V1–V6) that run between two modules and load the next
one's files (`docs/rules/loader.md`; not part of this foundation).

| Addresses | What | Loaded by |
|---|---|---|
| $4268–$4607 (17000–17927) | AP, 928 bytes: its entries, variables, tables and code | the loader before P; W itself at its start |
| $4650– (18000) | the picture: P*n*, 768 or 1,024 bytes | the loader before P (P followed by the byte UN, $DB4A, in decimal); W itself |
| $4A50– | a second picture slot, used by entries 17006 and 17012 | nothing in the game: whatever main memory holds there |

Loading the files is the loaders' and W's work (`docs/disk-analysis.md`, the memory map and
the file list), not AP's. AP reads everything from main memory as it is when called.

### AP's variables

All in main memory. "Word" means two bytes, low byte first. The delay factor, the durations,
the frames and their codes are the picture's (below, "The picture format"); "the stream" is
where the next frame's codes start in the picture.

| Address | Name here | What it holds |
|---|---|---|
| $00/$01 (word) | the data pointer | the address of the next byte of the frame data |
| $04/$05 (word) | the line address | the address of the picture's first byte on the current hi-res line |
| $06/$07 (word) | the product | the last frame's duration times the delay factor |
| $3C/$3D (word) | the picture address | the picture's address, copied from $4605/$4606 |
| $427A–$429C | the header | the picture's first 35 bytes, copied by `init` |
| $429D | the frame | the number of the frame to draw next, from 0 |
| $429E | the duration | the frame's duration, read from the header |
| $429F | the column | the picture's left byte column (copied from $42A2 at each corner) |
| $42A0 | the line | the current hi-res line, 0–255 |
| $42A1 | the byte | the byte within the current row, from 0 |
| $42A2 | the left | the picture's left byte column, set by `init` |
| $42A3 | the top | the picture's top hi-res line, set by `init` |
| $4371 | the run's byte | the byte a run repeats (an operand inside AP's code) |
| $43AB | the count | the bytes left in the current run or literal |
| $43AE/$43AF (word) | the stream | where the next frame's data starts |
| $43CD | the opcode | $91 (store) for the first frame, $51 (XOR) for the others |
| $4444 | the page | added to each line address's high byte; always 0 |
| $4485–$4544 | the low table | the low byte of each hi-res line's address, lines 0–191 |
| $4545–$4604 | the high table | the high byte of each hi-res line's address, lines 0–191 |
| $4605/$4606 (word) | the data address | the picture's address, set by `init` |

The two tables are part of AP's file, never written. As loaded they hold hi-res page 1's line
addresses: line y starts at $2000 + 1,024 × (y modulo 8) + 128 × ((y ÷ 8, rounded down) modulo
8) + 40 × (y ÷ 64, rounded down). The code reads them from main memory, whatever they hold, and
for a line past 191 the reads go on past the tables' ends: the low byte, at $4485 + line, comes
from the high table (never past $4584); the high byte, at $4545 + line, comes from $4605
onward: first the data address ($4605/$4606), then $4607 (AP's last byte), then $4608–$4644,
which AP's file does not reach. Whatever those bytes hold decides the page such a line lands
on.

## The picture format

A picture starts with a **header of 35 bytes**, offsets 0–34:

| Offset | Meaning | In every picture P0–P12 |
|---|---|---|
| 0 | the delay factor | 1 |
| 1 | the width: bytes in each row of the picture | 11 |
| 2 | not used by AP (the height in lines) | 88 |
| 3–34 | the frame durations: the duration of frame 0 at offset 3, frame 1 at offset 4, and so on; a 0 ends the list | 1, then 0 (P7: 1, 1, then 0) |

The bytes after the 0 that ends the durations are never read as durations (they are 1 in the
files).

The **frames** follow, from offset 35 (35 = $23), one after the other with no gap: frame 0's
data, then frame 1's, and so on. A frame is a sequence of codes, read one byte at a time:

| Code byte c | Meaning | Bytes it takes in the data |
|---|---|---|
| 0 | the end of the frame | 1 |
| 1–127 | **literal**: the next c bytes, each drawn once, in order | 1 + c |
| 128–255 | **run**: the next byte, drawn c − 128 times; c = 128 draws it **256** times | 2 |

"Drawn" means put into the next position of the picture: frame 0 stores the byte there, every
later frame XORs it with the byte already there. Positions go along a row, then down: the
picture's top row is bytes left to left + width − 1 of hi-res line top; after the row's last
byte comes the next line's first byte. Nothing marks the rows in the data:

- **Runs and literals cross rows freely.** The row ends when as many bytes as the width have been
  drawn on it, wherever that falls in a code.
- **Nothing stops at the picture's height.** A frame that draws more than width × height bytes
  goes on down the screen, line by line, through line 255 (the line count is a byte, so after
  255 it is line 0 again).
- **The end of a frame** is only its 0 code. The frame need not end at a row's end: the next frame
  starts again at the top-left corner whatever position the last byte reached.
- In P0–P12 every frame draws exactly 968 bytes (11 × 88), so each fills the picture once.

After the last frame (the frame whose duration is the 0 that ends the list) the picture goes
back to frame 0, stored again (below, `step()`, the restart). So a picture of one frame is
drawn, then a step draws nothing, then it is drawn again, and so on; P7, of two frames, draws
frame 0, then frame 1 XORed over it, then nothing, then frame 0 again.

## The helpers

These are the parts of `init` and `step` that recur. Each writes only what it says.

### The line address (AP $4439), for a column x and a line y

1. Add x to the low table's byte for line y (the byte at $4485 + y in main memory). If the sum is
   256 or more, take 256 off it and note a carry of 1; otherwise the carry is 0. Write the sum
   to $04.
2. Write to $05: the high table's byte for line y (at $4545 + y), plus the page byte ($4444),
   plus the carry, modulo 256.

### To the corner (AP $43EF)

1. Write the top ($42A3) to the line ($42A0), and the left ($42A2) to the column ($429F).
2. The line address for column left and line top.
3. Write 0 to the byte ($42A1).

### The next data byte (AP $43B5)

The data pointer ($00/$01) goes up by 1, modulo 65,536 (a carry from $00 into $01).

### Drawing one byte v (AP $43CA)

Each read here is of `ram` at that moment (above, "Read at each use").

1. The target is the line address ($04/$05) plus the byte ($42A1), modulo 65,536.
2. If the opcode ($43CD) is $91, `poke` the target with v. Otherwise `poke` it with v XOR the
   target's `peek`.
3. The byte goes up by 1, modulo 256.
4. If the byte now equals the width (header offset 1, $427B), the row is done: the line goes up
   by 1, modulo 256; the line address for the column ($429F) and the new line; 0 to the byte.
   Otherwise nothing more. (With a width of 0 the byte reaches 0 again only after 256 bytes, so
   the row is 256 bytes long.)

### The restart (AP $42EA)

1. Write 0 to the frame ($429D).
2. Write $91 to the opcode ($43CD).
3. Write the picture address ($3C/$3D) plus 35, modulo 65,536, to the data pointer ($00/$01) and
   to the stream ($43AE/$43AF).
4. Write 0 to the page ($4444).

### Saving the stream (AP $438C)

Write the data pointer ($00/$01) to the stream ($43AE/$43AF).

## `init(entry)` (CALL 17003, 17006, 17009, 17012)

The entry picks the picture's slot and its corner:

| Entry | AP's entry | Picture address | Left (byte column) | Top (hi-res line) |
|---|---|---|---|---|
| 17003 | $426B → $42A4 | $4650 | 3 | 24 |
| 17006 | $426E → $42BF | $4A50 | 3 | 64 |
| 17009 | $4271 → $42AA | $4650 | 27 | 8 |
| 17012 | $4274 → $42C5 | $4A50 | 27 | 48 |

The entry must be one of the four numbers exactly (17009.0 is 17009); any other value
throws, before anything is read or written. The kind of error does not matter (it is a TypeError;
nothing compares it). P and W only ever pass 17009. (The original has a fifth
entry, 17015, with the corner in the caller's registers; the remake has none.)

`init` does, in order:

1. Write the picture address to $3C/$3D and to $4605/$4606.
2. Write the left to $42A2 and the top to $42A3.
3. Copy the header: for each offset i from 34 down to 0, the `peek` of the picture address plus
   i, written to $427A + i.
4. The restart (above).

That is all: `init` draws nothing, does not pause, and leaves `animationSteps` alone. The
duration, the column, the line, the byte, the count, the run's byte, $04/$05 and $06/$07 keep
what they held (the frame is 0, from the restart).

## `step()` (CALL 17000)

Each step draws one frame and pauses once, or (after the last frame) draws nothing and goes
back to frame 0. It reads everything from main memory, so it works the same whether or not
`init` was called on this object. In order:

1. `animationSteps` on the screen goes up by 1. Every call of `step` counts, the restart's
   (which draws nothing) included, so in P it is not the number of frames drawn.
2. Copy the data address ($4605/$4606) to the picture address ($3C/$3D).
3. Copy the stream ($43AE/$43AF) to the data pointer ($00/$01).
4. To the corner.
5. Read the duration: the byte at $427D + the frame ($429D), in main memory (the header's offset
   3 + frame; for a frame of 32 or more this reads past the header, into AP's variables, whatever
   is there). Write it to the duration ($429E).
6. **If the duration is 0** (the restart): the restart (above), then saving the stream, and the
   step ends. Nothing is drawn and there is no pause.
7. Otherwise, read the code byte c: the `peek` of the data pointer.
   - **c is 0** (the end of the frame): go to step 8.
   - **c is 128 or more** (a run): write c − 128 to the count ($43AB). Then read the run's byte
     v, the `peek` of the data pointer plus 1 (modulo 65,536), and write it to $4371. v is held:
     every pass draws this v, even if a draw changes $4371. Then, again and again: draw v; the
     count ($43AB, read again) goes down by 1, modulo 256, written back; stop when the count read
     there is 0. (A count of 0 at the start goes to 255 after the first byte, so 256 bytes are
     drawn.) Then the next data byte, twice. Go back to step 7.
   - **c is 1–127** (a literal): write c to the count. The next data byte. Then, again and again:
     draw the `peek` of the data pointer (read afresh each pass); the next data byte; the count
     ($43AB, read again) goes down by 1, modulo 256, written back; stop when the count read there
     is 0. Go back to step 7.
8. The end of the frame, in this order:
   1. The frame goes up by 1, modulo 256.
   2. **The pause** (below).
   3. To the corner.
   4. The next data byte (past the 0).
   5. Write $51 to the opcode ($43CD).
   6. Saving the stream.

So at the pause the screen and main memory show the frame complete, the frame number already
counted on, the product written, and the line, column, byte, $04/$05, the data pointer (at the
0), the opcode and the stream as the last drawn byte and the last code left them.

### The pause (AP $4404, $4448, $4418)

1. The product is the duration ($429E) times the delay factor ($427A), a whole number 0–65,025.
   Write its low byte to $06 and its high byte to $07.
2. Call the screen's `delay` with n = k × 3,360 and the kind `'machine'`, and no third argument,
   where k is the low byte of the product ($06), or 256 when that byte is 0. (AP's loop: 21
   passes of k passes of a 160-pass DEY loop; 21 × 160 = 3,360.) The high byte plays no part.

One pause for every step whose duration is not 0, even for a frame whose first code is 0 and
which so draws nothing; none for the restart. In P0–P12 the factor and the durations are
all 1, so every pause is `delay(3360, 'machine')`, which the screen reports as 16,926 cycles
(`docs/rules/screen.md`, "Pauses").

## Reads and writes, in all

- **Reads of the picture** (the header in `init`, the code and data bytes) and of the byte under
  an XOR are the screen's `peek`, at an address taken modulo 65,536. So an address at $C000–$CFFF
  reads 0 and one at $D000 or above reads the state block, as `peek` does. In play every address
  is inside the picture or the hi-res area.
- **The drawn bytes** are the screen's `poke`, so an address at $D000 or above would set the state
  block's byte and one at $C000–$CFFF would be lost. In play every target is on hi-res page 1.
- **AP's variables and tables** are read and written in `ram` directly (the addresses are all
  below $C000).
- **Main memory written**, in all: $00, $01, $04, $05, $06, $07, $3C, $3D; $427A–$42A3 (the
  header and the variables above; $42A2/$42A3 by `init` only); $4371, $43AB, $43AE, $43AF, $43CD,
  $4444, $4605, $4606; and the drawn bytes. Nothing else: not the stack page, not the bytes
  inside AP's code that the original changes as it runs.
- Whole numbers only: every byte written is 0–255.

## What P and W do with it

This is how the callers use `AnimationApi`; the details of their screens are their own docs'.

- **P** (`src/rules/frame/messages.ts`; AP and the picture loaded at 17000 and 18000 by the
  loader before P starts). With a screen, P makes its `AnimationApi` when it starts. After the
  frame, the two panels and the title (P L599C), it calls `init(17009)` then `step()` once, so
  the picture is drawn with its pause, then prints the date. It does so with `afterNews` too.
  Then **every** space wait of P is yielded with an `animate` field: a function that calls
  `step()`, then the screen's `delay(500)` (one argument: P L573F's compiled loop). After each key,
  whatever the key, P calls that function **once** (the original's loop reads the key, steps the
  picture, then tests for space), then goes on if the key was space or yields the same wait
  again. So the module itself makes one step per key. A UI may call `animate` again and again
  while it waits, as the original steps while no key is down. Without a screen P makes no
  `AnimationApi` and its waits have no `animate` field.
- **W** (`src/rules/quests/quests.ts`). At its start W writes AP into main memory at 17000 and
  the picture P2 at 18000 (byte by byte into `ram`), then for its quest screen calls
  `init(17009)` and `step()` once. Later pictures (P4, P5, P6) are each written at 18000 the
  same way, then `init(17009)` and `step()` once. W's waits carry no `animate` and W never steps
  while waiting: its pictures do not animate. Without a screen W does none of this.
- Every picture of P0–P12 but P7 has one frame, so in P the step after a key is a restart (nothing
  drawn, no pause) or a redraw of frame 0 with its pause, by turns; in P7 it cycles through
  frame 0, frame 1 and the restart.

## A worked example: P2 at 17009

AP and P2 loaded; header 1, 11, 88, 1, 0, …

1. `init(17009)`: $3C/$3D and $4605/$4606 = $4650; left 27, top 8; the header copied to
   $427A–$429C; the frame 0, the opcode $91; the data pointer and the stream $4673 ($4650 + 35);
   the page 0.
2. `step()`: `animationSteps` + 1; the duration is the header's offset 3, 1. Frame 0's codes store
   968 bytes into byte columns 27–37 of lines 8–95, 11 to a line. At its 0: the frame becomes 1,
   the product is 1 ($06 = 1, $07 = 0), `delay(3360, 'machine')`; to the corner (the line 8, the
   column 27, $04/$05 the address of byte 27 of line 8, the byte 0); the data pointer past the 0;
   the opcode $51; the stream saved.
3. `step()`: `animationSteps` + 1; to the corner; the duration is offset 4, 0: the restart (the
   frame 0, the opcode $91, the data pointer and the stream $4673, the page 0). Nothing drawn, no
   pause.
4. `step()`: as step 2, and the screen ends as it was (the frame is stored over itself).

## Where the remake differs from the original

The original's AP also writes bytes inside its own code and the stack page, which the remake does
not; it runs no 6502 code, so a drawn byte that lands on AP's code does not change what runs; it
reads 0 at $C000–$CFFF; and it has a fifth entry (17015), which the remake lacks. No module calls
17015, and no picture of the game reaches $C000 or draws outside the hi-res page.
