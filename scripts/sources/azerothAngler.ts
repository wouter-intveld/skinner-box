// AzerothAngler: Wowhead's WoW Forever catch counts. Its manifest names the current content-hashed files.

import { finite, list, record, shapeError, text } from "../../src/lib/shape";
import { cached } from "./cache";
import { ID, entries, maybe } from "./checks";

const SITE = "https://azerothangler.com/";

/** Catches per zone, the parts the build reads. Zone ids are area ids, as in classic-db. */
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

export interface AzerothAngler {
  rates: CatchRates;
  fish: CatchFish[];
}

const KINDS = new Set(["fish", "school", "trophy", "treasure"]);
const WATERS = new Set(["inland", "coastal", "pool", "school"]);

/** The file of `dataset` named by the manifest, after checking the manifest's schema. */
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

export async function loadAzerothAngler(): Promise<AzerothAngler> {
  const manifest = JSON.parse(await cached("azerothangler-manifest.json", `${SITE}data/forever/manifest.json`));
  const load = async (dataset: string) => {
    const file = anglerFile(manifest, dataset);
    return JSON.parse(await cached(`azerothangler-${file.split("/").slice(-2).join("-")}`, SITE + file));
  };
  const [rates, fish] = await Promise.all([load("game.catchRates"), load("game.fish")]);
  return { rates: parseCatchRates(rates), fish: parseCatchFish(fish) };
}
