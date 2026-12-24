// Module B, Part 21, written from docs/rules/objectives.md: the route table read from B's DATA
// (items 104 to 243) into NA, then each of the Highlord's units on the map given its target and
// its next square (setWaypoints), a foot unit or leader far from its target by the route between the
// regions (lookUpRoute), from the route strings in B's code. Calls go through the table `waypoints`, so
// that the tests reach them by name.

import { NA, SL, TU } from '../../engine/state/block';
import { type B, TGX, TGY, U8, U9 } from './routines';

/**
 * The route strings, by target region 0 to 11 (regions 7 and 8 share one): for each region the
 * unit is in (0 to 13), two digits naming the route table's entry.
 */
export const ROUTE_STRINGS: readonly string[] = [
  '0407091012131305051206040404',
  '1104091112131305051206040404',
  '0404042222130404040423240404',
  '1010290404040404042929100404',
  '3232290404040404042929320404',
  '0000010203040405050606010404',
  '0000010404040425250404260404',
  '0000012727282704040404260404',
  '0000012727282704040404260404',
  '0000012904130425040404260404',
  '0000011516171819202104010404',
  '0430303132131305333334040404',
];

/** Part 21: the route table, then every Highlord unit's target and next square. */
export function setWaypoints(b: B): void {
  const st = b.st;
  for (let i = 0; i <= 139; i += 1) st.poke(NA + i, b.readData());
  b.side = 0;
  b.forLoop('slot', 0, st.peek(TU + 332), () => {
    b.unit = st.peek(SL + b.slot);
    b.readSlotSquare();
    if (b.unit === 255 || b.px === 255) return;
    b.ox = st.peek(TGX + b.slot);
    b.oy = st.peek(TGY + b.slot);
    b.qx = b.ox;
    b.qy = b.oy;
    b.readUnitType();
    b.measureDistance();
    const t = b.utype;
    if ((t === 0 || t === 1 || t === 7 || t === 8) && b.d >= 2) {
      b.nextX = b.ox;
      b.nextY = b.oy;
      waypoints.lookUpRoute(b);
    }
    if (b.ox === 48 && b.oy === 38 && b.utype !== 5 && b.d > 1) b.ox = 47;
    st.poke(TGX + b.slot, b.ox);
    st.poke(TGY + b.slot, b.oy);
    st.poke(U8 + b.unit, b.qx);
    st.poke(U9 + b.unit, b.qy);
  });
}

/** Part 21: the route from the unit's region (px, py) to the target's (ox, oy); d unchanged. */
export function lookUpRoute(b: B): void {
  const st = b.st;
  b.findRegion();
  b.unitRegion = b.workA;
  b.px = b.ox;
  b.py = b.oy;
  b.findRegion();
  b.workC = b.workA;
  b.qx = b.ox;
  b.qy = b.oy;
  b.workD = 0;
  if (b.workC === 12 || b.workC === 13) {
    b.workD = 4;
  } else {
    b.route = ROUTE_STRINGS[b.workC]!;
    b.workD = Number(b.route.slice(2 * b.unitRegion, 2 * b.unitRegion + 2));
  }
  const e = NA + 4 * b.workD;
  b.ox = st.peek(e);
  b.oy = st.peek(e + 1);
  if (b.ox === 0 || b.oy === 0) {
    b.ox = b.nextX;
    b.oy = b.nextY;
  }
  b.qx = st.peek(e + 2);
  b.qy = st.peek(e + 3);
  if (b.qx === 0 || b.qy === 0) {
    b.qx = b.nextX;
    b.qy = b.nextY;
  }
}

/** The routines, called through this table (so the tests reach them by name). */
export const waypoints = { setWaypoints, lookUpRoute };
