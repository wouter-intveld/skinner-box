// pfQuest: where creatures and objects spawn, in percent of the Classic zone maps, and the names of zones.

import type { Point } from "../../src/lib/world";
import { cached } from "./cache";

const DB = "https://raw.githubusercontent.com/shagu/pfQuest/master/db";

/** Spawn points per zone for each creature or object id. */
export type Spawns = Map<number, Map<number, Point[]>>;

export interface PfQuest {
  zoneNames: Map<number, string>;
  creatures: Spawns;
  /** Creatures friendly to a player faction. */
  friendly: Set<number>;
  objects: Spawns;
}

export function parseSpawns(lua: string): { spawns: Spawns; friendly: Set<number> } {
  const spawns: Spawns = new Map();
  const friendly = new Set<number>();
  let id = 0;
  let zones: Map<number, Point[]> | undefined;
  for (const line of lua.split("\n")) {
    const entry = /^  \[(\d+)\] = \{$/.exec(line);
    if (entry) {
      id = Number(entry[1]);
      zones = new Map();
      spawns.set(id, zones);
      continue;
    }
    if (/^\s+\["fac"\] = "[AH]+",$/.test(line)) {
      friendly.add(id);
      continue;
    }
    const coord = /^\s+\[\d+\] = \{ ([\d.]+), ([\d.]+), (\d+), \d+ \},$/.exec(line);
    if (coord && zones) {
      const zone = Number(coord[3]);
      const points = zones.get(zone) ?? [];
      points.push([Number(coord[1]), Number(coord[2])]);
      zones.set(zone, points);
    }
  }
  return { spawns, friendly };
}

export const parseZoneNames = (lua: string) =>
  new Map([...lua.matchAll(/\[(\d+)\] = "(.*)",/g)].map((m) => [Number(m[1]), m[2].replace(/\\'/g, "'")]));

export async function loadPfQuest(): Promise<PfQuest> {
  const [zones, units, objects] = await Promise.all([
    cached("pf-zones.lua", `${DB}/enUS/zones.lua`),
    cached("pf-units.lua", `${DB}/units.lua`),
    cached("pf-objects.lua", `${DB}/objects.lua`),
  ]);
  const creatures = parseSpawns(units);
  return { zoneNames: parseZoneNames(zones), creatures: creatures.spawns, friendly: creatures.friendly, objects: parseSpawns(objects).spawns };
}
