// Writes dist/tsm/{region}.csv for hosts that serve only static files, where nginx cannot proxy TradeSkillMaster.
// TSM's terms allow one download per update and no bulk copy of its data: it updates the files daily, so the download
// is cached by date, and only the columns the app reads are written.

import { formatTsmRegion, parseTsmRegion } from "../src/lib/tsm";
import { cached } from "./sources/cache";

const today = new Date().toISOString().slice(0, 10);

for (const region of ["eu", "us"]) {
  const url = `https://public-data.tradeskillmaster.com/forever/${region}/region/items.csv`;
  const averages = parseTsmRegion(await cached(`tsm-${region}-${today}.csv`, url));
  if (averages.size === 0) throw new Error(`TSM averages for ${region}: no items with sales`);
  const out = `dist/tsm/${region}.csv`;
  await Bun.write(out, formatTsmRegion(averages));
  console.log(`${out}: ${averages.size} items`);
}
