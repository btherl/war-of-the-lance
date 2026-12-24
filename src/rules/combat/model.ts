// The combat model, written from docs/rules/combat.md (Part 3): a land battle as module H resolves
// it, with module F's side bonuses, worked out from plain units. No context, no state block, no
// map and no screen: the units and the circumstances come in as a Battle, the strengths, the
// losses and who retreats go out as a BattleResult. The site's combat page and the computer
// Whitestone use it. Every formula with a division, a fraction or a draw is a FAC chain, as the
// doc writes it; sums, products and comparisons of whole numbers are plain arithmetic. Nothing is
// kept between calls: each depends on its arguments alone (and resolve on its rnd).

import { fac } from '../../engine/applesoft/fac';
import type { Battle, BattleResult, CombatUnit, StrengthBattle, StrengthStep, UnitResult } from '../../model/types';

export * from '../../model/types';

const yes = (b: boolean): number => (b ? 1 : 0);

/** "A new draw times 100, stored". */
const hundred = (r: number): number => fac(r).mul(100).st();

/** A unit's fields with their defaults ("The defaults"), used as given otherwise. */
interface Fields {
  type: number;
  troops: number;
  quality: number;
  item: number;
  fatigue: number;
  race: number;
  fort: number;
  op: number;
  rating: number;
  terrain: number;
  tile: number;
}

const fields = (u: CombatUnit): Fields => ({
  type: u.type,
  troops: u.troops,
  quality: u.quality,
  item: u.item ?? 0,
  fatigue: u.fatigue ?? 0,
  race: u.race ?? 22,
  fort: u.fort ?? 0,
  op: u.op ?? 1,
  rating: u.rating ?? 0,
  terrain: u.terrain ?? 0,
  tile: u.tile ?? 0,
});

// ---- The small functions ------------------------------------------------------------------------

/** Whether terrain t is a fortified square: above 8 and below 19, and neither 13 nor 17. */
export function isFortified(t: number): boolean {
  return t > 8 && t < 19 && t !== 13 && t !== 17;
}

/** The defender's terrain bonus in percent on terrain t, before any halving. */
export function terrainBonus(t: number): number {
  switch (t) {
    case 1: case 2: case 3: return 30;
    case 4: case 6: return 50;
    case 5: case 9: case 14: case 18: return 150;
    case 15: return 300;
    case 16: return 200;
    default: return 0;
  }
}

/** The battle's loss percentage for posture p (3 × the defender's order + the attacker's). */
export function postureLossPercent(posture: number): number {
  const p = posture;
  return 100 + 50 * yes(p === 8) - 60 * yes(p === 4) - 70 * yes(p === 2 || p === 6) - 80 * yes(p === 1)
    - 90 * yes(p === 3) - 95 * yes(p === 0);
}

/** F's side bonus for one side, with or without its dragons ordered to attack. */
export function sideBonus(list: CombatUnit[], dragonsAttack: boolean): number {
  let b = 0;
  // Adding with type ty and item it (combat-setup.md, step 10); the fatigue and rating are a leader's own.
  const add = (ty: number, it: number, fatigue: number, rating: number) => {
    if (ty === 9) b = b + 30;
    if (ty === 5) b = b + 30;
    if (it > 0) b = b + 10 + 10 * yes(it === 7) - 10 * yes(it === 4 && b > 19);
    if (ty === 7) {
      const f = 100 - 2 * fatigue;
      b = b + fac(100).divInto(f).mul(rating).int().st();
    }
    if (b > 200) b = 200;
  };
  if (dragonsAttack && list.some((u) => u.type === 5)) add(5, 0, 0, 0);
  for (const unit of list) {
    const u = fields(unit);
    const item = u.type === 2 ? 0 : u.item;
    if ((item >= 3 && item <= 8) || item === 13) add(u.type, item, u.fatigue, u.rating);
    if (u.type === 7 || u.type === 9) add(u.type, 0, u.fatigue, u.rating);
  }
  return b;
}

// ---- A unit's strength ----------------------------------------------------------------------------

/** What a unit's strength depends on besides the unit. */
interface Circumstances {
  role: number;
  side: number;
  /** The battle terrain. */
  terrain: number;
  /** The orbs in the battle (0 in strengthSteps). */
  orbs: number;
  enemyLances: number;
  /** The gnome value: 0 without a device, 2 failed, 4 worked. */
  g: number;
  /** The defender's order as given. */
  defOrder: number;
  surround: number;
  level: number;
  event: number;
}

interface Strength {
  s: number;
  turnedAway: boolean;
  steps: StrengthStep[];
}

/** u's strength, step by step (H 4, steps 3 to 19, with the model's operands). */
function strengthOf(unit: CombatUnit, c: Circumstances, rnd: (() => number) | null): Strength {
  const u = fields(unit);
  const { role, side, terrain: t, event: e } = c;
  const { type, troops, quality } = u;
  const steps: StrengthStep[] = [];
  const step = (label: string, value: number) => steps.push({ label, value });
  // 1. The orb.
  if (c.orbs > 0 && type === 5 && rnd) {
    const r = hundred(rnd());
    if (!(r > 30 + 5 * quality)) {
      step('Turned away by a dragon orb', 1);
      return { s: 1, turnedAway: true, steps };
    }
  }
  // 2. Citadels, leaders and wizards.
  if (type === 6) {
    step('Citadels fight at strength 1', 1);
    return { s: 1, turnedAway: false, steps };
  }
  if (type === 7 || type === 9) {
    step('Leaders and wizards fight at strength 1 (they help through the side bonus)', 1);
    return { s: 1, turnedAway: false, steps };
  }
  // 3. The base (a dragon's first s is worked out and dropped).
  const d = type === 3 || type === 4 ? 2 : 1;
  let s = fac(d).divInto(quality).mul(troops).st();
  if (type === 5) {
    s = fac(100).mul(troops).st();
    step('100 per dragon', s);
    if (c.enemyLances === 0) {
      s = fac(100).mul(troops).add(s).st();
      step('Another 100 per dragon: the enemy has no lances', s);
    }
  } else {
    step(d === 2 ? 'Troops × quality ÷ 2 (pegasi and griffons)' : 'Troops × quality', s);
  }
  // 4. Fatigue, recorded only when it changes the strength.
  const before = s;
  const p = 100 - 4 * u.fatigue;
  s = fac(100).divInto(p).mul(s).st();
  if (s !== before) step(`Fatigue ${u.fatigue}: × ${p}%`, s);
  // 5. No OP.
  if (role === 1 && u.op === 0) {
    s = fac(5).divInto(4).mul(s).st();
    step('No operation points left: × 0.8', s);
  }
  // 6. The event.
  if (!(e < 9 || e === 10 - side || e === 12 - side)) {
    const up = e < 11;
    s = fac(10).divInto(8 + 4 * yes(up)).mul(s).st();
    step(up ? 'Event: × 1.2' : 'Event: × 0.8', s);
  }
  // 7. The terrain, with the defender's order as given.
  if (role === 0) {
    let bonus = terrainBonus(t);
    if (bonus > 50 && (c.defOrder === 0 || c.defOrder === 2)) bonus = fac(2).divInto(bonus).st();
    const x = fac(bonus).add(100).st();
    s = fac(100).divInto(x).mul(s).st();
    if (bonus > 0) step(`Terrain: + ${bonus}%`, s);
  }
  // 8. Open terrain (a defender's own square is the battle terrain).
  const own = role === 0 ? t : u.terrain;
  const tunnel = t === 5 || t === 15 || own === 5 || own === 15;
  if ((type === 1 || type === 3 || type === 4 || type === 5) && !tunnel) {
    s = fac(10).divInto(11).mul(s).st();
    step('Open terrain (cavalry, pegasi, griffons, dragons): × 1.1', s);
  }
  // 9. A lance.
  if (type !== 2 && (u.item === 8 || u.item === 9 || u.item === 10)) {
    s = fac(2).mul(s).st();
    step('Dragonlance: × 2', s);
  }
  // 10. Dug in (the fix `dig-in` off).
  if (role === 0) {
    s = fac(10).divInto(10 + 3 * u.fort).add(s).st();
    step(`Dug in (fort level ${u.fort}): + ${(10 + 3 * u.fort) / 10}`, s);
  }
  // 11. Gnome technology.
  if (c.g > 0 && side === 1 && (type === 0 || type === 1 || type === 8)) {
    s = fac(2).divInto(c.g).mul(s).st();
    step(c.g === 4 ? 'Gnome technology worked: × 2' : 'Gnome technology failed: × 1', s);
  }
  // 12. Surrounded.
  if (role === 0 && c.surround !== 100) {
    s = fac(100).divInto(c.surround).mul(s).st();
    step(`Surrounded: × ${c.surround}%`, s);
  }
  // 13. Races, on the battle terrain.
  if ((u.race === 9 || u.race === 12) && t === 3) {
    s = fac(10).divInto(12).mul(s).st();
    step('Ogres and dwarves in the mountains: × 1.2', s);
  }
  if ((u.race === 13 || u.race === 14) && t === 2) {
    s = fac(10).divInto(13).mul(s).st();
    step('Elves and kender in the forest: × 1.3', s);
  }
  // 14. The level, always multiplied, recorded when not × 1.
  const L = c.level;
  const f = side === 0 ? 7 + L : 13 - L;
  s = fac(10).divInto(f).mul(s).st();
  if (f !== 10) step(`Level of play ${L}: ${side === 0 ? 'Highlord' : 'Whitestone'} × ${f / 10}`, s);
  // 15. The attacker's square.
  if (role === 1) {
    if (u.terrain === 7) {
      s = fac(2).divInto(s).st();
      step('Attacking from a river: × 0.5', s);
    }
    if (u.terrain === 8) {
      s = fac(10).divInto(7).mul(s).st();
      step('Attacking from a stream: × 0.7', s);
    }
    const k = yes(u.tile === 19 || u.tile === 20) + 2 * yes(u.tile === 21 || u.tile === 22);
    if (k > 0) {
      s = fac(10).divInto(3 + 2 * k).mul(s).st();
      step(`Attacking from a bridge: × ${(3 + 2 * k) / 10}`, s);
    }
    if (type === 5 && (t === 9 || t === 14 || t === 15 || t === 16 || t === 18)) {
      s = fac(10).divInto(7).mul(s).st();
      step('A dragon attacking a city, tower or fort: × 0.7', s);
    }
  }
  return { s, turnedAway: false, steps };
}

/** The steps of u's strength in these circumstances (no orb, so no draw). */
export function strengthSteps(u: CombatUnit, b: StrengthBattle): StrengthStep[] {
  return strengthOf(u, {
    role: b.role,
    side: b.role === 1 ? b.attacker : 1 - b.attacker,
    terrain: b.terrain,
    orbs: 0,
    enemyLances: b.enemyLances ?? 0,
    g: 2 * (b.gnome ?? 0),
    defOrder: b.defOrder,
    surround: b.surround ?? 100,
    level: b.level ?? 3,
    event: b.event ?? 0,
  }, null).steps;
}

// ---- resolve --------------------------------------------------------------------------------------

/** A side's totals (H 2's counting, with no cargo lists); gnome is summed over both sides. */
interface Totals {
  units: number;
  troops: number;
  big: number;
  dragons: number;
  lances: number;
  fliers: number;
  fleets: number;
  orbs: number;
  gnome: number;
}

function totalsOf(list: CombatUnit[]): Totals {
  const t: Totals = { units: 0, troops: 0, big: 0, dragons: 0, lances: 0, fliers: 0, fleets: 0, orbs: 0, gnome: 0 };
  for (const unit of list) {
    const u = fields(unit);
    const { type, troops } = u;
    const item = type === 2 ? 0 : u.item;
    t.units = t.units + 1;
    t.troops = t.troops + troops;
    t.big = t.big + troops * yes(type < 2 || type === 8);
    t.dragons = t.dragons + troops * yes(type === 5);
    t.lances = t.lances + yes(item === 8 || item === 9 || item === 10);
    t.fliers = t.fliers + troops * yes(type === 3 || type === 4 || type === 5);
    t.fleets = t.fleets + troops * yes(type === 2);
    t.gnome = t.gnome + yes(item === 1 || item === 5 || item === 11);
    t.orbs = t.orbs + yes(item === 2 || item === 6 || item === 12);
  }
  return t;
}

/** Resolves one land battle, drawing on rnd. */
export function resolve(b: Battle, rnd: () => number): BattleResult {
  const defenders = b.defenders;
  const attackers = b.attackers;
  const attSide = b.attacker;
  const defSide = 1 - attSide;
  const defDragonOrder = b.defDragons ?? 0;
  const attDragonOrder = b.attDragons ?? 0;
  const level = b.level ?? 3;
  const event = b.event ?? 0;
  const surround = b.surround ?? 100;
  const computer = b.computer ?? [false, false];
  const advance = b.advance ?? true;
  const fixRetreat = b.fixRetreat ?? false;
  const terrain = b.terrain;

  // 1. The start.
  const turn = b.turn ?? 8;
  const winter = yes(turn % 5 === 0);
  const eventScale = 10 + 2 * yes(event === 7) - 3 * yes(event === 8);
  let defOrder = b.defOrder;
  const attOrder = b.attOrder;

  // 2. The bonuses, then the side totals.
  const holdsDragon = (list: CombatUnit[]) => list.some((u) => u.type === 5 && u.troops > 0);
  const defBonus = sideBonus(defenders, holdsDragon(defenders) && defDragonOrder === 1);
  const attBonus = sideBonus(attackers, holdsDragon(attackers) && attDragonOrder === 1);
  const D = totalsOf(defenders);
  const A = totalsOf(attackers);

  // 3. Gnome technology.
  let g = 0;
  if (D.gnome + A.gnome > 0) {
    const r = hundred(rnd());
    g = 2 + 2 * yes(r > 40);
  }

  // 4. The strengths and the odds; the defenders first.
  const orbs = D.orbs + A.orbs;
  const circumstances = (role: number): Circumstances => ({
    role,
    side: role === 1 ? attSide : defSide,
    terrain,
    orbs,
    enemyLances: role === 0 ? A.lances : D.lances,
    g,
    defOrder: b.defOrder,
    surround,
    level,
    event,
  });
  const defStrengths = defenders.map((u) => strengthOf(u, circumstances(0), rnd));
  let defStrength = 0;
  for (const x of defStrengths) defStrength = fac(x.s).add(defStrength).st();
  defStrength = fac(100).divInto(100 + defBonus).mul(defStrength).int().st();
  const attStrengths = attackers.map((u) => strengthOf(u, circumstances(1), rnd));
  let attStrength = 0;
  for (const x of attStrengths) attStrength = fac(x.s).add(attStrength).st();
  attStrength = fac(100).divInto(100 + attBonus).mul(attStrength).int().st();
  let odds: number;
  const fifth = fac(5).divInto(attStrength).st();
  if (fifth > defStrength) {
    odds = 500;
  } else {
    odds = fac(defStrength).divInto(attStrength).mul(100).int().st();
    if (odds < 50) odds = 50;
    // The fleets' rule: the computer's defending fleets retreat. Every later step reads this.
    if (computer[defSide] && Math.abs(D.fleets - D.troops) < 5 && D.fleets > 0) defOrder = 0;
  }

  // 5. The losses (the fixes `attacker-losses` and `dragon-losses` off).
  const size = fac(3).divInto(A.troops - D.big).subFrom(A.troops).st();
  let minimal = 0;
  if (Math.abs(D.dragons - D.troops) < 10 && D.dragons > 0 && (defDragonOrder === 0 || defOrder === 0)) minimal++;
  if (Math.abs(A.dragons - A.troops) < 10 && A.dragons > 0 && (attDragonOrder === 0 || attOrder === 0)) minimal++;
  if (Math.abs(D.fleets - D.troops) < 20 && D.fleets > 0 && A.fliers === 0) minimal++;
  if (Math.abs(A.fleets - A.troops) < 20 && A.fleets > 0 && D.fliers === 0) minimal++;
  if (Math.abs(D.fliers - D.troops) < 10 && D.fliers > 0 && A.fliers === 0 && defOrder === 0) minimal++;
  if (Math.abs(A.fliers - A.troops) < 10 && A.fliers > 0 && D.fliers === 0 && attOrder === 0) minimal++;
  const roll = fac(rnd()).mul(10).add(20).int().st();
  const base = fac(yes(A.dragons > 0)).mul(30 + 15 * A.dragons).add(size).st();
  let attLoss = fac(100).divInto(roll).mul(base).int().st();
  const pct = minimal > 0 ? 1 : postureLossPercent(3 * defOrder + attOrder);
  attLoss = fac(winter).mul(100).add(100).divInto(pct).mul(attLoss).st();
  attLoss = fac(10).divInto(eventScale).mul(attLoss).int().st();
  let defLoss = fac(150).divInto(odds).mul(attLoss).int().st() + 2 * D.dragons;
  const near = fac(10).subFrom(D.troops).st();
  const destroyed = defLoss >= near;
  if (destroyed) {
    const quarter = fac(4).divInto(D.troops).st();
    const r = rnd();
    attLoss = fac(5).divInto(D.troops).mul(r).add(quarter).int().st();
    defLoss = D.troops;
  } else {
    const r = rnd();
    attLoss = fac(10).divInto(attLoss).mul(r).add(attLoss).int().st();
    const r2 = rnd();
    defLoss = fac(10).divInto(defLoss).mul(r2).add(defLoss).int().st();
  }

  // 6. Spreading the losses: the defenders, then the attackers (doomed is always 0).
  const spread = (list: CombatUnit[], strengths: Strength[], role: number): UnitResult[] => {
    const side = role === 1 ? attSide : defSide;
    const own = role === 0 ? D : A;
    const enemy = role === 0 ? A : D;
    let sideLoss = role === 0 ? defLoss : attLoss;
    const sideTroops = own.troops;
    let dragonsLost = 0;
    let leadersLost = 0;
    let saved = 0;
    return list.map((unit, i): UnitResult => {
      const u = fields(unit);
      const { type, troops, quality } = u;
      const { s: strength, turnedAway } = strengths[i]!;
      const unchanged = { strength, loss: 0, troopsAfter: troops, eliminated: false, fatigueAfter: u.fatigue, qualityUp: false, turnedAway };
      if (troops === 0) return unchanged;
      const before = troops;
      let loss = fac(sideTroops).divInto(troops).mul(sideLoss).int().st();
      const wiped = yes(sideLoss >= sideTroops);
      if (type === 6) return unchanged;
      if (type === 2) {
        // A fleet: its share of its side's fleets × n, capped by both orders whatever its role.
        let ownFleets = own.fleets;
        if (ownFleets === 0) ownFleets = ownFleets + 1;
        const t = fac(175).divInto(enemy.fliers).st();
        let n = fac(3).divInto(enemy.dragons).add(t).st();
        if (n > 2) {
          const r = rnd();
          n = fac(2).subFrom(n).mul(r).add(3).st();
        }
        let cap = 1 + 4 * defOrder + 3 * attOrder;
        if (attOrder === 0) cap = fac(2).divInto(cap).st();
        if (n > cap) n = cap;
        const t3 = fac(ownFleets).divInto(troops).mul(n).st();
        loss = fac(rnd()).mul(2).add(t3).int().st();
      } else {
        let t = fac(rnd()).mul(3).st();
        t = fac(yes(enemy.troops > 100)).mul(t).add(1).st();
        loss = fac(100).divInto(130 - 10 * quality).mul(loss).add(t).int().st();
        saved = yes(leadersLost > 0);
        if (u.item > 9) {
          const f = 7 + side - 2 * yes(side === 0 && enemy.dragons > 0);
          loss = fac(10).divInto(f).mul(loss).add(1).int().st();
        }
      }
      if (type === 7 || type === 9) {
        const r = hundred(rnd());
        let h = fac(2).divInto(quality).st();
        h = fac(wiped).mul(10).subFrom(h).st();
        const limit = fac(0).mul(100).subFrom(h).add(87 + type).st();
        if (saved === 1 || r < limit) loss = 0;
      }
      if ((type === 7 || type === 9) && loss > 0) leadersLost = leadersLost + 1;
      if (wiped === 1 && type !== 2) {
        sideLoss = sideTroops * 5;
        if (loss > 0) loss = troops;
      }
      let fatigue = u.fatigue;
      if (type === 5) {
        // The dragon's losses: a dragon lost is a loss of 1.
        const a = fac(rnd()).mul(200).st();
        let risk = 15 * yes(dragonsLost > 3) + 20 * yes(enemy.lances > 0) + 10 * yes(sideTroops < 50);
        if (computer[side]) risk = fac(3).divInto(2).mul(risk).st();
        loss = 0;
        const safe = role === 1 && enemy.lances === 0 && D.dragons === 0 && (A.big > 400 || dragonsLost > 0 || D.troops < 50);
        if (!safe) {
          if (D.dragons > 0 && A.dragons > 0) {
            const share = fac(A.dragons).add(D.dragons).divInto(own.dragons).mul(200).st();
            loss = yes(a > share);
          }
          if (!(role === 1 && dragonsLost > 0 && defLoss >= D.troops)) {
            const order = role === 0 ? defDragonOrder : attDragonOrder;
            const exposed = wiped === 1 || enemy.lances > 0 || order === 1;
            const r = hundred(rnd());
            const lim = fac(risk).subFrom(95).st();
            if (exposed && r > lim) loss = 1;
            dragonsLost = dragonsLost + loss;
          }
        }
      } else if (type !== 7 && type !== 9) {
        // The retreat reduction, for the side ordered to retreat (fleets included).
        const order = role === 0 ? defOrder : attOrder;
        if (wiped === 0 && order === 0) {
          loss = fac(100).divInto(120 - 2 * quality - 50 * yes(type === 1)).mul(loss).int().st();
          fatigue = fatigue + 2;
        }
      }
      fatigue = fatigue + 4;
      if (fatigue > 24) fatigue = 24;
      // Experience.
      const r = rnd();
      const v = fac(6).divInto(turn).add(98).mul(r).st();
      const up = v > 94 && quality < 7 && (type === 0 || type === 1 || type === 7 || type === 8);
      let troopsAfter = troops - loss;
      const eliminated = troopsAfter < 1 + 19 * yes(type === 0 || type === 1 || type === 3 || type === 4 || type === 8);
      if (eliminated) {
        troopsAfter = 0;
        loss = before;
      }
      return { strength, loss, troopsAfter, eliminated, fatigueAfter: fatigue, qualityUp: up && !eliminated, turnedAway };
    });
  };
  const defResults = spread(defenders, defStrengths, 0);
  const attResults = spread(attackers, attStrengths, 1);

  // 7. Who retreats.
  let defRetreats = false;
  let attRetreats = false;
  const leaders = defenders.filter((u) => u.type === 7 || u.type === 9).length;
  const left = defResults.filter((u) => u.troopsAfter > 0).length;
  if (leaders === left && attOrder > 0) defRetreats = true;
  const fortified = isFortified(terrain);
  if (defOrder === 0 || defLoss >= D.troops) defRetreats = true;
  if (attOrder === 0) {
    attRetreats = true;
  } else {
    if (!(defLoss < D.troops && fortified)) {
      // The draw comes before the share's division.
      const h = fac(9).divInto(D.troops).st();
      const r = hundred(rnd());
      const share = fac(D.troops).divInto(defLoss).mul(160).st();
      if (defLoss > h && (fixRetreat ? r < share : r > share)) defRetreats = true;
    }
    if (!defRetreats && !fortified) {
      const half = fac(2).divInto(A.troops).st();
      const third = fac(3).divInto(A.troops).st();
      const r = hundred(rnd());
      if (attLoss > half || (attLoss > third && r > 70)) attRetreats = true;
    }
  }

  // 8. The chance of attacking again (no draw).
  let attackAgain = 0;
  const ogres = attackers.some((u) => u.race === 9 || u.race === 12);
  const blocked = (terrain === 3 && !ogres) || terrain === 7 || terrain > 18;
  if (defRetreats && !attRetreats && advance && !blocked) {
    const strong = yes(A.troops + 6 * A.dragons > 10 * D.troops);
    const chance = 20 * attOrder - 10 * defOrder + 100 * strong + 30 * yes(defLoss >= D.troops);
    attackAgain = chance < 0 ? 0 : chance > 100 ? 100 : chance;
  }

  // 9. The result.
  return {
    defBonus,
    attBonus,
    defStrength,
    attStrength,
    odds,
    defLoss,
    attLoss,
    destroyed,
    gnome: g === 0 ? 0 : g === 4 ? 2 : 1,
    defenders: defResults,
    attackers: attResults,
    defRetreats,
    attRetreats,
    attackAgain,
  };
}
