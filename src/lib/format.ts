import { formatCount } from "./session";
import type { Source, SourceKind } from "./world";

/** How each kind of farm reads: its tab, its sources, one action, the rate unit and the skill it needs. */
export const KIND_TEXT: Record<SourceKind, { label: string; sources: string; action: string; actions: string; rate: string; skill?: string }> = {
  mob: { label: "Mobs", sources: "Mobs", action: "kill", actions: "kills", rate: "kills" },
  herb: { label: "Herbs", sources: "Nodes", action: "node", actions: "nodes", rate: "herb nodes", skill: "Herbalism" },
  ore: { label: "Ore", sources: "Nodes", action: "node", actions: "nodes", rate: "ore nodes", skill: "Mining" },
  fish: { label: "Fishing", sources: "Fishing areas", action: "cast", actions: "casts", rate: "casts", skill: "Fishing" },
  pool: { label: "Pools", sources: "Pools", action: "pool", actions: "pools", rate: "pools", skill: "Fishing" },
};

export const formatPercent = (n: number) => `${Math.round(n * 100)}%`;

/** An expected item count for one action: "0.62 per kill", "2.5 per node". */
export const formatExpected = (n: number, action: string) => `${n < 0.01 ? "<0.01" : Number(n.toFixed(2))} per ${action}`;

/** Compact money for chart axes: "1g 20s", "45s", "12c". */
export function shortCopper(copper: number): string {
  const c = Math.round(copper);
  const g = Math.floor(c / 10000);
  const s = Math.floor((c % 10000) / 100);
  if (g >= 100 || (g > 0 && s === 0)) return `${g.toLocaleString()}g`;
  if (g > 0) return `${g}g ${s}s`;
  return s > 0 ? `${s}s` : `${c}c`;
}

export function describeSource(source: Source): string {
  if (source.kind === "pool") return `${source.catches} catches`;
  // A negative area skill means any skill can fish there.
  if (source.kind !== "mob") return `skill ${Math.max(0, source.skill)}`;
  const [min, max] = source.level;
  return `lvl ${min}${max !== min ? `–${max}` : ""}${source.elite ? " elite" : ""}`;
}

/** Open water has no spawn points: an area is fished from anywhere along it. Few of a node's spots are up at once, so nodes add how many appear. */
export function describeSpawns(source: Source, spawns: number, perHour?: number): string {
  if (source.kind === "fish") return "open water";
  return perHour === undefined ? `${spawns} spawns` : `${spawns} spots, about ${formatCount(perHour)}/h`;
}
