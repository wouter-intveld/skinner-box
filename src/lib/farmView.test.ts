import { expect, test } from "bun:test";
import { defaultFarmView, encodeFarmQuery, parseFarmQuery, resolveFarmView, type FarmResult, type FarmView } from "./farmView";
import { parsePrefs } from "./prefs";
import type { Item, Mob, World } from "./world";

const mob = (id: number): Mob => ({ kind: "mob", id, name: `mob ${id}`, zones: [[618, 4]], loot: [], refs: [], level: [50, 52], elite: false, hostile: true, coin: 0 });
const world: World = {
  source: "test",
  zones: [{ id: 618, name: "Winterspring" }],
  sources: [mob(7443), mob(5)],
  lootTables: {},
  items: { 2589: {} as Item, 5: {} as Item },
};

const DEFAULT_RANKED = "?kind=mob&min=50&max=60&elites=0";
const view = (search: string) => parseFarmQuery(search)!.view;
const notices = (search: string) => parseFarmQuery(search)?.notices;
const fallback: FarmResult = { view: defaultFarmView(), notices: ["invalid-link"] };

const canonical: [string, FarmView][] = [
  [DEFAULT_RANKED, { view: "ranked", filter: { kind: "mob", minLevel: 50, maxLevel: 60, skill: 300, elites: false }, zone: null }],
  ["?kind=mob&min=10&max=20&elites=1", { view: "ranked", filter: { kind: "mob", minLevel: 10, maxLevel: 20, skill: 300, elites: true }, zone: null }],
  ["?kind=herb&skill=300", { view: "ranked", filter: { kind: "herb", minLevel: 50, maxLevel: 60, skill: 300, elites: false }, zone: null }],
  ["?kind=ore&skill=175&zone=618", { view: "ranked", filter: { kind: "ore", minLevel: 50, maxLevel: 60, skill: 175, elites: false }, zone: 618 }],
  ["?item=2589&sort=spawns&mobs=0", { view: "item", id: 2589, sort: "spawns", mobs: false, zone: null }],
  ["?item=2589&sort=rate&mobs=1", { view: "item", id: 2589, sort: "rate", mobs: true, zone: null }],
  ["?item=2589&sort=rate&mobs=0&zone=618", { view: "item", id: 2589, sort: "rate", mobs: false, zone: 618 }],
  ["?mob=7443", { view: "mob", id: 7443, zone: null }],
  ["?mob=7443&zone=618", { view: "mob", id: 7443, zone: 618 }],
  ["?item=5&sort=spawns&mobs=0", { view: "item", id: 5, sort: "spawns", mobs: false, zone: null }],
  ["?mob=5", { view: "mob", id: 5, zone: null }],
];

test("canonical queries parse to their view and encode back unchanged", () => {
  for (const [search, expected] of canonical) {
    const parsed = parseFarmQuery(search);
    expect(parsed).toEqual({ view: expected, notices: [] });
    expect(encodeFarmQuery(expected)).toBe(search);
  }
});

test("an explicit zone pin differs from automatic, and mob and item ids stay apart", () => {
  expect(encodeFarmQuery({ view: "mob", id: 7443, zone: null })).not.toBe(encodeFarmQuery({ view: "mob", id: 7443, zone: 618 }));
  expect(encodeFarmQuery({ view: "mob", id: 5, zone: null })).not.toBe(encodeFarmQuery({ view: "item", id: 5, sort: "spawns", mobs: false, zone: null }));
});

test("a query without farm fields yields nothing, so saved preferences apply", () => {
  for (const search of ["", "?", "?foo=1&bar=2", "?utm_source=x"]) expect(parseFarmQuery(search)).toBeNull();
});

test("a bare zone is the default ranked mobs pinned, and a bare item is the default item view", () => {
  expect(parseFarmQuery("?zone=618")).toEqual({ view: { ...defaultFarmView(), zone: 618 }, notices: [] });
  expect(parseFarmQuery("?item=2589")).toEqual({ view: { view: "item", id: 2589, sort: "spawns", mobs: false, zone: null }, notices: [] });
  expect(encodeFarmQuery(view("?zone=618"))).toBe(`${DEFAULT_RANKED}&zone=618`);
});

test("missing fields use defaults, never a saved target", () => {
  expect(view("?kind=mob&min=20")).toEqual({ view: "ranked", filter: { kind: "mob", minLevel: 20, maxLevel: 60, skill: 300, elites: false }, zone: null });
  expect(view("?mob=7443&sort=rate")).toEqual({ view: "mob", id: 7443, zone: null });
});

test("unrelated keys are ignored and omitted from the encoding", () => {
  const parsed = parseFarmQuery("?foo=1&kind=herb&skill=300&utm=a");
  expect(parsed).toEqual({ view: view("?kind=herb&skill=300"), notices: [] });
  expect(encodeFarmQuery(parsed!.view)).toBe("?kind=herb&skill=300");
});

test("fields that do not apply to the view are skipped without a notice", () => {
  expect(parseFarmQuery("?kind=herb&skill=300&min=zzz&elites=9")).toEqual({ view: view("?kind=herb&skill=300"), notices: [] });
  expect(parseFarmQuery("?kind=mob&skill=zzz")).toEqual({ view: view(DEFAULT_RANKED), notices: [] });
  expect(parseFarmQuery("?mob=7443&sort=bogus&mobs=7&kind=")?.notices).toEqual(["invalid-link"]);
  expect(parseFarmQuery("?mob=7443&sort=bogus&mobs=7")).toEqual({ view: { view: "mob", id: 7443, zone: null }, notices: [] });
});

test("an invalid or conflicting target falls back to the default ranked mobs", () => {
  for (const search of ["?item=0", "?mob=1&item=2", "?item=1&item=2", "?kind=mob&item=2", "?kind=herb&mob=2", "?mob=-3", "?mob=", "?item=abc"]) {
    expect({ search, ...parseFarmQuery(search) }).toEqual({ search, ...fallback });
  }
});

test("ids and numbers must be ASCII decimal safe integers", () => {
  for (const search of ["?item=1e3", "?item=+5", "?item=%EF%BC%95", "?item=%D9%A3", "?item=9007199254740993", "?item=1.5", "?item=0x10", "?item=%20"]) {
    expect({ search, ...parseFarmQuery(search) }).toEqual({ search, ...fallback });
  }
  expect(view("?item=%31")).toEqual({ view: "item", id: 1, sort: "spawns", mobs: false, zone: null });
});

test("duplicate owned keys reject the whole link", () => {
  for (const search of ["?zone=618&zone=619", "?kind=mob&kind=herb", "?kind=mob&min=50&min=51", "?item=2589&sort=rate&sort=spawns"]) {
    expect({ search, ...parseFarmQuery(search) }).toEqual({ search, ...fallback });
  }
});

test("malformed filters reset individually with a notice", () => {
  expect(parseFarmQuery("?kind=ore&skill=301")).toEqual({
    view: { view: "ranked", filter: { kind: "ore", minLevel: 50, maxLevel: 60, skill: 300, elites: false }, zone: null },
    notices: ["invalid-filter"],
  });
  expect(parseFarmQuery("?kind=mob&min=20&max=abc&elites=yes")).toEqual({
    view: { view: "ranked", filter: { kind: "mob", minLevel: 20, maxLevel: 60, skill: 300, elites: false }, zone: null },
    notices: ["invalid-filter"],
  });
  expect(view("?kind=mob&min=")).toEqual(view(DEFAULT_RANKED));
  expect(notices("?kind=mob&min=")).toEqual(["invalid-filter"]);
  expect(view("?kind=boss")).toEqual(view(DEFAULT_RANKED));
  expect(parseFarmQuery("?item=2589&sort=fast&mobs=2")).toEqual({
    view: { view: "item", id: 2589, sort: "spawns", mobs: false, zone: null },
    notices: ["invalid-filter"],
  });
});

test("missing item options take the saved-preference defaults without a notice", () => {
  const { targetSort, targetMobs } = parsePrefs(null);
  expect(parseFarmQuery("?item=2589")).toEqual({ view: { view: "item", id: 2589, sort: targetSort, mobs: targetMobs, zone: null }, notices: [] });
  expect(parseFarmQuery("?item=2589&mobs=1")?.view).toMatchObject({ sort: targetSort, mobs: true });
  expect(parseFarmQuery("?item=2589&sort=rate")?.view).toMatchObject({ sort: "rate", mobs: targetMobs });
});

test("a malformed item option resets alone and keeps the target and the valid option", () => {
  const { targetSort, targetMobs } = parsePrefs(null);
  expect(parseFarmQuery("?item=2589&sort=fast&mobs=1")).toEqual({
    view: { view: "item", id: 2589, sort: targetSort, mobs: true, zone: null },
    notices: ["invalid-filter"],
  });
  expect(parseFarmQuery("?item=2589&sort=rate&mobs=2&zone=618")).toEqual({
    view: { view: "item", id: 2589, sort: "rate", mobs: targetMobs, zone: 618 },
    notices: ["invalid-filter"],
  });
});

test("reversed levels reset together", () => {
  expect(parseFarmQuery("?kind=mob&min=40&max=30&elites=1")).toEqual({
    view: { view: "ranked", filter: { kind: "mob", minLevel: 50, maxLevel: 60, skill: 300, elites: true }, zone: null },
    notices: ["invalid-filter"],
  });
});

test("an invalid zone drops only the pin", () => {
  for (const zone of ["0", "abc", "", "-1", "1e2"]) {
    expect(parseFarmQuery(`?mob=7443&zone=${zone}`)).toEqual({ view: { view: "mob", id: 7443, zone: null }, notices: ["invalid-zone"] });
  }
  expect(parseFarmQuery("?kind=herb&skill=100&zone=x")).toEqual({ view: view("?kind=herb&skill=100"), notices: ["invalid-zone"] });
});

test("parsing accepts a search string with or without the question mark", () => {
  expect(view("mob=7443&zone=618")).toEqual(view("?mob=7443&zone=618"));
});

test("resolving keeps targets that exist in the world", () => {
  for (const search of ["?item=2589", "?mob=7443&zone=618", DEFAULT_RANKED]) {
    const parsed = view(search);
    expect(resolveFarmView(parsed, world)).toEqual({ view: parsed, notices: [] });
  }
});

test("resolving replaces targets missing from the world with the default ranked mobs", () => {
  for (const missing of [{ view: "item", id: 99, sort: "rate", mobs: true, zone: 618 }, { view: "mob", id: 99, zone: null }] satisfies FarmView[]) {
    expect(resolveFarmView(missing, world)).toEqual(fallback);
  }
  expect(resolveFarmView({ view: "mob", id: 2589, zone: null }, world)).toEqual(fallback);
  expect(resolveFarmView({ view: "item", id: 7443, sort: "spawns", mobs: false, zone: null }, world)).toEqual(fallback);
});

test("a pin outside the eligible rows is dropped with a notice, an eligible pin stays", () => {
  const pinned = view("?mob=7443&zone=618");
  expect(resolveFarmView(pinned, world, [618, 700])).toEqual({ view: pinned, notices: [] });
  expect(resolveFarmView(pinned, world, [700])).toEqual({ view: { view: "mob", id: 7443, zone: null }, notices: ["unavailable-zone"] });
  expect(resolveFarmView(pinned, world, [])).toEqual({ view: { view: "mob", id: 7443, zone: null }, notices: ["unavailable-zone"] });
  const auto = view("?mob=7443");
  expect(resolveFarmView(auto, world, [])).toEqual({ view: auto, notices: [] });
});
