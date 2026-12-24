// A study, not a test: which quest-phase choices make the quest go fastest. It plays the
// engine's quest phase (module W) for 30 turns from the scenario start, thousands of
// times per policy (the same seeds for each), and reports the quest's progress (K − turn − 1
// + DL / 100: lower is better) and the champions left. Results: docs/rules/quests.md.
// Runs only with STUDY=1 (it takes a while): STUDY=1 QN=4000 npx vitest run src/studies
import { describe, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { TU, UN, StateBlock } from '../engine/state/block';
import { fromTable } from '../test-support/module-table';
import { type KeyWait, Module, type ModuleContext } from '../engine/rules/context';
import { rndFrom } from '../site/simulate';
import { DEFAULT_OPTIONS } from '../engine/new-game-options';
import { newGame } from '../engine/foundations';

/** W as the module table gives it. */
const questPhase = fromTable(Module.Quests);

// A policy: the option index for each situation (0–2), possibly by the hero's rating.
type Policy = { name: string; onQuest: number; offQuest: number; captured: (rating: number) => number; computer?: boolean };
const OPT = { onQuest: ['REST PARTY', 'WITHDRAW', 'SEEK AID'], offQuest: ['REST', 'SEEK AID', 'REJOIN'], captured: ['ESCAPE', 'STAY', 'RESCUE'] };

function play(base: StateBlock, side: number, p: Policy, seed: number, turns: number) {
  const s = base.clone();
  const rnd = rndFrom(seed);
  s.poke(UN + 20 + side, p.computer ? 1 : 0);
  const heroes = side === 1 ? [0, 14] : [15, 25];
  let lastHero = -1;
  const ctx: ModuleContext = { state: s, rnd, files: () => new Uint8Array() } as unknown as ModuleContext;
  const at: number[] = [];
  for (let turn = 1; turn <= turns; turn++) {
    s.poke(TU, turn);
    s.poke(TU + 1, side);
    lastHero = heroes[0]! - 1;
    const gen = questPhase(ctx);
    let ev = gen.next(0);
    for (let k = 0; !ev.done && k < 500; k++) {
      const w = ev.value as KeyWait;
      let key = 32;
      if (w.kind === 'menu' && w.title === 'HERO') {
        const o = w.options[0];
        // Which hero is asking: the status screen isn't drawn, so find the one in that state.
        let want = 0;
        if (o === 'REST PARTY') want = p.onQuest;
        else if (o === 'REST') want = p.offQuest;
        else {
          // captured: rating of the hero being asked (the first captured hero not yet asked is fine
          // for rating-free policies; for rating-based ones pick the max rating among captured).
          let rating = 0;
          for (let n = lastHero + 1; n <= heroes[1]!; n++) { const b = s.peek(86 + TU + 458 + n); if (Math.floor(b / 10) === 5) { rating = b % 10; lastHero = n; break; } }
          want = p.captured(rating);
        }
        key = w.selected === want ? 32 : 75; // K: right
      }
      ev = gen.next(key);
    }
    void lastHero;
    at.push(s.peek(TU + 572 + side) - turn - 1 + s.peek(TU + 570 + side) / 100);
  }
  let ok = 0, dead = 0, captured = 0;
  for (let n = heroes[0]!; n <= heroes[1]!; n++) { const q = Math.floor(s.peek(86 + TU + 458 + n) / 10); ok += q === 8 ? 1 : 0; dead += q === 6 ? 1 : 0; captured += q === 5 ? 1 : 0; }
  return { at, ok, dead, captured };
}

describe.skipIf(!process.env.STUDY)('study', () => it('quest policies', () => {
  const disks = loadOriginalDisks()!;
  const N = Number(process.env.QN ?? 1500), TURNS = 30;
  for (const side of [1, 0]) {
    const base = newGame(disks, { ...DEFAULT_OPTIONS, scenario: true }, () => 0.5);
    const heroes = side === 1 ? [0, 14] : [15, 25];
    console.log(`SIDE ${side} heroes`, Array.from({ length: heroes[1]! - heroes[0]! + 1 }, (_, i) => { const b = base.peek(86 + TU + 458 + heroes[0]! + i); return `${heroes[0]! + i}:${Math.floor(b / 10)}/${b % 10}`; }).join(' '), 'K', base.peek(TU + 572 + side), 'DL', base.peek(TU + 570 + side));
    const policies: Policy[] = [];
    const only = process.env.QALL ? null : true;
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) for (let c = 0; c < 3; c++) {
      if (only && !(a > 0 && b < 2 && c === 0)) continue;
      policies.push({ name: `${OPT.onQuest[a]}/${OPT.offQuest[b]}/${OPT.captured[c]}`, onQuest: a, offQuest: b, captured: () => c });
    }
    if (only) {
      for (const x of [3, 5, 7]) policies.push({ name: `WITHDRAW/REST/ESC if r>=${x} else RESCUE`, onQuest: 1, offQuest: 0, captured: (r) => (r >= x ? 0 : 2) });
      for (const x of [5, 7]) policies.push({ name: `WITHDRAW/REST/RESCUE if r>=${x} else ESC`, onQuest: 1, offQuest: 0, captured: (r) => (r >= x ? 2 : 0) });
      policies.push({ name: 'original computer', onQuest: 0, offQuest: 0, captured: () => 0, computer: true });
    }
    const rows: string[] = [];
    for (const p of policies) {
      let d10 = 0, d20 = 0, d30 = 0, ok = 0, dead = 0, cap = 0;
      for (let i = 0; i < N; i++) {
        const r = play(base, side, p, 1000 + i, TURNS);
        d10 += r.at[9]!; d20 += r.at[19]!; d30 += r.at[29]!; ok += r.ok; dead += r.dead; cap += r.captured;
      }
      rows.push(`${p.name.padEnd(40)} d@10 ${(d10 / N).toFixed(3)} d@20 ${(d20 / N).toFixed(3)} d@30 ${(d30 / N).toFixed(3)} | ok ${(ok / N).toFixed(2)} dead ${(dead / N).toFixed(2)} captured ${(cap / N).toFixed(2)}`);
    }
    rows.sort((x, y) => Number(x.split('d@30 ')[1]!.split(' ')[0]) - Number(y.split('d@30 ')[1]!.split(' ')[0]));
    console.log(`SIDE ${side}\n` + rows.join('\n'));
  }
}, 3_600_000));
