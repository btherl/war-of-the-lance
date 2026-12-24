// A game record (the browser's recorder): the seed, the save disk it started with and
// every key the game took. Replayed, it must reach the very same state.

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { originalFile } from '../test-support/lockstep';
import { compiledData } from '../original/compiled';
import { Game } from './game';
import { type KeyWait, Module } from './rules/context';
import { StateBlock, TU, UN } from './state/block';
import { seedOnOriginalCycle } from './applesoft/rnd';
import { RdosSaveDisk } from './save/save-disk';
import { renamedDisk } from '../test-support/save-disks';
import { WhitestoneAi } from '../ai/whitestone';
import { rndFrom } from '../site/simulate';
import { GameRecorder, hashState, parseRecord, replay } from './game-record';

const disks = loadOriginalDisks();

describe.skipIf(!disks)('game records', () => {
  it('a game played to turn 9 replays from its record to the same state, after a trip through JSON', () => {
    // (With the core fixes off and the rules fixes on, so the record must keep them: the stray
    // reads read the engine's own memory, which a replay must rebuild exactly.)
    const saveDisk = new RdosSaveDisk(renamedDisk({ SYSTEMBOOT: 'XYSTEMBOOT' }));
    const seed = seedOnOriginalCycle(4242);
    const fixes = { core: false, rules: true };
    const recorder = new GameRecorder(seed, saveDisk.image, false, fixes);
    const game = Game.fromBoot(disks!, seed, saveDisk, { humanTiming: true, fixes });
    const ai = new WhitestoneAi({ baseOpTable: compiledData(originalFile('S')).slice(27).map(Number), rnd: rndFrom(3), watchMovement: true });
    const gen = game.play();
    let ev = gen.next(0);
    for (let keys = 0; keys < 100_000 && !ev.done && game.state.peek(TU) < 9; keys++) {
      while (!ev.done && ev.value.kind === 'module') ev = gen.next(0);
      if (ev.done) break;
      const wait = ev.value as KeyWait;
      const key = game.module === Module.Opening
        ? (wait.kind === 'menu' && wait.title === 'NEW OR SAVED GAME' ? (wait.selected === 0 ? ' ' : 'J') : wait.kind === 'menu' && wait.title === 'OPTIONS' ? (wait.selected === 8 ? ' ' : 'M') : ' ')
        : ai.key(wait, game.module, game.state, game.mapTables);
      recorder.key(key.charCodeAt(0));
      ev = gen.next(key.charCodeAt(0));
    }
    expect(game.state.peek(TU)).toBe(9);
    const record = parseRecord(JSON.stringify(recorder.record(game.state)));
    expect(record.keys.length).toBeGreaterThan(100);
    expect(record.fixes).toEqual(fixes);
    const again = replay(record, disks!);
    expect(hashState(again.state)).toBe(record.stateHash);
    expect(hashState(again.state)).toBe(hashState(game.state));
    // The browser animates module P's pictures while it waits, as often as time allows:
    // that must not change the game.
    let animated = 0;
    const busy = replay(record, disks!, (_g, i, wait) => {
      if (wait.kind === 'space' && wait.animate) for (let k = 0; k < 1 + (i % 4); k++) { wait.animate(); animated++; }
    });
    expect(animated).toBeGreaterThan(0);
    expect(hashState(busy.state)).toBe(record.stateHash);
  }, 600_000);

  it('a game from the title screen (Y, Z, then U) replays from its record', () => {
    const saveDisk = new RdosSaveDisk(renamedDisk({ SYSTEMBOOT: 'XYSTEMBOOT' }));
    const seed = seedOnOriginalCycle(77);
    const recorder = new GameRecorder(seed, saveDisk.image, false, undefined, true);
    const game = Game.fromBoot(disks!, seed, saveDisk, { humanTiming: true, title: true });
    const gen = game.play();
    let ev = gen.next(0);
    const seen: string[] = [];
    // The title (a stray key, then space), a Speed Demon and its note, NEW GAME, the options.
    for (const key of 'x 2  M ') {
      while (!ev.done && ev.value.kind === 'module') ev = gen.next(0);
      const wait = ev.value as KeyWait;
      seen.push(`${game.module} ${wait.kind}`);
      recorder.key(key.charCodeAt(0));
      ev = gen.next(key.charCodeAt(0));
    }
    expect(seen).toEqual([`${Module.Title} space`, `${Module.Title} space`, `${Module.Setup} key`, `${Module.Setup} space`,
      `${Module.Opening} menu`, `${Module.Opening} menu`, `${Module.Opening} menu`]);
    const record = parseRecord(JSON.stringify(recorder.record(game.state)));
    expect(record.title).toBe(true);
    const again = replay(record, disks!);
    expect(again.module).toBe(Module.Opening);
    expect(again.rnd.state).toEqual(game.rnd.state);
    expect(hashState(again.state)).toBe(record.stateHash);
  });

  it('a record with whitestone replays exactly', () => {
    const saveDisk = new RdosSaveDisk(renamedDisk({ SYSTEMBOOT: 'XYSTEMBOOT' }));
    const seed = seedOnOriginalCycle(78);
    const recorder = new GameRecorder(seed, saveDisk.image, false, undefined, false, true);
    const game = Game.fromBoot(disks!, seed, saveDisk, { humanTiming: true, whitestone: true });
    const gen = game.play();
    let ev = gen.next(0);
    // NEW GAME, down to B, toggle it, down to PLAY GAME (J), space.
    for (const key of ' M MMMMMMMM ') {
      while (!ev.done && ev.value.kind === 'module') ev = gen.next(0);
      recorder.key(key.charCodeAt(0));
      ev = gen.next(key.charCodeAt(0));
    }
    expect(game.whitestoneComputer).toBe(true);
    const record = parseRecord(JSON.stringify(recorder.record(game.state)));
    expect(record.whitestone).toBe(true);
    const again = replay(record, disks!);
    expect(again.whitestoneComputer).toBe(true);
    expect(hashState(again.state)).toBe(record.stateHash);
    expect(hashState(again.state)).toBe(hashState(game.state));
    expect(recorder.record(game.state).whitestone).toBe(true);
    expect(parseRecord(JSON.stringify(new GameRecorder(seed, saveDisk.image).record(game.state))).whitestone).toBeUndefined();
  });

  it("Whitestone's player chosen mid-game takes over at the next turn's start (module Q), and the record keeps it", () => {
    const saveDisk = new RdosSaveDisk(renamedDisk({ SYSTEMBOOT: 'XYSTEMBOOT' }));
    const seed = seedOnOriginalCycle(79);
    const fixes = { core: true, rules: true };
    const recorder = new GameRecorder(seed, saveDisk.image, false, fixes, false, true);
    const game = Game.fromBoot(disks!, seed, saveDisk, { humanTiming: true, fixes, whitestone: true });
    const ai = new WhitestoneAi({ baseOpTable: compiledData(originalFile('S')).slice(27).map(Number), rnd: rndFrom(3), watchMovement: true });
    const gen = game.play();
    let ev = gen.next(0);
    // NEW GAME, B) WHITESTONE COMPUTER, PLAY GAME; then the AI's keys for both sides.
    const opening = [...' M MMMMMMMM '];
    const aiState = new StateBlock();
    let chose = -1;
    let first = 0; // the scenario starts at turn 7
    const seen: [turn: number, computer: boolean][] = [];
    for (let keys = 0; keys < 100_000 && !ev.done && !(chose >= 0 && game.state.peek(TU) >= first + 2); keys++) {
      while (!ev.done && ev.value.kind === 'module') ev = gen.next(0);
      if (ev.done) break;
      // Human from the next turn, chosen during the first turn's movement.
      if (chose < 0 && game.module === Module.Movement) {
        chose = keys;
        first = game.state.peek(TU);
        game.chooseWhitestone(false);
        recorder.player('whitestone', false);
      }
      if (chose >= 0) seen.push([game.state.peek(TU), game.whitestoneComputer]);
      // (The AI on its own copy, refilled each key, as in the browser: ai-player.ts.)
      aiState.bytes.set(game.state.bytes);
      const key = opening.shift() ?? ai.key(ev.value as KeyWait, game.module, aiState, game.mapTables);
      recorder.key(key.charCodeAt(0));
      ev = gen.next(key.charCodeAt(0));
    }
    expect(chose).toBeGreaterThan(0);
    expect(seen.some(([t, c]) => t === first && c)).toBe(true);
    expect(seen.some(([t]) => t === first + 1)).toBe(true);
    expect(seen.every(([t, c]) => c === (t === first))).toBe(true);
    const record = parseRecord(JSON.stringify(recorder.record(game.state)));
    expect(record.players).toEqual([{ key: chose, whitestone: false }]);
    const again = replay(record, disks!);
    expect(again.whitestoneComputer).toBe(false);
    expect(hashState(again.state)).toBe(hashState(game.state));
    // Chosen back before it took over: nothing changes.
    const g = Game.fromBoot(disks!, seed, saveDisk, { humanTiming: true, whitestone: true });
    g.whitestoneComputer = true;
    g.chooseWhitestone(false);
    g.chooseWhitestone(true);
    expect(g.whitestoneNext).toBeUndefined();
  }, 600_000);

  it("the Highlord's player chosen mid-game takes over at the next turn's start (UN+20), and the record keeps it", () => {
    const saveDisk = new RdosSaveDisk(renamedDisk({ SYSTEMBOOT: 'XYSTEMBOOT' }));
    const seed = seedOnOriginalCycle(80);
    const fixes = { core: true, rules: true };
    const recorder = new GameRecorder(seed, saveDisk.image, false, fixes, false, true);
    const game = Game.fromBoot(disks!, seed, saveDisk, { humanTiming: true, fixes, whitestone: true });
    const ai = new WhitestoneAi({ baseOpTable: compiledData(originalFile('S')).slice(27).map(Number), rnd: rndFrom(3), watchMovement: true });
    const gen = game.play();
    let ev = gen.next(0);
    // NEW GAME, A) HIGHLORD HUMAN, B) WHITESTONE COMPUTER, PLAY GAME; then the AI's keys for both sides.
    const opening = [...'  M MMMMMMMM '];
    const aiState = new StateBlock();
    let chose = -1;
    let first = 0;
    const seen: [turn: number, computer: number][] = [];
    for (let keys = 0; keys < 100_000 && !ev.done && !(chose >= 0 && game.state.peek(TU) >= first + 2); keys++) {
      while (!ev.done && ev.value.kind === 'module') ev = gen.next(0);
      if (ev.done) break;
      // The computer from the next turn, chosen during the first turn's movement.
      if (chose < 0 && game.module === Module.Movement) {
        chose = keys;
        first = game.state.peek(TU);
        game.chooseHighlord(true);
        recorder.player('highlord', true);
      }
      if (chose >= 0) seen.push([game.state.peek(TU), game.state.peek(UN + 20)]);
      aiState.bytes.set(game.state.bytes);
      const key = opening.shift() ?? ai.key(ev.value as KeyWait, game.module, aiState, game.mapTables);
      recorder.key(key.charCodeAt(0));
      ev = gen.next(key.charCodeAt(0));
    }
    expect(chose).toBeGreaterThan(0);
    expect(seen.some(([t, c]) => t === first && c === 0)).toBe(true);
    expect(seen.some(([t]) => t === first + 1)).toBe(true);
    expect(seen.every(([t, c]) => c === (t === first ? 0 : 1))).toBe(true);
    const record = parseRecord(JSON.stringify(recorder.record(game.state)));
    expect(record.players).toEqual([{ key: chose, highlord: true }]);
    const again = replay(record, disks!);
    expect(hashState(again.state)).toBe(hashState(game.state));
    // Chosen back before it took over: nothing changes.
    const g = Game.fromBoot(disks!, seed, saveDisk, { humanTiming: true, whitestone: true });
    g.chooseHighlord(false);
    expect(g.highlordNext).toBeUndefined();
    g.state.poke(UN + 20, 1);
    g.chooseHighlord(false);
    g.chooseHighlord(true);
    expect(g.highlordNext).toBeUndefined();
  }, 600_000);

  it('a record of something else is refused', () => {
    expect(() => parseRecord('{"format":"other"}')).toThrow();
  });
});
