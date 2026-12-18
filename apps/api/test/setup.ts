import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";

// Minden tesztfájl előtt az üres D1-re ráépül a teljes séma.
await applyD1Migrations(
  env.DB,
  (env as unknown as { TEST_MIGRATIONS: Parameters<typeof applyD1Migrations>[1] }).TEST_MIGRATIONS,
);
