import { parsePrefs, type Prefs } from "./prefs";

const KEY = "settings";

// Storage can be missing or throw (privacy modes, quota, sandboxed frames); the app then runs on defaults.
function readSaved(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch (e) {
    console.warn("Saved preferences unavailable", e);
    return null;
  }
}

export const prefs: Prefs = $state(parsePrefs(readSaved()));

export function savePrefs() {
  const json = JSON.stringify(prefs);
  try {
    localStorage.setItem(KEY, json);
  } catch (e) {
    console.warn("Could not save preferences", e);
  }
}
