import { expect, test } from "bun:test";
import { parseNews } from "../../src/lib/live";

test("reads the house and time of a new snapshot", () => {
  expect(parseNews('{"type":"snapshot","key":"eu-2-111","t":1797411752000,"listings":5}')).toEqual({ key: "eu-2-111", t: 1797411752000 });
});

test("ignores other messages and rejects a snapshot it cannot read", () => {
  expect(parseNews('{"type":"status","checking":[],"nextAt":1797413532000,"at":1797411772985}')).toBeUndefined();
  for (const data of ["busy", "[]", '{"type":"snapshot","key":"eu-2-111","t":null}', '{"type":"snapshot","t":1}']) {
    expect(() => parseNews(data)).toThrow();
  }
});
