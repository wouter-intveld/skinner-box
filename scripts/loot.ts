// Expected loot per kill/gather from cmangos loot tables.
//
// cmangos semantics:
// - groupid 0: every row rolls independently at ChanceOrQuestChance %.
// - groupid > 0: one cumulative roll over shuffled explicit chances.
//   Rows with chance 0 share what is left of 100 %.
// - mincountOrRef < 0: the row references reference_loot_template entry
//   -mincountOrRef, rolled maxcount times.
// - ChanceOrQuestChance < 0: quest-only drop, never paid out. Rows with a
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
const MAX_NESTING = 5;

export type ExpectedLoot = { readonly coin: number; readonly items: Map<number, number> };

export function containerCoin(min: number, max: number): number {
  if (!(0 <= min && min <= max && Number.isFinite(max))) throw new RangeError(`Invalid container money: ${min}..${max}`);
  return (min + max) / 2;
}

/**
 * Replaces each container in `expected` with what opening it yields, nested containers included.
 * `contents` holds the expected yield of one opening for every item that opens without a key.
 */
export function openContainers(
  expected: Map<number, number>,
  contents: Map<number, ExpectedLoot>,
  depth = 0,
): ExpectedLoot {
  const out = new Map<number, number>();
  let coin = 0;
  for (const [item, n] of expected) {
    const inside = depth < MAX_NESTING ? contents.get(item) : undefined;
    if (!inside) {
      out.set(item, (out.get(item) ?? 0) + n);
      continue;
    }
    const nested = openContainers(inside.items, contents, depth + 1);
    coin += n * (inside.coin + nested.coin);
    for (const [id, m] of nested.items) out.set(id, (out.get(id) ?? 0) + n * m);
  }
  return { coin, items: out };
}

// Average the part of the roll left for this row over all sets of predecessors.
function shuffledChance(chances: readonly number[], index: number): number {
  const n = chances.length;
  // Each particular set of k predecessors occurs in k! (n-1-k)! of n! orders.
  const weight = [1 / n];
  for (let k = 1; k < n; k++) weight.push(weight[k - 1] * k / (n - k));

  function sum(start: number, k: number, remaining: number): number {
    let result = weight[k] * Math.min(chances[index], remaining);
    for (let i = start; i < n; i++) {
      if (i !== index && chances[i] < remaining) result += sum(i + 1, k + 1, remaining - chances[i]);
    }
    return result;
  }
  return sum(0, 0, 100);
}

export function expectedLoot(
  table: LootTable,
  refs: LootTable,
  entry: number,
  shared?: Map<number, number>,
  depth = 0,
): Map<number, number> {
  const out = new Map<number, number>();
  if (depth > MAX_NESTING) return out;
  const rows = (table.get(entry) ?? []).filter((r) => r.condition === 0 && (r.chance >= 0 || r.minOrRef > 0));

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
    // Quest items compete in LootGroup::Roll but have no farm value.
    const candidates = group.filter((r) => r.chance !== 0);
    const chances = candidates.map((r) => Math.abs(r.chance));
    const total = chances.reduce((s, chance) => s + chance, 0);
    // Decimal groups in classic-db can sum to 100.00000000000004.
    if (total > 100 + 100 * Number.EPSILON * chances.length) {
      if (chances.length > 20) throw new RangeError(`Loot entry ${entry}, group ${group[0].group}: over 20 explicit rows`);
      candidates.forEach((r, i) => {
        if (r.chance > 0) add(r, shuffledChance(chances, i) / 100);
      });
      continue;
    }
    // Keep the existing remainder calculation for ordinary groups.
    const explicit = candidates.filter((r) => r.chance > 0);
    const equal = group.filter((r) => r.chance === 0);
    const rest = Math.max(0, 100 - explicit.reduce((s, r) => s + r.chance, 0));
    for (const r of explicit) add(r, r.chance / 100);
    for (const r of equal) add(r, rest / equal.length / 100);
  }
  return out;
}
