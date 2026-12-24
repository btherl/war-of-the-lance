// The rules bug fixes (src/engine/fixes.ts), each on its own against the original's rule:
// the same battles or turns played with the fix off (as the original) and on, over many
// seeds, and the fix moves the result the way it should. (With every fix off, the engine
// is checked against the original itself by the lockstep tests.)

import { describe, expect, it } from 'vitest';
import { loadOriginalDisks } from '../../test-support/originals';
import { haveOriginalGame, originalGame } from '../../test-support/original-game';
import { originalFile } from '../../test-support/lockstep';
import { fromTable } from '../../test-support/module-table';
import { ApplesoftRnd } from '../applesoft/rnd';
import type { Packed } from '../applesoft/float';
import { type KeyWait, Module, type ModuleContext } from './context';
import { SL, StateBlock, TU, UD, UN, unitArray } from '../state/block';
import { readUnit, UnitType, writeUnit } from '../state/units';
import type { FixId, FixSettings } from '../fixes';
import { moduleStart } from '../modules';
import { atDiplomacy, atStatus } from '../../test-support/chains';
import { renamedDisk } from '../../test-support/save-disks';
import { RdosSaveDisk } from '../save/save-disk';
import { emptyBoard, find, HIGHLORD, put, WHITESTONE } from '../../ai/test-board';
import { type Intent, MovementDriver } from '../../ai/movement-driver';
import { countryAt, Terrain, terrainAt } from '../state/map';
import { choose, DIR_KEYS, dFrom, selectUnit } from '../../test-support/movement-keys';
import { loadMapTables, removeUnit, unitsInSquare } from '../foundations';
import type { MapTablesApi as MapTables } from '../api';

/** F, H, J, D and E, as the module table gives them. */
const combatSetup = fromTable(Module.Combat);
const resolveBattle = fromTable(Module.Battle);
const navalPhase = fromTable(Module.Naval);
const movementPhase = fromTable(Module.Movement);
const diplomacyPhase = fromTable(Module.Diplomacy);
const computerObjectives = fromTable(Module.ComputerTurn);

const have = !!loadOriginalDisks() && haveOriginalGame('highlordObjectives');

/** Every fix off but `id` (on), or all off. */
const only = (id?: FixId): FixSettings => ({ core: false, rules: false, ...(id ? { [id]: true } : {}) });

describe.skipIf(!have)('rules fixes in land battles (module H)', () => {
  // The Highlord's turn-8 attack: its slots 35–37 on Whitestone's 5 and 10 at (43, 37)
  // (combat.test.ts), on open ground (that square and those around it made grassland: a
  // fortified defender never retreats from its losses).
  const setup = () => {
    const g = originalGame('highlordObjectives', ['F']);
    const tables = loadMapTables(g.ram().slice(0x0b00, 0x0d80), originalFile('DRAW.F'));
    const base = g.state();
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const a = 0xedf8 + (37 + dy) * 70 + 43 + dx;
      base.poke(a, (base.peek(a) & 0x80) | 38);
    }
    return { base, tables };
  };
  const unit = (s: StateBlock, side: number, slot: number) => s.peek(SL + slot + side * 180);
  const at = (s: StateBlock, side: number, slot: number) => [s.peek(UD + (slot + side * 180) * 4), s.peek(UD + (slot + side * 180) * 4 + 1)];
  const edit = (s: StateBlock, side: number, slot: number, f: Partial<ReturnType<typeof readUnit>>) => {
    const u = unit(s, side, slot);
    writeUnit(s, u, { ...readUnit(s, u), ...f });
  };
  /** The battle resolved by F and H with these fixes, text results. */
  const battle = (base: StateBlock, tables: MapTables, fixes: FixSettings, seed: number) => {
    const s = base.clone();
    const rnd = new ApplesoftRnd([0x80, seed, 3, 0x4f, 0x12] as Packed);
    const ctx: ModuleContext = { state: s, tables, rnd: () => rnd.next(), files: originalFile, fixes };
    const key = (w: KeyWait) => (w.kind === 'menu' && w.title === 'DISPLAY BATTLE?' ? (w.selected === 1 ? 'J' : ' ') : ' ');
    for (const start of [combatSetup, resolveBattle]) {
      const gen = start(ctx);
      let ev = gen.next(0);
      for (let k = 0; !ev.done && k < 200; k++) ev = gen.next(key(ev.value).charCodeAt(0));
    }
    return s;
  };
  const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);
  const defenders = [5, 10], attackers = [35, 36, 37];
  const lost = (base: StateBlock, s: StateBlock, side: number, slots: number[]) =>
    slots.reduce((n, slot) => n + readUnit(base, unit(base, side, slot)).troops - readUnit(s, unit(base, side, slot)).troops, 0);

  it('`retreat`: a badly hit defender retreats more often, not less', () => {
    const { base, tables } = setup();
    // (It loses 57–82% of its troops: the original's chance of retreating is 0–9%.)
    for (const slot of attackers) edit(base, 0, slot, { type: UnitType.Infantry, troops: 400, quality: 7, fatigue: 0 });
    for (const slot of defenders) edit(base, 1, slot, { type: UnitType.Infantry, troops: 400, quality: 4 });
    const from = at(base, 1, 5);
    const retreats = (fixes: FixSettings) => SEEDS.filter((seed) => {
      const s = battle(base, tables, fixes, seed);
      const now = at(s, 1, 5);
      return readUnit(s, unit(base, 1, 5)).troops > 0 && (now[0] !== from[0] || now[1] !== from[1]);
    }).length;
    expect(retreats(only('retreat'))).toBeGreaterThan(retreats(only()));
  }, 300_000);

  it("`dragon-losses`: in a big battle, defending dragons no longer add to the defender's losses", () => {
    const { base, tables } = setup();
    for (const slot of attackers) edit(base, 0, slot, { type: UnitType.Infantry, troops: 400, quality: 7, fatigue: 0 });
    edit(base, 1, 5, { type: UnitType.Infantry, troops: 500, quality: 5 });
    edit(base, 1, 10, { type: UnitType.Dragon, troops: 8, quality: 4 });
    const sum = (fixes: FixSettings) => SEEDS.reduce((n, seed) => n + lost(base, battle(base, tables, fixes, seed), 1, [5]), 0);
    expect(sum(only('dragon-losses'))).toBeLessThan(sum(only()));
  }, 300_000);

  it("`attacker-losses`: an all-infantry attacker's losses start from its own troops", () => {
    const { base, tables } = setup();
    for (const slot of attackers) edit(base, 0, slot, { type: UnitType.Infantry, troops: 400, quality: 7, fatigue: 0 });
    for (const slot of defenders) edit(base, 1, slot, { type: UnitType.Infantry, troops: 500, quality: 5 });
    // (The original takes a third of the difference from the defender's 1,000 infantry off the
    // attacker's 1,200: the fix sizes its losses from all 1,200.)
    const sum = (fixes: FixSettings) => SEEDS.reduce((n, seed) => n + lost(base, battle(base, tables, fixes, seed), 0, attackers), 0);
    expect(sum(only('attacker-losses'))).toBeGreaterThan(sum(only()));
  }, 300_000);

  it('`dig-in`: a defender dug in to level 7 loses less', () => {
    const { base, tables } = setup();
    for (const slot of attackers) edit(base, 0, slot, { type: UnitType.Infantry, troops: 200, quality: 4, fatigue: 0 });
    for (const slot of defenders) edit(base, 1, slot, { type: UnitType.Infantry, troops: 200, quality: 4, fort: 7 });
    const sum = (fixes: FixSettings) => SEEDS.reduce((n, seed) => n + lost(base, battle(base, tables, fixes, seed), 1, defenders), 0);
    expect(sum(only('dig-in'))).toBeLessThan(sum(only()));
  }, 300_000);

  /** Module F alone with these fixes (the orders set, the battle not yet resolved). */
  const orders = (base: StateBlock, tables: MapTables, fixes: FixSettings, seed: number) => {
    const s = base.clone();
    const rnd = new ApplesoftRnd([0x80, seed, 3, 0x4f, 0x12] as Packed);
    const ctx: ModuleContext = { state: s, tables, rnd: () => rnd.next(), files: originalFile, fixes };
    const gen = combatSetup(ctx);
    let ev = gen.next(0);
    for (let k = 0; !ev.done && k < 200; k++) ev = gen.next(32);
    return s;
  };

  it("`computer-retreat`: the computer, defending badly outmatched with only the square to the south blocked, retreats", () => {
    const { base, tables } = setup();
    base.poke(UN + 21, 1); // Whitestone played by the computer
    for (const slot of defenders) edit(base, 1, slot, { type: UnitType.Infantry, troops: 1 });
    const a = 0xedf8 + 38 * 70 + 43;
    base.poke(a, base.peek(a) & 0x80); // (43, 38): sea
    // (The original orders STAND (1): it looks only at the square to the south. RETREAT is 0.)
    expect(orders(base, tables, only(), 1).peek(UN + 12)).toBe(1);
    expect(orders(base, tables, only('computer-retreat'), 1).peek(UN + 12)).toBe(0);
  }, 300_000);

  it("`dragon-fear`: the computer's defending dragons sometimes attack", () => {
    const { base, tables } = setup();
    base.poke(UN + 21, 1);
    edit(base, 1, 10, { type: UnitType.Dragon, troops: 4, quality: 4 });
    const attacks = (fixes: FixSettings) => SEEDS.filter((seed) => orders(base, tables, fixes, seed).peek(UN + 10) === 1).length;
    expect(attacks(only())).toBe(0);
    expect(attacks(only('dragon-fear'))).toBeGreaterThan(0);
  }, 300_000);

  it('with every fix off, the same as the original (`originalBugs`)', () => {
    const { base, tables } = setup();
    for (const seed of SEEDS.slice(0, 10)) {
      const s = battle(base, tables, only(), seed);
      const t = base.clone();
      const rnd = new ApplesoftRnd([0x80, seed, 3, 0x4f, 0x12] as Packed);
      const ctx: ModuleContext = { state: t, tables, rnd: () => rnd.next(), files: originalFile, originalBugs: true };
      const key = (w: KeyWait) => (w.kind === 'menu' && w.title === 'DISPLAY BATTLE?' ? (w.selected === 1 ? 'J' : ' ') : ' ');
      for (const start of [combatSetup, resolveBattle]) {
        const gen = start(ctx);
        let ev = gen.next(0);
        for (let k = 0; !ev.done && k < 200; k++) ev = gen.next(key(ev.value).charCodeAt(0));
      }
      expect(s.bytes).toEqual(t.bytes);
    }
  }, 300_000);
});

describe.skipIf(!have || !haveOriginalGame('whitestoneMoving'))('rules fixes at sea (module J)', () => {
  // Fleets placed on the turn-8 board with every unit removed (ai/test-board.ts), in the open
  // sea north of Palanthus (rows 3–5, x 23–39); Whitestone moving. J resolves the battles,
  // CONTINUE BATTLE at every choice.
  const sea = (fixes: FixSettings, seed: number, place: (s: StateBlock, t: MapTables) => void) => {
    const { s, t } = emptyBoard();
    place(s, t);
    const rnd = new ApplesoftRnd([0x80, seed, 3, 0x4f, 0x12] as Packed);
    const ctx: ModuleContext = { state: s, tables: t, rnd: () => rnd.next(), files: originalFile, fixes };
    const gen = navalPhase(ctx);
    let ev = gen.next(0);
    for (let k = 0; !ev.done && k < 300; k++) ev = gen.next(32);
    return s;
  };
  const fleet = (s: StateBlock, t: MapTables, side: number, slot: number, x: number, y: number, ships: number) =>
    put(s, t, side as 0 | 1, slot, x, y, UnitType.Fleet, side === 1 ? 15 : 8, { troops: ships, quality: 4, op: 30 });
  /** Whitestone's ships lost (it moves, at (28, 4)) against the Highlord's beside it, over 20 seeds. */
  const movingLosses = (fixes: FixSettings, ours: number, theirs: number) => {
    let lost = 0;
    for (let seed = 1; seed <= 20; seed++) {
      let f = -1;
      const s = sea(fixes, seed, (s, t) => { f = fleet(s, t, WHITESTONE, 40, 28, 4, ours); fleet(s, t, HIGHLORD, 40, 29, 4, theirs); });
      lost += ours - readUnit(s, f).troops;
    }
    return lost;
  };

  it('`sea-odds`: a fleet at 0.9 to 1 no longer fights as if hopelessly outnumbered', () => {
    expect(movingLosses(only('sea-odds'), 18, 20)).toBeLessThan(movingLosses(only(), 18, 20));
  }, 300_000);

  it("`sea-hits`: a big fleet sailing in on a small one takes hits by the small one's size", () => {
    expect(movingLosses(only('sea-hits'), 40, 10)).toBeLessThan(movingLosses(only(), 40, 10));
  }, 300_000);

  it("`maelstrom-cargo`: a fleet damaged in the Maelstrom passes the damage to its own cargo", () => {
    // A Whitestone fleet in the Maelstrom carrying 200 infantry. (The original damages the
    // list left at TU+252 instead: here empty, entries 255, which address bytes of unit 0's.)
    let cargoLost = 0;
    const run = (fixes: FixSettings) => {
      cargoLost = 0;
      for (let seed = 1; seed <= 30; seed++) {
        let foot = -1;
        const s = sea(fixes, seed, (s, t) => {
          const [x, y] = find(t, (x, y) => terrainAt(s, x, y) === Terrain.Maelstrom);
          const f = fleet(s, t, WHITESTONE, 40, x, y, 20);
          writeUnit(s, f, { ...readUnit(s, f), carrying: true });
          foot = put(s, t, WHITESTONE, 41, x, y, UnitType.Infantry, 15, { troops: 200, quality: 4 });
          removeUnit(s, t, WHITESTONE, 41);
          s.poke(unitArray(7) + foot, 255);
          s.poke(unitArray(8) + foot, f);
          writeUnit(s, foot, { ...readUnit(s, foot), carrying: true });
          for (let i = 0; i < 10; i++) s.poke(TU + 252 + i, 255);
        });
        cargoLost += 200 - readUnit(s, foot).troops;
      }
    };
    run(only());
    expect(cargoLost).toBe(0);
    run(only('maelstrom-cargo'));
    expect(cargoLost).toBeGreaterThan(0);
  }, 300_000);

  it('`patrol-hemmed`: a patrol with a fleet of the moving side beside it stays out of the battle', () => {
    // A Highlord patrol 3 squares from the battle, a Whitestone fleet north of it (the
    // original looks only at the square south-east of it).
    const patrolAt = (fixes: FixSettings) => {
      const s = sea(fixes, 1, (s, t) => {
        fleet(s, t, WHITESTONE, 40, 28, 4, 18);
        fleet(s, t, HIGHLORD, 40, 29, 4, 20);
        const p = fleet(s, t, HIGHLORD, 41, 32, 4, 20);
        writeUnit(s, p, { ...readUnit(s, p), patrol: 1 });
        fleet(s, t, WHITESTONE, 41, 32, 3, 18);
      });
      return [s.peek(UD + 41 * 4), s.peek(UD + 41 * 4 + 1)];
    };
    expect(patrolAt(only())).toEqual([29, 4]); // (sailed in to the battle)
    expect(patrolAt(only('patrol-hemmed'))).not.toEqual([29, 4]);
  }, 300_000);
});

describe.skipIf(!have || !haveOriginalGame('defending'))('rules fixes in the status phase (module S)', () => {
  // The human Whitestone's S on turn 8 (test-support/chains.ts), the engine alone.
  let start: StateBlock | undefined, tables: MapTables | undefined;
  const status = (fixes: FixSettings, seed: number, edit?: (s: StateBlock) => void) => {
    if (!start) {
      const g = atStatus();
      start = g.state();
      tables = loadMapTables(g.ram().slice(0x0b00, 0x0d80), originalFile('DRAW.F'));
    }
    const s = start.clone();
    edit?.(s);
    const rnd = new ApplesoftRnd([0x80, seed, 3, 0x4f, 0x12] as Packed);
    const ctx: ModuleContext = { state: s, tables: tables!, rnd: () => rnd.next(), files: originalFile, fixes };
    const gen = moduleStart(Module.Status)!(ctx, { fromMap: false, afterNews: false });
    let ev = gen.next(0);
    for (let k = 0; !ev.done && k < 20; k++) ev = gen.next(32);
    return s;
  };

  it("`fortune`: Whitestone's good fortune reaches its units beyond the Highlord's last slot", () => {
    // Event 4: quality +1 for 30% of Whitestone's units below quality 7. (On turn 8 the
    // Highlord's last used slot, 63, is past Whitestone's, 43: made 10 here, so Whitestone's
    // slots 11–43 are beyond it.)
    const improved = (fixes: FixSettings) => {
      let n = 0;
      for (let seed = 1; seed <= 5; seed++) {
        const s0 = start ?? status(only(), 1);
        const s = status(fixes, seed, (s) => { s.poke(UN + 28, 4); s.poke(TU + 332, 10); });
        for (let slot = 11; slot <= s0.peek(TU + 333); slot++) {
          const u = s0.peek(SL + slot + 180);
          if (u !== 255 && readUnit(s, u).quality > readUnit(s0, u).quality) n++;
        }
      }
      return n;
    };
    expect(improved(only())).toBe(0);
    expect(improved(only('fortune'))).toBeGreaterThan(0);
  }, 300_000);

  it('`initiative`: the 25% movement bonus goes to the side with the initiative', () => {
    // Over the seeds, the units of the side that has the initiative get 5/4 of their base OP
    // (less the event's change), and the other side's don't.
    let differs = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const off = status(only(), seed), on = status(only('initiative'), seed);
      const side = on.peek(TU + 1);
      let gainOn = 0, gainOff = 0;
      for (let u = 0; u <= 254; u++) {
        if (on.peek(unitArray(7) + u) === 255 || on.peek(unitArray(6) + u) % 3 !== side) continue;
        gainOn += readUnit(on, u).op;
        gainOff += readUnit(off, u).op;
      }
      expect(gainOn).toBeGreaterThanOrEqual(gainOff);
      if (gainOn > gainOff) differs++;
    }
    expect(differs).toBeGreaterThan(0);
  }, 300_000);
});

describe.skipIf(!have || !haveOriginalGame('whitestoneMovingStart'))('core fixes in the save menu (module G)', () => {
  it('`disk-full`: a full disk shows DISK FULL in spring too', () => {
    const g = originalGame('whitestoneMovingStart', ['G']);
    for (const k of ['J', ' ', 'K']) g.press(k);
    g.press(' ');
    const state = g.state();
    const tables = loadMapTables(g.ram().slice(0x0b00, 0x0d80), originalFile('DRAW.F'));
    // A save disk holding one saved game, so another doesn't fit (src/rewrite/save.original.test.ts).
    const full = () => {
      const disk = new RdosSaveDisk(renamedDisk({ SYSTEMBOOT: 'XYSTEMBOOT' }));
      disk.define('GAME.T', 1);
      for (let p = 0; p < 3; p++) disk.store(`GAME.D${p + 1}`, state.bytes.slice(p * 4096, (p + 1) * 4096), 8192);
      return disk;
    };
    const screens = (fixes: FixSettings) => {
      const s = state.clone();
      const rnd = new ApplesoftRnd([0x80, 1, 3, 0x4f, 0x12] as Packed);
      const ctx: ModuleContext = { state: s, tables, rnd: () => rnd.next(), files: originalFile, fixes, saveDisk: full() };
      const gen = moduleStart(Module.Save)!(ctx, { fromMap: false, afterNews: false });
      const out: string[] = [];
      let ev = gen.next(0);
      for (const k of [' ', ' ', 'X', String.fromCharCode(13), ' ']) {
        if (ev.done) break;
        const w = ev.value as KeyWait;
        if (w.kind === 'space') out.push(w.screen);
        ev = gen.next(k.charCodeAt(0));
      }
      if (!ev.done && (ev.value as KeyWait).kind === 'space') out.push((ev.value as { screen: string }).screen);
      return out;
    };
    expect(screens(only())).not.toContain('disk full');
    expect(screens(only('disk-full'))).toContain('disk full');
  }, 300_000);
});

describe.skipIf(!have || !haveOriginalGame('whitestoneMovingStart'))('fixes in the movement phase (module D)', () => {
  // Whitestone's turn-8 movement phase, units placed on empty grassland, module D played by the
  // computer player's movement driver (ai/movement-driver.ts) with these fixes.
  const setup = () => {
    const g = originalGame('whitestoneMovingStart');
    const s = g.state();
    const t = loadMapTables(g.ram().slice(0x0b00, 0x0d80), originalFile('DRAW.F'));
    // Two empty grassland squares side by side, nobody within 3 squares.
    const empty = (x: number, y: number) => {
      for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 4; dx++) {
        const q = [x + dx, y + dy] as const;
        if (q[0] < 0 || q[1] < 0 || q[0] > t.maxX || q[1] > t.maxY || unitsInSquare(s, t, q[0], q[1]).length) return false;
      }
      return terrainAt(s, x, y) === Terrain.Grassland && terrainAt(s, x + 1, y) === Terrain.Grassland;
    };
    const a = find(t, empty);
    return { s, t, a, b: [a[0] + 1, a[1]] as [number, number] };
  };
  /** Module D, the driver answering (`over`: a key of the test's own instead, when it gives one). */
  const play = (s: StateBlock, t: MapTables, fixes: FixSettings, intents: Intent[], over?: (w: KeyWait) => string | undefined) => {
    const rnd = new ApplesoftRnd([0x80, 1, 3, 0x4f, 0x12] as Packed);
    const ctx: ModuleContext = { state: s, tables: t, rnd: () => rnd.next(), files: originalFile, fixes };
    const driver = new MovementDriver(intents, () => s, t, WHITESTONE);
    const gen = movementPhase(ctx);
    let ev = gen.next(0);
    for (let k = 0; !ev.done && k < 3000; k++) {
      const w = ev.value as KeyWait;
      const key = over?.(w) ?? driver.key(w);
      if (process.env.DEBUG_D && k < 40) console.log(k, w.kind, w.kind === 'menu' ? `${w.title} ${w.selected}` : w.kind === 'cursor' ? `${w.x},${w.y} ${w.prompt}` : '', JSON.stringify(key));
      ev = gen.next(key.charCodeAt(0));
    }
  };
  /** Whitestone's unit in slot `slot` (one in use), taken off the map and put on `at` as a unit of `type`. */
  const place = (s: StateBlock, t: MapTables, slot: number, at: [number, number], type: UnitType, opts: Parameters<typeof put>[8]) => {
    removeUnit(s, t, WHITESTONE, slot);
    return put(s, t, WHITESTONE, slot, at[0], at[1], type, 15, opts);
  };
  const pos = (s: StateBlock, u: number) => {
    const p = UD + (s.peek(unitArray(7) + u) + 180) * 4;
    return [s.peek(p), s.peek(p + 1)];
  };

  it('`stack-limits`: a move breaking both stacking limits at once is refused', () => {
    const end = (fixes: FixSettings) => {
      const { s, t, a, b } = setup();
      // On b: 3 infantry (over the big units' limit already) and 2 griffons; a third griffon
      // moves in from a, over the fliers' limit too.
      for (const slot of [20, 21, 22]) place(s, t, slot, b, UnitType.Infantry, { troops: 50, op: 10 });
      for (const slot of [23, 24]) place(s, t, slot, b, UnitType.Griffon, { troops: 20, op: 10 });
      const g = place(s, t, 25, a, UnitType.Griffon, { troops: 20, op: 10 });
      play(s, t, fixes, [{ kind: 'move', unit: g, at: a, path: [3] }]);
      return pos(s, g);
    };
    const { a, b } = setup();
    expect(end(only())).toEqual(b);
    expect(end(only('stack-limits'))).toEqual(a);
  }, 300_000);

  it('`abort-refund`: a wizard stepping and taking the step back with ABORT 1 SQ gains no OP; off, the byte wraps', () => {
    const rounds = 200; // a wizard's step on grassland costs 1: off, op ends at 10 + 200, past 255 with moved's 64
    const u2 = (fixes: FixSettings) => {
      const { s, t, a } = setup();
      const w = place(s, t, 25, a, UnitType.Wizard, { troops: 1, op: 10 });
      const d = dFrom(s, t, () => 0.5, fixes);
      expect(selectUnit(d, a[0], a[1], 25)).toBe(true);
      choose(d, 'UNIT', 'MOVE');
      for (let i = 0; i < rounds; i++) {
        d.press(DIR_KEYS[3], 'east');
        d.press(' ', 'the move ended');
        choose(d, 'MOVE', 'ABORT 1 SQ');
      }
      return s.peek(unitArray(2) + w);
    };
    expect(u2(only('abort-refund'))).toBe(10 + 64);
    expect(u2(only())).toBe((10 + rounds + 64) % 256);
  }, 300_000);

  it("`unload-full`: unloading with every slot of the side taken is refused (the unit stays aboard)", () => {
    const after = (fixes: FixSettings) => {
      const { s, t } = setup();
      // A sea square with grassland beside it, nobody near.
      const [x, y] = find(t, (x, y) => {
        if (terrainAt(s, x, y) !== Terrain.Sea || terrainAt(s, x + 1, y) !== Terrain.Grassland) return false;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
          if (x + dx < 0 || y + dy < 0 || x + dx > t.maxX || y + dy > t.maxY || unitsInSquare(s, t, x + dx, y + dy).length) return false;
        }
        return true;
      });
      // (Its country Whitestone's ally: no unloading in a neutral country.)
      const n = countryAt(s, x + 1, y);
      if (n < 27) s.poke(TU + 607 + n, 50 + (s.peek(TU + 607 + n) % 50));
      const f = place(s, t, 10, [x, y], UnitType.Fleet, { troops: 20, op: 30 });
      writeUnit(s, f, { ...readUnit(s, f), carrying: true });
      // The cargo: a unit with no slot, aboard.
      let cargo = -1;
      for (let u = 0; u <= 254 && cargo < 0; u++) if (s.peek(unitArray(7) + u) === 255 && s.peek(unitArray(6) + u) % 3 === 1) cargo = u;
      writeUnit(s, cargo, { ...readUnit(s, cargo), type: UnitType.Infantry, troops: 100, carrying: true, nation: 15 });
      s.poke(unitArray(6) + cargo, UnitType.Infantry * 3 + 1);
      s.poke(unitArray(8) + cargo, f);
      // Every Whitestone slot taken (marked on the map, off its squares).
      for (let slot = 0; slot < 160; slot++) if (s.peek(UD + (slot + 180) * 4) === 255) s.poke(UD + (slot + 180) * 4, 80);
      play(s, t, fixes, [{ kind: 'ship', unit: f, at: [x, y], cargo: [cargo], path: [], drop: [{ unit: cargo, at: [x + 1, y] }] }]);
      return s.peek(unitArray(7) + cargo);
    };
    expect(after(only())).not.toBe(255); // (landed, in a slot already in use)
    expect(after(only('unload-full'))).toBe(255);
  }, 300_000);

  it("`no-attack-square`: NO ATTACK after a refused target cancels the orders in the attacker's square, not the target's", () => {
    // A unit and a stack-mate with an attack order on a; another of ours, also with an order,
    // on b. The unit's ATTACK on b: TARGET UNIT, refused (ILLEGAL TARGET: our own), which lists
    // b; then ATTACK again, NO ATTACK. The original clears the orders of the last square
    // listed, b's; fixed, those in a.
    const orders = (fixes: FixSettings) => {
      const { s, t, a, b } = setup();
      const u = place(s, t, 20, a, UnitType.Infantry, { troops: 100, op: 10 });
      const mate = place(s, t, 21, a, UnitType.Infantry, { troops: 100, op: 10 });
      const other = place(s, t, 22, b, UnitType.Infantry, { troops: 100, op: 10 });
      for (const m of [mate, other]) { s.poke(unitArray(8) + m, b[0] + 2); s.poke(unitArray(9) + m, b[1]); }
      // The keys: [the menu or prompt, what to press there], in turn.
      const script: [string, number | 'b' | 'here'][] = [['UNIT', -1], ['SELECT TARGET', 'b'], ['ATTACK', 0], ['UNIT', -1], ['SELECT TARGET', 'here'], ['ATTACK', 2]];
      let step = 0;
      const over = (w: KeyWait): string | undefined => {
        const next = script[step];
        if (!next) return undefined;
        const [title, want] = next;
        if (w.kind === 'menu' && w.title === title) {
          const i = want === -1 ? w.options.indexOf('ATTACK') : (want as number);
          if (w.selected === i) { step++; return ' '; }
          return w.selected < i ? 'K' : 'J';
        }
        if (w.kind === 'cursor' && w.prompt === title) {
          const to: [number, number] = want === 'b' ? b : [w.x, w.y];
          if (w.x === to[0] && w.y === to[1]) { step++; return ' '; }
          return w.x < to[0] ? '6' : '4';
        }
        return undefined;
      };
      play(s, t, fixes, [{ kind: 'move', unit: u, at: a, path: [] }], over);
      expect(step).toBe(script.length);
      return [mate, other].map((m) => [s.peek(unitArray(8) + m), s.peek(unitArray(9) + m)]);
    };
    const { b } = setup();
    const ordered = [b[0] + 2, b[1]], none = [0, 63];
    expect(orders(only())).toEqual([ordered, none]);
    expect(orders(only('no-attack-square'))).toEqual([none, ordered]);
  }, 300_000);
});

describe.skipIf(!have)("rules fixes in the computer Highlord's objectives (module B)", () => {
  it('`neraka`: with Whitestone over 500 strong (with a dragon) near Neraka, more of its units fall back to defend it', () => {
    const g = originalGame('highlordObjectives');
    const t = loadMapTables(g.ram().slice(0x0b00, 0x0d80), originalFile('DRAW.F'));
    const base = g.state();
    // Whitestone's slots 20–25 around (38, 18), three squares from Neraka (41, 21): five
    // infantry of 200 and six dragons.
    const squares: [number, number][] = [[37, 18], [38, 18], [39, 18], [37, 19], [38, 19], [39, 19]];
    for (const [i, q] of squares.entries()) {
      removeUnit(base, t, WHITESTONE, 20 + i);
      put(base, t, WHITESTONE, 20 + i, q[0], q[1], i === 5 ? UnitType.Dragon : UnitType.Infantry, 15, { troops: i === 5 ? 6 : 200, quality: 6 });
    }
    /** The Highlord's units whose objective is within 2 squares of Neraka, after B. */
    const defenders = (fixes: FixSettings) => {
      const s = base.clone();
      const rnd = new ApplesoftRnd([0x80, 1, 3, 0x4f, 0x12] as Packed);
      const ctx: ModuleContext = { state: s, tables: t, rnd: () => rnd.next(), files: originalFile, fixes };
      const gen = computerObjectives(ctx);
      let ev = gen.next(0);
      for (let k = 0; !ev.done && k < 100; k++) ev = gen.next(32);
      let n = 0;
      for (let u = 0; u <= 254; u++) {
        if (s.peek(unitArray(7) + u) === 255 || s.peek(unitArray(6) + u) % 3 !== 0) continue;
        if (Math.max(Math.abs(s.peek(unitArray(8) + u) - 41), Math.abs(s.peek(unitArray(9) + u) - 21)) <= 2) n++;
      }
      return n;
    };
    expect(defenders(only('neraka'))).toBeGreaterThan(defenders(only()));
  }, 300_000);
});

describe.skipIf(!have || !haveOriginalGame('defending'))("core fixes in the computer Highlord's diplomacy (module E)", () => {
  it('`dragons-border`: with three dragons near their border, it courts Lemish when Lemish leans its way', () => {
    // The Highlord's diplomacy on turn 8 (computer), only Lemish (9) leaning its way, and
    // three Highlord dragons near (32, 19). The original's count reads past the list and
    // finds none, so it passes Lemish over; fixed, it tries, and here Lemish joins.
    const g = atDiplomacy(0);
    const t = loadMapTables(g.ram().slice(0x0b00, 0x0d80), originalFile('DRAW.F'));
    const base = g.state();
    for (let n = 0; n < 25; n++) if (Math.floor(base.peek(TU + 607 + n) / 50) === 2) base.poke(TU + 582 + n, n === 9 ? 200 : 60);
    for (const [i, q] of ([[31, 18], [32, 18], [33, 18]] as [number, number][]).entries()) {
      removeUnit(base, t, HIGHLORD, 30 + i);
      put(base, t, HIGHLORD, 30 + i, q[0], q[1], UnitType.Dragon, 12, { troops: 2, quality: 4 });
    }
    const lemish = (fixes: FixSettings) => {
      const s = base.clone();
      const rnd = new ApplesoftRnd([0x80, 1, 3, 0x4f, 0x12] as Packed);
      const ctx: ModuleContext = { state: s, tables: t, rnd: () => rnd.next(), files: originalFile, fixes };
      const gen = diplomacyPhase(ctx);
      let ev = gen.next(0);
      for (let k = 0; !ev.done && k < 200; k++) ev = gen.next(32);
      return Math.floor(s.peek(TU + 607 + 9) / 50); // 2 neutral, 0 the Highlord's ally
    };
    expect(lemish(only())).toBe(2);
    expect(lemish(only('dragons-border'))).toBe(0);
  }, 300_000);
});

describe.skipIf(!have || !haveOriginalGame('whitestoneMovingStart'))('rules fixes in the subversion phase (module K)', () => {
  // Whitestone's turn-8 subversion phase (human): one of its infantry on patrol, recalled onto an
  // empty fortified square (not a city) of its own nation that holds 2 of its infantry and 3 of
  // its griffons. With the recalled unit, that is 3 big units and 3 fliers: both limits broken
  // at once, a stacking count of 2 (docs/rules/subversion.md, Parts 11 and 12).
  const subversionPhase = fromTable(Module.Subversion);
  const FORTIFIED = [Terrain.Tower, Terrain.DwarvenFort, Terrain.Fortress] as number[];
  const setup = (infantry: number, griffons: number) => {
    const g = originalGame('whitestoneMovingStart');
    const s = g.state();
    const t = loadMapTables(g.ram().slice(0x0b00, 0x0d80), originalFile('DRAW.F'));
    s.poke(TU + 1, WHITESTONE);
    s.poke(UN + 21, 0);
    // No other unit on patrol, so the recalled one is the only one listed.
    for (let u = 0; u < 255; u++) if (s.peek(unitArray(2) + u) >= 128) s.poke(unitArray(2) + u, s.peek(unitArray(2) + u) - 128);
    const allied = (n: number) => Math.floor(s.peek(TU + 607 + n) / 50) === 1;
    const at = find(t, (x, y) => FORTIFIED.includes(terrainAt(s, x, y)) && countryAt(s, x, y) <= 24 && allied(countryAt(s, x, y))
      && unitsInSquare(s, t, x, y).length === 0);
    const nation = countryAt(s, at[0], at[1]);
    const inUse = (slot: number) => s.peek(SL + slot + 180) !== 255 && s.peek(UD + (slot + 180) * 4) <= t.maxX;
    const slots = Array.from({ length: 160 }, (_, i) => i).filter(inUse).slice(0, 6);
    const square = [...Array<UnitType>(infantry).fill(UnitType.Infantry), ...Array<UnitType>(griffons).fill(UnitType.Griffon)];
    for (const [i, type] of square.entries()) {
      removeUnit(s, t, WHITESTONE, slots[i]!);
      put(s, t, WHITESTONE, slots[i]!, at[0], at[1], type, nation, { troops: type === UnitType.Griffon ? 20 : 50, op: 10 });
    }
    // The recalled unit: the last slot's, taken off the map and sent on patrol as K does it.
    const slot = slots[5]!;
    const p = UD + (slot + 180) * 4;
    const icon = s.peek(p + 2) - 64 - 17;
    const unit = s.peek(SL + slot + 180);
    removeUnit(s, t, WHITESTONE, slot);
    writeUnit(s, unit, { ...readUnit(s, unit), type: UnitType.Infantry, nation, carrying: false, troops: 50, op: 10, moved: false, onPatrol: true });
    s.poke(unitArray(6) + unit, 3 * UnitType.Infantry + WHITESTONE);
    s.poke(unitArray(7) + unit, 255);
    s.poke(unitArray(9) + unit, icon);
    s.poke(SL + slot + 180, 255);
    return { s, t, at, unit };
  };
  /** Whether K places the unit there: REMOVE, the cursor to the square, REMOVE. */
  const placed = (infantry: number, griffons: number, fixes: FixSettings, originalBugs = false) => {
    const { s, t, at, unit } = setup(infantry, griffons);
    const rnd = new ApplesoftRnd([0x80, 1, 3, 0x4f, 0x12] as Packed);
    const ctx: ModuleContext = { state: s, tables: t, rnd: () => rnd.next(), files: originalFile, fixes, ...(originalBugs ? { originalBugs } : {}) };
    const gen = subversionPhase(ctx);
    const step = (key: string | number) => gen.next(typeof key === 'number' ? key : key.charCodeAt(0));
    let ev = gen.next(0);
    const wait = () => ev.value as KeyWait;
    expect(wait()).toMatchObject({ kind: 'menu', title: 'SUBVERSION', selected: 0 });
    ev = step(21); // → REMOVE
    ev = step(' ');
    // (One unit listed: the recall at once, its cursor.)
    for (let k = 0; k < 200; k++) {
      const w = wait();
      if (w.kind !== 'cursor') throw new Error(`a cursor wait expected, not ${JSON.stringify(w)}`);
      if (w.x === at[0] && w.y === at[1]) break;
      const dx = Math.sign(at[0] - w.x), dy = Math.sign(at[1] - w.y);
      const keys: Record<string, string> = { '0,-1': '8', '1,-1': '9', '1,0': '6', '1,1': '3', '0,1': '2', '-1,1': '1', '-1,0': '4', '-1,-1': '7' };
      ev = step(keys[`${dx},${dy}`]!);
    }
    ev = step(' ');
    expect(wait()).toMatchObject({ kind: 'menu', title: 'SUBVERSION', selected: 1 });
    ev = step(' '); // REMOVE: placed, or CANNOT PUT UNIT IN SQUARE
    const done = s.peek(unitArray(2) + unit) < 128;
    if (done) expect(unitsInSquare(s, t, at[0], at[1]).length).toBe(infantry + griffons + 1);
    return done;
  };

  it('`stack-limits`: a recall breaking both stacking limits at once is refused', () => {
    // (Controls: 1 infantry and 3 griffons, the fliers' limit alone, a count of 1, refused
    // either way; 1 infantry and 2 griffons, within both, placed either way.)
    expect(placed(1, 3, only())).toBe(false);
    expect(placed(1, 3, only('stack-limits'))).toBe(false);
    expect(placed(1, 2, only())).toBe(true);
    expect(placed(1, 2, only('stack-limits'))).toBe(true);
    // Both limits: placed as the original does with the fix off, refused with it on (the default).
    expect(placed(2, 3, only('stack-limits'))).toBe(false);
    expect(placed(2, 3, { core: false, rules: true })).toBe(false);
    expect(placed(2, 3, only())).toBe(true);
    // (The tests that follow the original: placed, whatever the fixes say.)
    expect(placed(2, 3, { core: true, rules: true }, true)).toBe(true);
  }, 300_000);
});
