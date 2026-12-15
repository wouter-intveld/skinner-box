import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { FAVORITES_KEY } from "../../src/lib/favorites";
import { FavoriteList, browserFavorites } from "../../src/lib/favorites.svelte";

const stored = (views: string[], version = 3) => JSON.stringify({ version, views });
const legacy = (views: string[]) => stored(views, 1);

/** A window with one tab's localStorage; another tab is simulated by writing the map and dispatching a storage event. */
function tab(seed?: string) {
  const store = new Map<string, string>(seed === undefined ? [] : [[FAVORITES_KEY, seed]]);
  const writes: string[] = [];
  const fail = { read: false, write: false };
  const storage = {
    getItem: (key: string) => {
      if (fail.read) throw new DOMException("blocked", "SecurityError");
      return store.get(key) ?? null;
    },
    setItem: (key: string, value: string) => {
      if (fail.write) throw new DOMException("full", "QuotaExceededError");
      writes.push(value);
      store.set(key, value);
    },
  };
  const win = Object.assign(new EventTarget(), { localStorage: storage as Storage });
  const changed = (key: string | null) => win.dispatchEvent(Object.assign(new Event("storage"), { key }));
  return { store, writes, storage, win, changed, fail };
}

let warn: ReturnType<typeof spyOn>;
beforeEach(() => (warn = spyOn(console, "warn").mockImplementation(() => {})));
afterEach(() => warn.mockRestore());

test("saving writes the canonical list newest first, and saving it again writes nothing", () => {
  const t = tab(stored(["?mob=7443"]));
  const list = new FavoriteList(browserFavorites(t.win));
  expect(list.views).toEqual(["?mob=7443"]);
  list.set("?mob=7443&zone=618", true);
  list.set("?mob=7443&zone=618", true);
  expect(t.writes).toEqual([stored(["?mob=7443&zone=618", "?mob=7443"])]);
  list.set("?mob=7443", false);
  expect(list.views).toEqual(["?mob=7443&zone=618"]);
  expect(t.store.get(FAVORITES_KEY)).toBe(stored(["?mob=7443&zone=618"]));
});

test("a change starts from the latest stored list, so another tab's save is kept", () => {
  const t = tab();
  const list = new FavoriteList(browserFavorites(t.win));
  t.store.set(FAVORITES_KEY, stored(["?kind=herb&skill=300"]));
  list.set("?mob=7443", true);
  expect(list.views).toEqual(["?mob=7443", "?kind=herb&skill=300"]);
  expect(t.store.get(FAVORITES_KEY)).toBe(stored(["?mob=7443", "?kind=herb&skill=300"]));
});

test("storage events from other tabs update the list, including a clear, until the listener is disposed", () => {
  const t = tab(stored(["?mob=7443"]));
  const list = new FavoriteList(browserFavorites(t.win));
  const stop = list.listen();

  t.store.set(FAVORITES_KEY, stored(["?kind=ore&skill=300", "?mob=7443"]));
  t.store.set("settings", "{}");
  t.changed("settings");
  expect(list.views).toEqual(["?mob=7443"]);
  t.changed(FAVORITES_KEY);
  expect(list.views).toEqual(["?kind=ore&skill=300", "?mob=7443"]);

  t.store.clear();
  t.changed(null);
  expect(list.views).toEqual([]);

  stop();
  t.store.set(FAVORITES_KEY, stored(["?mob=7443"]));
  t.changed(FAVORITES_KEY);
  expect(list.views).toEqual([]);
  expect(t.writes).toEqual([]);
});

test("a failed write keeps the list usable and its changes survive stale reads", () => {
  const t = tab(stored(["?mob=7443"]));
  const list = new FavoriteList(browserFavorites(t.win));
  list.listen();
  t.storage.setItem = () => {
    throw new DOMException("full", "QuotaExceededError");
  };
  list.set("?kind=herb&skill=300", true);
  expect(list.unsaved).toBe("failed");
  expect(list.views).toEqual(["?kind=herb&skill=300", "?mob=7443"]);

  t.changed(FAVORITES_KEY);
  list.set("?mob=7443", false);
  expect(list.views).toEqual(["?kind=herb&skill=300"]);
  expect(t.store.get(FAVORITES_KEY)).toBe(stored(["?mob=7443"]));

  t.storage.setItem = (key, value) => void t.store.set(key, value);
  list.set("?kind=ore&skill=300", true);
  expect(list.unsaved).toBeUndefined();
  expect(t.store.get(FAVORITES_KEY)).toBe(stored(["?kind=ore&skill=300", "?kind=herb&skill=300"]));
});

test("after a failed write recovers, another tab's save survives and this tab's unsaved add and remove both land", () => {
  const t = tab(stored(["?mob=7443"]));
  const list = new FavoriteList(browserFavorites(t.win));
  list.listen();
  const write = t.storage.setItem;
  t.storage.setItem = () => {
    throw new DOMException("full", "QuotaExceededError");
  };
  list.set("?item=2589&sort=spawns&mobs=0", true);
  list.set("?mob=7443", false);
  expect(list.unsaved).toBe("failed");

  t.store.set(FAVORITES_KEY, stored(["?kind=herb&skill=300", "?mob=7443"]));
  t.changed(FAVORITES_KEY);
  expect(list.views).toEqual(["?item=2589&sort=spawns&mobs=0", "?kind=herb&skill=300"]);

  t.storage.setItem = write;
  list.set("?item=2589&sort=spawns&mobs=0&zone=17", true);
  const saved = stored(["?item=2589&sort=spawns&mobs=0&zone=17", "?item=2589&sort=spawns&mobs=0", "?kind=herb&skill=300"]);
  expect(t.store.get(FAVORITES_KEY)).toBe(saved);
  expect(list.unsaved).toBeUndefined();

  t.store.set(FAVORITES_KEY, stored(["?kind=ore&skill=300"]));
  t.changed(FAVORITES_KEY);
  expect(list.views).toEqual(["?kind=ore&skill=300"]);
});

/** A list whose writes fail until `recover` is called, as when one tab's storage write throws. */
function failingTab(seed?: string[]) {
  const t = tab(seed && stored(seed));
  const list = new FavoriteList(browserFavorites(t.win));
  list.listen();
  const write = t.storage.setItem;
  t.storage.setItem = () => {
    throw new DOMException("full", "QuotaExceededError");
  };
  const otherTab = (views: string[]) => {
    t.store.set(FAVORITES_KEY, stored(views));
    t.changed(FAVORITES_KEY);
  };
  return { ...t, list, otherTab, recover: () => (t.storage.setItem = write) };
}

const HERB = "?kind=herb&skill=300";
const LINEN = "?item=2589&sort=spawns&mobs=0";

test("a failed removal another tab already applied is dropped, so that tab's later re-save survives", () => {
  const t = failingTab();
  t.otherTab([HERB]);
  t.list.set(HERB, false);
  expect(t.list.unsaved).toBe("failed");
  t.otherTab([]);
  expect(t.list.unsaved).toBeUndefined();
  t.otherTab([HERB]);
  expect(t.list.views).toEqual([HERB]);

  t.recover();
  t.list.set(LINEN, true);
  expect(t.store.get(FAVORITES_KEY)).toBe(stored([LINEN, HERB]));
  expect(t.list.views).toEqual([LINEN, HERB]);
});

test("a failed save another tab already applied is dropped, so that tab's later removal sticks", () => {
  const t = failingTab();
  t.list.set(HERB, true);
  expect(t.list.unsaved).toBe("failed");
  t.otherTab([HERB]);
  expect(t.list.unsaved).toBeUndefined();
  t.otherTab([]);
  expect(t.list.views).toEqual([]);

  t.recover();
  t.list.set(LINEN, true);
  expect(t.store.get(FAVORITES_KEY)).toBe(stored([LINEN]));
});

test("a save and removal of the same farm in one tab cancel out, and only the last intent counts", () => {
  const t = failingTab(["?mob=7443"]);
  t.list.set(HERB, true);
  t.list.set(HERB, false);
  t.list.set("?mob=7443", false);
  t.list.set("?mob=7443", true);
  expect(t.list.unsaved).toBeUndefined();
  expect(t.list.views).toEqual(["?mob=7443"]);

  t.otherTab([HERB, "?mob=7443"]);
  expect(t.list.views).toEqual([HERB, "?mob=7443"]);
  t.recover();
  t.list.set(LINEN, true);
  expect(t.store.get(FAVORITES_KEY)).toBe(stored([LINEN, HERB, "?mob=7443"]));
});

test("while storage cannot be read, a pending change is never dropped against the cached list", () => {
  const t = tab(stored([HERB]));
  const list = new FavoriteList(browserFavorites(t.win));
  list.listen();
  t.fail.write = true;
  list.set(HERB, false);
  t.fail.read = true;
  t.store.set(FAVORITES_KEY, stored([]));
  t.changed(FAVORITES_KEY);
  list.set(HERB, true);
  expect(list.views).toEqual([HERB]);
  expect(list.unsaved).toBe("blocked");

  t.fail.read = false;
  t.fail.write = false;
  list.set("?kind=ore&skill=300", true);
  expect(t.store.get(FAVORITES_KEY)).toBe(stored(["?kind=ore&skill=300", HERB]));
  expect(list.unsaved).toBeUndefined();
});

test("a newer version arriving from another tab keeps this tab's loaded list usable and is never written", () => {
  const t = tab(stored([HERB, "?mob=7443"]));
  const list = new FavoriteList(browserFavorites(t.win));
  list.listen();
  const newer = ' {"version":4,"views":[{"q":"future-format"}],"extra":true} ';
  t.store.set(FAVORITES_KEY, newer);
  t.changed(FAVORITES_KEY);
  expect(list.views).toEqual([HERB, "?mob=7443"]);

  list.set("?mob=7443", false);
  list.set(LINEN, true);
  expect(list.views).toEqual([LINEN, HERB]);
  expect(list.unsaved).toBe("newer");
  t.changed(FAVORITES_KEY);
  expect(list.views).toEqual([LINEN, HERB]);
  expect(t.writes).toEqual([]);
  expect(t.store.get(FAVORITES_KEY)).toBe(newer);
});

test("a list from a newer version is never overwritten, while this tab still keeps its changes", () => {
  const newer = JSON.stringify({ version: 4, views: [{ query: "?mob=7443", note: "future" }] });
  const t = tab(newer);
  const list = new FavoriteList(browserFavorites(t.win));
  expect(list.views).toEqual([]);
  list.set("?mob=7443", true);
  expect(list.views).toEqual(["?mob=7443"]);
  expect(list.unsaved).toBe("newer");
  expect(t.writes).toEqual([]);
  expect(t.store.get(FAVORITES_KEY)).toBe(newer);
});

test("blocked storage leaves an empty list that still works in this tab", () => {
  const win = Object.defineProperty(new EventTarget(), "localStorage", {
    get() {
      throw new DOMException("blocked", "SecurityError");
    },
  }) as EventTarget & { localStorage: Storage };
  const list = new FavoriteList(browserFavorites(win));
  expect(list.views).toEqual([]);
  list.set("?mob=7443", true);
  expect(list.views).toEqual(["?mob=7443"]);
  expect(list.unsaved).toBe("blocked");
});

const A = "?kind=mob&min=50&max=60&elites=0&zone=1";
const B = "?kind=mob&min=50&max=60&elites=0&rank=frequent&zone=2";

test("a version 1 list is shown as it is: loading, storage events and a redundant save write nothing", () => {
  const t = tab(legacy([A, HERB]));
  const list = new FavoriteList(browserFavorites(t.win));
  list.listen();
  expect(list.views).toEqual([A, HERB]);
  expect(list.has(A)).toBe(true);
  t.store.set(FAVORITES_KEY, legacy([HERB, A]));
  t.changed(FAVORITES_KEY);
  expect(list.views).toEqual([HERB, A]);
  list.set(A, true);
  list.set("?mob=7443", false);
  expect(t.writes).toEqual([]);
  expect(t.store.get(FAVORITES_KEY)).toBe(legacy([HERB, A]));
});

test("an explicit save upgrades a version 1 list to version 3, and so does a separate removal", () => {
  const saving = tab(legacy([A]));
  new FavoriteList(browserFavorites(saving.win)).set(B, true);
  expect(saving.writes).toEqual([stored([B, A])]);

  const removing = tab(legacy([A, HERB]));
  new FavoriteList(browserFavorites(removing.win)).set(HERB, false);
  expect(removing.writes).toEqual([stored([A])]);
});

test("a failed save on a version 1 list leaves it alone, and a redundant save later writes version 3 once", () => {
  const t = tab(legacy([A]));
  const list = new FavoriteList(browserFavorites(t.win));
  list.set(A, true);
  expect(t.writes).toEqual([]);

  t.fail.write = true;
  list.set(B, true);
  expect(t.store.get(FAVORITES_KEY)).toBe(legacy([A]));
  expect(list.unsaved).toBe("failed");
  expect(list.views).toEqual([B, A]);

  t.fail.write = false;
  list.set(A, true);
  expect(t.writes).toEqual([stored([B, A])]);
  expect(list.unsaved).toBeUndefined();
  list.set(A, true);
  expect(t.writes).toHaveLength(1);
});

test("legacy and frequent entries survive a reload and reach another tab", () => {
  const t = tab(legacy([A, "?mob=7443"]));
  const list = new FavoriteList(browserFavorites(t.win));
  const other = new FavoriteList(browserFavorites(t.win));
  other.listen();
  list.set(B, true);
  t.changed(FAVORITES_KEY);
  expect(other.views).toEqual([B, A, "?mob=7443"]);
  expect(new FavoriteList(browserFavorites(t.win)).views).toEqual([B, A, "?mob=7443"]);
  expect(t.writes).toEqual([stored([B, A, "?mob=7443"])]);
});
