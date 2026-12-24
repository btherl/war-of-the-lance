#!/usr/bin/env node
// Compares two runs of the AI diagnosis study (tools/study.mjs), game by game on the seeds
// both played: the mean difference of the second over the first, with its standard error,
// for the score and its two parts, and each seed's scores.
//
//   node tools/study-compare.mjs base.txt variant.txt [modeA] [modeB]
//
// With modeA and modeB, both runs can be the same file (two strategies played together).
// It warns when the runs' SETTINGS lines (from tools/study.mjs) differ in keyed or fixes, or
// when a run has none (older runs: their settings are unknown), since then the same seed is
// a different game in each.

import { readFileSync } from 'node:fs';

const [fileA, fileB, modeA, modeB] = process.argv.slice(2);
if (!fileA || !fileB) {
  console.error('usage: node tools/study-compare.mjs base.txt variant.txt [modeA] [modeB]');
  process.exit(2);
}
const read = (file, mode) => new Map([...readFileSync(file, 'utf8').matchAll(/DIAG (\S+) seed (\d+): score (-?\d+) = nations (-?\d+) \+ losses (-?\d+); turn (\d+), ([^(\n]+)/g)]
  .filter((m) => !mode || m[1] === mode)
  .map((m) => [+m[2], { score: +m[3], nations: +m[4], losses: +m[5], turn: +m[6], result: m[7].trim() }]));
const a = read(fileA, modeA), b = read(fileB, modeB);
const settings = (file) => /^SETTINGS (.*)$/m.exec(readFileSync(file, 'utf8'))?.[1];
const games = (line) => line?.replace(/ commit=\S+/, '');
const [setA, setB] = [settings(fileA), settings(fileB)];
if (!setA || !setB) console.log(`WARNING: settings unknown for ${[!setA && fileA, !setB && fileB].filter(Boolean).join(' and ')} (run before SETTINGS lines): check both used the same COMPARE and FIXES`);
else if (games(setA) !== games(setB)) console.log(`WARNING: different settings, so different games: ${setA} | ${setB}`);
else if (fileA !== fileB && setA !== setB) console.log(`(different code: ${setA} | ${setB})`);
const both = [...a.keys()].filter((s) => b.has(s)).sort((x, y) => x - y);
const stat = (k) => {
  const d = both.map((s) => b.get(s)[k] - a.get(s)[k]);
  const m = d.reduce((x, y) => x + y, 0) / d.length;
  const se = d.length > 1 ? Math.sqrt(d.reduce((x, y) => x + (y - m) ** 2, 0) / (d.length - 1) / d.length) : NaN;
  return `${k} ${m >= 0 ? '+' : ''}${Math.round(m)} ± ${Math.round(se)}`;
};
console.log(`${both.length} seeds: ${['score', 'nations', 'losses'].map(stat).join('; ')}`);
const better = both.filter((s) => b.get(s).score > a.get(s).score).length;
console.log(`better in ${better} of ${both.length}`);
for (const s of both) {
  const stuck = [a.get(s), b.get(s)].some((r) => r.result.startsWith('STUCK')) ? ' STUCK' : '';
  console.log(`seed ${s}: ${a.get(s).score} -> ${b.get(s).score}${stuck}`);
}
