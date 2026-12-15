// AzerothAngler: Wowhead's WoW Forever catch counts. Its manifest names the current content-hashed files.

import { finite, list, record, text } from "../../src/lib/shape";
import { cached } from "./cache";
import { ID, entries, maybe, oneOf } from "./checks";

const SITE = "https://azerothangler.com/";
const KINDS = ["fish", "school", "trophy", "treasure"] as const;
const WATERS = ["inland", "coastal", "pool", "school"] as const;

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
  kind: (typeof KINDS)[number];
  /** The lowest fishing skill that catches this fish anywhere. */
  skill: number;
  spots: { water: (typeof WATERS)[number] }[];
}

export interface AzerothAngler {
  rates: CatchRates;
  fish: CatchFish[];
}

/** The file of `dataset` named by the manifest, after checking the manifest's schema. */
export function anglerFile(raw: unknown, dataset: string): string {
  const manifest = record(raw);
  if (manifest.schema !== 1) throw new TypeError(`AzerothAngler manifest: expected schema 1, got ${JSON.stringify(manifest.schema)}`);
  const partitions = record(record(record(manifest.datasets)[dataset]).partitions);
  return text(record(partitions[""]).file);
}

export function parseCatchRates(raw: unknown): CatchRates {
  const rates = record(raw);
  return {
    zones: entries("AzerothAngler", "zones", rates.zones, ID, (v) => {
      const zone = record(v);
      return { totalCatches: finite(zone.totalCatches), skill: maybe(zone.skill, finite) };
    }),
    ratesByFish: entries("AzerothAngler", "ratesByFish", rates.ratesByFish, ID, (v) =>
      list(v).map((r) => {
        const at = record(r);
        return { zoneId: finite(at.zoneId), count: finite(at.count) };
      }),
    ),
  };
}

export function parseCatchFish(raw: unknown): CatchFish[] {
  return list(raw).map((v, i) => {
    try {
      const fish = record(v);
      return {
        itemId: finite(fish.itemId),
        kind: oneOf(KINDS, "a known kind", fish.kind),
        skill: finite(fish.skill),
        spots: list(fish.spots).map((s) => ({ water: oneOf(WATERS, "a known water", record(s).water) })),
      };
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
