import { createDb, tables } from "@crm/db";
import { BOSS_ID, budapestInstant } from "@crm/domain";
import { and, eq, ne } from "drizzle-orm";
import type { Bindings, Viewer } from "../types";
import { featureEnabled } from "./features";
import { notificationPartnerVisibility, notificationWorkState } from "./notification-query";
import { budapestDate, sendPush } from "./notifications";

/** The calendar currently uses Budapest for every user; never use the device's local date. */
export function notificationDay(now = new Date()) {
  const day = budapestDate(now);
  const next = new Date(`${day}T12:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return {
    day,
    from: budapestInstant(`${day}T00:00`),
    to: budapestInstant(`${next.toISOString().slice(0, 10)}T00:00`),
  };
}

/** Materialize inbox entries, not calendar copies. Each INSERT reads and checks the live source.
 * Unique source keys make concurrent devices/cron calls idempotent. Terminal rows stay in history.
 */
export async function syncNotificationSources(
  env: Pick<Bindings, "DB" | "CRM_FEATURE_FLAGS" | "CRM_BOSS_ID">,
  viewer: Pick<Viewer, "id">,
  now = new Date(),
) {
  const { day, from, to } = notificationDay(now);
  const stamp = now.toISOString();
  const db = env.DB;
  const statements = [
    db
      .prepare(`UPDATE crm_notifications SET resolved_at=? WHERE user_id=? AND resolved_at='' AND source_type='work_task' AND NOT EXISTS(
      SELECT 1 FROM crm_tasks w LEFT JOIN crm_partners p ON p.id=w.partner_id WHERE CAST(w.id AS TEXT)=source_id AND CAST(w.revision AS TEXT)=source_version
      AND w.owner_id=user_id AND w.status='open' AND w.due_date<>'' AND w.due_date<=?)`)
      .bind(stamp, viewer.id, day),
    db
      .prepare(`UPDATE crm_notifications SET resolved_at=? WHERE user_id=? AND resolved_at='' AND source_type='partner_event' AND NOT EXISTS(
      SELECT 1 FROM crm_appointments w JOIN crm_partners p ON p.id=w.partner_id WHERE CAST(w.id AS TEXT)=source_id AND CAST(w.revision AS TEXT)=source_version
      AND w.owner_id=user_id AND w.status='pending' AND w.start_at>=? AND w.start_at<?)`)
      .bind(stamp, viewer.id, from, to),
    db
      .prepare(`INSERT OR IGNORE INTO crm_notifications(user_id,kind,title,body,url,dedupe_key,source_type,source_id,source_version,event_at,created_at)
      SELECT w.owner_id,'task_due','Esedékes feladat',w.title || CASE WHEN p.name IS NOT NULL THEN ' · ' || p.name ELSE '' END,
      CASE WHEN w.partner_id IS NULL THEN '/feladatok?task=' || w.id ELSE '/partnerek/' || w.partner_id || '?task=' || w.id END,
      'work:task:' || w.id || ':' || w.revision,'work_task',CAST(w.id AS TEXT),CAST(w.revision AS TEXT),CASE WHEN w.due_at<>'' THEN w.due_at ELSE w.due_date END,?
      FROM crm_tasks w LEFT JOIN crm_partners p ON p.id=w.partner_id WHERE w.owner_id=? AND w.status='open' AND w.due_date<>'' AND w.due_date<=?
      AND (w.partner_id IS NULL OR p.created_by_id=w.owner_id OR p.shared=1)`)
      .bind(stamp, viewer.id, day),
    db
      .prepare(`INSERT OR IGNORE INTO crm_notifications(user_id,kind,title,body,url,dedupe_key,source_type,source_id,source_version,event_at,created_at)
      SELECT w.owner_id,'calendar_event','Mai partneregyeztetés',w.title || ' · ' || p.name,'/partnerek/' || p.id || '?event=' || w.id,
      'work:event:' || w.id || ':' || w.revision,'partner_event',CAST(w.id AS TEXT),CAST(w.revision AS TEXT),w.start_at,?
      FROM crm_appointments w JOIN crm_partners p ON p.id=w.partner_id WHERE w.owner_id=? AND w.status='pending' AND w.start_at>=? AND w.start_at<?
      AND (p.created_by_id=w.owner_id OR p.shared=1)`)
      .bind(stamp, viewer.id, from, to),
    db
      .prepare(`UPDATE crm_notifications SET resolved_at=? WHERE user_id=? AND kind='viewing_sms_reminder' AND resolved_at='' AND NOT EXISTS(
      SELECT 1 FROM crm_viewing_sms_appointments m JOIN crm_appointments a ON a.id=m.appointment_id JOIN crm_leads l ON l.id=m.lead_id
      WHERE dedupe_key='viewing-sms:' || a.id || ':' || m.revision AND m.responsible_id=user_id AND a.status='pending' AND l.status<>'closed' AND a.start_at>? AND NOT EXISTS(SELECT 1 FROM crm_viewing_sms_events e WHERE e.appointment_id=a.id AND e.revision=m.revision AND e.sms_kind='reminder' AND e.event IN ('marked_sent','skipped')))`)
      .bind(stamp, viewer.id, stamp),
    db
      .prepare(`UPDATE crm_notifications SET resolved_at=? WHERE user_id=? AND resolved_at='' AND source_type='followup' AND NOT EXISTS(
      SELECT 1 FROM crm_leads l WHERE CAST(l.id AS TEXT)=source_id AND (l.owner_id=user_id OR EXISTS(SELECT 1 FROM crm_users v WHERE v.id=user_id AND (v.role='admin' OR v.can_view_all=1))) AND (l.shared_customer_id IS NULL OR l.owner_id=user_id OR user_id=?) AND l.status<>'closed' AND l.next_follow_up_at=source_version AND l.next_follow_up_at<>'' AND l.next_follow_up_at<=?)`)
      .bind(stamp, viewer.id, env.CRM_BOSS_ID || BOSS_ID, day),
    db
      .prepare(`INSERT OR IGNORE INTO crm_notifications(user_id,kind,title,body,url,lead_id,dedupe_key,source_type,source_id,source_version,event_at,created_at)
      SELECT owner_id,'task_due','Esedékes utánkövetés',name || CASE WHEN next_follow_up_note<>'' THEN ' · ' || next_follow_up_note ELSE '' END,
      '/ugyfelek/' || id,id,'attention:followup:' || id || ':' || next_follow_up_at || ':' || owner_id,'followup',CAST(id AS TEXT),next_follow_up_at,next_follow_up_at,?
      FROM crm_leads WHERE owner_id=? AND status<>'closed' AND next_follow_up_at<>'' AND next_follow_up_at<=?`)
      .bind(stamp, viewer.id, day),
    db
      .prepare(`UPDATE crm_notifications SET resolved_at=? WHERE user_id=? AND resolved_at='' AND source_type='viewing' AND NOT EXISTS(
      SELECT 1 FROM crm_viewing_sms_appointments m JOIN crm_appointments a ON a.id=m.appointment_id JOIN crm_leads l ON l.id=m.lead_id
      WHERE CAST(a.id AS TEXT)=source_id AND CAST(m.revision AS TEXT)=source_version AND m.responsible_id=user_id
      AND (l.owner_id=user_id OR EXISTS(SELECT 1 FROM crm_users v WHERE v.id=user_id AND (v.role='admin' OR v.can_view_all=1))) AND (l.shared_customer_id IS NULL OR l.owner_id=m.responsible_id OR m.responsible_id=?) AND l.status<>'closed' AND a.status='pending' AND a.start_at>=? AND a.start_at<?)`)
      .bind(stamp, viewer.id, env.CRM_BOSS_ID || BOSS_ID, from, to),
    db
      .prepare(`UPDATE crm_notifications SET resolved_at=? WHERE user_id=? AND resolved_at='' AND source_type IN ('office_today','office_invite','office_update') AND NOT EXISTS(
      SELECT 1 FROM crm_office_bookings b,json_each(b.participants_json) p WHERE b.id=source_id AND json_extract(p.value,'$.id')=user_id)`)
      .bind(stamp, viewer.id),
    db
      .prepare(`UPDATE crm_notifications SET resolved_at=? WHERE user_id=? AND resolved_at='' AND source_type IN ('office_today','office_invite') AND NOT EXISTS(
      SELECT 1 FROM crm_office_bookings b WHERE b.id=source_id AND b.state IN ('pending','confirmed') AND b.end_at>?
      AND (requires_response=0 OR (b.start_at>? AND json_extract(b.responses_json,'$.' || user_id)='pending'))
      AND (source_type<>'office_today' OR (b.start_at>=? AND b.start_at<? AND json_extract(b.responses_json,'$.' || user_id)='accepted')))`)
      .bind(stamp, viewer.id, stamp, stamp, from, to),
    db
      .prepare(`INSERT OR IGNORE INTO crm_notifications(user_id,kind,title,body,url,dedupe_key,source_type,source_id,source_version,event_at,created_at)
      SELECT ?, 'calendar_event','Mai irodai találkozó',b.topic || ' · ' || CASE b.room WHEN 'sofa' THEN 'Kanapé' ELSE 'Tárgyaló' END,
      '/irodafoglalas?booking=' || b.id,'attention:office:' || b.id || ':' || b.start_at || ':' || ?, 'office_today',b.id,b.start_at,b.start_at,?
      FROM crm_office_bookings b WHERE b.state IN ('pending','confirmed') AND b.start_at>=? AND b.start_at<? AND b.end_at>?
      AND json_extract(b.responses_json,'$.' || ?)='accepted' AND EXISTS(SELECT 1 FROM json_each(b.participants_json) p WHERE json_extract(p.value,'$.id')=?)
      AND NOT EXISTS(SELECT 1 FROM crm_notifications n WHERE n.user_id=? AND n.source_id=b.id AND n.source_type IN ('office_invite','office_update') AND n.resolved_at='')`)
      .bind(viewer.id, viewer.id, stamp, from, to, stamp, viewer.id, viewer.id, viewer.id),
  ];
  if (featureEnabled(env.CRM_FEATURE_FLAGS, "viewing_sms_reminders", viewer.id)) {
    statements.push(
      db
        .prepare(`INSERT OR IGNORE INTO crm_notifications(user_id,kind,title,body,url,lead_id,dedupe_key,source_type,source_id,source_version,event_at,created_at)
      SELECT m.responsible_id,'calendar_event','Mai megtekintés',l.name || ' · ' || a.property,
      '/naptar?date=' || ? || '&view=day',l.id,'attention:viewing:' || a.id || ':' || m.revision || ':' || m.responsible_id,
      'viewing',CAST(a.id AS TEXT),CAST(m.revision AS TEXT),a.start_at,?
      FROM crm_viewing_sms_appointments m JOIN crm_appointments a ON a.id=m.appointment_id JOIN crm_leads l ON l.id=m.lead_id
      WHERE m.responsible_id=? AND (l.owner_id=? OR EXISTS(SELECT 1 FROM crm_users v WHERE v.id=m.responsible_id AND (v.role='admin' OR v.can_view_all=1))) AND (l.shared_customer_id IS NULL OR l.owner_id=m.responsible_id OR m.responsible_id=?) AND l.status<>'closed' AND a.status='pending' AND a.start_at>=? AND a.start_at<?`)
        .bind(day, stamp, viewer.id, viewer.id, env.CRM_BOSS_ID || BOSS_ID, from, to),
    );
  } else {
    statements.push(
      db
        .prepare(
          "UPDATE crm_notifications SET resolved_at=? WHERE user_id=? AND source_type='viewing' AND resolved_at=''",
        )
        .bind(stamp, viewer.id),
    );
  }
  await db.batch(statements);
}

/** Existing minute cron reconciles all active accounts, including devices with no open page. */
export async function processNotificationCenter(env: Bindings, now = new Date()) {
  const { results: users } = await env.DB.prepare("SELECT id FROM crm_users WHERE active=1").all<{
    id: string;
  }>();
  const db = createDb(env.DB);
  for (const viewer of users) {
    await syncNotificationSources(env, viewer, now);
    const n = tables.crmNotifications;
    const pending = await db
      .select()
      .from(n)
      .where(
        and(
          eq(n.userId, viewer.id),
          eq(n.resolvedAt, ""),
          eq(n.pushedAt, ""),
          ne(n.sourceType, ""),
          notificationPartnerVisibility(viewer.id, env.CRM_BOSS_ID || undefined),
          notificationWorkState(),
        ),
      )
      .limit(100);
    for (const item of pending) await sendPush(env, db, item);
  }
}
