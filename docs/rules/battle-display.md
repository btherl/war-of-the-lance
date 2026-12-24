# The battle display (module I)

Module I shows a land battle on the 20 × 10 battle map when DISPLAY BATTLE? was answered YES:
compiled BASIC on disk 2 (file `I`, loaded at $4000). H has already decided the battle
(`docs/rules/combat.md`, Part 2); I decides nothing the game keeps. It may turn some tiles of the
battle map into others, shows messages for dragons turned away and gnome technology, gives orders
to the figures that have none, places both sides' figures, runs four or six rounds of movement and
attacks in which figures are routed or eliminated from the map, shows each side's losses, and
goes back to F. Every one of its draws moves the dice for the rest of the game, so their order
counts as much as anything here.

This doc states what the remake does (`src/rules/combat/battle-display.ts`), which follows the
original's code: the state block, the screen and main memory, the pauses, the RND draws (and
their count), the calls to the map routines and the map display, and the waits, with and without
a screen. It follows `docs/rules/reading.md` and does not repeat it. Where the remake differs
from the original is listed at the end.
F, which sets the figures, is `docs/rules/combat-setup.md`; H, which leaves the losses and the
battle map's number, is `docs/rules/combat.md`, Part 2; the screen is `docs/rules/screen.md`, the
map display `docs/rules/map-display.md`, the map routines `docs/rules/map-routines.md`, the
loaders `docs/rules/loader.md`. Citations are I's addresses (`L` and the address).

The doc is in two parts: **Part 1, the battle map** (the start, the tile changes, the messages,
the orders and the placing of the figures: steps 1–6), and **Part 2, the rounds and the losses**
(steps 7–11). The sections before Part 1 hold for both; those after Part 2 gather the calls, the
draws and what I leaves.

## Start and end

- **Module number:** 9 (`Module.BattleDisplay`). A `ModuleStart`.
- **When it starts:** only after H, when the battle is to be displayed (H returns 9 when the byte
  TU+633 is 0: `docs/rules/combat.md`, step 10). The loaders have loaded C.TER over the terrain
  table (TU+94), the battle map MAP*n* over NA … NA+199 (n the byte UN+1), and, with a screen,
  COMBAT.SHP's tiles and TAC.INIT's tables (`docs/rules/loader.md`, `next` = 9). **`ctx.tables`
  are TAC.INIT's**: `positionBase` $ED08, `mapBase` $E485, `slotCounts` 30 and 30, `maxX` 19,
  `maxY` 9.
- **`entry`:** ignored.
- **Returns:** 6 (`Module.Combat`, F), always, after the last screen (step 11). No other value. I
  always returns (but see "Where the remake throws", and step 6's "A free square", which
  has no bound).
- **$09:** with a screen, `poke(9, 6)` in step 11 (the original's POKE 9, 6 at L742A), and the map
  display's square before each display call (below). Headless, nothing.
- **The loaders' bytes:** I writes UN+0 (and, in principle, UN+1 on) whenever it lists a square
  with a figure on it ("Listing a square"); the loader has read UN+1 before I starts, and
  `leaveBattleDisplay` reads nothing of the state block. I never writes main memory 880.
- **The disk prompt** (INSERT BACKSIDE OF GAME DISK and its wait, L78FA–L7927, after the last
  clear) is left out (a difference from the original: see the end): step 11 ends with its
  return.

## The context

- **`files`** (required): I reads its DATA from `ctx.files('I')` with `compiledData(file)` (the
  default base, $4000), **at its first resumption, before any write, screen action or draw**, with
  or without a screen. Without `ctx.files` the module throws there, having done nothing (any
  error will do).
- **`tables`**: TAC.INIT's (above). Passed to every map routine; its `maxX` (19) and `maxY` (9)
  decide what is off the map wherever this doc says "off the map".
- **`rnd`**: the draws ("The draws"). I has no polls: it draws nothing at its waits (reading.md,
  "RND while waiting for a key").
- **`rndKey`**: never called. I draws from the stream F made current for the battle.
- **`strayRead`**: given to `mapRoutines.pages` as its `stale` reader (below, "The result pages");
  nothing else.
- **`say`** (optional): called with the texts of "What I says"; when absent, nothing is done in
  its place.
- Nothing else: no `fixes`, `originalBugs` (I asks no fix), `usrRead`, `strayImpact`, `saveDisk`,
  `whitestoneOffered`, `setWhitestoneComputer`, `playOnOffered` or `playOn`.

## I's DATA

`compiledData(ctx.files('I'))` gives 575 items. **Items 0–9** are texts, the type labels, read
into a list at step 2 (the original's A9212$), `label(k)` below:

| Item | Text | | Item | Text |
|---|---|---|---|---|
| 0 | `INF` | | 5 | `DRAGON` |
| 1 | `CAV` | | 6 | `CITADEL` |
| 2 | `FLEET` | | 7 | `LEADER` |
| 3 | `PEGASUS` | | 8 | `DRAC` |
| 4 | `GRIFFON` | | 9 | `WIZARD` |

`label(k)` for a type k above 9 is the empty text (the remake's; the original's list has an
element 10, empty, and stops with an error past it; no unit of the game has a type above 9).

**Items 10–573** are single digits, the placement tables, read two at a time (a column, then a
row) by step 6 from a **DATA pointer** that starts at item 10 and only goes forward (there is no
RESTORE in I). **Item 574** is an empty text after the last comma; read as a number it is 0. The
remake reads each item as a number by JavaScript's `Number`, 0 for a text that is not one;
past item 574 it reads the empty text, so 0 (the original would stop with OUT OF DATA: never in
play, below). The pairs, from item 10 (each pair's first item is even):

| Items | Pairs (column, row), in order |
|---|---|
| 10–29 | (7, 1) (7, 2) (7, 4) (7, 5) (7, 7) (7, 8) (2, 4) (7, 0) (7, 1) (7, 2) |
| 30–49 | (7, 3) (7, 4) (7, 5) (7, 6) (7, 7) (7, 8) (7, 9) (6, 6) (6, 3) (2, 3) |
| 50–69 | (2, 4) (2, 5) (7, 0) (7, 1) (7, 2) (7, 3) (7, 4) (7, 5) (7, 6) (7, 7) |
| 70–89 | (7, 8) (7, 9) (6, 8) (6, 7) (6, 6) (6, 3) (6, 2) (2, 3) (2, 4) (2, 5) |
| 90–109 | (7, 0) (7, 1) (7, 2) (7, 3) (7, 4) (7, 5) (7, 6) (7, 7) (7, 8) (7, 9) |
| 110–129 | (6, 9) (6, 8) (6, 7) (6, 6) (6, 5) (6, 4) (6, 3) (6, 2) (6, 1) (6, 0) |
| 130–149 | (5, 4) (2, 3) (2, 4) (2, 5) (7, 0) (7, 1) (7, 2) (7, 3) (7, 4) (7, 5) |
| 150–169 | (7, 6) (7, 7) (7, 8) (7, 9) (6, 9) (6, 8) (6, 7) (6, 6) (6, 5) (6, 4) |
| 170–189 | (6, 3) (6, 2) (6, 1) (6, 0) (5, 1) (5, 2) (5, 3) (5, 5) (5, 6) (5, 7) |
| 190–209 | (5, 8) (2, 3) (2, 4) (2, 5) (7, 1) (6, 1) (6, 4) (7, 4) (7, 7) (6, 7) |
| 210–229 | (2, 4) (7, 1) (6, 1) (5, 3) (6, 3) (7, 3) (7, 5) (6, 5) (5, 7) (6, 7) |
| 230–249 | (7, 7) (7, 9) (6, 9) (2, 3) (2, 4) (2, 5) (7, 1) (6, 1) (5, 1) (5, 3) |
| 250–269 | (6, 3) (7, 3) (7, 5) (6, 5) (5, 5) (5, 7) (6, 7) (7, 7) (7, 9) (6, 9) |
| 270–289 | (5, 9) (2, 3) (2, 4) (2, 5) (7, 1) (6, 1) (5, 1) (4, 1) (4, 3) (5, 3) |
| 290–309 | (6, 3) (7, 3) (7, 5) (6, 5) (5, 5) (4, 5) (4, 7) (5, 7) (6, 7) (7, 7) |
| 310–329 | (7, 9) (6, 9) (5, 9) (4, 9) (2, 3) (2, 4) (2, 5) (2, 6) (7, 0) (6, 0) |
| 330–349 | (5, 0) (4, 0) (3, 0) (4, 2) (5, 2) (6, 2) (7, 2) (7, 4) (6, 4) (5, 4) |
| 350–369 | (4, 4) (4, 5) (5, 5) (6, 5) (7, 5) (7, 7) (6, 7) (5, 7) (4, 7) (3, 9) |
| 370–389 | (4, 9) (5, 9) (6, 9) (7, 9) (2, 3) (2, 4) (2, 5) (2, 6) (7, 3) (6, 4) |
| 390–409 | (7, 5) (7, 7) (6, 6) (5, 5) (2, 5) (7, 1) (7, 3) (6, 2) (5, 3) (6, 4) |
| 410–429 | (5, 5) (6, 6) (7, 5) (7, 7) (7, 9) (6, 8) (5, 7) (2, 4) (2, 5) (2, 6) |
| 430–449 | (7, 1) (6, 0) (5, 1) (6, 2) (7, 3) (6, 4) (5, 3) (5, 5) (6, 6) (7, 5) |
| 450–469 | (7, 7) (6, 8) (7, 9) (5, 9) (5, 7) (2, 4) (2, 5) (2, 6) (7, 1) (6, 0) |
| 470–489 | (5, 1) (4, 0) (4, 2) (5, 3) (6, 2) (7, 3) (6, 4) (5, 5) (4, 4) (4, 6) |
| 490–509 | (5, 7) (6, 6) (7, 5) (7, 7) (6, 8) (7, 9) (5, 9) (4, 8) (2, 3) (2, 4) |
| 510–529 | (2, 5) (2, 6) (7, 1) (6, 0) (6, 1) (6, 2) (5, 1) (4, 0) (4, 2) (4, 3) |
| 530–549 | (4, 4) (5, 3) (5, 4) (5, 5) (6, 4) (7, 3) (7, 4) (7, 5) (6, 6) (7, 7) |
| 550–569 | (6, 7) (6, 8) (7, 9) (5, 9) (4, 9) (4, 8) (5, 7) (4, 6) (2, 3) (2, 4) |
| 570–573 | (2, 5) (2, 6) |

The skips of step 6 always move the pointer by an even number of items, so the pointer is always
at a pair's first item when a pair is read.

## Terms

### Sides, roles and figures

- **atk** is the attacking side, **def** = 1 − atk. Where this doc says "atk" it means the byte
  TU+1 **read at that moment** (I never writes it, so it is always the same value).
- A **role** r is 0 for the defender and 1 for the attacker; **the side of role r** is def for r =
  0 and atk for r = 1.
- **The figures.** F has listed each side's figures (`docs/rules/combat-setup.md`, step 11): role
  r has **n(r)** = the byte UN+14+r figures, numbered i = 0 to n(r) − 1. For figure (r, i):
  - its **unit** is the byte NA+260+30 × r+i;
  - its **order byte** is NA+500+30 × r+i (F set every one to 255; H set some to 15: "The orders");
  - its **loss word** is 256 × the byte NA+320+60 × r+2 × i plus the byte after it. (H wrote the
    loss words by the index of each unit in the side's list TU+252 … or TU+299 …, not by figure,
    so this is the word of list entry i, whichever unit that is: as in the original.)
  - its **slot** on the battle map is (s, i), s the side of role r: the slot's **entry** is the 4
    bytes at $ED08 + 4 × (i + 30 × s): +0 the column, +1 the row, +2 the icon, +3 the height
    (`docs/rules/map-routines.md`, "A slot's position entry"; the same address as the routines'
    with TAC.INIT). H set all 240 bytes $ED08 … $EDF7 to 255, so every slot starts off the map.
- **A figure's square** is its slot's +0 and +1; a figure at column 255 is off the map (never
  placed, or removed).

### A unit's fields

As in `docs/rules/combat-setup.md`, "Terms" (array k of u is the byte MG + 255 × k + u, a1 =
array 1 of u and so on), with I's own extractions:

- **troops** = array 0 of u + 256 × INT(a1 ÷ 128); **item** = low − 15 × INT(low ÷ 15), where
  low = a1 − 128 × INT(a1 ÷ 128);
- **nation** = (a3 modulo 128) modulo 32 (27 for none);
- **race** = a4 modulo 32;
- **ordinal** = a5 modulo 10 (the original's word 20 + ordinal is "1ST" … "10TH");
- **type** = INT(a6 ÷ 3); **owner** = a6 − 3 × type (the unit's own side as array 6 has it).

All whole numbers, exact. I reads these in groups, and **each value is kept until the next read
of its group**, whatever unit that was for (the original's variables; reading.md, "Variables").
This matters: several steps use a value set for an earlier unit. The groups (each reads the
named fields of the unit u the step names):

| Read | Sets | Original |
|---|---|---|
| **troops-and-item** | troops, item | L5862 |
| **nation-and-race** | nation, race | L5920 (with L5970) |
| **race** | race | L5970 |
| **type-and-owner** | type, owner | L59CD |
| **all fields** | troops, item, nation, race, ordinal, type, owner (in that order; it also reads arrays 2, 7, 8 and 9, unused) | L5852 |

**ordinal** is set only by "all fields" (steps 4 and 10), so in the battle (steps 7 and 8) a name
uses the ordinal of the last unit step 4 showed a message for, or 0 ("1ST") when it showed none.
**type** and **owner** carry from one figure to the next (steps 7.3 and 9).

### Squares and directions

- **Off the map**: a column below 0 or above `ctx.tables.maxX` (19), or a row below 0 or above
  `ctx.tables.maxY` (9).
- **I's directions** are 1–8: 1 N, 2 NE, 3 E, 4 SE, 5 S, 6 SW, 7 W, 8 NW (with the game's DT
  table), and I passes d − 1 to DRAW.F (its 0–7). **The square in direction d of (x, y)** (L54E3)
  is (x + (the byte TU+687+d) − 1, y + (the byte TU+695+d) − 1): each byte read, then 1 taken
  from it, as in F ("The neighbours"). I reads the bytes at each use; in the starting data they
  give, for d = 1 to 8, (0, −1), (1, −1), (1, 0), (1, 1), (0, 1), (−1, 1), (−1, 0), (−1, −1). I
  also asks d = 9 (step 7.4): the bytes TU+696 and TU+704, which in the starting data give (−1,
  3).
- **The terrain of (x, y)** (L5708; L5736 is the same): c = `mapRoutines.tile(x, y)` (with
  `ctx.state` and `ctx.tables`: **the battle map**, at $E485 + 20 × y + x; never `tileCode`, which
  reads the main map); the **terrain** is the byte TU+94+c (C.TER, loaded over the terrain table).
  I keeps c (the original's PEEK(841)) as **the last tile** and the terrain as **the last terrain**
  (the original's V93BB). x and y are passed as they are (step 10 can pass a square off the map;
  `tile` takes any coordinates).
- **Impassable** terrain: 7, 9 or 14.
- **Listing a square (x, y)** (L5699): `mapRoutines.unitsInSquare(x AND 255, y AND 255)` (the
  coordinates taken modulo 256; every square I lists is on the map, so this changes nothing), then
  the pages' `square` with the list. Then, for i from 0 while the byte $0880 + i of the pages (a
  direct read of `p08[128 + i]`) is below 255, the state block's byte UN+i is set to it, in order;
  **n** is the number of bytes set. (So UN+0 … UN+n − 1 get the listed units' slots; with 128
  units listed the read at $0880 + 128 is past `p08` and ends the loop.) Then the side of the first
  entry is read from `p08[0]` (unused). In the battle a square never holds more than one figure
  (steps 6.2.4 and 7.4 never put a figure where one is), so n is 0 or 1 and only UN+0 is ever
  written.
- **Enemies around (x, y) for side s** (L5764): z = `mapRoutines.zoneOfControl(s, x, y)`; the
  pages' `zoc` with z; **inZoc** = 1 if `z.total` is not 0, else 0. (The original also POKEs 800,
  $08, $09 and 837 here: "Where the remake differs from the original".)
- **The search** (L57AF far, L5C87 near), for figure index i of side s from (x, y), with range
  rng and budget b: hits = `mapRoutines.searchUnits` with `originSlot` i, `originSide` s,
  `targetSide` 1 − s, `x` x, `y` y, `budget` b, `facing` 0, `arcTest` 128, `range` rng,
  `defaultHeight` 5, `stopAtFirst` 0; the pages' `search` with hits. **found** = 1 if the pages'
  `read(2304)` (the count at $0900) is above 0, else 0. When found is 1, **the nearest** is the
  pages' `read(2305)` (the slot at $0901, the first hit's). The far search has rng 8 and b 99, the
  near one rng 3 and b 4.
- **The distance and the heading** from (x, y) to a goal (gx, gy) (L5D9F): adx = |x − gx|, ady
  = |y − gy|, **dist** = the larger (adx when they are equal); **down** = 1 if gy > y, else 0. The
  **heading** is worked out by one of two rules:
  - **the plain rule** (L5D2A): if ady > 2 × adx, 1 + 4 × down (N or S); else if adx > 2 × ady, 3
    + 4 × (1 if gx < x, else 0) (E or W); else 8 − 2 × down (NW or SW), replaced by 2 + 2 × down
    (NE or SE) when gx > x;
  - **the step rule** (L5EE8): when dist is 1: if adx is 0, 1 + 4 × down; else if ady is 0, 3 + 4
    × (1 if gx < x); else the diagonal as in the plain rule. When dist is not 1: the plain rule.

  (At dist 0 both give 8; every caller then ignores it.)

### The result pages

I makes one pages object at its first resumption, `mapRoutines.pages(ctx.strayRead)` (no reader
when the context has none), and fills it after each listing, zone of control and search as above.
It reads only `p08[0]`, `p08[128 + i]` (after a listing, directly) and `read(2304)`, `read(2305)`
(after a search). Every byte it reads has been written by the fill just before, so the pages'
`stale` reader is never called in I (`drawf-pages`, below, has no effect here). I never `poke`s
the pages.

### The name (L5B1B)

"The name" of a unit u is printed where the cursor is, from the fields as last read (above) and
the values the step names: u, the figure index i and side s, the square (x, y), and **quiet**
(the original's V9115: 0 until step 10 sets it to 1). In order:

1. If race is 11: race = 10 (the variable is changed; nothing reads race again before the next
   read of it).
2. With a screen only, from here on:
   1. If nation is not 27: word(nation + 77), then print ` `.
   2. If type is 7: w = 77 + the byte TU+165+u (the original's TU + 384 + (u − 219)); if w is
      above 101 and is not 104: word(w).
   3. If type is not 7: word(ordinal + 20); then, if race is below 22: print ` `, word(race + 30).
   4. Print ` `, then print label(type).
   5. If quiet is 1: done. Otherwise **the flash**: a = $ED0A + 4 × (i + 30 × s) (the slot's +2);
      v = the state block's byte a (read with `memory`); the byte a is set to (v + 1) modulo 256
      (`ctx.state.poke`); the cursor at (x, y); `delay(200)`; the byte a is set to v again; the
      cursor at (x, y) again.

**word(k)** (L54AB) is `poke(0, k)`, `poke(44, 83)`, `poke(45, 222)`, `call(3537)` (a word of
WL2.DAT; `screen.md`). **The cursor at (x, y)** (L55FB) is `poke(8, x)`, `poke(9, y)`,
`call(3492)`. **The square at (x, y)** (L6D86 and others) is `poke(8, x)`, `poke(9, y)`,
`call(3531)`. All three are screen actions.

Headless the name does step 1 only: the flash's two writes to the state block are made only with
a screen. (The original's flash POKEs v + 1, which is 256 for an icon of 255; its POKE stores the
low byte, 0, as the remake's modulo does.)

### Rows and columns

"Row r, column c" is `vtab(r)` then `htab(c)`, in that order, as the original gives them; with a
screen only.

### The pauses

- **The short pause** (L74DD): `mark(0x74dd)`, `normal()`, `delay(1000 + 500 × the byte UN+30)`.
- **The message pause** (L7896): `mark(0x7896)`, `delay(3000 + 500 × the byte UN+30)` (the
  original's loop runs from 0, one pass more: the count is the remake's), `call(3549)`.
- **The clear frame** (L53B1): with a screen, `home()`, `call(3528)`, `boxAt(0, 0, 39, 23)`;
  headless, `drawBox(ctx.state, 39)` (the state block's $FCA7 set to 39) in its place.

All are screen actions (skipped headless, but for the clear frame's `drawBox`). UN+30 is read when
the pause is made.

### The removal (L7463)

The removal of figure index i of side "owner" (the unit's **owner** as last read, which is not
always the figure's side: step 7.3), with (x, y) the square the step names and **troops** the
value the step names:

1. ox, oy = the bytes +0 and +1 of the entry $ED08 + 4 × (i + 30 × owner) (before the removal).
2. `mapRoutines.removeUnit(owner, i)` (the routine takes an owner of 2 as side 1; owner is 0 or 1
   for every battle unit known).
3. With a screen: `poke(235, i)`, `poke(8, x)`, `poke(9, y)`, `poke(251, owner)`,
   `changedSquare(ox, oy)` (the map display's member: it draws nothing when ox is past 19).
4. If troops is 999: troops = 0; done (no message).
5. The message: m = `UNIT ELIMINATED!!` when troops is 0, else `UNIT ROUTED!!`. `say(m)`; with a
   screen, row 24, column 1 (`vtab(24)`, `htab(1)`), print m (the line not ended).

## Part 1: the battle map

### 1. The start (L5130)

At the first resumption, before anything else: the DATA is read (above) and the pages object
made. Then, read from the state block and kept for the whole run:

- **mapNo** = the byte UN+1; **battleTerrain** = the byte UN (H's battle terrain); **gnome** =
  the byte UN+2 (0 none, 2 failed, 4 worked); **again** = the byte UN+5 (H's msg: **always 0 when I
  runs**, since H sets it only after its attack again's "If text is 0: done", `docs/rules/combat.md`,
  step 8, and I runs only with text 0; step 11.2 is kept as the code has it, and is never reached in
  play); **defRetreated** = the
  byte UN+18; **attRetreated** = the byte UN+19 (H's retreats, 1 or 0, over F's bonuses);
  **defCount** = the byte UN+16; **attCount** = the byte UN+17.

(The original also reads TU+290, TU, UN+3, UN+4 and TU+298 here, and uses none of them.) Then,
with a screen, `call(3528)` (L532C).

### 2. The labels and the tile changes (L7506–L762B)

1. The labels: items 0–9 (above).
2. **Unless mapNo is 5, 6 or 7, or 14, 15 or 16**: for each i from 0 to 199, in order: if the
   byte NA+i is 5:
   1. r = 100 × RND, stored (one draw). If r is below 92: next i.
   2. r = 100 × RND, stored (a second draw). The byte NA+i is set to 1 + 2 × (1 if r > 60) + 31 ×
      (1 if r > 90): 1 when r is at most 60, 3 when above 60 and at most 90, 34 when above 90.

   (The byte compared is the whole map byte; the map as loaded has no occupied flags, so a 5 is
   tile 5.) Both comparisons are of the stored value ("FAC cases").

### 3. The battle map shown (L541B)

With a screen: `home()`, `call(3528)`, `poke(3225, 1)`, `poke(801, 0)`, `poke(798, 0)`,
`poke(837, 255)`, `poke(843, 255)`, `poke(8, 0)`, `poke(9, 0)`, `call(3534)` (the window centred
on (0, 0): with TAC.INIT the whole battle map, drawn with no figures on it yet). These are main
memory's bytes only: 3225 is $0C99, the table file's `twoWay` byte, already 1 in TAC.INIT, and 843
is $034B, the search's `arcTest`; `ctx.tables` is not touched, and the searches of steps 7.4 and 8
take their parameters as the arguments this doc gives (`arcTest` 128), whatever main memory holds.

### 4. The messages: dragons turned away, gnome technology (L7640–L7732)

For p = 0, then 1 (p is the role of the figures looked at):

1. s = atk when p is 0, def when p is 1 (**the other way round from the role's side**: the
   original's; it only changes which slot's entry steps 4 and the name read, all of which are 255
   here).
2. For i from 0 to n(p) − 1 (at least once; the limit read once, here), each with u = the byte
   NA+260+30 × p+i:
   1. show = no.
   2. If gnome is above 0: troops-and-item of u; if item is 1, 5 or 11: gnome = 0 and show = yes.
   3. If show is no and the order byte NA+500+30 × p+i is 255: next i.
   4. All fields of u. Then (x, y) = slot (s, i)'s +0 and +1 (with step 4's reversed s), which are
      (255, 255), H having cleared every entry. (The original also decodes the order byte here, as
      step 7.2.3 does; nothing reads those values before 7.2.3 decodes it again, so an
      implementation may leave it out.)
   5. If item is 0 (the item just read): **the orb message**. `say('TURNED AWAY BY DRAGON
      ORB!!')`. With a screen: `call(3549)`; row 21, column 1; the name of u (index i, side s,
      square (x, y), quiet 0, so with the flash: the icon byte is 255, written 0 and back, and the
      cursor is asked at (255, 255), where the display draws nothing); row 22, column 1; print
      `TURNED AWAY BY DRAGON ORB!!` and end the line.
   6. Otherwise: **the gnome message**. `say('GNOME TECHNOLOGY')`. With a screen: `inverse()`;
      `call(3549)`; row 22 (`vtab(22)`), column 10 − gnome (`htab`); print `GNOME TECHNOLOGY `;
      print `SUCCESSFUL!!` when gnome is 4, else `FAILED!!`; end the line. **`normal()` is not
      called**: the video stays inverse until the next `normal()` (step 8's short pause, or step
      10's heading). So an orb message for a later figure of step 4 is printed in inverse too:
      its `call(3549)`, its name and its text, with no `normal()` before them.
   7. The message pause (with a screen).

So a gnome message comes for the first figure (in this order) whose unit holds item 1, 5 or 11
when gnome is above 0, and since gnome is 0 from then on it always says `FAILED!!`, at column 10.
An orb message comes for each figure whose order byte is not 255: H marks with 15 the order byte
NA+500+i of figure i **of the defenders' numbering** for each dragon turned away
(`docs/rules/combat.md`, "The orb", step 3), so for an attacking dragon the message names the
defender's figure i; and when that figure's unit holds an item (not 0) the message is the gnome
one, with the current gnome value (`SUCCESSFUL!!` at column 6 when it is 4). As in the original.

### 5. The orders (L773B–L786A)

The figures with no order (byte 255) get one. Each order byte is **o = stance + 3 × speed + 9 ×
row**: stance 0 retreat, 1 hold, 2 advance; speed the extra steps a round (steps 7.3–7.4); row
0, 1, 2 for the goal rows 1, 4 and 8.

1. The defenders: ord = the byte UN+12 (the defender's order, 0–2). For i from 0 to the byte
   UN+14 − 1 (at least once): if the byte NA+500+i is 255: k = INT(3 × RND) (one draw); the byte
   NA+500+i is set to ord + 3 × ord + 9 × k.
2. The attackers: for i from 0 to the byte UN+15 − 1 (at least once): if the byte NA+530+i is
   255: k = INT(3 × RND) (one draw); the byte NA+530+i is set to 2 + 3 × 2 + 9 × k.

(The original reads UN+13, the attacker's order, and does not use it: every attacking figure
advances with speed 2.) A byte H set to 15 keeps it: stance 0, speed 2, row 1.

### 6. The figures placed (L6483–L68EF)

1. **Terrain t** = battleTerrain. **fortTerrain** = yes when t is 9, or t is 14, 15,
   16 or 18.
2. For r = 0 (the defenders), then r = 1 (the attackers), with s the side of role r and **count**
   = n(r), the byte UN+14+r read afresh as each role starts (not the listing's n of "A free
   square", which is another value):
   1. **The DATA skip**, unless r is 0 and fortTerrain: k = 14 × (1 if count > 7) + 44 × (1 if
      count > 15) + 80 × (1 if count > 18) + 128 × (1 if count > 24); k items are read and
      dropped (the pointer
      moves on by k). (The original also skips 188 × V9062 items first; V9062 is never set, so
      never.) **The pointer carries on from where r = 0 left it**: the attackers' skip and pairs
      start after whatever the defenders read.
   2. For i from 0 to count − 1 (at least once; the limit fixed here), with u = the byte
      NA+260+30 × r+i:
      1. The last terrain = t. (In the original the layout test of 6.2.3 reads the last terrain,
         which 6.2.4's terrain lookups change; this reset makes it t again for each figure. The
         doc writes 6.2.3 with t, so an implementation that does the same needs no reset.)
      2. Race of u; type-and-owner of u.
      3. **The square to try** (cx, cy) (L60F8):
         - **No layout** when t is below 9, or 13, or 17, or above 18, or when r is 1 and t is
           not 15: cx, cy = the next two DATA items (column, then row); when s is 0, cx = 19 −
           cx.
         - **Otherwise a layout**: g = (1 if t > 9) + (1 if t > 14) + (1 if t > 15) + (1 if t >
           16); the layout is entry s + 1 + 2 × g of the table below. If its length is at most 3
           × i: (cx, cy) = (15, 5). Otherwise cx = the number in its characters 3i and 3i + 1
           (from 0, two digits), cy = its character 3i + 2.
      4. **A free square near (cx, cy)** (L639C): below. It gives (x, y).
      5. **The icon** (L66CE), with ty = type and ra = race (of u, just read): 44 × (ty = 1) + 36
         × (ty = 2) + 46 × (ty = 3) + 48 × (ty = 4) + 94 × (ty = 5) + 38 × (ty = 7) + 92 × (ty =
         8) + 40 × (ty = 9) + 42 × (ty = 0 and (ra = 2, or ra = 10 or 11)) + 50 × (ra = 8) + 52 ×
         (ra = 9) + 54 × (ra = 12) + 56 × (ra = 13) + 58 × (ra = 14) + 62 × (ra = 15) + 60 × (ra =
         16) + 30 × s − s × 60 × (ty = 5), each test 1 or 0. (So 30 more for Whitestone's figures,
         and 30 less, 64, for Whitestone's dragons; every sum is a byte.)
      6. The slot's +2 (the byte $ED0A + 4 × (i + 30 × s)) is set to the icon, then its +3 to 5.
      7. free = yes when the slot's +0 and +1 are both 255 (read now).
      8. `mapRoutines.placeUnit(s, i, x, y)` (writes the slot's +0, +1 and the square's occupied
         flag).
      9. With a screen: `poke(8, x)`, `poke(9, y)`, `poke(251, s)`, `poke(235, i)`; if free, x is
         at most 19 and y at most 9, `changedSquare()` (no arguments); then `call(3531)`.

**The layouts** (L621C–L6269), by entry (side 0 the odd entries, side 1 the even): three digits a
figure, the column (two digits) then the row (one):

| Entry | t | Side | Layout | Squares |
|---|---|---|---|---|
| 1 | 9 | 0 | `113114124123133143` | (11, 3) (11, 4) (12, 4) (12, 3) (13, 3) (14, 3) |
| 2 | 9 | 1 | `073074064054053063` | (7, 3) (7, 4) (6, 4) (5, 4) (5, 3) (6, 3) |
| 3 | 10–12, 14 | 0 | `144165163143145153154155164173174175` | (14, 4) (16, 5) (16, 3) (14, 3) (14, 5) (15, 3) (15, 4) (15, 5) (16, 4) (17, 3) (17, 4) (17, 5) |
| 4 | 10–12, 14 | 1 | `044035023015043045033025034024014013` | (4, 4) (3, 5) (2, 3) (1, 5) (4, 3) (4, 5) (3, 3) (2, 5) (3, 4) (2, 4) (1, 4) (1, 3) |
| 5 | 15 | 0 | `157122156132142136146` | (15, 7) (12, 2) (15, 6) (13, 2) (14, 2) (13, 6) (14, 6) |
| 6 | 15 | 1 | `042087067032077022057` | (4, 2) (8, 7) (6, 7) (3, 2) (7, 7) (2, 2) (5, 7) |
| 7 | 16 | 0 | as entry 3 | |
| 8 | 16 | 1 | as entry 4 | |
| 9 | 18 | 0 | `124143141144154152134142153151` | (12, 4) (14, 3) (14, 1) (14, 4) (15, 4) (15, 2) (13, 4) (14, 2) (15, 3) (15, 1) |
| 10 | 18 | 1 | `035054036044025026034024` | (3, 5) (5, 4) (3, 6) (4, 4) (2, 5) (2, 6) (3, 4) (2, 4) |

So the defenders have a layout on t 9–12, 14, 15, 16 and 18, the attackers only on t 15. On t 10,
11 and 12 the defenders skip DATA (6.2.1, since fortTerrain is no) but read no pairs. Figures past
a layout's end all try (15, 5), on either side. The entry is always 1–10, so a layout is always
chosen; the remake keeps the last one chosen from one figure to the next (the original's
string variable), which never matters.

**A free square near (cx, cy)** (L639C), for side s:

1. d = 0; (tx, ty) = (cx, cy).
2. **Test (tx, ty)**: list the square (writes UN+0 …); if n is 1, it is taken. Otherwise the
   terrain of (tx, ty); if it is impassable, it is taken. Otherwise **(x, y) = (tx, ty)**: done.
   ("Taken" squares go to step 3. A square with two or more units would pass the first test; none
   arises.)
3. d = d + 1. If d is above 8: step 4. Otherwise (tx, ty) = the square in direction d of **(cx,
   cy)** (always the centre, not the last square tried); if it is off the map, step 3 again;
   otherwise step 2.
4. **None free around the centre**: the goal is (18 − 18 × s, 5); the distance and heading from
   (cx, cy) by the plain rule. If dist is above 0: (cx, cy) = the square in the heading's
   direction of (cx, cy) (not tested for the map's edge: it always is on the map, since it steps
   towards a square on the map). Otherwise (the centre is the goal): cx = 12 − 5 × s, cy = INT(2 +
   6 × RND) (one draw: "FAC cases"). Then step 1 again.

There is no limit: with no free passable square on the battle map the remake, like the
original, goes round for ever (60 figures on 200 squares never come near it). The DATA columns
(2–7, so 12–17 for side 0) and the layouts all lie on the map, so every centre is on the map and
the listing's AND 255 changes nothing.

**How far the DATA reaches.** Side 0's columns are mirrored, so the Highlord's figures stand on
the right and Whitestone's on the left. The defenders read at most 2 × 24 items after a skip of at
most 138 (a defending square holds at most 11 display units, so n(0) ≤ 24: F's figure total is at
most 24 for 11 units, or 7 on F's own fort terrain, which is F's test on the terrain F last looked
up, `docs/rules/combat-setup.md`, step 11, not I's fortTerrain; either way at most 24), and the
attackers at
most 266 + 60 more: item 10 + 138 + 48 + 266 + 60 = 522, inside the 564 digits. Past item 573 the
remake reads 0 (above).

## Part 2: the rounds and the losses

### 7. The rounds (L68F4–L70C5)

**round** = 0. Then, repeatedly:

1. **The moves** (step 7.1 to 7.4).
2. If onField is 0 (below): step 10 (the losses).
3. **The attacks** (step 8).
4. round = round + 1. If round is below 4 + 2 × (1 if defRetreated is 1 or attRetreated is 1):
   back to 1. Otherwise step 10.

So four rounds, or six when either side retreated in H, unless one side has left the field.

#### 7.1 The moves of a round (L68FA–L6DC6)

For q = 0 (the defenders), then q = 1 (the attackers):

1. **onField** = 0.
2. For i from 0 to n(q) − 1 (at least once; the limit read once, here): the move of figure (q,
   i), step 7.2.
3. If onField is 0: the moves end here (the attackers do not move when no defender is on the
   field), and so does the round's check above.

onField after the moves is the attackers' count (or 0 from the defenders').

#### 7.2 One figure's move, to its first roll (L694B–L6A7E)

1. s = atk, then s = 1 − s when q is 0 (the side of role q). u = the byte NA+260+30 × q+i.
2. The figure's loss word (not used by the move; it is kept, the original's V90FC).
3. **The orders**: o = the order byte NA+500+30 × q+i; row = INT(o ÷ 9); rest = o − 9 × row;
   speed = INT(rest ÷ 3); stance = rest − 3 × speed. (x, y) = the figure's square, slot (s, i).
4. onField = onField + 1 if x is below 20.
5. If round is 3 and either (q is 0 and defRetreated is 1) or (q is 1 and attRetreated is 1): the
   order byte is set to 3 + 9 × row (stance 0, speed 1: a retreat), and step 3 is done again (so
   the new byte is decoded and the square read again). Then on to step 6: onField is **not**
   counted again, and step 5 is not tested again. This is made for figures off the map too.
6. If x is 255: the move ends.
7. If q is 0: the terrain of (x, y); if the last tile is 0, the move ends. (A defender on tile 0
   never moves.)
8. **The first roll** (L6A35): r = 100 × RND, stored (one draw).
   - If r is above 10: if stance is 1, the move ends; otherwise go on (stance 0 or 2).
   - If r is at most 10: old = stance; speed = 0; stance = 0; if old is 2, the move ends;
     otherwise go on (now retreating, one step). These changes are not written back.
9. Go on to 7.3.

#### 7.3 Off the field, and the goal (L6A83–L6B8C)

1. troops = 0 (the variable the removal reads).
2. **Off its own edge**: if (x is 0 and s is 1) or (x is 19 and s is 0): troops = 999; the
   removal of index i, with **owner as last read** (not this unit's: the move has read no type
   and owner of u yet, so it is the one left by the last read of that group, which may be the
   other side's), at (x, y); onField = onField − 1; the move ends. (No message: troops was 999.)
3. lastDir = 99 (the original's V90E3).
4. **The goal**: goalY = 1 + 3 × (1 if row is 1) + 7 × (1 if row is 2) (1, 4 or 8). goalX = 0
   when (s is 0 and stance is 2) or (s is 1 and stance is 0); goalX = 19 when (s is 1 and stance
   is 2) or (s is 0 and stance is 0). (Stance is 0 or 2 here, so one of the two holds: advancing
   goes to the enemy's edge, retreating to the side's own.)
5. Step 7.4.

#### 7.4 The steps (L6B8F–L6DA1)

Repeatedly:

1. **Near the enemy's edge** (L6B8F): unless (x is above 3 and s is 0) or (x is below 16 and s is
   1):
   1. If x is below s or above 18 + s: the move ends (never: such columns are not near the
      enemy's edge).
   2. The search, far (range 8, budget 99), for index i of side s from (x, y). If found is 0:
      the move ends (no square redrawn).
   3. The goal is the nearest enemy's square: e = the nearest + 30 × (1 − s); goalX, goalY = the
      bytes $ED08 + 4 × e and the byte after it. (goalX and goalY are the module's own variables:
      a later pass of this move that is not near the enemy's edge keeps this goal; only 7.3.4, at
      the next figure's move, sets them afresh.)
2. **The zone test** (L6C3B): race of u; type-and-owner of u (now this unit's); enemies around
   (x, y) for side s (inZoc). hold = 1 if stance is above 0 and inZoc is 1. r = 100 × RND, stored
   (one draw, **always**, whatever hold is). If hold is 1 and r is above 5 + 10 × (1 if type is 5):
   the square at (x, y), and the move ends. (A figure that is not retreating stays in an enemy's
   zone 95% of the time, a dragon 85%.)
3. The distance and heading from (x, y) to (goalX, goalY), by the step rule. dir = heading; tries
   = 0. If dist is 0: the square at (x, y), and the move ends.
4. **One step** (below).
5. speed = speed − 1. If speed is 0 or more: back to 1. Otherwise the square at (x, y), and the
   move ends.

So a figure makes up to speed + 1 steps a round, rolls once at the zone test before each, and
looks again for the nearest enemy before each step while it is within four columns of the
enemy's edge.

**One step** (L5F6A, with the retries L6CDD), in direction dir:

1. (nx, ny) = the square in direction dir of (x, y). If it is off the map: retry.
2. If dir is lastDir − 4 or lastDir + 4 (straight back): retry.
3. List (nx, ny) (writes UN+0 …). If n is above 0: retry.
4. The terrain of (nx, ny); **stepTerrain** = the last terrain (the original's V90DE; nothing reads it before step 8.4 sets that variable again); the terrain
   of (nx, ny) again (L5736: the same call, the same result); enemies around (nx, ny) for side s:
   **enemyNear** = inZoc.
5. If the terrain is impassable: retry.
6. If enemyNear is 1, and not (type is 3, 4 or 5 and defRetreated is 1), and the terrain is 2, 3,
   5, 11 or 16: speed = 0 and the step ends without moving. (A figure does not walk into rough ground
   next to an enemy; fliers may when the defender retreated.)
7. **The move** (L607D): ox, oy = slot (s, i)'s +0 and +1; [rx, ry] = `mapRoutines.moveOneSquare(s,
   i, dir − 1)`. With a screen: `poke(8, x)`, `poke(9, y)`, `poke(235, i)`, `poke(804, 1)`,
   `poke(800, s)`, `poke(799, dir − 1)`, `movedUnit(ox, oy)`. Then lastDir = dir; nx, ny = x, y
   (the old square: only a leftover for step 10's terrain lookup); x, y = rx, ry (the routine's
   result; it is never `undefined` here, and the remake would keep x and y if it were). The
   step ends.

**Retry**: tries = tries + 1. If tries is above 4: speed = 0, and the step ends without moving.
Otherwise dir = heading + INT((tries + 1) ÷ 2) × (2 × (tries − 2 × INT(tries ÷ 2)) − 1) (heading
+ 1, − 1, + 2, − 2 for tries 1–4); if dir is above 8, dir = dir − 8; then, if dir is below 1, dir
= **8 − dir** (the original's: 0 becomes 8, but −1 becomes **9**). Then step 1 again with the new
dir.

**Direction 9.** With heading 1 (N), the fourth retry gives dir 9. Step 1 then takes the square in
direction 9 (the bytes TU+696 and TU+704: (x − 1, y + 3) with the starting data), and, if steps
1–6 pass, the move calls `moveOneSquare(s, i, 8)`: a direction outside 0–7 makes no part, so the
unit is removed and placed back on its own square, and [rx, ry] is that square. The display gets
`poke(799, 8)`; the remake's `movedUnit` takes it as 0 (north): see "Where the remake differs
from the original". lastDir is then 9.

### 8. The attacks of a round (L6DCB–L7091)

For p = 0 (the defenders), then p = 1 (the attackers); for i from 0 to n(p) − 1 (at least once;
the limit read once):

1. s = atk, then s = 1 − atk when p is 0 (atk read again). u = the byte NA+260+30 × p+i.
2. The figure's loss word (kept; not used for the attacker). Its orders and square (x, y) (as
   7.2.3).
3. If x is 255: next i.
4. Nation-and-race of u; type-and-owner of u; **attType** = type (the original's V90DE again).
5. The search, near (range 3, budget 4), for index i of side s from (x, y). If found is 0: next i.
6. ax, ay = x, y (the attacker's square).
7. **The strategic square's terrain** (computed, never used): k = array 7 of u + 180 × s; sx, sy
   = the bytes UD + 4 × k and the byte after it; b = the byte at $EDF8 + sx + 70 × sy, read with
   `ctx.state.memory` (the address taken modulo 65,536; below $D000 it reads through the state
   block's `stray` hook, 0 without one: a carried unit's (255, 255) reads there); then g = b − 128
   × (1 if b > 127) and a bonus of 7 or 8 from g. Nothing reads it: an implementation may leave
   it out, as the reads change nothing.
8. j = the nearest; e = j + 30 × (1 − s); the target's square, gx, gy = the bytes $ED08 + 4 × e
   and the byte after it. In the original these go into goalX and goalY too, and the distance
   (dist, adx, ady) is worked out to it; no heading is. Nothing reads any of them before 7.3.4 and
   7.4.3 set them again at the next move, so an implementation may leave this out.
9. With a screen: `call(3549)`; row 21, column 1; the name of u (index i, side s, square (x, y),
   quiet 0: with the flash at the attacker); print ` ATTACKS ` and end the line. (Headless the
   remake does nothing here, not even the name's step 1; there is no difference either way, since
   8.10 reads race again before anything uses it.)
10. **The target** is figure j of role 1 − p, side 1 − s: u = the byte NA+260+30 × (1 − p)+j; its
    loss word **loss**; its orders and square (x, y) (now the target's); nation-and-race of u;
    type-and-owner of u (now the target's type and owner).
11. **The hit** (L70CD):
    1. troops-and-item of u. If troops is at most loss: troops = 0.
    2. With a screen: row 23, column 1. The name of u (index j, side 1 − s, square (x, y), quiet
       0: the flash at the target; headless only its step 1). With a screen: print ` HIT` and end
       the line.
    3. r = RND (one draw). **If round is below 2 + r × (2 + 2 × defRetreated)** (the remake's
       stored value: "FAC cases"): the short pause, and the hit ends (a light hit: nothing more).
    4. If troops is 0: the removal of index j (owner the target's), at (x, y), with troops 0:
       `UNIT ELIMINATED!!`.
    5. If type (the target's) is not 5 and defRetreated is 1: r = 100 × RND, stored (one draw); if
       r is below 40 + 50 × (1 if attType is 5): the removal of index j, at (x, y), with troops as
       it is (`UNIT ELIMINATED!!` when 0, else `UNIT ROUTED!!`).
    6. The short pause.
12. With a screen: the square at (ax, ay), then the square at (x, y) (the target's, as read in
    step 10).

So rounds 0 and 1 (and round 2, but for a draw of 0) only show the attacks; from round 3 a hit may
eliminate a target whose troops are at most its figure's loss word, and, when the defender
retreated, rout any target but a dragon, 40% of the time (90% when the attacker is a dragon),
whichever side it is on. A target eliminated in 11.4 and routed in 11.5 is removed twice: the
second removal finds it off the map and changes nothing in the state, and the display draws
nothing (ox is 255); the message is printed again.

### 9. The removals in the moves

Step 7.3's removal uses **owner**, one variable for the whole run (0 when I starts), which every
"type-and-owner" or "all fields" read sets to that unit's owner, and nothing else sets. Those reads
are, in the order the run makes them:

- step 4.4 (all fields, for each figure with a message);
- step 6.2.2 (type-and-owner, for each figure placed);
- step 7.4.2 (type-and-owner, at each zone test of a move);
- step 8.4 (type-and-owner, for each attacking figure on the map, whether or not it finds an
  enemy);
- step 8.10 (type-and-owner, for each target);
- step 10 (all fields, for each losses entry: after the last removal, so it never matters).

At step 7.3.2 owner is whatever the last of these left: in round 0 the last figure placed (or a
later zone test), afterwards the previous figure's zone test, or, for figures whose moves ended
before their zone test, an earlier one, or step 8's last attacker or target. When that owner is
not the figure's side, `removeUnit` takes off figure i **of the other
side** (if on the map) and the display redraws that one's square, while the figure that reached
its edge stays where it is. As in the original.

### 10. The losses (L7198–L741E)

1. The clear frame. quiet = 1.
2. s = 1 − atk. The terrain of the square last looked at: in the original its V91E1 and V91D7,
   one pair of variables set by many steps (6.2.4's tries, 7.2.7, 7.4.1, 7.4.2, each try of one
   step and the move's old square in 7.4 (nx, ny), and in step 8 the attacker's square before its
   search and then the target's square). The result is not used, and `tile` changes nothing, so
   nothing can tell which square it is (it may even be off the map, from a last try): an
   implementation may make this call with the last such square or leave it out.
3. **The heading** (L55B7) for s: with a screen, row 3, column 3; `inverse()`; word(s); print
   ` COMBAT UNITS:` and end the line; `normal()`.
4. **The defenders**: for k from 0 to defCount − 1 (at least once), each with u = the byte
   TU+252+k:
   1. All fields of u. loss = 256 × the byte NA+320+2 × k + the byte NA+321+2 × k (here by list
      entry, as H wrote it). line = k, or k − 16 when k is above 15.
   2. With a screen: row 5 + line, column 3; the name of u (quiet: no flash); print ` `; then: if
      loss is 0, print `NO LOSSES`; else if troops is above 0, print `LOST `, the number loss
      (`num`), then print two spaces; else `inverse()`, print `ELIM`, `normal()`. No line is
      ended (no `cr`): the next entry's `vtab` and `htab` move the cursor.
   3. If k is 15 or k is defCount − 1: with a screen, row 22, column 3, print `PRESS <SPACE> TO
      CONTINUE` and end the line; **the wait** (below); then the clear frame.
   4. If k is 15 and defCount is above 16: the heading for s again.
5. s = atk. The heading for s.
6. **The attackers**: as step 4, with attCount, the list TU+299+k and the loss words at NA+380+2 ×
   k.

**The wait** (L5656): yield `{ kind: 'space', screen: 'defender losses' }` in step 4, `{ kind:
'space', screen: 'attacker losses' }` in step 6 (no `side`; a new object each time). Key 32:
the wait ends. Any other key: the same wait again, nothing drawn and nothing drawn from RND.

Each screen holds 16 entries (rows 5–20). With 17 to 32 entries the second screen holds entries
16–31; past 32 (not known in play) the rows run on (row 5 + k − 16, passed to `vtab` as it is)
with no wait until the last entry, and the remake's `vtab` throws at row 25. With
a count of 0 (never: a battle has a unit on each side) entry 0 is shown and no wait comes (k is
neither 15 nor −1).

### 11. The end (L742A–L7460, L78FA)

1. With a screen: `poke(9, 6)`.
2. If again is not 0 (never in play: H leaves UN+5 at 0 whenever I runs, step 1): the clear
   frame; `say('ATTACKING FORCES MAY ATTACK AGAIN!!')`; with a screen, row 12, column 3,
   `inverse()`, print `ATTACKING FORCES MAY ATTACK AGAIN!!` and end the line; the short pause.
3. With a screen: `home()`, `call(3528)`.
4. Return 6.

## Headless

Without a screen I does all of the above but the screen actions, the pauses and the flash's two
writes. In place of each clear frame it sets $FCA7 to 39 with `drawBox` (step 10's first, after
each wait, and step 11's). Everything else is the same: the DATA, the state writes (the tile
changes, the orders, the icons and heights, the placing, moving and removing, the listings' UN+i,
the round-3 retreats), the draws, the calls to the map routines and the pages, the `say` calls,
the waits (the same, in the same order) and the return.

## Calls to the foundations

`mapRoutines` (`src/rules/map/routines.ts`; every routine but `pages` with `ctx.state` and
`ctx.tables`): `pages`,
`tile`, `unitsInSquare`, `zoneOfControl`, `searchUnits`, `placeUnit`, `moveOneSquare`,
`removeUnit`; with a screen, the map display's `changedSquare` and `movedUnit`
(`ctx.screen.map`), and `call(3534)`, `call(3531)`, `call(3492)` for the centring, the square and
the cursor. In order, in their places above:

1. Step 1: `pages(ctx.strayRead)`.
2. Step 3, with a screen: `call(3534)`.
3. Step 4, for each orb message with a screen: the name's cursor at (255, 255), twice.
4. Step 6, for each figure: in "A free square", for each square tested: `unitsInSquare`
   (then `square`), and when n is not 1, `tile`; then `placeUnit(s, i, x, y)`; with a screen,
   `changedSquare()` (when free and on the map) and `call(3531)`.
5. Step 7.2, for each defender figure on the map: `tile(x, y)`.
6. Step 7.3's removal: `removeUnit(owner, i)`; with a screen, `changedSquare(ox, oy)`.
7. Step 7.4, at each pass: when near the enemy's edge, `searchUnits` (far; then `search`); then
   `zoneOfControl(s, x, y)` (then `zoc`); for each try of a step that is on the map and not
   straight back: `unitsInSquare(nx, ny)` (then `square`); when it is empty, `tile(nx, ny)` twice
   and `zoneOfControl(s, nx, ny)` (then `zoc`); for the move, `moveOneSquare(s, i, dir − 1)`, then
   with a screen `movedUnit(ox, oy)`; with a screen, `call(3531)` where the move ends with "the
   square".
8. Step 8, for each figure on the map: `searchUnits` (near; then `search`); when found: with a
   screen, the attacker's name's cursor calls, then the target's; then each removal's
   `removeUnit` (**always**, with or without a screen) and, with a screen, its `changedSquare`;
   then, with a screen, `call(3531)` twice.
9. Step 10: `tile` of the square last looked at (optional: step 10.2).

What I does with the results is in the steps: `unitsInSquare`'s slots (through the pages, into
UN+i), `zoneOfControl`'s `total`, the search's count and first slot (through the pages),
`moveOneSquare`'s square, `tile`'s code. The pokes I makes for the display are those the steps
list; **no POKE is made for the routines themselves** (no $08, $09, 800 or 837 around listing,
the tile code and the zone of control, no page 3 bytes around the search).

## The draws

Every draw is `ctx.rnd()`, the same with or without a screen. No polls, no `rndKey`. In order:

1. **The tile changes** (step 2), unless mapNo is 5, 6, 7, 14, 15 or 16: for each byte NA+i equal
   to 5, i from 0 to 199: one draw; a second when the first gave 92 or more.
2. **The orders** (step 5): one draw for each defending figure whose order byte is 255, in order,
   then one for each such attacking figure.
3. **The placing** (step 6): one draw each time "A free square" finds nothing free and its centre
   is the goal (18 − 18 × s, 5).
4. **Each round** (step 7): the defenders' moves, figure by figure, then (when a defender is on
   the field) the attackers': for a figure on the map that is an attacker, or a defender not on
   tile 0, one draw (the first roll); then, if the move goes on past the first roll and the edge,
   one draw at each zone test (each pass of 7.4 that reaches it). Then, when onField is not 0
   after the moves (step 7's test: the attackers' onField, from 7.1), the attacks: the defenders'
   figures, then the attackers': for each one on the map for which the near search finds an enemy
   (distance 2 or less by the search's own measure, `docs/rules/map-routines.md`, "Distances": an
   enemy two columns and two rows away is at 3, and not found), one draw (the hit's roll); then,
   for a heavy hit, one more when the target is not a dragon and defRetreated is 1.

Nothing else in I draws. The waits draw nothing (a difference from the original, listed at the
end).

## The fixes

None. I asks no fix with `fixed`. The `orb` fix is H's (`docs/rules/combat.md`, "The orb"): either
way H marks the dragon's figure with 15 and I shows its message and gives it no new order; only
the dragon's strength in H differs.

**Stray reads.** `drawf-pages`: I makes its pages with `ctx.strayRead`, but reads no byte of them
before writing it, so with the core fixes on or off it reads the same (the search's count and
first slot, the listing's slots). `off-map`: the only read of I that can fall below $D000 is step
8.7's, whose value is not used; the battle map's reads are of squares on it, but for step 10's
leftover, whose result is not used either. Neither reader is ever called with a result that
matters; nothing is reported to `strayImpact`.

## Pauses

With a screen only:

- the flash's `delay(200)`, once for each name with quiet 0 (each orb message, each attacker and
  each target);
- the message pause (`mark(0x7896)`, `delay(3000 + 500 × UN+30)`, `call(3549)`), once for each
  message of step 4;
- the short pause (`mark(0x74dd)`, `normal()`, `delay(1000 + 500 × UN+30)`), once for each attack
  (once whether the hit is light or not), and once for ATTACK AGAIN.

No `work`.

## Where the remake throws

- Without `ctx.files`, at the first resumption (above).
- `vtab` at row 25 or more: a losses list of more than 36 entries (step 10), not known in play.
- Nothing else in play: every POKE I makes is of a byte (the icons are at most 184, the orders at
  most 26, the tile changes 1, 3 or 34), and every read of the state block is with `memory`
  (which never throws). A placing with no free square never ends (step 6).

## What I leaves

**The state block:**

| Bytes | What | Read by |
|---|---|---|
| NA … NA+199 | the battle map: the tile changes (5 to 1, 3 or 34), and the occupied flags (bit 7) of the squares with figures at the end | nothing (scratch; the loaders recall NAT.DAT there before D and J) |
| $ED08 … $EDF7 | each placed figure's entry: its square (255, 255 once removed), its icon (+2), 5 (+3); slots past n(r) keep H's 255 | nothing |
| NA+500 … NA+559 | the order bytes: those that were 255 given one (step 5), and 3 + 9 × row for the retreating side's figures in round 3 | nothing (F sets them afresh for its next display) |
| UN+0 … | the slot of the unit in the last square listed with one (n is 0 or 1 in play, so only UN+0) | nothing |
| $FCA7 | headless, 39 (each clear frame); with a screen, the last box's (39) | |

Read only: TU, TU+1, TU+94 …, TU+165 …, TU+252 …, TU+299 …, TU+687 … TU+704, UN+1 … UN+5 (UN+0 is read at step 1 as
battleTerrain, then written as scratch),
UN+12 … UN+19, UN+30, NA+260 …, NA+320 … NA+439, the unit arrays, UD and the main map (step
8.7).

**For the loaders and F.** `leaveBattleDisplay` recalls N.TER over TU+94 and, with a screen,
WL.INIT and N into main memory; it reads nothing I wrote. F starts afresh (`docs/rules/combat-
setup.md`, "F started again"): nothing it reads comes from I.

**Main memory, with a screen:** the screen cleared (step 11's home and clear); $09 = 6 (step
11.1; nothing writes $09 after it); $08 as the last display call left it; 0, 44 and 45 from the
last word printed (with the bytes the string print writes, `screen.md`); 901–905 from the last
box; 3225, 801, 798, 837 and 843 (step 3); 235, 251, 799, 800 and 804 from the last place, move
or removal, and the map display's own bytes (`map-display.md`, "What the display writes"); the
cursor; INVFLG normal.

## What I says

With or without a screen, each before the screen actions of its step: `TURNED AWAY BY DRAGON
ORB!!` or `GNOME TECHNOLOGY` (step 4; exactly that text, with no trailing space and no
`SUCCESSFUL!!` or `FAILED!!`);
`UNIT ELIMINATED!!` or `UNIT ROUTED!!` (each removal with a message, steps 8.11.4 and 8.11.5);
`ATTACKING FORCES MAY ATTACK AGAIN!!` (step 11).

## The waits, in order

Only the losses screens' waits, `{ kind: 'space', screen: 'defender losses' }` and `{ kind:
'space', screen: 'attacker losses' }`, the fields in that order (no `side`, `unit`, `at`,
`animate`, `prompt` or `playOn`), with no poll: one for the defenders (two with more than 16 of
them), then one for the attackers (likewise). Space ends each; any other key yields the same wait
again.

## FAC cases

Each checked with `fac.ts`.

| Formula | Where | Evaluation | Example |
|---|---|---|---|
| 100 × RND, stored | 2 (twice), 7.2.8, 7.4.2, 8.11.5 | RND drawn into the FAC; 100 × FAC; stored (rounded), then compared with the whole number | RND = 3951369912 × 2⁻³²: stored 92, so not below 92 (the tile changes); JavaScript's 100 × RND is 91.99999999254942, below. RND = 3865470567 × 2⁻³²: stored 90 (not above 90); JavaScript 90.00000001396984 |
| INT(3 × RND) | 5 | 3 × FAC, INT, stored | exact either way: the FAC holds 3 × RND exactly, so no RND differs |
| INT(2 + 6 × RND) | 6, "A free square" | 6 × FAC, 2 + FAC, INT, stored | exact either way |
| round < 2 + r × (2 + 2 × defRetreated) | 8.11.3 | r = RND, stored; FAC = 2 + 2 × defRetreated; r × FAC; 2 + FAC; **stored** (rounded, as `hitLimit`): round is compared with the stored value | r = 2⁻³³, defRetreated 0, round 2: stored 2, so 2 is not below it (a heavy hit); JavaScript's 2.0000000002328306 is above 2, a light hit. The original's compare finds the two equal (the FAC's rounding byte is $40), a heavy hit too |

The last can differ from the original's only where the FAC's rounding would carry into the byte
before (its last mantissa byte $FF and its rounding byte $80 or more, the FAC just above a whole
number): there the original's compare (FCOMP) finds round equal to the FAC, a heavy hit, where the
stored value is above round, a light hit (`docs/rules/reading.md`, "What a comparison compares").
That needs a draw in windows about 10⁻¹⁰ wide; none is known ("Where the remake differs from
the original", (c)).
Every other formula of I is whole numbers (field extraction, the icon, the directions, the
retries' INT of a half), exact either way.

## Notes

- The loss words are read by figure index in the battle (7.2, 8.10), though H wrote them by list
  entry: a target is eliminated when its troops are at most the loss of whichever unit has its
  figure's index in the side's list. As in the original.
- The names in the battle carry the ordinal of the last message's unit (Terms); the gnome message
  says `FAILED!!` whenever it comes from the gnome test; the orb message for an attacking dragon
  names a defending figure; the removal at the edge uses a leftover owner. All as in the
  original, and kept.
- The attack's rough-terrain bonus (8.7) is worked out and never used.
- The remake is checked against the original in the emulator: `combat-fuzz.original.test.ts`
  plays random battles through F, H and I key by key with the battle display, and
  `combat.original.test.ts` covers the dragon orb with the display.

## Where the remake differs from the original

- The disk prompt after the last clear is left out; there are no draws at the waits; the pauses'
  counts, and the message pause's one pass less; the variables and DRAW.F's working bytes are not
  in main memory.
- (a) The original's POKEs of $08 and $09 (and 800 and 837) around listing a square, the tile
  code and the zone of control, of page 3 around the search, and its reads of 841 and the result
  pages, none of which the remake makes; (b) direction 9, where the remake's display steps north
  and the original's stays put; (c) the hit's comparison with a stored value.
- Not differences: the flash's POKE of 256 (the compiled POKE stores the low byte, as the
  remake's modulo does); the original's `OUT OF DATA` past item 573 and error past label 10
  (unreachable); its keyboard strobe (the UI's business).
