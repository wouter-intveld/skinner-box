// Herb and ore nodes, and fishing pools.

import type { FishingPool, GatherNode } from "../../src/lib/world";
import { DEFAULT_RESPAWN, type ClassicDb } from "../sources/classicDb";
import type { PfQuest } from "../sources/pfQuest";
import type { Wago } from "../sources/wago";
import { scale, yieldsAnything, type LootBook } from "./book";
import { indexLoot } from "./loot";
import { placed, type Placed } from "./placed";

const CHEST = 3;
const FISHING_HOLE = 25;
/** Black Lotus: one is up per zone. classic-db does not say so; its spawns carry no pool limit. */
const ONE_PER_ZONE = new Set([176589]);

export function objects(classic: ClassicDb, pfQuest: PfQuest, wago: Wago, book: LootBook): Placed<GatherNode | FishingPool>[] {
  const loot = indexLoot(classic.loot.gameobject);
  const found: Placed<GatherNode | FishingPool>[] = [];
  // A node classic-db does not spawn (Ooze Covered veins, second ids of a vein) borrows the timer of its namesake.
  const byName = new Map(classic.objects.flatMap(({ id, name }) => (classic.objectRespawn.has(id) ? [[name, classic.objectRespawn.get(id)!] as const] : [])));
  const respawnOf = (id: number, name: string) =>
    classic.objectRespawn.get(id) ?? byName.get(name) ?? byName.get(name.replace("Ooze Covered ", "")) ?? DEFAULT_RESPAWN;
  for (const { id, name, type, data } of classic.objects) {
    const where = pfQuest.objects.get(id);
    if (!where?.size) continue;
    if (type === FISHING_HOLE) {
      // A pool yields between data2 and data3 catches, each one roll of its loot.
      const catches = (data[2] + Math.max(data[2], data[3])) / 2;
      const drops = book.roll(loot, data[1]);
      if (!yieldsAnything(drops)) continue;
      const { coin, loot: own, refs } = drops;
      found.push(
        placed<FishingPool>({ kind: "pool", id, name, catches, coin: coin * catches, loot: scale(own, catches), refs: scale(refs, catches) }, where),
      );
      continue;
    }
    const gathering = wago.gathering.get(data[0]);
    if (type !== CHEST || !gathering) continue;
    const drops = book.roll(loot, data[1]);
    if (!yieldsAnything(drops)) continue;
    const limit = ONE_PER_ZONE.has(id) && { onePerZone: true as const };
    found.push(placed<GatherNode>({ kind: gathering.kind, id, name, skill: gathering.skill, respawn: respawnOf(id, name), ...limit, ...drops }, where));
  }
  return found;
}
