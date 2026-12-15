import type { Point, Source } from "../../src/lib/world";

/** A source with its spawn points per zone; the world keeps only their number, the spawn files keep the points. */
export interface Placed<S extends Source = Source> {
  source: S;
  where: Map<number, Point[]>;
}

export const placed = <S extends Source>(source: Omit<S, "zones">, where: Map<number, Point[]>): Placed<S> => ({
  source: { ...source, zones: [...where].map(([zone, points]) => [zone, points.length]) } as unknown as S,
  where,
});
