import { errorText } from "./errors";
import { connectLive, type ConnectLive } from "./live";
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
 * How long prices stay on screen before they are asked for again when tk.gg announces no new snapshot. Shorter than
 * the hour `fetchJson` caches them, because they may come from the cache.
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
  /** The newest snapshot known per house, from the market list and tk.gg's live connection. */
  readonly #latest = new Map<string, number>();
  /** What `#latest` said when each house was last requested, so every new snapshot is asked for once. */
  readonly #asked = new Map<string, number>();
  #listAskedAt = 0;
  /** The running refresh and the load request it made, shared only while that request is the active one. */
  #refresh: { request: number; done: Promise<void> } | undefined;

  /** The clock time, updated once a minute while listening, so ages on screen stay current. */
  now: number = $state(0);
  readonly #clock: Clock;
  readonly #connect: ConnectLive;

  constructor(clock: Clock = systemClock, connect: ConnectLive = connectLive) {
    this.#clock = clock;
    this.#connect = connect;
    this.now = clock.now();
  }

  label = (key: string) => this.#labels.get(key) ?? key;

  /**
   * Fetches the market list, and newer prices when it names a newer snapshot than the prices on screen.
   * Resolves to the list, or undefined when it failed or a newer call superseded it.
   */
  async loadMarkets(): Promise<Market[] | undefined> {
    const request = ++this.#listRequest;
    this.retrying = this.list.status !== "loading";
    this.#listAskedAt = this.#clock.now();
    try {
      const markets = await fetchMarkets();
      if (request !== this.#listRequest) return undefined;
      this.list = { status: "ready", markets };
      this.#learn(markets);
      void this.refreshStale();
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
    for (const house of houses) this.#asked.set(house, this.#latest.get(house) ?? 0);
    return fetchPrices(houses, this.#latest).then(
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

  #learn(houses: Pick<Market, "key" | "snapshot">[]) {
    for (const { key, snapshot } of houses) this.#latest.set(key, Math.max(snapshot ?? 0, this.#latest.get(key) ?? 0));
  }

  /** Whether a house on screen has a newer snapshot that was not asked for yet. */
  #behind({ houses, book }: LoadedPrices): boolean {
    return houses.some((house, i) => (this.#latest.get(house) ?? 0) > Math.max(book.snapshots[i], this.#asked.get(house) ?? 0));
  }

  /**
   * Loads the latest market again when the prices on screen are 15 minutes old or have a newer snapshot. They stay
   * on screen while it runs and when it fails. A call while a refresh of the active request runs
   * shares it; a refresh that a newer load superseded is not shared.
   */
  refreshStale(): Promise<void> {
    this.now = this.#clock.now();
    if (this.#refresh?.request === this.#request) return this.#refresh.done;
    if (!this.loaded || this.#key === undefined) return Promise.resolve();
    if (this.now - this.loaded.loadedAt < REFRESH_MS && !this.#behind(this.loaded)) return Promise.resolve();
    const done: Promise<void> = this.load(this.#key, { retry: true }).finally(() => {
      if (this.#refresh?.done === done) this.#refresh = undefined;
    });
    this.#refresh = { request: this.#request, done };
    return done;
  }

  /** Finds the snapshots that came out while the live connection was down. A list from the last minute has them already. */
  async #catchUp(): Promise<void> {
    if (this.#clock.now() - this.#listAskedAt < MINUTE) return;
    this.#listAskedAt = this.#clock.now();
    try {
      this.#learn(await fetchMarkets());
    } catch (e) {
      console.warn("Could not check tk.gg for missed snapshots", e);
    }
  }

  /**
   * Ticks the clock once a minute, and listens to tk.gg for new snapshots. Refreshes stale prices when the page
   * becomes visible, and on a tick or a new snapshot while it stays visible. After a failed request the ticks
   * wait 15 minutes, so an outage is not met with a request every few minutes. A lost live connection is opened
   * again on the next tick. Returns the cleanup.
   */
  listen(doc: EventTarget & { readonly visibilityState: DocumentVisibilityState } = document): () => void {
    const refreshVisible = () => {
      if (doc.visibilityState === "visible") void this.refreshStale();
    };
    let disconnect: (() => void) | undefined;
    const connect = () => {
      if (doc.visibilityState !== "visible") return;
      disconnect ??= this.#connect({
        opened: () => void this.#catchUp().then(refreshVisible),
        snapshot: ({ key, t }) => {
          this.#learn([{ key, snapshot: t }]);
          refreshVisible();
        },
        closed: () => (disconnect = undefined),
      });
    };
    const onVisibility = () => {
      connect();
      refreshVisible();
    };
    connect();
    doc.addEventListener("visibilitychange", onVisibility);
    const onTick = () => {
      this.now = this.#clock.now();
      connect();
      const waiting = this.error && this.now - this.#attemptedAt < REFRESH_MS;
      if (!waiting) refreshVisible();
    };
    const stop = this.#clock.every(onTick, MINUTE);
    return () => {
      doc.removeEventListener("visibilitychange", onVisibility);
      stop();
      disconnect?.();
    };
  }
}

export const market = new MarketPrices();
