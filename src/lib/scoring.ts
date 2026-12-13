import type { Item, Source, SourceKind, World, Zone } from "./world";

export interface MarketPrice {
  ask: number;
  /** Average price paid per unit over the last 24h (value24 / vol24); 0 without sales. */
  sold24: number;
  vol24: number;
}

export interface Settings {
  kind: SourceKind;
  minLevel: number;
  maxLevel: number;
  skill: number;
  elites: boolean;
  actionsPerHour: number;
}

export interface ItemYield {
  id: number;
  item: Item;
  perHour: number;
  sold: number;
  goldPerHour: number;
}

export interface SourceShare {
  source: Source;
  spawns: number;
  perAction: number;
}

export interface ZoneResult {
  zone: Zone;
  goldPerHour: number;
  coinPerHour: number;
  spawns: number;
  sources: SourceShare[];
  items: ItemYield[];
}

export const AH_CUT = 0.05;

export function eligible(source: Source, s: Settings): boolean {
  if (source.kind !== s.kind) return false;
  if (source.kind !== "mob") return source.level[0] <= s.skill;
  return source.level[1] >= s.minLevel && source.level[0] <= s.maxLevel && (s.elites || !source.elite);
}

// Units beyond what the market absorbs (vol24 / 24 per hour) are valued at the
// vendor price: flooding the AH does not turn into gold.
export function itemGoldPerHour(item: Item, perHour: number, price: MarketPrice | undefined) {
  const net = auctionNet(item, price);
  const sold = net > item.vendor ? Math.min(perHour, price!.vol24 / 24) : 0;
  return { sold, goldPerHour: sold * net + (perHour - sold) * item.vendor };
}

// The cheapest listing overstates value when cheap units just sold out and only
// overpriced listings remain, so cap it at what buyers actually paid.
export function fairPrice(price: MarketPrice): number {
  return price.sold24 > 0 ? Math.min(price.ask, price.sold24) : price.ask;
}

function auctionNet(item: Item, price: MarketPrice | undefined): number {
  return price && !item.soulbound && price.vol24 > 0 ? fairPrice(price) * (1 - AH_CUT) : 0;
}

export function unitValue(item: Item, price: MarketPrice | undefined): number {
  return Math.max(item.vendor, auctionNet(item, price));
}

export function valuePerAction(source: Source, world: World, prices: Map<number, MarketPrice>): number {
  return source.loot.reduce((sum, [id, n]) => sum + n * unitValue(world.items[id], prices.get(id)), source.coin);
}

export function rankZones(world: World, prices: Map<number, MarketPrice>, s: Settings): ZoneResult[] {
  const byZone = new Map<number, { source: Source; spawns: number }[]>();
  for (const source of world.sources) {
    if (!eligible(source, s)) continue;
    for (const [zone, spawns] of source.zones) {
      byZone.set(zone, [...(byZone.get(zone) ?? []), { source, spawns }]);
    }
  }

  const results: ZoneResult[] = [];
  for (const zone of world.zones) {
    const present = byZone.get(zone.id);
    if (!present) continue;
    const spawns = present.reduce((sum, p) => sum + p.spawns, 0);
    const units = new Map<number, number>();
    let coin = 0;
    for (const { source, spawns: n } of present) {
      const actions = (s.actionsPerHour * n) / spawns;
      coin += actions * source.coin;
      for (const [id, count] of source.loot) units.set(id, (units.get(id) ?? 0) + actions * count);
    }
    const items: ItemYield[] = [...units].map(([id, perHour]) => {
      const item = world.items[id];
      return { id, item, perHour, ...itemGoldPerHour(item, perHour, prices.get(id)) };
    });
    items.sort((a, b) => b.goldPerHour - a.goldPerHour);
    results.push({
      zone,
      spawns,
      coinPerHour: coin,
      goldPerHour: coin + items.reduce((sum, i) => sum + i.goldPerHour, 0),
      items,
      sources: present
        .map(({ source, spawns }) => ({ source, spawns, perAction: valuePerAction(source, world, prices) }))
        .sort((a, b) => b.perAction - a.perAction),
    });
  }
  return results.sort((a, b) => b.goldPerHour - a.goldPerHour);
}
