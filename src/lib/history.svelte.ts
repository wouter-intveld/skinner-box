import { errorText } from "./errors";
import { fetchHistory, type HistoryRange, type PriceHistory } from "./history";

/** The price history one chart shows. Each request clears it, and a late answer to an earlier request is dropped. */
export class PriceHistoryLoader {
  history: PriceHistory | undefined = $state.raw();
  error: string | undefined = $state();
  #request = 0;
  #fetch: typeof fetchHistory;

  constructor(fetch = fetchHistory) {
    this.#fetch = fetch;
  }

  show(houses: string[], item: number, range: HistoryRange): Promise<void> {
    const request = ++this.#request;
    this.history = undefined;
    this.error = undefined;
    return this.#fetch(houses, item, range).then(
      (history) => {
        if (request === this.#request) this.history = history;
      },
      (e) => {
        if (request === this.#request) this.error = errorText(e);
      },
    );
  }
}
