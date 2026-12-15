// Checks for decoded JSON from outside: tk.gg in the browser, forever-db and AzerothAngler in the build. Each returns
// its value typed, or throws a TypeError that says what it expected.

export const shapeError = (expected: string, got: unknown) => new TypeError(`expected ${expected}, got ${JSON.stringify(got)}`);

export function record(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw shapeError("an object", value);
  return value as Record<string, unknown>;
}

export function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw shapeError("an array", value);
  return value;
}

export function text(value: unknown): string {
  if (typeof value !== "string") throw shapeError("a string", value);
  return value;
}

/** A finite number, or null where the value is unknown. */
export function cell(value: unknown): number | null {
  if (value === null || (typeof value === "number" && Number.isFinite(value))) return value;
  throw shapeError("a number or null", value);
}

export function finite(value: unknown): number {
  const n = cell(value);
  if (n === null) throw shapeError("a number", value);
  return n;
}

/** A row of cells with exactly `length` entries, one per field name. */
export function row(value: unknown, length: number): (number | null)[] {
  const cells = list(value).map(cell);
  if (cells.length !== length) throw shapeError(`${length} cells`, value);
  return cells;
}

/** Unique field names that include every name the reader looks up, so each name has one index. */
export function fieldNames(value: unknown, required: string[]): string[] {
  const names = list(value).map(text);
  if (new Set(names).size !== names.length) throw shapeError("unique field names", names);
  const missing = required.filter((name) => !names.includes(name));
  if (missing.length > 0) throw new TypeError(`missing fields ${missing.join(", ")}`);
  return names;
}
