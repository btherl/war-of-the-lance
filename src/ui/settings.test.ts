import { describe, expect, it } from 'vitest';
import { CPU_HZ, gameFixes, lingerMillis, OPTIONS, pauseMillis, pendingFixes, pendingPlayers, recordFixes, Settings, useFixes } from './settings';

describe('the options', () => {
  // (No localStorage here: the defaults, and changes are not kept.)
  it('start at their defaults', () => {
    const s = new Settings();
    expect(s.get('speed')).toBe('2');
    expect(s.get('fastObjectives')).toBe(true);
    expect(s.get('whitestoneComputer')).toBe(true);
  });

  it('pauses last as on the //e, divided by the speed', () => {
    const s = new Settings();
    s.set('speed', '1');
    expect(pauseMillis(s, CPU_HZ)).toBeCloseTo(1000);
    s.set('speed', '3');
    expect(pauseMillis(s, CPU_HZ)).toBeCloseTo(333.33);
    s.set('speed', '0');
    expect(pauseMillis(s, CPU_HZ)).toBe(0);
  });

  it('8×, and the computer-against-computer delays: news 5 s, score 10 s, battle results 5 s, quests 2 s', () => {
    const s = new Settings();
    s.set('speed', '8');
    expect(pauseMillis(s, CPU_HZ)).toBeCloseTo(125);
    expect((['news', 'score', 'battle', 'quests'] as const).map((k) => lingerMillis(s, k))).toEqual([5000, 10000, 5000, 2000]);
    s.set('watchScore', '0');
    expect(lingerMillis(s, 'score')).toBe(0);
    for (const id of ['watchNews', 'watchScore', 'watchBattle', 'watchQuests']) {
      const o = OPTIONS.find((x) => x.id === id)!;
      expect(o.kind === 'choice' && o.choices.map((c) => c.value)).toEqual(['0', '1', '2', '5', '10']);
    }
  });

  it('Fast Highlord objectives: 2 seconds whatever the speed, for that pause only', () => {
    const s = new Settings();
    s.set('fastObjectives', false);
    s.set('speed', '1');
    expect(pauseMillis(s, 39_000_000, 'highlordObjectives')).toBeCloseTo(38_217, 0);
    s.set('fastObjectives', true);
    for (const speed of ['1', '2', '3', '4', '0']) {
      s.set('speed', speed);
      expect(pauseMillis(s, 39_000_000, 'highlordObjectives')).toBe(2000);
    }
    s.set('speed', '1');
    expect(pauseMillis(s, CPU_HZ)).toBeCloseTo(1000);
  });

  it('the bug fixes: both groups on to start with, and a game takes them as they are when it starts', () => {
    const s = new Settings();
    expect(gameFixes(s)).toEqual({ core: true, rules: true });
    s.set('coreFixes', false);
    expect(gameFixes(s)).toEqual({ core: false, rules: true });
    s.set('rulesFixes', false);
    expect(gameFixes(s)).toEqual({ core: false, rules: false });
  });

  it('the bug fixes say what they do, what off means, and when they take effect', () => {
    const help = (id: string) => (OPTIONS.find((o) => o.id === id) as { help: string }).help;
    expect(help('coreFixes')).toBe('Bugs where the original game read the wrong memory.  Some of these are random memory reads, others read the wrong unit id.  '
      + 'Recommended to leave on.  Takes effect from the next game start.');
    expect(help('rulesFixes')).toBe('Incorrect implementations of the rules, such as strong defenders retreating, while weak defenders stand and fight.  '
      + "Recommended to leave on, unless you're nostalgic for the original weird behaviour.  Takes effect from the next game start.");
  });

  it('pending: the groups whose setting differs from the game on screen', () => {
    const s = new Settings();
    expect(pendingFixes(s, { core: true, rules: true })).toEqual([]);
    s.set('rulesFixes', false);
    expect(pendingFixes(s, { core: true, rules: true })).toEqual(['rules']);
    expect(pendingFixes(s, { core: false, rules: false })).toEqual(['core']);
  });

  it('the Whitestone option waits for the next game', () => {
    const s = new Settings();
    s.set('whitestoneComputer', false);
    expect(pendingPlayers(s, false)).toBe(false);
    s.set('whitestoneComputer', true);
    // A game running without it: the change waits; a game started now has it.
    expect(pendingPlayers(s, false)).toBe(true);
    expect(pendingPlayers(s, true)).toBe(false);
    s.set('whitestoneComputer', false);
    expect(pendingPlayers(s, false)).toBe(false);
  });

  it("a record's fixes become the options: its own, or the legacy games' (core on, rules off)", () => {
    const s = new Settings();
    useFixes(s, recordFixes({ fixes: { core: false, rules: true } }));
    expect(gameFixes(s)).toEqual({ core: false, rules: true });
    useFixes(s, recordFixes({}));
    expect(gameFixes(s)).toEqual({ core: true, rules: false });
  });
});
