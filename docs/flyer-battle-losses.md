# Flyer Battle Losses: The Combat Mechanics of Pegasi and Griffons

In *War of the Lance*, committing non-dragon flying units—**Griffons** (`utype === 4`) and **Pegasi** (`utype === 3`)—to pitched land combat often results in disproportionately catastrophic casualties while contributing negligible combat power.

This document details the exact mathematical formulas from the game engine ([`src/rules/combat/battle.ts`](../src/rules/combat/battle.ts), module H, and [`src/rules/reinforcements/reinforcements.ts`](../src/rules/reinforcements/reinforcements.ts), module A) that produce this effect, explaining why flyers function as unintended "damage sponges" in battle.

---

## 1. Universal Quality 1 and the Halved Strength Penalty

According to the game manual and verified across the scenario/campaign unit data tables, **all nations' griffon and pegasus units start at Quality 1**.

### Base Strength Formula
In [`battle.ts`](../src/rules/combat/battle.ts), unit combat strength is calculated as:
$$\text{divisor} = 1 + (\text{utype} == 3 \lor \text{utype} == 4 \ ?\ 1 : 0)$$
$$\text{Base Strength} = \frac{\text{Quality}}{\text{divisor}} \times \text{Troops}$$

- For infantry and cavalry, $\text{divisor} = 1$.
- For pegasi and griffons, $\text{divisor} = 2$ (**their combat strength is automatically halved**).

Combined with universal **Quality 1**, each individual pegasus or griffon has an effective strength multiplier of:
$$\frac{1}{2} = \mathbf{0.5\text{ strength per troop}}$$

### Lack of Racial Terrain Bonuses
Ground units often benefit from substantial racial terrain multipliers (e.g. Silvanesti Elves get $\times 1.3$ in forests, Dwarves get $\times 1.2$ in mountains; [`battle.ts`](../src/rules/combat/battle.ts)). Griffons and pegasi are coded as beast races (`race === 22`), disqualifying them from national/racial terrain bonuses. While they do receive a minor $+10\%$ open-ground bonus ($\times 1.1$), their overall combat power remains remarkably low.

### Concrete Strength Comparison:
| Unit | Type | Troops | Quality | Multipliers | Final Strength |
|---|---|---|---|---|---|
| **Silvanesti Elf Infantry** | Infantry (0) | 190 | 3 | $190 \times 3 \times 1.3\text{ (forest)}$ | **741** |
| **Ogre Infantry** | Infantry (0) | 145 | 4 | $145 \times 4$ | **580** |
| **Silvanesti Griffon** | Griffon (4) | 240 | 1 | $240 \times (1 / 2) \times 1.1\text{ (open)}$ | **132** |
| **Solamnic Pegasus** | Pegasus (3) | 25 | 1 | $25 \times (1 / 2) \times 1.1\text{ (open)}$ | **13** |

A full unit of 240 griffons contributes **less than one-fifth** the combat power of an elf infantry unit, and an elite pegasus unit contributes virtually nothing to the battle line.

---

## 2. Why Flyers Suffer Catastrophic Losses

When an army takes casualties in battle, losses are resolved individually in [`battle.ts`](../src/rules/combat/battle.ts). The mathematical pipeline severely penalizes flyers in two distinct steps:

### Step A: Headcount-Based Casualty Partitioning
$$\text{Base Loss} = \text{Total Side Casualties} \times \frac{\text{Unit Troops}}{\text{Total Army Troops}}$$

Casualties are distributed purely by **raw troop headcount**, completely ignoring combat strength or unit quality.

*Example (2 Silvanesti Elf Infantry + 2 Silvanesti Griffons vs. 2 Ogre Infantry):*
- 2 Elf Infantry: $190 + 190 = 380\text{ troops}$ (Total Strength: $1,482$)
- 2 Griffons: $240 + 240 = 480\text{ troops}$ (Total Strength: $264$)
- **Total Army:** $860\text{ troops}$ (Total Strength: $1,746$)

Notice the disparity:
- The Griffons represent **55.8% of the army's troop headcount** ($480 / 860$).
- But the Griffons contribute only **15.1% of the army's combat strength** ($264 / 1,746$).

Because damage is partitioned by headcount, **more than half (55.8%) of all incoming casualties are dumped directly onto the fragile griffons**.

### Step B: The Quality 1 Casualty Penalty (+20%)
In [`battle.ts`](../src/rules/combat/battle.ts), each unit scales its allocated casualties based on its quality:
$$\text{Loss} = \text{Base Loss} \times \frac{130 - (\text{Quality} \times 10)}{100} + t$$

- High-quality units suffer fewer losses (e.g. Quality 5 takes only $80\%$ of its share).
- Quality 3 units take $130 - 30 = 100\%$ of their share.
- **Flyers (Quality 1):** Take $\frac{130 - 10}{100} = \mathbf{120\%}$ of their casualty share.

Flyers suffer an **extra $+20\%$ casualty penalty** on top of their already disproportionate headcount share, followed by a flat baseline casualty overhead $t$ ($1$ to $4$ troops).

### The Battle Outcome
In the example above, if the Whitestone army takes 100 casualties:
- **Elf Infantry 1:** ~24 casualties
- **Elf Infantry 2:** ~24 casualties
- **Griffon 1:** ~36 casualties
- **Griffon 2:** ~36 casualties

The two griffon units absorb **72 out of the 100 casualties**, acting as massive damage sponges while doing negligible damage in return.

---

## 3. The Long-Term Consequences: Permanent Attrition

While regular ground troops can recover from battle fatigue and attrition, flyers suffer three long-term mechanical penalties:

### A. Zero Replacements Forever
In [`src/rules/reinforcements/reinforcements.ts`](../src/rules/reinforcements/reinforcements.ts), the replacement phase explicitly filters out flyer unit types (`docs/rules/reinforcements.md`, Part 10):
```ts
if (!(owner !== side || (type > 2 && type < 8) || u === 147 || u === 148)) {
```
Unit types 3 through 7 (pegasi, griffons, dragons, citadels, leaders) are barred from receiving replacement troops. Ground infantry and cavalry regenerate troops every turn; **any griffon or pegasus lost in combat is gone permanently for the entire game**.

### B. Inability to Gain Experience / Quality
In [`battle.ts`](../src/rules/combat/battle.ts), units have a post-battle chance to gain $+1$ quality if `RND * (98 + turn / 6) > 94`. However, the check is restricted to:
```ts
if (this.v93FA > 94 && this.quality < 7 && (this.utype < 2 || this.utype === 7 || this.utype === 8))
```
Only infantry (`0`), cavalry (`1`), draconians (`8`), and leaders (`7`) can level up. **Pegasi (`3`) and griffons (`4`) can never gain quality**. They remain permanently locked at Quality 1, forever trapped with halved strength and the $+20\%$ casualty penalty.

### C. The 20-Troop Elimination Cliff
In [`battle.ts`](../src/rules/combat/battle.ts), `small` units are instantly reduced to 0 if their headcount falls below 20:
```ts
const small = this.utype < 2 || this.utype === 3 || this.utype === 4 || this.utype === 8 ? 1 : 0;
if (this.troops < 1 + 19 * small) {
  this.troops = 0;
  this.loss = this.before;
}
```
Both pegasi and griffons are classified as `small`. For **Pegasi** (which typically start with only 25 to 30 troops), losing merely 6 to 11 troops causes the entire unit to fall below 20 and be **instantly eliminated from the game**.

---

## 4. Tactical Summary & Intended Role

In *War of the Lance*, non-dragon flyers are not designed as frontline brawlers:
- **Intended Role:** They are **operational airborne transports and raiders**. With flying movement (movement class 2), they ignore terrain movement costs, fly across oceans, coasts, and mountain barriers, and possess `carrying: 1` to airlift heavy ground infantry behind enemy lines or directly onto undefended enemy capitals.
- **The Pitched Battle Trap:** Committing Griffons or Pegasi alongside ground armies into frontal land battles is a tactical disaster. Due to their high troop headcounts, halved base strength, universal Quality 1 rating, $+20\%$ casualty penalty, and total lack of replacements, they will absorb the majority of the army's casualties and suffer permanent, irreversible destruction.
