# The new computer player's modules (src/ai/)

The new computer Whitestone, not the classic computer Highlord. How it plays is described in
`docs/whitestone-strategy.md`. Strategies are compared by playing them against the classic
computer Highlord on the same seeds with keyed dice (`tools/study.mjs`, `tools/study-compare.mjs`).

## The player and its settings

- `whitestone.ts` (`WhitestoneAi`) is the player: it answers every key of Whitestone's turn.
  `WhitestoneAi.purposes` records each unit's purpose in the last plan, meaning the step that
  claimed it.
- `strategy.ts` holds the strategy variants as settings (`Strategy`, with named presets in
  `STRATEGIES`). New variants go there, so they can be played against each other and
  committed records still reproduce. `LATEST` names the latest version: it is the default,
  and the only one the whole-game tests play.
- `movement-driver.ts` presses a plan as module D's keys.
- `roles.ts` gives each nation's role and where its units dig in.
- `test-board.ts` places units for scenario tests.

## What the AI may know

- `knowledge.ts`:
  - the map's icons (`observe`);
  - recon, once per square per turn;
  - the movement log and `MovementWatcher`. This is the watching option: it compares the
    enemy's positions each time it looks;
  - `knownEnemies`, for the threat map.
- `threat-map.ts`: what known enemy units could attack, or put in their zone of control, next
  turn, plus `nextTurnOp`. It counts military units only: leaders and wizards are left out.
- `fleet-watch.ts` (`FleetWatch`) follows the enemy's fleets: which are loaded (units vanish
  beside them), newcomers, and `landingThreats`.
- `reach.ts`: module D's movement rules as pure functions (`stepRule`, from
  `src/rules/movement/steps.ts`, and `reach`), checked against module D driven by its keys. `MoveIndex` indexes the units and zones of control by
  square once per search, as DRAW.F's `unitsInSquare` and `zoneOfControl` find them (scanning
  every slot at each step was most of the AI's time).
- `fatigue.ts` predicts module S's recovery and prices a move in fatigue.

## Land

- `front.ts` builds and holds fronts anywhere. It weighs:
  - the enemy's cost to get behind a line;
  - screens with room to retreat;
  - lines between two fronts, for a fighting retreat;
  - manning;
  - which line to hold.
- `base-defence.ts` decides whether the forward base holds or falls back (`assessBase`).
- `rotation.ts` swaps tired defenders for fresh ones (`planRotation`).
- `support.ts` reinforces threatened capitals.
- `sally.ts` plans sallies from strong points.
- `harry.ts` plans safe harrying and withdrawal (`planHarry`, `clearRoute`,
  `seriousAttention`, `planWithdrawal`).
- `tower.ts` takes Neraka's tower (`planTower`).
- `mountain-harry.ts`: dwarves stationed on the mountains beside a route the enemy's armies
  take (Zhakar's eastern rim) attack what passes.
- `dragons.ts` keeps our dragons near where they'll be needed (the frontier capitals).
- `airlift.ts`: Qualinesti's airlift. Once Qualinesti is safe, the pegasi carry the elves to
  the front.
- `doomed.ts` is a doomed defence (Silvanesti: garrisons, a moat fleet, a unit outside, the
  griffons hunting). It is judged by delay and the enemy's losses, never by its own units'
  survival.
- `training.ts` puts low-quality units under LIGHT orders next to the enemy's attack, for the
  experience (`planTraining`). In v28-pure, only stacks that can't gain quality go.
- `leaders.ts` (`planLeaders`) places leaders on the line.

## Sea

- `navy.ts` (`planNavy`):
  - puts free fleets on patrol at the gates (`NAVY` in strategy.ts narrows where a patrol
    stops passing fleets);
  - intercepts loaded transports;
  - answers module J's battle menus (`navalChoice`).
- `fleets.ts` (`planFleets`, from v13) replaces the gates. Our fleets attack together from one
  square when the odds are above 1:1; otherwise they keep to port. `ferrySafe` holds the ferry
  back from stronger enemy fleets.
- `intercept.ts`: fleets intercepting enemy fleets (module J; `docs/rules/naval.md`).
- `ferry.ts` ships waiting units: musters, several ferries at once (`assignFerryFleets`), and
  other routes by `chooseRoute`, keeping away from enemy fleets with `keepDistance`.

## Allies, items and wizards

- `deploy.ts` places a new ally's units in module E's DEPLOY step (`planDeployment`,
  `DeployDriver`; each nation's `DEPLOY` is in strategy.ts).
- `diplomacy.ts` plays module E from what its screens show (AG, AL, DR and its own
  diplomats): one alliance attempt a turn, then the diplomats' missions. `pack`, on trial from
  v17, gives each target the diplomats that move it most.
- `items.ts` gives items to the units sure to survive next turn (`survey`, `allocateItems`;
  see `docs/items.md`).
- `wizards.ts` carries the items (`planItemRound`) and stations the wizards.
