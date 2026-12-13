import { expect, test } from "bun:test";
import { expectedLoot, indexLoot, type LootRow } from "./loot";

const row = (r: Partial<LootRow> & Pick<LootRow, "entry" | "item">): LootRow => ({
  chance: 100,
  group: 0,
  minOrRef: 1,
  max: 1,
  condition: 0,
  ...r,
});

test("ungrouped rows roll independently with their average stack size", () => {
  const table = indexLoot([row({ entry: 1, item: 10, chance: 50, minOrRef: 1, max: 3 }), row({ entry: 1, item: 11, chance: 5 })]);
  const loot = expectedLoot(table, new Map(), 1);
  expect(loot.get(10)).toBeCloseTo(1);
  expect(loot.get(11)).toBeCloseTo(0.05);
});

test("zero-chance group rows share what explicit rows leave", () => {
  const table = indexLoot([
    row({ entry: 1, item: 10, group: 1, chance: 40 }),
    row({ entry: 1, item: 11, group: 1, chance: 0 }),
    row({ entry: 1, item: 12, group: 1, chance: 0 }),
  ]);
  const loot = expectedLoot(table, new Map(), 1);
  expect(loot.get(10)).toBeCloseTo(0.4);
  expect(loot.get(11)).toBeCloseTo(0.3);
  expect(loot.get(12)).toBeCloseTo(0.3);
});

test("references expand with their chance and roll count", () => {
  const table = indexLoot([row({ entry: 1, item: 0, chance: 10, minOrRef: -500, max: 2 })]);
  const refs = indexLoot([row({ entry: 500, item: 20, group: 1, chance: 0 }), row({ entry: 500, item: 21, group: 1, chance: 0 })]);
  const loot = expectedLoot(table, refs, 1);
  expect(loot.get(20)).toBeCloseTo(0.1);
  expect(loot.get(21)).toBeCloseTo(0.1);
});

test("shared references are recorded with their expected rolls instead of expanded", () => {
  const table = indexLoot([
    row({ entry: 1, item: 10, chance: 50 }),
    row({ entry: 1, item: 0, chance: 10, minOrRef: -500, max: 2 }),
  ]);
  const refs = indexLoot([row({ entry: 500, item: 20 })]);
  const shared = new Map<number, number>();
  const loot = expectedLoot(table, refs, 1, shared);
  expect([...loot]).toEqual([[10, 0.5]]);
  expect(shared.get(500)).toBeCloseTo(0.2);
});

test("quest-only and conditional rows are skipped", () => {
  const table = indexLoot([row({ entry: 1, item: 10, chance: -100 }), row({ entry: 1, item: 11, condition: 7 })]);
  expect(expectedLoot(table, new Map(), 1).size).toBe(0);
});
