export type Row<C extends string = string> = Record<C, string | number>;

/** Where each wanted column sits in `available`; throws naming every wanted column a source no longer has. */
function indexOf<C extends string>(what: string, available: string[], wanted: readonly C[]): [C, number][] {
  const missing = wanted.filter((c) => !available.includes(c));
  if (missing.length) throw new Error(`${what}: missing columns ${missing.join(", ")}`);
  return wanted.map((c) => [c, available.indexOf(c)]);
}

export function columns(sql: string, table: string): string[] {
  const start = sql.indexOf("CREATE TABLE `" + table + "`");
  if (start < 0) throw new Error(`table ${table} not in dump`);
  const body = sql.slice(start, sql.indexOf(") ENGINE", start));
  return [...body.matchAll(/^\s+`(\w+)`/gm)].map((m) => m[1]);
}

/** The rows of `table`, with only the `wanted` columns, which must all exist. */
export function rows<C extends string>(sql: string, table: string, wanted: readonly C[]): Row<C>[] {
  const cols = columns(sql, table);
  const picks = indexOf(`table ${table}`, cols, wanted);
  const marker = "INSERT INTO `" + table + "` VALUES ";
  const out: Row<C>[] = [];
  const truncated = (what: string, offset: number) =>
    new Error(`table ${table}: input ends inside ${what} at offset ${offset}`);
  let at = sql.indexOf(marker);
  while (at >= 0) {
    let i = at + marker.length;
    while (sql[i] === "(") {
      i++;
      const values: (string | number)[] = [];
      for (;;) {
        let value: string | number;
        if (sql[i] === "'") {
          let s = "";
          i++;
          while (sql[i] !== "'") {
            if (sql[i] === "\\") i++;
            if (i >= sql.length) throw truncated("a quoted value", i);
            s += sql[i++];
          }
          i++;
          value = s;
        } else {
          let j = i;
          while (sql[j] !== "," && sql[j] !== ")") {
            if (j >= sql.length) throw truncated("an unquoted value", j);
            j++;
          }
          const raw = sql.slice(i, j);
          value = raw === "NULL" ? 0 : Number(raw);
          i = j;
        }
        values.push(value);
        if (sql[i] === ")") break;
        if (i >= sql.length) throw truncated("a row", i);
        i++;
      }
      if (values.length !== cols.length)
        throw new Error(
          `table ${table}: row ending at offset ${i} has ${values.length} values, expected ${cols.length}`,
        );
      i++;
      out.push(Object.fromEntries(picks.map(([c, k]) => [c, values[k]])) as Row<C>);
      if (sql[i] === ",") i++;
    }
    at = sql.indexOf(marker, i);
  }
  return out;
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
  const picks = indexOf(what, split(lines[0]), wanted);
  return lines.slice(1).map((l) => {
    const values = split(l);
    return Object.fromEntries(picks.map(([c, k]) => [c, values[k]])) as Record<C, string>;
  });
}
