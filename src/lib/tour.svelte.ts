import { encodeFarmQuery, parseFarmQuery, type FarmView } from "./farmView";
import { savedView } from "./navigation.svelte";
import type { Prefs } from "./prefs";

/** A control the tour points at. */
export type TourStop = "market" | "farm" | "pace" | "results";

/** Only a ranking has filters and ranked zones to point at. */
export const stopsOn = (view: FarmView): TourStop[] =>
  view.view === "ranked" ? ["market", "farm", "pace", "results"] : ["market", "pace"];

/**
 * Whether the page opened on a farm someone shared. The address bar always gets a query, so a reload of the saved
 * farm does not count. Read it before Navigation writes that query.
 */
export function openedFromLink(search: string, prefs: Prefs): boolean {
  const parsed = parseFarmQuery(search);
  return parsed !== null && encodeFarmQuery(parsed.view) !== encodeFarmQuery(savedView(prefs));
}

export class Tour {
  #stops: TourStop[] = $state.raw([]);
  #index = $state(0);
  readonly #onend: () => void;

  /** `onend` runs when the user finishes or skips the tour. */
  constructor(onend: () => void) {
    this.#onend = onend;
  }

  /** Undefined while no tour runs. */
  get stop(): TourStop | undefined {
    return this.#stops[this.#index];
  }

  get step(): number {
    return this.#index + 1;
  }

  get steps(): number {
    return this.#stops.length;
  }

  start(stops: TourStop[]) {
    this.#stops = stops;
    this.#index = 0;
  }

  next() {
    if (this.step < this.steps) this.#index++;
    else this.end();
  }

  back() {
    if (this.#index > 0) this.#index--;
  }

  end() {
    this.#stops = [];
    this.#onend();
  }
}
