// A meglévő vevői folyamatok (keresés, párosítás, fantom-illesztés, igény módosítása) védőrétege: az ügyfélnek
// láthatónak és vevő-szerepkörűnek kell lennie. Ez a régi Fresh Meat köztes réteg viselkedése: kapcsolótól függetlenül él.
import { FreshError, positive } from "@crm/domain";
import type { MiddlewareHandler } from "hono";
import { refreshProfile, requireBuyer, visibleCustomer } from "../services/fresh-customers";
import { isStatusOnlyUpdate } from "../services/leads";
import type { AppEnv } from "../types";

const BUYER_ACTIONS = new Set([
  "search_city_life",
  "search_city_life_owners",
  "search_external_source",
  "refresh_match_owners",
  "create_match",
  "create_matches",
  "update_match",
]);

const reply = (status: number, error: string) => Response.json({ error }, { status });

export const buyerGuard: MiddlewareHandler<AppEnv> = async (c, next) => {
  const url = new URL(c.req.url);
  const isCrmPost = url.pathname === "/api/crm" && c.req.method === "POST";
  const isPhantomLookup =
    url.pathname === "/api/phantom-properties" &&
    c.req.method === "GET" &&
    url.searchParams.has("leadId");
  if (!isCrmPost && !isPhantomLookup) return next();
  try {
    let payload: Record<string, unknown> = {};
    if (isCrmPost) {
      try {
        payload = await c.req.raw.clone().json();
      } catch {
        throw new FreshError(400, "Hibás JSON-kérés.");
      }
      if (!payload || typeof payload !== "object" || Array.isArray(payload))
        throw new FreshError(400, "Hibás JSON-kérés.");
    }
    const needs =
      isPhantomLookup ||
      BUYER_ACTIONS.has(payload.action as string) ||
      payload.action === "update_lead";
    if (!needs) return next();
    const viewer = c.get("viewer");
    const id = positive(Number(payload.leadId ?? payload.id ?? url.searchParams.get("leadId")));
    await visibleCustomer(c.env, viewer, id);
    if (payload.action === "update_lead") {
      const role = await c.env.DB.prepare("SELECT buyer FROM crm_customer_roles WHERE lead_id=?")
        .bind(id)
        .first<{ buyer: number }>();
      if (role && !role.buyer && !isStatusOnlyUpdate(payload))
        throw new FreshError(409, "Előbb külön megerősítéssel add hozzá a vevői szerepkört.");
      await next();
      if (c.res.ok) await refreshProfile(c.env, id);
      return;
    }
    await requireBuyer(c.env, id);
  } catch (error) {
    return error instanceof FreshError
      ? reply(error.status, error.message)
      : reply(503, "A vevői jogosultság ellenőrzése most nem sikerült.");
  }
  return next();
};
