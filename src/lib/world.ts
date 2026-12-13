export type SourceKind = "mob" | "herb" | "ore";

export interface Zone {
  id: number;
  name: string;
}

interface SourceBase {
  id: number;
  name: string;
  zones: [zoneId: number, spawns: number][];
  loot: Loot;
  /** Shared loot tables this source rolls, with the expected number of rolls. */
  refs: [tableId: number, rolls: number][];
}

export interface Mob extends SourceBase {
  kind: "mob";
  level: [min: number, max: number];
  elite: boolean;
  hostile: boolean;
  /** Average coin per kill, in copper. */
  coin: number;
}

export interface GatherNode extends SourceBase {
  kind: "herb" | "ore";
  skill: number;
}

export type Source = Mob | GatherNode;

export type Loot = [itemId: number, expectedCount: number][];

export type Point = [x: number, y: number];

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
  lootTables: Record<number, Loot>;
  items: Record<number, Item>;
}
