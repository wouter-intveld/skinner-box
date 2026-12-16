import { SvelteMap } from "svelte/reactivity";
import { parseTsmRegion, type TsmRegion } from "./tsm";

/** TSM's averages per region. They only add to the tooltips, so a failed load leaves them out or keeps the earlier ones. */
export class TsmAverages {
  readonly #regions = new SvelteMap<string, TsmRegion>();

  /** Loads a region again each time: the browser's own cache keeps the file for the hours TSM gives it. */
  async load(region: string): Promise<void> {
    try {
      const res = await fetch(`/tsm/${region}.csv`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      this.#regions.set(region, parseTsmRegion(await res.text()));
    } catch (e) {
      console.warn(`Could not load TSM averages for ${region}`, e);
    }
  }

  of(region: string): TsmRegion | undefined {
    return this.#regions.get(region);
  }
}
