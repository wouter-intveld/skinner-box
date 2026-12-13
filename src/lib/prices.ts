import type { MarketPrice } from "./scoring";

const API = "https://auctionhouse.tk.gg/api";
const CACHE_MS = 15 * 60 * 1000;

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

interface Overview {
  t: number | null;
  f: string[];
  items: { id: number; icon: string | null; o: (number | null)[] }[];
}

interface Cached {
  at: number;
  snapshot: number;
  rows: [id: number, ask: number, sold24: number, vol24: number, icon: string | null][];
}

export async function fetchMarkets(): Promise<Market[]> {
  const res = await fetch(`${API}/markets`);
  if (!res.ok) throw new Error(`tk.gg markets: HTTP ${res.status}`);
  const body: { houses: Market[] } = await res.json();
  return body.houses.filter((h) => h.listings);
}

export async function fetchPrices(key: string): Promise<PriceBook> {
  const cacheKey = `prices:v2:${key}`;
  const hit = localStorage.getItem(cacheKey);
  let cached: Cached | undefined = hit ? JSON.parse(hit) : undefined;
  if (!cached || Date.now() - cached.at > CACHE_MS) {
    const res = await fetch(`${API}/m/${key}`);
    if (!res.ok) throw new Error(`tk.gg prices for ${key}: HTTP ${res.status}`);
    const body: Overview = await res.json();
    const at = Object.fromEntries(body.f.map((name, i) => [name, i]));
    cached = {
      at: Date.now(),
      snapshot: body.t ?? 0,
      rows: body.items
        .filter((it) => it.o[at.ask] !== null)
        .map((it) => {
          const vol24 = it.o[at.vol24] ?? 0;
          const sold24 = vol24 > 0 ? Math.round((it.o[at.value24] ?? 0) / vol24) : 0;
          return [it.id, it.o[at.ask]!, sold24, vol24, it.icon];
        }),
    };
    localStorage.setItem(cacheKey, JSON.stringify(cached));
  }
  return {
    snapshot: cached.snapshot,
    prices: new Map(cached.rows.map(([id, ask, sold24, vol24]) => [id, { ask, sold24, vol24 }])),
    icons: new Map(cached.rows.filter((r) => r[4]).map(([id, , , , icon]) => [id, icon!])),
  };
}
