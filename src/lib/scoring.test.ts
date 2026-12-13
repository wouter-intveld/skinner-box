import { describe, expect, test } from "bun:test";
import { itemSources } from "./target";
import {
  AH_CUT,
  itemGoldPerHour,
  itemYields,
  priceZones,
  sourceShares,
  sourceValuer,
  unitValue,
  zoneYields,
  type MarketPrice,
  type Settings,
  sourceLoot,
} from "./scoring";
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
const rankZones = (w: World, p: Map<number, MarketPrice>, s: Settings) => priceZones(zoneYields(w, s), w, p, s.actionsPerHour);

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
  expect(sourceShares(zone.yield.sources, sourceValuer(shared, prices))[0].perAction).toBeCloseTo(100 * (1 - AH_CUT));
});

test("level, elite and gathering-skill filters drop sources", () => {
  expect(rankZones(world, prices, { ...settings, minLevel: 20 })).toEqual([]);
  expect(rankZones(world, prices, { ...settings, elites: true })[0].zone.name).toBe("Poor");
  expect(rankZones(world, prices, { ...settings, kind: "herb", skill: 49 })).toEqual([]);
  expect(rankZones(world, prices, { ...settings, kind: "herb", skill: 50 })).toHaveLength(1);
});

describe("loot traversal invariants", () => {
  // Item 100 drops directly from mob 1 and through both shared tables it rolls; table 7 is shared by mobs 1 and 2.
  const loot: World = {
    source: "test",
    zones: [
      { id: 1, name: "Shared" },
      { id: 2, name: "Single" },
    ],
    items: { 100: item(0), 200: item(0), 300: item(7, true), 400: item(3) },
    lootTables: { 7: [[100, 0.5], [200, 0.1]], 8: [[100, 0.25], [300, 1]] },
    sources: [
      { kind: "mob", id: 1, name: "A", level: [10, 12], elite: false, hostile: true, coin: 40, zones: [[1, 30], [2, 5]], loot: [[100, 0.2], [400, 1]], refs: [[7, 2], [8, 1]] },
      { kind: "mob", id: 2, name: "B", level: [10, 12], elite: false, hostile: true, coin: 10, zones: [[1, 10]], loot: [[200, 0.3]], refs: [[7, 1]] },
    ],
  };
  const [a, b] = loot.sources;
  const book = new Map<number, MarketPrice>([
    [100, { ask: 1000, sold24: 1000, vol24: 24 * 1000 }],
    [200, { ask: 500, sold24: 500, vol24: 24 }],
    [300, { ask: 9999, sold24: 9999, vol24: 999 }],
  ]);
  const mobs: Settings = { ...settings, actionsPerHour: 60 };
  const yieldOf = (zone: number) => zoneYields(loot, mobs).find((y) => y.zone.id === zone)!;

  test("direct and referenced quantities of one item add up", () => {
    expect(new Map(sourceLoot(a, loot)).get(100)).toBeCloseTo(0.2 + 2 * 0.5 + 0.25);
    expect(new Map(sourceLoot(b, loot)).get(200)).toBeCloseTo(0.3 + 0.1);
  });

  test("target quantities match the expanded source loot", () => {
    for (const id of [100, 200, 300, 400]) {
      const found = new Map(itemSources(loot, id).map((s) => [s.source, s.perAction]));
      for (const source of loot.sources) {
        const expected = new Map(sourceLoot(source, loot)).get(id);
        if (expected === undefined) expect(found.has(source)).toBe(false);
        else expect(found.get(source)).toBeCloseTo(expected);
      }
    }
  });

  test("a source is worth its expanded loot at unit value plus its coin", () => {
    const value = sourceValuer(loot, book);
    for (const source of loot.sources) {
      const expanded = sourceLoot(source, loot).reduce((sum, [id, n]) => sum + n * unitValue(loot.items[id], book.get(id)), 0);
      expect(value(source)).toBeCloseTo(expanded + (source.kind === "mob" ? source.coin : 0));
    }
  });

  test("a zone with a single source yields exactly that source's loot", () => {
    const single = yieldOf(2);
    expect(single.coinPerAction).toBe(40);
    expect(single.unitsPerAction.size).toBe(sourceLoot(a, loot).length);
    for (const [id, n] of sourceLoot(a, loot)) expect(single.unitsPerAction.get(id)).toBeCloseTo(n);
  });

  test("a shared zone weights each source's loot and coin by its spawns", () => {
    const shared = yieldOf(1);
    const [wa, wb] = [30 / 40, 10 / 40];
    const la = new Map(sourceLoot(a, loot));
    const lb = new Map(sourceLoot(b, loot));
    expect(shared.coinPerAction).toBeCloseTo(wa * 40 + wb * 10);
    for (const id of new Set([...la.keys(), ...lb.keys()])) {
      expect(shared.unitsPerAction.get(id)).toBeCloseTo(wa * (la.get(id) ?? 0) + wb * (lb.get(id) ?? 0));
    }
  });

  test("zone gold per hour caps auction sales at the 24h volume and vendors the rest", () => {
    const [zone] = priceZones([yieldOf(2)], loot, book, 60);
    const items = new Map(itemYields(zone.yield.unitsPerAction, loot, book, 60).map((i) => [i.id, i]));
    // 12 of item 200 per hour, but only one sells per hour; soulbound 300 and unpriced 400 go to the vendor.
    expect(items.get(200)!.sold).toBeCloseTo(1);
    expect(items.get(200)!.goldPerHour).toBeCloseTo(500 * (1 - AH_CUT));
    expect(items.get(300)).toMatchObject({ sold: 0, each: 7 });
    expect(items.get(400)).toMatchObject({ sold: 0, each: 3 });
    const fromItems = [...items.values()].reduce((sum, i) => sum + i.goldPerHour, 0);
    expect(zone.goldPerHour).toBeCloseTo(zone.coinPerHour + fromItems);
  });

  test("source values do not depend on the farming rate, while capped zone income does", () => {
    const value = sourceValuer(loot, book);
    const slow = priceZones([yieldOf(2)], loot, book, 1)[0];
    const fast = priceZones([yieldOf(2)], loot, book, 200)[0];
    // At one kill per hour no market cap binds, so the zone earns exactly one source value per kill.
    expect(slow.goldPerHour).toBeCloseTo(value(a));
    expect(fast.goldPerHour / 200).toBeLessThan(value(a));
    expect(sourceShares(slow.yield.sources, value)).toEqual(sourceShares(fast.yield.sources, value));
  });
});
