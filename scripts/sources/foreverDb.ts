// forever-db: what WoW Forever players counted and met. Its `latest` release moves, so every table the build reads is
// decoded field by field: a format change that does not crash the build would otherwise be written to world.json
// without a word.

import { finite, list, record, shapeError, text } from "../../src/lib/shape";
import { cached } from "./cache";
import { ID, entries, maybe, numbers } from "./checks";

const URL = "https://github.com/foreverfraddons/forever-db/releases/download/latest/forever.json.gz";

/** Counts per item id: [corpses that held the item, corpses looted]. */
export type Seen = Record<string, [drops: number, corpses: number]>;

/** The parts of forever-db's `forever.json` the build reads. Ids are object keys, so they are strings. */
export interface ForeverDb {
  meta: { build: string };
  /** Per mob as `c<id>`. */
  seen: Record<string, Seen>;
  /** Per mob: average copper per kill, and the kills it was counted over. */
  gold: Record<string, { average: number; kills: number }>;
  /** Levels and rank are null for about a quarter of the NPCs, and a few have no name. */
  npc: Record<string, { name: string | null; minLevel: number | null; maxLevel: number | null; rank: number | null }>;
  /** NPCs friendly to a faction: "A", "H" or "AH". */
  nfac: Record<string, string>;
  /** Map spots per `c<id>` and UiMap id, as x, y pairs from 0 to 1000. */
  spz: Record<string, Record<string, number[]>>;
  /** Zones by area id, with their UiMap id. */
  zbord: Record<string, { ui: number | null }>;
  /** UiMaps; type 3 is a zone. */
  umap: Record<string, { type: number }>;
  /** About a sixth of the items have no name, quality or levels. */
  item: Record<string, ForeverItem>;
  /** What a vendor pays, in copper. */
  iprice: Record<string, { sell: number }>;
  iinfo: Record<string, { bonding: number; maxCount: number; bagSlots: number; speed: number }>;
}

export interface ForeverItem {
  name: string | null;
  quality: number | null;
  requiredLevel: number | null;
  level: number | null;
  cls: number | null;
  sub: number | null;
  slot: number | null;
}

const NPC_OR_OBJECT = /^[cio]\d+$/;
const table = <T>(name: string, value: unknown, key: RegExp, decode: (v: unknown) => T) => entries("forever-db", name, value, key, decode);

// Rows are positional, and some are cut short. A field that may be unknown counts as null when it is missing. Fields
// the build does not read are still checked, because a shifted row shows there first.
export function parseForeverDb(raw: unknown): ForeverDb {
  const db = record(raw);
  const seen = table("seen", db.seen, NPC_OR_OBJECT, (v) =>
    table("seen counts", v, ID, (counts): [number, number] => {
      const [drops, corpses] = numbers(counts);
      if (corpses === undefined || drops === undefined) throw shapeError("[drops, corpses]", counts);
      return [drops, corpses];
    }),
  );
  if (!Object.keys(seen).some((k) => k.startsWith("c"))) throw new TypeError("forever-db seen: no mob counts");
  return {
    meta: { build: text(record(db.meta).build) },
    seen,
    gold: table("gold", db.gold, ID, (v) => {
      const [average, smallest, largest, kills] = list(v);
      maybe(smallest, finite);
      maybe(largest, finite);
      return { average: finite(average), kills: finite(kills) };
    }),
    npc: table("npc", db.npc, ID, (v) => {
      const [name, title, minLevel, maxLevel, rank] = list(v);
      maybe(title, text);
      return { name: maybe(name, text), minLevel: maybe(minLevel, finite), maxLevel: maybe(maxLevel, finite), rank: maybe(rank, finite) };
    }),
    nfac: table("nfac", db.nfac, ID, text),
    spz: table("spz", db.spz, NPC_OR_OBJECT, (v) => table("spz map", v, ID, numbers)),
    zbord: table("zbord", db.zbord, ID, (v) => ({ ui: maybe(record(v).ui, finite) })),
    umap: table("umap", db.umap, ID, (v) => {
      const [name, parent, type] = list(v);
      text(name);
      finite(parent);
      return { type: finite(type) };
    }),
    item: table("item", db.item, ID, (v) => {
      const [name, ...fields] = list(v);
      const [quality, requiredLevel, level, cls, sub, slot] = Array.from({ length: 6 }, (_, i) => maybe(fields[i], finite));
      return { name: maybe(name, text), quality, requiredLevel, level, cls, sub, slot };
    }),
    iprice: table("iprice", db.iprice, ID, (v) => {
      const [buy, sell] = list(v);
      finite(buy);
      return { sell: finite(sell) };
    }),
    iinfo: table("iinfo", db.iinfo, ID, (v) => {
      const [bonding, stack, maxCount, bagSlots, speed] = list(v);
      finite(stack);
      return { bonding: finite(bonding), maxCount: finite(maxCount), bagSlots: finite(bagSlots), speed: finite(speed) };
    }),
  };
}

export const loadForeverDb = async () => parseForeverDb(JSON.parse(await cached("forever.json", URL, true)));
