# Subversion (module K)

This is module K, the subversion phase (module 11): for the side whose turn it is, the list of its
units on subversion patrol (off the map, slowing the enemy's quest: `docs/rules/quests.md`, Part
3); then, for a human side, a menu to send more units on patrol (at most 10), to bring one back to
a fortified square of its own nation, or to look at the map; for the computer Highlord, a chance
for each of seven units to go on patrol. Then module E. It is written for a reader who has never
seen the original, and gives what K does after every key: the state block, the screen, all of
main memory, RND and its count, with a screen and without one.

Conventions are `docs/rules/reading.md`'s, and this doc relies on it throughout (the waits, the
screen actions, the pauses, the draws, the variables that carry over, the FAC, the stray reads).
K is a compiled module: its arithmetic follows "The compiled modules: how their code evaluates".
The screen's calls are `docs/rules/screen.md`'s, the map display's `docs/rules/map-display.md`'s,
and the map routines' `docs/rules/map-routines.md`'s.

This doc gives the remake's behaviour, which follows the original (K's compiled code) except
where "Where the remake differs from the original", near the end, lists a difference. Citations
are K's labels (L60E6 and the like) and its variables' addresses (V8FC4); they are citations
only, and nothing here needs them.

## Contents

- Terms and names
- What K uses of its context
- K's start, its exit, and what it leaves
- The screen's pieces
- Part 1: the start (L49A9, L69D7)
- Part 2: a round: the frame and the list of units on patrol (L60E6–L6256)
- Part 3: the computer Highlord's choices (L5F1B, L5F7E)
- Part 4: the key reader and the menus (L4E25, L5432)
- Part 5: the main menu (L626F–L6358)
- Part 6: the map cursor (L5561, L577F)
- Part 7: the cursor menu: CURSOR, GET, EXIT (L5971–L5C16)
- Part 8: ADD: sending units on patrol (L6366–L6652)
- Part 9: going on patrol (L651E)
- Part 10: REMOVE: choosing the unit (L665B–L6768)
- Part 11: the recall (L6769–L69A2)
- Part 12: the stacking count, and its stray read (L5D1D)
- Part 13: placing the unit (L5E1F)
- Part 14: MAP (L604C–L60DD)
- Part 15: the end (L6A23)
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

- **Side 0** is the Highlord, **side 1** Whitestone. **The side** is the byte TU+1 and **the turn**
  the byte TU, both read once at K's start (Part 1; V93F5, V93F0).
- **The byte X** means the state block's byte at the address X, read with `ctx.state`'s `peek` and
  written with its `poke`. Every address K reads or writes in the state block lies in $D000–$FFFF,
  but for the stray read of Part 12.
- **A computer side**: the byte UN+20+side is 1. K reads it **once**, at K's start (Part 1), into
  **computer** (true or false), and uses that value everywhere in K: the round's frame (Part 2),
  the choice between the computer's patrols and the menus (Part 2), a unit's name (nothing is
  printed for a computer side) and the end's pause (Part 15: a computer side's, as in the
  original; the original reads the byte at each use, Where the remake differs from the original,
  3). In play it is the computer Highlord (UN+20 = 1); a human Highlord has UN+20 = 0. Whitestone
  is always human here: in the remake UN+21 stays 0 even when the computer Whitestone plays ("A
  computer side, and the computer Whitestone").
- **The unit arrays**: Uk = $D000 + 255 × k for k = 0 to 9 (U0 = $D000, U1 = $D0FF, U2 = $D1FE, U3
  = $D2FD, U4 = $D3FC, U5 = $D4FB, U6 = $D5FA, U7 = $D6F9, U8 = $D7F8, U9 = $D8F7); "the byte Uk +
  u" is unit u's field k. **SL** = $D9F6, the side lists: the byte SL + 180 × side + slot is the
  unit in that slot (255: none). **UD** = $E7B8, the slots' positions: a slot's entry is at UD + 4
  × pos, with **pos** = slot + 180 × side, and holds x (+0), y (+1) and the map icon (+2). K works
  these addresses out itself, with 180 for both sides. **NA** = $E485 (here a scratch list).
- **On patrol**: bit 7 of the byte U2 + u (the byte is 128 or more). Its low six bits are the
  unit's OP, bit 6 its moved flag (`docs/state-layout.md`). A unit on patrol is off the map: its
  slot is freed (U7 = 255, its side-list entry 255, its position (255, 255)), and its map icon is
  kept in U9 until it comes back.
- **Reading a unit** (u is the unit K works on, V936E). Each reading is a step of its own, and sets
  only what it lists:
  - **read troops** (L4FE9): v1 = the byte U1 + u; **H** = INT(v1 ÷ 128); **troops** = the byte U0
    + u + 256 × H; **quality** = INT((v1 − 128 × H) ÷ 15); **item** = v1 − 128 × H − 15 × quality.
  - **read patrol** (L5052): v2 = the byte U2 + u; **onPatrol** = INT(v2 ÷ 128); **op** = (v2 −
    128 × onPatrol) mod 64 (the OP, without the moved flag).
  - **read nation** (L50A3): v3 = the byte U3 + u; **carrying** = INT(v3 ÷ 128) (bit 7: carrying
    units, or carried as cargo); **nation** = (v3 − 128 × carrying) mod 32; **race** = (the byte
    U4 + u) mod 32.
  - **read type** (L5154): v6 = the byte U6 + u; **type** = INT(v6 ÷ 3); **owner** = v6 − 3 × type
    (0, 1, or 2 for a unit that has not yet arrived).
  - **read fatigue** (L5124): v5 = the byte U5 + u; **fatigue** = INT(v5 ÷ 10); **ordinal** = v5 −
    10 × fatigue; then read type.
  - **read all** (L4FDC): read troops, read patrol, read nation, read fatigue (with read type), in
    that order.
  - **read status** of a nation n (L5201): **status** = INT((the byte TU + 607 + n) ÷ 50).
    Statuses: 0 allied to the Highlord, 1 allied to Whitestone, 2 neutral, 3 conquered by
    Whitestone, 4 conquered by the Highlord.
  - **read position** (L51C9) of the slot **slot** on the side: pos = slot + 180 × side; **x** =
    the byte UD + 4 × pos; **y** = the byte UD + 4 × pos + 1.
- **x and y are the cursor too.** K keeps one pair, x and y (V93A7, V93A2), for the map cursor's
  square and for a read position: a read position moves the "cursor" to the slot's square, and
  the cursor's square is what the map pieces draw. Each Part says where it sets them.
- **Types**: 0 infantry, 1 cavalry, 2 fleet, 3 pegasus, 4 griffon, 5 dragon, 6 citadel, 7 leader,
  8 Draconian, 9 wizard (`docs/state-layout.md`).
- **The terrain of (x, y)** (L4F53) is the byte TU + 94 + c, with c = `tileCode`
  (`src/engine/rules/context.ts`) of (x, y): the map byte at $EDF8 + 70 × y + x, bit 7 cleared.
  Terrain types (`docs/state-layout.md`): 9 port city, 14 tower, 15 dwarven fort, 16 fortress, 17
  (not fortified), 18 fortified city, and the rest. The word printed for terrain t is WL2's word t
  + 53.
- **The country of (x, y)** (L5C57), a nation number (27: none), from the country map, which is
  run-length coded by column:
  1. p = $E23B + (the byte $E42F + x) + 255 × (1 if x > 39, else 0); covered = 0.
  2. b = the byte p; p = p + 1; run = INT(b ÷ 32); code = b − 32 × run.
  3. covered = 1 + (covered + run) + 15 × (1 if code is 30, else 0).
  4. If code is 31: the country is 27; done.
  5. If y ≥ covered: back to step 2.
  6. The country is code, or 27 if code is 30.
- **Listing a square** (x', y') (L4EE8): the list is `unitsInSquare(x', y')`; for each entry i in
  order, the byte UN + i = its slot (written into the state block); **count** = the list's length
  (V938E); **first side** = entry 0's side, or 255 for an empty list (V9389: the original's $0800).
  Listing is done at the cursor's square (x, y) in Parts 7 and 11. count is also the variable
  Part 2 counts the listed patrols in (below): the two share it.
- **WL2's words** (`docs/rules/screen.md`, "DRAW.F's strings"): word 0 HIGHLORD, 1 WHITESTONE;
  8 + type the type's (INF, CAV, FLEET, PEGASUS, GRIFFON, DRAGON, CITADEL, LEADER, DRACONIAN,
  WIZARD); 20 + ordinal (1ST … 10TH); 30 + race; 53 + terrain; 77 + k a leader's name; 142 +
  item. **Nation names** are the list at $E52F (NAT.DAT, which the loaders put there before K:
  `docs/rules/loader.md`); name 27 is whatever that list holds there. K never reads the words
  itself: the screen prints them.
- **The keys** (`reading.md`, "Waits"): space 32; the arrows ← 8, → 21, ↓ 10, ↑ 11; the capital
  letters as their codes (I 73, J 74, K 75, M 77 and the rest). Small letters are other keys.

### K's variables

K's values are numbers but two texts, all 0 when K starts, global to the module (`reading.md`,
"Variables"). The names here are this doc's; code may name them as it likes, and may keep a
value local where nothing later reads it.

| Name | What it holds | Original |
|---|---|---|
| side, turn | the bytes TU+1 and TU, from Part 1 | V93F5, V93F0 |
| computer | the byte UN+20+side is 1, from Part 1 | (read at each use) |
| labels | K's DATA texts, from Part 1 | A8FF8$ |
| key | the last key read by a menu | V939D |
| u | the unit worked on | V936E |
| troops, H, quality, item | read troops | V937F, V943B, quality, item |
| onPatrol, op | read patrol | onPatrol, V9355 |
| carrying, nation, race | read nation | carrying, V9346, V933C |
| fatigue, ordinal | read fatigue | fatigue, ordinal |
| type, owner | read type | utype, owner |
| slot, pos | a slot of the side, its entry's number | V9308, V9303 |
| x, y | the cursor's square; a read position | V93A7, V93A2 |
| count, first side | a listing; count also Part 2's count of listed patrols | V938E, V9389 |
| patrols | the units on patrol counted (Part 2), plus each sent since (Part 9) | V8FC4 |
| choice | the main menu's item (Part 5); the recall menu's (Part 11) | V8FBF |
| option | the cursor menu's item (Part 7) | V92B1 |
| pick | the item in the list of a square's units (Part 7) | V92B1 |
| selected | the unit chosen to recall (Part 10) | V8FD8 |
| row | the line of the list (Part 2) | V92B6 |

### K's DATA

K reads its DATA at its start (L69D7): 17 texts, items 0 to 16. It reads them from K's image on
the disks (`compiledData` on the file `ctx.files('K')`, a list of texts). With the game's disks
they are:

| Items | Meaning | Values |
|---|---|---|
| 0–4 | the seasons | MAR/APR, MAY/JUN, JUL/AUG, SEP/OCT, WINTER: never printed |
| 5–8 | the main menu (Part 5) | ADD, REMOVE, MAP, EXIT |
| 9–11 | the cursor menu (Part 7) | CURSOR, GET, EXIT |
| 12–13 | a unit got (Part 8) | ADD, EXIT |
| 14–16 | the recall menu (Part 11) | CURSOR, REMOVE, EXIT |

The DATA ends with an empty item (17), never read. **label i** below is item i. (The recall menu's
second item, which places the unit, reads REMOVE.) The original also sets a text of 38 spaces
(V93AC$) at the start; this doc writes it out where it is printed.

## What K uses of its context

- `ctx.state`, `ctx.tables` (for the map routines, and `maxX`, `maxY` in Part 6 and Part 13),
  `ctx.rnd`, and `ctx.screen` (absent headless).
- `ctx.files`, with or without a screen: the file `K`, for its DATA (Part 1). K assumes it is
  given.
- `ctx.fixes` and `ctx.originalBugs`, through `fixed` (`src/engine/fixes.ts`), for one fix:
  `stack-limits` (rules), at the recall's stacking count, and only when that count is 2 (Part 12,
  step 7). It is the same fix, with the same id, as D's (`docs/rules/movement.md`).
- `ctx.strayRead`, `ctx.usrRead` and `ctx.strayImpact`, each when given, at the stacking count of
  an empty square (Part 12). That is K's only stray read.
- `pollRnd` (`src/engine/rules/context.ts`) at every wait, with the context (`reading.md`, "RND
  while waiting for a key": K's row).
- `fac` (`src/engine/applesoft/fac.ts`) for the computer Highlord's chance ("Comparisons and the
  FAC"); `tileCode` (`src/engine/rules/context.ts`) for the terrain; `drawBox` (the same file)
  headless.
- The map routines `unitsInSquare`, `placeUnit` and `removeUnit` (`mapRoutines` in
  `src/rules/map/routines.ts`), with `ctx.state` and `ctx.tables` ("Calls to the foundations"). K
  makes no result pages object: it reads its routines' results from their return values.
- Nothing else: not `ctx.rndKey` (K names no stream), `say`, any other fix (`fixed` is asked only
  for `stack-limits`; the stray read `recall-phantom` follows the readers, not `fixed`: Part 12),
  `saveDisk`, `playOn` or the rest. K ignores `entry`.

## K's start, its exit, and what it leaves

- **The start.** K is module 11 (`Module.Subversion`), after A. It does nothing until its first
  resumption (`reading.md`, "The module's entry"); then it runs Part 1, then a round (Part 2),
  yielding at each wait. A round may end by starting a new round (Part 2 again, the list made
  afresh) or by the end (Part 15).
- **The exit.** K always returns **5** (`Module.Diplomacy`, module E), after Part 15. With a screen,
  its last action is main memory 9 = 5 (the original's POKE 9, 5).
- **What K leaves in the state block**: the patrols sent and recalled (each unit's U2, U7, U9, its
  slot's side-list entry and position, the map's occupied flags, a leader's status byte); NA + 4
  to NA + 13 (the last round's list); UN + 0 on (the last squares listed, and the unit chosen);
  $FCA7 (the boxes). "The write table" lists every byte.
- **What the loaders read**: K writes the byte UN (each listing, and the unit got: Part 7) and UN+1
  (each listing of two units or more), but the loaders read UN only before P and UN+1 only before
  I, and neither follows K. K never writes main memory 880.

## The screen's pieces

Each is a sequence of screen actions (`reading.md`, "Screens"), skipped headless unless it says
otherwise.

- **A word w** (L4C1B): main memory 0 = w, 44 = 83, 45 = 222 (each a `poke` on the screen; $DE53,
  WL2.DAT), then `call` 3537.
- **A nation's name n** (L4C4B): main memory 0 = n, 44 = 47, 45 = 229 ($E52F), then `call` 3537.
- **Rows r1 to r2 blanked** (L4B1F): for r = r1 to r2: `vtab` r, `htab` 2, print 38 spaces (not
  ended). Always r1 ≤ r2.
- **The phase line** (L4B4F): `call` 3549 (the bottom lines cleared); `vtab` 22; `htab` 1; the word
  side; print ` SUBVERSION PHASE` and end the line.
- **The prompt** (L539D), with or without the bottom line: the phase line; print `MOVE CURSOR OR
  PRESS <SPACE> TO EXIT` and end the line; then, **with the bottom line** only, the bottom line.
- **The cursor drawn** (L4D7A): main memory 8 = x, 9 = y; `call` 3492.
- **The bottom line** (L53BF), at the cursor (x, y): `vtab` 24; `htab` 1; `spc` 38; `vtab` 24;
  `htab` 1; the word (the terrain of (x, y)) + 53; print `(`; the nation's name (the country of (x,
  y)); print `)`; the cursor drawn. (K works out the terrain and the country headless too; they
  only read the state block, so they may be skipped there.)
- **The map screen** (L4B75, L4D5E, L4D7A), centred on (x, y): `home`; `call` 3528; main memory
  3225 = 0, 801 = 0, 798 = 0, 837 = 255, 843 = 255; main memory 8 = x, 9 = y; `call` 3534 (the
  window centred there and drawn); the cursor drawn.
- **The frame** (L4C7B): `home`; `call` 3528; `boxAt` 0, 0, 39, 23; `boxAt` 0, 4, 39, 4.
  **Headless**: `drawBox` with 39, twice (the state block's $FCA7 = 39).
- **NO UNITS AVAILABLE!!** (L69A5), where the position was set before: `inverse`; print `NO UNITS
  AVAILABLE!!` (not ended); `normal`; `delay` 3000 + 500 × (the byte UN+30).
- **MAX 10** (L4D3E): `vtab` 23; `htab` 3; `inverse`; print `MAX 10 UNITS ON SUBVERSION!!` (not
  ended); `normal`; `delay` 3000 + 500 × (the byte UN+30).
- **A unit's name** (L587A), for the unit u with the fields as last read, where the position was set
  before. If computer: nothing at all. Otherwise (none of it ended):
  1. if nation is not 27: the nation's name nation; print a space;
  2. if type is 7: w = 77 + v, where v is the byte at the address TU + 384 + u − 219 (a state
     block byte, not TU's value plus 384); if w > 101 and w is not 104: the word w (a leader's own
     name);
  3. if type is not 7: the word 20 + ordinal; and if race < 22: print a space, then the word 30 +
     race;
  4. print a space; the word 8 + type.
- **A unit's figures** (L5299), with the fields as last read:
  1. if type < 6 or type is 8: `vtab` 21; `htab` 30; print `#:`; `num` troops; `cr`;
  2. `vtab` 22; `htab` 1;
  3. if type < 3, or type is 7 or 8: print `QUALITY:`; `num` quality; print two spaces;
  4. if type < 2 or type > 6: print `ITEM:`; the word 142 + item; print two spaces;
  5. if type is not 6 and not 9: print `FATIGUE:`; `num` fatigue; print two spaces.

  (None of the prints ends its line but step 1's `cr`.)
- **The unit got** (L5C17): slot = the byte UN; u = the byte SL + 180 × side + slot; read all
  (with or without a screen). Then, with a screen: rows 21 to 23 blanked; `vtab` 21; `htab` 1; the
  unit's name; the unit's figures.

## Part 1: the start (L49A9, L69D7)

1. **K's DATA**: labels = items 0 to 16 (Part "K's DATA").
2. side = the byte TU+1. With a screen: main memory 792 = 32 − 14 × side, 793 = 17 (the map
   window's corner). turn = the byte TU. computer = (the byte UN+20+side is 1).

(The original also reads the byte TU+298, the joystick label, and never uses it.)

## Part 2: a round: the frame and the list of units on patrol (L60E6–L6256)

Each round starts here, with these values set afresh: count = 0, patrols = 0, choice = 0, selected
= 0, row = 6.

1. **The frame.**
   - **A computer side** (L4D96): with a screen, `home`; `call` 3528; `boxAt` 0, 0, 39, 23; `boxAt`
     5, 8, 33, 12; `vtab` 11; `htab` 8; the word side; print ` SUBVERSION PHASE` and end the line.
     Headless: `drawBox` with 39, then with 33.
   - **A human side** (L4C7B, L4CE8): the frame; then, with a screen, `boxAt` 0, 19, 39, 19; `vtab`
     3; `htab` 7; the word side; print ` SUBVERSION PHASE` and end the line. Headless: the frame's
     two `drawBox` with 39, then `drawBox` with 39.
2. **The list** (L6126). For u = 0 to 254, in order:
   1. If the byte U2 + u < 128 (not on patrol): the next u.
   2. Read all. If nation > 24: the next u.
   3. Read status (of nation). If status is 2, or 1 − side, or 4 − side: the next u. (So the
      Highlord lists units on patrol whose nation is allied to it or conquered by Whitestone,
      statuses 0 and 3; Whitestone those whose nation is allied to it or conquered by the
      Highlord, 1 and 4. The unit's owner is not tested.)
   4. The byte NA + 4 + count = u.
   5. With a screen: if selected is count (only for the first unit listed): `inverse`. Then `vtab`
      row; `htab` 3; the unit's name (nothing for a computer side, but the `vtab` and `htab` are
      made all the same).
   6. row = row + 1; count = count + 1. With a screen: `normal`.
   7. If count > 9: the list ends here (at most 10 units).
3. patrols = count.
4. **Nothing to do** (L6221): if count ≤ 9, and the byte TU + 332 + side is 0, and count is 0: with
   a screen, `vtab` 8; `htab` 10; NO UNITS AVAILABLE!! (with its pause). Then the end (Part 15).
   (TU+332+side is the side's last used slot; 0 when it has none. The test is made for both kinds
   of side.)
5. A computer side: Part 3, then the end (Part 15). A human side: the main menu (Part 5), with
   the menu items drawn.

## Part 3: the computer Highlord's choices (L5F1B, L5F7E)

For a computer side (in play the Highlord only; the same steps for any side whose flag is 1):

1. If patrols > 5: nothing more (the end, Part 15).
2. For u = 26, 3, 9, 58, 59, 170, 171, in that order:
   1. Read all. slot = the byte U7 + u. Read position (of slot: x and y become its square; for a
      unit off the map, slot 255 reads the entry 255 + 180 × side, for the Highlord Whitestone's
      slot 75's entry, whatever it holds: the read is made all the same, and the test of x below
      is on what it gives).
   2. If onPatrol is 1, or troops = 0, or x is 255, or carrying is 1, or owner > 0 (the unit is not
      the Highlord's, or has not arrived): the next u.
   3. If turn > 22: the next u (no draw).
   4. **The chance**: r = RND × (turn × 10 + patrols × 25) (one draw; "Comparisons and the FAC"). If
      r > 20: the next u.
   5. With a screen: main memory 792 = 200, 793 = 200 (the map window's corner moved off the map,
      so nothing of the map is drawn).
   6. **The unit goes on patrol** (Part 9), with this slot. patrols = patrols + 1 there.

So the chance that a unit goes is 20 ÷ (10 × turn + 25 × patrols), or certain when that divisor is
20 or less: with none on patrol, the first eligible unit goes for certain on turns 1 and 2, and with
a 25% chance on turn 8; each unit sent lowers the chance of the next. After turn 22 the computer
sends none, and with more than 5 listed at the round's start it sends none either. (The units are,
in the game's data, among the Highlord's own; K tests only the fields above.) Nothing is drawn on
the screen but what Part 9 draws, and no wait is made.

## Part 4: the key reader and the menus (L4E25, L5432)

Every wait of K is one of these. Each yield is preceded by one `pollRnd`, every time (again after a
key that does nothing).

### A menu's keys (L5432 with mode 0)

Given the item **sel**, the last item **max**, and the step **step** (for up and down):

1. `pollRnd`; yield `{ kind: 'menu', title: 'SUBVERSION', options: [], selected: sel }` (sel as it
   is at that moment). key = the key given.
2. Space (32): done, with sel; the menu's item is chosen.
3. a = 1 for ← (8) or J (74), 2 for → (21) or K (75), 3 for ↓ (10) or M (77), 4 for ↑ (11) or I
   (73), 0 for any other key. If a is 0: back to step 1 (nothing drawn).
4. new = sel − (1 if a is 1) + (1 if a is 2) + (step if a is 3) − (step if a is 4). If new < 0 or
   new > max: new = sel. Done, with sel = new and key not space: the caller redraws.

In every menu of K, step makes up and down go past the ends (step is larger than max), so only ←
and → move the item; up and down still end the key with the item unchanged, and the caller redraws
as after any arrow.

**A menu, drawn then keys** (the common pattern, for the main menu, the unit got's menu and the
recall menu): with a screen, each item i from 0 to the last, in order: `inverse` if i is the item
chosen, then the item drawn (each item's drawing ends with `normal`). Then the menu's keys; after
each arrow: the old item drawn again (normal), `inverse`, the new item drawn (which may be the same
item); then the menu's keys again. On space the item is chosen.

### The other keys

- **A cursor's keys** (mode 1): Part 6.
- **A list's keys** (mode 99; the list of a square's units, Part 7, and of the units on patrol,
  Part 10): yield the list's wait; on space done; on ↓ (10, M) or ↑ (11, I) the list moves (as each
  Part says); on any other key, the arrows ← and → included, the same wait again with nothing
  drawn.
- **A space wait** (Part 14): yield it; on space done; on any other key, the same wait again.

## Part 5: the main menu (L626F–L6358)

**The items** (L62F8): item i (0 to 3: ADD, REMOVE, MAP, EXIT) is drawn as: `vtab` 22; `htab` 3, 8,
16 or 21 (3 + 0, 5, 13, 18); print label 5 + i (not ended); `normal`.

**The menu drawn**: with a screen, rows 22 to 23 blanked; then the items, `inverse` before item
choice. Then the menu's keys (sel choice, max 3, step 4), redrawing as "A menu, drawn then keys"
says; choice is the item when space is pressed. Then by choice:

- **ADD (0)** (L6366): if patrols ≥ 10: with a screen, MAX 10 (with its pause); choice = 1; the
  menu drawn again (rows 22–23 blanked, the items with REMOVE inverse). Otherwise Part 8.
- **REMOVE (1)** (L665B):
  - if count is 0: with a screen, `vtab` 23; `htab` 3; NO UNITS AVAILABLE!! (with its pause); rows
    23 to 23 blanked. Then the menu's keys again **without the items drawn** (choice still 1):
    the keys and their redraws only.
  - otherwise Part 10.
- **MAP (2)**: Part 14.
- **EXIT (3)**: the end (Part 15).

count here is still Part 2's count (the units listed): nothing between changes it.

## Part 6: the map cursor (L5561, L577F)

The cursor is at (x, y). **The cursor's keys**:

1. `pollRnd`; yield `{ kind: 'cursor', prompt: 'MOVE CURSOR', x: x, y: y }` (x and y as they are
   at each yield: the wait follows the cursor).
2. Space (32): done.
3. **The direction** d: 1 (N) for I (73), ↑ (11) or 8 (56); 2 (NE) for O (79) or 9 (57); 3 (E) for K
   (75), → (21) or 6 (54); 4 (SE) for , (44) or 3 (51); 5 (S) for M (77), ↓ (10) or 2 (50); 6 (SW)
   for N (78) or 1 (49); 7 (W) for J (74), ← (8) or 4 (52); 8 (NW) for U (85) or 7 (55); 0 for any
   other key. If d is 0: back to step 1.
4. **Off the map?** nx = x + (the byte TU + 687 + d) − 1; ny = y + (the byte TU + 695 + d) − 1. If
   nx < 0, nx > `ctx.tables.maxX`, ny < 0 or ny > `ctx.tables.maxY`: back to step 1 (nothing
   drawn). (The game's data holds for d = 1 to 8 the steps of the directions named in step 3.)
5. With a screen: main memory 8 = x, 9 = y, 235 = 255, 804 = 1, 799 = d − 1.
6. **The step**, with or without a screen: x and y move one square in direction d, made as these
   parts in this order: x + 1 (for NE, E, SE), y + 1 (for SE, S, SW), x − 1 (for SW, W, NW), y − 1
   (for N, NE, NW). Before each part, if x is `maxX` or more (for x + 1), y `maxY` or more (for y +
   1), x is 0 (for x − 1) or y is 0 (for y − 1), the step stops there, the parts made kept.
   (Step 4 has already refused such a move, so with the game's data the step always completes:
   the new square is (nx, ny).)
7. With a screen: the map display's `moveCursor()`; then the bottom line (at the new (x, y)).
8. Back to step 1.

## Part 7: the cursor menu: CURSOR, GET, EXIT (L5971–L5C16)

Used by ADD (Part 8) and MAP (Part 14). It ends with **got** (the unit got: its slot in the byte UN)
or **exit**. option = 0 at its start, and it begins at the cursor:

1. **The cursor** (L5A0F): with a screen, the prompt with the bottom line. The cursor's keys (Part
   6). With a screen, rows 23 to 23 blanked. option = 1.
2. **The items** (L597A): with a screen, `vtab` 23; `htab` 1; for i = 0, 1, 2: `inverse` if i is
   option; print label 9 + i (CURSOR, GET, EXIT; not ended); `normal`; print two spaces (not
   ended). Then the menu's keys (sel option, max 2, step 3). If the key was not space: option = the
   new item, and step 2 again (all three items drawn again).
3. On space, by option:
   - **CURSOR (0)**: step 1.
   - **EXIT (2)**: done, with exit.
   - **GET (1)** (L5A33): option = 0. List (x, y). If count is 0, or the first side is not side:
     step 2 (with CURSOR inverse; nothing said). If count is 1: pick = 0, and step 5. Otherwise
     step 4.
4. **The square's units** (L5A75), pick = 0. With a screen: the frame; `vtab` 3; `htab` 3; print
   `UNITS IN SQUARE:` and end the line. Headless: the frame's two `drawBox`. Then for i = 0 to count
   (count + 1 lines, the last EXIT): with a screen, `inverse` if i is pick; then **line i** (below,
   with or without a screen). Then the keys:
   1. `pollRnd`; yield `{ kind: 'menu', title: 'UNITS IN SQUARE', options: [], selected: pick }`.
   2. Space: to 4.4.
   3. ↓ (10, M): pick + 1; ↑ (11, I): pick − 1; if pick < 0: pick = count; if pick > count: pick =
      0. Then line old pick (no `inverse` before it), `inverse` (with a screen), line pick. Back to
      4.1. Any other key: back to 4.1, nothing drawn.
   4. If pick is count (EXIT): the map screen at (x, y); then step 1 (option 0, the cursor again).
      Otherwise step 5.

   **Line i** (L5B4F): if i < count: slot = the byte UN + i; u = the byte SL + 180 × side + slot;
   read all (with or without a screen). Then, with a screen: `vtab` 7 + i; `htab` 3; `num` i + 1;
   print `)` (not ended); `normal`; `vtab` 7 + i; `htab` 7; if i is count: print `EXIT` and end the
   line; otherwise the unit's name. (So only the number and its bracket show inverse.)
5. **Got** (L5BF7): the byte UN = the byte UN + pick (the chosen unit's slot; with pick 0 the byte
   is written with its own value). Done, with got.

The list of a square holds the side's own units only (an enemy square is refused at step 3, and a
square's units are all one side's). x and y stay the cursor's throughout.

## Part 8: ADD: sending units on patrol (L6366–L6652)

1. x = 41 − 14 × side, y = 21 − side: (41, 21) for the Highlord, (27, 20) for Whitestone. With a
   screen, the map screen at (x, y).
2. **The cursor menu** (Part 7). On exit: with a screen, `home`; `call` 3528; then a new round
   (Part 2).
3. **Got**: with a screen, the map screen at (x, y). The unit got (its name and figures, with
   read all).
4. **The unit's menu** (L63C3): item i (0 ADD, 1 EXIT) is drawn as `vtab` 23; `htab` 1 + 5 × i;
   print label 12 + i (not ended); `normal`. With a screen: the items, `inverse` before item 0;
   then the bottom line. Then the menu's keys (sel 0, max 1, step 2), redrawing the two items as
   "A menu, drawn then keys" says (the bottom line is not drawn again).
   - **EXIT (1)**: step 2 (the cursor menu, at the cursor as it is; the map is not drawn again).
   - **ADD (0)**:
     1. If patrols > 9: with a screen, `call` 3549, then MAX 10 (with its pause). Step 2.
     2. slot = the byte UN; u = the byte SL + 180 × side + slot; read all.
     3. **UNIT INELIGIBLE** if type is 2 (a fleet), or carrying is 1 (carrying units or carried),
        or nation > 24 (the Clerist Tower's, Soth's, or no nation: such wizards and leaders): with
        a screen, rows 23 to 23 blanked; `inverse`; `vtab` 23; `htab` 1; print `UNIT INELIGIBLE!!`
        (not ended); `delay` 3000; `normal`; rows 23 to 23 blanked. Then step 4 again (the items
        drawn with ADD inverse, and the bottom line).
     4. Otherwise **the unit goes on patrol** (Part 9), with this slot. Then step 2 (the cursor
        menu, at the cursor as it is).

Any unit of the side's may go (the menu offers only the side's own squares): infantry, cavalry,
pegasi, griffons, dragons, citadels, leaders, Draconians and wizards, with a nation of 0 to 24,
neither carrying nor carried. Its OP, its moved flag and its square do not matter. The test of 10
uses patrols: the units listed at the round's start plus those sent since.

## Part 9: going on patrol (L651E)

Unit u, in slot slot of the side (the human's got, the computer's U7):

1. Read all; read position (of slot: x and y become the unit's square).
2. The byte U2 + u = 128 + op (on patrol; the moved flag cleared, the OP kept).
3. If type is 7 (a leader): a = TU + 508 + (u − 219) (the leader's status byte: its status in the
   tens, its rating in the units); tens = INT((the byte a) ÷ 10), units = (the byte a) − 10 × tens;
   the byte a = units + 10 × (7 if tens is 3, else 8).
4. icon = (the byte UD + 4 × pos + 2) − 64 − 17 × side; the byte U9 + u = icon (the map icon kept
   for the unit's return).
5. The byte U7 + u = 255. The byte SL + slot + 180 × side = 255.
6. (x0, y0) = the bytes UD + 4 × pos and UD + 4 × pos + 1 (the unit's square, as in step 1).
7. `removeUnit(side, slot)` (the state block's part, first).
8. With a screen: main memory 235 = slot, 8 = x, 9 = y, 251 = side; the map display's
   `changedSquare(x0, y0)`.
9. patrols = patrols + 1.

## Part 10: REMOVE: choosing the unit (L665B–L6768)

count (from Part 2) is 1 or more here.

1. If count is 1: selected = 0, and the recall (Part 11).
2. Otherwise: with a screen, the prompt without the bottom line (on the round's frame, under the
   list). Then the keys, with selected (0 at first):
   1. `pollRnd`; yield `{ kind: 'menu', title: 'UNITS ON SUBVERSION', options: [], selected:
      selected }`.
   2. Space: the recall (Part 11), with selected.
   3. ↓ (10, M): selected + 1; ↑ (11, I): selected − 1; if selected < 0: selected = count − 1; if
      selected > count − 1: selected = 0. Then line old selected, `inverse` (with a screen), line
      selected, `normal` (with a screen). Back to 2.1. Any other key: back to 2.1, nothing drawn.

   **Line i** (L673A): u = the byte NA + 4 + i; read all (with or without a screen); with a screen,
   `vtab` 6 + i; `htab` 3; the unit's name.

The list on the screen is Part 2's, with its first unit inverse; the keys move the inverse line.

## Part 11: the recall (L6769–L69A2)

1. With a screen: `home`; `call` 3528. x = 41 − 14 × side, y = 21 − side. With a screen, the map
   screen at (x, y).
2. **unit** = the byte NA + 4 + selected. choice = 0. Then step 3.

Each pass below begins, wherever it enters (step 3, 4 or 5), with u = unit and read all (the
unit's fields, as Part 12 may have left u and type otherwise); within a pass that goes from step 3
on to steps 4 and 5, the fields are not read again.

3. **The cursor** (L687E): with a screen, the prompt with the bottom line; `vtab` 21; `htab` 1; the
   unit's name. The cursor's keys (Part 6). choice = 1. Then step 4.
4. With a screen: `call` 3549. Then step 5.
5. **The menu** (L67AE): item i (0 CURSOR, 1 REMOVE, 2 EXIT) is drawn as `vtab` 22; `htab` 1, 9 or
   17 (1 + 0, 8, 16); print label 14 + i (not ended); `normal`. With a screen: the items, `inverse`
   before item choice. Then the menu's keys (sel choice, max 2, step 3), redrawing as "A menu,
   drawn then keys" says. Then by choice:
   - **CURSOR (0)**: a new pass, at step 3.
   - **EXIT (2)**: with a screen, `home`; `call` 3528. A new round (Part 2). The unit stays on
     patrol.
   - **REMOVE (1)**: step 6 (place it at the cursor).
6. **The square** (L6896), at the cursor (x, y):
   1. List (x, y). If count is not 0 and the first side is not side (an enemy square): choice = 0,
      and a new pass at step 5 (the menu drawn again, CURSOR inverse, without `call` 3549; nothing
      said).
   2. terrain = the terrain of (x, y).
   3. The square is refused if (terrain < 14 and terrain is not 9) or terrain > 18 or terrain is 17:
      so it must be a port city (9), a tower (14), a dwarven fort (15), a fortress (16) or a
      fortified city (18).
   4. If not refused: it is refused if the country of (x, y) is not nation (the unit's own nation,
      as read at the pass's start).
   5. If not refused: **the stacking count** (Part 12), with terrain; refused if it gives 1, or if
      it gives 2 and the fix `stack-limits` is on (Part 12, step 7: with the fix on, the default,
      anything but 0 is refused; with it off, a count of 2 is placed).
   6. **Refused** (L6964): with a screen, `vtab` 23; `htab` 1; `inverse`; print `CANNOT PUT UNIT IN
      SQUARE` (not ended); `delay` 1000 × (the byte UN+30); `normal`. choice = 0. A new pass at
      step 4 (`call` 3549, then the menu, CURSOR inverse).
   7. **Accepted** (L6942): the byte U2 + unit = 0 (off patrol; its OP and moved flag 0 too).
      u = unit. **The placing** (Part 13). With a screen: `home`; `call` 3528. A new round (Part 2), where
      the unit is no longer listed.

Each test is made only when the ones before it passed (step 3's terrain, then step 4's country, then
step 5's count), so the stacking count, and its stray read, run only for a square of the right
terrain and country (and `fixed` is asked only for a count of 2 there). A refusal costs nothing: the
unit stays on patrol, and the player may move the cursor and try again, or EXIT. There is no other
way back: a unit whose nation has no such square free stays on patrol.

## Part 12: the stacking count, and its stray read (L5D1D)

With count and first side from step 6.1's listing of the square, terrain from step 6.2, and the
unit:

1. u = unit; read type. **big** = 1 if type < 2 or type is 8 (infantry, cavalry, Draconians), else
   0; **fliers** = 1 if type > 2 and type < 6 (pegasi, griffons, dragons), else 0. **city** = 1 if
   terrain is 9 or 18, else 0.
2. **passes** = count if count > 0; for an empty square (count 0), 1 if `ctx.strayRead` is given,
   else 0.
3. **intended** = (1 if big > 2 + city) + (1 if fliers > 2): the result with the unit alone (always
   0).
4. For i = 0 to passes − 1:
   1. slot = the byte UN + i.
   2. a = (slot + SL + 180 × first side) taken modulo 65536.
   3. u = the byte a if a ≥ $D000 (a state block read); otherwise **the stray read**: u = the value
      `ctx.usrRead(a)` gives if `usrRead` is given, else the value `ctx.strayRead(a)` gives.
   4. Read type (of that u). big = big + (1 if type < 2 or type is 8); fliers = fliers + (1 if type
      > 2 and type < 6).
   5. u = unit; read type.
5. **result** = (1 if big > 2 + city) + (1 if fliers > 2): 0, 1 or 2.
6. If count is 0 and `ctx.strayRead` is given: if `ctx.strayImpact` is given, call it with the text
   `'K stacking'` and (result is not intended).
7. The count gives result. **The recall's verdict** (Part 11, step 6.5), as D's stop check judges
   the same count (`docs/rules/movement.md`, `stack-limits`):

   | result | `fixed(ctx, 'stack-limits')` | The recall |
   |---|---|---|
   | 0 | not asked | the square passes: the unit is placed (Part 11, step 6.7) |
   | 1 (one limit broken) | not asked | refused: CANNOT PUT UNIT IN SQUARE (Part 11, step 6.6) |
   | 2 (both limits broken at once) | asked: yes (the fix on, the default) | refused, as for 1 |
   | 2 | asked: no (the fix off, its group off, or `ctx.originalBugs`) | the square passes: the unit is placed, as the original does |

   `fixed` is asked once, at that point, only for a result of 2; for 0 and 1 it is not asked at
   all. (The original refuses only a result of 1: the bug the rules fix `stack-limits` corrects,
   in D and here.)

**With units listed** (count > 0), the square is the side's own (Part 11 refused an enemy one), so
first side is side and every a is the side's list entry SL + 180 × side + slot, in the state block:
each unit of the square counts once.

**With no units listed** (an empty square) the original's FOR loop still runs once (`reading.md`,
"FOR loops"), with the slot the byte UN + 0 as an earlier listing left it (the empty square's
listing writes nothing) and the first side 255: a = SL + slot + 45,900 − 65,536 = $8D42 + slot,
main memory the original never meant to read (`docs/stray-reads.md`, K; the fix id
`recall-phantom`, a stray read, not asked through `fixed`). So, by the readers given:

| `strayRead` | `usrRead` | What happens |
|---|---|---|
| given | absent | one pass; the phantom read with `strayRead($8D42 + slot)`; `strayImpact` called |
| given | given | one pass; the phantom read with `usrRead($8D42 + slot)` (`strayRead` not called); `strayImpact` called |
| absent | given | no pass, no read, no `strayImpact` (the intended count) |
| absent | absent | no pass, no read, no `strayImpact` (the intended count) |

Whatever byte the phantom gives (0–255) is a unit number, whose type is then read from the state
block as any other. **Its strayImpact is always false**: with the square empty, big and fliers are
each at most 1 (the unit) + 1 (the phantom) = 2, never above 2, so result is 0, as intended. The
phantom never changes the answer; only the reads (and the variables u, type and owner, restored by
step 4.5) differ. (So with an empty square `fixed` is never asked.)

Unlike most stray reads (`reading.md`, "Stray reads"), `usrRead` alone does not make the read: the
pass is made only when `strayRead` is given, and `usrRead` then replaces it as the reader (as in
J's interception). In the game, `strayRead` is given when the core fixes are off (it reads the
engine's own main memory) and absent when they are on (the default), so the phantom is read with
core fixes off and skipped with them on; `usrRead` is the emulator tests' hook, given in no game.

## Part 13: placing the unit (L5E1F)

The unit unit, at the cursor (x, y):

1. (px, py) = (x, y).
2. **A free slot**: free = 0. For s = 0 to 179 − 20 × side (159 for Whitestone): slot = s; read
   position of s; if x is 255: free = s, and stop. (Only x is tested. x, y and pos are left as the
   last slot read: the free slot's, or, with none, slot 179 − 20 × side's.) Then slot = free.
3. icon = the byte U9 + unit. The byte UD + 4 × pos + 2 = icon + 64 + 17 × side.
4. The byte U9 + unit = 63.
5. `placeUnit(side, slot, px, py)` (the state block's part, first).
6. With a screen: main memory 8 = px, 9 = py, 251 = side, 235 = slot; if px ≤ `maxX` and py ≤
   `maxY` (always, for the cursor), the map display's `changedSquare()` (no arguments). Then `call`
   3531 (the square drawn), which is made whether or not the square is on the map.
7. The byte SL + slot + 180 × side = unit. The byte U7 + unit = slot.

With no free slot (step 2 finds none) K takes slot 0: see "The limits".

## Part 14: MAP (L604C–L60DD)

1. With a screen: `home`; `call` 3528. x = 41 − 14 × side, y = **21** (both sides; ADD and REMOVE
   start at 21 − side). With a screen, the map screen at (x, y).
2. **The cursor menu** (Part 7). On exit: with a screen, `home`; `call` 3528; a new round (Part 2).
3. **Got**: with a screen, `call` 3549; then, if count > 1 (the square's list covered the map), the
   map screen at (x, y). With a screen, rows 21 to 23 blanked. The unit got (read all; with a
   screen, its name and figures). With a screen: `vtab` 23; `htab` 1; print `PRESS <SPACE> TO
   EXIT` (not ended); the bottom line.
4. `pollRnd`; yield `{ kind: 'space', screen: 'unit' }`; on space step 2 (the cursor menu, at the
   cursor as it is); on any other key, this step again (nothing drawn).

Nothing in the state block changes here but the listings' bytes (UN + i, and the byte UN) and
$FCA7 (the square's units' frame, Part 7, step 4).

## Part 15: the end (L6A23)

1. A computer side (computer true): with a screen, `delay` 3000 + 500 × (the byte UN+30), kind
   `'compiled'`. A human side (computer false) makes no pause here. (computer is Part 1's value,
   read once at K's start; the byte UN+20+side is not read again. This is the original's way
   round.)
2. With a screen: `home`; `call` 3528; main memory 9 = 5.
3. Return 5 (`Module.Diplomacy`).

## Every wait, in one table

K's waits. **None has `side`**: the side moving (the byte TU+1) answers them (`src/ui/owner.ts`: K
is one of the mover's modules). Each is preceded by one `pollRnd`, every time it is yielded (again
after an ignored key too): one draw in the classic game, none in comparison mode (`reading.md`,
"RND while waiting for a key": K's row).

| Where | The wait | Keys that act |
|---|---|---|
| the main menu (Part 5), the cursor menu (Part 7, step 2), the unit got's menu (Part 8, step 4), the recall menu (Part 11, step 5) | `{ kind: 'menu', title: 'SUBVERSION', options: [], selected: sel }` | ← J, → K (move); ↓ M, ↑ I (no move, a redraw); space (choose) |
| the map cursor (Parts 7, 11) | `{ kind: 'cursor', prompt: 'MOVE CURSOR', x: x, y: y }` | the 20 direction keys of Part 6 (a move off the map does nothing); space |
| a square's units (Part 7, step 4) | `{ kind: 'menu', title: 'UNITS IN SQUARE', options: [], selected: pick }` | ↓ M, ↑ I (wrapping, over count + 1 lines); space |
| the units on patrol (Part 10) | `{ kind: 'menu', title: 'UNITS ON SUBVERSION', options: [], selected: selected }` | ↓ M, ↑ I (wrapping, over count lines); space |
| a unit shown (MAP, Part 14) | `{ kind: 'space', screen: 'unit' }` | space |

The fields are in the order shown. Any other key yields the same wait again (a new object, the same
fields), with nothing drawn (but its `pollRnd` again). A computer side has no wait in K. Headless,
the waits are the same, in the same order, with the same fields.

## The pauses and the marks

| Pause | Where | How many |
|---|---|---|
| `delay` 3000 + 500 × UN+30 (`'compiled'`) | NO UNITS AVAILABLE!! (Part 2 step 4, either side; Part 5's REMOVE) | one each |
| `delay` 3000 + 500 × UN+30 (`'compiled'`) | MAX 10 (Part 5's ADD; Part 8's ADD) | one each |
| `delay` 3000 (`'compiled'`) | UNIT INELIGIBLE!! (Part 8) | one each |
| `delay` 1000 × UN+30 (`'compiled'`) | CANNOT PUT UNIT IN SQUARE (Part 11) | one each |
| `delay` 3000 + 500 × UN+30 (`'compiled'`) | the end, a computer side (Part 15; none for a human side) | one per K of a computer side |

UN+30 is the byte as it is at each pause (the message delay, 1–9; nothing in K writes it). Each is
made with a screen only, and is the count as written: for the original's FOR 1 TO n, n; for its
FOR 0 TO n (UNIT INELIGIBLE!! and the end), n too, one pass fewer than the original runs (Where
the remake differs from the original, 4). K makes no `mark`, no `work`, and says nothing (`say`
is never called).

## Without a screen

Headless (`ctx.screen` absent), K:

- yields the same waits, in the same order, with the same fields;
- makes the same draws (the polls and the computer's chances);
- makes every change to the state block, with the same values and in the same order: the list at
  NA + 4 on, each listing's UN bytes, the unit got's byte UN, the patrols and the placings, and
  $FCA7 by `drawBox` for each box (39 and 33 for a computer round; 39, 39 and 39 for a human round;
  39 and 39 for a square's units, Part 7);
- reads each unit it would show (read all in Parts 2, 7, 10, 11 and the unit got), and moves the
  cursor (Part 6, step 6);
- makes no screen action, no pause and no mark, and writes no main memory (not 792, 793, 8, 9 or
  the rest).

## Calls to the foundations

In order, as they come, each with `ctx.state` and `ctx.tables`:

- **`unitsInSquare(x, y)`**: each GET (Part 7, step 3) and each recall's square (Part 11, step 6.1),
  at the cursor. The module writes UN + i = each entry's slot, and keeps the count and entry 0's side
  (255 for none).
- **`removeUnit(side, slot)`**: each unit going on patrol (Part 9, step 7), after K's own writes of
  U2, the leader's byte, U9, U7 and the side list, and before the display's pokes and
  `changedSquare(x0, y0)`.
- **`placeUnit(side, slot, px, py)`**: each recall placed (Part 13, step 5), after the icon's and
  U9's writes, before the display's pokes, `changedSquare()` and `call` 3531, and before the side
  list's and U7's writes.
- **`tileCode(state, x, y)`** (`context.ts`, not a map routine): the recall's terrain (Part 11), and
  the bottom line's (K works that one out headless too; a pure read, which may be skipped there).
- The map display, as screen actions: `call` 3534 and 3492 (the map screen), `call` 3492 (each
  cursor drawn), `moveCursor()` (each cursor step), `changedSquare(x0, y0)` (each patrol),
  `changedSquare()` and `call` 3531 (each placing).

No routine's result goes into main memory, and K keeps no result pages (Where the remake differs
from the original, 1).

## The draws, in order, and comparison mode

In order, as they come:

1. A computer side (Part 3), with patrols ≤ 5 at the round's start: for each of the seven units that
   passes Part 3's step 2, on turn 22 or before, one draw (the chance), whether or not it goes.
2. A human side: one `pollRnd` before each yield of each wait (Parts 4 to 14), ignored keys
   included.

Nothing else draws. Headless the draws are the same.

**Comparison mode.** K calls no `ctx.rndKey`: every draw comes from the stream the driver made
current at K's start, `('module', 11, the byte TU, the byte TU+1)` (`reading.md`, "Comparison
mode"). The polls draw nothing in comparison mode, so there only the computer's chances draw. In
the classic game each draw is the next of the one stream. The driver's think time after each key
(220 passes a second for K) is the driver's, not K's.

## The write table

### K's variables

| Variable | Written at | Read at |
|---|---|---|
| side, turn, computer, labels | Part 1 | everywhere |
| u and the fields of read all | Parts 2, 3, 7 (line i, the unit got), 8, 9, 10 (line i), 11, 12, 14 | the names and figures; the tests of Parts 2, 3, 8, 11; Part 9 |
| slot, pos | Part 3 (U7), Part 7 (line i, the unit got), Part 8, Part 12 (each pass), Part 13 | Parts 9 and 13 |
| x, y | Parts 3 and 9 (read position), 6 (the cursor), 8, 11 and 14 (the start), 13 (the loop) | the cursor's keys, the map pieces, the listings, Part 11's tests, Part 9's pokes |
| count, first side | Part 2 (count, from 0), each listing | Part 2; Part 5 (REMOVE); Part 7; Part 10; Part 11; Part 12; Part 14 |
| patrols | Part 2; Part 9 (+1) | Part 3 (the test and the chance); Parts 5 and 8 (the 10) |
| choice, option, pick, selected, row | their Parts (Part 2 sets choice and selected to 0, row to 6) | their Parts |

Each round (Part 2) starts afresh with count, patrols, choice, selected and row; everything else
carries on as last set, and no Part reads a value it has not set in its own run but those named.

### The state bytes K writes

| Byte | Written | Value |
|---|---|---|
| NA + 4 + i, i from 0 to 9 | Part 2, step 2.4, each round | the i-th unit listed on patrol |
| UN + i, i from 0 | each listing (Parts 7 and 11) | the slot of the i-th unit of the square (up to the square's count) |
| UN | the unit got (Part 7, step 5) | the chosen unit's slot (the byte UN + pick) |
| U2 + u | going on patrol (Part 9, step 2); a recall placed (Part 11, step 6.7) | 128 + op; 0 |
| TU + 508 + (u − 219) | a leader going on patrol (Part 9, step 3) | its units digit + 10 × (7 or 8) |
| U9 + u | going on patrol (Part 9, step 4); placing (Part 13, step 4) | the icon less 64 + 17 × side; 63 |
| U7 + u | going on patrol (step 5); placing (Part 13, step 7) | 255; the slot |
| SL + slot + 180 × side | going on patrol (step 5); placing (step 7) | 255; the unit |
| UD + 4 × pos, +0 and +1; the map byte's bit 7 | `removeUnit` (Part 9); `placeUnit` (Part 13) | (255, 255), the flag cleared if the square empties; the square, the flag set |
| UD + 4 × pos + 2 | placing (Part 13, step 3) | the icon + 64 + 17 × side |
| $FCA7 | each box (`boxAt` with a screen; `drawBox` headless) | the box's right column (39 or 33) |

Nothing else. K reads, besides: TU, TU+1, UN+20+side (Part 1), UN+30 (each pause), TU+332+side
(Part 2), TU+607 on (read status), TU+688 to TU+703 (the cursor's directions), TU+94 on (the
terrain), TU+384 on (a leader's name), $E23B on and $E42F on (the country), the units' fields, SL,
UD, the map, NA + 4 on (Parts 10 and 11), and UN + i (the listings read back).

### Main memory K writes (with a screen)

Beside what the screen's calls and the map display write (`docs/rules/screen.md`,
`docs/rules/map-display.md`): 792 and 793 (Part 1; 200 and 200 before each computer patrol); 3225,
801, 798, 837, 843 (each map screen); 8 and 9 (each map screen, each cursor drawn, each cursor step,
each patrol, each placing; 9 = 5 at the end); 235 (each cursor step: 255; each patrol and placing:
the slot); 804 and 799 (each cursor step); 251 (each patrol and placing); 0, 44, 45 (each word and
name). Nothing else: none of K's variables, and none of the original's pokes before its listings
and terrains (Where the remake differs from the original, 1).

## Comparisons and the FAC

One formula has RND in it, the computer's chance (Part 3, L601B):

| Formula | How it is worked out (with `fac`) |
|---|---|
| r = RND × (turn × 10 + patrols × 25), compared r > 20 | RND drawn and stored (a complex left operand); turn × 10 + patrols × 25 in the FAC (whole); RND times the FAC; stored: `fac(turn × 10 + patrols × 25).mul(RND).st()`. The stored r is compared with 20. |

Every other value is a whole number: the fields' INT of a byte over 128, 64, 32, 15, 10 or 3, the
country's INT(b ÷ 32), the counts. Every other comparison is of whole numbers. No comparison in K
has a FAC with a rounding byte on its right, so FCOMP's carry case cannot arise.

## Playing on past turn 30

K reads the turn once, for the computer's chances (Part 3): past turn 22 the computer sends no unit
and draws nothing, so past turn 30 (up to turn 200, `GameOptions.playOnOffered`) a computer side's
K draws nothing at all and sends no unit; a unit already on patrol stays there (the computer never
recalls). A human side's K is the same on any turn: nothing else reads the turn, and K has no table
by the turn, the year or the season (its season texts, DATA items 0–4, are never printed). K names
no keyed stream, so no key carries the turn.

## The limits

- **"MAX 10 UNITS ON SUBVERSION!!"**: patrols counts the units listed at the round's start (at most
  10) plus those sent in this round. With 10 or more, ADD at the main menu says MAX 10 and leaves
  REMOVE chosen (Part 5); after GET, ADD on a unit got says MAX 10 when patrols is above 9 and goes
  back to the cursor (Part 8). The list stops at 10 units: an 11th unit on patrol is not listed, so
  it cannot be recalled while 10 others are listed before it. Units on patrol whose nation the list
  skips (neutral, allied to the enemy, or conquered by the side itself: Part 2) are not counted
  either, so the side can then have more than 10 out. The computer Highlord tests only "more than 5
  listed" at the round's start, and may then send up to all seven of its units in one round.
- **Nothing to list** (Part 2, step 4): no unit listed and the side's last used slot 0: NO UNITS
  AVAILABLE!! at row 8, column 10, and the end, for either kind of side; a computer side then makes
  no choices. With some unit on the map and none listed, a human gets the menu, and REMOVE says NO
  UNITS AVAILABLE!! (Part 5).
- **None to recall**: REMOVE with count 0 (Part 5) says NO UNITS AVAILABLE!! at row 23, column 3,
  blanks row 23, and goes back to the menu's keys with REMOVE still chosen; the items are not drawn
  again.
- **A recall with nowhere to go**: every square refused (an enemy square silently; a square of the
  wrong terrain or country, or overstacked, with CANNOT PUT UNIT IN SQUARE). The unit stays on
  patrol, and EXIT (the recall menu's third item) ends the recall with a new round. Nothing forces a
  unit back.
- **No free slot when placing** (Part 13): every slot of the side has x not 255. K takes slot 0
  (free starts at 0): the icon goes into the last slot's entry (179 or 159, the loop's
  last pos); `placeUnit(side, 0, px, py)` finds slot 0 on the map already and does nothing; with a
  screen, (8, 9) are poked and the square drawn all the same; the side list's slot 0 = unit (its own
  unit dropped from the list) and U7 + unit = 0. The original takes another slot (Where the
  remake differs from the original, 2). No game comes near a full side (at most 84 of the
  Highlord's 180 slots and 112 of Whitestone's 160 in use).
- **A crowded square**: each listing writes one byte per unit from UN on (up to 128). A square of 11
  or more units reaches UN+10 and UN+11, 21 or more UN+20 and UN+21 (the computer flags: K read its
  own at the start and does not read it again), and 34 or more TU itself. K writes them all, as
  the original does. No game stacks so many.
- **The computer's candidate off the map**: a unit of Part 3's seven with U7 = 255 but owner 0,
  troops above 0, not on patrol and not carrying reads its position from entry 255 (Whitestone's
  slot 75's); if that x is not 255, it may go on patrol from that slot (writing SL + 255, which is
  Whitestone's slot 75's list entry, and removing that slot's unit from the map). K does as the
  original does; no game makes such a unit (an unarrived one has owner 2, a destroyed one troops
  0).
- **The icon**: Part 9's icon is the map byte less 64 + 17 × side; a byte below that would make a
  negative value, which the remake's state block refuses. Every unit placed on the map has its
  icon written as icon + 64 + 17 × side (A's arrivals, Part 13), so it never happens.

## Lines never reached

L4E77 and L4EB3 (PRESS <SPACE> TO CONTINUE prompts), L4F8D (a zone of control), L51B6 (a slot's
unit), L573D (a distance), L581E (a search of TU+420's list), L6655 (the unit got's menu again
without its display) and L6A39 (the program's end). The 86 × (type = 11) term of the leader's byte
(L523D: no type 11 exists). DATA items 0–4 and 17, and the byte TU+298 read at the start, are never
used.

## Where the remake differs from the original

This doc gives the remake's behaviour in each:

1. **The pokes around the map routines.** Before each listing (L4EE8) the original POKEs $08 and
   $09 with the square, calls 3477, and reads the slots from $0880 on and the side from $0800;
   before each terrain (L4F53, the recall's and the bottom line's) it POKEs $08 and $09, calls 3483
   and reads the tile code at 841. After each cursor step (CALL 3498) it reads the cursor back from
   $08 and $09. The remake makes none of those pokes and writes none of the results into main
   memory: it uses `unitsInSquare`'s list and `tileCode`, and steps the cursor itself (Part 6, step
   6: the same square). So main memory 841 and the result pages can differ from the original's.
2. **The slot with no free slot** (L5E1F). The original's slot is then its V943B as last set: by
   read patrol at L6942, just before (the unit's U2 less bit 7: its OP and moved flag, 0–127). The
   remake's is 0. No game comes near a full side.
3. **The computer flag, read once.** The original reads the byte UN+20+side at each use (each name,
   L587A; the round's frame, L6115; the choice, L6259; after each patrol, L664C; the end's pause,
   L4BC8, which returns at once when the byte is 0 and pauses otherwise). The remake reads it
   once, at K's start (Part 1), and pauses at the end for a computer side and not for a human one
   (Part 15), as the original does. The two differ only for a flag other than 0 or 1, or when a
   listing of 21 units or more overwrites UN+20 or UN+21 during K: neither happens. The computer
   Whitestone keeps UN+21 = 0, so its K is a human side's: no end pause from K.
4. **Pauses from 0.** The end's pause (L4BDF) and UNIT INELIGIBLE!!'s (L4C01) are FOR 0 TO n loops:
   the original runs n + 1 passes; the remake passes n, a limit as written.

None of these changes the state block in play: (1) is in memory nothing reads after K's own pokes;
(2) and the flag's other uses in (3) are reached by no game; (4) is a pause's length.

## A computer side, and the computer Whitestone

- **The computer branch** is computer true (the byte UN+20+side is 1 at K's start): in play, the
  computer Highlord. It changes: the round's frame (the box in the middle, Part 2); the list, whose
  names are not printed (its `vtab`, `htab`, `inverse` and `normal` are still made); Part 3 in place
  of the menus, with no wait at all; and the pause at the end (Part 15), which a human side does not
  make (as the original). NO UNITS AVAILABLE!! at the start is shown to both kinds of side.
- **The human Highlord** (UN+20 = 0) plays K exactly as a human Whitestone does, with side 0 in
  every formula: ADD and REMOVE start at (41, 21) in place of (27, 20), MAP at (41, 21) in place of
  (27, 21), and the list keeps statuses 0 and 3 in place of 1 and 4 (Part 2); the computer's choices
  are not made, every wait is made, and the end makes no pause (Part 15).
- **The computer Whitestone** (the remake's) keeps UN+21 at 0: K runs its human branch, with every
  wait, and the computer Whitestone answers with keys (its player sends and recalls through the
  same menus), and no pause at the end (Part 15: a human side's K). What the Play page shows in
  their place (the original's computer-side frame) is drawn by `src/rules/computer/presenter.ts`
  from K's screen, outside K (`docs/rules/computer-whitestone.md`). K does nothing for it.
