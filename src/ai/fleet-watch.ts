// Fleet awareness: where the enemy's fleets are and what they are
// doing. A fleet's main work is transport, so what matters is which fleets are carrying
// troops, where they are going, and where they could land them.
//
// It knows what a player watching the enemy's moves would: each time it looks (at every
// phase of Whitestone's turn, so before and after the enemy's), it follows each visible
// enemy fleet from square to square. A land unit that vanishes next to a fleet (where the
// fleet is now, or was at the last look) has gone aboard: the fleet is loaded, with that
// kind of unit. A land unit that appears next to a loaded fleet has landed. A fleet that
// appears after the first look is a newcomer: a new ally's (Sanction's), or reinforcements.

import { SL, type StateBlock, UD } from '../engine/state/block';
import { countryAt } from '../engine/state/map';
import { nationStatus, NationStatus } from '../engine/state/nations';
import { type Side, SLOTS, UnitType } from '../engine/state/units';
import { iconMeaning } from './knowledge';
import { reach } from './reach';
import { canStand, type Sq } from './front';
import type { MapTablesApi as MapTables } from '../engine/api';

export interface FleetSighting {
  /** Its unit number: the fleet as a watching player follows it. */
  key: number;
  at: Sq;
  /** Where it has been seen, turn by turn. */
  track: { turn: number; at: Sq }[];
  /** Carrying units (one seen to go aboard, none seen to land since), and what kinds. */
  loaded: boolean;
  cargo: UnitType[];
  /** The turn it was first seen, and whether that was after the first look. */
  firstSeen: number;
  newcomer: boolean;
}

/** Kothas and Mithas, the minotaur islands. */
const MINOTAURS = [8, 11];

/** The enemy's fleets, followed from look to look. */
export class FleetWatch {
  private readonly seen = new Map<number, FleetSighting>();
  private lastLand: Map<number, { at: Sq; type?: UnitType }> | undefined;
  private lastFleet = new Map<number, Sq>();
  /** Whether Kothas and Mithas were the Highlord's allies at the last look (the news tells it). */
  private minotaurs: boolean[] | undefined;

  constructor(private readonly viewer: Side) {}

  update(s: StateBlock, t: MapTables, turn: number): void {
    const enemy = (1 - this.viewer) as Side;
    const fleets = new Map<number, Sq>();
    const land = new Map<number, { at: Sq; type?: UnitType }>();
    const ours: Sq[] = [];
    for (const side of [enemy, this.viewer]) for (let slot = 0; slot < SLOTS[side]; slot++) {
      const unit = s.peek(SL + slot + side * 180);
      if (unit === 255) continue;
      const p = UD + (slot + side * 180) * 4;
      const x = s.peek(p), y = s.peek(p + 1);
      if (x > t.maxX || y > t.maxY) continue; // (off the map)
      if (side === this.viewer) { ours.push([x, y]); continue; }
      if (s.peek(p + 3) & 0x80) continue; // (hidden)
      const type = iconMeaning(s.peek(p + 2) - 64 - 17 * enemy).type;
      if (type === UnitType.Fleet) fleets.set(unit, [x, y]);
      else land.set(unit, { at: [x, y], type });
    }
    const first = this.lastLand === undefined;
    // The minotaurs board on their islands as they join, out of sight: a fleet first seen as
    // Kothas or Mithas joins the enemy is taken to be carrying (if it is
    // not, the enemy has thrown away the minotaurs' troops).
    const minotaurs = MINOTAURS.map((n) => nationStatus(s, n) === (enemy === 0 ? NationStatus.AlliedHighlord : NationStatus.AlliedWhitestone));
    const joined = !!this.minotaurs && minotaurs.some((m, i) => m && !this.minotaurs![i]);
    this.minotaurs = minotaurs;
    // The fleets: followed, or new.
    for (const [unit, at] of fleets) {
      const f = this.seen.get(unit);
      if (!f) {
        this.seen.set(unit, { key: unit, at, track: [{ turn, at }], loaded: joined, cargo: [], firstSeen: turn, newcomer: !first });
      } else if (f.at[0] !== at[0] || f.at[1] !== at[1]) {
        f.at = at;
        f.track.push({ turn, at });
      }
    }
    for (const unit of [...this.seen.keys()]) if (!fleets.has(unit)) this.seen.delete(unit); // (sunk, or out of sight)
    if (!first) {
      const near = (a: Sq, b: Sq) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])) <= 1;
      const small = (type?: UnitType) => type === UnitType.Leader || type === UnitType.Wizard;
      const big = (f: FleetSighting) => f.cargo.some((c) => !small(c));
      const beside = (f: FleetSighting, at: Sq) => near(f.at, at) || (this.lastFleet.has(f.key) && near(this.lastFleet.get(f.key)!, at));
      // Gone aboard: vanished next to a fleet, where it is or was; not beside one of ours,
      // where it may have died in battle. A fleet carries one big unit: each goes to a fleet
      // without one. Leaders and wizards go with one that is loaded; beside none, they are
      // not counted (alone, they are not troops, and they also vanish when killed).
      const boarded = [...this.lastLand!].filter(([unit, was]) => !land.has(unit) && !ours.some((o) => near(o, was.at)))
        .sort(([, a], [, b]) => Number(small(a.type)) - Number(small(b.type)));
      for (const [, was] of boarded) {
        const by = [...this.seen.values()].filter((g) => beside(g, was.at));
        const f = small(was.type) ? by.find((g) => g.loaded) : (by.find((g) => !big(g)) ?? by[0]);
        if (f) { f.loaded = true; if (was.type !== undefined) f.cargo.push(was.type); }
      }
      // Landed: appeared next to a loaded fleet.
      for (const [unit, is] of land) {
        if (this.lastLand!.has(unit)) continue;
        const f = [...this.seen.values()].find((g) => g.loaded && near(g.at, is.at) && (small(is.type) || big(g)))
          ?? [...this.seen.values()].find((g) => g.loaded && near(g.at, is.at));
        if (!f) continue;
        const i = f.cargo.indexOf(is.type!);
        if (i >= 0) f.cargo.splice(i, 1);
        if (!small(is.type) || !f.cargo.length) { f.cargo = []; f.loaded = false; }
      }
    }
    this.lastLand = land;
    this.lastFleet = new Map([...fleets]);
  }

  fleets(): FleetSighting[] {
    return [...this.seen.values()];
  }
}

/**
 * Where a loaded fleet could land troops next turn in the viewer's allied countries (behind
 * or along its lines): land squares a unit could stand on next to water the fleet could
 * reach with `op` OP (a fleet's 35–60; the careful guess is the most).
 */
export function landingThreats(s: StateBlock, t: MapTables, viewer: Side, fleet: FleetSighting, op = 60): Sq[] {
  const enemy = (1 - viewer) as Side;
  const m = { side: enemy, unit: 255, type: UnitType.Fleet, nation: 8, carrying: true };
  const r = reach(s, t, m, fleet.at[0], fleet.at[1], op);
  const foot = { side: enemy, unit: 255, type: UnitType.Infantry, nation: 12, carrying: false };
  const out = new Map<string, Sq>();
  for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) {
    if (!(r.canEnd(x, y) || (x === fleet.at[0] && y === fleet.at[1]))) continue;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const q: Sq = [x + dx, y + dy];
      if (q[0] < 0 || q[1] < 0 || q[0] > t.maxX || q[1] > t.maxY || out.has(`${q}`)) continue;
      const c = countryAt(s, q[0], q[1]);
      if (c >= 25 || nationStatus(s, c) !== (viewer === 1 ? NationStatus.AlliedWhitestone : NationStatus.AlliedHighlord)) continue;
      if (canStand(s, t, foot, q[0], q[1])) out.set(`${q}`, q);
    }
  }
  return [...out.values()];
}
