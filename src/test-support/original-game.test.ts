// Checks the headless original itself: the computer Highlord's turn, played from the
// save states, must end in exactly the state of the later save (the AI's turn has no
// keypresses, so it is deterministic).

import { describe, expect, it } from 'vitest';
import { haveOriginalGame, originalGame } from './original-game';

const have = haveOriginalGame('highlordObjectives') && haveOriginalGame('highlordMoving') && haveOriginalGame('defending');

describe.skipIf(!have)('the headless original', () => {
  const expected = originalGame('defending').state();
  for (const save of ['highlordObjectives', 'highlordMoving'] as const) {
    it(`plays the computer Highlord's turn from ${save} to the Silvanesti battle`, () => {
      const game = originalGame(save);
      expect(game.screen().join('\n')).toContain('WHITESTONE ORDERS'.toLowerCase().replace(' ', '_'));
      expect(game.state().bytes).toEqual(expected.bytes);
    });
  }
});
