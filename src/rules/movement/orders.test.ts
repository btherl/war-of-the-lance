// Module D's attack orders and items, checked against docs/rules/movement.md ("ATTACK: the attack
// orders", "ITEM"): SELECT TARGET and the ATTACK menu; TARGET and TARGET ALL with their writes and
// nothing else; ILLEGAL TARGET's three cases; NO ATTACK with `no-attack-square` both ways, and the
// stray read of an empty listing with `strayRead`, `usrRead`, both and neither; ITEM's givers,
// TRANSFER TO UNIT? (its `unit` field), NO, YES and EXIT, and every row of the transfer's table.

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { KeyWait } from '../../engine/api';
import { SL, UN } from '../../engine/state/block';
import {
  arr, at, clearLine, KEY, last, LEFT, menuText, message, RIGHT, run, setup, SP, unit, type UnitFields,
} from './fixture';

afterEach(() => vi.restoreAllMocks());

const json = (w: unknown) => JSON.stringify(w);
type Prep = (st: Parameters<NonNullable<Parameters<typeof setup>[1]>>[0]) => void;
const UNIT_MENU = (selected: number, options = ['MOVE', 'EXIT', 'ATTACK', 'NEXT', 'ITEM']): KeyWait => ({ kind: 'menu', title: 'UNIT', options, selected });
const CURSOR = (x: number, y: number): KeyWait => ({ kind: 'cursor', prompt: 'MOVE CURSOR', x, y });
const SELECT = (x: number, y: number): KeyWait => ({ kind: 'cursor', prompt: 'SELECT TARGET', x, y });
const ATTACK = (selected: number): KeyWait => ({ kind: 'menu', title: 'ATTACK', options: ['TARGET', 'TARGET ALL', 'NO ATTACK', 'EXIT'], selected });
/** GET on the lone unit at (41, 21), then ATTACK. */
const TO_ATTACK = [RIGHT, SP, RIGHT, RIGHT, SP];
const me = (f: UnitFields = {}): Prep => (st) => unit(st, 12, { slot: 7, at: [41, 21], a8: 5, a9: 6, ...f });
const orders = (st: { peek(a: number): number }, u: number) => [st.peek(arr(8, u)), st.peek(arr(9, u))];
const stateWrites = (fx: { writes: [number, number][] }, from: number) => fx.writes.slice(from).map(([a, v]) => [a, v]);

describe('module D: SELECT TARGET and the ATTACK menu', () => {
  it('SELECT TARGET is a cursor wait that moves the cursor; then the ATTACK menu, TARGET ALL selected', () => {
    const fx = setup({}, me());
    const r = run(fx, [...TO_ATTACK, KEY.E, SP]);
    expect(r.waits.slice(-3).map(json)).toEqual([SELECT(41, 21), SELECT(42, 21), ATTACK(1)].map(json));
  });

  it('the ATTACK menu is drawn on row 23 after the line is cleared, and the bottom line after it', () => {
    const fx = setup({ screen: true }, me());
    run(fx, TO_ATTACK);
    const n = fx.log.length;
    const fy = setup({ screen: true }, me());
    run(fy, [...TO_ATTACK, SP]);
    const got = fy.log.slice(n);
    expect(got.slice(0, 3)).toEqual([...at(23, 1), ['spc', 39]]);
    expect(got.slice(3, 3 + 24)).toEqual([
      ...at(23, 1), ...menuText(21), ['normal'],
      ['inverse'], ...at(23, 9), ...menuText(22), ['normal'],
      ...at(23, 21), ...menuText(23), ['normal'],
      ...at(23, 32), ...menuText(24), ['normal'],
    ].slice(0, 24));
  });

  it('EXIT goes back to the unit menu, EXIT selected, nothing written', () => {
    const fx = setup({}, me());
    run(fx, [...TO_ATTACK, SP]);
    const n = fx.writes.length;
    const fy = setup({}, me());
    const r = run(fy, [...TO_ATTACK, SP, RIGHT, RIGHT, SP]);
    expect(json(last(r.waits))).toBe(json(UNIT_MENU(1)));
    expect(fy.writes.length).toBe(n);
  });
});

describe('module D: TARGET and TARGET ALL', () => {
  const two: Prep = (st) => {
    me()(st);
    unit(st, 13, { slot: 8, at: [41, 21], a8: 7, a9: 8 });
    unit(st, 40, { owner: 1, slot: 3, at: [42, 22], a8: 9, a9: 10 });
  };

  it('TARGET gives the order to the selected unit alone (only its two bytes written), then the cursor on its square', () => {
    const fx = setup({}, two);
    // GET opens the square's list: the first unit, then ATTACK.
    run(fx, [RIGHT, SP, SP, RIGHT, RIGHT, SP, KEY.SE, SP]);
    const n = fx.writes.length;
    const fy = setup({}, two);
    const r2 = run(fy, [RIGHT, SP, SP, RIGHT, RIGHT, SP, KEY.SE, SP, LEFT, SP]);
    // The target's listing (its first UN byte), then the two order bytes.
    expect(stateWrites(fy, n)).toEqual([[UN, 3], [arr(8, 12), 42], [arr(9, 12), 22]]);
    expect(orders(fy.st, 13)).toEqual([7, 8]);
    expect(orders(fy.st, 40)).toEqual([9, 10]);
    expect(json(last(r2.waits))).toBe(json(CURSOR(41, 21)));
  });

  it('TARGET ALL gives it to every unit of the attacker\'s square', () => {
    const fy = setup({}, two);
    const r = run(fy, [RIGHT, SP, SP, RIGHT, RIGHT, SP, KEY.SE, SP, SP]);
    expect(orders(fy.st, 12)).toEqual([42, 22]);
    expect(orders(fy.st, 13)).toEqual([42, 22]);
    expect(orders(fy.st, 40)).toEqual([9, 10]);
    expect(json(last(r.waits))).toBe(json(CURSOR(41, 21)));
  });

  it('TARGET ALL with eleven units in the square reaches all of them', () => {
    const fy = setup({}, (st) => {
      for (let i = 0; i < 11; i++) unit(st, 12 + i, { slot: 7 + i, at: [41, 21], type: 7 });
      unit(st, 40, { owner: 1, slot: 3, at: [40, 20] });
    });
    run(fy, [RIGHT, SP, SP, RIGHT, RIGHT, SP, KEY.NW, SP, SP]);
    for (let i = 0; i < 11; i++) expect(orders(fy.st, 12 + i)).toEqual([40, 20]);
  });

  for (const [what, prep, key] of [
    ['an empty square', me(), KEY.E],
    ['a square of its own side', (st) => { me()(st); unit(st, 13, { slot: 8, at: [42, 21] }); }, KEY.E],
    ['an enemy two squares away', (st) => { me()(st); unit(st, 40, { owner: 1, slot: 3, at: [43, 21] }); }, KEY.E],
  ] as [string, Prep, number][]) {
    it(`ILLEGAL TARGET on ${what}: said, the message, the unit menu with EXIT selected`, () => {
      const keys = what.includes('two') ? [...TO_ATTACK, key, key, SP, LEFT, SP] : [...TO_ATTACK, key, SP, LEFT, SP];
      const fx = setup({ screen: true }, prep);
      const r = run(fx, keys);
      expect(fx.said).toEqual(['ILLEGAL TARGET!!']);
      expect(json(last(r.waits))).toBe(json(UNIT_MENU(1)));
      const i = fx.log.findIndex((c) => c[0] === 'print' && c[1] === 'ILLEGAL TARGET!!');
      expect(fx.log.slice(i - 6, i + 8)).toEqual(message('ILLEGAL TARGET!!'));
      expect(orders(fx.st, 12)).toEqual([5, 6]);
    });
  }

  it('the target may be diagonal', () => {
    const fx = setup({}, (st) => { me()(st); unit(st, 40, { owner: 1, slot: 3, at: [40, 22] }); });
    run(fx, [...TO_ATTACK, KEY.SW, SP, LEFT, SP]);
    expect(orders(fx.st, 12)).toEqual([40, 22]);
    expect(fx.said).toEqual([]);
  });
});

describe('module D: NO ATTACK', () => {
  // After ILLEGAL TARGET on an enemy two squares away, the last listing is the enemy's square.
  const prep: Prep = (st) => {
    me()(st);
    unit(st, 13, { slot: 8, at: [41, 21], type: 7, a8: 7, a9: 8 });
    unit(st, 40, { owner: 1, slot: 3, at: [43, 21], a8: 9, a9: 10 });
  };
  const keys = [RIGHT, SP, SP, RIGHT, RIGHT, SP, KEY.E, KEY.E, SP, LEFT, SP, RIGHT, SP, SP, RIGHT, SP];

  it('with `no-attack-square` on, clears the orders of every unit in the attacker\'s square, and nothing else', () => {
    const fx = setup({ fixes: { 'no-attack-square': true } }, prep);
    run(fx, keys.slice(0, -1));
    const n = fx.writes.length;
    const fy = setup({ fixes: { 'no-attack-square': true } }, prep);
    const r = run(fy, keys);
    expect(stateWrites(fy, n)).toEqual([[arr(8, 12), 0], [arr(9, 12), 63], [arr(8, 13), 0], [arr(9, 13), 63]]);
    expect(orders(fy.st, 40)).toEqual([9, 10]);
    expect(json(last(r.waits))).toBe(json(CURSOR(41, 21)));
  });

  for (const o of [{ fixes: { 'no-attack-square': false } }, { originalBugs: true }, { fixes: { rules: false } }]) {
    it(`with the fix off (${json(o)}), clears the orders of the last listing's units: the enemy's square`, () => {
      const fy = setup(o, prep);
      run(fy, keys);
      expect(orders(fy.st, 40)).toEqual([0, 63]);
      expect(orders(fy.st, 12)).toEqual([5, 6]);
      expect(orders(fy.st, 13)).toEqual([7, 8]);
    });
  }

  it('the fix on lists the attacker\'s whole square, past eleven units', () => {
    const fy = setup({ fixes: { 'no-attack-square': true } }, (st) => {
      for (let i = 0; i < 13; i++) unit(st, 12 + i, { slot: 7 + i, at: [41, 21], type: 7, a8: 5, a9: 6 });
    });
    run(fy, [RIGHT, SP, SP, RIGHT, RIGHT, SP, SP, RIGHT, SP]);
    for (let i = 0; i < 13; i++) expect(orders(fy.st, 12 + i)).toEqual([0, 63]);
  });

  describe('the stray read: a step into an empty square, then NO ATTACK with the fix off', () => {
    // GET's listing leaves UN+0 = 7 (the unit's slot); the step's listing of (42, 21) is empty
    // (stackSide 255): a = SL + 7 + 180 * 255, wrapped.
    const a = (SL + 7 + 180 * 255) & 0xffff;
    const prep2: Prep = (st) => {
      me()(st);
      unit(st, 30, { a8: 11, a9: 12 });
    };
    const keys2 = [RIGHT, SP, SP, KEY.E, SP, SP, RIGHT, SP, SP, RIGHT, SP];

    it('the address is $8D49', () => expect(a).toBe(0x8d49));

    it('without `strayRead`: nothing read or written, the selected unit kept', () => {
      const fx = setup({ fixes: { 'no-attack-square': false }, impact: true }, prep2);
      run(fx, keys2.slice(0, -1));
      const n = fx.writes.length;
      const fy = setup({ fixes: { 'no-attack-square': false }, impact: true }, prep2);
      const r = run(fy, keys2);
      expect(fy.st.peek(UN)).toBe(7);
      expect(stateWrites(fy, n)).toEqual([]);
      expect(fy.ev.filter((e) => e[0] === 'impact')).toEqual([]);
      expect(json(last(r.waits))).toBe(json(CURSOR(42, 21)));
    });

    it('`usrRead` alone reads nothing', () => {
      const usrRead = vi.fn(() => 30);
      const fy = setup({ fixes: { 'no-attack-square': false }, usrRead }, prep2);
      run(fy, keys2);
      expect(usrRead).not.toHaveBeenCalled();
      expect(orders(fy.st, 30)).toEqual([11, 12]);
    });

    it('with `strayRead`: that unit\'s orders cleared, and the impact', () => {
      const strayRead = vi.fn(() => 30);
      const fx = setup({ fixes: { 'no-attack-square': false }, strayRead, impact: true }, prep2);
      run(fx, keys2.slice(0, -1));
      const n = fx.writes.length;
      const fy = setup({ fixes: { 'no-attack-square': false }, strayRead, impact: true }, prep2);
      run(fy, keys2);
      expect(strayRead).toHaveBeenLastCalledWith(a);
      expect(stateWrites(fy, n)).toEqual([[arr(8, 30), 0], [arr(9, 30), 63]]);
      expect(fy.ev.filter((e) => e[0] === 'impact')).toEqual([['impact', 'D no attack', true]]);
    });

    it('an unchanged unit reports no impact', () => {
      const fy = setup({ fixes: { 'no-attack-square': false }, strayRead: () => 31, impact: true }, (st) => {
        prep2(st);
        unit(st, 31, { a8: 0, a9: 63 });
      });
      run(fy, keys2);
      expect(fy.ev.filter((e) => e[0] === 'impact')).toEqual([['impact', 'D no attack', false]]);
    });

    it('with both, `usrRead` gives the unit', () => {
      const strayRead = vi.fn(() => 30);
      const usrRead = vi.fn(() => 31);
      const fy = setup({ fixes: { 'no-attack-square': false }, strayRead, usrRead }, (st) => {
        prep2(st);
        unit(st, 31, { a8: 1, a9: 2 });
      });
      run(fy, keys2);
      expect(usrRead).toHaveBeenCalledWith(a);
      expect(strayRead).not.toHaveBeenCalled();
      expect(orders(fy.st, 31)).toEqual([0, 63]);
      expect(orders(fy.st, 30)).toEqual([11, 12]);
    });

    it('with the fix on, the attacker\'s square instead: the stray read not made', () => {
      const strayRead = vi.fn(() => 30);
      const fy = setup({ fixes: { 'no-attack-square': true }, strayRead }, prep2);
      run(fy, keys2);
      expect(strayRead).not.toHaveBeenCalled();
      expect(orders(fy.st, 12)).toEqual([0, 63]);
      expect(orders(fy.st, 30)).toEqual([11, 12]);
    });
  });
});

describe('module D: ITEM', () => {
  /** GET on the giver at (41, 21), then ITEM. */
  const TO_ITEM = [RIGHT, SP, RIGHT, RIGHT, RIGHT, RIGHT, SP];
  const giver = (item: number): Prep => (st) => unit(st, 12, { slot: 7, at: [41, 21], item, quality: 4, troops: 300 });
  const TRANSFER = (selected: number, u: number): KeyWait => ({ kind: 'menu', title: 'TRANSFER TO UNIT?', options: ['NO', 'YES', 'EXIT'], selected, unit: u } as KeyWait);
  const itemOf = (st: { peek(a: number): number }, u: number) => (st.peek(arr(1, u)) & 127) % 15;

  for (const item of [0, 4, 14]) {
    it(`a giver holding ${item} gets the unit menu again, EXIT selected, nothing written`, () => {
      const fx = setup({}, (st) => { giver(item)(st); unit(st, 13, { slot: 8, at: [42, 21] }); });
      run(fx, TO_ITEM.slice(0, -1));
      const n = fx.writes.length;
      const fy = setup({}, (st) => { giver(item)(st); unit(st, 13, { slot: 8, at: [42, 21] }); });
      const r = run(fy, TO_ITEM);
      expect(json(last(r.waits))).toBe(json(UNIT_MENU(1)));
      expect(fy.writes.length).toBe(n);
    });
  }

  it('with no other unit within range, the unit menu again', () => {
    const fy = setup({}, (st) => { giver(1)(st); unit(st, 13, { slot: 8, at: [47, 21] }); });
    const r = run(fy, TO_ITEM);
    expect(json(last(r.waits))).toBe(json(UNIT_MENU(1)));
  });

  it('asks about each candidate with an empty hand, NO first, with its `unit`; skips holders and fleets to dragons', () => {
    const fy = setup({}, (st) => {
      giver(2)(st);
      unit(st, 13, { slot: 8, at: [42, 21], item: 3 });
      unit(st, 14, { slot: 9, at: [42, 22], type: 3 });
      unit(st, 15, { slot: 10, at: [43, 21], item: 4 });
      unit(st, 16, { slot: 11, at: [41, 22] });
    });
    const r = run(fy, [...TO_ITEM, SP, SP]);
    const asked = r.waits.filter((w) => w.kind === 'menu' && w.title === 'TRANSFER TO UNIT?') as { unit?: number }[];
    expect(asked.map((w) => w.unit).sort()).toEqual([15, 16]);
    expect(json(asked[0])).toBe(json(TRANSFER(0, asked[0]!.unit!)));
    // After the last NO, back to the giver: the unit menu, MOVE selected.
    expect(json(last(r.waits))).toBe(json(UNIT_MENU(0)));
    expect(itemOf(fy.st, 12)).toBe(2);
  });

  it('EXIT ends the questions: the giver keeps its item', () => {
    const fy = setup({}, (st) => {
      giver(2)(st);
      unit(st, 15, { slot: 10, at: [43, 21] });
      unit(st, 16, { slot: 11, at: [41, 22] });
    });
    const r = run(fy, [...TO_ITEM, RIGHT, RIGHT, SP]);
    expect(json(last(r.waits))).toBe(json(UNIT_MENU(0)));
    expect(new Set(r.waits.filter((w) => w.kind === 'menu' && w.title === 'TRANSFER TO UNIT?').map((w) => (w as { unit?: number }).unit)).size).toBe(1);
    expect(itemOf(fy.st, 12)).toBe(2);
  });

  it('TRANSFER TO UNIT? is drawn after the candidate\'s panel: inverse prompt, then NO, YES, EXIT', () => {
    const prep: Prep = (st) => { giver(2)(st); unit(st, 16, { slot: 11, at: [41, 22] }); };
    const fx = setup({ screen: true }, prep);
    run(fx, [...TO_ITEM, SP]);
    const i = fx.log.findIndex((c) => c[0] === 'print' && c[1] === 'TRANSFER TO UNIT?');
    expect(fx.log.slice(i - 3, i + 4)).toEqual([...at(24, 1), ['inverse'], ['print', 'TRANSFER TO UNIT?'], ['normal'], ['print', '  '], ['inverse']]);
    expect(fx.log.slice(i + 4, i + 4 + 20)).toEqual([
      ...at(24, 20), ...menuText(19), ['normal'],
      ...at(24, 25), ...menuText(20), ['normal'],
      ...at(24, 30), ...menuText(24), ['normal'],
    ].slice(0, 20));
    void clearLine;
  });

  // The transfer's table: the giver's item, what it gives, keeps, and a receiver's 0, 4 and 14 after.
  const TABLE: [number, number, number, number, number][] = [
    [1, 1, 0, 1, 5], [2, 2, 0, 2, 6], [3, 3, 0, 3, 7],
    [5, 1, 4, 1, 5], [6, 2, 4, 2, 6], [7, 3, 4, 3, 7],
    [8, 9, 4, 9, 8], [9, 9, 0, 9, 8], [10, 9, 14, 9, 8],
    [11, 1, 14, 1, 5], [12, 2, 14, 2, 6], [13, 3, 14, 3, 7],
  ];
  const ARMOUR: Record<number, number> = { 1: 11, 2: 12, 3: 13, 9: 10 };
  for (const [given, , keeps, to0, to4] of TABLE) {
    it(`item ${given}: the giver keeps ${keeps}; a receiver's 0 becomes ${to0}, 4 ${to4}, 14 ${ARMOUR[to0]}; troops' high bit and quality kept`, () => {
      for (const [had, want] of [[0, to0], [4, to4], [14, ARMOUR[to0]!]] as const) {
        const fy = setup({}, (st) => {
          giver(given)(st);
          unit(st, 16, { slot: 11, at: [41, 22], item: had, quality: 2, troops: 260 });
        });
        const r = run(fy, [...TO_ITEM, RIGHT, SP]);
        if (had !== 0 && had !== 4 && had !== 14) throw new Error('bad case');
        expect(fy.st.peek(arr(1, 16))).toBe(want + 30 + 128);
        expect(fy.st.peek(arr(1, 12))).toBe(keeps + 60 + 128);
        expect(json(last(r.waits))).toBe(json(UNIT_MENU(0)));
      }
    });
  }

  it('a giver holding 4 or 14 is never asked about as a receiver, and the search sees the moving side only', () => {
    const fy = setup({}, (st) => {
      giver(1)(st);
      unit(st, 40, { owner: 1, slot: 3, at: [42, 21] });
      unit(st, 16, { slot: 11, at: [41, 22] });
    });
    const r = run(fy, [...TO_ITEM, SP]);
    const asked = r.waits.filter((w) => w.kind === 'menu' && w.title === 'TRANSFER TO UNIT?') as { unit?: number }[];
    expect(asked.map((w) => w.unit)).toEqual([16]);
  });
});
