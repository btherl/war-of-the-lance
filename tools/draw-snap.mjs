// Draws a snapshot of the Solamnia area (the AI study's SNAP option, local/snaps/*.json) as a
// standalone SVG: terrain, borders, the enemy's zone of control, every square's units by
// type for each side, and the solid Solamnia line's squares outlined.
//
//   node tools/draw-snap.mjs local/snaps/v10-solid-seed01-t16.json out.svg
import { readFileSync, writeFileSync } from 'node:fs';
const [inFile, outFile] = process.argv.slice(2);
const d = JSON.parse(readFileSync(inFile, 'utf8'));
const COL = ['#cfe0a0', '#e4d896', '#5e9548', '#8c7b69', '#b49c7e', '#5d5046', '#5d5046', '#19a7c9', '#8fd3e8', '#c0392b', '#3d6a9c', '#2b4f7a', '#1c3554', '#eef2f6', '#c0392b', '#c0392b', '#c0392b', '#c9a36b', '#c0392b', '#7f9d6b', '#e6cf8c'];
const xs = d.squares.map((q) => q.x), ys = d.squares.map((q) => q.y);
const X0 = Math.min(...xs), X1 = Math.max(...xs), Y0 = Math.min(...ys), Y1 = Math.max(...ys);
const C = 36, OX = 34, OY = 30;
const W = OX + (X1 - X0 + 1) * C + 10, MAPH = OY + (Y1 - Y0 + 1) * C;
const px = (x) => OX + (x - X0) * C, py = (y) => OY + (y - Y0) * C;
const CODE = { Infantry: 'I', Cavalry: 'C', Dragon: 'D', Draconian: 'R', Leader: 'L', Wizard: 'W', Pegasus: 'P', Griffon: 'G', Fleet: 'F', Citadel: 'T' };
const ORDER = 'DRICPGFTLW';
let o = '';
const sq = (x, y) => d.squares.find((q) => q.x === x && q.y === y);
for (const q of d.squares) o += `<rect x="${px(q.x)}" y="${py(q.y)}" width="${C}" height="${C}" fill="${COL[q.terrain]}"/>`;
for (const q of d.squares) if (q.zoc) o += `<rect x="${px(q.x)}" y="${py(q.y)}" width="${C}" height="${C}" fill="url(#zoc)"/>`;
for (const q of d.squares) {
  const r = sq(q.x + 1, q.y), b = sq(q.x, q.y + 1);
  if (r && r.country !== q.country) o += `<line x1="${px(q.x) + C}" y1="${py(q.y)}" x2="${px(q.x) + C}" y2="${py(q.y) + C}" stroke="#2C2C2A" stroke-width="1.5" opacity="0.6"/>`;
  if (b && b.country !== q.country) o += `<line x1="${px(q.x)}" y1="${py(q.y) + C}" x2="${px(q.x) + C}" y2="${py(q.y) + C}" stroke="#2C2C2A" stroke-width="1.5" opacity="0.6"/>`;
}
// Each square's stack, by side: counts by type ("2D 3R").
const stacks = new Map();
for (const u of d.units) {
  const k = `${u.x},${u.y},${u.side}`;
  const m = stacks.get(k) ?? new Map();
  const c = CODE[u.type] ?? '?';
  m.set(c, (m.get(c) ?? 0) + 1);
  stacks.set(k, m);
}
const label = (m) => [...m].sort((a, b) => ORDER.indexOf(a[0]) - ORDER.indexOf(b[0])).map(([c, n]) => `${n > 1 ? n : ''}${c}`);
for (const [k, m] of stacks) {
  const [x, y, side] = k.split(',').map(Number);
  const both = stacks.has(`${x},${y},${1 - side}`);
  const parts = label(m);
  const lines = parts.length > 2 ? [parts.slice(0, 2).join(' '), parts.slice(2).join(' ')] : [parts.join(' ')];
  const top = side === 0 || !both;
  const h = both ? C / 2 - 2 : 6 + lines.length * 11;
  const y0 = both ? (side === 0 ? py(y) + 1 : py(y) + C / 2 + 1) : py(y) + (C - h) / 2;
  const fill = side === 0 ? '#A32D2D' : '#185FA5';
  o += `<rect x="${px(x) + 2}" y="${y0}" width="${C - 4}" height="${h}" rx="3" fill="${fill}" opacity="0.92"/>`;
  lines.forEach((l, i) => {
    o += `<text x="${px(x) + C / 2}" y="${y0 + h / 2 + (i - (lines.length - 1) / 2) * 11}" text-anchor="middle" dominant-baseline="central" style="font:500 10px sans-serif;fill:#FFFFFF">${l}</text>`;
  });
  void top;
}
// Marks: the solid Solamnia line (Vingaard, Solanthus, Kaolyn's fort, the open squares on x = 27).
const marks = [[28, 16], [27, 17], [27, 18], [27, 19], [27, 20], [27, 21], [27, 22], [26, 23]];
for (const [x, y] of marks) o += `<rect x="${px(x)}" y="${py(y)}" width="${C}" height="${C}" fill="none" stroke="#EF9F27" stroke-width="2.5"/>`;
// Axes.
let axis = '';
for (let x = X0; x <= X1; x += 2) axis += `<text x="${px(x) + C / 2}" y="${OY - 10}" text-anchor="middle" style="font:11px sans-serif;fill:#5F5E5A">${x}</text>`;
for (let y = Y0; y <= Y1; y += 2) axis += `<text x="${OX - 6}" y="${py(y) + C / 2}" text-anchor="end" dominant-baseline="central" style="font:11px sans-serif;fill:#5F5E5A">${y}</text>`;
// Legend, below the map.
const LY = MAPH + 24;
let leg = '';
const item = (x, y, swatch, text) => { leg += swatch + `<text x="${x + 24}" y="${y}" dominant-baseline="central" style="font:12px sans-serif;fill:#2C2C2A">${text}</text>`; };
item(OX, LY, `<rect x="${OX}" y="${LY - 8}" width="16" height="16" rx="3" fill="#A32D2D"/>`, 'Highlord');
item(OX + 110, LY, `<rect x="${OX + 110}" y="${LY - 8}" width="16" height="16" rx="3" fill="#185FA5"/>`, 'Whitestone');
item(OX + 240, LY, `<rect x="${OX + 240}" y="${LY - 8}" width="16" height="16" fill="#cfe0a0"/><rect x="${OX + 240}" y="${LY - 8}" width="16" height="16" fill="url(#zoc)"/>`, 'Enemy zone of control');
item(OX + 430, LY, `<rect x="${OX + 430}" y="${LY - 8}" width="16" height="16" fill="none" stroke="#EF9F27" stroke-width="2.5"/>`, 'The solid line');
leg += `<text x="${OX}" y="${LY + 26}" style="font:12px sans-serif;fill:#2C2C2A">D dragon · R draconian · I infantry · C cavalry · P pegasus · G griffon · L leader · W wizard (2I = two infantry)</text>`;
leg += `<text x="${OX}" y="${LY + 46}" style="font:12px sans-serif;fill:#5F5E5A">${d.title ?? ''}</text>`;
const H = LY + 64;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W * 1.5}" height="${H * 1.5}" viewBox="0 0 ${W} ${H}" role="img"><title>${d.title ?? 'Situation'}</title>`
  + `<defs><pattern id="zoc" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" stroke="#A32D2D" stroke-width="1.6" opacity="0.5"/></pattern></defs>`
  + `<rect x="0" y="0" width="${W}" height="${H}" fill="#FFFFFF"/>${axis}${o}${leg}</svg>`;
writeFileSync(outFile, svg);
console.log(`${W}x${H}, ${svg.length} bytes`);
