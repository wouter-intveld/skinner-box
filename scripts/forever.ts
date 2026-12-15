// Counts recorded in WoW Forever, blended into the classic-db rates: mob drops from forever-db's master `forever.json`,
// and open-water catches from AzerothAngler (Wowhead's Forever fishing data).
//
// Both count how often a kill or catch held the item, not how many units it held, so a Forever rate times the item's
// average classic-db stack size is an expected count. A classic-db rate counts as PRIOR_KILLS kills or catches, or as
// many as MIN_SIGHTINGS expected sightings take for a rare item: with few recorded it dominates, and the Forever rate
// takes over as they add up. On average the blend equals the classic-db rate at any number of kills, so a single lucky
// drop no longer lifts a rare item.

import type { LootRow } from "./loot";
import type { Point } from "../src/lib/world";

/** Counts per item id: [corpses that held the item, corpses looted]. */
export type Seen = Record<string, [drops: number, corpses: number]>;

/** The tables of forever-db's `forever.json` the build reads. Ids are object keys, so they are strings. */
export interface ForeverDb {
  meta: { build: string };
  /** Per mob as `c<id>`. */
  seen: Record<string, Seen>;
  /** Per mob: average copper per kill, smallest pile, largest pile, kills. */
  gold: Record<string, [average: number, min: number | null, max: number | null, kills: number]>;
  /** Levels and rank are null for about a quarter of the NPCs, and a few have no name. */
  npc: Record<string, [name: string | null, title: string | null, minLevel: number | null, maxLevel: number | null, rank: number | null]>;
  /** NPCs friendly to a faction: "A", "H" or "AH". */
  nfac: Record<string, string>;
  /** Map spots per `c<id>` and UiMap id, as x, y pairs from 0 to 1000. */
  spz: Record<string, Record<string, number[]>>;
  /** Zones by area id, with their UiMap id and their outline loops on that map, as x, y pairs from 0 to 1000. */
  zbord: Record<string, { ui?: number; m?: number[][] }>;
  /** UiMaps: name, parent map, map type (3 is a zone). */
  umap: Record<string, [name: string, parent: number, type: number]>;
  /** About a sixth of the items have no name, quality or levels. */
  item: Record<
    string,
    [name: string | null, quality: number | null, requiredLevel: number | null, itemLevel: number | null, cls: number | null, sub: number | null, slot: number | null]
  >;
  iprice: Record<string, [buy: number, sell: number]>;
  iinfo: Record<string, [bonding: number, stack: number, maxCount: number, bagSlots: number, speed: number]>;
}

/** AzerothAngler's catches per zone, the parts the build reads. Zone ids are area ids, as in classic-db. */
export interface CatchRates {
  /** `skill` is the fishing skill the zone's open water needs, when known. */
  zones: Record<string, { totalCatches: number; skill: number | null }>;
  /** Per item id: catches of that item in each zone. */
  ratesByFish: Record<string, { zoneId: number; count: number }[]>;
}

/** A fish AzerothAngler tracks; `school` fish and fish in `pool` water also come from pools. */
export interface CatchFish {
  itemId: number;
  kind: "fish" | "school" | "trophy" | "treasure";
  /** The lowest fishing skill that catches this fish anywhere. */
  skill: number;
  spots: { water: "inland" | "coastal" | "pool" | "school" }[];
}

export const PRIOR_KILLS = 20;
/** Expected sightings a classic-db rate counts as at least. */
export const MIN_SIGHTINGS = 3;

/** Corrections smaller than this share of the classic-db count are left out: they say nothing and only cost bytes. */
export const MIN_CHANGE = 0.01;

/** How many kills or catches a classic-db rate counts as in the blend. */
export const priorWeight = (rate: number) => (rate > 0 ? Math.max(PRIOR_KILLS, MIN_SIGHTINGS / rate) : PRIOR_KILLS);
/** Kills a mob classic-db does not know needs before its Forever counts are used on their own. */
export const MIN_KILLS = 20;
/** Catches a zone needs before its recorded mix counts, as AzerothAngler marks thinner zones. */
export const MIN_CATCHES = 200;

/** Average of `total` over `count` kills, with `prior` counting as PRIOR_KILLS kills. */
export const blend = (total: number, count: number, prior: number) => (total + PRIOR_KILLS * prior) / (count + PRIOR_KILLS);

/** Corpses behind a mob's counts: the most any of its items was counted over. */
export const killsOf = (seen: Seen) => Math.max(0, ...Object.values(seen).map(([, corpses]) => corpses));

/** Average stack per item over the classic-db rows that drop it directly. */
export function averageStacks(rows: LootRow[]): Map<number, number> {
  const sums = new Map<number, [sum: number, rows: number]>();
  for (const r of rows) {
    if (r.minOrRef <= 0) continue;
    const [sum, n] = sums.get(r.item) ?? [0, 0];
    sums.set(r.item, [sum + (r.minOrRef + r.max) / 2, n + 1]);
  }
  return new Map([...sums].map(([item, [sum, n]]) => [item, sum / n]));
}

/**
 * What to add to classic-db's expected count per item (`classic`: own loot and shared tables together) to reach the
 * blend with Forever's counts, for the items `counts` accepts. An item Forever never saw counts as seen in none of
 * the kills, which moves a rare item barely, since its classic-db rate counts for many kills.
 */
export function lootCorrections(
  classic: Map<number, number>,
  stacks: Map<number, number>,
  seen: Seen,
  counts: (item: number) => boolean,
): Map<number, number> {
  const kills = killsOf(seen);
  const out = new Map<number, number>();
  for (const item of new Set([...classic.keys(), ...Object.keys(seen).map(Number)])) {
    if (!counts(item)) continue;
    const stack = stacks.get(item) ?? 1;
    const expected = classic.get(item) ?? 0;
    const [drops, corpses] = seen[item] ?? [0, kills];
    const rate = expected / stack;
    const weight = priorWeight(rate);
    const change = ((drops + weight * rate) / (corpses + weight)) * stack - expected;
    if (Math.abs(change) >= MIN_CHANGE * expected) out.set(item, change);
  }
  return out;
}

/**
 * A zone's recorded catches as counts out of its catches that were not school fish, or undefined below MIN_CATCHES.
 * School fish come from pools as well as open water, so they are left out, and the other fish share what remains after
 * classic-db's school fish (`schoolShare`, per catch).
 */
export function zoneCatches(rates: CatchRates, zone: number, schools: Set<number>, schoolShare: number): Seen | undefined {
  const total = rates.zones[zone]?.totalCatches ?? 0;
  if (total < MIN_CATCHES) return undefined;
  const counts = Object.entries(rates.ratesByFish).flatMap(([item, rows]) =>
    rows.filter((r) => r.zoneId === zone).map((r): [number, number] => [Number(item), r.count]),
  );
  const others = total - counts.filter(([item]) => schools.has(item)).reduce((sum, [, n]) => sum + n, 0);
  return Object.fromEntries(
    counts.filter(([item]) => !schools.has(item)).map(([item, n]) => [item, [n * (1 - schoolShare), others]]),
  );
}

/** Expected count per item for a mob classic-db does not know: Forever's rates alone. */
export function foreverLoot(stacks: Map<number, number>, seen: Seen): Map<number, number> {
  return new Map(Object.entries(seen).map(([item, [drops, corpses]]) => [Number(item), (drops / corpses) * (stacks.get(Number(item)) ?? 1)]));
}

const ZONE_MAP = 3;

/** Areas whose UiMap is a zone map, not an instance, a city district or a continent. */
export const zoneMapAreas = (forever: Pick<ForeverDb, "zbord" | "umap">) =>
  Object.entries(forever.zbord)
    .filter(([, { ui }]) => ui !== undefined && forever.umap[ui]?.[2] === ZONE_MAP)
    .map(([area]) => Number(area));

/** The zone each UiMap shows, for the zones in `known`. */
export function zonesByMap(zbord: ForeverDb["zbord"], known: Set<number>): Map<string, number> {
  const zones = new Map<string, number>();
  for (const [area, { ui }] of Object.entries(zbord)) if (ui !== undefined && known.has(Number(area))) zones.set(String(ui), Number(area));
  return zones;
}

/** A zone's border loops in percent of its map, for drawing the zone where no map image exists. */
export const zoneOutline = (loops: number[][]): Point[][] =>
  loops.map((xy) => Array.from({ length: Math.floor(xy.length / 2) }, (_, i): Point => [xy[2 * i] / 10, xy[2 * i + 1] / 10]));

/** An NPC's spots per zone in percent of the zone map, leaving out maps without a zone. */
export function zoneSpots(spots: Record<string, number[]>, zones: Map<string, number>): Map<number, Point[]> {
  const out = new Map<number, Point[]>();
  for (const [map, xy] of Object.entries(spots)) {
    const zone = zones.get(map);
    if (zone === undefined) continue;
    const points = out.get(zone) ?? [];
    for (let i = 0; i + 1 < xy.length; i += 2) points.push([xy[i] / 10, xy[i + 1] / 10]);
    out.set(zone, points);
  }
  return out;
}
