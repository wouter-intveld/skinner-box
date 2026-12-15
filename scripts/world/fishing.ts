// Open water: classic-db's fishing areas, blended with AzerothAngler's catch counts, and the water of Forever's zones.

import type { FishingArea, Rect, Source } from "../../src/lib/world";
import type { AzerothAngler } from "../sources/azerothAngler";
import type { ClassicDb } from "../sources/classicDb";
import type { PfQuest } from "../sources/pfQuest";
import type { Wago } from "../sources/wago";
import { corrected, round, yieldsAnything, type LootBook } from "./book";
import { averageStacks, foreverLoot, lootCorrections, zoneCatches } from "./forever";
import { indexLoot } from "./loot";
import type { ZoneIndex } from "./zones";

const MAX_AREA_DEPTH = 5;
// World map overlays are placed on a 1002 x 668 canvas, the frame of the zone map images.
const MAP_WIDTH = 1002;
const MAP_HEIGHT = 668;
/** Raw Winter Squid and Raw Summer Bass: the catches were recorded in one season. */
const SEASONAL = new Set([13755, 13756]);

/** Where each subzone lies on its zone map, in percent: an overlay can show several areas, and an area several overlays. */
function areaRects(overlays: Wago["overlays"]): Map<number, Rect> {
  const x = (n: number) => round((n / MAP_WIDTH) * 100);
  const y = (n: number) => round((n / MAP_HEIGHT) * 100);
  const rects = new Map<number, Rect>();
  for (const { rect, areas } of overlays) {
    const [left, top, right, bottom] = [x(rect[0]), y(rect[1]), x(rect[2]), y(rect[3])];
    for (const area of areas) {
      const known = rects.get(area);
      rects.set(
        area,
        known ? [Math.min(known[0], left), Math.min(known[1], top), Math.max(known[2], right), Math.max(known[3], bottom)] : [left, top, right, bottom],
      );
    }
  }
  return rects;
}

interface FishingInput {
  classic: ClassicDb;
  pfQuest: PfQuest;
  wago: Wago;
  angler: AzerothAngler;
}

export interface Fishing {
  areas: FishingArea[];
  /** Fishing areas whose catches blend AzerothAngler's counts. */
  blended: number;
  /** Fishing skill per zone, for the zones with fishing. */
  skills: Map<number, number>;
}

/** `spawned` is every mob, node and pool: only zones with spawns get open water, which leaves out instances and open sea. */
export function fishing({ classic, pfQuest, wago, angler }: FishingInput, book: LootBook, index: ZoneIndex, spawned: Source[]): Fishing {
  const zoneIds = new Set(spawned.flatMap((s) => s.zones.map(([zone]) => zone)));
  const zoneOf = (area: number) => {
    let id = area;
    for (let i = 0; i < MAX_AREA_DEPTH && wago.areas.get(id)?.parent; i++) id = wago.areas.get(id)!.parent;
    return id;
  };
  const rects = areaRects(wago.overlays);
  const loot = indexLoot(classic.loot.fishing);
  const areas: FishingArea[] = [];
  // Fishing loot is keyed by area, a zone or one of its subzones. A subzone without its own skill uses its zone's.
  for (const area of loot.keys()) {
    const zone = zoneOf(area);
    const name = pfQuest.zoneNames.get(area);
    if (!zoneIds.has(zone) || name === undefined) continue;
    const drops = book.roll(loot, area);
    if (!yieldsAnything(drops)) continue;
    const rect = area !== zone ? rects.get(area) : undefined;
    const skill = classic.fishingSkill.get(area) ?? classic.fishingSkill.get(zone) ?? 0;
    areas.push({ kind: "fish", id: area, name, skill, ...(rect && { rect }), ...drops, zones: [[zone, 1]] });
  }

  // Pool fish are AzerothAngler's school and pool fish, and fish classic-db only gives from pools. The recorded catches
  // include pools, so pool fish keep classic-db. So does junk AzerothAngler does not track.
  const openWater = new Set(areas.flatMap((area) => [...book.itemCounts(area).keys()]));
  const poolFish = new Set([
    ...angler.fish.filter((f) => f.kind === "school" || f.spots.some((s) => s.water === "pool" || s.water === "school")).map((f) => f.itemId),
    ...spawned.filter((s) => s.kind === "pool").flatMap((pool) => [...book.itemCounts(pool).keys()].filter((item) => !openWater.has(item))),
  ]);
  const tracked = new Map(angler.fish.map((f) => [f.itemId, f.skill]));
  const blends = (item: number) => tracked.has(item) && !poolFish.has(item) && !SEASONAL.has(item) && !book.containers.has(item);
  const stacks = averageStacks(classic.loot.fishing);

  let blended = 0;
  for (const area of areas) {
    const zone = area.zones[0][0];
    // Zones with coastal subzones keep classic-db: the recorded mix does not say where in the zone a catch came from.
    if (area.id !== zone || areas.some((other) => other !== area && other.zones[0][0] === zone)) continue;
    const counts = book.itemCounts(area);
    const poolShare = [...poolFish].reduce((sum, item) => sum + (counts.get(item) ?? 0), 0);
    const seen = zoneCatches(angler.rates, zone, poolFish, poolShare);
    if (!seen) continue;
    blended++;
    // The area's shared tables become its own loot, so every fish it yields can blend.
    area.coin += area.refs.reduce((sum, [ref, rolls]) => sum + rolls * book.sharedTable(ref).coin, 0);
    area.refs = [];
    area.loot = corrected([...counts].map(([item, n]) => [item, round(n)]), lootCorrections(counts, stacks, seen, blends));
  }

  const skills = new Map(classic.fishingSkill);
  // Forever's own zones have no classic-db fishing, so their open water uses the recorded catches alone, for the same
  // fish. Where AzerothAngler names no skill for the zone, it needs the most any fish caught there needs anywhere.
  for (const zone of index.foreverZones) {
    const seen = zoneCatches(angler.rates, zone, poolFish, 0);
    if (!zoneIds.has(zone) || !seen) continue;
    const caught = Object.fromEntries(Object.entries(seen).filter(([item]) => blends(Number(item))));
    const drops = book.toLoot(foreverLoot(stacks, caught));
    if (!yieldsAnything({ ...drops, refs: [] })) continue;
    const skill = angler.rates.zones[zone]?.skill ?? Math.max(...Object.keys(caught).map((item) => tracked.get(Number(item)) ?? 1));
    areas.push({ kind: "fish", id: zone, name: index.nameOf(zone)!, skill, ...drops, refs: [], zones: [[zone, 1]] });
    if (!skills.has(zone)) skills.set(zone, skill);
  }
  return { areas, blended, skills };
}
