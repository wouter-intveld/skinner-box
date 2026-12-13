import { expect, test } from "bun:test";
import { toPriceBook, type Overview } from "./prices";

const overview: Overview = {
  t: 1000,
  f: ["ask", "listed", "vol24", "value24"],
  items: [
    { id: 1, icon: "a.jpg", o: [500, 10, 4, 1800] },
    { id: 2, icon: null, o: [900, 3, null, null] },
    { id: 3, icon: "c.jpg", o: [null, 0, 2, 100] },
  ],
};

test("reads prices by field name and derives the average sale price", () => {
  const book = toPriceBook(overview);
  expect(book.snapshot).toBe(1000);
  expect(book.prices.get(1)).toEqual({ ask: 500, vol24: 4, sold24: 450 });
  expect(book.prices.get(2)).toEqual({ ask: 900, vol24: 0, sold24: 0 });
});

test("skips items without a listing and keeps only known icons", () => {
  const book = toPriceBook(overview);
  expect(book.prices.has(3)).toBe(false);
  expect([...book.icons]).toEqual([[1, "a.jpg"], [3, "c.jpg"]]);
});
