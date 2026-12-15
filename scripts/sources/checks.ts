import { finite, list, record, shapeError } from "../../src/lib/shape";

export const ID = /^\d+$/;

export const maybe = <T>(value: unknown, check: (v: unknown) => T): T | null =>
  value === null || value === undefined ? null : check(value);

export const numbers = (value: unknown): number[] => list(value).map(finite);

/** The value as one of the known names. */
export function oneOf<T extends string>(known: readonly T[], what: string, value: unknown): T {
  const found = known.find((name) => name === value);
  if (found === undefined) throw shapeError(what, value);
  return found;
}

/** Decodes every entry of a keyed table, naming the source, table and key of the first entry that fails. */
export function entries<T>(source: string, table: string, value: unknown, key: RegExp, decode: (v: unknown) => T): Record<string, T> {
  return Object.fromEntries(
    Object.entries(record(value)).map(([k, v]): [string, T] => {
      try {
        if (!key.test(k)) throw new TypeError("unexpected key format");
        return [k, decode(v)];
      } catch (e) {
        throw new TypeError(`${source} ${table}[${k}]: ${(e as Error).message}`);
      }
    }),
  );
}
