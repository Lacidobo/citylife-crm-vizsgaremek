// /api/admin/settings és /api/admin/events: rendszerbeállítások és admin napló (csak admin).
import { Hono } from "hono";
import { listAdminEvents } from "../services/admin-log";
import {
  FEATURES,
  listSettings,
  SETTING_KEYS,
  SettingError,
  type SettingKey,
  saveSetting,
} from "../services/app-settings";
import type { AppEnv } from "../types";

export const admin = new Hono<AppEnv>();

const noStore = { "Cache-Control": "private, no-store" };
const fail = (status: number, error: string) =>
  Response.json({ error }, { status, headers: noStore });

admin.use("*", async (c, next) => {
  if (c.get("viewer").role !== "admin")
    return fail(403, "Az admin felületet csak admin jogosultságú felhasználó használhatja.");
  await next();
});

// A beállítások alapértéke a felülírás előtti (wrangler) környezet.
const settingsResponse = async (env: AppEnv["Bindings"]) =>
  Response.json({ settings: await listSettings(env), features: FEATURES }, { headers: noStore });

admin.get("/settings", (c) => settingsResponse(c.get("baseEnv")));

admin.post("/settings", async (c) => {
  let body: Record<string, unknown>;
  try {
    body = (await c.req.json()) as Record<string, unknown>;
  } catch {
    return fail(400, "Hibás kérés.");
  }
  const key = String(body.key ?? "");
  if (!(SETTING_KEYS as readonly string[]).includes(key)) return fail(400, "Ismeretlen beállítás.");
  try {
    await saveSetting(c.get("baseEnv"), c.get("viewer"), key as SettingKey, {
      value: body.value,
      reset: body.reset === true,
    });
  } catch (error) {
    if (error instanceof SettingError) return fail(400, error.message);
    console.error("Admin setting save failed", error);
    return fail(500, "A beállítás mentése most nem sikerült.");
  }
  return settingsResponse(c.get("baseEnv"));
});

const csvCell = (value: unknown) => `"${String(value ?? "").replaceAll('"', '""')}"`;

admin.get("/events", async (c) => {
  const params = new URL(c.req.url).searchParams;
  const before = Number(params.get("before"));
  const result = await listAdminEvents(c.env.DB, {
    targetType: params.get("type") ?? undefined,
    actorId: params.get("actor") ?? undefined,
    from: params.get("from") ?? undefined,
    to: params.get("to") ?? undefined,
    limit: params.get("format") === "csv" ? 500 : Number(params.get("limit")) || 50,
    before: Number.isSafeInteger(before) && before > 0 ? before : undefined,
  });
  if (params.get("format") !== "csv") return Response.json(result, { headers: noStore });
  const lines = [
    ["Időpont", "Felhasználó", "Művelet", "Típus", "Azonosító", "Összegzés", "Részletek"]
      .map(csvCell)
      .join(";"),
    ...result.events.map((event) =>
      [
        event.createdAt,
        event.actorName,
        event.action,
        event.targetType,
        event.targetId,
        event.summary,
        JSON.stringify(event.details),
      ]
        .map(csvCell)
        .join(";"),
    ),
  ];
  return new Response(`﻿${lines.join("\r\n")}`, {
    headers: {
      ...noStore,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="citylife-admin-naplo-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
});
