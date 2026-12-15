// Herb and ore nodes, and fishing pools.

import type { FishingPool, GatherNode } from "../../src/lib/world";
import type { ClassicDb } from "../sources/classicDb";
import type { PfQuest } from "../sources/pfQuest";
import type { Wago } from "../sources/wago";
import { scale, yieldsAnything, type LootBook } from "./book";
import { indexLoot } from "./loot";
import { placed, type Placed } from "./placed";

const CHEST = 3;
const FISHING_HOLE = 25;
const round = (n: number) => Number(n.toPrecision(4));

/** Times per hour nodes of each name appear in each zone, keyed `zone|name`, for the zones a pool or group names. */
function appearancesByZone(classic: ClassicDb, zones: [zone: number, name: string][]): Map<string, number> {
  // The longest name wins, and "The Barrens" also matches "Barrens".
  const names = zones.map(([zone, name]): [number, string] => [zone, name.replace(/^The /, "").toLowerCase()]).sort((a, b) => b[1].length - a[1].length);
  const zoneOf = new Map<string, number | undefined>();
  const objectNames = new Map(classic.objects.map((o) => [o.id, o.name]));
  const perHour = new Map<string, number>();
  for (const { place, object, perHour: n } of classic.appearances) {
    if (!zoneOf.has(place)) zoneOf.set(place, names.find(([, name]) => place.toLowerCase().includes(name))?.[0]);
    const zone = zoneOf.get(place);
    if (zone === undefined) continue;
    const key = `${zone}|${objectNames.get(object)}`;
    perHour.set(key, (perHour.get(key) ?? 0) + n);
  }
  return perHour;
}

/**
 * Gives every node the times per hour it appears in each zone. Objects with one name share that name's number by their
 * spots. A node whose limit is unknown in a zone counts as an average spot of its kind.
 */
function limitNodes(nodes: GatherNode[], classic: ClassicDb, zoneNames: PfQuest["zoneNames"]): number {
  const zones = [...new Set(nodes.flatMap((s) => s.zones.map(([zone]) => zone)))].flatMap((zone): [number, string][] => {
    const name = zoneNames.get(zone);
    return name === undefined ? [] : [[zone, name]];
  });
  const known = appearancesByZone(classic, zones);
  let limited = 0;
  for (const kind of ["herb", "ore"] as const) {
    const ofKind = nodes.filter((s) => s.kind === kind);
    const spots = new Map<string, number>();
    for (const s of ofKind) for (const [zone, n] of s.zones) spots.set(`${zone}|${s.name}`, (spots.get(`${zone}|${s.name}`) ?? 0) + n);
    const named = [...spots].filter(([key]) => known.has(key));
    limited += named.length;
    const average = named.reduce((sum, [key]) => sum + known.get(key)!, 0) / named.reduce((sum, [, n]) => sum + n, 0);
    for (const s of ofKind) {
      s.zones = s.zones.map(([zone, n]) => {
        const key = `${zone}|${s.name}`;
        return [zone, n, round(n * (known.has(key) ? known.get(key)! / spots.get(key)! : average))];
      });
    }
  }
  return limited;
}

export function objects(classic: ClassicDb, pfQuest: PfQuest, wago: Wago, book: LootBook): { objects: Placed<GatherNode | FishingPool>[]; limited: number } {
  const loot = indexLoot(classic.loot.gameobject);
  const found: Placed<GatherNode | FishingPool>[] = [];
  const nodes: GatherNode[] = [];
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
    const node = placed<GatherNode>({ kind: gathering.kind, id, name, skill: gathering.skill, ...drops }, where);
    nodes.push(node.source);
    found.push(node);
  }
  return { objects: found, limited: limitNodes(nodes, classic, pfQuest.zoneNames) };
}
