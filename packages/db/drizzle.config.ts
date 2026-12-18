import { defineConfig } from "drizzle-kit";

// `pull` egy helyi sqlite-fájlból introspektál (a D1-export betöltve); a
// `generate` a schema.ts-ből készít D1-kompatibilis migrációt.
export default defineConfig({
  dialect: "sqlite",
  schema: "./src/schema.ts",
  out: process.env.DRIZZLE_OUT ?? "./migrations",
  dbCredentials: { url: process.env.INTROSPECT_DB_URL ?? "file:./.introspect.sqlite" },
});
