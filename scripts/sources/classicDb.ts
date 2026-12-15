// cmangos classic-db: the loot tables, creatures, objects and items of the 1.12 server.

import type { Item } from "../../src/lib/world";
import type { LootRow } from "../world/loot";
import { cached } from "./cache";
import { rows, type Row } from "./sql";

export const DUMP = "ClassicDB_1_12_1_z2815";
const URL = `https://raw.githubusercontent.com/cmangos/classic-db/master/Full_DB/${DUMP}.sql.gz`;

const ITEM_FLAG_OPENABLE = 4;
const BIND_ON_PICKUP = 1;
const QUEST_ITEM = 4;
const RESISTANCES = ["holy_res", "fire_res", "nature_res", "frost_res", "shadow_res", "arcane_res"];
const STATS = Array.from({ length: 10 }, (_, i) => [`stat_type${i + 1}`, `stat_value${i + 1}`]);

const LOOT_COLUMNS = ["entry", "item", "ChanceOrQuestChance", "groupid", "mincountOrRef", "maxcount", "condition_id"] as const;
const CREATURE_COLUMNS = ["Entry", "Faction", "LootId", "MinLootGold", "MaxLootGold", "Name", "MinLevel", "MaxLevel", "Rank"] as const;
const OBJECT_COLUMNS = ["entry", "type", "name", "data0", "data1", "data2", "data3"] as const;
const ITEM_COLUMNS = [
  ...["entry", "Flags", "lockid", "minMoneyLoot", "maxMoneyLoot", "name", "Quality", "SellPrice", "bonding", "maxcount"],
  ...["class", "subclass", "InventoryType", "ItemLevel", "RequiredLevel", "armor", "block", "dmg_min1", "dmg_max1"],
  ...["dmg_type1", "delay", "MaxDurability", "ContainerSlots", "RandomProperty", "description", ...RESISTANCES, ...STATS.flat()],
];

const LOOT_TABLES = ["creature", "reference", "item", "gameobject", "fishing"] as const;

export interface Creature {
  id: number;
  name: string;
  faction: number;
  lootId: number;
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
  /** Average seconds before a killed creature comes back, for creatures with spawns. */
  respawn: Map<number, number>;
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

function respawnTimes(sql: string): Map<number, number> {
  const sums = new Map<number, [total: number, spawns: number]>();
  for (const r of rows(sql, "creature", ["id", "spawntimesecsmin", "spawntimesecsmax"])) {
    const seconds = (Number(r.spawntimesecsmin) + Number(r.spawntimesecsmax)) / 2;
    if (!(seconds > 0)) continue;
    const [total, spawns] = sums.get(Number(r.id)) ?? [0, 0];
    sums.set(Number(r.id), [total + seconds, spawns + 1]);
  }
  return new Map([...sums].map(([id, [total, spawns]]) => [id, Math.round(total / spawns)]));
}

export function parseClassicDb(sql: string): ClassicDb {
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
      money: (Number(t.MinLootGold) + Number(t.MaxLootGold)) / 2,
      level: [Number(t.MinLevel), Number(t.MaxLevel)],
      elite: Number(t.Rank) > 0,
    })),
    respawn: respawnTimes(sql),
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
