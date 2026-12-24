// Nations (see docs/rules/diplomacy.md and docs/rules/turn.md).

import { StateBlock, TU } from './block';

export const NATIONS = 25; // 0 Blode … 24 Zhakar; 25 Clerist Tower and 26 Soth are special
export const KNIGHT_COUNTRIES = [1, 3, 14, 19] as const; // Caergoth, Gunthar, N. Ergoth, Solanthus
export const NERAKA = 12;
export const SILVANESTI = 18;

export enum NationStatus {
  AlliedHighlord = 0,
  AlliedWhitestone = 1,
  Neutral = 2,
  ConqueredByWhitestone = 3,
  ConqueredByHighlord = 4,
}

/** TU+607+n = status × 50 + low part. */
export function nationStatus(s: StateBlock, n: number): NationStatus {
  return Math.floor(s.peek(TU + 607 + n) / 50);
}

export function nationStatusLow(s: StateBlock, n: number): number {
  return s.peek(TU + 607 + n) % 50;
}

export function setNationStatus(s: StateBlock, n: number, status: NationStatus): void {
  s.poke(TU + 607 + n, status * 50 + nationStatusLow(s, n));
}

/** Allegiance 0 (Whitestone) … 200 (Highlord), 100 neutral. */
export function allegiance(s: StateBlock, n: number): number {
  return s.peek(TU + 582 + n);
}
