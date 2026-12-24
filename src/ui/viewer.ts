// The record viewer: a game record (engine/game-record.ts: one of the player's games, or one the
// AI studies played) replayed on the game screen, key by key, as it was played. Play and
// pause, a speed, one key at a time, or on to the next phase or turn; the original's pauses
// shown or skipped; or straight on, unseen, to the next turn or a turn typed in. The inspector shows
// the whole map and any square's units, kept up to date as the record plays (and always shown, so
// the page never changes height under the buttons). The computer Whitestone's turns are shown as
// they were in the game (stage.ts, the presenter's screens), with the players as the record
// chose them, switches and all.

import type { GameEvent } from '../engine/game';
import { choosePlayers, type GameRecord, hashState, recordedGame } from '../engine/game-record';
import { type KeyWait, Module } from '../engine/rules/context';
import { TU } from '../engine/state/block';
import type { OriginalDisks } from '../original/rdos';
import { lingerMillis, pauseMillis, type Settings } from './settings';
import { Inspector } from './inspect';
import { type PauseHow, Stage } from './stage';
import { Presenter } from '../rules/computer/presenter';
import { makeScreen } from '../engine/foundations';
import { lingerOf, playersOf, whoAnswers } from './owner';
import type { PauseLabel } from '../engine/api';

const MODULES: Partial<Record<number, string>> = {
  [Module.MapView]: 'the map', [Module.Reinforcements]: 'reinforcements', [Module.ComputerTurn]: 'the computer Highlord',
  [Module.ComputerMoves]: "the computer Highlord's moves", [Module.Movement]: 'movement', [Module.Diplomacy]: 'diplomacy',
  [Module.Combat]: 'combat', [Module.Save]: 'saving', [Module.Battle]: 'a battle', [Module.BattleDisplay]: 'a battle (shown)',
  [Module.Naval]: 'naval combat', [Module.Subversion]: 'subversion', [Module.Messages]: 'the news', [Module.NextTurn]: 'a new turn',
  [Module.Status]: 'the status phase', [Module.Opening]: 'the opening', [Module.Title]: 'the title', [Module.Setup]: 'the accelerator menu', [Module.Quests]: 'quests',
};
const SIDES = ['Highlord', 'Whitestone'];

export interface ViewerParts {
  /** Draws a hi-res page on the game screen. */
  show: (hires: Uint8Array) => void;
  play: HTMLButtonElement;
  step: HTMLButtonElement;
  phase: HTMLButtonElement;
  turn: HTMLButtonElement;
  /** Straight on, without showing what passes: to the next turn, or to the turn typed in. */
  skip: HTMLButtonElement;
  /** Straight on to the record's last key, without showing what passes (to play on from there). */
  end: HTMLButtonElement;
  gotoTurn: HTMLInputElement;
  goto: HTMLButtonElement;
  speed: HTMLSelectElement;
  pauses: HTMLInputElement;
  where: HTMLElement;
  overview: HTMLCanvasElement;
  square: HTMLElement;
}

/**
 * Watches `record`: builds its game and wires the controls; `stop()` ends the watching (a new game, or another record),
 * `at()` is how many of its keys have been played.
 */
export function watchRecord(record: GameRecord, disks: OriginalDisks, ui: ViewerParts, settings: Settings): { stop: () => void; at: () => number } {
  const game = recordedGame(record, disks);
  const screen = game.screen!;
  const gen = game.play();
  // The frames to show before the screen at the next wait (`resting`), each for its pause: the
  // real screen's, as the game played them (`raw`, with the module each was in), and the presenter's.
  const pauses: { frame: Uint8Array; cycles: number; label?: PauseLabel }[] = [];
  const raw: { frame: Uint8Array; cycles: number; label?: PauseLabel; module: number; how: PauseHow }[] = [];
  // (How each is shown is decided as it is made, `classify`: the stage is then as the AI's wait left it.)
  screen.onDelay = (cycles, label) => raw.push({ frame: screen.hires().slice(), cycles, label, module: game.module, how: classify(game.module, label, cycles) });
  let resting: Uint8Array = screen.hires().slice();
  const queue = (frame: Uint8Array, cycles: number, label?: PauseLabel) => {
    pauses.push({ frame, cycles, label });
    if (cycles) resting = frame;
  };
  const inspector = new Inspector(ui.overview, ui.square);
  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  // A wait that Pause cuts short (`wake`).
  let wake: (() => void) | undefined;
  const nap = (ms: number) => new Promise<void>((r) => {
    const done = () => { clearTimeout(t); wake = undefined; r(); };
    const t = setTimeout(done, ms);
    wake = done;
  });
  // The map, redrawn at most a few times a second while the record plays.
  let mapDrawn = 0;
  const map = (now = false) => {
    if (!now && performance.now() - mapDrawn < 250) return;
    mapDrawn = performance.now();
    inspector.show(game.state, game.mapTables);
  };

  // What the screen shows around the computer Whitestone's keys, as the controller shows it in
  // the game (controller.ts): the presenter joins when Whitestone becomes the computer's and
  // leaves when it becomes the human's. If the presenter fails, Whitestone was the human's from
  // then on (`dead`), as in the game.
  const stage = new Stage(game);
  let dead = false;
  const players = () => {
    const p = playersOf(game);
    return dead ? { ...p, whitestone: 'human' as const } : p;
  };
  const classify = (module: number, label: PauseLabel | undefined, cycles: number): PauseHow => {
    if (dead) return { kind: 'real' };
    const p = players();
    const kind = p.highlord === 'computer' && p.whitestone === 'computer' ? lingerOf(module, undefined, label) : undefined;
    return stage.classify(module, label, cycles, kind && label ? lingerMillis(settings, kind) : 0);
  };
  const syncStage = () => {
    if (stage.presenter && !game.whitestoneComputer) {
      stage.detach();
      dead = false;
    }
    if (!stage.presenter && game.whitestoneComputer && ![Module.Title, Module.Setup, Module.Opening].includes(game.module)) {
      stage.attach(new Presenter(game.state, () => game.mapTables, makeScreen(game.state)));
    }
  };
  const drawing = (draw: () => void): boolean => {
    try {
      draw();
      return true;
    } catch {
      stage.abandon();
      dead = true;
      return false;
    }
  };
  const presenterFrames = () => {
    for (const q of stage.take()) queue(q.frame, q.cycles);
    if (stage.showing() === 'presenter') resting = stage.presenter!.screen.hires().slice();
  };
  // The wait reached: who answered it, and what the screen showed for it.
  let at: { who: 'human' | 'ai' | 'auto'; module: number; firstMove: boolean; before?: Uint8Array; wait?: KeyWait } | undefined;
  const arrive = () => {
    at = undefined;
    if (ev.done) return;
    const w = ev.value as KeyWait;
    syncStage();
    const who = whoAnswers(w, game, players(), !!stage.presenter && !dead);
    at = { who, module: game.module, firstMove: false };
    if (who === 'ai') {
      at.before = game.state.bytes.slice();
      at.wait = w;
      if (!drawing(() => { at!.firstMove = stage.beforeAi(w, resting); })) at.who = 'human';
      presenterFrames();
    } else if (who === 'auto' && w.kind === 'menu' && w.title === 'DISPLAY BATTLE?') {
      // (Answered unseen: the screen stays on what was last shown.)
    } else {
      stage.toGame();
      resting = screen.hires().slice();
    }
  };
  // The real screen's pauses: those the presenter stood in for are not shown.
  const realFrames = () => {
    for (const r of raw.splice(0)) {
      if (r.how.kind === 'hidden') continue;
      if (r.how.kind === 'held') {
        queue(r.how.frame, r.cycles, r.label);
        continue;
      }
      if (r.how.kind === 'noUnits') {
        if (drawing(() => stage.noUnits(resting))) presenterFrames();
        continue;
      }
      stage.toGame();
      queue(r.frame, r.cycles, r.label);
    }
  };

  let ev: IteratorResult<GameEvent, number> = gen.next(0);
  while (!ev.done && ev.value.kind === 'module') ev = gen.next(0);
  realFrames();
  arrive();
  let i = 0; // the next key
  let playing = false;
  let busy = false;
  let stopped = false;

  // The line saying where the record is: as tall as it has ever been at this width (it wraps to
  // more lines or fewer as it changes), so what is under it never moves up and down.
  let whereWidth = 0;
  const setWhere = (text: string) => {
    const el = ui.where;
    if (el.clientWidth !== whereWidth) { whereWidth = el.clientWidth; el.style.minHeight = ''; }
    el.textContent = text;
    el.style.minHeight = `${Math.max(parseFloat(el.style.minHeight) || 0, el.getBoundingClientRect().height)}px`;
  };

  /** The next key, as the browser gave it (the modules in between run on their own), with the players chosen before it. */
  const advance = (): boolean => {
    while (!ev.done && ev.value.kind === 'module') ev = gen.next(0);
    if (ev.done || i >= record.keys.length) return false;
    choosePlayers(record, game, i);
    const a = at;
    const ai = a?.who === 'ai' && !dead;
    if (ai && a.firstMove) drawing(() => stage.presenter!.moving());
    const key = record.keys[i++]!;
    ev = gen.next(key);
    while (!ev.done && ev.value.kind === 'module') ev = gen.next(0);
    if (ai && !dead && a.module === Module.Movement) drawing(() => stage.presenter!.afterKey(a.before!, a.wait!, key));
    if (ai) presenterFrames();
    realFrames();
    arrive();
    return true;
  };

  const where = () => {
    const s = game.state;
    const wait = !ev.done ? (ev.value as KeyWait) : undefined;
    const waiting = wait?.kind === 'menu' ? `${wait.title}: ${wait.options[wait.selected] ?? ''}` : wait?.kind ?? '';
    const end = i >= record.keys.length
      ? ` · end of the record: ${hashState(s) === record.stateHash ? 'the same game, to the last key' : 'NOT the recorded game (the replay went astray)'}`
      : '';
    const partway = pauses.length ? ' · paused on the way to it (the map is as it ends)' : '';
    setWhere(`Turn ${s.peek(TU)} · ${SIDES[s.peek(TU + 1)] ?? ''} · ${MODULES[game.module] ?? `module ${game.module}`}`
      + ` · key ${i} of ${record.keys.length}${waiting ? ` · ${waiting}` : ''}${partway}${end}`);
  };

  /**
   * Shows the screen (with the pauses since the last look, when wanted and not hurrying). With
   * `holdable`, Pause stops it at once on the pause it is showing, and the rest wait for Play.
   */
  const look = async (hurry: boolean, holdable = false) => {
    if (stopped) return;
    if (hurry || !ui.pauses.checked) pauses.length = 0;
    while (pauses.length) {
      if (holdable && !playing) { where(); map(); return; }
      const p = pauses.shift()!;
      const ms = pauseMillis(settings, p.cycles, p.label);
      if (!ms) continue;
      ui.show(p.frame);
      await nap(Math.min(ms, 4000));
      if (stopped) return;
      if (holdable && !playing) pauses.unshift(p);
    }
    ui.show(resting);
    where();
    map();
  };

  const paused = () => {
    if (stopped) return;
    ui.play.textContent = 'Play';
    map(true);
  };

  /** Runs keys until `stop` says so (or the record ends), at the chosen speed. */
  const run = async (stop: () => boolean) => {
    if (busy) return;
    busy = true;
    const perSecond = Number(ui.speed.value); // 0: as fast as it goes
    for (;;) {
      if (!playing) break;
      if (perSecond === 0) {
        // In bursts, showing the screen between them.
        const until = performance.now() + 30;
        while (performance.now() < until && advance() && !stop()) { /* on */ }
        await look(true);
        await sleep(0);
      } else {
        // (The pauses Pause stopped in first.)
        if (!pauses.length && !advance()) break;
        await look(false, true);
        if (!playing) break;
        await nap(1000 / perSecond);
      }
      if (stop() || i >= record.keys.length || ev.done) break;
    }
    playing = false;
    busy = false;
    if (!pauses.length) await look(true);
    paused();
  };

  /** Runs keys without showing them until `stop` says so (in slices, so the page keeps up and Pause stops it). */
  const skip = async (stop: () => boolean) => {
    if (busy) return;
    busy = true;
    playing = true;
    ui.play.textContent = 'Pause';
    while (playing && !stop()) {
      const until = performance.now() + 50;
      let more = true;
      while (performance.now() < until && (more = advance()) && !stop()) { /* on */ }
      pauses.length = 0;
      setWhere(`Skipping: turn ${game.state.peek(TU)}, key ${i} of ${record.keys.length}`);
      map();
      if (!more || ev.done) break;
      await sleep(0);
    }
    playing = false;
    busy = false;
    await look(true);
    paused();
  };

  ui.play.onclick = () => {
    if (playing) {
      playing = false;
      ui.play.textContent = 'Play';
      wake?.();
      return;
    }
    playing = true;
    ui.play.textContent = 'Pause';
    void run(() => false);
  };
  ui.step.onclick = async () => {
    if (busy) return;
    advance();
    await look(false);
    paused();
  };
  ui.phase.onclick = () => {
    if (busy) return;
    const from = game.module, side = game.state.peek(TU + 1);
    playing = true;
    ui.play.textContent = 'Pause';
    void run(() => game.module !== from || game.state.peek(TU + 1) !== side);
  };
  ui.turn.onclick = () => {
    if (busy) return;
    const from = game.state.peek(TU);
    playing = true;
    ui.play.textContent = 'Pause';
    void run(() => game.state.peek(TU) !== from);
  };
  ui.skip.onclick = () => {
    const from = game.state.peek(TU);
    void skip(() => game.state.peek(TU) !== from);
  };
  ui.end.onclick = () => void skip(() => false);
  ui.goto.onclick = () => {
    const to = Number(ui.gotoTurn.value);
    if (!Number.isInteger(to) || to < 1) return;
    if (to <= game.state.peek(TU)) {
      where();
      setWhere(`${ui.where.textContent} · turn ${to} has passed (load the record again to start over)`);
      return;
    }
    void skip(() => game.state.peek(TU) >= to);
  };
  ui.gotoTurn.onkeydown = (e) => { if (e.key === 'Enter') ui.goto.click(); };
  void look(true).then(paused);
  return { stop: () => { stopped = true; playing = false; }, at: () => i };
}
