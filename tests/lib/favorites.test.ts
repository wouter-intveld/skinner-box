import { expect, test } from "bun:test";
import { describeFavorite, favoriteQuery, parseFavorites, serializeFavorites, withFavorite } from "../../src/lib/favorites";
import type { World } from "../../src/lib/world";

const world = {
  source: "test",
  zones: [{ id: 618, name: "Winterspring" }],
  sources: [{ kind: "mob", id: 7443, name: "Rabid Shardtooth", zones: [[618, 4]], loot: [], refs: [], level: [55, 56], elite: false, hostile: true, respawn: 1, coin: 0 }],
  lootTables: {},
  items: { 2589: { name: "Linen Cloth" } },
} as unknown as World;

const stored = (views: unknown, version: unknown = 2) => JSON.stringify({ version, views });

test("missing, malformed and wrongly shaped storage reads as an empty list that may be written", () => {
  for (const raw of [null, "{not json", "null", "[]", "7", '"text"', "{}", stored("?mob=7443"), stored(["?mob=7443"], "1"), stored(["?mob=7443"], 0)]) {
    expect(parseFavorites(raw)).toEqual({ views: [], writable: true });
  }
});

test("a list from a newer version is not read and must not be overwritten", () => {
  expect(parseFavorites(stored(["?mob=7443"], 3))).toEqual({ views: [], writable: false });
  expect(parseFavorites(JSON.stringify({ version: 3, favorites: {} }))).toEqual({ views: [], writable: false });
});

test("version 1 and version 2 lists both read, so older favorites keep working without a migration", () => {
  const legacy = ["?kind=mob&min=50&max=60&elites=0&zone=618", "?mob=7443"];
  expect(parseFavorites(stored(legacy, 1))).toEqual({ views: legacy, writable: true });
  const mixed = ["?kind=mob&min=50&max=60&elites=0&rank=frequent&zone=618", ...legacy];
  expect(parseFavorites(stored(mixed, 2))).toEqual({ views: mixed, writable: true });
  expect(parseFavorites(stored(["?kind=mob&min=50&max=60&elites=0&zone=618&rank=frequent", "?mob=7443&rank=frequent"])).views).toEqual([]);
});

test("keeps canonical queries in order, drops invalid entries and duplicates", () => {
  const views = [
    "?mob=7443&zone=618",
    42,
    null,
    { query: "?mob=7443" },
    "?item=2589", // missing sort and mobs
    "?mobs=0&item=2589&sort=spawns", // fields out of order
    "?kind=mob&min=60&max=50&elites=0", // reversed levels
    "?mob=abc",
    "?zone=618",
    "",
    "?",
    "?kind=herb&skill=300",
    "?mob=7443&zone=618",
    "?mob=999999999", // structurally valid, even though no world has it
  ];
  expect(parseFavorites(stored(views)).views).toEqual(["?mob=7443&zone=618", "?kind=herb&skill=300", "?mob=999999999"]);
});

test("saving puts a farm first, keeps pins and variants apart, and changes nothing twice", () => {
  const automatic = withFavorite([], "?mob=7443", true);
  const pinned = withFavorite(automatic, "?mob=7443&zone=618", true);
  const variants = withFavorite(withFavorite(pinned, "?item=2589&sort=spawns&mobs=0", true), "?item=2589&sort=rate&mobs=0", true);
  expect(variants).toEqual(["?item=2589&sort=rate&mobs=0", "?item=2589&sort=spawns&mobs=0", "?mob=7443&zone=618", "?mob=7443"]);
  expect(withFavorite(variants, "?mob=7443", true)).toBe(variants);
  expect(withFavorite(variants, "?kind=ore&skill=300", false)).toBe(variants);
  expect(withFavorite(variants, "?mob=7443&zone=618", false)).toEqual(["?item=2589&sort=rate&mobs=0", "?item=2589&sort=spawns&mobs=0", "?mob=7443"]);
});

test("a serialized list reads back unchanged", () => {
  const views = ["?kind=mob&min=50&max=60&elites=0", "?mob=7443&zone=618"];
  expect(JSON.parse(serializeFavorites(views))).toEqual({ version: 2, views });
  expect(parseFavorites(serializeFavorites(views))).toEqual({ views, writable: true });
});

test("saving the top result reopens the displayed zone without pinning the original view", () => {
  const automatic = describeFavorite("?kind=mob&min=50&max=60&elites=0", world);
  if (!automatic.available) throw new Error("Missing ranked farm");
  const query = favoriteQuery(automatic.view, 618);
  expect(query).toBe("?kind=mob&min=50&max=60&elites=0&zone=618");
  expect(automatic.view.zone).toBeNull();
  expect(describeFavorite(query, world)).toMatchObject({
    place: "Winterspring", title: "Mobs", detail: "Levels 50–60 · no elites", view: { zone: 618 },
  });
});

test("target favorites keep their options and only pin a zone when one is displayed", () => {
  const view = { view: "item", id: 2589, sort: "rate", mobs: true, zone: null } as const;
  expect(favoriteQuery(view, 618)).toBe("?item=2589&sort=rate&mobs=1&zone=618");
  expect(favoriteQuery(view, null)).toBe("?item=2589&sort=rate&mobs=1");
});

test("labels come from world names, the filters and the pinned zone", () => {
  expect(describeFavorite("?kind=mob&min=50&max=60&elites=0", world)).toMatchObject({
    available: true,
    title: "Mobs",
    detail: "Levels 50–60 · no elites",
    place: "Follow top result",
  });
  expect(describeFavorite("?kind=ore&skill=300&zone=618", world)).toMatchObject({ title: "Ore", detail: "Mining 300", place: "Winterspring" });
  expect(describeFavorite("?item=2589&sort=rate&mobs=1", world)).toMatchObject({
    title: "Linen Cloth",
    detail: "Item · most per hour · mobs included",
    view: { view: "item", id: 2589, sort: "rate", mobs: true, zone: null },
  });
  expect(describeFavorite("?mob=7443&zone=9999", world)).toMatchObject({ title: "Rabid Shardtooth", detail: "Mob", place: "Zone 9999" });
});

test("a frequent ranking reads as its own favorite, apart from the expected one", () => {
  expect(describeFavorite("?kind=mob&min=50&max=60&elites=0&rank=frequent&zone=618", world)).toMatchObject({
    title: "Mobs",
    detail: "Levels 50–60 · no elites · Frequent items + coin",
    place: "Winterspring",
    view: { rank: "frequent", zone: 618 },
  });
  expect(describeFavorite("?kind=herb&skill=300&rank=frequent", world)).toMatchObject({ detail: "Herbalism 300 · Frequent items + coin" });
  const frequent = describeFavorite("?kind=mob&min=50&max=60&elites=0&rank=frequent", world);
  if (!frequent.available) throw new Error("Missing ranked farm");
  expect(favoriteQuery(frequent.view, 618)).toBe("?kind=mob&min=50&max=60&elites=0&rank=frequent&zone=618");
});

test("a farm the world does not have stays unavailable instead of turning into another farm", () => {
  expect(describeFavorite("?mob=999999999", world)).toEqual({ query: "?mob=999999999", available: false });
  expect(describeFavorite("?item=1&sort=spawns&mobs=0&zone=618", world)).toEqual({ query: "?item=1&sort=spawns&mobs=0&zone=618", available: false });
});
