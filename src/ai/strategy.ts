// The computer Whitestone's strategy variants (docs/whitestone-strategy.md), as settings,
// so variants can be played against each other: `WhitestoneAi` takes one, and the studies
// name the presets (AI_MODES=passive,v2,hold).

import type { Role } from './roles';
import { DEFAULT_HARRY, type HarryParams } from './harry';
import { PRIORITY_DIPLOMACY, DEFAULT_DIPLOMACY, type DiplomacyParams } from './diplomacy';
import type { FrontSet } from './front';
import { DEFAULT_SALLY, type SallyParams } from './sally';
import { type DoomedParams, SILVANESTI_PLACES } from './doomed';
import type { NavyParams } from './navy';
import type { AirliftParams } from './airlift';
import type { DeploySpec } from './deploy';
import type { FleetParams } from './fleets';
import type { DragonParams } from './dragons';
import type { TrainingParams } from './training';
import type { MountainHarryParams } from './mountain-harry';
import { UnitType } from '../engine/state/units';

/**
 * A ferry (ferry.ts): these nations' units waiting in `from` (their own countries if unset),
 * shipped on `fleets`' fleets (their own if unset).
 */
export interface Ferry {
  nations: number[];
  from?: number[];
  fleets?: number[];
  goal: [number, number];
  landing?: [number, number][];
  /** Where they gather for the fleets, when they wait away from the shore. */
  muster?: [number, number][];
  /**
   * Other landings, each a route tried after `landing` (ferry.ts chooseRoute: the one landing the
   * most this turn).
   */
  routes?: [number, number][][];
  /**
   * The fleets keep more than this many squares from known enemy fleets wherever they stop
   * (landing and at the end of the move: patrols sail in from 4 squares), and never end a turn
   * carrying units; in place of the fleets' `ferrySafe` (once enemy fleets
   * are near, a ferry is never out of their reach).
   */
  keepDistance?: number;
  /** An empty fleet that can get beside waiting units this turn loads them there and sails on. */
  pickUp?: boolean;
}

export interface Strategy {
  /**
   * When the marching nations march east: 'now' (from the start), 'never' (they hold the
   * forts at home), or 'strong' (once their armies together are `marchMultiple` times the
   * believed enemy strength near the forward base; from then on they keep marching).
   */
  march: 'now' | 'never' | 'strong';
  marchMultiple: number;
  /** One garrison unit stays in each marching nation's home. */
  garrison: boolean;
  /**
   * Each allied nation keeps its strongest unit in its capital (a nation falls when its capital is
   * taken).
   */
  capitalGarrison: boolean;
  /** Units dig in at the best ground they can reach (defenders, garrisons, threatened homes). */
  digIn: boolean;
  /** A marching nation whose home is under threat keeps its units there. */
  recallWhenThreatened: boolean;
  /** Low-quality marchers skirmish under LIGHT orders; at or below this quality (−1: never). */
  skirmishQuality: number;
  skirmish: HarryParams;
  /** Harrying from the forward base. */
  harry: HarryParams;
  /** Diplomacy: alliance attempts and the diplomats' missions (diplomacy.ts). */
  diplomacy: DiplomacyParams;
  /**
   * Defences in depth (front.ts): their nations' units man the lines, ahead of every other plan.
   */
  fronts: FrontSet[];
  /** Counterattacks from a front's reserve on enemies next to its line. */
  counter: HarryParams;
  /**
   * Counterattacks also take the units a strong point can spare (beyond what holds it against its
   * threat).
   */
  counterFromStrong: boolean;
  /** Sallies from the fronts' strong points on enemies next to them (sally.ts); undefined: none. */
  sally?: SallyParams;
  /**
   * Threatened capitals reinforced (support.ts): these nations', most important first, and
   * only when the units that could get there would make the defence at least `ratio` times
   * the threat.
   */
  /**
   * `mobile`: dragons apart from the land threat (support.ts: alert when in reach, an attack
   * when next to a capital), and the units sent stay while the capital is threatened.
   */
  support: { nations: number[]; ratio: number; mobile?: boolean };
  /**
   * Frontier nations: Throtyl and Lemish, which the Highlord will assault
   * whatever we do. Their infantry and cavalry hold their capital and the squares next to it
   * (a nation's units are disbanded when its capital falls), never a line further back; our
   * support, dragons and wizards help as for any threatened capital, even one on a line, and
   * a stronger supporter may take a weaker one's place in the capital.
   */
  frontier?: {
    nations: number[];
    /**
     * Only while it can be held: a frontier capital whose best defence, with
     * every unit that could get there, is below `ratio` times all that could attack it next turn
     * for `turns` turns running gets no support, dragons or wizards, and those there leave
     * (support.ts `lost`). The threat is the worst case (all of them attacking): in v28-frontier
     * Throtyl's capital held 14 turns at 0.3 to 1.0, dipping below 0.5 a turn at a time, while
     * Lemish's fell at 0.2 to 0.5.
     */
    holdable?: { ratio: number; turns: number; fliersOnly?: boolean };
  };
  /**
   * In a threatened strong point, a free unit this many times as strong replaces the weakest
   * (manLine's upgrade).
   */
  upgrade?: number;
  /**
   * Behind the line, a unit giving way or resting may step into an enemy zone of control (manLine's
   * `behind`).
   */
  behindZoc?: boolean;
  /**
   * With `reserves`: units to a square for the reserves and those waiting behind the line
   * (manLine's `perSquare`; 1: one deep).
   */
  reservesPerSquare?: number;
  /**
   * With `reserves` and `behindZoc`: reserves only behind the line, a square behind first, then two
   * behind (manLine's `behindOnly`).
   */
  reservesBehind?: boolean;
  /** Wizards go to the threatened strong points of the held lines, those facing dragons first. */
  wizardsToFront?: boolean;
  /**
   * Our wizards (wizards.ts): never in a doomed defence; each ends its turn
   * in a defendable capital with our troops, one in each the enemy could attack; and they
   * ferry items (the requests come from WhitestoneOptions.itemRequests, for now only tests').
   */
  wizards?: boolean;
  /**
   * Items for defence (items.ts): to eligible holders, lances and orbs against dragons, gnomes and
   * medallions against the biggest attacks.
   */
  items?: boolean | 'keep';
  /** The roll the items' battle check is fought at (items.ts; default the top roll, 255/256). */
  itemsRoll?: number;
  /**
   * Training (training.ts): low-quality infantry and cavalry next to the enemy at the end of the
   * turn attack under LIGHT orders.
   */
  training?: TrainingParams;
  /**
   * A front's nation whose home is threatened (its capital not on the lines) keeps its units at
   * home (front.ts, frontPool).
   */
  frontRecall?: boolean;
  /**
   * A capital with an enemy next to it (dragons too) is threatened: its
   * nation's units at home stay there, joining no front, and dig in.
   */
  holdBesiegedCapitals?: boolean;
  /**
   * Shipping island nations' armies to the mainland on their own fleets (ferry.ts), towards `goal`.
   */
  ferry?: Ferry;
  /** More shipping, after `ferry` (Thorbardin's dwarves): each in turn, with the fleets left. */
  ferries?: Ferry[];
  /**
   * Reserves and rest on the fronts (front.ts, manLine's `reserve`): as many
   * reserves as hold a line, on the line; tired units rest in forts behind it. Reserves
   * counterattack only at these odds or better, for at least this many enemy troops, at this
   * ratio of the enemy's losses to theirs.
   */
  reserves?: { counter: { minOdds: number; minLoss: number; minTrade: number } };
  /** Qualinesti's airlift (airlift.ts). */
  airlift?: AirliftParams;
  /** Only these unit types harry (from the forward base) and skirmish; all if unset. */
  harryTypes?: UnitType[];
  /**
   * Deploying a new ally's units (deploy.ts), by nation; the nations not named follow the
   * general rules. Without it, the AI leaves them where module E puts them.
   */
  deploy?: Partial<Record<number, DeploySpec>>;
  /**
   * A front nation whose country holds none of the lines held (Caergoth)
   * deploys as near them as its country allows, its leaders too, not into its forts.
   */
  deployNearLine?: boolean;
  /**
   * Whether a home is threatened (roles.ts homeUnderThreat: for deploying, and for a marching
   * nation keeping its units home) counts enemy fliers only in or beside its country now, not
   * every dragon that could fly there (nearThreatMap).
   */
  dragonsNear?: boolean;
  /**
   * With dragonsNear, a front nation's recall (front.ts frontPool, and digging in at home)
   * still counts every dragon that could fly there: only deploying uses the near ones
   * (under dragonsNear the recalled nations had left their cities for open squares).
   */
  recallFarDragons?: boolean;
  /**
   * The navy (navy.ts): fleets the ferry and doomed defences leave free hold gates and catch loaded
   * transports.
   */
  navy?: NavyParams;
  /**
   * Fliers that harry from a station: a nation's griffons and pegasi, and the squares they fall
   * back to.
   */
  flierHarry?: { nation: number; havens: [number, number][] }[];
  /** Dwarves harrying from mountain stations beside a route (mountain-harry.ts). */
  mountainHarry?: MountainHarryParams;
  /** Our dragons' stations (dragons.ts). */
  dragons?: DragonParams;
  /**
   * Our leaders to the front, two a square at most, with the counterattacks, rested above this
   * fatigue (leaders.ts).
   */
  leaders?: {
    rest: number;
    /** A line square the best-rated can't reach goes to the next leader who can. */
    anyLeader?: boolean;
    /**
     * A rested leader with no place waits with the troops nearest the line, not the nearest to it.
     */
    waitNearLine?: boolean;
    /**
     * With waitNearLine, it waits near the line only in a fort (city, tower, fortress); with none,
     * with the troops nearest it.
     */
    waitInForts?: boolean;
    /** A new ally's leaders deploy onto a square of its troops, never alone. */
    withTroops?: boolean;
  };
  /** Fliers above this fatigue rest instead of harrying (whitestone.ts). */
  flierRest?: number;
  /**
   * A stack of only pegasi and griffons retreats when attacked, when it has a square to go to
   * (whitestone.ts).
   */
  fliersRetreat?: boolean;
  /** The fleets fight together or not at all (fleets.ts), in place of `navy`. */
  fleets?: FleetParams;
  /** Doomed defences (doomed.ts): these nations' units, planned first. */
  doomed: { nation: number; places: [number, number][]; params: DoomedParams }[];
  /** Roles in place of roles.ts's, by nation. */
  roles?: Partial<Record<number, Role>>;
  /**
   * The allies Whitestone wins in its own diplomacy phase are known not to have joined by a
   * declaration of war (whitestone.ts; before v22 they were all taken for war's, and defended).
   */
  ownAlliesKnown?: boolean;
  /**
   * Attacks only where the game fights them: tunnels and dwarven forts
   * only from each other or a tunnel entrance (combat-setup.md, Terms: tunnels). Before, training and sallies ordered
   * attacks out of Kaolyn's and Zhakar's forts that module F skipped.
   */
  tunnelRule?: boolean;
}

const NO_DIPLOMACY: DiplomacyParams = { ...DEFAULT_DIPLOMACY, alliances: false, diplomats: false };

/** Version two: the nations' roles, marching from the start; no diplomacy. */
export const V2: Strategy = {
  march: 'now', marchMultiple: 2, garrison: true, capitalGarrison: false, digIn: true, recallWhenThreatened: true,
  skirmishQuality: 2, skirmish: { ...DEFAULT_HARRY, minOdds: 100, attOrder: 1 }, harry: DEFAULT_HARRY,
  diplomacy: NO_DIPLOMACY, fronts: [], counter: DEFAULT_HARRY, counterFromStrong: false, support: { nations: [], ratio: 0.75 }, doomed: [],
};

/** Version three: version two with diplomacy. */
export const V3: Strategy = { ...V2, diplomacy: DEFAULT_DIPLOMACY };

/**
 * Solamnia's defence: the early front at Throtyl's mountains (its
 * capital, a screen on each side of the open ground to the south, one at the north end of
 * the ridge), the final front across Vingaard (behind its river), Solanthus and Kaolyn (and
 * screens in the gaps; Lemish's capital too when Lemish is ours, as it can usually be
 * held), and one line between for a fighting retreat. Manned by the units of
 * Solanthus, Vingaard, Kaolyn, Throtyl and Lemish.
 */
export const SOLAMNIA: FrontSet = {
  name: 'Solamnia', nations: [19, 23, 5, 22, 9], approach: { nation: 12, from: [[38, 19]] },
  lines: [
    { strong: [[34, 17]], screens: [[34, 19], [34, 21], [33, 13]] },
    { strong: [[28, 16], [27, 20], [26, 23], [30, 24]], screens: [[28, 19], [26, 17], [28, 22]] },
  ],
  between: 1, behind: [0, 25, 13, 25], holdRatio: 1,
};

/**
 * The capitals worth supporting when threatened: Palanthus, Vingaard,
 * Solanthus, Kaolyn, Lemish; Throtyl (when ours and defensible: support.ts checks it can
 * be held); Caergoth and the western nations. Not Zhakar, the southern continent, or the
 * remote north and east.
 */
export const SUPPORTED = [15, 23, 19, 5, 9, 22, 1, 3, 14, 4];

/**
 * Version four: version three with Solamnia's fronts, a garrison in every capital, support
 * for the important ones when threatened, sallies from the fronts' strong points, and
 * counterattacks with what the strong points can spare.
 */
export const V4: Strategy = { ...V3, fronts: [SOLAMNIA], capitalGarrison: true, support: { nations: SUPPORTED, ratio: 0.75 },
  sally: DEFAULT_SALLY, counterFromStrong: true };

/** Silvanesti's doomed defence, one way or another (doomed.ts), on top of version four. */
const silvanesti = (params: DoomedParams): Strategy => ({ ...V4, doomed: [{ nation: 18, places: SILVANESTI_PLACES, params }] });

/**
 * Version five: version four with Silvanesti's doomed defence by moat and hunt (a fleet in
 * the water by the capital, the griffons hunting): four games, Silvanesti falls on turn
 * 16.5 on average (16.0 for v4) and the Highlord loses 2,574 there (2,061).
 */
export const V5: Strategy = silvanesti({ moat: true, outside: true, hunt: true });

/**
 * Version six: version five with the hunt refined (the fliers split up, each hunt under
 * the better of LIGHT and HEAVY): twelve games, Silvanesti falls on turn 18.8 on average
 * (16.6 for v5) and the Highlord loses 3,108 there (2,626).
 */
export const V6: Strategy = silvanesti({ moat: true, outside: true, hunt: true, split: true, bothOrders: true });

/**
 * Version seven: version six with a fleet in the water by every Silvanesti place, the
 * towers too, and any fleet left over intercepting enemy fleets (down to 1:2): twelve
 * games, Silvanesti falls on turn 19.0 (18.8 for v6), the Highlord loses 3,312 there
 * (3,108) and 7,741 in all (7,386).
 */
export const V7: Strategy = silvanesti({ moat: true, moatAll: true, outside: true, hunt: true, split: true, bothOrders: true, intercept: 0.5 });

/**
 * The navy's gates (docs/whitestone-strategy.md, priority 6). The sea is
 * one water, rivers and all, and two narrows cut it:
 * - the north, at (44, 0): the sea north of Nordmaar is two squares deep, so one patrol
 *   there shuts the whole east (the minotaur isles, the Blood Sea, Silvanesti's coasts) out
 *   of the west. The Maelstrom's six fleets hold it (getting there without passing next to
 *   an enemy fleet).
 * - Sanction's inland sea, at (31, 28), open water with no land beside it: one patrol shuts
 *   Sanction's fleets in (their way out runs up the channel past the bay west of
 *   Solanthus, behind our lines). Northern Ergoth's and Gunthar's fleets hold it once the
 *   ferry is done with them, while Sanction is the Highlord's.
 * And Palanthus's fleets keep near home: two patrols at (32, 1) and (32, 4) close
 * the north sea west of the gate, a second line. When the enemy's fleets within 25 squares
 * of the north gate (the minotaurs home from the south) are stronger than the Maelstrom's,
 * those fall back to it: together the ten fleets outmatch the minotaurs' eight.
 */
export const NAVY: NavyParams = {
  gates: [
    { name: 'north', at: [[44, 0]], nations: [10], fallback: 'Palanthus', watch: 25 },
    { name: 'Palanthus', at: [[32, 1], [32, 4]], nations: [15] },
    { name: 'Sanction', at: [[31, 28]], nations: [14, 3], when: 17 },
  ],
  intercept: 1.2,
};

/**
 * Version eight: version seven with the island armies (Gunthar, Northern Ergoth, Hylo)
 * shipped on their own fleets to the top right of the bay west of Solanthus
 * and manning the Solamnia lines: 24 games, +837 ± 522 over v7, Vingaard falling in
 * 13 (21).
 */
export const V8: Strategy = { ...V7, ferry: { nations: [3, 14, 4], goal: [28, 16], landing: [[22, 19], [22, 21], [22, 22]] },
  fronts: [{ ...SOLAMNIA, nations: [...SOLAMNIA.nations, 3, 14, 4] }] };

/**
 * Version nine: version eight with the diplomacy order (Zhakar, Palanthus, the Maelstrom, then
 * the easier of Qualinesti and Tarsis; Thorbardin last) and the navy (gates, interception):
 * 24 games, +463 ± 219 over the same diplomacy without the navy.
 */
export const V9: Strategy = { ...V8, diplomacy: { ...PRIORITY_DIPLOMACY, priority: [...PRIORITY_DIPLOMACY.priority, 21], exclude: [] }, navy: NAVY };

/**
 * Thorbardin's dwarves: four units of 180, slow (3 OP), far from the war,
 * so Thorbardin came last in the diplomacy order, and the Highlord wins it in 18 of 24 games.
 * But their fort at (24, 38) is two squares from the inland sea's south shore, so fleets can
 * ship them: from the shore at (25, 36) and (25, 37), Gunthar's and Northern Ergoth's fleets
 * (free once the islands are shipped, or holding Sanction's gate ten squares away) carry them
 * to the bay west of Solanthus (one turn), Zhakar's shore beside Neraka (one turn), or up the
 * river to the forward base (two). Thorbardin then comes after the Maelstrom.
 */
const THORBARDIN_EARLY = { ...V9.diplomacy, priority: [24, 15, 10, 21, [16, 20]] };
const THORBARDIN_FERRY = { nations: [21], fleets: [3, 14], muster: [[25, 36], [25, 37]] as [number, number][] };

/**
 * Version ten: version nine with Thorbardin before Qualinesti and Tarsis (it joins in 32 of
 * 48 games, against 10; Tarsis, its rival for the diplomats, then mostly goes to the
 * Highlord), and its dwarves shipped from the shore to Zhakar's beside Neraka, where they
 * hold the mountains with Zhakar. One unit stays in the fort: the Highlord took Thorbardin
 * in none of the 48 games. 48 games: +263 ± 250 over v9, +146 ± 90 over moving Thorbardin
 * up without the ferry.
 */
export const V10: Strategy = { ...V9, diplomacy: THORBARDIN_EARLY, roles: { ...V9.roles, 21: 'zhakar' },
  ferries: [{ ...THORBARDIN_FERRY, goal: [41, 21], landing: [[40, 26], [40, 25]] }] };

/**
 * Deploying new allies (deploy.ts). Gunthar's fleets wait at (6, 24) with
 * the units to be shipped lined up at (5, 24); Northern Ergoth's at (13, 21), its units at
 * (13, 20); Hylo's units go as far south as they can by the water, (18, 18) and (18, 17),
 * beside the channel the fleets pass. Palanthus's units (no front nation: it is attacked by
 * sea) go south towards Vingaard, by the High Clerist's Tower, its garrison staying; its fleets
 * to (25, 9). Two of Zhakar's dwarves go to its north tunnel entrance, (41, 25), ready to
 * harry, and its griffons to the mountains beside it. (Thorbardin's dwarves stay in their
 * fort: their country's nearest square to the shore, a step from the muster.)
 */
export const DEPLOY: Partial<Record<number, DeploySpec>> = {
  3: { fleets: [[6, 24]], ferried: [[5, 24]] },
  14: { fleets: [[13, 21]], ferried: [[13, 20]] },
  4: { ferried: [[18, 18], [18, 17]] },
  15: { fleets: [[25, 9]], toward: [28, 16] },
  24: { groups: [{ types: [UnitType.Infantry], count: 2, at: [[41, 25]] }, { types: [UnitType.Griffon], at: [[40, 25], [40, 26]] }] },
};

/**
 * The island armies by the strait: they muster by their fleets, at
 * (5, 24), (13, 20) and Hylo's (18, 18) and (18, 17), and the fleets sail east through the
 * strait south of Northern Ergoth to (23, 24), landing them on the square beside it nearest
 * Solanthus that is free: north-east, then north and east, then south-east and south (all
 * Caergoth's). If Caergoth is not our ally (its land closed), they land from (22, 20) instead,
 * on Solanthus's land, nearest its city first. Ashore, they go on as before (towards
 * Vingaard, through Solanthus). No more sailing north round Northern Ergoth.
 */
const ISLAND_STRAIT: Ferry = { nations: [3, 14, 4], goal: [28, 16], landing: [[24, 23], [23, 23], [24, 24], [24, 25], [23, 25], [23, 20], [23, 19], [23, 21], [22, 19], [22, 21]],
  muster: [[5, 24], [13, 20], [18, 18], [18, 17]] };

/**
 * The island armies loading at the squares by the strait, still landing at the top of the bay, near
 * Vingaard.
 */
const ISLAND_MUSTER_BAY: Ferry = { ...V10.ferry!, muster: [[5, 24], [13, 20], [18, 18], [18, 17]] };

/**
 * Reserves on the line, rest in the forts behind it: reserves counterattack at 2:1, for 40 troops,
 * twice their own losses.
 */
const RESERVES: NonNullable<Strategy['reserves']> = { counter: { minOdds: 200, minLoss: 40, minTrade: 2 } };

/**
 * The solid Solamnia line: Vingaard's city (28, 16), Solanthus's
 * (27, 20) and Kaolyn's dwarven fort (26, 23), and between them the open squares along
 * x = 27, held by 2-stacks that may fall back: (27, 19) and (27, 21) beside Solanthus first,
 * then (27, 18) and (27, 22), then (27, 17). (27, 21) and (27, 22) are mountains: for
 * Kaolyn's dwarves. No screens before it, and Lemish's capital (30, 24) is no part of it
 * (a capital to support, when Lemish is ours).
 */
export const SOLAMNIA_SOLID: FrontSet = { ...SOLAMNIA, lines: [SOLAMNIA.lines[0]!,
  { strong: [[28, 16], [27, 20], [26, 23]], screens: [], hold: [[27, 19], [27, 21], [27, 18], [27, 22], [27, 17]] }] };

/**
 * Version eleven: version ten with reserves and rest, the solid Solamnia line (Vingaard,
 * Solanthus, Kaolyn's fort, 2-stacks on the open squares along x = 27), only griffons
 * harrying, and Caergoth and Palanthus on the Solamnia front instead of marching east.
 * 48 games: +946 ± 396 over v10 (losses +996 ± 363); Vingaard falls in 11 (v10: 20).
 */
export const V11: Strategy = { ...V10, reserves: RESERVES, harryTypes: [UnitType.Griffon],
  fronts: [{ ...SOLAMNIA_SOLID, nations: [...SOLAMNIA_SOLID.nations, 3, 14, 4, 1, 15] }] };

/**
 * Qualinesti's airlift (airlift.ts): the pegasi carry the elves to Lemish's
 * forest. Lemish ours: (29, 25), then right (30, 25), then the forest to the left. Lemish the
 * Highlord's: (27, 25) beside Kaolyn, then left (26, 25), then the forest to the south.
 */
export const AIRLIFT_QUALINESTI: AirliftParams = { nation: 16, home: [23, 34], pivot: 9,
  ours: [[29, 25], [30, 25], [28, 25], [27, 25], [26, 25]], theirs: [[27, 25], [26, 25], [26, 26], [26, 27]] };

/** Qualinesti's airlift on v11 (airlift.ts), with besieged capitals held. */
export const V11_AIRLIFT: Strategy = { ...V11, airlift: AIRLIFT_QUALINESTI, holdBesiegedCapitals: true, roles: { ...V11.roles, 16: 'defend' },
  fronts: [{ ...V11.fronts[0]!, nations: [...V11.fronts[0]!.nations, 16] }] };

/**
 * v11-airlift with highly mobile threats apart (support.ts: dragons put capitals on alert, or
 * attack them).
 */
export const V11_SUPPORT: Strategy = { ...V11_AIRLIFT, support: { ...V11.support, mobile: true } };

/**
 * Version twelve: version eleven with Qualinesti's airlift (its spare
 * elves flown to Lemish's forest, home when the capital is short two turns running), besieged
 * capitals held, dragons apart from the land threat (alert and attack), griffons and pegasi
 * never supporting, new allies deployed (Gunthar's fleets at (6, 24), Northern Ergoth's at
 * (13, 21)), and the island armies shipped through the strait to Caergoth's bay, a full trip
 * a turn. 24 games: +560 ± 449 over v11-support (nations +175 ± 96, better in 17), which was
 * +333 ± 186 over v11-airlift.
 */
export const V12: Strategy = { ...V11_SUPPORT, deploy: DEPLOY, ferry: ISLAND_STRAIT };

/**
 * The fleets (fleets.ts): into port capitals within 20 OP when keeping out
 * of the way; the Maelstrom's fleets, joining at (63, 19), round Nordmaar to the bay at (38, 5)
 * with their usual 35 OP, or the nearer bays with less.
 */
const FLEETS: FleetParams = { middle: 'wait', portOp: 20, maelstrom: { nation: 10, west: 42, stops: [[38, 5], [39, 5], [40, 5], [39, 6], [41, 6]] } };

/**
 * Our dragons' stations (dragons.ts): two in Throtyl when it is ours, else
 * Vingaard; two in Lemish, else Solanthus; two in the fortress behind the front (Solanthus's
 * west fort, else the High Clerist's Tower); one in Caergoth. Rested above fatigue 12; long
 * flights end in Northern Ergoth, Hylo, Caergoth or the island city west of Caergoth.
 */
export const DRAGONS: DragonParams = {
  stations: [
    { count: 2, at: [{ square: [34, 17], nation: 22 }, { square: [28, 16], nation: 23 }] },
    { count: 2, at: [{ square: [30, 24], nation: 9 }, { square: [27, 20], nation: 19 }] },
    { count: 2, at: [{ square: [25, 21], nation: 19 }, { square: [25, 15] }] },
    { count: 1, at: [{ square: [21, 27], nation: 1 }] },
  ],
  rest: 12,
  stopovers: [[13, 19], [18, 17], [21, 27], [15, 29]],
};

/**
 * Version thirteen: version twelve with the fleets together or not at all
 * (fleets.ts). Above 1:1 against the enemy fleets in reach they attack, all from one square
 * next to the enemy; below that they keep out of the way, in a port capital within 20 OP
 * (attacking fleets carrying troops between 1:2 and 1:1 did worse: it never paid). Enemy
 * fleets are assumed to be on patrol. The Maelstrom's fleets sail round Nordmaar to the bay at
 * (38, 5). The ferry waits when a stronger enemy fleet could come alongside, and idle fleets
 * of any nation help it. 24 games: +1496 ± 553 over v12 (better in 17); Throtyl and Lemish fall
 * in 3 games (6), Vingaard in 2 (4).
 */
export const V13: Strategy = { ...V12, fleets: FLEETS };

/**
 * Version fourteen: version thirteen with our dragons at their stations
 * (dragons.ts: two in Throtyl else Vingaard, two in Lemish else Solanthus, two in the fortress
 * behind the front, one in Caergoth; rested above fatigue 12, long flights by cities) and our
 * leaders on the line (leaders.ts: at most two a manned square, the best-rated where the threat
 * is greatest, with the counterattacks, never alone; far-off nations' leaders stay home with
 * their troops). The dragons: nations +125 ± 49 over v13 (Vingaard and Hylo never fall); the
 * leaders: +47 ± 541, no measurable change, but no more leaders piled in one city.
 */
export const V14: Strategy = { ...V13, dragons: DRAGONS, leaders: { rest: 12 } };

/**
 * Version fifteen: version fourteen upgrading the line (a free unit 1.5
 * times as strong takes the place of the weakest in a strong point or an open square of the
 * solid line), stepping into an enemy zone of control behind the line (giving way, or resting),
 * and the reserves only behind the line (a square behind first, two behind when those are
 * full). Keyed seeds, 24 games: +302 ± 214 over v14-upgrade (better in 14), which was +194 ±
 * 175 over v14.
 */
export const V15: Strategy = { ...V14, upgrade: 1.5, behindZoc: true, reservesBehind: true };

/**
 * Round the north: when the strait or the bay is too near enemy fleets, the
 * island armies land beside (21, 17), north of Solanthus with no country around it, a turn's
 * march short of the line. Gunthar's wait at (3, 22) and (5, 22), loaded from (4, 21): 20 OP to
 * (21, 17), so a full trip a turn. Northern Ergoth's at (12, 18) and (12, 20), loaded from
 * (11, 19): 13 OP to either landing. Hylo's as before. The fleets keep 5 squares from enemy
 * fleets where they stop, and load only what they can land the same turn; a fleet sailing back
 * that gets beside the next units loads them there and goes on.
 */
const ISLAND_ROUTES: Ferry = { ...ISLAND_STRAIT, muster: [[3, 22], [5, 22], [12, 18], [12, 20], [18, 18], [18, 17]],
  routes: [[[22, 17], [21, 16], [22, 16]]], keepDistance: 4, pickUp: true };
const DEPLOY_ROUTES: Partial<Record<number, DeploySpec>> = { ...DEPLOY, 3: { fleets: [[4, 21]], ferried: [[3, 22], [5, 22]] },
  14: { fleets: [[11, 19]], ferried: [[12, 18], [12, 20]] } };

/**
 * Version sixteen, the default: version fifteen with the ferry round the
 * north (`ISLAND_ROUTES`): the fleets keep 5 squares from enemy fleets wherever they stop,
 * never end a turn carrying units, land in the bay or beside (21, 17), and pick up on the way
 * back. Keyed seeds, 24 games: -126 ± 222 over v15 (better in 13), no measurable change; kept
 * because it fixes the ferry's stalls.
 */
export const V16: Strategy = { ...V15, ferry: ISLAND_ROUTES, deploy: DEPLOY_ROUTES };

/**
 * Version seventeen (on trial): version sixteen with the diplomats packed
 * (`DiplomacyParams.pack`): each target in turn gets the diplomats that move it most within
 * 25 points, not the first that fit (every diplomat is worth 0.4 a turn besides its rating).
 * On 66 diplomat screens of v16's games it moves the first target 0.73 a turn more, always.
 * Keyed seeds, 24 games: -135 ± 166 over v16 (better in 5), as many allies (-0.04 ± 0.11);
 * Palanthus joins 0.38 ± 0.22 turns sooner, Qualinesti 0.63 ± 0.36, Thorbardin 0.63 ± 0.57
 * later, Zhakar the same turn in all 24 (its first shift makes it eligible). No measurable gain.
 * (Measured before packing moved diplomats off a nation won over, AG 3.)
 */
export const V17: Strategy = { ...V16, diplomacy: { ...V16.diplomacy, pack: true } };

/**
 * Version eighteen (on trial): naval superiority first. The diplomats go
 * to the Maelstrom, Palanthus, then Zhakar (its dwarves matter only to deny them to the
 * Highlord, and for an invasion of Neraka, not yet), then Thorbardin and the easier of
 * Qualinesti and Tarsis; packed (v17), and moved off a nation as soon as it shows AG 3, back
 * when it shows 4 again (only what the screen shows). Keyed seeds, 24 games, over v16: the
 * Maelstrom joins 4.67 ± 1.04 turns sooner (turn 15.7, never the Highlord's; v16 lost it once),
 * Zhakar 4.17 ± 0.76 later, Qualinesti 2.04 ± 1.35 sooner, Palanthus and Thorbardin about the
 * same; score +10 ± 408 (better in 10), +0.21 ± 0.26 allies a game.
 */
export const V18: Strategy = { ...V17, diplomacy: { ...V17.diplomacy, priority: [10, 15, 24, 21, [16, 20]] } };

/**
 * Version nineteen (on trial): version eighteen with the fleets in the west.
 * The Maelstrom's fleets go round Nordmaar only on their first voyage (v18 sent them back
 * whenever they were east of it, out of the battle the others were fighting); and the fleets
 * engage only enemy fleets they can reach this turn (`oneTurn`), above 1:1 against those within
 * 4 squares (the minotaurs apart, 6 against 4), else wait in the west's ports. Keyed seeds, 24
 * games: -217 ± 151 over v18 (better in 7), the losses (-200 ± 153), mostly the Highlord's in
 * Neraka (192 ± 128 fewer); the minotaurs' losses and ours at sea about the same. No gain.
 */
export const V19: Strategy = { ...V18, fleets: { ...FLEETS, maelstrom: { ...FLEETS.maelstrom!, firstVoyage: true }, oneTurn: true } };

/**
 * Version twenty (on trial): version eighteen keeping the west safe, and
 * Silvanesti's fleets at home. The western fleets fight (and gather) only west of x = 42:
 * Goodlund and Nordmaar may be lost (v19's one-turn strikes reached the minotaurs' ports, a
 * fleet sailing 35-40 squares a turn, and the minotaurs slipped west past them: seed 17).
 * Silvanesti's fleets never leave it, as their purpose is to delay its fall (v18 sent spare
 * ones west to ferry). And v19's fix: the Maelstrom's fleets go round Nordmaar on their first
 * voyage only. Kept on principle: one at a time on v18 (24 keyed games), the west
 * rule -43 ± 43 (7 games differ) and Silvanesti's fleets -204 ± 143 (9 differ, swinging
 * -2,326 to +1,148 through the Highlord's losses in Neraka); Silvanesti falls on the same
 * turns, the island armies land on the same turns, and no mechanism shows. Not yet studied
 * together.
 */
export const V20: Strategy = { ...V18, fleets: { ...V18.fleets!, maelstrom: { ...V18.fleets!.maelstrom!, firstVoyage: true }, westOf: 42 },
  doomed: V18.doomed.map((d) => ({ ...d, params: { ...d.params, home: 6 } })) };

/**
 * Version twenty-one: version twenty with Gunthar deployed by the strait
 * again, its fleets at (6, 24) and its units at (5, 24) (v12's), round the north the fallback
 * when the bay is unsafe. Both routes pass the same strait south of Northern Ergoth; from
 * (6, 24) a full trip is 34 OP by either, against 44 by the bay and 40 round the north from
 * v16's (4, 21), where a fleet's usual 40 OP never made the bay and round the north only just.
 */
export const V21: Strategy = { ...V20, deploy: { ...V20.deploy, 3: DEPLOY[3]! },
  ferry: { ...V20.ferry!, muster: [[5, 24], ...V20.ferry!.muster!.filter((q) => !(q[0] === 3 && q[1] === 22) && !(q[0] === 5 && q[1] === 22))] } };

/**
 * Version twenty-two: version twenty-one with the fix for joined-by-war.
 * Until now every ally Whitestone won in its own diplomacy phase was taken, from the next module on,
 * for one that joined because the Highlord declared war on it: its role became 'defend' (its
 * free units dug in, no garrison rule, not counted for the march). Deployment was unaffected.
 */
export const V22: Strategy = { ...V21, ownAlliesKnown: true };

/**
 * Version twenty-three: version twenty-two without the home garrison (one
 * unit, the weakest, kept at home by each marching nation): the capital garrison alone stays.
 * With v22's fix the allies Whitestone wins march again, and their home garrisons came out of
 * the front's reserves, the ferry and the sallies.
 */
export const V23: Strategy = { ...V22, garrison: false };

/**
 * Version 24: v23 with Silvanesti's griffons under the flier rules. The hunt
 * goes only for squares that recon shows under 40 troops (leaders, wizards, dragons, a few weak
 * units; never a big stack), never from a capital, with room to retreat; and the griffons with
 * nothing to hunt wait outside, two squares or more from every known enemy (out of its reach
 * where they can be), never in the capital; a stack of only fliers retreats when attacked.
 * Judged by the enemy's dragons, leaders and wizards lost there, not by the griffons' survival.
 */
export const V24: Strategy = { ...V23, fliersRetreat: true, doomed: V23.doomed.map((d) => ({ ...d, params: { ...d.params, fliers: { maxLone: 40 }, station: true } })) };

/**
 * Version 25: v24 with Silvanesti's infantry at fixed posts, its starting
 * layout: 3 in the capital, 2 in the northwest fortress (43, 37), 1 in the southeast tower
 * (49, 41); the tower at (47, 41) is left empty (v24 moved the southeast tower's infantry
 * there). While enemy infantry or draconians could attack them next turn, none moves: they stand.
 */
export const V25: Strategy = { ...V24, doomed: V24.doomed.map((d) => ({ ...d, params: { ...d.params, holdNear: true,
  posts: [{ at: [48, 38], count: 3 }, { at: [43, 37], count: 2 }, { at: [49, 41], count: 1 }] } })) };

/**
 * Version 26: v25 with the wizards' rules (wizards.ts). They never join a
 * doomed defence; every turn ends with each in a defendable capital (an ally's, not a doomed
 * nation's) where our troops end the turn too, never alone; a capital the enemy could attack
 * next turn gets one, the most threatened first. They ferry items between our units (module
 * D's ITEM reaches 4 squares) and go back where they were.
 */
export const V26: Strategy = { ...V25, wizards: true };

/**
 * Version 27: v26 with items for defence (items.ts, docs/items.md). Once
 * the turn's moves are planned, items go to eligible holders where they end the turn: a lance
 * where the most dragons could attack, an orb where dragons could and the stack has none of
 * its own, the gnome and the medallion where the biggest attack could come; one wizard
 * carries them all, then goes to its station. A holder must come through the attack expected
 * next turn: the troops recon shows, at the quality the icons show, at the
 * top roll, with no event.
 */
export const V27: Strategy = { ...V26, items: true };

/**
 * Version 28 (kept as a record: v28-pure is the latest): v27 with training (training.ts). Infantry and
 * cavalry of quality 3 or less, with fatigue 4 or less, ending the turn next to the enemy
 * make a LIGHT attack for the experience: on a stack that can't gain quality first, then the
 * weakest. Never a doomed defence's units.
 */
export const V28: Strategy = { ...V27, training: { maxQuality: 3, maxFatigue: 4 } };

/**
 * The latest version, by its name in STRATEGIES: the computer player's default, and the one
 * the whole-game tests play (only the latest). v28-legal is v28-leaders-fort ordering only
 * what the game allows (no attacks the tunnel rule refuses, no fleets sent where they can't
 * go or can't fit). 24 keyed seeds: −108 ± 64 against v28-leaders-fort, all of it from the
 * squares the refused orders had held (the fleet fix alone plays the same games).
 * v28-leaders-fort was v28-frontier with
 * deploying near the line, homes threatened only by the dragons near them, and rested
 * leaders waiting near the line in forts.
 */
export const LATEST = 'v28-legal';

/**
 * Zhakar's mountain rim (mountain-harry.ts): four of its dwarves (the
 * capital's garrison stays) on its mountains beside the steppe route down Khur's west edge,
 * (43, 28) and (43, 29) first, attacking what passes from there, falling back to the fort
 * and its tunnels. Bold: beside Neraka no station passes the harry rules' exposure check. With the pass: the pass at (42, 24) first, where the route west through
 * Neraka's passes leaves it.
 */
const ZHAKAR_HAVENS: [number, number][] = [[41, 27], [41, 26], [41, 25], [41, 28]];
const ZHAKAR_RIM: MountainHarryParams = { nations: [24], count: 4, havens: ZHAKAR_HAVENS, bold: true,
  stations: [[43, 28], [43, 29], [42, 27], [43, 30], [43, 31]] };
const ZHAKAR_PASS: MountainHarryParams = { ...ZHAKAR_RIM, stations: [[42, 24], ...ZHAKAR_RIM.stations] };
/**
 * Hit and run: v28-rim stood on the rim, and the Highlord attacked it
 * there 8 times a game, destroying nearly every dwarf. Here they wait in the fort and its
 * tunnels and step out only to attack a lone unit beside the rim or the pass (not minotaurs
 * or undead) at 2:1 or better, at fatigue 4 or less and 120 troops or more; the rest go back
 * to recover, in the fort and the tunnels inside (not the tunnel entrances, on the edge, where
 * the Highlord attacks them). v28-raid-safe raids only where the enemy that could attack them
 * next turn is at most 1.5 times their strength there.
 */
const ZHAKAR_RAID: MountainHarryParams = { ...ZHAKAR_PASS, havens: [[41, 27], [41, 26], [40, 27]], hitAndRun: { minOdds: 200, maxFatigue: 4, minTroops: 120 } };

/** v28-threat (STRATEGIES), for its variants. */
const V28_THREAT: Strategy = { ...V28, training: { ...V28.training!, onlyNoGain: true, minTroops: 100 }, frontier: { nations: [22, 9] }, deployNearLine: true, dragonsNear: true };
const V28_LEADERS_FORT: Strategy = { ...V28_THREAT, leaders: { ...V28.leaders!, waitNearLine: true, waitInForts: true } };
/**
 * v28-leaders-fort ordering only what the game allows: no attacks out of
 * tunnels and dwarven forts but into each other or a tunnel entrance (training and sallies
 * from Kaolyn's and Zhakar's forts were skipped by module F), fleets next to an enemy fleet
 * fighting from where they are (selecting one stops it), and a square's room counting the
 * fleets already sent there (the Maelstrom's, the ferries').
 */
const V28_LEGAL: Strategy = { ...V28_LEADERS_FORT, tunnelRule: true, fleets: { ...V28_LEADERS_FORT.fleets!, legal: true } };

export const STRATEGIES: Record<string, Strategy> = {
  v11: V11,
  /**
   * With Qualinesti's airlift: the elves defend at home until flown, and join the Solamnia front
   * when landed by Kaolyn.
   */
  'v11-airlift': V11_AIRLIFT,
  // Highly mobile threats apart: dragons in reach put a capital on alert,
  // one next to it is an attack; the units sent stay while it is threatened.
  'v11-support': V11_SUPPORT,
  // The island armies: deployed by their fleets ((6, 24), (13, 21)), shipped
  // through the strait to Caergoth's bay (Solanthus's coast without Caergoth), a full trip a turn.
  'v11-ferry': V12,
  v12: V12,
  'v12-fleet-wait': V13,
  v13: V13,
  // Our dragons at their stations, rotated when tired (dragons.ts).
  'v13-dragons': { ...V13, dragons: DRAGONS },
  // Our leaders (leaders.ts): all to the front, at most two a square on the
  // manned squares of the line held, with the counterattacks, never alone, rested above fatigue 12.
  'v13-leaders': V14,
  v14: V14,
  // Upgrading the line: with the enemy near, a free unit 1.5 times as strong
  // (fatigue counted) takes the place of the weakest in a strong point or an open square of the
  // solid line, infantry before cavalry (front.ts manLine `upgrade`).
  'v14-upgrade': { ...V14, upgrade: 1.5 },
  // Behind our lines: there a unit giving way or resting may step into an
  // enemy zone of control (dragons and wizards behind the line left it nowhere to go).
  'v14-zoc': { ...V14, upgrade: 1.5, behindZoc: true },
  // And one deep: the reserves and the units behind the line one to a square (no 2-stacks: more
  // of the ground behind the line in our zones of control, and room for a swap's step out).
  'v14-deep': { ...V14, upgrade: 1.5, behindZoc: true, reservesPerSquare: 1 },
  // Reserves behind the line only: those in front of the solid line were
  // attacked there. A square behind first, two behind when those are full; in 2-stacks, or one deep.
  'v14-behind': V15,
  'v14-behind-deep': { ...V15, reservesPerSquare: 1 },
  v15: V15,
  // The ferry round the north: keeping 5 squares from enemy fleets, the
  // bay or beside (21, 17), pickups on the way back.
  'v15-north': V16,
  v16: V16,
  v17: V17,
  v18: V18,
  v19: V19,
  v20: V20,
  v21: V21,
  v22: V22,
  v23: V23,
  v24: V24,
  v25: V25,
  v26: V26,
  v27: V27,
  /**
   * v27 with the keep rule: an item on a holder not eligible but not at risk moves only to a place
   * wanting it as much.
   */
  'v27-keep': { ...V27, items: 'keep' },
  /** v27 with the items' battle check at a middle roll (exploratory: does it lose items?). */
  'v27-mid': { ...V27, itemsRoll: 0.5 },
  v28: V28,
  /**
   * v28 attacking only stacks that can't gain quality (leaders aside), with trainees of 100 troops
   * or more.
   */
  'v28-pure': { ...V28, training: { ...V28.training!, onlyNoGain: true, minTroops: 100 } },
  /** v28-pure with Zhakar's dwarves harrying from its mountain rim. */
  'v28-rim': { ...V28, training: { ...V28.training!, onlyNoGain: true, minTroops: 100 }, mountainHarry: ZHAKAR_RIM },
  /** That, with the pass at (42, 24) first. */
  'v28-pass': { ...V28, training: { ...V28.training!, onlyNoGain: true, minTroops: 100 }, mountainHarry: ZHAKAR_PASS },
  /** Hit and run from the fort and tunnels, attacking from the pass and the rim. */
  'v28-raid': { ...V28, training: { ...V28.training!, onlyNoGain: true, minTroops: 100 }, mountainHarry: ZHAKAR_RAID },
  /** v28-pure with Throtyl and Lemish holding their capitals. */
  'v28-frontier': { ...V28, training: { ...V28.training!, onlyNoGain: true, minTroops: 100 }, frontier: { nations: [22, 9] } },
  /** That, with support only while the capital can be held. */
  'v28-frontier-hold': { ...V28, training: { ...V28.training!, onlyNoGain: true, minTroops: 100 }, frontier: { nations: [22, 9], holdable: { ratio: 0.5, turns: 2 } } },
  /**
   * v28-frontier, with only the dragons and wizards kept from a capital that looks lost (ground
   * support as before).
   */
  'v28-deploy': { ...V28, training: { ...V28.training!, onlyNoGain: true, minTroops: 100 }, frontier: { nations: [22, 9] }, deployNearLine: true },
  'v28-threat': { ...V28, training: { ...V28.training!, onlyNoGain: true, minTroops: 100 }, frontier: { nations: [22, 9] }, deployNearLine: true, dragonsNear: true },
  'v28-leaders': { ...V28, training: { ...V28.training!, onlyNoGain: true, minTroops: 100 }, frontier: { nations: [22, 9] }, deployNearLine: true, dragonsNear: true,
    leaders: { ...V28.leaders!, anyLeader: true, waitNearLine: true, withTroops: true } },
  // v28-leaders's fixes one at a time, on v28-threat.
  'v28-leaders-any': { ...V28_THREAT, leaders: { ...V28.leaders!, anyLeader: true } },
  'v28-leaders-wait': { ...V28_THREAT, leaders: { ...V28.leaders!, waitNearLine: true } },
  'v28-leaders-deploy': { ...V28_THREAT, leaders: { ...V28.leaders!, withTroops: true } },
  // The two fixes from seeds 26, 40 and 43: v28-threat recalling as v28-frontier
  // did, and v28-leaders-wait waiting only in forts.
  'v28-threat-recall': { ...V28_THREAT, recallFarDragons: true },
  'v28-leaders-fort': V28_LEADERS_FORT,
  'v28-legal': V28_LEGAL,
  // v28-legal's two fixes one at a time.
  'v28-legal-tunnels': { ...V28_LEADERS_FORT, tunnelRule: true },
  'v28-legal-fleets': { ...V28_LEADERS_FORT, fleets: { ...V28_LEADERS_FORT.fleets!, legal: true } },
  'v28-frontier-fliers': { ...V28, training: { ...V28.training!, onlyNoGain: true, minTroops: 100 }, frontier: { nations: [22, 9], holdable: { ratio: 0.5, turns: 2, fliersOnly: true } } },
  'v28-raid-safe': { ...V28, training: { ...V28.training!, onlyNoGain: true, minTroops: 100 },
    mountainHarry: { ...ZHAKAR_RAID, hitAndRun: { ...ZHAKAR_RAID.hitAndRun!, maxThreat: 1.5 } } },
  // v20's changes one at a time, on v18: Silvanesti's fleets kept home; the
  // western fleets fighting only west of x = 42 (without v19's one-turn rule).
  'v18-silv-home': { ...V18, doomed: V18.doomed.map((d) => ({ ...d, params: { ...d.params, home: 6 } })) },
  'v18-west42': { ...V18, fleets: { ...V18.fleets!, westOf: 42 } },
  // Flier harrying (harry.ts `fliers`): griffons and pegasi go only for
  // leaders, wizards and dragons, or a lone army unit under 40 troops (by recon); never from a
  // capital; from squares with 4 to retreat to, without our other units if they can; a stack
  // of only fliers retreats when attacked. Harrying from a station (Zhakar's griffons within a
  // turn's flight of their mountains, resting above fatigue 12) lost to v13 twice (-562 ± 421;
  // with rest -646 ± 408): the enemy's dragons are everywhere, and it is off. Silvanesti's hunt
  // under these rules gained, and is kept.
  'v13-hunt': { ...V13, fliersRetreat: true, doomed: V13.doomed.map((d) => ({ ...d, params: { ...d.params, fliers: { maxLone: 40 } } })) },
  'v13-fliers': { ...V13, harry: { ...V13.harry, fliers: { maxLone: 40 } }, skirmish: { ...V13.skirmish, fliers: { maxLone: 40 } }, fliersRetreat: true,
    doomed: V13.doomed.map((d) => ({ ...d, params: { ...d.params, fliers: { maxLone: 40 } } })),
    flierHarry: [{ nation: 24, havens: [[40, 25], [40, 26]] }], flierRest: 12 },
  'v10-solid': { ...V10, reserves: RESERVES, fronts: [{ ...SOLAMNIA_SOLID, nations: [...SOLAMNIA_SOLID.nations, 3, 14, 4] }] },
  /**
   * The solid line with no march east: only griffons harry (ground units'
   * harrying lost about three for one near the forward base), and Caergoth and Palanthus join
   * the Solamnia front instead of marching to the base.
   */
  'v10-solid-home': V11,
  'v10-reserves': { ...V10, reserves: RESERVES },
  'v10-reserves-strait': { ...V10, reserves: RESERVES, ferry: ISLAND_STRAIT },
  'v10-deploy': { ...V10, deploy: DEPLOY },
  'v10-deploy-bay': { ...V10, deploy: DEPLOY, ferry: ISLAND_MUSTER_BAY },
  'v10-strait': { ...V10, ferry: ISLAND_STRAIT },
  'v10-deploy-strait': { ...V10, deploy: DEPLOY, ferry: ISLAND_STRAIT },
  v10: V10,
  v9: V9,
  'v9-thor-early': { ...V9, diplomacy: THORBARDIN_EARLY },
  /** To the bay, manning the Solamnia lines. */
  'v9-thor-bay': { ...V9, diplomacy: THORBARDIN_EARLY, fronts: [{ ...V9.fronts[0]!, nations: [...V9.fronts[0]!.nations, 21] }],
    ferries: [{ ...THORBARDIN_FERRY, goal: [28, 16], landing: [[22, 19], [22, 21], [22, 22]] }] },
  /** Up the river to the forward base (38, 12), marching (their role) from there. */
  'v9-thor-base': { ...V9, diplomacy: THORBARDIN_EARLY, ferries: [{ ...THORBARDIN_FERRY, goal: [38, 12], landing: [[38, 12], [37, 12]] }] },
  /**
   * To Zhakar's shore beside Neraka, holding the mountains there with Zhakar (Zhakar's role: no
   * march).
   */
  'v9-thor-zhakar': V10,
  v8: V8,
  /**
   * The diplomacy order: Zhakar, Palanthus, the Maelstrom, then the easier of Qualinesti and
   * Tarsis; never Thorbardin; diplomats until AG 3.
   */
  'v8-diplomacy': { ...V8, diplomacy: PRIORITY_DIPLOMACY },
  /**
   * That, but Thorbardin last in the list rather than never (left alone, the Highlord wins it in
   * every game).
   */
  'v8-diplomacy-thorbardin': { ...V8, diplomacy: { ...PRIORITY_DIPLOMACY, priority: [...PRIORITY_DIPLOMACY.priority, 21], exclude: [] } },
  'v8-dt-navy': V9,
  'v8-dt-gates': { ...V8, diplomacy: { ...PRIORITY_DIPLOMACY, priority: [...PRIORITY_DIPLOMACY.priority, 21], exclude: [] }, navy: { gates: NAVY.gates } },
  'v8-dt-intercept': { ...V8, diplomacy: { ...PRIORITY_DIPLOMACY, priority: [...PRIORITY_DIPLOMACY.priority, 21], exclude: [] }, navy: { gates: [], intercept: 1.2 } },
  v7: V7,
  // Vingaard: it falls in every game, its own weak army filling its capital.
  /** Wizards to the threatened strong points (dragons first). */
  'v7-wizards': { ...V7, wizardsToFront: true },
  /** Much stronger units (1.5×) replace the weakest in threatened strong points. */
  'v7-swap': { ...V7, upgrade: 1.5 },
  /**
   * Caergoth, Qualinesti and Thorbardin man the Solamnia lines instead of marching to the forward
   * base.
   */
  'v7-south': { ...V7, fronts: [{ ...SOLAMNIA, nations: [...SOLAMNIA.nations, 1, 16, 21] }] },
  /**
   * The south on the front with the swap, but a nation keeps its units at home when its home is
   * threatened.
   */
  'v7-south-recall': { ...V7, upgrade: 1.5, frontRecall: true, fronts: [{ ...SOLAMNIA, nations: [...SOLAMNIA.nations, 1, 16, 21] }] },
  /** Only Caergoth (nearest Kaolyn) joins the front, with the swap and the recall. */
  'v7-caergoth': { ...V7, upgrade: 1.5, frontRecall: true, fronts: [{ ...SOLAMNIA, nations: [...SOLAMNIA.nations, 1] }] },
  /**
   * Gunthar, Northern Ergoth and Hylo shipped to the mainland, towards Vingaard, to man the
   * Solamnia lines.
   */
  'v7-ferry': { ...V7, ferry: { nations: [3, 14, 4], goal: [28, 16] }, fronts: [{ ...SOLAMNIA, nations: [...SOLAMNIA.nations, 3, 14, 4] }] },
  /** Landing at the top right of the bay west of Solanthus behind the front. */
  'v7-ferry-bay': { ...V7, ferry: { nations: [3, 14, 4], goal: [28, 16], landing: [[22, 19], [22, 21], [22, 22]] },
    fronts: [{ ...SOLAMNIA, nations: [...SOLAMNIA.nations, 3, 14, 4] }] },
  /** That landing, and the south on the front too, with the recall. */
  'v7-ferry-bay-south': { ...V7, frontRecall: true, ferry: { nations: [3, 14, 4], goal: [28, 16], landing: [[22, 19], [22, 21], [22, 22]] },
    fronts: [{ ...SOLAMNIA, nations: [...SOLAMNIA.nations, 3, 14, 4, 1, 16, 21] }] },
  /** And the much stronger landed units replacing the weakest in threatened strong points. */
  'v7-ferry-swap': { ...V7, upgrade: 1.5, ferry: { nations: [3, 14, 4], goal: [28, 16] }, fronts: [{ ...SOLAMNIA, nations: [...SOLAMNIA.nations, 3, 14, 4] }] },
  /** And the south on the front too, with the recall. */
  'v7-ferry-south': { ...V7, upgrade: 1.5, frontRecall: true, ferry: { nations: [3, 14, 4], goal: [28, 16] },
    fronts: [{ ...SOLAMNIA, nations: [...SOLAMNIA.nations, 3, 14, 4, 1, 16, 21] }] },
  /** All three. */
  'v7-vingaard': { ...V7, wizardsToFront: true, upgrade: 1.5, fronts: [{ ...SOLAMNIA, nations: [...SOLAMNIA.nations, 1, 16, 21] }] },
  v6: V6,
  // Silvanesti's other fleets: intercepting enemy fleets.
  /** At 2:1 or better (believed strength, minotaur quality). */
  'v6-intercept': silvanesti({ moat: true, outside: true, hunt: true, split: true, bothOrders: true, intercept: 2 }),
  /**
   * At any odds down to 1:2: they are lost anyway, and every ship sunk counts (a stack of four
   * fleets is the usual target).
   */
  'v6-intercept-any': silvanesti({ moat: true, outside: true, hunt: true, split: true, bothOrders: true, intercept: 0.5 }),
  /** A fleet in the water by every place (the towers too), not only the capital. */
  'v6-moat-all': silvanesti({ moat: true, moatAll: true, outside: true, hunt: true, split: true, bothOrders: true }),
  /** That, and the fleets left over intercepting at any odds down to 1:2. */
  'v6-moat-all-intercept': silvanesti({ moat: true, moatAll: true, outside: true, hunt: true, split: true, bothOrders: true, intercept: 0.5 }),
  v5: V5,
  // The hunt refined:
  /** The fliers split up: the fewest that do the most damage each, several targets. */
  'v5-split': silvanesti({ moat: true, outside: true, hunt: true, split: true }),
  /** And each hunt under the better of LIGHT and HEAVY orders. */
  'v5-split-orders': silvanesti({ moat: true, outside: true, hunt: true, split: true, bothOrders: true }),
  v4: V4,
  // Silvanesti's doomed defence, the approaches to compare:
  /** Garrisons only: the capital's strongest infantry, one in each other place. */
  'silv-stand': silvanesti({ moat: false, outside: false, hunt: false }),
  /** And a fleet in the water by the capital, so it can't be surrounded. */
  'silv-moat': silvanesti({ moat: true, outside: false, hunt: false }),
  /** And a land unit outside the capital instead. */
  'silv-outside': silvanesti({ moat: false, outside: true, hunt: false }),
  /** And the griffons hunting (dragon stacks above all). */
  'silv-hunt': silvanesti({ moat: false, outside: false, hunt: true }),
  /** The moat and the hunt. */
  'silv-moat-hunt': silvanesti({ moat: true, outside: true, hunt: true }),
  v3: V3,
  /** Version three holding the forts at home. */
  'hold-d': { ...V3, march: 'never' },
  /** Diplomacy only: nobody moves (a do-nothing Whitestone that does diplomacy). */
  'still-d': { ...V3, march: 'never', digIn: false, skirmishQuality: -1 },
  v2: V2,
  /** Hold the forts at home: nobody marches. */
  hold: { ...V2, march: 'never' },
  /** Hold the forts at home until the marching armies are strong enough. */
  strong: { ...V2, march: 'strong' },
  // For diagnosis: holding at home with each part of it on its own.
  /** Nobody moves or skirmishes (a do-nothing Whitestone, but for harrying from the base). */
  still: { ...V2, march: 'never', digIn: false, skirmishQuality: -1 },
  /** Holding at home, digging in, no skirmishes. */
  dig: { ...V2, march: 'never', skirmishQuality: -1 },
  /** Holding at home where they stand, skirmishing. */
  skirmish: { ...V2, march: 'never', digIn: false },
};
