import type { Item } from "../../src/lib/world";
import { isSoulbound, type ClassicDb } from "../sources/classicDb";
import type { ForeverDb } from "../sources/foreverDb";

/** An item new in Forever: forever-db has only the client's data, so it has no stats, armor or description. */
function foreverItem(id: number, forever: ForeverDb): Item {
  const [name, quality, requiredLevel, level, cls, sub, slot] = forever.item[id] ?? [null];
  if (!name) throw new Error(`item ${id} drops, but neither classic-db nor forever-db describes it`);
  const [bonding, , maxCount, bagSlots, speed] = forever.iinfo[id] ?? [0, 0, 0, 0, 0];
  return {
    name,
    quality: quality ?? 1,
    vendor: forever.iprice[id]?.[1] ?? 0,
    soulbound: isSoulbound(bonding),
    bonding,
    unique: maxCount === 1,
    cls: cls ?? 0,
    sub: sub ?? 0,
    slot: slot ?? 0,
    level: level ?? 0,
    requiredLevel: requiredLevel ?? 0,
    armor: 0,
    block: 0,
    speed,
    stats: [],
    resistances: [],
    durability: 0,
    bagSlots,
    randomEnchant: false,
    description: "",
  };
}

export const itemRecords = (used: Iterable<number>, classic: ClassicDb, forever: ForeverDb): Record<number, Item> =>
  Object.fromEntries([...used].map((id) => [id, classic.items.get(id) ?? foreverItem(id, forever)]));
