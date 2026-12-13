import type { MarketPrice } from "./scoring";

export const API = "https://auctionhouse.tk.gg/api";
const CACHE_NAME = "tk-prices";
const CACHE_MS = 15 * 60 * 1000;
const FETCHED_AT = "x-fetched-at";

export const RULESETS: Record<number, string> = { 1: "PvP", 2: "Normal", 3: "Hardcore", 4: "Roleplay", 5: "RP-PvP" };
const RULESET_ORDER = [2, 1, 4, 5, 3];
const INFERRED_RULESETS = new Set([4, 5]);
const REGIONS: Record<string, string> = { eu: "Europe", us: "Americas & Oceania" };
const FACTIONS: Record<Market["faction"], string> = { alliance: "Alliance", horde: "Horde", neutral: "Blackwater" };
const ALL_HOUSES = "all";

export interface Market {
  key: string;
  region: string;
  grp: number;
  faction: "alliance" | "horde" | "neutral";
  listings: number | null;
  sold: number | null;
  snapshot: number | null;
}

export interface MarketGroup {
  label: string;
  options: { key: string; label: string }[];
}

export interface PriceBook {
  snapshot: number;
  prices: Map<number, MarketPrice>;
  icons: Map<number, string>;
}

export interface Overview {
  t: number | null;
  f: string[];
  items: { id: number; icon: string | null; o: (number | null)[] }[];
}

export async function fetchMarkets(): Promise<Market[]> {
  const res = await fetch(`${API}/markets`);
  if (!res.ok) throw new Error(`tk.gg markets: HTTP ${res.status}`);
  const body: { houses: Market[] } = await res.json();
  return body.houses.filter((h) => h.listings);
}

export const isAllHouses = (key: string) => key.startsWith(`${ALL_HOUSES}-`);

/** A selector option: every house of one ruleset in a region, or a single house. */
interface MarketOption {
  key: string;
  region: string;
  grp: number;
  houses: Market[];
  house?: Market;
}

/** The selector's options in display order. Every valid market key is one of these. */
function marketOptions(markets: Market[]): MarketOption[] {
  return Object.keys(REGIONS).flatMap((region) =>
    RULESET_ORDER.flatMap((grp) => {
      const houses = markets.filter((m) => m.region === region && m.grp === grp);
      if (houses.length === 0) return [];
      return [
        { key: `${ALL_HOUSES}-${region}-${grp}`, region, grp, houses },
        ...houses.map((house) => ({ key: house.key, region, grp, houses: [house], house })),
      ];
    }),
  );
}

/**
 * The houses behind a selector key, or undefined while the market list is still loading.
 * Before the list arrives a single house is taken on trust, so its prices can load early.
 */
export function resolveHouses(key: string, markets: Market[] | undefined): string[] | undefined {
  if (!markets) return isAllHouses(key) ? undefined : [key];
  return marketOptions(markets).find((o) => o.key === key)?.houses.map((m) => m.key) ?? [];
}

/** The key when it is a selector option, else the fallback, else the first option; undefined without options. */
export function validMarketKey(key: string, markets: Market[], fallback: string): string | undefined {
  const keys = marketOptions(markets).map((o) => o.key);
  if (keys.includes(key)) return key;
  if (keys.includes(fallback)) return fallback;
  return keys[0];
}

export function marketGroups(markets: Market[]): MarketGroup[] {
  const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
  const label = ({ region, grp, houses, house }: MarketOption) => {
    const sold = houses.reduce((sum, m) => sum + (m.sold ?? 0), 0);
    const ruleset = `${RULESETS[grp]}${INFERRED_RULESETS.has(grp) ? " (inferred)" : ""}`;
    return `${region.toUpperCase()} ${ruleset} · ${house ? FACTIONS[house.faction] : "All houses"} · ${compact.format(sold)} sold/24h`;
  };
  const options = marketOptions(markets);
  return Object.entries(REGIONS).flatMap(([region, name]) => {
    const inRegion = options.filter((o) => o.region === region);
    if (inRegion.length === 0) return [];
    return [{ label: `${name} · WoW Forever`, options: inRegion.map((o) => ({ key: o.key, label: label(o) })) }];
  });
}

export async function fetchPrices(keys: string[]): Promise<PriceBook> {
  const overviews = await Promise.all(keys.map((key) => fetchJson<Overview>(`${API}/m/${key}`, `tk.gg prices for ${key}`)));
  return mergePriceBooks(overviews.map(toPriceBook));
}

// Houses of one world compete for the same buyers, so volumes add up, the
// average sale price is weighted by volume and the cheapest listing sets the ask.
export function mergePriceBooks(books: PriceBook[]): PriceBook {
  if (books.length === 1) return books[0];
  const totals = new Map<number, { ask: number; vol24: number; value24: number }>();
  for (const book of books) {
    for (const [id, p] of book.prices) {
      const t = totals.get(id) ?? { ask: Infinity, vol24: 0, value24: 0 };
      t.ask = Math.min(t.ask, p.ask);
      t.vol24 += p.vol24;
      t.value24 += p.sold24 * p.vol24;
      totals.set(id, t);
    }
  }
  const prices = new Map<number, MarketPrice>();
  for (const [id, t] of totals) {
    prices.set(id, { ask: t.ask, vol24: t.vol24, sold24: t.vol24 > 0 ? Math.round(t.value24 / t.vol24) : 0 });
  }
  return {
    snapshot: Math.min(...books.map((b) => b.snapshot)),
    prices,
    icons: new Map(books.flatMap((b) => [...b.icons])),
  };
}

/**
 * Fetches a tk.gg response, kept for 15 minutes in the Cache API where the browser offers it.
 * The cache only saves requests: when it fails, the response comes from the network.
 */
export async function fetchJson<T>(url: string, what: string): Promise<T> {
  const cache = await openCache();
  if (cache) {
    const hit = await cachedJson<T>(cache, url);
    if (hit !== undefined) return hit;
  }

  const body = await (await download(url, what)).text();
  let value: T;
  try {
    value = JSON.parse(body);
  } catch {
    throw new Error(`${what}: invalid JSON`);
  }
  if (cache) {
    const headers = { "content-type": "application/json", [FETCHED_AT]: String(Date.now()) };
    await cache.put(url, new Response(body, { headers })).catch((e) => console.warn(`Could not cache ${url}`, e));
  }
  return value;
}

async function openCache(): Promise<Cache | undefined> {
  if (!("caches" in globalThis)) return undefined;
  try {
    return await caches.open(CACHE_NAME);
  } catch (e) {
    console.warn("Cache API unavailable", e);
    return undefined;
  }
}

/** Only a well-formed fetch time in the past and under 15 minutes old counts; anything else is a miss. */
function isFresh(fetchedAt: string | null, now: number): boolean {
  if (!fetchedAt || !/^\d+$/.test(fetchedAt)) return false;
  const at = Number(fetchedAt);
  return Number.isSafeInteger(at) && at <= now && now - at < CACHE_MS;
}

/** A fresh cached body, or undefined to fetch it again. Unreadable entries are dropped. */
async function cachedJson<T>(cache: Cache, url: string): Promise<T | undefined> {
  try {
    const hit = await cache.match(url);
    if (!hit || !isFresh(hit.headers.get(FETCHED_AT), Date.now())) return undefined;
    return await hit.json();
  } catch (e) {
    console.warn(`Ignoring cached ${url}`, e);
    await cache.delete(url).catch(() => undefined);
    return undefined;
  }
}

async function download(url: string, what: string): Promise<Response> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${what}: HTTP ${res.status}`);
  return res;
}

export function toPriceBook(overview: Overview): PriceBook {
  const at = Object.fromEntries(overview.f.map((name, i) => [name, i]));
  const prices = new Map<number, MarketPrice>();
  const icons = new Map<number, string>();
  for (const { id, icon, o } of overview.items) {
    if (icon) icons.set(id, icon);
    const ask = o[at.ask];
    if (ask === null) continue;
    const vol24 = o[at.vol24] ?? 0;
    prices.set(id, { ask, vol24, sold24: vol24 > 0 ? Math.round((o[at.value24] ?? 0) / vol24) : 0 });
  }
  return { snapshot: overview.t ?? 0, prices, icons };
}
