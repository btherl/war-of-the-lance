// The combat model's types: a land battle's units and circumstances in, its results out (the
// model itself is src/rules/combat/model.ts, for the site's combat page and the computer Whitestone).
// No rule lives here: each comment says what a field means, never how it is worked out. The
// rules are docs/rules/combat.md's.

export enum UnitType { Infantry, Cavalry, Fleet, Pegasus, Griffon, Dragon, Citadel, Leader, Draconian, Wizard }

/** Terrain codes (docs/state-layout.md). */
export enum Terrain {
  Grassland, Steppe, Forest, Mountain, MountainPass, Tunnel, TunnelEntrance, River, Stream,
  PortCity, Coast, Sea, Maelstrom, Glacier, Tower, DwarvenFort, Fortress, Bridge,
  FortifiedCity, Marsh, Desert,
}

/** Races that matter in battle (U4 bits 0–4; 22 is none). */
export const Race = { Ogre: 9, Human: 10, Dwarf: 12, Elf: 13, Kender: 14, None: 22 } as const;

/**
 * Item codes (U1 low bits): 1 gnome device, 2 dragon orb, 3 medallion, 4 banner, 5–8 gnome,
 * orb, medallion or lance with a banner, 9 lance, 10–13 lance, gnome, orb or medallion with
 * armour, 14 armour.
 */
export const Item = {
  None: 0, Gnome: 1, Orb: 2, Medallion: 3, Banner: 4, GnomeBanner: 5, OrbBanner: 6, MedallionBanner: 7,
  LanceBanner: 8, Lance: 9, LanceArmour: 10, GnomeArmour: 11, OrbArmour: 12, MedallionArmour: 13, Armour: 14,
} as const;

/** One unit in a battle. */
export interface CombatUnit {
  type: UnitType;
  /** Troops; for dragons, the number of dragons. */
  troops: number;
  /** 0–7. */
  quality: number;
  /** Its item code (Item). Default none. */
  item?: number;
  /** 0–24. */
  fatigue?: number;
  /** Its race (Race). */
  race?: number;
  /** The unit's own digging in, 0–7 (defenders). */
  fort?: number;
  /** Operation points left. Default 1. */
  op?: number;
  /** A leader's rating, 0–9. */
  rating?: number;
  /** An attacker's own square: its terrain, and its map tile (19–22 are bridges). */
  terrain?: Terrain;
  tile?: number;
}

/** 0 Highlord, 1 Whitestone. */
export type Side = 0 | 1;

/** One land battle: the units on each side and the circumstances. */
export interface Battle {
  /** The attacking side; the defenders are the other. */
  attacker: Side;
  attackers: CombatUnit[];
  defenders: CombatUnit[];
  /** The defenders' square. */
  terrain: Terrain;
  /** 0 retreat, 1 stand, 2 counterattack. */
  defOrder: number;
  /** 0 retreat, 1 light, 2 heavy. */
  attOrder: number;
  /** Dragon orders: 0 Dragon Fear, 1 Attack. */
  defDragons?: number;
  attDragons?: number;
  /** Level of play, 1–5 (3: even). */
  level?: number;
  /** The game turn. Default 8. */
  turn?: number;
  /** The turn's modifier (UN+28). Default 0. */
  event?: number;
  /** The defender's strength in percent when surrounded (module F's TU+632). Default 100. */
  surround?: number;
  /** Which sides the computer plays. */
  computer?: [boolean, boolean];
  /** Whether the attacker would advance after a win (the ADVANCE? answer). Default yes. */
  advance?: boolean;
  /** The rules bug fix `retreat` (src/engine/fixes.ts) is on. Default off, as in the original. */
  fixRetreat?: boolean;
}

/** One unit's part in a battle's result. */
export interface UnitResult {
  /** Its strength in the battle. */
  strength: number;
  /** The troops it lost. */
  loss: number;
  /** Its troops after the battle. */
  troopsAfter: number;
  /** It was eliminated. */
  eliminated: boolean;
  /** Its fatigue after the battle. */
  fatigueAfter: number;
  /** Its quality went up. */
  qualityUp: boolean;
  /** A dragon turned away by a dragon orb. */
  turnedAway: boolean;
}

/** A battle's result. */
export interface BattleResult {
  /** Each side's bonus in percent. */
  defBonus: number;
  attBonus: number;
  /** Each side's strength. */
  defStrength: number;
  attStrength: number;
  /** The odds in percent. */
  odds: number;
  /** The side losses before they are spread over the units. */
  defLoss: number;
  attLoss: number;
  /** The defender was destroyed outright. */
  destroyed: boolean;
  /** 0 when no gnome device is in the battle; 1 failed, 2 doubled. */
  gnome: 0 | 1 | 2;
  defenders: UnitResult[];
  attackers: UnitResult[];
  /** Whether each side retreats. */
  defRetreats: boolean;
  attRetreats: boolean;
  /**
   * If the defender retreated and the attacker may advance: the chance in percent that the
   * attackers attack again once one of them has moved in; otherwise 0.
   */
  attackAgain: number;
}

/** One step of a unit's strength, for showing how it is built up. */
export interface StrengthStep {
  label: string;
  value: number;
}

/**
 * A battle's circumstances for one unit's strength: the battle without its units, the unit's
 * role (0 defending, 1 attacking), the enemy's lances, and how a gnome device went (0 none,
 * 1 failed, 2 doubled).
 */
export type StrengthBattle = Omit<Battle, 'attackers' | 'defenders'> & { role: 0 | 1; enemyLances?: number; gnome?: 0 | 1 | 2 };

/** The combat model's functions. */
export interface CombatModel {
  /** Whether terrain `t` is a fortified square. */
  isFortified(t: number): boolean;
  /** The defender's terrain bonus in percent on terrain `t`. */
  terrainBonus(t: number): number;
  /** Module F's side bonus in percent for these units, with or without their dragons ordered to attack. */
  sideBonus(list: CombatUnit[], dragonsAttack: boolean): number;
  /** One unit's strength, step by step, in these circumstances (no orb). */
  strengthSteps(u: CombatUnit, b: StrengthBattle): StrengthStep[];
  /** Resolves one battle, drawing on `rnd`. */
  resolve(b: Battle, rnd: () => number): BattleResult;
  /** The loss percentage for a posture: 3 × the defender's order + the attacker's order. */
  postureLossPercent(posture: number): number;
}
