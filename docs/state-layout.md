# Game-state layout

The game state is a 12 KB block at $D000–$FFFF in language-card RAM, with $D000–$DFFF in
**bank 1**. Modules read it with `USR(addr)` and write it with `POKE`.

- In an AppleWin save state, bank 1's $D000–$DFFF is stored at $C000–$CFFF of the main
  memory image.
- `tools/state.mjs` loads the block from any source: campaign files, SCEN.DAT, a save state
  or a saved game.
- `tools/units.mjs` lists the units in it.

Original BASIC names for these arrays and fields survive in module W; see
`docs/rules/quests.md`.

Status: **verified** means it was checked against the campaign start, the scenario start,
the AppleWin save state and the manual's appendix. *Inferred* means it was read from the
code but not yet confirmed.

## Base pointers (original BASIC names from module U)

| Name | Address | Contents |
|---|---|---|
| `MG` | $D000 | Start of the unit arrays |
| `UN` | $DB4A | Game settings (`MG + 2890`) |
| `TU` | $DB6B | Turn data (`UN + 33`) |
| `UD` | $E7B8 | Unit positions |
| — | $DE53 | WL2.DAT word list (unit type, race and leader names, …) |
| — | $EDF8 | Strategic map, 70 × 48 |
| — | $E485 | NAT.DAT nation names (loaded by the module, not saved) |

The block is not all data:

- **$FC00–$FCE0 is machine code**: the text-screen box drawer behind CALL 3552
  (DRAW.F jumps to $FC00). Its side-drawing loop saves Y by patching its own `LDY #`
  operand at **$FCA7**, so drawing a box leaves the box's right column in that byte.
  The engine reproduces this (`drawBox` in `src/engine/rules/context.ts`).
- $E485 (NAT.DAT) doubles as scratch space: modules F, H and I keep battle lists there,
  and the loaders reload NAT.DAT or a battle map over it between modules
  (`docs/rules/loader.md`).

## Units (verified)

There are up to **255 units**, indexed by u. Each attribute lives in its own 255-byte array
`Uk = MG + 255 × k`:

| Array | Address | Contents |
|---|---|---|
| U0 | $D000 | Troop count, low 8 bits |
| U1 | $D0FF | bit 7: troop count bit 8. Bits 0–6: `quality × 15 + item` (quality 0–7, item 0–14; 14 = Dragon Lord armour) |
| U2 | $D1FE | bits 0–5: **OP** remaining. Bit 6: moved this turn. Bit 7: **on subversion (quest) patrol** (W's `QU`) |
| U3 | $D2FD | bits 0–4: **nation** (NAT.DAT index; 27 = none). Bits 5–6: fleet patrol (0 off, 1 on, 2 stopped by an enemy patrol). Bit 7: carrying units (on a transport) or being carried (on cargo) |
| U4 | $D3FC | bits 0–4: **race** (WL2 word 30 + race: BAAZ, KAPAK, MERC, RED, …; ≥ 22 means none). Bits 5–7: **fort level** (0–7), the unit's own digging in (`docs/rules/combat.md`, step 10) |
| U5 | $D4FB | `fatigue × 10 + ordinal` (fatigue 0–24; ordinal 0–9 → "1ST"–"10TH") |
| U6 | $D5FA | `type × 3 + side`. Type: 0 infantry, 1 cavalry, 2 fleet, 3 pegasus, 4 griffon, 5 dragon, 6 citadel, 7 leader, 8 Draconian, 9 wizard. Side: 0 Highlord, 1 Whitestone, 2 presumably neutral |
| U7 | $D6F9 | The unit's slot in its side's list |
| U8 | $D7F8 | Attack target column (out of map range = no attack). For cargo: the transport's unit index |
| U9 | $D8F7 | Attack target row (63 = none). For cargo: its saved map icon |

- **Troop count:** `U0 + 256 × (U1 >> 7)`. For dragons it's the number of dragons.
- **Display name:** nation + ordinal + race + type, e.g. "NERAKA 1ST MERC INF".
- **Leaders** are units 219–254. Their personal name is WL2 word `77 + peek(TU + 384 + u − 219)`
  (ARIAKUS, KITIARA, VERMINARD, …).

### Side slot lists ($D9F6)

Each side has a list of slots holding unit indexes: **180 for Highlord**, then **160 for
Whitestone**. An entry of 255 means the slot is empty. The global slot is
`slot + 180 × side`, with side 0 = Highlord and 1 = Whitestone.

### Unit positions, `UD` ($E7B8)

There are 4 bytes per global slot:

| Byte | Contents |
|---|---|
| +0 | Column |
| +1 | Row ($FF = off the map) |
| +2 | Map icon: `64 + icon + 17 × side` (verified: infantry $45, cavalry $46, dragon $41, leader $43) |
| +3 | Unknown ($05 at start) |

## Nations (*inferred*)

- `peek(TU + 607 + nation)` = `status × 50 + rest`. Module D treats status 2 as a nation units
  can't enter (neutral).

## Map (verified)

`tools/map.mjs` renders both layers: `--country` for countries, `--list x,y` for one square.

**Terrain.** WL.MAP at $EDF8 is 70 × 48 tile bytes, addressed as `base + y × 70 + x`. The
base address is at $0C84 and the width − 1 / height − 1 at $0C92/$0C93 (`PEEK(3218)`,
`PEEK(3219)`).

- The tile is the low 7 bits; bit 7 is a flag (*to decode*).
- Terrain type = N.TER[tile], the 128-byte table at TU+94 ($DBC9). Battle mode loads
  C.TER there instead.
- Names are WL2 words `53 + type`:

| Type | Terrain | Type | Terrain | Type | Terrain |
|---|---|---|---|---|---|
| 0 | Grassland | 7 | River | 14 | Tower |
| 1 | Steppe | 8 | Stream | 15 | Dwarven fort |
| 2 | Forest | 9 | Port city | 16 | Fortress |
| 3 | Mountain | 10 | Coast | 17 | Bridge |
| 4 | Mountain pass | 11 | Sea | 18 | Fortified city |
| 5 | Tunnel | 12 | Maelstrom | 19 | Marsh |
| 6 | Tunnel entrance | 13 | Glacier | 20 | Desert |

**Countries** are run-length encoded per column (module D, L6412):

- Column x starts at `$E23B + peek($E42F + x) + 255 × (x > 39)`.
- Each byte holds `run = b >> 5` and `code = b & 31`, covering `run + 1` rows, or `run + 16`
  rows when the code is 30.
- Codes 30 and 31 mean no country (27); 31 also ends the column.
- Country codes are NAT.DAT indexes: 0 Blode … 24 Zhakar, 25 Clerist Tower, 26 Soth,
  27 none.

## Working areas (read from the module ports)

Many areas of the block are shared scratch, reused by one module after another. What each
port found (all verified only in the sense that the ports match the original byte for
byte):

| Area | Used by | Contents |
|---|---|---|
| UN+0…10 | most | the slots in the last square listed (at most 11) |
| UN+0/1 | B → C | the invasion's landing square |
| UN+0, +1, +10, +11 | Q → P | the news: kind, deserted nation, the two events |
| UN+0…5, +12…19 | F → H → I | the battle: terrain, battle map number, gnome, orders, list sizes |
| UN+10/11 | J | each side's choice to withdraw |
| UN+14/15 | C | where each class starts in its moving order |
| UN+20/21 | all | computer player flags (Highlord, Whitestone) |
| UN+23 | S | the side with the initiative |
| UN+28 | P → all | the turn's modifier |
| UN+29 | J | cleared at J's start |
| UN+30 | D, delays | message delay setting (1–9) |
| TU+1 | S → all | the side whose turn it is |
| TU+4/5 | S, Q, B | score + 30000 |
| TU+6…45 | B; D; C; J | troop totals per owner and type (B); the selected unit's saved fields for ABORT (D, TU+6…15); attackers (C); battle squares (J, 20 × (x, y)) |
| TU+16/17 | D | the LAST square |
| TU+222…261 | B; C | strength totals per owner and type (B); a stack's defenders (C) |
| TU+252…261 | D, C, J | a transport's cargo (unit numbers) |
| TU+262… | J | a fleet's cargo |
| TU+299… | F, J | attackers (F); the moving side's fleets in a naval battle (J) |
| TU+332/333 | S | the last used slot of each side |
| NA ($E485) | loaders | NAT.DAT (for D, J, P; at NA+170 for A and S; H's goes outside the block) |
| NA+0…49, +80…133 | B | nation capitals; route points |
| NA+0…139 | B | the route table (35 × target square + next waypoint) |
| NA+50…79 | B | strength tallies by distance band and by unit class |
| NA+186…365, +366…545 | B → C | each Highlord slot's target column and row |
| NA+0… | C | the order units move in (unit numbers, 255 ends) |
| NA+546…617 | C | direction preferences (8 × 8, from C's DATA); directions tried |
| NA+0…47 | S | troop totals per owner and type (16-bit) |
| NA+84… | S | home squares by race (read; the bytes overlap from one race to the next) |
| NA+200…319 | F → H → I | the battle lists |
| NA+230…469 | J | naval losses (2 × 40 × unit, 16-bit) |
| NA+0…199 | I | the battle map (MAP0–MAP17), 20 × 10 |
| NA+320…, +380… | H → I | losses per battle unit (16-bit) |
| NA+500…559 | I | orders per battle unit |
| $E704 | B | objective per Highlord slot: nation + order × 32 (219 = none) |
| $ED08…$EDF7 | I | battle unit positions, 30 per side (overlaps Whitestone's unused slots 160–179) |
| RX+25… | B, E | the computer's target nations (255 ends) |
| RX+51 | B → C | the aggression level / 3 |
| RX+52… | B | per nation: whether a Whitestone capital is held |
| $FCA7 | box drawer | the last box's right column (self-modifying code in the block) |

## Differences from the manual found so far

- The campaign has **2 green dragons** for Neraka; the manual's appendix lists 1.
