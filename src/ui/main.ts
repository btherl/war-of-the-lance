// The browser front end: the game's three disk images (from the site, beside the page),
// the game from boot (module U), the hi-res screen on a canvas, keys from the keyboard.
//
// The original's pauses (its counting loops, see Screen.delay) are shown for as long as
// they took on the //e, at the speed chosen (2× by default), as the options say
// (settings.ts).
//
// Who answers each wait is the controller's (controller.ts): the human at the keyboard, or,
// with the Whitestone option on and B) COMPUTER chosen, the computer Whitestone in a Web
// Worker (ai-client.ts), Whitestone's turn drawn by the presenter (presenter.ts).

import { Game, type GameEvent } from '../engine/game';
import type { Packed } from '../engine/applesoft/float';
import { ORIGINAL_CYCLE_LENGTH, seedOnOriginalCycle } from '../engine/applesoft/rnd';
import { type KeyWait, Module } from '../engine/rules/context';
import { type OriginalDisks, RdosDisk } from '../original/rdos';
import { RdosSaveDisk } from '../engine/save/save-disk';
import { TU, UN } from '../engine/state/block';
import { renderScreen, SCREEN_HEIGHT, SCREEN_WIDTH, type VideoMode } from './display';
import { ScreenView } from './screen-view';
import { appleKey } from './keys';
import { Keypad, keypadFor, RESTING } from './keypad';
import { getDisk, putDisk } from './storage';
import { readSaveDisk } from './save-import';
import { gameFixes, type GroupFixes, lingerMillis, pauseMillis, pendingFixes, pendingPlayers, recordFixes, renderOptions, Settings, useFixes } from './settings';
import { fromBase64, type GameRecord, GameRecorder, parseRecord } from '../engine/game-record';
import { watchRecord } from './viewer';
import { compiledData } from '../original/compiled';
import { AiClient, aiSeed } from './ai-client';
import { Controller } from './controller';
import type { PauseHow } from './stage';
import { pauseStatus, playersOf } from './owner';
import { Presenter } from '../rules/computer/presenter';
import { makeScreen } from '../engine/foundations';
import type { PauseLabel } from '../engine/api';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('screen');
const status = $<HTMLDivElement>('status');
const view = new ScreenView(canvas, SCREEN_WIDTH, SCREEN_HEIGHT);
const image = new ImageData(SCREEN_WIDTH, SCREEN_HEIGHT);
/** The hi-res page last drawn, drawn again when the video option changes. */
let drawn: Uint8Array | undefined;
function draw(hires: Uint8Array): void {
  drawn = hires.slice();
  renderScreen(hires, image.data, settings.get('video') as VideoMode);
  view.show(image);
}

/** The three disks, told apart by a file only each has. */
function identify(images: Uint8Array[]): OriginalDisks | string {
  const disks = images.map((img) => new RdosDisk(img));
  const find = (marker: string) => disks.find((d) => d.has(marker));
  const scenario = find('SCEN.DAT'), gameFront = find('COMBAT.SHP'), gameBack = find('MENU.DAT');
  if (!scenario || !gameFront || !gameBack) return 'These are not the three War of the Lance disks.';
  return { scenario, gameFront, gameBack };
}

const settings = new Settings();
renderOptions($('options'), settings);
// The on-screen keys (keypad.ts): on touch screens unless the option says otherwise.
const touch = matchMedia('(pointer: coarse)');
const showKeypad = () => {
  const v = settings.get('keypad');
  $('keypad').hidden = !(v === 'on' || (v === 'auto' && touch.matches));
};
showKeypad();
settings.onChange((id) => {
  if (id === 'keypad') showKeypad();
  if (id === 'video' && drawn) draw(drawn);
});
touch.addEventListener('change', showKeypad);

/**
 * Keys, Options, Saves and records: tabs under the screen, one panel open at a time;
 * clicking the open tab closes it. This browser remembers which was open.
 */
function keepTabs(tabs: HTMLElement, key: string): void {
  const buttons = [...tabs.querySelectorAll('button')];
  const show = (open: string | null) => {
    for (const b of buttons) {
      const id = b.getAttribute('aria-controls')!;
      b.setAttribute('aria-expanded', String(id === open));
      $(id).hidden = id !== open;
    }
  };
  try {
    const stored = localStorage.getItem(key);
    if (stored !== null) show(buttons.some((b) => b.getAttribute('aria-controls') === stored) ? stored : null);
  } catch { /* no storage: as the page has it */ }
  for (const b of buttons) {
    b.addEventListener('click', () => {
      const open = b.getAttribute('aria-expanded') === 'true' ? null : b.getAttribute('aria-controls');
      show(open);
      try { localStorage.setItem(key, open ?? 'none'); } catch { /* not kept */ }
      // Back to the game's keys once clicked (space would press the tab again).
      b.blur();
    });
  }
}
keepTabs(document.querySelector<HTMLElement>('.panels')!, 'wotl-panel-open');

/** Saves and records has nothing to offer while a record is watched, so its tab is greyed out. */
function showSavesTab(show: boolean): void {
  const tab = document.querySelector<HTMLButtonElement>('.panels [aria-controls="panel-saves"]')!;
  tab.disabled = !show;
  tab.title = show ? '' : 'Not while watching a record';
  if (!show && tab.getAttribute('aria-expanded') === 'true') {
    tab.setAttribute('aria-expanded', 'false');
    $('panel-saves').hidden = true;
  }
}

/**
 * RNDSEED for a new session: a random point on the cycle the original's RND always runs
 * on, as if the player had waited a while at the opening menu (docs/rnd.md).
 */
function randomSeed(): Packed {
  const r = crypto.getRandomValues(new Uint32Array(1));
  return seedOnOriginalCycle(r[0]! % ORIGINAL_CYCLE_LENGTH);
}

/** Offers `json` as a file to save. */
function download(name: string, json: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  a.download = name;
  a.click();
}

/** What is on the screen: a game being played, or a record being watched. */
interface Session {
  /** Ends it (its keys and animations). */
  stop: () => void;
  /** The bug fixes it plays with. */
  fixes: GroupFixes;
  /** Whether it offers B) WHITESTONE HUMAN COMPUTER (the option as it was when the game started; a record's own). */
  whitestone: boolean;
  /** A game's record, once the game is under way (past the opening menus); a record watched has none. */
  record?: () => Uint8Array | undefined;
}

/** A record to take over: its game, played to `keys` of its keys, goes on as the player's. */
interface TakeOver {
  record: GameRecord;
  keys: number;
}

/**
 * Starts a game; `stop()` ends it, for a new game or to watch a record instead. With `takeOver`,
 * the game is the record's, played straight through to that key, and its record goes on from it.
 */
function start(disks: OriginalDisks, saveDisk: RdosSaveDisk, previousRecord?: Uint8Array, takeOver?: TakeOver): Session {
  $('setup').hidden = true;
  $('game').hidden = false;
  const seed = takeOver ? takeOver.record.seed as Packed : randomSeed();
  // The game's record (engine/game-record.ts): kept in the browser after every key once the
  // game is under way (I) PLAY GAME, or a saved game recalled), so a reload doesn't lose it;
  // the one before is kept as the previous game's. Sitting at the opening menus keeps none.
  // (The bug fixes as the options are now: a game keeps them to its end.)
  // (A record taken over keeps its own, and its save disk as it began, for the keys played
  // again; the browser's save disk comes back once they are.)
  const fixes = takeOver ? recordFixes(takeOver.record) : gameFixes(settings);
  // (The Whitestone option too, as it is now.)
  const whitestone = takeOver ? !!takeOver.record.whitestone : settings.get('whitestoneComputer');
  const title = takeOver ? !!takeOver.record.title : true;
  // (C at the last turn's GAME OVER plays on, in every game, a record's taken over too: a record
  // made before it played the same, since C was only ignored there, and this game's record says so.)
  const playOn = true;
  // (A record played in comparison mode stays in it: its dice don't follow the keys.)
  const comparison = !!takeOver?.record.comparison;
  const ownSaves = saveDisk.image.slice();
  if (takeOver) saveDisk.image.set(fromBase64(takeOver.record.saveDisk));
  const recorder = new GameRecorder(seed, saveDisk.image, comparison, fixes, title, whitestone, playOn);
  const game = Game.fromBoot(disks, seed, saveDisk, { humanTiming: true, comparison, fixes, title, whitestone, playOn });
  const screen = game.screen!;
  const gen = game.play();

  // The original's pauses: each one's screen, length and module, shown in turn once the game
  // is waiting again (the engine itself never waits).
  const pauses: { frame: Uint8Array; cycles: number; label?: PauseLabel; module: number; how: PauseHow }[] = [];
  // (How each is shown is decided as it is made: controller.classify.)
  screen.onDelay = (cycles, label) => pauses.push({ frame: screen.hires().slice(), cycles, label, module: game.module, how: controller.classify(game.module, label, cycles) });
  const speed = () => Number(settings.get('speed')); // 0: no pauses
  // Paused (the Pause button, or space with no human playing): the computers' keys and every
  // pause wait for it to go on.
  let paused = false;
  let resumes: (() => void)[] = [];
  const hold = () => (paused ? new Promise<void>((r) => resumes.push(r)) : Promise.resolve());
  const pauseButton = $<HTMLButtonElement>('pause');
  let statusText = '';
  const togglePause = () => {
    paused = !paused;
    pauseButton.textContent = paused ? 'Go on' : 'Pause';
    if (paused) status.textContent = 'Paused.';
    else {
      for (const r of resumes.splice(0)) r();
      status.textContent = statusText;
    }
  };
  pauseButton.hidden = true;
  pauseButton.textContent = 'Pause';
  pauseButton.onclick = () => { pauseButton.blur(); togglePause(); };
  const sleep = async (ms: number) => {
    await new Promise<void>((r) => setTimeout(r, ms));
    await hold();
  };
  // A delay of the computer-against-computer options (the news, the score...): space ends it.
  let skip: (() => void) | undefined;
  const dwell = async (ms: number) => {
    await new Promise<void>((r) => {
      const t = setTimeout(() => { skip = undefined; r(); }, ms);
      skip = () => { clearTimeout(t); skip = undefined; r(); };
    });
    await hold();
  };
  // Watching a record instead: nothing of this game's is drawn any more (its pauses and the
  // presenter's, still playing out, would draw over the record's screen).
  let stopped = false;
  let lastShown = screen.hires().slice(); // (the presenter begins the AI's stretch on it)
  const show = (hires: Uint8Array) => {
    if (stopped) return;
    lastShown = hires.slice();
    draw(hires);
  };

  // Who answers each wait (controller.ts). The computer Whitestone joins once the game is
  // under way with Whitestone chosen (B) COMPUTER), with a worker of its own for the game.
  let client: AiClient | undefined;
  const noHuman = () => {
    if (!client || aiStopped) return false;
    const p = playersOf(game);
    return p.highlord === 'computer' && p.whitestone === 'computer';
  };
  let presenter: Presenter | undefined;
  let aiStopped = '';
  const controller = new Controller(game, {
    pause: sleep,
    autoMillis: () => (speed() ? 1000 / speed() : 0),
    press: (key) => press(key),
    busy: () => busy,
    failed: (reason) => {
      aiStopped = `The computer Whitestone stopped: ${reason}`;
      status.textContent = aiStopped;
      client?.stop();
    },
    millis: (cycles) => pauseMillis(settings, cycles),
    lingerMillis: (kind) => lingerMillis(settings, kind),
    dwell,
    show,
    shown: () => lastShown,
    hold,
  });
  // (Whitestone's player changed mid-game: the AI joins, afresh, or leaves at the turn's start.)
  const syncAi = () => {
    if (client && !game.whitestoneComputer) {
      client.stop();
      client = undefined;
      presenter = undefined;
      aiStopped = '';
      controller.detach();
      pauseButton.hidden = true;
      if (paused) togglePause();
    }
    if (client || !game.whitestoneComputer || [Module.Title, Module.Setup, Module.Opening].includes(game.module)) return;
    aiStopped = '';
    client = new AiClient(() => new Worker(new URL('./ai-worker.ts', import.meta.url), { type: 'module' }),
      { kind: 'start', baseOpTable: compiledData(disks.gameFront.file('S')).slice(27).map(Number), seed: aiSeed(seed) });
    presenter = new Presenter(game.state, () => game.mapTables, makeScreen(game.state));
    controller.attach(client, presenter);
    pauseButton.hidden = false;
  };

  /**
   * Plays the pauses recorded so far, each as the controller decided when it was made
   * (classify): left out while the presenter shows the AI's turn (it has its own), shown with
   * the presenter's frame (a hero's result, the replacements' delay), replaced by the
   * presenter's NO UNITS AVAILABLE!! frames, or the real screen's own, which brings it back.
   */
  const playPauses = async () => {
    const list = pauses.splice(0);
    for (const p of list) {
      if (stopped) return;
      // (The computer Highlord's turn waits for no key: named here, until the next wait is.)
      const during = pauseStatus(p.module);
      if (during && !aiStopped) {
        statusText = during;
        if (!paused) status.textContent = statusText;
      }
      await controller.playPause(p.how, p, pauseMillis(settings, p.cycles, p.label));
    }
  };

  // A key from the person playing, from the keyboard or the on-screen keypad (keypad.ts).
  const humanKey = (key: number) => {
    if (stopped) return;
    // (With no human playing, every key would be dropped: space pauses and goes on, or, during
    // a delay of the computer-against-computer options, skips it.)
    if (key === 32 && noHuman()) {
      if (skip && !paused) skip();
      else togglePause();
      return;
    }
    controller.typed(key);
  };
  const keypad = new Keypad($('keypad'), humanKey);

  // Under way: past the opening menus (a record taken over: once its keys are played).
  let started = false;
  // Each side's player, switched mid-game by its chip under the screen (Game.chooseWhitestone,
  // chooseHighlord): kept in the record, and chosen again where a record taken over chose it.
  // (Whitestone's chip only with B) WHITESTONE offered; the Highlord's in every game.)
  const players = $('players');
  const playersHelp = $<HTMLButtonElement>('players-help-button');
  const name = (computer: boolean) => (computer ? 'Computer' : 'Human');
  const sides = {
    highlord: { now: () => game.state.peek(UN + 20) === 1, next: () => game.highlordNext, choose: (c: boolean) => game.chooseHighlord(c), offered: true },
    whitestone: { now: () => game.whitestoneComputer, next: () => game.whitestoneNext, choose: (c: boolean) => game.chooseWhitestone(c), offered: whitestone },
  };
  const chips = (Object.keys(sides) as (keyof typeof sides)[]).map((side) => ({
    side, ...sides[side],
    chip: $<HTMLButtonElement>(`${side}-player`), label: $(`${side}-player-now`), pending: $(`${side}-player-pending`),
  }));
  const showPlayer = () => {
    players.hidden = !started || stopped;
    for (const c of chips) {
      const next = c.next();
      c.chip.hidden = !c.offered;
      c.label.textContent = next === undefined ? name(c.now()) : `${name(c.now())} → ${name(next)}`;
      c.chip.classList.toggle('pending', next !== undefined);
      c.pending.hidden = !c.offered || next === undefined;
      c.pending.textContent = `from turn ${game.state.peek(TU) + 1}`;
    }
  };
  for (const c of chips) {
    c.chip.onclick = () => {
      c.chip.blur();
      const computer = !(c.next() ?? c.now());
      c.choose(computer);
      recorder.player(c.side, computer);
      keepRecord();
      showPlayer();
    };
  }
  playersHelp.onclick = () => {
    playersHelp.blur();
    const open = playersHelp.getAttribute('aria-expanded') !== 'true';
    playersHelp.setAttribute('aria-expanded', String(open));
    $('players-help').hidden = !open;
  };
  const choose = (i: number) => {
    for (const p of takeOver?.record.players ?? []) {
      if (p.key !== i) continue;
      if (p.whitestone !== undefined) { game.chooseWhitestone(p.whitestone); recorder.player('whitestone', p.whitestone); }
      if (p.highlord !== undefined) { game.chooseHighlord(p.highlord); recorder.player('highlord', p.highlord); }
    }
  };

  let ev: IteratorResult<GameEvent, number> = gen.next(0);
  if (takeOver) {
    // The record's keys, played straight through, unseen.
    for (const [i, key] of takeOver.record.keys.slice(0, takeOver.keys).entries()) {
      while (!ev.done && ev.value.kind === 'module') ev = gen.next(0);
      if (ev.done) break;
      choose(i);
      recorder.key(key);
      ev = gen.next(key);
    }
    choose(takeOver.keys);
    started = ![Module.Title, Module.Setup, Module.Opening].includes(game.module);
    saveDisk.image.set(ownSaves);
    pauses.length = 0;
    show(screen.hires());
  }
  let busy = false; // playing pauses or an animation step
  // A key of the AI's or the automatic one pressed meanwhile (a human's is latched by the
  // controller, which holds one: the //e's latch).
  let held: number | undefined;
  let waitId = 0; // which wait the animation belongs to

  const settle = async () => {
    while (!ev.done && ev.value.kind === 'module') ev = gen.next(0);
    const w = ev.done ? undefined : (ev.value as KeyWait);
    syncAi();
    showPlayer();
    // (The presenter's pauses for the AI's last key first.)
    await controller.idle();
    if (stopped) return;
    const who = w && controller.who(w);
    const what = !w ? `The game stopped at module ${String.fromCharCode(64 + (ev.value as number))}.`
      : who === 'ai' ? 'The computer Whitestone is playing.' : who === 'auto' ? 'The computers are playing.' : describe(w);
    // (A computer's wait is named once the pauses before it, perhaps the other side's turn, are shown.)
    const say = () => {
      statusText = aiStopped ? `${aiStopped}. ${what}` : what;
      if (!paused) status.textContent = statusText;
    };
    if (who !== 'ai' && who !== 'auto') say();
    // The keys for this wait, at once: a key pressed during the pauses is held until they end.
    keypad.show(w ? keypadFor(w, who!, noHuman(), game.module === Module.Movement) : RESTING);
    busy = true;
    await playPauses();
    busy = false;
    say();
    if (!w) {
      show(screen.hires());
      return;
    }
    const id = ++waitId;
    void controller.next(w);
    // P's pictures move while it waits: a step (a frame and the original's pauses) at a
    // time, the key looked at between steps.
    while (w.kind === 'space' && w.animate && held === undefined && !controller.holding(w) && id === waitId && !stopped && ev.value === w) {
      busy = true;
      w.animate();
      await playPauses();
      show(screen.hires());
      if (!speed()) await sleep(120);
      busy = false;
    }
    if (held !== undefined) {
      const k = held;
      held = undefined;
      press(k);
    } else controller.release();
  };
  const press = (key: number) => {
    if (ev.done || stopped) return;
    if (busy) { held = key; return; }
    const wasSaving = game.module === 7;
    recorder.key(key);
    ev = gen.next(key);
    if (!started && game.module !== Module.Title && game.module !== Module.Setup && game.module !== Module.Opening) {
      started = true;
      recordButtons(true);
    }
    if (started) keepRecord();
    if (wasSaving || game.module === 7) void putDisk('save', saveDisk.image);
    void settle();
  };
  void settle();
  for (const id of ['caps']) $(id).addEventListener('change', (e) => (e.target as HTMLElement).blur());
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  if (import.meta.env.DEV) (window as any).wotl = { game, wait: () => ev, controller, presenter: () => presenter, purposes: () => client?.purposes() };

  const onKey = (e: KeyboardEvent) => {
    if (stopped) return;
    const target = e.target as HTMLElement;
    if (target.tagName === 'INPUT' || target.tagName === 'SELECT') return;
    // (A keypad button focused from the keyboard presses its own key when clicked.)
    if (target.tagName === 'BUTTON' && target.closest('#keypad')) return;
    const key = appleKey(e, ($<HTMLInputElement>('caps')).checked);
    if (key === undefined) return;
    e.preventDefault();
    humanKey(key);
  };
  window.addEventListener('keydown', onKey);
  // (Saving a record: under Saves and records, greyed out until the game is under way, and
  // beside the players' chips, which show once it is.)
  const recordButtons = (on: boolean) => {
    $<HTMLButtonElement>('record').disabled = !on;
    $<HTMLButtonElement>('record').title = on ? '' : 'Once a game is under way';
  };
  $('record').hidden = false;
  recordButtons(started);
  $('export').hidden = false;
  $('load-save').hidden = false;
  showSavesTab(true);
  let keeping: ReturnType<typeof setTimeout> | undefined;
  const recordJson = () => JSON.stringify(recorder.record(game.state));
  const keepRecord = () => {
    if (keeping) return;
    keeping = setTimeout(() => {
      keeping = undefined;
      void putDisk('record', new TextEncoder().encode(recordJson()));
    }, 500);
  };
  // (The game's start, in the player's local time.)
  const now = new Date();
  const stamp = [now.getFullYear(), now.getMonth() + 1, now.getDate(), now.getHours(), now.getMinutes()]
    .map((n) => String(n).padStart(2, '0')).join('-');
  $('record').onclick = $('record-quick').onclick = () => download(`wotl-game-${stamp}.json`, recordJson());
  $('record-previous').hidden = !previousRecord;
  if (previousRecord) {
    $('record-previous').onclick = () => download('wotl-game-previous.json', new TextDecoder().decode(previousRecord));
  }
  $('export').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([saveDisk.image.slice()], { type: 'application/octet-stream' }));
    a.download = 'WARLANCE-SAVES.DSK';
    a.click();
  };
  if (started) keepRecord();
  return {
    stop: () => {
      stopped = true;
      waitId++;
      controller.stop();
      client?.stop();
      paused = false;
      for (const r of resumes.splice(0)) r();
      pauseButton.hidden = true;
      for (const c of chips) c.chip.onclick = null;
      players.hidden = true;
      $('players-help').hidden = true;
      keypad.show(RESTING);
      window.removeEventListener('keydown', onKey);
    },
    fixes,
    whitestone,
    record: () => (started ? new TextEncoder().encode(recordJson()) : undefined),
  };
}

let session: Session | undefined;

/**
 * Starts a new game in place of what is on the screen; a game under way becomes the
 * previous game (its record kept as the previous game's). With `replace`, the save disk's
 * contents become those (and are stored) once the old game has stopped. With `takeOver`, the
 * game is a record's, from a key of it (`previous`: the previous game's record, if not the stored one; null, none).
 */
async function newGame(disks: OriginalDisks, saveDisk: RdosSaveDisk, replace?: Uint8Array, takeOver?: TakeOver, previous?: Uint8Array | null): Promise<void> {
  const last = session?.record?.();
  session?.stop();
  if (last) await putDisk('record-previous', last);
  if (previous) await putDisk('record-previous', previous);
  if (replace) {
    saveDisk.image.set(replace);
    await putDisk('save', saveDisk.image);
  }
  $('viewer').hidden = true;
  $('record-message').textContent = '';
  $<HTMLInputElement>('record-file').value = '';
  // (The explanation of records unfolded again, its button gone, as before any record.)
  $('watch-about').hidden = true;
  $('watch-about').setAttribute('aria-expanded', 'false');
  $('watch-text').hidden = false;
  if (takeOver) useFixes(settings, recordFixes(takeOver.record));
  session = start(disks, saveDisk, last ?? (previous === null ? undefined : previous ?? await getDisk('record-previous')), takeOver);
  showFixes(disks, saveDisk);
}

/**
 * The options a game takes when it starts (the bug fixes, the Whitestone option): each one
 * active in what is on the screen, or pending (changed since the game started); with any
 * pending, the offer of a new game now, in its group's notice.
 */
function showFixes(disks: OriginalDisks, saveDisk: RdosSaveDisk): void {
  if (!session) return;
  const pending = pendingFixes(settings, session.fixes);
  const players = pendingPlayers(settings, session.whitestone);
  const states: [string, boolean][] = [['coreFixes', pending.includes('core')], ['rulesFixes', pending.includes('rules')], ['whitestoneComputer', players]];
  for (const [id, waits] of states) {
    const state = document.getElementById(`option-${id}-state`);
    if (!state) continue;
    state.textContent = waits ? 'Pending: next game' : 'Active in this game';
    state.classList.toggle('pending', waits);
  }
  offerNewGame($('fixes-notice'), pending.length > 0, 'Bug fixes affect the next game. Start a new game now?', disks, saveDisk);
  offerNewGame($('ai-notice'), players, 'The Whitestone option affects the next game. Start a new game now?', disks, saveDisk);
}

/** A notice offering a new game now (`question`), shown when `show`. */
function offerNewGame(notice: HTMLElement, show: boolean, question: string, disks: OriginalDisks, saveDisk: RdosSaveDisk): void {
  notice.hidden = !show;
  if (!show) return;
  const ask = document.createElement('p');
  ask.textContent = question;
  const warn = document.createElement('p');
  warn.className = 'warning';
  warn.textContent = session?.record
    ? 'This ends the current game immediately and starts again from the beginning. Save the game first if you want to come back to it.'
    : 'This stops the record you are watching and starts a new game from the beginning.';
  const go = document.createElement('button');
  go.type = 'button';
  go.textContent = 'Start a new game';
  go.onclick = () => { go.blur(); void newGame(disks, saveDisk); };
  notice.replaceChildren(ask, warn, go);
}

/**
 * Loading a save disk from a file: checked (save-import.ts), then, once the player agrees,
 * it replaces the browser's save disk and a new game starts, to recall a game from.
 */
function offerSaveLoad(disks: OriginalDisks, saveDisk: RdosSaveDisk): void {
  const input = $<HTMLInputElement>('load-save-file'), message = $('save-message');
  $('load-save').onclick = () => { message.textContent = ''; input.value = ''; input.click(); };
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    const r = readSaveDisk(new Uint8Array(await file.arrayBuffer()));
    if ('problem' in r) { message.textContent = `${file.name} wasn't loaded: ${r.problem}.`; return; }
    const games = r.games.length ? `${r.games.length} saved game${r.games.length > 1 ? 's' : ''}: ${r.games.join(', ')}` : 'no saved games';
    if (!confirm(`Load ${file.name} (${games})?\n\nIt replaces the save disk in this browser, with every game saved on it: download that one first to keep them. `
      + 'The current game ends and a new one starts: recall a saved game from its opening menu.')) return;
    await newGame(disks, saveDisk, r.disk.image);
    message.textContent = `Loaded ${file.name} (${games}).${r.games.length ? ' Recall a saved game from the opening menu.' : ''}`;
  };
}

/**
 * The record viewer, once the disks are loaded: a record chosen ends the game being played,
 * and the bug-fix options become the record's.
 */
function offerRecords(disks: OriginalDisks, saveDisk: RdosSaveDisk): void {
  $('watch').hidden = false;
  const message = $<HTMLDivElement>('record-message');
  // The game played before the records watched (its record, and the previous game's record
  // before it), to go back to.
  let own: { record: Uint8Array; previous?: Uint8Array } | undefined;
  let watching: ReturnType<typeof watchRecord> | undefined;
  let watched: GameRecord | undefined;
  // Leaving the record: its game from the key it has reached, the game before, or a new one.
  $('v-take').onclick = () => {
    if (watched && watching) void newGame(disks, saveDisk, undefined, { record: watched, keys: watching.at() });
  };
  $('v-back').onclick = () => {
    if (!own) return;
    const record = parseRecord(new TextDecoder().decode(own.record));
    void newGame(disks, saveDisk, undefined, { record, keys: record.keys.length }, own.previous ?? null);
  };
  $('v-new').onclick = () => void newGame(disks, saveDisk);
  $<HTMLInputElement>('record-file').onchange = async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    let record;
    try { record = parseRecord(await file.text()); } catch (err) { message.textContent = `That isn't a game record: ${String(err)}`; return; }
    const last = session?.record?.();
    // (From a game, not another record: that game is the one to go back to, if it got under way.)
    if (session?.record) own = last ? { record: last, previous: await getDisk('record-previous') } : undefined;
    session?.stop();
    if (last) await putDisk('record-previous', last);
    $('v-back').hidden = !own;
    const fixes = recordFixes(record);
    useFixes(settings, fixes);
    const onOff = (on: boolean) => (on ? 'on' : 'off');
    message.textContent = `${file.name}: ${record.keys.length} keys, recorded ${record.started.slice(0, 16).replace('T', ' ')}.`
      + ` Bug fixes as it was played: core ${onOff(fixes.core)}, rules ${onOff(fixes.rules)}`
      + `${record.fixes ? '' : ' (a game from before the options: only the fixes made by then)'}; the options now match.`;
    $('viewer').hidden = false;
    // The explanation folds into a button beside the title, out of the viewer's way.
    const about = $<HTMLButtonElement>('watch-about'), text = $('watch-text');
    text.hidden = true;
    about.hidden = false;
    about.setAttribute('aria-expanded', 'false');
    about.onclick = () => {
      text.hidden = !text.hidden;
      about.setAttribute('aria-expanded', String(!text.hidden));
      about.blur();
    };
    for (const id of ['export', 'load-save', 'record', 'record-previous']) $(id).hidden = true;
    showSavesTab(false);
    watched = record;
    watching = watchRecord(record, disks, {
      show: draw,
      play: $('v-play'), step: $('v-step'), phase: $('v-phase'), turn: $('v-turn'), skip: $('v-skip'), end: $('v-end'), gotoTurn: $('v-goto-turn'), goto: $('v-goto'), speed: $('v-speed'), pauses: $('v-pauses'),
      where: $('where'), overview: $('overview'), square: $('square'),
    }, settings);
    session = { stop: watching.stop, fixes, whitestone: !!record.whitestone };
    showFixes(disks, saveDisk);
  };
}

function describe(w: KeyWait): string {
  switch (w.kind) {
    case 'menu': return `${w.title}: arrows (or I, M, J, K) to move, space to choose`;
    case 'space': return w.playOn ? 'Game over. Press C to continue playing on.' : 'Space to go on';
    case 'key': return w.prompt ?? 'Any key to go on';
    case 'cursor': return `${w.prompt}: arrows to move, space to choose`;
    case 'direction': return 'Arrows to move the unit, space to end the move';
    case 'text': return `${w.prompt}: type, then RETURN`;
  }
}

/**
 * The game's three disk images, from the site (../disks/, beside the page: copied there by
 * tools/build-site.mjs; in development, served from local.config.json by vite.config.ts).
 */
async function siteDisks(): Promise<OriginalDisks> {
  const images = await Promise.all(['disk1', 'disk2', 'disk3'].map(async (k) => {
    const r = await fetch(`../disks/${k}.dsk`);
    if (!r.ok) throw new Error(`${k}.dsk: ${r.status} ${r.statusText}`);
    return new Uint8Array(await r.arrayBuffer());
  }));
  const d = identify(images);
  if (typeof d === 'string') throw new Error(d);
  return d;
}

async function main(): Promise<void> {
  const message = $<HTMLDivElement>('message');
  let d: OriginalDisks;
  try {
    d = await siteDisks();
  } catch (e) {
    message.textContent = `The game's disks didn't load (${String(e)}). Reload the page to try again.`;
    return;
  }
  const stored = await getDisk('save');
  const saveDisk = stored ? new RdosSaveDisk(stored) : RdosSaveDisk.blank(d.gameFront.file('SSI.INIT'));
  // The last session's game record becomes the previous game's.
  const last = await getDisk('record');
  if (last) await putDisk('record-previous', last);
  session = start(d, saveDisk, last ?? await getDisk('record-previous'));
  settings.onChange((id) => { if (id === 'coreFixes' || id === 'rulesFixes' || id === 'whitestoneComputer') showFixes(d, saveDisk); });
  showFixes(d, saveDisk);
  offerRecords(d, saveDisk);
  offerSaveLoad(d, saveDisk);
}

void main();
