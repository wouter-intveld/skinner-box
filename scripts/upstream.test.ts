import { expect, test } from "bun:test";
import { FLOORS, anglerFile, checkFloors, parseCatchFish, parseCatchRates, parseForeverDb } from "./upstream";

const db = () => ({
  meta: { build: "2026-12-14" },
  seen: { c100: { 2589: [3, 40] } },
  gold: { 100: [57, 16, 112, 64] },
  npc: { 100: ["Kobold Vermin", null, 1, 2, 0] },
  nfac: { 19: "AH" },
  spz: { c100: { 1429: [254, 898] } },
  zbord: { 12: { ui: 1429, m: [[0, 0, 1000, 0, 1000, 1000]] }, 9: {} },
  umap: { 1429: ["Elwynn Forest", 1415, 3] },
  item: { 2589: ["Linen Cloth", 1, 0, 5, 7, 5, 0, 132889] },
  iprice: { 2589: [55, 13] },
  iinfo: { 2589: [0, 20, 0, 0, 0, null] },
});

test("a forever-db file in the shape the build reads passes", () => {
  expect(parseForeverDb(db()).seen.c100[2589]).toEqual([3, 40]);
});

test("forever-db changes the build would misread stop it, naming the table and key", () => {
  expect(() => parseForeverDb({ ...db(), seen: { 100: { 2589: [3, 40] } } })).toThrow("forever-db seen[100]");
  expect(() => parseForeverDb({ ...db(), seen: { o5: { 2589: [3, 40] } } })).toThrow("no mob counts");
  expect(() => parseForeverDb({ ...db(), gold: { 100: ["57", 16, 112, 64] } })).toThrow("forever-db gold[100]");
  expect(() => parseForeverDb({ ...db(), umap: { 1429: [1415, 3, "Elwynn Forest"] } })).toThrow("forever-db umap[1429]");
});

test("AzerothAngler's manifest must keep its schema, and its tables their fields", () => {
  const manifest = { schema: 1, datasets: { "game.fish": { partitions: { "": { file: "data/forever/game.fish/all.1.json" } } } } };
  expect(anglerFile(manifest, "game.fish")).toBe("data/forever/game.fish/all.1.json");
  expect(() => anglerFile({ ...manifest, schema: 2 }, "game.fish")).toThrow("expected schema 1");
  expect(() => parseCatchRates({ zones: { 12: { catches: 50, skill: 1 } }, ratesByFish: {} })).toThrow("AzerothAngler zones[12]");
  expect(() => parseCatchFish([{ itemId: 6291, kind: "fish", skill: 1, spots: [{ water: "lava" }] }])).toThrow("AzerothAngler fish[0]");
});

test("counts below their floors stop the build, naming each with both numbers", () => {
  expect(() => checkFloors(FLOORS)).not.toThrow();
  expect(() => checkFloors({ ...FLOORS, mobs: 0, blendedFishing: 3 })).toThrow(`mobs 0 < ${FLOORS.mobs}, blendedFishing 3 < ${FLOORS.blendedFishing}`);
});
