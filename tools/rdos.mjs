#!/usr/bin/env node
// Reader for SSI's RDOS 3.3 disk format (Roland Gustafsson, 1986), as used by
// War of the Lance on the Apple II.
//
// Format notes (verified against the War of the Lance disks):
//   - 35 tracks x 16 sectors x 256 bytes. Images are .DSK files in DOS 3.3 order.
//   - RDOS addresses sectors linearly (index = track * 16 + sector) using
//     ProDOS-style sector ordering, so each index must be mapped back to the
//     DOS-order offset in the image file.
//   - The catalog occupies track 1 (linear sectors 16..31). Each 32-byte entry:
//       +$00  24 bytes  file name, high-bit ASCII, space padded
//       +$18  1 byte    type: 'A' Applesoft, 'B' binary, 'T' text (high-bit ASCII)
//       +$19  1 byte    number of sectors
//       +$1A  2 bytes   load address
//       +$1C  2 bytes   length in bytes
//       +$1E  2 bytes   first sector (linear index); files are contiguous
//     An entry whose first byte is $00 or $80 is unused.
//
// Usage:
//   node tools/rdos.mjs catalog <image.dsk>
//   node tools/rdos.mjs extract <image.dsk> <outdir>

import fs from 'node:fs';
import path from 'node:path';

const SECTOR = 256;
const SECTORS_PER_TRACK = 16;
// ProDOS-order sector k lives at DOS-order sector PRODOS_TO_DOS[k] in a .DSK image.
const PRODOS_TO_DOS = [0, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 15];

export function readSector(image, index) {
  const track = Math.floor(index / SECTORS_PER_TRACK);
  const dosSector = PRODOS_TO_DOS[index % SECTORS_PER_TRACK];
  const offset = (track * SECTORS_PER_TRACK + dosSector) * SECTOR;
  return image.subarray(offset, offset + SECTOR);
}

const TYPES = { A: 'applesoft', B: 'binary', T: 'text' };

export function readCatalog(image) {
  const entries = [];
  for (let s = 16; s < 32; s++) {
    const sector = readSector(image, s);
    for (let e = 0; e < 8; e++) {
      const ent = sector.subarray(e * 32, e * 32 + 32);
      if (ent[0] === 0x00 || ent[0] === 0x80) continue;
      const name = String.fromCharCode(...ent.subarray(0, 24).map((c) => c & 0x7f)).trimEnd();
      const typeChar = String.fromCharCode(ent[0x18] & 0x7f);
      entries.push({
        name,
        type: TYPES[typeChar] ?? typeChar,
        sectors: ent[0x19],
        load: ent.readUInt16LE(0x1a),
        length: ent.readUInt16LE(0x1c),
        start: ent.readUInt16LE(0x1e),
      });
    }
  }
  return entries;
}

export function readFile(image, entry) {
  const out = Buffer.alloc(entry.sectors * SECTOR);
  for (let i = 0; i < entry.sectors; i++) {
    readSector(image, entry.start + i).copy(out, i * SECTOR);
  }
  return out.subarray(0, entry.length);
}

const hex = (n, w = 4) => '$' + n.toString(16).toUpperCase().padStart(w, '0');

function safeName(name) {
  return name.replace(/[^A-Za-z0-9._-]/g, '_');
}

function main() {
  const [cmd, imagePath, outDir] = process.argv.slice(2);
  if (!cmd || !imagePath) {
    console.error('usage: rdos.mjs catalog|extract <image.dsk> [outdir]');
    process.exit(1);
  }
  const image = fs.readFileSync(imagePath);
  const catalog = readCatalog(image).sort((a, b) => a.start - b.start);

  if (cmd === 'catalog') {
    for (const e of catalog) {
      console.log(
        `${e.name.padEnd(24)} ${e.type.padEnd(9)} load=${hex(e.load)} len=${String(e.length).padStart(5)} ` +
          `secs=${String(e.sectors).padStart(3)} start=${e.start}`,
      );
    }
  } else if (cmd === 'extract') {
    if (!outDir) throw new Error('extract needs an output directory');
    fs.mkdirSync(outDir, { recursive: true });
    for (const e of catalog) {
      fs.writeFileSync(path.join(outDir, safeName(e.name) + '.bin'), readFile(image, e));
    }
    fs.writeFileSync(path.join(outDir, 'catalog.json'), JSON.stringify(catalog, null, 2));
    console.log(`extracted ${catalog.length} files to ${outDir}`);
  } else {
    throw new Error(`unknown command ${cmd}`);
  }
}

if (process.argv[1]?.endsWith('rdos.mjs')) {
  main();
}
