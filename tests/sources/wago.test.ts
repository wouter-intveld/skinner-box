import { expect, test } from "bun:test";
import { reframedZones } from "../../scripts/sources/wago";

const maps = (...rows: string[]) => ["AreaID,UiMin_0,UiMax_0,Region_0,Region_1,Region_3,Region_4", ...rows].join("\n");

test("a position moves with the map's edges, and zones in the same frame are left out", () => {
  // Zone 1 spans 1000 x 1000 yards in Classic; Forever adds 1000 yards on the left and on top.
  const moves = reframedZones(maps("1,0,1,0,0,1000,1000", "2,0,1,0,0,500,500"), maps("1,0,1,0,0,2000,2000", "2,0,1,0,0.2,500,500", "3,0,1,0,0,9,9"));
  expect([...moves.keys()]).toEqual([1]);
  expect(moves.get(1)!([0, 0])).toEqual([50, 50]);
  expect(moves.get(1)!([50, 100])).toEqual([75, 100]);
});
