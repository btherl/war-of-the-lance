# Contributing

Thank you for your interest. Issues and pull requests are welcome.

## Never share original material

The original game's files are SSI's, and they never go into this repository, an issue or a pull
request. That means:

- the disk images, in any form (`.dsk`, `.do`, `.po`, `.nib`, `.woz`, `.a2r`, `.2mg`);
- files extracted from the disks, decompiled listings and memory dumps;
- the manual and the map, or scans and photos of them;
- emulator save states (AppleWin's `.aws.yaml` and others) and ROM images.

If a bug needs one of these to show, describe how to reach it instead: the scenario, the turn,
and the keys pressed. A game record from the Play page (the download buttons under the screen) is
fine to attach.

## Before a pull request

- `npm run typecheck` and `npm test` pass. Without the disks, the tests that need them skip; if
  you have your own copies (see the README), `npm run test:all` runs everything.
- The classic game's behaviour follows the original's code. Changes to the rules go in as
  options (`src/engine/fixes.ts` for bug fixes), never as changes to the classic game.
