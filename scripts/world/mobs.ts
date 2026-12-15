// Mobs: classic-db's creatures worth farming, blended with Forever's kill counts, and the mobs only Forever has.

import type { Mob, Point } from "../../src/lib/world";
import { DEFAULT_RESPAWN, type ClassicDb } from "../sources/classicDb";
import type { ForeverDb } from "../sources/foreverDb";
import type { PfQuest } from "../sources/pfQuest";
import type { Wago } from "../sources/wago";
import { corrected, yieldsAnything, type LootBook } from "./book";
import { MIN_KILLS, averageStacks, blend, foreverLoot, killsOf, lootCorrections } from "./forever";
import { indexLoot } from "./loot";
import { placed, type Placed } from "./placed";
import type { ZoneIndex } from "./zones";

interface MobInput {
  classic: ClassicDb;
  pfQuest: PfQuest;
  wago: Wago;
  forever: ForeverDb;
}

export function mobs({ classic, pfQuest, wago, forever }: MobInput, book: LootBook, zones: ZoneIndex): { mobs: Placed<Mob>[]; blended: number } {
  const loot = indexLoot(classic.loot.creature);
  const skins = indexLoot(classic.loot.skinning);
  const stacks = averageStacks([...classic.loot.creature, ...classic.loot.reference]);
  const found: Placed<Mob>[] = [];
  const add = (mob: Omit<Mob, "zones">, where: Map<number, Point[]>) => found.push(placed<Mob>(mob, where));

  let blended = 0;
  for (const creature of classic.creatures) {
    const { id } = creature;
    // pfQuest has no spawns for some mobs Forever players met; forever-db's map spots fill in.
    const spawns = pfQuest.creatures.get(id);
    const where = spawns?.size ? spawns : zones.spots(id);
    if (!where.size || pfQuest.friendly.has(id) || wago.peaceful.has(creature.faction)) continue;
    const drops = book.roll(loot, creature.lootId);
    const seen = forever.seen[`c${id}`];
    if (seen) {
      blended++;
      // Only the mob's own drops blend: its shared tables (world drops) keep classic-db, and containers already count
      // as their contents, so a Forever rate for the container itself would count it twice.
      const shared = new Set(drops.refs.flatMap(([ref]) => book.sharedTable(ref).loot.map(([item]) => item)));
      const own = (item: number) => !book.containers.has(item) && !shared.has(item);
      drops.loot = corrected(drops.loot, lootCorrections(book.itemCounts(drops), stacks, seen, own));
    }
    // classic-db lacks spawns for some ordinary mobs too; enough Forever kills show that those can be farmed.
    const missing = !classic.respawn.has(id);
    const hasRegularSpawn = classic.regular.has(id) || (missing && killsOf(seen ?? {}) >= MIN_KILLS);
    const gold = forever.gold[id];
    drops.coin += gold?.kills ? blend(gold.average * gold.kills, gold.kills, creature.money) : creature.money;
    if (!yieldsAnything(drops)) continue;
    // Skins keep classic-db's rates: forever-db names skins per mob too, but not how many corpses they were counted over.
    const skin = book.rollFlat(skins, creature.skinId).loot;
    add(
      {
        kind: "mob",
        id,
        name: creature.name,
        level: creature.level,
        elite: creature.elite,
        hostile: wago.hostile.has(creature.faction),
        respawn: classic.respawn.get(id) ?? DEFAULT_RESPAWN,
        ...(!hasRegularSpawn && { unranked: true as const }),
        ...(skin.length > 0 && { skin }),
        ...drops,
      },
      where,
    );
  }

  // Once they have enough kills for their counts to stand on their own. forever-db does not say whether they attack on
  // sight, so they count as hostile.
  const known = new Set(classic.creatures.map((c) => c.id));
  for (const [key, seen] of Object.entries(forever.seen)) {
    const id = Number(key.slice(1));
    const npc = forever.npc[id];
    if (!key.startsWith("c") || known.has(id) || !npc || forever.nfac[id] || killsOf(seen) < MIN_KILLS) continue;
    const where = zones.spots(id);
    // A mob without a name or known levels cannot be shown or filtered by level, so it stays out.
    const { name, minLevel, maxLevel, rank } = npc;
    if (!where.size || name === null || minLevel === null || maxLevel === null) continue;
    const drops = book.toLoot(foreverLoot(stacks, seen));
    const gold = forever.gold[id];
    if (gold?.kills) drops.coin += gold.average;
    add({ kind: "mob", id, name, level: [minLevel, maxLevel], elite: (rank ?? 0) > 0, hostile: true, respawn: DEFAULT_RESPAWN, ...drops, refs: [] }, where);
  }
  return { mobs: found, blended };
}
