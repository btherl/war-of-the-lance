# Stray reads: what the original reads by mistake, and what the remake does

A stray read is a place where the original code reads memory it did not mean to:
zero page, leftover RAM, or program memory past the end of a table. What it finds there
depends on whatever ran before, so it is in effect arbitrary. The remake cannot
reproduce those bytes, since it does not run the original's code.

**Decision:** the remake does what the code intended at every stray read. That is the core
bug fixes option (`src/engine/fixes.ts`), on by default; off, the engine reads its own model
of main memory (`ScreenApi.ram`: DRAW.F, the runtime, the modules' code as the loaders leave
it, the screens) as a stand-in for the original's, which is not the same: zero page and
leftover variables differ. This page lists each one, what changes because of the fix, and
what might change that we have not seen.

**How the tests still check everything else:** given the original running alongside,
the engine follows it at these sites:
- `ModuleContext.usrRead` supplies the byte the original read, at the moment it read it;
- `strayRead` supplies main memory;
- `DrawFPages`'s `stale` supplies leftover page bytes.

Every other line of the engine is checked against the original as before. Without these
hooks, as in the browser, the engine takes the intended path. `engine-alone.test.ts`
plays eight whole games that way.

`strayImpact` (tests only) reports, at Q, J, K and D, whether the original's result
differed from the intended one.

## The numbers

Eight random play-throughs (`playthrough.test.ts`, seeds 1–6, 11, 23) went from the
opening menu to GAME OVER on turn 31:
- computer Highlord, scenario: seeds 1, 5, 6;
- human Highlord, scenario: seed 4;
- human Highlord, campaign: seeds 2, 3;
- computer Highlord, campaign: seeds 11, 23.

Each matched the original on every screen and every save disk. Counts are over all
eight games.

| Site | Module | Times it happened | Original ≠ intended |
|---|---|---|---|
| News odds: Highlord units in the west | Q (L5D5A) | 89 turns checked | 3 turns (seeds 1, 6) |
| Interception, after a patrol has sailed in | J (L68FB) | 127 (seeds 5, 11 only) | 127 units; 13 fleets whose interception check the original skipped |
| NO ATTACK on an empty square | D (L6C6E) | 5 | 4 |
| Recall stacking on an empty square | K (L5D1D) | 3 | 0 |
| The map window's corner | C (L5824) | 48–60 per computer-Highlord game | no effect (overwritten) |
| Squares off the map, units carried as cargo | DRAW.F's map (A, I, …) | 6–46 per game | none seen (0 matched) |
| DRAW.F's result pages before they are written | B, C, I, J | 0 | — |

## Each site

### Q: news odds, "Highlord units in the west" (turns 2–15)

- **Original:** L6526 looks for Highlord units at x ≤ 30 in certain countries. Its
  country lookup (L5D5A) never sets the map's table addresses, so it reads zero page as
  the country map, and gets an arbitrary "country".
- **Intended (now):** the country map ($E23B / $E42F). The 1990 PC version reads the
  real map here: its lookup uses pointers set at start-up (`docs/pc-version.md`).
- **Known impact:** the flag `west` matters in year 3 (turns 11–15) only: with west 0 the
  24–29 chain is skipped there, and with west 1 it lowers the thresholds of the chain's steps,
  of Whitestone's event 35, and of the test before pick 33 (events 33 and 34). In years 4–6
  west is 0, so its terms there change nothing (`docs/rules/turn-start.md`, the year trees).
  - On 3 of 89 turns the original's answer was wrong.
  - In seed 6 that changed the news chosen that turn: the original had Highlord event 23
    and Whitestone event 34, where intended gives none and 33.
  - So in the remake those news events follow the rule as written: likelier when
    Highlord armies really are in the west.
- **Possible unknown impact:** the original's answer depends on zero page, so its news
  odds may differ in situations the play-throughs did not reach. Usually it agreed with
  the map.

### J: interception, once a patrol has sailed in (L68FB)

- **Original:** after each movement phase, J goes through the moving side's slots (L68BC,
  `FOR V9267`). For each fleet it looks for enemy fleets around it: adjacent ones join a
  battle where they are, and patrolling ones 2–4 squares away sail up to it. The pointer
  to the side's slot list (V9291) is set before the loop, so this works. But finding a
  square for a patrol to sail to calls the country lookup (L5E95 → L5D45), which uses
  V9291 and V9267 as its own temporaries. So once a patrol has sailed in:
  - each later "unit" in that pass is read from zero page (`$00xx + slot`) instead of
    the slot list;
  - the loop goes on from wherever the lookup left V9267 (a plain bug, not a stray read:
    kept, as the engine keeps the original's loop variable).
- **Intended (now):** the unit in the side's slot.
- **Known impact:** interception works in the original, up to the first patrol that
  sails in during a movement phase (patrols have been seen sailing up to a player's
  fleets). After
  that the moving side's remaining fleets are looked up wrongly:
  - In the two games where it happened, all 127 such reads gave the wrong unit, and the
    junk unit was never a fleet.
  - In 114 of them the slot held no fleet either, so the outcome was the same.
  - In 13 the slot held a fleet of the moving side, whose interception check the
    original skipped.
  - Fixed, those later fleets are checked too: 13 more interception checks in these two
    games.
- **Possible unknown impact:** more naval battles in phases where several of the moving
  side's fleets meet enemy fleets after a first patrol has engaged. More battles at sea
  affect transports, which in turn affect the land war.

### D: NO ATTACK, when the last square listed was empty (L6C6E)

- **Original:** NO ATTACK clears the orders of the units in the last square listed. When
  that square was empty, the BASIC FOR loop still runs once with side 255. The unit
  number then comes from leftover RAM at $8D42 + slot, and that unit's U8/U9 are set to
  "no target" (0, 63).
- **Intended (now):** an empty square has no units, so nothing changes.
- **Known impact:** in 4 of 5 cases the original changed some unit's U8/U9.
  - That cancels an attack order of a unit that was not involved.
  - U8/U9 also hold a loaded unit's transport index and saved map icon. A junk unit
    that is cargo gets those overwritten.
  - The remake does neither.
- **Possible unknown impact:** in the original, the corrupted cargo unit could unload
  wrongly or vanish; not seen in the play-throughs. (The other quirk here, NO ATTACK
  using the last square listed rather than the attacker's, is not a stray read and is
  kept.)

### K: recalling a unit onto an empty square (L5D1D)

- **Original:** the stacking check runs its loop once for an empty square, with a unit
  number from leftover RAM at $8D42 + slot. That phantom counts towards the stacking
  limit.
- **Intended (now):** no phantom.
- **Known impact:** none seen (3 of 3 gave the same result).
- **Possible unknown impact:** none. With the square empty, the unit and the phantom make
  at most 2 big units and 2 fliers, and a limit is broken only above 2, so the phantom can
  never refuse a placement. (`docs/rules/subversion.md`, Part 12, gives the site exactly, with
  `strayRead`, `usrRead`, both and neither.)

### E: a new ally's unit tried on an empty square (L618E)

- **Original:** when a nation joins a side, each of its units is tried on squares near its
  capital, and the stacking check (L618E) runs its loop once for an empty square, as K's recall
  does: the slot comes from UN + 0 as an earlier listing left it, and the unit number from
  leftover RAM at $8D42 + slot. That phantom counts towards the stacking limit. It happens at
  almost every unit placed, since most squares tried are empty.
- **Intended (now):** no phantom. Unlike K's, the remake makes no pass here at all, with or
  without `strayRead` and `usrRead`, and the site has no fix id and no `strayImpact` report, so
  the core fixes option does not change it.
- **Known impact:** none, for the reason below. Not counted in the play-throughs.
- **Possible unknown impact:** none. As in K's, the square is empty, so the unit and the phantom
  make at most 2 big units and 2 fliers, and a limit is broken only above 2; the original also
  restores its unit variable after the loop. (`docs/rules/diplomacy.md`, Part 17, gives the
  stacking count.)

### C: the map window's corner (L5824)

- **Original:** C reads $0318/$0319, the map window's top-left square, plus 10 and 5:
  the window's centre.
- **Intended (now):** irrelevant. Before each unit moves, L53EE → L5596 sets the same
  variables from the unit's own position, so the value is never used. Without the
  original's memory the engine reads 0.
- **Known impact:** none. **Possible unknown impact:** none.
- **Exact rules:** `docs/rules/computer-moves.md`, Part 7 (step 2) and "The fix and the stray
  reads".

### Squares off the map, and units carried as cargo (DRAW.F's map address)

- **Original:** DRAW.F computes a square's address as $EDF8 + y × 70 + x in 16 bits.
  Squares off the map, and the junk positions of units carried as cargo, give addresses
  outside the map. Those can wrap below $D000 into program memory, so tile, occupied
  flag and height come from whatever is there. This happens in:
  - zone of control (e.g. A placing reinforcements near the edge);
  - DRAW.F's unit search, which reads the squares' heights (they never matter: see
    combat.md, "Between modules");
  - `tileCode` (A's terrain under a reinforcement, I's rough-terrain bonus for an
    attacker that is carried as cargo).
- **Intended (now):** such squares read 0: unoccupied, tile 0. Tile 0's terrain is 11,
  Sea, which is right for a unit on a ship and gives no rough-terrain bonus.
- **Known impact:** none seen. 0 gave the original's result in every case (6–46 per
  game in A, 2 in I).
- **Possible unknown impact:** the original could, in rare cases, see an off-map square
  as occupied or rough. That would give a unit a zone-of-control effect, a different
  placement, or a terrain bonus in battle.

### DRAW.F's result pages before anything writes them ($0800–$09FF)

- **Original:** the modules read DRAW.F's results from $0800–$09FF. A byte read before
  DRAW.F (or a POKE) writes it in that module holds an earlier module's leftovers.
- **Intended (now):** 0.
- **Known impact:** none. It never happened in the eight games.
- **Possible unknown impact:** none expected. Every read seen comes after DRAW.F fills
  the page.

## J, by fleet

From reruns of seeds 5 and 11 with the probe split by unit type:

| Seed | Neither a fleet | Intended a fleet, original not | Original a fleet |
|---|---|---|---|
| 5 | 84 | 9 | 0 |
| 11 | 30 | 4 | 0 |
