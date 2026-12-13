import type { Source } from "./world";

export const formatOdds = (n: number) => (n >= 1 ? `×${n.toFixed(1)}` : `${(n * 100).toFixed(n < 0.01 ? 2 : 1)}%`);

export function describeSource(source: Source): string {
  if (source.kind !== "mob") return `skill ${source.skill}`;
  const [min, max] = source.level;
  return `lvl ${min}${max !== min ? `–${max}` : ""}${source.elite ? " elite" : ""}`;
}
