export type Row = Record<string, string | number>;

export function columns(sql: string, table: string): string[] {
  const start = sql.indexOf("CREATE TABLE `" + table + "`");
  if (start < 0) throw new Error(`table ${table} not in dump`);
  const body = sql.slice(start, sql.indexOf(") ENGINE", start));
  return [...body.matchAll(/^\s+`(\w+)`/gm)].map((m) => m[1]);
}

export function rows(sql: string, table: string): Row[] {
  const cols = columns(sql, table);
  const marker = "INSERT INTO `" + table + "` VALUES ";
  const out: Row[] = [];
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
      const row: Row = {};
      cols.forEach((c, k) => (row[c] = values[k]));
      out.push(row);
      if (sql[i] === ",") i++;
    }
    at = sql.indexOf(marker, i);
  }
  return out;
}

export function csv(text: string): Record<string, string>[] {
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
  const head = split(lines[0]);
  return lines.slice(1).map((l) => Object.fromEntries(split(l).map((v, i) => [head[i], v])));
}
