// The Disk II drive's nibble tracks decode back to the image they were made from, and
// writes through the soft switches land on the track.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Disk2, nibblizeTrack, TRACK_LENGTH } from './disk2.mjs';

const randomImage = () => {
  const dsk = new Uint8Array(35 * 16 * 256);
  let x = 12345;
  for (let i = 0; i < dsk.length; i++) { x = (x * 1103515245 + 12345) >>> 0; dsk[i] = x >>> 24; }
  return dsk;
};

test('a nibblized image decodes back to itself', () => {
  const dsk = randomImage();
  const d = new Disk2();
  d.insert(dsk);
  assert.equal(d.tracks[0].length, TRACK_LENGTH);
  assert.deepEqual(d.image(), dsk);
});

test('nibbles written in write mode replace the track there', () => {
  const dsk = randomImage();
  const d = new Disk2();
  d.insert(dsk);
  // Read up to the end of sector 0's address field, then write over the data field as
  // RWTS does: sync bytes, the prologue, new data, the epilogue.
  const track = nibblizeTrack(dsk, 0);
  const addrEnd = track.indexOf(0xeb) + 1; // (DE AA EB)
  for (let i = 0; i < addrEnd; i++) d.access(0xc0ec);
  d.access(0xc0ed); // Q6 on
  assert.equal(d.access(0xc0ee), 0); // not write protected
  const data = new Uint8Array(256).fill(0x5a);
  const write = (v, first = false) => { d.access(first ? 0xc0ef : 0xc0ed, v); d.access(0xc0ec); };
  write(0xff, true);
  for (let i = 0; i < 4; i++) write(0xff);
  for (const v of [0xd5, 0xaa, 0xad]) write(v);
  // Encode via a one-sector image so the nibbles match the drive's encoder.
  const one = new Uint8Array(dsk.length);
  one.set(data, 0);
  const t = nibblizeTrack(one, 0);
  const dataStart = t.indexOf(0xad, t.indexOf(0xeb)) + 1;
  for (let k = 0; k < 343; k++) write(t[dataStart + k]);
  for (const v of [0xde, 0xaa, 0xeb]) write(v);
  d.access(0xc0ee); // Q7 off
  const out = d.image();
  assert.deepEqual(out.subarray(0, 256), data);
  assert.deepEqual(out.subarray(256), dsk.subarray(256));
});
