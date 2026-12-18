// /api/crm-audit: használati idő mérése (hello / szívverés / kijelentkezés) és a főnöknek szóló riportok
// (aktivitás, belépési napló, tevékenységnapló, CSV-export).
import {
  AUDIT_BOSS_ID,
  AuditError,
  activityCsv,
  auditConfig,
  dayKey,
  eventCsv,
  loginCsv,
  requireBoss,
  requireEnabled,
  sessionCookie,
} from "@crm/domain";
import { Hono } from "hono";
import {
  activityReport,
  endSession,
  eventReport,
  heartbeat,
  hello,
  loginReport,
  recordLogin,
  recordLogout,
} from "../services/audit";
import type { AppEnv } from "../types";

export const audit = new Hono<AppEnv>();

const noStore = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: noStore });
const bossOf = (env: AppEnv["Bindings"]) => env.CRM_BOSS_ID || AUDIT_BOSS_ID;

function failure(error: unknown) {
  if (error instanceof AuditError) return json({ error: error.message }, error.status);
  console.error("crm_audit_failed", error instanceof Error ? error.name : "Error");
  return json({ error: "A mérés vagy kimutatás átmenetileg nem elérhető." }, 503);
}

/** A mérési kérés törzse: JSON, legfeljebb 4 KB. */
export async function payload(request: Request): Promise<Record<string, unknown>> {
  if (!request.headers.get("Content-Type")?.startsWith("application/json"))
    throw new AuditError(415, "JSON-kérés szükséges.");
  if (Number(request.headers.get("Content-Length")) > 4096)
    throw new AuditError(413, "Túl hosszú mérési kérés.");
  const reader = request.body?.getReader();
  if (!reader) throw new AuditError(400, "Hiányzó kérés.");
  let bytes = 0;
  const chunks: Uint8Array[] = [];
  try {
    for (;;) {
      const c = await reader.read();
      if (c.done) break;
      bytes += c.value.byteLength;
      if (bytes > 4096) {
        await reader.cancel();
        throw new AuditError(413, "Túl hosszú mérési kérés.");
      }
      chunks.push(c.value);
    }
  } finally {
    reader.releaseLock();
  }
  const data = new Uint8Array(bytes);
  let n = 0;
  for (const c of chunks) {
    data.set(c, n);
    n += c.length;
  }
  try {
    return JSON.parse(new TextDecoder().decode(data));
  } catch {
    throw new AuditError(400, "Hibás mérési kérés.");
  }
}

const menus = (cfg: ReturnType<typeof auditConfig>) => [
  ...(cfg.usage ? ["activity"] : []),
  ...(cfg.logins ? ["logins"] : []),
  ...(cfg.actions ? ["events"] : []),
];

audit.use("*", async (c, next) => {
  try {
    requireEnabled(c.env);
  } catch (error) {
    return failure(error);
  }
  return next();
});

audit.post("/usage", async (c) => {
  try {
    const cfg = auditConfig(c.env);
    const viewer = c.get("viewer");
    const actor = { id: viewer.id, name: viewer.name, email: viewer.email };
    if (!cfg.usage && !cfg.logins)
      throw new AuditError(404, "Az aktivitás- és belépésmérés nincs bekapcsolva.");
    const p = await payload(c.req.raw);
    const secure = new URL(c.req.url).protocol === "https:";
    if (p.action === "hello") {
      const result = await hello(c.env, c.req.raw, actor, p);
      if (cfg.logins && result.created) {
        try {
          await recordLogin(c.env, actor, result.session);
        } catch {
          console.warn("crm_audit_login_write_failed");
        }
      }
      const response = json({
        sequence: result.sequence,
        deviceId: result.session.device_id,
        idleMs: cfg.idleMs,
        heartbeatMs: cfg.heartbeatMs,
        admin: actor.id === bossOf(c.env),
        menus: menus(cfg),
      });
      response.headers.append("Set-Cookie", sessionCookie(result.session.id, secure));
      return response;
    }
    if (p.action === "heartbeat") return json(await heartbeat(c.env, c.req.raw, actor, p));
    if (p.action === "logout") {
      const ended = await endSession(c.env, c.req.raw, actor);
      if (cfg.logins) {
        try {
          await recordLogout(c.env, actor, ended, Date.now());
        } catch {
          console.warn("crm_audit_logout_write_failed");
        }
      }
      const response = json({ ok: true });
      response.headers.append("Set-Cookie", sessionCookie("", secure, true));
      return response;
    }
    throw new AuditError(400, "Ismeretlen mérési művelet.");
  } catch (error) {
    return failure(error);
  }
});

/** A riportok és a kapcsolódó végpontok csak a főnöknek érhetők el. */
audit.use("*", async (c, next) => {
  try {
    requireBoss(c.get("viewer"), bossOf(c.env));
  } catch (error) {
    return failure(error);
  }
  return next();
});

audit.get("/capabilities", (c) => json({ menus: menus(auditConfig(c.env)) }));

type Kind = "activity" | "logins" | "events";
function reportKind(env: AppEnv["Bindings"], requested: string | null): Kind {
  const cfg = auditConfig(env);
  const kind = (requested || "activity") as Kind;
  if (
    (kind === "activity" && !cfg.usage) ||
    (kind === "logins" && !cfg.logins) ||
    (kind === "events" && !cfg.actions) ||
    !["activity", "logins", "events"].includes(kind)
  ) {
    throw new AuditError(404, "Ez a naplózási szakasz még nincs bekapcsolva.");
  }
  return kind;
}

async function runReport(c: { env: AppEnv["Bindings"]; req: { url: string } }, exporting: boolean) {
  const params = new URL(c.req.url).searchParams;
  const kind = reportKind(c.env, params.get("kind"));
  const report =
    kind === "activity" ? activityReport : kind === "logins" ? loginReport : eventReport;
  const now = Date.now();
  const filters = {
    from: params.get("from") || dayKey(now),
    to: params.get("to") || dayKey(now),
    userId: params.get("userId") || "",
    mode: params.get("mode") || "day",
    cursor: params.get("cursor") || null,
  };
  const result = (await report(c.env, filters)) as Record<string, any>;
  if (!exporting) return { kind, result };
  while (result.nextCursor) {
    if (result.rows.length >= 5000)
      throw new AuditError(413, "Az exporthoz szűkítsd a dátumot vagy a kollégát.");
    const next = (await report(c.env, { ...filters, cursor: result.nextCursor })) as Record<
      string,
      any
    >;
    result.rows.push(...next.rows);
    result.nextCursor = next.nextCursor;
  }
  return { kind, result };
}

audit.get("/report", async (c) => {
  try {
    return json((await runReport(c, false)).result);
  } catch (error) {
    return failure(error);
  }
});

audit.get("/export", async (c) => {
  try {
    const { kind, result } = await runReport(c, true);
    const csv =
      kind === "activity"
        ? activityCsv(result as Parameters<typeof activityCsv>[0])
        : kind === "logins"
          ? loginCsv(result as { rows: Record<string, any>[] })
          : eventCsv(result as { rows: Record<string, any>[] });
    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="citylife-activity.csv"',
        ...noStore,
      },
    });
  } catch (error) {
    return failure(error);
  }
});
