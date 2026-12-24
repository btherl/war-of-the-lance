// Writes a monochrome PNG of a hi-res screen: used for looking at what the headless
// Apple (tools/apple2.mjs) is showing. Pixels are doubled vertically for an Apple-like aspect.
import fs from 'node:fs';
import zlib from 'node:zlib';

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (const b of buf) {
    c = (crc ^ b) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

/** @param rows arrays of 0/1 pixels, all the same width */
export function writePng(file, rows) {
  const w = rows[0].length, h = rows.length * 2;
  const raw = Buffer.alloc((w + 1) * h);
  rows.forEach((row, y) => {
    for (const yy of [2 * y, 2 * y + 1]) {
      raw[yy * (w + 1)] = 0;
      for (let x = 0; x < w; x++) raw[yy * (w + 1) + 1 + x] = row[x] ? 255 : 0;
    }
  });
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 0; // 8-bit greyscale
  fs.writeFileSync(file, Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]));
}
