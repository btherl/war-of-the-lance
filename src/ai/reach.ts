// Where a unit can move, for the computer player: module D's step rules (src/rules/movement/
// steps.ts, docs/rules/movement-steps.md), which change nothing, so the AI can ask them
// thousands of times, searched over the map. reach.test.ts checks them against module D, driven
// by its keys.
//
// Not modelled: a fleet stopped by an enemy patrol (so a fleet's reach is an upper bound); and a
// citadel that ends over the sea (stop value 1), which D's stop check lets stay where reach marks
// the square as no end (so a citadel's end squares are a lower bound).
// Modelled from module D itself: a fleet in the Maelstrom can't move, and one entering it stops.

import { StateBlock, unitArray } from '../engine/state/block';
import { Terrain, terrainAt } from '../engine/state/map';
import { readUnit, type Side, UnitType } from '../engine/state/units';
import { stepRule as dStepRule } from '../rules/movement/steps';
import type { MapTablesApi as MapTables, Mover, SlotRef, SquareLook, Step } from '../engine/api';

export type { Mover, Step } from '../engine/api';

/** The mover for unit `unit` as it is in the state. */
export function moverOf(s: StateBlock, unit: number): Mover {
  const u = readUnit(s, unit);
  return { side: (s.peek(unitArray(6) + unit) % 3) as Side, unit, type: u.type, nation: u.nation, carrying: u.carrying };
}

/**
 * The units on the map, indexed by square, for the steps of one search (the state doesn't
 * change during it): each square's units as DRAW.F's unitsInSquare lists them (Highlord
 * first, each in slot order), and whether a square is in the enemy's zone of control as its
 * zoneOfControl finds it (an enemy unit in the square or next to it, on a square whose map
 * byte has the occupied flag), worked out the first time it is asked. Scanning every slot for
 * each step was most of the AI's time.
 */
export class MoveIndex implements SquareLook {
  private readonly w: number;
  private readonly squares: (SlotRef[] | undefined)[];
  /** Enemy units in the square (by `side`'s sight, as sidesPresent: enemy units always count), on an occupied square. */
  private readonly enemy: Uint8Array;
  /** 0 not yet known, 1 in enemy ZOC, 2 not. */
  private readonly zocs: Uint8Array;

  constructor(s: StateBlock, private readonly t: MapTables, side: Side) {
    this.w = t.maxX + 1;
    const n = this.w * (t.maxY + 1);
    this.squares = new Array<SlotRef[] | undefined>(n);
    this.enemy = new Uint8Array(n);
    this.zocs = new Uint8Array(n);
    for (const sd of [0, 1] as Side[]) {
      for (let slot = 0; slot < t.slotCounts[sd]; slot++) {
        const a = t.positionBase + (slot + (sd ? t.slotCounts[0] : 0)) * 4;
        const x = s.peek(a), y = s.peek(a + 1);
        if (x > t.maxX || y > t.maxY) continue;
        const i = y * this.w + x;
        (this.squares[i] ??= []).push({ side: sd, slot });
        if (sd !== side && (s.memory((t.mapBase + i) & 0xffff) & 0x80) !== 0) this.enemy[i] = 1;
      }
    }
  }

  /** The units in (x, y), as unitsInSquare lists them. */
  units(x: number, y: number): readonly SlotRef[] {
    return this.squares[y * this.w + x] ?? [];
  }

  /** Whether (x, y) is in the enemy's zone of control (zoneOfControl's total is not 0). */
  zoc(x: number, y: number): boolean {
    const i = y * this.w + x;
    if (!this.zocs[i]) {
      let found = false;
      for (let dy = -1; dy <= 1 && !found; dy++) for (let dx = -1; dx <= 1 && !found; dx++) {
        const cx = x + dx, cy = y + dy;
        if (cx >= 0 && cx <= this.t.maxX && cy >= 0 && cy <= this.t.maxY && this.enemy[cy * this.w + cx]) found = true;
      }
      this.zocs[i] = found ? 1 : 2;
    }
    return this.zocs[i] === 1;
  }
}

/**
 * `look` with more squares in the enemy's zone of control (`extraZoc`, where the enemy could be)
 * and more squares holding enemy units (`blocked`, where the enemy could stand).
 */
export function lookWith(look: SquareLook, side: Side, extraZoc?: (x: number, y: number) => boolean,
  blocked?: (x: number, y: number) => boolean): SquareLook {
  if (!extraZoc && !blocked) return look;
  // (A blocked square lists an enemy unit first, so the step is illegal at its first test of
  // the square's units, as before.)
  const enemy: SlotRef = { side: (1 - side) as Side, slot: 0 };
  return {
    units: (x, y) => (blocked?.(x, y) ? [enemy, ...look.units(x, y)] : look.units(x, y)),
    zoc: (x, y) => look.zoc(x, y) || (extraZoc?.(x, y) ?? false),
  };
}

/**
 * One step in direction `dir` (1–8) from (x, y) with `op` operation points left, `moved`
 * if the unit has already moved this turn: D's step rules (src/rules/movement/steps.ts,
 * docs/rules/movement-steps.md), with the squares' units and zones of control from a
 * MoveIndex unless `look` is given.
 */
export function stepRule(s: StateBlock, t: MapTables, m: Mover, x: number, y: number, dir: number, op: number, moved: boolean,
  look: SquareLook = new MoveIndex(s, t, m.side)): Step {
  return dStepRule(s, t, m, x, y, dir, op, moved, look);
}

/** Where a unit can get to this turn. */
export interface Reach {
  /** The most operation points left on reaching (x, y), or −1 if it can't. */
  opLeft(x: number, y: number): number;
  /** Whether the unit can end its move on (x, y) (its own square included). */
  canEnd(x: number, y: number): boolean;
  /** The directions (1–8) of the steps to (x, y) by the best way (most OP left), or undefined. */
  path(x: number, y: number): number[] | undefined;
}

/**
 * Every square unit `m` can reach from (x, y) with `op` operation points, by the movement
 * rules of stepRule. After the first step, more OP left never goes less far, so the
 * search keeps the most OP left for each square (best first). The first step is special:
 * a unit that hasn't moved may always take one legal step, whatever it costs.
 * `extraZoc` adds squares to treat as in enemy zone of control (where the enemy could be),
 * `blocked` squares to treat as holding enemy units (where the enemy could stand).
 */
export function reach(s: StateBlock, t: MapTables, m: Mover, x: number, y: number, op: number,
  extraZoc?: (x: number, y: number) => boolean, blocked?: (x: number, y: number) => boolean): Reach {
  const w = t.maxX + 1, h = t.maxY + 1;
  const left = new Int16Array(w * h).fill(-1);
  const end = new Uint8Array(w * h);
  // The step that best reached each square: the square it came from, and its direction.
  const prev = new Int32Array(w * h).fill(-1);
  const dirTo = new Uint8Array(w * h);
  left[y * w + x] = op;
  end[y * w + x] = 1;
  // A max-queue on OP left, in buckets (one per OP value up to the allowance).
  const buckets: number[][] = Array.from({ length: Math.max(0, op) + 1 }, () => []);
  // Wizards move for nothing: their OP is never spent (movement-steps.md, "Paying for the step").
  const paid = (cost: number) => (m.type === UnitType.Wizard ? 0 : cost);
  // A fleet in the Maelstrom can't move (module D asks it no direction); one that enters it
  // stops there (docs/rules/movement.md).
  const fleet = m.type === UnitType.Fleet;
  const stops = (px: number, py: number) => fleet && terrainAt(s, px, py) === Terrain.Maelstrom;
  const look = lookWith(new MoveIndex(s, t, m.side), m.side, extraZoc, blocked);
  if (!stops(x, y)) for (let d = 1; d <= 8; d++) {
    const st = stepRule(s, t, m, x, y, d, op, false, look);
    if (!st.legal) continue;
    const i = st.y * w + st.x, l = op - paid(st.cost);
    if (!st.cantStop) end[i] = 1;
    if (l > left[i]!) { left[i] = l; prev[i] = y * w + x; dirTo[i] = d; if (!stops(st.x, st.y)) buckets[l]!.push(i); }
  }
  // (A wizard's steps all leave the same OP, so its one bucket is taken first in, first out:
  // breadth first, the fewest steps. Last in, first out, its paths wandered all over the map.)
  const fifo = m.type === UnitType.Wizard;
  for (let l = op; l >= 1; l--) {
    const bucket = buckets[l]!;
    let head = 0;
    while (fifo ? head < bucket.length : bucket.length) {
      const i = fifo ? bucket[head++]! : bucket.pop()!;
      if (left[i] !== l) continue; // (a better arrival was found since)
      const cx = i % w, cy = (i - cx) / w;
      for (let d = 1; d <= 8; d++) {
        const st = stepRule(s, t, m, cx, cy, d, l, true, look);
        if (!st.legal) continue;
        const j = st.y * w + st.x, nl = l - paid(st.cost);
        if (!st.cantStop) end[j] = 1;
        if (nl > left[j]!) {
          left[j] = nl;
          prev[j] = i;
          dirTo[j] = d;
          if (nl > 0 && !stops(st.x, st.y)) buckets[nl]!.push(j);
        }
      }
    }
  }
  return {
    opLeft: (px, py) => (px < 0 || px >= w || py < 0 || py >= h ? -1 : left[py * w + px]!),
    canEnd: (px, py) => px >= 0 && px < w && py >= 0 && py < h && end[py * w + px] === 1,
    path: (px, py) => {
      if (px < 0 || px >= w || py < 0 || py >= h || left[py * w + px]! < 0) return undefined;
      const dirs: number[] = [];
      for (let i = py * w + px; i !== y * w + x; i = prev[i]!) dirs.unshift(dirTo[i]!);
      return dirs;
    },
  };
}
