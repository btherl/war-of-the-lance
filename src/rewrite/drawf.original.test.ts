// Checks DRAW.F's map routines against the original DRAW.F code, run in a 6502 emulator on
// real game states. The routines come through the foundations switch (src/engine/
// foundations.ts), which picks the rules code (src/rules/map/routines.ts). Needs the original disks (local.config.json); skipped without them.

import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { loadOriginalDisks } from '../test-support/originals';
import type { SearchParams } from '../engine/api';
import { StateBlock, STATE_BASE } from '../engine/state/block';
import { DEFAULT_OPTIONS } from '../engine/new-game-options';
import { Side } from '../engine/state/units';
import {
  loadMapTables, moveOneSquare, newGame, placeUnit, removeUnit, searchReaches, searchUnits, unitsInSquare, zoneOfControl,
} from '../engine/foundations';
// @ts-expect-error -- plain JavaScript tool module
import { Cpu6502 } from '../../tools/cpu6502.mjs';

const disks = loadOriginalDisks();

// A deterministic pseudo-random sequence for choosing test cases.
function prng(seed: number) {
  let s = seed;
  return (n: number) => {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    return (s >>> 8) % n;
  };
}

describe.skipIf(!disks)('DRAW.F map helpers match the original', () => {
  const wlInit = disks!.scenario.file('WL.INIT');
  const drawF = disks!.scenario.file('DRAW.F');
  const tables = loadMapTables(wlInit, drawF);
  const states: StateBlock[] = [
    newGame(disks!, DEFAULT_OPTIONS, () => 0.5),
    newGame(disks!, { ...DEFAULT_OPTIONS, scenario: false }, () => 0.5),
  ];
  // The AppleWin save state (a scenario game in progress), if present.
  const config = fs.existsSync('local.config.json') ? JSON.parse(fs.readFileSync('local.config.json', 'utf8')) : {};
  const aws = `${config.originalsDir}/Warlance_Earlier_Game_Whitestone_Moving.aws.yaml`;
  if (fs.existsSync(aws)) {
    // Built like tools/state.mjs: bank 1 $D000 is stored at $C000 of the image.
    const text = fs.readFileSync(aws, 'utf8');
    const main = new Uint8Array(0x10000);
    let inMain = false;
    for (const line of text.split(/\r?\n/)) {
      if (/^\s*Main Memory:\s*$/.test(line)) { inMain = true; continue; }
      const m = inMain && line.match(/^\s*([0-9A-F]{4}):\s*([0-9A-F]+)\s*$/);
      if (m) { main.set(Buffer.from(m[2]!, 'hex'), parseInt(m[1]!, 16)); continue; }
      if (inMain && line.trim()) inMain = false;
    }
    const block = new StateBlock();
    block.bytes.set(main.subarray(0xc000, 0xd000), 0);
    block.bytes.set(main.subarray(0xe000, 0x10000), 0x1000);
    states.push(block);
  }

  function machine(state: StateBlock) {
    const mem = new Uint8Array(0x10000);
    mem.set(wlInit, 0x0b00);
    mem.set(drawF, 0x0d80);
    mem.set(state.bytes, STATE_BASE);
    mem[0x0318] = 0xff; // window origin off-screen: no drawing
    mem[0x0319] = 0xff;
    const cpu = new Cpu6502(mem);
    return {
      mem,
      call(addr: number) { cpu.sp = 0xff; cpu.call(addr); },
      state: () => new StateBlock(mem.subarray(STATE_BASE, STATE_BASE + 0x3000)),
    };
  }

  it('lists the units in a square', () => {
    const r = prng(1);
    for (const state of states) {
      const m = machine(state);
      for (let n = 0; n < 300; n++) {
        const x = r(70), y = r(48);
        m.mem[0x08] = x; m.mem[0x09] = y;
        m.call(0x11de);
        const expected = [];
        for (let i = 0; m.mem[0x0800 + i] !== 0xff; i++) expected.push({ side: m.mem[0x0800 + i], slot: m.mem[0x0880 + i] });
        expect(unitsInSquare(state, tables, x, y), `(${x},${y})`).toEqual(expected);
      }
    }
  });

  it('tests zones of control', () => {
    const r = prng(2);
    for (const state of states) {
      const m = machine(state);
      for (let n = 0; n < 600; n++) {
        const x = r(70), y = r(48), side = r(2) as Side;
        m.mem[0x08] = x; m.mem[0x09] = y; m.mem[0x0320] = side;
        m.call(0x1baf);
        const z = zoneOfControl(state, tables, side, x, y);
        const got = [...z.directions, z.orthogonal, z.diagonal, z.total];
        expect(got, `(${x},${y}) side ${side}`).toEqual(Array.from(m.mem.subarray(0x0800, 0x080b)));
      }
    }
  });

  it('searches for units within range and line of sight', () => {
    const r = prng(3);
    for (const state of states) {
      for (let n = 0; n < 400; n++) {
        const m = machine(state);
        const originSide = r(2) as Side;
        const p: SearchParams = {
          originSlot: r(3) === 0 ? 255 : r(40),
          originSide,
          targetSide: r(3) === 0 ? originSide : ((originSide ^ 1) as Side),
          x: r(70),
          y: r(48),
          budget: [4, 99, 255][r(3)]!,
          facing: r(8),
          arcTest: [128, 0, 1][r(3)]!,
          range: 2 + r(12),
          defaultHeight: 5,
          stopAtFirst: r(4) === 0 ? 0x80 : 0,
        };
        // The origin must be on the map when it's a slot.
        if (p.originSlot !== 255 && state.peek(0xe7b8 + (p.originSlot + originSide * 180) * 4) === 0xff) continue;
        const mem = m.mem;
        mem[0x032d] = p.originSlot; mem[0x032f] = p.originSide; mem[0x0330] = p.targetSide;
        mem[0x0331] = p.x; mem[0x0333] = p.y; mem[0x0337] = p.budget;
        mem[0x034a] = p.facing; mem[0x034b] = p.arcTest; mem[0x034e] = p.range;
        mem[0x0355] = p.defaultHeight; mem[0x036b] = p.stopAtFirst;
        m.call(0x15ec);
        const count = mem[0x0900]!;
        const expected = [];
        for (let i = 1; i <= count; i++) expected.push({ slot: mem[0x0900 + i], distance: mem[0x0980 + i] });
        expect(searchUnits(state, tables, p), JSON.stringify(p)).toEqual(expected);
      }
    }
  });

  it("searchReaches: the units module D's ITEM search finds (range 5, no arc test) are those it says it reaches", () => {
    const r = prng(5);
    for (const state of states) {
      for (let n = 0; n < 200; n++) {
        const side = r(2) as Side;
        const p: SearchParams = { originSlot: 255, originSide: (side ^ 1) as Side, targetSide: side, x: r(70), y: r(48), budget: 99,
          facing: 0, arcTest: 128, range: 5, defaultHeight: 5, stopAtFirst: 0 };
        const found = new Set(searchUnits(state, tables, p).map((h) => h.slot));
        for (let slot = 0; slot < tables.slotCounts[side]; slot++) {
          const a = 0xe7b8 + (slot + side * 180) * 4;
          if (state.peek(a) === 0xff || state.peek(a) > 69) continue;
          expect(searchReaches(tables, p.x, p.y, state.peek(a), state.peek(a + 1), 5), `(${p.x},${p.y}) to slot ${slot}`).toBe(found.has(slot));
        }
      }
    }
  });

  it('moves units one square like the original', () => {
    const r = prng(5);
    for (const state of states) {
      let tested = 0;
      for (let n = 0; n < 2000 && tested < 200; n++) {
        const side = r(2) as Side;
        const slot = r(side === 0 ? 180 : 160);
        if (state.peek(0xe7b8 + (slot + side * 180) * 4) === 0xff) continue; // on-map units only
        tested++;
        const m = machine(state);
        const ours = state.clone();
        const d = r(8);
        m.mem[0xeb] = slot; m.mem[0x0320] = side; m.mem[0x031f] = d; m.mem[0x0324] = 0;
        m.call(0x129f);
        const to = moveOneSquare(ours, tables, side, slot, d);
        expect(ours.bytes, `side ${side} slot ${slot} dir ${d}`).toEqual(m.state().bytes);
        expect(to).toEqual([m.mem[0x08], m.mem[0x09]]);
      }
    }
  });

  it('places and removes units like the original', () => {
    const r = prng(4);
    for (const state of states) {
      for (let n = 0; n < 200; n++) {
        const m = machine(state);
        const ours = state.clone();
        const side = r(2) as Side;
        const slot = r(side === 0 ? 180 : 160);
        m.mem[0xfb] = side; m.mem[0xeb] = slot;
        if (r(2) === 0) {
          const x = r(72), y = r(50);
          m.mem[0x08] = x; m.mem[0x09] = y;
          m.call(0x1161);
          placeUnit(ours, tables, side, slot, x, y);
        } else {
          m.call(0x1b67);
          removeUnit(ours, tables, side, slot);
        }
        expect(ours.bytes, `side ${side} slot ${slot}`).toEqual(m.state().bytes);
      }
    }
  });

  it("slot 255 of the Highlord's side is Whitestone's slot 75, as in the original", () => {
    // (Module C moves slot 255 when a fleet can't unload: docs/bugs.md.)
    const state = states[0]!.clone();
    if (state.peek(0xe7b8 + (75 + 180) * 4) > 69) placeUnit(state, tables, 1, 75, 20, 20);
    const was = [state.peek(0xe7b8 + (75 + 180) * 4), state.peek(0xe7b8 + (75 + 180) * 4 + 1)];
    let m = machine(state);
    const ours = state.clone();
    m.mem[0xfb] = 0; m.mem[0xeb] = 255;
    m.call(0x1b67);
    removeUnit(ours, tables, 0, 255);
    expect(ours.bytes).toEqual(m.state().bytes);
    expect(ours.peek(0xe7b8 + (75 + 180) * 4)).toBe(255);
    const [x, y] = [(was[0]! + 3) % 60, was[1]!];
    m = machine(ours);
    m.mem[0xfb] = 0; m.mem[0xeb] = 255; m.mem[0x08] = x; m.mem[0x09] = y;
    m.call(0x1161);
    placeUnit(ours, tables, 0, 255, x, y);
    expect(ours.bytes).toEqual(m.state().bytes);
    expect([ours.peek(0xe7b8 + (75 + 180) * 4), ours.peek(0xe7b8 + (75 + 180) * 4 + 1)]).toEqual([x, y]);
  });
});
