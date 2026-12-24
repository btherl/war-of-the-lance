#!/usr/bin/env node
// Runs the AI diagnosis study (src/studies/ai-diagnosis.test.ts) with its games side by
// side: each game (a strategy and a seed) is its own study process, up to 10 at once, and
// their output is put back together in order.
//
//   AI_MODES=v9,v8 AI_SEEDS=1-24 node tools/study.mjs [out.txt]
//
// The games are keyed (COMPARE=1, GameOptions.comparison) unless COMPARE=0: strategies are
// compared only on keyed games, and a keyed game and an unkeyed one on the same seed are
// different games. The study's other options (FIXES, WATCH, TRACK, FLEETS, RECORDS...)
// pass through. AI_SEEDS takes ranges (1-24) as well as lists; JOBS sets how many games run
// at once (default 10, or the cores less two if fewer: never the whole computer). The output
// goes to out.txt (default local/study-<time>.txt), after a SETTINGS line (keyed, fixes, the
// commit, whether src/ had changes), and, one line a game as they finish, to the terminal.
// Compare two runs with tools/study-compare.mjs, which warns when their settings differ.
//
// The games run at low priority (Windows "Low", nice 19), so the computer stays usable while
// they run; PRIORITY=below (Windows "Below normal", nice 10) or PRIORITY=normal for faster runs.

import { execSync, spawn } from 'node:child_process';
import { availableParallelism, constants, setPriority } from 'node:os';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const seeds = (process.env.AI_SEEDS ?? '1,2,3').split(',').flatMap((p) => {
  const [a, b] = p.split('-').map(Number);
  return b === undefined ? [a] : Array.from({ length: b - a + 1 }, (_, i) => a + i);
});
const modes = (process.env.AI_MODES ?? 'passive,v2').split(',');
const jobs = Number(process.env.JOBS ?? Math.max(1, Math.min(10, availableParallelism() - 2)));
const priority = { low: constants.priority.PRIORITY_LOW, below: constants.priority.PRIORITY_BELOW_NORMAL,
  normal: constants.priority.PRIORITY_NORMAL }[process.env.PRIORITY ?? 'low'];
if (priority === undefined) throw new Error(`PRIORITY=${process.env.PRIORITY}: low, below or normal`);
// (This process's priority, which the games and their workers inherit; each game's is set too.)
const lower = (pid) => { try { setPriority(pid, priority); } catch (e) { console.log(`(priority not set: ${e.message})`); } };
lower(0);
const keyed = process.env.COMPARE !== '0';
const env = { ...process.env, STUDY: '1' };
if (keyed) env.COMPARE = '1'; else delete env.COMPARE;
const git = (cmd) => { try { return execSync(`git ${cmd}`, { encoding: 'utf8' }).trim(); } catch { return '?'; } };
const settings = `SETTINGS keyed=${keyed ? 1 : 0} fixes=${process.env.FIXES ?? 'legacy'} commit=${git('rev-parse --short HEAD')}`
  + `${git('status --porcelain -- src') ? '+changes' : ''}`;
const out = process.argv[2] ?? `local/study-${new Date().toISOString().replace(/[:.]/g, '-')}.txt`;

// vitest's own lines, around the study's.
const FRAME = /^\s*(RUN\s|✓|×|↓|Test Files|Tests\s|Start at|Duration|stdout \||stderr \|)|^\s*$/;

const games = modes.flatMap((mode) => seeds.map((seed) => ({ mode, seed })));
const results = new Array(games.length);
let next = 0, failed = 0;
const started = Date.now();

function run(i) {
  const { mode, seed } = games[i];
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', 'src/studies/ai-diagnosis', '--silent=false'], {
      env: { ...env, AI_MODES: mode, AI_SEEDS: String(seed) },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    lower(child.pid);
    let text = '';
    child.stdout.on('data', (d) => { text += d; });
    child.stderr.on('data', (d) => { text += d; });
    child.on('close', (code) => {
      const lines = text.split(/\r?\n/).filter((l) => !FRAME.test(l));
      results[i] = lines.join('\n');
      const diag = lines.find((l) => l.startsWith('DIAG')) ?? `NO RESULT ${mode} seed ${seed} (exit ${code})`;
      if (code !== 0 || !diag.startsWith('DIAG')) failed++;
      const secs = Math.round((Date.now() - started) / 1000);
      console.log(`[${secs}s] ${diag.slice(0, 160)}`);
      resolve();
    });
  });
}

async function worker() {
  while (next < games.length) await run(next++);
}

console.log(`${games.length} games, ${Math.min(jobs, games.length)} at a time; ${settings}`);
await Promise.all(Array.from({ length: Math.min(jobs, games.length) }, worker));
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `${settings}\n${results.join('\n')}\n`);
console.log(`done in ${Math.round((Date.now() - started) / 1000)}s: ${out}${failed ? ` (${failed} failed)` : ''}`);
process.exitCode = failed ? 1 : 0;
