import type { Settings } from "./scoring";
import type { TargetSort } from "./target";

const KEY = "settings";
const DEFAULTS: Settings = { kind: "mob", minLevel: 50, maxLevel: 60, skill: 300, elites: false, actionsPerHour: 60 };
const DEFAULT_MARKET = "eu-2-111";

const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}");

export const prefs: {
  settings: Settings;
  marketKey: string;
  target: number | null;
  targetSort: TargetSort;
  targetMobs: boolean;
} = $state({
  settings: { ...DEFAULTS, ...saved.settings },
  marketKey: saved.marketKey ?? DEFAULT_MARKET,
  target: saved.target ?? null,
  targetSort: saved.targetSort ?? "spawns",
  targetMobs: saved.targetMobs ?? false,
});

export function savePrefs() {
  localStorage.setItem(KEY, JSON.stringify(prefs));
}
