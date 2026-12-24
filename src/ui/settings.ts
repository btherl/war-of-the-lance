// The player's options: one list (OPTIONS), shown on the play page by group and kept in
// this browser. An option is either a choice (a select) or a toggle (a checkbox).
//
// Display options, and the bug fixes (engine/fixes.ts: two groups, each with the list of
// its fixes under Details), which a game takes when it starts (`gameFixes`). Gameplay
// variants and computer-player options go here too, each in its own group; options that
// change the game itself also need passing to the engine (GameOptions) when a game starts.

import { FIX_GROUPS, FIXES, type FixGroup, LEGACY_FIXES } from '../engine/fixes';
import type { PauseLabel } from '../engine/api';

export type OptionGroup = 'display' | 'watch' | 'gameplay' | 'fixes' | 'ai';

const GROUP_TITLES: Record<OptionGroup, string> = {
  display: 'Display',
  watch: 'Computer VS Computer',
  gameplay: 'Gameplay',
  fixes: 'Bug fixes',
  ai: 'Computer player',
};

/** A line under a group's title, saying what the group is for. */
const GROUP_NOTES: Partial<Record<OptionGroup, string>> = {
  watch: 'Delays for computer-only games, so you can play on fast speed but not miss the important bits.',
};

interface OptionBase {
  id: string;
  group: OptionGroup;
  label: string;
  /** A line under the option, saying what it does. */
  help?: string;
  /** A bug-fix group: its fixes listed under Details. */
  fixes?: FixGroup;
}
export interface ChoiceOption extends OptionBase {
  kind: 'choice';
  choices: readonly { value: string; label: string }[];
  default: string;
}
export interface ToggleOption extends OptionBase {
  kind: 'toggle';
  default: boolean;
}
export type OptionDef = ChoiceOption | ToggleOption;

/** What the delays of a game with no human are for (owner.ts: `lingerOf`). */
export type Linger = 'news' | 'score' | 'battle' | 'quests' | 'alliance';

const DELAYS = [
  { value: '0', label: 'No delay' },
  { value: '1', label: '1 second' },
  { value: '2', label: '2 seconds' },
  { value: '5', label: '5 seconds' },
  { value: '10', label: '10 seconds' },
] as const;

/** A delay of the computer-against-computer group: seconds added to what the speed shows. */
function watchDelay<I extends string>(id: I, label: string, help: string, dflt: string) {
  return {
    id, group: 'watch', kind: 'choice', label, help,
    choices: DELAYS, default: dflt,
  } as const;
}

export const OPTIONS = [
  {
    id: 'video', group: 'display', kind: 'choice', label: 'Video',
    help: "How the screen looks: as on a colour TV, a colour or monochrome monitor, or an RGB card (sharp pixels, colour without fringes). These are AppleWin's video modes.",
    choices: [
      { value: 'tv', label: 'Color TV' },
      { value: 'monitor', label: 'Color (Composite Monitor)' },
      { value: 'rgb', label: 'Color (RGB)' },
      { value: 'amber', label: 'Monochrome (Amber)' },
      { value: 'green', label: 'Monochrome (Green)' },
      { value: 'white', label: 'Monochrome (White)' },
    ],
    default: 'tv',
  },
  {
    id: 'speed', group: 'display', kind: 'choice', label: 'Speed',
    help: 'Speeds up movement and in-game pauses.',
    choices: [
      { value: '1', label: 'Original' },
      { value: '2', label: '2×' },
      { value: '3', label: '3×' },
      { value: '4', label: '4×' },
      { value: '8', label: '8×' },
      { value: '0', label: 'No pauses' },
    ],
    default: '2',
  },
  {
    id: 'fastObjectives', group: 'display', kind: 'toggle', label: 'Fast Highlord objectives',
    help: 'In the original, Highlord took around 38 seconds to think.  This reduces thinking time to 2 seconds.',
    default: true,
  },
  {
    id: 'keypad', group: 'display', kind: 'choice', label: 'On-screen keys',
    help: 'Buttons under the screen for the keys the game is waiting for. Auto shows them on touch screens.',
    choices: [
      { value: 'auto', label: 'Auto' },
      { value: 'on', label: 'Always' },
      { value: 'off', label: 'Never' },
    ],
    default: 'auto',
  },
  watchDelay('watchNews', 'News', 'How long to show news items for.', '5'),
  watchDelay('watchScore', 'Score', 'How long to show country allegiance list and score for.', '10'),
  watchDelay('watchBattle', 'Battle results', 'How long to show battle results for.', '5'),
  watchDelay('watchQuests', 'Quests', 'How long to show quest messages for.', '2'),
  watchDelay('watchAlliance', 'Alliances', "How long to show a new ally's units on the map for.", '5'),
  {
    id: 'coreFixes', group: 'fixes', kind: 'toggle', label: FIX_GROUPS.core.title,
    help: 'Bugs where the original game read the wrong memory.  Some of these are random memory reads, others read the wrong unit id.  Recommended to leave on.  Takes effect from the next game start.',
    default: true, fixes: 'core',
  },
  {
    id: 'rulesFixes', group: 'fixes', kind: 'toggle', label: FIX_GROUPS.rules.title,
    help: "Incorrect implementations of the rules, such as strong defenders retreating, while weak defenders stand and fight.  Recommended to leave on, unless you're nostalgic for the original weird behaviour.  Takes effect from the next game start.",
    default: true, fixes: 'rules',
  },
  {
    id: 'whitestoneComputer', group: 'ai', kind: 'toggle', label: 'Whitestone AI',
    help: "Adds option for Whitestone computer player.  When Whitestone sets objectives, it's using your cpu for the thinking (and maybe to mine bitcoin), so this can't be sped up by settings.  Takes effect from the next game start.",
    default: true,
  },
] as const satisfies readonly OptionDef[];

export type OptionId = (typeof OPTIONS)[number]['id'];

/** The options besides the bug fixes that a game takes when it starts: the page shows whether each waits for the next game. */
const NEXT_GAME: ReadonlySet<string> = new Set<OptionId>(['whitestoneComputer']);

type ValueOf<D> = D extends { kind: 'toggle' } ? boolean : string;
export type OptionValue<K extends OptionId> = ValueOf<Extract<(typeof OPTIONS)[number], { id: K }>>;

const STORAGE_KEY = 'wotl-options';

/** The Apple //e's clock. */
export const CPU_HZ = 1_020_484;

/**
 * How long a pause of the original's is shown, in milliseconds (0: not at all): as long as
 * it took on the //e, divided by the speed; HIGHLORD SETTING OBJECTIVES 2 seconds whatever
 * the speed, with Fast Highlord objectives.
 */
export function pauseMillis(settings: Settings, cycles: number, label?: PauseLabel): number {
  if (label === 'highlordObjectives' && settings.get('fastObjectives')) return 2000;
  const speed = Number(settings.get('speed'));
  return speed ? cycles / CPU_HZ * 1000 / speed : 0;
}

const LINGER_OPTION = { news: 'watchNews', score: 'watchScore', battle: 'watchBattle', quests: 'watchQuests', alliance: 'watchAlliance' } as const;

/** How much longer a game with no human shows `kind` than the speed allows, in milliseconds. */
export function lingerMillis(settings: Settings, kind: Linger): number {
  return Number(settings.get(LINGER_OPTION[kind])) * 1000;
}

/** The bug fixes a game starting now plays with (GameOptions.fixes). */
export function gameFixes(settings: Settings): GroupFixes {
  return { core: settings.get('coreFixes'), rules: settings.get('rulesFixes') };
}

export type GroupFixes = { core: boolean; rules: boolean };

/** The groups whose option differs from what the game on screen plays with: they wait for the next game. */
export function pendingFixes(settings: Settings, active: GroupFixes): FixGroup[] {
  const now = gameFixes(settings);
  return (['core', 'rules'] as const).filter((g) => now[g] !== active[g]);
}

/**
 * Whether the Whitestone option differs from the game on screen (`active`: whether that game
 * offers the choice): like the bug fixes, it waits for the next game.
 */
export function pendingPlayers(settings: Settings, active: boolean): boolean {
  return settings.get('whitestoneComputer') !== active;
}

/** A game record's bug fixes by group: its own, or, from before the options, LEGACY_FIXES's groups. */
export function recordFixes(record: { fixes?: GroupFixes }): GroupFixes {
  return record.fixes ?? { core: LEGACY_FIXES.core, rules: LEGACY_FIXES.rules };
}

/** Sets the bug-fix options to `fixes` (a record's, when it is loaded). */
export function useFixes(settings: Settings, fixes: GroupFixes): void {
  settings.set('coreFixes', fixes.core);
  settings.set('rulesFixes', fixes.rules);
}

/** The list of a group's fixes, folded under Details: each bug, the fix, and why, where the rule is our guess. */
function fixDetails(group: FixGroup): HTMLElement {
  const box = document.createElement('details');
  box.className = 'fixes';
  const summary = document.createElement('summary');
  summary.textContent = 'Details';
  box.append(summary);
  const list = document.createElement('dl');
  for (const f of (FIXES as readonly { group: FixGroup; title: string; bug: string; fix: string; why?: string }[]).filter((x) => x.group === group)) {
    const dt = document.createElement('dt');
    dt.textContent = f.title;
    const dd = document.createElement('dd');
    for (const [label, text] of [['The original', f.bug], ['Fixed', f.fix], ['Why this fix', f.why]] as const) {
      if (!text) continue;
      const p = document.createElement('p');
      const b = document.createElement('b');
      b.textContent = `${label}: `;
      p.append(b, text);
      dd.append(p);
    }
    list.append(dt, dd);
  }
  const more = document.createElement('p');
  more.innerHTML = 'The whole story of each, with the code: <a href="../bugs.html">Bugs in the original</a>.';
  box.append(list, more);
  return box;
}

/** The options' current values, read from and saved to this browser's storage. */
export class Settings {
  private values: Record<string, string | boolean> = {};
  private listeners: ((id: OptionId) => void)[] = [];

  constructor() {
    let stored: Record<string, unknown> = {};
    try {
      stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<string, unknown>;
    } catch { /* no storage: the defaults */ }
    for (const o of OPTIONS as readonly OptionDef[]) {
      const v = stored[o.id];
      const valid = o.kind === 'toggle' ? typeof v === 'boolean' : o.choices.some((c) => c.value === v);
      this.values[o.id] = valid ? (v as string | boolean) : o.default;
    }
  }

  get<K extends OptionId>(id: K): OptionValue<K> {
    return this.values[id] as OptionValue<K>;
  }

  set<K extends OptionId>(id: K, value: OptionValue<K>): void {
    this.values[id] = value;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.values));
    } catch { /* not kept: still applies now */ }
    for (const f of this.listeners) f(id);
  }

  onChange(f: (id: OptionId) => void): void {
    this.listeners.push(f);
  }
}

/** The options panel: a fieldset per group, each option's control with its help line. */
export function renderOptions(container: HTMLElement, settings: Settings): void {
  container.replaceChildren();
  const groups = [...new Set((OPTIONS as readonly OptionDef[]).map((o) => o.group))];
  for (const group of groups) {
    const set = document.createElement('fieldset');
    const legend = document.createElement('legend');
    legend.textContent = GROUP_TITLES[group];
    set.append(legend);
    const note = GROUP_NOTES[group];
    if (note) {
      const p = document.createElement('p');
      p.className = 'group-note';
      p.textContent = note;
      set.append(p);
    }
    for (const o of (OPTIONS as readonly OptionDef[]).filter((x) => x.group === group)) {
      const row = document.createElement('div');
      row.className = 'option';
      const label = document.createElement('label');
      const id = `option-${o.id}`;
      label.htmlFor = id;
      label.textContent = o.label;
      let control: HTMLInputElement | HTMLSelectElement;
      if (o.kind === 'toggle') {
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.checked = settings.get(o.id as OptionId) as boolean;
        box.onchange = () => settings.set(o.id as OptionId, box.checked as never);
        settings.onChange((changed) => { if (changed === o.id) box.checked = settings.get(changed) as boolean; });
        control = box;
        row.append(box, label);
        // Whether the game on screen plays with it, or it waits for the next game (main.ts fills it in).
        if (o.fixes || NEXT_GAME.has(o.id)) {
          const state = document.createElement('span');
          state.className = 'fix-state';
          state.id = `${id}-state`;
          row.append(state);
        }
      } else {
        const sel = document.createElement('select');
        for (const c of o.choices) sel.append(new Option(c.label, c.value));
        sel.value = settings.get(o.id as OptionId) as string;
        sel.onchange = () => settings.set(o.id as OptionId, sel.value as never);
        settings.onChange((changed) => { if (changed === o.id) sel.value = settings.get(changed) as string; });
        control = sel;
        row.append(label, sel);
      }
      control.id = id;
      // Back to the game's keys once chosen.
      control.addEventListener('change', () => control.blur());
      if (o.help) {
        const help = document.createElement('p');
        help.className = 'help';
        help.id = `${id}-help`;
        help.textContent = o.help;
        control.setAttribute('aria-describedby', help.id);
        row.append(help);
      }
      if (o.fixes) row.append(fixDetails(o.fixes));
      set.append(row);
    }
    // The notice, when an option waits for the next game (main.ts): the bug fixes', the computer player's.
    if (group === 'fixes' || group === 'ai') {
      const notice = document.createElement('div');
      notice.id = `${group}-notice`;
      notice.className = 'fixes-notice';
      notice.hidden = true;
      set.append(notice);
    }
    container.append(set);
  }
}
