# The PC (DOS) version, compared with the Apple II

The GOG release of War of the Lance (`War of the Lance - GOG PC`, outside the repo) is the
1990 DOS port: "Version 1.0", credited to David Landrey & Chuck Kroegel. This note says what
its code and data show about the Apple II rules, especially combat.

## What the PC program is

- `GAME/WL/START.EXE` is one **Microsoft QuickBASIC** program (its run-time error table and
  8087 emulator are inside), compressed with **EXEPACK**. The data files (`WL.DAT`,
  `WL.UNT`, `MAP0–17.BIN`, `MENU.DAT` with Apple-style high-bit text, …) sit beside it.
- The code is five segments named in their headers: `MOD21` (shared SUBs: title, map, unit
  lookups), `MODB7`, `MODC4`, `MODD2` and `MODE2`. Each Apple module became one big SUB, with
  the Apple's GOSUBs as near calls and its variables as the SUB's locals:

  | PC SUB | Apple module |
  |---|---|
  | MODD2 +0047 | B (HIGHLORD SETTING OBJECTIVES) |
  | MODD2 +49C9 | C (HIGHLORD MOVING) |
  | MODD2 +86E7 | **F** (combat setup and orders) |
  | MODE2 +005D | **H** (land battle) |
  | MODE2 +4C1B | I (battle display) |
  | MODE2 +8087 | **J** (naval combat) |
  | MODB7 +0043 | Q (start of turn: the news odds and the turn's event) |
  | MODB7 +3C55 | P (the messages: news, events, "HAS FALLEN") |
  | MODB7 +4C70 | D (movement) |
  | MODC4 +4E0F | E (diplomacy, deploy) |
  | MODC4 (others) | K (reinforcements), subversion, victory and score (S-like) |

- **The game state is the Apple's 12 KB block, byte for byte**, kept in a far segment
  (`es = [D927]`) with the same base pointers: `MG` (word 8F06), `UN = MG + 2890` (8F42),
  `TU = UN + 33` (8F46), `DT = TU + 672` (8F4A), `U1`…`U9` (8F0A…8F2A, `MG + 255 × k`),
  `SL` (8F32), `UD` (8F3E). Units decode the same way (U1 = quality × 15 + item, U6 =
  type × 3 + side, …).
- So the port is a **close transcription of the Apple BASIC**, statement by statement:
  same formulas, same constants, same GOSUB structure, the Apple's bugs included.

## The game data: the Apple's own files

The PC's data files are QuickBASIC `BSAVE` files: a 7-byte header (`FD`, segment, offset,
length), then the bytes. Without the header they are the Apple's disk 1 files:

| File | Contents | Compared with the Apple's |
|---|---|---|
| `WL.MAP` | the strategic map, 70 × 48 | identical |
| `WL.DAT` | the state block up to `UD`: every unit's troops, quality, item, nation, race and type, the settings, the nations | identical |
| `WL.UNT` | every unit's starting position (`UD`) | identical |
| `NAT.DAT` | the nation names | identical |
| `WL2.DAT` | the word list | identical; the Apple file's last 0x180 bytes are disk slack (old sector bytes, some 6502 source), zeros on the PC |
| `SCEN.DAT` + `SCEN.UNT` + `SCEN.MAP` | the scenario | identical to the Apple's single 12 KB `SCEN.DAT` (its 0–$17B7, $17B8–$1DF7 and $1DF8–) |
| `Q1.DAT`, `Q2.DAT` | the news and quest texts | the same texts; one punctuation fix ("…POWERFUL DRAGONARMIES?" for "…."), and the split between the two files moved by one 36-character line |

So the map, each nation's starting units and positions, and the scenario are the Apple's.

## How it was read

Scripts kept outside the repository (Python with capstone):

- `unpack.py START.EXE start.img`: undoes EXEPACK (load image 0x665C0 bytes, entry
  38BA:149C).
- `fpu.py start.img fpu.img`: turns the emulator interrupts (INT 34h–3Dh) back into 8087
  opcodes.
- `lift.py SEG START END [names.txt]`: a small symbolic lifter that prints pseudo-BASIC
  (registers, the FPU stack and QuickBASIC's idioms folded into expressions; float
  constants and string literals read from DGROUP at 58C40). `names.txt` names the state
  pointers and H's unit fields. Lifted output: `H.pc.bas`, `F.pc.bas`, `J.pc.bas`, `MOD*.bas`.

Runtime routines identified: 38BA:1928/1929 int/long → float, 19AF INT, 193C/194D float →
int/long (rounding), **1983 is FCOMPP: the flags compare the second operand (ST0) with the
first**, 3AD1:91EE RND, 8DED long compare, 833F SUB entry (zero-fills the locals).

## Combat: what matches

F and H match `docs/rules/combat.md` formula by formula. Checked:

- **Side bonus** (F L5B25): items, +30 per wizard, leaders' rating × (100 − 2 × fatigue),
  dragons attacking +30, capped at 200.
- **Unit strength** (H L839F): every step, in the same order: orb, citadels/leaders/wizards
  = 1, base (pegasi and griffons halved, dragons 100 or 200 by enemy lances), fatigue,
  0 OP × 0.8, events 9–12, terrain bonus halved for retreat or counterattack, open terrain
  × 1.1, lance × 2, **fort level added** (+ (10 + 3 × level) ÷ 10), gnome technology
  (× 2 with 60%), surround factor, race bonuses, level of play, the attacker's river,
  stream and tile 19–22 penalties, dragons into fortifications × 0.7.
- **Odds** (500, else at least 50), the **posture table** (5/20/30, 10/40/100, 30/100/150),
  the zero-loss rules, winter, the event scale, destroyed outright at `defTroops − 10`, the
  ±10% spread.
- **Spreading losses** (L782F): fleets, the quality factor, armour, leaders' and wizards'
  survival roll, wipe-outs, the dragon duel and death roll (including the skip rule below),
  retreat losses, +4 fatigue, experience, elimination below 20, destruction with nowhere to
  retreat.
- **After the battle**: the defender's and attacker's retreat tests, retreat scoring and
  entry rules, advance limits, **attack again**.
- **Module F**: the surround factor, the fuzzed troop counts (±30%), kender taunt, the
  computer's orders, and which battles are displayed.

## Our rules fixes: what the PC does

| Fix | PC | Where |
|---|---|---|
| `retreat` (defender retreat chance reversed) | **Same bug**: retreats when `100 × RND > 160 × loss ÷ troops` | H 28CE–28F9 |
| `sea-odds` (odds rounded to whole ratios) | **Fixed in the PC**: `INT(moving ÷ other × 100)`, so all seven classes happen | J AB04 |
| `orb` (displayed battles ignore the orb) | **Same bug**: with the battle display the dragon's figures are marked and its strength kept | H 4830–4977 |
| `dragon-losses` (+2 × dragons always counts) | **Same bug**: the defender's losses are read before they are set (the SUB's locals start at 0) | H 24F0 |
| `computer-retreat` (only the south square) | **Same bug**: the loop of eight never sets the direction (`L60` stays 0) | F BABD–BBB0, L89FC |
| `dragon-fear` (RND compared with 50/75) | **Same bug**: raw `RND > 75 − 25 × (troops > 100)` | F BD2A–BD77 |
| `attacker-losses` (sized from the defender's infantry) | **Same bug** | H 2000 |
| `dig-in` (fort level added) | **Same bug** | H 44AB |
| `sea-hits` (both bases from the moving fleet) | **Same bug**: one base `INT(moving ships ÷ 10 + 1)` for both | J ABAB–AD4A |
| `stack-limits` (over both limits passes) | **Same bug** in H's retreat check (`IF over <> 1` refuses only exactly one); movement not checked | H 1318, 152D |
| `patrol-hemmed` (one square eight times) | **Same bug**: J's count of fleets around a patrol never sets the direction (the loop beside it does) | J 8E13–8EE5 |
| `fortune` (both sides bounded by TU+332) | **Same bug** | MODC4 A2C6, A45F |
| `maelstrom-cargo` (core: damage to the stale cargo list) | **Same bug**, except that a fleet with no cargo damages nothing (`IF count = 0 RETURN`); otherwise `FOR i = 0 TO count` over TU+252, one past the end | J A0D6–A15F |
| `news-west` (core: a stray read of zero page as the country map) | **Not in the PC**: its country lookup uses the map pointers set at start-up (`G8F36`, `G8F3A`), so it reads the real country map, as our fix does | MODB7 1120, 1A1A–1AAC |
| `initiative`, `neraka`, `no-attack-square` | Not checked | |

So of the twelve rules fixes checked, the PC fixes one (`sea-odds`, supporting our reading)
and keeps eleven. Of the two core bugs checked, it keeps `maelstrom-cargo`, and doesn't have
`news-west`: a stray read is a slip in the Apple's compiled module, not in the rules, so a
rewrite like the PC's needn't repeat it. The PC's authors ported the bugs with the code: this is not independent
evidence that those rules were intended, but where they did change something they changed
it the way our fix does.

## Combat: what differs

1. **Defending dragons survive wipe-outs more often (PC only).** When a side is wiped out,
   each **defending** dragon is given a 70% chance not to count as wiped out
   (`IF 100 × RND > 30 THEN wiped = 0`, H 3089–30BA, just after `wiped` is set, before the
   citadel test). Such a dragon then escapes the "wiped out" reason for the death roll
   (it can still die to lances, an Attack order or a duel), and doesn't trigger the
   "every unit that took a loss is destroyed" rule. Not in the Apple (L788A sets V8FE0 and
   goes on). It looks like a deliberate balance change by the porters.
2. **Sea battle odds** use the exact ratio (above).
3. **Rounding.** The PC keeps many intermediate values in integer variables, where
   Applesoft keeps floats. For example, the attacker's loss after the posture factor is
   rounded (`CLNG`) before the event scale; strengths are rounded after each factor; the
   fleet hit count `enemy fliers ÷ 175 + dragons ÷ 3` is rounded to nearest; the fatigue
   event's factor `3 + 4 × RND` is rounded to a whole 3–7 (Apple: any value from 3 to 7).
   These move results by a point here and there, and slightly change the odds of a few rolls.

## Naval combat (module J)

Checked against `docs/rules/naval.md`. **The same:**

- Interception: the unit search reaches 7 squares; adjacent fleets join, patrols 2–4
  squares away sail in (with the `patrol-hemmed` bug); at most 20 battle squares
  (J A30C–A49B).
- Fleet strength `ships × (55 + 15 × quality − fatigue ÷ 2) ÷ 100`, doubled on terrain 14,
  + 50 a wizard and + 10 × quality a leader aboard; fatigue + 4 / + 2 and the OP costs a
  round (J 96FE–994E).
- Hits (with the `sea-hits` bug), cargo losses `INT(troops ÷ 300 × percent)` and the
  leaders' and wizards' `94 + quality ÷ 2` roll (J AC7A–AD4A, B085, B0DC).
- Rounds (the second always, the third with 50%), fog with 10%, the computer withdrawing
  by `INT(7 + 6 × RND) ÷ 10`, pursuit catching with 60%, the OP and patrol losses after a
  battle (J B6A4–BC5C, BD7D, BE76).
- The computer never sails into the Maelstrom (`UN + 20 + side = 1` skips the question).

**Different:**

1. **Sea odds** use the exact ratio (`sea-odds`, above).
2. **The Maelstrom (J 9DF3–A15F)** has three new outcomes, and a fleet that chose to sail in
   (ENTER MAELSTROM? YES, `L116 = 1`) rolls differently from one already in it
   (`L116 = 0`). With `r = CINT(100 × RND)` (0–100):

   | Roll | PC outcome | Already in (≈) | Sailing in (≈) |
   |---|---|---|---|
   | `r ≤ 29 + 20 × L116` | **IS CAUGHT IN THE MAELSTROM!**: moves to a random neighbouring Maelstrom square (up to 30 tries; if none, it takes the losses below instead), no loss | 29.5% | 49.5% |
   | `r < 65 + 20 × L116` | **Thrown out and loses ships**: placed as below, then keeps `INT(5 + 4 × RND)` tenths, its cargo too (with the bug above) | 35% | 35% |
   | otherwise | **FLEET MOVES THROUGH MAELSTROM**: thrown out, no loss | 35.5% | 15.5% |

   Apple (L6717), for both: 40% nothing (the fleet stays put), 20% loses ships and stays,
   40% thrown out with no loss. Being thrown out is the same random walk in both: from
   (59, 17), a random direction ± 1 each step, until off Maelstrom terrain.
   So on the PC a fleet can't be thrown clear of a loss, sailing in is safer than sitting
   there (half the time it is only caught), and a fleet stuck inside drifts round it.
   The manual's "thrown out at a random place, possibly losing ships" fits the PC better.
3. **Rounding:** the percentage rolls are rounded to whole numbers (`CINT(100 × RND)`), so
   fog comes 9.5% of the time, not 10%, and the Maelstrom's bands shift by half a point.

## News and the turn's events (modules Q and P)

**The news events** (Q, PC MODB7 +0043; `docs/rules/turn.md` 7, `turn-start.ts`): every
one of Q's 71 random rolls has its PC counterpart, with the same thresholds and the same
adjustments (`w` and `d` are Q's own terms, as in `turn-start.ts`; for example
`87 − 10 × w + …`, `90 − 20 × w + …`, `133 − 3 × d − 20 × w + …`,
`144 − 4 × d − 30 × w + …`, and the event picks `33 + (r > 50)`, `19 + 30 × (r > 33) +
(r > 66)`, `42 + 10 × (r > 33) + 2 × (r > 66)`). The "Highlord armies in the west" test
looks at the same units (x ≤ 30) in the same countries, but reads the real country map
(the `news-west` row above).

**The messages and the turn's modifier** (P, PC MODB7 +3C55): the same rolls for the
conquest messages ("ADVANCED INTO" with 25%, the country chosen by `100 × RND − 3 × count
< 50` among counts over 4, and `60 − 3 × n`), and for the modifier event in UN+28: no event
when `100 × RND > 80`, the kind from bands at 15, 25, 45, 65 and 85, the side from a 50%
roll, and the same tests that skip it.

The PC rounds its percentage rolls to whole numbers (`CINT(100 × RND)`), moving each
threshold by half a point.

## Diplomacy (module E)

The same (PC MODC4 +4E0F; `docs/rules/diplomacy.md`):

- **Diplomats:** `shift = INT((100 × side + effect × (bonus + rating) × RND + 250 × RND)
  ÷ 250)`, and the drift towards Whitestone (Highlord human, from turn 10, neutrals below
  110 lose 1) (PC 7623–773F; Apple L7106–71CA).
- **The alliance chance** (L7261): `statusLow + 15 (Whitestone after turn 15) + k × (5 ×
  side × v + 3) + 10 × alliance level − 30`, the nearby-units term `(… + 40 − 5 × INT((n +
  1) ÷ 2)) ÷ (2 − side)`, less `INT(allegiance ÷ 5)` (or `(200 − allegiance) ÷ 5`), clamped
  to 5–100 (PC 77E6–79FD).
- **The alliance roll:** `chance + 30 (favourable event) > 100 × RND` (PC 8167–81D5; Apple
  L78C4).
- **Declarations of war:** `200 − allegiance − 30 (event) > 100 × RND` joins Whitestone.
- **The computer's choices:** `99 × RND > 25`, `9 + 6 × RND + chance ÷ 20 + …` capped at
  23, and the 90%, 70% + 40, 50% and 75% rolls.

The PC rounds the diplomat's sum to a whole number before dividing by 250 (`CINT`), which
can move a shift at the boundary by one.

## Corrections to our own docs (found while comparing, now in `combat.md`)

- **Dragon duel:** a dragon dies if `200 × RND > 200 × ownDragons ÷ allDragons`, so the
  chance is the **enemy's** share of the dragons. `combat.md` had `enemyDragons`; the
  engine and the site's model were already right.
- **Attacking dragons are safe** (Apple L7C17, PC 357A) when the defender has no dragons and
  no lances and either the defender has fewer than 50 troops, a dragon has already been lost
  in this battle, or the attacker has more than 400 infantry, cavalry and Draconians.
- **A computer defender of almost only fleets retreats** (Apple L6CC9, PC 1FC0).

Both rules were already in the engine and the model; only the docs lacked them.

## Not covered yet

Movement, quests, reinforcements, recovery and initiative (S), the computer Highlord (B/C)
and the battle display (I) are ported too and could be compared the same way. The PC manual
(`Documentation/War_of_the_Lance_Manual_EN.pdf`, `warlance.txt`) has not been compared
with the Apple manual.
