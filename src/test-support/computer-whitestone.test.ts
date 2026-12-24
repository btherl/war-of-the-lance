// Checks the reference for the computer Whitestone in the browser game: the original
// game, with Whitestone's computer flag set, plays Whitestone's turn with its own code.

import { describe, expect, it } from 'vitest';
import { computerWhitestoneFrames, computerWhitestoneRun } from './computer-whitestone';
import { haveOriginalGame } from './original-game';

describe.skipIf(!haveOriginalGame('defendingResults'))('the original playing a computer Whitestone', () => {
  it('the original plays a computer Whitestone turn through, B and C included', () => {
    const frames = computerWhitestoneFrames();
    expect(frames).toBeDefined();
    const keys = [...frames!.keys()];
    const text = (letter: string) => keys.filter((k) => k.startsWith(`${letter} `)).map((k) => frames!.get(k)!.join('\n')).join('\n');
    expect(keys.some((k) => k.startsWith('B '))).toBe(true);
    expect(text('B')).toContain('SETTING OBJECTIVES');
    expect(text('C')).toContain('MOVING');
    const run = computerWhitestoneRun()!;
    expect(run.bSides).toContain(1); // B ran for Whitestone
    expect(run.endedWaiting).toBe(false); // the turn ended without waiting for a key
  });
});
