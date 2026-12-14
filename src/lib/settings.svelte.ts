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

// Opening a link or moving through history leaves prefs as they were read, so only a deliberate edit writes.
let stored = JSON.stringify(prefs);

export function savePrefs() {
  const json = JSON.stringify(prefs);
  if (json === stored) return;
  try {
    localStorage.setItem(KEY, json);
    stored = json;
  } catch (e) {
    console.warn("Could not save preferences", e);
  }
}
