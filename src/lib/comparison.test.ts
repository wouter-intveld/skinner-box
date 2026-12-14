import { describe, expect, test } from "bun:test";
import {
  MAX_COMPARED,
  NO_COMPARISON,
  clearCompared,
  comparedIds,
  comparedRows,
  comparisonScope,
  reconcileCompared,
  settledRows,
  toggleCompared,
  type Comparison,
} from "./comparison";
import type { FarmFilter, FarmView } from "./farmView";
import { priceZones, rankByIncome, sourceValuer, zoneYields, type MarketPrice } from "./scoring";
import { ORACLE_RATE, oraclePrices, oracleWorld } from "./testFixtures";

const A = 1;
const B = 2;
const C = 3;
const D = 4;
const mobs: FarmFilter = { kind: "mob", minLevel: 50, maxLevel: 60, skill: 300, elites: false };
const rows = (prices: Map<number, MarketPrice> = oraclePrices, rate = ORACLE_RATE) =>
  priceZones(zoneYields(oracleWorld, mobs, sourceValuer(oracleWorld, prices)), oracleWorld, prices, rate);
const pick = (...ids: number[]): Comparison => ids.reduce((c, id) => toggleCompared(c, "mob", id), NO_COMPARISON);

describe("picking zones", () => {
  test("keeps the pick order and drops a zone picked again", () => {
    const c = pick(C, A, B);
    expect(c).toEqual({ scope: "mob", ids: [C, A, B] });
    expect(toggleCompared(c, "mob", A)).toEqual({ scope: "mob", ids: [C, B] });
    expect(c.ids).toEqual([C, A, B]);
  });

  test("ignores a fourth zone", () => {
    const c = pick(C, A, B);
    expect(MAX_COMPARED).toBe(3);
    expect(toggleCompared(c, "mob", D)).toBe(c);
  });

  test("toggling a zone that is not picked adds it at the end", () => {
    expect(toggleCompared(pick(A), "mob", B).ids).toEqual([A, B]);
    expect(toggleCompared(pick(A, B), "mob", A).ids).toEqual([B]);
    expect(pick(A, A).ids).toEqual([]);
  });

  test("a pick under another activity starts a new comparison", () => {
    const herbs = toggleCompared(pick(A, B), "herb", C);
    expect(herbs).toEqual({ scope: "herb", ids: [C] });
  });

  test("clearing empties a full selection without changing it, and the next pick starts a new list", () => {
    const full = pick(C, A, B);
    const cleared = clearCompared(full, "mob");
    expect(comparedIds(cleared, "mob")).toEqual([]);
    expect(full.ids).toEqual([C, A, B]);
    expect(toggleCompared(cleared, "mob", D)).toEqual({ scope: "mob", ids: [D] });
    expect(clearCompared(cleared, "mob")).toBe(cleared);
  });
});

describe("the activity a comparison belongs to", () => {
  const ranked = (filter: Partial<FarmFilter>, extra: Partial<FarmView> = {}): FarmView =>
    ({ view: "ranked", filter: { ...mobs, ...filter }, zone: null, ...extra }) as FarmView;

  test("is the ranked kind, and nothing on a target view", () => {
    expect(comparisonScope(ranked({}))).toBe("mob");
    expect(comparisonScope(ranked({ minLevel: 51 }, { zone: B, rank: "frequent" }))).toBe("mob");
    expect(comparisonScope(ranked({ kind: "herb" }))).toBe("herb");
    expect(comparisonScope({ view: "item", id: 1, sort: "rate", mobs: false, zone: null })).toBeUndefined();
    expect(comparisonScope(undefined)).toBeUndefined();
  });

  test("applies only to its own activity", () => {
    expect(comparedIds(pick(A, B), "herb")).toEqual([]);
    expect(comparedIds(pick(A, B), undefined)).toEqual([]);
  });
});

describe("reconciling with the results on screen", () => {
  test("keeps every zone, in pick order, when the results still offer them", () => {
    const c = pick(C, A, B);
    const result = reconcileCompared(c, "mob", rows());
    expect(result.comparison).toBe(c);
    expect(result.removed).toEqual([]);
  });

  test("keeps the zones when prices, rate or ranking change the amounts and the order", () => {
    const c = pick(C, A, B);
    for (const next of [rows(new Map()), rows(oraclePrices, 40), rankByIncome(rows(), "frequent")]) {
      expect(reconcileCompared(c, "mob", next).comparison).toBe(c);
    }
  });

  test("drops only the zones the results no longer offer", () => {
    const c = pick(C, A, B);
    const withoutA = rows().filter((z) => z.zone.id !== A);
    const result = reconcileCompared(c, "mob", withoutA);
    expect(result.comparison).toEqual({ scope: "mob", ids: [C, B] });
    expect(result.removed).toEqual([A]);
    expect(c.ids).toEqual([C, A, B]);
  });

  test("drops every zone when the results are genuinely empty", () => {
    const result = reconcileCompared(pick(A, B), "mob", []);
    expect(result.comparison).toEqual({ scope: "mob", ids: [] });
    expect(result.removed).toEqual([A, B]);
  });

  test("drops nothing while the results are not settled", () => {
    const c = pick(A, B);
    const result = reconcileCompared(c, "mob", undefined);
    expect(result.comparison).toBe(c);
    expect(result.removed).toEqual([]);
  });

  test("keeps zones a pending price switch hides, and drops them only once prices settle", () => {
    const atLevel50 = rows();
    const atLevel51 = atLevel50.filter((z) => z.zone.id !== A);
    const loading = { shown: true, loading: true };
    const settled = { shown: true, loading: false };
    const c = pick(A, B);

    const raised = reconcileCompared(c, "mob", settledRows(atLevel51, loading));
    expect(raised).toEqual({ comparison: c, removed: [] });
    const lowered = reconcileCompared(raised.comparison, "mob", settledRows(atLevel50, loading));
    expect(lowered).toEqual({ comparison: c, removed: [] });
    expect(reconcileCompared(lowered.comparison, "mob", settledRows(atLevel50, settled)).comparison).toBe(c);

    const settledAt51 = reconcileCompared(c, "mob", settledRows(atLevel51, settled));
    expect(settledAt51).toEqual({ comparison: { scope: "mob", ids: [B] }, removed: [A] });
  });

  test("rows without prices on screen settle nothing", () => {
    expect(settledRows(rows(), { shown: false, loading: false })).toBeUndefined();
    expect(settledRows(rows(), { shown: true, loading: true })).toBeUndefined();
    const current = rows();
    expect(settledRows(current, { shown: true, loading: false })).toBe(current);
  });

  test("an activity change still starts over while prices load", () => {
    const loading = settledRows(rows(), { shown: true, loading: true });
    expect(reconcileCompared(pick(A, B), "herb", loading)).toEqual({ comparison: { scope: "herb", ids: [] }, removed: [] });
  });

  test("starts over when the activity changes, without reporting removals", () => {
    const toHerbs = reconcileCompared(pick(A, B), "herb", rows());
    expect(toHerbs).toEqual({ comparison: { scope: "herb", ids: [] }, removed: [] });
    const toTarget = reconcileCompared(pick(A, B), undefined, undefined);
    expect(toTarget).toEqual({ comparison: { scope: undefined, ids: [] }, removed: [] });
    // Returning to the activity does not bring the old comparison back.
    expect(reconcileCompared(toTarget.comparison, "mob", rows()).comparison.ids).toEqual([]);
  });
});

describe("the rows of the compared zones", () => {
  test("are the current rows in pick order", () => {
    const current = rows();
    const shown = comparedRows([C, A, B], current);
    expect(shown.map((z) => z.zone.name)).toEqual(["C", "A", "B"]);
    for (const z of shown) expect(current).toContain(z);
  });

  test("follow replacement rows with changed amounts instead of keeping old ones", () => {
    const before = comparedRows([A, B], rows());
    const after = comparedRows([A, B], rows(new Map()));
    expect(before.map((z) => z.goldPerHour)).toEqual([6780, 3000]);
    expect(after.map((z) => z.goldPerHour)).toEqual([200, 3000]);
  });

  test("skip a zone the rows do not hold", () => {
    expect(comparedRows([A, D], rows().filter((z) => z.zone.id !== D)).map((z) => z.zone.id)).toEqual([A]);
  });
});
