import { DEFAULT_SETTINGS, DEFAULT_TARGET_MOBS, DEFAULT_TARGET_SORT, SORTS, isId, parseSettings, usesLevels, usesSkill } from "./prefs";
import type { IncomeMode, Settings } from "./scoring";
import type { TargetSort } from "./target";
import type { World } from "./world";

export type FarmFilter = Omit<Settings, "rates">;

/**
 * A farm a link or bookmark can describe. A `zone` of null follows the best result; a number pins that zone.
 * A ranked view without `rank` ranks by expected income, so links from before the option keep their meaning.
 */
export type FarmView =
  | { view: "ranked"; filter: FarmFilter; zone: number | null; rank?: "frequent" }
  | { view: "item"; id: number; sort: TargetSort; mobs: boolean; zone: number | null }
  | { view: "mob"; id: number; zone: number | null };

export type RankedView = Extract<FarmView, { view: "ranked" }>;

export type FarmNotice = "invalid-link" | "invalid-filter" | "invalid-zone" | "unavailable-zone";

export interface FarmResult {
  view: FarmView;
  notices: FarmNotice[];
}

const OWNED_KEYS = ["kind", "min", "max", "skill", "elites", "rank", "item", "mob", "sort", "mobs", "zone"];

/** The unpinned ranked view of these settings, without the private rates. Callers pass the defaults or the saved settings. */
export function rankedView({ kind, minLevel, maxLevel, skill, elites }: Settings): RankedView {
  return { view: "ranked", filter: { kind, minLevel, maxLevel, skill, elites }, zone: null };
}

export const rankMode = (view: RankedView): IncomeMode => view.rank ?? "expected";

/** The view ranked by this income; expected drops the property, and the view on screen comes back unchanged. */
export function withRank(view: RankedView, mode: IncomeMode): RankedView {
  if (rankMode(view) === mode) return view;
  const { rank: _, ...rest } = view;
  return mode === "frequent" ? { ...rest, rank: mode } : rest;
}

const invalidLink = (): FarmResult => ({ view: rankedView(DEFAULT_SETTINGS), notices: ["invalid-link"] });

/** A string of ASCII digits becomes a number; anything else stays text so the validators reject it. */
const integer = (text: string): number | string => (/^[0-9]+$/.test(text) ? Number(text) : text);
const flag = (text: string): boolean | string => (text === "0" ? false : text === "1" ? true : text);
const parseId = (text: string): number | null => {
  const n = integer(text);
  return isId(n) ? n : null;
};
const optional = <T>(text: string | null, convert: (text: string) => T) => (text === null ? undefined : convert(text));

function parseRanked(params: URLSearchParams): { filter: FarmFilter; invalid: boolean } {
  const raw: Record<string, unknown> = {
    kind: params.get("kind") ?? undefined,
    minLevel: optional(params.get("min"), integer),
    maxLevel: optional(params.get("max"), integer),
    skill: optional(params.get("skill"), integer),
    elites: optional(params.get("elites"), flag),
  };
  const parsed = parseSettings(raw);
  const levels = usesLevels(parsed.kind);
  const skilled = usesSkill(parsed.kind);
  const relevant = [...(levels ? ["minLevel", "maxLevel", "elites"] : []), ...(skilled ? ["skill"] : [])];
  const changed = (key: string) => raw[key] !== undefined && raw[key] !== parsed[key as keyof Settings];
  const d = DEFAULT_SETTINGS;
  return {
    filter: {
      kind: parsed.kind,
      minLevel: levels ? parsed.minLevel : d.minLevel,
      maxLevel: levels ? parsed.maxLevel : d.maxLevel,
      skill: skilled ? parsed.skill : d.skill,
      elites: levels ? parsed.elites : d.elites,
    },
    invalid: raw.kind !== undefined && raw.kind !== parsed.kind || relevant.some(changed),
  };
}

/**
 * Reads the farm a query string describes. Returns null when the query has no farm fields, so the caller can use saved preferences.
 * Purely syntactic: whether the target or zone exists is for `resolveFarmView`.
 */
export function parseFarmQuery(search: string): FarmResult | null {
  const params = new URLSearchParams(search);
  const present = OWNED_KEYS.filter((key) => params.has(key));
  if (!present.length) return null;
  if (present.some((key) => params.getAll(key).length > 1)) return invalidLink();

  const item = params.get("item");
  const mob = params.get("mob");
  if ([item, mob, params.get("kind")].filter((v) => v !== null).length > 1) return invalidLink();

  const notices: FarmNotice[] = [];
  let zone: number | null = null;
  const zoneText = params.get("zone");
  if (zoneText !== null) {
    zone = parseId(zoneText);
    if (zone === null) notices.push("invalid-zone");
  }

  if (item !== null || mob !== null) {
    const id = parseId((item ?? mob)!);
    if (id === null) return invalidLink();
    if (mob !== null) return { view: { view: "mob", id, zone }, notices };
    const sortText = params.get("sort");
    const mobsText = params.get("mobs");
    const sort = sortText === null ? DEFAULT_TARGET_SORT : SORTS.find((s) => s === sortText);
    const mobsFlag = mobsText === null ? DEFAULT_TARGET_MOBS : flag(mobsText);
    if (sort === undefined || typeof mobsFlag !== "boolean") notices.unshift("invalid-filter");
    return {
      view: { view: "item", id, sort: sort ?? DEFAULT_TARGET_SORT, mobs: typeof mobsFlag === "boolean" ? mobsFlag : DEFAULT_TARGET_MOBS, zone },
      notices,
    };
  }

  const { filter, invalid } = parseRanked(params);
  const rank = params.get("rank");
  if (invalid || (rank !== null && rank !== "expected" && rank !== "frequent")) notices.unshift("invalid-filter");
  return { view: { view: "ranked", filter, zone, ...(rank === "frequent" && { rank }) }, notices };
}

/** The canonical query string of a view, with only the fields that apply to it, the rank after the filters and the zone pin last. */
export function encodeFarmQuery(view: FarmView): string {
  const query = new URLSearchParams();
  switch (view.view) {
    case "ranked": {
      const { kind, minLevel, maxLevel, skill, elites } = view.filter;
      query.set("kind", kind);
      if (usesLevels(kind)) {
        query.set("min", String(minLevel));
        query.set("max", String(maxLevel));
      }
      if (usesSkill(kind)) query.set("skill", String(skill));
      if (usesLevels(kind)) query.set("elites", elites ? "1" : "0");
      if (view.rank) query.set("rank", view.rank);
      break;
    }
    case "item":
      query.set("item", String(view.id));
      query.set("sort", view.sort);
      query.set("mobs", view.mobs ? "1" : "0");
      break;
    case "mob":
      query.set("mob", String(view.id));
      break;
  }
  if (view.zone !== null) query.set("zone", String(view.zone));
  return `?${query}`;
}

/**
 * Checks a parsed view against the loaded world: a missing item or mob falls back to the default ranked mobs.
 * Once the eligible zone ids of the resulting rows are known, pass them to drop a pin that no row offers.
 */
export function resolveFarmView(view: FarmView, world: World, eligibleZones?: Iterable<number>): FarmResult {
  const exists =
    view.view === "item" ? view.id in world.items : view.view === "mob" ? world.sources.some((s) => s.kind === "mob" && s.id === view.id) : true;
  if (!exists) return invalidLink();
  if (view.zone !== null && eligibleZones && !new Set(eligibleZones).has(view.zone)) {
    return { view: { ...view, zone: null }, notices: ["unavailable-zone"] };
  }
  return { view, notices: [] };
}
