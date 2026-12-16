import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { TsmAverages } from "../../src/lib/tsm.svelte";

const file = (price: number) => `itemId,avgSalePrice,saleRate,soldPerDay\n1,${price},0.5,1\n`;
let answers: Record<string, () => Response>;
let warn: ReturnType<typeof spyOn>;
const realFetch = globalThis.fetch;
beforeEach(() => {
  answers = {};
  globalThis.fetch = (async (url: string) => answers[url]()) as unknown as typeof fetch;
  warn = spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  globalThis.fetch = realFetch;
  warn.mockRestore();
});

test("keeps the averages of each region apart", async () => {
  answers = { "/tsm/eu.csv": () => new Response(file(10)), "/tsm/us.csv": () => new Response(file(20)) };
  const tsm = new TsmAverages();
  expect(tsm.of("eu")).toBeUndefined();
  await Promise.all([tsm.load("eu"), tsm.load("us")]);
  expect(tsm.of("eu")?.get(1)?.price).toBe(10);
  expect(tsm.of("us")?.get(1)?.price).toBe(20);
});

test("a failed load leaves the averages out, and a later failure keeps the earlier ones", async () => {
  const tsm = new TsmAverages();
  answers["/tsm/eu.csv"] = () => new Response("down", { status: 502 });
  await tsm.load("eu");
  expect(tsm.of("eu")).toBeUndefined();

  answers["/tsm/eu.csv"] = () => new Response(file(10));
  await tsm.load("eu");
  answers["/tsm/eu.csv"] = () => new Response("<!doctype html>");
  await tsm.load("eu");
  expect(tsm.of("eu")?.get(1)?.price).toBe(10);
  expect(warn).toHaveBeenCalledTimes(2);
});
