# Combat imbalances, quirks, and bugs in War of the Lance

This document outlines the major mechanical imbalances, implementation bugs, asymmetric rules, and exploits in the combat system of *War of the Lance*, taken from SSI's original Apple II BASIC and assembly code (modules F, H, and J).

It describes the original's rules, which the classic game keeps. The remake's **rules fixes**
(`src/engine/fixes.ts`; the Play page's Options, on by default) correct the bugs marked
"Rules fix" below; turned off, the game plays as described here.

Code references point to `src/rules/combat/battle.ts` (module H: battle resolution), `src/rules/combat/setup.ts` (module F: battle setup and orders), and `src/rules/combat/naval.ts` (module J: naval combat).

---

## 1. Critical implementation bugs & discrepancies

### The Battle Display glitch: Dragon Orbs work only in text mode (affects actual battle outcome)
- **Location:** [`battle.ts`](../src/rules/combat/battle.ts) (`dragonOrb`, `unitStrength`)
- **Mechanism:** In the game's architecture, Module F prompts the player `DISPLAY BATTLE? NO / YES` (`TU+633` = 1 for text, 0 for display) and immediately hands off to Module H (`battle.ts`), which calculates all unit strengths, rolls casualties, writes permanent losses to the units, and determines retreats *before* the tactical animation in Module I ([`battle-display.ts`](../src/rules/combat/battle-display.ts)) is even shown.
- **The Bug:** When either side holds a Dragon Orb:
  - If results are shown as text (**`DISPLAY BATTLE? NO`**, `this.text === 1`): when a dragon is turned away, `this.strength` is set to `1`. In `unitStrength()`, `if (this.strength === 1) return;` triggers, reducing the dragon's combat strength to 1.
  - If the player chooses **`DISPLAY BATTLE? YES`** (`this.text === 0`): `dragonOrb()` merely marks the tactical figures for Module I's animation (`NA + 500 = 15`) and **fails to set `this.strength = 1`** (`this.strength` remains 0). Back in `unitStrength()`, the check `if (this.strength === 1)` is false, so execution continues down to line 558, calculating the dragon's **full normal combat strength (100–200 per dragon)**.
- **Impact on Battle Outcome (NOT just visual):** This is not merely a visual display discrepancy; it fundamentally changes the permanent battle outcome calculated by Module H. In text mode, the dragon contributes 1 point of strength, its side's strength collapses, and it suffers heavy casualties or retreat. In battle display mode, the dragon contributes its full massive strength to the mathematical simulation, leading to victory or heavy enemy casualties. To receive the actual combat protection of a Dragon Orb, a player must choose `DISPLAY BATTLE? NO`.
- **Rules fix:** `orb`: the orb turns dragons away whether or not the battle is displayed.

### Field fortifications are virtually useless (+1 to +2 flat strength)
- **Location:** [`battle.ts`](../src/rules/combat/battle.ts) (`unitStrength`)
- **Mechanism:** The manual states that field fortifications "greatly increase" defense. However, the calculation is:
  ```ts
  st = fac(10).divInto(10 + this.fort * 3).add(st).st();
  ```
- **The Bug:** Because it uses `.add(st)` instead of `.mul(st)` (inherited from an addition instruction in the original 6502 assembly), fort levels (1 to 4) add `(10 + fort * 3) / 10` = **+1.3 to +2.2 flat strength points**.
- **Impact:** In combats where army strengths are in the hundreds or thousands, field fortifications provide virtually zero defensive value.
- **Rules fix:** `dig-in`: the fort level multiplies the defender's strength.

### Computer defender retreats only if the south square is free
- **Location:** [`setup.ts`](../src/rules/combat/setup.ts) (`computerOrders`)
- **Mechanism:** When the computer is defending and decides whether to order `RETREAT` or `STAND`, it checks 8 directions for a free retreat destination.
- **The Bug:** The loop variable `dir` is never passed to `dtOffset` (variable `V9442` was left at 0). Every single one of the 8 iterations checks `dtOffset(0)`: offset `(0, +1)`, which is **the square directly to the South**.
- **Impact:** If the square to the south is blocked (water, mountain, neutral border, friendly unit/overstack, or map edge), the AI always chooses `STAND`, even if North, East, and West are wide open. Conversely, if the south square is open, it orders `RETREAT` even if surrounded on all other sides.
- **Exploit:** A human player can force computer armies to stand and fight to the death simply by placing any blocking unit or utilizing terrain directly south of them.
- **Rules fix:** `computer-retreat`: the computer looks in all eight directions.

### Computer AI defending dragons always choose Dragon Fear
- **Location:** [`setup.ts`](../src/rules/combat/setup.ts) (`computerDragons`)
- **Mechanism:** For defending dragons, the AI checks:
  ```ts
  return r > 75 - 25 * (this.defTroops > 100 ? 1 : 0) ? 1 : 0;
  ```
- **The Bug:** `r` is a float in the range `[0, 1)`, so it is never greater than 50 or 75.
- **Impact:** Computer-controlled dragons on defense **always select Dragon Fear (0)** and never choose Attack (1). Combined with the dragon loss formula below, defending computer dragons cannot be killed without Dragonlances or a dragon duel.
- **Rules fix:** `dragon-fear`: the 50 and 75 are read as percentages.

### Dragons cause extra casualties to their own side
- **Location:** [`battle.ts`](../src/rules/combat/battle.ts) (`battleLosses`)
- **Mechanism:**
  - For the attacker: `extra = 30 + attDragons * 15` is added directly into the attacker's own casualty base (`v9447`). Bringing attacking dragons inflates the casualties suffered by the attacking force.
  - For the defender: `defLoss = base + 2 * defDragons * (defLoss < 99)` adds casualties directly into the defender's own casualty pool (`defLoss`), because `defLoss` is read on the right-hand side before being set.
- **Impact:** The code intended dragons to inflict extra casualties on the *opposing* side, but added them to their own side's casualty pool instead.
- **Rules fix:** `dragon-losses`: the defender's dragons add to its losses only while those are below 99, as the formula's test meant.

---

## 2. Unit & faction imbalances

### Dragon immortality via Dragon Fear
- **Location:** [`battle.ts`](../src/rules/combat/battle.ts) (`dragonLosses`)
- **Mechanism:** In `dragonLosses()`, dragons only risk death if `exposed`:
  ```ts
  const exposed = this.wiped === 1 || this.enemyLances > 0 || s.peek(UN + 10 + this.role) === 1;
  ```
- **Imbalance:** When ordered to **DRAGON FEAR** (`UN + 10 + role === 0`), `exposed` is false. If the enemy has no Dragonlances, no dragons of their own, and does not wipe out the stack, **dragons take 0 losses**.
- **Minimal Loss Rule:** Furthermore ([`battle.ts`](../src/rules/combat/battle.ts)), an army of almost all dragons (<10 non-dragon troops) using Dragon Fear sets `minimal = 1`, which forces `pct = 1` (down from 100–150). Overall battle casualties drop to **1% of normal**. Since the Highlord starts with dozens of evil dragons and Whitestone starts with zero Dragonlances, Highlord dragon stacks are virtually indestructible early in the game.

### Flying Citadels take zero losses
- **Location:** [`battle.ts`](../src/rules/combat/battle.ts) (`unitLosses`) and [`setup.ts`](../src/rules/combat/setup.ts) (`findBattle`)
- **Mechanism:** Citadels have a fixed combat strength of 1 and take **zero losses** in battle:
  ```ts
  if (this.utype === 6) {
    this.loss = 0;
    this.recordLoss();
    return;
  }
  ```
- They cannot be eliminated even when trapped without a retreat path (`cannotMove`).
- Additionally, ground units cannot initiate an attack against a stack containing a Citadel if the Citadel is the last unit in the target square's slot list (fliers can attack, and ground units can attack if a non-citadel unit happens to be listed after it).

### Kender Taunt breaks multi-stack attacks (50% chance)
- **Location:** [`setup.ts`](../src/rules/combat/setup.ts) (`kenderTaunt`, `listAttackers`)
- **Mechanism:** If a defending stack contains even one Kender unit, there is a 50% chance Kender Taunt succeeds.
- **Impact:** Once triggered, only the first surrounding attacking stack joins the battle. The loop immediately terminates (`break`), leaving all other adjacent attacking armies out of the fight.

### Gnome Technology: Whitestone-exclusive and never halves
- **Location:** [`battle.ts`](../src/rules/combat/battle.ts) (`unitStrength`)
- **Faction Exclusivity:** Gnome Technology (item codes 1, 5, 11) is awarded exclusively to Whitestone via News Event 34. Because units can only transfer items to friendly units in the same square and destroyed units have their items wiped (never looted or captured), the Highlord can never legitimately acquire Gnome Technology. Applying the bonus strictly to Whitestone (`this.side === 1`) is therefore consistent with intentional faction asymmetry.
- **Discrepancy with the Manual:** The manual claims Gnome technology is unpredictable and can either *double* or *halve* combat strength. In reality, the code gives a **60% chance to double (×2)** and a **40% chance of no effect (×1)**. It **never halves** unit strength, making it an entirely positive, risk-free buff for Whitestone heavy units.

### Double-dipping item & leader/wizard bonuses
- **Location:** [`setup.ts`](../src/rules/combat/setup.ts) (`bonuses`, `addBonus`)
- **Mechanism:** Units are checked for bonus items and then for being a leader or wizard. When `addBonus()` is called during the item check, it passes the unit's type.
- **Impact:** If a leader or wizard carries a bonus item, their leadership rating or wizard bonus (+30%) is applied during the item check and then applied again during the leader/wizard check. A wizard holding an item grants a +60% side bonus instead of +30%.

---

## 3. Combat resolution & formula imbalances

### Extreme terrain & chokepoint multipliers
- **Location:** [`battle.ts`](../src/rules/combat/battle.ts) (`unitStrength`)
- **Defender bonuses:** Dwarven Fort +300% (4× strength), Fortress +200% (3× strength), Tunnels/Cities +150% (2.5× strength).
- **Attacker penalties:** Attacking across a river cuts strength in half (×0.5), stream (×0.7). Dragons attacking fortified squares have strength reduced to ×0.7.
- **Combined Effect:** A defender in a Dwarven Fort across a river holds an **8:1 effective strength multiplier** over the attacker.
- **AI Blind Spot:** The AI abort check ([`setup.ts`](../src/rules/combat/setup.ts)) only aborts attacks with low odds (<7) when the target is *not* fortified. Against heavily fortified positions, it never aborts on low odds, repeatedly ordering Light attacks into impenetrable chokepoints.

### Baseline 1.5:1 casualty disadvantage for attackers
- **Location:** [`battle.ts`](../src/rules/combat/battle.ts) (`battleLosses`)
- **Mechanism:**
  ```ts
  const base = fac(150).divInto(this.odds).mul(this.attLoss).int().st();
  ```
- At equal strength (1:1 odds, `odds = 100`), `defLoss = attLoss * 100 / 150 = 0.67 * attLoss`.
- **Impact:** The attacker takes 50% more casualties than the defender at 1:1 odds. An attacking army must achieve at least **1.5:1 odds (150%)** just to trade evenly in casualties.

### The 20-troop elimination cliff (severe penalty for split/smaller units)
- **Location:** [`battle.ts`](../src/rules/combat/battle.ts) (`unitLosses`)
- **Mechanism:** Any infantry, cavalry, pegasi, griffons, or draconians whose troop count drops below 20 (`troops < 1 + 19 * small`) are instantly reduced to 0 (killed outright).
- **Unit Splitting Asymmetry:** This creates a massive mathematical survival advantage for single consolidated units over multiple split units of equal total strength:
  - *Example:* Consider 100 total troops taking 65 casualties in combat.
    - **1 unit of 100 troops:** Leaves $100 - 65 = \mathbf{35\text{ troops}}$. Since $35 \ge 20$, the unit **survives**.
    - **2 units of 50 troops each:** Casualties split roughly evenly (~33 and ~32). Unit 1 is reduced to 17 troops ($17 < 20 \rightarrow \mathbf{0}$) and Unit 2 is reduced to 18 troops ($18 < 20 \rightarrow \mathbf{0}$). **Both units are completely wiped out (100% destruction of all 100 troops)** from the exact same combat result.
  - In addition, small elite units that start with low headcounts (e.g. pegasi or griffons starting with 25–30 troops) face existential risk: taking just 6–10 casualties results in total elimination.

### Flat casualty overhead per unit (penalizes multi-unit stacks)
- **Location:** [`battle.ts`](../src/rules/combat/battle.ts) (`unitLosses`)
- **Mechanism:** After proportional casualties are computed (`loss = sideLoss * troops / sideTroops`), the code adds a flat baseline overhead $t$ to **every unit that suffers losses**:
  ```ts
  let t = fac(this.rnd()).mul(3).st();
  t = fac(this.enemyTroops > 100 ? 1 : 0).mul(t).add(1).st();
  const q = 130 - this.quality * 10;
  this.loss = fac(100).divInto(q).mul(this.loss).add(t).int().st();
  ```
- **Impact:** The parameter $t$ is at least 1 (and 1 to 4 if enemy troops > 100). Because $+t$ is applied individually to each unit:
  - A single consolidated 100-troop unit absorbs $+t$ **once**.
  - A 2-unit army (50 + 50 troops) absorbs $+t$ on Unit 1 and $+t$ again on Unit 2, taking $+2t$ total flat overhead.
  - Splitting armies into more units increases the aggregate casualties suffered across the stack due to this repeated flat penalty.

### Cargo double-counting & immortal cargo
- **Location:** [`setup.ts`](../src/rules/combat/setup.ts) and [`battle.ts`](../src/rules/combat/battle.ts)
- **Mechanism:** Transported cargo is added to both the combat unit list and the cargo list (`NA + 560`). Both lists are summed in `defenderTotals()` and `attackerTotals()`.
- **Impact:** Cargo troops and items are counted twice, artificially inflating `sideTroops`. When casualties are distributed (`loss = sideLoss * troops / sideTroops`), this inflation reduces the casualties suffered per unit across the entire army.
- **Immortal Cargo:** If a flying transport is eliminated ([`battle.ts`](../src/rules/combat/battle.ts)), the cleanup loop tests if `unit === transport` in the cargo list. Because the cargo list contains cargo IDs rather than transport IDs, cargo units are never cleared and magically survive transport destruction.

### Chained "Attack Again" steamrolling
- **Location:** [`battle.ts`](../src/rules/combat/battle.ts) (`attackAgain`)
- **Mechanism:** Winning an attack with Heavy posture or overwhelming odds gives a high (or 100%) chance to trigger `attackAgain()`.
- **Impact:** This clears the attackers' `moved` flags and orders them to assault an adjacent enemy square. This can chain up to **10 consecutive attacks** in a single combat phase, allowing a strong army to punch through multiple defensive lines in one turn.

### Fatigue: an intended wargame mechanic and natural brake
- **Location:** [`battle.ts`](../src/rules/combat/battle.ts)
- **Design Intent:** The manual explicitly defines this mechanic: *"Fatigue ranges from 0 (rested) to 24 (exhausted). Each point costs −4% combat strength, and entering combat with 0 OP costs −20%."* Unlike programming bugs, this is an intentional wargame design intended to simulate combat exhaustion and supply strain. Units recover fatigue during the Status phase by resting with unused OP.
- **Interaction with Chained Attacks:** Because every battle adds +4 fatigue (+6 if retreating), chained "Attack Again" assaults are a high-risk double-edged sword. By the 3rd consecutive combat, attackers drop to 52% strength, and by the 5th or 6th, they drop to 20% and eventually 4% strength. While massive dragon stacks or attacks against tiny remnants can steamroll several squares, blitzing into a fresh enemy army or a fortified square will cause an exhausted force to collapse.

---

## 4. Naval combat (Module J) oddities

- **Location:** [`naval.ts`](../src/rules/combat/naval.ts) (`round`)
- **Coarse Odds Classes:** `INT(moving / other)` is evaluated before multiplying by 100. This collapses the odds ratio into integer multiples (0, 100, 200, 300), completely skipping classes 2 and 3. (Rules fix `sea-odds`: the exact ratio.)
- **Moving Fleet Size Dictates Both Sides' Hits:** The base hit pool for both sides is derived from `V9296` (the moving side's fleet size). The defending fleet's size has virtually no bearing on the base damage it inflicts. (Rules fix `sea-hits`: each side's hits grow with the enemy's ships.)
- **Concentrated Losses:** All hits suffered by a side in a combat round are concentrated entirely on a single fleet chosen at random, rather than being spread across the fleet stack.
