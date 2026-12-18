#!/usr/bin/env node
// Használat:
//   node tools/official-phones/make-sql.mjs <telefonok.csv> [--overwrite] > backups/official-phones.sql
//   node tools/official-phones/make-sql.mjs --from-legacy <régi-forrás-mappa> [--overwrite] > backups/official-phones.sql
//
// A CSV sorai: `azonosító_vagy_email;telefon` (pl. `anna;+36 30 123 4567`). A `--from-legacy` a régi rendszer
// forrásából olvassa ki a két kódba írt számot. A kimenet (SQL) személyes adatot tartalmaz: a `backups/`
// mappába (gitignore) írd, ne a repóba. Futtatás: `wrangler d1 execute <adatbázis> --remote --file=<sql>`.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildSql, legacyOfficialPhones, parsePhoneRows } from "./lib.mjs";

const args = process.argv.slice(2);
const overwrite = args.includes("--overwrite");
const legacyAt = args.indexOf("--from-legacy");
let rows;
let invalid = [];
if (legacyAt >= 0) {
  const dir = args[legacyAt + 1];
  if (!dir) throw new Error("A --from-legacy után add meg a régi forrás mappáját.");
  rows = legacyOfficialPhones(readFileSync(join(dir, "app/phantom-offer/offer-data.ts"), "utf8"));
} else {
  const file = args.find((arg) => !arg.startsWith("--"));
  if (!file)
    throw new Error(
      "Add meg a telefonszámokat tartalmazó fájlt, vagy használd a --from-legacy kapcsolót.",
    );
  ({ valid: rows, invalid } = parsePhoneRows(readFileSync(file, "utf8")));
}
process.stdout.write(buildSql(rows, { overwrite }));
// A számokat nem írjuk ki, csak a darabszámot.
console.error(`${rows.length} munkatárs${invalid.length ? `, ${invalid.length} hibás sor` : ""}.`);
for (const problem of invalid) console.error(`  ${problem.line}. sor: ${problem.reason}`);
if (invalid.length) process.exitCode = 1;
