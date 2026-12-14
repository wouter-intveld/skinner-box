import type { Settings } from "./scoring";
import type { Target, TargetSort } from "./target";
import type { SourceKind } from "./world";

export interface Prefs {
  settings: Settings;
  marketKey: string;
  target: Target | null;
  targetSort: TargetSort;
  targetMobs: boolean;
  /** Session length for the expected yields; display only, never part of scoring, links or favorites. */
  sessionMinutes: number;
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
  actionsPerHour: { min: 5, max: 200, step: 5 },
  sessionMinutes: { min: 1, max: 1440, step: 1 },
} satisfies Record<string, Limit>;

export const DEFAULT_SETTINGS: Settings = { kind: "mob", minLevel: 50, maxLevel: 60, skill: 300, elites: false, actionsPerHour: 60 };
const KINDS: SourceKind[] = ["mob", "herb", "ore"];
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
  const { level, skill, actionsPerHour: rate } = LIMITS;
  const minLevel = within(s.minLevel, level) ? s.minLevel : d.minLevel;
  const maxLevel = within(s.maxLevel, level) ? s.maxLevel : d.maxLevel;
  // A reversed range ranks nothing, so both levels fall back together.
  const reversed = minLevel > maxLevel;
  return {
    kind: oneOf(s.kind, KINDS, d.kind),
    minLevel: reversed ? d.minLevel : minLevel,
    maxLevel: reversed ? d.maxLevel : maxLevel,
    // Skill is not snapped to the input's step: any real skill value is valid.
    skill: within(s.skill, skill) ? s.skill : d.skill,
    elites: typeof s.elites === "boolean" ? s.elites : d.elites,
    // The rate must be a position the slider can show.
    actionsPerHour: within(s.actionsPerHour, rate) && (s.actionsPerHour - rate.min) % rate.step === 0 ? s.actionsPerHour : d.actionsPerHour,
  };
}

/** Reads saved preferences, replacing anything missing, malformed or out of range with its default. */
export function parsePrefs(raw: string | null): Prefs {
  let saved: unknown;
  try {
    saved = JSON.parse(raw ?? "{}");
  } catch {
    saved = {};
  }
  const p = isObject(saved) ? saved : {};
  return {
    settings: parseSettings(isObject(p.settings) ? p.settings : {}),
    marketKey: typeof p.marketKey === "string" && p.marketKey ? p.marketKey : DEFAULT_MARKET,
    target: parseTarget(p.target),
    targetSort: oneOf(p.targetSort, SORTS, DEFAULT_TARGET_SORT),
    targetMobs: typeof p.targetMobs === "boolean" ? p.targetMobs : DEFAULT_TARGET_MOBS,
    sessionMinutes: within(p.sessionMinutes, LIMITS.sessionMinutes) ? p.sessionMinutes : DEFAULT_SESSION_MINUTES,
  };
}
