import type { MarketPrice } from "../src/lib/scoring";
import type { Item, Mob, World } from "../src/lib/world";

/** A synthetic level 50-52 mob in Winterspring (zone 618), shared by the farm view and navigation tests. */
export const mob = (id: number): Mob => ({ kind: "mob", id, name: `mob ${id}`, zones: [[618, 4]], loot: [], refs: [], level: [50, 52], elite: false, hostile: true, respawn: 1, coin: 0 });

/** A synthetic tradeable item; only the vendor price and soulbound flag matter to scoring. */
export const item = (vendor: number, soulbound = false): Item => ({
  name: "x",
  quality: 1,
  vendor,
  soulbound,
  bonding: soulbound ? 1 : 0,
  unique: false,
  cls: 7,
  sub: 0,
  slot: 0,
  level: 1,
  requiredLevel: 0,
  armor: 0,
  block: 0,
  speed: 0,
  stats: [],
  resistances: [],
  durability: 0,
  bagSlots: 0,
  randomEnchant: false,
  description: "",
});

const oracleMob = (id: number, coin: number, loot: Mob["loot"]): Mob => ({
  kind: "mob",
  id,
  name: `mob ${id}`,
  zones: [[id, 1]],
  loot,
  refs: [],
  level: [50, 50],
  elite: false,
  hostile: true,
  respawn: 1,
  coin,
});

/**
 * The shared numerical oracle: zones A-D (ids 1-4), one level 50 mob each, coin per kill 5, 150, 50 and 0.
 * Only A drops items: Cloth (id 1, vendor 10) 0.25 and Gem (id 2, vendor 100) 0.025 per kill.
 * At 20 kills per hour A earns coin 100, vendor 30, net auction 6650: expected 6780, frequent 2030, infrequent 4750.
 */
export const oracleWorld: World = {
  source: "test",
  zones: [
    { id: 1, name: "A" },
    { id: 2, name: "B" },
    { id: 3, name: "C" },
    { id: 4, name: "D" },
  ],
  items: { 1: { ...item(10), name: "Cloth" }, 2: { ...item(100), name: "Gem" } },
  lootTables: {},
  sources: [
    oracleMob(1, 5, [[1, 0.25], [2, 0.025]]),
    oracleMob(2, 150, []),
    oracleMob(3, 50, []),
    oracleMob(4, 0, []),
  ],
};

/** The overview prices behind the oracle: Cloth asks 1000 with 48 sold a day, Gem asks 10000 with 24 sold a day. */
export const oraclePrices = new Map<number, MarketPrice>([
  [1, { ask: 1000, sold24: 1000, vol24: 48 }],
  [2, { ask: 10000, sold24: 10000, vol24: 24 }],
]);

export const ORACLE_RATE = 20;
