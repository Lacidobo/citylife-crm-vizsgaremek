// Névnapi köszöntések: a felelős saját ügyfelei közül a mai névnaposok listája, beállítások, "elküldve" jelölés.
import {
  DomainError,
  greetingText,
  localMinute,
  namedayInfo,
  namesOfDay,
  normalizePhone,
  validNameday,
} from "@crm/domain";
import type { SmsEnv } from "./viewing-sms";

type Row = Record<string, any>;

export async function listNamedays(
  env: SmsEnv,
  viewer: { id: string; name: string },
  now = Date.now(),
  settings = false,
) {
  const day = localMinute(now).slice(0, 10);
  const [leads, prefs, sent] = await Promise.all([
    env.DB.prepare(
      "SELECT id,name,phone,status,address_mode FROM crm_leads WHERE owner_id=? ORDER BY name",
    )
      .bind(viewer.id)
      .all<Row>(),
    env.DB.prepare(
      "SELECT p.* FROM crm_nameday_preferences p JOIN crm_leads l ON l.id=p.lead_id WHERE l.owner_id=?",
    )
      .bind(viewer.id)
      .all<Row>(),
    env.DB.prepare(
      "SELECT g.lead_id,g.marked_at FROM crm_nameday_greetings g JOIN crm_leads l ON l.id=g.lead_id WHERE l.owner_id=? AND g.local_day=?",
    )
      .bind(viewer.id, day)
      .all<Row>(),
  ]);
  const byId = new Map(prefs.results.map((p) => [p.lead_id, p]));
  const marked = new Map(sent.results.map((s) => [s.lead_id, s.marked_at]));
  const entries = leads.results.map((lead) => {
    const info = namedayInfo(lead as { name: string }, byId.get(lead.id));
    let phone = "";
    try {
      phone = normalizePhone(lead.phone);
    } catch {
      // érvénytelen telefonszám: nincs címzett
    }
    return {
      id: lead.id,
      name: lead.name,
      phone: lead.phone || "",
      recipient: phone,
      ...info,
      sentAt: marked.get(lead.id) || "",
      text: greetingText(info.greetingName, viewer.name, lead.address_mode),
    };
  });
  const today = entries.filter(
    (e) => e.enabled && !e.reviewRequired && e.monthDay === day.slice(5),
  );
  const reviewEntries = entries.filter((e) => e.enabled && e.reviewRequired);
  return {
    day,
    todayNames: namesOfDay(Number(day.slice(5, 7)), Number(day.slice(8))),
    pending: today.filter((e) => !e.sentAt).length,
    entries: today,
    reviewEntries,
    ...(settings ? { customers: entries } : {}),
  };
}

export async function namedayAction(
  env: SmsEnv,
  viewer: { id: string; name: string },
  input: Row,
  now = Date.now(),
) {
  const id = Number(input.leadId);
  if (!Number.isSafeInteger(id) || id <= 0) throw new DomainError(400, "Érvénytelen ügyfél.");
  const lead = await env.DB.prepare(
    "SELECT id,name,phone,status FROM crm_leads WHERE id=? AND owner_id=?",
  )
    .bind(id, viewer.id)
    .first<Row>();
  if (!lead) throw new DomainError(404, "Az ügyfél nem a saját ügyfeled.");
  const stamp = new Date(now).toISOString();
  const day = localMinute(now).slice(0, 10);
  if (input.action === "preferences") {
    if (
      typeof input.enabled !== "boolean" ||
      typeof input.firstName !== "string" ||
      input.firstName.length > 80 ||
      typeof input.monthDay !== "string" ||
      (input.monthDay !== "" && !validNameday(input.monthDay))
    ) {
      throw new DomainError(400, "Adj meg érvényes nevet és hónap–nap dátumot.");
    }
    await env.DB.prepare(
      "INSERT INTO crm_nameday_preferences(lead_id,enabled,first_name,month_day,updated_by,updated_at) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM crm_leads WHERE id=? AND owner_id=?) ON CONFLICT(lead_id) DO UPDATE SET enabled=excluded.enabled,first_name=excluded.first_name,month_day=excluded.month_day,updated_by=excluded.updated_by,updated_at=excluded.updated_at",
    )
      .bind(
        id,
        input.enabled ? 1 : 0,
        input.firstName.trim(),
        input.monthDay,
        viewer.id,
        stamp,
        id,
        viewer.id,
      )
      .run();
  } else if (input.action === "sent" || input.action === "undo") {
    if (input.day !== day)
      throw new DomainError(409, "Közben megváltozott a nap. Frissítsd a névnapi listát.");
    const pref = await env.DB.prepare("SELECT * FROM crm_nameday_preferences WHERE lead_id=?")
      .bind(id)
      .first<Row>();
    const info = namedayInfo(lead as { name: string }, pref || {});
    if (!info.enabled || info.reviewRequired || info.monthDay !== day.slice(5))
      throw new DomainError(409, "Az ügyfél ma nincs a köszöntendők között.");
    if (input.action === "sent") {
      await env.DB.prepare(
        "INSERT OR IGNORE INTO crm_nameday_greetings(lead_id,local_day,marked_by,marked_at) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM crm_leads WHERE id=? AND owner_id=?)",
      )
        .bind(id, day, viewer.id, stamp, id, viewer.id)
        .run();
    } else {
      await env.DB.prepare(
        "DELETE FROM crm_nameday_greetings WHERE lead_id=? AND local_day=? AND EXISTS(SELECT 1 FROM crm_leads WHERE id=? AND owner_id=?)",
      )
        .bind(id, day, id, viewer.id)
        .run();
    }
  } else throw new DomainError(400, "Ismeretlen névnapi művelet.");
  return listNamedays(env, viewer, now);
}
