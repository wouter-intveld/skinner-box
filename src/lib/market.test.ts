import { afterEach, beforeEach, expect, test } from "bun:test";
import { MarketPrices } from "./market.svelte";
import type { Market } from "./prices";

interface Call {
  url: string;
  taken: boolean;
  answer: (body: unknown, status?: number) => void;
}

/**
 * Holds every fetch until the test answers it, so the order of responses is under the test's control.
 * `next` waits for the request to be made, since a price fetch first checks the cache asynchronously.
 */
function network() {
  const calls: Call[] = [];
  const waiting: { suffix: string; take: (call: Call) => void }[] = [];
  globalThis.fetch = ((url: string) =>
    new Promise<Response>((resolve) => {
      const call: Call = {
        url: String(url),
        taken: false,
        answer: (body, status = 200) => resolve(new Response(JSON.stringify(body), { status })),
      };
      calls.push(call);
      const waiter = waiting.findIndex((w) => call.url.endsWith(w.suffix));
      if (waiter >= 0) {
        call.taken = true;
        waiting.splice(waiter, 1)[0].take(call);
      }
    })) as unknown as typeof fetch;
  const next = (suffix: string) =>
    new Promise<Call>((take) => {
      const call = calls.find((c) => !c.taken && c.url.endsWith(suffix));
      if (!call) return waiting.push({ suffix, take });
      call.taken = true;
      take(call);
    });
  return { calls, next, requests: (suffix: string) => calls.filter((c) => c.url.endsWith(suffix)).length };
}

const house = (key: string, grp: number): Market => ({
  key,
  region: key.slice(0, 2),
  grp,
  faction: "alliance",
  listings: 1,
  sold: 1,
  snapshot: 0,
});
const MARKETS = { houses: [house("eu-2-110", 1), house("eu-2-113", 1), house("eu-2-111", 2)] };
const overview = (snapshot: number) => ({ t: snapshot, f: ["ask", "vol24", "value24"], items: [{ id: 1, icon: null, o: [100, 1, 100] }] });

let net: ReturnType<typeof network>;
const realFetch = globalThis.fetch;
beforeEach(() => (net = network()));
afterEach(() => (globalThis.fetch = realFetch));

async function withMarkets(m: MarketPrices) {
  const list = m.loadMarkets();
  (await net.next("/markets")).answer(MARKETS);
  await list;
}

test("a failed retry replaces an empty list, and a later retry recovers", async () => {
  const m = new MarketPrices();
  let list = m.loadMarkets();
  expect(m.retrying).toBe(false);
  (await net.next("/markets")).answer({ houses: [] });
  await list;
  expect(m.list).toEqual({ status: "ready", markets: [] });

  list = m.loadMarkets();
  expect(m.retrying).toBe(true);
  expect(m.markets).toEqual([]);
  (await net.next("/markets")).answer("busy", 503);
  await list;
  expect(m.list).toEqual({ status: "failed", message: "tk.gg markets: HTTP 503" });
  expect(m.markets).toBeUndefined();
  expect(m.retrying).toBe(false);

  list = m.loadMarkets();
  (await net.next("/markets")).answer(MARKETS);
  await list;
  expect(m.markets?.map((h) => h.key)).toEqual(["eu-2-110", "eu-2-113", "eu-2-111"]);
});

test("a failed list followed by an empty one shows that no houses are listed", async () => {
  const m = new MarketPrices();
  let list = m.loadMarkets();
  (await net.next("/markets")).answer("down", 500);
  await list;
  list = m.loadMarkets();
  (await net.next("/markets")).answer({ houses: [] });
  await list;
  expect(m.list).toEqual({ status: "ready", markets: [] });
});

test("a list with only unsupported regions or rulesets has no markets, like an empty one", async () => {
  const m = new MarketPrices();
  expect(m.noMarkets).toBe(false);
  let list = m.loadMarkets();
  (await net.next("/markets")).answer({ houses: [house("kr-2-1", 2), house("eu-2-900", 9)] });
  await list;
  expect(m.markets).toHaveLength(2);
  expect(m.noMarkets).toBe(true);

  list = m.loadMarkets();
  (await net.next("/markets")).answer({ houses: [] });
  await list;
  expect(m.noMarkets).toBe(true);

  list = m.loadMarkets();
  (await net.next("/markets")).answer(MARKETS);
  await list;
  expect(m.noMarkets).toBe(false);
});

test("an older market list response arriving last is ignored", async () => {
  const m = new MarketPrices();
  const older = m.loadMarkets();
  const newer = m.loadMarkets();
  net.calls[1].answer(MARKETS);
  await newer;
  net.calls[0].answer({ houses: [] });
  expect(await older).toBeUndefined();
  expect(m.markets).toHaveLength(3);
});

test("a late response for a market switched away from is dropped", async () => {
  const m = new MarketPrices();
  await withMarkets(m);
  const slow = m.load("eu-2-110");
  const fast = m.load("eu-2-113");
  (await net.next("/m/eu-2-113")).answer(overview(113));
  await fast;
  (await net.next("/m/eu-2-110")).answer(overview(110));
  await slow;
  expect(m.loaded?.key).toBe("eu-2-113");
  expect(m.loaded?.book.snapshot).toBe(113);
  expect(m.pending).toBeUndefined();
});

test("a failed switch keeps the shown market until an explicit retry loads the new one", async () => {
  const m = new MarketPrices();
  await withMarkets(m);
  let load = m.load("eu-2-111");
  (await net.next("/m/eu-2-111")).answer(overview(111));
  await load;

  load = m.load("eu-2-110");
  (await net.next("/m/eu-2-110")).answer("busy", 503);
  await load;
  expect(m.error?.key).toBe("eu-2-110");
  expect(m.loaded?.key).toBe("eu-2-111");

  await m.load("eu-2-110");
  expect(net.requests("/m/eu-2-110")).toBe(1);

  load = m.load("eu-2-110", { retry: true });
  expect(m.error).toBeUndefined();
  (await net.next("/m/eu-2-110")).answer(overview(110));
  await load;
  expect(m.loaded?.key).toBe("eu-2-110");
});

test("asking again for the same houses, or for the prices on screen, fetches nothing", async () => {
  const m = new MarketPrices();
  const early = m.load("eu-2-111");
  m.load("eu-2-111");
  (await net.next("/m/eu-2-111")).answer(overview(111));
  await early;
  await withMarkets(m);
  await m.load("eu-2-111");
  expect(net.requests("/m/eu-2-111")).toBe(1);

  const other = m.load("eu-2-110");
  await m.load("eu-2-111");
  expect(m.pending).toBeUndefined();
  (await net.next("/m/eu-2-110")).answer(overview(110));
  await other;
  expect(m.loaded?.key).toBe("eu-2-111");
  expect(net.requests("/m/eu-2-111")).toBe(1);
});

test("an all-houses selection waits for the market list, then loads every house", async () => {
  const m = new MarketPrices();
  await m.load("all-eu-1");
  expect(m.pending).toBe("all-eu-1");
  expect(net.calls).toHaveLength(0);

  await withMarkets(m);
  const load = m.load("all-eu-1");
  (await net.next("/m/eu-2-110")).answer(overview(110));
  (await net.next("/m/eu-2-113")).answer(overview(113));
  await load;
  expect(m.loaded).toMatchObject({ key: "all-eu-1", houses: ["eu-2-110", "eu-2-113"] });
});

test("prices loaded early survive a failed or empty market list without another request", async () => {
  const m = new MarketPrices();
  const early = m.load("eu-2-111");
  (await net.next("/m/eu-2-111")).answer(overview(111));
  await early;

  let list = m.loadMarkets();
  (await net.next("/markets")).answer("down", 500);
  await list;
  await m.load("eu-2-111");
  expect(m.loaded?.key).toBe("eu-2-111");

  list = m.loadMarkets();
  (await net.next("/markets")).answer({ houses: [] });
  await list;
  await m.load("eu-2-111");
  expect(m.pending).toBeUndefined();
  expect(net.requests("/m/eu-2-111")).toBe(1);
});
