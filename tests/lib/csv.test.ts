import { expect, test } from "bun:test";
import { csv } from "../../src/lib/csv";

test("a CSV keeps the wanted columns and names the missing ones", () => {
  const text = 'ID,Name,ParentAreaID\n1,"Dun Morogh, east",0\n';
  expect(csv(text, ["ID", "Name"])).toEqual([{ ID: "1", Name: "Dun Morogh, east" }]);
  expect(() => csv(text, ["ID", "ParentArea"], "AreaTable")).toThrow("AreaTable: missing columns ParentArea");
});
