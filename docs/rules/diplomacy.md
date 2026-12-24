# Diplomacy (module E)

This is module E, the diplomacy phase (module 5): for the side whose turn it is, its diplomats
at work (each one on a mission to a neutral nation moves that nation's allegiance); the
alliance chance of every neutral nation; one attempt at an alliance (a human chooses it through
menus, the computer Highlord by its strategy list); then the diplomats' missions (a human moves
them about through menus, and the Highlord may declare war on a neutral nation once; the
computer Highlord may declare war and sends its diplomats by its lists). A nation that joins a
side places its units near its capital, and a human side may then move them about within its
country. Then module W (after the Highlord's phase) or module S (after Whitestone's). It is
written for a reader who has never seen the original, and gives what E does after every key: the
state block, the screen, all of main memory, RND and its count, with a screen and without one.

Conventions are `docs/rules/reading.md`'s, and this doc relies on it throughout (the waits, the
screen actions, the pauses, the draws, the variables that carry over, the FAC, the keyed dice).
E is a compiled module: its arithmetic follows "The compiled modules: how their code evaluates".
The screen's calls are `docs/rules/screen.md`'s, the map display's `docs/rules/map-display.md`'s,
and the map routines' `docs/rules/map-routines.md`'s.

This doc gives the remake's behaviour, which follows the original (E's compiled code) except
where "Where the remake differs from the original", near the end, lists a difference. Citations
are E's labels (L7830 and the like) and its variables' addresses (V9382); they are citations
only, and nothing here needs them.

## Contents

- Terms and names
- What E uses of its context
- E's start, its exit, and what it leaves
- The screen's pieces
- Part 1: the start (L4F40, L86BD, L6EEB)
- Part 2: the key reader, the menus and the cursor (L53C5, L5952, L5D36)
- Part 3: the diplomats at work (L6F6A–L7202)
- Part 4: the massed Highlord units, and the count of allies (L7208–L724F, L601F)
- Part 5: the neutral nations and their chances (L7261–L7421)
- Part 6: the status screen (L6535, L5ECA): the 1–9 display, AL and DR
- Part 7: the alliance menus (L7431–L7804)
- Part 8: the alliance roll (L7830–L794B)
- Part 9: the computer's choice of an alliance (L8213, L8462)
- Part 10: the diplomat menus (L7978–L7EE7)
- Part 11: sending a diplomat (L7C53)
- Part 12: declaring war (L7DB4–L7FF8)
- Part 13: the computer's war (L8507–L86BA)
- Part 14: the computer's diplomats (L8011–L81A8)
- Part 15: a nation joins: the lists (L67C7–L68A6, L6425, L6727)
- Part 16: the Maelstrom's square (L6651)
- Part 17: placing the nation's units (L68AC–L6D05, L50B7, L618E, L605C)
- Part 18: DEPLOY: moving the new units (L6D08–L6EE8, L5C68)
- Part 19: the end (L81AF, L875B)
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
- A computer side, the human Highlord, and the computer Whitestone

## Terms and names

- **Side 0** is the Highlord, **side 1** Whitestone. **The mover** is the byte TU+1 as E starts
  (the side whose phase this is). **side** is a variable (below): the mover, except during the
  deployment of a nation the Highlord has declared war on, when it is the side that nation joined
  (Part 12). **The turn** is the byte TU, read once at E's start.
- **The byte X** means the state block's byte at the address X, read with `ctx.state`'s `peek` and
  written with its `poke`. Every address E reads or writes in the state block lies in $D000–$FFFF
  (but for the map routines' and `tileCode`'s own reads, "Calls to the foundations").
- **A computer side**: the byte UN+20+side is 1 (UN+20 the Highlord's flag, UN+21 Whitestone's).
  E reads the mover's flag **once**, at E's start, into **computer** (true or false), and uses it
  everywhere but in the deployment, which reads the byte UN+20+side afresh, with side
  then the side the nation joined (Part 18). In play the computer side is the Highlord (UN+20 = 1);
  a human Highlord has UN+20 = 0. In the remake UN+21 stays 0 even when the computer Whitestone
  plays ("A computer side, the human Highlord, and the computer Whitestone").
- **The unit arrays**: Uk = $D000 + 255 × k for k = 0 to 9 (U0 = $D000, U1 = $D0FF, U2 = $D1FE, U3
  = $D2FD, U4 = $D3FC, U5 = $D4FB, U6 = $D5FA, U7 = $D6F9, U8 = $D7F8, U9 = $D8F7); "the byte Uk +
  u" is unit u's field k. **SL** = $D9F6, the side lists: the byte SL + 180 × side + slot is the
  unit in that slot. **UD** = $E7B8, the slots' positions: a slot's entry is at UD + 4 × pos, with
  pos = slot + 180 × side, and holds x (+0), y (+1) and the map icon (+2). **NA** = $E485, **RX**
  = $FB18 (64280).
- **A nation's status** (read status of n, L576F): b = the byte TU + 607 + n; **status** = INT(b
  ÷ 50); **low** = b − 50 × status, the status byte's low part (0–49). Statuses: 0 allied to the
  Highlord, 1 allied to Whitestone, 2 neutral, 3 conquered by Whitestone, 4 conquered by the
  Highlord. A nation joining a side keeps its low part: its byte becomes low + 50 × that side.
- **A nation's allegiance** is the byte TU + 582 + n, 0 to 200: 0 leans fully to Whitestone, 200
  fully to the Highlord.
- **The diplomats**: 50 of them, numbered i = 0 to 49; diplomat i belongs to nation INT(i ÷ 2).
  **Read rating** of i (L579B, always with E's type 10): b = the byte TU + 458 + i; **tens** =
  INT(b ÷ 10), **rating** = b − 10 × tens. A diplomat is **active** when tens is 2 or 3. Its
  **mission** is the nation in the byte TU + 334 + i.
- **E's lists in the state block** (all written and read as state block bytes, at the moment of
  each read; they overlap one another in places, "The limits"):

  | List | Where | What |
  |---|---|---|
  | DIPLOMATS | NA + 0 + j | the j-th active diplomat of the side (a diplomat's number i) |
  | NEUTRALS | NA + 36 + j | the j-th neutral nation |
  | CHANCES | NA + 60 + j | the j-th neutral nation's alliance chance |
  | CAPITALS | NA + 84 + 2n, NA + 85 + 2n | nation n's square (x, y), from E's DATA |
  | POINTS | NA + 134 + n | the rating points of the side's diplomats on missions to nation n (the DR column) |
  | candidates | TU + 222 + j, j = 0 to 19 | the computer's alliance candidates (Part 9) |

- **The country of (x, y)** (L62CB), a nation number (27: none), from the country map, which is
  run-length coded by column:
  1. p = $E23B + (the byte $E42F + x) + 255 × (1 if x > 39, else 0); covered = 0.
  2. b = the byte p; p = p + 1; run = INT(b ÷ 32); code = b − 32 × run.
  3. covered = 1 + (covered + run) + 15 × (1 if code is 30, else 0).
  4. If code is 31: the country is 27; done.
  5. If y ≥ covered: back to step 2.
  6. The country is code, or 27 if code is 30.

  The rule is used for any x and y, on the map or not (the deployment's squares are not checked
  against the map's edges: "The limits").
- **The terrain of (x, y)** is the byte TU + 94 + c, with c = `tileCode` (`src/engine/rules/context.ts`)
  of (x, y). Terrain types (`docs/state-layout.md`): 3 mountain, 7 river, 9 port city, 10 coast,
  11 sea, 12 Maelstrom, 18 fortified city, 19 marsh, 20 desert, and the rest. The word printed for
  terrain t is WL2's word t + 53.
- **Listing a square** (tx, ty) (L5475): the list is `unitsInSquare(tx, ty)`; for e = 0 to the
  list's length − 1, in order, the byte UN + e = entry e's slot (nothing is written for an empty
  list, and the bytes past the list keep what they held); **count** = the list's length; **first
  side** = entry 0's side, or 255 for an empty list.
- **The direction table**: for a direction d from 1 to 8 (N, NE, E, SE, S, SW, W, NW), its x step is
  (the byte TU + 687 + d) − 1 and its y step (the byte TU + 695 + d) − 1. The deployment's ring
  (Part 17) reads these addresses with d beyond 8 too, whatever the bytes hold.
- **Nations** (`docs/highlord-strategy.md`): 0 Blode, 1 Caergoth, 2 Goodlund, 3 Gunthar, 4 Hylo,
  5 Kaolyn, 6 Kern, 7 Khur, 8 Kothas, 9 Lemish, 10 the Maelstrom, 11 Mithas, 12 Neraka, 13
  Nordmaar, 14 Northern Ergoth, 15 Palanthus, 16 Qualinesti, 17 Sanction, 18 Silvanesti, 19
  Solanthus, 20 Tarsis, 21 Thorbardin, 22 Throtyl, 23 Vingaard, 24 Zhakar; 25 the Clerist Tower,
  26 Soth, 27 none. **The knight nations** are 1, 3, 14 and 19 (L51DD); **the mountain nations**
  0, 5, 6, 21 and 24 (L605C).
- **WL2's words** (`docs/rules/screen.md`, "DRAW.F's strings"): word 0 HIGHLORD, 1 WHITESTONE, 6
  NO, 7 YES; 8 + type the type's (INF, CAV, FLEET, PEGASUS, GRIFFON, DRAGON, CITADEL, LEADER,
  DRACONIAN, WIZARD); 20 + ordinal; 30 + race; 53 + terrain; 77 + k a leader's name. **Nation
  names** are the list at $E52F; name 27 is whatever that list holds there. E never reads the
  words itself: the screen prints them.
- **Types**: 0 infantry, 1 cavalry, 2 fleet, 3 pegasus, 4 griffon, 5 dragon, 6 citadel, 7 leader,
  8 Draconian, 9 wizard. A unit's **type** is INT((the byte U6 + u) ÷ 3), its **owner** the rest
  (0, 1, or 2 for a unit no side has).
- **The keys** (`reading.md`, "Waits"): space 32; the arrows ← 8, → 21, ↓ 10, ↑ 11; the capital
  letters as their codes (I 73, J 74, K 75, M 77 and the rest). Small letters are other keys.

### E's variables

E's values are numbers, all 0 when E starts, but for labels (a list of texts, set in Part 1) and
message (a text, empty at the start), and global to the module (`reading.md`, "Variables"). The
names here are this doc's; code may name them as it likes, and may keep a value local where
nothing later reads it.

| Name | What it holds | Original |
|---|---|---|
| side | the mover, but during a war's deployment the side the nation joined (Part 12) | V939D |
| turn | the byte TU, from Part 1 | V8F44 |
| computer | the byte UN+20+mover is 1, from Part 1 | (read at each use) |
| labels | E's DATA texts, items 50–63, from Part 1 | A8F49$ |
| diplomats, noMission | the number of active diplomats listed; of those, the ones whose mission is not a neutral nation | V91C5, V91B6 |
| neutrals | the number of neutral nations listed | V91CA |
| selected | the neutral nation chosen (its place j in NEUTRALS) | V91BB |
| diplomat | the diplomat shown (its place j in DIPLOMATS) | V8F33 |
| choice | the item of the menu shown | V918C |
| massed | 20 or 0 (Part 4) | V8F24 |
| allies | Part 4's count | V91F4 |
| warDeclared | 1 once a war has been declared in this E | V9401 |
| nation | the nation worked on | V9382 |
| status, low | read status | V92E3, V92DE |
| tens, rating | read rating | V92D9, V92D4 |
| cx, cy | the cursor's square | V9362, V935D |
| listSide | the side whose diplomats the deployment lists again (Part 15) | V91C0 |
| joined | the nation deploying | V929B |
| placed | the units placed so far in this deployment | V91B1 |
| ring, bx, by, tx, ty, dir | the deployment's search (Part 17) | V91CF, V91AC, V91A7, V9353, V934E, V9358 |
| k | the unit DEPLOY moves next (its place in TU + 6 on) | V9191 |
| message | the text of Part 10's message | V8EEA$ |

### E's DATA

E reads its DATA at its start (L86BD): 67 items, 0 to 66. It reads them from E's image on the
disks (`compiledData` on the file `ctx.files('E')`, a list of texts). With the game's disks they
are:

| Items | Meaning | Values |
|---|---|---|
| 0–49 | the capitals: item 2n is nation n's x, item 2n + 1 its y, each a number | 39, 30; 21, 27; 56, 26; 3, 24; 18, 17; 26, 23; 47, 18; 44, 26; 65, 15; 30, 24; 58, 17; 66, 10; 41, 21; 46, 6; 13, 19; 25, 12; 23, 34; 39, 24; 48, 38; 27, 20; 25, 43; 24, 38; 34, 17; 28, 16; 41, 27 |
| 50–53 (labels 0–3) | the PLAYER menu (Part 7) | COUNTRY, ALLY, MAP, EXIT |
| 54–59 (labels 4–9) | the DIPLOMATS menu (Part 10) | COUNTRY, DIPLOMAT, TRANSFER, MAP, EXIT, WAR |
| 60–61 (labels 10–11) | a menu never reached ("Lines never reached") | CURSOR, EXIT |
| 62–63 (labels 12–13) | the DEPLOY menu (Part 18) | MOVE UNIT, EXIT |
| 64–66 | the AL column (Part 6) | L, M, H |

The DATA ends with an empty item (67), never read. **label i** below is item 50 + i. E writes the
texts of items 64–66 into its code (`L`, `M`, `H`) rather than reading them, the texts being the
same. The original also sets a text of 37 spaces (V93A7$) at the start; this doc writes it out
where it is printed.

## What E uses of its context

- `ctx.state`, `ctx.tables` (for the map routines, and `maxX`, `maxY` in Parts 2 and 17),
  `ctx.rnd`, and `ctx.screen` (absent headless).
- `ctx.files`, with or without a screen: the file `E`, for its DATA (Part 1). E assumes it is
  given.
- `ctx.rndKey`, when given: before each kind of draw ("The draws, in order, and comparison mode").
- The fix `dragons-border`, asked with `fixed(ctx, 'dragons-border')` (`src/engine/fixes.ts`) once
  in each dragon count whose search finds a unit (Part 9). `fixed` answers no when `ctx.originalBugs`
  is set. E asks no other fix.
- `pollRnd` (`src/engine/rules/context.ts`) at every wait, with the context (`reading.md`, "RND
  while waiting for a key": E's row).
- `fac` (`src/engine/applesoft/fac.ts`) ("Comparisons and the FAC"); `tileCode`, `drawBox` (the
  same file as `pollRnd`).
- The map routines `searchUnits`, `unitsInSquare`, `placeUnit` and `moveOneSquare` (`mapRoutines`
  in `src/rules/map/routines.ts`), with `ctx.state` and `ctx.tables` ("Calls to the
  foundations"). E makes no result pages object: it reads its routines' results from their return
  values.
- Nothing else: not `ctx.strayRead`, `ctx.usrRead` or `ctx.strayImpact` (E's empty-square
  stacking count makes no pass: Part 17, and "Where the remake differs from the original", 3),
  `say`,
  `saveDisk`, `playOn` or the rest. E ignores `entry`.

## E's start, its exit, and what it leaves

- **The start.** E is module 5 (`Module.Diplomacy`), after K. It does nothing until its first
  resumption (`reading.md`, "The module's entry"); then it runs Part 1, Parts 3 to 5, and then, if
  neutrals is not 0, the alliance (Part 7 for a human side, Parts 9 and 8 for a computer side)
  and the diplomats (Part 10, or Parts 13 and 14), yielding at each wait; then the end (Part 19).
- **The exit** (Part 19). With the mover the Highlord (side 0 at the end): the byte TU+1 = 1, and
  E returns **23** (`Module.Quests`, module W, Whitestone's quest phase). With the mover
  Whitestone: the byte TU+1 = the byte UN+23 (the side with the initiative), and E returns **19**
  (`Module.Status`, module S). E never writes its next module's number into main memory $09 (the
  original POKEs 9 with it: "Where the remake differs from the original", 2); $09 is written
  only as the map display's square (main memory 8 and 9, with a screen, in the steps that say
  so), and its last value is whatever the last of those left.
- **What E leaves in the state block**: the allegiances and statuses changed; the lists at NA + 0
  on, NA + 36 on, NA + 60 on, NA + 84 to NA + 133 (the capitals) and NA + 134 to NA + 158 (the
  points); the candidates TU + 222 to TU + 241 (a computer side); the missions TU + 334 on; a new
  ally's diplomats (TU + 458 on), its units (troops, owner, slot, position, icon), the troop
  totals TU + 46 on, the count TU + 87 + 2 × side, the last used slot TU + 332 + side and the list
  TU + 6 on; UN + 0 on (the last squares listed); $FCA7 (the boxes); TU+1. "The write table" lists
  every byte.
- **What the loaders read**: E writes the bytes UN on, UN and UN+1 among them (in its listings,
  in deployments only), but the loaders read UN only before P and UN+1 only before I, and neither
  follows E. E never writes main memory 880.

## The screen's pieces

Each is a sequence of screen actions (`reading.md`, "Screens"), skipped headless unless it says
otherwise.

- **A word w** (L5238): main memory 0 = w, 44 = 83, 45 = 222 (each a `poke` on the screen), then
  `call` 3537.
- **A nation's name n** (L5264): main memory 0 = n, 44 = 47, 45 = 229, then `call` 3537.
- **Rows r1 to r2 blanked from column c** (L5088): for r = r1 to r2: `vtab` r; `htab` c; print 37
  spaces (not ended). Always r1 ≤ r2. c is 2 everywhere but where a step says column 1.
- **The inner window** (L52C7): main memory 32 = 1, 33 = 39, 34 = 1, 35 = 23.
- **The whole window, cleared** (L5290): main memory 32 = 0, 33 = 40, 34 = 0, 35 = 24; `home`;
  `call` 3528.
- **The map's settings** (L518E): `home`; `call` 3528; main memory 3225 = 0, 801 = 0, 798 = 0, 837
  = 255, 843 = 255.
- **The window centred** (L534D): main memory 8 = cx, 9 = cy; `call` 3534.
- **The cursor drawn** (L5369): main memory 8 = cx, 9 = cy; `call` 3492.
- **The bottom line** (L57F3), at (cx, cy): `vtab` 24; `htab` 1; print 37 spaces; `vtab` 24; `htab`
  1; the word (the terrain of (cx, cy)) + 53; nation = the country of (cx, cy); print ` (`; the
  nation's name nation; print `)`. (None of it ended.) E works out the terrain and the country
  headless too, and sets nation; they only read the state block, and nothing reads that nation
  before setting it again, so they may be skipped there.
- **The prompt for a list** at row r (L590C with V92CA = 0): rows 21 to 23 blanked from column 2;
  `inverse`; `vtab` r; `htab` 2; print `MOVE CURSOR OR PRESS <SPACE> TO EXIT` (not ended);
  `normal`. r is 20 (Part 7) or 22 (Part 10).
- **The prompt for the cursor** (L590C with V92CA = 1): rows 21 to 23 blanked from column 1;
  `inverse`; `vtab` 22; `htab` 1; print `MOVE CURSOR OR PRESS <SPACE> TO EXIT` (not ended);
  `normal`.
- **The map** (L764C, L7C1A), for MAP in either menu: cx = 41 − 17 × side, cy = 21 − side ((41,
  21) for the Highlord, (24, 20) for Whitestone; with or without a screen). Then, with a screen:
  the whole window, cleared; the map's settings; the window centred; the cursor drawn.
- **The pause** (L520E): `delay` 5000 + 2000 × (the byte UN+30) (kind `'compiled'`).
- **The status screen**, **a neutral's line** and **a diplomat's line**: Part 6. **A unit's
  name**: Part 18.

## Part 1: the start (L4F40, L86BD, L6EEB)

1. **E's DATA** (L86BD): for i = 0 to 49, the byte NA + 84 + i = item i (as a number: the
   capitals into CAPITALS, written with or without a screen); labels = items 50 to 63.
2. **PLEASE WAIT.** With a screen: `home`; `call` 3528; `boxAt` 0, 0, 39, 23; `boxAt` 7, 9, 30, 13;
   `vtab` 12; `htab` 10; print `PLEASE WAIT A MOMENT` and end the line; the inner window; main
   memory 792 = 16, 793 = 15 (the map window's corner). Headless: `drawBox` with 39, then with 30
   (the state block's $FCA7 = 30).
3. turn = the byte TU; side = the byte TU+1 (the mover); computer = (the byte UN+20+side is 1).
   cx = 35, cy = 24.

The other variables start at 0. (The original also reads the byte RX+50, the strategy's number,
and never uses it; and sets the diplomat shown to 255, which Part 10 sets to 0 before any use.)
Then Part 3.

## Part 2: the key reader, the menus and the cursor (L53C5, L5952, L5D36)

Every wait of E is one of these. Each yield is preceded by one `pollRnd`, every time (again after
a key that does nothing).

### A menu's keys (L5952 with V92CA = 0)

Given a title, the item **sel**, the last item **max**, and the step **step** (for up and down):

1. `pollRnd`; yield `{ kind: 'menu', title: title, options: [], selected: sel }` (sel as it is at
   that moment), and for DEPLOY's menu `{ kind: 'menu', title: 'DEPLOY', options: [], selected:
   sel, side: side }` (Part 18; the only menu with `side`). key = the key given.
2. Space (32): done, with sel; the menu's item is chosen.
3. a = 1 for ← (8) or J (74), 2 for → (21) or K (75), 3 for ↓ (10) or M (77), 4 for ↑ (11) or I
   (73), 0 for any other key. If a is 0: back to step 1 (nothing drawn).
4. new = sel − (1 if a is 1) + (1 if a is 2) + (step if a is 3) − (step if a is 4). If new < 0 or
   new > max: new = sel. Done, with sel = new and key not space: the caller redraws.

**A menu, drawn then keys** (the common pattern; each Part gives the items, their drawing, the
title, max and step, and the variable that holds the item): with a screen, each item i from 0 to
the last, in order: `inverse` if i is the item chosen, then the item drawn (each item's drawing
ends with `normal`). Then the menu's keys; after each arrow, either **the two items** redrawn (the
old item drawn again, then `inverse`, then the new item drawn, which may be the same item) or
**all the items** drawn again as at first (each Part says which); then the menu's keys again. On
space the item is chosen.

In the PLAYER, DIPLOMATS, ALLY, DECLARE WAR and DEPLOY menus the step takes up and down past the
ends (step is larger than max), so only ← and → move the item; up and down still end the key with
the item unchanged, and the caller redraws as after any arrow. In the country list the step is 2,
so ↓ and ↑ move a row in its two columns.

### The country keys (L75B1, L7B7B)

The menu's keys with title `'COUNTRY'`, sel = selected, max = neutrals − 1, step 2. After each
arrow: selected = the new item; with a screen, the neutral's line of the old item (Part 6, no
`inverse` before it), `inverse`, the neutral's line of selected, `normal`. Then the keys again. On
space: selected = the item, and done.

### The cursor's keys (L5952 with V92CA = 1 or 2)

Used by MAP (V92CA = 1, no unit) and by DEPLOY (V92CA = 2, the unit in slot **slot** of side
moves with the cursor). For DEPLOY the wait carries `side` (below): the variable side, which is
then the side the nation joined (Part 12), not always the mover.

1. `pollRnd`; yield `{ kind: 'cursor', prompt: 'MOVE CURSOR', x: cx, y: cy }`, and for DEPLOY
   `{ kind: 'cursor', prompt: 'MOVE CURSOR', x: cx, y: cy, side: side }` (cx and cy as they are at
   each yield: the wait follows the cursor).
2. Space (32): done.
3. **The direction** d: 1 (N) for I (73), ↑ (11) or 8 (56); 2 (NE) for O (79) or 9 (57); 3 (E) for K
   (75), → (21) or 6 (54); 4 (SE) for , (44) or 3 (51); 5 (S) for M (77), ↓ (10) or 2 (50); 6 (SW)
   for N (78) or 1 (49); 7 (W) for J (74), ← (8) or 4 (52); 8 (NW) for U (85) or 7 (55); 0 for any
   other key. If d is 0: back to step 1.
4. **Off the map?** nx = cx + (the byte TU + 687 + d) − 1; ny = cy + (the byte TU + 695 + d) − 1.
   If nx < 0, nx > `ctx.tables.maxX`, ny < 0 or ny > `ctx.tables.maxY`: back to step 1 (nothing
   drawn).
5. With a screen: main memory 8 = cx, 9 = cy, 235 = 255 without a unit or slot with one, 804 = 1;
   with a unit, 800 = side; then 799 = d − 1.
6. **The step**, with or without a screen:
   - **Without a unit**: cx and cy move one square in direction d, made as these parts in this
     order: cx + 1 (for NE, E, SE), cy + 1 (for SE, S, SW), cx − 1 (for SW, W, NW), cy − 1 (for N,
     NE, NW). Before each part, if cx is `maxX` or more (for cx + 1), cy `maxY` or more (for cy +
     1), cx is 0 (for cx − 1) or cy is 0 (for cy − 1), the step stops there, the parts made kept.
     (Step 4 has already refused such a move, so with the game's data the step always completes.)
     Then, with a screen, the map display's `moveCursor()`.
   - **With a unit**: (ux, uy) = the bytes UD + 4 × (slot + 180 × side) and the next (the unit's
     square before); r = `moveOneSquare(side, slot, d − 1)` (the state block's part); if r is
     given, (cx, cy) = r; then, with a screen, the map display's `movedUnit(ux, uy)`.
7. The bottom line (at the new (cx, cy)).
8. Back to step 1.

## Part 3: the diplomats at work (L6F6A–L7202)

1. For n = 0 to 24: the byte NA + 134 + n = 0 (the points cleared).
2. **bonus** = 2 if the byte UN+28 is 1 + side (the turn's modifier favours the mover), else 0.
3. For i = 0 to 49, in order:
   1. Read rating of i. If tens < 2 or tens > 3: the next i (not active).
   2. Read status of INT(i ÷ 2) (the diplomat's own nation). If status is 2, or 1 − side, or 4 −
      side: the next i. (So the Highlord lists the diplomats of nations of statuses 0 and 3,
      Whitestone those of statuses 1 and 4.)
   3. The byte NA + diplomats = i; diplomats = diplomats + 1.
   4. mission = the byte TU + 334 + i; read status of mission.
   5. The byte NA + 134 + mission = rating + (that byte).
   6. If status is not 2 (the mission is not a neutral nation): noMission = noMission + 1; the next
      i.
   7. **The roll.** a = the allegiance of mission (the byte TU + 582 + mission); **effect** = a, or
      200 − a if a > 99 (the distance from the nearer end: largest for a nation near the middle).
      With `ctx.rndKey` given: `ctx.rndKey('diplomacy', turn, side, 'mission', i, mission)`. Then
      two draws:
      - p = side × 100 + (effect × (bonus + rating)) × RND, stored;
      - roll = p + 250 × RND, stored;
      - **shift** = INT(roll ÷ 250), stored
      ("Comparisons and the FAC" gives the evaluation).
   8. a = a + shift × (1 − 2 × side) (the Highlord's diplomats raise the allegiance, Whitestone's
      lower it).
   9. **The drift**: if the byte UN+20 is 0 (a human Highlord), and turn > 9, and a < 110, and side
      is 1: a = a − 1.
   10. If a < 0: a = 0. If a > 200: a = 200. The byte TU + 582 + mission = a.

Each roll's shift is at most INT((100 × side + effect × (bonus + rating) + 250) ÷ 250): with effect
at most 100 (an allegiance of 100) and bonus + rating at most 11 (the campaign's diplomats have
ratings up to 9), up to 5 for either side (roll ÷ 250 stays below 5.4 for the Highlord and 5.8 for
Whitestone). On average a diplomat moves its mission by about (100 × side + effect × (bonus +
rating) ÷ 2) ÷ 250 a turn. Several diplomats of the side may be on the same mission: each rolls in
turn, on the allegiance as the one before left it, and each makes the drift's −1.

## Part 4: the massed Highlord units, and the count of allies (L7208–L724F, L601F)

1. **massed** = 0. If the byte TU+1 is 1 (Whitestone's phase): `searchUnits` with originSlot 255,
   originSide 1, targetSide 0, x 16, y 20, budget 99, facing 0, arcTest 128, range 19,
   defaultHeight 5, stopAtFirst 0 (the Highlord's units within 18 of (16, 20)); if it finds more
   than 7: massed = 20. (No search in the Highlord's phase.)
2. **allies** = −1; for n = 0 to 24: read status of n; allies = allies + 1 if status is 0 or 3. (The
   nations allied to the Highlord or conquered by Whitestone, less one; the same count for both
   sides.)

## Part 5: the neutral nations and their chances (L7261–L7421)

For n = 0 to 24, in order:

1. Read status of n. If status is not 2: the next n.
2. The byte NA + 36 + neutrals = n.
3. a = the allegiance of n. (x0, y0) = the bytes NA + 84 + 2n and NA + 85 + 2n (n's capital).
4. `searchUnits` with originSlot 255, originSide 1, targetSide 0, x x0, y y0, budget 99, facing 0,
   arcTest 128, range 15, defaultHeight 5, stopAtFirst 0 (the Highlord's units within 14 of the
   capital, nearest first).
5. **knight** = 1 if n is 1, 3, 14 or 19, else 0.
6. chance = low + side × (15 × (1 if turn > 15, else 0)) + allies × (knight × (side × 5) + 3) +
   (10 × (the byte UN+27) − 30). (low from step 1's read; UN+27 is the game's alliance level, 1–5.)
7. **near** = 0. If the search found any unit: (hx, hy) = the position of the first unit found (the
   bytes UD + 4 × s and UD + 4 × s + 1, s its slot: the Highlord's entry); dist = the larger of
   |hx − x0| and |hy − y0|; near = massed + (40 − 5 × INT((dist + 1) ÷ 2)); near = INT(near ÷ 2).
   (Halved for both sides: the original sets its side variable to 0 for this step and divides by 2
   − side; the remake just halves.)
8. chance = chance + near.
9. chance = chance − INT((200 − a) ÷ 5) if side is 0, or − INT(a ÷ 5) if side is 1.
10. If chance < 5: chance = 5. If chance > 100: chance = 100.
11. The byte NA + 60 + neutrals = chance; neutrals = neutrals + 1.

All the values are whole numbers. In words: the low part of the nation's status byte; 15 more for
Whitestone after turn 15; 3 for each of the Highlord's allied and Whitestone's conquered nations
beyond the first (8 for Whitestone with a knight nation); 10 for each step of the alliance level
above 3; up to 20 (30 with massed) when the Highlord has units near the capital, the nearer the
more; less a fifth of the allegiance's distance from the mover's end. **Neither side is told the
chance**: the status screen shows it as L, M or H (Part 6).

If neutrals is 0: the end (Part 19). Otherwise: a human side, Part 7; a computer side, Part 9 then
Part 8.

## Part 6: the status screen (L6535, L5ECA): the 1–9 display, AL and DR

**The status screen** (L6535). With a screen: `vtab` 2; `htab` 2; print
`COUNTRY   AG AL DR COUNTRY   AG AL DR` (37 characters: three spaces after each COUNTRY, one
between the other words) and end the line; `boxAt` 0, 0, 39, 23; `boxAt` 0, 2, 39, 15; `boxAt`
19, 2, 39, 15; the inner window; then for j = 0 to neutrals − 1 (at least once): `inverse` if j
is selected; the neutral's line of j. Headless: `drawBox` with 39, three times, and nothing else.

**A neutral's line** of j (L5ECA, L7627), at row 4 + INT(j ÷ 2), column part c = j − 2 × INT(j ÷ 2)
(two columns, left to right then down):

1. n = the byte NA + 36 + j; a = the allegiance of n.
2. **AG** = 1 + (1 if a > 19) + (1 if a > 39) + (1 if a > 59) + (1 if a > 89) + (1 if a > 109) +
   (1 if a > 139) + (1 if a > 159) + (1 if a > 179): the 1–9 display (1 for 0–19, 2 for 20–39, 3
   for 40–59, 4 for 60–89, 5 for 90–109, 6 for 110–139, 7 for 140–159, 8 for 160–179, 9 for
   180–200; 1 leans fully to Whitestone, 9 to the Highlord).
3. **AL** = (1 if the byte NA + 60 + j > 30) + (1 if it > 70): 0 for a chance up to 30, 1 for 31–70,
   2 for 71–100.
4. **DR** = the byte NA + 134 + n (the points of the side's diplomats on missions there).
5. With a screen: `vtab` row; `htab` 2 + 19c; the nation's name n; `vtab` row; `htab` 13 + 19c;
   `num` AG; print two spaces; print `L`, `M` or `H` (for AL 0, 1, 2); print a space; `num` DR;
   `cr`; `normal`.

**A diplomat's line** (L6389), of the diplomat shown: i = the byte NA + diplomat; read rating of i;
mission = the byte TU + 334 + i. With a screen: rows 20 to 20 blanked from column 2; then, if not
computer: `vtab` 20; `htab` 2; `num` diplomat + 1; `htab` 6; `num` rating; `htab` 10; the nation's
name INT(i ÷ 2); `htab` 24; the nation's name mission. (None ended.)

## Part 7: the alliance menus (L7431–L7804)

A human side (computer false). One attempt at an alliance; the menus may be gone through as often
as the player likes before it.

1. **The screen** (L7431): with a screen, `home`; `call` 3528; the status screen (selected
   inverse).
2. **The player's panel** (L7469): with a screen, rows 18 to 23 blanked from column 2; `vtab` 18;
   `htab` 2; `inverse`; the word side; print ` PLAYER` and end the line; `normal`. Then a menu,
   drawn then keys: title `'PLAYER'`, item choice, max 3, step 4; item i (0 COUNTRY, 1 ALLY, 2
   MAP, 3 EXIT) drawn as `vtab` 20; `htab` 2, 11, 17 or 22 (2 + 0, 9, 15, 20); print label i (not
   ended); `normal`; the two items redrawn after each arrow. Then by choice:
   - **COUNTRY (0)** (L758D): with a screen, rows 20 to 23 blanked from column 2; the prompt for a
     list at row 20. The country keys. Then choice = 1; step 2 (the panel again, ALLY inverse).
   - **ALLY (1)** (L773C): step 3.
   - **MAP (2)** (L764C): the map; choice = 0; with a screen, the prompt for the cursor and the
     bottom line. The cursor's keys (no unit). choice = 1; step 1 (the screen again, the panel
     with ALLY inverse).
   - **EXIT (3)**: the diplomat menus (Part 10), with no alliance tried.
3. **ALLY WITH** (L773C): with a screen, rows 20 to 23 blanked from column 2. choice = 0. nation =
   the byte NA + 36 + selected. With a screen: `vtab` 20; `htab` 2; print `ALLY WITH `; the
   nation's name nation; print `?` (none ended). Then a menu, drawn then keys: title `'ALLY'`, item
   choice, max 1, step 2; item i (0 NO, 1 YES) drawn as `vtab` 20; `htab` 24 + 4i; the word 6 + i;
   `normal`; **all the items** drawn again after each arrow. NO (0): step 2. YES (1): the alliance
   roll (Part 8).

So the attempt is always on the nation selected in the list: the first neutral nation until the
player chooses another with COUNTRY.

## Part 8: the alliance roll (L7830–L794B)

With nation the nation tried and selected its place in the lists (Part 7's choice, or Part 9's):

1. a = the allegiance of nation; read status of nation.
2. **Aligned?** The attempt goes on only if (a > 109 and side is 0) or (a < 90 and side is 1).
   Otherwise:
   - a human side: with a screen, `vtab` 22; `htab` 2; print `COUNTRY ALIGNED TOWARDS ENEMY.` (not
     ended; no `inverse` before it); `normal`; the pause. choice = 0. Back to Part 7, step 2 (the
     panel, COUNTRY inverse). No roll: the player may try again.
   - a computer side: the diplomat menus from their start (Part 10, step 1, which takes a computer
     side on to Part 13), with no message. (Never reached in play: the computer's choice is always
     a nation of allegiance 110 or more.)
3. **The roll.** chance = the byte NA + 60 + selected; event = 30 if the byte UN+28 is 1 + side,
   else 0. With `ctx.rndKey` given: `ctx.rndKey('diplomacy', turn, side, 'alliance', nation)`. r =
   100 × RND (one draw), stored. The alliance is made if chance + event > r.
4. **Failed**: a computer side goes on to the diplomat menus' start (Part 10, step 1), with no
   message. A human side: with a screen, `vtab` 22; `htab` 2; `inverse`; print `ALLIANCE FAILED!!`
   (not ended); `normal`; the pause. choice = 0. The diplomat menus (Part 10, step 1).
5. **Made**: read status of nation again (the same low); the byte TU + 607 + nation = low + 50 ×
   side. listSide = side. **The nation joins side** (Parts 15 to 18). Then choice = 0, and the
   diplomat menus (Part 10, step 1, for either side).

Every way out of Parts 7 to 9 for either side goes through Part 10, step 1: its `home` and `call`
3528, diplomat = 0 and choice = 0, and its test (diplomats or neutrals 0: the end, so a computer
side with no active diplomat neither declares war nor sends diplomats) come before Part 13.

The roll's odds: the chance shown as L, M or H, plus 30 when the turn's modifier favours the
mover. A nation leaning the other way (allegiance from 90 to 109 is "aligned" with neither) cannot
be tried. Whatever the outcome, there is one roll per E.

## Part 9: the computer's choice of an alliance (L8213, L8462)

A computer side (in play the Highlord), at Part 7's place, after `home` and `call` 3528 with a
screen (no status screen, no menu, no wait). It ends with nation (a number above 24 for none) and
selected.

1. For j = 0 to 19: the byte TU + 222 + j = 255. **listed** = 0. For j = 0 to neutrals − 1 (at
   least once): if listed < 20, the byte TU + 222 + listed = j, listed = listed + 1. (The first 20
   neutral nations are the candidates, by their places j.) **pass** = 0; **firstIdx** = 0;
   **firstNation** = 255.
2. **A scan** (L828C): best = −1; bestIdx = 0; bestNation = 0. For j = 0 to listed − 1 (at least
   once), in order:
   1. If the byte TU + 222 + j is 255: the next j (crossed out).
   2. n = the byte NA + 36 + j; c = the byte NA + 60 + j. If the allegiance of n < 110: the next j.
   3. If c > best: best = c; bestIdx = j; bestNation = n; **the byte TU + 222 + j = 255** (crossed
      out at once, even if a better one follows in this scan); and if pass is 0: firstIdx = j,
      firstNation = n.
3. If best is −1 (no candidate left): pass = 30, and step 4 (which then ends at once).
   Otherwise, if bestNation is 9 or 22 (Lemish, Throtyl): **the dragon count** (below); if it
   gives 0, back to step 2 (a new scan, without that nation; pass unchanged, so with pass 0 the
   new scan sets firstIdx and firstNation again).
4. **The strategy list** (L8395): nation = the byte RX + pass; pass = pass + 1.
   1. If pass > 23 or nation > 24: selected = firstIdx; nation = firstNation; done.
   2. Read status of nation. If not 2: step 4 again (the next entry).
   3. With `ctx.rndKey` given: `ctx.rndKey('diplomacy', turn, side, 'choose', nation)`. r1 = 100 ×
      RND (one draw), stored. If nation is bestNation and (r1 < 90 or turn is 1): selected =
      bestIdx; nation = bestNation; done.
   4. r2 = 100 × RND (a second draw, made whether or not nation is bestNation), stored. If nation
      is not bestNation and r2 < 70 + 40 × (1 if turn is 1, else 0): selected = bestIdx; nation =
      bestNation; done.
   5. Back to step 2 (a new scan; the entries already passed are not read again).

**The dragon count** (L8462), for Lemish and Throtyl: `searchUnits` with originSlot 255,
originSide 1, targetSide 0, x 32, y 19, budget 99, facing 0, arcTest 128, range 6, defaultHeight
5, stopAtFirst 0 (the Highlord's units within 5 of (32, 19)). With count units found: if count is
0, it gives 0 (and the fix is not asked). Otherwise `fixed(ctx, 'dragons-border')` is asked once;
dragons = 0, and for each pass e = 0 to count − 1: slot = the e-th unit's slot if the fix is on,
else **255**; u = the byte SL + slot
+ 180 × side; dragons = dragons + 1 if INT((the byte U6 + u) ÷ 3) is 5. It gives 1 if dragons > 2,
else 0.

- **`dragons-border` off** (the original; with `originalBugs`, a fix setting of off, or the
  legacy fixes): every pass reads slot 255, the byte after the search's list (which the search
  fills with 255), so u is the unit in the byte SL + 255 + 180 × side: for the Highlord,
  Whitestone's slot 75's list entry. The count is count if that unit is a dragon, else 0: in
  practice the check fails, and Lemish and Throtyl are passed over while another candidate is
  left.
- **On** (the default): each unit found counts once, by its own slot in the side's list.

**In words.** The computer takes the neutral nations leaning its way (allegiance 110 or more) as
candidates, best chance first. Lemish and Throtyl are candidates only with more than two dragons
near (32, 19). It then walks its strategy list (the 25 bytes RX + 0 on, set at the game's start:
`docs/rules/start.md`) from where it left off: at each neutral nation in the list, the best
candidate is tried with 90% (certainly on turn 1) if the list's nation is that candidate, and
with 70% (certain on turn 1) if not; otherwise the next best candidate, the list going on. When
the list runs out, it tries the best candidate of the first scan anyway; with no candidate at
all, none (nation 255). The list's nation is only a gate: the nation tried is always a scan's best
candidate. No draw is made when no list entry is reached (no candidate, or the list exhausted).

Then: if nation > 24, the diplomat menus (Part 10, step 1, then Part 13), no roll; otherwise the
alliance roll (Part 8).

## Part 10: the diplomat menus (L7978–L7EE7)

1. **The start** (L7978): with a screen, `home`; `call` 3528. diplomat = 0; choice = 0. If
   diplomats is 0 or neutrals is 0: the end (Part 19). A computer side: Part 13. A human side:
2. **The screen** (L79C6): with a screen, `home`; `call` 3528; the status screen; `vtab` 17;
   `htab` 2; the word side; print ` DIPLOMATS:`; `num` diplomats; print `  NO MISSION:`; `num`
   noMission; `cr`; `vtab` 19; `htab` 2; `inverse`; print
   `#  RTG  HOME COUNTRY  MISSION COUNTRY` (37 characters: two spaces after #, after RTG and
   after the first COUNTRY; one between the others) and end the line; `normal`.
3. **The diplomat** (L7A26): a diplomat's line.
4. **The blank** (L7A2F): with a screen, rows 22 to 23 blanked from column 2.
5. **The menu** (L7A44): a menu, drawn then keys: title `'DIPLOMATS'`, item choice, max 5 − side,
   step 6 − side; items 0 to 5 − side (Whitestone has no WAR): item i (0 COUNTRY, 1 DIPLOMAT, 2
   TRANSFER, 3 MAP, 4 EXIT, 5 WAR) drawn as `vtab` 22; `htab` 2, 10, 19, 28, 32 or 37 (2 + 0, 8,
   17, 26, 30, 35); print label 4 + i (not ended); `normal`; the two items redrawn after each
   arrow. Then by choice:
   - **COUNTRY (0)** (L7B60): with a screen, `vtab` 22; `htab` 2; `spc` 38; the prompt for a list
     at row 22. The country keys. choice = 1. Step 4.
   - **DIPLOMAT (1)** (L7D8E): diplomat = diplomat + 1; if diplomat > diplomats − 1: diplomat = 0.
     Step 3 (choice still 1).
   - **TRANSFER (2)** (L7C53): sending the diplomat (Part 11). Then: too high, message =
     `CANNOT TRANSFER. RATINGS TOO HIGH!!` (step 6); the same nation, choice = 1 and step 5 (the
     items only, no blank); sent, choice = 1 and step 2 (the whole screen again).
   - **MAP (3)** (L7C1A): the map; with a screen, the prompt for the cursor and the bottom line.
     The cursor's keys (no unit). choice = 1; then step 1 (which sets diplomat and choice to 0
     again).
   - **EXIT (4)**: the end (Part 19).
   - **WAR (5)**, the Highlord only: Part 12.
6. **The message** (L7EE7), message as set: with a screen, `vtab` 23; `htab` 2; `inverse`; print
   message (not ended); the pause; `normal`; rows 23 to 23 blanked from column 2. choice = 0. Step
   4.

The list on the status screen shows selected inverse; the country keys move it. The diplomat
shown is the one TRANSFER sends, to the nation selected.

## Part 11: sending a diplomat (L7C53)

The diplomat shown (its place diplomat in DIPLOMATS), to the neutral nation selected:

1. i = the byte NA + diplomat; read rating of i.
2. target = the byte NA + 36 + selected; total = rating + the byte NA + 134 + target.
3. If total > 25: **too high**. Nothing changes.
4. old = the byte TU + 334 + i. If old is target: **the same nation**. Nothing changes.
5. The byte NA + 134 + old = |(the byte NA + 134 + old) − rating|. The byte NA + 134 + target =
   total.
6. Read status of old. If status is not 2: noMission = |noMission − 1|.
7. The byte TU + 334 + i = target.
8. The diplomat's line (row 20 blanked, and for a human the line). **Sent.**

So at most 25 rating points of the side's diplomats may be sent to one nation by TRANSFER (the
missions' points of Part 3 may add to more). A diplomat sent away from a nation that is no longer
neutral counts one fewer without a mission; noMission from 0 becomes 1 (the absolute value).

## Part 12: declaring war (L7DB4–L7FF8)

**The question** (L7DB4), a human Highlord at Part 10's WAR: with a screen, rows 22 to 23 blanked
from column 2; `vtab` 22; `htab` 2; `spc` 38. choice = 0. nation = the byte NA + 36 + selected.
With a screen: `vtab` 22; `htab` 2; print `DECLARE WAR WITH `; the nation's name nation; print `?`
(none ended). Then a menu, drawn then keys: title `'DECLARE WAR'`, item choice, max 1, step 2;
item i (0 NO, 1 YES) drawn as `vtab` 22; `htab` 33 + 3i; the word 6 + i; `normal`; **all the
items** drawn again after each arrow. NO (0): Part 10, step 4. YES (1) (L7EC0): message =
`CANNOT DECLARE WAR!!`; if side is 0 and warDeclared is 0: **the war** (below), then Part 10,
step 1; otherwise Part 10, step 6 (the message). (WAR is not offered to Whitestone, so the message
comes from a second declaration in one E.)

**The war** (L7F24), for a human Highlord here or the computer's (Part 13), on nation:

1. warDeclared = 1. Read status of nation (its low). a = the allegiance of nation. event = 30 if
   the byte UN+28 is 1, else 0.
2. With `ctx.rndKey` given: `ctx.rndKey('diplomacy', turn, side, 'war', nation)` (side still the
   mover). r = 100 × RND (one draw), stored. **sided** = 1 (Whitestone) if 200 − a − event > r,
   else 0 (the Highlord).
3. The byte TU + 607 + nation = low + 50 × sided.
4. With a screen: `vtab` 23; `htab` 2. If not computer, with a screen: `inverse`; the nation's
   name nation; print ` SIDED WITH `; the word sided (none ended); `normal`; the pause.
5. listSide = side (the mover). side = sided. **The nation joins side** (Parts 15 to 18), with
   side the side it joined. Then side = listSide (the mover again).
6. choice = 0. With a screen: `home`; `call` 3528.

The nation sides with Whitestone with a chance of (200 − a − event)%: certain at an allegiance of
70 or below with event, or 100 or below without; never at 200 without event, or at 170 or more
with it. So only a nation leaning far to the Highlord is safe to attack. A nation that sides with
Whitestone deploys in the Highlord's phase, and its DEPLOY waits are Whitestone's (Part 18).

## Part 13: the computer's war (L8507–L86BA)

A computer side (in play the Highlord), at Part 10's start (diplomats and neutrals both not 0).

1. pass = 0; **decided** = 0.
2. **The next target** (L8513): nation = the byte RX + 25 + pass; pass = pass + 1. If pass > 23 or
   nation > 24: no war; Part 14.
3. Read status of nation. If status is 0, 3 or 4: step 2.
4. If decided is 1: step 8.
5. target = nation. If target is a knight nation (1, 3, 14, 19): `searchUnits` with originSlot
   255, originSide 1, targetSide 0, x and y target's capital (the bytes NA + 84 + 2 × target and
   NA + 85 + 2 × target), budget 99, facing 0, arcTest 128, range 8, defaultHeight 5, stopAtFirst
   0 (the Highlord's units within 7); if it finds fewer than 3: step 2.
6. If status is not 1 (neutral): **the war** on nation (Part 12), then Part 14.
7. **Whitestone's ally** (L85E6): decided = 1. With `ctx.rndKey` given:
   `ctx.rndKey('diplomacy', turn, side, 'declare', target)`. r = 100 × RND (one draw), stored;
   if r > 50: step 2 (the next target, now with decided 1). If target is not 19 and not 23
   (Solanthus, Vingaard): no war; Part 14. r = 100 × RND (a second draw, with no `rndKey` call
   before it), stored; if r > 75: no war; Part 14. Then nation = 9, 5, 23 in turn (Lemish,
   Kaolyn, Vingaard): read status of each; at the first with status 2, step 8 with that nation;
   if none: no war; Part 14.
8. **The last check** (L867C), on nation: if status is 1: no war; Part 14. `searchUnits` as in
   step 5 but at nation's capital (range 8); if it finds fewer than 6: no war; Part 14. Otherwise
   **the war** on nation (Part 12), then Part 14.

In words: the computer walks its invasion list (RX + 25 on), skipping the nations allied to it or
conquered, and, until decided is set, the knight nations with fewer than three Highlord units
within 7 of their capital. It declares war at once on the first neutral nation it stops at. At a
Whitestone ally, with about half a chance (r of 50 or below) it gives up, unless that ally is
Solanthus or Vingaard, when with a further 75% it takes the first neutral one of Lemish, Kaolyn
and Vingaard (and gives up if none is neutral); with the other half it sets decided and goes on
down the list. With decided set (either way), there is no knight test and only one nation more
is looked at: the next of the list that is neutral or Whitestone's (or the nation from Lemish,
Kaolyn and Vingaard). A Whitestone ally there ends it with no war; a neutral nation gets the war
only if at least six Highlord units are within 7 of its capital, and otherwise there is no war.
One war at most; the war's own roll (Part 12, step 2) decides the side, with no message.

## Part 14: the computer's diplomats (L8011–L81A8)

For diplomat = 0 to diplomats − 1 (at least once; diplomats as Parts 3 and 15 left it):

1. i = the byte NA + diplomat; read rating of i. pass = 0.
2. **The next nation** (L8049): nation = the byte RX + pass; pass = pass + 1. If pass > 23 or
   nation > 25: the next diplomat.
3. Read status of nation. If not 2: step 2.
4. Find nation in the list: for j = 0 to neutrals − 1 (at least once), the first j with the byte NA
   + 36 + j equal to nation: selected = j. If none: step 2.
5. a = the allegiance of nation; c = the byte NA + 60 + selected; few = 1 if neutrals < 9, else 0;
   m = few × noMission. If a > 170 + 5 × m or a < 70 − 10 × m: step 2.
6. total = rating + the byte NA + 134 + nation.
7. With `ctx.rndKey` given: `ctx.rndKey('diplomacy', turn, side, 'reassign', nation)`. want = 9 + 6
   × RND + c ÷ 20 + 6 × m (one draw; "Comparisons and the FAC"); if want > 23: want = 23. If want
   < total: step 2.
8. **Sending the diplomat** (Part 11), with this diplomat and selected. Too high: step 2 (the
   list goes on). The same nation, or sent: the next diplomat.

So each diplomat goes to the first nation of the strategy list that is neutral, leans neither
too far nor too little (70 to 170, wider when few nations are neutral and diplomats are idle), and
whose points with this diplomat stay within a random allowance of 9 to 15, plus a twentieth of the
chance, plus 6 × m, at most 23. A diplomat already there stays. Then the end (Part 19).

## Part 15: a nation joins: the lists (L67C7–L68A6, L6425, L6727)

**The nation joins side** (L67C7), with nation the joining nation, side the side it joins and
listSide the mover:

1. With a screen: the whole window, cleared.
2. joined = nation. (cx, cy) = joined's capital (the bytes NA + 84 + 2 × joined and NA + 85 + 2 ×
   joined). If joined is 18 (Silvanesti): cx = cx − 1. selected = 0.
3. If joined is 10 (the Maelstrom): **the Maelstrom's square** (Part 16), which sets (cx, cy).
4. **The nation's diplomats**: for i = 2 × joined and 2 × joined + 1: read rating of i; the byte TU
   + 458 + i = rating + 20 (tens 2: active).
5. **The neutral list again** (L6425): w = 0; for j = 0 to neutrals − 1 (at least once): n = the
   byte NA + 36 + j, c = the byte NA + 60 + j; if n is not joined: the byte NA + 36 + w = n, the
   byte NA + 60 + w = c, w = w + 1. neutrals = w. (The entries past the new end keep their old
   bytes.)
6. **The diplomat list again**: diplomats = 0; for i = 0 to 49: read rating of i; skip unless tens
   is 2 or 3; read status of INT(i ÷ 2); skip if status is 2, 1 − listSide or 4 − listSide;
   otherwise the byte NA + diplomats = i, diplomats = diplomats + 1.
7. **noMission again** (L6727): noMission = 0; for i = 0 to 49: the same tests as step 6; then
   read status of the byte TU + 334 + i; noMission = noMission + 1 if it is not 2.
8. The byte TU + 87 + 2 × side = 2 + that byte.
9. (tx, ty) = (cx, cy); ring = 0; placed = 0; (bx, by) = (cx, cy).
10. With a screen: the map's settings; the window centred (on (cx, cy)).

Then Part 17. The lists of steps 6 and 7 are the mover's (listSide), even when a nation the
Highlord declared war on joins Whitestone.

## Part 16: the Maelstrom's square (L6651)

Four squares of the Blood Sea are tried in order, (58, 12), (63, 19), (55, 22), (52, 17), each as
**a try**: list (x, y) (the byte UN + e for each unit there); with `ctx.rndKey` given,
`ctx.rndKey('diplomacy', turn, side, 'maelstrom')` (side the side the Maelstrom joins, which in a
war is not the mover); r = 99 × RND (one draw, made whether or not the square is empty), stored;
the try succeeds if count is 0 and r > 25.

A round tries (58, 12); if it failed, (63, 19); if that failed, (55, 22); if that failed, (52, 17).
The remake makes at most **10 rounds**: after a round with a success, or after the tenth
round, (cx, cy) = the last square tried (the one that succeeded, or (52, 17) after ten failed
rounds). (The original retries for ever: "Where the remake differs from the original", 4.)

## Part 17: placing the nation's units (L68AC–L6D05, L50B7, L618E, L605C)

Here, as in Parts 15, 16 and 18, side is the side the nation joined (in a war, not the mover).

1. **The first unit**: first = 37 + 23 × (joined is 1, 6, 10 or 23) + 43 × (joined is 5, 14 or 19)
   + 60 × (joined is 2, 16 or 18) + 86 × (joined is 13, 15 or 24) + 112 × (joined is 7, 17, 21 or
   22) + 136 × (joined is 3, 4, 9 or 20), each test 1 or 0.
2. For u = first to 244, in order:
   1. The unit's nation = (the byte U3 + u less its bit 7) mod 32 (a value of its own: the
      variable nation is not changed). If it is not joined: the next u. dir = 0.
   2. **The troops** (L50B7): t = the unit's type; tot = TU + 46 + (side × 2 + t × 4); troops =
      (the byte U0 + u) + 256 × INT((the byte U1 + u) ÷ 128); rest = (the byte U1 + u) − 128 ×
      INT((the byte U1 + u) ÷ 128); option = the byte TU + 330 + side (the joined side's strength
      option, 1–5). If option < 6 and (t < 5 or t is 8): troops = INT(troops × ((4 + option × 2) ÷
      10)) ("Comparisons and the FAC"); hi = INT(troops ÷ 256); the byte U0 + u = troops − 256 ×
      hi; the byte U1 + u = (rest mod 15) + (hi × 128 + INT(rest ÷ 15) × 15) (the troops' bit 8,
      the quality and the item kept). Then sum = troops + (256 × (the byte tot) + the byte tot +
      1); the byte tot = INT(sum ÷ 256); the byte tot + 1 = sum − 256 × INT(sum ÷ 256). (hi is
      0 or 1 with the game's data: the largest unit of a scaled type among all the starting units
      of the campaign and the scenario has 240 troops, 335 at option 5 (the formula above; not 336), and a neutral
      nation's units are scaled here only, once, as nothing else scales or reinforces them before
      they join. Troops of 512 or more would make a U1 value above 255, which the remake's
      `poke` refuses: "The limits".)
   3. If u is 229 (the Maelstrom's leader, in the game's data): the byte U6 + u = side + 3 × t
      (its owner set), and the next u: it is not placed.
   4. **The square** (L6A85): list (tx, ty). If count ≤ 9: if joined is 10, place (step 2.6);
      otherwise **the stacking count** (below) at (tx, ty), and if it gives 0 and the country of
      (tx, ty) is joined: place (step 2.6).
   5. **The next square** (L6AD0): dir = dir + 1. If dir < 9: (tx, ty) = (bx, by) + the step of
      direction dir (the direction table); step 2.4. Otherwise **the ring** (L6AE6): ring = ring
      + 1; (tx, ty) = (bx, by) + the step of direction ring (the direction table, read for any
      ring); then:
      - if the country of (tx, ty) is joined: (bx, by) = (tx, ty); step 2.4 (dir stays 9 or more);
      - otherwise, if joined is 0 (Blode): (bx, by) = (40, 32); step 2.4, with (tx, ty) unchanged;
      - otherwise, if ring > 7: the unit is not placed; the next u;
      - otherwise: the ring again (ring + 1).

      For Blode the third case is never reached, so its search ends only at a square that passes.
      In the starting state blocks the bytes past the direction table give Blode squares from
      (40, 32) at rings 1, 4, 5, 11, 19, 20, 28, 29, 35, 36, 43 and 46 (campaign and scenario
      alike), then none until 1,017 in the campaign and 1,300 in the scenario (the bytes there are
      the game's, and change in play), 427 and 334 in all.
      If no square ever passed, the search would go on until the byte TU + 695 + ring lies past
      $FFFF (ring 8,670), where the remake's `peek` throws. No game comes near: it needs every
      Blode square near the centres tried to be refused.
   6. **Place** (L6B95):
      1. **A free slot**: free = 0; for s = 0 to 179 − 20 × side: pos = s + 180 × side; if the
         byte UD + 4 × pos is 255: free = s, and stop. (Only x is tested; pos is left as the free
         slot's, or with none as slot 179 − 20 × side's.)
      2. The byte UD + 4 × pos + 2 = (the byte U9 + u) + 64 + 17 × side (the map icon). The byte U9
         + u = 63.
      3. If the byte TU + 332 + side < free: the byte TU + 332 + side = free.
      4. The byte U6 + u = side + 3 × t (its owner).
      5. wasFree = the bytes UD + 4 × (free + 180 × side) and the next are both 255.
      6. `placeUnit(side, free, tx, ty)` (the state block's part, first).
      7. With a screen: main memory 8 = tx, 9 = ty, 251 = side, 235 = free; if wasFree and tx ≤
         `maxX` and ty ≤ `maxY`, the map display's `changedSquare()`; `call` 3534 (the window
         centred on the unit).
      8. (tx, ty) = (bx, by).
      9. The byte TU + 6 + placed = free; placed = placed + 1. The byte U7 + u = free. The byte SL +
         free + 180 × side = u.
3. With a screen: `work` 0 with the label `'alliance'` (a pause mark for the UI: the new ally's
   units on the map).

**The stacking count** of unit u at (tx, ty) (L618E), with count and first side from the listing
just made:

1. t = u's type. big = 1 if t < 2 or t is 8, else 0; fliers = 1 if t > 2 and t < 6, else 0.
2. For e = 0 to count − 1 (**no pass when count is 0**, with or without `strayRead` and
   `usrRead`: the original's one pass there is a stray read that cannot change the answer, "Where
   the remake differs from the original", 3, and `docs/stray-reads.md`): v = the byte SL + (the
   byte UN + e) + 180 × first side; if v is not u: big = big + 1 if v's type < 2 or is 8; fliers =
   fliers + 1 if v's type is 3, 4 or 5.
3. tile = `tileCode` of (tx, ty); terrain = the byte TU + 94 + tile; city = 1 if terrain is 9 or
   18, else 0.
4. stack = (1 if big > 2 + city) + (1 if fliers > 2). If stack is not 0: it gives stack (1 or 2).
5. **The terrain** (L605C), t read again:
   - a fleet (t is 2): it gives 0 if terrain is 7, or 8 < terrain < 13, or tile < 21; else 2;
   - otherwise: class = (1 if 2 < t < 7) + 3 × (1 if t is 9); mountain = 1 if u's own nation ((the
     byte U3 + u) mod 128 mod 32) is 0, 5, 6, 21 or 24; it gives 2 if terrain is 20, or (class is
     0 and terrain is 19), or terrain is 7, 10 or 11, or (terrain is 3 and class is 0 and mountain
     is 0); else 0.

So 1 means too many units (more than 2 big units, 3 in a city; more than 2 fliers), 2 a terrain
the unit may not stand on (any unit but a fleet at sea, on a coast or river, or in the desert;
class 0, that is infantry, cavalry, leaders and Draconians, in a marsh, and in the mountains
unless of a mountain nation; a fleet anywhere but a river, port, coast,
sea, the Maelstrom or a low tile code).

**In words.** The units of the nation, from its first unit number to 244 (leaders included, 245–254
never), are placed one by one, each on the first square that passes, trying the centre square,
then its eight neighbours N, NE, E, SE, S, SW, W, NW, then moving the centre out along the ring
(a centre the ring moves to is tried alone: its neighbours are not tried for that unit, which
goes on round the ring).
A square must hold at most 9 units, of the nation's own country, with room by the stacking count
and allowed terrain; the Maelstrom's fleets need only room (10 units at most). After each unit
placed the search starts again at the centre, which stays where the ring left it. The ring's
counter is never reset in a deployment, so after eight ring moves a unit whose centre and
neighbours are all refused is left off the map (its troops already counted in the totals,
"The limits"). Each placed unit becomes side's (U6), gets the first free slot of the side, and
its slot is kept in TU + 6 + placed for DEPLOY.

## Part 18: DEPLOY: moving the new units (L6D08–L6EE8, L5C68)

1. k = 0; choice = 0. If the byte UN + 20 + side is 1 (side, the side joined, is a computer side),
   or joined is 10 (the Maelstrom): done, no DEPLOY.
2. **The menu** (L6D2B): with a screen, `call` 3549; `vtab` 21; `htab` 1; the word side; print
   ` DEPLOY ` (a space either side); the nation's name joined; print ` UNITS` (a space before;
   none ended); `normal`. Then a menu, drawn then keys, **with `side`**: title `'DEPLOY'`, item
   choice, max 1, step 2; item i (0 MOVE UNIT, 1 EXIT) drawn as `vtab` 22; `htab` 1 + 11i; print
   label 12 + i (not ended); `normal`; the two items redrawn after each arrow. The wait is
   `{ kind: 'menu', title: 'DEPLOY', options: [], selected: sel, side: side }`. EXIT (1): done.
   MOVE UNIT (0): step 3. (Step 1's test is not made again when step 7 comes back here.)
3. **The unit** (L6E2A): slot = the byte TU + 6 + k; unit = the byte SL + slot + 180 × side; (cx,
   cy) = the bytes UD + 4 × (slot + 180 × side) and the next. With a screen: `call` 3549; **the
   unit's name** (below) at row 22; the bottom line; the window centred; the cursor drawn.
4. **The move** (L6E7B): the cursor's keys with the unit in slot slot (Part 2; the waits carry
   `side`).
5. **The check** (L5C68): list (cx, cy). nation = the country of (cx, cy). If nation is not joined:
   the message `UNIT MUST DEPLOY IN OWN COUNTRY!!`. Otherwise the stacking count of unit at (cx,
   cy) (Part 17; the unit itself, now in the square, is skipped there): 0, accepted; 1, the
   message `ILLEGAL STACKING!!`; 2, the message `ILLEGAL TERRAIN!!`. A message: with a screen,
   `vtab` 23; `htab` 1; `inverse`; print the message (not ended); `normal`; the pause; rows 23 to
   23 blanked **from column 1**. choice = 0 either way.
6. Refused: step 4 again (the unit stays where it was moved; the player moves it on).
7. Accepted: with a screen, main memory 8 = cx, 9 = cy; `call` 3531. k = k + 1; if k ≥ placed: k =
   0. Step 2 (MOVE UNIT inverse, the next unit).

**The unit's name** (L5DD1) of unit at row 22: `vtab` 22; `htab` 1; `normal`; with nation = (the
byte U3 + unit) mod 128 mod 32, type its type, ordinal = (the byte U5 + unit) mod 10, race = (the
byte U4 + unit) mod 32 (none of the prints ended):

1. if nation is not 27: the nation's name nation; print a space;
2. if type is 7: w = 77 + the byte at TU + 384 + unit − 219; if w > 101 and w is not 104: the word
   w; print a space;
3. if type is not 7: the word 20 + ordinal; print a space; and if race < 22: the word 30 + race;
   print a space;
4. the word 8 + type.

So a human side may move each new unit, in turn and as often as it likes, anywhere in the nation's
country by the stacking and terrain rules, one square per key; a move off the map is refused
silently. The unit moves on the map with each key (`moveOneSquare`), and the check is made only
on space.

## Part 19: the end (L81AF, L875B)

1. With a screen: `home`; `call` 3528; the whole window, cleared; `home`; `call` 3528.
2. If side (the mover) is 0: the byte TU+1 = 1, and E returns 23 (`Module.Quests`). Otherwise: the
   byte TU+1 = the byte UN+23, and E returns 19 (`Module.Status`).

## Every wait, in one table

E's waits. Each is preceded by one `pollRnd`, every time it is yielded (again after an ignored
key too): one draw in the classic game, none in comparison mode (`reading.md`, "RND while waiting
for a key": E's row). All but DEPLOY's have **no `side`**: the side moving (the byte TU+1)
answers them (`src/ui/owner.ts`: E is one of the mover's modules). **DEPLOY's two waits have
`side`**, the side the nation joined: in a war the Highlord declares on a nation that sides with
Whitestone, they come in the Highlord's phase and are Whitestone's.

| Where | The wait | Keys that act |
|---|---|---|
| the player's panel (Part 7) | `{ kind: 'menu', title: 'PLAYER', options: [], selected: sel }` | ← J, → K (move, 0–3); ↓ M, ↑ I (no move, a redraw); space (choose) |
| the country list (Parts 7 and 10) | `{ kind: 'menu', title: 'COUNTRY', options: [], selected: sel }` | ← J, → K (±1); ↓ M, ↑ I (±2); a move outside 0 to neutrals − 1 is refused (a redraw); space |
| ALLY WITH …? (Part 7) | `{ kind: 'menu', title: 'ALLY', options: [], selected: sel }` | ← J, → K (0–1); ↓ M, ↑ I (a redraw); space |
| the map (Parts 7 and 10) | `{ kind: 'cursor', prompt: 'MOVE CURSOR', x: cx, y: cy }` | the 20 direction keys of Part 2 (a move off the map does nothing); space |
| the diplomat menu (Part 10) | `{ kind: 'menu', title: 'DIPLOMATS', options: [], selected: sel }` | ← J, → K (0–5, Whitestone 0–4); ↓ M, ↑ I (a redraw); space |
| DECLARE WAR WITH …? (Part 12) | `{ kind: 'menu', title: 'DECLARE WAR', options: [], selected: sel }` | ← J, → K (0–1); ↓ M, ↑ I (a redraw); space |
| DEPLOY (Part 18) | `{ kind: 'menu', title: 'DEPLOY', options: [], selected: sel, side: side }` | ← J, → K (0–1); ↓ M, ↑ I (a redraw); space |
| a unit moved (Part 18) | `{ kind: 'cursor', prompt: 'MOVE CURSOR', x: cx, y: cy, side: side }` | the 20 direction keys (the unit moves; a move off the map does nothing); space (the check) |

The fields are in the order shown; sel is the menu's item as it is at that yield, cx and cy the
cursor's square at that yield. Any other key yields the same wait again (a new object, the same
fields), with nothing drawn (but its `pollRnd` again). A computer side has no wait in E, but for
the DEPLOY of a nation joining the human Whitestone in the computer Highlord's war. Headless, the
waits are the same, in the same order, with the same fields.

## The pauses and the marks

| Pause | Where | How many |
|---|---|---|
| `delay` 5000 + 2000 × UN+30 (`'compiled'`) | COUNTRY ALIGNED TOWARDS ENEMY. (Part 8, a human side) | one each |
| the same | ALLIANCE FAILED!! (Part 8, a human side) | one each |
| the same | CANNOT TRANSFER. RATINGS TOO HIGH!! and CANNOT DECLARE WAR!! (Part 10, step 6) | one each |
| the same | … SIDED WITH … (Part 12, a human mover) | one per war |
| the same | UNIT MUST DEPLOY IN OWN COUNTRY!!, ILLEGAL STACKING!!, ILLEGAL TERRAIN!! (Part 18) | one each |
| `work` 0, label `'alliance'` | after each deployment's placing (Part 17, step 3), for any side, alliance or war, the Maelstrom too | one per nation joining |

UN+30 is the byte as it is at each pause (the message delay, 1–9; nothing in E writes it). Each is
made with a screen only. The `delay` count is the one E passes: for the original's FOR 0 TO n,
n, one pass fewer than the original runs ("Where the remake differs from the original", 8). The
`work` call has 0 cycles: the original has no pause there; the label lets the UI hold the new
ally's units on the screen (`ScreenApi.work`; `lingerOf` in `src/ui/owner.ts` gives it the
alliances' delay in a game with no human playing, whichever side the nation joined). E
makes no `mark`, and says nothing (`say` is never called).

## Without a screen

Headless (`ctx.screen` absent), E:

- yields the same waits, in the same order, with the same fields;
- makes the same draws (the polls, the rolls, the computer's choices, the Maelstrom's tries);
- makes every change to the state block, with the same values and in the same order: the capitals,
  the points, the lists, the allegiances and statuses, the candidates, the missions, the
  deployment's writes, the listings' UN bytes, `placeUnit`'s and `moveOneSquare`'s writes, TU+1,
  and $FCA7 by `drawBox` for each box (39 and 30 at the start; 39, 39 and 39 for each status
  screen, which is drawn for a human side only);
- moves the cursor (Part 2, step 6), and reads each diplomat's rating for its line;
- makes no screen action, no pause and no mark, and writes no main memory (not 792, 793, 8, 9, 32
  to 35 or the rest).

## Calls to the foundations

In order, as they come, each with `ctx.state` and `ctx.tables`:

- **`searchUnits`**, with originSlot 255, originSide 1, targetSide 0, budget 99, facing 0,
  arcTest 128, defaultHeight 5, stopAtFirst 0, and:
  - x 16, y 20, range 19: massed (Part 4), in Whitestone's phase only; E uses the count;
  - x and y a neutral nation's capital, range 15: each neutral nation (Part 5); E uses the count
    and the first hit's slot;
  - x 32, y 19, range 6: the dragon count (Part 9); E uses the count, and with `dragons-border`
    on each hit's slot;
  - x and y a target's capital, range 8: the computer's war (Part 13, steps 5 and 8); E uses the
    count.
- **`unitsInSquare(x, y)`**: each Maelstrom try (Part 16), each square tried for a unit (Part 17,
  step 2.4), and each DEPLOY check (Part 18, step 5). The module writes UN + e = each entry's slot,
  and keeps the count and entry 0's side (255 for none).
- **`placeUnit(side, free, tx, ty)`**: each unit placed (Part 17, step 2.6.6), after the icon's,
  U9's, TU+332's and U6's writes, before the display's pokes, `changedSquare()` and `call` 3534,
  and before TU + 6 + placed's, U7's and the side list's writes.
- **`moveOneSquare(side, slot, d − 1)`**: each DEPLOY step (Part 2, step 6), after the display's
  pokes, before `movedUnit(ux, uy)`; its result is the cursor's new square.
- **`tileCode(state, x, y)`** (`context.ts`, not a map routine): the bottom line's terrain (worked
  out headless too; a pure read, which may be skipped there) and the stacking count's (Part 17).
- The map display, as screen actions: `call` 3534 and 3492 (the window centred, the cursor drawn),
  `moveCursor()` (each cursor step without a unit), `movedUnit(ux, uy)` (each DEPLOY step),
  `changedSquare()` and `call` 3534 (each unit placed), `call` 3531 (each DEPLOY move accepted).

No routine's result goes into main memory, and E keeps no result pages ("Where the remake differs
from the original", 1).

## The draws, in order, and comparison mode

By kind, each in the order its Part makes them (side and turn as they are at the call: side is
the mover but in a war's deployment, Part 12). In a run they come in the Parts' order: the
missions (Part 3) first; then the alliance (Part 7's waits or Part 9's choice, Part 8's roll, and
a deployment, Parts 15 to 18); then the diplomats (Parts 10 to 14, with a war's deployment):

1. **The diplomats' rolls** (Part 3): for each active diplomat of the side on a mission to a
   neutral nation, in diplomat order: `rndKey('diplomacy', turn, side, 'mission', i, mission)`,
   then two draws.
2. **The computer's choice** (Part 9): at each neutral nation of the strategy list reached:
   `rndKey('diplomacy', turn, side, 'choose', nation)` (the list's nation), then one draw, and a
   second unless the first chose.
3. **The alliance roll** (Part 8), when the nation is aligned: `rndKey('diplomacy', turn, side,
   'alliance', nation)`, then one draw.
4. **The Maelstrom's tries** (Part 16), in an alliance's or a war's deployment of nation 10:
   before each try, `rndKey('diplomacy', turn, side, 'maelstrom')` (side the side joining), then
   one draw.
5. **A human side**: one `pollRnd` before each yield of each wait (Parts 2, 7, 10, 12, 18),
   ignored keys included.
6. **The war** (Part 12): `rndKey('diplomacy', turn, side, 'war', nation)` (side the mover), then
   one draw; then the deployment's draws (4 and 5).
7. **The computer's war** (Part 13): at the first Whitestone ally the list stops at (decided still
   0, past the knight test; never again in that E), `rndKey('diplomacy', turn, side, 'declare',
   target)`, then one draw, and a second (no `rndKey` call before it) for 19 and 23 when the first
   is 50 or below; then the war's (6), if there is one.
8. **The computer's diplomats** (Part 14): for each candidate nation that passes step 5,
   `rndKey('diplomacy', turn, side, 'reassign', nation)`, then one draw.

Nothing else draws. Headless the draws are the same. Each `rndKey` call is made only when
`ctx.rndKey` is given (comparison mode), with its parts exactly as listed (texts and numbers).

**Comparison mode.** The driver makes the stream `'module'`, 5, the byte TU, the byte TU+1
current at E's start (`reading.md`, "Comparison mode: the keyed dice"); every draw of E comes
after one of E's own `rndKey` calls (the second draws of Parts 3, 9 and 13 from the stream the
call before the first made current), so none is drawn from that stream. The polls draw
nothing in comparison mode. In the classic game each draw is the next of the one stream. The
think time after each key (`reading.md`, "Think time") is the driver's, not E's.

## The write table

### E's variables

| Variable | Written at | Read at |
|---|---|---|
| side | Part 1; Part 12 (sided, then the mover again) | everywhere |
| turn, computer, labels | Part 1 | the rolls, the menus, the lines |
| diplomats, noMission | Part 3; Part 15 (again); Part 11 (noMission) | Parts 10 and 14; Part 11 (noMission) |
| neutrals | Part 5; Part 15 | Parts 2 (the country keys' max), 5 (the place written), 6, 9, 10, 14, 15, and after Part 5 (none: the end) |
| selected | Parts 7 and 10 (the country keys), Part 9, Part 14, Part 15 (0) | Part 2 (the country keys), Parts 6, 7 (ALLY WITH), 8, 11, 12, 14 |
| diplomat | Part 10 (0, + 1), Part 14 (the loop) | Parts 6, 10 (DIPLOMAT), 11 and 14 |
| choice | each menu | each menu |
| massed, allies | Part 4 | Part 5 |
| warDeclared | Part 12 | Part 12 |
| nation, status, low, tens, rating | their reads; the bottom line (nation); Parts 7, 9, 12, 13, 14 | where each Part says |
| cx, cy | Part 1 (35, 24); the map (Parts 7 and 10); Part 2 (each step); Part 15 (the capital); Part 16; Part 18 | the cursor's keys, the map pieces, Part 17's start, Part 18 |
| listSide, joined, placed, ring, bx, by, tx, ty, dir, k | Parts 8, 12, 15 to 18 | Parts 15 to 18 |
| message | Part 10 (TRANSFER), Part 12 | Part 10, step 6 |

Every other value carries on as last set; no Part reads a value it has not set in its own run but
those named.

### The state bytes E writes

| Byte | Written | Value |
|---|---|---|
| NA + 84 to NA + 133 | Part 1 | the capitals (E's DATA) |
| NA + 134 to NA + 158 | Part 3 (0, then each mission's points); Part 11 | the points by nation |
| NA + j, j from 0 | Part 3; Part 15 | the active diplomats |
| NA + 36 + j | Part 5; Part 15 | the neutral nations |
| NA + 60 + j | Part 5; Part 15 | their chances |
| TU + 582 + n | Part 3 | the allegiance |
| TU + 607 + n | Part 8 (made); Part 12 | low + 50 × the side joined |
| TU + 222 to TU + 241 | Part 9 | the candidates (255 when crossed out) |
| TU + 334 + i | Part 11 | the diplomat's new mission |
| TU + 458 + i | Part 15, step 4 | rating + 20 (its tens set to 2: active) |
| TU + 87 + 2 × side | Part 15, step 8 | + 2 |
| U0 + u, U1 + u | Part 17 (the troops, when scaled) | the scaled troops; U1's bit 7, quality and item |
| TU + 46 + side × 2 + t × 4 and the next | Part 17 (each unit of the nation) | the side's troop total of the type, high byte first |
| U6 + u | Part 17 (unit 229; each unit placed) | side + 3 × type |
| UD + 4 × pos + 2 | Part 17 (each unit placed) | the icon + 64 + 17 × side |
| U9 + u | Part 17 | 63 |
| TU + 332 + side | Part 17 | free, when above it |
| UD + 4 × pos, +0 and +1; the map byte's bit 7 | `placeUnit` (Part 17); `moveOneSquare` (Part 18) | the square, the flag set; the old square's flag cleared when it empties |
| TU + 6 + j | Part 17 | the slot of the j-th unit placed |
| U7 + u, SL + slot + 180 × side | Part 17 | the slot; the unit |
| UN + e, e from 0 | each listing (Parts 16, 17, 18) | the slot of the e-th unit of the square |
| TU + 1 | Part 19 | 1, or the byte UN+23 |
| $FCA7 | each box (`boxAt` with a screen; `drawBox` headless) | the box's right column (39 or 30) |

Nothing else. E reads, besides: TU, UN+20 and UN+21, UN+23, UN+27, UN+28, UN+30, TU+87 on, TU+94
on (the terrain), TU+330 on, TU+384 on (a leader's name), TU+687 on (the directions), RX + 0 on and
RX + 25 on (the strategy lists), $E23B on and $E42F on (the country), the units' fields, SL, UD,
the map, and its own lists.

### Main memory E writes (with a screen)

Beside what the screen's calls and the map display write (`docs/rules/screen.md`,
`docs/rules/map-display.md`): 792 = 16 and 793 = 15 (Part 1); 32 to 35 (the inner window, the whole
window); 3225, 801, 798, 837, 843 (each map's settings); 8 and 9 (each window centred, each cursor
drawn, each cursor step, each unit placed, each DEPLOY move accepted); 235 (each cursor step: 255,
or the unit's slot; each unit placed: its slot); 804 and 799 (each cursor step); 800 (each DEPLOY
step); 251 (each unit placed); 0, 44, 45 (each word and name). Nothing else: none of E's variables,
none of the original's pokes before its listings, terrains and searches, and not $09 at the end
("Where the remake differs from the original", 1 and 2).

## Comparisons and the FAC

The formulas with a fraction or RND, as E works them out with `fac` (each "stored" is `st()`,
rounded):

| Formula | Where | How it is worked out |
|---|---|---|
| p = side × 100 + (effect × (bonus + rating)) × RND | Part 3 | effect × (bonus + rating) is a whole number e; `fac(RND).mul(e).add(side × 100).st()` |
| roll = p + 250 × RND | Part 3 | `fac(RND).mul(250).add(p).st()` (the second draw) |
| shift = INT(roll ÷ 250) | Part 3 | `fac(250).divInto(roll).int().st()` |
| chance + event > 100 × RND | Part 8 | r = `fac(RND).mul(100).st()`; the whole number chance + event is compared with the stored r |
| 200 − a − event > 100 × RND | Part 12 | r = `fac(RND).mul(100).st()`; compared with the stored r |
| 100 × RND < 90; 100 × RND < 70 + 40 × (turn is 1) | Part 9 | each `fac(RND).mul(100).st()`, stored, compared with the whole number |
| 100 × RND > 50; 100 × RND > 75 | Part 13 | each `fac(RND).mul(100).st()`, stored, compared with the whole number |
| 99 × RND > 25 | Part 16 | `fac(RND).mul(99).st()`, stored, compared with 25 |
| want = 9 + 6 × RND + c ÷ 20 + 6 × m | Part 14 | w1 = `fac(RND).mul(6).add(9).st()`; w2 = `fac(20).divInto(c).add(w1).st()`; want = `fac(m).mul(6).add(w2).st()`; then capped at 23 and compared (want < total) as stored |
| troops = INT(troops × ((4 + option × 2) ÷ 10)) | Part 17 | `fac(10).divInto(4 + option × 2).mul(troops).int().st()` |

Every other value is a whole number: the fields' INT of a byte over 128, 50, 32, 15, 10 or 3, the
country's INT(b ÷ 32), the troop sums' INT over 256, the chance's INT of whole numbers over 2 and
5, the counts.

Only the alliance and war rolls (L7908, L7F78) compare with the FAC in the original: their left
sides are whole numbers and their right sides 100 × RND, unrounded. Every other comparison with
RND in E stores 100 × RND or 99 × RND first (its left side), as the original does. E
compares the alliance and war rolls with the stored r too. The two answers differ only when the
FAC lies just below a whole number N, in FCOMP's carry case (`reading.md`, "What a comparison
compares"), so that r rounds up to exactly N, and the whole number compared is N: then the
original finds N greater than the FAC and the remake finds it not greater than r. Checked by
running:

- **On the original's RND cycle** (the classic game): 96 of the 37,758 numbers make 100 × RND a
  carry case, and none of them rounds up to a whole number. So the classic game never differs.
- **In comparison mode** each draw is a whole multiple of 2^−32 (`src/engine/keyed-rnd.ts`), any of
  the 2^32. Exactly 38 of them make 100 × RND round up to a whole number in the carry case, one for
  each of 21–24, 42–49, 65–74 and 84–99. A keyed alliance or war roll could draw one (a chance of
  2^−32, about 2.3 × 10^−10, a roll) with the compared number equal to its N, and only there would
  the original, given the same draw, decide otherwise.

E compares the stored value in every mode ("Where the remake differs from the original", 7).

## Playing on past turn 30

E has no table by the turn, the year or the season: its DATA holds the capitals and the menus'
texts only. It reads the turn three times: turn > 9 (the drift, Part 3), turn > 15 (Whitestone's
15 more, Part 5) and turn is 1 (the computer's choice, Part 9). Past turn 30 (up to turn 200,
`GameOptions.playOnOffered`), E plays as on any turn from 16: the drift on, Whitestone's 15 added,
the computer's first-turn odds off. The keyed streams carry the turn as a part, so each turn past
30 has its own streams; nothing else changes.

## The limits

- **No free slot when a unit is placed** (Part 17, step 2.6.1): every slot of the side has x not
  255. E takes slot 0 (free starts at 0): the icon goes into the last slot's entry
  (pos 179 + 180 × side − 20 × side, the loop's last); TU+332 is not changed; the unit's owner is
  set; wasFree is false, so with a screen (8, 9, 251, 235) are poked and the window centred but no
  square drawn; `placeUnit(side, 0, tx, ty)` finds slot 0 on the map already and does nothing; TU
  + 6 + placed = 0, U7 + unit = 0, and the side list's slot 0 = unit (its own unit dropped from the
  list). The original takes another slot ("Where the remake differs from the original", 6). No
  game comes near a full side (at most 84 of the Highlord's 180 slots and 112 of Whitestone's 160
  in use).
- **No legal square for a unit** (Part 17, step 2.5): the unit is left off the map, with its owner
  unchanged (2) and its slot not set; its troops are scaled and added to the totals all the same
  (step 2.2 comes first). The ring is the deployment's, not the unit's: once it has passed 7, every
  later unit gets its centre square and eight neighbours, then ring steps (reading the direction
  table past its eight entries): each ring square of the country becomes the centre and is tried
  alone, and the first ring square not of the country leaves the unit off the map.
  For Blode (0) the ring never gives up: each miss sends the centre to (40, 32) and tries the ring
  square again, the ring's counter growing (and the direction table read further) each time. The
  search ends at the first square that passes; with none, the remake's `peek` throws at ring
  8,670 (Part 17, step 2.5, which gives the rings where Blode squares come; from reading the code,
  not from running it).
- **No unit placed at all**: placed is 0, and a human side still gets DEPLOY. MOVE UNIT then takes
  slot = the byte TU + 6 (whatever an earlier module or deployment left there) and its unit from the
  side's list, and moves that unit; after the check k becomes 0 again (k + 1 ≥ 0). The terrain rule
  tests that unit's own nation for the mountains (the original tests the joined nation: "Where the
  remake differs from the original", 5). If that slot is empty (its x 255), (cx, cy) is (255,
  255): every direction key is refused (off the map), and space's check is refused too unless the
  country rule happens to give the joined nation at (255, 255), so the player (or the computer
  Whitestone) can never leave DEPLOY. (Read from the decompile, L6D08–L6EE8; not run.) No game
  makes it: it needs every unit of the nation refused, and every nation that can
  join has 5 to 15 units in its range.
- **The Maelstrom's four squares all held** (Part 16): ten rounds of four tries (40 draws), then
  (52, 17), where its fleets are placed while the square holds 9 units or fewer, and then the
  neighbours. The original never stops trying. No game holds all four.
- **The squares are not checked against the map's edges** (Part 17): a neighbour or ring square
  off the map (x or y of −1, or past the edge) is listed (no unit is there), looked up in the
  country map by the same rule, and read for its tile by `tileCode` (which wraps the address and
  reads what is there). A neighbour off the map needs a centre at the edge (Gunthar's capital,
  (3, 24), is the nearest of the capitals); a ring square past the direction table's eight
  entries (the ring past 8, above) may lie anywhere, off the map too. If such a square passes, the
  unit is placed there by `placeUnit`, which writes what its own rule says for a square off the
  map (`docs/rules/map-routines.md`), and no square is drawn (Part 17, step 2.6.7).
- **The lists overlap**: DIPLOMATS (NA + 0 on) meets NEUTRALS (NA + 36 on) when a side has more than
  36 active diplomats (19 or more nations in its two statuses). Part 5 then overwrites the
  diplomats from the 37th on, and Part 14 or the diplomat menus read those bytes as diplomats'
  numbers; Part 15's rebuilt list overwrites the neutral list's first entries in its turn. E
  keeps the lists in the state block and reads each byte when it needs it, as the original does,
  and so does the same. NEUTRALS can reach CHANCES (NA + 60) only with all 25 nations neutral,
  which never happens.
- **More than 20 neutral nations**: only the first 20 are the computer's candidates (Part 9).
- **The candidate scan with nothing above −1**: a candidate needs allegiance 110 or more; a chance
  is at least 5, so any candidate is taken.
- **A crowded square**: each listing writes one byte per unit from UN on. A square of 21 units or
  more would reach UN+20 and UN+21 (the computer flags), which E's deployment reads afresh (Part 18,
  step 1); the stacking rules keep squares far below that.
- **Too many troops**: a scaled unit of 512 troops or more would give U1 a value above 255, which
  the remake's state block refuses (the original keeps the low byte). Among all the starting
  units of the campaign and the scenario, the largest of a scaled type has 240 troops (unit 107),
  and the largest factor is 1.4 (option 5), so at most 335 (by the formula of Part 17, step 2.2); and a neutral nation's units are
  scaled only here, once (Part 17, step 2.2). It does not happen.
- **The troop totals** (TU + 46 on): a total of 65,536 or more would give its high byte a value
  above 255, refused in the same way. All the units together hold 25,591 troops at the
  campaign's start (under 36,000 even if all were scaled by 1.4), so no total comes near.

## Lines never reached

L5404 and L5444 (PRESS <SPACE> TO CONTINUE prompts), L5516 (main memory 800, 8 and 9 set and
`call` 3489), L7676 to L7714 (a CURSOR/EXIT menu at row 21, DATA labels 10 and 11) and L8765
(the program's end). The 50 × (type = 7) and 86 × (type = 11) terms of L579B (E always reads
with type 10). L6A47's change of its unit variable to 218 for another nation's unit (the loop
runs on another variable: no effect). DATA item 67, and the byte RX+50 read at the start, are
never used.

## Where the remake differs from the original

This doc gives the remake's behaviour in each:

1. **The pokes around the map routines.** Before each listing (L5475) the original POKEs $08 and
   $09 with the square, calls 3477, and reads the slots from $0880 on and the side from $0800;
   before each terrain (L54E0: the bottom line's and the stacking count's) it POKEs $08 and $09,
   calls 3483 and reads the tile code at 841; before each search (L5855) it POKEs 817, 819, 816,
   815, 813, 842, 838, 839, 843, 823 and 846, calls 3516, and reads $0900 and $0901 on. After each
   cursor step (CALL 3498) it reads the cursor back from $08 and $09. The remake makes none of
   those pokes and writes none of the results into main memory: it uses `unitsInSquare`'s and
   `searchUnits`' lists and `tileCode`, and steps the cursor itself (the same square). So main
   memory 8, 9, 841, page 3's search bytes and the result pages can differ from the original's.
2. **$09 at the end.** The original POKEs 9 with 23 (L81E3) or 19 (L820D) before its last clearing;
   the remake writes nothing there.
3. **The stacking count of an empty square** (L618E). The original's FOR loop runs once with no
   units listed (`reading.md`, "FOR loops"): it reads the slot in the byte UN + 0 as an earlier
   listing left it and the unit at SL + slot + 180 × 255, taken modulo 65536, $8D42 + slot: main
   memory the original never meant to read (the same read as K's recall, `docs/stray-reads.md`).
   That happens at almost every unit placed (Part 17: most squares tried are empty). The remake
   makes no pass, and reads nothing, with or without `strayRead` and `usrRead`. The phantom cannot
   change the answer (with the square empty, the unit and the phantom make at most 2 big units and
   2 fliers, and a limit breaks only above 2), and the original restores its unit variable after
   the loop, so the state block is the same.
4. **The Maelstrom's retries** (L6651–L66E1). The original's retry jumps back to L6651, which sets
   its count of rounds to 0 again, so it retries until a square is found: with all four squares
   held, for ever. The remake stops after 10 rounds and takes (52, 17).
5. **The mountain nations in the terrain rule** (L605C). The original tests the nation joining
   (V929B), the remake the unit's own nation. They differ only when DEPLOY moves a unit of
   another nation (no unit placed: "The limits").
6. **The slot with no free slot** (L6B95). The original's slot is then V9447 as last set: the
   country lookup's pointer into the country map (L62CB, a number above 57,915) for a unit placed
   after a country check (every nation but the Maelstrom, and the Maelstrom after a ring step);
   for the Maelstrom's fleets otherwise, the side's troop total's high byte (L513E) when placed
   on the first square tried, or 15 + the neighbour last tried (L6B82). The remake's is 0.
7. **The alliance and war rolls compared** (L7908, L7F78). The original compares the whole number
   with the FAC holding 100 × RND, the remake with 100 × RND stored. They differ only in
   FCOMP's carry case with the FAC rounding up to the very number compared, which no number of
   the original's RND cycle gives; in comparison mode 38 of the 2^32 keyed values could
   ("Comparisons and the FAC").
8. **Pauses from 0.** The pause (L520E) is a FOR 0 TO n loop: the original runs n + 1 passes; the
   remake passes n, a limit as written.
9. **The computer flag, read once.** The original reads the byte UN+20+side at each use (the
   diplomat's line, L63DF; the alliance's branch, L7448; the misaligned and failed attempts,
   L7884, L78BA (after the message), L791E; the war's message, L7FB0, and its end, L800C; the
   diplomat menus, L79B8; the transfer's returns, L7CD1, L7D61, L7D7C). The remake reads the
   mover's once, at E's start (the deployment's L6D25 is read afresh in both: Part 18, step 1).
   They differ only for a flag other than 0 or 1, or when a listing of 21 units or more overwrites
   UN+20 or UN+21 during E: neither happens.

None of these changes the state block in play: (1) and (2) are main memory nothing reads after E;
(3) gives the same answer; (4), (5) and (6) are reached by no game; (7) is not reached on the
original's cycle; (8) is a pause's length; (9) needs a flag no game has.

## A computer side, the human Highlord, and the computer Whitestone

- **The computer branch** is computer true (the byte UN+20+mover is 1 at E's start): in play, the
  computer Highlord. It changes: no status screen and no menus (Parts 9, 13 and 14 in place of
  Parts 7 and 10), the alliance roll's messages (none: a failure or a misaligned nation goes
  straight to the diplomats), the war's message (none, no pause), and the diplomat's line (row 20
  is blanked after each diplomat sent, and nothing printed). Its screens are the PLEASE WAIT box,
  the `home` and `call` 3528 of Parts 7 and 10, and a deployment's map. A nation joining the
  computer Highlord has no DEPLOY (Part 18, step 1).
- **The human Highlord** (UN+20 = 0) plays E as a human Whitestone does, with side 0 in every
  formula: MAP starts at (41, 21) in place of (24, 20); the DIPLOMATS menu has WAR (item 5); the
  chance has no 15 for the turn and no knight term, and subtracts INT((200 − a) ÷ 5); the drift
  (Part 3) is on in Whitestone's phases from turn 10. Its wars' new allies of Whitestone deploy in
  its phase with Whitestone's DEPLOY waits (`side` 1).
- **The computer Whitestone** (the remake's) keeps UN+21 at 0: E runs its human branch, with every
  wait, and the computer Whitestone answers with keys (its player tries alliances, moves its
  diplomats and deploys through the same menus). In the computer Highlord's phase, a nation the
  Highlord declared war on that sides with Whitestone has DEPLOY waits marked `side` 1, which the
  Play page hands to Whitestone's player. What the Play page shows for a computer side
  (`src/rules/computer/presenter.ts`, `docs/rules/computer-whitestone.md`) is drawn outside E. E
  does nothing for it.
