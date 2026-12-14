import { beforeEach, expect, test } from "bun:test";
import { encodeFarmQuery, parseFarmQuery, type RankedView } from "./farmView";
import { Navigation, editFilter, savedView, withKind, type HistoryPort } from "./navigation.svelte";
import { parsePrefs } from "./prefs";
import { priceZones, zoneYields } from "./scoring";
import { forSession } from "./session";
import { createSettings } from "./settings.svelte";
import { mob } from "./testFixtures";
import type { World } from "./world";

// An older saved blob: a numeric target and no sort fields. Rewriting it in the current shape would be a write.
const SEED = JSON.stringify({ settings: { kind: "mob", minLevel: 55, maxLevel: 60, actionsPerHour: 75 }, target: 2589 });
const writes: string[] = [];
let reads = 0;
const store = new Map<string, string>();
const storage = {
  getItem(key: string) {
    reads++;
    return store.get(key) ?? null;
  },
  setItem: (key: string, value: string) => {
    writes.push(value);
    store.set(key, value);
  },
};
let tab: ReturnType<typeof createSettings>;
beforeEach(() => {
  store.clear();
  store.set("settings", SEED);
  tab = createSettings(storage);
  writes.length = 0;
  reads = 0;
});

const world: World = {
  source: "test",
  zones: [{ id: 618, name: "Winterspring" }],
  sources: [mob(7443)],
  lootTables: {},
  items: {},
};

function openTarget(search = "?mob=7443&zone=618") {
  const entries = [{ search: "?kind=mob&min=1&max=30&elites=0", state: null as unknown }, { search, state: null as unknown }];
  let index = 1;
  let onpop = () => {};
  const port: HistoryPort = {
    get search() {
      return entries[index].search;
    },
    get state() {
      return entries[index].state;
    },
    push: () => {},
    replace: (search, state) => (entries[index] = { search, state }),
    listen: (listener) => ((onpop = listener), () => {}),
  };
  const nav = new Navigation(port, tab.saved);
  nav.listen();
  return { nav, back: () => { index = 0; onpop(); } };
}

test("opening a link and moving through history write nothing; a deliberate edit writes once", () => {
  const { nav, back } = openTarget();
  nav.setWorld(world);
  back();
  expect(nav.view?.view).toBe("ranked");
  expect(writes).toEqual([]);
  expect(store.get("settings")).toBe(SEED);

  tab.set("targetSort", "rate");
  tab.set("targetSort", "rate");
  expect(writes).toHaveLength(1);
  expect(JSON.parse(writes[0])).toMatchObject({ targetSort: "rate", target: { kind: "item", id: 2589 } });
});

/** Replaces the stored preferences the way a save in another tab would, without this tab noticing. */
function savedElsewhere(settings: object, fields: object = {}) {
  const json = JSON.stringify({ ...parsePrefs(SEED), ...fields, settings });
  store.set("settings", json);
  return json;
}

test("duration alone halves totals without importing another tab's rate or changing the winning zone", () => {
  const farms: World = {
    ...world,
    zones: [...world.zones, { id: 2, name: "Coin" }],
    sources: [{ ...mob(1), loot: [[1, 1]] }, { ...mob(2), zones: [[2, 1]], coin: 50 }],
    items: { 1: { name: "Cloth", quality: 1, vendor: 0, soulbound: false, bonding: 0, unique: false, cls: 0,
      sub: 0, slot: 0, level: 1, requiredLevel: 0, armor: 0, block: 0, speed: 0, stats: [], resistances: [],
      durability: 0, bagSlots: 0, randomEnchant: false, description: "" } },
  };
  const prices = new Map([[1, { ask: 100, sold24: 100, vol24: 960 }]]);
  const yields = zoneYields(farms, parsePrefs(null).settings);
  const hourly = () => priceZones(yields, farms, prices, tab.live.rates.mob).map(z => [z.zone.id, z.goldPerHour]);
  const before = hourly();
  expect(before).toEqual([[618, 3800], [2, 3750]]);
  const newer = JSON.parse(savedElsewhere({ ...parsePrefs(SEED).settings, rates: { ...parsePrefs(SEED).settings.rates, mob: 120 } }));

  tab.set("sessionMinutes", 30);

  expect(reads).toBe(1);
  expect(writes).toEqual([JSON.stringify({ ...newer, sessionMinutes: 30 })]);
  expect(hourly()).toEqual(before);
  expect(tab.live.rates.mob).toBe(75);
  expect(hourly().map(([, gold]) => forSession(gold, tab.live.sessionMinutes))).toEqual([1900, 1875]);
});

test("bare startup reads the current saved range without a preceding local edit", () => {
  savedElsewhere({ minLevel: 20, maxLevel: 40 }, { target: null });
  const { nav } = openTarget("");
  nav.setWorld(world);
  expect(nav.view && encodeFarmQuery(nav.view)).toBe(SAVED);
  expect(writes).toEqual([]);
});

test("direct Back reads the current saved range even after its first render", () => {
  const { nav } = openTarget();
  nav.setWorld(world);
  expect(encodeFarmQuery(nav.back)).toBe("?kind=mob&min=55&max=60&elites=0");
  savedElsewhere({ minLevel: 20, maxLevel: 40 });
  expect(encodeFarmQuery(nav.back)).toBe(SAVED);
  expect(writes).toEqual([]);
});

test("switching kind uses the latest saved levels even without a local filter edit", () => {
  const herbs = parseFarmQuery("?kind=herb&skill=150")?.view;
  if (herbs?.view !== "ranked") throw new Error("expected herbs");
  savedElsewhere({ kind: "herb", minLevel: 20, maxLevel: 40 });
  expect(encodeFarmQuery(withKind(herbs, "mob", tab.saveKind("mob")))).toBe(SAVED);
  expect(reads).toBe(1);
});

test("linked max 40 stays local against 55-60 and max 58 saves only the maximum", () => {
  savedElsewhere({ minLevel: 20, maxLevel: 60 });
  tab = createSettings(storage);
  const { nav, back } = openTarget();
  nav.setWorld(world);
  back();
  const latest = savedElsewhere({ ...parsePrefs(SEED).settings, minLevel: 55 }, { sessionMinutes: 30 });
  function edit(maxLevel: number) {
    const view = nav.view;
    if (view?.view !== "ranked") throw new Error("expected ranked view");
    const filter = editFilter(view.filter, { maxLevel });
    if (!filter) throw new Error("expected valid edit");
    tab.saveFilterEdit({ maxLevel });
    nav.edit({ ...view, filter });
    expect(nav.view && encodeFarmQuery(nav.view)).toBe(`?kind=mob&min=1&max=${maxLevel}&elites=0`);
  }
  edit(40);
  expect(writes).toEqual([]);
  expect(store.get("settings")).toBe(latest);
  edit(58);
  expect(writes).toEqual([latest.replace('"maxLevel":60', '"maxLevel":58')]);
  expect(tab.live.sessionMinutes).toBe(60);
});

test("an edit that does not fit the latest saved range writes nothing, though it fits the range this tab read", () => {
  expect(tab.saved().settings).toMatchObject({ minLevel: 55, maxLevel: 60 });
  const latest = savedElsewhere({ kind: "mob", minLevel: 58, maxLevel: 60, actionsPerHour: 75 }, { target: null });

  tab.saveFilterEdit({ maxLevel: 57 });

  expect(writes).toHaveLength(0);
  expect(store.get("settings")).toBe(latest);
  expect(encodeFarmQuery(savedView(tab.saved()))).toBe("?kind=mob&min=58&max=60&elites=0");
});

test("an edit that fits the latest saved range changes only the edited field", () => {
  const before = JSON.parse(savedElsewhere(
    { kind: "herb", minLevel: 50, maxLevel: 60, skill: 225, elites: true, rates: { mob: 100, herb: 100, ore: 100, fish: 240, pool: 20 } },
    { marketKey: "eu-2-999", sessionMinutes: 30 },
  ));

  tab.saveFilterEdit({ maxLevel: 58 });

  const expected = { ...before, settings: { ...before.settings, maxLevel: 58 } };
  expect(JSON.parse(store.get("settings") ?? "null")).toEqual(expected);
  expect(writes).toHaveLength(1);
  expect(reads).toBe(1);
  expect(tab.saved()).toEqual(expected);
  expect(tab.live).toMatchObject({ rates: { mob: 75 }, marketKey: "eu-2-111", sessionMinutes: 60 });
});

function acceptLowerMaximum() {
  savedElsewhere({ minLevel: 20, maxLevel: 60 }, { target: null });
  tab.saveFilterEdit({ maxLevel: 40 });
}

const SAVED = "?kind=mob&min=20&max=40&elites=0";

test("switching Herbs to Mobs restores the accepted saved range", () => {
  const linked = parseFarmQuery("?kind=mob&min=1&max=30&elites=0")?.view;
  if (linked?.view !== "ranked") throw new Error("expected a ranked link");
  acceptLowerMaximum();
  const herbs = withKind(linked, "herb", tab.saveKind("herb"));
  const mobs = withKind(herbs, "mob", tab.saveKind("mob"));
  expect(encodeFarmQuery(mobs)).toBe(SAVED);
  expect(parseFarmQuery(SAVED)).toEqual({ view: mobs, notices: [] });
});

test("Back to zones from a direct target restores the accepted saved range after reload", () => {
  const { nav } = openTarget();
  nav.setWorld(world);
  acceptLowerMaximum();
  const href = encodeFarmQuery(nav.back);
  expect(href).toBe(SAVED);
  expect(parseFarmQuery(href)).toEqual({ view: nav.back, notices: [] });
});

for (const source of ["empty", "legacy"]) {
  test(`re-entering max 60 leaves ${source} storage untouched`, () => {
    if (source === "empty") store.delete("settings");
    const raw = store.get("settings");
    tab.saveFilterEdit({ maxLevel: 60 });
    expect(reads).toBe(1);
    expect(writes).toEqual([]);
    expect(store.get("settings")).toBe(raw);
    expect(tab.saved()).toEqual(parsePrefs(raw ?? null));
  });
}

test("a fallback market replaces the saved key only while that key is still the invalid one", () => {
  savedElsewhere(parsePrefs(SEED).settings, { marketKey: "eu-2-999" });
  const stale = createSettings(storage);
  writes.length = 0;

  stale.replaceMarketKey("eu-2-999", "eu-2-111");

  expect(writes).toHaveLength(1);
  expect(JSON.parse(store.get("settings") ?? "null").marketKey).toBe("eu-2-111");
  expect(stale.live.marketKey).toBe("eu-2-111");
});

test("a late fallback market keeps the key another tab saved meanwhile", () => {
  savedElsewhere(parsePrefs(SEED).settings, { marketKey: "eu-2-999" });
  const stale = createSettings(storage);
  const newer = savedElsewhere(parsePrefs(SEED).settings, { marketKey: "eu-2-113" });
  writes.length = 0;

  stale.replaceMarketKey("eu-2-999", "eu-2-111");

  expect(writes).toEqual([]);
  expect(store.get("settings")).toBe(newer);
  expect(stale.live.marketKey).toBe("eu-2-111");
});

type Kind = Parameters<typeof withKind>[1];
const ranked = (search: string) => {
  const parsed = parseFarmQuery(search)?.view;
  if (parsed?.view !== "ranked") throw new Error(`expected a ranked link: ${search}`);
  return parsed;
};
/** What a kind tab does in the app: the saved settings and the view change in one step. */
const switchKind = (view: RankedView, kind: Kind) => withKind(view, kind, tab.saveKind(kind));
/** The saved settings as the filters a ranked view shows. */
function savedFilter() {
  const { rates: _, ...filter } = tab.saved().settings;
  return filter;
}

test("Fishing 375, then Herbs, then Herbalism 225 saves herbs at 225 and never fishing at 225", () => {
  savedElsewhere({ ...parsePrefs(SEED).settings, kind: "fish", skill: 375 }, { target: null });
  let shown = switchKind(ranked("?kind=fish&skill=375"), "herb");
  expect(shown.filter).toMatchObject({ kind: "herb", skill: 300 });
  expect(savedFilter()).toEqual(shown.filter);

  const filter = editFilter(shown.filter, { skill: 225 });
  if (!filter) throw new Error("expected a valid edit");
  tab.saveFilterEdit({ skill: 225 });
  shown = { ...shown, filter };

  expect(savedFilter()).toEqual(shown.filter);
  expect(tab.saved().settings).toMatchObject({ kind: "herb", skill: 225 });
  expect(writes.map((w) => JSON.parse(w).settings).filter((s) => s.kind === "fish" && s.skill === 225)).toEqual([]);
});

for (const [kind, skill] of [["herb", 300], ["ore", 300], ["mob", 300], ["pool", 375]] as const) {
  test(`switching Fishing 375 to ${kind} saves the skill the view shows, ${skill}`, () => {
    savedElsewhere({ ...parsePrefs(SEED).settings, kind: "fish", skill: 375 }, { target: null });
    const shown = switchKind(ranked("?kind=fish&skill=375"), kind);
    expect(shown.filter).toMatchObject({ kind, skill });
    expect(savedFilter()).toEqual(shown.filter);
    expect(writes).toHaveLength(1);
  });
}

test("a kind change from an opened link starts the saved settings from the latest stored ones", () => {
  const { nav } = openTarget("?kind=herb&skill=150");
  nav.setWorld(world);
  savedElsewhere({ ...parsePrefs(SEED).settings, kind: "fish", skill: 375, minLevel: 20, maxLevel: 40 });
  const shown = switchKind(nav.view as RankedView, "ore");
  expect(shown.filter).toMatchObject({ kind: "ore", skill: 150, minLevel: 20, maxLevel: 40 });
  expect(tab.saved().settings).toMatchObject({ kind: "ore", skill: 300, minLevel: 20, maxLevel: 40 });
});

test("a kind change reads settings another tab saved after the previous step", () => {
  savedElsewhere({ ...parsePrefs(SEED).settings, kind: "herb", skill: 150 }, { target: null });
  const herbs = switchKind(ranked("?kind=fish&skill=150"), "herb");
  savedElsewhere({ ...parsePrefs(SEED).settings, kind: "pool", skill: 390 }, { target: null });
  const ore = switchKind(herbs, "ore");
  expect(ore.filter).toMatchObject({ kind: "ore", skill: 150 });
  expect(tab.saved().settings).toMatchObject({ kind: "ore", skill: 300 });
});

test("an out-of-range saved skill falls back to its default before the kind change saves", () => {
  savedElsewhere({ ...parsePrefs(SEED).settings, kind: "fish", skill: 999 }, { target: null });
  switchKind(ranked("?kind=fish&skill=300"), "herb");
  expect(JSON.parse(store.get("settings") ?? "null").settings).toMatchObject({ kind: "herb", skill: 300 });
});

test("a rate edit saves only that kind's rate and keeps the rates another tab saved", () => {
  const before = JSON.parse(savedElsewhere({ ...parsePrefs(SEED).settings, rates: { mob: 75, herb: 90, ore: 75, fish: 240, pool: 20 } }));

  tab.setRate("fish", 300);

  expect(writes).toHaveLength(1);
  expect(JSON.parse(writes[0]).settings.rates).toEqual({ ...before.settings.rates, fish: 300 });
  expect(tab.live.rates).toEqual({ mob: 75, herb: 75, ore: 75, fish: 300, pool: 20 });
});
