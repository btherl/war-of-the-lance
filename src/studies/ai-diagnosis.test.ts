// A study, not a test: why the computer Whitestone scores worse than doing nothing. Whole
// games against the classic computer Highlord, the AI and a do-nothing Whitestone on the
// same seeds; for each, the final score split into its nations part (±200 a nation) and its
// losses part, the conquests turn by turn, and where each side's losses happened (in
// victory points: 1 a trooper, 2 cavalry and fliers, 5 a ship, 100 a dragon or leader, 200
// a wizard or citadel). Runs only with STUDY=1: STUDY=1 npx vitest run src/studies/ai-diagnosis
// (AI_SEEDS=1,2,3 to choose the games; AI_MODES=passive,v2 the players: passive, or the
// names of strategy variants in src/ai/strategy.ts; WATCH=28,16;27,20 to print, at the start
// of each of Whitestone's movement phases, every unit within a square of those places;
// TRACK=10 to print then every unit of those nations (comma-separated), wherever it is;
// FLEETS=1 to print then what the AI knows of the enemy's fleets (fleet-watch.ts), beside
// the truth;
// RECORDS=1 to save each game as a record in local/records/, to watch in the browser, with
// an index of them in local/records/index.json). To play many games, use tools/study.mjs:
// it runs them side by side, one study process a game (AI_SEEDS=1-24 AI_MODES=v9,v8 node
// tools/study.mjs), and tools/study-compare.mjs compares two runs seed by seed. Each game's
// warnings (warnings.ts: a stalled ferry, a refused deployment square, units idle) follow
// its results; PURPOSE=1 prints each movement plan's purposes, and every idle unit
// (PURPOSE=2: every unit's); DEPLOYS=1 prints each new ally's deployment (whether its home
// looked threatened, counting every flier and only those near, and where each unit went). COMPARE=1 plays in comparison mode (GameOptions.comparison:
// keyed random streams, so two strategies' games share their dice where they don't differ;
// its records are named <mode>-cmp-seedNN). tools/study.mjs turns COMPARE on unless
// COMPARE=0: strategies are compared only on keyed games.

import { describe, it } from 'vitest';
import { loadOriginalDisks } from '../test-support/originals';
import { originalFile } from '../test-support/lockstep';
import { compiledData } from '../original/compiled';
import { Game } from '../engine/game';
import { type KeyWait, Module } from '../engine/rules/context';
import { SL, StateBlock, TU, UD, unitArray } from '../engine/state/block';
import { countryAt, terrainAt } from '../engine/state/map';
import type { Intent } from '../ai/movement-driver';
import { nationStatus, NationStatus } from '../engine/state/nations';
import { CAPITALS } from '../ai/roles';
import { readUnit, type Side, UnitType } from '../engine/state/units';
import { seedOnOriginalCycle } from '../engine/applesoft/rnd';
import { RdosSaveDisk } from '../engine/save/save-disk';
import { renamedDisk } from '../test-support/save-disks';
import { BASE_CITY, WhitestoneAi } from '../ai/whitestone';
import { STRATEGIES } from '../ai/strategy';
import { itemKind } from '../ai/items';
import { landingThreats } from '../ai/fleet-watch';
import { StudyWarnings } from './warnings';
import { rndFrom } from '../site/simulate';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { GameRecorder } from '../engine/game-record';
import { LEGACY_FIXES } from '../engine/fixes';
import { zoneOfControl } from '../engine/foundations';

const NAMES = ['Blode', 'Caergoth', 'Goodlund', 'Gunthar', 'Hylo', 'Kaolyn', 'Kern', 'Khur', 'Kothas', 'Lemish', 'Maelstrom',
  'Mithas', 'Neraka', 'Nordmaar', 'N. Ergoth', 'Palanthus', 'Qualinesti', 'Sanction', 'Silvanesti', 'Solanthus', 'Tarsis',
  'Thorbardin', 'Throtyl', 'Vingaard', 'Zhakar'];
const POINTS: Partial<Record<UnitType, number>> = {
  [UnitType.Cavalry]: 2, [UnitType.Pegasus]: 2, [UnitType.Griffon]: 2, [UnitType.Fleet]: 5,
  [UnitType.Dragon]: 100, [UnitType.Leader]: 100, [UnitType.Wizard]: 200, [UnitType.Citadel]: 200,
};

/** Each side's units on the map now: unit → its troops (in points) and square. */
function snapshot(s: StateBlock): Map<number, { side: number; points: number; x: number; y: number; nation: number; type: UnitType; troops: number; fatigue: number }> {
  const out = new Map<number, { side: number; points: number; x: number; y: number; nation: number; type: UnitType; troops: number; fatigue: number }>();
  for (const side of [0, 1]) for (let slot = 0; slot < 180; slot++) {
    const unit = s.peek(SL + slot + side * 180);
    if (unit === 255) continue;
    const p = UD + (slot + side * 180) * 4;
    if (s.peek(p) > 69) continue;
    const u = readUnit(s, unit);
    const per = u.type === UnitType.Leader || u.type === UnitType.Wizard || u.type === UnitType.Citadel ? 1 : u.troops;
    out.set(unit, { side, points: per * (POINTS[u.type] ?? 1), x: s.peek(p), y: s.peek(p + 1), nation: u.nation, type: u.type, troops: u.troops, fatigue: u.fatigue });
  }
  return out;
}

/** Where a loss at (x, y) happened, for Whitestone's units. */
function where(s: StateBlock, x: number, y: number): string {
  const c = countryAt(s, x, y);
  if (c === 18) return 'Silvanesti';
  if (c < 25 && (nationStatus(s, c) === NationStatus.AlliedWhitestone || nationStatus(s, c) === NationStatus.ConqueredByWhitestone)) return 'home';
  if (Math.max(Math.abs(x - BASE_CITY[0]), Math.abs(y - BASE_CITY[1])) <= 8) return 'near the base';
  return 'elsewhere';
}

describe.skipIf(!process.env.STUDY || !loadOriginalDisks())('study', () => it('why the AI loses more than doing nothing', () => {
  const disks = loadOriginalDisks()!;
  const seeds = (process.env.AI_SEEDS ?? '1,2,3').split(',').map(Number);
  const modes = (process.env.AI_MODES ?? 'passive,v2').split(',');
  for (const m of modes) if (m !== 'passive' && !STRATEGIES[m]) throw new Error(`no strategy ${m}`);
  for (const mode of modes) for (const seed of seeds) {
    const saveDisk = new RdosSaveDisk(renamedDisk({ SYSTEMBOOT: 'XYSTEMBOOT' }));
    const rndSeed = seedOnOriginalCycle(seed * 1013);
    const comparison = !!process.env.COMPARE;
    // The bug fixes: as the games before the options (LEGACY_FIXES), so results stay comparable;
    // FIXES=on, both groups on (FIXES=core or rules: that group alone).
    const fixes = process.env.FIXES ? { core: /on|core/.test(process.env.FIXES), rules: /on|rules/.test(process.env.FIXES) } : undefined;
    const recorder = process.env.RECORDS ? new GameRecorder(rndSeed, saveDisk.image, comparison, fixes) : undefined;
    const game = Game.fromBoot(disks, rndSeed, saveDisk, { humanTiming: true, comparison, fixes: fixes ?? LEGACY_FIXES });
    const ai = new WhitestoneAi({ baseOpTable: compiledData(originalFile('S')).slice(27).map(Number), rnd: rndFrom(seed), watchMovement: true,
      ...(STRATEGIES[mode] ? { strategy: STRATEGIES[mode] } : {}) });
    if (mode === 'passive') ai.planMovement = () => [];
    // WIZARDS=1: each of our wizards after each of our movement phases (WIZ): where it began
    // and ended, the steps of its planned moves (an item round's legs too), and its purpose.
    // (Kept for the warnings too: moves that ended short, attacks the game won't fight.)
    let lastPlan: Intent[] = [];
    {
      const plan = ai.planMovement.bind(ai);
      ai.planMovement = (st, tb) => (lastPlan = plan(st, tb));
    }
    let wizardsFrom = new Map<number, [number, number]>();
    const warnings = new StudyWarnings(STRATEGIES[mode] ?? STRATEGIES.v10!);
    const losses: Record<string, number> = {};
    const byNation: Record<string, number> = {};
    // The Highlord's dragons, leaders and wizards lost within the hunt's 10 squares of
    // Silvanesti's capital (doomed.ts): what its griffons are for.
    const hunted = { dragons: 0, leaders: 0, wizards: 0 };
    const status = Array.from({ length: 25 }, () => -1);
    const conquests: string[] = [];
    let ran = { module: -1 as number, side: -1 }; // (the module running since the last look)
    let last = snapshot(game.state);
    const watch = (process.env.WATCH ?? '').split(';').filter(Boolean).map((p) => p.split(',').map(Number) as [number, number]);
    let watchedTurn = -1;
    let fleetTurn = -1;
    let warnedTurn = -1;
    let lastFerry: unknown;
      let lastPurposes = ai.purposes;
    const watchNation = process.env.NATION ? Number(process.env.NATION) : undefined;
    let nationSquares: [number, number][] | undefined; // (once the map is loaded)
    const nearNation = (x: number, y: number) => {
      if (!nationSquares) {
        nationSquares = [];
        for (let y = 0; y < 50; y++) for (let x = 0; x < 70; x++) if (countryAt(game.state, x, y) === watchNation) nationSquares.push([x, y]);
      }
      return nationSquares.some(([a, b]) => Math.max(Math.abs(a - x), Math.abs(b - y)) <= 2);
    };
    const track = (process.env.TRACK ?? '').split(',').filter(Boolean).map(Number);
    const tracked = new Map<number, string>();
    const TERRAIN = ['grass', 'steppe', 'forest', 'mountain', 'pass', 'tunnel', 'tunnel entrance', 'river', 'stream', 'port city', 'coast',
      'sea', 'MAELSTROM', 'glacier', 'tower', 'dwarven fort', 'fortress', 'bridge', 'city', 'marsh', 'desert'];
    // SNAP=12,16,20: the Solamnia area right after Whitestone's movement on those turns, with
    // every unit's type and (ours) the plan's purpose, to local/snaps/ (draw them with
    // tools/draw-snap.mjs).
    const snapTurns = (process.env.SNAP ?? '').split(',').filter(Boolean).map(Number);
    let wasMovingWs = false;
    const snap = () => {
      const st = game.state, tb = game.mapTables, turn = st.peek(TU);
      const x0 = 18, x1 = 34, y0 = 13, y1 = 28;
      const squares = [];
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        squares.push({ x, y, terrain: terrainAt(st, x, y), country: countryAt(st, x, y), zoc: zoneOfControl(st, tb, 1 as Side, x, y).total });
      }
      const units = [];
      for (const side of [0, 1]) for (let sl = 0; sl < 180; sl++) {
        const v = st.peek(SL + sl + side * 180);
        if (v === 255) continue;
        const q = UD + (sl + side * 180) * 4;
        const x = st.peek(q), y = st.peek(q + 1);
        if (x < x0 || x > x1 || y < y0 || y > y1 || (side === 0 && (st.peek(q + 3) & 0x80))) continue;
        const r = readUnit(st, v);
        units.push({ side, unit: v, x, y, nation: r.nation, type: UnitType[r.type], troops: r.troops, fatigue: r.fatigue,
          ...(side === 1 ? { purpose: ai.purposes.get(v) ?? '' } : {}) });
      }
      mkdirSync('local/snaps', { recursive: true });
      writeFileSync(`local/snaps/${mode}-seed${String(seed).padStart(2, '0')}-t${turn}.json`,
        JSON.stringify({ title: `${mode}, seed ${seed}, turn ${turn}, after Whitestone's movement`, turn, squares, units }));
    };
    // Our items (items.ts: gnome, orb, medallion, lance), at the start of each of our movement
    // phases: an ITEMLOST line for each whose holder has gone since, the item with it.
    let holding = new Map<number, string>();
    let itemTurn = -1, itemsLost = 0;
    const lookItems = () => {
      const s = game.state;
      if (game.module !== Module.Movement || s.peek(TU + 1) !== 1 || itemTurn === s.peek(TU)) return;
      itemTurn = s.peek(TU);
      const now = new Map<number, string>();
      for (let slot = 0; slot < 160; slot++) {
        const unit = s.peek(SL + slot + 180);
        if (unit === 255) continue;
        const u = readUnit(s, unit), kind = itemKind(u.item);
        if (kind && u.type !== UnitType.Fleet) now.set(unit, kind); // (fleets' codes aren't items they can pass on)
      }
      const count = (m: Map<number, string>, k: string) => [...m.values()].filter((v) => v === k).length;
      for (const [unit, kind] of holding) {
        if (now.has(unit) || count(now, kind) >= count(holding, kind)) continue;
        itemsLost++;
        console.log(`ITEMLOST ${mode} seed ${seed} t${itemTurn}: ${kind} with #${unit}`);
      }
      holding = now;
    };
    // Training (training.ts): when our movement ends, the trainees' quality and that of the
    // enemy units on their targets; once our combat phase is over,
    // what the battles fought gave each side (a TRAIN line a turn, TRAINING per game).
    let pendingTraining: { turn: number; ours: Map<number, number>; theirs: Map<string, Map<number, number>>; targets: Map<number, string> } | undefined;
    const trained = { battles: 0, trainees: 0, ours: 0, theirs: 0, leaders: 0, lost: 0, pure: 0 };
    const enemyQualities = (at: string) => {
      const s = game.state, [x, y] = at.split(',').map(Number);
      const m = new Map<number, number>();
      for (let slot = 0; slot < 180; slot++) {
        const unit = s.peek(SL + slot);
        if (unit === 255) continue;
        const p = UD + slot * 4;
        if (s.peek(p) === x && s.peek(p + 1) === y) m.set(unit, readUnit(s, unit).quality);
      }
      return m;
    };
    const lookTraining = (movingWs: boolean) => {
      const s = game.state;
      if (wasMovingWs && !movingWs && ai.training.length) {
        const targets = new Map(ai.training.map((a) => [a.unit, `${a.target}`]));
        pendingTraining = { turn: s.peek(TU), ours: new Map(ai.training.map((a) => [a.unit, readUnit(s, a.unit).quality])), targets,
          theirs: new Map([...new Set(targets.values())].map((at) => [at, enemyQualities(at)])) };
      }
      // (Measured as soon as our combat phase is over.)
      const inCombat = [Module.Movement, Module.MapView, Module.Combat, Module.Battle, Module.BattleDisplay, Module.Naval, Module.Save].includes(game.module);
      if (!pendingTraining || inCombat && !(game.module === Module.Movement && !movingWs)) return;
      const p = pendingTraining;
      pendingTraining = undefined;
      const fought = new Set(ai.trainingBattles.filter((b) => b.turn === p.turn).map((b) => b.at));
      const alive = new Set<number>();
      for (let slot = 0; slot < 160; slot++) if (s.peek(SL + slot + 180) !== 255) alive.add(s.peek(SL + slot + 180));
      let ours = 0, theirs = 0, leaders = 0, trainees = 0, lost = 0, pure = 0;
      for (const [unit, q] of p.ours) {
        if (!fought.has(p.targets.get(unit)!)) continue;
        trainees++;
        if (!alive.has(unit)) { lost++; continue; }
        ours += Math.max(0, readUnit(s, unit).quality - q);
      }
      for (const at of fought) {
        const before = p.theirs.get(at)!;
        // (Leaders aside: their quality means very little.)
        if ([...before.keys()].every((u) => ![UnitType.Infantry, UnitType.Cavalry, UnitType.Draconian].includes(readUnit(s, u).type) || before.get(u)! >= 7)) pure++;
        for (const [unit, q] of before) {
          const up = Math.max(0, readUnit(s, unit).quality - q);
          if (readUnit(s, unit).type === UnitType.Leader) leaders += up; else theirs += up;
        }
      }
      Object.assign(trained, { battles: trained.battles + fought.size, trainees: trained.trainees + trainees, ours: trained.ours + ours,
        theirs: trained.theirs + theirs, leaders: trained.leaders + leaders, lost: trained.lost + lost, pure: trained.pure + pure });
      if (process.env.TRAINDBG) for (const at of fought) {
        const who = [...p.ours.keys()].filter((u) => p.targets.get(u) === at).map((u) => `${NAMES[readUnit(s, u).nation]} ${UnitType[readUnit(s, u).type]} #${u} q${p.ours.get(u)}${alive.has(u) ? ` ${readUnit(s, u).troops}` : ' lost'}`);
        const them = [...p.theirs.get(at)!.keys()].map((u) => `${UnitType[readUnit(s, u).type]} ${readUnit(s, u).troops} q${p.theirs.get(at)!.get(u)}`);
        console.log(`TRAINBATTLE t${p.turn} @${at}: ${who.join(', ')} vs ${them.join(', ')}`);
      }
      console.log(`TRAIN ${mode} seed ${seed} t${p.turn}: ${p.ours.size} trainees planned, ${fought.size} battles fought (${pure} on stacks that can't gain), ${trainees} trainees in them; ours +${ours} quality (${lost} lost), theirs +${theirs} (leaders +${leaders})`);
    };
    // PASSLOG=1: each Highlord unit's move in its movement phase, from where to where (a PASS
    // line each), for studying where its units pass.
    let passFrom: Map<number, [number, number]> | undefined;
    const hlPositions = () => {
      const m = new Map<number, [number, number]>();
      for (let slot = 0; slot < 180; slot++) {
        const unit = game.state.peek(SL + slot);
        if (unit === 255) continue;
        const p = UD + slot * 4;
        if (game.state.peek(p) <= 69) m.set(unit, [game.state.peek(p), game.state.peek(p + 1)]);
      }
      return m;
    };
    const lookPasses = () => {
      if (!process.env.PASSLOG && !process.env.ZHAKAR) return;
      const s = game.state;
      const hlMoving = game.module === Module.ComputerMoves || (game.module === Module.Movement && s.peek(TU + 1) === 0);
      if (hlMoving && !passFrom) passFrom = hlPositions();
      else if (!hlMoving && passFrom && game.module !== Module.MapView) {
        for (const [unit, to] of hlPositions()) {
          const from = passFrom.get(unit);
          if (!from || (from[0] === to[0] && from[1] === to[1])) continue;
          const u = readUnit(s, unit);
          console.log(`PASS ${mode} seed ${seed} t${s.peek(TU)} ${NAMES[u.nation] ?? u.nation} ${UnitType[u.type]} #${unit} ${u.troops} ${from}->${to}`);
        }
        passFrom = undefined;
      }
    };
    // ZHAKAR=1 (mountain-harry.ts): every battle in the box around Zhakar's
    // rim and the pass (x 39–46, y 22–33), a ZBATTLE line each: the attacker, the square, each
    // side's losses (troops, and the units that lost them), and whether it was a mountain
    // harrier's attack; and a ZONE line at the start of each Highlord movement phase: its
    // ground units on the steppe corridor beside the rim (x 42–46, y 22–33), and how many of
    // them stand in our zone of control. (It turns PASSLOG on too. Each unit's fatigue going
    // into the battle is shown, f; TRACK=24 follows Zhakar's units' fatigue turn by turn.)
    const zbox = (x: number, y: number) => x >= 39 && x <= 46 && y >= 22 && y <= 33;
    let battle: { turn: number; at: [number, number]; attacker: number; before: ReturnType<typeof snapshot>; fromOrders?: boolean } | undefined;
    // (The battle's square as the orders menu shows it: the unit at TU+252 then, as the AI reads it.)
    let ordersSquare: [number, number] | undefined;
    const squareOfOrders = (): [number, number] => {
      const s = game.state, unit = s.peek(TU + 252), side = s.peek(unitArray(6) + unit) % 3;
      const p = UD + (s.peek(unitArray(7) + unit) + side * 180) * 4;
      return [s.peek(p), s.peek(p + 1)];
    };
    const ordersWait = () => {
      if (!process.env.ZHAKAR && !watchNation) return;
      if (battle && !battle.fromOrders) Object.assign(battle, { at: squareOfOrders(), fromOrders: true });
      else if (!battle) ordersSquare = squareOfOrders();
    };
    const lookBattles = () => {
      if (!process.env.ZHAKAR && !watchNation) return;
      const s = game.state;
      if (game.module === Module.Battle && !battle) {
        battle = { turn: s.peek(TU), at: ordersSquare ?? squareOfOrders(), attacker: s.peek(TU + 1), before: snapshot(s), fromOrders: !!ordersSquare };
        ordersSquare = undefined;
      } else if (game.module !== Module.Battle && battle) {
        const b = battle;
        battle = undefined;
        const inNation = watchNation !== undefined && (!!process.env.ALLBATTLES || nearNation(...b.at));
        if (!(process.env.ZHAKAR && zbox(...b.at)) && !inNation) return;
        const now = snapshot(s);
        const lost = [0, 0], who: string[][] = [[], []];
        for (const [unit, was] of b.before) {
          if (Math.max(Math.abs(was.x - b.at[0]), Math.abs(was.y - b.at[1])) > 1) continue;
          const left = now.get(unit)?.troops ?? 0;
          if (left >= was.troops) continue;
          lost[was.side]! += was.troops - left;
          who[was.side]!.push(`${NAMES[was.nation] ?? was.nation} ${UnitType[was.type]} f${was.fatigue} ${was.troops}->${now.has(unit) ? left : 'gone'}`);
        }
        const ours = [...b.before.values()].filter((u) => u.side === 1 && u.x === b.at[0] && u.y === b.at[1]).map((u) => `${NAMES[u.nation]} ${UnitType[u.type]}`);
        const harry = ai.mountainAttacks.some((a) => a.turn === b.turn && a.at === `${b.at}`);
        console.log(`${inNation ? 'NBATTLE' : 'ZBATTLE'} ${mode} seed ${seed} t${b.turn} ${b.attacker ? 'W' : 'H'} attacks @${b.at} ${TERRAIN[terrainAt(s, ...b.at)]}${harry ? ' (mountain harry)' : ''}`
          + `${b.attacker ? '' : ` defenders: ${ours.join(', ') || 'none of ours'}`} | W lost ${lost[1]} (${who[1]!.join(', ')}) | H lost ${lost[0]} (${who[0]!.join(', ')})`);
      }
    };
    let zoneTurn = -1;
    const lookZone = () => {
      if (!process.env.ZHAKAR) return;
      const s = game.state;
      const hlMoving = game.module === Module.ComputerMoves || (game.module === Module.Movement && s.peek(TU + 1) === 0);
      if (!hlMoving || zoneTurn === s.peek(TU)) return;
      zoneTurn = s.peek(TU);
      let n = 0, troops = 0, zoc = 0;
      for (const u of snapshot(s).values()) {
        if (u.side !== 0 || ![UnitType.Infantry, UnitType.Cavalry, UnitType.Draconian].includes(u.type)) continue;
        if (u.x < 42 || u.x > 46 || u.y < 22 || u.y > 33) continue;
        n++; troops += u.troops;
        if (zoneOfControl(s, game.mapTables, 0 as Side, u.x, u.y).total > 0) zoc++;
      }
      console.log(`ZONE ${mode} seed ${seed} t${zoneTurn}: ${n} units, ${troops} troops, ${zoc} in our zone of control`);
    };
    // NATION=22 (Throtyl) or 9 (Lemish): from the turn it joins us until two turns after it
    // falls, NHL (the enemy in or within 2 squares of it, after the Highlord's movement), NWS
    // (our units there and its own anywhere, after ours, with the plan's purposes) and
    // NBATTLE (each battle in or within 2 squares of it; with ALLBATTLES=1, every battle).
    let nationFrom = -1, nationUntil = 99, nationTurns = [-1, -1];
    const unitList = (us: { x: number; y: number; nation: number; type: UnitType; troops: number; fatigue: number; unit?: number }[], s: StateBlock, purposes: boolean) =>
      us.map((u) => `${NAMES[u.nation] ?? u.nation} ${UnitType[u.type]} ${u.troops} f${u.fatigue} @${u.x},${u.y} ${TERRAIN[terrainAt(s, u.x, u.y)]}`
        + (purposes ? ` (${ai.purposes.get(u.unit!) ?? 'no purpose'})` : '')).join('; ');
    const lookNation = (movingWs: boolean) => {
      if (watchNation === undefined) return;
      const s = game.state, turn = s.peek(TU), st = nationStatus(s, watchNation);
      if (nationFrom < 0 && st === NationStatus.AlliedWhitestone) nationFrom = turn;
      if (nationFrom >= 0 && nationUntil === 99 && st === NationStatus.ConqueredByHighlord) nationUntil = turn + 2;
      if (nationFrom < 0 || turn > nationUntil) return;
      const all = [...snapshot(s)].map(([unit, u]) => ({ unit, ...u }));
      const [cx, cy] = CAPITALS[watchNation]!;
      const hlMoving = game.module === Module.ComputerMoves || (game.module === Module.Movement && s.peek(TU + 1) === 0);
      if (!hlMoving && wasHlMoving && nationTurns[0] !== turn) {
        nationTurns[0] = turn;
        const hl = all.filter((u) => u.side === 0 && nearNation(u.x, u.y));
        const inside = hl.filter((u) => countryAt(s, u.x, u.y) === watchNation);
        const atCapital = hl.filter((u) => Math.max(Math.abs(u.x - cx), Math.abs(u.y - cy)) <= 1);
        console.log(`NHL ${mode} seed ${seed} t${turn} ${NAMES[watchNation]} ${['HL ally', 'WS ally', 'neutral', 'WS conquered', 'HL conquered'][st]}: `
          + `${hl.length} enemy units near (${hl.reduce((a, u) => a + u.troops, 0)} troops), ${inside.length} inside, ${atCapital.length} next to the capital | ${unitList(hl, s, false)}`);
      }
      wasHlMoving = hlMoving;
      if (!movingWs && wasMovingWsN && nationTurns[1] !== turn) {
        nationTurns[1] = turn;
        const ws = all.filter((u) => u.side === 1 && (u.nation === watchNation || countryAt(s, u.x, u.y) === watchNation));
        console.log(`NWS ${mode} seed ${seed} t${turn} ${NAMES[watchNation]}: ${ws.filter((u) => u.nation === watchNation).length} own units, `
          + `${ws.filter((u) => u.nation !== watchNation).length} others inside | ${unitList(ws, s, true)}`);
      }
      wasMovingWsN = movingWs;
    };
    let wasMovingWsW = false;
    const lookWizards = (movingWs: boolean) => {
      if (!process.env.WIZARDS || movingWs === wasMovingWsW) return;
      wasMovingWsW = movingWs;
      const s = game.state;
      const wizards = [...snapshot(s)].filter(([, u]) => u.side === 1 && u.type === UnitType.Wizard);
      if (movingWs) { wizardsFrom = new Map(wizards.map(([unit, u]) => [unit, [u.x, u.y]])); return; }
      for (const [unit, u] of wizards) {
        const from = wizardsFrom.get(unit);
        if (!from) continue;
        const legs = lastPlan.filter((i) => i.unit === unit).map((i) => (i.kind === 'move' ? `move ${i.path.length}` : i.kind === 'item' ? `item to #${i.to}` : i.kind));
        console.log(`WIZ ${mode} seed ${seed} t${s.peek(TU)} #${unit} ${NAMES[u.nation] ?? u.nation} ${from}->${u.x},${u.y} dist ${Math.max(Math.abs(u.x - from[0]), Math.abs(u.y - from[1]))}`
          + ` steps ${lastPlan.filter((i) => i.unit === unit).reduce((a, i) => a + (i.kind === 'move' ? i.path.length : 0), 0)} [${legs.join(', ')}] (${ai.purposes.get(unit) ?? 'no purpose'})`);
      }
    };
    let wasHlMoving = false, wasMovingWsN = false;
    const look = () => {
      lookBattles();
      lookZone();
      lookPasses();
      lookItems();
      const movingWs = game.module === Module.Movement && game.state.peek(TU + 1) === 1;
      lookTraining(movingWs);
      lookNation(movingWs);
      lookWizards(movingWs);
      if (wasMovingWs && !movingWs && snapTurns.includes(game.state.peek(TU))) snap();
      if (wasMovingWs && !movingWs && mode !== 'passive') warnings.moved(game.state, game.mapTables, lastPlan, ai.purposes);
      wasMovingWs = movingWs;
      const s = game.state;
      if ((watch.length || track.length) && game.module === Module.Movement && s.peek(TU + 1) === 1 && watchedTurn !== s.peek(TU)) {
        watchedTurn = s.peek(TU);
        const seen = new Set<number>();
        for (const side of [0, 1]) for (let slot = 0; slot < 180; slot++) {
          const unit = s.peek(SL + slot + side * 180);
          if (unit === 255) continue;
          const u = readUnit(s, unit);
          if (!track.includes(u.nation)) continue;
          const p = UD + (slot + side * 180) * 4;
          const x = s.peek(p), y = s.peek(p + 1);
          const line = x > 69 ? 'off the map' : `@${x},${y} ${TERRAIN[terrainAt(s, x, y)] ?? terrainAt(s, x, y)}`;
          console.log(`TRACK t${s.peek(TU)} ${side ? 'W' : 'H'} ${NAMES[u.nation]} ${UnitType[u.type]} #${unit} ${u.troops} q${u.quality} f${u.fatigue}${u.item ? ` item${u.item}` : ''} ${line}${side ? ` (${ai.purposes.get(unit) ?? 'no purpose'})` : ''}`);
          tracked.set(unit, `${UnitType[u.type]} ${u.troops}`);
          seen.add(unit);
        }
        for (const [unit, was] of tracked) if (!seen.has(unit)) { console.log(`TRACK t${s.peek(TU)} gone: #${unit} (was ${was})`); tracked.delete(unit); }
        for (const [wx, wy] of watch) {
          const near: string[] = [];
          for (const side of [0, 1]) for (let slot = 0; slot < 180; slot++) {
            const unit = s.peek(SL + slot + side * 180);
            if (unit === 255) continue;
            const p = UD + (slot + side * 180) * 4;
            const x = s.peek(p), y = s.peek(p + 1);
            if (Math.max(Math.abs(x - wx), Math.abs(y - wy)) > 1) continue;
            const u = readUnit(s, unit);
            near.push(`${side ? 'W' : 'H'} ${NAMES[u.nation] ?? u.nation} ${UnitType[u.type]} ${u.troops} q${u.quality} f${u.fatigue} @${x},${y}`);
          }
          console.log(`WATCH t${s.peek(TU)} (${wx},${wy}): ${near.join('; ') || 'nobody'}`);
        }
      }
      const now = snapshot(s);
      for (const [unit, was] of last) {
        const is = now.get(unit);
        const lost = was.points - (is?.points ?? 0);
        if (lost <= 0) continue;
        const k = `${was.side === 1 ? 'W' : 'H'} ${where(s, was.x, was.y)}`;
        losses[k] = (losses[k] ?? 0) + lost;
        const n = `${was.side === 1 ? 'W' : 'H'} ${NAMES[was.nation] ?? was.nation}`;
        byNation[n] = (byNation[n] ?? 0) + lost;
        if (was.side === 0 && Math.max(Math.abs(was.x - 48), Math.abs(was.y - 38)) <= 10) {
          if (was.type === UnitType.Dragon) hunted.dragons += was.troops - (is?.troops ?? 0);
          else if (was.type === UnitType.Leader && !is) hunted.leaders++;
          else if (was.type === UnitType.Wizard && !is) hunted.wizards++;
        }
      }
      last = now;
      for (let n = 0; n < 25; n++) {
        const st = nationStatus(s, n);
        // (A neutral siding with Whitestone in the Highlord's diplomacy: a declaration of war.)
        const war = status[n] === 2 && st === 1 && ran.module === Module.Diplomacy && ran.side === 0 ? ' (war)' : '';
        if (status[n] !== -1 && st !== status[n]) conquests.push(`t${s.peek(TU)} ${NAMES[n]} ${['HL ally', 'WS ally', 'neutral', 'WS conquered', 'HL conquered'][st]}${war}`);
        status[n] = st;
      }
      ran = { module: game.module, side: s.peek(TU + 1) };
    };
    const gen = game.play();
    let ev = gen.next(0);
    let keys = 0;
    const tail: string[] = []; // (the last waits and keys, shown if the game gets stuck)
    let extraSent = false;
    for (; keys < 400_000 && !ev.done; keys++) {
      while (!ev.done && ev.value.kind === 'module') { if (game.module !== Module.Opening) look(); ev = gen.next(0); }
      if (ev.done) break;
      const wait = ev.value as KeyWait;
      if (wait.kind === 'space' && wait.screen === 'game over') break;
      const key = game.module === Module.Opening
        ? (wait.kind === 'menu' && wait.title === 'NEW OR SAVED GAME' ? (wait.selected === 0 ? ' ' : 'J') : wait.kind === 'menu' && wait.title === 'OPTIONS' ? (wait.selected === 8 ? ' ' : 'M') : ' ')
        : ai.key(wait, game.module, game.state, game.mapTables);
      if (game.module !== Module.Opening) warnings.key(game.state, game.module, wait, key);
      if (wait.kind === 'menu' && wait.title.endsWith('ORDERS:')) ordersWait();
      if (ai.purposes !== lastPurposes) {
        lastPurposes = ai.purposes;
        warnings.plan(game.state, game.mapTables, ai.purposes);
        if (process.env.PURPOSE) {
          const tally = new Map<string, number>();
          for (const why of ai.purposes.values()) tally.set(why, (tally.get(why) ?? 0) + 1);
          const idle = [...ai.purposes].filter(([, why]) => process.env.PURPOSE === '2' || why.startsWith('idle')).map(([u, why]) => {
            const r = readUnit(game.state, u);
            const p = UD + (game.state.peek(unitArray(7) + u) + 180) * 4;
            return `${NAMES[r.nation]} ${UnitType[r.type]} #${u} @${game.state.peek(p)},${game.state.peek(p + 1)} (${why})`;
          });
          console.log(`PURPOSE t${game.state.peek(TU)}: ${[...tally].map(([w, n]) => `${w} ${n}`).join(', ')}${idle.length ? ` | idle: ${idle.join('; ')}` : ''}`);
        }
      }
      // FERRY=1: the ferry's decisions (route, enemy fleets, each fleet's stops), each plan.
      if (process.env.FERRY && ai.purposes !== lastFerry) {
        lastFerry = ai.purposes;
        for (const line of ai.ferryLog) console.log(`FERRY t${game.state.peek(TU)} ${line}`);
      }
      if (game.module === Module.Movement && game.state.peek(TU + 1) === 1 && warnedTurn !== game.state.peek(TU)) {
        warnedTurn = game.state.peek(TU);
        warnings.look(game.state, game.mapTables);
      }
      if (process.env.FLEETS && game.module === Module.Movement && game.state.peek(TU + 1) === 1 && fleetTurn !== game.state.peek(TU)) {
        const s = game.state;
        fleetTurn = s.peek(TU);
        for (const f of ai.fleetWatch.fleets()) {
          const u = readUnit(s, f.key);
          const threats = f.loaded ? landingThreats(s, game.mapTables, 1 as Side, f) : [];
          console.log(`FLEETS t${fleetTurn} #${f.key} @${f.at} ${f.loaded ? `LOADED ${f.cargo.map((c) => UnitType[c]).join('+')}` : 'empty'}`
            + `${f.newcomer ? ` newcomer t${f.firstSeen}` : ''} track ${f.track.slice(-4).map((p) => `t${p.turn}:${p.at}`).join(' ')}`
            + `${threats.length ? ` threatens ${threats.length} (${threats.slice(0, 4).join(' ')})` : ''} | truth: ${NAMES[u.nation]} ${u.troops} ships, ${u.carrying ? 'carrying' : 'not carrying'}`);
        }
      }
      // EXTRAKEY=1: a key the game ignores ('A') before each space at PRESS <SPACE> (only the
      // keys change: comparison mode must play the same game).
      if (process.env.EXTRAKEY && wait.kind === 'space' && key === ' ' && game.module !== Module.Opening && !extraSent) {
        extraSent = true;
        recorder?.key(65);
        ev = gen.next(65);
        continue;
      }
      extraSent = false;
      tail.push(`${game.module} ${JSON.stringify(wait).slice(0, 160)} -> ${JSON.stringify(key)}`);
      if (tail.length > 30) tail.shift();
      recorder?.key(key.charCodeAt(0));
      ev = gen.next(key.charCodeAt(0));
    }
    look();
    const s = game.state;
    const score = s.peek(TU + 4) * 256 + s.peek(TU + 5) - 30000;
    let nationsPart = 0;
    for (let n = 0; n < 25; n++) {
      const st = nationStatus(s, n);
      if (st === NationStatus.AlliedWhitestone || st === NationStatus.ConqueredByWhitestone) nationsPart += 200;
      if (st === NationStatus.AlliedHighlord || st === NationStatus.ConqueredByHighlord) nationsPart -= 200;
    }
    const fmt = (side: string) => Object.entries(losses).filter(([k]) => k.startsWith(side)).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k.slice(2)} ${v}`).join(', ');
    const over = !ev.done && (ev.value as KeyWait).kind === 'space' && (ev.value as { screen?: string }).screen === 'game over';
    if (!over) console.log([`STUCK seed ${seed}, the last keys:`, ...tail].join('\n'));
    const result = !over ? `STUCK after ${keys} keys` : s.peek(TU + 3) === 0 ? 'Highlord instant win' : s.peek(TU + 3) === 1 ? 'Whitestone instant win' : 'end of the turns';
    const knights = [1, 3, 14, 19].map((n) => `${NAMES[n]} ${['HL ally', 'WS ally', 'neutral', 'WS conquered', 'HL conquered'][nationStatus(s, n)]}`).join(', ');
    console.log(`TRAINING ${mode} seed ${seed}: battles ${trained.battles} (${trained.pure} on stacks that can't gain), trainee battles ${trained.trainees}, our gains ${trained.ours}, their gains ${trained.theirs} (leaders ${trained.leaders}), trainees lost ${trained.lost}`);
    console.log(`ITEMS ${mode} seed ${seed}: lost ${itemsLost}, held at the end ${holding.size}`);
    console.log(`DIAG ${mode} seed ${seed}: score ${score} = nations ${nationsPart} + losses ${score - nationsPart}; turn ${s.peek(TU)}, ${result} (${knights})`);
    for (const line of warnings.lines) console.log(`  ${line}`);
    console.log(`  Whitestone lost: ${fmt('W')}`);
    console.log(`  Highlord lost:   ${fmt('H')}`);
    const byN = (side: string) => Object.entries(byNation).filter(([k]) => k.startsWith(side)).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k.slice(2)} ${v}`).join(', ');
    console.log(`  Whitestone lost by nation: ${byN('W')}`);
    console.log(`  Highlord lost by nation:   ${byN('H')}`);
    console.log(`  Silvanesti hunt: the Highlord lost ${hunted.dragons} dragons, ${hunted.leaders} leaders, ${hunted.wizards} wizards within 10 squares`);
    console.log(`  ${conquests.join('; ')}`);
    if (recorder) {
      // The game as a record (engine/game-record.ts), to watch in the browser's viewer, and
      // a line about it in the records' index.
      const name = `${mode}${comparison ? '-cmp' : ''}-seed${String(seed).padStart(2, '0')}`;
      mkdirSync('local/records', { recursive: true });
      writeFileSync(`local/records/${name}.json`, JSON.stringify(recorder.record(s)));
      // (Each game writes its own entry, and the index is rebuilt from them all: games played
      // side by side, by tools/study.mjs, can't lose each other's lines.)
      const entry = { name, strategy: mode, seed, score, nations: nationsPart, turn: s.peek(TU), result, conquests, recorded: new Date().toISOString() };
      mkdirSync('local/records/entries', { recursive: true });
      writeFileSync(`local/records/entries/${name}.json`, JSON.stringify(entry));
      const indexFile = 'local/records/index.json';
      const old: { name: string }[] = existsSync(indexFile) ? JSON.parse(readFileSync(indexFile, 'utf8')) : [];
      const index = new Map(old.map((e) => [e.name, e]));
      for (const f of readdirSync('local/records/entries')) {
        const e = JSON.parse(readFileSync(`local/records/entries/${f}`, 'utf8')) as { name: string };
        index.set(e.name, e);
      }
      writeFileSync(indexFile, JSON.stringify([...index.values()].sort((a, b) => a.name.localeCompare(b.name)), null, 1));
    }
    if (mode !== 'passive' && process.env.DEPLOYS) for (const d of ai.deployments) {
      console.log(`DEPLOY ${mode} seed ${seed} t${d.turn} ${NAMES[d.nation]}: threatened ${d.threatened ? 'yes' : 'no'} (all fliers ${d.all ? 'yes' : 'no'}, near ${d.near ? 'yes' : 'no'}) | `
        + d.units.map((u, i) => `${UnitType[readUnit(game.state, u).type]}@${d.to[i]}`).join(' '));
    }
    if (mode !== 'passive') console.log(`  plans: ${ai.history.map((h) => `t${h.turn} ${h.moves}m/${h.attacks}a/${h.atBase}b${h.recalled.length ? ` recalled ${h.recalled.map((n) => NAMES[n]).join('+')}` : ''}${h.lines.length ? ` line ${h.lines.join('/')}` : ''}`).join(', ')}`);
  }
}, 7_200_000));
