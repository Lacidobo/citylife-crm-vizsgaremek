// Tevékenységnapló: az érintett POST-műveletek előtt rögzíti az állapotot, a sikeres válasz után pedig eseményt jegyez
// (csak azt, ami az adatbázisban ténylegesen megtörtént). Hiba esetén soha nem töri meg a kérést.
import { auditConfig } from "@crm/domain";
import type { MiddlewareHandler } from "hono";
import { finishObservation, OBSERVED_PATHS, prepareObservation } from "../services/audit";
import type { AppEnv } from "../types";

export const auditObserver: MiddlewareHandler<AppEnv> = async (c, next) => {
  const cfg = auditConfig(c.env);
  const url = new URL(c.req.url);
  if (
    !(
      cfg.enabled &&
      cfg.actions &&
      c.req.method === "POST" &&
      OBSERVED_PATHS.includes(url.pathname)
    )
  )
    return next();
  const viewer = c.get("viewer");
  const actor = { id: viewer.id, name: viewer.name, email: viewer.email };
  let observation: Awaited<ReturnType<typeof prepareObservation>> = null;
  try {
    observation = await prepareObservation(c.req.raw, c.env, actor);
  } catch {
    console.warn("crm_audit_event_prepare_failed");
  }
  await next();
  if (!observation) return;
  const work = finishObservation(c.env, observation, c.res.clone()).catch(() =>
    console.warn("crm_audit_event_write_failed"),
  );
  try {
    c.executionCtx.waitUntil(work);
  } catch {
    await work; // nincs végrehajtási környezet (pl. tesztben): megvárjuk
  }
};
