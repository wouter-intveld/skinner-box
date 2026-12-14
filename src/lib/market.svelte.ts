import { errorText } from "./errors";
import { fetchMarkets, fetchPrices, marketGroups, resolveHouses, type Market, type PriceBook } from "./prices";

/** A price book together with the market it was loaded for. */
export interface LoadedPrices {
  key: string;
  houses: string[];
  book: PriceBook;
}

/** The latest settled outcome of the market list. */
export type MarketList = { status: "loading" } | { status: "failed"; message: string } | { status: "ready"; markets: Market[] };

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
  #request = 0;
  #requested: string | undefined;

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
    return fetchPrices(houses).then(
      (book) => {
        if (request !== this.#request) return;
        this.loaded = { key, houses, book };
        this.pending = undefined;
      },
      (e) => {
        if (request !== this.#request) return;
        this.error = { key, message: errorText(e) };
        this.pending = undefined;
      },
    );
  }
}

export const market = new MarketPrices();
