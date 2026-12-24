#!/usr/bin/env node
// The tests that reach a file that is not there: in a checkout without some files, marked by
// local/clean-room.json, the tests that import one of them, directly or through other files,
// can't load. vitest.config.ts leaves them out there.
//
//   node tools/missing-imports.mjs [root]   (lists them, one a line; default: the current folder)
//
// It follows relative imports (import ... from, export ... from, import '...', import('...'))
// through .ts and .mjs files, a folder by its index.ts. An import of types alone (import type,
// export type) is erased when the test runs, so it is not followed, and nor is anything in a
// comment, a template literal (a test's fixture text) or a regular expression. Only specifiers
// starting with a dot are followed; alias and package imports are not. A relative import with a
// query, such as `./x.txt?raw`, resolves to no file, so it counts as missing and the test is left out.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const IMPORT = /(?:^|[\s;])(import|export)(\s+type)?\s[^'";]*?\sfrom\s*['"](\.[^'"]*)['"]|(?:^|[\s;])import\s*['"](\.[^'"]*)['"]|\bimport\(\s*['"](\.[^'"]*)['"]\s*\)/g;

/** Words after which a / starts a regular expression, not a division. */
const BEFORE_REGEX = new Set(['return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'new', 'delete', 'void', 'throw', 'await', 'yield']);

/**
 * `text` as code alone: comments dropped, and the text of template literals and regular
 * expressions blanked (a test's fixture text may hold imports); quoted strings are kept, for
 * the imports' names. A scanner of its own, as rough as the regular expressions after it:
 * enough for this repository's files.
 */
function codeOf(text) {
  let out = '';
  let i = 0;
  let last = ''; // the last character of code that is not a space
  let word = ''; // the word that ends there, if one does
  let braces = 0;
  const templates = []; // the brace depth at each ${ open
  let inTemplate = false;
  const n = text.length;
  while (i < n) {
    if (inTemplate) {
      const c = text[i];
      if (c === '\\') i += 2;
      else if (c === '`') { inTemplate = false; i++; out += '`'; last = '`'; word = ''; }
      else if (c === '$' && text[i + 1] === '{') { templates.push(braces); braces++; inTemplate = false; i += 2; out += '${'; last = '{'; word = ''; }
      else i++;
      continue;
    }
    const c = text[i], d = text[i + 1];
    if (c === '/' && d === '/') { while (i < n && text[i] !== '\n') i++; continue; }
    if (c === '/' && d === '*') { const e = text.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; out += ' '; continue; }
    if (c === "'" || c === '"') {
      let j = i + 1;
      while (j < n && text[j] !== c && text[j] !== '\n') j += text[j] === '\\' ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
      last = c;
      word = '';
      continue;
    }
    if (c === '`') { inTemplate = true; out += '`'; i++; continue; }
    if (c === '/' && (last === '' || '(,=:[!&|?{};+-*%<>~^'.includes(last) || BEFORE_REGEX.has(word))) {
      let j = i + 1, inClass = false;
      while (j < n && text[j] !== '\n' && (inClass || text[j] !== '/')) {
        if (text[j] === '\\') j++;
        else if (text[j] === '[') inClass = true;
        else if (text[j] === ']') inClass = false;
        j++;
      }
      out += '/r/';
      i = j + 1;
      last = '/';
      word = '';
      continue;
    }
    if (c === '{') braces++;
    if (c === '}') {
      if (templates.length && templates[templates.length - 1] === braces - 1) { templates.pop(); braces--; inTemplate = true; out += '}'; i++; continue; }
      braces--;
    }
    out += c;
    if (!/\s/.test(c)) {
      word = /[\w$]/.test(c) ? (/[\w$]/.test(last) ? word : '') + c : '';
      last = c;
    }
    i++;
  }
  return out;
}

/** The relative imports `text` makes at run time. */
function importsOf(text) {
  const out = [];
  for (const m of codeOf(text).matchAll(IMPORT)) {
    if (m[3] !== undefined) {
      if (!m[2]) out.push(m[3]);
    } else out.push(m[4] ?? m[5]);
  }
  return out;
}

const isFile = (p) => existsSync(p) && statSync(p).isFile();

/** The file `spec` names from `from`'s folder, or undefined when none is there. */
function resolveImport(from, spec) {
  const base = resolve(dirname(from), spec);
  // (TypeScript's way: a .js import names the .ts file.)
  const ts = base.endsWith('.js') ? [base.replace(/\.js$/, '.ts')] : [];
  for (const p of [base, ...ts, `${base}.ts`, `${base}.mjs`, join(base, 'index.ts')]) if (isFile(p)) return p;
  return undefined;
}

/** Every `src/**​/*.test.ts` under `root`. */
function testFiles(root) {
  const out = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.test.ts')) out.push(p);
    }
  };
  if (existsSync(join(root, 'src'))) walk(join(root, 'src'));
  return out.sort();
}

/**
 * The `src/**​/*.test.ts` files under `root` (paths from `root`, with /) whose relative imports,
 * followed through .ts, .mjs and index.ts files, reach a file that is not on disk.
 */
export function testsReachingMissing(root) {
  /** Each file's imports, resolved (undefined for one that is not there). */
  const imports = new Map();
  const importsFrom = (file) => {
    if (!imports.has(file)) imports.set(file, /\.(ts|mjs)$/.test(file) ? importsOf(readFileSync(file, 'utf8')).map((spec) => resolveImport(file, spec)) : []);
    return imports.get(file);
  };
  const reachesMissing = (test) => {
    const seen = new Set([test]);
    const todo = [test];
    while (todo.length) {
      for (const target of importsFrom(todo.pop())) {
        if (target === undefined) return true;
        if (!seen.has(target)) { seen.add(target); todo.push(target); }
      }
    }
    return false;
  };
  const base = resolve(root);
  return testFiles(base).filter(reachesMissing).map((f) => relative(base, f).split('\\').join('/'));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const f of testsReachingMissing(process.argv[2] ?? '.')) console.log(f);
}
