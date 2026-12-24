// Loading a save disk from a file: the checks, and the saved games it names.

import { describe, expect, it } from 'vitest';
import { RdosSaveDisk } from '../engine/save/save-disk';
import { readSaveDisk } from './save-import';

const SSI_INIT = new Uint8Array(1280).fill(0x60);

describe('readSaveDisk', () => {
  it('takes a save disk and names its saved games', () => {
    const d = RdosSaveDisk.blank(SSI_INIT);
    for (const name of ['SOLAMNIA', 'TURN 9']) for (const ext of ['D1', 'D2', 'D3']) d.store(`${name}.${ext}`, new Uint8Array(4096), 0x4000);
    const r = readSaveDisk(d.image);
    expect(r).toMatchObject({ games: ['SOLAMNIA', 'TURN 9'] });
    if ('disk' in r) expect(r.disk.image).toEqual(d.image);
  });

  it('takes an empty save disk', () => {
    expect(readSaveDisk(RdosSaveDisk.blank(SSI_INIT).image)).toMatchObject({ games: [] });
  });

  it('refuses a file of the wrong size', () => {
    expect(readSaveDisk(new Uint8Array(1000))).toEqual({ problem: 'it is not a 140 KB disk image (.dsk)' });
  });

  it('refuses a disk image with neither SSI.INIT nor a saved game', () => {
    expect(readSaveDisk(new Uint8Array(143360))).toEqual({ problem: 'it is not a War of the Lance save disk (no saved games, and not formatted by the game)' });
  });

  it('takes a disk the game never formatted, with a saved game on it (G saves onto any RDOS disk)', () => {
    const d = RdosSaveDisk.blank(SSI_INIT);
    d.remove('SSI.INIT');
    for (const ext of ['D1', 'D2', 'D3']) d.store(`OLD.${ext}`, new Uint8Array(4096), 0x4000);
    d.store('HALF.D1', new Uint8Array(4096), 0x4000);
    expect(readSaveDisk(d.image)).toMatchObject({ games: ['OLD'] });
  });
});
