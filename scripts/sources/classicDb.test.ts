import { expect, test } from "bun:test";
import { regularCreatures, respawnTimes, spawnEntries } from "./classicDb";

const table = (name: string, columns: string[], values: string) =>
  `CREATE TABLE \`${name}\` (\n${columns.map((c) => `  \`${c}\` int`).join(",\n")}\n) ENGINE=MyISAM;\nINSERT INTO \`${name}\` VALUES ${values};\n`;
const creatures = (values: string) => table("creature", ["guid", "id", "spawntimesecsmin", "spawntimesecsmax"], values);

test("respawn times average respawns per hour, so a timer of days does not hide the other spawns", () => {
  // 12 and practically 0 respawns an hour average to 6: one per 600 seconds.
  expect(respawnTimes(creatures("(1,7,300,300),(2,7,90000000,90000000)"), "creature", new Map()).get(7)).toBe(600);
});

test("a spawn that picks one of two entries counts half for each, and a spawn without a timer uses the default", () => {
  const times = respawnTimes(creatures("(1,0,300,300),(2,9,0,0)"), "creature", new Map([[1, [7, 8]]]));
  expect([...times]).toEqual([[7, 600], [8, 600], [9, 300]]);
});

const groups = (values: string) => table("spawn_group", ["Id", "Type", "WorldState", "WorldStateExpression"], values);

test("creature spawns take entries from creature groups only, since object guids overlap", () => {
  const sql =
    table("creature_spawn_entry", ["guid", "entry"], "(1,7)") +
    groups("(50,0,0,0),(60,1,0,0)") +
    table("spawn_group_entry", ["Id", "Entry"], "(50,8),(60,99)") +
    table("spawn_group_spawn", ["Id", "Guid"], "(50,1),(60,1)");
  expect(spawnEntries(sql, "creature")).toEqual(new Map([[1, [7, 8]]]));
});

test("only a spawn outside events and world states, or at night, makes a creature regular", () => {
  const sql =
    creatures("(1,1,300,300),(2,2,300,300),(3,3,300,300),(4,4,300,300),(5,5,300,300),(6,6,300,300),(7,7,300,300)") +
    table("game_event", ["entry", "occurence", "linkedTo"], "(10,1440,0),(20,525600,0),(30,1440,20)") +
    table("game_event_creature", ["guid", "event"], "(2,10),(3,20),(4,-20),(5,30)") +
    groups("(50,0,2099,0),(60,1,2099,0)") +
    table("spawn_group_spawn", ["Id", "Guid"], "(50,6),(60,7)");
  expect([...regularCreatures(sql, new Map())]).toEqual([1, 2, 4, 7]);
});
