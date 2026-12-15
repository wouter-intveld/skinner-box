import type { FarmFilter } from "./farmView";
import type { ZoneResult } from "./scoring";
import type { SourceKind } from "./world";

export const MAX_COMPARED = 3;
/** Collapsed, the zone grid lists this many zones. */
export const COLLAPSED = 10;

/** The ranking on screen. */
export interface Ranking {
  /** Undefined on a target view. */
  filter: FarmFilter | undefined;
  rows: readonly ZoneResult[];
  /** False without prices and while others load. Zones can be missing from `rows` then without having left the results. */
  settled: boolean;
}

const names = new Intl.ListFormat("en", { type: "conjunction" });

/**
 * Zones picked for side-by-side comparison, in pick order, and how much of the grid that offers them is open. The picks
 * belong to one kind of farm. Only this tab's memory holds them: never links, history, favorites or preferences, so a
 * reload or a new tab starts empty.
 */
export class ZonePicker {
  /** Whether the grid lists every zone rather than the top COLLAPSED. */
  expanded = $state(false);
  #picks: { kind: SourceKind | undefined; ids: readonly number[] } = $state.raw({ kind: undefined, ids: [] });
  /** Describes the filter that caused it, so the next filter edit retires it. */
  #removal: { filter: FarmFilter | undefined; text: string } | undefined = $state.raw();
  readonly #ranking: () => Ranking;
  readonly #nameOf: (zone: number) => string;

  constructor(ranking: () => Ranking, nameOf: (zone: number) => string) {
    this.#ranking = ranking;
    this.#nameOf = nameOf;
  }

  /** Every zone of the ranking, in its order. */
  get zones(): readonly ZoneResult[] {
    return this.#ranking().rows;
  }

  /** The zones the grid lists. */
  get listed(): readonly ZoneResult[] {
    return this.expanded ? this.zones : this.zones.slice(0, COLLAPSED);
  }

  /** Every picked zone, also those the rows lack while prices load. Picks of another kind of farm do not count. */
  get picked(): readonly number[] {
    return this.#picks.kind === this.#ranking().filter?.kind ? this.#picks.ids : [];
  }

  /** The current rows of the picked zones, so amounts always follow the prices on screen. */
  get compared(): ZoneResult[] {
    return this.picked.flatMap((id) => this.zones.find((z) => z.zone.id === id) ?? []);
  }

  get full(): boolean {
    return this.picked.length >= MAX_COMPARED;
  }

  /** Says which zones the last filter edit removed. */
  get notice(): string | undefined {
    return this.#removal?.filter === this.#ranking().filter ? this.#removal?.text : undefined;
  }

  toggle(zone: number) {
    const ids = this.picked;
    if (ids.includes(zone)) this.#pick(ids.filter((id) => id !== zone));
    else if (!this.full) this.#pick([...ids, zone]);
  }

  clear() {
    this.#pick([]);
  }

  #pick(ids: readonly number[]) {
    this.#picks = { kind: this.#ranking().filter?.kind, ids };
    this.#removal = undefined;
  }

  /** Brings the picks in line with the ranking: another kind of farm starts over, and settled rows drop the zones they lack. */
  follow() {
    const { filter, rows, settled } = this.#ranking();
    // The grid comes back collapsed each time it reappears.
    if (!rows.length) this.expanded = false;
    if (this.#picks.kind !== filter?.kind) return this.clear();
    if (!settled) return;
    const offered = new Set(rows.map((z) => z.zone.id));
    const removed = this.#picks.ids.filter((id) => !offered.has(id));
    if (!removed.length) return;
    this.#pick(this.#picks.ids.filter((id) => offered.has(id)));
    const [are, them] = removed.length === 1 ? ["is", "it"] : ["are", "them"];
    this.#removal = {
      filter,
      text: `${names.format(removed.map(this.#nameOf))} ${are} not among these results, so the comparison no longer includes ${them}.`,
    };
  }
}
