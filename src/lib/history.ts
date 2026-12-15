import { API, fetchJson } from "./prices";
import { fieldNames, finite, list, record, row } from "./shape";

export type HistoryRange = "7d" | "30d" | "all";

/** One hour, or one day for the "all" range. Prices in copper; null where unknown. */
export interface PricePoint {
  t: number;
  /** Cheapest listing (the day's closing ask for daily points). */
  ask: number | null;
  /** Average price paid per unit; null without sales. */
  avg: number | null;
  sold: number | null;
}

export interface PriceHistory {
  points: PricePoint[];
  /** Length of one point; a longer gap between two points means missing data. */
  step: number;
}

/** Whether a chart has something to draw: two points or more, at least one of them with a price. */
export const hasPriceLine = ({ points }: PriceHistory): boolean =>
  points.length > 1 && points.some((p) => p.ask !== null || p.avg !== null);

export interface ItemHistoryResponse {
  series: { t: number[]; ask: (number | null)[]; sold: (number | null)[]; value: (number | null)[] };
  daily: { f: string[]; rows: (number | null)[][] };
}

export function parseItemHistory(raw: unknown): ItemHistoryResponse {
  const body = record(raw);
  const series = record(body.series);
  const t = list(series.t).map(finite);
  const column = (name: string) => row(series[name], t.length);

  const daily = record(body.daily);
  const f = fieldNames(daily.f, ["d", "close", "value", "vol"]);
  const d = f.indexOf("d");
  const rows = list(daily.rows).map((value) => {
    const cells = row(value, f.length);
    finite(cells[d]);
    return cells;
  });
  return { series: { t, ask: column("ask"), sold: column("sold"), value: column("value") }, daily: { f, rows } };
}

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const RANGE_HOURS: Record<HistoryRange, number> = { "7d": 168, "30d": 720, all: 1 };

const average = (value: number | null | undefined, sold: number | null | undefined) =>
  sold && value != null ? value / sold : null;

export function hourlyPoints(r: ItemHistoryResponse): PricePoint[] {
  const { t, ask, sold, value } = r.series;
  return t.map((time, i) => ({ t: time, ask: ask[i], avg: average(value[i], sold[i]), sold: sold[i] }));
}

export function dailyPoints(r: ItemHistoryResponse): PricePoint[] {
  const at = Object.fromEntries(r.daily.f.map((name, i) => [name, i]));
  return r.daily.rows.map((row) => ({
    t: row[at.d]!,
    ask: row[at.close],
    avg: average(row[at.value], row[at.vol]),
    sold: row[at.vol],
  }));
}

// Houses of one world are one market (see toPriceBook): per time slot the
// cheapest ask wins, volumes add up and the sale price is weighted by volume.
export function mergeHistories(histories: PricePoint[][], step: number): PricePoint[] {
  if (histories.length === 1) return histories[0];
  const slots = new Map<number, { ask: number | null; sold: number | null; value: number }>();
  for (const points of histories) {
    for (const p of points) {
      const t = Math.floor(p.t / step) * step;
      const slot = slots.get(t) ?? { ask: null, sold: null, value: 0 };
      if (p.ask !== null) slot.ask = slot.ask === null ? p.ask : Math.min(slot.ask, p.ask);
      if (p.sold !== null) slot.sold = (slot.sold ?? 0) + p.sold;
      if (p.avg !== null && p.sold) slot.value += p.avg * p.sold;
      slots.set(t, slot);
    }
  }
  return [...slots]
    .sort(([a], [b]) => a - b)
    .map(([t, s]) => ({ t, ask: s.ask, avg: average(s.value, s.sold), sold: s.sold }));
}

export async function fetchHistory(keys: string[], item: number, range: HistoryRange): Promise<PriceHistory> {
  const responses = await Promise.all(
    keys.map((key) =>
      fetchJson(`${API}/m/${key}/item/${item}?hours=${RANGE_HOURS[range]}`, `tk.gg history for ${key}`, parseItemHistory),
    ),
  );
  const step = range === "all" ? DAY : HOUR;
  return { points: mergeHistories(responses.map(range === "all" ? dailyPoints : hourlyPoints), step), step };
}
