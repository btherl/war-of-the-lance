// Random but guided players for the differential tests: they choose keys from what the
// engine waits for, so that the original and the engine get the same keys.

import { COUNTRY_DATA, COUNTRY_INDEX, TU, UD } from '../engine/state/block';
import type { StateBlock } from '../engine/state/block';
import { directionOffset } from '../engine/state/map';
import { type KeyWait, Module } from '../engine/rules/context';

/** Direction keys 1–8 (N, NE, E, SE, S, SW, W, NW); the digits do the same. */
export const DIR_KEYS = ['', 'I', 'O', 'K', ',', 'M', 'N', 'J', 'U'];
export const DIGITS = ['', '8', '9', '6', '3', '2', '1', '4', '7'];
export const ARROWS = ['J', 'K', 'M', 'I', '\x08', '\x15', '\x0a', '\x0b'];

export type Rng = (n: number) => number;

/** The squares of a side's units on the map. */
export function squares(s: StateBlock, side: number): [number, number][] {
  const out: [number, number][] = [];
  for (let slot = 0; slot < 180 - side * 20; slot++) {
    const a = UD + (slot + side * 180) * 4;
    if (s.peek(a) !== 255) out.push([s.peek(a), s.peek(a + 1)]);
  }
  return out;
}

/** A key that steps from (x, y) towards (tx, ty), or undefined when there. */
export function towards(s: StateBlock, x: number, y: number, tx: number, ty: number, digits: boolean): string | undefined {
  if (x === tx && y === ty) return undefined;
  let best = 1, bestD = Infinity;
  for (let d = 1; d <= 8; d++) {
    const [dx, dy] = directionOffset(s, d);
    const dist = Math.max(Math.abs(x + dx - tx), Math.abs(y + dy - ty));
    if (dist < bestD) { bestD = dist; best = d; }
  }
  return (digits ? DIGITS : DIR_KEYS)[best];
}

const weighted = (r: Rng, w: number[]) => {
  let x = r(w.reduce((a, b) => a + b, 0));
  for (let i = 0; i < w.length; i++) if ((x -= w[i]!) < 0) return i;
  return 0;
};

/** Which option the movement player goes for in one of D's menus (never MAP; SAVE with weight `save`). */
function pickMovementOption(r: Rng, title: string, options: readonly string[], save = 0): number {
  switch (title) {
    case 'MOVEMENT': return weighted(r, [30, 40, 8, 5, 7, 0, 10]);
    case 'MENU': return weighted(r, [15, save, 40, 45]);
    case 'COMMENCE COMBAT?': return weighted(r, [80, 20]);
    case 'UNIT': {
      const w: Record<string, number> = { MOVE: 35, EXIT: 10, ATTACK: 15, NEXT: 10, ITEM: 15, '(UN)LOAD': 20, PATROL: 5 };
      return weighted(r, options.map((o) => w[o] ?? 1));
    }
    case 'TRANSPORT': return weighted(r, [3, 5, 3, 1]);
    case 'LOAD UNIT?': case 'TRANSFER TO UNIT?': return weighted(r, [3, 5, 2]);
    default: return r(options.length);
  }
}

/**
 * A guided random player for module D: it steers the cursor to its units (or an enemy's,
 * for RECON and attack targets), moves them a few squares, and tries every menu.
 * `side()` is the side moving.
 */
export function movementPlayer(r: Rng, s: () => StateBlock, side: () => number = () => 1, save = 0) {
  let target: [number, number] | undefined;
  let steps = 0;
  let goal: number | undefined;
  let goalTitle = '';
  let loaded = false; // a unit was just loaded: unload it
  let atEnemy = false; // the cursor went to an enemy: RECON
  return (wait: KeyWait): string => {
    if (r(100) < 4) return ['A', ' ', ...ARROWS][r(10)]!; // noise
    switch (wait.kind) {
      case 'space':
        return ' ';
      case 'cursor': {
        if (!target) {
          const st = s();
          atEnemy = wait.prompt === 'MOVE CURSOR' && r(4) === 0;
          const enemy = wait.prompt === 'SELECT TARGET' || atEnemy;
          const list = squares(st, enemy ? 1 - side() : side());
          const near = enemy ? list.filter(([x, y]) => Math.max(Math.abs(x - wait.x), Math.abs(y - wait.y)) <= 2) : list;
          const pool = near.length && r(4) ? near : list;
          target = pool.length ? pool[r(pool.length)]! : [wait.x, wait.y];
        }
        const k = towards(s(), wait.x, wait.y, target[0], target[1], r(2) === 0);
        if (k && r(20)) return k;
        target = undefined;
        return ' ';
      }
      case 'direction':
        steps++;
        if (steps > 2 + r(8)) { steps = 0; return ' '; }
        return (r(2) ? DIR_KEYS : DIGITS)[1 + r(8)]!;
      case 'menu': {
        steps = 0;
        const n = wait.options.length;
        if (goal === undefined || goalTitle !== wait.title) {
          goalTitle = wait.title;
          goal = pickMovementOption(r, wait.title, wait.options, save);
          const unload = wait.options.indexOf('(UN)LOAD');
          if (wait.title === 'UNIT' && loaded && unload >= 0 && r(4)) goal = unload;
          if (wait.title === 'TRANSPORT' && loaded && r(4)) goal = r(3) ? 2 : 0;
          if (wait.title === 'MOVEMENT' && atEnemy && r(3)) goal = 2;
        }
        if (wait.selected === goal || n <= 1) {
          goal = undefined;
          if (wait.title === 'LOAD UNIT?' && wait.selected === 1) loaded = true;
          if (wait.title === 'UNLOAD' || (wait.title === 'TRANSPORT' && wait.selected === 3)) loaded = false;
          if (wait.title === 'MOVEMENT') atEnemy = false;
          return ' ';
        }
        if (wait.title === 'UNITS') return 'M';
        return r(4) ? 'K' : ARROWS[r(ARROWS.length)]!;
      }
    }
    return ' ';
  };
}

/** The country at (x, y) (27: none), from the country map (as E's L5D5A means it). */
export function countryAt(s: StateBlock, x: number, y: number): number {
  let p = COUNTRY_DATA + s.peek(COUNTRY_INDEX + x) + 255 * (x > 39 ? 1 : 0);
  let covered = 0;
  for (;;) {
    const b = s.peek(p);
    p++;
    const run = Math.floor(b / 32);
    const code = b - run * 32;
    covered = 1 + (covered + run) + 15 * (code === 30 ? 1 : 0);
    if (code === 31) return 27;
    if (!(y >= covered)) return code === 30 ? 27 : code;
  }
}

/** The item that leaves each of E's menus (diplomacy.ts: L7526, L7ACA, L7804, L7E94, L6DEB). */
const E_EXITS: Record<string, number> = { PLAYER: 3, DIPLOMATS: 4, ALLY: 0, 'DECLARE WAR': 0, DEPLOY: 1 };

/**
 * A player for the whole game (the driver): random choices everywhere, with a cap on the
 * keys per phase, after which it heads for the exit (the last item of a menu without
 * names, EXIT/END/COMBAT in named ones, MENU → COMBAT → YES in D). SAVE (module G, with
 * `savePlayer`) only with a `save` weight (against 100 for the rest of D's MENU).
 */
export function gamePlayer(r: Rng, s: () => StateBlock,
  opts: { movementKeys?: number; otherKeys?: number; display?: number; save?: number } = {}) {
  const movementKeys = opts.movementKeys ?? 120;
  const otherKeys = opts.otherKeys ?? 30;
  const display = opts.display ?? 0.3;
  let module = -1;
  let keys = 0;
  const save = opts.save ?? 0;
  let mover = movementPlayer(r, s, () => s().peek(TU + 1), save);
  let saver = savePlayer(r);
  let last: { title: string; selected: number; key: string } | undefined;

  const exitKey = (wait: KeyWait): string => {
    if (wait.kind === 'cursor' && module === Module.Diplomacy) return deployKey(wait);
    if (wait.kind !== 'menu') return ' ';
    const go = (i: number) => (wait.selected === i ? ' ' : wait.selected < i ? 'K' : 'J');
    if (module === Module.Movement) {
      if (wait.title === 'MOVEMENT') return wait.selected === 6 ? ' ' : 'J';
      if (wait.title === 'MENU') return go(0);
      if (wait.title === 'COMMENCE COMBAT?') return go(1);
      if (wait.title === 'MOVE') return go(0);
      if (wait.title === 'UNITS') return wait.selected === wait.options.length - 1 ? ' ' : 'M';
      const exit = wait.options.indexOf('EXIT');
      return exit >= 0 ? go(exit) : ' ';
    }
    // E's menus have no names; their exits (DIPLOMATS: not the last item for the Highlord,
    // whose last is DECLARE WAR; ALLY and DECLARE WAR: NO).
    const eExit = module === Module.Diplomacy ? E_EXITS[wait.title] : undefined;
    if (eExit !== undefined) return go(eExit);
    if (wait.options.length === 0) {
      const stuck = last && last.title === wait.title && last.key === 'K' && last.selected === wait.selected;
      return stuck ? ' ' : 'K';
    }
    const exit = wait.options.findIndex((o) => /EXIT|^END|COMBAT/.test(o));
    if (exit >= 0) return go(exit);
    if (wait.title === 'DISPLAY BATTLE?') return go(r(100) < display * 100 ? 1 : 0);
    if (wait.options.length === 2 && wait.options[0] === 'NO' && wait.options[1] === 'YES') return go(0);
    return ' ';
  };

  // E's cursor: deploying a unit takes space only on a legal square of its own nation
  // (L5C68), so head for a square of the nation it starts in, try it, and try another if
  // it is refused. (E's map view also has a cursor: space there just goes back.)
  let deploy: { nation: number; target?: [number, number]; tries: number } | undefined;
  const deployKey = (wait: Extract<KeyWait, { kind: 'cursor' }>): string => {
    const st = s();
    deploy ??= { nation: countryAt(st, wait.x, wait.y), tries: 0 };
    if (!deploy.target) {
      const own: [number, number][] = [];
      for (let x = 0; x < 64; x++) for (let y = 0; y < 48; y++) if (countryAt(st, x, y) === deploy.nation) own.push([x, y]);
      deploy.target = own.length && deploy.nation !== 27 ? own[r(own.length)]! : [wait.x, wait.y];
    }
    const [tx, ty] = deploy.target;
    const k = deploy.tries++ < 60 ? towards(st, wait.x, wait.y, tx, ty, r(2) === 0) : undefined;
    // (Sometimes a step aside, when the way is blocked.)
    if (k) return r(5) ? k : DIR_KEYS[1 + r(8)]!;
    deploy.target = undefined;
    deploy.tries = 0;
    return ' ';
  };

  const choose = (wait: KeyWait): string => {
    if (wait.kind !== 'cursor') deploy = undefined;
    if (module === Module.Save) return saver(wait);
    if (module === Module.Movement) {
      if (keys > movementKeys) return exitKey(wait);
      // Never SAVE; MAP is fine.
      return mover(wait);
    }
    if (keys > otherKeys) return exitKey(wait);
    switch (wait.kind) {
      case 'space': return r(10) ? ' ' : ARROWS[r(ARROWS.length)]!;
      case 'cursor':
        if (module === Module.Diplomacy) return deployKey(wait);
        return r(3) ? DIR_KEYS[1 + r(8)]! : ' ';
      case 'direction': return r(3) ? DIR_KEYS[1 + r(8)]! : ' ';
      case 'menu': {
        if (wait.title === 'DISPLAY BATTLE?') return exitKey(wait);
        return r(3) ? ARROWS[r(ARROWS.length)]! : ' ';
      }
    }
    return ' ';
  };

  return (wait: KeyWait, m: number): string => {
    if (m !== module) {
      module = m;
      keys = 0;
      if (m === Module.Movement) mover = movementPlayer(r, s, () => s().peek(TU + 1), save);
      if (m === Module.Save) saver = savePlayer(r);
    }
    keys++;
    let key = choose(wait);
    // No SAVE (module G) unless asked for.
    if (!save && key === ' ' && wait.kind === 'menu' && wait.title === 'MENU' && wait.selected === 1) key = 'K';
    last = wait.kind === 'menu' ? { title: wait.title, selected: wait.selected, key } : undefined;
    return key;
  };
}

/**
 * A player for module U (the opening menu): NEW GAME, then random changes to the options
 * (each option's space steps it on), then I) PLAY GAME. Never SAVED GAME (it needs a save
 * disk in the original's drive).
 */
export function openingPlayer(r: Rng) {
  // How many times to step each option A)–H) on; then I).
  const steps = [r(2), r(2), r(4), r(6), r(6), r(5), r(5), r(5)];
  return (wait: KeyWait): string => {
    if (wait.kind !== 'menu') return ' ';
    if (wait.title === 'NEW OR SAVED GAME') return wait.selected === 0 ? ' ' : 'J';
    if (wait.title !== 'OPTIONS') return ' ';
    const i = steps.findIndex((n) => n > 0);
    const want = i < 0 ? 8 : i;
    if (wait.selected === want) {
      if (i >= 0) steps[i]!--;
      return ' ';
    }
    // Down (M, ↓) mostly, sometimes up (I, ↑) the long way round.
    return r(5) ? (r(2) ? 'M' : '\x0a') : (r(2) ? 'I' : '\x0b');
  };
}

/**
 * A player for module G (the save menu): SAVE GAME mostly, with names old and new (some
 * bad), CATALOG DISK, DELETE FILE now and then, and EXIT after a few. Never INIT DISK
 * (formatting needs a cycle-timed drive in the headless Apple).
 */
export function savePlayer(r: Rng) {
  const names = ['GAME', 'WAR', 'LANCE1', 'X', 'TURN9'];
  const bad = ['1A', 'ABCDEFGHI', 'A B', ''];
  let actions = 0;
  let goal: number | undefined;
  let typing: string[] = [];
  return (wait: KeyWait): string => {
    switch (wait.kind) {
      case 'menu': {
        if (goal === undefined) {
          goal = actions++ >= 1 + r(3) ? 4 : [0, 0, 0, 0, 1, 2][r(6)]!;
          const name = r(8) ? names[r(names.length)]! : bad[r(bad.length)]!;
          typing = [...name, '\r'];
        }
        if (wait.selected === goal) {
          goal = undefined;
          return ' ';
        }
        return r(4) ? 'M' : 'I';
      }
      case 'text':
        return typing.shift() ?? '\r';
      default:
        return ' ';
    }
  };
}
