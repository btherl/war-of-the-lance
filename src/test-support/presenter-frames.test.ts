// The presenter's frames against the original's, with the computer flag set (UN+21 = 1;
// computer-whitestone.ts): for the six rules that show the computer Whitestone's turn as the
// original shows a computer side, each frame the presenter draws is read back as text
// (hiresText) and compared with the frame the original showed in the same state.
// The presenter is given the original's main memory and state block at the frame and draws as
// the stage does. K with no units has no frame in the run (K had units to show); its box is the
// original's computer K box and the line is the one the doc names.

import { describe, expect, it } from 'vitest';
import type { KeyWait, ScreenApi } from '../engine/api';
import { makeScreen } from '../engine/foundations';
import { Module } from '../engine/rules/context';
import { StateBlock, UN } from '../engine/state/block';
import { Presenter } from '../rules/computer/presenter';
import { computerWhitestoneRun } from './computer-whitestone';
import { hiresText } from './hires-text';
import { haveOriginalGame } from './original-game';

const run = haveOriginalGame('defendingResults') ? computerWhitestoneRun() : undefined;

/** A presenter on the original's state at `key`, begun on the original's frame `key`. */
function presenterAt(key: string) {
  const snap = run!.snapshots.get(key)!;
  const state = new StateBlock(snap.state.slice());
  const screen = makeScreen(state);
  const p = new Presenter(state, () => ({}) as never, screen);
  p.begin(snap.ram.slice(0x2000, 0x4000), snap.ram);
  const real = (k: string) => ({ ram: run!.snapshots.get(k)!.ram }) as unknown as ScreenApi;
  const text = () => hiresText(screen.hires(), state);
  return { p, state, screen, real, text };
}

/** The keys of the original's frames in `module` whose text satisfies `has`, in order. */
const framesOf = (module: string, has: (rows: string[]) => boolean) =>
  [...run!.hires.entries()].filter(([k, v]) => k.startsWith(`${module} `) && has(v)).map(([k]) => k);
const next = (key: string) => `${key[0]} ${Number(key.slice(2)) + 1}`;

describe.skipIf(!run)('the presenter\'s frames against the original playing a computer side', () => {
  it('(d) a hero\'s result: the menu with its first item highlighted over the result, as the original shows it', () => {
    const menus = framesOf('W', (r) => /^d (rest|escape)  [A-Z ]+  [A-Z]+ +e$/.test(r[17] ?? ''));
    const pairs = menus.filter((k) => /!!/.test(run!.hires.get(next(k))![19] ?? '') && /!!/.test(run!.hires.get(next(k))![19] ?? ''));
    expect(pairs.length).toBeGreaterThanOrEqual(2);
    for (const m of pairs) {
      const r = next(m);
      const first = run!.hires.get(m)![17]!.includes('rest') ? ['REST', 'SEEK AID', 'REJOIN'] : ['ESCAPE', 'STAY', 'RESCUE'];
      const { p, text, real } = presenterAt(m);
      const wait: KeyWait = { kind: 'menu', title: 'HERO', options: first, selected: 0 };
      p.module(Module.Quests, wait, real(m));
      expect(text(), `the menu ${m}`).toEqual(run!.hires.get(m));
      p.result(real(r));
      expect(text(), `the result ${r}`).toEqual(run!.hires.get(r));
    }
  });

  it('(e) the replacements: the side\'s REPLACEMENT PHASE alone, no running total and no PRESS line', () => {
    const keys = framesOf('A', (r) => /replacement█phase/.test(r[20] ?? ''));
    expect(keys.length).toBeGreaterThanOrEqual(2); // (the Highlord's and Whitestone's)
    for (const k of keys) {
      const { p, text, real } = presenterAt(k);
      p.module(Module.Reinforcements, { kind: 'space', screen: 'replacements' }, real(k));
      expect(text(), k).toEqual(run!.hires.get(k));
    }
  });

  it('(c), (f) K\'s screen is the original\'s computer K box, and with no units the line goes above it', () => {
    const k = framesOf('K', (r) => r.some((l) => /SUBVERSION PHASE/.test(l)))[0]!;
    const { p, text, state, screen, real } = presenterAt(k);
    const cycles = p.module(Module.Subversion, { kind: 'menu', title: 'SUBVERSION', options: [], selected: 0 }, real(k));
    expect(text()).toEqual(run!.hires.get(k));
    expect(cycles).toBe((3000 + 500 * state.peek(UN + 30)) * 677); // (K's `delay`, as the original's computer K makes it)
    // With no units: the same box and the NO UNITS AVAILABLE!! line, in inverse, held twice.
    const frames: number[] = [];
    screen.onDelay = (c) => frames.push(c);
    p.noUnits();
    expect(frames).toEqual([cycles, cycles]);
    const rows = text();
    const orig = run!.hires.get(k)!;
    const differing = rows.map((r, i) => (r === orig[i] ? -1 : i)).filter((i) => i >= 0);
    expect(differing.length).toBe(1);
    expect(rows[differing[0]!]).toContain('no█units█available!!');
  });
});
