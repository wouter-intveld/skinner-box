import { expect, test } from "bun:test";
import { AH_CUT, itemGoldPerHour, itemYields, rankZones, unitValue, type MarketPrice, type Settings } from "./scoring";
import type { Item, World } from "./world";

const item = (vendor: number, soulbound = false): Item => ({
  name: "x",
  quality: 1,
  vendor,
  soulbound,
  bonding: soulbound ? 1 : 0,
  unique: false,
  cls: 7,
  sub: 0,
  slot: 0,
  level: 1,
  requiredLevel: 0,
  armor: 0,
  block: 0,
  speed: 0,
  stats: [],
  resistances: [],
  durability: 0,
  bagSlots: 0,
  randomEnchant: false,
  description: "",
});

test("sells on the AH up to what the market absorbs, vendors the rest", () => {
  const r = itemGoldPerHour(item(10), 5, { ask: 1000, sold24: 1000, vol24: 48 });
  expect(r.sold).toBe(2);
  expect(r.each).toBeCloseTo(1000 * (1 - AH_CUT));
  expect(r.goldPerHour).toBeCloseTo(2 * 1000 * (1 - AH_CUT) + 3 * 10);
});

test("soulbound items and items cheaper on the AH than at a vendor are vendored", () => {
  expect(itemGoldPerHour(item(10, true), 1, { ask: 1000, sold24: 1000, vol24: 999 }).goldPerHour).toBe(10);
  expect(itemGoldPerHour(item(100), 1, { ask: 50, sold24: 50, vol24: 999 })).toEqual({ sold: 0, each: 100, goldPerHour: 100 });
});

test("a sold-out market is valued at what buyers paid, not the overpriced listings left", () => {
  const soldOut = { ask: 20099, sold24: 503, vol24: 120 };
  expect(itemGoldPerHour(item(0), 1, soldOut).goldPerHour).toBeCloseTo(503 * (1 - AH_CUT));
  expect(unitValue(item(0), soldOut)).toBeCloseTo(503 * (1 - AH_CUT));
  expect(unitValue(item(0), { ask: 400, sold24: 503, vol24: 120 })).toBeCloseTo(400 * (1 - AH_CUT));
});

const world: World = {
  source: "test",
  zones: [
    { id: 1, name: "Rich" },
    { id: 2, name: "Poor" },
  ],
  items: { 100: item(0), 200: item(1) },
  lootTables: { 7: [[100, 2]] },
  sources: [
    { kind: "mob", id: 1, name: "Rich mob", level: [10, 12], elite: false, hostile: true, coin: 0, zones: [[1, 10]], loot: [[100, 1]], refs: [] },
    { kind: "mob", id: 2, name: "Poor mob", level: [10, 12], elite: false, hostile: true, coin: 5, zones: [[2, 10]], loot: [[200, 1]], refs: [] },
    { kind: "mob", id: 3, name: "Elite", level: [10, 12], elite: true, hostile: true, coin: 0, zones: [[2, 10]], loot: [[100, 50]], refs: [] },
    { kind: "herb", id: 4, name: "Herb", skill: 50, zones: [[2, 1]], loot: [[100, 1]], refs: [] },
  ],
};
const prices = new Map<number, MarketPrice>([[100, { ask: 100, sold24: 100, vol24: 24 * 1000 }]]);
const settings: Settings = { kind: "mob", minLevel: 1, maxLevel: 60, skill: 300, elites: false, actionsPerHour: 60 };

test("ranks zones by gold per hour from the sources a player can farm", () => {
  const ranked = rankZones(world, prices, settings);
  expect(ranked.map((z) => z.zone.name)).toEqual(["Rich", "Poor"]);
  expect(ranked[0].goldPerHour).toBeCloseTo(60 * 100 * (1 - AH_CUT));
  expect(ranked[1].goldPerHour).toBeCloseTo(60 * (5 + 1));
});

test("shared loot tables count with their expected rolls in zones and per kill", () => {
  const shared: World = {
    ...world,
    zones: [{ id: 1, name: "Rich" }],
    sources: [{ ...world.sources[0], loot: [], refs: [[7, 0.5]] }],
  };
  const [zone] = rankZones(shared, prices, settings);
  expect(itemYields(zone.yield.unitsPerAction, shared, prices, settings.actionsPerHour)[0].perHour).toBeCloseTo(60);
  expect(zone.goldPerHour).toBeCloseTo(60 * 100 * (1 - AH_CUT));
  expect(zone.sources[0].perAction).toBeCloseTo(100 * (1 - AH_CUT));
});

test("level, elite and gathering-skill filters drop sources", () => {
  expect(rankZones(world, prices, { ...settings, minLevel: 20 })).toEqual([]);
  expect(rankZones(world, prices, { ...settings, elites: true })[0].zone.name).toBe("Poor");
  expect(rankZones(world, prices, { ...settings, kind: "herb", skill: 49 })).toEqual([]);
  expect(rankZones(world, prices, { ...settings, kind: "herb", skill: 50 })).toHaveLength(1);
});
