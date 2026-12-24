// Builds the browser game into the game-internals site, as site/war-of-the-lance/play/, and
// the site pages' scripts (vite.site.config.ts) next to their pages (combat.js):
//   node tools/build-site.mjs [path to the game-internals checkout]   (default ../game-internals)
// The build uses relative paths, so it works from any folder. The game's three disk images
// (as local.config.json names them: disk 1 the repaired one, docs/disk-analysis.md) go
// beside it, as site/war-of-the-lance/disks/disk1–3.dsk, where the page loads them from;
// they go only to the site, never into this repository.
// The video modes ported from AppleWin (src/ui/ntsc.ts) go beside the page with the licence
// (LICENSE, the GPL version 2), as play/source/, where the page links to them. The titles' font (src/ui/screen-font.ts)
// is made from ROPE.CHR on disk 1 and goes beside the page as play/wotl-screen.ttf, so the page
// shows it without the disks; like them, it goes only to the site.
// Last it runs the site's tools/head_tags.py, which gives every page its search and sharing
// tags (the site's deploy check fails a page without them, such as a freshly built Play page).
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readCatalog, readFile } from './rdos.mjs';

const checkout = path.resolve(process.argv[2] ?? '../game-internals');
const site = path.join(checkout, 'site', 'war-of-the-lance');
if (!fs.existsSync(site)) throw new Error(`no ${site}: give the path to the game-internals checkout`);
const out = path.join(site, 'play');
execSync('npx tsc --noEmit', { stdio: 'inherit' });
execSync(`npx vite build --base ./ --outDir "${out}" --emptyOutDir`, { stdio: 'inherit' });
execSync(`npx vite build --config vite.site.config.ts --outDir "${site}"`, { stdio: 'inherit' });
fs.mkdirSync(path.join(out, 'source'), { recursive: true });
fs.copyFileSync('src/ui/ntsc.ts', path.join(out, 'source', 'ntsc.ts'));
fs.copyFileSync('LICENSE', path.join(out, 'source', 'GPL-2.0.txt'));
const config = JSON.parse(fs.readFileSync('local.config.json', 'utf8'));
const disks = path.join(site, 'disks');
fs.mkdirSync(disks, { recursive: true });
for (const key of ['disk1', 'disk2', 'disk3']) {
  fs.copyFileSync(path.join(config.originalsDir, config.disks[key]), path.join(disks, `${key}.dsk`));
}
const { screenFont } = await import(pathToFileURL(path.resolve('src/ui/screen-font.ts')).href);
const disk1 = fs.readFileSync(path.join(config.originalsDir, config.disks.disk1));
const rope = readCatalog(disk1).find((e) => e.name === 'ROPE.CHR');
if (!rope) throw new Error('no ROPE.CHR on disk 1');
fs.writeFileSync(path.join(out, 'wotl-screen.ttf'), screenFont(readFile(disk1, rope)));
execSync(`${process.platform === 'win32' ? 'python' : 'python3'} tools/head_tags.py`, { cwd: checkout, stdio: 'inherit' });
// head_tags.py writes every page with LF line endings. In a checkout with CRLF ones (Windows,
// core.autocrlf), put back the pages it changed only that way, so only real changes show.
const git = (args) => execSync(`git ${args}`, { cwd: checkout, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  .split('\n').filter(Boolean);
const real = new Set(git('diff --ignore-cr-at-eol --name-only -- site'));
// (git diff leaves those pages out, but git status still lists them as changed.)
const endingsOnly = git('status --porcelain -- site').filter((l) => l.startsWith(' M '))
  .map((l) => l.slice(3)).filter((f) => !real.has(f));
if (endingsOnly.length) git(`checkout -- ${endingsOnly.map((f) => `"${f}"`).join(' ')}`);
console.log(`Built into ${out}, the disks into ${disks}; head tags added`);
