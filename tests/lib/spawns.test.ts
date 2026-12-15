import { afterAll, afterEach, expect, test } from "bun:test";
import { ZoneSpawnLoader, spawnRequests } from "../../src/lib/spawns.svelte";
import type { ZoneSpawns } from "../../src/lib/world";

// Every test gets its own request cache, so a rerun downloads again instead of reusing an earlier answer.
const loader = () => new ZoneSpawnLoader(spawnRequests());
const answers = new Map<number, (status: number, body?: unknown) => void>();
const realFetch = globalThis.fetch;
globalThis.fetch = ((url: string) =>
  new Promise<Response>((resolve) => {
    const zone = Number(String(url).match(/(\d+)\.json$/)![1]);
    answers.set(zone, (status, body = {}) => resolve(new Response(JSON.stringify(body), { status })));
  })) as unknown as typeof fetch;
afterEach(() => answers.clear());
afterAll(() => (globalThis.fetch = realFetch));

const points = (n: number): ZoneSpawns => ({ "mob:1": [[n, n]] });

test("a late response for the previous zone does not replace the zone on screen", async () => {
  const map = loader();
  const first = map.show(101);
  const second = map.show(102);
  expect(map.spawns(102)).toEqual({});
  answers.get(102)!(200, points(2));
  await second;
  answers.get(101)!(200, points(1));
  await first;
  expect(map.spawns(102)).toEqual(points(2));
  expect(map.spawns(101)).toEqual({});
});

test("a failed zone shows its error and loads again when shown again", async () => {
  const map = loader();
  let shown = map.show(103);
  answers.get(103)!(503);
  await shown;
  expect(map.error(103)).toBe("spawns for zone 103: HTTP 503");
  expect(map.spawns(103)).toEqual({});

  shown = map.show(103);
  answers.get(103)!(200, points(3));
  await shown;
  expect(map.error(103)).toBeUndefined();
  expect(map.spawns(103)).toEqual(points(3));
});

test("a failure for a zone no longer shown leaves the current zone alone", async () => {
  const map = loader();
  const first = map.show(104);
  const second = map.show(105);
  answers.get(105)!(200, points(5));
  await second;
  answers.get(104)!(500);
  await first;
  expect(map.error(105)).toBeUndefined();
  expect(map.spawns(105)).toEqual(points(5));
});
