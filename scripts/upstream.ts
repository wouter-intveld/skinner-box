// Shape checks for the JSON sources and minimum counts for the build's output. An upstream format change that does not
// crash the build would otherwise be written to world.json without a word, so both stop the build and say what changed.

import { finite, list, record, shapeError, text } from "../src/lib/shape";
import type { CatchFish, CatchRates, ForeverDb } from "./forever";

const maybe = <T>(value: unknown, check: (v: unknown) => T): T | null => (value === null || value === undefined ? null : check(value));

function numbers(value: unknown): number[] {
  return list(value).map(finite);
}

/** Runs `check` on every entry of a keyed table, naming the source, table and key of the first entry that fails. */
function entries(source: string, table: string, value: unknown, key: RegExp, check: (v: unknown) => void) {
  const all = Object.entries(record(value));
  for (const [k, v] of all) {
    try {
      if (!key.test(k)) throw new TypeError(`unexpected key format`);
      check(v);
    } catch (e) {
      throw new TypeError(`${source} ${table}[${k}]: ${(e as Error).message}`);
    }
  }
  return all.length;
}

const ID = /^\d+$/;
const NPC_OR_OBJECT = /^[cio]\d+$/;

/** forever-db's `forever.json`, checked table by table for what the build reads. */
export function parseForeverDb(raw: unknown): ForeverDb {
  const db = record(raw);
  text(record(db.meta).build);
  const mobs = entries("forever-db", "seen", db.seen, NPC_OR_OBJECT, (v) =>
    entries("forever-db", "seen counts", v, ID, (counts) => {
      const [drops, corpses] = numbers(counts);
      if (corpses === undefined || drops === undefined) throw shapeError("[drops, corpses]", counts);
    }),
  );
  if (!mobs || !Object.keys(record(db.seen)).some((k) => k.startsWith("c"))) throw new TypeError("forever-db seen: no mob counts");
  entries("forever-db", "gold", db.gold, ID, (v) => {
    const [average, min, max, kills] = list(v);
    finite(average);
    maybe(min, finite);
    maybe(max, finite);
    finite(kills);
  });
  entries("forever-db", "npc", db.npc, ID, (v) => {
    const [name, title, minLevel, maxLevel, rank] = list(v);
    maybe(name, text);
    maybe(title, text);
    [minLevel, maxLevel, rank].forEach((n) => maybe(n, finite));
  });
  entries("forever-db", "nfac", db.nfac, ID, text);
  entries("forever-db", "spz", db.spz, NPC_OR_OBJECT, (v) => entries("forever-db", "spz map", v, ID, numbers));
  entries("forever-db", "zbord", db.zbord, ID, (v) => {
    const zone = record(v);
    maybe(zone.ui, finite);
    maybe(zone.m, (loops) => list(loops).map(numbers));
  });
  entries("forever-db", "umap", db.umap, ID, (v) => {
    const [name, parent, type] = list(v);
    text(name);
    finite(parent);
    finite(type);
  });
  entries("forever-db", "item", db.item, ID, (v) => {
    const [name, ...fields] = list(v);
    maybe(name, text);
    fields.slice(0, 6).forEach((n) => maybe(n, finite));
  });
  entries("forever-db", "iprice", db.iprice, ID, (v) => numbers(v).slice(0, 2).forEach(finite));
  entries("forever-db", "iinfo", db.iinfo, ID, (v) => list(v).slice(0, 5).forEach((cell) => maybe(cell, finite)));
  return db as unknown as ForeverDb;
}

const KINDS = new Set(["fish", "school", "trophy", "treasure"]);
const WATERS = new Set(["inland", "coastal", "pool", "school"]);

/** The file of `dataset` named by AzerothAngler's manifest, after checking the manifest's schema. */
export function anglerFile(raw: unknown, dataset: string): string {
  const manifest = record(raw);
  if (manifest.schema !== 1) throw new TypeError(`AzerothAngler manifest: expected schema 1, got ${JSON.stringify(manifest.schema)}`);
  const partitions = record(record(record(manifest.datasets)[dataset]).partitions);
  return text(record(partitions[""]).file);
}

export function parseCatchRates(raw: unknown): CatchRates {
  const rates = record(raw);
  entries("AzerothAngler", "zones", rates.zones, ID, (v) => {
    const zone = record(v);
    finite(zone.totalCatches);
    maybe(zone.skill, finite);
  });
  entries("AzerothAngler", "ratesByFish", rates.ratesByFish, ID, (v) =>
    list(v).forEach((r) => {
      const at = record(r);
      finite(at.zoneId);
      finite(at.count);
    }),
  );
  return rates as unknown as CatchRates;
}

export function parseCatchFish(raw: unknown): CatchFish[] {
  return list(raw).map((v, i) => {
    try {
      const fish = record(v);
      finite(fish.itemId);
      finite(fish.skill);
      if (!KINDS.has(text(fish.kind))) throw shapeError("a known kind", fish.kind);
      list(fish.spots).forEach((s) => {
        if (!WATERS.has(text(record(s).water))) throw shapeError("a known water", record(s).water);
      });
      return fish as unknown as CatchFish;
    } catch (e) {
      throw new TypeError(`AzerothAngler fish[${i}]: ${(e as Error).message}`);
    }
  });
}

export interface BuildCounts {
  zones: number;
  mobs: number;
  fishingAreas: number;
  sharedTables: number;
  items: number;
  /** Mobs whose loot blends forever-db's kill counts. */
  blendedMobs: number;
  /** Fishing areas whose catches blend AzerothAngler's counts. */
  blendedFishing: number;
  /** Creatures pfQuest places, which forever-db's spots would otherwise quietly stand in for. */
  pfQuestCreatures: number;
  /** Herb and ore nodes, placed by pfQuest's objects only. */
  nodes: number;
}

/** About 80% of the counts of the build of 2026-12-15: a legitimate upstream shrink stays above, a lost source does not. */
export const FLOORS: BuildCounts = {
  zones: 39,
  mobs: 2280,
  fishingAreas: 94,
  sharedTables: 350,
  items: 4150,
  blendedMobs: 1570,
  blendedFishing: 18,
  pfQuestCreatures: 5370,
  nodes: 60,
};

/** Throws, naming every count below its floor with both numbers, so a lost source stops the build before it writes. */
export function checkFloors(counts: BuildCounts, floors: BuildCounts = FLOORS) {
  const low = (Object.keys(floors) as (keyof BuildCounts)[]).filter((k) => counts[k] < floors[k]);
  if (low.length) {
    const detail = low.map((k) => `${k} ${counts[k]} < ${floors[k]}`).join(", ");
    throw new Error(`build output below its floors, an upstream source probably changed format: ${detail}`);
  }
}
