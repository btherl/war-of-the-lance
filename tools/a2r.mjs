#!/usr/bin/env node
// Decodes an Applesauce A2R (version 2 or 3) flux capture of a 16-sector 5.25" disk into a
// DOS-order .dsk image: the flux timings become bits, the bits nibbles, and each sector's
// address field (D5 AA 96) and data field (D5 AA AD, 6-and-2) are read. Every capture of
// a track is tried; a sector is taken from the first read whose data checksum is good.
//
//   node tools/a2r.mjs <in.a2r> <out.dsk>
//
// Prints the sectors it could not read. Format: https://applesaucefdc.com/a2r/

import fs from 'node:fs';

const TICK_NS = 125;
const BIT_NS = 4000;

/** The STRM/RWCP captures: { track (whole), data (timing bytes), type }. */
function captures(buf) {
  const magic = buf.subarray(0, 4).toString('latin1');
  if (magic !== 'A2R2' && magic !== 'A2R3') throw new Error(`not an A2R 2/3 file: ${magic}`);
  const out = [];
  let p = 8;
  while (p + 8 <= buf.length) {
    const id = buf.subarray(p, p + 4).toString('latin1');
    const size = buf.readUInt32LE(p + 4);
    const body = buf.subarray(p + 8, p + 8 + size);
    if (id === 'STRM') {
      let q = 0;
      while (q < body.length && body[q] !== 0xff) {
        const location = body[q], type = body[q + 1], len = body.readUInt32LE(q + 2);
        out.push({ quarter: location, type, data: body.subarray(q + 10, q + 10 + len), tickNs: TICK_NS });
        q += 10 + len;
      }
    } else if (id === 'RWCP') {
      // A2R3: version, resolution (ps per tick), reserved[11], then captures.
      const resolutionPs = body.readUInt32LE(1);
      let q = 16;
      while (q < body.length && body[q] === 0x43) { // 'C'
        const type = body[q + 1], location = body.readUInt16LE(q + 2);
        const indexCount = body[q + 4];
        q += 5 + indexCount * 4;
        const len = body.readUInt32LE(q);
        out.push({ quarter: location, type, data: body.subarray(q + 4, q + 4 + len), tickNs: resolutionPs / 1000 });
        q += 4 + len;
      }
    }
    p += 8 + size;
  }
  return out;
}

/** Flux timings to a bit array (1 = a transition in that cell). */
function bits(data, tickNs) {
  const out = [];
  let t = 0;
  for (const b of data) {
    t += b;
    if (b === 0xff) continue;
    const cells = Math.max(1, Math.round((t * tickNs) / BIT_NS));
    for (let i = 1; i < cells; i++) out.push(0);
    out.push(1);
    t = 0;
  }
  return out;
}

/** Bits to nibbles, as the Disk II's latch does: a byte is done when its top bit is set. */
function nibbles(bitArr) {
  const out = [];
  let reg = 0;
  for (const b of bitArr) {
    if (reg === 0 && b === 0) continue;
    reg = (reg << 1) | b;
    if (reg & 0x80) { out.push(reg); reg = 0; }
  }
  return out;
}

const DECODE = new Map();
{
  const enc = [0x96, 0x97, 0x9a, 0x9b, 0x9d, 0x9e, 0x9f, 0xa6, 0xa7, 0xab, 0xac, 0xad, 0xae, 0xaf, 0xb2, 0xb3,
    0xb4, 0xb5, 0xb6, 0xb7, 0xb9, 0xba, 0xbb, 0xbc, 0xbd, 0xbe, 0xbf, 0xcb, 0xcd, 0xce, 0xcf, 0xd3,
    0xd6, 0xd7, 0xd9, 0xda, 0xdb, 0xdc, 0xdd, 0xde, 0xdf, 0xe5, 0xe6, 0xe7, 0xe9, 0xea, 0xeb, 0xec,
    0xed, 0xee, 0xef, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf9, 0xfa, 0xfb, 0xfc, 0xfd, 0xfe, 0xff];
  enc.forEach((n, i) => DECODE.set(n, i));
}

/** The 6-and-2 data field after its prologue: 256 bytes, or undefined if the checksum fails. */
function dataField(nib, at) {
  const raw = [];
  let last = 0;
  for (let i = 0; i < 343; i++) {
    const v = DECODE.get(nib[at + i]);
    if (v === undefined) return undefined;
    last ^= v;
    raw.push(last);
  }
  if (raw[342] !== 0) return undefined; // the running XOR ends at 0
  const out = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    const two = raw[i % 86];
    const shift = Math.floor(i / 86) * 2;
    const lo = ((two >> shift) & 1) << 1 | ((two >> (shift + 1)) & 1);
    out[i] = (raw[86 + i] << 2) | lo;
  }
  return out;
}

// The address field's sector is physical; DOS 3.3 order puts physical sector p at logical PHYS_TO_DOS[p].
const DOS_TO_PHYS = [0, 13, 11, 9, 7, 5, 3, 1, 14, 12, 10, 8, 6, 4, 2, 15];
const PHYS_TO_DOS = [];
DOS_TO_PHYS.forEach((p, l) => { PHYS_TO_DOS[p] = l; });

export function decodeA2r(buf) {
  const image = new Uint8Array(35 * 16 * 256);
  const got = Array.from({ length: 35 }, () => new Array(16).fill(false));
  for (const c of captures(buf)) {
    if (c.quarter % 4 !== 0) continue;
    const track = c.quarter / 4;
    if (track >= 35) continue;
    const nib = nibbles(bits(c.data, c.tickNs));
    for (let i = 0; i + 14 < nib.length; i++) {
      if (nib[i] !== 0xd5 || nib[i + 1] !== 0xaa || nib[i + 2] !== 0x96) continue;
      const odd = (k) => ((nib[i + 3 + k * 2] << 1) | 1) & nib[i + 4 + k * 2];
      const [vol, trk, sec, sum] = [0, 1, 2, 3].map(odd);
      if ((vol ^ trk ^ sec) !== sum || trk !== track || sec > 15) continue;
      // The data field follows within a few dozen nibbles.
      for (let j = i + 11; j < i + 60 && j + 346 < nib.length; j++) {
        if (nib[j] !== 0xd5 || nib[j + 1] !== 0xaa || nib[j + 2] !== 0xad) continue;
        const data = dataField(nib, j + 3);
        if (data && !got[track][sec]) {
          image.set(data, (track * 16 + PHYS_TO_DOS[sec]) * 256);
          got[track][sec] = true;
        }
        break;
      }
    }
  }
  const missing = [];
  got.forEach((secs, t) => secs.forEach((ok, s) => { if (!ok) missing.push(`T${t}/S${s}`); }));
  return { image, missing };
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('a2r.mjs')) {
  const [inFile, outFile] = process.argv.slice(2);
  if (!inFile || !outFile) {
    console.error('usage: node tools/a2r.mjs <in.a2r> <out.dsk>');
    process.exit(1);
  }
  const { image, missing } = decodeA2r(fs.readFileSync(inFile));
  fs.writeFileSync(outFile, image);
  console.log(missing.length ? `unread (physical sectors): ${missing.join(' ')}` : 'every sector read');
}
