import type { FarmFilter } from "./farmView";
import { fitsSaved } from "./navigation.svelte";
import { parsePrefs, type Prefs } from "./prefs";
import type { Target } from "./target";

const KEY = "settings";

// Accessing localStorage itself can throw in a sandboxed frame.
export function createSettings(storage: Pick<Storage, "getItem" | "setItem"> = {
  getItem: (key) => localStorage.getItem(key),
  setItem: (key, value) => localStorage.setItem(key, value),
}) {
  function read(): Prefs | undefined {
    try {
      return parsePrefs(storage.getItem(KEY));
    } catch (e) {
      console.warn("Saved preferences unavailable", e);
      return undefined;
    }
  }

  const saved = () => read() ?? parsePrefs(null);
  // Navigation owns the current farm. Only these tab inputs survive a view change.
  const { marketKey, sessionMinutes, targetSort, targetMobs, settings: { actionsPerHour } } = saved();
  const live = $state({ marketKey, sessionMinutes, targetSort, targetMobs, actionsPerHour });

  // Return the same snapshot for navigation decisions. Never overwrite preferences we could not read.
  function update(merge: (latest: Prefs) => Prefs): Prefs {
    const latest = read();
    if (!latest) return parsePrefs(null);
    const next = merge(latest);
    const json = JSON.stringify(next);
    if (json !== JSON.stringify(latest)) {
      try {
        storage.setItem(KEY, json);
      } catch (e) {
        console.warn("Could not save preferences", e);
      }
    }
    return next;
  }

  function set<K extends keyof typeof live>(key: K, value: (typeof live)[K]) {
    update((latest) => key === "actionsPerHour"
      ? { ...latest, settings: { ...latest.settings, [key]: value } }
      : { ...latest, [key]: value });
    live[key] = value;
  }

  function saveFilterEdit(change: Partial<FarmFilter>) {
    return update((latest) => fitsSaved(latest, change)
      ? { ...latest, settings: { ...latest.settings, ...change } }
      : latest);
  }

  const saveTarget = (target: Target | null) => update((latest) => ({ ...latest, target }));
  return { live, saved, set, saveFilterEdit, saveTarget };
}
