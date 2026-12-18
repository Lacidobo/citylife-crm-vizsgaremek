import { createDb } from "@crm/db";
import type { MiddlewareHandler } from "hono";
import { cachedKeyReader, verifiedAccessEmail } from "../lib/access";
import {
  findActiveUserByEmail,
  findActiveUserById,
  parseAliases,
  toViewer,
} from "../services/users";
import { type AppEnv, NO_ACCESS_MESSAGE } from "../types";

export const SYNTHETIC_COOKIE = "__crm_synthetic_user";
export const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function cookieValue(header: string | undefined, name: string): string | null {
  const values = (header ?? "")
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part.startsWith(`${name}=`));
  return values.length === 1 ? (values[0] as string).slice(name.length + 1) : null;
}

const json = (status: number, error: string, code?: string) =>
  Response.json(code ? { error, code } : { error }, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });

/**
 * Hitelesítés: Access JWT (éles) vagy helyi szintetikus süti (csak localhoston, CRM_AUTH_MODE=synthetic).
 * Fail-closed: hiányzó/hibás token 401, ismeretlen vagy inaktív felhasználó 403.
 */
export const authenticate: MiddlewareHandler<AppEnv> = async (c, next) => {
  const db = createDb(c.env.DB);
  const url = new URL(c.req.url);

  if (c.env.CRM_AUTH_MODE === "synthetic") {
    if (!LOCAL_HOSTS.has(url.hostname))
      return json(503, "A tesztpéldány hitelesítése még nincs beállítva.");
    const id = cookieValue(c.req.header("Cookie"), SYNTHETIC_COOKIE);
    const user = id ? await findActiveUserById(db, id) : null;
    if (!user) return json(401, "Engedélyezett tesztfelhasználó szükséges.");
    c.set("viewer", toViewer(user, c.env.CRM_BOSS_ID || undefined));
    return next();
  }

  const email = await verifiedAccessEmail(
    c.req.header("Cf-Access-Jwt-Assertion"),
    { teamDomain: c.env.ACCESS_TEAM_DOMAIN ?? "", audience: c.env.ACCESS_AUDIENCE ?? "" },
    cachedKeyReader(),
  );
  if (!email) return json(401, "Igazolt belépés szükséges.");
  const user = await findActiveUserByEmail(db, email, parseAliases(c.env.CRM_EMAIL_ALIASES));
  if (!user) return json(403, NO_ACCESS_MESSAGE);
  c.set("viewer", toViewer(user, c.env.CRM_BOSS_ID || undefined));
  return next();
};

/** Módosító kérések csak azonos eredetről (CSRF-védelem), mint a régi kapu. */
export const sameOriginWrites: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!["GET", "HEAD", "OPTIONS"].includes(c.req.method)) {
    const origin = new URL(c.req.url).origin;
    if (c.req.header("Origin") !== origin || c.req.header("Sec-Fetch-Site") === "cross-site") {
      return json(403, "Eltérő eredetű módosítás nem engedélyezett.", "invalid_origin");
    }
  }
  return next();
};
