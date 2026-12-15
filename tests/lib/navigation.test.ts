import { expect, test } from "bun:test";
import { encodeFarmQuery, parseFarmQuery, withRank, type FarmView, type RankedView } from "../../src/lib/farmView";
import { Navigation, browserHistory, editFilter, fitsSaved, targetView, withKind, zoneView, type HistoryPort } from "../../src/lib/navigation.svelte";
import { parsePrefs, type Prefs } from "../../src/lib/prefs";
import { mob } from "../fixtures";
import type { Item, World } from "../../src/lib/world";
const world: World = {
  source: "test",
  zones: [
    { id: 618, name: "Winterspring" },
    { id: 16, name: "Azshara" },
  ],
  sources: [mob(7443), mob(5)],
  lootTables: {},
  items: { 2589: {} as Item },
};

const RANKED = "?kind=mob&min=50&max=60&elites=0";

test("a zone from the search pins it for the kind on screen, widening mob levels before switching kind", () => {
  const zones: World = {
    ...world,
    sources: [
      mob(7443),
      { ...mob(9), zones: [[16, 3]], level: [20, 22] },
      { kind: "herb", id: 1, name: "Silverleaf", skill: 1, coin: 0, zones: [[16, 2]], loot: [], refs: [] },
    ],
  };
  const ranked = parseFarmQuery(RANKED)!.view as RankedView;
  const prefs = parsePrefs(null);
  expect(zoneView(ranked, 618, zones, prefs)).toEqual({ ...ranked, zone: 618 });
  // Azshara's mob is below the levels on screen: on the mob ranking the levels widen to it.
  expect(zoneView(ranked, 16, zones, prefs)).toMatchObject({ filter: { kind: "mob", minLevel: 20, maxLevel: 22 }, zone: 16 });
  // From the ore ranking, which Azshara lacks, its herbs open, since its mob is outside the levels.
  const ore = withKind(ranked, "ore", prefs);
  expect(zoneView(ore, 16, zones, prefs)).toMatchObject({ filter: { kind: "herb" }, zone: 16 });
  // Without the herb, the ore ranking falls back to Azshara's mob with widened levels.
  const mobOnly: World = { ...zones, sources: zones.sources.slice(0, 2) };
  expect(zoneView(ore, 16, mobOnly, prefs)).toMatchObject({ filter: { kind: "mob", minLevel: 20, maxLevel: 22 }, zone: 16 });
  expect(zoneView(ranked, 99, zones, prefs)).toBeUndefined();
});
const ITEM = "?item=2589&sort=spawns&mobs=0";
const MOB = "?mob=7443";

/** An in-memory session history: entries, a position, and the popstate listeners the browser would call. */
function fakeHistory(searches: string[], index = searches.length - 1) {
  const entries = searches.map((search) => ({ search, state: null as unknown }));
  const listeners = new Set<() => void>();
  const log: string[] = [];
  const port: HistoryPort = {
    get search() {
      return entries[index].search;
    },
    get state() {
      return entries[index].state;
    },
    push(query, state) {
      entries.splice(index + 1, Infinity, { search: query, state });
      index++;
      log.push(`push ${query}`);
    },
    replace(query, state) {
      entries[index] = { search: query, state };
      log.push(`replace ${query}`);
    },
    listen(onpop) {
      listeners.add(onpop);
      return () => listeners.delete(onpop);
    },
  };
  const move = (delta: number) => {
    index += delta;
    for (const onpop of listeners) onpop();
  };
  return { port, entries, log, listeners, back: () => move(-1), forward: () => move(1) };
}

const saved = (fields: object = {}): (() => Prefs) => {
  const prefs = parsePrefs(JSON.stringify(fields));
  return () => prefs;
};
const query = (view: FarmView | undefined) => view && encodeFarmQuery(view);
const view = (search: string) => parseFarmQuery(search)!.view as RankedView;

test("startup canonicalizes the opening entry in place and pushes nothing", () => {
  const h = fakeHistory(["?item=2589"]);
  const nav = new Navigation(h.port, saved());
  expect(h.log).toEqual([`replace ${ITEM}`]);
  expect(nav.view).toBeUndefined();
  nav.setWorld(world);
  expect(query(nav.view)).toBe(ITEM);
  expect(h.log).toEqual([`replace ${ITEM}`]);
});

test("a canonical entry is left alone, and a bare page opens the saved target", () => {
  const canonical = fakeHistory([MOB]);
  new Navigation(canonical.port, saved()).setWorld(world);
  expect(canonical.log).toEqual([]);

  const bare = fakeHistory([""]);
  const nav = new Navigation(bare.port, saved({ target: { kind: "mob", id: 5 } }));
  nav.setWorld(world);
  expect(query(nav.view)).toBe("?mob=5");
  expect(bare.log).toEqual(["replace ?mob=5"]);
});

test("Back pressed before the world loads shows only the latest entry", () => {
  const h = fakeHistory([ITEM, "?mob=7443&zone=abc"]);
  const nav = new Navigation(h.port, saved());
  expect(nav.notices).toEqual(["invalid-zone"]);
  nav.listen();
  h.back();
  expect(nav.view).toBeUndefined();
  expect(nav.notices).toEqual([]);
  nav.setWorld(world);
  expect(query(nav.view)).toBe(ITEM);
  expect(h.log).toEqual([`replace ${MOB}`]);
});

test("opening views pushes once per new view, and filter edits replace the entry", () => {
  const h = fakeHistory([RANKED]);
  const nav = new Navigation(h.port, saved());
  nav.setWorld(world);
  const ranked = nav.view as RankedView;

  nav.go({ ...ranked, zone: 618 });
  nav.go({ ...ranked, zone: 618 });
  expect(h.entries).toHaveLength(2);

  nav.edit({ ...ranked, filter: { ...ranked.filter, minLevel: 52 }, zone: 618 });
  nav.edit({ ...ranked, filter: { ...ranked.filter, minLevel: 52 }, zone: 618 });
  expect(h.entries).toHaveLength(2);
  expect(h.log).toEqual([`push ${RANKED}&zone=618`, "replace ?kind=mob&min=52&max=60&elites=0&zone=618"]);
});

test("a target entry remembers the ranked view it came from, across target changes and history", () => {
  const h = fakeHistory([RANKED]);
  const nav = new Navigation(h.port, saved({ settings: { kind: "herb", skill: 150 } }));
  nav.listen();
  nav.setWorld(world);
  const pinned: RankedView = { ...(nav.view as RankedView), zone: 618 };
  nav.go(pinned);
  nav.go({ view: "mob", id: 7443, zone: null });
  nav.go({ view: "item", id: 2589, sort: "rate", mobs: false, zone: null });
  expect(query(nav.back)).toBe(query(pinned));

  h.back();
  h.back();
  h.forward();
  expect(query(nav.view)).toBe(MOB);
  expect(query(nav.back)).toBe(query(pinned));

  nav.go(nav.back);
  expect(query(nav.view)).toBe(query(pinned));
});

test("Back to zones from a direct link uses the saved ranked filters, and stale entry state is cleared", () => {
  const h = fakeHistory([MOB]);
  h.entries[0].state = { ranked: "?kind=bogus" };
  const nav = new Navigation(h.port, saved({ settings: { kind: "herb", skill: 150 } }));
  expect(h.entries[0].state).toBeNull();
  nav.setWorld(world);
  expect(query(nav.back)).toBe("?kind=herb&skill=150");
});

test("history moves after loading never push, and repair a missing target in place", () => {
  const h = fakeHistory([RANKED, "?item=999999999&sort=spawns&mobs=0", MOB]);
  const nav = new Navigation(h.port, saved());
  nav.listen();
  nav.setWorld(world);
  h.back();
  expect(nav.notices).toEqual(["invalid-link"]);
  expect(query(nav.view)).toBe(RANKED);
  expect(h.entries.map((e) => e.search)).toEqual([RANKED, RANKED, MOB]);
  expect(h.log).toEqual([`replace ${RANKED}`]);
  h.forward();
  expect(query(nav.view)).toBe(MOB);
  expect(nav.notices).toEqual([]);
});

test("choosing the kind or target already on screen keeps its pin and adds no entry", () => {
  const prefs = saved({ target: { kind: "item", id: 2589 }, targetSort: "spawns" });
  const ranked = fakeHistory([`${RANKED}&zone=618`]);
  const nav = new Navigation(ranked.port, prefs);
  nav.setWorld(world);
  const pinned = nav.view as RankedView;
  nav.go(withKind(pinned, "mob", prefs()));
  expect(nav.view).toBe(pinned);
  expect(ranked.entries).toHaveLength(1);
  nav.go(withKind(pinned, "herb", prefs()));
  expect(query(nav.view)).toBe("?kind=herb&skill=300");
  expect(ranked.entries).toHaveLength(2);

  const linked = "?item=2589&sort=rate&mobs=1&zone=618";
  const item = fakeHistory([linked]);
  const itemNav = new Navigation(item.port, prefs);
  itemNav.setWorld(world);
  itemNav.go(targetView({ kind: "item", id: 2589 }, prefs(), itemNav.view));
  expect(query(itemNav.view)).toBe(linked);
  expect(item.entries).toHaveLength(1);
  expect(item.log).toEqual([]);
});

test("an edit is saved only when it alone keeps the saved range valid", () => {
  const prefs = saved({ settings: { minLevel: 55, maxLevel: 60, skill: 150 } })();
  expect(fitsSaved(prefs, { maxLevel: 40 })).toBe(false);
  expect(fitsSaved(prefs, { maxLevel: 58 })).toBe(true);
  expect(fitsSaved(prefs, { minLevel: 61 })).toBe(false);
  expect(fitsSaved(prefs, { skill: 200 })).toBe(true);
});

test("a pin no zone on screen offers is dropped in place with a notice; an offered pin stays", () => {
  const h = fakeHistory([`${MOB}&zone=618`]);
  const nav = new Navigation(h.port, saved());
  nav.setWorld(world);
  nav.checkZones([618]);
  expect(query(nav.view)).toBe(`${MOB}&zone=618`);
  nav.checkZones([16]);
  expect(query(nav.view)).toBe(MOB);
  expect(nav.notices).toEqual(["unavailable-zone"]);
  expect(h.log).toEqual([`replace ${MOB}`]);
});

test("after the listener is stopped, history moves no longer change the view", () => {
  const h = fakeHistory([RANKED, MOB]);
  const nav = new Navigation(h.port, saved());
  const stop = nav.listen();
  nav.setWorld(world);
  stop();
  expect(h.listeners.size).toBe(0);
  h.back();
  expect(query(nav.view)).toBe(MOB);
});

test("the browser port keeps the path, and the fragment when replacing", () => {
  const calls: unknown[][] = [];
  const win = {
    location: { pathname: "/farm/", search: "?mob=1", hash: "#top" },
    history: {
      state: null,
      pushState: (...args: unknown[]) => calls.push(["push", ...args]),
      replaceState: (...args: unknown[]) => calls.push(["replace", ...args]),
    },
    addEventListener: () => {},
    removeEventListener: () => {},
  } as unknown as Window;
  const port = browserHistory(win);
  port.replace(MOB, null);
  port.push(ITEM, { ranked: RANKED });
  expect(calls).toEqual([
    ["replace", null, "", `/farm/${MOB}#top`],
    ["push", { ranked: RANKED }, "", `/farm/${ITEM}`],
  ]);
});

const FREQUENT = `${RANKED}&rank=frequent`;

test("a rank toggle replaces the entry, keeps the pin and adds no history", () => {
  const h = fakeHistory([`${RANKED}&zone=618`]);
  const nav = new Navigation(h.port, saved());
  nav.setWorld(world);
  nav.edit(withRank(nav.view as RankedView, "frequent"));
  expect(query(nav.view)).toBe(`${FREQUENT}&zone=618`);
  nav.edit(withRank(nav.view as RankedView, "expected"));
  expect(query(nav.view)).toBe(`${RANKED}&zone=618`);
  expect(h.entries).toHaveLength(1);
  expect(h.log).toEqual([`replace ${FREQUENT}&zone=618`, `replace ${RANKED}&zone=618`]);
});

test("the rank survives pins, filter edits, following the top result and kind switches", () => {
  const prefs = saved({ settings: { skill: 150 } });
  const h = fakeHistory([FREQUENT]);
  const nav = new Navigation(h.port, prefs);
  nav.setWorld(world);
  const ranked = nav.view as RankedView;
  nav.go({ ...ranked, zone: 618 });
  expect(query(nav.view)).toBe(`${FREQUENT}&zone=618`);
  const pinned = nav.view as RankedView;
  nav.edit({ ...pinned, filter: editFilter(pinned.filter, { minLevel: 52 })! });
  expect(query(nav.view)).toBe("?kind=mob&min=52&max=60&elites=0&rank=frequent&zone=618");
  nav.go({ ...(nav.view as RankedView), zone: null });
  expect(query(nav.view)).toBe("?kind=mob&min=52&max=60&elites=0&rank=frequent");
  const herb = withKind(nav.view as RankedView, "herb", prefs());
  expect(encodeFarmQuery(herb)).toBe("?kind=herb&skill=150&rank=frequent");
  expect(encodeFarmQuery(withKind(herb, "mob", prefs()))).toBe("?kind=mob&min=50&max=60&elites=0&rank=frequent");
  expect("rank" in withKind(view(RANKED), "herb", prefs())).toBe(false);
});

test("a target opened from a frequent ranking returns to it, through history too", () => {
  const h = fakeHistory([FREQUENT]);
  const nav = new Navigation(h.port, saved());
  nav.listen();
  nav.setWorld(world);
  nav.go({ ...(nav.view as RankedView), zone: 618 });
  nav.go({ view: "item", id: 2589, sort: "spawns", mobs: false, zone: null });
  expect(query(nav.view)).toBe(ITEM);
  expect(query(nav.back)).toBe(`${FREQUENT}&zone=618`);

  h.back();
  expect(query(nav.view)).toBe(`${FREQUENT}&zone=618`);
  h.back();
  expect(query(nav.view)).toBe(FREQUENT);
  h.forward();
  h.forward();
  expect(query(nav.view)).toBe(ITEM);
  expect(query(nav.back)).toBe(`${FREQUENT}&zone=618`);
  nav.go(nav.back);
  expect(query(nav.view)).toBe(`${FREQUENT}&zone=618`);
  expect(h.entries.map((e) => e.search)).toEqual([FREQUENT, `${FREQUENT}&zone=618`, ITEM, `${FREQUENT}&zone=618`]);
});

test("an invalid rank opens the expected ranking with the filter notice", () => {
  const h = fakeHistory([`${RANKED}&rank=bad&zone=618`]);
  const nav = new Navigation(h.port, saved());
  expect(nav.notices).toEqual(["invalid-filter"]);
  nav.setWorld(world);
  expect(query(nav.view)).toBe(`${RANKED}&zone=618`);
  expect(h.log).toEqual([`replace ${RANKED}&zone=618`]);
});

test("filter edits apply only when valid, and a kind switch keeps what the new kind can use", () => {
  const filter = { kind: "mob" as const, minLevel: 50, maxLevel: 60, skill: 300, elites: false };
  expect(editFilter(filter, { minLevel: 55 })).toEqual({ ...filter, minLevel: 55 });
  expect(editFilter(filter, { minLevel: 61 })).toBeUndefined();
  expect(editFilter(filter, { maxLevel: 64 })).toBeUndefined();
  expect(editFilter(filter, { minLevel: NaN })).toBeUndefined();
  expect(editFilter(filter, { skill: 7.5 })).toBeUndefined();

  const prefs = saved({ settings: { skill: 150, minLevel: 10, maxLevel: 20 } })();
  const linked: RankedView = { view: "ranked", filter: { ...filter, minLevel: 30, maxLevel: 40 }, zone: 618 };
  const herb = withKind(linked, "herb", prefs);
  expect(encodeFarmQuery(herb)).toBe("?kind=herb&skill=150");
  expect(encodeFarmQuery(withKind(herb, "mob", prefs))).toBe("?kind=mob&min=10&max=20&elites=0");

  // Fishing skill with a lure carries over to pools, and down to the most herbalism can reach.
  const fishing = withKind(herb, "fish", prefs);
  const lured = withKind({ ...fishing, filter: { ...fishing.filter, skill: 375 } }, "pool", prefs);
  expect(encodeFarmQuery(lured)).toBe("?kind=pool&skill=375");
  expect(encodeFarmQuery(withKind(lured, "herb", prefs))).toBe("?kind=herb&skill=300");

  // Skinning keeps the levels of mobs and the skill of a gathering kind, and gives each back.
  const skinning = withKind(linked, "skin", prefs);
  expect(encodeFarmQuery(skinning)).toBe("?kind=skin&min=30&max=40&skill=150&elites=0");
  expect(encodeFarmQuery(withKind({ ...skinning, filter: { ...skinning.filter, skill: 315 } }, "ore", prefs))).toBe("?kind=ore&skill=300");
  expect(encodeFarmQuery(withKind(skinning, "mob", prefs))).toBe("?kind=mob&min=30&max=40&elites=0");
});
