export type SourceKind = "mob" | "herb" | "ore";

export interface Zone {
  id: number;
  name: string;
}

export interface Source {
  kind: SourceKind;
  id: number;
  name: string;
  /** Mob level range, or required gathering skill as [skill, skill]. */
  level: [number, number];
  elite: boolean;
  hostile: boolean;
  /** Average coin per kill, in copper. */
  coin: number;
  zones: [zoneId: number, spawns: number][];
  loot: [itemId: number, expectedCount: number][];
}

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
  items: Record<number, Item>;
}
