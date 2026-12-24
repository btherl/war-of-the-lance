#!/usr/bin/env node
// `npm run test:all`: every test (`vitest run --mode all`, vitest.config.ts), then the tools'
// tests (`node --test tools/*.test.mjs`), at low priority (Windows "Low", nice 19), so the
// computer stays usable while it runs. The tests' processes inherit the priority. Other arguments pass through to vitest,
// and then the tools' tests are left out (`npm run test:all -- src/x.test.ts` runs that file alone). Otherwise the tools' tests run
// even when vitest fails, and the run fails if either does.

import { spawn } from 'node:child_process';
import { constants, setPriority } from 'node:os';

try { setPriority(0, constants.priority.PRIORITY_LOW); } catch (e) { console.log(`(priority not set: ${e.message})`); }

/** Runs node with `args`, its output shown; its exit code. */
const run = (args) => new Promise((done) => {
  const child = spawn(process.execPath, args, { stdio: 'inherit' });
  child.on('close', (code) => done(code ?? 1));
});

const vitest = await run(['node_modules/vitest/vitest.mjs', 'run', '--mode', 'all', ...process.argv.slice(2)]);
const tools = process.argv.length > 2 ? 0 : await run(['--test', 'tools/*.test.mjs']);
if (vitest !== 0) console.log(`vitest failed (exit ${vitest})`);
if (tools !== 0) console.log(`the tools' tests failed (exit ${tools})`);
process.exit(vitest || tools);
