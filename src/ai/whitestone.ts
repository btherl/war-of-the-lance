// The computer Whitestone, as a player: it answers every key wait of Whitestone's turn
// with the keys a human would press, so the classic rules run untouched
// (docs/whitestone-strategy.md). The game itself still treats Whitestone as human.
//
// Version two: it watches the enemy move (MovementWatcher, at the start of every module);
// in the movement phase it plans the turn and presses it through the MovementDriver: each
// nation plays its role (roles.ts: the defending nations dig in, a marching nation whose
// home is threatened holds it, one garrison unit stays in each marching nation's home);
// at the base it withdraws, holds or falls back, rotates, takes Neraka's tower and
// harries; low-quality marchers skirmish under LIGHT orders; everything else marches east
// to the forward base, never into the open where a marching army could fall on it; quests
// take the optimal choices; combat orders are sensible ones; diplomacy, subversion and
// the other phases are left as a human who does nothing there would leave them.

import { SL, StateBlock, TU, UD, UN, unitArray } from '../engine/state/block';
import { countryAt, NO_COUNTRY, terrainAt } from '../engine/state/map';
import { nationStatus, NationStatus } from '../engine/state/nations';
import { readUnit, type Side, SLOTS, UnitType } from '../engine/state/units';
import { type KeyWait, Module } from '../engine/rules/context';
import { isFortified, terrainBonus } from '../rules/combat/model';
import { baseOpByType, knownEnemies, MovementWatcher, observe, reconTroops } from './knowledge';
import { FleetWatch } from './fleet-watch';
import { navalChoice, planNavy } from './navy';
import { airliftTargets, capitalThreat, elvesToRecall, planAirlift } from './airlift';
import { DeployDriver, enemyNearLand, planDeployment } from './deploy';
import { moverOf, reach } from './reach';
import { isCommander, threatMap, type ThreatMap } from './threat-map';
import { assessBase } from './base-defence';
import { planRotation, type Move, effectiveStrength } from './rotation';
import { bigLimit, flierRetreats, hasRoom, isBig, isFlier, planHarry, planWithdrawal } from './harry';
import { LATEST, STRATEGIES, type Strategy } from './strategy';
import { DiplomacyDriver } from './diplomacy';
import { planSally } from './sally';
import { planDoomed } from './doomed';
import { planTraining, type TrainingAttack } from './training';
import { planMountainHarry } from './mountain-harry';
import { assignFerryFleets, chooseRoute, planFerry, releaseIdle } from './ferry';
import { frontPool, Fronts, type Line, manLine, placeWizards } from './front';
import { capitalThreatened, supportCapitals, type SupportResponse } from './support';
import { enemyFleetSquares, ferrySafe, IDLE, intentEnd, planFleets } from './fleets';
import { planDragons } from './dragons';
import { planLeaders } from './leaders';
import { movePrice, priceInStrength } from './fatigue';
import { CAPITALS, capitalBesieged, capitalGarrison, defensivePosition, homeUnderThreat, isFort, nearThreatMap, roleOf } from './roles';
import { NERAKA_TOWER, planTower } from './tower';
import { type Intent, MovementDriver } from './movement-driver';
import { type ItemRequest, planItemRound, planWizardStations } from './wizards';
import { allocateItems, eligibleHolders, itemKind, itemSpots, type Transfer } from './items';
import type { MapTablesApi as MapTables } from '../engine/api';
import { unitsInSquare } from '../engine/foundations';

/** The forward base (docs/whitestone-strategy.md, priority 3): its fortified city and tower. */
export const BASE_CITY: [number, number] = [38, 12];
export const BASE_TOWER: [number, number] = [35, 12];

export interface WhitestoneOptions {
  /** Watching the enemy move (the option; docs/whitestone-strategy.md, section 5). */
  watchMovement?: boolean;
  /** Each unit's base OP (module S's table, indexed by unit). */
  baseOpTable: number[];
  rnd: () => number;
  /** The strategy variant (strategy.ts; version eleven by default). */
  strategy?: Strategy;
  /** Items to move this turn, each from the unit holding it to one of ours (with `wizards`; tests only, for now). */
  itemRequests?: (s: StateBlock) => ItemRequest[];
}

const WHITESTONE = 1 as Side;

/** The seed of the AI's recon rolls (knowledge.ts: one roll a square a turn). */
const RECON_SEED = 0x5eed;

export class WhitestoneAi {
  private module = -1;
  private watcher = new MovementWatcher(WHITESTONE);
  /** The enemy's fleets: where they are and have been, and which carry troops (fleet-watch.ts). */
  readonly fleetWatch = new FleetWatch(WHITESTONE);
  /** The Maelstrom's fleets seen west of Nordmaar (fleets.ts, `firstVoyage`). */
  private readonly maelstromWest = new Set<number>();
  /** Whether Qualinesti's capital was short of defenders, by turn (the airlift recalls its elves after two turns short). */
  private readonly capitalShort = new Map<number, boolean>();
  /** The units sent to support a capital, and its nation (they stay while it is threatened). */
  private readonly supporting = new Map<number, { nation: number; response: SupportResponse }>();
  /** Each nation's capital garrison last turn (it stays while it is there: no shuffling). */
  private readonly garrisons = new Map<number, number>();
  /** Each frontier capital's turns running below the strategy's `holdable` ratio (as of `turn`). */
  private readonly frontierLow = new Map<number, { turn: number; streak: number }>();
  private driver: MovementDriver | undefined;
  private diplomacy: DiplomacyDriver | undefined;
  private readonly baseOp: (unit: number) => number;
  /** Each nation's status when last looked at, and those that joined Whitestone mid-game. */
  private status: number[] = [];
  /** The nations that joined because the Highlord declared war on them (this AI does no diplomacy, so any mid-game ally). */
  readonly joinedByWar = new Set<number>();
  /** This turn's attacks' orders, by target square: 1 LIGHT (skirmishes, sallies that way), 2 HEAVY (the rest). */
  private attackOrders = new Map<string, number>();
  /** The lines held this turn, by front set (for deploying a nation that joins after movement). */
  private heldLines: { fronts: Fronts; line: Line }[] = [];
  /** Which ferry each fleet is working for (ferry.ts, assignFerryFleets). */
  private readonly ferryFleets = new Map<number, number>();
  /** Whether the marching nations have started east (with march 'strong', once they have, they keep on). */
  private marching = false;
  private readonly strategy: Strategy;
  private readonly fronts: Fronts[];
  /** Each unit's purpose in the last movement phase planned (the step that claimed it, or "idle…"). */
  purposes = new Map<number, string>();
  /** The last plan's training attacks (training.ts), and the battles they were fought in (turn, square), for the study. */
  training: TrainingAttack[] = [];
  readonly trainingBattles: { turn: number; at: string }[] = [];
  /** The mountain harriers' attacks (mountain-harry.ts), by turn and target square, for studies. */
  readonly mountainAttacks: { turn: number; at: string }[] = [];
  /** The last plan's ferry decisions, a line each (for the studies: route, enemy fleets, each fleet's stops). */
  ferryLog: string[] = [];
  /** Each new ally's deployment (for studies): whether its home looked threatened, counting every flier and only those near, and where each unit went. */
  readonly deployments: { turn: number; nation: number; threatened: boolean; all: boolean; near: boolean; to: [number, number][]; units: number[] }[] = [];
  /** What each movement phase planned (for tests and tuning). */
  readonly history: { turn: number; moves: number; attacks: number; atBase: number; recalled: number[]; lines: number[] }[] = [];

  constructor(private readonly opts: WhitestoneOptions) {
    this.baseOp = (unit) => opts.baseOpTable[unit] ?? 4;
    this.strategy = opts.strategy ?? STRATEGIES[LATEST]!;
    this.fronts = this.strategy.fronts.map((f) => new Fronts(f));
  }

  /** The key for `wait`, in module `module`, with the game as it is now. */
  key(wait: KeyWait, module: number, s: StateBlock, t: MapTables): string {
    if (module !== this.module) {
      this.module = module;
      this.watcher.update(s, t, s.peek(TU));
      this.fleetWatch.update(s, t, s.peek(TU));
      this.driver = undefined;
      this.diplomacy = undefined;
      // (From Whitestone's first movement phase: before it, the game is still setting up the
      // starting allies.)
      const first = !this.status.length;
      if (!first || module === Module.Movement) for (let n = 0; n < 25; n++) {
        const st = nationStatus(s, n);
        if (!first && this.status[n] !== NationStatus.AlliedWhitestone && st === NationStatus.AlliedWhitestone) this.joinedByWar.add(n);
        this.status[n] = st;
      }
    }
    // Whitestone's own diplomacy phase: the allies it wins are taken in as they join (an alliance is
    // always followed by more of its keys there: the deploying, E's menu), so they are not
    // mistaken for nations that joined because the Highlord declared war (from v22).
    if (this.strategy.ownAlliesKnown && module === Module.Diplomacy && s.peek(TU + 1) === 1 && this.status.length) {
      for (let n = 0; n < 25; n++) this.status[n] = nationStatus(s, n);
    }
    if (module === Module.Movement) {
      this.driver ??= new MovementDriver(this.planMovement(s, t), () => s, t, WHITESTONE);
      return this.driver.key(wait);
    }
    if (module === Module.Diplomacy) {
      this.diplomacy ??= new DiplomacyDriver(this.strategy.diplomacy, this.strategy.deploy ? new DeployDriver(WHITESTONE, (nation, units) => this.planDeploy(s, t, nation, units)) : undefined);
      return this.diplomacy.key(wait, s);
    }
    if (wait.kind !== 'menu') return ' ';
    const go = (i: number) => (wait.selected === i ? ' ' : wait.selected < i ? 'K' : 'J');
    switch (wait.title) {
      // Quests: the optimal choices (docs/rules/quests.md, "Which choices are best").
      case 'HERO':
        if (wait.options[0] === 'REST PARTY') return go(1); // wounded on the quest: WITHDRAW
        if (wait.options[0] === 'REST') return go(0); // wounded off it: REST
        return go(0); // captured: ESCAPE
      case 'DISPLAY BATTLE?': return go(0); // NO
      case 'ADVANCE?': return go(`${this.battleSquare(s)}` === `${NERAKA_TOWER}` ? 1 : 0); // only into the tower
      case 'COMMENCE COMBAT?': return go(1);
      case 'WHITESTONE PLAYER': return go(navalChoice(s, t, WHITESTONE, wait)); // a naval battle: fight on or withdraw, pursue or not
    }
    if (wait.title.endsWith('ORDERS:')) {
      if (wait.options[0] === 'DRAGON FEAR') return go(0);
      if (wait.options[1] === 'LIGHT') { // attacking: as planned, else HEAVY
        const at = `${this.battleSquare(s)}`;
        if (this.training.some((a) => `${a.target}` === at)) this.trainingBattles.push({ turn: s.peek(TU), at });
        return go(this.attackOrders.get(at) ?? 2);
      }
      // Defending: STAND; but a stack of only pegasi and griffons retreats when it has a
      // square to go to (more fatigue, far fewer losses).
      if (this.strategy.fliersRetreat) {
        const at = this.battleSquare(s);
        const ours = unitsInSquare(s, t, at[0], at[1]).filter((e) => e.side === WHITESTONE).map((e) => readUnit(s, s.peek(SL + e.slot + 180)).type);
        if (ours.length && ours.every((ty) => ty === UnitType.Pegasus || ty === UnitType.Griffon) && flierRetreats(s, t, WHITESTONE, at) > 0) return go(0);
      }
      return go(1); // defending: STAND
    }
    if (module === Module.Subversion && wait.title === 'SUBVERSION') return go(3);
    const exit = wait.options.findIndex((o) => /EXIT|^END/.test(o));
    if (exit >= 0) return go(exit);
    if (wait.options[0] === 'NO' && wait.options[1] === 'YES') return go(0);
    return ' ';
  }

  /** Where a new ally's units deploy (deploy.ts), with what the AI knows of the enemy now. */
  private planDeploy(s: StateBlock, t: MapTables, nation: number, units: number[]): Map<number, [number, number]> {
    const enemies = knownEnemies(observe(s, t, WHITESTONE), {
      viewer: WHITESTONE, baseOp: baseOpByType(s, this.opts.baseOpTable),
      ...(this.opts.watchMovement ? { log: this.watcher.log } : { stacksMayHideDragons: true }),
    });
    const map = threatMap(s, t, enemies, WHITESTONE);
    const at = (u: number): [number, number] => {
      const p = UD + (s.peek(unitArray(7) + u) + 180) * 4;
      return [s.peek(p), s.peek(p + 1)];
    };
    const garrison = capitalGarrison(s, t, nation, units.map((unit) => ({ unit, at: at(unit) })));
    // A front nation (of a front set) goes onto the lines its set holds.
    // (With no line held this turn, its forts.)
    const onFront = this.heldLines.filter((c) => c.fronts.set.nations.includes(nation));
    const frontNation = this.strategy.fronts.some((f) => f.nations.includes(nation));
    const all = homeUnderThreat(s, t, nation, map, WHITESTONE), near = homeUnderThreat(s, t, nation, nearThreatMap(s, t, nation, enemies, WHITESTONE), WHITESTONE);
    const threatened = this.strategy.dragonsNear ? near : all;
    const plan = planDeployment({ s, t, viewer: WHITESTONE, nation, units, role: this.strategy.roles?.[nation] ?? roleOf(nation, this.joinedByWar),
      threatened, threat: map.strength.bind(map), garrison: garrison?.unit,
      capital: CAPITALS[nation]!, base: BASE_CITY, spec: this.strategy.deploy?.[nation],
      front: frontNation ? onFront.flatMap((c) => [...c.line.strong, ...c.line.screens]) : undefined,
      // (No line held yet, as on a scenario's first turn: every line of its front set.)
      nearLine: frontNation && this.strategy.deployNearLine ? (onFront.length ? onFront.flatMap((c) => [...c.line.strong, ...c.line.screens])
        : this.strategy.fronts.filter((f) => f.nations.includes(nation)).flatMap((f) => f.lines.flatMap((l) => [...l.strong, ...l.screens]))) : undefined,
      enemyNear: this.strategy.deployNearLine ? enemyNearLand(s, t, nation, enemies, WHITESTONE) : undefined,
      leadersWithTroops: this.strategy.leaders?.withTroops });
    this.deployments.push({ turn: s.peek(TU), nation, threatened, all, near, units, to: units.map((u) => plan.get(u) ?? at(u)) });
    return plan;
  }

  /** Module F's battle square (its first defender's). */
  private battleSquare(s: StateBlock): [number, number] {
    const unit = s.peek(TU + 252);
    const slot = s.peek(unitArray(7) + unit);
    const side = s.peek(unitArray(6) + unit) % 3;
    const p = UD + (slot + side * 180) * 4;
    return [s.peek(p), s.peek(p + 1)];
  }

  /** The movement phase's plan, as intents for the driver. */
  planMovement(s: StateBlock, t: MapTables): Intent[] {
    const rnd = this.opts.rnd;
    this.attackOrders.clear();
    const view = observe(s, t, WHITESTONE);
    const enemies = knownEnemies(view, {
      viewer: WHITESTONE, baseOp: baseOpByType(s, this.opts.baseOpTable),
      ...(this.opts.watchMovement ? { log: this.watcher.log } : { stacksMayHideDragons: true }),
    });
    const ownBaseOp = this.baseOp;
    const havens: [number, number][] = [BASE_CITY, BASE_TOWER];

    // Every Whitestone unit on the map that can act (not fleets: they stay for now).
    const units: { unit: number; at: [number, number] }[] = [];
    for (let slot = 0; slot < SLOTS[WHITESTONE]; slot++) {
      const unit = s.peek(SL + slot + 180);
      if (unit === 255) continue;
      const p = UD + (slot + 180) * 4;
      if (s.peek(p) > t.maxX) continue;
      if (readUnit(s, unit).type === UnitType.Fleet) continue;
      units.push({ unit, at: [s.peek(p), s.peek(p + 1)] });
    }
    const atOf = new Map(units.map((u) => [u.unit, u.at]));
    const used = new Set<number>();
    const moves: Move[] = [];
    const attacks: Intent[] = [];
    // Each unit's purpose this turn: the step that claimed it (for studying the plan: no unit
    // should be left without one).
    const purpose = new Map<number, string>();
    let stage = 'start';
    const surplusUnits = new Set<number>(); // (beyond the reserves a line needs: other duties)
    const use = (u: number, why = stage) => { if (!used.has(u)) purpose.set(u, surplusUnits.has(u) ? `surplus: ${why}` : why); used.add(u); };
    const take = (ms: Move[]) => { for (const m of ms) if (!used.has(m.unit)) { use(m.unit); moves.push(m); } };

    // Each nation's role (roles.ts). Defenders dig in at home; a marching nation whose home
    // is under a threat its garrison can't hold keeps its units there, digging in; the rest
    // of a marching nation goes east but for one garrison unit (the weakest military one),
    // once the strategy says to march; until then it holds the forts at home.
    const st = this.strategy;
    const map = threatMap(s, t, enemies, WHITESTONE);
    const nationOf = (unit: number) => readUnit(s, unit).nation;
    const role = (nation: number) => st.roles?.[nation] ?? roleOf(nation, this.joinedByWar);
    if (st.march === 'now') this.marching = true;
    else if (st.march === 'strong' && !this.marching) {
      const ours = units.filter(({ unit }) => role(nationOf(unit)) === 'march' && !isCommander(readUnit(s, unit).type))
        .reduce((a, { unit }) => a + effectiveStrength(s, unit), 0);
      const theirs = enemies.filter((e) => Math.max(Math.abs(e.x - BASE_CITY[0]), Math.abs(e.y - BASE_CITY[1])) <= 8)
        .reduce((a, e) => a + e.strength, 0);
      this.marching = ours >= st.marchMultiple * theirs;
    }
    // Room for the moves planned so far (big units only: the stacking limit).
    // (Big units, fliers and all units planned onto each square this turn: module D's
    // stacking limits, harry.ts hasRoom.)
    const planned = new Map<string, { big: number; fliers: number; all: number }>();
    const roomFor = (unit: number) => (x: number, y: number) => hasRoom(s, t, WHITESTONE, readUnit(s, unit).type, [x, y], planned.get(`${x},${y}`), unit);
    const arrive = (unit: number, [x, y]: [number, number]) => {
      const ty = readUnit(s, unit).type;
      const p = planned.get(`${x},${y}`) ?? { big: 0, fliers: 0, all: 0 };
      planned.set(`${x},${y}`, { big: p.big + (isBig(ty) ? 1 : 0), fliers: p.fliers + (isFlier(ty) ? 1 : 0), all: p.all + 1 });
    };
    const atHome = (unit: number, at: [number, number]) => countryAt(s, at[0], at[1]) === nationOf(unit);
    const threatened = new Map<number, boolean>();
    // (The ground units' threat, for dragonsNear: made once.)
    let ground: ThreatMap | undefined;
    const groundMap = () => (ground ??= threatMap(s, t, enemies.filter((e) => !isFlier(e.type ?? readUnit(s, e.unit!).type)), WHITESTONE));
    const homeThreat = (nation: number) => {
      if (!threatened.has(nation)) {
        const home = st.dragonsNear && !st.recallFarDragons ? nearThreatMap(s, t, nation, enemies, WHITESTONE, groundMap()) : map;
        threatened.set(nation, homeUnderThreat(s, t, nation, home, WHITESTONE) || (!!st.holdBesiegedCapitals && capitalBesieged(nation, enemies)));
      }
      return threatened.get(nation)!;
    };
    const digIn = (unit: number, at: [number, number]) => {
      if (used.has(unit)) return; // (planned already, by a front)
      use(unit);
      const to = st.digIn ? defensivePosition(s, t, unit, at, map, roomFor(unit)) : undefined;
      if (to) { moves.push({ unit, from: at, to }); arrive(unit, to); }
    };
    // Our wizards (wizards.ts): kept out of every other step (never a doomed defence); their
    // stations are decided last, where the rest end the turn, and then the items move.
    const wizards = st.wizards ? units.filter(({ unit }) => readUnit(s, unit).type === UnitType.Wizard) : [];
    for (const w of wizards) use(w.unit, 'wizard');

    stage = 'doomed defence';
    // Doomed defences first (doomed.ts): their nations' units, fleets too.
    for (const d of st.doomed) {
      if (nationStatus(s, d.nation) !== NationStatus.AlliedWhitestone) continue;
      const theirs: number[] = [];
      for (let slot = 0; slot < SLOTS[WHITESTONE]; slot++) {
        const unit = s.peek(SL + slot + 180);
        if (unit === 255 || s.peek(UD + (slot + 180) * 4) > t.maxX || used.has(unit) || readUnit(s, unit).nation !== d.nation) continue;
        theirs.push(unit);
      }
      const plan = planDoomed({ s, t, viewer: WHITESTONE, tunnelRule: st.tunnelRule, places: d.places, units: theirs, enemies, rnd, params: d.params,
        recon: (x, y) => reconTroops(s, t, WHITESTONE, x, y, s.peek(TU), RECON_SEED) });
      for (const m of plan.moves) { take([m]); arrive(m.unit, m.to); }
      for (const u of plan.used) use(u);
      for (const a of plan.attacks) {
        attacks.push({ kind: 'attack', unit: a.unit, at: a.at, target: a.target });
        if (a.order) this.attackOrders.set(`${a.target}`, a.order);
      }
    }
    // The frontier nations (strategy `frontier`): their infantry and cavalry, kept for their
    // capital (placed once support has been sent, below).
    const frontierOwn = new Map<number, number[]>();
    for (const nation of st.frontier?.nations ?? []) {
      if (nationStatus(s, nation) !== NationStatus.AlliedWhitestone) continue;
      const own = units.filter(({ unit }) => !used.has(unit) && nationOf(unit) === nation && isBig(readUnit(s, unit).type)).map((u) => u.unit);
      for (const u of own) use(u, 'frontier');
      frontierOwn.set(nation, own);
    }
    stage = 'capital garrison';
    // Every allied nation's capital keeps a garrison (roles.ts).
    if (st.capitalGarrison) for (let nation = 0; nation < 25; nation++) {
      if (nationStatus(s, nation) !== NationStatus.AlliedWhitestone || frontierOwn.has(nation)) continue;
      const g = capitalGarrison(s, t, nation, units.filter(({ unit }) => !used.has(unit) && nationOf(unit) === nation), this.garrisons.get(nation));
      if (!g) continue;
      this.garrisons.set(nation, g.unit);
      if (g.from[0] === g.to[0] && g.from[1] === g.to[1]) use(g.unit);
      else { take([g]); arrive(g.unit, g.to); }
    }
    // A marching nation keeps one unit at home (the weakest military one), with the strategy's
    // garrison rule.
    const homeGarrison = (nation: number) => {
      if (!st.garrison || nationStatus(s, nation) !== NationStatus.AlliedWhitestone || role(nation) !== 'march') return undefined;
      const home = units.filter(({ unit, at }) => nationOf(unit) === nation && atHome(unit, at) && !isCommander(readUnit(s, unit).type));
      return home.sort((a, b) => effectiveStrength(s, a.unit) - effectiveStrength(s, b.unit))[0];
    };
    stage = 'support: staying';
    // Units sent to support a capital stay while it is threatened (support.ts, `mobile`).
    if (st.support.mobile) for (const [unit, { nation, response }] of [...this.supporting]) {
      const cap = CAPITALS[nation]!;
      const at = atOf.get(unit);
      // (A frontier capital's supporters are judged afresh each turn, by the support step.)
      if (!at || at[0] !== cap[0] || at[1] !== cap[1] || used.has(unit) || nationStatus(s, nation) !== NationStatus.AlliedWhitestone || !capitalThreatened(map, enemies, cap, response)
        || (!!st.frontier?.holdable && frontierOwn.has(nation) && (!st.frontier.holdable.fliersOnly || isFlier(readUnit(s, unit).type) || readUnit(s, unit).type === UnitType.Wizard))) {
        this.supporting.delete(unit);
        continue;
      }
      use(unit, `support: staying (${response})`);
    }
    stage = 'ferry';
    this.ferryLog = [];
    // Shipping the island armies (ferry.ts): their free fleets carry their waiting units;
    // then any other ferries (Thorbardin's dwarves), with the fleets left. A fleet stays with
    // the ferry it has started on until that ferry has nothing left to carry.
    const ships: Intent[] = [];
    const ferries = [...(st.ferry ? [st.ferry] : []), ...(st.ferries ?? [])];
    const onMuster = (f: (typeof ferries)[number], at: [number, number]) => !!f.muster?.some((q) => q[0] === at[0] && q[1] === at[1]);
    // (Wizards are never ferried: they cross the sea on their own.)
    const strandedBy = (f: (typeof ferries)[number], unit: number, at: [number, number]) => readUnit(s, unit).type !== UnitType.Wizard
      && f.nations.includes(nationOf(unit)) && ((f.from ?? f.nations).includes(countryAt(s, at[0], at[1])) || onMuster(f, at));
    const stranded = (unit: number, at: [number, number]) => ferries.some((f) => strandedBy(f, unit, at));
    const ourFleets: number[] = [];
    for (let slot = 0; slot < SLOTS[WHITESTONE]; slot++) {
      const unit = s.peek(SL + slot + 180);
      if (unit === 255 || s.peek(UD + (slot + 180) * 4) > t.maxX) continue;
      if (readUnit(s, unit).type === UnitType.Fleet) ourFleets.push(unit);
    }
    // Fighting or ferrying (fleets.ts): decided at the start of the turn.
    // When the fleets attack, nobody ferries this turn.
    const loaded = () => this.fleetWatch.fleets().filter((f) => f.loaded).map((f) => f.at);
    let fighting = false;
    // Fleets with nothing to do (no enemy in reach, or spare) may ferry, whoever's they are
    //.
    const idleFleets = new Set<number>();
    if (st.fleets) {
      const plan = planFleets({ s, t, viewer: WHITESTONE, fleets: ourFleets.filter((f) => !used.has(f)), enemies, loaded: loaded(), params: st.fleets, beenWest: this.maelstromWest });
      if (plan.engage) {
        fighting = true;
        for (const p of plan.intents) { ships.push(p); use(p.unit, plan.purposes.get(p.unit)); }
      }
      for (const [f, why] of plan.purposes) if (IDLE.test(why)) idleFleets.add(f);
    }
    // (A marching nation's home garrison never waits for a ferry.)
    const kept = new Set(Array.from({ length: 25 }, (_, n) => homeGarrison(n)?.unit).filter((u) => u !== undefined));
    const waitingFor = ferries.map((f) => units.filter(({ unit, at }) => !used.has(unit) && !kept.has(unit) && strandedBy(f, unit, at)).map((u) => u.unit));
    const busy = ferries.map((_, i) => ({ busy: waitingFor[i]!.length > 0 || [...this.ferryFleets].some(([f, j]) => j === i && readUnit(s, f).carrying) }));
    ferries.forEach((ferry, i) => {
      const allowed = assignFerryFleets({ fleets: ourFleets, kept: this.ferryFleets, ferries: busy })[i]!;
      const fleets = fighting ? [] : allowed.filter((f) => !used.has(f) && ((ferry.fleets ?? ferry.nations).includes(readUnit(s, f).nation) || idleFleets.has(f)));
      const planned = new Set<number>();
      const waiting = waitingFor[i]!.filter((u) => !used.has(u));
      const isFleet = (p: Intent) => readUnit(s, p.unit).type === UnitType.Fleet;
      const plan = (landing: [number, number][] | undefined, unsafe?: (f: number, q: [number, number]) => boolean) => planFerry({ s, t, viewer: WHITESTONE,
        fleets, waiting, island: ferry.from ?? ferry.nations, goal: ferry.goal, landing, muster: ferry.muster, ...(unsafe ? { unsafe, landNow: true } : {}), ...(ferry.pickUp ? { pickUp: true } : {}) });
      let trips: Intent[];
      if (ferry.keepDistance !== undefined) {
        // Keeping our distance: no stop within `keepDistance` of a known
        // enemy fleet, never a turn's end carrying units; by the route landing the most.
        const theirs = enemyFleetSquares(s, enemies);
        const unsafe = (_f: number, q: [number, number]) => theirs.some((e) => Math.max(Math.abs(e[0] - q[0]), Math.abs(e[1] - q[1])) <= ferry.keepDistance!);
        const safe = (p: Intent[]) => p.filter(isFleet).every((i) => !unsafe(i.unit, intentEnd(s, i))
          && (i.kind !== 'ship' || (!unsafe(i.unit, intentEnd(s, { ...i, after: [] })) && !unsafe(i.unit, intentEnd(s, { ...i, path: [], after: [] }))
            && (i.drop.length > 0 || !i.cargo.length))));
        const plans = [ferry.landing, ...(ferry.routes ?? [])].map((l) => plan(l, unsafe));
        const chosen = chooseRoute(plans, safe);
        trips = chosen ?? plans[0]!.filter((p) => !isFleet(p));
        const stops = (i: Intent) => (i.kind === 'ship' ? `${i.before?.length ? `picks up at ${intentEnd(s, { ...i, path: [], after: [] })}, ` : ''}${i.cargo.length ? `${i.cargo.length} aboard, ` : ''}${i.drop.length ? `lands at ${intentEnd(s, { ...i, after: [] })} onto ${i.drop[0]!.at}, ` : ''}` : '') + `ends ${intentEnd(s, i)}`;
        this.ferryLog.push(`ferry ${i}: route ${chosen ? plans.indexOf(chosen) : 'none'} of ${plans.length}, enemy fleets ${theirs.join(' ') || 'none'}, fleets ${fleets.join(' ') || 'none'}, waiting ${waiting.length}`
          + plans.map((p, k) => ` | route ${k}${safe(p) ? '' : ' (unsafe)'}: ${p.filter(isFleet).map((x) => `#${x.unit} @${x.at} ${stops(x)}`).join('; ') || 'no fleet moves'}`).join(''));
      } else trips = plan(ferry.landing);
      // No ferrying where a stronger enemy fleet could come alongside next turn (fleets.ts).
      if (st.fleets && ferry.keepDistance === undefined) {
        const ends = trips.filter(isFleet).map((p) => ({ unit: p.unit, end: intentEnd(s, p) }));
        if (ends.length && !ferrySafe({ s, t, viewer: WHITESTONE, fleets: ends, enemies })) trips = trips.filter((p) => !isFleet(p));
      }
      for (const p of trips) {
        ships.push(p);
        use(p.unit);
        if (p.kind === 'ship') for (const c of p.cargo) use(c);
        if (readUnit(s, p.unit).type === UnitType.Fleet) { this.ferryFleets.set(p.unit, i); planned.add(p.unit); }
      }
      releaseIdle(this.ferryFleets, i, planned);
      // (Those waiting at a muster square stay there for the fleets.)
      if (ferry.muster) for (const u of waiting) use(u);
    });
    stage = 'navy';
    // Qualinesti's airlift (airlift.ts): the pegasi carry the elves to Lemish's forest, or
    // home when Qualinesti is threatened. Elves waiting for a pegasus stay put; those landed
    // by Lemish's capital (Lemish ours) stay out of the front, to defend it. Idle pegasi harry
    // near the landing squares when it is safe, else wait there.
    // Tired fliers rest (strategy `flierRest`): above that fatigue they stop
    // harrying and go back to their station; cut off from it, to any free fortification; else
    // to the nearest square no enemy army can reach next turn, to wait (chased there, they
    // draw armies away from the front).
    const landMap = threatMap(s, t, enemies.filter((e) => [UnitType.Infantry, UnitType.Cavalry, UnitType.Draconian].includes(e.type ?? UnitType.Infantry)), WHITESTONE);
    const tired = (u: number) => st.flierRest !== undefined && readUnit(s, u).fatigue > st.flierRest;
    const rest = (u: number, station: [number, number][]) => {
      stage = 'fliers: resting';
      const at = atOf.get(u)!;
      if (station.some((q) => q[0] === at[0] && q[1] === at[1])) { use(u); return; }
      const r = reach(s, t, moverOf(s, u), at[0], at[1], readUnit(s, u).op);
      const d = (q: [number, number]) => Math.max(Math.abs(q[0] - at[0]), Math.abs(q[1] - at[1]));
      const free = (q: [number, number]) => r.canEnd(q[0], q[1]) && roomFor(u)(q[0], q[1]) && !unitsInSquare(s, t, q[0], q[1]).some((e) => e.side !== WHITESTONE);
      let to: [number, number] | undefined = station.find(free);
      if (!to) {
        const forts: [number, number][] = [];
        for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) if (isFort(terrainAt(s, x, y)) && free([x, y])) forts.push([x, y]);
        to = forts.sort((a, b) => d(a) - d(b))[0];
      }
      if (!to && landMap.attackers(at[0], at[1]).length) {
        const quiet: [number, number][] = [];
        for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) if (free([x, y]) && !landMap.attackers(x, y).length) quiet.push([x, y]);
        const near = (q: [number, number]) => Math.min(...station.map((h) => Math.max(Math.abs(q[0] - h[0]), Math.abs(q[1] - h[1]))));
        to = quiet.sort((a, b) => near(a) - near(b))[0];
      }
      if (to) { take([{ unit: u, from: at, to }]); arrive(u, to); } else use(u);
    };
    stage = 'airlift';
    const airliftKeep = new Set<number>();
    const lift = st.airlift;
    if (lift && nationStatus(s, lift.nation) === NationStatus.AlliedWhitestone) {
      const theirs = units.filter(({ unit }) => !used.has(unit) && nationOf(unit) === lift.nation);
      const pegasi = theirs.filter(({ unit }) => readUnit(s, unit).type === UnitType.Pegasus).map((u) => u.unit);
      const elves = theirs.filter(({ unit }) => isBig(readUnit(s, unit).type)).map((u) => u.unit);
      // The capital keeps enough elves to hold at least half the armies that could reach it
      // within two turns (the capital's defence makes up the rest), its garrison first,
      // then the strongest; pegasi never count. The rest fly out; when even all those at home
      // fall short, the strongest of those away are brought home until they don't.
      const threat = capitalThreat(s, t, WHITESTONE, lift.home, enemies);
      const home = (u: number) => countryAt(s, ...atOf.get(u)!) === lift.nation;
      const byStrength = (a: number, b: number) => effectiveStrength(s, b) - effectiveStrength(s, a);
      // (The garrison is already placed: it counts first.)
      let defence = units.filter(({ unit, at }) => used.has(unit) && purpose.get(unit) === 'capital garrison' && at[0] === lift.home[0] && at[1] === lift.home[1])
        .reduce((a, { unit }) => a + effectiveStrength(s, unit), 0);
      const outward: number[] = [];
      for (const u of elves.filter(home).sort(byStrength)) {
        if (defence * 2 < threat) { defence += effectiveStrength(s, u); airliftKeep.add(u); }
        else outward.push(u);
      }
      const turn = s.peek(TU);
      this.capitalShort.set(turn, defence * 2 < threat);
      const homeward = elvesToRecall({ away: elves.filter((u) => !home(u)).map((unit) => ({ unit, strength: effectiveStrength(s, unit) })), defence, threat, shortLastTurn: (this.capitalShort.get(turn - 1) ?? false) && defence * 2 < threat });
      for (const u of pegasi) airliftKeep.add(u);
      if (!st.leaders) for (const { unit } of theirs) if (readUnit(s, unit).type === UnitType.Leader) airliftKeep.add(unit);
      const goal = airliftTargets(s, t, lift, homeward.length > 0);
      if (goal) {
        const plan = planAirlift({ s, t, viewer: WHITESTONE, params: lift, pegasi, outward, homeward });
        for (const p of plan) {
          ships.push(p);
          use(p.unit, 'airlift: flying');
          if (p.kind === 'ship') for (const c of p.cargo) use(c, 'airlift: carried');
        }
        for (const u of elves) {
          if (used.has(u)) continue;
          if (outward.includes(u) || homeward.includes(u)) use(u, 'airlift: waiting');
          else if (!home(u) && nationStatus(s, lift.pivot) % 2 === 1 && lift.ours.some(([x, y]) => Math.max(Math.abs(x - atOf.get(u)![0]), Math.abs(y - atOf.get(u)![1])) <= 1)) airliftKeep.add(u);
        }
        // Idle pegasi: harry near the landing squares when safe, else wait there; bringing the
        // elves home, they stay home.
        if (!goal.home) for (const u of pegasi) if (!used.has(u) && tired(u)) rest(u, goal.squares);
        const idle = pegasi.filter((u) => !used.has(u));
        if (goal.home) for (const u of idle) use(u, 'airlift: home');
        if (idle.length && !goal.home) {
          stage = 'airlift: pegasi harrying';
          for (const h of planHarry({ s, t, viewer: WHITESTONE, tunnelRule: st.tunnelRule, units: idle, enemies, havens: goal.squares, ownBaseOp, rnd, params: st.harry })) {
            if (h.attackers.some((m) => used.has(m.unit))) continue;
            take(h.attackers);
            for (const m of h.attackers) attacks.push({ kind: 'attack', unit: m.unit, at: m.to, target: h.target });
          }
          stage = 'airlift: pegasi on station';
          for (const u of idle) {
            if (used.has(u)) continue;
            const at = atOf.get(u)!;
            if (goal.squares.some((q) => Math.max(Math.abs(q[0] - at[0]), Math.abs(q[1] - at[1])) <= 1)) { use(u); continue; }
            const r = reach(s, t, moverOf(s, u), at[0], at[1], readUnit(s, u).op);
            const to = goal.squares.find((q) => r.canEnd(q[0], q[1]));
            if (to) take([{ unit: u, from: at, to }]);
            else use(u);
          }
        }
      }
    }
    // The fleets left (fleets.ts): together, or out of the way.
    if (st.fleets) {
      stage = 'fleets';
      const fleets: number[] = [];
      for (let slot = 0; slot < SLOTS[WHITESTONE]; slot++) {
        const unit = s.peek(SL + slot + 180);
        if (unit === 255 || s.peek(UD + (slot + 180) * 4) > t.maxX || used.has(unit)) continue;
        if (readUnit(s, unit).type === UnitType.Fleet) fleets.push(unit);
      }
      const planned = (q: [number, number]) => ships.filter((i) => { const e = intentEnd(s, i); return e[0] === q[0] && e[1] === q[1]; }).length;
      const plan = planFleets({ s, t, viewer: WHITESTONE, fleets, enemies, loaded: loaded(), params: st.fleets, beenWest: this.maelstromWest, planned });
      for (const p of plan.intents) { ships.push(p); use(p.unit, plan.purposes.get(p.unit)); }
    } else if (st.navy) {
      // The navy (navy.ts): the fleets left hold the gates and catch loaded transports.
      const fleets: number[] = [];
      for (let slot = 0; slot < SLOTS[WHITESTONE]; slot++) {
        const unit = s.peek(SL + slot + 180);
        if (unit === 255 || s.peek(UD + (slot + 180) * 4) > t.maxX || used.has(unit)) continue;
        if (readUnit(s, unit).type === UnitType.Fleet) fleets.push(unit);
      }
      for (const p of planNavy({ s, t, viewer: WHITESTONE, fleets, watch: this.fleetWatch, enemies, params: st.navy })) {
        ships.push(p);
        use(p.unit);
      }
    }
    // The fronts (front.ts): each set's nations hold the line they can, judged by their
    // strength there after the fatigue of getting there (fatigue.ts).
    const held: number[] = [];
    const nearEnemy = (x: number, y: number) => map.strength(x, y) > 0;
    const chosen: { fronts: Fronts; line: Line; pool: number[] }[] = [];
    this.heldLines = chosen; // (filled below: the lines held this turn, for deploying new allies)
    for (const fronts of this.fronts) {
      // (With `leaders`, the leaders have their own step: leaders.ts.)
      const pool = frontPool(fronts.set, units.filter(({ unit, at }) => !used.has(unit) && !stranded(unit, at) && !airliftKeep.has(unit) && !(st.leaders && readUnit(s, unit).type === UnitType.Leader)).map(({ unit, at }) => ({ unit, nation: nationOf(unit), atHome: atHome(unit, at) })),
        { recall: st.frontRecall || st.holdBesiegedCapitals, homeThreatened: st.frontRecall ? homeThreat : (n) => capitalBesieged(n, enemies) });
      if (!pool.length) { held.push(-1); continue; }
      const military = pool.filter((u) => !isCommander(readUnit(s, u).type));
      const strengthAt = (line: Line) => military.reduce((a, u) => {
        const at = atOf.get(u)!;
        const squares = [...line.strong, ...line.screens];
        const d = (q: [number, number]) => Math.max(Math.abs(q[0] - at[0]), Math.abs(q[1] - at[1]));
        const to = squares.sort((p, q) => d(p) - d(q))[0];
        const e = effectiveStrength(s, u);
        if (!to) return a + e;
        return a + e - priceInStrength(e, movePrice(s, t, u, at, to, d(to), d(to), nearEnemy(...to) || nearEnemy(...at)));
      }, 0);
      const { line, index } = fronts.choose(s, t, enemies, strengthAt);
      held.push(index);
      if (index >= 0) chosen.push({ fronts, line, pool });
    }
    stage = 'support a capital';
    // Threatened capitals that matter get support (support.ts), but for those a line holds
    // as a strong point (its manning fills them).
    const onLines = (n: number) => chosen.some(({ line }) => line.strong.some(([x, y]) => x === CAPITALS[n]![0] && y === CAPITALS[n]![1]));
    const helpers = units.filter(({ unit }) => !used.has(unit));
    const lost = new Set<number>(); // (frontier capitals that can't be held: support.ts)
    const giveUp = (nation: number, ratio: number) => {
      const hold = st.frontier!.holdable!, turn = s.peek(TU), was = this.frontierLow.get(nation);
      const streak = was?.turn === turn ? was.streak : ratio < hold.ratio ? (was?.turn === turn - 1 ? was.streak : 0) + 1 : 0;
      this.frontierLow.set(nation, { turn, streak });
      return streak >= hold.turns;
    };
    const supported = [...st.support.nations.filter((n) => !onLines(n) || frontierOwn.has(n)), ...[...frontierOwn.keys()].filter((n) => !st.support.nations.includes(n))];
    for (const m of supportCapitals({ s, t, viewer: WHITESTONE, nations: supported, units: helpers, map, ratio: st.support.ratio,
      ...(st.support.mobile ? { mobile: { enemies } } : {}), ...(frontierOwn.size ? { holders: (n: number) => frontierOwn.get(n), ...(st.frontier?.holdable ? { lost, giveUp, giveUpFliersOnly: !!st.frontier.holdable.fliersOnly } : {}) } : {}) })) {
      stage = st.support.mobile ? `support: ${m.response}` : 'support a capital';
      take([m]);
      arrive(m.unit, m.to);
      const nation = CAPITALS.findIndex((c) => c[0] === m.to[0] && c[1] === m.to[1]);
      if (nation >= 0) this.supporting.set(m.unit, { nation, response: m.response });
    }
    // The frontier nations' units hold their capital, the strongest first, in the room the
    // supporters leave; the rest the squares next to it (the best ground, the least threat);
    // any that can't get there go as near as they can. Those leaving the capital move first.
    for (const [nation, own] of frontierOwn) {
      const cap = CAPITALS[nation]!;
      const isCap = (q: [number, number]) => q[0] === cap[0] && q[1] === cap[1];
      const bigOf = (u: number) => isBig(readUnit(s, u).type);
      const moving = new Set(moves.map((m) => m.unit));
      let taken = units.filter(({ unit, at }) => isCap(at) && used.has(unit) && !own.includes(unit) && !moving.has(unit) && bigOf(unit)).length
        + moves.filter((m) => isCap(m.to) && bigOf(m.unit)).length;
      const around: [number, number][] = [];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const x = cap[0] + dx, y = cap[1] + dy;
        if ((dx || dy) && x >= 0 && y >= 0 && x <= t.maxX && y <= t.maxY) around.push([x, y]);
      }
      const ground = (q: [number, number]) => [Number(countryAt(s, q[0], q[1]) !== nation), -terrainBonus(terrainAt(s, q[0], q[1])), map.strength(q[0], q[1])];
      const better = (a: number[], b: number[]) => a[0]! - b[0]! || a[1]! - b[1]! || a[2]! - b[2]!;
      const place = (unit: number, from: [number, number], to: [number, number], why: string) => {
        purpose.set(unit, why);
        if (from[0] === to[0] && from[1] === to[1]) return;
        const m = { unit, from, to };
        if (isCap(from)) moves.unshift(m); else moves.push(m);
        arrive(unit, to);
      };
      for (const unit of [...own].sort((a, b) => effectiveStrength(s, b) - effectiveStrength(s, a))) {
        const at = atOf.get(unit)!;
        const r = reach(s, t, moverOf(s, unit), at[0], at[1], readUnit(s, unit).op);
        const can = (q: [number, number]) => (q[0] === at[0] && q[1] === at[1]) || r.canEnd(q[0], q[1]);
        if (taken < bigLimit(s, cap[0], cap[1]) && can(cap)) { taken++; place(unit, at, cap, 'frontier: holding the capital'); continue; }
        const next = around.filter((q) => can(q) && (q[0] === at[0] && q[1] === at[1] || roomFor(unit)(q[0], q[1]))).sort((a, b) => better(ground(a), ground(b)))[0];
        if (next) { place(unit, at, next, 'frontier: next to the capital'); continue; }
        // As near as it can get (its own country first).
        let best: { q: [number, number]; key: number[] } | undefined;
        for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) {
          if (!can([x, y]) || !roomFor(unit)(x, y)) continue;
          const key = [Math.max(Math.abs(x - cap[0]), Math.abs(y - cap[1])), Number(countryAt(s, x, y) !== nation), -terrainBonus(terrainAt(s, x, y))];
          if (!best || better(key, best.key) < 0) best = { q: [x, y], key };
        }
        place(unit, at, best?.q ?? at, 'frontier: towards the capital');
      }
    }
    stage = 'front line';
    // Manning each line; sallies from its strong points (sally.ts) on enemies next to them;
    // and counterattacks on enemies near the line from its reserve and from the units its
    // strong points can spare (those beyond what holds each against its threat).
    const plannedMove = () => new Set(moves.map((m) => m.unit));
    // How far each square is from the nearest known enemy (for "further from the enemy").
    const awayGrid = new Int16Array((t.maxX + 1) * (t.maxY + 1)).fill(99);
    if (st.reserves) for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) {
      for (const e of enemies) awayGrid[y * (t.maxX + 1) + x] = Math.min(awayGrid[y * (t.maxX + 1) + x]!, Math.max(Math.abs(e.x - x), Math.abs(e.y - y)));
    }
    const away = (x: number, y: number) => awayGrid[y * (t.maxX + 1) + x]!;
    const counters: { target: [number, number]; from: [number, number][] }[] = [];
    for (const { fronts, line, pool } of chosen) {
      // Units outside the pool holding a recovery structure without moving (garrisons, units
      // digging in; never a doomed defence) may give it up to a tired unit from the line.
      const moving = plannedMove();
      const relief = st.reserves ? units.filter(({ unit }) => used.has(unit) && !moving.has(unit) && !pool.includes(unit)
        && !(purpose.get(unit) ?? '').startsWith('doomed') && isBig(readUnit(s, unit).type)).map((u) => u.unit) : undefined;
      const plan = manLine({ s, t, viewer: WHITESTONE, line, units: pool.filter((u) => !used.has(u)), near: nearEnemy, upgrade: st.upgrade,
        ...(st.behindZoc ? { behind: fronts.behindLine(s, t, line) } : {}),
        ...(st.reserves ? { reserve: { gap: (extra: [number, number][]) => fronts.gap(s, t, line, extra), threat: map.strength.bind(map), relief, away,
          ...(st.reservesPerSquare ? { perSquare: st.reservesPerSquare } : {}), ...(st.reservesBehind ? { behindOnly: true } : {}) } } : {}) });
      for (const u of plan.surplus) surplusUnits.add(u);
      for (const m of plan.relieve) { moves.push(m); arrive(m.unit, m.to); purpose.set(m.unit, 'front: relieved (left its fort to a tired unit)'); }
      const resting = new Set(plan.resting);
      const rearOf = new Set(plan.rear);
      const staying = new Set(plan.stay);
      const sallied = new Set<number>();
      if (st.sally) {
        for (const sally of planSally({ s, t, viewer: WHITESTONE, tunnelRule: st.tunnelRule, points: line.strong, enemies, map, rnd, params: st.sally })) {
          const who = sally.attackers.filter((m) => staying.has(m.unit));
          if (!who.length) continue;
          this.attackOrders.set(`${sally.target}`, sally.order);
          for (const m of who) { sallied.add(m.unit); attacks.push({ kind: 'attack', unit: m.unit, at: m.from, target: sally.target }); }
        }
      }
      const spare: number[] = [];
      if (st.counterFromStrong) for (const sq of line.strong) {
        const here = plan.stay.filter((u) => { const a = atOf.get(u)!; return a[0] === sq[0] && a[1] === sq[1] && !sallied.has(u) && !isCommander(readUnit(s, u).type); })
          .sort((a, b) => effectiveStrength(s, b) - effectiveStrength(s, a));
        const bonus = (100 + terrainBonus(terrainAt(s, sq[0], sq[1]))) / 100;
        let kept = 0;
        for (const u of here) {
          if (kept * bonus >= map.strength(sq[0], sq[1]) && kept > 0) spare.push(u);
          else kept += effectiveStrength(s, u);
        }
      }
      const near2 = (e: { x: number; y: number }) => [...line.strong, ...line.screens].some(([x, y]) => Math.max(Math.abs(x - e.x), Math.abs(y - e.y)) <= 2);
      const targets = [...new Map(enemies.filter(near2).map((e) => [`${e.x},${e.y}`, [e.x, e.y] as [number, number]])).values()]
        .filter((q) => !this.attackOrders.has(`${q}`));
      const counterUnits = [...plan.reserve, ...spare];
      const counter = targets.length && counterUnits.length
        ? planHarry({ s, t, viewer: WHITESTONE, tunnelRule: st.tunnelRule, units: counterUnits, enemies, havens: line.strong.length ? line.strong : line.screens, targets, ownBaseOp, rnd, params: st.counter })
        : [];
      const reserves = new Set(plan.reserve);
      stage = 'front: counterattack';
      const good = (h: (typeof counter)[number]) => !st.reserves
        || (h.odds >= st.reserves.counter.minOdds && h.enemyLoss >= st.reserves.counter.minLoss && h.enemyLoss >= st.reserves.counter.minTrade * Math.max(1, h.ownLoss));
      for (const h of counter) {
        if (h.attackers.some((m) => used.has(m.unit)) || !good(h)) continue;
        take(h.attackers);
        for (const m of h.attackers) { arrive(m.unit, m.to); attacks.push({ kind: 'attack', unit: m.unit, at: m.to, target: h.target }); }
        counters.push({ target: h.target, from: [...new Map(h.attackers.map((m) => [`${m.to}`, m.to])).values()] });
      }
      for (const m of plan.moves) if (!used.has(m.unit)) {
        stage = resting.has(m.unit) ? 'front: resting' : rearOf.has(m.unit) ? 'front: rear reserve moving' : reserves.has(m.unit) ? 'front: reserve moving up' : 'front: to the line';
        take([m]); arrive(m.unit, m.to);
      }
      for (const u of plan.stay) use(u, rearOf.has(u) ? 'front: rear reserve waiting' : reserves.has(u) ? 'front: reserve waiting' : sallied.has(u) ? 'front: sally' : 'front: holding the line');
      stage = 'front line';
    }
    stage = 'wizard to the front';
    // Wizards to the front (front.ts), those not already planned.
    if (st.wizardsToFront && chosen.length) {
      const wizards = units.filter(({ unit }) => !used.has(unit) && readUnit(s, unit).type === UnitType.Wizard).map((u) => u.unit);
      const givenUp = (q: [number, number]) => !!st.frontier?.holdable?.fliersOnly && [...lost].some((n) => CAPITALS[n]![0] === q[0] && CAPITALS[n]![1] === q[1]);
      for (const m of placeWizards({ s, t, viewer: WHITESTONE, wizards, points: chosen.flatMap((c) => c.line.strong).filter((q) => !givenUp(q)), map })) take([m]);
      for (const w of wizards) use(w);
    }
    // Our leaders (leaders.ts, strategy `leaders`): with the counterattacks, then at most two
    // on each manned square of the lines held, never alone, rotated when tired.
    if (st.leaders) {
      stage = 'leaders';
      const ls = units.filter(({ unit }) => !used.has(unit) && readUnit(s, unit).type === UnitType.Leader).map((u) => u.unit);
      const lineSq = chosen.flatMap(({ line }) => [
        ...line.strong.map((q) => ({ q, strong: 0 })), ...(line.hold ?? []).map((q) => ({ q, strong: 1 })), ...line.screens.map((q) => ({ q, strong: 1 }))]);
      const squares = [...new Map(lineSq.map((x) => [`${x.q}`, x])).values()]
        .sort((a, b) => a.strong - b.strong || map.strength(b.q[0], b.q[1]) - map.strength(a.q[0], a.q[1]))
        .map((x) => ({ q: x.q, threat: map.strength(x.q[0], x.q[1]) }));
      // Where our big units end this turn.
      const troopSquares = new Set<string>();
      const movedTo = new Map(moves.map((m) => [m.unit, m.to]));
      for (const { unit, at } of units) if (isBig(readUnit(s, unit).type)) troopSquares.add(`${movedTo.get(unit) ?? at}`);
      const plan = planLeaders({ s, t, viewer: WHITESTONE, leaders: ls, squares, counters, rest: st.leaders.rest,
        anyLeader: st.leaders.anyLeader, waitNearLine: st.leaders.waitNearLine, waitInForts: st.leaders.waitInForts,
        troopsAt: (q) => troopSquares.has(`${q}`),
        room: (u, q, all) => {
          const p = planned.get(`${q}`) ?? { big: 0, fliers: 0, all: 0 };
          return hasRoom(s, t, WHITESTONE, UnitType.Leader, q, { big: p.big, fliers: p.fliers, all: p.all + all }, u);
        } });
      for (const m of plan.moves) { stage = plan.purposes.get(m.unit) ?? 'leader'; take([m]); arrive(m.unit, m.to); }
      for (const a of plan.attacks) attacks.push({ kind: 'attack', unit: a.unit, at: a.at, target: a.target });
      for (const u of ls) if (!used.has(u)) use(u, plan.purposes.get(u) ?? 'leader');
    }
    // Our dragons to their stations (dragons.ts, strategy `dragons`): those support and the
    // fronts haven't taken.
    if (st.dragons) {
      const ds = units.filter(({ unit }) => !used.has(unit) && readUnit(s, unit).type === UnitType.Dragon).map((u) => u.unit);
      const plan = planDragons({ s, t, viewer: WHITESTONE, dragons: ds, params: st.dragons, lost, room: (u, q, fliers) => {
        const p = planned.get(`${q}`) ?? { big: 0, fliers: 0, all: 0 };
        return hasRoom(s, t, WHITESTONE, UnitType.Dragon, q, { big: p.big, fliers: p.fliers + fliers, all: p.all + fliers }, u);
      } });
      for (const m of plan.moves) { stage = plan.purposes.get(m.unit) ?? 'dragon'; take([m]); arrive(m.unit, m.to); }
      for (const u of ds) if (!used.has(u)) use(u, plan.purposes.get(u) ?? 'dragon');
    }
    // Fliers harrying from their station (strategy `flierHarry`): Zhakar's
    // griffons go for what they can reach in a turn's flight from their mountains, under the
    // flier rules (harry.ts), and go back there; those with nothing to do stay there.
    for (const fh of st.flierHarry ?? []) {
      if (nationStatus(s, fh.nation) !== NationStatus.AlliedWhitestone) continue;
      const isFlier = (u: number) => [UnitType.Griffon, UnitType.Pegasus].includes(readUnit(s, u).type);
      const fliers = units.filter(({ unit }) => !used.has(unit) && nationOf(unit) === fh.nation && isFlier(unit)).map((u) => u.unit);
      for (const u of fliers) if (tired(u)) rest(u, fh.havens);
      if (!fliers.some((u) => !used.has(u))) continue;
      stage = 'fliers: harrying';
      const flights = fh.havens.map((h) => reach(s, t, moverOf(s, fliers[0]!), h[0], h[1], ownBaseOp(fliers[0]!)));
      const inFlight = (q: [number, number]) => flights.some((r) => [-1, 0, 1].some((dy) => [-1, 0, 1].some((dx) => (dx || dy) && r.canEnd(q[0] + dx, q[1] + dy))));
      const targets = [...new Map(enemies.map((e) => [`${e.x},${e.y}`, [e.x, e.y] as [number, number]])).values()].filter(inFlight);
      // A lone army unit in flight is looked at with RECON (once a square a turn):
      // its troops as recon shows them, not a typical stack's.
      const army = (e: (typeof enemies)[number]) => [UnitType.Infantry, UnitType.Cavalry, UnitType.Draconian].includes(e.type ?? UnitType.Infantry);
      const seen = enemies.map((e) => {
        const there = enemies.filter((o) => o.x === e.x && o.y === e.y);
        if (there.length !== 1 || !army(e) || !inFlight([e.x, e.y])) return e;
        const troops = reconTroops(s, t, WHITESTONE, e.x, e.y, s.peek(TU), RECON_SEED);
        return troops === undefined ? e : { ...e, strength: troops * 3 };
      });
      for (const h of planHarry({ s, t, viewer: WHITESTONE, tunnelRule: st.tunnelRule, units: fliers.filter((u) => !used.has(u)), enemies: seen, havens: fh.havens, targets, ownBaseOp, rnd, params: st.harry })) {
        if (h.attackers.some((m) => used.has(m.unit))) continue;
        take(h.attackers);
        for (const m of h.attackers) { arrive(m.unit, m.to); attacks.push({ kind: 'attack', unit: m.unit, at: m.to, target: h.target }); }
      }
      stage = 'fliers: on station';
      for (const u of fliers) {
        if (used.has(u)) continue;
        const at = atOf.get(u)!;
        if (fh.havens.some((q) => q[0] === at[0] && q[1] === at[1])) { use(u); continue; }
        const r = reach(s, t, moverOf(s, u), at[0], at[1], readUnit(s, u).op);
        const to = fh.havens.find((q) => r.canEnd(q[0], q[1]) && roomFor(u)(q[0], q[1]));
        if (to) { take([{ unit: u, from: at, to }]); arrive(u, to); }
      }
    }
    // Mountain harrying (strategy `mountainHarry`, mountain-harry.ts): the
    // strongest of a nation's dwarves (its capital's garrison stays) attack from their mountain
    // stations what passes beside them, the rest wait there.
    const mh = st.mountainHarry;
    if (mh) {
      const dwarves = units.filter(({ unit }) => !used.has(unit) && mh.nations.includes(nationOf(unit))
        && nationStatus(s, nationOf(unit)) === NationStatus.AlliedWhitestone && readUnit(s, unit).type === UnitType.Infantry)
        .map((u) => u.unit).sort((a, b) => effectiveStrength(s, b) - effectiveStrength(s, a)).slice(0, mh.count);
      const plan = planMountainHarry({ s, t, viewer: WHITESTONE, tunnelRule: st.tunnelRule, units: dwarves, enemies, ownBaseOp, rnd, params: { harry: st.harry, ...mh },
        planned: (q) => planned.get(`${q}`) });
      stage = 'mountain harry: attacking';
      for (const h of plan.harries) {
        take(h.attackers);
        for (const m of h.attackers) { arrive(m.unit, m.to); attacks.push({ kind: 'attack', unit: m.unit, at: m.to, target: h.target }); }
        this.mountainAttacks.push({ turn: s.peek(TU), at: `${h.target}` });
      }
      stage = 'mountain harry: on station';
      for (const m of plan.moves) { take([m]); arrive(m.unit, m.to); }
      for (const u of plan.stay) use(u);
    }
    for (const { unit, at } of units) {
      const r = role(nationOf(unit));
      stage = r !== 'march' ? `dig in (${r})` : !this.marching ? 'dig in (not marching yet)' : 'dig in (home threatened)';
      if (r !== 'march' || !this.marching || (st.recallWhenThreatened && atHome(unit, at) && homeThreat(nationOf(unit)))) digIn(unit, at);
    }
    stage = 'home garrison';
    for (let nation = 0; nation < 25; nation++) {
      const keep = homeGarrison(nation);
      if (keep && !used.has(keep.unit)) digIn(keep.unit, keep.at);
    }

    stage = 'forward base';
    // At the base (or near it): withdraw, hold or fall back, rotate.
    const near = (at: [number, number]) => Math.max(Math.abs(at[0] - BASE_CITY[0]), Math.abs(at[1] - BASE_CITY[1])) <= 6;
    const forward = units.filter(({ unit, at }) => near(at) && !used.has(unit));
    take(planWithdrawal({ s, t, viewer: WHITESTONE, units: forward.map((u) => u.unit), enemies, havens, ownBaseOp, rnd }));
    const baseSquares = havens.filter(([x, y]) => units.some(({ at }) => at[0] === x && at[1] === y));
    if (baseSquares.length) {
      const a = assessBase({ s, t, viewer: WHITESTONE, squares: baseSquares, enemies, ownBaseOp: () => 4, rnd });
      if (!a.hold && a.fallBackTo) {
        for (const { unit, at } of units) {
          if (used.has(unit) || !baseSquares.some(([x, y]) => x === at[0] && y === at[1])) continue;
          take([{ unit, from: at, to: a.fallBackTo }]);
        }
      }
    }
    const front = [...new Set(forward.filter(({ at }) => !havens.some(([x, y]) => x === at[0] && y === at[1])).map(({ at }) => `${at}`))]
      .map((k) => k.split(',').map(Number) as [number, number]);
    take(planRotation({ s, t, viewer: WHITESTONE, front, rest: havens }).filter((m) => !used.has(m.unit)));

    stage = 'harry';
    // Neraka's tower, then harrying, with the units still free near the base.
    // (With `harryTypes`, only those types harry and skirmish: griffons only
    // until offence is looked at.)
    const mayHarry = (unit: number) => !st.harryTypes || st.harryTypes.includes(readUnit(s, unit).type);
    const free = () => units.filter(({ unit, at }) => !used.has(unit) && near(at) && mayHarry(unit)).map((u) => u.unit);
    const tower = planTower({ s, t, viewer: WHITESTONE, tunnelRule: st.tunnelRule, units: free(), enemies, havens, ownBaseOp, rnd });
    if (tower?.kind === 'occupy') take(tower.moves);
    const harries = [...(tower?.kind === 'attack' ? [tower.plan] : []),
      ...planHarry({ s, t, viewer: WHITESTONE, tunnelRule: st.tunnelRule, units: free(), enemies, havens, ownBaseOp, rnd, params: st.harry })];
    for (const h of harries) {
      if (h.attackers.some((m) => used.has(m.unit))) continue;
      take(h.attackers);
      for (const m of h.attackers) attacks.push({ kind: 'attack', unit: m.unit, at: m.to, target: h.target });
    }

    stage = 'skirmish';
    // Skirmishes: low-quality marchers away from the base attack under LIGHT orders, at
    // even odds or better, where they can get away to a fort.
    const forts: [number, number][] = [...havens];
    for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) {
      const c = countryAt(s, x, y);
      if (c < 25 && nationStatus(s, c) === NationStatus.AlliedWhitestone && terrainBonus(terrainAt(s, x, y)) >= 150) forts.push([x, y]);
    }
    const green = units.filter(({ unit, at }) => !used.has(unit) && !near(at) && mayHarry(unit) && readUnit(s, unit).quality <= st.skirmishQuality
      && !isCommander(readUnit(s, unit).type));
    const within = (a: [number, number], b: [number, number], d: number) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])) <= d;
    const targets = [...new Map(enemies.filter((e) => green.some(({ at }) => within(at, [e.x, e.y], 6))).map((e) => [`${e.x},${e.y}`, [e.x, e.y] as [number, number]])).values()];
    if (green.length && targets.length) {
      const skirmish = planHarry({ s, t, viewer: WHITESTONE, tunnelRule: st.tunnelRule, units: green.map((u) => u.unit), enemies, havens: forts, targets, ownBaseOp, rnd,
        params: st.skirmish });
      for (const h of skirmish) {
        if (h.attackers.some((m) => used.has(m.unit))) continue;
        take(h.attackers);
        this.attackOrders.set(`${h.target}`, 1);
        for (const m of h.attackers) attacks.push({ kind: 'attack', unit: m.unit, at: m.to, target: h.target });
      }
    }

    // Everyone else marches east to the base, as far as it can this turn; never into the
    // open where a marching army could fall on it, and if it stands in such a place with
    // nowhere safer ahead, it digs in at the best ground it can reach.
    for (const { unit, at } of units) {
      if (used.has(unit)) continue;
      let to = this.marchTo(s, t, unit, at, map.strength.bind(map));
      stage = 'march';
      if (!to && st.digIn && map.strength(...at) > effectiveStrength(s, unit) && !isFortified(terrainAt(s, at[0], at[1]))) {
        to = defensivePosition(s, t, unit, at, map, roomFor(unit));
        stage = 'dig in (march blocked)';
      }
      if (to) take([{ unit, from: at, to }]);
      else purpose.set(unit, surplusUnits.has(unit) ? 'idle: surplus, nowhere to march' : 'idle: nowhere to march');
    }
    // The wizards' stations: a defendable capital (an ally's, not a doomed nation's) where our
    // troops end the turn, one in each the enemy could attack next turn.
    if (wizards.length) {
      const movedTo = new Map(moves.map((m) => [m.unit, m.to]));
      const troops = new Map<string, [number, number]>();
      for (const { unit, at } of units) if (isBig(readUnit(s, unit).type)) { const q = movedTo.get(unit) ?? at; troops.set(`${q}`, q); }
      const capitals: [number, number][] = [];
      for (let nation = 0; nation < 25; nation++) {
        if (nationStatus(s, nation) === NationStatus.AlliedWhitestone && CAPITALS[nation] && !st.doomed.some((d) => d.nation === nation) && !lost.has(nation)) capitals.push(CAPITALS[nation]!);
      }
      const plan = planWizardStations({ s, t, viewer: WHITESTONE, wizards, capitals, threat: (q) => map.strength(q[0], q[1]),
        troopsAt: (q) => troops.has(`${q}`), troops: [...troops.values()], room: (u, q) => roomFor(u)(q[0], q[1]) });
      for (const m of plan.moves) { moves.push(m); arrive(m.unit, m.to); }
      for (const [u, why] of plan.purposes) purpose.set(u, why);
    }
    // Training (training.ts, strategy `training`), once every unit's move is planned: low-quality
    // infantry and cavalry ending next to the enemy, fresh, attack under LIGHT orders.
    this.training = [];
    if (st.training) {
      const finalAt = new Map(moves.map((m) => [m.unit, m.to]));
      const attacking = new Set(attacks.map((a) => a.unit));
      const shipped = new Set(ships.flatMap((i) => (i.kind === 'ship' ? i.cargo : [])));
      const doomed = (u: number) => st.doomed.some((d) => d.nation === nationOf(u)) || (purpose.get(u) ?? '').startsWith('doomed');
      this.training = planTraining({ s, tunnelRule: st.tunnelRule, finals: units.map(({ unit, at }) => ({ unit, at: finalAt.get(unit) ?? at })), enemies,
        excluded: (u) => attacking.has(u) || shipped.has(u) || doomed(u),
        attacked: new Set(attacks.map((a) => (a.kind === 'attack' ? `${a.target}` : ''))), params: st.training });
      for (const a of this.training) {
        this.attackOrders.set(`${a.target}`, 1);
        attacks.push({ kind: 'attack', unit: a.unit, at: a.at, target: a.target });
        purpose.set(a.unit, `${purpose.get(a.unit) ?? 'idle'}; training`);
      }
    }
    // The items (items.ts, strategy `items`), once every unit's move is planned: to eligible
    // holders where they end the turn, handed over directly or by one wizard, which then goes
    // to its station.
    let itemIntents: Intent[] = [];
    if (st.wizards || st.items) {
      const finalAt = new Map(moves.map((m) => [m.unit, m.to]));
      const finals = units.map(({ unit, at }) => ({ unit, at: finalAt.get(unit) ?? at }));
      const where = new Map(finals.map((f) => [f.unit, f.at]));
      const transfers: Transfer[] = (this.opts.itemRequests?.(s) ?? []).filter((r) => where.has(r.from) && where.has(r.to))
        .map((r) => ({ from: r.from, fromAt: where.get(r.from)!, to: r.to, toAt: where.get(r.to)! }));
      if (st.items) {
        const shipped = new Set(ships.flatMap((i) => (i.kind === 'ship' ? i.cargo : [])));
        const survey = { s, t, viewer: WHITESTONE, finals, enemies, shipped,
          recon: (x: number, y: number) => reconTroops(s, t, WHITESTONE, x, y, s.peek(TU), RECON_SEED),
          doomed: (n: number) => st.doomed.some((d) => d.nation === n), capital: (n: number) => CAPITALS[n], level: s.peek(UN + 22), turn: s.peek(TU), roll: st.itemsRoll };
        const holders = eligibleHolders(survey);
        const items = finals.filter((f) => itemKind(readUnit(s, f.unit).item) !== undefined && !shipped.has(f.unit));
        transfers.push(...allocateItems(s, items, holders, st.items === 'keep' ? itemSpots(survey, items.map((i) => i.unit)) : undefined));
      }
      // One wizard does them all: one not holding a threatened capital if it can, the nearest.
      const first = transfers[0]?.fromAt;
      const dist = (a: [number, number], b: [number, number]) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
      const onDuty = (u: number) => Number(purpose.get(u) === 'wizard: a threatened capital');
      const w = [...wizards].sort((a, b) => onDuty(a.unit) - onDuty(b.unit) || (first ? dist(a.at, first) - dist(b.at, first) : 0))[0];
      if (transfers.length) {
        const round = planItemRound({ s, t, viewer: WHITESTONE, transfers, wizard: w && { unit: w.unit, at: w.at, station: where.get(w.unit)! } });
        itemIntents = round.intents;
        if (w && round.intents.some((i) => i.unit === w.unit)) {
          const i = moves.findIndex((m) => m.unit === w.unit);
          if (i >= 0) moves.splice(i, 1); // (the round ends at its station)
          purpose.set(w.unit, `${purpose.get(w.unit) ?? 'wizard'}; items`);
        }
      }
    }
    for (const { unit } of units) if (!purpose.has(unit)) purpose.set(unit, 'idle');
    this.purposes = purpose;

    // The intents: each move with its path (as reach finds it now), then the attacks.
    const intents: Intent[] = [];
    for (const m of moves) {
      if (m.from[0] === m.to[0] && m.from[1] === m.to[1]) continue;
      const r = reach(s, t, moverOf(s, m.unit), m.from[0], m.from[1], readUnit(s, m.unit).op);
      const path = r.path(m.to[0], m.to[1]);
      if (path && path.length) intents.push({ kind: 'move', unit: m.unit, at: m.from, path });
    }
    void atOf;
    this.history.push({ turn: s.peek(TU), moves: intents.length, attacks: attacks.length,
      atBase: units.filter(({ at }) => Math.max(Math.abs(at[0] - BASE_CITY[0]), Math.abs(at[1] - BASE_CITY[1])) <= 3).length,
      recalled: [...threatened].filter(([, v]) => v).map(([n]) => n), lines: held });
    return [...ships, ...intents, ...itemIntents, ...attacks];
  }

  /**
   * The square this turn that gets `unit` nearest the base by the way it would really go
   * (a long route found with many turns' worth of OP), avoiding squares where the threat
   * is more than the unit could face.
   */
  private marchTo(s: StateBlock, t: MapTables, unit: number, at: [number, number], threat: (x: number, y: number) => number): [number, number] | undefined {
    const m = moverOf(s, unit);
    const now = reach(s, t, m, at[0], at[1], readUnit(s, unit).op);
    // How far each square is from the base, the other way round (from the base outwards).
    const fromBase = reach(s, t, { ...m, side: m.side }, BASE_CITY[0], BASE_CITY[1], 60);
    let best: { to: [number, number]; left: number } | undefined;
    for (let y = 0; y <= t.maxY; y++) for (let x = 0; x <= t.maxX; x++) {
      if (!now.canEnd(x, y)) continue;
      if (threat(x, y) > effectiveStrength(s, unit) && !isFortified(terrainAt(s, x, y))) continue;
      const left = fromBase.opLeft(x, y);
      if (left < 0) continue;
      if (!best || left > best.left) best = { to: [x, y], left };
    }
    if (!best || (best.to[0] === at[0] && best.to[1] === at[1])) return undefined;
    if (fromBase.opLeft(...at) >= best.left) return undefined; // (no nearer)
    void NO_COUNTRY;
    return best.to;
  }
}
