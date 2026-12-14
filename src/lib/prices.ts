import type { MarketPrice } from "./scoring";

export const API = "https://auctionhouse.tk.gg/api";
const CACHE_NAME = "tk-prices";
/** How long tk.gg prices count as fresh, in the cache and on screen. */
export const CACHE_MS = 15 * 60 * 1000;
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

/** Turns a decoded JSON body into its format, or throws when the body has another shape. */
export type Parse<T> = (raw: unknown) => T;

const shapeError = (expected: string, got: unknown) => new TypeError(`expected ${expected}, got ${JSON.stringify(got)}`);

export function record(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw shapeError("an object", value);
  return value as Record<string, unknown>;
}

export function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw shapeError("an array", value);
  return value;
}

function text(value: unknown): string {
  if (typeof value !== "string") throw shapeError("a string", value);
  return value;
}

/** A tk.gg cell: a finite number, or null where the value is unknown. */
export function cell(value: unknown): number | null {
  if (value === null || (typeof value === "number" && Number.isFinite(value))) return value;
  throw shapeError("a number or null", value);
}

export function finite(value: unknown): number {
  const n = cell(value);
  if (n === null) throw shapeError("a number", value);
  return n;
}

/** A row of cells with exactly `length` entries, one per field name. */
export function row(value: unknown, length: number): (number | null)[] {
  const cells = list(value).map(cell);
  if (cells.length !== length) throw shapeError(`${length} cells`, value);
  return cells;
}

/** Unique field names that include every name the reader looks up, so each name has one index. */
export function fieldNames(value: unknown, required: string[]): string[] {
  const names = list(value).map(text);
  if (new Set(names).size !== names.length) throw shapeError("unique field names", names);
  const missing = required.filter((name) => !names.includes(name));
  if (missing.length > 0) throw new TypeError(`missing fields ${missing.join(", ")}`);
  return names;
}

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

export async function fetchPrices(keys: string[]): Promise<PriceBook> {
  const overviews = await Promise.all(keys.map((key) => fetchJson(`${API}/m/${key}`, `tk.gg prices for ${key}`, parseOverview)));
  return toPriceBook(...overviews);
}

/** Requests still running, by URL, so concurrent callers share one download and its result. */
const inFlight = new Map<string, Promise<unknown>>();

/**
 * Fetches a tk.gg response, kept for 15 minutes in the Cache API where the browser offers it.
 * The cache only saves requests: when it fails, the response comes from the network.
 * Only bodies that `parse` accepts are cached or served from the cache.
 * A call for a URL that is still loading shares that request, so every URL has one parser.
 */
export function fetchJson<T>(url: string, what: string, parse: Parse<T>): Promise<T> {
  const pending = inFlight.get(url);
  if (pending) return pending as Promise<T>;
  const request = loadJson(url, what, parse).finally(() => inFlight.delete(url));
  inFlight.set(url, request);
  return request;
}

async function loadJson<T>(url: string, what: string, parse: Parse<T>): Promise<T> {
  const cache = await openCache();
  if (cache) {
    const hit = await cachedJson(cache, url, parse);
    if (hit !== undefined) return hit;
  }

  const startedAt = Date.now();
  const body = await (await download(url, what)).text();
  const value = decode(body, parse, what);
  if (cache) await store(cache, url, body, startedAt);
  return value;
}

/**
 * Caches a body stamped with the time its request started. A response that is already 15 minutes
 * old when it arrives is not cached, since a read would discard it anyway. Another tab may have
 * stored a newer response meanwhile, possibly by a clock that runs ahead of this one. An entry is
 * kept when its well-formed stamp is after `startedAt` and at most 15 minutes past now, fresh or
 * not. A malformed stamp, one from `startedAt` or before, or one further in the future is
 * replaced, so a broken clock cannot block writes for more than 15 minutes.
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

/** Only a well-formed fetch time in the past and under 15 minutes old counts; anything else is a miss. */
function isFresh(at: number | undefined, now: number): boolean {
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
    if (!hit || !isFresh(fetchedAt(hit.headers.get(FETCHED_AT)), Date.now())) return undefined;
    return parse(await hit.json());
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
  return { snapshot: Math.min(...overviews.map((o) => o.t ?? 0)), prices, icons };
}
