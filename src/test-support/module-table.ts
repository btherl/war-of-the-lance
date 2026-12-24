// A module as the module table gives it, for the tests that run a module on its own (in
// lockstep with the original, or alone). Kept apart from lockstep.ts, which many tests import:
// the module table reaches the whole engine, which a smaller checkout may leave out.

import { Module } from '../engine/rules/context';
import { moduleStart } from '../engine/modules';
import type { ModuleStart } from './lockstep';

/**
 * Module `m` as the module table gives it when it starts (the rules code), entered as from the
 * module before it.
 */
export const fromTable = (m: Module): ModuleStart => (ctx) => moduleStart(m)!(ctx, { fromMap: false, afterNews: false });
