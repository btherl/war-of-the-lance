// The page's titles' font, "WotL Screen": the game's own screen font, ROPE.CHR on the scenario
// disk (the font the game loads at $FD00), made into a TrueType font of the 95 characters
// $20–$7E, each pixel a square 1/8 em on a side (128 units of 1024), each glyph 7 pixels wide
// and 8 high, sitting on the baseline. tools/build-site.mjs writes it beside the Play page
// (play/wotl-screen.ttf) and the dev server makes it (vite.config.ts), both from the disk, so
// the page needs no disks for it and the font itself is never in this repository.

const UNITS = 1024;
const PIXEL = 128;
const ADVANCE = 7 * PIXEL;
const FIRST = 0x20, COUNT = 95;
const FAMILY = 'WotL Screen';

/** A glyph's outline: one rectangle for each run of lit pixels in a row. */
function rectangles(chr: Uint8Array, c: number): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  for (let row = 0; row < 8; row++) {
    const bits = chr[(c - FIRST) * 8 + row]! & 0x7f; // bit 0 is the leftmost pixel
    const y0 = (7 - row) * PIXEL;
    for (let x = 0; x < 7; x++) {
      if (!(bits & (1 << x))) continue;
      let end = x;
      while (end + 1 < 7 && bits & (1 << (end + 1))) end++;
      out.push([x * PIXEL, y0, (end + 1) * PIXEL, y0 + PIXEL]);
      x = end;
    }
  }
  return out;
}

/** A big-endian byte writer. */
class Bytes {
  private readonly a: number[] = [];
  get length(): number { return this.a.length; }
  u8(v: number): this { this.a.push(v & 0xff); return this; }
  u16(v: number): this { return this.u8(v >> 8).u8(v); }
  u32(v: number): this { return this.u16(v >>> 16).u16(v); }
  tag(s: string): this { for (const ch of s) this.u8(ch.charCodeAt(0)); return this; }
  bytes(b: ArrayLike<number>): this { for (let i = 0; i < b.length; i++) this.u8(b[i]!); return this; }
  pad(): this { while (this.a.length % 4) this.u8(0); return this; }
  out(): Uint8Array<ArrayBuffer> { return Uint8Array.from(this.a); }
}

function checksum(b: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < b.length; i += 4) sum = (sum + ((b[i]! << 24) | ((b[i + 1] ?? 0) << 16) | ((b[i + 2] ?? 0) << 8) | (b[i + 3] ?? 0))) >>> 0;
  return sum;
}

/** The font as a TrueType file, from ROPE.CHR (8 bytes a character from $20). */
export function screenFont(chr: Uint8Array): Uint8Array<ArrayBuffer> {
  // Glyph 0 is .notdef (empty), then $20–$7E.
  const outlines = [[], ...Array.from({ length: COUNT }, (_, i) => rectangles(chr, FIRST + i))];
  const glyf = new Bytes(), loca = new Bytes(), hmtx = new Bytes();
  let maxPoints = 0, maxContours = 0, xMax = 0, yMax = 0;
  for (const rects of outlines) {
    loca.u32(glyf.length);
    const x0 = rects.length ? Math.min(...rects.map((r) => r[0])) : 0;
    hmtx.u16(ADVANCE).u16(x0);
    if (!rects.length) continue;
    const x1 = Math.max(...rects.map((r) => r[2]));
    const y0 = Math.min(...rects.map((r) => r[1])), y1 = Math.max(...rects.map((r) => r[3]));
    xMax = Math.max(xMax, x1);
    yMax = Math.max(yMax, y1);
    maxPoints = Math.max(maxPoints, rects.length * 4);
    maxContours = Math.max(maxContours, rects.length);
    glyf.u16(rects.length).u16(x0).u16(y0).u16(x1).u16(y1);
    rects.forEach((_, i) => glyf.u16(i * 4 + 3));
    glyf.u16(0); // no instructions
    // Each rectangle clockwise (TrueType's filled direction): bottom left, top left, top right, bottom right.
    const points = rects.flatMap(([a, b, c, d]) => [[a, b], [a, d], [c, d], [c, b]]);
    points.forEach(() => glyf.u8(1)); // on the curve
    let px = 0, py = 0;
    for (const [x] of points) { glyf.u16(x! - px); px = x!; }
    for (const [, y] of points) { glyf.u16(y! - py); py = y!; }
    glyf.pad();
  }
  loca.u32(glyf.length);
  const numGlyphs = outlines.length;

  const head = new Bytes().u32(0x10000).u32(0x10000).u32(0).u32(0x5f0f3cf5).u16(0x0003).u16(UNITS)
    .u32(0).u32(0).u32(0).u32(0).u16(0).u16(0).u16(xMax).u16(yMax).u16(0).u16(8).u16(2).u16(1).u16(0);
  const hhea = new Bytes().u32(0x10000).u16(UNITS).u16(0).u16(0).u16(ADVANCE).u16(0).u16(0).u16(xMax)
    .u16(1).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(numGlyphs);
  const maxp = new Bytes().u32(0x10000).u16(numGlyphs).u16(maxPoints).u16(maxContours).u16(0).u16(0)
    .u16(2).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0);
  // One segment, $20–$7E to glyphs 1–95, and the closing $FFFF.
  const cmap = new Bytes().u16(0).u16(1).u16(3).u16(1).u32(12)
    .u16(4).u16(32).u16(0).u16(4).u16(4).u16(1).u16(0)
    .u16(FIRST + COUNT - 1).u16(0xffff).u16(0).u16(FIRST).u16(0xffff).u16(1 - FIRST).u16(1).u16(0).u16(0);
  const names: [number, string][] = [[1, FAMILY], [2, 'Regular'], [4, FAMILY], [6, FAMILY.replace(' ', '')]];
  const strings = names.map(([, s]) => [...s].flatMap((ch) => [0, ch.charCodeAt(0)]));
  const name = new Bytes().u16(0).u16(names.length).u16(6 + names.length * 12);
  let at = 0;
  names.forEach(([id], i) => { name.u16(3).u16(1).u16(0x409).u16(id).u16(strings[i]!.length).u16(at); at += strings[i]!.length; });
  strings.forEach((s) => name.bytes(s));
  const os2 = new Bytes().u16(4).u16(ADVANCE).u16(400).u16(5).u16(0)
    .u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(PIXEL).u16(4 * PIXEL).u16(0)
    .bytes(new Array(10).fill(0)).u32(1).u32(0).u32(0).u32(0).tag('    ')
    .u16(0x40).u16(FIRST).u16(FIRST + COUNT - 1).u16(UNITS).u16(0).u16(0).u16(UNITS).u16(0)
    .u32(1).u32(0).u16(0).u16(0).u16(0).u16(0x20).u16(0);
  const post = new Bytes().u32(0x30000).u32(0).u16(-PIXEL).u16(PIXEL).u32(1).u32(0).u32(0).u32(0).u32(0);

  // In tag order, as the table directory wants them.
  const tables: [string, Uint8Array][] = [['OS/2', os2.out()], ['cmap', cmap.out()], ['glyf', glyf.out()],
    ['head', head.out()], ['hhea', hhea.out()], ['hmtx', hmtx.out()], ['loca', loca.out()],
    ['maxp', maxp.out()], ['name', name.out()], ['post', post.out()]];
  const font = new Bytes().u32(0x10000).u16(tables.length).u16(128).u16(3).u16(tables.length * 16 - 128);
  let offset = 12 + tables.length * 16;
  for (const [tag, data] of tables) {
    font.tag(tag).u32(checksum(data)).u32(offset).u32(data.length);
    offset += (data.length + 3) & ~3;
  }
  let headAt = 0;
  for (const [tag, data] of tables) {
    if (tag === 'head') headAt = font.length;
    font.bytes(data).pad();
  }
  const out = font.out();
  // head's checkSumAdjustment makes the whole file's checksum 0xB1B0AFBA.
  const adjust = (0xb1b0afba - checksum(out)) >>> 0;
  new DataView(out.buffer).setUint32(headAt + 8, adjust);
  return out;
}
