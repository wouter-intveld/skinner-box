import { expect, test } from "bun:test";
import { houseKeys, marketGroups, mergePriceBooks, toPriceBook, type Market, type Overview, type PriceBook } from "./prices";

const overview: Overview = {
  t: 1000,
  f: ["ask", "listed", "vol24", "value24"],
  items: [
    { id: 1, icon: "a.jpg", o: [500, 10, 4, 1800] },
    { id: 2, icon: null, o: [900, 3, null, null] },
    { id: 3, icon: "c.jpg", o: [null, 0, 2, 100] },
  ],
};

test("reads prices by field name and derives the average sale price", () => {
  const book = toPriceBook(overview);
  expect(book.snapshot).toBe(1000);
  expect(book.prices.get(1)).toEqual({ ask: 500, vol24: 4, sold24: 450 });
  expect(book.prices.get(2)).toEqual({ ask: 900, vol24: 0, sold24: 0 });
});

const book = (snapshot: number, prices: [number, number, number, number][]): PriceBook => ({
  snapshot,
  prices: new Map(prices.map(([id, ask, sold24, vol24]) => [id, { ask, sold24, vol24 }])),
  icons: new Map(),
});

test("merging houses adds volume, weights the sale price and keeps the cheapest listing", () => {
  const merged = mergePriceBooks([book(20, [[1, 500, 400, 10]]), book(10, [[1, 300, 1000, 30], [2, 50, 0, 0]])]);
  expect(merged.snapshot).toBe(10);
  expect(merged.prices.get(1)).toEqual({ ask: 300, vol24: 40, sold24: 850 });
  expect(merged.prices.get(2)).toEqual({ ask: 50, vol24: 0, sold24: 0 });
});

const market = (key: string, grp: number, faction: Market["faction"], sold: number): Market => ({
  key,
  region: key.slice(0, 2),
  grp,
  faction,
  listings: 1,
  sold,
  snapshot: 0,
});
const markets = [
  market("eu-2-110", 1, "alliance", 1000),
  market("eu-2-113", 1, "horde", 2500),
  market("eu-2-111", 2, "alliance", 400),
  market("us-2-110", 1, "alliance", 9),
];

test("an all-houses key resolves to every house of that region and ruleset", () => {
  expect(houseKeys("all-eu-1", markets)).toEqual(["eu-2-110", "eu-2-113"]);
  expect(houseKeys("eu-2-111", markets)).toEqual(["eu-2-111"]);
});

test("groups markets by region with an all-houses option per ruleset first", () => {
  const [eu, us] = marketGroups(markets);
  expect(eu.options.map((o) => o.key)).toEqual(["all-eu-2", "eu-2-111", "all-eu-1", "eu-2-110", "eu-2-113"]);
  expect(eu.options[2].label).toBe("EU PvP · All houses · 3.5K sold/24h");
  expect(us.options).toHaveLength(2);
});

test("skips items without a listing and keeps only known icons", () => {
  const book = toPriceBook(overview);
  expect(book.prices.has(3)).toBe(false);
  expect([...book.icons]).toEqual([[1, "a.jpg"], [3, "c.jpg"]]);
});
