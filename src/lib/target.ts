import type { Rates } from "./scoring";
import type { Source, World, Zone } from "./world";

export interface TargetSource {
  source: Source;
  spawns: number;
  /** Expected number of the target item per kill, gather, catch or pool. */
  perAction: number;
}

export interface TargetZone {
  zone: Zone;
  spawns: number;
  /** Kills, gathers, casts or pools per hour, weighted by spawns, when only those sources are farmed. */
  actionsPerHour: number;
  /** Expected target items per hour, each source at the rate of its kind. */
  perHour: number;
  sources: TargetSource[];
}

export type TargetSort = "spawns" | "rate";

export type Target = { kind: "item"; id: number } | { kind: "mob"; id: number };

export function mobZones(world: World, mobId: number, rates: Rates): TargetZone[] {
  const mob = world.sources.find((s) => s.kind === "mob" && s.id === mobId);
  if (!mob) return [];
  const zoneById = new Map(world.zones.map((z) => [z.id, z]));
  return mob.zones
    .flatMap(([id, spawns]) => {
      const zone = zoneById.get(id);
      return zone
        ? [{ zone, spawns, actionsPerHour: rates.mob, perHour: rates.mob, sources: [{ source: mob, spawns, perAction: 1 }] }]
        : [];
    })
    .sort((a, b) => b.spawns - a.spawns);
}

export type ItemSource = Omit<TargetSource, "spawns">;

function expectedCount(source: Source, item: number, tables: Map<number, number>): number {
  let n = source.loot.find(([id]) => id === item)?.[1] ?? 0;
  for (const [table, rolls] of source.refs) n += rolls * (tables.get(table) ?? 0);
  return n;
}

/** Mobs count when asked for, or when nothing else yields the item. */
export const includesMobs = (found: ItemSource[], include: boolean) => include || found.every((s) => s.source.kind === "mob");

/** Every mob, node, fishing area and pool that can yield the item, with the expected count per action. */
export function itemSources(world: World, item: number): ItemSource[] {
  const tables = new Map<number, number>();
  for (const [table, { loot }] of Object.entries(world.lootTables)) {
    const n = loot.find(([id]) => id === item)?.[1];
    if (n) tables.set(Number(table), n);
  }
  const found: ItemSource[] = [];
  for (const source of world.sources) {
    const perAction = expectedCount(source, item, tables);
    if (perAction > 0) found.push({ source, perAction });
  }
  return found;
}

export function targetZones(world: World, found: ItemSource[], sort: TargetSort, includeMobs: boolean, rates: Rates): TargetZone[] {
  const byZone = new Map<number, TargetSource[]>();
  for (const { source, perAction } of found) {
    if (source.kind === "mob" && !includeMobs) continue;
    for (const [zone, spawns] of source.zones) {
      const list = byZone.get(zone);
      if (list) list.push({ source, spawns, perAction });
      else byZone.set(zone, [{ source, spawns, perAction }]);
    }
  }

  const results: TargetZone[] = [];
  for (const zone of world.zones) {
    const sources = byZone.get(zone.id);
    if (!sources) continue;
    const spawns = sources.reduce((sum, s) => sum + s.spawns, 0);
    const actionsPerHour = sources.reduce((sum, s) => sum + s.spawns * rates[s.source.kind], 0) / spawns;
    const perHour = sources.reduce((sum, s) => sum + s.spawns * s.perAction * rates[s.source.kind], 0) / spawns;
    sources.sort((a, b) => b.spawns * b.perAction - a.spawns * a.perAction);
    results.push({ zone, spawns, actionsPerHour, perHour, sources });
  }
  const key = (z: TargetZone) => (sort === "spawns" ? z.spawns : z.perHour);
  return results.sort((a, b) => key(b) - key(a) || b.perHour - a.perHour);
}
