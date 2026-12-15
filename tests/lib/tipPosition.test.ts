import { expect, test } from "bun:test";
import { TIP_MARGIN, tipLeft } from "../../src/lib/tipPosition";

test("a tooltip opens right of the pointer, or left of it when the right side has no room", () => {
  expect(tipLeft(100, 300, 1440)).toBe(118);
  expect(tipLeft(1200, 300, 1440)).toBe(888);
  expect(tipLeft(1122, 300, 1440)).toBe(1140);
});

test("when neither side of the pointer has room, the tooltip stays inside the viewport with a margin", () => {
  const vw = 390;
  const width = vw - 2 * TIP_MARGIN;
  for (const x of [0, 78, 163, 194, 317, 385]) {
    const left = tipLeft(x, width, vw);
    expect(left).toBe(TIP_MARGIN);
    expect(left + width).toBeLessThanOrEqual(vw - TIP_MARGIN);
  }
  expect(tipLeft(389, width, vw)).toBe(3);
  for (const x of [60, 200, 330]) {
    const left = tipLeft(x, 220, vw);
    expect(left).toBeGreaterThanOrEqual(TIP_MARGIN);
    expect(left + 220).toBeLessThanOrEqual(vw - TIP_MARGIN);
  }
});
