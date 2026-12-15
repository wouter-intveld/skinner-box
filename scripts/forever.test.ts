import { expect, test } from "bun:test";
import { PRIOR_KILLS, averageStacks, blend, foreverLoot, killsOf, lootCorrections, zoneSpots, zonesByMap, type Seen } from "./forever";
import type { LootRow } from "./loot";

const row = (item: number, minOrRef: number, max: number): LootRow => ({ entry: 1, item, chance: 50, group: 0, minOrRef, max, condition: 0 });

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
  const corrections = lootCorrections(new Map([[10, 0.6]]), new Map([[10, 2]]), { 10: [100, 180] });
  expect(0.6 + corrections.get(10)!).toBeCloseTo(blend(100, 180, 0.3) * 2);
});

test("an unseen common item drops toward zero, while an unseen rare item keeps its classic-db rate", () => {
  const seen: Seen = { 10: [50, 200] };
  const corrections = lootCorrections(new Map([[11, 0.25], [12, 0.001]]), new Map(), seen);
  expect(0.25 + corrections.get(11)!).toBeCloseTo((PRIOR_KILLS * 0.25) / (200 + PRIOR_KILLS));
  expect(corrections.has(12)).toBe(false);
});

test("an item only Forever drops is added at its blended rate", () => {
  const corrections = lootCorrections(new Map(), new Map(), { 20: [30, 100] });
  expect(corrections.get(20)).toBeCloseTo(30 / (100 + PRIOR_KILLS));
});

test("a mob classic-db does not know uses Forever's rates alone", () => {
  const loot = foreverLoot(new Map([[10, 3]]), { 10: [25, 100], 20: [5, 100] });
  expect(loot.get(10)).toBeCloseTo(0.75);
  expect(loot.get(20)).toBeCloseTo(0.05);
});

test("spots land in the zone their map shows, in percent, and maps of unknown zones are left out", () => {
  const zones = zonesByMap({ 17: { ui: 1413 }, 16593: { ui: 2521 }, 9999: {} }, new Set([17, 9999]));
  expect([...zones]).toEqual([["1413", 17]]);
  const spots = zoneSpots({ 1413: [254, 898, 261, 919], 2521: [100, 100] }, zones);
  expect([...spots]).toEqual([[17, [[25.4, 89.8], [26.1, 91.9]]]]);
});
