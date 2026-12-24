# Open questions

## Answered

1. **Screens:** pixel-exact. The modules emit what the original prints and draws, and
   DRAW.F's display code (with the N/O overlays, WL.SHP, CHARSET) is checked against the
   emulator's text and hi-res memory.
2. **Stray reads:** depends on how much they affect behaviour; not blocking. Revisited
   with numbers: **every stray read does what the code intended**; the
   sites, their known and possible impacts are in `docs/stray-reads.md`.
3. **Save files:** match the originals. The remake reads and writes NAME.D1–D3 (the three
   4 KB pages of the state block) and NAME.T. The goal is save disks interchangeable with
   AppleWin. The save disk is now an RDOS disk image (`src/engine/save/save-disk.ts`), which
   the Play page keeps in the browser and can download, or load from a `.dsk` file (its own
   or AppleWin's). How RDOS allocates sectors, marks deleted entries and reports errors is
   still provisional: it is not yet checked against RDOS itself.
