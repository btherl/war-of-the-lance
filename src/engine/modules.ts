// The module table: the code the driver runs for each module. Every module is clean-room code
// (NEW_MODULES, src/rules/): Y and Z (the title and the accelerator menu), U (the opening
// menus), G (saving), P (the news), Q (the turn start), S (the status screens), F (the battle
// orders), H (the land battle), I (the battle display), J (the sea battles), D (the movement
// phase), W (the quests), A (the reinforcements), K (the subversion), E (the diplomacy), and
// B and C (the computer Highlord).
// A game runs NEW_MODULES' code for each module, except a module of its own that
// GameOptions.use gives (a test's). There is one more choice for tests, `differ`
// ('17=differ'): the module with one state byte changed as it returns, so that a comparison
// has a difference to find. It is accepted only while WOTL_TEST_VARIANTS=1 is set.

import { Module } from './rules/context';
import { NEW_MODULES } from '../rules/index';
import { STATE_BASE, STATE_SIZE } from './state/block';
import type { ModuleStart } from './api';

export type { ModuleStart };

/**
 * What a game's options may change in the module table: a module of its own (tests), or the
 * test-only `differ` (the harness's tests, with WOTL_TEST_VARIANTS=1).
 */
export type ModuleUse = Partial<Record<Module, ModuleStart | 'differ'>>;

/** Whether the test-only choice is accepted (WOTL_TEST_VARIANTS=1), read at each use. */
const testVariants = () => typeof process !== 'undefined' && process.env.WOTL_TEST_VARIANTS === '1';

/** The modules a choice may name: every module there is. */
const MODULES = Object.values(Module).filter((m): m is Module => typeof m === 'number' && m !== Module.MapView);

/**
 * A choice as the harness writes it: `number=differ` (only with WOTL_TEST_VARIANTS=1),
 * separated by commas; '' for none. Any other number or choice is an error.
 */
export function parseModules(text: string): ModuleUse {
  const use: ModuleUse = {};
  for (const part of text.split(',').map((p) => p.trim()).filter((p) => p !== '')) {
    const [name, choice, ...rest] = part.split('=').map((p) => p.trim());
    const m = Number(name) as Module;
    if (!/^\d+$/.test(name!) || !MODULES.includes(m)) throw new Error(`no module ${name} (in ${text})`);
    if (rest.length || choice !== 'differ') throw new Error(`${name}: only differ, not ${choice} (in ${text})`);
    if (!testVariants()) throw new Error(`${name}: differ only with WOTL_TEST_VARIANTS=1 (in ${text})`);
    use[m] = choice;
  }
  return use;
}

/**
 * Module `m`'s start, as `use` asks: its own function, or the test-only `differ`; otherwise
 * the rules code. Undefined for a module number that has none (the driver stops there).
 */
export function moduleStart(m: Module, use?: ModuleUse): ModuleStart | undefined {
  const choice = use?.[m];
  if (typeof choice === 'function') return choice;
  if (choice === 'differ') return differ(m);
  return NEW_MODULES[m];
}

/**
 * The test-only choice `differ`: module `m`'s new code, and then the state block's last byte
 * changed (its lowest bit flipped) as it returns, as snapshot.ts's tests change a module. Only
 * with WOTL_TEST_VARIANTS=1.
 */
function differ(m: Module): ModuleStart {
  if (!testVariants()) throw new Error(`${m}=differ only with WOTL_TEST_VARIANTS=1`);
  const start = NEW_MODULES[m];
  if (!start) throw new Error(`no new module for ${m}`);
  return function* (ctx, entry) {
    const next = yield* start(ctx, entry);
    const last = STATE_BASE + STATE_SIZE - 1;
    ctx.state.poke(last, ctx.state.peek(last) ^ 1);
    return next;
  };
}
