import type { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";

it("a régi jegyzetek szerzőjét, dátumát és szövegét változatlanul megőrzi a migráció", async () => {
  const migrations = (
    env as unknown as { TEST_MIGRATIONS: Parameters<typeof applyD1Migrations>[1] }
  ).TEST_MIGRATIONS;
  const migration = migrations.find((migration) => migration.name.startsWith("0013_"));
  expect(migration).toBeDefined();
  await env.DB.prepare(
    "CREATE TABLE history_migration_probe(id INTEGER PRIMARY KEY,lead_id INTEGER,kind TEXT,body TEXT,actor_id TEXT,actor_name TEXT,created_at TEXT)",
  ).run();
  try {
    const insert = env.DB.prepare(
      "INSERT INTO history_migration_probe(id,lead_id,kind,body,actor_id,actor_name,created_at) VALUES(?,1,?,?,'sales1','Szerző','2025-01-02 10:00:00')",
    );
    await env.DB.batch([
      insert.bind(1, "note", "Régi kézi jegyzet"),
      insert.bind(2, "note", "E-mail-ajánlat elküldve. Feladó: iroda@example.test"),
      insert.bind(3, "created", "Létrehozta az ügyfelet."),
      insert.bind(4, "follow_up", "Utánkövetés beállítva."),
    ]);
    const before = (await env.DB.prepare("SELECT * FROM history_migration_probe ORDER BY id").all())
      .results;
    await env.DB.batch(
      migration!.queries.map((query) =>
        env.DB.prepare(query.replaceAll("crm_lead_notes", "history_migration_probe")),
      ),
    );
    const after = (await env.DB.prepare("SELECT * FROM history_migration_probe ORDER BY id").all())
      .results;
    expect(after.map(({ origin: _origin, edited_at: _editedAt, ...rest }) => rest)).toEqual(before);
    expect(after.map((row) => row.origin)).toEqual(["manual", "system", "system", "system"]);
    expect(after.every((row) => row.edited_at === "")).toBe(true);
    await insert.bind(5, "note", "Új automatikus napló").run();
    expect(
      (await env.DB.prepare("SELECT origin FROM history_migration_probe WHERE id=5").first())
        ?.origin,
    ).toBe("system");
  } finally {
    await env.DB.prepare("DROP TABLE history_migration_probe").run();
  }
});
