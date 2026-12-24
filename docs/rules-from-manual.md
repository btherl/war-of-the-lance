# Rules reference (from the manual)

A structured summary of the original manual, written as a design reference for the engine.
It records what the manual *says*. Where the manual is vague, contradicts itself or leaves
out numbers, the item was listed under **Open questions**, to be settled from the code; all of
them are now answered in `docs/rules/` (see the end of this page).
**The original code is the final authority on rules.**

Section references (§) point to the manual's headings.

## 1. Sides and victory (§Objective, §Victory Phase)

- Two sides:
  - **Highlord** (evil). Played by a human or the computer.
  - **Whitestone** (good). Always played by a human.
- The campaign lasts **6 years = 30 turns**: 5 turns a year, labelled MAR/APR, MAY/JUN,
  JUL/AUG, SEP/OCT and WINTER (from module G). Module G computes the year as
  `348 + INT((turn - 1) / 5)`, so turn 1 is MAR/APR 348 AC, assuming turns count from 1.
- **Points victory:** points come from alliances, conquests, enemy troops destroyed and enemy
  champions captured or killed. Highlord points count negative and Whitestone points
  positive, so a net score of 0 is a tie. The victory screen shows each unit type's point
  value.
- **Instant victory:**
  - Whitestone wins on capturing **Neraka's capital and the tower to its northwest**.
  - Highlord wins on conquering the **four Knight countries** (Solanthus, Caergoth, Gunthar,
    Northern Ergoth) **plus the Clerist Tower** near Palanthus.

## 2. Game setup (§Setting Up the Game)

Opening menu (module U). The menu shows a highlighted value for each option:

| Opt | Setting | Values | Effect |
|---|---|---|---|
| A | Highlord player | Human / Computer | |
| B | Game | Scenario / Campaign | Campaign: only Neraka is allied (to Highlord) and Whitestone has no allies. Scenario: starts later in the war, both sides have allies and Highlord has already conquered several nations. Recommended against the computer |
| C | Level of play | 1–5 | Weights combat. 1 favours Whitestone strongly, 3 is even, 5 favours Highlord |
| D | Strength, Highlord | 1–5 | Starting strength: 1 = 60%, 2 = 80%, 3 = 100%, 4 = 120%, 5 = 120% (sic) |
| E | Strength, Whitestone | 1–5 | As D |
| F | Replacements, Highlord | 1–5 | Scales replacements |
| G | Replacements, Whitestone | 1–5 | As F |
| H | Alliance level | 1–5 | Higher values make neutral countries more likely to ally |
| I | Play game | | |

There is also a NEW / SAVED game choice before this menu.

## 3. Turn sequence (§Game Play)

1. Message: nations conquered last turn, then war news, quest results and treasures found.
2. Highlord: Quest → Champion status → Reinforcements/Replacements → Subversion → Diplomacy.
3. Whitestone: the same five phases.
4. Country status.
5. Victory display.
6. Initiative.
7. Recovery.
8. Player 1 movement, then Player 1 combat. Player 1 is the side with the initiative.
9. Player 2 movement, then Player 2 combat.

## 4. Quests and champions (§Quest Phase, §Champion Status)

- Champions are always questing. Each one has a **quality rating**: better champions
  advance the quest more and escape more easily.
- Each turn's events can be: the party is detected, a champion is wounded, captured or
  killed, or an item is found.
- Choices when a member is **wounded while on the quest**:
  - **Rest party:** large delay to the quest; the champion stays with the party.
  - **Withdraw:** small delay; the champion recovers at a fair rate.
  - **Seek aid:** small delay; the champion recovers fast but can be captured or killed if
    detected.
- Choices for a champion who is **wounded and off the quest**:
  - **Rest.**
  - **Seek aid:** fast healing, with the risk of capture or death.
  - **Rejoin:** recovers very slowly and may die if wounded again.
- Choices for a **captured** champion:
  - **Escape:** may fail, or wound or kill the champion. Better quality gives a better
    chance.
  - **Remain.**
  - **Rescue:** the quest party tries; any of them may be captured, wounded or killed, and
    the quest is delayed.
- A champion who is healed or rescued rejoins automatically. Every member lost from the
  quest slows its progress.
- Enemy **subversion patrols** (§6) hinder the quest.

### Magic items

| Item | Who gets it | Effect |
|---|---|---|
| Gnomish technology | Whitestone only | Issued to a stack. Randomly doubles **or** halves its combat strength |
| Dragon orb | Both | Randomly turns enemy dragons away from a battle, and sometimes friendly ones too |
| Medallion of Faith | Whitestone (several) | Raises the combat strength of all friendly units |
| Minotaur banner | Units of Mithas or Kothas, whichever side they ally with | Strengthens all friendly units in the battle. Cannot be transferred |
| Dragon Lord armour | Nerakan units (mercenaries, leaders, Draconians) | Protects against damage and reduces enemy dragon effects. Issued automatically, cannot be transferred |
| Dragonlances (Solamnic Knight armour) | Whitestone only | Doubles friendly strength, cancels the enemy dragon bonus and can kill dragons. Needs the **Silver Arm of Ergoth**, the **Hammer of Kharas** and **Pure Dragon Metal** first. These three go to the smiths, not to units |

Items can be transferred between units up to 4 squares apart, except by fleets, griffons
and pegasi (§7).

## 5. Reinforcements and replacements (§Reinforcements/Replacement Phase)

Reinforcements:

- **Draconians:** Highlord gets one unit a turn, 19 in total, while there is room in or
  around Neraka's capital. They receive replacements.
- **Wizards:** both sides. Unlimited movement, large combat bonus to their stack.
- **Soth infantry:** Highlord, 2 units. No replacements.
- **Clerist Tower knights:** join Whitestone as soon as any Knight country allies. No
  replacements.
- **Citadels:** Highlord, late in the game. Flying fortresses that only flying units can
  attack. They carry up to 3 infantry or cavalry plus leaders and wizards, 10 units in all.
- **Good dragons:** Whitestone, late in the game, "if Whitestone can survive long enough".
- The map shows where reinforcements enter.

Replacements:

- Go to infantry, cavalry and fleets.
- Only Draconians and units of allied countries that haven't been conquered get them.
- The amount is random, and higher for units in a city, port, fort or tower.

## 6. Subversion (§Subversion Phase)

- Assign units to patrols that hinder the enemy quest.
- Only units of allied nations can patrol. Wizards, Soth infantry and other special units
  cannot.
- More than **5 or 6** patrolling units adds nothing.
- Menus:
  - `ADD REMOVE MAP EXIT`
  - Adding uses `CURSOR GET EXIT`, then `ADD EXIT`.
  - Removing uses `CURSOR PLACE EXIT`.
- A removed unit can only be placed on a city, port, fortress or tower in **its home
  nation**.

## 7. Diplomacy (§Diplomatic Phase)

- The alliance screen lists each neutral nation with its **allegiance** (1–9, low =
  Whitestone-leaning), its **alliance level** (L/M/H, a finer grade within the allegiance),
  and the **diplomat points** sent to it. Example: `GUNTHAR 1 M 18`.
  - Menu: `COUNTRY ALLY MAP EXIT`.
  - ALLY tries to make an alliance. On success the player deploys the new ally's units.
- **Diplomats:** each allied nation provides **2 diplomats**, each with a rating.
  - Diplomats work best on swing nations (allegiance 4–6) and less well towards the
    extremes.
  - At most **25 rating points** can be assigned to one nation.
  - Menu: `COUNTRY DIPLOMAT TRANSFER MAP EXIT WAR`.
- **War declaration (Highlord only, one nation a turn):** the target immediately allies
  with one side or the other, based on its allegiance and a die roll. It can backfire. As
  Highlord spreads, unallied nations drift towards Whitestone.
- **Deployment:** a new ally's units appear in their starting positions. Menu:
  `MOVE UNIT EXIT`. Units can be moved anywhere within the nation's borders, and
  selecting a unit's own square skips it. Fleets that start in the Maelstrom are placed
  automatically and can't be deployed.
- Units cannot enter or cross **neutral** countries. Land without a country is open to
  both sides.

## 8. Initiative and recovery (§Initiative Phase, §Recovery Phase)

- **Initiative:** the side that wins it moves and fights first, and gets **+25% operation
  points (OP)** for all its units.
- **Recovery:** OP are restored in full. Fatigue recovery depends on the OP left unused
  last turn, and is:
  - **Slower** when moving, in an enemy zone of control (ZOC), or far from the home
    capital. Units of nations with fleets lose less to distance.
  - **Zero in winter.**
  - **Faster** in a city, port, fortress, tower or dwarven fort.
- **Fatigue:** ranges from 0 (rested) to 24 (exhausted). Each point costs **−4% combat
  strength**, and entering combat with **0 OP** costs **−20%**.

## 9. Movement (§Movement Phase)

### Movement rules

- The map is a grid of squares. Each square has 8 neighbours, and a unit's 8 neighbours
  are its ZOC.
- Normal cost is **1 OP a square**.
  - **Forest costs 2 OP**, except for elves and kender (1 OP).
  - **Air units pay 1 OP everywhere.**
  - Moving **from one enemy ZOC square to another** costs **+3 OP**.
  - **Wizards pay 0 OP**: unlimited movement.
- **Mountains:** only dwarves, ogres and wizards can enter them.
- **Sea, coast, river and swamp:** no ground unit can enter them.
  - Exception: wizards can pass through but not stop there.
  - Exception: ground units can cross rivers aboard a fleet.
- Units can't leave the map, enter neutral countries or stack with enemies.
- Movement adds fatigue, with some randomness. Wizards and citadels never gain fatigue.
- **Air units** move and attack from the air, but must land at the end of the movement
  phase. They can fly over water and coast but can't stop there, except in port cities.
- **Fleets** move only in sea, coast, river and port-city squares.
  - Entering the **Maelstrom** stops a fleet. It is then thrown out somewhere random,
    possibly losing ships.
  - Passing within 1 square of an enemy fleet on patrol stops a fleet.
- **Transports** (fleet, pegasus, griffon, citadel) carry 1 infantry or cavalry unit plus up
  to 9 leaders or wizards. A citadel carries 3 infantry or cavalry, 10 units in all.
  Where loading and unloading is allowed:

  | Transport | Load/unload from |
  |---|---|
  | Fleet | Adjacent squares, or its own square in a port city |
  | Citadel | Adjacent squares only |
  | Pegasus, griffon | Its own square only |

### Stacking

- At most **2 infantry or cavalry** in a square, or **3 in cities and ports**.
- Plus up to **2 flying units**.
- Plus leaders and wizards, up to **10 units** in all.

### Menus

| Menu | Options |
|---|---|
| Cursor | `CURSOR GET RECON LAST QUAD MAP MENU`. RECON gives an estimate of enemy strength, LAST jumps to the last selected square, QUAD centres on a quadrant, MAP toggles between the tactical and strategic maps |
| Second | `COMBAT SAVE MENU DELAY(#) JOY/KEY`. DELAY runs from 1 (fast) to 9 (slow). Saving is only possible in the movement phase |
| Unit | `MOVE EXIT ATTACK NEXT ITEM (UN)LOAD PATROL`. PATROL applies to fleets only |
| After a move | `EXIT ABORT ABORT 1 SQ AUTO MOVE`. ABORT sometimes costs 1 fatigue. AUTO MOVE makes the next unit in the original stack follow the same path |
| Attack | `TARGET UNIT TARGET ALL NO ATTACK EXIT` |
| Transport | `DISPLAY UNITS LOAD UNLOAD EXIT`, then `LOAD UNIT? NO YES EXIT` and `UNLOAD UNIT EXIT NEXT SQUARE`. NEXT SQUARE is for fleets and citadels only |
| Item | `TRANSFER TO UNIT? NO YES EXIT` |

### Information lines

Unit summary, for example:

```
NERAKA 1ST MERCENARY CAVALRY          #200
QUALITY: 3   FATIGUE: 5   OP: 0   FORT: No
NO ATTACK    ITEM: ARMOR
```

- Line 1: nation, type and troop count.
- Line 2: quality (1–7), fatigue, OP, and fort status. Fleets show PATROL instead of FORT.
- Line 3: attack orders, item carried, and cargo for transports.

The terrain line looks like `FORREST (SILVANESTI)`: terrain type, plus the country if the
square has one.

## 10. Combat (§Combat Phase)

### Naval combat (resolved first)

- A naval battle happens when fleets are adjacent, or within 4 squares of each other when
  one is on patrol. Patrolling fleets move in automatically if they have the OP.
- The first round is automatic, then each side chooses `CONTINUE COMBAT WITHDRAW`.
  - If both withdraw, the fleets are repositioned.
  - If one withdraws, the enemy may pursue.
  - **Fog** can end a battle at any time.
- Ship losses reduce a fleet's damage but not its carrying capacity. Troops on board can
  suffer losses too.
- Afterwards the moving player chooses `MOVE UNITS COMBAT`, so they can fight through a
  blockade and still land troops in the same turn.

### Land and air combat

1. **Attacker:** `RETREAT LIGHT HEAVY ABORT MAP`.
   - Light: lower losses on both sides.
   - Heavy: the highest losses on both sides.
   - Retreat: the attacker falls back 1 square, and the defender can still counterattack.
   - Abort: no battle and no retreat.
2. **Defender:** `RETREAT STAND COUNTERATTACK MAP`.
   - Retreat: 1 square back, and the attacker may still engage, at half losses.
   - Stand: keeps all the defensive bonuses.
   - Counterattack: higher losses for the enemy, but the defensive bonus is lost.
3. **Each side with dragons:** `DRAGON FEAR ATTACK`.
   - Fear: the dragons fly over, the enemy fights worse, and the dragons risk little.
   - Attack: the dragons fight as well, which kills more and risks the dragons. The fear
     effect still applies.
4. `DISPLAY BATTLE? NO YES`: YES shows the battle graphically (module I); NO shows losses
   unit by unit.
5. If the defender is wiped out, one attacking stack advances into the square, except into
   mountains, and may get to attack again.

### Unit specials

| Unit | Special |
|---|---|
| Leaders | Small bonus to their stack. Can't attack alone |
| Wizards | Large bonus to their stack. Can't attack alone |
| Infantry, cavalry | Build a fort if they stay put long enough. Cavalry gets a small bonus in open terrain |
| Dwarves, ogres | Large bonus in mountains |
| Elves | Large bonus in forest |
| Kender | Large bonus in forest. Can sometimes **taunt** several attacking stacks into attacking one at a time |
| Dragons, griffons, pegasi | Bonus in open terrain. The only units that can attack citadels |
| Citadels | Count as a fortified city for the troops aboard. Troops in a citadel are the only ones that can attack from desert squares |
| Fleets | Can attack only fleets. Land units can attack them from adjacent squares |

### Terrain bonuses

Defender's terrain:

| Bonus | Terrain |
|---|---|
| Very large | Dwarven fort |
| Large | Dwarven tunnel, fortress |
| Medium | Fortified city, port city, tower |
| Small | Forest, mountain, steppe, mountain pass, tunnel entrance |

When the **attacker** stands on certain terrain, the defender gets a bonus: medium for a
river, small for a stream or bridge.

### Other combat rules

- **Forts:** a large defensive bonus, especially against dragons in open terrain. No extra
  bonus in a city, port, tower, fortress or dwarven fort.
- **Surrounded:** a stack completely surrounded by enemy ZOCs loses a lot of strength.
- **Experience:** units can randomly gain quality after combat.

### Conquest

- A nation falls when its capital is captured **and held until the start of the next
  turn**. The conqueror's opponent loses that nation's troops and diplomats.
- Some nations need several places held at once:

  | Nation | Places to hold |
  |---|---|
  | Silvanesti | Capital, the fortress to its NW, and the 2 towers to its S |
  | Solanthus | Capital and the fortress to its SW |
  | Knight countries | No Knight country falls until **all four** Knight countries **and** the Clerist Tower with its infantry have fallen |
  | Neraka | Capital and the tower to its NW |

## 11. Keyboard controls (§Apple Instructions; confirmed in modules G and U)

- **Cursor movement**, 8 directions, with these keys or the keypad equivalents:

  ```
  U I O      7 8 9
  J   K      4   6
  N M ,      1 2 3
  ```

  The arrow keys work too. In the BASIC menus: ←/J = left, →/K = right, ↓/M = down,
  ↑/I = up.
- **Select:** `SPACE`.
- The opening menu can also be driven by joystick, using either button to change an option.
  JOY/KEY switches modes in game.
- Menu bars are navigated with the cursor keys and confirmed with SPACE (confirmed in the
  code, with `I`, `J`, `K` and `M` too: `docs/rules/movement.md`).

## 12. Starting forces (§Appendix)

"Base number" is the troop count shown on the unit. Quality runs from 1 to 7.

| Nation | Units | Base | Quality |
|---|---|---|---|
| Blode | 7 ogre infantry | 130 | 4 |
| Caergoth | 3 elite human infantry | 140 | 5 |
|  | 2 elite human infantry | 130 | 5 |
| Goodlund | 4 kender infantry | 130 | 2 |
| Gunthar | 3 human infantry | 140 | 3 |
|  | 2 elite human infantry | 140 | 5 |
|  | 2 elite human cavalry | 130 | 5 |
|  | 2 human fleet | 20 | 4 |
| Hylo | 6 kender infantry | 130 | 2 |
| Kaolyn | 5 dwarf infantry | 180 | 3 |
| Kern | 5 ogre infantry | 130 | 4 |
| Khur | 5 human infantry | 130 | 2 |
|  | 1 human cavalry | 130 | 2 |
| Kothas | 4 minotaur infantry | 110 | 7 |
|  | 4 minotaur fleet | 20 | 5 |
| Lemish | 4 human infantry | 130 | 2 |
|  | 2 human cavalry | 130 | 2 |
| Maelstrom | 6 human fleet | 20 | 4 |
| Mithas | 4 minotaur infantry | 110 | 6 |
|  | 4 minotaur fleet | 20 | 5 |
| Neraka | 8 mercenary infantry | 200 | 3 |
|  | 2 mercenary cavalry | 150 | 3 |
|  | 2 red dragon | 3 | — |
|  | 2 blue dragon | 3 | — |
|  | 1 green dragon | 4 | — |
|  | 1 black dragon | 4 | — |
|  | 1 white dragon | 5 | — |
| Nordmaar | 4 human infantry | 130 | 2 |
|  | 2 human cavalry | 130 | 2 |
| N. Ergoth | 3 elite human infantry | 140 | 5 |
|  | 2 elite human cavalry | 130 | 5 |
|  | 2 human fleet | 20 | 4 |
| Palanthus | 5 human infantry | 130 | 3 |
|  | 4 human fleet | 20 | 5 |
| Qualinesti | 4 elf infantry | 180 | 3 |
|  | 4 pegasus | 84 | 1 |
| Sanction | 3 human infantry | 130 | 2 |
|  | 4 human fleet | 20 | 4 |
| Silvanesti | 6 elf infantry | 180 | 3 |
|  | 4 griffon | 240 | 1 |
|  | 4 elf fleet | 20 | 3 |
| Solanthus | 3 elite human infantry | 140 | 5 |
|  | 2 elite human cavalry | 130 | 5 |
| Tarsis | 3 human infantry | 130 | 2 |
|  | 3 human cavalry | 130 | 2 |
| Thorbardin | 4 dwarf infantry | 180 | 3 |
| Throtyl | 7 hobgoblin infantry | 150 | 2 |
| Vingaard | 3 human infantry | 130 | 2 |
|  | 1 human cavalry | 130 | 2 |
| Zhakar | 5 dwarf infantry | 180 | 3 |
|  | 4 griffon | 240 | 1 |

Special units:

| Side | Units | Base | Quality |
|---|---|---|---|
| Highlord | 9 Baaz Draconian | 200 | 3 |
|  | 10 Kapak Draconian | 150 | 4 |
|  | 2 Soth undead infantry | 120 | 7 |
|  | 3 wizard | 1 | — |
|  | 3 citadel | 1 | — |
| Whitestone | 3 tower infantry | 140 | 4 |
|  | 1 gold dragon | 3 | — |
|  | 1 bronze dragon | 3 | — |
|  | 1 silver dragon | 3 | — |
|  | 2 copper dragon | 3 | — |
|  | 2 brass dragon | 3 | — |
|  | 3 wizard | 1 | — |

For dragons, wizards and citadels the appendix gives only one number. It is entered as the
base number here. In the state it is the troop count: for dragons, the number of dragons
(`docs/state-layout.md`). Leaders aren't listed
in the appendix but are mentioned in the rules.

## Open questions (all answered from the code)

Each question this page raised, and where the code's answer is:

1. **Combat formula:** strength, quality, fatigue, terrain, bonuses, orders and dragon fear,
   and the losses: `docs/rules/combat.md`.
2. **Strength option:** 5 is **140%**, not the manual's 120% (`docs/rules/turn.md`).
3. **TARGET UNIT and TARGET ALL:** TARGET UNIT sets the target for the selected unit only, TARGET ALL
   for every unit in the square (`docs/rules/movement.md`).
4. **Level-of-play weighting:** `docs/rules/combat.md` (step 14).
5. **Initiative** and 6. **Recovery:** module S, in `docs/rules/turn.md`.
7. **Fort building:** a unit's fort level rises by 1 or 2 a turn while it stays put outside
   enemy ZOC (`docs/rules/combat.md`, step 10).
8. **Replacements** and 11. **reinforcement timing:** module A, in `docs/rules/turn.md`.
9. **Alliances:** `docs/rules/diplomacy.md`.
10. **Quests:** `docs/rules/quests.md`.
12. **Victory points:** module S, in `docs/rules/turn.md`.
13. **Leaders, diplomats and champions:** WL2.DAT's word list and the state block
    (`docs/state-layout.md`, `docs/rules/quests.md`).
14. **The computer player's AI:** `docs/rules/ai.md`, and in plain English
    `docs/highlord-strategy.md`.
15. **Random number generator:** Applesoft's RND, never reseeded (`docs/rnd.md`).
16. **Menu-bar navigation:** `docs/rules/movement.md` (keys and directions).
