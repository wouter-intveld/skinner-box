// Which zones the world has, and where forever-db places creatures in them.

import type { Point, Zone } from "../../src/lib/world";
import type { ForeverDb } from "../sources/foreverDb";
import type { PfQuest } from "../sources/pfQuest";
import type { Wago } from "../sources/wago";
import { zoneMapAreas, zoneOutline, zoneSpots, zonesByMap } from "./forever";

const BATTLEGROUNDS = new Set([2597, 3277, 3358]);

export interface ZoneIndex {
  /**
   * Zones new in Forever (and Mount Hyjal, unused in Classic): they have no pfQuest spawns and no Classic map image, so
   * the app draws their outline instead.
   */
  foreverZones: Set<number>;
  /** Undefined for areas that are no zone of the world. */
  nameOf: (zone: number) => string | undefined;
  /** forever-db's map spots of a creature per zone. */
  spots: (creature: number) => Map<number, Point[]>;
}

export function zoneIndex(pfQuest: PfQuest, forever: ForeverDb, wago: Wago): ZoneIndex {
  const pfQuestZones = new Set([...pfQuest.creatures.values()].flatMap((zones) => [...zones.keys()]));
  const foreverZones = new Set(zoneMapAreas(forever).filter((area) => !pfQuestZones.has(area)));
  const maps = zonesByMap(forever.zbord, new Set([...pfQuestZones, ...foreverZones]));
  return {
    foreverZones,
    nameOf: (zone) =>
      BATTLEGROUNDS.has(zone) ? undefined : foreverZones.has(zone) ? wago.areas.get(zone)?.name : pfQuest.zoneNames.get(zone),
    spots: (creature) => zoneSpots(forever.spz[`c${creature}`] ?? {}, maps),
  };
}

/** The zones in `ids` the world has, by name, with their fishing skill and, for Forever's own zones, their outline. */
export function zoneList(ids: Iterable<number>, index: ZoneIndex, forever: ForeverDb, fishing: Map<number, number>): Zone[] {
  return [...ids]
    .flatMap((id): Zone[] => {
      const name = index.nameOf(id);
      if (name === undefined) return [];
      const skill = fishing.get(id);
      const outline = index.foreverZones.has(id) ? forever.zbord[id]?.m : undefined;
      return [{ id, name, ...(skill !== undefined && { fishing: skill }), ...(outline && { outline: zoneOutline(outline) }) }];
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}
