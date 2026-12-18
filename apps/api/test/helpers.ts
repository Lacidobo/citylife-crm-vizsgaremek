import { env } from "cloudflare:workers";
import { app } from "../src/index";
import { clearSettingsCache } from "../src/services/app-settings";

export const ORIGIN = "http://localhost";

export async function seedUsers() {
  await env.DB.prepare("DELETE FROM crm_users").run();
  const insert = env.DB.prepare(
    "INSERT INTO crm_users (id, name, email, role, active, can_view_all, can_reassign, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, '2026-01-01', '2026-01-01')",
  );
  await env.DB.batch([
    insert.bind("admin1", "Admin Egy", "admin1@example.test", "admin", 1, 1, 1),
    insert.bind("sales1", "Eladó Egy", "sales1@example.test", "sales", 1, 0, 0),
    insert.bind("sales2", "Eladó Kettő", "sales2@example.test", "sales", 1, 0, 0),
    insert.bind("lead-mgr", "Vezető", "mgr@example.test", "sales", 1, 1, 1),
    insert.bind("gone", "Inaktív", "gone@example.test", "sales", 0, 0, 0),
  ]);
}

/** Minden crm_* tábla ürítése (és az AUTOINCREMENT számlálók nullázása), majd a teszt-felhasználók betöltése. */
export async function resetAll() {
  const { results } = await env.DB.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'crm\\_%' ESCAPE '\\'",
  ).all<{ name: string }>();
  // Az idegen kulcsok ellenőrzése a batch végéig halasztva: a törlési sorrend nem számít.
  await env.DB.batch([
    env.DB.prepare("PRAGMA defer_foreign_keys = on"),
    ...results.map(({ name }) => env.DB.prepare(`DELETE FROM ${name}`)),
    env.DB.prepare("DELETE FROM sqlite_sequence"),
  ]);
  for (const bucket of [env.DOCUMENTS, env.FRESH_MEAT_PHOTOS]) {
    const { objects } = (await bucket?.list()) ?? { objects: [] };
    if (objects.length) await bucket?.delete(objects.map((o) => o.key));
  }
  clearSettingsCache();
  await seedUsers();
}

/** Kérés a megadott (szintetikus) felhasználóként; a módosító kérések azonos eredetet kapnak. */
export function call(
  path: string,
  user: string | null,
  init: {
    method?: string;
    body?: unknown;
    headers?: Record<string, string>;
    env?: Record<string, unknown>;
  } = {},
) {
  const method = init.method ?? (init.body === undefined ? "GET" : "POST");
  const headers: Record<string, string> = { ...(init.headers ?? {}) };
  if (user) headers.Cookie = `__crm_synthetic_user=${user}`;
  if (method !== "GET") headers.Origin ??= ORIGIN;
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  return app.request(
    `${ORIGIN}${path}`,
    { method, headers, body: init.body === undefined ? undefined : JSON.stringify(init.body) },
    init.env ? { ...env, ...init.env } : env,
  );
}

export const post = (user: string | null, body: Record<string, unknown>) =>
  call("/api/crm", user, { body });

/** Multipart kérés (képfeltöltéssel) a megadott felhasználóként. */
export function callForm(path: string, user: string, form: FormData) {
  return app.request(
    `${ORIGIN}${path}`,
    {
      method: "POST",
      headers: { Cookie: `__crm_synthetic_user=${user}`, Origin: ORIGIN },
      body: form,
    },
    env,
  );
}
