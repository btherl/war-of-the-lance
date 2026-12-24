// The save disk's catalog slots: every slot of the catalog in order, as & C AT walks them
// (docs/rules/input.md, 16(e)).

import { describe, expect, it } from 'vitest';
import { NO_DISK, IO_ERROR, RdosSaveDisk } from './save-disk';

const ssiInit = new Uint8Array(1280);
const nameOf = (bytes: Uint8Array) => String.fromCharCode(...[...bytes].map((b) => b & 0x7f)).trimEnd();

describe('catalogSlots', () => {
  it('gives all 128 slots in order: used ones first as catalog() lists them, then empty ones of type 0', () => {
    const disk = RdosSaveDisk.blank(ssiInit);
    expect(disk.define('ALPHA', 1)).toBe(0);
    const slots = disk.catalogSlots();
    expect(slots).toHaveLength(128);
    expect(slots.slice(0, 2).map((s) => nameOf(s.name))).toEqual(['SSI.INIT', 'ALPHA']);
    expect(slots.slice(0, 2)).toEqual(disk.catalog());
    expect(slots[2]!.type).toBe(0);
    expect(slots[127]!.type).toBe(0);
  });

  it('keeps a deleted slot in its place, its first name byte 128 and its type kept', () => {
    const disk = RdosSaveDisk.blank(ssiInit);
    disk.define('ALPHA', 1);
    disk.define('BETA', 1);
    const before = disk.catalogSlots()[1]!;
    expect(disk.remove('ALPHA')).toBe(0);
    const slots = disk.catalogSlots();
    expect(slots[1]!.name[0]).toBe(128);
    expect(slots[1]!.type).toBe(before.type);
    expect(nameOf(slots[2]!.name)).toBe('BETA');
    expect(disk.catalog().map((e) => nameOf(e.name))).toEqual(['SSI.INIT', 'BETA']);
  });

  it('gives copies: changing an entry does not change the disk', () => {
    const disk = RdosSaveDisk.blank(ssiInit);
    disk.catalogSlots()[0]!.name[1] = 0;
    expect(nameOf(disk.catalogSlots()[0]!.name)).toBe('SSI.INIT');
  });

  it('is an I/O error with no disk', () => {
    expect(NO_DISK.catalogSlots()).toBe(IO_ERROR);
  });
});
