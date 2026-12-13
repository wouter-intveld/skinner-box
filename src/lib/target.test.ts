import { expect, test } from "bun:test";
import { itemSources, mobZones, targetZones } from "./target";
import type { Item, Source, World } from "./world";

const ITEM = 100;
const mob = (id: number, zones: Source["zones"], loot: Source["loot"], refs: Source["refs"] = []): Source => ({
  kind: "mob",
  id,
  name: `mob ${id}`,
  level: [10, 12],
  elite: false,
  hostile: true,
  coin: 0,
  zones,
  loot,
  refs,
});

const world: World = {
  source: "test",
  zones: [
    { id: 1, name: "Crowded" },
    { id: 2, name: "Lucky" },
    { id: 3, name: "Empty" },
  ],
  items: { [ITEM]: {} as Item },
  lootTables: { 9: [[ITEM, 0.5]] },
  sources: [
    mob(1, [[1, 40]], [[ITEM, 0.01]]),
    mob(2, [[2, 5]], [], [[9, 1]]),
    mob(3, [[1, 10], [3, 7]], [[200, 1]]),
    { kind: "herb", id: 4, name: "herb", skill: 1, zones: [[3, 2]], loot: [[ITEM, 1]], refs: [] },
  ],
};

test("ranks zones by spawns that can yield the item, ignoring sources that cannot", () => {
  const [crowded, lucky, empty] = targetZones(world, itemSources(world, ITEM), "spawns", true);
  expect(crowded.zone.name).toBe("Crowded");
  expect(crowded.spawns).toBe(40);
  expect(crowded.sources.map((s) => s.source.id)).toEqual([1]);
  expect(lucky.perAction).toBeCloseTo(0.5);
  expect(empty.sources.map((s) => s.source.kind)).toEqual(["herb"]);
});

test("ranks a mob's zones by its spawns there", () => {
  const zones = mobZones(world, 3);
  expect(zones.map((z) => [z.zone.name, z.spawns])).toEqual([
    ["Crowded", 10],
    ["Empty", 7],
  ]);
  expect(mobZones(world, 4)).toEqual([]);
});

test("leaves out mobs unless asked to include them", () => {
  expect(targetZones(world, itemSources(world, ITEM), "spawns", false).map((z) => z.zone.name)).toEqual(["Empty"]);
});

test("can rank by expected items per kill instead, counting shared loot tables", () => {
  expect(targetZones(world, itemSources(world, ITEM), "rate", true).map((z) => z.zone.name)).toEqual(["Empty", "Lucky", "Crowded"]);
});
