import { expect, test } from "bun:test";
import { parseTsmRegion, unusualPrice } from "../../src/lib/tsm";

const HEADER = "itemId,name,marketValue,historical,avgSalePrice,saleRate,soldPerDay,updatedAt";
const file = (...rows: string[]) => [HEADER, ...rows].join("\n") + "\n";

test("reads the average sale price, sale rate and daily sales per item, also after a quoted name", () => {
  const averages = parseTsmRegion(
    file("765,Silverleaf,23,22,22,0.762,8161.782,2026-12-15T00:26:35Z", '3041,"""Mage-Eye"" Blunderbuss, Old",4064,4194,3760,0.446,6.467,x'),
  );
  expect([...averages]).toEqual([
    [765, { price: 22, saleRate: 0.762, soldPerDay: 8161.782 }],
    [3041, { price: 3760, saleRate: 0.446, soldPerDay: 6.467 }],
  ]);
});

test("leaves out items without known sales", () => {
  expect(parseTsmRegion(file("3025,Ultra,10000,14950,0,0,0,x")).size).toBe(0);
});

test("rejects a file in another format", () => {
  expect(() => parseTsmRegion("<!doctype html>")).toThrow("TSM averages: missing columns itemId, avgSalePrice, saleRate, soldPerDay");
  for (const row of ["abc,x,1,1,10,0.5,1,x", "1,x,1,1,n/a,0.5,1,x", "1,x,1,1,10,55.7,1,x", "1,x,1,1,10,0.5,n/a,x", "1,x,1,1"]) {
    expect(() => parseTsmRegion(file(row))).toThrow("TSM averages: unexpected row");
  }
});

test("a price is unusual above double or below half the average", () => {
  const average = { price: 100, saleRate: 0.5, soldPerDay: 1 };
  expect([201, 200, 100, 50, 49].map((price) => unusualPrice(price, average))).toEqual(["above", undefined, undefined, undefined, "below"]);
});
