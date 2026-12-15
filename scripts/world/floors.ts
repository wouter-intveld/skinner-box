// Minimum counts for the build's output: a source that silently stops matching stops the build instead of shrinking
// world.json.

export interface BuildCounts {
  zones: number;
  mobs: number;
  /** Mobs with a skinning table in classic-db. */
  skinnableMobs: number;
  fishingAreas: number;
  sharedTables: number;
  items: number;
  /** Mobs whose loot blends forever-db's kill counts. */
  blendedMobs: number;
  /** Fishing areas whose catches blend AzerothAngler's counts. */
  blendedFishing: number;
  /** Creatures pfQuest places, which forever-db's spots would otherwise quietly stand in for. */
  pfQuestCreatures: number;
  /** Herb and ore nodes, placed by pfQuest's objects only. */
  nodes: number;
  /** Pairs of a zone and a herb or ore type whose node limit classic-db names. */
  limitedNodes: number;
}

/** About 80% of the counts of the build of 2026-12-15: a legitimate upstream shrink stays above, a lost source does not. */
export const FLOORS: BuildCounts = {
  zones: 39,
  mobs: 2280,
  skinnableMobs: 530,
  fishingAreas: 94,
  sharedTables: 350,
  items: 4150,
  blendedMobs: 1570,
  blendedFishing: 18,
  pfQuestCreatures: 5370,
  nodes: 60,
  limitedNodes: 320,
};

export function checkFloors(counts: BuildCounts, floors: BuildCounts = FLOORS) {
  const low = (Object.keys(floors) as (keyof BuildCounts)[]).filter((k) => counts[k] < floors[k]);
  if (low.length) {
    const detail = low.map((k) => `${k} ${counts[k]} < ${floors[k]}`).join(", ");
    throw new Error(`build output below its floors, an upstream source probably changed format: ${detail}`);
  }
}
