# How the computer Highlord plays

A plain-English description of the computer opponent in War of the Lance, as the
original's code has it. It is read from the original's modules, and the remake is checked against
the original move for move:
- B: objectives;
- C: moves;
- E: diplomacy;
- F: battle orders;
- J: sea battles;
- K: subversion;
- W: quests.

Figures are the code's own. The technical account, with label numbers and formulas, is
`docs/rules/ai.md`.

Nations are numbered alphabetically in the game: 0 Blode, 1 Caergoth, 2 Goodlund,
3 Gunthar, 4 Hylo, 5 Kaolyn, 6 Kern, 7 Khur, 8 Kothas, 9 Lemish, 10 the Maelstrom (the
Blood Sea), 11 Mithas, 12 Neraka, 13 Nordmaar, 14 Northern Ergoth, 15 Palanthus,
16 Qualinesti, 17 Sanction, 18 Silvanesti, 19 Solanthus, 20 Tarsis, 21 Thorbardin,
22 Throtyl, 23 Vingaard, 24 Zhakar. The four knight countries are Caergoth, Gunthar,
Northern Ergoth and Solanthus.

## In one paragraph

The computer Highlord is a methodical, defensive-first player with one offensive aim at a
time. Every turn it first makes sure Neraka and its own nations are guarded. Then, if it
feels strong enough, it picks the next country on a fixed invasion list and sends a force
sized to the defenders it finds there. It moves units along a fixed network of route points,
attacks only where its local odds pass a threshold that depends on how strong it feels
overall, and keeps its weak units back as reserves. It works its plans out afresh every
turn, and doesn't co-ordinate one front with another.

## 1. The game plan, chosen once

At the start of every game the computer picks one of four **strategies**: two in the
scenario (50/50), all four in the campaign (about 30/30/20/20). A strategy is just two
ordered lists of nations:
- an **invasion list**, the order in which it attacks countries;
- a **diplomacy list**, the order in which it courts neutral nations.

Invasion lists, as they begin (each continues through the rest of the map):

| Strategy | Invasion order |
|---|---|
| 0 | Khur, Nordmaar, Goodlund, Silvanesti, Throtyl, Lemish, Solanthus, Vingaard, Palanthus, Caergoth, Northern Ergoth, … |
| 1 | Khur, Silvanesti, Goodlund, Nordmaar, Throtyl, Lemish, Solanthus, Vingaard, Palanthus, Caergoth, Hylo, … |
| 2 (campaign) | Khur, Nordmaar, Goodlund, Throtyl, Lemish, Solanthus, Vingaard, Palanthus, Caergoth, Northern Ergoth, Gunthar, … |
| 3 (campaign) | Nordmaar, Throtyl, Lemish, Solanthus, Vingaard, Palanthus, Caergoth, Northern Ergoth, Gunthar, Hylo, Sanction, … |

So the Highlord always starts close to home (Khur, Nordmaar, Goodlund, Throtyl, Lemish).
It then turns west towards Solanthus, Vingaard and Palanthus and the knight countries.
Silvanesti comes early in strategies 0 and 1 and late in 2 and 3. Kaolyn and the
Maelstrom are never invasion targets.

The diplomacy lists start with the nations that naturally lean towards the Highlord:
Khur, Kern, Blode, Mithas and Kothas, or Throtyl and Lemish first in strategy 3. They end
with the elven and western nations (Qualinesti, Silvanesti, Hylo).

## 2. How bold it feels: the strength ratio

Every turn the computer adds up both sides' total strength. Troops are adjusted for
fatigue and quality, and each leader, wizard and dragon counts for a lot. The ratio sets
an **aggression level** from 0 to 8:

| Highlord ÷ Whitestone strength | Level | What it means |
|---|---|---|
| under about 0.9 | 0–3 | No invasion this turn: it guards, holds and picks off weak spots |
| about 0.9 or more | 4 or more | It invades the next country on its list, and contests Silvanesti and Solanthus |
| about 1.7 or more, or Whitestone has no dragons | 8 | Maximum |

The level divided by 3 (0, 1 or 2) is its **boldness** in battle: whether it attacks a
stack, and whether it stands or counterattacks when attacked.

## 3. Each turn: deciding what every unit should do (module B)

The computer works down a list of priorities. Each one claims nearby units until enough
strength is gathered, judged against the enemy strength it finds around the place and
growing as the game goes on.

1. **Defend Neraka**, the Highlord's capital, first.
2. **Defend its own and allied nations**, each in turn.
3. **Hold captured capitals:** any Whitestone-allied nation whose capital a Highlord unit
   stands on gets that square held.
4. **Invade** (level 4 or more): the first nation on the invasion list that is neutral or
   on Whitestone's side.
   - A knight country is only chosen when Whitestone units are within 2 squares of its
     capital.
   - The force is about three times the strength found there (twice above 500), capped
     at 70% of the Highlord's free strength.
   - Against a neutral it sends a fixed 600 (400 against Palanthus).
   - Wizards and dragons are added until the force is big enough.
5. **Snap up a weak capital:** the first Whitestone capital (in nation order, not the
   invasion's, the Maelstrom's, Silvanesti's or Solanthus's) that is weakly held is the one
   it goes for, one a turn.
   - Held by 90 strength or less within 3 squares: if Highlord units are within 4, a
     300-strength force gathers from them, and a dragon or two (and a wizard when Whitestone
     has the initiative) are sent as well; with no Highlord unit within 4, nothing is sent.
   - With no Whitestone unit within 3 (except Caergoth's, Gunthar's and Northern Ergoth's,
     which are passed over): no force gathers, whatever Highlord units are near; only a
     dragon or two (and a wizard when Whitestone has the initiative) are sent to it.
6. **Contest Silvanesti and Solanthus** (level 4 or more): the key squares around
   Silvanesti's capital (while it is the invasion's target), the square next to Solanthus's
   capital (once a Highlord unit has stood on that capital unchallenged), and the Clerist Tower are
   attacked if Whitestone holds them and does not also hold the capital, or held otherwise.
   Silvanesti's first key square, (49, 41), is the exception: it is attacked whenever
   Whitestone holds it, whoever holds the capital.
   The Clerist Tower is only contested while its garrison (unit 200) is Whitestone's and
   Highlord units are within 5 of it.
7. **Everyone else:**
   - Infantry, cavalry and Draconians in the far west stay put.
   - Kaolyn's, Lemish's and Throtyl's units go home.
   - Weak units (fewer than 50 troops, other than dragons, citadels, leaders and
     wizards), fleets, ground units in the far east and any past the first 40 become
     **reserves**. Fleets are left to the fleets' own orders (item 8). Reserves in the far
     east (east of column 62) go to their own nation's capital. The others go to the nearest
     safe capital of the Highlord's allies and conquests, or route point: no enemy closer
     than a friend, and not already crowded.
   - The rest are sent on. Dragons, wizards and most Draconians go to the invasion (when
     it is Silvanesti, every free unit goes to the squares south of its capital). Blode's
     units go to Zhakar's capital (strategies 2 and 3) or towards Silvanesti (0 and 1), or
     to Blode's capital while Zhakar (strategies 2 and 3) or Silvanesti (0 and 1) is
     neutral; the others go towards the next
     target.
8. **Fleets** head for a fixed coastal square by the invasion target. On the way they
   pick up infantry, cavalry or Draconians with attack, reserve or free orders, to ferry
   them there.

Finally each unit's goal is turned into a **next waypoint**. The map is divided into 14
regions, and a table says which of 35 route entries to follow to get from one region to
another, so armies follow fixed roads. Only infantry, cavalry, Draconians and leaders take
the roads; one already next to its goal goes straight there. The citadels always head for
Neraka.

## 4. Moving (module C)

Units move one class at a time:
1. ground troops;
2. pegasi and griffons;
3. dragons and citadels;
4. leaders and wizards;
5. fleets.

Each unit steps towards its target, and once there towards its waypoint:
- If the way is blocked (enemy, full square, impassable terrain, a neutral country), it
  tries up to six other directions from a fixed preference list, never straight back.
- It stops when it arrives, runs out of movement points, stalls (less than 2 squares'
  progress in 4 steps), or would end on a square where it may not stop.
- In an enemy's zone of control it is cautious: always when it has few movement points
  left, and 70% of the time otherwise, it stops unless its goal is still more than 3
  squares away.
- Dragons, wizards and cavalry push on; other units half the time.
- If its goal turns out to be occupied (by the enemy, or by its own units), it usually
  picks another square next to it (wizards, and units nearly out of movement, don't).
- Dragons, leaders and wizards may first pick a free square of their own near their
  objective.

Fleets sail between fixed points in 9 sea regions towards the invasion's landing square.
There they unload one unit onto free land. An empty fleet elsewhere, off the open sea, takes
one foot unit aboard from next to it.

## 5. Whether to attack (module C, after moving)

For every Whitestone stack next to Highlord units it compares strengths:
- Fortified stacks are looked at first, then the rest.
- Attacking on a river or stream weakens the attackers (−30% / −20%).
- Every Highlord unit next to the stack joins in, except:
  - fleets;
  - very weak infantry;
  - units already sent against another stack this turn, unless that stack is on a fort
    (and then half the time).

It attacks if its total reaches:

| Boldness (level ÷ 3) | Highlord ÷ Whitestone overall | Open ground | Fortified square |
|---|---|---|---|
| 0 (feeling weak) | under about 0.7 | 2× the defenders | the defenders' strength |
| 1 | about 0.7 to 1.3 | 1.3× | 0.8× |
| 2 (feeling strong) | about 1.3 or more | 0.6× | 0.6× |

So the Highlord is, perhaps surprisingly, **readier to assault forts than troops in the
open**. Fort defenders count double, but the bar is set lower.

Two exceptions:
- On open ground, dragons alone, with no ground troops beside them, never start an
  attack.
- On open ground next to Solanthus's capital (around square 26, 20) it attacks with any
  force over 50.

## 6. In battle (module F)

The computer reads the battle screen's troop counts. Those are fuzzed by up to ±30%, the
same fuzz a human sees, so it misjudges too. Its "odds" are 10 × its strength ÷ the
enemy's.

- **When attacking:**
  - HEAVY if it is stronger (odds over 10), otherwise LIGHT.
  - It aborts if it is clearly weaker (odds under 7) and the target isn't fortified.
  - It also aborts, usually, when it brought few troops but some dragons against a big
    fortified stack.
  - A computer attacker always advances after a win.
- **When defending:**
  - It counterattacks if the attacker is under half its strength and it is feeling bold
    (boldness 1 or 2).
  - It stands if fortified, or if the attacker is less than 2.5× / 2× / 1.5× its strength
    (by boldness).
  - Otherwise it retreats, if the square to its south is free (see the quirks).
- **Dragons:**
  - Attacking dragons attack when the target is fortified, or sometimes when the
    computer brought over 150 troops.
  - Defending dragons always use Dragon Fear (see the quirks).

## 7. At sea (module J)

A sea battle goes round by round. After each round the computer withdraws if outmatched:
- as the side that moved, if it is weaker than the enemy times a random 0.7–1.2;
- as the other side, if the enemy is stronger than it by that factor.

If the enemy withdraws, it always pursues. It never sails into the Maelstrom.

## 8. Diplomacy (module E)

- **Alliances:** each turn it tries to win over the most promising neutral that already
  leans its way (allegiance 110 or more on the 0–200 scale). It takes that candidate
  70–90% of the time (always on turn 1), otherwise the next most promising.
- **War:** it declares war on the first neutral nation on its invasion list, a knight
  country only if it has 3 or more units within 7 squares of the capital. If the first
  nation is already Whitestone's ally:
  - half the time it looks at the next nation on the list, and declares war on it if it
    is neutral and the Highlord has 6 or more units near its capital;
  - otherwise, when that ally is Solanthus or Vingaard, a quarter of the time it does
    the same with Lemish, Kaolyn or Vingaard.
- **Diplomats** go down the diplomacy list to the neutrals that are still undecided
  (allegiance between 70 and 170, a wider band when few neutrals are left). Each nation
  gets diplomats until its diplomatic pressure reaches a random target.

## 9. Subversion and quests (modules K and W)

- **Subversion:** on turns 1–22, while fewer than 6 of its units are on patrol, it may
  send one of a fixed few infantry units on subversion patrol: Neraka's 8th Mercenaries
  and 4th Baaz Draconians, two Blode ogre units, two Khur units, and one more. The chance
  is about 20 ÷ (10 × turn + 25 × patrols), so it is high on the first turns and soon
  small.
- **Quests:** its heroes' choices (rest, seek aid, rejoin and so on) are random rolls,
  weighted towards the middle options.

## 10. Its built-in advantages

- A computer side gets **+2 on its replacement rate**: more troops back each turn than a
  human side with the same option.
- The **level of play** option (1–5) doesn't change any of the computer's decisions. It
  only weights combat results.

## 11. Quirks in the original, and what a player can use

These are in the original's code. The remake's classic play keeps them; each is also a
bug fix in the Options (`src/engine/fixes.ts`; the last is a stray read,
`docs/stray-reads.md`), on by default.

- **It never falls back on Neraka.** The code has a plan to pull every free unit back to
  Neraka when Whitestone has more than 500 strength within 4 squares of it and a dragon
  anywhere, but the test can never be true. Neraka is only ever defended by its priority-1
  allotment. With the fix (`neraka`), the free units fall back and the invasion waits that
  turn.
- **Defending dragons always use Dragon Fear,** because the code compares a random number
  between 0 and 1 with 50 or 75.
- **Whether a defender may retreat depends on the square to its south.** Before ordering
  RETREAT, the computer checks for a free square to retreat to, but its loop never sets
  the direction, so it checks the square to the south eight times. If that one square is
  blocked it stands, even with open ground all around; if it's free it retreats. Where
  its units then go is chosen properly, from all eight neighbours, and heavy losses still
  force a retreat whatever it ordered.
- **Interception stops after the first patrol sails in.** Once an enemy patrol has sailed
  up to one of the moving side's fleets in a movement phase, the original looks up the
  rest of that side's fleets from the wrong memory, so they get no interception check.
  The remake checks them, as the code intended.

What a player can exploit:
- Its roads are fixed, so its armies arrive by predictable routes, and blocking a route
  point slows a whole army.
- It only invades when it feels at least about 90% as strong as Whitestone. Keeping the
  overall balance, especially in dragons, holds it back.
- It garrisons fixed places in a fixed order. Anything not on its lists is defended
  only by whoever happens to be nearby.
- On open ground it attacks only at a large advantage unless it feels strong. But it is
  readier to attack forts, so a fort is not the safe haven it looks.
- It doesn't co-ordinate: units join an attack only if they happen to stand next to the
  target after moving.
- When the computer is defending, a blocked square to its south stops it ordering a
  retreat, so it stays to fight.
