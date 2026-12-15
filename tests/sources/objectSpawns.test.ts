import { expect, test } from "bun:test";
import { objectAppearances } from "../../scripts/sources/objectSpawns";

type Values = (string | number)[][];
const table = (name: string, columns: string[], values: Values) =>
  `CREATE TABLE \`${name}\` (\n${columns.map((c) => `  \`${c}\` text`).join(",\n")}\n) ENGINE=MyISAM;\n` +
  (values.length ? `INSERT INTO \`${name}\` VALUES ${values.map((v) => `(${v.map((x) => (typeof x === "string" ? `'${x}'` : x)).join(",")})`).join(",")};\n` : "");

/** A dump where every spawn comes back once an hour, so an object's hourly number is the number of its spots that are up. */
function dump(t: { spawns: Values; pools?: Values; nesting?: Values; pooled?: Values; groups?: Values; picks?: Values; grouped?: Values }) {
  return (
    table("gameobject", ["guid", "id", "map", "spawntimesecsmin", "spawntimesecsmax"], t.spawns.map(([guid, id, seconds = 3600, map = 0]) => [guid, id, map, seconds, seconds])) +
    table("pool_template", ["entry", "max_limit", "description"], t.pools ?? []) +
    table("pool_pool", ["pool_id", "mother_pool"], t.nesting ?? []) +
    table("pool_gameobject", ["guid", "pool_entry", "chance"], t.pooled ?? []) +
    table("spawn_group", ["Id", "Name", "Type", "MaxCount", "WorldState", "WorldStateExpression"], t.groups ?? []) +
    table("spawn_group_entry", ["Id", "Entry", "Chance"], t.picks ?? []) +
    table("spawn_group_spawn", ["Id", "Guid"], t.grouped ?? [])
  );
}

function totals(sql: string, entries = new Map<number, number[]>()) {
  const sums: Record<string, number> = {};
  for (const { place, object, perHour } of objectAppearances(sql, entries)) sums[`${place}:${object}`] = (sums[`${place}:${object}`] ?? 0) + perHour;
  return sums;
}

test("a pool keeps its limit of spots up, whatever their number", () => {
  const sql = dump({ spawns: [[1, 7], [2, 7], [3, 7], [4, 7]], pools: [[50, 2, "Goldthorn - Stranglehorn Vale"]], pooled: [[1, 50, 0], [2, 50, 0], [3, 50, 0], [4, 50, 0]] });
  expect(totals(sql)).toEqual({ "Goldthorn - Stranglethorn Vale:7": 2 });
});

test("spots that pick one of several veins share their mother pool's limit, and the rare vein keeps its chance", () => {
  const sql = dump({
    spawns: [[1, 7], [2, 8], [3, 7], [4, 8]],
    pools: [[50, 1, "spot"], [51, 1, "spot"], [60, 1, "Mineral nodes - Duskwood"]],
    nesting: [[50, 60], [51, 60]],
    pooled: [[1, 50, 0], [2, 50, 10], [3, 51, 0], [4, 51, 10]],
  });
  const found = totals(sql);
  expect(found["Mineral nodes - Duskwood:7"]).toBeCloseTo(0.9);
  expect(found["Mineral nodes - Duskwood:8"]).toBeCloseTo(0.1);
});

test("a spawn group keeps MaxCount spots up and picks its object by chance; groups of creatures and events are left out", () => {
  const sql = dump({
    spawns: [[1, 0], [2, 0], [3, 9], [4, 9]],
    groups: [[70, "Silithus - Ore", 1, 1, 0, 0], [71, "Silithus - Lotus", 1, 1, 0, 0], [72, "Event", 1, 1, 2099, 0], [73, "Creatures", 0, 1, 0, 0]],
    picks: [[70, 7, 0], [70, 8, 5]],
    grouped: [[70, 1], [70, 2], [71, 3], [71, 4], [72, 3], [73, 3]],
  });
  const found = totals(sql, new Map([[1, [7, 8]], [2, [7, 8]]]));
  expect(Object.keys(found).sort()).toEqual(["Silithus - Lotus:9", "Silithus - Ore:7", "Silithus - Ore:8"]);
  expect(found["Silithus - Ore:7"]).toBeCloseTo(0.95);
  expect(found["Silithus - Ore:8"]).toBeCloseTo(0.05);
  expect(found["Silithus - Lotus:9"]).toBeCloseTo(1);
});

test("a pooled spawn with the placeholder time uses the time open-world groups give the same object, or the common one", () => {
  const sql = dump({
    spawns: [[1, 7, 1200], [2, 7, 300], [3, 8, 300], [4, 7, 86400, 229]],
    groups: [[70, "Silithus", 1, 1, 0, 0], [71, "Blackrock Spire", 1, 1, 0, 0]],
    grouped: [[70, 1], [71, 4]],
    pools: [[50, 1, "Winterspring"], [51, 1, "Winterspring"]],
    pooled: [[2, 50, 0], [3, 51, 0]],
  });
  expect(totals(sql)).toEqual({ "Silithus:7": 3, "Winterspring:7": 3, "Winterspring:8": 8 });
});
