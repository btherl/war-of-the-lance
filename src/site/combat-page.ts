// The combat page (site/war-of-the-lance/combat.html): its charts, the battle simulator and
// the strength calculator, all worked out in the browser from the combat model
// (src/rules/combat/model.ts, from docs/rules/combat.md), which follows the original's code exactly.

import {
  type Battle, type CombatUnit, Item, postureLossPercent, Race, sideBonus, strengthSteps,
  Terrain, terrainBonus, UnitType,
} from '../rules/combat/model';
import { barChart, heatTable, lineChart } from './charts';
import { breathe, rndFrom, simulate, type Summary } from './simulate';

const $ = (id: string) => document.getElementById(id);

const ATT = 'var(--highlord)';
const DEF = 'var(--whitestone)';
const GREY = 'var(--ink-3)';
const pct = (v: number) => `${Math.round(v * 100)}%`;
const one = (v: number) => (Math.abs(v) >= 100 || Number.isInteger(v) ? String(Math.round(v)) : v.toFixed(1));

export const TYPE_NAMES = ['Infantry', 'Cavalry', 'Fleet', 'Pegasi', 'Griffons', 'Dragons', 'Citadel', 'Leader', 'Draconians', 'Wizard'];
export const TERRAIN_NAMES = ['Grassland', 'Steppe', 'Forest', 'Mountain', 'Mountain pass', 'Tunnel', 'Tunnel entrance', 'River', 'Stream',
  'Port city', 'Coast', 'Sea', 'Maelstrom', 'Glacier', 'Tower', 'Dwarven fort', 'Fortress', 'Bridge', 'Fortified city', 'Marsh', 'Desert'];
const ITEMS: [number, string][] = [
  [Item.None, 'None'], [Item.Gnome, 'Gnome device'], [Item.Orb, 'Dragon orb'], [Item.Medallion, 'Medallion'], [Item.Banner, 'Banner'],
  [Item.Lance, 'Dragonlance'], [Item.Armour, 'Armour'], [Item.MedallionBanner, 'Medallion + banner'], [Item.LanceBanner, 'Lance + banner'],
  [Item.LanceArmour, 'Lance + armour'], [Item.MedallionArmour, 'Medallion + armour'], [Item.GnomeBanner, 'Gnome + banner'],
  [Item.OrbBanner, 'Orb + banner'], [Item.GnomeArmour, 'Gnome + armour'], [Item.OrbArmour, 'Orb + armour'],
];
const RACES: [number, string][] = [[Race.None, 'Other'], [Race.Human, 'Human'], [Race.Ogre, 'Ogre'], [Race.Dwarf, 'Dwarf'], [Race.Elf, 'Elf'], [Race.Kender, 'Kender']];
/** The attacker's own square: terrain and map tile. */
const ATT_SQUARES: { label: string; terrain: Terrain; tile: number }[] = [
  { label: 'Open ground', terrain: Terrain.Grassland, tile: 38 },
  { label: 'River', terrain: Terrain.River, tile: 10 },
  { label: 'Stream', terrain: Terrain.Stream, tile: 23 },
  { label: 'Bridge over a river', terrain: Terrain.Bridge, tile: 19 },
  { label: 'Bridge over a stream', terrain: Terrain.Bridge, tile: 21 },
];
const DEF_ORDERS = ['Retreat', 'Stand', 'Counterattack'];
const ATT_ORDERS = ['Retreat', 'Light', 'Heavy'];

const inf = (troops: number, quality: number, extra: Partial<CombatUnit> = {}): CombatUnit => ({ type: UnitType.Infantry, troops, quality, ...extra });

/** The page's standard battle: 200 quality-3 infantry each, open ground, HEAVY against STAND, with the retreat fix. */
const standard = (over: Partial<Battle> = {}): Battle => ({
  attacker: 0, attackers: [inf(200, 3)], defenders: [inf(200, 3)], terrain: Terrain.Grassland,
  defOrder: 1, attOrder: 2, level: 3, turn: 8, fixRetreat: true, ...over,
});

/** Draws `draw` once the element comes near the screen (the battles take a moment). */
function whenVisible(id: string, draw: (el: HTMLElement) => void | Promise<void>): void {
  const el = $(id);
  if (!el) return;
  el.classList.add('chart', 'loading');
  const go = async () => {
    await draw(el);
    el.classList.remove('loading');
  };
  if (!('IntersectionObserver' in window)) { void go(); return; }
  const io = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) {
      io.disconnect();
      void go();
    }
  }, { rootMargin: '400px' });
  io.observe(el);
}

const N = 600;

// ---------------------------------------------------------------------------------------
// Charts

function charts(): void {
  // Odds: from the two sides' strengths.
  whenVisible('chart-odds', (el) => {
    const x = Array.from({ length: 61 }, (_, i) => 0.1 * i);
    const odds = x.map((r) => (r === 0 ? 50 : r / 5 > 1 ? 500 : Math.max(50, Math.floor(100 * r))));
    lineChart(el, 'Odds by strength ratio', x, [{ name: 'Odds', color: ATT, values: odds }], {
      xLabel: 'Attacker strength ÷ defender strength', yLabel: 'Odds', xFormat: (v) => `${v.toFixed(1)}×`, yMax: 520,
    });
  });

  // Numbers: more attackers against the same defenders.
  whenVisible('chart-numbers', async (el) => {
    const x = [50, 100, 150, 200, 300, 400, 500, 600, 800, 1000];
    const rnd = rndFrom(11);
    const rndOriginal = rndFrom(11);
    const sums: Summary[] = [], original: Summary[] = [];
    for (const t of x) {
      const k = Math.ceil(t / 250);
      const att = Array.from({ length: k }, () => inf(Math.round(t / k), 3));
      sums.push(simulate(standard({ attackers: att }), N, rnd));
      original.push(simulate(standard({ attackers: att, fixRetreat: false }), N, rndOriginal));
      await breathe();
    }
    lineChart(el, 'Losses as the attackers grow', x, [
      { name: 'Attacker troops lost', color: ATT, values: sums.map((s) => s.attLost) },
      { name: 'Defender troops lost', color: DEF, values: sums.map((s) => s.defLost) },
    ], { xLabel: 'Attacking troops (quality 3) against 200 defending', yLabel: 'Troops lost (average)', yMax: 210 });
    const el2 = $('chart-numbers-outcome');
    if (el2) {
      lineChart(el2, 'Outcomes as the attackers grow', x, [
        { name: 'Defender retreats', color: DEF, values: sums.map((s) => s.defRetreats * 100) },
        { name: 'Defender retreats (original)', color: DEF, values: original.map((s) => s.defRetreats * 100), dotted: true },
        { name: 'Defender destroyed', color: GREY, values: sums.map((s) => s.destroyed * 100), dashed: true },
        { name: 'Attacker retreats', color: ATT, values: sums.map((s) => s.attRetreats * 100) },
      ], { xLabel: 'Attacking troops (quality 3) against 200 defending', yLabel: 'Share of battles (%)', yMax: 100, yFormat: (v) => `${Math.round(v)}%` });
    }
  });

  // Quality: every pairing.
  whenVisible('chart-quality', async (el) => {
    const qs = [1, 2, 3, 4, 5, 6, 7];
    const rnd = rndFrom(12);
    const att: number[][] = [], def: number[][] = [];
    for (const qa of qs) {
      const ra: number[] = [], rd: number[] = [];
      for (const qd of qs) {
        const s = simulate(standard({ attackers: [inf(200, qa)], defenders: [inf(200, qd)] }), 300, rnd);
        ra.push(s.attLost);
        rd.push(s.defLost);
      }
      att.push(ra);
      def.push(rd);
      await breathe();
    }
    heatTable(el, {
      caption: 'Average troops lost, attacker / defender: 200 infantry against 200, open ground, HEAVY against STAND. Shaded by the defender’s share of the losses.',
      corner: 'Attacker \\ defender', rows: qs.map((q) => `Quality ${q}`), cols: qs.map((q) => `Q${q}`),
      values: att.map((r, i) => r.map((a, j) => def[i]![j]! / (a + def[i]![j]!))),
      text: (_, i, j) => `${Math.round(att[i]![j]!)} / ${Math.round(def[i]![j]!)}`, range: [0.2, 0.9],
    });
  });

  whenVisible('chart-quality-factors', (el) => {
    const qs = [0, 1, 2, 3, 4, 5, 6, 7];
    barChart(el, 'Quality: strength and own losses', qs.map((q) => `Q${q}`), [
      { name: 'Strength per trooper', color: ATT, values: qs.map((q) => q * 100) },
      { name: 'Own losses (% of the share)', color: DEF, values: qs.map((q) => 130 - 10 * q) },
    ], { xLabel: 'Quality', yLabel: 'Percent (quality 1 = 100)', yFormat: (v) => `${Math.round(v)}%` });
  });

  // Orders.
  whenVisible('chart-orders', async (el) => {
    const rows: number[][] = [];
    for (let d = 0; d < 3; d++) rows.push([0, 1, 2].map((a) => postureLossPercent(3 * d + a)));
    heatTable(el, {
      caption: 'How much of the battle’s losses happen (percent), by both sides’ orders',
      corner: 'Defender \\ attacker', rows: DEF_ORDERS, cols: ATT_ORDERS, values: rows,
      text: (v) => `${v}%`, range: [0, 150],
    });
    const el2 = $('chart-orders-sim');
    if (!el2) return;
    const rnd = rndFrom(13);
    const sums: Summary[][] = [];
    for (let d = 0; d < 3; d++) {
      sums.push([0, 1, 2].map((at) => simulate(standard({ attackers: [inf(300, 3)], defOrder: d, attOrder: at }), N, rnd)));
      await breathe();
    }
    heatTable(el2, {
      caption: 'Average troops lost, attacker / defender, and how often the defender retreats (retreat bug fixed): 300 attacking 200, quality 3, open ground. Shaded by the total losses.',
      corner: 'Defender \\ attacker', rows: DEF_ORDERS, cols: ATT_ORDERS,
      values: sums.map((r) => r.map((x) => x.attLost + x.defLost)),
      text: (_, i, j) => {
        const x = sums[i]![j]!;
        return `${Math.round(x.attLost)} / ${Math.round(x.defLost)} · retreats ${pct(x.defRetreats)}`;
      },
    });
  });

  // Fatigue.
  whenVisible('chart-fatigue', async (el) => {
    const x = Array.from({ length: 13 }, (_, i) => i * 2);
    const rnd = rndFrom(14);
    const sums: Summary[] = [];
    for (const f of x) {
      sums.push(simulate(standard({ attackers: [inf(300, 3, { fatigue: f })] }), N, rnd));
      if (f % 6 === 0) await breathe();
    }
    lineChart(el, 'Fatigue', x, [
      { name: 'Strength (%)', color: GREY, values: x.map((f) => 100 - 4 * f), dashed: true },
      { name: 'Attacker troops lost', color: ATT, values: sums.map((s) => s.attLost) },
      { name: 'Defender troops lost', color: DEF, values: sums.map((s) => s.defLost) },
    ], { xLabel: 'Attacker’s fatigue (300 attacking 200)', yLabel: 'Strength % / troops lost', yMax: 105 });
  });

  // Terrain.
  whenVisible('chart-terrain', async (el) => {
    const ts = [Terrain.Grassland, Terrain.Steppe, Terrain.Forest, Terrain.Mountain, Terrain.MountainPass, Terrain.TunnelEntrance,
      Terrain.PortCity, Terrain.Tower, Terrain.FortifiedCity, Terrain.Tunnel, Terrain.Fortress, Terrain.DwarvenFort];
    const halved = (t: number) => { const b = terrainBonus(t); return b > 50 ? b / 2 : b; };
    barChart(el, 'The defender’s terrain bonus', ts.map((t) => TERRAIN_NAMES[t]!), [
      { name: 'Stand', color: DEF, values: ts.map(terrainBonus) },
      { name: 'Retreat or counterattack', color: GREY, values: ts.map(halved) },
    ], { xLabel: '', yLabel: 'Bonus to strength (%)', yFormat: (v) => `+${Math.round(v)}%` });
    const el2 = $('chart-terrain-sim');
    if (!el2) return;
    const rnd = rndFrom(15);
    const sums: Summary[] = [];
    for (const t of ts) {
      sums.push(simulate(standard({ attackers: [inf(250, 3), inf(250, 3)], terrain: t }), N, rnd));
      await breathe();
    }
    barChart(el2, 'Battles by terrain', ts.map((t) => TERRAIN_NAMES[t]!), [
      { name: 'Attacker troops lost', color: ATT, values: sums.map((s) => s.attLost) },
      { name: 'Defender troops lost', color: DEF, values: sums.map((s) => s.defLost) },
      { name: 'Defender retreats (%)', color: GREY, values: sums.map((s) => s.defRetreats * 100) },
    ], { xLabel: '', yLabel: 'Troops lost / share (%)' });
  });

  // Side bonus: wizards and leaders.
  whenVisible('chart-bonus', async (el) => {
    const x = [0, 1, 2, 3]; // (each side has 3 wizards)
    const rnd = rndFrom(16);
    const sums: Summary[] = [];
    const wizard: CombatUnit = { type: UnitType.Wizard, troops: 1, quality: 3 };
    for (const n of x) {
      sums.push(simulate(standard({ attackers: [inf(250, 3), ...Array.from({ length: n }, () => wizard)] }), N, rnd));
      await breathe();
    }
    lineChart(el, 'Wizards with the attackers', x, [
      { name: 'Side bonus (%)', color: GREY, values: x.map((n) => sideBonus(Array.from({ length: n }, () => wizard), false)), dashed: true },
      { name: 'Attacker troops lost', color: ATT, values: sums.map((s) => s.attLost) },
      { name: 'Defender troops lost', color: DEF, values: sums.map((s) => s.defLost) },
    ], { xLabel: 'Wizards joining 250 attacking infantry (against 200)', yLabel: 'Bonus % / troops lost' });
  });

  // Dragons.
  whenVisible('chart-dragons', async (el) => {
    const x = [0, 1, 2, 3, 4, 5, 6, 8, 10];
    const rnd = rndFrom(17);
    const fear: Summary[] = [], attack: Summary[] = [];
    for (const n of x) {
      const att = n ? [inf(200, 1), inf(200, 1), { type: UnitType.Dragon, troops: n, quality: 1 }] : [inf(200, 1), inf(200, 1)];
      const b = standard({ attackers: att, defenders: [inf(200, 7)] });
      fear.push(simulate({ ...b, attDragons: 0 }, N, rnd));
      attack.push(simulate({ ...b, attDragons: 1 }, N, rnd));
      await breathe();
    }
    lineChart(el, 'Dragons with the attackers', x, [
      { name: 'Defender lost (Dragon Fear)', color: DEF, values: fear.map((s) => s.defLost) },
      { name: 'Defender lost (Attack)', color: DEF, values: attack.map((s) => s.defLost), dashed: true },
      { name: 'Attacker lost (Dragon Fear)', color: ATT, values: fear.map((s) => s.attLost) },
      { name: 'Attacker lost (Attack)', color: ATT, values: attack.map((s) => s.attLost), dashed: true },
    ], { xLabel: 'Dragons with 400 quality-1 infantry, attacking 200 quality-7', yLabel: 'Troops lost (average)', yMax: 210 });
    const el2 = $('chart-dragons-lost');
    if (!el2) return;
    const lance = [];
    for (const n of x) {
      if (!n) { lance.push(null); continue; }
      const b = standard({ attackers: [inf(200, 1), inf(200, 1), { type: UnitType.Dragon, troops: n, quality: 1 }], defenders: [inf(200, 7, { item: Item.Lance })] });
      lance.push(simulate({ ...b, attDragons: 0 }, N, rnd).attDragonsLost);
      await breathe();
    }
    lineChart(el2, 'Dragons lost', x, [
      { name: 'Dragon Fear', color: ATT, values: fear.map((s, i) => (x[i] ? s.attDragonsLost : null)) },
      { name: 'Attack', color: ATT, values: attack.map((s, i) => (x[i] ? s.attDragonsLost : null)), dashed: true },
      { name: 'Dragon Fear, the defender has a lance', color: DEF, values: lance },
    ], { xLabel: 'Attacking dragons (as above)', yLabel: 'Dragons lost per battle (average)', yMax: 1.05, yFormat: (v) => v.toFixed(2) });
  });

  // Splitting a force.
  whenVisible('chart-split', async (el) => {
    const splits = [1, 2, 4, 5, 8];
    const rnd = rndFrom(18);
    const lost: number[] = [], elim: number[] = [];
    for (const k of splits) {
      const s = simulate(standard({ attackers: [inf(300, 3)], defenders: Array.from({ length: k }, () => inf(200 / k, 3)) }), N, rnd);
      lost.push(s.defLost);
      elim.push(s.defenders.reduce((a, u) => a + u.eliminated, 0) / k * 100);
      await breathe();
    }
    barChart(el, 'Splitting 200 defenders', splits.map((k) => `${k} × ${200 / k}`), [
      { name: 'Troops lost (average)', color: DEF, values: lost },
      { name: 'Units eliminated (%)', color: GREY, values: elim },
    ], { xLabel: 'The same 200 troops as units of', yLabel: 'Troops lost / units eliminated (%)' });
  });

  // Retreats.
  whenVisible('chart-retreat', (el) => {
    const x = Array.from({ length: 21 }, (_, i) => i * 5);
    const def = x.map((p) => (p <= 100 / 9 ? 0 : Math.max(0, Math.min(100, 1.6 * p))));
    const original = x.map((p) => (p <= 100 / 9 ? 0 : Math.max(0, Math.min(100, 100 - 1.6 * p))));
    const att = x.map((p) => (p > 50 ? 100 : p > 100 / 3 ? 30 : 0));
    lineChart(el, 'Retreat chances by losses', x, [
      { name: 'Defender (not fortified, did not order retreat)', color: DEF, values: def },
      { name: 'Defender in the original', color: DEF, values: original, dotted: true },
      { name: 'Attacker (defender held, not fortified)', color: ATT, values: att },
    ], { xLabel: 'Share of the side’s troops lost (%)', yLabel: 'Chance of retreating (%)', yMax: 100, xFormat: (v) => `${v}%`, yFormat: (v) => `${Math.round(v)}%` });
  });
}

// ---------------------------------------------------------------------------------------
// Form helpers

function select(options: [string | number, string][], value: string | number, label: string): HTMLSelectElement {
  const s = document.createElement('select');
  s.setAttribute('aria-label', label);
  for (const [v, t] of options) s.append(new Option(t, String(v)));
  s.value = String(value);
  return s;
}

function number(value: number, min: number, max: number, label: string): HTMLInputElement {
  const i = document.createElement('input');
  i.type = 'number';
  i.min = String(min);
  i.max = String(max);
  i.value = String(value);
  i.setAttribute('aria-label', label);
  return i;
}

const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const opts = (xs: number[]): [number, string][] => xs.map((x) => [x, String(x)]);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Number.isFinite(v) ? Math.round(v) : lo));

// ---------------------------------------------------------------------------------------
// The battle simulator

interface Row { unit: CombatUnit; tr: HTMLTableRowElement }

/** A new unit's troops by type, as the nations start with them: Qualinesti's pegasi, Silvanesti's and Zhakar's griffons. */
const START_TROOPS: Partial<Record<UnitType, number>> = { [UnitType.Pegasus]: 84, [UnitType.Griffon]: 240, [UnitType.Dragon]: 3 };
const MAX_DRAGONS = 30;

function unitRow(role: 0 | 1, u: CombatUnit, onChange: () => void, onRemove: () => void): Row {
  const tr = document.createElement('tr');
  const row: Row = { unit: { ...u }, tr };
  const cell = (e: HTMLElement) => { const td = tr.insertCell(); td.append(e); return td; };
  const type = select(TYPE_NAMES.map((n, i) => [i, n] as [number, string]).filter(([i]) => i !== UnitType.Fleet && i !== UnitType.Citadel), u.type, 'Unit type');
  const troops = number(u.type === UnitType.Leader || u.type === UnitType.Wizard ? 1 : u.troops, 1, 511, 'Troops (dragons: how many)');
  const rating = select(opts(range(0, 9)), u.rating ?? 5, 'Leader rating');
  rating.title = 'The leader’s rating: +1% to its side’s strength per point. The game never shows it.';
  const noRating = document.createElement('span');
  noRating.textContent = '—';
  noRating.className = 'none';
  const quality = select(opts(range(0, 7)), u.quality, 'Quality');
  const fatigue = select(opts(range(0, 24)), u.fatigue ?? 0, 'Fatigue');
  const item = select(ITEMS, u.item ?? 0, 'Item');
  const race = select(RACES, u.race ?? Race.None, 'Race');
  const extra = role === 0 ? select(opts(range(0, 7)), u.fort ?? 0, 'Fort level') : select([[1, 'Yes'], [0, 'None']], (u.op ?? 1) === 0 ? 0 : 1, 'Operation points left');
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.textContent = '×';
  remove.className = 'remove';
  remove.setAttribute('aria-label', 'Remove this unit');
  // Until the troops are edited, a change of type brings that type's usual number; after,
  // the number typed is kept (dragons show at most 30 of it, and get it back on leaving).
  const plain = (t: number) => START_TROOPS[t as UnitType] === undefined && t !== UnitType.Leader && t !== UnitType.Wizard;
  const usual = plain(u.type) ? u.troops : 200;
  let edited = false, typed = u.troops;
  troops.addEventListener('change', () => { edited = true; typed = clamp(Number(troops.value), 1, 511); });
  const read = () => {
    const t = Number(type.value);
    // Leaders and wizards are always one trooper.
    const single = t === UnitType.Leader || t === UnitType.Wizard;
    const wanted = edited ? typed : t === u.type ? u.troops : (START_TROOPS[t as UnitType] ?? usual);
    const n = single ? 1 : Math.min(wanted, t === UnitType.Dragon ? MAX_DRAGONS : 511);
    troops.disabled = single;
    troops.value = String(n);
    rating.hidden = t !== UnitType.Leader;
    noRating.hidden = t === UnitType.Leader;
    row.unit = {
      type: t, troops: n, quality: Number(quality.value), fatigue: Number(fatigue.value),
      item: Number(item.value), race: Number(race.value), rating: t === UnitType.Leader ? Number(rating.value) : 0,
      ...(role === 0 ? { fort: Number(extra.value) } : { op: Number(extra.value) }),
    };
    troops.title = t === UnitType.Dragon ? 'Dragons' : single ? 'Leaders and wizards are one trooper' : 'Troops';
    onChange();
  };
  for (const e of [type, troops, rating, quality, fatigue, item, race, extra]) e.addEventListener('change', read);
  remove.onclick = onRemove;
  cell(type); cell(troops); cell(rating).append(noRating); cell(quality); cell(fatigue); cell(item); cell(race); cell(extra); cell(remove);
  read();
  return row;
}

interface Preset { name: string; battle: Battle }

const PRESETS: Preset[] = [
  { name: 'Even fight: 200 against 200, quality 3', battle: standard() },
  { name: 'Many poor troops against a few good ones', battle: standard({ attackers: [inf(250, 1), inf(250, 1)], defenders: [inf(200, 7)] }) },
  { name: 'Dragons with poor troops', battle: standard({ attackers: [inf(200, 1), inf(200, 1), { type: UnitType.Dragon, troops: 4, quality: 1 }], defenders: [inf(200, 7)], attDragons: 1 }) },
  { name: 'Storming a fortress', battle: standard({ attackers: [inf(300, 4, { race: Race.Ogre }), inf(300, 4, { race: Race.Ogre }), inf(250, 3)], defenders: [inf(200, 4, { race: Race.Human }), inf(150, 3, { race: Race.Human })], terrain: Terrain.Fortress }) },
  { name: 'Elves holding a forest', battle: standard({ attacker: 0, attackers: [inf(250, 3), inf(250, 3)], defenders: [inf(200, 3, { race: Race.Elf }), inf(200, 3, { race: Race.Elf })], terrain: Terrain.Forest }) },
  { name: 'Crossing a river', battle: standard({ attackers: [inf(300, 3, { terrain: Terrain.River, tile: 10 }), inf(300, 3, { terrain: Terrain.River, tile: 10 })], defenders: [inf(250, 3)] }) },
  { name: 'Knights with Dragonlances against dragons', battle: standard({ attacker: 1, attackers: [{ type: UnitType.Cavalry, troops: 150, quality: 5, item: Item.Lance }, inf(200, 4)], defenders: [{ type: UnitType.Dragon, troops: 5, quality: 1 }, inf(150, 2)], defDragons: 1 }) },
  { name: 'A general and two wizards', battle: standard({ attackers: [inf(250, 3), { type: UnitType.Leader, troops: 1, quality: 5, rating: 8 }, { type: UnitType.Wizard, troops: 1, quality: 3 }, { type: UnitType.Wizard, troops: 1, quality: 3 }] }) },
];

function simulator(): void {
  const root = $('sim');
  if (!root) return;
  const rows: [Row[], Row[]] = [[], []];
  const bodies = [$('sim-def-units') as HTMLTableSectionElement, $('sim-att-units') as HTMLTableSectionElement];
  const f = (id: string) => $(id) as HTMLSelectElement;
  const attSide = f('sim-att-side'), terrain = f('sim-terrain'), attSquare = f('sim-att-square'), defOrder = f('sim-def-order'),
    attOrder = f('sim-att-order'), defDragons = f('sim-def-dragons'), attDragons = f('sim-att-dragons'), level = f('sim-level'),
    winter = $('sim-winter') as HTMLInputElement, surround = f('sim-surround'), preset = f('sim-preset');
  terrain.replaceChildren(...TERRAIN_NAMES.map((n, i) => new Option(n, String(i))).filter((_, i) => i !== Terrain.Coast && i !== Terrain.Sea && i !== Terrain.Maelstrom));
  attSquare.replaceChildren(...ATT_SQUARES.map((s, i) => new Option(s.label, String(i))));
  defOrder.replaceChildren(...DEF_ORDERS.map((n, i) => new Option(n, String(i))));
  attOrder.replaceChildren(...ATT_ORDERS.map((n, i) => new Option(n, String(i))));
  for (const d of [defDragons, attDragons]) d.replaceChildren(new Option('Dragon Fear', '0'), new Option('Attack', '1'));
  level.replaceChildren(...[1, 2, 3, 4, 5].map((l) => new Option(String(l), String(l))));
  surround.replaceChildren(new Option('No', '100'), ...[35, 45, 55, 65, 75, 85].map((v) => new Option(`Yes: ${v}% strength`, String(v))));
  preset.replaceChildren(...PRESETS.map((p, i) => new Option(p.name, String(i))));
  const sideName = (s: number) => (s === 0 ? 'Highlord' : 'Whitestone');
  const updateSides = () => {
    $('sim-def-side')!.textContent = sideName(1 - Number(attSide.value));
  };

  const dirty = () => {
    $('sim-results')!.classList.add('stale');
    const hasDragon = (r: Row[]) => r.some((x) => x.unit.type === UnitType.Dragon);
    defDragons.closest('label')!.hidden = !hasDragon(rows[0]);
    attDragons.closest('label')!.hidden = !hasDragon(rows[1]);
  };
  const add = (role: 0 | 1, u: CombatUnit) => {
    const row = unitRow(role, u, dirty, () => {
      rows[role] = rows[role].filter((x) => x !== row);
      row.tr.remove();
      dirty();
    });
    rows[role].push(row);
    bodies[role]!.append(row.tr);
  };
  const load = (b: Battle) => {
    for (const role of [0, 1] as const) {
      rows[role] = [];
      bodies[role]!.replaceChildren();
    }
    b.defenders.forEach((u) => add(0, u));
    b.attackers.forEach((u) => add(1, u));
    attSide.value = String(b.attacker);
    terrain.value = String(b.terrain);
    const sq = ATT_SQUARES.findIndex((s) => s.terrain === (b.attackers[0]?.terrain ?? 0) && (s.tile === (b.attackers[0]?.tile ?? 38) || s.terrain === 0));
    attSquare.value = String(Math.max(0, sq));
    defOrder.value = String(b.defOrder);
    attOrder.value = String(b.attOrder);
    defDragons.value = String(b.defDragons ?? 0);
    attDragons.value = String(b.attDragons ?? 0);
    level.value = String(b.level ?? 3);
    winter.checked = (b.turn ?? 8) % 5 === 0;
    surround.value = String(b.surround ?? 100);
    updateSides();
    dirty();
  };
  const battle = (): Battle => {
    const sq = ATT_SQUARES[Number(attSquare.value)]!;
    return {
      attacker: Number(attSide.value) as 0 | 1,
      defenders: rows[0].map((r) => r.unit),
      attackers: rows[1].map((r) => ({ ...r.unit, terrain: sq.terrain, tile: sq.tile })),
      terrain: Number(terrain.value), defOrder: Number(defOrder.value), attOrder: Number(attOrder.value),
      defDragons: Number(defDragons.value), attDragons: Number(attDragons.value), level: Number(level.value),
      turn: winter.checked ? 10 : 8, surround: Number(surround.value), fixRetreat: true,
    };
  };

  for (const e of [attSide, terrain, attSquare, defOrder, attOrder, defDragons, attDragons, level, winter, surround]) e.addEventListener('change', () => { updateSides(); dirty(); });
  preset.addEventListener('change', () => load(PRESETS[Number(preset.value)]!.battle));
  $('sim-add-def')!.onclick = () => { add(0, inf(200, 3)); dirty(); };
  $('sim-add-att')!.onclick = () => { add(1, inf(200, 3)); dirty(); };

  let seed = Math.floor(Math.random() * 1e6);
  const run = async () => {
    const b = battle();
    const out = $('sim-results')!;
    if (!b.defenders.length || !b.attackers.length) {
      out.textContent = 'Each side needs at least one unit.';
      return;
    }
    if (b.defenders.every((u) => u.type === UnitType.Leader || u.type === UnitType.Wizard) || b.attackers.every((u) => u.type === UnitType.Leader || u.type === UnitType.Wizard)) {
      out.textContent = 'A side of only leaders and wizards doesn’t fight: the original drops such a battle.';
      return;
    }
    out.classList.add('busy');
    await breathe();
    const s = simulate(b, 2000, rndFrom(seed));
    const original = simulate({ ...b, fixRetreat: false }, 2000, rndFrom(seed++));
    out.classList.remove('busy', 'stale');
    showResults(out, b, s, original);
  };
  $('sim-run')!.onclick = () => void run();
  load(PRESETS[0]!.battle);
  void run();
}

/** `original` is the same battle under the original's retreat rule, shown beside the retreats. */
function showResults(out: HTMLElement, b: Battle, s: Summary, original: Summary): void {
  const side = (x: number) => (x === 0 ? 'Highlord' : 'Whitestone');
  const card = (label: string, value: string, note = '') => `<div class="stat"><span>${label}</span><strong>${value}</strong>${note ? `<em>${note}</em>` : ''}</div>`;
  const defTroops = b.defenders.filter((u) => u.type !== UnitType.Dragon).reduce((a, u) => a + u.troops, 0);
  const attTroops = b.attackers.filter((u) => u.type !== UnitType.Dragon).reduce((a, u) => a + u.troops, 0);
  const oddsText = s.odds >= 500 ? '500 (5:1 or more)' : `${Math.round(s.odds)}`;
  out.innerHTML = `
    <div class="stats">
      ${card('Odds', oddsText, `strength ${Math.round(s.attStrength)} against ${Math.round(s.defStrength)}`)}
      ${card(`Attacker (${side(b.attacker)}) lost`, one(s.attLost), `of ${attTroops} troops${s.attDragonsLost ? `; dragons ${s.attDragonsLost.toFixed(2)}` : ''}`)}
      ${card(`Defender (${side(1 - b.attacker)}) lost`, one(s.defLost), `of ${defTroops} troops${s.defDragonsLost ? `; dragons ${s.defDragonsLost.toFixed(2)}` : ''}`)}
      ${card('Defender retreats', pct(s.defRetreats), [s.destroyed ? `destroyed outright ${pct(s.destroyed)}` : '', `original game: ${pct(original.defRetreats)}*`].filter(Boolean).join('<br>'))}
      ${card('Attacker retreats', pct(s.attRetreats), `original game: ${pct(original.attRetreats)}*`)}
      ${card('Attacks again', pct(s.attackAgain), 'after advancing into the square')}
    </div>
    <div class="tablewrap"><table class="units">
      <thead><tr><th>Unit</th><th>Strength</th><th>Lost (average)</th><th>Eliminated</th></tr></thead>
      <tbody>${[...b.defenders.map((u, i) => [u, s.defenders[i]!, 'Defender'] as const), ...b.attackers.map((u, i) => [u, s.attackers[i]!, 'Attacker'] as const)]
        .map(([u, r, role]) => `<tr><td>${role}: ${unitName(u)}</td><td class="fig">${one(r.strength)}</td><td class="fig">${u.type === UnitType.Dragon ? `${r.loss.toFixed(2)} dragons` : one(r.loss)}</td><td class="fig">${pct(r.eliminated)}</td></tr>`).join('')}</tbody>
    </table></div>
    <div id="sim-hist"></div>
    <p class="note">${s.n.toLocaleString()} battles. Losses are the troops each side’s units actually lost, after quality, armour and the elimination of units under 20 troops. Retreat squares and advances depend on the map, which isn’t simulated: a unit with nowhere to retreat would be destroyed.</p>
    <p class="note">* Retreats follow Rules bug fixes (on by default). The original game has <a href="bugs.html#combat">a bug</a> that makes a defender <em>less</em> likely to retreat the harder it is hit; “original game” is the same battle with that bug, which also changes how often the attacker retreats, since the attacker only falls back when the defender holds.</p>`;
  // A histogram of each side's losses, in bins.
  const max = Math.max(...s.defLostCounts.keys(), ...s.attLostCounts.keys(), 1);
  const width = Math.max(5, Math.ceil(max / 20 / 5) * 5);
  const bins = Array.from({ length: Math.floor(max / width) + 1 }, (_, i) => i * width);
  const count = (m: Map<number, number>) => bins.map((lo) => [...m].filter(([k]) => k >= lo && k < lo + width).reduce((a, [, v]) => a + v, 0) / s.n * 100);
  barChart($('sim-hist')!, 'How the losses fall', bins.map((lo) => `${lo}–${lo + width - 1}`), [
    { name: 'Attacker', color: ATT, values: count(s.attLostCounts) },
    { name: 'Defender', color: DEF, values: count(s.defLostCounts) },
  ], { xLabel: 'Troops lost in one battle', yLabel: 'Share of battles (%)', yFormat: (v) => `${Math.round(v)}%` });
}

function unitName(u: CombatUnit): string {
  const race = RACES.find(([r]) => r === u.race && r !== Race.None)?.[1];
  const item = u.item ? ITEMS.find(([i]) => i === u.item)?.[1] : undefined;
  const what = u.type === UnitType.Leader ? `leader (rating ${u.rating ?? 0})` : u.type === UnitType.Wizard ? 'wizard'
    : u.type === UnitType.Dragon ? `${u.troops} dragons` : `${u.troops} ${race ? `${race} ` : ''}${TYPE_NAMES[u.type]!.toLowerCase()}`;
  return `${what}, Q${u.quality}${u.fatigue ? `, fatigue ${u.fatigue}` : ''}${item ? `, ${item.toLowerCase()}` : ''}${u.fort ? `, dug in ${u.fort}` : ''}`;
}

// ---------------------------------------------------------------------------------------
// The strength calculator

function calculator(): void {
  const root = $('calc');
  if (!root) return;
  const g = (id: string) => $(id) as HTMLSelectElement & HTMLInputElement;
  const type = g('calc-type'), troops = g('calc-troops'), quality = g('calc-quality'), fatigue = g('calc-fatigue'), item = g('calc-item'),
    race = g('calc-race'), role = g('calc-role'), side = g('calc-side'), terrain = g('calc-terrain'), order = g('calc-order'),
    square = g('calc-square'), fort = g('calc-fort'), lances = g('calc-lances'), gnome = g('calc-gnome'), level = g('calc-level'),
    noOp = g('calc-noop');
  type.replaceChildren(...TYPE_NAMES.map((n, i) => new Option(n, String(i))).filter((_, i) => i !== UnitType.Fleet));
  quality.replaceChildren(...range(0, 7).map((q) => new Option(String(q), String(q))));
  fatigue.replaceChildren(...range(0, 24).map((q) => new Option(String(q), String(q))));
  fort.replaceChildren(...range(0, 7).map((q) => new Option(String(q), String(q))));
  item.replaceChildren(...ITEMS.map(([v, n]) => new Option(n, String(v))));
  race.replaceChildren(...RACES.map(([v, n]) => new Option(n, String(v))));
  terrain.replaceChildren(...TERRAIN_NAMES.map((n, i) => new Option(n, String(i))).filter((_, i) => i !== Terrain.Coast && i !== Terrain.Sea && i !== Terrain.Maelstrom));
  square.replaceChildren(...ATT_SQUARES.map((s, i) => new Option(s.label, String(i))));
  order.replaceChildren(...DEF_ORDERS.map((n, i) => new Option(n, String(i))));
  level.replaceChildren(...[1, 2, 3, 4, 5].map((l) => new Option(String(l), String(l))));
  quality.value = '3';
  level.value = '3';
  order.value = '1';

  const draw = () => {
    const t = Number(type.value), r = Number(role.value) as 0 | 1;
    const sq = ATT_SQUARES[Number(square.value)]!;
    const u: CombatUnit = {
      type: t, troops: clamp(Number(troops.value), 1, t === UnitType.Dragon ? 30 : 511), quality: Number(quality.value),
      fatigue: Number(fatigue.value), item: Number(item.value), race: Number(race.value), fort: Number(fort.value),
      op: noOp.checked ? 0 : 1, terrain: sq.terrain, tile: sq.tile,
    };
    const ownSide = Number(side.value) as 0 | 1;
    const steps = strengthSteps(u, {
      role: r, attacker: (r === 1 ? ownSide : 1 - ownSide) as 0 | 1, terrain: Number(terrain.value), defOrder: Number(order.value),
      attOrder: 2, level: Number(level.value), enemyLances: lances.checked ? 1 : 0, gnome: Number(gnome.value) as 0 | 1 | 2,
    });
    for (const id of ['calc-fort-label', 'calc-order-label']) $(id)!.hidden = r !== 0;
    for (const id of ['calc-square-label', 'calc-noop-label']) $(id)!.hidden = r !== 1;
    $('calc-lances-label')!.hidden = t !== UnitType.Dragon;
    const max = Math.max(...steps.map((s) => s.value), 1);
    const out = $('calc-steps')!;
    out.replaceChildren(...steps.map((s, i) => {
      const li = document.createElement('li');
      const prev = i ? steps[i - 1]!.value : 0;
      li.innerHTML = `<span class="label">${s.label}</span><span class="bar"><i style="width:${(s.value / max) * 100}%"></i></span><span class="fig">${one(s.value)}${i && prev ? ` <em>(${s.value >= prev ? '+' : '−'}${one(Math.abs(s.value - prev))})</em>` : ''}</span>`;
      return li;
    }));
    $('calc-total')!.textContent = one(steps[steps.length - 1]?.value ?? 0);
  };
  for (const e of [type, troops, quality, fatigue, item, race, role, side, terrain, order, square, fort, lances, gnome, level, noOp]) {
    e.addEventListener('change', draw);
    e.addEventListener('input', draw);
  }
  draw();
}

// ---------------------------------------------------------------------------------------

charts();
simulator();
calculator();
