// Az admin felületről szerkeszthető rendszerbeállítások. Minden beállítás egy környezeti változót ír felül
// (CRM_FEATURE_FLAGS, CRM_AUDIT_CONFIG, …): ha az adatbázisban van sor, az érvényes, különben a wrangler
// `vars` értéke. A kérések az aktuális értéket rövid ideig (izolátumonként) gyorsítótárból kapják; mentéskor
// az adott izolátum gyorsítótára azonnal ürül, a többi legfeljebb CACHE_MS múlva frissül.
import { isValidEmail } from "@crm/domain";
import type { Bindings, Viewer } from "../types";
import { logAdminEvent } from "./admin-log";

export const SETTING_KEYS = [
  "CRM_FEATURE_FLAGS",
  "CRM_AUDIT_CONFIG",
  "CRM_EMAIL_ALIASES",
  "CRM_MORNING_DIGEST",
  "CRM_PUSH_ENABLED",
  "CRM_BOSS_ID",
] as const;
export type SettingKey = (typeof SETTING_KEYS)[number];

export const SETTING_LABELS: Record<SettingKey, string> = {
  CRM_FEATURE_FLAGS: "Funkciókapcsolók",
  CRM_AUDIT_CONFIG: "Aktivitásmérés",
  CRM_EMAIL_ALIASES: "E-mail aliasok",
  CRM_MORNING_DIGEST: "Reggeli feladatlista",
  CRM_PUSH_ENABLED: "Push-értesítések",
  CRM_BOSS_ID: "Vezető (riportok, boss-only értesítések)",
};

export const FEATURES = ["viewing_sms_reminders", "fresh_meat", "business_advertiser_search"];
const USER_ID = /^[a-z0-9_-]{1,80}$/;
const CACHE_MS = 15_000;

let cache: { at: number; values: Partial<Record<SettingKey, string>> } | null = null;

/** Teszteknek és mentés után: a következő kérés az adatbázisból olvas. */
export function clearSettingsCache(): void {
  cache = null;
}

export async function storedSettings(
  db: D1Database,
  now = Date.now(),
): Promise<Partial<Record<SettingKey, string>>> {
  if (cache && now - cache.at < CACHE_MS) return cache.values;
  const { results } = await db
    .prepare("SELECT key, value FROM crm_app_settings")
    .all<{ key: string; value: string }>();
  const values: Partial<Record<SettingKey, string>> = {};
  for (const row of results)
    if ((SETTING_KEYS as readonly string[]).includes(row.key))
      values[row.key as SettingKey] = row.value;
  cache = { at: now, values };
  return values;
}

/** A környezet a tárolt beállításokkal felülírva. Olvasási hiba esetén a változatlan környezet marad. */
export async function effectiveEnv(env: Bindings): Promise<Bindings> {
  try {
    const stored = await storedSettings(env.DB);
    return Object.keys(stored).length ? { ...env, ...stored } : env;
  } catch (error) {
    console.warn("app_settings_read_failed", error instanceof Error ? error.name : "Error");
    return env;
  }
}

export class SettingError extends Error {
  constructor(message: string) {
    super(message);
  }
}

const object = (raw: string): Record<string, unknown> => {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new SettingError("A beállítás nem érvényes JSON.");
  }
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new SettingError("A beállításnak objektumnak kell lennie.");
  return value as Record<string, unknown>;
};

const userIds = (value: unknown, label: string): string[] => {
  if (!Array.isArray(value) || value.some((id) => typeof id !== "string" || !USER_ID.test(id)))
    throw new SettingError(`${label}: a felhasználó-azonosítók listája hibás.`);
  return [...new Set(value as string[])];
};

/**
 * Egy beállítás érvényesítése és normalizálása (kanonikus JSON / "true" | "false" / azonosító).
 * `activeUsers`: a létező aktív felhasználók azonosítói (a vezető és az aliasok célpontja ezek közül való).
 */
export function normalizeSetting(key: SettingKey, raw: unknown, activeUsers: string[]): string {
  const value = typeof raw === "string" ? raw : JSON.stringify(raw ?? "");
  switch (key) {
    case "CRM_FEATURE_FLAGS": {
      const input = object(value);
      const out: Record<string, unknown> = {};
      for (const [name, flag] of Object.entries(input)) {
        if (!FEATURES.includes(name)) throw new SettingError(`Ismeretlen funkció: ${name}.`);
        if (!flag || typeof flag !== "object") throw new SettingError(`${name}: hibás beállítás.`);
        const f = flag as Record<string, unknown>;
        const entry: Record<string, unknown> = {
          enabled: f.enabled === true,
          userIds: userIds(f.userIds ?? [], name),
        };
        if (name === "fresh_meat") {
          const mode = f.notifications ?? "preview";
          if (!["preview", "boss-only", "lead-owner"].includes(String(mode)))
            throw new SettingError("Fresh Meat: ismeretlen értesítési mód.");
          entry.notifications = mode;
          if (f.colleagueAccess === true) entry.colleagueAccess = true;
        }
        out[name] = entry;
      }
      return JSON.stringify(out);
    }
    case "CRM_AUDIT_CONFIG": {
      const input = object(value);
      const idle = Number(input.idleSeconds ?? 180);
      if (!Number.isInteger(idle) || idle < 60 || idle > 600)
        throw new SettingError("Az inaktivitási idő 60 és 600 másodperc között lehet.");
      return JSON.stringify({
        enabled: input.enabled === true,
        usage: input.usage !== false,
        logins: input.logins === true,
        actions: input.actions === true,
        idleSeconds: idle,
      });
    }
    case "CRM_EMAIL_ALIASES": {
      const input = object(value);
      const out: Record<string, string> = {};
      for (const [email, id] of Object.entries(input)) {
        const address = email.trim().toLowerCase();
        if (!isValidEmail(address)) throw new SettingError(`Hibás e-mail-cím: ${email}.`);
        if (typeof id !== "string" || !activeUsers.includes(id))
          throw new SettingError(`${address}: a cél felhasználó nem létező vagy nem aktív.`);
        out[address] = id;
      }
      return JSON.stringify(out);
    }
    case "CRM_MORNING_DIGEST":
    case "CRM_PUSH_ENABLED": {
      const on = raw === true || value === "true";
      if (!on && raw !== false && value !== "false")
        throw new SettingError("Az értéknek igaznak vagy hamisnak kell lennie.");
      return on ? "true" : "false";
    }
    case "CRM_BOSS_ID": {
      const id = value.trim();
      if (!activeUsers.includes(id))
        throw new SettingError("Válassz aktív felhasználót vezetőnek.");
      return id;
    }
  }
}

export interface SettingView {
  key: SettingKey;
  label: string;
  value: string;
  source: "admin" | "default";
  defaultValue: string;
  updatedAt: string;
  updatedByName: string;
}

export async function listSettings(env: Bindings): Promise<SettingView[]> {
  const { results } = await env.DB.prepare(
    "SELECT key, value, updated_by_name, updated_at FROM crm_app_settings",
  ).all<{ key: string; value: string; updated_by_name: string; updated_at: string }>();
  const rows = new Map(results.map((row) => [row.key, row]));
  return SETTING_KEYS.map((key) => {
    const row = rows.get(key);
    const defaultValue = String(env[key] ?? "");
    return {
      key,
      label: SETTING_LABELS[key],
      value: row ? row.value : defaultValue,
      source: row ? "admin" : "default",
      defaultValue,
      updatedAt: row?.updated_at ?? "",
      updatedByName: row?.updated_by_name ?? "",
    };
  });
}

async function activeUserIds(db: D1Database): Promise<string[]> {
  const { results } = await db
    .prepare("SELECT id FROM crm_users WHERE active = 1")
    .all<{ id: string }>();
  return results.map((row) => row.id);
}

/** Beállítás mentése (vagy `reset`-tel visszaállítása az alapértékre), naplózva. */
export async function saveSetting(
  env: Bindings,
  actor: Viewer,
  key: SettingKey,
  input: { value?: unknown; reset?: boolean },
): Promise<void> {
  const current = (await listSettings(env)).find((item) => item.key === key) as SettingView;
  const now = new Date().toISOString();
  if (input.reset) {
    if (current.source === "default") return;
    await env.DB.prepare("DELETE FROM crm_app_settings WHERE key = ?").bind(key).run();
    await logAdminEvent(env.DB, actor, {
      action: "setting_reset",
      targetType: "setting",
      targetId: key,
      summary: `${SETTING_LABELS[key]}: visszaállítva az alapértékre`,
      details: { before: current.value, after: current.defaultValue },
    });
  } else {
    const value = normalizeSetting(key, input.value, await activeUserIds(env.DB));
    if (current.source === "admin" && value === current.value) return;
    await env.DB.prepare(
      `INSERT INTO crm_app_settings (key, value, updated_by_id, updated_by_name, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by_id = excluded.updated_by_id,
         updated_by_name = excluded.updated_by_name, updated_at = excluded.updated_at`,
    )
      .bind(key, value, actor.id, actor.name, now)
      .run();
    await logAdminEvent(env.DB, actor, {
      action: "setting_update",
      targetType: "setting",
      targetId: key,
      summary: `${SETTING_LABELS[key]}: módosítva`,
      details: { before: current.value, after: value },
    });
  }
  clearSettingsCache();
}
