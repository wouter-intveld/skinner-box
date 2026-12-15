export type SourceKind = "mob" | "herb" | "ore" | "fish" | "pool";

export interface Zone {
  id: number;
  name: string;
  /** Fishing skill the zone's water needs, which its pools use too; absent when the game data names none. */
  fishing?: number;
  /** Border loops in percent of the zone map, for zones Wowhead has no Classic map image of; the map draws them instead. */
  outline?: Point[][];
}

export interface LootYield {
  /** Expected copper before shared rolls, including opened containers. */
  coin: number;
  loot: Loot;
}

interface SourceBase extends LootYield {
  id: number;
  name: string;
  zones: [zoneId: number, spawns: number][];
  /** Shared loot tables this source rolls, with the expected number of rolls. */
  refs: [tableId: number, rolls: number][];
}

export interface Mob extends SourceBase {
  kind: "mob";
  level: [min: number, max: number];
  elite: boolean;
  hostile: boolean;
  /** Seconds before a killed spawn comes back, from the average respawns per hour of its classic-db spawns. */
  respawn: number;
  /** No regular spawn is known (event and summoned mobs), so rankings leave it out. */
  unranked?: true;
}

export interface GatherNode extends SourceBase {
  kind: "herb" | "ore";
  skill: number;
  /** Seconds before a gathered node comes back, averaged as for mobs. */
  respawn: number;
  /** Only one node is up in a zone at a time, however many positions it can take. */
  onePerZone?: true;
}

/** Open water in one area (a zone or a subzone). Loot is per catch; `zones` holds the parent zone with one spawn. */
export interface FishingArea extends SourceBase {
  kind: "fish";
  /** Fishing skill the area needs; it can be negative, which only raises the catch chance at low skill. */
  skill: number;
  /** Where a subzone lies on its zone map; absent for a whole zone and for subzones the map does not outline. */
  rect?: Rect;
}

/** A fishing pool. Loot is per pool, all its catches together; it needs the fishing skill of the zone it spawns in. */
export interface FishingPool extends SourceBase {
  kind: "pool";
  /** Average catches before the pool disappears. */
  catches: number;
}

export type Source = Mob | GatherNode | FishingArea | FishingPool;

export type Loot = [itemId: number, expectedCount: number][];

export type Point = [x: number, y: number];

/** A rectangle in percent of the zone map, like `Point`. */
export type Rect = [left: number, top: number, right: number, bottom: number];

/** Spawn points in one zone, in percent of the zone map, keyed by `sourceKey`. */
export type ZoneSpawns = Record<string, Point[]>;

export const QUALITY_COLORS = ["#9d9d9d", "#ffffff", "#1eff00", "#0070dd", "#a335ee", "#ff8000"];

export const sourceKey = (s: Pick<Source, "kind" | "id">) => `${s.kind}:${s.id}`;

export interface Item {
  name: string;
  quality: number;
  vendor: number;
  soulbound: boolean;
  bonding: number;
  unique: boolean;
  cls: number;
  sub: number;
  slot: number;
  level: number;
  requiredLevel: number;
  armor: number;
  block: number;
  /** Weapon damage [min, max, school]; speed in milliseconds. */
  damage?: [number, number, number];
  speed: number;
  stats: [type: number, value: number][];
  resistances: [school: number, value: number][];
  durability: number;
  bagSlots: number;
  randomEnchant: boolean;
  description: string;
}

export interface World {
  source: string;
  zones: Zone[];
  sources: Source[];
  lootTables: Record<number, LootYield>;
  items: Record<number, Item>;
}
