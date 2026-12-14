import { expect, test } from "bun:test";
import type { Rates } from "./scoring";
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
  lootTables: { 9: { coin: 10, loot: [[ITEM, 0.5]] } },
  sources: [
    mob(1, [[1, 40]], [[ITEM, 0.01]]),
    mob(2, [[2, 5]], [], [[9, 1]]),
    mob(3, [[1, 10], [3, 7]], [[200, 1]]),
    { kind: "herb", id: 4, name: "herb", skill: 1, coin: 0, zones: [[3, 2]], loot: [[ITEM, 1]], refs: [] },
  ],
};

const ONE_PER_HOUR: Rates = { mob: 1, herb: 1, ore: 1, fish: 1, pool: 1 };

test("ranks zones by spawns that can yield the item, ignoring sources that cannot", () => {
  const [crowded, lucky, empty] = targetZones(world, itemSources(world, ITEM), "spawns", true, ONE_PER_HOUR);
  expect(crowded.zone.name).toBe("Crowded");
  expect(crowded.spawns).toBe(40);
  expect(crowded.sources.map((s) => s.source.id)).toEqual([1]);
  expect(lucky.perHour).toBeCloseTo(0.5);
  expect(empty.sources.map((s) => s.source.kind)).toEqual(["herb"]);
});

test("ranks a mob's zones by its spawns there", () => {
  const zones = mobZones(world, 3, ONE_PER_HOUR);
  expect(zones.map((z) => [z.zone.name, z.spawns])).toEqual([
    ["Crowded", 10],
    ["Empty", 7],
  ]);
  expect(mobZones(world, 4, ONE_PER_HOUR)).toEqual([]);
});

test("leaves out mobs unless asked to include them", () => {
  expect(targetZones(world, itemSources(world, ITEM), "spawns", false, ONE_PER_HOUR).map((z) => z.zone.name)).toEqual(["Empty"]);
});

test("can rank by expected items per kill instead, counting shared loot tables", () => {
  expect(targetZones(world, itemSources(world, ITEM), "rate", true, ONE_PER_HOUR).map((z) => z.zone.name)).toEqual(["Empty", "Lucky", "Crowded"]);
});

test("most per hour counts each source at the rate of its kind", () => {
  // Per hour at 60 kills and 6 herb nodes: Lucky 0.5 * 60 = 30, Empty 1 * 6 = 6, Crowded 0.01 * 60 = 0.6.
  const rates: Rates = { ...ONE_PER_HOUR, mob: 60, herb: 6 };
  const zones = targetZones(world, itemSources(world, ITEM), "rate", true, rates);
  expect(zones.map((z) => [z.zone.name, z.perHour])).toEqual([
    ["Lucky", expect.closeTo(30, 6)],
    ["Empty", expect.closeTo(6, 6)],
    ["Crowded", expect.closeTo(0.6, 6)],
  ]);
  expect(zones[1].actionsPerHour).toBe(6);
});
