import { withRank, type FarmFilter } from "./farmView";
import { editFilter, targetView, withKind, zoneView, type Navigation } from "./navigation.svelte";
import type { IncomeMode } from "./scoring";
import type { createSettings } from "./settings.svelte";
import type { Target, TargetSort } from "./target";
import type { SourceKind, World } from "./world";

/** What the controls do: a deliberate change saves its preference and changes the view in one step. */
export function viewActions(nav: Navigation, settings: ReturnType<typeof createSettings>, world: () => World | undefined) {
  const { live, saved, set, saveFilterEdit, saveKind, saveTarget } = settings;
  return {
    chooseTarget(target: Target) {
      const next = targetView(target, live, nav.view);
      if (next === nav.view) return;
      saveTarget(target);
      nav.go(next);
    },

    /** A zone from the search leaves a target farm. Levels widened to the zone stay on screen only. */
    chooseZone(zone: number) {
      const [loaded, view] = [world(), nav.view];
      if (!loaded || !view) return;
      const from = view.view === "ranked" ? view : nav.back;
      const next = zoneView(from, zone, loaded, saved());
      if (!next) return;
      if (view.view !== "ranked") saveTarget(null);
      if (next.filter.kind !== from.filter.kind) saveKind(next.filter.kind);
      nav.go(next);
    },

    backToZones() {
      nav.go(nav.backFrom(saveTarget(null)));
    },

    switchKind(kind: SourceKind) {
      const view = nav.view;
      if (view?.view !== "ranked" || view.filter.kind === kind) return;
      nav.go(withKind(view, kind, saveKind(kind)));
    },

    edit(change: Partial<FarmFilter>) {
      const view = nav.view;
      if (view?.view !== "ranked") return;
      const next = editFilter(view.filter, change);
      if (!next) return;
      saveFilterEdit(change);
      nav.edit({ ...view, filter: next });
    },

    /** The ranking belongs to the view on screen, like its filters, but is never a saved preference. */
    setRank(mode: IncomeMode) {
      if (nav.view?.view === "ranked") nav.edit(withRank(nav.view, mode));
    },

    setSort(sort: TargetSort) {
      const view = nav.view;
      if (view?.view !== "item") return;
      set("targetSort", sort);
      nav.edit({ ...view, sort });
    },

    setMobs(mobs: boolean) {
      const view = nav.view;
      if (view?.view !== "item") return;
      set("targetMobs", mobs);
      nav.edit({ ...view, mobs });
    },
  };
}
