# Battle Combat Charts (100 vs 100 Troops)

This reference document provides mathematical battle resolution tables generated directly from the combat formulas in [`src/rules/combat/battle.ts`](../src/rules/combat/battle.ts) (module H) and [`src/rules/combat/setup.ts`](../src/rules/combat/setup.ts) (module F).

All engagements assume:
- Standard ground infantry units (no dragons, lances, or fliers).
- 100 troops attacking vs. 100 troops defending.
- Neutral season (non-winter), neutral level of play (Level 3, $\times 1.0$), and 0 fatigue.
- Attacker orders **HEAVY** (the default human and aggressive AI posture).
- The original's formulas, with the remake's rules fixes off (`src/engine/fixes.ts`; `attacker-losses` changes the attacker's losses, `dig-in` a dug-in defender's).

---

## 1. Troop Quality Cross-Chart (Open Ground)

This table shows the expected casualties on each side across all quality combinations ($Q = 1$ to $Q = 7$) on even footing (open ground, defender orders **STAND**).

Format in each cell: **`Attacker Losses / Defender Losses`**

| Attacker Quality | Def $Q=1$ | Def $Q=2$ | Def $Q=3$ | Def $Q=4$ | Def $Q=5$ | Def $Q=6$ | Def $Q=7$ |
|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| **$Q_{att} = 1$** | 31 / 20 | 31 / 9 | 31 / 9 | 31 / 8 | 31 / 7 | 31 / 6 | 31 / 5 |
| **$Q_{att} = 2$** | 28 / 41 | 28 / 18 | 28 / 11 | 28 / 8 | 28 / 7 | 28 / 6 | 28 / 5 |
| **$Q_{att} = 3$** | 26 / 62 | 26 / 28 | 26 / 17 | 26 / 11 | 26 / 8 | 26 / 6 | 26 / 5 |
| **$Q_{att} = 4$** | 23 / 87* | 23 / 37 | 23 / 23 | 23 / 15 | 23 / 11 | 23 / 8 | 23 / 6 |
| **$Q_{att} = 5$** | 22 / 100† | 21 / 47 | 21 / 28 | 21 / 19 | 21 / 14 | 21 / 10 | 21 / 7 |
| **$Q_{att} = 6$** | 19 / 100† | 18 / 57 | 18 / 35 | 18 / 23 | 18 / 16 | 18 / 12 | 18 / 9 |
| **$Q_{att} = 7$** | 17 / 100† | 16 / 66 | 16 / 40 | 16 / 27 | 16 / 19 | 16 / 14 | 16 / 10 |

*\* At $Q_{att}=4$ vs $Q_{def}=1$, high variance frequently pushes the defender past 80 casualties into the 20-troop elimination cliff.*  
*† At $Q_{att} \ge 5$ vs $Q_{def}=1$, the attacker odds ($\ge 500$) trigger the wipeout threshold (`defLoss >= 90`), resulting in **100% total annihilation** of the defender.*

### Key Insights from the Quality Cross-Chart:
1. **Attacker Losses Depend on Attacker Quality, Not Defender Quality:**  
   Across any given row, attacker casualties remain almost identical regardless of how elite the defender is. This is because base attacker casualties ([`battle.ts`](../src/rules/combat/battle.ts)) are derived strictly from attacker troop count and army size, scaling down only via attacker quality ($(130 - 10 \times Q_{att}) / 100$).
2. **The 1.5:1 Attacker Disadvantage at Equal Quality:**  
   When both sides have equal quality ($Q=1$ vs $Q=1$, $Q=3$ vs $Q=3$, etc.), the attacker always takes roughly **50% more casualties** than the defender (e.g. 26 vs 17 at $Q=3$).
3. **The Minimum Odds Floor (Odds = 50):**  
   Combat odds cannot drop below 50 ([`battle.ts`](../src/rules/combat/battle.ts)). When high-quality defenders face low-quality attackers, the defender's losses bottom out once odds hit 50.

---

## 2. Fortification Combat Charts (100 vs 100 Troops, Even Quality)

In fortifications, the code evaluates posture and terrain bonuses as follows ([`battle.ts`](../src/rules/combat/battle.ts)):
- **STAND (`UN + 12 === 1`):** Defender retains **100%** of the fortification bonus. Combat intensity is normal (`posture% = 100%`).
- **The 50% Reduction Options:**
  - **COUNTERATTACK (`UN + 12 === 2`):** Fortification bonuses $> 50\%$ are **halved** (reduced by 50%). Combat intensity increases sharply (`posture% = 150%`).
  - **RETREAT (`UN + 12 === 0`):** Fortification bonuses $> 50\%$ are **halved** (reduced by 50%). Overall battle intensity drops to `posture% = 30%`, and retreating infantry take the retreat casualty factor ($(120 - 2 \times Q)/100$).

### Baseline Quality 3 (Standard Army Troops, e.g. Elves/Knights)
*100 Attackers ($Q=3$) vs. 100 Defenders ($Q=3$)*

| Fortification Type | Base Bonus | Posture Option | Effective Fort Bonus | Combat Odds | Attacker Losses | Defender Losses |
|---|:---:|---|:---:|:---:|:---:|:---:|
| **Open Ground** | $+0\%$ | **STAND** | $+0\%$ | 100 | **26** | **17** |
| | | **COUNTERATTACK** | $+0\%$ | 100 | **39** | **26** |
| | | **RETREAT** | $+0\%$ | 100 | **8** | **5** |
| **Mountain Pass** | $+50\%$ | **STAND** | $+50\%$ | 66 | **26** | **11** |
| *(or Tunnel Entrance)* | | **COUNTERATTACK** | $+50\%$ *(not $>50\%$)* | 66 | **39** | **17** |
| | | **RETREAT** | $+50\%$ *(not $>50\%$)* | 66 | **8** | **4** |
| **City / Tower / Tunnel** | $+150\%$ | **STAND** | $+150\%$ | 50* | **26** | **9** |
| *(Port/Fortified City)* | | **COUNTERATTACK** | $+75\%$ *(halved)* | 57 | **39** | **15** |
| | | **RETREAT** | $+75\%$ *(halved)* | 57 | **8** | **3** |
| **Fortress** | $+200\%$ | **STAND** | $+200\%$ | 50* | **26** | **9** |
| | | **COUNTERATTACK** | $+100\%$ *(halved)* | 50* | **39** | **13** |
| | | **RETREAT** | $+100\%$ *(halved)* | 50* | **8** | **3** |
| **Dwarven Fort** | $+300\%$ | **STAND** | $+300\%$ | 50* | **26** | **9** |
| | | **COUNTERATTACK** | $+150\%$ *(halved)* | 50* | **39** | **13** |
| | | **RETREAT** | $+150\%$ *(halved)* | 50* | **8** | **3** |

---

### Quality 4 (Elite Troops, e.g. Ogres / High-Tier Knights)
*100 Attackers ($Q=4$) vs. 100 Defenders ($Q=4$)*

| Fortification Type | Base Bonus | Posture Option | Effective Fort Bonus | Combat Odds | Attacker Losses | Defender Losses |
|---|:---:|---|:---:|:---:|:---:|:---:|
| **Open Ground** | $+0\%$ | **STAND** | $+0\%$ | 100 | **23** | **15** |
| | | **COUNTERATTACK** | $+0\%$ | 100 | **35** | **23** |
| | | **RETREAT** | $+0\%$ | 100 | **7** | **4** |
| **Mountain Pass** | $+50\%$ | **STAND** | $+50\%$ | 66 | **23** | **10** |
| *(or Tunnel Entrance)* | | **COUNTERATTACK** | $+50\%$ | 66 | **35** | **15** |
| | | **RETREAT** | $+50\%$ | 66 | **7** | **3** |
| **City / Tower / Tunnel** | $+150\%$ | **STAND** | $+150\%$ | 50* | **23** | **8** |
| *(Port/Fortified City)* | | **COUNTERATTACK** | $+75\%$ *(halved)* | 57 | **35** | **13** |
| | | **RETREAT** | $+75\%$ *(halved)* | 57 | **7** | **2** |
| **Fortress** | $+200\%$ | **STAND** | $+200\%$ | 50* | **23** | **8** |
| | | **COUNTERATTACK** | $+100\%$ *(halved)* | 50* | **35** | **11** |
| | | **RETREAT** | $+100\%$ *(halved)* | 50* | **7** | **2** |
| **Dwarven Fort** | $+300\%$ | **STAND** | $+300\%$ | 50* | **23** | **8** |
| | | **COUNTERATTACK** | $+150\%$ *(halved)* | 50* | **35** | **11** |
| | | **RETREAT** | $+150\%$ *(halved)* | 50* | **7** | **2** |

*\* Denotes that combat odds hit the minimum floor cap of **`odds = 50`**.*

---

## 3. Notable Tactical Revelations

1. **The "Fortress Cap" in 1-on-1 Battles (Odds Floor = 50):**  
   In an equal 100 vs 100 fight on **STAND**, a City ($+150\%$), Fortress ($+200\%$), and Dwarven Fort ($+300\%$) all yield the **exact same defender losses** (~9 losses at Q3, ~8 at Q4). Because combat odds cannot drop below 50 ($1:2$), any defense multiplier above $+100\%$ exceeds the odds floor.  
   *Where a Fortress or Dwarven Fort truly shines is when the defender is outnumbered 2:1, 3:1, or 4:1, keeping the odds clamped at 50 while a City would allow the attacker's odds to rise.*

2. **Counterattacking Inside Fortifications Is Costly:**  
   Choosing Counterattack inside a fortress cuts the fortification bonus in half and increases battle intensity to `150%`. The defender inflicts roughly $+50\%$ more casualties on the attacker, but also takes **up to 50% more casualties themselves** compared to simply standing.

3. **Retreat Minimizes Casualties Dramatically:**  
   Ordering Retreat in a fortification reduces incoming casualties down to ~2–3 troops, while the attacker still suffers 7–8 casualties. However, retreating units give up the fortification, gain $+6$ fatigue, and risk destruction if trapped by stacking limits.
