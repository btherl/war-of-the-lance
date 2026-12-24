# The battle orders (module F)

Module F sets up each land battle of the combat phase: compiled BASIC on disk 3 (file `F`,
loaded at $4000). It finds the next attacking stack and its target square, lists both sides'
units (with any cargo), checks for a kender taunt and for a surrounded defender, works out the
troop counts shown on the battle screen (fuzzed) and the odds, gets both sides' orders (by menu,
or from the computer), asks whether to show the battle, works out the side bonuses and the
battle display's figures, and hands over to module H, which resolves the battle. When no battle
is left it ends the phase and passes the turn on.

This doc states what the remake does (`src/rules/combat/setup.ts`), which follows the
original's code: the state block, the screen and main memory, the pauses, the RND draws (and
their count), the calls to the map routines and the waits, with and without a screen. It
follows `docs/rules/reading.md` and does not repeat it. Where the remake differs from the
original is listed at the end. The battle's rules
in player terms, and the side bonus's table, are in `docs/rules/combat.md`; the screen is
`docs/rules/screen.md`, the map display `docs/rules/map-display.md`, the map routines
`docs/rules/map-routines.md`. Citations are F's addresses (`L` and the address).

## Start and end

- **Module number:** 6 (`Module.Combat`). A `ModuleStart`.
- **When it starts:** after J (the naval phase: J returns 6), after H when the battle's results
  were shown as text (TU+633 = 1), and after I (the battle display). Every start is the same
  (below, "F started again").
- **`entry`:** ignored (`fromMap` and `afterNews` are never read).
- **Returns:**
  - 8 (`Module.Battle`, H) when a battle has been set up (step 12);
  - when no battle is left (step 13), with s the side whose turn it now is (the byte TU+1 after
    step 13 flips it): 17 (`Module.NextTurn`, Q) when s equals the byte UN+23; otherwise 2
    (`Module.ComputerTurn`, B) when the byte UN+20+s is 1; otherwise 4 (`Module.Movement`, D).

  No other value. F always returns: each pass of its battle loop either returns or marks at
  least one more unit as moved, so the loop ends.
- **$09:** no module number is ever written there: none of F's returns POKEs 9 (the original
  POKEs 9 before each return: "Where the remake differs from the original"). The only writes to
  $09 are MAP's screen actions (step 8.2, `poke(9, y)` for the map display's square), and the
  map display's own; headless, none.
- **The loaders' bytes:** F writes UN and UN+1 as scratch whenever a listed square has a unit
  (the slots, step "Listing a square"); H writes both again before I is loaded. F never writes
  main memory 880.
- **The disk prompt** (INSERT FRONTSIDE OF SCENARIO DISK and its wait, L78CA–L7921, when the next
  module is Q) is left out (a difference from the original: see the end): step 13 ends
  with its return, with no screen action.

## The context

- **`files`** (required): F reads its DATA from `ctx.files('F')` with `compiledData(file)` (the
  default base, $4000), **at its first resumption, before any write, screen action or draw**,
  with or without a screen. Without `ctx.files` the module throws there, having done nothing
  (any error will do).
- **`tables`**: passed to `unitsInSquare` and `zoneOfControl`; its `maxX` and `maxY` decide
  what is off the map.
- **`rnd`**, **`rndPoll`**: the draws and the polls ("The draws").
- **`rndKey`** (optional, comparison mode): called as "The draws" lists; absent in the classic
  game, and then not called.
- **`say`** (optional): called with the two messages' texts (below, "The message box"); when
  absent, nothing is done in its place.
- **`fixes`, `originalBugs`**: through `fixed`, for the ids `computer-retreat` and `dragon-fear`
  ("The fixes"). F asks no other id.
- Nothing else: no stray reads (`strayRead`, `usrRead`, `strayImpact`), no `saveDisk`, no
  `whitestoneOffered`, `setWhitestoneComputer`, `playOnOffered` or `playOn`.

## F's DATA

`compiledData(ctx.files('F'))` gives 14 items: 13 texts, then an empty text after the last
comma, never read. Called `label(i)` below. Each exactly as given (no spaces around them on the
disk):

| Item | Text | Used for |
|---|---|---|
| 0 | `DRAGON FEAR` | the dragons' menu, item 0 |
| 1 | `ATTACK` | the dragons' menu, item 1 |
| 2 | `RETREAT` | the defender's menu, item 0 |
| 3 | `STAND` | item 1 |
| 4 | `COUNTERATTACK` | item 2 |
| 5 | `MAP` | item 3 |
| 6 | `RETREAT` | the attacker's menu, item 0 |
| 7 | `LIGHT` | item 1 |
| 8 | `HEAVY` | item 2 |
| 9 | `ABORT` | item 3 |
| 10 | `MAP` | item 4 |
| 11 | `NO` | ADVANCE? and DISPLAY BATTLE?, item 0 |
| 12 | `YES` | item 1 |

The texts are only printed (with a screen). The waits' `options` are the same texts, given as
literals ("The waits").

## Terms

- **Sides and roles.** The **attacker** is the byte TU+1 (the side whose combat phase it is),
  read afresh as each battle is looked for (step 2); the **defender** is 1 − attacker. A **role**
  is 1 for the attacker and 0 for the defender; "the side of role r" is the attacker for r = 1
  and the defender for r = 0. **A side is the computer's** when the byte UN+20+side is 1 (every
  test below is "is 1", or "is 0" where it says so).
- **A unit's fields** (`docs/state-layout.md`; array k of u is the byte MG + 255 × k + u, MG =
  $D000). With a1 = array 1 of u and so on:
  - **troops** = array 0 of u + 256 × INT(a1 ÷ 128); low = a1 − 128 × INT(a1 ÷ 128);
    **quality** = INT(low ÷ 15); **item** = low − 15 × quality;
  - from a2: **onPatrol** = INT(a2 ÷ 128); **moved** = INT((a2 modulo 128) ÷ 64); **OP** = a2
    modulo 64;
  - **carrying** = INT(a3 ÷ 128) (bit 7: a transport carrying units, or a unit being carried);
  - **race** = a4 modulo 32;
  - **fatigue** = INT(a5 ÷ 10);
  - **type** = INT(a6 ÷ 3);
  - **slot** = array 7 of u; **target x** = array 8 of u; **target y** = array 9 of u. (For a
    carried unit, array 8 is its transport's unit number.)
- **Marking a unit as moved**: array 2 of u is set to OP + 64 + 128 × onPatrol (its fields as
  read just before; bit 6 set, the others kept).
- **A slot's unit**: the unit in slot k of side d is the byte SL + k + 180 × d (SL = $D9F6); 255
  is an empty slot.
- **A slot's square**: x = the byte UD + 4 × (k + 180 × d), y = the next byte (UD = $E7B8).
- **Off the map**: x below 0 or above `ctx.tables.maxX`, or y below 0 or above `ctx.tables.maxY`.
- **The neighbours of (x, y)**: for d = 1 to 8 in that order, (x + dx, y + dy) with dx = (the
  byte at TU+687+d) − 1 and dy = (the byte at TU+695+d) − 1: the byte is read, then 1 is taken
  from it (the DT table at TU+672, entry d + 15, L4F59 with V9442 = d + 15). In the starting data
  of both the campaign and the scenario these give, for d = 1 to 8: (0, −1), (1, −1), (1, 0),
  (1, 1), (0, 1), (−1, 1), (−1, 0), (−1, −1) (north first, clockwise). F reads the bytes at each
  use; it never writes them.
- **The terrain of (x, y)** (L51FD): the byte TU + 94 + c, c = `tileCode(ctx.state, x, y)`
  (`context.ts`, the main map at $EDF8; F only asks squares on the map, where this is the same as
  the remake's own read of that byte, AND 127). **Each terrain lookup is remembered**: F keeps
  the last terrain it looked up (the original's V93B2) for step 11. It is set at every lookup
  this doc names, and nowhere else.
- **Listing a square (x, y)** (L5192): `unitsInSquare(x, y)` (with `ctx.state` and
  `ctx.tables`); then, for each entry i of the list in order (from 0), the state block's byte
  UN+i is set to the entry's slot. **n** is the number of entries; **the square's side** is the
  first entry's side when n > 0. Nothing else is written (no POKE of $08 or $09). The entries are
  taken as they come, **whatever their own side**: the square's side alone decides the tests of
  steps 2.3 and 4 (and 5 and 8.3), and every entry is then treated as a slot of the side the step
  names (step 2.3 reads each as the defender's, step 4 as the attacker's), with no filter by the
  entry's side. (A square holding both sides' units does not arise in play; the remake does
  this all the same.) **How far the writes reach:** one byte for each entry, so UN+0 to UN+n − 1,
  up to `unitsInSquare`'s 128 (UN+127). In play a square holds at most 11 units (the stacking
  limits: `docs/state-layout.md`, "UN+0…10"; carried units are off the map and never listed), so
  only UN+0 … UN+10 are written. A listing of 21 or more would write UN+20, UN+21, UN+23 and
  UN+30, and of 34 or more TU, which F reads later; the remake makes those writes, and its
  later reads see them. Unreachable in play.
- **Tunnels** (L62B7): a unit in slot k of side d **may not attack (tx, ty)** when, with
  `from` = the terrain of the slot's square, then `to` = the terrain of (tx, ty) (two lookups, in
  that order, so `to` is the one remembered):
  - `to` is 15 and `from` is neither 5 nor 6, or `to` is 5 and `from` is neither 15 nor 6; or
  - `from` is 15 and `to` is neither 5 nor 6, or `from` is 5 and `to` is neither 15 nor 6.
- **A word at a**: 256 × the byte a + the byte a + 1 (big-endian). **Adding v to the word at a**:
  t = v + the word; the byte a is set to INT(t ÷ 256), then the byte a + 1 to t − 256 × INT(t ÷
  256).
- **The troop words** (TU+6 … TU+45): the word at TU + 6 + 20 × side + 2 × type, for side 0 or 1
  and type 0–9.
- **Print word n**, with a screen (L4F21): `poke(0, n)`, `poke(44, 83)`, `poke(45, 222)`,
  `call(3537)`, in that order (string n of WL2.DAT at $DE53: 0 `HIGHLORD`, 1 `WHITESTONE`, 8 + t
  the unit type t's short name, `INF`, `CAV`, `FLEET`, `PEGASUS`, `GRIFFON`, `DRAGON`,
  `CITADEL`, `LEADER`, `DRACONIAN`, `WIZARD`).
- **"Row r, column c"** is `vtab(r)` then `htab(c)`, in that order (counting from 1). Boxes count
  from 0.
- **A FAC recipe**, as `docs/rules/status.md` writes them: "FAC = v; then L op" is `fac(v)`, then
  each step's method with its left operand L: L + FAC is `add(L)`, L × FAC is `mul(L)`, L ÷ FAC
  is `divInto(L)`; INT is `int()`; "stored" is `st()`, which rounds and gives the stored number.
  Each such formula below gives one input where plain JavaScript arithmetic gives another answer.
  **"A new draw times 100, stored"**: FAC = `ctx.rnd()` (one call); then 100 × (`mul(100)`);
  stored. The name given to it then means that stored value; every comparison of it is of the
  stored value.

All other arithmetic in F is on small whole numbers, exact either way.

## The message box

`message(text)` (L4DC4, L4E65, L4EF7; used for the kender taunt and the surrounded defender):

1. `ctx.say(text)`, when `say` is given (with or without a screen).
2. Headless: `drawBox` with 39, then with 32, and nothing more.
3. With a screen: `home()`, `call(3528)`, `boxAt(0, 0, 39, 23)`, `boxAt(5, 9, 32, 13)`; row 12,
   column 8; print text and end the line; `mark(0x4ef7)`; `delay(4000 + 500 × the byte UN+30)`
   (kind `'compiled'`; the count as the remake passes it, the original's loop runs from 0: a
   difference from the original, listed at the end); `home()`, `call(3528)`.

The two texts: `KENDER TAUNT SUCCESSFUL!` and `DEFENDER IS SURROUNDED!!`.

## The menus

F's menus (L5823 and the loops around it) all work the same way. A menu has a title, a list of
options (count c), a starting selection, a step, a **draw of item i** (given with each menu),
a **redraw** rule and a `side`. The selection `sel` starts at the starting selection.

1. **The first drawing**: the menu's "before" action, if it has one; then for each item i from 0
   to c − 1: if i is sel, `inverse()`; then the draw of item i. (Every draw of an item ends with
   `normal()`.) With a screen only; headless, nothing.
2. **The wait**: one poll (`pollRnd`), then yield `{ kind: 'menu', title, options, selected:
   sel, side }` (the fields in that order; a new object each time).
3. **The key** k:
   - 32 (space): the menu ends with sel chosen. Nothing is drawn.
   - Otherwise a move m: 1 for 8 or 74 (← or J), 2 for 21 or 75 (→ or K), 3 for 10 or 77 (↓ or
     M), 4 for 11 or 73 (↑ or I); small letters are not moves. Any other key: m is 0, and step 2
     again (a poll, the same wait as a new object), with nothing drawn.
   - For m of 1–4: new = sel − 1 (m = 1), sel + 1 (m = 2), sel + step (m = 3), sel − step (m =
     4); if new is below 0, new = c + new; then, if new is c or more, new = new − c. Then the
     redraw, with old = sel and sel = new, and step 2 again.
4. **The redraw**, two kinds:
   - **items** (the orders menus): the draw of item old (in normal video, since every draw ends
     with `normal()`); `inverse()`; the draw of item sel.
   - **all** (the dragons, ADVANCE? and DISPLAY BATTLE?): step 1 again: the "before" action (the
     dragons' only), and every item, sel inverted.

   Both are made after every move, even one that leaves sel where it was. Headless, nothing.

Each menu's step equals its count (orders 4 or 5, the others 2), so ↑ and ↓ never change the
selection, but still redraw.

**Blanking line 21** (`blank21`): row 21, column 3; `spc(37)` (the line not ended).

**An item on line 21 at column col with text t**: row 21, column col; print t and end the line;
`normal()`.

## What F does, in order

### 1. The start (L4C34)

1. Read the DATA (above).
2. With a screen: `home()`, `call(3528)`.
3. Go to step 2. (The original's V93ED, the byte TU+298 read here, is the joystick flag, always 0;
   the remake does not read it.)

### 2. Finding a battle (L64E1–L67CD)

This is the top of F's battle loop: steps 6, 8.2 (ABORT) and 8.3 come back here.

1. The bytes UN+10 … UN+19 are set to 0, in that order; then NA+560 … NA+619 to 255, in that
   order.
2. attacker = the byte TU+1; defender = 1 − attacker. **defCount** = 0, **fliers** = 0,
   **surrounded** = 0. (fliers and defCount carry across the candidates below; they are not
   reset for each.)
3. For each slot k from 0 to the byte TU+332+attacker (at least slot 0), in order, with u = the
   slot's unit (side attacker), skip to the next slot when any of these holds, tested in this
   order, **each a separate test made only when the ones before it passed** (the original's
   separate IFs, L65AD–L665C, not one condition: so the tunnel lookups of test 6 and the
   listing of test 7 are made only for a slot that passed tests 1–5, and test 7's listing only
   when test 6 passed):
   1. u is 255;
   2. u's target y is 63;
   3. u's moved is 1;
   4. u's type is 7 or 9 (a leader or wizard);
   5. max(|x − target x|, |y − target y|) is above 1, (x, y) being slot k's square;
   6. the unit may not attack its target (Tunnels, with slot k of the attacker and the target:
      two terrain lookups);
   7. after **listing the target square**: n is 0, or the square's side is the attacker.

   Otherwise:
   1. if u's type is 3, 4 or 5 (pegasus, griffon, dragon), fliers = fliers + 1;
   2. **cargoCount** = 0, **kender** = 0;
   3. for each entry i of the listed square, in order: d = the slot's unit (slot UN+i's value as
      listed, side defender); the byte TU+252+defCount is set to d, and defCount = defCount + 1;
      targetX and targetY = u's target x and y; if d's carrying is 1 and d's type is 2, 3, 4 or
      6, **add d's cargo to the defenders** (below); then, if d's race is 14 (kender),
      kender = kender + 1. Call the type of the last d listed **lastType**.
   4. If defCount is above 0, lastType is 6 (a citadel) and fliers is 0: defCount = 0. (Only the
      last unit listed is checked.)
   5. If defCount is above 0: **a battle is found**; stop the loop.
4. No battle found (the loop ran out): step 13.
5. A battle found: in comparison mode, `rndKey('battle', the byte TU, attacker, targetX,
   targetY)`. Then step 3.

**Adding a transport's cargo** (L5C23, L5A1C, L5A91), for the transport t:

1. **The scan**: for each unit v from 0 to 254, in order: if v's carrying is 1, array 8 of v is
   t, and v's type is below 2 or above 6, then the byte TU+272+j is set to v, j counting the
   units found from 0. (TU+272 is inside the defenders' list, its entry 20 on: the scan writes
   there whatever the list holds.)
2. For each unit found, in the order found (the remake takes them from the scan's own list,
   not by reading TU+272 back: "Where the remake differs from the original"):
   - to the **defenders**: the byte TU+252+defCount is set to v, defCount + 1; then the byte
     NA+560+cargoCount is set to v, cargoCount + 1;
   - to the **attackers**: the byte TU+299+attCount is set to v, attCount + 1; then the byte
     NA+590+cargoCount is set to v, cargoCount + 1; then v is marked as moved (its own OP and
     onPatrol).

   No units found: nothing more.

### 3. The kender taunt (L67D2)

1. r = a new draw times 100, stored. **Drawn every time**, kender or not.
2. If kender is 0 or r is above 50: kender = 0. Else: `message('KENDER TAUNT SUCCESSFUL!')`, and
   kender = 1.

### 4. The attackers (L6826–L69F8)

**attCount** = 0, cargoCount = 0, **fast** = 0. For each neighbour (x, y) of (targetX, targetY),
d = 1 to 8 in order:

1. Off the map: next d.
2. List the square (x, y). If n is 0 or the square's side is not the attacker: next d.
3. For each entry in order, with u = the slot's unit (side attacker): skip it, by three separate
   tests in this order, each made only when the one before passed (L68DF, L6903, L691F), if
   u's moved is 1, or u's target is not (targetX, targetY), or u may not attack (targetX,
   targetY) (Tunnels, with its slot: two terrain lookups). Otherwise:
   1. the byte TU+299+attCount is set to u, attCount + 1;
   2. u is marked as moved;
   3. if u's OP is above 3 + 9 × big, big being 1 when u's type is above 1 and not 8, else 0:
      fast = fast + 1;
   4. if u's carrying is 1 and its type is 2, 3, 4 or 6: add u's cargo to the attackers.
4. If kender is 1 and attCount is above 0: stop (no more directions).

### 5. Surrounded? (L6383)

1. The byte TU+632 is set to 100.
2. t = the terrain of (targetX, targetY) (a lookup). **fortClass** = 1 if t is 9 or 18, 2 if t is
   14, 15 or 16, else 0.
3. count = 0. For each neighbour (x, y) of the target, d = 1 to 8 in order:
   1. off the map: count = count + 1; next d;
   2. list the square (x, y);
   3. `zoneOfControl(defender, x, y)` (with `ctx.state` and `ctx.tables`); if its `total` is not 0,
      count = count + 1;
   4. if n is above 0 and the square's side is the defender: count = 0, and stop the loop.
4. If count is below 8: done (no draw).
5. Else: FAC = `ctx.rnd()`; then 20 × (`mul(20)`); INT; then 35 + (`add(35)`); stored: a. v =
   a + (15 × fortClass − 2 × fast). The byte TU+632 is set to |v|, and surrounded = 1. (The
   product of 20 and a draw is exact in the FAC and in JavaScript alike: no case differs.)

### 6. The strengths and the battle screen's counts (L6A05–L6B4C)

1. **fortified** = fortClass. factor = (fortClass + 1) × the byte TU+632 (a whole number).
2. att = 1, def = 1. The bytes TU+6 … TU+45 are set to 0, in that order. **noFuzzAtt** = 1,
   **noFleet** = 1.
3. For i from 0 to defCount − 1 (defCount is at least 1 here): **the unit's strength** (below) of
   the byte TU+252+i, for the defender; def: FAC = that strength; then def + (`add(def)`); stored.
4. **noDisplay** = noFuzzAtt (1 when no defender was fuzzed).
5. def: FAC = 100; then factor ÷ (`divInto(factor)`); then def × (`mul(def)`); stored.
6. noFuzzAtt = 1, **onlyLeaders** = 1.
7. For i from 0 to attCount − 1 (attCount is at least 1): the strength of the byte TU+299+i, for
   the attacker; att: FAC = that strength; then att + (`add(att)`); stored.
8. If noFleet is 0, or noFuzzAtt is 1, or noDisplay is 1: noDisplay = 1.
9. If onlyLeaders is 1 (every attacker a leader or wizard): the battle is dropped; back to step
   2. (The attackers stay marked as moved, so they are not found again.)

**The unit's strength** (L56B3), of unit u for side s:

1. troops, quality, fatigue and type are u's.
2. s1: FAC = 1 if the type is 5 or 9, else 0; then 149 ×; then 1 +; then troops ×; stored.
3. s2: FAC = 100; then f ÷, f = 100 − fatigue + 5 × quality; then s1 ×; stored. **The strength is
   s2.**
4. If the type is neither 7 nor 9: onlyLeaders = 0 (in the defenders' loop too; step 6.6 sets it
   back to 1).
5. If the type is below 6 and not 2, or is 8 (infantry, cavalry, pegasi, griffons, dragons,
   Draconians): **the fuzz**: a: FAC = `ctx.rnd()`; then 6 ×; then 7 +; stored. troops: FAC = 10;
   then a ÷; then troops ×; then 1 +; INT; stored. noFuzzAtt = 0. One draw for each such unit,
   in list order: the defenders', then the attackers'.
6. If the type is 2 or 6 (fleet, citadel): noFleet = 0.
7. Add troops (fuzzed or not) to the troop word of side s and u's type.

The strength uses the troops as they were, before the fuzz.

**FAC cases** (each checked with `fac.ts`):

- s2 with troops 1, fatigue 0, quality 1 (f = 105): stored 1.0499999998137355; plain
  JavaScript arithmetic (1 times 105 ÷ 100) gives 1.05.
- def's sum with one defender of troops 1, fatigue 1, quality 0: s2 = 0.9899999999906868, and def
  = 1 + s2 stored is 1.9900000002235174; JavaScript's sum gives 1.9899999999906868.
- def × factor with def 1 and factor 47 (surrounded, fortClass 0): 0.4699999999720603;
  JavaScript gives 0.47.
- The fuzz with troops 1 and the draw (2³¹ − 1) × 2⁻³² = 0.49999999976716936: a is stored as
  exactly 10, so troops become INT(1 + 1) = 2; in JavaScript 7 + 6 × r is not
  rounded, stays below 10, and the troops come out 1.

### 7. The totals and the odds (L6B51–L6BBE)

1. defTroops = the sum of the defender's troop words for types 0, 1 and 8; defDragons = its word
   for type 5. attTroops and attDragons likewise for the attacker. (These are the fuzzed counts.)
2. t: FAC = def; then 10 ×; stored. If att is above t: **odds** = 100. Else odds: FAC = def; then
   att ÷; then 10 ×; INT; stored.

FAC case: att 7 and def 10 (one attacking infantry of 6 troops, one defending of 9, fatigue and
quality 0, not surrounded and not fortified, so factor 100): odds is 6, where JavaScript's
INT(10 × (7 ÷ 10)) gives 7, so a computer attacker ABORTs (step 8.3) where 7 would
attack LIGHT. Likewise att 11, def 10 gives 10 (JavaScript 11).

### 8. The orders (L6BC1–L7126)

1. The bytes NA+200 … NA+319 are set to 255, in that order.
2. For role 1 (the attacker), then role 0 (the defender), with side = the side of the role:
   1. **The surrounded message** (L6C2E): if the role is 1, surrounded is 1 and the byte
      UN+20+side is 0: `message('DEFENDER IS SURROUNDED!!')`.
   2. **The order**: if the side is the computer's, the computer's order (8.3); else the human's
      (8.2). Then the byte UN+12+role is set to the order (L6E9B).
   3. If the role is 1 and the order is 3 (**ABORT**): the battle is dropped; back to step 2.
   4. **The dragons** (L7008, only for an order below 3): if the byte TU+17+20 × side (the low
      byte of the side's dragon count word) is not 0: the dragon order, the computer's (8.4) or
      the human's (8.5). The byte UN+10+role is set to it; then, if it is 1 (ATTACK), **add to
      the bonus** of the role with type 5 and item 0 (step 10: +30).
   5. **Advance** (L72C8, role 1 only): if the side is the computer's, the byte TU+2 is set to 1;
      else the human's ADVANCE? (8.6), and TU+2 is set to its answer.
3. Step 9.

#### 8.2 A human side's order: the battle screen and the menu (L6C85–L6F3D)

1. **The battle screen** (L6C85). Headless: `drawBox` with 39, nothing else. With a screen:
   1. `home()`, `call(3528)`, `boxAt(0, 0, 39, 23)`, `boxAt(0, 2, 39, 2)`, `boxAt(0, 16, 39, 16)`;
   2. (no `normal()` before these texts: they print in whatever video is current, and the new
      module must not add one) row 2, column 3; print `HIGHLORD UNITS` and end the line; row 2, column 22; print
      `WHITESTONE UNITS` and end the line;
   3. for i = 0, then 1: row 5, column 3 + 19 × i; print `UNIT TYPE:` (the line not ended); row 5,
      column 14 + 19 × i; print `AMOUNT:` and end the line;
   4. `normal()`; row 6, column 3; print 37 hyphens (`-------------------------------------`)
      and end the line;
   5. for each type t from 0 to 9, and for k = 0, then 1 (inside): row 7 + t, column 3 + 19 × k;
      print word 8 + t; row 7 + t, column 14 + 19 × k; `num` with the troop word of side k and
      type t; `cr()`;
   6. **the heading** for the side: row 19, column 3; `inverse()`; print word side; print
      ` ORDERS:` (not ended); `normal()`; print four spaces and end the line.
2. **The menu** (above, "The menus"): title `HIGHLORD ORDERS:` or `WHITESTONE ORDERS:` (word side
   followed by ` ORDERS:`), side = side, redraw "items", no "before" action; the draw of item i
   is the item on line 21 at its column with label(i + 2 + 4 × role):
   - the defender (role 0): options `RETREAT`, `STAND`, `COUNTERATTACK`, `MAP`; columns 3, 12,
     19, 34; step 4; starting selection 1 (STAND);
   - the attacker (role 1): options `RETREAT`, `LIGHT`, `HEAVY`, `ABORT`, `MAP`; columns 3, 12,
     19, 26, 33; step 5; starting selection 2 (HEAVY).
3. The order is the selection chosen. If it is below 3, or the role is 1 and it is 3 (ABORT): the
   order is made (back to 8.2's caller).
4. **MAP** (the defender's 3, the attacker's 4; L6ED3): the byte UN+12+role is set to the order.
   With a screen:
   1. `home()`, `call(3528)`; `poke(3225, 1)`, `poke(801, 0)`, `poke(798, 0)`, `poke(837, 255)`,
      `poke(843, 255)` (the same five as `docs/rules/opening.md` names);
   2. `poke(8, targetX)`, `poke(9, targetY)`; `call(3534)` (the centring); `call(3492)` (the
      cursor);
   3. for i from 0 to attCount − 1, with u = the byte TU+299+i and (x, y) the square of slot u's
      slot (array 7 of u) of side the byte TU+1: `poke(8, x)`, `poke(9, y)`, `call(3492)`. This
      includes the attackers' cargo, with no check: a carried unit's slot was freed when it was
      loaded (`docs/rules/movement.md`, "Loading and unloading"), but its array 7 still holds that
      slot's number, so (x, y) is whatever that slot's square now is (255, 255 if the slot is still
      empty, or another unit's square if it was reused), poked and drawn as it is (the map
      display's `cursor` on a square off the map or out of the window does what
      `docs/rules/map-display.md` says);
   4. row 22, column 8; `inverse()`; print `PRESS <SPACE> TO CONTINUE` (not ended); `normal()`.

   Then (with or without a screen) the wait: one poll, then yield `{ kind: 'space', screen:
   'map' }` (no `side`); on any key but 32, the poll and the same wait again (a new object),
   nothing drawn. On 32: with a screen, `home()`, `call(3528)`; then 8.2 again from its step 1
   (the battle screen, and the menu at its starting selection again).

#### 8.3 The computer's order (L73CA)

**Attacking** (role 1, L7570):

1. order = 1 + (1 if odds is above 10) + 2 × (1 if odds is below 7 and fortified is 0). (So 1
   LIGHT, 2 HEAVY or 3 ABORT.)
2. big = 1 if defTroops is above 200 OR (def is above 200 AND defTroops is above 100); else 0
   (L75CA, AND binding tighter than OR, every comparison evaluated). (def is
   the stored value of step 6.5.)
3. If attTroops is below 50, big is 1, attDragons is above 0 and (targetX, targetY) is (48, 38):
   order = 3.
4. r = a new draw times 100, stored. **Drawn every time.** If fortified is above 0, attTroops
   below 50, attDragons above 0 and below 18, big is 1 and r is above 20: order = 3.

FAC case: the draw 3435973837 × 2⁻³⁴ = 0.20000000001164153 is stored as exactly 20, not above
20; in JavaScript 100 × r is above 20.

**Defending** (role 0, L73D7; no draws):

1. strategy = the byte RX+51 (RX = $FB18).
2. If odds is below 5 and strategy is above 0: order = 2 (COUNTERATTACK).
3. Else order = 1 (STAND) if fortified is above 0 or odds is below 25 − 5 × strategy.
4. Else **the retreat search**: the fix `computer-retreat` is asked (once, here). side = the byte
   TU+1 (the attacker). For each of eight tries, d = 1 to 8 in order, the square (x, y) is:
   - the fix off: (targetX + the byte TU+672 − 1, targetY + the byte TU+680 − 1), the same square
     at every try (DT's entry 0, which in every game holds 1 and 2: the square to the south);
   - the fix on: the neighbour d of the target.

   Then: off the map, next try. Else t = the terrain of (x, y) (a lookup); list the square (x,
   y); if n is above 0 and (the square's side is side, or 2 is below n + defCount): next try; if
   t is 3, 7, 10, 11 or 12, or above 18: next try; else a square is free: stop. order = 0
   (RETREAT) if a square was free, else 1 (STAND).

**Then** (both roles, L7541): if the role is 1, surrounded is 1 and the order is below 3:
`message('DEFENDER IS SURROUNDED!!')`. (So a computer attacker shows it after deciding, and not
when it aborts; a human attacker before the battle screen, 8's step 2.1.)

#### 8.4 The computer's dragons (L7682)

- **Defending** (role 0): the fix `dragon-fear` is asked (once, here); then one draw: the fix
  off, r = the draw itself (between 0 and 1); on, r = the draw times 100, stored. The order is 1
  (ATTACK) if r is above 75 − 25 × (1 if defTroops is above 100), else 0 (DRAGON FEAR). Off, it
  is therefore always 0. FAC case (on): the draw 3221225473 × 2⁻³² = 0.7500000002328306 is stored
  as exactly 75, not above 75; in JavaScript 100 × r is above.
- **Attacking** (role 1): r = a new draw times 100, stored (**drawn every time**); the order is 1
  if fortified is above 0 OR (attTroops is above 150 AND r is above 70 + odds); else 0. The
  original's statement (L7700) has no parentheses: AND binds tighter than OR, so this is the
  grouping. All three comparisons are evaluated, left to right, with r already drawn before them;
  a fortified square gives ATTACK whatever r is.

#### 8.5 A human side's dragons (L7049, L70F1)

The menu: title as the side's orders menu (`HIGHLORD ORDERS:` or `WHITESTONE ORDERS:`), options
`DRAGON FEAR`, `ATTACK`, starting selection 0, step 2, side = side, redraw "all", with blanking
line 21 as its "before" action; the draw of item i is the item on line 21 at column 3 + 13 × i
(3, 16) with label(i). The order is the selection chosen. (The battle screen is the one 8.2
drew.)

#### 8.6 A human attacker's ADVANCE? (L72FC, L7399)

With a screen: blank line 21; row 21, column 3; print `ADVANCE?` (not ended). Then the menu:
title `ADVANCE?`, options `NO`, `YES`, starting selection 1 (YES), step 2, side = the attacker,
redraw "all" with no "before" action; the draw of item i is the item on line 21 at column 13 + 3
× i (13, 16) with label(11 + i). Its answer is the selection chosen.

### 9. DISPLAY BATTLE? (L7132–L7242)

1. display = 0.
2. If noDisplay is 0 (both sides have a fuzzed unit and neither has a fleet or citadel):
   1. h = the attacker, or the defender when the attacker is the computer's (the byte UN+20+the
      byte TU+1 is 1).
   2. With a screen: the heading for h (8.2's step 1.6: row 19, column 3, `inverse()`, word h, `
      ORDERS:`, `normal()`, four spaces, the line ended); blank line 21; row 21, column 3; print
      `DISPLAY BATTLE?` (not ended).
   3. The menu: title `DISPLAY BATTLE?`, options `NO`, `YES`, starting selection 0 (NO), step 2,
      side = h, redraw "all" with no "before" action; the draw of item i is the item on line 21 at
      column 20 + 3 × i (20, 23) with label(11 + i). display = the selection chosen.
3. The byte TU+633 is set to 1 − display (1: the results as text).
4. With a screen: `home()`, `call(3528)`.
5. The side bonuses (step 10) for role 0, then role 1.
6. If display is 1: the figures (step 11); then the bytes NA+500 … NA+559 are set to 255, in that
   order.
7. Step 12.

The screen DISPLAY BATTLE? is drawn on is whatever the orders left: the defender's battle screen
when the defender was asked, else the attacker's (with ADVANCE? on line 21), or the cleared screen
of step 1 when neither side was asked.

### 10. The side bonuses (L5E15, L5B25)

The rules in player terms are `docs/rules/combat.md`, "Side bonus"; exactly:

**For role r** (L5E15): list = TU+252 and count = defCount for r = 0; TU+299 and attCount for r
= 1. shown = 0. For each i from 0 to count − 1 (count is at least 1), with u = the byte list + i:

1. item' = u's item, or 0 when u's type is 2 (a fleet's item does not count).
2. If item' is 3–8 or 13: add to the bonus of r with u's type and item'.
3. If u's type is 7 or 9: add to the bonus of r with u's type and item 0, and u is **a leader or
   wizard**. (The original's flag for this, V921D, is set to 0 for every unit before this test,
   L5ECA and L5FB5: it does not carry from one unit to the next. A unit is a leader or wizard
   exactly when its own type is 7 or 9.)
4. If the byte TU+633 is 1, or u's type is neither 7 nor 9: the byte NA+200+30 × r+shown is set
   to u, and shown = shown + 1. (So with the battle displayed, leaders and wizards are not in the
   display list.)

Then the byte UN+16+r is set to shown.

**Adding to the bonus of role r with type ty and item it** (L5B25), unit u: b = the byte
UN+18+r; then, in this order:

1. if ty is 9: b = b + 30; if ty is 5: b = b + 30 (a dragon holding a bonus item adds 30 at step
   2 above, as a wizard does; the dragons' ATTACK order, 8's step 2.4, comes here with type 5);
2. if it is above 0: b = b + 10 + (10 if it is 7) − (10 if it is 4 and b, before this step, is
   above 19);
3. if ty is 7: rating = the byte TU + 289 + u modulo 10 (TU + 458 + 50 + u − 219); f = 100 − 2 ×
   u's fatigue; bonus: FAC = 100; then f ÷; then rating ×; INT; stored; b = b + that;
4. if b is above 200: b = 200;
5. the byte UN+18+r is set to b.

FAC case: rating 5, fatigue 10 (f = 80): INT gives 3; JavaScript gives 4, whether it works
5 × (80 ÷ 100) or 5 × 80 ÷ 100. Fatigue 20 gives 2 (JavaScript 3). No other rating 1–9
with fatigue 0–25 differs.

### 11. The battle display's figures (L602D, with display only)

t is the terrain F last looked up (Terms): the target's (step 5), or the last square the
computer defender's retreat search looked up (8.3), if it ran and looked one up after step 5.
fortTerrain is true when t is 5, 6 or 9, or t is 14, 15, 16 or 18.

For role r = 0, then 1:

1. filled = 0; left = the byte UN+16+r (at least 1 here); list = NA+200+30 × r.
2. total = 7 + 8 × (left > 3) + 3 × (left > 6) + 6 × (left > 9) + 6 × (left > 12) (each test 1
   or 0). If fortTerrain: for r = 0, total = 7 − (1 if t is 9); for r = 1, total = 7 + 8 × (left
   > 6) + 9 × (left > 14) + 6 × (left > 22). (The original also subtracts 2 when its V9202 is 16;
   F never sets V9202, so it is 0.)
3. The byte UN+14+r is set to total.
4. Passes p from 0 to (the starting left) − 1 (the limit fixed now; left changes below), each with
   u = the byte list + p:
   1. share = INT(total ÷ left) (whole numbers: exact);
   2. tr = u's troops, read afresh from its arrays 0 and 1 (unfuzzed; nothing of step 6 is used);
      if tr is below share: total = tr + (total − share); the byte UN+14+r is set to tr + (the
      byte UN+14+r − share); share = tr;
   3. **at least once**, and share times when share is 1 or more (a share of 0 or less still makes
      one pass): the byte list + 300 + filled is set to 0, then the byte list + 60 + filled to u;
      filled = filled + 1; total = total − 1;
   4. left = left − 1.

(list + 300 is NA+500+30 × r, which step 9.6 then sets back to 255; list + 60 is NA+260+30 × r.)

### 12. To H (L789B)

The byte UN+16 is set to defCount, then UN+17 to attCount (over step 10's counts). Return 8.

### 13. No battle left: the end of the phase (L779B)

1. In comparison mode: `rndKey('combat end', the byte TU, attacker)` (attacker from step 2). No
   draw follows in F.
2. side = the byte TU+1. For each slot k from 0 to the byte TU+332+side, in order: if slot k's
   square has x 255, next; else u = the slot's unit; if the byte array 9 of u (U9 + u) is below
   62, it is set to 63. (u is not checked: an empty slot, 255, with a position would read and
   write U9 + 255, which is SL+0; as in the original.)
3. s = 1 − the byte TU+1; the byte TU+1 is set to s.
4. Return as "Start and end" says (Q, B or D).

## F started again: after J, H and I

F keeps nothing between starts: each start runs step 1, then looks for a battle from slot 0 of
the attacking side. What carries over is in the state block:

- **Units already fought** are marked as moved (when listed as attackers, step 4 and their
  cargo), so they are skipped; defenders are not marked.
- **ATTACK AGAIN** (H, `docs/rules/combat.md`, "After the battle"): H clears the attackers'
  moved and patrol flags and gives them a new target. F finds them like any other unit, in slot
  order: the first unit in slot order that passes step 2.3's tests starts the next battle,
  whether or not it was one of H's. Squares, units and positions are as H left them (retreats,
  advances, losses).
- **What F sets afresh for every battle**: UN+10 … UN+19 (step 2.1), NA+560 … NA+619 (step 2.1),
  TU+632 (step 5), TU+6 … TU+45 (step 6), NA+200 … NA+319 (step 8.1), TU+633 (step 9), and the
  lists TU+252 … and TU+299 … from their first entry (entries past the new counts keep what
  they held). F does not write UN+5, UN+29 or anything else H keeps for its attack again.
- In comparison mode a battle on the same turn, side and target square names the same stream,
  which carries on where it left off.

## Headless

Without a screen F does all of the above but the screen actions and the pause. In place of the
boxes it writes $FCA7 with `drawBox`: 39 for each battle screen (once per drawing, though the
screen has three boxes), and 39, then 32, for each message. Everything else is the same: the
DATA read, the state writes, the draws and polls, the calls to `unitsInSquare`,
`zoneOfControl` and `tileCode`, the `say` calls, the waits (the same, in the same order, MAP's
space wait included) and the return.

## Calls to the foundations

`unitsInSquare` and `zoneOfControl` from `mapRoutines` (`src/rules/map/routines.ts`, with
`ctx.state` and `ctx.tables`), `tileCode` (`context.ts`), and, with a screen, the map display
through `call`. In order, in their places above:

1. Step 2.3, for each slot that passed tests 1–5: `tileCode` of the slot's square, then of the
   target (tunnels); then, only when the unit may attack, `unitsInSquare(target x, target y)`.
2. Step 4, for each neighbour on the map: `unitsInSquare(x, y)`; then, when the square is the
   attacker's, for each unit there that is not moved and has this target, `tileCode` of its
   square, then of the target.
3. Step 5: `tileCode(targetX, targetY)`; then for each neighbour on the map, `unitsInSquare(x,
   y)`, then `zoneOfControl(defender, x, y)` (until a square of the defender's stops the loop).
4. Step 8.3, the computer defender's retreat search: for each try on the map, `tileCode(x, y)`,
   then `unitsInSquare(x, y)`.
5. Step 8.2's MAP, with a screen: `call(3534)`, then `call(3492)` once for the target and once
   for each attacker (with the pokes given there).

F uses `unitsInSquare`'s list (each entry's slot and side) and `zoneOfControl`'s `total` only.
It makes no pages object (it reads no result page), writes nothing for the routines into main
memory (no POKE of $08, $09, 800 or 837 around them), and calls no other routine.

## The draws

Every draw is `ctx.rnd()`, the same with or without a screen; the polls are `pollRnd(ctx)` (one
draw in the classic game, none in comparison mode). F draws nothing before its first `rndKey`.
For each battle found, in order:

1. `rndKey('battle', the byte TU, attacker, targetX, targetY)` (comparison mode).
2. The kender roll (step 3): one draw, always.
3. The surround roll (step 5): one draw, only when count reaches 8.
4. The fuzz (step 6): one draw for each defender of type 0, 1, 3, 4, 5 or 8, in list order, then
   one for each such attacker.
   (A battle of leaders and wizards only stops here: the next battle's draws follow.)
5. The attacker's orders: a computer attacker one draw (8.3, always); a human, one poll before
   each wait (its orders menu, MAP's space wait, the orders menu again).
   ABORT stops here.
6. The attacker's dragons (if asked): the computer one draw; a human one poll a wait.
7. ADVANCE? (a human attacker): one poll a wait.
8. The defender's orders: the computer none; a human one poll a wait.
9. The defender's dragons (if asked): the computer one draw (with `dragon-fear` on or off); a
   human one poll a wait.
10. DISPLAY BATTLE? (if asked): one poll a wait.

Nothing after DISPLAY BATTLE? draws. When no battle is left: `rndKey('combat end', the byte TU,
attacker)`, and no draw. H and I draw from the stream F last made current (`reading.md`).

## The fixes

Both are in the rules group (`src/engine/fixes.ts`), asked with `fixed(ctx, id)`; with
`ctx.originalBugs` both are off.

- **`computer-retreat`** (step 8.3, asked once per retreat search, only when a computer defender
  reaches it): the original never sets the search's direction (its V9442 is 0 there), so all
  eight tries look at DT's entry 0, the square (targetX + 0, targetY + 1) to the south, and the
  computer retreats exactly when that square is free (confirmed in the original: all
  neighbours open, RETREAT; only the south square sea, STAND; only the north sea, RETREAT; all
  but the south sea, RETREAT). Fixed: the eight neighbours of the target, d = 1 to 8. Only the
  decision changes: where retreating units go is H's, from all eight neighbours.
- **`dragon-fear`** (step 8.4, asked once per computer defender's dragon order): the original
  compares the draw itself, below 1, with 50 or 75, so a computer's defending dragons always use
  DRAGON FEAR. Fixed: the draw times 100, stored, so ATTACK 25% of the time, 50% when defTroops
  is above 100. One draw either way.

## Pauses

With a screen, only the message box's: `mark(0x4ef7)`, then `delay(4000 + 500 × the byte UN+30)`,
once for each message shown. No `work`.

## Where the remake throws

- Without `ctx.files`, at the first resumption, before anything (above).
- Nothing else in play. (The state block's `poke` refuses a value above 255: a troop word's high
  byte would need a side's troops of one type to reach 65,536, and step 11's division needs a
  side with nothing listed, which DISPLAY BATTLE? never allows.)

## What F leaves

**The state block, for H and I** (on the way to H):

| Bytes | What | Read by |
|---|---|---|
| UN+10, UN+11 | the defender's and the attacker's dragon orders (0 DRAGON FEAR, 1 ATTACK; 0 when not asked) | H |
| UN+12, UN+13 | the defender's and the attacker's orders (0–2) | H |
| UN+14, UN+15 | each side's figure total (with display only; else as step 2.1 left them, 0) | H, I |
| UN+16, UN+17 | defCount and attCount, cargo included | H |
| UN+18, UN+19 | the defender's and the attacker's bonus in percent, at most 200 | H |
| TU+2 | ADVANCE?: 1 yes, 0 no (a computer attacker 1) | H |
| TU+252 … | the defenders (defCount entries; cargo after its transport) | H |
| TU+299 … | the attackers (attCount entries; cargo after its transport) | H |
| NA+560 … NA+589, NA+590 … NA+619 | the defenders' and the attackers' cargo (255 for none) | H |
| TU+632 | the defender's strength in percent: 100, or the surround's | H |
| TU+633 | 1 for the results as text, 0 for the battle display | H |
| NA+200 … NA+319 | the display lists (30 for each side, 255 for none: step 10) | H, I |
| NA+260 … | the figures' units (with display only, step 11) | H, I |
| NA+500 … NA+559 | 255 (with display only) | I |

**How long the lists can be.** No count is capped by F. In play a listed square holds at most
11 units and a transport at most 10 (`docs/rules/movement.md`), so the lists stay well inside
their space, and no game is known to come near any of these limits. Past them the remake
makes every write as written, in order, and its later reads see what was written (no write
throws: every value is a unit number or slot, 0–254):
- the defenders, TU+252+defCount, reach the attackers' list (TU+299) at defCount 47, which step 4
  then writes over;
- the attackers, TU+299+attCount, reach TU+332 and TU+333 (the last slots, read by step 2.3's next
  search and step 13) at attCount 33;
- the cargo lists, NA+560+cargoCount (the defenders') and NA+590+cargoCount, run into each other
  at 30 and past NA+619 at 60 (step 2.1 resets only NA+560 … NA+619);
- the display lists, NA+200+30 × r+shown, run on at 30: the defender's into the attacker's, the
  attacker's into NA+260 … (the figures, which step 11 then writes over);
- the figures, filled, run into the other side's at 30 (each side's total is at most 30: 7 + 8 + 3
  + 6 + 6, or 7 + 8 + 9 + 6 on fortTerrain; filled can pass the total only by the at-least-once
  passes, one for each unit with a share of 0).

Scratch, also compared: UN+0 … (the last squares listed: UN+0 to UN+n − 1 of each listing; a square
with more than ten units reaches UN+10 on, before or after step 2.1's zeros as the order falls);
TU+272 … (cargo scans); TU+6 … TU+45 (the troop words, fuzzed); array 2 of every attacker and
attacking cargo unit (moved); $FCA7 (39 or 32 from the last box). Read only (in play; see the list lengths
above): TU, TU+1, TU+332, TU+333, TU+672 …, TU+94 …, the map, UN+20, UN+21, UN+23, UN+30, RX+51, the unit arrays, SL and
UD.

**At the end of the phase** (step 13): array 9 of the attacking side's units with a position and a
target row below 62 set to 63; TU+1 flipped. The battle bytes are as the last battle (or the
step 2.1 of the last search) left them.

**Main memory, with a screen**: the screen as last drawn (after a battle, cleared by step 9.4's
home and clear); 0, 44 and 45 from the last word printed (with the bytes the string print
writes, `screen.md`); 901–905 from the last box; after a MAP, 3225, 801, 798, 837, 843 and the
display's own bytes, $08 and $09 at the last attacker's square; the cursor; INVFLG normal.

**`say`:** `KENDER TAUNT SUCCESSFUL!` and `DEFENDER IS SURROUNDED!!`, each when its message is
shown.

## The waits, in order

All menus are `{ kind: 'menu', title, options, selected, side }`, the fields in that order, with
`selected` the selection at that yield; MAP's is `{ kind: 'space', screen: 'map' }` with no `side`.
No `unit`, `at`, `animate`, `prompt` or `playOn`. Each is preceded by one poll.

| When | title | options | starts at | side |
|---|---|---|---|---|
| a human attacker's orders (8.2) | `HIGHLORD ORDERS:` or `WHITESTONE ORDERS:` | `RETREAT`, `LIGHT`, `HEAVY`, `ABORT`, `MAP` | 2 | the attacker |
| MAP chosen | (`{ kind: 'space', screen: 'map' }`) | | | none |
| a human side's dragons (8.5) | that side's orders title | `DRAGON FEAR`, `ATTACK` | 0 | that side |
| a human attacker's ADVANCE? (8.6) | `ADVANCE?` | `NO`, `YES` | 1 | the attacker |
| a human defender's orders (8.2) | that side's orders title | `RETREAT`, `STAND`, `COUNTERATTACK`, `MAP` | 1 | the defender |
| DISPLAY BATTLE? (9) | `DISPLAY BATTLE?` | `NO`, `YES` | 0 | h (step 9.2.1) |

In order for one battle: the attacker's orders (with MAP and the orders again, as often as MAP is
chosen), its dragons, ADVANCE?; then the defender's orders (likewise), its dragons; then DISPLAY
BATTLE?. A computer side has none of its orders, dragons or ADVANCE? waits. **DISPLAY BATTLE? is
different:** it is asked whenever noDisplay is 0, whoever h is; the remake never tests whether
h is the computer's, so a battle between two computer sides with noDisplay 0 still yields it (with
its poll and `side` h, a computer side), and the battle's only polls are that wait's. So a battle
has no wait at all only when both sides are the computer's and noDisplay is 1, and F can then set
up several battles, or end the phase, without yielding. (In the classic game UN+21 is always 0,
the remake's computer Whitestone included, so both sides are the computer's only in a test.)

## Notes

- Cargo units appear both in the side's list and in its cargo list, so H counts them twice in the
  side totals (`docs/rules/combat.md`).
- A citadel can only be attacked by fliers, but the code checks only the last unit listed in the
  target square.
- The fuzz is about ±30%: INT(1 + troops × (7 + 6 × RND) ÷ 10). The computer's decisions use the
  fuzzed troop counts and the unfuzzed rough strength.
- ABORT drops the battle; the attackers stay marked as moved, and their targets are cleared only
  at the end of the phase (step 13).
- The remake is checked against the original in the emulator (`combat.original.test.ts`,
  `prompt-side.original.test.ts` and `combat-fuzz.original.test.ts` in `src/rewrite/`).

## Where the remake differs from the original

- The disk prompt at the end of the phase is left out; the message box's pause count; the
  variables and DRAW.F's working bytes are not in main memory.
- The original's POKEs of $08, $09, 800 and 837 around listing a square, each terrain lookup and
  the zone of control, which the remake does not make; its POKE 9 before each return; and its
  copying of a transport's cargo from TU+272 as it goes, which differs from the remake's only
  with more than 20 defenders listed before the transport.
- Not differences: the original reads TU+298 (always 0) to decide whether its key loops wait;
  its loops clear the keyboard strobe (the UI's business); its comparison of att with the
  unstored 10 × def (step 7) can take the other branch from the remake's comparison with the
  stored t, when storing would round up into the next whole number (`reading.md`): one
  defending infantry of 1 troop, surrounded (factor 35), against an att of 7, is above
  6.99999999953… in the original and equal to the stored 7 in the remake. Both branches give
  the same odds (100) whenever this happens, with no draw, write or print between, so nothing
  differs (checked on the ROM's FCOMP).
