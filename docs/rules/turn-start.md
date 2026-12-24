# The start of a turn (module Q)

Module Q starts each turn: compiled BASIC on the game disk (file `Q`, loaded at $4000), run
after the last phase of a turn (and after the opening menu, for turn 1). It moves the turn
counter on, sets the starting strengths on turn 1, and on later turns clears the units' "moved"
flags, works out which nations fall (removing their units), tidies the cargo flags, and makes
Silvanesti's forces desert; then it checks for an instant victory or the end of the war, and
chooses the turn's two news events, which P shows. It waits for no key.

This doc states what module Q does (`startTurn`): the state block, the screen and main memory,
the RND draws, and the return. It follows the original's code, except where "Where the remake
differs from the original", near the end, says otherwise. It follows `docs/rules/reading.md` and
does not repeat it. Citations are Q's addresses (`L` and the address).

## Start and end

- **Module number:** 17 (`Module.NextTurn`). A `ModuleStart`.
- **`entry`:** ignored (`fromMap` and `afterNews` are never read).
- **Returns:** 16 (`Module.Messages`, P), always. No other value. Q never yields: it runs from
  its first resumption to its return, with no wait.
- **$09:** with a screen, the last screen action is `poke(9, 16)` (below, "The end"). Headless,
  nothing. ($09 is also poked, with a screen, for each unit taken off the map: below, "Taking a
  unit off the map".)
- **The loaders' bytes:** Q writes the state block's UN (the news picture's number: P's picture
  file is P followed by it) and UN+1 (the desertion flag) at its end. It does not write main
  memory 880.

## The context

- **`files`** (required): Q reads its own DATA from `ctx.files('Q')` with `compiledData(file)`
  (the default base, $4000), **at its first resumption, before anything else** (before any
  screen action, write or draw), with or without a screen. Without `ctx.files` the module throws
  there, having done nothing (any error will do).
- **`usrRead`, `strayRead`** (optional): the stray read L5D5A (below, "The western Highlord
  armies").
- **`strayImpact`** (optional, tests): called once at that site, as given below.
- Nothing else: no `fixes` (Q has no fix ids and asks `fixed` nowhere), no `originalBugs`, no
  `say`, no `rndKey`, no `saveDisk`, no `playOn`.

## Q's DATA

`compiledData(ctx.files('Q'))` gives 101 items. Q reads the first 100 (the 101st is an empty
text after the last comma, never read). All are plain decimal numerals (digits only), each the
number `Number` gives for its text, 0–255. **Item i is written to the state block at NA + i**
(NA = $E485, over the start of NAT.DAT, which the loader puts back before P), for i from 0 to
99, in order:

- items 2n and 2n + 1 (n = 0–24): nation n's **capital**, column and row (NA + 2n, NA + 2n + 1);
- items 50 + 2n and 51 + 2n: nation n's **first and last unit** (NA + 50 + 2n, NA + 51 + 2n).

| Nation n | Capital (items 2n, 2n + 1) | Units (items 50 + 2n, 51 + 2n) |
|---|---|---|
| 0 | 39, 30 | 53, 59 |
| 1 (Caergoth) | 21, 27 | 75, 79 |
| 2 | 56, 26 | 119, 122 |
| 3 (Gunthar) | 3, 24 | 191, 197 |
| 4 | 18, 17 | 185, 190 |
| 5 | 26, 23 | 92, 96 |
| 6 | 47, 18 | 60, 64 |
| 7 | 44, 26 | 167, 172 |
| 8 | 65, 15 | 45, 48 |
| 9 | 30, 24 | 173, 178 |
| 10 | 58, 17 | 69, 74 |
| 11 | 66, 10 | 37, 40 |
| 12 (Neraka) | 41, 21 | 0, 28 |
| 13 | 46, 6 | 141, 146 |
| 14 (N. Ergoth) | 13, 19 | 85, 89 |
| 15 | 25, 12 | 132, 136 |
| 16 | 23, 34 | 111, 118 |
| 17 | 39, 24 | 149, 151 |
| 18 (Silvanesti) | 48, 38 | 97, 110 |
| 19 (Solanthus) | 27, 20 | 80, 84 |
| 20 | 25, 43 | 179, 184 |
| 21 | 24, 38 | 156, 159 |
| 22 | 34, 17 | 160, 166 |
| 23 | 28, 16 | 65, 68 |
| 24 | 41, 27 | 123, 131 |

Below, "nation n's capital" and "nation n's units" mean these bytes **as read back from the
state block** (NA + 2n and so on) at the moment they are used, not the DATA items themselves (no
step of Q writes them in between, so the values are the table's).

## Terms

- **The turn**: the byte TU plus 1, worked out once at the start (step 2); "turn" below is that
  number throughout.
- **A unit's fields** (`docs/state-layout.md`; unit array k is at MG + 255 × k, so "array k of
  u" is the byte MG + 255 × k + u; a u of 255 reads array k + 1's unit 0, and is used that way):
  - troops = array 0 of u + 256 × INT(a1 ÷ 128), with a1 = array 1 of u; the low part
    a1 − 128 × INT(a1 ÷ 128) gives quality = INT(low ÷ 15) and item = low − 15 × quality;
  - from a3 = array 3 of u: carrying = INT(a3 ÷ 128); rest = a3 − 128 × carrying; patrol =
    INT(rest ÷ 32); the unit's nation = rest − 32 × patrol;
  - from a6 = array 6 of u: type = INT(a6 ÷ 3); owner = a6 − 3 × type;
  - the slot = array 7 of u; array 8 of u is a cargo unit's transport.
- **A nation's status** (L530F): v = the byte TU+607+n; status = INT(v ÷ 50); its low part =
  v − 50 × status. (0 allied to the Highlord, 1 to Whitestone, 2 neutral, 3 conquered by
  Whitestone, 4 by the Highlord.)
- **A slot's square**: the bytes UD + 4 × (slot + 180 × side) (the column) and the next (the
  row), UD = $E7B8.
- **Listing a square** (L5046): `unitsInSquare(x, y)`; then for each entry i of the result (from
  0, in order), the entry's slot is written to the state block at UN + i. **Every entry is
  written, whatever the count** (no clamp: 33 or more would run into TU, as in the original; the
  squares Q lists hold one stack each, far fewer in play). Nothing is written after the last (no
  255). The **count** is the result's length; the **first side** is entry
  0's side (used only when the count is above 0).
- **Checking a square** for a nation (L4F6E), with the nation's status as found at its check:
  list the square; the square is **safe** if the count is 0, or if the first side equals the
  status; otherwise it is **taken**. (The Highlord's units are listed first, so a square with
  any Highlord unit has first side 0.)
- **"A new draw, stored as r"**: one call of `ctx.rnd()`, put into the FAC, multiplied by 100
  (the left operand), and stored (rounded): with `fac.ts`, `fac(ctx.rnd())`, `mul(100)`, `st()`.
  r then names that stored value: **every "r" after it in the same step is the same value, not
  another draw**, however many comparisons use it. Each comparison of r is of the stored value
  against a whole number, exact.
- **D(n)**: one call of `ctx.rnd()`, put into the FAC, multiplied by n (the left operand), then
  INT of the FAC, unrounded (no store before the INT): `fac(ctx.rnd())`, `mul(n)`, `int()`, then
  `st()`. A whole number from 0 to n − 1. Each mention of D(n) is one draw.
- **The winter pick**: one call of `ctx.rnd()` into the FAC, multiplied by 10, stored
  (`fac(ctx.rnd())`, `mul(10)`, `st()`); the event is 44 if that stored value is greater than 5,
  else 43. One draw.

All other arithmetic in Q is on small whole numbers and needs no FAC, except the starting
strength (step 4).

## What Q does, in order

### 1. The start (L4D02, L7BEE)

1. Read the DATA and write items 0–99 to NA + 0 … NA + 99 (above).
2. With a screen: `poke(32, 0)`, `poke(33, 40)`, `poke(34, 0)`, `poke(35, 24)` (the text window
   the whole screen), `call(3528)`.

### 2. The turn (L5EAF)

1. The deserted flag = 0.
2. turn = the byte TU + 1; write turn to TU.
3. Write 255 to TU+6 … TU+25 (the turn's conquest list, emptied).
4. If turn is 1: go to step 4 (the starting strengths). Otherwise step 3.

### 3. Turns after the first

1. The conquered count = 0.
2. **The PLEASE WAIT screen** (below, "Screens").
3. **The "moved" flags** (L5F1D): for each unit u from 0 to 254, clear bit 6 of array 2 of u
   (the "moved" bit), keeping bit 7 (on patrol) and bits 0–5 (the OP). (As the original works
   it out: onPatrol = INT(a2 ÷ 128), OP = (a2 − 128 × onPatrol) modulo 64, and it writes OP +
   128 × onPatrol.)
4. **The conquest checks** (L5F5A): for each nation n from 0 to 24, in order, the check below.
5. **The cargo flags** (L7886), if the conquered count is above 0.
6. **Silvanesti's desertion** (L7A67).
7. Go to step 5 (the news).

#### The conquest check of nation n

1. If n is 10: nothing (the next nation).
2. Read nation n's status (and its low part). If the status is above 1: nothing.
3. firstUnit = the byte NA + 50 + 2n, lastUnit = the byte NA + 51 + 2n (read now).
4. Check nation n's capital (the bytes NA + 2n, NA + 2n + 1). If safe: nothing more.
5. The extra places, by nation:
   - **12 (Neraka):** check (40, 18). If safe: nothing more. If taken: conquered.
   - **18 (Silvanesti):** check (43, 37); if safe, nothing more. Then (47, 41); if safe, nothing
     more. Then (49, 41); if safe, nothing more. Otherwise conquered.
   - **1, 3, 14, 19 (the Knight countries):** count the taken squares among six checks, in this
     order: (25, 21), (25, 15) (the Clerist Tower), then the capitals of nations 1, 3, 14 and 19
     (each capital's square from that nation's NA bytes). **All six are checked with nation n's
     status** (the one read in step 2), not the other nations' own; all six are checked, whatever
     the earlier ones gave. If the count is above 5 (all six taken): conquered; otherwise nothing
     more. **(manual)**
   - **Any other nation:** conquered (the capital alone counts).
6. **Conquered** (L610B):
   1. Write n to TU + 6 + the conquered count; the conquered count + 1. (With more than 20
      nations in one turn the list would run past TU+25 into TU+26 and on; nothing stops it.)
   2. Write low + 50 × (status + 3) to TU+607+n (status 0 becomes 3, conquered by Whitestone;
      1 becomes 4, by the Highlord).
   3. For i = 0 and 1: a = TU + 458 + 2n + i; write (the byte at a modulo 10) + 10 to a: the
      byte's own remainder by 10 (its last decimal digit), plus 10, whatever its tens were.
      (TU+458 … is a table of ratings, a byte each, read through one routine, L5343: nation n's
      two at TU+458 + 2n, leader u's at TU+508 + (u − 219), the champions' from TU+544; a last
      digit plus 10 is how Q marks a fallen nation's entries and its leaders' gone.
      `docs/state-layout.md` does not list the table; Q only rewrites these bytes as given.)
   4. For each unit u from firstUnit to lastUnit (a FOR loop: at least one pass), the procedure
      "A conquered nation's unit" (below).
   5. If n is 19 (Solanthus): the same procedure for units 200, 201 and 202 (the Clerist Tower's
      knights).
   6. For each leader u from 219 to 254: read its nation (array 3 of u, as above). If it is n:
      the whole procedure "A conquered nation's unit" (below), then, **whether or not that
      procedure ended early** (a fleet, no slot, no troops, owner above 1, off the map), a =
      TU + 458 + 50 + (u − 219); write (the byte at a modulo 10) + 10 to a. Other leaders:
      nothing.

So the nations are conquered in order of n, and a conquest's removals come before the next
nation's checks (a Knight country's units removed can leave a square safe for the next one).

#### A conquered nation's unit (L5B74)

For unit u, with the conquered nation's status S (from step 2 of its check):

1. Read its type and owner. If the type is 2 (a fleet): nothing (fleets are kept).
2. Read its troops (with quality and item), **before** the writes below.
3. Write 0 to array 0, array 1 and array 2 of u.
4. If its slot (array 7 of u) is 255, or the troops read in 2 were 0: done.
5. Read its owner again. If the owner is above 1: done.
6. If the column of the slot's square **for the owner's side** (UD + 4 × (slot + 180 × owner))
   is 255: done.
7. **Taking a unit off the map**, below. Then write 255 to array 7 of u.

#### Taking a unit off the map (CALL 3474)

1. Read the column and row of the slot's square **for side S** (UD + 4 × (slot + 180 × S) and
   the next byte): x0, y0.
2. `removeUnit(S, slot)` (it writes the state block: the entry and maybe the square's occupied
   flag, `docs/rules/map-routines.md`).
3. With a screen, as screen actions in this order: `poke(8, col)` and `poke(9, row)`, with col and
   row the column and row of the slot's square **for the owner's side**, read now (after the
   removal: so when the owner is S, which it always is in play, both are 255); `poke(251, S)`;
   `poke(235, slot)`; the display's `changedSquare(x0, y0)`.

The remake takes the side of 1 and 2 from the nation's status S, where the original reads the
square from the owner's side (step 6's entry) and passes S only in 251; the two are the same
whenever the owner is S, so the difference cannot be seen in play. It uses S for 1 and 2, and the
owner's side for 3's pokes.

Headless, only 1 and 2. The square is redrawn only if it lies in the map window
(`docs/rules/map-display.md`); the window is wherever the last module left it, over the PLEASE
WAIT screen (a difference from the original: below).

#### The cargo flags (L7886)

Only when the conquered count is above 0.

1. For each of the ranges 41 to 44, 49 to 52, 69 to 74, 90 to 91, 103 to 106, 137 to 140, 152 to 155
   and 198 to 199 (both ends included), in that order, and each unit u in it: read its nation and
   patrol (array 3); write nation + 32 × patrol to array 3 of u (its carrying bit cleared).
2. Then for each unit u from 0 to 254 (L796D):
   1. Read its carrying bit, patrol and nation (array 3). If not carrying: next.
   2. Read its type and owner. If the owner is 2: next. If the type is 2–6: next.
   3. Read its troops; t = array 8 of u (its transport).
   4. If the troops are 0: write 255 to array 8 of u and the nation (alone: the carrying and
      patrol bits cleared) to array 3 of u; next.
   5. Otherwise read t's type and troops. If t's type is 2 and its troops are above 0: read t's
      nation and patrol (array 3 of t) and write nation + (128 + 32 × patrol) to array 3 of t
      (its carrying bit set). Otherwise nothing. (t is 255 only for a unit whose carrying bit
      is set while its array 8 is 255, which play does not leave; then the terms' rule for a u
      of 255 applies: t's type from array 7 of unit 0, its troops from arrays 1 and 2 of unit 0,
      and the write to array 4 of unit 0.)

So a disbanded unit that was cargo is unloaded, and each fleet carrying a unit that still has
troops gets its carrying bit back.

#### Silvanesti's desertion (L7A67)

1. Read nation 18's status. If it is not 1 (not allied to Whitestone): done.
2. List the square (48, 38) (Silvanesti's capital). If the count is 0, or the first side is 1:
   done.
3. The deserted flag = 1.
4. For each unit u from 97 to 110: read its troops (quality, item) and type. If the type is 2 or
   the troops are below 10: next. Otherwise troops = INT(troops ÷ 2); write it to array 0 of u
   and item + 15 × quality to array 1 of u (bit 7 clear: troops ÷ 2 is at most 255).

("SOME OF THE SILVANESTI FORCES HAVE DESERTED!" is P's, from UN+1.)

### 4. Turn 1: the starting strengths (L624E)

1. **The PLEASE WAIT screen** (below).
2. For each unit u from 0 to 254: if its slot (array 7 of u) is 255, next. Otherwise:
   1. Read its troops (quality, item), its nation fields (array 3: read, unused) and its type and
      owner.
   2. k = 2 × owner + 4 × type. (For owner 2, k = 4 + 4 × type, the Highlord's place for the
      next type: such a unit's troops are added to that total. The original does this, and so
      does the remake.)
   3. option = the byte TU + 330 + owner (STRENGTH-HL for owner 0, STRENGTH-WS for 1; for owner
      2 the byte TU+332, unused).
   4. Unless option is 3 or the owner is above 1:
      1. If the type is below 5 or is 8 (infantry, cavalry, fleets, pegasi, griffons,
         Draconians): troops = INT(troops × ((4 + option × 2) ÷ 10)), as the original writes it:
         4 + option × 2 (whole) is the left operand of the division and 10 the FAC's; the
         quotient stays in the FAC, unrounded; then troops (a stored number) times the FAC, INT,
         stored. With `fac.ts`: `fac(10)`, `divInto(4 + option × 2)`, `mul(troops)`, `int`,
         `st`.
      2. For every unit that reaches step 4, scaled in 4.1 or not (for one not scaled the bytes are
         written back unchanged): h = INT(troops ÷ 256); write troops − 256 × h to array 0 of u and
         item + (128 × h + 15 × quality) to array 1 of u. (For troops of 512 or more the value is
         above 255 and the state block's `poke` throws: the original stops with an error there too.)
   5. **The side's total** (L4E35, L4E58), whatever 4 did: a = TU + 46 + k; total = troops (as
      it is now) + (256 × the byte at a + the byte at a + 1); h = INT(total ÷ 256); write h to a
      and total − 256 × h to a + 1 (a 16-bit total, high byte first; a total of 65,536 or more
      throws in `poke`). Q clears nothing first: it adds to whatever TU+46 … holds as it starts
      (what the new game's data left there).
3. Write 11 to TU+91 and 15 to TU+93 (the low bytes of the start totals for type 11, the
   champions: the Highlord's at TU+90/91, Whitestone's at TU+92/93; the high bytes are left as
   they are).
4. Go on to step 5.

So option 1 = 60%, 2 = 80%, 3 = 100%, 4 = 120% and **5 = 140%** **(differs: the manual says
5 = 120%)**. On turn 1 the "moved" flags, the conquests, the cargo flags and the desertion are
not done.

### 5. The news (L63A7)

1. year = INT((turn − 1) ÷ 5); winter = 1 if turn − 5 × INT((turn − 1) ÷ 5) is 5, else 0.
2. hl = 255, ws = 255 (the Highlord's and Whitestone's events: none).
3. **The history** (30 bytes, TU+642 … TU+671, two a turn: the Highlord's event, then
   Whitestone's, newest first):
   - Turn 1: write 0 to all 30; go to 6 (no instant victory, no western armies: west = 0).
   - Otherwise: for i from 27 down to 0, write the byte TU+642+i to TU+644+i (the history moves
     on by one turn; TU+642 and TU+643 still hold last turn's two events, now also at TU+644 and
     TU+645).
4. **Instant victory** (L647D):
   1. If any of nations 1, 3, 14 and 19 has status 4 (conquered by the Highlord): hl = 22, ws =
      255; write 0 to TU+3; go to "Storing the events". **(manual: the Highlord wins.)**
   2. If nation 12 has status 3 (conquered by Whitestone): hl = 23, ws = 255; write 1 to TU+3; go
      to "Storing the events". **(manual: Whitestone wins.)**
5. **The western Highlord armies** (L6513): west = 0; if turn is 15 or less, below.
6. **What has happened so far** (L65FE), from the history as it is now (after the move, before
   this turn's events are stored, so last turn's two events count twice):
   - c31 = 1 if unit 250's troops are 0, else 0; then plus the number of history bytes that
     are 31;
   - c30: the bytes that are 30; c29: 29 or 59; c19: 19, 49 or 50; c25: 25, 33 or 34; c56: 56;
     c57: 57 or 60; c35: 35; c36: 36; c45: 45; c32: 32; c20: 20;
   - best: the largest byte that is 24–29 (0 if none); then if best is above 0, best = best −
     23 (so 1–6: the 24–29 chain's progress, either side's events counted).
7. qW = 3 × (the byte TU+573 − turn); qH = 3 × (the byte TU+572 − turn) (the quest terms, which
   W keeps; either can be negative).
8. **The end of the war** (L6851): if turn is 31 or more **and the byte TU+3 is below 31**:
   score = 256 × the byte TU+4 + (the byte TU+5 − 30000); hl = 55, plus 6 if score < −2000, plus 7
   if score > 2000 (so 55, 61 or 62); ws = 255; write 2 to TU+3; go to "Storing the events". (The
   TU+3 test is the remake's, for playing on: S sets TU+3 to 200 when the game is played on from
   the GAME OVER, and the war then goes on; otherwise TU+3 is below 31 here and the test is the
   original's, turn 31 or more.)
9. others = the number of nations 8 and 11 whose status is not 2; knights = the number of
   nations 1, 3, 14 and 19 whose status is not 2.
10. The year's tree, by year (counting from 0): 0 is year 1's tree (turns 1–5), 1 year 2's
    (6–10), 2 year 3's (11–15), 3 year 4's (16–20), 4 year 5's (21–25), and 5 **or more** year
    6's (turns 26 on: every turn past 30 too, when the game is played on). Then "Storing the
    events".

#### The western Highlord armies (L6526, L5D5A)

For each slot s from 0 to the byte TU+332 (the Highlord's last used slot, read once; at least
one pass), in order:

1. x, y = the Highlord slot's square (UD + 4 × s and the next byte).
2. If x is above 30: next slot.
3. c = the country at (x, y) (below). If c is 27: next slot.
4. If c is 1, 3, 4, 5, 14, 15, 16, 19, 23 or 25 (c above 0, below 6 and not 2; or 14–16; or 19,
   23 or 25): west = 1, and 200 is added to s, in this pass only; then the loop's own step (s +
   1, against the stored limit). TU+332 is at most 179 in play, so that ends the loop; a break
   there is equivalent. (The original adds 200 × west at the end of every pass, whatever the
   pass found; the same for any TU+332 below 201: "Where the remake differs from the original".)

West moves thresholds in year 3 only: the chain's guard and its t1 and t2, event 35 and the
pick 33 test (events 33 and 34); its terms in years 4–6 are 0, and years 1 and 2 do not use it.

So west is 1 if some Highlord unit at a column of 30 or less stands in one of those countries
(among them Caergoth 1, Gunthar 3, N. Ergoth 14, Solanthus 19 and the Clerist Tower 25).

**The country at (x, y)** (L5D5A) is read from a run-length table, each byte read through a
reader `get` (below):

It is the same routine as P's ("The country of a square", `docs/rules/messages.md`), with base,
index and get as below:

1. The column's runs start at p = base + get(index + x), plus 255 when x is above 39; covered =
   0 (the rows covered so far).
2. Repeat: read b = get(p) and move p on by one. b holds a run length in its top three bits
   (run = INT(b ÷ 32)) and a code in its low five (code = b − 32 × run). The run covers its
   rows: covered becomes 1 + (covered + run), plus 15 more when code is 30. If code is 31: the
   country is 27 (stop). Otherwise, if y is less than covered: the country is code, except 27
   when code is 30 (stop). Otherwise repeat.

**The stray read** (`docs/stray-reads.md`, "Q: news odds"): the original never sets the table's
two addresses, so it uses 0 for both, and reads main memory's zero page as the table.

- **With `ctx.usrRead` given**, or else **`ctx.strayRead` given** (the original's read; the
  first of the two that is given is the reader, called `read` here): base = 0 and index = 0, and
  get(a) is `read(a)` for an address below $D000, else the state block's byte at a. (The
  addresses stay small, so in practice every byte is `read`'s.) `read` is called once for each
  byte the lookup reads, in the order above (the index byte, then each run byte), lookup after
  lookup in slot order; a test's reader may give the original's bytes in that order.
- **With neither** (the intended read, the default): base = 57915 ($E23B, the country map's runs)
  and index = 58415 ($E42F, its column index), and get(a) is the state block's `peek(a)`.

**`strayImpact`:** after the loop, if `ctx.strayImpact` is given **and** a reader (`usrRead` or
`strayRead`) is given, Q works out west again with the intended read (the same loop, reading the
state block only: no draws, no writes) and calls `strayImpact('Q west', d)`, d being true when
the two answers differ (the intended pass reads only `ctx.state.peek`, never the reader, and
reuses nothing from the first). Otherwise no call. (This is only on the turns that reach this step:
turns 2–15 without an instant victory.)

#### Year 1 (348: turns 1–5, L6930)

1. If turn is 1: hl = 1; done (no draws).
2. a new draw, stored as r; if c31 = 0 and r > 90 + qH: hl = 31; done.
3. a new draw, stored as r; if c45 = 0 and r > 90: hl = 45; done.
4. a new draw, stored as r; if winter = 1 and r > 20: hl = the winter pick; done.
5. a new draw, stored as r; if others > 0 and c32 = 0 and r > 90: hl = 32; done.
6. a new draw, stored as r; if knights > 0 and c30 = 0 and r > 90 + qW: hl = 30; done.
7. The Highlord filler with 2 and 4.

#### Year 2 (349: turns 6–10, L6AD2)

1. a new draw, stored as r; if c31 = 0 and r > qH + (90 − turn × 10): hl = 31; done.
2. a new draw, stored as r; if c45 = 0 and r > 90: hl = 45; done.
3. a new draw, stored as r; if others > 0 and c32 = 0 and r > 90 − turn × 2: hl = 32; done.
4. a new draw, stored as r; if knights > 0 and c30 = 0 and r > qW + (90 − turn × 2): hl = 30; done.
5. a new draw, stored as r; if winter = 1 and r > 60: hl = the winter pick; done.
6. The Highlord filler with 6 and 5.

#### Year 3 (350: turns 11–15, L6C70)

1. Unless west = 0, or best > 2, or turn is 11: **the chain** with t1 = 40 + (qW − west × 15),
   t2 = 87 + (qW − west × 10), t3 = 50 (if it ends with "done", so does the year).
2. a new draw, stored as r; if others > 0 and c32 = 0 and r > 75 − turn × 15: ws = 32; done.
3. a new draw, stored as r; if knights > 0 and c30 = 0 and r > qW + (75 − turn × 15): ws = 30; done.
4. a new draw, stored as r; if c35 = 0 and r > 86 + (qW − west × 20): ws = 35; done.
5. a new draw, stored as r; if c45 = 0 and r > 85: ws = 45; done.
6. tries = 0; a new draw, stored as r; unless c25 > 2 or r < 90 + (qW − west × 20): **pick 33**, and
   only then (when the pick ran): if tries < 21, done. When the "unless" holds, neither the pick nor
   the tries test is made, and the year goes on.
7. The Whitestone filler with 37, 5 and 11, 5.

#### Year 4 (351: turns 16–20, L6F4A)

1. Unless best > 5: **the chain** with t1 = qW + (30 − west × 20), t2 = 80 + (qW − west × 10),
   t3 = 30.
2. a new draw, stored as r; if best > 5 and c29 < 5 and r > 10: hl = 59, and the year goes on with
   the next step.
3. a new draw, stored as r; if c36 = 0 and turn > 17 and r > qW + (133 − turn × 3 − west × 20): ws =
   36; done.
4. tries = 0; a new draw, stored as r; unless c25 > 2 or r < qW + (130 − turn × 4 − west × 20):
   **pick 33**, and only then (when the pick ran): if tries < 21, done. When the "unless" holds,
   neither the pick nor the tries test is made, and the year goes on.
5. tries = 0; a new draw, stored as r; unless c19 > 2 or r < qH + (125 − turn × 4): **pick 19**, and
   only then (when the pick ran): if tries < 21, done. When the "unless" holds, neither the pick nor
   the tries test is made, and the year goes on.
6. a new draw, stored as r; if others > 0 and c32 = 0 and r > 10: ws = 32; done.
7. a new draw, stored as r; if knights > 0 and c30 = 0 and r > 10 + qW: ws = 30; done.
8. a new draw, stored as r; if c35 = 0 and r > qW + (138 − turn × 3): ws = 35; done.
9. a new draw, stored as r; if c45 = 0 and r > 85: ws = 45; done.
10. The Whitestone filler with 37, 6 and 17, 5, with the turn 16 step.

#### Year 5 (352: turns 21–25, L72F0)

1. Unless best > 5: **the chain** with t1 = qW + (20 − west × 15), t2 = 50 + qW, t3 = 30.
2. a new draw, stored as r; if best > 5 and c29 < 5 and r > 10: hl = 59, and the year goes on with
   the next step.
3. a new draw, stored as r; if c36 = 0 and r > qW + (134 − turn × 5 − west × 30): ws = 36; done.
4. tries = 0; a new draw, stored as r; unless c25 > 2 or r < qW + (130 − turn × 3 − west × 20):
   **pick 33**, and only then (when the pick ran): if tries < 21, done. When the "unless" holds,
   neither the pick nor the tries test is made, and the year goes on.
5. tries = 0; a new draw, stored as r; unless c19 > 2 or r < qH + (130 − turn × 3): **pick 19**, and
   only then (when the pick ran): if tries < 21, done. When the "unless" holds, neither the pick nor
   the tries test is made, and the year goes on.
6. a new draw, stored as r; if c35 = 0 and r > 40 + qW: ws = 35; done.
7. a new draw, stored as r; if c56 = 0 and r > 60 + qH: ws = 56; done.
8. a new draw, stored as r; if c57 = 0 and r > 80 + qH: ws = 57; done.
9. a new draw, stored as r; if c57 > 0 and c57 < 3 and r > 60 + qH: ws = 60; done.
10. tries = 0; a new draw, stored as r; if c20 = 0 and r > 50: ws = 20; done.
11. The late filler.

#### Year 6 (353: turns 26–30, and every later turn, L76B0)

1. Unless best > 5: hl = best + 24; if hl < 29: ws = hl + 1; done. (No draws. With best 5, hl is
   29 and the year goes on.)
2. a new draw, stored as r; if best > 5 and c29 < 5 and r > 10 + qW: hl = 59, and the year goes on
   with the next step.
3. If c36 = 0: ws = 36; done (no draw).
4. tries = 0; a new draw, stored as r; unless c25 > 2 or r < qW + (144 − turn × 4 − west × 30):
   **pick 33**, and only then (when the pick ran): if tries < 21, done. When the "unless" holds,
   neither the pick nor the tries test is made, and the year goes on.
5. tries = 0; a new draw, stored as r, its value unused (the original's test on it, L77AE, goes to
   step 6 either way: no pick 19 in this year).
6. a new draw, stored as r; if c56 = 0 and r > 15: ws = 56; done.
7. a new draw, stored as r; if c57 = 0 and r > 20 + qH: ws = 57; done.
8. a new draw, stored as r; if c57 > 0 and c57 < 3 and r > 50: ws = 60; done.
9. tries = 0; a new draw, stored as r; if c20 = 0 and r > 20 + qH: ws = 20; done.
10. The late filler.

The thresholds use the game turn (step 2's, 1–30 and on), not the turn within the year, as the
original has them. So year 2's 31 threshold falls from qH + 30 at turn 6 to qH − 10 at turn 10, and
year 3's 32 and 30 thresholds (75 − turn × 15, −90 to −150) are below 0: the 32 test passes whenever
its counts allow, and the 30 test can fail only when qW is 90 or more. Their draws are made all the
same.

(west is 0 in years 4–6: it is looked for only up to turn 15. The year's numbers are whole, and
each threshold is worked out exactly as written.)

#### The parts the years share

**Every such draw is made whatever the rest of its condition gives** (both sides of AND and OR are
evaluated), and in the order the steps give. A step whose condition fails goes on to the next
step. "Done" means the year ends and Q goes to "Storing the events" with hl and ws as they are
(either may still be 255, or hold a value set by an earlier step).

**The chain** (the 24–29 chain; L6C99, L6F57, L72FD), with t1, t2, t3:

1. a new draw, stored as r; if r > t1: hl = best + 24.
2. a new draw, stored as r; if hl < 29 and r > t2: ws = hl + 1; done.
3. a new draw, stored as r; if hl = 255 and r > t3: hl = 47 + D(2) (that D(2) drawn only then).

and the year goes on with its next step (hl may now be 24–29, 47 or 48).

**In the history**: an event e is in the history when one of the 30 bytes TU+642 … TU+671 (as
they are now) equals e (L5B44 and the like).

**The Highlord filler** with lo and n (L6A65, L6C03): tries = 0; then repeat:

1. tries + 1; if tries > 20: done (hl keeps the last value given it in 2).
2. hl = lo + D(n).
3. If hl is not in the history: done. Otherwise repeat.

**Pick 33** (L5AFF; the caller has set tries to 0): repeat:

1. tries + 1; if tries > 20: return (ws keeps its last value).
2. a new draw, stored as r; ws = 34 if r > 50, else 33 (one draw a pass).
3. If ws is not in the history: return. Otherwise repeat.

**Pick 19** (L5E24; tries set to 0 by the caller): the same, with step 2: a new draw, stored as r;
ws = 19, plus 30 if r > 33, plus 1 if r > 66 (so 19, 49 or 50): one draw a pass, compared twice.

After a pick that ran, its test "if tries < 21, done": tries is 21 only when the pick ran out of
tries; then ws holds its last pick, and the year goes on (every later path sets ws again).

**The Whitestone filler** with a, na and b, nb (L6E69, L71F9):

1. tries = 0.
2. a new draw, stored as r; if winter = 1 and r > 60: ws = the winter pick; done.
3. Only with the turn 16 step (year 4): if turn is 16: ws = 16; done.
4. Repeat:
   1. tries + 1; if tries > 20: done.
   2. ws = a + D(na).
   3. a new draw, stored as r; if r > 30: ws = b + D(nb) (that D drawn only then).
   4. If ws is not in the history: done. Otherwise repeat.

**The late filler** (L75B1; tries set to 0 just before): repeat:

1. tries + 1; if tries > 20: done.
2. If c36 = 0: a new draw, stored as r; ws = 42, plus 10 if r > 33, plus 2 if r > 66 (so 42, 52
   or 54). One draw a pass.
3. If c36 > 0: ws = 51 + D(4); then a new draw, stored as r; if r > 80: ws = 58. Two draws a
   pass. (c36 is fixed for the turn, so each pass makes exactly one of 2 and 3.)
4. If ws is 53 and c29 = 0: repeat (no history check).
5. If ws is not in the history: done. Otherwise repeat.

### 6. Storing the events (L7B2A)

1. Write hl to TU+642 and ws to TU+643.
2. h = hl − 1 if hl < 255, else 255; w = ws − 1 if ws < 255, else 255.
3. Write h to UN+10 and w to UN+11 (the event numbers P shows, counting from 0; 255 none).
4. **The picture** (L53A3): the kind of an event number e is, testing in this order:
   - e above 250: 2;
   - 1, 5, 8, 10, 14, 20, 38, 42, 56: 0;
   - 2, 6, 11, 12, 13, 15, 17, 28, 37, 40, 41, 55: 1;
   - 3, 9, 21, 26, 27, 43, 44, 47, 48, 54: 3;
   - 19, 33, 34, 49, 50: 7;
   - 30, 31: 8;
   - 32: 9;
   - 24, 25, 29, 53, 59: 10;
   - 35: 11;
   - 36, 46, 58: 12;
   - any other: 2.

   kind = the kind of the number h + 1 (that is, of hl as chosen; 256 for none, which gives kind 2);
   if the kind of the number w + 1 (ws; 256 for none) is above 6, kind = that instead. Write kind to
   UN.
5. Write the deserted flag (0, or 1 from the desertion) to UN+1.
6. **The end**, with a screen, as screen actions: `mark(0x7C6A)`, `home()`, `call(3528)`,
   `poke(9, 16)`.
7. Return 16.

## Screens

Q's screen is the PLEASE WAIT box, drawn once (step 3.2 on later turns, 4.1 on turn 1), after
the start's window and clear (step 1.2):

1. `home()`, `call(3528)`.
2. `boxAt(0, 0, 39, 23)`, then `boxAt(7, 8, 30, 12)` ($FCA7 is left at 30).
3. `vtab(11)`, then `htab(10)`; print `PLEASE WAIT A MOMENT` and end the line (`print`, then
   `cr`).

No `inverse` or `normal`: the text is drawn in whatever video Q finds. With a screen the
other screen actions are the start's (step 1.2), the removals' (step 3, "Taking a unit off the
map", in their place among the state writes) and the end's (step 6.6). There are **no pauses**
(no `delay`, no `work`) and no other `mark`.

**Headless:** every screen action is skipped. In place of the two boxes Q writes $FCA7 in the
state block twice, with `drawBox`: 39, then 30 (in the box's place, so after the turn's writes
of step 2 and, on later turns, before the "moved" flags). Everything else (the state writes, the
draws, the calls to the map routines, the return) is the same.

## Calls to the foundations

Only the map routines (`mapRoutines` from `src/rules/map/routines.ts`, with `ctx.state` and
`ctx.tables`) and, with a screen, the display's `changedSquare`. In order:

1. Each square checked or listed: `unitsInSquare(x, y)`, the result used as "Listing a square"
   says (its slots written to UN + i; its length and its first entry's side read). In order:
   for each nation conquest check, the capital, then the extra places as step 3 gives them
   (only as far as the check goes), the conquest's removals coming between one nation's
   check and the next's; then the desertion's (48, 38) when step 1 of it passes.
2. Each unit taken off: `removeUnit(S, slot)`, S the conquered nation's status, after reading
   x0, y0; then (with a screen) the pokes and `changedSquare(x0, y0)`.

Q reads no result pages: it reads the `unitsInSquare` result itself. It makes no pages object.
No `searchUnits`, `placeUnit`,
`moveOneSquare` or `zoneOfControl`; no `tile`; no other display call.

## The draws

Q names no stream: in comparison mode every draw is from the module's stream the driver makes
current (`'module'`, 17, the byte TU and the byte TU+1 as Q starts, before the turn is moved
on). Q has no wait, so no polls; the driver draws no think time inside it. Every draw is
`ctx.rnd()`, the same with or without a screen.

The draws are all in step 5's year trees, in the order the steps give, as new draws, D(n) and the
winter pick (each "a new draw", each D and each winter pick one call of `ctx.rnd()`). None on turn 1
(year 1's step 1), and none on a turn that ends by an instant victory or the end of the war (step
5.4 or 5.8 goes straight to storing).

## Where Q throws

- Without `ctx.files`, at the first resumption, before anything (above).
- The state block's `poke` refuses a value above 255: a unit's troops of 512 or more after the
  starting strength (step 4.2.4.2), or a side's total of 65,536 or more (step 4.2.5); and a turn
  of 256 (the byte TU at 255). None is reached in play; Q throws there.

## What Q leaves

- **The state block:**
  - NA + 0 … NA + 99: the DATA (put back by the loader before P);
  - TU (the turn); TU+6 … TU+25: the nations conquered this turn, in order, then 255s;
  - on turn 1: units' arrays 0 and 1 (the starting strengths), the totals at TU+46 … (two
    bytes per owner and type), TU+91 = 11, TU+93 = 15;
  - on later turns: every unit's array 2 (the "moved" bit cleared); for each conquest, TU+607+n,
    the rating bytes at TU+458…, the removed units' arrays 0, 1, 2 and 7 and their squares
    (`removeUnit`); the cargo flags (arrays 3 and 8); the desertion's arrays 0 and 1;
  - UN + 0 … : the slots of the last square listed (as many as it had), then overwritten at UN,
    UN+1, UN+10 and UN+11 by step 6 (UN+2 … UN+9 keep the last square's slots, if it had that
    many);
  - the history TU+642 … TU+671; TU+3 when the war ends (0, 1 or 2);
  - UN (the picture), UN+1 (the desertion flag), UN+10 and UN+11 (the events);
  - $FCA7 = 30 (from the boxes, with or without a screen).
- **Main memory (with a screen):** the window bytes 32–35 (0, 40, 0, 24); the text page and the
  hi-res screen cleared by the end's `home` and `call(3528)`; 901–905 from the boxes; the cursor;
  $09 = 16; $08, 251 and 235 as the last removal left them (and whatever the display's
  `changedSquare` wrote: `docs/rules/map-display.md`). Nothing else: no POKE of 792 or 793 and no
  POKE of $08/$09 before listing a square (the original's: below).
- **`say`:** none.

## Waits

None. Q yields nothing: `runModule` with no keys gives no waits and `next` 16.

## Where the remake differs from the original

- At its start the original POKEs 792 and 793 (the map window's origin) with 200, off the map,
  and it POKEs $08 and $09 with each square before listing it (L5046), and with the unit's square
  before each removal; the remake does none of these. Two more differences cannot be seen in
  play: the removal's side taken from the nation's status, and the western loop's 200.
- The original's FOR loops and variables live in main memory; the remake's do not. Nor do
  DRAW.F's working bytes.
