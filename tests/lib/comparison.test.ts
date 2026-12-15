import { describe, expect, test } from "bun:test";
import { COLLAPSED, MAX_COMPARED, ZonePicker, type Ranking } from "../../src/lib/comparison.svelte";
import type { FarmFilter } from "../../src/lib/farmView";
import { priceZones, rankByIncome, zoneYields, type MarketPrice, type ZoneResult } from "../../src/lib/scoring";
import { ORACLE_RATE, oraclePrices, oracleWorld } from "../fixtures";

const A = 1;
const B = 2;
const C = 3;
const D = 4;
const mobs: FarmFilter = { kind: "mob", minLevel: 50, maxLevel: 60, skill: 300, elites: false };
const herbs: FarmFilter = { ...mobs, kind: "herb" };
const rows = (prices: Map<number, MarketPrice> = oraclePrices, rate = ORACLE_RATE) =>
  priceZones(zoneYields(oracleWorld, mobs), oracleWorld, prices, rate);
const without = (zone: number) => rows().filter((z) => z.zone.id !== zone);

/** A picker over a ranking the test changes the way the app does: new results, then `follow`. */
function open(...picks: number[]) {
  let ranking: Ranking = { filter: mobs, rows: rows(), settled: true };
  const picker = new ZonePicker(() => ranking, (id) => oracleWorld.zones.find((z) => z.id === id)!.name);
  const show = (next: Partial<Ranking>) => {
    ranking = { ...ranking, ...next };
    picker.follow();
  };
  show({});
  for (const id of picks) picker.toggle(id);
  return { picker, show };
}

describe("picking zones", () => {
  test("keeps the pick order and drops a zone picked again", () => {
    const { picker } = open(C, A, B);
    expect(picker.picked).toEqual([C, A, B]);
    picker.toggle(A);
    expect(picker.picked).toEqual([C, B]);
    picker.toggle(A);
    expect(picker.picked).toEqual([C, B, A]);
  });

  test("ignores a fourth zone", () => {
    const { picker } = open(C, A, B, D);
    expect(MAX_COMPARED).toBe(3);
    expect(picker.full).toBe(true);
    expect(picker.picked).toEqual([C, A, B]);
  });

  test("clearing empties a full selection, and the next pick starts a new list", () => {
    const { picker } = open(C, A, B);
    picker.clear();
    expect(picker.picked).toEqual([]);
    picker.toggle(D);
    expect(picker.picked).toEqual([D]);
  });
});

describe("following the ranking", () => {
  test("keeps the zones when prices, rate or ranking change the amounts and the order", () => {
    const { picker, show } = open(C, A, B);
    for (const next of [rows(new Map()), rows(oraclePrices, 40), rankByIncome(rows(), "frequent")]) {
      show({ rows: next });
      expect(picker.picked).toEqual([C, A, B]);
      expect(picker.notice).toBeUndefined();
    }
  });

  test("drops only the zones the results no longer offer, and says so until the next filter edit or pick", () => {
    const { picker, show } = open(C, A, B);
    const raised = { ...mobs, minLevel: 51 };
    show({ filter: raised, rows: without(A) });
    expect(picker.picked).toEqual([C, B]);
    expect(picker.notice).toBe("A is not among these results, so the comparison no longer includes it.");
    show({ filter: { ...mobs, minLevel: 52 } });
    expect(picker.notice).toBeUndefined();
    show({ filter: raised });
    expect(picker.notice).toBeDefined();
    picker.toggle(D);
    expect(picker.notice).toBeUndefined();
  });

  test("drops every zone when the results are genuinely empty", () => {
    const { picker, show } = open(A, B);
    show({ rows: [] });
    expect(picker.picked).toEqual([]);
    expect(picker.notice).toBe("A and B are not among these results, so the comparison no longer includes them.");
  });

  test("keeps zones a pending price switch hides, and drops them only once prices settle", () => {
    const { picker, show } = open(A, B);
    show({ rows: without(A), settled: false });
    expect(picker.picked).toEqual([A, B]);
    expect(picker.compared.map((z) => z.zone.id)).toEqual([B]);
    show({ rows: rows(), settled: true });
    expect(picker.picked).toEqual([A, B]);

    show({ rows: without(A), settled: false });
    show({ settled: true });
    expect(picker.picked).toEqual([B]);
  });

  test("another kind of farm starts over without a notice, also while prices load, and coming back restores nothing", () => {
    for (const settled of [true, false]) {
      for (const filter of [herbs, undefined]) {
        const { picker, show } = open(A, B);
        show({ filter, rows: [], settled });
        expect(picker.picked).toEqual([]);
        expect(picker.notice).toBeUndefined();
        show({ filter: mobs, rows: rows(), settled: true });
        expect(picker.picked).toEqual([]);
      }
    }
  });

  test("picks of another kind never show, not even before the ranking is followed", () => {
    let filter = mobs;
    const picker = new ZonePicker(() => ({ filter, rows: rows(), settled: true }), String);
    picker.toggle(A);
    expect(picker.picked).toEqual([A]);
    filter = herbs;
    expect(picker.picked).toEqual([]);
    picker.toggle(B);
    expect(picker.picked).toEqual([B]);
  });
});

test("the compared rows are the current ones in pick order, with their current amounts", () => {
  const { picker, show } = open(B, A);
  expect(picker.compared.map((z) => [z.zone.name, z.goldPerHour])).toEqual([["B", 3000], ["A", 6780]]);
  show({ rows: rows(new Map()) });
  expect(picker.compared.map((z) => [z.zone.name, z.goldPerHour])).toEqual([["B", 3000], ["A", 200]]);
});

test("the grid lists the top zones until it is expanded, and collapses when the results disappear", () => {
  const { picker, show } = open();
  const many: ZoneResult[] = Array.from({ length: COLLAPSED + 2 }, (_, id) => ({ ...rows()[0], zone: { id, name: `Zone ${id}` } }));
  show({ rows: many });
  expect(picker.listed).toEqual(many.slice(0, COLLAPSED));
  picker.expanded = true;
  show({ filter: herbs });
  expect(picker.listed).toEqual(many);
  show({ rows: [] });
  show({ rows: many });
  expect(picker.listed).toHaveLength(COLLAPSED);
});
