import { DomainError, localMinute, type Partner, type WorkItem } from "@crm/domain";
import type { Bindings } from "../types";
import { customerEventAccess } from "./customer-calendar";

export type PartnerRow = {
  id: number;
  name: string;
  company: string;
  phone: string;
  email: string;
  city: string;
  area: string;
  categories_json: string;
  tags_json: string;
  created_by_id: string;
  created_by_name: string;
  shared: number;
  revision: number;
  created_at: string;
  updated_at: string;
};
export function partnerDto(p: PartnerRow): Partner {
  return {
    id: p.id,
    name: p.name,
    company: p.company,
    phone: p.phone,
    email: p.email,
    city: p.city,
    area: p.area,
    categories: JSON.parse(p.categories_json),
    tags: JSON.parse(p.tags_json),
    createdById: p.created_by_id,
    createdByName: p.created_by_name,
    shared: !!p.shared,
    revision: p.revision,
    createdAt: p.created_at,
    updatedAt: p.updated_at,
  };
}
export async function visiblePartner(env: Pick<Bindings, "DB">, id: number, userId: string) {
  if (!Number.isSafeInteger(id) || id <= 0) throw new DomainError(400, "Hibás partnerazonosító.");
  const p = await env.DB.prepare(
    "SELECT * FROM crm_partners WHERE id=? AND (created_by_id=? OR shared=1)",
  )
    .bind(id, userId)
    .first<PartnerRow>();
  if (!p) throw new DomainError(404, "A partner nem található vagy nem elérhető.");
  return p;
}
// Always include this predicate in the final write, too: sharing may be revoked during a request.
export const partnerVisibleSql =
  "EXISTS(SELECT 1 FROM crm_partners p WHERE p.id=partner_id AND (p.created_by_id=? OR p.shared=1))";
export async function personalWork(
  env: Pick<Bindings, "DB" | "CRM_BOSS_ID">,
  userId: string,
  options: { partnerId?: number; from?: string; to?: string } = {},
) {
  const visible =
    "(w.partner_id IS NULL OR EXISTS(SELECT 1 FROM crm_partners p WHERE p.id=w.partner_id AND (p.created_by_id=? OR p.shared=1)))";
  const partnerFilter = options.partnerId ? " AND w.partner_id=?" : "";
  const common = [userId, userId, ...(options.partnerId ? [options.partnerId] : [])];
  const { results: tasks } = await env.DB.prepare(
    `SELECT w.*,p.name partner_name FROM crm_tasks w LEFT JOIN crm_partners p ON p.id=w.partner_id WHERE w.owner_id=? AND ${visible}${partnerFilter} ORDER BY w.due_date,w.due_time,w.id`,
  )
    .bind(...common)
    .all<Record<string, any>>();
  const range =
    options.from && options.to
      ? " AND julianday(w.start_at, '+' || w.duration || ' minutes')>julianday(?) AND julianday(w.start_at)<julianday(?)"
      : "";
  const access = customerEventAccess(userId, env.CRM_BOSS_ID || undefined);
  const { results: events } = await env.DB.prepare(
    `SELECT w.*,p.name partner_name FROM crm_appointments w LEFT JOIN crm_partners p ON p.id=w.partner_id WHERE w.owner_id=? AND ${visible}${partnerFilter}${range} AND ${access.sql} ORDER BY w.start_at,w.id`,
  )
    .bind(...common, ...(range ? [options.from!, options.to!] : []), ...access.params)
    .all<Record<string, any>>();
  const taskItems: WorkItem[] = tasks.map((t) => ({
    id: t.id,
    type: "task",
    partnerId: t.partner_id,
    partnerName: t.partner_name ?? "",
    title: t.title,
    notes: t.notes,
    dueDate: t.due_date,
    dueTime: t.due_time,
    startAt: t.due_at,
    localStart: t.due_at ? localMinute(t.due_at) : "",
    duration: 0,
    location: "",
    eventType: "deadline",
    status: t.status,
    revision: t.revision,
  }));
  const eventItems: WorkItem[] = events.map((e) => ({
    id: e.id,
    type: "event",
    partnerId: e.partner_id,
    partnerName: e.partner_name ?? "",
    ...(e.calendar_event_key ? { customerEvent: true, customerLeadId: e.customer_lead_id } : {}),
    title: e.title,
    notes: e.property,
    dueDate: "",
    startAt: e.start_at,
    localStart: localMinute(e.start_at),
    duration: e.duration,
    location: e.location,
    eventType: e.event_type,
    status: e.status,
    revision: e.revision,
  }));
  return { tasks: taskItems, events: eventItems };
}
