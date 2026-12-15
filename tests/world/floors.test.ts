import { expect, test } from "bun:test";
import { FLOORS, checkFloors } from "../../scripts/world/floors";

test("counts below their floors stop the build, naming each with both numbers", () => {
  expect(() => checkFloors(FLOORS)).not.toThrow();
  expect(() => checkFloors({ ...FLOORS, mobs: 0, blendedFishing: 3 })).toThrow(`mobs 0 < ${FLOORS.mobs}, blendedFishing 3 < ${FLOORS.blendedFishing}`);
});
