// Builds the world from its sources, without touching the network or the disk.

import { skinsOf, sourceKey, type Loot, type Source, type World, type ZoneSpawns } from "../../src/lib/world";
import type { AzerothAngler } from "../sources/azerothAngler";
import { DUMP, type ClassicDb } from "../sources/classicDb";
import type { ForeverDb } from "../sources/foreverDb";
import type { PfQuest, Spawns } from "../sources/pfQuest";
import { WAGO_BUILD, type Wago } from "../sources/wago";
import { lootBook } from "./book";
import { fishing } from "./fishing";
import type { BuildCounts } from "./floors";
import { itemRecords } from "./items";
import { mobs } from "./mobs";
import { objects } from "./objects";
import { zoneIndex, zoneList } from "./zones";

export interface Sources {
  classic: ClassicDb;
  pfQuest: PfQuest;
  wago: Wago;
  forever: ForeverDb;
  angler: AzerothAngler;
}

export interface BuildResult {
  world: World;
  /** Spawn points per zone id, one file each. */
  spawns: Map<number, ZoneSpawns>;
  counts: BuildCounts;
  summary: string;
}

/** Every expected count is positive: a count that is not means a bug in the blend. */
function checkPositive(sources: Source[], tables: World["lootTables"]) {
  const yields: [string, Loot][] = [
    ...sources.map((s): [string, Loot] => [sourceKey(s), [...s.loot, ...skinsOf(s)]]),
    ...Object.entries(tables).map(([id, table]): [string, Loot] => [`table ${id}`, table.loot]),
  ];
  for (const [where, loot] of yields) {
    for (const [item, n] of loot) if (!(n > 0)) throw new Error(`${where} expects ${n} of item ${item}`);
  }
}

/** pfQuest's positions on Forever's maps, which every zone shows. */
function onForeverMaps(pfQuest: PfQuest, reframed: Wago["reframed"]): PfQuest {
  const move = (spawns: Spawns): Spawns =>
    new Map([...spawns].map(([id, zones]) => [id, new Map([...zones].map(([zone, points]) => [zone, points.map(reframed.get(zone) ?? ((p) => p))]))]));
  return { ...pfQuest, creatures: move(pfQuest.creatures), objects: move(pfQuest.objects) };
}

export function build(sources: Sources): BuildResult {
  const input = { ...sources, pfQuest: onForeverMaps(sources.pfQuest, sources.wago.reframed) };
  const { classic, pfQuest, wago, forever } = input;
  const book = lootBook(classic);
  const index = zoneIndex(pfQuest, forever, wago);
  const { mobs: mobsPlaced, blended: blendedMobs } = mobs(input, book, index);
  const { objects: objectsPlaced, limited: limitedNodes } = objects(classic, pfQuest, wago, book);
  const placed = [...mobsPlaced, ...objectsPlaced];
  const spawned = placed.map((p) => p.source);
  const water = fishing(input, book, index, spawned);
  const all: Source[] = [...spawned, ...water.areas];
  const zones = zoneList(new Set(spawned.flatMap((s) => s.zones.map(([zone]) => zone))), index, water.skills);
  for (const s of all) s.zones = s.zones.filter(([zone]) => index.nameOf(zone) !== undefined);

  const lootTables: World["lootTables"] = {};
  for (const s of all) for (const [ref] of s.refs) lootTables[ref] = book.sharedTable(ref);
  const used = new Set([...all, ...Object.values(lootTables)].flatMap(({ loot }) => loot.map(([item]) => item)));
  for (const s of all) for (const [item] of skinsOf(s)) used.add(item);
  checkPositive(all, lootTables);

  const points = new Map(placed.map(({ source, where }) => [sourceKey(source), where]));
  const spawns = new Map(
    zones.map((zone): [number, ZoneSpawns] => [
      zone.id,
      Object.fromEntries(
        spawned.flatMap((s) => {
          const here = points.get(sourceKey(s))?.get(zone.id);
          return here ? [[sourceKey(s), here]] : [];
        }),
      ),
    ]),
  );

  const count = (kind: Source["kind"]) => all.filter((s) => s.kind === kind).length;
  const counts: BuildCounts = {
    zones: zones.length,
    mobs: count("mob"),
    skinnableMobs: all.filter((s) => skinsOf(s).length > 0).length,
    fishingAreas: count("fish"),
    sharedTables: Object.keys(lootTables).length,
    items: used.size,
    blendedMobs,
    blendedFishing: water.blended,
    pfQuestCreatures: [...pfQuest.creatures.values()].filter((zones) => zones.size > 0).length,
    nodes: count("herb") + count("ore"),
    limitedNodes,
  };
  return {
    world: {
      source: `cmangos classic-db ${DUMP} blended with forever-db ${forever.meta.build} drop counts and AzerothAngler (Wowhead) catch counts, spawns from pfQuest and forever-db, areas from wago.tools ${WAGO_BUILD}`,
      zones,
      sources: all,
      lootTables,
      items: itemRecords(used, classic, forever),
    },
    spawns,
    counts,
    summary: `${zones.length} zones, ${count("mob")} mobs (${counts.skinnableMobs} skinnable), ${count("herb")} herbs, ${count("ore")} ore nodes, ${count("fish")} fishing areas, ${count("pool")} fishing pools, ${book.containers.size} containers opened, ${counts.sharedTables} shared loot tables, ${used.size} items`,
  };
}
