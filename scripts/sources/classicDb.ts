// cmangos classic-db: the loot tables, creatures, objects and items of the 1.12 server.

import type { Item } from "../../src/lib/world";
import type { LootRow } from "../world/loot";
import { cached } from "./cache";
import { objectAppearances, type Appearance } from "./objectSpawns";
import { rows, type Row } from "./sql";

export const DUMP = "ClassicDB_1_12_1_z2815";
const URL = `https://raw.githubusercontent.com/cmangos/classic-db/master/Full_DB/${DUMP}.sql.gz`;

/** The median classic-db respawn time, for creatures without a known one. */
export const DEFAULT_RESPAWN = 300;

const DAY_MINUTES = 1440;
const ITEM_FLAG_OPENABLE = 4;
const BIND_ON_PICKUP = 1;
const QUEST_ITEM = 4;
const RESISTANCES = ["holy_res", "fire_res", "nature_res", "frost_res", "shadow_res", "arcane_res"];
const STATS = Array.from({ length: 10 }, (_, i) => [`stat_type${i + 1}`, `stat_value${i + 1}`]);

const LOOT_COLUMNS = ["entry", "item", "ChanceOrQuestChance", "groupid", "mincountOrRef", "maxcount", "condition_id"] as const;
const CREATURE_COLUMNS = ["Entry", "Faction", "LootId", "SkinningLootId", "MinLootGold", "MaxLootGold", "Name", "MinLevel", "MaxLevel", "Rank"] as const;
const OBJECT_COLUMNS = ["entry", "type", "name", "data0", "data1", "data2", "data3"] as const;
const ITEM_COLUMNS = [
  ...["entry", "Flags", "lockid", "minMoneyLoot", "maxMoneyLoot", "name", "Quality", "SellPrice", "bonding", "maxcount"],
  ...["class", "subclass", "InventoryType", "ItemLevel", "RequiredLevel", "armor", "block", "dmg_min1", "dmg_max1"],
  ...["dmg_type1", "delay", "MaxDurability", "ContainerSlots", "RandomProperty", "description", ...RESISTANCES, ...STATS.flat()],
];

const LOOT_TABLES = ["creature", "reference", "item", "gameobject", "fishing", "skinning"] as const;

export interface Creature {
  id: number;
  name: string;
  faction: number;
  lootId: number;
  /** Its entry in the skinning table; 0 when it cannot be skinned. */
  skinId: number;
  /** Average coin per kill. */
  money: number;
  level: [min: number, max: number];
  elite: boolean;
}

export interface GameObject {
  id: number;
  name: string;
  type: number;
  data: [number, number, number, number];
}

export interface ClassicDb {
  loot: Record<(typeof LOOT_TABLES)[number], LootRow[]>;
  items: Map<number, Item>;
  /** Containers that open without a key, with the coin inside. */
  openable: { id: number; minMoney: number; maxMoney: number }[];
  creatures: Creature[];
  /** Seconds before a creature comes back, for creatures with spawns. */
  respawn: Map<number, number>;
  /** Creatures with a spawn outside game events. */
  regular: Set<number>;
  /** How often objects appear, per pool or spawn group. */
  appearances: Appearance[];
  objects: GameObject[];
  /** Fishing skill per area. */
  fishingSkill: Map<number, number>;
}

export const isSoulbound = (bonding: number) => bonding === BIND_ON_PICKUP || bonding === QUEST_ITEM;

const lootRows = (sql: string, table: string): LootRow[] =>
  rows(sql, table, LOOT_COLUMNS).map((r) => ({
    entry: Number(r.entry),
    item: Number(r.item),
    chance: Number(r.ChanceOrQuestChance),
    group: Number(r.groupid),
    minOrRef: Number(r.mincountOrRef),
    max: Number(r.maxcount),
    condition: Number(r.condition_id),
  }));

/** Creatures with a spawn that is there every day: one tied to nights counts, one tied to a holiday, an invasion or the AQ war does not. */
export function regularCreatures(sql: string, entries: Map<number, number[]>): Set<number> {
  const occasional = new Set(
    rows(sql, "game_event", ["entry", "occurence", "linkedTo"])
      .filter((e) => Number(e.occurence) !== DAY_MINUTES || Number(e.linkedTo) !== 0)
      .map((e) => Number(e.entry)),
  );
  // A negative event removes the spawn while it lasts, so that spawn is regular.
  const tied = new Set(
    rows(sql, "game_event_creature", ["guid", "event"]).filter((r) => occasional.has(Number(r.event))).map((r) => Number(r.guid)),
  );
  // Groups that depend on a world state spawn only during the war efforts and quest events that set it.
  const conditional = new Set(
    spawnGroups(sql, "creature").filter((g) => Number(g.WorldState) || Number(g.WorldStateExpression)).map((g) => Number(g.Id)),
  );
  for (const r of rows(sql, "spawn_group_spawn", ["Id", "Guid"])) if (conditional.has(Number(r.Id))) tied.add(Number(r.Guid));
  return new Set(
    rows(sql, "creature", ["guid", "id"]).flatMap((r) =>
      tied.has(Number(r.guid)) ? [] : Number(r.id) ? [Number(r.id)] : (entries.get(Number(r.guid)) ?? []),
    ),
  );
}

function itemOf(t: Row): Item {
  const n = (column: string) => Number(t[column]);
  const bonding = n("bonding");
  return {
    name: String(t.name),
    quality: n("Quality"),
    vendor: n("SellPrice"),
    soulbound: isSoulbound(bonding),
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
    stats: STATS.map(([type, value]): [number, number] => [n(type), n(value)]).filter(([, v]) => v !== 0),
    resistances: RESISTANCES.map((column, school): [number, number] => [school + 1, n(column)]).filter(([, v]) => v !== 0),
    durability: n("MaxDurability"),
    bagSlots: n("ContainerSlots"),
    randomEnchant: n("RandomProperty") > 0,
    description: String(t.description),
  };
}

type Spawned = "creature" | "gameobject";
const GROUP_TYPE: Record<Spawned, number> = { creature: 0, gameobject: 1 };

/** Spawn groups of one type: creature and object guids overlap, so the two are never mixed. */
const spawnGroups = (sql: string, table: Spawned) =>
  rows(sql, "spawn_group", ["Id", "Type", "WorldState", "WorldStateExpression"]).filter((g) => Number(g.Type) === GROUP_TYPE[table]);

/** Entries per spawn guid, for spawns that name none themselves and pick one of these. */
export function spawnEntries(sql: string, table: Spawned): Map<number, number[]> {
  const entries = new Map<number, Set<number>>();
  const add = (guid: number, entry: number) => entries.set(guid, (entries.get(guid) ?? new Set()).add(entry));
  for (const r of rows(sql, `${table}_spawn_entry`, ["guid", "entry"])) add(Number(r.guid), Number(r.entry));
  const members = new Map(spawnGroups(sql, table).map((g): [number, number[]] => [Number(g.Id), []]));
  for (const r of rows(sql, "spawn_group_entry", ["Id", "Entry"])) members.get(Number(r.Id))?.push(Number(r.Entry));
  for (const r of rows(sql, "spawn_group_spawn", ["Id", "Guid"])) for (const entry of members.get(Number(r.Id)) ?? []) add(Number(r.Guid), entry);
  return new Map([...entries].map(([guid, found]) => [guid, [...found]]));
}

/**
 * Averages respawns per hour, not seconds, so one spawn with a timer of days does not hide the others. A spawn that
 * picks one of several entries counts for each with its share.
 */
export function respawnTimes(sql: string, entries: Map<number, number[]>): Map<number, number> {
  const rates = new Map<number, number[]>();
  for (const r of rows(sql, "creature", ["guid", "id", "spawntimesecsmin", "spawntimesecsmax"])) {
    const seconds = (Number(r.spawntimesecsmin) + Number(r.spawntimesecsmax)) / 2;
    const ids = Number(r.id) ? [Number(r.id)] : (entries.get(Number(r.guid)) ?? []);
    for (const id of ids) {
      const known = rates.get(id) ?? [];
      if (seconds > 0) known.push(1 / (seconds * ids.length));
      rates.set(id, known);
    }
  }
  return new Map(
    [...rates].map(([id, list]) => [id, list.length ? Math.round(list.length / list.reduce((sum, n) => sum + n, 0)) : DEFAULT_RESPAWN]),
  );
}

export function parseClassicDb(sql: string): ClassicDb {
  const creatureSpawns = spawnEntries(sql, "creature");
  const items = rows(sql, "item_template", ITEM_COLUMNS);
  return {
    loot: Object.fromEntries(LOOT_TABLES.map((t) => [t, lootRows(sql, `${t}_loot_template`)])) as ClassicDb["loot"],
    items: new Map(items.map((t) => [Number(t.entry), itemOf(t)])),
    openable: items
      .filter((t) => Number(t.Flags) & ITEM_FLAG_OPENABLE && Number(t.lockid) === 0)
      .map((t) => ({ id: Number(t.entry), minMoney: Number(t.minMoneyLoot), maxMoney: Number(t.maxMoneyLoot) })),
    creatures: rows(sql, "creature_template", CREATURE_COLUMNS).map((t) => ({
      id: Number(t.Entry),
      name: String(t.Name),
      faction: Number(t.Faction),
      lootId: Number(t.LootId),
      skinId: Number(t.SkinningLootId),
      money: (Number(t.MinLootGold) + Number(t.MaxLootGold)) / 2,
      level: [Number(t.MinLevel), Number(t.MaxLevel)],
      elite: Number(t.Rank) > 0,
    })),
    respawn: respawnTimes(sql, creatureSpawns),
    regular: regularCreatures(sql, creatureSpawns),
    appearances: objectAppearances(sql, spawnEntries(sql, "gameobject")),
    objects: rows(sql, "gameobject_template", OBJECT_COLUMNS).map((t) => ({
      id: Number(t.entry),
      name: String(t.name),
      type: Number(t.type),
      data: [Number(t.data0), Number(t.data1), Number(t.data2), Number(t.data3)],
    })),
    fishingSkill: new Map(rows(sql, "skill_fishing_base_level", ["entry", "skill"]).map((r) => [Number(r.entry), Number(r.skill)])),
  };
}

export const loadClassicDb = async () => parseClassicDb(await cached(`${DUMP}.sql`, URL, true));
