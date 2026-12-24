// Disk images for testing module G against the original: copies of the scenario disk with
// catalog entries renamed, so it is no game disk (no SYSTEMBOOT) and holds files with
// save-game names (about 90 sectors free: room for one saved game). And how two save
// disks' files differ.

import { RdosDisk } from '../original/rdos';
import { diskImages } from './original-game';

/**
 * How two save disks' files differ, or ''. The files (names, types, load addresses,
 * lengths, contents), not the disks' layout, which is still provisional
 * (docs/open-questions.md); the first entry, RDOS itself, spans the catalog, so its
 * contents are the layout and are left out.
 */
export function saveDiskDiff(engine: Uint8Array, original: Uint8Array): string {
  const a = new RdosDisk(engine), b = new RdosDisk(original);
  const names = (d: RdosDisk) => d.catalog.map((e) => e.name).sort().join(' ');
  if (names(a) !== names(b)) return `files: engine ${names(a)}; original ${names(b)}`;
  for (const e of a.catalog.filter((f) => f.start !== 0)) {
    const o = b.catalog.find((f) => f.name === e.name)!;
    const head = (f: typeof e) => `${f.type} load=${f.load} length=${f.length}`;
    if (head(e) !== head(o)) return `${e.name}: engine ${head(e)}; original ${head(o)}`;
    const x = a.file(e.name), y = b.file(e.name);
    const i = x.findIndex((v, k) => v !== y[k]);
    if (i >= 0) return `${e.name}: byte ${i} engine ${x[i]} original ${y[i]}`;
  }
  return '';
}

const PRODOS_TO_DOS = [0, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 15];

/** The scenario disk with entries renamed (old name → new name, or 'NAME:T' for a new name
 * and type too). */
export function renamedDisk(renames: Record<string, string>): Uint8Array {
  const img = diskImages().scenario.slice();
  for (let s = 16; s < 32; s++) {
    const off = (16 + PRODOS_TO_DOS[s % 16]!) * 256;
    for (let e = off; e < off + 256; e += 32) {
      const name = String.fromCharCode(...Array.from(img.subarray(e, e + 24), (c) => c & 0x7f)).trimEnd();
      const rename = renames[name];
      if (rename === undefined) continue;
      const [to, type] = rename.split(':') as [string, string | undefined];
      if (type) img[e + 0x18] = type.charCodeAt(0) | 0x80;
      for (let i = 0; i < 24; i++) img[e + i] = (i < to.length ? to.charCodeAt(i) : 0x20) | 0x80;
    }
  }
  return img;
}
