# The computer Whitestone's turn on screen (the presenter)

The remake's computer Whitestone plays through the human modules: it keeps UN+21 at 0 and
answers each of Whitestone's waits with keys, as a human would (`src/ai/`). So the game's own
screen (the **real screen**) shows what a human Whitestone sees: D's menus and cursor, E's and
K's menus, W's and A's PRESS lines. The **presenter** draws instead what the original shows when
it plays a computer side: B's SETTING OBJECTIVES while the turn is planned, C's map with each unit
stepping, C's marker and C's pauses, and the computer branches of E, K, W and A. It draws on a
second screen (the **presenter's screen**) over the same state block, and the UI (`src/ui/`)
shows that screen while Whitestone's computer plays. It writes nothing into the game's state but
one byte, $FCA7, which nothing reads ("What it reads and what it writes").

This doc gives the presenter's behaviour: every frame it shows and every pause it asks (`work`'s
cycles and label, and the cycles `module` returns), with the presenter's screen's main memory, and
the real screen's after `repaint`, the same byte for byte. Where the original shows a computer
side, the presenter shows what the original shows: the marker taken off at the end of a unit's move
(Part 4), every unit's move centred (Part 4), K's end pause (Part 5), a hero's result shown (Part
7), the replacements' `delay` 3000 shown and no running total (Part 7) and K with no units (Parts
5 and 7). The exceptions are the deliberate changes ("The deliberate changes from the original").
The presenter draws and paces its own frames; `src/ui/stage.ts` decides what the screen shows
around the AI's keys. The original's labels (L5B1D and the like, in the module named; C's and B's
have plain names, in their docs' "Names") and line numbers are citations, not instructions. The
conventions are `docs/rules/reading.md`'s: each screen action is one `ScreenApi` call, listed in
drawing order ("Screens"), and each pause is given with its call ("Pauses"). B's and C's screens
are those of `docs/rules/objectives.md` and `docs/rules/computer-moves.md`, which this doc points
to rather than repeats; so are E's, K's, W's and A's computer branches.

The presenter is not a module: it has no `ModuleContext`, yields no wait, draws no random number,
says nothing, asks no fix and reads no stray byte. The UI calls its methods around the AI's keys
("Who calls it, and when").

## Contents

- Terms; where it lives and what it may use; the interface; who calls it, and when; what it reads
  and what it writes.
- Part 1: the stretch begins (`begin`)
- Part 2: B's screen (`objectives`)
- Part 3: C's screen (`moving`)
- Part 4: a key of the movement phase (`afterKey`): a unit's move begins, a step, a unit going
  aboard or ashore, the move ends
- Part 5: the AI's waits in other modules (`module`, `hold`, `noUnits`): E, K, W, A, and F's and
  J's prompts
- Part 6: the prompts painted over (`repaint`)
- Part 7: what the stage shows around the AI's keys (the real pauses shown or hidden; a hero's
  result, the replacements' `delay`, K with no units)
- Cross-cutting: the pauses; calls to the foundations; arithmetic; the limits; the deliberate
  changes from the original; the frames of the original (the reference); what the tests check.

## Terms

- **The real screen**: the game's own screen (`Game.screen`, a `ScreenApi`), on which the modules
  draw what a human Whitestone would see as the AI answers their waits. The presenter reads it and,
  in `repaint` only, writes its hi-res page.
- **The presenter's screen**: the presenter's own `ScreenApi`, over the same state block, with its
  own main memory. Everything the presenter draws goes there.
- **The AI's stretch**: a run of the computer Whitestone's waits while the UI shows the presenter's
  screen. It begins at an AI wait when the real screen was on display, and ends when the real
  screen is shown again (a wait of the human's or nobody's, or a real pause the UI plays: the
  stage, `src/ui/stage.ts`).
- **The frame last shown**: the hi-res page last put on the display (the UI's own copy: the real
  screen's, the presenter's, or a pause's frame), given to `begin`.
- **Whitestone's slot entry k**: the four bytes at UD + 4 × (180 + k) of the state block (UD =
  $E7B8): +0 the column, +1 the row. Whitestone's slots are 0 to 159 (`SLOTS[1]`, 160); the
  presenter never looks at entries 160 to 179.
- **On the map**: a square (x, y) with x ≤ maxX and y ≤ maxY, maxX and maxY as the map tables give
  them at that moment (`MapTablesApi`, from the `tables` argument; 69 and 47 in play). A unit aboard
  a fleet has the entry (255, 255): off the map.
- **A word w**: `poke` 0 with w, `poke` 44 with 83, `poke` 45 with 222, `call` 3537 (WL2.DAT's word
  w, as A, E, K and W print it: `docs/rules/reinforcements.md`, "The screen's pieces"). Word 0 is
  HIGHLORD, word 1 WHITESTONE.
- **The whole window**: `poke` 32 with 0, `poke` 33 with 40, `poke` 34 with 0, `poke` 35 with 24, in
  that order (the text window as A sets it at its start, L5E77).
- **The window on (x, y)** (C's showWindow, `docs/rules/computer-moves.md`, Part 4): `poke` 8 with
  x, `poke` 9 with y, `call` 3534, `work` 530,000; then the marker on (x, y); then `work` 330,000.
- **The marker on (x, y)** (C's showCursor): `poke` 8 with x, `poke` 9 with y, `call` 3492 (the
  square drawn inverted, `map.cursor`).

All the numbers in this doc are decimal unless written with `$`.

## Where it lives and what it may use

The presenter is the class `Presenter`, exported from `src/rules/computer/presenter.ts`
(beside B and C; under `src/rules/` the import check and `tsconfig.rules.json` cover it). It may
import what a module may (`docs/rules/reading.md`, "What a module may use"): `src/engine/api.ts`
(`ScreenApi`, `MapTablesApi`), `src/engine/rules/context.ts` (`KeyWait`, `Module`),
`src/engine/state/` (`StateBlock`, `TU`, `UN`, `UD`, `SLOTS`, `Side`), and code under `src/rules/`:
`W_PASS_CYCLES` (1818) from `src/rules/quests/quests.ts`. `rowBase` and `CYCLES_PER_PASS` of
`src/engine/apple2-screen.ts` may be imported too (the screen does); this doc gives their
values where they are used. It never imports `src/engine/foundations.ts`, `src/engine/modules.ts`,
`src/ai/` or `src/ui/`, and never makes a screen: it is given one.

## The interface

The UI (`stage.ts`, `controller.ts`, `main.ts`, `viewer.ts`, and the study
`src/studies/computer-whitestone-game.test.ts`) uses these members. The presenter is given its
screen: it never makes one (code under `src/rules/` may not import `foundations.ts`), so the
caller makes it.

- **The constructor**, with three arguments:
  1. `state`: the game's state block (`Game.state`, the same object the modules change).
  2. `tables`: a function of no arguments that gives the map tables as the game has them now
     (`() => game.mapTables`; the game swaps its tables when the table file at $0B00 changes, so
     the presenter asks each time it needs them and never keeps them).
  3. `screen`: the presenter's screen, a `ScreenApi` made by the caller over the same `state`
     object, with no main memory of its own (all zeros) and no `onDelay` yet: as `makeScreen(state)`
     makes it.

  Making the presenter draws nothing, writes nothing and calls nothing.
- **`screen`**: a read-only property, the screen given to the constructor (the same object). The
  UI sets its `onDelay` (the stage takes each pause's frame there) and reads its `hires()` to show.
- **`begin(shown, ram)`**: the stretch begins on the frame last shown (Part 1). Returns nothing.
- **`objectives()`**: B's screen (Part 2). Returns nothing.
- **`moving()`**: C's screen (Part 3). Returns nothing.
- **`afterKey(before, wait, key)`**: after one of the AI's keys in the movement phase, the unit
  whose move it began centred, each unit that moved drawn as C draws it, and a move that ended
  with its marker taken off (Part 4); `before` is a copy of the state block's 12,288 bytes as they
  were at the AI's wait, `wait` the `KeyWait` the AI answered and `key` the key's code. Returns
  nothing.
- **`hold()`**: draws nothing (Part 5). Returns nothing. Nothing in `src/ui/` calls it; `module`
  calls it itself (Part 5).
- **`module(module, wait, real)`**: one of the AI's waits in a module other than D: what the
  original shows there for a computer side (Part 5). `module` is the wait's module number
  (`Module`), `wait` the `KeyWait`, `real` the real screen. Returns a pause in 6502 cycles, 0 for
  none.
- **`result(real)`**: the frame to show at a real pause of W after the AI's key at a
  hero's menu: the hero's result as the original shows it (Part 5, W's screens; Part 7). `real`
  is the real screen. Returns nothing: the stage shows the frame with the real pause's own
  cycles.
- **`noUnits()`**: K for a computer Whitestone with no units on patrol and no slot used,
  which makes no wait (Part 5, K's screen with no units; Part 7). Returns nothing: it asks its
  pauses through its screen's `onDelay`, as `afterKey` does.
- **`repaint(real)`**: before the real screen is shown again, the AI's battle prompts painted over
  on it (Part 6). Returns nothing.

Every other member is the presenter's own business. None of the methods throws for any state the
game can reach; one that throws is taken by the UI as the AI failing (Whitestone passes to the
human, the real screen shown: `controller.ts`), so the presenter must not throw for any such
state, and does not guard against states that cannot be reached ("The limits").

## Who calls it, and when

None of this is the presenter's code. The UI makes a presenter
when the game has a computer Whitestone and is past the opening (Y, Z, U), and drops it when
Whitestone becomes the human's (a mid-game switch, `Game.chooseWhitestone`, applied as module Q
starts, or the AI failing); a later switch back makes a new one. The presenter is used only when
the game has a screen, and only through the stage: the AI study's games
(`src/studies/ai-diagnosis.test.ts`) give the AI its waits directly and make no presenter, while
the whole-game study `src/studies/computer-whitestone-game.test.ts` plays games with a screen
through the controller and so calls a presenter as the browser does. At each wait the computer
Whitestone answers (`src/ui/owner.ts`: the side moving's in A, D, E, G, K and W; the side a wait
names in E, F and J; never DISPLAY BATTLE?), the stage (`src/ui/stage.ts`) does, before the AI's
key:

1. If the real screen is on display: `begin` with the frame last shown and the real screen's main
   memory, and the presenter's screen is on display from now on.
2. In D: at the movement phase's first AI wait (the first with this turn's TU), `objectives`; the
   AI then plans its turn (seconds), and once its key is chosen, before it is pressed, `moving`.
   At a later wait of the same phase, `moving` again only if step 1 began a stretch (the phase
   taken up again after a wait of someone else's).
3. In any other module: `module`, and a pause it returns is shown with the presenter's screen as
   it is then.

Then the AI's key is pressed and the game runs on to its next wait; if the wait was in D,
`afterKey` with the state as it was at the wait, the wait and the key. Each `work` the presenter
asks (through its screen's `onDelay`) is shown with its frame, in order, and then the presenter's
screen as it rests. The real screen's own pauses while the presenter's screen is on display are
shown or hidden as Part 7 says (of the AI's module, only D's, E's and K's are hidden, and
A's running total's). When a wait of the human's or nobody's comes, or a real pause is played, the
stage calls `repaint` with the real screen, then shows the real screen. The record viewer
(`src/ui/viewer.ts`) runs the same stage key by key over a replayed record, so a replay calls the
presenter exactly as the game did, following the record's player switches.

## What it reads and what it writes

**Reads:**

- the state block (through `state`, and through its screen, which reads the same object): the
  byte TU+1 (K's and A's word, Part 5), UN+30 (W's champions and K's pauses, Part 5), Whitestone's
  slot entries (Part 4), at a MOVE the byte UN (the unit's slot), the byte SL + slot + 180 and the
  byte U2 + that unit (its OP, Part 4), and whatever the screen and its map display read there (the
  font at $FD00, WL2.DAT's words, the map, the unit table: `docs/rules/screen.md`,
  `docs/rules/map-display.md`);
- `before` (Part 4): Whitestone's slot entries as they were, and (at a MOVE) the bytes above;
- the wait and the key given to `afterKey` (Part 4): the wait's `kind`, `title`, `options` and
  `selected`, and the key's code;
- the map tables' `maxX` and `maxY` (through `tables`, Part 4) and nothing else of them;
- `begin`'s `shown` (its bytes 0 to 8,191) and `ram` ($0000–$BFFF of it);
- the real screen: its whole main memory (`ram`, copied in Part 5), its byte $25 (CV: A's
  arrival), its `hires()` page and its `clears` (Part 5, F and J; Part 6);
- the wait: its `kind`, and `title`, `options` and `screen` where Part 5 says.

It reads no RND, no file and no other part of the context.

**Writes:**

- the presenter's screen: its main memory, through `begin` and Part 5's copies (written directly)
  and through every screen action (written by the screen);
- the real screen's hi-res page, $2000–$3FFF, in `repaint` only (written directly): never its
  other main memory, its `clears` or anything else;
- the state block: only what the presenter's screen writes there, which is $FCA7 at each `boxAt`
  (the box's right column, `docs/rules/screen.md`, "Boxes"): 30 after E's PLEASE WAIT box, 33 after
  K's box (Part 5; also in `noUnits`). (Checked: `begin`, `objectives`,
  `moving`, `afterKey` with steps, and `module` in E and K change no other byte of the state block.)
  Nothing reads $FCA7: in the original it is an operand inside BORDER.O's own code, set before
  each use; in the remake only boxes and `drawBox` write it and no code reads it. It matters only
  as a byte of the game's own state block: where the human branch of E or K has left another
  value there at that wait (39, the last box of E's status screen or of K's frame), until the
  next box drawn by any module the browser game's state differs from the same game replayed
  headless (`replay` in `src/engine/game-record.ts`, with no presenter), and a record whose
  fingerprint is taken in that window does not replay to it.

## Part 1: the stretch begins (`begin`)

Given `shown` (a hi-res page: at least 8,192 bytes) and `ram` (main memory: at least 49,152 bytes):

1. The presenter's screen's main memory $0000–$BFFF becomes `ram`'s bytes $0000–$BFFF (written
   directly into the screen's `ram`, not through `poke`).
2. Then its $2000–$3FFF becomes `shown`'s bytes 0 to 8,191. So the hi-res page is the frame last
   shown, and everything else is the real screen's memory: zero page (the text window, the
   cursor), page 3 (the map window's origin), DRAW.F's tables at $0B00–$0D7F, the text page.
3. The module last drawn (Part 5) is forgotten.

Nothing else: the marker's square (Part 4) and the prompts noted (Part 5) are kept as they were;
the screen's `textMode` and `clears` are not touched. No screen action, no pause.

## Part 2: B's screen (`objectives`)

B's screen as `docs/rules/objectives.md`, "The screen", item 1, gives it, after the loader's HOME
and CALL 3528 that come before B, with WHITESTONE in place of HIGHLORD and the column moved to
keep the longer text centred. In order:

1. `home`; `call` 3528 (the loader's, before B).
2. `vtab` 10; `htab` 5; print `WHITESTONE SETTING OBJECTIVES` and end the line (`print`, then
   `cr`). The text is 29 characters, columns 5 to 33 (B's 27 at column 6).

No pause: B's `work` of 39,000,000 cycles labelled `highlordObjectives` (objectives.md, Part 22) is
not made, nor B's closing `home` and `poke` 9. The screen stays as it is while the AI plans its
turn, for as long as that takes. Nothing else is drawn or written: no text window is set first
(`home` and `call` 3528 work on the window the presenter's main memory holds, as `begin` or Part
5's last copy left it), and no `mark` is made.

## Part 3: C's screen (`moving`)

C's start with a screen (`docs/rules/computer-moves.md`, Part 1, step 3, after the loader V4's POKE
880, 0 and its HOME and CALL 3528), with WHITESTONE MOVING in place of HIGHLORD MOVING. In order:

1. The marker's square (Part 4) becomes none.
2. `poke` 880 with 0 (the loader's: the window view).
3. `home`; `call` 3528.
4. `poke` 3225 with 1; `poke` 801 with 0; `poke` 798 with 0; `poke` 837 with 255; `poke` 843 with
   255.
5. The window on (0, 0) (C's showWindow, with C's x and y both still 0): `poke` 8 with 0, `poke` 9
   with 0, `call` 3534, `work` 530,000; `poke` 8 with 0, `poke` 9 with 0, `call` 3492; `work`
   330,000.
6. The marker on (0, 0) again (C's showCursor): `poke` 8 with 0, `poke` 9 with 0, `call` 3492.
7. `vtab` 22; `htab` 11; print `WHITESTONE MOVING` and end the line. The text is 17 characters,
   columns 11 to 27 (C's 15 at column 12).

So the window shows the map's corner, origin (0, 0), with the square (0, 0) inverted, and the line
below the map. The two pauses are unlabelled `work`s. As in Part 2, no text window is set first.
The module last drawn (Part 5) is left as it was.

The presenter makes no `mark` anywhere: not C's `mark(0x58C3)` at each unit's move nor its
`mark(0x81EC)` at the end (computer-moves.md, "The pauses, the marks and without a screen"), in
this part or the next.

## Part 4: a key of the movement phase (`afterKey`)

Given `before`, the state block's bytes at the AI's wait (its byte 0 is $D000: the byte of
original address a is `before`[a − $D000], or `before` may be wrapped in a `StateBlock` and read
with `peek` on original addresses), the `wait` the AI answered and the `key` it pressed (its
code). The presenter keeps **the marker's square**: the square the marker is drawn on, or none.
`moving` makes it none (Part 3); `begin` leaves it as it was.

**Taking the marker off** is, when the marker's square is (x, y): `poke` 8 with x, `poke` 9 with
y, `call` 3531 (the square drawn normally, `docs/rules/computer-moves.md`, Part 4, redrawSquare),
no pause; the marker's square becomes none. With none, it does nothing.

In order, for each call:

1. **A move that ended without a menu.** If the wait is neither a direction wait (`kind`
   `direction`) nor the MOVE menu (`kind` `menu`, `title` `MOVE`), take the marker off. (D's stop
   check ends a move at once, with no menu, when a step leaves the unit where it can't stop
   (`docs/rules/movement.md`, "The MOVE menu", step 1); the AI's next key, at another wait, is
   then the first the presenter sees after the move.)
2. **A unit's move begins** (the original's C centres on every unit it takes that has OP left,
   `docs/rules/computer-moves.md`, Part 8, step 8, whether or not it then steps). If the wait is
   the unit menu (`kind` `menu`, `title` `UNIT`), the key is space (32) and the option selected
   (`options[selected]`) is MOVE: let slot be the byte UN in `before`, (x, y) Whitestone's slot
   entry slot in `before`, unit the byte SL + slot + 180 in `before` and op the byte U2 + unit in
   `before` AND 63. If op is not 0: **the window on (x, y)** (Terms: `poke` 8 with x, `poke` 9
   with y, `call` 3534, `work` 530,000, then the marker on (x, y), `work` 330,000); the marker's
   square becomes (x, y). Nothing else: a later step of the same unit is not centred again, and a
   move that makes no step at all is centred all the same. (The AI takes a unit to move it, so
   C's other test, that the unit has somewhere to go, is the AI's own plan.)
3. For slot = 0 to 159, in order: (ox, oy) = Whitestone's slot entry slot in `before` (+0, +1);
   (nx, ny) = the same entry in the state block now. If ox = nx and oy = ny: the next slot.
   Otherwise: **the change** of slot from (ox, oy) to (nx, ny), below; then the next slot.
4. **A move that ended with EXIT.** If the wait is the MOVE menu (`kind` `menu`, `title` `MOVE`),
   the key is space (32) and the option selected is EXIT: take the marker off. (Taking it off
   follows the changes: a unit D sent back to the last square it could stop on is drawn first,
   below.)

"Now" is when `afterKey` is called: after the AI's key and everything the game ran before its next
wait. Any change of a Whitestone entry made in between counts, whichever module made it (in play
only D's steps, loading and unloading change them).

**The change** of slot from (ox, oy) to (nx, ny):

1. Take maxX and maxY from the tables (`tables()` called once, here, for this change).
2. **Off the map at either end** (the old or the new square not on the map: a unit going aboard a
   fleet, or put ashore from one): if (ox, oy) is on the map, `map.changedSquare` with ox, oy; then,
   if (nx, ny) is on the map, `map.changedSquare` with nx, ny. Nothing else: no window, no marker,
   no pause, and the marker's square stays as it was. (Both off the map: nothing at all.)
3. **On the map at both ends** (a step):
   1. `map.changedSquare` with ox, oy (the old square drawn without the unit, normally: a marker
      there is gone).
   2. `poke` 8 with nx; `poke` 9 with ny; `map.follow` (the window scrolls if the new square is on
      its edge); `map.changedSquare` with no arguments (the new square, with the unit, if it is in
      the window); `map.cursor` (the new square inverted: the marker). The marker's square becomes
      (nx, ny).
   3. `work` 380,000.

The display calls are `docs/rules/map-display.md`'s: `changedSquare(x, y)` sets $08 and $09 to
the square and draws it if it is in the window; `changedSquare()` draws ($08, $09); `follow` reads
$08 and $09; `cursor` draws ($08, $09) inverted. The display draws from the presenter's screen's
main memory (its window origin $0318, $0319, its tables at $0C80–$0D7F as `begin` copied them, the
display mode $0370) and from the state block (the units and the map as they are now). No `poke`
of 235, 251, 799, 800 or 804 is made: those are C's around its own calls, which the presenter does
not use.

So, as C draws a unit's move (computer-moves.md, Part 12, step 16.3: `map.movedUnit`, which draws
the old square, steps, follows, draws the new square and, with 804 set, inverts it): the window is
centred on the unit with the marker (step 2), each step redraws the old square, follows and draws
the new square with the marker, then C's 380,000-cycle pause, and the move's end takes the marker
off (C's endWithRedraw, Part 13: the square redrawn, no pause). The new square is the state's, not
the display's own step: a change of more than one square is drawn where the unit now is (a square
outside the window after `follow` is simply not drawn).

**The marker's square** is a square, kept from one `afterKey` to the next. It is set by a move's
centring (step 2) and by each step drawn (the change's step 3.2), and made none when it is taken
off and by `moving`. It survives a unit going aboard or ashore (the change's step 2), any number
of keys that move nothing, and `begin`. So the marker is never left on the screen after a unit's
move ends: the last unit moved shows its square normal while the presenter's screen is shown (as
C's frames do), and the next unit's centring (step 2) redraws the whole window.

With several slots changed by one key, each is drawn in slot order (not the order the units
moved in), with its pause. A change off the map between them changes nothing of this.

## Part 5: the AI's waits in other modules (`module`, `hold`, `noUnits`)

**`hold`** draws nothing, writes nothing and asks no pause: the frame stays.

**`module(module, wait, real)`**, by `module`:

- Diplomacy (5, E): if the module last drawn is not 5, **E's screen** (below). Returns 0.
- Subversion (11, K): if the module last drawn is not 11, **K's screen**. Returns K's end pause
  when it drew the screen (below), else 0.
- Quests (23, W): **W's screens**; returns what they give.
- Reinforcements (1, A): **A's screens**; returns what they give.
- Combat (6, F) and Naval (10, J): **the prompt noted**, then `hold`. Returns 0.
- Any other module: `hold`. Returns 0.

In every case the module last drawn then becomes `module`. So E's and K's screens are drawn once a
stretch, at the module's first AI wait in it, and held for its other waits; `begin` forgets the
module, so a new stretch in the same module draws it again (and K's end pause is returned again).

The cycles returned are not a screen pause: the presenter makes no `delay` or `work` for them, and
the UI shows the presenter's screen, as it is when `module` returns, for that long (with no human
playing, W's longer still: the UI adds its quests' delay, `extraMillis`). They have no label.

### E's screen (PLEASE WAIT A MOMENT)

E's start for any side (`docs/rules/diplomacy.md`, Part 1, step 2, L505A and L6EEB), drawn on the
whole screen:

1. The whole window (pokes 32, 33, 34 and 35 with 0, 40, 0 and 24).
2. `home`; `call` 3528.
3. `boxAt` 0, 0, 39, 23; `boxAt` 7, 9, 30, 13.
4. `vtab` 12; `htab` 10; print `PLEASE WAIT A MOMENT` and end the line.

E's inner window and its pokes of 792 and 793 are not made. The box is held for the rest of E ("The
deliberate changes from the original", 5).

### K's screen (SUBVERSION PHASE)

K's computer side's frame (`docs/rules/subversion.md`, Part 2, step 1, L4D96):

1. The whole window.
2. `home`; `call` 3528.
3. `boxAt` 0, 0, 39, 23; `boxAt` 5, 8, 33, 12.
4. `vtab` 11; `htab` 8; the word (the byte TU+1, read now: 1, WHITESTONE); print ` SUBVERSION
   PHASE` and end the line.

K's computer branch then makes its list's empty `vtab`, `htab`, `inverse` and `normal` (L587A
prints no name), which the presenter does not make. The box is held for the rest of K.

**K's end pause** (`docs/rules/subversion.md`, Part 15, step 1: the original's K ends a
computer side's phase with `delay` 3000 + 500 × (the byte UN+30), a compiled loop): the call that
draws K's screen returns (3000 + 500 × (the byte UN+30, read now)) × 677 cycles
(`CYCLES_PER_PASS.compiled`), no label: the UI shows the presenter's screen, the box, for that
long, before the AI's first K key. For UN+30 = 1, 2,369,500 cycles; for 9, 5,077,500 (3,500 and
7,500 passes). It is returned once each time K's screen is drawn, not at K's later waits.

**`noUnits()`: K with no units** (`docs/rules/subversion.md`, Part 2, steps 1 and 4: a
side with no unit on patrol and no slot used, the byte TU+332+side 0, has nothing to list: K says
so and ends, with no wait). The original's computer K then shows the same box as above and:

1. K's screen, as above, drawn whatever module was drawn last (the module last drawn becomes 11).
2. `vtab` 8; `htab` 10; `inverse`; print `NO UNITS AVAILABLE!!` (not ended); `normal`; then `work`
   (3000 + 500 × (the byte UN+30)) × 677 cycles, no label (the original's `delay` 3000 + 500 ×
   UN+30 at L69A5).
3. `work` of the same cycles, no label (K's end pause, as above, on the same frame).

The frame of both pauses is the box with SUBVERSION PHASE and NO UNITS AVAILABLE!! on row 8 (in
inverse). The marker's square, the prompts noted and the other state are untouched.

### W's screens

- **A hero's choice**: the wait is a `'menu'` with `title` `HERO`.
  1. The real screen's whole main memory ($0000–$BFFF) is copied into the presenter's screen's
     (written directly). The presenter's screen is now the hero's panel and picture and the menu
     as the real W drew them, with the AI's highlight where the wait has it.
  2. The menu's columns, by its first item `options[0]`: `REST`: 3, 9, 19; `REST PARTY`: 3, 15, 25;
     `ESCAPE`: 3, 11, 17 (`docs/rules/quests.md`, "The screen's pieces", a menu's item). Any other
     first item: return 0 now (the copy stays as it is). The three texts and their columns are
     noted for `result`. With no menu noted (a new stretch, or a first item other than these),
     `result` draws nothing of its own: the frame is the real screen as it is, copied as above.
  3. For a = 0, 1, 2 in turn: for a = 0, `inverse` first; then `vtab` 18; `htab` the a-th column;
     print `options[a]` and end the line; `normal`.
  4. Return 0.

  So the menu shows item 0 in inverse and the others normal, as W draws it for a computer side
  (quests.md, Part 7, steps 2 and 3: the computer's choice is never shown), whatever item the AI
  has highlighted. Each yield of the wait (each key the AI moves the highlight with) copies and
  draws again.
- **The champions**: the wait is a `'space'` with `screen` `champions`.
  1. The real screen's whole main memory copied, as above (the champion status display as the
     real W drew it, with PRESS <SPACE> TO CONTINUE in inverse on row 22).
  2. `normal`; `vtab` 22; `htab` 3; `spc` 25 (25 spaces, normal: the PRESS line's 25 characters
     blanked).
  3. Return (6000 + 1000 × the byte UN+30) × 1818: W's long pause for a computer side (quests.md,
     Part 11, step 1, line 9500: 6000 + 1000 × UN+30 passes of 1818 cycles, `W_PASS_CYCLES`), with
     UN+30 read now. For UN+30 = 1, 12,726,000 cycles; for UN+30 = 5, 19,998,000.
- **A hero's result** (`result(real)`, called at each real pause of W that follows the
  AI's key at a hero's menu, Part 7): what the original shows for a computer side after its
  choice is made, a result on row 20 (`docs/rules/quests.md`, "The screen's pieces": a result)
  under the panel and the menu with its first item in inverse:
  1. The real screen's whole main memory ($0000–$BFFF) is copied into the presenter's screen's
     (written directly): the hero's panel and picture, the menu as the real W drew it with the
     AI's highlight, and the result the real W has drawn (and, for KILLED!!, P6 over the picture).
  2. The menu's items are drawn as in the hero's choice above, steps 2 and 3, with the
     texts and columns the presenter noted at that menu (item 0 in inverse, the others normal,
     whatever item the AI chose); so the screen is the original's: the first item
     highlighted, the result on row 20.
  3. The frame is the presenter's screen's, shown for the real pause's own cycles (the short
     pause: 2500 + 500 × UN+30 passes of 1818, `W_PASS_CYCLES`). A second result for the same
     hero (HEALED!! then DISCOVERED!!) is shown the same way, over the first.
- **Any other wait in W** (none comes in play): return 0, nothing drawn, nothing copied.

### A's screens

- **A wait in A that is not a `'space'`** (none comes in play): return 0, nothing drawn.
- **An arrival or an item received**: a `'space'` with `screen` `arrival`.
  1. The real screen's whole main memory copied (the map centred on the unit, its marker, the
     unit's line on row 22, HAS RECEIVED on row 23 for an item, and the PRESS line: A's unit's
     display, `docs/rules/reinforcements.md`, Part 3).
  2. `normal`; `vtab` with (the real screen's main memory byte $25, CV) + 1; `htab` 1; print 39
     spaces (the line not ended). A printed its PRESS line on row 23 for an arrival or 24 for an
     item (L5438) with no carriage return, so CV is still that line's: the PRESS line is blanked,
     as for a computer side, which never prints it (L5B1D).
  3. Return 1,015,500: A's computer-side `delay` 1500 at L5D21 (1500 passes × 677 cycles,
     `CYCLES_PER_PASS.compiled`).
- **The replacements**: a `'space'` with `screen` `replacements`.
  1. The real screen's whole main memory copied (the map, REPLACEMENT PHASE, the running total and
     the PRESS line).
  2. `call` 3549 (the lines below the map cleared); `inverse`; `vtab` 21; `htab` 1; the word (the
     byte TU+1: WHITESTONE); print ` REPLACEMENT PHASE` and end the line; `normal`.
  3. Return 0.

  As A's Part 10, step 4 draws it for both kinds of side, with nothing below: a computer side's
  running total and PRESS line are never printed (L67A7). (The original's A also makes
  its `delay` 3000 at the start of the replacements, before this line, for both kinds of side
  (reinforcements.md, Part 10, step 1); that pause is the stage's to show, Part 7.)
- **Any other `'space'` wait in A** (none comes in play): return 0, nothing drawn.

### F's and J's prompts: noted, not drawn

The AI's battle prompts are the waits of F and J that name Whitestone (`side` 1): in F its orders
(WHITESTONE ORDERS:, an attacker's or a defender's), its dragons' menu (same title, DRAGON FEAR and
ATTACK) and ADVANCE? (`docs/rules/combat-setup.md`, "Every wait"); in J its WHITESTONE PLAYER menus
(CONTINUE BATTLE or WITHDRAW; PURSUE ENEMY or END BATTLE), ENTER MAELSTROM? and NAVAL COMBAT OVER
(`docs/rules/naval.md`). F's MAP screen has no `side`, so it is nobody's (the AI never chooses MAP),
and DISPLAY BATTLE? is never the AI's (`src/ui/owner.ts`). The prompts are drawn by the real F and J
on the real screen. The presenter draws nothing for them (the original skips a computer side's
prompts), and notes each for `repaint`. It notes every wait `module` is given in F (6) or J (10),
whatever its kind or its `side`, with no filter of its own: the stage decides which waits are the
AI's and gives the presenter only those. A note holds:

- **where it was drawn**, its cells, each a left, top, right and bottom in text columns 0–39 and
  rows 0–23, counting from 0:
  - in F (6), any prompt: the battle screen's frame and everything inside it but the menu lines'
    inside: (0, 0, 39, 17), (0, 18, 0, 18), (39, 18, 39, 18), (0, 19, 39, 19), (0, 20, 0, 20), (39,
    20,
    39, 20), (0, 21, 39, 23), in that order. Rows 18 and 20 (the screen's rows 19 and 21, VTAB
    counting from 1: the side's ORDERS: line and the items or ADVANCE?, L6C85) are left out but for
    their columns 0 and 39 (the frame's sides), because F's next prompt always draws those lines
    again (DISPLAY BATTLE?, or a human's own battle screen);
  - in J (10), a `'menu'` with `title` `ENTER MAELSTROM?` (L662C: the map centred on the fleet,
    its cursor and the lines below): the whole screen, (0, 0, 39, 23);
  - in J, any other prompt (the PLAYER menus and NAVAL COMBAT OVER, below the map: CALL 3549's
    lines): (0, 20, 39, 23);
- **the real screen's frame at the wait**: a copy of `real.hires()` (8,192 bytes) as it is now;
- **the real screen's count of clears** now (`real.clears`).

The note is added to the end of the presenter's list of prompts, which only `repaint` empties
(neither `begin` nor `moving` does).

## Part 6: the prompts painted over (`repaint`)

Given `real`, the real screen, about to be shown again. Take the list of prompts noted, and empty
it. Then for each prompt, in the order noted:

1. If `real.clears` is not the prompt's count of clears: the prompt is left alone (the real screen
   was cleared since: a fresh screen was drawn for whoever comes next, such as a human defender's
   own battle screen, with nothing of the prompt left).
2. Otherwise, for each of its cells (left, top, right, bottom) in order, and each text row r from
   top to bottom:
   1. The row's span is the bytes of main memory at rowBase(r) + 1024 × line + c, for line = 0 to
      7 and c = left to right, where rowBase(r) = 8192 + 128 × (r mod 8) + 40 × INT(r ÷ 8) (the
      hi-res address of the text row's first line).
   2. If every byte of the span in the real screen's main memory equals the prompt's frame's byte
      at the same address less 8192 (the span is still as the prompt left it): every byte of the
      span in the real screen's main memory becomes the presenter's screen's byte at the same
      address (the presenter's last frame, which is what was on display).
   3. Otherwise (the span was drawn on since the prompt: DISPLAY BATTLE? over the AI's battle
      screen, for one), it is left as it is.

Each span's test reads the real screen as the spans painted before it left it (in this prompt and
the ones before), so the order matters where prompts overlap: a span the first prompt painted no
longer matches the second prompt's frame, unless the two agree there, and is left as painted.

Only the hi-res page changes: the real screen's main memory outside $2000–$3FFF (zero page, the
text page, the modules' variables, everything the modules read) and its `clears` are left alone,
and so is the presenter's screen. With no prompt noted, nothing happens.

So when a human Highlord attacks the AI and the AI gives its defender's orders, the real screen at
the human's DISPLAY BATTLE? (drawn over the AI's battle screen, with no clear) shows the frame that
was on display before (the presenter's: the human's own battle screen as last shown), with only
DISPLAY BATTLE?'s two lines (rows 19 and 21, inside the frame's sides) as F drew them. When the AI
attacks a human defender, the human's battle screen, drawn on a cleared screen after the AI's
orders, is left as F drew it. With a computer Highlord no human plays, so DISPLAY BATTLE? is
answered unseen (`src/ui/controller.ts`) and `repaint` comes only at the next wait or pause shown,
after F has cleared the screen (combat-setup.md, step 9.4): it changes nothing. A test calls `repaint` directly at
DISPLAY BATTLE? after the AI attacks a computer Highlord, a case the UI never reaches; the rule is
the same.

## Part 7: what the stage shows around the AI's keys

The stage (`src/ui/stage.ts`) decides which screen is on display around the AI's keys: the real
screen's, or the presenter's. This part says what the screen shows, which follows the original's
computer side in the three places below (a hero's result, the replacements and K with no units). It
is stated as what is shown and for how long, not as how the stage does it. A real
pause is one the real modules ask through the real screen's `work` and `delay`; each has its own
cycles.

**The real pauses, while the presenter's screen is on display** (an AI stretch, Part 1), by the
module of the AI's last wait:

| Real pause | Shown? | With which frame |
|---|---|---|
| D's | no (none is labelled) | |
| E's, but a new ally's units (`alliance`, with a delay of its own, no human playing) | no; the alliance pause yes | the real screen's |
| K's, when the AI has waited in K | no | |
| K's NO UNITS AVAILABLE!! pause, when the AI made no wait in K | no: `noUnits` is shown instead | |
| W's, each | **yes** | a result's pause: `result`'s frame; any other: the real screen's |
| A's `delay` 3000 at the replacements' start | **yes** | below |
| A's running total's `work` 31,000, 203 of them | no | |
| F's and J's, and any other | yes, ending the stretch | the real screen's (`repaint` first) |

**A hero's result.** After the AI's key at a hero's menu, the real W makes its outcome (Part 8
of `docs/rules/quests.md`): a result on row 20 with the short pause, once or twice (HEALED!! then
DISCOVERED!!), and for KILLED!! the picture P6 first. The original's computer side shows the same
(its frames: "result 121" samples, `The frames of the original`), over the menu with its first item
in inverse. The screen shows each such pause with `result`'s frame (Part 5), for the pause's own
cycles (2500 + 500 × UN+30 passes of 1818). The result pauses are the pauses W makes after a hero's
menu key (Part 8 of quests.md). W's only other real pauses are PARTY DISCOVERED BY ENEMY!! and a
hero's KILLED!! line (Part 6 of quests.md), each with the short pause: they are the real screen's,
shown for their own cycles. The champions' long pause is the one `module` returns (Part 5), not a
real pause: a human side's W has a wait there, not a pause.

**The replacements.** The original's A makes `delay` 3000 at the start of the replacements for
every side (reinforcements.md, Part 10, step 1), then draws REPLACEMENT PHASE; a computer side
shows no running total and no PRESS line. With the AI playing Whitestone the screen shows:

1. A's `delay` 3000 (3000 passes of 677 cycles, 2,031,000 cycles; the real A's pause, shown for
   its own cycles) on the screen as it stands then: when the AI's last wait was A's arrival or
   item (an arrival for Whitestone before its replacements), the presenter's frame of that wait
   (the arrival's display with its PRESS line blank, Part 5); otherwise (the AI's last wait was
   W's champions) the real screen's, which is A's own start as the original has it;
2. then the replacements' frame (Part 5: REPLACEMENT PHASE on row 21, nothing below), with no
   running total: the real A's 203 `work` 31,000 and its running total's lines on rows 22 and 23
   are not shown, and the PRESS line is never on the screen (the replacements' wait is the AI's,
   answered at once).

**K with no units.** When the computer Whitestone is the side moving in K and has no unit on
patrol and no slot used, the real K makes no wait (it says NO UNITS AVAILABLE!! at once with its
pause and ends). The original's computer K shows its box and the same line and pauses
(subversion.md, Part 2, steps 1 and 4; Part 15). The screen shows the presenter's `noUnits`
frames (Part 5) in place of the real K's: the real K's human frame (SUBVERSION PHASE on row 3)
and its NO UNITS AVAILABLE!! pause are not shown. The stage knows it is this case when a real
pause of K comes (the NO UNITS AVAILABLE!! one is the only pause K makes when the AI has made no
wait in it) while the side moving is the computer Whitestone: the stage begins a stretch first if
the real screen was on display (Part 1), then calls `noUnits`; the two pauses it asks are shown
with their frames, in order, and the real K's own pause is not shown. Nothing else follows from
it: the game runs on to E.

What this does not change: the real pauses of the human Highlord's and nobody's modules are shown
as before, and a record's replay runs the same stage ("Who calls it, and when"), so it shows
the same.

## The pauses

| Pause | Call | Cycles | Label | Where |
|---|---|---|---|---|
| the window centred | `work` | 530,000 | none | Part 3, step 5; Part 4, step 2: a unit's move begins (each MOVE chosen on a unit with OP left) |
| the marker put on | `work` | 330,000 | none | right after the one above, each time |
| a step | `work` | 380,000 | none | Part 4, each step on the map |
| W's champions | returned by `module` | (6000 + 1000 × UN+30) × 1818 | none | Part 5 |
| A's arrival or item | returned by `module` | 1,015,500 | none | Part 5 |
| K's end pause | returned by `module` | (3000 + 500 × UN+30) × 677 | none | Part 5, when K's screen is drawn |
| K with no units: NO UNITS AVAILABLE!! | `work` (`noUnits`) | (3000 + 500 × UN+30) × 677 | none | Part 5 |
| K with no units: the end | `work` (`noUnits`) | (3000 + 500 × UN+30) × 677 | none | Part 5, on the same frame |
| a hero's result, A's `delay` 3000 | the real pauses, shown by the stage | their own (2500 + 500 × UN+30 passes of 1818; 3000 passes of 677) | their own | Part 7 |

Nothing else pauses: not B's screen, E's, a hero's choice, A's replacements, a unit going
aboard or ashore, F's or J's prompts, `repaint` or `begin`. Each `work` is reported to the
presenter's screen's `onDelay` with its cycles and an undefined label (`docs/rules/screen.md`,
"`work`"), at that moment's frame; the UI shows each for its length (`pauseMillis`), as it shows
the original's.

## Calls to the foundations

Only the presenter's screen and its map display (`screen.map`): `home`, `call` (3528, 3531, 3534,
3492, 3537, 3549), `poke`, `vtab`, `htab`, `print`, `cr`, `spc`, `inverse`, `normal`, `boxAt`,
`work`,
`map.changedSquare`, `map.follow` and `map.cursor`; and the screens' `ram`, the real screen's
`hires` and `clears`. No map routine (`mapRoutines`), no result pages, no pictures, no loader. The
map display's centring and cursor are reached through `call` 3534 and 3492, as listed (the same
calls as `map.centre` and `map.cursor`: reading.md, "How a module reaches the foundations").

## Arithmetic

No value needs the FAC: every number is a whole number worked out exactly (the champions' pause
is at most (6000 + 1000 × 255) × 1818, well within a double's whole numbers; UN+30 is 1 to 9 in
play). The comparisons are of bytes.

## The limits

- **A Whitestone with no units.** B's and C's screens are drawn as always (Part 3's centring on
  (0, 0) and its two pauses included); no slot changes, so `afterKey` draws nothing. K has no wait
  then (none on patrol and the byte TU+332+1, its last slot used, 0: `docs/rules/subversion.md`,
  Part 2, step 4, NO UNITS AVAILABLE!! and the end), so `module` is never called in K: the stage
  calls `noUnits` instead (Parts 5 and 7), which draws K's box, NO UNITS AVAILABLE!! and the two
  pauses as the original's computer K does.
- **A unit aboard a fleet.** Going aboard empties its slot entry ((255, 255): off the map), so its
  old square is redrawn and nothing else (Part 4, step 2). A fleet's cargo has no slot entry while
  aboard, so it is not drawn as the fleet sails: only the fleet's slot changes. Put ashore, the unit
  takes a slot (perhaps another number), whose entry goes from (255, 255) to its square: that
  square is redrawn, nothing else.
- **The marker's square** is a square (Part 4). It survives a unit going aboard or ashore, any
  number of keys that move nothing, and `begin`; only `moving` forgets it, and a move's end takes
  it off. A stretch broken by another's wait in the middle of the movement phase calls `moving`
  again, which redraws C's screen with its two pauses and forgets it. None comes in play: no wait of
  D has `side`, so every wait of
  Whitestone's movement phase is Whitestone's (`docs/rules/movement.md`, "No wait of D gives
  `side`"; `src/ui/owner.ts`), D's MAP view yields no wait of its own (the game toggles the display
  and runs D again), and the real screen's pauses in D are hidden (none is labelled). (Checked by
  running the stage over two games, computer against computer and against a human Highlord, turns
  7 to 13: no wait of Whitestone's phase in D was another's, and `moving` was never called again.)
- **A unit with no OP at a MOVE, or a move with no step.** A MOVE chosen on a unit with no OP left
  centres nothing (Part 4, step 2); a unit with OP is centred even if the move makes no step
  (the AI's driver gives every move at least one step, so this is a constructed case).
- **A change of more than one square** (D's ABORT puts a unit back where it started, and AUTO MOVE
  goes several squares on one key; the AI uses neither, so not in play) is drawn as one step from
  the old square to the new (Part 4).
- **A square at the map's edge or the window's**: `follow` scrolls as `docs/rules/map-display.md`
  says; a new square outside the window afterwards is not drawn, and neither is its marker.
- **A mid-game switch of players** (`Game.chooseWhitestone`): the UI drops the presenter when
  Whitestone becomes the human's and makes a new one (with a new screen) when Whitestone becomes
  the computer's again, at a turn's start; nothing carries over from the old one (its last unit,
  its module drawn, its prompts noted). A switch of the Highlord's player (`chooseHighlord`) does
  not touch the presenter, though it changes which prompts reach it (a computer Highlord's prompts
  never do; a human defender's battle screen is drawn after a clear, so `repaint` leaves it).
- **A replay in the record viewer**: the same stage over the replayed game calls the presenter at
  the same waits with the same arguments, so it draws the same frames (the frame last shown is the
  viewer's own `resting` copy). The presenter keeps nothing outside itself. One setting can change
  where a stretch ends: the Alliances delay (below), read from the viewer's settings when the
  record is replayed; with another value there than in the game, E's PLEASE WAIT may be drawn again
  in one and not the other.
- **`repaint` after a battle prompt**: Part 6. A prompt whose screen was cleared since is skipped
  whole; a span drawn on since is skipped; with nothing noted, nothing changes. A stretch that ends
  with the presenter failing (the stage's `abandon`) does not call `repaint`: its prompts stay
  noted and are tested at the next `repaint`, where a cleared screen skips them.
- **The real screen's CV at A's arrival** is 22 or 23 (rows 23 or 24), so the `vtab` is 23 or 24.
  A CV of 24 or more would make `vtab` 25 or more, which throws (`docs/rules/screen.md`, "`vtab`");
  A never leaves one, and the presenter does not guard it.
- **E's DEPLOY in the Highlord's phase** (a nation that sides with Whitestone after the Highlord's
  war, its DEPLOY waits naming Whitestone): an AI wait in E like any other, so PLEASE WAIT is drawn
  there too, once a stretch. A new ally's units (E's pause labelled `alliance`, in either side's
  phase) are shown on the real screen only with no human playing and the Alliances delay
  (`watchAlliance`, 5 seconds by default) above 0: the stage then ends the stretch for them, so the
  next AI wait in E begins a stretch and draws PLEASE WAIT again. Otherwise that pause is hidden
  like E's others and PLEASE WAIT stays. (Both checked by running the stage, with the delay 0 and
  5 seconds.)
- **Playing on past turn 30**: the presenter reads no turn and no table by the turn.

## The deliberate changes from the original

Each is on purpose:

1. **WHITESTONE where the original says HIGHLORD.** The original's B and C print HIGHLORD SETTING
   OBJECTIVES and HIGHLORD MOVING whichever side they play for. The presenter prints WHITESTONE
   SETTING OBJECTIVES at column 5 (B's text at column 6) and WHITESTONE MOVING at column 11 (C's at
   column 12), each one column left to stay centred, being two characters longer.
2. **B's screen stays for the AI's own planning time**, with no pause of its own (B's measured
   39,000,000-cycle `work` is not made).
3. **The steps are those the AI's keys make**, drawn as C draws a step (the centring when a unit's
   move begins, the marker, the 530,000, 330,000 and 380,000-cycle pauses). D's
   menus, cursor, MAP views and attack targeting, which the AI goes through, are never shown: C
   shows none.
4. **A unit going aboard or ashore is a plain redraw of its square**, with no centring, marker or
   pause (C centres the window on each unit it loads, with both pauses: computer-moves.md, Part 16,
   takeAboard).
5. **E: PLEASE WAIT A MOMENT is held for the whole module.** The original shows it, then clears
   the screen while a computer side's alliance and missions run (the frames below: 89 samples, then
   cleared 140); the cleared frame is the less telling of the two.
6. **K: the SUBVERSION PHASE box is held for the whole module**, the computer's patrols being
   chosen unseen (the original's frames: the box 47 samples, then cleared 101).
7. **F's and J's prompts for the AI are not drawn**: the presenter keeps the frame last shown until
   the next screen meant to be seen, and `repaint` takes the prompts off the real screen. The
   original's F clears the screen at its start, so its DISPLAY BATTLE? for a computer Highlord's
   attack on a computer Whitestone (asked of Whitestone) is on a cleared screen; in the remake that
   DISPLAY BATTLE? is nobody's and, with no human playing, answered NO unseen (`src/ui/owner.ts`,
   `controller.ts`), so it is not shown. For a human Highlord's attack it is drawn over the human's
   own battle screen in both.

## The frames of the original (the reference)

Made by running the original headless from the JUL/AUG 349 news (after the Silvanesti battle;
the `defendingResults` save state) with `UN + 21` POKEd to 1 (Whitestone's computer flag), through
the next turn's start and both sides' movement phases, to the following turn
(`src/test-support/computer-whitestone.ts` records the text screen at each module start, each
pause, and every 20,000 instructions while a module runs; with each, the hi-res screen read back
as text, which is what is shown: the text page is never shown, and HOME clears it where CALL 3528
clears the hi-res screen, so the two can differ). `computer-whitestone.test.ts` checks that
the run plays through: B ran for Whitestone (TU+1 = 1), SETTING OBJECTIVES and MOVING were shown,
and the turn ended without waiting for a key.

Findings:

- The original does play a computer Whitestone with its own code: the initiative side (here the
  Highlord) runs B then C, then combat; Whitestone's phase then runs B and C again (`TU+1` = 1 at
  that B), with no D and no keys asked. Nothing hangs.
- B and C are the Highlord's modules and **do not say Whitestone**: for Whitestone they show the
  same "HIGHLORD SETTING OBJECTIVES" and "HIGHLORD MOVING".
- B and C wait for no key, so they have no pause: the screen changes while they work. (B's text
  appears "typed out": that is the screen's printing, objectives.md, "The screen".)
- Combat: the Highlord's attack on Silvanesti (first phase) paused for F's "WHITESTONE ORDERS:
  DISPLAY BATTLE?" even with the flag set, and H's result lists. Whitestone's own phase made no
  attack in this save, so J and F passed straight to the news.

| Module | What is on screen | How long |
|---|---|---|
| W (turn start) | Highlord and Whitestone quest and champion status displays (rescues, wounded, "QUEST IS PROCEEDING ON SCHEDULE") | per screen, with pauses for the player's choices |
| A | "REINFORCEMENT PHASE", then each arrival ("NERAKA 8TH BAAZ DRACONIAN"), "HIGHLORD REPLACEMENT PHASE", the same for Whitestone | no pause; the text is written line by line |
| K | "HIGHLORD SUBVERSION PHASE", then "WHITESTONE SUBVERSION PHASE" | no pause |
| E | "PLEASE WAIT A MOMENT" while the diplomacy and the computer's missions run | no pause |
| S | "COUNTRY STATUS" lists (press space), then "CALCULATING SCORE" and the score table (press space) | two pauses |
| B | "HIGHLORD SETTING OBJECTIVES" (typed out, centred) | the computer's thinking: no pause, the longest run (the main cost of a turn) |
| C | "HIGHLORD MOVING" | no pause, then straight to combat |
| J, F, H | battle menus and results; F asks "WHITESTONE ORDERS: DISPLAY BATTLE?" for the Highlord's attack and H lists each side's units with their losses (press space) | pauses |
| F (turn end) | the news screens (SEP/OCT 349), disk prompts ("INSERT FRONTSIDE OF GAME DISK", press space) | pauses |

("Pause" in this table means a key asked; the computer branches' own `delay`s are in the module
docs.)

### Whitestone's turn start, screen by screen (hi-res)

How long each screen stays is counted in samples of 20,000 instructions (to compare the screens
with each other, not a time). Part 5 is what the presenter shows while the computer Whitestone
answers the same module's waits as a human.

| Module | The computer side's screen | Samples |
|---|---|---|
| W, a hero's choice | the quest screen as for a human: the hero's panel and picture, the menu on row 18 with the first item highlighted (never moved: the computer's choice is not shown), then the result on row 20 and W's pause (Part 5, a hero's result; Part 7) | menu 3, result 121 |
| W, the champions | the champion status display with no PRESS <SPACE> TO CONTINUE, held for W's pause (line 9500: 6000 + 1000 × UN+30 passes) | 213 |
| A, the replacements | the map, SIDE REPLACEMENT PHASE (inverse, row 21) and rows 22–24 blank: no running total, no PRESS <SPACE> TO EXIT | 54 |
| A, an arrival or an item | as for a human but with no PRESS <SPACE> TO EXIT (L5B1D's computer branch), held for delay(1500) at L5D21 | 43 (the Highlord's) |
| K | the screen framed, SIDE SUBVERSION PHASE in a box (L4D96), no patrol list (L587A prints nothing for a computer) | 47, then cleared 101 |
| E | PLEASE WAIT A MOMENT in a box (L505A, L6EEB), then a cleared frame while the computer's alliance and missions run (no menus) | 89, then cleared 140 (the next module's loading included) |
| F, a battle the computer Whitestone is asked about | nothing: F's start clears the screen and its prompts are skipped; DISPLAY BATTLE? (WHITESTONE ORDERS: on row 19, the menu on row 21) is the only text | |

In this run Whitestone had no arrival; its arrival screen is the engine's computer branch of module
A (the code the comparisons with the original check for the computer Highlord), which is what the
Highlord's arrival in the same run shows too (A 46: no PRESS line).

### The lines that change with the dice

Comparing the presenter's screens (the engine playing the same turn with its own dice, the AI
answering Whitestone's waits) with these frames:

- **W's champions:** each hero's state, rows 4–18 from column 18 (wounded, captured, healed this
  turn), and how the quest is proceeding, row 20 from column 23. Everything else matches (the
  names, the ratings, the frame, no PRESS line).
- **A's arrival:** where a unit arrives and which unit (the map centred on it, row 22), and whether
  it is an item (row 23, HAS RECEIVED): compared with the engine's computer branch on the same dice
  instead.
- **E, K, a hero's choice, A's replacements:** nothing; the screens match exactly. (The hero's
  choice depends on which heroes are wounded or captured: the same here.)

## What the tests check

`src/rules/computer/presenter.test.ts` and `src/test-support/computer-whitestone.test.ts` check the
presenter.

- `src/rules/computer/presenter.test.ts`, on the `whitestoneMovingStart` save state: B's text on
  row 10 from
  column 5; WHITESTONE MOVING on row 22 from column 11, Part 3's pauses [530,000, 330,000], the
  origin (0, 0), (0, 0) inverted and three other squares normal; a step's pauses [530,000, 330,000,
  380,000], the old square normal and the new one inverted after it, each different from what it
  was at the 330,000 pause; the tables asked at the step, not kept; a second step of the same unit
  only [380,000]; a unit going aboard: no pause, the origin unchanged, its square redrawn, and the
  marker's square left as it was; D's menus and cursor never change the presenter's frame.
  On the `defending` save state (turn 8, Whitestone's W, A, K and E with the AI): the arrival's
  frame equals the engine's computer branch of A at L5D21 and its pause is 1,015,500; E, K, the
  replacements and a hero's choice return 0; the champions' pause is a multiple of 1818 and at least
  6000 × 1818; and (the slow test) E's, K's, a hero's choice's, the champions' and the replacements'
  frames equal the original's above (less the dice's lines). On F from a constructed battle: the
  AI's orders hold the frame and return 0; `repaint` changes only the hi-res page and leaves DISPLAY
  BATTLE? on rows 19 and 21 over the frame shown before; a human defender's battle screen is left as
  drawn.
- `src/ui/controller.test.ts` and `src/studies/computer-whitestone-game.test.ts` call the presenter
  through the UI (a fake one in the first; the real one in a whole game, whose record must replay).

By reading the AI's movement driver (`src/ai/movement-driver.ts`: one direction key a step, EXIT
after each move, never ABORT or AUTO MOVE) and W's menus, no game reaches a change of more than one
square or a hero menu with another first item; those, and a unit put ashore into a slot another
unit freed, are for constructed tests.
