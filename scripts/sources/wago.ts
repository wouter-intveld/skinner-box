// wago.tools: the WoW Forever client's own tables. The committed ones in data/sources come from the same build.

import { readFileSync } from "node:fs";
import type { Point } from "../../src/lib/world";
import { cached } from "./cache";
import { csv } from "../../src/lib/csv";

export const WAGO_BUILD = "1.60.1.71427";
/** A Classic client, whose zone maps have the frames pfQuest's positions are in. */
const CLASSIC_BUILD = "1.15.9.71313";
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
  /** Zones whose map Forever redrew in another frame, with the move from a Classic map position to the Forever one. */
  reframed: Map<number, Reframe>;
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
  classicMaps: string;
  foreverMaps: string;
  faction: string;
  factionTemplate: string;
  lock: string;
  areaTable: string;
  worldMapOverlay: string;
}

export type Reframe = (p: Point) => Point;

const FRAME_COLUMNS = ["AreaID", "UiMin_0", "UiMax_0", "Region_0", "Region_1", "Region_3", "Region_4"] as const;
const SAME_FRAME_YARDS = 1;

/** World coordinates of each zone map's edges. World y runs along the map's width and x along its height, both downwards. */
function mapFrames(uiMapAssignment: string) {
  const rows = csv(uiMapAssignment, FRAME_COLUMNS, "UiMapAssignment").filter((r) => Number(r.UiMin_0) === 0 && Number(r.UiMax_0) === 1);
  return new Map(
    rows.map((r) => [Number(r.AreaID), { left: Number(r.Region_4), right: Number(r.Region_1), top: Number(r.Region_3), bottom: Number(r.Region_0) }]),
  );
}

export function reframedZones(classicMaps: string, foreverMaps: string): Map<number, Reframe> {
  const forever = mapFrames(foreverMaps);
  const percent = (n: number) => Number((n * 100).toFixed(1));
  const moves = new Map<number, Reframe>();
  for (const [zone, from] of mapFrames(classicMaps)) {
    const to = forever.get(zone);
    if (!to || (Object.keys(from) as (keyof typeof from)[]).every((edge) => Math.abs(from[edge] - to[edge]) < SAME_FRAME_YARDS)) continue;
    moves.set(zone, ([x, y]) => [
      percent((to.left - (from.left - (x / 100) * (from.left - from.right))) / (to.left - to.right)),
      percent((to.top - (from.top - (y / 100) * (from.top - from.bottom))) / (to.top - to.bottom)),
    ]);
  }
  return moves;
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
    reframed: reframedZones(tables.classicMaps, tables.foreverMaps),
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
  const download = (table: string, build = WAGO_BUILD) => cached(`${table}-${build}.csv`, `https://wago.tools/db2/${table}/csv?build=${build}`);
  const committed = (table: string) => readFileSync(`data/sources/${table}.csv`, "utf8");
  const [areaTable, worldMapOverlay, foreverMaps, classicMaps] = await Promise.all([
    download("AreaTable"),
    download("WorldMapOverlay"),
    download("UiMapAssignment"),
    download("UiMapAssignment", CLASSIC_BUILD),
  ]);
  return parseWago({
    faction: committed("Faction"),
    factionTemplate: committed("FactionTemplate"),
    lock: committed("Lock"),
    areaTable,
    worldMapOverlay,
    classicMaps,
    foreverMaps,
  });
}
