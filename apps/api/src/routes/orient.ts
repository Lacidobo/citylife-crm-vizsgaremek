// /api/orient-available-units: az Orient projekt lakásai (régi végpont; az új felület a /api/projects/orient-et használja).
import { initials } from "@crm/domain";
import { Hono } from "hono";
import { changeUnit, listUnits, ORIENT_PROJECT_ID } from "../services/projects";
import type { AppEnv, Viewer } from "../types";

export const orient = new Hono<AppEnv>();

const noStore = { "Cache-Control": "private, no-store" };

export const actorView = (v: Viewer) => ({
  id: v.id,
  name: v.name,
  role: v.role,
  initials: initials(v.name),
});

orient.get("/", async (c) => {
  try {
    return Response.json(
      { viewer: actorView(c.get("viewer")), units: await listUnits(c.env.DB, ORIENT_PROJECT_ID) },
      { headers: noStore },
    );
  } catch (error) {
    console.error("Orient units read failed", error);
    return Response.json({ error: "Az Orient lakáslista most nem tölthető be." }, { status: 500 });
  }
});

orient.post("/", async (c) => {
  try {
    const viewer = c.get("viewer");
    const body = (await c.req.json()) as Record<string, unknown>;
    const result = await changeUnit(
      c.env.DB,
      ORIENT_PROJECT_ID,
      String(body.action ?? ""),
      String(body.unitId ?? ""),
      viewer,
    );
    if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
    return Response.json(
      { viewer: actorView(viewer), units: await listUnits(c.env.DB, ORIENT_PROJECT_ID) },
      { headers: noStore },
    );
  } catch (error) {
    console.error("Orient unit status change failed", error);
    return Response.json(
      { error: "A lakás státuszának mentése most nem sikerült." },
      { status: 500 },
    );
  }
});
