// The presenter: the computer Whitestone's turn on screen, written clean-room from
// docs/rules/computer-whitestone.md. The computer Whitestone plays through the human modules,
// so the game's own screen (the real screen) shows what a human Whitestone would see; the
// presenter draws instead, on a screen of its own over the same state block, what the original
// shows when it plays a computer side: B's SETTING OBJECTIVES, C's map with each unit stepping,
// its marker and its pauses, and the computer branches of E, K, W and A. The battle prompts
// the AI answers in F and J are only noted, and painted over on the real screen before it is
// shown again (`repaint`).
//
// It is not a module: it yields no wait, draws no random number and writes nothing into the
// state block itself (its screen's boxes write $FCA7, which nothing reads).

import type { KeyWait, MapTablesApi, ScreenApi } from '../../engine/api';
import { rowBase } from '../../engine/apple2-screen';
import { Module } from '../../engine/rules/context';
import { MG, SL, STATE_BASE, TU, UD, UN } from '../../engine/state/block';
import type { StateBlock } from '../../engine/state/block';
import { W_PASS_CYCLES } from '../quests/quests';

/** Main memory $0000–$BFFF. */
const MAIN_SIZE = 0xc000;
/** Hi-res page 1, $2000–$3FFF. */
const HIRES = 0x2000;
const HIRES_SIZE = 0x2000;

/** Whitestone's slots, 0 to 159; its entries follow the Highlord's 180. */
const WHITESTONE_SLOTS = 160;
const WHITESTONE_FIRST_ENTRY = 180;

/** Unit array 2: a unit's OP in its low six bits. */
const U2 = MG + 2 * 255;

/** The pauses: C's window centred, its marker put on, and a step. */
const CENTRE_CYCLES = 530000;
const MARKER_CYCLES = 330000;
const STEP_CYCLES = 380000;
/** A's computer-side `delay` 1500 at computerSideDelay: 1500 passes of 677 cycles. */
const ARRIVAL_CYCLES = 1015500;
/** One pass of a compiled loop (`CYCLES_PER_PASS.compiled`): K's `delay` is counted in them. */
const COMPILED_PASS = 677;

/** The unit menu's and the MOVE menu's titles in D, and the space key. */
const SPACE_KEY = 32;

/** W's hero menus' columns, by the first item. */
const HERO_COLUMNS = new Map<string, readonly number[]>([
  ['REST', [3, 9, 19]],
  ['REST PARTY', [3, 15, 25]],
  ['ESCAPE', [3, 11, 17]],
]);

/** A text cell: left, top, right and bottom, in columns 0–39 and rows 0–23. */
type Cell = readonly [number, number, number, number];

/** F's battle screen and everything inside it but the menu lines' inside (rows 18 and 20). */
const F_CELLS: readonly Cell[] = [
  [0, 0, 39, 17], [0, 18, 0, 18], [39, 18, 39, 18], [0, 19, 39, 19], [0, 20, 0, 20], [39, 20, 39, 20], [0, 21, 39, 23],
];
/** J's ENTER MAELSTROM?: the whole screen. */
const WHOLE_SCREEN: readonly Cell[] = [[0, 0, 39, 23]];
/** J's other prompts: the lines below the map. */
const BELOW_MAP: readonly Cell[] = [[0, 20, 39, 23]];

/** A battle prompt of the AI's, noted for `repaint`. */
interface Prompt {
  cells: readonly Cell[];
  /** The real screen's hi-res page at the wait. */
  frame: Uint8Array;
  /** The real screen's count of clears at the wait. */
  clears: number;
}

export class Presenter {
  /** The square the marker is drawn on, or undefined for none. */
  private marker_: [number, number] | undefined;
  /** The hero menu last drawn: its three texts and columns, or undefined for none. */
  private heroMenu: { texts: readonly string[]; columns: readonly number[] } | undefined;
  /** The module whose wait was last given to `module`, or undefined. */
  private lastModule: Module | undefined;
  /** F's and J's prompts noted since the last `repaint`. */
  private prompts: Prompt[] = [];

  constructor(
    private readonly state: StateBlock,
    private readonly tables: () => MapTablesApi,
    readonly screen: ScreenApi,
  ) {}

  /** The stretch begins on the frame last shown, over the real screen's main memory (Part 1). */
  begin(shown: Uint8Array, ram: Uint8Array): void {
    this.screen.ram.set(ram.subarray(0, MAIN_SIZE));
    this.screen.ram.set(shown.subarray(0, HIRES_SIZE), HIRES);
    this.lastModule = undefined;
    this.heroMenu = undefined;
  }

  /** B's screen, with WHITESTONE and the column moved to keep it centred (Part 2). */
  objectives(): void {
    const s = this.screen;
    s.home();
    s.call(3528);
    s.vtab(10);
    s.htab(5);
    s.print('WHITESTONE SETTING OBJECTIVES');
    s.cr();
  }

  /** C's screen: the map's corner, its marker and WHITESTONE MOVING (Part 3). */
  moving(): void {
    const s = this.screen;
    this.marker_ = undefined;
    s.poke(880, 0);
    s.home();
    s.call(3528);
    s.poke(3225, 1);
    s.poke(801, 0);
    s.poke(798, 0);
    s.poke(837, 255);
    s.poke(843, 255);
    this.windowOn(0, 0);
    this.marker(0, 0);
    s.vtab(22);
    s.htab(11);
    s.print('WHITESTONE MOVING');
    s.cr();
  }

  /**
   * After one of the AI's keys in D: the end of the last move taken off, a unit's move begun
   * centred, each Whitestone slot that moved drawn as C draws it, and a move ended with EXIT
   * taken off (Part 4).
   */
  afterKey(before: Uint8Array, wait: KeyWait, key: number): void {
    const isMoveMenu = wait.kind === 'menu' && wait.title === 'MOVE';
    if (wait.kind !== 'direction' && !isMoveMenu) this.takeOff();
    if (wait.kind === 'menu' && wait.title === 'UNIT' && key === SPACE_KEY && wait.options[wait.selected] === 'MOVE') {
      this.begins(before);
    }
    for (let slot = 0; slot < WHITESTONE_SLOTS; slot += 1) {
      const at = UD + 4 * (WHITESTONE_FIRST_ENTRY + slot);
      const ox = before[at - STATE_BASE]!;
      const oy = before[at + 1 - STATE_BASE]!;
      const nx = this.state.peek(at);
      const ny = this.state.peek(at + 1);
      if (ox !== nx || oy !== ny) this.change(ox, oy, nx, ny);
    }
    if (isMoveMenu && key === SPACE_KEY && wait.options[wait.selected] === 'EXIT') this.takeOff();
  }

  /** Draws nothing: the frame stays (Part 5). */
  hold(): void {}

  /** One of the AI's waits in a module other than D; a pause in cycles, 0 for none (Part 5). */
  module(module: Module, wait: KeyWait, real: ScreenApi): number {
    let cycles = 0;
    switch (module) {
      case Module.Diplomacy:
        if (this.lastModule !== Module.Diplomacy) this.diplomacyScreen();
        break;
      case Module.Subversion:
        if (this.lastModule !== Module.Subversion) {
          this.subversionScreen();
          cycles = this.subversionPause();
        }
        break;
      case Module.Quests:
        cycles = this.questScreens(wait, real);
        break;
      case Module.Reinforcements:
        cycles = this.reinforcementScreens(wait, real);
        break;
      case Module.Combat:
      case Module.Naval:
        this.note(module, wait, real);
        this.hold();
        break;
      default:
        this.hold();
    }
    this.lastModule = module;
    return cycles;
  }

  /** Before the real screen is shown again, the AI's battle prompts painted over on it (Part 6). */
  repaint(real: ScreenApi): void {
    const prompts = this.prompts;
    this.prompts = [];
    for (const p of prompts) {
      if (real.clears !== p.clears) continue;
      for (const [left, top, right, bottom] of p.cells) {
        for (let r = top; r <= bottom; r += 1) this.paintSpan(real, p.frame, r, left, right);
      }
    }
  }

  // ---- Part 4: a change of a slot ----------------------------------------------------------

  private change(ox: number, oy: number, nx: number, ny: number): void {
    const t = this.tables();
    const oldOn = ox <= t.maxX && oy <= t.maxY;
    const newOn = nx <= t.maxX && ny <= t.maxY;
    const map = this.screen.map;
    if (!oldOn || !newOn) {
      // Going aboard a fleet or put ashore: a plain redraw of the square on the map.
      if (oldOn) map.changedSquare(ox, oy);
      if (newOn) map.changedSquare(nx, ny);
      return;
    }
    map.changedSquare(ox, oy);
    this.screen.poke(8, nx);
    this.screen.poke(9, ny);
    map.follow();
    map.changedSquare();
    map.cursor();
    this.marker_ = [nx, ny];
    this.screen.work(STEP_CYCLES);
  }

  /** A unit's move begins: if the unit chosen for MOVE has OP left, the window on its square. */
  private begins(before: Uint8Array): void {
    const at = (a: number) => before[a - STATE_BASE]!;
    const slot = at(UN);
    const entry = UD + 4 * (WHITESTONE_FIRST_ENTRY + slot);
    const unit = at(SL + slot + WHITESTONE_FIRST_ENTRY);
    if ((at(U2 + unit) & 63) === 0) return;
    const x = at(entry);
    const y = at(entry + 1);
    this.windowOn(x, y);
    this.marker_ = [x, y];
  }

  /** The marker's square drawn normally, and forgotten; nothing when there is none. */
  private takeOff(): void {
    const square = this.marker_;
    if (square === undefined) return;
    const s = this.screen;
    s.poke(8, square[0]);
    s.poke(9, square[1]);
    s.call(3531);
    this.marker_ = undefined;
  }

  /** C's showWindow: the window centred on (x, y), its pause, the marker and its pause. */
  private windowOn(x: number, y: number): void {
    const s = this.screen;
    s.poke(8, x);
    s.poke(9, y);
    s.call(3534);
    s.work(CENTRE_CYCLES);
    this.marker(x, y);
    s.work(MARKER_CYCLES);
  }

  /** C's showCursor: square (x, y) drawn inverted. */
  private marker(x: number, y: number): void {
    const s = this.screen;
    s.poke(8, x);
    s.poke(9, y);
    s.call(3492);
  }

  // ---- Part 5: the screens of E, K, W and A ------------------------------------------------

  /** The text window as the whole screen. */
  private wholeWindow(): void {
    const s = this.screen;
    s.poke(32, 0);
    s.poke(33, 40);
    s.poke(34, 0);
    s.poke(35, 24);
  }

  /** WL2.DAT's word w printed (0 HIGHLORD, 1 WHITESTONE). */
  private word(w: number): void {
    const s = this.screen;
    s.poke(0, w);
    s.poke(44, 83);
    s.poke(45, 222);
    s.call(3537);
  }

  /** E's PLEASE WAIT A MOMENT in its box. */
  private diplomacyScreen(): void {
    const s = this.screen;
    this.wholeWindow();
    s.home();
    s.call(3528);
    s.boxAt(0, 0, 39, 23);
    s.boxAt(7, 9, 30, 13);
    s.vtab(12);
    s.htab(10);
    s.print('PLEASE WAIT A MOMENT');
    s.cr();
  }

  /** K's computer frame: the side's SUBVERSION PHASE in its box. */
  private subversionScreen(): void {
    const s = this.screen;
    this.wholeWindow();
    s.home();
    s.call(3528);
    s.boxAt(0, 0, 39, 23);
    s.boxAt(5, 8, 33, 12);
    s.vtab(11);
    s.htab(8);
    this.word(this.state.peek(TU + 1));
    s.print(' SUBVERSION PHASE');
    s.cr();
  }

  /** K's `delay` 3000 + 500 × UN+30, in cycles. */
  private subversionPause(): number {
    return (3000 + 500 * this.state.peek(UN + 30)) * COMPILED_PASS;
  }

  /** K with no units for the computer side: its box, NO UNITS AVAILABLE!! and two pauses (Part 5). */
  noUnits(): void {
    const s = this.screen;
    this.subversionScreen();
    this.lastModule = Module.Subversion;
    const cycles = this.subversionPause();
    s.vtab(8);
    s.htab(10);
    s.inverse();
    s.print('NO UNITS AVAILABLE!!');
    s.normal();
    s.work(cycles);
    s.work(cycles);
  }

  /** At a real pause of W after the AI's key at a hero's menu: the result under the menu as drawn (Part 5). */
  result(real: ScreenApi): void {
    this.copyReal(real);
    this.drawHeroMenu();
  }

  /** The hero menu noted, item 0 in inverse; nothing when none is noted. */
  private drawHeroMenu(): void {
    const menu = this.heroMenu;
    if (menu === undefined) return;
    const s = this.screen;
    for (let a = 0; a < 3; a += 1) {
      if (a === 0) s.inverse();
      s.vtab(18);
      s.htab(menu.columns[a]!);
      s.print(menu.texts[a]!);
      s.cr();
      s.normal();
    }
  }

  /** The real screen's main memory copied into the presenter's. */
  private copyReal(real: ScreenApi): void {
    this.screen.ram.set(real.ram.subarray(0, MAIN_SIZE));
  }

  /** W: a hero's choice with item 0 highlighted, or the champions with no PRESS line. */
  private questScreens(wait: KeyWait, real: ScreenApi): number {
    const s = this.screen;
    if (wait.kind === 'menu' && wait.title === 'HERO') {
      this.copyReal(real);
      const columns = HERO_COLUMNS.get(wait.options[0]!);
      if (columns === undefined) {
        this.heroMenu = undefined;
        return 0;
      }
      this.heroMenu = { texts: wait.options.slice(0, 3), columns };
      this.drawHeroMenu();
    }
    if (wait.kind === 'space' && wait.screen === 'champions') {
      this.copyReal(real);
      s.normal();
      s.vtab(22);
      s.htab(3);
      s.spc(25);
      return (6000 + 1000 * this.state.peek(UN + 30)) * W_PASS_CYCLES;
    }
    return 0;
  }

  /** A: an arrival or item with no PRESS line, or the side's REPLACEMENT PHASE alone. */
  private reinforcementScreens(wait: KeyWait, real: ScreenApi): number {
    const s = this.screen;
    if (wait.kind !== 'space') return 0;
    if (wait.screen === 'arrival') {
      this.copyReal(real);
      s.normal();
      s.vtab(real.ram[0x25]! + 1);
      s.htab(1);
      s.print(' '.repeat(39));
      return ARRIVAL_CYCLES;
    }
    if (wait.screen === 'replacements') {
      this.copyReal(real);
      s.call(3549);
      s.inverse();
      s.vtab(21);
      s.htab(1);
      this.word(this.state.peek(TU + 1));
      s.print(' REPLACEMENT PHASE');
      s.cr();
      s.normal();
    }
    return 0;
  }

  // ---- Parts 5 and 6: the battle prompts ---------------------------------------------------

  /** A prompt of F or J noted: where it was drawn, the real frame and the clears now. */
  private note(module: Module, wait: KeyWait, real: ScreenApi): void {
    let cells = F_CELLS;
    if (module === Module.Naval) {
      cells = wait.kind === 'menu' && wait.title === 'ENTER MAELSTROM?' ? WHOLE_SCREEN : BELOW_MAP;
    }
    this.prompts.push({ cells, frame: Uint8Array.from(real.hires()), clears: real.clears });
  }

  /** Text row r's span from column left to right: the presenter's bytes if still the prompt's. */
  private paintSpan(real: ScreenApi, frame: Uint8Array, r: number, left: number, right: number): void {
    const base = rowBase(r);
    for (let line = 0; line < 8; line += 1) {
      for (let c = left; c <= right; c += 1) {
        const a = base + 1024 * line + c;
        if (real.ram[a] !== frame[a - HIRES]) return;
      }
    }
    for (let line = 0; line < 8; line += 1) {
      for (let c = left; c <= right; c += 1) {
        const a = base + 1024 * line + c;
        real.ram[a] = this.screen.ram[a]!;
      }
    }
  }
}
