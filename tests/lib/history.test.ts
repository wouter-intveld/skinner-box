import { afterEach, expect, test } from "bun:test";
import { dailyPoints, fetchHistory, hasPriceLine, hourlyPoints, mergeHistories, type ItemHistoryResponse } from "../../src/lib/history";

const HOUR = 3600_000;

const response: ItemHistoryResponse = {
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

const realFetch = globalThis.fetch;
afterEach(() => (globalThis.fetch = realFetch));
const answer = (body: unknown) =>
  (globalThis.fetch = (async () => new Response(JSON.stringify(body))) as unknown as typeof fetch);

test("fetches hourly points for a week and daily points for all time", async () => {
  answer(response);
  expect((await fetchHistory(["eu-2-111"], 1, "7d")).points).toEqual(hourlyPoints(response));
  expect((await fetchHistory(["eu-2-111"], 1, "all")).points).toEqual(dailyPoints(response));
});

test("rejects malformed history", async () => {
  const { series, daily } = response;
  const malformed: unknown[] = [
    { error: "maintenance" },
    { ...response, series: { ...series, ask: [500] } },
    { ...response, series: { ...series, t: [0, "1"] } },
    { ...response, series: { t: series.t, ask: series.ask, value: series.value } },
    { ...response, daily: { ...daily, rows: [[0, 600, 520, 10]] } },
    { ...response, daily: { ...daily, rows: [[null, 600, 520, 10, 5000]] } },
    { ...response, daily: { f: [...daily.f, "d"], rows: [[0, 600, 520, 10, 5000, null]] } },
    { ...response, daily: { f: ["d", "open", "vol", "value"], rows: [[0, 600, 10, 5000]] } },
  ];
  for (const body of malformed) {
    answer(body);
    await expect(fetchHistory(["eu-2-111"], 1, "all")).rejects.toThrow("tk.gg history for eu-2-111: unexpected response");
  }
});

test("a chart needs two points and a price in one of them", () => {
  const empty = { ask: null, avg: null, sold: null };
  const line = (...points: { ask: number | null; avg: number | null; sold: number | null }[]) =>
    hasPriceLine({ points: points.map((p, i) => ({ t: i * HOUR, ...p })), step: HOUR });
  expect(line(empty, empty)).toBe(false);
  expect(line({ ...empty, ask: 500 })).toBe(false);
  expect(line(empty, { ...empty, ask: 500 })).toBe(true);
  expect(line({ ...empty, avg: 450, sold: 2 }, empty)).toBe(true);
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
