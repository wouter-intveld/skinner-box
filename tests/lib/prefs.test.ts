import { expect, test } from "bun:test";
import { DEFAULT_MARKET, LIMITS, parsePrefs, type Prefs } from "../../src/lib/prefs";

const defaults = parsePrefs(null);
const withSettings = (settings: Record<string, unknown>) => parsePrefs(JSON.stringify({ settings })).settings;

test("starts from defaults without saved data", () => {
  expect(defaults).toEqual({
    settings: {
      kind: "mob",
      minLevel: 50,
      maxLevel: 60,
      skill: 300,
      elites: false,
      rates: { mob: 60, skin: 60, herb: 60, ore: 60, fish: 240, pool: 20 },
    },
    marketKey: DEFAULT_MARKET,
    target: null,
    targetSort: "spawns",
    targetMobs: false,
    sessionMinutes: 60,
    tourSeen: false,
  });
});

test("malformed JSON or a non-object starts from defaults", () => {
  for (const raw of ["{not json", "null", "42", '"text"', "[1,2]"]) expect(parsePrefs(raw)).toEqual(defaults);
});

test("valid saved preferences survive a save and load round trip", () => {
  const saved: Prefs = {
    settings: {
      kind: "herb",
      minLevel: 10,
      maxLevel: 20,
      skill: 175,
      elites: true,
      rates: { mob: 120, skin: 90, herb: 100, ore: 60, fish: 300, pool: 25 },
    },
    marketKey: "all-eu-1",
    target: { kind: "mob", id: 1234 },
    targetSort: "rate",
    targetMobs: true,
    sessionMinutes: 45,
    tourSeen: true,
  };
  expect(parsePrefs(JSON.stringify(saved))).toEqual(saved);
  expect(parsePrefs(JSON.stringify(parsePrefs(JSON.stringify(saved))))).toEqual(saved);
});

test("accepts every boundary of the controls", () => {
  const { level, skill, fishing, actionsPerHour: rate } = LIMITS;
  expect(withSettings({ minLevel: level.min, maxLevel: level.max })).toMatchObject({ minLevel: 1, maxLevel: 63 });
  expect(withSettings({ minLevel: level.max, maxLevel: level.max })).toMatchObject({ minLevel: 63, maxLevel: 63 });
  expect(withSettings({ skill: skill.min }).skill).toBe(0);
  expect(withSettings({ skill: skill.max }).skill).toBe(300);
  expect(withSettings({ kind: "fish", skill: fishing.max }).skill).toBe(400);
  expect(withSettings({ rates: { fish: rate.min } }).rates.fish).toBe(5);
  expect(withSettings({ rates: { fish: rate.max } }).rates.fish).toBe(400);
});

test("fishing skill may exceed what herbalism and mining reach", () => {
  expect(withSettings({ kind: "pool", skill: 375 }).skill).toBe(375);
  expect(withSettings({ kind: "herb", skill: 375 }).skill).toBe(defaults.settings.skill);
});

test("the single rate saved before rates per kind carries over to mobs, herbs and ore only", () => {
  expect(withSettings({ actionsPerHour: 120 }).rates).toEqual({ mob: 120, skin: 60, herb: 120, ore: 120, fish: 240, pool: 20 });
  expect(withSettings({ actionsPerHour: 120, rates: { mob: 75 } }).rates).toMatchObject({ mob: 75, herb: 120 });
});

test("keeps any whole skill value, not only multiples of the input step", () => {
  expect(withSettings({ skill: 237 }).skill).toBe(237);
});

test("negative, zero, oversized and fractional numbers fall back to their defaults", () => {
  const d = defaults.settings;
  for (const bad of [-1, 0, 64, 1e9, 12.5]) {
    expect(withSettings({ minLevel: bad }).minLevel).toBe(d.minLevel);
    expect(withSettings({ maxLevel: bad }).maxLevel).toBe(d.maxLevel);
  }
  for (const bad of [-5, 301, 1e9, 150.5]) expect(withSettings({ skill: bad }).skill).toBe(d.skill);
  for (const bad of [-60, 0, 4, 62, 405, 1e6, 62.5, "60"]) {
    expect(withSettings({ rates: { pool: bad } }).rates.pool).toBe(d.rates.pool);
    expect(withSettings({ actionsPerHour: bad }).rates.mob).toBe(d.rates.mob);
  }
});

test("a reversed level range resets both levels", () => {
  expect(withSettings({ minLevel: 60, maxLevel: 10 })).toMatchObject({ minLevel: 50, maxLevel: 60 });
  // The saved minimum is valid on its own but lies above the default maximum it is paired with.
  expect(withSettings({ minLevel: 62, maxLevel: "x" })).toMatchObject({ minLevel: 50, maxLevel: 60 });
  expect(withSettings({ minLevel: 10, maxLevel: 999 })).toMatchObject({ minLevel: 10, maxLevel: 60 });
});

test("keeps saved session minutes within the limits and falls back to 60 otherwise", () => {
  const minutes = (sessionMinutes: unknown) => parsePrefs(JSON.stringify({ sessionMinutes })).sessionMinutes;
  expect(minutes(LIMITS.sessionMinutes.min)).toBe(1);
  expect(minutes(LIMITS.sessionMinutes.max)).toBe(1440);
  expect(minutes(17)).toBe(17);
  expect(parsePrefs("{}").sessionMinutes).toBe(60);
  for (const bad of [1.5, 0, -3, 1441, "45", null, true]) expect(minutes(bad)).toBe(60);
});

test("migrates a numeric target from older saved data to an item target", () => {
  expect(parsePrefs('{"target": 2589}').target).toEqual({ kind: "item", id: 2589 });
});

test("rejects target ids that are not positive safe integers, in both formats", () => {
  for (const id of [0, -3, 1.5, 2 ** 53, "2589", null]) {
    expect(parsePrefs(JSON.stringify({ target: id })).target).toBeNull();
    expect(parsePrefs(JSON.stringify({ target: { kind: "item", id } })).target).toBeNull();
  }
  expect(parsePrefs('{"target": {"kind": "zone", "id": 1}}').target).toBeNull();
});

test("replaces invalid fields with defaults and keeps the valid ones", () => {
  const saved = {
    settings: { kind: "boat", minLevel: "50", maxLevel: 58, skill: null, elites: "yes", actionsPerHour: -5, rates: [60] },
    marketKey: 7,
    target: { kind: "mob" },
    targetSort: "price",
    targetMobs: 1,
    tourSeen: "no",
  };
  expect(parsePrefs(JSON.stringify(saved))).toEqual({ ...defaults, settings: { ...defaults.settings, maxLevel: 58 }, tourSeen: true });
  expect(parsePrefs('{"settings": [], "marketKey": "eu-2-110"}')).toEqual({ ...defaults, marketKey: "eu-2-110", tourSeen: true });
});

test("skinning skill reaches what level 63 mobs need, which herbalism cannot", () => {
  expect(withSettings({ kind: "skin", skill: 315 }).skill).toBe(315);
  expect(withSettings({ kind: "skin", skill: 320 }).skill).toBe(defaults.settings.skill);
  expect(withSettings({ kind: "herb", skill: 315 }).skill).toBe(defaults.settings.skill);
});
