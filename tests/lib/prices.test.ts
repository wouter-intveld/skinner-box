import { afterEach, beforeEach, describe, expect, setSystemTime, spyOn, test } from "bun:test";
import {
  API,
  fetchJson,
  fetchMarkets,
  fetchPrices,
  freshFor,
  marketGroups,
  toPriceBook,
  type Market,
  type Overview,
  resolveHouses,
  validMarketKey,
  withAverages,
} from "../../src/lib/prices";

const overview: Overview = {
  t: 1000,
  f: ["ask", "listed", "vol24", "value24"],
  items: [
    { id: 1, icon: "a.jpg", o: [500, 10, 4, 1800] },
    { id: 2, icon: null, o: [900, 3, null, null] },
    { id: 3, icon: "c.jpg", o: [null, 0, 2, 100] },
  ],
};

test("prices count as fresh for 2 minutes while a new snapshot is due, else for 15", () => {
  const minutes = (age: number) => freshFor(0, age * 60_000) / 60_000;
  expect([0, 60, 61, 90, 91, 700].map(minutes)).toEqual([15, 15, 2, 2, 15, 15]);
});

test("reads prices by field name and derives the average sale price", () => {
  const book = toPriceBook(overview);
  expect(book.snapshot).toBe(1000);
  expect(book.prices.get(1)).toEqual({ ask: 500, vol24: 4, sold24: 450 });
  expect(book.prices.get(2)).toEqual({ ask: 900, vol24: 0, sold24: 0 });
});

test("TSM's averages join the prices they belong to and leave the book itself unchanged", () => {
  const book = toPriceBook(overview);
  const tsm = { price: 600, saleRate: 0.5, soldPerDay: 3 };
  const joined = withAverages(book, new Map([[1, tsm], [99, tsm]]));
  expect(joined.prices.get(1)).toEqual({ ask: 500, vol24: 4, sold24: 450, tsm });
  expect(joined.prices.get(2)?.tsm).toBeUndefined();
  expect(joined.prices.has(99)).toBe(false);
  expect(book.prices.get(1)).not.toHaveProperty("tsm");
  expect(withAverages(book, undefined)).toBe(book);
});

/** A house overview from rows of [id, ask, average sale price, 24h volume]. */
const houseOverview = (t: number, rows: [number, number, number, number][]): Overview => ({
  t,
  f: ["ask", "vol24", "value24"],
  items: rows.map(([id, ask, sold24, vol24]) => ({ id, icon: null, o: [ask, vol24, sold24 * vol24] })),
});

test("merging houses adds volume, weights the sale price and keeps the cheapest listing", () => {
  const merged = toPriceBook(houseOverview(20, [[1, 500, 400, 10]]), houseOverview(10, [[1, 300, 1000, 30], [2, 50, 0, 0]]));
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

const optionKeys = (list: Market[]) => marketGroups(list).flatMap((g) => g.options.map((o) => o.key));

test("keeps saved keys that are selector options, for all houses and for one house", () => {
  expect(validMarketKey("all-eu-1", markets, "eu-2-111")).toBe("all-eu-1");
  expect(validMarketKey("eu-2-113", markets, "eu-2-111")).toBe("eu-2-113");
});

test("replaces malformed, non-canonical and unavailable keys with the default", () => {
  const malformed = ["all-eu-01", "all-eu-1-extra", "eu-2-111-x", "all-eu", "all", "", "ALL-EU-1"];
  const unavailable = ["all-xx-1", "all-eu-4", "all-eu-9", "eu-9-999"];
  for (const key of [...malformed, ...unavailable]) expect(validMarketKey(key, markets, "eu-2-111")).toBe("eu-2-111");
});

test("without a valid default, falls back to the selector's first option", () => {
  expect(validMarketKey("all-eu-01", markets, "us-9-1")).toBe("all-eu-2");
  expect(optionKeys(markets)[0]).toBe("all-eu-2");
});

test("no key is valid when no market produces a selector option", () => {
  expect(validMarketKey("eu-2-111", [], "eu-2-111")).toBeUndefined();
  const unlisted = [market("kr-1-1", 1, "horde", 5), market("eu-2-900", 7, "alliance", 5)];
  expect(marketGroups(unlisted)).toEqual([]);
  expect(validMarketKey("kr-1-1", unlisted, "eu-2-900")).toBeUndefined();
});

test("every key validMarketKey returns is an option in the selector", () => {
  const lists = [markets, markets.slice(2), [markets[3]], [...markets, market("kr-1-1", 1, "horde", 5)], []];
  const keys = [...optionKeys(markets), "all-eu-01", "all-us-1-x", "all-kr-1", "kr-1-1", "eu-9-999", ""];
  for (const list of lists) {
    const options = optionKeys(list);
    for (const key of keys) {
      for (const fallback of ["eu-2-111", "all-us-1", "nope"]) {
        const valid = validMarketKey(key, list, fallback);
        if (valid !== undefined) expect(options).toContain(valid);
      }
    }
  }
});

test("houses resolve only once the market list is known, except a single house that may load early", () => {
  expect(resolveHouses("all-eu-1", undefined)).toBeUndefined();
  expect(resolveHouses("eu-2-111", undefined)).toEqual(["eu-2-111"]);
  expect(resolveHouses("all-eu-1", markets)).toEqual(["eu-2-110", "eu-2-113"]);
  expect(resolveHouses("eu-2-111", markets)).toEqual(["eu-2-111"]);
  expect(resolveHouses("eu-9-999", markets)).toEqual([]);
  expect(resolveHouses("all-eu-01", markets)).toEqual([]);
  expect(resolveHouses("all-eu-1-extra", markets)).toEqual([]);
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
  /** A test format: an object with an `n` field. */
  const named = (raw: unknown) => {
    if (typeof raw !== "object" || raw === null || !("n" in raw)) throw new TypeError("expected n");
    return { n: raw.n };
  };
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

  /** A download held until the test releases it; `requested` settles once fetchJson calls the network. */
  function heldNetwork() {
    calls = 0;
    const requested = Promise.withResolvers<void>();
    const reply = Promise.withResolvers<[string, number]>();
    globalThis.fetch = (async () => {
      calls++;
      requested.resolve();
      const [body, status] = await reply.promise;
      return new Response(body, { status });
    }) as unknown as typeof fetch;
    return { requested: requested.promise, release: (body: string, status = 200) => reply.resolve([body, status]) };
  }

  const realFetch = globalThis.fetch;
  let warn: ReturnType<typeof spyOn>;
  beforeEach(() => (warn = spyOn(console, "warn").mockImplementation(() => {})));
  afterEach(() => {
    globalThis.fetch = realFetch;
    delete (globalThis as { caches?: unknown }).caches;
    warn.mockRestore();
  });

  describe("cache timestamps", () => {
    const NOW = Date.UTC(2026, 11, 13, 12);
    beforeEach(() => setSystemTime(NOW));
    afterEach(() => setSystemTime());

    /** Whether the entry was served; a download replaces it unless `replaces` is false. */
    const fromCache = async (fetchedAt: string | undefined, { replaces = true } = {}) => {
      const entries = fakeCaches();
      const headers: Record<string, string> = fetchedAt === undefined ? {} : { "x-fetched-at": fetchedAt };
      entries.set(URL, new Response('{"n":"cached"}', { headers }));
      network('{"n":"live"}');
      const value = await fetchJson(URL, "prices", named);
      if (value.n === "live") expect(await entries.get(URL)!.json()).toEqual({ n: replaces ? "live" : "cached" });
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

    test("treats a timestamp in the future as a miss, but keeps an entry up to 15 minutes ahead", async () => {
      expect(await fromCache(String(NOW + 1), { replaces: false })).toBe(false);
      expect(await fromCache(String(NOW + 15 * MINUTE), { replaces: false })).toBe(false);
      expect(await fromCache(String(NOW + 15 * MINUTE + 1))).toBe(false);
      expect(await fromCache(String(NOW + 60 * MINUTE))).toBe(false);
    });
  });

  test("downloads without the Cache API, as over plain HTTP on a LAN address", async () => {
    network('{"n":1}');
    expect(await fetchJson(URL, "prices", named)).toEqual({ n: 1 });
  });

  test("serves a fresh cached response without downloading", async () => {
    store(fakeCaches(), '{"n":"cached"}', 14 * MINUTE);
    network('{"n":"live"}');
    expect(await fetchJson(URL, "prices", named)).toEqual({ n: "cached" });
    expect(calls).toBe(0);
  });

  test("downloads again after 15 minutes and caches the new response", async () => {
    const entries = fakeCaches();
    store(entries, '{"n":"old"}', 15 * MINUTE);
    network('{"n":"live"}');
    expect(await fetchJson(URL, "prices", named)).toEqual({ n: "live" });
    expect(await entries.get(URL)!.json()).toEqual({ n: "live" });
  });

  test("does not take an expired response from the browser's own cache, as a restored tab would", async () => {
    const entries = fakeCaches();
    globalThis.fetch = (async (_url: string, init?: RequestInit) =>
      new Response(init?.cache === "no-cache" ? '{"n":"live"}' : '{"n":"expired"}')) as unknown as typeof fetch;
    expect(await fetchJson(URL, "prices", named)).toEqual({ n: "live" });
    expect(await entries.get(URL)!.json()).toEqual({ n: "live" });
  });

  for (const fail of ["open", "match", "put"] as const) {
    test(`falls back to the network when cache ${fail} fails`, async () => {
      fakeCaches(fail);
      network('{"n":1}');
      expect(await fetchJson(URL, "prices", named)).toEqual({ n: 1 });
    });
  }

  test("recovers from an unreadable cached response", async () => {
    const entries = fakeCaches();
    store(entries, "{broken", 0);
    network('{"n":"live"}');
    expect(await fetchJson(URL, "prices", named)).toEqual({ n: "live" });
    expect(await entries.get(URL)!.json()).toEqual({ n: "live" });
  });

  test("reports invalid JSON and does not cache it", async () => {
    const entries = fakeCaches();
    network("<html>maintenance</html>");
    await expect(fetchJson(URL, "prices", named)).rejects.toThrow("prices: invalid JSON");
    expect(entries.has(URL)).toBe(false);
  });

  describe("concurrent calls for one URL", () => {
    const setups: Record<string, () => void> = {
      "the Cache API": () => fakeCaches(),
      "no Cache API": () => {},
      "a failing Cache API": () => fakeCaches("open"),
    };
    for (const [name, setup] of Object.entries(setups)) {
      test(`share one download with ${name}`, async () => {
        setup();
        const net = heldNetwork();
        const first = fetchJson(URL, "prices", named);
        const second = fetchJson(URL, "prices", named);
        await net.requested;
        net.release('{"n":1}');
        const [a, b] = await Promise.all([first, second]);
        expect(calls).toBe(1);
        expect(a).toEqual({ n: 1 });
        expect(b).toBe(a);
      });
    }

    test("a failed shared download rejects both callers, and the next call downloads again", async () => {
      fakeCaches();
      const failures = [
        ["busy", 503, "prices: HTTP 503"],
        ['{"error":"maintenance"}', 200, "prices: unexpected response"],
      ] as const;
      for (const [body, status, error] of failures) {
        const net = heldNetwork();
        const both = [fetchJson(URL, "prices", named), fetchJson(URL, "prices", named)];
        await net.requested;
        net.release(body, status);
        await Promise.all(both.map((p) => expect(p).rejects.toThrow(error)));
        expect(calls).toBe(1);
      }
      network('{"n":2}');
      expect(await fetchJson(URL, "prices", named)).toEqual({ n: 2 });
      expect(calls).toBe(1);
    });
  });

  describe("cache writes", () => {
    const START = Date.UTC(2026, 11, 14, 12);
    afterEach(() => setSystemTime());

    /** Starts a download at START and holds it until the clock reads START + 5 s. */
    async function slowDownload() {
      setSystemTime(START);
      const entries = fakeCaches();
      const net = heldNetwork();
      const pending = fetchJson(URL, "prices", named);
      await net.requested;
      setSystemTime(START + 5000);
      return { entries, pending, release: net.release };
    }

    test("stamp a download with the time its request started", async () => {
      const { entries, pending, release } = await slowDownload();
      release('{"n":1}');
      await pending;
      expect(entries.get(URL)!.headers.get("x-fetched-at")).toBe(String(START));
    });

    test("keep a newer entry that another tab wrote while an older download was running", async () => {
      const { entries, pending, release } = await slowDownload();
      store(entries, '{"n":"newer"}', 4000);
      release('{"n":"older"}');
      expect(await pending).toEqual({ n: "older" });
      expect(await entries.get(URL)!.json()).toEqual({ n: "newer" });
    });

    test("keep a newer entry that has gone stale by the time an older download settles", async () => {
      const { entries, pending, release } = await slowDownload();
      entries.set(URL, new Response('{"n":"newer"}', { headers: { "x-fetched-at": String(START + 1000) } }));
      setSystemTime(START + 15 * MINUTE + 1000);
      release('{"n":"older"}');
      expect(await pending).toEqual({ n: "older" });
      expect(entries.get(URL)!.headers.get("x-fetched-at")).toBe(String(START + 1000));
      expect(await entries.get(URL)!.json()).toEqual({ n: "newer" });
    });

    test("keep a newer entry from a tab whose clock runs ahead of this one", async () => {
      const { entries, pending, release } = await slowDownload();
      entries.set(URL, new Response('{"n":"newer"}', { headers: { "x-fetched-at": String(START + 1000) } }));
      setSystemTime(START + 999);
      release('{"n":"older"}');
      expect(await pending).toEqual({ n: "older" });
      expect(entries.get(URL)!.headers.get("x-fetched-at")).toBe(String(START + 1000));
      expect(await entries.get(URL)!.json()).toEqual({ n: "newer" });
    });

    test("replace an entry stamped more than 15 minutes in the future", async () => {
      const { entries, pending, release } = await slowDownload();
      const farFuture = String(START + 5000 + 15 * MINUTE + 1);
      entries.set(URL, new Response('{"n":"garbage"}', { headers: { "x-fetched-at": farFuture } }));
      release('{"n":"live"}');
      expect(await pending).toEqual({ n: "live" });
      expect(entries.get(URL)!.headers.get("x-fetched-at")).toBe(String(START));
      expect(await entries.get(URL)!.json()).toEqual({ n: "live" });
    });

    test("do not cache a response that expired before its download settled", async () => {
      const { entries, pending, release } = await slowDownload();
      setSystemTime(START + 15 * MINUTE);
      release('{"n":"late"}');
      expect(await pending).toEqual({ n: "late" });
      expect(entries.has(URL)).toBe(false);
    });
  });

  test("reports HTTP errors and does not cache them", async () => {
    const entries = fakeCaches();
    network("busy", 503);
    await expect(fetchJson(URL, "prices", named)).rejects.toThrow("prices: HTTP 503");
    expect(entries.has(URL)).toBe(false);
  });

  describe("tk.gg response shapes", () => {
    const PRICES = `${API}/m/eu-2-111`;
    const valid = { t: 1000, f: ["ask", "vol24", "value24"], items: [{ id: 1, icon: null, o: [500, 4, 1800] }] };
    const prices = () => fetchPrices(["eu-2-111"]);
    const unexpected = "tk.gg prices for eu-2-111: unexpected response";
    const malformed: [string, unknown][] = [
      ["a missing ask column", { ...valid, f: ["vol24", "value24"], items: [{ id: 1, icon: null, o: [4, 1800] }] }],
      ["a short row", { ...valid, items: [{ id: 1, icon: null, o: [500, 4] }] }],
      ["a string value", { ...valid, items: [{ id: 1, icon: null, o: ["500", 4, 1800] }] }],
      ["a duplicate field name", { ...valid, f: [...valid.f, "ask"], items: [{ id: 1, icon: null, o: [500, 4, 1800, null] }] }],
      ["an error body", { error: "maintenance" }],
    ];

    for (const [name, body] of malformed) {
      test(`rejects prices with ${name} and does not cache them`, async () => {
        const entries = fakeCaches();
        network(JSON.stringify(body));
        await expect(prices()).rejects.toThrow(unexpected);
        expect(entries.size).toBe(0);
      });
    }

    test("a retry after an error body downloads again", async () => {
      fakeCaches();
      network('{"error":"maintenance"}');
      await expect(prices()).rejects.toThrow(unexpected);
      network(JSON.stringify(valid));
      expect((await prices()).prices.get(1)).toEqual({ ask: 500, vol24: 4, sold24: 450 });
      expect(calls).toBe(1);
    });

    test("drops a fresh cached body of the wrong shape and downloads it again", async () => {
      const entries = fakeCaches();
      entries.set(PRICES, new Response('{"error":"maintenance"}', { headers: { "x-fetched-at": String(Date.now()) } }));
      network(JSON.stringify(valid));
      expect((await prices()).prices.get(1)).toEqual({ ask: 500, vol24: 4, sold24: 450 });
      expect(calls).toBe(1);
      expect(await entries.get(PRICES)!.json()).toEqual(valid);
    });

    test("cached prices are checked after 2 minutes once a new snapshot is due", async () => {
      const entries = fakeCaches();
      const cached = async (snapshotAge: number, fetchedAgo: number) => {
        const now = Date.now();
        const body = JSON.stringify({ ...valid, t: now - snapshotAge * MINUTE });
        entries.set(PRICES, new Response(body, { headers: { "x-fetched-at": String(now - fetchedAgo * MINUTE) } }));
        network(JSON.stringify(valid));
        await prices();
        return calls === 0;
      };
      expect(await cached(59, 14)).toBe(true);
      expect(await cached(70, 1)).toBe(true);
      expect(await cached(70, 3)).toBe(false);
      expect(await cached(100, 14)).toBe(true);
    });

    describe("all houses", () => {
      const serve = (bodies: Record<string, unknown>) => {
        globalThis.fetch = (async (url: string) => new Response(JSON.stringify(bodies[url]))) as unknown as typeof fetch;
      };
      const listed = { t: 2000, f: ["ask", "vol24", "value24"], items: [{ id: 2589, icon: "linen.jpg", o: [1000, 0, 0] }] };
      // Fields in another order, so the merge must read them by name.
      const soldOut = {
        t: 1500,
        f: ["value24", "ask", "vol24"],
        items: [
          { id: 2589, icon: null, o: [12000, null, 24] },
          { id: 7, icon: null, o: [300, null, 3] },
        ],
      };

      test("keeps the sales of a sold-out house and the ask of a listing house", async () => {
        serve({ [`${API}/m/eu-2-110`]: listed, [`${API}/m/eu-2-113`]: soldOut });
        const book = await fetchPrices(["eu-2-110", "eu-2-113"]);
        expect(book.prices.get(2589)).toEqual({ ask: 1000, vol24: 24, sold24: 500 });
        expect(book.snapshot).toBe(1500);
        expect(book.icons.get(2589)).toBe("linen.jpg");
      });

      test("leaves out an item that no house lists", async () => {
        const alsoSoldOut = { ...listed, items: [{ id: 7, icon: null, o: [null, 1, 100] }] };
        serve({ [`${API}/m/eu-2-110`]: alsoSoldOut, [`${API}/m/eu-2-113`]: soldOut });
        expect((await fetchPrices(["eu-2-110", "eu-2-113"])).prices.has(7)).toBe(false);
      });

      test("a single house leaves out its sold-out items", async () => {
        serve({ [`${API}/m/eu-2-113`]: soldOut });
        expect((await fetchPrices(["eu-2-113"])).prices.size).toBe(0);
      });
    });

    const house = { key: "eu-2-111", region: "eu", grp: 2, faction: "alliance", listings: 1, sold: 1, snapshot: null };

    test("accepts a well-formed market list", async () => {
      network(JSON.stringify({ houses: [house, { ...house, key: "eu-2-110", listings: 0 }] }));
      expect(await fetchMarkets()).toEqual([house as Market]);
    });

    const badLists: unknown[] = [
      { error: "maintenance" },
      { houses: "none" },
      { houses: [{ ...house, grp: "2" }] },
      { houses: [{ ...house, faction: "pirate" }] },
      { houses: [{ ...house, faction: "toString" }] },
      { houses: [{ ...house, key: undefined }] },
      { houses: [{ ...house, listings: "1" }] },
    ];
    test("rejects a malformed market list", async () => {
      for (const body of badLists) {
        network(JSON.stringify(body));
        await expect(fetchMarkets()).rejects.toThrow("tk.gg markets: unexpected response");
      }
    });
  });
});
