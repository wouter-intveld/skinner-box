import { expect, test } from "bun:test";
import { parseForeverDb } from "../../scripts/sources/foreverDb";

const db = () => ({
  meta: { build: "2026-12-14" },
  seen: { c100: { 2589: [3, 40] } },
  gold: { 100: [57, 16, 112, 64] },
  npc: { 100: ["Kobold Vermin", null, 1, 2, 0] },
  nfac: { 19: "AH" },
  spz: { c100: { 1429: [254, 898] } },
  zbord: { 12: { ui: 1429 }, 9: {} },
  umap: { 1429: ["Elwynn Forest", 1415, 3] },
  item: { 2589: ["Linen Cloth", 1, 0, 5, 7, 5, 0, 132889] },
  iprice: { 2589: [55, 13] },
  iinfo: { 2589: [0, 20, 0, 0, 0, null] },
});

test("a forever-db file in the shape the build reads passes", () => {
  const { seen, gold, npc, zbord } = parseForeverDb(db());
  expect(seen.c100[2589]).toEqual([3, 40]);
  expect(gold[100]).toEqual({ average: 57, kills: 64 });
  expect(npc[100]).toEqual({ name: "Kobold Vermin", minLevel: 1, maxLevel: 2, rank: 0 });
  expect(zbord[9]).toEqual({ ui: null });
});

test("fields a short row leaves out are unknown, not missing", () => {
  const { npc, item } = parseForeverDb({ ...db(), npc: { 100: [] }, item: { 293714: ["Damaged Undermine Supply Crate", 1, 0] } });
  expect(npc[100]).toEqual({ name: null, minLevel: null, maxLevel: null, rank: null });
  expect(item[293714]).toEqual({ name: "Damaged Undermine Supply Crate", quality: 1, requiredLevel: 0, level: null, cls: null, sub: null, slot: null });
});

test("forever-db changes the build would misread stop it, naming the table and key", () => {
  expect(() => parseForeverDb({ ...db(), seen: { 100: { 2589: [3, 40] } } })).toThrow("forever-db seen[100]");
  expect(() => parseForeverDb({ ...db(), seen: { o5: { 2589: [3, 40] } } })).toThrow("no mob counts");
  expect(() => parseForeverDb({ ...db(), gold: { 100: ["57", 16, 112, 64] } })).toThrow("forever-db gold[100]");
  expect(() => parseForeverDb({ ...db(), umap: { 1429: [1415, 3, "Elwynn Forest"] } })).toThrow("forever-db umap[1429]");
});
