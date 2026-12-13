// Expected loot per kill/gather from cmangos loot tables.
//
// cmangos semantics:
// - groupid 0: every row rolls independently at ChanceOrQuestChance %.
// - groupid > 0: exactly one row of the group drops at most. Rows with an
//   explicit chance use it; rows with chance 0 share what is left of 100 %.
// - mincountOrRef < 0: the row references reference_loot_template entry
//   -mincountOrRef, rolled maxcount times.
// - ChanceOrQuestChance < 0: quest-only drop, skipped. Rows with a
//   condition_id are skipped too (seasonal, quest-gated, ...).

export interface LootRow {
  entry: number;
  item: number;
  chance: number;
  group: number;
  minOrRef: number;
  max: number;
  condition: number;
}

export type LootTable = Map<number, LootRow[]>;

export function indexLoot(rows: LootRow[]): LootTable {
  const table: LootTable = new Map();
  for (const r of rows) {
    const list = table.get(r.entry);
    if (list) list.push(r);
    else table.set(r.entry, [r]);
  }
  return table;
}

/**
 * Expected count of each item from one roll of `entry`. When `shared` is given,
 * top-level references are not expanded but recorded there as
 * referenceId -> expected rolls, so callers can store shared tables once.
 */
export function expectedLoot(
  table: LootTable,
  refs: LootTable,
  entry: number,
  shared?: Map<number, number>,
  depth = 0,
): Map<number, number> {
  const out = new Map<number, number>();
  if (depth > 5) return out;
  const rows = (table.get(entry) ?? []).filter((r) => r.chance >= 0 && r.condition === 0);

  const add = (row: LootRow, probability: number) => {
    if (probability <= 0) return;
    if (row.minOrRef < 0 && shared) {
      const ref = -row.minOrRef;
      shared.set(ref, (shared.get(ref) ?? 0) + probability * row.max);
    } else if (row.minOrRef < 0) {
      const sub = expectedLoot(refs, refs, -row.minOrRef, undefined, depth + 1);
      for (const [item, n] of sub) out.set(item, (out.get(item) ?? 0) + n * probability * row.max);
    } else {
      const avg = (row.minOrRef + row.max) / 2;
      out.set(row.item, (out.get(row.item) ?? 0) + probability * avg);
    }
  };

  const groups = new Map<number, LootRow[]>();
  for (const row of rows) {
    if (row.group === 0) add(row, row.chance / 100);
    else {
      const group = groups.get(row.group);
      if (group) group.push(row);
      else groups.set(row.group, [row]);
    }
  }
  for (const group of groups.values()) {
    const explicit = group.filter((r) => r.chance > 0);
    const equal = group.filter((r) => r.chance === 0);
    const rest = Math.max(0, 100 - explicit.reduce((s, r) => s + r.chance, 0));
    for (const r of explicit) add(r, r.chance / 100);
    for (const r of equal) add(r, rest / equal.length / 100);
  }
  return out;
}
