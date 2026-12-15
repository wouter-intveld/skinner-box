import { expect, test } from "bun:test";
import { csv, rows } from "../../scripts/sources/sql";

const create = "CREATE TABLE `t` (\n  `id` int(11) NOT NULL,\n  `name` text,\n  `n` int(11)\n) ENGINE=MyISAM;\n";
const dump = (values: string) => create + "INSERT INTO `t` VALUES " + values;
const ALL = ["id", "name", "n"];

test("parses strings with escaped quotes, NULL and several rows", () => {
  expect(rows(dump("(1,'it\\'s',NULL),(2,'b',7);"), "t", ALL)).toEqual([
    { id: 1, name: "it's", n: 0 },
    { id: 2, name: "b", n: 7 },
  ]);
});

test("throws when the input ends inside a quoted value", () => {
  expect(() => rows(dump("(1,'unterminated"), "t", ALL)).toThrow(/table t.*offset \d+/);
});

test("throws when the input ends inside an unquoted value", () => {
  expect(() => rows(dump("(1,'a',12"), "t", ALL)).toThrow(/table t.*offset \d+/);
});

test("throws when a row has fewer values than the table has columns", () => {
  expect(() => rows(dump("(1,'a');"), "t", ALL)).toThrow(/table t.*offset \d+/);
});

test("keeps only the wanted columns and names every wanted column the table lacks", () => {
  expect(rows(dump("(1,'a',7);"), "t", ["n", "id"])).toEqual([{ n: 7, id: 1 }]);
  expect(() => rows(dump("(1,'a',7);"), "t", ["id", "Name", "count"])).toThrow("table t: missing columns Name, count");
});

test("a CSV keeps the wanted columns and names the missing ones", () => {
  const text = 'ID,Name,ParentAreaID\n1,"Dun Morogh, east",0\n';
  expect(csv(text, ["ID", "Name"])).toEqual([{ ID: "1", Name: "Dun Morogh, east" }]);
  expect(() => csv(text, ["ID", "ParentArea"], "AreaTable")).toThrow("AreaTable: missing columns ParentArea");
});
