# The loaders V1–V6: between modules (`LoaderApi`)

Each module of the original ends by storing the next module's number in zero page $09 and
returning to the dispatcher V1, a small Applesoft program. V1 runs one of five loaders, V2 to
V6, which load the data files the next module needs and then the module itself, and call it.
This doc states what the remake does for the loaders' work, through `LoaderApi`'s four
functions (`src/engine/api.ts`): `recall`, `enterModule`, `leaveBattleDisplay` and
`enterMapView`, and what `InitTable` names. It gives every byte of the state block and of main
memory, every screen call, the value returned, and the cases that throw. Where the remake
differs from the original, "Where the remake differs from the original" at the end says so.

It follows `docs/rules/reading.md`. Citations are line numbers of the Applesoft programs V1–V6
(every disk carries the same V1–V5; V6 is on the scenario disk only). Numbers are decimal unless
written with `$`. What the screen calls do (`home`, `call` with 3528, `poke`, `peek`) is in
`docs/rules/screen.md`; this doc does not restate it.

## In the original

**V1** (line 2) does HOME and CALL 3528, reads $09 into A, and runs a loader at 38000 ($9470),
chosen by A (lines 3–7):

| A (the next module) | Loader |
|---|---|
| 9 (I) | V5 |
| 25 (Y), 26 (Z), 21 (U), 17 (Q) | V2 |
| 2 (B), 3 (C), 4 (D), 8 (H), 10 (J) | V4 |
| 16 (P) | V6 (run at 38656, $9700) |
| any other: 1 (A), 5 (E), 6 (F), 7 (G), 11 (K), 19 (S), 23 (W) | V3 |

Every loader starts (its line 2) with HOME and CALL 3528 again, reads $09, then:

- **V2** (Y, Z, U, Q): U is RUN (an Applesoft program, line 3); the others are recalled at $4000
  and called (lines 9–10). (Its lines 4–5, for P, are never reached: V1 sends P to V6.)
- **V3** (A, E, F, G, K, S, W): G is RUN (line 3), and W is RUN at 19100 (line 5). For A and S,
  NAT.DAT at 58671 and the tiles N at 38656 (line 4). Then the module at $4000 (line 9).
- **V4** (B, C, D, H, J): NAT.DAT at E = 58671 − 170 × (A is 4 or 10) − 22319 × (A is 8) for D,
  H and J (lines 3–4); MENU.DAT at 58726 for D (line 5); N at 38656 and POKE 880, 0 for C and J
  (line 6); the module at $4000 (line 9). When the module returns with $09 = 0 (D's MAP), V4
  loads the tiles N or O (CHR$(78 + PEEK(880))) at 38656 and calls the module again, without
  its loads and without HOME (line 13, back to line 10).
- **V5** (I): C.TER at 56265, COMBAT.SHP at 38656, TAC.INIT at 2816 (line 3), MAP*n* at 58501,
  n being USR(56139) (line 4), I at $4000 (line 9). When I returns: N.TER at 56265, WL.INIT at
  2816, N at 38656 (line 12), then V1 (line 15).
- **V6** (P): AP at 17000, NAT.DAT at 58501, Q1.DAT at 25600, Q2.DAT at 32600 (line 4),
  P*n* at 18000, n being USR(56138) (line 5), P at 19100 (line 9).

Then each runs V1 again. If a file is not on the disk in the drive, ONERR takes the loader to a
prompt to insert the right disk (V1 lines 20–30, and each loader's lines 20–25).

The remake keeps the loads into the state block, and, with a screen, the loads into main
memory and the screen work. It has no disk prompts, does not load the modules' code (the driver
does, below), and does HOME and CALL 3528 once where the original does them twice.

## Where the loader is

`src/rules/frame/loader.ts` exports `loader`, a `LoaderApi`, and `src/rules/index.ts` registers
it in `NEW_FOUNDATIONS`. `InitTable` needs no code: the type in `api.ts` is the interface, and
the loader only returns its values (below).

## Common to all four

- **No module context.** None of the four gets a `ModuleContext`. They draw no RND, make no
  `rndKey` call, wait for no key, ask no fix, say nothing, report no pause and make no `mark`.
- **The next module's number** comes as the argument `next`. Nothing here reads or writes zero
  page $09.
- **Files.** A file is asked for by calling `files` with its name, exactly as this doc gives it
  (capitals and all; no `scenario/` prefix anywhere in this doc), and each file is asked for
  once, in the order given, just before it is copied. A file this doc says is asked for "with a
  screen" is not asked for at all without one. `files` is a `FileSource` (`docs/rules/start.md`,
  "Common to all five"): it never gives `undefined`, and throws for a name it lacks. The driver's
  source (`Game`'s, `src/engine/game.ts`) gives a plain name from the first disk that has it,
  in the order game disk front (disk 2), game disk back (disk 3), scenario disk (disk 1). So
  `WL.INIT` is the game disk's (disks 2 and 3 hold the same one), not the scenario disk's
  (`docs/rules/start.md`). `context.ts`'s comment on `FileSource` ("the game disk's, or the
  scenario disk's when the name starts 'scenario/'") leaves out that last fallback: Q1.DAT,
  Q2.DAT and most P*n* are on the scenario disk only, and the source finds them there under their
  plain names. The loaders only pass plain names, never `scenario/`; choosing the disk is the
  source's work. (Of the files named here, only WL.INIT has copies that differ from disk to disk,
  so for every other file it makes no difference which disk the source picks.)
- **Loading a file** ("file F at a" below) means: `files('F')` called, then the `recall` rule
  below applied to its bytes at a. The loader applies its own rule directly: it does not call
  `recall` through the foundations' switch (`src/engine/foundations.ts`), so a test that replaces
  the switch's `recall` does not see these loads. **Every load that writes main memory is given
  the screen** (when there is one). For a load into the state block it makes no difference
  whether the screen is given (the loader gives it for V4's NAT.DAT and not for the others).
- **"With a screen"** in a step is a condition only: without a screen that step is skipped
  whole, and its file is not asked for. A step without those words is made, and its file asked
  for, with or without a screen, even where (H's NAT.DAT, at $8E00) nothing is then written.
- **Errors** are never caught: a missing file throws from `files`, with the copies made before
  it in place.
- **Inputs.** The callers pass `next` as a whole number, a module's number 1–26 (`Module` in
  `context.ts`), never 0 (the driver handles 0 itself, below) and never anything else. They pass
  `recall` a whole `addr` from 2048 to 58726 (every caller's address is one of the fixed ones in
  this doc or in U's and G's docs), never a fraction or a negative number; what happens otherwise
  is not specified. The screen's `ram` is always 49,152 bytes ($0000–$BFFF, `docs/rules/screen.md`).
- The file lengths in brackets are those of the files on these disks, for information: nothing
  checks them, truncates to them or pads to them.

## `recall(state, data, addr, screen?)`: & RECALL

Copies the bytes of `data` (a `Uint8Array`) to memory from address `addr` (a whole number,
above), **one byte at a time, in order**: byte i goes to address a = `addr` + i, for
i = 0, 1, … up to the last byte. For each:

1. If a is from $D000 to $FFFF (53248 to 65535): the byte a of `state` (the first argument, not
   the screen's state block) is set to it. This never throws (the address is in the block and
   the byte is 0–255).
2. Otherwise, if a screen is given and a is below $C000: main memory's byte a (the screen's
   `ram`) is set to it directly, with no screen call (**not** through the screen's `poke`).
3. Otherwise nothing: bytes for $C000–$CFFF, bytes past $FFFF and, without a screen, every byte
   below $C000 are dropped. Nothing throws, and nothing wraps around.

Nothing else is written and nothing is cleared first. `recall` returns nothing and draws nothing
(it calls no screen routine: the screen is used only for its `ram`). No file on the disks
straddles $C000 or runs past $FFFF.

Besides the loaders, `recall` is called by U (WL.SHP at 38656; the scenario disk's WL.INIT at
2816, for a new game), by G (N at 38656, SSI.INIT at 2048, WL.INIT at 2816) and by the driver (a
module's code, below). Those calls are their callers' business; each always passes a screen
when it has one. U's recalled game is not loaded through `recall`: U copies NAME.D1–D3 into the
state block itself.

## `enterModule(state, files, next, screen?)`: the loads before module `next`

Called by the driver when a module has returned `next` (1–26, above) and before module `next`
starts. In this order:

### 1. The screen work (V1 line 2 and the loader's line 2)

With a screen: `screen.home()`, then `screen.call(3528)` (the hi-res window cleared). These two
calls are made for every `next`, before anything else. Without a screen, nothing.

### 2. The loads, by `next`

"File F at a" is a load as "Common to all four" says: into `state`, and into main memory with
the screen when there is one.

**`next` = 9 (I, the battle display; V5 lines 3–4):**

1. File `C.TER` (128 bytes) at 56265 ($DBC9, TU+94): the terrain table, $DBC9–$DC48.
2. With a screen: file `COMBAT.SHP` (4,096 bytes) at 38656 ($9700), main memory $9700–$A6FF.
3. With a screen: file `TAC.INIT` (640 bytes) at 2816 ($0B00), main memory $0B00–$0D7F.
4. File `MAP`*n* (200 bytes) at 58501 ($E485, NA), $E485–$E54C, where *n* is the state block's
   byte 56139 ($DB4B, UN+1), read from `state` just before the name is made, written in
   decimal with no leading zeros and no spaces (`MAP0` to `MAP17` on the disks; another value
   asks for a name the disks lack, and the source throws).

The result: `'tactical'`, with or without a screen.

**`next` = 2 (B), 3 (C), 4 (D), 8 (H) or 10 (J) (V4 lines 3–6):**

Let E be 58501 ($E485, NA) for D and J, 36352 ($8E00) for H, and 58671 ($E52F) for B and C
(V4 line 3; only D's, H's and J's are used).

1. For D, H and J, with or without a screen: file `NAT.DAT` (225 bytes) at E. For D and J that
   is the state block's $E485–$E565; for H it is main memory $8E00–$8EE0, so without a screen
   nothing is written for H, but the file is still asked for.
2. For D: file `MENU.DAT` (295 bytes) at 58726 ($E566), $E566–$E68C.
3. For C and J, with a screen: file `N` (4,096 bytes) at 38656 ($9700), main memory
   $9700–$A6FF; then `screen.poke(880, 0)` (the map display mode back to the 20 × 10 window:
   `docs/rules/map-display.md`). Without a screen, neither.

B gets no loads at all: only the screen work (section 1). E's value for B and C is never used.
The result: `undefined`.

**`next` = 16 (P, the messages; V6 lines 4–5):**

1. With a screen, in this order: file `AP` (928 bytes) at 17000 ($4268–$4607); file `Q1.DAT`
   (7,000 bytes) at 25600 ($6400–$7F57); file `Q2.DAT` (5,728 bytes) at 32600 ($7F58–$95B7);
   file `P`*n* at 18000 ($4650), where *n* is the state block's byte 56138 ($DB4A, UN+0), read
   from `state` just before the name is made, in decimal as for MAP*n* (`P0` to `P12`; 1,024
   bytes, or 768 for P4 and P10, so up to $4A4F). All four into main memory. For a UN+0 above 12
   the name is one the disks lack, and the source throws there: AP, Q1.DAT and Q2.DAT are then in
   place and NAT.DAT (step 2) is never loaded.
2. File `NAT.DAT` (225 bytes) at 58501 ($E485, NA), $E485–$E565, with or without a screen.

(V6 loads NAT.DAT second, after AP; the loader loads it last. The bytes end the same, since
the files go to separate places and NAT.DAT does not cover UN+0.) The result: `undefined`.

**`next` = 1 (A) or 19 (S) (V3 line 4):**

1. File `NAT.DAT` (225 bytes) at 58671 ($E52F), $E52F–$E60F.
2. With a screen: file `N` (4,096 bytes) at 38656 ($9700), main memory $9700–$A6FF.

The result: `undefined`.

**Any other `next`** (5 E, 6 F, 7 G, 11 K, 17 Q, 21 U, 23 W, 25 Y, 26 Z): no loads. The result: `undefined`.

### What `enterModule` does not do

It writes nothing else: no $09, no POKE 880 but C's and J's, no module code, nothing of the
loaders' own programs or variables. It never touches `InitTable` itself; it only returns
`'tactical'` for I and `undefined` otherwise, and the driver keeps the value.

## `leaveBattleDisplay(state, files, screen?)`: after I (V5 line 12)

Called by the driver when module I has returned, before `enterModule` for the module I named.
In this order:

1. File `N.TER` (128 bytes) at 56265 ($DBC9, TU+94), the map's terrain table back,
   $DBC9–$DC48.
2. With a screen: file `WL.INIT` (640 bytes) at 2816 ($0B00), main memory $0B00–$0D7F. The name
   is plain `WL.INIT`: the game disk's, from the driver's source.
3. With a screen: file `N` (4,096 bytes) at 38656 ($9700), main memory $9700–$A6FF.

No screen calls (no HOME, no clear: V5 line 12 has none; `enterModule` does them next). The
result: `'game'`, with or without a screen.

## `enterMapView(screen, files)`: D's MAP and back (V4 line 13)

Called by the driver, only when there is a screen, each time D returns 0 (its MAP option, which
has just switched the display mode at 880 between 0 and 1: `docs/rules/movement.md`), before D
starts again with `entry.fromMap`.

1. Let m be `screen.peek(880)` (main memory's byte $0370, as D left it).
2. File `O` (2,048 bytes) if m is not 0 (the 40 × 20 full map's tiles), else file `N`
   (4,096 bytes) (the window's tiles), at 38656 ($9700), as a load (above) with the screen and
   the screen's own state block (`screen.state`) as the state block: main memory $9700–$9EFF for
   O, $9700–$A6FF for N. O leaves N's last 2,048 bytes ($9F00–$A6FF) as they were.

Nothing else: no screen calls, no POKE, no state block byte (the files go to main memory only).
D's loads (NAT.DAT, MENU.DAT) are not made again. It returns nothing.

## `InitTable`: which table file is at $0B00

DRAW.F's map routines and the map display read their parameters from a 640-byte table file at
$0B00 (`docs/rules/map-routines.md`, "loadMapTables"; `docs/rules/map-display.md`). `InitTable`
names which one it is:

| Value | File | When |
|---|---|---|
| `'scenario'` | the scenario disk's WL.INIT | from boot (`docs/rules/start.md`, step 7), and after U: U loads it again for a new game (U line 9910), and a recalled game keeps boot's (U line 151 skips line 9910) |
| `'tactical'` | the game disk's TAC.INIT | from the start of I to its end (`enterModule`'s result for 9) |
| `'game'` | the game disk's WL.INIT | after I (`leaveBattleDisplay`'s result), and after G returns (G line 1310) |

The two WL.INITs differ in 22 bytes, $0B00–$0B13 and $0BFE–$0BFF: the tile heights the search
reads (`docs/rules/map-routines.md`; `docs/rules/combat.md`, "Between modules": they change no
result, since every tile's cost is 0).

There is nothing to build for `InitTable` (above). The driver keeps the value and, each time it
changes, rebuilds the tables it hands each module as `ctx.tables` (`loadMapTables`, from the
table file and DRAW.F; it reads these from the disks itself, not through the loaders' `files`):
the scenario disk's WL.INIT for `'scenario'`, disk 2's WL.INIT for `'game'`, disk 2's TAC.INIT for
`'tactical'`, with the scenario disk's DRAW.F. It starts as `'scenario'` (or the value a resumed
game gives). Without a screen nothing is loaded at $0B00 in main memory, but the value and the
tables change all the same.

## What the driver does around them

Context only: this is `Game.play`'s work (`src/engine/game.ts`); the loader does none of it.
The driver keeps a map mode of its own, a number outside main memory (for checkpoints and
saves), which the loader never reads or keeps.
When a module returns `next`:

1. If `next` is 0: its map mode switched (0 to 1, 1 to 0); `enterMapView` with a screen; D again
   with `entry.fromMap`. No `enterModule`.
2. Otherwise, in this order: if the module was I, `leaveBattleDisplay` and the tables rebuilt for
   `'game'`; if U, the tables rebuilt for `'scenario'`; if G, its map mode 0 and the tables
   rebuilt for `'game'`; `enterModule`; with the core fixes off (`src/engine/fixes.ts`) and a
   screen, module `next`'s code at $4000 (19100 for P and W) by the `recall` rule; its map mode 0
   if `next` is C or J; if `enterModule` gave a value, the tables rebuilt for it. Then module
   `next` starts.

## What the loaders leave

Besides what the screen calls `home()` and `call(3528)` do (`docs/rules/screen.md`), the
loaders write only these. The state block, by `next` (with or without a screen):

| Call | State block bytes written |
|---|---|
| `enterModule`, I | $DBC9–$DC48 (C.TER), $E485–$E54C (MAP*n*) |
| `enterModule`, D | $E485–$E565 (NAT.DAT), $E566–$E68C (MENU.DAT) |
| `enterModule`, J | $E485–$E565 (NAT.DAT) |
| `enterModule`, P | $E485–$E565 (NAT.DAT) |
| `enterModule`, A, S | $E52F–$E60F (NAT.DAT) |
| `enterModule`, any other | none |
| `leaveBattleDisplay` | $DBC9–$DC48 (N.TER) |
| `enterMapView` | none |

Main memory, with a screen only:

| Call | Main memory written |
|---|---|
| `enterModule`, every `next` | what `home()` and `call(3528)` write (`docs/rules/screen.md`) |
| `enterModule`, I | $9700–$A6FF (COMBAT.SHP), $0B00–$0D7F (TAC.INIT) |
| `enterModule`, H | $8E00–$8EE0 (NAT.DAT) |
| `enterModule`, C, J | $9700–$A6FF (N), then $0370 = 0 |
| `enterModule`, P | $4268–$4607 (AP), $6400–$7F57 (Q1.DAT), $7F58–$95B7 (Q2.DAT), $4650 on (P*n*, 1,024 or 768 bytes) |
| `enterModule`, A, S | $9700–$A6FF (N) |
| `leaveBattleDisplay` | $0B00–$0D7F (WL.INIT), $9700–$A6FF (N) |
| `enterMapView` | $9700–$9EFF (O) or $9700–$A6FF (N) |

Nothing else, in either.

## Where the remake differs from the original

- The screen work is done once, not twice.
- The loaders' own programs and variables are not in main memory.
- V6's order of loads (which changes nothing).
- There are no disk prompts.
- The modules' code in main memory, which matters with the core fixes off, is the driver's.
