import { errorText } from "./errors";
import { fetchMarkets, fetchPrices, marketGroups, resolveHouses, type Market, type PriceBook } from "./prices";

/** A price book together with the market it was loaded for. */
export interface LoadedPrices {
  key: string;
  houses: string[];
  book: PriceBook;
}

class MarketPrices {
  /** Undefined until the market list loads; empty when tk.gg lists no house with prices. */
  markets: Market[] | undefined = $state.raw();
  listError: string | undefined = $state();
  readonly groups = $derived(marketGroups(this.markets ?? []));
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
    this.listError = undefined;
    try {
      const markets = await fetchMarkets();
      if (request !== this.#listRequest) return undefined;
      this.markets = markets;
      return markets;
    } catch (e) {
      if (request === this.#listRequest) this.listError = errorText(e);
      return undefined;
    }
  }

  /**
   * Fetches prices for a market key. A newer call wins: responses to older calls are dropped.
   * Asking again for the houses already requested is a no-op unless `retry` is set.
   */
  load(key: string, { retry = false } = {}) {
    const houses = resolveHouses(key, this.markets);
    const requested = houses && `${key}:${houses.join()}`;
    if (!retry && requested !== undefined && requested === this.#requested) return;
    const request = ++this.#request;
    this.#requested = requested;
    this.error = undefined;
    // Undefined houses wait for the market list; an empty list of houses has nothing to fetch.
    this.pending = houses?.length === 0 ? undefined : key;
    if (!houses?.length) return;
    fetchPrices(houses).then(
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
