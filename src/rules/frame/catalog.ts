// The disk catalog: RDOS's & C AT as modules U and G use it (a header, a line a file, and a
// pause after each 18 lines; it stops at the first empty slot and lists a deleted file as
// <NOT IN USE>). Written clean-room from docs/rules/input.md.

import type { ScreenApi } from '../../engine/api';
import type { KeyWait } from '../../engine/rules/context';
import type { CatalogEntry } from '../../engine/save/save-disk';

const HEADER = '  LEN' + ' '.repeat(9) + '-<NAME>-' + ' '.repeat(7) + 'LENGTH BLK';

/** Main memory 36, CH, the cursor's column. */
const CH = 36;

/** The lines between pauses. */
const PAGE = 18;

/** Each digit of `n`'s decimal form, with 0s in front to make `width`, through cout. */
function digits(sc: ScreenApi, n: number, width: number): void {
  for (const d of String(n).padStart(width, '0')) sc.cout(d.charCodeAt(0) + 128);
}

/** The text a deleted file's line shows where its name goes. */
const NOT_IN_USE = '<NOT IN USE>';

/**
 * & C AT: lists the slots given, in order, ending at the first whose type is 0, a deleted file's
 * (a name byte with its low seven bits 0) as <NOT IN USE>, pausing for any key before the 19th,
 * 37th, ... line listed.
 */
export function* catalogListing(sc: ScreenApi | undefined, entries: CatalogEntry[]): Generator<KeyWait, void, number> {
  if (sc) {
    sc.print(HEADER);
    sc.cr();
  }
  for (let n = 0; n < entries.length; n++) {
    if (entries[n]!.type === 0) break;
    if (n > 0 && n % PAGE === 0) {
      sc?.showCursor();
      yield { kind: 'key', screen: 'catalog' };
      sc?.hideCursor();
    }
    if (!sc) continue;
    const e = entries[n]!;
    sc.cout(e.type);
    sc.cout(160);
    digits(sc, e.sectors, 3);
    sc.cout(160);
    const gone = e.name.findIndex((b) => (b & 127) === 0);
    if (gone >= 0) {
      for (let i = 0; i < gone; i++) sc.cout(e.name[i]!);
      for (const c of NOT_IN_USE.slice(gone)) sc.cout(c.charCodeAt(0) + 128);
    } else {
      for (const b of e.name) sc.cout(b);
      digits(sc, e.length, 1);
    }
    sc.poke(CH, 36);
    digits(sc, e.start, 3);
    sc.cout(141);
  }
}
