# Land and air combat: the rules, and the land battle (module H)

This doc has three parts.

- **The rules in player terms** (the first part): how a land battle is decided, as the original
  code implements it, with the studies of fleets and lone leaders. **(manual)** marks what the
  manual says; **(not in manual)** and **(differs)** mark what only the code shows. Citations are
  module H's addresses (`L` and the address) unless another module is named.
- **Module H exactly** (the second part, from "Module H: the land battle" on): what the remake
  does (`src/rules/combat/battle.ts`), which follows the original's code: the state block, the
  screen and main memory, the pauses, the RND draws (and their count), the calls to the map
  routines and the waits, with and without a screen. It follows `docs/rules/reading.md` and does
  not repeat it. Where the two parts differ in wording, the second is exact.
- **The model** (the third part): the combat model, H's battle with F's side bonuses as a
  self-contained calculation (`CombatModel` in `src/model/types.ts`), with where it is not H.

Module F, which sets each battle up and hands it to H, is `docs/rules/combat-setup.md`; the
screen is `docs/rules/screen.md`, the map display `docs/rules/map-display.md`, the map routines
`docs/rules/map-routines.md`.

# Part 1: the rules in player terms

## The combat parameter block (UN+0 … UN+29)

| Address | Contents |
|---|---|
| UN+0 … | scratch: the slots of the last square listed; with the battle display, H leaves the battle terrain in UN and the battle map's number in UN+1 for the loader |
| UN+2 | gnome technology for the battle display: 0 none, 2 failed, 4 worked (written by H with the display) |
| UN+3 / UN+4 | the defenders' square, x and y (written by H with the display) |
| UN+5 | 1 after an attack again with the text results (whether or not a screen shows it), else 0 |
| UN+10 / UN+11 | Defender / attacker dragon order: 0 Dragon Fear, 1 Attack |
| UN+12 | Defender posture: 0 retreat, 1 stand, 2 counterattack (3 = map) |
| UN+13 | Attacker posture: 0 retreat, 1 light, 2 heavy (3 abort, 4 map) |
| UN+14 / UN+15 | the battle display's figure totals (F) |
| UN+16 / UN+17 | Number of defending / attacking units |
| UN+18 / UN+19 | Defender / attacker strength bonus in percent (computed in F, see below); after H, whether the defender / attacker retreated |
| UN+20 / UN+21 | Highlord / Whitestone controlled by the computer |
| UN+22 | Level of play (opening menu option C, 1–5) |
| UN+28 | The turn's event code that affects combat, 0–12 (set by P: `docs/rules/messages.md`) |
| UN+29 | 1 after an attack again, until the next battle's end (J sets it to 0 when the phase starts) |
| TU+2 | ADVANCE?: 1 yes, 0 no |
| TU+252… / TU+299… | The defending / attacking unit lists |
| TU+632 | the defender's strength in percent (100, or the surround's) |
| TU+633 | 1 for the results as text, 0 for the battle display |

### Orders (module F)

The order menus, the computer's orders, the surround, the kender taunt, the fuzzed counts and
DISPLAY BATTLE? are in `docs/rules/combat-setup.md`.

## Side bonus (module F, L5B25)

Each side's bonus starts at 0% and is built up unit by unit:

| Source | Bonus |
|---|---|
| Item: medallion (3), gnome/orb + banner (5, 6), lance + banner (8), medallion + armour (13) | +10% each |
| Item: medallion + banner (7) | +20% |
| Item: banner alone (4) | +10%, but only while the side's bonus is still below 20% |
| Wizard | +30% each **(manual: wizards "greatly" increase strength)** |
| Leader | + `INT(rating × (100 − 2 × fatigue) / 100)`, where rating is `peek(TU + 458 + 50 + u − 219) mod 10` |
| The side's dragons ordered to **Attack** | +30% |

- Fleets' items don't count.
- A unit is checked once for its item and once for being a leader or wizard, and each check
  adds the leader's or wizard's own bonus too. So a leader holding a bonus item adds its
  rating twice, and a wizard holding one adds +30% twice. A dragon holding one adds +30% with
  the item's bonus too (the type is checked in the item's call as well).
- The exact steps, in F's order, are in `docs/rules/combat-setup.md`, step 10.
- The total is capped at **200%**.
- Units carried by transports in the battle (cargo whose U8 is the transport) join their
  side's list.
- With Dragon Fear, dragons still add their own strength but give no +30%. Fear's other
  effects are the zero-loss rules below and the dragon-loss rule.

## Side totals (L6666, L677A)

For each side the code adds up:

- troops in total;
- troops in big units (infantry, cavalry, Draconians);
- dragons;
- troops in flying units (pegasus, griffon, dragon);
- troops in fleets;
- lances, orbs and gnome devices (items).

Carried units are in their side's list and in its cargo list, so they count twice.

## One unit's combat strength (L839F)

Variables used below:

- **Battle terrain:** the defender's square, used for both sides' terrain-based bonuses.
- **Side:** 0 Highlord, 1 Whitestone.

1. **Dragon orbs.** When either side holds an orb, each dragon is turned away if
   `100 × RND ≤ 30 + 5 × quality` (L8987). With the text results its strength is then 1.
   **With the battle display it isn't reduced at all:** only its figures are marked (the
   original leaves the strength at 0, which L839F takes as "carry on"), so the orb has no
   effect when the battle is displayed: in a test battle (four dragons against an orb),
   the defenders lost about 15% more than with the text results. **Fixed in the remake**
   (`orb`, `src/engine/fixes.ts`, a rules fix): strength 1 in both modes. The tests keep the
   original's behaviour
   (`ModuleContext.originalBugs`).
2. **Citadels, leaders and wizards:** strength 1. Leaders and wizards help through the side
   bonus instead.
3. **Base strength:**
   - Most units: `troops × quality`, halved for pegasi and griffons.
   - Dragons: `100 × dragons`, plus another `100 × dragons` if the enemy has **no lances**.
4. **Fatigue:** `× (100 − 4 × fatigue) / 100`. **(manual)**
5. **Attacker with 0 OP:** `× 0.8`. **(manual)**
6. **Event code (UN+28):**
   - 9: Highlord × 1.2.
   - 10: Whitestone × 1.2.
   - 11: Highlord × 0.8.
   - 12: Whitestone × 0.8.
7. **Defender's terrain bonus,** `× (100 + bonus) / 100`:

   | Bonus | Terrain |
   |---|---|
   | +300% | Dwarven fort |
   | +200% | Fortress |
   | +150% | Tunnel, port city, tower, fortified city |
   | +50% | Mountain pass, tunnel entrance |
   | +30% | Steppe, forest, mountain |

   If the defender **retreats or counterattacks**, bonuses above 50% are halved. **(manual
   says counterattack gives up the bonus)**
8. **Open terrain:** pegasi, griffons, dragons, citadels and cavalry get **× 1.1** unless
   either side's square is a tunnel or dwarven fort. **(manual)**
9. **Lance** (item codes 8–10), for anything except a fleet: **× 2**. **(manual)**
10. **Defender's fort:** `+ (10 + 3 × fortLevel) / 10`.
    - fortLevel (0–7, U4 bits 5–7) is the unit's own digging in: S raises it by 1 or 2 a
      turn for infantry, cavalry and Draconians that stay put outside enemy ZOC and off
      fortified terrain (S, L67F9). It is not the terrain: fortified terrain is the
      multiplied bonus in 7 above, which works as it should.
    - This is **added**, not multiplied (checked in the assembly), so it's worth only 1–3
      points. The manual says forts "greatly increase" defence. This is very likely a bug
      in the original game; the classic ruleset keeps it. The rules fixes (`dig-in`)
      multiply instead.
11. **Gnome technology** (Whitestone big units, when anyone in the battle has it): rolled
    once per battle.
    - 60% chance: × 2.
    - Otherwise: × 1.
    - **(differs: the manual says it can halve strength; the code never halves)**
12. **Defender only:** `× peek(TU + 632) / 100`, the surround factor from module F:
    normally 100; for a surrounded defender `|35 + INT(20 × RND) + 15 × fortClass − 2 ×
    attackers with OP left|` (`docs/rules/combat-setup.md`, step 5).
13. **Race bonuses on the battle terrain:**
    - Ogres and dwarves in mountains: × 1.2.
    - Elves and kender in forest: × 1.3.
    **(manual: "large bonus")**
14. **Level of play** (UN+22 = L):
    - Highlord: `× (7 + L) / 10`.
    - Whitestone: `× (13 − L) / 10`.
    - So level 1 gives Highlord 0.8 and Whitestone 1.2; level 5 the reverse. **(manual)**
15. **Attacker only:**
    - Attacking from a river: × 0.5. From a stream: × 0.7. **(manual: defender bonus)**
    - Attacking from tile codes 19/20: × 0.5. From 21/22: × 0.7.
    - A dragon attacking into a port city, tower, dwarven fort, fortress or fortified city:
      × 0.7.

### Side strength and odds (L6B63–L6C90)

- Each side's strength is the sum of its units' strengths, times (100 + the side's bonus) ÷ 100,
  rounded down.
- The **odds** are 500 when the attacker's strength ÷ 5 is above the defender's; otherwise
  100 × the attacker's strength ÷ the defender's, rounded down, and at least 50.

**A computer defender of almost only fleets retreats** (L6C90): if the defending side is
computer-controlled, has fleets, and its fleets are within 5 of its troops, its order is
set to RETREAT (UN+12 = 0) here, after the odds and before the losses. (Only when the odds are
not 500.)

## Losses for the battle (L6CDD–L70AD)

1. **roll** = 20 + 10 × RND, rounded down (20–29).
2. **size** = the attacker's troops − (the attacker's troops − the defender's infantry, cavalry
   and Draconians) ÷ 3; plus 30 + 15 × the attacker's dragons when the attacker has dragons.
3. **The attacker's loss** = size × roll ÷ 100, rounded down; then × posture% ÷ (100 + 100 ×
   winter); then × eventScale ÷ 10, rounded down.
4. **The defender's loss** = the attacker's loss × odds ÷ 150, rounded down, + 2 × the
   defender's dragons.

- The defender's infantry, cavalry and Draconians in step 2 (V90A8 is one of the defender's
  totals): the intent was surely the attacker's; the code mixes the sides. The rules fixes
  (`attacker-losses`) use the attacker's own.
- The `+ 2 × defDragons` is guarded by `defLoss < 99`, but the code reads defLoss before
  setting it (it is 0), so the dragons always count. The rules fixes (`dragon-losses`) apply
  the guard to the losses just worked out.

- **Winter** is every 5th turn (`turn mod 5 = 0`): losses are halved.
- **eventScale** is 10, or 12 when UN+28 = 7, or 7 when UN+28 = 8.

**Posture multiplier** (`posture%`):

| Defender \ Attacker | Retreat | Light | Heavy |
|---|---|---|---|
| Retreat | 5 | 20 | 30 |
| Stand | 10 | 40 | 100 |
| Counterattack | 30 | 100 | 150 |

**posture% drops to 1** when any of these hold:

- the defender is almost all dragons (under 10 other troops) and its dragons use fear, or
  it retreats;
- the same for the attacker;
- the defender is almost all fleets (under 20 other troops) and the attacker has no fliers,
  or the attacker is almost all fleets and the defender has no fliers;
- a side that is almost all fliers retreats from an enemy with no fliers.

**Then:**

- **Defender destroyed** if `defLoss ≥ defTroops − 10`. In that case
  the attacker's loss is `defTroops ÷ 4 + RND × defTroops ÷ 5`, rounded down, and the
  defender's loss is all its troops.
- **Otherwise** both losses get up to +10% at random: each becomes `x + RND × x ÷ 10`, rounded
  down.

## Spreading losses over units (L782F)

Each unit takes `loss = INT(sideLoss × troops / sideTroops)`, then:

- **Citadels** take no losses.
- **Fleets:**
  - `n = enemyFlierTroops / 175 + enemyDragons / 3`.
  - If n > 2, it becomes `3 + RND × (n − 2)`.
  - n is capped at `1 + 4 × defPosture + 3 × attPosture`, halved if the attacker retreats.
  - Ships lost = `INT(n × troops / ownFleetTroops + 2 × RND)`.
- **Other units:**
  - `loss = INT(1 + 3 × RND × (enemyTroops > 100) + loss × (130 − 10 × quality) / 100)`.
  - Better quality loses less: quality 3 gives 100%, quality 7 gives 60%.
- **Armour** (item codes 10–14): `loss = INT(1 + loss × f / 10)`.
  - f is 7 for Highlord units (5 when the enemy has dragons) and 8 for Whitestone units.
  - **(manual: armour protects and reduces dragon attacks)**
- **Leaders and wizards** survive if `100 × RND < 87 + type + quality / 2 − 10 × wiped −
  100 × V9062`, and are otherwise lost (their loss is their whole strength).
  - After one leader or wizard of a side is lost, the rest of that side are spared.
  - V9062 is set once a unit has been destroyed for having nowhere to retreat (below).
    From then on leaders and wizards are never spared and always lost.
- **Side wiped out:** every unit that took any loss is destroyed.
- **Dragons:**
  - **Attacking dragons are safe** (L7C17) when the defender has no dragons and no lances
    and either the attacker has over 400 infantry, cavalry and Draconians (`V9080`), a
    dragon has already been lost in this battle, or the defender has under 50 troops. So
    against such a defender the attacker never loses a dragon to a big army or a small
    target, and loses at most one dragon a battle. (Counted in dragon units: each lost
    dragon unit loses one dragon.)
  - In a battle with dragons on both sides, a dragon dies if
    `200 × RND > 200 × ownDragons / allDragons` (V9017 is the dragon's own side's total),
    so the chance of losing it is the **enemy's** share of all the dragons.
  - An attacking dragon is also spared the roll below (L7C6E) once a dragon has been lost
    and the defender was destroyed outright; the duel above still counts.
  - Otherwise, if its side was wiped out, or the enemy has lances, or its order is Attack:
    it dies if `100 × RND > 95 − r`, where r = 15 (more than 3 dragons already lost)
    + 20 (enemy lances) + 10 (side under 50 troops), × 2/3 for a computer side.
  - **A dragon using Dragon Fear is never lost** unless there are lances, a wipe-out or a
    dragon duel. **(manual: fear minimises dragon losses)**
- **Retreating units** (posture 0, not wiped out, not dragons, leaders or wizards; fleets
  included):
  - `loss × (120 − 2 × quality − 50 × cavalry) / 100`;
  - +2 extra fatigue.
- **Every unit** but a citadel gains **+4 fatigue** (capped at 24).
- **Experience:** if `RND × (98 + turn / 6) > 94` and quality < 7, then infantry,
  cavalry, leaders and Draconians gain +1 quality. The chance grows as the game goes on.
  **(manual)**
- **Elimination:** infantry, cavalry, pegasi, griffons and Draconians are eliminated below
  **20** troops; other units at 0.

## Fleets in land battles

Nothing stops a land unit attacking a fleet at sea, or a fleet attacking a land square:
the target only has to be next to the attacker and hold enemy units (module D's TARGET,
module F's L64E1). What happens then follows from the rules above:

- Against a side of **almost only fleets**, the battle's losses fall to 1% unless the
  attacker has **fliers** (the posture% rule), and the same for fleets attacking.
- A fleet doesn't take a share of its side's losses: it loses
  `INT(n × ships ÷ own ships + 2 × RND)` ships, with n about one per 175 enemy flying
  troops plus one per three enemy dragons, capped by the orders.
- Fleets count few "troops" (ships), so a big attacker easily reaches the defender's
  troops less 10: the defender is **destroyed outright** in the loss formula, which caps
  the attacker's losses at a quarter to nearly half of the ships, and the fleets must
  retreat. (Their ships are still lost by the fleet rule, not all at once.)

Fought in the engine (`src/studies/fliers-and-fleets.test.ts`, 300 battles each, HEAVY
against STAND, two Whitestone fleets of 20 ships, quality 3):

| Battle | Attacker lost | Defender lost |
|---|---|---|
| 2 × 240 griffons attack the fleets at sea | 8 + 8 troops | **4.2 + 4.2 ships**; the fleets always retreat |
| 2 × 30 pegasi | 5 + 5 troops | 0.8 + 0.7 ships |
| 2 × 200 infantry | 1 + 1 | 0.6 + 0.5 ships (the 1% rule) |
| 4 dragons (Dragon Fear) | 0 | 1.3 + 1.1 ships |
| The 2 fleets attack 2 × 240 griffons on land | 2.2 + 2.2 ships | 2.5 + 2.5 troops |
| The 2 fleets attack 2 × 200 infantry on land | 0.5 + 0.4 ships | 1 + 1 troops |

So griffons are effective and cheap fleet-hunters (a fifth of the ships for 3% of the
griffons, and the fleets driven off); pegasi too few to matter unless massed; dragons do
some damage at no cost; ground troops and fleets attacking land achieve almost nothing.

## Lone leaders and wizards

A square held only by leaders and wizards is easy to beat but hard to kill outright. Their
side's troops are so few that the battle always counts it as **destroyed outright**, so
the attackers lose almost nothing (one trooper per attacking unit, the flat extra loss).
Each leader or wizard then survives on its own roll, lost with a chance of
`100 − (77 + type + quality ÷ 2)` percent:

| Lone unit | Lost per attack (combat model, 20,000 battles each) |
|---|---|
| Wizard, quality 0 / 3 / 7 | 14% / 12% / 10% |
| Leader, quality 0 / 3 / 7 | 16% / 15% / 13% |

- The attacker's size and orders, the defender's orders and the terrain make no
  difference: 30 poor infantry do as well as 400 good ones.
- Once one of a side's leaders or wizards is lost, the rest of that side are spared, so
  three wizards together lose each about 10–12% of the time.
- **Every attack forces them to retreat**, and a unit with no square to retreat to is
  destroyed (L82FE, and from then on that side's leaders and wizards are never spared).
  A square is closed to them if it is off the map, holds enemy units, or is terrain they
  can't enter: wizards may retreat into mountains and desert but not water; leaders
  retreat like infantry. **So a lone leader or wizard that can be surrounded is a sure
  kill**, for about one trooper.
- They are worth 100 (leader) and 200 (wizard) victory points, besides the side bonus.

## After the battle (L7239–L7555)

**Defender retreats** if any of these hold:

- it chose Retreat;
- it was wiped out;
- only leaders and wizards are left and the attacker didn't retreat;
- otherwise, when not in a fortified square (L514B), with
  `defLoss > defTroops / 9` and `100 × RND > 160 × defLoss / defTroops` ($72E0).
  - So the chance is `100% − 1.6 × defLoss / defTroops`: about 80% after losing 12%, 52%
    after 30%, 20% after 50%, none from 62.5%. The harder the defender is hit, the less
    likely it retreats. **Very likely a bug** (the comparison reversed): the attacker's
    test just below rises with its losses, and with `<` the defender's chance would be
    `1.6 × defLoss / defTroops`, rising too. Kept (the classic rules); the rules fixes
    (`retreat`) reverse the comparison.

**Attacker retreats** if:

- it chose Retreat; or
- neither side has retreated yet, the defender isn't fortified, and either
  `attLoss > attTroops / 2`, or `attLoss > attTroops / 3` with a 30% chance.

"Fortified" (L514B) means terrain 9–18 except glacier and bridge: port city, coast, sea,
maelstrom, tower, dwarven fort, fortress, fortified city.

**Retreat destination (L7597, L824D):** each of the 8 neighbours gets a score.

- 0 if it's off the map or holds enemy units.
- Otherwise `100 + 5 (if friendly units are there) + 2 × friends − enemies`, counting the
  units within 1 square of it (DRAW.F's unit search; the retreating unit itself is one of the
  friends); a score below 0 becomes 1 and one above 255 becomes 255 (a score of exactly 0,
  which would need 100 or more enemies, stays 0 and counts as closed).

The unit tries the best square first (ties go to the first direction: N, NE, E, …). A square
it may not enter (L6366) is struck off and the next best is tried, up to 8 times. A unit
may not enter:

- a square with more than 9 units, or with too many there already: more than 2 big units
  (3 in a port or fortified city) or more than 2 fliers (but not both at once: the code
  refuses a square only when exactly one of the two is too many);
- water as anything but a fleet; a fleet needs a river, coast, sea, maelstrom or a tile
  code below 21;
- a river as a ground unit (unless a fleet is there), marsh, or desert (only wizards);
- a neutral country (fleets may use its coast);
- mountains, unless the unit's nation is a mountain nation (as in movement);
- tunnels and dwarven forts except from each other or a tunnel entrance; citadels never.

If no square works, **the unit is destroyed in place**: it suffers a loss of
`INT(troops / 3) + 70 (if troops < 60)` through L782F, and V9062 is set (see leaders). An
advancing unit that can't move simply stays. Moving clears the unit's fort level.

**Advance:** after a defender retreats, if the attacker chose ADVANCE, each attacking unit
that is next to the target and not in a fortified square moves in (L773F, with the same
entry rules), unless the defender's square is:

- a mountain, and no attacking ogres or dwarves are present;
- a river;
- marsh or desert.

**(manual: no advance into mountains)**

**Attack again (L5ADC):** if at least one unit advanced, `100 × RND < 20 × attPosture −
10 × defPosture + 100 × (attTroops + 6 × attDragons > 10 × defTroops) + 30 × (defender
wiped out)`, and an enemy stack is next to the captured square, then the attackers' orders
are renewed: their moved and patrol flags are cleared and they target the first such
square (directions N, NE, …). UN+29 is set to 1. A battle that ends in an advance while UN+29
is already above 0 gives no attack again (and sets UN+29 back to 0), so the attackers attack
again at most once in a row. With the text results H shows "ATTACKING FORCES MAY ATTACK
AGAIN!!"; module F then finds the renewed attackers like any others.

## Setup and orders (module F)

Moved to `docs/rules/combat-setup.md` (finding a battle, the kender taunt, the attackers, the
surround, the fuzzed counts and the odds, the battle screen, the orders and the computer's
orders, DISPLAY BATTLE?, the figures for the battle display, and the end of the phase). The side
bonus stays above ("Side bonus").

## Between modules

**Between modules** the loaders V1–V6 load data into the state block: entering the battle
display (I) loads C.TER over the terrain table (TU+94), the battle map MAP<n> over NAT.DAT,
and TAC.INIT over DRAW.F's tables; leaving it loads N.TER and the **game disk's** WL.INIT,
whose tile heights for tiles 0–19 are 0 (the scenario disk's copy, loaded at boot, has
heights). See `docs/rules/loader.md`. **This has no effect**:
the heights are only used by DRAW.F's unit search ($15EC), whose line-of-sight test
charges each square that rises above the line its tile's cost, and blocks when the
caller's budget runs out. Every tile's cost is 0 (in both WL.INITs and in TAC.INIT), so
nothing ever blocks, and every caller turns the arc test off (`arcTest` 128). The search
is in effect by distance only: the steps along the line, max(|dx|, |dy|), within range.

## The PC version

The 1990 DOS port follows this module line by line, with every bug above, apart from one
added rule (a defending dragon on a wiped-out side has a 70% chance not to count as wiped
out) and some integer rounding: see `docs/pc-version.md`.

## Elsewhere

- Naval combat (module J) is in `docs/rules/naval.md`.
- The graphic battle display (module I) is `docs/rules/battle-display.md`. It decides nothing:
  H has already. Choosing it only changes the outcome through the dragon orb (step 1 of "One
  unit's combat strength" above).

# Part 2: Module H: the land battle

Module H resolves each land battle F has set up: compiled BASIC on disk 3 (file `H`, loaded at
$4000). It adds up both sides, rolls for gnome technology, works out each unit's strength and
the odds, the battle's losses and each unit's share, who retreats, the retreats, the advance and
any attack again; then it shows the losses (the text results) or leaves the battle display's
bytes, and goes back to F or on to I.

## Start and end

- **Module number:** 8 (`Module.Battle`). A `ModuleStart`.
- **When it starts:** only after F (F returns 8, `docs/rules/combat-setup.md`, step 12).
- **`entry`:** ignored (`fromMap` and `afterNews` are never read).
- **Returns:** 6 (`Module.Combat`, F) when **text** (the byte TU+633 as H read it at its start,
  step 1.2) is 1; 9 (`Module.BattleDisplay`, I) when text is 0. No other value. H always
  returns, and yields only on the losses screens (text 1).
- **$09:** no module number is ever written there (the original POKEs 9 with 9 − 3 × text before
  it returns: "Where the remake differs from the original"). The only writes to $09 are screen
  actions for the map display's square: the cursor (step 1.7, step 6's cursor), an elimination
  (`poke(9, y)` in "Eliminating u") and a move (`poke(9, y)` in "Entering (nx, ny)");
  headless, none.
- **The loaders' bytes:** H writes UN and UN+1 as scratch whenever it lists a square with units
  (Terms, "Listing a square"); with the battle display (text 0) it writes both again at the end
  (step 10.2): UN+1 is the battle map's number the loader reads before I. H never writes main
  memory 880.
- **The disk prompt** (INSERT FRONTSIDE OF GAME DISK and its wait, L8C37–L8C8E, when the next
  module is I) is left out (a difference from the original: see the end): H ends with its
  return, with no screen action after step 10.2's.

## The context

- **`files`** (required): H reads its DATA from `ctx.files('H')` with `compiledData(file)` (the
  default base, $4000) at its first resumption, before any write, screen action or draw, with or
  without a screen (after reading the bytes TU and UN+28, which changes nothing). Without
  `ctx.files` the module throws there, having done nothing (any error will do).
- **`tables`**: passed to `unitsInSquare`, `searchUnits`, `removeUnit` and `moveOneSquare`; its
  `maxX` and `maxY` decide what is off the map (Terms, "Neighbours").
- **`rnd`**, **`rndPoll`**: the draws and the polls ("The draws").
- **`rndKey`**: never called. H draws from the stream F made current for the battle (`reading.md`,
  "Comparison mode").
- **`say`** (optional): called with the texts "What H says" lists, only when text is 1, with or
  without a screen; when absent, nothing is done in its place.
- **`fixes`, `originalBugs`**: through `fixed`, for the ids `attacker-losses`, `dig-in`,
  `dragon-losses`, `orb` and `retreat` ("The fixes"). H asks no other id.
- Nothing else: no stray reads (`strayRead`, `usrRead`, `strayImpact`), no `saveDisk`, no
  `whitestoneOffered`, `setWhitestoneComputer`, `playOnOffered` or `playOn`.

## H's DATA

`compiledData(ctx.files('H'))` gives 11 items: 10 texts, then an empty text after the last comma,
never read. H keeps items 0–9 as **typeName(t)**, the unit type t's name, printed in a unit's name
(Terms):

| Item | Text | Item | Text |
|---|---|---|---|
| 0 | `INF` | 5 | `DRAGON` |
| 1 | `CAV` | 6 | `CITADEL` |
| 2 | `FLEET` | 7 | `LEADER` |
| 3 | `PEGASUS` | 8 | `DRAC` |
| 4 | `GRIFFON` | 9 | `WIZARD` |

For a type above 9 (none in play) the remake prints an empty text.

## Terms

- **Sides and roles.** H reads **side** from the byte TU+1 at its start (the attacking side) and
  turns it over (side = 1 − side) where the steps say; "the attacker" is the byte TU+1 and "the
  defender" 1 − that. A **role** is 0 for the defenders and 1 for the attackers. **A side is the
  computer's** when the byte UN+20+side is 1.
- **The lists.** The defenders are the bytes TU+252+i for i from 0 to defCount − 1, the attackers
  TU+299+i for i to attCount − 1 (defCount and attCount from step 1.5); the cargo lists are
  NA+560 … NA+589 (the defenders') and NA+590 … NA+619 (the attackers'), 255 for none. **Every
  loop over a list runs at least once** (a compiled FOR, `basicFor`): with a count of 0 it takes
  entry 0. F never hands over a count of 0.
- **A unit's fields** (`docs/state-layout.md`; array k of u is the byte MG + 255 × k + u, MG =
  $D000). **Reading u's fields** sets, from its arrays as they are at that moment:
  - from a0 and a1: **troops** = a0 + 256 × INT(a1 ÷ 128); low = a1 − 128 × INT(a1 ÷ 128);
    **quality** = INT(low ÷ 15); **item** = low − 15 × quality;
  - from a2: **onPatrol** = INT(a2 ÷ 128); **OP** = (a2 − 128 × onPatrol) modulo 64;
  - from a3: **carrying** = INT(a3 ÷ 128); with rest = a3 − 128 × carrying, **patrol** =
    INT(rest ÷ 32) and **nation** = rest − 32 × patrol;
  - from a4: **fort** = INT(a4 ÷ 32); **race** = a4 − 32 × fort;
  - from a5: **fatigue** = INT(a5 ÷ 10); **ordinal** = a5 − 10 × fatigue;
  - from a6: **type** = INT(a6 ÷ 3); **owner** = a6 − 3 × type;
  - **slot** = array 7 of u, read by the step before it reads the fields (each step says);
  - **(x, y)**, u's square: the bytes UD + 4 × (slot + 180 × side) and the next (UD = $E7B8),
    with the slot and the side as they are then (no check of the slot: slot 255 reads the bytes
    at UD + 4 × (255 + 180 × side)).

  Some steps read only some of these, by group, and each group always sets **every** field
  listed with it, no more: **u's troops** sets troops, quality and item (a0, a1); **u's onPatrol
  and OP** both (a2); **u's carrying, patrol and nation** those three and then fort and race too
  (a3, a4: the original's routine runs on into the next); **u's fort and race** those two (a4);
  **u's fatigue** fatigue and ordinal, and then type and owner too (a5, a6); **u's type and
  owner** those two (a6). "Read all u's fields" is every group, then (x, y). Each step names the
  groups it reads ("u's troops and type" is the troops group and the type group); the other
  fields keep the values they had.
  Every field is a value of H's that later steps read, as the original's variables are: **they
  carry over from unit to unit and from step to step**, and the doc names where a value comes
  from wherever it was not read just before.
- **Bytes of the state block are read at each use.** Wherever a step says "the byte UN+12" (or
  UN+10 … UN+13, UN+20 … UN+22, UN+28, UN+29, UN+30, TU+2, TU+632, TU+1 and the rest), it is read
  from the state block at that moment, never kept from an earlier read. Only defCount, attCount,
  defBonus and attBonus (step 1.5), text (1.2), turn, winter and eventScale (1.1) are read once
  and kept. So a listing of 11 or more units (Terms, "Listing a square"), which writes UN+10 (and
  of 12 or more UN+11, of 13 or more UN+12 …), changes what the later steps read there, as the
  remake does: the dragon's losses (UN+10+role), a fleet's cap and the retreat reduction
  (UN+12, UN+13), attack again's chance (UN+12, UN+13). (Steps 4 to 7 read the orders before any
  listing; only units with nowhere to go and the attack-again roll come after step 8's listings.
  In play a square holds at most 11 units, so only UN+10 can be reached.)
- **Carried units' squares.** A unit carried as cargo (in a side's list after its transport) has
  no square of its own, but its array 7 still holds the slot it had before it was loaded
  (`docs/rules/combat-setup.md`, step 8.2's MAP). Its (x, y) is therefore that slot's square: x
  255 when the slot is still empty, or the square of whatever unit now holds that slot. H uses
  that square as it is: for the unit's terrain (step 4), its retreat and advance (steps 8.2 and
  8.6, which then move or remove **the slot's unit**), its elimination (which then removes that
  slot's unit from the map) and its new orders (step 8.9). This is the original's behaviour; in
  play a slot freed by loading is rarely reused before the battle.
- **Writing u's troops** (L59A6): the byte a0 of u is set to troops − 256 × INT(troops ÷ 256),
  then a1 of u to item + (128 × INT(troops ÷ 256) + 15 × quality), with the values H holds then.
- **Neighbours** (L5290): the square in direction d (1–8) of (x, y) is (x + dx, y + dy) with dx =
  (the byte TU+687+d) − 1 and dy = (the byte TU+695+d) − 1, read at each use (as F,
  `docs/rules/combat-setup.md`, Terms; in every game north first, clockwise). It is **off the
  map** when its x is below 0 or above `ctx.tables.maxX`, or its y below 0 or above
  `ctx.tables.maxY`. H keeps the last square worked out this way as (nx, ny).
- **A terrain lookup of (x, y)** (L55A4, L55D2): **tile** = `tileCode(ctx.state, x, y)`
  (`context.ts`, the main map at $EDF8), then **terrain** = the byte TU+94+tile. Both are kept
  (the original's PEEK(841) and V9242) and read by later steps; they change only at a lookup
  (and terrain at step 4.2's off-map case). H looks up only squares on the map.
- **Fortified** (L514B): terrain is above 8 and below 19, and is neither 13 nor 17.
- **Listing a square (x, y)** (L5535): `unitsInSquare(x, y)` (with `ctx.state` and `ctx.tables`);
  for each entry i of the list in order, the byte UN+i is set to the entry's slot. **n** is the
  number of entries; **the square's side** is the first entry's side when n is above 0 (when n is
  0 nothing reads it). The writes reach UN+n − 1, up to `unitsInSquare`'s 128; in play a square
  holds at most 11 units, so UN+0 … UN+10 (`docs/rules/combat-setup.md`, Terms, says what a
  longer listing would write over). Nothing else is written (no POKE of $08 or $09).
- **Counting around (x, y) for a side s** (L564B): `searchUnits` with `originSlot` 255,
  `originSide` s, `targetSide` 1 − s, `x` and `y` the square, `budget` 99, `facing` 0, `arcTest`
  128, `range` 2, `defaultHeight` 5, `stopAtFirst` 0 (with `ctx.state` and `ctx.tables`). The
  count is the number of units found (the list's length): the units of side 1 − s within 1
  square.
- **A word at a**: 256 × the byte a + the byte a + 1.
- **Print word n**, with a screen (L5260): `poke(0, n)`, `poke(44, 83)`, `poke(45, 222)`,
  `call(3537)` (string n of WL2.DAT at $DE53). **Print nation name n** (L5234): `poke(0, n)`,
  `poke(44, 0)`, `poke(45, 142)`, `call(3537)` (the names at $8E00, NAT.DAT as the loader leaves it
  in main memory for H).
- **Print the unit's name** (L59F3), with a screen, from the fields held then:
  1. if nation is not 27: print nation name nation; print ` `;
  2. if type is 7: w = 77 + the byte TU+165+u (u the unit: the champion's word); if w is above 101
     and is not 104: print word w;
  3. r = race, or 10 when race is 11;
  4. if type is not 7: print word ordinal + 20; then, if r is below 22: print ` `, then print word
     r + 30;
  5. print ` `; print typeName(type).

  No line is ended; nothing is drawn headless.
- **"Row r, column c"** is `vtab(r)` then `htab(c)`, in that order (counting from 1). Boxes count
  from 0.
- **The pause** (L8364): only when text is 1, and with a screen: `mark(0x8372)`, `normal()`,
  `delay(2000 + 500 × the byte UN+30)` (kind `'compiled'`, the count as the remake passes it:
  the original's loop runs from 1 to that limit). With text 0 nothing, headless nothing.
- **Two pauses** (L89EB): the pause, the pause, then with a screen `call(3549)`.
- **The cursor on (x, y)** (L53DC): only when text is 1, x is below 255 and there is a screen:
  `poke(8, x)`, `poke(9, y)`, `call(3492)`.
- **The loss line** (L7F43), with a screen (whatever text is): `call(3549)`; row 21, column 1;
  print the unit's name; if loss is 0: print ` NO LOSSES`; else print ` LOST `, then `num(loss)`;
  then `cr()`. Headless nothing.
- **A clear frame** (L517C): headless, `drawBox` with 39; with a screen, `home()`, `call(3528)`,
  `boxAt(0, 0, 39, 23)`.
- **A FAC recipe**, as `docs/rules/combat-setup.md` writes them: "FAC = v; then L op" is `fac(v)`,
  then each step's method with its left operand L: L + FAC is `add(L)`, L − FAC is `subFrom(L)`,
  L × FAC is `mul(L)`, L ÷ FAC is `divInto(L)`; INT is `int()`; "stored" is `st()`, which rounds
  and gives the stored number. A left operand written as a sum or difference of whole numbers
  (100 + bonus, 130 − 10 × quality) is that whole number, worked out exactly. **"A new draw times
  100, stored"** is FAC = `ctx.rnd()` (one call); then 100 × (`mul(100)`); stored. Every
  comparison below compares the stored values named (the remake stores both sides first); a
  comparison of whole numbers needs no FAC. Each formula's example where plain JavaScript gives
  another answer is in "FAC cases".

## What H does, in order

### 1. The start (L4F8F, L6892–L6A64)

1. **turn** = the byte TU; **winter** = 1 if turn modulo 5 is 0, else 0. e = the byte UN+28;
   **eventScale** = 10 + (2 × (1 if e is 7) − 3 × (1 if e is 8)): 12, 7 or 10. Then the DATA
   (above).
2. side = the byte TU+1; **text** = the byte TU+633; **msg** = 0.
3. With a screen: `home()`, `call(3528)`. If text is 0, with a screen: row 12, column 10; print
   `PLEASE WAIT A MOMENT` and end the line; `poke(792, 200)`, `poke(793, 200)`.
4. The bytes NA+320 … NA+439 are set to 0, in that order.
5. **defCount** = the byte UN+16, **attCount** = UN+17, **defBonus** = UN+18, **attBonus** =
   UN+19.
6. u = the byte TU+252; slot = array 7 of u; side = 1 − side; u's (x, y) (with that side: the
   defender); **defX**, **defY** = x, y; side = 1 − side (the attacker again).
7. If text is 1, with a screen (L51E2): `home()`, `call(3528)`; `poke(3225, 1)`, `poke(801, 0)`,
   `poke(798, 0)`, `poke(837, 255)`, `poke(843, 255)`; `poke(8, x)`, `poke(9, y)`, `call(3534)` (the
   centring on the defenders); then the cursor on (x, y), twice.

The values H keeps (all 0 at the start but where a step sets them): the side totals (step 2),
**gnome**, **advanced**, **doomed** (the original's V9062), **defRetreats**, **attRetreats**,
**lastAttTerrain**, **defTerrain**, **tileAtUnit** (the original's V8FCC), and those the steps
name.

### 2. The side totals (L6A67–L6B28)

1. For each defender i (TU+252+i, at least once): **count u for the defenders** (below).
2. For each i from 0 to 29: u = the byte NA+560+i; if u is below 255, count u for the defenders.
3. For each attacker i (TU+299+i, at least once): count u for the attackers.
4. For each i from 0 to 29: u = the byte NA+590+i; if u is below 255, count u for the attackers.

**Counting u for a role** (L6666, L677A), with the role's totals **units**, **troops**, **big**,
**dragons**, **lances**, **fliers**, **fleets** and **orbs** (defUnits, defTroops, … for the
defenders, attUnits, attTroops, … for the attackers): units + 1; read u's troops, quality and
item, and its type and owner; troops + u's troops; item = item × (1 if type is not 2, else 0) (a
fleet's item counts as 0; the held item changes); big + troops × (1 if type is below 2 or is 8);
dragons + troops × (1 if type is 5); lances + 1 if item is 8, 9 or 10; fliers + troops × (1 if
type is 3, 4 or 5); fleets + troops × (1 if type is 2); **gnome** + 1 (one count for both sides)
if item is 1, 5 or 11; orbs + 1 if item is 2, 6 or 12. ("troops" here is u's own; the role's
total is named defTroops or attTroops below.)

Carried units are counted twice: in the list and in the cargo list.

### 3. Gnome technology (L6B33, L8A6C)

Only when gnome is above 0, and only then:

1. r = a new draw times 100, stored. gnome = 2 + 2 × (1 if r is above 40): 4 when it works, 2
   when it fails.
2. If text is 1: `say` with `GNOME TECHNOLOGY SUCCESSFUL!!` (gnome 4) or `GNOME TECHNOLOGY
   FAILED!!` (gnome 2); with a screen, `inverse()`, `call(3549)`; row 22, column 10 − gnome (6 or
   8); print `GNOME TECHNOLOGY `; print `SUCCESSFUL!!` or `FAILED!!`; `cr()`; then two pauses.

### 4. The strengths and the odds (L6B5D–L6CDA)

1. side = 1 − side (the defender); role = 0; **defStrength** = 0. For each defender i (at least
   once): u = TU+252+i; **u's strength** (below); defStrength: FAC = strength; then defStrength +;
   stored.
2. defStrength: FAC = 100; then (100 + defBonus) ÷; then defStrength ×; INT; stored.
3. side = 1 − side (the attacker); role = 1; **attStrength** = 0. For each attacker i: u =
   TU+299+i; u's strength; attStrength: FAC = strength; then attStrength +; stored.
4. **lastAttTerrain** = terrain (as the last attacker's strength left it).
5. attStrength: FAC = 100; then (100 + attBonus) ÷; then attStrength ×; INT; stored.
6. fifth: FAC = 5; then attStrength ÷; stored. If fifth is above defStrength: **odds** = 500,
   and step 7 is skipped (the fleets' rule too).
7. Else (and only then): odds: FAC = defStrength; then attStrength ÷; then 100 ×; INT; stored. If odds is below
   50: odds = 50. Then (L6C90), if the byte UN+21−side is 1 (side is the attacker, so this is the
   defender's computer flag), |defFleets − defTroops| is below 5 and defFleets is above 0: the
   byte UN+12 is set to 0 (the defender retreats).

Strengths are not checked for 0: a defStrength of 0 with attStrength 0 makes step 7 divide by 0
("Where the remake throws").

**u's strength** (L839F), for the side and role then current:

1. slot = array 7 of u; read all u's fields (with that side).
2. If x is 255: terrain = 0 (tile, tileAtUnit and defTerrain keep what they had). Else: a
   terrain lookup of (x, y); tileAtUnit = tile; if role is 0, defTerrain = terrain.
3. If type is 5 and defOrbs + attOrbs is above 0: **the orb** (below); if it leaves strength 1,
   u's strength is 1, done (and only then).
4. If type is 6, 7 or 9: strength = 1, done.
5. d = 1 + (1 if type is 3 or 4). s: FAC = d; then quality ÷; then troops ×; stored.
6. If type is 5: s: FAC = 100; then troops ×; stored. Then, if type is 5 and either role is 0 and
   attLances is 0, or role is 1 and defLances is 0: s: FAC = 100; then troops ×; then s +;
   stored.
7. s: FAC = 100; then (100 − 4 × fatigue) ÷; then s ×; stored.
8. If role is 1 and OP is 0: s: FAC = 5; then 4 ÷; then s ×; stored.
9. e = the byte UN+28. Unless e is below 9, or e is 10 − side, or e is 12 − side: s: FAC = 10; then
   (8 + 4 × (1 if e is below 11)) ÷; then s ×; stored. (So 9: side 0 × 1.2; 10: side 1 × 1.2; 11:
   side 0 × 0.8; 12: side 1 × 0.8.)
10. If role is 0: with t = defTerrain, bonus = 30 × (t is 1) + 150 × (t is 5, 9, 14 or 18) + 200 ×
    (t is 16), then bonus + 300 × (t is 15) + 50 × (t is 4 or 6) + 30 × (t is 2 or 3) (each test 1
    or 0). If bonus is above 50 and the byte UN+12 is 0 or 2: bonus: FAC = 2; then bonus ÷;
    stored. Then b: FAC = bonus; then 100 +; stored; s: FAC = 100; then b ÷; then s ×; stored.
11. tunnel = 1 if defTerrain is 5 or 15, or terrain is 5 or 15 (terrain from 2: u's own square, or
    0); else 0. If type is 3, 4, 5 or 6 and tunnel is 0: s: FAC = 10; then 11 ÷; then s ×; stored.
    If type is 1 and tunnel is 0: the same.
12. If type is not 2 and item is 8, 9 or 10: s: FAC = 2; then s ×; stored.
13. If role is 0: read u's fort and race (a4); then the fix `dig-in` is asked: off, s: FAC = 10;
    then (10 + 3 × fort) ÷; then s +; stored; on, the same with s × in place of s +.
14. If gnome is above 0, side is 1 and type is below 2 or is 8: s: FAC = 2; then gnome ÷; then s
    ×; stored. (gnome is 2 or 4 here: × 1 or × 2.)
15. If role is 0: s: FAC = 100; then (the byte TU+632) ÷; then s ×; stored.
16. If race is 9 or 12 and defTerrain is 3: s: FAC = 10; then 12 ÷; then s ×; stored. If race is
    13 or 14 and defTerrain is 2: the same with 13.
17. L = the byte UN+22. If side is 0: s: FAC = 10; then (7 + L) ÷; then s ×; stored. If side is
    1: the same with (13 − L).
18. If role is 1:
    1. if terrain is 7: s: FAC = 2; then s ÷; stored;
    2. if terrain is 8: s: FAC = 10; then 7 ÷; then s ×; stored;
    3. k = (1 if tileAtUnit is 19 or 20) + 2 × (1 if tileAtUnit is 21 or 22); if k is above 0:
       s: FAC = 10; then (3 + 2 × k) ÷; then s ×; stored;
    4. if type is 5 and (defTerrain is 9, or defTerrain is 14, 15, 16 or 18): s: FAC = 10; then 7
       ÷; then s ×; stored.
19. strength = s.

defTerrain is the last on-the-map defender's terrain for the attackers too (the "battle
terrain"), and tileAtUnit is the last unit on the map's tile.

**The orb** (L8987), for a dragon u:

1. strength = 0. r = a new draw times 100, stored. If r is above 30 + 5 × quality: done (not
   turned away; strength stays 0 and step 3 of u's strength goes on).
2. If text is 1: strength = 1; `say` with `TURNED AWAY BY DRAGON ORB!!`; with a screen,
   `call(3549)`; row 21, column 1; print the unit's name; row 22, column 1; print `TURNED AWAY BY
   DRAGON ORB!!` and end the line; then two pauses. Done.
3. Text 0 (the battle display): n = the byte UN+14+role; for each i from 0 to n − 1 (at least
   once): if the byte NA+260+30 × role+i is u, the byte NA+500+i is set to 15 (no 30 × role in
   this address: an attacking dragon's marks land among the defenders'). Then the fix `orb` is
   asked: on, strength = 1; off, strength stays 0 (the original's: the dragon fights at full
   strength).

### 5. The battle's losses (L6CDD–L70AD)

1. The fix `attacker-losses` is asked. diff = attTroops − defBig (off) or attTroops − attBig (on).
   size: FAC = 3; then diff ÷; then attTroops −; stored.
2. **minimal** = the number of these that hold (each test made, in this order; whole numbers):
   1. |defDragons − defTroops| below 10, defDragons above 0, and the byte UN+10 or the byte UN+12
      is 0;
   2. |attDragons − attTroops| below 10, attDragons above 0, and UN+11 or UN+13 is 0;
   3. |defFleets − defTroops| below 20, defFleets above 0 and attFliers 0;
   4. |attFleets − attTroops| below 20, attFleets above 0 and defFliers 0;
   5. |defFliers − defTroops| below 10, defFliers above 0, attFliers 0 and UN+12 is 0;
   6. |attFliers − attTroops| below 10, attFliers above 0, defFliers 0 and UN+13 is 0.
3. roll: FAC = `ctx.rnd()`; then 10 ×; then 20 +; INT; stored.
4. extra = 30 + 15 × attDragons. base: FAC = 1 if attDragons is above 0, else 0; then extra ×;
   then size +; stored.
5. **attLoss**: FAC = 100; then roll ÷; then base ×; INT; stored.
6. p = 3 × the byte UN+12 + the byte UN+13. pct = 100 + 50 × (p is 8) − 60 × (p is 4) − 70 × (p is
   2 or 6) − 80 × (p is 1) − 90 × (p is 3) − 95 × (p is 0) (each test 1 or 0; the posture table in
   Part 1). If minimal is above 0: pct = 1.
7. attLoss: FAC = winter; then 100 ×; then 100 +; then pct ÷; then attLoss ×; stored (no INT).
8. attLoss: FAC = 10; then eventScale ÷; then attLoss ×; INT; stored.
9. b: FAC = 150; then odds ÷; then attLoss ×; INT; stored. The fix `dragon-losses` is asked.
   **defLoss** = b + 2 × defDragons × (1 if g is below 99, else 0), with g = 0 (off: the original
   tests defLoss before setting it, and it is 0) or b (on).
10. near: FAC = 10; then defTroops −; stored (defTroops − 10). If defLoss is near or more (the
    defender destroyed):
    1. quarter: FAC = 4; then defTroops ÷; stored;
    2. r = `ctx.rnd()`; attLoss: FAC = 5; then defTroops ÷; then r ×; then quarter +; INT; stored;
    3. defLoss = defTroops.
11. Else (and only then): r = `ctx.rnd()`; attLoss: FAC = 10; then attLoss ÷; then r ×; then
    attLoss +; INT; stored. Then r = `ctx.rnd()`, a new draw; defLoss likewise with defLoss.

### 6. Spreading the losses (L70AD–L71A4)

1. **For the defenders:** side = 1 − side (the defender); **sideLoss** = defLoss, **sideTroops** =
   defTroops, **sideUnits** = defUnits; defRetreats = 0, attRetreats = 0; **ownDragons** =
   defDragons, **enemyDragons** = attDragons, **dragonsLost** = 0; role = 0; **enemyLances** =
   attLances; **leadersLost** = 0; **enemyTroops** = attTroops. For each defender i (at least
   once): **index** = i; u = TU+252+i; **u's losses** (below).
2. **For the attackers:** side = 1 − side; sideLoss = attLoss, sideUnits = attUnits, sideTroops =
   attTroops; ownDragons = attDragons, enemyDragons = defDragons, dragonsLost = 0; role = 1;
   enemyLances = defLances; leadersLost = 0; enemyTroops = defTroops. For each attacker i: index =
   i; u = TU+299+i; u's losses.

These values stay as the attackers' loop leaves them (as they stand, never reset) for step 8's units with nowhere to go
(which set some of them again).

**u's losses** (L782F):

1. slot = array 7 of u; read all u's fields (with the current side). If troops is 0: done (no
   draw, no write, nothing recorded).
2. **before** = troops. loss: FAC = sideTroops; then troops ÷; then sideLoss ×; INT; stored.
   **wiped** = 1 if sideLoss is sideTroops or more, else 0.
3. **A citadel** (type 6): loss = 0; record the loss (below); done.
4. **A fleet** (type 2):
   1. fl, dr, own = attFliers, attDragons, defFleets for role 0; defFliers, defDragons,
      attFleets for role 1. own = own + 1 if own is 0.
   2. t: FAC = 175; then fl ÷; stored. n: FAC = 3; then dr ÷; then t +; stored.
   3. If n is above 2 (and only then): r = `ctx.rnd()`; n: FAC = 2; then n −; then r ×; then 3 +;
      stored.
   4. cap = 1 + 4 × the byte UN+12 + 3 × the byte UN+13. If UN+13 is 0: cap: FAC = 2; then cap ÷;
      stored. If n is above cap: n = cap.
   5. t3: FAC = own; then troops ÷; then n ×; stored. loss: FAC = `ctx.rnd()`; then 2 ×; then t3
      +; INT; stored.
5. **Any other unit:**
   1. t: FAC = `ctx.rnd()`; then 3 ×; stored. t: FAC = 1 if enemyTroops is above 100, else 0; then
      t ×; then 1 +; stored.
   2. loss: FAC = 100; then (130 − 10 × quality) ÷; then loss ×; then t +; INT; stored.
   3. **saved** = 1 if doomed is 0 and leadersLost is above 0, else 0.
   4. If item is above 9 (armour, items 10–14): f = 7 + side − 2 × (1 if side is 0 and
      enemyDragons is above 0); loss: FAC = 10; then f ÷; then loss ×; then 1 +; INT; stored.
6. The cursor on (x, y).
7. **A leader or wizard** (type 7 or 9): r = a new draw times 100, stored. h: FAC = 2; then
   quality ÷; stored; h: FAC = wiped; then 10 ×; then h −; stored; limit: FAC = doomed; then 100
   ×; then h −; then (87 + type) +; stored. If saved is 1 or r is below limit: loss = 0.
8. If type is 7 or 9 and loss is above 0: leadersLost + 1.
9. If wiped is 1 and type is not 2: sideLoss = sideTroops × 5; and if loss is above 0, loss =
   troops.
10. **A dragon** (type 5): **the dragon's losses** (below). **Any other type but 7 and 9**: if
    wiped is 0 and the byte UN+12+role is 0 (the unit's side retreats; fleets included): loss: FAC
    = 100; then (120 − 2 × quality − 50 × (1 if type is 1)) ÷; then loss ×; INT; stored; and
    fatigue + 2.
11. fatigue + 4; if fatigue is above 24, fatigue = 24.
12. **Experience:** up = 0. r = `ctx.rnd()`; v: FAC = 6; then turn ÷; then 98 +; then r ×; stored.
    If v is above 94, quality is below 7 and type is 0, 1, 7 or 8: quality + 1, up = 1.
13. troops = troops − loss. If troops is below 1 + 19 × (1 if type is 0, 1, 3, 4 or 8): troops =
    0, and loss = before.
14. If text is 1: `say` with `NO LOSSES` (loss 0) or `LOST ` followed by the loss's digits; then
    the loss line.
15. If text is 1, troops is above 0 and up is 1: `say` with `UNIT'S QUALITY INCREASED!!`; with a
    screen, row 22, column 1; print `UNIT'S QUALITY INCREASED!!` and end the line.
16. The byte array 5 of u is set to ordinal + 10 × fatigue.
17. If troops is 0: **eliminating u** (below).
18. Writing u's troops (with the troops, item and quality held now: an eliminated unit's a1 gets
    its item and quality back, over the elimination's 0).
19. The pause.
20. **Recording the loss** (L7ECC): a = NA+320+60 × role+2 × index; w = loss + the word at a; the
    byte a is set to INT(w ÷ 256), then a + 1 to w − 256 × INT(w ÷ 256). (Added to what is there:
    step 1.4 cleared the words; a unit with nowhere to retreat adds its second loss to its first.)

**The dragon's losses** (L7B54), for a dragon u:

1. a: FAC = `ctx.rnd()`; then 200 ×; stored.
2. risk = 15 × (1 if dragonsLost is above 3) + 20 × (1 if enemyLances is above 0) + 10 × (1 if
   sideTroops is below 50). If the byte UN+20+side is 1: risk: FAC = 3; then 2 ÷; then risk ×;
   stored.
3. loss = 0.
4. If role is 1, enemyLances is 0, defDragons is 0, and attBig is above 400 or dragonsLost is
   above 0 or defTroops is below 50: done (safe: loss 0, dragonsLost unchanged, no more draws).
5. If defDragons and attDragons are both above 0: share: FAC = attDragons; then defDragons +; then
   ownDragons ÷; then 200 ×; stored; loss = 1 if a is above share, else 0.
6. If role is 1, dragonsLost is above 0 and defLoss is defTroops or more: done (loss as step 5
   left it; dragonsLost unchanged; no more draws).
7. exposed = wiped is 1, or enemyLances is above 0, or the byte UN+10+role is 1. r = a new draw
   times 100, stored (**drawn whether or not exposed**). lim: FAC = risk; then 95 −; stored. If
   exposed and r is above lim: loss = 1.
8. dragonsLost + loss.

Then u's losses goes on at its step 11 (a dragon has no retreat reduction).

**Eliminating u** (L7FE9), with the fields held then:

1. If x is 255 or slot is 255 (a carried unit, or one off the map): **the transport's flag**
   (below), then **clearing u**; done.
2. Else: (ux, uy) = the bytes UD + 4 × (slot + 180 × owner) and the next (read before the
   removal); `removeUnit(owner, slot)` (with `ctx.state` and `ctx.tables`); with a screen,
   `poke(235, slot)`, `poke(8, x)`, `poke(9, y)`, `poke(251, owner)`, then the map display's
   `changedSquare(ux, uy)`.
3. Clearing u.
4. The byte SL + slot + 180 × owner is set to 255 (SL = $D9F6); then array 7 of u to 255.
5. If carrying is 1 and type is 3, 4 or 6 (a carrying pegasus, griffon or citadel; and only
   then): for each i from 0 to 29, v = the byte NA+560+i+30 × role; if v is u: read all v's
   fields (slot = array 7 of v first), loss = v's troops, the loss line (the unit's name is v's:
   v is the unit then, with its fields and the byte TU+165+v), clearing v (v's arrays). After the
   loop u is the unit again, but its fields are not read again: they keep the last v's values, so
   step 18 of u's losses then writes that v's troops, item and quality into u's arrays 0 and 1.
   (u is never in its own side's cargo list in play, so nothing of this happens: a carrying
   unit's cargo is not touched.)

**Clearing u** (L80FA): the byte array 3 of u is set to nation + 32 × patrol (its carrying bit
cleared), array 8 of u to 63, array 0 of u to 0, array 1 of u to 0. If text is 1: `say` with
`UNIT ELIMINATED!!`; with a screen, row 23, column 1; `inverse()`; print `UNIT ELIMINATED!!` and
end the line (no `normal()`). If type is 7 (a leader): the byte TU+289+u is set to (its value
modulo 10) + 60.

**The transport's flag** (L819F): only if carrying is 1 (else nothing). t = array 8 of u (its
transport); found = 0; for i from 0 to 29: if the byte NA+560+i+30 × role is t and is not u,
found = 1 and stop. Then read t's carrying, patrol and nation (and its fort and race), and the
byte array 3 of t is set to nation + (128 × found + 32 × patrol): t's carrying bit is cleared
(found is 0 in play, t being no cargo itself). u is the unit again, but **nation, patrol,
carrying, fort and race keep t's values**: clearing u then writes t's nation and patrol into u's
array 3.

### 7. Who retreats (L71AA–L7345)

1. c = 0, a = 0. For each defender i (at least once): read u's troops and type (u = TU+252+i); c +
   1 if type is 7 or 9; a + 1 if troops is above 0. If c equals a and the byte UN+13 is above 0:
   defRetreats = 1. (c counts every leader and wizard, lost or not; a every unit left.)
2. (x, y) = (defX, defY); a terrain lookup of (x, y); **defSquareTerrain** = terrain; **defFortified**
   = 1 if fortified, else 0 (not the unit field fort).
3. If the byte UN+12 is 0 or defLoss is defTroops or more: defRetreats = 1.
4. If the byte UN+13 is 0: attRetreats = 1; on to step 7.
5. Unless defLoss is below defTroops and defFortified is 1 (and only then): the fix `retreat` is asked;
   h: FAC = 9; then defTroops ÷; stored; r = a new draw times 100, stored (**drawn whatever h
   gives**); share: FAC = defTroops; then defLoss ÷; then 160 ×; stored. If defLoss is above h
   and r is above share (off) or below share (on): defRetreats = 1, and on to step 7. (This step
   is made whether or not defRetreats is already 1.)
6. If defRetreats is 0 and defFortified is 0 (and only then): half: FAC = 2; then attTroops ÷; stored;
   third: FAC = 3; then attTroops ÷; stored; r = a new draw times 100, stored (drawn always here).
   If attLoss is above half, or attLoss is above third and r is above 70: attRetreats = 1.
7. fortX = 255, fortY = 255 (only ever read by an advance of the defenders, which never happens).

### 8. Retreats, the advance and attack again (L7348–L7594, L5ADC)

1. If defRetreats + attRetreats is 0: the byte UN+29 is set to 0; on to step 9.
2. If defRetreats is 1:
   1. role = 0; for each defender i (at least once): index = i; u = TU+252+i; **u retreats**
      (below).
   2. If attRetreats is 1: on to 8.3. Else:
   3. If the byte TU+2 is 0 (no ADVANCE): UN+29 is set to 0; on to step 9.
   4. m = 0; for each attacker i: read u's fort and race (u = TU+299+i); m + 1 if race is 9 or
      12.
   5. t = defSquareTerrain. If t is 3 and m is 0, or t is 7, or t is above 18: on to step 9
      (**UN+29 is left as it is**).
   6. role = 1; for each attacker i: index = i; u = TU+299+i; **u advances** (below).
   7. If the byte UN+29 is above 0: UN+29 is set to 0; on to step 9 (no attack again after an
      attack again).
   8. chance = 20 × the byte UN+13 − 10 × the byte UN+12 + 100 × (1 if attTroops + 6 × attDragons
      is above 10 × defTroops). side = the byte TU+1. r = a new draw times 100, stored (**drawn
      whether or not anyone advanced**). If advanced is above 0 and r is below chance + 30 × (1 if
      defLoss is defTroops or more): **attack again** (step 8.9). On to step 9.
3. **The attackers retreat** (from 1 with defRetreats 0, or 2.2): role = 1; for each attacker i:
   index = i; u = TU+299+i; u retreats. The byte UN+29 is set to 0. On to step 9.

UN+29 is 0 when the phase starts (J sets it). So after a battle it is 1 only after an attack again,
or when it was 1 and step 2.5 left it.

**u retreats** (L7597), for role and index as set:

1. slot = array 7 of u. If slot is 255: done (eliminated).
2. Read u's type and owner; side = owner; read all u's fields (with that side). If x is 255:
   done. If troops is 0: eliminating u; done.
3. If role is 1: a terrain lookup of (x, y); if terrain is 14 to 18: fortX, fortY = x, y.
4. **The scores**, for d = 1 to 8 in order: score = 0; the neighbour in direction d of (x, y) as
   (nx, ny). If it is on the map: list the square (nx, ny); unless n is above 0 and the square's
   side is not side: score = 100 + 5 × (1 if n is above 0); sideUnits = 1; slot = 255; enemies =
   counting around (nx, ny) for side (0 when none found); side = 1 − side; friends = counting
   around (nx, ny) for side (that is, side's own units); slot = array 7 of u; side = 1 − side
   again; score = score + (2 × friends − enemies); if score is below 0, score = 1; if above 255,
   255. Then the byte TU+281+d is set to score (0 off the map or by an enemy's square). (The
   score is kept in sideTroops: it is overwritten here.)
5. With a screen: `work(1800000)` (no label).
6. tries = 0; **choosing a square** (below).

**Choosing a square** (L824D): repeat:

1. tries + 1; if tries is above 8: **nowhere to go** (below); done.
2. best = 0; for d = 1 to 8: if the byte TU+281+d is above best: dir = d, best = that byte (the
   first of equal scores wins).
3. If best is 0: tries = 9; nowhere to go; done.
4. The neighbour in direction dir of (x, y) as (nx, ny). If off the map: repeat from 1 (its score
   is not cleared; off-map squares score 0, so this never happens).
5. The byte TU+281+dir is set to 0. **Entering (nx, ny)** (below): if it succeeds, done; else
   repeat from 1.

**Nowhere to go** (L82FE): if role is 1 and attRetreats is 0 (an advancing unit): done, the unit
stays. Else the unit is destroyed in place: dragonsLost = 5; sideUnits = defUnits; ownDragons =
defDragons; enemyDragons = attDragons; enemyLances = attLances (the defenders' values, for an
attacker too); sideTroops = troops; sideLoss = INT(troops ÷ 3) + 70 × (1 if troops is below 60);
doomed = 1; then **u's losses** (step 6) with role, side (the owner) and index as they are.
Every other value (enemyTroops, leadersLost, wiped, saved and the rest) is as it stands, whoever
changed it last: step 6.2, or an earlier unit with nowhere to go (its leadersLost + 1, its sideLoss
× 5); nothing is reset between them. So its draws are those of u's losses,
its loss is added to its word (recording), and from now on every leader or wizard is lost (limit
below 0).

**u advances** (L773F), for role 1 and index as set:

1. slot = array 7 of u. If slot is 255: done.
2. Read u's type and owner; side = owner; read all u's fields. If x is 255: done. If troops is 0:
   eliminating u; done.
3. A terrain lookup of (x, y). If fortified: done (a unit in a fortified square stays).
4. (tx, ty) = (defX, defY) (fortX, fortY for role 0, never). If tx or ty is 255: done.
5. dx = |x − tx|, dy = |y − ty|, m = the larger. If m is above 1: done. Else dir (L609A), with
   down = 1 if ty is above y, else 0, and **diagonal** = 2 + 2 × down when tx is above x, else
   8 − 2 × down:
   - **m is 1** (L602B): if dx is 0, dir = 1 + 4 × down; else if dy is 0, dir = 3 + 4 × (1 if tx
     is below x); else dir = diagonal;
   - **m is 0** (the unit already on the defenders' square: a carried attacker whose old slot now
     holds a unit there; L60AE): if dy is above 2 × dx, dir = 1 + 4 × down; else if dx is above 2 ×
     dy, dir = 3 + 4 × (1 if tx is below x); else dir = diagonal. With dx and dy 0 neither test
     holds and down is 0, so dir is 8 (north-west).
6. tries = 8. The neighbour in direction dir of (x, y) as (nx, ny); if off the map: done.
7. Entering (nx, ny); if it fails, choosing a square (whose first step finds tries 9, above 8:
   nowhere to go, and the advancing unit stays).

**Entering (nx, ny)** (L6366), for u with the fields held, side, role and dir:

1. A terrain lookup of (x, y): **from** = terrain (kept in defTerrain, over step 4's value). A
   terrain lookup of (nx, ny): t = terrain (and tile is the destination's).
2. class = 2 × (type is 2) + (type is 3, 4, 5 or 6) + 3 × (type is 9): fleets 2, fliers and
   citadels 1, wizards 3, the rest 0.
3. List the square (nx, ny). fleetsThere = 0.
4. If n is above 0, and the square's side is not side or n is above 9: fails.
5. **Stacking** (L6120): read u's type and owner; bigThere = 1 if type is below 2 or is 8, flyThere = 1 if
   type is 3, 4 or 5, fleetsThere = 0, over = 0. If n is above 0, and only then:
   1. for each entry i from 0 to n − 1: slot = the byte UN+i; v = the byte SL + slot + 180 × (the
      square's side); read v's type and owner; if v is u, skip it; else bigThere + (1 if type is below 2
      or 8), flyThere + (1 if type is 3, 4 or 5), fleetsThere + (1 if type is 2);
   2. over = (1 if bigThere is above 2 + (1 if t is 18 or 9)) + (1 if flyThere is above 2);
   3. read u's type and owner again; slot = array 7 of u.

   Then, whatever n: water = 1 if t is 7, or t is 9 to 12, or tile is below 21.
6. If over is 1: fails. (**Over 2**, both too many, **passes**.)
7. If type is 2 and water is 0: fails.
8. If class is not 2 and t is 10, 11 or 12: fails.
9. If class is 0 and either (fleetsThere is 0 and t is 7) or t is above 18: fails.
10. **The country** of (nx, ny) (L62A4, the country map run-length coded by column):
    1. o = the byte at address $E42F + nx (the column's start offset, one byte);
    2. p = $E23B + o + 255 × (1 if nx is above 39) (an address; the 255 is added to the address,
       outside the byte read);
    3. h = 0; then repeat: b = the byte at address p; then p = p + 1; hi = INT(b ÷ 32), lo = b −
       32 × hi; h = 1 + (h + hi) + 15 × (1 if lo is 30); if lo is 31, the country is 27 (none) and
       stop; else if ny is h or more, repeat (reading the next byte); else stop with the country
       lo, or 27 when lo is 30. If the country is not 27:
    status = INT((the byte TU+607+country) ÷ 50); read u's carrying, patrol and nation (and fort
    and race) again; if status is 2 and (type is not 2 or t is not 10): fails.
11. If t is 20 and class is not 3: fails.
12. If t is 3, class is 0 and u's nation is not 0, 5, 6, 21 or 24: fails.
13. If from is 15 and t is neither 5 nor 6, or from is 5 and t is neither 15 nor 6: fails.
14. If type is 6 and t is 5, 6 or 15: fails.
15. If t is 15 and from is neither 5 nor 6, or t is 5 and from is neither 15 nor 6: fails.
16. **The move**: `moveOneSquare(side, slot, dir − 1)` (with `ctx.state` and `ctx.tables`); with a
    screen, `poke(8, x)`, `poke(9, y)`, `poke(235, slot)`, `poke(804, 1)`, `poke(800, side)`,
    `poke(799, dir − 1)`, then the map display's `movedUnit(x, y)`, then `work(310000)` (no
    label). Then read u's fort and race; the byte array 4 of u is set to race (the fort level
    cleared); advanced + role. Succeeds.

Each refusal ends the try at once; the tests after it are not made (so a refused square makes no
country lookup, for one).

**Attack again** (L5ADC), with side the attacker:

1. (x, y) = (defX, defY). For d = 1 to 8: the neighbour as (nx, ny); off the map, next; list the
   square (nx, ny); if n is above 0 and the square's side is not side: found, and stop the loop.
2. Not found: done (nothing written).
3. For each attacker i (at least once): index = i; u = TU+299+i; read u's onPatrol and OP; slot =
   array 7 of u; u's (x, y) (with side); if x is below 255 and slot is below 255: the byte array 2
   of u is set to OP (moved and patrol cleared), then array 8 of u to nx, then array 9 of u to ny.
4. k = the byte UN+29; UN+29 is set to k + (1 if k is below 10). (k is 0 here: 1.)
5. If text is 0: done. Else, in this order:
   1. `say` with `ATTACKING FORCES MAY ATTACK AGAIN!!`;
   2. with a screen only: `call(3549)`, `inverse()`; row 22, column 2; print `ATTACKING FORCES MAY
      ATTACK AGAIN!!` and end the line;
   3. msg = 1, **with or without a screen** (so headless too, with text 1, UN+5 ends 1);
   4. the pause; then, with a screen only, `call(3549)`.

### 9. The results (L8ACF–L8BBC)

**Text 1: the losses screens** (L7F84, L5411):

1. A clear frame.
2. For the defenders, then the attackers: side = 1 − the byte TU+1 (the defenders) or the byte
   TU+1; count = defCount or attCount; list = TU+252 or TU+299; words = NA+320 or NA+380.
   1. **The heading** (L5327), with a screen: row 3, column 3; `inverse()`; print word side; print
      ` COMBAT UNITS:` and end the line; `normal()`.
   2. For i from 0 to count − 1 (at least once):
      1. u = the byte list + i; slot = array 7 of u; read all u's fields (with side); loss = the
         word at words + 2 × i.
      2. With a screen: row 5 + i (or 5 + i − 16 when i is above 15), column 3; print the unit's
         name; print ` `; then: loss 0, print `NO LOSSES`; else troops above 0, print `LOST `,
         `num(loss)`, print two spaces; else `inverse()`, print `ELIM`, `normal()`. (No line
         ended.)
      3. If i is 15 or i is count − 1: with a screen, row 22, column 3; print `PRESS <SPACE> TO
         CONTINUE` and end the line; then **the wait** (below); then a clear frame.
      4. If i is 15 and count is above 16: the heading again.
3. On to step 10.

With a count of 0 the one pass (i = 0) shows entry 0 but no wait (0 is neither 15 nor −1). With
more than 16 units the second screen holds entries 16–31; past 32 (unreachable in play) the rows
run on (row 5 + i − 16, passed to `vtab` as it is) with no wait until the last entry.

**The wait** (L51C6, L5520): one poll (`pollRnd`), then yield `{ kind: 'space', screen:
'losses' }` (no `side`; a new object each time). Key 32: the wait ends. Any other key: the poll
and the same wait again, nothing drawn.

**Text 0: for the battle display** (L8AE2–L8BDF):

1. The bytes UN+3 = defX, UN+4 = defY, UN+2 = gnome, in that order.
2. A terrain lookup of (defX, defY): t = terrain. side = the byte TU+1. If t is 6 and
   lastAttTerrain is 5 or 15: t = 5.
3. code = the letter at position side + 2 × t (from 0) of
   `AABBCCDDEEFFGHAABBIJAAAAAAOOKLPQMNAAKLRRAA`, less 65 (A is 0): by terrain t, for side 0 / 1:

   | t | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20 |
   |---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
   | code | 0/0 | 1/1 | 2/2 | 3/3 | 4/4 | 5/5 | 6/7 | 0/0 | 1/1 | 8/9 | 0/0 | 0/0 | 0/0 | 14/14 | 10/11 | 15/16 | 12/13 | 0/0 | 10/11 | 17/17 | 0/0 |

4. The byte UN is set to t, then UN+1 to code (the battle map MAP<code> the loader recalls).
5. The bytes UD+1360 … UD+1599 ($ED08 … $EDF7) are set to 255, in that order.

### 10. The end (L8BE2)

1. The byte UN+18 is set to defRetreats, UN+19 to attRetreats, UN+5 to msg.
2. With a screen: `mark(0x8be2)`, `home()`, `call(3528)`.
3. Return 6 (text 1) or 9 (text 0).

## Headless

Without a screen H does all of the above but the screen actions and the pauses (`delay` and
`work`). In place of the boxes it writes $FCA7 with `drawBox`: 39 for each clear frame (the
losses screens' first, and one after each wait). Everything else is the same: the DATA read, the
state writes, the draws and polls, the calls to the map routines and `tileCode`, the `say` calls
(text 1), the waits (the same, in the same order) and the return.

## Calls to the foundations

`unitsInSquare`, `searchUnits`, `removeUnit` and `moveOneSquare` from `mapRoutines`
(`src/rules/map/routines.ts`, with `ctx.state` and `ctx.tables`), `tileCode` (`context.ts`), and,
with a screen, the map display through `call` (3534 the centring, 3492 the cursor) and its
`changedSquare` and `movedUnit`. In order, in their places above:

1. Step 1.7 (text 1, with a screen): `call(3534)`, then `call(3492)` twice.
2. Step 4: `tileCode` of each listed unit's square with an x below 255 (the defenders', then the
   attackers'), in list order.
3. Step 6, for each unit with troops but a citadel (and step 8's units with nowhere to go): with
   text 1 and a screen and x below 255, `call(3492)` (a citadel makes no call at all); for each
   unit eliminated on the map, `removeUnit(owner, slot)`, then with a screen `changedSquare(ux,
   uy)` (a unit eliminated off the map, and the transport's flag, make no call).
4. Step 7.2: `tileCode(defX, defY)`.
5. Step 8: each retreating or advancing unit with troops 0 and a slot (step 2 of "u retreats"
   and of "u advances") is eliminated, with the calls of 3, and nothing more for it. For each
   other retreating unit: with role 1, `tileCode` of its square; for each neighbour on
   the map, `unitsInSquare(nx, ny)`, then (unless an enemy's) `searchUnits` twice (the enemy's
   units, then its own side's); then for each square tried, `tileCode` of its own square, then of
   the square tried, then `unitsInSquare` of the square tried, and on success `moveOneSquare`,
   then with a screen `movedUnit(x, y)`; or, with nowhere to go, step 6's calls for it. For each
   advancing unit: `tileCode` of its square, then for its square tried as above. For attack
   again: `unitsInSquare` of each neighbour on the map of the defenders' square until one of the
   enemy's.
6. Step 9 (text 0): `tileCode(defX, defY)`.

H uses `unitsInSquare`'s list (each entry's slot and the first entry's side) and the length of
`searchUnits`'s list only. It makes no pages object (it reads no result page), writes nothing for
the routines into main memory (no POKE of $08, $09 or page 3 around them), and calls no other
routine.

## The draws

Every draw is `ctx.rnd()`, the same with or without a screen; the polls are `pollRnd(ctx)` (one
draw in the classic game, none in comparison mode). H calls no `rndKey`. In order:

1. Gnome technology (step 3): one draw, only when gnome is above 0.
2. The strengths (step 4): one draw for each dragon (type 5) in the lists, defenders first, in list
   order, only when defOrbs + attOrbs is above 0.
3. The losses (step 5): the roll; then one draw when the defender is destroyed, else two (the
   attacker's, then the defender's).
4. Spreading (step 6), the defenders, then the attackers, in list order, for each unit with troops
   above 0 that is not a citadel:
   - a fleet: one draw when n is above 2, then one (the 2 × RND);
   - any other: one (the 3 × RND); then a leader or wizard one more; a dragon one (a), then one
     more unless it is safe (step 4 of the dragon's losses) or stops at step 6;
   - then every one of them (fleets too): the experience draw.
5. Who retreats (step 7): the defender's roll when the byte UN+13 is not 0 and not (defLoss below
   defTroops and the square fortified); then the attacker's roll when defRetreats is still 0, UN+13
   is not 0 and the square is not fortified.
6. Retreats and advances (step 8): for each unit with nowhere to go, the draws of its losses (as
   4); then the attack-again roll, only when reached (step 8.2.8).
7. The losses screens (step 9, text 1): one poll before each yield of a wait.

## The fixes

All five are in the rules group (`src/engine/fixes.ts`), asked with `fixed(ctx, id)`; with
`ctx.originalBugs` all are off.

- **`attacker-losses`** (step 5.1, once a battle): off, the attacker's loss starts from attTroops −
  (attTroops − defBig) ÷ 3, the defender's infantry, cavalry and Draconians (the original's
  V90A8); on, from attTroops − (attTroops − attBig) ÷ 3, the attacker's own.
- **`dig-in`** (step 4's u's strength, step 13, once for each defender that reaches it): off, s +
  (10 + 3 × fort) ÷ 10 (one to three points); on, s × (10 + 3 × fort) ÷ 10.
- **`dragon-losses`** (step 5.9, once a battle): off, the defender's loss always gets + 2 ×
  defDragons (the original tests the loss before working it out, so its 0 passes the test of being
  below 99); on, only when the loss just worked out (b) is below 99.
- **`orb`** (the orb's step 3, once for each dragon turned away with the battle display): off, its
  strength stays 0, so step 3 of u's strength carries on and the dragon fights at full strength;
  on, its strength is 1, as with the text results. Its figures are marked either way, and the
  draw is the same.
- **`retreat`** (step 7.5, once a battle when reached): off, the defender retreats when r is above
  share (the chance falls as its losses rise); on, when r is below share.

No stray reads.

## Pauses

With a screen only:

- **the pause** (`mark(0x8372)`, `normal()`, `delay(2000 + 500 × the byte UN+30)`), text 1 only:
  twice for gnome technology, twice for each dragon turned away, once after each unit's losses
  (step 6.19, also for a unit with nowhere to go), once for an attack again;
- `work(1800000)` once for each unit that scores its retreat squares (step 8's u retreats, step 4),
  whatever text is;
- `work(310000)` after each move (retreat or advance), whatever text is.

## Where the remake throws

- Without `ctx.files`, at the first resumption (above).
- **A division by 0** (the FAC's `?DIVISION BY ZERO ERROR`, where the original stops with the same
  error): step 4.7 when defStrength and attStrength are both 0 (every unit of both sides of
  quality 0, say, with no dragons, leaders, wizards or citadels); step 7.5 when defTroops is 0.
  Neither is known in play.
- A word of losses above 65,535, a list longer than its space past the bytes the state block
  holds, or a code letter past the table (a terrain above 20) would make a POKE of something other
  than a byte, which the state block refuses; none is reachable in play.

## What H leaves

**The state block:**

| Bytes | What | Read by |
|---|---|---|
| NA+320 … NA+379 | the defenders' losses, a word (high byte first) for each list entry, by index | H (its losses screens), I |
| NA+380 … NA+439 | the attackers' losses, likewise | H, I |
| UN+18, UN+19 | whether the defender and the attacker retreated (1 or 0), over F's bonuses | I (F sets them afresh) |
| UN+5 | 1 after an attack again with text 1 (with or without a screen), else 0: so always 0 with the display (text 0) | I (which then never shows its ATTACK AGAIN screen) |
| UN+29 | 1 after an attack again; 0 after most battles; as it was when step 8.2.5 stops | H, at its next battle |
| arrays 2, 8, 9 of the attackers given an attack again | OP alone (not moved, not on patrol), and the new target square | F |
| UN, UN+1, UN+2, UN+3, UN+4 | with the display: the battle terrain, the map's number, gnome, defX, defY | the loader (UN+1), I |
| UD+1360 … UD+1599 | with the display: 255 (the battle display's positions) | I |
| NA+500+i | 15 for a dragon turned away with the display (the orb, step 3) | I |
| UN+12 | 0 when the computer's fleets retreat (step 4.7) | I |

**The units:** troops, quality and item (arrays 0 and 1), fatigue (array 5), the fort level
(array 4, cleared by a move), the square (moves, removals), and for each eliminated unit: array 3
(its carrying bit cleared, or the transport's nation and patrol for a carried unit), array 8 = 63,
arrays 0 and 1 (0, then troops 0 with its item and quality written back), array 7 and its slot (SL)
= 255 for one on the map, and a leader's byte TU+289+u (its last digit + 60); a carried unit's
transport's carrying bit cleared.

**Scratch, also compared:** UN+0 … (the last squares listed: UN+0 to UN+n − 1 of each listing),
TU+282 … TU+289 (the last retreat's scores), $FCA7 (39 from the last clear frame headless, or the
box's with a screen). Read only: TU, TU+1, TU+2, TU+94 …, TU+165 …, TU+252 …, TU+299 …, TU+607 …,
TU+632, TU+633, TU+672 …, the map, the country map ($E23B …, $E42F …), UN+10 … UN+17, UN+20 …
UN+22, UN+28, UN+30, NA+260 …, NA+560 … NA+619, SL and UD.

**How long the lists can be.** No count is capped by H (nor by F: `docs/rules/combat-setup.md`,
"What F leaves"). Past the space the remake makes every read and write as written:

- the loss words, NA+320+60 × role+2 × index: a defenders' index of 30 or more lands among the
  attackers' words, an attackers' index of 30 or more past NA+439 (into NA+440 …, not cleared by
  step 1.4, which the losses screens then read back as they are);
- the losses screens' rows, past 32 entries (above);
- the listings' UN+i, as F's.

In play a listed square holds at most 11 units and a transport at most 10, and no game is known to
come near these limits.

**Main memory, with a screen:** the screen as last drawn (cleared by step 10.2's home and clear);
0, 44 and 45 from the last word or name printed (with the bytes the string print writes,
`screen.md`); 901–905 from the last box; with text 1, 3225, 801, 798, 837 and 843 (step 1.7); 792
and 793 (200) with text 0; $08, $09, 235, 251, 799, 800 and 804 from the last cursor, removal or
move; INVFLG normal.

## What H says

Only when text is 1, with or without a screen, in their places above: `GNOME TECHNOLOGY
SUCCESSFUL!!` or `GNOME TECHNOLOGY FAILED!!`; `TURNED AWAY BY DRAGON ORB!!`; `NO LOSSES` or `LOST
n` (n the loss's digits) for each unit's losses; `UNIT'S QUALITY INCREASED!!`; `UNIT ELIMINATED!!`;
`ATTACKING FORCES MAY ATTACK AGAIN!!`. Each `say` comes before the screen actions of its step.

## The waits, in order

Only with text 1: the losses screens' waits, `{ kind: 'space', screen: 'losses' }` (no `side`,
`unit`, `at`, `animate`, `prompt` or `playOn`), each preceded by one poll: one for the defenders
(two with more than 16 of them), then one for the attackers (likewise). With text 0 H yields no
wait.

## FAC cases

Each checked with `fac.ts`; plain JavaScript arithmetic, written as the formula reads, gives the
other answer.

| Formula | Input | FAC | JavaScript |
|---|---|---|---|
| side strength (4.2) | defStrength 5, defBonus 20 | 5 | 6 |
| odds (4.7) | attStrength 6, defStrength 5 | 119 | 120 |
| a unit's strength (4, step 7) | s 1, fatigue 1 | 0.9599999999627471 | 0.96 |
| dig-in off (4, step 13) | s 100, fort 1 | 101.30000001192093 | 101.3 |
| the attacker's loss (5.5) | base 10, roll 20 | 1 | 2 |
| the event scale (5.8) | attLoss 10, eventScale 7 | 6 | 7 |
| the defender's loss (5.9) | attLoss 3, odds 100 | 1 | 2 |
| a unit's share (6, step 2) | sideLoss 3, troops 2, sideTroops 6 | 0 | 1 |
| a fleet's n (6, step 4.2) | fl 0, dr 1 | 0.33333333337213844 | 0.3333333333333333 |
| armour (6, step 5.4) | loss 10, f 7 | 7 | 8 |
| a retreating unit (6, step 10) | loss 10, quality 0, not cavalry | 11 | 12 |
| experience (6, step 12) | turn 1, the draw 4112668175 × 2⁻³² | v 94 (not above 94) | 94.00000000… (above) |
| the dragon's risk (dragon's losses, 2 and 7) | risk 20, a computer side | risk 13.33333333209157, lim 81.66666665673256 | 13.333333333333332, 81.66666666666667 |
| the defender's retreat (7.5) | defLoss 2, defTroops 10, the draw 1374389535 × 2⁻³² | r 32, share 32: not above | 32.0000000065 above 32 |

The sizes in 5.1 (a third of a whole number) and the other steps' tests of whole numbers come out
the same either way.

## Where the remake differs from the original

- The disk prompt before I is left out; the pause's count, and its `work` points, which are
  measured times; the variables and DRAW.F's working bytes are not in main memory.
- The original's POKEs of $08 and $09 around listing a square and each terrain lookup, and of
  page 3 around the unit search; its reading of the result pages; and its POKE 9 before the
  return.
- Not differences: the original's key loop clears the keyboard strobe (the UI's business); its
  comparisons of a stored value with the FAC (the dragons' duel, the retreat tests, experience)
  come to the same as comparing with the stored value, as the remake does (as
  `docs/rules/combat-setup.md` says for F).

# Part 3: The model

The combat model is a land battle as H resolves it, with F's side bonuses, worked out from plain
units: no context, no state block, no map, no screen. The site's combat page and the computer
Whitestone (`src/ai/`) use it. It is `CombatModel` in `src/model/types.ts`: six functions,
`isFortified`, `terrainBonus`, `sideBonus`, `strengthSteps`, `resolve` and `postureLossPercent`,
whose types (`CombatUnit`, `Battle`, `StrengthBattle`, `BattleResult`, `UnitResult`,
`StrengthStep`, `UnitType`, `Terrain`, `Race`, `Item`) are in that file. It imports only that file
and the FAC (`src/engine/applesoft/fac.ts`); `docs/rules/reading.md`, "What a module may use",
allows both.

The file is `src/rules/combat/model.ts`. It exports each of the six functions by its own name
(a named export each), with `CombatModel`'s signatures, and re-exports `types.ts`'s types and
constants, so that an importer needs only this file. It keeps no state between calls: each call
depends on its arguments alone (and `resolve` on its `rnd`).

**What this part describes** is the model as `src/rules/combat/model.ts` computes it: every
result and every draw, in order. Where the model and H differ ("Where the model is not H",
below), this part gives the model's behaviour. Pointers such as "H 4, step 7" are to Part 2:
section 4 ("The strengths and the odds"), step 7 of its list; "u's strength, step 7" is step 7 of
"u's strength" in that section.

## Terms

- **The battle** b is a `Battle`; its units are `CombatUnit`s. The **defenders** are b's
  `defenders`, the **attackers** b's `attackers`, each in list order. The attacking side is b's
  `attacker`; the defending side is 1 − that. A **role** is 0 for a defender, 1 for an attacker,
  as in H.
- **The battle terrain** is b's `terrain`: the defenders' square. It stands for H's defTerrain
  (the last defender's terrain) and defSquareTerrain alike, and for each defender's own terrain.
- **An attacker's own square**: its `terrain` (H's terrain, as the unit's lookup leaves it) and its
  `tile` (H's tileAtUnit). A defender's `terrain` and `tile` are never read.
- **A missing field** takes its default ("The defaults", below) wherever it is read.
- **FAC recipes** are written as in Part 2 (Terms, "A FAC recipe"): "FAC = v; then L op" is
  `fac(v)` and then each step's method with its left operand L; "stored" is `st()`. **"A new draw
  times 100, stored"**: FAC = one call of `resolve`'s `rnd`; then 100 ×; stored. Every draw goes
  into the FAC as it is (as an operand or as the start of a chain), so a draw must be an Applesoft
  number (`fac.ts`, `pack`: a whole multiple of 2⁻³² below 1, as the game's and the site's draws
  are); anything else makes the FAC throw where the draw is used.
- **Plain arithmetic** is ordinary JavaScript arithmetic on numbers. The model uses it only for
  sums, differences and products of whole numbers, and for comparisons of whole numbers, where it
  is exact; every other formula is a FAC recipe ("FAC cases", below, lists them all).
- **Lists** may be empty. The model then makes no pass over that list at all (unlike H, whose
  compiled loops take entry 0 of a list of 0: Part 2, Terms, "The lists").
- **Every unit field is used as given**: none is masked, clamped or checked against the ranges
  `types.ts` notes (a fatigue of 30 is not capped before the strength, an op is not taken modulo
  64, an item above 14 is not taken as none, a rating is not taken modulo 10), and none changes
  between steps but where a step says. There is no exception.

**H's names and bytes, and the model's inputs.** Where Part 3 follows a step of Part 2 "with H's
values", each name or byte of H's is the model's value in this table, read nowhere else:

| In Part 2 (H) | In the model |
|---|---|
| defUnits, defTroops, defBig, **defDragons**, defLances, defFliers, defFleets, defOrbs (H 2's totals) | D.units, D.troops, D.big, **D.dragons**, D.lances, D.fliers, D.fleets, D.orbs: the totals of b's `defenders` |
| attUnits, attTroops, … **attDragons**, … attOrbs | A.units, A.troops, … **A.dragons**, … A.orbs: the totals of b's `attackers` |
| gnome (the count, H 2) | the gnome count of both lists |
| UN+10, UN+11 (the dragon orders) | b's `defDragons`, b's `attDragons` |
| UN+12 (the defender's order) | defOrder: b's `defOrder`, or 0 after the fleets' rule (`resolve`, step 4), from that rule on |
| UN+13 (the attacker's order) | attOrder: b's `attOrder` |
| UN+18, UN+19 as F leaves them (the bonuses) | defBonus, attBonus (`resolve`, step 2) |
| UN+20+side, UN+21−side (a side is the computer's) | b's `computer`, at that side's index |
| UN+22 (the level) | b's `level` |
| UN+28 (the event) | b's `event` |
| TU (the turn) | b's `turn` |
| TU+2 (ADVANCE?) | b's `advance` |
| TU+632 (the surround) | b's `surround` |
| defTerrain, defSquareTerrain | the battle terrain, b's `terrain` |
| a unit's terrain, tileAtUnit (an attacker's) | the unit's `terrain`, `tile` |
| a unit's troops, quality, item, OP, fort, race, fatigue, type | the unit's `troops`, `quality`, `item`, `op`, `fort`, `race`, `fatigue`, `type` |
| a leader's rating (the byte TU+289+u modulo 10) | the unit's `rating` |
| doomed (V9062) | 0, always |

**H's defDragons and attDragons are never b's fields of the same name.** In Part 2 they are always
the totals (the number of dragons on each side, D.dragons and A.dragons here); b's `defDragons` and
`attDragons` are the dragon orders, H's UN+10 and UN+11. So H 5.2's "defDragons above 0, and the
byte UN+10 … is 0" is D.dragons above 0 and b's `defDragons` 0; the dragon's losses' "defDragons
is 0" (step 4), "defDragons and attDragons are both above 0" and "FAC = attDragons; then
defDragons +" (step 5) are all D.dragons and A.dragons.

## The defaults

| Field | Default |
|---|---|
| `Battle.defDragons`, `attDragons` | 0 (DRAGON FEAR) |
| `Battle.level` | 3 |
| `Battle.turn` | 8 |
| `Battle.event` | 0 |
| `Battle.surround` | 100 |
| `Battle.computer` | neither side the computer's |
| `Battle.advance` | yes |
| `Battle.fixRetreat` | off |
| `CombatUnit.item` | 0 (none) |
| `CombatUnit.fatigue` | 0 |
| `CombatUnit.race` | 22 (none) |
| `CombatUnit.fort` | 0 |
| `CombatUnit.op` | 1 |
| `CombatUnit.rating` | 0 |
| `CombatUnit.terrain` | 0 (grassland) |
| `CombatUnit.tile` | 0 |
| `StrengthBattle.enemyLances` | 0 |
| `StrengthBattle.gnome` | 0 (no gnome device in the battle) |

`attacker`, `attackers`, `defenders`, `terrain`, `defOrder`, `attOrder`, a unit's `type`, `troops`
and `quality`, and `StrengthBattle.role` have no default. A race other than 9, 12, 13 and 14 counts
as none, missing or not.

## `isFortified(t)`

H's "fortified" (Part 2, Terms; L514B), as a range: true for every t above 8 and below 19 that is
neither 13 nor 17, whole or not (so 9.5 is true); false for every other number. Of the terrains 0 to
20 that is 9, 10, 11, 12, 14, 15, 16 and 18.

## `terrainBonus(t)`

The defender's terrain bonus in percent before any halving (H 4, u's strength, step 10, its first
sentence):

| t | Bonus |
|---|---|
| 1, 2, 3 | 30 |
| 4, 6 | 50 |
| 5, 9, 14, 18 | 150 |
| 15 | 300 |
| 16 | 200 |
| 0, 7, 8, 10, 11, 12, 13, 17, 19, 20, and any other number | 0 |

## `postureLossPercent(posture)`

H 5, step 6's pct before the minimal rule, for posture p = 3 × the defender's order + the
attacker's order:

| p | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | any other number |
|---|---|---|---|---|---|---|---|---|---|---|
| pct | 5 | 20 | 30 | 10 | 40 | 100 | 30 | 100 | 150 | 100 |

## `sideBonus(list, dragonsAttack)`

F's side bonus for one side (`docs/rules/combat-setup.md`, step 10, "For role r" and "Adding to
the bonus"; the dragons' ATTACK order from its step 8.2.4), from a bonus b of 0:

1. If dragonsAttack is true and any unit of the list is a dragon (type 5, **whatever its troops**):
   add to the bonus with type 5 and item 0 (+30). This comes first, before any unit.
2. Then for each unit u of the list in order: item' = u's item, or 0 when u is a fleet (type 2). If
   item' is 3 to 8 or 13: add with u's type and item'. Then, if u's type is 7 or 9: add with u's
   type and item 0.

So a leader holding a bonus item adds its rating twice, a wizard holding one +30 twice, and a
dragon holding one +30 with the item's bonus (besides step 1's +30 when its side's dragons attack).

"Add with type ty and item it" is F's L5B25, steps 1 to 4, on b (its step 5's byte is b itself): a
wizard or a dragon +30; an item +10, +20 for item 7, +0 for item 4 when b is above 19 before the
item's step; a leader (type 7): FAC = 100; then f ÷; then rating ×; INT; stored, added to b, with f
= 100 − 2 × u's fatigue and rating u's `rating` as given (not taken modulo 10: F reads a digit, the
model whatever it is given); then b at most 200. The result is b.

`resolve` calls it for each side with dragonsAttack true only when that side holds a dragon with
troops above 0 and its dragon order (b's `defDragons` or `attDragons`) is 1 (see "Where the model is
not H", F).

## The side totals

H 2's "counting u for a role", for each unit of the role's list in order, with no cargo lists:
units, troops, big, dragons, lances, fliers, fleets and orbs for each role (written D.troops,
A.dragons and so on below), and one **gnome** count for both. The item counted is u's item, or 0
for a fleet. All plain.

## A unit's strength

H 4's "u's strength", steps 3 to 19, with the model's operands, for a unit u in a role, of a
**side** (the attacking side for role 1, the defending side for role 0); s is the strength. Each
step that changes the strength records a **step** (a label, and the strength as stored after it),
which `strengthSteps` returns and `resolve` ignores. In order:

1. **The orb** (H's step 3), only when the battle's orb count (D.orbs + A.orbs in `resolve`; 0 in
   `strengthSteps`) is above 0 and u is a dragon: r = a new draw times 100, stored. If r is not
   above 30 + 5 × quality: the strength is 1, u is **turned away**, step `Turned away by a dragon
   orb` (1); done. This is H's text results (or the fix `orb` on): there is no strength 0 and no
   figure marking.
2. A citadel (type 6): strength 1, step `Citadels fight at strength 1` (1); done. A leader or a
   wizard (7, 9): strength 1, step `Leaders and wizards fight at strength 1 (they help through the
   side bonus)` (1); done.
3. **The base** (H's steps 5 and 6): d = 2 for a pegasus or griffon (3, 4), else 1; s: FAC = d;
   then quality ÷; then troops ×; stored. For a dragon, s is then FAC = 100; then troops ×; stored,
   step `100 per dragon`; and, when the enemy has no lances (the other role's lances in
   `resolve`, `enemyLances` in `strengthSteps`), s: FAC = 100; then troops ×; then s +; stored,
   step `Another 100 per dragon: the enemy has no lances`. Any other type: step `Troops × quality
   ÷ 2 (pegasi and griffons)` when d is 2, else `Troops × quality`. (A dragon's first s is worked
   out and dropped: no step, no draw.)
4. **Fatigue** (step 7): s: FAC = 100; then (100 − 4 × fatigue) ÷; then s ×; stored. Step `Fatigue
   F: × P%` (F the fatigue, P = 100 − 4 × fatigue) **only when s is now different** from s before
   this step.
5. **No OP** (step 8): role 1 and op 0: s: FAC = 5; then 4 ÷; then s ×; stored; step `No operation
   points left: × 0.8`.
6. **The event** (step 9), with e = b's `event`: unless e is below 9, or e is 10 − side, or e is 12
   − side: s: FAC = 10; then (8 + 4 × (1 if e is below 11)) ÷; then s ×; stored; step `Event: × 1.2`
   when e is below 11, else `Event: × 0.8`.
7. **The terrain** (step 10), role 0 only, t the battle terrain: bonus = `terrainBonus(t)`; if
   bonus is above 50 and b's `defOrder` (as given: before the fleets' rule of `resolve`'s step 4)
   is 0 or 2: bonus: FAC = 2; then bonus ÷; stored. Then x: FAC = bonus; then 100 +; stored; s:
   FAC = 100; then x ÷; then s ×; stored (always, a bonus of 0 too). Step `Terrain: + B%` (B the
   bonus after halving) only when the bonus is above 0.
8. **Open terrain** (step 11): tunnel when the battle terrain is 5 or 15, or u's own terrain is 5
   or 15 (for role 0, u's own terrain is the battle terrain). If u is a cavalry, pegasus, griffon or
   dragon (1, 3, 4, 5) and not tunnel: s: FAC = 10; then 11 ÷; then s ×; stored; step `Open terrain
   (cavalry, pegasi, griffons, dragons): × 1.1`.
9. **A lance** (step 12): u not a fleet and its item 8, 9 or 10: s: FAC = 2; then s ×; stored;
   step `Dragonlance: × 2`.
10. **Dug in** (step 13, the fix `dig-in` off), role 0 only: s: FAC = 10; then (10 + 3 × fort) ÷;
    then s +; stored; step `Dug in (fort level F): + X`, always (F the fort, X = (10 + 3 × fort) ÷
    10).
11. **Gnome technology** (step 14): the gnome value g (in `resolve`, 2 or 4 after its step 3, 0
    without a device; in `strengthSteps`, 2 × its `gnome`) above 0, side is 1 and u is an infantry,
    cavalry or Draconian (0, 1, 8): s: FAC = 2; then g ÷; then s ×; stored; step `Gnome technology
    worked: × 2` when g is 4, else `Gnome technology failed: × 1`.
12. **Surrounded** (step 15), role 0 only and **only when the surround is not 100**: s: FAC = 100;
    then surround ÷; then s ×; stored; step `Surrounded: × S%` (S the surround). (H multiplies by
    100 ÷ 100 too; that changes nothing.)
13. **Races** (step 16), u's race and the battle terrain: race 9 or 12 on terrain 3: s: FAC = 10;
    then 12 ÷; then s ×; stored; step `Ogres and dwarves in the mountains: × 1.2`. Race 13 or 14 on
    terrain 2: the same with 13, step `Elves and kender in the forest: × 1.3`.
14. **The level** (step 17), L = b's `level`: f = 7 + L for side 0, 13 − L for side 1; s: FAC = 10;
    then f ÷; then s ×; stored (always); step `Level of play L: Highlord × X` (side 0) or `Level of
    play L: Whitestone × X` (side 1), X = f ÷ 10, only when f is not 10.
15. **The attacker's square** (step 18), role 1 only, with u's own terrain and tile:
    1. terrain 7: s: FAC = 2; then s ÷; stored; step `Attacking from a river: × 0.5`;
    2. terrain 8: s: FAC = 10; then 7 ÷; then s ×; stored; step `Attacking from a stream: × 0.7`;
    3. k = (1 if the tile is 19 or 20) + 2 × (1 if it is 21 or 22); if k is above 0: s: FAC = 10;
       then (3 + 2 × k) ÷; then s ×; stored; step `Attacking from a bridge: × X`, X = (3 + 2 × k) ÷
       10 (0.5 or 0.7);
    4. u a dragon and the battle terrain 9, 14, 15, 16 or 18: s: FAC = 10; then 7 ÷; then s ×;
       stored; step `A dragon attacking a city, tower or fort: × 0.7`.
16. The strength is s.

**The labels**, exactly, in the order they can come (× is U+00D7, ÷ U+00F7):

1. `Turned away by a dragon orb`
2. `Citadels fight at strength 1`
3. `Leaders and wizards fight at strength 1 (they help through the side bonus)`
4. `100 per dragon`
5. `Another 100 per dragon: the enemy has no lances`
6. `Troops × quality ÷ 2 (pegasi and griffons)`
7. `Troops × quality`
8. `Fatigue F: × P%`
9. `No operation points left: × 0.8`
10. `Event: × 1.2` or `Event: × 0.8`
11. `Terrain: + B%`
12. `Open terrain (cavalry, pegasi, griffons, dragons): × 1.1`
13. `Dragonlance: × 2`
14. `Dug in (fort level F): + X`
15. `Gnome technology worked: × 2` or `Gnome technology failed: × 1`
16. `Surrounded: × S%`
17. `Ogres and dwarves in the mountains: × 1.2`
18. `Elves and kender in the forest: × 1.3`
19. `Level of play L: Highlord × X`
20. `Level of play L: Whitestone × X`
21. `Attacking from a river: × 0.5`
22. `Attacking from a stream: × 0.7`
23. `Attacking from a bridge: × X`
24. `A dragon attacking a city, tower or fort: × 0.7`

The letters F, P, B, X, S and L stand for numbers, written as JavaScript writes a number (its
shortest decimal form: no trailing zero, no point for a whole number). P, B and S are whole numbers
in play; each X is worked out in plain arithmetic (it is text, not a strength), so a tenth comes
out with one decimal: the fort's X is 1, 1.3, 1.6, 1.9, 2.2, 2.5, 2.8, 3.1 for forts 0 to 7; the
level's X is 0.8, 0.9, 1.1, 1.2 for the Highlord at levels 1, 2, 4, 5, and 1.2, 1.1, 0.9, 0.8 for
Whitestone.

## `strengthSteps(u, b)`

The steps of u's strength (above), in order, for the role b's `role`, side b's `attacker` for role
1 and 1 − that for role 0, the battle terrain b's `terrain`, the orb count 0 (so no draw is ever
made, and never `Turned away by a dragon orb`), the enemy's lances b's `enemyLances`, g = 2 × b's
`gnome` (0 none, 2 failed, 4 worked), and b's `defOrder`, `surround`, `level` and `event` with
their defaults. b's other fields are not read. The result is the list of steps (never empty: the
base, or step 2, always records one).

## `resolve(b, rnd)`

H from its step 2 to its step 7, then the chance of attacking again, on the model's own values. In
order:

1. **The start** (H 1.1): winter = 1 if b's `turn` modulo 5 is 0, else 0; eventScale = 10 + 2 ×
   (1 if the event is 7) − 3 × (1 if it is 8). **defOrder** = b's `defOrder` (it may change at
   step 4), attOrder = b's `attOrder`.
2. **The bonuses**: defBonus = `sideBonus(defenders, d)` and attBonus = `sideBonus(attackers, a)`,
   d (a) true when the defenders (the attackers) hold a dragon with troops above 0 and `defDragons`
   (`attDragons`) is 1. Then the side totals.
3. **Gnome technology** (H 3, step 1): only when the gnome count is above 0: r = a new draw times
   100, stored; g = 2 + 2 × (1 if r is above 40). Else g = 0.
4. **The strengths and the odds** (H 4, steps 1 to 7): each defender's strength (role 0), in list
   order, then each attacker's (role 1); the sums, the side strengths, fifth and the odds by H's
   recipes (defStrength: from 0, for each unit FAC = the unit's strength; then defStrength +;
   stored; then FAC = 100; then (100 + defBonus) ÷; then defStrength ×; INT; stored; the attackers
   likewise). Odds 500 when fifth is above defStrength; else odds as H's step 7, at least 50, and
   then **the fleets' rule**: if the defending side is the computer's (b's `computer`), |D.fleets −
   D.troops| is below 5 and D.fleets is above 0, defOrder = 0. Every later step reads this
   defOrder.
5. **The losses** (H 5), with the fixes `attacker-losses` and `dragon-losses` off: size from
   A.troops and D.big; minimal with b's `defDragons` and `attDragons`, defOrder and attOrder for
   UN+10 … UN+13; then the roll, base, attLoss, pct (`postureLossPercent(3 × defOrder + attOrder)`,
   1 when minimal is above 0), winter, eventScale, defLoss = b + 2 × D.dragons (always), and the
   destroyed or the + 10% branch, by H's recipes. **destroyed** is true in H's step 10 branch.
6. **Spreading the losses** (H 6): the defenders, then the attackers, as H's u's losses, steps 1 to
   13, for each unit in list order, with H's values (sideLoss, sideTroops, enemyTroops, the enemy
   totals, ownDragons, dragonsLost and leadersLost, set afresh for each role as H's 6.1 and 6.2
   set them), the side of the role, and:
   - **doomed is 0** throughout: saved is 1 exactly when leadersLost is above 0, and the leader's
     limit is FAC = 0; then 100 ×; then h −; then (87 + type) +; stored;
   - **the fleet's cap** (H 6, u's losses, step 4.4) reads defOrder for UN+12 and attOrder for
     UN+13, **whatever the fleet's role**: cap = 1 + 4 × defOrder + 3 × attOrder, halved when
     attOrder is 0, for a defending fleet and an attacking one alike;
   - **the retreat reduction** (step 10) reads the unit's own role's order (UN+12+role): defOrder
     for a defender, attOrder for an attacker;
   - the dragon's exposure (the dragon's losses, step 7) reads the unit's own role's dragon order
     (UN+10+role): b's `defDragons` for a defender, `attDragons` for an attacker; the dragon's risk
     is × 2/3 when the unit's side is the computer's (b's `computer`);
   - no cursor, no screen, no `say`, nothing written, no elimination.

   Each unit gives a `UnitResult`: **strength** its strength from step 4; **turnedAway** true only
   for a dragon turned away at step 1 of its strength, and false for every other unit (no orb in
   the battle, not a dragon, or not turned away); and:
   - troops 0 (H's step 1 ends there): loss 0, troopsAfter 0, eliminated false, fatigueAfter its
     fatigue, qualityUp false;
   - a citadel: loss 0, troopsAfter its troops, eliminated false, fatigueAfter its fatigue (no + 4),
     qualityUp false;
   - any other: **loss** as H's step 13 leaves it (the unit's whole troops when eliminated),
     **troopsAfter** troops − loss, or 0 when eliminated, **eliminated** true when step 13's test
     holds, **fatigueAfter** its fatigue, + 2 when reduced for retreating, + 4, at most 24, and
     **qualityUp** true when H's experience test holds and the unit is not eliminated.
7. **Who retreats** (H 7, steps 1 to 6), with defRetreats and attRetreats false:
   1. defRetreats when the number of defenders of type 7 or 9 (every one, whatever its troops or
      result) equals the number whose troopsAfter is above 0, and attOrder is above 0;
   2. fortified = `isFortified` of the battle terrain;
   3. defRetreats when defOrder is 0 or defLoss is D.troops or more;
   4. if attOrder is 0: attRetreats, and step 7 ends;
   5. unless defLoss is below D.troops and fortified: h: FAC = 9; then D.troops ÷; stored; then r
      = a new draw times 100, stored; then share: FAC = D.troops; then defLoss ÷; then 160 ×;
      stored (in that order: the draw comes before the share's division). If defLoss is above h
      and r is above share (b's `fixRetreat` off) or below share (on): defRetreats, and step 7
      ends;
   6. if defRetreats is false and not fortified: half: FAC = 2; then A.troops ÷; stored; third:
      FAC = 3; then A.troops ÷; stored; r = a new draw times 100, stored. If attLoss is above half,
      or attLoss is above third and r is above 70: attRetreats.
8. **The chance of attacking again** (the model's own, from H 8.2 and L5ADC; no draw): 0 unless
   defRetreats, not attRetreats, b's `advance`, and not (the battle terrain is 3 and no attacker
   has race 9 or 12, or it is 7, or it is above 18). Then: strong = 1 if A.troops + 6 × A.dragons
   is above 10 × D.troops, else 0; chance = 20 × attOrder − 10 × defOrder + 100 × strong + 30 ×
   (1 if defLoss is D.troops or more); **attackAgain** = chance, but 0 when it is below 0 and 100
   when above 100.
9. **The result**: defBonus, attBonus, defStrength, attStrength, odds, defLoss and attLoss (as step
   5 leaves them), destroyed, **gnome** (0 when g is 0, 2 when g is 4, 1 when g is 2), defenders and
   attackers (the `UnitResult`s, in list order), defRetreats, attRetreats, attackAgain.

### `resolve`'s draws, in order

Each draw is one call of `rnd`; there are no others.

1. Gnome technology: one, only when the gnome count is above 0.
2. The strengths: one for each dragon, defenders first, in list order, only when D.orbs + A.orbs
   is above 0.
3. The losses: the roll; then one when the defender is destroyed, else two (the attacker's, then
   the defender's).
4. Spreading, the defenders then the attackers, in list order, for each unit with troops not 0
   that is not a citadel: a fleet one when n is above 2, then the 2 × RND; any other unit the 3 ×
   RND, then a leader or wizard one more, a dragon its a, then one more unless it is safe (H's
   dragon's losses, step 4) or stops at that list's step 6; then each of them (fleets, dragons,
   leaders and wizards too) the experience draw.
5. Who retreats: the defender's roll when attOrder is not 0 and not (defLoss below D.troops and
   fortified); then the attacker's when attOrder is not 0, defRetreats is still false and the
   square is not fortified.

These are H's draws 1 to 5 ("The draws", Part 2) for the same battle. H's draws after them (the
units with nowhere to go, the attack-again roll, the losses screens' polls) the model never makes.

## Where the model is not H

What the model leaves out, and where it gives another answer than H for the same battle:

- **Cargo.** No cargo lists: H's carried units (counted twice in the totals, once in the list and
  once in the cargo list), its transports' flags and the carried units' squares are not modelled.
  A carried unit given to the model in a list is counted once, with the terrain and tile it is
  given.
- **The map.** One terrain stands for the defenders' square, for every defender's own square, and
  for H's defTerrain and defSquareTerrain alike (H looks each defender's square up, and a defender
  off the map has terrain 0 for its own tunnel test). Each attacker's square is its own fields,
  with their defaults (H gives an attacker off the map terrain 0 and the last unit's tile).
- **The retreats, the advance and attack again** (H 8). The model decides who retreats (step 7)
  and stops: no retreat squares, no advance, no move. A unit H finds **nowhere to retreat** to is
  destroyed in place by a second pass of u's losses (with its own draws, a second loss added to
  its first, and doomed set, so the side's later leaders and wizards are lost): the model keeps
  that unit's result from step 6 and has doomed 0 throughout. **Attack again** in H is one draw,
  and needs a unit to have advanced, UN+29 at 0 and an enemy stack next to the captured square;
  the model draws nothing and gives `attackAgain`, the chance H's roll is tested against, under its
  own conditions (step 8).
- **The screens.** No text results, no battle display, no `say`, no pauses, no waits and no polls;
  nothing written anywhere.
- **The orb.** A dragon turned away has strength 1, as H's text results give it (or the fix `orb`
  on); with the battle display and `orb` off, H gives it its full strength.
- **The fixes.** `attacker-losses`, `dig-in` and `dragon-losses` are always off (the original's
  rules); `retreat` is b's `fixRetreat`; `orb` as above. There is no context and no other fix.
- **F.** The orders, the dragon orders, the surround and ADVANCE? are inputs: F's ways of choosing
  them (the computer's orders, its fixes `computer-retreat` and `dragon-fear`, the surround's
  draw, the kender taunt) are not modelled. The side bonus is F's step 10 with the dragons' +30
  first, as F adds it before step 10; but F asks for the dragon order (and so adds the +30) when
  the side's dragon count word (TU+17+20 × side, the fuzzed count's low byte) is not 0, and the
  model when the side holds a dragon with troops above 0. A leader's rating is the unit's `rating`
  as given.
- **The state block.** The model reads every order, flag and setting once, from b; H reads the
  bytes at each use, so a listing that writes UN+10 or above (H 8) has no counterpart. A unit's
  fields are its own: none carries over from the unit before (which matters in H only for carried
  units and units off the map).
- **Empty lists.** The model makes no pass over an empty list; H takes entry 0. Any battle with
  D.troops 0 (no defenders, or defenders all of troops 0) and attOrder above 0 throws at the
  retreat's share (`resolve`, step 7.5), after every draw before it (steps 3 to 6, and the
  defender's roll); with attOrder 0 it reaches no share and does not throw there.
- **Division by zero**: the FAC throws where H's does (both strengths 0 at the odds; D.troops 0 at
  the retreat's share, after its draw).

## FAC cases

Every formula of the model with a division, a fraction or a draw, in FAC order, with an input where
plain JavaScript arithmetic, written as the formula reads, gives another answer (checked with
`fac.ts`). Where a search found none, the row says so, and the recipe holds all the same.
Strengths are as stored after the step (the values of `strengthSteps`); s is the strength before
the step.

| Formula | Recipe | Input | FAC | JavaScript |
|---|---|---|---|---|
| a leader's bonus (`sideBonus`) | FAC = 100; f ÷; rating ×; INT | rating 5, fatigue 10 | 3 | 4 |
| the orb | a new draw times 100, stored; against 30 + 5 × quality | none found next to the limits | | |
| the base | FAC = d; quality ÷; troops × | none: exact | | |
| a dragon's base | FAC = 100; troops ×; then FAC = 100; troops ×; s + | none: exact | | |
| fatigue | FAC = 100; (100 − 4 × fatigue) ÷; s × | troops 1, quality 1, fatigue 1 | 0.9599999999627471 | 0.96 |
| no OP | FAC = 5; 4 ÷; s × | s 1 | 0.8000000000465661 | 0.8 |
| the event | FAC = 10; (8 or 12) ÷; s × | s 1, × 1.2 | 1.2000000001862645 | 1.2 |
| the terrain's halving | FAC = 2; bonus ÷ | none: exact | | |
| the terrain | FAC = bonus; 100 +; stored; FAC = 100; that ÷; s × | s 1, bonus 30 | 1.2999999998137355 | 1.3 |
| open terrain | FAC = 10; 11 ÷; s × | s 1 | 1.1000000000931323 | 1.1 |
| a lance | FAC = 2; s × | none: exact | | |
| dug in | FAC = 10; (10 + 3 × fort) ÷; s + | s 100, fort 1 | 101.30000001192093 | 101.3 |
| gnome technology | FAC = 2; g ÷; s × | none: exact | | |
| surrounded | FAC = 100; surround ÷; s × | s 1, surround 1 | 0.00999999999839929 | 0.01 |
| the races | FAC = 10; (12 or 13) ÷; s × | s 1, × 1.3 | 1.2999999998137355 | 1.3 |
| the level | FAC = 10; f ÷; s × | s 1, level 2, the Highlord | 0.8999999999068677 | 0.9 |
| a river | FAC = 2; s ÷ | none: exact | | |
| a stream, a bridge, a dragon on a city | FAC = 10; (7 or 3 + 2 × k) ÷; s × | s 1, × 0.7 | 0.6999999999534339 | 0.7 |
| gnome technology's roll | a new draw times 100, stored; against 40 | none found next to 40 | | |
| a side's sum | FAC = the unit's strength; sum +; stored | two attacking infantry, quality 1, fatigue 1, troops 1 and 24 (level 3, event 0, grassland, no bonus): attStrength | 24 | 23 (the sum 23.999999999068677) |
| a side's strength | FAC = 100; (100 + bonus) ÷; sum ×; INT | defStrength 5, defBonus 20 | 5 | 6 |
| the fifth | FAC = 5; attStrength ÷; against defStrength | none: a fifth of a whole number is whole or at least 0.2 from one | | |
| the odds | FAC = defStrength; attStrength ÷; 100 ×; INT | attStrength 6, defStrength 5 | 119 | 120 |
| the size | FAC = 3; (A.troops − D.big) ÷; A.troops − | A.troops 1, D.big 0 | 0.6666666667442769 | 0.6666666666666667 |
| the base of the losses | FAC = 1 or 0; (30 + 15 × A.dragons) ×; size + | A.dragons 1, A.troops 1, D.big 0 | 45.66666667163372 | 45.66666666674428 |
| the roll | FAC = draw; 10 ×; 20 +; INT | none found | | |
| the attacker's loss | FAC = 100; roll ÷; base ×; INT | base 10, roll 20 | 1 | 2 |
| winter and posture | FAC = winter; 100 ×; 100 +; pct ÷; attLoss × (no INT) | attLoss 1, pct 1, winter 0 | 0.00999999999839929 | 0.01 |
| the event scale | FAC = 10; eventScale ÷; attLoss ×; INT | attLoss 10, eventScale 7 | 6 | 7 |
| the defender's loss | FAC = 150; odds ÷; attLoss ×; INT | attLoss 3, odds 100 | 1 | 2 |
| destroyed: near, quarter | FAC = 10; D.troops −; and FAC = 4; D.troops ÷ | none: exact | | |
| destroyed: the attacker's loss | FAC = 5; D.troops ÷; draw ×; quarter +; INT | none found | | |
| the + 10% | FAC = 10; x ÷; draw ×; x +; INT | none found | | |
| a unit's share | FAC = sideTroops; troops ÷; sideLoss ×; INT | sideLoss 3, troops 2, sideTroops 6 | 0 | 1 |
| a fleet's n | FAC = 175; fliers ÷; stored; FAC = 3; dragons ÷; that + | fliers 0, dragons 1 | 0.33333333337213844 | 0.3333333333333333 |
| a fleet's n above 2 | FAC = 2; n −; draw ×; 3 + | dragons 21, fliers 0 (n 7), the draw 858993459 × 2⁻³² | 4 | 3.9999999997671694 |
| a fleet's cap halved | FAC = 2; cap ÷ | none: exact | | |
| a fleet's loss | FAC = own; troops ÷; n ×; stored; FAC = draw; 2 ×; that +; INT | none found | | |
| the flat extra | FAC = draw; 3 ×; stored; FAC = 1 or 0; that ×; 1 +; stored | in the last row of these three | | |
| a unit's loss | FAC = 100; (130 − 10 × quality) ÷; share ×; extra +; INT | share 10, quality 0, extra 1 | 13 | 14 |
| the extra and the loss | the two rows above | share 7, quality 3, the enemy above 100 troops, the draw 1431655765 × 2⁻³² | 9 | 8 |
| armour | FAC = 10; f ÷; loss ×; 1 +; INT | loss 10, f 7 | 7 | 8 |
| a leader's survival | a new draw times 100, stored; h: FAC = 2; quality ÷; then FAC = wiped; 10 ×; h −; then the limit | none found next to the limits | | |
| the dragon's a and share | FAC = draw; 200 ×; stored; FAC = A.dragons; D.dragons +; own ÷; 200 × | share, own 1 of 3 dragons | 66.66666665673256 | 66.66666666666666 |
| the dragon's risk and limit | FAC = 3; 2 ÷; risk ×; and FAC = risk; 95 − | risk 20, a computer side | risk 13.33333333209157, lim 81.66666665673256 | 13.333333333333332, 81.66666666666667 |
| a retreating unit | FAC = 100; (120 − 2 × quality − 50 × cavalry) ÷; loss ×; INT | loss 10, quality 0, not cavalry | 11 | 12 |
| experience | FAC = 6; turn ÷; 98 +; draw × | turn 1, the draw 4112668175 × 2⁻³² | 94 (not above 94) | 94.00000000… (above) |
| the defender's retreat | FAC = 9; D.troops ÷; and FAC = D.troops; defLoss ÷; 160 × | defLoss 2, D.troops 10, the draw 1374389535 × 2⁻³² | r 32, share 32: not above | 32.0000000065 above 32 |
| the attacker's retreat | FAC = 2 (or 3); A.troops ÷; and the draw times 100 against 70 | none found | | |

**Plain arithmetic**, where the model uses it (all exact): the side totals; the side bonus but the
leader's; 30 + 5 × quality; the whole operands named in the recipes (100 − 4 × fatigue, 130 − 10
× quality, 120 − 2 × quality − 50 × cavalry, 10 + 3 × fort, 100 − 2 × fatigue, 7 + L, 13 − L, 3 + 2
× k, 87 + type, 30 + 15 × A.dragons); eventScale, winter, minimal and pct; defLoss's + 2 ×
D.dragons; the fleets' rule and the minimal rule's differences; own + 1, the fleet's cap, the
dragon's risk before its × 2/3; the armour's f; sideTroops × 5; troops − loss, fatigue + 2 and + 4;
every comparison of whole numbers; the attack-again chance and its limits; the labels' numbers.
Every comparison of a stored value compares the stored value. The model and H agree on all of
these: where the model's arithmetic is plain, H's is whole too.
