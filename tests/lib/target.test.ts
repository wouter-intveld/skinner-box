import { expect, test } from "bun:test";
import type { Rates } from "../../src/lib/scoring";
import { fishingNeeded, itemFarm, itemSources, mobZones, targetZones } from "../../src/lib/target";
import type { Item, Source, World } from "../../src/lib/world";

const ITEM = 100;
const mob = (id: number, zones: Source["zones"], loot: Source["loot"], refs: Source["refs"] = []): Source => ({
  kind: "mob",
  id,
  name: `mob ${id}`,
  level: [10, 12],
  elite: false,
  hostile: true,
  respawn: 1,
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
    { kind: "herb", id: 4, name: "herb", skill: 1, coin: 0, zones: [[3, 2, 3600]], loot: [[ITEM, 1]], refs: [] },
  ],
};

const ONE_PER_HOUR: Rates = { mob: 1, skin: 1, herb: 1, ore: 1, fish: 1, pool: 1 };
const FISHING = 300;
const farmed = (w: World, item: number, mobs = true) => itemFarm(itemSources(w, item), mobs).sources;

test("ranks zones by spawns that can yield the item, ignoring sources that cannot", () => {
  const [crowded, lucky, empty] = targetZones(world, farmed(world, ITEM), "spawns", ONE_PER_HOUR, FISHING);
  expect(crowded.zone.name).toBe("Crowded");
  expect(crowded.spawns).toBe(40);
  expect(crowded.sources.map((s) => s.source.id)).toEqual([1]);
  expect(lucky.perHour).toBeCloseTo(0.5);
  expect(empty.sources.map((s) => s.source.kind)).toEqual(["herb"]);
});

test("a target's mobs count at the kills their spawns allow, and nodes at their own rate", () => {
  const slow: World = { ...world, sources: world.sources.map((s) => (s.kind === "mob" ? { ...s, respawn: 3600 } : s)) };
  const rates: Rates = { ...ONE_PER_HOUR, mob: 60 };
  const lucky = targetZones(slow, farmed(slow, ITEM), "spawns", rates, FISHING).find((z) => z.zone.name === "Lucky")!;
  // Five spawns back once an hour each allow 5 kills, at 0.5 of the item per kill.
  expect(lucky.respawnLimited).toBe(true);
  expect(lucky.actionsPerHour).toBeCloseTo(5);
  expect(lucky.perHour).toBeCloseTo(2.5);
  const [crowdedForMob] = mobZones(slow, 3, rates);
  expect(crowdedForMob.actionsPerHour).toBeCloseTo(10);
  expect(crowdedForMob.respawnLimited).toBe(true);
  expect(mobZones(world, 3, rates)[0].respawnLimited).toBe(false);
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
  expect(targetZones(world, farmed(world, ITEM, false), "spawns", ONE_PER_HOUR, FISHING).map((z) => z.zone.name)).toEqual(["Empty"]);
});

test("can rank by expected items per kill instead, counting shared loot tables", () => {
  expect(targetZones(world, farmed(world, ITEM), "rate", ONE_PER_HOUR, FISHING).map((z) => z.zone.name)).toEqual(["Empty", "Lucky", "Crowded"]);
});

test("most per hour counts each source at the rate of its kind", () => {
  // Per hour at 60 kills and 6 herb nodes: Lucky 0.5 * 60 = 30, Empty 1 * 6 = 6, Crowded 0.01 * 60 = 0.6.
  const rates: Rates = { ...ONE_PER_HOUR, mob: 60, herb: 6 };
  const zones = targetZones(world, farmed(world, ITEM), "rate", rates, FISHING);
  expect(zones.map((z) => [z.zone.name, z.perHour])).toEqual([
    ["Lucky", expect.closeTo(30, 6)],
    ["Empty", expect.closeTo(6, 6)],
    ["Crowded", expect.closeTo(0.6, 6)],
  ]);
  expect(zones[1].actionsPerHour).toBe(6);
});

// A Lightning Eel-style item: open water that needs 330 in Steppes, a pool in Steppes (fishing 330), and the same pool
// in Shallows, which needs 300.
const EEL = 300;
const waters: World = {
  source: "test",
  zones: [
    { id: 1, name: "Steppes", fishing: 330 },
    { id: 2, name: "Shallows", fishing: 300 },
  ],
  items: { [EEL]: {} as Item },
  lootTables: {},
  sources: [
    { kind: "fish", id: 10, name: "Steppes water", skill: 330, coin: 0, zones: [[1, 1]], loot: [[EEL, 0.5]], refs: [] },
    { kind: "pool", id: 20, name: "Eel school", catches: 4, coin: 0, zones: [[1, 3], [2, 2]], loot: [[EEL, 4]], refs: [] },
  ],
};

const eelZones = (skill: number) => targetZones(waters, farmed(waters, EEL, false), "rate", ONE_PER_HOUR, skill);
const sourcesIn = (zones: ReturnType<typeof eelZones>) => zones.map((z) => [z.zone.name, z.sources.map((s) => s.source.name)]);

test("open water below its skill and pools in zones above the fishing skill yield nothing", () => {
  expect(sourcesIn(eelZones(300))).toEqual([["Shallows", ["Eel school"]]]);
});

test("names the lowest fishing skill that reaches a source when the skill reaches none", () => {
  const found = itemSources(waters, EEL);
  // The Shallows pool needs 300, the Steppes water and pool 330.
  expect(fishingNeeded(waters, found, 299)).toBe(300);
  expect(fishingNeeded(waters, found, 300)).toBeUndefined();
  const open = found.filter((s) => s.source.kind === "fish");
  expect(fishingNeeded(waters, open, 300)).toBe(330);
  // Sources a fishing skill cannot change, or none at all, need no skill.
  expect(fishingNeeded(world, itemSources(world, ITEM), 0)).toBeUndefined();
  expect(fishingNeeded(waters, [], 0)).toBeUndefined();
});

test("open water counts per cast at the catch chance of the fishing skill", () => {
  // At 375 the area catches on (375 - 330 + 5) % = 50% of casts, so 0.5 eels per catch is 0.25 per cast.
  const steppes = eelZones(375).find((z) => z.zone.name === "Steppes")!;
  const water = steppes.sources.find((s) => s.source.kind === "fish")!;
  expect(water.catches).toBeCloseTo(0.5);
  expect(water.unitsPerAction).toBeCloseTo(0.25);
  expect(sourcesIn(eelZones(375))).toEqual([
    ["Shallows", ["Eel school"]],
    ["Steppes", ["Eel school", "Steppes water"]],
  ]);
});

test("a mob without a regular spawn counts only for an item nothing else yields", () => {
  const summoned = { ...mob(9, [[3, 1]], [[ITEM, 1]]), unranked: true } as Source;
  const zonesOf = (sources: Source[]) => {
    const w: World = { ...world, sources };
    return targetZones(w, farmed(w, ITEM), "rate", ONE_PER_HOUR, FISHING).map((z) => z.zone.id);
  };
  expect(zonesOf([summoned, mob(1, [[1, 4]], [[ITEM, 0.1]])])).toEqual([1]);
  expect(zonesOf([summoned])).toEqual([3]);
});

test("the rates and the mob choice of an item farm follow the sources it counts", () => {
  const [herb] = world.sources.filter((s) => s.kind === "herb");
  const regular = mob(1, [[1, 4]], [[ITEM, 0.1]]);
  const summoned = { ...mob(9, [[3, 1]], [[ITEM, 1]]), unranked: true } as Source;
  const controls = (sources: Source[], mobs: boolean) => {
    const { kinds, mobsOptional } = itemFarm(itemSources({ ...world, sources }, ITEM), mobs);
    return { kinds, mobsOptional };
  };
  expect(controls([regular, herb], false)).toEqual({ kinds: ["herb"], mobsOptional: true });
  expect(controls([regular, herb], true)).toEqual({ kinds: ["mob", "herb"], mobsOptional: true });
  // Only mobs yield it, so they count without being asked for.
  expect(controls([regular], false)).toEqual({ kinds: ["mob"], mobsOptional: false });
  expect(controls([summoned], false)).toEqual({ kinds: ["mob"], mobsOptional: false });
  // A mob that is not counted needs no rate.
  expect(controls([summoned, herb], true)).toEqual({ kinds: ["herb"], mobsOptional: true });
});

test("a mob whose skins yield the item is farmed by skinning, at the skinning rate", () => {
  const LEATHER = 400;
  const skinned = { ...mob(5, [[2, 6]], [[LEATHER, 0.1]]), skin: [[LEATHER, 1.5]] } as Source;
  const w: World = { ...world, items: { ...world.items, [LEATHER]: {} as Item }, sources: [skinned] };
  const found = itemSources(w, LEATHER);
  expect(found.map(({ farm, units }) => [farm, units])).toEqual([["skin", expect.closeTo(1.6, 6)]]);
  expect(itemFarm(found, false).kinds).toEqual(["skin"]);
  const [lucky] = targetZones(w, found, "rate", { ...ONE_PER_HOUR, skin: 20 }, FISHING);
  expect(lucky.perHour).toBeCloseTo(32);
  expect(lucky.sources[0]).toMatchObject({ farm: "skin", skin: [[LEATHER, 1.5]] });
  // The same mob farmed for an item it only drops counts as a mob.
  expect(itemSources({ ...w, items: { ...w.items, 200: {} as Item }, sources: [{ ...skinned, loot: [[200, 1]] } as Source] }, 200)[0].farm).toBe("mob");
});

test("skinned mobs count without asking even when pools yield the item, unlike mobs that only drop it", () => {
  const skin: Source["loot"] = [[ITEM, 1]];
  const skinned = { ...mob(5, [[2, 6]], []), skin } as Source;
  const summoned = { ...mob(6, [[2, 1]], []), skin, unranked: true } as Source;
  const pool: Source = { kind: "pool", id: 7, name: "wreckage", catches: 3, coin: 0, zones: [[1, 2]], loot: [[ITEM, 0.1]], refs: [] };
  const found = itemSources({ ...world, sources: [skinned, summoned, mob(1, [[1, 4]], [[ITEM, 0.1]]), pool] }, ITEM);
  const ids = (mobs: boolean) => itemFarm(found, mobs).sources.map((s) => s.source.id);
  expect(ids(false)).toEqual([5, 7]);
  expect(ids(true)).toEqual([5, 1, 7]);
  expect(itemFarm(found, false)).toMatchObject({ kinds: ["skin", "pool"], mobsOptional: true });
});
