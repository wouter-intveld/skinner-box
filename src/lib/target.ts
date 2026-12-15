import { KINDS } from "./prefs";
import { availability, fishingSkill, placements, respawnsPerHour, withSkins, type Placement, type Rates } from "./scoring";
import { skinsOf, type FarmKind, type Source, type World, type Zone } from "./world";

export interface TargetSource extends Placement {
  /** How it is farmed for the target: skinning for a mob whose skins yield the item, else its own kind. */
  farm: FarmKind;
  /** Expected number of the target item per kill, gather, cast or pool. */
  unitsPerAction: number;
}

export interface TargetZone {
  zone: Zone;
  spawns: number;
  /** Kills, gathers, casts or pools per hour, weighted by spawns, when only those sources are farmed. */
  actionsPerHour: number;
  /** Expected target items per hour, each source at the rate of its kind. */
  perHour: number;
  sources: TargetSource[];
  /** Some spawns respawn too slowly for the rate of their kind, so they count at fewer actions per hour. */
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
      const kills = Math.min(rates.mob, availability({ source: mob, spawns }));
      const sources: TargetSource[] = [{ source: mob, farm: "mob", spawns, catches: 1, unitsPerAction: 1 }];
      return [{ zone, spawns, actionsPerHour: kills, perHour: kills, sources, respawnLimited: kills < rates.mob }];
    })
    .sort((a, b) => b.spawns - a.spawns);
}

/** A source with the expected number of the item per kill, gather, catch or pool, before the fishing skill applies. Skins add to a mob's drops. */
export interface ItemSource {
  source: Source;
  farm: FarmKind;
  units: number;
}

function expectedCount(source: Source, item: number, tables: Map<number, number>): number {
  let n = source.loot.find(([id]) => id === item)?.[1] ?? 0;
  for (const [table, rolls] of source.refs) n += rolls * (tables.get(table) ?? 0);
  return n;
}

/** Every mob, node, fishing area and pool that can yield the item, with the expected count per action. */
export function itemSources(world: World, item: number): ItemSource[] {
  const tables = new Map<number, number>();
  for (const [table, { loot }] of Object.entries(world.lootTables)) {
    const n = loot.find(([id]) => id === item)?.[1];
    if (n) tables.set(Number(table), n);
  }
  const found: ItemSource[] = [];
  for (const source of world.sources) {
    const skins = skinsOf(source).find(([id]) => id === item)?.[1] ?? 0;
    const units = expectedCount(source, item, tables) + skins;
    if (units > 0) found.push({ source, farm: skins > 0 ? "skin" : source.kind, units });
  }
  return found;
}

/** The part of an item's sources its farm counts, which also decides the controls the farm needs. */
export interface ItemFarm {
  sources: ItemSource[];
  /** Kinds of farm among `sources`, each at its own rate. */
  kinds: FarmKind[];
  /** Whether including mobs is a choice, because something else yields the item too. */
  mobsOptional: boolean;
}

/**
 * Mobs that only drop the item count when asked for or when nothing else yields it; mobs skinned for it always count, as
 * gathering does. Those without a regular spawn count only for an item nothing else yields.
 */
export function itemFarm(found: ItemSource[], includeMobs: boolean): ItemFarm {
  const mobsOptional = found.some(({ source }) => source.kind !== "mob");
  const onlyUnranked = found.every(({ source }) => source.kind === "mob" && source.unranked);
  const sources = found.filter(
    ({ source, farm }) =>
      source.kind !== "mob" || ((farm === "skin" || includeMobs || !mobsOptional) && (onlyUnranked || !source.unranked)),
  );
  return { sources, kinds: KINDS.filter((kind) => sources.some((s) => s.farm === kind)), mobsOptional };
}

/**
 * The lowest fishing skill at which a fishing area or pool in `found` yields the item, when `fishing` reaches none of
 * them. Undefined when the skill already reaches one, or when no source depends on fishing skill.
 */
export function fishingNeeded(world: World, found: ItemSource[], fishing: number): number | undefined {
  const zoneById = new Map(world.zones.map((z) => [z.id, z]));
  const needs = found.flatMap(({ source }) =>
    source.zones.flatMap(([id]) => {
      const zone = zoneById.get(id);
      return (zone && fishingSkill(source, zone)) ?? [];
    }),
  );
  const lowest = Math.min(...needs);
  return needs.length > 0 && lowest > fishing ? lowest : undefined;
}

/** The zones of an item farm's `sources`. Open water counts per cast at the fishing skill's catch chance. */
export function targetZones(
  world: World,
  farmed: ItemSource[],
  sort: TargetSort,
  rates: Rates,
  fishing: number,
): TargetZone[] {
  const bySource = new Map(farmed.map((s) => [s.source, s]));
  const byZone = placements(world, bySource.keys(), fishing);

  const results: TargetZone[] = [];
  for (const zone of world.zones) {
    const placed = byZone.get(zone.id);
    if (!placed) continue;
    const sources = placed.map((p): TargetSource => {
      const { farm, units } = bySource.get(p.source)!;
      return { ...(farm === "skin" ? withSkins(p) : p), farm, unitsPerAction: p.catches * units };
    });
    const spawns = sources.reduce((sum, s) => sum + s.spawns, 0);
    // Sources of one kind weigh by how often they respawn; kinds share the hour by their number of spawns.
    const kinds = [...new Set(sources.map((s) => s.farm))].map((kind) => {
      const same = sources.filter((s) => s.farm === kind);
      const actions = Math.min(rates[kind], respawnsPerHour(same) ?? Infinity);
      const available = same.reduce((sum, s) => sum + availability(s), 0);
      return {
        share: same.reduce((sum, s) => sum + s.spawns, 0) / spawns,
        actions,
        perAction: same.reduce((sum, s) => sum + availability(s) * s.unitsPerAction, 0) / available,
        limited: actions < rates[kind],
      };
    });
    const actionsPerHour = kinds.reduce((sum, k) => sum + k.share * k.actions, 0);
    const perHour = kinds.reduce((sum, k) => sum + k.share * k.actions * k.perAction, 0);
    sources.sort((a, b) => availability(b) * b.unitsPerAction - availability(a) * a.unitsPerAction);
    results.push({ zone, spawns, actionsPerHour, perHour, sources, respawnLimited: kinds.some((k) => k.limited) });
  }
  const key = (z: TargetZone) => (sort === "spawns" ? z.spawns : z.perHour);
  return results.sort((a, b) => key(b) - key(a) || b.perHour - a.perHour);
}
