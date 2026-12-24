#!/usr/bin/env node
// The mutation tool: every candidate of a fixed set of operators on one source file, each run
// against the named tests.
//
//   node tools/mutate.mjs <source.ts> <out.txt> [--tests a.test.ts,b.test.ts] [--jobs N]
//                         [--timeout s] [--lines a-b]
//
// The operators, each candidate one change:
//   - compare: each comparison operator; < <= > >= to the boundary's other side (< to <=) and
//     to its negation (< to >=), === !== == != to their negation;
//   - arith: each binary + and - (and += -=) to the other;
//   - int: each integer literal, plus one and minus one (not in types, nor an object's keys);
//   - logic: each && and || to the other;
//   - return: each return of a boolean: true and false swapped, a comparison, a negation or
//     an && or || negated whole;
//   - delete: each statement in a block or a switch's case deleted (not declarations).
// --tests: the tests to run (default the source's own, <name>.test.ts beside it). --jobs: the
// candidates run at once, at most 10 (the default). --timeout: seconds before a candidate's
// whole process tree is killed (default 120). --lines a-b: only the candidates whose change
// starts in lines a to b (from 1).
//
// Each candidate runs vitest in a process of its own, at below-normal priority, on the named
// tests, with the source swapped for a copy holding the change (written beside it, so its own
// imports resolve, and removed afterwards, on any exit, and by the next run if a run was killed
// outright): a plugin in the run's vitest config, which is the project's own (vitest.config.ts,
// as `--mode all` gives it, with only the tests named) plus the plugin, resolves the source's path
// to the copy. A candidate that runs past the timeout is `timed out`, however many test files
// there are. Before the first candidate, the tests must pass unchanged, and must
// fail with a copy that throws as it loads (so the swap is known to work).
// out.txt begins with a header naming the source's hash and the tests, and gains one line per
// candidate as it ends: `caught`, `survived` or `timed out`, a tab, the candidate's id (its line
// and column, operator, and the text before and after), a tab, the source's line. A candidate
// already there is skipped, so a stopped run resumes; a run on a source whose hash isn't the
// header's is refused.

import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { constants, setPriority, tmpdir } from 'node:os';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseSync } from 'rolldown/utils';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const COMPARE = { '<': ['<=', '>='], '<=': ['<', '>'], '>': ['>=', '<='], '>=': ['>', '<'], '===': ['!=='], '!==': ['==='], '==': ['!='], '!=': ['=='] };
const ARITH = { '+': '-', '-': '+', '+=': '-=', '-=': '+=' };
const LOGIC = { '&&': '||', '||': '&&' };
/** The statements `delete` removes (declarations stay: without them the file can't load). */
const DELETABLE = new Set(['ExpressionStatement', 'ReturnStatement', 'IfStatement', 'ForStatement', 'ForOfStatement',
  'ForInStatement', 'WhileStatement', 'DoWhileStatement', 'BreakStatement', 'ContinueStatement', 'ThrowStatement',
  'SwitchStatement', 'BlockStatement', 'TryStatement', 'LabeledStatement']);
/** The TypeScript nodes that hold an expression (the others are types, left alone). */
const TS_EXPRESSIONS = new Set(['TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression', 'TSTypeAssertion', 'TSInstantiationExpression']);

/**
 * Where an operator written after `from` starts: past spaces, comments and closing brackets.
 * (The operator of a binary expression lies between its two sides.)
 */
function operatorAt(src, from, op) {
  let i = from;
  for (;;) {
    if (/\s|\)/.test(src[i] ?? '')) i++;
    else if (src.startsWith('//', i)) i = src.indexOf('\n', i);
    else if (src.startsWith('/*', i)) i = src.indexOf('*/', i) + 2;
    else break;
  }
  if (!src.startsWith(op, i)) throw new Error(`no ${op} at ${i}`);
  return i;
}

/** An integer literal plus `d`, written as the original was (hex stays hex), bracketed when negative. */
function shifted(raw, value, d) {
  const v = value + d;
  const text = /^0x/i.test(raw) ? `0x${Math.abs(v).toString(16)}` : String(Math.abs(v));
  return v < 0 ? `(-${text})` : text;
}

/**
 * Every candidate in `src` (a TypeScript source): `{ start, end, text, kind, from }`, the change
 * being `src`'s characters start to end replaced by `text`, in the order they appear.
 */
export function candidates(src, file = 'source.ts') {
  const { program, errors } = parseSync(file, src);
  if (errors.length) throw new Error(`${file}: ${errors[0].message}`);
  const out = [];
  const add = (start, end, text, kind) => out.push({ start, end, text, kind, from: src.slice(start, end) });
  const isBoolean = (e) => (e.type === 'BinaryExpression' && e.operator in COMPARE) || (e.type === 'LogicalExpression' && e.operator in LOGIC)
    || (e.type === 'UnaryExpression' && e.operator === '!');
  const visit = (node, parent, key) => {
    if (!node || typeof node.type !== 'string') return;
    if (node.type.startsWith('TS')) {
      if (TS_EXPRESSIONS.has(node.type)) visit(node.expression, node, 'expression');
      return;
    }
    switch (node.type) {
      case 'BinaryExpression': {
        const at = node.operator in COMPARE || node.operator in ARITH ? operatorAt(src, node.left.end, node.operator) : -1;
        if (node.operator in COMPARE) for (const to of COMPARE[node.operator]) add(at, at + node.operator.length, to, 'compare');
        if (node.operator in ARITH) add(at, at + node.operator.length, ARITH[node.operator], 'arith');
        break;
      }
      case 'AssignmentExpression':
        if (node.operator in ARITH) {
          const at = operatorAt(src, node.left.end, node.operator);
          add(at, at + node.operator.length, ARITH[node.operator], 'arith');
        }
        break;
      case 'LogicalExpression':
        if (node.operator in LOGIC) {
          const at = operatorAt(src, node.left.end, node.operator);
          add(at, at + 2, LOGIC[node.operator], 'logic');
        }
        break;
      case 'Literal': {
        const isKey = (parent?.type === 'Property' || parent?.type === 'PropertyDefinition' || parent?.type === 'MethodDefinition')
          && key === 'key' && !parent.computed;
        if (typeof node.value === 'number' && Number.isInteger(node.value) && !isKey && /^(0x[0-9a-f]+|\d+)$/i.test(node.raw)) {
          add(node.start, node.end, shifted(node.raw, node.value, 1), 'int');
          add(node.start, node.end, shifted(node.raw, node.value, -1), 'int');
        }
        break;
      }
      case 'ReturnStatement': {
        const a = node.argument;
        if (a?.type === 'Literal' && typeof a.value === 'boolean') add(a.start, a.end, String(!a.value), 'return');
        else if (a && isBoolean(a)) add(a.start, a.end, `!(${src.slice(a.start, a.end)})`, 'return');
        break;
      }
    }
    // (Statement lists: each statement deleted.)
    const lists = node.type === 'BlockStatement' || node.type === 'Program' || node.type === 'StaticBlock' ? [node.body]
      : node.type === 'SwitchCase' ? [node.consequent] : [];
    for (const list of lists) {
      for (const s of list) {
        if (DELETABLE.has(s.type) && !s.directive) add(s.start, s.end, ';', 'delete');
      }
    }
    for (const [k, v] of Object.entries(node)) {
      if (k === 'type' || k === 'start' || k === 'end') continue;
      if (Array.isArray(v)) for (const c of v) visit(c, node, k);
      else if (v && typeof v === 'object') visit(v, node, k);
    }
  };
  visit(program, undefined, undefined);
  return out.sort((a, b) => a.start - b.start || a.end - b.end || a.text.localeCompare(b.text));
}

/** A candidate's line and column (from 1) in `src`. */
function position(src, at) {
  const before = src.slice(0, at);
  const line = before.split('\n').length;
  return { line, col: at - before.lastIndexOf('\n') };
}

/** A candidate's id in out.txt: where, the operator, the text before and after (on one line). */
function idOf(src, c) {
  const { line, col } = position(src, c.start);
  const flat = (t) => (t.length > 40 ? `${t.slice(0, 37)}...` : t).replace(/\s+/g, ' ');
  return `${line}:${col} ${c.kind} ${flat(c.from)} -> ${flat(c.text)}`;
}

/** The ids out.txt already has, after checking its header against this run's. */
function done(out, header) {
  if (!existsSync(out)) return new Set();
  const lines = readFileSync(out, 'utf8').split(/\r?\n/).filter((l) => l !== '');
  if (lines[0] !== header) throw new Error(`${out} was begun for another source or other tests:\n  ${lines[0]}\nnot\n  ${header}`);
  return new Set(lines.slice(1).map((l) => l.split('\t')[1]));
}

/**
 * The vitest config of the run: the project's own (vitest.config.ts, in `--mode all`) with only
 * the named tests, one at a time, and the plugin that swaps the source for MUTATE_MUTANT.
 */
function writeConfig(dir, target, tests) {
  const file = join(dir, 'vitest.mutate.config.mjs');
  writeFileSync(file, `// Written by tools/mutate.mjs for one run.
import { realpathSync } from 'node:fs';
import project from ${JSON.stringify(pathToFileURL(join(ROOT, 'vitest.config.ts')).href)};
const norm = (p) => { try { p = realpathSync(p); } catch {} return p.replace(/\\\\/g, '/').toLowerCase(); };
const target = ${JSON.stringify(target.replace(/\\/g, '/').toLowerCase())};
const mutate = {
  name: 'mutate',
  enforce: 'pre',
  async resolveId(source, importer, options) {
    const mutant = process.env.MUTATE_MUTANT;
    if (!mutant || source === mutant) return null;
    const r = await this.resolve(source, importer, { ...options, skipSelf: true });
    return r && !r.external && norm(r.id.split('?')[0]) === target ? mutant : null;
  },
};
export default async (env) => {
  const base = typeof project === 'function' ? await project(env) : project;
  return {
    ...base,
    root: ${JSON.stringify(ROOT)},
    plugins: [...(base.plugins ?? []), mutate],
    test: { ...base.test, include: ${JSON.stringify(tests)}, maxWorkers: 1 },
  };
};
`);
  return file;
}

/** Kills a process and everything it started. */
function killTree(child) {
  try {
    if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    else process.kill(-child.pid, 'SIGKILL');
  } catch { /* (gone already) */ }
}

const running = new Set();

/** Runs the tests with `mutant` (or the source itself) in place: 'pass', 'fail' or 'timeout', and the output. */
function runTests(config, mutant, timeout) {
  return new Promise((done) => {
    const child = spawn(process.execPath, [join(ROOT, 'node_modules/vitest/vitest.mjs'), 'run', '--mode', 'all', '--config', config],
      { cwd: ROOT, env: { ...process.env, MUTATE_MUTANT: mutant ?? '' }, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
    running.add(child);
    try { setPriority(child.pid, constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* (inherited anyway) */ }
    let text = '';
    child.stdout.on('data', (d) => { text = (text + d).slice(-20_000); });
    child.stderr.on('data', (d) => { text = (text + d).slice(-20_000); });
    let settled = false;
    const settle = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      running.delete(child);
      done({ result, text });
    };
    // (Past the timeout the candidate timed out, whatever the tests did or how many files they
    // are, and whether or not the killed process's pipes ever close.)
    const timer = setTimeout(() => { killTree(child); settle('timeout'); }, timeout * 1000);
    child.on('close', (code) => settle(code === 0 ? 'pass' : 'fail'));
  });
}

/** Removes copies a killed run left beside `source` (those of a process that is not running). */
function sweepStale(source) {
  const prefix = `${basename(source, extname(source))}.mutant-`;
  for (const f of readdirSync(dirname(source))) {
    const m = f.startsWith(prefix) && f.endsWith(extname(source)) ? /^(\d+)-/.exec(f.slice(prefix.length)) : null;
    if (!m || Number(m[1]) === process.pid) continue;
    let alive = true;
    try { process.kill(Number(m[1]), 0); } catch (e) { alive = e.code === 'EPERM'; }
    if (!alive) rmSync(join(dirname(source), f), { force: true });
  }
}

function usage(message) {
  console.error(`${message ? `${message}\n` : ''}usage: node tools/mutate.mjs <source.ts> <out.txt> [--tests a.test.ts,b.test.ts] [--jobs N] [--timeout s] [--lines a-b]`);
  process.exit(2);
}

async function main(argv) {
  const positional = [];
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) {
      const name = argv[i].slice(2);
      if (!['tests', 'jobs', 'timeout', 'lines'].includes(name) || argv[i + 1] === undefined) usage(`${argv[i]}?`);
      opts[name] = argv[++i];
    } else positional.push(argv[i]);
  }
  if (positional.length !== 2) usage();
  const [sourceArg, out] = positional;
  const source = resolve(sourceArg);
  if (!existsSync(source)) usage(`no ${sourceArg}`);
  const defaultTest = join(dirname(source), `${basename(source, extname(source))}.test${extname(source)}`);
  const tests = (opts.tests ? opts.tests.split(',').filter((t) => t !== '').map((t) => resolve(t)) : [defaultTest]);
  for (const t of tests) if (!existsSync(t)) usage(`no test ${relative(ROOT, t)}`);
  const jobs = Number(opts.jobs ?? 10);
  if (!Number.isInteger(jobs) || jobs < 1 || jobs > 10) usage(`--jobs ${opts.jobs}: 1 to 10`);
  const timeout = Number(opts.timeout ?? 120);
  if (!(timeout > 0)) usage(`--timeout ${opts.timeout}: seconds`);
  let lines;
  if (opts.lines !== undefined) {
    const m = /^(\d+)-(\d+)$/.exec(opts.lines);
    if (!m || Number(m[1]) > Number(m[2])) usage(`--lines ${opts.lines}: a-b`);
    lines = [Number(m[1]), Number(m[2])];
  }

  // (This process and the tests' processes, which inherit it: below normal.)
  try { setPriority(0, constants.priority.PRIORITY_BELOW_NORMAL); } catch (e) { console.log(`(priority not set: ${e.message})`); }

  const src = readFileSync(source, 'utf8');
  const rel = (p) => relative(ROOT, p).replace(/\\/g, '/');
  const header = `# mutate ${rel(source)} sha256:${createHash('sha256').update(src).digest('hex').slice(0, 16)} tests ${tests.map(rel).join(',')}`;
  const all = candidates(src, source).map((c) => ({ ...c, id: idOf(src, c), line: position(src, c.start).line }));
  const chosen = all.filter((c) => !lines || (c.line >= lines[0] && c.line <= lines[1]));
  const skip = done(out, header);
  const todo = chosen.filter((c) => !skip.has(c.id));
  console.log(`${rel(source)}: ${all.length} candidates${lines ? `, ${chosen.length} in lines ${lines[0]}-${lines[1]}` : ''}, ${chosen.length - todo.length} done already, ${todo.length} to run`);
  if (!existsSync(out)) writeFileSync(out, `${header}\n`);
  if (todo.length === 0) return summary(out, chosen);

  const work = mkdtempSync(join(tmpdir(), 'wotl-mutate-'));
  const config = writeConfig(work, realpathSync(source), tests.map(rel));
  const mutants = new Set();
  const cleanUp = () => {
    for (const child of running) killTree(child);
    for (const m of mutants) rmSync(m, { force: true });
    rmSync(work, { recursive: true, force: true });
  };
  // (Cleaned up whichever way the run ends: it finishes, fails, or is interrupted or terminated.)
  process.on('exit', cleanUp);
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => process.exit(130));
  sweepStale(source);
  /** A copy of the source beside it, with `text` as its content. */
  const mutantFile = (n, text) => {
    const file = join(dirname(source), `${basename(source, extname(source))}.mutant-${process.pid}-${n}${extname(source)}`);
    mutants.add(file);
    writeFileSync(file, text);
    return file;
  };
  const dropMutant = (file) => { rmSync(file, { force: true }); mutants.delete(file); };
  try {
    // The tests pass unchanged, and fail when the copy throws as it loads.
    const base = await runTests(config, undefined, Math.max(timeout, 600));
    if (base.result !== 'pass') throw new Error(`the tests don't pass unchanged (${base.result}):\n${base.text}`);
    const probe = mutantFile('probe', `throw new Error('tools/mutate.mjs: the copy was loaded');\n${src}`);
    const probed = await runTests(config, probe, Math.max(timeout, 600));
    dropMutant(probe);
    if (probed.result !== 'fail' || !probed.text.includes('the copy was loaded')) throw new Error(`the tests never loaded the copy (${probed.result}):\n${probed.text}`);

    let next = 0;
    let finished = 0;
    const STATUS = { pass: 'survived', fail: 'caught', timeout: 'timed out' };
    const worker = async () => {
      while (next < todo.length) {
        const c = todo[next++];
        const file = mutantFile(next, src.slice(0, c.start) + c.text + src.slice(c.end));
        const { result } = await runTests(config, file, timeout);
        dropMutant(file);
        const sourceLine = src.split('\n')[c.line - 1].trim();
        appendFileSync(out, `${STATUS[result]}\t${c.id}\t${sourceLine}\n`);
        finished++;
        console.log(`[${finished}/${todo.length}] ${STATUS[result]}: ${c.id}`);
      }
    };
    await Promise.all(Array.from({ length: Math.min(jobs, todo.length) }, worker));
  } finally {
    cleanUp();
  }
  return summary(out, chosen);
}

/** The totals of out.txt's lines for the chosen candidates. */
function summary(out, chosen) {
  const ids = new Set(chosen.map((c) => c.id));
  const counts = { caught: 0, survived: 0, 'timed out': 0 };
  for (const l of readFileSync(out, 'utf8').split(/\r?\n/).slice(1)) {
    const [status, id] = l.split('\t');
    if (ids.has(id)) counts[status]++;
  }
  console.log(`${counts.caught} caught, ${counts.survived} survived, ${counts['timed out']} timed out (of ${chosen.length})`);
  return counts;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exit(1); });
}
