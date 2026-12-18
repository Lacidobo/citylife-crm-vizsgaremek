import {
  budapestInstant,
  DomainError,
  PARTNER_EVENT_TYPES,
  partnerText,
  taskDeadline,
} from "@crm/domain";
import { Hono } from "hono";
import { customerEventAccess } from "../services/customer-calendar";
import { personalWork, visiblePartner } from "../services/partners";
import type { AppEnv } from "../types";

export const work = new Hono<AppEnv>();
const headers = { "Cache-Control": "private, no-store" };
work.get("/", async (c) => {
  const user = c.get("viewer").id;
  const id = c.req.query("partnerId");
  if (id) await visiblePartner(c.env, Number(id), user);
  const from = c.req.query("from"),
    to = c.req.query("to");
  if (
    (from || to) &&
    (!from ||
      !to ||
      !Number.isFinite(Date.parse(from)) ||
      !Number.isFinite(Date.parse(to)) ||
      Date.parse(from) >= Date.parse(to))
  )
    throw new DomainError(400, "Hibás időszak.");
  return c.json(
    {
      userId: user,
      ...(await personalWork(c.env, user, {
        partnerId: id ? Number(id) : undefined,
        from: from ? new Date(from).toISOString() : undefined,
        to: to ? new Date(to).toISOString() : undefined,
      })),
    },
    200,
    headers,
  );
});
work.post("/", async (c) => {
  const viewer = c.get("viewer"),
    user = viewer.id,
    b = await c.req.json<Record<string, unknown>>().catch(() => {
      throw new DomainError(400, "Hibás JSON-kérés.");
    }),
    now = new Date().toISOString();
  if (!b || typeof b !== "object" || Array.isArray(b))
    throw new DomainError(400, "Hibás JSON-kérés.");
  if (b.type !== "task" && b.type !== "event")
    throw new DomainError(400, "Hibás feladat- vagy eseménytípus.");
  const table = b.type === "task" ? "crm_tasks" : "crm_appointments";
  const action = b.action;
  if (!["create", "update", "status"].includes(String(action)))
    throw new DomainError(400, "Ismeretlen művelet.");
  let current: Record<string, any> | null = null;
  if (action !== "create") {
    if (
      !Number.isSafeInteger(b.revision) ||
      Number(b.revision) < 1 ||
      !Number.isSafeInteger(b.id) ||
      Number(b.id) < 1
    )
      throw new DomainError(400, "Hibás azonosító vagy verzió.");
    const access =
      b.type === "event"
        ? customerEventAccess(user, c.env.CRM_BOSS_ID || undefined)
        : { sql: "1=1", params: [] };
    current = await c.env.DB.prepare(
      `SELECT * FROM ${table} w WHERE id=? AND owner_id=? AND (partner_id IS NULL OR EXISTS(SELECT 1 FROM crm_partners p WHERE p.id=w.partner_id AND (p.created_by_id=? OR p.shared=1))) AND ${access.sql}`,
    )
      .bind(Number(b.id), user, user, ...access.params)
      .first();
    if (!current) throw new DomainError(404, "A személyes feladat vagy esemény nem elérhető.");
  }
  const partnerId =
    action === "create" ? (b.partnerId ? Number(b.partnerId) : null) : current!.partner_id;
  if (
    action === "create" &&
    b.partnerId !== undefined &&
    b.partnerId !== null &&
    (!Number.isSafeInteger(b.partnerId) || Number(b.partnerId) < 1)
  )
    throw new DomainError(400, "Hibás partnerazonosító.");
  if (b.type === "event" && !partnerId && !current?.calendar_event_key)
    throw new DomainError(400, "Az eseményhez válassz partnert.");
  if (partnerId) await visiblePartner(c.env, partnerId, user);
  const access =
    b.type === "event"
      ? customerEventAccess(user, c.env.CRM_BOSS_ID || undefined, "crm_appointments")
      : { sql: "1=1", params: [] };
  const guard =
    "(partner_id IS NULL OR EXISTS(SELECT 1 FROM crm_partners p WHERE p.id=partner_id AND (p.created_by_id=? OR p.shared=1))) AND " +
    access.sql;
  if (action === "status") {
    if (
      !["open", "pending", "completed", "cancelled"].includes(String(b.status)) ||
      (b.type === "task" && b.status === "pending") ||
      (b.type === "event" && b.status === "open")
    )
      throw new DomainError(400, "Hibás állapot.");
    const r = await c.env.DB.prepare(
      `UPDATE ${table} SET status=?,updated_at=?,revision=revision+1 WHERE id=? AND owner_id=? AND revision=? AND ${guard}`,
    )
      .bind(b.status, now, current!.id, user, Number(b.revision), user, ...access.params)
      .run();
    if (!r.meta.changes) throw new DomainError(409, "A tétel megváltozott. Frissítsd az adatokat.");
  } else {
    const title = partnerText(b.title, current?.calendar_event_key ? 1000 : 200),
      notes = partnerText(b.notes ?? "", 20_000);
    if (!title) throw new DomainError(400, "A megnevezés kötelező.");
    let columns: string, values: unknown[];
    if (b.type === "task") {
      const due = taskDeadline(
        b,
        current
          ? { dueDate: current.due_date, dueTime: current.due_time, dueAt: current.due_at }
          : undefined,
      );
      columns = "title=?,notes=?,due_date=?,due_time=?,due_at=?";
      values = [title, notes, due.dueDate, due.dueTime, due.dueAt];
    } else {
      const local = partnerText(b.localStart, 16),
        duration = Number(b.duration);
      if (
        !Number.isInteger(duration) ||
        duration < 15 ||
        duration > (current?.calendar_event_key ? 1440 : 720)
      )
        throw new DomainError(
          400,
          current?.calendar_event_key
            ? "Az időtartam 15–1440 perc legyen."
            : "Az időtartam 15–720 perc legyen.",
        );
      const start = budapestInstant(local, String(b.occurrence ?? ""));
      if (!start) throw new DomainError(400, "Hibás időpont.");
      if (!Object.hasOwn(PARTNER_EVENT_TYPES, String(b.eventType)))
        throw new DomainError(400, "Hibás eseménytípus.");
      const location = partnerText(b.location ?? "", 300);
      columns = "title=?,property=?,start_at=?,duration=?,location=?,event_type=?";
      values = [title, notes, start, duration, location, b.eventType];
    }
    if (action === "create") {
      const names =
        b.type === "task"
          ? "title,notes,due_date,due_time,due_at"
          : "title,property,start_at,duration,location,event_type";
      const placeholders = values.map(() => "?").join(",");
      const r = await c.env.DB.prepare(
        `INSERT INTO ${table}(${names},owner_id,partner_id,assignee,status,created_at,updated_at) SELECT ${placeholders},?,?,?,?,?,? WHERE (? IS NULL OR EXISTS(SELECT 1 FROM crm_partners WHERE id=? AND (created_by_id=? OR shared=1))) RETURNING id`,
      )
        .bind(
          ...values,
          user,
          partnerId,
          viewer.name,
          b.type === "task" ? "open" : "pending",
          now,
          now,
          partnerId,
          partnerId,
          user,
        )
        .first<{ id: number }>();
      if (!r) throw new DomainError(404, "A partner nem elérhető.");
      return c.json({ id: r.id }, 201, headers);
    }
    const r = await c.env.DB.prepare(
      `UPDATE ${table} SET ${columns},updated_at=?,revision=revision+1 WHERE id=? AND owner_id=? AND revision=? AND ${guard}`,
    )
      .bind(...values, now, current!.id, user, Number(b.revision), user, ...access.params)
      .run();
    if (!r.meta.changes) throw new DomainError(409, "A tétel megváltozott. Frissítsd az adatokat.");
  }
  return c.json({ success: true }, 200, headers);
});
work.onError((e, c) =>
  e instanceof DomainError
    ? c.json({ error: e.message }, e.status as 400)
    : c.json({ error: "A személyes művelet nem sikerült." }, 500),
);
