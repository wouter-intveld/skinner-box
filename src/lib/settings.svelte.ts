import type { Settings } from "./scoring";

const KEY = "settings";
const DEFAULTS: Settings = { kind: "mob", minLevel: 50, maxLevel: 60, skill: 300, elites: false, actionsPerHour: 60 };
const DEFAULT_MARKET = "eu-2-111";

const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}");

export const prefs: { settings: Settings; marketKey: string } = $state({
  settings: { ...DEFAULTS, ...saved.settings },
  marketKey: saved.marketKey ?? DEFAULT_MARKET,
});

export function savePrefs() {
  localStorage.setItem(KEY, JSON.stringify(prefs));
}
