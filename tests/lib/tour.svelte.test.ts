import { expect, test } from "bun:test";
import { parseFarmQuery } from "../../src/lib/farmView";
import { parsePrefs } from "../../src/lib/prefs";
import { createSettings } from "../../src/lib/settings.svelte";
import { Tour, openedFromLink, stopsOn } from "../../src/lib/tour.svelte";

const stopsFor = (search: string) => stopsOn(parseFarmQuery(search)!.view);

test("the tour walks its stops in order and ends once after the last", () => {
  let ended = 0;
  const tour = new Tour(() => ended++);
  expect(tour.stop).toBeUndefined();
  tour.start(stopsFor("?kind=mob"));
  const seen = [];
  while (tour.stop) {
    seen.push(tour.stop);
    tour.next();
  }
  expect(seen).toEqual(["market", "farm", "pace", "results"]);
  expect(ended).toBe(1);
});

test("going back stops at the first step, and a replay starts there again", () => {
  const tour = new Tour(() => {});
  tour.start(["market", "pace"]);
  tour.next();
  expect([tour.stop, tour.step, tour.steps]).toEqual(["pace", 2, 2]);
  tour.back();
  tour.back();
  expect(tour.stop).toBe("market");
  tour.next();
  tour.end();
  tour.start(["market", "pace"]);
  expect(tour.stop).toBe("market");
});

test("a target farm has no filters or ranking to point at", () => {
  expect(stopsFor("?item=2589")).toEqual(["market", "pace"]);
  expect(stopsFor("?mob=7443")).toEqual(["market", "pace"]);
});

test("a shared farm counts as a link, a plain visit or a reload of the saved farm does not", () => {
  const prefs = parsePrefs(null);
  expect(openedFromLink("", prefs)).toBe(false);
  expect(openedFromLink("?utm_source=discord", prefs)).toBe(false);
  expect(openedFromLink("?kind=mob&min=50&max=60&elites=0", prefs)).toBe(false);
  expect(openedFromLink("?kind=mob&min=50&max=60&elites=0&zone=618", prefs)).toBe(true);
  expect(openedFromLink("?kind=herb&skill=300", prefs)).toBe(true);
  expect(openedFromLink("?item=2589", prefs)).toBe(true);
});

test("a choice made during the tour does not end it for the next visit, finishing it does", () => {
  let raw: string | null = null;
  const storage = { getItem: () => raw, setItem: (_: string, value: string) => void (raw = value) };
  const visit = () => createSettings(storage);
  visit().set("marketKey", "us-1-1");
  expect(visit().live.tourSeen).toBe(false);
  visit().set("tourSeen", true);
  expect(visit().live).toMatchObject({ tourSeen: true, marketKey: "us-1-1" });
});

test("preferences saved before the tour existed count as seen", () => {
  expect(parsePrefs('{"marketKey":"eu-2-111"}').tourSeen).toBe(true);
});
