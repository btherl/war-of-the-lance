# The computer Highlord (modules B and C)

(For a description without the code, covering diplomacy, battles and the sea as well, see
`docs/highlord-strategy.md`.)

A technical account of the computer player, modules B and C (the code is in `src/rules/computer/`,
written from `objectives.md` and `computer-moves.md`). Labels (L85AF …) point into the decompiled
modules. Both are verified byte for byte against the original
(`src/rewrite/highlord.original.test.ts`, and every computer turn in `game.test.ts`).

The computer plays its turn in two steps: **B** decides what every unit should do (an
*objective* per slot), **C** moves the units and decides which Whitestone stacks to attack.
Then the turn goes on as for a human: naval combat (J), land combat (F/H).

In B, a unit's **strength** (L5CB3) is its troops, adjusted (C has its own: `computer-moves.md`,
Part 18):

- leaders count 50, wizards 350 (or 700 in B's opening tally), dragons × 150 (× 300),
  citadels their troops as they are;
- then × (80 − fatigue + 10 × quality) / 400, rounded down.

## B: objectives

B's exact rules are in `docs/rules/objectives.md` (the strength tallies and the level, every
objective's thresholds and force sizes, the invasion, the free units and reserves, the fleets,
the waypoints and B's DATA). In short: B totals both sides' strengths and sets the aggression
level (RX+51 keeps level / 3 for C); gives units objectives in order (Neraka, the Highlord's own
nations, Whitestone capitals with a Highlord unit on them, the invasion when the level is 4 or
more, a weakly held Whitestone capital, Silvanesti's and Solanthus's key squares and the Clerist
Tower); sorts the rest into free units and reserves; sends the fleets to the invasion's coast;
turns each target into a route waypoint (U8/U9); and leaves the landing square in UN+0/1 for C.

## C: moves

C's exact rules are in `docs/rules/computer-moves.md` (the order of moving, each unit's steps and
the tries around what blocks it, the dragons', leaders' and wizards' own targets, the fleets' sea
regions, loading and unloading with the `cargo-slot` fix, the attack decision's sums, every draw
and C's DATA). In short: C moves the side's units class by class (foot units, pegasi and griffons,
dragons and citadels, leaders and wizards, fleets), each towards its target and, once there, its
waypoint, a square at a time, trying up to six other directions from a preference table when the
way is blocked, and stopping where it arrives, runs out of OP or stalls; fleets sail from sea region
to sea region towards B's landing square and load or unload one unit there. Then, for each
Whitestone stack in the Highlord's zone of control (fortified squares first), it adds up the
defenders' strength (C's own strength formula, not L5CB3's) and the Highlord units' next to it,
and gives those units the stack as their order when the sum is enough for the level (RX+51). Then
the turn goes on with module J.
