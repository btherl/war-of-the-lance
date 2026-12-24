# Random numbers: the original's, and the remake's

The findings, and what the remake does about them. The tests are
`src/engine/applesoft/rnd-cycle.test.ts` and `src/engine/human-timing.test.ts`.

## Applesoft's RND falls into short cycles

`RND(1)` multiplies its seed by a constant, adds another and swaps two bytes
(`src/engine/applesoft/rnd.ts`). From any seed it settles, within about 100,000 draws,
into a cycle that then repeats exactly. Surveying 400 random seeds:

| Cycle length | Seeds ending in it |
|---|---|
| 37,758 | 50% |
| 32,366 | 26% |
| **202** | **18%** |
| 4,082, 12,559, 518, 2,210, 1,134 | the rest |

Every cycle's numbers are spread evenly over 0–1, so a single draw is fair. But the
**202-number cycle is badly patterned:** taking every 101st draw gives just two numbers in
turn, so a 30% check made at that stride comes out right or wrong 70 points too often. On
the long cycles, draws taken at any stride from 1 to 600 behave like true random ones.

## The original always plays on one cycle, with the player's timing choosing where

- The original never reseeds RND (every module calls `RND(1)`), and its starting RNDSEED
  is fixed, so every game follows the same sequence into the same cycle: **37,758
  numbers**. All eleven of the AppleWin save states are on it; the one at the opening
  menu is about 1,100 draws short of it.
- **Every key loop calls RND while it waits**: `RND`, read the keyboard, round again until
  a key is down (A, D, E, F, H, I, J, K, Q, S, Y in the compiled code, U and W in
  Applesoft). Measured on the headless //e: **about 220 calls a second** in the compiled
  modules (D 232, F 208), **about 45** in the Applesoft ones (W), and none while module P
  animates its pictures, during INPUT, or in G.
- So between two keys the game draws a fixed run of numbers, but where each run starts on
  the cycle is set by how long the player took: a key after 0.3–3 seconds moves it 60–700
  places. The player's timing is the original's real source of randomness.

## What the remake did, and does now

Before: each game started from a random seed (so about one game in five ran on the
202-number cycle), and RND moved only by the draws the rules make, never by the player's
timing. Runs of play that repeat with the same number of draws (the computer's turn,
battle after battle) could then fall on patterned stretches. The site's combat charts
showed it: a dragon's loss chance of 5% came out anywhere from 0% to 14%.

Now, as the original:

1. **Every browser game starts on the original's cycle** (`seedOnOriginalCycle` in
   `rnd.ts`), at a random point on it, as if the player had waited a while at the opening
   menu.
2. **Think time** (`GameOptions.humanTiming`, on in the browser): after each key the game
   draws RND as many times as the original's key loop would have while a person thought,
   220 or 45 a second (`rndPassesPerSecond` in `game.ts`) for a think time of 0.25–3
   seconds. The think times come from a separate generator seeded from the game's
   RNDSEED, so the same seed and keys still replay the same game.

This keeps the meaning of fidelity for randomness: the same formulas and the same
probabilities, not the same dice. The probabilities now include the
original's cycle and its timing.

The tests that follow the original are unchanged: they take the original's own RNDSEED at
every key, so they run without think time. The engine-only play-throughs play half their
games the browser's way.

The site's combat page doesn't use Applesoft's RND at all: it fights the same battle
thousands of times, the very case where a fixed stride would bias it, so it draws from a
good generator instead (`src/site/simulate.ts`).
