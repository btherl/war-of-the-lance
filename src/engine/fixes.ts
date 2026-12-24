// The original's bugs the remake can fix, in two groups the player switches on and off
// (the Options panel's Bug fixes): core fixes (data corruption and bad
// reads: the stray reads, units looked up wrongly) and rules fixes (rules the code gets
// wrong). Both on by default. Off, the engine does what the original does, with simulated
// memory for the stray reads. Cosmetic bugs are not here: they stay as they are.
//
// Each fix is described for the player (the Options panel's details): what the original
// does, what the fix does, and, where the intended rule is our guess, why we chose it.
// The full story of each bug is on the site's bugs page (docs/stray-reads.md for the
// stray reads, docs/rules/ for the code references).

export type FixGroup = 'core' | 'rules';

export const FIX_GROUPS: Record<FixGroup, { title: string; summary: string }> = {
  core: {
    title: 'Core bug fixes',
    summary: 'Where the original reads memory by mistake or looks up the wrong unit: '
      + 'leftover bytes decide the result, and units can be corrupted or moved.',
  },
  rules: {
    title: 'Rules bug fixes',
    summary: 'Rules the original gets wrong: a reversed retreat test, sea odds rounded to '
      + 'whole ratios, loops that check one square eight times, and more.',
  },
};

export interface Fix {
  id: string;
  group: FixGroup;
  /** The bug, as the bugs page names it. */
  title: string;
  /** What the original does. */
  bug: string;
  /** What the fix does. */
  fix: string;
  /** Where the intended rule is a guess: why we chose this one. */
  why?: string;
  /** Stray reads: fixed by not reading the original's memory (ModuleContext.strayRead), not by `fixed`. */
  stray?: true;
}

export const FIXES = [
  // Core: the stray reads (docs/stray-reads.md).
  { id: 'news-west', group: 'core', stray: true, title: 'The news odds read the wrong memory',
    bug: 'The check for Highlord armies in the west reads zero page as if it were the country map.',
    fix: 'It reads the country map.' },
  { id: 'interception', group: 'core', stray: true, title: 'Interception stops after the first patrol sails in',
    bug: "Once a patrol has sailed in, the moving side's other fleets are looked up from scratch memory, and get no interception check.",
    fix: 'Every fleet of the moving side is checked.' },
  { id: 'no-attack-empty', group: 'core', stray: true, title: 'NO ATTACK on an empty square hits a random unit',
    bug: 'The loop runs once for an empty square, cancelling the orders (or the cargo record) of whatever unit leftover memory names.',
    fix: 'An empty square has no units: nothing changes.' },
  { id: 'recall-phantom', group: 'core', stray: true, title: 'Recalling a unit counts a phantom',
    bug: 'Recalling a unit onto an empty square counts a unit from leftover memory towards the stacking limit.',
    fix: 'No phantom.' },
  { id: 'off-map', group: 'core', stray: true, title: 'Squares off the map read program memory',
    bug: "Squares off the map, and the positions of units carried as cargo, are looked up in memory outside the map: a square can seem occupied or rough.",
    fix: 'Such squares are empty sea.' },
  { id: 'drawf-pages', group: 'core', stray: true, title: "Map results read before they're written",
    bug: "The modules can read DRAW.F's result pages before anything writes them, getting leftover bytes.",
    fix: 'Such bytes read 0.' },
  // Core: units looked up wrongly.
  { id: 'cargo-slot', group: 'core', title: "A fleet that can't unload moves one of Whitestone's units",
    bug: "A computer fleet that can't unload is sent back for \"slot 255\", which is Whitestone's 76th unit: that unit jumps into the fleet's square.",
    fix: 'The fleet goes back, as the code meant.' },
  { id: 'maelstrom-cargo', group: 'core', title: 'The Maelstrom damages the wrong cargo',
    bug: "A fleet losing ships in the Maelstrom passes the damage to a list of units left over from earlier in the phase, and one entry past its end, which is unit 0.",
    fix: "The damage goes to the fleet's own cargo." },
  { id: 'unload-full', group: 'core', title: "Unloading into a full side puts the unit in another unit's slot",
    bug: 'With no free slot left, an unloaded unit takes whatever slot number the variable last held, on top of another unit.',
    fix: "The unload is refused: the unit stays aboard." },
  { id: 'dragons-border', group: 'core', title: 'It passes over Lemish and Throtyl in diplomacy',
    bug: "The computer's count of its dragons near their border reads one entry past the end of the list, so the check always fails.",
    fix: 'It counts the dragons found.' },
  { id: 'disk-full', group: 'core', title: 'DISK FULL is only reported in winter',
    bug: 'Redrawing the date reuses the variable holding the save error, so the test for a full disk is really a test for winter.',
    fix: 'A full disk shows ** DISK FULL ** in any season.' },
  // Rules.
  { id: 'retreat', group: 'rules', title: 'The harder a defender is hit, the less likely it is to retreat',
    bug: "A defender that lost more than a ninth of its troops retreats with a chance of 100% − 1.6 × its share lost: 80% after losing 12%, none from 62.5%.",
    fix: 'The chance is 1.6 × its share lost: 19% after losing 12%, certain from 62.5%.',
    why: "The comparison looks reversed: the attacker's test right after it rises with its losses, and small losses never cause a retreat either way." },
  { id: 'sea-odds', group: 'rules', title: 'Sea battle odds come in only four steps',
    bug: 'The strength ratio is rounded down to a whole number before it is compared with thresholds at 0.15, 0.3, 0.6, 1.4, 2 and 3 to 1.',
    fix: 'The ratio is compared unrounded: all seven classes of odds can happen.',
    why: 'Thresholds below 1 can never be told apart from a whole number, so they must have been meant for the exact ratio.' },
  { id: 'orb', group: 'rules', title: 'Watching a battle switches off the dragon orb',
    bug: 'With DISPLAY BATTLE?, a dragon turned away by an orb keeps its full strength, though the screen says it was turned away.',
    fix: 'The orb works the same whether the battle is displayed or not.' },
  { id: 'dragon-losses', group: 'rules', title: 'Defending dragons always add to the defender\'s losses',
    bug: "The defender's losses get + 2 × defending dragons only while they are below 99, but the test reads them before they're worked out, so the dragons always count.",
    fix: 'The dragons count only while the losses are below 99.' },
  { id: 'computer-retreat', group: 'rules', title: 'The computer decides whether to retreat by one square: the one to the south',
    bug: 'Its search for somewhere to retreat to never sets its direction, so it checks the square to the south eight times.',
    fix: 'It checks all eight squares around the battle.' },
  { id: 'dragon-fear', group: 'rules', title: "The computer's defending dragons always use Dragon Fear",
    bug: 'It compares a random number between 0 and 1 with 50 or 75, which is always less.',
    fix: 'It compares a random percentage: its defending dragons sometimes attack, more often when it has many troops.',
    why: 'The 50 and 75 are percentages, as everywhere else in the module.' },
  { id: 'patrol-hemmed', group: 'rules', title: 'A patrol hemmed in by enemy fleets sails out anyway',
    bug: "The check for the moving side's fleets beside a patrol never sets its direction, so it looks at one square eight times.",
    fix: 'It looks at all eight squares around the patrol.' },
  { id: 'stack-limits', group: 'rules', title: 'A stack over both limits at once is allowed',
    bug: 'A move, an unload, or a unit called back from subversion patrol is refused when it breaks one stacking limit (big units or fliers), but the test lets one that breaks both pass.',
    fix: 'Breaking either limit, or both, is refused.' },
  { id: 'abort-refund', group: 'rules', title: 'Taking a step back gives OP the unit never spent',
    bug: "ABORT 1 SQ gives back the cost of the last step the game worked out, even a dearer step it then refused, and even for a wizard, which pays nothing to move. Done again and again, a unit gains OP, and a wizard's OP can grow until it spills into the unit's other flags.",
    fix: 'ABORT 1 SQ gives back what the step it takes back cost the unit: nothing for a wizard.' },
  { id: 'fortune', group: 'rules', title: "Whitestone's good fortune skips part of its army",
    bug: "A side's turn of better quality or less fatigue runs over the Highlord's range of slots, even when the boost is Whitestone's.",
    fix: "Whitestone's boosts go over Whitestone's own units." },
  { id: 'initiative', group: 'rules', title: 'The movement bonus can go to the wrong side',
    bug: "The side with the initiative is kept in a variable that the recovery step reuses for each unit's owner, so the 25% bonus goes to the owner of the last unit looked at.",
    fix: 'The bonus goes to the side with the initiative.' },
  { id: 'neraka', group: 'rules', title: 'It never falls back to defend Neraka',
    bug: "The computer's plan to pull its free units back when Neraka is threatened sits inside a branch for another kind of objective, so it never runs.",
    fix: 'The test is made for every objective, as the code meant.' },
  { id: 'attacker-losses', group: 'rules', title: "The attacker's losses are sized from the defender's infantry",
    bug: "The attacker's losses start from its troops less a third of the difference from the defender's infantry, cavalry and Draconians.",
    fix: "From the attacker's own infantry, cavalry and Draconians.",
    why: "The formula adjusts the attacker's troops, and the attacker's own total of those units is worked out alongside the defender's: the two variables were confused." },
  { id: 'no-attack-square', group: 'rules', title: 'NO ATTACK cancels orders in the wrong square',
    bug: "NO ATTACK cancels the orders of the units in the square the game listed last. That is usually the attacker's own, but after a target it refused (ILLEGAL TARGET), it is that square: our units there lose their orders, and the attacker's stack keeps its.",
    fix: "It cancels the orders of the units in the attacker's square.",
    why: "TARGET ALL, beside it on the same menu, lists the attacker's square afresh before it gives its orders; NO ATTACK was meant to work on the same units." },
  { id: 'sea-hits', group: 'rules', title: "Both sides' hits are based on the moving fleet's size",
    bug: "The hits each side takes in a round start from a base worked out from the moving side's ships, for both sides alike.",
    fix: "The hits a side takes start from the other side's ships: a big fleet deals more hits, not takes more.",
    why: 'Hits are what the enemy deals, so they should grow with the enemy\'s ships; as written, a large fleet that sails in takes more hits as well as dealing them.' },
  { id: 'dig-in', group: 'rules', title: 'Digging in barely helps a defender',
    bug: "A dug-in defender's fort level is added to its strength, + (10 + 3 × level) ÷ 10: one to three points, where every other factor multiplies.",
    fix: 'It multiplies: × (10 + 3 × level) ÷ 10, from × 1 just arrived to × 3.1 after digging in to level 7.',
    why: "Every other factor in the strength formula multiplies, and the manual says forts greatly increase a defender's strength. The formula's own shape, × 1 at level 0, fits a multiplier." },
] as const satisfies readonly Fix[];

export type FixId = (typeof FIXES)[number]['id'];

/**
 * The fixes of the games played before the options existed, as their records replay:
 * the stray reads, the orb and the cargo slot fixed, nothing else.
 */
export const LEGACY_FIXES = { core: true, rules: false, orb: true, 'maelstrom-cargo': false, 'unload-full': false, 'dragons-border': false, 'disk-full': false } as const;

/** The fixes on: by group (both on if unset), or one fix by its id (over its group's setting: tests). */
export type FixSettings = Partial<Record<FixGroup | FixId, boolean>>;

const GROUP_OF = new Map<string, FixGroup>(FIXES.map((f) => [f.id, f.group]));

/**
 * Whether fix `id` is on: its own setting, else its group's (on if unset), and never with `originalBugs`
 * (the tests that follow the original keep every bug).
 */
export function fixed(ctx: { fixes?: FixSettings; originalBugs?: boolean }, id: FixId): boolean {
  if (ctx.originalBugs) return false;
  return ctx.fixes?.[id] ?? ctx.fixes?.[GROUP_OF.get(id)!] ?? true;
}
