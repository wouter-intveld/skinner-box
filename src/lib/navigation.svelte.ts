import {
  encodeFarmQuery,
  parseFarmQuery,
  rankMode,
  rankedView,
  resolveFarmView,
  withRank,
  type FarmFilter,
  type FarmNotice,
  type FarmView,
  type RankedView,
} from "./farmView";
import { KINDS, LIMITS, parseSettings, skillLimit, usesLevels, usesSkill, type Prefs } from "./prefs";
import { farmable } from "./scoring";
import type { Target } from "./target";
import type { FarmKind, Mob, World } from "./world";

export type TargetFarmView = Exclude<FarmView, { view: "ranked" }>;

/** What a target entry remembers: the canonical query of the ranked view it was opened from. */
export interface EntryState {
  ranked: string;
}

/** The parts of browser history navigation uses, so tests can drive it without a browser. */
export interface HistoryPort {
  /** With its leading "?" unless it is empty. */
  readonly search: string;
  readonly state: unknown;
  push(query: string, state: EntryState | null): void;
  /** Keeps the entry's path and fragment. */
  replace(query: string, state: EntryState | null): void;
  /** Returns the function that stops listening. */
  listen(onpop: () => void): () => void;
}

type BrowserWindow = Pick<Window, "location" | "history" | "addEventListener" | "removeEventListener">;

export function browserHistory(win: BrowserWindow = window): HistoryPort {
  return {
    get search() {
      return win.location.search;
    },
    get state() {
      return win.history.state;
    },
    push: (query, state) => win.history.pushState(state, "", win.location.pathname + query),
    replace: (query, state) => win.history.replaceState(state, "", win.location.pathname + query + win.location.hash),
    listen(onpop) {
      win.addEventListener("popstate", onpop);
      return () => win.removeEventListener("popstate", onpop);
    },
  };
}

/** Modified and middle clicks keep the browser's new tab or window; only a plain left click stays in the app. */
export const isPlainClick = (e: MouseEvent) =>
  e.button === 0 && !e.defaultPrevented && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

/** Choosing the target already on screen keeps its view, pin and options. */
export function targetView(target: Target, prefs: Pick<Prefs, "targetSort" | "targetMobs">, current?: FarmView): TargetFarmView {
  if (current && current.view !== "ranked" && current.view === target.kind && current.id === target.id) return current;
  return target.kind === "item"
    ? { view: "item", id: target.id, sort: prefs.targetSort, mobs: prefs.targetMobs, zone: null }
    : { view: "mob", id: target.id, zone: null };
}

/** Filters moved to another kind. Fishing and skinning skill can exceed what other skills reach, so it is clamped. */
export const forKind = <F extends FarmFilter>(filter: F, kind: FarmKind): F =>
  ({ ...filter, kind, skill: Math.min(filter.skill, skillLimit(kind).max) });

export const savedView = (prefs: Prefs): FarmView => (prefs.target ? targetView(prefs.target, prefs) : rankedView(prefs.settings));

/**
 * Switches the ranked kind and drops the pin; choosing the kind on screen keeps the view. Fields the current kind
 * uses carry over, and so does the ranking; the rest come from saved preferences, because a link leaves the fields
 * of other kinds at their defaults.
 */
export function withKind(view: RankedView, kind: FarmKind, prefs: Prefs): RankedView {
  const f = view.filter;
  if (f.kind === kind) return view;
  const current = {
    ...(usesLevels(f.kind) && { minLevel: f.minLevel, maxLevel: f.maxLevel, elites: f.elites }),
    ...(usesSkill(f.kind) && { skill: f.skill }),
  };
  const filter = forKind({ ...rankedView(prefs.settings).filter, ...current }, kind);
  return withRank({ view: "ranked", filter, zone: null }, rankMode(view));
}

/**
 * The ranking a zone chosen in the search opens, pinned to that zone. The kind on screen comes first; for mobs outside
 * the levels on screen, the levels widen to the zone's mobs. Then the other kinds as filtered, then the widened mobs.
 */
export function zoneView(from: RankedView, zone: number, world: World, prefs: Prefs): RankedView | undefined {
  const ranks = (view: RankedView) => farmable(world, view.filter).has(zone);
  const here = world.sources.filter((s): s is Mob => s.kind === "mob" && !s.unranked && s.zones.some(([id]) => id === zone));
  const widened = (view: RankedView): RankedView | undefined => {
    const mobs = view.filter.kind === "skin" ? here.filter((m) => m.skin) : here;
    if (!mobs.length) return undefined;
    const filter = editFilter(view.filter, {
      minLevel: Math.max(LIMITS.level.min, Math.min(...mobs.map((m) => m.level[0]))),
      maxLevel: Math.min(LIMITS.level.max, Math.max(...mobs.map((m) => m.level[1]))),
      elites: view.filter.elites || mobs.every((m) => m.elite),
    });
    return filter && { ...view, filter };
  };
  const kinds = [from.filter.kind, ...KINDS.filter((k) => k !== from.filter.kind)];
  const candidates = [
    withKind(from, kinds[0], prefs),
    ...(usesLevels(from.filter.kind) ? [widened(from)] : []),
    ...kinds.slice(1).map((kind) => withKind(from, kind, prefs)),
    widened(withKind(from, "mob", prefs)),
  ];
  const view = candidates.find((v) => v !== undefined && ranks(v));
  return view && { ...view, zone };
}

/** Undefined while an edit is out of range or reverses the levels, so half-typed input never reaches a link. */
export function editFilter(filter: FarmFilter, change: Partial<FarmFilter>): FarmFilter | undefined {
  const next = { ...filter, ...change };
  const checked = parseSettings(next);
  const keys = Object.keys(next) as (keyof FarmFilter)[];
  return keys.every((key) => checked[key] === next[key]) ? next : undefined;
}

/**
 * Whether a deliberate filter edit, applied alone to the saved filters, leaves them valid. An edit that does not fit
 * changes only the view on screen: the saved levels stay as they were, and a bound the user did not edit is never saved.
 */
export const fitsSaved = (prefs: Prefs, change: Partial<FarmFilter>) => editFilter(rankedView(prefs.settings).filter, change) !== undefined;

function readEntry(state: unknown): RankedView | undefined {
  if (typeof state !== "object" || state === null || !("ranked" in state) || typeof state.ranked !== "string") return;
  const parsed = parseFarmQuery(state.ranked);
  return parsed?.view.view === "ranked" && parsed.notices.length === 0 ? parsed.view : undefined;
}

/**
 * The farm this tab shows, kept in step with the address bar. Links and history only change what is on
 * screen; saving deliberate edits to preferences is the caller's job.
 */
export class Navigation {
  /** Undefined until the world loads: a link names ids only the world can confirm. */
  view: FarmView | undefined = $state.raw();
  notices: FarmNotice[] = $state.raw([]);
  #from: RankedView | undefined = $state.raw();
  #world: World | undefined;
  readonly #port: HistoryPort;
  readonly #saved: () => Prefs;

  /** Canonicalizes the entry the page opened on, so construct it before the first render. */
  constructor(port: HistoryPort, saved: () => Prefs) {
    this.#port = port;
    this.#saved = saved;
    const parsed = parseFarmQuery(port.search);
    this.notices = parsed?.notices ?? [];
    this.#canonicalize(parsed?.view ?? savedView(saved()));
  }

  /** The ranked view this target was opened from, or the saved filters when it was opened from a link. */
  get back(): RankedView {
    return this.backFrom();
  }

  /** A Back click can reuse the saved snapshot from clearing the target. */
  backFrom(saved?: Prefs): RankedView {
    return this.#from ?? rankedView((saved ?? this.#saved()).settings);
  }

  listen(): () => void {
    return this.#port.listen(() => {
      // Notices describe the entry that was left. Without a world the latest entry is read once it arrives.
      this.notices = [];
      this.#restore();
    });
  }

  setWorld(world: World) {
    this.#world = world;
    this.#restore();
  }

  /** Opens a view in a new history entry; opening the view already shown adds none. */
  go(next: FarmView) {
    const world = this.#world;
    if (!world) return;
    const { view, notices } = resolveFarmView(next, world);
    const current = this.view;
    const state =
      view.view === "ranked" ? null : current?.view === "ranked" ? { ranked: encodeFarmQuery(current) } : this.#entry();
    this.notices = notices;
    this.#show(view, state);
    const query = encodeFarmQuery(view);
    if (query !== this.#port.search) this.#port.push(query, state);
  }

  /** Replaces the current entry, for filter edits to the view on screen. */
  edit(view: FarmView) {
    this.notices = [];
    this.view = view;
    const query = encodeFarmQuery(view);
    if (query !== this.#port.search) this.#port.replace(query, this.#entry());
  }

  /** Drops a pin that none of the zones on screen offers. */
  checkZones(zones: Iterable<number>) {
    const view = this.view;
    if (!this.#world || !view || view.zone === null) return;
    const result = resolveFarmView(view, this.#world, zones);
    if (!result.notices.length) return;
    this.notices = [...this.notices, ...result.notices];
    this.view = result.view;
    this.#port.replace(encodeFarmQuery(result.view), this.#entry());
  }

  #entry(): EntryState | null {
    return this.#from ? { ranked: encodeFarmQuery(this.#from) } : null;
  }

  #show(view: FarmView, state: unknown) {
    this.view = view;
    this.#from = view.view === "ranked" ? undefined : readEntry(state);
  }

  #canonicalize(view: FarmView) {
    const current = this.#port.state ?? null;
    const state = view.view !== "ranked" && readEntry(current) ? (current as EntryState) : null;
    const query = encodeFarmQuery(view);
    if (query !== this.#port.search || state !== current) this.#port.replace(query, state);
    return state;
  }

  /** Shows the current entry without adding one, repairing it in place when it no longer resolves. */
  #restore() {
    const world = this.#world;
    if (!world) return;
    const parsed = parseFarmQuery(this.#port.search);
    const result = resolveFarmView(parsed?.view ?? savedView(this.#saved()), world);
    this.notices = result.notices.includes("invalid-link")
      ? result.notices
      : [...this.notices, ...(parsed?.notices ?? []), ...result.notices];
    this.#show(result.view, this.#canonicalize(result.view));
  }
}
