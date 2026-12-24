# Decompiler for the compiled BASIC modules

Most of War of the Lance's game modules (A–F, H–K, P, Q, S, Y, Z) are Applesoft BASIC
programs run through a native-code compiler. `tools/decompile.mjs` turns them back into
readable BASIC-like code. It recognises 100% of the code patterns in all 15 modules.

```
node tools/decompile-all.mjs                         # all modules -> local/dec/<M>.bas
node tools/decompile.mjs local/disk3/D.bin           # one module (load address $4000)
node tools/decompile.mjs local/disk1/P.bin --base 4A9C
node tools/decompile.mjs local/disk3/D.bin --asm --no-inline   # interleave the 6502 code
```

Variable names come from `analysis/names/<module>.json`, which maps a variable's address
(hex) to a name. Each module has its own variable addresses. Unnamed variables print as
`V93D5` (floats), `V91A8$` (strings) and `A91B5$(i)` (arrays).

## Module layout

| Part | Contents |
|---|---|
| Header ($4000) | `JMP init`, a second entry at $4003, then descriptors at $400D–$4018: the variable range for `CLEAR`, and the `DATA` pointers |
| Data area | Inline zero-terminated strings and `DATA` text, then 5-byte Applesoft float constants |
| Thunks | 7-byte stubs `LDA/LDX #lo; LDY #hi; JMP routine`. Module D has 343 |
| Code | The compiled program |
| Trailer | `JSR $E003; BRK` |
| Variables | Above the code, e.g. $9100–$946F in module D. Floats take 5 bytes and string variables are buffers |

## How statements compile

Arithmetic goes through the ROM's floating-point accumulator (FAC). Each operation names a
memory operand M through A/Y, or through X/Y for stores.

| 6502 | Meaning |
|---|---|
| `JSR $EAF9` | FAC = M |
| `JSR $EB2B` | M = FAC (assignment) |
| `JSR $E7BE` / `$E7A7` / `$E97F` / `$EA66` | FAC = M + FAC, M − FAC, M × FAC, M / FAC |
| `JSR $A7B1…$A7D9` | FAC = (M op FAC) as 1 or 0, for `>`, `>=`, `=`, `<=`, `<`, `<>` |
| `JSR $A792` / `$A7A3` / `$A7E1` | `OR`, `AND`, `NOT` |
| `JSR $EBAF` / `$EC23` / `$EFAE` / `$DFCD` | `ABS`, `INT`, `RND`, `PDL` |
| `JSR $000A` | `USR(FAC)`. The vector points to $0DD7, which reads a byte of language-card RAM, i.e. the game state |
| `JSR $AA7A` | `PEEK` |
| `JSR $A810` … `JSR $A81A` | `POKE addr, value`. The address is evaluated first |
| `LDA $9D` / `BEQ +3` / `JMP L` | `IF cond THEN GOTO L` |
| `LDA $9D` / `BNE +3` / `JMP L` | `IF NOT cond THEN GOTO L`. This is how `IF c THEN <rest of line>` compiles: L is the next line |
| `JSR L` / `RTS` / `JMP L` | `GOSUB` / `RETURN` / `GOTO` |
| `JSR $AB68` / `$AB62` + table | `ON expr GOTO` / `GOSUB`. The inline table is: resume−1 (word), unused byte, 2×(n+1), then n target words |
| var, var+5, var+10, `JSR $A915`, `JSR $A87E` | `FOR var = start TO limit [STEP s]`. $A915 sets STEP 1 |
| `JSR $A8D0` | `NEXT var` |
| `JSR $ADA3`, `$AFC6`, `$AE31` | Set the current string S$, `PRINT S$`, assign S$ to a string variable |
| `$AED3`, `$AEB6`, `$AE92`, `$AEA5` | `MID$`, two-argument `MID$`, `LEFT$`, `RIGHT$` |
| `$AA5D`, `$A9E3`/`$AEFC`, `$AA84` | Begin `READ`, read a value, end `READ` |
| `$A974` | `INPUT`: reads the input line, then parses it like `READ` |
| `$A9B6`, `$A7E7` | `RESTORE`, `CLEAR` |
| `$AF68`/`$A76C`/`$A750`, `$A731`, `$A741` | Array element address → pointer variable → store through the pointer |
| `JSR $AC66` / `JSR $ABD6` + word | `ONERR GOTO word`: the runtime keeps the address and the code carries on after the word. |
| `JSR $0Dxx` | `CALL 34xx`, a DRAW.F routine |

## Evaluation order (matters for `RND`)

The right-hand operand is computed into FAC first and then combined with a simple left
operand (a variable or constant). A complex left operand is computed first into a temporary
variable. The decompiler folds those temporaries back in, so **expressions as printed
evaluate left to right**, which is the order the game draws random numbers in.

## Known limitations

- Original variable names are lost. Names are assigned by hand in `analysis/names/`.
- `USR(x)` reads one byte of game state at address x. `POKE` to $D000–$FFFF writes it.
- `CALL` targets in DRAW.F ($0D80–$1FFF), the graphics and text routines, print as numbers. The
  ports name the ones they use (the map routines are in `src/rules/map/routines.ts`, rewritten from `docs/rules/map-routines.md`).
