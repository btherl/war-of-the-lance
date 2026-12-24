# The reinforcements (module A)

This is module A, the reinforcement phase (module 1): for the side whose turn it is, the units
that arrive (a wizard by chance; the Highlord's Soth and two undead units, a flying citadel and a
Draconian unit; Whitestone's good dragons and the Clerist Tower knights), each placed on a square
found near Neraka or near one of the side's capitals and shown on the map; then, from turn 2, the
replacements for the side's units on the map or carried as cargo, with their running total; then the items
the turn's two news events award. Then module K. It is written for a reader who has never seen
the original, and gives what A does after every key: the state block, the screen, all of main
memory, RND and its count, with a screen and without one.

Conventions are `docs/rules/reading.md`'s, and this doc relies on it throughout (the waits, the
screen actions, the pauses, the draws, the variables that carry over, the FAC). A is a compiled
module: its arithmetic follows "The compiled modules: how their code evaluates". The screen's calls
are `docs/rules/screen.md`'s, the map display's `docs/rules/map-display.md`'s, and the map
routines' `docs/rules/map-routines.md`'s.

This doc gives the remake's behaviour, which follows the original (A's compiled code) except
where "Where the remake differs from the original", near the end, lists a difference. Citations
are A's labels (L4B45 and the like) and its variables' addresses (V9447); they are citations
only, and nothing here needs them.

## Contents

- Terms and names
- What A uses of its context
- A's start, its exit, and what it leaves
- The screen's pieces
- Part 1: the start (L4B45, L6D49, L5E77)
- Part 2: finding a square (L589D, L4E46, L5950, L5742, L57E5)
- Part 3: an arrival, and a unit's display (L62DA, L5B1D)
- Part 4: a wizard (L5EF9–L5F9D)
- Part 5: news event 55: Soth and two undead units (L5FA0–L6053)
- Part 6: news events 56 and 59: a flying citadel (L6056–L6112)
- Part 7: news event 35: the good dragons (L6115–L61B1)
- Part 8: a Draconian unit (L61B4–L6240)
- Part 9: the Clerist Tower knights (L6243–L62D7)
- Part 10: the replacements (L646E–L67F0)
- Part 11: the items (L67F3–L6822, L6825–L6D48)
- Part 12: the end (L6DC3)
- Every wait, in one table
- The pauses and the marks
- Without a screen
- Calls to the foundations
- The draws, in order, and comparison mode
- The write table
- Comparisons and the FAC
- Playing on past turn 30
- The limits
- Lines never reached
- Where the remake differs from the original
- A computer side, and the computer Whitestone

## Terms and names

- **Side 0** is the Highlord, **side 1** Whitestone. **The side** is the byte TU+1, read at A's
  start (Part 1) and again at Part 11 (the original's V935F). Parts 5 to 9 set it to 0 or 1 as they
  run, but only to the value it already has (each runs only for that side), so it is the byte TU+1
  throughout. **The turn** is the byte TU, read once at A's start (V9172).
- **The events**: **hl** is the byte UN+10 and **ws** the byte UN+11, both read once at A's start
  (V916D, V9168). They are the turn's two news events, chosen by module Q (`docs/rules/turn-start.md`)
  and shown by P; 255 is none. Both events are looked at in both sides' A phases.
- **The byte X** means the state block's byte at the address X, read with `ctx.state`'s `peek` and
  written with its `poke`. Every address A reads or writes in the state block lies in $D000–$FFFF.
- **A computer side**: the byte UN+20+side is 1 (UN+20 the Highlord's flag, UN+21 Whitestone's).
  A reads it at each place it is needed (each unit's display, and once for the
  replacements' level); nothing in A writes it but a listing of a square of 21 units or more,
  never reached ("The limits"). Any other value is a human side. In the remake
  UN+21 stays 0 even when the computer Whitestone plays: it answers A's waits with keys, as a
  human ("A computer side, and the computer Whitestone").
- **The unit arrays**: Uk = $D000 + 255 × k for k = 0 to 9 (U0 = MG = $D000, U1 = $D0FF, … U9 =
  $D8F7); "the byte Uk + u" is unit u's field k. **SL** = $D9F6, the side lists: the byte SL + 180
  × side + slot is the unit in that slot (255: none). **UD** = $E7B8, the slots' positions: a
  slot's entry is at UD + 4 × pos, with **pos** = slot + 180 × side, and holds x (+0), y (+1) and
  the map icon (+2). A computes these addresses itself, with 180 for both sides (not from the
  tables). **NA** = $E485.
- **Reading a unit** (u is the unit A works on, V938C). Each reading is a step of its own, and sets
  only what it lists:
  - **read troops** (L5181): v1 = the byte U1 + u; **H** = INT(v1 ÷ 128) (0 or 1, bit 8 of the
    troops; V9447); **troops** = the byte U0 + u + 256 × H; **quality** = INT((v1 − 128 × H) ÷ 15);
    **item** = v1 − 128 × H − 15 × quality.
  - **read nation** (L5233): v3 = the byte U3 + u; **carrying** = INT(v3 ÷ 128) (bit 7: carrying
    units, or carried as cargo); **nation** = (v3 − 128 × carrying) mod 32; **race** = (the byte
    U4 + u) mod 32. (The original also leaves V9447 = v3 − 128 × carrying; the remake does not:
    Where the remake differs from the original, 3.)
  - **read type** (L52E0): v6 = the byte U6 + u; **type** = INT(v6 ÷ 3); **owner** = v6 − 3 × type
    (0, 1, or 2 for a unit that has not yet arrived).
  - **read status** (L5389) of a nation n (A's variable nation, as last set): **status** =
    INT((the byte TU + 607 + n) ÷ 50). Statuses: 0 allied to the Highlord, 1 allied to Whitestone,
    2 neutral, 3 conquered by Whitestone, 4 conquered by the Highlord.
  - **read position** (L5351) of slot s on the side: **pos** = s + 180 × side; **x** = the byte
    UD + 4 × pos; **y** = the byte UD + 4 × pos + 1.
  - **write troops** (L4E72): hi = INT(troops ÷ 256); the byte U0 + u = troops − 256 × hi; the byte
    U1 + u = item + (128 × hi + 15 × quality), with A's troops, item and quality as they are.
- **Types**: 0 infantry, 1 cavalry, 2 fleet, 3 pegasus, 4 griffon, 5 dragon, 6 citadel, 7 leader,
  8 Draconian, 9 wizard (`docs/state-layout.md`).
- **Items** (the item field, 0–14; the word printed for item i is WL2's word 142 + i): 0 none,
  1 gnome technology, 2 orb, 3 medallion, 4 banner, 5 banner and gnome, 6 banner and orb, 7 banner
  and medallion, 8 banner and lance, 9 lance, 10 armour and lance, 11 armour and gnome, 12 armour
  and orb, 13 armour and medallion, 14 armour (the words: NONE, GNOME, ORB, MEDALLION, BANNER,
  GNOME, ORB, MEDALLION, LANCE, LANCE, LANCE, GNOME, ORB, MEDALLION, ARMOR).
- **Terrain**: **the terrain of (tx, ty)** (L5021) is the byte TU + 94 + c, with c = `tileCode`
  (`src/engine/rules/context.ts`) of (tx, ty): the map byte at $EDF8 + 70 × ty + tx, taken to 16
  bits, bit 7 cleared, read through the state block's `memory` (an address below $D000 reads
  through the state block's own `stray` hook, 0 without one). Terrain types (`docs/state-layout.md`):
  3 mountain, 7 river, 9 port city, 10 coast, 11 sea, 14 tower, 15 dwarven fort, 16 fortress, 18
  fortified city, and the rest.
- **Listing a square** (tx, ty) (L4FB6): the list is `unitsInSquare(tx, ty)`; for each entry i in
  order, the byte UN + i = its slot (written into the state block); **count** = the list's length
  (V93A7); **first side** = entry 0's side, or 255 for an empty list (V93A2: the original's $0800).
- **WL2's words** (`docs/rules/screen.md`, "DRAW.F's strings"): word 0 HIGHLORD, 1 WHITESTONE;
  8 + type the type's (INF, CAV, FLEET, PEGASUS, GRIFFON, DRAGON, CITADEL, LEADER, DRACONIAN,
  WIZARD); 20 + ordinal (1ST … 10TH); 30 + race (BAAZ, KAPAK, MERC, … BRASS); 77 + k a leader's
  name; 142 + item. **Nation names** are the list at $E52F (NAT.DAT, which the loaders put there
  before A: `docs/rules/loader.md`). A never reads the words itself: the screen prints them.
- **The units A brings** (as the game's data has them; A tests only the fields this doc names):
  213–215 the Highlord's wizards and 216–218 Whitestone's (type 9); 147 and 148 two undead infantry
  of Soth (nation 26), and 243 Soth (a leader); 210–212 the flying citadels (type 6); 203–209
  the good dragons (two copper, gold, bronze, silver, two brass; type 5); 0–18 the Draconian units
  (type 8, Neraka's); 200–202 the Clerist Tower knights (infantry, nation 25). Every one starts
  with owner 2 (not arrived) and slot 255.

### A's variables

A's values are numbers but two texts, all 0 when A starts, global to the module (`reading.md`,
"Variables"). The names here are this doc's; code may name them as it likes, and may keep a
value local where nothing later reads it.

| Name | What it holds | Original |
|---|---|---|
| turn, hl, ws | the bytes TU, UN+10, UN+11, from Part 1 | V9172, V916D, V9168 |
| side | the byte TU+1 (Part 1, Part 11) | V935F |
| u | the unit worked on | V938C |
| troops, H, quality, item | read troops (item also set by Part 11's awards) | V939D, V9447, quality, V9382 |
| carrying, nation, race | read nation; nation also set by Parts 2, 9, 10 | carrying, V931A, V9310 |
| type, owner | read type | utype, owner |
| status | read status | V93B1 |
| x, y | read position; Part 1; Part 2's centre square | V937D, V9378 |
| tx, ty | the square being looked at or placed on | V936E, V9369 |
| slot, pos | the slot; its entry's number | V934E, V92E8 |
| count, first side | listing a square | V93A7, V93A2 |
| terrain | the terrain of (tx, ty) | V9364 |
| found | 1 a square found, 2 none | V93AC |
| tries | Parts 4 and 6's retries (and Part 10 leaves troops before in it, unread) | V9344 |
| showMode | 0 an arrival, 1 an item | V92D4 |
| level | the replacements' level: 1 for a computer side, else 0 | V9163 |
| received, conquered, rate | Part 10 | V915E, V9159, V9154 |
| code, forSide, given, first | Part 11 | V9177, V914A, V93A2, V914F |
| label | the byte TU+298 (the joystick flag: 0), read at each PRESS line (the original reads it once, at its start: the same, since A never writes it) | V940B |

### A's DATA

A reads its DATA at its start (L6D49): 98 numbers, written into the state block at NA + 0 to NA +
97, then 7 texts. A reads them from its image on the disks (`compiledData` on the file
`ctx.files('A')`, a list of texts: the numbers as written). With the game's disks they are:

| Items | Meaning | Values |
|---|---|---|
| 0–49 | the capitals: nation n's at items 2n (x) and 2n + 1 (y), n = 0 to 24 | (39,30) (21,27) (56,26) (3,24) (18,17) (26,23) (47,18) (44,26) (65,15) (30,24) (58,17) (66,10) (41,21) (46,6) (13,19) (25,12) (23,34) (39,24) (48,38) (27,20) (25,43) (24,38) (34,17) (28,16) (41,27) |
| 50–73 | the Highlord's nations, in the order searched | 12, 6, 7, 17, 0, 9, 22, 8, 11, 13, 24, 20, 21, 2, 15, 5, 18, 16, 23, 19, 14, 4, 1, 3 |
| 74–97 | Whitestone's nations, in the order searched | 14, 3, 1, 4, 19, 15, 23, 5, 16, 18, 21, 20, 2, 13, 24, 9, 8, 11, 0, 6, 7, 17, 22, 12 |
| 98–102 | MAR/APR, MAY/JUN, JUL/AUG, SEP/OCT, WINTER | never printed |
| 103, 104 | SPACE, BUTTON | the PRESS line's key: item 103 + label |

(The nations by number: 0 Blode, 1 Caergoth, 2 Goodlund, 3 Gunthar, 4 Hylo, 5 Kaolyn, 6 Kern, 7
Khur, 8 Kothas, 9 Lemish, 10 the Maelstrom, 11 Mithas, 12 Neraka, 13 Nordmaar, 14 Northern Ergoth,
15 Palanthus, 16 Qualinesti, 17 Sanction, 18 Silvanesti, 19 Solanthus, 20 Tarsis, 21 Thorbardin,
22 Throtyl, 23 Vingaard, 24 Zhakar. The Maelstrom, 10, is in neither list; Part 2 skips it all the
same.) The list of texts is the items from 98 on; A prints item 98 + 5 + label (the original's
A91B5$(5 + label)). The DATA ends with an empty item after BUTTON (105), never read.

## What A uses of its context

- `ctx.state`, `ctx.tables` (for the map routines, and `maxX`, `maxY` in Parts 2 and 3), `ctx.rnd`,
  and `ctx.screen` (absent headless).
- `ctx.files`, with or without a screen: the file `A`, for its DATA (Part 1). A assumes it is
  given.
- `ctx.rndKey`, when given (comparison mode): Part 10, before each unit.
- `pollRnd` (`src/engine/rules/context.ts`) at every wait, with the context (`reading.md`, "RND
  while waiting for a key": A's row).
- `fac` (`src/engine/applesoft/fac.ts`) for the formulas with RND or a fraction in them
  ("Comparisons and the FAC"); `tileCode` (`src/engine/rules/context.ts`) for the terrain.
- The map routines `unitsInSquare`, `placeUnit`, `zoneOfControl` and `searchUnits` (`mapRoutines`
  in `src/rules/map/routines.ts`), with `ctx.state` and `ctx.tables` ("Calls to the foundations"). A
  makes no result pages object: it reads its routines' results from their return values.
- Nothing else: not `say`, the fixes, `ctx.strayRead`, `ctx.usrRead`, `saveDisk`, `playOn` or the
  rest. A ignores `entry`.

## A's start, its exit, and what it leaves

- **The start.** A is module 1 (`Module.Reinforcements`). It does nothing until its first
  resumption (`reading.md`, "The module's entry"); then it runs Parts 1 to 12 in order, yielding at
  each wait. Whatever module came before (W, in play), the start is the same.
- **The exit.** A always returns **11** (`Module.Subversion`, module K), after Part 12. With a
  screen, its last action is main memory 9 = 11 (the original's POKE 9, ASC("K") − 64). A writes
  UN + 0 on, one byte for each unit of each square it lists (Part 2; "The limits" for a crowded square); of these
  the loaders read only UN and UN+1, and neither after A (UN is read before P, UN+1 before I). A
  never writes main memory 880.
- **What A leaves in the state block**: NA + 0 to NA + 97 (its DATA); UN + 0 on (the last squares
  listed); the arrived units' fields, slots and positions, and the map's occupied flags; the
  troops and items changed; the troop totals TU + 46 on. "The write table" lists every byte.
- **What A leaves in main memory** (with a screen): the screen's and the display's bytes, and A's
  own pokes ("The write table").

## The screen's pieces

Each is a sequence of screen actions (`reading.md`, "Screens"), skipped headless.

- **A word w** (L4DEA): main memory 0 = w, 44 = 83, 45 = 222 (each a `poke` on the screen; $DE53,
  WL2.DAT), then `call` 3537.
- **A nation's name n** (L4E16): main memory 0 = n, 44 = 47, 45 = 229 ($E52F), then `call` 3537.
- **The PRESS line on row r** (L5438): `vtab` r, `htab` 1, print `PRESS <` (not ended), print item
  103 + label of A's DATA (SPACE; not ended), print `> TO EXIT` (not ended). No `inverse`, no
  `normal`. The label is the byte TU+298 (A reads it at each PRESS line; nothing in A writes it,
  so it may be read once at the start). It is 0 in every game (`docs/rules/start.md` sets it);
  with 1 the text is BUTTON, and with any other value A prints an item past BUTTON (the empty
  item 105, then nothing that exists: not reached).
- **The bottom lines blanked** (L4CB0): for r = 22, 23, 24: `vtab` r, `htab` 1, print 39 spaces (not
  ended).

## Part 1: the start (L4B45, L6D49, L5E77)

1. **A's DATA**: the byte NA + i = item i, for i = 0 to 97, as numbers (Part "A's DATA").
2. Read: turn = the byte TU; hl = the byte UN+10; ws = the byte UN+11; side = the byte TU+1.
3. x = 41 − 17 × side, y = 21 − side: Neraka (41, 21) for the Highlord, (24, 20) for Whitestone.
4. With a screen, in this order:
   1. main memory 32 = 0, 33 = 40, 34 = 0, 35 = 24; `home`; `call` 3528; `home`; `call` 3528;
   2. main memory 3225 = 0, 801 = 0, 798 = 0, 837 = 255, 843 = 255;
   3. main memory 8 = x, 9 = y; `call` 3534 (the map window centred there and drawn);
   4. `inverse`; `vtab` 21; `htab` 1; print `REINFORCEMENT PHASE` and end the line (`print`, `cr`);
      `normal`.

(The original clears the window with its pokes, HOME and CALL 3528 twice, then HOME and CALL 3528
once more: Where the remake differs from the original, 2. The screen ends the same.)

## Part 2: finding a square (L589D, L4E46, L5950, L5742, L57E5)

Two searches, each leaving **found** = 1 and the square in (tx, ty), or found = 2. Both list squares
(each listing writes UN + 0 on: Terms) and read terrain; they draw nothing and write nothing else,
in the state block or in main memory (the original's pokes before each listing and terrain: Where
the remake differs from the original, 1). They do set A's variables as the steps say.

### The search by the capitals (L589D)

For the side (the variable side), using the type of the unit u as it is when the search starts:

1. found = 2.
2. For i = 0 to 23, in order:
   1. nation = the byte NA + 50 + 24 × side + i. If nation is 10: the next i.
   2. Read status (of nation). If status is not side: the next i. (So only nations allied to the
      side: not neutral, not conquered.)
   3. tx = the byte NA + 2 × nation, ty = the byte NA + 2 × nation + 1: the capital.
   4. found = 1. List (tx, ty). If count is not 0 and the first side is not status: found = 2, and
      the next i. (The capital must be empty or hold the side's own units.)
   5. **Room near the capital** (L5950):
      1. Read type (of u). x = tx, y = ty. terrain = the terrain of (tx, ty). dir = 0.
      2. **The room test**: if count < 2, or count = 2 and terrain is 9 or 18 (a port city or a
         fortified city), or type = 9 and count < 10 (a wizard): there is room; found stays 1, and
         the search ends here with the square (tx, ty).
      3. **The next direction**: dir = dir + 1. If dir > 8: found = 2, and the next i (the next
         nation).
      4. tx = x + (the byte TU + 687 + dir) − 1; ty = y + (the byte TU + 695 + dir) − 1. If tx < 0,
         tx > `ctx.tables.maxX`, ty < 0 or ty > `ctx.tables.maxY`: go to step 3.
         (The original reads the map's size from main memory 3218 and 3219, the tables' copies;
         the game's data holds, for dir 1 to 8, the steps (0, −1), (1, −1), (1, 0), (1, 1), (0, 1),
         (−1, 1), (−1, 0), (−1, −1): N, NE, E, SE, S, SW, W, NW. The bytes are read each time.)
      5. terrain = the terrain of (tx, ty). If terrain is 3, 7, 10 or 11 (mountain, river, coast,
         sea): go to step 3.
      6. List (tx, ty). If the first side is not side and count > 0 (an enemy square): go to step 3.
      7. Go to step 2 (the room test, with this square's count and terrain).
3. After i = 23 with no square: found is 2.

The neighbours are always those of the capital (x, y), in the order of dir. The type used in the
room test is the type of u when the search began: Part 6's search runs before its unit is chosen,
and uses the unit worked on before (Part 6).

### The search by Neraka (L57E5)

For the side (always 0 here):

1. found = 1. tx = 41, ty = 21. List. If (count < 3 and the first side is 0) or count = 0: done,
   with (41, 21).
2. If the first side is 1: the search by the capitals (above), and done.
3. ty = 22. List (41, 22). If (count < 2 and the first side is 0) or count = 0: done, with (41, 22).
4. tx = 42, ty = 20. List (42, 20). If (count < 2 and the first side is 0) or count = 0: done, with
   (42, 20).
5. The search by the capitals, and done.

No terrain is read and the type is not used, but by the search by the capitals.

## Part 3: an arrival, and a unit's display (L62DA, L5B1D)

### An arrival (L62DA)

Unit u arrives for the side at (tx, ty). In order:

1. **A free slot**: free = H (as the last read troops left it). For s = 0 to 179 − 20 × side (159
   for Whitestone): read position of s; if x is 255: free = s, and stop. (Only x is tested.) So pos,
   x and y are those of the free slot, or, with none, of the last slot tried (179 or 159). Then
   slot = free.
2. The byte UD + 4 × pos + 2 = (the byte U9 + u) + 64 + 17 × side: the map icon (U9 holds a unit's
   icon until it arrives).
3. The byte U9 + u = 63.
4. Read type. The byte U6 + u = side + 3 × type (the owner becomes the side).
5. `placeUnit(side, slot, tx, ty)` (the state block's part, first).
6. With a screen: main memory 8 = tx, 9 = ty, 251 = side, 235 = slot; then, if tx ≤ `maxX` and
   ty ≤ `maxY`, the map display's `changedSquare()` (no arguments: the square (8, 9)).
7. Read troops. option = the byte TU + 330 + side (the starting strength option, 1–5). If option <
   6 and (type < 5 or type = 8): troops = INT(troops × ((4 + 2 × option) ÷ 10)) (the FAC's rule:
   "Comparisons and the FAC"), and write troops.
8. **The side's total**: a = TU + 46 + 2 × side + 4 × type; t = troops + (256 × (the byte a) +
   (the byte a + 1)); then the byte a = INT(t ÷ 256), and the byte a + 1 = t − 256 × INT(t ÷ 256)
   (a 16-bit total, high byte first).
9. showMode = 0; **the unit's display** (below), with (tx, ty).
10. The byte U7 + u = slot; the byte SL + 180 × side + slot = u.

### A unit's display (L5B1D)

1. If showMode is 1 (an item): slot = the byte U7 + u; read position of slot; tx = x, ty = y. If tx
   is 255 or slot is 255: done (no display, no wait, no pause).
2. With a screen: the bottom lines blanked; `vtab` 22; `htab` 1; main memory 8 = tx, 9 = ty; `call`
   3534 (centred); `call` 3492 (the cursor).
3. Read nation. ordinal = (the byte U5 + u) mod 10. Read type. (With or without a screen.)
4. With a screen, the unit's line (none of it ended):
   1. if type is 5, 6 or 9: the word side (HIGHLORD or WHITESTONE), print a space;
   2. if nation is not 27: the nation's name nation, print a space;
   3. if type is 7: w = 77 + the byte TU + 384 + u − 219; if w > 101 and w is not 104: the word w
      (a leader's own name, such as SOTH);
   4. if type is not 7: the word 20 + ordinal; and if race < 22: print a space, the word 30 + race;
   5. print a space; the word 8 + type;
   6. if showMode is 1: `vtab` 23; `htab` 1; print `HAS RECEIVED `; the word 142 + item; print `!!`.

   For example NERAKA 1ST BAAZ DRACONIAN, HIGHLORD 2ND WIZARD, WHITESTONE 1ST GOLD DRAGON, SOTH
   LEADER, CLERIST TOWER 1ST HUMAN INF (the nation's name as NAT.DAT has it).
5. **A computer side** (the byte UN+20+side is 1): with a screen, `mark` 0x5D21, then `delay` 1500
   (`'compiled'`). Done: no wait.
6. **A human side**: with a screen, the PRESS line on row 23 + showMode (23 for an arrival, 24 for
   an item). Then the wait: `pollRnd`, then yield `{ kind: 'space', screen: 'arrival' }`; on 32
   (space) done; on any other key, `pollRnd` and the same wait again (nothing printed).

The side word (step 4.1) and the position (step 1) are the side's, whatever the unit's owner.

## Part 4: a wizard (L5EF9–L5F9D)

1. tries = 0.
2. Draw: r = 100 × RND (stored). If r > 20: Part 5. (A 20% chance, each turn, for each side.)
3. u = 213 + INT(3 × RND) + 3 × side (one draw; the Highlord's 213–215, Whitestone's 216–218).
4. Read troops; read type.
5. If the byte U7 + u < 255 (on the map) or troops = 0 or owner < 2 (arrived): tries = tries + 1;
   if tries > 20: Part 5; else back to step 3. (At most 21 draws of step 3, after step 2's one.)
6. The search by the capitals. If found is 1: the arrival of u at (tx, ty). Then Part 5.

## Part 5: news event 55: Soth and two undead units (L5FA0–L6053)

Only if side is 0 and (hl is 55 or ws is 55); else Part 6. For u = 147, 148, 243 in turn:

1. Read troops; read type.
2. If owner < 2 (arrived already): the next u.
3. The search by Neraka. If found is 1: the arrival of u at (tx, ty).

(The units are as above: 147 and 148 are Soth's undead infantry, 243 Soth.)

## Part 6: news events 56 and 59: a flying citadel (L6056–L6112)

1. tries = 0 (always).
2. Only if side is 0 and (hl is 56 or 59, or ws is 56 or 59); else Part 7.
3. The search by Neraka, with u as it is now: 243 if Part 5 ran, else the last wizard drawn in
   Part 4 if its step 3 was reached, else 0 (a Draconian unit). Its type counts only in the room
   test of the search by the capitals (a wizard's, 9, takes a square holding up to 9 units). If
   found is 2: Part 7 (no draw).
4. u = 210 + INT(3 × RND) (one draw).
5. Read troops; read type.
6. If the byte U7 + u < 255 or owner < 2: tries = tries + 1; if tries > 20: Part 7; else back to
   step 4. (Troops are not tested here.)
7. The arrival of u at (tx, ty) (the square of step 3). Then Part 7.

## Part 7: news event 35: the good dragons (L6115–L61B1)

Only if (hl is 35 or ws is 35) and side is 1; else Part 8. For u = 203 to 209 in turn:

1. Read troops; read type.
2. If troops = 0, or the byte U7 + u < 255, or owner < 2: the next u.
3. The search by the capitals. If found is 2: stop (Part 8: the later dragons are not tried this
   turn).
4. The arrival of u at (tx, ty); the next u.

## Part 8: a Draconian unit (L61B4–L6240)

Only if side is not 1 (the Highlord); else Part 9. For u = 0 to 18 in turn:

1. Read troops; read nation; read type.
2. If owner is not 2, or troops = 0, or the byte U7 + u < 255, or carrying is 1: the next u.
3. The search by Neraka. If found is 1: the arrival of u at (tx, ty). Either way, Part 9: one unit
   at most a turn, and only the first u that passes step 2 is tried.

## Part 9: the Clerist Tower knights (L6243–L62D7)

Only if side is not 0 (Whitestone); else Part 10.

1. knights = the number of the nations 1, 3, 14 and 19 (Caergoth, Gunthar, Northern Ergoth,
   Solanthus), in that order, whose status (read status of each, nation set to it) is not 2. So a
   Knight country allied to either side, or conquered, counts.
2. u = 200; read type. If knights is 0, or owner < 2: Part 10.
3. For u = 200, 201, 202: tx = 25; ty = 15, or 16 for 202; the arrival of u at (tx, ty). No search
   and no check of the square: the three arrive there whatever holds it (only unit 200's owner is
   tested).

## Part 10: the replacements (L646E–L67F0)

1. With a screen: `delay` 3000 (`'compiled'`). (On every turn, for both kinds of side.)
2. level = 1 if the byte UN+20+side is 1, else 0.
3. If turn is 1: Part 11 (no replacements on the first turn).
4. With a screen: `call` 3549 (the bottom lines cleared); `inverse`; `vtab` 21; `htab` 1; the word
   side; print ` REPLACEMENT PHASE` and end the line; `normal`. For both kinds of side.
5. received = 0. conquered = the number of nations 0 to 24 whose status (read status of each, in
   order) is 4 − side: the nations this side has conquered.
6. For u = 0 to 202, in order:
   1. When `ctx.rndKey` is given: `rndKey('replacements', the byte TU, side, u)`. For every u, before
      anything else.
   2. If the byte U7 + u is 255 and the byte U3 + u < 128 (off the map and not carried): step 6.6.
   3. Read nation; read type; read status (of the unit's nation).
   4. If owner is not side, or (type > 2 and type < 8: pegasi, griffons, dragons, citadels,
      leaders), or u is 147 or 148: step 6.6. (Infantry, cavalry, fleets, Draconians and wizards
      receive replacements, on the map or carried.)
   5. The unit's replacements:
      1. Read troops. rate = level × 2 + the byte UN + 25 + status. (Status 0 reads UN+25, the
         Highlord's replacements option; 1 reads UN+26, Whitestone's; any other status reads the
         byte at UN + 25 + status: see "The limits".) foot = 1 if type is 0 or 8, else 0.
      2. slot = the byte U7 + u; read position of slot; tx = x, ty = y. A carried unit has slot
         255: its position is read from entry 255 + 180 × side ("The limits").
      3. terrain = the terrain of (tx, ty). fortified = 1 if terrain is 9, 14, 15, 16 or 18 (a port
         city, a tower, a dwarven fort, a fortress, a fortified city), else 0.
      4. Draw: roll = fortified × RND (stored). base = INT(roll × (4 − 2 × (type = 2))): up to 3
         more in a fortified square, 1 more for a fleet. (The draw is made in every square.)
      5. A fleet (type 2): draw: r = 100 × RND (stored); gain = base + (1 if r < rate × 12 +
         conquered × 2, else 0).
      6. Any other: draw: g = base + (foot + rate × RND), stored; draw: r = 100 × RND (stored); gain
         = g + (1 if r < conquered × 10, else 0), stored.
      7. before = troops; troops = troops + INT(gain); received = received + INT(gain); if troops >
         511: troops = 511. Write troops. (received counts INT(gain) before the cut to 511. The
         troops are written, and the total below too, for every unit that reaches step 6.5, a gain
         of 0 included: the bytes then keep their values. tries = before: never read again.)
      8. The side's total (as Part 3, step 8, with a = TU + 46 + 2 × owner + 4 × type) is increased
         by troops − before.
   6. With a screen, a human side (level 0): `vtab` 22; `htab` 1; print `REPLACEMENTS RECEIVED: `
      (not ended); `num` received; `cr`; then `work` 31000 (no label: one pass's time). For every
      u, given replacements or not.
7. A human side (level 0): with a screen, the PRESS line on row 23. Then the wait: `pollRnd`, then
   yield `{ kind: 'space', screen: 'replacements' }`; on 32 Part 11; on any other key, `pollRnd`
   and the same wait again.

A computer side sees its word and ` REPLACEMENT PHASE` on row 21 (step 4) with nothing below it,
and has no wait.

## Part 11: the items (L67F3–L6822, L6825–L6D48)

1. With a screen: `mark` 0x67F3; `call` 3549.
2. side = the byte TU+1. showMode = 1.
3. **The award** for e = hl, then for e = ws (below).

### The award for event e (L6825)

1. If e is 255: nothing.
2. code = 9 × (e is 28 or 58) + 14 × (e is 29 or 30) + 4 × (e is 31) + (e is 34) + 3 × (e is 19)
   + 2 × (e is 24, 32, 33, 18, 48 or 49). If code is 0: nothing.
3. forSide = 1 if code is 1, 3 or 9, or e is 29, 24, 32 or 33; else 0.
4. If code is 4: **the banners** (below), for the side whose turn it is. Done.
5. If forSide is not side: nothing (the award is made in the other side's phase).
6. If e is 29: **the knights' armour**. Done. If e is 30: **the dragon armour**. Done.
7. Else: **the front line** (codes 1, 2, 3 and 9).

So: event 34 gives Whitestone a gnome technology (code 1); 19 a medallion (3, to several units);
24, 32 and 33 Whitestone an orb (2), and 18, 48 and 49 the Highlord an orb; 28 and 58 Whitestone a
lance (9); 29 Whitestone's knights armour; 30 the Highlord's units armour; 31 a banner to either
side's units in the list below.

A **unit's display** below is Part 3's with showMode 1 (shown only for a unit on the map, with its
wait or pause). Each write of U1 is: the byte U1 + u = item + 15 × quality + 128 × H, with the new
item and the last read troops' quality and H.

### The banners (code 4; L698F, L5D42)

For u = 37, 38, 39, 40, 45, 46, 47, 48, then 227, 230 (Mithas's and Kothas's minotaurs and their
leaders, in the game's data):

1. Read type. If owner is not side: the next u.
2. Read troops. If item > 3 and item is not 9: the next u.
3. item = 4 + (item − 5 × (item is 9)): 0 → 4, 1 → 5, 2 → 6, 3 → 7, 9 → 8. Write U1. The unit's
   display.

### The knights' armour (event 29; L69EC, L5DBB)

For u = 75 to 202 but 90 to 190, 198 and 199 (that is 75–89, 191–197, 200–202), then 220, 222, 232,
237, 244 (the Knight countries' knights, the Clerist Tower's, and their leaders):

1. For the units 75 to 202 only: read type (its result is not used).
2. Read troops. If item > 3 and item is not 9: the next u.
3. item = 10 + (item − 9 × (item is 9)) + 4 × (item is 0): 0 → 14, 1 → 11, 2 → 12, 3 → 13, 9 →
   10. Write U1. The unit's display.

The owner is not tested: a unit of either side, or not yet arrived, gets the armour.

### The dragon armour (event 30; L6A8F, L5E28)

For u = 0 to 28, then 245 to 254 (Neraka's units and the Dragon Highlords):

1. Read troops; read type.
2. If item > 3: the next u.
3. item = 14 − 2 × (item is 2): 2 → 12, 0, 1 and 3 → 14. Write U1. The unit's display.

The owner is not tested here either.

### The front line (codes 1, 2, 3 and 9; L6AD5–L6D48)

first = 255; given = 0. (A code above 3 other than 9 would end the award here; none reaches it.)
For slot = 0 to the byte TU + 332 + side (the side's last used slot), in order:

1. u = the byte SL + 180 × side + slot. If u is 255: the next slot.
2. Read troops; read position of slot.
3. If item is not 0, 4 or 14 (none, banner, armour): the next slot.
4. Read type. If type is 9, or type > 1 and type < 7 (a wizard, fleet, pegasus, griffon, dragon,
   citadel): the next slot. (Infantry, cavalry, leaders and Draconians may receive.)
5. If first is 255: first = u.
6. tx = x, ty = y. `zoneOfControl(side, tx, ty)`; if its `total` is not 0 (an enemy next to the
   unit, or in its square), or troops < 99: the next slot.
7. `searchUnits` with `originSlot` slot, `originSide` side, `targetSide` 1 − side, `x` x, `y` y,
   `budget` 99, `facing` 0, `arcTest` 128, `range` 4, `defaultHeight` 5, `stopAtFirst` 0: the enemy
   units within 3, nearest first. near = 1 if the list is not empty, else 0. first = u.
8. **Code 9, the lance**: if near is 0 (no enemy within 3): give the lance to u, and stop (the
   loop ends; no fallback).
9. **Codes 1–3**: if near is 1 and the first hit's `distance` > 1: give the item to u; if that says
   stop, stop (no fallback).
10. The next slot.

**The fallback**: if the loop ran to its end without stopping and first < 255: give the item (or
the lance) to the unit first. first is then the last unit searched in step 7, or, with none
searched, the first that passed step 4.

**Giving item code to u** (L5A47): read troops; item = code + 4 × (item is 4) + 10 × (item is 14)
(so a banner keeps its banner, armour its armour); write U1; the unit's display; given = given + 1;
draw: r = 4 × RND; **stop** if code is not 3 or given > r. So the gnome and the orb go to one unit;
the medallion goes on to more units of the loop while given ≤ 4 × RND. The draw is made for every
code. In the fallback the result is not used.

**Giving the lance** (L5ACD): read troops; item = 9 − (item is 4) + (item is 14) (0 → 9, 4 → 8, 14
→ 10); write U1; the unit's display.

(For the medallion, the fallback can give it to a unit that already got it in the loop: first is
the last unit searched. Its item is then 3, 7 or 13, and becomes 3, losing a banner or armour
given with it: the remake does this as the original does.)

## Part 12: the end (L6DC3)

With a screen: `home`; `call` 3528; main memory 9 = 11. Return 11 (`Module.Subversion`).

## Every wait, in one table

A's only waits, in the order they come. None has `side`: the side moving (the byte TU+1) answers
them (`src/ui/owner.ts`: A is one of the mover's modules). Each is preceded by one `pollRnd`, every
time it is yielded (again after an ignored key too): one draw in the classic game, none in
comparison mode (`reading.md`, "RND while waiting for a key": A's row).

| Where | The wait | Keys that act |
|---|---|---|
| a unit's display, human side: each arrival (Parts 4–9), each item given to a unit on the map (Part 11) | `{ kind: 'space', screen: 'arrival' }` | space (32) |
| the replacements' end, human side, turn 2 on (Part 10) | `{ kind: 'space', screen: 'replacements' }` | space (32) |

Any other key (a small letter included) yields the same wait again, with nothing printed (but its
`pollRnd` again, as above). A computer side has no wait at all in A. Headless, the waits are the
same, in the same order, with the same fields.

## The pauses and the marks

| Pause | Where | How many |
|---|---|---|
| `delay` 1500 (`'compiled'`) | a unit's display, computer side, after `mark` 0x5D21 | one per unit shown |
| `delay` 3000 (`'compiled'`) | Part 10, step 1 | one per A |
| `work` 31000 (no label) | Part 10, step 6.6, human side, after each unit's running total | 203 per A, turn 2 on |

The `delay` counts are the original's FOR 1 TO n (n passes). The marks are 0x5D21 (each computer
side's display, before its pause) and 0x67F3 (Part 11's start), both with a screen only. A says
nothing (`say` is never called).

## Without a screen

Headless (`ctx.screen` absent), A:

- yields the same waits, in the same order, with the same fields;
- makes the same draws, the polls included, and the same `rndKey` calls;
- makes every change to the state block, with the same values and in the same order (the DATA,
  the listings' UN bytes, the arrivals, the troops, the items, the totals);
- reads what it reads with a screen (the unit's nation and type in each display, which set A's
  variables);
- makes no screen action, no pause, no mark, and writes no main memory.

## Calls to the foundations

In order, as they come, each with `ctx.state` and `ctx.tables`:

- **`unitsInSquare(tx, ty)`**: each listing (Part 2: the capital, each neighbour tried past the
  map and terrain tests, and Neraka's squares). The module writes UN + i = each entry's slot, and
  keeps the count and entry 0's side (255 for none).
- **`placeUnit(side, slot, tx, ty)`**: each arrival (Part 3, step 5), before the display's pokes
  and `changedSquare()`.
- **`zoneOfControl(side, tx, ty)`**: the front line, step 6, for each unit that passes steps 1–4.
  Only `total` is read.
- **`searchUnits`**: the front line, step 7, with the eleven fields as given there. Only whether the
  list is empty and the first hit's `distance` are read.
- **`tileCode(state, tx, ty)`** (`context.ts`, not a map routine): each terrain.
- The map display, as screen actions: `call` 3534 (Part 1; each display), `call` 3492 (each
  display), `changedSquare()` (each arrival with the square on the map).

No routine's result goes into main memory, and A keeps no result pages (Where the remake differs
from the original, 1).

## The draws, in order, and comparison mode

In order, as they come:

1. Part 4: r (one draw, always); if r ≤ 20, one draw per try, 1 to 21; then the wizard's arrival,
   if any, with its display's polls.
2. Part 5: each arrival's display's polls.
3. Part 6 (events 56 or 59, the Highlord's phase, the search by Neraka finding a square): one
   draw per try, 1 to 21; then the citadel's arrival, if any, with its display's polls.
4. Parts 7, 8 and 9: each arrival's display's polls.

(An arrival's display's polls: a human side only, one `pollRnd` before each yield of its wait,
ignored keys included; a computer side's display draws nothing.)

5. Part 10 (turn 2 on), for each u from 0 to 202: the `rndKey` call; then, for a unit that reaches
   step 6.5: the roll (always), then for a fleet 100 × RND, for any other rate × RND then 100
   × RND. Then, a human side: one `pollRnd` before each yield of the replacements' wait.
6. Part 11: each item's display, human side: one `pollRnd` before each yield; after each giving
   of codes 1–3 (the loop's and the fallback's), the 4 × RND draw.

Nothing else draws.

**Comparison mode.** Until Part 10's first `rndKey`, the draws come from the stream the driver made
current at A's start, `('module', 1, the byte TU, the byte TU+1)` (`reading.md`, "Comparison
mode"). Part 10 makes `('replacements', the byte TU, side, u)` current before each unit, for every
u 0 to 202, whether the unit gets replacements or not. So Part 11's 4 × RND draws come from the
stream of unit 202, `('replacements', TU, side, 202)`; on turn 1 (no Part 10) from the module's
stream. The polls draw nothing in comparison mode. In the classic game each draw is the next of the
one stream. The driver's think time after each key (220 passes a second for A) is the driver's, not
A's.

## The write table

### A's variables

| Variable | Written at | Read at |
|---|---|---|
| turn, hl, ws | Part 1 | Part 10 (turn); Parts 5–7, 11 (hl, ws) |
| side | Part 1; Part 11, step 2 | everywhere |
| u | Parts 4–9 (the unit tried); Part 10's loop; Part 11's loops, and the fallback | each reading, each arrival and display; Part 6's search (u as left by Parts 4 and 5) |
| troops, H, quality, item | each read troops; troops by Part 3 step 7 and Part 10; item by each award | Parts 3, 4, 7, 8, 10, 11; H at each U1 write and Part 3 step 1 |
| carrying, nation, race | each read nation; nation also by Part 2 (the list), Part 9, Part 10's count | the display; Part 8 (carrying); read status |
| type, owner | each read type | the tests; Part 2's room test (the type of u at the search's start); Part 3; the display; Part 10 |
| status | each read status | Part 2 (= side, and as the capital's test); Part 9 (knights); Part 10 (rate, conquered) |
| x, y, pos | Part 1; Part 2 (the capital); each read position | Part 2's neighbours; Part 3 steps 1–2; Part 10's square; the display's square (showMode 1); Part 11's front line |
| tx, ty | Part 2; Part 9; Part 10; the display (showMode 1); Part 11's front line (step 6) | each listing, terrain, arrival and display; the front line's zone of control |
| slot | Part 3; Part 10; the display (showMode 1); the front line's loop (each slot) | Part 3; the display's test; Part 10's position; the front line's read position and search |
| count, first side | each listing | Part 2 |
| terrain | each terrain | Part 2; Part 10 |
| found | Part 2 | Parts 4–8 |
| tries | Parts 4, 6; Part 10 (troops before, each unit that reaches step 6.5) | Parts 4, 6 |
| showMode | Part 3 (0); Part 11 (1) | the display |
| level | Part 10 | Part 10 |
| received, conquered, rate | Part 10 | Part 10 |
| code, forSide, given, first | Part 11 | Part 11 |

H is the only one whose last value matters across Parts beyond what the Parts say: with no free
slot (Part 3, step 1) the arrival takes slot H, the bit 8 of the troops last read (in Parts 4–8,
the arriving unit's; in Part 9, the previous arrival's after its placement, at step 7, or for unit
200 whatever was read last before Part 9, and 0 if A has read no troops yet: a Whitestone phase
where Part 4 drew r > 20 and Part 7 did not run).

### The state bytes A writes

| Byte | Written | Value |
|---|---|---|
| NA + 0 … NA + 97 | Part 1 | A's DATA items 0–97 |
| UN + i, i from 0 | each listing (Part 2) | the slot of the i-th unit listed (up to the square's count) |
| UD + 4 × pos + 2 | each arrival, step 2 | the icon + 64 + 17 × side |
| U9 + u | each arrival, step 3 | 63 |
| U6 + u | each arrival, step 4 | side + 3 × type |
| UD + 4 × pos', +0 and +1; the map byte's bit 7 | each arrival, step 5 (`placeUnit`, pos' = slot + 180 × side) | the square; the occupied flag |
| U0 + u, U1 + u | each arrival with option < 6 and type < 5 or 8 (step 7); each unit that reaches Part 10, step 6.5 (a gain of 0 included) | write troops |
| TU + 46 + 2 × side + 4 × type, and the next byte | each arrival (step 8); each unit that reaches Part 10, step 6.5 | the side's 16-bit troop total, high byte first |
| U7 + u | each arrival, step 10 | slot |
| SL + 180 × side + slot | each arrival, step 10 | u |
| U1 + u | each item given (Part 11) | item + 15 × quality + 128 × H |

Nothing else. (In Part 10 the total's address uses owner, which equals side there.)

A reads, besides: TU, TU+1, UN+10, UN+11 (Part 1), TU+298 (each PRESS line), UN+20+side (each
display; Part 10), TU+330+side (each arrival), TU+332+side (the front line), TU+607 to TU+631 and
TU+607+nation (read status), TU+688 to TU+703 (the directions), TU+94 on (the terrain), TU+384 on
(a leader's name), UN+25+status (Part 10), the units' fields, SL, UD, the map, and NA + 0 to NA +
97 (its own DATA, read back in Part 2).

### Main memory A writes (with a screen)

Beside what the screen's calls and the map display write (`docs/rules/screen.md`,
`docs/rules/map-display.md`): 32, 33, 34, 35, 3225, 801, 798, 837, 843 (Part 1); 8 and 9 (Part 1,
each arrival, each display; 9 = 11 at the end); 251 and 235 (each arrival); 0, 44, 45 (each word and
name). Nothing else: none of A's variables, and none of the original's pokes around the map
routines (Where the remake differs from the original, 1).

## Comparisons and the FAC

Each formula, as the original's statement has it (the compiled rule, `reading.md`: a complex left
operand stored, the right operand the FAC unrounded, an assignment rounds):

| Formula | How it is worked out (with `fac`) |
|---|---|
| r = 100 × RND (Part 4) | RND drawn, times 100, stored; compared with 20 |
| 213 + INT(3 × RND), 210 + INT(3 × RND) | RND drawn, times 3 in the FAC, INT, stored; plus the whole numbers |
| INT(troops × ((4 + 2 × option) ÷ 10)) (Part 3) | 10 in the FAC; 4 + 2 × option (whole, stored) divided by it; troops times the FAC; INT; stored: `fac(10).divInto(4 + 2 × option).mul(troops).int().st()` |
| roll = fortified × RND | RND drawn, times fortified, stored |
| base = INT(roll × (4 − 2 × (type = 2))) | (type = 2) times 2, subtracted from 4, in the FAC; roll times it; INT; stored |
| a fleet's 100 × RND < rate × 12 + conquered × 2 | RND times 100, stored (the left side); the right side whole |
| g = base + (foot + rate × RND) | RND drawn, times rate, in the FAC; foot plus it; base plus that; stored: `fac(RND).mul(rate).add(foot).add(base).st()` |
| 100 × RND < conquered × 10 | RND times 100, stored; the right side whole |
| gain = g + (the comparison) | the comparison (0 or 1) in the FAC; g plus it; stored. INT(gain) is taken of the stored value |
| given > 4 × RND (Part 11) | RND times 4 in the FAC: exact (only the exponent changes), so comparing with the stored value is the same |

Every other value is a whole number, and every other comparison is of whole numbers.

**FAC finding: the arrival's troops.** With option 1, 2, 4 or 5, the quotient (4 + 2 × option) ÷ 10
(0.6, 0.8, 1.2, 1.4) is held in the FAC a little below its value, so troops × it, for troops a
multiple of 5 from 5 to 510, comes out just below the whole number, and INT gives **one less** than
the exact product (0 troops stay 0): with option 1, 120 troops become 71 (not 72), 5 become 2; with
option 4, 140 become 167 (not 168). Troops not a multiple of 5 come out as INT of the exact product.
Option 3 gives 10 ÷ 10 = 1 exactly: the troops are unchanged. (Option 0 would do as 1, 2, 4 and 5
do: 120 would become 47, not 48; options are 1–5.) The same formula, with the same result, is
module Q's turn 1 strengths (`docs/rules/turn-start.md`).

A works out each formula as the table says, through `fac`, and compares stored values. No
comparison in A has a FAC with a rounding byte on its right, so FCOMP's carry case cannot arise.

## Playing on past turn 30

A reads no table by the turn, the year or the season: its arrivals come from the news events and
the dice, and its season texts (DATA items 98–102) are never printed. Past turn 30 (up to turn 200,
`GameOptions.playOnOffered`):

- turn = 1 is false, so the replacements come every turn, as from turn 2;
- the events hl and ws are Q's, chosen from year 6's tree for every later year
  (`docs/rules/turn-start.md`); A awards them as on any turn;
- the `rndKey` parts carry the turn as it is (up to 200);
- nothing else reads the turn.

## The limits

- **No free slot** (every slot of the side, 0–179 or 0–159, has x not 255): A places the unit in
  slot H (0 or 1: bit 8 of the troops last read, "The write table"). The icon goes into
  the last slot's entry (179 or 159, step 2's pos); `placeUnit` finds slot H on the map already and
  does nothing; with a screen, (8, 9) are poked and the square redrawn all the same; U7 + u = H and
  SL + 180 × side + H = u (the slot's own unit is dropped from the list). The original takes another
  value there (Where the remake differs from the original, 3). No game comes near a full side.
- **No square found**: a wizard (Part 4) or a Draconian unit (Part 8) does not arrive this turn (the
  Draconian's turn passes without another unit tried); Soth's units (Part 5) each go on to the next;
  a citadel (Part 6) is not drawn for; a good dragon (Part 7) stops the dragons for the turn. The
  knights (Part 9) need no square.
- **A crowded square**: each listing (a capital, a neighbour, Neraka's squares) writes one byte per
  unit listed from UN on, up to 128. A square of 11 or more units reaches UN+10 and UN+11 (the
  events, already read into hl and ws: no change to A), 21 or more UN+20 and UN+21 (the computer
  flags, read again at each display and in Part 10), and 34 or more TU itself (UN + 33). A writes
  them all, as the original does. Arrivals do not make such squares (the room test
  takes at most 9 units, for a wizard; Neraka's squares at most 2; the knights' square has no test),
  and no game is known to stack so many.
- **A unit carried as cargo** (Part 10): its slot is 255, so its position is read from the entry 255
  + 180 × side: for the Highlord, Whitestone's slot 75's entry (that unit's square, or (255, 255),
  whose map address wraps below $D000 and reads 0 through the `stray` hook: tile 0, terrain 11,
  not fortified); for Whitestone, the entry at $EE84, inside the map ($EDF8 + 140: the tile bytes
  of row 2), so its x and y are two map bytes. The terrain is then whatever lies at that address,
  through `tileCode`. The remake and the original do the same with the state block; the
  original's read below $D000 sees its own memory (`docs/stray-reads.md`, "Squares off the map").
- **The replacements' rate by status**: rate reads UN + 25 + status, status being the unit's
  nation's. A unit of nation 25, 26 or 27 (the Clerist Tower's, Soth's, none: wizards, leaders)
  reads its status from TU + 632, TU + 633 or TU + 634, which are not nation bytes: TU+632 holds F's
  defender's strength in percent from the last battle (100 makes status 2, so UN+27, the alliance
  level), TU+633 F's display flag (0 or 1: status 0, UN+25). So a Clerist knight's rate follows the
  last battle's TU+632 (statuses 0–5, UN+25 to UN+30), and a wizard's (nation 27) TU+634's. A does
  as the original does.
- **Troops over 511** are cut to 511 (Part 10). A total past 65535 would make a POKE above 255 (the
  original keeps the low byte; the remake's `poke` throws): no game comes near.
- **Event items with no taker**: the front line with no eligible unit gives nothing (first stays
  255). A unit off the map gets its banner or armour all the same, without display.

## Lines never reached

L4CDC and L4D13 (two other windows), L4ED7 (the cursor at (x, y)), L4F45 and L4F85 (PRESS <SPACE>
TO CONTINUE prompts), L51E2 (the patrol fields), L533E (a slot's unit), L53C5 (a hero's byte),
L5429 (the bottom lines blanked then the PRESS line), L547E and L54B5 (the paddles and a pause from
59645), L54F6 to L56FD (a cursor moved by keys or the joystick), L5700 (a distance), and L5DAA (the
armour with an owner test: Part 11 enters past it, at L5DBB). V911C, which would send A to D in
place of K at its end, is never set. DATA items 98–102 and 105 are never used.

## Where the remake differs from the original

This doc gives the remake's behaviour in each:

1. **The pokes around the map routines.** Before each listing (L4FB6) the original POKEs $08 and
   $09 with the square, calls 3477, and reads the slots from $0880 on and the side from $0800; before
   each terrain (L5021) it POKEs $08 and $09, calls 3483 and reads the tile code at 841; before the
   front line's zone of control (L505B) it POKEs 800 with the side and $08 and $09 with the square,
   calls 3489, POKEs 837 with 255 and reads $080A; before its search (L50A6) it POKEs 813, 815, 816,
   817, 819, 823, 843, 842, 838 (99), 839 (5) and 846, calls 3516, and reads $0900 and $0981. The
   remake makes none of those pokes and writes none of the results into main memory: it uses
   `unitsInSquare`'s list, `tileCode`, `zoneOfControl`'s `total` and `searchUnits`'s list. So at
   A's end main memory $08 (and the other bytes) can differ from the original's.
2. **The start's clearing.** The original clears the whole window (the pokes 32–35, HOME, CALL
   3528) at L4C2A and again at L5EB4, then makes HOME and CALL 3528 once more (L4D61). The remake
   makes the pokes once and HOME and CALL 3528 twice. The screen ends the same.
3. **The slot with no free slot.** The original's slot is its V9447 as last set, which many steps
   set besides reading troops: the search's directions (dir + 15, 16–23), read nation (the byte U3 +
   u less its bit 7, in Part 8 and in every display), the total (L4C82: the high byte), the option
   (L63E2), the blanking's 22 (L5B6A). The remake's is H, the bit 8 of the troops last read.
   No game comes near a full side.
4. **The front line's loop.** In the original, a unit's display with showMode 1 sets the loop's own
   variable (V934E) to the unit's slot, the byte U7 + u, so after a medallion given in the loop the
   loop goes on from that slot (and with 255 it ends, with no fallback). The remake keeps its
   own loop count. The two agree whenever SL and U7 agree, as they do in every game.

None of these changes the state block in play: (1) is in memory nothing reads (each module's own
pokes come before its routines), (2) gives the same screen, (3) and (4) are reached by no game.
(A's variables do not live in main memory in the remake: that is `reading.md`'s general rule, not
an item of A's.)

## A computer side, and the computer Whitestone

- **The computer branch** is the byte UN+20+side = 1: in play, the computer Highlord (UN+20 = 1);
  Whitestone only where a test sets UN+21. It changes three things: each unit's display has no
  PRESS line and no wait, but `mark` 0x5D21 and `delay` 1500 (Part 3); the replacements' level is 1
  (2 more to each unit's rate); and the running total, its pauses and the final wait are left out
  (Part 10). Its draws are the same as a human's but for the polls.
- **The computer Whitestone** (the remake's) keeps UN+21 at 0: A runs its human branch, with every
  wait, and the computer Whitestone answers with space. What the Play page then shows in their
  place (the original's computer-side screens: no PRESS line, the display held for 1500 passes, no
  running total) is drawn by `src/rules/computer/presenter.ts` from A's screen, outside A
  (`docs/rules/computer-whitestone.md`). A does nothing for it.
