import type { MarketPrice } from "./scoring";
import { cell, fieldNames, finite, list, record, row, shapeError, text } from "./shape";
import type { TsmRegion } from "./tsm";

export const API = "https://auctionhouse.tk.gg/api";
const CACHE_NAME = "tk-prices";
const FETCHED_AT = "x-fetched-at";
const MINUTE = 60_000;
/** How long a tk.gg response counts as fresh in the cache. tk.gg asks for at most one poll per market per hour. */
const CACHE_MS = 60 * MINUTE;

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
  /** The oldest of `snapshots`. */
  snapshot: number;
  /** The snapshot time of each house, in the order the houses were given. */
  snapshots: number[];
  prices: Map<number, MarketPrice>;
  icons: Map<number, string>;
}

export interface Overview {
  t: number | null;
  f: string[];
  items: { id: number; icon: string | null; o: (number | null)[] }[];
}

/** Turns a decoded JSON body into its format, or throws when the body has another shape. */
export type Parse<T> = (raw: unknown) => T;

const isFaction = (value: string): value is Market["faction"] => Object.hasOwn(FACTIONS, value);

export function parseMarkets(raw: unknown): Market[] {
  return list(record(raw).houses).map((value) => {
    const house = record(value);
    const faction = text(house.faction);
    if (!isFaction(faction)) throw shapeError("a faction", faction);
    return {
      key: text(house.key),
      region: text(house.region),
      grp: finite(house.grp),
      faction,
      listings: cell(house.listings),
      sold: cell(house.sold),
      snapshot: cell(house.snapshot),
    };
  });
}

export function parseOverview(raw: unknown): Overview {
  const body = record(raw);
  const f = fieldNames(body.f, ["ask", "vol24", "value24"]);
  const items = list(body.items).map((value) => {
    const item = record(value);
    return { id: finite(item.id), icon: item.icon === null ? null : text(item.icon), o: row(item.o, f.length) };
  });
  return { t: cell(body.t), f, items };
}

export async function fetchMarkets(): Promise<Market[]> {
  const what = "tk.gg markets";
  const houses = decode(await (await download(`${API}/markets`, what)).text(), parseMarkets, what);
  return houses.filter((h) => h.listings);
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

/** The prices of some houses. `latest` holds the newest snapshot known per house: older cached prices are not used. */
export async function fetchPrices(keys: string[], latest: ReadonlyMap<string, number> = new Map()): Promise<PriceBook> {
  const overviews = await Promise.all(
    keys.map((key) => {
      const snapshot = latest.get(key);
      const newest = snapshot ? { snapshot, of: snapshotOf } : undefined;
      return fetchJson(`${API}/m/${key}`, `tk.gg prices for ${key}`, parseOverview, newest);
    }),
  );
  return toPriceBook(...overviews);
}

const snapshotOf = (overview: Overview) => overview.t ?? 0;

/** The newest snapshot known of a response, and how to read the snapshot of a cached one. */
interface Newest<T> {
  snapshot: number;
  of: (value: T) => number;
}

/** Requests still running, by URL, so concurrent callers share one download and its result. */
const inFlight = new Map<string, Promise<unknown>>();

/**
 * Fetches a tk.gg response, kept for an hour in the Cache API where the browser offers it, or until `newest`
 * names a later snapshot. tk.gg then gets that snapshot in the URL, so no cache in between answers with an older one.
 * The cache only saves requests: when it fails, the response comes from the network.
 * Only bodies that `parse` accepts are cached or served from the cache.
 * A call for a URL that is still loading shares that request, so every URL has one parser.
 */
export function fetchJson<T>(url: string, what: string, parse: Parse<T>, newest?: Newest<T>): Promise<T> {
  const source = newest ? `${url}?v=${newest.snapshot}` : url;
  const pending = inFlight.get(source);
  if (pending) return pending as Promise<T>;
  const request = loadJson(url, source, what, parse, newest).finally(() => inFlight.delete(source));
  inFlight.set(source, request);
  return request;
}

async function loadJson<T>(url: string, source: string, what: string, parse: Parse<T>, newest?: Newest<T>): Promise<T> {
  const cache = await openCache();
  if (cache) {
    const hit = await cachedJson(cache, url, parse);
    if (hit !== undefined && (!newest || newest.of(hit) >= newest.snapshot)) return hit;
  }

  const startedAt = Date.now();
  const body = await (await download(source, what)).text();
  const value = decode(body, parse, what);
  if (cache) await store(cache, url, body, startedAt);
  return value;
}

/**
 * Caches a body stamped with the time its request started. A response that is already an hour
 * old when it arrives is not cached, since a read would discard it anyway. Another tab may have
 * stored a newer response meanwhile, possibly by a clock that runs ahead of this one. An entry is
 * kept when its well-formed stamp is after `startedAt` and at most an hour past now, fresh or
 * not. A malformed stamp, one from `startedAt` or before, or one further in the future is
 * replaced, so a broken clock cannot block writes for more than an hour.
 */
async function store(cache: Cache, url: string, body: string, startedAt: number): Promise<void> {
  if (Date.now() - startedAt >= CACHE_MS) return;
  try {
    const current = await cache.match(url);
    const currentAt = current && fetchedAt(current.headers.get(FETCHED_AT));
    if (currentAt !== undefined && currentAt > startedAt && currentAt <= Date.now() + CACHE_MS) return;
    const headers = { "content-type": "application/json", [FETCHED_AT]: String(startedAt) };
    await cache.put(url, new Response(body, { headers }));
  } catch (e) {
    console.warn(`Could not cache ${url}`, e);
  }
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

/** The fetch time when the header holds a well-formed one, else undefined. */
function fetchedAt(header: string | null): number | undefined {
  if (!header || !/^\d+$/.test(header)) return undefined;
  const at = Number(header);
  return Number.isSafeInteger(at) ? at : undefined;
}

/** Only a well-formed fetch time in the past and less than an hour ago counts; anything else is a miss. */
function isFresh(at: number | undefined): boolean {
  const now = Date.now();
  return at !== undefined && at <= now && now - at < CACHE_MS;
}

function decode<T>(body: string, parse: Parse<T>, what: string): T {
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    throw new Error(`${what}: invalid JSON`);
  }
  try {
    return parse(raw);
  } catch (e) {
    throw new Error(`${what}: unexpected response`, { cause: e });
  }
}

/** A fresh cached body, or undefined to fetch it again. Unreadable entries and entries of the wrong shape are dropped. */
async function cachedJson<T>(cache: Cache, url: string, parse: Parse<T>): Promise<T | undefined> {
  try {
    const hit = await cache.match(url);
    if (!hit || !isFresh(fetchedAt(hit.headers.get(FETCHED_AT)))) return undefined;
    return parse(await hit.json());
  } catch (e) {
    console.warn(`Ignoring cached ${url}`, e);
    await cache.delete(url).catch(() => undefined);
    return undefined;
  }
}

/**
 * Always checks with tk.gg. By default a browser that restores a tab reuses its stored response however
 * old it is, and `store` would then stamp those prices as just fetched.
 */
async function download(url: string, what: string): Promise<Response> {
  const res = await fetch(url, { cache: "no-cache" });
  if (!res.ok) throw new Error(`${what}: HTTP ${res.status}`);
  return res;
}

/**
 * The prices of one house, or of every house of one world. Houses of one world compete for the
 * same buyers, so 24h volumes and sale values add up, the average sale price is weighted by
 * volume and the cheapest listing sets the ask. A sold-out house still adds its sales, but an
 * item counts only while at least one house lists it.
 */
export function toPriceBook(...overviews: Overview[]): PriceBook {
  const totals = new Map<number, { ask: number | null; vol24: number; value24: number }>();
  const icons = new Map<number, string>();
  for (const { f, items } of overviews) {
    const at = Object.fromEntries(f.map((name, i) => [name, i]));
    for (const { id, icon, o } of items) {
      if (icon) icons.set(id, icon);
      const t = totals.get(id) ?? { ask: null, vol24: 0, value24: 0 };
      const ask = o[at.ask];
      if (ask !== null && (t.ask === null || ask < t.ask)) t.ask = ask;
      t.vol24 += o[at.vol24] ?? 0;
      t.value24 += o[at.value24] ?? 0;
      totals.set(id, t);
    }
  }
  const prices = new Map<number, MarketPrice>();
  for (const [id, { ask, vol24, value24 }] of totals) {
    if (ask !== null) prices.set(id, { ask, vol24, sold24: vol24 > 0 ? Math.round(value24 / vol24) : 0 });
  }
  const snapshots = overviews.map(snapshotOf);
  return { snapshot: Math.min(...snapshots), snapshots, prices, icons };
}

/** The same book with TSM's average on every price it knows. */
export function withAverages(book: PriceBook, averages: TsmRegion | undefined): PriceBook {
  if (!averages) return book;
  return { ...book, prices: new Map([...book.prices].map(([id, price]) => [id, { ...price, tsm: averages.get(id) }])) };
}
