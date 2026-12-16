import type { Rates, Settings } from "./scoring";
import type { Target, TargetSort } from "./target";
import type { FarmKind } from "./world";

export interface Prefs {
  settings: Settings;
  marketKey: string;
  target: Target | null;
  targetSort: TargetSort;
  targetMobs: boolean;
  /** Session length for the expected yields; display only, never part of scoring, links or favorites. */
  sessionMinutes: number;
  /** Whether the user finished or skipped the tour, or used the app before it had one. */
  tourSeen: boolean;
}

export const DEFAULT_MARKET = "eu-2-111";

interface Limit {
  min: number;
  max: number;
  step: number;
}

/** Ranges of the filter controls; saved settings outside them fall back to their defaults. */
export const LIMITS = {
  level: { min: 1, max: 63, step: 1 },
  skill: { min: 0, max: 300, step: 5 },
  /** Gear adds skinning skill on top of 300, up to what a level 63 mob needs. */
  skinning: { min: 0, max: 315, step: 5 },
  /** Lures and poles add fishing skill on top of 300. */
  fishing: { min: 0, max: 400, step: 5 },
  actionsPerHour: { min: 5, max: 400, step: 5 },
  sessionMinutes: { min: 1, max: 1440, step: 1 },
} satisfies Record<string, Limit>;

export const KINDS: FarmKind[] = ["mob", "skin", "herb", "ore", "fish", "pool"];
/** Whether a kind of farm filters on mob levels and elites, and whether it filters on a skill. Skinning does both. */
export const usesLevels = (kind: FarmKind): boolean => kind === "mob" || kind === "skin";
export const usesSkill = (kind: FarmKind): boolean => kind !== "mob";
export function skillLimit(kind: FarmKind): Limit {
  if (kind === "skin") return LIMITS.skinning;
  return kind === "fish" || kind === "pool" ? LIMITS.fishing : LIMITS.skill;
}
const DEFAULT_RATES: Rates = { mob: 60, skin: 60, herb: 60, ore: 60, fish: 240, pool: 20 };
/** The kinds the single rate saved before rates per kind applied to. */
const LEGACY_RATE_KINDS: FarmKind[] = ["mob", "herb", "ore"];
export const DEFAULT_SETTINGS: Settings = { kind: "mob", minLevel: 50, maxLevel: 60, skill: 300, elites: false, rates: DEFAULT_RATES };
export const SORTS: TargetSort[] = ["spawns", "rate"];
export const DEFAULT_TARGET_SORT: TargetSort = "spawns";
export const DEFAULT_TARGET_MOBS = false;
export const DEFAULT_SESSION_MINUTES = 60;

type Fields = Record<string, unknown>;
const isObject = (v: unknown): v is Fields => typeof v === "object" && v !== null && !Array.isArray(v);
const oneOf = <T>(v: unknown, options: T[], fallback: T) => (options.includes(v as T) ? (v as T) : fallback);
const within = (v: unknown, { min, max }: Limit): v is number => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
export const isId = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0;

function parseTarget(v: unknown): Target | null {
  // Saved data from before mob targets stored the item id as a plain number.
  if (isId(v)) return { kind: "item", id: v };
  if (isObject(v) && (v.kind === "item" || v.kind === "mob") && isId(v.id)) return { kind: v.kind, id: v.id };
  return null;
}

export function parseSettings(s: Fields): Settings {
  const d = DEFAULT_SETTINGS;
  const { level, actionsPerHour: rate } = LIMITS;
  const kind = oneOf(s.kind, KINDS, d.kind);
  // The rate must be a position the slider can show.
  const validRate = (v: unknown): v is number => within(v, rate) && (v - rate.min) % rate.step === 0;
  const legacy = validRate(s.actionsPerHour) ? s.actionsPerHour : undefined;
  const saved = isObject(s.rates) ? s.rates : {};
  const rateOf = (k: FarmKind) => {
    const v = saved[k];
    return validRate(v) ? v : legacy !== undefined && LEGACY_RATE_KINDS.includes(k) ? legacy : d.rates[k];
  };
  const minLevel = within(s.minLevel, level) ? s.minLevel : d.minLevel;
  const maxLevel = within(s.maxLevel, level) ? s.maxLevel : d.maxLevel;
  // A reversed range ranks nothing, so both levels fall back together.
  const reversed = minLevel > maxLevel;
  return {
    kind,
    minLevel: reversed ? d.minLevel : minLevel,
    maxLevel: reversed ? d.maxLevel : maxLevel,
    // Skill is not snapped to the input's step: any real skill value is valid.
    skill: within(s.skill, skillLimit(kind)) ? s.skill : d.skill,
    elites: typeof s.elites === "boolean" ? s.elites : d.elites,
    rates: Object.fromEntries(KINDS.map((k) => [k, rateOf(k)])) as Rates,
  };
}

/** Reads saved preferences, replacing anything missing, malformed or out of range with its default. */
export function parsePrefs(raw: string | null): Prefs {
  let saved: unknown;
  try {
    saved = JSON.parse(raw ?? "null");
  } catch {
    saved = null;
  }
  const p = isObject(saved) ? saved : {};
  return {
    settings: parseSettings(isObject(p.settings) ? p.settings : {}),
    marketKey: typeof p.marketKey === "string" && p.marketKey ? p.marketKey : DEFAULT_MARKET,
    target: parseTarget(p.target),
    targetSort: oneOf(p.targetSort, SORTS, DEFAULT_TARGET_SORT),
    targetMobs: typeof p.targetMobs === "boolean" ? p.targetMobs : DEFAULT_TARGET_MOBS,
    sessionMinutes: within(p.sessionMinutes, LIMITS.sessionMinutes) ? p.sessionMinutes : DEFAULT_SESSION_MINUTES,
    // Preferences saved before the tour existed belong to someone who knows the app.
    tourSeen: typeof p.tourSeen === "boolean" ? p.tourSeen : isObject(saved),
  };
}
