import { expect, test } from "bun:test";
import { containerCoin, expectedLoot, indexLoot, openContainers, type LootRow } from "../../scripts/world/loot";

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

test("a quest row keeps its share of the roll from the zero-chance rows", () => {
  const table = indexLoot([40, -20, 0].map((chance, item) => row({ entry: 1, item, group: 1, chance })));
  const loot = expectedLoot(table, new Map(), 1);
  expect([...loot.keys()]).toEqual([0, 2]);
  expect(loot.get(0)).toBeCloseTo(0.4);
  expect(loot.get(2)).toBeCloseTo(0.4);
});

for (const [chances, probabilities] of [
  [[15, 100, 0], [0.075, 0.925]],
  [[100, 100, 100], [1 / 3, 1 / 3, 1 / 3]],
  [[60, 60, 30], [0.4, 0.4, 0.2]],
  [[15, 85, 0], [0.15, 0.85]],
  [[120], [1]],
  [[100, -100], [0.5]],
] as const) {
  test(`one shuffled group roll for chances ${chances.join(", ")} (no quest payouts)`, () => {
    const table = indexLoot(chances.map((chance, item) => row({ entry: 1, item, group: 1, chance })));
    const loot = expectedLoot(table, new Map(), 1);
    expect(loot.size).toBe(probabilities.length);
    probabilities.forEach((p, item) => expect(loot.get(item)).toBeCloseTo(p, 12));
  });
}

test("roundoff at 100% does not trigger the overfull group limit", () => {
  const chances = [...Array<number>(25).fill(3.2), 20];
  const table = indexLoot(chances.map((chance, item) => row({ entry: 1, item, group: 1, chance })));
  expect(expectedLoot(table, new Map(), 1).get(25)).toBe(0.2);
});

test("overfull groups with more than 20 explicit rows reject unbounded enumeration", () => {
  const table = indexLoot(Array.from({ length: 21 }, (_, item) => row({ entry: 1, item, group: 1 })));
  expect(() => expectedLoot(table, new Map(), 1)).toThrow(RangeError);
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

test("containers are replaced by what opening them yields, nested ones included", () => {
  const contents = new Map([
    [30, { coin: 0, items: new Map([[10, 2], [31, 0.5]]) }],
    [31, { coin: 0, items: new Map([[11, 4]]) }],
  ]);
  const { items: opened, coin } = openContainers(new Map([[30, 0.1], [10, 1], [12, 0.2]]), contents);
  expect(coin).toBe(0);
  expect(opened.get(10)).toBeCloseTo(1.2);
  expect(opened.get(11)).toBeCloseTo(0.2);
  expect(opened.get(12)).toBeCloseTo(0.2);
  expect(opened.has(30) || opened.has(31)).toBe(false);
});

test("container coin averages valid bounds and rejects reversed bounds", () => {
  expect(containerCoin(0, 0)).toBe(0);
  expect(containerCoin(47, 302)).toBe(174.5);
  expect(() => containerCoin(100, 50)).toThrow(RangeError);
});

test("nested container coin scales with every opening, including money-only bags", () => {
  const contents = new Map([
    [30, { coin: 10, items: new Map([[31, 0.5]]) }],
    [31, { coin: 60, items: new Map<number, number>() }],
  ]);
  expect(openContainers(new Map([[30, 0.25]]), contents).coin).toBe(10);
});

test("quest-only and conditional rows are skipped", () => {
  const table = indexLoot([row({ entry: 1, item: 10, chance: -100 }), row({ entry: 1, item: 11, condition: 7 })]);
  expect(expectedLoot(table, new Map(), 1).size).toBe(0);
});
