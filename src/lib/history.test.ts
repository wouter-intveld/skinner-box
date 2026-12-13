import { expect, test } from "bun:test";
import { dailyPoints, hourlyPoints, mergeHistories, type ItemHistoryResponse } from "./history";

const HOUR = 3600_000;

const response: ItemHistoryResponse = {
  f: ["sold", "ask", "value"],
  series: { t: [0, HOUR], sold: [4, 0], ask: [500, 450], value: [1800, 0] },
  daily: {
    f: ["d", "open", "close", "vol", "value"],
    rows: [
      [0, 600, 520, 10, 5000],
      [24 * HOUR, 520, 480, null, null],
    ],
  },
};

test("reads hourly prices by name and derives the average sale price", () => {
  expect(hourlyPoints(response)).toEqual([
    { t: 0, ask: 500, avg: 450, sold: 4 },
    { t: HOUR, ask: 450, avg: null, sold: 0 },
  ]);
});

test("daily candles use the closing ask and the day's average sale price", () => {
  expect(dailyPoints(response)).toEqual([
    { t: 0, ask: 520, avg: 500, sold: 10 },
    { t: 24 * HOUR, ask: 480, avg: null, sold: null },
  ]);
});

test("merging houses per hour keeps the cheapest ask, adds volume and weights the sale price", () => {
  const alliance = [
    { t: 10, ask: 500, avg: 400, sold: 10 },
    { t: HOUR + 20, ask: 300, avg: null, sold: null },
  ];
  const horde = [{ t: 50, ask: 450, avg: 1000, sold: 30 }];
  expect(mergeHistories([alliance, horde], HOUR)).toEqual([
    { t: 0, ask: 450, avg: 850, sold: 40 },
    { t: HOUR, ask: 300, avg: null, sold: null },
  ]);
});
