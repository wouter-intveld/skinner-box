/** Where each wanted column sits in `available`; throws naming every wanted column a source no longer has. */
export function pickColumns<C extends string>(what: string, available: string[], wanted: readonly C[]): [C, number][] {
  const missing = wanted.filter((c) => !available.includes(c));
  if (missing.length) throw new Error(`${what}: missing columns ${missing.join(", ")}`);
  return wanted.map((c) => [c, available.indexOf(c)]);
}

/** The rows of a CSV table, with only the `wanted` columns, which must all exist. */
export function csv<C extends string>(text: string, wanted: readonly C[], what = "csv"): Record<C, string>[] {
  const lines = text.trim().split("\n");
  const split = (line: string) => {
    const out: string[] = [];
    let cur = "";
    let quoted = false;
    for (const ch of line) {
      if (ch === '"') quoted = !quoted;
      else if (ch === "," && !quoted) {
        out.push(cur);
        cur = "";
      } else cur += ch;
    }
    out.push(cur);
    return out;
  };
  const picks = pickColumns(what, split(lines[0]), wanted);
  return lines.slice(1).map((l) => {
    const values = split(l);
    return Object.fromEntries(picks.map(([c, k]) => [c, values[k]])) as Record<C, string>;
  });
}
