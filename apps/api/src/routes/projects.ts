// /api/projects: lakásprojektek és lakáslistáik. Mindenki láthatja és foglalhat; projektet létrehozni,
// lakást felvenni / szerkeszteni / törölni és alaprajzot feltölteni csak admin tud.
import { type Context, Hono } from "hono";
import { logAdminEvent } from "../services/admin-log";
import {
  changeUnit,
  createProject,
  createUnits,
  deleteProjectUnits,
  FLOOR_PLAN_EXT,
  FLOOR_PLAN_MAX_BYTES,
  findProject,
  findUnit,
  floorPlanTypeOf,
  floorPlanTypeOfKey,
  listProjects,
  listUnits,
  ProjectInputError,
  projectInput,
  unitInput,
  updateUnit,
} from "../services/projects";
import type { AppEnv, Viewer } from "../types";
import { actorView } from "./orient";

export const projects = new Hono<AppEnv>();

const noStore = { "Cache-Control": "private, no-store" };
const fail = (status: number, error: string) =>
  Response.json({ error }, { status, headers: noStore });
const NOT_FOUND = "A projekt nem található.";
const UNIT_NOT_FOUND = "A kiválasztott lakás nem található.";
/** Ennyi lakás vehető fel egyszerre (táblázat-beillesztés); a D1 batch így bőven a határon belül marad. */
const MAX_IMPORT = 300;

const param = (c: Context<AppEnv>, name: "id" | "unitId") => c.req.param(name) ?? "";

const readJson = async (req: Request) =>
  (await req.json().catch(() => ({}))) as Record<string, unknown>;

async function projectResponse(env: AppEnv["Bindings"], viewer: Viewer, id: string) {
  const project = await findProject(env.DB, id);
  if (!project || (!project.active && viewer.role !== "admin")) return fail(404, NOT_FOUND);
  return Response.json(
    { viewer: actorView(viewer), project, units: await listUnits(env.DB, id) },
    { headers: noStore },
  );
}

/** Admin-only művelet; a hibát egységesen kezeli (bemeneti hiba → 400, egyéb → 500). */
function adminOnly(label: string, handler: (c: Context<AppEnv>) => Promise<Response>) {
  return async (c: Context<AppEnv>) => {
    if (c.get("viewer").role !== "admin")
      return fail(403, "Ezt a műveletet csak admin jogosultsággal lehet elvégezni.");
    try {
      return await handler(c);
    } catch (error) {
      if (error instanceof ProjectInputError) return fail(400, error.message);
      console.error(`Project admin action failed: ${label}`, error);
      return fail(500, "A mentés most nem sikerült. Próbáld újra.");
    }
  };
}

projects.get("/", async (c) => {
  const viewer = c.get("viewer");
  return Response.json(
    { viewer: actorView(viewer), projects: await listProjects(c.env.DB, viewer.role === "admin") },
    { headers: noStore },
  );
});

projects.post(
  "/",
  adminOnly("create project", async (c) => {
    const viewer = c.get("viewer");
    const input = projectInput(await readJson(c.req.raw));
    const id = await createProject(c.env.DB, viewer, input);
    await logAdminEvent(c.env.DB, viewer, {
      action: "project.create",
      targetType: "project",
      targetId: id,
      summary: `Új projekt: ${input.name}`,
      details: input,
    });
    return projectResponse(c.env, viewer, id);
  }),
);

projects.patch(
  "/:id",
  adminOnly("update project", async (c) => {
    const viewer = c.get("viewer");
    const id = param(c, "id");
    const before = await findProject(c.env.DB, id);
    if (!before) return fail(404, NOT_FOUND);
    const body = await readJson(c.req.raw);
    const input = projectInput({
      name: before.name,
      description: before.description,
      columns: before.columns,
      ...body,
    });
    const active = body.active === undefined ? before.active : body.active === true;
    await c.env.DB.prepare(
      "UPDATE crm_projects SET name = ?, description = ?, columns_json = ?, active = ?, updated_at = ? WHERE id = ?",
    )
      .bind(
        input.name,
        input.description,
        input.columns ? JSON.stringify(input.columns) : null,
        active ? 1 : 0,
        new Date().toISOString(),
        id,
      )
      .run();
    await logAdminEvent(c.env.DB, viewer, {
      action: "project.update",
      targetType: "project",
      targetId: id,
      summary: `Projekt módosítva: ${input.name}${active === before.active ? "" : active ? " (aktiválva)" : " (archiválva)"}`,
      details: {
        before: {
          name: before.name,
          description: before.description,
          columns: before.columns,
          active: before.active,
        },
        after: { ...input, active },
      },
    });
    return projectResponse(c.env, viewer, id);
  }),
);

projects.delete(
  "/:id",
  adminOnly("delete project", async (c) => {
    const viewer = c.get("viewer");
    const id = param(c, "id");
    const project = await findProject(c.env.DB, id);
    if (!project) return fail(404, NOT_FOUND);
    if (project.counts.total)
      return fail(
        409,
        "Csak üres projekt törölhető. Töröld a lakásokat, vagy archiváld inkább a projektet.",
      );
    await c.env.DB.prepare("DELETE FROM crm_projects WHERE id = ?").bind(id).run();
    await logAdminEvent(c.env.DB, viewer, {
      action: "project.delete",
      targetType: "project",
      targetId: id,
      summary: `Projekt törölve: ${project.name}`,
    });
    return Response.json(
      { viewer: actorView(viewer), projects: await listProjects(c.env.DB, true) },
      { headers: noStore },
    );
  }),
);

projects.get("/:id", (c) => projectResponse(c.env, c.get("viewer"), param(c, "id")));

/** Foglalás / felszabadítás / eladás – bármely munkatárs (a szabályokat a changeUnit érvényesíti). */
projects.post("/:id/units/:unitId/status", async (c) => {
  const viewer = c.get("viewer");
  const id = param(c, "id");
  const project = await findProject(c.env.DB, id);
  if (!project?.active) return fail(404, NOT_FOUND);
  try {
    const body = await readJson(c.req.raw);
    const result = await changeUnit(
      c.env.DB,
      id,
      String(body.action ?? ""),
      param(c, "unitId"),
      viewer,
    );
    if (!result.ok) return fail(result.status, result.error);
    return projectResponse(c.env, viewer, id);
  } catch (error) {
    console.error("Project unit status change failed", error);
    return fail(500, "A lakás státuszának mentése most nem sikerült.");
  }
});

/** Új lakás(ok): `{ unit }` egy lakás, `{ units: [...] }` táblázatból beillesztett lista. */
projects.post(
  "/:id/units",
  adminOnly("create units", async (c) => {
    const viewer = c.get("viewer");
    const id = param(c, "id");
    const project = await findProject(c.env.DB, id);
    if (!project) return fail(404, NOT_FOUND);
    const body = await readJson(c.req.raw);
    const raw = Array.isArray(body.units) ? body.units : [body.unit];
    if (!raw.length || raw.length > MAX_IMPORT)
      return fail(400, `Egyszerre 1–${MAX_IMPORT} lakás vehető fel.`);
    const units = raw.map((row, index) => {
      try {
        return unitInput((row ?? {}) as Record<string, unknown>);
      } catch (error) {
        if (error instanceof ProjectInputError && raw.length > 1)
          throw new ProjectInputError(`${index + 1}. sor: ${error.message}`);
        throw error;
      }
    });
    await createUnits(c.env.DB, id, units);
    await logAdminEvent(c.env.DB, viewer, {
      action: "project.units.create",
      targetType: "project",
      targetId: id,
      summary:
        units.length === 1
          ? `Új lakás (${project.name}): ${units[0]?.code}`
          : `${units.length} új lakás (${project.name})`,
      details: { codes: units.map((u) => u.code) },
    });
    return projectResponse(c.env, viewer, id);
  }),
);

projects.patch(
  "/:id/units/:unitId",
  adminOnly("update unit", async (c) => {
    const viewer = c.get("viewer");
    const id = param(c, "id");
    const unitId = param(c, "unitId");
    const input = unitInput(await readJson(c.req.raw));
    if (!(await updateUnit(c.env.DB, id, unitId, input))) return fail(404, UNIT_NOT_FOUND);
    await logAdminEvent(c.env.DB, viewer, {
      action: "project.unit.update",
      targetType: "project_unit",
      targetId: unitId,
      summary: `Lakás módosítva: ${input.code}`,
      details: { projectId: id, ...input },
    });
    return projectResponse(c.env, viewer, id);
  }),
);

projects.post(
  "/:id/units/bulk-delete",
  adminOnly("delete selected units", async (c) => {
    const viewer = c.get("viewer");
    const id = param(c, "id");
    const project = await findProject(c.env.DB, id);
    if (!project) return fail(404, NOT_FOUND);
    const body = await readJson(c.req.raw);
    const ids = body.unitIds;
    if (
      !Array.isArray(ids) ||
      ids.length < 1 ||
      ids.length > 300 ||
      ids.some((value) => typeof value !== "string" || !value.trim() || value.length > 100) ||
      new Set(ids).size !== ids.length
    )
      return fail(400, "Egyszerre 1–300 különböző tétel jelölhető ki törlésre.");
    const removed = await deleteProjectUnits(c.env.DB, id, ids);
    if (!removed)
      return fail(
        409,
        "A kijelölés megváltozott vagy más projektből származó tételt tartalmaz. Frissítsd a listát, és jelöld ki újra.",
      );
    const keys = removed.map((unit) => unit.floor_plan_key).filter((key): key is string => !!key);
    if (keys.length) await c.env.DOCUMENTS.delete(keys).catch(() => undefined);
    await logAdminEvent(c.env.DB, viewer, {
      action: "project.units.delete",
      targetType: "project",
      targetId: id,
      summary: `${removed.length} tétel törölve (${project.name})`,
      details: { units: removed.map(({ id, code, status }) => ({ id, code, status })) },
    });
    return projectResponse(c.env, viewer, id);
  }),
);

projects.delete(
  "/:id/units/:unitId",
  adminOnly("delete unit", async (c) => {
    const viewer = c.get("viewer");
    const id = param(c, "id");
    const unit = await findUnit(c.env.DB, id, param(c, "unitId"));
    if (!unit) return fail(404, UNIT_NOT_FOUND);
    await c.env.DB.prepare("DELETE FROM crm_orient_units WHERE id = ?").bind(unit.id).run();
    if (unit.floor_plan_key)
      await c.env.DOCUMENTS.delete(unit.floor_plan_key).catch(() => undefined);
    await logAdminEvent(c.env.DB, viewer, {
      action: "project.unit.delete",
      targetType: "project_unit",
      targetId: unit.id,
      summary: `Lakás törölve: ${unit.code}`,
      details: { projectId: id, status: unit.status },
    });
    return projectResponse(c.env, viewer, id);
  }),
);

// --- Alaprajz -----------------------------------------------------------------------------------

projects.get("/:id/units/:unitId/floor-plan", async (c) => {
  const unit = await findUnit(c.env.DB, param(c, "id"), param(c, "unitId"));
  if (!unit?.floor_plan_key) return fail(404, "Ehhez a lakáshoz nincs alaprajz.");
  const object = await c.env.DOCUMENTS.get(unit.floor_plan_key);
  if (!object) return fail(404, "Ehhez a lakáshoz nincs alaprajz.");
  const type = floorPlanTypeOfKey(unit.floor_plan_key);
  const name = `${unit.code.replace(/[^\w.-]+/g, "_")}_alaprajz.${FLOOR_PLAN_EXT[type]}`;
  return new Response(object.body, {
    headers: {
      "Content-Type": type,
      "Content-Disposition": `inline; filename="${name}"`,
      // A cím a kulccsal változik (`?v=`), így a böngésző nyugodtan gyorsítótárazhat.
      "Cache-Control": "private, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    },
  });
});

projects.put(
  "/:id/units/:unitId/floor-plan",
  adminOnly("upload floor plan", async (c) => {
    const viewer = c.get("viewer");
    const id = param(c, "id");
    const tooBig = `Az alaprajz túl nagy (legfeljebb ${FLOOR_PLAN_MAX_BYTES / 1024 / 1024} MB).`;
    if (Number(c.req.header("Content-Length") ?? 0) > FLOOR_PLAN_MAX_BYTES)
      return fail(413, tooBig);
    const unit = await findUnit(c.env.DB, id, param(c, "unitId"));
    if (!unit) return fail(404, UNIT_NOT_FOUND);
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    if (!bytes.length) return fail(400, "Hiányzik a fájl.");
    if (bytes.length > FLOOR_PLAN_MAX_BYTES) return fail(413, tooBig);
    const type = floorPlanTypeOf(bytes);
    if (!type) return fail(415, "Alaprajzként JPEG, PNG, WebP kép vagy PDF tölthető fel.");
    const key = `floorplans/${id}/${unit.id}/${Date.now()}.${FLOOR_PLAN_EXT[type]}`;
    await c.env.DOCUMENTS.put(key, bytes, { httpMetadata: { contentType: type } });
    await c.env.DB.prepare(
      "UPDATE crm_orient_units SET floor_plan_key = ?, updated_at = ? WHERE id = ?",
    )
      .bind(key, new Date().toISOString(), unit.id)
      .run();
    if (unit.floor_plan_key && unit.floor_plan_key !== key)
      await c.env.DOCUMENTS.delete(unit.floor_plan_key).catch(() => undefined);
    await logAdminEvent(c.env.DB, viewer, {
      action: "project.unit.floor_plan",
      targetType: "project_unit",
      targetId: unit.id,
      summary: `Alaprajz feltöltve: ${unit.code}`,
      details: { projectId: id, type, bytes: bytes.length },
    });
    return projectResponse(c.env, viewer, id);
  }),
);

projects.delete(
  "/:id/units/:unitId/floor-plan",
  adminOnly("delete floor plan", async (c) => {
    const viewer = c.get("viewer");
    const id = param(c, "id");
    const unit = await findUnit(c.env.DB, id, param(c, "unitId"));
    if (!unit) return fail(404, UNIT_NOT_FOUND);
    if (unit.floor_plan_key) {
      await c.env.DB.prepare(
        "UPDATE crm_orient_units SET floor_plan_key = '', updated_at = ? WHERE id = ?",
      )
        .bind(new Date().toISOString(), unit.id)
        .run();
      await c.env.DOCUMENTS.delete(unit.floor_plan_key).catch(() => undefined);
      await logAdminEvent(c.env.DB, viewer, {
        action: "project.unit.floor_plan_delete",
        targetType: "project_unit",
        targetId: unit.id,
        summary: `Alaprajz törölve: ${unit.code}`,
        details: { projectId: id },
      });
    }
    return projectResponse(c.env, viewer, id);
  }),
);
