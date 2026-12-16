import type { FarmFilter } from "./farmView";
import { fitsSaved, forKind } from "./navigation.svelte";
import { parsePrefs, type Prefs } from "./prefs";
import type { Target } from "./target";
import type { FarmKind } from "./world";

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
  const { marketKey, sessionMinutes, targetSort, targetMobs, tourSeen, settings: { rates } } = saved();
  const live = $state({ marketKey, sessionMinutes, targetSort, targetMobs, tourSeen, rates });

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

  function set<K extends Exclude<keyof typeof live, "rates">>(key: K, value: (typeof live)[K]) {
    update((latest) => ({ ...latest, [key]: value }));
    live[key] = value;
  }

  // A fallback for an unavailable market is saved only while the saved key is still that market, so a key another tab
  // saved meanwhile stays. This tab shows the fallback either way.
  function replaceMarketKey(unavailable: string, fallback: string) {
    update((latest) => latest.marketKey === unavailable ? { ...latest, marketKey: fallback } : latest);
    live.marketKey = fallback;
  }

  // Only the edited kind's rate is saved, so rates another tab saved for other kinds stay.
  function setRate(kind: FarmKind, value: number) {
    update((latest) => ({ ...latest, settings: { ...latest.settings, rates: { ...latest.settings.rates, [kind]: value } } }));
    live.rates = { ...live.rates, [kind]: value };
  }

  function saveFilterEdit(change: Partial<FarmFilter>) {
    return update((latest) => fitsSaved(latest, change)
      ? { ...latest, settings: { ...latest.settings, ...change } }
      : latest);
  }

  // A kind change always saves, with the skill clamped the way the view clamps it, so later skill edits land in the new kind.
  const saveKind = (kind: FarmKind) => update((latest) => ({ ...latest, settings: forKind(latest.settings, kind) }));
  const saveTarget = (target: Target | null) => update((latest) => ({ ...latest, target }));
  return { live, saved, set, setRate, replaceMarketKey, saveFilterEdit, saveKind, saveTarget };
}
