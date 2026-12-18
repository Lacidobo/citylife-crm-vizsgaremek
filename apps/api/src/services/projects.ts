// Lakásprojektek (crm_projects) és lakásaik (crm_orient_units, project_id szerint): lista, foglalás /
// eladás (atomikus állapotváltás), valamint az admin szerkesztés (projekt, lakás, alaprajz).
import { initials, type ProjectColumn, validateProjectColumns } from "@crm/domain";
import type { Viewer } from "../types";

export const ORIENT_PROJECT_ID = "orient";

/** Alaprajz: kép vagy PDF, legfeljebb 10 MB (a nyomdai minőségű PDF-ek is beleférnek). */
export const FLOOR_PLAN_MAX_BYTES = 10 * 1024 * 1024;

export type FloorPlanType = "image/jpeg" | "image/png" | "image/webp" | "application/pdf";

export const FLOOR_PLAN_EXT: Record<FloorPlanType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

interface ProjectRow {
  columns_json?: string | null;
  id: string;
  name: string;
  description: string;
  active: number;
  sort_order: number;
  updated_at: string;
  total?: number;
  available?: number;
  reserved?: number;
  sold?: number;
}

interface UnitRow {
  id: string;
  building: string;
  code: string;
  floor: string;
  status: string;
  area_sqm: string;
  terrace_sqm: string;
  total_sqm: string;
  price: string;
  reserved_by_id: string | null;
  reserved_by_name: string | null;
  reserved_by_initials: string | null;
  reserved_at: string | null;
  sold_by_id: string | null;
  sold_by_name: string | null;
  sold_at: string | null;
  updated_at: string | null;
  project_id: string;
  floor_plan_key: string | null;
}

/** A tárolt alaprajz típusa a kulcs kiterjesztéséből (feltöltéskor a tartalomból állítjuk be). */
export const floorPlanTypeOfKey = (key: string): FloorPlanType =>
  (Object.keys(FLOOR_PLAN_EXT) as FloorPlanType[]).find((type) =>
    key.endsWith(`.${FLOOR_PLAN_EXT[type]}`),
  ) ?? "application/pdf";

const toProject = (r: ProjectRow) => ({
  columns: r.columns_json ? validateProjectColumns(JSON.parse(r.columns_json)) : null,
  id: String(r.id),
  name: String(r.name),
  description: String(r.description ?? ""),
  active: Number(r.active) === 1,
  sortOrder: Number(r.sort_order ?? 0),
  updatedAt: String(r.updated_at ?? ""),
  counts: {
    total: Number(r.total ?? 0),
    available: Number(r.available ?? 0),
    reserved: Number(r.reserved ?? 0),
    sold: Number(r.sold ?? 0),
  },
});

export type Project = ReturnType<typeof toProject>;

const PROJECT_SELECT = `SELECT p.id, p.name, p.description, p.columns_json, p.active, p.sort_order, p.updated_at,
    COUNT(u.id) AS total,
    SUM(CASE WHEN u.status = 'available' THEN 1 ELSE 0 END) AS available,
    SUM(CASE WHEN u.status = 'reserved' THEN 1 ELSE 0 END) AS reserved,
    SUM(CASE WHEN u.status = 'sold' THEN 1 ELSE 0 END) AS sold
  FROM crm_projects p LEFT JOIN crm_orient_units u ON u.project_id = p.id`;

/** A projektek darabszámokkal; az archivált projekteket csak az admin látja. */
export async function listProjects(db: D1Database, includeArchived: boolean) {
  const { results } = await db
    .prepare(
      `${PROJECT_SELECT} ${includeArchived ? "" : "WHERE p.active = 1"}
      GROUP BY p.id ORDER BY p.active DESC, p.sort_order, p.name`,
    )
    .all<ProjectRow>();
  return results.map(toProject);
}

export async function findProject(db: D1Database, id: string) {
  const row = await db
    .prepare(`${PROJECT_SELECT} WHERE p.id = ? GROUP BY p.id`)
    .bind(id)
    .first<ProjectRow>();
  return row ? toProject(row) : null;
}

const floorPlanUrl = (r: UnitRow) =>
  r.floor_plan_key
    ? `/api/projects/${encodeURIComponent(r.project_id)}/units/${encodeURIComponent(r.id)}/floor-plan?v=${encodeURIComponent(r.floor_plan_key.slice(r.floor_plan_key.lastIndexOf("/") + 1))}`
    : "";

export async function listUnits(db: D1Database, projectId: string) {
  const { results } = await db
    .prepare(
      `SELECT id, building, code, floor, status, area_sqm, terrace_sqm, total_sqm, price,
      reserved_by_id, reserved_by_name, reserved_by_initials, reserved_at,
      sold_by_id, sold_by_name, sold_at, updated_at, project_id, floor_plan_key
    FROM crm_orient_units
    WHERE project_id = ?
    ORDER BY building, CAST(substr(code, 2, instr(code, '-') - 2) AS INTEGER), code`,
    )
    .bind(projectId)
    .all<UnitRow>();
  return results.map((r) => ({
    id: String(r.id),
    building: String(r.building),
    code: String(r.code),
    floor: String(r.floor),
    status: String(r.status),
    areaSqm: String(r.area_sqm),
    terraceSqm: String(r.terrace_sqm),
    totalSqm: String(r.total_sqm),
    price: String(r.price),
    reservedById: String(r.reserved_by_id ?? ""),
    reservedByName: String(r.reserved_by_name ?? ""),
    reservedByInitials: String(r.reserved_by_initials ?? ""),
    reservedAt: String(r.reserved_at ?? ""),
    soldById: String(r.sold_by_id ?? ""),
    soldByName: String(r.sold_by_name ?? ""),
    soldAt: String(r.sold_at ?? ""),
    updatedAt: String(r.updated_at ?? ""),
    floorPlanUrl: floorPlanUrl(r),
    floorPlanType: r.floor_plan_key ? floorPlanTypeOfKey(r.floor_plan_key) : "",
  }));
}

export type Outcome = { ok: true } | { ok: false; status: number; error: string };

async function logEvent(
  db: D1Database,
  unit: { id: unknown; code: unknown },
  previous: string,
  next: string,
  actor: Viewer,
  at: string,
) {
  await db
    .prepare(
      `INSERT INTO crm_orient_unit_events (unit_id, unit_code, previous_status, new_status, actor_id, actor_name, actor_initials, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      String(unit.id),
      String(unit.code),
      previous,
      next,
      actor.id,
      actor.name,
      initials(actor.name),
      at,
    )
    .run();
}

/** Állapotváltás: a feltételes UPDATE (`WHERE status = ...`) gondoskodik arról, hogy két kolléga ne foglalhassa le ugyanazt. */
export async function changeUnit(
  db: D1Database,
  projectId: string,
  action: string,
  unitId: string,
  actor: Viewer,
): Promise<Outcome> {
  const id = unitId.trim();
  const unit = await db
    .prepare("SELECT * FROM crm_orient_units WHERE id = ? AND project_id = ? LIMIT 1")
    .bind(id, projectId)
    .first<Record<string, unknown>>();
  if (!unit) return { ok: false, status: 404, error: "A kiválasztott lakás nem található." };
  const status = String(unit.status);
  const admin = actor.role === "admin";
  const now = new Date().toISOString();

  if (action === "reserve") {
    const result = await db
      .prepare(
        `UPDATE crm_orient_units SET status = 'reserved', reserved_by_id = ?, reserved_by_name = ?,
        reserved_by_initials = ?, reserved_at = ?, updated_at = ?
      WHERE id = ? AND status = 'available'`,
      )
      .bind(actor.id, actor.name, initials(actor.name), now, now, id)
      .run();
    if (!result.meta.changes)
      return {
        ok: false,
        status: 409,
        error: "Ezt a lakást időközben egy másik kolléga lefoglalta.",
      };
    await logEvent(db, unit as { id: unknown; code: unknown }, status, "reserved", actor, now);
    return { ok: true };
  }
  if (action === "release") {
    if (status !== "reserved" && !(admin && status === "sold"))
      return { ok: false, status: 409, error: "Ez a lakás jelenleg nem vonható vissza." };
    if (!admin && String(unit.reserved_by_id) !== actor.id)
      return { ok: false, status: 403, error: "Más kolléga foglalását nem vonhatod vissza." };
    const result = await db
      .prepare(
        `UPDATE crm_orient_units SET status = 'available', reserved_by_id = '', reserved_by_name = '',
        reserved_by_initials = '', reserved_at = '', sold_by_id = '', sold_by_name = '', sold_at = '', updated_at = ?
      WHERE id = ? AND status = ?`,
      )
      .bind(now, id, status)
      .run();
    if (!result.meta.changes)
      return { ok: false, status: 409, error: "A lakás állapota időközben megváltozott." };
    await logEvent(db, unit as { id: unknown; code: unknown }, status, "available", actor, now);
    return { ok: true };
  }
  if (action === "sell") {
    if (status !== "reserved")
      return { ok: false, status: 409, error: "Csak foglalt lakás állítható ELADVA státuszra." };
    if (!admin && String(unit.reserved_by_id) !== actor.id)
      return {
        ok: false,
        status: 403,
        error: "Más kolléga foglalását nem állíthatod ELADVA státuszra.",
      };
    const result = await db
      .prepare(
        "UPDATE crm_orient_units SET status = 'sold', sold_by_id = ?, sold_by_name = ?, sold_at = ?, updated_at = ? WHERE id = ? AND status = 'reserved'",
      )
      .bind(actor.id, actor.name, now, now, id)
      .run();
    if (!result.meta.changes)
      return { ok: false, status: 409, error: "A lakás állapota időközben megváltozott." };
    await logEvent(db, unit as { id: unknown; code: unknown }, status, "sold", actor, now);
    return { ok: true };
  }
  return { ok: false, status: 400, error: "Ismeretlen művelet." };
}

// --- Admin szerkesztés -------------------------------------------------------------------------

export class ProjectInputError extends Error {}

const text = (value: unknown, label: string, max: number, required = false) => {
  const out = String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (required && !out) throw new ProjectInputError(`A(z) ${label} megadása kötelező.`);
  if (out.length > max) throw new ProjectInputError(`A(z) ${label} legfeljebb ${max} karakter.`);
  return out;
};

/** Ékezet nélküli, URL-barát azonosító a projekt nevéből (pl. „Orient Park II” → `orient-park-ii`). */
export function projectSlug(name: string): string {
  return (
    name
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40)
      .replace(/-+$/g, "") || "projekt"
  );
}

export function projectInput(body: Record<string, unknown>) {
  let columns: ProjectColumn[] | null = null;
  if (body.columns != null) {
    try {
      columns = validateProjectColumns(body.columns);
    } catch (error) {
      throw new ProjectInputError(
        error instanceof Error ? error.message : "Érvénytelen oszlopbeállítás.",
      );
    }
  }
  return {
    columns,
    name: text(body.name, "projekt neve", 80, true),
    description: text(body.description, "leírás", 300),
  };
}

export async function createProject(
  db: D1Database,
  actor: Viewer,
  input: ReturnType<typeof projectInput>,
) {
  const base = projectSlug(input.name);
  let id = base;
  for (let n = 2; await db.prepare("SELECT 1 FROM crm_projects WHERE id = ?").bind(id).first(); n++)
    id = `${base}-${n}`;
  const next = await db
    .prepare("SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM crm_projects")
    .first<{ n: number }>();
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO crm_projects (id, name, description, columns_json, active, sort_order, created_by_id, created_at, updated_at)
      VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?)`,
    )
    .bind(
      id,
      input.name,
      input.description,
      input.columns ? JSON.stringify(input.columns) : null,
      Number(next?.n ?? 0),
      actor.id,
      now,
      now,
    )
    .run();
  return id;
}

export interface UnitInput {
  building: string;
  code: string;
  floor: string;
  areaSqm: string;
  terraceSqm: string;
  totalSqm: string;
  price: string;
}

/** Magyar/angol számírás („76,69”, „76.69 m²”) → szám; üres: null; nem szám vagy negatív: hiba. */
function sqm(value: string, label: string): string {
  const raw = value.replace(/\s|m²|m2/gi, "").replace(",", ".");
  if (!raw) return "";
  const n = Number(raw);
  if (!/^\d+(\.\d+)?$/.test(raw) || !Number.isFinite(n))
    throw new ProjectInputError(`A(z) ${label} csak szám lehet.`);
  return n.toFixed(2).replace(".", ",");
}

/** Ár → egységes „89 071 500 Ft” alak; csak számjegy, szóköz, pont és „Ft” fogadható el. */
function forintPrice(value: string): string {
  if (!value) return "";
  if (!/^\d[\d\s.]*(ft|huf)?$/i.test(value))
    throw new ProjectInputError("Az ár csak szám lehet (forintban).");
  const n = Number(value.replace(/\D/g, ""));
  if (!Number.isSafeInteger(n)) throw new ProjectInputError("Az ár túl nagy.");
  return `${new Intl.NumberFormat("hu-HU").format(n).replace(/\s/g, " ")} Ft`;
}

export function unitInput(body: Record<string, unknown>): UnitInput {
  const status = String(body.status ?? "")
    .trim()
    .toLowerCase();
  if (status && !["available", "szabad"].includes(status))
    throw new ProjectInputError(
      "Új tétel csak Szabad állapottal vehető fel. Foglaláshoz használd a foglalási műveletet.",
    );
  return {
    building: text(body.building, "épület", 20),
    code: text(body.code, "lakáskód", 30, true),
    floor: text(body.floor, "emelet", 10),
    areaSqm: sqm(text(body.areaSqm, "alapterület", 20), "alapterület"),
    terraceSqm: sqm(text(body.terraceSqm, "terasz / erkély", 20), "terasz / erkély"),
    totalSqm: sqm(text(body.totalSqm, "össz m²", 20), "össz m²"),
    price: forintPrice(text(body.price, "ár", 40)),
  };
}

const codeTaken = async (db: D1Database, projectId: string, code: string, exceptId = "") =>
  !!(await db
    .prepare("SELECT 1 FROM crm_orient_units WHERE project_id = ? AND code = ? AND id <> ? LIMIT 1")
    .bind(projectId, code, exceptId)
    .first());

const duplicateCode = (code: string) =>
  new ProjectInputError(`A(z) ${code} lakáskód ebben a projektben már létezik.`);

/** Feltételes csoportos törlés: hiányzó vagy más projektbeli azonosítónál semmit sem töröl. */
export async function deleteProjectUnits(db: D1Database, projectId: string, unitIds: string[]) {
  const ids = JSON.stringify(unitIds);
  const { results } = await db
    .prepare(
      "SELECT id, code, status, floor_plan_key FROM crm_orient_units WHERE project_id = ? AND id IN (SELECT value FROM json_each(?))",
    )
    .bind(projectId, ids)
    .all<Pick<UnitRow, "id" | "code" | "status" | "floor_plan_key">>();
  if (results.length !== unitIds.length) return null;
  const deleted = await db
    .prepare(
      `DELETE FROM crm_orient_units
     WHERE project_id = ? AND id IN (SELECT value FROM json_each(?))
     AND (SELECT COUNT(*) FROM crm_orient_units
       WHERE project_id = ? AND id IN (SELECT value FROM json_each(?))) = ?`,
    )
    .bind(projectId, ids, projectId, ids, unitIds.length)
    .run();
  return deleted.meta.changes === unitIds.length ? results : null;
}

/** Új lakások (egy vagy több, pl. táblázatból beillesztve); mind szabad állapottal indul. */
export async function createUnits(db: D1Database, projectId: string, units: UnitInput[]) {
  const seen = new Set<string>();
  for (const unit of units) {
    if (seen.has(unit.code) || (await codeTaken(db, projectId, unit.code)))
      throw duplicateCode(unit.code);
    seen.add(unit.code);
  }
  const now = new Date().toISOString();
  const insert = db.prepare(
    `INSERT INTO crm_orient_units (id, project_id, building, code, floor, status, area_sqm, terrace_sqm, total_sqm, price, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'available', ?, ?, ?, ?, ?, ?)`,
  );
  const ids = units.map(() => crypto.randomUUID());
  if (units.length)
    await db.batch(
      units.map((u, i) =>
        insert.bind(
          ids[i],
          projectId,
          u.building,
          u.code,
          u.floor,
          u.areaSqm,
          u.terraceSqm,
          u.totalSqm,
          u.price,
          now,
          now,
        ),
      ),
    );
  return ids;
}

export async function updateUnit(
  db: D1Database,
  projectId: string,
  unitId: string,
  input: UnitInput,
) {
  if (await codeTaken(db, projectId, input.code, unitId)) throw duplicateCode(input.code);
  const result = await db
    .prepare(
      `UPDATE crm_orient_units SET building = ?, code = ?, floor = ?, area_sqm = ?, terrace_sqm = ?,
      total_sqm = ?, price = ?, updated_at = ?
    WHERE id = ? AND project_id = ?`,
    )
    .bind(
      input.building,
      input.code,
      input.floor,
      input.areaSqm,
      input.terraceSqm,
      input.totalSqm,
      input.price,
      new Date().toISOString(),
      unitId,
      projectId,
    )
    .run();
  return result.meta.changes > 0;
}

export const findUnit = (db: D1Database, projectId: string, unitId: string) =>
  db
    .prepare(
      "SELECT id, code, status, floor_plan_key FROM crm_orient_units WHERE id = ? AND project_id = ? LIMIT 1",
    )
    .bind(unitId, projectId)
    .first<{ id: string; code: string; status: string; floor_plan_key: string }>();

/** Az alaprajz típusa a fájl első bájtjaiból (a Content-Type fejlécben nem bízunk). */
export function floorPlanTypeOf(bytes: Uint8Array): FloorPlanType | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47)
    return "image/png";
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (bytes.length > 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  if (ascii(0, 5) === "%PDF-") return "application/pdf";
  return null;
}
