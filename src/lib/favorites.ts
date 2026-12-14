import { encodeFarmQuery, parseFarmQuery, resolveFarmView, type FarmView } from "./farmView";
import { KIND_TEXT } from "./format";
import type { World } from "./world";

/** The localStorage key of saved farms, kept apart from the `settings` preferences. */
export const FAVORITES_KEY = "farmFavorites";
/**
 * Version 2 lists may hold frequent rankings (`rank=frequent`), which a version 1 app cannot show. Version 1 lists
 * read as they are and are only rewritten as version 2 by an explicit save or removal.
 */
const VERSION = 2;
const READABLE = new Set<unknown>([1, VERSION]);

/** Unlike a shared link, a favorite remembers the zone on screen even when the view follows the top result. */
export function favoriteQuery(view: FarmView, displayedZone: number | null): string {
  return encodeFarmQuery({ ...view, zone: displayedZone });
}

export interface StoredFavorites {
  /** Canonical farm queries, newest first. */
  views: string[];
  /** False when a newer version of the app wrote the list, which this version must leave alone. */
  writable: boolean;
}

/** Only the exact query `encodeFarmQuery` writes counts, so one farm never appears under two spellings. */
function isCanonical(entry: unknown): entry is string {
  if (typeof entry !== "string") return false;
  const parsed = parseFarmQuery(entry);
  return parsed !== null && parsed.notices.length === 0 && encodeFarmQuery(parsed.view) === entry;
}

export function parseFavorites(raw: string | null): StoredFavorites {
  const empty = { views: [], writable: true };
  if (raw === null) return empty;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return empty;
  }
  if (typeof data !== "object" || data === null || !("version" in data)) return empty;
  const { version } = data;
  if (typeof version === "number" && Number.isInteger(version) && version > VERSION) return { views: [], writable: false };
  if (!READABLE.has(version) || !("views" in data) || !Array.isArray(data.views)) return empty;
  return { views: [...new Set(data.views.filter(isCanonical))], writable: true };
}

export const serializeFavorites = (views: string[]) => JSON.stringify({ version: VERSION, views });

/** The list with the query saved first or removed; the same array when that changes nothing. */
export function withFavorite(views: string[], query: string, saved: boolean): string[] {
  if (views.includes(query) === saved) return views;
  return saved ? [query, ...views] : views.filter((v) => v !== query);
}

export type FavoriteEntry =
  | { query: string; available: true; view: FarmView; title: string; detail: string; place: string }
  | { query: string; available: false };

/**
 * How a saved query reads in the list. A farm whose item or mob the world lacks stays unavailable rather than
 * opening another farm; whether a pinned zone still has anything to farm is only checked when it is opened.
 */
export function describeFavorite(query: string, world: World): FavoriteEntry {
  const parsed = parseFarmQuery(query);
  if (!parsed || resolveFarmView(parsed.view, world).notices.length) return { query, available: false };
  const view = parsed.view;
  const place = view.zone === null ? "Follow top result" : (world.zones.find((z) => z.id === view.zone)?.name ?? `Zone ${view.zone}`);
  const entry = { query, available: true as const, view, place };
  switch (view.view) {
    case "ranked": {
      const f = view.filter;
      const rank = view.rank ? " · Frequent items + coin" : "";
      if (f.kind === "mob") return { ...entry, title: "Mobs", detail: `Levels ${f.minLevel}–${f.maxLevel} · ${f.elites ? "with" : "no"} elites${rank}` };
      return { ...entry, title: KIND_TEXT[f.kind].label, detail: `${KIND_TEXT[f.kind].skill} ${f.skill}${rank}` };
    }
    case "item":
      return {
        ...entry,
        title: world.items[view.id].name,
        detail: `Item · ${view.sort === "rate" ? "most per hour" : "most spawns"} · ${view.mobs ? "mobs included" : "mobs left out"}`,
      };
    case "mob":
      return { ...entry, title: world.sources.find((s) => s.kind === "mob" && s.id === view.id)!.name, detail: "Mob" };
  }
}
