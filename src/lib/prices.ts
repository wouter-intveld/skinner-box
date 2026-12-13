import type { MarketPrice } from "./scoring";

const API = "https://auctionhouse.tk.gg/api";
const CACHE_NAME = "tk-prices";
const CACHE_MS = 15 * 60 * 1000;
const FETCHED_AT = "x-fetched-at";

export const RULESETS: Record<number, string> = { 1: "PvP", 2: "Normal", 3: "Hardcore", 4: "Roleplay", 5: "RP-PvP" };

export interface Market {
  key: string;
  region: string;
  grp: number;
  faction: "alliance" | "horde" | "neutral";
  listings: number | null;
  snapshot: number | null;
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

export async function fetchPrices(key: string): Promise<PriceBook> {
  return toPriceBook(await fetchOverview(key));
}

async function fetchOverview(key: string): Promise<Overview> {
  const url = `${API}/m/${key}`;
  const cache = await caches.open(CACHE_NAME);
  const hit = await cache.match(url);
  if (hit && Date.now() - Number(hit.headers.get(FETCHED_AT)) < CACHE_MS) return hit.json();

  const res = await fetch(url);
  if (!res.ok) throw new Error(`tk.gg prices for ${key}: HTTP ${res.status}`);
  const body = await res.text();
  await cache.put(url, new Response(body, { headers: { "content-type": "application/json", [FETCHED_AT]: String(Date.now()) } }));
  return JSON.parse(body);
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
