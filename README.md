# War of the Lance

A faithful browser remake of SSI's *War of the Lance* (Apple II, 1989), with a new,
optional computer player for Whitestone.

You can play it on the Play page of the game-internals site
(https://dynamicdiscord.com/game-internals/war-of-the-lance/play/). It is built from this
repository by `npm run build:site`.

## What it is

- **An exact recreation of the Apple II version.** Every module of the original is implemented:
  its rules, its screens (the 280 × 192 hi-res display) and its keyboard controls. Where the
  manual and the original code disagree, the code wins. The engine's game state *is* the
  original's 12 KB state block. Tests play the original game headless in an emulated Apple
  //e, side by side with the engine, and compare the two byte for byte.
- **Fixes as options.** The original's bugs are listed in `src/engine/fixes.ts` in two groups,
  core and rules. Both are on by default, and the player can turn either off in the Options.
- **A new computer Whitestone.** The original's Whitestone is always human. This one plays
  only from what a human player could see (`src/ai/`). It is measured against the classic
  computer Highlord on many games.
- **The Play page.** It has video modes as AppleWin shows them (Color TV, Composite Monitor,
  RGB, monochrome), on-screen keys for touch screens, a save disk in the original's format (a
  `.dsk` image), and game records with a viewer that replays them. Either side can be the
  computer, and that can change mid-game.

Still to come: a gamepad, and the quality-of-life layers and rule variants. These will sit
beside the classic game and never change it.

## Getting started

The game's disks are not in this repository, and never go into it: put your own copies
beside it, as below. You need a current Node.js (it is developed on Node 24).

1. `npm install`
2. The three disk images. The ones to use are on the Play page's site:
   [disk1.dsk](https://dynamicdiscord.com/game-internals/war-of-the-lance/disks/disk1.dsk),
   [disk2.dsk](https://dynamicdiscord.com/game-internals/war-of-the-lance/disks/disk2.dsk) and
   [disk3.dsk](https://dynamicdiscord.com/game-internals/war-of-the-lance/disks/disk3.dsk).
   Disk 1 there is repaired: the copies that circulate have a damaged sector in the news
   texts (`docs/disk-analysis.md`). Put them in `local/originals/` (`local/` is
   git-ignored), or in any folder outside the repository.
3. Name them in `local.config.json` at the top of the repository (git-ignored too):

   ```json
   {
     "originalsDir": "local/originals",
     "disks": { "disk1": "disk1.dsk", "disk2": "disk2.dsk", "disk3": "disk3.dsk" }
   }
   ```

4. `npm run dev` plays the game in the browser, with the disks served from that folder.

`npm test` runs without the disks, skipping the tests that need them; with them, it runs
more. Some tools read the disks' files extracted into `local/`:

```
node tools/rdos.mjs extract local/originals/disk1.dsk local/disk1   (likewise disks 2 and 3)
```

The tests that run the original game in an emulated Apple //e need more, which is not
shared: the Apple //e ROM (`node tools/extract-rom.mjs` takes it from the AppleWin
executable named as `"applewin"` in `local.config.json`) and AppleWin save states of
particular moments in a game (listed in `src/test-support/original-game.ts`, in
`originalsDir`). Without them those tests are skipped.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | The game in the browser (Vite), with the disks served from the originals folder |
| `npm test` | The quick tests (~20 s) |
| `npm run test:all` | Every test, including the comparisons with the original (~30 min, at low priority) |
| `npm run typecheck` | TypeScript |
| `npm run test:tools` | The tools' own tests (the decompiler, the 6502, the disk drive) |
| `npm run build:site -- <site>` | Builds the Play page into the game-internals site |

## Where things are

- `src/engine/`: the game. `state/` holds the state block, `rules/` holds the module context
  and the rules-fix tests, `applesoft/` has Applesoft's floating point and `RND` (bit-exact), and `game.ts`
  is the driver.
- `src/rules/`: every module of the original, written from `docs/rules/` alone, and the
  combat model (`combat/model.ts`).
- `src/ui/`: the browser front end. `src/ai/`: the new computer Whitestone.
- `src/site/`: the site's combat pages. `src/model/` holds the combat model's types.
- `tools/`: Node scripts for reading the original disks, decompiling the modules and running
  the studies.
- `docs/`:
  - `rules/<phase>.md`: the rules exactly as the original's code implements them.
  - `disk-analysis.md`, `state-layout.md`, `decompiler.md`: the disks, the state and the code.
  - `highlord-strategy.md`: how the classic computer Highlord plays.
  - `whitestone-strategy.md`: how the new Whitestone plays.

## Notice

This is an unofficial remake, not affiliated with or endorsed by Wizards of the Coast, Hasbro,
or the owners of SSI's games. *War of the Lance* is © 1989 TSR, Inc. and Strategic
Simulations, Inc.; Dragonlance is a trademark of Wizards of the Coast LLC. The game's disks,
manual and ROMs are not part of this repository: you need your own copies (see above).

## Licence

Copyright © 2026 the War of the Lance remake's authors (see the git history).

This program is free software: you can redistribute it and/or modify it under the terms of
the GNU General Public License as published by the Free Software Foundation, either version 2
of the License, or (at your option) any later version (`LICENSE`). It is distributed in the
hope that it will be useful, but WITHOUT ANY WARRANTY.

`src/ui/ntsc.ts` is a port of AppleWin's NTSC video renderer, under the same licence, with
AppleWin's copyright notices. The licence covers this project's own work only: the game
itself, its disks, manual, names and artwork remain TSR's and SSI's (see the Notice above).
