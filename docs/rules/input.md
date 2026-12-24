# Typed input and the disk catalog (`inputString`, `catalogListing`)

Two helpers that only the Applesoft modules U (the opening menu) and G (the save menu) call:

- **`inputString`** is Applesoft's `INPUT A$`: the question mark, the //e's line input GETLN
  with DRAW.F's input hook drawing the cursor on the hi-res screen, then Applesoft's INLIN and
  INPUT's reading of the line. U's SAVED GAME FILENAME and G's SAVE FILENAME, DELETE FILE NAME
  and TYPE 'INIT' use it.
- **`catalogListing`** is RDOS's `& C AT` as U's and G's CATALOG DISK use it: a header, one
  line per slot of the catalog up to the first empty one (a deleted file's slot as `<NOT IN
  USE>`), and a pause after each 18 lines.

This doc states what the code does, byte for byte: the waits, the screen calls in their order, and
what each returns. It follows the original's code, and "Where the remake differs from the original"
at the end lists where it does otherwise. It follows `docs/rules/reading.md`, and every screen
action is one `ScreenApi` call, named as `docs/rules/screen.md` names it, whose rules are there and
not repeated here.

Citations are the original's addresses: the enhanced //e ROM's (Applesoft $D000–$F7FF, the
monitor $F800–$FFFF), DRAW.F's ($0D80–$1FFF) and RDOS's ($B100 on). Numbers are decimal unless
written with `$`. A character's code "with bit 7" is the code plus 128 (the screen's high-bit
characters: `A` is 193, a space 160, a carriage return 141).

## Common to both

- **Where they live.** `src/rules/frame/input.ts` (exporting `inputString` and the type
  `InputResult`) and `src/rules/frame/catalog.ts` (exporting `catalogListing`). They import only
  `ScreenApi` (`src/engine/api.ts`), `KeyWait` (`src/engine/rules/context.ts`) and, for the
  catalog, `CatalogEntry` (`src/engine/save/save-disk.ts`).
- **No module context.** Neither gets a `ModuleContext`: they are given the screen (or
  nothing) and their own arguments. They draw no RND and make no `rndKey` call, ask no fix,
  say nothing (`say`), make no `mark`, and report no pause (`delay`, `work`).
- **No polls.** Neither draws RND at its waits, in the classic game or in comparison mode (the
  original draws none either: GETLN's and RDOS's key reads are machine code, with no RND). The
  driver's think-time draws after each key are the driver's (`reading.md`, "Think time"): none
  for a `'text'` wait; for the catalog's `'key'` wait, the rate of the module that called it (U
  or G). The helpers do nothing for them.
- **The state block** is never written by either, nor read, except through the screen calls
  (the font, `drawChar`'s reads).
- **Keys.** Each wait is resumed with a key's code, as `reading.md`'s "Waits" says (ASCII
  without bit 7: RETURN 13, ← 8, → 21, Ctrl-X 24). Callers pass whole numbers 0–127 only; they
  never pass anything else. `inputString` takes the code's low seven bits (the code AND 127) and
  sets bit 7 (adds 128): the original's keyboard gives every key with bit 7 set. Small letters
  stay small letters (97–122, so 225–250 with bit 7): nothing converts them. `catalogListing`
  ignores the key it is resumed with: it computes nothing from it and keeps nothing of it.
- **Resumptions.** Both are generator functions (below), so the value of the first resumption,
  the one that starts them, is never seen (as for any generator); only a value resumed at one of
  their waits is a key.
- **Each wait is a new object**, made at the moment it is yielded and never changed afterwards;
  `typed` in it is a string, the line as it was at that moment.
- **Without a screen** (the screen argument undefined, the headless games): every screen call
  below is skipped, and so is the halving of $07F8 (below), which is a write into the screen's
  memory. The waits are the same, in the same order, with the same fields, and so are the
  results; the one thing that differs is the → key, below.

## `inputString(sc, prompt, onerr)`: INPUT A$

### Signature

`inputString` is an exported generator function (declared with `function*`: calling it does
nothing until it is first resumed, not even the question mark) with three parameters, in this
order:

| Parameter | Type | Meaning |
|---|---|---|
| `sc` | `ScreenApi` or undefined (a required parameter whose type allows undefined, not an optional one) | the screen |
| `prompt` | string, required | names the line for the UI, in every wait. It is not printed: the caller prints its own text first (for example `SAVE FILENAME `) |
| `onerr` | boolean, optional, **true** when not given (a default value) | whether the caller has an ONERR GOTO in effect. G never passes it; U passes whether its own ONERR line is set (U's doc) |

Its return type is a `Generator` whose yield type is `KeyWait`, whose return type is
`InputResult` and whose next type (the value it is resumed with) is a number. It is not a `Keys`
(`context.ts`), whose return type is a number.

`InputResult` is an exported type alias: the union of two object types, each with a single
field and nothing else:

| Object | Field | Type | When |
|---|---|---|---|
| a response | `value` | string | a good response (below) |
| an error | `error` | the literal type 254 (not `number`) | a bad response, which the caller's ONERR catches |

The objects returned have exactly that one field: a response object has no `error` key at all,
not even one set to undefined, since the callers tell them apart with the `in` operator (whether
the key `error` is in the object).

It returns `error` only when `onerr` is true; with `onerr` false a bad response prints
?REENTER and the whole INPUT starts again (below), so only a `value` is ever returned.

### What the original does

Applesoft's INPUT with no prompt string (L $DBB2 → $DBC4) prints a question mark (OUTQUES,
$DB5A), stores a comma at $01FF and calls INLIN ($D52C). INLIN sets GETLN's prompt character
to 128 and calls GETLN ($FD6A), which reads keys one at a time through RDCHAR ($FD35: it first
halves $07F8, then reads a key through the input hook, DRAW.F $1FBF, which draws the cursor
block, waits for the key and draws the character under the cursor back), echoes each, and
keeps the line at $0200. RETURN ends it. INLIN then keeps at most 239 characters, clears bit 7
of each, and INPUT reads the string out of the line ($DC2B on).

### Step by step

The remake keeps the line as its own: a count x of the characters stored (0–256), the
stored codes (in positions 0–255; with bit 7 set for every key, but a → can store a byte below
128, step 4), and `typed`, the line so far as a string (each stored code with bit 7 cleared,
that is the code AND 127, as one character). Nothing of the line is written into main memory.

1. **The question mark.** `outdo(63)` ($DB5A: `?` through OUTDO, so FLASH applies).
2. **A line starts** (GETLN $FD6A). The first time (at the start, and at each new INPUT after
   ?REENTER, step 7): `cout(128)` (GETLN prints its prompt
   character, 128, which draws and stores nothing); then x is 0 and `typed` is empty. A line
   started **again** (after ← at the start of a line, after Ctrl-X, after the 256th character)
   is: `cout(141)` (a carriage return, $FD67), then `cout(128)`, then x 0 and `typed` empty.
3. **A key is read** (RDCHAR $FD35 and the hook), each time in this order:
   1. with a screen, main memory $07F8 (2040) becomes its value shifted right one bit (halved,
      rounded down), written into the screen's `ram` directly ($FD28);
   2. `showCursor()` ($1FBF);
   3. **the wait**: `kind` `'text'`, `prompt` the prompt given, `typed` the line so far (an
      empty string at the line's start); the fields in that order;
   4. `hideCursor()` ($1FD4);
   5. the key c is the code resumed with, AND 127, then with bit 7 set (128 added).
4. **What the key does.** First, if c is 149 (→, Ctrl-U), c becomes the character under the
   cursor: `underCursor()`, the text page's byte at the cursor ($FD7C), **as it is**: nothing is
   added to it, so it can be below 128 (an inverse character is stored on the text page as 0–63).
   **Without a screen, 160** (a space). The tests below are made on c as it then is, whatever key
   gave it (a → over a character 136 acts as ←; a byte 13 is not RETURN, which is 141). c is
   stored at position x. Then:
   - **RETURN** (c is 141): `clearToEnd()` (GETLN's call at $FD8B of the monitor's CLREOL, $FC9C:
     the text page only, from the cursor to the window's right edge), then `cout(141)`. The line ends with its x
     characters (the RETURN is not one of them); go to step 5.
   - **Every other c** is first echoed: `cout(c)` ($FD47). Then:
     - **← (c is 136, Ctrl-H):** if x is 0, the line starts again (step 2, again). Otherwise x
       becomes x − 1, `typed` loses its last character, and the next key is read (step 3).
       Nothing is erased: the echo moved the cursor back on the text page (the monitor's
       backspace), and the character stays on both screens until something is typed over it.
     - **Ctrl-X (c is 152):** `cout(220)` (a backslash, $FD62), and the line starts again (step
       2, again).
     - **Any other c** (letters, digits, spaces, small letters, control characters, ESC,
       Ctrl-C, and a → that picked up any of these): if x is 248 or more, `cout(135)` (the bell,
       $FF3A, which draws and stores nothing). Then x becomes x + 1 and `typed` gains the
       character c AND 127 (c itself when a → picked up a byte below 128). If x is now below
       256, the next key is read (step 3). If x is now 256, the line is cancelled as Ctrl-X
       cancels it: `cout(220)`, and the line starts again (step 2, again).

   So the bell rings for the 249th to the 256th character of a line, and the 256th, echoed and
   rung, cancels the line. A control character's echo draws nothing and does not move the
   cursor (`cout` of 128–159 other than 136, 138 and 141 does nothing), but it is stored and
   counted. ESC and Ctrl-C are ordinary characters here (see the differences at the end). A c
   below 128 (from a →) is echoed all the same: `cout` stores it on the text page and moves the
   cursor, and draws nothing on the hi-res screen (`screen.md`, `cout`).

   **Inverse video.** The helper sets no video: it echoes in whatever video the caller left
   (U's and G's docs say which). In inverse video the echoes are stored on
   the text page as 0–63 (`screen.md`, `cout`), and a `hideCursor()` over a byte 0–31 (after a ←
   onto an echoed letter) throws, as `screen.md` says ("Where the screen throws"); the code
   here does the same through the screen, with nothing of its own.
5. **The line** (INLIN $D533–$D54A). Let n be x, or 239 when x is 239 or more. The line is the
   first n stored codes, each with bit 7 cleared (AND 127), followed by a 0. Positions below count
   from 0 in this line.
6. **The response** (INPUT's string item, $DC2B–$DCDE). Let i be 0.
   1. While the code at i is 32 (a space), i becomes i + 1.
   2. **Quoted:** if the code at i is 34 (`"`): look for the next 34 after position i, searching
      the whole line up to its final 0 (past any 0 before it: a key with code 0, Ctrl-@, gives
      a 0 in the line; see the differences at the end).
      - Found at position e: the value is the codes from i + 1 up to e − 1 (empty when e is i +
        1); i becomes e + 1.
      - Not found: the value is the codes from i + 1 up to the one before the final 0; i becomes
        the final 0's position.

      Then, while the code at i is 32, i becomes i + 1. If the code at i is now not 0, 44 (`,`)
      or 58 (`:`), the response is bad: **error 254**, step 7. (So `"OLDGAME"X` is bad, and
      `"OLDGAME" ` is good.)
   3. **Not quoted:** the value is the codes from i up to the first 0, 44 or 58 at or after i,
      not including it (empty when the code at i is one of them); i becomes that position.
      Spaces inside and at the end are kept. A 0 before the line's final one (from a key of
      code 0) ends the value here like the final 0, so nothing after it is read and no ?EXTRA
      IGNORED is printed.
   4. If the code at i is not 0 (a comma or a colon is there, with anything after it):
      `print('?EXTRA IGNORED')`, then `cr()` ($DCD7). The value is kept all the same.
   5. Return `value`: the string of the value's codes, one character each (codes 0–127; a small
      letter stays small).
7. **Error 254** ($DB87). If `onerr` is true, return `error` 254: nothing is printed. If
   `onerr` is false: `print('?REENTER')`, then `cr()` ($DB90), and the whole INPUT starts again
   from step 1, as many times as it takes: `outdo(63)`, then step 2 **as the first time**
   (`cout(128)` only, no `cout(141)`: the `cr()` after ?REENTER already began the row), x 0.

### The waits, in order

One `'text'` wait for each key, and nothing else: `kind` `'text'`, `prompt` the prompt as given,
`typed` the line so far. Every key is taken (none is ignored and none repeats a wait without
changing the line): each either ends the line, edits it, or starts it again. `typed` at each
wait is the string of the line's stored characters, so after ← it is one character shorter, and
after a new start it is empty.

### What it leaves

- **Main memory**, with a screen: what the screen calls above write (the cursor, the text page,
  the hi-res page, as `screen.md` says), and $07F8, halved once for every key read. Nothing else:
  not the line at $0200–$02FF, not $01FF, not GETLN's prompt byte $33, not Applesoft's zero page
  or the error code at $DE.
- **The state block:** nothing.
- **The cursor** ends after the line's carriage return: column 0 of the row below the line (or
  the same row, scrolled), or below ?EXTRA IGNORED or ?REENTER's lines where they are printed.

### Worked examples

1. **`AB`, ←, `C`, RETURN.** `outdo(63)`, `cout(128)`. Waits with `typed` `''`, `'A'`, `'AB'`,
   `'A'`, `'AC'`, each between `showCursor()` and `hideCursor()` and after a halving of $07F8 (5
   in all). The echoes: `cout(193)`, `cout(194)`, `cout(136)` (the cursor back onto the B),
   `cout(195)` (C over the B), then `clearToEnd()`, `cout(141)`. Returns `value` `'AC'`.
2. **← first.** At x 0: the 136 is stored and echoed (`cout(136)`, the cursor one column back on
   the text page), then `cout(141)`, `cout(128)`: the line starts on the next row, and the next
   wait has `typed` `''`.
3. **`X`, Ctrl-X, `OLDGAME`, RETURN.** After the X (`typed` `'X'`), Ctrl-X: `cout(152)`,
   `cout(220)`, `cout(141)`, `cout(128)`; then eight waits, with `typed` `''`, `'O'`, `'OL'` and
   so on up to `'OLDGAME'` (the last before the RETURN). Returns `value` `'OLDGAME'`.
4. **→ twice.** At a cursor over spaces, each → stores 160 (a space) and echoes it: `typed`
   gains a space each time. Without a screen it is the same, whatever the screen would have shown.
5. **Responses** (the line after INLIN, then the result): an empty line gives `value` `''`;
   `  AB ` gives `'AB '`; `AB,CD` gives `'AB'` and prints ?EXTRA IGNORED; `:X` gives `''` and
   prints ?EXTRA IGNORED; `"A,B"` gives `'A,B'`; `"AB` gives `'AB'`; `"AB" ,X` gives `'AB'` and
   prints ?EXTRA IGNORED; `"AB"X` gives error 254 (or, with `onerr` false, ?REENTER and a new
   question mark).
6. **The limits.** 248 letters, then an R: the R is the 249th, echoed, then `cout(135)`; x is
   249. Keys up to the 255th the same. The 256th is echoed and rung, then `cout(220)`,
   `cout(141)`, `cout(128)`, and the line is empty again. A line of 245 letters ended by RETURN
   gives a value of its first 239.

## `catalogListing(sc, entries)`: RDOS's & C AT

### Signature

`catalogListing` is an exported generator function (declared with `function*`: calling it does
nothing, not even the header, until it is first resumed) with two required parameters, in this
order. Its return type is a `Generator` whose yield type is `KeyWait`, whose return type is
`void` and whose next type is a number. It is not a `Keys`.

- `sc`: `ScreenApi` or undefined (a required parameter whose type allows undefined).
- `entries`: an array of `CatalogEntry` (a plain array type, not readonly: the callers pass the
  save disk's `catalogSlots()` result as it is) (`src/engine/save/save-disk.ts`): **every slot of
  the catalog in order**, whether in use, deleted or empty (128 on these disks: track 1's
  sixteen sectors of eight). & C AT reads `catalogSlots`, not `catalog()` (which gives only the
  slots in use and is not read here). Each has:
  - `type`: a byte, the type character with bit 7 (`A` 193, `B` 194, `T` 212), or 0 for a slot
    never used;
  - `sectors`: the number of sectors, a whole number 0–255;
  - `name`: a `Uint8Array`, the name field as stored (24 bytes on these disks, padded with 160;
    a deleted file's first byte is 128, the rest of its name and its type kept);
  - `length`: the length in bytes, a whole number 0–65,535;
  - `start`: the first sector, a whole number 0–65,535.
- It yields `KeyWait`s, is resumed with a number (any key), and returns nothing (undefined).
  The key's value is not used ("Keys", above).
- The `CatalogEntry` values are as the save disk gives them; callers never pass others (no
  negative or fractional numbers, no `type` that is neither 0 nor a character with bit 7).

It walks the entries given in order, as RDOS walks the catalog's slots (below); it reads nothing
from the disk. The save disk's other calls are unchanged by this: `read`, `load`, `define`,
`store` and `remove` ignore a deleted slot (a file's slot whose first name byte is 128 is not
found), `define` and `store` reuse the first slot that is deleted or empty, and the sectors of a
deleted file are free again (`save-disk.ts`: `entry`, `create`, `remove`). So G's SAVE after a
DELETE FILE puts the new file in the deleted file's slot (or an earlier free one), and U's
RECALL of a deleted name is NOT FOUND; only the listing shows the deleted slot.

### What the original does

RDOS's & C AT ($B104–$B188) prints its header with STROUT, then walks the catalog's slots in
order (track 1's sectors 16 to 31, eight slots of 32 bytes each: $B114–$B178). It **stops at the
first slot whose type byte (the one at offset $18) is 0**: no line is printed for it, and nothing
after it is looked at, whatever the later slots hold. For each slot before that it prints a line
($B114–$B161), and after every 18th line a key read through RDKEY ($B17B–$B188, $FD0C: the input
hook, so the cursor block is drawn while it waits; not RDCHAR, so $07F8 is not halved). A deleted
file's slot has its type byte (so the walk goes on past it) but a name byte whose low seven bits
are 0, and its line shows `<NOT IN USE>` where the name goes ($B12E–$B13D, the text at $B1B2).

### Step by step

1. **The header** ($B104, the text at $B189): `print('  LEN         -<NAME>-       LENGTH BLK')`,
   then `cr()`. The text is 39 characters: two spaces, `LEN`, nine spaces, `-<NAME>-`, seven
   spaces, `LENGTH`, one space, `BLK`.
2. **For each slot**, in order, ending the walk at the first whose `type` is 0 (nothing is
   printed or waited for it or after it). Count the lines listed, from 0: a line is listed for
   each slot passed, a `<NOT IN USE>` one as much as any other.
   1. **The pause**, before the line, when its number is above 0 and a multiple of 18 (so
      before the 19th, the 37th, …; never before the first, and never after the last, and not
      before the walk's stop):
      `showCursor()`; **the wait**, `kind` `'key'`, `screen` `'catalog'` (those two fields, in
      that order; no `prompt`); `hideCursor()`. Any key goes on.
   2. **The line**, with a screen (without one, nothing), every character through `cout` as it
      is (no `outdo`, so no FLASH; bit 7 is already set on the digits as given here):
      1. `cout` of `type`;
      2. `cout(160)` (a space, $B11D);
      3. `sectors`' digits ($B1BF): its decimal digits with 0s in front to make three (`005`,
         `033`, `255`), each `cout` of the digit's code plus 128 (`0` is 176, `9` 185);
      4. `cout(160)`;
      5. `name`, byte by byte from position 0 ($B12E), at most 24 bytes:
         - a byte whose low seven bits are not 0: `cout` of it as stored;
         - **the first byte whose low seven bits are 0**, at position p (`<NOT IN USE>`, $B134):
           `cout` of each character of the text `<NOT IN USE>` from its position p on, each as
           its ASCII code plus 128 (`<` is 188, a space 160), to the text's end. So p 0 prints the
           whole text, p 5 prints `IN USE>` (the text's
           position 5 is the `I`), and p 12 or more prints none. Then the line
           **leaves the name and goes on at step 7**: the name's later bytes and the length are
           not printed. (A p of 13 or more would print RDOS's own bytes from $B1B2 + p up to the
           next 0; no deleted file has one there, a deletion sets position 0, and the remake
           does not model it: it prints nothing, as for p 12.)
         - A name with no such byte is printed whole (24 characters), then step 6;
      6. `length`'s digits: its decimal digits, no 0s in front (`0`, `4096`), each as a digit
         above ($B14F, LINPRT); so the line's length decides where they end (not printed for a
         `<NOT IN USE>` line);
      7. main memory 36 (CH, the cursor's column) set to 36 with `poke(36, 36)` ($B152): the
         column moves to 36 (column 37 counting from 1), with nothing printed between and BAS
         unchanged;
      8. `start`'s digits, as `sectors`' (at least three, 0s in front);
      9. `cout(141)` (a carriage return, $B161).

So a first slot with type 0 gives the header alone and no wait; 17 lines are 17 lines and no wait;
18 lines, 18 and no wait; 19 lines, 18, the wait, and the 19th line; 37 give two waits. Counting
is of the lines listed: 17 used slots, a deleted one and a used one make 19 lines and one wait
before the 19th (the used one). A stop (a type 0) after exactly 18 lines gives no wait. The
caller ends the listing itself (U with a `cr()` and its own key wait, G with its space wait).

Example: slots `SAVE1.D1` (type `B`), a deleted `OLD.D1` (type `B`, first name byte 128,
start 70), `SAVE1.T`, then a slot with type 0 and anything after it. The header; `SAVE1.D1`'s
line as any file's; then the deleted one's: `cout` of the type, a space, the sectors' three
digits, a space, the twelve characters of `<NOT IN USE>` (188, 206, 207, 212, 160, 201, 206, 160,
213, 211, 197, 190), then `poke(36, 36)`, `070`, a carriage return (no length); then `SAVE1.T`'s
line; then the walk ends at the type 0, whatever follows it.

### The waits, in order

One `'key'` wait, `screen` `'catalog'`, before each line numbered 18, 36, 54, … (counting the
lines listed from 0, `<NOT IN USE>` ones included, and only when that line is listed), with a
screen or without one. The key is taken whatever it is.

### What it leaves

- **Main memory**, with a screen: what the calls above write (the text page, the hi-res page,
  the cursor, CH by the `poke`). Nothing else: not RDOS's sector buffer or counters, not the
  zero page RDOS and LINPRT use.
- **The state block:** nothing.

## Where the remake differs from the original

- ESC's editing mode and Ctrl-C at the start of a line (a break) are not modelled; both are
  ordinary characters here.
- What INPUT and & C AT leave in main memory (the line at $0200, the zero page, the error code,
  RDOS's buffers); the closing quote looked for past a 0; the bell's sound; the catalog's pause
  after a last 18th line.

The catalog's walk, with a deleted slot's `<NOT IN USE>` line and its stop at the first empty
slot, is the original's, and so is not a difference.
