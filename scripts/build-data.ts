import { existsSync, readFileSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { csv, rows } from "./sql";
import { containerCoin, expectedLoot, indexLoot, openContainers, type ExpectedLoot, type LootRow, type LootTable } from "./loot";
import {
  MIN_KILLS,
  averageStacks,
  blend,
  foreverLoot,
  killsOf,
  lootCorrections,
  zoneCatches,
  zoneMapAreas,
  zoneOutline,
  zoneSpots,
  zonesByMap,
  type CatchFish,
  type CatchRates,
  type ForeverDb,
} from "./forever";
import { anglerFile, checkFloors, parseCatchFish, parseCatchRates, parseForeverDb, type BuildCounts } from "./upstream";
import {
  sourceKey,
  type Item,
  type Loot,
  type LootYield,
  type Point,
  type Rect,
  type Source,
  type World,
  type Zone,
  type ZoneSpawns,
} from "../src/lib/world";

const DUMP = "ClassicDB_1_12_1_z2815";
const DUMP_URL = `https://raw.githubusercontent.com/cmangos/classic-db/master/Full_DB/${DUMP}.sql.gz`;
const PFQUEST = "https://raw.githubusercontent.com/shagu/pfQuest/master/db";
// The WoW Forever client build; data/sources/*.csv come from the same build.
const WAGO_BUILD = "1.60.1.71427";
const AREA_TABLE_URL = `https://wago.tools/db2/AreaTable/csv?build=${WAGO_BUILD}`;
const MAP_OVERLAY_URL = `https://wago.tools/db2/WorldMapOverlay/csv?build=${WAGO_BUILD}`;
const FOREVER_DB_URL = "https://github.com/foreverfraddons/forever-db/releases/download/latest/forever.json.gz";
// AzerothAngler publishes Wowhead's WoW Forever catch counts; its manifest names the current content-hashed files.
const ANGLER = "https://azerothangler.com/";
// World map overlays are placed on a 1002 x 668 canvas, the frame of the zone map images.
const MAP_WIDTH = 1002;
const MAP_HEIGHT = 668;
const OVERLAY_AREAS = 4;
const CACHE = `${process.env.TMPDIR ?? "/tmp"}/skinner-box`;
const OUT = "public/data/world.json";
const SPAWNS_DIR = "public/data/spawns";
// With --if-stale the script stops early while this hash of its inputs still matches the generated data.
const FINGERPRINT = ".cache/world-inputs.sha256";
const INPUTS = [
  "scripts/build-data.ts",
  "scripts/sql.ts",
  "scripts/loot.ts",
  "scripts/forever.ts",
  "scripts/upstream.ts",
  "src/lib/shape.ts",
  "src/lib/world.ts",
];
const LOCK_KEY_SKILL = 2;
const SKILL_KIND: Record<number, "herb" | "ore"> = { 2: "herb", 3: "ore" };
const GAMEOBJECT_TYPE_CHEST = 3;
const GAMEOBJECT_TYPE_FISHINGHOLE = 25;
const ITEM_FLAG_OPENABLE = 4;
const MAX_AREA_DEPTH = 5;
const BIND_ON_PICKUP = 1;
const QUEST_ITEM = 4;
const RESISTANCES = ["holy_res", "fire_res", "nature_res", "frost_res", "shadow_res", "arcane_res"];
const BATTLEGROUNDS = new Set([2597, 3277, 3358]);
const PLAYER_GROUPS = 1 | 2 | 4;
const PLAYER_GROUP = 1;
const MONSTER_GROUP = 8;
// The median classic-db respawn time, for mobs classic-db has no spawns for.
const DEFAULT_RESPAWN = 300;

/** Hash of the generator and the committed sources. Downloads are left out: they are cached by name in `CACHE`. */
async function inputsHash(): Promise<string> {
  const hasher = new Bun.CryptoHasher("sha256");
  const csvs = [...new Bun.Glob("data/sources/*.csv").scanSync()].sort();
  for (const path of [...INPUTS, ...csvs]) {
    hasher.update(path);
    hasher.update(await Bun.file(path).arrayBuffer());
  }
  return hasher.digest("hex");
}

async function anglerData(): Promise<{ rates: CatchRates; fish: CatchFish[] }> {
  const manifest = JSON.parse(await cached("azerothangler-manifest.json", `${ANGLER}data/forever/manifest.json`));
  const load = async (dataset: string) => {
    const file = anglerFile(manifest, dataset);
    return JSON.parse(await cached(`azerothangler-${file.split("/").slice(-2).join("-")}`, ANGLER + file));
  };
  const [rates, fish] = await Promise.all([load("game.catchRates"), load("game.fish")]);
  return { rates: parseCatchRates(rates), fish: parseCatchFish(fish) };
}

async function cached(name: string, url: string, gunzip = false): Promise<string> {
  const file = Bun.file(`${CACHE}/${name}`);
  if (await file.exists()) return file.text();
  console.log(`downloading ${url}`);
  await mkdir(CACHE, { recursive: true });
  const res = await fetch(url);
  if (!res.ok) throw new Error(`download of ${url} failed: ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  const text = new TextDecoder().decode(gunzip ? Bun.gunzipSync(bytes) : bytes);
  await Bun.write(file, text);
  return text;
}

function spawnsByZone(lua: string) {
  const spawns = new Map<number, Map<number, Point[]>>();
  const friendly = new Set<number>();
  let id = 0;
  let zones: Map<number, Point[]> | undefined;
  for (const line of lua.split("\n")) {
    const entry = /^  \[(\d+)\] = \{$/.exec(line);
    if (entry) {
      id = Number(entry[1]);
      zones = new Map();
      spawns.set(id, zones);
      continue;
    }
    if (/^\s+\["fac"\] = "[AH]+",$/.test(line)) {
      friendly.add(id);
      continue;
    }
    const coord = /^\s+\[\d+\] = \{ ([\d.]+), ([\d.]+), (\d+), \d+ \},$/.exec(line);
    if (coord && zones) {
      const zone = Number(coord[3]);
      const list = zones.get(zone) ?? [];
      list.push([Number(coord[1]), Number(coord[2])]);
      zones.set(zone, list);
    }
  }
  return { spawns, friendly };
}

const LOOT_COLUMNS = ["entry", "item", "ChanceOrQuestChance", "groupid", "mincountOrRef", "maxcount", "condition_id"] as const;
const ITEM_COLUMNS = [
  ...["entry", "Flags", "lockid", "minMoneyLoot", "maxMoneyLoot", "name", "Quality", "SellPrice", "bonding", "maxcount"],
  ...["class", "subclass", "InventoryType", "ItemLevel", "RequiredLevel", "armor", "block", "dmg_min1", "dmg_max1"],
  ...["dmg_type1", "delay", "MaxDurability", "ContainerSlots", "RandomProperty", "description", ...RESISTANCES],
  ...Array.from({ length: 10 }, (_, i) => [`stat_type${i + 1}`, `stat_value${i + 1}`]).flat(),
];
const LOCK_COLUMNS = ["ID", ...["_Index_", "Type_", "Skill_"].flatMap((c) => Array.from({ length: 8 }, (_, i) => `${c}${i}`))];
const OVERLAY_COLUMNS = ["HitRectLeft", "HitRectTop", "HitRectRight", "HitRectBottom", ...Array.from({ length: OVERLAY_AREAS }, (_, i) => `AreaID_${i}`)];

function lootRows(sql: string, table: string): LootRow[] {
  return rows(sql, table, LOOT_COLUMNS).map((r) => ({
    entry: Number(r.entry),
    item: Number(r.item),
    chance: Number(r.ChanceOrQuestChance),
    group: Number(r.groupid),
    minOrRef: Number(r.mincountOrRef),
    max: Number(r.maxcount),
    condition: Number(r.condition_id),
  }));
}

const round = (n: number) => Number(n.toPrecision(4));

const scale = (loot: Loot, factor: number): Loot => loot.map(([item, n]) => [item, round(n * factor)]);

const hasLoot = ({ coin, loot }: LootYield) => coin > 0 || loot.length > 0;

/** Everything the build reads: the downloads and the committed wago.tools tables. */
export interface BuildInput {
  sql: string;
  zonesLua: string;
  unitsLua: string;
  objectsLua: string;
  areaCsv: string;
  overlayCsv: string;
  forever: ForeverDb;
  angler: { rates: CatchRates; fish: CatchFish[] };
  faction: string;
  factionTemplate: string;
  lock: string;
}

export interface BuildResult {
  world: World;
  /** Spawn points per zone id, one file each. */
  spawns: Map<number, ZoneSpawns>;
  /** The summary line the build prints. */
  summary: string;
  counts: BuildCounts;
}

async function download(): Promise<BuildInput> {
  // The downloads do not depend on each other, so they run together.
  const [sql, zonesLua, unitsLua, objectsLua, areaCsv, overlayCsv, foreverJson, angler] = await Promise.all([
    cached(`${DUMP}.sql`, DUMP_URL, true),
    cached("pf-zones.lua", `${PFQUEST}/enUS/zones.lua`),
    cached("pf-units.lua", `${PFQUEST}/units.lua`),
    cached("pf-objects.lua", `${PFQUEST}/objects.lua`),
    cached(`AreaTable-${WAGO_BUILD}.csv`, AREA_TABLE_URL),
    cached(`WorldMapOverlay-${WAGO_BUILD}.csv`, MAP_OVERLAY_URL),
    cached("forever.json", FOREVER_DB_URL, true),
    anglerData(),
  ]);
  const forever = parseForeverDb(JSON.parse(foreverJson));
  const source = (name: string) => readFileSync(`data/sources/${name}.csv`, "utf8");
  return {
    sql, zonesLua, unitsLua, objectsLua, areaCsv, overlayCsv, forever, angler,
    faction: source("Faction"), factionTemplate: source("FactionTemplate"), lock: source("Lock"),
  };
}

/** Builds the world from its inputs without touching the network or the disk. */
export function build(input: BuildInput): BuildResult {
  const { sql, zonesLua, unitsLua, objectsLua, areaCsv, overlayCsv, forever, angler } = input;
  // Containers that open without a key (crates, trunks, clams) count as their contents.
  function toLoot(expected: Map<number, number>): LootYield {
    const { coin, items } = openContainers(expected, containers);
    return { coin, loot: [...items].filter(([, n]) => n > 0).map(([item, n]) => [item, round(n)]) };
  }

  const zoneNames = new Map(
    [...zonesLua.matchAll(/\[(\d+)\] = "(.*)",/g)].map((m) => [
      Number(m[1]),
      m[2].replace(/\\'/g, "'"),
    ]),
  );
  // Not worth farming: guards and townsfolk friendly to players, and members of
  // reputation factions (Argent Dawn, Steamwheedle) that do not attack players.
  const factions = new Map(csv(input.faction, ["ID", "ReputationIndex"], "Faction").map((f) => [f.ID, Number(f.ReputationIndex)]));
  const factionTemplates = csv(input.factionTemplate, ["ID", "Faction", "FactionGroup", "FriendGroup", "EnemyGroup"], "FactionTemplate");
  const hostileTemplates = new Set(
    factionTemplates
      .filter((t) => Number(t.EnemyGroup) & PLAYER_GROUP || Number(t.FactionGroup) & MONSTER_GROUP)
      .map((t) => Number(t.ID)),
  );
  const peacefulTemplates = new Set(
    factionTemplates
      .filter(
        (t) =>
          Number(t.FriendGroup) & PLAYER_GROUPS ||
          ((factions.get(t.Faction) ?? -1) >= 0 && !(Number(t.EnemyGroup) & PLAYER_GROUP)),
      )
      .map((t) => Number(t.ID)),
  );

  const referenceRows = lootRows(sql, "reference_loot_template");
  const refs = indexLoot(referenceRows);
  const itemTemplates = rows(sql, "item_template", ITEM_COLUMNS);
  const itemLoot = indexLoot(lootRows(sql, "item_loot_template"));
  const containers = new Map<number, ExpectedLoot>();
  for (const t of itemTemplates) {
    if (!(Number(t.Flags) & ITEM_FLAG_OPENABLE) || Number(t.lockid) !== 0) continue;
    const id = Number(t.entry);
    const coin = containerCoin(Number(t.minMoneyLoot), Number(t.maxMoneyLoot));
    if (coin || itemLoot.has(id)) containers.set(id, { coin, items: expectedLoot(itemLoot, refs, id) });
  }
  const sharedTables = new Map<number, LootYield>();
  const sharedTable = (ref: number) => {
    if (!sharedTables.has(ref)) sharedTables.set(ref, toLoot(expectedLoot(refs, refs, ref)));
    return sharedTables.get(ref)!;
  };
  function roll(table: LootTable, entry: number): Pick<Source, "coin" | "loot" | "refs"> {
    const shared = new Map<number, number>();
    const loot = toLoot(expectedLoot(table, refs, entry, shared));
    return {
      ...loot,
      refs: [...shared].filter(([ref]) => hasLoot(sharedTable(ref))).map(([ref, rolls]) => [ref, round(rolls)]),
    };
  }

  const sources: Source[] = [];
  const points = new Map<string, Map<number, Point[]>>();
  type WithoutZones<T> = T extends unknown ? Omit<T, "zones"> : never;
  const addSource = (source: WithoutZones<Source>, where: Map<number, Point[]>) => {
    sources.push({ ...source, zones: [...where].map(([zone, p]) => [zone, p.length]) });
    points.set(sourceKey(source), where);
  };

  const creatureRows = lootRows(sql, "creature_loot_template");
  const creatureLoot = indexLoot(creatureRows);
  const fishingRows = lootRows(sql, "fishing_loot_template");
  const stacks = averageStacks([...creatureRows, ...referenceRows]);
  const units = spawnsByZone(unitsLua);
  // forever-db's spots only count in zones pfQuest has spawns in, the zones with a Classic map.
  const pfQuestZones = new Set([...units.spawns.values()].flatMap((zones) => [...zones.keys()]));
  // Zones new in Forever (and Mount Hyjal, unused in Classic) have no pfQuest spawns and no Classic map image: the
  // app draws their outline instead.
  const foreverZones = new Set(zoneMapAreas(forever).filter((area) => !pfQuestZones.has(area)));
  const mapZones = zonesByMap(forever.zbord, new Set([...pfQuestZones, ...foreverZones]));
  const foreverSpots = (id: number) => zoneSpots(forever.spz[`c${id}`] ?? {}, mapZones);

  // Expected count per item from a source's own loot and its shared tables, added up as the app does.
  function itemCounts({ loot, refs }: Pick<Source, "loot" | "refs">): Map<number, number> {
    const counts = new Map(loot);
    for (const [ref, rolls] of refs) {
      for (const [item, n] of sharedTable(ref).loot) counts.set(item, (counts.get(item) ?? 0) + rolls * n);
    }
    return counts;
  }
  // Corrections only touch a source's own loot, so the merged counts stay positive.
  function corrected(loot: Loot, corrections: Map<number, number>): Loot {
    const merged = new Map(loot);
    for (const [item, n] of corrections) merged.set(item, round((merged.get(item) ?? 0) + n));
    return [...merged].filter(([, n]) => n !== 0);
  }

  // Seconds before a killed creature comes back, averaged over its classic-db spawns.
  const respawnTimes = new Map<number, [total: number, spawns: number]>();
  for (const r of rows(sql, "creature", ["id", "spawntimesecsmin", "spawntimesecsmax"])) {
    const seconds = (Number(r.spawntimesecsmin) + Number(r.spawntimesecsmax)) / 2;
    if (!(seconds > 0)) continue;
    const [total, spawns] = respawnTimes.get(Number(r.id)) ?? [0, 0];
    respawnTimes.set(Number(r.id), [total + seconds, spawns + 1]);
  }
  const respawnOf = (id: number) => {
    const known = respawnTimes.get(id);
    return known ? Math.round(known[0] / known[1]) : DEFAULT_RESPAWN;
  };

  let blendedMobs = 0;
  let blendedFishing = 0;
  const classicMobs = new Set<number>();
  const creatureColumns = ["Entry", "Faction", "LootId", "MinLootGold", "MaxLootGold", "Name", "MinLevel", "MaxLevel", "Rank"] as const;
  for (const t of rows(sql, "creature_template", creatureColumns)) {
    const id = Number(t.Entry);
    classicMobs.add(id);
    // pfQuest has no spawns for some mobs Forever players met; forever-db's map spots fill in.
    const where = units.spawns.get(id)?.size ? units.spawns.get(id)! : foreverSpots(id);
    if (!where.size || units.friendly.has(id) || peacefulTemplates.has(Number(t.Faction))) continue;
    const drops = roll(creatureLoot, Number(t.LootId));
    const seen = forever.seen[`c${id}`];
    if (seen) {
      blendedMobs++;
      // Only the mob's own drops blend: its shared tables (world drops) keep classic-db, and containers already count
      // as their contents, so a Forever rate for the container itself would count it twice.
      const shared = new Set(drops.refs.flatMap(([ref]) => sharedTable(ref).loot.map(([item]) => item)));
      const own = (item: number) => !containers.has(item) && !shared.has(item);
      drops.loot = corrected(drops.loot, lootCorrections(itemCounts(drops), stacks, seen, own));
    }
    const money = (Number(t.MinLootGold) + Number(t.MaxLootGold)) / 2;
    const gold = forever.gold[id];
    drops.coin += gold?.[3] ? blend(gold[0] * gold[3], gold[3], money) : money;
    if (!hasLoot(drops) && !drops.refs.length) continue;
    addSource(
      {
        kind: "mob",
        id,
        name: String(t.Name),
        level: [Number(t.MinLevel), Number(t.MaxLevel)],
        elite: Number(t.Rank) > 0,
        hostile: hostileTemplates.has(Number(t.Faction)),
        respawn: respawnOf(id),
        ...drops,
      },
      where,
    );
  }

  // Mobs only Forever has, once they have enough kills for their counts to stand on their own. forever-db does not say
  // whether they attack on sight, so they count as hostile.
  for (const [key, seen] of Object.entries(forever.seen)) {
    const id = Number(key.slice(1));
    const npc = forever.npc[id];
    if (!key.startsWith("c") || classicMobs.has(id) || !npc || forever.nfac[id] || killsOf(seen) < MIN_KILLS) continue;
    const where = foreverSpots(id);
    if (!where.size) continue;
    const drops = toLoot(foreverLoot(stacks, seen));
    const gold = forever.gold[id];
    if (gold?.[3]) drops.coin += gold[0];
    // A mob without a name or known levels cannot be shown or filtered by level, so it stays out.
    const [name, , minLevel, maxLevel, rank] = npc;
    if (name === null || minLevel === null || maxLevel === null) continue;
    addSource({ kind: "mob", id, name, level: [minLevel, maxLevel], elite: (rank ?? 0) > 0, hostile: true, respawn: DEFAULT_RESPAWN, ...drops, refs: [] }, where);
  }

  const gatherSkill = new Map<number, { kind: "herb" | "ore"; skill: number }>();
  for (const lock of csv(input.lock, LOCK_COLUMNS, "Lock")) {
    for (let i = 0; i < 8; i++) {
      const kind = SKILL_KIND[Number(lock[`_Index_${i}`])];
      if (Number(lock[`Type_${i}`]) === LOCK_KEY_SKILL && kind) {
        gatherSkill.set(Number(lock.ID), { kind, skill: Number(lock[`Skill_${i}`]) });
      }
    }
  }
  const objectLoot = indexLoot(lootRows(sql, "gameobject_loot_template"));
  const objectSpawns = spawnsByZone(objectsLua).spawns;
  for (const t of rows(sql, "gameobject_template", ["entry", "type", "name", "data0", "data1", "data2", "data3"])) {
    const where = objectSpawns.get(Number(t.entry));
    if (!where?.size) continue;
    if (Number(t.type) === GAMEOBJECT_TYPE_FISHINGHOLE) {
      // A pool yields between data2 and data3 catches, each one roll of its loot.
      const catches = (Number(t.data2) + Math.max(Number(t.data2), Number(t.data3))) / 2;
      const drops = roll(objectLoot, Number(t.data1));
      if (!hasLoot(drops) && !drops.refs.length) continue;
      addSource(
        {
          kind: "pool",
          id: Number(t.entry),
          name: String(t.name),
          catches,
          coin: drops.coin * catches,
          loot: scale(drops.loot, catches),
          refs: scale(drops.refs, catches),
        },
        where,
      );
      continue;
    }
    const gather = gatherSkill.get(Number(t.data0));
    if (Number(t.type) !== GAMEOBJECT_TYPE_CHEST || !gather) continue;
    const drops = roll(objectLoot, Number(t.data1));
    if (!hasLoot(drops) && !drops.refs.length) continue;
    addSource(
      {
        kind: gather.kind,
        id: Number(t.entry),
        name: String(t.name),
        skill: gather.skill,
        ...drops,
      },
      where,
    );
  }

  // Open water: fishing loot is keyed by area, a zone or one of its subzones. A subzone without its own
  // skill uses its zone's. Only zones that also have spawns count, which leaves out instances and open sea.
  const zoneIds = new Set(sources.flatMap((s) => s.zones.map(([zone]) => zone)));
  const areaRows = csv(areaCsv, ["ID", "ParentAreaID", "AreaName_lang"], "AreaTable");
  const parentArea = new Map(areaRows.map((a) => [Number(a.ID), Number(a.ParentAreaID)]));
  const zoneOf = (area: number) => {
    let id = area;
    for (let i = 0; i < MAX_AREA_DEPTH && parentArea.get(id); i++) id = parentArea.get(id)!;
    return id;
  };
  // The hover rectangle of a subzone's map overlay outlines where it lies; an overlay can serve several areas.
  const areaRects = new Map<number, Rect>();
  for (const o of csv(overlayCsv, OVERLAY_COLUMNS, "WorldMapOverlay")) {
    const x = (v: string) => round((Number(v) / MAP_WIDTH) * 100);
    const y = (v: string) => round((Number(v) / MAP_HEIGHT) * 100);
    const rect: Rect = [x(o.HitRectLeft), y(o.HitRectTop), x(o.HitRectRight), y(o.HitRectBottom)];
    for (let i = 0; i < OVERLAY_AREAS; i++) {
      const area = Number(o[`AreaID_${i}`]);
      if (!area) continue;
      const known = areaRects.get(area);
      areaRects.set(
        area,
        known
          ? [Math.min(known[0], rect[0]), Math.min(known[1], rect[1]), Math.max(known[2], rect[2]), Math.max(known[3], rect[3])]
          : rect,
      );
    }
  }
  const fishingSkill = new Map(rows(sql, "skill_fishing_base_level", ["entry", "skill"]).map((r) => [Number(r.entry), Number(r.skill)]));
  const fishingLoot = indexLoot(fishingRows);
  for (const area of fishingLoot.keys()) {
    const zone = zoneOf(area);
    if (!zoneIds.has(zone) || !zoneNames.has(area)) continue;
    const drops = roll(fishingLoot, area);
    if (!hasLoot(drops) && !drops.refs.length) continue;
    const rect = area !== zone ? areaRects.get(area) : undefined;
    sources.push({
      kind: "fish",
      id: area,
      name: zoneNames.get(area)!,
      skill: fishingSkill.get(area) ?? fishingSkill.get(zone) ?? 0,
      ...(rect && { rect }),
      ...drops,
      zones: [[zone, 1]],
    });
  }

  // Open water of a zone with one fishing area blends the recorded catches. Zones with coastal subzones keep classic-db,
  // because the recorded mix does not say where in the zone a catch came from. Only fish AzerothAngler tracks change:
  // junk it does not track keeps its rate. Pool fish (AzerothAngler's school and pool fish, and fish classic-db only
  // gives from pools) keep theirs, since the recorded catches include pools. Seasonal fish keep theirs too: the catches
  // were recorded in one season.
  const SEASONAL = new Set([13755, 13756]);
  const areas = sources.filter((s) => s.kind === "fish");
  const openWater = new Set(areas.flatMap((area) => [...itemCounts(area).keys()]));
  const schools = new Set([
    ...angler.fish.filter((f) => f.kind === "school" || f.spots.some((s) => s.water === "pool" || s.water === "school")).map((f) => f.itemId),
    ...sources.filter((s) => s.kind === "pool").flatMap((pool) => [...itemCounts(pool).keys()].filter((item) => !openWater.has(item))),
  ]);
  const tracked = new Set(angler.fish.map((f) => f.itemId));
  const fishingStacks = averageStacks(fishingRows);
  const blendedFish = (item: number) => tracked.has(item) && !schools.has(item) && !SEASONAL.has(item) && !containers.has(item);
  for (const area of areas) {
    const zone = area.zones[0][0];
    if (area.id !== zone || areas.some((other) => other !== area && other.zones[0][0] === zone)) continue;
    const classic = itemCounts(area);
    const schoolShare = [...schools].reduce((sum, item) => sum + (classic.get(item) ?? 0), 0);
    const seen = zoneCatches(angler.rates, zone, schools, schoolShare);
    if (!seen) continue;
    blendedFishing++;
    // The area's shared tables become its own loot, so every fish it yields can blend.
    area.coin += area.refs.reduce((sum, [ref, rolls]) => sum + rolls * sharedTable(ref).coin, 0);
    area.refs = [];
    area.loot = corrected([...classic].map(([item, n]) => [item, round(n)]), lootCorrections(classic, fishingStacks, seen, blendedFish));
  }

  const areaNames = new Map(areaRows.map((a) => [Number(a.ID), a.AreaName_lang]));
  const nameOf = (zone: number) => (foreverZones.has(zone) ? areaNames.get(zone) : zoneNames.get(zone));
  // New Forever zones have no classic-db fishing, so their open water uses the recorded catches alone, for the same fish.
  // Where AzerothAngler names no skill for the zone, it needs the most any of its caught fish needs anywhere.
  const fishSkill = new Map(angler.fish.map((f) => [f.itemId, f.skill]));
  const foreverFishing = new Map<number, number>();
  for (const zone of foreverZones) {
    const seen = zoneCatches(angler.rates, zone, schools, 0);
    if (!zoneIds.has(zone) || !seen) continue;
    const caught = Object.fromEntries(Object.entries(seen).filter(([item]) => blendedFish(Number(item))));
    const skill = angler.rates.zones[zone]?.skill ?? Math.max(...Object.keys(caught).map((item) => fishSkill.get(Number(item)) ?? 1));
    const drops = toLoot(foreverLoot(fishingStacks, caught));
    if (!hasLoot(drops)) continue;
    sources.push({ kind: "fish", id: zone, name: nameOf(zone)!, skill, ...drops, refs: [], zones: [[zone, 1]] });
    foreverFishing.set(zone, skill);
  }

  const zones: Zone[] = [...zoneIds]
    .filter((id) => nameOf(id) !== undefined && !BATTLEGROUNDS.has(id))
    .map((id) => {
      const fishing = fishingSkill.get(id) ?? foreverFishing.get(id);
      const outline = foreverZones.has(id) ? forever.zbord[id]?.m : undefined;
      return { id, name: nameOf(id)!, ...(fishing !== undefined && { fishing }), ...(outline && { outline: zoneOutline(outline) }) };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  for (const s of sources) s.zones = s.zones.filter(([zone]) => nameOf(zone) !== undefined && !BATTLEGROUNDS.has(zone));

  const lootTables: World["lootTables"] = {};
  for (const s of sources) for (const [ref] of s.refs) lootTables[ref] = sharedTable(ref);
  const used = new Set(
    [...sources, ...Object.values(lootTables)].flatMap(({ loot }) => loot.map(([item]) => item)),
  );
  const items: Record<number, Item> = {};
  for (const t of itemTemplates) {
    const id = Number(t.entry);
    if (!used.has(id)) continue;
    const n = (col: string) => Number(t[col]);
    const bonding = n("bonding");
    items[id] = {
      name: String(t.name),
      quality: n("Quality"),
      vendor: n("SellPrice"),
      soulbound: bonding === BIND_ON_PICKUP || bonding === QUEST_ITEM,
      bonding,
      unique: n("maxcount") === 1,
      cls: n("class"),
      sub: n("subclass"),
      slot: n("InventoryType"),
      level: n("ItemLevel"),
      requiredLevel: n("RequiredLevel"),
      armor: n("armor"),
      block: n("block"),
      damage: n("dmg_max1") > 0 ? [n("dmg_min1"), n("dmg_max1"), n("dmg_type1")] : undefined,
      speed: n("delay"),
      stats: Array.from({ length: 10 }, (_, i): [number, number] => [n(`stat_type${i + 1}`), n(`stat_value${i + 1}`)]).filter(
        ([, v]) => v !== 0,
      ),
      resistances: RESISTANCES.map((col, school): [number, number] => [school + 1, n(col)]).filter(([, v]) => v !== 0),
      durability: n("MaxDurability"),
      bagSlots: n("ContainerSlots"),
      randomEnchant: n("RandomProperty") > 0,
      description: String(t.description),
    };
  }
  // Items new in Forever only have forever-db's client data: no stats, armor or description.
  for (const id of used) {
    if (items[id]) continue;
    const row = forever.item[id];
    if (!row?.[0]) throw new Error(`item ${id} drops, but neither classic-db nor forever-db describes it`);
    const [, quality, requiredLevel, level, cls, sub, slot] = row;
    const info = forever.iinfo[id];
    const bonding = info?.[0] ?? 0;
    items[id] = {
      name: row[0],
      quality: quality ?? 1,
      vendor: forever.iprice[id]?.[1] ?? 0,
      soulbound: bonding === BIND_ON_PICKUP || bonding === QUEST_ITEM,
      bonding,
      unique: info?.[2] === 1,
      cls: cls ?? 0,
      sub: sub ?? 0,
      slot: slot ?? 0,
      level: level ?? 0,
      requiredLevel: requiredLevel ?? 0,
      armor: 0,
      block: 0,
      speed: info?.[4] ?? 0,
      stats: [],
      resistances: [],
      durability: 0,
      bagSlots: info?.[3] ?? 0,
      randomEnchant: false,
      description: "",
    };
  }

  // Every expected count is positive: a count that is not means a bug in the blend.
  const yields: [string, LootYield][] = [
    ...sources.map((s): [string, LootYield] => [sourceKey(s), s]),
    ...Object.entries(lootTables).map(([id, table]): [string, LootYield] => [`table ${id}`, table]),
  ];
  for (const [where, { loot }] of yields) {
    for (const [item, n] of loot) if (!(n > 0)) throw new Error(`${where} expects ${n} of item ${item}`);
  }

  const world: World = {
    source: `cmangos classic-db ${DUMP} blended with forever-db ${forever.meta.build} drop counts and AzerothAngler (Wowhead) catch counts, spawns from pfQuest and forever-db, areas from wago.tools ${WAGO_BUILD}`,
    zones,
    sources,
    lootTables,
    items,
  };

  const spawnFiles = new Map<number, ZoneSpawns>();
  for (const zone of zones) {
    const spawns: ZoneSpawns = {};
    for (const s of sources) {
      // Open water has no spawn points.
      const p = points.get(sourceKey(s))?.get(zone.id);
      if (p) spawns[sourceKey(s)] = p;
    }
    spawnFiles.set(zone.id, spawns);
  }

  const count = (kind: string) => sources.filter((s) => s.kind === kind).length;
  const summary =
    `${OUT}: ${zones.length} zones, ${count("mob")} mobs, ${count("herb")} herbs, ${count("ore")} ore nodes, ${count("fish")} fishing areas, ${count("pool")} fishing pools, ${containers.size} containers opened, ${Object.keys(lootTables).length} shared loot tables, ${used.size} items`;
  const counts: BuildCounts = {
    zones: zones.length,
    mobs: count("mob"),
    fishingAreas: count("fish"),
    sharedTables: Object.keys(lootTables).length,
    items: used.size,
    blendedMobs,
    blendedFishing,
    pfQuestCreatures: [...units.spawns.values()].filter((zones) => zones.size > 0).length,
    nodes: count("herb") + count("ore"),
  };
  return { world, spawns: spawnFiles, summary, counts };
}

async function main() {
  const inputs = await inputsHash();
  if (
    process.argv.includes("--if-stale") &&
    existsSync(OUT) &&
    existsSync(SPAWNS_DIR) &&
    existsSync(FINGERPRINT) &&
    readFileSync(FINGERPRINT, "utf8") === inputs
  ) {
    console.log(`${OUT} is up to date`);
    return;
  }

  const { world, spawns, summary, counts } = build(await download());
  checkFloors(counts);
  await Bun.write(OUT, JSON.stringify(world));
  await rm(SPAWNS_DIR, { recursive: true, force: true });
  for (const [zone, points] of spawns) await Bun.write(`${SPAWNS_DIR}/${zone}.json`, JSON.stringify(points));
  await Bun.write(FINGERPRINT, inputs);
  console.log(summary);
}

if (import.meta.main) await main();
