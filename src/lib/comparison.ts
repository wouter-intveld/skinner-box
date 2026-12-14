import type { FarmView } from "./farmView";
import type { ZoneResult } from "./scoring";
import type { SourceKind } from "./world";

export const MAX_COMPARED = 3;

/**
 * Zones picked for side-by-side comparison, in pick order, under one ranked activity. Only this tab's memory
 * holds it: never links, history, favorites or preferences, so Back, a reload or a new tab starts empty.
 */
export interface Comparison {
  /** The ranked kind the zones were picked under; undefined on a target view. */
  readonly scope: SourceKind | undefined;
  readonly ids: readonly number[];
}

export const NO_COMPARISON: Comparison = { scope: undefined, ids: [] };

export const comparisonScope = (view: FarmView | undefined): SourceKind | undefined =>
  view?.view === "ranked" ? view.filter.kind : undefined;

/** The zones compared under the activity on screen; a comparison from another activity holds none. */
export const comparedIds = (c: Comparison, scope: SourceKind | undefined): readonly number[] =>
  c.scope === scope ? c.ids : [];

export function toggleCompared(c: Comparison, scope: SourceKind | undefined, id: number): Comparison {
  const ids = comparedIds(c, scope);
  if (ids.includes(id)) return { scope, ids: ids.filter((x) => x !== id) };
  if (ids.length >= MAX_COMPARED) return c;
  return { scope, ids: [...ids, id] };
}

/** Removes every zone; a comparison that already holds none comes back as it is. */
export const clearCompared = (c: Comparison, scope: SourceKind | undefined): Comparison =>
  comparedIds(c, scope).length ? { scope, ids: [] } : c;

/**
 * The rows that can show a zone has left the results, or undefined while they cannot: with no prices on screen,
 * or while other prices load and the rows on screen still come from the previous book.
 */
export const settledRows = (
  rows: readonly ZoneResult[],
  prices: { shown: boolean; loading: boolean },
): readonly ZoneResult[] | undefined => (prices.shown && !prices.loading ? rows : undefined);

/**
 * Brings a comparison in line with the results on screen. Another activity starts over without reporting
 * removals, even while prices load. Unsettled `rows` (see `settledRows`) drop nothing: zones are missing then,
 * not ineligible. Settled rows drop the zones they no longer offer and keep the rest in pick order. Returns `c`
 * itself when nothing changes.
 */
export function reconcileCompared(
  c: Comparison,
  scope: SourceKind | undefined,
  rows: readonly ZoneResult[] | undefined,
): { comparison: Comparison; removed: number[] } {
  if (c.scope !== scope) return { comparison: { scope, ids: [] }, removed: [] };
  if (!rows) return { comparison: c, removed: [] };
  const offered = new Set(rows.map((z) => z.zone.id));
  const removed = c.ids.filter((id) => !offered.has(id));
  if (!removed.length) return { comparison: c, removed };
  return { comparison: { scope, ids: c.ids.filter((id) => offered.has(id)) }, removed };
}

/** The current rows of the compared zones, in pick order, so amounts always follow the prices on screen. */
export function comparedRows(ids: readonly number[], rows: readonly ZoneResult[]): ZoneResult[] {
  const byId = new Map(rows.map((z) => [z.zone.id, z]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}
