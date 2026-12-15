import { expect, test } from "bun:test";
import {
  MIN_CATCHES,
  MIN_SIGHTINGS,
  PRIOR_KILLS,
  averageStacks,
  blend,
  foreverLoot,
  killsOf,
  lootCorrections,
  zoneCatches,
  zoneMapAreas,
  zoneOutline,
  zoneSpots,
  zonesByMap,
} from "./forever";
import type { CatchRates } from "../sources/azerothAngler";
import type { Seen } from "../sources/foreverDb";
import type { LootRow } from "./loot";

const row = (item: number, minOrRef: number, max: number): LootRow => ({ entry: 1, item, chance: 50, group: 0, minOrRef, max, condition: 0 });
const every = () => true;

test("a classic-db rate counts as PRIOR_KILLS kills", () => {
  expect(blend(0, 0, 0.3)).toBeCloseTo(0.3);
  expect(blend(10, PRIOR_KILLS, 0.3)).toBeCloseTo(0.4);
  expect(blend(500, 1000, 0.1)).toBeCloseTo((500 + 2) / 1020);
});

test("kills are the most corpses any item was counted over", () => {
  expect(killsOf({ 1: [3, 40], 2: [1, 38] })).toBe(40);
  expect(killsOf({})).toBe(0);
});

test("average stacks come from direct rows only", () => {
  const stacks = averageStacks([row(10, 1, 3), row(10, 2, 2), row(11, -500, 1)]);
  expect(stacks.get(10)).toBeCloseTo(2);
  expect(stacks.has(11)).toBe(false);
});

test("a seen item moves to the blend, in units of its average stack", () => {
  // Classic: 0.6 units per kill at 2 per stack, so a 30% rate. Forever: 100 of 180 corpses, 55.6%.
  const corrections = lootCorrections(new Map([[10, 0.6]]), new Map([[10, 2]]), { 10: [100, 180] }, every);
  expect(0.6 + corrections.get(10)!).toBeCloseTo(blend(100, 180, 0.3) * 2);
});

test("an unseen common item drops toward zero, while an unseen rare item barely moves", () => {
  const seen: Seen = { 10: [50, 200] };
  const corrections = lootCorrections(new Map([[11, 0.25], [12, 0.001]]), new Map(), seen, every);
  expect(0.25 + corrections.get(11)!).toBeCloseTo((PRIOR_KILLS * 0.25) / (200 + PRIOR_KILLS));
  // 0.1% counts as 3000 kills, the three expected sightings, so 200 kills without one move it about 6%.
  expect(0.001 + corrections.get(12)!).toBeCloseTo(MIN_SIGHTINGS / (200 + 3000), 8);
  // After 20 kills without one, the move is under MIN_CHANGE and left out.
  expect(lootCorrections(new Map([[12, 0.001]]), new Map(), { 10: [5, 20] }, every).has(12)).toBe(false);
});

test("one lucky sighting of a rare item barely lifts it", () => {
  // A 0.05% drop seen once in 14 kills: the old 20-kill prior made that 1 in 34, about 3%.
  const corrections = lootCorrections(new Map([[12, 0.0005]]), new Map(), { 12: [1, 14] }, every);
  expect(0.0005 + corrections.get(12)!).toBeCloseTo((1 + MIN_SIGHTINGS) / (14 + 6000), 8);
});

test("an item only Forever drops is added at its blended rate", () => {
  const corrections = lootCorrections(new Map(), new Map(), { 20: [30, 100] }, every);
  expect(corrections.get(20)).toBeCloseTo(30 / (100 + PRIOR_KILLS));
});

test("items the filter turns down keep their classic-db count, seen or not", () => {
  const corrections = lootCorrections(new Map([[10, 0.5], [11, 0.5]]), new Map(), { 10: [0, 500], 12: [50, 500] }, (item) => item === 11);
  expect([...corrections.keys()]).toEqual([11]);
});

const rates: CatchRates = {
  zones: { 12: { totalCatches: 1000, skill: 1 }, 40: { totalCatches: MIN_CATCHES - 1, skill: null } },
  ratesByFish: {
    6291: [{ zoneId: 12, count: 600 }],
    6358: [{ zoneId: 12, count: 200 }, { zoneId: 40, count: 50 }],
  },
};

test("school catches leave a zone's counts, and the other fish share what classic-db leaves to them", () => {
  // 200 of 1000 catches were school fish; classic-db gives school fish 10% of catches.
  expect(zoneCatches(rates, 12, new Set([6358]), 0.1)).toEqual({ 6291: [540, 800] });
});

test("a zone below MIN_CATCHES has no counts", () => {
  expect(zoneCatches(rates, 40, new Set(), 0)).toBeUndefined();
  expect(zoneCatches(rates, 99, new Set(), 0)).toBeUndefined();
});

test("a mob classic-db does not know uses Forever's rates alone", () => {
  const loot = foreverLoot(new Map([[10, 3]]), { 10: [25, 100], 20: [5, 100] });
  expect(loot.get(10)).toBeCloseTo(0.75);
  expect(loot.get(20)).toBeCloseTo(0.05);
});

test("only areas on a zone map count as zones, not instances or continents", () => {
  const umap = { 1413: ["The Barrens", 1414, 3], 2521: ["Zephras Isle", 947, 3], 1581: ["The Deadmines", 1436, 4] } as Record<string, [string, number, number]>;
  expect(zoneMapAreas({ zbord: { 17: { ui: 1413 }, 16593: { ui: 2521 }, 1581: { ui: 1581 }, 9: {} }, umap })).toEqual([17, 16593]);
});

test("outline loops come out in percent of the zone map", () => {
  expect(zoneOutline([[100, 200, 300, 400, 500, 600], [0, 1000, 1000, 0]])).toEqual([
    [[10, 20], [30, 40], [50, 60]],
    [[0, 100], [100, 0]],
  ]);
});

test("spots land in the zone their map shows, in percent, and maps of unknown zones are left out", () => {
  const zones = zonesByMap({ 17: { ui: 1413 }, 16593: { ui: 2521 }, 9999: {} }, new Set([17, 9999]));
  expect([...zones]).toEqual([["1413", 17]]);
  const spots = zoneSpots({ 1413: [254, 898, 261, 919], 2521: [100, 100] }, zones);
  expect([...spots]).toEqual([[17, [[25.4, 89.8], [26.1, 91.9]]]]);
});
