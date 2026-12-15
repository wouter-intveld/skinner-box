import type { Item } from "../../src/lib/world";
import { isSoulbound, type ClassicDb } from "../sources/classicDb";
import type { ForeverDb } from "../sources/foreverDb";

/** An item new in Forever: forever-db has only the client's data, so it has no stats, armor or description. */
function foreverItem(id: number, forever: ForeverDb): Item {
  const known = forever.item[id];
  if (!known?.name) throw new Error(`item ${id} drops, but neither classic-db nor forever-db describes it`);
  const { bonding, maxCount, bagSlots, speed } = forever.iinfo[id] ?? { bonding: 0, maxCount: 0, bagSlots: 0, speed: 0 };
  return {
    name: known.name,
    quality: known.quality ?? 1,
    vendor: forever.iprice[id]?.sell ?? 0,
    soulbound: isSoulbound(bonding),
    bonding,
    unique: maxCount === 1,
    cls: known.cls ?? 0,
    sub: known.sub ?? 0,
    slot: known.slot ?? 0,
    level: known.level ?? 0,
    requiredLevel: known.requiredLevel ?? 0,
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
