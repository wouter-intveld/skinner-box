import type { IncomeMode, ZoneResult } from "./scoring";

/** One line of a zone's income. The breakdown of a zone and the comparison of several show the same lines. */
export interface IncomeLine {
  label: string;
  perHour: (zone: ZoneResult) => number;
  /** The ranking that orders zones by this line. */
  ranks?: IncomeMode;
}

export const EXPECTED: IncomeLine = { label: "Expected income", perHour: (z) => z.goldPerHour, ranks: "expected" };

/** These add up to the expected income. */
export const BY_SOURCE: IncomeLine[] = [
  { label: "Coin", perHour: (z) => z.coinPerHour },
  { label: "Vendor", perHour: (z) => z.vendorPerHour },
  { label: "Net auction", perHour: (z) => z.auctionPerHour },
];

/** These divide the same total again. */
export const BY_FREQUENCY: IncomeLine[] = [
  { label: "Frequent items + coin", perHour: (z) => z.frequentPerHour, ranks: "frequent" },
  { label: "Infrequent items", perHour: (z) => z.infrequentPerHour },
];
