import { expect, test } from "bun:test";
import { anglerFile, parseCatchFish, parseCatchRates } from "../../scripts/sources/azerothAngler";

test("AzerothAngler's manifest must keep its schema, and its tables their fields", () => {
  const manifest = { schema: 1, datasets: { "game.fish": { partitions: { "": { file: "data/forever/game.fish/all.1.json" } } } } };
  expect(anglerFile(manifest, "game.fish")).toBe("data/forever/game.fish/all.1.json");
  expect(() => anglerFile({ ...manifest, schema: 2 }, "game.fish")).toThrow("expected schema 1");
  expect(() => parseCatchRates({ zones: { 12: { catches: 50, skill: 1 } }, ratesByFish: {} })).toThrow("AzerothAngler zones[12]");
  expect(() => parseCatchFish([{ itemId: 6291, kind: "fish", skill: 1, spots: [{ water: "lava" }] }])).toThrow("AzerothAngler fish[0]");
});
