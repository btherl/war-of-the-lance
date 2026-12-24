# Disk analysis: War of the Lance (Apple II)

Findings from the three original disk images. Facts marked **(verified)** were checked
directly against the extracted files. This page is the first survey of the disks; the
decoded state block is in `docs/state-layout.md`, and the rules each module implements are
in `docs/rules/`.

Reproduce the extraction with:

```
node tools/rdos.mjs extract <originals>/WARLANC1.DSK local/disk1
node tools/rdos.mjs extract <originals>/WARLANC2.DSK local/disk2
node tools/rdos.mjs extract <originals>/WARLANC3.DSK local/disk3
node tools/applesoft.mjs local/disk1/HELLO.bin        # detokenize a BASIC file
node tools/map.mjs                                    # view the decoded map
```

## Disk format (verified)

The disks use **RDOS 3.3**, SSI's own operating system ("COPYRIGHT 1986 BY ROLAND
GUSTAFSSON"), not Apple DOS 3.3. Details are in the header of `tools/rdos.mjs`. In short:

- Sectors are addressed linearly (track × 16 + sector) in ProDOS-style order.
- The catalog is on track 1 and uses 32-byte entries: name, type, sector count, load
  address, length, first sector.
- Files are stored contiguously.
- BASIC programs use the `&` hook for DOS commands, for example `& RECALL "FILE",addr`
  (load a binary), `& RUN "FILE",addr`, `& STORE`, `& DEL`, `& READ`, `& C AT`.
- The catalog's load address for machine-code modules ($0BB8) is a placeholder. The
  loaders put modules at the address they pass to `& RECALL`, usually $4000.

## Which disk is which (verified, from V1)

| Image | Label in the game's prompts |
|---|---|
| WARLANC1.DSK | Scenario disk (front side). Boots the game. |
| WARLANC2.DSK | Game disk, front side |
| WARLANC3.DSK | Game disk, back side |

## The original disks, the crack and its damage (verified)

Two sets of disk images exist:

- **The crack.** The images in circulation since at least 1997, and the Internet Archive's
  "War of The Lance (1989)(SSI)[cr]", byte for byte. MD5s: WARLANC1.DSK
  `6ca2560008ff1d2f76641d148d046dc2`, WARLANC2.DSK `317a5498abe190ae1ee68196315204a4`,
  WARLANC3.DSK `d52c9f2c14e443a4cc5e925ec296a2a5`. Plain .dsk images: 16 sectors a track,
  35 tracks.
- **The original.** Applesauce flux captures of an original boxed copy, made in 2018 (the
  A2 Canada collection on the Internet Archive, item `A2CAN_T-Z`): "War of the Lance - Disk
  1, Side A.a2r" (our disk 1, the scenario disk), "Disk 2, Side A" (disk 2, the game disk's
  front) and "Disk 2, Side B" (disk 3, its back). Five reads of every quarter track.
  `tools/a2r.mjs` decodes them into .dsk images (local/a2r/, not committed).

### The original's copy protection: a documentation check

The disks themselves are not protected. Every track of all three is standard 16-sector
format (volume 254, the usual prologues D5 AA 96 and D5 AA AD), and the original boot
sector is an ordinary one: through the Disk II ROM it reads 13 sectors of track 0 into
$B300–$BFFF and jumps to RDOS at $BE00. A plain sector copy of the disks runs, as the
crack's own disks 2 and 3 show (they are exactly the original's).

Some things on the game disk look like a duplicator's, not protection: its address fields
end DE AA and then any of E1–FE where a disk written by DOS has EB (RWTS checks only the
DE AA); its catalog sector 9, which no file uses, holds mostly invalid nibbles; and track
35, which nothing reads, holds a little flux. Disk 1 has none of these. Nothing in the game
checks them.

The protection is in module Y, the title screen ("VERSION 1.0", PRESS <SPACE> TO
CONTINUE). Once space is pressed, Y picks one of 20 questions (`1 + INT(20 * RND)`; each
is three of Y's DATA strings: a section of the manual, which word, and the answer) and asks

    DOCUMENTATION CHECK:
    TYPE THE (nth) WORD
    IN THE (section) SECTION

answered with INPUT. A wrong answer asks the same question again; there is no lockout. The
right one goes on to module Z (`POKE 9,26`).

### How it was cracked

The crack is "USA's X-Mas '89 Crack" by USAlliance ("Cracked By: The Blue Adept", "Crack
Screen By: Data Wizard"), December 1989; its screen says "Here's WOTL without word
protection". All of it is on disk 1:

1. **The documentation check bypassed.** Three bytes of Y, at $471C (file offset 1820):
   the original's `JSR $FC58` (HOME), the first instruction of the question, becomes
   `JMP $47AB`, the code that follows a right answer. Y still draws its random number for
   the question, so the random numbers are not disturbed.
2. **A crack screen in front of the boot.** The boot sector is replaced by a loader that
   reads 11 sectors through the Disk II ROM from a list of tracks and sectors (the list
   continues into the first sector it reads) and hides them in space no file uses:
   - `WL.INIT` sector 0 (bytes 0–19, zeros on the original: the rest of the list) to $0900;
   - `WL2.DAT` sectors 7–8 (bytes 1792–2169, past the word list, which ends at 967) to
     $0A00–$0BFF: the code that boots the game, with the cracker's notes ("SWAP BACK TO
     CLEAR AT $0A00", "LDA $C0EA ;Use EA for D1 or EB for D2");
   - 8 sectors on track 20 past the end of `Q` (its sectors 61–67 and 73) to $6000–$67FF:
     the crack screen and its scrolling messages.

   It runs the crack screen ($6000) until a key, then $0A00: that clears $1F00–$86FF, puts
   a byte-for-byte copy of SSI's boot sector (the page at $0B00) at $0800 and enters the
   Disk II ROM as if it had just read it, so the original boot runs unchanged from there.

Those sectors are inside two files the game loads, so the crack's bytes reach memory:
`WL.INIT`'s 20 at $0B00 (DRAW.F reads WL.INIT only from $0C82, and the loaders reload it
from disk 2) and `WL2.DAT`'s at $E553–$E6CA, in the state block, in campaign games only
(scenario games load SCEN.DAT over the whole block instead). There, 24 of them outlast
NAT.DAT and the battle lists, in the state block and in saved games. Three campaign games
(v16 against the computer Highlord), with core fixes off so the stray reads read memory,
played the same with the crack's WL.INIT and WL2.DAT and with the original's: after
12,000–400,000 keys every state byte matched except those 24.

The remake follows the crack's Y: it has no documentation check (`src/rules/start/boot.ts`).

### The damage: a blank sector of news texts

The crack's disk 1 has a blank sector in `Q1.DAT`, the news texts: file sector 15 (bytes
3840–4095; RDOS linear sector 226, track 14) is all zeros, where the original has text. It
held 7 of the news lines and their $FF ends, so module P, which counts lines from the
start, shows news events 17–29 seven lines too far on: they start mid-sentence and end
early, and one line reads "...HAS LAI" then "ZE WORTH". The original running from that
image does the same (the AppleWin states hold the blank at $72F9). P's own table confirms
it: it expects KITIARA... at line 175 of `Q1.DAT`; the damaged file has it at 168, the
original at 175. The crack's loader uses no sector near it; how it was lost is not known.

The repaired image, `WARLANC1-FIXED.DSK` (MD5 `b4e15928e4dcde14aa06a13e4f60a256`), is the
crack's WARLANC1.DSK with only that sector from the original. local.config.json names it
as disk 1, and the site's copies come from it; so the remake runs the crack's files,
whose Y has no documentation check, with the news intact.

### Every difference between the two sets

Each sector of the three images was compared with the decoded captures and mapped to its
file through the catalog. Disks 2 and 3 have no differences. On disk 1:

| Where | Original | Crack |
|---|---|---|
| boot sector (track 0, sector 0) | SSI's boot | the crack's loader |
| `Y`, 3 bytes at offset 1820 | `JSR $FC58`: the documentation check | `JMP $47AB`: past it |
| `WL.INIT` sector 0, bytes 0–19 | zeros | the crack's sector list |
| `WL2.DAT` sectors 7–8, bytes 1792–2169 | zeros | the crack's boot code and notes |
| `Q` sectors 61–67 and 73 (past its end) | zeros | the crack screen |
| `Q1.DAT` sector 15 | news lines | **blank** (the damage; repaired) |
| `V4` sector 7 (past its end), 3 bytes | zeros | leftovers |

Weak sectors: some sectors of the original fail their data checksum in all five reads,
differently each time, the bits slipping at a fixed point: wear, mostly on tracks 1–5,
beside the catalog. The 6-and-2 encoding XORs each nibble with the one before, so one bad
nibble shifts every later value by the same 6 bits, which the checksum gives; undone at
the bad nibble, the reads match the crack's sector exactly, except where noted:

| Disk | Sector (file, file sector) | Finding |
|---|---|---|
| 1 | `U` 7 | matches the crack's |
| 1 | `V1` 4 (past the file's end) | one read matches the crack's but for its checksum |
| 2 | `N` 1, `COMBAT.SHP` 6, `P2` 1, `E` 24 | match the crack's |
| 2 | `P5` 1 (a news picture) | matches the crack's but for 2 bytes (offsets 187–188), unreadable on the original |
| 3 | `N` 1 | matches the crack's |

## Program structure (verified)

The game is a set of **overlay modules**, one per letter, run by small Applesoft loaders:

- Zero-page byte **$09** holds the number of the next module to run (1 = `A`, 2 = `B`, …).
  A module sets it and returns to the dispatcher, `V1`.
- `V1` picks a disk-specific loader: `V2`/`V6` for disk 1, `V3` for disk 2, `V4` for disk 3,
  `V5` for the tactical battle display.
- If the right disk isn't in the drive, the loader asks the player to insert it. A table
  in `V1` (line 30) says which disk each module lives on.
- The loader `& RECALL`s module `CHR$(64 + n)` at $4000 and `CALL`s it.

| $09 | Module | Disk | Type | Role (from strings on disk) |
|---|---|---|---|---|
| 1 | A | 2 | compiled, 11.8 KB | **Reinforcement and replacement phase** |
| 2 | B | 3 | compiled, 21.0 KB | **Computer Highlord AI: setting objectives** |
| 3 | C | 3 | compiled, 16.9 KB | **Computer Highlord AI: moving** |
| 4 | D | 3 | compiled, 19.7 KB | **Movement phase** (unit summary, menus, load/transfer, recon, quadrant map). Confirmed: it is in memory in the AppleWin save state |
| 5 | E | 2 | compiled, 18.3 KB | **Diplomatic phase** (alliance, diplomats, war, deployment) |
| 6 | F | 3 | compiled, 14.6 KB | **Land combat orders** (retreat/light/heavy, stand/counterattack, dragon fear, surrounded, kender taunt) |
| 7 | G | 2 | Applesoft | **Save game** menu |
| 8 | H | 3 | compiled, 19.6 KB | **Combat resolution** (losses, dragon orbs, gnome technology, quality increases, attack again) |
| 9 | I | 2 | compiled, 14.6 KB | **Graphic battle display**. Uses COMBAT.SHP, C.TER and one of MAP0–MAP17 |
| 10 | J | 3 | compiled, 17.4 KB | **Naval combat** (rounds, withdraw/pursue, fog, Maelstrom) |
| 11 | K | 2 | compiled, 10.8 KB | **Subversion phase** |
| 12 | L | 1 | code, 2.3 KB | Compiler runtime library, resident at $A700 |
| 16 | P | 1 | compiled, 6.2 KB | **Message phase** (nations fallen, war news, quest results). Uses Q1.DAT/Q2.DAT (news text), AP and P0–P12 (pictures) |
| 17 | Q | 1 | compiled, 15.5 KB | **Start of turn** (the turn counter, the season, the news and the turn's modifier). Runs straight after the opening menu |
| 19 | S | 2 | compiled, 11.0 KB | **Country status and victory display**, then the initiative and recovery. Holds the victory-point tables |
| 21 | U | 1 | Applesoft | **Opening menu** (options A–I) and loading of new or saved games |
| 23 | W | 2 | Applesoft | **Quest phase and champion status**. The programmers' REM comments survive, e.g. `QUEST DELAY CALCULATION`, `TU+570,571=HL/WS TURN 0-200 LEVEL` |
| 25 | Y | 1 | compiled, 2.0 KB | Title screen and the manual-lookup protection question |
| 26 | Z | 1 | compiled, 1.9 KB | Machine setup (accelerator board selection) |

Every module is implemented in `src/rules/`; the turn's order is in `docs/rules/turn.md`.

## The modules are compiled Applesoft BASIC (verified)

The machine-code modules were written in **Applesoft BASIC and compiled**:

- They call the Applesoft ROM's floating-point routines directly:
  - $EAF9 loads the floating-point accumulator from memory.
  - $EB2B stores it.
  - $E7BE, $E7A7, $E97F and $EA66 do arithmetic.
- Variables are 5-byte Applesoft floats at fixed addresses, for example around $9300–$96FF
  for module D.
- Constants and inline zero-terminated strings sit near the start of each module.
- Each module begins with `JMP init` and calls the runtime library L ($A700–$AFFF) for
  things like strings and line handling.
- The game runs with the **Applesoft ROM active at $D000–$FFFF**. The game state lives in
  language-card RAM at the same addresses. BASIC writes to it with `POKE` (the language card
  is write-enabled while reads come from ROM) and reads it with `USR(addr)`, whose vector is
  set to $0DD7 in DRAW.F.

Consequences:

- The rules can be recovered as BASIC-level logic by **decompiling** the regular code
  patterns (load operand, operation, store).
- For exact fidelity we need **Applesoft's 5-byte floating point and `RND` algorithm**. Both
  are fully documented, so we can reproduce them bit for bit, including the random sequence.

## Memory map (from the loaders; verified unless marked)

| Address | Contents |
|---|---|
| $0009 | Next module number |
| $0370 (880) | Overlay selector for N/O |
| $0800 | SSI.INIT (save-disk formatter, only while formatting) |
| $0B00 | WL.INIT (map mode) or TAC.INIT (battle mode), 640 bytes |
| $0D80–$1FFF | DRAW.F: text and graphics routines. Entry points include $0DC8 (clear screen), $0DE0 (draw box), $0DD1, $0DBF, $0DC5 and $0DDA (save-bank copy) |
| $2000–$3FFF | Hi-res page 1, also the staging buffer for saves |
| $4000+ | Current module |
| $4268 | WL.SHP or AP (shape tables) |
| $4650 | P0–P12 (module P's pictures) |
| $6400 / $7F58 | Q1.DAT / Q2.DAT (the news texts) |
| $9470 | Loader BASIC programs (V1–V6) |
| $9700 | N (or O) overlay, COMBAT.SHP or WL.SHP |
| $A700–$AFFF | L (resident) |
| $B100+ | RDOS |
| **$D000–$FFFF** | **The complete game state, 12 KB in language-card RAM** (see below) |
| $FC00 / $FD00 | BORDER.O / ROPE.CHR (screen decoration) |

## The game state block (verified)

Everything the game needs to carry between modules lives in $D000–$FFFF:

- **Saved game:** `NAME.D1`, `NAME.D2` and `NAME.D3` are the three 4 KB pages $D000, $E000
  and $F000. `NAME.T` is a marker file.
- **Scenario start:** `SCEN.DAT` (12,288 bytes) is a full snapshot loaded at $D000.
- **Campaign start:** four files laid end to end:

  | File | Address | Length | Likely contents |
  |---|---|---|---|
  | WL.DAT | $D000–$DE52 | 3,667 | The unit arrays, the side slot lists and the game settings (`docs/state-layout.md`) |
  | WL2.DAT | $DE53–$E7B7 | 2,405 | The word list (unit types, races, leaders' names, terrain, …), then working areas |
  | WL.UNT | $E7B8–$EDF7 | 1,600 | Unit table. The BASIC calls this `UD` |
  | WL.MAP | $EDF8–$FB17 | 3,360 | **Strategic map, 70 × 48 squares, 1 byte each** |

Known locations inside the block, from module U:

- `UN` = $DB4A. Holds the opening-menu options:
  - +20: Highlord human/computer
  - +22: level of play
  - +25: replacements, Highlord
  - +26: replacements, Whitestone
  - +27: alliance level
- `TU` = $DB6B. Turn data:
  - +330: strength, Highlord
  - +331: strength, Whitestone
  - TU−1: a flag set when a new game starts
- C.TER and N.TER (128 bytes each) load at $DBC9 (TU+94): the terrain type of each tile,
  for the battle display (C.TER) and the strategic map (N.TER).
- NAT.DAT (225 bytes) loads at several addresses depending on the module, mostly $E485
  or $E52F, which is inside the state block.

### Unit position table, WL.UNT at $E7B8 (verified)

There are **400 records of 4 bytes**, one for each side's slot (Highlord's 180, then
Whitestone's 160, then the battle display's scratch): column, row ($FF off the map), the map
icon, and a byte still unknown. The other unit attributes (type, nation, strength, quality,
fatigue, OP) are parallel arrays at $D000. Both are decoded in `docs/state-layout.md`.

### AppleWin save state (verified)

`tools/aws-state.mjs` extracts the 64 KB main and auxiliary memory from a `.aws.yaml` file.
Compared with the disk files, the save state `Warlance_Earlier_Game_Whitestone_Moving.aws.yaml`
(once `Warlanc1.aws.yaml`) is:

- **In the movement phase:** module D is in memory byte for byte.
- **Part-way through a game:** the state block is 70% identical to SCEN.DAT, the unit table
  86% identical to the campaign start, and the map 99%.
- **Running Applesoft ROM code:** PC = $E9C0, inside the floating-point routines.

So a **save game, SCEN.DAT and the AppleWin save state are all the same structure**: the
engine's state is this block (`src/engine/state/`), so any original position loads straight
into it, and the tests compare the two byte for byte (`src/test-support/original-game.ts`).

## Strategic map (verified)

`WL.MAP` renders as Ansalon when read as **70 columns × 48 rows**, one tile byte a square.
Movement is between **squares with 8 neighbours**, not hexes, matching the 8-direction
cursor keys. The tiles' terrain types and the countries' layer are decoded in
`docs/state-layout.md` (Map); `tools/map.mjs` draws both.

## Other data files

| File | Disk | Size | Notes |
|---|---|---|---|
| NAT.DAT | all | 225 | The nations' names (27 nations), loaded by each module that prints them |
| MENU.DAT | 3 | 295 | Module D's menu text, strings ended by 255 |
| Q1.DAT / Q2.DAT | 1 | 7,000 / 5,728 | The news texts (module P) |
| AP | 1, 2 | 928 | Shape table, loaded at $4268 for module P's pictures |
| P0–P12 | 1, 2 | 768–1,024 each | Module P's pictures |
| MAP0–MAP17 | 2 | 200 each | Battle-display maps, 20 × 10 (module I) |
| COMBAT.SHP, WL.SHP | 2, 1 | 4,096 | Shape tables (unit icons) |
| CHARSET, ROPE.CHR, BORDER.O | 1 | 768 / 768 / 230 | Font and screen decoration |
| N, O | 2–3 | 4,096 / 2,048 | Overlays at $9700 |
