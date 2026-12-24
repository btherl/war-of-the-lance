# The start of a game: boot and the new game (`StartApi`)

Two things happen before the first turn. **Boot** sets up memory as the scenario disk's
HELLO program and the loaders V1 and V2 leave it, before the title screen (module Y) runs.
**The new game** is the part of the opening menu (module U) that fills the state block
with the scenario's or the campaign's starting data, rolls the computer Highlord's strategy
and stores the menu's options.

This doc states what the remake does for each of `StartApi`'s five functions
(`src/engine/api.ts`): `boot`, `loadGameData`, `chooseStrategy`, `applyOptions` and
`newGame`: every byte of the state block and of main memory, the RND draws and their number,
and the cases that throw. It follows `docs/rules/reading.md`. Citations are line numbers of the
Applesoft programs HELLO, V1, V2 and U on the scenario disk (disk 1). Numbers are decimal unless
written with `$`.

What the screen does when boot calls it (`normal`, `home`, how a screen is made) is in
`docs/rules/screen.md`; this doc does not restate it. Y and Z, which run after boot, are in
`docs/rules/title.md`. U's menus and screens are U's own and not here.

## Common to all five

- **No module context.** None of the five gets a `ModuleContext`. They make no `rndKey`
  call, wait for no key, ask no fix (`fixed`), say nothing (`say`), report no pause, and
  make no `mark`.
- **RND.** Only `chooseStrategy` draws, and it draws exactly once, from the `rnd` it is
  given (below). `newGame` draws once, through `chooseStrategy`. `boot`, `loadGameData` and
  `applyOptions` draw nothing.
- **Files.** A file is asked for by its name, exactly as this doc gives it (capitals and
  all), and each file is asked for once, in the order given, just before it is copied. Two
  kinds of source, both of which a module may import as types:
  - `FileSource`, from `src/engine/rules/context.ts` (also exported by `src/engine/api.ts`):
    the type is a function taking the name (a string) and returning a `Uint8Array`, the
    file's bytes. It never gives `undefined`: a source that lacks the name throws (the
    engine's do: "no … on the disks").
  - `OriginalDisks`, from `src/original/rdos.ts` (`newGame` only): an object with three
    fields, all required by the type: `scenario` (disk 1), `gameFront` (disk 2) and
    `gameBack` (disk 3), each an `RdosDisk`. `RdosDisk` has a method `file`, called on the
    disk (`disks.scenario.file(name)`), taking the name and returning a `Uint8Array`: exactly
    the catalog's byte length of the file (not a whole number of sectors). The name must match
    a catalog name exactly; for any other, `file` throws an `Error` ("file … not found on
    disk"). `newGame` uses only `scenario` and `gameBack`. If `gameBack` is absent at run
    time (the type does not allow it), reading its `file` throws a `TypeError`, after
    `loadGameData`'s copies.

  The remake never catches these errors: it throws, with what was copied before still in
  place.
- **Copying a file.** "File F at address a" means: all the bytes the source gives for F, in
  order, copied into memory from address a; no more and no fewer. The lengths this doc gives
  in brackets are those of the files on these disks, for information: nothing checks them,
  truncates to them or pads to them. Nothing else is written, and nothing is cleared first.
  - Into the state block: `StateBlock.load` with the bytes and the address ($D000 or above).
    It copies the whole file at once: a file that would run past $FFFF (or an address below
    $D000) makes it throw a `RangeError` before it writes any byte of that file.
  - Into main memory: the same whole-file copy (a typed array's `set`) into the screen's
    `ram` at index a, written directly, not through the screen's `poke`. A file that would
    run past the end of `ram` throws the same way, writing nothing of it.

  No file on the disks overruns.
- **Setting a state block byte** is `StateBlock.poke`, which throws for an address outside
  $D000–$FFFF or a value that is not a whole number 0–255 (`reading.md`, "Whole numbers
  into bytes"). Where this doc sets one from a caller's value, the remake throws in the
  same cases, at the same point: the bytes set before it stay set.

## `boot(files, makeScreen)`: memory as HELLO leaves it

### What the original does

HELLO (lines 3–12) clears the text page (HOME), sets four page 3 bytes and three zero
page bytes (line 5, in the order of step 8's table), loads DRAW.F, the font ROPE.CHR, the box
code BORDER.O, the runtime library L, the shape table WL.SHP and the table file WL.INIT, clears
the hi-res window (CALL 3528), installs DRAW.F's output and input hooks (CALL 3525), and runs V1
with $09 = 25. V1 (line 4) runs V2, which (line 9) loads module Y at $4000 and calls it. Each of
V1 and V2 starts with HOME and CALL 3528 (V1 line 2, V2 line 2).

The remake keeps only part of this: what the later modules and the screen read. The rest is
listed in "Where the remake differs from the original", at the end.

### What the remake does, step by step

`files` is a `FileSource`. The callers give one where the name `scenario/WL.INIT` means the
scenario disk's WL.INIT (the game disks' differ from it in 22 bytes) and any other name the
first disk that has the file, the scenario disk first (`Game.fromBoot` in
`src/engine/game.ts`). Boot only passes the names; finding the files is the source's work.
Boot asks for five files only, in this order: `ROPE.CHR`, `BORDER.O`, `DRAW.F`, `L`,
`scenario/WL.INIT`. It does not ask for HELLO's WL.SHP, nor for Y (V2's load of Y at $4000
is the driver's, and only with the core fixes off: `docs/rules/title.md`).

1. A new state block: 12,288 bytes, all 0.
2. File `ROPE.CHR` (768 bytes) at $FD00 (64768) in the state block (HELLO line 6).
3. File `BORDER.O` (230 bytes) at $FC00 (64512) in the state block (HELLO line 6).
4. The screen: `makeScreen` called once, with one argument, the state block, and no memory
   (so its `ram` is 49,152 zero bytes: `screen.md`, "Making a screen"). The map display
   factory is not boot's business: the `makeScreen` boot is given has it already. The
   screen's `state` is this state block.
5. File `DRAW.F` (4,735 bytes) at 3456 ($0D80) in `ram` (HELLO line 5).
6. File `L` (2,304 bytes) at 42752 ($A700) in `ram` (HELLO line 8).
7. File `scenario/WL.INIT` (640 bytes) at 2816 ($0B00) in `ram` (HELLO line 9).
8. These bytes of `ram` set, written directly into `ram` (not through the screen's `poke`),
   in this order, which is HELLO line 5's (its four page 3 bytes and three zero page bytes,
   with DRAW.F's load between the first and the second), then Z's two bytes:

   | Address | Value | What it is |
   |---|---|---|
   | 875 ($036B) | 0 | the search's stop-at-first flag (`SearchParams.stopAtFirst`) |
   | 823 ($0337) | 1 | the search's line-of-sight budget (`SearchParams.budget`) |
   | 853 ($0355) | 5 | the search origin's height (`SearchParams.defaultHeight`) |
   | 10 ($0A) | 76 | the USR vector: JMP … |
   | 880 ($0370) | 0 | the map display mode (`docs/rules/map-display.md`) |
   | 11 ($0B) | 215 | … $0DD7 (low byte) … |
   | 12 ($0C) | 13 | … (high byte): USR reads a state block byte through DRAW.F |
   | 9000 ($2328) | 0 | U's speed-up flag (title.md, "What Z leaves") |
   | 9030 ($2346) | 0 | U's joystick flag (title.md) |

   (HELLO does not set 9000 and 9030; Z does, later. The remake's boot sets them too.)
9. The hooks, written directly into `ram` as steps 8 and 10 are, as CALL 3525 leaves
   DRAW.F's own code (DRAW.F $1F98): $1F2B = 240 ($F0),
   $1F2C = 253 ($FD), $1FD2 = 27 ($1B), $1FD3 = 253 ($FD). These are the addresses the hooks
   go on to: the monitor's COUT1 ($FDF0) and KEYIN ($FD1B). They overwrite DRAW.F's own
   bytes there. Nothing else of CALL 3525 is done: zero page $36–$39 (CSW and KSW) are not
   written and stay 0.
10. The text window, directly into `ram`: $20 = 0, $21 = 40, $22 = 0, $23 = 24 (the whole
    screen).
11. `screen.normal()`, then `screen.home()` (`screen.md`).
12. The result: the state block of step 1 and the screen of step 4 (the same objects).

HELLO's CALL 3528 (the hi-res window cleared) is not made: the hi-res page is all 0 already,
as a clear would leave it, and the screen's `clears` count stays 0.

### What boot leaves

The **state block**: ROPE.CHR at $FD00–$FFFF, BORDER.O at $FC00–$FCE5, and 0 everywhere
else.

**Main memory** (`ram`, 49,152 bytes), 0 everywhere but:

| Bytes | Contents |
|---|---|
| $0A, $0B, $0C | 76, 215, 13 |
| $20, $21, $22, $23 | 0, 40, 0, 24 |
| $24, $25 (CH, CV) | 0, 0 (`home`) |
| $28, $29 (BASL, BASH) | 0, 4 (`home`: row 0's text address $0400) |
| $32 (INVFLG), $F3 (FLASH) | 255, 0 (`normal`) |
| $0337, $0355, $036B, $0370 | 1, 5, 0, 0 |
| The text page $0400–$07FF | 160 in each of rows 0–23's 40 bytes (`home`); the last 8 bytes of each 128-byte stretch ($0478–$047F, $04F8–$04FF, …, $07F8–$07FF), which no row uses, stay 0 |
| $0B00–$0D7F | the scenario disk's WL.INIT |
| $0D80–$1FFE | DRAW.F, but $1F2B, $1F2C, $1FD2, $1FD3 as step 9 |
| $2328, $2346 | 0, 0 |
| $A700–$AFFF | L |

The hi-res page ($2000–$3FFF) is all 0 (black). Zero page $09 (the next module) is 0;
nothing sets it. The screen's fields are as a new screen's: `textMode` false, `clears` 0,
`animationSteps` 0 (`home` and `normal` change none of them).

Boot draws no RND and throws only where a file is missing or does not fit (above, "Common to
all five").

## The new game

### In the original

U builds a new game in its subroutine at line 9900, called from line 97 once the player has
chosen I) PLAY GAME with a new game:

1. Lines 9905–9909: the starting data (`loadGameData`).
2. Line 9910: WL.INIT at $0B00 in main memory. This is U's, not `StartApi`'s: U does it
   itself, with a screen, between `loadGameData` and `chooseStrategy` (U's work, for U's own doc).
3. Line 9915: the two flags Z left; lines 10000–10100: the strategy (`chooseStrategy`).
4. Lines 97–109: the options (`applyOptions`), and TU−1.

U calls `loadGameData`, `chooseStrategy` and `applyOptions` in that order, on the state
block it has (boot's, as Y and Z left it), with `ctx.files` and `ctx.rnd`. `newGame` calls the
same three on a fresh state block, for callers outside a game (tests and studies), and adds
one load of its own between the first two: N.TER. `loadGameData` never asks for N.TER; only
`newGame` does.

### `loadGameData(s, files, scenario)`: the starting data (U lines 9905–9909)

`files` is a `FileSource`; the names are plain (no `scenario/`). Every one of these files is
on the scenario disk only.

- **The scenario** (`scenario` true): file `SCEN.DAT` (12,288 bytes) at $D000 (53248). It
  covers the whole state block: every byte is SCEN.DAT's afterwards, the font and the box code
  included (on these disks SCEN.DAT holds the same bytes as ROPE.CHR and BORDER.O there).
- **The campaign** (`scenario` false), in this order:
  1. file `WL.MAP` (3,360 bytes) at $EDF8 (60920);
  2. file `WL.DAT` (3,667 bytes) at $D000 (53248);
  3. file `WL.UNT` (1,600 bytes) at $E7B8 (59320);
  4. file `WL2.DAT` (2,405 bytes) at $DE53 (56915).

  Together they cover $D000–$FB17 exactly. $FB18–$FFFF are not touched: what was there
  stays (in U, boot's BORDER.O and ROPE.CHR, and whatever Y, Z and U left there, such as
  $FCA7; in `newGame`, zeros).

Nothing else is written. No draws.

### `chooseStrategy(s, scenario, rnd)`: the computer Highlord's strategy (U lines 9915, 10000–10100)

The strategy is chosen whoever plays the Highlord, human or computer. In order:

1. State byte 56469 ($DC95, TU+298) set to 0, then state byte 56499 ($DCB3, TU+328) set to 0.
   (U line 9915 copies main memory 9030 and 9000 there, the joystick and speed-up flags Z
   leaves; the remake writes 0 whatever main memory holds, and takes no memory to read.
   TU+298 is the joystick flag the later modules read.)
2. **The draw:** A = RND times 100 (line 10000: `RND(RD) * 100`, RD being 1). RND is drawn
   once with `rnd`, put into the FAC, multiplied by 100 there and stored, rounding
   (`reading.md`: `fac` with RND's value, `mul` by 100, `st`). **This is the remake's
   order.** It is the reverse of `reading.md`'s rule for an
   Applesoft "left op right" (RND left, pushed; 100 into the FAC; so `fac` with 100, `mul` by
   RND's value). The ROM's multiply is not quite symmetric, so the two orders can store A
   differently in its last bits (about 1 value in 70,000 of arbitrary 5-byte numbers; none of
   the 37,758 on the original's RND cycle). The strategy B never differs: every 5-byte value
   within 200,000 steps of 0.3, 0.5, 0.6 and 0.8 gives the same B both ways, and A is kept
   nowhere else, so nothing observable can tell the orders apart. The value `rnd` gives must
   be an exact Applesoft 5-byte number (every RND is); for any other value `fac`
   throws, after step 1 and before step 3.
3. **The strategy number** B from the stored A, comparing A with whole numbers (exact):

   | Game | B |
   |---|---|
   | Scenario (`scenario` true) | 1 if A is greater than 50, else 0 |
   | Campaign (`scenario` false) | the number of these that hold: A greater than 30, A greater than 60, A greater than 80 (so 0, 1, 2 or 3) |

   So in the scenario 0 and 1 are equally likely; in the campaign 0 for A up to 30, 1 above
   30 up to 60, 2 above 60 up to 80, 3 above 80 (30%, 30%, 20%, 20%).
4. State byte RX+50 = 64330 ($FB4A) set to B (line 10020).
5. The 50 bytes RX to RX+49 ($FB18–$FB49, RX = 64280) set to strategy B's lists from the
   table below, in order: the first list at RX+0 to RX+24, the second at RX+25 to RX+49
   (line 10100). RX+25 onwards is the computer's list of target nations (`docs/rules/ai.md`,
   "The invasion"; `docs/state-layout.md`, "Working areas"); 255 ends a list. In the scenario
   these overwrite what SCEN.DAT put there.

Worked examples: an RND of 0.5 gives A = 50: strategy 0 in the scenario (50 is not greater
than 50), 1 in the campaign. 0.25 gives A = 25: 0 in both. 0.625 gives A = 62.5: 1 in the
scenario, 2 in the campaign. 0.75 gives A = 75: 1 and 2.

**U's four strategies** (U lines 20000–20072, DATA that U skips B × 50 items into, line 10040;
the remake has the values written into its code):

| B | RX+0 to RX+24 | RX+25 to RX+49 |
|---|---|---|
| 0 | 7, 6, 0, 11, 8, 17, 22, 9, 10, 20, 21, 15, 24, 5, 16, 18, 4, 255, 255, 255, 255, 255, 255, 255, 255 | 7, 13, 2, 18, 22, 9, 19, 23, 5, 15, 1, 14, 4, 3, 16, 21, 20, 17, 24, 0, 6, 8, 11, 255, 255 |
| 1 | 7, 0, 6, 8, 11, 17, 22, 9, 10, 20, 21, 15, 24, 5, 16, 18, 4, 255, 255, 255, 255, 255, 255, 255, 255 | 7, 18, 2, 13, 22, 9, 19, 23, 5, 15, 1, 4, 14, 3, 17, 24, 0, 20, 21, 16, 6, 11, 8, 255, 255 |
| 2 | 7, 6, 8, 22, 9, 0, 11, 17, 10, 15, 20, 21, 24, 16, 5, 4, 18, 255, 255, 255, 255, 255, 255, 255, 255 | 7, 13, 2, 22, 9, 19, 23, 5, 15, 1, 14, 3, 4, 16, 21, 20, 17, 0, 24, 18, 6, 8, 11, 255, 255 |
| 3 | 22, 9, 6, 7, 8, 11, 0, 17, 10, 15, 20, 21, 24, 16, 5, 4, 18, 255, 255, 255, 255, 255, 255, 255, 255 | 13, 22, 9, 19, 23, 5, 15, 1, 14, 3, 4, 17, 6, 7, 2, 24, 0, 18, 20, 21, 16, 8, 11, 255, 255 |

Each list has 25 entries; the numbers are nations (0–26, `docs/state-layout.md`).

The bytes written, in all: 56469, 56499, RX+50, then RX to RX+49. One draw.

### `applyOptions(s, options)`: the options (U lines 97–109)

The state bytes set, in this order:

| Order | Byte | Address | Value |
|---|---|---|---|
| 1 | UN+22 | 56160 ($DB60) | `level` |
| 2 | TU+330 | 56501 ($DCB5) | `strengthHighlord` |
| 3 | TU+331 | 56502 ($DCB6) | `strengthWhitestone` |
| 4 | UN+25 | 56163 ($DB63) | `replacementsHighlord` |
| 5 | UN+26 | 56164 ($DB64) | `replacementsWhitestone` |
| 6 | UN+27 | 56165 ($DB65) | `allianceLevel` |
| 7 | UN+20 | 56158 ($DB5E) | 1 if `highlordComputer` is truthy (true, or any value JavaScript's conditions count as true), else 0 |
| 8 | TU−1 | 56170 ($DB6A) | 1 (U line 109: the flag that a new game has started) |

The values are used as given: the menu gives 1–5 for each number (`NewGameOptions`), but
nothing is checked or clamped. A value that is not a whole number 0–255 makes the poke throw
(above), with the bytes before it already set. `scenario` is not stored here (it decides only
`loadGameData` and `chooseStrategy`). Nothing else is written; no draws.

U's defaults, for reference (U line 1100; `DEFAULT_OPTIONS` in
`src/engine/new-game-options.ts`, which a module may import): the Highlord played by the
computer, the scenario, and 3 for each of the six numbers.

### `newGame(disks, options, rnd)`: a starting state without the menu

In order:

1. A new state block, all 0 (not boot's: no font, no box code).
2. `loadGameData` on it, with the files from `disks.scenario` (by `RdosDisk.file`, the names
   as above) and `options.scenario`.
3. File `N.TER` from `disks.gameBack` (128 bytes) at TU+94 = 56265 ($DBC9), the map's terrain
   table (`docs/state-layout.md`; in the game the loader puts it there after each battle
   display, `docs/disk-analysis.md`). On these disks SCEN.DAT and WL.DAT already hold the same
   128 bytes there, so the copy changes nothing; it is made all the same.
4. `chooseStrategy` with `options.scenario` and `rnd`: the one draw.
5. `applyOptions` with `options`.
6. The result: that state block.

So a campaign's `newGame` leaves $FB4B–$FFFF at 0, and $FB18–$FB4A as `chooseStrategy` set
them. `rnd` is called exactly once. It throws where its steps do.

## Where the remake differs from the original

Boot writes only what this doc lists (the original's HELLO, V1 and V2 leave much more in main
memory, CSW and KSW among it), and `chooseStrategy` writes 0 where U copies Z's two flags.
