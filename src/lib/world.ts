export type SourceKind = "mob" | "herb" | "ore" | "fish" | "pool";

/** A way to farm: one kind of source each, plus skinning, which kills mobs and skins them too. */
export type FarmKind = SourceKind | "skin";

export interface Zone {
  id: number;
  name: string;
  /** Fishing skill the zone's water needs, which its pools use too; absent when the game data names none. */
  fishing?: number;
  /** A zone Classic did not have, or did not use. */
  forever?: true;
}

export interface LootYield {
  /** Expected copper before shared rolls, including opened containers. */
  coin: number;
  loot: Loot;
}

interface SourceBase extends LootYield {
  id: number;
  name: string;
  /** Spawns per zone. Herb and ore nodes also carry how many appear there per hour, since only a few of their spots are up at once. */
  zones: [zoneId: number, spawns: number, perHour?: number][];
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
  /** What skinning one corpse yields, kept apart from its drops; absent when it cannot be skinned. */
  skin?: Loot;
}

export interface GatherNode extends SourceBase {
  kind: "herb" | "ore";
  skill: number;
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

/** What skinning a source yields, which is nothing for anything but a skinnable mob. */
export const skinsOf = (s: Source): Loot => (s.kind === "mob" && s.skin) || [];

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
