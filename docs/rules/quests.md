# The quests (module W)

This is module W, the quest phase (module 23): for the side whose turn it is, the quest's delay
this turn (from its heroes, and from both sides' troops on subversion patrol), whether the party
is discovered, what becomes of each hero (captured, wounded, killed), the choice for each wounded
or captured hero (a menu for a human side, a roll for a computer side) and its outcome, the quest's
two counters, and the champion status display. Then module A. It is written for a reader who has
never seen the original, and gives what W does after every key: the state block, the screen, all
of main memory, RND and its count, with a screen and without one.

Conventions are `docs/rules/reading.md`'s, and this doc relies on it throughout (the waits, the
screen actions, the pauses, the draws, the variables that carry over, the FAC, and "The Applesoft
modules (U, W, G)": W is an Applesoft program, run by the ROM's interpreter, and its arithmetic
follows the compiled rule, division rounding its divisor first). The screen's calls are
`docs/rules/screen.md`'s, the pictures' `docs/rules/pictures.md`'s.

This doc gives the remake's behaviour, which follows the original (W's Applesoft listing, with
the programmers' REMs) except where "Where the remake differs from the original", near the end,
lists a difference. Citations are W's line numbers; they are citations only, and nothing here
needs them.

## Contents

- Terms and names
- What W uses of its context
- W's start, its exit, and what it leaves
- The screen's pieces
- Part 1: the start (lines 1–10, 1000)
- Part 2: the quest screen (lines 7000–7004)
- Part 3: the troops on subversion patrol (lines 7005–7100)
- Part 4: the heroes' ratings and the delay (lines 7120–7130)
- Part 5: the party discovered (lines 7500–7540)
- Part 6: each hero's fate (lines 7560–7700)
- Part 7: the menus, and the computer's choice (lines 8100–8180, 8400–8480, 8700–8780)
- Part 8: the outcomes (lines 8200–8245, 8500–8555, 8800–8855)
- Part 9: the quest's counters (lines 8990–9020)
- Part 10: the champion status display (lines 9100–9520)
- Part 11: the end (lines 9525–9550, 29000–29020)
- Every wait, in one table
- The messages and the pauses
- Without a screen
- The draws, in order, and comparison mode
- The write table
- Comparisons and the FAC
- Playing on past turn 30
- The limits
- Lines never reached
- Where the remake differs from the original
- Subversion's effect on the quest
- A worked example
- A study of the choices (not rules)

## Terms and names

- **Side 0** is the Highlord, **side 1** Whitestone. W works for the side whose turn it is, the
  byte TU+1, read once at W's start ("side" below; the original's PH). **The turn** is the byte
  TU, read once at W's start (the original's J).
- **The byte X** means the state block's byte at the address X, read with `ctx.state`'s `peek`
  and written with its `poke`. Every address W reads or writes in the state block lies in
  $D000–$FFFF; W has no stray read.
- **A computer side**: the byte UN+20+side is 1 (UN+20 for the Highlord, UN+21 for Whitestone).
  W reads it once, at W's start ("computer" below); the original reads it at each
  menu and at the end, and nothing in W changes it, so the two agree. Any other value (0, or
  anything but 1) is a human side. In the remake UN+21 stays 0 even when the computer Whitestone
  plays: it answers W's waits with keys, as a human.
- **The heroes** (the champions) are numbered 0 to 25: Whitestone's are 0 to 14, the Highlord's
  15 to 25. **The side's range** is 15 to 25 for side 0 and 0 to 14 for side 1 (the original's
  FOR from 15 − side × 15 to 25 − side × 11). Every loop over heroes goes up through the side's
  range.
- **The hero's byte**: the byte TU+544+n for hero n (the original works it out as
  86 + TU + 458 + n). It holds status × 10 + rating: **the status** QS = INT(byte ÷ 10), **the
  rating** UR = byte − 10 × QS (0–9). "Hero n's status becomes s" means: the byte TU+544+n =
  UR + 10 × s, with UR the byte's rating at that moment (the rating never changes).
- **The statuses** W knows (W's REMs and its DATA):

| Status | Meaning | Shown on the status display |
|---|---|---|
| 4 | wounded, not on the quest | WOUNDED : NOT ON QUEST |
| 5 | captured | CAPTURED: NOT ON QUEST |
| 6 | killed | KILLED |
| 7 | wounded, on the quest | WOUNDED : ON QUEST |
| 8 | OK, on the quest | OKAY    : ON QUEST |

  Every hero starts at status 8 in the campaign's data; the scenario's data has hero 1 at 4.
  Statuses 0–3 and 9 or more are never made by the game, but W handles them exactly (Part 6,
  Part 10).
- **The heroes who never take part**: 0, 3, 8, 9, 11, 12 and 13 (all Whitestone's). W skips them
  in Part 6 (no rolls, no menu, no draws), but they count in Part 4's ratings and are listed on the
  status display.
- **The quest's level**, the byte TU+570+side, 0–200 (W's REM: "TU+570,571=HL/WS TURN 0-200
  LEVEL"; TU+570 is the Highlord's, TU+571 Whitestone's). W's working copy is **the delay** DL.
- **The quest's counter**, the byte TU+572+side (TU+572 the Highlord's, TU+573 Whitestone's). It
  goes up by 1 each quest phase, and by 1 more or 1 less when the delay passes 200 or goes below 0
  (Part 9). The quest's progress is the counter less the turn less 1: lower is better (Part 10).
- **The unit arrays** W reads: MG = $D000, U1 = MG + 255, U2 = U1 + 255, … U6 = MG + 6 × 255. For
  unit u (0–254): troops CP = (the byte MG + u) + 256 × INT((the byte U1 + u) ÷ 128) (0–511); on
  patrol QU = INT((the byte U2 + u) ÷ 128) (bit 7: on subversion patrol); TY = INT((the byte
  U6 + u) ÷ 3), the type (5 a dragon), and SD = (the byte U6 + u) − 3 × TY, the side.
- **WL2's words**: the texts the string list routine prints (CALL 3537, `docs/rules/screen.md`,
  "DRAW.F's strings"). Word 0 is HIGHLORD, word 1 WHITESTONE; hero n's name is word 116 + n
  (with the game's data: 0 STURM, 1 BEREM, 2 LORAC, 3 ELISTAN, 4 GNOSH, 5 PAR SAL, 6 TANIS,
  7 MAQUESTA, 8 TASSLEHOF, 9 FLINT, 10 TIKA, 11 GOLDMOON, 12 RIVERWIND, 13 RAISTLIN, 14 CARAMON;
  15 TOADE, 16 WYRLLISH, 17 DRACART, 18 SKIE, 19 SLEET, 20 CYAN, 21 EMBER, 22 ONYX, 23 BLAIZE,
  24 LADONNA, 25 DALAMAR). W never reads the words itself: the screen prints them.

### W's variables

W's values are numbers but one text, all 0 (the text empty) when W starts, global to the module
(`reading.md`, "Variables"). This doc names them as the original does. Code may name them as it
likes, and may keep a value local where nothing later reads it.

| Name | What it holds |
|---|---|
| J | the turn (the byte TU), from W's start |
| PH | the side (the byte TU+1), from W's start |
| T | the moving side's troops on patrol, at most 400 (Part 3) |
| S | the other sides' troops on patrol, at most 1,200 (Part 3) |
| R | the sum of the side's heroes' ratings (Part 4) |
| DL | the delay: a number, not always whole (Parts 4, 5, 8, 9) |
| HS | 1 once the party has been discovered this turn, else 0 (set to 0 at Part 5; 1 at Part 5 or at a SEEK AID's discovery, Part 8) |
| H, N | the hero worked on (N = H in Part 6) |
| QS, UR | the hero's status and rating, as last read (Terms) and as Part 6 sets QS |
| WW | 1 when the hero was wounded (status 4 or 7) as Part 6 started on it |
| RZ | the computer's roll for the hero, RND × 100 stored (Part 6) |
| K | the menu's selection (0–2), then the counter (Part 9), then the display's row (Part 10), then the progress (Part 10) |
| L, KK, KY | the key reader's: the new selection, the old one, the key's code |
| A | the escape roll (Part 8), and scratch (the word printed, the menu's item, the pause loops) |
| A$ | the result's text (Part 8) |

The original also sets CC (1 for a captured hero), MZ (the byte TU+298, at line 10), the menu's
constants MX = 2, B = 3, C = 3, CU = 0, the unit fields of its GOSUBs (QL, SI, UM, OP and the
others), and R = 0 at line 9530. Nothing reads any of them in a way that changes what W does (MX,
B and C are the menu's wrap constants, given in Part 7). The remake keeps none of them, nor
needs to.

### W's DATA

W's DATA (lines 20000–20080) is read into a list V$(0) to V$(27) at the start (line 21000). The
remake has the texts written into its code, not read from the disk, with this table's values,
exactly (the spaces inside the status texts included):

| i | V$(i) | i | V$(i) | i | V$(i) | i | V$(i) |
|---|---|---|---|---|---|---|---|
| 0 | MAR/APR | 7 | REST | 14 | STAY | 21 | EXTREMELY WELL |
| 1 | MAY/JUN | 8 | SEEK AID | 15 | RESCUE | 22 | VERY WELL |
| 2 | JUL/AUG | 9 | REJOIN | 16 | WOUNDED : NOT ON QUEST | 23 | AHEAD OF SCHEDULE |
| 3 | SEP/OCT | 10 | REST PARTY | 17 | CAPTURED: NOT ON QUEST | 24 | ON SCHEDULE |
| 4 | WINTER | 11 | WITHDRAW | 18 | KILLED | 25 | BEHIND SCHEDULE |
| 5 | SPACE | 12 | SEEK AID | 19 | WOUNDED : ON QUEST | 26 | POORLY |
| 6 | BUTTON | 13 | ESCAPE | 20 | OKAY    : ON QUEST | 27 | VERY POORLY |

V$(16) is "WOUNDED", a space, a colon, a space, "NOT ON QUEST"; V$(17) has no space before its
colon; V$(19) is "WOUNDED : ON QUEST"; V$(20) is "OKAY", four spaces, a colon, a space, "ON
QUEST". Items 0–6 are never printed by the parts W reaches (Lines never reached). The menus use
7–9 (wounded, off the quest), 10–12 (wounded, on the quest) and 13–15 (captured); the status
display prints V$(12 + status) (16–20 for statuses 4–8); the progress line V$(21) to V$(27).

### W's names for the state

For the record (the programmers' own names, lines 6–7 and 90–102; nothing here is needed to write
W): MG/MQ are U0/U1 (CP troops, QL quality, SI item), OQ is U2 (QU on subversion patrol, bit 7;
UM moved, bit 6; OP), NE is U3 (EM carrying or carried, bit 7; SC patrol; NA nation), SP is U4 (FK
fort level, SN race), FU is U5 (FT fatigue, NU ordinal), UT is U6 (TY type, SD side), PT, AX, AY
are U7, U8, U9 (slot, target x, target y), SH the side slot lists; TU+570/571 the "HL/WS TURN 0-200
LEVEL", TU+572/573 the "HL/WS TURN DIFF. QUEST", DL the "DELAY QUEST COUNTER".

## What W uses of its context

- `ctx.state`, `ctx.rnd`, and `ctx.screen` (absent headless). Not `ctx.tables`: W calls no map
  routine.
- `ctx.files`, with a screen only: the files AP, P2, P4, P5 and P6, asked for by those plain
  names, each just before it is written into main memory (below). W assumes the field is given
  when there is a screen (it fails without it). Headless, no file is asked for.
- `ctx.say`, when given: the texts under "The messages and the pauses".
- **The pictures**: with a screen, W makes one pictures object at its start with `createPictures`
  from `src/rules/screen/pictures.ts`, called with `ctx.screen` (`reading.md`, "How a new module
  reaches the foundations"); its `init` and `step` are screen actions. Headless, none.
- `fac` (`src/engine/applesoft/fac.ts`) for the formulas with RND in them and those on DL once a
  draw has gone into it (DL + 2, DL − 100, ABS(100 + DL): "Comparisons and the FAC"); `drawBox` (`src/engine/rules/context.ts`) headless only.
- Nothing else: not `rndKey` (W names no stream), not `pollRnd` (W's waits draw with `ctx.rnd`
  itself, below), not the fixes, the stray readers, `saveDisk`, `playOn` or the rest. W ignores
  `entry`.

**What W exports**: the module start, `questPhase` (registered as module 23), and `W_PASS_CYCLES`,
the number 1818: the cycles one pass of W's pause loop takes (measured in the original: a median
of 1,818 cycles a pass). W passes it to every `delay` it makes, and the computer Whitestone's
presenter (`src/rules/computer/presenter.ts`) imports it to time W's champion display for a
computer side.

## W's start, its exit, and what it leaves

- **The start.** W is module 23 (`Module.Quests`). It does nothing until its first resumption
  (`reading.md`, "The module's entry"); then it runs Parts 1 to 11 in order, yielding at each
  wait. Whatever module came before (P, in play), the start is the same.
- **The exit.** W always returns **1** (`Module.Reinforcements`, module A), after Part 11. With a
  screen, its last action is main memory 9 = 1 (the original's POKE 9,1 for A's loader). W writes
  neither UN nor UN+1 nor main memory 880.
- **What W leaves in the state block**: the side's heroes' bytes (TU+544+n), the quest's level
  (TU+570+side) and counter (TU+572+side), and $FCA7 = 39 (the last box's right column). Nothing
  else. Module Q reads both counters for its year's news events (`docs/rules/turn-start.md`, the
  quest terms), and S reads the heroes' statuses for the score (`docs/rules/status.md`).
- **What W leaves in main memory** (with a screen): AP at 17000, the last picture written at
  18000, and the screen's and the pokes' bytes ("The write table").

## The screen's pieces

Each is a sequence of screen actions (`reading.md`, "Screens"), skipped headless, but for the
result's `say`, which is made with or without a screen.

- **A word w** (line 26): main memory 0 = w, main memory 44 = 83, main memory 45 = 222 (each a
  `poke` on the screen; 83 + 256 × 222 is WL2.DAT's address, $DE53), then `call` 3537.
- **The whole window cleared** (line 22): main memory 32 = 0, 33 = 40, 34 = 0, 35 = 24 (in that
  order), `home`, `call` 3528.
- **The panel's window cleared** (line 16): main memory 32 = 1, 33 = 24, 34 = 5, 35 = 11, `home`,
  `call` 3528.
- **The lower window cleared** (line 17): main memory 32 = 1, 33 = 39, 34 = 13, 35 = 23, `home`,
  `call` 3528.
- **The short pause** (line 25): `normal`, then `delay` with 2500 + 500 × (the byte UN+30), the
  kind `'applesoft'`, and `W_PASS_CYCLES` (1818). The byte UN+30 is read at the time.
- **The long pause** (line 24): `normal`, then `delay` with 6000 + 1000 × (the byte UN+30),
  `'applesoft'`, 1818.

  Both are the original's FOR A = 0 TO n: the remake passes n, not the n + 1 passes the loop
  runs (`reading.md`, "Pauses"; Where the remake differs from the original, 3).
- **A picture P** (lines 556, 565, 580, 7635): the file P's bytes written into main memory from
  18000 on, byte by byte (the byte i of the file at 18000 + i, as the loaders' `recall` writes
  main memory with a screen: not through the screen's `poke`; calling `loader.recall` from
  `src/rules/frame/loader.ts` with `ctx.state`, the file's bytes, 18000 and `ctx.screen` writes the
  same bytes, every address being below $C000); then the pictures' `init` with 17009; then its `step`, once. The
  pictures are P2 (the quest), P4 (captured; 768 bytes, so the 256 bytes after it keep the last
  1,024-byte picture's tail), P5 (wounded) and P6 (killed). W's pictures never animate: no wait
  carries `animate`, and W never steps a picture again.
- **Hero n's panel** (lines 540–565), with the hero's status QS and rating UR as they are then:
  1. the panel's window cleared; the lower window cleared;
  2. `vtab` 6, `htab` 3, the word 116 + n;
  3. `vtab` 8, `htab` 3, print "RATING: " (the line not ended), `num` UR;
  4. `vtab` 10, `htab` 3, the word 116 + n;
  5. if QS is 5: print " CAPTURED!!" (not ended), then the picture P4; otherwise: print
     " WOUNDED!!" (not ended), then the picture P5.

  No `inverse` or `normal` is made: the video is what the step before left (normal, in every
  place the panel is drawn).
- **A result** (line 600), for hero n and a text: `say` the text (when `ctx.say` is given; the
  text alone, without the name or the leading space); `vtab` 20, `htab` 3, the word 116 + n; print
  a space followed by the text (not ended); the short pause. A second result for the same hero
  (HEALED!! then DISCOVERED!!) is printed over the first, at the same place.
- **A menu's item a** (lines 8180, 8480, 8780), for a = 0, 1, 2: `vtab` 18; `htab` the item's
  column; print the item's text and end the line (`print`, then `cr`); `normal`. The items:

| Menu | Item 0 | Item 1 | Item 2 | Columns |
|---|---|---|---|---|
| wounded, off the quest (8100) | REST | SEEK AID | REJOIN | 3, 9, 19 |
| captured (8400) | ESCAPE | STAY | RESCUE | 3, 11, 17 |
| wounded, on the quest (8700) | REST PARTY | WITHDRAW | SEEK AID | 3, 15, 25 |

  (The original's columns are 3 + 6 × (a = 1) + 16 × (a = 2), 3 + 8 × (a = 1) + 14 × (a = 2) and
  3 + 12 × (a = 1) + 22 × (a = 2); the texts are V$(7 + a), V$(13 + a), V$(10 + a).)

## Part 1: the start (lines 1–10, 1000)

1. With a screen: AP's bytes written into main memory from 17000 on (the file AP, 928 bytes, byte
   i at 17000 + i), then P2's from 18000 on (the file P2, 1,024 bytes), both byte by byte as the
   picture's are; then the whole window cleared. (Line 5's two RECALLs, then line 8's clearing.)
   W makes its pictures object here or earlier (making it draws nothing).
2. J = the byte TU; PH = the byte TU+1; computer = (the byte UN+20+PH is 1). (The order of these
   reads against step 1 does not matter: nothing in step 1 writes the state block.)

The original also sets ONERR GOTO 6 (line 1), works out its array bases, reads its DATA, and reads
MZ = the byte TU+298 (line 10); none of this changes anything a later step reads (Where the
remake differs from the original, 1).

## Part 2: the quest screen (lines 7000–7004)

With a screen, in this order:

1. `vtab` 3, `htab` 7 − PH (7 for the Highlord, 6 for Whitestone), the word PH (HIGHLORD or
   WHITESTONE), print " QUEST" (not ended), `normal`. No `inverse` or `normal` before: the title
   is printed in whatever video the screen has (normal in play).
2. Four boxes: `boxAt` (0, 0, 39, 23), then (0, 12, 39, 12), then (25, 0, 39, 12), then
   (0, 4, 25, 12) (left, top, right, bottom).
3. The pictures' `init` with 17009, then `step` once: P2, loaded at Part 1, is drawn.

Headless: `drawBox` with 39, 39, 39 and 25, in that order, for the four boxes (so $FCA7 is 25
after this part, with a screen too, by the last box). Nothing else.

## Part 3: the troops on subversion patrol (lines 7005–7100)

S = 0 and T = 0. For each unit u from 0 to 254, in order:

1. If QU (bit 7 of the byte U2 + u) is 0, the unit is skipped.
2. Otherwise read TY, SD and CP (Terms).
3. If SD = PH (the moving side): T = T + CP × (TY ≠ 5) + CP × 70 × (TY = 5); then if T > 400, T =
   400.
4. Otherwise (SD is the other side, or 2): S = S + CP × (TY ≠ 5) + CP × 75 × (TY = 5); then if
   S > 1200, S = 1200.

So a dragon counts its troops 70 times for its own side and 75 times for the enemy; each sum is
capped after each unit is added. Every unit number is looked at, whatever its slot, on or off the
map. All whole numbers: no FAC.

## Part 4: the heroes' ratings and the delay (lines 7120–7130)

1. **R** = 0; for each hero n of the side's range, in order (the heroes who never take part
   included): R = R + (QS = 8) × UR − 3 × (QS = 7), with n's QS and UR. So R adds the rating of
   every hero OK on the quest and takes 3 for every hero wounded on it. R can be negative.
2. **The delay**, one draw:

   DL = (the byte TU+570+PH) + 2 × PH − INT((R + RND × R) ÷ 15) − INT(T ÷ 70) + INT(S ÷ 80)

   - RND is drawn here. R + RND × R is worked out as the original's statement says: RND × R
     (RND drawn, times R) in the FAC unrounded, R plus it, and the sum **stored** (rounded) as
     the left operand of the division; then divided by 15 and INT taken. (`fac`: start with R,
     multiply by the RND drawn, add R, store; then start with 15, divide the stored sum by it,
     INT, store.)
   - INT is the largest whole number not above its argument: for a negative R the term is
     negative (INT of −0.4 is −1), so the delay grows by it.
   - INT(T ÷ 70) and INT(S ÷ 80) are exact quotients of whole numbers.
   - The sum is taken left to right; every term is whole, so DL is whole here. It can be below 0
     or above 200.

   Whitestone's quest is 2 slower each turn by the 2 × PH term.

## Part 5: the party discovered (lines 7500–7540)

1. HS = 0. (The original reads PH again from TU+1 here; it is unchanged.)
2. **The discovery roll**, one draw, always: x = RND × 100, stored (rounded: the left side of a
   comparison is pushed rounded). The party is **not** discovered if x < 100 − INT(J ÷ 3), or if
   J < 6 (both tests made; the draw is made even when J < 6). So from turn 6 on, the party is
   discovered when x ≥ 100 − INT(J ÷ 3).
3. **Discovered:**
   1. `say` "PARTY DISCOVERED BY ENEMY!!" (when given).
   2. With a screen: `vtab` 19, `htab` 7, `inverse`, print "PARTY DISCOVERED BY ENEMY!!" (not
      ended), `normal`; the short pause (which makes its own `normal` first).
   3. HS = 1.
   4. One draw: DL = DL + 20 + RND × 20 (DL + 20 stored; RND × 20 in the FAC; their sum stored).

## Part 6: each hero's fate (lines 7560–7700)

For each hero H of the side's range, in order (N = H): the Highlord's 15 to 25 (all of whom get
past step 1), or Whitestone's 0 to 14 (of whom only 1, 2, 4, 5, 6, 7, 10 and 14 get past step 1).

1. **Skipped heroes.** If N is 0, 3, 8, 9, 11, 12 or 13, nothing at all is done for it (no roll,
   no RZ, no screen): on to the next hero.
2. Read QS and UR from the hero's byte. WW = 1 if QS is 4 or 7, else 0.
3. **If QS is 5 or 6** (captured or killed), go to step 6 (no capture or hurt roll).
4. **The capture roll**, one draw: x = RND × 100, stored. If x > 98 − 5 × HS + 2 × (J < 5): the
   hero's status becomes 5 (captured), QS = 5, and go to step 6. (Nothing is drawn or said here;
   the menu at step 7 shows it.)
5. **The hurt roll**, one draw: x = RND × 100, stored. If x < 97 − 5 × HS + 3 × (J = 1), nothing
   happens (go to step 6). Otherwise the hero is hurt:
   - **WW = 0** (it was not wounded): its status becomes 7 (wounded, on the quest), QS = 7.
     Nothing is drawn or said here (the menu at step 7 shows it).
   - **WW = 1** (wounded already, status 4 or 7): it is **killed** (line 7630):
     1. `say` "KILLED!!" (when given).
     2. With a screen: the hero's panel (with QS as it still is, 4 or 7: " WOUNDED!!" and P5);
        `vtab` 16, `htab` 3, `inverse`, the word 116 + N, print " KILLED!!" (not ended); the
        picture P6; the short pause (its `normal` first).
     3. WW = 0; the hero's status becomes 6, QS = 6.
6. **RZ**, one draw, for every hero not skipped at step 1, whatever happened above, and for a
   human side too (its value is then never used): RZ = RND × 100, stored.
7. **K = 0**, then by QS:
   - QS 4, or 9 or more: the menu "wounded, off the quest" (Part 7). (The original's ON 1 + QS
     GOTO has nine targets; for QS of 9 or more it falls through to the next line, which is this
     menu.)
   - QS 5: the menu "captured".
   - QS 7: the menu "wounded, on the quest".
   - QS 0, 1, 2, 3, 6 or 8: nothing more for this hero.

Then the next hero; after the last, Part 9.

So a hero captured or wounded this turn gets its menu at once, the same turn; a hero killed this
turn gets none. A hero that was already captured gets the captured menu every turn until it
escapes or dies (STAY leaves it captured). Heroes off the quest (status 4) can still be captured or
hurt (and so killed, being wounded).

## Part 7: the menus, and the computer's choice (lines 8100–8180, 8400–8480, 8700–8780)

The three menus work the same way; only their items, columns and the computer's thresholds differ.
For the hero N:

1. With a screen: **the hero's panel** (with QS: CAPTURED!! and P4 for the captured menu, WOUNDED!!
   and P5 for the others).
2. With a screen: **the items**, a = 0, 1, 2 in turn: for a = 0 (= K), `inverse` first; then the
   menu's item a (which ends with `normal`). So item 0 is in inverse, items 1 and 2 normal.
3. **A computer side**: K = the computer's choice, worked out from RZ (each comparison 1 or 0):

| Menu | K | So |
|---|---|---|
| wounded, off the quest | (RZ > 20) + (RZ > 90) | REST up to 20, SEEK AID above 20 to 90, REJOIN above 90 |
| captured | (RZ > 80) + (RZ > 90) | ESCAPE up to 80, STAY above 80 to 90, RESCUE above 90 |
| wounded, on the quest | (RZ > 5) + (RZ > 15) | REST PARTY up to 5, WITHDRAW above 5 to 15, SEEK AID above 15 |

   No wait, no draw, nothing more drawn (the menu stays with item 0 in inverse: the choice is not
   shown). On to the outcome (Part 8).
4. **A human side**: the menu's key loop.
   1. **The wait**: one draw with `ctx.rnd` (its value unused: the original's line 51 polls RND
      into A while no key is down), then yield `{ kind: 'menu', title: 'HERO', options, selected:
      K }`, with `options` the menu's three item texts in order (["REST", "SEEK AID", "REJOIN"],
      ["ESCAPE", "STAY", "RESCUE"] or ["REST PARTY", "WITHDRAW", "SEEK AID"]). No `side`, `unit`
      or `at`. The draw is made in comparison mode too, from the current stream.
   2. **The key** (KY, its code):
      - **space (32)**: K is chosen; on to the outcome (Part 8).
      - **the left arrow (8) or J (74)**: L = K − 1; **the right arrow (21) or K (75)**: L = K + 1;
        **the down arrow (10) or M (77)**: L = K + 3; **the up arrow (11) or I (73)**: L = K − 3.
        Then: if L < 0, L = L + 3, and then (only in that case) if L > 2, L = L − 3; then, in
        any case, if L > 2, L = L − 3, and then (only in that case) if L < 0, L = L + 3. So left
        and right move one item with wrapping (0 → 2, 2 → 0), and up and down leave L = K.
      - **any other key** (small letters included): the same wait again (back to 4.1, with its
        draw), nothing drawn, nothing changed.
   3. After a moving key: KK = K, K = L; with a screen, the item KK drawn again (the video is
      normal, so it is drawn normal), then `inverse`, then the item K (which ends with `normal`).
      Up and down therefore draw the same item twice, normal and then inverse. Back to 4.1.

## Part 8: the outcomes (lines 8200–8245, 8500–8555, 8800–8855)

By the menu and K. "Roll" is one draw, x = RND × 100, stored (rounded) and compared with a whole
number. "Healed" means the hero's status becomes 8 (OK, on the quest). "A result" is the
screen's piece of that name (which says the text, prints it and pauses). The order within each
row is exact, writes and screen included. After each, on to the next hero (Part 6).

**Wounded, off the quest (QS 4, or 9 and up):**

| K | Choice | What happens, in order |
|---|---|---|
| 0 | REST | Roll. x > 40: a result RECOVERING!! (the status is unchanged). Otherwise: healed, then a result HEALED!!. |
| 1 | SEEK AID | Roll. x > 60: a result RECOVERING!!. Otherwise: healed; a result HEALED!!; a second roll: if x < 80, nothing more; otherwise HS = 1, one draw DL = DL + 5 + RND × 5, and a result DISCOVERED!!. |
| 2 | REJOIN | DL = DL + 2. Roll. x > 20: a result RECOVERING!!, then the status becomes 7 (wounded, on the quest). Otherwise: healed, then a result HEALED!!. |

**Captured (QS 5):**

| K | Choice | What happens, in order |
|---|---|---|
| 0 | ESCAPE | One draw: A = RND × 100 − UR × 2 (RND × 100 stored as the left operand; UR × 2 subtracted; A stored). A > 40: a result ESCAPE FAILED!!. Else A < 15: the status becomes 8, then a result ESCAPED!!. Else A < 30: the status becomes 4, then a result ESCAPED & WOUNDED!!. Otherwise: the status becomes 6, then (with a screen) the picture P6, then a result KILLED!!. |
| 1 | STAY | Nothing. |
| 2 | RESCUE | One draw: DL = DL + 5 + RND × 5. Then a second draw: A = RND × 100, stored. A > 70: a result ESCAPE FAILED!!. Else A < 35: the status becomes 8, then ESCAPED!!. Else A < 65: the status becomes 4, then ESCAPED & WOUNDED!!. Otherwise: the status becomes 6, the picture P6, then KILLED!!. |

**Wounded, on the quest (QS 7):**

| K | Choice | What happens, in order |
|---|---|---|
| 0 | REST PARTY | Roll. x > 20: DL = DL + 2, then a result RECOVERING!! (the status is unchanged). Otherwise: healed, then a result HEALED!!. |
| 1 | WITHDRAW | Roll. x > 60: a result RECOVERING FROM WOUNDS!!, then the status becomes 4 (wounded, off the quest). Otherwise: healed, then HEALED!!. |
| 2 | SEEK AID | Roll. x > 40: a result RECOVERING!!, then the status becomes 4. Otherwise: healed; HEALED!!; a second roll: if x < 80, nothing more; otherwise HS = 1, one draw DL = DL + 5 + RND × 5, and a result DISCOVERED!!. |

The arithmetic: DL + 2 is stored; DL + 5 + RND × 5 is DL + 5 stored, RND × 5 in the FAC, their sum
stored (as Part 5's DL + 20 + RND × 20). UR in the escape is the hero's rating. Where a write and
a result are both made, the order is as given: some writes come before the result's pause, some
after. HS set to 1 here raises the capture and hurt chances of the heroes after this one (Part 6,
steps 4 and 5), the same turn.

## Part 9: the quest's counters (lines 8990–9020)

After the last hero:

1. K = the byte TU+572+PH.
2. If DL < 0: DL = ABS(100 + DL) (100 plus DL in the FAC, ABS, stored), and K = K − 1.
3. Then, if DL > 200: DL = DL − 100 (stored), and K = K + 1. (This test is made after step 2,
   so a DL below −300 goes through both.)
4. Then, if DL < 0 or DL > 200: DL = 100.
5. The byte TU+572+PH = K + 1; then the byte TU+570+PH = INT(DL).

So, by the delay DL after the last hero (the level is always INT of the final DL):

| DL | The counter goes up by | The level |
|---|---|---|
| 0 to 200 | 1 | DL |
| below 0, down to −300 | 0 (the quest gains a turn) | ABS(100 + DL): −30 gives 70, −150 gives 50, −300 gives 200 |
| below −300, down to −400 | 1 (steps 2 and 3 both) | ABS(100 + DL) − 100: −350 gives 150 |
| below −400 | 1 (steps 2 and 3 both) | 100 (step 4) |
| above 200, up to 300 | 2 (the quest loses a turn) | DL − 100 |
| above 300 | 2 | 100 (step 4) |

The counter's byte must stay 0–255: K + 1 is 256 only if the counter was 255 (or 254 with DL
above 200), which no game reaches (Where the remake differs from the original, 5: the remake's
`poke` then refuses it, and the game stops). K + 1 is never below 0 (a counter of 0 with DL
below 0 gives 0).

## Part 10: the champion status display (lines 9100–9520)

With a screen, in this order:

1. The whole window cleared; then `home`, `call` 3528 again; then `boxAt` (0, 0, 39, 23).
2. Main memory 32 = 1, 33 = 39, 34 = 1, 35 = 23 (no clearing).
3. `vtab` 2, `htab` 3, the word PH, print " CHAMPION STATUS DISPLAY" and end the line (`print`,
   `cr`).
4. `boxAt` (0, 0, 39, 2).
5. The row r = 4; for each hero n of the side's range, in order (all of them, the skipped ones
   included), with its QS and UR as the hero's byte now holds them:
   1. `vtab` r, `htab` 3, the word 116 + n;
   2. `vtab` r, `htab` 13, print "(" (not ended), `num` UR, print ")" (not ended);
   3. `vtab` r, `htab` 18, print V$(12 + QS) and end the line (`print`, `cr`);
   4. r = r + 1.

   V$(12 + QS) is the status's text for 4–8 (Terms). For the statuses the game never makes it is
   still V$(12 + QS): SEEK AID, ESCAPE, STAY or RESCUE for 0–3, and the progress texts V$(21) to
   V$(27) for 9–15. For 16 or more (a byte of 160 or more) the remake prints an empty text, then
   `cr` (the original stops with an error there: Where the remake differs from the original, 4).

   The Highlord's 11 heroes take rows 4–14, Whitestone's 15 rows 4–18.
6. **The progress line** (lines 9500–9520): `vtab` 20, `htab` 3. The progress d = (the byte
   TU+572+PH, as Part 9 just wrote it) − J − 1. The line's text is V$(21 + (d > −3) + (d > −2) +
   (d > −1) + (d > 0) + (d > 1) + (d > 2)):

| d | Text |
|---|---|
| −3 or less | EXTREMELY WELL |
| −2 | VERY WELL |
| −1 | AHEAD OF SCHEDULE |
| 0 | ON SCHEDULE |
| 1 | BEHIND SCHEDULE |
| 2 | POORLY |
| 3 or more | VERY POORLY |

   Then `inverse`, print "QUEST IS PROCEEDING " (with its trailing space; not ended), print the
   text, `cr`. The video stays inverse.

Headless: `drawBox` with 39, twice (for the two boxes), and nothing else; d and its text are not
needed.

## Part 11: the end (lines 9525–9550, 29000–29020)

1. **A computer side**: with a screen, the long pause (its `normal` first). No wait.
2. **A human side**:
   1. With a screen: `vtab` 22, `htab` 3, print "PRESS <SPACE> TO CONTINUE" (not ended), still
      in inverse (no `normal` before it).
   2. **The wait**: one draw with `ctx.rnd` (unused, as at the menus), then yield `{ kind:
      'space', screen: 'champions' }` (no `animate`, no `side`). Space (32) goes on; any other key
      brings the same wait again, with its draw, nothing drawn.
3. With a screen: the whole window cleared (main memory 32 = 0, 33 = 40, 34 = 0, 35 = 24, `home`,
   `call` 3528), then main memory 9 = 1. No `normal`: for a human side the video is still inverse
   as W ends.
4. Return 1.

## Every wait, in one table

W's only waits, in the order they come. None has `side`: the side moving answers them (the Play
page's owner rule). Each is preceded by one draw with `ctx.rnd`, every time it is yielded (again
after an ignored key too), in the classic game and in comparison mode alike (`reading.md`, "RND
while waiting for a key": W's row).

| Where | The wait | Keys that act |
|---|---|---|
| a hero's menu, human side (Part 7) | `{ kind: 'menu', title: 'HERO', options: the menu's three texts, selected: K }` | space; the left and right arrows, J, K (move, wrapping); the down and up arrows, M, I (redraw the same item) |
| the status display, human side (Part 11) | `{ kind: 'space', screen: 'champions' }` | space |

A computer side has no wait at all in W. Headless, the waits are the same, in the same order,
with the same fields (no `animate` in either case).

## The messages and the pauses

Every text W gives `ctx.say` (when given), in order of where it can come:

| Text said | Where | Said |
|---|---|---|
| PARTY DISCOVERED BY ENEMY!! | Part 5 | before its line is printed |
| KILLED!! | Part 6, a wounded hero hurt again | before the panel |
| RECOVERING!!, RECOVERING FROM WOUNDS!!, HEALED!!, DISCOVERED!!, ESCAPED!!, ESCAPED & WOUNDED!!, ESCAPE FAILED!!, KILLED!! | Part 8, each result | at the result's start, before its line (for an escape's KILLED!!, after the picture P6) |

Nothing else is said: not the menus, the panel, the status display or the progress line. `say` is
called with or without a screen.

The pauses, each a `delay` with the kind `'applesoft'` and 1818 cycles a pass (`W_PASS_CYCLES`),
each preceded by `normal`:

| Pause | Passes | Where |
|---|---|---|
| the short pause | 2500 + 500 × UN+30 | after PARTY DISCOVERED BY ENEMY!!; after a hero's KILLED!! line (Part 6); after every result (Part 8) |
| the long pause | 6000 + 1000 × UN+30 | a computer side's status display (Part 11) |

The pictures' `step` makes its own pause (`docs/rules/pictures.md`, "The pause"), at each picture
drawn. W has no `work` and no `mark`.

## Without a screen

Headless (`ctx.screen` absent), W:

- yields the same waits, in the same order, with the same fields;
- makes the same draws, the waits' included;
- makes every change to the state block, with the same values and in the same order;
- calls `say` the same;
- writes the state block's $FCA7 with `drawBox` in place of each box: 39, 39, 39, 25 at Part 2,
  and 39, 39 at Part 10 (so $FCA7 is 25 at every hero's menu and 39 at the status display's wait,
  as with a screen);
- asks for no file, makes no pictures object, makes no pause, writes no main memory (no AP or
  pictures, no pokes 0, 9, 32–35, 44, 45) and reads none.

## The draws, in order, and comparison mode

In order, as they come:

1. Part 4: the delay's RND (one draw).
2. Part 5: the discovery roll (one draw, always); if discovered, after the pause, the delay's RND
   × 20 (one draw).
3. For each hero of the side's range in order, not one of the seven skipped:
   1. if its status is not 5 or 6: the capture roll; and if not captured, the hurt roll;
   2. RZ (one draw);
   3. with a menu, a human side: one draw before each yield of the menu's wait;
   4. the outcome's draws (Part 8): REST, REST PARTY, WITHDRAW, REJOIN: one; SEEK AID: one, then
      if healed one more, then if discovered one more (the delay's); ESCAPE: one; STAY: none;
      RESCUE: two (the delay's, then the roll).
4. Part 11, a human side: one draw before each yield of the space wait.

Nothing else draws. W calls no `rndKey`: in comparison mode every draw, the waits' included, comes
from the stream the driver made current at W's start, `('module', 23, the byte TU, the byte TU+1)`
(`reading.md`, "Comparison mode"). In the classic game each draw is the next of the one stream.
The driver's think time after each key (45 passes a second for W, `reading.md`) is the driver's,
not W's.

## The write table

### W's variables

| Variable | Written at | Read at |
|---|---|---|
| J | Part 1 (the byte TU) | Parts 5, 6 (steps 4, 5), 10 (the progress) |
| PH | Part 1 (the byte TU+1) | everywhere the side is used |
| computer | Part 1 (the byte UN+20+PH = 1) | Parts 7, 11 |
| T, S | Part 3 | Part 4 |
| R | Part 4 | Part 4 |
| DL | Part 4; Part 5 (discovered); Part 8 (REJOIN, REST PARTY's RECOVERING, SEEK AID's discovery, RESCUE); Part 9 | Parts 5, 8, 9 |
| HS | Part 5 (0; 1 if discovered); Part 8 (1 at a SEEK AID's discovery) | Part 6, steps 4 and 5, for every later hero |
| QS, UR | Part 6, step 2 (the hero's byte); QS = 5, 7 or 6 at steps 4 and 5 | Part 6 step 7 (the menu), the panel, Part 8 (UR in the escape); Part 10 rereads each hero's byte |
| WW | Part 6, step 2; 0 after a killing | Part 6, step 5 |
| RZ | Part 6, step 6 | Part 7, a computer side |
| K | Part 6, step 7 (0); Part 7 (the choice); Part 9 (the counter); Part 10 (the row, then the progress d) | Part 7, Part 8; Part 9; Part 10 |
| L, KK | Part 7 | Part 7 |

### The state bytes W writes

| Byte | Written | Value |
|---|---|---|
| TU+544+n, n in the side's range, not one of the seven | Part 6 (captured 5, wounded 7, killed 6); Part 8 (8, 7, 4, 6) | UR + 10 × the new status |
| TU+572+PH | Part 9, step 5 (first) | K + 1, 0–255 in every game (256 stops the game: Part 9) |
| TU+570+PH | Part 9, step 5 (second) | INT(DL), 0–200 |
| $FCA7 | each box (Parts 2 and 10), by `boxAt` with a screen, by `drawBox` headless | the box's right column |

W reads, besides: TU, TU+1, UN+20+PH (once each, Part 1); UN+30 at each pause, with or without
a screen (W works out the pause's passes before the pause is skipped headless; a read changes
nothing, so it may be read with a screen only); the bytes MG + u, U1 + u, U2 + u,
U6 + u for every u from 0 to 254 (Part 3); TU+544 to TU+569 for the side's range (Parts 4, 6, 8,
10); TU+570+PH (Part 4); and TU+572+PH (Part 9, and again, with a screen, for the progress in
Part 10).

### Main memory W writes (with a screen)

Beside what the screen's calls and the pictures write (`docs/rules/screen.md`,
`docs/rules/pictures.md`; `boxAt` writes 901–905): 17000–17927 (AP, at Part 1); 18000 on (P2 at
Part 1, then each picture as it is drawn: 1,024 bytes, or 768 for P4); 0, 44, 45 (each word); 32,
33, 34, 35 (each window); 9 (1, at the end). Nothing else: none of W's variables, nor the
interpreter's own bytes (Where the remake differs from the original, 1).

## Comparisons and the FAC

Every value W works out is whole but the rolls, RZ, the escape's A and the delay DL once a draw has
gone into it. Each formula, as the original's statement has it (the Applesoft rule, `reading.md`:
the left operand pushed rounded, the right operand the FAC unrounded, an assignment rounds,
division rounds its divisor):

| Formula | How it is worked out |
|---|---|
| (R + RND × R) ÷ 15 | RND drawn, times R, in the FAC; R plus it; that sum stored (the left of ÷); divided by 15; INT; stored |
| a roll, RND × 100 compared with a whole number | RND × 100 stored (the comparison's left side is pushed rounded), then compared |
| RZ = RND × 100 | stored |
| DL + 20 + RND × 20, DL + 5 + RND × 5 | DL + 20 (or 5) stored; RND × 20 (or 5) in the FAC; the sum stored |
| DL + 2, DL − 100 | stored |
| A = RND × 100 − UR × 2 | RND × 100 stored; UR × 2 in the FAC; the difference stored |
| A = RND × 100 (the rescue) | stored |
| ABS(100 + DL) | 100 plus DL in the FAC; ABS; stored |
| INT(DL) | the byte written |

W works out each the same way, through `fac`. Every comparison in W has a stored
number or a whole number on its left and a whole number on its right (DL < 0, DL > 200, A > 40,
RZ > 20 and the rest), so no comparison has a FAC with a rounding byte on its right: FCOMP's carry
case cannot arise, and comparing the stored values exactly is right. **FAC findings: none new**; the
interpreter's rule was checked in the original's own interpreter (`reading.md`, "The Applesoft
modules").

## Playing on past turn 30

W reads no table by the turn, the year or the season (its season texts, V$(0) to V$(4), are never
printed). Past turn 30 (up to turn 200, `GameOptions.playOnOffered`) its formulas go on as written:

- the discovery chance grows with INT(J ÷ 3): at turn 31 the party is discovered when the roll is
  90 or more, at turn 200 when it is 34 or more;
- J < 5 and J = 1 (the capture and hurt bonuses) are false;
- the counter keeps going up by 1 a turn (2 or 0 with the delay's passes: Part 9's table), and
  the progress line compares it with the turn as before. Its byte stays below 256 in any game
  that keeps the counter near the turn: on schedule, the counter equals the turn as W starts
  (both starting data hold it one above the turn byte, which module Q moves on before W: the
  campaign's turn byte 0 and counter 1, the scenario's 6 and 7), so at turn 200 it is near 200.

## The limits

- **The seven heroes who never take part** (Whitestone's 0, 3, 8, 9, 11, 12, 13) are never
  written by W, nor by any other module, so they keep their starting bytes (status 8 in both
  starting data, ratings 9, 4, 7, 9, 8, 9 and 7: 53 in all). They always count in Part 4's R:
  Whitestone's R is never below 53 − 3 × (the heroes wounded on the quest), and "every hero" below
  means every hero who takes part.
- **Every hero captured, wounded or killed** (none who takes part OK on the quest): nothing
  special. R is then −3 for each hero wounded on the quest, plus, for Whitestone, the seven's 53;
  so the Highlord's heroes take nothing off the delay (and add to it for each hero wounded on
  the quest). The heroes' menus come as usual; the status display lists them all.
- **Every hero killed**: R is 0 for the Highlord, the seven's 53 for Whitestone; each hero who
  takes part still gets its RZ draw (no capture or hurt roll, status 6); no menu, no result; the
  status display lists KILLED for each, and the seven as they are (V$(20), OK on the quest,
  with the data's bytes).
- **No unit on patrol**: S = T = 0.
- **The delay out of range** in one turn (below −400 or above 300): the level is reset to 100
  (Part 9, step 4).

## Lines never reached

W's lines 15, 62–69, 140–142 and 630–695 (a unit's display and the "PRESS <SPACE> TO EXIT"
prompt, shared with other modules' listings) are never reached: no line of W calls them. Nor are
the unit-field subroutines only they call (lines 93–95 and 100) and those nothing calls (97, 98,
101). Line 10's MZ is read and never used.

## Where the remake differs from the original

This doc gives the remake's behaviour in each:

1. **The interpreter's own memory.** In the original, W is an Applesoft program at 19100, whose
   text, variables (with the list V$ and A$, in its string space), the interpreter's zero page,
   the stack, ONERR's bytes (lines 1, 551 and 29000) and the keyboard strobe (POKE −16368 at lines
   50 and 52) all live in or touch main memory and the //e. The remake writes none of them: of
   main memory, only AP, the pictures, the screen's bytes and the pokes this doc lists. Nothing in
   the game reads them.
2. **The end's clearing once.** Line 29020 clears the whole window (line 22: the pokes, HOME and
   CALL 3528) and then makes HOME and CALL 3528 again. The remake makes the pair once (the
   second repeats the first's work; the loaders then clear again).
3. **The pauses' passes.** W's pauses are FOR A = 0 TO n, which run n + 1 passes; the remake
   passes n (one pass, 1,818 cycles, shorter): its pauses' counts are the limits as written.
4. **A status of 16 or more on the status display** (a hero's byte of 160 or more): the original's
   V$(12 + QS) is past the list's end (DIM 27), a ?BAD SUBSCRIPT ERROR, which ONERR sends to line
   6 or 551, from which the program never comes back to the display (not checked in the emulator:
   no game reaches it). The remake prints an empty text and goes on. No game makes such a byte
   (W writes ratings 0–9 with statuses 4–8).
5. **The counter at 256** (Part 9): the original's POKE stops with ?ILLEGAL QUANTITY ERROR (to the
   same ONERR); the remake's `poke` refuses the value and the game stops. No game comes near
   it.

None of these changes the state block in play. (1) is memory nothing reads; (2) gives the same
screen; (3) is a pause's length; (4) and (5) are reached by no game.

## Subversion's effect on the quest

Subversion (module K, whose own rules are in its doc) works on the quest only through Part 3's S and
T: each 80 enemy troops on patrol add 1 to the delay, and each 70 friendly troops take 1 away (a
dragon's troops counting 75 and 70 times), with the sums capped at 1,200 and 400 troops. So enemy
patrols past 1,200 troops, or friendly ones past 400, add nothing more; the manual's "more than 5 or
6 units will not add" matches (not checked against the manual itself). K's patrol limit is 10 units
("MAX 10 UNITS ON SUBVERSION!!"). A unit is on patrol while bit 7 of its U2 byte is set, whichever
side it is on and wherever it is.

## A worked example

Whitestone's turn 12, a human side, UN+30 = 5, with a screen, no unit on patrol; hero 1 (BEREM) has
status 8 and rating 3, and the dice fall as said. Part 2 draws the quest screen and P2. Part 4
draws once for the delay. Part 5 draws the discovery roll: the party is discovered only if it is
96 or more (100 − INT(12 ÷ 3)); say it is not. Part 6, hero 1: the capture roll (captured if above
98), say 41.2: not; the hurt roll (hurt if 97 or more), say 97.3: hurt; WW = 0, so its byte becomes
3 + 70 = 73, QS = 7. RZ is drawn. The menu "wounded, on the quest": the panel (BEREM at rows 6 and
10, RATING: 3, BEREM WOUNDED!!, P5), then the items REST PARTY (inverse, column 3), WITHDRAW
(column 15), SEEK AID (column 25); one draw, then the wait `{ kind: 'menu', title: 'HERO',
options: ["REST PARTY", "WITHDRAW", "SEEK AID"], selected: 0 }`. The key K (75): L = 1; REST PARTY
drawn again normal, `inverse`, WITHDRAW drawn (then `normal`); one draw, the same wait with
`selected: 1`. Space: WITHDRAW. Its roll, say 12.5 (not above 60): the byte becomes 3 + 80 = 83;
`say` HEALED!!; row 20, column 3: BEREM HEALED!!; `normal`, `delay(5000, 'applesoft', 1818)`. Then
heroes 2, 4, 5, 6, 7, 10 and 14, each with its rolls and RZ. Part 9 writes the counter and the
level; Part 10 lists the 15 heroes, then the progress line in inverse; Part 11: PRESS <SPACE> TO
CONTINUE, one draw, the wait `{ kind: 'space', screen: 'champions' }`; space; the window cleared,
main memory 9 = 1; return 1.

## A study of the choices (not rules)

**Withdraw** a champion wounded on the quest, **Rest** one wounded off it, and try to
**Escape** when captured. That is the fastest quest for both sides, found by playing the
engine's quest phase for 30 turns from the scenario start, 4,000 times for each policy
with the same random numbers (`src/studies/quest-choices.test.ts`, `STUDY=1`).
Progress is the counter − turn − 1 + level ÷ 100 at turn 30; lower is better.

| Policy (on quest / off quest / captured) | Whitestone | Highlord | Champions left OK (W / H) |
|---|---|---|---|
| **Withdraw / Rest / Escape** | **4.55** | **5.62** | 13.4 / 8.9 |
| Withdraw / Seek aid / Escape | 4.60 | 5.66 | 13.6 / 9.1 |
| Seek aid / Rest / Escape | 4.61 | 5.69 | 13.3 / 8.6 |
| The original computer (random: mostly Seek aid, Seek aid, Escape) | 4.75 | 5.87 | 13.4 / 8.8 |
| Withdraw / Rest / Rescue (from the 300-game run) | 4.97 | 6.21 | 14.0 / 9.4 |
| Rest party / Rejoin / Rescue, the worst | 5.70 | 7.12 | 12.7 / 8.1 |

Choosing between Escape and Rescue by the captured champion's rating makes no measurable
difference. Over 30 turns the best and worst policies differ by about a turn of progress
for Whitestone and 1.5 for the Highlord.

Why, from the rules above:

- **Wounded on the quest:** Withdraw heals 60% at once and otherwise takes the champion
  off the quest, where it no longer counts −3 in R. Seek aid heals only 40%, with a 20%
  risk of discovery; Rest party heals only 20% and costs DL + 2 each turn it fails.
- **Wounded off the quest:** Rest heals 40%. Seek aid heals 60%, but a discovery (20% of
  heals) adds 5–10 to DL and raises every later champion's capture and wounding chances
  that turn. Rejoin costs DL + 2 and usually just puts the champion back to "wounded on
  the quest". Seek aid keeps slightly more champions alive, but the quest is slower.
- **Captured:** Escape costs nothing to try (15% + 2% per rating point free, 15% free but
  wounded, 10% killed, otherwise still captured, to try again). Rescue frees more (35% /
  30%, 5% killed) but costs DL + 5–10 every time. Stay leaves the champion out for good.
- **For points rather than the quest**, Rescue keeps about half a champion more alive by
  the end (100 points each); the victory score counts captured and killed champions alike.

Champions off the quest are not safe: every champion not captured or killed can be captured
each turn, and a wounded one (on the quest or off it) who is hurt again is killed.
