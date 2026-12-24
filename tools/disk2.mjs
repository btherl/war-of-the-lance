// A Disk II drive for tools/apple2.mjs: one drive in slot 6 ($C0E0–$C0EF).
//
// A .DSK image (DOS 3.3 sector order, like AppleWin assumes) is turned into standard
// 6-and-2 nibble tracks of 6656 nibbles (sync bytes filling the rest); every read of the
// data latch returns the next nibble of the current track. That is enough for RWTS-style
// read loops, which only look at bit 7.
//
// Writing: in write mode (Q7 on) a value stored to $C08D or $C08F loads the latch, and
// each access to $C08C writes the latch at the head's position and moves on (timing is
// not modelled; sync bytes are plain $FF). `image()` decodes the tracks back into a .DSK
// image, so what a program writes (RDOS's files, a formatted disk) can be read back.

// Physical sector → sector in the .DSK file (DOS 3.3 order).
const DOS_ORDER = [0, 7, 14, 6, 13, 5, 12, 4, 11, 3, 10, 2, 9, 1, 8, 15];

/** Nibbles per track (as in .NIB images). */
export const TRACK_LENGTH = 6656;

const WRITE_TABLE = [
  0x96, 0x97, 0x9a, 0x9b, 0x9d, 0x9e, 0x9f, 0xa6, 0xa7, 0xab, 0xac, 0xad, 0xae, 0xaf, 0xb2, 0xb3,
  0xb4, 0xb5, 0xb6, 0xb7, 0xb9, 0xba, 0xbb, 0xbc, 0xbd, 0xbe, 0xbf, 0xcb, 0xcd, 0xce, 0xcf, 0xd3,
  0xd6, 0xd7, 0xd9, 0xda, 0xdb, 0xdc, 0xdd, 0xde, 0xdf, 0xe5, 0xe6, 0xe7, 0xe9, 0xea, 0xeb, 0xec,
  0xed, 0xee, 0xef, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf9, 0xfa, 0xfb, 0xfc, 0xfd, 0xfe, 0xff,
];
const READ_TABLE = new Map(WRITE_TABLE.map((n, i) => [n, i]));

/** The nibbles of one 256-byte sector's data field (343 bytes, 6-and-2). */
function encodeSector(data) {
  const aux = new Uint8Array(86);
  const swap = (v) => ((v & 1) << 1) | ((v >> 1) & 1);
  for (let i = 0; i < 86; i++) {
    let v = swap(data[i] & 3) | (swap(data[i + 86] & 3) << 2);
    if (i + 172 < 256) v |= swap(data[i + 172] & 3) << 4;
    aux[i] = v;
  }
  const out = [];
  let prev = 0;
  for (let i = 0; i < 86; i++) { out.push(WRITE_TABLE[aux[i] ^ prev]); prev = aux[i]; }
  for (let i = 0; i < 256; i++) { const v = data[i] >> 2; out.push(WRITE_TABLE[v ^ prev]); prev = v; }
  out.push(WRITE_TABLE[prev]);
  return out;
}

/** The 256 bytes of a data field's 343 nibbles, or null if they don't decode. */
function decodeSector(nibbles) {
  const v = [];
  let prev = 0;
  for (let i = 0; i < 343; i++) {
    const x = READ_TABLE.get(nibbles[i]);
    if (x === undefined) return null;
    prev ^= x;
    v.push(prev);
  }
  if (v[342] !== 0) return null; // the checksum
  const swap = (b) => ((b & 1) << 1) | ((b >> 1) & 1);
  const data = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    const aux = v[i % 86];
    const shift = Math.floor(i / 86) * 2;
    data[i] = (v[86 + i] << 2) | swap((aux >> shift) & 3);
  }
  return data;
}

/** One track of nibbles from a .DSK image. */
export function nibblizeTrack(dsk, track, volume = 254) {
  const out = [];
  const fourAndFour = (v) => out.push((v >> 1) | 0xaa, v | 0xaa);
  for (let p = 0; p < 16; p++) {
    for (let i = 0; i < 20; i++) out.push(0xff);
    out.push(0xd5, 0xaa, 0x96);
    fourAndFour(volume); fourAndFour(track); fourAndFour(p); fourAndFour(volume ^ track ^ p);
    out.push(0xde, 0xaa, 0xeb);
    for (let i = 0; i < 6; i++) out.push(0xff);
    out.push(0xd5, 0xaa, 0xad);
    const offset = (track * 16 + DOS_ORDER[p]) * 256;
    out.push(...encodeSector(dsk.subarray(offset, offset + 256)));
    out.push(0xde, 0xaa, 0xeb);
  }
  while (out.length < TRACK_LENGTH) out.push(0xff);
  return Uint8Array.from(out);
}

/**
 * The sectors found on a nibble track (read round once from each address field): a map
 * from physical sector to its 256 bytes.
 */
export function denibblizeTrack(nibbles) {
  const n = nibbles.length;
  const at = (i) => nibbles[i % n];
  const sectors = new Map();
  for (let i = 0; i < n; i++) {
    if (at(i) !== 0xd5 || at(i + 1) !== 0xaa || at(i + 2) !== 0x96) continue;
    const fourAndFour = (k) => ((at(i + 3 + k * 2) << 1) | 1) & at(i + 4 + k * 2);
    const sector = fourAndFour(2);
    // The data field follows within a few dozen nibbles.
    for (let j = i + 11; j < i + 11 + 64; j++) {
      if (at(j) !== 0xd5 || at(j + 1) !== 0xaa || at(j + 2) !== 0xad) continue;
      const data = decodeSector(Array.from({ length: 343 }, (_, k) => at(j + 3 + k)));
      if (data) sectors.set(sector, data);
      break;
    }
  }
  return sectors;
}

export class Disk2 {
  /** @param halfTrack the head position in half tracks (AppleWin's "Phase") */
  constructor(halfTrack = 0) {
    this.halfTrack = halfTrack;
    this.tracks = null; // the inserted disk, nibblized
    this.pos = 0;
    this.q6 = false;
    this.q7 = false;
    this.latch = 0;
    this.motorOn = false;
    this.writeProtected = false;
  }

  /** Inserts a .DSK image (143,360 bytes), or removes the disk with null. */
  insert(dsk) {
    this.tracks = dsk ? Array.from({ length: 35 }, (_, t) => nibblizeTrack(dsk, t)) : null;
    this.pos = 0;
  }

  /** The disk as a .DSK image (sectors that don't decode are left as zeros). */
  image() {
    const dsk = new Uint8Array(35 * 16 * 256);
    this.tracks?.forEach((nibbles, t) => {
      for (const [p, data] of denibblizeTrack(nibbles)) {
        if (p < 16) dsk.set(data, (t * 16 + DOS_ORDER[p]) * 256);
      }
    });
    return dsk;
  }

  /** Handles an access to $C0E0–$C0EF (`value` for a write). Returns the value read. */
  access(a, value) {
    const sw = a & 0x0f;
    if (sw < 8) {
      // Stepper magnets: turning on the phase next to the head pulls it one half track.
      if (sw & 1) {
        const phase = sw >> 1;
        const here = this.halfTrack & 3;
        if (phase === ((here + 1) & 3)) this.halfTrack = Math.min(69, this.halfTrack + 1);
        else if (phase === ((here + 3) & 3)) this.halfTrack = Math.max(0, this.halfTrack - 1);
      }
      return 0;
    }
    switch (sw) {
      case 0x8: this.motorOn = false; return 0;
      case 0x9: this.motorOn = true; return 0;
      case 0xa: case 0xb: return 0; // drive select: only drive 1 exists
      case 0xc:
        this.q6 = false;
        if (!this.q7) return this.readNibble();
        this.writeNibble(this.latch);
        return 0;
      case 0xd:
        this.q6 = true;
        if (value !== undefined) this.latch = value;
        return 0;
      case 0xe:
        this.q7 = false;
        // With Q6 on: the write-protect sense in bit 7.
        return this.q6 && this.writeProtected ? 0x80 : 0;
      case 0xf:
        this.q7 = true;
        if (value !== undefined) this.latch = value;
        return 0;
    }
    return 0;
  }

  readNibble() {
    if (!this.tracks) return 0xff;
    const track = this.tracks[this.halfTrack >> 1];
    const v = track[this.pos];
    this.pos = (this.pos + 1) % track.length;
    return v;
  }

  writeNibble(v) {
    if (!this.tracks || this.writeProtected) return;
    const track = this.tracks[this.halfTrack >> 1];
    track[this.pos] = v;
    this.pos = (this.pos + 1) % track.length;
  }
}
