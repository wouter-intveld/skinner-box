import { expect, test } from "bun:test";
import { item } from "../fixtures";
import type { Mob } from "../../src/lib/world";
import { build, type Sources } from "../../scripts/world/build";
import type { LootRow } from "../../scripts/world/loot";

const row = (r: Partial<LootRow> & Pick<LootRow, "entry" | "item">): LootRow => ({ chance: 100, group: 0, minOrRef: 1, max: 1, condition: 0, ...r });

const PELT = 1;
const WORLD_DROP = 2;
const FEATHER = 3;
const LEATHER = 4;

/** Elwynn with a wolf that classic-db and Forever both know, and Zephras Isle with a sprite only Forever has. */
const sources: Sources = {
  classic: {
    loot: {
      creature: [row({ entry: 100, item: PELT, chance: 50 }), row({ entry: 100, item: 9, minOrRef: -9 })],
      reference: [row({ entry: 9, item: WORLD_DROP, chance: 10 })],
      item: [],
      gameobject: [],
      fishing: [],
      skinning: [],
    },
    items: new Map([[PELT, item(10)], [WORLD_DROP, item(20)]]),
    openable: [],
    creatures: [{ id: 100, name: "Wolf", faction: 1, lootId: 100, skinId: 0, money: 10, level: [5, 6], elite: false }],
    respawn: new Map([[100, 120]]),
    regular: new Set([100]),
    objects: [],
    appearances: [],
    fishingSkill: new Map(),
  },
  pfQuest: {
    zoneNames: new Map([[12, "Elwynn Forest"]]),
    creatures: new Map([[100, new Map([[12, [[10, 20], [30, 40]]]])]]),
    friendly: new Set(),
    objects: new Map(),
  },
  wago: {
    reframed: new Map(),
    hostile: new Set([1]),
    peaceful: new Set(),
    gathering: new Map(),
    areas: new Map([[16593, { parent: 0, name: "Zephras Isle" }]]),
    overlays: [],
  },
  forever: {
    meta: { build: "test" },
    seen: { c100: { [PELT]: [80, 80] }, c200: { [FEATHER]: [10, 40] } },
    gold: {},
    npc: { 200: { name: "Sprite", minLevel: 1, maxLevel: 2, rank: 0 } },
    nfac: {},
    spz: { c200: { 2521: [500, 250] } },
    zbord: { 12: { ui: 1429 }, 16593: { ui: 2521 } },
    umap: { 1429: { type: 3 }, 2521: { type: 3 } },
    item: { [FEATHER]: { name: "Feather", quality: 1, requiredLevel: 1, level: 1, cls: 7, sub: 0, slot: 0 } },
    iprice: { [FEATHER]: { sell: 5 } },
    iinfo: {},
  },
  angler: { rates: { zones: {}, ratesByFish: {} }, fish: [] },
};

test("a creature both sources know blends its own drops and keeps its shared tables", () => {
  const { world, spawns, counts } = build(sources);
  const wolf = world.sources.find((s): s is Mob => s.kind === "mob" && s.id === 100)!;
  // 50% counts as 20 kills next to 80 of 80: (80 + 10) / 100.
  expect(wolf.loot).toEqual([[PELT, 0.9]]);
  expect(wolf.refs).toEqual([[9, 1]]);
  expect(world.lootTables[9].loot).toEqual([[WORLD_DROP, 0.1]]);
  expect(wolf).toMatchObject({ coin: 10, hostile: true, respawn: 120, zones: [[12, 2]] });
  expect(spawns.get(12)).toEqual({ "mob:100": [[10, 20], [30, 40]] });
  expect(counts).toMatchObject({ mobs: 2, blendedMobs: 1, pfQuestCreatures: 1 });
});

test("a creature only Forever has gets Forever's rates, items and zone, marked as new in Forever", () => {
  const { world, spawns } = build(sources);
  const sprite = world.sources.find((s) => s.id === 200)!;
  expect(sprite).toMatchObject({ name: "Sprite", level: [1, 2], loot: [[FEATHER, 0.25]], refs: [], zones: [[16593, 1]] });
  expect(world.zones).toEqual([
    { id: 12, name: "Elwynn Forest" },
    { id: 16593, name: "Zephras Isle", forever: true },
  ]);
  expect(world.items[FEATHER]).toMatchObject({ name: "Feather", vendor: 5 });
  expect(spawns.get(16593)).toEqual({ "mob:200": [[50, 25]] });
});

test("pfQuest's positions move onto the map of a zone Forever redrew, and forever-db's stay", () => {
  const shift = new Map([12, 16593].map((zone) => [zone, ([x, y]: [number, number]): [number, number] => [x + 5, y - 5]]));
  const { spawns } = build({ ...sources, wago: { ...sources.wago, reframed: shift } });
  expect(spawns.get(12)).toEqual({ "mob:100": [[15, 15], [35, 35]] });
  expect(spawns.get(16593)).toEqual({ "mob:200": [[50, 25]] });
});

test("an item no source describes stops the build", () => {
  const undescribed: Sources = { ...sources, forever: { ...sources.forever, item: {} } };
  expect(() => build(undescribed)).toThrow(`item ${FEATHER} drops, but neither`);
});

test("a creature without a regular spawn is unranked, unless Forever players killed one classic-db does not place", () => {
  const unranked = (classic: Partial<Sources["classic"]>, kills: number) => {
    const { world } = build({ ...sources, classic: { ...sources.classic, regular: new Set(), ...classic }, forever: { ...sources.forever, seen: { c100: { [PELT]: [kills, kills] } } } });
    return (world.sources.find((s) => s.id === 100) as Mob).unranked ?? false;
  };
  const unplaced = { respawn: new Map<number, number>() };
  expect(unranked(unplaced, 5)).toBe(true);
  expect(unranked(unplaced, 80)).toBe(false);
  // Its only spawn belongs to an event, so kills during the event do not make it regular.
  expect(unranked({}, 80)).toBe(true);
});

test("nodes carry how many appear per hour in the zone their pool names, and an average spot elsewhere", () => {
  const object = (id: number, name: string) => ({ id, name, type: 3, data: [5, id, 0, 0] as [number, number, number, number] });
  const spots = (zone: number, n: number): [number, [number, number][]] => [zone, Array.from({ length: n }, () => [1, 1])];
  const { world, counts } = build({
    ...sources,
    classic: {
      ...sources.classic,
      loot: { ...sources.classic.loot, gameobject: [1, 2, 3].map((id) => row({ entry: id, item: PELT })) },
      objects: [object(1, "Silverleaf"), object(2, "Silverleaf"), object(3, "Earthroot")],
      appearances: [{ place: "Silverleaf - Elwynn Forest - subzone 1", object: 1, perHour: 6 }, { place: "The Deadmines", object: 1, perHour: 99 }],
    },
    pfQuest: { ...sources.pfQuest, objects: new Map([[1, new Map([spots(12, 8)])], [2, new Map([spots(12, 4)])], [3, new Map([spots(12, 2)])]]) },
    wago: { ...sources.wago, gathering: new Map([[5, { kind: "herb", skill: 1 }]]) },
  });
  const zonesOf = (id: number) => world.sources.find((s) => s.kind === "herb" && s.id === id)!.zones;
  // Both Silverleaf objects share six an hour over twelve spots; Earthroot has no pool, so its spots count as average.
  expect([1, 2, 3].map(zonesOf)).toEqual([[[12, 8, 4]], [[12, 4, 2]], [[12, 2, 1]]]);
  expect(counts).toMatchObject({ nodes: 3, limitedNodes: 1 });
});

test("a skinnable creature keeps its skins apart from its drops, and the skins' items are described", () => {
  const { world, counts } = build({
    ...sources,
    classic: {
      ...sources.classic,
      loot: { ...sources.classic.loot, skinning: [row({ entry: 50, item: LEATHER, chance: 50, max: 3 })] },
      items: new Map([...sources.classic.items, [LEATHER, item(15)]]),
      creatures: [{ ...sources.classic.creatures[0], skinId: 50 }],
    },
  });
  const wolf = world.sources.find((s): s is Mob => s.kind === "mob" && s.id === 100)!;
  // Half the corpses hold one to three: one on average.
  expect(wolf.skin).toEqual([[LEATHER, 1]]);
  expect(wolf.loot).toEqual([[PELT, 0.9]]);
  expect(world.items[LEATHER]).toMatchObject({ vendor: 15 });
  expect(counts.skinnableMobs).toBe(1);
  expect(build(sources).world.sources.find((s) => s.id === 100)).not.toHaveProperty("skin");
});
