# Turn sequence, reinforcements, recovery and victory

These are the rules as the original code implements them: the turn's sequence and its flags.
Module A (reinforcements, replacements and event items) is `docs/rules/reinforcements.md`, module
S (country status, victory, initiative and recovery) `docs/rules/status.md`, and module Q (the
start of a turn) `docs/rules/turn-start.md`.
References point into the decompiled modules (`<module>.bas`).

## Program flow

```
HELLO → Y (title, manual-lookup question) → Z (machine setup) → U (opening menu)
      → Q (start of turn) → P (messages) → … phases … → S (status, victory, initiative, recovery)
      → D (human movement) or B/C (computer Highlord) → F/H (combat), J (naval), I (battle display)
```

- Zero-page $09 holds the next module. A module ends with a top-level `RETURN` (or `END`)
  back to the BASIC loader V1.
- Module G is the save screen, reached from the movement phase.
- The exact order of the middle phases (quest W/P, reinforcements A, subversion K,
  diplomacy E) for each side is not set out here. It matches the manual's order.

## Game state flags

| Address | Contents |
|---|---|
| `TU` | Turn number. Turn t is year `348 + INT((t − 1) / 5)`, season `(t − 1) mod 5` (MAR/APR … WINTER) |
| `TU + 1` | The side whose movement/combat phase it is: the initiative side first, then the other (0 Highlord, 1 Whitestone) |
| `TU + 3` | Game result: 0 Highlord instant win, 1 Whitestone instant win, 2 end of the 30 turns |
| `TU + 4/5` | Victory score, 16-bit, stored + 30000. Positive favours Whitestone |
| `TU + 6 … 25` | Nations conquered this turn (for the message phase) |
| `TU + 607 + n` | Nation n's status × 50 + low part. Status: 0 allied to Highlord, 1 allied to Whitestone, 2 neutral, 3 conquered by Whitestone, 4 conquered by Highlord |
| `TU + 642 …` | History of news events, 30 entries, newest first |
| `UN + 23` | The side with the initiative |

## Start of turn (module Q)

This is in `docs/rules/turn-start.md`: the turn counter and the "moved" flags, turn 1's starting
strengths, the conquest checks (and the units removed), the cargo flags, Silvanesti's desertion,
instant victory, the end of the war after turn 30, and the news events (the decision tree for each
year, the 24–29 chain), with Q's DATA and the stray read L5D5A.

## Playing on (the remake's addition)

`GameOptions.playOnOffered`; the Play page offers it in every game. At the GAME OVER that the
end of the war brings (TU+3 = 2, not an instant victory), C plays on. S restores the state it
started with (its turn modifier is turn 30's again, P having stopped before choosing turn
31's), sets TU+3 to 200, and P starts again after the news: the Highlord-advance report and the
turn's modifier, then W and the rest of turn 31. Q ends the war at turn 31 only while TU+3 < 31
(`turn-start.md`, "The end of the war"), so the game goes on until an instant victory or the
GAME OVER after turn 200 (for good: the quest counters TU+572/573 run a few turns ahead of the
turn, and must stay bytes). Checked in `src/engine/play-on.test.ts`. S's part, key by key, is
`docs/rules/status.md`, "GAME OVER". Rules that read the turn
keep their formulas past 30: the news's year 6 tree for every later year, quality gains in
battle a little likelier (98 + turn / 6), the Highlord's objectives asking for more strength
(turn × 10).

## Reinforcements, replacements and event items (module A)

This is in `docs/rules/reinforcements.md`: the arrivals (a wizard, Soth and two undead units after
news event 55, a flying citadel after 56 or 59, the good dragons after 35, a Draconian unit, the
Clerist Tower knights), the squares they are placed on (by Neraka and by the side's capitals), the
replacements (their level: 2 more for a computer side; the draws per unit with their
`'replacements'` key), the items the turn's news events award and which units receive them, the
screens and waits, with A's DATA.

## Module S: the status screens, the score, the initiative, recovery, forts and OP

This is in `docs/rules/status.md`: the turn's modifier (UN+28 = 3–6), the country status screen,
the score (the tallies, the victory points, TU+4/5) and its screen, GAME OVER (with and without
play-on), the last used slots (TU+332/333), the initiative, recovery, forts and the OP, with S's
DATA (the words and the base OPs), the draws, the zone of control calls and the `fortune` and
`initiative` fixes.
