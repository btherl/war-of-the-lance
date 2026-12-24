import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
// @ts-expect-error -- plain JavaScript tool module
import { testsReachingMissing } from './tools/missing-imports.mjs';

// Two runs:
// - `npm test`: the quick tests, a few minutes. It leaves out the files that check the
//   engine against the original game run in the emulator (or against the ROM), and the
//   slow tests marked with `quickRun` (test-support/slow.ts: whole games, long fuzz runs).
// - `npm run test:all` (`vitest run --mode all`, at low priority: tools/test-all.mjs):
//   everything, before a push or after touching a module.
// A file named on the command line (`npx vitest run src/rewrite/naval.original.test.ts`) runs
// in full either way.

/** The files that run the original game (or its ROM) to compare with, and a few slow engine-only
 *  checks kept with them (`cargo-slot.test.ts`, 21 turns of a fixture). */
const ORIGINAL = [
  'src/engine/rules/**',
  'src/engine/applesoft/**',
  'src/engine/game.test.ts',
  'src/engine/playthrough.test.ts',
  'src/engine/engine-alone.test.ts',
  'src/engine/game-record.test.ts',
  'src/test-support/**',
  'src/rewrite/title.original.test.ts',
  'src/rewrite/drawf.original.test.ts',
  'src/rewrite/screen.original.test.ts',
  'src/rewrite/map-display.original.test.ts',
  'src/rewrite/pictures.original.test.ts',
  'src/rewrite/start.original.test.ts',
  'src/rewrite/opening.original.test.ts',
  'src/rewrite/save.original.test.ts',
  'src/rewrite/messages.original.test.ts',
  'src/rewrite/turn-start.original.test.ts',
  'src/rewrite/status.original.test.ts',
  'src/rewrite/combat.original.test.ts',
  'src/rewrite/combat-fuzz.original.test.ts',
  'src/rewrite/prompt-side.original.test.ts',
  'src/rewrite/naval.original.test.ts',
  'src/rewrite/combat-model.original.test.ts',
  'src/rewrite/movement-phase.original.test.ts',
  'src/rewrite/movement-steps.original.test.ts',
  'src/rewrite/quests.original.test.ts',
  'src/rewrite/reinforcements.original.test.ts',
  'src/rewrite/subversion.original.test.ts',
  'src/rewrite/diplomacy.original.test.ts',
  'src/rewrite/highlord.original.test.ts',
  'src/rewrite/cargo-slot.test.ts',
];

/**
 * A folder marked by local/clean-room.json (a checkout without some files) leaves out the tests
 * that reach a missing file: they can't load.
 */
const ROOT = fileURLToPath(new URL('.', import.meta.url));
const MISSING: string[] = existsSync(`${ROOT}local/clean-room.json`) ? testsReachingMissing(ROOT) : [];

export default defineConfig(({ mode }) => {
  const named = process.argv.slice(2).some((a) => !a.startsWith('-') && /[/\\]|\.test\.ts$/.test(a));
  const all = mode === 'all' || named;
  return {
    test: {
      include: ['src/**/*.test.ts'],
      // At most 10 test files at once, so the computer is never run flat out.
      maxWorkers: 10,
      exclude: [...(all ? [] : ORIGINAL), ...MISSING],
      env: all ? { ALL_TESTS: '1' } : {},
      // The tests that run original 6502 code do so for many cases, and side by side
      // they slow each other down.
      testTimeout: all ? 600_000 : 120_000,
      hookTimeout: all ? 600_000 : 120_000, // (combat-fuzz's beforeAll starts the original game)
    },
  };
});
