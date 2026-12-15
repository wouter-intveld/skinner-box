import { expect, test } from "bun:test";
import { formatExpected } from "../../src/lib/format";

test("an expected count below one stays a quantity, not a chance", () => {
  expect(formatExpected(0.6212, "kill")).toBe("0.62 per kill");
  expect(formatExpected(0.004, "catch")).toBe("<0.01 per catch");
});

test("an expected count of one or more drops needless decimals", () => {
  expect(formatExpected(1, "pool")).toBe("1 per pool");
  expect(formatExpected(2.5, "node")).toBe("2.5 per node");
  expect(formatExpected(3.0004, "cast")).toBe("3 per cast");
});
