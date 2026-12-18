import { tables } from "@crm/db";
import { BOSS_ID, informationalNotificationKinds } from "@crm/domain";
import { and, eq, inArray, not, sql } from "drizzle-orm";

/** One calendar event is one badge item even while its existing SMS reminder is actionable. */
export function notificationAttention(userId: string, smsAllowed: boolean, bossId = BOSS_ID) {
  const n = tables.crmNotifications;
  return and(
    eq(n.userId, userId),
    notificationPartnerVisibility(userId, bossId),
    notificationWorkState(),
    eq(n.resolvedAt, ""),
    not(inArray(n.kind, [...informationalNotificationKinds])),
    smsAllowed ? sql`1=1` : sql`${n.kind}<>'viewing_sms_reminder'`,
    sql`(${n.sourceType}<>'viewing' OR NOT EXISTS(
      SELECT 1 FROM crm_notifications sms WHERE sms.user_id=${n.userId} AND sms.kind='viewing_sms_reminder'
      AND sms.resolved_at='' AND sms.dedupe_key='viewing-sms:' || ${n.sourceId} || ':' || ${n.sourceVersion}))`,
  );
}

/** The same expression drives exact full-inbox summaries and paginated category filters. */
export function notificationCategory(day: string) {
  const n = tables.crmNotifications;
  return sql<string>`CASE
    WHEN ${n.requiresResponse}=1 THEN 'invitations'
    WHEN (${n.sourceType}='followup' AND substr(${n.eventAt},1,10)<${day}) OR (${n.sourceType}='work_task' AND EXISTS(SELECT 1 FROM crm_tasks w WHERE CAST(w.id AS TEXT)=${n.sourceId} AND w.due_date<${day})) THEN 'overdue'
    WHEN ${n.sourceType}='followup' OR ${n.kind}='task_due' THEN 'tasks'
    WHEN ${n.sourceType}='viewing' OR ${n.kind}='viewing_sms_reminder' THEN 'viewings'
    WHEN ${n.sourceType} LIKE 'office_%' OR ${n.kind}='office_booking' THEN 'office'
    ELSE 'other' END`;
}

/** A revoked share must disappear even before the minute reconciliation, including history. */
export function notificationPartnerVisibility(userId: string, bossId = BOSS_ID) {
  const n = tables.crmNotifications;
  return sql`(${n.leadId} IS NULL OR NOT EXISTS(SELECT 1 FROM crm_leads l WHERE l.id=${n.leadId}
 AND l.shared_customer_id IS NOT NULL AND l.owner_id<>${userId} AND ${userId}<>${bossId})) AND (${n.sourceType} NOT IN ('work_task','partner_event') OR
 (${n.sourceType}='work_task' AND EXISTS(SELECT 1 FROM crm_tasks w LEFT JOIN crm_partners p ON p.id=w.partner_id
 WHERE CAST(w.id AS TEXT)=${n.sourceId} AND w.owner_id=${userId} AND (w.partner_id IS NULL OR p.created_by_id=${userId} OR p.shared=1))) OR
 (${n.sourceType}='partner_event' AND EXISTS(SELECT 1 FROM crm_appointments w JOIN crm_partners p ON p.id=w.partner_id
 WHERE CAST(w.id AS TEXT)=${n.sourceId} AND w.owner_id=${userId} AND (p.created_by_id=${userId} OR p.shared=1))))`;
}

export function notificationWorkState() {
  const n = tables.crmNotifications;
  return sql`(${n.sourceType} NOT IN ('work_task','partner_event') OR
 (${n.sourceType}='work_task' AND EXISTS(SELECT 1 FROM crm_tasks w WHERE CAST(w.id AS TEXT)=${n.sourceId} AND CAST(w.revision AS TEXT)=${n.sourceVersion} AND w.status='open')) OR
 (${n.sourceType}='partner_event' AND EXISTS(SELECT 1 FROM crm_appointments w WHERE CAST(w.id AS TEXT)=${n.sourceId} AND CAST(w.revision AS TEXT)=${n.sourceVersion} AND w.status='pending')))`;
}
