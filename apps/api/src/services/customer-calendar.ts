import { BOSS_ID, type customerEventDetails, DomainError } from "@crm/domain";
import type { Viewer } from "../types";

/** A személyes esemény sem ad hozzáférést egy később megosztott idegen kartonhoz. */
export function customerEventAccess(userId: string, bossId = BOSS_ID, alias = "w") {
  return {
    sql: `(${alias}.customer_lead_id IS NULL OR EXISTS(SELECT 1 FROM crm_leads l JOIN crm_users u ON u.id=?
      WHERE l.id=${alias}.customer_lead_id AND (l.owner_id=u.id OR u.id=? OR
        (l.shared_customer_id IS NULL AND (u.role='admin' OR u.can_view_all=1)))))`,
    params: [userId, bossId],
  };
}

/** Egy ablak egy mentési azonosító: a Google/Apple és az ismételt kattintás ugyanazt az eseményt használja. */
export async function saveCustomerCalendarEvent(
  db: D1Database,
  viewer: Viewer,
  lead: { id: number; name: string } | null,
  eventId: string,
  details: ReturnType<typeof customerEventDetails>,
) {
  const stamp = new Date().toISOString();
  const reminders = JSON.stringify(details.reminders);
  await db
    .prepare(`INSERT OR IGNORE INTO crm_appointments
    (owner_id,customer_lead_id,calendar_event_key,calendar_reminders_json,title,contact,property,start_at,
     duration,status,assignee,location,event_type,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,'pending',?,'','meeting',?,?)`)
    .bind(
      viewer.id,
      lead?.id ?? null,
      eventId,
      reminders,
      details.title,
      lead?.name ?? "",
      details.description,
      details.start,
      details.durationMinutes,
      viewer.name,
      stamp,
      stamp,
    )
    .run();
  const row = await db
    .prepare(`SELECT id,customer_lead_id AS lead_id,title,start_at,duration,status,calendar_reminders_json
    FROM crm_appointments WHERE owner_id=? AND calendar_event_key=?`)
    .bind(viewer.id, eventId)
    .first<{
      id: number;
      lead_id: number | null;
      title: string;
      start_at: string;
      duration: number;
      status: string;
      calendar_reminders_json: string;
    }>();
  if (!row) throw new DomainError(503, "Az esemény mentése nem sikerült.");
  if (
    row.lead_id !== (lead?.id ?? null) ||
    row.title !== details.title ||
    row.start_at !== details.start ||
    row.duration !== details.durationMinutes ||
    row.calendar_reminders_json !== reminders ||
    row.status !== "pending"
  )
    throw new DomainError(
      409,
      "Ezt az eseményt már elmentetted vagy módosítottad. A CRM naptárában szerkesztheted.",
    );
  return row.id;
}
