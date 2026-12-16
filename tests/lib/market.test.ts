import { afterEach, beforeEach, expect, test } from "bun:test";
import type { LiveHandlers } from "../../src/lib/live";
import { MarketPrices } from "../../src/lib/market.svelte";
import type { Market } from "../../src/lib/prices";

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

const MINUTE = 60_000;
const STALE = 15 * MINUTE;

/** A clock the test sets by hand. `every` keeps the tick so the test can run it. */
function clock(start = 0) {
  const c = {
    at: start,
    ticks: [] as (() => void)[],
    stopped: 0,
    now: () => c.at,
    every: (tick: () => void, ms: number) => {
      expect(ms).toBe(MINUTE);
      c.ticks.push(tick);
      return () => void c.stopped++;
    },
  };
  return c;
}

/** tk.gg's live connection, with the test sending the messages. */
function live() {
  const l = {
    opens: 0,
    ended: 0,
    handlers: undefined as LiveHandlers | undefined,
    connect: (handlers: LiveHandlers) => {
      l.opens++;
      l.handlers = handlers;
      return () => void l.ended++;
    },
    announce: (key: string, t: number) => l.handlers?.snapshot({ key, t }),
  };
  return l;
}

class Tab extends EventTarget {
  visibilityState: DocumentVisibilityState = "visible";
  show(state: DocumentVisibilityState) {
    this.visibilityState = state;
    this.dispatchEvent(new Event("visibilitychange"));
  }
  return() {
    this.show("hidden");
    this.show("visible");
  }
}

async function loadedAtStart(c: ReturnType<typeof clock>, l = live()) {
  const m = new MarketPrices(c, l.connect);
  await withMarkets(m);
  const load = m.load("eu-2-111");
  (await net.next("/m/eu-2-111")).answer(overview(111));
  await load;
  return m;
}

test("returning to the tab reloads the prices once, and only when they are 15 minutes old", async () => {
  const c = clock();
  const m = await loadedAtStart(c);
  const tab = new Tab();
  const stop = m.listen(tab);

  c.at = STALE - 1;
  tab.return();
  expect(m.now).toBe(STALE - 1);
  expect(m.pending).toBeUndefined();

  c.at = STALE;
  tab.return();
  tab.return();
  tab.show("visible");
  expect(m.pending).toBe("eu-2-111");
  expect(m.loaded?.book.snapshot).toBe(111);
  const refresh = m.refreshStale();
  (await net.next("/m/eu-2-111")).answer(overview(222));
  await refresh;
  expect(net.requests("/m/eu-2-111")).toBe(2);
  expect(m.loaded).toMatchObject({ key: "eu-2-111", loadedAt: STALE });
  expect(m.loaded?.book.snapshot).toBe(222);
  expect(m.pending).toBeUndefined();

  stop();
  c.at = 3 * STALE;
  tab.return();
  expect(m.pending).toBeUndefined();
  expect(net.requests("/m/eu-2-111")).toBe(2);
});

test("a failed reload on return keeps the old prices and shows the error", async () => {
  const c = clock();
  const m = await loadedAtStart(c);
  const tab = new Tab();
  m.listen(tab);

  c.at = 20 * MINUTE;
  tab.return();
  const refresh = m.refreshStale();
  (await net.next("/m/eu-2-111")).answer("busy", 503);
  await refresh;
  expect(m.loaded).toMatchObject({ key: "eu-2-111", loadedAt: 0 });
  expect(m.loaded?.book.snapshot).toBe(111);
  expect(m.error).toEqual({ key: "eu-2-111", message: "tk.gg prices for eu-2-111: HTTP 503" });
  expect(m.pending).toBeUndefined();
});

test("a tab that stays visible reloads the prices once they are 15 minutes old, a hidden one does not", async () => {
  const c = clock();
  const m = await loadedAtStart(c);
  const tab = new Tab();
  m.listen(tab);
  const [tick] = c.ticks;

  c.at = STALE - MINUTE;
  tick();
  expect(m.pending).toBeUndefined();

  tab.show("hidden");
  c.at = STALE;
  tick();
  expect(m.now).toBe(STALE);
  expect(m.pending).toBeUndefined();

  tab.visibilityState = "visible";
  tick();
  expect(m.pending).toBe("eu-2-111");
  const refresh = m.refreshStale();
  (await net.next("/m/eu-2-111")).answer(overview(222));
  await refresh;
  expect(m.loaded).toMatchObject({ key: "eu-2-111", loadedAt: STALE });
  expect(m.loaded?.book.snapshot).toBe(222);
  expect(net.requests("/m/eu-2-111")).toBe(2);
});

test("a failed timed reload waits 15 minutes for the next one, unless the tab is returned to", async () => {
  const c = clock();
  const m = await loadedAtStart(c);
  const tab = new Tab();
  m.listen(tab);
  const [tick] = c.ticks;
  const fail = async () => {
    expect(m.pending).toBe("eu-2-111");
    const refresh = m.refreshStale();
    (await net.next("/m/eu-2-111")).answer("busy", 503);
    await refresh;
    expect(m.error?.key).toBe("eu-2-111");
  };

  c.at = STALE;
  tick();
  await fail();

  c.at = 2 * STALE - MINUTE;
  tick();
  expect(m.pending).toBeUndefined();
  expect(m.error?.key).toBe("eu-2-111");

  c.at = 2 * STALE;
  tick();
  await fail();

  c.at = 2 * STALE + MINUTE;
  tab.return();
  await fail();
  expect(net.requests("/m/eu-2-111")).toBe(4);
});

test("a new snapshot of the market on screen loads at once, others and repeats do not", async () => {
  const l = live();
  const m = await loadedAtStart(clock(), l);
  m.listen(new Tab());

  l.announce("eu-2-110", 500);
  l.announce("eu-2-111", 111);
  expect(m.pending).toBeUndefined();

  l.announce("eu-2-111", 500);
  expect(m.pending).toBe("eu-2-111");
  const refresh = m.refreshStale();
  (await net.next("/m/eu-2-111?v=500")).answer(overview(500));
  await refresh;
  expect(m.loaded?.book.snapshot).toBe(500);

  l.announce("eu-2-111", 500);
  expect(m.pending).toBeUndefined();
});

test("a hidden tab loads a new snapshot when it is returned to", async () => {
  const l = live();
  const m = await loadedAtStart(clock(), l);
  const tab = new Tab();
  m.listen(tab);
  tab.show("hidden");
  l.announce("eu-2-111", 500);
  expect(m.pending).toBeUndefined();
  tab.show("visible");
  const refresh = m.refreshStale();
  (await net.next("/m/eu-2-111?v=500")).answer(overview(500));
  await refresh;
  expect(m.loaded?.book.snapshot).toBe(500);
});

test("a snapshot that comes out while another loads is picked up on the next tick", async () => {
  const c = clock();
  const l = live();
  const m = await loadedAtStart(c, l);
  m.listen(new Tab());
  l.announce("eu-2-111", 500);
  const refresh = m.refreshStale();
  const first = await net.next("?v=500");
  l.announce("eu-2-111", 600);
  first.answer(overview(500));
  await refresh;
  c.ticks[0]();
  const second = m.refreshStale();
  (await net.next("?v=600")).answer(overview(600));
  await second;
  expect(m.loaded?.book.snapshot).toBe(600);
});

test("a new snapshot that fails or comes back old is not asked for again every minute", async () => {
  for (const [body, status] of [["busy", 503], [overview(111), 200]] as const) {
    net = network();
    const c = clock();
    const l = live();
    const m = await loadedAtStart(c, l);
    m.listen(new Tab());
    l.announce("eu-2-111", 500);
    const refresh = m.refreshStale();
    (await net.next("?v=500")).answer(body, status);
    await refresh;
    for (c.at = MINUTE; c.at < STALE; c.at += MINUTE) c.ticks[0]();
    expect(m.pending).toBeUndefined();
    expect(net.requests("?v=500")).toBe(1);
  }
});

test("prices loaded before the market list are loaded again when the list names a newer snapshot", async () => {
  const m = new MarketPrices(clock(), live().connect);
  const early = m.load("eu-2-111");
  (await net.next("/m/eu-2-111")).answer(overview(111));
  await early;
  const list = m.loadMarkets();
  (await net.next("/markets")).answer({ houses: [{ ...house("eu-2-111", 2), snapshot: 500 }] });
  await list;
  const refresh = m.refreshStale();
  (await net.next("/m/eu-2-111?v=500")).answer(overview(500));
  await refresh;
  expect(m.loaded?.book.snapshot).toBe(500);
});

test("houses of one market are each compared with their own snapshot", async () => {
  const l = live();
  const m = new MarketPrices(clock(), l.connect);
  await withMarkets(m);
  const load = m.load("all-eu-1");
  (await net.next("/m/eu-2-110")).answer(overview(110));
  (await net.next("/m/eu-2-113")).answer(overview(113));
  await load;
  m.listen(new Tab());
  l.announce("eu-2-113", 113);
  expect(m.pending).toBeUndefined();
  l.announce("eu-2-110", 112);
  const refresh = m.refreshStale();
  (await net.next("/m/eu-2-110?v=112")).answer(overview(112));
  (await net.next("/m/eu-2-113?v=113")).answer(overview(113));
  await refresh;
  expect(m.loaded?.book.snapshots).toEqual([112, 113]);
});

test("a lost connection opens again on the next visible tick and looks for missed snapshots", async () => {
  const c = clock();
  const l = live();
  const m = await loadedAtStart(c, l);
  const tab = new Tab();
  const stop = m.listen(tab);
  l.handlers?.opened();
  expect(l.opens).toBe(1);
  expect(net.requests("/markets")).toBe(1);

  l.handlers?.closed();
  tab.show("hidden");
  c.at = MINUTE;
  c.ticks[0]();
  expect(l.opens).toBe(1);
  tab.show("visible");
  c.ticks[0]();
  expect(l.opens).toBe(2);

  l.handlers?.opened();
  (await net.next("/markets")).answer({ houses: [{ ...house("eu-2-111", 2), snapshot: 500 }] });
  (await net.next("/m/eu-2-111?v=500")).answer(overview(500));
  await m.refreshStale();
  expect(m.loaded?.book.snapshot).toBe(500);

  stop();
  expect(l.ended).toBe(1);
});

test("a refresh for a market switched away from does not block a refresh of the market selected again", async () => {
  const c = clock();
  const m = new MarketPrices(c, live().connect);
  await withMarkets(m);
  let load = m.load("eu-2-110");
  (await net.next("/m/eu-2-110")).answer(overview(110));
  await load;
  const tab = new Tab();
  m.listen(tab);

  c.at = STALE;
  load = m.load("eu-2-113");
  (await net.next("/m/eu-2-113")).answer("busy", 503);
  await load;
  tab.return();
  expect(m.pending).toBe("eu-2-113");
  const staleRetry = await net.next("/m/eu-2-113");

  await m.load("eu-2-110");
  expect(m.pending).toBeUndefined();
  tab.return();
  tab.return();
  expect(m.pending).toBe("eu-2-110");
  const refresh = m.refreshStale();
  staleRetry.answer(overview(113));
  (await net.next("/m/eu-2-110")).answer(overview(220));
  await refresh;
  expect(m.loaded).toMatchObject({ key: "eu-2-110", loadedAt: STALE });
  expect(m.loaded?.book.snapshot).toBe(220);
  expect(net.requests("/m/eu-2-110")).toBe(2);
  expect(net.requests("/m/eu-2-113")).toBe(2);
});

test("a failed refresh while the market list is down shows both failures", async () => {
  const c = clock();
  const m = new MarketPrices(c, live().connect);
  const early = m.load("eu-2-111");
  (await net.next("/m/eu-2-111")).answer(overview(111));
  await early;
  const list = m.loadMarkets();
  (await net.next("/markets")).answer("down", 500);
  await list;
  expect(m.notices).toEqual(["list"]);
  const tab = new Tab();
  m.listen(tab);

  c.at = STALE;
  tab.return();
  const refresh = m.refreshStale();
  (await net.next("/m/eu-2-111")).answer("busy", 503);
  await refresh;
  expect(m.loaded?.book.snapshot).toBe(111);
  expect(m.error).toEqual({ key: "eu-2-111", message: "tk.gg prices for eu-2-111: HTTP 503" });
  expect(m.notices).toEqual(["list", "prices"]);
});

test("the clock ticks once a minute until the listener is removed", () => {
  const c = clock(5);
  const m = new MarketPrices(c, live().connect);
  expect(m.now).toBe(5);
  const stop = m.listen(new Tab());
  expect(c.ticks).toHaveLength(1);
  c.at = MINUTE;
  c.ticks[0]();
  expect(m.now).toBe(MINUTE);
  stop();
  expect(c.stopped).toBe(1);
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
