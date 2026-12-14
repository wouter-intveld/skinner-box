import { afterAll, expect, test } from "bun:test";
import type { HistoryPort } from "./navigation.svelte";
import type { World } from "./world";

// An older saved blob: a numeric target and no sort fields. Rewriting it in the current shape would be a write.
const SEED = JSON.stringify({ settings: { kind: "mob", minLevel: 55, maxLevel: 60, actionsPerHour: 75 }, target: 2589 });
const writes: string[] = [];
const store = new Map([["settings", SEED]]);
const storage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => {
    writes.push(value);
    store.set(key, value);
  },
};
// settings.svelte reads storage when it loads, so the fake must be in place before the import.
Object.assign(globalThis, { localStorage: storage });
const { prefs, savePrefs } = await import("./settings.svelte");
const { Navigation } = await import("./navigation.svelte");
afterAll(() => Reflect.deleteProperty(globalThis, "localStorage"));

const world = {
  source: "test",
  zones: [{ id: 618, name: "Winterspring" }],
  sources: [{ kind: "mob", id: 7443, name: "mob", zones: [[618, 4]], loot: [], refs: [], level: [55, 56], elite: false, hostile: true, coin: 0 }],
  lootTables: {},
  items: { 2589: {} },
} as unknown as World;

test("opening a link and moving through history write nothing; a deliberate edit writes once", () => {
  const entries = [{ search: "?kind=mob&min=1&max=30&elites=0", state: null as unknown }, { search: "?mob=7443&zone=618", state: null as unknown }];
  let index = 1;
  let onpop = () => {};
  const port: HistoryPort = {
    get search() {
      return entries[index].search;
    },
    get state() {
      return entries[index].state;
    },
    push: () => {},
    replace: (search, state) => (entries[index] = { search, state }),
    listen: (listener) => ((onpop = listener), () => {}),
  };
  const nav = new Navigation(port, () => prefs);
  nav.listen();
  savePrefs();
  nav.setWorld(world);
  savePrefs();
  index = 0;
  onpop();
  savePrefs();
  expect(nav.view?.view).toBe("ranked");
  expect(writes).toEqual([]);
  expect(store.get("settings")).toBe(SEED);

  prefs.targetSort = "rate";
  savePrefs();
  savePrefs();
  expect(writes).toHaveLength(1);
  expect(JSON.parse(writes[0])).toMatchObject({ targetSort: "rate", target: { kind: "item", id: 2589 } });
});
