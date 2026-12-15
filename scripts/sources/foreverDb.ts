// forever-db: what WoW Forever players counted and met. Its `latest` release moves, so every table the build reads is
// checked: a format change that does not crash the build would otherwise be written to world.json without a word.

import { finite, list, record, shapeError, text } from "../../src/lib/shape";
import { cached } from "./cache";
import { ID, entries, maybe, numbers } from "./checks";

const URL = "https://github.com/foreverfraddons/forever-db/releases/download/latest/forever.json.gz";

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

const NPC_OR_OBJECT = /^[cio]\d+$/;
const table = (name: string, value: unknown, key: RegExp, check: (v: unknown) => void) => entries("forever-db", name, value, key, check);

export function parseForeverDb(raw: unknown): ForeverDb {
  const db = record(raw);
  text(record(db.meta).build);
  table("seen", db.seen, NPC_OR_OBJECT, (v) =>
    table("seen counts", v, ID, (counts) => {
      const [drops, corpses] = numbers(counts);
      if (corpses === undefined || drops === undefined) throw shapeError("[drops, corpses]", counts);
    }),
  );
  if (!Object.keys(record(db.seen)).some((k) => k.startsWith("c"))) throw new TypeError("forever-db seen: no mob counts");
  table("gold", db.gold, ID, (v) => {
    const [average, min, max, kills] = list(v);
    finite(average);
    maybe(min, finite);
    maybe(max, finite);
    finite(kills);
  });
  table("npc", db.npc, ID, (v) => {
    const [name, title, ...levels] = list(v);
    maybe(name, text);
    maybe(title, text);
    levels.slice(0, 3).forEach((n) => maybe(n, finite));
  });
  table("nfac", db.nfac, ID, text);
  table("spz", db.spz, NPC_OR_OBJECT, (v) => table("spz map", v, ID, numbers));
  table("zbord", db.zbord, ID, (v) => {
    const zone = record(v);
    maybe(zone.ui, finite);
    maybe(zone.m, (loops) => list(loops).map(numbers));
  });
  table("umap", db.umap, ID, (v) => {
    const [name, parent, type] = list(v);
    text(name);
    finite(parent);
    finite(type);
  });
  table("item", db.item, ID, (v) => {
    const [name, ...fields] = list(v);
    maybe(name, text);
    fields.slice(0, 6).forEach((n) => maybe(n, finite));
  });
  table("iprice", db.iprice, ID, (v) => numbers(v).slice(0, 2).forEach(finite));
  table("iinfo", db.iinfo, ID, (v) => list(v).slice(0, 5).forEach((n) => maybe(n, finite)));
  return db as unknown as ForeverDb;
}

export const loadForeverDb = async () => parseForeverDb(JSON.parse(await cached("forever.json", URL, true)));
