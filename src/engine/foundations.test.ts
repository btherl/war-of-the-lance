// The foundations' forwarding (foundations.ts): DRAW.F's map routines, the screen, the map
// display, the news pictures, the start and the loaders reach the rules code (src/rules/); there
// is no switch.

import { describe, expect, it } from 'vitest';
import * as foundations from './foundations';
import { mapRoutines as drawf } from '../rules/map/routines';
import type { MapTablesApi } from './api';
import { boot, makeAnimation, makeScreen, recall, unitsInSquare } from './foundations';
import { loader } from '../rules/frame/loader';
import { StateBlock, UD } from './state/block';
import { Side } from './state/units';

/** DRAW.F's tables as WL.INIT sets them for the campaign map, enough for the units routines. */
const tables: MapTablesApi = {
  tileHeight: new Uint8Array(128), tileElevation: new Uint8Array(128), tileCost: new Uint8Array(128),
  positionBase: UD, mapBase: 0xedf8, slotCounts: [180, 160], maxX: 69, maxY: 47, twoWay: true,
  stepMajor: new Uint8Array(129), stepMinor: new Uint8Array(129), arcMasks: new Uint8Array(8),
};

/** A state with every slot off the map but three, two of them in (10, 12). */
function board(): StateBlock {
  const s = new StateBlock();
  for (let i = 0; i < 340; i++) { s.poke(UD + i * 4, 0xff); s.poke(UD + i * 4 + 1, 0xff); }
  drawf.placeUnit(s, tables, Side.Highlord, 3, 10, 12);
  drawf.placeUnit(s, tables, Side.Whitestone, 7, 10, 12);
  drawf.placeUnit(s, tables, Side.Whitestone, 8, 11, 12);
  return s;
}

describe('the foundations', () => {
  it('has no switch left', () => {
    expect('useFoundations' in foundations).toBe(false);
    expect('parseFoundations' in foundations).toBe(false);
    expect('DEFAULT_NEW_FOUNDATIONS' in foundations).toBe(false);
  });

  it("forward DRAW.F's routines to the rules code", () => {
    const s = board();
    expect(unitsInSquare(s, tables, 10, 12)).toEqual(drawf.unitsInSquare(s, tables, 10, 12));
    expect(unitsInSquare(s, tables, 10, 12)).toHaveLength(2);
    expect(unitsInSquare(s, tables, 11, 12)).toEqual(drawf.unitsInSquare(s, tables, 11, 12));
  });

  it('build the screen, the pictures and the start from the rules code', () => {
    const screen = makeScreen(new StateBlock());
    expect(screen.map).toBeDefined();
    expect(makeAnimation(screen)).toBeDefined();
    // (HELLO's files, zeros: boot only copies them into memory.)
    const booted = boot(() => new Uint8Array(16));
    expect(booted.state).toBeInstanceOf(StateBlock);
    expect(booted.screen.map).toBeDefined();
  });

  it("forward the loader's recall: the file into the state block", () => {
    const s = new StateBlock();
    const data = new Uint8Array([1, 2, 3]);
    recall(s, data, 0xd000);
    expect(s.peek(0xd000)).toBe(1);
    expect(s.peek(0xd001)).toBe(2);
    expect(typeof loader.enterModule).toBe('function');
  });
});
