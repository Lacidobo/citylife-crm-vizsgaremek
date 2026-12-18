import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig(async () => {
  // A D1-séma a packages/db baseline- és további migrációiból épül fel, minden teszt-futásban.
  const migrations = await readD1Migrations(
    new URL("../../packages/db/migrations", import.meta.url).pathname,
  );
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: "./wrangler.jsonc" },
        // A helyi .dev.vars titkai (pl. valódi Firecrawl-kulcs) nem szivároghatnak a tesztekbe.
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migrations,
            CRM_AUTH_MODE: "synthetic",
            FIRECRAWL_API_KEY: "",
            OPENAI_API_KEY: "",
          },
        },
      }),
    ],
    test: { include: ["test/**/*.test.ts"], setupFiles: ["./test/setup.ts"] },
  };
});
