// The record viewer's inspector: the whole map at a glance, every unit marked (Highlord red,
// Whitestone blue; a larger mark for a stack), and a square's units in detail on a click.
// The viewer redraws it as the record plays, so the selected square's units stay current.
// It shows everything in the game state, hidden units too: it is for studying games.

import type { StateBlock } from '../engine/state/block';
import { SL, UD } from '../engine/state/block';
import { countryAt, terrainAt } from '../engine/state/map';
import { readUnit, SLOTS, UnitType } from '../engine/state/units';
import type { MapTablesApi as MapTables } from '../engine/api';
import { unitsInSquare } from '../engine/foundations';

const NATIONS = ['Blode', 'Caergoth', 'Goodlund', 'Gunthar', 'Hylo', 'Kaolyn', 'Kern', 'Khur', 'Kothas', 'Lemish', 'Maelstrom',
  'Mithas', 'Neraka', 'Nordmaar', 'N. Ergoth', 'Palanthus', 'Qualinesti', 'Sanction', 'Silvanesti', 'Solanthus', 'Tarsis',
  'Thorbardin', 'Throtyl', 'Vingaard', 'Zhakar', 'Clerist Tower'];
const TERRAIN = ['grassland', 'steppe', 'forest', 'mountains', 'mountain pass', 'tunnel', 'tunnel entrance', 'river', 'stream',
  'port city', 'coast', 'sea', 'Maelstrom', 'glacier', 'tower', 'dwarven fort', 'fortress', 'bridge', 'fortified city', 'marsh', 'desert'];
/** The terrain colours of the site's map (local/fullmap-scratch). */
const COLOUR = ['#cfe0a0', '#e4d896', '#5e9548', '#8c7b69', '#b49c7e', '#5d5046', '#5d5046', '#19a7c9', '#8fd3e8', '#c0392b',
  '#3d6a9c', '#2b4f7a', '#1c3554', '#eef2f6', '#c0392b', '#c0392b', '#c0392b', '#c9a36b', '#c0392b', '#7f9d6b', '#e6cf8c'];
const CELL = 8;
const SIDE = ['Highlord', 'Whitestone'];

export class Inspector {
  private selected: [number, number] | undefined;
  private state: StateBlock | undefined;
  private tables: MapTables | undefined;
  private readonly ctx: CanvasRenderingContext2D;
  private html = '';

  constructor(private readonly canvas: HTMLCanvasElement, private readonly details: HTMLElement) {
    this.ctx = canvas.getContext('2d')!;
    canvas.addEventListener('click', (e) => {
      if (!this.tables) return;
      const r = canvas.getBoundingClientRect();
      const x = Math.floor(((e.clientX - r.left) / r.width) * (this.tables.maxX + 1));
      const y = Math.floor(((e.clientY - r.top) / r.height) * (this.tables.maxY + 1));
      this.selected = [x, y];
      this.draw();
    });
  }

  /** Shows the game as it is now. */
  show(s: StateBlock, t: MapTables): void {
    this.state = s;
    this.tables = t;
    // (Only when it changes: setting a canvas's size clears it.)
    if (this.canvas.width !== (t.maxX + 1) * CELL) this.canvas.width = (t.maxX + 1) * CELL;
    if (this.canvas.height !== (t.maxY + 1) * CELL) this.canvas.height = (t.maxY + 1) * CELL;
    this.draw();
  }

  private draw(): void {
    const s = this.state, t = this.tables, g = this.ctx;
    if (!s || !t) return;
    for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) {
      g.fillStyle = COLOUR[terrainAt(s, x, y)] ?? '#f0f';
      g.fillRect(x * CELL, y * CELL, CELL, CELL);
    }
    // Country borders.
    g.fillStyle = 'rgba(0, 0, 0, 0.55)';
    for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) {
      const c = countryAt(s, x, y);
      if (x < t.maxX && countryAt(s, x + 1, y) !== c) g.fillRect((x + 1) * CELL - 1, y * CELL, 1, CELL);
      if (y < t.maxY && countryAt(s, x, y + 1) !== c) g.fillRect(x * CELL, (y + 1) * CELL - 1, CELL, 1);
    }
    // Units: one mark a square, larger for a stack.
    const counts = new Map<string, { side: number; n: number }>();
    for (const side of [0, 1] as const) for (let slot = 0; slot < SLOTS[side]; slot++) {
      if (s.peek(SL + slot + side * 180) === 255) continue;
      const p = UD + (slot + side * 180) * 4;
      const x = s.peek(p), y = s.peek(p + 1);
      if (x > t.maxX || y > t.maxY) continue;
      const k = `${x},${y}`;
      const c = counts.get(k) ?? { side, n: 0 };
      c.n++;
      counts.set(k, c);
    }
    for (const [k, { side, n }] of counts) {
      const [x, y] = k.split(',').map(Number) as [number, number];
      g.fillStyle = side === 0 ? '#e0313f' : '#2f7fe0';
      g.strokeStyle = '#ffffff';
      g.lineWidth = 1;
      g.beginPath();
      g.arc(x * CELL + CELL / 2, y * CELL + CELL / 2, n > 1 ? 3.6 : 2.4, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
    if (this.selected) {
      g.strokeStyle = '#ffd400';
      g.lineWidth = 2;
      g.strokeRect(this.selected[0] * CELL, this.selected[1] * CELL, CELL, CELL);
    }
    this.describe();
  }

  /**
   * The selected square: its terrain and country, and every unit in it, a row each. Rewritten only
   * when it changes, so a scrolled list stays put.
   */
  private describe(): void {
    const s = this.state, t = this.tables, sq = this.selected;
    if (!s || !t || !sq) { this.details.textContent = 'Click a square on the map to see its units.'; this.html = ''; return; }
    const [x, y] = sq;
    const c = countryAt(s, x, y);
    const rows = unitsInSquare(s, t, x, y).map((e) => {
      const unit = s.peek(SL + e.slot + e.side * 180);
      const u = readUnit(s, unit);
      const what = u.type === UnitType.Leader || u.type === UnitType.Wizard ? UnitType[u.type] : `${UnitType[u.type]} ${u.troops}`;
      return `<tr><td class="${e.side ? 'whitestone' : 'highlord'}">${SIDE[e.side]}</td><td>${NATIONS[u.nation] ?? u.nation}</td><td>${what}</td>`
        + `<td>${u.quality}</td><td>${u.fatigue}</td><td>${u.op}${u.moved ? ' (moved)' : ''}</td><td>${u.item}</td><td>${u.fort}</td><td>${unit}</td></tr>`;
    });
    const html = `<p><strong>(${x}, ${y})</strong>: ${TERRAIN[terrainAt(s, x, y)] ?? 'terrain ' + terrainAt(s, x, y)}`
      + `${c < NATIONS.length ? `, ${NATIONS[c]}` : ''}</p>`
      + (rows.length
        ? `<table><thead><tr><th>Side</th><th>Nation</th><th>Unit</th><th>Quality</th><th>Fatigue</th><th>OP</th><th>Item</th><th>Fort</th><th>No.</th></tr></thead><tbody>${rows.join('')}</tbody></table>`
        : '<p class="note">No units here.</p>');
    if (html !== this.html) this.details.innerHTML = this.html = html;
  }
}
