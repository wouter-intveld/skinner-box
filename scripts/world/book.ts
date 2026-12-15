// The loot book: classic-db's loot tables turned into expected yields, with shared tables kept apart so world.json
// stores each once.

import type { Loot, LootYield, Source } from "../../src/lib/world";
import type { ClassicDb } from "../sources/classicDb";
import { containerCoin, expectedLoot, indexLoot, openContainers, type ExpectedLoot, type LootTable } from "./loot";

export type Yield = Pick<Source, "coin" | "loot" | "refs">;

export const round = (n: number) => Number(n.toPrecision(4));

export const scale = (loot: Loot, factor: number): Loot => loot.map(([item, n]) => [item, round(n * factor)]);

const hasLoot = ({ coin, loot }: LootYield) => coin > 0 || loot.length > 0;

/** Whether a source yields anything, from its own loot or its shared tables. */
export const yieldsAnything = (y: Yield) => hasLoot(y) || y.refs.length > 0;

/** `loot` with corrections added. They only touch a source's own loot, so the merged counts stay positive. */
export function corrected(loot: Loot, corrections: Map<number, number>): Loot {
  const merged = new Map(loot);
  for (const [item, n] of corrections) merged.set(item, round((merged.get(item) ?? 0) + n));
  return [...merged].filter(([, n]) => n !== 0);
}

export interface LootBook {
  /** Containers that open without a key (crates, trunks, clams), which count as their contents. */
  containers: Map<number, ExpectedLoot>;
  sharedTable: (ref: number) => LootYield;
  toLoot: (expected: Map<number, number>) => LootYield;
  roll: (table: LootTable, entry: number) => Yield;
  /** Like `roll`, with the shared tables added to the entry's own loot. */
  rollFlat: (table: LootTable, entry: number) => LootYield;
  /** Expected count per item from a source's own loot and its shared tables, added up as the app does. */
  itemCounts: (source: Pick<Source, "loot" | "refs">) => Map<number, number>;
}

export function lootBook({ loot, openable }: Pick<ClassicDb, "loot" | "openable">): LootBook {
  const refs = indexLoot(loot.reference);
  const itemLoot = indexLoot(loot.item);
  const containers = new Map<number, ExpectedLoot>();
  for (const { id, minMoney, maxMoney } of openable) {
    const coin = containerCoin(minMoney, maxMoney);
    if (coin || itemLoot.has(id)) containers.set(id, { coin, items: expectedLoot(itemLoot, refs, id) });
  }

  const toLoot = (expected: Map<number, number>): LootYield => {
    const { coin, items } = openContainers(expected, containers);
    return { coin, loot: [...items].filter(([, n]) => n > 0).map(([item, n]) => [item, round(n)]) };
  };
  const shared = new Map<number, LootYield>();
  const sharedTable = (ref: number) => {
    if (!shared.has(ref)) shared.set(ref, toLoot(expectedLoot(refs, refs, ref)));
    return shared.get(ref)!;
  };

  return {
    containers,
    sharedTable,
    toLoot,
    roll(table, entry) {
      const rolls = new Map<number, number>();
      const own = toLoot(expectedLoot(table, refs, entry, rolls));
      return { ...own, refs: [...rolls].filter(([ref]) => hasLoot(sharedTable(ref))).map(([ref, n]) => [ref, round(n)]) };
    },
    rollFlat: (table, entry) => toLoot(expectedLoot(table, refs, entry)),
    itemCounts({ loot, refs }) {
      const counts = new Map(loot);
      for (const [ref, rolls] of refs) {
        for (const [item, n] of sharedTable(ref).loot) counts.set(item, (counts.get(item) ?? 0) + rolls * n);
      }
      return counts;
    },
  };
}
