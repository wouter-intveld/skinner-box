import type { TsmAverage } from "./tsm";
import { skinsOf, type FarmKind, type Item, type Loot, type LootYield, type Mob, type Source, type World, type Zone } from "./world";

export interface MarketPrice {
  ask: number;
  /** Average price paid per unit over the last 24h (value24 / vol24); 0 without sales. */
  sold24: number;
  vol24: number;
  /** The regional average, where TradeSkillMaster knows one. */
  tsm?: TsmAverage;
}

export interface Filter {
  kind: FarmKind;
  minLevel: number;
  maxLevel: number;
  skill: number;
  elites: boolean;
}

/** Kills, nodes, casts or pools per hour, per kind of farm. */
export type Rates = Record<FarmKind, number>;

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
  /** Whether `each` comes from TSM's average because the item had no sales here. */
  estimated: boolean;
  goldPerHour: number;
}

/** A source where it can be farmed: its spawns in one zone. */
export interface Placement {
  source: Source;
  spawns: number;
  /** Nodes that appear in the zone per hour; only herbs and ore have it. */
  perHour?: number;
  /** Share of casts that catch something at the fishing skill; 1 for anything but open water. */
  catches: number;
  /** What skinning each kill adds to the source's own loot; only set where its mobs are farmed for skins too. */
  skin?: Loot;
}

export interface SourceShare extends Placement {
  /** Value per kill, gather, cast or pool. */
  copperPerAction: number;
}

/** What one kill or gather in a zone yields on average, before prices. */
export interface ZoneYield {
  zone: Zone;
  spawns: number;
  coinPerAction: number;
  unitsPerAction: Map<number, number>;
  /** Every eligible source. Open water yields only from the first area; the others are alternatives. */
  sources: Placement[];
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

/** Value of one kill or gather, in copper, with what skinning adds when that is given. */
export type SourceValuer = (source: Source, skin?: Loot) => number;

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

/** Skinning skill a mob needs at its highest level, by the Classic rule. */
export function skinningSkill({ level: [, level] }: Pick<Mob, "level">): number {
  if (level <= 10) return 1;
  return level <= 20 ? (level - 10) * 10 : level * 5;
}

/** The same spawns, farmed for their skins too. */
export const withSkins = (placement: Placement): Placement => ({ ...placement, skin: skinsOf(placement.source) });

/** Fishing skill a source needs in a zone: open water names its own and pools use the zone's. Undefined for the rest. */
export function fishingSkill(source: Source, zone: Zone): number | undefined {
  if (source.kind === "fish") return source.skill;
  return source.kind === "pool" ? (zone.fishing ?? 0) : undefined;
}

/** Where sources can be farmed at a fishing skill, per zone id and in their own order. Water the skill does not reach is left out. */
export function placements(world: World, sources: Iterable<Source>, fishing: number): Map<number, Placement[]> {
  const zones = new Map(world.zones.map((z) => [z.id, z]));
  const byZone = new Map<number, Placement[]>();
  for (const source of sources) {
    for (const [id, spawns, perHour] of source.zones) {
      const zone = zones.get(id);
      if (!zone || (fishingSkill(source, zone) ?? 0) > fishing) continue;
      const placement = { source, spawns, perHour, catches: source.kind === "fish" ? catchChance(fishing, source.skill) : 1 };
      const placed = byZone.get(id);
      if (placed) placed.push(placement);
      else byZone.set(id, [placement]);
    }
  }
  return byZone;
}

/** What the filter lets you farm, per zone id. */
export function farmable(world: World, filter: Filter): Map<number, Placement[]> {
  const placed = placements(world, world.sources.filter((s) => eligible(s, filter)), filter.skill);
  return filter.kind === "skin" ? new Map([...placed].map(([zone, list]) => [zone, list.map(withSkins)])) : placed;
}

/** Fishing skill is left to `placements`, since pools need that of the zone they spawn in. */
function eligible(source: Source, f: Filter): boolean {
  if (f.kind === "skin") {
    return source.kind === "mob" && source.skin !== undefined && skinningSkill(source) <= f.skill && eligible(source, { ...f, kind: "mob" });
  }
  if (source.kind !== f.kind) return false;
  if (source.kind === "fish" || source.kind === "pool") return true;
  if (source.kind !== "mob") return source.skill <= f.skill;
  return !source.unranked && source.level[1] >= f.minLevel && source.level[0] <= f.maxLevel && (f.elites || !source.elite);
}

// Units beyond what the market absorbs (a day's sales / 24 per hour) are valued at the
// vendor price: flooding the AH does not turn into gold.
export function itemGoldPerHour(item: Item, perHour: number, price: MarketPrice | undefined) {
  const sale = auctionSale(item, price);
  if (!sale) return { sold: 0, each: item.vendor, estimated: false, goldPerHour: perHour * item.vendor };
  const { each, estimated } = sale;
  const sold = Math.min(perHour, sale.perDay / 24);
  return { sold, each, estimated, goldPerHour: sold * each + (perHour - sold) * item.vendor };
}

// The cheapest listing overstates value when cheap units just sold out and only
// overpriced listings remain, so cap it at what buyers actually paid.
export function fairPrice(price: MarketPrice): number {
  return price.sold24 > 0 ? Math.min(price.ask, price.sold24) : price.ask;
}

/**
 * What a unit brings in on the AH after the cut and how many sell per day, or undefined when it is better vendored.
 * A listed item without sales in the last 24h counts at TSM's average, or at its cheapest listing when that is lower,
 * for the share of listings that sell. The other units go to the vendor.
 */
export function auctionSale(item: Item, price: MarketPrice | undefined): { each: number; perDay: number; estimated: boolean } | undefined {
  if (!price || item.soulbound) return undefined;
  const { ask, vol24, tsm } = price;
  const estimated = vol24 === 0 && tsm !== undefined;
  const net = (estimated ? Math.min(ask, tsm.price) : fairPrice(price)) * (1 - AH_CUT);
  const perDay = estimated ? tsm.soldPerDay : vol24;
  const each = estimated ? tsm.saleRate * net + (1 - tsm.saleRate) * item.vendor : net;
  return perDay > 0 && each > item.vendor ? { each, perDay, estimated } : undefined;
}

export function coinOf(source: Source, world: World): number {
  return source.refs.reduce((sum, [table, rolls]) => sum + rolls * world.lootTables[table].coin, source.coin);
}

export function unitValue(item: Item, price: MarketPrice | undefined): number {
  return auctionSale(item, price)?.each ?? item.vendor;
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
  return (source, skin = []) =>
    lootValue(source) + lootValue({ coin: 0, loot: skin }) + source.refs.reduce((sum, [table, rolls]) => sum + rolls * tableValue(table), 0);
}

type Spots = Omit<Placement, "catches">;

/** How often a source can be farmed in a zone: respawns per hour, or its number of spots for pools and open water. */
export function availability({ source, spawns, perHour }: Spots): number {
  return source.kind === "mob" ? (spawns * 3600) / source.respawn : (perHour ?? spawns);
}

/** Kills or gathers per hour spawns of one kind allow; undefined for pools and open water. */
export const respawnsPerHour = (sources: Spots[]): number | undefined =>
  sources.some(({ source }) => source.kind === "fish" || source.kind === "pool")
    ? undefined
    : sources.reduce((sum, s) => sum + availability(s), 0);

/** Keep the chosen fishing area first on the map and list. Rank other sources by uncapped value per action. */
export function sourceShares(sources: Placement[], value: SourceValuer): SourceShare[] {
  const shares = sources.map((s) => ({ ...s, copperPerAction: s.catches * value(s.source, s.skin) }));
  const chosen = shares[0]?.source.kind === "fish" ? shares.shift() : undefined;
  shares.sort((a, b) => b.copperPerAction - a.copperPerAction);
  if (chosen) shares.unshift(chosen);
  return shares;
}

/** One yield per zone, or per open-water area because you fish from one spot. */
export function zoneYields(world: World, filter: Filter): ZoneYield[] {
  const byZone = farmable(world, filter);
  const yields: ZoneYield[] = [];
  for (const zone of world.zones) {
    const sources = byZone.get(zone.id);
    if (!sources) continue;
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
      for (const [id, count] of [...source.loot, ...(s.skin ?? [])]) units.set(id, (units.get(id) ?? 0) + share * count);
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
