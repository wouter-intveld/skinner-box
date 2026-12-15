import { expect, test } from "bun:test";
import { itemGoldPerHour } from "../../src/lib/scoring";
import { forSession, formatCount, parseMinutes } from "../../src/lib/session";
import type { Item } from "../../src/lib/world";

// itemGoldPerHour reads only these two fields.
const cloth = { vendor: 10, soulbound: false } as Item;
// 5 units an hour, of which the 24h volume lets 2 sell on the AH: 2 × 950 + 3 × 10.
const capped = itemGoldPerHour(cloth, 5, { ask: 1000, sold24: 1000, vol24: 48 }).goldPerHour;

test("scales the capped hourly value to a session without rounding", () => {
  expect(capped).toBeCloseTo(1930);
  expect(forSession(capped, 15)).toBeCloseTo(482.5);
  expect(forSession(capped, 30)).toBeCloseTo(965);
  expect(forSession(capped, 60)).toBeCloseTo(1930);
  expect(forSession(capped, 1440)).toBeCloseTo(46320);
});

test("planned actions follow the session length", () => {
  expect(forSession(60, 30)).toBe(30);
  expect(forSession(45, 20)).toBe(15);
});

test("expected counts show one decimal at most, zero as 0 and tiny amounts as <0.1", () => {
  expect(formatCount(0)).toBe("0");
  expect(formatCount(forSession(0.06, 30))).toBe("<0.1");
  expect(formatCount(0.03)).toBe("<0.1");
  expect(formatCount(0.1)).toBe("0.1");
  expect(formatCount(7.46)).toBe("7.5");
  expect(formatCount(9.96)).toBe("10");
  expect(formatCount(30)).toBe("30");
  expect(formatCount(482.5)).toBe("482.5");
});

test("custom minutes must be a whole number within the limits", () => {
  expect(parseMinutes("45")).toBe(45);
  expect(parseMinutes(" 45 ")).toBe(45);
  expect(parseMinutes("1")).toBe(1);
  expect(parseMinutes("1440")).toBe(1440);
  for (const bad of ["", " ", "abc", "1.5", "-3", "0", "1441", "1e3", "45 min"]) expect(parseMinutes(bad)).toBeUndefined();
});
