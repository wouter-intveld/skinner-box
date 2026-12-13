import type { Source, World, Zone } from "./world";

export interface TargetSource {
  source: Source;
  spawns: number;
  /** Expected number of the target item per kill or gather. */
  perAction: number;
}

export interface TargetZone {
  zone: Zone;
  spawns: number;
  /** Expected target items per kill or gather when only those sources are farmed. */
  perAction: number;
  sources: TargetSource[];
}

export type TargetSort = "spawns" | "rate";

export type Target = { kind: "item"; id: number } | { kind: "mob"; id: number };

export function mobZones(world: World, mobId: number): TargetZone[] {
  const mob = world.sources.find((s) => s.kind === "mob" && s.id === mobId);
  if (!mob) return [];
  const zoneById = new Map(world.zones.map((z) => [z.id, z]));
  return mob.zones
    .flatMap(([id, spawns]) => {
      const zone = zoneById.get(id);
      return zone ? [{ zone, spawns, perAction: 1, sources: [{ source: mob, spawns, perAction: 1 }] }] : [];
    })
    .sort((a, b) => b.spawns - a.spawns);
}

export type ItemSource = Omit<TargetSource, "spawns">;

function expectedCount(source: Source, item: number, tables: Map<number, number>): number {
  let n = source.loot.find(([id]) => id === item)?.[1] ?? 0;
  for (const [table, rolls] of source.refs) n += rolls * (tables.get(table) ?? 0);
  return n;
}

/** Every mob and node that can yield the item, with the expected count per kill or gather. */
export function itemSources(world: World, item: number): ItemSource[] {
  const tables = new Map<number, number>();
  for (const [table, loot] of Object.entries(world.lootTables)) {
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

export function targetZones(world: World, found: ItemSource[], sort: TargetSort, includeMobs: boolean): TargetZone[] {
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
    const perAction = sources.reduce((sum, s) => sum + s.spawns * s.perAction, 0) / spawns;
    sources.sort((a, b) => b.spawns * b.perAction - a.spawns * a.perAction);
    results.push({ zone, spawns, perAction, sources });
  }
  const key = (z: TargetZone) => (sort === "spawns" ? z.spawns : z.perAction);
  return results.sort((a, b) => key(b) - key(a) || b.perAction - a.perAction);
}
