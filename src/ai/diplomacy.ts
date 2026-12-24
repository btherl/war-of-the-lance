// Whitestone's diplomacy (docs/whitestone-strategy.md, priority 2), played through module
// E's screens. It knows what those screens show a human: each neutral nation's AG (its
// allegiance in nine bands), AL (the alliance chance as L, M or H) and DR (the rating
// points Whitestone's own diplomats send it), and Whitestone's own diplomats (rating, home,
// mission); not the raw numbers, nor the Highlord's diplomats.
//
// Each turn module E allows one alliance attempt (success or failure ends that part), then
// reassigning diplomats. The AI asks the eligible nation with the best chance, then moves
// its diplomats onto its target nations in priority order, up to 25 points each.
//
// What a diplomat is worth (diplomacy.md, Part 3): each turn it moves its mission's allegiance
// INT((100 + e × (rating + bonus) × RND + 250 × RND) / 250), e the allegiance (or 200 less
// it, past neutral). On average that is exactly 0.4 + e × (rating + bonus) / 500: every
// diplomat brings 0.4 whatever its rating, and the 25-point limit counts ratings only. So
// with `pack`, each target in turn gets the diplomats that move it most within 25 points
// (more of them can beat higher ratings), not the first that fit.

import type { DeployDriver } from './deploy';
import { NA, StateBlock, TU } from '../engine/state/block';
import type { KeyWait } from '../engine/rules/context';

/** Module E's lists in the NAT.DAT area while it runs (diplomacy.ts). */
const DIPLOMAT_LIST = NA;
const NEUTRALS = NA + 36;
const CHANCES = NA + 60;
const POINTS = NA + 134;

export interface DiplomacyParams {
  /** Ask a nation to ally each turn. */
  alliances: boolean;
  /** Move the diplomats. */
  diplomats: boolean;
  /**
   * The nations in order of priority: for the diplomats' targets, and alliances of equal
   * chance. A group ([a, b]) is taken the easier first (the lower AG).
   */
  priority: (number | number[])[];
  /** Diplomats go only to nations at this AG or more (those below lean Whitestone's way already). */
  diplomatMinAg: number;
  /** Never sent diplomats. */
  exclude?: number[];
  /**
   * After the priority list, diplomats go to any other neutral nation at this AG or less
   * (within reach), the easiest first; undefined: to none outside the list.
   */
  swayAg?: number;
  /**
   * Pack each target, in order, with the diplomats that move it most within 25 points
   * (`packDiplomats`), moving none unless that is better than the missions as they are;
   * the driver then makes as many passes as the moves need. Without, the first that fit.
   */
  pack?: boolean;
}

/**
 * First guesses (the marching nations first, then the ones that change the war):
 * Palanthus, Zhakar, Thorbardin, Qualinesti, Tarsis, Gunthar, Caergoth, Northern Ergoth,
 * Hylo, the Maelstrom, Vingaard, Kaolyn, Lemish, Throtyl, Goodlund, Kothas, Mithas.
 */
export const DEFAULT_DIPLOMACY: DiplomacyParams = {
  alliances: true, diplomats: true, diplomatMinAg: 3,
  priority: [15, 24, 21, 16, 20, 3, 1, 14, 4, 10, 23, 5, 9, 22, 2, 8, 11],
};

/**
 * The priorities. Zhakar first (strategically the most important), then
 * Palanthus and the Maelstrom (their fleets: the Highlord usually has 12, the minotaurs'
 * eight and Sanction's four, against Gunthar's and Northern Ergoth's four once Silvanesti's
 * are lost; these two even it to 14), then whichever of Qualinesti and Tarsis is easier
 * (Qualinesti's fliers, medium troops, an unimportant place; Tarsis's many low-quality
 * troops, an important place). Never Thorbardin (its dwarves are too slow to reach the
 * battle unless won very early). Then any nation still within reach (AG 6 or less), the
 * easiest first. Diplomats stay on a nation until it reaches AG 3: at 4 it can be asked to
 * ally, but isn't safe, as the Highlord's diplomats may be pulling it back.
 */
export const PRIORITY_DIPLOMACY: DiplomacyParams = {
  alliances: true, diplomats: true, diplomatMinAg: 4,
  priority: [24, 15, 10, [16, 20]], exclude: [21], swayAg: 6,
};

/** A neutral nation as the status screen shows it. */
export interface Neutral { nation: number; ag: number; al: number; dr: number }
/** One of Whitestone's diplomats as the diplomat screen shows it (`index`: its number in the game). */
export interface Diplomat { index: number; rating: number; mission: number }

/** AG (diplomacy.md, Part 6): 1 fully Whitestone … 9 fully Highlord; 4 or less may be asked to ally (allegiance under 90). */
export function agBand(a: number): number {
  return 1 + [19, 39, 59, 89, 109, 139, 159, 179].filter((t) => a > t).length;
}

/** AL (diplomacy.md, Part 6): 0 L (chance 30 or less), 1 M (to 70), 2 H. */
export function alBand(chance: number): number {
  return (chance > 30 ? 1 : 0) + (chance > 70 ? 1 : 0);
}

/** The priority list as it stands, its groups put in order (the lower AG first). */
function order(p: DiplomacyParams, neutrals: Neutral[]): number[] {
  const ag = (nation: number) => neutrals.find((n) => n.nation === nation)?.ag ?? 10;
  return p.priority.flatMap((e) => (Array.isArray(e) ? [...e].sort((a, b) => ag(a) - ag(b)) : [e]));
}

const rank = (list: number[], nation: number) => {
  const i = list.indexOf(nation);
  return i < 0 ? list.length : i;
};

/** The nation to ask to ally this turn: AG 4 or less, the best AL, then by priority. */
export function chooseAlly(neutrals: Neutral[], p: DiplomacyParams): number | undefined {
  if (!p.alliances) return undefined;
  const list = order(p, neutrals);
  const eligible = neutrals.filter((n) => n.ag <= 4)
    .sort((a, b) => b.al - a.al || rank(list, a.nation) - rank(list, b.nation) || a.ag - b.ag);
  return eligible[0]?.nation;
}

/**
 * The diplomats' targets in order: the priority list's nations at `diplomatMinAg` or more,
 * in order; then (with `swayAg`) any other within reach, the easiest first; never the excluded.
 */
function targetsOf(neutrals: Neutral[], p: DiplomacyParams): number[] {
  const list = order(p, neutrals);
  const open = neutrals.filter((n) => n.ag >= p.diplomatMinAg && !p.exclude?.includes(n.nation));
  const listed = open.filter((n) => list.includes(n.nation)).map((n) => n.nation).sort((a, b) => rank(list, a) - rank(list, b));
  const rest = p.swayAg === undefined
    ? open.filter((n) => !list.includes(n.nation)).map((n) => n.nation).sort((a, b) => rank(list, a) - rank(list, b))
    : open.filter((n) => !list.includes(n.nation) && n.ag <= p.swayAg!).sort((a, b) => a.ag - b.ag).map((n) => n.nation);
  return [...listed, ...rest];
}

/** e for each AG band (the middle of its allegiances; e falls away from neutral both ways). */
const EFFECT = [0, 10, 30, 50, 75, 95, 75, 50, 30, 10];

/** A diplomat's expected shift a turn on a nation at AG `ag` (no favourable event). */
export function diplomatShift(ag: number, rating: number): number {
  return 0.4 + (EFFECT[ag]! * rating) / 500;
}

/**
 * Each diplomat's mission (in list order). Without `pack`: the first target with room for
 * its rating. With it, `packDiplomats`.
 */
export function planDiplomats(neutrals: Neutral[], diplomats: Diplomat[], p: DiplomacyParams): number[] {
  if (!p.diplomats) return diplomats.map((d) => d.mission);
  if (p.pack) return packDiplomats(neutrals, diplomats, p);
  const points = new Map<number, number>();
  for (const n of neutrals) points.set(n.nation, n.dr);
  const targets = targetsOf(neutrals, p);
  return diplomats.map((d) => {
    if (points.has(d.mission)) points.set(d.mission, points.get(d.mission)! - d.rating);
    const to = targets.find((t) => points.get(t)! + d.rating <= 25) ?? d.mission;
    if (points.has(to)) points.set(to, points.get(to)! + d.rating);
    return to;
  });
}

/**
 * Each diplomat's mission (in list order), packed: each target in turn gets the diplomats
 * left that move it most within 25 points (`diplomatShift`), those already there first
 * when it's all the same (one target at a time, the next from those left). The rest stay,
 * unless on a target (its points are planned) or on a nation won over (AG below
 * `diplomatMinAg`, until it is back up): then to another neutral with room. Nobody moves
 * unless that moves the targets more, the first target first, or must leave a nation won
 * over; else the missions as they are.
 */
export function packDiplomats(neutrals: Neutral[], diplomats: Diplomat[], p: DiplomacyParams): number[] {
  const targets = targetsOf(neutrals, p);
  const agOf = (nation: number) => neutrals.find((n) => n.nation === nation)!.ag;
  const plan = diplomats.map((d) => d.mission);
  const left = new Set(diplomats.map((_, i) => i));
  type Pick = { shift: number; stay: number; set: number[] };
  const better = (a: Pick, b: Pick | undefined) => !b || a.shift > b.shift + 1e-9 || (Math.abs(a.shift - b.shift) <= 1e-9 && a.stay > b.stay);
  for (const t of targets) {
    // The best pick for each total of ratings up to 25 (a knapsack).
    let best: (Pick | undefined)[] = Array.from({ length: 26 }, (_, sum) => (sum === 0 ? { shift: 0, stay: 0, set: [] } : undefined));
    for (const i of left) {
      const d = diplomats[i]!;
      const next = [...best];
      for (let sum = 0; sum + d.rating <= 25; sum++) {
        const b = best[sum];
        if (!b) continue;
        const c = { shift: b.shift + diplomatShift(agOf(t), d.rating), stay: b.stay + (d.mission === t ? 1 : 0), set: [...b.set, i] };
        if (better(c, next[sum + d.rating])) next[sum + d.rating] = c;
      }
      best = next;
    }
    let top = best[0]!;
    for (const b of best) if (b && better(b, top)) top = b;
    for (const i of top.set) { plan[i] = t; left.delete(i); }
  }
  // The rest must leave a target (its points are planned) and a nation already won over
  // (below `diplomatMinAg`: they would only waste allegiance it loses on joining), for a
  // neutral with room that is neither.
  const wonOver = (nation: number) => neutrals.some((n) => n.nation === nation && n.ag < p.diplomatMinAg);
  const points = new Map(neutrals.map((n) => [n.nation, 0]));
  const leaving = (i: number) => left.has(i) && (targets.includes(plan[i]!) || wonOver(plan[i]!));
  plan.forEach((m, i) => { if (points.has(m) && !leaving(i)) points.set(m, points.get(m)! + diplomats[i]!.rating); });
  let mustMove = false;
  for (const i of left) {
    const d = diplomats[i]!;
    if (!leaving(i)) continue;
    if (wonOver(d.mission)) mustMove = true;
    const to = neutrals.find((n) => !targets.includes(n.nation) && !wonOver(n.nation) && !p.exclude?.includes(n.nation) && points.get(n.nation)! + d.rating <= 25);
    if (to) { plan[i] = to.nation; points.set(to.nation, points.get(to.nation)! + d.rating); }
  }
  // Only when that moves the targets more than the missions as they are, or some must leave
  // a nation won over.
  const shifts = (missions: number[]) => targets.map((t) => diplomats.reduce((a, d, i) => a + (missions[i] === t ? diplomatShift(agOf(t), d.rating) : 0), 0));
  const now = shifts(diplomats.map((d) => d.mission)), then = shifts(plan);
  const k = now.findIndex((v, j) => Math.abs(v - then[j]!) > 1e-9);
  return mustMove || (k >= 0 && then[k]! > now[k]!) ? plan : diplomats.map((d) => d.mission);
}

/** The neutral nations in module E's list order, as the status screen shows them. */
export function readNeutrals(s: StateBlock): Neutral[] {
  const count = Array.from({ length: 25 }, (_, n) => Math.floor(s.peek(TU + 607 + n) / 50)).filter((st) => st === 2).length;
  return Array.from({ length: count }, (_, k) => {
    const nation = s.peek(NEUTRALS + k);
    return { nation, ag: agBand(s.peek(TU + 582 + nation)), al: alBand(s.peek(CHANCES + k)), dr: s.peek(POINTS + nation) };
  });
}

/** Whitestone's diplomats in module E's list order (those of nations allied to Whitestone). */
export function readDiplomats(s: StateBlock): Diplomat[] {
  const out: Diplomat[] = [];
  for (let i = 0; i <= 49; i++) {
    const b = s.peek(TU + 458 + i);
    const tens = Math.floor(b / 10);
    if (tens < 2 || tens > 3 || Math.floor(s.peek(TU + 607 + Math.floor(i / 2)) / 50) !== 1) continue;
    out.push({ index: i, rating: b - tens * 10, mission: s.peek(TU + 334 + i) });
  }
  void DIPLOMAT_LIST;
  return out;
}

/** Menu items by position (module E's menus carry no names in their key waits). */
const PLAYER = { country: 0, ally: 1, exit: 3 };
const DIPLOMATS = { country: 0, next: 1, transfer: 2, exit: 4 };

/**
 * Presses module E's keys for Whitestone's turn of diplomacy: one alliance attempt, then
 * each diplomat in turn sent to its planned mission. A new one for each visit to module E.
 */
export class DiplomacyDriver {
  private ally: number | undefined;
  private allyDone = false;
  private plan: number[] | undefined;
  private diplomat = 0;
  /** The neutral nation the COUNTRY menu was last left on, and the one wanted next. */
  private selected: number | undefined;
  private want: number | undefined;
  /** The diplomat last transferred (a refused transfer is not tried again). */
  private tried = -1;

  /** `deploy`: who presses the DEPLOY step when a nation joins (without, EXIT: the units stay where they start). */
  constructor(private readonly p: DiplomacyParams, private readonly deploy?: DeployDriver) {}

  key(wait: KeyWait, s: StateBlock): string {
    const d = this.deploy?.key(wait, s);
    if (d !== undefined) return d;
    if (wait.kind !== 'menu') return ' ';
    const go = (i: number) => (wait.selected === i ? ' ' : wait.selected < i ? 'K' : 'J');
    switch (wait.title) {
      case 'PLAYER': {
        if (!this.allyDone && this.ally === undefined) this.ally = chooseAlly(readNeutrals(s), this.p);
        if (this.allyDone || this.ally === undefined) return go(PLAYER.exit);
        if (this.selected !== this.ally) { this.want = this.ally; return go(PLAYER.country); }
        const k = go(PLAYER.ally);
        if (k === ' ') this.allyDone = true;
        return k;
      }
      case 'ALLY': return go(1); // YES
      case 'DEPLOY': return go(1); // EXIT: the units stay where they start (no deploy driver)
      case 'COUNTRY': {
        const k = readNeutrals(s).findIndex((n) => n.nation === this.want);
        const key = go(k < 0 ? wait.selected : k);
        if (key === ' ') this.selected = s.peek(NEUTRALS + wait.selected);
        return key;
      }
      case 'DIPLOMATS': {
        const list = readDiplomats(s);
        this.plan ??= planDiplomats(readNeutrals(s), list, this.p);
        if (this.p.pack) return this.packed(wait, s, list, go);
        const d = list[this.diplomat];
        if (!d) return go(DIPLOMATS.exit);
        const target = this.plan[this.diplomat];
        // (Once tried, never again: a refused transfer leaves the mission as it was.)
        if (target !== undefined && d.mission !== target && this.tried !== this.diplomat) {
          if (this.selected !== target) { this.want = target; return go(DIPLOMATS.country); }
          const k = go(DIPLOMATS.transfer);
          if (k === ' ') this.tried = this.diplomat;
          return k;
        }
        if (this.diplomat + 1 >= list.length) return go(DIPLOMATS.exit);
        const k = go(DIPLOMATS.next);
        if (k === ' ') this.diplomat++;
        return k;
      }
    }
    return ' ';
  }

  /** Transfers pressed for each diplomat (a refused one is tried again only after others moved). */
  private transfers = new Map<number, number>();
  /** Where a diplomat waits (parked) while its target is full, by diplomat. */
  private parked = new Map<number, number>();
  /** Diplomats parked this visit (at most one each). */
  private parks = 0;

  /**
   * The DIPLOMATS menu with a packed plan: round the list (NEXT wraps) as often as the
   * moves need, each when its target has room; when none has, one waits elsewhere (two
   * full targets swapping diplomats). EXIT when all are done, or nothing more can move.
   */
  private packed(wait: Extract<KeyWait, { kind: 'menu' }>, s: StateBlock, list: Diplomat[], go: (i: number) => string): string {
    const neutrals = readNeutrals(s);
    const room = (nation: number, rating: number) => {
      const n = neutrals.find((x) => x.nation === nation);
      return !!n && n.dr + rating <= 25;
    };
    const goal = (i: number) => this.parked.get(i) ?? this.plan![i]!;
    const pending = (i: number) => this.plan![i] !== undefined && list[i]!.mission !== this.plan![i] && (this.transfers.get(i) ?? 0) < 3;
    const movable = (i: number) => pending(i) && list[i]!.mission !== goal(i) && room(goal(i), list[i]!.rating);
    for (const [i, at] of this.parked) if (list[i]?.mission === at) this.parked.delete(i); // (parked: on to its target)
    const all = list.map((_, i) => i);
    if (!all.some(pending)) return go(DIPLOMATS.exit);
    if (!all.some(movable)) {
      // A swap: one that's waiting waits elsewhere (a neutral with room, off the plan's
      // targets), one whose leaving lets another in; the highest rating first.
      const dr = (nation: number) => neutrals.find((x) => x.nation === nation)?.dr ?? 0;
      const targets = new Set(this.plan!);
      const spot = (i: number) => neutrals.find((n) => n.nation !== list[i]!.mission && !targets.has(n.nation) && !this.p.exclude?.includes(n.nation) && n.dr + list[i]!.rating <= 25);
      const frees = (i: number) => all.some((j) => j !== i && pending(j) && goal(j) === list[i]!.mission && dr(list[i]!.mission) - list[i]!.rating + list[j]!.rating <= 25);
      const park = all.filter((i) => pending(i) && !this.parked.has(i) && frees(i) && spot(i)).sort((a, b) => list[b]!.rating - list[a]!.rating)[0];
      if (park === undefined || this.parks >= list.length) return go(DIPLOMATS.exit);
      this.parked.set(park, spot(park)!.nation);
      this.parks++;
    }
    const i = this.diplomat;
    const d = list[i];
    if (!d || !movable(i)) return this.nextDiplomat(go, list);
    if (this.selected !== goal(i)) { this.want = goal(i); return go(DIPLOMATS.country); }
    const k = go(DIPLOMATS.transfer);
    if (k === ' ') this.transfers.set(i, (this.transfers.get(i) ?? 0) + 1);
    return k;
  }

  /** NEXT: the next diplomat (round to the first after the last, as module E does). */
  private nextDiplomat(go: (i: number) => string, list: Diplomat[]): string {
    const k = go(DIPLOMATS.next);
    if (k === ' ') this.diplomat = (this.diplomat + 1) % list.length;
    return k;
  }
}
