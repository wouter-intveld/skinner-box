import { finite, list, record } from "../../src/lib/shape";

export const ID = /^\d+$/;

export const maybe = <T>(value: unknown, check: (v: unknown) => T): T | null =>
  value === null || value === undefined ? null : check(value);

export const numbers = (value: unknown): number[] => list(value).map(finite);

/** Runs `check` on every entry of a keyed table, naming the source, table and key of the first entry that fails. */
export function entries(source: string, table: string, value: unknown, key: RegExp, check: (v: unknown) => void) {
  for (const [k, v] of Object.entries(record(value))) {
    try {
      if (!key.test(k)) throw new TypeError("unexpected key format");
      check(v);
    } catch (e) {
      throw new TypeError(`${source} ${table}[${k}]: ${(e as Error).message}`);
    }
  }
}
