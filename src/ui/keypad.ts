// The on-screen keypad, for phones and tablets.
//
// One layout that holds still: a direction pad, always the same size, with the action button
// (CHOOSE, SELECT, END MOVE, CONTINUE) always in the same place beside it. Directions the wait
// can't use are greyed, not removed. The pad has all eight directions (the original's letters
// round K) on every map cursor and through the movement phase, the four arrows otherwise. Only
// the accelerator menu (1 to 4) and a typed line (naming a saved game, on the device's own
// keyboard) show something else. Every button presses exactly the Apple key it stands for,
// through the same path as the keyboard, so game records and replays can't tell the two apart.

import type { KeyWait } from '../engine/rules/context';

/** The Apple //e's codes for the keypad's keys (keys.ts gives the keyboard's). */
export const KEY = {
  up: 11, down: 10, left: 8, right: 21, space: 32, return: 13, backspace: 8,
  /** Module D's directions 1 to 8, north then clockwise: I O K , M N J U. */
  eight: [73, 79, 75, 44, 77, 78, 74, 85],
} as const;

export interface KeypadAction { label: string; key: number }
export type KeypadLayout =
  /**
   * The direction pad, four-way or eight-way; `live`: which directions work now (all, only
   * the straight ones, or none); beside it the action, or a note.
   */
  | { kind: 'pad'; pad: 'four' | 'eight'; live: 'all' | 'straight' | 'none'; action?: KeypadAction; note?: string }
  /** Number keys in place of the pad. */
  | { kind: 'digits'; actions: KeypadAction[] }
  /** The device's keyboard, and the action (RETURN). */
  | { kind: 'typing'; action: KeypadAction };

/**
 * The keypad for `wait`. `who` answers it (controller.ts); `noHuman`: the computer plays both
 * sides, when space pauses and goes on (main.ts); `movement`: the game is in its movement phase.
 */
export function keypadFor(wait: KeyWait, who: 'human' | 'ai' | 'auto', noHuman: boolean, movement: boolean): KeypadLayout {
  const pad = movement ? 'eight' : 'four';
  const space = (label: string) => ({ label, key: KEY.space });
  if (who !== 'human') {
    return noHuman ? { kind: 'pad', pad, live: 'none', action: space('PAUSE / GO ON') }
      : { kind: 'pad', pad, live: 'none', note: 'The computer is playing.' };
  }
  switch (wait.kind) {
    case 'menu': return { kind: 'pad', pad, live: pad === 'eight' ? 'straight' : 'all', action: space('CHOOSE') };
    case 'cursor': return { kind: 'pad', pad: 'eight', live: 'all', action: space('SELECT') };
    case 'direction': return { kind: 'pad', pad: 'eight', live: 'all', action: space('END MOVE') };
    case 'space': return wait.playOn ? { kind: 'digits', actions: [{ label: 'C · PLAY ON', key: 67 }] } : { kind: 'pad', pad, live: 'none', action: space('CONTINUE') };
    case 'text': return { kind: 'typing', action: { label: 'RETURN', key: KEY.return } };
    case 'key': {
      const range = wait.prompt?.match(/(\d) to (\d)/);
      if (!range) return { kind: 'pad', pad, live: 'none', action: space('CONTINUE') };
      const actions: KeypadAction[] = [];
      for (let n = Number(range[1]); n <= Number(range[2]); n++) actions.push({ label: String(n), key: 48 + n });
      return { kind: 'digits', actions };
    }
  }
}

/** The pad between waits: the same size, nothing live. */
export const RESTING: KeypadLayout = { kind: 'pad', pad: 'four', live: 'none' };

/** The four arrows: grid area, compass bearing in degrees, key. */
const FOUR: [string, number, number][] = [
  ['n', 0, KEY.up], ['w', 270, KEY.left], ['e', 90, KEY.right], ['s', 180, KEY.down],
];
const COMPASS = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'];
const COMPASS_NAME = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

/**
 * An arrow pointing `bearing` degrees clockwise from north: one drawing, turned, so all eight
 * are the same size (the page's font has the straight arrows but not the diagonal ones).
 */
function arrow(bearing: number): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'keypad-arrow');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.transform = `rotate(${bearing}deg)`;
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', 'M12 20V4M5 11l7-7 7 7');
  svg.append(path);
  return svg;
}

/** The keypad on the page: `container` filled with the buttons for each wait; `press` takes a key. */
export class Keypad {
  private text: HTMLInputElement;
  private typed = '';

  constructor(private container: HTMLElement, private press: (key: number) => void) {
    // A typed line goes through a text box of our own, so the device opens its keyboard. Each
    // change to its value becomes keys: new characters as typed, fewer as backspaces.
    this.text = document.createElement('input');
    Object.assign(this.text, { type: 'text', autocomplete: 'off', spellcheck: false, className: 'keypad-text' });
    this.text.setAttribute('autocapitalize', 'characters');
    this.text.setAttribute('autocorrect', 'off');
    this.text.setAttribute('enterkeyhint', 'done');
    this.text.setAttribute('aria-label', 'Type here');
    this.text.addEventListener('input', () => this.sync());
    this.text.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); this.send(KEY.return); this.clear(); }
    });
  }

  /** Shows the keys for `layout`. */
  show(layout: KeypadLayout): void {
    const typingBefore = this.container.contains(this.text);
    this.container.replaceChildren();
    if (layout.kind === 'digits') {
      const row = this.div('keypad-digits');
      for (const a of layout.actions) row.append(this.button(a.label, a.key));
      this.container.append(row);
      return;
    }
    if (layout.kind === 'typing') {
      const row = this.div('keypad-typing');
      row.append(this.text, this.button(layout.action.label, layout.action.key));
      this.container.append(row);
      if (!typingBefore) { this.clear(); this.text.focus(); }
      return;
    }
    const pad = this.div('keypad-pad');
    if (layout.pad === 'four') {
      for (const [area, bearing, key] of FOUR) pad.append(this.button(arrow(bearing), key, area, `Arrow ${COMPASS_NAME[COMPASS.indexOf(area)]}`, layout.live === 'none'));
    } else {
      KEY.eight.forEach((key, i) => {
        const diagonal = i % 2 === 1;
        const off = layout.live === 'none' || (layout.live === 'straight' && diagonal);
        pad.append(this.button(arrow(45 * i), key, COMPASS[i]!, `Move ${COMPASS_NAME[i]!} (${String.fromCharCode(key)})`, off));
      });
    }
    const side = this.div('keypad-side');
    if (layout.action) side.append(this.button(layout.action.label, layout.action.key, undefined, undefined, false, 'keypad-action'));
    else if (layout.note) side.append(Object.assign(document.createElement('p'), { className: 'keypad-note', textContent: layout.note }));
    this.container.append(pad, side);
  }

  private div(className: string): HTMLDivElement {
    return Object.assign(document.createElement('div'), { className });
  }

  private button(label: string | Node, key: number, area?: string, name?: string, disabled = false, className = ''): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.append(label);
    b.disabled = disabled;
    if (className) b.className = className;
    if (area) b.style.gridArea = area;
    if (name) b.setAttribute('aria-label', name);
    b.addEventListener('click', () => {
      b.blur();
      this.send(key);
      if (key === KEY.return) this.clear();
    });
    return b;
  }

  private send(key: number): void {
    // A tick under the finger, where the device allows it (only during a real tap).
    if (navigator.userActivation?.isActive) navigator.vibrate?.(8);
    this.press(key);
  }

  private sync(): void {
    const now = this.text.value.toUpperCase();
    let same = 0;
    while (same < now.length && same < this.typed.length && now[same] === this.typed[same]) same++;
    for (let i = same; i < this.typed.length; i++) this.press(KEY.backspace);
    for (const ch of now.slice(same)) {
      const c = ch.charCodeAt(0);
      if (c >= 32 && c < 127) this.press(c);
    }
    this.typed = now;
  }

  private clear(): void {
    this.text.value = '';
    this.typed = '';
  }
}
