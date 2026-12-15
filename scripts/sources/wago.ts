// wago.tools: the WoW Forever client's own tables. The committed ones in data/sources come from the same build.

import { readFileSync } from "node:fs";
import { cached } from "./cache";
import { csv } from "./sql";

export const WAGO_BUILD = "1.60.1.71427";
const OVERLAY_AREAS = 4;
const LOCK_SLOTS = 8;
const LOCK_KEY_SKILL = 2;
const SKILL_KIND: Record<number, "herb" | "ore"> = { 2: "herb", 3: "ore" };
const PLAYER_GROUPS = 1 | 2 | 4;
const PLAYER_GROUP = 1;
const MONSTER_GROUP = 8;

const numbered = (column: string, count: number) => Array.from({ length: count }, (_, i) => `${column}${i}`);
const LOCK_COLUMNS = ["ID", ...["_Index_", "Type_", "Skill_"].flatMap((c) => numbered(c, LOCK_SLOTS))];
const OVERLAY_COLUMNS = ["HitRectLeft", "HitRectTop", "HitRectRight", "HitRectBottom", ...numbered("AreaID_", OVERLAY_AREAS)];

export interface Wago {
  /** Faction templates that attack players. */
  hostile: Set<number>;
  /** Faction templates not worth farming. */
  peaceful: Set<number>;
  /** What gathering a lock takes, per lock id. */
  gathering: Map<number, { kind: "herb" | "ore"; skill: number }>;
  areas: Map<number, { parent: number; name: string }>;
  /** Hover rectangles of the world map's subzones in map pixels: left, top, right, bottom, and the areas they show. */
  overlays: { rect: [number, number, number, number]; areas: number[] }[];
}

export interface WagoTables {
  faction: string;
  factionTemplate: string;
  lock: string;
  areaTable: string;
  worldMapOverlay: string;
}

export function parseWago(tables: WagoTables): Wago {
  const reputation = new Map(csv(tables.faction, ["ID", "ReputationIndex"], "Faction").map((f) => [f.ID, Number(f.ReputationIndex)]));
  const templates = csv(tables.factionTemplate, ["ID", "Faction", "FactionGroup", "FriendGroup", "EnemyGroup"], "FactionTemplate");
  const attacksPlayers = (t: (typeof templates)[number]) => Number(t.EnemyGroup) & PLAYER_GROUP;
  const ids = (matching: typeof templates) => new Set(matching.map((t) => Number(t.ID)));

  const gathering: Wago["gathering"] = new Map();
  for (const lock of csv(tables.lock, LOCK_COLUMNS, "Lock")) {
    for (let i = 0; i < LOCK_SLOTS; i++) {
      const kind = SKILL_KIND[Number(lock[`_Index_${i}`])];
      if (Number(lock[`Type_${i}`]) === LOCK_KEY_SKILL && kind) gathering.set(Number(lock.ID), { kind, skill: Number(lock[`Skill_${i}`]) });
    }
  }

  return {
    hostile: ids(templates.filter((t) => attacksPlayers(t) || Number(t.FactionGroup) & MONSTER_GROUP)),
    // Guards and townsfolk friendly to players, and members of reputation factions (Argent Dawn, Steamwheedle) that do
    // not attack players.
    peaceful: ids(
      templates.filter((t) => Number(t.FriendGroup) & PLAYER_GROUPS || ((reputation.get(t.Faction) ?? -1) >= 0 && !attacksPlayers(t))),
    ),
    gathering,
    areas: new Map(
      csv(tables.areaTable, ["ID", "ParentAreaID", "AreaName_lang"], "AreaTable").map((a) => [
        Number(a.ID),
        { parent: Number(a.ParentAreaID), name: a.AreaName_lang },
      ]),
    ),
    overlays: csv(tables.worldMapOverlay, OVERLAY_COLUMNS, "WorldMapOverlay").map((o) => ({
      rect: [Number(o.HitRectLeft), Number(o.HitRectTop), Number(o.HitRectRight), Number(o.HitRectBottom)],
      areas: numbered("AreaID_", OVERLAY_AREAS).map((c) => Number(o[c])).filter((area) => area !== 0),
    })),
  };
}

export async function loadWago(): Promise<Wago> {
  const download = (table: string) => cached(`${table}-${WAGO_BUILD}.csv`, `https://wago.tools/db2/${table}/csv?build=${WAGO_BUILD}`);
  const committed = (table: string) => readFileSync(`data/sources/${table}.csv`, "utf8");
  const [areaTable, worldMapOverlay] = await Promise.all([download("AreaTable"), download("WorldMapOverlay")]);
  return parseWago({
    faction: committed("Faction"),
    factionTemplate: committed("FactionTemplate"),
    lock: committed("Lock"),
    areaTable,
    worldMapOverlay,
  });
}
