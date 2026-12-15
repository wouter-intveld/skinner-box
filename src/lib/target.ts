import { catchChance, respawnsPerHour, type Rates } from "./scoring";
import type { Source, World, Zone } from "./world";

export interface TargetSource {
  source: Source;
  spawns: number;
  /** Share of casts that catch something at the fishing skill; 1 for anything but open water. */
  catches: number;
  /** Expected number of the target item per kill, gather, cast or pool. */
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
  /** The zone's mob spawns respawn too slowly for the kill rate, so mobs count at fewer kills per hour. */
  respawnLimited: boolean;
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
      if (!zone) return [];
      const kills = Math.min(rates.mob, respawnsPerHour([{ source: mob, spawns }]));
      const sources = [{ source: mob, spawns, catches: 1, perAction: 1 }];
      return [{ zone, spawns, actionsPerHour: kills, perHour: kills, sources, respawnLimited: kills < rates.mob }];
    })
    .sort((a, b) => b.spawns - a.spawns);
}

/** A source with the expected count per kill, gather, catch or pool, before the fishing skill applies. */
export type ItemSource = Omit<TargetSource, "spawns" | "catches">;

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

/**
 * The lowest fishing skill at which a fishing area or pool in `found` yields the item, when `fishing` reaches none of
 * them. Undefined when the skill already reaches one, or when no source depends on fishing skill.
 */
export function fishingNeeded(world: World, found: ItemSource[], fishing: number): number | undefined {
  const fishingOf = new Map(world.zones.map((z) => [z.id, z.fishing ?? 0]));
  const needs = found.flatMap(({ source }) => {
    if (source.kind === "fish") return [source.skill];
    if (source.kind === "pool") return source.zones.map(([zone]) => fishingOf.get(zone)).filter((n) => n !== undefined);
    return [];
  });
  const lowest = Math.min(...needs);
  return needs.length > 0 && lowest > fishing ? lowest : undefined;
}

/** Open water counts per cast at the fishing skill's catch chance; pools need the fishing skill of their zone, as in `zoneYields`. */
export function targetZones(
  world: World,
  found: ItemSource[],
  sort: TargetSort,
  includeMobs: boolean,
  rates: Rates,
  fishing: number,
): TargetZone[] {
  const fishingOf = new Map(world.zones.map((z) => [z.id, z.fishing ?? 0]));
  const byZone = new Map<number, TargetSource[]>();
  for (const { source, perAction: perCatch } of found) {
    if (source.kind === "mob" && !includeMobs) continue;
    const catches = source.kind === "fish" ? catchChance(fishing, source.skill) : 1;
    const perAction = catches * perCatch;
    if (perAction === 0) continue;
    for (const [zone, spawns] of source.zones) {
      if (source.kind === "pool" && (fishingOf.get(zone) ?? 0) > fishing) continue;
      const list = byZone.get(zone);
      if (list) list.push({ source, spawns, catches, perAction });
      else byZone.set(zone, [{ source, spawns, catches, perAction }]);
    }
  }

  const results: TargetZone[] = [];
  for (const zone of world.zones) {
    const sources = byZone.get(zone.id);
    if (!sources) continue;
    const spawns = sources.reduce((sum, s) => sum + s.spawns, 0);
    const mobs = sources.filter((s) => s.source.kind === "mob");
    const kills = mobs.length ? Math.min(rates.mob, respawnsPerHour(mobs)) : rates.mob;
    const rate = (s: TargetSource) => (s.source.kind === "mob" ? kills : rates[s.source.kind]);
    const actionsPerHour = sources.reduce((sum, s) => sum + s.spawns * rate(s), 0) / spawns;
    const perHour = sources.reduce((sum, s) => sum + s.spawns * s.perAction * rate(s), 0) / spawns;
    sources.sort((a, b) => b.spawns * b.perAction - a.spawns * a.perAction);
    results.push({ zone, spawns, actionsPerHour, perHour, sources, respawnLimited: kills < rates.mob });
  }
  const key = (z: TargetZone) => (sort === "spawns" ? z.spawns : z.perHour);
  return results.sort((a, b) => key(b) - key(a) || b.perHour - a.perHour);
}
