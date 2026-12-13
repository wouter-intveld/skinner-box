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

/** The tk.gg market keys behind a selector key: one house, or every house of a Forever world. */
export function houseKeys(key: string, markets: Market[]): string[] {
  if (!isAllHouses(key)) return [key];
  const [, region, grp] = key.split("-");
  return markets.filter((m) => m.region === region && m.grp === Number(grp)).map((m) => m.key);
}

export function marketGroups(markets: Market[]): MarketGroup[] {
  const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
  const option = (key: string, region: string, ruleset: number, house: string, sold: number) => ({
    key,
    label: `${region.toUpperCase()} ${RULESETS[ruleset]}${INFERRED_RULESETS.has(ruleset) ? " (inferred)" : ""} · ${house} · ${compact.format(sold)} sold/24h`,
  });
  return Object.entries(REGIONS).flatMap(([region, label]) => {
    const inRegion = markets.filter((m) => m.region === region);
    if (inRegion.length === 0) return [];
    const options = RULESET_ORDER.flatMap((grp) => {
      const houses = inRegion.filter((m) => m.grp === grp);
      if (houses.length === 0) return [];
      const sold = (m: Market) => m.sold ?? 0;
      return [
        option(`${ALL_HOUSES}-${region}-${grp}`, region, grp, "All houses", houses.reduce((sum, m) => sum + sold(m), 0)),
        ...houses.map((m) => option(m.key, region, grp, FACTIONS[m.faction], sold(m))),
      ];
    });
    return [{ label: `${label} · WoW Forever`, options }];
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

/** Fetches a tk.gg response, kept for 15 minutes in the Cache API where the browser offers it. */
export async function fetchJson<T>(url: string, what: string): Promise<T> {
  if (!("caches" in globalThis)) return (await download(url, what)).json();
  const cache = await caches.open(CACHE_NAME);
  const hit = await cache.match(url);
  if (hit && Date.now() - Number(hit.headers.get(FETCHED_AT)) < CACHE_MS) return hit.json();

  const body = await (await download(url, what)).text();
  await cache.put(url, new Response(body, { headers: { "content-type": "application/json", [FETCHED_AT]: String(Date.now()) } }));
  return JSON.parse(body);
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
