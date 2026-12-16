import { errorText } from "./errors";
import { fetchMarkets, fetchPrices, marketGroups, resolveHouses, type Market, type PriceBook } from "./prices";

/** A price book together with the market it was loaded for and the clock time it arrived. */
export interface LoadedPrices {
  key: string;
  houses: string[];
  book: PriceBook;
  loadedAt: number;
}

/** The time now, and a timer that runs `tick` every `ms` until the returned function stops it. */
export interface Clock {
  now(): number;
  every(tick: () => void, ms: number): () => void;
}

const systemClock: Clock = {
  now: () => Date.now(),
  every: (tick, ms) => {
    const id = setInterval(tick, ms);
    return () => clearInterval(id);
  },
};

const MINUTE = 60_000;
/**
 * How long prices stay on screen before they are asked for again. Shorter than the hour `fetchJson` caches them,
 * because they may come from the cache: an open tab then sees new prices soon after the cached ones expire.
 */
const REFRESH_MS = 15 * MINUTE;

/** The latest settled outcome of the market list. */
export type MarketList = { status: "loading" } | { status: "failed"; message: string } | { status: "ready"; markets: Market[] };

/** A banner about the prices on screen: the market list failed, a price load failed, or another market is loading. */
export type PriceNotice = "list" | "prices" | "loading";

const requestId = (key: string, houses: string[]) => `${key}:${houses.join()}`;

export class MarketPrices {
  list: MarketList = $state.raw({ status: "loading" });
  /** A retry keeps the previous outcome on screen until its own response settles. */
  retrying = $state(false);
  readonly markets = $derived(this.list.status === "ready" ? this.list.markets : undefined);
  readonly groups = $derived(marketGroups(this.markets ?? []));
  /** The list arrived but offers nothing to select, because it is empty or every house is in an unsupported region or ruleset. */
  readonly noMarkets = $derived(this.markets !== undefined && this.groups.length === 0);
  readonly #labels = $derived(new Map(this.groups.flatMap((g) => g.options.map((o) => [o.key, o.label]))));
  #listRequest = 0;

  /** The prices on screen. They can belong to another market than the selection while it loads or after it failed. */
  loaded: LoadedPrices | undefined = $state.raw();
  pending: string | undefined = $state();
  error: { key: string; message: string } | undefined = $state.raw();
  /**
   * The banners that apply while prices are on screen, in display order. A failed list and a failed
   * price load both show, so each keeps its own retry.
   */
  readonly notices: PriceNotice[] = $derived.by(() => {
    if (!this.loaded) return [];
    const listFailed = this.list.status === "failed";
    const notices: PriceNotice[] = listFailed ? ["list"] : [];
    if (this.error) notices.push("prices");
    else if (!listFailed && this.pending && this.loaded.key !== this.pending) notices.push("loading");
    return notices;
  });
  #request = 0;
  #requested: string | undefined;
  /** The market key of the latest load call, which a refresh asks for again. */
  #key: string | undefined;
  /** The clock time of the latest price request, successful or not, which spaces out the timed refreshes. */
  #attemptedAt = 0;
  /** The running refresh and the load request it made, shared only while that request is the active one. */
  #refresh: { request: number; done: Promise<void> } | undefined;

  /** The clock time, updated once a minute while listening, so ages on screen stay current. */
  now: number = $state(0);
  readonly #clock: Clock;

  constructor(clock: Clock = systemClock) {
    this.#clock = clock;
    this.now = clock.now();
  }

  label = (key: string) => this.#labels.get(key) ?? key;

  /** Fetches the market list. Resolves to the list, or undefined when it failed or a newer call superseded it. */
  async loadMarkets(): Promise<Market[] | undefined> {
    const request = ++this.#listRequest;
    this.retrying = this.list.status !== "loading";
    try {
      const markets = await fetchMarkets();
      if (request !== this.#listRequest) return undefined;
      this.list = { status: "ready", markets };
      return markets;
    } catch (e) {
      if (request === this.#listRequest) this.list = { status: "failed", message: errorText(e) };
      return undefined;
    } finally {
      if (request === this.#listRequest) this.retrying = false;
    }
  }

  /**
   * Fetches prices for a market key. A newer call wins: responses to older calls are dropped.
   * Asking again for the houses already requested or already on screen fetches nothing unless `retry` is set.
   */
  load(key: string, { retry = false } = {}): Promise<void> {
    const houses = resolveHouses(key, this.markets);
    const requested = houses && requestId(key, houses);
    this.#key = key;
    if (!retry && requested !== undefined && requested === this.#requested) return Promise.resolve();
    const request = ++this.#request;
    this.#requested = requested;
    this.error = undefined;
    const shown = this.loaded && requestId(this.loaded.key, this.loaded.houses);
    // Undefined houses wait for the market list; no houses, or the prices already shown, need no fetch.
    if (!houses?.length || (!retry && requested === shown)) {
      this.pending = houses === undefined ? key : undefined;
      return Promise.resolve();
    }
    this.pending = key;
    this.#attemptedAt = this.#clock.now();
    return fetchPrices(houses).then(
      (book) => {
        if (request !== this.#request) return;
        this.now = this.#clock.now();
        this.loaded = { key, houses, book, loadedAt: this.now };
        this.pending = undefined;
      },
      (e) => {
        if (request !== this.#request) return;
        this.error = { key, message: errorText(e) };
        this.pending = undefined;
      },
    );
  }

  /**
   * Loads the latest market again when the prices on screen are 15 minutes old. They stay
   * on screen while it runs and when it fails. A call while a refresh of the active request runs
   * shares it; a refresh that a newer load superseded is not shared.
   */
  refreshStale(): Promise<void> {
    this.now = this.#clock.now();
    if (this.#refresh?.request === this.#request) return this.#refresh.done;
    if (!this.loaded || this.#key === undefined || this.now - this.loaded.loadedAt < REFRESH_MS) return Promise.resolve();
    const done: Promise<void> = this.load(this.#key, { retry: true }).finally(() => {
      if (this.#refresh?.done === done) this.#refresh = undefined;
    });
    this.#refresh = { request: this.#request, done };
    return done;
  }

  /**
   * Ticks the clock once a minute. Refreshes stale prices when the page becomes visible, and on a tick
   * while it stays visible. After a failed request the ticks wait 15 minutes, so an outage is not met
   * with a request every few minutes. Returns the cleanup.
   */
  listen(doc: EventTarget & { readonly visibilityState: DocumentVisibilityState } = document): () => void {
    const onVisibility = () => {
      if (doc.visibilityState === "visible") void this.refreshStale();
    };
    doc.addEventListener("visibilitychange", onVisibility);
    const onTick = () => {
      this.now = this.#clock.now();
      const waiting = this.error && this.now - this.#attemptedAt < REFRESH_MS;
      if (doc.visibilityState === "visible" && !waiting) void this.refreshStale();
    };
    const stop = this.#clock.every(onTick, MINUTE);
    return () => {
      doc.removeEventListener("visibilitychange", onVisibility);
      stop();
    };
  }
}

export const market = new MarketPrices();
