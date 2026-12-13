import type { Source } from "./world";

export const formatOdds = (n: number) => (n >= 1 ? `×${n.toFixed(1)}` : `${(n * 100).toFixed(n < 0.01 ? 2 : 1)}%`);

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
  if (source.kind !== "mob") return `skill ${source.skill}`;
  const [min, max] = source.level;
  return `lvl ${min}${max !== min ? `–${max}` : ""}${source.elite ? " elite" : ""}`;
}
