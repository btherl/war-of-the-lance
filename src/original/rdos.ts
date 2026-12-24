// Reader for SSI's RDOS 3.3 disk format. See tools/rdos.mjs for the format notes; this is
// the same logic for use by the engine (in the browser or Node).

const SECTOR = 256;
const SECTORS_PER_TRACK = 16;
const PRODOS_TO_DOS = [0, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 15] as const;

export interface RdosEntry {
  name: string;
  type: 'applesoft' | 'binary' | 'text' | string;
  sectors: number;
  load: number;
  length: number;
  start: number;
}

export class RdosDisk {
  readonly catalog: RdosEntry[];

  constructor(private readonly image: Uint8Array) {
    if (image.length !== 35 * SECTORS_PER_TRACK * SECTOR) {
      throw new Error(`not a 140 KB .DSK image (${image.length} bytes)`);
    }
    this.catalog = this.readCatalog();
  }

  private sector(index: number): Uint8Array {
    const track = Math.floor(index / SECTORS_PER_TRACK);
    const dos = PRODOS_TO_DOS[index % SECTORS_PER_TRACK]!;
    const offset = (track * SECTORS_PER_TRACK + dos) * SECTOR;
    return this.image.subarray(offset, offset + SECTOR);
  }

  private readCatalog(): RdosEntry[] {
    const types: Record<string, string> = { A: 'applesoft', B: 'binary', T: 'text' };
    const out: RdosEntry[] = [];
    for (let s = 16; s < 32; s++) {
      const sector = this.sector(s);
      for (let e = 0; e < 8; e++) {
        const ent = sector.subarray(e * 32, e * 32 + 32);
        if (ent[0] === 0x00 || ent[0] === 0x80) continue;
        const name = String.fromCharCode(...Array.from(ent.subarray(0, 24), (c) => c & 0x7f)).trimEnd();
        const typeChar = String.fromCharCode(ent[0x18]! & 0x7f);
        const word = (o: number) => ent[o]! | (ent[o + 1]! << 8);
        out.push({
          name,
          type: types[typeChar] ?? typeChar,
          sectors: ent[0x19]!,
          load: word(0x1a),
          length: word(0x1c),
          start: word(0x1e),
        });
      }
    }
    return out;
  }

  has(name: string): boolean {
    return this.catalog.some((e) => e.name === name);
  }

  file(name: string): Uint8Array {
    const entry = this.catalog.find((e) => e.name === name);
    if (!entry) throw new Error(`file ${name} not found on disk`);
    const out = new Uint8Array(entry.sectors * SECTOR);
    for (let i = 0; i < entry.sectors; i++) out.set(this.sector(entry.start + i), i * SECTOR);
    return out.subarray(0, entry.length);
  }
}

/** The three War of the Lance disks. */
export interface OriginalDisks {
  /** WARLANC1.DSK, the scenario disk (boot). */
  scenario: RdosDisk;
  /** WARLANC2.DSK, game disk front. */
  gameFront: RdosDisk;
  /** WARLANC3.DSK, game disk back. */
  gameBack: RdosDisk;
}

export function openDisks(images: [Uint8Array, Uint8Array, Uint8Array]): OriginalDisks {
  const disks = images.map((img) => new RdosDisk(img));
  const scenario = disks.find((d) => d.has('SCEN.DAT'));
  const gameFront = disks.find((d) => d.has('COMBAT.SHP'));
  const gameBack = disks.find((d) => d.has('MENU.DAT'));
  if (!scenario || !gameFront || !gameBack) throw new Error('these are not the three War of the Lance disks');
  return { scenario, gameFront, gameBack };
}
