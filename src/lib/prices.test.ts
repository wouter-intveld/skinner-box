import { afterEach, beforeEach, describe, expect, setSystemTime, spyOn, test } from "bun:test";
import {
  fetchJson,
  houseKeys,
  marketGroups,
  mergePriceBooks,
  toPriceBook,
  type Market,
  type Overview,
  type PriceBook,
  resolveHouses,
  validMarketKey,
} from "./prices";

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

test("a saved market key that no longer has listings falls back to the default, then to any market", () => {
  expect(validMarketKey("eu-2-113", markets, "eu-2-111")).toBe("eu-2-113");
  expect(validMarketKey("all-eu-1", markets, "eu-2-111")).toBe("all-eu-1");
  expect(validMarketKey("eu-9-999", markets, "eu-2-111")).toBe("eu-2-111");
  expect(validMarketKey("all-eu-4", markets, "eu-2-111")).toBe("eu-2-111");
  expect(validMarketKey("all-eu-4", markets, "us-9-1")).toBe("eu-2-110");
});

test("no market key is valid while tk.gg lists no houses", () => {
  expect(validMarketKey("all-eu-1", [], "eu-2-111")).toBeUndefined();
  expect(validMarketKey("eu-2-111", [], "eu-2-111")).toBeUndefined();
});

test("houses resolve only once the market list is known, except a single house that may load early", () => {
  expect(resolveHouses("all-eu-1", undefined)).toBeUndefined();
  expect(resolveHouses("eu-2-111", undefined)).toEqual(["eu-2-111"]);
  expect(resolveHouses("all-eu-1", markets)).toEqual(["eu-2-110", "eu-2-113"]);
  expect(resolveHouses("eu-2-111", markets)).toEqual(["eu-2-111"]);
  expect(resolveHouses("eu-9-999", markets)).toEqual([]);
  expect(resolveHouses("all-eu-1", [])).toEqual([]);
  expect(resolveHouses("eu-2-111", [])).toEqual([]);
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

describe("fetchJson", () => {
  const URL = "https://example.test/api/m/eu-2-111";
  const MINUTE = 60_000;
  type Fail = "open" | "match" | "put";

  /** A Cache API stand-in backed by a Map; `fail` makes one operation reject. */
  function fakeCaches(fail?: Fail) {
    const entries = new Map<string, Response>();
    const reject = (op: Fail) => (fail === op ? Promise.reject(new Error(`${op} failed`)) : undefined);
    const cache = {
      match: async (url: string) => (await reject("match")) ?? entries.get(url)?.clone(),
      put: async (url: string, res: Response) => {
        await reject("put");
        entries.set(url, res);
      },
      delete: async (url: string) => entries.delete(url),
    };
    Object.assign(globalThis, { caches: { open: async () => (await reject("open")) ?? cache } });
    return entries;
  }
  const store = (entries: Map<string, Response>, body: string, age: number) =>
    entries.set(URL, new Response(body, { headers: { "x-fetched-at": String(Date.now() - age) } }));

  let calls = 0;
  function network(body: string, status = 200) {
    calls = 0;
    globalThis.fetch = (async () => {
      calls++;
      return new Response(body, { status });
    }) as unknown as typeof fetch;
  }

  const realFetch = globalThis.fetch;
  const warn = spyOn(console, "warn").mockImplementation(() => {});
  afterEach(() => {
    globalThis.fetch = realFetch;
    delete (globalThis as { caches?: unknown }).caches;
    warn.mockClear();
  });

  describe("cache timestamps", () => {
    const NOW = Date.UTC(2026, 11, 13, 12);
    beforeEach(() => setSystemTime(NOW));
    afterEach(() => setSystemTime());

    const fromCache = async (fetchedAt: string | undefined) => {
      const entries = fakeCaches();
      const headers: Record<string, string> = fetchedAt === undefined ? {} : { "x-fetched-at": fetchedAt };
      entries.set(URL, new Response('{"n":"cached"}', { headers }));
      network('{"n":"live"}');
      const value = await fetchJson<{ n: string }>(URL, "prices");
      if (value.n === "live") expect(await entries.get(URL)!.json()).toEqual({ n: "live" });
      return value.n === "cached";
    };

    test("uses an entry fetched less than 15 minutes ago without downloading", async () => {
      expect(await fromCache(String(NOW))).toBe(true);
      expect(await fromCache(String(NOW - 15 * MINUTE + 1))).toBe(true);
      expect(calls).toBe(0);
    });

    test("downloads again once an entry is exactly 15 minutes old or older", async () => {
      expect(await fromCache(String(NOW - 15 * MINUTE))).toBe(false);
      expect(await fromCache(String(NOW - 60 * MINUTE))).toBe(false);
    });

    test("treats missing, empty, malformed and non-finite timestamps as misses", async () => {
      for (const stamp of [undefined, "", "abc", "12abc", "-5", "1.5", "Infinity", "NaN", "1e400", "9".repeat(400)]) {
        expect(await fromCache(stamp)).toBe(false);
      }
    });

    test("treats a timestamp in the future as a miss", async () => {
      expect(await fromCache(String(NOW + 1))).toBe(false);
      expect(await fromCache(String(NOW + 60 * MINUTE))).toBe(false);
    });
  });

  test("downloads without the Cache API, as over plain HTTP on a LAN address", async () => {
    network('{"n":1}');
    expect(await fetchJson(URL, "prices")).toEqual({ n: 1 });
  });

  test("serves a fresh cached response without downloading", async () => {
    store(fakeCaches(), '{"n":"cached"}', 14 * MINUTE);
    network('{"n":"live"}');
    expect(await fetchJson(URL, "prices")).toEqual({ n: "cached" });
    expect(calls).toBe(0);
  });

  test("downloads again after 15 minutes and caches the new response", async () => {
    const entries = fakeCaches();
    store(entries, '{"n":"old"}', 15 * MINUTE);
    network('{"n":"live"}');
    expect(await fetchJson(URL, "prices")).toEqual({ n: "live" });
    expect(await entries.get(URL)!.json()).toEqual({ n: "live" });
  });

  for (const fail of ["open", "match", "put"] as const) {
    test(`falls back to the network when cache ${fail} fails`, async () => {
      fakeCaches(fail);
      network('{"n":1}');
      expect(await fetchJson(URL, "prices")).toEqual({ n: 1 });
    });
  }

  test("recovers from an unreadable cached response", async () => {
    const entries = fakeCaches();
    store(entries, "{broken", 0);
    network('{"n":"live"}');
    expect(await fetchJson(URL, "prices")).toEqual({ n: "live" });
    expect(await entries.get(URL)!.json()).toEqual({ n: "live" });
  });

  test("reports invalid JSON and does not cache it", async () => {
    const entries = fakeCaches();
    network("<html>maintenance</html>");
    await expect(fetchJson(URL, "prices")).rejects.toThrow("prices: invalid JSON");
    expect(entries.has(URL)).toBe(false);
  });

  test("reports HTTP errors and does not cache them", async () => {
    const entries = fakeCaches();
    network("busy", 503);
    await expect(fetchJson(URL, "prices")).rejects.toThrow("prices: HTTP 503");
    expect(entries.has(URL)).toBe(false);
  });
});
