# The status screens, the score and the end of the turn (module S)

Module S ends each turn: compiled BASIC on the game disk (file `S`, loaded at $4000), run once a
turn after the second side's diplomacy. It applies the turn's modifier (better quality or less
fatigue for one side), shows the country status, works out and shows the score, ends the game
when the last turn is past, and otherwise works out who has the initiative, lets the units
recover from fatigue, builds forts and sets every unit's operation points (OP) for the next turn.
Then it hands over to the movement of the side with the initiative.

This doc states what module S does (`statusPhase`), key for key: the state block, the screen and
main memory, the pause, the RND draws, the calls to the map routines and the waits. It follows
the original's code, except where "Where the remake differs from the original", near the end,
says otherwise. It follows `docs/rules/reading.md` and does not repeat it. The screen is
`docs/rules/screen.md`, the zone of control `docs/rules/map-routines.md`. Citations are S's
addresses (`L` and the address).

## Start and end

- **Module number:** 19 (`Module.Status`). A `ModuleStart`.
- **`entry`:** ignored (`fromMap` and `afterNews` are never read).
- **Returns:**
  - 2 (`Module.ComputerTurn`, B) when the byte UN+20+i is 1, i being the byte UN+23 as step 10
    reads it (the side with the initiative, written in step 7);
  - 4 (`Module.Movement`, D) otherwise (that byte 0, or anything but 1);
  - 16 (`Module.Messages`, P) after C at the GAME OVER with play-on offered (step 5).

  No other value. At the GAME OVER without the offer S never returns: it yields the same wait
  for ever.
- **$09:** never written (the original POKEs 9 at its end: below, "Where the remake differs from
  the original").
- **The loaders' bytes:** S writes none of UN, UN+1 or main memory 880.
- **The disk prompt** (INSERT BACKSIDE OF GAME DISK and its wait, L6ACC on) is left out
  (the remake has no disks to swap). Step 10 makes only what came before the prompt's text: the
  window pokes, then `home()` and `call(3528)`, in that order.

## The context

- **`files`** (required): S reads its own DATA from `ctx.files('S')` with `compiledData(file)`
  (the default base, $4000). S reads it **at its first resumption, before any write, screen
  action or draw** (after only the reads of step 1), with or without a screen. (The original
  reads it again as step 9 starts; both give the same items, so reading it once at the start is
  the same.) Without `ctx.files` the module throws at the first resumption, having written
  nothing (any error will do).
- **`tables`**: passed to `zoneOfControl` (below).
- **`fixes`, `originalBugs`**: through `fixed`, for the ids `fortune` (step 2) and `initiative`
  (step 9). S asks no other id.
- **`rndKey`** (optional, comparison mode): called before the draws it governs, as "The draws"
  lists; absent in the classic game, and then not called.
- **`say`** (optional): called twice at most (step 4.4, step 5); when absent, nothing is done in
  its place.
- **`playOnOffered`** (optional): read at step 1. Absent or false means not offered.
- **`playOn`** (optional): called at step 5 after C, when present; when absent, nothing is done
  in its place and S still returns 16.
- Nothing else: no stray reads (`strayRead`, `usrRead`, `strayImpact`), no `saveDisk`, no
  `whitestoneOffered`, no `setWhitestoneComputer`.

## S's DATA

`compiledData(ctx.files('S'))` gives 283 items: 27 texts, then 255 numbers, then an empty text
after the last comma, never read.

**The words** (items 0–26, L6A84; called `word(i)` below), each exactly as given here (no spaces
around them on the disk), printed as `compiledData` gives it:

| Item | Text | Used for |
|---|---|---|
| 0 | `MAR/APR` | the season, turn modulo 5 = 1 |
| 1 | `MAY/JUN` | 2 |
| 2 | `JUL/AUG` | 3 |
| 3 | `SEP/OCT` | 4 |
| 4 | `WINTER` | 0 |
| 5 | `DECISIVE WHITESTONE` | victory level 0 |
| 6 | `MARGINAL WHITESTONE` | level 1 |
| 7 | `DRAW` | level 2 |
| 8 | `MARGINAL HIGHLORD` | level 3 |
| 9 | `DECISIVE HIGHLORD` | level 4 |
| 10 | `WHITESTONE` | the country status's first heading |
| 11 | `HIGHLORD` | the second |
| 12 | `CONQUERED` | the third |
| 13 | `NEUTRAL` | the fourth |
| 14 | `SPACE` | never used |
| 15 | `BUTTON` | never used |
| 16 | `INFANTRY` | the score table's row 0 |
| 17 | `CAVALRY` | row 1 |
| 18 | `FLEET` | row 2 |
| 19 | `PEGASUS` | row 3 |
| 20 | `GRIFFON` | row 4 |
| 21 | `DRAGON` | row 5 |
| 22 | `CITADEL` | row 6 |
| 23 | `LEADER` | row 7 |
| 24 | `DRACONIAN` | row 8 |
| 25 | `WIZARD` | row 9 |
| 26 | `CHAMPION` | row 10 |

**The base OPs** (items 27–281; L6851): item 27 + u is unit u's base OP, for u = 0–254, a plain
decimal numeral (digits only), the number `Number` gives for its text. Called `base(u)` below.
By unit:

| Units | Base OP, unit by unit |
|---|---|
| 0–14 | 6 6 6 6 6 6 6 6 6 6 6 6 6 6 6 |
| 15–29 | 6 6 6 6 4 4 4 4 4 4 4 4 8 8 16 |
| 30–44 | 16 16 16 16 16 16 16 5 5 5 5 35 35 35 35 |
| 45–59 | 5 5 5 5 35 35 35 35 4 4 4 4 4 4 4 |
| 60–74 | 4 4 4 4 4 4 4 4 8 45 45 45 45 45 45 |
| 75–89 | 5 5 5 8 8 5 5 5 8 8 5 5 5 8 8 |
| 90–104 | 40 40 3 3 3 3 3 5 5 5 5 5 5 50 50 |
| 105–119 | 50 50 18 18 18 18 5 5 5 5 18 18 18 18 3 |
| 120–134 | 3 3 3 3 3 3 3 3 18 18 18 18 4 4 4 |
| 135–149 | 4 4 40 40 40 40 4 4 4 4 8 8 8 8 4 |
| 150–164 | 4 4 40 40 40 40 3 3 3 3 3 3 3 3 3 |
| 165–179 | 3 3 4 4 4 4 4 8 4 4 4 4 8 8 4 |
| 180–194 | 4 4 8 8 8 3 3 3 3 3 3 5 5 5 5 |
| 195–209 | 5 8 8 40 40 5 5 5 16 16 16 16 16 16 16 |
| 210–224 | 4 4 4 60 60 60 60 60 60 10 10 8 10 8 8 |
| 225–239 | 10 10 10 10 10 10 10 10 10 12 10 12 10 10 8 |
| 240–254 | 8 10 10 12 10 10 10 10 10 10 10 10 10 10 10 |

## Terms

- **The turn**: the byte TU, read once at step 1; "turn" below is that number throughout (S
  never writes TU).
- **The limit**: the byte TU+3, read at step 1. The values that occur: 30 (the starting data of
  both the campaign and the scenario: the last turn); 0, 1 or 2 once Q ends the war (0 the
  Highlord won early, 1 Whitestone, 2 the war ended after turn 30); 200 after playing on (step
  5). S treats every value alike: **the game is over** when the turn is greater than the limit;
  only 0, 1 and 2 have the meanings of steps 1.2, 4.5 and 5.
- **A word at a**: 256 × the byte a + the byte a + 1 (big-endian; L4EEA).
- **A unit's fields** (`docs/state-layout.md`; unit array k is at MG + 255 × k, MG = $D000, so
  "array k of u" is the byte MG + 255 × k + u). With a1 = array 1 of u and so on:
  - from a1: hi = INT(a1 ÷ 128); low = a1 − 128 × hi; quality = INT(low ÷ 15); item = low − 15 ×
    quality; **troops** = array 0 of u + 256 × hi;
  - from a2: **onPatrol** = INT(a2 ÷ 128) (bit 7: `units.ts`'s `onPatrol`, the quest patrol,
    QU); rest = a2 − 128 × onPatrol; **OP left** = rest − 64 × INT(rest ÷ 64) (bits 0–5,
    `units.ts`'s `op`; bit 6 is `moved`);
  - from a3: **carrying** = INT(a3 ÷ 128) (bit 7, `units.ts`'s `carrying`); rest = a3 − 128 ×
    carrying; **the unit's nation** = rest − 32 × INT(rest ÷ 32) (bits 0–4, `units.ts`'s
    `nation`, 0–31). Bits 5–6 (`units.ts`'s `patrol`, the fleet patrol state) are not used by
    S. S's tests are against 25 ("below 25", "above 24"), whatever value marks no nation
    (`units.ts` says 27);
  - from a4: **fort** = INT(a4 ÷ 32) (`units.ts`'s `fort`); its low part = a4 − 32 × fort
    (`race`);
  - from a5: **fatigue** = INT(a5 ÷ 10); **ordinal** = a5 − 10 × fatigue (`fatigue`, `ordinal`);
  - from a6: **type** = INT(a6 ÷ 3); **owner** = a6 − 3 × type (`type`, `side`);
  - **the slot** = array 7 of u (255: none; `slot`).
  - quality and item are `units.ts`'s `quality` and `item`; hi is the troops' bit 8, not a
    field of its own.
- **Owners and types the game has.** In the starting data and in every saved state checked
  (the AppleWin save states), no unit has a type above 11, and no unit with a slot has owner 2:
  owner-2 (neutral) units are a neutral nation's, with slot 255. So steps 8 and 9, which handle
  only units with a slot, are only ever given owners 0 and 1 (callers never pass 2 to
  `zoneOfControl`, as `map-routines.md` requires). Step 4.2 can meet an owner-2 unit (troops,
  slot 255); it is counted only when its nation is not neutral and onPatrol or carrying is 1,
  and is then added as the formula says, at NA + 4 × type + 4 (the next type's Highlord word).
  S applies every formula as written, with no check of owner or type.
- **A slot's unit**: the unit in slot k of side d is the byte SL + k + 180 × d (SL = $D9F6). For
  d = 1 and k of 160 or more that byte lies past Whitestone's 160 slots, at UN + (k − 160) (UN =
  $DB4A); it is read all the same (step 2).
- **A unit's square**: x = the byte UD + 4 × (slot + 180 × owner), y = the next byte (UD = $E7B8).
- **A nation's status** (L5545): INT(the byte TU+607+n ÷ 50). (0 allied to the Highlord, 1 to
  Whitestone, 2 neutral, 3 conquered by Whitestone, 4 by the Highlord.)
- **A unit type's points** (L5082), called points(t): 1 for types 0 and 8; 2 for 1, 3 and 4; 5
  for 2; 100 for 5, 7 and 11; 200 for 6 and 9; 0 for every other type (10, and 12 up).
- **The terrain under (x, y)** (L52E4): the byte TU + 94 + c, where c = `tileCode(ctx.state, x,
  y)` (`src/engine/rules/context.ts`, the main map at $EDF8, not `mapRoutines.tile`).
- **In an enemy zone of control** (L531E): `zoneOfControl(owner, x, y)` (with `ctx.state` and
  `ctx.tables`), and its result's `total` is not 0. Called **zoc** below: 1 if so, else 0.
- **The side variable**: S keeps one variable (the original's V9389, called **side** here) that
  the initiative sets (step 7) and recovery then sets again to each unit's owner (step 8); step
  9 reads what it was left at (the `initiative` fix).
- **"Print list L string n"**, with a screen (L5026, L5056): `poke(0, n)`, `poke(44, lo)`,
  `poke(45, hi)`, `call(3537)`, in that order. Two lists: **the words list** (lo 83, hi 222,
  $DE53, WL2.DAT in the state block: string 0 `HIGHLORD`, string 1 `WHITESTONE`) and **the
  nations list** (lo 47, hi 229, $E52F, NAT.DAT's names as the loader leaves them for S: string
  n is nation n's name).
- **"Row r, column c"** is `vtab(r)` then `htab(c)`, in that order.
- **A FAC recipe.** `fac.ts`'s `fac(v)` makes a FAC holding v and returns it; its methods
  (`add`, `subFrom`, `mul`, `divInto`, `int`) each act on that FAC and return it, so they chain;
  `st()` rounds and gives the stored number. The recipes below are written "FAC = v; then
  L op": the FAC's starting value, then each step's left operand L and its method, in order: L +
  FAC is `add(L)`, L − FAC is `subFrom(L)`, L × FAC is `mul(L)`, L ÷ FAC is `divInto(L)`. So "a ÷
  b" with b in the FAC is "FAC = b; then a ÷ (`divInto(a)`)".
- **"A new draw times n, stored"**: FAC = `ctx.rnd()` (one call); then n × (`mul(n)`); stored
  (`st()`). The name it is given then means that stored value: a later use of the name is the
  same value, not another draw. Every comparison of such a value below is of the stored value.

All arithmetic in S is on small whole numbers, exact either way, except the formulas that step
2, 7, 8 and 9 write with the FAC; those are written in the original's order, and the rounding
follows `reading.md`.

## The screens S reuses

With a screen (headless, see "Headless"):

- **The frame** (L4F3B): `home()`, `call(3528)`, `boxAt(0, 0, 39, 23)`.
- **The title bar** (L4F75): `boxAt(0, 2, 39, 2)`, then row 2, column 3.
- **The panel from column a to column b** (L4FB5): `boxAt(a, 9, b, 13)`, then row 12, column
  a + 3.
- **The space wait with screen s** (L5171, L51CF, L51FA):
  1. With a screen: row 23, column 3; `inverse()`; print `PRESS <SPACE> TO CONTINUE` (the line
     not ended); `normal()`. Headless, nothing.
  2. Yield `{ kind: 'space', screen: s }` (the fields in that order). On 32 (space) go on; on
     any other key yield the same wait again (a new object with the same fields; nothing drawn,
     no draw).

  No poll and no draw at the wait (`reading.md`, "RND while waiting"; "Where the remake differs
  from the original"). The original's joystick branch ("PRESS EITHER BUTTON", and the pause branch before it)
  is never taken: the flags it tests are never set.

## What S does, in order

### 1. The start (L4DE8, L5954)

1. Read the turn and the limit. The game is over when the turn is greater than the limit.
2. **Play-on offered** when the game is over, the limit is 2, and `ctx.playOnOffered` is true.
   Only then, copy the whole state block ($D000–$FFFF, all 12 KB) as it is now: **the
   snapshot**, used only at step 5.
3. Read the DATA (above, "The context").

### 2. The turn's modifier (L5988)

Read m = the byte UN+28 (the modifier P chose; S never writes it). Only m = 3, 4, 5 and 6 do
anything here (7 and 8 act at step 9).

- **m = 3 or 4: better quality.** d = 0 for 3 (the Highlord), 1 for 4 (Whitestone). The end
  slot e is the byte TU+332 (the Highlord's last used slot, as the previous S left it: step 6
  comes later) with the `fortune` fix off; with it on, the byte TU+332 + d (Whitestone's own,
  TU+333, for 4). For each slot k from 0 to e, in order (a FOR loop, read once, at least slot 0):
  1. u = slot k of side d's unit. If u is 255, go on to the next slot (no key, no draw).
  2. Read u's quality, item and hi.
  3. `rndKey('event quality', turn, u)`.
  4. r = a new draw times 100, stored. (Drawn whatever the quality: both sides of the AND are
     evaluated.)
  5. If quality < 7 and r > 70: array 1 of u = item + (hi × 128 + 15 × (quality + 1)).
- **m = 5 or 6: less fatigue.** d = 0 for 5, 1 for 6; e as above (TU+332, or TU+332 + d with
  the `fortune` fix). For each slot k from 0 to e:
  1. u = slot k of side d's unit; if 255, the next slot.
  2. Read u's fatigue and ordinal.
  3. `rndKey('event fatigue', turn, u)`.
  4. t = 3 + 4 × RND, stored: FAC = `ctx.rnd()` (one call); then 4 × (`mul(4)`); then 3 +
     (`add(3)`); stored.
  5. The new fatigue f = INT(fatigue × (t ÷ 10)): FAC = 10; then t ÷ (`divInto(t)`); then
     fatigue × (`mul(fatigue)`); `int()`; stored. Array 5 of u = ordinal + 10 × f.
- Any other m: nothing.

With the fix off, for 4 and 6, Whitestone's units in slots above TU+332 are left out, and when
TU+332 is 160 or more the slots 160 up read the bytes UN+0 … UN+19 as unit numbers (above,
"A slot's unit") and treat those units the same. Both engines do this. With the fix on, e is the
byte TU+333 as it is, with no clamp. It is never above 159 in play: the starting data give 0
(campaign) or 43 (scenario), and step 6, the only other writer, writes at most 159 (a recalled
game's byte is one step 6 wrote, or the start's).

### 3. The country status screen (L61FC)

With a screen:

1. The frame.
2. The title bar.
3. Print `WAR OF THE LANCE COUNTRY STATUS` and end the line.
4. row = 3. For each heading h from 0 to 3, in order:
   1. col = 3; any = no.
   2. `inverse()`; `cr()`; `htab(3)`; print `word(h + 10)`; print ` COUNTRIES` (one space
      before it); `cr()`. row = row + 2. `normal()`.
   3. For each nation n from 0 to 24, with st = n's status: n belongs under heading 0 when st =
      1, heading 1 when st = 0, heading 2 when st > 2, heading 3 when st = 2. If it does: any =
      yes; row `row`, column `col`; print the nations list string n; col = col + 13; if col >
      30, then row = row + 1 and col = 3.
   4. If not any: `htab(3)`, print `NO COUNTRIES`, col = 4.
   5. If col > 3: row = row + 1.
   6. `cr()`.
5. The space wait with screen `'countries'`.

The headings are printed wherever the cursor is after the previous `cr()` (no `vtab` before
them); `row` is used only for the nations' `vtab`. Both are as the original does them, and
must not be brought together.

Headless: `drawBox` with 39 twice (in place of the two boxes), then the space wait.

### 4. The score (L5B59)

#### 4.1 CALCULATING SCORE

With a screen: the frame; the panel from column 9 to 29 (`boxAt(9, 9, 29, 13)`, row 12, column
12); print `CALCULATING SCORE` (not ended). No
pause. Headless: `drawBox` with 39, then with 29.

#### 4.2 The tallies (L5B8B–L5CCF)

1. The bytes NA + 0 … NA + 47 = 0 (NA = $E485). They hold 24 words: the word at NA + 4 × t + 2 ×
   o is the strength now of owner o's units of type t (t 0–11, o 0–1).
2. For each unit u from 0 to 254: skip it if its troops are 0; skip it if its nation is below 25
   and that nation's status is 2 (neutral); skip it if its slot is 255 and both its onPatrol
   and its carrying are 0. Otherwise add its troops to the word at NA + 2 × owner + 4 × type: the new
   word w = (the word there) + troops; the byte there = INT(w ÷ 256), the next byte = w − 256 ×
   INT(w ÷ 256).
3. For each champion c from 0 to 25: skip it if INT(the byte TU+544+c ÷ 10) is 5 or 6 (dead or
   captured). Otherwise add 1 to the word at NA + 44 + 2 × (1 if c < 15, else 0) (the same way):
   champions 0–14 count for Whitestone, 15–25 for the Highlord, as type 11.

#### 4.3 The score (L5CD5–L5DEC)

score = 0. Unless the turn is 1: for each type t from 0 to 11, and within it each side o from 0
to 1: score = score + points(t) × (the word at TU + 46 + 4 × t + 2 × o − the word at NA + 4 × t +
2 × o) × (1 − 2 × o). (TU+46 … holds each side's starting strength by type, from Q's turn 1;
a loss of the Highlord's raises the score, one of Whitestone's lowers it.)

Then, on every turn (turn 1 included), for each nation n from 0 to 24 with status st: nothing if st = 2; otherwise score = score +
200 × (−1 + 2 × (1 if st is 1 or 3, else 0)) (+200 for Whitestone's allies and conquests, −200
for every other status).

#### 4.4 Storing it (L5DF5–L5E40)

v = score + 30000; if v > 60000, v = 60000. The byte TU+4 = INT(v ÷ 256) and the byte TU+5 =
v − 256 × INT(v ÷ 256), **each taken modulo 256 before the write** (a v below 0 is stored as v
+ 65536; the original would stop there: below, "Where the remake differs from the original").
Then `ctx.say` with the text `SCORE: ` followed by score in decimal (a minus sign
before it when negative; score as worked out in 4.3, before step 4.5's change).

#### 4.5 The score screen (L5E43–L617D)

The shown score: score − 10000 when the limit is 0; score + 10000 when the limit is 1; score
otherwise. The level: 4 when the limit is 0; 0 when it is 1; otherwise the number of these that
hold: score < 5000, score < 2000, score < −2000, score < −5000. The range text for each level:
0 `(5000 TO 99999)`, 1 `(2000 TO 4999)`, 2 `(-2000 TO 1999)`, 3 `(-2001 TO -5000)`, 4
`(-5001 TO -99999)`.

With a screen:

1. The frame, then the title bar.
2. Row 2, column 3 (again: the original positions the cursor twice, and the second changes
   nothing); print `DATE:`; print `word((turn − 1) modulo 5)`; print ` ` (one space);
   `num` with 348 + INT((turn − 1) ÷ 5); print `        SCORE:` (eight spaces before SCORE);
   `num` with the shown score; `cr()`.
3. Row 4, column 3; print `VICTORY LEVEL: ` (a space after the colon); print `word(5 + level)`;
   `cr()`.
4. Row 5, column 3; print `word(5 + level)`; print `: `; print the range text; `cr()`.
5. `inverse()`. For o from 0 to 1: row 7, column 18 + 11 × o; print the words list string o (so
   `HIGHLORD` over columns 18 on, `WHITESTONE` over 29 on).
6. Row 9, column 3; print `UNIT TYPE (VP) LOST LEFT  LOST LEFT` (two spaces before the second
   LOST); `cr()`. `normal()`.
7. Row 10, column 3; print `--------- ---- ---- ----- ---- -----`; `cr()`.
8. For each row k from 0 to 10: t = k, but 11 for k = 10 (type 10 has no row); r = 11 + k.
   Row r, column 3; print `word(16 + k)`; `htab(13)`; `num` with points(t). Then for each side o
   from 0 to 1, with col = 18 + 11 × o, now = the word at NA + 4 × t + 2 × o and start = the word
   at TU + 46 + 4 × t + 2 × o: row r, column col; `num` with start − now (the losses; negative
   when the side has more than it started with); `cr()`; row r, column col + 5; `num` with now;
   `cr()`.

Headless: `drawBox` with 39 twice, and nothing else on the screen. The shown score and the level
are worked out all the same (step 5's result text, which goes to `say`, needs the shown score).

Then, if the game is over, step 5; otherwise the space wait with screen `'score'`, then step 6.

### 5. GAME OVER (L6197)

The result text: `WHITESTONE VICTORIOUS!!` when the shown score is greater than 1999;
`HIGHLORD VICTORIOUS!!` when it is below −2000; `STALEMATE!!` otherwise.

1. `ctx.say` with the result text followed by `  GAME OVER.` (two spaces before GAME).
2. With a screen: row 23, column 3; `inverse()`; print the result text; print `  GAME OVER.`
   (neither ended; no `normal` after). No PRESS SPACE prompt.
3. **Without play-on offered** (step 1.2): yield `{ kind: 'space', screen: 'game over' }`, and
   on every key, whatever it is, the same wait again, for ever. S never returns.
4. **With play-on offered:** yield `{ kind: 'space', screen: 'game over', playOn: true }` (the
   fields in that order). On 67 or 99 (C or c) go on; on any other key the same wait again.
   Then:
   1. The snapshot is copied back, byte for byte, into the same state block (`ctx.state`
      itself, never a new or cloned block: the driver and the screen hold that
      object). Every byte goes back: the modifier's writes, the tallies, TU+4/5 and $FCA7 are
      all undone.
   2. The byte TU+3 = 200 (the play-on limit, the last turn now).
   3. `ctx.playOn()`, when present.
   4. Return 16. No screen action after the key (the screen keeps the GAME OVER; the loaders
      clear it).

No poll and no draw at these waits.

So the war that ends by time (Q sets the limit to 2 on turn 31) can go on to turn 200: P runs
from after its news (`entry.afterNews`, `docs/rules/messages.md`), and the GAME OVER after turn
200 (limit 200) offers nothing, nor does one after an instant victory (limit 0 or 1). The
modifier is turn 30's, still in UN+28, since P chose none for turn 31 (`docs/rules/turn.md`,
"Playing on").

### 6. The last used slots (L637D)

For each side d from 0 to 1: last = 0; for each slot k from 0 to 179 − 20 × d (179 for the
Highlord, 159 for Whitestone), if slot k of side d's unit is below 255, last = k. Then the byte
TU+332 + d = last.

### 7. The initiative (L6420–L651B)

1. v = 256 × the byte TU+4 + (the byte TU+5 − 30000): the score as just stored. That is at most
   30000, except after a score below −30000, which reads back as score + 65536 (4.4); v is used
   as it is, never clamped.
2. If the turn is below 4: side = 0. No key, no draw.
3. Otherwise:
   1. a = 60 − v ÷ 200: FAC = 200; then v ÷ (`divInto(v)`); then 60 − (`subFrom(60)`);
      stored.
   2. `rndKey('initiative', turn)`.
   3. b = a new draw times 10, stored.
   4. c = a + (b − turn ÷ 2): FAC = 2; then turn ÷ (`divInto(turn)`); then b − (`subFrom(b)`);
      then a + (`add(a)`); stored.
   5. p = a new draw times 100, stored. (Drawn on turn 7 too: both sides of the OR are
      evaluated.)
   6. side = 1 if the turn is 7 or c < p; else side = 0. The two stored values are compared.
      (In the original, 100 × RND is the comparison's right operand, left in the FAC unrounded;
      the ROM's compare takes the FAC's rounding byte into account, so this is believed to come
      to the same. S compares p stored.)
4. The byte TU+1 = side.
5. With a screen: the frame; the panel from column 6 − side to 32 + side (`boxAt(6 − side, 9,
   32 + side, 13)`, row 12, column 9 − side); print the words list string
   side; print ` HAS INITIATIVE` (one space before HAS, not ended). Headless: `drawBox` with 39,
   then with 32 + side.
6. The byte UN+23 = side.
7. With a screen: `delay(5000 + 2000 × the byte UN+30)` (one argument: the compiled kind; L4FFC,
   a FOR from 0 to that limit). Headless, nothing.
8. On every turn that gets here (turn 1 and winter included, though step 8 then does nothing):
   with a screen, the frame, then the panel from column 10 to 27 (`boxAt(10, 9, 27, 13)`, row
   12, column 13); print `RECOVERY PHASE` (not ended). Headless: `drawBox` with 39, then with 27.

So the Highlord has the initiative on turns 1–3, Whitestone on turn 7, and otherwise the
Highlord keeps it unless c < p. A higher v (Whitestone further ahead on points) and a later turn
both lower c, so both make Whitestone's initiative likelier.

### 8. Recovery (L652B–L67F6)

Skipped (straight to step 9, side left as step 7 set it) when the turn is 1 or the turn modulo 5
is 0 (winter). Otherwise, for each unit u from 0 to 254, in order:

1. If u's slot is 255, go on to the next unit.
2. Read u's OP left, nation, fatigue and ordinal, type and owner. **side = owner.**
3. Read u's square (x, y). If x > 69, go on to the next unit (side keeps this unit's owner).
4. The terrain under (x, y) (`tileCode`), then zoc: `zoneOfControl(owner, x, y)`, its `total`
   not 0. (Both always, before the nation test.)
5. If the nation is above 24: pct = 100, divisor = 1. Otherwise:
   1. hx = the byte NA + 84 + nation, hy = the byte NA + 85 + nation, read from the state block
      as it is (S writes there only through a tally of a type of 21 or more, which no game has:
      "Owners and types the game has"). The original meant them as the nation's home square, but
      the pairs overlap from one nation to the next (a nation's hy is the next one's hx), and
      some come out off the map (Solanthus's as (24, 58)); both engines read them so.
   2. dist = |x − hx|; if dist < |y − hy|, dist = |y − hy|.
   3. divisor = 1 + (1 if type is 1 or 7) + 9 × (1 if type is 2) + 3 × (1 if type is 3, 4 or 5):
      so 2 for cavalry and leaders, 10 for fleets, 4 for pegasi, griffons and dragons, 1 for the
      rest.
   4. far = 1 if the nation is 3, 8, 10, 11, 14, 15, 17 or 18, else 0. dist = INT(dist × ((2 −
      far) ÷ 2)): FAC = 2; then (2 − far) ÷ (`divInto(2 − far)`); then dist × (`mul(dist)`);
      `int()`; stored (that is dist, or INT(dist ÷ 2) when far: exact either way).
   5. rough = 20 if the terrain is 9, 14, 15, 16 or 18, else 0.
   6. pct = 100 + (rough − 2 × dist − (1 if owner is 0, else 0) × (30 − turn)) (whole numbers;
      past turn 30, the Highlord's term adds instead). If pct < 33, pct = 33; if pct > 100, pct =
      100.
6. share = (OP left × (2 − zoc)) × (pct ÷ 100): FAC = 100; then pct ÷ (`divInto(pct)`, left
   unrounded); then w × (`mul(w)`), w the whole number OP left × (2 − zoc); stored.
7. f = (fatigue − 1) − INT(share ÷ divisor): FAC = divisor; then share ÷ (`divInto(share)`);
   `int()`; then g − (`subFrom(g)`), g the whole number fatigue − 1; stored. If f < 0, f = 0.
   Array 5 of u = ordinal + 10 × f.

So after recovery, side is the owner of the last unit (the highest-numbered) whose slot is not
255, whether or not its square is on the map.

### 9. Forts and OP (L67F9–L6A42)

1. scale = 10 + (2 × (1 if m = 7) − 2 × (1 if m = 8)), m the byte UN+28 (read again here; the
   same value): 12, 8 or 10.
2. **The favoured side** F: with the `initiative` fix off, side (as step 7 or 8 left it); with
   it on, the byte TU+1 (the side with the initiative). Asked once, here.
3. For each unit u from 0 to 254, in order (base(u) is read for every u, its slot or not):
   1. If u's slot is 255, the next unit.
   2. Read type and owner; read u's square (x, y) (side = owner, unused from here). If x is
      255, the next unit. (Only 255: a square with x 70–254 goes on, unlike step 8.)
   3. Read u's onPatrol and OP left.
   4. **The fort** (types 0, 1 and 8 only; every other type goes straight to 3.5):
      1. The terrain under (x, y) (`tileCode`), then zoc: `zoneOfControl(owner, x, y)`.
      2. No fort (straight to 3.5) if zoc is 1, or the terrain is 9, or the terrain is 14, 15,
         16 or 18 (above 13, below 19 and not 17).
      3. `rndKey('dig in', turn, u)`.
      4. r = a new draw times 100, stored. still = 1 if OP left ≥ base(u), else 0 (the unit did
         not move). If r > 30 × (1 if OP left > 2) + 60 × still: no fort (to 3.5).
      5. Otherwise: read u's fort and its low part. q = a new draw times 100, stored (drawn
         whatever still is: both sides of the AND are evaluated). fort = fort + 1 + (1 if still
         is 1 and q > 60). If fort > 7, fort = 7. Array 4 of u = low part + 32 × fort.
   5. **The OP** (every unit that got here): k = 4 + (1 if F = owner, else 0).
      1. op = INT(base(u) × (k ÷ 4)): FAC = 4; then k ÷ (`divInto(k)`); then base(u) ×
         (`mul(base(u))`); `int()`; stored (exact: k ÷ 4 is 1 or 1.25).
      2. op = INT(op × (scale ÷ 10)): FAC = 10; then scale ÷ (`divInto(scale)`, 1.2 or 0.8 left
         unrounded); then op × (`mul(op)`); `int()`; stored.
      3. If op < 3, op = 3; if op > 60, op = 60. Array 2 of u = op + 128 × onPatrol: the quest
         bit (bit 7) kept, the `moved` bit (bit 6) cleared, OP left set to op.

### 10. The end (L6A4E, L6ACC, L6AFA)

With a screen: `poke(32, 0)`, `poke(33, 40)`, `poke(34, 0)`, `poke(35, 24)` (the whole screen as
the window), `home()`, `call(3528)`. Headless, nothing. Then i = the byte UN+23; return 2 if the
byte UN+20+i is 1, else 4.

## Headless

Without a screen S does all of the above but the screen actions and the pause: no home, clear,
box, print, inverse, normal, `num`, pokes into main memory (0, 44, 45, 32–35) or `delay`. In
place of each box it writes the box's right column to the state block's $FCA7 with `drawBox`, in
the box's place: 39, 39 (step 3); 39, 29 (4.1); 39, 39 (4.5); 39, 32 + side (step 7); 39, 27
(step 7.8). Everything else is the same: the state writes, the draws and keys, the calls to
`zoneOfControl` and `tileCode`, the `say` calls, the waits (the same, in the same order) and the
return.

## Calls to the foundations

Only `zoneOfControl` (from `mapRoutines`, `src/rules/map/routines.ts`, with `ctx.state` and
`ctx.tables`), and `tileCode` (`context.ts`) before each. In order:

1. Step 8 (not on turn 1 or in winter): for each unit u from 0 to 254 with a slot and its x at
   most 69, in that order: `tileCode(x, y)`, then `zoneOfControl(owner, x, y)`, with u's owner
   (0 or 1 in play: S passes it as it is) and u's square.
2. Step 9: for each unit u from 0 to 254 with a slot, x not 255 and type 0, 1 or 8, in that
   order: `tileCode(x, y)`, then `zoneOfControl(owner, x, y)`.

Only the result's `total` is used (the original reads its $080A). S makes no pages object (it
reads no result page), writes nothing for the routines into main memory (no POKE of $08, $09, 800
or 837), and calls no other routine and no map display.

## The draws

S names its streams (comparison mode): before each draw below, the `rndKey` call given, with its
parts in that order (texts and numbers as given; turn and u numbers). S draws nothing before its
first `rndKey`, so no draw of S comes from the module's own stream. No polls (the waits draw
nothing); the driver's think time after each key is the driver's. Every draw is `ctx.rnd()`, the
same with or without a screen. In order:

1. **The modifier** (step 2), m = 3 or 4: for each slot whose unit u is not 255, `rndKey('event
   quality', turn, u)`, then one draw (r). m = 5 or 6: for each such slot, `rndKey('event
   fatigue', turn, u)`, then one draw (t). Other m: none.
2. **The initiative** (step 7), turn 4 and up: `rndKey('initiative', turn)`, then two draws, b
   then p. None on turns 1–3.
3. **Recovery** (step 8): none.
4. **The forts** (step 9): for each unit that reaches 3.4.3, `rndKey('dig in', turn, u)`, then
   one draw (r), and a second (q) when the fort is built.

The GAME OVER path draws only step 2's (steps 6 on are not reached).

## The fixes

Both are in the rules group (`src/engine/fixes.ts`), asked with `fixed(ctx, id)`:

- **`fortune`** (step 2, asked once, before the loop, and only when m is 3, 4, 5 or 6): the original runs both sides' loops
  over slots 0 to the byte TU+332, the Highlord's last slot, so Whitestone's boost (m = 4 or 6)
  leaves out its units in slots above that and, when TU+332 is 160 or more, reaches the bytes
  UN+0 … UN+19 as if they were Whitestone's slots 160–179. Fixed: Whitestone's loop ends at its
  own last slot, the byte TU+333. The Highlord's loop (m = 3 or 5) is the same either way.
- **`initiative`** (step 9.2, asked once): the original's +25% OP goes to the side the side
  variable was left at: the initiative side when recovery is skipped (turn 1, winter), otherwise
  the owner of the last unit with a slot. Fixed: it goes to the byte TU+1, the side with the
  initiative.

With `ctx.originalBugs` both are off (`fixed` says no).

## Pauses

With a screen, one: `delay(5000 + 2000 × the byte UN+30)` at step 7.7, after ` HAS INITIATIVE`
is printed and UN+23 written. The count is the limit as written (the original's loop runs from
0, one pass more: "Where the remake differs from the original"). No `work`, no `mark`.

## Where S throws

- Without `ctx.files`, at the first resumption, before any write (above).
- The state block's `poke` refuses a value above 255: in 4.2, a word's high byte when a side's
  tally of one type reaches 65,536. Not reached in play; S throws there. (Step 4.4 does not
  throw: its bytes are taken modulo 256.)

## What S leaves

- **The state block**, on the way to D or B:
  - array 1 (quality, m = 3 or 4) or array 5 (fatigue, m = 5 or 6) of the units step 2 touched;
  - NA + 0 … NA + 47: the tallies (scratch; what the loaders later put there is
    `docs/rules/loader.md`'s);
  - TU+4, TU+5: the score; TU+332, TU+333: the last slots; TU+1 and UN+23: the side with the
    initiative;
  - array 5 (recovery, not on turn 1 or in winter), array 4 (forts) and array 2 (OP) of the units
    with a slot (array 2 of every unit with a slot and x not 255);
  - $FCA7 = 27 (from the boxes, with or without a screen).
  - Read only: TU, TU+3, UN+20, UN+21, UN+28, UN+30, TU+46 …, TU+544 …, TU+607 …, NA+84 …, the
    map and TU+94 ….
- **The state block at the GAME OVER:** without the offer, the modifier's writes, the tallies,
  TU+4/5 and $FCA7 = 39, and nothing after; with the offer and C, the snapshot with TU+3 = 200.
- **Main memory (with a screen):** the window bytes 32–35 (0, 40, 0, 24); the text page and the
  hi-res screen cleared by step 10's home and clear; 901–905 from the last box; 0, 44 and 45 from
  the last list print (step 7.5: side, 83, 222), with the bytes the string print writes (1, 4, and
  44/45 moved on: `screen.md`); the cursor; INVFLG normal. At the GAME OVER: the score screen
  with the result line, inverse on.
- **`say`:** `SCORE: …` once (4.4), and at the GAME OVER the result line once.

## The waits, in order

All are `kind` `'space'`, then `screen`, then (only where given) `playOn`; there is no `side`,
`animate` or other field.

| When | Wait | Goes on with |
|---|---|---|
| always (step 3) | `{ kind: 'space', screen: 'countries' }` | 32 |
| the game not over (step 4.5) | `{ kind: 'space', screen: 'score' }` | 32; then S runs to its return with no other wait |
| the game over, play-on not offered | `{ kind: 'space', screen: 'game over' }` | nothing: the same wait for ever |
| the game over, play-on offered | `{ kind: 'space', screen: 'game over', playOn: true }` | 67 or 99; then S returns 16 |

Any other key yields the same wait again (a new object), with nothing drawn and no draw. So a
game that goes on has exactly two waits in S; `runModule` with two spaces gives both and the
return value (2 or 4).

## Notes

- Recovery against the manual: slower when moving, in an enemy zone of control or far from home;
  faster in cities and forts; fleet nations less affected. The Highlord's early-game penalty
  (30 − turn) is not in the manual. The +20 in a city or fort only makes up for distance: pct is
  capped at 100. `src/ai/fatigue.ts` (`expectedFatigue`) predicts it.
- The manual's "+25% OP with the initiative" is the favoured side of step 9 (the `initiative`
  fix). How little forts help in battle is in `combat.md`.
- Victory levels as shown: 5000 and up DECISIVE WHITESTONE, 2000–4999 MARGINAL WHITESTONE,
  −2000–1999 DRAW, −5000–−2001 MARGINAL HIGHLORD, below −5000 DECISIVE HIGHLORD (the range texts
  print −2001 and −5001 as the ends).

## Where the remake differs from the original

- No poll at the space waits (the original draws RND on each pass of its key loop); the disk
  prompt at the end is left out; the pause's count is the limit as written; the variables and
  DRAW.F's working bytes are not in main memory.
- The original POKEs $08, $09, 800 and 837 around each tile code and zone of control, which the
  remake does not do.
- The original's GAME OVER is an endless loop that reads no key. The remake yields a wait that
  every key leaves in place (with play-on offered, C continues the game).
- The original POKEs 9 at its end; the remake does not.
- A stored score below 0 stops the original; the remake stores it modulo 65,536.
