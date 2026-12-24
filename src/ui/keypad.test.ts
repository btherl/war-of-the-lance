import { describe, expect, it } from 'vitest';
import { KEY, keypadFor } from './keypad';

const menu = { kind: 'menu', title: 'OPTIONS', options: ['A', 'B'], selected: 0 } as const;

describe('the on-screen keypad', () => {
  it('a menu: the four-way pad and CHOOSE', () => {
    expect(keypadFor(menu, 'human', false, false)).toEqual({ kind: 'pad', pad: 'four', live: 'all', action: { label: 'CHOOSE', key: KEY.space } });
  });

  it('a menu in the movement phase: the eight-way pad, the straight directions live', () => {
    expect(keypadFor(menu, 'human', false, true)).toEqual({ kind: 'pad', pad: 'eight', live: 'straight', action: { label: 'CHOOSE', key: KEY.space } });
  });

  it('every map cursor gets all eight directions, in any phase', () => {
    const cursor = { kind: 'cursor', prompt: 'MOVE CURSOR', x: 1, y: 1 } as const;
    expect(keypadFor(cursor, 'human', false, false)).toEqual({ kind: 'pad', pad: 'eight', live: 'all', action: { label: 'SELECT', key: KEY.space } });
    expect(keypadFor(cursor, 'human', false, true)).toEqual({ kind: 'pad', pad: 'eight', live: 'all', action: { label: 'SELECT', key: KEY.space } });
  });

  it('a unit moving: the eight-way pad and END MOVE', () => {
    expect(keypadFor({ kind: 'direction', x: 1, y: 1 }, 'human', false, true))
      .toEqual({ kind: 'pad', pad: 'eight', live: 'all', action: { label: 'END MOVE', key: KEY.space } });
  });

  it("the eight directions are the original's letters round K, clockwise from north", () => {
    expect(KEY.eight.map((c) => String.fromCharCode(c)).join('')).toBe('IOK,MNJU');
  });

  it('press space: the pad stays, greyed, and CONTINUE takes the same place', () => {
    expect(keypadFor({ kind: 'space', screen: 'news' }, 'human', false, false))
      .toEqual({ kind: 'pad', pad: 'four', live: 'none', action: { label: 'CONTINUE', key: KEY.space } });
    expect(keypadFor({ kind: 'key', screen: 'catalog' }, 'human', false, true))
      .toEqual({ kind: 'pad', pad: 'eight', live: 'none', action: { label: 'CONTINUE', key: KEY.space } });
  });

  it('GAME OVER at the last turn, where C plays on: a C key alone', () => {
    expect(keypadFor({ kind: 'space', screen: 'game over', playOn: true }, 'human', true, false))
      .toEqual({ kind: 'digits', actions: [{ label: 'C · PLAY ON', key: 67 }] });
  });

  it("the accelerator menu's Press 1 to 4: four number keys in place of the pad", () => {
    const k = keypadFor({ kind: 'key', screen: 'accelerator', prompt: 'Press 1 to 4' }, 'human', false, false);
    expect(k).toEqual({ kind: 'digits', actions: [49, 50, 51, 52].map((key, i) => ({ label: String(i + 1), key })) });
  });

  it("typing a line: the device's own keyboard, and RETURN", () => {
    expect(keypadFor({ kind: 'text', prompt: 'NAME', typed: '' }, 'human', false, false))
      .toEqual({ kind: 'typing', action: { label: 'RETURN', key: KEY.return } });
  });

  it("the computer's wait: the pad greyed and a note; with no human at all, space pauses", () => {
    expect(keypadFor(menu, 'ai', false, true)).toEqual({ kind: 'pad', pad: 'eight', live: 'none', note: 'The computer is playing.' });
    expect(keypadFor(menu, 'auto', true, false)).toEqual({ kind: 'pad', pad: 'four', live: 'none', action: { label: 'PAUSE / GO ON', key: KEY.space } });
  });
});
