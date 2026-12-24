# Reading the rules docs: how the original's code evaluates, and how the docs say it

This doc is shared by every rules doc. It says once what holds for every module: how the
compiled BASIC evaluates (which decides rounding and the order of the random numbers), how the
three Applesoft modules differ, which waits draw RND, the keyed dice of comparison mode, how a
module reaches the foundations, starts and ends, the shared test context, and the conventions
each doc follows for its waits, screens, pauses, draws and calls. A phase doc relies on it and
does not repeat it.

**What the docs describe** is the remake's behaviour, bit for bit, which follows the original's
code. Each doc that has differences lists them, near its end, under "Where the remake differs from
the original". Rules fixes are options (`src/engine/fixes.ts`), and the docs name them. Citations
are the original's addresses (`L` and the address, in the module named) or other docs.

## Terms

- **The state block**: the original's 12 KB of game state, $D000–$FFFF (in the original, the
  language card's RAM), `ctx.state`. Its named areas (`src/engine/state/block.ts`,
  `docs/state-layout.md`): **UN** = $DB4A (the settings and the combat block; UN+20 and UN+21
  the computer flags of the Highlord and Whitestone, UN+30 the message-delay setting 1–9),
  **TU** = $DB6B (the turn data; the byte TU is the turn, the byte TU+1 the side whose turn it
  is), **NA** = $E485 (NAT.DAT, also scratch). "TU+1" and the like always mean the byte at that
  address, never arithmetic on the turn.
- **Main memory**: $0000–$BFFF, the screen's `ram` (zero page, page 3, the text page, the hi-res
  page, DRAW.F, the modules' code).
- **DRAW.F**: the game's machine-code library at $0D80–$1FFF (text on the hi-res screen,
  boxes, the map display, the map routines), reached by CALL n (`docs/disk-analysis.md`).
- **AP**: the news pictures' animation code (file AP, loaded at 17000 by P and W).
- **RNDSEED**: Applesoft's RND state, zero page $C9–$CD, five bytes.
- **$FCA7**: a byte of the state block that the box routine overwrites with the box's right
  column (`drawBox` in `src/engine/rules/context.ts`; `docs/rules/title.md`, "A box").
- **A poll**: a draw of RND made only while a key loop waits (below, "RND while waiting").
- **The driver**: the game's code that runs the modules in turn, builds each module's context,
  and does the loaders' work and the think time between them (`Game.play` in
  `src/engine/game.ts`). A module's code needs nothing from that file: what it does for a
  module is in this doc.
- **Headless**: without a screen (`ctx.screen` absent), as the AI study's games and many tests
  run. Every screen action is then skipped (below, "Screens").

## What the docs pin down

A module is specified to the level at which a run of it can be compared with the original, before
every key and at the game's end:

- the modules started since the last key, and their order;
- the wait, as JSON (so its fields, their values and **their order**; a function field such
  as `animate` is left out of the JSON);
- the whole state block;
- the screen (hi-res page 1, the text page, zero page $20–$32, $F3, $0370 and the text mode);
- all of main memory;
- RNDSEED, and the number of RND draws so far (think time included);
- every pause since the last key: its cycles, its label, and the screen and main memory as
  they were at that moment;
- every text passed to `say`.

Headless runs (no screen) are specified the same, less the screen, the memory and the pauses.
Anything a module writes, draws, pauses or says therefore counts, including bytes nothing
reads later (the cursor in zero page, for one).

## What a module may use

A module (in `src/rules/`) is written from these docs alone. It may import `src/engine/api.ts`,
the state block, the Applesoft arithmetic and the other foundations below, and never the driver
or the module table. The files these docs use are:

- `src/engine/api.ts` (the interfaces) and `src/engine/rules/context.ts` (`ModuleContext`,
  `KeyWait`, `Keys`, `Module`, `pollRnd`, `basicFor`, `drawBox`, `tileCode`);
- `src/engine/state/` (the state block, `TU`, `UN`, `NA` and the other names);
- `src/engine/applesoft/` (`fac.ts`, the FAC arithmetic; `float.ts`; `rnd.ts`);
- `src/engine/fixes.ts` (the fix ids and `fixed`);
- `src/original/compiled.ts` (`compiledData`, a compiled module's DATA items as texts);
- `src/model/types.ts` (the combat model's types: `CombatUnit`, `Battle`, `BattleResult` and the
  others, and `CombatModel`, the model's functions as an interface);
- the foundations under `src/rules/`, as the next section says.

## A module: the foundations, its entry and its end

### How a module reaches the foundations

The foundations are the code under the modules, all in `src/rules/`. A module imports each
from its own file there:

| Foundation | Where a module gets it | Its doc |
|---|---|---|
| DRAW.F's map routines (units in a square, placing, removing and moving a unit, the zone of control, the search, the tile code, the result pages) | `mapRoutines` from `src/rules/map/routines.ts`, a `DrawFApi` (`src/engine/api.ts`) | `docs/rules/map-routines.md` |
| The screen, and the map display on it | `ctx.screen` (a `ScreenApi`), and its `map` (a `MapDisplayApi`) | `docs/rules/screen.md`, `docs/rules/map-display.md` |
| The news pictures (AP) | `createPictures` from `src/rules/screen/pictures.ts`, called with `ctx.screen` | `docs/rules/pictures.md` |
| The start's parts that module U uses (the game data, the strategy, the options) | `loadGameData`, `chooseStrategy` and `applyOptions` from `src/rules/start/new-game.ts` | `docs/rules/start.md` |
| The loaders' `recall` (a saved game's files, in U and G) | `loader` from `src/rules/frame/loader.ts`, a `LoaderApi` | `docs/rules/loader.md` |

A module never imports `src/engine/foundations.ts` (the switch the driver uses),
`src/rules/index.ts` (the registry of modules and foundations, which imports the modules: an
import of it from a module is a cycle), or `src/engine/modules.ts`. The header of
`src/engine/api.ts` describes how the switch offers the foundations; for a module, this table
is the path.

So:

- **The map routines** take the state block and the tables first: a module always passes
  `ctx.state` and `ctx.tables` (the tables the loaders left for this module start, below). They
  touch no context, no screen and no RND, and they never write main memory. Their parameters
  are passed as arguments, never read from main memory: the search's eleven `SearchParams`
  fields are values the phase doc gives (literals, or the doc's names for the module's values),
  even those the original leaves in page 3 from HELLO (`defaultHeight` 5, `stopAtFirst` 0, as
  `docs/rules/map-routines.md`, "What the callers pass", lists). The remake writes none of
  them into page 3; a module POKEs a page-3 byte only where its doc lists that POKE as a screen
  action.
- **The tile code.** There are two functions, and they differ: `mapRoutines.tile` (CALL 3483)
  reads the map at the tables' `mapBase` (the battle map's during I), and `tileCode`
  (`context.ts`) always at $EDF8, the main map. Both read a map byte below $D000 through the
  state block's own `stray` hook (0 without one), never through `ctx.strayRead`
  (`docs/rules/map-routines.md`, "What the stray reads see"). Each phase doc names which of the
  two its module uses at each site; with the doc silent, `tileCode`.
- **One CALL of the original that moves a unit is two calls here.** CALL 3471 (place), 3474
  (remove) and 3498 (move one square) change the state block and the screen. The state's part is
  the map routine (`placeUnit`, `removeUnit`, `moveOneSquare`), made with or without a screen,
  and always **first**. With a screen, the module's pokes of the display's parameters ($08, $09,
  799, 800, 804, 251, 235, as the phase doc gives them) and then the display's part
  (`changedSquare`, `movedUnit`) follow, as screen actions. `docs/rules/map-display.md` gives the
  display part's arguments ("`movedUnit(x, y)`", "`changedSquare(x, y)`": the unit's square
  before the change, which the module reads before calling the routine). The phase doc lists both
  halves, and any condition on the display half (D draws a placed unit's square only when the
  slot was off the map and the square is on it). CALL 3498 without a unit (the cursor's step) is
  only the display's `moveCursor`.
- **The map display's other entries** (CALL 3456 the redraw, 3459–3468 the scrolls, 3492 the
  cursor, 3531 the square, 3534 the centring) can be made as `ctx.screen.call(n)` or as the
  named `ctx.screen.map` member: `call` forwards each of these numbers to that member, so the two
  are the same call (`docs/rules/screen.md`, "CALL n (`call`)", lists the fourteen numbers `call` takes).
  The display reads its square from $08 and $09 and the side from 800, so the doc lists the
  module's pokes of those bytes as screen actions before the display call; `side` is only read
  back, and is set by the module's POKE 800.
- **The result pages** ($0800–$09FF) are the module's own pages object. A module that reads them
  makes one object when it starts, with `mapRoutines.pages`, giving it `ctx.strayRead` as the
  reader of bytes read before they are written (none when the context has none), and fills it
  after each routine call as `docs/rules/map-routines.md` ("The result pages") says. A module
  that never reads them may make none (nothing can tell). A PEEK of $0800–$09FF is the pages
  object's `read`, and a POKE there its `poke`, with or without a screen: never the screen's
  `peek` or `poke`, and nothing is written into main memory there.
- **The screen** is only ever `ctx.screen`. A module never makes a screen or a map display
  (`createScreen` in `src/rules/screen/screen.ts` and `createMapDisplay` in
  `src/rules/screen/map-display.ts` are the driver's and the test context's), and without
  `ctx.screen` it has neither.
- **The pictures** exist only with a screen: a module that animates them (P, W) makes one
  pictures object from `ctx.screen` when it starts, if there is a screen, and none headless.
  Making it draws and writes nothing; its `init` and `step` are screen actions. Headless, a
  `'space'` wait that has `animate` with a screen has **no `animate` field** (absent, not a
  function that does nothing).
- **The start's parts** are called with `ctx.state`, `ctx.files` and, for `chooseStrategy`, the
  context's RND, `ctx.rnd`, as its source of random numbers (its one draw is then one of the
  module's draws, counted and keyed like any other). The boot (`src/rules/start/boot.ts`) and
  `newGame` are the driver's and the test context's, never a module's.
- **The loaders** are the driver's, between modules (below). A module calls only `recall`, and
  only where its doc says (the data files U and G load: WL.SHP and WL.INIT in U; N, SSI.INIT and
  WL.INIT in G; U copies a saved game's NAME.D1–D3 into the state block itself, not by `recall`), with `ctx.state`, the file's bytes,
  the address and `ctx.screen` (absent headless). With a screen given, the bytes that fall below
  $C000 go into its main memory too; without one, only the state block's part is written
  (`docs/rules/loader.md`, `recall`).

### How a doc lists a module's calls to the foundations

As each doc lists its draws: **every call in order**, in its place among the module's other
steps (its screen actions, pauses, draws, waits and writes to the state block), with:

- the routine, by its name in the interface (`unitsInSquare`, `searchUnits`, `placeUnit`,
  `ScreenApi.map`'s `cursor`, the pictures' `init`, `loadGameData`, `recall`, …);
- **every argument as the value passed**: a literal, or the doc's name for a module's value with
  where it was last set; `ctx.state` and `ctx.tables` for the map routines, and `ctx.state` and
  `ctx.screen` for `recall`, are left unsaid; for `searchUnits`, all eleven `SearchParams`
  fields;
- what the module does with the result: which pages fill follows it (`square`, `search`,
  `zoc`), and which values the module goes on to read, from the result or from the pages;
- for each call that writes the state block (`placeUnit`, `removeUnit`, `moveOneSquare`,
  `loadGameData`, `chooseStrategy`, `applyOptions`, `recall`), that it does, so the order
  against the module's own reads and writes is clear;
- the pokes into main memory the module makes for the display (its square, side, direction and
  the like), as screen actions in their place.

**Which POKEs go into main memory is each module's business**, and its doc states every one. A
module follows this rule where a doc is silent: a POKE below $C000 the doc does not list is
not made; a value a foundation needs is passed as its argument.

The map routines' calls are made with or without a screen (they are not screen actions); the
map display's and the pictures' calls are screen actions, skipped headless, and the doc lists
them in drawing order like the rest of the screen.

### The module's entry

A module is a `ModuleStart` (`src/engine/api.ts`): a **generator function** of the context and
`entry`. It yields a `KeyWait` at each wait, is resumed with the key's code, and returns the next
module's number. Being a generator function, it does nothing when called: all of its work
(draws, writes, screen actions) is done from the first resumption on. The driver has made the
module's stream current (comparison mode) and done the loaders' work before that, so every draw
comes after them.

It is registered by its number in `NEW_MODULES` (`src/rules/index.ts`). Registering it does not
make it run: the module table (`src/engine/modules.ts`) and the game's options decide which code
a game runs for a module.

- **A fresh start each time.** The driver calls the function anew at every start of the module,
  with a context built for that start: its `tables` are the ones the loaders left, and every
  other field is the game's. A module keeps nothing from one start to the next (no values
  outside the generator that it changes): what carries over is in the state block and main
  memory, as in the original. The value given at the first resumption is not a key, and the
  module never reads it.
- **Each wait is a new object.** A module yields a fresh `KeyWait` each time, and never changes
  one after yielding it (the UI, the tests and the test context keep the object).
- **`entry.fromMap`** is true only for D started again after its full-map view (D returned 0,
  below), and false at every other start of every module. In the original, D tells the two
  apart by $09 (what its loader left there); in the remake nothing reads $09, and `entry`
  is how D knows (`docs/rules/movement.md`, MAP).
- **`entry.afterNews`**: a module may call `ctx.playOn` during its run (only S does, at the GAME
  OVER when C is pressed, and it then always returns P: `docs/rules/turn.md`). The driver keeps
  that as a flag; at the very next module start, whatever the module, `afterNews` is true if that
  module is P and the flag is set, and the flag is then cleared. So it is true only for P,
  started straight after S called `playOn`, and false at every other start.
- Every module but D and P ignores `entry`; each phase doc says what its module does with it.

### What the module returns, and what the driver does then

- **The return value is the next module's number**, a `Module` value (`context.ts`): the number
  the original POKEs into $09 for its loader. Each phase doc lists every number its module can
  return and the condition for each; a module returns no other.
- **0 is the full-map view** (D's MAP option), not a module. The driver flips its own record of
  the map mode (its bookkeeping for saved positions; no module sees it), with a screen recalls
  the map view's tiles (the loaders' `enterMapView`, which reads main memory 880), and starts D
  again with `entry.fromMap` true. Nothing else happens between (no HOME, no CALL 3528). D itself,
  with a screen, flips main memory 880 before returning 0 (`docs/rules/movement.md`, MAP);
  headless, there is no 880, and nothing is flipped but the driver's record. The two are
  separate, so neither undoes the other.
- **Any other number**: the driver runs the loaders' work for it (with a screen HOME and CALL
  3528 first, then the files; after I, the battle display's files are put back; for I, and after
  I, U and G, the table file at $0B00 may change: `docs/rules/loader.md`), then starts that
  module. A
  number no module has ends the game's run, so a module must never return one by mistake.
- **A module that never returns** is allowed: S's last GAME OVER yields the same wait for ever.
- After the return the module does nothing more: every write, draw and screen action is made
  before it.

### What it leaves for the loaders: $09, the state block and main memory

- **$09.** The driver never reads zero page $09: the return value alone says where the game goes.
  Whether a module also writes its next module's number there (the original's POKE 9, n) is
  the remake's choice, module by module: A, B, C, D, G, I, J, K, Q, U and W do, at some or
  all of their returns, with a screen, as a `poke` on the screen, in its place among the screen
  actions (not always the last); E, F, H, P, S, Y and Z never do. Each phase doc says at which
  returns, with what value and where, since main memory is compared; with the doc silent, the
  module writes nothing there. Headless, nothing is written there. ($08 and $09 are also the map
  display's square, so a module with a map writes $09 for that too; those writes are screen
  actions like any other.)
- **What the loaders read.** Two bytes of the state block, and one of main memory:
  - before P, with a screen, the state block's byte UN: P's picture file is P followed by its
    value;
  - before I, the state block's byte UN+1: the battle map's file is MAP followed by its value;
  - before the full-map view, with a screen, main memory 880 ($0370, the map display's mode,
    which D flips): the tiles recalled are O when it is non-zero, else N. Headless there is no
    such byte, and nothing reads it.

  Each phase doc whose module writes one of these says so, where it is written.
- **What the loaders overwrite.** Between modules the loaders recall files into the state block
  (NAT.DAT, MENU.DAT, the terrain tables, the battle map: `docs/rules/loader.md`), over whatever
  the module left there. A module still writes those areas exactly as its doc says, since the
  tests compare the state block at every key of the module's own run.

## The shared test context

A module's tests run it without the driver, through `src/rules/testing/context.ts`. It has two
functions.

### `testContext(opts)`

It gives `{ ctx, draws }`: a `ModuleContext` for one module start, and a count of its draws.
Every option may be left out.

- **The boot.** When `files` is given, the context runs the start's boot (`boot` from
  `src/rules/start/boot.ts`) with those files, giving it a screen maker that makes a new screen
  with `createScreen` and `createMapDisplay`. It runs whether or not `screen` is asked for.
- **`state`**: the state block. Without it: with `files`, the boot's state block (as HELLO
  leaves it); without `files`, a new state block, all 0. With both `state` and `files`, the
  boot's state block is not used (only its main memory, below).
- **`files`**: the original disks' files (`FileSource`), also given to the context as
  `ctx.files`.
- **`screen`**: true for a screen, `ctx.screen`:
  - with `files` and no `state`, the boot's own screen;
  - with `files` and `state`, a new screen on the given state block (`createScreen` with
    `createMapDisplay`), its main memory a copy of the boot's screen's; everything else about it
    is as a new screen starts;
  - without `files`, a new screen on the state block, its main memory all 0.

  Without `screen` (or with false), `ctx.screen` is absent (headless), and any boot's screen is
  thrown away.
- **`tables`** (not an option): with `files`, DRAW.F's tables a game starts with, from the
  scenario disk's WL.INIT and DRAW.F (`mapRoutines.loadMapTables` with the files
  `scenario/WL.INIT` and `DRAW.F`). Without `files`, tables of zeros: `tileHeight`,
  `tileElevation` and `tileCost` 128 bytes each, `stepMajor` and `stepMinor` 129 each, `arcMasks`
  8, all 0; every number 0; `twoWay` false. A test that needs other tables sets `ctx.tables`
  itself with `mapRoutines.loadMapTables`: for I (the battle display) from `TAC.INIT` and
  `DRAW.F`, for a module after a battle display from the game disk's `WL.INIT` and `DRAW.F` (a
  file name without the `scenario/` prefix is the game disk's).
- **`seed`**: `ctx.rnd` is Applesoft's RND (`ApplesoftRnd`, `src/engine/applesoft/rnd.ts`). Its
  RNDSEED to begin with is the one `seedOnOriginalCycle` gives for the number `seed`: the seed
  that many draws along the 37,758-number cycle the original always plays on. When `seed` is not
  given, it is 1. Two contexts with the same seed draw the same numbers. RNDSEED lives only in
  that RND object: nothing writes it into zero page $C9–$CD of the screen's main memory.
- **`draws()`** is the number of times the context's own RND function has been called so far,
  by anything (the module, `pollRnd`, the test). A test that replaces `ctx.rnd` and still wants
  the count calls the original function from its replacement. A poll goes to `ctx.rndPoll` when
  a test has set one, and is then not a draw.
- **`fixes`, `originalBugs`, `strayRead`, `usrRead`, `saveDisk`, `whitestoneOffered`,
  `playOnOffered`**: given to the context as the fields of the same names; each absent when not
  given.
- **Everything else is absent**: no `rndKey` and no `rndPoll` (the classic game: one stream,
  and every poll draws), no `say`, no `strayImpact`, no `setWhitestoneComputer`, no `playOn`, and
  no `onDelay` or `onMark` on the screen. `ctx` is a plain object, and a test may set or replace
  any field (and the screen's hooks) before running the module, to record what it says, see its
  pauses, or check comparison mode.
- **Comparison mode in a test.** A test sets `ctx.rndKey` to a function that records its parts,
  sets `ctx.rndPoll` to a function that does nothing, and wraps `ctx.rnd` so that each draw is
  recorded in the same list (calling the original, so `draws()` still counts); the list then
  shows each `rndKey` call and the draws after it, in order. A test that wants the keyed
  streams' own numbers may use `KeyedRnd` from `src/engine/keyed-rnd.ts` (allowed: it is not
  game code) for `rnd` and `rndKey`, its key and its next draw.
- No think time: the context draws only when something calls `ctx.rnd`.

### `runModule(start, ctx, keys, entry)`

It runs a module start with the keys given, and gives `{ waits, next, keysLeft }`.

- It calls `start` with `ctx` and the entry: `entry`'s `fromMap` and `afterNews`, each false when
  not given.
- It resumes the module for the first time with 0 (a value the module never reads), which runs
  it to its first wait or to its return. Then, at each wait, while a key is left, it resumes the
  module with the next key, in order.
- **`waits`** is every wait the module yielded, in order, as the objects themselves (no copies),
  **including the one the module is left at when the keys run out**. So a module that yields two
  waits and then returns gives, with two keys, both waits and its return value; with one key, it
  gives **two waits** (the one answered, then the one still pending), `next` undefined and
  `keysLeft` 0; with no keys, one wait.
- **`next`** is the module's return value, or undefined if the keys ran out first (the module
  still waiting).
- **`keysLeft`** is the number of keys not given to the module: those left when it returned, or 0
  when the keys ran out.
- An error the module throws is not caught: it goes to the test.

So a test checks a module's waits from `waits`, its next module from `next`, its draws from
`draws()`, and the state block, main memory and the screen from `ctx.state` and `ctx.screen`
afterwards.

## The compiled modules: how their code evaluates

Every module but U, W and G is Applesoft BASIC compiled to 6502 code (`docs/disk-analysis.md`,
"The modules are compiled Applesoft BASIC"; `docs/decompiler.md`, "How statements compile").
These rules hold for all of them, and the arithmetic rules hold for the interpreted modules
U, W and G as well (checked in the interpreter: "The Applesoft modules" below).

### Numbers, the FAC and stores

- Every number is an Applesoft 5-byte float. Arithmetic is done by the ROM's routines in the
  floating-point accumulator (the FAC), which carries one byte of precision beyond the stored
  format (its rounding byte) from one operation to the next.
- **Only a store rounds.** An assignment to a variable, or the compiler's own temporary (below),
  rounds the FAC to the 5-byte format. Nothing else does: a chain of operations in the FAC keeps
  its extra precision until it is stored.
- Each operation takes its left operand from memory (a stored, rounded number) and its right
  operand from the FAC: the result is "left plus FAC", "left minus FAC", "left times FAC",
  "left divided by FAC", left into the FAC each time (`docs/decompiler.md`'s table, $E7BE,
  $E7A7, $E97F, $EA66).
- `src/engine/applesoft/fac.ts` is this arithmetic. A chain is started with the right operand
  (`fac`, which puts a number into the FAC); each step names the left operand and its
  operation (`add` for left plus FAC, `subFrom` for left minus FAC, `mul` for left times FAC,
  `divInto` for left divided by FAC; `int` and `abs` act on the FAC); `st` stores it, rounding,
  and gives the stored number. Use it for every formula with a division, a fraction or an RND in
  it.
- Sums and products of small whole numbers, and INT of a quotient of small whole numbers, come
  out exactly either way, and need no FAC.
- No module uses integer variables (none of the decompiles or Applesoft listings has a `%`
  variable). Strings are the texts the module builds; a phase doc gives them exactly.

### The order of evaluation

For an operation "left op right" (`docs/decompiler.md`, "Evaluation order"):

1. If the left operand is not a plain variable or a constant (it is an expression, or a
   function such as RND, INT, ABS, PEEK or USR), it is evaluated first, all of it, and
   **stored into a temporary**, which rounds it. Each such operand has its own temporary
   (the decompiles show several in one statement, F L648C–L64A8), so one never overwrites
   another that is still needed.
2. Then the right operand is evaluated into the FAC, and stays there unrounded, however long
   its own chain.
3. Then the operation: the left operand (a variable, a constant or the temporary) with the FAC.

So:

- **Expressions evaluate left to right**, and the random numbers in a statement are drawn in
  that order. The precedence is Applesoft's, highest first: exponentiation; unary minus;
  multiplication and division; addition and subtraction; the comparisons; NOT; AND; OR. NOT
  comes below the comparisons, so "NOT a = b" is the negation of "a = b".
- **Parentheses and operand order decide the rounding.** "a times b, plus c" stores the product
  before the addition; "c plus a times b" does not store it. A phase doc therefore writes each
  formula as the original's statement: its operands in the original's order, every parenthesis
  kept, and what it is assigned to. With the rules here that fixes every rounding. Where the
  remake rounds differently from these rules, the phase doc says what the remake does.
- **Assignments.** In a POKE, the address is evaluated before the value (`docs/decompiler.md`).
  In an assignment to an array element, the element's address (its subscripts, left to right)
  is worked out before the value on the right (the table's "array element address, pointer
  variable, store through the pointer").
- INT (the largest whole number not above its argument) and ABS act on the FAC, as do the
  comparisons, NOT, AND and OR.

### Conditions and comparisons

- A comparison gives 1 when it holds and 0 when not. NOT gives 1 for 0 and 0 otherwise. AND
  gives 1 when both sides are non-zero; OR gives 1 when either is. IF goes on when its
  condition is non-zero.
- **Both sides of AND and OR are always evaluated**: there is no short cut. Every RND in a
  condition is drawn, left to right, even where an earlier part has already decided the
  answer (F L7674 draws its RND whatever the five tests before it give; C L5B23 and E L8410
  likewise).
- A condition can also be stored and used later (F L5747–L5761 builds one in a variable over
  three statements); a phase doc says so where it happens.
- **What a comparison compares** in the original: by the rules above a complex left side is
  stored (rounded) and the right side is the FAC's chain. The compare is the ROM's FCOMP
  ($EBB2): it compares the exponent and the first three mantissa bytes as they are, and the last
  byte less one when the FAC's rounding byte is $80 or more (the stored value's last byte less
  one, that is, the FAC's plus one). That comes to comparing with the FAC
  rounded, as a store rounds it, **except where the rounding would carry into the byte before**
  (the FAC's last mantissa byte $FF, its rounding byte $80 or more): there the bytes before are
  compared unrounded, so a FAC just below a whole number counts as below it (J's 5 × (6 ÷ 5),
  which a store would round to 6: `docs/rules/naval.md`, "FAC cases"), and a left side equal to
  the FAC's first three bytes with a last byte of 0 counts as equal. (Checked against the ROM in
  `tools/cpu6502.mjs`.)
- **What a comparison compares** in the remake: the two values as the phase doc states them,
  stored or exact. J's hits and B's invasion cap compare the FAC as the original does. Each
  phase doc states, for every comparison where a side is not a whole number, which value is
  compared: stored, or exact.
- **A printed number** (`num`) is the value the phase doc gives; where it is the result of a
  chain, the doc says whether the remake stores it first.

### RND

- Every module calls RND with a variable it sets to 1 at its start (H L5088, F L4D3F, D L4EDD,
  and so on), so every RND is a fresh draw from the one stream: `ctx.rnd`.
- RND's value is a stored number (it is RNDSEED itself), so in a chain it is an exact
  operand. In "100 times RND", RND is the right operand: it is drawn, then multiplied in the FAC.
  In "RND greater than x", RND is a complex left operand: drawn and stored, then x is
  evaluated.

### Whole numbers into bytes

- **In the compiled modules** a POKE does not check its value: the runtime (L $A81A) converts it
  to a 16-bit whole number ($ACDC, with no range check) and stores the low byte, so 256 is stored
  as 0 (I's flash, `docs/rules/battle-display.md`). **In the Applesoft modules** (U, W, G) a POKE
  takes a whole number 0–255, and anything else stops the original with ?ILLEGAL QUANTITY ERROR.
  The remake's state block refuses anything but a byte (`StateBlock.poke` throws), so every
  POKE a phase doc gives is of a whole number 0–255 (where the original's value can be 256 or
  more, the doc gives the byte stored), and the doc says how it is made whole where the formula
  can give a fraction (INT, as a rule).
- Where a non-whole value is used as an array subscript, a HTAB or VTAB argument, or an index
  into a table, the phase doc states the whole number used.

### FOR loops

- The start, the limit and the step are evaluated once, at the FOR, and stored (rounded) beside
  the variable (`docs/decompiler.md`: the variable, +5, +10); changing a variable used in the
  limit inside the loop changes nothing, and NEXT compares with the stored limit.
- **The body always runs at least once**, even when the start is past the limit.
- NEXT adds the step (1 unless given), stores the variable, and ends the loop when the variable
  is past the limit (above it for a positive step, below it for a negative one). After a loop
  that ran to its end, the variable holds the first value past the limit (the last value plus
  the step); a loop left by a jump keeps the value it had; a body that assigns the loop
  variable changes where the loop goes on from.
- `basicFor` in `src/engine/rules/context.ts` is this loop with a step of 1, for a body that
  needs only the loop value. A phase doc states, for any loop with another step, whose variable
  a later step reads, or whose body assigns its variable, the passes it makes and the value the
  variable is left with, and the module writes that loop directly.

### Variables

- A module's variables are **all 0** (strings empty) each time the module starts: the module's
  code clears them (the CLEAR range in its header, `docs/decompiler.md`, "Header"). That
  includes D started again after the map view (`entry.fromMap`): the original runs D from its
  start again, and its variables are 0 again; what carries over is in the state block (the
  cursor's square, TU+6 and TU+7, `docs/rules/movement.md`, MAP).
- They are global to the module: **a value carries from one subroutine to the next**, and from
  one pass of a menu loop to the next. Many of the original's results depend on a variable that
  some earlier step left behind. A phase doc names each such carried value and says where it
  was last set; a value read before anything in that run sets it is 0.
- **Variables and main memory.** In the original the variables live in main memory at their
  addresses (D's around $9100–$946F, so "V9447" is at $9447). The remake keeps them as the
  module's own values only: it writes none of them into main memory, and does not zero the
  CLEAR range there (with the core fixes off, main memory holds the module's code as the
  loaders load it, `Game.play` in `src/engine/game.ts`, and whatever was there before). Its
  variables are the module's own, and main memory is written only by the
  screen calls and the pokes a phase doc gives (`docs/rules/title.md`: "nothing for Z's
  variables").
- **DATA.** READ starts at the module's first DATA item and goes on in order, unless RESTOREd.
  Where the remake reads DATA from the module's image on the disks (most compiled modules:
  `compiledData` on the file from `ctx.files`, a list of texts, numbers as written), each phase
  doc gives the items as a table (index, meaning, value), so that the reader knows what they
  are, and says where the remake has the values written into its code instead (W's texts, U's
  strategy lists), in which case the table's values are used. A module that reads DATA needs
  `ctx.files`; the remake assumes it is given.

## The Applesoft modules (U, W, G)

U (the opening menu), W (the quests) and G (saving) are Applesoft programs, run by the ROM's
interpreter: U and G at 16384, W at 19100 (`docs/disk-analysis.md`, the module map). Where they
differ from the compiled modules:

- **Arithmetic: the same rule as the compiled code's.** The interpreter evaluates "left op
  right" in four steps:
  1. It evaluates the left operand.
  2. It pushes the left operand onto the stack, rounded as a store rounds it.
  3. It evaluates the right operand into the FAC.
  4. It applies the ROM routine to the pushed left operand and the FAC.

  The left operand is therefore always a rounded number (a plain variable or a constant is one
  already), the right operand is the FAC's unrounded value, and an assignment rounds. So "Numbers,
  the FAC and stores" and "The order of evaluation" above hold for U, W and G as written:
  - an expression on the left is rounded (by the push, where the compiled code uses a temporary);
  - a chain on the right is not;
  - a phase doc writes each formula as the statement, operands in order and parentheses kept;
  - `fac.ts` evaluates it, as for a compiled module.

  The same holds for the rest:
  - Expressions are evaluated left to right, with the same precedence, and both sides of AND
    and OR are evaluated.
  - A comparison is FCOMP on the pushed left side and the FAC, so "What a comparison compares"
    above holds too, including the case where rounding would carry.
  - The constants in W's formulas are all whole numbers, which the interpreter reads from the
    program's text exactly.

  **Division rounds its divisor first,** in both kinds of module: the ROM's division rounds the
  FAC before it divides. So "left ÷ (a chain)" divides by the chain rounded, and the rounding of
  the right operand matters only for addition, subtraction and multiplication. `fac.ts`'s
  `divInto` already does this.

  **Checked** in the original's own interpreter ("W's arithmetic"):
  - The run used the `whitestoneQuest` save, paused in W, and fed assignments to the ROM's LET
    with random variables, 400 for each of ten forms ("P + Q × R", "P − Q ÷ R", "P × (Q ÷ R)",
    "P − ABS(Q ÷ R)", "(P + Q) ÷ R", "P − INT(Q ÷ R)" and others). Every stored result was the
    one this rule gives through `fac.ts`.
  - Rounding after every operation instead would have given a different value in 41 to 125 of
    the 400 cases for the forms where the two rules differ.
  - A comparison at a tie (R = P ÷ Q stored, 2,000 cases, six of them the carry case) came out
    as the FCOMP rule says, with the quotient on either side.
- **RND** is the same routine and the same stream; W's argument is a variable set to 1.
- **Variables** start at 0 when the module starts and carry
  between subroutines, as in the compiled modules.
- **Waits and polls.** U's and W's key loops draw RND on every pass (U line 50, W line 51:
  RND, then the keyboard, again until a key is down), about 45 times a second, and store the
  value in the variable A, which the programs use for other things too. In the remake no
  poll's value is kept anywhere (U draws none, W's draw is not used), so nothing a later step
  reads comes from a poll; where U or W reads A, its doc gives where A was last set by
  something else. G's waits do not poll, nor does INPUT.
- **Typed lines** (INPUT, in G and U) are `'text'` waits, one key at a time (`KeyWait` in
  `src/engine/rules/context.ts`); their rules are in `docs/rules/input.md`.
- **Pauses** are Applesoft FOR loops, slower than the compiled ones: `delay` with kind
  `'applesoft'` (below), with the per-pass figure the module's doc gives where it is not the
  kind's own.

## RND while waiting for a key

### What the original does

Every key loop in the compiled modules draws RND before it reads the keyboard, and goes round
again until a key is down (`docs/rnd.md`): one draw a pass, so at least one draw for every key,
and more the longer the player takes. The loops: A L4F02, D L518E, E L53C5, F L50CD, H L54D9,
I L5617, J L52AA, K L4E34, S L512E, Y L44BF, and Z L4624 (six draws a pass). U and W (above)
do the same. P draws nothing while it animates its pictures, G and INPUT draw nothing, and B, C
and Q never wait for a key (Q's key loop, L4FAD, is never reached).

### What each module does

A module stands for its key loop's draws in one of three ways; each phase doc says which, for
each wait. The polls use `pollRnd` (`src/engine/rules/context.ts`): in the classic game it
draws once with `ctx.rnd`; in comparison mode the driver gives the context an `rndPoll` that
does nothing, and `pollRnd` then calls that instead, so it draws nothing.

| Module | At each wait (each time the wait is yielded, again after an ignored key too) |
|---|---|
| A, E, F, H, K | **One poll** just before the wait is yielded, with `pollRnd`: one draw in the classic game, none in comparison mode. Every wait of these five modules has it. |
| W | **One ordinary draw** with `ctx.rnd`, its value unused, just before the wait is yielded, in comparison mode too (from whatever stream is current: W names none of its own). |
| D, I, J, S, U, Y, Z | **Nothing.** The module draws nothing for its key loops and writes nothing for them (Z's six values a pass, stored by the original into main memory 861–866, are not written). |
| P, G, INPUT, and the catalog's pause in G and U (RDOS's file list, a `'key'` wait with `screen` `'catalog'`) | Nothing. (The original draws nothing in P's, G's and INPUT's waits, nor in the catalog's pause, whose RDKEY is machine code with no RND: `docs/rules/input.md`.) |

So a key that is ignored and the same wait yielded again costs one draw in A, E, F, H, K (in
the classic game) and W, and none elsewhere. That D, I, J, S, U, Y and Z draw nothing where the
original draws at least once is one of the remake's differences from the original.

The module's other draws (Y's one draw after space, for one) are ordinary draws, made in
comparison mode too.

### Think time: the driver's, not the module's

In a classic game with `GameOptions.humanTiming` on (the browser), the game driver draws RND
for the player's think time **after each key, before the module resumes** (`withThinkTime` in
`src/engine/game.ts`; `docs/rnd.md`): a number of passes worked out from a think time of 0.25
to 3 seconds (from its own generator, seeded from the game's seed) and a rate per wait
(`rndPassesPerSecond`): none for a `'text'` wait, for P and for G; 45 a second for U and W; 139
for Z; 220 for every other module. Those draws are made on the game's RND directly, not through
the module's context. There are none in comparison mode, and none when `humanTiming` is off;
either one is enough. A module does nothing for think time.

So around one key, in a classic game with think time: the module's draws up to the wait (the
poll last, where there is one); the wait; the key; the think-time draws; the module's draws
after the key.

## Comparison mode: the keyed dice

Comparison mode (`GameOptions.comparison`, for the AI study; never the classic game) draws each
kind of event from its own stream (`src/engine/keyed-rnd.ts`), so a change to one strategy
leaves the other events' dice alone. Then:

- `ctx.rnd` draws from the **current stream**. `ctx.rndKey`, called with a stream's parts as its
  arguments, makes that stream current; a stream that comes back carries on where it left off.
  The parts are joined into one name (with "|" between them), so the number 3 and the text "3"
  name the same stream; give the parts exactly as the phase doc lists them, in that order.
- In the classic game `ctx.rndKey` is absent and the call is skipped: a module calls it only
  when it is there.
- `ctx.rndPoll` does nothing, so `pollRnd` draws nothing (above).
- At every module's start the driver makes current the stream whose parts are the text
  `'module'`, the module's number (its `Module` value: 25 for Y), the byte TU (the turn) and the
  byte TU+1 (the side), as the state block has them then; except for H and I, which carry on with
  the stream F made current for the battle (`Game.play` in `src/engine/game.ts`). So a module's
  draws before its first `rndKey`, and all the draws of a module that calls none, come from
  that stream. The driver does this; a module does nothing for it.
- There is no think time.

The streams the remake names, which the phase docs give exactly (when each is made current
and with what values):

| Module | Stream's first part | The other parts |
|---|---|---|
| F | `'battle'` | the turn (TU), the attacking side, the target square's x and y |
| F | `'combat end'` | the turn, the attacking side (when no battle is left) |
| C | `'highlord'` | the turn, the unit worked on (before every draw of C) |
| D | `'move'` | the turn, the side, the unit |
| D | `'recon'` | the turn, the side, the square's x and y |
| J | `'naval'` | the turn, the side, the battle's two square variables (before every draw out of the Maelstrom) |
| J | `'maelstrom'` | the turn, the side, the fleet (before every draw in the Maelstrom) |
| E | `'diplomacy'` | the turn, the side, then one of: `'alliance'`, nation; `'mission'`, diplomat, mission; `'choose'`, nation; `'war'`, nation; `'declare'`, target; `'reassign'`, nation; `'maelstrom'` |
| A | `'replacements'` | the turn, the side, the unit |
| S | `'event quality'`, `'event fatigue'`, `'dig in'` | the turn, the unit |
| S | `'initiative'` | the turn |

B, G, H, I, K, P, Q, U, W, Y and Z name none (B and G draw nothing; H and I draw from F's
stream, the others from their module's).

## Conventions every rules doc follows

### Module start and end

Each doc gives the module's number (`Module` in `context.ts`), what it does with its `entry`
argument (`fromMap`, D started again after the full-map view; `afterNews`, P started after its
news), every module it can return, with the condition for each, whether it writes $09 at each
return (and with what), and which of the bytes the loaders read (UN and UN+1 of the state
block, main memory 880) it writes; all
as "A module: the foundations, its entry and its end" above says.

### Calls to the foundations

Each doc lists every call to the foundations in order, with its arguments and what is done with
its result, as "How a doc lists a module's calls to the foundations" above says.

### The context

Each doc says which `ModuleContext` fields the module uses beyond `state`, `tables`, `rnd` and
`screen` (`files`, `say`, `saveDisk`, `whitestoneOffered`, `setWhitestoneComputer`,
`playOnOffered`, `playOn`, the stray readers, `fixes`, `originalBugs`), and what it does when an
optional one is absent.

### Waits

A module yields a `KeyWait` where the original waits for a key, and is resumed with the key's
code: ASCII without bit 7 (space 32, RETURN 13, the arrows ← 8, → 21, ↑ 11, ↓ 10). A letter
comes as typed: a capital as its capital's code (65–90), a small letter as its own (97–122),
with no conversion by the module. A module that tests for capitals therefore ignores small
letters, as the original does (Z's note asks for caps lock); each doc says where the remake
accepts a small letter too (S's GAME OVER takes C or c). For every wait the doc gives:

- **every field as a literal, in the order the remake writes them** (the tests compare the
  wait as JSON, so the order counts): `kind`, then the rest, for example `kind` `'menu'`,
  `title` `'HERO'`, `options` the list (an empty list where the remake gives one),
  `selected` the starting item; or `kind` `'space'`, `screen` `'losses'`;
- each optional field (`side`, `unit`, `at`, `animate`, `playOn`, `prompt`) where the remake
  gives it, and that it is absent elsewhere (absent and undefined are the same in the JSON);
  `animate`, a function, is not compared, but must be given where the remake gives it;
- for `'cursor'` and `'direction'` waits, where `x` and `y` come from, and whether they follow
  the cursor at each yield;
- which keys do something, what each does, and what happens on any other key: the same wait
  yielded again (with nothing drawn, unless the doc says what is), or something else;
- the waits in the order they come, with the poll (above) where there is one.

The values are the project's labels, not the original's text (a menu's options are the item
texts; a space wait's `screen` names the screen); the doc gives them exactly.

### Screens

As `docs/rules/title.md`, "Common to both". Each screen action in a doc is **one `ScreenApi`
call, and only that call**, listed **in drawing order**, so that the screen, the text page and
zero page (the cursor, the window, the inverse flag) end as the original's at every wait and
every pause:

| Action in a doc | Call |
|---|---|
| column n, row n (counting from 1: HTAB, VTAB) | `htab`, `vtab` with n, in the order the original gives them |
| print a text, the line not ended | `print` with the text |
| print a text and end the line | `print` with the text, then `cr` |
| a carriage return alone | `cr` |
| print a number | `num` with the number |
| PRINT's comma, SPC(n), TAB(n) | `comma`; `spc`, `tab` with n |
| inverse video, normal video | `inverse`, `normal` |
| home (the text window cleared on the text page) | `home` |
| CALL n of DRAW.F (the window cleared 3528, the bottom lines cleared 3549, a map redraw 3456, …) | `call` with n |
| a box from (left, top) to (right, bottom), counting from 0 | `boxAt` with left, top, right, bottom |
| the text page shown (TEXT), the hi-res screen back (CALL 3519) | `text`; `call` with 3519 |
| a map display routine | the `ScreenApi.map` call the doc names |
| main memory byte a set to v (a POKE below $C000) | `poke` on the screen with a and v |
| a byte of the state block set (a POKE at $D000 or above) | `poke` on `ctx.state`, with or without a screen |
| a point where the original's screen can be compared | `mark` with the address the doc gives |

- Every inverse and normal is stated, even where the video is already so; so is the order of a
  line's position calls against its inverse or normal.
- Each doc gives each line's text exactly (spaces included), and says whether its line is
  ended.
- A box is always `boxAt`. With a screen it leaves the state block's $FCA7 at the box's right
  column and main memory 901–905 as `title.md` says; a module never writes those itself.
- **PEEK.** A read of the state block (PEEK or USR at $D000 and above) is `ctx.state`'s, with or
  without a screen. A read of main memory with a screen is the screen's `peek` (which gives
  main memory below $C000, the state block from $D000, and 0 between); without a screen, and for
  DRAW.F's result pages and the stray reads (below), the phase doc says what the remake
  reads there.
- **Without a screen** (`ctx.screen` absent, the headless games), every screen action is
  skipped, and so are the pauses (they are the screen's) and the writes into main memory; the
  state block's changes are made all the same. Each doc says what still happens without one:
  the waits (always the same, in the same order), the draws (always the same), the state
  block's changes, and anything the remake does in place of a screen action (some modules
  write $FCA7 into the state block for each box they would have drawn, with `drawBox`; others
  leave it). That last point differs from module to module and must be stated.

### Pauses

Each pause is given with its call and in its place among the screen actions:

- a counting loop, `delay` with the pass count, the kind and, where the remake gives one,
  its own cycles a pass instead of the kind's: the count is the number the remake passes,
  which the phase doc gives as an expression (for example 2000 times UN+30). For a loop FOR 1
  TO n it is n, the limit, **not corrected for the at-least-once rule**: a count of 0 is still a
  call, recorded as a pause of 0 cycles (where the original runs one pass: a difference from
  the original that the docs list). Where a loop starts elsewhere than 1, the doc gives the
  count the remake passes. The
  kinds: `'compiled'` (the default) for a compiled FOR loop, `'applesoft'` for U, W and G,
  `'machine'` for AP's wait;
- time the original takes without a counting loop, `work` with the cycles and, where there is
  one, the label (`'highlordObjectives'`, `'alliance'`);
- how many there are, where one repeats (once a unit, once a frame).

The cycles a pass of each kind are the screen's business, not the module's.

### Draws

Each doc lists every RND draw **in order**: the polls with their waits, each ordinary draw with
the formula it feeds (written as above), the draws in conditions (all of them), and each
`rndKey` call with its parts, before the draws it governs. Where a draw's value is not used
(Y's), it is still listed.

### Fixes and stray reads

- **Fixes**: each fix by its id in `src/engine/fixes.ts`, what the original does and what the fix
  does instead. The site asks `fixed` with the context and the id. `fixed` already answers no
  when `ctx.originalBugs` is set (the tests that follow the original), and otherwise follows the
  fix's own setting, then its group's, on when neither is set; the site tests nothing else.
- **Stray reads** (`docs/stray-reads.md`): they have ids in `fixes.ts` (marked stray) but are not
  asked through `fixed`: they follow the readers in the context. At each site the doc gives the
  original's read and the intended value. The remake reads with `ctx.usrRead` where the
  original's read is a USR (a byte read through the language-card routine) and it is given, else
  with `ctx.strayRead` where that is given; with neither, it uses the intended value. (Two
  exceptions: J's interception and K's stacking count use the intended value unless `strayRead`
  is given, even when `usrRead` is; `docs/rules/naval.md`, step 3.2, and
  `docs/rules/subversion.md`, Part 12.) Where the
  remake reports the site to `ctx.strayImpact` (a test hook: whether the original's result
  differs from the intended one; D's NO ATTACK, J's interception, K's stacking), the doc gives
  when it calls it and with what text, and a module does the same when the hook is given.
- **DRAW.F's result pages** ($0800–$09FF): in the remake each module keeps them as its own
  (`DrawFApi.pages`, made with `ctx.strayRead` as the reader of a byte read before the module
  wrote it, which reads 0 without one); nothing is written into main memory there. A phase doc
  says which bytes its module reads before writing them.

### What the module leaves, and what it says

- Every byte of the state block it writes (scratch included), and every byte of main memory it
  writes through the screen, since the tests compare both after every key.
- Every `ctx.say` text, exactly, and when.
