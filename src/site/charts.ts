// Small SVG charts for the site's pages: lines, bars and heat tables, drawn in the page's
// own colours (CSS variables) so they follow its light and dark themes.

const NS = 'http://www.w3.org/2000/svg';

export interface Series {
  name: string;
  /** A CSS colour, usually a variable: 'var(--highlord)'. */
  color: string;
  values: (number | null)[];
  dashed?: boolean;
  /** Dotted: for a version shown alongside the main line, such as the original's before a bug fix. */
  dotted?: boolean;
}

interface Axes {
  xLabel: string;
  yLabel: string;
  /** The y range; by default 0 to the largest value. */
  yMin?: number;
  yMax?: number;
  /** How a value is written on the axis and in the tooltips. */
  yFormat?: (v: number) => string;
  xFormat?: (v: number) => string;
}

const W = 640, H_PLAIN = 300;
const H = H_PLAIN;
type Margins = { top: number; right: number; bottom: number; left: number };
const M_PLAIN: Margins = { top: 16, right: 16, bottom: 46, left: 58 };
const M = M_PLAIN;
/** For bar charts with slanted category names: room below and to the left. */
const M_SLANTED: Margins = { top: 16, right: 16, bottom: 104, left: 104 };

function el<K extends keyof SVGElementTagNameMap>(name: K, attrs: Record<string, string | number> = {}, text?: string): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  if (text !== undefined) e.textContent = text;
  return e;
}

/** Round numbers for an axis from 0 (or min) to max: about five steps. */
function ticks(min: number, max: number): number[] {
  const span = max - min || 1;
  const raw = span / 5;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(+v.toFixed(10));
  return out;
}

const fmt = (v: number) => (Math.abs(v) >= 100 || Number.isInteger(v) ? String(Math.round(v)) : v.toFixed(1));

function frame(title: string, axes: Axes, yMin: number, yMax: number, M: Margins = M_PLAIN, H = H_PLAIN) {
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', class: 'chart-svg' });
  svg.append(el('title', {}, title));
  const plotW = W - M.left - M.right, plotH = H - M.top - M.bottom;
  const y = (v: number) => M.top + plotH - ((v - yMin) / (yMax - yMin || 1)) * plotH;
  const yf = axes.yFormat ?? fmt;
  for (const t of ticks(yMin, yMax)) {
    svg.append(el('line', { x1: M.left, x2: W - M.right, y1: y(t), y2: y(t), class: 'grid' }));
    svg.append(el('text', { x: M.left - 8, y: y(t) + 4, 'text-anchor': 'end', class: 'tick' }, yf(t)));
  }
  svg.append(el('text', { x: M.left + plotW / 2, y: H - 6, 'text-anchor': 'middle', class: 'axis' }, axes.xLabel));
  svg.append(el('text', { x: 14, y: M.top + plotH / 2, 'text-anchor': 'middle', class: 'axis', transform: `rotate(-90 14 ${M.top + plotH / 2})` }, axes.yLabel));
  return { svg, plotW, plotH, y, M, H };
}

function legend(series: Series[]): HTMLElement {
  const box = document.createElement('div');
  box.className = 'chart-legend';
  for (const s of series) {
    const item = document.createElement('span');
    const sw = document.createElement('i');
    sw.style.background = s.dotted ? `radial-gradient(circle, ${s.color} 1.6px, transparent 2px) 0 50% / 5.33px 4px repeat-x` : s.color;
    if (s.dashed) sw.className = 'dashed';
    item.append(sw, s.name);
    box.append(item);
  }
  return box;
}

/** A line chart over x values (numbers), one line per series; points carry tooltips. */
export function lineChart(container: HTMLElement, title: string, x: number[], series: Series[], axes: Axes): void {
  const all = series.flatMap((s) => s.values.filter((v): v is number => v !== null));
  const yMin = axes.yMin ?? Math.min(0, ...all);
  const yMax = axes.yMax ?? Math.max(...all, 1) * 1.05;
  const { svg, plotW, y } = frame(title, axes, yMin, yMax);
  const xMin = x[0]!, xMax = x[x.length - 1]!;
  const px = (v: number) => M.left + ((v - xMin) / (xMax - xMin || 1)) * plotW;
  const xf = axes.xFormat ?? fmt, yf = axes.yFormat ?? fmt;
  for (const t of x.length <= 12 ? x : ticks(xMin, xMax)) {
    svg.append(el('text', { x: px(t), y: H - M.bottom + 18, 'text-anchor': 'middle', class: 'tick' }, xf(t)));
  }
  for (const s of series) {
    let d = '';
    s.values.forEach((v, i) => {
      if (v === null) return;
      d += `${d && s.values[i - 1] !== null ? 'L' : 'M'}${px(x[i]!).toFixed(1)},${y(v).toFixed(1)}`;
    });
    svg.append(el('path', { d, fill: 'none', stroke: s.color, 'stroke-width': 2.5, 'stroke-dasharray': s.dashed ? '6 5' : s.dotted ? '0.1 6' : 'none', 'stroke-linecap': s.dotted ? 'round' : 'butt', 'stroke-linejoin': 'round' }));
    s.values.forEach((v, i) => {
      if (v === null) return;
      const dot = el('circle', { cx: px(x[i]!), cy: y(v), r: x.length > 30 ? 0 : 3.5, fill: s.color, class: 'dot' });
      dot.append(el('title', {}, `${s.name}, ${axes.xLabel.toLowerCase()} ${xf(x[i]!)}: ${yf(v)}`));
      svg.append(dot);
    });
  }
  container.replaceChildren(svg, legend(series));
}

/** Grouped bars: one group per category, one bar per series. */
export function barChart(container: HTMLElement, title: string, categories: string[], series: Series[], axes: Axes): void {
  const all = series.flatMap((s) => s.values.filter((v): v is number => v !== null));
  const yMin = axes.yMin ?? Math.min(0, ...all);
  const yMax = axes.yMax ?? Math.max(...all, 1) * 1.08;
  const slanted = categories.length > 7;
  const { svg, plotW, y, M, H } = slanted ? frame(title, axes, yMin, yMax, M_SLANTED, H_PLAIN + 58) : frame(title, axes, yMin, yMax);
  const group = plotW / categories.length;
  const bw = Math.min(28, (group * 0.8) / series.length);
  const yf = axes.yFormat ?? fmt;
  categories.forEach((c, i) => {
    const gx = M.left + group * i + group / 2;
    const label = el('text', { x: gx, y: H - M.bottom + 16, 'text-anchor': 'middle', class: 'tick' }, c);
    if (slanted) {
      label.setAttribute('transform', `rotate(-35 ${gx} ${H - M.bottom + 16})`);
      label.setAttribute('text-anchor', 'end');
    }
    svg.append(label);
    series.forEach((s, k) => {
      const v = s.values[i];
      if (v === null || v === undefined) return;
      const x0 = gx - (bw * series.length) / 2 + k * bw;
      const top = y(Math.max(v, 0)), bottom = y(Math.min(v, 0) || yMin < 0 ? Math.min(v, 0) : yMin);
      const bar = el('rect', { x: x0 + 1, y: top, width: bw - 2, height: Math.max(0, bottom - top), fill: s.color, rx: 2 });
      bar.append(el('title', {}, `${c}, ${s.name}: ${yf(v)}`));
      svg.append(bar);
    });
  });
  container.replaceChildren(svg, legend(series));
}

/**
 * A heat table: rows × columns of values, each cell shaded by its value between the
 * smallest and largest (or `range`), with its own text.
 */
export function heatTable(container: HTMLElement, opts: {
  caption: string; corner: string; rows: string[]; cols: string[];
  values: number[][]; text: (v: number, r: number, c: number) => string; range?: [number, number]; color?: string;
}): void {
  const flat = opts.values.flat();
  const [lo, hi] = opts.range ?? [Math.min(...flat), Math.max(...flat)];
  const table = document.createElement('table');
  table.className = 'heat';
  const cap = document.createElement('caption');
  cap.textContent = opts.caption;
  table.append(cap);
  const head = table.createTHead().insertRow();
  const corner = document.createElement('th');
  corner.textContent = opts.corner;
  head.append(corner);
  for (const c of opts.cols) {
    const th = document.createElement('th');
    th.textContent = c;
    th.scope = 'col';
    head.append(th);
  }
  const body = table.createTBody();
  opts.rows.forEach((r, i) => {
    const tr = body.insertRow();
    const th = document.createElement('th');
    th.textContent = r;
    th.scope = 'row';
    tr.append(th);
    opts.cols.forEach((_, j) => {
      const v = opts.values[i]![j]!;
      const td = tr.insertCell();
      const share = hi > lo ? Math.max(0, Math.min(1, (v - lo) / (hi - lo))) : 0;
      td.style.setProperty('--heat', String(share));
      if (opts.color) td.style.setProperty('--heat-color', opts.color);
      td.textContent = opts.text(v, i, j);
    });
  });
  const wrap = document.createElement('div');
  wrap.className = 'tablewrap';
  wrap.append(table);
  container.replaceChildren(wrap);
}
