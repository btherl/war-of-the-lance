# Items: who can hold one safely

The item strategy starts with defence. An item goes only to a unit we are
sure won't be eliminated, because **an item held by an eliminated unit is lost**: module H's
L80FA zeroes the unit's item byte with its troops. This note lists every way a unit is
eliminated, measures the battle risks with the combat model, and derives the rules for
choosing a holder.

The study is `src/studies/item-holders.test.ts`:

```bash
STUDY=1 npx vitest run src/studies/item-holders.test.ts
```

It runs 4,000 battles a cell and writes the full tables to `local/item-holders.txt`.

## Which items move

The gnome technology, the orb, the medallion and the lance can be transferred. The banner and
the armour stay with their unit (`docs/rules/movement.md`, Items). A unit holds at most one
item that can be transferred. Only infantry, cavalry, leaders, Draconians and wizards can
receive one; fleets, pegasi, griffons, dragons and citadels can't.

## How a unit is eliminated (from the code)

1. **Its side is destroyed outright in a battle.** This happens when the defender's loss
   reaches its troops less 10 (`docs/rules/combat.md`, Losses). Every unit of the side that
   took a loss is eliminated, whatever its own troops. This is how big units die.
2. **It falls below 20 troops** after its share of the side's loss. This applies to
   infantry, cavalry, pegasi, griffons and Draconians; other units die at 0. The loss is
   shared out in proportion to troops, so every unit loses about the same fraction. Small
   units therefore cross the line first, and better quality loses less (quality 7 loses 60%
   of what quality 3 does).
3. **It has to retreat and has nowhere to go.** It is then destroyed in place: it loses a
   third of its troops, plus 70 if it has under 60, so a unit under 60 troops dies. A
   defender retreats on its own only outside fortified squares, after losing more than a
   ninth of its troops (its chance falls as its losses grow). In fortified squares (cities,
   towers, fortresses, dwarven forts, and coast and sea) a defender on STAND retreats only
   when wiped out.
4. **Its nation is conquered.** All its units are disbanded, with their items, wherever they
   stand (module Q). Its fleets stay.
5. **It is aboard a fleet that sinks.** Cargo loses all its troops when its fleet sinks, and
   a share of them whenever the fleet is hit (`docs/rules/naval.md`).
6. **Leaders and wizards** are lost on their own roll in every battle they take a loss in:
   they survive if `100 × RND < 87 + type + quality ÷ 2`, less 10 when their side was wiped
   out, and never once a unit of the side has died for want of a retreat square. That is
   about 4–5% of battles with an army and 10–16% alone. So they are poor holders, even
   though they can take items.
7. **Silvanesti's units** lose half their troops each turn the Highlord holds its capital.
   That is covered by the doomed-nation rule below.

A square is fought over **once a turn**. Every attacker targeting it joins the one battle.
The defenders can only be attacked again after they retreat and the attackers advance into
the square, and that doesn't happen in a fort. So the risk to weigh is one battle a turn, but
it is re-checked each turn as troops wear down.

## What the battle risk depends on

Assume STAND against HEAVY: the AI's defenders stand, and the Highlord's posture% is then
100. The defender is destroyed outright when

```
INT(size × roll / 100) × odds / 150 + 2 × defDragons ≥ defTroops − 10
```

The terms:
- `roll` is 20 to 29.
- `size = attTroops − (attTroops − defBigTroops) / 3`, plus `30 + 15 × attDragons` when the
  attackers have dragons.
- `odds = 100 × S_att / S_def`, at least 50, and 500 once `S_att > 5 × S_def`.
- The losses grow × 1.2 under event 7 and are halved in winter.

Writing `a` for the attackers' troops over the defenders', destruction needs about
`(2a + 1) × odds ≥ 1,550` at the top roll. So it is a matter of **ratios**: attacking troops
against ours, and attacking strength against our strength on our terrain. It is never the
absolute size of our stack. Two infantry of 200 are no safer than one against twice the
attackers.

## Measured (combat model; infantry of 200, quality 3, STAND against HEAVY)

The table shows, for each terrain, the attacking troops as a multiple of ours at which the
stack starts to be destroyed outright:

| Terrain | Infantry only | With 3 dragons attacking |
|---|---|---|
| grass | 3× (90%) | 2× (90%+; 22% at 1× for a lone unit) |
| forest, mountain | 3× (20–30%) | 2× (31% for one unit), 3× (60–80%) |
| port city, fortified city, tower | 4× (25%), 6× (100%) | 3× (20–30%), 4× (55–95%) |
| fortress | 6× (100%) | 4× (5–30%), 6× (100%) |
| dwarven fort | 6× (70%) | 6× (80–100%) |
| city, surrounded | 3× (18%), 4× (100%) | 2× (21–90%) |
| fortress, surrounded | 4× (20%), 6× (100%) | 3× (11%), 4× (50–90%) |

In the open, a stack also retreats in 50–75% of battles even at even troops, so a blocked
retreat is a real risk there. In fortified squares it never retreats unless it is destroyed.

**The weakest unit of a stack** goes long before the stack does:
- With 200 + 200 + 60, the 60 is lost in 52% of battles on grass at 2×, and in 91% in a city
  at 4×, where the 200s are destroyed only 25% of the time.
- With 200 + 200 + 100, the 100 holds as long as the stack does in a fort. In a city at 4× it
  is lost in 57% of battles, against 25% for the stack.

## The rules for a holder (defence)

A unit is **eligible** to hold an item only if all of these hold.

1. **Type:** infantry, cavalry or Draconians: the big units. Never leaders or wizards (lost
   in 4–5% of their battles with an army, more alone), and never the types that can't take
   an item.
2. **The biggest unit of its stack, with at least 100 troops.** Losses are shared out by
   troops, so small units die first: one of 60 is lost far sooner than one of 100, and that
   one sooner than one of 200. Among equals, higher quality is better: it loses less.
3. **On a fortified square:** a port city, fortified city, tower, fortress or dwarven fort.
   There it never retreats on its own, so it can't be destroyed for lack of a retreat
   square, and the terrain doubles or triples its strength. In the open it retreats even at
   even troops and is destroyed at 3×.
4. **Not surrounded:** a surrounded defender fights at 35–55% strength, and a surrounded city
   falls at 3× instead of 4×. Module F counts it as surrounded only when every neighbouring
   square is in an attacker's zone of control and none holds its units. So it qualifies with
   one of our units next door, or with a neighbouring square no known enemy could put in its
   zone of control next turn. (As first built, it needed a unit next door. That barred every
   lone garrison, even those far from the enemy.)
5. **Its stack survives the attack expected next turn.** Take everything the enemy could
   attack it with next turn: the threat map's attackers on its square, with their dragons.
   Their troops are what recon shows (70–134% of the real number). Their quality is what
   their icons show (hobgoblins and kender 2, plain infantry and cavalry 3, ogres and
   draconians 4, minotaurs 6, Soth's undead 7, pegasi and griffons 1; a stack takes the
   mean of the units seen going in, else 3). The combat model fights that battle at the
   top roll, with no event (event 7, losses × 1.2, is bad luck), and with the stack's own
   transferable items left out. (The worst case, recon's troops ÷ 0.7, quality 3 throughout
   and event 7, would move items away from fronts that held.) The stack must not be
   destroyed outright, nor the holder eliminated. As a rule of thumb from the tables: the
   attacking troops stay under 3× ours
   in a city or tower (2× with dragons), or 4× in a fortress or dwarven fort (3× with
   dragons).
6. **Its nation won't be conquered:** never a doomed nation's unit (Silvanesti's). Conquest
   disbands every unit of the nation, wherever it is, but it needs the enemy holding the
   capital. So the nation's capital must be safe for the next turn: no enemy could attack
   it, or the stack ending its turn there comes through the worst case of rule 5. The
   Clerist Tower's knights (units 200–202) are disbanded with Solanthus, so they go by
   Solanthus's capital. (As first built, this barred any nation whose home was merely
   threatened. On the front that was all of them, and no item could go anywhere it was
   needed.)
7. **Not to be shipped:** a holder doesn't go aboard a fleet or a flier. If it must, its item
   is handed off first.
8. **Re-checked every turn:** troops wear down and armies move. When a holder stops being
   eligible, its item moves to an eligible unit, by ITEM directly or by the wizard, before
   the battle comes.

## Who should hold them (`src/ai/items.ts`, v27)

Once the turn's moves are planned (normal movement and rotation), the items go to eligible
holders, at the squares where those holders end the turn:

- **Lances**, where the most dragons could attack (then the biggest attack).
- **Orbs**, where dragons could attack and the stack has no dragons of its own, the most
  dragons first. An orb can turn our own dragons away too.
- **Gnome technology and medallions**, where the biggest attack could come.

Lances are placed first, then orbs, gnomes and medallions. A holder takes one item (a unit
holds one), so each item flows on to the next most threatened place. Where no place wants an
item, it stays if its holder is eligible; otherwise it goes to any eligible holder still
free, the most threatened first. On a tie it stays where it is. A holder is emptied before it
is given another item; two holders that would swap are left as they are.

Within ITEM's reach, the holder hands an item over directly. Otherwise **one wizard** makes
all the moves in turn (`wizards.ts` `planItemRound`). It takes each item from its holder
and hands it to the new holder, then goes to its station for the turn. It is a wizard not
holding a threatened capital, if there is one, and the nearest. A move it can't make (no
square in reach of an end, or no way to its station after) is left for next turn, and so is
one into a holder that still has its item then.

The effects of the items themselves come into the next step, which item goes where; they also
help their holder survive. The lance doubles its holder's strength, which lowers the odds
against its stack. The medallion adds 10% to the whole side. The orb can turn the enemy's
dragons away, and the dragons' part of `size` with them.
