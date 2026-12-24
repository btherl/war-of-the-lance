// The save-game disk that module G works with: an RDOS 3.3 disk image (140 KB, DOS 3.3
// sector order, as AppleWin uses), so saved games are the original's files (NAME.D1–D3,
// the state block's three 4 KB pages, and the marker file NAME.T) on a disk the original
// can read.
//
// G uses RDOS's & commands: & READ (does the file exist?), & DEF, & STORE, & DEL, & C AT
// and the formatter SSI.INIT. Their results are RDOS error codes (0 = done; G knows 4 =
// disk full and 255).
//
// PROVISIONAL: how RDOS allocates sectors, marks deleted entries, what & DEF writes and
// which error codes it returns are not yet checked against RDOS itself (that needs disk
// writes in the headless Apple).

const SECTOR = 256;
const PRODOS_TO_DOS = [0, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 15] as const;
const SECTORS = 35 * 16;
const CATALOG = 16; // track 1: sectors 16–31, 8 entries of 32 bytes each

/** RDOS error codes (provisional, see above). */
export const DISK_FULL = 4;
export const NOT_FOUND = 6;
export const IO_ERROR = 8;
export const FILE_EXISTS = 12;
export const WRONG_TYPE = 13;

/** A catalog entry as & C AT prints it. */
export interface CatalogEntry {
  /** The type character ('A', 'B' or 'T'), high-bit ASCII. */
  type: number;
  sectors: number;
  /** The name field: 24 characters, high-bit ASCII, padded with spaces. */
  name: Uint8Array;
  length: number;
  start: number;
}

export interface SaveDisk {
  /** & READ name (& END): 0 when the text file is there, or the error code. */
  read(name: string): number;
  /** The files in use, or an error code (the Play page's list). */
  catalog(): CatalogEntry[] | number;
  /**
   * & C AT: every slot of the catalog in order, in use, deleted or empty (type 0), or an error
   * code (docs/rules/input.md).
   */
  catalogSlots(): CatalogEntry[] | number;
  /** & RECALL name: the file's contents, or the error code. */
  load(name: string): Uint8Array | number;
  /** & DEF name, sectors: a text file of that many sectors. */
  define(name: string, sectors: number): number;
  /** & STORE name, addr, length. */
  store(name: string, data: Uint8Array, addr: number): number;
  /** & DEL name. */
  remove(name: string): number;
  /** CALL 2048 (SSI.INIT formats the disk), then & STORE "SSI.INIT",2048,1280. */
  format(ssiInit: Uint8Array): number;
}

/** No disk in the drive: everything fails. */
export const NO_DISK: SaveDisk = {
  read: () => IO_ERROR,
  load: () => IO_ERROR,
  catalog: () => IO_ERROR,
  catalogSlots: () => IO_ERROR,
  define: () => IO_ERROR,
  store: () => IO_ERROR,
  remove: () => IO_ERROR,
  format: () => IO_ERROR,
};

const nameField = (name: string) => {
  const f = new Uint8Array(24).fill(0xa0);
  for (let i = 0; i < Math.min(24, name.length); i++) f[i] = name.charCodeAt(i) | 0x80;
  return f;
};

/** A save disk held as an RDOS disk image (changed in place). */
export class RdosSaveDisk implements SaveDisk {
  constructor(readonly image: Uint8Array) {
    if (image.length !== SECTORS * SECTOR) throw new Error('not a 140 KB disk image');
  }

  /** A freshly formatted disk with SSI.INIT on it. */
  static blank(ssiInit: Uint8Array): RdosSaveDisk {
    const d = new RdosSaveDisk(new Uint8Array(SECTORS * SECTOR));
    d.format(ssiInit);
    return d;
  }

  private sector(index: number): Uint8Array {
    const offset = (Math.floor(index / 16) * 16 + PRODOS_TO_DOS[index % 16]!) * SECTOR;
    return this.image.subarray(offset, offset + SECTOR);
  }

  /** Every catalog slot (in use or not), in order. */
  private slots(): Uint8Array[] {
    const out: Uint8Array[] = [];
    for (let s = CATALOG; s < CATALOG + 16; s++) {
      const sec = this.sector(s);
      for (let e = 0; e < 8; e++) out.push(sec.subarray(e * 32, e * 32 + 32));
    }
    return out;
  }

  private static used(e: Uint8Array): boolean {
    return e[0] !== 0x00 && e[0] !== 0x80;
  }

  private entry(name: string): Uint8Array | undefined {
    const f = nameField(name);
    return this.slots().find((e) => RdosSaveDisk.used(e) && f.every((b, i) => (e[i]! | 0x80) === b));
  }

  read(name: string): number {
    const e = this.entry(name);
    if (!e) return NOT_FOUND;
    return (e[0x18]! & 0x7f) === 0x54 ? 0 : WRONG_TYPE; // only a text file ('T') opens
  }

  load(name: string): Uint8Array | number {
    const e = this.entry(name);
    if (!e) return NOT_FOUND;
    const start = e[0x1e]! | (e[0x1f]! << 8);
    const length = e[0x1c]! | (e[0x1d]! << 8);
    const out = new Uint8Array(e[0x19]! * SECTOR);
    for (let i = 0; i < e[0x19]!; i++) out.set(this.sector(start + i), i * SECTOR);
    return out.subarray(0, length);
  }

  catalog(): CatalogEntry[] {
    return this.slots().filter(RdosSaveDisk.used).map(RdosSaveDisk.entryOf);
  }

  catalogSlots(): CatalogEntry[] {
    return this.slots().map(RdosSaveDisk.entryOf);
  }

  /** A slot as an entry, its name copied. */
  private static entryOf(e: Uint8Array): CatalogEntry {
    return {
      type: e[0x18]!, sectors: e[0x19]!, name: e.slice(0, 24),
      length: e[0x1c]! | (e[0x1d]! << 8), start: e[0x1e]! | (e[0x1f]! << 8),
    };
  }

  /** The first run of `n` free sectors after the catalog. */
  private allocate(n: number): number | undefined {
    const free = new Array<boolean>(SECTORS).fill(true);
    for (let i = 0; i < CATALOG + 16; i++) free[i] = false;
    for (const e of this.slots().filter(RdosSaveDisk.used)) {
      const start = e[0x1e]! | (e[0x1f]! << 8);
      for (let i = 0; i < e[0x19]!; i++) free[start + i] = false;
    }
    for (let s = 0, run = 0; s < SECTORS; s++) {
      run = free[s] ? run + 1 : 0;
      if (run === n) return s - n + 1;
    }
    return undefined;
  }

  private create(name: string, type: string, sectors: number, addr: number, length: number): Uint8Array | number {
    const slot = this.slots().find((e) => !RdosSaveDisk.used(e));
    const start = this.allocate(sectors);
    if (!slot || start === undefined) return DISK_FULL;
    slot.set(nameField(name));
    slot[0x18] = type.charCodeAt(0) | 0x80;
    slot[0x19] = sectors;
    slot[0x1a] = addr & 0xff;
    slot[0x1b] = addr >> 8;
    slot[0x1c] = length & 0xff;
    slot[0x1d] = length >> 8;
    slot[0x1e] = start & 0xff;
    slot[0x1f] = start >> 8;
    return slot;
  }

  define(name: string, sectors: number): number {
    if (this.entry(name)) return FILE_EXISTS;
    // (RDOS's & DEF, at $B568: the load address is its file buffer, $B100.)
    const e = this.create(name, 'T', sectors, 0xb100, sectors * SECTOR);
    return typeof e === 'number' ? e : 0;
  }

  store(name: string, data: Uint8Array, addr: number): number {
    const sectors = Math.ceil(data.length / SECTOR);
    let e = this.entry(name);
    if (e && e[0x19]! < sectors) {
      e[0] = 0x80;
      e = undefined;
    }
    const slot = e ?? this.create(name, 'B', sectors, addr, data.length);
    if (typeof slot === 'number') return slot;
    const start = slot[0x1e]! | (slot[0x1f]! << 8);
    for (let i = 0; i < sectors; i++) {
      const sec = this.sector(start + i);
      sec.fill(0);
      sec.set(data.subarray(i * SECTOR, (i + 1) * SECTOR));
    }
    return 0;
  }

  remove(name: string): number {
    const e = this.entry(name);
    if (!e) return NOT_FOUND;
    e[0] = 0x80;
    return 0;
  }

  format(ssiInit: Uint8Array): number {
    this.image.fill(0);
    return this.store('SSI.INIT', ssiInit, 2048);
  }
}
