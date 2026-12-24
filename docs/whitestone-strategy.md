# A computer Whitestone: strategy

The original has no Whitestone AI: Whitestone is always human. This page is the design of a
computer Whitestone: a way of playing Whitestone, checked against the rules as the original's
code implements them (`docs/rules/`). The AI is built from it (`src/ai/`, listed in
`docs/ai-modules.md`), and each change is recorded here with its reasoning and its
measurements.

It is a new, optional layer, never part of the classic game: on the Play page it plays
Whitestone when the player chooses.

Coordinates are map squares (x 0–69 west to east, y 0–47 north to south).

## How it plays now (v28-legal)

Whitestone holds a **front in Solamnia**. Throtyl's and Lemish's capitals hold forward when
those nations side with it; behind them the line runs from Vingaard's city through Solanthus
to Kaolyn's dwarven fort, with 2-stacks on the open squares between. The western nations man
it: Caergoth and Palanthus by land, the island nations shipped there by Gunthar's and Northern
Ergoth's fleets, and Qualinesti's elves flown in by its pegasi. Reserves wait behind the line,
tired defenders swap with fresh ones, strong points sally at good odds, only the griffons
harry, and low-quality units train under LIGHT orders, against enemy stacks that can't gain
quality from it. Thorbardin's dwarves are shipped to Zhakar's shore beside Neraka and hold
the mountains there with Zhakar.
Diplomats work on the Maelstrom, Palanthus, Zhakar and Thorbardin, then Qualinesti or Tarsis.
The fleets fight only together, above 1:1 and in the west (west of Nordmaar); the dragons wait
at stations by the front's capitals; a wizard carries the items to the units sure to survive
the next attack. Silvanesti fights a doomed defence for delay and damage.

## The first plan, in one paragraph

Whitestone holds the west with a light hand and takes the war to Neraka. One unit of each
home country guards that country, and the rest go east **by land, north of Throtyl**, as
soon as they are ready, to a forward base at the tower north of Neraka. From there, and
from Zhakar in the south, it harries Neraka constantly: the assault is not a single blow
but steady pressure that builds until the capital and the tower beside it can be taken
together. Its diplomats work on the few neutrals that change the war: **Zhakar** for its
dwarves, who can fight in Neraka's mountains, and **Palanthus** and the **Maelstrom** for
their fleets, which hunt the Highlord's fleets. Griffons and pegasi carry troops rather
than fight. Silvanesti, which can't be saved, fights a delaying action that costs the
Highlord as much as it can.

It plays fair: it sees only what a human player would see (section 5), and it knows
nothing of how the computer Highlord thinks. How well it plays is a set of dials
(section 7).

## 1. What winning means

- **Instant victory:** Whitestone conquers Neraka by holding its capital, the fortified
  city at **(41, 21)**, and the tower to its north-west at **(40, 18)**, at the turn's
  conquest check (`docs/rules/turn.md`).
- **Instant defeat:** the Highlord conquers all four knight countries (Caergoth, Gunthar,
  Northern Ergoth, Solanthus) plus the Clerist Tower. The checked places are their
  capitals and the Clerist Tower squares **(25, 15)** and **(25, 21)**.
- **On points, after 30 turns:** +200 for every nation allied to or conquered by
  Whitestone, −200 for every one on the Highlord's side, plus the enemy's losses since the
  start (1 a trooper, 2 for cavalry, pegasi and griffons, 5 a ship, 100 a dragon or
  leader, 200 a citadel or wizard). So each neutral won over is worth as much as 200
  enemy infantry killed, and an alliance also keeps it from the Highlord.

## 2. The lie of the land

- **Whitestone's home** is the west: the knight countries, Vingaard (around 28, 15),
  Palanthus (25, 12) on the north coast, the Clerist Tower (25, 15), and Kaolyn and Lemish
  around (27–30, 23).
- **Throtyl** (around 33, 19; its city at 34, 17) sits squarely between Solamnia and
  Neraka. It starts neutral and leans to the Highlord (allegiance 135–138 of 200).
  **Whitestone can't enter a neutral country and, unlike the Highlord, can't declare war**,
  so Throtyl is a wall.
- **The northern corridor:** north of Throtyl, around y 12–16 from x 29 to the edge of
  Neraka, is land that belongs to no country, open to both sides. It holds two unowned
  forts, a **tower at (35, 12)** and a **fortified city at (38, 12)**, natural staging
  posts (3 units a square in the city, a recovery bonus, fort strength for whoever holds
  them).
- **Neraka** (around 37–44, 15–25) is a maze: its squares alternate with mountains.
  Only units of the mountain nations (Blode, Kaolyn, Kern, Thorbardin, Zhakar), fliers and
  wizards may enter mountains. Everyone else must thread the open squares, where enemy
  zones of control cost +3 OP a step. Its **tower (40, 18)** is the nearest of the two
  places that must be held to win.
- **Zhakar** (around 39–43, 24–33; its dwarven fort at 41, 27) is Neraka's southern
  neighbour and mostly mountains. Its 1,861 troops include griffons, and as dwarves its
  infantry can use the mountains Whitestone otherwise can't. Sanction's port (39, 24) lies
  between the two.
- **The seas:** the north coast runs from Palanthus east to the bay north of Neraka
  (around 37–41, 8–11). The **Maelstrom** nation is six fleets in the Blood Sea (around 58,
  17), east of Kern and Khur, on the Highlord's far side.

Starting position (from the game's own setup):

| | Scenario | Campaign |
|---|---|---|
| Whitestone's allies | Silvanesti, Solanthus | none |
| Highlord's | Neraka, Blode, Kern, Khur, Soth; it has conquered Goodlund, Nordmaar and Sanction | Neraka |
| Zhakar | neutral, allegiance 90 | neutral, 100 |
| Palanthus | neutral, 90 | neutral, 90 |
| Maelstrom | neutral, 107 | neutral, 107 |
| Throtyl | neutral, 135 | neutral, 138 |

## 3. The rules that shape the plan

- **No war declarations, no neutral ground.** Whitestone gains a country only by
  diplomacy, or when a Highlord declaration of war backfires.
- **Throtyl may open by itself.** When the Highlord declares war on a nation, it joins
  Whitestone if `200 − allegiance` beats a roll of 100: at Throtyl's 135, that is 65% of
  the time. If Throtyl joins Whitestone, the direct road east opens to the marching armies
  from that turn, while Throtyl's own army stands and fights (priority 1).
- **Diplomacy** (`docs/rules/diplomacy.md`):
  - Each allied nation has two diplomats; at most 25 rating points may go to one nation.
  - A diplomat moves a nation most when it is near neutral (allegiance 100) and little at
    the extremes; Whitestone's diplomats get a small extra push on average.
  - Whitestone may only try an alliance once a nation's allegiance is **below 90**.
  - Against a computer Highlord there is **no drift** towards Whitestone: the drift only
    happens when the Highlord is human.
- **Fleets** carry one infantry or cavalry unit plus up to nine leaders or wizards, and
  load and unload next to the coast or in a port city. Entering the Maelstrom stops a
  fleet and throws it out somewhere random.
- **Interception** (`docs/rules/naval.md`): when a fleet moves, enemy fleets next to it
  join a battle, and enemy fleets **on patrol** 2–4 squares away sail in to join it. So a
  patrolling fleet guards the sea around it.
- **Fliers:** pegasi and griffons fight at half strength (troops × quality ÷ 2), start at
  quality 1, never gain quality, take a full share of their side's losses by headcount,
  and are lost below 20 troops. They are poor fighters but good transports: a pegasus or
  griffon unit carries one infantry or cavalry unit plus leaders and wizards, loading and
  unloading on its own square, and flies over terrain others can't cross.
- **Experience:** after each battle, infantry, cavalry, Draconians and leaders below
  quality 7 may gain a point of quality (about 5% a unit per battle early in the game,
  rising as the game goes on), so units grow better by fighting.
- **Stacking:** two big units a square (three in a city or port), so a large army needs
  room to march and to attack from several squares.
- **Combat** (`docs/rules/combat.md`, and the site's combat page): the attacker's losses
  don't depend on the odds, so attacks should go in at good odds (150 or more trades one
  for one); wizards add +30% each to their side; units under 20 troops are lost; fatigue
  costs 4% a point.

## 4. The plan, turn by turn

It works its plans out afresh each turn, in priority order, from what it can see.

### Priority 1: each nation's role

Not every nation marches. Only the western nations that are hard to
attack send their armies east, each leaving **one garrison unit** in its capital or
strongest place; the others defend where they are.

| Role | Nations |
|---|---|
| **March east, leaving one garrison** | Gunthar, Northern Ergoth, Hylo, Qualinesti, Thorbardin; Caergoth (watch for fleets landing on its flank); Palanthus (its protected position); Solanthus (see below); Tarsis, Lemish and Throtyl, **unless** they joined because the Highlord declared war on them |
| **Hold the front line** | Vingaard and Kaolyn, with Solanthus's garrison: the final front (below). Vingaard sits behind a river beside Solanthus; Kaolyn is too slow to march |
| **Defend at home: dig in, delay, stand** | **Any nation that joined because the Highlord declared war on it**, such as Throtyl or Lemish (or, in other scenarios, a remote one such as Nordmaar or Goodlund, which the campaign starts with conquered): it is in the Highlord's path, so it digs in and delays rather than advancing |
| **Delaying action** | Silvanesti (below) |
| **Harry locally, then storm Neraka** | Zhakar (priority 5) |

- **The fronts**. The **early front** is usually at Throtyl's
  mountains, with units in the open forming a front to the south. The **final front**
  runs across Vingaard, Solanthus and Kaolyn, all strong defensive positions. (Vingaard is
  next to Solanthus, around (26–30, 13–17), behind a river, and leans Whitestone's way from
  the start.)
- **Solanthus marches, but watches the road west.** When the Highlord marches west, its
  army either flanks the advancing forces from the north to disrupt them, or withdraws to
  defend, whichever the situation allows.
- A nation's role can be read from what a player sees: a declaration of war is in the
  news, and the nation joins Whitestone that turn.
- The knight countries' capitals and the Clerist Tower squares (25, 15) and (25, 21) are
  what the Highlord needs for its instant win; holding even one denies it.

**A general rule, everywhere: don't meet a marching army in the open.** If Highlord
armies are clearly marching towards an area, Whitestone's units there don't march out to
meet them: they dig into a good defensive position (a city, fort or pass) and hold until
they have the strength to fight back. That strength comes from Dragonlances, wizards, dragon
orbs and good troops.

**Low-quality troops on the march skirmish.** They look for chances to make LIGHT attacks
(a battle's losses at 40% of a HEAVY one), for the experience: each battle may raise a
unit's quality by one, and for a quality-1 unit that doubles its strength (troops ×
quality) and cuts its own losses.
- **If the Highlord strikes west early**, the plan changes drastically: the AI sees enemy
  armies moving towards the knight countries or the Clerist Tower and recalls enough to
  meet them, sized to what it sees coming. In practice the Highlord usually attacks
  south and east first, but the AI must not count on it; it reacts to what it sees.
- Defenders use forts and cities (the terrain bonus, and no retreat by losses) and stay
  whole rather than split.

### Priority 2: diplomacy for the nations that change the war

Diplomat targets, in order (a starting point to tune):

1. **Zhakar.** Its dwarves can fight in Neraka's mountains, it borders Neraka from the
   south, and it starts at 90–100, where diplomats work best. Push it below 90 and try
   every turn until it joins.
2. **Palanthus.** Four fleets on the north coast, and its land and port sit on
   Whitestone's side of the corridor. It starts at 90.
3. **The Maelstrom.** Six fleets in the Blood Sea, behind the Highlord. It starts at 107,
   so it needs a few turns of pressure before an alliance can be tried.
4. **Knight countries still neutral** (campaign): their units, and the Clerist Tower
   knights who join as soon as any knight country allies.
5. Then the nations that are cheap to win (already leaning Whitestone: Vingaard, Hylo,
   Qualinesti, Kaolyn) for their points and troops.
6. **Throtyl** is not worth diplomats early (it starts far over on the Highlord's side).

Each turn: spread diplomats so the top targets get close to the 25-point limit, then try
an alliance with every target below 90, best chance first.

**The deployment (`deploy.ts`; presets `v10-deploy…`, not the default).**

The AI now presses module E's DEPLOY step when a nation joins. Each unit is moved with the
cursor and set down where module E's own check allows (its country, stacking, terrain).
Where they go, in order:
1. The capital's garrison stays.
2. The strategy's groups: two of Zhakar's dwarves to its north tunnel entrance (41, 25),
   and its griffons to the mountains beside it.
3. Ground the enemy can reach: the forts. A nation on a front goes onto the lines held
   there (strong points first), or its forts; never towards the base.
4. Fleets to where the strategy wants them: Gunthar's at (6, 24), Northern Ergoth's at
   (13, 21), Palanthus's at (25, 9).
5. Units to be shipped line up beside them: (5, 24), (13, 20), and Hylo's at (18, 18) and
   (18, 17).
6. Other marching units go as far towards the forward base as their country allows
   (Palanthus's towards Vingaard).

Fixes along the way:
- **Ferries.** A marching nation's home garrison never waits for a ferry. An empty fleet
  heads for waiting units it can get alongside, so one bad square can't strand it. Each
  muster square and each square for units to be shipped must be beside fleet water, in its
  own country (`strategy.test.ts`).
- **Warnings.** The study now flags the signs of a broken plan per game (`warnings.ts`: a
  stalled ferry, a refused deployment square).

The island route by the strait (`v10-strait`): load at those squares, through the strait to
(23, 24), and land on the square nearest Solanthus. That's north-east, then north and east,
then south-east and south, or from (22, 20) on Solanthus's land if Caergoth isn't ours.

24 games against v10:

| Variant | Score | Vingaard falls in |
|---|---|---|
| v10 | | 11 |
| strait | −516 ± 172 | 14 |
| deploy | −271 ± 464 | 12 |
| deploy and strait | −248 ± 447 | 15 |
| deploy, bay landing | −441 ± 398 | 14 |

The strait's ferry now ships as fast as v10's or faster. But units landed at (24, 23) stand
there for many turns instead of joining the line, two squares away (seed 4). The movement
planner gave some units no purpose.

**Every unit's purpose.** The movement plan now records each unit's purpose:
the step that claimed it. The study prints them with PURPOSE=1 and warns about any unit
idle 3 turns running.
- **What it showed:** on the Solamnia front about 10 units a turn waited "in reserve"
  against about 4 holding the line. They stood wherever they were within 3 squares of it,
  on any ground, and acted only if an enemy came within 2 squares of the line.
- **Units stuck in forts:** surplus units fell into the dig-in rule and stayed for good in
  whatever fort they reached. A Gunthar infantry sat in Caergoth's capital for ten turns.

**Reserves and rest** (strategy `reserves`, front.ts `manLine`'s `reserve`):
- **How many:** a line keeps as many reserves as hold its squares. They stand in 2-stacks
  next to it, on the squares that close its gaps best, and a reserve already on such a
  square keeps it.
- **No surplus:** units beyond that wait behind the line (within 2 squares, further from
  the enemy, on the best ground).
- **Room to retreat:** no reserve takes the last square an open line square could retreat
  to.
- **Counterattacks:** reserves counterattack enemies within 2 squares of the line only at
  2:1, for at least 40 enemy troops, at twice their own losses.
- **Rest:** a tired unit on the line (fatigue 8 or more) rests in a recovery structure
  (cities, towers, forts: +20 in module S) within 3 squares that it can reach this turn,
  further from the nearest known enemy. A fresh unit there that isn't in danger, a garrison
  included, gives it up. Failing that, it rests a step behind the line, out of the enemy's
  zones of control, while a reserve takes its place.
- **"Within 3 squares", not 3 OP:** with the enemy beside Solanthus's city, zones of
  control make the 2-square walk to its west fort cost 5 OP.

**The solid Solamnia line** (`SOLAMNIA_SOLID`, preset `v10-solid`).
- **Strong points:** Vingaard's city (28, 16), Solanthus's (27, 20) and Kaolyn's fort
  (26, 23).
- **Open squares,** 2-stacks that may fall back, filled after the strong points in this
  order: (27, 19) and (27, 21), then (27, 18) and (27, 22), then (27, 17).
- **Order:** a square short of its two takes units from a later one.
- **(27, 21) and (27, 22)** are mountains for Kaolyn's dwarves: a line keeps a square if
  any of its nations can stand there.
- **No screens** before the line. Lemish's capital (30, 24) is a capital to support when
  Lemish is ours, not part of the line.

24 games against v10 (before the (27, 21) fix):

| Part | Result |
|---|---|
| Score | +309 ± 441 |
| Losses | +468 ± 422 |
| Nations | −158 ± 96 |

Vingaard falls in 9 games (v10: 11). The nations part differs in diplomacy outcomes
(Thorbardin, Tarsis), not on the front.

Over 48 games (with the (27, 21) fix), against v10:
- **Score:** +399 ± 424.
- **Nations:** −137 ± 73, from diplomacy again.
- **Vingaard** falls in 25 (v10: 20).

**Version eleven**: the solid line with no march east.
- **Harrying:** only griffons harry and skirmish (strategy `harryTypes`). Near the forward
  base, ground units' harrying lost about three troops for every one it took.
- **Caergoth and Palanthus** join the Solamnia front.

48 games:

| Against | Score | Losses | Nations |
|---|---|---|---|
| v10 | **+946 ± 396** (better in 31) | +996 ± 363 | −50 ± 68 |
| `v10-solid` | +547 ± 360 | | |

Vingaard falls in 11 games (v10: 20, `v10-solid`: 25). Our losses near the base fall from
203 a game to 93.

**Version twelve**: version eleven with these additions.
- **Qualinesti's airlift** (`airlift.ts`): once Lemish has taken a side, the pegasi fly the
  elves the capital can spare to Lemish's forest. By Lemish's capital when Lemish is ours;
  beside Kaolyn, joining the front, when it is the Highlord's. The capital keeps enough elves
  to hold half the armies that could reach it within two turns, at their nations' original
  quality. When it has been short two turns running, elves are flown home.
- **Besieged capitals:** an enemy next to a capital, dragons too, threatens it. Its nation's
  units at home stay there.
- **Highly mobile threats apart** (`support.ts`, `mobile`): the land threat is the armies
  alone. Enemy dragons in reach put a capital on alert: it is filled to three big units with
  ground units. A dragon next to it is an attack: two of our dragons and a wizard go, then
  ground units. Supporters stay while the threat that brought them lasts. Fleets are left to
  the navy: they threaten too many places at once.
- **Griffons and pegasi never support a capital** (every strategy): weak troops, for
  transport and harrying.
- **Deployment** (`deploy.ts`): Gunthar's fleets at (6, 24), its units to ship at (5, 24);
  Northern Ergoth's at (13, 21) and (13, 20).
- **The strait ferry:** the island armies sail through the strait to Caergoth's bay (or
  Solanthus's coast without Caergoth). Each fleet lands its unit and sails back the same turn.
- **Garrisons stay** (every strategy): last turn's capital garrison keeps the job while it
  is there.

24 games each:

| Version | Against | Score | Nations |
|---|---|---|---|
| `v11-airlift` | v11 | −401 ± 230 | |
| `v11-support` | `v11-airlift` | +333 ± 186 (better in 17) | +50 ± 68 |
| v12 | `v11-support` | **+560 ± 449** (better in 17) | +175 ± 96 |

Qualinesti never falls. Against `v11-support`, Vingaard falls in 3 games (7), Lemish in 4
(8), Throtyl in 5 (1).

**Version thirteen**: the fleets together or not at all
(`fleets.ts`). A naval battle is fought square by square, and its hits turn mostly on ships
(fatigue counts for little), so our fleets fight from one square or not at all.
- **Against the enemy fleets in reach** (that ours could meet this turn, or that could meet
  ours next turn): above 1:1, all of them attack from one square next to the enemy they can
  all reach. If there is none, they gather on a square they can all reach, on patrol, or go
  into port. Below 1:1 they keep out of the way, in the nearest port capital within 20 OP,
  else where they are. (Attacking fleets carrying troops between 1:2 and 1:1 never paid:
  worse in all 4 games where it happened.) More than a square holds wait in port.
- **Enemy fleets are assumed to be on patrol**, though the computer Highlord never patrols
  (plan for what the rules allow). Paths never pass next to an enemy fleet, and a
  battle's odds count every enemy fleet within 4 squares.
- **The Maelstrom's fleets** join at (63, 19), east of Nordmaar: they sail round it to the
  bay at (38, 5) with their usual 35 OP (nearer bays with less), fighting only above 1:1. West
  of Nordmaar they are fleets like the rest. Its leader joins aboard fleet 69 as its admiral
  (the fleet is not marked as carrying): it stays aboard.
- **Fighting or ferrying** is decided at the start of the turn. The ferry waits when a
  stronger enemy fleet could come alongside where its fleets would end, and idle fleets of
  any nation help it.

24 games against v12: **+1496 ± 553** (better in 17). Throtyl and Lemish fall in 3 games
(v12: 6), Vingaard in 2 (4). The minotaurs lose about 4,000 more troops and ships.

**Flier harrying, tried on v13 and set aside** (`harry.ts` `fliers`, presets
`v13-fliers` and `v13-hunt`). Before it, only Silvanesti's hunting griffons ever attacked:
harrying took units near the forward base, and Zhakar's griffons dug in first.
- **The flier rules:** only leaders, wizards and dragons, or a lone army unit under 40
  troops by recon (once a square a turn); never from a capital (its places are for
  defenders); from a square with 4 squares to retreat to, without our other units if one
  can; no exposure or serious-attention checks (they retreat when attacked: a stack of only
  fliers retreats when it has somewhere to go), and the way home a best effort.
- **Harrying from a station** (Zhakar's griffons within a turn's flight of their mountains,
  (40, 25) and (40, 26)) lost to v13 twice: −562 ± 421, and −646 ± 408 with a rest above
  fatigue 12 (at their station, else a free fortification, else out of the armies' reach).
  The griffons flew to the Silvanesti war zone and were cut down by armies with dragons:
  about 11,900 more of our fliers lost for 4,600 of the enemy's. The enemy's dragons are
  everywhere from the start: fliers can't hide from them.
- **Silvanesti's hunt under the flier rules alone:** −880 ± 565, with no real change at
  Silvanesti (our losses the same, the enemy's +2,300, the fall half a turn later on
  average); the rest is the dice of a changed game.

The code stays, switched off.

**Version fourteen** (the default): version thirteen with the dragons and
leaders placed where they'll be needed.
- **Flier stacking everywhere** (`harry.ts` `hasRoom`, every strategy): module D allows 2
  fliers to a square of any kind, besides 2 big units (3 in a city) and 10 units in all. Every
  step that places a flier now counts them, with the moves already planned that turn: extra
  dragons no longer follow into a full city and have their moves refused.
- **Our dragons** (`dragons.ts`): two in Throtyl's capital when Throtyl is ours (else
  Vingaard), two in Lemish's (else Solanthus), two in the fortress behind the front (25, 21)
  (else the High Clerist's Tower), one in Caergoth, ready to go anywhere. Fatigue cuts a
  dragon's strength by 4% a point, and they fly 16 squares a turn: above fatigue 12 a dragon
  gives its station to a rested one and rests in a city, and a long flight ends in Northern
  Ergoth, Hylo, Caergoth or the island city (15, 29) (not Gunthar's island city, too far from
  the front; never in enemy land). A station full of other units is passed over, and keeps
  the square its dragons hold. Dragon Fear always.
- **Our leaders** (`leaders.ts`): a leader adds its rating (0–9%) to every battle its stack
  fights. All go to the front: at most two on each manned square of the line held, strong
  points first and the most threatened first, the best-rated there; with the counterattacks;
  never alone (a lone leader is a sure kill); rested above fatigue 12. Far-off nations'
  leaders stay home with their troops.

24 games each: the dragons, nations **+125 ± 49** over v13 (Vingaard and Hylo never fall;
v13: 2 each), score +36 ± 196; the leaders on top, +47 ± 541, no measurable change. To look
at: the reserves' counterattacks almost never happen (2:1, 40 troops, twice our losses), so
no leader has joined one.

**Upgrading the line, and behind our lines** (presets, none the default).
- `v14-upgrade`: with the enemy near, a free unit 1.5 times as strong (fatigue counted)
  takes the place of the weakest in a strong point or an open square of the solid line,
  infantry before cavalry. 24 games: +298 ± 257 over v14.
- `v14-zoc`: behind the line (further along the enemy's way than the line square nearest,
  by the lie of the land: measured with every unit off the map, `Fronts.behindLine`), the
  unit giving way, or a tired one resting, may step into an enemy zone of control
  (`manLine`'s `behind`), squares out of one first. Over 121 blocked swaps at Solanthus and
  Vingaard, the weak unit's way out was refused for an enemy zone of control 87 times, and
  521 times it could not get there at all. 24 games: −173 ± 185 over v14-upgrade, better in
  7; 4 games unchanged.
- `v14-deep`: also one deep, the reserves and the units behind the line one to a square.
  24 games: −674 ± 390 over v14-upgrade. Near the final line (`src/studies/losses-where`,
  our troops lost a game when attacked): in front of it 480 → 932, behind it 327 → 493, on
  it 798 → 930. The reserve squares are those next to the line on either side, ranked first
  by how much they raise the enemy's cost to get behind it, which favours squares in front:
  even in v14-upgrade one reserve in six stands in front of the solid line (x = 28), and one
  deep uses more of those squares. Games with more reserves behind the line did no better.
  Behind the line, lone dragons hardly attack (about 19 troops a game); the losses there are
  where enemy armies get round the ends of the line: north of Vingaard ((27, 15), (27, 16))
  and past Kaolyn in the south ((30, 25), (28, 25), (26, 21)).
- `v14-behind`: the reserves stand only behind the line (`Fronts.behindLine`), a square
  behind first, two behind when those are full; the units waiting further back keep behind it
  too. `v14-behind-deep`: the same, one to a square. With keyed seeds (below), 24 games over
  v14-upgrade: v14-behind +247 ± 215 (+302 ± 214 with seed 3 rerun after the module C fix; better in 14; losses +280 ± 198, nations −33 ± 33),
  v14-behind-deep −141 ± 260; one deep is worse again (−388 ± 207 against v14-behind).
  v14-zoc +2 ± 165 (4 games unchanged), v14 −245 ± 171.

**Version fifteen**: `v14-behind` (upgrading the line,
stepping into an enemy zone of control behind it, the reserves only behind it). Keyed seeds
with the module C fix, 24 games: +302 ± 214 over v14-upgrade, which is +194 ± 175 over v14.
In seeds 5 and 18 of `v14-behind-deep`, enemy fleets blocked the strait and our
reinforcements didn't come: the fleets are still the weak point.

**Keyed seeds** (`COMPARE=1` in the study, `src/engine/keyed-rnd.ts`).
In the classic game one extra RND draw anywhere moves every later one, so two strategies'
games part at their first difference and the dice decide as much as the strategy. In
comparison mode each kind of event draws from its own stream, keyed by what it is: a battle
by its turn, attacking side and target square (H and I carry on F's stream), a unit's move
and its fatigue roll, recon by the square, the Highlord's decisions by its unit, each
diplomatic roll by its nation (its own stream: the same actions give the same results),
replacements and digging in by the unit, the initiative by the turn; everything else a
stream per module, turn and side. No think-time draws, and the draws made only while waiting
for a key are skipped: an extra keypress (`EXTRAKEY=1`) changed seed 1 of v14 from −2,308 to
−3,033 in the classic game, and nothing at all in comparison mode. The noise is smaller, not
gone: v14 against v14-upgrade was +298 ± 257 in the classic game and is 245 ± 171 keyed;
once the games part, the Highlord answers differently and they drift apart. Use it for every
comparison from now on.

**The original's bug: the Highlord moves one of our units** (seed 3, turn 21; fixed; the site's
bugs page). A Highlord fleet ends its move over
the stacking limit, so module C takes it back to the last square where it may stop; but it was
unloading, and when no square takes the cargo, L68CE goes on to L5A77 still holding the cargo
unit tried and its slot, 255 (aboard). Slot 255 of the Highlord's position table is
Whitestone's slot 75 (DRAW.F itself does the same: `src/rewrite/drawf.original.test.ts`), so that unit (here a new
dragon) jumps into the square the fleet came from, and the fleet stays put. Fixed: the fleet's
own variables go back as they were before the unloading was tried, so the fleet goes back
(`computer-moves.test.ts`, from the keys of seed 3, `src/test-support/fixtures/cargo-slot.json`).
GET refuses a unit in a square the enemy's units share; the movement driver now gives such a
unit up (it pressed GET for ever: every game of seed 3 stuck).

**Enemy dragons and wizards behind our lines**. In the blocked
swaps at Solanthus and Vingaard (seeds 14 and 15 of v14-upgrade), enemy dragons sit behind
the line turn after turn, in the same squares, and their zones of control hobble every swap
and step out; wizards do the same. Attack them and push them back before they get through
(even getting them out of position gives breathing room). This belongs to the attack
strategies.

**Done (v27): items** (`items.ts`, `docs/items.md`). Dragonlances go against the
dragons above all, and wizards carry items to where they are needed.

**The ferry round the north** (`v15-north`, now v16). What stopped the
ferrying in seeds 5 and 18 was not the strait itself. Replayed with each unit's purpose: the
island fleets went into port "outpowered" (`ferrySafe`: a stronger enemy fleet could come
alongside where they would end), or were attacking with the other fleets (nobody ferries
then). An enemy fleet has 35 OP, so once one is in the strait it can reach every pickup and
landing: no ferry is ever out of its reach. So instead the fleets keep their distance:

- **No stop within 4 squares of a known enemy fleet** (patrols sail in from 4): not where
  they pick up, not where they land, not where they end the move (`keepDistance`).
- **Never a turn's end carrying units:** a fleet loads only what it can land the same turn.
- **Two routes:** the bay as before, and beside (21, 17), north of Solanthus with no country
  around it (unloading is always allowed there), a turn's march short of the line
  (`routes`); `chooseRoute` takes the one landing the most this turn, the bay on a tie. An
  enemy fleet in the strait alone doesn't close the bay: round the north it is 27 OP from
  Gunthar, and its landings by Solanthus are 5 squares from (20, 23).
- **New pickups:** Gunthar's units wait at (3, 22) and (5, 22), loaded from (4, 21) (20 OP
  to (21, 17): a full trip a turn); Northern Ergoth's at (12, 18) and (12, 20), loaded from
  (11, 19) (13 OP to either landing). Hylo's as before.
- **A pickup on the way** (`pickUp`, the driver's `before`): a fleet sailing back that gets
  beside the next units loads them there and goes on, so a fleet short of a full trip still
  delivers most turns. In seed 5 Gunthar's armies were all landed by turn 16, not 21.

The study prints the ferry's decisions with `FERRY=1` (`WhitestoneAi.ferryLog`).

Keyed seeds, 24 games: −126 ± 222 over v15 (better in 13; losses −110 ± 207, nations −17 ±
29), no measurable change. The north landing was never used: the bay stayed in reach. In
the worst seeds (5, 16, 1, 6) the island armies, landed sooner, lost more after landing.
Still stalling the ferry: when our fleets attack, nobody ferries (3 turns in seeds 5 and 18).

**Version sixteen, the default**: `v15-north`. Kept because it fixes the
ferry's stalls, though the scores don't show it; a clear version to come back to.

**Done (v28-frontier): Throtyl and Lemish hold their capitals**, with their own
infantry and cavalry. A forward line at Throtyl was not built. The Solamnia front's first line is at Throtyl ((34, 17), with screens), but over the v13 study the front
held it in 7 turns of about 576, and the Solanthus line in 568. Throtyl's own troops can't
fall back to the other lines: they disappear when Throtyl falls. So holding the forward line
means defending Throtyl itself, not using it as a staging ground. Throtyl rarely joins
Whitestone, so this waits; the line stays in the front set.

**Done (from v12): use the deployment** (`deploy.ts`). When a nation joins Whitestone (by an
alliance or a Highlord declaration of war), module E offers a DEPLOY step: its units can be
placed anywhere in their own country ("UNIT MUST DEPLOY IN OWN COUNTRY!!", with the usual
stacking and terrain rules), at no movement or fatigue cost. The AI answers it with EXIT, so
the units stay where they start. Deploying them straight to a better position (a front's
strong points and screens, a threatened capital, the forts) is free. Only within the
nation's own country, so it matters most for nations at or near the front.

**The diplomacy priorities** (`PRIORITY_DIPLOMACY`): Zhakar first, then Palanthus and
the Maelstrom (their fleets: the Highlord usually has twelve, the minotaurs' eight and
Sanction's four, against Gunthar's and Northern Ergoth's four once Silvanesti's are lost),
then the easier of Qualinesti and Tarsis; never Thorbardin (its dwarves are too slow);
then any nation within reach (AG 6 or less), the easiest first; diplomats stay until a
nation reaches AG 3 (at 4 it can be asked, but isn't safe). The first guesses (`v8`) had
the Maelstrom tenth and moved diplomats off at AG 4, so in seed 1 Gunthar's diplomats went
to Qualinesti (already AG 4) and the Maelstrom never had one. Twelve games each:

| | `v8` | the priority list, never Thorbardin | the priority list, Thorbardin last |
|---|---|---|---|
| Score vs `v8` | | −1,127 ± 459 (better on 2) | −506 ± 559 (better on 5) |
| Nations part | −617 | −700 | **−550** |
| Maelstrom joins Whitestone / Highlord | 2 / 7 | **10 / 2** | **10 / 2** |
| Thorbardin joins Whitestone / Highlord | 10 / 1 | 0 / **12** | 3 / 6 |
| Tarsis joins Whitestone / Highlord | 1 / 8 | 5 / 5 | 6 / 5 |
| Whitestone's losses at home | 3,566 | | 4,400 |

Left alone, Thorbardin (allegiance 108 at the start) goes to the Highlord in every game.
With it last, the nations part beats `v8`, but Whitestone loses ~800 more. Not the
Maelstrom's fleets (tracked, `TRACK=10`: on joining, its six fleets are placed at sea at
(58, 12) and stay there all game, untouched, even gaining ships; idle, about 125 ships that
could be used). By nation (the study now splits losses by nation too), the extra losses are
on the Solamnia front: Solanthus +287, Gunthar's shipped troops +202, Kaolyn +132, the
Clerist Tower's knights +129, Vingaard +78 (Lemish −100, Zhakar −83), while the Highlord's
losses barely change. Possibly the war's different shape (Thorbardin goes to the Highlord in
half the games); possibly noise (the score's −506 ± 559 is within the seeds' spread).

**Thorbardin's place: version ten.** With Thorbardin last (v9) the
Highlord wins it in 18 of 24 games. Its dwarves are slow (3 OP) and far from the war, but
they are worth more than they look:
- **The units.** Four units of 180 at quality 3, against Tarsis's six of 130 at quality 2
  (half of them cavalry). They are denser, which concentrates strength under the stacking
  limit, and they move in the mountains.
- **The way out by sea.** Their fort at (24, 38) is 2 OP from the inland sea's south shore
  at (26, 36). From there fleets reach the bay west of Solanthus or Zhakar's shore beside
  Neraka in one turn, or the forward base up the river in two.

So Thorbardin moves up to just after the Maelstrom, and a second ferry (`ferries` in the
strategy) ships its dwarves:
- **Mustering.** The dwarves gather on the shore at (25, 36) and (25, 37), where Gunthar's
  and Northern Ergoth's fleets collect them. Those fleets are free once the islands are
  shipped, or holding Sanction's gate ten squares away.
- **Fleets stay with their ferry.** A fleet keeps working for the ferry it started on while
  that ferry has units left to carry. Without that, the two ferries passed the same fleets
  back and forth every turn and nothing got shipped.
- **The garrison.** One unit stays in the fort as Thorbardin's capital garrison.

48 games against v9:

| Variant | Score | Thorbardin joins us | Tarsis joins us |
|---|---|---|---|
| v9 (Thorbardin last) | | 10 | 19 |
| Thorbardin early, no ferry | +117 ± 221 | 32 | 3 |
| early, dwarves to the forward base | +256 ± 238 | 32 | 6 |
| early, dwarves to Zhakar's shore (`v10`) | +263 ± 250 | 32 | 4 |
| early, dwarves to the bay (24 seeds) | +417 ± 318 | 16 | 1 |

- **The ferry itself** gains +146 ± 90 over moving Thorbardin up without one, which is
  consistent across the seeds. Zhakar's shore and the base come out the same (+7 ± 85).
- **Diplomats are the price.** Moving Thorbardin up costs Tarsis, the rival for the same
  diplomats, so the nations part hardly moves.
- **The fort holds.** The Highlord took Thorbardin in none of the 48 games, with one unit
  left in the fort.

v10 lands them on Zhakar's shore, where they hold the mountains with Zhakar (Zhakar's role:
they dig in rather than march). 

**Correction:** module E allows **one alliance attempt a turn** (success or
failure ends that part of the phase; only "country aligned towards enemy" lets another be
chosen). And at the start most of the west already leans Whitestone's way: on turn 7
Gunthar is at 0, Caergoth 10, Vingaard 20, Hylo and Northern Ergoth 30, Kaolyn 38 and
Qualinesti 70, all eligible to be asked (below 90); Palanthus and Zhakar are at 90,
Thorbardin and Tarsis 108, the Maelstrom 107. Whitestone starts with four diplomats
(Silvanesti's two, both on Silvanesti itself and so wasted, and Solanthus's two on
Kaolyn), and each new ally brings its own. Each diplomat moves its target 1–3 points a
turn, most near neutral.

**Built:** `src/ai/diplomacy.ts`. It knows what module E's screens show: each
neutral nation's AG (nine bands), AL (L/M/H) and DR (Whitestone's own points sent), and
Whitestone's own diplomats; not the raw allegiance or the Highlord's diplomats. Each turn
it asks the eligible nation (AG 4 or less) with the best AL, then by priority; then each
diplomat goes to the first target in priority order with room under 25 points, targets
being the neutral nations at AG 3 or more (those below lean Whitestone's way already).
Settings (`DiplomacyParams` in the strategy): alliances on or off, diplomats on or off, the
priority list, the AG at which diplomats start working on a nation.

**Measured (three games each, the same seeds as before):**

| | Do-nothing | `v2` (no diplomacy) | `still-d` (diplomacy only) | `hold-d` | `v3` (v2 + diplomacy) |
|---|---|---|---|---|---|
| Final score (average) | −6,018 | −7,328 | −6,409 | −6,409 | **−5,912** (−6,735, −5,637, −5,363) |
| Nations part | −3,067 | −3,200 | −1,400 | −1,133 | −1,533 |
| Losses part | −2,951 | −4,128 | −5,009 | −5,276 | −4,378 |

With diplomacy 9 to 12 nations join Whitestone, one every turn or two from turn 7 (Gunthar,
Zhakar, Caergoth, Northern Ergoth, Qualinesti, Vingaard, Kaolyn, Palanthus, Thorbardin,
Hylo, sometimes Lemish or Throtyl); the Highlord still wins Kothas, Mithas, the Maelstrom and
usually Tarsis, and conquers Vingaard, Palanthus or Lemish later. The nations part of the
score improves by about 1,500; the losses part gets worse by about as much (more Whitestone
units to lose, and the Highlord loses less attacking Whitestone's countries), so version
three only just beats doing nothing.

### Priority 3: east as soon as possible, to the forward base

**Each army goes east as soon as it is available**, weak or not, and is stationed at the
tower north of Neraka and the squares around it. This holds in the campaign too, where
Whitestone starts with no allies: it still advances early, harries and trains.

- The base is the unowned **tower at (35, 12)**, with the **fortified city at (38, 12)**
  beside it: forts for the defenders, three units a square in the city, and faster
  recovery from fatigue in both. The open squares between them and Neraka's northern
  edge (around y 13–15) are the outposts.
- **Why forward:** the war is fought at Neraka's door instead of in Whitestone's own
  countries, and the Highlord's units stay busy at home. It is risky when the Highlord
  attacks the base, but better than fighting west of Throtyl.
- **The route:** east through the corridor north of Throtyl. If Throtyl joins Whitestone,
  the marching armies may go straight through it (its own army stays to defend it).
  Griffons and pegasi carry units forward for speed.
- **When the base is attacked, decide by the situation:** if it is strong enough to hold
  and can rotate its defenders (tired or weakened units out to the city, fresh ones in),
  it holds. If it would be weakened and surrounded, it falls back to a stronger position
  (the city, the tower, or west along the corridor) rather than being destroyed in place.
- Keep the wizards and the best leaders with the main body (their bonuses only count in
  the battle they're in).

### Priority 4: harry Neraka from the start

The assault on Neraka is **a constant process**, not a final blow:

- **From the north**, from the base, attack Neraka's units whenever it is safe (below):
  at good odds. Each battle wears the Highlord down and gives the attackers a chance of
  experience.
- **What "safe" means:** the harriers have a **clear escape route** back to the base or
  other strong ground, and the AI **knows of no enemy units in range to flank them and cut
  them off**. Two threats need particular care near Neraka:
  - **Ogres in the mountains:** Blode's and Kern's ogres can move through mountain squares
    that Whitestone's units (other than Zhakar's dwarves) can't, so they can appear on a
    flank or behind.
  - **Dragons,** which fly, move far and put any square next to them in their zone of
    control: a dragon landing on the escape route makes every step home cost +3 OP.
- **When the Highlord turns serious attention to the harriers** (more strength coming
  than they can meet), they make a strategic retreat to the base or further, early,
  rather than waiting to be cut off.
- **Take Neraka's tower (40, 18) whenever it is undefended**, or defended lightly enough
  to take at good odds, and hold it if it can be held.
- **From the south**, Zhakar's dwarves (priority 5) do the same through the mountains.
- **The capital (41, 21)** is taken when the pressure has built enough: when it and the
  tower can be held at the same conquest check, take them both in the same turn, or hold
  the first until the second falls.

### Priority 5: Zhakar's dwarves harry and train

Once Zhakar is allied:

- **Harry** the Highlord's units near Zhakar, picking battles at good odds, so the
  dwarves gain experience and grow into the troops that will storm Neraka.
- **Take defensive ground** for a while: mountain passes (+50% for the defender) and other
  strong terrain, where the mountains keep most of the Highlord's units from following.
- Keep the dwarves above 20 troops a unit, and rest them in Zhakar's dwarven fort (41,
  27) between raids.
- Zhakar's **griffons** don't fight: they carry dwarves to where they're needed.

### Priority 6: fleets hunt fleets

The fleets are mostly for **intercepting the Highlord's fleets when they bring units
through the northern sea to flank** Whitestone.

- **Where:** on patrol along the northern sea lanes between the Highlord's coasts and
  Whitestone's: near the coasts behind the forward base and those of Palanthus and
  Vingaard, and wherever enemy fleets have been seen.
- **Whose:** Palanthus's fleets once allied (and Gunthar's and Northern Ergoth's in the
  west). The Maelstrom's six fleets, in the Blood Sea, can hunt the Highlord's eastern
  fleets or raid the coasts of Kern and Khur to draw units away from Neraka.
- **Griffons hunt fleets too.** A land unit may attack a fleet in the next square, at sea
  or in port. In the engine, two units of 240 griffons attacking two 20-ship fleets sank
  about a fifth of the ships for 3% of the griffons, and drove the fleets off every time
  (`docs/rules/combat.md`, "Fleets in land battles"). Pegasi are too few to matter unless
  massed; dragons do some damage at no cost; ground troops do almost nothing against
  fleets. So griffons near a coast attack enemy fleets that come within reach, when
  their carrying allows. Fleets should not attack units on land: they lose ships for
  little.

**A fleet's main work is transport.** Ours carry our troops
safely; the enemy's are hunted when they carry theirs.
- A loaded enemy fleet is headed somewhere: intercept it.
- When the south has fallen, or soon will, blockade its fleets and sink them as they come
  past, so they can't ferry troops over.
- Palanthus's fleets stay near Palanthus, unless they are needed for ferrying, to catch
  fleets coming round the north.
- Watch for Sanction joining, so its fleets don't catch us off guard or ferry troops behind
  our lines.

**First, awareness** (`fleet-watch.ts`, `FleetWatch`). The AI follows each enemy fleet from
look to look, as the movement watcher follows units.
- **Boarding.** A land unit that vanishes next to a fleet (where the fleet is, or where it
  was at the last look) has gone aboard, and the fleet is loaded.
  - Each big unit goes to its own fleet in a stack, since a fleet carries one.
  - Leaders and wizards count only with a fleet already loaded.
  - A unit vanishing beside one of ours may have died in battle, so it isn't counted.
- **Landing.** A land unit appearing next to a loaded fleet has landed.
- **Newcomers.** A fleet first seen after the first look is a newcomer: a new ally's, as
  Sanction's will be.
- **Threats.** `landingThreats` lists where a loaded fleet could put troops ashore next
  turn in Whitestone's countries.

In two games (FLEETS=1 in the study prints this beside the truth), the watch was right about
which fleets were carrying in 295 of 300 sightings (one per fleet per turn). It never thought
an empty fleet was loaded. The five it missed were all fleets loaded before they were first
seen: the Highlord loads the minotaurs on their islands in the turn they join, and they
first appear at sea already carrying.
- **Newcomers from the islands.** A fleet first seen in the turn Kothas or
  Mithas joins the Highlord is taken to be carrying. If it isn't, the battle will show it,
  and the Highlord has wasted the minotaurs' troops. Sanction's fleets keep the normal
  rules: it has plenty of units around when it joins.

**The navy** (`navy.ts`, `NAVY` in `strategy.ts`).

The sea is one body of water, rivers included, and patrols make the narrows into gates. An
enemy fleet that steps next to one of our patrolling fleets stops there. In the naval phase
that follows, our fleets beside it fight it, and our patrols within 4 squares sail in to
join (`docs/rules/naval.md`). One patrol stops everything within a square of it.
- **The north gate, (44, 0).** The sea north of Nordmaar is only two squares deep there, so
  one patrol shuts the whole east out of the west. That means the minotaur isles, the Blood
  Sea and Silvanesti's coasts can't reach Palanthus, Solamnia, Northern Ergoth or even
  Sanction's waters. The Maelstrom's six fleets hold it.
- **Palanthus's line, (32, 1) and (32, 4).** Palanthus's fleets keep near home, as the plan
  wants. The two patrols close the north sea west of the gate as a second line.
- **Sanction's gate, (31, 28).** Sanction's port opens onto an inland sea. Its way out runs
  up the channel past the bay west of Solanthus, right behind our lines. One patrol in open
  water, with no land beside it, shuts Sanction in. Northern Ergoth's and Gunthar's fleets
  hold it while Sanction is the Highlord's, once the ferry is done with them.

All the gate squares belong to no country, so they stay open whoever is neutral. A test
checks that each one cuts the sea as described.
- **Getting there.** A fleet heading for its gate never passes or ends next to an enemy
  fleet, so it starts no battle it didn't plan.
- **Falling back.** When the enemy's fleets within 25 squares of the north gate (the
  minotaurs back from the south) are stronger than the Maelstrom's, the Maelstrom's fleets
  fall back to Palanthus's line. Together the ten fleets outmatch the minotaurs' eight.
- **Interception.** Before going to their gates, free fleets attack a loaded transport
  within reach when they are at least 1.2 times its believed strength. A transport sunk
  drowns its troops.
- **In battle** (module J's menus, every variant). Whitestone fights on while its fleets
  there are at least as strong as the enemy's, and withdraws otherwise. The odds classes
  turn at 1:1, so the weaker side takes the extra hits. It pursues only when stronger.
  Enemy fleets are judged by the ships the battle shows, at quality 5.
- **The Maelstrom itself.** A fleet in the Maelstrom can't move: module D asks no direction
  (L85C2). Only module J's roll throws it out, and it takes damage meanwhile. A fleet that
  enters the Maelstrom stops there. `reach` now models both rules, and no plan ends a fleet
  in it. The first version of the navy routed the Maelstrom's fleets through it and they
  got stuck there.

**Results** (24 seeds, `v8-dt-navy` against `v8-diplomacy-thorbardin`, paired):
- **Score:** +463 ± 219. Nations −58 ± 53; losses +521 ± 206.
- **The Maelstrom** joined in all 24 games.
- **Naval losses:** the Maelstrom lost 3,750 points in all, against 290 when its fleets sat
  idle. The minotaurs lost 1,400 more (Kothas and Mithas together, troops aboard included).
  So the fleet battles roughly break even.
- **Palanthus lost 1,700 less:** with the gates closed, fewer landings reach it.

This is version nine (`v9`).

Each half alone, on the same 24 seeds, against the same strategy with idle fleets:
- **Gates only** (`v8-dt-gates`): +348 ± 208, better in 15 games.
- **Interception only** (`v8-dt-intercept`): +14 ± 74. The game hardly changes, better in
  one: a loaded transport within reach at good odds is rare.
- **Both together (v9) over the gates alone:** +115 ± 90, better in 2 games and nearly the
  same in the rest.

So the gates do the work, and interception adds a little now and then.

A first run without the safe routes and the fallback gained only +458 ± 447 over 12 games.
In its worst game the Maelstrom's fleets sailed straight past the minotaurs at Kothas's
port and were sunk.

### Defending a country: a front, not a heap in the fort

"Digging in" as built (the nearest fort, everyone in it) is not how a country is held. A
defence needs a **front**: a line that stops the defenders being surrounded, with fortified
points that limit where they can be attacked from.

- **Throtyl:** the mountains around the capital limit which conventional troops can
  attack the city at all.
- **Solanthus:** the rivers just to the north limit enemy movement; the capital is the
  defensive point; units stay near it so it can't be surrounded.
- **The early front** at Throtyl's mountains, with units in the open forming a front to
  the south; **the final front** across Vingaard (behind its river), Solanthus and Kaolyn
  (priority 1).
- The unfortified units beside the strong point are the ones attacked. They **retreat**,
  and then the defence makes an effective **counterattack** on the attackers, who are now
  out in the open and tired.

This belongs with tactics: the best strategy fails without good tactics.

**Between the two fronts, a fighting retreat**: when the early front
can't hold, a line is held between the two while withdrawing, until the army is back on
the final front. What matters: **room to retreat** whenever it's needed, and **the front as
solid as possible**. And the code for building a front should be **generic**, for use
anywhere, not just here.

**Doomed defence** of a remote nation (Silvanesti, say) is similar but not a front: some
troops stay outside the capital so it can't be surrounded, rotating with the troops in the
capital where possible. It delays the Highlord's way of taking a capital, which needs the
defenders exhausted and the capital surrounded (a unit with nowhere to retreat to is
destroyed in place).

**Capitals and fatigue**:
- Every capital needs at least a garrison: losing a capital loses the whole nation's
  troops. **Support capitals under threat when they are strategically important:**
  Palanthus, Vingaard, Solanthus, Kaolyn, Lemish; Throtyl if on our side and defensible;
  Caergoth and the other western nations if threatened. Not Zhakar, the southern continent,
  or the remote northern and eastern nations: they can't practically be supported.
- **Lemish's capital (30, 24) is part of the final front** if Lemish joins; it can usually
  be held. In the study games Vingaard, Solanthus, Kaolyn and Lemish usually hold; Throtyl is
  often lost.
- **Moving has a price in fatigue:** high when enemies are near, low in the clear. (Each
  step adds 1 fatigue, 80% of the time for ground units, and a unit that moves recovers
  less: fatigue recovers from unused OP, twice as fast out of enemy zones of control.)

**Built:**
- `src/ai/fatigue.ts`: `expectedFatigue` predicts module S's recovery for a unit standing
  somewhere with some OP unused (checked against every unit, through a game's turns);
  `movePrice` is the price of a move in fatigue points: near enemies, the steps' fatigue
  now (they may attack before the turn ends) plus next turn's difference; in the clear, a
  quarter of next turn's difference. A fresh unit pays little: recovery clears it anyway.
  Each point is 4% of the unit's strength.
- Used in `manLine` (units ranked by their strength on arriving; the reserve stays put
  within 3 squares of a strong point; near enemies, a tired unit in a strong point, fatigue
  8 or more, swaps with a fresh one at least as strong, stepping out first to rest out of
  enemy zones of control) and in choosing a line (each line judged by the units' strength
  there after the fatigue of getting there).
- `src/ai/support.ts`: `supportCapitals` reinforces a threatened capital on the list
  (`SUPPORTED` in the strategy: the plan's list) with the strongest units that can get there,
  counting the fatigue, until its defence (terrain counted) outweighs the threat; not if
  even all of them couldn't make it at least `ratio` (0.75) of the threat. Capitals that are
  strong points of a held line are left to its manning.

**Sallies and counterattacks:** `src/ai/sally.ts`. An attacker never moves,
retreating or not, and one in a fortified square never advances, so a strong point's units
can attack an enemy next to them from where they stand, at the cost only of the battle's
losses and +4 fatigue each. `planSally` plays each candidate 300 times in the combat model
under LIGHT and HEAVY orders (the defenders standing: the AI doesn't count on the computer
Highlord's orders) and sallies at good odds when the enemy loses at least 10 victory points
and 1.5 times what the garrison loses, the garrison loses at most 20% of its troops, and a
fort that holds still holds afterwards. A lone dragon stack under 10 troops counts as
destroyed by any attack (each dragon then risks death), so a strong garrison next to one
should strike. Units a strong point can spare (beyond what holds it against its threat)
join the reserve's counterattacks; each attack's order (LIGHT or HEAVY) is answered as
planned in the ORDERS menu.

**Six games each (seeds 1–6):**

| | `v3` | `v4` (fronts, garrisons, support) | `v4` + sallies |
|---|---|---|---|
| Final score (average) | −6,114 | −6,639 | −6,821 |
| Nations part | −1,433 | −1,033 | −1,000 |
| Nations conquered in six games | Vingaard 6, Palanthus 6, Lemish 2, Throtyl 1 | Vingaard 6, Lemish 4, Throtyl 3, Palanthus 2 | Vingaard 6, Lemish 4, Throtyl 3, Palanthus 2 |

The fronts keep nations (Palanthus above all) but lose more troops; the sallies (about 11
attacks a game) don't change the result. Whitestone loses about 10,400 points a game to the
Highlord's 7,100, and about 3,800 of them in Silvanesti, in every game: the doomed defence
is the largest single loss.

**Vingaard.** Under `v7` Vingaard holds much longer than before (it falls
on turn 28 on average, against 22–26), but still falls in 11 games of 12. Found on the way:
no Dragonlances are in play by turn 20 (they come later); two wizards sit idle in Gunthar;
and Gunthar, Northern Ergoth and Hylo are on the island of Ergoth, so their armies can't
march east without shipping (not built yet). Settings tried (`front.ts`: `manLine`'s
`upgrade`, `placeWizards`, `frontPool`'s recall), twelve games each, the score's difference
from `v7` seed by seed:

| | Score vs `v7` (± standard error) | Vingaard falls | Nations part | Highlord's / Whitestone's losses |
|---|---|---|---|---|
| `v7` | | 11 | −950 | 7,741 / 8,365 |
| much stronger units replace the weakest in threatened strong points (`v7-swap`) | +142 ± 128 | 10 | −867 | 7,712 / 8,317 |
| wizards to the threatened strong points (`v7-wizards`) | +3 ± 222 | 11 | −900 | 8,008 / 8,674 |
| Caergoth, Qualinesti, Thorbardin on the front (`v7-south`) | **−1,101 ± 419** | 4 (Qualinesti falls in 10) | −967 | 9,568 / 9,844 |
| all three (`v7-vingaard`) | **−1,145 ± 549** | 5 (Qualinesti 8) | −950 | 9,151 / 9,693 |
| the south on the front, with the swap, a threatened home keeping its units (`v7-south-recall`) | −345 ± 509 | 6 (Qualinesti 1) | **−717** | **8,888** / 8,906 |
| Caergoth only, with the swap and the recall (`v7-caergoth`) | −482 ± 388 | 7 | **−717** | 8,779 / 9,084 |

Sending the south's armies north saves Vingaard but strips Qualinesti, a clear loss; the
recall keeps Qualinesti and still saves Vingaard in half the games, with the best nations
part and 1,150 more Highlord losses, but the final score doesn't confirm it (the seeds'
spread is large).

**Shipping the island armies.** Gunthar, Northern Ergoth and Hylo are on the
island of Ergoth, with no way east by land. `src/ai/ferry.ts` ships them on their own fleets
(Gunthar's two, Northern Ergoth's two; Hylo has none): a fleet carries one big unit (and
leaders and wizards), loading from within a square of it, and units unloaded from a fleet
that has moved get 0 OP. Each free fleet lands one waiting unit at the first of the landing
squares it can reach (or the land nearest the goal), or sails as near as it can and lands
next turn; empty fleets sail back by sea for more. The movement driver ships them through
module D's own menus (TRANSPORT, LOAD UNIT?, UNLOAD; the two now say which unit and square
they show). Fleets can sail rivers too: the first try landed troops up the river next to
Vingaard. Twelve games each, against `v7`:

| | Score vs `v7` (± standard error) | Nations part | Highlord's / Whitestone's losses | Conquered (not Silvanesti) |
|---|---|---|---|---|
| `v7` | | −950 | 7,741 / 8,365 | Vingaard 11, Lemish 3, Throtyl 2, Palanthus 1 |
| **landing at the top right of the bay west of Solanthus** (`v7-ferry-bay`) | **+832 ± 602** (better on 7) | **−617** | 8,107 / **7,989** | Vingaard 7, Lemish 5, Throtyl 2 |
| landing nearest Vingaard (up the river, `v7-ferry`) | −694 ± 494 | −683 | 7,695 / 10,022 | Lemish 8, Vingaard 5, Throtyl 4 |
| up the river, the south on the front with the recall (`v7-ferry-south`) | −141 ± 426 | −683 | 8,750 / 9,521 | Vingaard 1, Lemish 1, Throtyl 4, Qualinesti 2, Thorbardin 1 |
| up the river, the swap (`v7-ferry-swap`) | −958 ± 573 | −850 | 8,060 / 10,436 | Vingaard 8, Lemish 7, Throtyl 4, Palanthus 1 |

Landing behind the front pays; landing on the front line gets the troops
killed. With the south's armies too, Vingaard almost always holds.

Confirmed on twelve more seeds (13–24): over all 24, that landing scores **+837 ± 522**
over `v7` (better on 15), with a nations part of −658 (−975) and Vingaard falling in 13
games (21). With the south's armies as well (`v7-ferry-bay-south`, twelve games): the best
nations part yet (−450), Vingaard falling in 3 games, the Highlord losing 670 more, but the
score only +120 ± 652.

**What the rules say a front can do** (measured with the movement rules):
a zone of control doesn't stop an army, it only costs it 3 OP more for each step from one
controlled square to another; rivers (but at bridges), mountains (but for the mountain
nations) and neutral countries stop it. So one unit to a square can't seal a line, only
slow the enemy: with the early front manned, a Highlord infantry army from Neraka (38, 19)
needs 13 OP instead of 7 to get west of Throtyl; with both fronts, 27 instead of 13 to get
behind Solanthus. A defender in a fortified square never retreats from losses (only when
wiped out or ordered to); a retreating unit goes to the free neighbouring square nearest
its friends, and is destroyed in place if it has none.

**Built:** `src/ai/front.ts`, generic:
- `enemyCost` and `frontCost`: the OP the enemy needs to reach each square, and to get
  behind a line, with the line manned (its squares blocked, their neighbours in zone of
  control); `frontScore` adds the mean cost over everything behind, so a screen that slows
  the enemy counts even where another way is still as cheap.
- `retreatRoom`: the neighbours a unit could fall back to, never towards the enemy.
- `buildFront`: screens added one at a time, each the candidate with room to retreat that
  most improves the line, while one still does.
- `lineBetween`: a line at a given depth between two fronts (by the enemy's cost), built
  like any front; the forts it takes are its strong points.
- `manLine`: a unit already in a strong point stays; empty strong points get the strongest
  units that can get there (infantry before cavalry); each screen one unit, cavalry first
  (it loses least retreating); then the strong points filled up; the rest are the reserve.
- `Fronts` (a `FrontSet` in the strategy): the lines from front to rear with those between,
  and which to hold: the farthest forward that no enemy is already behind and that the
  units manning it hold against the believed enemy within 6 squares (`holdRatio`). A line
  on a neutral nation's land can't be held.
- In `WhitestoneAi` the fronts come first in each movement phase; the reserve counterattacks
  enemies within 2 squares of the line (`planHarry`, the `counter` settings). Preset `v4`:
  `v3` with `SOLAMNIA` (the early front at Throtyl, the final front across Vingaard,
  Solanthus and Kaolyn, one line between), manned by Solanthus, Vingaard, Kaolyn, Throtyl
  and Lemish.

### Silvanesti: a delaying action

In the scenario Silvanesti starts allied to Whitestone, but it is quickly overwhelmed and
Whitestone has no fleets to reach it. The only questions are **how long to fight, and how
much damage to do before it falls.**

- Fight from its forts and cities, on STAND, where the defender's terrain bonus is
  largest and losses never force a retreat; strike back only at good odds.
- Every enemy trooper killed counts on points, and every turn the Highlord spends there is
  a turn its army isn't marching west or north.
- **Its capital (48, 38) matters most:** as soon as the Highlord holds it while Silvanesti
  is still Whitestone's ally, Silvanesti's units lose half their troops ("SOME OF THE
  SILVANESTI FORCES HAVE DESERTED!"). The nation itself falls only when its three other
  places, (43, 37), (47, 41) and (49, 41), are taken too.
- Silvanesti's griffons carry units, as elsewhere.
- **Its infantry hold fixed posts** (v25): its starting layout, 3 in the
  capital, 2 in the northwest fortress (43, 37), 1 in the southeast tower (49, 41); the
  tower at (47, 41) stays empty. While enemy infantry or draconians could attack them next
  turn, none moves: they stand. Against v24 it falls 0.7 turns later on average.
- **Its griffons hunt under the flier rules** (v24): only squares that
  recon shows under 40 troops, or holding nothing but leaders, wizards and dragons; never
  from a capital, with room to retreat, and they retreat when attacked. With nothing to hunt
  they wait outside, two squares or more from every known enemy, never in the capital.
  Measured by the enemy's dragons, leaders and wizards they take with them: dragons 1.8 →
  4.4 a game against v23, for a fall half a turn sooner.
- How long to hold on is one of the dials (section 7).
- **Its stall buys time for diplomacy**. There are two ways to play it, and
  which is better is not known:
  - **Fleets in the moat:** fleets kept in the water around the capital, so the main troops
    can't be surrounded.
  - **Fleets intercepting:** fleets meet the incoming minotaur fleets and destroy the units
    they carry; the griffons harass those fleets too (griffons hunt fleets cheaply:
    section 6).
- **Partly done: a thorough Silvanesti defence investigation**, playing these against each
  other (and against doing nothing) on many seeds, as strategy variants. v24 (the griffons
  under the flier rules) and v25 (the infantry at fixed posts) came from it.
- **What a doomed defence is for**: everything Silvanesti has will be
  lost. It is for **delay** (time for diplomacy elsewhere, and the Highlord's army kept from
  the west) and **damage** (the enemy taken down with it). Its own units' survival has no
  value, so the approaches are judged by the turn it falls, then by the Highlord's losses
  there, then by the overall score; a fleet whittled down in the moat is doing its job.
- **Built and measured:** `src/ai/doomed.ts` (garrisons; a moat fleet in the
  water by the capital; a unit outside it; the griffons hunting, judged in victory points
  without harrying's safety checks). Four games each (seeds 1–4):

  | | Falls (turn, average) | Highlord's losses there | Score |
  |---|---|---|---|
  | `v4` (dig in) | 16.0 (15, 18, 14, 17) | 2,061 | −6,372 |
  | garrisons only | 14.5 | 1,925 | −6,828 |
  | a unit outside | 14.8 | 1,994 | −6,008 |
  | the hunt | 13.5 | 1,716 | −6,163 |
  | **the moat** | **16.8** (15, 16, 17, 19) | 2,040 | −5,691 |
  | **the moat and the hunt** | 16.5 (15, 15, 20, 16) | **2,574** | **−5,233** |

  The moat delays most; the hunt alone draws the griffons away and the capital falls
  sooner, but with the moat holding it adds a quarter more damage. The garrisons scheme
  falls sooner than plain digging in (the units staying in the forts they start in).
  Version five (`v5`) is `v4` with the moat and the hunt. The moat and the hunt is
  the clear winner, since losses inflicted on the Highlord are a long-term win that pays
  off later, while a few tenths of a turn's delay are worth less.

  **Twelve games each (seeds 1–12):**

  | | `v4` | `v5` (the moat and the hunt) |
  |---|---|---|
  | Final score (average) | −6,505 | **−5,160** |
  | Silvanesti falls (turn, average) | 14.8 | **16.6** |
  | Highlord's losses in Silvanesti | 1,872 | **2,626** |
  | Highlord's losses, all | 7,018 | **7,709** |
  | Whitestone's losses, all | 10,113 | **9,348** |

  `v5` scores better on 9 of the 12 seeds.

  **The hunt refined** (`planHarry`'s `split`: the strongest one, two, … of the fliers that
  can reach a target, for the best damage per attacker, the rest going elsewhere; and
  `bothOrders`: each hunt under the better of LIGHT and HEAVY). Twelve games each:

  | | `v5` | split | **split, both orders (`v6`)** |
  |---|---|---|---|
  | Silvanesti falls (turn, average) | 16.6 | 17.4 | **18.8** |
  | Highlord's losses in Silvanesti | 2,626 | 2,777 | **3,108** |
  | Final score (average) | −5,160 | −5,241 | −4,919 |
  | Highlord's losses, all | 7,709 | 7,614 | 7,386 |

  Over two turns more delay and 18% more damage there. The final score hardly moves (single
  seeds range from −8,455 to −696, so a few hundred is noise). Dragon-only stacks first and
  keeping clear of wizards are left to the model's numbers (a wizard is in the battle it
  plays; a dragon stack under 10 troops is the cheap kill).

  **Silvanesti's other fleets**. `src/ai/intercept.ts`: fleets sail together
  next to an enemy fleet when their naval strength (ships × (55 + 15 × quality −
  fatigue / 2)%) is at least a ratio of what the enemy's could be (believed ships, at the
  minotaurs' quality 5; a fleet seen going in counts at least 20 ships, and anything at sea
  is taken to be fleets, the default Highlord AI's stacks being expected to be four). A
  watched stack's fleets once counted as no ships at all, so the AI attacked; fixed. And Silvanesti's idle
  fleets turned out to be a moat for the two towers (they start between them, at (48, 41)),
  so `moatAll` puts a fleet in the water next to every place. Twelve games each:

  | | Falls (turn) | Highlord's losses in Silvanesti | Score | Highlord's losses, all |
  |---|---|---|---|---|
  | `v6` (moat at the capital) | 18.8 | 3,108 | −4,919 | 7,386 |
  | intercepting (down to 1:2) | 18.2 | 2,909 | −4,998 | 7,413 |
  | a moat at every place | 18.9 | 3,289 | **−4,118** | **7,754** |
  | **both (`v7`)** | **19.0** | **3,312** | −4,296 | 7,741 |

  Interception alone draws the fleets away from the places and does worse; with a moat at
  every place there are seldom fleets left over (four fleets, four places), so it adds
  little. Version seven is `v6` with both.

### Throughout: the quests

The Dragonlances (the Silver Arm, the Hammer of Kharas and Pure Dragon Metal to the
smiths) double a unit's strength and are the only reliable answer to dragons: dragons on
Dragon Fear are never lost otherwise.

The best champion choices are: **Withdraw** a champion
wounded on the quest, **Rest** one wounded off it, and try to **Escape** when captured.
Playing the quest phase thousands of times with every combination of choices found these
give the fastest quest, for both sides (`docs/rules/quests.md`, "Which choices are best").
They are the AI's "optimal quest choices" (section 7). Rescue instead of Escape keeps a
few more champions alive, which is worth points, but slows the quest.

## 5. Playing fair: what it knows

The computer Whitestone uses only what a human player could see:

- the map, with every unit's square and type as shown on it;
- its own units in full;
- the news, the alliance screen and its own diplomats;
- **RECON** on enemy squares: today a single estimate of a square's total troops, between
  70% and 134% of the truth (`docs/rules/movement.md`).

**Watching the enemy move (a toggle).** A human player watches the Highlord's movement
phase and sees which types of unit go where, and players use that all the time, because
a stack can't be seen into with recon. So the AI may, as an option, remember what it
could have seen: each enemy unit's type and where it went, **but only for units it could
have identified by watching** them move on the map. A unit that never moved where it could
be seen stays unknown, and a stack is known only as far as the units seen entering it.
What it remembers is kept in the same estimates as recon (below), so it ages: a stack seen
three turns ago may have changed.

It knows **nothing of how the computer Highlord decides**: no use of its quirks, its
invasion lists or its routes. (The computer Highlord itself will be improved later, so
its quirks are not something to build on anyway.) It plans from what it sees the
Highlord doing.

**Recon will grow.** Recon is planned to reveal more later: troop types, quality,
fatigue and the like, still random, and rolled once per square per turn (asking again
gives the same answer). So the AI should be built around **estimates**: one place that
says what it knows about an enemy stack, filled today from the map and the troop
estimate, and later from the richer recon, with its uncertainty. Its battle judgement
then works from those estimates, never from the real figures. With one roll a turn,
looking again gains nothing, so it asks once per square per turn.

## 6. Battle doctrine

- Attack with HEAVY when the odds are 150 or better, LIGHT when they are lower but the
  square matters, and not at all below about 100 (the attacker's losses don't fall with
  the odds). The odds are estimated from what it can see (section 5).
- Harry only when it is safe: a clear escape route, and no enemy units it knows of in
  range to flank and cut the harriers off (ogres in the mountains and dragons especially).
  Retreat early when the Highlord turns on them in strength.
- Keep wizards with the main army; three nearly double its strength.
- **Wizards' stations** (v26; `wizards.ts`): never in a doomed defence;
  every turn ends with each wizard in a defendable capital where our troops end it too,
  never alone; a capital the enemy could attack next turn gets one. They ferry items
  (module D's ITEM reaches 4 steps of line) and go back where they were.
- **Items for defence** (v27; `items.ts`, `docs/items.md`): only units
  sure not to be eliminated next turn hold items; lances and orbs where dragons could attack
  (an orb only where the stack has no dragons of its own), gnomes and medallions where the
  biggest attack could come. The attack expected is what recon and the icons show, not the
  worst case. One wizard carries them, after every other move is planned.
- **Training** (v28-pure; `training.ts`): infantry and cavalry of quality
  3 or less, fresh (fatigue 4 or less) and 100 troops or more, ending the turn next to the
  enemy, make a LIGHT attack on a stack that can't gain quality (dragons, wizards, leaders
  with them): every unit in a battle may gain +1 quality, and the enemy's mustn't. Never
  a doomed defence's units: they only need to hold out.
- **Lone leaders and wizards** (`docs/rules/combat.md`, "Lone leaders and wizards"): an
  attack on one costs about a trooper and kills it only 10–16% of the time, but forces it
  to retreat, and one with no square to retreat to is destroyed. So:
  - attack an enemy leader or wizard that is alone when its retreat squares are blocked
    or can be blocked (a sure kill: 100 or 200 points, and its bonus gone); otherwise only
    in passing, as a cheap chance;
  - never leave its own leaders and wizards alone where the enemy could surround them;
    keep them with the army, where they also give their bonus.
- **No zone-of-control tricks with leaders and wizards.** The AI doesn't use its own
  leaders or wizards to put enemy units in its zone of control (a lone wizard can reach
  any square, so it would always work, which feels like a cheese strategy), just as it
  leaves the enemy's out of the threat map: counting enemy wizards, which can always
  reach, would mean never harrying at all. A later rule variant may
  change leaders' zone of control.
- Attack from several squares at once; never attack from a river or a bridge (× 0.5 or
  × 0.7).
- Defend in forts and cities on STAND. Order RETREAT only to save a unit that would
  otherwise be lost.
- Keep units above 20 troops, and don't spread them thin.
- Keep pegasi and griffons out of land battles: they carry units. Griffons may attack
  enemy fleets in reach (priority 6).
- With Dragonlances, attack dragons; without, choose battles where they are absent.

## 7. The strength dial: what makes it play better or worse

Its strength should be **how well it plays**, not extra units. The opening menu already
has the blunt handicaps (level of play, each side's starting strength and replacements),
and those stay as they are. On top of them, each aspect of the computer's play gets its
own setting, so a player can, say, face a Whitestone that plans well but fights
carelessly. At every setting it plays fair (section 5).

| Aspect | Weak | Middling | Strong |
|---|---|---|---|
| **Coordination** | Each unit acts on its own | Units gather into armies | One main army in the north and the dwarves in the south, pressing Neraka together |
| **Forward basing** | Armies stay home | Armies leave once the whole army is ready | Each army goes east as soon as it is available |
| **Holding the base** | Stands until destroyed, or flees at the first attack | Holds while it outnumbers the attackers | Holds while it can rotate its defenders; falls back to stronger ground before it is surrounded |
| **Attack judgement** | Attacks whatever is next to it | Attacks at even odds or better | HEAVY at odds of 150 or better, from several squares; LIGHT only where the square matters; harries only when safe |
| **Terrain craft** | Ignores terrain | Defends in forts and cities | Also never attacks from rivers or bridges, takes passes, rotates tired units to cities |
| **Unit care** | Splits and wears units down; fliers fight | Keeps units over 20 troops | Also rests units before battles, keeps wizards and leaders with the main army, uses fliers only to carry |
| **Home defence** | Leaves countries empty | One garrison unit a country | One a country, and recalls forces when it sees an army heading west |
| **Diplomacy** | Diplomats spread at random | A fixed priority list (Zhakar, Palanthus, the Maelstrom, …) | Diplomats where they gain most: near-neutral nations, up to the 25-point limit, alliance tries at the best chances |
| **Fleets** | Ferry units only | Patrol fixed stretches of coast | Patrol the sea lanes enemy fleets use, moving with what it sees |
| **Zhakar** | Defends Zhakar | Harries at good odds | Harries to train, takes passes, presses Neraka from the south |
| **Silvanesti** | Gives it up at once | Holds the forts for a few turns | Fights from every fort to the end, for the most damage |
| **Recon** | Doesn't recon; judges by what's on the map | Recons squares it means to attack | Recons every threat and target each turn, and weighs the estimates' uncertainty |
| **Watching movement** (a toggle) | Off: only the map and recon | | On: remembers the type and destination of every enemy unit it could have seen move |
| **Quest choices** | The original computer's random choices | | Optimal: Withdraw, Rest, Escape |
| **Consistency** | Often takes a second-best choice | Sometimes | Always takes its best choice |

- **Presets** set every aspect at once, for example *Novice*, *Standard*, *Veteran* and
  *Expert* (how an experienced player plays), with *Custom* to set each one.
- **Where it lives:** the Options panel's "Computer player" group: a preset, and the
  aspects below it when Custom is chosen.
- **Saved games:** the original's save files have no room for these settings, so the
  remake needs to keep them alongside each saved game (or apply the current settings when
  one is loaded). A design question for later.
- **The Highlord later:** the same idea. The classic computer Highlord (modules B and C,
  as the original plays) stays the default. Improved versions of it can then have the same kind
  of aspects, and play fair the same way.

## 8. Measuring and tuning "safe"

"Safe" (priority 4) should be something the AI measures with the game's own rules, from
what it can see (section 5), with a few numbers tuned by playing.

**The threat map.** Each turn, for every enemy unit it knows of, the AI works out where
that unit could get to next turn, with the real movement rules (`docs/rules/movement.md`):
forest costs 2, each step from one enemy zone of control to another +3, mountains only for
the mountain nations, fliers 1 everywhere, each unit's own operation points. That gives,
for every square:

- which enemy units could attack it next turn, and their estimated strength;
- which squares the enemy could put in its zone of control by next turn.

Ogres and dragons need no special case: Blode's and Kern's units path through Neraka's
mountains, so their reach shows up on flanks Whitestone can't use, and dragons fly far,
so the squares beside their possible landing places show up as zone of control across an
escape route. The threat map also serves the base's defence and the recall of armies
when the Highlord moves west.

**The tests.** A harrying group is safe when:

1. **Escape:** it has a path back to the base or other strong ground that it can still
   afford in operation points even if the enemy puts zones of control on every square it
   could reach, and at least two such paths, so that one dragon can't close them all.
2. **Exposure:** if everything that can reach it attacks next turn, its expected losses
   stay below a limit. The combat model (`src/rules/combat/model.ts`) gives the expected losses
   from the threat map's estimates.
3. **Not cut off:** no known enemy units can reach squares that would block every route
   home.

**Serious attention.** If the enemy strength that can reach the group within two turns is
more than a set multiple of the group's own, it withdraws early. With "watching movement"
on, enemy strength that moved towards the group this turn counts extra.

**The numbers to tune:** the exposure limit; the "serious attention" multiple; how far
ahead it looks (one turn, or two for dragons); and how pessimistic it is about estimates
(recon gives 70–134% of the truth; the top of that range is the careful setting). These
are what the strength dial's settings change: a weak AI checks only adjacent enemies with
average estimates, a strong one looks two turns ahead and assumes the worst.

**How to tune them:**

- **Test positions**, as unit tests: built situations where the right call is clear, for
  example ogres able to come through the mountains behind the harriers, a dragon able to
  land on the escape route, a lone weak garrison in Neraka. The AI must attack, decline or
  pull back as it should. These keep the rules honest.
- **Self-play:** the computer Whitestone against the classic computer Highlord in
  engine-only games, hundreds per setting with the same random seeds, scored by enemy
  troops killed against its own lost, harriers lost to being cut off, and how often and
  how soon Neraka falls. Pick the best settings by a search over them.
- **A player's eye:** watching some of its games and flagging decisions that look wrong;
  those become new test positions.

The threat map is the first piece to build: it depends only on the movement rules and
what the AI can see, and can be tested on its own.

**Built:** `src/ai/reach.ts` (the movement rules as pure functions, checked
against the engine: thousands of single steps, and every square 50 units can end on) and
`src/ai/threat-map.ts` (which known enemy military units could attack each square, their
strength, and possible zone of control next turn, leaving out leaders and wizards, which
can be anywhere at any time and are vulnerable alone; and `nextTurnOp`, the OP a unit gets back). A whole
map for all 54 Highlord units in a turn-8 position takes about 0.4 seconds.

**The knowledge layer:** `src/ai/knowledge.ts` builds the AI's picture from
what a player sees. The map shows a single unit's icon (its type, and ogres, elves and
kender by race) but a stack only as "several units"; recon gives 70–134% of a square's
troops, once per square per turn; watching movement (the option) logs each enemy unit's
icon and where it went. From these come the believed enemy units the threat map works
on. In the turn-8 position, against the threat map of the true units (1,088 squares
threatened):

| What the AI uses | Real threats missed | Squares flagged that aren't threatened |
|---|---|---|
| Watching movement | 0 | 74 |
| The map only, careful: any stack may hide a dragon | 0 | 374 |
| The map only | 338 (dragons hidden in stacks) | 71 |

So watching movement is what makes harrying both safe and possible; without it the AI
must choose between missing dragons and seeing them everywhere. This is the "watching
movement" toggle and the careful setting on the strength dial.

The watching itself is `MovementWatcher`: each time it looks (at the start of every
module, say) it compares the enemy's visible positions with the last look and logs units,
by icon, that moved, appeared or vanished. At its first look it knows only the units
standing alone. Over a whole computer Highlord turn it accounts for every unit that moved.

**The base defence:** `src/ai/base-defence.ts` (`assessBase`). For each square of
the base: the believed enemy units that could attack it next turn (threat map); those
attackers fought against its defenders on its terrain 300 times with the combat model, for
the expected share of troops lost and the chance of being destroyed; and whether its
slowest unit could still reach a square no enemy can attack if the enemy put zones of
control wherever it could be. It holds if every square is within the limits (at most 30%
expected loss, at most 10% chance of destruction: first guesses, to tune) and none is cut
off; otherwise it falls back to the least threatened square the garrison can reach,
fortified ground first, then the nearest. Tested: a strong garrison holds against a weak
threat; a weak one facing dragons and big stacks falls back, out of the infantry's reach;
a garrison strong enough to win the fight still falls back when fast units could surround
it.

**Rotation:** `src/ai/rotation.ts` (`planRotation`). Fatigue recovers from
unused OP, twice as fast out of enemy zone of control, and a city or fort adds 20% to the
rate (which offsets being far from home). So a tired unit at the front (fatigue 8 or
more, 32% weaker) swaps with the strongest fresh unit resting in the city or tower, only
if that one is at least as strong (troops × quality × fatigue) and both moves can be made
this turn; the fresh unit leaves first, so a full city still has room. Tested: a swap; no
swap without a fresh unit or with a weaker one; a full city; no swap a unit can't make.

**Safe harrying:** `src/ai/harry.ts` (`planHarry`). For each believed enemy
square in reach, the free units that can move next to it this turn attack (within stacking
limits, never from a river, stream or bridge), and the plan stands only if: the combat
model's average odds are at least 150; where the harriers end up, everything that could
reach them next turn stays within the base's loss limits; each group has a clear escape
route (`clearRoute`): it could get back to the base next turn, and no enemy other than
the target's own units could get into the corridor between to flank it; and no serious
attention (`seriousAttention`): the enemy that could reach them within two turns is no
more than twice as strong. Among safe targets it takes the best trade, then looks again.
The base defence keeps its stricter escape test (a square no enemy can attack): from next
to a target that test can never pass, since the target itself can reach everything near.
Tested: a weak lone target is harried; not with dragons and big stacks able to fall on
the harriers; not a target too strong; not with fast units able to cut them off; and an
ogre in Neraka's mountains, at (44, 16), stops a harry on (39, 9) that Neraka infantry in
the same square would not.

**Withdrawal:** `planWithdrawal` in `harry.ts`. Harriers out beyond the
base go back when the Highlord turns serious attention on them, or where they stand they
would lose more next turn than the limits allow; not merely because some enemy is within
flanking range (harriers out will often have one). Each goes to the least threatened haven
it can reach, or as near one as it can get. Tested: back to the city under serious
attention; staying under a light threat.

**Neraka's tower:** `src/ai/tower.ts` (`planTower`), (40, 18). Empty: up to
two of the strongest units that can reach it move in, if they could hold it (their
exposure there next turn within the limits; the tower's +150% helps). Held: attacked by
the harrying rules. Tested: occupied when empty and holdable; left alone when a big army
could fall on it; attacked when held by a weak unit.

**The turn driver, version one:** `src/ai/movement-driver.ts` presses the
AI's plans as the keys a human uses in module D; `src/ai/whitestone.ts` (`WhitestoneAi`)
answers every key of Whitestone's turn: it watches the enemy move, plans each movement
phase (withdraw, hold or fall back, rotate, tower, harry, march everything else east, one
garrison unit per home country), takes the optimal quest choices and sensible combat
orders, and in version one does nothing in diplomacy or subversion (`src/ai/diplomacy.ts` adds
diplomacy later). It plays whole games to GAME
OVER against the classic computer Highlord. **But it plays worse than doing nothing**
(`src/studies/ai-vs-passive.test.ts`, three games): average final score −9,323 against
−6,018 for a Whitestone that never moves. It marches units east (about 13 at the base by
midgame) but never harries: the safety tests never found a target.

**Why (the diagnosis; `src/studies/ai-diagnosis.test.ts`, three games each):**
the AI does not lose more; it makes the Highlord lose less. Average points lost per game:

| | Do-nothing Whitestone | AI version one |
|---|---|---|
| Highlord lost | ~9,000 | ~5,300 |
| …in Whitestone's home countries | ~5,100 | ~2,200 |
| Whitestone lost | ~9,100 | ~8,100 |
| …near the forward base | ~100 | ~2,600 |
| Nations part of the score | −3,067 | −3,400 |

The computer Highlord bleeds attacking defended Whitestone countries (it readily attacks
forts); with the armies marched east that mostly stops, while the army at the base never
harries and loses about 2,600 points there. Version one gets the worst of both.

**Version two: the nations' roles.** `src/ai/roles.ts`: `roleOf` (priority 1's
table; version one has no diplomacy, so any nation that joins mid-game counts as joined
by a declaration of war), `defensivePosition` (the best ground a unit can reach in its own
country: terrain bonus, then least threat, then nearest) and `homeUnderThreat` (the enemy
that could attack a garrisoned square of the country next turn outweighs the units there,
terrain counted; with no garrison, its forts). In `WhitestoneAi`: defending nations dig in;
a marching nation whose home is under threat keeps its units there, digging in; one
garrison unit per marching nation digs in; a marcher never ends in the open where a
stronger enemy could attack, and digs in if it stands in such a place with nowhere safer
ahead; marchers of quality 2 or less skirmish under LIGHT orders (`planHarry` with
`attOrder: 1`, odds 100 or better, an escape to the base or a Whitestone fort). Three
games, the same seeds:

| | Do-nothing | Version one | Version two |
|---|---|---|---|
| Final score (average) | −6,018 | −9,323 | −8,853 (−7,933, −8,968, −9,659) |
| Highlord lost | ~9,000 | ~5,300 | ~5,800 |
| …in Whitestone's home countries | ~5,100 | ~2,200 | ~2,400 |
| Whitestone lost | ~9,100 | ~8,100 | ~8,200 |
| …near the forward base | ~100 | ~2,600 | ~250 |
| …in Silvanesti | | | ~3,500 |
| Nations part | −3,067 | −3,400 | −3,400 |

Better than version one, still worse than doing nothing. **But those games had two bugs**
(below), so the version-two numbers above are not version two's.

**Strategy variants:** `src/ai/strategy.ts` holds the strategy as settings
(`Strategy`: when to march, garrisons, digging in, recall, skirmishing, the harrying
limits, role overrides) with named presets (`STRATEGIES`); `WhitestoneAi` takes one, and
the diagnosis study plays them by name (`AI_MODES=passive,v2,hold`). Isolating the parts
of holding at home showed that **digging in** cost the points: it took armies out of their
cities (Silvanesti's from its fortified city to towers and a fortress, Solanthus's from its
city to the Clerist Tower's fortress, which scores higher), and the cities were taken.
Fixed: a unit in a fort (+150% or more) stays; one elsewhere goes to the least threatened
fort in reach, the nearest first. And the AI took the **starting allies for nations that
joined by a declaration of war** (its first look at the statuses compared against nothing),
so Solanthus defended and nothing marched. Fixed. Three games each, after both fixes:

| | Do-nothing | `hold` (nobody marches) | `v2` (Solanthus marches) |
|---|---|---|---|
| Final score (average) | −6,018 | −7,560 (−7,516, −8,404, −6,760) | −7,328 (−8,038, −6,561, −7,384) |
| Highlord lost | ~9,000 | ~7,700 | ~6,900 |
| …in Whitestone's home countries | ~5,100 | ~3,800 | ~2,200 |
| Whitestone lost | ~9,100 | ~10,000 | ~8,500 |
| …in Silvanesti | ~3,800 | ~3,700 | ~3,700 |

Still worse than doing nothing, and the harrying never attacks (no target passes the
safety tests). **What this showed most:** Whitestone starts with only two allies,
Silvanesti and Solanthus; the western nations of the march table (Gunthar, Hylo, Northern
Ergoth, Qualinesti, Thorbardin, Caergoth, Palanthus, Tarsis) are neutral and join only by
diplomacy (or a Highlord declaration of war). With no diplomacy none of them ever joined,
so "march east" meant Solanthus alone, while the Highlord's diplomats took Palanthus,
Qualinesti, Thorbardin and Tarsis unopposed. Diplomacy (priority 2) comes first.

## 9. Answered

Answered by studies in the engine: the quest choices (Withdraw, Rest and Escape are the
best; "Throughout: the quests") and fliers against fleets (griffons hunt them well;
priority 6).
