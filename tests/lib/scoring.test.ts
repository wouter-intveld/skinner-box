import { describe, expect, test } from "bun:test";
import { itemSources } from "../../src/lib/target";
import { item, ORACLE_RATE, oraclePrices, oracleWorld } from "../fixtures";
import { forSession } from "../../src/lib/session";
import {
  AH_CUT,
  catchChance,
  itemGoldPerHour,
  incomePerHour,
  itemYields,
  priceZones,
  rankByIncome,
  sourceShares,
  sourceValuer,
  unitValue,
  zoneYields,
  type MarketPrice,
  type Filter,
  sourceLoot,
  skinningSkill,
} from "../../src/lib/scoring";
import type { Source, World } from "../../src/lib/world";

test("sells on the AH up to what the market absorbs, vendors the rest", () => {
  const r = itemGoldPerHour(item(10), 5, { ask: 1000, sold24: 1000, vol24: 48 });
  expect(r.sold).toBe(2);
  expect(r.each).toBeCloseTo(1000 * (1 - AH_CUT));
  expect(r.goldPerHour).toBeCloseTo(2 * 1000 * (1 - AH_CUT) + 3 * 10);
});

test("soulbound items and items cheaper on the AH than at a vendor are vendored", () => {
  expect(itemGoldPerHour(item(10, true), 1, { ask: 1000, sold24: 1000, vol24: 999 }).goldPerHour).toBe(10);
  expect(itemGoldPerHour(item(100), 1, { ask: 50, sold24: 50, vol24: 999 })).toEqual({ sold: 0, each: 100, estimated: false, goldPerHour: 100 });
});

describe("a listed item without sales in the last 24h", () => {
  const tsm = { price: 1000, saleRate: 0.25, soldPerDay: 48 };
  const unsold = { ask: 5000, sold24: 0, vol24: 0, tsm };
  const net = 1000 * (1 - AH_CUT);

  test("counts at TSM's average for the share that sells and at the vendor price for the rest", () => {
    const each = 0.25 * net + 0.75 * 100;
    expect(unitValue(item(100), unsold)).toBeCloseTo(each);
    const r = itemGoldPerHour(item(100), 5, unsold);
    expect(r).toMatchObject({ sold: 2, estimated: true });
    expect(r.goldPerHour).toBeCloseTo(2 * each + 3 * 100);
  });

  test("counts at its cheapest listing when that is below the average", () => {
    expect(unitValue(item(0), { ...unsold, ask: 400 })).toBeCloseTo(0.25 * 400 * (1 - AH_CUT));
  });

  test("is vendored without an average, without regional sales, when soulbound, or when the vendor pays more", () => {
    for (const [it, price] of [
      [item(10), { ...unsold, tsm: undefined }],
      [item(10), { ...unsold, tsm: { ...tsm, soldPerDay: 0 } }],
      [item(10), { ...unsold, tsm: { ...tsm, saleRate: 0 } }],
      [item(10, true), unsold],
      [item(2000), unsold],
    ] as const) {
      expect(itemGoldPerHour(it, 1, price)).toEqual({ sold: 0, each: it.vendor, estimated: false, goldPerHour: it.vendor });
      expect(unitValue(it, price)).toBe(it.vendor);
    }
  });

  test("stops using the average once it sells here", () => {
    const sold = { ask: 5000, sold24: 4000, vol24: 24 };
    expect(itemGoldPerHour(item(0), 1, { ...sold, tsm })).toEqual(itemGoldPerHour(item(0), 1, sold));
  });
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
  lootTables: { 7: { coin: 20, loot: [[100, 2]] } },
  sources: [
    { kind: "mob", id: 1, name: "Rich mob", level: [10, 12], elite: false, hostile: true, respawn: 1, coin: 0, zones: [[1, 10]], loot: [[100, 1]], refs: [] },
    { kind: "mob", id: 2, name: "Poor mob", level: [10, 12], elite: false, hostile: true, respawn: 1, coin: 5, zones: [[2, 10]], loot: [[200, 1]], refs: [] },
    { kind: "mob", id: 3, name: "Elite", level: [10, 12], elite: true, hostile: true, respawn: 1, coin: 0, zones: [[2, 10]], loot: [[100, 50]], refs: [] },
    { kind: "herb", id: 4, name: "Herb", skill: 50, coin: 0, zones: [[2, 1, 3600]], loot: [[100, 1]], refs: [] },
  ],
};
const prices = new Map<number, MarketPrice>([[100, { ask: 100, sold24: 100, vol24: 24 * 1000 }]]);
const settings: Filter = { kind: "mob", minLevel: 1, maxLevel: 60, skill: 300, elites: false };
const RATE = 60;
const rankZones = (w: World, p: Map<number, MarketPrice>, s: Filter) => priceZones(zoneYields(w, s), w, p, RATE);

test("ranks zones by gold per hour from the sources a player can farm", () => {
  const ranked = rankZones(world, prices, settings);
  expect(ranked.map((z) => z.zone.name)).toEqual(["Rich", "Poor"]);
  expect(ranked[0].goldPerHour).toBeCloseTo(60 * 100 * (1 - AH_CUT));
  expect(ranked[1].goldPerHour).toBeCloseTo(60 * (5 + 1));
});

test("nodes weigh and stop at how many appear per hour, however many spots they have", () => {
  const herb = (id: number, spots: number, perHour: number, coin: number): Source => ({
    kind: "herb", id, name: "h", skill: 1, coin, zones: [[1, spots, perHour]], loot: [], refs: [],
  });
  // Nine common nodes an hour for every rare one, though the rare one has more spots.
  const [zone] = rankZones({ ...world, sources: [herb(1, 10, 18, 0), herb(2, 40, 2, 130)] }, prices, { ...settings, kind: "herb" });
  expect(zone.yield.coinPerAction).toBeCloseTo(13);
  expect(zone.actionsPerHour).toBeCloseTo(20);
});

test("rankings leave out mobs without a regular spawn", () => {
  const summoned: World = { ...world, sources: [{ ...world.sources[0], unranked: true } as Source] };
  expect(zoneYields(summoned, settings)).toEqual([]);
});

test("kills per hour stop at what the spawns allow", () => {
  // One spawn that respawns every 450 s allows 8 kills an hour, below the rate of 60.
  const slowMob = (spawns: number): Source => ({
    kind: "mob", id: 1, name: "Rich mob", level: [10, 12], elite: false, hostile: true, respawn: 450, coin: 0,
    zones: [[1, spawns]], loot: [[100, 1]], refs: [],
  });
  const slow: World = { ...world, zones: [{ id: 1, name: "Rich" }], sources: [slowMob(1)] };
  const [zone] = rankZones(slow, prices, settings);
  expect(zone.actionsPerHour).toBeCloseTo(8);
  expect(zone.goldPerHour).toBeCloseTo(8 * 100 * (1 - AH_CUT));
  expect(itemYields(zone.yield.unitsPerAction, slow, prices, zone.actionsPerHour)[0].perHour).toBeCloseTo(8);

  const crowded: World = { ...slow, sources: [slowMob(10)] };
  expect(rankZones(crowded, prices, settings)[0].actionsPerHour).toBe(RATE);
  const [herbs] = rankZones(world, prices, { ...settings, kind: "herb" });
  expect(herbs.actionsPerHour).toBe(RATE);
});

test("shared loot tables count with their expected rolls in zones and per kill", () => {
  const shared: World = {
    ...world,
    zones: [{ id: 1, name: "Rich" }],
    sources: [{ ...world.sources[0], loot: [], refs: [[7, 0.5]] }],
  };
  const [zone] = rankZones(shared, prices, settings);
  expect(itemYields(zone.yield.unitsPerAction, shared, prices, RATE)[0].perHour).toBeCloseTo(60);
  expect(zone.coinPerHour).toBe(600);
  expect(zone.goldPerHour).toBeCloseTo(60 * (10 + 100 * (1 - AH_CUT)));
  expect(sourceShares(zone.yield.sources, sourceValuer(shared, prices))[0].copperPerAction).toBeCloseTo(10 + 100 * (1 - AH_CUT));
});

test("pool coin counts once per pool in source value and frequent income", () => {
  const pools: World = {
    ...world,
    sources: [{ kind: "pool", id: 20, name: "Debris", catches: 3, coin: 180, zones: [[1, 4]], loot: [], refs: [] }],
  };
  const [zone] = rankZones(pools, prices, { ...settings, kind: "pool" });
  expect(zone.coinPerHour).toBe(10800);
  expect(zone.frequentPerHour).toBe(10800);
  expect(sourceValuer(pools, prices)(pools.sources[0])).toBe(180);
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
    lootTables: { 7: { coin: 0, loot: [[100, 0.5], [200, 0.1]] }, 8: { coin: 0, loot: [[100, 0.25], [300, 1]] } },
    sources: [
      { kind: "mob", id: 1, name: "A", level: [10, 12], elite: false, hostile: true, respawn: 1, coin: 40, zones: [[1, 30], [2, 5]], loot: [[100, 0.2], [400, 1]], refs: [[7, 2], [8, 1]] },
      { kind: "mob", id: 2, name: "B", level: [10, 12], elite: false, hostile: true, respawn: 1, coin: 10, zones: [[1, 10]], loot: [[200, 0.3]], refs: [[7, 1]] },
    ],
  };
  const [a, b] = loot.sources;
  const book = new Map<number, MarketPrice>([
    [100, { ask: 1000, sold24: 1000, vol24: 24 * 1000 }],
    [200, { ask: 500, sold24: 500, vol24: 24 }],
    [300, { ask: 9999, sold24: 9999, vol24: 999 }],
  ]);
  const yieldOf = (zone: number) => zoneYields(loot, settings).find((y) => y.zone.id === zone)!;

  test("direct and referenced quantities of one item add up", () => {
    expect(new Map(sourceLoot(a, loot)).get(100)).toBeCloseTo(0.2 + 2 * 0.5 + 0.25);
    expect(new Map(sourceLoot(b, loot)).get(200)).toBeCloseTo(0.3 + 0.1);
  });

  test("target quantities match the expanded source loot", () => {
    for (const id of [100, 200, 300, 400]) {
      const found = new Map(itemSources(loot, id).map((s) => [s.source, s.units]));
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
      expect(value(source)).toBeCloseTo(expanded + source.coin);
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

describe("income accounting", () => {
  const mobs: Filter = { kind: "mob", minLevel: 50, maxLevel: 50, skill: 0, elites: false };
  const oracle = (prices = oraclePrices, rate = ORACLE_RATE) => {
    const rows = priceZones(zoneYields(oracleWorld, mobs), oracleWorld, prices, rate);
    return { rows, byName: (name: string) => rows.find((z) => z.zone.name === name)! };
  };
  const partitions = (z: { goldPerHour: number; coinPerHour: number; vendorPerHour: number; auctionPerHour: number; frequentPerHour: number; infrequentPerHour: number }) => {
    expect(z.coinPerHour + z.vendorPerHour + z.auctionPerHour).toBeCloseTo(z.goldPerHour, 6);
    expect(z.frequentPerHour + z.infrequentPerHour).toBeCloseTo(z.goldPerHour, 6);
    for (const v of Object.values(z)) if (typeof v === "number") expect(Number.isFinite(v)).toBe(true);
  };

  test("the oracle zones split into coin, vendor, auction, frequent and infrequent income", () => {
    const { byName, rows } = oracle();
    const expected = {
      A: { coin: 100, vendor: 30, auction: 6650, gold: 6780, frequent: 2030, infrequent: 4750 },
      B: { coin: 3000, vendor: 0, auction: 0, gold: 3000, frequent: 3000, infrequent: 0 },
      C: { coin: 1000, vendor: 0, auction: 0, gold: 1000, frequent: 1000, infrequent: 0 },
      D: { coin: 0, vendor: 0, auction: 0, gold: 0, frequent: 0, infrequent: 0 },
    };
    for (const [name, e] of Object.entries(expected)) {
      const z = byName(name);
      expect(z.coinPerHour).toBeCloseTo(e.coin, 6);
      expect(z.vendorPerHour).toBeCloseTo(e.vendor, 6);
      expect(z.auctionPerHour).toBeCloseTo(e.auction, 6);
      expect(z.goldPerHour).toBeCloseTo(e.gold, 6);
      expect(z.frequentPerHour).toBeCloseTo(e.frequent, 6);
      expect(z.infrequentPerHour).toBeCloseTo(e.infrequent, 6);
      partitions(z);
    }
    expect(rows.map((z) => z.zone.name)).toEqual(["A", "B", "C", "D"]);
  });

  test("a 30 minute session projects the hourly parts instead of reclassifying them", () => {
    const a = oracle().byName("A");
    expect(forSession(a.goldPerHour, 30)).toBeCloseTo(3390, 6);
    expect(forSession(a.frequentPerHour, 30)).toBeCloseTo(1015, 6);
    expect(forSession(a.infrequentPerHour, 30)).toBeCloseTo(2375, 6);
  });

  test("frequent ranking puts B before A, and expected ranking returns the rows untouched", () => {
    const { rows } = oracle();
    const before = [...rows];
    expect(rankByIncome(rows, "expected")).toBe(rows);
    const frequent = rankByIncome(rows, "frequent");
    expect(frequent.map((z) => z.zone.name)).toEqual(["B", "A", "C", "D"]);
    expect(frequent).not.toBe(rows);
    expect(rows).toEqual(before);
    expect(rows.map((z) => z.zone.name)).toEqual(["A", "B", "C", "D"]);
    expect(incomePerHour(rows[0], "expected")).toBeCloseTo(6780, 6);
    expect(incomePerHour(rows[0], "frequent")).toBeCloseTo(2030, 6);
  });

  test("equal frequent income keeps the expected order", () => {
    const row = (name: string, goldPerHour: number, frequentPerHour: number) => ({ name, goldPerHour, frequentPerHour });
    const rows = [row("p", 900, 100), row("q", 800, 300), row("r", 700, 300), row("s", 600, 300), row("t", 500, 100)];
    expect(rankByIncome(rows, "frequent").map((z) => z.name)).toEqual(["q", "r", "s", "p", "t"]);
  });

  test("without prices everything is vendored: A earns 200, 150 of it frequent, nothing at the auction", () => {
    const a = oracle(new Map()).byName("A");
    expect(a.goldPerHour).toBeCloseTo(200, 6);
    expect(a.frequentPerHour).toBeCloseTo(150, 6);
    expect(a.infrequentPerHour).toBeCloseTo(50, 6);
    expect(a.auctionPerHour).toBe(0);
    expect(a.vendorPerHour).toBeCloseTo(100, 6);
    partitions(a);
  });

  test("D earns nothing and every part is a finite zero", () => {
    for (const prices of [oraclePrices, new Map<number, MarketPrice>()]) {
      const d = oracle(prices).byName("D");
      expect([d.goldPerHour, d.coinPerHour, d.vendorPerHour, d.auctionPerHour, d.frequentPerHour, d.infrequentPerHour]).toEqual([0, 0, 0, 0, 0, 0]);
    }
  });

  // One mob in one zone at one kill per hour, so the loot quantities are the hourly units.
  const zoneOf = (loot: [number, number][], items: World["items"], prices: Map<number, MarketPrice>, coin = 0, extra: Partial<World> = {}, rate = 1) => {
    const world: World = {
      source: "test",
      zones: [{ id: 1, name: "Z" }],
      items,
      lootTables: {},
      sources: [{ kind: "mob", id: 1, name: "m", level: [1, 1], elite: false, hostile: true, respawn: 1, coin, zones: [[1, 1]], loot, refs: [] }],
      ...extra,
    };
    const f: Filter = { kind: "mob", minLevel: 1, maxLevel: 1, skill: 0, elites: false };
    const [z] = priceZones(zoneYields(world, f), world, prices, rate);
    partitions(z);
    return z;
  };
  const noPrices = new Map<number, MarketPrice>();

  test("an item just under one unit per hour is infrequent, one and just over are frequent", () => {
    const items = { 1: item(100) };
    expect(zoneOf([[1, 0.999]], items, noPrices, 5)).toMatchObject({ frequentPerHour: 5, infrequentPerHour: expect.closeTo(99.9, 6) });
    expect(zoneOf([[1, 1]], items, noPrices, 5)).toMatchObject({ frequentPerHour: 105, infrequentPerHour: 0 });
    expect(zoneOf([[1, 1.001]], items, noPrices, 5).infrequentPerHour).toBe(0);
  });

  test("six equal sixths from six sources add up to one unit and count as frequent", () => {
    const world: World = {
      source: "test",
      zones: [{ id: 1, name: "Z" }],
      items: { 1: item(60) },
      lootTables: {},
      sources: [1, 2, 3, 4, 5, 6].map((id) => ({ kind: "mob" as const, id, name: "m", level: [1, 1] as [number, number], elite: false, hostile: true, respawn: 1, coin: 0, zones: [[1, 1]] as [number, number][], loot: [[1, 1]] as [number, number][], refs: [] })),
    };
    const f: Filter = { kind: "mob", minLevel: 1, maxLevel: 1, skill: 0, elites: false };
    const [z] = priceZones(zoneYields(world, f), world, noPrices, 1);
    expect(z.frequentPerHour).toBeCloseTo(60, 6);
    expect(z.infrequentPerHour).toBe(0);
  });

  test("direct and shared loot of one item reaching one unit count together", () => {
    const world: World = {
      source: "test",
      zones: [{ id: 1, name: "Z" }],
      items: { 1: item(80) },
      lootTables: { 7: { coin: 0, loot: [[1, 0.5]] } },
      sources: [{ kind: "mob", id: 1, name: "m", level: [1, 1], elite: false, hostile: true, respawn: 1, coin: 0, zones: [[1, 1]], loot: [[1, 0.5]], refs: [[7, 1]] }],
    };
    const f: Filter = { kind: "mob", minLevel: 1, maxLevel: 1, skill: 0, elites: false };
    const [z] = priceZones(zoneYields(world, f), world, noPrices, 1);
    expect(z.frequentPerHour).toBeCloseTo(80, 6);
    expect(z.infrequentPerHour).toBe(0);
  });

  test("many distinct items are classified one by one and still add up", () => {
    const items: World["items"] = {};
    const loot: [number, number][] = [];
    for (let id = 1; id <= 14; id++) {
      items[id] = item(id * 10);
      loot.push([id, id % 2 === 0 ? 1 : 0.5]);
    }
    const z = zoneOf(loot, items, noPrices, 3);
    const even = [2, 4, 6, 8, 10, 12, 14].reduce((s, id) => s + id * 10, 0);
    const odd = [1, 3, 5, 7, 9, 11, 13].reduce((s, id) => s + id * 10 * 0.5, 0);
    expect(z.frequentPerHour).toBeCloseTo(3 + even, 6);
    expect(z.infrequentPerHour).toBeCloseTo(odd, 6);
  });

  test("the same loot per kill turns frequent when the rate reaches one unit per hour", () => {
    const items = { 1: item(100) };
    expect(zoneOf([[1, 0.5]], items, noPrices, 0, {}, 1).infrequentPerHour).toBeCloseTo(50, 6);
    const faster = zoneOf([[1, 0.5]], items, noPrices, 0, {}, 2);
    expect(faster.frequentPerHour).toBeCloseTo(100, 6);
    expect(faster.infrequentPerHour).toBe(0);
  });

  test("units the market cannot absorb split into auction and vendor proceeds without a second cut", () => {
    // 2 units an hour, vol24 12 sells half a unit at 950 net: 475 auction, 1.5 units vendored for 15.
    const price = { ask: 1000, sold24: 1000, vol24: 12 };
    expect(itemGoldPerHour(item(10), 2, price).sold).toBeCloseTo(0.5, 6);
    const z = zoneOf([[1, 2]], { 1: item(10) }, new Map([[1, price]]), 7);
    expect(z.auctionPerHour).toBeCloseTo(475, 6);
    expect(z.vendorPerHour).toBeCloseTo(15, 6);
    expect(z.frequentPerHour - z.coinPerHour).toBeCloseTo(490, 6);
    expect(z.infrequentPerHour).toBe(0);
  });

  test("soulbound items, items without sales and unfavourable auctions count as vendor income", () => {
    const sold = { ask: 1000, sold24: 1000, vol24: 999 };
    const cases: [string, World["items"], MarketPrice][] = [
      ["soulbound", { 1: item(10, true) }, sold],
      ["no sales", { 1: item(10) }, { ask: 1000, sold24: 0, vol24: 0 }],
      ["unfavourable", { 1: item(2000) }, sold],
    ];
    for (const [, items, price] of cases) {
      const z = zoneOf([[1, 3]], items, new Map([[1, price]]));
      expect(z.auctionPerHour).toBe(0);
      expect(z.vendorPerHour).toBeCloseTo(3 * items[1].vendor, 6);
    }
  });

});

describe("fishing", () => {
  // Zone 1 has a rich coast that needs skill 100 and a poor lake anyone can fish. Pools spawn in zone 1, which needs
  // fishing 150 for its pools, and in zone 2, which names no skill. Prices are vendor only: rich 100, poor 10, trunk 50.
  const water: World = {
    source: "test",
    zones: [
      { id: 1, name: "Coast", fishing: 150 },
      { id: 2, name: "Lake" },
    ],
    items: { 1: item(100), 2: item(10), 3: item(50) },
    lootTables: {},
    sources: [
      { kind: "fish", id: 10, name: "Rich coast", skill: 100, coin: 0, zones: [[1, 1]], loot: [[1, 1]], refs: [] },
      { kind: "fish", id: 11, name: "Poor lake", skill: -20, coin: 0, zones: [[1, 1]], loot: [[2, 1]], refs: [] },
      { kind: "pool", id: 20, name: "Wreckage", catches: 3, coin: 0, zones: [[1, 4], [2, 2]], loot: [[3, 1.8]], refs: [] },
    ],
  };
  const none = new Map<number, MarketPrice>();
  const fishAt = (kind: "fish" | "pool", skill: number) =>
    priceZones(zoneYields(water, { ...settings, kind, skill }), water, none, 100);

  test("a cast catches nothing below the area's skill and always catches 95 points above it", () => {
    expect(catchChance(99, 100)).toBe(0);
    expect(catchChance(100, 100)).toBeCloseTo(0.05);
    expect(catchChance(0, -70)).toBeCloseTo(0.75);
    expect(catchChance(195, 100)).toBe(1);
    expect(catchChance(300, 100)).toBe(1);
  });

  test("open water yields what the zone's best area catches per cast, not an average of its areas", () => {
    const [coast] = fishAt("fish", 195);
    expect(coast.goldPerHour).toBeCloseTo(100 * 100);
    expect(coast.yield.sources.map((s) => s.source.name)).toEqual(["Rich coast", "Poor lake"]);
    // At skill 145 only every second cast catches, so the rich coast is worth half as much per hour.
    expect(fishAt("fish", 145)[0].goldPerHour).toBeCloseTo(100 * 100 * 0.5);
  });

  test("the best fishing area changes when casts exceed the sales cap", () => {
    const areas: World = {
      ...water,
      items: { 1: item(0), 2: item(10), 3: item(20) },
      sources: [water.sources[0], { ...water.sources[1], loot: [[2, 0.5], [3, 0.5]] }],
    };
    const book = new Map([[1, { ask: 1000, sold24: 1000, vol24: 24 }]]);
    const yields = zoneYields(areas, { ...settings, kind: "fish" });
    const slow = priceZones(yields, areas, book, 1);
    const fast = priceZones(yields, areas, book, 240);

    expect(slow.map((z) => z.goldPerHour)).toEqual([950]);
    expect(fast.map((z) => z.goldPerHour)).toEqual([3600]);
    expect(fast[0].yield.sources.map((s) => s.source.name)).toEqual(["Poor lake", "Rich coast"]);
    expect(sourceShares(fast[0].yield.sources, sourceValuer(areas, book))[0].source.name).toBe("Poor lake");
    expect(slow[0].yield.sources[0].source.name).toBe("Rich coast");
  });

  test("a lower skill falls back to the best area it can still fish", () => {
    const [coast] = fishAt("fish", 50);
    expect(coast.yield.sources.map((s) => s.source.name)).toEqual(["Poor lake"]);
    expect(coast.goldPerHour).toBeCloseTo(100 * 10 * catchChance(50, -20));
  });

  test("the best area accounts for catch chance", () => {
    // At skill 100 the coast catches 5% of casts (5 copper per cast), the lake every cast (10 copper).
    const [coast] = fishAt("fish", 100);
    const shares = sourceShares(coast.yield.sources, sourceValuer(water, none));
    expect(shares.map((s) => [s.source.name, s.copperPerAction])).toEqual([
      ["Poor lake", 10],
      ["Rich coast", expect.closeTo(5, 6)],
    ]);
    expect(coast.goldPerHour).toBeCloseTo(100 * 10);
  });

  test("pools need the fishing skill of the zone they spawn in, and catch chance does not shrink a pool's loot", () => {
    expect(fishAt("pool", 100).map((z) => z.zone.name)).toEqual(["Lake"]);
    const zones = fishAt("pool", 150);
    expect(zones.map((z) => [z.zone.name, z.goldPerHour])).toEqual([
      ["Coast", expect.closeTo(100 * 1.8 * 50, 6)],
      ["Lake", expect.closeTo(100 * 1.8 * 50, 6)],
    ]);
  });
});

test("skinning skill follows the Classic rule at the mob's highest level", () => {
  const at = (level: number) => skinningSkill({ level: [1, level] });
  expect([1, 10, 11, 20, 21, 60, 63].map(at)).toEqual([1, 1, 10, 100, 105, 300, 315]);
});

describe("skinning farms", () => {
  const LEATHER = 300;
  const mob = (id: number, zone: number, level: number, skin?: Source["loot"]): Source => ({
    kind: "mob", id, name: `mob ${id}`, level: [level, level], elite: false, hostile: true, respawn: 1, coin: 10,
    zones: [[zone, 10]], loot: [[100, 1]], refs: [], ...(skin && { skin }),
  });
  const hides: World = {
    ...world,
    items: { ...world.items, [LEATHER]: item(50) },
    sources: [mob(1, 1, 30, [[LEATHER, 2]]), mob(2, 1, 30), mob(3, 2, 40, [[LEATHER, 1]])],
  };
  const skinning: Filter = { kind: "skin", minLevel: 1, maxLevel: 60, skill: 150, elites: false };

  test("rank only skinnable mobs the skill reaches, counting their drops, coin and skins together", () => {
    const ranked = rankZones(hides, prices, skinning);
    // Level 40 needs 200, so only the level 30 mob counts, without the mob in its zone that cannot be skinned.
    expect(ranked.map((z) => z.zone.name)).toEqual(["Rich"]);
    expect(ranked[0].yield.unitsPerAction).toEqual(new Map([[100, 1], [LEATHER, 2]]));
    expect(ranked[0].goldPerHour).toBeCloseTo(RATE * (10 + 100 * (1 - AH_CUT) + 2 * 50));
    expect(rankZones(hides, prices, { ...skinning, skill: 200 }).map((z) => z.zone.name)).toEqual(["Rich", "Poor"]);
    expect(rankZones(hides, prices, { ...skinning, maxLevel: 29 })).toEqual([]);
  });

  test("a skinned mob is worth its kill plus its skins, and the mob ranking leaves skins out", () => {
    const [share] = sourceShares(zoneYields(hides, skinning)[0].sources, sourceValuer(hides, prices));
    expect(share.copperPerAction).toBeCloseTo(10 + 100 * (1 - AH_CUT) + 100);
    const [mobs] = rankZones(hides, prices, { ...skinning, kind: "mob" });
    expect(mobs.yield.unitsPerAction.has(LEATHER)).toBe(false);
  });
});
