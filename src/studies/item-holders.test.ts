// Which units can hold an item safely: an item held by an eliminated unit
// is lost (combat.md, Part 2, step 6: clearing a unit zeroes its item with its troops). In a
// land battle a big unit (infantry, cavalry, Draconians) is eliminated below 20 troops, and
// every unit of a side destroyed outright (its loss reaching its troops less 10) is eliminated with it. This
// measures how often that happens to a defending stack, by its terrain, its size and the
// attackers' troops, with the combat model (module H's rules, src/rules/combat/model.ts).
//
// Runs only with STUDY=1: STUDY=1 npx vitest run src/studies/item-holders.test.ts

import { describe, it } from 'vitest';
import fs from 'node:fs';
import { type CombatUnit, Race, resolve, Terrain, UnitType } from '../rules/combat/model';
import { rndFrom } from '../site/simulate';

const BATTLES = 4000;
const inf = (troops: number, quality = 3): CombatUnit => ({ type: UnitType.Infantry, troops, quality, race: Race.Human });
/** Each terrain, and the defender's strength in percent when surrounded (module F: 35–54, + 15 for a city, + 30 for a tower or fort). */
const TERRAINS: [string, Terrain, number?][] = [
  ['grass', Terrain.Grassland], ['forest', Terrain.Forest], ['mountain', Terrain.Mountain], ['port city', Terrain.PortCity],
  ['fortified city', Terrain.FortifiedCity], ['tower', Terrain.Tower], ['fortress', Terrain.Fortress], ['dwarven fort', Terrain.DwarvenFort],
  ['city, surrnd', Terrain.FortifiedCity, 60], ['fortress, srnd', Terrain.Fortress, 75],
];

/** Per cent of battles in which: the stack is destroyed outright; the weakest unit is eliminated; the stack retreats. */
function run(defenders: CombatUnit[], attackers: CombatUnit[], terrain: Terrain, seed: number, surround = 100) {
  const rnd = rndFrom(seed);
  let destroyed = 0, weakest = 0, retreats = 0;
  const w = defenders.reduce((m, d, i) => (d.troops < defenders[m]!.troops ? i : m), 0);
  for (let i = 0; i < BATTLES; i++) {
    const r = resolve({ attacker: 0, attackers, defenders, terrain, defOrder: 1, attOrder: 2, level: 3, turn: 8, surround }, rnd);
    if (r.destroyed) destroyed++;
    if (r.defenders[w]!.eliminated) weakest++;
    if (r.defRetreats) retreats++;
  }
  const pc = (n: number) => (100 * n / BATTLES).toFixed(1).padStart(5);
  return `${pc(destroyed)} ${pc(weakest)} ${pc(retreats)}`;
}

describe.skipIf(!process.env.STUDY)('study', () => it('item holders: when a defending stack is eliminated', () => {
  const out: string[] = [];
  const say = (s: string) => { out.push(s); console.log(s); };
  const dragons = (n: number): CombatUnit => ({ type: UnitType.Dragon, troops: n, quality: 3 });
  for (const [label, defenders] of [
    ['one infantry of 200', [inf(200)]],
    ['two infantry of 200', [inf(200), inf(200)]],
    ['three infantry of 200', [inf(200), inf(200), inf(200)]],
    ['200 + 200 + a weak one of 60', [inf(200), inf(200), inf(60)]],
    ['200 + 200 + one of 100', [inf(200), inf(200), inf(100)]],
  ] as [string, CombatUnit[]][]) {
    const troops = defenders.reduce((a, d) => a + d.troops, 0);
    say(`\n${label} (${troops} troops), STAND against HEAVY. Each cell: destroyed outright %, weakest unit eliminated %, retreats %`);
    for (const withDragons of [false, true]) {
      say(withDragons ? '  attackers: infantry of 200 and 3 dragons (Attack)' : '  attackers: infantry of 200');
      const ratios = [1, 2, 3, 4, 6, 8];
      say(`  ${'terrain'.padEnd(15)}${ratios.map((r) => `${r}× troops`.padStart(18)).join('')}`);
      TERRAINS.forEach(([name, terrain, surround], ti) => {
        const cells = ratios.map((ratio, ri) => {
          const n = Math.max(1, Math.round((ratio * troops) / 200));
          const attackers = [...Array.from({ length: n }, () => inf(200)), ...(withDragons ? [dragons(3)] : [])];
          return run(defenders, attackers, terrain, 1000 + ti * 10 + ri, surround).padStart(18);
        });
        say(`  ${name.padEnd(15)}${cells.join('')}`);
      });
    }
  }
  fs.mkdirSync('local', { recursive: true });
  fs.writeFileSync('local/item-holders.txt', out.join('\n') + '\n');
}, 600_000));
