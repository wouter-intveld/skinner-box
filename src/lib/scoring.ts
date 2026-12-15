import type { Item, Loot, LootYield, Source, SourceKind, World, Zone } from "./world";

export interface MarketPrice {
  ask: number;
  /** Average price paid per unit over the last 24h (value24 / vol24); 0 without sales. */
  sold24: number;
  vol24: number;
}

export interface Filter {
  kind: SourceKind;
  minLevel: number;
  maxLevel: number;
  skill: number;
  elites: boolean;
}

/** Kills, nodes, casts or pools per hour, per kind of farm. */
export type Rates = Record<SourceKind, number>;

export interface Settings extends Filter {
  rates: Rates;
}

export interface ItemYield {
  id: number;
  item: Item;
  perHour: number;
  sold: number;
  /** Price per unit sold on the AH after the cut, or the vendor price when it is vendored. */
  each: number;
  goldPerHour: number;
}

export interface SourceShare {
  source: Source;
  spawns: number;
  /** Share of casts that catch something; 1 for anything but open water. */
  catches: number;
  perAction: number;
}

/** What one kill or gather in a zone yields on average, before prices. */
export interface ZoneYield {
  zone: Zone;
  spawns: number;
  coinPerAction: number;
  unitsPerAction: Map<number, number>;
  /** Every eligible source. Open water yields only from the first area; the others are alternatives. */
  sources: { source: Source; spawns: number; catches: number }[];
  /** Kills or gathers per hour the zone's spawns allow; absent for pools and open water, which keep their own rate. */
  respawnsPerHour?: number;
}

export interface ZoneResult {
  zone: Zone;
  /** Expected income: coin + vendor + auction. Also equals frequent + infrequent. */
  goldPerHour: number;
  coinPerHour: number;
  /** Units vendored, including the share the auction cannot absorb. */
  vendorPerHour: number;
  /** Units sold on the AH, after the cut. */
  auctionPerHour: number;
  /** Coin plus every item that averages at least one unit per hour. */
  frequentPerHour: number;
  /** Items that average less than one unit per hour. */
  infrequentPerHour: number;
  spawns: number;
  /** Actions per hour the zone is priced at: the farm's rate, or fewer where the spawns respawn too slowly. */
  actionsPerHour: number;
  yield: ZoneYield;
}

/** Value of one kill or gather, in copper. */
export type SourceValuer = (source: Source) => number;

export const AH_CUT = 0.05;

/** An item is frequent at this many units per hour; the slack absorbs float noise from summing weighted loot. */
const FREQUENT_UNITS_PER_HOUR = 1 - 1e-12;

/**
 * Share of casts that catch something (cmangos): none below the area's skill, else (skill - area skill + 5) %,
 * so every cast catches from 95 points above it.
 */
export function catchChance(skill: number, areaSkill: number): number {
  return skill < areaSkill ? 0 : Math.min(1, (skill - areaSkill + 5) / 100);
}

/** Pools need the fishing skill of the zone they spawn in, so `zoneYields` checks them per zone. */
export function eligible(source: Source, f: Filter): boolean {
  if (source.kind !== f.kind) return false;
  if (source.kind === "pool") return true;
  if (source.kind !== "mob") return source.skill <= f.skill;
  return !source.unranked && source.level[1] >= f.minLevel && source.level[0] <= f.maxLevel && (f.elites || !source.elite);
}

// Units beyond what the market absorbs (vol24 / 24 per hour) are valued at the
// vendor price: flooding the AH does not turn into gold.
export function itemGoldPerHour(item: Item, perHour: number, price: MarketPrice | undefined) {
  const net = auctionNet(item, price);
  if (!price || net <= item.vendor) return { sold: 0, each: item.vendor, goldPerHour: perHour * item.vendor };
  const sold = Math.min(perHour, price.vol24 / 24);
  return { sold, each: net, goldPerHour: sold * net + (perHour - sold) * item.vendor };
}

// The cheapest listing overstates value when cheap units just sold out and only
// overpriced listings remain, so cap it at what buyers actually paid.
export function fairPrice(price: MarketPrice): number {
  return price.sold24 > 0 ? Math.min(price.ask, price.sold24) : price.ask;
}

function auctionNet(item: Item, price: MarketPrice | undefined): number {
  return price && !item.soulbound && price.vol24 > 0 ? fairPrice(price) * (1 - AH_CUT) : 0;
}

export function coinOf(source: Source, world: World): number {
  return source.refs.reduce((sum, [table, rolls]) => sum + rolls * world.lootTables[table].coin, source.coin);
}

export function unitValue(item: Item, price: MarketPrice | undefined): number {
  return Math.max(item.vendor, auctionNet(item, price));
}

export function sourceLoot(source: Source, world: World): Loot {
  const total = new Map(source.loot);
  for (const [table, rolls] of source.refs) {
    for (const [id, n] of world.lootTables[table].loot) total.set(id, (total.get(id) ?? 0) + rolls * n);
  }
  return [...total];
}

/** Values sources per kill, gather, catch or pool, computing each shared table only once. */
export function sourceValuer(world: World, prices: Map<number, MarketPrice>): SourceValuer {
  const lootValue = ({ coin, loot }: LootYield) => loot.reduce((sum, [id, n]) => sum + n * unitValue(world.items[id], prices.get(id)), coin);
  const tables = new Map<number, number>();
  const tableValue = (table: number) => {
    if (!tables.has(table)) tables.set(table, lootValue(world.lootTables[table]));
    return tables.get(table)!;
  };
  return (source: Source) =>
    lootValue(source) + source.refs.reduce((sum, [table, rolls]) => sum + rolls * tableValue(table), 0);
}

/** How often a source can be farmed in a zone: respawns per hour, or its number of spots for pools and open water. */
export function availability({ source, spawns }: { source: Source; spawns: number }): number {
  if (source.kind === "fish" || source.kind === "pool") return spawns;
  const up = source.kind !== "mob" && source.onePerZone ? Math.min(1, spawns) : spawns;
  return (up * 3600) / source.respawn;
}

/** Kills or gathers per hour spawns of one kind allow; undefined for pools and open water. */
export const respawnsPerHour = (sources: { source: Source; spawns: number }[]): number | undefined =>
  sources.some(({ source }) => source.kind === "fish" || source.kind === "pool")
    ? undefined
    : sources.reduce((sum, s) => sum + availability(s), 0);

/** Keep the chosen fishing area first on the map and list. Rank other sources by uncapped value per action. */
export function sourceShares(sources: ZoneYield["sources"], value: SourceValuer): SourceShare[] {
  const shares = sources.map(({ source, spawns, catches }) => ({ source, spawns, catches, perAction: catches * value(source) }));
  const chosen = shares[0]?.source.kind === "fish" ? shares.shift() : undefined;
  shares.sort((a, b) => b.perAction - a.perAction);
  if (chosen) shares.unshift(chosen);
  return shares;
}

/** One yield per zone, or per open-water area because you fish from one spot. */
export function zoneYields(world: World, filter: Filter): ZoneYield[] {
  const byZone = new Map<number, { source: Source; spawns: number }[]>();
  for (const source of world.sources) {
    if (!eligible(source, filter)) continue;
    for (const [zone, spawns] of source.zones) {
      const present = byZone.get(zone);
      if (present) present.push({ source, spawns });
      else byZone.set(zone, [{ source, spawns }]);
    }
  }

  const catchesOf = (source: Source) => (source.kind === "fish" ? catchChance(filter.skill, source.skill) : 1);
  const yields: ZoneYield[] = [];
  for (const zone of world.zones) {
    const present = byZone.get(zone.id)?.filter(({ source }) => source.kind !== "pool" || (zone.fishing ?? 0) <= filter.skill);
    if (!present?.length) continue;
    const sources = present.map((s) => ({ ...s, catches: catchesOf(s.source) }));
    const spawns = sources.reduce((sum, s) => sum + s.spawns, 0);
    if (filter.kind === "fish") {
      for (const area of sources) {
        const { source, catches } = area;
        yields.push({
          zone, spawns,
          coinPerAction: catches * coinOf(source, world),
          unitsPerAction: new Map(sourceLoot(source, world).map(([id, count]) => [id, catches * count])),
          sources: [area, ...sources.filter((s) => s !== area)],
        });
      }
      continue;
    }
    const units = new Map<number, number>();
    const tableRolls = new Map<number, number>();
    let coin = 0;
    const available = sources.reduce((sum, s) => sum + availability(s), 0);
    for (const s of sources) {
      const { source } = s;
      const share = availability(s) / available;
      coin += share * coinOf(source, world);
      for (const [id, count] of source.loot) units.set(id, (units.get(id) ?? 0) + share * count);
      for (const [table, rolls] of source.refs) tableRolls.set(table, (tableRolls.get(table) ?? 0) + share * rolls);
    }
    for (const [table, rolls] of tableRolls) {
      for (const [id, count] of world.lootTables[table].loot) units.set(id, (units.get(id) ?? 0) + rolls * count);
    }
    yields.push({ zone, spawns, coinPerAction: coin, unitsPerAction: units, sources, respawnsPerHour: respawnsPerHour(sources) });
  }
  return yields;
}

export function priceZones(
  yields: ZoneYield[],
  world: World,
  prices: Map<number, MarketPrice>,
  actionsPerHour: number,
): ZoneResult[] {
  const best = new Map<number, ZoneResult>();
  for (const y of yields) {
    const actions = Math.min(actionsPerHour, y.respawnsPerHour ?? Infinity);
    const coinPerHour = y.coinPerAction * actions;
    let goldPerHour = coinPerHour;
    let vendorPerHour = 0;
    let auctionPerHour = 0;
    let frequentPerHour = coinPerHour;
    let infrequentPerHour = 0;
    for (const [id, perAction] of y.unitsPerAction) {
      const item = world.items[id];
      const perHour = perAction * actions;
      const { sold, each, goldPerHour: itemGold } = itemGoldPerHour(item, perHour, prices.get(id));
      goldPerHour += itemGold;
      auctionPerHour += sold * each;
      vendorPerHour += (perHour - sold) * item.vendor;
      if (perHour >= FREQUENT_UNITS_PER_HOUR) frequentPerHour += itemGold;
      else infrequentPerHour += itemGold;
    }
    const current = best.get(y.zone.id);
    if (current && current.goldPerHour >= goldPerHour) continue;
    best.set(y.zone.id, {
      zone: y.zone,
      spawns: y.spawns,
      coinPerHour,
      vendorPerHour,
      auctionPerHour,
      frequentPerHour,
      infrequentPerHour,
      goldPerHour,
      actionsPerHour: actions,
      yield: y,
    });
  }
  return [...best.values()].sort((a, b) => b.goldPerHour - a.goldPerHour);
}

/** Which hourly income a ranking uses: all expected income, or only coin and items that drop at least once an hour. */
export type IncomeMode = "expected" | "frequent";

export const incomePerHour = (row: Pick<ZoneResult, "goldPerHour" | "frequentPerHour">, mode: IncomeMode): number =>
  mode === "frequent" ? row.frequentPerHour : row.goldPerHour;

/** Rows already in expected order. Frequent returns a stable descending copy, so ties keep the expected order. */
export function rankByIncome<T extends Pick<ZoneResult, "goldPerHour" | "frequentPerHour">>(expectedRows: T[], mode: IncomeMode): T[] {
  if (mode === "expected") return expectedRows;
  return [...expectedRows].sort((a, b) => incomePerHour(b, mode) - incomePerHour(a, mode));
}

export function itemYields(
  unitsPerAction: Map<number, number>,
  world: World,
  prices: Map<number, MarketPrice>,
  actionsPerHour: number,
): ItemYield[] {
  const items: ItemYield[] = [];
  for (const [id, perAction] of unitsPerAction) {
    const item = world.items[id];
    const perHour = perAction * actionsPerHour;
    items.push({ id, item, perHour, ...itemGoldPerHour(item, perHour, prices.get(id)) });
  }
  return items.sort((a, b) => b.goldPerHour - a.goldPerHour);
}
