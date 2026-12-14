import { createContext } from "svelte";
import { FAVORITES_KEY, parseFavorites, serializeFavorites, withFavorite, type StoredFavorites } from "./favorites";

/** Why this tab holds changes storage lacks: storage is blocked, a write failed, or a newer version owns the list. */
export type Unsaved = "blocked" | "failed" | "newer";

/** The parts of localStorage favorites use, so tests can drive them without a browser. */
export interface FavoritesStore {
  read(): string | null;
  write(value: string): void;
  /** Calls back when another tab changes the list or clears storage; returns the function that stops listening. */
  listen(onchange: () => void): () => void;
}

type StorageWindow = Pick<Window, "localStorage" | "addEventListener" | "removeEventListener">;

export function browserFavorites(win: StorageWindow = window): FavoritesStore {
  return {
    // Where storage is blocked, reading `localStorage` itself throws, so every access stays inside a call.
    read: () => win.localStorage.getItem(FAVORITES_KEY),
    write: (value) => win.localStorage.setItem(FAVORITES_KEY, value),
    listen(onchange) {
      const handler = (e: StorageEvent) => {
        if (e.key === null || e.key === FAVORITES_KEY) onchange();
      };
      win.addEventListener("storage", handler);
      return () => win.removeEventListener("storage", handler);
    },
  };
}

/**
 * The farms saved in this browser. Only an explicit save or removal writes. Changes storage has not accepted yet
 * stay pending, one intent per query, and are replayed on whatever storage holds now, so a later write keeps
 * other tabs' changes. A pending change is dropped as soon as storage already reflects it, so a version 1 list is never
 * rewritten as version 2 unless a save or removal still has something to change.
 */
export class FavoriteList {
  views: string[] = $state.raw([]);
  unsaved: Unsaved | undefined = $state();
  readonly #store: FavoritesStore;
  /** Query to saved (true) or removed (false), in the order of each query's last intent. */
  #pending = new Map<string, boolean>();
  /** The last readable list (version 1 or 2) from storage, shown while storage cannot be read or holds a newer version. */
  #stored: string[] = [];

  constructor(store: FavoritesStore) {
    this.#store = store;
    this.#refresh();
  }

  listen(): () => void {
    return this.#store.listen(() => this.#refresh());
  }

  has(query: string) {
    return this.views.includes(query);
  }

  /** Saves or removes a canonical query on top of the latest stored list. */
  set(query: string, saved: boolean) {
    this.#pending.delete(query);
    this.#pending.set(query, saved);
    const latest = this.#refresh();
    if (!this.#pending.size) return;
    if (!latest) this.unsaved = "blocked";
    else if (!latest.writable) this.unsaved = "newer";
    else this.#write();
  }

  /**
   * Shows the last readable list with pending changes replayed on it. Only a list just read from storage can show that
   * a pending change already took effect; when the read fails or finds a newer version, every pending change stays.
   */
  #refresh(): StoredFavorites | undefined {
    const latest = this.#read();
    if (latest?.writable) {
      this.#stored = latest.views;
      for (const [query, saved] of this.#pending) {
        if (latest.views.includes(query) === saved) this.#pending.delete(query);
      }
      if (!this.#pending.size) this.unsaved = undefined;
    }
    this.views = this.#replay(this.#stored);
    return latest;
  }

  #replay(base: string[]) {
    let views = base;
    for (const [query, saved] of this.#pending) views = withFavorite(views, query, saved);
    return views;
  }

  #write() {
    try {
      this.#store.write(serializeFavorites(this.views));
      this.#pending.clear();
      this.#stored = this.views;
      this.unsaved = undefined;
    } catch (e) {
      console.warn("Could not save favorites", e);
      this.unsaved = "failed";
    }
  }

  #read(): StoredFavorites | undefined {
    try {
      return parseFavorites(this.#store.read());
    } catch (e) {
      console.warn("Saved favorites unavailable", e);
      return undefined;
    }
  }
}

export const [getFavorites, setFavorites] = createContext<FavoriteList>();
