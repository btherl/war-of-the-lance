// A study, not a test: the computer Whitestone against a do-nothing Whitestone (no moves),
// both against the classic computer Highlord, over whole games; the final victory score
// (negative favours the Highlord). Runs only with STUDY=1: STUDY=1 npx vitest run src/studies
import { describe, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { originalFile } from '../test-support/lockstep';
import { compiledData } from '../original/compiled';
import { Game } from '../engine/game';
import { type KeyWait, Module } from '../engine/rules/context';
import { TU } from '../engine/state/block';
import { seedOnOriginalCycle } from '../engine/applesoft/rnd';
import { RdosSaveDisk } from '../engine/save/save-disk';
import { renamedDisk } from '../test-support/save-disks';
import { WhitestoneAi } from '../ai/whitestone';
import { rndFrom } from '../site/simulate';

describe.skipIf(!process.env.STUDY)('study', () => it('the AI against doing nothing', () => {
  const disks = loadOriginalDisks()!;
  for (const mode of ['passive', 'ai'] as const) for (const seed of [1, 2, 3]) {
    const game = Game.fromBoot(disks, seedOnOriginalCycle(seed * 1013), new RdosSaveDisk(renamedDisk({ SYSTEMBOOT: 'XYSTEMBOOT' })), { humanTiming: true });
    const ai = new WhitestoneAi({ baseOpTable: compiledData(originalFile('S')).slice(27).map(Number), rnd: rndFrom(seed), watchMovement: true });
    if (mode === 'passive') ai.planMovement = () => [];
    const gen = game.play(); let ev = gen.next(0);
    for (let keys = 0; keys < 400_000 && !ev.done; keys++) {
      while (!ev.done && ev.value.kind === 'module') ev = gen.next(0);
      if (ev.done) break;
      const wait = ev.value as KeyWait;
      if (wait.kind === 'space' && wait.screen === 'game over') break;
      const key = game.module === Module.Opening
        ? (wait.kind === 'menu' && wait.title === 'NEW OR SAVED GAME' ? (wait.selected === 0 ? ' ' : 'J') : wait.kind === 'menu' && wait.title === 'OPTIONS' ? (wait.selected === 8 ? ' ' : 'M') : ' ')
        : ai.key(wait, game.module, game.state, game.mapTables);
      ev = gen.next(key.charCodeAt(0));
    }
    const s = game.state;
    console.log(`CMP ${mode} seed ${seed}: turn ${s.peek(TU)}, score ${s.peek(TU + 4) * 256 + s.peek(TU + 5) - 30000}`);
  }
}, 3_600_000));
