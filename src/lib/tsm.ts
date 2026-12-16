import { csv } from "./csv";

/** What an item sells for across a region, according to TradeSkillMaster. */
export interface TsmAverage {
  /** Average sale price per unit in copper. */
  price: number;
  /** Share of the listings that sell, from 0 to 1. */
  saleRate: number;
  soldPerDay: number;
}

export type TsmRegion = ReadonlyMap<number, TsmAverage>;

const COLUMNS = ["itemId", "avgSalePrice", "saleRate", "soldPerDay"] as const;

/** Reads TSM's region file. Items without known sales, which it gives a price of 0, are left out. */
export function parseTsmRegion(text: string): TsmRegion {
  const averages = new Map<number, TsmAverage>();
  for (const row of csv(text, COLUMNS, "TSM averages")) {
    const id = Number(row.itemId);
    const price = Number(row.avgSalePrice);
    const saleRate = Number(row.saleRate);
    const soldPerDay = Number(row.soldPerDay);
    if (!Number.isInteger(id) || !(price >= 0) || !(saleRate >= 0 && saleRate <= 1) || !(soldPerDay >= 0)) {
      throw new TypeError(`TSM averages: unexpected row ${JSON.stringify(row)}`);
    }
    if (price > 0) averages.set(id, { price, saleRate, soldPerDay });
  }
  return averages;
}

/** A region file with only what `parseTsmRegion` reads, for hosting without a proxy. */
export function formatTsmRegion(averages: TsmRegion): string {
  const rows = [...averages].map(([id, { price, saleRate, soldPerDay }]) => [id, price, saleRate, soldPerDay].join());
  return `${[COLUMNS.join(), ...rows].join("\n")}\n`;
}

const UNUSUAL = 2;

/** Whether a price is more than double, or less than half, the regional average. */
export function unusualPrice(price: number, average: TsmAverage): "above" | "below" | undefined {
  if (price > average.price * UNUSUAL) return "above";
  if (price < average.price / UNUSUAL) return "below";
  return undefined;
}
