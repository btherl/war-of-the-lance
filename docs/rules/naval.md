# The sea battles (module J)

Module J runs after every movement phase (D for a human side, C for the computer Highlord),
before land combat: compiled BASIC on disk 3 (file `J`, loaded at $4000). It lets the Maelstrom
act on the fleets in it and next to it, draws enemy fleets into battle with the moving side's
fleets (the adjacent ones, and patrols up to four squares away, which sail up), fights each
battle round by round (ships and the troops aboard lost, fog, withdrawal and pursuit), sends the
other side's fleets back where they came from, shows each side's losses, and then goes on to
land combat (F) or, for a human side that asks, back to movement (D).

This doc has two parts.

- **In brief** (the first part): the rules in player terms, as the original code implements
  them. **(manual)** marks what the manual says.
- **Module J exactly** (the second part, from "Start and end" on): what the remake does
  (`src/rules/combat/naval.ts`), which follows the original's code: the state block, the screen
  and main memory, the pauses, the RND draws (and their count), the calls to the map routines and
  the map display, the waits, and the `say` texts, with and without a screen. It follows
  `docs/rules/reading.md` and does not repeat it. Where the two parts differ in wording, the
  second is exact.

The screen is `docs/rules/screen.md`, the map display `docs/rules/map-display.md`, the map
routines `docs/rules/map-routines.md`, the loaders `docs/rules/loader.md`. Citations are J's
addresses (`L` and the address) unless another module is named.

# In brief

**The Maelstrom.** Every fleet in the Maelstrom (terrain 12), of either side, suffers it. A fleet
of the side not moving that lies next to it may sail in when that side is human (ENTER MAELSTROM?
NO / YES); the computer never does. A fleet that "sails in" is not moved into it: it suffers it
where it is. Suffering it is one roll of 100 × RND: below 40 nothing happens; 40–59 the fleet
keeps 50–80% of its ships (`INT(5 + 4 × RND)` tenths), and so do the units of a cargo list with
10 or more troops (the wrong list: "The fixes"); 60 or more, it is thrown out: from the square
(59, 17) it drifts a square at a time, each step within one point of a heading drawn once, until
it reaches a square that is not Maelstrom, whatever is there, and is placed there. **(manual:
thrown out at a random place, possibly losing ships)** A fleet stopped by an enemy patrol in the
movement phase (patrol state 2) gets its state cleared here.

**Interception.** Each fleet of the moving side (one battle per square) looks for enemy fleets:
adjacent ones join the battle where they stand; ones two to four squares away join only if on
patrol, and sail to a sea square next to the battle with no enemy and at most 9 units in it
(towards themselves first), unless they are in the moving side's zone of control with a moving
fleet beside them. Each fleet that joins remembers the square it came from. **(manual: patrolling
fleets move in and engage)** With no battle, land combat follows at once.

**Rounds.** In each round the moving side's fleets in the battle square fight the enemy fleets in
the eight squares around it. A fleet's strength is `ships × (55 + 15 × quality − fatigue ÷ 2) ÷
100`, doubled on terrain 14, plus 50 for each wizard aboard and 10 × quality for each leader
aboard. Each round adds fatigue (4 to the moving side's fleets, 2 to the others, at most 24) and
costs OP (5 and 2). The odds class comes from 100 × INT(moving ÷ other strength): 1 below 1:1, 4
from 1:1, 6 from 2:1, 7 from 3:1 (and above 4:1); the finer thresholds in the code (0.15, 0.3,
0.6 to 1) never matter, since INT comes before the × 100 (the rules fix `sea-odds` compares the
ratio unrounded). The hits each side takes start from 1 + the moving side's ships ÷ 10 for both
(the rules fix `sea-hits` bases the hits the moving side takes on the other side's ships), plus
one for the side outnumbered by more than 6 to 5 at fair odds (and by exactly 6 to 5 when the
smaller side's ships are a multiple of 5: 30 against 25), plus the odds' distance from 4,
plus 0 or 1 at random; no side loses more ships than it has (the other then takes half as many),
then each takes one more. All of a side's hits go to one of its fleets, picked at random; the
moving side's shrink in proportion when that fleet had fewer ships than the hits it was dealt.
The troops aboard a hit fleet lose a third of the fleet's loss in percent (all of them if it
sinks); leaders, wizards and the like aboard die when it sinks, or else with a chance of (6 −
quality ÷ 2)%. **(manual: carried troops may also suffer losses)** A leader lost is dead.

**After a round.** A second round always follows, a third with 50%. Then fog ends the battle 10%
of the time ("FOG ROLLS IN. BATTLE OVER." **(manual)**); otherwise each side chooses CONTINUE
BATTLE or WITHDRAW (the computer withdraws when outmatched by a random 0.7–1.2). Both withdraw:
over. Neither: another round. One: the other side may choose PURSUE ENEMY or END BATTLE (the
computer pursues), and a pursuit catches them 60% of the time **(manual: "a chance")**, for
another round.

**After a battle.** When the other side withdrew, its fleets lose a third of their OP and their
patrol orders; otherwise the moving side's fleets lose a third of their OP. After fog the other
side's fleets lose their patrol orders, and a third of their OP too when the last battle that
was not fog ended with the other side withdrawing (a leftover of the code). The other side's
fleets go back to the squares they came from; those that fought where they stood pull back two
squares, away from the battle, or stay. Then the losses of both sides are shown, 16 to a screen.
When all battles are fought a computer moving side goes on to land combat; a human one chooses
COMBAT or MOVE (back to movement). Going on to combat clears the "moved" mark of every unit on the
map.

**The PC version.** The 1990 DOS port fights sea battles the same way, with the `sea-hits`,
`patrol-hemmed` and Maelstrom-cargo bugs, but computes the odds from the exact ratio (as the
`sea-odds` fix does) and has a different Maelstrom: a fleet already in it is caught and drifts
within it (≈ 30%), thrown out with losses (≈ 35%) or thrown out unharmed (≈ 35%); one sailing in
≈ 50%, 35% and 15%. Details in `docs/pc-version.md`.

# Module J exactly

**Step numbers.** The steps are numbered 1 to 10 ("What J does, in order"), and their parts 2.6,
8.5, 9.3.4 and so on. Every reference to a step gives its full number ("step 5.1"), never a bare
part number.

## Start and end

- **Module number:** 10 (`Module.Naval`). A `ModuleStart`.
- **When it starts:** after D's MENU → COMBAT → YES (`docs/rules/movement.md`) and after C (the
  computer Highlord's moves), both returning 10. The loaders have loaded NAT.DAT over NA … NA+224
  ($E485–$E565) and, with a screen, the tiles `N` and `screen.poke(880, 0)`
  (`docs/rules/loader.md`, `next` = 10). **`ctx.tables` are the main map's** (WL.INIT's: `maxX`
  69, `maxY` 47).
- **`entry`:** ignored.
- **Returns:** 6 (`Module.Combat`, F) or 4 (`Module.Movement`, D): 6 at the end of step 3 when no
  fleet joined, and 6 or 4 at step 10. No other value. J always returns (but see "Where the
  remake throws", and the pick of step 7, which repeats until it finds a fleet).
- **$09:** with a screen, `poke(9, 6)` at the end of step 3 and at step 10.2, and `poke(9, 6 − 2 ×
  choice)` at step 10.3; and the map display's square before each display call (below). Headless,
  nothing.
- **The loaders' bytes:** J writes UN+0 … UN+10 when it lists a square (UN and UN+1 among them),
  UN+10 and UN+11 at the withdrawal choices (step 8.6) and UN+29 at its start (step 1.3); no
  loader reads any of them after J ("What J leaves"). J never writes main memory 880.
- J has no disk prompt.

## The context

- **`files`** (required): J reads its DATA from `ctx.files('J')` with `compiledData(file)` (the
  default base, $4000), **at its first resumption, before any write, screen action or draw**,
  with or without a screen. Without `ctx.files` the module throws there, having done nothing (any
  error will do). Right after the DATA, J makes its pages object (step 1.1).
- **`tables`**: the main map's (above). Passed to every map routine; its `maxX` and `maxY` decide
  what is off the map.
- **`rnd`**: the draws ("The draws"). J has no polls: it draws nothing at its waits (reading.md,
  "RND while waiting for a key").
- **`rndKey`** (comparison mode): called before **every** draw, with the parts "The draws" gives;
  absent in the classic game, and then not called.
- **`strayRead`**: given to `mapRoutines.pages` as its `stale` reader; and it decides the
  interception's unit read (step 3.2).
- **`usrRead`**, **`strayImpact`**: the interception's unit read only (step 3.2).
- **`fixes`, `originalBugs`**: through `fixed` (from `src/engine/fixes.ts`), for `maelstrom-cargo`,
  `patrol-hemmed`, `sea-odds` and `sea-hits` ("The fixes").
- **`say`** (optional): called with the texts of "What J says"; when absent, nothing is done in
  its place.
- Nothing else: no `saveDisk`, `whitestoneOffered`, `setWhitestoneComputer`, `playOnOffered` or
  `playOn`.

## J's DATA

`compiledData(ctx.files('J'))` gives 7 items; J reads the first six (L839D, the original's
A90C0$), **the labels**. Each is exactly the text below, with no spaces before or after (the
DATA line is `CONTINUE BATTLE,WITHDRAW,PURSUE ENEMY,END BATTLE,COMBAT,MOVE,`):

| Item | Text | Used for |
|---|---|---|
| 0 | `CONTINUE BATTLE` | a side's choice, option 0 |
| 1 | `WITHDRAW` | a side's choice, option 1 |
| 2 | `PURSUE ENEMY` | the pursuit, option 0 |
| 3 | `END BATTLE` | the pursuit, option 1 |
| 4 | `COMBAT` | the end, option 0 |
| 5 | `MOVE` | the end, option 1 |

Item 6 is the empty text after the last comma; J never reads it. The remake builds the
`options` of those three menus from these labels (and prints the same labels); ENTER MAELSTROM?'s
options are its own literals, `['NO', 'YES']`.

## Terms

### Sides, and the values J keeps

- **m** is the moving side, the byte TU+1 read once at step 1.5; **o** = 1 − m. Elsewhere "the
  byte TU+1" means the byte read again at that point (nothing in J writes it, so it equals m).
- **Every name below is one value that J keeps** (the original's variable, given in brackets as a
  citation): each holds what was last put in it, whatever unit or step put it there, until
  something sets it again, and is 0 before anything sets it in this start. Where a step reads one
  that an earlier step or a helper left, it says so. None is kept from one start of J to the
  next.
  - **s** (V93A4), the side J holds, and **j** (V9347), the slot it holds; **u** (V93DF), the unit
    it holds (helpers that "read u's …" or "read all w's fields" read the unit named);
  - a unit's fields, each one value (not one per unit): **t** (its troops; for a fleet, its
    ships), **quality**, **item**, **OP**, **onPatrol**, **moved**, **carrying**, **patrol**,
    **nation**, **race**, **fatigue**, **ordinal**, **type**, **owner**, **tx**, **ty** ("A
    unit's fields");
  - **cur** (V93DA, V93D5), a square: "the current square"; **look** (V93BA, V93B5): "the square
    looked at";
  - **tile** (the original's PEEK(841)), **terrain** (V934C), **country** (V925D), **ok** (V9258):
    from the last terrain read and water test;
  - **n** and **listSide** (V9356, V9351): from the last listing;
  - **(bx, by)** (V9253, V924E): the battle's square, also the `rndKey` parts;
  - **base** and **k** (V9291, V9267): the interception's slot-list base and slot counter, which
    the country lookup overwrites (step 3);
  - **cargoCount** and **cargoLast** (V9282, V92AF): from the last cargo scan;
  - **choice** (V92BE): a menu's selected option, 0 or 1;
  - **hitsO**, **hitsM**, **dealt** (V91D4, V921C, V92AA): step 6.4 and step 7;
  - **withdrew** (V90BB) and **endKind** (V91B6): steps 8 and 9;
  - **lastHit** (V91CA, V91C5), a square: step 7.1;
  - **from** (V92A5, V92A0), a square: the interception's measuring point, and the square the
    direction ("Squares") is taken towards. Set at step 3.7 (the battle square), at the start of
    each step 3.8.6 (that patrol's own square, before it moves, kept whether or not it finds
    water), and at the start of the retreat (step 9, the fleet's square). Read by step 3.8.1 (dist,
    which steps 3.8.3 to 3.8.6 then use) and by every direction towards it. So within one search,
    the enemies after a patrol that reached step 3.8.6 are measured from that patrol's square;
  - **dist** (V929B): from step 3.8.1;
  - **e** (V937D): the losses lists' entry index, the same value as step 2's slot counter j0 and
    step 9.4's e.
- Short-lived values (a loop's counter, a helper's working value) have their own names in the
  step that uses them, set before each use; they carry nothing from one use to the next.

### A unit's fields

The unit arrays are 255 bytes apart: U0 = $D000 (MG), U*i* = $D000 + 255 × *i*, SL = $D9F6
(`docs/state-layout.md`). "The byte U*i* + u" is unit u's field; for u = 255 it is simply the
address U*i* + 255, the next array's unit 0. J reaches unit 255 in the Maelstrom without its fix
(step 2) and through the interception's stray read (step 3.2, which can give any byte). All are
read with the state block's `peek`. Each read sets the values it names (and only those), for
whatever unit it reads:

- **Reading u's troops** (L5584): a1 = the byte U1 + u; **t** = (the byte U0 + u) + 256 ×
  INT(a1 ÷ 128); **quality** = INT((a1 modulo 128) ÷ 15); **item** = (a1 modulo 128) − 15 ×
  quality.
- **Reading u's OP** (L55E5): a2 = the byte U2 + u; **onPatrol** = INT(a2 ÷ 128); **moved** =
  INT((a2 modulo 128) ÷ 64); **OP** = a2 modulo 64.
- **Reading u's nation** (L562A): a3 = the byte U3 + u; **carrying** = INT(a3 ÷ 128) (bit 7: a
  fleet with cargo, or a unit aboard); **patrol** = INT((a3 modulo 128) ÷ 32) (0 off, 1 on patrol,
  2 stopped by an enemy patrol); **nation** = a3 modulo 32; **race** = (the byte U4 + u) modulo 32.
- **Reading u's fatigue** (L569B): a5 = the byte U5 + u; **fatigue** = INT(a5 ÷ 10); **ordinal**
  = a5 − 10 × fatigue; then u's type (next).
- **Reading u's type** (L56C3): a6 = the byte U6 + u; **type** = INT(a6 ÷ 3) (2 a fleet, 7 a
  leader, 8 Draconians); **owner** = a6 − 3 × type.
- **Reading u's targets** (L56F4): **tx** = the byte U8 + u, **ty** = the byte U9 + u (for a unit
  aboard, U8 is its fleet's unit number).
- **A slot's unit**: the byte SL + j + 180 × s (255 an empty slot). **A slot's square**: x = the
  byte UD + 4 × (j + 180 × s), y = the next byte (UD = $E7B8). "cur = slot j's square of side s"
  is the original's L571D.
- **Reading all u's fields** (L5571): u's troops, OP, nation, fatigue (with type), targets, in that
  order; then **cur = slot j's square of side s**, with the j and s J holds at that point. (Steps
  7.8 and 9.4 read all the fields of units whose slot is not j; the cur they set is not used.)
- **Writing u's troops** (L5515): the byte U0 + u = t modulo 256; the byte U1 + u = 128 × INT(t ÷
  256) + 15 × quality + item × [t > 0], with t, quality and item as J holds them (at every site
  the last read of troops was u's, so a unit left with nothing loses its item). **Writing u's
  troops, keeping the item** (L57ED): the same, but the byte U1 + u = item + (128 × INT(t ÷ 256)
  + 15 × quality).

### Squares

- **Off the map**: x below 0 or above `ctx.tables.maxX`, or y below 0 or above `ctx.tables.maxY`
  (L50FF).
- **The square in direction d of (x, y)** (L50D9): (x + (the byte TU+687+d) − 1, y + (the byte
  TU+695+d) − 1), the bytes read at each use. In the starting data d = 1 to 8 give (0, −1),
  (1, −1), (1, 0), (1, 1), (0, 1), (−1, 1), (−1, 0), (−1, −1) (north first, clockwise). J also asks
  d = 9, 10 and 11 ("Directions past 8"): the starting data give (−1, 3), (−1, 2) and (0, 1). The
  patrol check without its fix asks d = −14 (step 3.8.4): the bytes TU+673 and TU+681, (1, 1) in
  the starting data. The square can be off the map: each step says whether it is tested.
- **Directions past 8.** Where steps 3 and 9 bring a direction d into the range, they do "if d > 8,
  d = d − 8; then if d < 1, d = 8 − d", so 0 becomes 8 but −1, −2 and −3 become 9, 10 and 11, used
  as they are. (Step 2.8's drift wraps 0 to 8 and 9 to 1 instead.)
- **The terrain of (x, y)** (L53C5): **tile** = `tileCode(ctx.state, x, y)` (`context.ts`, the
  main map at $EDF8; never `mapRoutines.tile`), and **terrain** = the byte TU+94+tile.
- **The distance** from (x1, y1) to (x2, y2) (L5BC2): the larger of |x1 − x2| and |y1 − y2|.
- **The direction from cur towards from** (L5E13), from being the kept square **from** (below;
  written (tx, ty) here for short, not the unit's targets): with dx = |cur.x − tx|, dy = |cur.y −
  ty| and south = 1 if ty > cur.y, else 0:
  - when the distance is 1 (L5CD6): if dx = 0, 1 + 4 × south; else if dy = 0, 3 + 4 × [tx <
    cur.x]; else the diagonal;
  - otherwise: if dy > 2 × dx, 1 + 4 × south; else if dx > 2 × dy, 3 + 4 × [tx < cur.x]; else the
    diagonal;
  - the diagonal: 2 + 2 × south when tx > cur.x, else 8 − 2 × south.

  (At distance 0 this gives 8; J never asks it: the squares are always apart.)

### Listing a square (L5339)

To list look: `mapRoutines.unitsInSquare(look.x AND 255, look.y AND 255)`, then the pages'
`square` with the list; n = 0. If look is off the map, stop there (listSide keeps its last value;
every caller tests the square first, but for step 5.1's, which is always on the map). Otherwise,
for i from 0 while the pages' byte $0880 + i (read directly from the pages' first array, never
through the stale reader) is below 255 **and** i is below 11: the state block's byte UN+i is set
to it, and n = i + 1. Then **listSide** = the pages' byte $0800, read directly. So UN+0 … UN+n − 1
get the slots of the first n units (at most 11), and units past the 11th are left out.

### The zone test (L53F7)

At look, for side s: `mapRoutines.zoneOfControl(s, look.x, look.y)`, then the pages' `zoc`; the
answer is 1 when its `total` is not 0.

### The water test (L5E95)

At look:

1. The terrain of look (tile and terrain).
2. **country** = the country of look (L5D45): the run-length lookup of `docs/rules/messages.md`
   ("The country of a square"), on the state block, with COUNTRY_INDEX $E42F and COUNTRY_DATA
   $E23B: 27 when it stops at a code of 31, else the code, 27 for a code of 30. J keeps two of the
   lookup's working values: **base** becomes the last run byte's code (its low five bits), made
   27 when that code was 30 (a code of 31 stops the lookup and leaves 31: so base can differ from
   country); **k** becomes the rows covered when it stopped. Both are the interception's (step
   3); nothing else in J reads them after a lookup.
3. ok = 1 if (terrain is 7) or (terrain is above 8 and below 13) or (tile is below 21); else 0.
   Then ok = 0 if (terrain is 12) or (country, not base, is 27 and terrain is 7, 9 or 17).

### Water next to a square (L5F48, L5FD0)

Given a direction dir, with cur as the centre and wt = 0 to begin with (wt, the original's V938E,
is the caller's to read afterwards):

1. d = dir + INT((wt + 1) ÷ 2) × (2 × (wt modulo 2) − 1) (so dir, +1, −1, +2, −2, +3, −3, +4),
   brought into the range as "Directions past 8" says; look = the square in direction d of cur.
   If look is off the map, go to 3.
2. (Entered here at "L5FD0".) List look. If n > 9, or n > 0 and listSide is not s: go to 3 (no
   water test, ok not looked at). Otherwise do the water test of look; if ok is 1: **found**
   (look is the square, wt as it is, below 8); if ok is 0, go to 3.
3. wt = wt + 1; if wt < 8, go to 1; otherwise **not found** (wt is 8).

### The search (L5442)

`mapRoutines.searchUnits` with `originSlot` j (the moving fleet's slot), `originSide` m,
`targetSide` o, `x` cur.x and `y` cur.y (the fleet's square), `budget` 99, `facing` 0, `arcTest`
128, `range` 8, `defaultHeight` 5, `stopAtFirst` 0; then the pages' `search` with the hits.
**searchCount** is the pages' `read(2304)` ($0900), and the h-th slot `read(2304 + h)`.

### The cargo scan (L5C20)

Of fleet w (J sets u to each unit it looks at, and to w at the end):

1. With a screen: `work(3500000)` (no label: the original's scan of every unit, measured).
2. cargoLast = 255, cargoCount = 0. For a = 0 to 254: read a's nation; if carrying is 0, or the
   byte U8 + a is not w, next a; read a's type; unless type is below 2 or above 6, next a; the
   byte TU+262 + cargoCount = a; cargoCount = cargoCount + 1; cargoLast = a.
3. u = w; read w's nation, then w's type (so nation, patrol, carrying, race, type and owner are
   w's after).

The list holds the troops, Draconians, leaders, wizards and the like aboard w (types 0, 1, 7, 8,
9, …), not the fliers, dragons and citadels.

### A fleet's strength (L61D9)

Of fleet w, for the side s that J holds (m or o: steps 5.5 and 5.6 set s before):

1. u = w. Read w's troops (t, its ships; quality; item); **ships** = t (kept apart: this helper's part 7
   reads other units' troops into t). Read w's fatigue (fatigue, ordinal, type, owner).
2. strengthBase = 55 + (15 × quality − fatigue ÷ 2), **stored**: FAC = 2; fatigue ÷ FAC; (15 ×
   quality, a stored whole number) − FAC; 55 + FAC; stored.
3. **str** = t × (strengthBase ÷ 100), stored: FAC = 100; strengthBase ÷ FAC; t × FAC; stored.
4. fatigue = fatigue + 2 + 2 × [s = m]; if above 24, 24. The byte U5 + w = ordinal + 10 × fatigue.
5. Read w's OP. OP = OP − INT(5 ÷ (1 + [s = o])) (5 for m, 2 for o; whole numbers); if OP is not
   above 0 it becomes 0. The byte U2 + w = OP + (128 × onPatrol + 64 × moved).
6. j = the byte U7 + w; cur = slot j's square of side s; look = cur; the terrain of look. If it is
   14: str = str × 2, stored (FAC = 2; str × FAC: exact).
7. For a = 213 to 230 (u = a): read a's nation; next a if carrying is 0, or a is 228, or a is
   above 218 and below 227. Read a's troops (t, quality and item become a's); next a if the byte
   U8 + a is not w. Then, in two stores: sum = str + (50 × [a < 219]) (FAC = 50 × [a < 219], a
   whole number; str + FAC; stored); str = sum + (10 × quality × [a > 218]) (FAC = that whole
   number; sum + FAC; stored). So 50 for each wizard aboard (213–218) and 10 × its quality for
   each leader (227, 229, 230).
8. With a screen: the cursor at cur (below).

Its results are **str** and **ships**. After it, t, quality and item are those of the last unit
213–230 whose nation passed the first test (or w's, if none did), and u is 231; nothing reads
them before the next reading.

### The losses lists (L5199)

Two lists of 40 entries of 3 bytes: list 0 (the other side's) at NA+230, list 1 (the moving
side's) at NA+350. An entry is a unit (255 for none) and its loss, 256 × its second byte + its
third. **Adding a loss** L of unit v to list li (0 or 1): in the list at NA + 230 + 120 × li, e =
the first entry (0 to 39) whose unit byte is v or 255; with none, e keeps the value it holds (the
last entry found by an earlier addition, or what step 2's or step 9.4's loop left in it: 40 or 41
after step 9.4, the last limit plus 1 after step 2; not known in play, and the entry written is
then past the list). total = L + (256 × the entry's second byte + its third); then the entry's
three bytes = v, INT(total ÷ 256), total − 256 × INT(total ÷ 256).

### Eliminating a unit (L80C9, L8147)

**On the map** (a fleet sunk), for unit u with owner, slot j and square cur as the pick left them
(step 7): if cur.x is 255 or j is 255, only the marks (below). Otherwise: remove (owner, j) at
cur, **without** `call(3531)`; the byte SL + j + 180 × owner = 255; the byte U7 + u = 255; then
the marks.

**The marks** (a unit aboard, and after the above), for u: the byte U3 + u = nation + 32 × patrol
(the carrying bit cleared); the byte U8 + u = 63; if type is 7 (a leader), the leader's status
byte TU + 508 + (u − 219) becomes (its value modulo 10) + 60 (dead; its units digit, the rating,
kept: `docs/rules/combat.md`, side bonus).

### The screen's pieces

Each is a list of screen actions, skipped headless, unless it says otherwise.

- **A word** i (L507D): `poke(0, i)`, `poke(44, 83)`, `poke(45, 222)`, `call(3537)` (WL2.DAT's
  word i: 0 HIGHLORD and 1 WHITESTONE, 6 NO and 7 YES, 8 + type the type, 20 + ordinal, 30 +
  race, 77 + champion). **A nation's name** i (L50AD): the same with `poke(44, 133)`, `poke(45,
  228)` (NAT.DAT's name i).
- **The name of unit u** (L583A), with nation, race, ordinal and type as J holds them (at every
  site, u's): the nation's name; print ` `; if type is 7: the word 77 + (the byte TU + 384 + (u −
  219)); otherwise: race' = race, or 10 when it is 11; the word ordinal + 20; if race' < 22: print
  ` `, the word race' + 30. Then print ` `; the word type + 8.
- **Blank row r** (L4F2E r = 24, L4F4D r = 23): `vtab(r)`, `htab(1)`, `spc(37)`, `vtab(r)`,
  `htab(1)`.
- **The frame** (L4F6C): `home()`, `call(3528)`, `boxAt(0, 0, 39, 23)`. **Headless: `drawBox` with
  39** (the state block's $FCA7 = 39).
- **The heading** for side q (L5170): `vtab(3)`, `htab(3)`, `inverse()`, the word q, print `
  COMBAT UNITS:` and end the line, `normal()`.
- **The pause** (L8234): `normal()`, then `delay(1000 + 500 × the byte UN+30)`, of kind
  `'compiled'` (the default; no cycles a pass given).
- **PRESS SPACE** (L4FB6): `vtab(22)`, `htab(3)`, print `PRESS <SPACE> TO CONTINUE` and end the
  line; then the wait `{ kind: 'space', screen: 'naval losses' }`: space ends it; any other key
  yields the same wait again.
- **The cursor at cur** (L528E): `poke(8, cur.x)`, `poke(9, cur.y)`, `call(3492)`.
- **Centred at cur** (L5273): `poke(8, cur.x)`, `poke(9, cur.y)`, `call(3534)`, then the cursor at
  cur.
- **The map screen afresh at cur** (L5001): `home()`, `call(3528)`, `poke(3225, 1)`, `poke(801,
  0)`, `poke(798, 0)`, `poke(837, 255)`, `poke(843, 255)`, then centred at cur.

### Placing and removing (CALL 3471, 3474)

- **Remove (q, j) at (x, y)**: (x0, y0) = slot j's square of side q, read first;
  `mapRoutines.removeUnit(q, j)` (with or without a screen); then, with a screen, `poke(8, x)`,
  `poke(9, y)`, `poke(251, q)`, `poke(235, j)`, `changedSquare(x0, y0)`. "With `call(3531)`" adds
  `call(3531)` after it.
- **Place (q, j) at (x, y)**: free = 1 when slot j's square of side q is (255, 255), read first;
  `mapRoutines.placeUnit(q, j, x, y)`; then, with a screen, `poke(8, x)`, `poke(9, y)`, `poke(251,
  q)`, `poke(235, j)`; `changedSquare()` (no arguments) only when free is 1 and x is not above
  `maxX` and y not above `maxY`; then `call(3531)` (every place in J has it).

### The two-item menus (L59AC: the arrow keys)

Each menu draws its two options in order, option i with `inverse()` before it when i is choice
(each option's drawing ends with `normal()`), then waits: `{ kind: 'menu', title, options,
selected: choice }`, then `at` where the menu has one, then `side`, the fields in that order (no
`unit`). The keys:

- **Space** (32) chooses option choice: the menu ends.
- **Any of the eight move keys**, 8, 21, 10 and 11 (the arrows) and 74, 75, 77 and 73 (J, K, M,
  I), **switches the option**: the original's key reader adds up four tests (← or J, → or K, ↓ or
  M, ↑ or I) without weights (L5A37), so any one key counts as "left", one option back, and with
  two options that is always the other one (0 becomes 1, 1 becomes 0). Then the old option is
  drawn again (no `inverse()` before it), `inverse()`, the new one is drawn, and the same wait is
  yielded again with the new `selected`.
- **Any other key** (small letters included): the same wait yielded again, nothing drawn.

Each yield is a new object. Headless, the drawings are skipped and the waits are the same.

## What J does, in order

### 1. The start (L6484)

1. The DATA, then `mapRoutines.pages(ctx.strayRead)`.
2. cur = (35, 24).
3. The byte UN+29 = 0.
4. The map screen afresh at cur.
5. m = the byte TU+1; o = 1 − m.

### 2. The Maelstrom (L64ED–L670A)

For s = 0, then 1; for each, for j0 = 0 to the byte TU+332+s (the limit read once, at the start of
s's loop; at least one pass), with j = j0:

1. cur = slot j's square of side s. If cur.x is 255: next j0.
2. u = slot j's unit of side s. Read u's type; if it is not 2: next j0.
3. Read u's nation. If patrol is 2: patrol = 0, and the byte U3 + u = nation + 128 × carrying.
4. look = cur; the terrain of look. If it is 12: go to step 2.7.
5. If s is the byte TU+1: next j0. For d = 1 to 8: look = the square in direction d of cur; if
   look is off the map, next d; the terrain of look; if it is 12, stop looking (found). If none
   was found: next j0.
6. choice = 0. If the byte UN+20+s is 1: next j0. Otherwise the prompt (L662C):
   1. With a screen: `call(3549)`.
   2. Read all u's fields (slot j, side s: cur is slot j's square again).
   3. Centred at cur. `vtab(21)`, `htab(1)`; the name of u; `vtab(23)`, `htab(1)`; print `ENTER
      MAELSTROM? ` (with its trailing space, not ended).
   4. The menu: option i drawn as `vtab(23)`, `htab(18 + 4 × i)`, the word 6 + i, `normal()`. Its
      wait: `{ kind: 'menu', title: 'ENTER MAELSTROM?', options: ['NO', 'YES'], selected: choice,
      side: s }`.
   5. If choice is 0: next j0 (the prompt stays on the screen).
7. **It suffers** (L6701): centred at cur; the roll (step 2.8); then, with a screen, `call(3549)`.
   Next j0.
8. **The roll** (L6717), for fleet u (slot j, side s, at cur). Every draw here is preceded by
   `rndKey('maelstrom', the byte TU, the byte TU+1, u)`.
   1. roll = 100 × RND, stored (RND drawn into the FAC; 100 × FAC; stored). If roll < 40: nothing
      more.
   2. **If roll < 60** (L684B), the damage:
      1. The cargo scan of u (cargoCount, and the list at TU+262; u is u again after it).
      2. Read u's troops (t, its ships). keep = INT(5 + 4 × RND) (RND; 4 × FAC; 5 + FAC; INT: 5 to
         8). t = INT(t × (keep ÷ 10)): FAC = 10; keep ÷ FAC; t × FAC; INT; stored. Write u's
         troops, keeping the item.
      3. The cargo. **Without `maelstrom-cargo`**: for i = 0 to cargoCount (cargoCount + 1
         entries, one when it is 0): v = the byte TU+252+i (what was left there before J:
         "Notes"); read v's troops; if t is 10 or more: t = INT(t × (keep ÷ 10)) (the same chain),
         and write v's troops, keeping the item. **With the fix**: the same for v = the byte
         TU+262+i, i = 0 to cargoCount − 1, and nothing when cargoCount is 0.
   3. **Otherwise**, thrown out:
      1. cur = (59, 17). heading = 1 + INT(8 × RND) (RND; 8 × FAC; INT; 1 + FAC).
      2. Repeat: d = heading + (INT(3 × RND) − 1); if d < 1, d = 8; if d > 8, d = 1; look = the
         square in direction d of cur (not tested for the map's edge); the terrain of look; cur =
         look; until terrain is not 12.
      3. cur = slot j's square of side s. Remove (s, j) at cur with `call(3531)`. Place (s, j) at
         look. cur = look.

### 3. Interception (L68BC–L6BE3)

q = 0 (squares remembered), b = 0 (fleets listed for battle), joined = 0, base = SL + 180 × m.
Then for k = 0 to the byte TU+332+m (the limit read once; at least one pass; **k is the counter
the country lookup overwrites**: after a water test the loop goes on from that lookup's rows
covered, plus 1):

1. s = m; j = k. cur = slot j's square of side m. If cur.x is 255: next k.
2. **The unit** (L6923: the original reads it with USR; the stray read `interception`): a = (base
   + j) AND 65535. If a is $D000 or above: u = the state block's byte a. Below $D000 (only once a
   water test has overwritten base): if `ctx.strayRead` is given, u = `ctx.usrRead(a)` when
   `usrRead` is given, else `ctx.strayRead(a)`; if `strayRead` is not given, u = the intended
   unit, the byte SL + 180 × m + j, **even when `usrRead` is given** (here `strayRead` decides
   whether the original's read is made at all, and `usrRead` only replaces it as the reader: the
   exception to reading.md's rule, "Fixes and stray reads"). Then, after u is read, when a is below
   $D000 and both `strayRead` and `strayImpact` are given (never with `usrRead` alone):
   `strayImpact` with the text `J intercept (intended X, original Y)` and the value u ≠ the
   intended unit, X and Y each `fleet` when INT((the byte U6 + that unit) ÷ 3) is 2, else `no
   fleet` (X for the intended unit, Y for u).
3. Read u's type; if it is not 2: next k.
4. If q > 0 and cur is one of the remembered squares (the bytes TU+6+2i and TU+7+2i, i = 0 to q −
   1): next k (one battle a square).
5. The byte TU+252+b = u; b = b + 1. If q < 20: the bytes TU+6+2q = cur.x and TU+7+2q = cur.y, and
   q = q + 1.
6. The search from slot j at cur. If searchCount is 0: next k.
7. (bx, by) = cur; **from** = cur (the measuring point, below). s = o.
8. For h = 1 to searchCount (read once, here), each enemy (L6A89):
   1. j = the h-th slot of the search. cur = slot j's square of side o. **dist** = the distance
      from cur to **from** (not to (bx, by): from is the battle square only until a patrol reaches
      step 3.8.6). If dist is above 4: next h. Steps 3.8.3 to 3.8.6 use this dist; it is not
      worked out again.
   2. v = the byte SL + 180 × o + j; u = v. Read v's type; if it is not 2: next h.
   3. Read v's nation. If dist is above 1 and patrol is 0: next h.
   4. **Hemmed in?** Only when dist is above 1: look = cur; the zone test at look for side
      o; and only when it gives 1 (L58EA), all of this:
      1. beside = 0. For dd = 1 to 8: look = **with `patrol-hemmed`** the square in direction dd
         of cur; **without** it, the square in direction −14 of cur (the bytes TU+673 and
         TU+681: the same square each pass, (cur.x + 1, cur.y + 1) in the starting data); if look
         is off the map, next dd; list look; if n is 0 or listSide is o, next dd; for i = 0 to n
         − 1: w = the byte SL + 180 × listSide + (the byte UN+i); read w's type; beside = beside +
         [type = 2].
      2. u = v; j = the byte U7 + v.
      3. If beside > 0: next h.

      (beside is its own value: searchCount, the loop's limit, is not changed by it.)
   5. If dist is 1, **adjacent** (1 from **from**, which after a patrol of this search is that
      patrol's square, not the battle's): joined = 1; cur = slot j's square of side o; read v's
      targets (unused); the byte U8 + v = cur.x and the byte U9 + v = cur.y; centred at cur. Next h.
   6. Otherwise (dist 0, 2, 3 or 4), **a patrol sails up** (L5F24): cur = slot j's square of side
      o; **from = cur** (first, before anything else here, and kept whether or not water is
      found); cur = (bx, by); dir = the direction from cur towards from; water next to a square,
      with dir and wt = 0 (s is o). If not found: next h. Otherwise: joined = 1; cur = slot j's
      square of side o; read v's targets (tx, ty: unused, and not from); the byte U8 + v = cur.x
      and the byte U9 + v = cur.y; remove (o, j) at cur with `call(3531)`; cur = look; centred at
      cur; place (o, j) at look.

**The measuring point, an example.** The battle is at (48, 39); the search finds four Highlord
fleets in this order: 52 and 51 at (48, 42), 50 and 49 at (49, 42). Fleet 52: dist 3 from
(48, 39); a
patrol, it sails up to (48, 40), and from becomes (48, 42). Fleet 51: dist 0 from (48, 42), so
neither the patrol test (step 3.8.3) nor the hemmed test (step 3.8.4) applies, and it sails up
too (from stays (48, 42), its own square). Fleets 50 and 49: dist 1 from (48, 42), adjacent:
their U8 and U9 become (49, 42) and they stay where they are. The battle then has two enemy
fleets next to it, not four. A fleet at dist 0 always goes to step 3.8.6, on patrol or not.

**After the loop**, if joined is 0 (L6BE8): with a screen, `poke(9, 6)`; the moved marks cleared
(step 10.4); with a screen, `home()`, `call(3528)`; return 6.

The overwriting is the original's and kept, fix or no fix: a water test (step 3.8.6) sets base to
a number below 32 and k to a count of rows, so the slots after it read their unit from main
memory (step 3.2), and the loop skips or repeats slots from there (`docs/stray-reads.md`, "J:
interception"). The `interception` fix (core, a stray read) changes only step 3.2's read.

### 4. The next battle (L6BF7–L6CE9)

1. s = m. For i = 0 to b − 1 (at least one pass): if the byte TU+252+i is below 255, u = it, the
   byte TU+252+i = 255, and stop looking. If none was found: go to step 10.1. (The original stops
   its loop by setting the counter to 99 and then tests it for "below 90", which differs with b
   above 90: not in play, b is at most the moving side's fleets.)
2. Each of the 80 entries of NA+230 … NA+469 becomes: unit byte 255, loss bytes 0 and 0.
3. r = 0 (the round; kept through the battle). j = the byte U7 + u; cur = slot j's square of side
   m. If j is 255 or cur.x is 255: go to step 4.1.

### 5. A round: the fleets (L6CEE–L6F8C)

1. look = cur; list look. If n is 0: go to step 4.1 (no screen, no losses).
2. (bx, by) = cur. fm = 0. For i = 0 to n − 1: w = the byte SL + 180 × m + (the pages' byte $0880
   + i, read directly); u = w; read w's type; if it is 2: the byte TU+299+fm = w, fm = fm + 1. If
   fm is 0: go to step 4.1.
3. fo = 0. For d = 1 to 8: look = the square in direction d of cur; if off the map, next d; list
   look; if n is 0 or listSide is m, next d; for i = 0 to n − 1: w = the byte SL + 180 × o + (the
   byte UN+i); u = w; read w's type; if it is 2: the byte TU+6+fo = w, fo = fo + 1. If fo is 0: go
   to step 4.1.
4. With a screen: `poke(8, bx)`, `poke(9, by)`, `call(3534)`.
5. Sm = 1, So = 1, Nm = 0, No = 0. s = m. For i = 0 to fm − 1: the strength of the fleet at
   TU+299+i; Sm = Sm + str, stored (str into the FAC; Sm + FAC; stored); Nm = Nm + ships. Then s =
   o. If Nm is 0: go to step 4.1.
6. For i = 0 to fo − 1: the strength of the fleet at TU+6+i (for s = o); So = So + str, stored; No
   = No + ships. Then s = m. If No is 0: go to step 4.1.

The strengths' writes (fatigue, OP) are made for every fleet listed, even when the round then
goes to step 4.1. Sm, So, Nm, No, fm and fo are kept to the end of the battle (steps 6 to 9).

### 6. A round: the screen, the odds and the hits (L6F91–L71EB)

1. `say` with `COMBAT ROUND: ` followed by r + 1 in decimal (for example `COMBAT ROUND: 1`).
2. With a screen: `call(3549)`; `vtab(21)`, `htab(1)`; print `COMBAT ROUND: `; `num(r + 1)`;
   `cr()`; `vtab(22)`, `htab(1)`; print `FLEETS: `; the word m; print `:`; `num(Nm)`; print two
   spaces; the word o; print `:`; `num(No)`; `cr()`.
3. **The odds class.** If Sm > So × 4 (FAC = 4; So × FAC; stored: exact): class = 7. Otherwise
   (This step's products are stored, as the original stores them; only step 6.4's two
   comparisons are not.) ratio = **without `sea-odds`** 100 × INT(Sm ÷ So): FAC = So; Sm ÷ FAC; INT; 100 × FAC; stored;
   **with it** 100 × (Sm ÷ So): the same without the INT, stored. class = 1 + [ratio > 15] +
   [ratio > 30] + [ratio > 60] + [ratio > 139] + [ratio > 199] + [ratio > 299] (without the fix
   the ratio is 0, 100, 200, 300 or 400: class 1, 4, 6 or 7).
4. **The hits.** hitBase = INT(1 + Nm ÷ 10) (FAC = 10; Nm ÷ FAC; 1 + FAC; INT; stored: exact).
   1. more = 1 if Nm > No × (6 ÷ 5), else 0, where No × (6 ÷ 5) is FAC = 5; 6 ÷ FAC; No × FAC,
      **not stored**: Nm is compared with the FAC itself, under the FCOMP rule (`reading.md`,
      "What a comparison compares"; "FAC cases" below). It differs from comparing the stored
      product only when No is a multiple of 5 and Nm is exactly No × 6 ÷ 5: then more = 1.
   2. `rndKey`; **hitsO** (the hits the other side takes) = hitBase + [more = 1 and class < 6] +
      (class − 4) × [class > 4] + INT(2 × RND).
   3. more' = 1 if No > Nm × (6 ÷ 5) (the same chain with Nm, not stored: FCOMP), else 0. So
      more' = 1 also when Nm is a multiple of 5 and No is exactly Nm × 6 ÷ 5.
   4. baseM = hitBase **without `sea-hits`**; **with it** INT(1 + No ÷ 10) (the same chain with
      No).
   5. `rndKey`; **hitsM** (the hits the moving side takes) = baseM + [more' = 1 and class > 1] +
      (4 − class) × [class < 4] + INT(2 × RND).
   6. If hitsO ≥ No: hitsO = No and hitsM = INT(hitsO ÷ 2). Then, if hitsM ≥ Nm: hitsM = Nm and
      hitsO = INT(hitsM ÷ 2). Then hitsO = hitsO + 1 and hitsM = hitsM + 1.
   7. dealt = hitsO.

   **When the extra hit falls** (the case only the FCOMP rule gives): Nm exactly 6 ÷ 5 of No, No a
   multiple of 5 (12 against 10, 30 against 25). Then more = 1 and, in the odds classes 1 to 5,
   hitsO is one more than the stored comparison gave; in classes 6 and 7 it is not (the `class <
   6` test), so there nothing differs. Likewise No exactly 6 ÷ 5 of Nm, Nm a multiple of 5: more'
   = 1, and in the classes 2 to 7 hitsM is one more; in class 1 nothing differs. The rest of the
   round follows from the hits (steps 6 and 7). Nm and No are the ships left at the round's
   start, so it can fall in any round of a battle, as the ships fall. No other pair of counts
   differs: checked for No 1 to 300 and Nm 1 to 400 (the 60 pairs are exactly the multiples of 5
   with Nm = No × 6 ÷ 5).

### 7. A round: the losses (L71EE–L77A3)

Step 7.1 is the other side's losses, step 7.2 the moving side's; both use **the pick** and **a
side's losses** below.

**The pick** of side s from the list at address L with size entries (L71EE, L74F1): picks = 0;
repeat: `rndKey`; i = INT(size × RND) (RND; size × FAC; INT); w = the byte L + i; picks = picks +
1; if w is 255: **no fleet** when picks > 9 (this side takes no losses), else again; otherwise u =
w, j = the byte U7 + w, read all w's fields (slot j, side s: cur is its square); if type is not 2
or t is 0, again (with no test of picks); otherwise **picked**. (w is never 255 in play: entries 0
to size − 1 of the list are all this round's fleets; so "no fleet" is not known in play.)

**A side's losses**, given the hits variable H (hitsO in step 7.1, hitsM in step 7.2), the dealt
variable D (dealt in step 7.1; hitsM itself in step 7.2), the list li, the blanked rows, and the
ships count N it lowers (No in step 7.1, Nm in step 7.2). w is the picked fleet (u = w):

1. pct = INT(100 × (H ÷ t)): FAC = t; H ÷ FAC; 100 × FAC; INT; stored. before = t; t = t − H. If t
   < 1: D = before, t = 0, pct = 400. (Otherwise D is left as it is: in step 7.1 dealt is still
   hitsO from step 6.4.7; in step 7.2 D is H.)
2. N = N − D.
3. Write w's troops (the item lost when t is 0).
4. With a screen: the rows blanked; the name of w; if t > 0: print ` LOST `, then `num(D)`.
5. Add the loss D of w to list li.
6. sunk = 0. If t is 0: with a screen, print ` `, `inverse()`, print `ELIM`, `normal()`; then
   eliminate u on the map (its owner, slot j, cur); sunk = 1.
7. The cargo scan of w. If cargoCount is 0 (or cargoLast is 255): this side's losses end here,
   and parts 8 and 9 are skipped (no second scan, no `work`, no pause).
8. For i = 0 to cargoCount − 1 (cargoCount read once, here), each unit aboard: v = the byte
   TU+262+i; u = v; read all v's fields.
   - **Troops** (type below 2, or 8): lost = INT(t × (pct ÷ 300)): FAC = 300; pct ÷ FAC; t × FAC;
     INT; stored. before = t; t = t − lost; if t < 1 or sunk is 1: lost = before, t = 0. Write v's
     troops. With a screen: blank row 24; the name of v. Add the loss lost of v to list li. With a
     screen: if t > 0, print ` LOST `, `num(lost)`; if t is 0, print ` `, `inverse()`, print
     `ELIM`, `normal()`. If t is 0: the marks for v. (lost is a scratch value in step 7.1; in step
     7.2 it is kept in hitsM, which nothing reads afterwards.)
   - **Others** (leaders, wizards, …): `rndKey`; survive = [sunk = 0] and (100 × RND, stored) < 94
     + quality ÷ 2 (the draw is made even when sunk is 1; quality ÷ 2 is exact). If not survive:
     loss = t, t = 0; write v's troops; with a screen, blank row 24, the name of v, print `
     KILLED`; the marks for v; the pause; add the loss of v to list li.
   - If i + 1 < cargoCount: the pause.
9. The cargo scan of w again. If cargoCount is now 0: the byte U3 + w = nation + 32 × patrol
   (w's, from the scan). Then, whatever cargoCount is, the pause.

**7.1 The other side's** (L71EE–L74AD): s = 1 − the byte TU+1; the pick from L = TU+6 with size =
fo. If no fleet: go to step 7.2. Otherwise lastHit = cur; then the losses with H = hitsO, D =
dealt, li = 0, N = No, the rows blanked being row 23 alone.

**7.2 The moving side's** (L74B0–L77A3): s = the byte TU+1. If dealt < hitsO (dealt and hitsO are
as step 7.1 left them: dealt is the ships the other side's fleet had when it sank, else hitsO;
nothing in step 7.1's cargo changes either): hitsM = 1 + INT(hitsM × (dealt ÷ hitsO)): FAC = hitsO;
dealt ÷ FAC; hitsM × FAC; INT; 1 + FAC; stored. The pick from L = TU+299 with size = fm. If no
fleet: go to step 8.1. Otherwise the losses with H = hitsM, D = hitsM, li = 1, N = Nm, the rows
blanked being row 24, then row 23.

### 8. After a round (L77A6–L7B8C)

1. endKind = 0. If Nm is 0 or No is 0: go to step 9.1.
2. r = r + 1. `rndKey`; nextRoll = 10 × RND, stored. If r < 2, or r < 3 and nextRoll < 5: cur =
   (bx, by), go to step 5.1 (a new round). (The draw is made every time, whatever r is.)
3. endKind = 1. `rndKey`; fogRoll = 100 × RND, stored. With a screen: `call(3549)`, `vtab(21)`,
   `htab(1)`, `inverse()`.
4. If fogRoll < 10, **fog**: `say('FOG ROLLS IN. BATTLE OVER.')` (after step 8.3's screen
   actions); with a screen, print `FOG ROLLS IN. BATTLE OVER.` and end the line, the pause,
   `call(3549)`. Go to step 9.1.
5. endKind = 2; choice = 0; with a screen, `call(3549)` (the video stays inverse).
6. For p = 0, then 1, **each side's choice**:
   - **A computer side** (the byte UN+20+p is 1; L7965): choice = 0; s = the byte TU+1; `rndKey`;
     tenths = INT(7 + 6 × RND) (RND; 6 × FAC; 7 + FAC; INT); limit = So × (tenths ÷ 10): FAC = 10;
     tenths ÷ FAC; So × FAC; stored. If (the byte TU+1 is p and Sm < limit) or (the byte TU+1 is
     not p and Sm > limit): choice = 1.
   - **A human side** (L788C): with a screen, `inverse()`, `vtab(21)`, `htab(1)`, the word p,
     print ` PLAYER:` and end the line, `normal()`. The menu, starting at choice **as it is**: 0
     for p = 0; for p = 1, what side 0 ended with (its menu's answer, or the computer's
     decision). Option i drawn as `vtab(23)`, `htab(1 + 17 × i)`, print label i and end the line,
     `normal()`. Its wait: `{ kind: 'menu', title: 'HIGHLORD PLAYER'` for p = 0 or `'WHITESTONE
     PLAYER'` for p = 1, `options: ['CONTINUE BATTLE', 'WITHDRAW'], selected: choice, at: [bx,
     by], side: p }`.
   - The byte UN+10+p = choice.
7. hl = the byte UN+10, ws = the byte UN+11 (read back). If hl + ws is 2: go to step 9.1. If it is
   0: cur = (bx, by), go to step 5.1 (a new round).
8. p = hl (the side that stays: 1 when the Highlord withdrew, 0 when Whitestone did); choice = 0;
   with a screen, `call(3549)` (made for a computer too). If the byte UN+20+p is not 1, **a human
   chooses**: `say('ENEMY SHIPS WITHDRAWING FROM BATTLE')` (after that `call(3549)`); with a
   screen, `vtab(21)`, `htab(1)`, `inverse()`, print `ENEMY SHIPS WITHDRAWING FROM BATTLE` and end
   the line, `vtab(22)`, `htab(1)`, the word p, print ` PLAYER:` (not ended), `normal()`. The menu:
   option i drawn as `vtab(24)`, `htab(1 + 14 × i)`, print label 2 + i (not ended), `normal()`.
   Its wait: `{ kind: 'menu', title: 'HIGHLORD PLAYER'` or `'WHITESTONE PLAYER'` (for p),
   `options: ['PURSUE ENEMY', 'END BATTLE'], selected: choice, at: [bx, by], side: p }`. (A
   computer: choice stays 0, with no further screen action and no `say`.)
9. `rndKey`; pursueRoll = 100 × RND, stored (drawn whatever the choice). If choice is 1 or
   pursueRoll > 60: go to step 9.1. Otherwise cur = (bx, by), go to step 5.1 (a new round).

### 9. After a battle (L7B95–L80C6)

1. **withdrew.** If endKind is not 1: withdrew = 1 if (the byte UN+10 is 1 and the byte TU+1 is
   1) or (the byte UN+11 is 1 and the byte TU+1 is 0), else 0. **In fog withdrew is not set**: it
   keeps the value of the last battle of this run that set it (0 before any). (UN+10 and UN+11 are
   read even when no menu of this battle wrote them, with endKind 0: they then hold an earlier
   battle's choices, F's dragon orders from the last combat phase, or a slot written by a listing
   of 11 units: "Notes".)
2. If endKind is not 1 and withdrew is 0: for i = 0 to fm − 1: w = the byte TU+299+i; u = w;
   unless the byte U7 + w is 255: read w's OP; OP = INT(OP × (2 ÷ 3)): FAC = 3; 2 ÷ FAC; OP × FAC;
   INT; stored; the byte U2 + w = OP + (128 × onPatrol + 64 × moved).
3. s = o. For i = 0 to fo − 1, **each enemy fleet** (L7C8F):
   1. w = the byte TU+6+i; u = w; j = the byte U7 + w. If j is 255: next i.
   2. If withdrew is 1: its OP as in step 9.2.
   3. If withdrew is 1 or endKind is 1: read w's nation; the byte U3 + w = nation + 128 ×
      carrying (its patrol cleared).
   4. cur = slot j's square of side o; read w's targets (tx, ty).
   5. **Only if cur is (tx, ty)** (it fought where it stood), all of this: read all w's fields
      (slot j, side o); the retreat (below); (tx, ty) = look; if rt > 7, next i (it stays, and
      step 9.3.6 is skipped). A fleet whose square is not (tx, ty) skips this part and keeps its
      own (tx, ty).
   6. cur = slot j's square of side o; centred at cur; remove (o, j) at cur with `call(3531)`;
      place (o, j) at (tx, ty).
4. **The losses screens** (L7DE6–L80A6), first for side 1 − the byte TU+1 with list 0, then for
   side the byte TU+1 with list 1:
   1. The frame; the heading for the side. shown = 0.
   2. For e = 0 to 39: v = the unit byte of entry e; if it is 255, stop (e is then left at 41;
      a loop that runs to its end leaves it at 40). loss = 256 × its second byte + its third. u = v; read all
      v's fields (t). row = 5 + e, or 5 + e − 16 when e > 15. shown = 1. With a screen:
      `vtab(row)`, `htab(3)`, the name of v, print ` `; then if loss is 0, print `NO LOSSES`; else
      if t > 0, print `LOST `, `num(loss)`, print two spaces; else `inverse()`, print `ELIM`,
      `normal()`. If e is 15: PRESS SPACE; shown = 0; if the unit byte of entry 16 is below 255:
      the frame, the heading.
   3. If shown is 1: PRESS SPACE.

   So 16 entries a screen and one wait a screen. Entries 32 on would go on below row 20 with no
   wait (not known in play; the remake's `vtab` throws at row 25).
5. With a screen: `home()`, `call(3528)`. cur = lastHit (set by this battle's last step 7.1 that
   picked a fleet; as "no fleet" is not known in play, always this battle's). The map screen
   afresh at cur. Go to step 4.1.

**The retreat** (L6020), for fleet w at slot j of side o (s is o), away from (bx, by); rt (the
original's V9244) is its own count of tries, read by step 9.3.5:

1. cur = slot j's square; from = cur; cur = (bx, by); dir = the direction from cur towards from;
   cur = slot j's square again. best = dir; rt = 0; d = dir; phase = 1.
2. **Phase 1** (L6059): look = the square in direction d of cur. If it is on the map, list look,
   and unless n > 9 or (n > 0 and listSide is not o), do the water test of look; if ok is 1: cur =
   look, phase = 2, rt = 0, best = d, and go on at once to part 3 (phase 2) with the same d. In
   every other case go to part 4.
3. **Phase 2** (L60C8): look = the square in direction d of cur (one square further on); the same
   tests; if they pass: cur = look, and water next to a square entered at "L5FD0" with wt = 0 (it
   lists and tests look again, which passes: found). **The retreat ends** at look, two squares
   from where the fleet stood. In every other case go to part 4.
4. (L613C) rt = rt + 1; if rt > 7: the retreat ends with **no square** (rt is 8). Otherwise d =
   best + INT((rt + 1) ÷ 2) × (2 × (rt modulo 2) − 1) (best +1, −1, +2, −2, +3, −3, +4), brought
   into the range as "Directions past 8" says, and back to the part of the phase J is in (part 2
   or part 3).

So a fleet that finds one square back but not a second one from there stays where it is.

### 10. The end (L8261–L83DD)

1. With a screen: `call(3549)`. choice = 0.
2. If the byte UN+20+m is 1: with a screen, `poke(9, 6)`; the moved marks cleared (step 10.4);
   with a screen, `home()`, `call(3528)`; return 6.
3. The menu: option i drawn as `vtab(21)`, `htab(1 + 8 × i)`, print label 4 + i (not ended),
   `normal()`. Its wait: `{ kind: 'menu', title: 'NAVAL COMBAT OVER', options: ['COMBAT',
   'MOVE'], selected: choice, side: m }`. Then, with a screen, `poke(9, 6 − 2 × choice)`. If
   choice is 1: with a screen, `home()`, `call(3528)`; return 4. Otherwise: the moved marks
   cleared (step 10.4); with a screen, `home()`, `call(3528)`; return 6.
4. **The moved marks cleared** (L8354): for u = 0 to 254, if the byte U7 + u is below 255 (a unit
   on the map): read u's OP; the byte U2 + u = OP + 128 × onPatrol (bit 6 cleared). Units aboard
   and off the map keep theirs.

## Headless

Without a screen J does all of the above but the screen actions, the pauses and the menus'
drawings. In place of each frame it sets $FCA7 to 39 with `drawBox` (step 9.4: two or more a
battle). Everything else is the same: the DATA and the pages, the state writes, the draws and
their `rndKey` calls, the calls to the map routines and the pages' fills, the `say` calls, the
waits (the same, in the same order) and the returns. Nothing is written into main memory.

## Calls to the foundations

`mapRoutines` (`src/rules/map/routines.ts`; every routine but `pages` with `ctx.state` and
`ctx.tables`): `pages`, `unitsInSquare`, `zoneOfControl`, `searchUnits`, `placeUnit`,
`removeUnit`; `tileCode` (`context.ts`) for every terrain; with a screen, the map display's
`changedSquare` (`ctx.screen.map`), and `call(3534)`, `call(3531)` and `call(3492)` for the
centring, the square and the cursor. In order, in their places above:

1. Step 1.1: `pages(ctx.strayRead)`, after the DATA.
2. Each listing ("Listing a square"): `unitsInSquare(look.x AND 255, look.y AND 255)`, then the
   pages' `square`; J reads the pages' bytes $0880 + i and $0800 directly (step 5.2 too).
3. Each zone test (step 3.8.4, J's only one): `zoneOfControl(o, look.x, look.y)`, then the pages'
   `zoc`; J reads `total` from the result.
4. Each search (step 3.6): `searchUnits` with the eleven fields of "The search", then the pages'
   `search`; J reads searchCount and the slots with the pages' `read` (2304, 2304 + h).
5. Each removal and placing ("Placing and removing"): `removeUnit(q, j)` or `placeUnit(q, j, x,
   y)` first, with or without a screen; then the pokes and `changedSquare` with a screen: the
   Maelstrom's throw-out (remove, place), each patrol sailing up (remove, place), each fleet sunk
   (remove, without `call(3531)`), each enemy fleet going back (remove, place).
6. Every terrain: `tileCode(ctx.state, x, y)` with the square as it is.

**No POKE is made for the routines themselves**: no $08, $09, 800 or 837 around listing, the
terrain and the zone of control, no page-3 bytes around the search (a difference from the
original, listed at the end). The pokes of $08 and $09 J makes are those of the display calls.

## The draws

Every draw is `ctx.rnd()`, the same with or without a screen, each preceded by `ctx.rndKey` when it
is given: `rndKey('maelstrom', the byte TU, the byte TU+1, u)` in the roll of step 2.8 (u the
fleet), and `rndKey('naval', the byte TU, the byte TU+1, bx, by)` for every other draw (all in
battles, after step 5.2 set (bx, by)). No polls. In order:

1. **The Maelstrom** (step 2), for each fleet that suffers it, in slot order, side 0 first: the
   roll; then for 40–59 the keep; for 60 or more the heading, then one draw for each step of the
   drift.
2. **Each round** (steps 6 to 8): hitsO's, then hitsM's; the other side's pick (one a try); one
   for each unit aboard its hit fleet that is not troops (type not below 2 and not 8); the moving
   side's pick (one a try); the same for its cargo; then, unless a side's ships are all gone, the
   next round's (nextRoll); then, when no round follows by it, the fog's; then, unless it was fog,
   one for each computer side (side 0 first); then, when exactly one side withdrew, the
   pursuit's.

Nothing else in J draws. The waits draw nothing (a difference from the original, listed at the
end).

## The fixes

Each site asks `fixed(ctx, id)`.

- **`maelstrom-cargo`** (core; off in `LEGACY_FIXES`), step 2.8.2: off (the original), the units
  at TU+252 … TU+252+cargoCount, cargoCount + 1 entries whatever cargoCount is, an entry of 255
  reaching unit 0's U1 and U2 ("A unit's fields"); on, the fleet's own cargo just listed at TU+262
  …, cargoCount entries.
- **`patrol-hemmed`** (rules), step 3.8.4: off, the same square eight times (the bytes TU+673 and
  TU+681: the square south-east of the patrol in the starting data); on, the eight squares around
  it.
- **`sea-odds`** (rules), step 6.3: off, 100 × INT(Sm ÷ So); on, 100 × (Sm ÷ So), all seven
  classes possible.
- **`sea-hits`** (rules), step 6.4.4: off, hitsM's base is INT(1 + Nm ÷ 10), the moving side's own
  ships; on, INT(1 + No ÷ 10).

`fixed` answers no with `ctx.originalBugs` (the tests that follow the original). Each fix's own
test is in `src/engine/rules/fixes.test.ts`.

**Stray reads.** `interception` (core, a stray read): step 3.2, both ways, with the `strayImpact`
report. `drawf-pages`: J makes its pages with `ctx.strayRead`, but reads no byte of them before
writing it (each read follows the fill it reads), so with the core fixes on or off it reads the
same. `off-map`: J's terrain reads are of squares on the map but for the Maelstrom's drift (not
tested for the edge, and never reaching it in play), whose `tileCode` reads through the state
block's own `stray` hook (`docs/rules/reading.md`, "The tile code").

## Pauses

With a screen only:

- the cargo scan's `work(3500000)`, at every cargo scan: one in the Maelstrom's damage, and one or
  two for each side's hit fleet in each round (two when it carried anything);
- the pause (`normal()`, `delay(1000 + 500 × UN+30)`, kind `'compiled'`): in the fog, after each
  unit killed aboard, between the units aboard, and after each hit fleet's cargo (step 7's part 9).

No `mark`.

## Where the remake throws

- Without `ctx.files`, at the first resumption (above).
- `vtab` at row 25 or more: a losses list of more than 36 entries (step 9.4), not known in play.
- Nothing else in play: every POKE J makes is of a byte (U5 at most 249, U1 at most 255, the
  leader's status at most 69, the losses' bytes below 256), and every read of the state block is
  a `peek` of a state address, or `tileCode`'s `memory`.

## What J leaves

**The state block:**

| Bytes | What | Read by |
|---|---|---|
| UN+0 … UN+10 | the slots of the squares last listed (scratch) | nothing (F sets UN+10 … afresh) |
| UN+10, UN+11 | the last withdrawal choices (step 8.6) | J's step 9.1 in a later battle; F sets them afresh |
| UN+29 | 0 (step 1.3) | H, for its attack again (`docs/rules/combat.md`) |
| TU+6 … | the remembered squares (step 3), then each round's enemy fleets | F sets them afresh |
| TU+252 … | the moving fleets to fight, each 255 once taken (TU+262 … overlaps it from its entry 10) | F sets it afresh |
| TU+262 … | the last cargo list | F |
| TU+299 … | the last round's moving fleets | F sets it afresh |
| NA+230 … NA+469 | the last battle's losses lists | nothing |
| the unit arrays | ships and troops (U0, U1, items lost); U2 (OP; the moved marks cleared at step 10.4); U3 (patrols and carrying bits cleared); U5 (fatigue); U7 and SL (255 for fleets sunk); U8, U9 (the joined fleets' squares; 63 for units lost) | F, D and every later module |
| UD …, the map's occupied bits | fleets moved, placed and removed | every later module |
| TU+508 … | dead leaders (status 6) | the modules that read a leader's status |
| $FCA7 | headless, 39 (each frame); with a screen, the last box's (39) | |

**Main memory, with a screen:** the screen cleared (the last `home()` and `call(3528)`); $09 = 6
or 4 (the last `poke(9, …)`; nothing writes $09 after it); $08 from the last display call; 0, 44
and 45 from the last word printed; 901–905 from the last box; 3225, 801, 798, 837 and 843 (the map
screen afresh); 235 and 251 from the last place or removal, and the map display's own bytes
(`map-display.md`, "What the display writes"); the cursor; INVFLG normal.

## What J says

With or without a screen, each at the place given:

- `COMBAT ROUND: ` followed by the round's number in decimal: step 6.1, before step 6.2's screen
  actions;
- `FOG ROLLS IN. BATTLE OVER.`: step 8.4, after step 8.3's screen actions and before its own
  print;
- `ENEMY SHIPS WITHDRAWING FROM BATTLE`: step 8.8, only when a human chooses, after that step's
  `call(3549)` and before its `vtab(21)`.

## The waits, in order

No wait has a poll. Their fields, in this order:

| Wait | Fields | Where |
|---|---|---|
| ENTER MAELSTROM? | `kind: 'menu'`, `title: 'ENTER MAELSTROM?'`, `options: ['NO', 'YES']`, `selected`, `side` (the fleet's side) | step 2.6, each fleet of a human side not moving that lies next to the Maelstrom |
| a side's choice | `kind: 'menu'`, `title: 'HIGHLORD PLAYER'` or `'WHITESTONE PLAYER'`, `options: ['CONTINUE BATTLE', 'WITHDRAW']`, `selected`, `at: [bx, by]`, `side` | step 8.6, each human side, the Highlord first |
| the pursuit | `kind: 'menu'`, the same titles, `options: ['PURSUE ENEMY', 'END BATTLE']`, `selected`, `at: [bx, by]`, `side` | step 8.8, the human side that stayed |
| the losses | `kind: 'space'`, `screen: 'naval losses'` | step 9.4, one a screen of 16 entries: the other side's, then the moving side's |
| the end | `kind: 'menu'`, `title: 'NAVAL COMBAT OVER'`, `options: ['COMBAT', 'MOVE']`, `selected`, `side: m` | step 10.3, a human moving side, after the battles (none when no fleet joined) |

The menus' keys are "The two-item menus"; the losses' wait takes space only. No `unit`,
`animate`, `prompt` or `playOn` anywhere. The options of the last three menus are the DATA's
labels ("J's DATA"); ENTER MAELSTROM?'s are the remake's literals (the screen shows the words
6 and 7).

## FAC cases

Each checked with `fac.ts` (the first also with the ROM's own compare, FCOMP at $EBB2, run in
`tools/cpu6502.mjs`). Each evaluation is given as reading.md gives a chain: the right operand into
the FAC first, then each left operand with its operation.

| Formula | Where | Evaluation | Example |
|---|---|---|---|
| Nm > No × (6 ÷ 5) | 6.4.1, 6.4.3 | FAC = 5; 6 ÷ FAC; No × FAC; **not stored**: compared as it is, by FCOMP | No 25, Nm 30: the FAC holds 29.99999999… (its mantissa $EF $FF $FF $FF, its rounding byte $D8: below 30 by less than the last place), which a store would round to 30; FCOMP compares the first three mantissa bytes as they are, the rounding would carry, so 30 is above the FAC: more = 1, an extra hit for the side with 25 (in the odds classes 1 to 5). No 5, Nm 6 and No 10, Nm 12 are the same. Comparing the stored product, 30 is not above 30, and neither is JavaScript's 25 × (6 ÷ 5) = 30. Every No a multiple of 5 with Nm = No × 6 ÷ 5 (the original's rule) |
| INT(100 × (H ÷ t)) | 7, part 1 | FAC = t; H ÷ FAC; 100 × FAC; INT | H 1, t 5: 19 (JavaScript 20); H 2, t 10: 19 |
| INT(t × (pct ÷ 300)) | 7, part 8 | FAC = 300; pct ÷ FAC; t × FAC; INT | pct 50, t 12: 1 (JavaScript 2) |
| INT(t × (keep ÷ 10)) | 2.8.2 | FAC = 10; keep ÷ FAC; t × FAC; INT | t 10, keep 7: 6 (JavaScript 7); t 5, keep 6: 2 (3) |
| INT(OP × (2 ÷ 3)) | 9.2, 9.3.2 | FAC = 3; 2 ÷ FAC; OP × FAC; INT | OP 3: 1 (JavaScript 2); every multiple of 3 comes out one lower |
| 1 + INT(hitsM × (dealt ÷ hitsO)) | 7.2 | FAC = hitsO; dealt ÷ FAC; hitsM × FAC; INT; 1 + FAC | hitsM 3, dealt 1, hitsO 3: 1 (JavaScript 2) |
| str = t × ((55 + (15 × quality − fatigue ÷ 2)) ÷ 100) | the strength, parts 2–3 | two stores, as given | t 1, quality 0, fatigue 0: 0.5500000000465661 (JavaScript 0.55); fatigue 1: 0.5449999999254942 |
| Sm + str, So + str | 5.5, 5.6 | FAC = str; the sum + FAC; stored each time | rounded at each addition |
| 100 × (Sm ÷ So) (`sea-odds`) | 6.3 | FAC = So; Sm ÷ FAC; 100 × FAC; stored | Sm 2, So 13: 15.384615384042263 (JavaScript 15.384615384615385) |
| So × (tenths ÷ 10) | 8.6 | FAC = 10; tenths ÷ FAC; So × FAC; stored | So 3, tenths 9: 2.7000000001862645 (JavaScript 2.7) |
| 100 × RND, 10 × RND, stored | 2.8, 7, 8 | RND drawn into the FAC; 100 (or 10) × FAC; stored, then compared with 40, 60, 10, 60, 5 or 94 + quality ÷ 2 | no RND value gives a different answer from JavaScript's at these thresholds (the products nearest each whole-number threshold lie more than half a unit of the last place from it), but the value is stored, as the rule is |
| INT(5 + 4 × RND), INT(7 + 6 × RND), 1 + INT(8 × RND), INT(3 × RND), INT(2 × RND), INT(size × RND) | 2.8, 6.4, 7, 8.6 | exact either way: the FAC holds the product exactly | |

Every other formula of J is whole numbers (the fields, the caps, the counts, OP less 5 or 2,
INT(1 + N ÷ 10)), exact either way.

## Notes

- **TU+252 at the Maelstrom.** Without its fix, the Maelstrom's damage reads TU+252 … before step
  3 writes it in this run: what F (its lists) or an earlier J left there.
- **TU+252 and TU+262 overlap.** The moving fleets' list (step 3) runs into the cargo lists from
  its entry 10; with more than 10 moving fleets listed, a cargo scan in a battle overwrites
  entries not yet taken, and step 4.1 then takes those units for battles (a unit aboard has no
  square, so it is passed over at step 4.3, after the losses lists were cleared).
- **UN+10 and UN+11** are also the last two bytes a listing can write: a square listed with 11
  units puts its 11th slot in UN+10.
- **The squares a fleet is put on** need no free sea for the drift (step 2.8.3: the first square
  that is not Maelstrom, land or occupied as it may be); the patrol's and the retreat's allow up to
  9 units of the fleet's own side.
- **Directions 9–11** (water next to a square, the retreat) read past the table; in the starting
  data they are (−1, 3), (−1, 2) and (0, 1).
- The remake is checked against the original in the emulator: `src/rewrite/naval.original.test.ts`,
  with fleets planted by `naval-fuzz.ts`, plays turn 8 and fuzz cases key by key, comparing the
  state block and the hi-res screen; cases cut short by the interception's stray read of zero
  page are skipped.
- Code of the original that can never run (L5053, L52F9, L5755, L63C7, L81A5, and the key
  reader's cursor moves at L5ADD) is not reproduced.

## Where the remake differs from the original

- No draws at the waits; the pauses' counts and the cargo scan's `work`; the variables and
  DRAW.F's working bytes are not in main memory.
- (a) The original's POKEs of $08 and $09 (and 800 and 837) around listing a square, the terrain
  and the zone of control, of page 3 around the search, and its reads of 841 and the result
  pages, none of which the remake makes; (b) its `CALL 3549` before the interception (L68D4).
- Not differences: the original's comparisons Nm > No × (6 ÷ 5) and No > Nm × (6 ÷ 5), made
  against the FAC unrounded (step 6.4); its reading of TU+298 (always 0) to decide whether its
  key loops wait; its loops clear the keyboard strobe (the UI's business); its key reader leaves
  RND in a variable J reads no more; the order of its POKEs before CALL 3474 at L80C9 (235, 8, 9,
  251), all made before the call.
