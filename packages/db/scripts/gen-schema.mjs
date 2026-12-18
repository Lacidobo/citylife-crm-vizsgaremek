// Egyszeri generátor: PRAGMA table_info alapján készít Drizzle sémát a baseline SQL-ből.
// A kimenet (src/schema.ts) ezután kézzel tartott; FK-k és CHECK-ek a baseline SQL-ben vannak.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "schema-"));
const dbPath = join(dir, "b.sqlite");

import { readdirSync } from "node:fs";

for (const file of readdirSync("migrations")
  .filter((f) => f.endsWith(".sql"))
  .sort()) {
  execFileSync("sqlite3", [dbPath], { input: readFileSync(`migrations/${file}`) });
}
const q = (sql) => JSON.parse(execFileSync("sqlite3", ["-json", dbPath, sql]).toString() || "[]");

const camel = (s) => s.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());
const tables = q(
  "select name, sql from sqlite_master where type='table' and name not like 'sqlite_%' order by name",
);
const indexes = q(
  "select name, tbl_name, sql from sqlite_master where type='index' and sql is not null",
);

const lit = (d) => {
  if (d === null || d === undefined) return null;
  if (/^'.*'$/.test(d)) return JSON.stringify(d.slice(1, -1).replaceAll("''", "'"));
  if (/^-?\d+(\.\d+)?$/.test(d)) return d;
  if (/^(true|false)$/i.test(d)) return d.toLowerCase();
  return `sql\`${d}\``;
};

let out = `// GENERÁLT (scripts/gen-schema.mjs), utána kézzel tartott. A FK-k és CHECK-ek a migrations/0000_baseline.sql-ben vannak.
import { sql } from "drizzle-orm";
import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
`;
for (const t of tables) {
  const cols = q(`pragma table_info('${t.name}')`);
  const pks = cols.filter((c) => c.pk > 0).sort((a, b) => a.pk - b.pk);
  const auto = /AUTOINCREMENT/i.test(t.sql);
  const lines = cols.map((c) => {
    const isBool = /^(true|false)$/i.test(c.dflt_value ?? "") && /INT/i.test(c.type);
    const base = /INT/i.test(c.type) ? "integer" : "text";
    let e = isBool ? `integer("${c.name}", { mode: "boolean" })` : `${base}("${c.name}")`;
    if (pks.length === 1 && c.pk === 1)
      e += base === "integer" && auto ? ".primaryKey({ autoIncrement: true })" : ".primaryKey()";
    if (c.notnull && !(pks.length === 1 && c.pk === 1)) e += ".notNull()";
    const d = lit(c.dflt_value);
    if (d !== null) e += `.default(${d})`;
    return `  ${camel(c.name)}: ${e},`;
  });
  const extras = [];
  if (pks.length > 1)
    extras.push(`primaryKey({ columns: [${pks.map((p) => `t.${camel(p.name)}`).join(", ")}] })`);
  for (const ix of indexes.filter((i) => i.tbl_name === t.name)) {
    const m = ix.sql.match(/\(([^)]*)\)/);
    const ixCols = m[1].split(",").map((s) => `t.${camel(s.replace(/[`"\s]/g, ""))}`);
    extras.push(
      `${/UNIQUE/i.test(ix.sql) ? "uniqueIndex" : "index"}("${ix.name}").on(${ixCols.join(", ")})`,
    );
  }
  out += `\nexport const ${camel(t.name)} = sqliteTable(\n  "${t.name}",\n  {\n${lines.join("\n")}\n  }${extras.length ? `,\n  (t) => [${extras.join(", ")}]` : ""}\n);\n`;
}
writeFileSync("src/schema.ts", out);
console.log(`${tables.length} tábla, ${indexes.length} index`);
